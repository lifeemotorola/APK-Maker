/* Hands-on Wiring Workshop validation — runs in Node, exits non-zero on failure.
 * Loads engine.js + workshop.js (browser classic scripts) into a VM context and
 * proves every job-sheet solution passes inspection with 3 stars, and that real
 * wiring mistakes (shorts, switched neutral, reversed / open outlet conductors,
 * missing grounds, colour code) are caught by the live MNA simulation. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = vm.createContext({ Math, JSON, Object, Array, String, Number, Boolean, isFinite, parseInt, parseFloat });
ctx.window = ctx;
for (const f of ['engine.js', 'workshop.js', 'wclass.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
const WS = ctx.ElecWorkshop;

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? '  (' + extra + ')' : ''));
  if (!ok) failures++;
}
const W = list => list.map(s => ({ a: s[0], b: s[1], color: s[2] }));

for (const m of WS.MISSIONS) {
  if (m.free) continue;
  const r = WS.inspect(m.id, { wires: W(m.solution) });
  check(m.id + ' job-sheet solution passes with 3 stars', r.pass && r.stars === 3,
    r.functional.concat(r.codes).filter(x => !x.ok).map(x => x.title + ': ' + x.detail).join(' | '));
}

// Live electrical behaviour: lamp at full 100 W, switch controls it.
const m1 = W(WS.missionById('w1').solution);
let s = WS.simulate('w1', { wires: m1, power: true, tripped: false, sw: { sw1: true }, tester: {} });
check('w1 lamp draws ~100 W at 120 V', Math.abs(s.lamps.lamp1.watts - 100) < 1, s.lamps.lamp1.watts.toFixed(2) + ' W');
check('w1 load current ~0.833 A', Math.abs(s.totalAmps - 0.8333) < 0.01, s.totalAmps.toFixed(4) + ' A');
s = WS.simulate('w1', { wires: m1, power: true, tripped: false, sw: { sw1: false }, tester: {} });
check('w1 switch OFF darkens lamp', !s.lamps.lamp1.on);
s = WS.simulate('w1', { wires: m1, power: false, tripped: false, sw: { sw1: true }, tester: {} });
check('w1 MAIN OFF de-energises lamp', !s.lamps.lamp1.on);

// Dead short (switched leg spliced into neutral nut) trips the 15 A breaker.
const shortW = m1.concat(W([['jb.B', 'jb.C', 'black']]));
s = WS.simulate('w1', { wires: shortW, power: true, tripped: false, sw: { sw1: true }, tester: {} });
check('short circuit trips branch breaker', s.tripped && s.faultAmps > 15, s.faultAmps.toExponential(2) + ' A');
let r = WS.inspect('w1', { wires: shortW });
check('short circuit fails inspection', !r.pass);

// Switched neutral works but is a code violation.
const sn = W([['panel.load', 'jb.A', 'black'], ['jb.A', 'lamp1.L', 'black'], ['lamp1.N', 'jb.B', 'white'], ['jb.B', 'sw1.s1', 'white'], ['sw1.s2', 'jb.C', 'white'], ['jb.C', 'panel.nb1', 'white'],
  ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green'], ['jb.G', 'sw1.g', 'green']]);
r = WS.inspect('w1', { wires: sn });
const snCode = r.codes.find(c => /neutral/i.test(c.title) && /Switch/.test(c.title));
check('switched neutral flagged by inspector', snCode && !snCode.ok, snCode && snCode.detail);
check('switched neutral loses stars', r.stars < 3, 'stars=' + r.stars);

// Missing grounds and colour-code mistakes.
const noGround = W(WS.missionById('w1').solution.filter(x => x[2] !== 'green'));
r = WS.inspect('w1', { wires: noGround });
check('missing grounds flagged', r.codes.some(c => /ground/i.test(c.title) && !c.ok));
const badColor = m1.map(w => (w.a === 'panel.nb1' ? Object.assign({}, w, { color: 'black' }) : w));
r = WS.inspect('w1', { wires: badColor });
check('black conductor on neutral flagged', r.codes.some(c => /Colour/.test(c.title) && !c.ok));

// Receptacle tester patterns from real MNA node voltages.
function tester(list) { return WS.simulate('w2', { wires: W(list), power: true, tripped: false, sw: {}, tester: { out1: true } }).testers.out1.code; }
check('outlet correct', tester(WS.missionById('w2').solution) === 'correct');
check('outlet hot/neutral reversed', tester([['panel.load', 'jb.A', 'black'], ['jb.A', 'out1.n1', 'black'], ['panel.nb1', 'jb.B', 'white'], ['jb.B', 'out1.h1', 'white'], ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'out1.g', 'green']]) === 'hot-neutral-rev');
check('outlet open ground', tester([['panel.load', 'jb.A', 'black'], ['jb.A', 'out1.h1', 'black'], ['panel.nb1', 'jb.B', 'white'], ['jb.B', 'out1.n1', 'white']]) === 'open-ground');
check('outlet open neutral', tester([['panel.load', 'jb.A', 'black'], ['jb.A', 'out1.h1', 'black'], ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'out1.g', 'green']]) === 'open-neutral');
check('outlet open hot', tester([['panel.nb1', 'jb.B', 'white'], ['jb.B', 'out1.n1', 'white'], ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'out1.g', 'green']]) === 'open-hot');

// 3-way: every switch toggles the light.
const m5 = W(WS.missionById('w5').solution);
const combos = [[true, true, true], [true, false, false], [false, true, false], [false, false, true]];
for (const c of combos) {
  s = WS.simulate('w5', { wires: m5, power: true, tripped: false, sw: { sw1: c[0], sw2: c[1] }, tester: {} });
  check('3-way sw1=' + (c[0] ? 'UP' : 'DN') + ' sw2=' + (c[1] ? 'UP' : 'DN') + ' -> lamp ' + (c[2] ? 'ON' : 'OFF'), s.lamps.lamp1.on === c[2]);
}

// Empty board never passes.
check('empty board fails inspection', !WS.inspect('w2', { wires: [] }).pass);
// Hint walks the job sheet.
const h = WS.nextHint(WS.missionById('w1'), W(WS.missionById('w1').solution.slice(0, 3)));
check('next-wire hint follows job sheet', h && h.index === 3);

// Wiring class: every guided lesson explains each job-sheet step exactly once.
const WC = ctx.ElecWiringClass;
check('wiring class has 9 lessons', WC.LESSONS.length === 9);
for (const L of WC.LESSONS) {
  if (L.mission) {
    const m = WS.missionById(L.mission);
    check(L.id + ' guided steps match ' + m.id + ' (' + m.solution.length + ')', m.id === L.mission && (L.whys || []).length === m.solution.length, (L.whys || []).length + ' whys');
  }
  check(L.id + ' quiz answers valid', L.quiz.length >= 3 && L.quiz.every(q => q.a >= 0 && q.a < q.o.length && q.why));
}
// 2-gang switch: each gang controls its own lamp.
const m8 = W(WS.missionById('w8').solution);
for (const c of [[true, true], [true, false], [false, true], [false, false]]) {
  s = WS.simulate('w8', { wires: m8, power: true, tripped: false, sw: { sw1: c[0], 'sw1:b': c[1] }, tester: {} });
  check('2-gang gang1=' + (c[0] ? 'ON' : 'OFF') + ' gang2=' + (c[1] ? 'ON' : 'OFF'), s.lamps.lamp1.on === c[0] && s.lamps.lamp2.on === c[1]);
}
// Pigtailed receptacles both correct.
s = WS.simulate('w7', { wires: W(WS.missionById('w7').solution), power: true, tripped: false, sw: {}, tester: { out1: true, out2: true } });
check('pigtailed receptacles both read CORRECT', s.testers.out1.code === 'correct' && s.testers.out2.code === 'correct');

if (failures) { console.log('\n' + failures + ' WORKSHOP TEST(S) FAILED'); process.exit(1); }
console.log('\nALL WORKSHOP TESTS PASSED');
