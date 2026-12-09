// Small pure helpers kept free of runtime bindings so they can be unit tested.
export function timingSafeEqual(a, b) {
  const left = typeof a === 'string' ? a : '';
  const right = typeof b === 'string' ? b : '';
  const max = Math.max(left.length, right.length);
  let diff = left.length === right.length ? 0 : 1;
  for (let i = 0; i < max; i++) {
    const l = left.charCodeAt(i % Math.max(left.length, 1)) || 0;
    const r = right.charCodeAt(i % Math.max(right.length, 1)) || 0;
    diff |= l ^ r;
  }
  return diff === 0;
}
const LOCALHOST_ORIGIN = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/;
// Browsers may only call the API cross-origin from local loopback pages (the
// Android WebView) or an origin listed in CORS_ORIGIN. Everything else gets no
// CORS headers, so browsers will not expose responses.
export function allowedCorsOrigin(env, origin) {
  if (!origin) return null;
  if (LOCALHOST_ORIGIN.test(origin)) return origin;
  const configured = (env.CORS_ORIGIN || '').split(',').map((v) => v.trim()).filter(Boolean);
  return configured.includes(origin) ? origin : null;
}
export function publicJob(job) {
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    ratio: job.ratio,
    resolution: job.resolution,
    duration: job.duration,
    estimateUsd: job.estimateUsd,
    createdAt: job.createdAt,
    completedAt: job.completedAt || null,
    error: job.error || null,
    hasOutput: Boolean(job.outputKey),
    scenes: job.scenes.map((scene, index) => ({
      index: index + 1,
      status: scene.status,
      duration: scene.duration,
    })),
  };
}
