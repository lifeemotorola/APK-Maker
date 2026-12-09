// Job persistence in KV and the monthly budget ledger. Kept separate from the
// request handler so the shape of stored data stays in one place.
const JOB_KEY = (id) => `job:${id}`;
const JOB_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const BUDGET_TTL_SECONDS = 60 * 60 * 24 * 400;
export async function saveJob(env, job) {
  await env.STUDIO_KV.put(JOB_KEY(job.id), JSON.stringify(job), { expirationTtl: JOB_TTL_SECONDS });
}
export async function loadJob(env, jobId) {
  const raw = await env.STUDIO_KV.get(JOB_KEY(jobId));
  return raw ? JSON.parse(raw) : null;
}
export async function deleteJob(env, jobId) {
  await env.STUDIO_KV.delete(JOB_KEY(jobId));
}
export const currentMonth = (now = new Date()) => now.toISOString().slice(0, 7);
export async function budgetUsedUsd(env, month) {
  const raw = await env.STUDIO_KV.get(`budget:${month}`);
  const used = Number(raw || 0);
  return Number.isFinite(used) ? used : 0;
}
export async function addToBudgetUsd(env, month, amount) {
  const used = await budgetUsedUsd(env, month);
  const next = Math.round((used + amount) * 100) / 100;
  await env.STUDIO_KV.put(`budget:${month}`, String(next), { expirationTtl: BUDGET_TTL_SECONDS });
  return next;
}
export async function releaseBudgetUsd(env, month, amount) {
  const used = await budgetUsedUsd(env, month);
  const next = Math.max(0, Math.round((used - amount) * 100) / 100);
  await env.STUDIO_KV.put(`budget:${month}`, String(next), { expirationTtl: BUDGET_TTL_SECONDS });
  return next;
}
export async function putDownloadToken(env, token, jobId) {
  await env.STUDIO_KV.put(`dlt:${token}`, jobId, { expirationTtl: 600 });
}
export async function getDownloadToken(env, token) {
  return env.STUDIO_KV.get(`dlt:${token}`);
}
