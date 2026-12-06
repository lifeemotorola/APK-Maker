/* ============================================================================
 * ElecSim — Hands-on Wiring Workshop.
 *
 * Wire a real house circuit, one conductor at a time: run cable from the
 * breaker LOAD screw and the neutral / ground bars of a service panel into a
 * junction box, splice with wire nuts, land conductors on the brass / silver /
 * green screws of switches, lamp holders and outlets, then lock out / restore
 * the MAIN breaker and test the job live.
 *
 * Every terminal maps to a node of the Modified Nodal Analysis solver in
 * engine.js, so bulbs light, outlets energise and breakers trip from real
 * 120 V / 60 Hz phasor currents. A built-in inspector checks function plus
 * code-style workmanship (colour code, switched hot, polarity, grounding,
 * splices, lockout). No emoji or glyph symbols: inline SVG and images only.
 * ==========================================================================*/
(function (root, factory) {
  var eng = (root && root.ElecEngine) || null;
  if (!eng && typeof require === 'function') { try { eng = require('./engine.js'); } catch (e) { eng = null; } }
  var api = factory(eng);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ElecWorkshop = api;
})(this, function (Engine) {
  'use strict';

  var W = 360, H = 548;
  var VOLTS = 120, FREQ = 60, LAMP_OHMS = 144; // 100 W @ 120 V
  var FAN_OHMS = 240; // 60 W ceiling fan motor @ 120 V (resistive model)
  var NEON_STRIKE = 80; // receptacle tester neon lamps strike above ~80 V

  var IMG = {
    panel: '/img/parts/panel.jpg', jbox: '/img/parts/jbox.jpg', wirenut: '/img/parts/wirenut.jpg',
    breaker: '/img/parts/breaker.jpg', breakerOff: '/img/parts/breaker_off.jpg',
    switch: '/img/parts/switch.jpg', switch2: '/img/parts/switch2.jpg', lamp: '/img/parts/lamp.jpg', lampOn: '/img/parts/lamp_on.jpg',
    outlet: '/img/parts/outlet.jpg', multimeter: '/img/parts/multimeter.jpg',
    gfci: '/img/parts/gfci.jpg', dimmer: '/img/parts/dimmer.jpg', fan: '/img/parts/fan.jpg'
  };

  var COLORS = {
    black: { label: 'Black', role: 'Hot (line)', stroke: '#1d1f24', edge: '#000000', hi: '#5b6070' },
    red: { label: 'Red', role: 'Switched hot / traveler', stroke: '#d62828', edge: '#7d0f0f', hi: '#ff8a8a' },
    white: { label: 'White', role: 'Neutral', stroke: '#f4f4f2', edge: '#8d96a8', hi: '#ffffff' },
    green: { label: 'Green', role: 'Equipment ground', stroke: '#2e9e44', edge: '#145a22', hi: '#8fe3a0' }
  };
  var COLOR_ORDER = ['black', 'red', 'white', 'green'];

  /* ------------------------------ fixed hardware ------------------------ */
  // Terminal: id suffix, x, y, kind (brass|silver|green|dark|nut|bar|gbar), cap, label + offset, name.
  var PANEL = { x: 6, y: 118, w: 120, h: 298 };
  var PANEL_TERMS = [
    { t: 'load', x: 104, y: 236, kind: 'brass', cap: 1, label: 'LOAD', lx: 0, ly: -11, name: 'Breaker LOAD screw' },
    { t: 'nb1', x: 26, y: 283, kind: 'bar', cap: 1, name: 'Neutral bar' },
    { t: 'nb2', x: 50, y: 283, kind: 'bar', cap: 1, name: 'Neutral bar' },
    { t: 'nb3', x: 74, y: 283, kind: 'bar', cap: 1, name: 'Neutral bar' },
    { t: 'nb4', x: 98, y: 283, kind: 'bar', cap: 1, name: 'Neutral bar' },
    { t: 'gb1', x: 26, y: 343, kind: 'gbar', cap: 1, name: 'Ground bar' },
    { t: 'gb2', x: 50, y: 343, kind: 'gbar', cap: 1, name: 'Ground bar' },
    { t: 'gb3', x: 74, y: 343, kind: 'gbar', cap: 1, name: 'Ground bar' },
    { t: 'gb4', x: 98, y: 343, kind: 'gbar', cap: 1, name: 'Ground bar' }
  ];
  var JB = { cx: 238, cy: 302, r: 72 };
  var NUT_COLORS = { A: '#f2c318', B: '#e03a2f', C: '#f2c318', D: '#e8742a', E: '#f2c318', F: '#e03a2f' };
  // Splice enclosures. Terminal coordinates are relative to the box centre.
  var BIG_BOX_TERMS = [
    { t: 'A', x: -38, y: -30, kind: 'nut', cap: 4, name: 'Wire nut A' },
    { t: 'B', x: 0, y: -30, kind: 'nut', cap: 4, name: 'Wire nut B' },
    { t: 'C', x: 38, y: -30, kind: 'nut', cap: 4, name: 'Wire nut C' },
    { t: 'D', x: -38, y: 12, kind: 'nut', cap: 4, name: 'Wire nut D' },
    { t: 'E', x: 0, y: 12, kind: 'nut', cap: 4, name: 'Wire nut E' },
    { t: 'F', x: 38, y: 12, kind: 'nut', cap: 4, name: 'Wire nut F' },
    { t: 'G', x: -22, y: 50, kind: 'gnut', cap: 6, name: 'Ground nut' },
    { t: 'box', x: 24, y: 50, kind: 'green', cap: 1, label: 'BOX', lx: 0, ly: 15, name: 'Box ground screw' }
  ];
  var SMALL_BOX_TERMS = [
    { t: 'A', x: -31, y: -10, kind: 'nut', cap: 4, name: 'nut A' },
    { t: 'B', x: 0, y: -10, kind: 'nut', cap: 4, name: 'nut B' },
    { t: 'C', x: 31, y: -10, kind: 'nut', cap: 4, name: 'nut C' },
    { t: 'G', x: -14, y: 22, kind: 'gnut', cap: 6, name: 'ground nut' },
    { t: 'box', x: 16, y: 22, kind: 'green', cap: 1, label: 'BOX', lx: 14, ly: 4, name: 'box ground screw' }
  ];
  var BOX_TYPES = {
    oct: { title: 'Junction box', label: 'JUNCTION BOX', r: 72, terms: BIG_BOX_TERMS },
    sq: { title: '4-inch square box', label: '4-INCH SQUARE BOX', r: 70, terms: BIG_BOX_TERMS },
    octs: { title: 'Ceiling box', label: 'CEILING BOX', r: 48, terms: SMALL_BOX_TERMS },
    gang: { title: 'Switch box', label: 'SWITCH BOX', r: 46, terms: SMALL_BOX_TERMS }
  };
  var DEFAULT_BOXES = [{ id: 'jb', type: 'oct', cx: JB.cx, cy: JB.cy }];
  function boxesOf(mission) { return mission.boxes || DEFAULT_BOXES; }
  var JB_TERMS = BIG_BOX_TERMS; // legacy alias

  // Devices (terminal coordinates relative to device origin).
  var DEVICE_DEFS = {
    switch: {
      title: 'Single-pole switch', img: IMG.switch, w: 84, h: 100,
      terms: [
        { t: 's1', x: 72, y: 16, kind: 'brass', cap: 1, label: '1', lx: 11, ly: 3, name: 'screw 1 (brass)' },
        { t: 's2', x: 72, y: 44, kind: 'brass', cap: 1, label: '2', lx: 11, ly: 3, name: 'screw 2 (brass)' },
        { t: 'g', x: 28, y: 70, kind: 'green', cap: 1, label: 'G', lx: -12, ly: 3, name: 'ground screw' }
      ]
    },
    switch3: {
      title: '3-way switch', img: IMG.switch, w: 84, h: 100,
      terms: [
        { t: 'com', x: 72, y: 10, kind: 'dark', cap: 1, label: 'COM', lx: 0, ly: -10, name: 'COMMON (dark screw)' },
        { t: 't1', x: 72, y: 32, kind: 'brass', cap: 1, label: 'T1', lx: 13, ly: 3, name: 'traveler T1 (brass)' },
        { t: 't2', x: 72, y: 54, kind: 'brass', cap: 1, label: 'T2', lx: 13, ly: 3, name: 'traveler T2 (brass)' },
        { t: 'g', x: 28, y: 70, kind: 'green', cap: 1, label: 'G', lx: -12, ly: 3, name: 'ground screw' }
      ]
    },
    switch2: {
      title: '2-gang switch', img: IMG.switch2, w: 84, h: 100,
      terms: [
        { t: 'com', x: 72, y: 10, kind: 'dark', cap: 1, label: 'L', lx: 0, ly: -10, name: 'L / COM line-in (dark screw)' },
        { t: 'l1', x: 72, y: 32, kind: 'brass', cap: 1, label: 'L1', lx: 13, ly: 3, name: 'L1 output, gang 1 (brass)' },
        { t: 'l2', x: 72, y: 54, kind: 'brass', cap: 1, label: 'L2', lx: 13, ly: 3, name: 'L2 output, gang 2 (brass)' },
        { t: 'g', x: 28, y: 70, kind: 'green', cap: 1, label: 'G', lx: -12, ly: 3, name: 'ground screw' }
      ]
    },
    lamp: {
      title: 'Ceiling lamp holder', img: IMG.lamp, imgOn: IMG.lampOn, w: 64, h: 104,
      terms: [
        { t: 'L', x: 16, y: 80, kind: 'brass', cap: 1, label: 'L', lx: 0, ly: 15, name: 'L terminal (brass, centre contact)' },
        { t: 'N', x: 48, y: 80, kind: 'silver', cap: 1, label: 'N', lx: 0, ly: 15, name: 'N terminal (silver, screw shell)' }
      ]
    },
    dimmer: {
      title: 'Dimmer switch', img: IMG.dimmer, w: 84, h: 100,
      terms: [
        { t: 's1', x: 72, y: 16, kind: 'brass', cap: 1, label: '1', lx: 11, ly: 3, name: 'line screw (brass)' },
        { t: 's2', x: 72, y: 44, kind: 'brass', cap: 1, label: '2', lx: 11, ly: 3, name: 'load screw (brass)' },
        { t: 'g', x: 28, y: 70, kind: 'green', cap: 1, label: 'G', lx: -12, ly: 3, name: 'ground screw' }
      ]
    },
    switch4: {
      title: '4-way switch', img: IMG.switch, w: 84, h: 100,
      terms: [
        { t: 'i1', x: 72, y: 6, kind: 'dark', cap: 1, label: 'I1', lx: 13, ly: 3, name: 'traveler IN 1 (dark)' },
        { t: 'i2', x: 72, y: 24, kind: 'dark', cap: 1, label: 'I2', lx: 13, ly: 3, name: 'traveler IN 2 (dark)' },
        { t: 'o1', x: 72, y: 42, kind: 'brass', cap: 1, label: 'O1', lx: 13, ly: 3, name: 'traveler OUT 1 (brass)' },
        { t: 'o2', x: 72, y: 60, kind: 'brass', cap: 1, label: 'O2', lx: 13, ly: 3, name: 'traveler OUT 2 (brass)' },
        { t: 'g', x: 22, y: 70, kind: 'green', cap: 1, label: 'G', lx: -12, ly: 3, name: 'ground screw' }
      ]
    },
    fan: {
      title: 'Ceiling fan', img: IMG.fan, w: 64, h: 104,
      terms: [
        { t: 'L', x: 16, y: 80, kind: 'brass', cap: 1, label: 'L', lx: 0, ly: 15, name: 'motor L lead (black)' },
        { t: 'N', x: 48, y: 80, kind: 'silver', cap: 1, label: 'N', lx: 0, ly: 15, name: 'motor N lead (white)' }
      ]
    },
    gfci: {
      title: 'GFCI receptacle', img: IMG.gfci, w: 92, h: 100,
      terms: [
        { t: 'ln', x: -4, y: 16, kind: 'silver', cap: 1, label: 'N', lx: -11, ly: 3, name: 'LINE neutral (silver)' },
        { t: 'on', x: -4, y: 42, kind: 'silver', cap: 1, label: 'N', lx: -11, ly: 3, name: 'LOAD neutral (silver)' },
        { t: 'lh', x: 76, y: 16, kind: 'brass', cap: 1, label: 'H', lx: 11, ly: 3, name: 'LINE hot (brass)' },
        { t: 'oh', x: 76, y: 42, kind: 'brass', cap: 1, label: 'H', lx: 11, ly: 3, name: 'LOAD hot (brass)' },
        { t: 'g', x: 36, y: 70, kind: 'green', cap: 1, label: 'G', lx: 12, ly: 3, name: 'ground screw' }
      ]
    },
    outlet: {
      title: 'Duplex outlet', img: IMG.outlet, w: 92, h: 100,
      terms: [
        { t: 'n1', x: -4, y: 16, kind: 'silver', cap: 1, label: 'N', lx: -11, ly: 3, name: 'neutral screw (silver)' },
        { t: 'n2', x: -4, y: 42, kind: 'silver', cap: 1, label: 'N', lx: -11, ly: 3, name: 'neutral screw 2 (silver)' },
        { t: 'h1', x: 76, y: 16, kind: 'brass', cap: 1, label: 'H', lx: 11, ly: 3, name: 'hot screw (brass)' },
        { t: 'h2', x: 76, y: 42, kind: 'brass', cap: 1, label: 'H', lx: 11, ly: 3, name: 'hot screw 2 (brass)' },
        { t: 'g', x: 36, y: 70, kind: 'green', cap: 1, label: 'G', lx: 12, ly: 3, name: 'ground screw' }
      ]
    }
  };

  // Contact pairs a switching device can close (used for hot tracing and short checks).
  function contactPairs(dv) {
    var i = dv.id + '.';
    switch (dv.type) {
      case 'switch': case 'dimmer': return [[i + 's1', i + 's2']];
      case 'switch3': return [[i + 'com', i + 't1'], [i + 'com', i + 't2']];
      case 'switch2': return [[i + 'com', i + 'l1'], [i + 'com', i + 'l2']];
      case 'switch4': return [[i + 'i1', i + 'o1'], [i + 'i2', i + 'o2'], [i + 'i1', i + 'o2'], [i + 'i2', i + 'o1']];
      case 'gfci': return [[i + 'lh', i + 'oh']];
    }
    return [];
  }
  // Appliance library (appliances.js) - optional; lets learners plug real loads into outlets.
  function applLib() { return (typeof window !== 'undefined' && window.ElecAppliances) || null; }
  function applById(id) { var A = applLib(); return A && id ? A.byId(id) : null; }
  function isSwitchType(t) { return t === 'switch' || t === 'switch3' || t === 'switch2' || t === 'switch4' || t === 'dimmer'; }
  function isLoadType(t) { return t === 'lamp' || t === 'fan'; }
  function isRecepType(t) { return t === 'outlet' || t === 'gfci'; }
  // face = the receptacle contacts a plug touches. On a GFCI they sit behind the relay
  // (LINE - relay - face - relay - LOAD), so a tripped or LOAD-fed GFCI has a dead face.
  function recepTerms(dv, face) {
    if (dv.type === 'gfci') return face ? { h: dv.id + ':fh', n: dv.id + ':fn', g: dv.id + '.g' } : { h: dv.id + '.lh', n: dv.id + '.ln', g: dv.id + '.g' };
    return { h: dv.id + '.h1', n: dv.id + '.n1', g: dv.id + '.g' };
  }

  /* -------------------------------- missions ---------------------------- */
  var MISSIONS = [
    {
      id: 'w0', n: 1, title: 'Always-on light (lamp holder)', level: 'Beginner', breaker: 15,
      brief: 'Your first connection: feed a ceiling lamp holder straight from the breaker through the junction box. Hot to the brass L screw, neutral to the silver N screw, and bond the metal box to ground.',
      devices: [
        { id: 'lamp1', type: 'lamp', x: 236, y: 8, label: 'Ceiling light' }
      ],
      solution: [
        ['panel.load', 'jb.A', 'black'], ['jb.A', 'lamp1.L', 'black'],
        ['panel.nb1', 'jb.B', 'white'], ['jb.B', 'lamp1.N', 'white'],
        ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green']
      ],
      checks: [
        { label: 'Lamp lights at full 100 W as soon as the breaker is ON', set: {}, expect: { lamp1: true } }
      ]
    },
    {
      id: 'w1', n: 1, title: 'Switched ceiling light', level: 'Beginner', breaker: 15,
      brief: 'Feed a 100 W ceiling light from a 15 A breaker. Run cable from the panel to the junction box, splice it to a wall switch and the lamp holder, and bond every metal part to ground.',
      devices: [
        { id: 'lamp1', type: 'lamp', x: 236, y: 8, label: 'Ceiling light' },
        { id: 'sw1', type: 'switch', x: 22, y: 432, label: 'Wall switch' }
      ],
      solution: [
        ['panel.load', 'jb.A', 'black'], ['jb.A', 'sw1.s1', 'black'], ['sw1.s2', 'jb.B', 'red'], ['jb.B', 'lamp1.L', 'black'],
        ['panel.nb1', 'jb.C', 'white'], ['jb.C', 'lamp1.N', 'white'],
        ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green'], ['jb.G', 'sw1.g', 'green']
      ],
      checks: [
        { label: 'Switch ON lights the ceiling lamp', set: { sw1: true }, expect: { lamp1: true } },
        { label: 'Switch OFF turns the ceiling lamp off', set: { sw1: false }, expect: { lamp1: false } }
      ]
    },
    {
      id: 'w2', n: 2, title: 'Wall outlet circuit', level: 'Beginner', breaker: 20,
      brief: 'Install a 20 A duplex receptacle. Hot lands on the brass screw, neutral on the silver screw, ground on the green screw. Prove it with the plug-in receptacle tester.',
      devices: [
        { id: 'out1', type: 'outlet', x: 252, y: 432, label: 'Duplex outlet' }
      ],
      solution: [
        ['panel.load', 'jb.A', 'black'], ['jb.A', 'out1.h1', 'black'],
        ['panel.nb1', 'jb.B', 'white'], ['jb.B', 'out1.n1', 'white'],
        ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green'], ['jb.G', 'out1.g', 'green']
      ],
      checks: [
        { label: 'Receptacle tester reads CORRECT', set: {}, expect: { out1: 'correct' } }
      ]
    },
    {
      id: 'w3', n: 3, title: 'Light + outlet on one circuit', level: 'Intermediate', breaker: 20,
      brief: 'One 20 A circuit feeds a switched ceiling light and an always-hot outlet. Splice the line hot to both the switch and the outlet, and share the neutral and ground in the box.',
      devices: [
        { id: 'lamp1', type: 'lamp', x: 236, y: 8, label: 'Ceiling light' },
        { id: 'sw1', type: 'switch', x: 22, y: 432, label: 'Wall switch' },
        { id: 'out1', type: 'outlet', x: 252, y: 432, label: 'Duplex outlet' }
      ],
      solution: [
        ['panel.load', 'jb.A', 'black'], ['jb.A', 'sw1.s1', 'black'], ['jb.A', 'out1.h1', 'black'],
        ['sw1.s2', 'jb.B', 'red'], ['jb.B', 'lamp1.L', 'black'],
        ['panel.nb1', 'jb.C', 'white'], ['jb.C', 'lamp1.N', 'white'], ['jb.C', 'out1.n1', 'white'],
        ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green'], ['jb.G', 'sw1.g', 'green'], ['jb.G', 'out1.g', 'green']
      ],
      checks: [
        { label: 'Switch ON lights the ceiling lamp', set: { sw1: true }, expect: { lamp1: true, out1: 'correct' } },
        { label: 'Switch OFF: lamp off, outlet stays live', set: { sw1: false }, expect: { lamp1: false, out1: 'correct' } }
      ]
    },
    {
      id: 'w4', n: 4, title: 'Two lights, one switch', level: 'Intermediate', breaker: 15,
      brief: 'A single switch controls two ceiling lamps wired in parallel. Each lamp gets the full 120 V: splice both L terminals to the switched leg and both N terminals to neutral.',
      devices: [
        { id: 'lamp1', type: 'lamp', x: 196, y: 8, label: 'Lamp 1' },
        { id: 'lamp2', type: 'lamp', x: 284, y: 8, label: 'Lamp 2' },
        { id: 'sw1', type: 'switch', x: 22, y: 432, label: 'Wall switch' }
      ],
      solution: [
        ['panel.load', 'jb.A', 'black'], ['jb.A', 'sw1.s1', 'black'], ['sw1.s2', 'jb.B', 'red'],
        ['jb.B', 'lamp1.L', 'black'], ['jb.B', 'lamp2.L', 'black'],
        ['panel.nb1', 'jb.C', 'white'], ['jb.C', 'lamp1.N', 'white'], ['jb.C', 'lamp2.N', 'white'],
        ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green'], ['jb.G', 'sw1.g', 'green']
      ],
      checks: [
        { label: 'Switch ON lights both lamps at full brightness', set: { sw1: true }, expect: { lamp1: true, lamp2: true } },
        { label: 'Switch OFF turns both lamps off', set: { sw1: false }, expect: { lamp1: false, lamp2: false } }
      ]
    },
    {
      id: 'w7', n: 7, title: 'Two receptacles with pigtails', level: 'Intermediate', breaker: 20,
      brief: 'Feed two duplex receptacles from one junction box. Instead of looping through the outlets, pigtail: splice the hot, neutral and ground in the box and run a short lead to each outlet, so one loose outlet never kills the other.',
      devices: [
        { id: 'out2', type: 'outlet', x: 130, y: 432, label: 'Outlet 1' },
        { id: 'out1', type: 'outlet', x: 252, y: 432, label: 'Outlet 2' }
      ],
      solution: [
        ['panel.load', 'jb.A', 'black'], ['jb.A', 'out2.h1', 'black'], ['jb.A', 'out1.h1', 'black'],
        ['panel.nb1', 'jb.B', 'white'], ['jb.B', 'out2.n1', 'white'], ['jb.B', 'out1.n1', 'white'],
        ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green'], ['jb.G', 'out2.g', 'green'], ['jb.G', 'out1.g', 'green']
      ],
      checks: [
        { label: 'Both receptacle testers read CORRECT', set: {}, expect: { out1: 'correct', out2: 'correct' } }
      ]
    },
    {
      id: 'w8', n: 8, title: '2-gang switch, two lights', level: 'Intermediate', breaker: 15,
      brief: 'A 2-gang switch has two rockers in one plate. The line hot lands once on the common L screw and an internal bridge feeds both gangs. L1 switches lamp 1, L2 switches lamp 2, and both lamps share the neutral.',
      devices: [
        { id: 'lamp1', type: 'lamp', x: 196, y: 8, label: 'Lamp 1' },
        { id: 'lamp2', type: 'lamp', x: 284, y: 8, label: 'Lamp 2' },
        { id: 'sw1', type: 'switch2', x: 22, y: 432, label: '2-gang switch' }
      ],
      solution: [
        ['panel.load', 'jb.A', 'black'], ['jb.A', 'sw1.com', 'black'],
        ['sw1.l1', 'jb.B', 'red'], ['jb.B', 'lamp1.L', 'black'],
        ['sw1.l2', 'jb.C', 'red'], ['jb.C', 'lamp2.L', 'black'],
        ['panel.nb1', 'jb.D', 'white'], ['jb.D', 'lamp1.N', 'white'], ['jb.D', 'lamp2.N', 'white'],
        ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green'], ['jb.G', 'sw1.g', 'green']
      ],
      checks: [
        { label: 'Gang 1 ON, gang 2 ON: both lamps lit', set: { sw1: true, 'sw1:b': true }, expect: { lamp1: true, lamp2: true } },
        { label: 'Gang 1 ON, gang 2 OFF: only lamp 1 lit', set: { sw1: true, 'sw1:b': false }, expect: { lamp1: true, lamp2: false } },
        { label: 'Gang 1 OFF, gang 2 ON: only lamp 2 lit', set: { sw1: false, 'sw1:b': true }, expect: { lamp1: false, lamp2: true } },
        { label: 'Both gangs OFF: both lamps dark', set: { sw1: false, 'sw1:b': false }, expect: { lamp1: false, lamp2: false } }
      ]
    },
    {
      id: 'w5', n: 5, title: 'Stairway 3-way switching', level: 'Pro', breaker: 15,
      brief: 'Control one light from the top and bottom of a stairway. Line hot goes to COMMON of switch 1, two travelers link T1-T1 and T2-T2 through the box, and COMMON of switch 2 feeds the lamp.',
      devices: [
        { id: 'lamp1', type: 'lamp', x: 236, y: 8, label: 'Stair light' },
        { id: 'sw1', type: 'switch3', x: 22, y: 432, label: 'Bottom 3-way' },
        { id: 'sw2', type: 'switch3', x: 148, y: 432, label: 'Top 3-way' }
      ],
      solution: [
        ['panel.load', 'jb.A', 'black'], ['jb.A', 'sw1.com', 'black'],
        ['sw1.t1', 'jb.B', 'red'], ['jb.B', 'sw2.t1', 'red'],
        ['sw1.t2', 'jb.C', 'black'], ['jb.C', 'sw2.t2', 'black'],
        ['sw2.com', 'jb.D', 'black'], ['jb.D', 'lamp1.L', 'black'],
        ['panel.nb1', 'jb.E', 'white'], ['jb.E', 'lamp1.N', 'white'],
        ['panel.gb1', 'jb.G', 'green'], ['jb.G', 'jb.box', 'green'], ['jb.G', 'sw1.g', 'green'], ['jb.G', 'sw2.g', 'green']
      ],
      checks: [
        { label: 'Both switches UP: light ON', set: { sw1: true, sw2: true }, expect: { lamp1: true } },
        { label: 'Bottom DOWN, top UP: light OFF', set: { sw1: false, sw2: true }, expect: { lamp1: false } },
        { label: 'Bottom UP, top DOWN: light OFF', set: { sw1: true, sw2: false }, expect: { lamp1: false } },
        { label: 'Both switches DOWN: light ON', set: { sw1: false, sw2: false }, expect: { lamp1: true } }
      ]
    },
    {
      id: 'w6', n: 6, title: 'Free wiring bench', level: 'Open', breaker: 20, free: true,
      brief: 'No job sheet: a panel, a junction box, a switch, two lamps and an outlet. Wire anything you like. The live inspector still checks for shorts, colour code, switched hot, polarity and grounding.',
      devices: [
        { id: 'lamp1', type: 'lamp', x: 196, y: 8, label: 'Lamp 1' },
        { id: 'lamp2', type: 'lamp', x: 284, y: 8, label: 'Lamp 2' },
        { id: 'sw1', type: 'switch', x: 22, y: 432, label: 'Wall switch' },
        { id: 'out1', type: 'outlet', x: 252, y: 432, label: 'Duplex outlet' }
      ],
      solution: [],
      checks: []
    }
  ];

  var ORDER = ['w0', 'w1', 'w2', 'w7', 'w8', 'w4', 'w3', 'w5', 'w6'];
  MISSIONS.sort(function (x, y) { return ORDER.indexOf(x.id) - ORDER.indexOf(y.id); });
  MISSIONS.forEach(function (m, i) { m.n = i + 1; });

  /* ------------------------------ helpers ------------------------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  var EXTRA = [], EXTRA_MAP = {};
  function addMissions(list) {
    (list || []).forEach(function (m) { if (!EXTRA_MAP[m.id]) EXTRA.push(m); EXTRA_MAP[m.id] = m; });
    return EXTRA;
  }
  function missionById(id) {
    if (EXTRA_MAP[id]) return EXTRA_MAP[id];
    for (var i = 0; i < MISSIONS.length; i++) if (MISSIONS[i].id === id) return MISSIONS[i];
    return MISSIONS[0];
  }
  function cAbs(z) { return z ? Math.sqrt(z.re * z.re + z.im * z.im) : 0; }
  function cDiffAbs(a, b) {
    a = a || { re: 0, im: 0 }; b = b || { re: 0, im: 0 };
    var dr = a.re - b.re, di = a.im - b.im;
    return Math.sqrt(dr * dr + di * di);
  }
  function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

  // Build the terminal table for a mission: id -> {id, x, y, kind, cap, zone, name, ...}
  var TERMS_CACHE = {};
  function termsFor(m) { return TERMS_CACHE[m.id] || (TERMS_CACHE[m.id] = buildTerminals(m)); }
  function buildTerminals(mission) {
    var T = {}, order = [];
    function add(id, def, ox, oy, zone, devName, devId) {
      var term = {
        id: id, t: def.t, x: def.x + ox, y: def.y + oy, kind: def.kind, cap: def.cap,
        label: def.label || '', lx: def.lx || 0, ly: def.ly || 0, zone: zone, dev: devId,
        name: devName ? devName + ' ' + def.name : def.name
      };
      T[id] = term; order.push(id);
    }
    PANEL_TERMS.forEach(function (d) { add('panel.' + d.t, d, 0, 0, 'panel', '', 'panel'); });
    var bxs = boxesOf(mission);
    bxs.forEach(function (b) {
      var bt = BOX_TYPES[b.type];
      var pre = bxs.length > 1 ? bt.title + ' ' : (bt.terms === SMALL_BOX_TERMS ? bt.title + ' ' : '');
      bt.terms.forEach(function (d) { add(b.id + '.' + d.t, d, b.cx, b.cy, 'jbox', pre ? pre.replace(/ $/, '') : '', b.id); });
    });
    mission.devices.forEach(function (dv) {
      var def = DEVICE_DEFS[dv.type];
      def.terms.forEach(function (d) { add(dv.id + '.' + d.t, d, dv.x, dv.y, 'dev', dv.label, dv.id); });
    });
    return { map: T, order: order };
  }

  /* ---------------------------- union-find nets ------------------------- */
  function makeUF() {
    var parent = {};
    function find(a) {
      if (!(a in parent)) parent[a] = a;
      while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
      return a;
    }
    function union(a, b) { var ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; }
    return { find: find, union: union };
  }
  // Fixed metal links that exist without any field wiring.
  function fixedLinks(mission) {
    var links = [];
    ['nb1', 'nb2', 'nb3', 'nb4'].forEach(function (t) { links.push(['panel.' + t, 'NBAR']); });
    ['gb1', 'gb2', 'gb3', 'gb4'].forEach(function (t) { links.push(['panel.' + t, 'GBAR']); });
    mission.devices.forEach(function (dv) {
      if (dv.type === 'outlet') {
        links.push([dv.id + '.h1', dv.id + '.h2']); // brass break-off tab
        links.push([dv.id + '.n1', dv.id + '.n2']); // silver break-off tab
      }
    });
    return links;
  }

  /* --------------------------- MNA netlist build ------------------------ */
  // state: { wires:[{a,b,color}], power:bool, tripped:bool, sw:{id:bool}, tester:{id:bool} }
  function buildParts(mission, terms, state, opt) {
    opt = opt || {};
    var idx = {}, n = 0;
    function X(name) { if (!(name in idx)) idx[name] = ++n; return idx[name]; }
    function seg(id, type, a, b, extra) {
      var p = { id: id, type: type, ax: X(a), ay: 0, bx: X(b), by: 0 };
      if (extra) for (var k in extra) p[k] = extra[k];
      return p;
    }
    var parts = [];
    var nref = X('NBAR');
    parts.push({ id: 'gnd', type: 'ground', x: nref, y: 0 });
    parts.push(seg('src', 'acsrc', 'SRC0', 'NBAR', { value: VOLTS }));
    parts.push(seg('zs', 'resistor', 'SRC0', 'SRC', { value: 0.08 })); // utility + service-drop impedance
    parts.push(seg('main', 'switch', 'SRC', 'BUS', { state: state.power ? 'closed' : 'open' }));
    parts.push(seg('brk', 'breaker', 'BUS', 'panel.load', { value: mission.breaker, state: (opt.ignoreTrip ? false : state.tripped) ? 'open' : 'closed' }));
    parts.push(seg('mbj', 'wire', 'GBAR', 'NBAR')); // main bonding jumper
    fixedLinks(mission).forEach(function (l, i) { parts.push(seg('fx' + i, 'wire', l[0], l[1])); });
    mission.devices.forEach(function (dv) {
      var on = !!(state.sw && state.sw[dv.id]);
      if (dv.type === 'switch') parts.push(seg(dv.id, 'switch', dv.id + '.s1', dv.id + '.s2', { state: on ? 'closed' : 'open' }));
      else if (dv.type === 'switch3') {
        parts.push(seg(dv.id + ':1', 'switch', dv.id + '.com', dv.id + '.t1', { state: on ? 'closed' : 'open' }));
        parts.push(seg(dv.id + ':2', 'switch', dv.id + '.com', dv.id + '.t2', { state: on ? 'open' : 'closed' }));
      } else if (dv.type === 'switch2') {
        var onB = !!(state.sw && state.sw[dv.id + ':b']);
        parts.push(seg(dv.id + ':1', 'switch', dv.id + '.com', dv.id + '.l1', { state: on ? 'closed' : 'open' }));
        parts.push(seg(dv.id + ':2', 'switch', dv.id + '.com', dv.id + '.l2', { state: onB ? 'closed' : 'open' }));
      } else if (dv.type === 'switch4') {
        // ON = straight (I1-O1, I2-O2); OFF = crossed (I1-O2, I2-O1)
        parts.push(seg(dv.id + ':a', 'switch', dv.id + '.i1', dv.id + '.o1', { state: on ? 'closed' : 'open' }));
        parts.push(seg(dv.id + ':b', 'switch', dv.id + '.i2', dv.id + '.o2', { state: on ? 'closed' : 'open' }));
        parts.push(seg(dv.id + ':c', 'switch', dv.id + '.i1', dv.id + '.o2', { state: on ? 'open' : 'closed' }));
        parts.push(seg(dv.id + ':d', 'switch', dv.id + '.i2', dv.id + '.o1', { state: on ? 'open' : 'closed' }));
      } else if (dv.type === 'dimmer') {
        var lvl = dimLevel(state, dv.id);
        if (!on) parts.push(seg(dv.id, 'switch', dv.id + '.s1', dv.id + '.s2', { state: 'open' }));
        else if (lvl >= 0.999) parts.push(seg(dv.id, 'switch', dv.id + '.s1', dv.id + '.s2', { state: 'closed' }));
        else parts.push(seg(dv.id, 'resistor', dv.id + '.s1', dv.id + '.s2', { value: LAMP_OHMS * (1 / Math.sqrt(lvl) - 1) }));
      } else if (dv.type === 'lamp') parts.push(seg(dv.id, 'lamp', dv.id + '.L', dv.id + '.N', { value: LAMP_OHMS }));
      else if (dv.type === 'fan') parts.push(seg(dv.id, 'lamp', dv.id + '.L', dv.id + '.N', { value: FAN_OHMS }));
      else if (dv.type === 'gfci') {
        var closed = !!(opt.gfci && opt.gfci[dv.id]);
        var cs = { state: closed ? 'closed' : 'open' };
        parts.push(seg(dv.id + ':rh1', 'switch', dv.id + '.lh', dv.id + ':fh', cs));
        parts.push(seg(dv.id + ':rh2', 'switch', dv.id + ':fh', dv.id + '.oh', cs));
        parts.push(seg(dv.id + ':rn1', 'switch', dv.id + '.ln', dv.id + ':fn', cs));
        parts.push(seg(dv.id + ':rn2', 'switch', dv.id + ':fn', dv.id + '.on', cs));
        parts.push(seg(dv.id + ':lkh', 'resistor', dv.id + ':fh', 'NBAR', { value: 1e7 }));
        parts.push(seg(dv.id + ':lkn', 'resistor', dv.id + ':fn', 'NBAR', { value: 1e7 }));
      }
      var pa = isRecepType(dv.type) && state.plug ? applById(state.plug[dv.id]) : null;
      if (pa && pa.volts === VOLTS) {
        var pz = applLib().impedance(pa), rf = recepTerms(dv, true);
        if (pz.X > 1e-6) {
          parts.push(seg(dv.id + ':ap', 'resistor', rf.h, dv.id + ':apm', { value: pz.R }));
          parts.push(seg(dv.id + ':apx', 'inductor', dv.id + ':apm', rf.n, { value: pz.L }));
        } else parts.push(seg(dv.id + ':ap', 'resistor', rf.h, rf.n, { value: pz.R }));
      }
      if (isRecepType(dv.type) && state.tester && state.tester[dv.id]) {
        var rt = recepTerms(dv, true);
        parts.push(seg(dv.id + ':hn', 'resistor', rt.h, rt.n, { value: 20000 }));
        parts.push(seg(dv.id + ':hg', 'resistor', rt.h, rt.g, { value: 20000 }));
        parts.push(seg(dv.id + ':ng', 'resistor', rt.n, rt.g, { value: 20000 }));
      }
    });
    state.wires.forEach(function (w, i) { parts.push(seg('w' + i, 'wire', w.a, w.b)); });
    // 10 Mohm leakage on every terminal so open (floating) conductors read ~0 V.
    terms.order.forEach(function (tid, i) { parts.push(seg('lk' + i, 'resistor', tid, 'NBAR', { value: 1e7 })); });
    return { parts: parts, idx: idx };
  }

  function dimLevel(state, id) {
    var v = state.sw ? state.sw[id + ':dim'] : null;
    return (typeof v === 'number' && v > 0) ? Math.min(1, Math.max(0.1, v)) : 1;
  }
  function solveOnce(mission, terms, state, opt) {
    var built = buildParts(mission, terms, state, opt);
    var res = Engine.solveAC(built.parts, FREQ);
    var nodeOfX = {};
    (res.nodes || []).forEach(function (nd, i) { nodeOfX[nd.x] = i; });
    function V(name) {
      var x = built.idx[name];
      if (x == null || !(x in nodeOfX)) return { re: 0, im: 0 };
      return res.voltages[nodeOfX[x]] || { re: 0, im: 0 };
    }
    return { res: res, V: V };
  }
  function simulate(mission, terms, state, opt) {
    opt = opt || {};
    // GFCI: the relay only closes (resets) when its LINE terminals see voltage, like a real
    // miswire-protected GFCI. Pass 1 solves with every relay open to read the LINE side.
    var gf = mission.devices.filter(function (d) { return d.type === 'gfci'; });
    var gfInfo = {};
    var o2 = Object.assign({}, opt, { gfci: {} });
    var pass = solveOnce(mission, terms, state, o2);
    if (gf.length) {
      gf.forEach(function (d) {
        var vl = cDiffAbs(pass.V(d.id + '.lh'), pass.V(d.id + '.ln'));
        var powered = vl > NEON_STRIKE && !(pass.res.tripped && pass.res.tripped.brk);
        var trip = !!(state.sw && state.sw[d.id + ':trip']);
        gfInfo[d.id] = { linePowered: powered, tripped: trip, closed: powered && !trip };
        o2.gfci[d.id] = powered && !trip;
      });
      pass = solveOnce(mission, terms, state, o2);
    }
    var res = pass.res, V = pass.V;
    var tripped = !!(res.tripped && res.tripped.brk);
    var out = { res: res, V: V, tripped: tripped, faultAmps: tripped ? res.tripped.brk : 0, lamps: {}, testers: {}, gfci: gfInfo, plugs: {}, wireAmps: [], totalAmps: 0 };
    mission.devices.forEach(function (dv) {
      if (isLoadType(dv.type)) {
        var ohms = dv.type === 'fan' ? FAN_OHMS : LAMP_OHMS, rated = VOLTS * VOLTS / ohms;
        var I = cAbs(res.currents[dv.id]);
        var P = I * I * ohms;
        out.lamps[dv.id] = { watts: P, amps: I, volts: I * ohms, on: P > rated / 2, level: Math.max(0, Math.min(1, P / rated)), rated: rated };
      } else if (isRecepType(dv.type)) {
        var rt = recepTerms(dv, true);
        var vh = V(rt.h), vn = V(rt.n), vg = V(rt.g);
        out.testers[dv.id] = testerPattern(cDiffAbs(vh, vn), cDiffAbs(vh, vg), cDiffAbs(vn, vg));
        var ap = state.plug ? applById(state.plug[dv.id]) : null;
        if (ap) {
          var Ia = cAbs(res.currents[dv.id + ':ap']), za = applLib().impedance(ap);
          out.plugs[dv.id] = { appl: ap, amps: Ia, watts: Ia * Ia * za.R, running: Ia * Ia * za.R > ap.watts * 0.5 };
        }
      }
    });
    state.wires.forEach(function (w, i) { out.wireAmps[i] = cAbs(res.currents['w' + i]); });
    out.totalAmps = cAbs(res.currents.brk);
    return out;
  }

  // Classic 3-lamp plug-in receptacle tester (neon lamps H-N, H-G, N-G).
  function testerPattern(vhn, vhg, vng) {
    var a = vhn > NEON_STRIKE, b = vhg > NEON_STRIKE, c = vng > NEON_STRIKE;
    var code = 'fault', text = 'Unknown fault';
    if (a && b && !c) { code = 'correct'; text = 'Correct wiring'; }
    else if (a && !b && !c) { code = 'open-ground'; text = 'Open ground'; }
    else if (!a && b && !c) { code = 'open-neutral'; text = 'Open neutral'; }
    else if (!a && !b && !c) { code = 'open-hot'; text = 'Open hot (no power)'; }
    else if (a && !b && c) { code = 'hot-neutral-rev'; text = 'Hot / neutral reversed'; }
    else if (!a && b && c) { code = 'hot-ground-rev'; text = 'Hot / ground reversed'; }
    return { code: code, text: text, lights: [a, b, c], vhn: vhn, vhg: vhg, vng: vng };
  }

  /* ------------------------------ inspection ---------------------------- */
  function analyzeNets(mission, terms, wires) {
    var uf = makeUF();
    terms.order.forEach(function (t) { uf.find(t); });
    uf.find('NBAR'); uf.find('GBAR');
    fixedLinks(mission).forEach(function (l) { uf.union(l[0], l[1]); });
    mission.devices.forEach(function (dv) { if (dv.type === 'gfci') uf.union(dv.id + '.ln', dv.id + '.on'); });
    wires.forEach(function (w) { uf.union(w.a, w.b); });
    var nNeutral = uf.find('NBAR'), nGround = uf.find('GBAR'), nLine = uf.find('panel.load');
    // Propagate "hot" through switches (any position) from the line net.
    var hot = {}; hot[nLine] = true;
    var links = [];
    mission.devices.forEach(function (dv) { contactPairs(dv).forEach(function (p) { links.push(p); }); });
    for (var pass = 0; pass < 10; pass++) {
      links.forEach(function (l) {
        var a = uf.find(l[0]), b = uf.find(l[1]);
        if (hot[a] && b !== nNeutral && b !== nGround) hot[b] = true;
        if (hot[b] && a !== nNeutral && a !== nGround) hot[a] = true;
      });
    }
    function role(tid) {
      var r = uf.find(tid);
      if (r === nLine && (r === nNeutral || r === nGround)) return 'short';
      if (r === nNeutral) return 'neutral';
      if (r === nGround) return 'ground';
      if (r === nLine) return 'line';
      if (hot[r]) return 'switched';
      return 'open';
    }
    return { uf: uf, role: role, nNeutral: nNeutral, nGround: nGround, nLine: nLine };
  }

  function wireCounts(wires) {
    var c = {};
    wires.forEach(function (w) { c[w.a] = (c[w.a] || 0) + 1; c[w.b] = (c[w.b] || 0) + 1; });
    return c;
  }

  function inspect(mission, terms, state) {
    var nets = analyzeNets(mission, terms, state.wires);
    var codes = [];
    function add(ok, title, detail) { codes.push({ ok: !!ok, title: title, detail: detail || '' }); }

    // 1. Dead shorts
    var shortMsg = '';
    if (nets.role('panel.load') === 'short') shortMsg = 'The breaker LOAD conductor is tied straight to neutral or ground.';
    mission.devices.forEach(function (dv) {
      var pairs = contactPairs(dv);
      pairs.forEach(function (p) {
        var r1 = nets.role(p[0]), r2 = nets.role(p[1]);
        var hotSide = (r1 === 'line' || r1 === 'switched') || (r2 === 'line' || r2 === 'switched');
        if (hotSide && (r1 === 'neutral' || r2 === 'neutral' || r1 === 'ground' || r2 === 'ground')) shortMsg = dv.label + ' connects hot straight to neutral/ground: closing it is a dead short.';
      });
    });
    add(!shortMsg, 'No dead short (hot never touches neutral or ground)', shortMsg);

    // 2. Colour code
    var badColor = [];
    state.wires.forEach(function (w, i) {
      var r = nets.role(w.a);
      var ok = true;
      if (r === 'neutral') ok = (w.color === 'white');
      else if (r === 'ground') ok = (w.color === 'green');
      else if (r === 'line' || r === 'switched') ok = (w.color === 'black' || w.color === 'red');
      if (!ok) badColor.push(COLORS[w.color].label + ' wire ' + terms.map[w.a].name + ' to ' + terms.map[w.b].name + ' is on a ' + r + ' conductor');
    });
    add(!badColor.length, 'Colour code: black/red = hot, white = neutral, green = ground', badColor.slice(0, 3).join('. ') + (badColor.length > 3 ? '. (+' + (badColor.length - 3) + ' more)' : ''));

    // 3. Lamp: switched hot on L (centre contact), neutral on N (shell)
    var lampIssues = [];
    mission.devices.forEach(function (dv) {
      if (!isLoadType(dv.type)) return;
      var rl = nets.role(dv.id + '.L'), rn = nets.role(dv.id + '.N');
      if (rl === 'open' && rn === 'open') return;
      if (rn !== 'neutral' && (rl === 'neutral')) lampIssues.push(dv.label + ': polarity reversed, the screw shell (N) is live while the centre contact goes to neutral');
      else if (rn !== 'neutral' && (rn === 'switched' || rn === 'line') && rl !== 'neutral') lampIssues.push(dv.label + ': the N terminal is not on the neutral bar');
      else if (rn !== 'neutral') lampIssues.push(dv.label + ': N terminal has no neutral return');
    });
    var switchedNeutral = [];
    mission.devices.forEach(function (dv) {
      if (!isSwitchType(dv.type)) return;
      var ts = [];
      contactPairs(dv).forEach(function (p) { p.forEach(function (t) { if (ts.indexOf(t) < 0) ts.push(t); }); });
      var onNeutral = ts.some(function (t) { return nets.role(t) === 'neutral'; });
      var onHot = ts.some(function (t) { var r = nets.role(t); return r === 'line' || r === 'switched'; });
      if (onNeutral && !onHot) switchedNeutral.push(dv.label + ' is breaking the neutral, so the lamp socket stays live when OFF');
    });
    add(!switchedNeutral.length, 'Switch breaks the HOT leg, never the neutral', switchedNeutral.join('. '));
    add(!lampIssues.length, 'Lamp polarity: hot to L (centre contact), neutral to N (shell)', lampIssues.join('. '));

    // 4. Outlet polarity
    var outIssues = [];
    mission.devices.forEach(function (dv) {
      if (!isRecepType(dv.type)) return;
      var rt = recepTerms(dv);
      var rh = nets.role(rt.h), rn = nets.role(rt.n), rg = nets.role(rt.g);
      if (dv.type === 'gfci') {
        var rlh = nets.uf.find(rt.h) === nets.nLine, roh = nets.uf.find(dv.id + '.oh') === nets.nLine;
        if (roh && !rlh) { outIssues.push(dv.label + ': the supply is on the LOAD terminals. Feed lands on LINE; LOAD only feeds protected outlets downstream'); return; }
      }
      if (rh === 'open' && rn === 'open' && rg === 'open') return;
      if (rh !== 'line' && rh !== 'switched') outIssues.push(dv.label + ': brass (H) screw is not on the hot conductor');
      if (rn !== 'neutral') outIssues.push(dv.label + ': silver (N) screw is not on neutral');
    });
    add(!outIssues.length, 'Receptacle polarity: hot to brass, neutral to silver' + (mission.devices.some(function (d) { return d.type === 'gfci'; }) ? ', GFCI fed on LINE' : ''), outIssues.join('. '));

    // 5. Grounding
    var ungrounded = [];
    var gTerms = boxesOf(mission).map(function (b) { return b.id + '.box'; });
    mission.devices.forEach(function (dv) { if (!isLoadType(dv.type)) gTerms.push(dv.id + '.g'); });
    gTerms.forEach(function (t) { if (nets.role(t) !== 'ground') ungrounded.push(terms.map[t].name); });
    add(!ungrounded.length, 'Every metal box and device yoke bonded to the ground bar', ungrounded.length ? 'Not grounded: ' + ungrounded.join(', ') : '');

    // 6. Splices
    var counts = wireCounts(state.wires);
    var loose = [];
    terms.order.forEach(function (tid) {
      var d = terms.map[tid];
      if (d.kind !== 'nut' && d.kind !== 'gnut') return;
      if (counts[tid] === 1) loose.push(d.name);
    });
    add(!loose.length, 'Every wire nut joins at least two conductors (no loose ends)', loose.length ? 'Single conductor capped under: ' + loose.join(', ') : '');

    // 7. Lockout / tagout
    add(!state.strikes, 'Worked de-energised (MAIN locked off while wiring)', state.strikes ? 'You touched live conductors ' + state.strikes + ' time' + (state.strikes > 1 ? 's' : '') + '.' : '');

    // Functional tests (fresh breaker, MAIN on)
    var func = [];
    var trippedAny = false;
    var checks = mission.checks && mission.checks.length ? mission.checks : [{ label: 'Circuit energises with every switch ON without tripping', set: allOn(mission), expect: {} }];
    checks.forEach(function (ck) {
      var st = { wires: state.wires, power: true, tripped: false, sw: Object.assign({}, state.sw, ck.set), tester: {}, plug: Object.assign({}, ck.plug || {}) };
      mission.devices.forEach(function (dv) { if (isRecepType(dv.type)) st.tester[dv.id] = true; });
      var sim = simulate(mission, terms, st, { ignoreTrip: true });
      var ok = !sim.tripped;
      var why = sim.tripped ? 'Breaker tripped at ' + sim.faultAmps.toFixed(0) + ' A' : '';
      Object.keys(ck.expect).forEach(function (dev) {
        var want = ck.expect[dev];
        if (typeof want === 'boolean') {
          var lp = sim.lamps[dev];
          var got = !!(lp && lp.on);
          if (got !== want) { ok = false; why = why || (devLabel(mission, dev) + (want ? ' stayed dark' : ' stayed lit')); }
        } else if (want === 'run' || want === 'stop') {
          // Appliance plugged into this receptacle (ck.plug) must run at full power / stay off.
          var pg = sim.plugs[dev], running = !!(pg && pg.running);
          if (running !== (want === 'run')) { ok = false; why = why || ((pg && pg.appl ? pg.appl.name : 'The appliance') + (want === 'run' ? ' did not run (' + (pg ? pg.amps.toFixed(1) : '0.0') + ' A)' : ' kept running')); }
        } else if (want === 'dim') {
          var ld = sim.lamps[dev];
          if (!ld || !(ld.level > 0.08 && ld.level < 0.7)) { ok = false; why = why || (devLabel(mission, dev) + (ld && ld.level >= 0.7 ? ' did not dim' : ' stayed dark')); }
        } else {
          var tp = sim.testers[dev];
          if (!tp || tp.code !== want) { ok = false; why = why || ('Tester shows: ' + (tp ? tp.text : 'no reading')); }
        }
      });
      if (sim.tripped) trippedAny = true;
      func.push({ ok: ok, title: ck.label, detail: why });
    });
    var funcPass = func.every(function (f) { return f.ok; });
    var codeFails = codes.filter(function (c) { return !c.ok; }).length;
    var pass = funcPass && codes[0].ok && !trippedAny && state.wires.length > 0;
    // Troubleshooting jobs are only signed off when every code item is clean (lockout aside).
    var strictFails = codes.slice(0, -1).filter(function (c) { return !c.ok; }).length;
    if (mission.strict && strictFails) pass = false;
    var stars = !pass ? 0 : codeFails === 0 ? 3 : codeFails <= 2 ? 2 : 1;
    return { pass: pass, stars: stars, functional: func, codes: codes, codeFails: codeFails, strict: !!mission.strict };
  }
  function allOn(mission) {
    var s = {};
    mission.devices.forEach(function (dv) {
      if (isSwitchType(dv.type)) s[dv.id] = true;
      if (dv.type === 'switch2') s[dv.id + ':b'] = true;
    });
    return s;
  }
  function devLabel(mission, id) {
    for (var i = 0; i < mission.devices.length; i++) if (mission.devices[i].id === id) return mission.devices[i].label;
    return id;
  }

  function wrongWire(mission, wires) {
    var want = {};
    mission.solution.forEach(function (s) { want[pairKey(s[0], s[1])] = s[2]; });
    for (var i = 0; i < wires.length; i++) {
      var c = want[pairKey(wires[i].a, wires[i].b)];
      if (!c || c !== wires[i].color) return i;
    }
    return -1;
  }
  function nextHint(mission, wires) {
    var have = {};
    wires.forEach(function (w) { have[pairKey(w.a, w.b)] = w; });
    for (var i = 0; i < mission.solution.length; i++) {
      var s = mission.solution[i];
      if (!have[pairKey(s[0], s[1])]) return { a: s[0], b: s[1], color: s[2], index: i };
    }
    return null;
  }

  /* ------------------------------ auto fill ----------------------------- */
  // Auto colour: pick the conductor colour a real electrician would use for a terminal, from the
  // circuit role it already has (neutral / ground / line / switched hot) or, if it is not wired yet,
  // from the kind of screw (silver = neutral, green = ground, brass = hot). null = no opinion.
  var ROLE_COLOR = { neutral: 'white', ground: 'green', line: 'black', switched: 'red' };
  var KIND_COLOR = { silver: 'white', bar: 'white', green: 'green', gbar: 'green', gnut: 'green', brass: 'black' };
  function autoColorFor(mission, terms, wires, termId) {
    var t = terms.map[termId]; if (!t) return null;
    var r = analyzeNets(mission, terms, wires || []).role(termId);
    if (ROLE_COLOR[r]) return ROLE_COLOR[r];
    return KIND_COLOR[t.kind] || null;
  }
  // Both ends known: a circuit role on either end beats the screw colour.
  function autoColorForPair(mission, terms, wires, a, b) {
    var nets = analyzeNets(mission, terms, wires || []);
    var ra = ROLE_COLOR[nets.role(a)], rb = ROLE_COLOR[nets.role(b)];
    if (ra || rb) return ra || rb;
    var ta = terms.map[a], tb = terms.map[b];
    return (ta && KIND_COLOR[ta.kind]) || (tb && KIND_COLOR[tb.kind]) || null;
  }
  // Auto-filled conductors still on the board, and the star cap they impose (2, or 1 if most of the job).
  function assistInfo(mission, wires, assist) {
    var set = {}; (assist || []).forEach(function (k) { set[k] = 1; });
    var n = (wires || []).filter(function (w) { return set[pairKey(w.a, w.b)]; }).length;
    var total = Math.max(1, mission.solution.length);
    return { count: n, cap: n === 0 ? 3 : (n * 2 > total ? 1 : 2) };
  }

  /* ------------------------------ SVG drawing --------------------------- */
  function screwSVG(term, ctx) {
    var x = term.x, y = term.y, k = term.kind, s = '';
    var sel = ctx.pending === term.id, hint = ctx.hint && (ctx.hint.a === term.id || ctx.hint.b === term.id);
    var count = ctx.counts[term.id] || 0;
    if (k === 'nut' || k === 'gnut') {
      var fill = k === 'gnut' ? '#2e9e44' : NUT_COLORS[term.t] || '#f2c318';
      s += '<path d="M' + (x - 11) + ' ' + (y + 9) + ' L' + (x - 7) + ' ' + (y - 11) + ' Q' + x + ' ' + (y - 15) + ' ' + (x + 7) + ' ' + (y - 11) + ' L' + (x + 11) + ' ' + (y + 9) + ' Z" fill="' + fill + '" stroke="rgba(0,0,0,.45)" stroke-width="1.2"/>';
      s += '<path d="M' + (x - 6) + ' ' + (y - 7) + ' L' + (x - 8) + ' ' + (y + 7) + ' M' + x + ' ' + (y - 9) + ' L' + x + ' ' + (y + 8) + ' M' + (x + 6) + ' ' + (y - 7) + ' L' + (x + 8) + ' ' + (y + 7) + '" stroke="rgba(0,0,0,.22)" stroke-width="1.2"/>';
      s += '<text x="' + x + '" y="' + (y + 4) + '" text-anchor="middle" class="ws-nut-t">' + esc(term.t === 'G' ? 'G' : term.t) + '</text>';
      s += '<text x="' + (x + 13) + '" y="' + (y - 9) + '" class="ws-cnt">' + count + '/' + term.cap + '</text>';
    } else {
      var col = { brass: ['#e0b23a', '#7a5a00'], silver: ['#dfe5ec', '#66717f'], green: ['#36b24f', '#145a22'], dark: ['#3a3d45', '#0b0c0f'], bar: ['#dfe5ec', '#66717f'], gbar: ['#9ccf6d', '#3d6a1b'] }[k] || ['#ccc', '#555'];
      var r = (k === 'bar' || k === 'gbar') ? 6 : 7;
      s += '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + col[0] + '" stroke="' + col[1] + '" stroke-width="1.4"/>';
      s += '<path d="M' + (x - r + 2.5) + ' ' + (y - r + 2.5) + ' L' + (x + r - 2.5) + ' ' + (y + r - 2.5) + '" stroke="' + col[1] + '" stroke-width="1.6"/>';
      if (term.label) s += '<text x="' + (x + term.lx) + '" y="' + (y + term.ly) + '" text-anchor="middle" class="ws-tl">' + esc(term.label) + '</text>';
    }
    if (ctx.meter && ctx.live) {
      var v = cAbs(ctx.sim.V(term.id));
      if (v > 1) s += '<text x="' + x + '" y="' + (y - 13) + '" text-anchor="middle" class="ws-volt">' + v.toFixed(0) + 'V</text>';
    }
    if (hint) s += '<circle cx="' + x + '" cy="' + y + '" r="13" class="ws-hint-ring"/>';
    if (sel) s += '<circle cx="' + x + '" cy="' + y + '" r="12" class="ws-sel-ring"/>';
    s += '<circle cx="' + x + '" cy="' + y + '" r="14" class="ws-hit" data-term="' + esc(term.id) + '"/>';
    return s;
  }

  function wireEndpoints(wires, terms) {
    // Spread several conductors landing on one terminal so each stays visible.
    var at = {};
    wires.forEach(function (w, i) { (at[w.a] = at[w.a] || []).push(i); (at[w.b] = at[w.b] || []).push(i); });
    function pos(tid, i) {
      var t = terms.map[tid], list = at[tid];
      var k = list.indexOf(i), n = list.length;
      var off = (k - (n - 1) / 2) * 4.5;
      var isNut = t.kind === 'nut' || t.kind === 'gnut';
      return { x: t.x + off, y: isNut ? t.y + 9 : t.y };
    }
    return wires.map(function (w, i) { return [pos(w.a, i), pos(w.b, i)]; });
  }
  function wirePath(p, q) {
    var dx = q.x - p.x, dy = q.y - p.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var sag = Math.min(70, 14 + dist * 0.22);
    return 'M' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ' C' + (p.x + dx * 0.25).toFixed(1) + ' ' + (p.y + sag).toFixed(1) + ' ' + (p.x + dx * 0.75).toFixed(1) + ' ' + (q.y + sag).toFixed(1) + ' ' + q.x.toFixed(1) + ' ' + q.y.toFixed(1);
  }

  function boxSVG(b) {
    var bt = BOX_TYPES[b.type], cx = b.cx, cy = b.cy, r = bt.r, s = '', i;
    if (b.type === 'oct' || b.type === 'octs') {
      var oct = [];
      for (i = 0; i < 8; i++) {
        var ang = Math.PI / 8 + i * Math.PI / 4;
        oct.push((cx + r * Math.cos(ang)).toFixed(1) + ',' + (cy + r * Math.sin(ang)).toFixed(1));
      }
      s += '<polygon points="' + oct.join(' ') + '" fill="url(#ws-steel)" stroke="#5c6672" stroke-width="2.5"/>';
      s += '<polygon points="' + oct.map(function (p) { var a = p.split(','); return (cx + (a[0] - cx) * 0.86).toFixed(1) + ',' + (cy + (a[1] - cy) * 0.86).toFixed(1); }).join(' ') + '" fill="#b8c1cd" opacity=".55"/>';
    } else if (b.type === 'sq') {
      s += '<rect x="' + (cx - r) + '" y="' + (cy - r) + '" width="' + (2 * r) + '" height="' + (2 * r) + '" rx="10" fill="url(#ws-steel)" stroke="#5c6672" stroke-width="2.5"/>';
      s += '<rect x="' + (cx - r + 9) + '" y="' + (cy - r + 9) + '" width="' + (2 * r - 18) + '" height="' + (2 * r - 18) + '" rx="6" fill="#b8c1cd" opacity=".55"/>';
      [[-r + 14, -r + 14], [r - 14, -r + 14], [-r + 14, r - 14], [r - 14, r - 14]].forEach(function (k) { s += '<circle cx="' + (cx + k[0]) + '" cy="' + (cy + k[1]) + '" r="3.2" fill="#7d8896"/>'; });
    } else {
      // single-gang device / switch box (rectangular, blue PVC style)
      s += '<rect x="' + (cx - 50) + '" y="' + (cy - 34) + '" width="100" height="70" rx="6" fill="#3d7bd9" stroke="#1f4f99" stroke-width="2.5"/>';
      s += '<rect x="' + (cx - 44) + '" y="' + (cy - 28) + '" width="88" height="58" rx="4" fill="#6fa2ee" opacity=".6"/>';
      s += '<circle cx="' + cx + '" cy="' + (cy - 30) + '" r="2.6" fill="#1f4f99"/><circle cx="' + cx + '" cy="' + (cy + 32) + '" r="2.6" fill="#1f4f99"/>';
      return s;
    }
    if (r > 60) [[cx - 50, cy - 22], [cx + 50, cy - 22], [cx - 50, cy + 30], [cx + 50, cy + 30]].forEach(function (kp) {
      s += '<circle cx="' + kp[0] + '" cy="' + kp[1] + '" r="6" fill="none" stroke="#7d8896" stroke-width="1.2"/>';
    });
    return s;
  }

  function boardSVG(mission, terms, st, ctx) {
    var s = '<svg class="ws-board" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<defs>' +
      '<radialGradient id="ws-glow"><stop offset="0" stop-color="#fff3b0" stop-opacity=".95"/><stop offset=".45" stop-color="#ffd166" stop-opacity=".45"/><stop offset="1" stop-color="#ffd166" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="ws-steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d7dde6"/><stop offset="1" stop-color="#9aa5b4"/></linearGradient>' +
      '<linearGradient id="ws-panel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8e98a6"/><stop offset="1" stop-color="#6c7684"/></linearGradient>' +
      '<linearGradient id="ws-copper" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b8642a"/><stop offset=".5" stop-color="#f0a463"/><stop offset="1" stop-color="#b8642a"/></linearGradient>' +
      '</defs>';
    // Wall / ceiling backdrop
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="14" class="ws-wall"/>';
    s += '<rect x="0" y="0" width="' + W + '" height="112" rx="14" class="ws-ceiling"/>';
    s += '<text x="12" y="20" class="ws-zone">CEILING</text><text x="' + (W - 12) + '" y="' + (H - 10) + '" text-anchor="end" class="ws-zone">WALL</text>';

    // ---- Service panel
    var P = PANEL;
    s += '<rect x="' + P.x + '" y="' + P.y + '" width="' + P.w + '" height="' + P.h + '" rx="7" fill="url(#ws-panel)" stroke="#3b4350" stroke-width="2"/>';
    s += '<rect x="' + (P.x + 5) + '" y="' + (P.y + 18) + '" width="' + (P.w - 10) + '" height="' + (P.h - 24) + '" rx="4" fill="#4b5462" opacity=".55"/>';
    s += '<text x="' + (P.x + P.w / 2) + '" y="' + (P.y + 13) + '" text-anchor="middle" class="ws-plabel">SERVICE PANEL 120V</text>';
    // utility feed cable
    s += '<path d="M66 ' + P.y + ' L66 96" stroke="#2a2d33" stroke-width="7" stroke-linecap="round"/><text x="74" y="104" class="ws-zone">utility feed</text>';
    // hot bus bar
    s += '<rect x="63" y="146" width="7" height="90" rx="2" fill="url(#ws-copper)" stroke="#7a3f12" stroke-width=".8"/>';
    // main breaker
    s += '<g class="ws-tap">';
    s += '<rect x="14" y="138" width="46" height="46" rx="5" fill="#fff" stroke="' + (st.power ? '#2fbf55' : '#d23b3b') + '" stroke-width="2.5"/>';
    s += '<image href="' + (st.power ? IMG.breaker : IMG.breakerOff) + '" x="16" y="140" width="42" height="42" preserveAspectRatio="xMidYMid slice"/>';
    s += '<rect x="14" y="138" width="46" height="46" rx="5" fill="transparent" data-ws-act="main"/>';
    s += '</g>';
    s += '<text x="74" y="152" class="ws-plabel" text-anchor="start">MAIN</text>';
    s += '<text x="74" y="164" class="ws-pstate ' + (st.power ? 'on' : 'off') + '">' + (st.power ? 'ON' : 'OFF') + '</text>';
    s += '<text x="74" y="176" class="ws-psub">' + (st.power ? 'LIVE' : 'locked out') + '</text>';
    // branch breaker
    s += '<rect x="14" y="196" width="46" height="46" rx="5" fill="#fff" stroke="' + (st.tripped ? '#ff9f1c' : '#8a95a6') + '" stroke-width="2.5"/>';
    s += '<image href="' + (st.tripped ? IMG.breakerOff : IMG.breaker) + '" x="16" y="198" width="42" height="42" preserveAspectRatio="xMidYMid slice"/>';
    s += '<rect x="14" y="196" width="46" height="46" rx="5" fill="transparent" data-ws-act="reset"/>';
    s += '<text x="74" y="205" class="ws-plabel" text-anchor="start">' + mission.breaker + ' A</text>';
    s += '<text x="74" y="216" class="ws-pstate ' + (st.tripped ? 'trip' : 'on') + '" text-anchor="start" style="font-size:7.4px">' + (st.tripped ? 'TRIPPED' : 'BRANCH') + '</text>';
    // neutral bar
    s += '<rect x="14" y="276" width="96" height="14" rx="3" fill="url(#ws-steel)" stroke="#5c6672"/>';
    // ground bar
    s += '<rect x="14" y="336" width="96" height="14" rx="3" fill="#a7c66d" stroke="#4f6b22"/>';
    // main bonding jumper
    s += '<path d="M16 290 C 8 305, 8 322, 16 336" stroke="#2e9e44" stroke-width="3" fill="none"/><text x="20" y="316" class="ws-psub">bond</text>';
    s += '<text x="66" y="372" text-anchor="middle" class="ws-psub">120 V . 60 Hz . ' + mission.breaker + ' A circuit</text>';
    s += '<text x="66" y="386" text-anchor="middle" class="ws-psub">tap MAIN to lock out</text>';
    s += '<text x="66" y="400" text-anchor="middle" class="ws-psub">tap breaker to reset</text>';

    // ---- Splice enclosures
    boxesOf(mission).forEach(function (b) { s += boxSVG(b); });

    // ---- Devices
    mission.devices.forEach(function (dv) {
      var def = DEVICE_DEFS[dv.type];
      if (dv.type === 'fan') {
        var fp = ctx.sim && ctx.live ? ctx.sim.lamps[dv.id] : null;
        var spin = fp && fp.level > 0.2;
        s += '<rect x="' + (dv.x + 2) + '" y="' + dv.y + '" width="60" height="60" rx="8" fill="#fff" stroke="' + (spin ? '#4cc9f0' : '#c9d2e2') + '" stroke-width="2"/>';
        s += '<image href="' + def.img + '" x="' + (dv.x + 4) + '" y="' + (dv.y + 2) + '" width="56" height="56" preserveAspectRatio="xMidYMid slice"/>';
        var fcx = dv.x + 50, fcy = dv.y + 12;
        s += '<g class="ws-fan' + (spin ? ' spin' : '') + '" data-ws-fan="' + dv.id + '" style="transform-origin:' + fcx + 'px ' + fcy + 'px">' +
          '<circle cx="' + fcx + '" cy="' + fcy + '" r="9" fill="' + (spin ? '#e8f8ff' : '#f1f3f6') + '" stroke="#8d96a8" stroke-width="1"/>' +
          [0, 120, 240].map(function (a) { return '<ellipse cx="' + fcx + '" cy="' + (fcy - 5) + '" rx="2.6" ry="5" fill="#6c7684" transform="rotate(' + a + ' ' + fcx + ' ' + fcy + ')"/>'; }).join('') +
          '<circle cx="' + fcx + '" cy="' + fcy + '" r="1.8" fill="#2a2d33"/></g>';
        s += '<rect x="' + dv.x + '" y="' + (dv.y + 66) + '" width="64" height="26" rx="5" fill="#f1ede4" stroke="#b7ad98"/>';
        s += '<text x="' + (dv.x + 32) + '" y="' + (dv.y + 64) + '" text-anchor="middle" class="ws-dlabel">' + esc(dv.label) + '</text>';
      } else if (dv.type === 'lamp') {
        var lp = ctx.sim && ctx.live ? ctx.sim.lamps[dv.id] : null;
        var lvl = lp ? lp.level : 0;
        if (lvl > 0.05) s += '<circle cx="' + (dv.x + 32) + '" cy="' + (dv.y + 30) + '" r="' + (34 + 14 * lvl) + '" fill="url(#ws-glow)" opacity="' + lvl.toFixed(2) + '"/>';
        s += '<rect x="' + (dv.x + 2) + '" y="' + dv.y + '" width="60" height="60" rx="8" fill="#fff" stroke="' + (lvl > 0.05 ? '#ffd166' : '#c9d2e2') + '" stroke-width="2"/>';
        s += '<image href="' + def.img + '" x="' + (dv.x + 4) + '" y="' + (dv.y + 2) + '" width="56" height="56" preserveAspectRatio="xMidYMid slice"/>';
        s += '<image href="' + def.imgOn + '" class="ws-lit" data-ws-lit="' + dv.id + '" x="' + (dv.x + 4) + '" y="' + (dv.y + 2) + '" width="56" height="56" opacity="' + lvl.toFixed(2) + '" preserveAspectRatio="xMidYMid slice"/>';
        s += '<rect x="' + dv.x + '" y="' + (dv.y + 66) + '" width="64" height="26" rx="5" fill="#f1ede4" stroke="#b7ad98"/>';
        s += '<text x="' + (dv.x + 32) + '" y="' + (dv.y + 64) + '" text-anchor="middle" class="ws-dlabel">' + esc(dv.label) + '</text>';
      } else if (dv.type === 'switch2') {
        var g1 = !!(st.sw && st.sw[dv.id]), g2 = !!(st.sw && st.sw[dv.id + ':b']);
        s += '<g class="ws-tap">';
        s += '<rect x="' + dv.x + '" y="' + dv.y + '" width="60" height="64" rx="8" fill="#fff" stroke="' + (g1 || g2 ? '#2fbf55' : '#c9d2e2') + '" stroke-width="2"/>';
        s += '<image href="' + def.img + '" x="' + (dv.x + 4) + '" y="' + (dv.y + 2) + '" width="52" height="60" preserveAspectRatio="xMidYMid slice"/>';
        s += '<rect x="' + (dv.x + 14) + '" y="' + (dv.y + (g1 ? 20 : 34)) + '" width="12" height="9" rx="2" fill="' + (g1 ? '#2fbf55' : '#9aa5b4') + '" opacity=".85"/>';
        s += '<rect x="' + (dv.x + 34) + '" y="' + (dv.y + (g2 ? 20 : 34)) + '" width="12" height="9" rx="2" fill="' + (g2 ? '#2fbf55' : '#9aa5b4') + '" opacity=".85"/>';
        s += '<rect x="' + dv.x + '" y="' + dv.y + '" width="30" height="64" fill="transparent" data-ws-sw="' + dv.id + '"/>';
        s += '<rect x="' + (dv.x + 30) + '" y="' + dv.y + '" width="30" height="64" fill="transparent" data-ws-sw="' + dv.id + ':b"/>';
        s += '</g>';
        s += '<text x="' + (dv.x + 30) + '" y="' + (dv.y + 88) + '" text-anchor="middle" class="ws-dlabel">' + esc(dv.label) + '</text>';
        s += '<text x="' + (dv.x + 30) + '" y="' + (dv.y + 100) + '" text-anchor="middle" class="ws-dstate ' + (g1 || g2 ? 'on' : '') + '">1 ' + (g1 ? 'ON' : 'OFF') + ' . 2 ' + (g2 ? 'ON' : 'OFF') + '</text>';
      } else if (dv.type === 'switch' || dv.type === 'switch3' || dv.type === 'switch4' || dv.type === 'dimmer') {
        var on = !!(st.sw && st.sw[dv.id]);
        s += '<g class="ws-tap">';
        s += '<rect x="' + dv.x + '" y="' + dv.y + '" width="60" height="64" rx="8" fill="#fff" stroke="' + (on ? '#2fbf55' : '#c9d2e2') + '" stroke-width="2"/>';
        s += '<image href="' + def.img + '" x="' + (dv.x + 4) + '" y="' + (dv.y + 2) + '" width="52" height="60" preserveAspectRatio="xMidYMid slice"/>';
        // rocker position indicator
        s += '<rect x="' + (dv.x + 22) + '" y="' + (dv.y + (on ? 20 : 34)) + '" width="16" height="10" rx="2" fill="' + (on ? '#2fbf55' : '#9aa5b4') + '" opacity=".85"/>';
        s += '<rect x="' + dv.x + '" y="' + dv.y + '" width="60" height="64" rx="8" fill="transparent" data-ws-sw="' + dv.id + '"/>';
        s += '</g>';
        var stTxt = dv.type === 'switch3' ? (on ? 'UP (COM-T1)' : 'DOWN (COM-T2)') : dv.type === 'switch4' ? (on ? 'STRAIGHT' : 'CROSSED') : dv.type === 'dimmer' ? (on ? 'ON ' + Math.round(100 * dimLevel(st, dv.id)) + '%' : 'OFF') : (on ? 'ON' : 'OFF');
        s += '<text x="' + (dv.x + 30) + '" y="' + (dv.y + 88) + '" text-anchor="middle" class="ws-dlabel">' + esc(dv.label) + '</text>';
        s += '<text x="' + (dv.x + 30) + '" y="' + (dv.y + 100) + '" text-anchor="middle" class="ws-dstate ' + (on ? 'on' : '') + '">' + stTxt + '</text>';
      } else if (isRecepType(dv.type)) {
        var plugged = !!(st.tester && st.tester[dv.id]);
        var gfi = dv.type === 'gfci' && ctx.sim && ctx.live ? ctx.sim.gfci[dv.id] : null;
        s += '<rect x="' + (dv.x + 6) + '" y="' + dv.y + '" width="60" height="64" rx="8" fill="#fff" stroke="' + (gfi ? (gfi.closed ? '#2fbf55' : '#ff9f1c') : '#c9d2e2') + '" stroke-width="2"/>';
        if (dv.type === 'gfci') {
          s += '<text x="' + (dv.x - 4) + '" y="' + (dv.y + 5) + '" text-anchor="middle" class="ws-psub ws-gl">LINE</text>';
          s += '<text x="' + (dv.x - 4) + '" y="' + (dv.y + 31) + '" text-anchor="middle" class="ws-psub ws-gl">LOAD</text>';
          s += '<text x="' + (dv.x + 76) + '" y="' + (dv.y + 5) + '" text-anchor="middle" class="ws-psub ws-gl">LINE</text>';
          s += '<text x="' + (dv.x + 76) + '" y="' + (dv.y + 31) + '" text-anchor="middle" class="ws-psub ws-gl">LOAD</text>';
        }
        s += '<image href="' + def.img + '" x="' + (dv.x + 8) + '" y="' + (dv.y + 2) + '" width="56" height="60" preserveAspectRatio="xMidYMid slice"/>';
        if (dv.type === 'gfci') s += '<rect x="' + (dv.x + 6) + '" y="' + dv.y + '" width="60" height="64" rx="8" fill="transparent" data-ws-gfci="' + dv.id + ':test"/>';
        s += '<text x="' + (dv.x + 36) + '" y="' + (dv.y + 88) + '" text-anchor="middle" class="ws-dlabel">' + esc(dv.label) + '</text>';
        if (dv.type === 'gfci' && st.sw[dv.id + ':trip']) s += '<text x="' + (dv.x + 36) + '" y="' + (dv.y + 76) + '" text-anchor="middle" class="ws-dstate">TRIPPED</text>';
        if (plugged) {
          var tp = ctx.sim ? ctx.sim.testers[dv.id] : null;
          var lights = tp && ctx.live ? tp.lights : [false, false, false];
          var lc = ['#ffb703', '#ffb703', '#ff4d4d'];
          s += '<rect x="' + (dv.x + 10) + '" y="' + (dv.y + 92) + '" width="52" height="14" rx="4" fill="#ffe36e" stroke="#9c7c00"/>';
          lights.forEach(function (on2, k) {
            s += '<circle cx="' + (dv.x + 22 + k * 14) + '" cy="' + (dv.y + 99) + '" r="4" fill="' + (on2 ? lc[k] : '#5d5d5d') + '"' + (on2 ? ' class="ws-neon"' : '') + '/>';
          });
        }
      }
    });

    // ---- Wires (under the terminals so screws stay tappable)
    var ends = wireEndpoints(st.wires, terms);
    st.wires.forEach(function (w, i) {
      var c = COLORS[w.color] || COLORS.black;
      var d = wirePath(ends[i][0], ends[i][1]);
      var selCls = ctx.selWire === i ? ' sel' : '';
      s += '<g class="ws-wire' + selCls + '">';
      s += '<path d="' + d + '" stroke="rgba(0,0,0,.28)" stroke-width="7.5" fill="none" stroke-linecap="round" transform="translate(1.5,2)"/>';
      s += '<path d="' + d + '" stroke="' + c.edge + '" stroke-width="6.5" fill="none" stroke-linecap="round"/>';
      s += '<path d="' + d + '" stroke="' + c.stroke + '" stroke-width="4.6" fill="none" stroke-linecap="round"/>';
      s += '<path d="' + d + '" stroke="' + c.hi + '" stroke-width="1.2" fill="none" stroke-linecap="round" opacity=".55" transform="translate(-.8,-1)"/>';
      if (ctx.live && ctx.sim && ctx.sim.wireAmps[i] > 0.05) s += '<path d="' + d + '" class="ws-flow" fill="none"/>';
      if (ctx.selWire === i) s += '<path d="' + d + '" class="ws-wire-sel" fill="none"/>';
      // stripped copper ends
      s += '<circle cx="' + ends[i][0].x.toFixed(1) + '" cy="' + ends[i][0].y.toFixed(1) + '" r="2.4" fill="#d9813b"/>';
      s += '<circle cx="' + ends[i][1].x.toFixed(1) + '" cy="' + ends[i][1].y.toFixed(1) + '" r="2.4" fill="#d9813b"/>';
      s += '<path d="' + d + '" class="ws-wire-hit" data-wire="' + i + '" fill="none"/>';
      s += '</g>';
    });
    if (ctx.hint && ctx.showGhost) {
      var ha = terms.map[ctx.hint.a], hb = terms.map[ctx.hint.b];
      if (ha && hb) s += '<path d="' + wirePath(ha, hb) + '" class="ws-ghost" stroke="' + (COLORS[ctx.hint.color] || COLORS.black).stroke + '" fill="none"/>';
    }

    boxesOf(mission).forEach(function (b) {
      var bt = BOX_TYPES[b.type];
      s += '<text x="' + b.cx + '" y="' + (b.cy + bt.r + 12) + '" text-anchor="middle" class="ws-zone strong ws-halo">' + bt.label + '</text>';
    });
    if (!boxesOf(mission).length) s += '<text x="244" y="300" text-anchor="middle" class="ws-zone ws-halo">SURFACE CONDUIT RUN</text><text x="244" y="314" text-anchor="middle" class="ws-zone ws-halo">device to device, no splices</text>';
    s += '<text x="66" y="270" text-anchor="middle" class="ws-plabel ws-halo-d">NEUTRAL BAR</text><text x="66" y="330" text-anchor="middle" class="ws-plabel ws-halo-d">GROUND BAR</text>';
    // ---- Terminals on top
    terms.order.forEach(function (tid) { s += screwSVG(terms.map[tid], ctx); });
    s += '</svg>';
    return s;
  }

  /* -------------------------------- mount ------------------------------- */
  // opts: { saved, onSave(stateLite), onComplete(missionId, stars, report), sfx(kind), toast(msg, icon), icon(name) }
  function mount(host, missionId, opts) {
    opts = opts || {};
    var mission = missionById(missionId);
    var terms = buildTerminals(mission);
    var icon = opts.icon || function () { return ''; };
    var sfx = opts.sfx || function () {};
    var toast = opts.toast || function () {};

    var st = {
      wires: [], power: false, tripped: false, sw: {}, tester: {}, plug: {}, strikes: 0, assist: []
    };
    Object.assign(st.sw, allOn(mission));
    // Appliance lessons start with the real appliance already plugged into its receptacle.
    if (mission.plug) Object.keys(mission.plug).forEach(function (k) { st.plug[k] = mission.plug[k]; });
    if (mission.start && !(opts.saved && opts.saved.wires)) {
      st.wires = mission.start.map(function (w) { return { a: w[0], b: w[1], color: w[2] }; });
    }
    if (opts.saved && opts.saved.wires) {
      st.wires = opts.saved.wires.filter(function (w) { return terms.map[w.a] && terms.map[w.b] && COLORS[w.color]; }).map(function (w) { return { a: w.a, b: w.b, color: w.color }; });
      st.strikes = opts.saved.strikes | 0;
      st.demo = !!opts.saved.demo;
      st.assist = Array.isArray(opts.saved.assist) ? opts.saved.assist.filter(function (k) { return typeof k === 'string'; }) : [];
    }
    var ui = { color: 'black', pending: null, selWire: null, meter: false, hint: null, showGhost: false, report: null, sheet: false, meterRead: null, colorManual: false };
    var autoColor = true;
    try { autoColor = (typeof localStorage !== 'undefined' ? localStorage : null).getItem('elecsim.wsAutoColor') !== '0'; } catch (e) { autoColor = true; }
    if (opts.autoColor === false) autoColor = false;
    function pickAutoColor(tid) {
      if (!autoColor || ui.colorManual || guide || (ui.hint && ui.showGhost)) return false;
      var c = autoColorFor(mission, terms, st.wires, tid);
      if (!c) return false;
      ui.color = c;
      return true;
    }
    // Guided ("wire it with me") mode: only the next job-sheet conductor may be run.
    var guide = (opts.guide && mission.solution.length) ? opts.guide : null;
    var guideDone = false, guideMiss = 0;
    if (guide) ui.sheet = true;
    function guideStep() { return guide ? nextHint(mission, st.wires) : null; }
    function guideWhy(h) { return (guide && guide.whys && h) ? (guide.whys[h.index] || '') : ''; }
    function checkGuideDone() {
      if (!guide || guideDone || guideStep() || !st.power || st.tripped) return;
      var rep = inspect(mission, terms, st);
      if (rep.pass) {
        guideDone = true;
        ui.report = rep;
        sfx('win');
        if (guide.onDone) guide.onDone(rep, guideMiss);
      }
    }
    var history = [];
    var sim = null;

    function persist() { if (opts.onSave) opts.onSave({ wires: st.wires.map(function (w) { return { a: w.a, b: w.b, color: w.color }; }), strikes: st.strikes, demo: !!st.demo, assist: st.assist.slice() }); }
    function live() { return st.power && !st.tripped; }
    function resolve(announce) {
      sim = simulate(mission, terms, st);
      if (st.power && !st.tripped && sim.tripped) {
        st.tripped = true;
        sfx('trip');
        var anyPlug = Object.keys(st.plug || {}).some(function (k) { return !!applById(st.plug[k]); });
        toast('Branch breaker TRIPPED at ' + sim.faultAmps.toFixed(1) + ' A. ' + (anyPlug && sim.faultAmps < mission.breaker * 4 ? 'Overload: too many appliances on one ' + mission.breaker + ' A circuit. Unplug one, then tap the breaker to reset.' : 'Lock out the MAIN and find the short.'), 'alert');
        sim = simulate(mission, terms, st);
      } else if (announce) sfx('click');
    }

    function shock(action) {
      st.strikes++;
      sfx('trip');
      toast('ZAP! Live conductor. Switch the MAIN breaker OFF before you ' + action + ' (lockout / tagout).', 'zap');
      persist();
      draw();
    }

    function connect(a, b) {
      var ta = terms.map[a], tb = terms.map[b];
      if (st.power) return shock('touch wiring');
      var za = ta.zone, zb = tb.zone;
      var okRoute = (za === 'jbox' || zb === 'jbox');
      if (!okRoute && mission.route !== 'any') {
        toast('Real cables run panel to junction box, then box to each device. Land one end in the junction box.', 'info');
        return;
      }
      for (var i = 0; i < st.wires.length; i++) {
        if (pairKey(st.wires[i].a, st.wires[i].b) === pairKey(a, b)) { toast('Those two terminals are already joined.', 'info'); return; }
      }
      var counts = wireCounts(st.wires);
      var full = [ta, tb].filter(function (t) { return (counts[t.id] || 0) >= t.cap; })[0];
      if (full) {
        toast(full.cap === 1 ? full.name + ' holds one conductor only. Splice extra wires with a wire nut in the box.' : full.name + ' is full (' + full.cap + ' conductors max).', 'info');
        return;
      }
      history.push(JSON.stringify(st.wires));
      st.wires.push({ a: a, b: b, color: ui.color });
      ui.report = null;
      sfx('click');
      persist();
    }

    function act(name) {
      if (name === 'main') {
        st.power = !st.power;
        ui.pending = null;
        if (st.power && guide && guideStep()) {
          st.power = false;
          toast('Finish every step of the job sheet before restoring power.', 'lock');
        } else if (st.power) {
          resolve(true);
          if (!st.tripped) toast('MAIN ON: circuit energised at 120 V. Flip the switches to test.', 'bolt');
          checkGuideDone();
        } else { sim = null; sfx('click'); toast('MAIN OFF: circuit locked out. Safe to work.', 'lock'); }
      } else if (name === 'reset') {
        if (!st.tripped) { toast('Branch breaker is ON. It trips by itself on an overload or short.', 'info'); return; }
        st.tripped = false;
        sfx('click');
        if (st.power) resolve(false);
        if (!st.tripped) toast('Breaker reset.', 'refresh');
      } else if (name === 'undo') {
        if (st.power) return shock('remove wires');
        if (!history.length) { toast('Nothing to undo.', 'info'); return; }
        st.wires = JSON.parse(history.pop());
        ui.selWire = null; ui.report = null;
        sfx('click'); persist();
      } else if (name === 'clear') {
        if (st.power) return shock('strip out the wiring');
        if (!st.wires.length) return;
        history.push(JSON.stringify(st.wires));
        st.wires = []; ui.selWire = null; ui.pending = null; ui.report = null; st.tripped = false; st.demo = false; st.assist = [];
        sfx('click'); persist();
      } else if (name === 'remove') {
        if (ui.selWire == null) return;
        if (st.power) return shock('cut a wire');
        history.push(JSON.stringify(st.wires));
        st.wires.splice(ui.selWire, 1);
        ui.selWire = null; ui.report = null;
        sfx('click'); persist();
      } else if (name === 'meter') {
        ui.meter = !ui.meter; ui.pending = null; ui.meterRead = null;
        sfx('probe');
        toast(ui.meter ? 'Voltage tester ON: tap any screw or wire nut to read volts to ground.' : 'Voltage tester OFF: tap terminals to wire again.', 'probe');
      } else if (name === 'hint') {
        if (mission.free) { toast('Free bench: no job sheet. Run the inspection to check your work.', 'info'); return; }
        if (st.power) { toast('Switch the MAIN OFF before running the next conductor.', 'lock'); return; }
        var bad = wrongWire(mission, st.wires);
        if (bad >= 0) {
          var bw = st.wires[bad];
          ui.selWire = bad; ui.hint = null; ui.showGhost = false;
          toast('Suspect conductor: ' + COLORS[bw.color].label + ' ' + terms.map[bw.a].name + ' to ' + terms.map[bw.b].name + ' is not on the job sheet. Remove it.', 'alert');
          sfx('probe'); draw(); return;
        }
        var hn = nextHint(mission, st.wires);
        if (!hn) { ui.hint = null; ui.showGhost = false; toast('Every conductor is in. Turn the MAIN ON, test the switches, then run the inspection.', 'check'); }
        else { ui.hint = hn; ui.showGhost = true; ui.color = hn.color; }
        sfx('probe');
      } else if (name === 'fill') {
        // Auto-fill the next job-sheet conductor for the learner (counts as assisted).
        if (mission.free) { toast('Free bench: no job sheet to fill from.', 'info'); return; }
        if (st.power) { toast('Switch the MAIN OFF before running the next conductor.', 'lock'); return; }
        var badF = wrongWire(mission, st.wires);
        if (badF >= 0) { act('hint'); return; }
        var nf = nextHint(mission, st.wires);
        if (!nf) { ui.hint = null; ui.showGhost = false; toast('Every conductor is in. Turn the MAIN ON, test, then run the inspection.', 'check'); draw(); return; }
        var counts0 = wireCounts(st.wires);
        var fullT = [terms.map[nf.a], terms.map[nf.b]].filter(function (t) { return (counts0[t.id] || 0) >= t.cap; })[0];
        if (fullT) { toast(fullT.name + ' is already full. Remove the extra conductor first.', 'alert'); return; }
        history.push(JSON.stringify(st.wires));
        st.wires.push({ a: nf.a, b: nf.b, color: nf.color });
        var key = pairKey(nf.a, nf.b);
        if (st.assist.indexOf(key) < 0) st.assist.push(key);
        ui.hint = null; ui.showGhost = false; ui.report = null; ui.pending = null;
        var ai = assistInfo(mission, st.wires, st.assist);
        toast('Auto-filled: ' + COLORS[nf.color].label + ' ' + terms.map[nf.a].name + ' to ' + terms.map[nf.b].name + '. ' + ai.count + ' auto-filled, best result now ' + ai.cap + ' / 3 stars.', 'cable');
        sfx('click'); persist();
      } else if (name === 'autocolor') {
        autoColor = !autoColor;
        try { (typeof localStorage !== 'undefined' ? localStorage : null).setItem('elecsim.wsAutoColor', autoColor ? '1' : '0'); } catch (e) { /* private mode */ }
        toast(autoColor ? 'Auto colour ON: the wire colour is picked from the terminal (silver = white, green = ground, hot = black / red).' : 'Auto colour OFF: pick every wire colour yourself.', 'cable');
      } else if (name === 'sheet') {
        ui.sheet = !ui.sheet;
      } else if (name === 'inspect') {
        var rep = inspect(mission, terms, st);
        var ainf = assistInfo(mission, st.wires, st.assist);
        rep.assisted = ainf.count;
        if (rep.pass && ainf.count) { rep.fullStars = rep.stars; rep.stars = Math.min(rep.stars, ainf.cap); }
        ui.report = rep;
        sfx(rep.pass ? 'win' : 'trip');
        rep.demo = !!st.demo;
        if (rep.pass && !st.demo && opts.onComplete) opts.onComplete(mission.id, rep.stars, rep);
      } else if (name === 'autowire') {
        if (st.power) return shock('touch wiring');
        history.push(JSON.stringify(st.wires));
        st.wires = mission.solution.map(function (s) { return { a: s[0], b: s[1], color: s[2] }; });
        st.demo = true;
        ui.report = null; persist(); sfx('click');
      }
      draw();
    }

    function tapTerminal(id) {
      if (ui.meter) {
        var t = terms.map[id];
        var v = live() && sim ? cAbs(sim.V(id)) : 0;
        ui.meterRead = { name: t.name, v: v };
        sfx('probe');
        draw();
        return;
      }
      ui.selWire = null;
      if (guide) {
        var gs = guideStep();
        if (!gs) { toast(st.power ? 'All conductors are in and the circuit is live. Flip the switches and watch it work.' : 'All conductors are in. Restore power: tap MAIN ON.', 'check'); return; }
        if (st.power) return shock('touch wiring');
        var want = !ui.pending ? [gs.a, gs.b] : [ui.pending === gs.a ? gs.b : gs.a];
        if (ui.pending === id) { ui.pending = null; draw(); return; }
        if (want.indexOf(id) < 0) {
          guideMiss++;
          sfx('trip');
          toast('Not that one (' + terms.map[id].name + '). ' + (ui.pending ? 'Finish at ' + terms.map[want[0]].name + '.' : 'Start at ' + terms.map[gs.a].name + ' or ' + terms.map[gs.b].name + '.'), 'info');
          return;
        }
        ui.color = gs.color;
      }
      if (!ui.pending) { ui.autoFirst = pickAutoColor(id); ui.pending = id; sfx('probe'); draw(); return; }
      if (ui.pending === id) { ui.pending = null; draw(); return; }
      var a = ui.pending;
      ui.pending = null;
      if (autoColor && !ui.colorManual && !guide && !(ui.hint && ui.showGhost)) {
        var pc = autoColorForPair(mission, terms, st.wires, a, id);
        if (pc) ui.color = pc;
      }
      connect(a, id);
      ui.colorManual = false; ui.autoFirst = false;
      if (ui.hint && pairKey(ui.hint.a, ui.hint.b) === pairKey(a, id)) { ui.hint = null; ui.showGhost = false; }
      if (st.power) resolve(false);
      draw();
    }

    function statusHTML() {
      var msg, cls = '';
      if (ui.meter) {
        msg = ui.meterRead ? '<b>' + esc(ui.meterRead.name) + '</b>: ' + ui.meterRead.v.toFixed(1) + ' V AC to ground' : 'Voltage tester: tap any screw, bar or wire nut.';
        cls = ' meter';
      } else if (guide && !ui.pending && guideStep()) {
        var gs = guideStep();
        msg = '<span class="ws-step-n">Step ' + (gs.index + 1) + ' of ' + mission.solution.length + '</span> Run a <b>' + COLORS[gs.color].label.toUpperCase() + '</b> wire from <b>' + esc(terms.map[gs.a].name) + '</b> to <b>' + esc(terms.map[gs.b].name) + '</b>.' +
          (guideWhy(gs) ? '<span class="ws-why">' + esc(guideWhy(gs)) + '</span>' : '');
        cls = ' hint guided';
      } else if (guide && !guideStep() && !st.power) {
        msg = '<span class="ws-step-n">All ' + mission.solution.length + ' conductors in</span> Close up the box and restore power: tap <b>MAIN ON</b>.';
        cls = ' live';
      } else if (guide && guideDone) {
        msg = '<span class="ws-step-n">It works!</span> The live test passed. Flip the switches and watch the lamps, or use the tester on any screw.';
        cls = ' live';
      } else if (ui.pending) {
        msg = (autoColor && !ui.colorManual && ui.autoFirst ? '<span class="ws-autotag">Auto colour</span> ' : '') + 'Run a <b>' + COLORS[ui.color].label.toUpperCase() + '</b> wire from <b>' + esc(terms.map[ui.pending].name) + '</b>: now tap the other end.';
        cls = ' pending';
      } else if (ui.selWire != null && st.wires[ui.selWire]) {
        var w = st.wires[ui.selWire];
        msg = COLORS[w.color].label + ' wire: ' + esc(terms.map[w.a].name) + ' to ' + esc(terms.map[w.b].name) +
          (sim && live() ? ' . ' + (sim.wireAmps[ui.selWire] || 0).toFixed(2) + ' A' : '') +
          ' <button type="button" class="btn sm ghost" data-ws-act="remove">' + icon('trash') + ' Remove</button>';
      } else if (ui.hint) {
        msg = 'Next: run a <b>' + COLORS[ui.hint.color].label.toUpperCase() + '</b> wire from <b>' + esc(terms.map[ui.hint.a].name) + '</b> to <b>' + esc(terms.map[ui.hint.b].name) + '</b>. Wire it yourself, or tap <b>Fill wire</b> to auto-fill it (assisted).';
        cls = ' hint';
      } else if (st.power) {
        msg = st.tripped ? 'Breaker tripped. Turn MAIN OFF, fix the fault, reset the breaker.' : 'Circuit is LIVE. Flip switches, use the tester, or run the inspection. Turn MAIN OFF to rewire.';
        cls = st.tripped ? ' bad' : ' live';
      } else {
        msg = 'Pick a wire colour, then tap two terminals to connect them. Tap a wire to select it.';
      }
      return '<div class="ws-status' + cls + '" id="ws-status">' + msg + '</div>';
    }

    function plugHTML(dv) {
      var A = applLib();
      if (!A) return '';
      var cur = st.plug[dv.id] || '';
      var pl = sim && live() ? sim.plugs[dv.id] : null;
      var opts = '<option value="">Plug in an appliance...</option>' + A.CATS.map(function (c) {
        var items = A.LIST.filter(function (a) { return a.cat === c.id && a.volts === VOLTS && !a.hardwired; });
        if (!items.length) return '';
        return '<optgroup label="' + esc(c.name) + '">' + items.map(function (a) {
          return '<option value="' + a.id + '"' + (a.id === cur ? ' selected' : '') + '>' + esc(a.name) + ' (' + a.watts + ' W)</option>';
        }).join('') + '</optgroup>';
      }).join('');
      var ap = applById(cur);
      return '<div class="ws-plug">' + (ap ? '<img src="' + ap.img + '" alt="">' : '') +
        '<select data-ws-plug="' + dv.id + '" aria-label="Plug an appliance into ' + esc(dv.label) + '">' + opts + '</select>' +
        (ap ? '<span class="ws-plug-st' + (pl && pl.running ? ' on' : '') + '">' + (pl && pl.running ? pl.amps.toFixed(1) + ' A . ' + pl.watts.toFixed(0) + ' W' : 'not running') + '</span>' : '') + '</div>';
    }

    function readoutsHTML() {
      var chips = [];
      chips.push('<span class="ws-chip ' + (st.power ? 'on' : 'off') + '">' + icon('power') + 'MAIN ' + (st.power ? 'ON' : 'OFF') + '</span>');
      chips.push('<span class="ws-chip ' + (st.tripped ? 'bad' : '') + '">' + icon('breaker') + mission.breaker + ' A ' + (st.tripped ? 'TRIPPED' : 'breaker') + '</span>');
      if (sim && live() && sim.totalAmps > mission.breaker * 0.8) chips.push('<span class="ws-chip bad">' + icon('alert') + Math.round(100 * sim.totalAmps / mission.breaker) + '% of breaker</span>');
      if (sim && live()) chips.push('<span class="ws-chip">' + icon('current') + sim.totalAmps.toFixed(2) + ' A load</span>');
      var rows = '';
      mission.devices.forEach(function (dv) {
        if (dv.type === 'fan') {
          var fp = sim && live() ? sim.lamps[dv.id] : null;
          rows += '<div class="ws-ro"><img src="' + IMG.fan + '" alt=""><div><b>' + esc(dv.label) + '</b><span>' + (fp && fp.level > 0.2 ? 'SPINNING . ' + fp.watts.toFixed(0) + ' W . ' + fp.volts.toFixed(0) + ' V' : 'STOPPED') + '</span></div></div>';
        } else if (dv.type === 'dimmer') {
          var don = !!st.sw[dv.id], dl = Math.round(100 * dimLevel(st, dv.id));
          rows += '<div class="ws-ro"><img src="' + IMG.dimmer + '" alt=""><div><b>' + esc(dv.label) + '</b><span>' + (don ? 'ON . ' + dl + '% brightness' : 'OFF') + '</span></div>' +
            '<button type="button" class="btn sm ghost" data-ws-sw="' + dv.id + '">' + (don ? 'Off' : 'On') + '</button>' +
            '<button type="button" class="btn sm ghost" data-ws-dim="' + dv.id + ':-1">Dim</button><button type="button" class="btn sm ghost" data-ws-dim="' + dv.id + ':1">Bright</button></div>';
        } else if (dv.type === 'gfci') {
          var gp = !!st.tester[dv.id];
          var gtp = sim && gp ? sim.testers[dv.id] : null;
          var gi = sim && live() ? sim.gfci[dv.id] : null;
          rows += '<div class="ws-ro"><img src="' + IMG.gfci + '" alt=""><div><b>' + esc(dv.label) + '</b><span>' +
            (st.sw[dv.id + ':trip'] ? 'TRIPPED (press RESET)' : gi ? (gi.closed ? 'Armed . protecting LOAD' : 'Will not reset: no power on LINE') : 'no power') +
            (gp ? ' . Tester: ' + (live() && gtp ? esc(gtp.text) : 'no power') : '') + '</span></div>' +
            '<button type="button" class="btn sm ghost" data-ws-gfci="' + dv.id + ':test">Test</button><button type="button" class="btn sm ghost" data-ws-gfci="' + dv.id + ':reset">Reset</button>' +
            '<button type="button" class="btn sm ghost" data-ws-tester="' + dv.id + '">' + (gp ? 'Unplug' : 'Tester') + '</button></div>' + plugHTML(dv);
        } else if (dv.type === 'lamp') {
          var lp = sim && live() ? sim.lamps[dv.id] : null;
          rows += '<div class="ws-ro"><img src="' + (lp && lp.on ? IMG.lampOn : IMG.lamp) + '" alt=""><div><b>' + esc(dv.label) + '</b><span>' + (lp && lp.on ? 'ON . ' + lp.watts.toFixed(0) + ' W . ' + lp.volts.toFixed(0) + ' V' : 'OFF') + '</span></div></div>';
        } else if (dv.type === 'outlet') {
          var plugged = !!st.tester[dv.id];
          var tp = sim && plugged ? sim.testers[dv.id] : null;
          rows += '<div class="ws-ro"><img src="' + IMG.outlet + '" alt=""><div><b>' + esc(dv.label) + '</b><span>' +
            (plugged ? 'Tester: ' + (live() && tp ? esc(tp.text) : 'no power') : 'Tester unplugged') + '</span></div>' +
            '<button type="button" class="btn sm ghost" data-ws-tester="' + dv.id + '">' + (plugged ? 'Unplug' : 'Plug in tester') + '</button></div>' + plugHTML(dv);
        } else if (dv.type === 'switch2') {
          var a1 = !!st.sw[dv.id], a2 = !!st.sw[dv.id + ':b'];
          rows += '<div class="ws-ro"><img src="' + IMG.switch2 + '" alt=""><div><b>' + esc(dv.label) + '</b><span>Gang 1 ' + (a1 ? 'ON' : 'OFF') + ' . Gang 2 ' + (a2 ? 'ON' : 'OFF') + '</span></div>' +
            '<button type="button" class="btn sm ghost" data-ws-sw="' + dv.id + '">Flip 1</button><button type="button" class="btn sm ghost" data-ws-sw="' + dv.id + ':b">Flip 2</button></div>';
        } else {
          var on = !!st.sw[dv.id];
          rows += '<div class="ws-ro"><img src="' + IMG.switch + '" alt=""><div><b>' + esc(dv.label) + '</b><span>' + (dv.type === 'switch3' ? (on ? 'UP' : 'DOWN') : dv.type === 'switch4' ? (on ? 'STRAIGHT (I1-O1, I2-O2)' : 'CROSSED (I1-O2, I2-O1)') : (on ? 'ON' : 'OFF')) + '</span></div>' +
            '<button type="button" class="btn sm ghost" data-ws-sw="' + dv.id + '">Flip</button></div>';
        }
      });
      return '<div class="ws-chips">' + chips.join('') + '</div><div class="ws-ros">' + rows + '</div>';
    }

    function sheetHTML() {
      if (mission.free) return '';
      var have = {};
      st.wires.forEach(function (w) { have[pairKey(w.a, w.b)] = true; });
      var done = mission.solution.filter(function (s) { return have[pairKey(s[0], s[1])]; }).length;
      var body = '';
      if (ui.sheet) {
        body = '<ol class="ws-sheet">' + '<li class="' + (!st.power ? 'ok' : '') + '">Lock out: MAIN breaker OFF before touching any conductor.</li>' +
          mission.solution.map(function (s) {
            var ok = have[pairKey(s[0], s[1])];
            return '<li class="' + (ok ? 'ok' : '') + '"><i class="ws-sw-dot" style="background:' + COLORS[s[2]].stroke + '"></i>' + COLORS[s[2]].label + ': ' + esc(terms.map[s[0]].name) + ' to ' + esc(terms.map[s[1]].name) + '</li>';
          }).join('') +
          '<li>Restore power: MAIN ON, test every switch position.</li><li>Run the inspection.</li></ol>';
      }
      return '<div class="card ws-sheet-card"><div class="row-between"><b>Job sheet . ' + done + ' / ' + mission.solution.length + ' conductors</b>' +
        '<button type="button" class="btn sm ghost" data-ws-act="sheet">' + icon('list') + (ui.sheet ? ' Hide' : ' Show') + '</button></div>' +
        '<div class="progressbar" style="margin-top:8px"><i style="width:' + (mission.solution.length ? 100 * done / mission.solution.length : 0) + '%"></i></div>' + body + '</div>';
    }

    function reportHTML() {
      var r = ui.report;
      if (!r) return '';
      function row(it) {
        return '<li class="' + (it.ok ? 'ok' : 'bad') + '"><span class="ws-ck">' + icon(it.ok ? 'check' : 'x') + '</span><div><b>' + esc(it.title) + '</b>' + (it.detail ? '<small>' + esc(it.detail) + '</small>' : '') + '</div></li>';
      }
      var starsH = '';
      for (var i = 0; i < 3; i++) starsH += '<span class="ws-star ' + (i < r.stars ? 'on' : '') + '">' + icon(i < r.stars ? 'starFill' : 'star') + '</span>';
      return '<div class="card ws-report ' + (r.pass ? 'pass' : 'fail') + '" id="ws-report">' +
        '<div class="row-between"><div><div class="ws-rep-title">' + (r.pass ? 'Inspection PASSED' : 'Inspection FAILED') + '</div>' +
        '<div class="muted" style="font-size:13px">' + (r.demo ? 'This is the demo wiring. Tap Strip all or Fresh board and wire it yourself to earn stars.' : r.pass && r.assisted ? r.assisted + ' conductor' + (r.assisted === 1 ? ' was' : 's were') + ' auto-filled, so the best result is ' + r.stars + ' / 3 stars' + (r.fullStars > r.stars ? ' (your work earned ' + r.fullStars + ')' : '') + '. Remove them and wire them yourself for full marks.' : r.pass ? (r.codeFails ? r.codeFails + ' workmanship note(s) to improve.' : 'Clean, code-compliant job.') : 'Fix the items marked below and try again.') + '</div></div>' +
        '<div class="ws-stars">' + starsH + '</div></div>' +
        '<div class="group-label" style="margin:10px 0 4px">Live function test</div><ul class="ws-list">' + r.functional.map(row).join('') + '</ul>' +
        '<div class="group-label" style="margin:10px 0 4px">Code and workmanship</div><ul class="ws-list">' + r.codes.map(row).join('') + '</ul></div>';
    }

    function draw() {
      if (guide) { ui.hint = st.power ? null : guideStep(); ui.showGhost = !!ui.hint; }
      var counts = wireCounts(st.wires);
      if (st.power && !sim) resolve(false);
      var ctx = { pending: ui.pending, selWire: ui.selWire, counts: counts, hint: ui.hint, showGhost: ui.showGhost, meter: ui.meter, live: live(), sim: sim };
      host.innerHTML =
        '<div class="ws-wrap">' +
          '<div class="ws-toolbar">' +
            '<div class="ws-colors">' + COLOR_ORDER.map(function (k) {
              var c = COLORS[k];
              return '<button type="button" class="ws-color' + (ui.color === k ? ' on' : '') + '" data-ws-color="' + k + '" title="' + esc(c.role) + '"><i style="background:' + c.stroke + ';border-color:' + c.edge + '"></i><span>' + c.label + '<small>' + esc(c.role) + '</small></span></button>';
            }).join('') + '</div>' +
            (guide ? '' : '<button type="button" class="ws-auto' + (autoColor ? ' on' : '') + '" data-ws-act="autocolor" id="ws-autocolor" aria-pressed="' + autoColor + '">' + icon('cable') + '<span>Auto colour<small>' + (autoColor ? 'ON: picked from the screw' : 'OFF') + '</small></span></button>') +
          '</div>' +
          statusHTML() +
          '<div class="ws-stage' + (ctx.live ? ' live' : '') + (ui.meter ? ' metering' : '') + '">' + boardSVG(mission, terms, st, ctx) + '</div>' +
          '<div class="ws-actions">' +
            '<button type="button" class="btn ' + (st.power ? 'ws-off' : 'amber') + '" data-ws-act="main" id="ws-main">' + icon('power') + (st.power ? ' MAIN OFF (lock out)' : ' MAIN ON (restore power)') + '</button>' +
            '<div class="ws-tools' + (guide ? ' g2' : '') + '">' +
              '<button type="button" class="btn sm ghost" data-ws-act="undo" id="ws-undo">' + icon('undo') + ' Undo</button>' +
              '<button type="button" class="btn sm ghost' + (ui.meter ? ' on' : '') + '" data-ws-act="meter" id="ws-meter">' + icon('probe') + ' Tester</button>' +
              (guide ? '' : (ui.hint && ui.showGhost && !st.power
                ? '<button type="button" class="btn sm ghost on" data-ws-act="fill" id="ws-hint">' + icon('cable') + ' Fill wire</button>'
                : '<button type="button" class="btn sm ghost" data-ws-act="hint" id="ws-hint">' + icon('bulb') + ' Next wire</button>') +
              '<button type="button" class="btn sm ghost" data-ws-act="clear" id="ws-clear">' + icon('trash') + ' Strip all</button>') +
            '</div>' +
            '<button type="button" class="btn big" data-ws-act="inspect" id="ws-inspect">' + icon('shield') + ' Run inspection</button>' +
          '</div>' +
          reportHTML() +
          '<div class="card ws-ro-card">' + readoutsHTML() + '</div>' +
          sheetHTML() +
        '</div>';
      bind();
    }

    function each(sel, fn) {
      var list = host.querySelectorAll(sel);
      for (var i = 0; i < list.length; i++) fn(list[i]);
    }
    function bind() {
      each('[data-term]', function (el) { el.onclick = function (e) { if (e && e.stopPropagation) e.stopPropagation(); tapTerminal(el.getAttribute('data-term')); }; });
      each('[data-wire]', function (el) {
        el.onclick = function () {
          var i = parseInt(el.getAttribute('data-wire'), 10);
          ui.selWire = (ui.selWire === i) ? null : i; ui.pending = null; sfx('probe'); draw();
        };
      });
      each('[data-ws-act]', function (el) { el.onclick = function (e) { if (e && e.stopPropagation) e.stopPropagation(); act(el.getAttribute('data-ws-act')); }; });
      each('[data-ws-color]', function (el) { el.onclick = function () { ui.color = el.getAttribute('data-ws-color'); ui.colorManual = true; sfx('click'); draw(); }; });
      each('[data-ws-sw]', function (el) {
        el.onclick = function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          var id = el.getAttribute('data-ws-sw');
          st.sw[id] = !st.sw[id];
          sfx('click');
          if (st.power) resolve(false);
          draw();
        };
      });
      each('[data-ws-dim]', function (el) {
        el.onclick = function () {
          var p = el.getAttribute('data-ws-dim').split(':');
          var cur = dimLevel(st, p[0]);
          var steps = [0.25, 0.5, 0.75, 1], k = 0;
          for (var i = 0; i < steps.length; i++) if (Math.abs(steps[i] - cur) < 0.13) k = i;
          k = Math.max(0, Math.min(steps.length - 1, k + parseInt(p[1], 10)));
          st.sw[p[0] + ':dim'] = steps[k];
          if (!st.sw[p[0]]) st.sw[p[0]] = true;
          sfx('click');
          if (st.power) resolve(false);
          draw();
        };
      });
      each('[data-ws-gfci]', function (el) {
        el.onclick = function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          var p = el.getAttribute('data-ws-gfci').split(':');
          if (p[1] === 'test') {
            if (st.sw[p[0] + ':trip']) { toast('GFCI already tripped. Press RESET.', 'info'); return; }
            st.sw[p[0] + ':trip'] = true;
            sfx('trip');
            toast('TEST pressed: GFCI tripped. Its face and every outlet on its LOAD side should now be dead.', 'alert');
          } else {
            if (!st.sw[p[0] + ':trip']) { toast('GFCI is not tripped.', 'info'); return; }
            if (!st.power) { toast('A GFCI can only reset with power on its LINE terminals. Turn the MAIN ON first.', 'lock'); return; }
            var info = sim && sim.gfci ? sim.gfci[p[0]] : null;
            if (info && !info.linePowered) { toast('Will not reset: no voltage on the LINE terminals. Is the supply landed on LOAD?', 'alert'); return; }
            st.sw[p[0] + ':trip'] = false;
            sfx('click');
            toast('GFCI reset.', 'refresh');
          }
          if (st.power) resolve(false);
          draw();
        };
      });
      each('[data-ws-plug]', function (el) {
        el.onchange = function () {
          var id = el.getAttribute('data-ws-plug');
          st.plug[id] = el.value || null;
          var ap = applById(el.value);
          sfx('click');
          if (st.power) resolve(false);
          if (ap) toast(ap.name + ' plugged in: ' + ap.watts + ' W, ' + ap.amps.toFixed(1) + ' A at 120 V' + (st.tripped ? '' : (st.power ? '' : '. Turn the MAIN ON to run it.')), 'plug');
          draw();
        };
      });
      each('[data-ws-tester]', function (el) {
        el.onclick = function () {
          var id = el.getAttribute('data-ws-tester');
          st.tester[id] = !st.tester[id];
          sfx('click');
          if (st.power) resolve(false);
          draw();
        };
      });
    }

    draw();

    return {
      mission: mission,
      state: function () { return st; },
      terminals: function () { return terms; },
      simulation: function () { return sim; },
      inspect: function () { return inspect(mission, terms, st); },
      tap: tapTerminal,
      guideDone: function () { return guideDone; },
      act: act,
      setColor: function (c) { if (COLORS[c]) ui.color = c; draw(); },
      destroy: function () { host.innerHTML = ''; }
    };
  }

  return {
    MISSIONS: MISSIONS, COLORS: COLORS, IMG: IMG,
    missionById: missionById, buildTerminals: buildTerminals,
    // opt.breaker overrides the breaker rating (the 3D House solves with a high magnetic limit and
    // applies its own time-delay trip curve, like a real thermal-magnetic breaker).
    simulate: function (missionId, state, opt) {
      var m = missionById(missionId);
      if (opt && opt.breaker) m = Object.assign({}, m, { breaker: opt.breaker });
      return simulate(m, termsFor(m), state);
    },
    inspect: function (missionId, state) { var m = missionById(missionId); return inspect(m, buildTerminals(m), Object.assign({ strikes: 0, sw: {}, tester: {} }, state)); },
    testerPattern: testerPattern, nextHint: nextHint, wrongWire: wrongWire, mount: mount,
    autoColorForPair: function (missionId, wires, a, b) { var m = missionById(missionId); return autoColorForPair(m, buildTerminals(m), wires, a, b); },
    autoColorFor: function (missionId, wires, termId) { var m = missionById(missionId); return autoColorFor(m, buildTerminals(m), wires, termId); },
    assistInfo: function (missionId, wires, assist) { return assistInfo(missionById(missionId), wires, assist); },
    addMissions: addMissions, extraMissions: function () { return EXTRA; },
    DEVICE_DEFS: DEVICE_DEFS, BOX_TYPES: BOX_TYPES
  };
});
