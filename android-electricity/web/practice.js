/* ============================================================================
 * ElecSim - Practice Lab: 100+ generated hands-on wiring practices.
 *
 * Every practice is a real board for the Wiring Workshop engine (MNA solver +
 * inspector). Circuits are described once as abstract nets, then *realised*
 * for different enclosures:
 *   J  octagon junction box (splice every conductor)
 *   S  4-inch square box (splice only where 3+ conductors meet)
 *   L  switch loop: ceiling box + switch box (two boxes, trunk conductors)
 *   D  surface conduit: no splice box, feed through receptacle screw pairs
 * Troubleshooting practices take a finished board and inject one real-world
 * fault (reversed polarity, switched neutral, open neutral, dead short, ...).
 * ==========================================================================*/
(function (root, factory) {
  var api = factory(root.ElecWorkshop || (typeof window !== 'undefined' ? window.ElecWorkshop : null));
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ElecPractice = api;
})(this, function (WS) {
  'use strict';
  if (!WS) return { PRACTICES: [], byId: function () { return null; } };

  var DEFS = WS.DEVICE_DEFS, BOXT = WS.BOX_TYPES;

  /* ------------------------------ circuits ------------------------------ */
  // Net member notation: PL = breaker LOAD, PN = neutral bar, PG = ground bar,
  // 'out1.h' / 'out1.n' = receptacle hot / neutral side (screw pair), else a device terminal.
  // Ground nets are added automatically (PG + every metal box + every device yoke).
  function L(id, label) { return { id: id, type: 'lamp', label: label || 'Ceiling light' }; }
  var CIRCUITS = [
    {
      key: 'lamp', title: 'Always-on lamp holder', level: 'Beginner', breaker: 15,
      brief: 'Feed a ceiling lamp holder straight from the breaker: hot to the brass L screw, neutral to the silver N screw.',
      devices: [L('lamp1')],
      nets: [['line', 'black', ['PL', 'lamp1.L']], ['neu', 'white', ['PN', 'lamp1.N']]],
      checks: [{ label: 'Lamp lights at full brightness with the breaker ON', set: {}, expect: { lamp1: true } }]
    },
    {
      key: 'switched', title: 'Switched ceiling light', level: 'Beginner', breaker: 15,
      brief: 'A single-pole switch controls one ceiling light. The switch must break the HOT leg.',
      devices: [L('lamp1'), { id: 'sw1', type: 'switch', label: 'Wall switch' }],
      nets: [['line', 'black', ['PL', 'sw1.s1']], ['sw', 'red', ['sw1.s2', 'lamp1.L']], ['neu', 'white', ['PN', 'lamp1.N']]],
      checks: [
        { label: 'Switch ON lights the lamp', set: { sw1: true }, expect: { lamp1: true } },
        { label: 'Switch OFF turns it off', set: { sw1: false }, expect: { lamp1: false } }
      ]
    },
    {
      key: 'outlet', title: 'Single receptacle', level: 'Beginner', breaker: 20,
      brief: 'Install one duplex receptacle: hot on brass, neutral on silver, ground on green. Prove it with the tester.',
      devices: [{ id: 'out1', type: 'outlet', label: 'Receptacle' }],
      nets: [['line', 'black', ['PL', 'out1.h']], ['neu', 'white', ['PN', 'out1.n']]],
      checks: [{ label: 'Tester reads CORRECT', set: {}, expect: { out1: 'correct' } }]
    },
    {
      key: 'out2', title: 'Two receptacles', level: 'Beginner', breaker: 20,
      brief: 'Feed two receptacles on one 20 A circuit. Both must test CORRECT.',
      devices: [{ id: 'out1', type: 'outlet', label: 'Receptacle 1' }, { id: 'out2', type: 'outlet', label: 'Receptacle 2' }],
      nets: [['line', 'black', ['PL', 'out1.h', 'out2.h']], ['neu', 'white', ['PN', 'out1.n', 'out2.n']]],
      checks: [{ label: 'Both receptacles test CORRECT', set: {}, expect: { out1: 'correct', out2: 'correct' } }]
    },
    {
      key: 'out3', title: 'Three receptacles in a row', level: 'Intermediate', breaker: 20,
      brief: 'A kitchen counter run: three receptacles on one 20 A circuit, every one grounded and correctly polarised.',
      devices: [{ id: 'out1', type: 'outlet', label: 'Receptacle 1' }, { id: 'out2', type: 'outlet', label: 'Receptacle 2' }, { id: 'out3', type: 'outlet', label: 'Receptacle 3' }],
      nets: [['line', 'black', ['PL', 'out1.h', 'out2.h', 'out3.h']], ['neu', 'white', ['PN', 'out1.n', 'out2.n', 'out3.n']]],
      checks: [{ label: 'All three receptacles test CORRECT', set: {}, expect: { out1: 'correct', out2: 'correct', out3: 'correct' } }]
    },
    {
      key: 'swout', title: 'Switched receptacle (lamp outlet)', level: 'Beginner', breaker: 20,
      brief: 'A wall switch controls a receptacle, so a floor lamp plugged into it turns on at the door.',
      devices: [{ id: 'sw1', type: 'switch', label: 'Wall switch' }, { id: 'out1', type: 'outlet', label: 'Switched outlet' }],
      nets: [['line', 'black', ['PL', 'sw1.s1']], ['sw', 'red', ['sw1.s2', 'out1.h']], ['neu', 'white', ['PN', 'out1.n']]],
      checks: [
        { label: 'Switch ON: outlet tests CORRECT', set: { sw1: true }, expect: { out1: 'correct' } },
        { label: 'Switch OFF: outlet is dead', set: { sw1: false }, expect: { out1: 'open-hot' } }
      ]
    },
    {
      key: 'lightout', title: 'Light + receptacle', level: 'Intermediate', breaker: 20,
      brief: 'One circuit feeds a switched ceiling light and an always-hot receptacle.',
      devices: [L('lamp1'), { id: 'sw1', type: 'switch', label: 'Wall switch' }, { id: 'out1', type: 'outlet', label: 'Receptacle' }],
      nets: [['line', 'black', ['PL', 'out1.h', 'sw1.s1']], ['sw', 'red', ['sw1.s2', 'lamp1.L']], ['neu', 'white', ['PN', 'out1.n', 'lamp1.N']]],
      checks: [
        { label: 'Switch ON: lamp on, outlet CORRECT', set: { sw1: true }, expect: { lamp1: true, out1: 'correct' } },
        { label: 'Switch OFF: lamp off, outlet still live', set: { sw1: false }, expect: { lamp1: false, out1: 'correct' } }
      ]
    },
    {
      key: 'light2out', title: 'Light + two receptacles', level: 'Intermediate', breaker: 20,
      brief: 'A bedroom circuit: a switched ceiling light plus two always-hot receptacles.',
      devices: [L('lamp1'), { id: 'sw1', type: 'switch', label: 'Wall switch' }, { id: 'out1', type: 'outlet', label: 'Receptacle 1' }, { id: 'out2', type: 'outlet', label: 'Receptacle 2' }],
      nets: [['line', 'black', ['PL', 'out1.h', 'out2.h', 'sw1.s1']], ['sw', 'red', ['sw1.s2', 'lamp1.L']], ['neu', 'white', ['PN', 'out1.n', 'out2.n', 'lamp1.N']]],
      checks: [
        { label: 'Switch ON: lamp on, both outlets CORRECT', set: { sw1: true }, expect: { lamp1: true, out1: 'correct', out2: 'correct' } },
        { label: 'Switch OFF: lamp off, outlets live', set: { sw1: false }, expect: { lamp1: false, out1: 'correct', out2: 'correct' } }
      ]
    },
    {
      key: 'twolamps', title: 'Two lights, one switch', level: 'Intermediate', breaker: 15,
      brief: 'One switch controls two ceiling lights in parallel; each lamp gets the full 120 V.',
      devices: [L('lamp1', 'Light 1'), L('lamp2', 'Light 2'), { id: 'sw1', type: 'switch', label: 'Wall switch' }],
      nets: [['line', 'black', ['PL', 'sw1.s1']], ['sw', 'red', ['sw1.s2', 'lamp1.L', 'lamp2.L']], ['neu', 'white', ['PN', 'lamp1.N', 'lamp2.N']]],
      checks: [
        { label: 'Switch ON: both lamps at full brightness', set: { sw1: true }, expect: { lamp1: true, lamp2: true } },
        { label: 'Switch OFF: both dark', set: { sw1: false }, expect: { lamp1: false, lamp2: false } }
      ]
    },
    {
      key: 'twosw', title: 'Two switches, two lights', level: 'Intermediate', breaker: 15,
      brief: 'Two single-pole switches each control their own light. Share the line hot and the neutral.',
      devices: [L('lamp1', 'Light 1'), L('lamp2', 'Light 2'), { id: 'sw1', type: 'switch', label: 'Switch 1' }, { id: 'sw2', type: 'switch', label: 'Switch 2' }],
      nets: [['line', 'black', ['PL', 'sw1.s1', 'sw2.s1']], ['sw', 'red', ['sw1.s2', 'lamp1.L']], ['sw', 'red', ['sw2.s2', 'lamp2.L']], ['neu', 'white', ['PN', 'lamp1.N', 'lamp2.N']]],
      checks: [
        { label: 'Switch 1 ON only: light 1 on', set: { sw1: true, sw2: false }, expect: { lamp1: true, lamp2: false } },
        { label: 'Switch 2 ON only: light 2 on', set: { sw1: false, sw2: true }, expect: { lamp1: false, lamp2: true } }
      ]
    },
    {
      key: 'gang2', title: '2-gang switch, two lights', level: 'Intermediate', breaker: 15,
      brief: 'A 2-gang switch: line lands once on L / COM, L1 feeds light 1 and L2 feeds light 2.',
      devices: [L('lamp1', 'Light 1'), L('lamp2', 'Light 2'), { id: 'sw1', type: 'switch2', label: '2-gang switch' }],
      nets: [['line', 'black', ['PL', 'sw1.com']], ['sw', 'red', ['sw1.l1', 'lamp1.L']], ['sw', 'red', ['sw1.l2', 'lamp2.L']], ['neu', 'white', ['PN', 'lamp1.N', 'lamp2.N']]],
      checks: [
        { label: 'Gang 1 ON only: light 1', set: { sw1: true, 'sw1:b': false }, expect: { lamp1: true, lamp2: false } },
        { label: 'Gang 2 ON only: light 2', set: { sw1: false, 'sw1:b': true }, expect: { lamp1: false, lamp2: true } }
      ]
    },
    {
      key: 'threeway', title: '3-way stair switches', level: 'Pro', breaker: 15,
      brief: 'Control a stair light from two places: line to COMMON of switch 1, travelers T1-T1 and T2-T2, COMMON of switch 2 to the lamp.',
      devices: [L('lamp1', 'Stair light'), { id: 'sw1', type: 'switch3', label: 'Bottom 3-way' }, { id: 'sw2', type: 'switch3', label: 'Top 3-way' }],
      nets: [['line', 'black', ['PL', 'sw1.com']], ['trav', 'red', ['sw1.t1', 'sw2.t1']], ['trav', 'black', ['sw1.t2', 'sw2.t2']], ['sw', 'red', ['sw2.com', 'lamp1.L']], ['neu', 'white', ['PN', 'lamp1.N']]],
      checks: [
        { label: 'Both UP: ON', set: { sw1: true, sw2: true }, expect: { lamp1: true } },
        { label: 'Bottom DOWN, top UP: OFF', set: { sw1: false, sw2: true }, expect: { lamp1: false } },
        { label: 'Bottom UP, top DOWN: OFF', set: { sw1: true, sw2: false }, expect: { lamp1: false } },
        { label: 'Both DOWN: ON', set: { sw1: false, sw2: false }, expect: { lamp1: true } }
      ]
    },
    {
      key: 'fourway', title: '4-way: three switch locations', level: 'Pro', breaker: 15,
      brief: 'A long hallway light from three places: 3-way, 4-way in the middle, 3-way. Travelers from switch 1 land on the 4-way IN pair, the OUT pair runs on to switch 3.',
      devices: [L('lamp1', 'Hall light'), { id: 'sw1', type: 'switch3', label: '3-way A' }, { id: 'sw2', type: 'switch4', label: '4-way' }, { id: 'sw3', type: 'switch3', label: '3-way B' }],
      nets: [['line', 'black', ['PL', 'sw1.com']], ['trav', 'red', ['sw1.t1', 'sw2.i1']], ['trav', 'black', ['sw1.t2', 'sw2.i2']], ['trav', 'red', ['sw2.o1', 'sw3.t1']], ['trav', 'black', ['sw2.o2', 'sw3.t2']], ['sw', 'red', ['sw3.com', 'lamp1.L']], ['neu', 'white', ['PN', 'lamp1.N']]],
      checks: (function () {
        var out = [];
        [true, false].forEach(function (a) {
          [true, false].forEach(function (b) {
            [true, false].forEach(function (c) {
              var on = (b ? a : !a) === c;
              out.push({ label: 'A ' + (a ? 'UP' : 'DOWN') + ', 4-way ' + (b ? 'STRAIGHT' : 'CROSSED') + ', B ' + (c ? 'UP' : 'DOWN') + ': ' + (on ? 'ON' : 'OFF'), set: { sw1: a, sw2: b, sw3: c }, expect: { lamp1: on } });
            });
          });
        });
        return out;
      })()
    },
    {
      key: 'dimmer', title: 'Dimmer switch', level: 'Intermediate', breaker: 15,
      brief: 'Replace a switch with a dimmer. It sits in the HOT leg exactly like a switch: line on one brass screw, lamp on the other.',
      devices: [L('lamp1', 'Dining light'), { id: 'dm1', type: 'dimmer', label: 'Dimmer' }],
      nets: [['line', 'black', ['PL', 'dm1.s1']], ['sw', 'red', ['dm1.s2', 'lamp1.L']], ['neu', 'white', ['PN', 'lamp1.N']]],
      checks: [
        { label: 'Dimmer full: lamp at full brightness', set: { dm1: true, 'dm1:dim': 1 }, expect: { lamp1: true } },
        { label: 'Dimmer at 25%: lamp glows dim', set: { dm1: true, 'dm1:dim': 0.25 }, expect: { lamp1: 'dim' } },
        { label: 'Dimmer OFF: lamp dark', set: { dm1: false }, expect: { lamp1: false } }
      ]
    },
    {
      key: 'dimout', title: 'Dimmer + receptacle', level: 'Intermediate', breaker: 20,
      brief: 'A dimmed ceiling light and an always-hot receptacle share one circuit.',
      devices: [L('lamp1'), { id: 'dm1', type: 'dimmer', label: 'Dimmer' }, { id: 'out1', type: 'outlet', label: 'Receptacle' }],
      nets: [['line', 'black', ['PL', 'out1.h', 'dm1.s1']], ['sw', 'red', ['dm1.s2', 'lamp1.L']], ['neu', 'white', ['PN', 'out1.n', 'lamp1.N']]],
      checks: [
        { label: 'Dimmer full: lamp on, outlet CORRECT', set: { dm1: true, 'dm1:dim': 1 }, expect: { lamp1: true, out1: 'correct' } },
        { label: 'Dimmer at 25%: lamp dim', set: { dm1: true, 'dm1:dim': 0.25 }, expect: { lamp1: 'dim', out1: 'correct' } }
      ]
    },
    {
      key: 'fan', title: 'Ceiling fan on a switch', level: 'Beginner', breaker: 15,
      brief: 'Hang a ceiling fan and control it from a wall switch: black motor lead to the switched hot, white to neutral.',
      devices: [{ id: 'fan1', type: 'fan', label: 'Ceiling fan' }, { id: 'sw1', type: 'switch', label: 'Fan switch' }],
      nets: [['line', 'black', ['PL', 'sw1.s1']], ['sw', 'red', ['sw1.s2', 'fan1.L']], ['neu', 'white', ['PN', 'fan1.N']]],
      checks: [
        { label: 'Switch ON: fan spins', set: { sw1: true }, expect: { fan1: true } },
        { label: 'Switch OFF: fan stops', set: { sw1: false }, expect: { fan1: false } }
      ]
    },
    {
      key: 'fanlight', title: 'Fan + light on a 2-gang switch', level: 'Intermediate', breaker: 15,
      brief: 'Fan and light controlled separately from one 2-gang switch: gang 1 runs the fan, gang 2 the light.',
      devices: [{ id: 'fan1', type: 'fan', label: 'Ceiling fan' }, L('lamp1', 'Light'), { id: 'sw1', type: 'switch2', label: '2-gang switch' }],
      nets: [['line', 'black', ['PL', 'sw1.com']], ['sw', 'red', ['sw1.l1', 'fan1.L']], ['sw', 'red', ['sw1.l2', 'lamp1.L']], ['neu', 'white', ['PN', 'fan1.N', 'lamp1.N']]],
      checks: [
        { label: 'Gang 1 ON only: fan spins, light off', set: { sw1: true, 'sw1:b': false }, expect: { fan1: true, lamp1: false } },
        { label: 'Gang 2 ON only: light on, fan stopped', set: { sw1: false, 'sw1:b': true }, expect: { fan1: false, lamp1: true } }
      ]
    },
    {
      key: 'fan2sw', title: 'Fan + light, two switches', level: 'Intermediate', breaker: 15,
      brief: 'Two single-pole switches: one runs the fan, the other the light. Share line and neutral.',
      devices: [{ id: 'fan1', type: 'fan', label: 'Ceiling fan' }, L('lamp1', 'Light'), { id: 'sw1', type: 'switch', label: 'Fan switch' }, { id: 'sw2', type: 'switch', label: 'Light switch' }],
      nets: [['line', 'black', ['PL', 'sw1.s1', 'sw2.s1']], ['sw', 'red', ['sw1.s2', 'fan1.L']], ['sw', 'red', ['sw2.s2', 'lamp1.L']], ['neu', 'white', ['PN', 'fan1.N', 'lamp1.N']]],
      checks: [
        { label: 'Fan switch only: fan spins', set: { sw1: true, sw2: false }, expect: { fan1: true, lamp1: false } },
        { label: 'Light switch only: light on', set: { sw1: false, sw2: true }, expect: { fan1: false, lamp1: true } }
      ]
    },
    {
      key: 'gfci', title: 'GFCI receptacle', level: 'Intermediate', breaker: 20,
      brief: 'Bathroom GFCI: the supply lands on the LINE terminals. Test it with the TEST button.',
      devices: [{ id: 'gf1', type: 'gfci', label: 'GFCI' }],
      nets: [['line', 'black', ['PL', 'gf1.lh']], ['neu', 'white', ['PN', 'gf1.ln']]],
      checks: [
        { label: 'GFCI face tests CORRECT', set: {}, expect: { gf1: 'correct' } },
        { label: 'TEST pressed: face goes dead', set: { 'gf1:trip': true }, expect: { gf1: 'open-hot' } }
      ]
    },
    {
      key: 'gfci1', title: 'GFCI protecting a downstream outlet', level: 'Pro', breaker: 20,
      brief: 'Supply on LINE. Run LOAD hot and neutral on to a second outlet so it is protected too: TEST must kill both.',
      devices: [{ id: 'gf1', type: 'gfci', label: 'GFCI' }, { id: 'out1', type: 'outlet', label: 'Protected outlet' }],
      nets: [['line', 'black', ['PL', 'gf1.lh']], ['neu', 'white', ['PN', 'gf1.ln']], ['load', 'black', ['gf1.oh', 'out1.h']], ['loadn', 'white', ['gf1.on', 'out1.n']]],
      checks: [
        { label: 'Both receptacles test CORRECT', set: {}, expect: { gf1: 'correct', out1: 'correct' } },
        { label: 'TEST pressed: GFCI and downstream outlet dead', set: { 'gf1:trip': true }, expect: { gf1: 'open-hot', out1: 'open-hot' } }
      ]
    },
    {
      key: 'gfci2', title: 'GFCI + two protected outlets', level: 'Pro', breaker: 20,
      brief: 'One GFCI protects a whole kitchen counter: LOAD feeds two more outlets in a row.',
      devices: [{ id: 'gf1', type: 'gfci', label: 'GFCI' }, { id: 'out1', type: 'outlet', label: 'Protected 1' }, { id: 'out2', type: 'outlet', label: 'Protected 2' }],
      nets: [['line', 'black', ['PL', 'gf1.lh']], ['neu', 'white', ['PN', 'gf1.ln']], ['load', 'black', ['gf1.oh', 'out1.h', 'out2.h']], ['loadn', 'white', ['gf1.on', 'out1.n', 'out2.n']]],
      checks: [
        { label: 'All three test CORRECT', set: {}, expect: { gf1: 'correct', out1: 'correct', out2: 'correct' } },
        { label: 'TEST pressed: all three dead', set: { 'gf1:trip': true }, expect: { gf1: 'open-hot', out1: 'open-hot', out2: 'open-hot' } }
      ]
    },
    {
      key: 'threewayout', title: '3-way + receptacle', level: 'Pro', breaker: 20,
      brief: 'Stair light on 3-way switches plus an always-hot receptacle on the landing.',
      devices: [L('lamp1', 'Stair light'), { id: 'sw1', type: 'switch3', label: 'Bottom 3-way' }, { id: 'sw2', type: 'switch3', label: 'Top 3-way' }, { id: 'out1', type: 'outlet', label: 'Landing outlet' }],
      nets: [['line', 'black', ['PL', 'out1.h', 'sw1.com']], ['trav', 'red', ['sw1.t1', 'sw2.t1']], ['trav', 'black', ['sw1.t2', 'sw2.t2']], ['sw', 'red', ['sw2.com', 'lamp1.L']], ['neu', 'white', ['PN', 'out1.n', 'lamp1.N']]],
      checks: [
        { label: 'Both UP: light ON, outlet CORRECT', set: { sw1: true, sw2: true }, expect: { lamp1: true, out1: 'correct' } },
        { label: 'One flipped: light OFF, outlet live', set: { sw1: false, sw2: true }, expect: { lamp1: false, out1: 'correct' } },
        { label: 'Both DOWN: light ON', set: { sw1: false, sw2: false }, expect: { lamp1: true } }
      ]
    },
    {
      key: 'twolampsout', title: 'Two lights + receptacle', level: 'Intermediate', breaker: 20,
      brief: 'Living room: one switch runs two ceiling lights, and a receptacle stays always hot.',
      devices: [L('lamp1', 'Light 1'), L('lamp2', 'Light 2'), { id: 'sw1', type: 'switch', label: 'Wall switch' }, { id: 'out1', type: 'outlet', label: 'Receptacle' }],
      nets: [['line', 'black', ['PL', 'out1.h', 'sw1.s1']], ['sw', 'red', ['sw1.s2', 'lamp1.L', 'lamp2.L']], ['neu', 'white', ['PN', 'out1.n', 'lamp1.N', 'lamp2.N']]],
      checks: [
        { label: 'Switch ON: both lights on, outlet CORRECT', set: { sw1: true }, expect: { lamp1: true, lamp2: true, out1: 'correct' } },
        { label: 'Switch OFF: lights off, outlet live', set: { sw1: false }, expect: { lamp1: false, lamp2: false, out1: 'correct' } }
      ]
    }
  ];

  /* ------------------------------ layouts ------------------------------- */
  var LAYOUTS = {
    J: { name: 'Junction box', short: 'Junction box', splice: 'all', route: 'box',
      text: 'Splice everything in the octagon junction box: every conductor runs from its screw to a wire nut.' },
    S: { name: '4-inch square box', short: 'Square box', splice: 'need', route: 'any',
      text: 'Use the 4-inch square box only where it is needed: join conductors under a nut where three or more meet, and run a plain two-point connection straight screw to screw.' },
    L: { name: 'Switch loop (2 boxes)', short: 'Switch loop', splice: 'need', route: 'any',
      text: 'Two boxes: power arrives at the ceiling box and a switch loop drops to the switch box. Splice only where three or more conductors meet, and bond BOTH metal boxes.' },
    D: { name: 'Surface conduit (no box)', short: 'Surface conduit', splice: 'none', route: 'any',
      text: 'No junction box: surface conduit runs device to device. Feed through using the second screw pair on receptacles and home-run every ground to the ground bar.' }
  };
  var LAYOUT_ORDER = ['J', 'S', 'L', 'D'];
  var WALL_SLOTS = { 1: [22], 2: [22, 262], 3: [8, 142, 262] };
  var CEIL_SLOTS = { 1: [236], 2: [196, 284], 3: [150, 222, 294] };

  function isCeil(t) { return t === 'lamp' || t === 'fan'; }
  function isRecep(t) { return t === 'outlet' || t === 'gfci'; }

  function placeDevices(c) {
    var ceil = c.devices.filter(function (d) { return isCeil(d.type); });
    var wall = c.devices.filter(function (d) { return !isCeil(d.type); });
    // switches on the left, receptacles to the right
    wall.sort(function (a, b) { return (isRecep(a.type) ? 1 : 0) - (isRecep(b.type) ? 1 : 0); });
    if (wall.length > 3 || ceil.length > 3) return null;
    var out = [];
    ceil.forEach(function (d, i) { out.push({ id: d.id, type: d.type, label: d.label, x: CEIL_SLOTS[ceil.length][i], y: 8, zone: 'ceil' }); });
    var slots = WALL_SLOTS[wall.length] || [];
    if (wall.length === 1 && isRecep(wall[0].type)) slots = [262];
    if (wall.length === 2 && wall.every(function (d) { return isRecep(d.type); })) slots = [142, 262];
    wall.forEach(function (d, i) { out.push({ id: d.id, type: d.type, label: d.label, x: slots[i], y: 432, zone: 'wall' }); });
    // keep the circuit's own order (ceiling first) for a stable job sheet
    return c.devices.map(function (d) { return out.filter(function (o) { return o.id === d.id; })[0]; });
  }

  function boxesFor(layout) {
    if (layout === 'J') return [{ id: 'jb', type: 'oct', cx: 238, cy: 302 }];
    if (layout === 'S') return [{ id: 'jb', type: 'sq', cx: 238, cy: 302 }];
    if (layout === 'L') return [{ id: 'cb', type: 'octs', cx: 252, cy: 196 }, { id: 'sb', type: 'gang', cx: 252, cy: 372 }];
    return [];
  }

  /* ----------------------------- realisation ---------------------------- */
  function Fail(msg) { this.message = msg; }

  // nets: [[role, color, members]], returns { wires:[[a,b,color,role]] }
  function realise(c, layout, devices, nets) {
    var lay = LAYOUTS[layout];
    var boxes = boxesFor(layout);
    var devById = {};
    devices.forEach(function (d) { devById[d.id] = d; });
    var nb = 0, gb = 0;
    function bar(kind) {
      if (kind === 'N') { if (++nb > 4) throw new Fail('neutral bar full'); return 'panel.nb' + nb; }
      if (++gb > 4) throw new Fail('ground bar full'); return 'panel.gb' + gb;
    }
    var wires = [];
    function wire(a, b, color, role) { wires.push([a, b, color, role]); }

    // add ground net
    var allNets = nets.map(function (n) { return { role: n[0], color: n[1], m: n[2].slice() }; });
    var gm = ['PG'];
    devices.forEach(function (d) { if (!isCeil(d.type)) gm.push(d.id + '.g'); });
    boxes.forEach(function (b) { gm.push(b.id + '.box'); });
    allNets.push({ role: 'gnd', color: 'green', m: gm });

    if (layout === 'D') {
      allNets.forEach(function (net) {
        if (net.role === 'gnd') {
          net.m.slice(1).forEach(function (t) { wire(bar('G'), t, 'green', 'gnd'); });
          return;
        }
        var prevOut = null;
        net.m.forEach(function (mem, i) {
          var io = chainIO(mem, i === 0, i === net.m.length - 1);
          if (prevOut) wire(prevOut, io.inT, net.color, net.role);
          prevOut = io.outT;
        });
      });
      return wires;
    }
    function chainIO(mem, first, last) {
      if (mem === 'PL') return { inT: 'panel.load', outT: 'panel.load' };
      if (mem === 'PN') { var tn = bar('N'); return { inT: tn, outT: tn }; }
      var p = mem.split('.');
      if (p[1] === 'h' || p[1] === 'n') return { inT: p[0] + '.' + p[1] + '1', outT: last ? null : p[0] + '.' + p[1] + '2' };
      if (!first && !last) throw new Fail('cannot feed through ' + mem);
      return { inT: mem, outT: mem };
    }

    // boxed layouts
    var entry = boxes[0].id;
    function boxOf(mem) {
      if (mem === 'PL' || mem === 'PN' || mem === 'PG') return entry;
      var p = mem.split('.');
      if (boxes.length === 1) return boxes[0].id;
      if (devById[p[0]]) return devById[p[0]].zone === 'wall' ? 'sb' : 'cb';
      return p[0]; // box screw
    }
    function term(mem) {
      if (mem === 'PL') return 'panel.load';
      if (mem === 'PN') return bar('N');
      if (mem === 'PG') return bar('G');
      var p = mem.split('.');
      if (p[1] === 'h' || p[1] === 'n') return p[0] + '.' + p[1] + '1';
      return mem;
    }
    var nutsLeft = {};
    boxes.forEach(function (b) { nutsLeft[b.id] = BOXT[b.type].terms.filter(function (t) { return t.kind === 'nut'; }).map(function (t) { return t.t; }); });
    function nut(boxId, role) {
      if (role === 'gnd') return boxId + '.G';
      var l = nutsLeft[boxId];
      if (!l.length) throw new Fail('out of wire nuts in ' + boxId);
      return boxId + '.' + l.shift();
    }
    allNets.forEach(function (net) {
      var groups = {}, order = [];
      net.m.forEach(function (mem) {
        var b = boxOf(mem);
        if (!groups[b]) { groups[b] = []; order.push(b); }
        groups[b].push(term(mem));
      });
      var trunkEnds = [];
      order.forEach(function (b) {
        var g = groups[b];
        var endpoints = g.length + (order.length > 1 ? 1 : 0);
        var useNut = lay.splice === 'all' || endpoints >= 3 || (net.role === 'gnd' && endpoints >= 2 && lay.splice === 'all');
        if (useNut) {
          var n = nut(b, net.role);
          g.forEach(function (t) { wire(t, n, net.color, net.role); });
          trunkEnds.push(n);
        } else if (order.length === 1) {
          if (g.length === 2) wire(g[0], g[1], net.color, net.role);
          else if (g.length > 2) throw new Fail('needs a nut');
        } else {
          trunkEnds.push(g[0]);
        }
      });
      if (order.length === 2) wire(trunkEnds[0], trunkEnds[1], net.color, net.role);
      if (order.length > 2) throw new Fail('net spans more than two boxes');
    });
    return wires;
  }

  function capOK(mission, wires) {
    var terms = WS.buildTerminals(mission);
    var cnt = {};
    for (var i = 0; i < wires.length; i++) {
      var w = wires[i];
      if (!terms.map[w[0]] || !terms.map[w[1]]) return false;
      if (w[0] === w[1]) return false;
      cnt[w[0]] = (cnt[w[0]] || 0) + 1; cnt[w[1]] = (cnt[w[1]] || 0) + 1;
    }
    for (var k in cnt) if (cnt[k] > terms.map[k].cap) return false;
    if (mission.route !== 'any') {
      for (var j = 0; j < wires.length; j++) if (terms.map[wires[j][0]].zone !== 'jbox' && terms.map[wires[j][1]].zone !== 'jbox') return false;
    }
    return true;
  }

  /* -------------------------------- whys -------------------------------- */
  function whyFor(w, names) {
    var a = names[w[0]] || w[0], b = names[w[1]] || w[1];
    var nutEnd = /nut/i.test(a) || /nut/i.test(b);
    var tail = nutEnd ? ' Twist it under the nut with the others in this splice.' : '';
    switch (w[3]) {
      case 'line': return 'LINE (always hot): black carries 120 V from the breaker side. ' + (w[0] === 'panel.load' ? 'It starts at the breaker LOAD screw.' : 'It ends on ' + b + '.') + tail;
      case 'sw': return 'Switched leg: this conductor is only live when the switch is closed, so it feeds the load and nothing else.' + tail;
      case 'trav': return 'Traveler: the switches pick one of the two travelers, so either switch can change the light.' + tail;
      case 'neu': return 'Neutral return: white brings the current back to the neutral bar. It is never switched or fused.' + tail;
      case 'load': return 'GFCI LOAD hot: everything fed from LOAD is protected and dies when the GFCI trips.' + tail;
      case 'loadn': return 'GFCI LOAD neutral: the protected outlet must return through the GFCI so it can compare hot and neutral current.' + tail;
      case 'swn': return 'This conductor routes the neutral through the switch.' + tail;
      default: return 'Equipment ground: green bonds ' + (/box/i.test(b) || /box/i.test(a) ? 'the metal box' : 'this device yoke') + ' so a fault trips the breaker instead of electrifying metal.' + tail;
    }
  }

  /* ------------------------------- faults ------------------------------- */
  function devsOf(m, pred) { return m.devices.filter(pred); }
  function swapT(wires, map) {
    return wires.map(function (w) { return [map[w[0]] || w[0], map[w[1]] || w[1], w[2], w[3]]; });
  }
  function dropFirst(wires, pred) {
    for (var i = wires.length - 1; i >= 0; i--) if (pred(wires[i])) { var c = wires.slice(); c.splice(i, 1); return c; }
    return null;
  }
  var FAULTS = [
    { key: 'rev', title: 'Reversed polarity', apply: function (m, w) {
      var o = devsOf(m, function (d) { return d.type === 'outlet'; }).pop();
      if (!o) return null;
      var map = {}; map[o.id + '.h1'] = o.id + '.n1'; map[o.id + '.n1'] = o.id + '.h1'; map[o.id + '.h2'] = o.id + '.n2'; map[o.id + '.n2'] = o.id + '.h2';
      return { wires: swapT(w, map), symptom: 'The plug-in tester at ' + o.label + ' lights the HOT / NEUTRAL REVERSED pattern. Appliances still run, so nobody noticed.' };
    } },
    { key: 'shell', title: 'Live lamp shell', apply: function (m, w) {
      var l = devsOf(m, function (d) { return d.type === 'lamp'; })[0];
      if (!l) return null;
      var map = {}; map[l.id + '.L'] = l.id + '.N'; map[l.id + '.N'] = l.id + '.L';
      return { wires: swapT(w, map), symptom: 'The light works, but the screw shell of ' + l.label + ' is live. Anyone changing the bulb can get a shock.' };
    } },
    { key: 'swneu', title: 'Switched neutral', nets: true, apply: function (m, w, c, renet) {
      var s = devsOf(m, function (d) { return d.type === 'switch' || d.type === 'dimmer'; });
      if (s.length !== 1) return null;
      var sw = s[0].id;
      var swNet = c.nets.filter(function (n) { return n[0] === 'sw' && n[2][0] === sw + '.s2'; })[0];
      if (!swNet) return null;
      var loads = swNet[2].slice(1);
      if (!loads.every(function (t) { return /\.L$/.test(t); })) return null;
      var nets = c.nets.map(function (n) {
        if (n === swNet) return ['swn', 'white', [sw + '.s2'].concat(loads.map(function (t) { return t.replace(/\.L$/, '.N'); }))];
        if (n[0] === 'line') return ['line', 'black', n[2].map(function (t) { return t === sw + '.s1' ? null : t; }).filter(Boolean).concat(loads)];
        if (n[0] === 'neu') return ['neu', 'white', n[2].filter(function (t) { return loads.map(function (x) { return x.replace(/\.L$/, '.N'); }).indexOf(t) < 0; }).concat([sw + '.s1'])];
        return n;
      });
      var ww = renet(nets);
      if (!ww) return null;
      return { wires: ww, symptom: s[0].label + ' turns the light on and off, but a tester shows the lamp socket is still live with it OFF.' };
    } },
    { key: 'noground', title: 'Missing ground', apply: function (m, w) {
      var d = devsOf(m, function (x) { return !isCeil(x.type); }).pop();
      if (!d) return null;
      var ww = dropFirst(w, function (x) { return x[0] === d.id + '.g' || x[1] === d.id + '.g'; });
      return ww && { wires: ww, symptom: 'The inspector found ' + d.label + ' with nothing on its green ground screw.' + (isRecep(d.type) ? ' The tester shows OPEN GROUND.' : '') };
    } },
    { key: 'nobond', title: 'Unbonded metal box', apply: function (m, w) {
      if (!m.boxes || !m.boxes.length) return null;
      var b = m.boxes[m.boxes.length - 1];
      var ww = dropFirst(w, function (x) { return x[0] === b.id + '.box' || x[1] === b.id + '.box'; });
      return ww && { wires: ww, symptom: 'The metal ' + BOXT[b.type].title.toLowerCase() + ' is not bonded to ground. A loose hot touching it would make the whole box live.' };
    } },
    { key: 'openn', title: 'Open neutral', apply: function (m, w) {
      var d = devsOf(m, function (x) { return isCeil(x.type) || x.type === 'outlet'; }).pop();
      if (!d) return null;
      var t = d.type === 'outlet' ? [d.id + '.n1', d.id + '.n2'] : [d.id + '.N'];
      var ww = dropFirst(w, function (x) { return t.indexOf(x[0]) >= 0 || t.indexOf(x[1]) >= 0; });
      return ww && { wires: ww, symptom: d.label + ' does not work. Your tester finds 120 V on the hot side, so the return path is broken somewhere.' };
    } },
    { key: 'openh', title: 'Dead circuit', apply: function (m, w) {
      var ww = dropFirst(w, function (x) { return x[0] === 'panel.load' || x[1] === 'panel.load'; });
      return ww && { wires: ww, symptom: 'Nothing on this circuit works, yet the breaker is ON and not tripped. Trace the line conductor from the breaker.' };
    } },
    { key: 'short', title: 'Breaker trips', apply: function (m, w) {
      var s = devsOf(m, function (d) { return d.type === 'switch' || d.type === 'dimmer'; })[0];
      if (!s) return null;
      var neuNut = null;
      w.forEach(function (x) { if (x[3] === 'neu') [x[0], x[1]].forEach(function (t) { if (/^(jb|cb|sb)\.[A-F]$/.test(t)) neuNut = neuNut || t; }); });
      var idx = -1;
      w.forEach(function (x, i) { if (idx < 0 && x[3] === 'sw' && (x[0] === s.id + '.s2' || x[1] === s.id + '.s2')) idx = i; });
      if (idx < 0) return null;
      var cnt = {};
      w.forEach(function (x) { cnt[x[0]] = (cnt[x[0]] || 0) + 1; cnt[x[1]] = (cnt[x[1]] || 0) + 1; });
      var target = neuNut && (cnt[neuNut] || 0) < 4 ? neuNut : null;
      if (!target) for (var k = 1; k <= 4; k++) if (!cnt['panel.nb' + k]) { target = 'panel.nb' + k; break; }
      if (!target) return null;
      var ww = w.slice();
      var x0 = ww[idx];
      ww[idx] = x0[0] === s.id + '.s2' ? [x0[0], target, x0[2], 'sw'] : [target, x0[1], x0[2], 'sw'];
      return { wires: ww, symptom: 'Every time ' + s.label + ' is turned ON the breaker trips. A conductor is landed where it must never go.' };
    } },
    { key: 'colour', title: 'Colour code violation', apply: function (m, w) {
      var i = -1;
      w.forEach(function (x, k) { if (i < 0 && x[2] === 'white' && /^panel\.nb/.test(x[0]) === false) i = k; });
      if (i < 0) w.forEach(function (x, k) { if (i < 0 && x[2] === 'white') i = k; });
      if (i < 0) return null;
      var ww = w.slice(); ww[i] = [w[i][0], w[i][1], 'black', w[i][3]];
      return { wires: ww, symptom: 'Everything works, but the inspector rejected the job: one conductor has the wrong insulation colour for what it does.' };
    } },
    { key: 'com', title: '3-way common swapped', apply: function (m, w) {
      var s = devsOf(m, function (d) { return d.type === 'switch3'; }).pop();
      if (!s) return null;
      var map = {}; map[s.id + '.com'] = s.id + '.t1'; map[s.id + '.t1'] = s.id + '.com';
      return { wires: swapT(w, map), symptom: 'The light only works from some switch positions. Check what landed on the COMMON (dark) screw of ' + s.label + '.' };
    } },
    { key: 'fourway', title: '4-way travelers crossed', apply: function (m, w) {
      var s = devsOf(m, function (d) { return d.type === 'switch4'; })[0];
      if (!s) return null;
      var map = {}; map[s.id + '.i2'] = s.id + '.o1'; map[s.id + '.o1'] = s.id + '.i2';
      return { wires: swapT(w, map), symptom: 'The hall light ignores the middle switch in some positions. The traveler pairs on the 4-way are mixed up: IN pair from one side, OUT pair to the other.' };
    } },
    { key: 'gangs', title: 'Gangs swapped', apply: function (m, w) {
      var s = devsOf(m, function (d) { return d.type === 'switch2'; })[0];
      if (!s) return null;
      var map = {}; map[s.id + '.l1'] = s.id + '.l2'; map[s.id + '.l2'] = s.id + '.l1';
      return { wires: swapT(w, map), symptom: 'Each rocker of the 2-gang switch controls the wrong load. The customer wants gang 1 on the first load as labelled.' };
    } },
    { key: 'gfload', title: 'GFCI fed on LOAD', apply: function (m, w) {
      var g = devsOf(m, function (d) { return d.type === 'gfci'; })[0];
      if (!g) return null;
      var map = {}; map[g.id + '.lh'] = g.id + '.oh'; map[g.id + '.oh'] = g.id + '.lh'; map[g.id + '.ln'] = g.id + '.on'; map[g.id + '.on'] = g.id + '.ln';
      return { wires: swapT(w, map), symptom: 'The GFCI face is dead and will not reset. Check which pair of terminals the supply landed on.' };
    } },
    { key: 'gfunprot', title: 'Downstream not protected', nets: true, apply: function (m, w, c, renet) {
      var g = devsOf(m, function (d) { return d.type === 'gfci'; })[0];
      var load = c.nets.filter(function (n) { return n[0] === 'load'; })[0];
      var loadn = c.nets.filter(function (n) { return n[0] === 'loadn'; })[0];
      if (!g || !load || !loadn) return null;
      var nets = c.nets.filter(function (n) { return n !== load && n !== loadn; }).map(function (n) {
        if (n[0] === 'line') return ['line', 'black', n[2].concat(load[2].slice(1))];
        if (n[0] === 'neu') return ['neu', 'white', n[2].concat(loadn[2].slice(1))];
        return n;
      });
      var ww = renet(nets);
      if (!ww) return null;
      return { wires: ww, symptom: 'Pressing TEST on the GFCI leaves the downstream outlet live, so it is not protected. Move it to the LOAD side.' };
    } }
  ];

  /* ------------------------------ generation ---------------------------- */
  var PRACTICES = [], MAP = {};
  function feasibleLayouts(c) {
    var hasCeil = c.devices.some(function (d) { return isCeil(d.type); });
    var hasWall = c.devices.some(function (d) { return !isCeil(d.type); });
    return LAYOUT_ORDER.filter(function (k) { return k !== 'L' || (hasCeil && hasWall); });
  }
  function buildFor(c, layout, nets) {
    var devices = placeDevices(c);
    if (!devices) return null;
    var lay = LAYOUTS[layout];
    var m = { devices: devices, boxes: boxesFor(layout), route: lay.route, breaker: c.breaker };
    var wires;
    try { wires = realise(c, layout, devices, nets || c.nets); } catch (e) { if (e instanceof Fail) return null; throw e; }
    if (!capOK(m, wires)) return null;
    return { m: m, wires: wires };
  }
  function finish(p, wires) {
    p.solution = wires.map(function (w) { return [w[0], w[1], w[2]]; });
    var terms = WS.buildTerminals(p), names = {};
    terms.order.forEach(function (t) { names[t] = terms.map[t].name; });
    p.whys = wires.map(function (w) { return whyFor(w, names); });
    return p;
  }

  CIRCUITS.forEach(function (c) {
    var lays = feasibleLayouts(c), built = {};
    lays.forEach(function (k) {
      var b = buildFor(c, k);
      if (!b) return;
      built[k] = b;
      var p = Object.assign({}, b.m, {
        id: 'p-' + c.key + '-' + k, circuit: c.key, layout: k, category: 'build',
        title: c.title, level: c.level, checks: c.checks,
        brief: c.brief + ' ' + LAYOUTS[k].text
      });
      PRACTICES.push(finish(p, b.wires));
    });
    var okLays = Object.keys(built);
    var fi = 0;
    FAULTS.forEach(function (f) {
      // rotate troubleshooting jobs across the enclosures this circuit supports
      for (var t = 0; t < okLays.length; t++) {
        var k = okLays[(fi + t) % okLays.length];
        var b = built[k];
        var base = Object.assign({ id: 'tmp', title: c.title }, b.m);
        var res = f.apply(base, b.wires, c, function (nets) { var r = buildFor(c, k, nets); return r ? r.wires : null; });
        if (!res || !res.wires) continue;
        if (!capOK(b.m, res.wires)) continue;
        var p = Object.assign({}, b.m, {
          id: 'f-' + c.key + '-' + f.key, circuit: c.key, layout: k, category: 'fix', fault: f.key,
          title: f.title + ': ' + c.title.toLowerCase(), level: c.level === 'Beginner' ? 'Intermediate' : c.level, checks: c.checks,
          strict: true, symptom: res.symptom,
          start: res.wires.map(function (w) { return [w[0], w[1], w[2]]; }),
          brief: 'Service call. ' + res.symptom + ' Lock out, find the fault, fix it, then pass the inspection with no code issues. (' + LAYOUTS[k].name + '.)'
        });
        PRACTICES.push(finish(p, b.wires));
        fi++;
        break;
      }
    });
  });
  PRACTICES.forEach(function (p, i) { p.n = i + 1; MAP[p.id] = p; });
  WS.addMissions(PRACTICES);

  return {
    PRACTICES: PRACTICES, LAYOUTS: LAYOUTS, CIRCUITS: CIRCUITS,
    byId: function (id) { return MAP[id] || null; },
    builds: function () { return PRACTICES.filter(function (p) { return p.category === 'build'; }); },
    fixes: function () { return PRACTICES.filter(function (p) { return p.category === 'fix'; }); }
  };
});
