/* Exercise gym validation - runs in Node, exits non-zero on failure.
 * Generates every topic x level for many seeds and proves: exercises are
 * deterministic, answers are finite and sensible, worked solutions are clean,
 * the typed answer and the displayed answer both grade as correct while every
 * distractor grades as wrong, multiple-choice views have 4 distinct options with
 * exactly one right one, and hand-checked examples match. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = vm.createContext({ Math, JSON, Object, Array, String, Number, Boolean, isFinite, parseInt, parseFloat });
ctx.window = ctx;
vm.runInContext(fs.readFileSync(path.join(__dirname, 'gym.js'), 'utf8'), ctx, { filename: 'gym.js' });
const G = ctx.ElecGym;

let failures = 0, shown = 0;
function check(name, ok, extra) {
  if (!ok) { failures++; if (shown++ < 40) console.log('FAIL ' + name + (extra ? '  (' + extra + ')' : '')); }
}
function okLine(name) { console.log('ok   ' + name); }

check('43 topics in 6 units', G.TOPICS.length === 43 && G.UNITS.length === 6, G.TOPICS.length + ' topics');
check('every topic belongs to a unit', G.TOPICS.every(t => G.unitById(t.unit)));
check('topic ids are unique', new Set(G.TOPICS.map(t => t.id)).size === G.TOPICS.length);
check('500+ exercise-book problems', G.bookTotal() >= 500, G.bookTotal());
okLine('catalogue: ' + G.TOPICS.length + ' topics, ' + G.bookTotal() + ' book exercises');

const SEEDS = 150;
let n = 0;
const BAD_TEXT = /undefined|NaN|Infinity|\[object|null/;
for (const t of G.TOPICS) {
  for (let L = 1; L <= 3; L++) {
    for (let s = 1; s <= SEEDS; s++) {
      const ex = G.make(t.id, L, s), tag = ex ? ex.key : t.id + ':' + L + ':' + s;
      n++;
      if (!ex) { check(tag + ' generated', false); continue; }
      const again = G.make(t.id, L, s);
      check(tag + ' deterministic', JSON.stringify(again) === JSON.stringify(ex));
      check(tag + ' parseKey round-trip', JSON.stringify(G.parseKey(ex.key)) === JSON.stringify(ex));
      check(tag + ' has a question', typeof ex.q === 'string' && ex.q.length > 10);
      check(tag + ' worked solution', Array.isArray(ex.steps) && ex.steps.length >= 1 && ex.steps.every(x => typeof x === 'string' && x.length));
      const text = ex.q + ' | ' + ex.steps.join(' | ') + ' | ' + ex.display + ' | ' + (ex.options || []).join(' | ');
      check(tag + ' clean text', !BAD_TEXT.test(text), text.slice(0, 200));
      if (ex.kind === 'num') {
        check(tag + ' finite answer', isFinite(ex.answer), ex.answer);
        check(tag + ' positive answer', ex.answer > 0, ex.answer + ' ' + ex.q);
        if (ex.integer) check(tag + ' integer answer', Number.isInteger(ex.answer));
        check(tag + ' exact answer accepted', G.check(ex, String(ex.answer)) === true);
        check(tag + ' displayed answer accepted', G.check(ex, ex.display.replace('$', '')) === true, ex.display + ' vs ' + ex.answer);
        check(tag + ' far answer rejected', G.check(ex, String(ex.answer * 1.5 + 1)) === false);
        check(tag + ' garbage gives null', G.check(ex, 'abc') === null);
      } else {
        check(tag + ' mcq has options', ex.options.length === 4 && ex.correct >= 0 && ex.correct < 4, ex.options.length);
        check(tag + ' mcq accepts right index', G.check(ex, ex.correct) === true);
        check(tag + ' mcq rejects others', [0, 1, 2, 3].filter(i => i !== ex.correct).every(i => G.check(ex, i) === false));
        if (ex.optColors) check(tag + ' colour swatches per option', ex.optColors.length === ex.options.length);
      }
      const c = G.choices(ex);
      check(tag + ' 4 distinct choices', c.options.length === 4 && new Set(c.options).size === 4, c.options.join(' / '));
      check(tag + ' one correct choice', c.correct >= 0 && c.correct < 4 && c.options[c.correct] === ex.display, c.options[c.correct] + ' vs ' + ex.display);
      if (ex.kind === 'num' && c.values) {
        c.values.forEach((v, i) => { if (i !== c.correct) check(tag + ' distractor ' + c.options[i] + ' is wrong', G.check(ex, String(v)) === false, c.options.join(' / ')); });
      }
      if (ex.visual) check(tag + ' visual', (ex.visual.type === 'svg' && /^<svg/.test(ex.visual.svg)) || (ex.visual.type === 'img' && fs.existsSync(path.join(__dirname, ex.visual.src))), ex.visual.src);
    }
  }
}
okLine('generated and graded ' + n + ' exercises');

// Hand-checked examples via the formatting helpers and colour code
check('fmt 3 s.f.', G.fmt(0.025531) === '0.0255' && G.fmt(4472) === '4472' && G.fmt(117.5) === '118');
check('eng prefixes', G.eng(0.025, 'A') === '25 mA' && G.eng(4700, '\u03A9') === '4.7 k\u03A9' && G.eng(1e-5, 'F') === '10 \u00B5F');
check('4-band 4.7 k is Yellow Violet Red Gold', G.bandsFor(4700, false).join() === 'Yellow,Violet,Red,Gold');
check('4-band 1 ohm is Brown Black Gold Gold', G.bandsFor(1, false).join() === 'Brown,Black,Gold,Gold');
check('5-band 249 k is Red Yellow White Orange Brown', G.bandsFor(249000, true).join() === 'Red,Yellow,White,Orange,Brown');
check('E12 round up', G.e12Up(150) === 150 && G.e12Up(151) === 180 && G.e12Up(445) === 470 && G.e12Up(9.5) === 10);
check('parse 1,500 and 0,5', G.parseNum('1,500') === 1500 && G.parseNum('0,5') === 0.5 && G.parseNum(' 12.5 V') === 12.5 && G.parseNum('-') === null);
// spot-check a specific generator by brute force over seeds
let ledOk = true;
for (let s = 1; s < 200; s++) {
  const e = G.make('led_resistor', 1, s);
  if (e.answer !== 150) ledOk = false; // 5 V, 2 V, 20 mA
}
check('LED 5 V / red / 20 mA = 150 ohm', ledOk);
let brk = true;
for (let s = 1; s < 300; s++) {
  const e = G.make('breaker_size', 1, s), A = Number(e.q.match(/draws (\d+) A/)[1]);
  const need = A * 1.25, std = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80].find(b => b >= need);
  if (e.answer !== std) brk = false;
}
check('breaker = next standard size >= 125 percent', brk);
let kcl = true;
for (let s = 1; s < 200; s++) {
  const e = G.make('kcl', 3, s), m = e.q.match(/leg A carries (\d+) A and leg B carries (\d+) A/);
  if (e.answer !== Math.abs(m[1] - m[2])) kcl = false;
}
check('split-phase neutral = |A - B|', kcl);
okLine('hand-checked examples');

// Daily workout
const d1 = G.daily('2026-12-01'), d2 = G.daily('2026-12-01'), d3 = G.daily('2026-12-02');
check('daily has 10 distinct topics', d1.length === 10 && new Set(d1.map(k => k.split(':')[0])).size === 10);
check('daily is deterministic per date', d1.join() === d2.join() && d1.join() !== d3.join());
check('daily keys all generate', d1.every(k => G.parseKey(k)));
check('book list', G.bookList('ohm_v').length === 12 && G.parseKey(G.bookList('ohm_v')[11]).level === 3);
okLine('daily workout and book');

// XP, mastery, badges
check('rank 0 = Apprentice', G.rank(0).title === 'Apprentice' && G.rank(0).level === 1);
check('rank 950 = Wireman', G.rank(950).title === 'Wireman' && G.rank(950).next === 1400);
check('rank max', G.rank(99999).next === null && G.rank(99999).pct === 1);
check('xp halves with a hint', G.xpFor(3, false) === 30 && G.xpFor(3, true) === 15);
check('mastery of last 10', G.mastery([1, 1, 1, 1, 1, 1, 1, 1, 1, 0]) === 0.9 && G.mastery([]) === 0 && G.mastery([1, 1]) === 0.2);
const none = G.badges({ correct: 0, dailyDone: 0, perfectDaily: 0, streak: 0, speedBest: 0, bestCombo: 0, mastered: 0, unitsMastered: 0, book: 0, fixed: 0 });
const all = G.badges({ correct: 5000, dailyDone: 30, perfectDaily: 3, streak: 30, speedBest: 40, bestCombo: 40, mastered: 43, unitsMastered: 6, book: G.bookTotal(), fixed: 50, workshop: 20, practice: 20, energy: 20 });
check('20 badges, none at start, all at the end', none.length === 20 && none.every(b => !b.got) && all.every(b => b.got));
okLine('ranks, mastery and badges');

if (failures) { console.error('\n' + failures + ' GYM TEST(S) FAILED'); process.exit(1); }
console.log('\nALL GYM TESTS PASSED (' + G.TOPICS.length + ' skills, ' + n + ' generated exercises)');
