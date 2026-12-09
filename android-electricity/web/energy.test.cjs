/* Energy & Solar Designer validation - runs in Node, exits non-zero on failure.
 * Loads engine.js + appliances.js + energy.js into a VM context and proves the
 * daily load profile conserves energy, the NEC 220.82 dwelling calculation
 * matches a hand calculation, the panel schedule is balanced, the solar design
 * survives its own 24-hour simulation (and undersized systems do not), and
 * every design challenge's answer earns 3 stars. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = vm.createContext({ Math, JSON, Object, Array, String, Number, Boolean, isFinite, parseInt, parseFloat });
ctx.window = ctx;
for (const f of ['engine.js', 'appliances.js', 'energy.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
const A = ctx.ElecAppliances, E = ctx.ElecEnergy;

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? '  (' + extra + ')' : ''));
  if (!ok) failures++;
}
const near = (a, b, tol) => Math.abs(a - b) <= (tol || 1e-6) * Math.max(1, Math.abs(b));

// Daily profile conserves energy
for (const p of E.PRESETS) {
  const items = E.presetItems(p.id), prof = E.profile(items);
  const want = items.reduce((s, it) => s + A.byId(it.id).watts * it.qty * it.hours, 0);
  check('profile conserves energy: ' + p.id, near(prof.dailyWh, want, 1e-9), Math.round(prof.dailyWh) + ' Wh');
}
check('profile has 24 hours', E.profile(E.presetItems('family')).load.length === 24);
check('lights are used in the evening, not at noon', (() => { const p = E.profile([{ id: 'led', qty: 10, hours: 6 }]); return p.load[20] > 0 && p.load[12] === 0; })());
check('a fridge runs around the clock', (() => { const p = E.profile([{ id: 'fridge', qty: 1, hours: 8 }]); return p.load.every(x => x > 0); })());
check('PV shape sums to 1 and is zero at night', near(E.PV_SHAPE.reduce((s, x) => s + x, 0), 1, 1e-9) && E.PV_SHAPE[2] === 0 && E.PV_SHAPE[12] > E.PV_SHAPE[8]);

// NEC 220.82 hand calculation: 1500 sq ft, kitchen (no laundry), 12 kW range, 4.5 kW water heater
const home = { area: 1500, rooms: [{ id: 'k', type: 'kitchen', name: 'Kitchen', items: [{ id: 'range', qty: 1, hours: 1 }, { id: 'waterheater', qty: 1, hours: 3 }, { id: 'led', qty: 2, hours: 4 }] }] };
const L = E.homeLoad(home);
// general 4500 + small appl 3000 + range 12000 + water heater 4500 = 24000 VA; 10000 + 0.4 x 14000 = 15600 VA
check('NEC 220.82 general subtotal', near(L.subtotal, 24000), L.subtotal);
check('NEC 220.82 first 10 kVA + 40 percent of the rest', near(L.generalDemand, 15600), L.generalDemand);
check('demand / 240 V gives the service current', near(L.amps, 15600 / 240), L.amps.toFixed(1));
check('minimum 100 A service', L.service === 100);
const big = E.homeLoad({ area: 3000, rooms: [{ id: 'x', type: 'living', name: 'X', items: [{ id: 'centralac', qty: 1, hours: 8 }, { id: 'range', qty: 1, hours: 1 }, { id: 'dryer', qty: 1, hours: 1 }, { id: 'ev2', qty: 1, hours: 4 }, { id: 'waterheater', qty: 1, hours: 3 }] }] });
check('large house needs a bigger service', big.service >= 125, big.service + ' A, ' + Math.round(big.demandVA) + ' VA');
check('cooling counted at 100 percent', big.hvac.va >= A.byId('centralac').va - 1);
const def = E.homeLoad(E.defaultHome());
check('panel schedule balanced within 15 percent', def.panel.imbalance <= 0.15, Math.round(def.panel.imbalance * 100) + '%');
check('240 V loads use two-pole breakers on both legs', def.panel.circuits.filter(c => c.poles === 2).every(c => c.leg === 'AB'));
check('two kitchen small-appliance circuits', def.panel.circuits.filter(c => c.kind === 'sa').length === 2);
check('every breaker protects its wire', def.panel.circuits.every(c => A.AMPACITY[c.awg] >= c.breaker));

// Solar design survives its own simulation, undersized ones do not
for (const p of E.PRESETS) {
  for (const mode of ['offgrid', 'backup']) {
    const items = E.presetItems(p.id), opts = { mode, gridHours: 8 };
    const d = E.design(items, opts);
    const sim = E.simulate(items, Object.assign({}, opts, { arrayW: d.arrayW, batteryWh: d.battery.wh, inverter: d.inverter }));
    check('design ' + p.id + ' / ' + mode + ' never sheds load on a sunny day', sim.totals.shed < 1, 'inverter ' + d.inverter + ' W, ' + d.panels + ' panels, ' + Math.round(d.battery.wh) + ' Wh, min ' + Math.round(sim.totals.minSoc * 100) + '%');
    check('inverter covers running x 1.25 and surge / 2: ' + p.id, d.inverter >= d.runningW * 1.25 && d.inverter * 2 >= d.surgeW);
    check('MPPT rating covers array current: ' + p.id, d.mppt * d.mpptUnits >= d.mpptAmps - 1e-6);
  }
}
const fam = E.presetItems('family'), dF = E.design(fam, {});
let s = E.simulate(fam, { arrayW: dF.arrayW, batteryWh: dF.battery.wh * 0.12, inverter: dF.inverter });
check('an eighth of the battery sheds load at night', s.totals.shed > 100, Math.round(s.totals.shed) + ' Wh');
s = E.simulate(fam, { arrayW: dF.arrayW, batteryWh: dF.battery.wh * 0.12, inverter: dF.inverter, generator: true });
check('auto-start generator covers the gap', s.totals.shed < 1 && s.totals.genHours > 0, s.totals.genHours + ' h');
s = E.simulate(fam, { arrayW: dF.arrayW, batteryWh: dF.battery.wh, inverter: dF.inverter }, 0.3);
const sunny = E.simulate(fam, { arrayW: dF.arrayW, batteryWh: dF.battery.wh, inverter: dF.inverter });
check('heavy rain makes less solar than a sunny day', s.totals.pv < sunny.totals.pv * 0.35);
s = E.simulate(fam, { arrayW: dF.arrayW, batteryWh: dF.battery.wh, inverter: 300 });
check('undersized inverter overloads', s.totals.overload > 0 && s.totals.shed > 0);
const bk = E.simulate(fam, { mode: 'backup', gridHours: 8, arrayW: 0, batteryWh: dF.battery.wh, inverter: dF.inverter });
check('backup mode draws from the grid while it is on', bk.totals.grid > 0 && bk.hours.filter(x => x.grid).length === 8);
check('battery never goes below its depth-of-discharge floor', sunny.hours.every(x => x.soc >= sunny.floor - 1e-9));
const lead = E.design(fam, { chem: 'lead' });
check('lead-acid needs a bigger bank than lithium (50 vs 90 percent usable)', lead.battery.wh > dF.battery.wh);

// Challenges
const C = E.CHALLENGES;
check('at least 40 design challenges', C.length >= 40, C.length);
check('unique challenge ids', new Set(C.map(c => c.id)).size === C.length);
let bad = [];
for (const c of C) {
  const g = c.type === 'solar' ? E.gradeSolar(c, c.answer) : c.type === 'service' ? E.gradeService(c, c.answer) : E.gradeGen(c, c.answer);
  if (!(g.pass && g.stars === 3)) bad.push(c.id);
  if (c.type === 'solar' && !E.batteryOptions(c).some(o => Math.abs(o.wh - c.answer.batteryWh) < 1)) bad.push(c.id + ':option');
}
check('every challenge answer passes with 3 stars', bad.length === 0, bad.join(','));
bad = C.filter(c => c.type === 'solar').filter(c => E.gradeSolar(c, { inverter: c.answer.inverter, batteryWh: E.batteryOptions(c)[0].wh * 0.25, panels: 1 }).pass).map(c => c.id);
check('starved solar designs fail', bad.length === 0, bad.join(','));
bad = C.filter(c => c.type === 'gen').filter(c => E.gradeGen(c, { genset: 1000 }).pass && c.answer.genset > 1000).map(c => c.id);
check('undersized generators fail', bad.length === 0, bad.join(','));
bad = C.filter(c => c.type === 'service' && c.answer.service > 100).filter(c => E.gradeService(c, { service: 100 }).pass).map(c => c.id);
check('undersized services fail', bad.length === 0, bad.join(','));

if (failures) { console.error('\n' + failures + ' ENERGY TEST(S) FAILED'); process.exit(1); }
console.log('\nALL ENERGY TESTS PASSED (' + C.length + ' design challenges)');
