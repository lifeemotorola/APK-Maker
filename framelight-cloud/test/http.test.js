import test from 'node:test';
import assert from 'node:assert/strict';
import { timingSafeEqual, allowedCorsOrigin, publicJob } from '../src/http.js';
test('timingSafeEqual matches equal strings and rejects others', () => {
  assert.equal(timingSafeEqual('abc123', 'abc123'), true);
  assert.equal(timingSafeEqual('abc123', 'abc124'), false);
  assert.equal(timingSafeEqual('abc', 'abcd'), false);
  assert.equal(timingSafeEqual('', ''), true);
});
test('CORS allows loopback origins and configured origins only', () => {
  const env = { CORS_ORIGIN: 'https://studio.example.com' };
  assert.equal(allowedCorsOrigin(env, 'http://127.0.0.1:8090'), 'http://127.0.0.1:8090');
  assert.equal(allowedCorsOrigin(env, 'http://localhost'), 'http://localhost');
  assert.equal(allowedCorsOrigin(env, 'https://studio.example.com'), 'https://studio.example.com');
  assert.equal(allowedCorsOrigin(env, 'https://evil.example.com'), null);
  assert.equal(allowedCorsOrigin(env, ''), null);
});
test('publicJob strips storage keys and prompts, keeps progress', () => {
  const job = { id: 'a'.repeat(36), title: 't', status: 'generating', ratio: '16:9', resolution: '720p', duration: 10, estimateUsd: 0.7, createdAt: 'now', completedAt: null, error: null, outputKey: 'jobs/x/final.mp4', posterKey: null, scenes: [{ prompt: 'secret prompt', duration: 5, status: 'done', clipKey: 'jobs/x/clip-001.mp4' }] };
  const view = publicJob(job);
  assert.equal(view.hasOutput, true);
  assert.equal(view.scenes[0].status, 'done');
  assert.equal(JSON.stringify(view).includes('secret prompt'), false);
  assert.equal(JSON.stringify(view).includes('clip-001'), false);
});
