/* 3D House validation - runs in Node, exits non-zero on failure.
 * Proves the house data is consistent with the Wiring Workshop jobs (every device placed,
 * on a solid wall or ceiling inside its room), and that the live model behaves like the real
 * circuits: switches, 3-way, 2-gang, dimmer, GFCI test, appliance loads and breaker trips. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = vm.createContext({ Math, JSON, Object, Array, String, Number, Boolean, isFinite, parseInt, parseFloat, Infinity });
ctx.window = ctx;
for (const f of ['engine.js', 'appliances.js', 'workshop.js', 'practice.js', 'wclass.js', 'house.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
const H = ctx.ElecHouse, WS = ctx.ElecWorkshop, A = ctx.ElecAppliances;

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? '  (' + extra + ')' : ''));
  if (!ok) failures++;
}

/* ------------------------------- data checks ------------------------------ */
check('11 parts of the house, 21 breakers', H.ROOMS.length === 11 && H.CIRCUITS.length === 21, H.ROOMS.length + ' rooms, ' + H.CIRCUITS.length + ' circuits');
check('every room has at least one circuit with a light or appliance', H.ROOMS.every(r => H.circuitsIn(r.id).length > 0));
check('rooms do not overlap', H.ROOMS.every((r, i) => H.ROOMS.every((q, j) => {
  if (i >= j) return true;
  const a = r.rect, b = q.rect;
  return a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
})));
const probs = [];
for (const c of H.CIRCUITS) {
  const m = WS.missionById(c.mission);
  if (!m) { probs.push(c.id + ': no job ' + c.mission); continue; }
  const devs = H.devicesOf(WS, c);
  for (const d of devs) {
    if (d.x == null || d.z == null) { probs.push(c.id + '.' + d.id + ' not placed'); continue; }
    const room = H.roomAt(d.x, d.z) || H.ROOMS.find(r => H.inRect(r.rect, d.x, d.z, 0.001));
    if (!room) probs.push(c.id + '.' + d.id + ' outside the house');
    if (d.face && d.face !== 'd' && !d.place.post && !H.onSolidWall(d.x, d.z)) probs.push(c.id + '.' + d.id + ' is not on a solid wall');
    if (d.face === 'd' && !(d.y > 2.4)) probs.push(c.id + '.' + d.id + ' ceiling device too low');
  }
  Object.keys(c.place).forEach(k => { if (!m.devices.some(d => d.id === k)) probs.push(c.id + ': placed device ' + k + ' is not in job ' + c.mission); });
  Object.keys(c.plugs).forEach(k => {
    const dv = m.devices.find(d => d.id === k);
    if (!dv || (dv.type !== 'outlet' && dv.type !== 'gfci')) probs.push(c.id + ': plug ' + k + ' is not a receptacle');
    if (!A.byId(c.plugs[k].appl)) probs.push(c.id + ': unknown appliance ' + c.plugs[k].appl);
  });
}
check('every job device is placed on a wall, ceiling or post inside the house', probs.length === 0, probs.slice(0, 4).join(' | '));
check('every job-sheet solution still passes inspection with 3 stars', H.CIRCUITS.every(c => {
  const m = WS.missionById(c.mission);
  const r = WS.inspect(m.id, { wires: m.solution.map(s => ({ a: s[0], b: s[1], color: s[2] })) });
  return r.pass && r.stars === 3;
}));
const ext = H.WALLS.filter(w => w.ext && w.kind === 'wall').length, inner = H.WALLS.filter(w => !w.ext && w.kind === 'wall').length;
check('walls derived: exterior + interior pieces, every door cut once', ext > 10 && inner > 10 && H.DOORS.every(d => H.WALLS.filter(w => w.id === d.id).length === 1), ext + ' ext, ' + inner + ' int');
check('6+ windows cut into exterior walls', H.WALLS.filter(w => w.kind === 'window').length >= 6 && H.WALLS.filter(w => w.kind === 'window').every(w => w.ext));
check('service panel hangs on a solid garage wall', H.onSolidWall(H.PANEL.x, H.PANEL.z) && H.roomAt(H.PANEL.x, H.PANEL.z + 0.1).id === 'garage');
check('breaker trip curve: none at 100%, slower at small overloads, instant at 5x', H.tripDelay(1) === Infinity && H.tripDelay(1.1) > H.tripDelay(1.6) && H.tripDelay(1.6) > H.tripDelay(2.5) && H.tripDelay(6) === 0);

/* -------------------------------- live model ------------------------------ */
let house = H.create({ workshop: WS, appliances: A, state: null });
let s = house.solve();
check('a new house is dark: nothing energized, 0 W', s.done === 0 && s.watts === 0 && s.amps === 0);
house.toggle('living', 'sw1');
check('switches do nothing before the circuit is wired', house.solve().circuits.living.amps === 0);
house.markDone('living', 3);
s = house.solve();
const lv = s.circuits.living;
check('wired living room: lights follow the switch (2 x 100 W)', lv.lamps.lamp1.on && lv.lamps.lamp2.on && Math.abs(lv.watts - 200) < 6, lv.watts.toFixed(1) + ' W');
house.toggleAppl('living', 'out1');
s = house.solve();
check('TV plugged into the receptacle draws its real load', s.circuits.living.plugs.out1.running && Math.abs(s.circuits.living.plugs.out1.watts - 100) < 10, s.circuits.living.plugs.out1.watts.toFixed(1) + ' W');
house.toggle('living', 'sw1');
s = house.solve();
check('switch off: lamps off, TV keeps running (receptacle is unswitched)', !s.circuits.living.lamps.lamp1.on && s.circuits.living.plugs.out1.running);
check('summary counts the living room as 1 of 2 circuits', house.roomStatus('living').done === 1 && house.roomStatus('living').total === 2 && !house.roomStatus('living').lit);

// 3-way hallway
house.markDone('hall', 2);
const hall = () => house.solve().circuits.hall.lamps.lamp1.on;
const h0 = hall(); house.toggle('hall', 'sw1'); const h1 = hall(); house.toggle('hall', 'sw2'); const h2 = hall();
check('hallway 3-way: either switch changes the light', h0 !== h1 && h1 !== h2 && h0 === h2, [h0, h1, h2].join(','));

// 2-gang fan + light
house.markDone('livfan', 3);
house.toggle('livfan', 'sw1');
s = house.solve();
check('2-gang: first toggle runs only the fan (60 W)', s.circuits.livfan.lamps.fan1.on && !s.circuits.livfan.lamps.lamp1.on);
house.toggle('livfan', 'sw1:b');
check('2-gang: second toggle adds the light kit', house.solve().circuits.livfan.lamps.lamp1.on);

// dimmer
house.markDone('dining', 3);
house.toggle('dining', 'dm1');
const full = house.solve().circuits.dining.lamps.lamp1.watts;
house.setDim('dining', 'dm1', 0.3);
const dim = house.solve().circuits.dining.lamps.lamp1.watts;
check('dimmer: 30% brightness uses far less power than full', full > 95 && dim > 15 && dim < 50, full.toFixed(0) + ' W -> ' + dim.toFixed(0) + ' W');

// fridge runs by default when its circuit is wired
house.markDone('fridge', 3);
check('refrigerator starts running as soon as its circuit is energized', house.solve().circuits.fridge.plugs.out1.running);

// GFCI test / reset (bathroom)
house.markDone('bathgf', 3);
house.toggleAppl('bathgf', 'gf1');
s = house.solve();
check('hair dryer on the bathroom GFCI draws about 16 A on a 20 A breaker', s.circuits.bathgf.plugs.gf1.running && s.circuits.bathgf.amps > 14 && s.circuits.bathgf.amps < 18, s.circuits.bathgf.amps.toFixed(2) + ' A');
house.gfciTest('bathgf', 'gf1');
s = house.solve();
check('GFCI TEST cuts the hair dryer', !s.circuits.bathgf.plugs.gf1 || !s.circuits.bathgf.plugs.gf1.running);
house.gfciReset('bathgf', 'gf1');
check('GFCI RESET restores it', house.solve().circuits.bathgf.plugs.gf1.running);

// Countertop overload: kettle + toaster on one 20 A circuit trips after a delay
house.markDone('counter', 3);
house.toggleAppl('counter', 'out2');
s = house.solve();
check('kettle alone: 12.5 A, no overload', s.circuits.counter.ratio < 1 && s.circuits.counter.tripIn === null, s.circuits.counter.amps.toFixed(2) + ' A');
house.toggleAppl('counter', 'gf1');
s = house.solve();
const ov = s.circuits.counter;
check('kettle + toaster: about 21-22 A on 20 A, overload countdown starts', ov.ratio > 1.03 && ov.ratio < 1.15 && ov.tripIn > 0 && house.overloaded(), ov.amps.toFixed(2) + ' A, trips in ' + ov.tripIn + ' s');
let ev = [];
for (let t = 0; t < 7.5; t += 0.25) ev = ev.concat(house.tick(0.25));
check('not tripped before the delay is over', !house.state.tripped.counter);
for (let t = 0; t < 1; t += 0.25) ev = ev.concat(house.tick(0.25));
check('breaker trips after the sustained overload', house.state.tripped.counter && ev.some(e => e.type === 'trip' && e.id === 'counter'));
s = house.solve();
check('tripped circuit is dead: 0 A, appliances stop', s.circuits.counter.amps === 0 && !Object.values(s.circuits.counter.plugs).some(p => p.running));
house.toggleAppl('counter', 'gf1');
house.resetBreaker('counter');
s = house.solve();
check('reset after removing the toaster: kettle runs again, no overload', s.circuits.counter.plugs.out2.running && !house.overloaded());
house.toggleAppl('counter', 'gf1'); house.toggleAppl('counter', 'out1');
s = house.solve();
check('kettle + toaster + coffee maker: 30 A trips faster', s.circuits.counter.ratio > 1.45 && H.tripDelay(s.circuits.counter.ratio) <= 5, s.circuits.counter.amps.toFixed(1) + ' A');

// Main switch kills everything
house.setMain(false);
s = house.solve();
check('main OFF: whole house is dead', s.amps === 0 && s.watts === 0);
house.setMain(true);

// Preview mode: everything can run without counting as done
house.setPreview(true);
house.allLights(true);
s = house.solve();
const lampsOff = [];
for (const c of H.CIRCUITS) for (const [id, L] of Object.entries(s.circuits[c.id].lamps)) if (!L.lit && !/fan/.test(id)) lampsOff.push(c.id + '.' + id);
check('preview + all lights ON: every lamp in the house lights', lampsOff.length === 0, lampsOff.join(' '));
check('preview does not count as electrified', house.summary().done === 7);
house.allLights(false);
s = house.solve();
const stillOn = [];
for (const c of H.CIRCUITS) for (const [id, L] of Object.entries(s.circuits[c.id].lamps)) if (L.lit && !/fan/.test(id)) stillOn.push(c.id + '.' + id);
check('all lights OFF turns every lamp off again (3-way included)', stillOn.length === 0, stillOn.join(' '));

// Every appliance in the house runs on its own circuit without tripping it
house = H.create({ workshop: WS, appliances: A, state: null });
H.CIRCUITS.forEach(c => house.markDone(c.id, 3));
const bad = [];
for (const c of H.CIRCUITS) {
  for (const dev of Object.keys(c.plugs)) {
    if (!house.applOn(c.id, dev)) house.toggleAppl(c.id, dev);
    const r = house.solve().circuits[c.id];
    if (!r.plugs[dev] || !r.plugs[dev].running) bad.push(c.id + '.' + dev + ' not running');
    if (c.id !== 'counter') { if (r.ratio > 1) bad.push(c.id + ' overloaded ' + r.amps.toFixed(1) + ' A'); }
    if (c.id === 'counter') house.toggleAppl(c.id, dev);
  }
}
check('every appliance runs on its own circuit; only the countertop can be overloaded', bad.length === 0, bad.slice(0, 4).join(' | '));
s = house.solve();
check('house load with everything on is under the 150 A main', s.amps > 40 && s.amps < H.MAIN_AMPS, s.amps.toFixed(1) + ' A, ' + (s.watts / 1000).toFixed(2) + ' kW');
check('energy meter accumulates kWh', (house.tick(3600), house.state.kwh > 1));

// state round trip (saved JSON)
const saved = JSON.parse(JSON.stringify(house.state));
const again = H.create({ workshop: WS, appliances: A, state: saved });
check('saved state restores progress, switches and appliances', again.summary().done === 21 && Math.abs(again.solve().watts - house.solve().watts) < 1);
check('normalizeState repairs a damaged save', H.normalizeState({ done: 5, room: 'nowhere' }).room === 'living' && typeof H.normalizeState({ done: 5 }).done === 'object');

if (failures) { console.log('\n' + failures + ' HOUSE TEST(S) FAILED'); process.exit(1); }
console.log('\nALL HOUSE TESTS PASSED (' + H.ROOMS.length + ' rooms, ' + H.CIRCUITS.length + ' circuits)');
