/* Appliance library validation - runs in Node, exits non-zero on failure.
 * Loads engine.js + appliances.js + workshop.js into a VM context and proves:
 * 100+ appliances with sane ratings, every size-challenge answer earns 3 stars,
 * every trip prediction matches the live MNA bench, every split has a safe plan,
 * quizzes are well formed, and appliances plugged into workshop outlets draw
 * the right current and overload the breaker realistically. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = vm.createContext({ Math, JSON, Object, Array, String, Number, Boolean, isFinite, parseInt, parseFloat });
ctx.window = ctx;
for (const f of ['engine.js', 'appliances.js', 'workshop.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
const A = ctx.ElecAppliances, WS = ctx.ElecWorkshop;

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? '  (' + extra + ')' : ''));
  if (!ok) failures++;
}

check('at least 100 appliances', A.LIST.length >= 100, A.LIST.length);
check('unique appliance ids', new Set(A.LIST.map(a => a.id)).size === A.LIST.length);
check('every category populated', A.CATS.every(c => A.LIST.some(a => a.cat === c.id)), A.CATS.length + ' categories');
check('every appliance has an image that exists', A.LIST.every(a => fs.existsSync(path.join(__dirname, a.img.replace(/^\//, '')))),
  A.LIST.filter(a => !fs.existsSync(path.join(__dirname, a.img.replace(/^\//, '')))).map(a => a.id).join(','));
check('current I = P / (V pf)', A.LIST.every(a => Math.abs(a.amps - a.watts / (a.volts * a.pf)) < 1e-6));
check('breaker protects the wire', A.LIST.every(a => A.AMPACITY[a.wire] >= a.breaker), A.LIST.filter(a => A.AMPACITY[a.wire] < a.breaker).map(a => a.id).join(','));
check('breaker covers design current', A.LIST.every(a => a.breaker >= a.designAmps - 1e-9));
check('kettle 1500 W draws 12.5 A', Math.abs(A.byId('kettle').amps - 12.5) < 1e-9);

let bad = [];
for (const a of A.LIST) {
  const qs = A.quizFor(a);
  if (qs.length < 4 || qs.some(q => !(q.o.length >= 3 && q.a >= 0 && q.a < q.o.length && new Set(q.o).size === q.o.length))) bad.push(a.id);
}
check('every appliance has a well-formed 4+ question quiz', bad.length === 0, bad.join(','));

const P = A.PRACTICE;
check('at least 100 appliance practice challenges', P.length >= 100, P.length);
check('unique practice ids', new Set(P.map(p => p.id)).size === P.length);
bad = P.filter(p => p.type === 'size').filter(p => { const g = A.gradeSize(p, p.answer); return !(g.pass && g.stars === 3); }).map(p => p.id);
check('every size answer passes with 3 stars', bad.length === 0, bad.join(','));
bad = P.filter(p => p.type === 'size').filter(p => {
  const g = A.gradeSize(p, { volts: p.answer.volts, breaker: 15, awg: '14' });
  return !(p.answer.breaker === 15 && p.answer.awg === '14') && g.pass;
}).map(p => p.id);
check('undersized circuits fail', bad.length === 0, bad.join(','));
bad = P.filter(p => p.type === 'trip').filter(p => {
  const s = A.simulateBench([{ volts: 120, breaker: p.breaker, awg: p.awg, length: p.length, loads: p.appl.map(id => ({ id, on: true })) }]);
  return s.circuits[0].tripped !== p.answer.trips;
}).map(p => p.id);
check('every trip prediction matches the MNA bench', bad.length === 0, bad.join(','));
check('trip set has both outcomes', P.some(p => p.type === 'trip' && p.answer.trips) && P.some(p => p.type === 'trip' && !p.answer.trips));
bad = P.filter(p => p.type === 'split').filter(p => {
  const set = p.appl.map(A.byId), b = A.bestSplit(set, 20), la = [], lb = [];
  set.forEach((a, i) => ((b.mask & (1 << i)) ? la : lb).push({ id: a.id, on: true }));
  const s = A.simulateBench([{ volts: 120, breaker: 20, awg: '12', length: p.length, loads: la }, { volts: 120, breaker: 20, awg: '12', length: p.length, loads: lb }]);
  return s.circuits.some(c => c.tripped);
}).map(p => p.id);
check('every split has a plan that holds', bad.length === 0, bad.join(','));

// Bench physics
let s = A.simulateBench([{ volts: 120, breaker: 15, awg: '14', length: 50, loads: [{ id: 'kettle', on: true }] }]);
check('kettle on 50 ft of 14 AWG: small voltage drop', s.circuits[0].drop > 0.005 && s.circuits[0].drop < 0.03, (s.circuits[0].drop * 100).toFixed(2) + '%');
s = A.simulateBench([{ volts: 120, breaker: 20, awg: '12', length: 25, loads: [{ id: 'kettle', on: true }, { id: 'toaster', on: true }] }]);
check('kettle + toaster trip a 20 A breaker', s.circuits[0].tripped, s.circuits[0].faultAmps.toFixed(1) + ' A');
const heater = A.LIST.find(a => a.cat === 'heat' && a.volts === 120 && a.watts === 1500);
s = A.simulateBench([{ volts: 120, breaker: 15, awg: '14', length: 150, loads: [{ id: heater.id, on: true }] }]);
check('heater on 150 ft of 14 AWG exceeds 3% drop', s.circuits[0].drop > A.MAX_DROP, (s.circuits[0].drop * 100).toFixed(1) + '%');
const big = A.LIST.find(a => a.volts === 240 && !a.neutral && a.watts >= 4000);
s = A.simulateBench([{ volts: 120, breaker: 50, awg: '6', length: 25, loads: [{ id: big.id, on: true }] }]);
check('240 V appliance on 120 V gets about a quarter power', s.circuits[0].loads[0].ratio < 0.3, big.id + ' ' + s.circuits[0].loads[0].ratio.toFixed(2));

// Workshop outlets accept real appliances
const W = list => list.map(x => ({ a: x[0], b: x[1], color: x[2] }));
const w2 = W(WS.missionById('w2').solution);
let ws = WS.simulate('w2', { wires: w2, power: true, tripped: false, sw: {}, tester: {}, plug: { out1: 'kettle' } });
check('kettle plugged into the workshop outlet draws ~12.5 A', ws.plugs.out1 && ws.plugs.out1.running && Math.abs(ws.plugs.out1.amps - 12.5) < 0.6 && !ws.tripped, ws.plugs.out1 && ws.plugs.out1.amps.toFixed(2));
ws = WS.simulate('w2', { wires: w2, power: true, tripped: false, sw: {}, tester: {}, plug: { out1: 'microwave' } });
check('microwave on the 20 A outlet holds', !ws.tripped);
const m2 = WS.MISSIONS.find(m => !m.free && m.devices.filter(d => d.type === 'outlet').length >= 2 && m.breaker <= 20);
if (m2) {
  const outs = m2.devices.filter(d => d.type === 'outlet').map(d => d.id);
  const plug = {}; plug[outs[0]] = 'kettle'; plug[outs[1]] = 'toaster';
  ws = WS.simulate(m2.id, { wires: W(m2.solution), power: true, tripped: false, sw: {}, tester: {}, plug });
  check('kettle + toaster on one ' + m2.breaker + ' A workshop circuit trips the breaker', ws.tripped, m2.id + ' ' + (ws.faultAmps || 0).toFixed(1) + ' A');
}

if (failures) { console.error('\n' + failures + ' APPLIANCE TEST(S) FAILED'); process.exit(1); }
console.log('\nALL APPLIANCE TESTS PASSED (' + A.LIST.length + ' appliances, ' + P.length + ' challenges)');
