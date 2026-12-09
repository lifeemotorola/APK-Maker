// Pure validation and pricing shared by the API and tests. USD estimates, not quotes from the provider.
export const RATE = 0.07;
export const MAX_DURATION_SECONDS = 600;
export const MAX_SCENES = 60;
export const MODEL = 'xai/grok-imagine-video';
export function validateProject(input) {
  if (!input || typeof input !== 'object') throw new Error('A project is required.');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 100) throw new Error('Use a title of 1 to 100 characters.');
  if (!['16:9', '9:16', '1:1'].includes(input.ratio)) throw new Error('Unsupported aspect ratio.');
  if (!Array.isArray(input.scenes) || input.scenes.length < 1 || input.scenes.length > MAX_SCENES) throw new Error(`Use 1 to ${MAX_SCENES} scenes.`);
  const scenes = input.scenes.map((s, i) => {
    const prompt = typeof s?.prompt === 'string' ? s.prompt.trim() : '';
    if (!prompt || prompt.length > 3000) throw new Error(`Scene ${i + 1}: enter 1 to 3000 prompt characters.`);
    if (!Number.isInteger(s.duration) || s.duration < 1 || s.duration > 15) throw new Error(`Scene ${i + 1}: duration must be 1 to 15 seconds.`);
    return { prompt, duration: s.duration };
  });
  const duration = scenes.reduce((sum, s) => sum + s.duration, 0);
  if (duration > MAX_DURATION_SECONDS) throw new Error('The maximum project duration is 10 minutes.');
  return { title, ratio: input.ratio, scenes, duration, resolution: '720p' };
}
export function estimate(project, rate = RATE) {
  return Math.ceil(project.duration * rate * 100 - 1e-6) / 100;
}
export function safeId(id) { return /^[a-f0-9-]{36}$/.test(id); }
export const terminal = (state) => ['completed', 'failed', 'cancelled'].includes(state);
export function reserveBudget(used, amount, budget) {
  if (!Number.isFinite(budget) || budget <= 0 || used + amount > budget + 0.000001) throw new Error('Studio generation budget reached. Ask the administrator to review billing and raise the budget.');
  return Math.round((used + amount) * 100) / 100;
}
