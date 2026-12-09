import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateUsd, formatUsd, formatClock, projectStats, clampSceneSeconds,
  normalizeEndpoint, MAX_TOTAL_SECONDS,
} from './core.js';
test('estimate uses the documented 720p rate', () => {
  assert.equal(estimateUsd(600), 42);
  assert.equal(estimateUsd(5), 0.35);
  assert.equal(formatUsd(0.35), '$0.35');
});
test('clock formats as m:ss', () => {
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(75), '1:15');
  assert.equal(formatClock(600), '10:00');
});
test('scene durations clamp to 1..15', () => {
  assert.equal(clampSceneSeconds(0), 1);
  assert.equal(clampSceneSeconds(16), 15);
  assert.equal(clampSceneSeconds(7), 7);
  assert.equal(clampSceneSeconds('12'), 12);
  assert.equal(clampSceneSeconds('nope'), 1);
});
test('projection stats gate the generate button honestly', () => {
  const ok = projectStats([{ prompt: 'Harbor at dawn', duration: 15 }]);
  assert.equal(ok.valid, true);
  assert.equal(ok.total, 15);
  assert.equal(ok.estimateUsd, 1.05);
  assert.equal(projectStats([]).valid, false);
  assert.equal(projectStats([{ prompt: '', duration: 5 }]).valid, false);
  const long = projectStats(Array.from({ length: 41 }, () => ({ prompt: 'scene', duration: 15 })));
  assert.equal(long.valid, false);
  assert.equal(long.total, 615);
});
test('600 seconds exactly is allowed and equals $42', () => {
  const ok = projectStats(Array.from({ length: 40 }, () => ({ prompt: 'scene', duration: 15 })));
  assert.equal(ok.total, MAX_TOTAL_SECONDS);
  assert.equal(ok.valid, true);
  assert.equal(ok.estimateUsd, 42);
});
test('endpoint normalization enforces https outside loopback', () => {
  assert.equal(normalizeEndpoint('https://framelight-cloud.me.workers.dev/').url, 'https://framelight-cloud.me.workers.dev');
  assert.equal(normalizeEndpoint('http://127.0.0.1:8787').ok, true);
  assert.equal(normalizeEndpoint('http://workers.example.com').ok, false);
  assert.equal(normalizeEndpoint('https://x.workers.dev/path').ok, false);
  assert.equal(normalizeEndpoint('nonsense').ok, false);
});
