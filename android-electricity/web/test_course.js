/* ============================================================================
 * ElecSim — course validator (build time, Node/ESM).
 * Loads the generated topics.json, then for every lesson that ships a live
 * circuit it solves it with engine.js (DC or AC) and asserts:
 *   - the solve succeeds (ok) with finite branch currents and node voltages,
 *   - the circuit actually has a conducting path (non-trivial current somewhere),
 *   - every quiz answer index is valid and every lesson has >= 1 question.
 * Exits non-zero on the first broken lesson so a bad circuit can never ship.
 * ==========================================================================*/
import { readFileSync, readdirSync } from 'node:fs';

function loadEngine() {
  const code = readFileSync(new URL('./engine.js', import.meta.url), 'utf8');
  const module = { exports: {} };
  const window = {};
  const fn = new Function('module', 'window', code + '\n;return (window.ElecEngine) ? window.ElecEngine : module.exports;');
  return fn(module, window);
}
const E = loadEngine();

const dir = process.argv[2] || 'data';
const course = JSON.parse(readFileSync(dir + '/topics.json', 'utf8'));

let failures = 0, checked = 0, lessonsWithQuiz = 0;
function fail(id, msg) { console.log('  FAIL [' + id + '] ' + msg); failures++; }

function isFiniteNum(x) { return typeof x === 'number' && isFinite(x); }

course.topics.forEach(function (t) {
  // quiz integrity
  if (!t.quiz || !t.quiz.length) { fail(t.id, 'no quiz'); return; }
  lessonsWithQuiz++;
  t.quiz.forEach(function (q, qi) {
    if (!q.options || q.options.length < 2) fail(t.id, 'quiz ' + qi + ' needs >=2 options');
    if (typeof q.answer !== 'number' || q.answer < 0 || q.answer >= q.options.length) {
      fail(t.id, 'quiz ' + qi + ' answer index out of range (' + q.answer + ')');
    }
  });

  if (!t.circuit || !t.circuit.parts || !t.circuit.parts.length) return;
  checked++;
  const parts = t.circuit.parts;
  // check no two non-ground components overlap on the exact same midpoint
  const mids = new Set();
  parts.forEach(function (p) {
    if (p.type === 'ground') return;
    const tc = E.termCoords(p);
    const key = ((tc[0].x + tc[1].x) / 2) + ',' + ((tc[0].y + tc[1].y) / 2);
    if (mids.has(key)) fail(t.id, 'overlapping component at midpoint ' + key + ' (' + p.id + ')');
    mids.add(key);
  });
  const hasAC = parts.some(function (p) { return p.type === 'acsrc'; });
  const isDCCapBlock = !hasAC && parts.some(function (p) { return p.type === 'capacitor'; });
  let res;
  try {
    res = hasAC ? E.solveAC(parts, 50) : E.solveDC(parts);
  } catch (e) { fail(t.id, 'solver threw: ' + e.message); return; }
  if (!res || !res.ok) { fail(t.id, 'solve not ok'); return; }
  // finite checks
  let anyCurrent = false, badVal = false, maxI = 0;
  Object.keys(res.currents).forEach(function (k) {
    const c = res.currents[k];
    if (hasAC) { if (!isFiniteNum(c.re) || !isFiniteNum(c.im)) badVal = true; maxI = Math.max(maxI, Math.hypot(c.re, c.im)); }
    else { if (!isFiniteNum(c.re)) badVal = true; maxI = Math.max(maxI, Math.abs(c.re)); }
    if (maxI > 1e-9) anyCurrent = true;
  });
  Object.keys(res.voltages).forEach(function (k) {
    const v = res.voltages[k];
    if (hasAC) { if (!isFiniteNum(v.re) || !isFiniteNum(v.im)) badVal = true; }
    else if (!isFiniteNum(v.re)) badVal = true;
  });
  if (badVal) { fail(t.id, 'non-finite value in solution'); return; }
  if (!isDCCapBlock && !anyCurrent) { fail(t.id, 'circuit carries no current (open loop?)'); return; }
  if (!isDCCapBlock && maxI > 50) { fail(t.id, 'unrealistic short-circuit current in lesson: ' + maxI); return; }

  // targeted physics checks on key lessons
  function cur(id) { return hasAC ? Math.hypot((res.currents[id] || { re: 0, im: 0 }).re, (res.currents[id] || { re: 0, im: 0 }).im) : Math.abs((res.currents[id] || { re: 0 }).re); }
  if (t.id === 'b5') {
    const I = cur('am'); if (Math.abs(I - 0.009) > 1e-4) fail(t.id, 'Ohm law current expected ~0.009 A, got ' + I.toFixed(5));
  }
  if (t.id === 'b8') {
    const I = cur('am'); if (Math.abs(I - 0.03) > 1e-4) fail(t.id, 'series loop expected 0.03 A, got ' + I.toFixed(5));
  }
  if (t.id === 'b9') {
    if (Math.abs(cur('r1') - 0.09) > 1e-3 || Math.abs(cur('r2') - 0.045) > 1e-3) {
      fail(t.id, 'parallel branches expected 0.09 A and 0.045 A, got ' + cur('r1') + ' / ' + cur('r2'));
    }
  }
  if (t.id === 'i2') {
    if (Math.abs(cur('atot') - (cur('a1') + cur('a2'))) > 1e-5 || cur('a1') < 1e-3 || cur('a2') < 1e-3) {
      fail(t.id, 'KCL failed: atot=' + cur('atot') + ' vs a1+a2=' + (cur('a1') + cur('a2')));
    }
  }
  if (t.id === 'i7') {
    if (maxI > 1e-6) fail(t.id, 'DC capacitor should block steady current, got ' + maxI);
  }
  if (t.id === 'i11' && Math.abs(cur('d') - (9 - 0.6) / 100.5) > 1e-3) fail(t.id, 'diode current unexpected: ' + cur('d'));
  if (t.id === 'i12' && Math.abs(cur('d') - (5 - 2.0) / 220.5) > 1e-3) fail(t.id, 'LED current unexpected: ' + cur('d'));
  if (t.id === 'a3' && Math.abs(cur('am') - 0.1) > 1e-3) fail(t.id, 'AC RMS lesson current expected 0.1 A, got ' + cur('am'));
  console.log('  ok   ' + t.id + '  (' + (hasAC ? 'AC' : 'DC') + ', max |I|=' + maxI.toExponential(2) + ' A)');
});

console.log('\nLessons: ' + course.topics.length + ', with circuits: ' + checked + ', with quizzes: ' + lessonsWithQuiz);
if (failures) { console.log(failures + ' FAILURE(S)'); process.exit(1); }
console.log('ALL COURSE CHECKS PASSED');
