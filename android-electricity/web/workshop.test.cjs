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
for (const f of ['engine.js', 'appliances.js', 'workshop.js', 'practice.js', 'wclass.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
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
check('wiring class has 15 device lessons + 100 appliance lessons', WC.LESSONS.length === 115 && WC.applianceLessons().length === 100, WC.LESSONS.length + ' lessons');
for (const L of WC.LESSONS) {
  if (L.mission) {
    const m = WS.missionById(L.mission);
    const wy = L.whys || m.whys || [];
    check(L.id + ' guided steps match ' + m.id + ' (' + m.solution.length + ')', m.id === L.mission && wy.length === m.solution.length, wy.length + ' whys');
  }
  check(L.id + ' quiz answers valid', L.quiz.length >= 3 && L.quiz.every(q => q.a >= 0 && q.a < q.o.length && q.o.length >= 3 && new Set(q.o).size === q.o.length && q.why));
}
// ---- Appliance wiring class: 80 hands-on 120 V circuits + 20 sized 240 V circuits
{
  const AP = ctx.ElecAppliances;
  const AL = WC.applianceLessons();
  const ids = new Set(WC.LESSONS.map(l => l.id));
  check('lesson ids unique', ids.size === WC.LESSONS.length);
  const hands = AL.filter(l => l.mission), high = AL.filter(l => l.size);
  check('80 hands-on 120 V appliance lessons', hands.length === 80, hands.length);
  check('20 lessons for every 240 V appliance', high.length === 20 && AP.LIST.filter(a => a.volts === 240).every(a => high.some(l => l.appl === a.id)), high.length);
  check('appliance lessons cover all 13 categories', new Set(AL.map(l => l.cat)).size === AP.CATS.length);
  const keys = new Set(WC.APPL_MISSIONS.map(m => m.id.replace(/^a-/, '')));
  check('appliance missions unique per appliance', keys.size === WC.APPL_MISSIONS.length && WC.APPL_MISSIONS.length === 80);
  const imgOk = src => !src || src.charAt(0) !== '/' || fs.existsSync(path.join(__dirname, src));
  let bad = [], plugBad = [], deadBad = [], imgBad = [], layouts = {};
  for (const L of AL) {
    const a = AP.byId(L.appl);
    if (!a || !imgOk(L.device) || !L.anatomy.every(x => imgOk(x.img))) imgBad.push(L.id);
    if (L.size && !AP.practiceById(L.size)) bad.push(L.id + ' size job missing');
    if (!L.mission) continue;
    const m = WS.missionById(L.mission);
    if (m.id !== L.mission || m.appl !== a.id) { bad.push(L.id + ' mission'); continue; }
    layouts[m.layout] = (layouts[m.layout] || 0) + 1;
    if ((m.whys || []).length !== m.solution.length) bad.push(L.id + ' whys');
    const r = WS.inspect(m.id, { wires: W(m.solution) });
    if (!r.pass || r.stars !== 3) bad.push(L.id + ': ' + r.functional.filter(f => !f.ok).map(f => f.title + ' ' + f.detail).join('; '));
    if (m.plug) {
      const out = Object.keys(m.plug)[0];
      if (!m.checks.some(c => c.expect[out] === 'run')) plugBad.push(L.id);
      // Real appliance load solved on the MNA board: draws its rated current.
      const s2 = WS.simulate(m.id, { wires: W(m.solution), power: true, tripped: false, sw: Object.assign({}, m.checks.find(c => c.expect[out] === 'run').set), tester: {}, plug: m.plug });
      const pl = s2.plugs[out];
      if (!pl || !pl.running || Math.abs(pl.amps - a.amps) / a.amps > 0.05 || s2.tripped) plugBad.push(L.id + ' ' + (pl ? pl.amps.toFixed(2) + '/' + a.amps.toFixed(2) : 'none'));
      // Lift the hot conductor feeding the appliance receptacle: the run check must fail.
      const hotT = /^gf/.test(out) ? [out + '.lh'] : [out + '.h1', out + '.h2'];
      const cut = m.solution.filter(w => !hotT.includes(w[0]) && !hotT.includes(w[1]));
      const r2 = WS.inspect(m.id, { wires: W(cut) });
      if (r2.pass || !r2.functional.some(f => !f.ok && /did not run/.test(f.detail))) deadBad.push(L.id);
    }
  }
  check('every appliance job sheet passes inspection with 3 stars', !bad.length, bad.slice(0, 4).join(' | '));
  check('every plugged appliance runs at its rated current on the MNA board', !plugBad.length, plugBad.slice(0, 4).join(' | '));
  check('inspection catches a dead appliance receptacle', !deadBad.length, deadBad.slice(0, 4).join(' | '));
  check('appliance lesson images bundled', !imgBad.length, imgBad.join(','));
  check('appliance jobs use all 4 enclosures', ['J', 'S', 'L', 'D'].every(k => layouts[k] > 0), JSON.stringify(layouts));
  check('appliance lessons have 5+ quiz questions', AL.every(l => l.quiz.length >= 5));
  const gfK = WS.missionById('a-kettle');
  const st = WS.simulate('a-kettle', { wires: W(gfK.solution), power: true, tripped: false, sw: { 'gf1:trip': true }, tester: {}, plug: gfK.plug });
  check('GFCI TEST cuts the kettle on the protected countertop outlet', !st.plugs.out2.running);
  check('switched outlet: switch OFF stops the desk lamp', WS.inspect('a-desklamp', { wires: W(WS.missionById('a-desklamp').solution) }).functional.some(f => /stops/.test(f.title) && f.ok));
  check('groups: devices + 13 appliance categories', WC.groups().length === 14 && WC.groups().reduce((n, g) => n + g.count, 0) === 115);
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

// ---- Practice lab: 100+ generated hands-on jobs, every one proven on the MNA solver
const PR = ctx.ElecPractice;
check('practice lab has at least 100 jobs', PR.PRACTICES.length >= 100, PR.PRACTICES.length + ' jobs');
check('practice lab covers 4 enclosures', ['J', 'S', 'L', 'D'].every(k => PR.PRACTICES.some(p => p.layout === k && p.category === 'build')));
check('practice lab has 60+ troubleshooting calls', PR.fixes().length >= 60, PR.fixes().length + ' calls');
let solBad = [], faultBad = [], idsSeen = {};
for (const p of PR.PRACTICES) {
  if (idsSeen[p.id]) solBad.push('dup ' + p.id); idsSeen[p.id] = 1;
  const r = WS.inspect(p.id, { wires: W(p.solution) });
  if (!(r.pass && r.stars === 3)) solBad.push(p.id);
  if (p.whys.length !== p.solution.length) solBad.push(p.id + ' whys');
  if (p.start) {
    const r2 = WS.inspect(p.id, { wires: W(p.start) });
    if (r2.pass) faultBad.push(p.id);
  }
}
check('every practice solution passes inspection with 3 stars', !solBad.length, solBad.slice(0, 5).join(', '));
check('every service-call board fails until fixed', !faultBad.length, faultBad.slice(0, 5).join(', '));
// GFCI behaviour
const g1 = PR.byId('p-gfci1-J');
s = WS.simulate(g1.id, { wires: W(g1.solution), power: true, tripped: false, sw: {}, tester: { gf1: true, out1: true } });
check('GFCI armed: face + downstream CORRECT', s.testers.gf1.code === 'correct' && s.testers.out1.code === 'correct' && s.gfci.gf1.closed);
s = WS.simulate(g1.id, { wires: W(g1.solution), power: true, tripped: false, sw: { 'gf1:trip': true }, tester: { gf1: true, out1: true } });
check('GFCI TEST: face and downstream dead', s.testers.gf1.code === 'open-hot' && s.testers.out1.code === 'open-hot');
const gl = PR.byId('f-gfci1-gfload');
s = WS.simulate(gl.id, { wires: W(gl.start), power: true, tripped: false, sw: {}, tester: { gf1: true, out1: true } });
check('GFCI fed on LOAD: face dead, will not reset', s.testers.gf1.code === 'open-hot' && !s.gfci.gf1.linePowered);
const gu = PR.byId('f-gfci1-gfunprot');
s = WS.simulate(gu.id, { wires: W(gu.start), power: true, tripped: false, sw: { 'gf1:trip': true }, tester: { gf1: true, out1: true } });
check('Outlet on GFCI LINE side stays live after TEST (unprotected)', s.testers.out1.code === 'correct');
// Dimmer
const dmp = PR.byId('p-dimmer-J');
const dimW = lv => WS.simulate(dmp.id, { wires: W(dmp.solution), power: true, tripped: false, sw: { dm1: true, 'dm1:dim': lv }, tester: {} }).lamps.lamp1.watts;
check('dimmer 100% = 100 W, 50% = 50 W, 25% = 25 W', Math.abs(dimW(1) - 100) < 2 && Math.abs(dimW(0.5) - 50) < 2 && Math.abs(dimW(0.25) - 25) < 2, [dimW(1), dimW(0.5), dimW(0.25)].map(x => x.toFixed(1)).join('/'));
// Fan
const fp = PR.byId('p-fan-D');
s = WS.simulate(fp.id, { wires: W(fp.solution), power: true, tripped: false, sw: { sw1: true }, tester: {} });
check('fan on surface conduit spins at 60 W', s.lamps.fan1.on && Math.abs(s.lamps.fan1.watts - 60) < 2);
// 4-way truth table (8 combos are the checks themselves)
check('4-way circuit has 8 verified switch combinations', PR.byId('p-fourway-S').checks.length === 8);
// Switched neutral fault is caught by the inspector, not by the lamp
const swn = PR.byId('f-switched-swneu');
const rs = WS.inspect(swn.id, { wires: W(swn.start) });
check('switched neutral: lamp works but inspection fails on code', rs.functional.every(f => f.ok) && !rs.pass && rs.codes.some(c => !c.ok && /neutral/i.test(c.title)));
// Dead short fault trips the breaker
const sh = PR.byId('f-switched-short');
s = WS.simulate(sh.id, { wires: W(sh.start), power: true, tripped: false, sw: { sw1: true }, tester: {} });
check('dead-short service call trips the breaker when switched ON', s.tripped);

// ---- Auto fill: auto colour + assisted "Fill wire" ----
{
  const jobs = WS.MISSIONS.concat(WS.extraMissions()).filter(m => !m.free && m.solution);
  let total = 0, same = 0, missing = 0, codeOk = 0, failedJobs = [];
  for (const m of jobs) {
    const wires = [];
    for (const s of m.solution) {
      const c = WS.autoColorForPair(m.id, wires, s[0], s[1]);
      total++; if (!c) missing++; else if (c === s[2]) same++;
      wires.push({ a: s[0], b: s[1], color: c || s[2] });
    }
    const r = WS.inspect(m.id, { wires });
    if (r.pass && r.stars === 3) codeOk++; else if (failedJobs.length < 3) failedJobs.push(m.id);
  }
  check('auto colour: every job wired with auto-picked colours passes inspection with 3 stars', codeOk === jobs.length, codeOk + ' / ' + jobs.length + ' ' + failedJobs.join(' '));
  check('auto colour matches the job sheet colour for 90%+ of conductors', same / total >= 0.9 && missing <= 10, same + ' / ' + total + ', no opinion ' + missing);
  const w1 = WS.missionById('w1'), t1 = WS.buildTerminals(w1);
  const silver = t1.order.find(id => t1.map[id].kind === 'silver'), greenT = t1.order.find(id => t1.map[id].kind === 'green');
  check('auto colour: untouched silver screw = white, green screw = green', WS.autoColorFor('w1', [], silver) === 'white' && WS.autoColorFor('w1', [], greenT) === 'green');
  check('auto colour: breaker LOAD is a black hot', WS.autoColorFor('w1', [], 'panel.load') === 'black');
  const n = w1.solution.length, sol = W(w1.solution), keys = sol.map(w => (w.a < w.b ? w.a + '|' + w.b : w.b + '|' + w.a));
  check('assisted fill: no auto-filled wires keeps 3 stars', WS.assistInfo('w1', sol, []).cap === 3);
  check('assisted fill: one auto-filled wire caps at 2 stars', JSON.stringify(WS.assistInfo('w1', sol, keys.slice(0, 1))) === JSON.stringify({ count: 1, cap: 2 }));
  check('assisted fill: auto-filling most of the job caps at 1 star', WS.assistInfo('w1', sol, keys).cap === 1 && WS.assistInfo('w1', sol, keys).count === n);
  check('assisted fill: removed auto-filled wires no longer count', WS.assistInfo('w1', sol.slice(1), keys.slice(0, 1)).count === 0);
  // nextHint walks the whole job sheet in order: filling every step yields a passing board
  const filled = [];
  for (let i = 0; i < 60; i++) { const h = WS.nextHint(w1, filled); if (!h) break; filled.push({ a: h.a, b: h.b, color: h.color }); }
  check('assisted fill: repeated Fill wire completes the job and passes', filled.length === n && WS.inspect('w1', { wires: filled }).pass);
}

if (failures) { console.log('\n' + failures + ' WORKSHOP TEST(S) FAILED'); process.exit(1); }
console.log('\nALL WORKSHOP TESTS PASSED');
