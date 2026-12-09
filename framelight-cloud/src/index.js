import { validateProject, estimate, reserveBudget, RATE, MODEL, MAX_DURATION_SECONDS } from './domain.js';
import { timingSafeEqual, allowedCorsOrigin, publicJob } from './http.js';
import { saveJob, loadJob, currentMonth, budgetUsedUsd, addToBudgetUsd, releaseBudgetUsd, putDownloadToken, getDownloadToken } from './store.js';
export { VideoWorkflow } from './workflow.js';
export { FFmpegContainer } from './container.js';
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };
function json(body, status = 200, origin = null) {
  const headers = { ...JSON_HEADERS, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
  if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Vary'] = 'Origin'; }
  return new Response(JSON.stringify(body), { status, headers });
}
function errorJson(message, status, origin) { return json({ error: message }, status, origin); }
function isAuthorized(request, env) {
  const key = env.STUDIO_API_KEY;
  if (!key) return null; // null: server not configured
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/.exec(header.trim());
  return !!match && timingSafeEqual(match[1].trim(), key);
}
function missingConfig(env) {
  const missing = [];
  if (!env.STUDIO_API_KEY) missing.push('STUDIO_API_KEY (wrangler secret)');
  if (!env.AI_GATEWAY_ID) missing.push('AI_GATEWAY_ID (wrangler.toml [vars])');
  if (!env.AI) missing.push('AI binding');
  if (!env.STUDIO_KV) missing.push('STUDIO_KV namespace');
  if (!env.VIDEO_BUCKET) missing.push('VIDEO_BUCKET R2 bucket');
  if (!env.VIDEO_WORKFLOW) missing.push('VIDEO_WORKFLOW binding');
  if (!env.FFMPEG_CONTAINER) missing.push('FFMPEG_CONTAINER binding');
  return missing;
}
function configuredBudget(env) {
  const value = Number(env.MONTHLY_BUDGET_USD || 50);
  return Number.isFinite(value) && value > 0 ? value : 50;
}
function corsOriginFor(request, env) {
  return allowedCorsOrigin(env, request.headers.get('Origin'));
}
async function handleEstimate(request, env, origin) {
  const body = await request.json().catch(() => null);
  let project;
  try { project = validateProject(body?.project); } catch (err) { return errorJson(err.message, 400, origin); }
  return json({ duration: project.duration, sceneCount: project.scenes.length, resolution: project.resolution, model: MODEL, rateUsdPerSecond: RATE, estimateUsd: estimate(project), maxDurationSeconds: MAX_DURATION_SECONDS, monthlyBudgetUsd: configuredBudget(env) }, 200, origin);
}
async function handleCreate(request, env, origin) {
  const missing = missingConfig(env);
  if (missing.length) return errorJson(`Backend is not fully configured: ${missing.join(', ')}.`, 503, origin);
  const body = await request.json().catch(() => null);
  let project;
  try { project = validateProject(body?.project); } catch (err) { return errorJson(err.message, 400, origin); }
  const cost = estimate(project);
  const confirmed = Number(body?.confirmEstimateUsd);
  if (!Number.isFinite(confirmed) || confirmed < cost) {
    return errorJson(`Confirmation does not cover the estimate ($${cost.toFixed(2)}).`, 400, origin);
  }
  const month = currentMonth();
  try {
    const used = await budgetUsedUsd(env, month);
    reserveBudget(used, cost, configuredBudget(env));
  } catch (err) { return errorJson(err.message, 402, origin); }
  await addToBudgetUsd(env, month, cost);
  const job = {
    id: crypto.randomUUID(),
    title: project.title,
    ratio: project.ratio,
    resolution: project.resolution,
    duration: project.duration,
    estimateUsd: cost,
    status: 'queued',
    createdAt: new Date().toISOString(),
    completedAt: null,
    error: null,
    outputKey: null,
    posterKey: null,
    budgetMonth: month,
    scenes: project.scenes.map((s) => ({ prompt: s.prompt, duration: s.duration, status: 'pending', clipKey: null })),
  };
  try {
    await saveJob(env, job);
    await env.VIDEO_WORKFLOW.create({ params: { jobId: job.id } });
  } catch (err) {
    await releaseBudgetUsd(env, month, cost).catch(() => {});
    await env.STUDIO_KV.delete(`job:${job.id}`).catch(() => {});
    return errorJson(`Could not start generation: ${String(err?.message || err).slice(0, 300)}`, 500, origin);
  }
  return json({ id: job.id, status: job.status, estimateUsd: cost, duration: job.duration }, 201, origin);
}
async function handleJob(env, jobId, origin) {
  const job = await loadJob(env, jobId);
  if (!job) return errorJson('Job not found.', 404, origin);
  return json(publicJob(job), 200, origin);
}
async function handleDownloadToken(request, env, jobId, origin) {
  const job = await loadJob(env, jobId);
  if (!job) return errorJson('Job not found.', 404, origin);
  if (job.status !== 'complete' || !job.outputKey) return errorJson('The video is not ready yet.', 409, origin);
  const token = crypto.randomUUID();
  await putDownloadToken(env, token, job.id);
  const url = new URL(request.url);
  return json({ url: `${url.origin}/dl/${token}?kind=video`, posterUrl: job.posterKey ? `${url.origin}/dl/${token}?kind=poster` : null, expiresInSeconds: 600 }, 200, origin);
}
async function handleDownload(request, env) {
  const url = new URL(request.url);
  const token = decodeURIComponent(url.pathname.slice('/dl/'.length));
  if (!/^[a-f0-9-]{36}$/.test(token)) return errorJson('Invalid download link.', 400, null);
  const jobId = await getDownloadToken(env, token);
  if (!jobId) return errorJson('This download link expired. Ask the app for a fresh one.', 410, null);
  const job = await loadJob(env, jobId);
  if (!job) return errorJson('Job not found.', 404, null);
  const kind = url.searchParams.get('kind') === 'poster' ? 'poster' : 'video';
  const key = kind === 'poster' ? job.posterKey : job.outputKey;
  if (!key) return errorJson(kind === 'poster' ? 'No poster is available.' : 'No video is available.', 404, null);
  const object = await env.VIDEO_BUCKET.get(key);
  if (!object) return errorJson('The file is no longer in storage.', 404, null);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', 'private, no-store');
  headers.set('Content-Disposition', kind === 'poster' ? `inline; filename="framelight-${job.id}.jpg"` : `attachment; filename="framelight-${job.id}.mp4"`);
  if (!headers.get('Content-Type')) headers.set('Content-Type', kind === 'poster' ? 'image/jpeg' : 'video/mp4');
  return new Response(object.body, { headers });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = corsOriginFor(request, env);
    if (request.method === 'OPTIONS') {
      if (!origin) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    if (url.pathname === '/health') {
      const missing = missingConfig(env);
      return json({ ok: missing.length === 0, configured: missing.length === 0, missing, model: MODEL, rateUsdPerSecond: RATE }, 200, origin);
    }
    if (url.pathname.startsWith('/dl/')) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return errorJson('Method not allowed.', 405, null);
      return handleDownload(request, env);
    }
    if (!url.pathname.startsWith('/api/')) return errorJson('Not found.', 404, origin);
    const auth = isAuthorized(request, env);
    if (auth === null) return errorJson('STUDIO_API_KEY is not configured on the backend.', 503, origin);
    if (!auth) return errorJson('Invalid API key.', 401, origin);
    try {
      if (request.method === 'GET' && url.pathname === '/api/config') {
        return json({ model: MODEL, rateUsdPerSecond: RATE, resolution: '720p', maxDurationSeconds: MAX_DURATION_SECONDS, maxScenes: 60, monthlyBudgetUsd: configuredBudget(env), budgetUsedUsd: await budgetUsedUsd(env, currentMonth()) }, 200, origin);
      }
      if (request.method === 'POST' && url.pathname === '/api/estimate') return handleEstimate(request, env, origin);
      if (request.method === 'POST' && url.pathname === '/api/projects') return handleCreate(request, env, origin);
      const jobMatch = /^\/api\/projects\/([a-f0-9-]{36})(\/download)?$/.exec(url.pathname);
      if (jobMatch && request.method === 'GET' && !jobMatch[2]) return handleJob(env, jobMatch[1], origin);
      if (jobMatch && request.method === 'POST' && jobMatch[2]) return handleDownloadToken(request, env, jobMatch[1], origin);
      return errorJson('Not found.', 404, origin);
    } catch (err) {
      return errorJson(`Unexpected backend error: ${String(err?.message || err).slice(0, 300)}`, 500, origin);
    }
  },
};
