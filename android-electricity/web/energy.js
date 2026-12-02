/* ============================================================================
 * ElecSim - Energy & Solar Designer.
 *
 *  1. Home Load Planner : build a house room by room from the appliance
 *     library. Computes the dwelling service load (NEC 220.82 optional
 *     method), the service size and conductors, an auto-built panel schedule
 *     balanced across the two legs, monthly kWh and the electricity bill.
 *  2. Solar & Backup Designer : sizes the inverter (running + motor surge),
 *     battery bank (chemistry, depth of discharge, autonomy), PV array (peak
 *     sun hours, derate) and MPPT controller, compares a petrol generator, and
 *     simulates a 24-hour day hour by hour with grid outages: PV output,
 *     battery state of charge, load shedding.
 *  3. Design challenges : solar systems, service sizing and generator sizing,
 *     graded by the same calculations and the 24-hour simulation.
 * Pure functions, no DOM. No emoji or glyph symbols anywhere (build check).
 * ==========================================================================*/
(function (root, factory) {
  var appl = (root && root.ElecAppliances) || null;
  if (!appl && typeof require === 'function') { try { appl = require('./appliances.js'); } catch (e) { appl = null; } }
  var api = factory(appl);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ElecEnergy = api;
})(this, function (A) {
  'use strict';

  var IMG = {
    panel: '/img/energy/panel.jpg', inverter: '/img/energy/inverter.jpg', battery: '/img/energy/battery.jpg',
    mppt: '/img/energy/mppt.jpg', generator: '/img/energy/generator.jpg', loadcenter: '/img/energy/loadcenter.jpg'
  };
  function r0(x) { return Math.round(x); }
  function r1(x) { return Math.round(x * 10) / 10; }
  function r2(x) { return Math.round(x * 100) / 100; }
  function byId(id) { return A ? A.byId(id) : null; }
  function firstAtLeast(list, x) { for (var i = 0; i < list.length; i++) if (list[i] >= x - 1e-9) return list[i]; return list[list.length - 1]; }

  /* ---------------------------- daily load profile ----------------------- */
  // Typical hours of use per category (24 h clock). Appliances used 12 h or
  // more a day (fridges, routers) are spread over the whole day.
  var WINDOWS = {
    light: [18, 19, 20, 21, 22, 23, 5, 6], kitchen: [6, 7, 12, 17, 18, 19], cooking: [6, 7, 12, 17, 18, 19],
    laundry: [9, 10, 11, 15, 16], cool: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], heat: [5, 6, 7, 18, 19, 20, 21, 22],
    media: [17, 18, 19, 20, 21, 22, 23], office: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17], care: [6, 7, 21, 22],
    clean: [9, 10, 11, 15], tools: [9, 10, 11, 12, 13, 14, 15, 16], outdoor: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17]
  };
  var NIGHT = [22, 23, 0, 1, 2, 3, 4, 5];
  function windowFor(a, hours) {
    if (hours >= 12 || a.cat === 'cold' || a.id === 'oxygen' || a.id === 'aquarium') return null; // duty-cycled or always on
    if (a.id === 'ev1' || a.id === 'ev2') return NIGHT;
    var w = WINDOWS[a.cat] || WINDOWS.office;
    if (hours > w.length) {
      // widen the window around its centre until it fits
      var set = {}; w.forEach(function (h) { set[h] = 1; });
      var k = 1;
      while (Object.keys(set).length < Math.ceil(hours)) {
        w.forEach(function (h) { set[(h + k) % 24] = 1; set[(h - k + 24) % 24] = 1; });
        k++;
      }
      return Object.keys(set).map(Number).slice(0, 24);
    }
    return w;
  }
  /** items: [{id, qty, hours}] -> 24 hourly Wh values + per-item detail. */
  function profile(items) {
    var load = []; for (var h = 0; h < 24; h++) load.push(0);
    var detail = [];
    (items || []).forEach(function (it) {
      var a = byId(it.id); if (!a) return;
      var qty = Math.max(1, it.qty || 1), hours = Math.max(0, Math.min(24, it.hours != null ? it.hours : a.hours));
      var w = windowFor(a, hours), per = [];
      for (var hh = 0; hh < 24; hh++) per.push(0);
      if (!w) { for (hh = 0; hh < 24; hh++) per[hh] = a.watts * qty * hours / 24; }
      else { var f = hours / w.length; w.forEach(function (x) { per[x] += a.watts * qty * Math.min(1, f); }); }
      for (hh = 0; hh < 24; hh++) load[hh] += per[hh];
      detail.push({ id: a.id, appl: a, qty: qty, hours: hours, wh: a.watts * qty * hours, per: per, window: w });
    });
    return { load: load, detail: detail, dailyWh: load.reduce(function (s, x) { return s + x; }, 0) };
  }

  /* ---------------------------- Home load planner ------------------------ */
  var ROOM_TYPES = [
    { id: 'living', name: 'Living room', items: [['led', 4, 6], ['ceilingfan', 1, 10], ['tv55', 1, 5], ['soundbar', 1, 4], ['router', 1, 24], ['phonecharger', 2, 2]] },
    { id: 'bedroom', name: 'Bedroom', items: [['led', 2, 5], ['standfan', 1, 8], ['phonecharger', 1, 3], ['laptop', 1, 4]] },
    { id: 'kitchen', name: 'Kitchen', items: [['led', 3, 5], ['fridge', 1, 8], ['microwave', 1, 0.25], ['kettle', 1, 0.2], ['blender', 1, 0.05], ['ricecooker', 1, 0.5]] },
    { id: 'bath', name: 'Bathroom', items: [['led', 1, 2], ['exhaustfan', 1, 1], ['hairdryer', 1, 0.2], ['instantshower', 1, 0.3]] },
    { id: 'laundry', name: 'Laundry', items: [['led', 1, 1], ['washer', 1, 1], ['iron', 1, 0.3]] },
    { id: 'office', name: 'Home office', items: [['led', 2, 8], ['desktop', 1, 6], ['monitor', 1, 6], ['inkjet', 1, 0.2], ['boxfan', 1, 8]] },
    { id: 'outdoor', name: 'Outdoor and garage', items: [['ledflood', 2, 10], ['borehole', 1, 2], ['bugzapper', 1, 10]] },
    { id: 'cooling', name: 'Air conditioning', items: [['splitac1', 1, 8]] }
  ];
  function roomFromType(typeId, n) {
    var t = ROOM_TYPES.filter(function (x) { return x.id === typeId; })[0] || ROOM_TYPES[0];
    return { id: 'r' + (n || 1) + '-' + t.id, type: t.id, name: t.name, items: t.items.map(function (x) { return { id: x[0], qty: x[1], hours: x[2] }; }) };
  }
  function defaultHome() {
    return { area: 1200, rooms: ['living', 'bedroom', 'bedroom', 'kitchen', 'bath', 'laundry'].map(function (t, i) { var r = roomFromType(t, i + 1); if (i === 2) r.name = 'Bedroom 2'; return r; }) };
  }
  var SERVICES = [100, 125, 150, 200, 225, 320, 400];
  var SERVICE_WIRE = { 100: '4 AWG copper', 125: '2 AWG copper', 150: '1 AWG copper', 200: '2/0 AWG copper', 225: '3/0 AWG copper', 320: '250 kcmil copper', 400: '400 kcmil copper' };
  var HEAT_IDS = { spaceheater: 1, oilheater: 1, baseboard: 1, wallheater: 1, furnace: 1, floorheat: 1 };
  function isCooling(a) { return a.cat === 'cool' && (a.kind === 'c' || a.watts >= 500); }
  function isHeating(a) { return !!HEAT_IDS[a.id]; }
  function isFixed(a) { return a.dedicated || a.hardwired || a.volts === 240; }

  /** NEC 220.82 optional calculation for a single dwelling + panel schedule. */
  function homeLoad(home) {
    var area = Math.max(200, +home.area || 1200);
    var lines = [], items = [];
    (home.rooms || []).forEach(function (rm) { (rm.items || []).forEach(function (it) { var a = byId(it.id); if (a) items.push({ room: rm, it: it, a: a, qty: Math.max(1, it.qty || 1) }); }); });
    var hasLaundry = items.some(function (x) { return x.a.cat === 'laundry'; });
    var general = area * 3;
    lines.push({ name: 'General lighting and receptacles: ' + area + ' sq ft x 3 VA', va: general });
    lines.push({ name: 'Two 20 A small-appliance circuits x 1500 VA', va: 3000 });
    if (hasLaundry) lines.push({ name: 'Laundry circuit', va: 1500 });
    var fixedVA = 0, coolVA = 0, heatVA = 0, heatUnits = 0, heatPump = 0;
    items.forEach(function (x) {
      var va = x.a.va * x.qty;
      if (isCooling(x.a)) coolVA += va;
      else if (x.a.id === 'heatpump') heatPump += va;
      else if (isHeating(x.a)) { heatVA += va; heatUnits += x.qty; }
      else if (isFixed(x.a)) { fixedVA += va; lines.push({ name: (x.qty > 1 ? x.qty + ' x ' : '') + x.a.name + ' (fixed / dedicated, nameplate)', va: va }); }
    });
    var sub = lines.reduce(function (s, l) { return s + l.va; }, 0);
    var first = Math.min(10000, sub), rest = Math.max(0, sub - 10000);
    var generalDemand = first + rest * 0.4;
    var heatFactor = heatUnits >= 4 ? 0.4 : 0.65;
    var hvacOpts = [{ name: 'Air conditioning and heat pump at 100 percent', va: coolVA + heatPump }, { name: 'Space heating at ' + r0(heatFactor * 100) + ' percent', va: heatVA * heatFactor + heatPump }];
    var hvac = hvacOpts[0].va >= hvacOpts[1].va ? hvacOpts[0] : hvacOpts[1];
    var demandVA = generalDemand + hvac.va;
    var amps = demandVA / 240;
    var service = firstAtLeast(SERVICES, Math.max(100, amps));
    var connected = items.reduce(function (s, x) { return s + x.a.watts * x.qty; }, 0) + 0;
    var prof = profile(items.map(function (x) { return { id: x.a.id, qty: x.qty, hours: x.it.hours }; }));
    return {
      area: area, lines: lines, subtotal: sub, first10k: first, rest: rest, restAt40: rest * 0.4, generalDemand: generalDemand,
      hvac: hvac, coolVA: coolVA, heatVA: heatVA, heatPump: heatPump, demandVA: demandVA, amps: amps, service: service,
      serviceWire: SERVICE_WIRE[service], connectedW: connected, dailyWh: prof.dailyWh, monthlyKWh: prof.dailyWh * 30 / 1000,
      profile: prof, panel: panelSchedule(home, items, area)
    };
  }

  /** Build branch circuits from the house and balance them across legs A/B. */
  function panelSchedule(home, items, area) {
    var circuits = [];
    function add(c) { c.va = c.items.reduce(function (s, x) { return s + x.va; }, 0) + (c.base || 0); circuits.push(c); return c; }
    var nLight = Math.max(1, Math.ceil(area * 3 / 1440 / 2));
    for (var i = 0; i < nLight; i++) add({ name: 'Lighting ' + (i + 1), breaker: 15, poles: 1, awg: '14', items: [], base: area * 3 / 2 / nLight, kind: 'light' });
    var sa = [add({ name: 'Kitchen small appliance 1', breaker: 20, poles: 1, awg: '12', items: [], base: 0, kind: 'sa', gfci: true }),
              add({ name: 'Kitchen small appliance 2', breaker: 20, poles: 1, awg: '12', items: [], base: 0, kind: 'sa', gfci: true })];
    var bath = null, laundry = null, general = {};
    items.forEach(function (x) {
      var a = x.a, entry = { name: (x.qty > 1 ? x.qty + ' x ' : '') + a.name, va: a.va * x.qty, id: a.id };
      if (a.cat === 'light' && a.watts < 100) return; // on lighting circuits
      if (isFixed(a) && !(a.cat === 'laundry' && a.volts === 120)) {
        var c = add({ name: x.room.name + ': ' + a.name, breaker: a.breaker, poles: a.volts === 240 ? 2 : 1, awg: a.wire, items: [entry], kind: 'dedicated', gfci: a.gfci });
        if (x.qty > 1) { c.name += ' (x' + x.qty + ')'; }
        return;
      }
      if (a.smallAppliance) { (sa[0].va <= sa[1].va ? sa[0] : sa[1]).items.push(entry); recalc(sa[0]); recalc(sa[1]); return; }
      if (a.cat === 'care' && a.gfci) { if (!bath) bath = add({ name: 'Bathroom 20 A GFCI receptacles', breaker: 20, poles: 1, awg: '12', items: [], kind: 'bath', gfci: true }); bath.items.push(entry); recalc(bath); return; }
      if (a.cat === 'laundry') { if (!laundry) laundry = add({ name: 'Laundry', breaker: 20, poles: 1, awg: '12', items: [], kind: 'laundry', gfci: true }); laundry.items.push(entry); recalc(laundry); return; }
      var key = x.room.id, list = general[key] || (general[key] = []);
      var tgt = list.filter(function (cc) { return cc.va + entry.va <= 1800; })[0];
      if (!tgt) { tgt = add({ name: x.room.name + ' receptacles' + (list.length ? ' ' + (list.length + 1) : ''), breaker: 20, poles: 1, awg: '12', items: [], kind: 'general', gfci: a.gfci }); list.push(tgt); }
      tgt.items.push(entry); recalc(tgt);
    });
    function recalc(c) { c.va = c.items.reduce(function (s, x) { return s + x.va; }, 0) + (c.base || 0); }
    // Big two-pole circuits first, then 120 V circuits on the lighter leg.
    circuits.sort(function (a, b) { return (b.poles - a.poles) || (b.va - a.va); });
    var leg = { A: 0, B: 0 }, slot = 1;
    circuits.forEach(function (c) {
      if (c.poles === 2) { c.leg = 'AB'; leg.A += c.va / 2; leg.B += c.va / 2; }
      else { c.leg = leg.A <= leg.B ? 'A' : 'B'; leg[c.leg] += c.va; }
      c.slot = slot; slot += c.poles;
      c.amps = c.va / (c.poles === 2 ? 240 : 120);
      c.loadPct = c.amps / c.breaker;
    });
    var spaces = slot - 1;
    var hi = Math.max(leg.A, leg.B), lo = Math.min(leg.A, leg.B);
    return { circuits: circuits, legs: leg, legAmps: { A: leg.A / 120, B: leg.B / 120 }, imbalance: hi ? (hi - lo) / hi : 0,
      spaces: spaces, panelSpaces: firstAtLeast([12, 20, 24, 30, 40, 42], Math.ceil(spaces * 1.2)) };
  }

  /* ----------------------------- solar designer -------------------------- */
  var INVERTERS = [600, 1000, 1500, 2000, 3000, 3500, 5000, 6000, 8000, 10000, 12000, 15000];
  var MPPTS = [20, 30, 40, 50, 60, 80, 100];
  var GENSETS = [1000, 2000, 2500, 3500, 5000, 6500, 8000, 10000, 12000, 15000, 20000];
  var CHEM = {
    lfp: { name: 'Lithium iron phosphate (LiFePO4)', dod: 0.9, eff: 0.95, cell: 12.8, ah: [100, 200], cost: 260, life: 4000 },
    lead: { name: 'Lead-acid (AGM / gel)', dod: 0.5, eff: 0.85, cell: 12, ah: [100, 200], cost: 160, life: 600 }
  };
  var INV_EFF = 0.92;
  var DEFAULTS = { mode: 'offgrid', gridHours: 8, autonomy: 1, chem: 'lfp', psh: 4.8, panelW: 400, derate: 0.77, fuelPrice: 1.1, rate: 0.30, generator: false };
  var PRESETS = [
    { id: 'essentials', name: 'Essentials (lights, fan, TV, phones)', items: [['led', 6, 6], ['standfan', 2, 8], ['tv32', 1, 5], ['phonecharger', 3, 2], ['router', 1, 24]] },
    { id: 'family', name: 'Family home (plus fridge and laptop)', items: [['led', 8, 6], ['ceilingfan', 2, 10], ['tv55', 1, 5], ['fridge', 1, 8], ['laptop', 1, 6], ['phonecharger', 4, 2], ['router', 1, 24], ['blender', 1, 0.05]] },
    { id: 'shop', name: 'Small shop (freezer, lights, POS)', items: [['ledtube', 4, 10], ['freezer', 1, 9], ['beveragecooler', 1, 12], ['laptop', 1, 10], ['router', 1, 24], ['standfan', 1, 10]] },
    { id: 'comfort', name: 'Comfort (plus air conditioner)', items: [['led', 8, 6], ['splitac1', 1, 6], ['tv55', 1, 5], ['fridge', 1, 8], ['laptop', 1, 6], ['router', 1, 24], ['microwave', 1, 0.25]] },
    { id: 'clinic', name: 'Rural clinic (oxygen, fridge, lights)', items: [['oxygen', 1, 24], ['minifridge', 1, 8], ['ledtube', 6, 12], ['laptop', 1, 8], ['nebuliser', 1, 0.3], ['phonecharger', 2, 3]] }
  ];
  function presetItems(id) { var p = PRESETS.filter(function (x) { return x.id === id; })[0] || PRESETS[0]; return p.items.map(function (x) { return { id: x[0], qty: x[1], hours: x[2] }; }); }

  /** Grid availability for backup mode: power at night first (typical rationing pattern). */
  function gridPattern(hours) {
    var on = []; for (var h = 0; h < 24; h++) on.push(false);
    var order = [0, 1, 2, 3, 4, 5, 23, 22, 6, 7, 21, 20, 8, 9, 19, 18, 10, 11, 17, 16, 12, 13, 15, 14];
    for (var i = 0; i < Math.max(0, Math.min(24, hours | 0)); i++) on[order[i]] = true;
    return on;
  }
  /** PV shape over the day (sum = 1). */
  var PV_SHAPE = (function () {
    var s = [], tot = 0;
    for (var h = 0; h < 24; h++) { var t = h + 0.5; var v = t > 6 && t < 18 ? Math.sin(Math.PI * (t - 6) / 12) : 0; s.push(v); tot += v; }
    return s.map(function (v) { return v / tot; });
  })();

  /** Extra starting watts of a motor/compressor: starting watts are about 2-3x running (sizing charts). */
  function startExtra(a) { return a.watts * (Math.min(3, a.surge) - 1); }
  function design(items, opts) {
    var o = Object.assign({}, DEFAULTS, opts || {});
    var chem = CHEM[o.chem] || CHEM.lfp;
    var prof = profile(items);
    var peakHourW = Math.max.apply(null, prof.load.concat([0]));
    var connected = 0, surgeExtra = 0, has240 = false;
    prof.detail.forEach(function (d) {
      connected += d.appl.watts * d.qty;
      surgeExtra = Math.max(surgeExtra, startExtra(d.appl));
      if (d.appl.volts === 240) has240 = true;
    });
    // Simultaneous load: everything that may be switched on in the same hour.
    var simult = [];
    for (var hh = 0; hh < 24; hh++) simult.push(prof.detail.reduce(function (s, d) { return s + (!d.window || d.window.indexOf(hh) >= 0 ? d.appl.watts * d.qty : 0); }, 0));
    var runningW = Math.max.apply(null, simult.concat([peakHourW]));
    var surgeW = runningW + surgeExtra;
    var invNeed = Math.max(runningW * 1.25, surgeW / 2);
    var inverter = firstAtLeast(INVERTERS, invNeed);
    var grid = o.mode === 'backup' ? gridPattern(o.gridHours) : gridPattern(0);
    var offWh = prof.load.reduce(function (s, x, h) { return s + (grid[h] ? 0 : x); }, 0);
    var pvEnergy = (o.mode === 'backup' ? offWh : prof.dailyWh) / INV_EFF / chem.eff;
    var arrayNeed = pvEnergy / (o.psh * o.derate);
    var panels = Math.max(1, Math.ceil(arrayNeed / o.panelW));
    var arrayW = panels * o.panelW;
    // Bigger systems use a higher battery voltage to keep currents (and cable sizes) sane.
    var volts = inverter <= 1500 && arrayW <= 800 ? 12 : inverter <= 3500 && arrayW <= 2400 ? 24 : 48;
    var storeWh = (o.mode === 'backup' ? offWh : prof.dailyWh) * Math.max(0.5, o.autonomy) / INV_EFF;
    var batteryWhNeed = storeWh / (chem.dod * chem.eff);
    var series = Math.max(1, Math.round(volts / chem.cell));
    var unitAh = batteryWhNeed / volts > 150 ? chem.ah[1] : chem.ah[0];
    var parallel = Math.max(1, Math.ceil(batteryWhNeed / (series * chem.cell * unitAh)));
    var batteryWh = series * parallel * chem.cell * unitAh;
    var mpptAmps = arrayW / volts * 1.25;
    var mpptUnits = Math.max(1, Math.ceil(mpptAmps / 100));
    var mppt = firstAtLeast(MPPTS, mpptAmps / mpptUnits);
    var genset = firstAtLeast(GENSETS, Math.max(connected * 1.25, connected + surgeExtra));
    var fuelLday = prof.dailyWh / 1000 * 0.5;
    var cost = { panels: arrayW * 0.45, battery: batteryWh / 1000 * chem.cost, inverter: inverter * 0.25, mppt: mppt * mpptUnits * 4, bos: 0 };
    cost.bos = (cost.panels + cost.battery + cost.inverter + cost.mppt) * 0.15;
    cost.total = cost.panels + cost.battery + cost.inverter + cost.mppt + cost.bos;
    var genMonthly = fuelLday * 30 * o.fuelPrice + 12;
    return {
      opts: o, chem: chem, profile: prof, dailyWh: prof.dailyWh, offWh: offWh, peakHourW: peakHourW, connectedW: connected,
      runningW: runningW, surgeW: surgeW, simultaneous: simult, surgeExtra: surgeExtra, genSurgeW: connected + surgeExtra, invNeed: invNeed, inverter: inverter, splitPhase: has240, volts: volts,
      batteryWhNeed: batteryWhNeed, battery: { series: series, parallel: parallel, unitAh: unitAh, unitV: chem.cell, wh: batteryWh, ah: parallel * unitAh },
      arrayNeed: arrayNeed, panels: panels, arrayW: arrayW, mpptAmps: mpptAmps, mppt: mppt, mpptUnits: mpptUnits,
      genset: genset, fuelLday: fuelLday, genMonthly: genMonthly, cost: cost,
      paybackMonths: genMonthly > 0 ? cost.total / genMonthly : 0, grid: grid
    };
  }

  /**
   * Hour-by-hour simulation. sys = {arrayW, batteryWh, inverter, chem, mode,
   * gridHours, psh, derate, generator, genset}. Runs 3 days starting half-way
   * through the usable battery range and reports day 3 (steady state).
   */
  function simulate(items, sys, weather) {
    var o = Object.assign({}, DEFAULTS, sys || {});
    var chem = CHEM[o.chem] || CHEM.lfp;
    var prof = profile(items);
    var grid = o.mode === 'backup' ? gridPattern(o.gridHours) : gridPattern(0);
    var cap = Math.max(1, o.batteryWh || 0), floor = cap * (1 - chem.dod);
    var soc = cap * (1 - chem.dod / 2), sky = weather == null ? 1 : weather;
    var surgeW = 0;
    prof.detail.forEach(function (d) { surgeW = Math.max(surgeW, startExtra(d.appl)); });
    var hours = [], tot = null;
    for (var day = 0; day < 3; day++) {
      tot = { load: 0, served: 0, shed: 0, pv: 0, pvUsed: 0, pvSpill: 0, grid: 0, gen: 0, genHours: 0, minSoc: 1, overload: 0 };
      hours = [];
      for (var h = 0; h < 24; h++) {
        var need = prof.load[h] / INV_EFF;              // DC-side energy this hour
        var pv = (o.arrayW || 0) * o.derate * o.psh * PV_SHAPE[h] * sky;
        var overload = prof.load[h] > (o.inverter || 0) || prof.load[h] + surgeW > 2 * (o.inverter || 0);
        var rec = { h: h, load: prof.load[h], pv: pv, grid: grid[h], gridWh: 0, genWh: 0, shed: 0, charge: 0, discharge: 0, overload: overload, gen: false };
        if (grid[h]) {
          rec.gridWh = prof.load[h];
          var room = cap - soc, fromPv = Math.min(pv * chem.eff, room); soc += fromPv; room -= fromPv;
          var fromGrid = Math.min(room, cap * 0.2); soc += fromGrid; rec.gridWh += fromGrid / chem.eff;
          rec.charge = fromPv + fromGrid; tot.pvUsed += fromPv / chem.eff; tot.pvSpill += Math.max(0, pv - fromPv / chem.eff);
          tot.served += prof.load[h];
        } else if (overload) {
          rec.shed = prof.load[h]; tot.overload++;
          var room2 = cap - soc, c2 = Math.min(pv * chem.eff, room2); soc += c2; rec.charge = c2;
          tot.pvUsed += c2 / chem.eff; tot.pvSpill += Math.max(0, pv - c2 / chem.eff);
        } else {
          var direct = Math.min(pv, need); var deficit = need - direct; var surplus = pv - direct;
          tot.pvUsed += direct;
          if (surplus > 0) { var add = Math.min(surplus * chem.eff, cap - soc); soc += add; rec.charge = add; tot.pvUsed += add / chem.eff; tot.pvSpill += surplus - add / chem.eff; }
          if (deficit > 0) {
            var avail = Math.max(0, (soc - floor) * chem.eff), take = Math.min(avail, deficit);
            soc -= take / chem.eff; rec.discharge = take; deficit -= take;
            if (deficit > 1e-6 && o.generator) { rec.gen = true; rec.genWh = deficit * INV_EFF; tot.gen += rec.genWh; tot.genHours++; deficit = 0; }
            if (deficit > 1e-6) rec.shed = deficit * INV_EFF;
          }
          tot.served += prof.load[h] - rec.shed;
        }
        rec.soc = soc / cap;
        tot.load += prof.load[h]; tot.shed += rec.shed; tot.pv += pv; tot.grid += rec.gridWh;
        tot.minSoc = Math.min(tot.minSoc, rec.soc);
        hours.push(rec);
      }
    }
    tot.solarFraction = tot.load ? Math.min(1, tot.pvUsed * INV_EFF / tot.load) : 0;
    tot.endSoc = soc / cap;
    tot.ok = tot.shed < 1 && tot.overload === 0;
    return { hours: hours, totals: tot, floor: 1 - chem.dod };
  }

  /* ------------------------------ challenges ----------------------------- */
  function seeded(seed) { var s = seed % 2147483647; if (s <= 0) s += 2147483646; return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; }; }
  var CHALLENGES = [];
  (function build() {
    if (!A) return;
    var rnd = seeded(2601);
    var pool = ['led', 'ceilingfan', 'standfan', 'tv32', 'tv55', 'fridge', 'freezer', 'laptop', 'desktop', 'router', 'phonecharger', 'blender', 'microwave', 'minifridge', 'ledtube', 'boxfan', 'radio', 'satbox', 'monitor', 'ricecooker', 'iron', 'washer', 'borehole', 'windowac', 'beveragecooler'];
    var places = ['a family home in Sinkor', 'a phone-charging kiosk in Red Light', 'a cold-drink shop in Paynesville', 'a farmhouse in Bong County', 'a barber shop in Congo Town', 'a school office in Gbarnga', 'a guest house in Buchanan', 'a tailor shop in Kakata', 'a pharmacy in Ganta', 'a church office in Harper'];
    var n = 0;
    for (var i = 0; i < 24; i++) {
      var k = 3 + Math.floor(rnd() * 4), picked = {}, items = [];
      while (items.length < k) {
        var id = pool[Math.floor(rnd() * pool.length)]; if (picked[id]) continue; picked[id] = 1;
        var a = byId(id); var qty = a.watts <= 60 ? 1 + Math.floor(rnd() * 5) : 1;
        var hours = a.hours >= 12 ? a.hours : Math.max(0.25, Math.round(a.hours * (0.6 + rnd() * 0.8) * 4) / 4);
        items.push({ id: id, qty: qty, hours: hours });
      }
      var mode = i % 3 === 2 ? 'backup' : 'offgrid';
      var opts = { mode: mode, gridHours: mode === 'backup' ? 6 + (i % 4) * 2 : 0, chem: i % 4 === 3 ? 'lead' : 'lfp', psh: [4.5, 4.8, 5.2][i % 3], autonomy: 1 };
      var d = design(items, opts);
      n++;
      CHALLENGES.push({ id: 'solar-' + n, type: 'solar', n: n, title: 'Solar for ' + places[i % places.length], items: items, opts: opts, level: d.dailyWh > 4000 ? 'Pro' : d.dailyWh > 1800 ? 'Intermediate' : 'Beginner',
        answer: { inverter: d.inverter, batteryWh: d.battery.wh, batteryKWh: r1(d.battery.wh / 1000), panels: d.panels },
        brief: (mode === 'backup' ? 'The grid is on ' + opts.gridHours + ' hours a day (at night first). ' : 'There is no grid connection. ') + 'Size the inverter, the ' + CHEM[opts.chem].name + ' battery bank and the number of ' + DEFAULTS.panelW + ' W panels (' + opts.psh + ' peak sun hours) so the 24-hour simulation never sheds load.' });
    }
    var homes = [
      { area: 900, rooms: ['living', 'bedroom', 'kitchen', 'bath'] },
      { area: 1400, rooms: ['living', 'bedroom', 'bedroom', 'kitchen', 'bath', 'laundry'] },
      { area: 2000, rooms: ['living', 'bedroom', 'bedroom', 'bedroom', 'kitchen', 'bath', 'bath', 'laundry', 'cooling'] },
      { area: 1600, rooms: ['living', 'bedroom', 'bedroom', 'kitchen', 'bath', 'office', 'outdoor'] },
      { area: 2600, rooms: ['living', 'bedroom', 'bedroom', 'bedroom', 'kitchen', 'bath', 'bath', 'laundry', 'cooling', 'cooling', 'office'] },
      { area: 1200, rooms: ['living', 'bedroom', 'kitchen', 'bath', 'laundry'], extra: [['kitchen', 'range', 1, 1], ['laundry', 'dryer', 1, 1]] },
      { area: 1800, rooms: ['living', 'bedroom', 'bedroom', 'kitchen', 'bath', 'laundry'], extra: [['kitchen', 'range', 1, 1], ['laundry', 'dryer', 1, 1], ['bath', 'waterheater', 1, 3]] },
      { area: 3200, rooms: ['living', 'bedroom', 'bedroom', 'bedroom', 'bedroom', 'kitchen', 'bath', 'bath', 'laundry', 'office', 'outdoor'], extra: [['kitchen', 'range', 1, 1], ['laundry', 'dryer', 1, 1], ['bath', 'waterheater', 1, 3], ['outdoor', 'ev2', 1, 4], ['living', 'centralac', 1, 8]] },
      { area: 2400, rooms: ['living', 'bedroom', 'bedroom', 'bedroom', 'kitchen', 'bath', 'bath', 'laundry'], extra: [['kitchen', 'indcooktop', 1, 1], ['kitchen', 'walloven', 1, 1], ['laundry', 'dryer', 1, 1], ['living', 'heatpump', 1, 8]] },
      { area: 1000, rooms: ['living', 'bedroom', 'kitchen', 'bath'], extra: [['bath', 'tankless', 1, 1]] },
      { area: 2200, rooms: ['living', 'bedroom', 'bedroom', 'kitchen', 'bath', 'laundry', 'outdoor'], extra: [['outdoor', 'hottub', 1, 3], ['outdoor', 'poolpump', 1, 8], ['kitchen', 'range', 1, 1]] },
      { area: 1500, rooms: ['living', 'bedroom', 'bedroom', 'kitchen', 'bath'], extra: [['living', 'baseboard', 4, 6], ['kitchen', 'range', 1, 1]] }
    ];
    homes.forEach(function (hm, j) {
      var home = { area: hm.area, rooms: hm.rooms.map(function (t, q) { return roomFromType(t, q + 1); }) };
      (hm.extra || []).forEach(function (e) { var rm = home.rooms.filter(function (r) { return r.type === e[0]; })[0] || home.rooms[0]; rm.items.push({ id: e[1], qty: e[2], hours: e[3] }); });
      var L = homeLoad(home);
      CHALLENGES.push({ id: 'service-' + (j + 1), type: 'service', n: ++n, title: 'Service size: ' + hm.area + ' sq ft, ' + home.rooms.length + ' rooms', home: home, level: L.service >= 200 ? 'Pro' : 'Intermediate',
        answer: { service: L.service, demandVA: r0(L.demandVA) },
        brief: 'Work out the demand load with the NEC 220.82 optional method (first 10 kVA at 100 percent, the rest at 40 percent, plus the larger of cooling or heating) and choose the main service size. One-family dwellings need at least 100 A.' });
    });
    var gsets = [
      [['fridge', 1, 8], ['led', 6, 6], ['tv32', 1, 5]], [['freezer', 1, 9], ['ledtube', 4, 10], ['standfan', 2, 8]],
      [['windowac', 1, 8], ['fridge', 1, 8], ['led', 4, 6]], [['borehole', 1, 2], ['led', 4, 6], ['tv55', 1, 5]],
      [['compressor', 1, 0.5], ['ledflood', 2, 6]], [['washer', 1, 1], ['fridge', 1, 8], ['microwave', 1, 0.25]],
      [['splitac1', 1, 8], ['fridge', 1, 8], ['tv55', 1, 5], ['led', 6, 6]], [['tablesaw', 1, 0.5], ['shopvac', 1, 0.3], ['ledtube', 2, 8]],
      [['wellpump', 1, 2], ['freezer', 1, 9], ['fridge', 1, 8]], [['centralac', 1, 8], ['fridge', 1, 8], ['led', 8, 6]]
    ];
    gsets.forEach(function (g, j) {
      var items = g.map(function (x) { return { id: x[0], qty: x[1], hours: x[2] }; });
      var d = design(items, {});
      CHALLENGES.push({ id: 'gen-' + (j + 1), type: 'gen', n: ++n, title: 'Generator for ' + items.map(function (x) { return byId(x.id).name.toLowerCase(); }).join(', '), items: items, level: d.genset >= 5000 ? 'Pro' : 'Beginner',
        answer: { genset: d.genset, runningW: r0(d.connectedW), surgeW: r0(d.genSurgeW) },
        brief: 'Pick the smallest generator (rated watts) that runs everything at once with 25 percent headroom AND can start the biggest motor: its start-up surge comes on top of everything else running.' });
    });
  })();
  var CMAP = {}; CHALLENGES.forEach(function (c) { CMAP[c.id] = c; });

  /** Battery bank choices for a challenge: 1-8 strings of 100 Ah or 200 Ah modules. */
  function batteryOptions(ch) {
    var d = design(ch.items, ch.opts), chem = CHEM[ch.opts.chem] || CHEM.lfp, out = [];
    chem.ah.forEach(function (ah) {
      for (var p = 1; p <= 8; p++) {
        var wh = d.battery.series * p * chem.cell * ah;
        out.push({ kwh: r1(wh / 1000), wh: wh, label: (d.battery.series * p) + ' x ' + chem.cell + ' V ' + ah + ' Ah (' + r1(wh / 1000) + ' kWh at ' + d.volts + ' V)' });
      }
    });
    out.sort(function (a, b) { return a.wh - b.wh; });
    return out.filter(function (o, i) { return !i || o.kwh !== out[i - 1].kwh; });
  }
  function gradeSolar(ch, choice) {
    var d = design(ch.items, ch.opts), items = [];
    function add(ok, title, detail) { items.push({ ok: !!ok, title: title, detail: detail || '' }); }
    var bwh = choice.batteryWh != null ? +choice.batteryWh : (+choice.batteryKWh || 0) * 1000, pan = Math.max(0, choice.panels | 0), inv = +choice.inverter || 0;
    var sim = simulate(ch.items, Object.assign({}, ch.opts, { arrayW: pan * DEFAULTS.panelW, batteryWh: bwh, inverter: inv }));
    add(inv >= d.runningW * 1.25 - 1e-6, 'Inverter carries the running load with 25 percent headroom', 'Peak running load ' + r0(d.runningW) + ' W x 1.25 = ' + r0(d.runningW * 1.25) + ' W; you chose ' + inv + ' W.');
    add(inv * 2 >= d.surgeW - 1e-6, 'Inverter can start the biggest motor (2x surge rating)', 'Surge ' + r0(d.surgeW) + ' W; a ' + inv + ' W inverter surges to ' + inv * 2 + ' W.');
    add(sim.totals.shed < 1, 'No load shedding in the 24-hour simulation', sim.totals.shed < 1 ? 'Lowest charge ' + r0(sim.totals.minSoc * 100) + ' percent.' : r0(sim.totals.shed) + ' Wh of load was cut off.');
    add(sim.totals.endSoc >= 0.45 || ch.opts.mode === 'backup' || sim.totals.endSoc >= sim.floor + 0.15 && pan >= d.panels, 'Panels refill the battery every day', 'Battery ends the day at ' + r0(sim.totals.endSoc * 100) + ' percent with ' + pan + (pan === 1 ? ' panel (' : ' panels (') + r0(pan * DEFAULTS.panelW) + ' W).');
    var pass = items.every(function (x) { return x.ok; });
    var exact = pass && inv === d.inverter && pan <= d.panels && bwh <= d.battery.wh * 1.15;
    return { pass: pass, stars: !pass ? 0 : exact ? 3 : 2, items: items, sim: sim, design: d };
  }
  function gradeService(ch, choice) {
    var L = homeLoad(ch.home), svc = +choice.service || 0;
    var ok = svc >= L.service, exact = svc === L.service;
    return { pass: ok, stars: !ok ? 0 : exact ? 3 : 2, load: L,
      items: [{ ok: svc >= Math.max(100, L.amps), title: 'Service carries the demand load', detail: r0(L.demandVA) + ' VA / 240 V = ' + r1(L.amps) + ' A; you chose ' + svc + ' A.' },
              { ok: exact, title: 'Smallest standard size', detail: 'The smallest standard service at or above ' + r1(Math.max(100, L.amps)) + ' A is ' + L.service + ' A.' }] };
  }
  function gradeGen(ch, choice) {
    var d = design(ch.items, {}), g = +choice.genset || 0;
    var runOk = g >= d.connectedW * 1.25 - 1e-6, surgeOk = g >= d.genSurgeW - 1e-6;
    return { pass: runOk && surgeOk, stars: !(runOk && surgeOk) ? 0 : g === d.genset ? 3 : 2, design: d,
      items: [{ ok: runOk, title: 'Runs everything with 25 percent headroom', detail: r0(d.connectedW) + ' W x 1.25 = ' + r0(d.connectedW * 1.25) + ' W.' },
              { ok: surgeOk, title: 'Starts the biggest motor', detail: 'Everything running plus the biggest start-up surge = ' + r0(d.connectedW) + ' + ' + r0(d.surgeExtra) + ' = ' + r0(d.genSurgeW) + ' W.' },
              { ok: g === d.genset, title: 'Smallest standard size', detail: 'Recommended: ' + d.genset + ' W.' }] };
  }

  return {
    IMG: IMG, WINDOWS: WINDOWS, ROOM_TYPES: ROOM_TYPES, SERVICES: SERVICES, INVERTERS: INVERTERS, MPPTS: MPPTS, GENSETS: GENSETS,
    CHEM: CHEM, DEFAULTS: DEFAULTS, PRESETS: PRESETS, batteryOptions: batteryOptions, PV_SHAPE: PV_SHAPE, INV_EFF: INV_EFF,
    CHALLENGES: CHALLENGES, challengeById: function (id) { return CMAP[id] || null; },
    profile: profile, roomFromType: roomFromType, defaultHome: defaultHome, homeLoad: homeLoad, gridPattern: gridPattern,
    presetItems: presetItems, startExtra: startExtra, design: design, simulate: simulate, gradeSolar: gradeSolar, gradeService: gradeService, gradeGen: gradeGen,
    r0: r0, r1: r1, r2: r2
  };
});
