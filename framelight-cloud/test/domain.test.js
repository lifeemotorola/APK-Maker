import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProject, estimate, reserveBudget, RATE, MAX_DURATION_SECONDS } from '../src/domain.js';
const valid = { title: 'Launch film', ratio: '16:9', scenes: [{ prompt: 'A sunrise over Monrovia harbor', duration: 15 }] };
test('accepts a valid project and computes the 10 minute ceiling', () => {
  const project = validateProject({ ...valid, scenes: Array.from({ length: 40 }, () => ({ prompt: 'City flyover at dusk', duration: 15 })) });
  assert.equal(project.duration, 600);
  assert.equal(MAX_DURATION_SECONDS, 600);
  assert.equal(project.resolution, '720p');
});
test('rejects over-long, over-scene, bad ratio, empty prompts and bad titles', () => {
  assert.throws(() => validateProject({ ...valid, scenes: [{ prompt: 'x', duration: 15 }, { prompt: 'y', duration: 15 }].map(s => s).concat(Array.from({ length: 38 }, () => ({ prompt: 'z', duration: 15 }))).concat([{ prompt: 'over', duration: 1 }]) }), /10 minutes/);
  assert.throws(() => validateProject({ ...valid, ratio: '4:3' }), /ratio/);
  assert.throws(() => validateProject({ ...valid, title: '' }), /title/);
  assert.throws(() => validateProject({ ...valid, scenes: [{ prompt: '', duration: 5 }] }), /Scene 1/);
  assert.throws(() => validateProject({ ...valid, scenes: [{ prompt: 'ok', duration: 16 }] }), /1 to 15/);
  assert.throws(() => validateProject({ ...valid, scenes: Array.from({ length: 61 }, () => ({ prompt: 'ok', duration: 1 })) }), /60 scenes/);
});
test('estimate uses the catalog 720p rate and lands on the documented ~$42 for 10 minutes', () => {
  const project = validateProject({ ...valid, scenes: Array.from({ length: 40 }, () => ({ prompt: 'ok', duration: 15 })) });
  assert.equal(RATE, 0.07);
  assert.equal(estimate(project), 42);
});
test('budget reservation blocks spend past the cap and allows within it', () => {
  assert.equal(reserveBudget(10, 5, 50), 15);
  assert.throws(() => reserveBudget(48, 5, 50), /budget/i);
  assert.throws(() => reserveBudget(0, 1, 0), /budget/i);
});
