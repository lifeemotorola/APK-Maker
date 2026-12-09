// Pure studio logic for Framelight Studio. No DOM access here so it can be
// unit tested with node --test and shared between the page and the validator.
export const RATE_USD_PER_SECOND = 0.07;
export const RESOLUTION = '720p';
export const MODEL = 'xai/grok-imagine-video';
export const MIN_SCENE_SECONDS = 1;
export const MAX_SCENE_SECONDS = 15;
export const MAX_SCENES = 60;
export const MAX_TOTAL_SECONDS = 600;
export const MAX_PROMPT_LENGTH = 3000;
export const RATIOS = ['16:9', '9:16', '1:1'];

export function clampSceneSeconds(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return MIN_SCENE_SECONDS;
  return Math.min(MAX_SCENE_SECONDS, Math.max(MIN_SCENE_SECONDS, n));
}
export function normalizeScene(scene) {
  const prompt = String(scene?.prompt ?? '').trim().slice(0, MAX_PROMPT_LENGTH);
  return { prompt, duration: clampSceneSeconds(scene?.duration ?? 5) };
}
export function estimateUsd(totalSeconds, rate = RATE_USD_PER_SECOND) {
  const cents = Number(totalSeconds) * Number(rate) * 100;
  return Math.ceil(cents - 1e-6) / 100;
}
export function formatUsd(amount) {
  return `$${Number(amount).toFixed(2)}`;
}
export function formatClock(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const minutes = Math.floor(s / 60);
  const seconds = s % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
// Returns everything the UI needs to render totals and to gate the Generate
// button. `errors` maps scene index -> message for inline display.
export function projectStats(scenes) {
  const list = Array.isArray(scenes) ? scenes : [];
  const errors = new Map();
  let total = 0;
  list.forEach((scene, index) => {
    const prompt = String(scene?.prompt ?? '').trim();
    if (!prompt) errors.set(index, 'Add a prompt for this scene.');
    else if (prompt.length > MAX_PROMPT_LENGTH) errors.set(index, `Keep prompts under ${MAX_PROMPT_LENGTH} characters.`);
    total += clampSceneSeconds(scene?.duration ?? 0);
  });
  const count = list.length;
  if (count === 0) errors.set(-1, 'Add at least one scene.');
  if (count > MAX_SCENES) errors.set(-1, `Use at most ${MAX_SCENES} scenes.`);
  if (total > MAX_TOTAL_SECONDS) errors.set(-1, 'A video can be at most 10 minutes (600 seconds).');
  return {
    count,
    total,
    remaining: Math.max(0, MAX_TOTAL_SECONDS - total),
    valid: errors.size === 0,
    errors,
    estimateUsd: estimateUsd(total),
  };
}
export function normalizeEndpoint(input) {
  const raw = String(input ?? '').trim().replace(/\/+$/, '');
  if (!raw) return { ok: false, error: 'Enter your Framelight Cloud URL.' };
  let url;
  try { url = new URL(raw); } catch { return { ok: false, error: 'That address is not a valid URL.' }; }
  const host = url.hostname;
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  if (url.protocol === 'http:' && !isLoopback) {
    return { ok: false, error: 'Use https:// for your cloud backend. Plain http is only allowed for loopback testing.' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: 'Only https:// URLs are supported.' };
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    return { ok: false, error: 'Enter just the base URL, for example https://framelight-cloud.your-name.workers.dev' };
  }
  return { ok: true, url: url.origin };
}
