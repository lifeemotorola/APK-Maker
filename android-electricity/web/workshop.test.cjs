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
for (const f of ['engine.js', 'workshop.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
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

if (failures) { console.log('\n' + failures + ' WORKSHOP TEST(S) FAILED'); process.exit(1); }
console.log('\nALL WORKSHOP TESTS PASSED');
