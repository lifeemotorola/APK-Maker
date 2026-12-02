/* ElecSim exercise gym (v2.7).
 * Parametric electrical exercises with worked solutions. Every exercise is
 * generated from a key "topic:level:seed", so the same key always produces the
 * same numbers (book exercises, daily workout and mistake review rely on it).
 * Pure functions only: no DOM. Exposed as window.ElecGym.
 */
(function (root) {
  'use strict';

  var OHM = '\u03A9', MU = '\u00B5', SQ = '\u00B2', X = '\u00D7', PI = '\u03C0', ROOT = '\u221A', DEG = '\u00B0';

  /* ------------------------------ random -------------------------------- */
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    var a = (seed >>> 0) || 1;
    function f() {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    var r = {
      f: f,
      int: function (lo, hi) { return lo + Math.floor(f() * (hi - lo + 1)); },
      pick: function (arr) { return arr[Math.floor(f() * arr.length)]; },
      shuffle: function (arr) {
        var a2 = arr.slice();
        for (var i = a2.length - 1; i > 0; i--) { var j = Math.floor(f() * (i + 1)); var t = a2[i]; a2[i] = a2[j]; a2[j] = t; }
        return a2;
      },
      // E12 preferred value between 10^lo and 10^hi (exclusive top decade)
      e12: function (lo, hi) { return r.pick(E12) * Math.pow(10, r.int(lo, hi) - 1); },
      chance: function (p) { return f() < p; }
    };
    return r;
  }
  var E12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
  function e12Up(x) { // smallest E12 value >= x
    for (var d = -1; d < 8; d++) {
      for (var i = 0; i < E12.length; i++) { var v = clean(E12[i] * Math.pow(10, d)); if (v >= x - 1e-9) return v; }
    }
    return x;
  }

  /* ------------------------------ numbers ------------------------------- */
  function clean(x) { return Number(x.toPrecision(12)); }
  function sig(x, n) { if (!isFinite(x) || x === 0) return x; return Number(x.toPrecision(n)); }
  function fmt(x, n) {
    if (!isFinite(x)) return String(x);
    if (n == null) n = Math.abs(x) >= 1000 ? 4 : 3;
    var v = sig(x, n), s = String(v);
    if (/e/.test(s)) s = v.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  var PFX = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, MU], [1e-9, 'n'], [1e-12, 'p']];
  function scaleFor(x, base) {
    var a = Math.abs(x);
    if (base === 'W' || base === 'VA' || base === 'VAR' || base === 'Wh') { if (a >= 1e6) return PFX[1]; if (a >= 9999.5) return PFX[2]; if (a >= 0.9995 || a === 0) return PFX[3]; return PFX[4]; }
    if (base === 'V' && a >= 0.9995 && a < 99999) return PFX[3];
    if (base === OHM && a < 1) return PFX[3];
    if (a === 0) return PFX[3];
    for (var i = 0; i < PFX.length; i++) if (a >= PFX[i][0] * 0.9995) return PFX[i];
    return PFX[PFX.length - 1];
  }
  function eng(x, base, n) { var p = scaleFor(x, base); return fmt(x / p[0], n) + ' ' + p[1] + base; }
  function q(x, u) { return fmt(x, 4) + (u ? ' ' + u : ''); } // plain substitution value

  function parseNum(s) {
    if (s == null) return null;
    s = String(s).trim().replace(/\s+/g, '');
    if (/^[-+]?\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.'); // decimal comma
    s = s.replace(/,/g, '');
    var m = s.match(/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i);
    if (!m) return null;
    var v = parseFloat(m[0]);
    return isFinite(v) ? v : null;
  }

  /* ------------------------------ helpers ------------------------------- */
  // numeric answer expressed in the best SI prefix of `base`; wrongs share it
  function num(x, base, wrong, o) {
    var p = scaleFor(x, base), k = p[0];
    var out = { kind: 'num', answer: clean(x / k), unit: p[1] + base, wrong: (wrong || []).map(function (w) { return w / k; }) };
    if (o) for (var key in o) out[key] = o[key];
    return out;
  }
  function plainNum(x, unit, wrong, o) {
    var out = { kind: 'num', answer: clean(x), unit: unit, wrong: wrong || [] };
    if (o) for (var key in o) out[key] = o[key];
    return out;
  }
  function mcq(options, correctIdx, o) {
    var out = { kind: 'mcq', options: options, correct: correctIdx };
    if (o) for (var key in o) out[key] = o[key];
    return out;
  }
  // shuffle an mcq where options[0] is the right one
  function mcqShuffle(r, opts, o, colors) {
    var idx = r.shuffle(opts.map(function (_, i) { return i; }));
    var out = mcq(idx.map(function (i) { return opts[i]; }), idx.indexOf(0), o);
    if (colors) out.optColors = idx.map(function (i) { return colors[i]; });
    return out;
  }
  function ohm(x) { return eng(x, OHM); }

  /* ------------------------------ colour code --------------------------- */
  var COLORS = [
    ['Black', '#1b1b1b'], ['Brown', '#7a4a21'], ['Red', '#d42a2a'], ['Orange', '#f08a1c'], ['Yellow', '#f4d21f'],
    ['Green', '#2f9e44'], ['Blue', '#2563eb'], ['Violet', '#8b3fd1'], ['Grey', '#8a8a8a'], ['White', '#f6f6f6']
  ];
  var GOLD = ['Gold', '#c9a43a'], SILVER = ['Silver', '#b9bec4'];
  function bandsFor(value, five) { // value in ohms -> [names]
    var digits = five ? 3 : 2;
    var e = Math.floor(Math.log10(value) + 1e-9) - (digits - 1);
    var m = Math.round(value / Math.pow(10, e));
    if (m >= Math.pow(10, digits)) { m /= 10; e += 1; }
    var ds = String(m).split('').map(Number);
    var names = ds.map(function (d) { return COLORS[d][0]; });
    names.push(e === -1 ? 'Gold' : e === -2 ? 'Silver' : COLORS[e][0]);
    names.push(five ? 'Brown' : 'Gold');
    return names;
  }
  function colorHex(name) {
    if (name === 'Gold') return GOLD[1]; if (name === 'Silver') return SILVER[1];
    for (var i = 0; i < COLORS.length; i++) if (COLORS[i][0] === name) return COLORS[i][1];
    return '#000';
  }
  function resistorSVG(names) {
    var n = names.length, body = '';
    var xs = n === 4 ? [92, 118, 144, 196] : [86, 108, 130, 152, 200];
    names.forEach(function (c, i) { body += '<rect x="' + xs[i] + '" y="22" width="13" height="56" rx="2" fill="' + colorHex(c) + '" stroke="rgba(0,0,0,.25)" stroke-width="1"/>'; });
    return '<svg class="gym-res" viewBox="0 0 300 100" role="img" aria-label="Resistor colour bands">' +
      '<line x1="4" y1="50" x2="70" y2="50" stroke="#9aa3ad" stroke-width="5" stroke-linecap="round"/>' +
      '<line x1="230" y1="50" x2="296" y2="50" stroke="#9aa3ad" stroke-width="5" stroke-linecap="round"/>' +
      '<path d="M64 30 Q64 16 84 18 L216 18 Q236 16 236 30 L236 70 Q236 84 216 82 L84 82 Q64 84 64 70 Z" fill="#e7cf9e" stroke="#b89a5d" stroke-width="2"/>' +
      body + '</svg>';
  }
  function wireSVG(hexes, stripe) {
    var s = '<svg class="gym-wire" viewBox="0 0 240 40" role="img" aria-label="Wire colour">';
    s += '<rect x="2" y="10" width="200" height="20" rx="10" fill="' + hexes[0] + '" stroke="rgba(0,0,0,.3)"/>';
    if (stripe) for (var i = 18; i < 200; i += 26) s += '<rect x="' + i + '" y="10" width="10" height="20" fill="' + stripe + '"/>';
    s += '<rect x="200" y="16" width="36" height="8" rx="3" fill="#c98a45"/></svg>';
    return s;
  }

  /* ------------------------------ fixed banks --------------------------- */
  var NM_AMPACITY = [['14 AWG', 15], ['12 AWG', 20], ['10 AWG', 30], ['8 AWG', 40], ['6 AWG', 55], ['4 AWG', 70], ['3 AWG', 85], ['2 AWG', 95]];
  var BREAKERS = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200];
  var CU_OHMS = { '14 AWG': 3.14, '12 AWG': 1.98, '10 AWG': 1.24, '8 AWG': 0.778, '6 AWG': 0.491 }; // ohm / 1000 ft (NEC Ch 9 Table 8, uncoated copper)
  var BOX_VOL = { 14: 2.0, 12: 2.25, 10: 2.5 }; // cubic inches per conductor, NEC 314.16(B)
  var INVERTERS = [600, 1000, 1500, 2000, 3000, 3500, 5000, 6000, 8000, 10000];

  var WIRE_Q = [
    // level, question, [answer, distractors...] each [name, hex, stripeHex?]
    [1, 'In US (NEC) house wiring, which insulation colour marks the grounded conductor (the neutral)?', [['White', '#f6f6f6'], ['Black', '#1b1b1b'], ['Green', '#2f9e44'], ['Red', '#d42a2a']]],
    [1, 'In US (NEC) house wiring, which colour is used for the equipment grounding conductor?', [['Green or bare copper', '#2f9e44'], ['White', '#f6f6f6'], ['Black', '#1b1b1b'], ['Blue', '#2563eb']]],
    [1, 'In a standard US 120 V cable (black, white, bare), which wire is the hot conductor?', [['Black', '#1b1b1b'], ['White', '#f6f6f6'], ['Bare copper', '#c98a45'], ['Grey', '#8a8a8a']]],
    [1, 'A 240 V dryer circuit in NM 10/3 cable uses black and which other colour for the second hot leg?', [['Red', '#d42a2a'], ['White', '#f6f6f6'], ['Green', '#2f9e44'], ['Grey', '#8a8a8a']]],
    [2, 'In IEC wiring (UK, Europe, much of West Africa), which colour is the line (live) conductor?', [['Brown', '#7a4a21'], ['Blue', '#2563eb'], ['Green and yellow', '#2f9e44', '#f4d21f'], ['Black', '#1b1b1b']]],
    [2, 'In IEC wiring, which colour is the neutral conductor?', [['Blue', '#2563eb'], ['Brown', '#7a4a21'], ['Green and yellow', '#2f9e44', '#f4d21f'], ['Red', '#d42a2a']]],
    [2, 'In IEC wiring, which colour is the protective earth conductor?', [['Green and yellow', '#2f9e44', '#f4d21f'], ['Blue', '#2563eb'], ['Brown', '#7a4a21'], ['Grey', '#8a8a8a']]],
    [2, 'Older UK installations (before 2004) used which colour for the live conductor?', [['Red', '#d42a2a'], ['Black', '#1b1b1b'], ['Blue', '#2563eb'], ['Brown', '#7a4a21']]],
    [3, 'In a switch loop with 14/2 cable, the white wire is used as a hot. How must it be marked?', [['Re-identified with black or red tape at both ends', '#f6f6f6', '#1b1b1b'], ['Left plain white', '#f6f6f6'], ['Wrapped in green tape', '#f6f6f6', '#2f9e44'], ['Cut short and capped', '#f6f6f6']]],
    [3, 'In a US 3-way switch circuit with 14/3 cable, which wires usually serve as the travelers?', [['Red and black', '#d42a2a'], ['White and bare', '#f6f6f6'], ['Green and white', '#2f9e44'], ['Bare and black', '#c98a45']]],
    [3, 'A conductor with green insulation and yellow stripes is found in a US panel. What may it be used for?', [['Equipment grounding only', '#2f9e44', '#f4d21f'], ['Neutral', '#2f9e44', '#f4d21f'], ['Hot leg', '#2f9e44', '#f4d21f'], ['Traveler', '#2f9e44', '#f4d21f']]],
    [3, 'In IEC three-phase wiring, the three line conductors L1, L2 and L3 are coloured:', [['Brown, black and grey', '#7a4a21'], ['Red, yellow and blue', '#d42a2a'], ['Blue, brown and green', '#2563eb'], ['Black, white and red', '#1b1b1b']]]
  ];

  var CODE_Q = [
    [1, 'What is the main job of a circuit breaker?', ['Protect the wiring from overcurrent', 'Raise the voltage', 'Store energy', 'Make the lamp brighter']],
    [1, 'Before working on a circuit, what must you do after switching off the breaker?', ['Test it is dead with a tester you have proven works', 'Touch the wires quickly to check', 'Nothing, the breaker is enough', 'Wait 10 seconds']],
    [1, 'Which device protects people from electric shock caused by current leaking to earth?', ['GFCI / RCD', 'A fuse', 'A dimmer', 'A surge protector']],
    [1, 'A wall switch should be wired so that it breaks which conductor?', ['The hot (line)', 'The neutral', 'The ground', 'Any of them']],
    [1, 'Why is aluminium wire not simply joined to copper with an ordinary wire nut?', ['The joint corrodes and loosens and can overheat', 'It conducts too well', 'It is not allowed outdoors only', 'Copper melts aluminium']],
    [1, 'What size breaker protects a circuit wired in 14 AWG copper?', ['15 A', '20 A', '30 A', '40 A']],
    [1, 'What does a bonded ground wire do during a fault?', ['Gives fault current a low-resistance path so the breaker trips', 'Carries the normal return current', 'Lowers the voltage to 12 V', 'Stops the meter running']],
    [1, 'Which tool safely checks whether a receptacle is wired correctly?', ['A plug-in receptacle tester', 'A screwdriver', 'A clamp light', 'A tape measure']],
    [2, 'Under the NEC, which of these locations needs GFCI protection for 125 V receptacles?', ['Bathrooms', 'Bedroom closets', 'Hallway ceilings', 'Attic lighting outlets']],
    [2, 'Kitchen countertop receptacles must be supplied by at least how many 20 A small-appliance circuits?', ['Two', 'One', 'Three', 'Four']],
    [2, 'Where are AFCI breakers required in new homes (NEC 210.12)?', ['Most living areas: bedrooms, living rooms, hallways, kitchens', 'Only outdoors', 'Only garages', 'Only on 240 V circuits']],
    [2, 'In a US main panel, where are the neutral and ground bonded together?', ['Only at the service equipment (main panel)', 'At every subpanel', 'At every outlet box', 'Nowhere']],
    [2, 'How far apart may receptacles be along a wall (NEC 210.52 rule)?', ['No point more than 6 ft from a receptacle (12 ft apart)', '20 ft apart', 'One per room', 'Every 2 ft']],
    [2, 'A continuous load runs for 3 hours or more. The breaker must be rated at least:', ['125 percent of the continuous load', '100 percent of the load', '80 percent of the load', '200 percent of the load']],
    [2, 'Which connector joins two or three solid copper conductors in a junction box?', ['A listed twist-on wire connector (wire nut)', 'Electrical tape only', 'Solder without a connector', 'A cable tie']],
    [2, 'NM cable must be secured within what distance of a box?', ['12 inches', '3 ft', '6 ft', '24 inches']],
    [2, 'A bathroom receptacle circuit must be rated:', ['20 A', '15 A', '30 A', '10 A']],
    [2, 'What must cover every junction box once the work is done?', ['A cover plate, and it must stay accessible', 'Drywall or plaster', 'Insulation', 'Nothing if it is in the attic']],
    [3, 'Why are the neutral and ground separated in a subpanel?', ['So normal neutral current does not flow on grounding conductors and metal parts', 'To save copper', 'To raise the voltage', 'Because the main breaker needs it']],
    [3, 'Under the NEC 220.82 optional method, the first 10 kVA of general load is counted at 100 percent and the rest at:', ['40 percent', '50 percent', '65 percent', '80 percent']],
    [3, 'What is the purpose of a grounding electrode (ground rod)?', ['Stabilise voltage to earth and carry lightning and surge energy', 'Trip the breaker during a ground fault', 'Return normal current to the transformer', 'Replace the neutral']],
    [3, 'A 240 V-only circuit (water heater) in NM cable needs which conductors?', ['Two hots and an equipment ground; no neutral is needed', 'One hot and a neutral', 'Two neutrals and a ground', 'Hot, neutral and a traveler']],
    [3, 'Which statement about a multiwire branch circuit (shared neutral) is correct?', ['Its breakers must have a handle tie so both hots open together', 'Both hots must be on the same leg', 'The neutral is sized half the hots', 'It needs no special breaker']],
    [3, 'What is the maximum recommended voltage drop for a branch circuit (NEC informational note)?', ['3 percent', '10 percent', '1 percent', '15 percent']],
    [3, 'Why do motors need a breaker that tolerates a high inrush current?', ['Starting current can be 3 to 7 times the running current', 'Motors draw less current when starting', 'To save energy', 'To reduce the noise']],
    [3, 'A GFCI trips when the current difference between hot and neutral exceeds about:', ['5 mA', '50 mA', '500 mA', '5 A']]
  ];

  var PARTS = [
    [1, '/img/parts/breaker.jpg', 'Miniature circuit breaker (MCB)'],
    [1, '/img/parts/switch.jpg', 'Single wall rocker switch'],
    [1, '/img/parts/outlet.jpg', 'Duplex receptacle (outlet)'],
    [1, '/img/parts/lamp_on.jpg', 'Lamp holder with a bulb'],
    [1, '/img/parts/battery.jpg', 'Battery'],
    [1, '/img/parts/multimeter.jpg', 'Digital multimeter'],
    [1, '/img/parts/resistor.jpg', 'Resistor'],
    [1, '/img/parts/fan.jpg', 'Ceiling fan'],
    [2, '/img/parts/gfci.jpg', 'GFCI receptacle'],
    [2, '/img/parts/dimmer.jpg', 'Rotary dimmer switch'],
    [2, '/img/parts/jbox.jpg', 'Octagon junction box'],
    [2, '/img/parts/wirenut.jpg', 'Twist-on wire connectors'],
    [2, '/img/parts/switch2.jpg', '2-gang wall switch'],
    [2, '/img/parts/panel.jpg', 'Consumer unit (breaker panel)'],
    [2, '/img/parts/ground.jpg', 'Earth (ground) bus bar'],
    [2, '/img/parts/capacitor.jpg', 'Capacitor'],
    [2, '/img/parts/inductor.jpg', 'Inductor (coil)'],
    [2, '/img/parts/diode.jpg', 'Diode'],
    [2, '/img/parts/led.jpg', 'LED'],
    [3, '/img/energy/panel.jpg', 'Solar PV panel'],
    [3, '/img/energy/mppt.jpg', 'MPPT solar charge controller'],
    [3, '/img/energy/inverter.jpg', 'Hybrid inverter'],
    [3, '/img/energy/battery.jpg', 'Lithium battery bank'],
    [3, '/img/energy/generator.jpg', 'Portable petrol generator'],
    [3, '/img/energy/loadcenter.jpg', 'Main load center'],
    [3, '/img/appl/aircon.jpg', 'Split air conditioner'],
    [3, '/img/appl/fridge.jpg', 'Refrigerator'],
    [3, '/img/appl/washer.jpg', 'Washing machine'],
    [3, '/img/appl/microwave.jpg', 'Microwave oven'],
    [3, '/img/appl/kettle.jpg', 'Electric kettle']
  ];

  /* ------------------------------ topics -------------------------------- */
  var UNITS = [
    { id: 'basics', name: "Ohm's law and power", icon: 'bolt', desc: 'Voltage, current, resistance, power and SI prefixes.' },
    { id: 'circuits', name: 'Circuit analysis', icon: 'grid', desc: 'Series, parallel, dividers and Kirchhoff laws.' },
    { id: 'components', name: 'Components', icon: 'capacitor', desc: 'Colour codes, LEDs, capacitors and reactance.' },
    { id: 'ac', name: 'AC power', icon: 'wave', desc: 'RMS, power factor, impedance, three-phase and transformers.' },
    { id: 'house', name: 'House wiring and code', icon: 'home', desc: 'Breakers, cable sizes, voltage drop, box fill and safety.' },
    { id: 'energy', name: 'Energy, solar and bills', icon: 'sun', desc: 'kWh, electricity bills, batteries, solar and inverters.' }
  ];
  var TOPICS = [];
  function T(id, unit, name, formula, tip, gen) { TOPICS.push({ id: id, unit: unit, name: name, formula: formula, tip: tip, gen: gen }); }

  /* ---- basics ---- */
  T('ohm_v', 'basics', 'Voltage (V = I R)', 'V = I ' + X + ' R', 'Convert mA to A and k' + OHM + ' to ' + OHM + ' before multiplying.', function (r, L) {
    var R, I;
    if (L === 1) { R = r.pick([2, 3, 4, 5, 6, 8, 10, 12, 20]); I = r.pick([0.5, 1, 1.5, 2, 3, 4, 5]); }
    else if (L === 2) { R = r.e12(3, 4); I = r.int(1, 20) / 1000; }
    else { R = r.e12(2, 3); I = r.int(35, 950) / 1000; }
    var V = I * R;
    return Object.assign(num(V, 'V', [V * 1000, R / I, I / R * 1000, V / 1000]), {
      q: 'A current of ' + eng(I, 'A') + ' flows through a ' + ohm(R) + ' resistor. What is the voltage across it?',
      steps: ['V = I ' + X + ' R', 'V = ' + q(I, 'A') + ' ' + X + ' ' + q(R, OHM), 'V = ' + eng(V, 'V')]
    });
  });
  T('ohm_i', 'basics', 'Current (I = V / R)', 'I = V / R', 'Current is voltage divided by resistance. Small currents are easier in mA.', function (r, L) {
    var V, R;
    if (L === 1) { V = r.pick([6, 9, 12, 24]); R = r.pick([2, 3, 4, 6, 8, 12]); }
    else if (L === 2) { V = r.pick([5, 9, 12, 24]); R = r.e12(4, 4); }
    else { V = r.pick([120, 230, 240]); R = r.e12(2, 3); }
    var I = V / R;
    return Object.assign(num(I, 'A', [R / V, V * R, I * 1000, I / 1000]), {
      q: 'A ' + eng(V, 'V') + ' supply is connected across a ' + ohm(R) + ' resistor. What current flows?',
      steps: ['I = V / R', 'I = ' + q(V, 'V') + ' / ' + q(R, OHM), 'I = ' + eng(I, 'A')]
    });
  });
  T('ohm_r', 'basics', 'Resistance (R = V / I)', 'R = V / I', 'Resistance is voltage divided by current.', function (r, L) {
    var V, I, what = 'the load';
    if (L === 1) { V = r.pick([6, 12, 24, 120]); I = r.pick([0.5, 1, 2, 3, 4, 6]); }
    else if (L === 2) { V = r.pick([5, 9, 12]); I = r.int(2, 25) / 1000; }
    else { V = r.pick([120, 230]); I = r.int(25, 130) / 10; what = 'the heating element'; }
    var R = V / I;
    return Object.assign(num(R, OHM, [V * I, I / V, R / 1000, R * 1000]), {
      q: 'A ' + eng(V, 'V') + ' supply drives ' + eng(I, 'A') + ' through ' + what + '. What is its resistance?',
      steps: ['R = V / I', 'R = ' + q(V, 'V') + ' / ' + q(I, 'A'), 'R = ' + ohm(R)]
    });
  });
  T('power_vi', 'basics', 'Power (P = V I)', 'P = V ' + X + ' I', 'Watts are volts times amps for a resistive load.', function (r, L) {
    var V, I;
    if (L === 1) { V = r.pick([6, 12, 24]); I = r.pick([1, 2, 3, 4, 5]); }
    else if (L === 2) { V = 120; I = r.int(1, 25) / 2; }
    else { V = 230; I = r.int(50, 900) / 1000; }
    var P = V * I;
    return Object.assign(num(P, 'W', [V / I, I / V, V * I * I, P * 1000]), {
      q: 'A device on ' + eng(V, 'V') + ' draws ' + eng(I, 'A') + '. How much power does it use?',
      steps: ['P = V ' + X + ' I', 'P = ' + q(V, 'V') + ' ' + X + ' ' + q(I, 'A'), 'P = ' + eng(P, 'W')]
    });
  });
  T('power_ir', 'basics', 'Power (P = I' + SQ + ' R)', 'P = I' + SQ + ' ' + X + ' R', 'Square the current first. Doubling current quadruples the heat.', function (r, L) {
    var I, R, ctx2 = 'a resistor of ';
    if (L === 1) { I = r.pick([1, 2, 3, 4]); R = r.pick([2, 5, 10, 20]); }
    else if (L === 2) { I = r.int(1, 10) * 10 / 1000; R = r.e12(2, 3); }
    else { I = r.int(5, 30); R = r.int(5, 50) / 100; ctx2 = 'a cable run with a total resistance of '; }
    var P = I * I * R;
    return Object.assign(num(P, 'W', [I * R, I * I / R, I * R * R, 2 * I * R]), {
      q: 'A current of ' + eng(I, 'A') + ' flows through ' + ctx2 + ohm(R) + '. How much power is turned into heat?',
      steps: ['P = I' + SQ + ' ' + X + ' R', 'P = (' + q(I, 'A') + ')' + SQ + ' ' + X + ' ' + q(R, OHM), 'P = ' + eng(P, 'W')]
    });
  });
  T('power_vr', 'basics', 'Power (P = V' + SQ + ' / R)', 'P = V' + SQ + ' / R', 'Use this form when you know the voltage across the part, not the current.', function (r, L) {
    var V, R;
    if (L === 1) { V = r.pick([6, 12, 24]); R = r.pick([2, 3, 4, 6, 12]); }
    else if (L === 2) { V = r.pick([120, 230]); R = r.e12(2, 3); }
    else { V = r.pick([5, 9, 12]); R = r.e12(3, 4); }
    var P = V * V / R;
    return Object.assign(num(P, 'W', [V / R, V * R, V * V * R, P / 2]), {
      q: 'A ' + ohm(R) + ' resistor is connected across ' + eng(V, 'V') + '. What power does it dissipate?',
      steps: ['P = V' + SQ + ' / R', 'P = (' + q(V, 'V') + ')' + SQ + ' / ' + q(R, OHM), 'P = ' + eng(P, 'W')]
    });
  });
  T('amps_from_power', 'basics', 'Current from wattage', 'I = P / V   (I = P / (V ' + X + ' pf) for motors)', 'Divide the nameplate watts by the supply voltage. Motors also divide by the power factor.', function (r, L) {
    var P, V, pf = 1, name;
    if (L === 1) { P = r.pick([60, 100, 120, 240, 600, 720]); V = 120; name = 'load'; }
    else if (L === 2) { var a = r.pick([['kettle', 1500], ['microwave', 1200], ['space heater', 2000], ['hair dryer', 1800], ['iron', 1100]]); name = a[0]; P = a[1]; V = r.pick([120, 230]); }
    else { P = r.pick([750, 1100, 1500, 2200]); V = r.pick([230, 240]); pf = r.pick([0.75, 0.8, 0.85]); name = 'motor'; }
    var I = P / (V * pf);
    return Object.assign(num(I, 'A', [P * V, V / P, P / V * pf, P / V]), {
      q: 'A ' + P + ' W ' + name + ' runs on ' + V + ' V' + (pf < 1 ? ' with a power factor of ' + pf : '') + '. How much current does it draw?',
      steps: pf < 1 ? ['I = P / (V ' + X + ' pf)', 'I = ' + P + ' W / (' + V + ' V ' + X + ' ' + pf + ')', 'I = ' + eng(I, 'A')] : ['I = P / V', 'I = ' + P + ' W / ' + V + ' V', 'I = ' + eng(I, 'A')]
    });
  });
  T('prefix', 'basics', 'SI prefixes and units', 'k = 1000, m = 1/1000, ' + MU + ' = 1/1 000 000', 'Moving from a big unit to a small one makes the number bigger.', function (r, L) {
    var sets = L === 1 ? [[OHM, 'k' + OHM, 1, 1000], ['A', 'mA', 1, 0.001], ['mA', 'A', 0.001, 1], ['k' + OHM, OHM, 1000, 1]]
      : L === 2 ? [['W', 'kW', 1, 1000], [MU + 'F', 'nF', 1e-6, 1e-9], ['mV', 'V', 0.001, 1], ['kW', 'W', 1000, 1], ['M' + OHM, 'k' + OHM, 1e6, 1e3]]
      : [['Wh', 'kWh', 1, 1000], ['nF', MU + 'F', 1e-9, 1e-6], ['kWh', 'MJ', 3.6e6, 1e6], [MU + 'A', 'mA', 1e-6, 1e-3], ['ms', MU + 's', 1e-3, 1e-6]];
    var s = r.pick(sets);
    var v = s[2] > s[3] ? r.pick([0.47, 1.2, 2.2, 3.3, 4.7, 0.068, 15, 0.82]) : r.pick([4700, 220, 47, 3300, 68000, 150, 1500, 820]);
    var ans = v * s[2] / s[3];
    return plainNum(ans, s[1], [ans * 1000, ans / 1000, ans * 10, ans / 10], {
      q: 'Convert ' + fmt(v, 4) + ' ' + s[0] + ' to ' + s[1] + '.',
      steps: ['1 ' + s[0] + ' = ' + fmt(s[2] / s[3], 6) + ' ' + s[1], fmt(v, 4) + ' ' + X + ' ' + fmt(s[2] / s[3], 6) + ' = ' + fmt(ans, 4) + ' ' + s[1]]
    });
  });

  /* ---- circuits ---- */
  T('series_r', 'circuits', 'Series resistance', 'R_total = R1 + R2 + R3 + ...', 'In series, simply add every resistance.', function (r, L) {
    var n = L + 1, rs = [];
    for (var i = 0; i < n; i++) rs.push(L === 1 ? r.pick([10, 20, 22, 33, 47, 50, 100]) : r.e12(L === 2 ? 2 : 2, L === 2 ? 3 : 4));
    var t = rs.reduce(function (a, b) { return a + b; }, 0);
    var par = 1 / rs.reduce(function (a, b) { return a + 1 / b; }, 0);
    return Object.assign(num(t, OHM, [par, t / n, Math.max.apply(null, rs), t * 1000]), {
      q: n + ' resistors are connected in series: ' + rs.map(ohm).join(', ') + '. What is the total resistance?',
      steps: ['R_total = ' + rs.map(function (x) { return 'R' + (rs.indexOf(x) + 1); }).join(' + '), 'R_total = ' + rs.map(function (x) { return q(x, OHM); }).join(' + '), 'R_total = ' + ohm(t)]
    });
  });
  T('parallel_r', 'circuits', 'Parallel resistance', '1/R_total = 1/R1 + 1/R2 + ...   (two: R1 R2 / (R1 + R2))', 'The total is always smaller than the smallest branch.', function (r, L) {
    var rs;
    if (L === 1) rs = r.pick([[6, 3], [12, 6], [10, 10], [20, 5], [30, 15], [100, 100], [60, 30], [12, 4], [8, 8], [24, 8]]);
    else if (L === 2) rs = [r.e12(2, 3), r.e12(2, 3)];
    else rs = [r.e12(2, 3), r.e12(2, 3), r.e12(2, 3)];
    var t = 1 / rs.reduce(function (a, b) { return a + 1 / b; }, 0);
    var sum = rs.reduce(function (a, b) { return a + b; }, 0);
    return Object.assign(num(t, OHM, [sum, sum / rs.length, Math.min.apply(null, rs) / 2 + 3, rs.reduce(function (a, b) { return a * b; }, 1) / 1000]), {
      q: rs.length + ' resistors are connected in parallel: ' + rs.map(ohm).join(', ') + '. What is the total resistance?',
      steps: rs.length === 2 ? ['R_total = R1 ' + X + ' R2 / (R1 + R2)', 'R_total = ' + q(rs[0]) + ' ' + X + ' ' + q(rs[1]) + ' / (' + q(rs[0]) + ' + ' + q(rs[1]) + ')', 'R_total = ' + ohm(t)]
        : ['1/R_total = 1/R1 + 1/R2 + 1/R3', '1/R_total = ' + rs.map(function (x) { return '1/' + q(x); }).join(' + ') + ' = ' + fmt(1 / t, 4), 'R_total = ' + ohm(t)]
    });
  });
  T('combo_r', 'circuits', 'Series-parallel networks', 'Reduce parallel groups first, then add series parts', 'Redraw the circuit step by step, replacing each group with one equivalent resistor.', function (r, L) {
    var a = r.e12(2, 3), b = r.e12(2, 3), c = L === 1 ? b : r.e12(2, 3), d = r.e12(2, 3), t, qs, steps;
    function par(x, y) { return x * y / (x + y); }
    if (L < 3) {
      var p = par(b, c); t = a + p;
      qs = 'R1 = ' + ohm(a) + ' is in series with a parallel pair R2 = ' + ohm(b) + ' and R3 = ' + ohm(c) + '. What is the total resistance?';
      steps = ['R2 || R3 = ' + q(b) + ' ' + X + ' ' + q(c) + ' / (' + q(b) + ' + ' + q(c) + ') = ' + ohm(p), 'R_total = R1 + (R2 || R3) = ' + q(a) + ' + ' + q(p), 'R_total = ' + ohm(t)];
      return Object.assign(num(t, OHM, [a + b + c, par(a + b, c), a + (b + c) / 2 + 1, p]), { q: qs, steps: steps });
    }
    var s = a + b, p2 = par(s, c); t = p2 + d;
    qs = 'R1 = ' + ohm(a) + ' and R2 = ' + ohm(b) + ' are in series. That branch is in parallel with R3 = ' + ohm(c) + ', and the group is in series with R4 = ' + ohm(d) + '. What is the total resistance?';
    steps = ['R1 + R2 = ' + ohm(s), '(R1 + R2) || R3 = ' + q(s) + ' ' + X + ' ' + q(c) + ' / (' + q(s) + ' + ' + q(c) + ') = ' + ohm(p2), 'R_total = ' + ohm(p2) + ' + ' + ohm(d) + ' = ' + ohm(t)];
    return Object.assign(num(t, OHM, [a + b + c + d, p2, s + c + d / 2, par(a, b) + par(c, d)]), { q: qs, steps: steps });
  });
  T('divider', 'circuits', 'Voltage divider', 'V_out = V_in ' + X + ' R2 / (R1 + R2)', 'The output is the share of the supply across the bottom resistor. A load in parallel with R2 pulls it down.', function (r, L) {
    var Vin = r.pick([5, 9, 12, 24]), R1, R2, RL = 0;
    if (L === 1) { var pr = r.pick([[1000, 1000], [2000, 1000], [1000, 3000], [3000, 1000], [10000, 10000]]); R1 = pr[0]; R2 = pr[1]; }
    else { R1 = r.e12(3, 4); R2 = r.e12(3, 4); if (L === 3) RL = r.e12(4, 4); }
    var R2e = RL ? R2 * RL / (R2 + RL) : R2;
    var V = Vin * R2e / (R1 + R2e), V0 = Vin * R2 / (R1 + R2);
    return Object.assign(num(V, 'V', [Vin * R1 / (R1 + R2e), V0 === V ? Vin * R2 / R1 : V0, Vin / 2, Vin * R2e / R1]), {
      q: 'A ' + Vin + ' V supply feeds R1 = ' + ohm(R1) + ' (top) and R2 = ' + ohm(R2) + ' (bottom)' + (RL ? ', and a load of ' + ohm(RL) + ' is connected across R2' : '') + '. What is the output voltage across R2?',
      steps: (RL ? ['R2 || RL = ' + q(R2) + ' ' + X + ' ' + q(RL) + ' / (' + q(R2) + ' + ' + q(RL) + ') = ' + ohm(R2e)] : []).concat(['V_out = V_in ' + X + ' R2 / (R1 + R2)', 'V_out = ' + Vin + ' V ' + X + ' ' + q(R2e) + ' / (' + q(R1) + ' + ' + q(R2e) + ')', 'V_out = ' + eng(V, 'V')])
    });
  });
  T('series_current', 'circuits', 'Series circuit current and drops', 'I = V / (R1 + R2),  V_R2 = I ' + X + ' R2', 'In a series loop the same current flows through every part.', function (r, L) {
    var V = r.pick([6, 9, 12, 24]), R1 = r.e12(2, 3), R2 = r.e12(2, 3), I = V / (R1 + R2);
    var base = ['I = V / (R1 + R2) = ' + q(V, 'V') + ' / (' + q(R1) + ' + ' + q(R2) + ' ' + OHM + ') = ' + eng(I, 'A')];
    var intro = 'A ' + V + ' V battery drives R1 = ' + ohm(R1) + ' and R2 = ' + ohm(R2) + ' in series. ';
    if (L === 1) return Object.assign(num(I, 'A', [V / R1, V / R2, V * (R1 + R2), V / R1 + V / R2]), { q: intro + 'What current flows?', steps: base });
    if (L === 2) { var v2 = I * R2; return Object.assign(num(v2, 'V', [V * R1 / (R1 + R2), V / 2, V, I * R1]), { q: intro + 'What is the voltage across R2?', steps: base.concat(['V_R2 = I ' + X + ' R2 = ' + q(I, 'A') + ' ' + X + ' ' + q(R2, OHM) + ' = ' + eng(v2, 'V')]) }); }
    var p1 = I * I * R1; return Object.assign(num(p1, 'W', [V * V / R1, I * R1, V * I, I * I * R2]), { q: intro + 'How much power does R1 dissipate?', steps: base.concat(['P_R1 = I' + SQ + ' ' + X + ' R1 = (' + q(I, 'A') + ')' + SQ + ' ' + X + ' ' + q(R1, OHM) + ' = ' + eng(p1, 'W')]) });
  });
  T('parallel_current', 'circuits', 'Parallel branch currents', 'I_total = V/R1 + V/R2 + ...   I1 = I_total ' + X + ' R2 / (R1 + R2)', 'Every branch sees the full voltage. Branch currents add up at the junction.', function (r, L) {
    var V = r.pick([12, 24, 120]), R1 = r.e12(2, 3), R2 = r.e12(2, 3), R3 = r.e12(2, 3);
    if (L < 3) {
      var rs = L === 1 ? [R1, R2] : [R1, R2, R3], It = rs.reduce(function (a, b) { return a + V / b; }, 0);
      return Object.assign(num(It, 'A', [V / rs.reduce(function (a, b) { return a + b; }, 0), V / R1, It / rs.length, It * 2]), {
        q: rs.map(ohm).join(', ') + ' are connected in parallel across ' + V + ' V. What total current does the supply deliver?',
        steps: rs.map(function (x, i) { return 'I' + (i + 1) + ' = ' + V + ' V / ' + q(x, OHM) + ' = ' + eng(V / x, 'A'); }).concat(['I_total = ' + eng(It, 'A')])
      });
    }
    var Itot = r.int(5, 40) / 10, I1 = Itot * R2 / (R1 + R2);
    return Object.assign(num(I1, 'A', [Itot * R1 / (R1 + R2), Itot / 2, Itot, Itot * R2 / R1]), {
      q: 'A total current of ' + eng(Itot, 'A') + ' splits between R1 = ' + ohm(R1) + ' and R2 = ' + ohm(R2) + ' in parallel. How much flows through R1?',
      steps: ['I1 = I_total ' + X + ' R2 / (R1 + R2)', 'I1 = ' + q(Itot, 'A') + ' ' + X + ' ' + q(R2) + ' / (' + q(R1) + ' + ' + q(R2) + ')', 'I1 = ' + eng(I1, 'A')]
    });
  });
  T('kvl', 'circuits', "Kirchhoff's voltage law", 'Sum of rises = sum of drops around any loop', 'Walk around the loop: the source voltages equal all the drops added together.', function (r, L) {
    var Vs, d1, d2, extra = '', steps;
    if (L === 1) { Vs = r.pick([12, 24, 48]); d1 = r.int(1, Vs / 3); d2 = r.int(1, Vs / 3); }
    else if (L === 2) { Vs = r.pick([9, 12, 120]); d1 = r.int(10, Vs * 3) / 10; d2 = r.int(10, Vs * 3) / 10; }
    var x;
    if (L < 3) { x = Vs - d1 - d2; steps = ['V_source = V1 + V2 + V3', 'V3 = ' + q(Vs, 'V') + ' - ' + q(d1, 'V') + ' - ' + q(d2, 'V'), 'V3 = ' + eng(x, 'V')]; }
    else {
      var A = r.pick([12, 24]), B = r.pick([3, 6, 9]); Vs = A - B; d1 = r.int(1, Math.floor(Vs / 2)); d2 = 0; x = Vs - d1;
      extra = 'A ' + A + ' V battery and a ' + B + ' V battery are connected in the loop facing opposite ways. ';
      steps = ['Net source = ' + A + ' V - ' + B + ' V = ' + Vs + ' V', 'V2 = ' + Vs + ' V - ' + q(d1, 'V'), 'V2 = ' + eng(x, 'V')];
      return Object.assign(num(x, 'V', [A + B - d1, A - d1, Vs, B]), { q: extra + 'Resistor R1 drops ' + q(d1, 'V') + '. What voltage is dropped across the only other resistor, R2?', steps: steps });
    }
    return Object.assign(num(x, 'V', [Vs + d1 + d2, d1 + d2, Vs - d1, (Vs) / 3]), {
      q: 'A ' + Vs + ' V source drives three resistors in series. R1 drops ' + q(d1, 'V') + ' and R2 drops ' + q(d2, 'V') + '. What is the voltage across R3?',
      steps: steps
    });
  });
  T('kcl', 'circuits', "Kirchhoff's current law", 'Current in = current out at every node', 'Whatever flows into a junction must flow out. On a split-phase panel the neutral carries the difference of the two legs.', function (r, L) {
    if (L === 3) {
      var A = r.int(10, 45), B = r.int(5, 45); if (A === B) B += 3;
      var N = Math.abs(A - B);
      return plainNum(N, 'A', [A + B, (A + B) / 2, 0, Math.max(A, B)], {
        q: 'On a 120/240 V split-phase panel, leg A carries ' + A + ' A and leg B carries ' + B + ' A of 120 V loads only. How much current flows on the main neutral?',
        steps: ['The two legs are 180' + DEG + ' apart, so their neutral currents cancel', 'I_N = |I_A - I_B| = |' + A + ' - ' + B + '|', 'I_N = ' + N + ' A']
      });
    }
    var a = L === 1 ? r.int(1, 9) : r.int(10, 900), b = L === 1 ? r.int(1, 9) : r.int(10, 900), c = L === 1 ? r.int(1, a + b - 1) : r.int(5, a + b - 5);
    var u = L === 1 ? 'A' : 'mA', x = a + b - c;
    return plainNum(x, u, [a + b + c, a - b + c, c - a, (a + b) / 2], {
      q: 'Currents of ' + a + ' ' + u + ' and ' + b + ' ' + u + ' flow into a junction. One wire carries ' + c + ' ' + u + ' out. How much flows out on the other wire?',
      steps: ['I_in = I_out', a + ' + ' + b + ' = ' + c + ' + I_x', 'I_x = ' + x + ' ' + u]
    });
  });
  T('internal_r', 'circuits', 'Battery internal resistance', 'V_terminal = E - I ' + X + ' r,   I = E / (R + r)', 'Under load a battery sags because some voltage is lost inside it.', function (r, L) {
    var E = r.pick([6, 9, 12, 12.6, 24]), ri = r.pick([0.05, 0.1, 0.2, 0.25, 0.4]);
    if (L === 1) { var I = r.pick([1, 2, 3, 4, 5]), Vt = E - I * ri; return Object.assign(num(Vt, 'V', [E + I * ri, E, I * ri, E - ri]), { q: 'A battery has an EMF of ' + E + ' V and internal resistance ' + ri + ' ' + OHM + '. What is its terminal voltage while supplying ' + I + ' A?', steps: ['V = E - I ' + X + ' r', 'V = ' + E + ' - ' + I + ' ' + X + ' ' + ri, 'V = ' + eng(Vt, 'V')] }); }
    if (L === 2) { var I2 = r.pick([2, 4, 5, 8, 10]), Vl = E - I2 * ri, rr = (E - Vl) / I2; return Object.assign(num(rr, OHM, [Vl / I2, E / I2, (E - Vl) * I2, rr * 10]), { q: 'A battery reads ' + E + ' V with no load and ' + fmt(Vl, 4) + ' V while supplying ' + I2 + ' A. What is its internal resistance?', steps: ['r = (E - V) / I', 'r = (' + E + ' - ' + fmt(Vl, 4) + ') / ' + I2, 'r = ' + ohm(rr)] }); }
    var R = r.pick([1, 2, 4, 6, 10]), I3 = E / (R + ri), V3 = I3 * R;
    return Object.assign(num(V3, 'V', [E, E - ri, E * ri / (R + ri), E / R]), { q: 'A ' + E + ' V battery with ' + ri + ' ' + OHM + ' internal resistance powers a ' + R + ' ' + OHM + ' load. What voltage reaches the load?', steps: ['I = E / (R + r) = ' + E + ' / (' + R + ' + ' + ri + ') = ' + eng(I3, 'A'), 'V = I ' + X + ' R = ' + fmt(I3, 4) + ' ' + X + ' ' + R, 'V = ' + eng(V3, 'V')] });
  });

  /* ---- components ---- */
  function resValue(r, L) {
    if (L === 3) return r.pick([100, 105, 110, 120, 124, 133, 150, 162, 182, 200, 221, 249, 274, 301, 332, 360, 402, 475, 499, 562, 604, 681, 750, 825, 909]) * Math.pow(10, r.int(0, 3));
    var d = r.pick(E12);
    var e = L === 1 ? r.int(0, 2) : r.int(-1, 4);
    return clean(d * Math.pow(10, e));
  }
  T('color_read', 'components', 'Read a resistor colour code', 'digit, digit, (digit), multiplier, tolerance', 'Black 0, Brown 1, Red 2, Orange 3, Yellow 4, Green 5, Blue 6, Violet 7, Grey 8, White 9. Gold multiplier = 0.1.', function (r, L) {
    var v = resValue(r, L), five = L === 3, b = bandsFor(v, five);
    var opts = [ohm(v), ohm(v * 10), ohm(v / 10), ohm(Number(String(Math.round(v / Math.pow(10, Math.floor(Math.log10(v)) - 1))).split('').reverse().join('')) * Math.pow(10, Math.floor(Math.log10(v)) - 1) || v * 100)];
    if (opts[3] === opts[0] || opts[3] === opts[1] || opts[3] === opts[2]) opts[3] = ohm(v * 100);
    return mcqShuffle(r, opts, {
      q: 'What is the value of this ' + (five ? '5' : '4') + '-band resistor? Bands: ' + b.join(', ') + '.',
      visual: { type: 'svg', svg: resistorSVG(b) },
      steps: [b.slice(0, five ? 3 : 2).join(', ') + ' = ' + b.slice(0, five ? 3 : 2).map(function (n) { return COLORS.map(function (c) { return c[0]; }).indexOf(n); }).join(''),
        'Multiplier ' + b[five ? 3 : 2] + ' = ' + X + ' ' + fmt(b[five ? 3 : 2] === 'Gold' ? 0.1 : b[five ? 3 : 2] === 'Silver' ? 0.01 : Math.pow(10, COLORS.map(function (c) { return c[0]; }).indexOf(b[five ? 3 : 2])), 6),
        'Value = ' + ohm(v) + ', tolerance ' + (five ? '1' : '5') + ' percent (' + b[b.length - 1] + ')']
    });
  });
  T('color_pick', 'components', 'Choose the colour bands', 'Write the value as digits ' + X + ' 10^n, then colour each part', 'For 4.7 k' + OHM + ': 4, 7 and two zeros = Yellow, Violet, Red.', function (r, L) {
    var v = resValue(r, L), five = L === 3, b = bandsFor(v, five);
    var w1 = bandsFor(v * 10, five), w2 = bandsFor(v / 10 >= 1 ? v / 10 : v * 100, five);
    var w3 = b.slice(); var tmp = w3[0]; w3[0] = w3[1]; w3[1] = tmp;
    if (w3.join() === b.join()) { w3 = b.slice(); w3[1] = COLORS[(COLORS.map(function (c) { return c[0]; }).indexOf(w3[1]) + 1) % 10][0]; }
    var cand = [b, w1, w2, w3], opts = [], cols = [];
    cand.forEach(function (c) { var s = c.join(', '); if (opts.indexOf(s) < 0) { opts.push(s); cols.push(c.map(colorHex)); } });
    while (opts.length < 4) { var extra = bandsFor(v * Math.pow(10, opts.length + 1), five); opts.push(extra.join(', ')); cols.push(extra.map(colorHex)); }
    return mcqShuffle(r, opts, {
      q: 'Which colour bands mark a ' + ohm(v) + ' ' + (five ? '1 percent 5-band' : '5 percent 4-band') + ' resistor?',
      steps: ['Digits of ' + fmt(v, 6) + ' ' + OHM + ': ' + b.slice(0, five ? 3 : 2).join(', '), 'Multiplier band: ' + b[five ? 3 : 2], 'Tolerance band: ' + b[b.length - 1]]
    }, cols);
  });
  T('led_resistor', 'components', 'LED series resistor', 'R = (V_supply - V_led) / I_led', 'Then pick the next standard value up so the LED gets slightly less current, never more.', function (r, L) {
    var Vs, Vf, I, col;
    if (L === 1) { Vs = 5; Vf = 2; I = 0.02; col = 'red'; }
    else { Vs = r.pick([5, 9, 12]); var led = r.pick([['red', 2.0], ['yellow', 2.1], ['green', 2.2], ['blue', 3.2], ['white', 3.2]]); col = led[0]; Vf = led[1]; I = r.pick([10, 15, 20]) / 1000; }
    var R = (Vs - Vf) / I;
    var base = 'A ' + col + ' LED (forward voltage ' + Vf + ' V) must run at ' + eng(I, 'A') + ' from a ' + Vs + ' V supply. ';
    if (L < 3) return Object.assign(num(R, OHM, [Vs / I, Vf / I, (Vs + Vf) / I, R / 10]), { q: base + 'What series resistance is needed?', steps: ['R = (V_s - V_f) / I', 'R = (' + Vs + ' - ' + Vf + ') / ' + q(I, 'A'), 'R = ' + ohm(R)] });
    var std = e12Up(R), i = E12.indexOf(std / Math.pow(10, Math.floor(Math.log10(std)) - 1));
    var lower = clean(E12[(i + 11) % 12] * Math.pow(10, Math.floor(Math.log10(std)) - 1 - (i === 0 ? 1 : 0)));
    return plainNum(std, OHM, [lower, clean(R), e12Up(Vs / I), e12Up(R * 1.3)], { integer: true, q: base + 'What is the nearest standard E12 resistor at or above the calculated value? (E12: 10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82 ' + X + ' 10^n)', steps: ['R = (' + Vs + ' - ' + Vf + ') / ' + q(I, 'A') + ' = ' + ohm(R), 'Next E12 value up: ' + ohm(std)] });
  });
  T('rc_tau', 'components', 'RC time constant', 'tau = R ' + X + ' C,   V_C = V_s (1 - e^(-t/tau))', 'After one tau a capacitor reaches 63 percent; after 5 tau it is considered fully charged.', function (r, L) {
    var R = r.e12(3, 5), C = r.e12(0, 2) * 1e-6, tau = R * C;
    var base = 'A ' + eng(C, 'F') + ' capacitor charges through ' + ohm(R) + '. ';
    if (L === 1) return Object.assign(num(tau, 's', [R / C, tau * 5, tau * 1000, C / R]), { q: base + 'What is the time constant?', steps: ['tau = R ' + X + ' C', 'tau = ' + q(R, OHM) + ' ' + X + ' ' + q(C, 'F'), 'tau = ' + eng(tau, 's')] });
    if (L === 2) return Object.assign(num(5 * tau, 's', [tau, 3 * tau, 10 * tau, 0.632 * tau]), { q: base + 'About how long until it is fully charged (5 time constants)?', steps: ['tau = R ' + X + ' C = ' + eng(tau, 's'), 't = 5 ' + X + ' tau', 't = ' + eng(5 * tau, 's')] });
    var Vs = r.pick([5, 9, 12, 24]), k = r.pick([1, 2, 3]), Vc = Vs * (1 - Math.exp(-k));
    return Object.assign(num(Vc, 'V', [Vs * Math.exp(-k), Vs * 0.632 * k, Vs, Vs / (k + 1)]), { q: base + 'The supply is ' + Vs + ' V and the capacitor starts empty. What is its voltage after ' + eng(k * tau, 's') + '?', steps: ['tau = ' + eng(tau, 's') + ', so t = ' + k + ' tau', 'V_C = ' + Vs + ' ' + X + ' (1 - e^-' + k + ')', 'V_C = ' + eng(Vc, 'V')] });
  });
  T('cap_combo', 'components', 'Capacitors in series and parallel', 'Parallel: C = C1 + C2.  Series: C = C1 C2 / (C1 + C2)', 'Capacitors combine the opposite way to resistors.', function (r, L) {
    var a = r.e12(0, 2) * 1e-6, b = r.e12(0, 2) * 1e-6, c = r.e12(0, 2) * 1e-6, t, qs, st;
    function ser(x, y) { return x * y / (x + y); }
    if (L === 1) { t = a + b; qs = eng(a, 'F') + ' and ' + eng(b, 'F') + ' capacitors are connected in parallel. What is the total capacitance?'; st = ['C = C1 + C2', 'C = ' + eng(a, 'F') + ' + ' + eng(b, 'F'), 'C = ' + eng(t, 'F')]; return Object.assign(num(t, 'F', [ser(a, b), (a + b) / 2, a * b * 1e6, t * 10]), { q: qs, steps: st }); }
    if (L === 2) { t = ser(a, b); qs = eng(a, 'F') + ' and ' + eng(b, 'F') + ' capacitors are connected in series. What is the total capacitance?'; st = ['C = C1 ' + X + ' C2 / (C1 + C2)', 'C = ' + eng(a, 'F') + ' ' + X + ' ' + eng(b, 'F') + ' / (' + eng(a, 'F') + ' + ' + eng(b, 'F') + ')', 'C = ' + eng(t, 'F')]; return Object.assign(num(t, 'F', [a + b, (a + b) / 2, Math.min(a, b) * 2, t / 10]), { q: qs, steps: st }); }
    var p = b + c; t = ser(a, p);
    return Object.assign(num(t, 'F', [a + p, ser(a, b) + c, a + ser(b, c), p]), { q: 'C1 = ' + eng(a, 'F') + ' is in series with a parallel pair C2 = ' + eng(b, 'F') + ' and C3 = ' + eng(c, 'F') + '. What is the total capacitance?', steps: ['C2 + C3 = ' + eng(p, 'F'), 'C = C1 ' + X + ' (C2 + C3) / (C1 + C2 + C3)', 'C = ' + eng(t, 'F')] });
  });
  T('reactance', 'components', 'Reactance and resonance', 'X_L = 2' + PI + 'fL,  X_C = 1 / (2' + PI + 'fC),  f0 = 1 / (2' + PI + ROOT + 'LC)', 'Inductors oppose AC more at high frequency, capacitors less.', function (r, L) {
    var f = r.pick([50, 60]);
    if (L === 1) { var Lh = r.e12(1, 2) * 1e-3, XL = 2 * Math.PI * f * Lh; return Object.assign(num(XL, OHM, [f * Lh, 1 / (2 * Math.PI * f * Lh), XL * 1000, Math.PI * f * Lh]), { q: 'What is the reactance of a ' + eng(Lh, 'H') + ' inductor at ' + f + ' Hz?', steps: ['X_L = 2' + PI + ' ' + X + ' f ' + X + ' L', 'X_L = 2' + PI + ' ' + X + ' ' + f + ' ' + X + ' ' + q(Lh, 'H'), 'X_L = ' + ohm(XL)] }); }
    if (L === 2) { var C = r.e12(0, 2) * 1e-6, XC = 1 / (2 * Math.PI * f * C); return Object.assign(num(XC, OHM, [2 * Math.PI * f * C, 1 / (f * C), XC / 1000, 1 / (Math.PI * f * C)]), { q: 'What is the reactance of a ' + eng(C, 'F') + ' capacitor at ' + f + ' Hz?', steps: ['X_C = 1 / (2' + PI + ' ' + X + ' f ' + X + ' C)', 'X_C = 1 / (2' + PI + ' ' + X + ' ' + f + ' ' + X + ' ' + q(C, 'F') + ')', 'X_C = ' + ohm(XC)] }); }
    var L3 = r.e12(0, 2) * 1e-3, C3 = r.e12(1, 3) * 1e-9, f0 = 1 / (2 * Math.PI * Math.sqrt(L3 * C3));
    return Object.assign(num(f0, 'Hz', [1 / Math.sqrt(L3 * C3), 1 / (2 * Math.PI * L3 * C3), f0 * 2 * Math.PI, f0 / 10]), { q: 'At what frequency does a ' + eng(L3, 'H') + ' inductor resonate with a ' + eng(C3, 'F') + ' capacitor?', steps: ['f0 = 1 / (2' + PI + ROOT + '(L ' + X + ' C))', 'f0 = 1 / (2' + PI + ROOT + '(' + q(L3, 'H') + ' ' + X + ' ' + q(C3, 'F') + '))', 'f0 = ' + eng(f0, 'Hz')] });
  });

  /* ---- AC ---- */
  T('rms', 'ac', 'RMS, peak and peak-to-peak', 'V_rms = V_peak / ' + ROOT + '2,  V_pp = 2 V_peak', 'Mains ratings (120 V, 230 V) are RMS values. The peak is 1.414 times higher.', function (r, L) {
    var s2 = Math.SQRT2;
    if (L === 1) { var Vp = r.pick([10, 20, 100, 170, 311, 340]), Vr = Vp / s2; return Object.assign(num(Vr, 'V', [Vp * s2, Vp / 2, Vp * 2, Vp * 0.637]), { q: 'An AC waveform has a peak of ' + Vp + ' V. What is its RMS value?', steps: ['V_rms = V_peak / ' + ROOT + '2', 'V_rms = ' + Vp + ' / 1.414', 'V_rms = ' + eng(Vr, 'V')] }); }
    if (L === 2) { var V = r.pick([120, 220, 230, 240]), Vpk = V * s2; return Object.assign(num(Vpk, 'V', [V / s2, V * 2, V * s2 * 2, V * 1.11]), { q: 'A ' + V + ' V RMS mains supply reaches what peak voltage?', steps: ['V_peak = V_rms ' + X + ' ' + ROOT + '2', 'V_peak = ' + V + ' ' + X + ' 1.414', 'V_peak = ' + eng(Vpk, 'V')] }); }
    var V3 = r.pick([120, 230, 240, 12, 24]), Vpp = 2 * V3 * s2; return Object.assign(num(Vpp, 'V', [V3 * s2, 2 * V3, 2 * V3 / s2, V3 * 4]), { q: 'An oscilloscope shows a ' + V3 + ' V RMS sine wave. What peak-to-peak voltage will it measure?', steps: ['V_peak = ' + V3 + ' ' + X + ' 1.414 = ' + eng(V3 * s2, 'V'), 'V_pp = 2 ' + X + ' V_peak', 'V_pp = ' + eng(Vpp, 'V')] });
  });
  T('period', 'ac', 'Frequency and period', 'T = 1 / f,   f = 1 / T', 'Liberia, Europe and most of Africa use 50 Hz; the Americas use 60 Hz.', function (r, L) {
    if (L === 1) { var f = r.pick([50, 60, 400, 1000]), T2 = 1 / f; return Object.assign(num(T2, 's', [f, T2 * 2, 1 / (2 * f), T2 / 10]), { q: 'What is the period of a ' + f + ' Hz waveform?', steps: ['T = 1 / f', 'T = 1 / ' + f, 'T = ' + eng(T2, 's')] }); }
    if (L === 2) { var Tm = r.pick([0.5, 1, 2, 2.5, 4, 5, 8, 10, 20]) / 1000, f2 = 1 / Tm; return Object.assign(num(f2, 'Hz', [Tm * 1000, f2 / 1000, f2 * 2, f2 * 1000]), { q: 'One cycle on the scope lasts ' + eng(Tm, 's') + '. What is the frequency?', steps: ['f = 1 / T', 'f = 1 / ' + q(Tm, 's'), 'f = ' + eng(f2, 'Hz')] }); }
    var f3 = r.pick([50, 60]), t = r.pick([100, 250, 500, 1000, 2000]) / 1000, n = f3 * t;
    return plainNum(n, 'cycles', [n * 2, n / 2, t / f3, n + f3], { q: 'How many complete cycles does a ' + f3 + ' Hz supply make in ' + eng(t, 's') + '?', steps: ['cycles = f ' + X + ' t', 'cycles = ' + f3 + ' ' + X + ' ' + q(t, 's'), 'cycles = ' + fmt(n)] });
  });
  T('pf', 'ac', 'Power factor', 'P = V ' + X + ' I ' + X + ' pf,  S = V ' + X + ' I,  Q = ' + ROOT + '(S' + SQ + ' - P' + SQ + ')', 'Real power (W) does the work. Apparent power (VA) sizes the cables, inverters and generators.', function (r, L) {
    var V = r.pick([120, 230, 240]), I = r.int(2, 30), pf = r.pick([0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]), S = V * I, P = S * pf;
    if (L === 1) return Object.assign(num(P, 'W', [S, S / pf, V * pf, P / 1000]), { q: 'A motor on ' + V + ' V draws ' + I + ' A at a power factor of ' + pf + '. What real power does it use?', steps: ['P = V ' + X + ' I ' + X + ' pf', 'P = ' + V + ' ' + X + ' ' + I + ' ' + X + ' ' + pf, 'P = ' + eng(P, 'W')] });
    if (L === 2) { var Pr = Math.round(P); var pf2 = Pr / S; return plainNum(pf2, '', [S / Pr, 1 - pf2, pf2 * 100, pf2 / 2], { q: 'A load on ' + V + ' V draws ' + I + ' A and a wattmeter reads ' + Pr + ' W. What is its power factor (a number from 0 to 1)?', steps: ['pf = P / (V ' + X + ' I)', 'pf = ' + Pr + ' / (' + V + ' ' + X + ' ' + I + ')', 'pf = ' + fmt(pf2)] }); }
    var Q = Math.sqrt(S * S - P * P);
    return Object.assign(num(Q, 'VAR', [S - P, S, P, S * (1 - pf)]), { q: 'A load uses ' + eng(P, 'W') + ' of real power at a power factor of ' + pf + ' on ' + V + ' V. What is its reactive power?', steps: ['S = P / pf = ' + q(P, 'W') + ' / ' + pf + ' = ' + eng(S, 'VA'), 'Q = ' + ROOT + '(S' + SQ + ' - P' + SQ + ')', 'Q = ' + eng(Q, 'VAR')] });
  });
  T('impedance', 'ac', 'Impedance of RL and RC circuits', 'Z = ' + ROOT + '(R' + SQ + ' + X' + SQ + '),  theta = atan(X / R)', 'Resistance and reactance add like the sides of a right-angled triangle.', function (r, L) {
    if (L === 1) { var k = r.pick([1, 2, 5, 10, 20]), tr = r.pick([[3, 4, 5], [6, 8, 10], [5, 12, 13], [8, 15, 17]]), R = tr[0] * k, Xr = tr[1] * k, Z = tr[2] * k; return plainNum(Z, OHM, [R + Xr, Xr - R, (R + Xr) / 2, R * Xr / 10], { q: 'A circuit has ' + R + ' ' + OHM + ' of resistance and ' + Xr + ' ' + OHM + ' of inductive reactance in series. What is its impedance?', steps: ['Z = ' + ROOT + '(R' + SQ + ' + X' + SQ + ')', 'Z = ' + ROOT + '(' + R + SQ + ' + ' + Xr + SQ + ')', 'Z = ' + Z + ' ' + OHM] }); }
    var R2 = r.e12(2, 3), X2 = r.e12(2, 3), Z2 = Math.sqrt(R2 * R2 + X2 * X2);
    if (L === 2) { var V = r.pick([120, 230]), I = V / Z2; return Object.assign(num(I, 'A', [V / (R2 + X2), V / R2, V / X2, V * Z2 / 1000]), { q: 'A series circuit with R = ' + ohm(R2) + ' and X_L = ' + ohm(X2) + ' is connected to ' + V + ' V AC. What current flows?', steps: ['Z = ' + ROOT + '(' + q(R2) + SQ + ' + ' + q(X2) + SQ + ') = ' + ohm(Z2), 'I = V / Z = ' + V + ' / ' + q(Z2, OHM), 'I = ' + eng(I, 'A')] }); }
    var th = Math.atan(X2 / R2) * 180 / Math.PI;
    return plainNum(th, DEG, [90 - th, Math.atan(R2 / X2), X2 / R2 * 45, th * 2], { q: 'A series RL circuit has R = ' + ohm(R2) + ' and X_L = ' + ohm(X2) + '. By what phase angle does the current lag the voltage (degrees)?', steps: ['theta = atan(X_L / R)', 'theta = atan(' + q(X2) + ' / ' + q(R2) + ')', 'theta = ' + fmt(th) + DEG] });
  });
  T('three_phase', 'ac', 'Three-phase power', 'P = ' + ROOT + '3 ' + X + ' V_L ' + X + ' I_L ' + X + ' pf,   V_phase = V_L / ' + ROOT + '3', 'Line voltage is ' + ROOT + '3 = 1.732 times the phase voltage in a star (wye) system.', function (r, L) {
    var VL = r.pick([208, 380, 400, 415, 480]), pf = r.pick([0.8, 0.85, 0.9, 1]);
    if (L === 1) { var I = r.int(5, 60), P = Math.sqrt(3) * VL * I * pf; return Object.assign(num(P, 'W', [VL * I * pf, 3 * VL * I * pf, Math.sqrt(3) * VL * I, P / Math.sqrt(3)]), { q: 'A three-phase motor on ' + VL + ' V line voltage draws ' + I + ' A per line at a power factor of ' + pf + '. What real power does it use?', steps: ['P = ' + ROOT + '3 ' + X + ' V_L ' + X + ' I_L ' + X + ' pf', 'P = 1.732 ' + X + ' ' + VL + ' ' + X + ' ' + I + ' ' + X + ' ' + pf, 'P = ' + eng(P, 'W')] }); }
    if (L === 2) { var Pk = r.pick([5, 7.5, 11, 15, 22, 30, 37]) * 1000, I2 = Pk / (Math.sqrt(3) * VL * pf); return Object.assign(num(I2, 'A', [Pk / (VL * pf), Pk / (3 * VL * pf), Pk / (Math.sqrt(3) * VL), I2 * Math.sqrt(3)]), { q: 'A ' + eng(Pk, 'W') + ' three-phase load runs on ' + VL + ' V at a power factor of ' + pf + '. What line current does it draw?', steps: ['I_L = P / (' + ROOT + '3 ' + X + ' V_L ' + X + ' pf)', 'I_L = ' + q(Pk, 'W') + ' / (1.732 ' + X + ' ' + VL + ' ' + X + ' ' + pf + ')', 'I_L = ' + eng(I2, 'A')] }); }
    var Vp = VL / Math.sqrt(3); return Object.assign(num(Vp, 'V', [VL * Math.sqrt(3), VL / 3, VL / 2, VL]), { q: 'A star (wye) system has ' + VL + ' V between lines. What is the voltage from each line to neutral?', steps: ['V_phase = V_L / ' + ROOT + '3', 'V_phase = ' + VL + ' / 1.732', 'V_phase = ' + eng(Vp, 'V')] });
  });
  T('transformer', 'ac', 'Transformer ratios', 'V_s / V_p = N_s / N_p,   I_p ' + X + ' V_p = I_s ' + X + ' V_s', 'An ideal transformer keeps power the same: step the voltage down and the current goes up.', function (r, L) {
    if (L === 1) { var Vp = r.pick([120, 230, 240]), Np = r.pick([500, 1000, 1200, 2000]), Ns = r.pick([50, 100, 120, 200, 250]), Vs = Vp * Ns / Np; return Object.assign(num(Vs, 'V', [Vp * Np / Ns, Vp / Ns, Vp - Ns, Vs * 10]), { q: 'A transformer has ' + Np + ' primary turns and ' + Ns + ' secondary turns. With ' + Vp + ' V on the primary, what is the secondary voltage?', steps: ['V_s = V_p ' + X + ' N_s / N_p', 'V_s = ' + Vp + ' ' + X + ' ' + Ns + ' / ' + Np, 'V_s = ' + eng(Vs, 'V')] }); }
    if (L === 2) { var a = r.pick([[230, 12], [240, 24], [120, 12], [230, 23], [480, 120], [11000, 230], [240, 6]]), ratio = a[0] / a[1]; return plainNum(ratio, ': 1', [a[1] / a[0], ratio * 2, a[0] - a[1], ratio / 2], { q: 'What turns ratio (N_p : N_s) steps ' + a[0] + ' V down to ' + a[1] + ' V?', steps: ['N_p / N_s = V_p / V_s', 'N_p / N_s = ' + a[0] + ' / ' + a[1], 'Ratio = ' + fmt(ratio) + ' : 1'] }); }
    var Vp3 = r.pick([120, 230, 240]), Vs3 = r.pick([6, 12, 24]), Is = r.pick([1, 2, 3, 5, 8, 10]), Ip = Is * Vs3 / Vp3;
    return Object.assign(num(Ip, 'A', [Is * Vp3 / Vs3, Is, Is / Vs3, Ip * 10]), { q: 'An ideal ' + Vp3 + ' V to ' + Vs3 + ' V transformer supplies ' + Is + ' A on its secondary. What current flows in the primary?', steps: ['V_p ' + X + ' I_p = V_s ' + X + ' I_s', 'I_p = ' + Vs3 + ' ' + X + ' ' + Is + ' / ' + Vp3, 'I_p = ' + eng(Ip, 'A')] });
  });

  /* ---- house wiring ---- */
  function nextBreaker(a) { for (var i = 0; i < BREAKERS.length; i++) if (BREAKERS[i] >= a - 1e-9) return BREAKERS[i]; return BREAKERS[BREAKERS.length - 1]; }
  function prevBreaker(b) { var i = BREAKERS.indexOf(b); return BREAKERS[Math.max(0, i - 1)]; }
  T('breaker_size', 'house', 'Breaker sizing (125 percent rule)', 'Breaker >= 1.25 ' + X + ' continuous + 1.00 ' + X + ' non-continuous, then round up to a standard size', 'Standard sizes: 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100 A.', function (r, L) {
    var A, steps, qs, need;
    if (L === 1) { A = r.pick([10, 12, 14, 16, 19, 22, 24, 28, 32, 36, 40, 44]); need = 1.25 * A; qs = 'A continuous load draws ' + A + ' A. What is the smallest standard breaker allowed?'; steps = ['Minimum = 1.25 ' + X + ' ' + A + ' A = ' + fmt(need) + ' A']; }
    else if (L === 2) { var W = r.pick([1800, 2400, 3000, 3600, 4500, 5000, 5500, 7200, 9600]), V = W > 4000 ? 240 : r.pick([120, 240]); A = W / V; need = 1.25 * A; qs = 'A ' + W + ' W water heater (a continuous load) runs on ' + V + ' V. What is the smallest standard breaker allowed?'; steps = ['I = ' + W + ' W / ' + V + ' V = ' + fmt(A) + ' A', 'Minimum = 1.25 ' + X + ' ' + fmt(A) + ' A = ' + fmt(need) + ' A']; }
    else { var c = r.int(8, 30), n = r.int(4, 24); A = c + n; need = 1.25 * c + n; qs = 'A feeder supplies ' + c + ' A of continuous load and ' + n + ' A of non-continuous load. What is the smallest standard overcurrent device allowed?'; steps = ['Minimum = 1.25 ' + X + ' ' + c + ' + ' + n + ' = ' + fmt(need) + ' A']; }
    var b = nextBreaker(need);
    steps.push('Round up to the next standard size: ' + b + ' A');
    var w = [prevBreaker(b), nextBreaker(A) === b ? BREAKERS[BREAKERS.indexOf(b) + 1] : nextBreaker(A), BREAKERS[BREAKERS.indexOf(b) + 1], BREAKERS[BREAKERS.indexOf(b) + 2]];
    return plainNum(b, 'A', w, { integer: true, q: qs, steps: steps });
  });
  T('wire_gauge', 'house', 'Cable size for a breaker', '14 AWG: 15 A, 12 AWG: 20 A, 10 AWG: 30 A, 8 AWG: 40 A, 6 AWG: 55 A (NM cable, 60' + DEG + 'C)', 'The breaker protects the cable, so the cable must be rated at least as high as the breaker.', function (r, L) {
    var b, steps = [], qs;
    if (L === 1) { b = r.pick([15, 20, 30]); qs = 'What is the smallest copper NM cable allowed on a ' + b + ' A breaker?'; }
    else if (L === 2) { b = r.pick([40, 50, 60]); qs = 'What is the smallest copper NM cable (60' + DEG + 'C column) for a ' + b + ' A circuit?'; }
    else { var A = r.pick([11, 13, 15, 18, 22, 26, 30]); b = nextBreaker(1.25 * A); qs = 'A continuous load draws ' + A + ' A. After sizing the breaker at 125 percent, what is the smallest copper NM cable?'; steps.push('Breaker = next size >= 1.25 ' + X + ' ' + A + ' = ' + b + ' A'); }
    var idx = 0; while (NM_AMPACITY[idx][1] < b) idx++;
    var opts = [NM_AMPACITY[idx][0]];
    [idx - 1, idx + 1, idx - 2, idx + 2, idx + 3].forEach(function (k) { if (opts.length < 4 && k >= 0 && k < NM_AMPACITY.length) opts.push(NM_AMPACITY[k][0]); });
    steps.push(NM_AMPACITY[idx][0] + ' is rated ' + NM_AMPACITY[idx][1] + ' A, enough for ' + b + ' A');
    if (idx > 0) steps.push(NM_AMPACITY[idx - 1][0] + ' (' + NM_AMPACITY[idx - 1][1] + ' A) would overheat before the breaker trips');
    return mcqShuffle(r, opts, { q: qs, steps: steps });
  });
  T('vdrop', 'house', 'Voltage drop', 'V_drop = 2 ' + X + ' L ' + X + ' I ' + X + ' R / 1000   (R in ' + OHM + ' per 1000 ft)', 'Keep branch circuits under 3 percent drop. Copper: 14 AWG 3.14, 12 AWG 1.98, 10 AWG 1.24 ' + OHM + '/1000 ft.', function (r, L) {
    var g = r.pick(['14 AWG', '12 AWG', '10 AWG']), Rk = CU_OHMS[g], Lf = r.pick([40, 50, 60, 75, 100, 120, 150]), I = r.pick([8, 10, 12, 15, 16]), V = 120;
    var Vd = 2 * Lf * I * Rk / 1000;
    var base = 'A ' + Lf + ' ft run of ' + g + ' copper (' + Rk + ' ' + OHM + ' per 1000 ft) carries ' + I + ' A. ';
    if (L === 1) return Object.assign(num(Vd, 'V', [Vd / 2, Vd * 1000, Lf * I * Rk, Vd / V * 100]), { q: base + 'What is the voltage drop (out and back)?', steps: ['V_drop = 2 ' + X + ' L ' + X + ' I ' + X + ' R / 1000', 'V_drop = 2 ' + X + ' ' + Lf + ' ' + X + ' ' + I + ' ' + X + ' ' + Rk + ' / 1000', 'V_drop = ' + eng(Vd, 'V')] });
    if (L === 2) { var pc = Vd / V * 100; return plainNum(pc, '%', [pc / 2, Vd, pc * 2, 100 - pc], { q: base + 'On a 120 V circuit, what is the voltage drop as a percentage?', steps: ['V_drop = 2 ' + X + ' ' + Lf + ' ' + X + ' ' + I + ' ' + X + ' ' + Rk + ' / 1000 = ' + eng(Vd, 'V'), 'percent = V_drop / 120 ' + X + ' 100', 'percent = ' + fmt(pc) + ' %'] }); }
    var maxL = 0.03 * V * 1000 / (2 * I * Rk);
    return plainNum(maxL, 'ft', [maxL * 2, maxL / 2, 0.05 * V * 1000 / (2 * I * Rk), 0.03 * V * 1000 / (I * Rk) / 4], { q: 'How long can a 120 V circuit of ' + g + ' copper (' + Rk + ' ' + OHM + ' per 1000 ft) carrying ' + I + ' A run before the drop exceeds 3 percent?', steps: ['Allowed drop = 3 % ' + X + ' 120 V = 3.6 V', 'L = 3.6 ' + X + ' 1000 / (2 ' + X + ' ' + I + ' ' + X + ' ' + Rk + ')', 'L = ' + fmt(maxL) + ' ft'] });
  });
  T('box_fill', 'house', 'Box fill (NEC 314.16)', 'Each insulated conductor 1, all grounds together 1, each device 2, internal clamps 1. 14 AWG = 2.0 in' + '\u00B3' + ', 12 AWG = 2.25 in' + '\u00B3', 'Wires that pass straight through count once; pigtails that never leave the box are free.', function (r, L) {
    var g = r.pick([14, 12]), vol = BOX_VOL[g], ins = r.int(2, 8), dev = r.int(0, 2), clamps = r.chance(0.5) ? 1 : 0;
    var cnt = ins + 1 + 2 * dev + clamps;
    var desc = ins + ' insulated ' + g + ' AWG conductors, their bare ground wires, ' + (dev ? dev + ' device' + (dev > 1 ? 's' : '') + ' (switch or receptacle)' : 'no devices') + (clamps ? ' and internal cable clamps' : ' and no internal clamps');
    var steps = ['Insulated conductors: ' + ins, 'All grounds together: 1', 'Devices: ' + dev + ' ' + X + ' 2 = ' + 2 * dev, 'Clamps: ' + clamps, 'Total allowances = ' + cnt];
    if (L === 1) return plainNum(cnt, 'allowances', [cnt - 1, ins + dev, cnt + 2, ins + 2 * dev + 3], { integer: true, q: 'A box holds ' + desc + '. How many conductor allowances does it count as?', steps: steps });
    if (L === 2) { var need = cnt * vol; return plainNum(need, 'cubic in', [ins * vol, cnt * 2, (cnt - 1) * vol, cnt * 2.5], { q: 'A box holds ' + desc + '. What is the minimum box volume?', steps: steps.concat([cnt + ' ' + X + ' ' + vol + ' = ' + fmt(need) + ' cubic in']) }); }
    var box = r.pick([12.5, 15.5, 18, 20.3, 21, 22.5]), fixed = 1 + 2 * dev + clamps, maxIns = Math.floor(box / vol) - fixed;
    if (maxIns < 1) { box = 22.5; maxIns = Math.floor(box / vol) - fixed; }
    return plainNum(maxIns, 'conductors', [Math.floor(box / vol), maxIns + 1, maxIns - 1, Math.floor(box / 2)], { integer: true, q: 'A ' + box + ' cubic inch box will hold ' + (dev ? dev + ' device' + (dev > 1 ? 's' : '') : 'no devices') + ', the ground wires' + (clamps ? ' and internal clamps' : '') + '. How many insulated ' + g + ' AWG conductors can it take?', steps: ['Box allows ' + box + ' / ' + vol + ' = ' + fmt(box / vol) + ', so ' + Math.floor(box / vol) + ' allowances', 'Already used: grounds 1 + devices ' + 2 * dev + ' + clamps ' + clamps + ' = ' + fixed, 'Insulated conductors = ' + Math.floor(box / vol) + ' - ' + fixed + ' = ' + maxIns] });
  });
  T('lights', 'house', 'How many fixtures per circuit', 'N = floor(0.8 ' + X + ' breaker ' + X + ' volts / watts per fixture)', 'Lighting often runs for hours, so plan on 80 percent of the breaker rating.', function (r, L) {
    var b, V, W;
    if (L === 1) { b = 15; V = 120; W = r.pick([9, 12, 15, 60, 75, 100]); }
    else if (L === 2) { b = 20; V = 120; W = r.pick([18, 24, 40, 65, 150, 200]); }
    else { b = r.pick([10, 16]); V = 230; W = r.pick([36, 58, 100, 150, 250]); }
    var cap = 0.8 * b * V, n = Math.floor(cap / W);
    return plainNum(n, 'fixtures', [Math.floor(b * V / W), n + 1, Math.floor(n / 2), Math.ceil(cap / W) + 2], { integer: true, q: 'How many ' + W + ' W fixtures can share a ' + b + ' A, ' + V + ' V lighting circuit loaded to 80 percent?', steps: ['Usable = 0.8 ' + X + ' ' + b + ' A ' + X + ' ' + V + ' V = ' + fmt(cap) + ' W', 'N = ' + fmt(cap) + ' / ' + W + ' = ' + fmt(cap / W), 'Round down: ' + n + ' fixtures'] });
  });
  T('circuit_load', 'house', 'Circuit loading', 'I_total = sum of (P / V);  load percent = I_total / breaker ' + X + ' 100', 'A kitchen circuit can trip when the kettle and the microwave run together.', function (r, L) {
    var pool = [['kettle', 1500], ['microwave', 1100], ['toaster', 900], ['coffee maker', 1000], ['blender', 400], ['fridge', 180], ['TV', 120], ['laptop', 65], ['fan', 60], ['iron', 1200], ['rice cooker', 700]];
    var n = L === 1 ? 2 : 3, pick = r.shuffle(pool).slice(0, n), V = 120, b = r.pick([15, 20]);
    var I = pick.reduce(function (a, p) { return a + p[1] / V; }, 0);
    var list = pick.map(function (p) { return 'a ' + p[1] + ' W ' + p[0]; }).join(', ');
    var steps = pick.map(function (p) { return p[0] + ': ' + p[1] + ' / ' + V + ' = ' + fmt(p[1] / V) + ' A'; }).concat(['Total = ' + fmt(I) + ' A']);
    if (L < 3) return Object.assign(num(I, 'A', [I * V / 240, pick.reduce(function (a, p) { return a + p[1]; }, 0) / 240, I / n, I * 1.25]), { q: 'On one ' + V + ' V circuit you run ' + list + ' at the same time. What total current flows?', steps: steps });
    var pc = I / b * 100;
    return plainNum(pc, '%', [pc / 1.25, 100 - pc, I, pc * 0.8], { q: 'On one ' + b + ' A, ' + V + ' V circuit you run ' + list + ' at the same time. What percentage of the breaker rating is that?', steps: steps.concat(['Load = ' + fmt(I) + ' / ' + b + ' ' + X + ' 100 = ' + fmt(pc) + ' %' + (pc > 100 ? ' (the breaker will trip)' : pc > 80 ? ' (above 80 percent: avoid for long runs)' : '')]) });
  });
  T('wire_color', 'house', 'Wire colours (NEC and IEC)', 'NEC: black/red hot, white neutral, green or bare ground.  IEC: brown line, blue neutral, green-yellow earth', 'Always test: colours tell you the intent, a tester tells you the truth.', function (r, L) {
    var pool = WIRE_Q.filter(function (x) { return x[0] === L; }), it = r.pick(pool);
    var opts = it[2].map(function (o) { return o[0]; }), cols = it[2].map(function (o) { return o[2] ? [o[1], o[2]] : [o[1]]; });
    return mcqShuffle(r, opts, { q: it[1], visual: { type: 'svg', svg: wireSVG([it[2][0][1]], it[2][0][2]) }, hideVisualUntilAnswered: true, steps: ['Answer: ' + it[2][0][0]] }, cols);
  });
  T('code_mcq', 'house', 'Safety and code rules', 'Dead test before you touch. GFCI in wet areas. 125 percent for continuous loads.', 'These are based on the US NEC used throughout ElecSim; local codes may add rules.', function (r, L) {
    var pool = CODE_Q.filter(function (x) { return x[0] === L; }), it = r.pick(pool);
    return mcqShuffle(r, it[2].slice(), { q: it[1], steps: ['Answer: ' + it[2][0]] });
  });
  T('part_id', 'house', 'Identify the hardware', 'Look at the shape, terminals and markings', 'Every photo comes from the ElecSim hardware bench, workshop and energy designer.', function (r, L) {
    var pool = PARTS.filter(function (x) { return x[0] === L; }), it = r.pick(pool);
    var others = r.shuffle(PARTS.filter(function (x) { return x !== it && (x[0] === L || r.chance(0.3)); })).slice(0, 3).map(function (x) { return x[2]; });
    return mcqShuffle(r, [it[2]].concat(others), { q: 'What is this?', visual: { type: 'img', src: it[1] }, steps: ['Answer: ' + it[2]] });
  });

  /* ---- energy ---- */
  T('kwh', 'energy', 'Energy in kWh', 'kWh = W ' + X + ' hours / 1000', 'A 1000 W heater running for one hour uses 1 kWh, one unit on the meter.', function (r, L) {
    if (L < 3) {
      var a = r.pick([['TV', 100], ['fan', 60], ['fridge', 150], ['laptop', 65], ['air conditioner', 1200], ['freezer', 200], ['LED bulb', 9]]), h = r.pick([2, 4, 5, 6, 8, 10, 12, 24]);
      var day = a[1] * h / 1000, val = L === 1 ? day : day * 30;
      return plainNum(val, 'kWh', [val * 1000, a[1] * h, val / 30 * (L === 2 ? 1 : 30), val * 7 / 30 * (L === 2 ? 1 : 30)], { q: 'A ' + a[1] + ' W ' + a[0] + ' runs ' + h + ' hours a day. How much energy does it use ' + (L === 1 ? 'each day' : 'in a 30-day month') + '?', steps: ['Per day = ' + a[1] + ' W ' + X + ' ' + h + ' h / 1000 = ' + fmt(day) + ' kWh'].concat(L === 2 ? ['Per month = ' + fmt(day) + ' ' + X + ' 30 = ' + fmt(val) + ' kWh'] : []) });
    }
    var list = r.shuffle([['fridge', 150, 24], ['TV', 100, 5], ['fans', 120, 10], ['lights', 60, 6], ['laptop', 65, 8], ['water pump', 750, 1]]).slice(0, 3);
    var tot = list.reduce(function (s, x) { return s + x[1] * x[2] / 1000; }, 0);
    return plainNum(tot, 'kWh', [tot * 1000, list.reduce(function (s, x) { return s + x[1]; }, 0) / 1000, tot * 30, tot / 3], { q: 'A home runs ' + list.map(function (x) { return x[0] + ' (' + x[1] + ' W, ' + x[2] + ' h)'; }).join(', ') + ' each day. What is the total daily energy?', steps: list.map(function (x) { return x[0] + ': ' + x[1] + ' ' + X + ' ' + x[2] + ' / 1000 = ' + fmt(x[1] * x[2] / 1000) + ' kWh'; }).concat(['Total = ' + fmt(tot) + ' kWh']) });
  });
  T('bill', 'energy', 'Electricity bill', 'cost = kWh ' + X + ' rate', 'Swapping old bulbs for LEDs is the cheapest saving in most homes.', function (r, L) {
    var rate = r.pick([0.22, 0.25, 0.3, 0.35]);
    if (L === 1) { var k = r.pick([50, 80, 120, 150, 200, 268, 320]), c = k * rate; return plainNum(c, 'USD', [k / rate, c * 10, k * rate / 30, c / 2], { q: 'Your home used ' + k + ' kWh this month at $' + rate + ' per kWh. What is the bill?', steps: ['cost = ' + k + ' ' + X + ' ' + rate, 'cost = $' + fmt(c)] }); }
    if (L === 2) { var a = r.pick([['freezer', 200, 24], ['air conditioner', 1200, 8], ['water heater', 3000, 2], ['TV', 100, 6], ['iron', 1100, 1]]), kWh = a[1] * a[2] * 30 / 1000, c2 = kWh * rate; return plainNum(c2, 'USD', [c2 / 30, c2 * 1000, a[1] * a[2] * rate, c2 * 12], { q: 'A ' + a[1] + ' W ' + a[0] + ' runs ' + a[2] + ' h a day for 30 days at $' + rate + ' per kWh. What does it cost for the month?', steps: ['kWh = ' + a[1] + ' ' + X + ' ' + a[2] + ' ' + X + ' 30 / 1000 = ' + fmt(kWh) + ' kWh', 'cost = ' + fmt(kWh) + ' ' + X + ' ' + rate + ' = $' + fmt(c2)] }); }
    var n = r.int(4, 12), h = r.pick([4, 5, 6, 8]), save = n * (60 - 9) * h * 30 / 1000 * rate;
    return plainNum(save, 'USD', [n * 60 * h * 30 / 1000 * rate, save / 30, n * 9 * h * 30 / 1000 * rate, save * 12], { q: 'You replace ' + n + ' old 60 W bulbs with 9 W LEDs. They burn ' + h + ' h a day. At $' + rate + ' per kWh, how much do you save in a 30-day month?', steps: ['Saved power = ' + n + ' ' + X + ' (60 - 9) = ' + n * 51 + ' W', 'Saved energy = ' + n * 51 + ' ' + X + ' ' + h + ' ' + X + ' 30 / 1000 = ' + fmt(n * 51 * h * 30 / 1000) + ' kWh', 'Savings = ' + fmt(n * 51 * h * 30 / 1000) + ' ' + X + ' ' + rate + ' = $' + fmt(save)] });
  });
  T('battery_hours', 'energy', 'Battery backup time', 'hours = V ' + X + ' Ah ' + X + ' DoD ' + X + ' efficiency / load W', 'Lithium (LiFePO4) can use about 90 percent of its capacity; lead-acid only about 50 percent.', function (r, L) {
    if (L === 1) { var Wh = r.pick([500, 1000, 1200, 2400, 5000]), W = r.pick([50, 100, 200, 250, 400]), h = Wh / W; return plainNum(h, 'h', [W / Wh, Wh * W / 1000, h / 2, h * 0.9], { q: 'Ignoring losses, how long can a ' + Wh + ' Wh battery run a ' + W + ' W load?', steps: ['hours = Wh / W', 'hours = ' + Wh + ' / ' + W, 'hours = ' + fmt(h)] }); }
    var V = r.pick([12, 24, 48]), Ah = r.pick([100, 150, 200]), lfp = r.chance(0.5), dod = lfp ? 0.9 : 0.5, W2 = r.pick([150, 300, 450, 600, 800]), eff = L === 3 ? 0.9 : 1;
    var hh = V * Ah * dod * eff / W2;
    return plainNum(hh, 'h', [V * Ah / W2, hh / dod, hh * dod, Ah / W2], { q: 'A ' + V + ' V, ' + Ah + ' Ah ' + (lfp ? 'lithium (90 percent usable)' : 'lead-acid (50 percent usable)') + ' battery runs a ' + W2 + ' W load' + (L === 3 ? ' through a 90 percent efficient inverter' : '') + '. How many hours of backup?', steps: ['Stored = ' + V + ' ' + X + ' ' + Ah + ' = ' + V * Ah + ' Wh', 'Usable = ' + V * Ah + ' ' + X + ' ' + dod + (L === 3 ? ' ' + X + ' 0.9' : '') + ' = ' + fmt(V * Ah * dod * eff) + ' Wh', 'hours = ' + fmt(V * Ah * dod * eff) + ' / ' + W2 + ' = ' + fmt(hh) + ' h'] });
  });
  T('solar_panels', 'energy', 'Solar array and battery sizing', 'Panel Wh/day = W ' + X + ' sun hours ' + X + ' 0.77;  panels = ceil(daily Wh / panel Wh)', 'Real panels deliver about 77 percent of their label after heat, dust, wiring and charging losses.', function (r, L) {
    var Pw = r.pick([300, 400, 450, 550]), psh = r.pick([3.5, 4.2, 4.8, 5.5]), per = Pw * psh * 0.77;
    if (L === 1) return plainNum(per, 'Wh', [Pw * psh, Pw * 24, per / 0.77 * 0.5, Pw * 0.77], { q: 'About how much energy does one ' + Pw + ' W panel deliver per day with ' + psh + ' peak sun hours (77 percent derate)?', steps: ['Wh = ' + Pw + ' ' + X + ' ' + psh + ' ' + X + ' 0.77', 'Wh = ' + fmt(per)] });
    if (L === 2) { var need = r.pick([1500, 2400, 3200, 4500, 6000, 8000]), n = Math.ceil(need / per); return plainNum(n, 'panels', [n - 1, Math.ceil(need / (Pw * psh)), n + 2, Math.ceil(need / Pw)], { integer: true, q: 'A home needs ' + need + ' Wh a day. How many ' + Pw + ' W panels does it need at ' + psh + ' peak sun hours (77 percent derate)?', steps: ['One panel = ' + Pw + ' ' + X + ' ' + psh + ' ' + X + ' 0.77 = ' + fmt(per) + ' Wh', 'Panels = ' + need + ' / ' + fmt(per) + ' = ' + fmt(need / per), 'Round up: ' + n] }); }
    var dW = r.pick([2000, 3000, 4000, 5000]), days = r.pick([1, 2]), V = r.pick([24, 48]), lfp = r.chance(0.5), dod = lfp ? 0.9 : 0.5, Ah = dW * days / dod / V;
    return plainNum(Ah, 'Ah', [dW * days / V, Ah * dod * dod, dW / V, Ah * 2], { q: 'Size a ' + V + ' V ' + (lfp ? 'lithium (90 percent usable)' : 'lead-acid (50 percent usable)') + ' battery bank to cover ' + dW + ' Wh a day for ' + days + ' day' + (days > 1 ? 's' : '') + ' without sun. What capacity in Ah?', steps: ['Energy = ' + dW + ' ' + X + ' ' + days + ' = ' + dW * days + ' Wh', 'Stored = ' + dW * days + ' / ' + dod + ' = ' + fmt(dW * days / dod) + ' Wh', 'Ah = ' + fmt(dW * days / dod) + ' / ' + V + ' = ' + fmt(Ah) + ' Ah'] });
  });
  T('inverter_size', 'energy', 'Inverter sizing', 'Continuous >= 1.25 ' + X + ' running W;  surge (2 ' + X + ' rating) >= running + extra motor start', 'A fridge or pump compressor can need 3 times its running watts for a second when it starts.', function (r, L) {
    var loads = r.shuffle([['fridge', 150, true], ['TV', 100], ['lights', 80], ['fans', 120], ['laptop', 65], ['water pump', 750, true], ['freezer', 200, true], ['microwave', 1100]]).slice(0, L + 1);
    var run = loads.reduce(function (s, x) { return s + x[1]; }, 0);
    var list = loads.map(function (x) { return x[0] + ' ' + x[1] + ' W'; }).join(', ');
    if (L === 1) { var need = 1.25 * run; return plainNum(need, 'W', [run, run * 2, run * 0.8, run * 1.5], { q: 'Loads running together: ' + list + '. What minimum continuous inverter rating gives 25 percent headroom?', steps: ['Running = ' + run + ' W', 'Minimum = 1.25 ' + X + ' ' + run + ' = ' + fmt(need) + ' W'] }); }
    var motor = loads.filter(function (x) { return x[2]; }).sort(function (a, b) { return b[1] - a[1]; })[0];
    var extra = motor ? motor[1] * 2 : 0, surgeNeed = run + extra, cont = 1.25 * run;
    var pick = INVERTERS.filter(function (w) { return w >= cont && 2 * w >= surgeNeed; })[0];
    var i = INVERTERS.indexOf(pick);
    var w = [INVERTERS[Math.max(0, i - 1)], INVERTERS[i + 1] || pick * 2, INVERTERS.filter(function (x) { return x >= cont; })[0], INVERTERS[i + 2] || pick * 3];
    return plainNum(pick, 'W', w, { integer: true, q: 'Loads: ' + list + '. ' + (motor ? 'The ' + motor[0] + ' needs 3 times its running watts to start. ' : '') + 'Inverter sizes: ' + INVERTERS.slice(0, 7).join(', ') + ' W (surge = 2 ' + X + ' rating). Which is the smallest that works?', steps: ['Continuous need = 1.25 ' + X + ' ' + run + ' = ' + fmt(cont) + ' W', (motor ? 'Surge need = ' + run + ' + 2 ' + X + ' ' + motor[1] + ' = ' + surgeNeed + ' W' : 'No motor loads, so the surge need is just the running load: ' + run + ' W'), pick + ' W inverter: continuous ' + pick + ' W, surge ' + 2 * pick + ' W'] });
  });

  /* ------------------------------ API ----------------------------------- */
  var BY_ID = {};
  TOPICS.forEach(function (t, i) { t.n = i + 1; BY_ID[t.id] = t; });
  function topicById(id) { return BY_ID[id] || null; }
  function topicsInUnit(u) { return TOPICS.filter(function (t) { return t.unit === u; }); }
  function unitById(id) { for (var i = 0; i < UNITS.length; i++) if (UNITS[i].id === id) return UNITS[i]; return null; }

  function make(topicId, level, seed) {
    var t = BY_ID[topicId]; if (!t) return null;
    var L = Math.max(1, Math.min(3, level | 0)), key = topicId + ':' + L + ':' + seed;
    var r = rng(hash(key));
    var ex = t.gen(r, L);
    ex.key = key; ex.topic = topicId; ex.level = L; ex.seed = seed;
    ex.formula = t.formula; ex.tip = t.tip; ex.unitId = t.unit; ex.topicName = t.name;
    if (ex.kind === 'num') {
      if (ex.integer) ex.answer = Math.round(ex.answer);
      ex.display = fmt(ex.answer, Math.abs(ex.answer) >= 1000 ? 4 : 3) + (ex.unit ? ' ' + ex.unit : '');
      ex.unit = ex.unit || '';
      if (ex.unit === ': 1') ex.display = fmt(ex.answer) + ' : 1';
      if (ex.unit === 'USD') ex.display = '$' + ex.answer.toFixed(2);
    } else ex.display = ex.options[ex.correct];
    return ex;
  }
  function parseKey(key) { var p = String(key).split(':'); return make(p[0], +p[1], +p[2]); }

  function check(ex, input) {
    if (ex.kind === 'mcq') return Number(input) === ex.correct;
    var v = parseNum(input); if (v == null) return null;
    if (ex.integer) return Math.abs(v - ex.answer) < 1e-9;
    var a = Math.abs(ex.answer), tol = Math.max(a * (ex.tol || 0.02), ex.abs || 0);
    if (ex.unit === 'USD') tol = Math.max(tol, 0.011);
    return Math.abs(v - ex.answer) <= tol + 1e-12;
  }

  // Multiple-choice view of any exercise (numeric ones get distractors)
  function choices(ex) {
    if (ex.kind === 'mcq') return { options: ex.options, correct: ex.correct, optColors: ex.optColors };
    var r = rng(hash(ex.key + ':opts')), a = ex.answer;
    function label(v) {
      if (ex.unit === 'USD') return '$' + v.toFixed(2);
      if (ex.unit === ': 1') return fmt(v) + ' : 1';
      return fmt(v, Math.abs(v) >= 1000 ? 4 : 3) + (ex.unit ? ' ' + ex.unit : '');
    }
    var vals = [a], labels = [label(a)];
    function ok(v) {
      if (!isFinite(v) || v <= 0 && a > 0) return false;
      if (a > 0 && (v / a > 25 || a / v > 25)) return false;
      if (ex.integer) v = Math.round(v);
      var l = label(v);
      if (labels.indexOf(l) >= 0) return false;
      for (var i = 0; i < vals.length; i++) if (Math.abs(v - vals[i]) <= Math.max(Math.abs(vals[i]) * 0.06, ex.integer ? 0.5 : 0)) return false;
      vals.push(v); labels.push(l); return true;
    }
    (ex.wrong || []).forEach(function (w) { if (vals.length < 4) ok(ex.integer ? Math.round(w) : w); });
    var f = ex.integer ? [a + 1, a - 1, a + 2, a * 2, a - 2, Math.round(a * 1.5), a + 5, a + 10] : [a * 2, a / 2, a * 10, a / 10, a * 1.5, a * 0.75, a * 1.25, a * 3];
    for (var i = 0; vals.length < 4 && i < f.length; i++) ok(f[i]);
    var k = 3; while (vals.length < 4) ok(a + (k++) * (a || 1));
    var idx = r.shuffle([0, 1, 2, 3]);
    return { options: idx.map(function (i2) { return labels[i2]; }), correct: idx.indexOf(0), values: idx.map(function (i2) { return vals[i2]; }) };
  }

  // Exercise book: 4 numbered exercises per topic per level
  var BOOK_PER = 4;
  function bookList(topicId) {
    var out = [];
    for (var L = 1; L <= 3; L++) for (var s = 1; s <= BOOK_PER; s++) out.push(topicId + ':' + L + ':' + s);
    return out;
  }
  function bookTotal() { return TOPICS.length * 3 * BOOK_PER; }

  // Daily workout: 10 exercises, different topics, mixed levels, same for everyone on a date
  function daily(dateStr) {
    var r = rng(hash('daily:' + dateStr)), ts = r.shuffle(TOPICS).slice(0, 10), lv = [1, 1, 1, 2, 2, 2, 2, 3, 3, 3];
    return ts.map(function (t, i) { return t.id + ':' + lv[i] + ':' + (1000 + r.int(0, 99999)); });
  }
  function randomKey(topicId, level, rnd) {
    var R2 = rnd || Math.random, t = topicId || TOPICS[Math.floor(R2() * TOPICS.length)].id;
    var L = level || (1 + Math.floor(R2() * 2));
    return t + ':' + L + ':' + (100000 + Math.floor(R2() * 900000));
  }

  // XP and levels
  var RANKS = [[0, 'Apprentice'], [100, 'Helper'], [250, 'Wire puller'], [500, 'Installer'], [900, 'Wireman'], [1400, 'Journeyman'], [2100, 'Lead hand'], [3000, 'Foreman'], [4200, 'Master electrician'], [5600, 'Engineer'], [7500, 'Chief engineer'], [10000, 'Legend']];
  function rank(xp) {
    xp = xp || 0; var i = 0; while (i + 1 < RANKS.length && xp >= RANKS[i + 1][0]) i++;
    var next = RANKS[i + 1];
    return { level: i + 1, title: RANKS[i][1], xp: xp, floor: RANKS[i][0], next: next ? next[0] : null, nextTitle: next ? next[1] : null, pct: next ? (xp - RANKS[i][0]) / (next[0] - RANKS[i][0]) : 1 };
  }
  function xpFor(level, hinted) { return Math.round(10 * level * (hinted ? 0.5 : 1)); }
  function mastery(hist) { if (!hist || !hist.length) return 0; var last = hist.slice(-10); return last.reduce(function (a, b) { return a + b; }, 0) / 10; }

  var BADGES = [
    { id: 'first', name: 'First rep', icon: 'play', desc: 'Answer your first exercise correctly.', test: function (s) { return s.correct >= 1; } },
    { id: 'c50', name: 'Warmed up', icon: 'flame', desc: '50 correct answers.', test: function (s) { return s.correct >= 50; } },
    { id: 'c250', name: 'Workhorse', icon: 'zap', desc: '250 correct answers.', test: function (s) { return s.correct >= 250; } },
    { id: 'c1000', name: 'Iron electrician', icon: 'trophy', desc: '1000 correct answers.', test: function (s) { return s.correct >= 1000; } },
    { id: 'daily1', name: 'Daily habit', icon: 'clock', desc: 'Finish a daily workout.', test: function (s) { return s.dailyDone >= 1; } },
    { id: 'daily7', name: 'Week of work', icon: 'flag', desc: 'Finish 7 daily workouts.', test: function (s) { return s.dailyDone >= 7; } },
    { id: 'perfect', name: 'Perfect day', icon: 'starFill', desc: 'Score 10 out of 10 in a daily workout.', test: function (s) { return s.perfectDaily >= 1; } },
    { id: 'streak3', name: 'On a roll', icon: 'flame', desc: 'Study 3 days in a row.', test: function (s) { return s.streak >= 3; } },
    { id: 'streak7', name: 'Unstoppable', icon: 'rocket', desc: 'Study 7 days in a row.', test: function (s) { return s.streak >= 7; } },
    { id: 'speed10', name: 'Quick hands', icon: 'gauge', desc: 'Score 10 in a 60-second speed drill.', test: function (s) { return s.speedBest >= 10; } },
    { id: 'speed20', name: 'Lightning', icon: 'bolt', desc: 'Score 20 in a 60-second speed drill.', test: function (s) { return s.speedBest >= 20; } },
    { id: 'combo10', name: 'Combo 10', icon: 'target', desc: '10 correct answers in a row.', test: function (s) { return s.bestCombo >= 10; } },
    { id: 'master1', name: 'Specialist', icon: 'medal', desc: 'Master a skill (9 of the last 10 right).', test: function (s) { return s.mastered >= 1; } },
    { id: 'master10', name: 'All-rounder', icon: 'award', desc: 'Master 10 skills.', test: function (s) { return s.mastered >= 10; } },
    { id: 'unit', name: 'Unit champion', icon: 'shield', desc: 'Master every skill in one unit.', test: function (s) { return s.unitsMastered >= 1; } },
    { id: 'book100', name: 'Bookworm', icon: 'book', desc: 'Solve 100 exercise-book problems.', test: function (s) { return s.book >= 100; } },
    { id: 'bookAll', name: 'Cover to cover', icon: 'certificate', desc: 'Solve every exercise-book problem.', test: function (s) { return s.book >= bookTotal(); } },
    { id: 'review', name: 'Second chance', icon: 'refresh', desc: 'Fix 10 mistakes in review.', test: function (s) { return s.fixed >= 10; } },
    { id: 'hands', name: 'Hands-on pro', icon: 'cable', desc: 'Complete 25 wiring or practice jobs.', test: function (s) { return (s.workshop || 0) + (s.practice || 0) >= 25; } },
    { id: 'designer', name: 'Energy designer', icon: 'sun', desc: 'Pass 10 energy design challenges.', test: function (s) { return (s.energy || 0) >= 10; } }
  ];
  function badges(stats) { return BADGES.map(function (b) { return { id: b.id, name: b.name, icon: b.icon, desc: b.desc, got: !!b.test(stats) }; }); }

  var api = {
    UNITS: UNITS, TOPICS: TOPICS, BOOK_PER: BOOK_PER, RANKS: RANKS, BADGES: BADGES, COLORS: COLORS,
    topicById: topicById, topicsInUnit: topicsInUnit, unitById: unitById,
    make: make, parseKey: parseKey, check: check, choices: choices, parseNum: parseNum,
    bookList: bookList, bookTotal: bookTotal, daily: daily, randomKey: randomKey,
    rank: rank, xpFor: xpFor, mastery: mastery, badges: badges,
    fmt: fmt, eng: eng, bandsFor: bandsFor, resistorSVG: resistorSVG, e12Up: e12Up, rng: rng, hash: hash
  };
  root.ElecGym = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
