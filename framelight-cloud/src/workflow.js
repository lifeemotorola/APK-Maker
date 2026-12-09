import { WorkflowEntrypoint } from 'cloudflare:workers';
import { MODEL } from './domain.js';
import { saveJob, loadJob } from './store.js';
const clipKey = (jobId, index) => `jobs/${jobId}/clip-${String(index + 1).padStart(3, '0')}.mp4`;
const outputKey = (jobId) => `jobs/${jobId}/final.mp4`;
const posterKey = (jobId) => `jobs/${jobId}/poster.jpg`;
async function patchJob(env, jobId, mutate) {
  const job = await loadJob(env, jobId);
  if (!job) throw new Error('Job not found.');
  mutate(job);
  await saveJob(env, job);
  return job;
}
export class VideoWorkflow extends WorkflowEntrypoint {
  async run(event, step) {
    const { jobId } = event.payload;
    const job = await step.do('load job', async () => {
      const loaded = await loadJob(this.env, jobId);
      if (!loaded) throw new Error('Job not found.');
      return loaded;
    });
    try {
      await step.do('mark generating', async () => patchJob(this.env, jobId, (j) => { j.status = 'generating'; }));
      for (let index = 0; index < job.scenes.length; index++) {
        // Paid step: a single retry at most, so a provider failure cannot cascade
        // into unbounded charges. The job keeps its budget reservation either way.
        await step.do(
          `generate scene ${index + 1}`,
          { retries: { limit: 1, delay: '15 seconds', backoff: 'constant' } },
          async () => {
            const current = await loadJob(this.env, jobId);
            const scene = current.scenes[index];
            if (scene.clipKey && scene.status === 'done') return scene.clipKey;
            current.scenes[index] = { ...scene, status: 'generating' };
            await saveJob(this.env, current);
            const result = await this.env.AI.run(
              MODEL,
              { prompt: scene.prompt, aspect_ratio: current.ratio, duration: scene.duration, resolution: current.resolution },
              { gateway: { id: this.env.AI_GATEWAY_ID, skipCache: true } },
            );
            const state = String(result?.state || '').toLowerCase();
            const videoUrl = result?.result?.video;
            if (state !== 'completed' || typeof videoUrl !== 'string' || !/^https:\/\//.test(videoUrl)) {
              throw new Error(`Video model did not complete (state: ${state || 'unknown'}).`);
            }
            const clipResponse = await fetch(videoUrl);
            if (!clipResponse.ok || !clipResponse.body) {
              throw new Error(`Clip download failed (HTTP ${clipResponse.status}).`);
            }
            const key = clipKey(jobId, index);
            await this.env.VIDEO_BUCKET.put(key, clipResponse.body, { httpMetadata: { contentType: 'video/mp4' } });
            await patchJob(this.env, jobId, (j) => {
              j.scenes[index] = { ...j.scenes[index], status: 'done', clipKey: key };
            });
            return key;
          },
        );
      }
      const assembled = await step.do(
        'assemble video',
        { retries: { limit: 2, delay: '30 seconds', backoff: 'exponential' } },
        async () => {
          await patchJob(this.env, jobId, (j) => { j.status = 'assembling'; });
          const current = await loadJob(this.env, jobId);
          const container = this.env.FFMPEG_CONTAINER.getByName(jobId);
          const response = await container.fetch('https://framelight.internal/assemble', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jobId,
              ratio: current.ratio,
              clips: current.scenes.map((scene) => scene.clipKey),
              outputKey: outputKey(jobId),
              posterKey: posterKey(jobId),
            }),
          });
          const text = await response.text();
          if (!response.ok) throw new Error(`Assembler rejected the job (HTTP ${response.status}): ${text.slice(0, 500)}`);
          return JSON.parse(text);
        },
      );
      await step.do('finalize', async () => {
        await patchJob(this.env, jobId, (j) => {
          j.status = 'complete';
          j.outputKey = assembled.outputKey;
          j.posterKey = assembled.posterKey || null;
          j.completedAt = new Date().toISOString();
        });
        // Intermediate clips are deleted to keep storage cost down; the final
        // mezzanine and poster stay until the objects expire or are removed.
        const current = await loadJob(this.env, jobId);
        for (const scene of current.scenes) {
          if (scene.clipKey) await this.env.VIDEO_BUCKET.delete(scene.clipKey).catch(() => {});
        }
      });
      return { jobId, status: 'complete' };
    } catch (error) {
      const message = String(error?.message || error).slice(0, 500);
      await patchJob(this.env, jobId, (j) => { j.status = 'failed'; j.error = message; }).catch(() => {});
      throw error;
    }
  }
}
