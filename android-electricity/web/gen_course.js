/* ============================================================================
 * ElecSim — course + guide generator (build time, Node/ESM).
 * Produces:
 *   <out>/topics.json   — curriculum: levels, lessons (theory + live circuit + quiz)
 *   <out>/guide.json    — compact reference handbook (beginner -> pro)
 * Deterministic (no randomness) so the build is reproducible. Validated by
 * test_course.js, which solves every shipped circuit with engine.js.
 * ==========================================================================*/
import { writeFileSync, mkdirSync } from 'node:fs';

const APP_VERSION = '1.0';
const APP_AUTHOR = 'Emmanuel Suah';

/* ----------------------- circuit part builders -------------------------- */
const W = (x1, y1, x2, y2, id) => ({ id, type: 'wire', ax: x1, ay: y1, bx: x2, by: y2 });
const P = (type, x1, y1, x2, y2, id, value, state) =>
  Object.assign({ id, type, ax: x1, ay: y1, bx: x2, by: y2 }, value != null ? { value } : {}, state ? { state } : {});
const G = (x, y, id) => ({ id, type: 'ground', ax: x, ay: y, bx: x, by: y });

/* series loop: components laid left->right along y=0, each in its own cell
 * (x,0)-(x+1,0); first MUST be a source. Ground at (0,0); the source keeps
 * its + terminal toward the right of the loop. */
function seriesLoop(specs) {
  const k = specs.length;
  const parts = [];
  specs.forEach((s, i) => {
    if (s.type === 'battery') parts.push(P('battery', 1, 0, 0, 0, s.id, s.value));
    else if (s.type === 'acsrc') parts.push(P('acsrc', 1, 0, 0, 0, s.id, s.value));
    else parts.push(P(s.type, i, 0, i + 1, 0, s.id, s.value, s.state));
  });
  parts.push(W(k, 0, k, 1, 'wr'));
  for (let x = 0; x < k; x++) parts.push(W(x, 1, x + 1, 1, 'wb' + x));
  parts.push(W(0, 1, 0, 0, 'wl'));
  parts.push(G(0, 0, 'g'));
  return parts;
}

/* a true parallel ladder: vertical battery at x=0, two parallel vertical
 * resistor branches at x=1 and x=2 sharing top (+V) and bottom (0 V) rails. */
function parallelLoop(r1, r2, srcValue) {
  return [
    P('battery', 0, 0, 0, 1, 'b', srcValue),   // + at (0,0), - at (0,1)
    W(0, 0, 1, 0, 'wt1'),
    W(1, 0, 2, 0, 'wt2'),
    P('resistor', 1, 0, 1, 1, 'r1', r1),
    P('resistor', 2, 0, 2, 1, 'r2', r2),
    W(2, 1, 1, 1, 'wb2'),
    W(1, 1, 0, 1, 'wb1'),
    G(0, 1, 'g')
  ];
}

/* ----------------------------- lessons ---------------------------------- */
const L = []; // lessons array
function lesson(o) { L.push(o); }

/* ---- BEGINNER ---- */
lesson({
  id: 'b1', level: 'beginner', n: 1, title: 'What is electricity?',
  summary: 'Charge, electrons and the invisible force behind every device.',
  theory: [
    { type: 'p', text: 'Electricity is the movement of *electric charge*. The charge we usually mean is carried by tiny particles called *electrons* that orbit the nucleus of every atom.' },
    { type: 'def', term: 'Charge', text: 'A property of matter measured in *coulombs (C)*. Electrons carry a negative charge; protons carry a positive one.' },
    { type: 'p', text: 'When electrons are pushed through a conductor such as copper wire, we get an *electric current*. A battery is like a pump: it pushes electrons out of one terminal and pulls them back at the other.' },
    { type: 'tip', text: 'Think of electricity like water in a pipe. The battery is the pump, the wire is the pipe, and the electrons are the water.' },
    { type: 'list', items: ['A *circuit* is a closed loop the charge can travel around.', 'If the loop is broken, the current stops.', 'Electrons flow from the negative terminal, through the circuit, to the positive terminal.'] }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('resistor', 1, 0, 2, 0, 'r', 220), P('led', 2, 0, 3, 0, 'd'), W(3, 0, 3, 1, 'w1'), W(3, 1, 2, 1, 'w2a'), W(2, 1, 1, 1, 'w2b'), W(1, 1, 0, 1, 'w2c'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'What particle actually moves through a wire to make current?', options: ['Protons', 'Electrons', 'Neutrons', 'Photons'], answer: 1, explain: 'Electrons (negative charge) are the mobile carriers in metal wires.' },
    { q: 'A battery acts like a...', options: ['Pump for charge', 'Resistor', 'Light bulb', 'Fuse'], answer: 0, explain: 'It pushes charge around the loop, like a water pump.' },
    { q: 'If the loop is broken, the current...', options: ['Gets stronger', 'Stops', 'Reverses', 'Doubles'], answer: 1, explain: 'Current needs a closed path; break it and flow stops.' }
  ]
});
lesson({
  id: 'b2', level: 'beginner', n: 2, title: 'Voltage (potential difference)',
  summary: 'The "electrical pressure" that pushes current around.',
  theory: [
    { type: 'def', term: 'Voltage', text: 'The difference in *electric potential* between two points, measured in *volts (V)*. It is the push that drives current.' },
    { type: 'p', text: 'Voltage is always measured *between two points*. A 9 V battery means its two terminals differ by 9 volts of electrical pressure.' },
    { type: 'eq', text: 'V = W / Q   (energy per unit charge)' },
    { type: 'tip', text: 'A voltmeter measures voltage. It is connected *across* (in parallel with) the part you are measuring.' },
    { type: 'p', text: 'Higher voltage = more push = potentially more current, if the path lets it flow.' }
  ],
  circuit: { parts: [W(1, 1, 1, 0, 'vt1'), P('voltmeter', 1, 0, 2, 0, 'vm'), W(2, 0, 2, 1, 'vt2'), P('battery', 1, 1, 0, 1, 'b', 9), P('resistor', 1, 1, 2, 1, 'r', 100), W(2, 1, 2, 2, 'w1'), W(2, 2, 1, 2, 'w2a'), W(1, 2, 0, 2, 'w2b'), W(0, 2, 0, 1, 'w3'), G(0, 1, 'g')] },
  quiz: [
    { q: 'Voltage is measured in...', options: ['Amperes', 'Volts', 'Ohms', 'Watts'], answer: 1, explain: 'The volt (V) is the unit of potential difference.' },
    { q: 'A voltmeter is connected...', options: ['In series', 'Across the part (parallel)', 'Inside the battery', 'To ground only'], answer: 1, explain: 'It must see the same two points as the component.' },
    { q: 'Voltage is best described as...', options: ['The flow of charge', 'Electrical pressure', 'A type of wire', 'A unit of power'], answer: 1, explain: 'It is the push that drives current.' }
  ]
});
lesson({
  id: 'b3', level: 'beginner', n: 3, title: 'Current (amperes)',
  summary: 'How much charge flows per second.',
  theory: [
    { type: 'def', term: 'Current', text: 'The rate of flow of charge, measured in *amperes (A)*. 1 A = 1 coulomb per second.' },
    { type: 'eq', text: 'I = Q / t' },
    { type: 'p', text: 'Current is what makes things *happen*: it heats a resistor, lights a bulb, spins a motor. More current = more electrons per second.' },
    { type: 'tip', text: 'An ammeter measures current. It is connected *in series* so all the current passes through it.' },
    { type: 'p', text: 'In this circuit, open the switch and watch the current drop to zero — proving current needs a closed loop.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('switch', 1, 0, 2, 0, 's', null, 'closed'), P('resistor', 2, 0, 3, 0, 'r', 100), P('ammeter', 3, 0, 4, 0, 'am'), W(4, 0, 4, 1, 'w1'), W(4, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Current is measured in...', options: ['Volts', 'Amperes', 'Ohms', 'Joules'], answer: 1, explain: 'The ampere (A) is the unit of current.' },
    { q: 'To measure current you place an ammeter...', options: ['In parallel', 'In series', 'Across the battery', 'Nowhere'], answer: 1, explain: 'All the current must pass through it.' },
    { q: 'Open the switch in the sim. The current becomes...', options: ['Maximum', 'Zero', 'Negative', 'Unchanged'], answer: 1, explain: 'A broken loop stops all current.' }
  ]
});
lesson({
  id: 'b4', level: 'beginner', n: 4, title: 'Resistance (ohms)',
  summary: 'What resists the flow of current.',
  theory: [
    { type: 'def', term: 'Resistance', text: 'How strongly a component *opposes* current, measured in *ohms (Ω)*. Higher resistance = less current for the same voltage.' },
    { type: 'p', text: 'Every material resists current a little. Copper resists very little (a good conductor); rubber resists a lot (an insulator).' },
    { type: 'tip', text: 'Drag the resistor slider in the sim: as resistance rises, the current falls. This is the heart of controlling circuits.' },
    { type: 'eq', text: 'More Ω  =>  less current (at fixed voltage)' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('resistor', 1, 0, 2, 0, 'r', 1000), P('ammeter', 2, 0, 3, 0, 'am'), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Resistance is measured in...', options: ['Volts', 'Amperes', 'Ohms', 'Watts'], answer: 2, explain: 'The ohm (Ω) is the unit of resistance.' },
    { q: 'A material that resists almost nothing is a...', options: ['Conductor', 'Insulator', 'Resistor', 'Battery'], answer: 0, explain: 'Copper and aluminium are good conductors.' },
    { q: 'If you raise a resistor value while voltage stays fixed, current...', options: ['Rises', 'Falls', 'Stays the same', 'Reverses'], answer: 1, explain: 'I = V / R, so larger R means smaller I.' }
  ]
});
lesson({
  id: 'b5', level: 'beginner', n: 5, title: "Ohm's Law (V = I R)",
  summary: 'The single most useful equation in electronics.',
  theory: [
    { type: 'p', text: 'Ohm’s Law links the three basics. For a simple resistor, the voltage across it equals the current through it times its resistance.' },
    { type: 'eq', text: 'V = I × R     I = V / R     R = V / I' },
    { type: 'p', text: 'Memorise the triangle: cover the value you want. Cover V -> I×R. Cover I -> V/R. Cover R -> V/I.' },
    { type: 'tip', text: 'In the sim, set the battery to 9 V and the resistor to 1000 Ω. Current should read about 9 mA — exactly 9 / 1000.' },
    { type: 'def', term: 'Ohm', text: '1 Ω is the resistance that lets 1 A flow when 1 V is applied.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('resistor', 1, 0, 2, 0, 'r', 1000), P('ammeter', 2, 0, 3, 0, 'am'), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'If V = 10 V and R = 5 Ω, what is I?', options: ['0.5 A', '2 A', '15 A', '50 A'], answer: 1, explain: 'I = V/R = 10/5 = 2 A.' },
    { q: 'What does Ohm’s Law state?', options: ['V = I × R', 'V = I + R', 'I = V + R', 'R = V × I'], answer: 0, explain: 'Voltage equals current times resistance.' },
    { q: 'A 12 V battery feeds a 4 Ω resistor. Current is...', options: ['3 A', '48 A', '0.33 A', '16 A'], answer: 0, explain: 'I = 12 / 4 = 3 A.' }
  ]
});
lesson({
  id: 'b6', level: 'beginner', n: 6, title: 'Conductors & insulators',
  summary: 'Why some materials carry current and others block it.',
  theory: [
    { type: 'p', text: 'Conductors have loosely held electrons that move easily — metals like copper, silver and aluminium. Insulators hold their electrons tightly — plastic, rubber, glass, air.' },
    { type: 'list', items: ['*Conductors*: copper wire, metal chassis, the heating element in a toaster.', '*Insulators*: the plastic coating on a wire, the handle of a tool.', '*Semiconductors*: in-between (used in chips) — covered later.'] },
    { type: 'tip', text: 'Wire insulation is an insulator on purpose: it keeps current on the path you designed and away from you.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('lamp', 1, 0, 2, 0, 'l', 100), W(2, 0, 2, 1, 'w1'), W(2, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Which is a good conductor?', options: ['Plastic', 'Copper', 'Glass', 'Rubber'], answer: 1, explain: 'Copper is a metal with free electrons.' },
    { q: 'The plastic on a wire is there to...', options: ['Carry more current', 'Insulate and protect', 'Store charge', 'Cool the wire'], answer: 1, explain: 'Insulation keeps current on the conductor.' },
    { q: 'Which is an insulator?', options: ['Aluminium', 'Silver', 'Air', 'Gold'], answer: 2, explain: 'Dry air is a good insulator.' }
  ]
});
lesson({
  id: 'b7', level: 'beginner', n: 7, title: 'Switches & open circuits',
  summary: 'Controlling the flow by opening and closing the loop.',
  theory: [
    { type: 'p', text: 'A switch is a controlled break in the circuit. *Closed* = conducting (current flows). *Open* = broken (no current).' },
    { type: 'p', text: 'Every light switch in your home is exactly this: it opens or closes the loop to a lamp.' },
    { type: 'tip', text: 'Toggle the switch in the sim and watch the lamp and current respond instantly.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('switch', 1, 0, 2, 0, 's', null, 'closed'), P('lamp', 2, 0, 3, 0, 'l', 100), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'A closed switch...', options: ['Blocks current', 'Conducts current', 'Stores energy', 'Doubles voltage'], answer: 1, explain: 'Closed = the loop is complete.' },
    { q: 'An open switch creates an...', options: ['Open circuit', 'Short circuit', 'Battery', 'Resistor'], answer: 0, explain: 'No closed path means no current.' },
    { q: 'In the sim, opening the switch makes the lamp...', options: ['Brighter', 'Go out', 'Change colour', 'Spin'], answer: 1, explain: 'No current, no light.' }
  ]
});
lesson({
  id: 'b8', level: 'beginner', n: 8, title: 'Series circuits',
  summary: 'Components lined up in a single path.',
  theory: [
    { type: 'p', text: 'In a *series* circuit the same current passes through every component, one after another. The total resistance is the sum of all resistances.' },
    { type: 'eq', text: 'R_total = R1 + R2 + R3 ...' },
    { type: 'p', text: 'Because current is shared, if one bulb in a series string fails open, the whole string goes dark.' },
    { type: 'tip', text: 'In the sim, each resistor drops part of the battery voltage. The drops add up to the full 9 V.' }
  ],
  circuit: { parts: seriesLoop([{ type: 'battery', id: 'b', value: 9 }, { type: 'resistor', id: 'r1', value: 100 }, { type: 'resistor', id: 'r2', value: 200 }, { type: 'ammeter', id: 'am' }]) },
  quiz: [
    { q: 'In series, the current through each part is...', options: ['Different', 'The same', 'Zero', 'Doubled'], answer: 1, explain: 'One path, so current is identical everywhere.' },
    { q: 'Two 100 Ω resistors in series give...', options: ['50 Ω', '100 Ω', '200 Ω', '20 Ω'], answer: 2, explain: 'Series resistances add: 100+100 = 200 Ω.' },
    { q: 'If one bulb in a series string burns out open, the others...', options: ['Stay on', 'Go out too', 'Get brighter', 'Explode'], answer: 1, explain: 'The single path is broken.' }
  ]
});
lesson({
  id: 'b9', level: 'beginner', n: 9, title: 'Parallel circuits',
  summary: 'Components sharing the same two points.',
  theory: [
    { type: 'p', text: 'In a *parallel* circuit each component connects across the *same* two points (the battery terminals). Each gets the full battery voltage.' },
    { type: 'p', text: 'Branches split the current. Total current is the sum of branch currents, and total resistance is *less* than the smallest branch.' },
    { type: 'eq', text: '1 / R_total = 1/R1 + 1/R2 + ...' },
    { type: 'tip', text: 'In the sim both resistors read the same voltage drop (the battery voltage) but split the current between them.' }
  ],
  circuit: { parts: parallelLoop(100, 200, 9) },
  quiz: [
    { q: 'In parallel, each branch gets...', options: ['A share of the current', 'The full battery voltage', 'Zero voltage', 'Double voltage'], answer: 1, explain: 'All branches sit across the same two terminals.' },
    { q: 'Two 200 Ω resistors in parallel give...', options: ['400 Ω', '200 Ω', '100 Ω', '50 Ω'], answer: 2, explain: '1/R = 1/200 + 1/200 = 1/100, so R = 100 Ω.' },
    { q: 'If one branch opens in parallel, the other...', options: ['Stays on', 'Goes out', 'Doubles voltage', 'Triples current'], answer: 0, explain: 'Parallel branches are independent.' }
  ]
});
lesson({
  id: 'b10', level: 'beginner', n: 10, title: 'Lamps & electric power',
  summary: 'Turning current into light and heat.',
  theory: [
    { type: 'p', text: 'A lamp is a resistor that glows when current heats its filament. The *power* it uses is the rate of energy conversion.' },
    { type: 'eq', text: 'P = V × I     also  P = I² × R  =  V² / R' },
    { type: 'p', text: 'Power is in *watts (W)*. A 60 W bulb uses energy faster than a 10 W one.' },
    { type: 'tip', text: 'In the sim the lamp brightness tracks its power. Raise the voltage and watch both current and power climb.' },
    { type: 'def', term: 'Watt', text: '1 W = 1 joule per second of energy use.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('lamp', 1, 0, 2, 0, 'l', 100), W(2, 0, 2, 1, 'w1'), W(2, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Electric power is measured in...', options: ['Volts', 'Amperes', 'Watts', 'Ohms'], answer: 2, explain: 'The watt (W) is the unit of power.' },
    { q: 'P = V × I. A 12 V, 2 A device uses...', options: ['6 W', '14 W', '24 W', '0.16 W'], answer: 2, explain: '12 × 2 = 24 W.' },
    { q: 'Brighter lamp = ... power.', options: ['Less', 'More', 'Same', 'Negative'], answer: 1, explain: 'Brightness follows the power dissipated.' }
  ]
});

/* ---- INTERMEDIATE ---- */
lesson({
  id: 'i1', level: 'intermediate', n: 11, title: 'Power & energy (kWh)',
  summary: 'How your electricity bill is calculated.',
  theory: [
    { type: 'p', text: 'Energy is power used over time. Your utility bills *kilowatt-hours (kWh)*: run a 1000 W (1 kW) device for 1 hour = 1 kWh.' },
    { type: 'eq', text: 'Energy = Power × time      E (kWh) = P(kW) × t(h)' },
    { type: 'tip', text: 'In the sim the lamp shows its power in watts. Imagine it running for an hour — that is its kWh per hour.' },
    { type: 'p', text: 'A 10 W LED and a 60 W bulb give similar light, but the LED uses one sixth the energy.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 12), P('lamp', 1, 0, 2, 0, 'l', 50), P('ammeter', 2, 0, 3, 0, 'am'), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'A 1000 W heater on for 3 hours uses...', options: ['300 Wh', '3 kWh', '333 Wh', '1000 kWh'], answer: 1, explain: '1 kW × 3 h = 3 kWh.' },
    { q: 'Energy = ...', options: ['Power / time', 'Power × time', 'Power + time', 'Power − time'], answer: 1, explain: 'Energy is power integrated over time.' },
    { q: 'Which uses less energy for the same light?', options: ['60 W bulb', '10 W LED', 'They are equal', 'A motor'], answer: 1, explain: 'Lower wattage = less energy per hour.' }
  ]
});
lesson({
  id: 'i2', level: 'intermediate', n: 12, title: "Kirchhoff's Current Law (KCL)",
  summary: 'Charge is conserved at every junction.',
  theory: [
    { type: 'p', text: 'Kirchhoff’s Current Law: the total current entering a junction equals the total leaving it. Charge never piles up at a node.' },
    { type: 'eq', text: 'Σ I_in = Σ I_out' },
    { type: 'p', text: 'In the parallel circuit below, the current from the battery splits into the two branches, then recombines — KCL holds at both junctions.' },
    { type: 'tip', text: 'Add the two branch ammeter readings; they equal the main source ammeter reading.' }
  ],
  circuit: { parts: [P('battery', 0, 0, 0, 1, 'b', 9), W(0, 1, 0, 2, 'wl'), P('ammeter', 0, 0, 1, 0, 'atot'), P('ammeter', 1, 0, 1, 1, 'a1'), P('resistor', 1, 1, 1, 2, 'r1', 100), W(1, 0, 2, 0, 'wt'), P('ammeter', 2, 0, 2, 1, 'a2'), P('resistor', 2, 1, 2, 2, 'r2', 200), W(2, 2, 1, 2, 'wb2'), W(1, 2, 0, 2, 'wb1'), G(0, 2, 'g')] },
  quiz: [
    { q: 'KCL says current in equals current...', options: ['Out', 'Squared', 'Lost', 'Stored'], answer: 0, explain: 'Charge is conserved at a node.' },
    { q: 'Two branches draw 2 A and 3 A from a junction. The source supplies...', options: ['1 A', '5 A', '6 A', '0.6 A'], answer: 1, explain: '2 + 3 = 5 A in equals 5 A out.' },
    { q: 'At a junction, KCL prevents charge from...', options: ['Flowing', 'Accumulating', 'Splitting', 'Reversing'], answer: 1, explain: 'Net charge at a node stays constant.' }
  ]
});
lesson({
  id: 'i3', level: 'intermediate', n: 13, title: "Kirchhoff's Voltage Law (KVL)",
  summary: 'Energy gains equal energy losses around a loop.',
  theory: [
    { type: 'p', text: 'Kirchhoff’s Voltage Law: the sum of voltage rises equals the sum of voltage drops around any closed loop. Or: the sum of all voltages around a loop is zero.' },
    { type: 'eq', text: 'Σ V_rise = Σ V_drop     (around a loop)' },
    { type: 'p', text: 'In the series circuit, the battery’s 9 V rise is balanced by the drops across R1 and R2.' },
    { type: 'tip', text: 'Add the two resistor voltage drops in the sim; they equal the battery voltage.' }
  ],
  circuit: { parts: seriesLoop([{ type: 'battery', id: 'b', value: 9 }, { type: 'resistor', id: 'r1', value: 150 }, { type: 'resistor', id: 'r2', value: 300 }]) },
  quiz: [
    { q: 'KVL states that around a loop, sum of voltages is...', options: ['Maximum', 'Zero', 'Equal to current', 'Infinite'], answer: 1, explain: 'Rises balance drops; net is zero.' },
    { q: 'A 12 V battery feeds two resistors whose drops are 4 V and...', options: ['4 V', '8 V', '16 V', '12 V'], answer: 1, explain: '4 + 8 = 12 V rise from the battery.' },
    { q: 'KVL is a statement of conservation of...', options: ['Charge', 'Energy', 'Mass', 'Power'], answer: 1, explain: 'Energy per charge is conserved around a loop.' }
  ]
});
lesson({
  id: 'i4', level: 'intermediate', n: 14, title: 'Voltage divider',
  summary: 'Splitting a voltage with two resistors.',
  theory: [
    { type: 'p', text: 'Two resistors in series split the input voltage in proportion to their values. The tap between them gives a lower voltage.' },
    { type: 'eq', text: 'V_out = V_in × R2 / (R1 + R2)' },
    { type: 'p', text: 'This is how radios and sensors make a reference voltage from a single supply. Swap the ratio and you change the output.' },
    { type: 'tip', text: 'In the sim, the voltmeter reads the tap voltage. Make R2 larger and the tap rises toward the battery voltage.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('resistor', 1, 0, 2, 0, 'r1', 100), P('resistor', 2, 0, 3, 0, 'r2', 200), P('voltmeter', 2, 0, 2, 1, 'vm'), G(2, 1, 'g2'), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'In a divider, V_out depends on...', options: ['The ratio of the resistors', 'The battery colour', 'Wire length', 'Temperature only'], answer: 0, explain: 'V_out = Vin·R2/(R1+R2).' },
    { q: 'Vin=10V, R1=100Ω, R2=300Ω. V_out =', options: ['2.5 V', '7.5 V', '10 V', '3.3 V'], answer: 1, explain: '10 × 300/400 = 7.5 V.' },
    { q: 'Making R2 much larger than R1 pushes V_out toward...', options: ['0 V', 'Vin', 'Negative', 'Half'], answer: 1, explain: 'R2 dominates the ratio.' }
  ]
});
lesson({
  id: 'i5', level: 'intermediate', n: 15, title: 'Series–parallel combos',
  summary: 'Mixing the two connection styles.',
  theory: [
    { type: 'p', text: 'Real circuits blend series and parallel. Solve them step by step: replace parallel groups with one equivalent resistor, then treat the result as series.' },
    { type: 'eq', text: 'R_eq(parallel) then add series parts' },
    { type: 'p', text: 'This "reduce the network" method works for any resistor network the simulator solves instantly.' },
    { type: 'tip', text: 'The sim below shows a parallel pair in series with another resistor. Watch how current shares in the pair.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 12), P('resistor', 1, 0, 2, 0, 'r1', 100), P('resistor', 2, 0, 3, 0, 'r2', 200), P('resistor', 3, 0, 4, 0, 'r3', 300), W(2, 0, 2, 1, 'wv'), P('resistor', 2, 1, 4, 1, 'r4', 200), W(4, 0, 4, 1, 'wh'), W(4, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'To simplify a network you first...', options: ['Add all resistors', 'Replace parallel groups with equivalents', 'Remove the battery', 'Double everything'], answer: 1, explain: 'Reduce parallel blocks, then add series.' },
    { q: 'A 200 Ω and 200 Ω parallel pair equals...', options: ['400 Ω', '100 Ω', '200 Ω', '50 Ω'], answer: 1, explain: 'Equal parallel resistors halve: 100 Ω.' },
    { q: 'After reducing, series resistors are...', options: ['Multiplied', 'Added', 'Divided', 'Ignored'], answer: 1, explain: 'Series resistances sum.' }
  ]
});
lesson({
  id: 'i6', level: 'intermediate', n: 16, title: 'Fuses & circuit breakers',
  summary: 'Protecting wires from too much current.',
  theory: [
    { type: 'p', text: 'A fuse is a thin wire that *melts* and opens the circuit if current gets too high, preventing fires. A circuit breaker is a reusable switch that trips on overload.' },
    { type: 'p', text: 'Both protect the *wiring*, not your devices. They sit in series with the load.' },
    { type: 'tip', text: 'Conceptually, a fuse is a switch that opens by itself. Try a very low-resistance "short" in the sandbox to imagine the danger.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('switch', 1, 0, 2, 0, 's', null, 'closed'), P('lamp', 2, 0, 3, 0, 'l', 100), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'A fuse protects the...', options: ['Device', 'Wiring', 'Battery chemistry', 'User’s eyes'], answer: 1, explain: 'It stops overheating of wires.' },
    { q: 'A fuse "blows" by...', options: ['Exploding', 'Melting open', 'Flipping', 'Charging'], answer: 1, explain: 'Excess current heats the link until it opens.' },
    { q: 'A circuit breaker differs because it is...', options: ['Cheaper', 'Reusable', 'Made of glass', 'Always on'], answer: 1, explain: 'It can be reset after tripping.' }
  ]
});
lesson({
  id: 'i7', level: 'intermediate', n: 17, title: 'Capacitors',
  summary: 'Components that store charge.',
  theory: [
    { type: 'p', text: 'A capacitor stores energy in an electric field between two plates. In DC it charges once, then blocks further current (acts open). In AC it continuously charges and discharges.' },
    { type: 'eq', text: 'Q = C × V      (charge = capacitance × voltage)' },
    { type: 'def', term: 'Farad (F)', text: 'The unit of capacitance. Typical capacitors are microfarads (µF) or smaller.' },
    { type: 'tip', text: 'In steady DC the capacitor holds the full supply voltage across its plates (check the voltmeter!) while steady current drops to zero. Switch to AC in the advanced lessons to see it pass alternating current.' }
  ],
  circuit: { parts: [W(2, 1, 2, 0, 'vt1'), P('voltmeter', 2, 0, 3, 0, 'vm'), W(3, 0, 3, 1, 'vt2'), P('battery', 1, 1, 0, 1, 'b', 9), P('resistor', 1, 1, 2, 1, 'r', 1000), P('capacitor', 2, 1, 3, 1, 'c', 1e-5), W(3, 1, 3, 2, 'w1'), W(3, 2, 0, 2, 'w2'), W(0, 2, 0, 1, 'w3'), G(0, 1, 'g')] },
  quiz: [
    { q: 'A capacitor stores energy in a(n)...', options: ['Magnetic field', 'Electric field', 'Spring', 'Battery'], answer: 1, explain: 'Between its plates, as separated charge.' },
    { q: 'In steady DC, a capacitor acts like a(n)...', options: ['Short', 'Open circuit', 'Resistor', 'Battery'], answer: 1, explain: 'Once charged, no more DC current flows.' },
    { q: 'Capacitance is measured in...', options: ['Ohms', 'Farads', 'Volts', 'Amperes'], answer: 1, explain: 'The farad (F).' }
  ]
});
lesson({
  id: 'i8', level: 'intermediate', n: 18, title: 'Inductors',
  summary: 'Coils that resist changes in current.',
  theory: [
    { type: 'p', text: 'An inductor is a coil of wire. Current through it makes a magnetic field, and it *resists changes* in current — it opposes sudden starts and stops.' },
    { type: 'eq', text: 'V = L × dI/dt' },
    { type: 'def', term: 'Henry (H)', text: 'The unit of inductance. In DC steady state an inductor behaves like a short wire.' },
    { type: 'p', text: 'Inductors are the magnetic cousins of capacitors; together they tune and filter AC circuits.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('resistor', 1, 0, 2, 0, 'r', 100), P('inductor', 2, 0, 3, 0, 'l', 0.05), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'An inductor stores energy in a...', options: ['Electric field', 'Magnetic field', 'Heat', 'Light'], answer: 1, explain: 'From the current’s magnetic field.' },
    { q: 'In DC steady state an inductor behaves like a...', options: ['Short', 'Open', 'Capacitor', 'Resistor'], answer: 0, explain: 'No changing current, so no induced voltage.' },
    { q: 'Inductance is measured in...', options: ['Farads', 'Henries', 'Ohms', 'Volts'], answer: 1, explain: 'The henry (H).' }
  ]
});
lesson({
  id: 'i9', level: 'intermediate', n: 19, title: 'Magnetism & electromagnets',
  summary: 'Electric current makes magnetism.',
  theory: [
    { type: 'p', text: 'Whenever current flows, a magnetic field appears around the wire. Coil the wire and you get an *electromagnet* whose strength grows with current and number of turns.' },
    { type: 'p', text: 'This is the principle behind motors, speakers, relays and transformers.' },
    { type: 'list', items: ['Straight wire: circular field.', 'Coil (solenoid): strong uniform field inside.', 'More turns or more current = stronger magnet.'] },
    { type: 'tip', text: 'This is why the inductor lesson matters: the coil’s field is exactly what stores its energy.' }
  ],
  circuit: null,
  quiz: [
    { q: 'A magnetic field appears when...', options: ['A wire is heated', 'Current flows', 'A battery is dead', 'A switch is open'], answer: 1, explain: 'Moving charge creates magnetism.' },
    { q: 'An electromagnet’s strength grows with...', options: ['Fewer turns', 'More turns and more current', 'Shorter wire only', 'Lower voltage only'], answer: 1, explain: 'Both turns and current increase the field.' },
    { q: 'Coiling a wire into a solenoid makes the field...', options: ['Disappear', 'Stronger and uniform inside', 'Reverse', 'Weaker'], answer: 1, explain: 'The turns reinforce each other.' }
  ]
});
lesson({
  id: 'i10', level: 'intermediate', n: 20, title: 'Relays',
  summary: 'Using a small current to switch a big one.',
  theory: [
    { type: 'p', text: 'A relay is an electromagnet that, when energised, moves a contact to close a separate circuit. A tiny control current can thus switch a large load safely.' },
    { type: 'p', text: 'Relays isolate the control side from the power side — common in cars, industrial controls and home automation.' },
    { type: 'tip', text: 'Conceptually it is a switch whose handle is pulled by an electromagnet instead of your finger.' }
  ],
  circuit: null,
  quiz: [
    { q: 'A relay uses an electromagnet to...', options: ['Store charge', 'Move a contact and switch another circuit', 'Make light', 'Measure current'], answer: 1, explain: 'It mechanically switches a separate load.' },
    { q: 'The main benefit of a relay is...', options: ['Isolation and switching big loads with small signals', 'Free energy', 'Higher voltage', 'Less heat'], answer: 0, explain: 'Control and power sides are separated.' },
    { q: 'The control side of a relay is the...', options: ['Electromagnet coil', 'Output contact', 'Battery only', 'Ground'], answer: 0, explain: 'Energising the coil actuates the contact.' }
  ]
});
lesson({
  id: 'i11', level: 'intermediate', n: 21, title: 'Diodes',
  summary: 'One-way valves for current.',
  theory: [
    { type: 'p', text: 'A diode conducts current in *one direction only*: from its anode to its cathode. Reverse the voltage and it blocks (ideally).' },
    { type: 'p', text: 'This makes diodes perfect for *rectification* — turning AC into pulsing DC — and for protecting circuits from reversed batteries.' },
    { type: 'tip', text: 'In the sim, flip the battery. Forward, current flows; reversed, the diode blocks it and current drops to ~zero.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 9), P('resistor', 1, 0, 2, 0, 'r', 100), P('diode', 2, 0, 3, 0, 'd'), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'A diode conducts from...', options: ['Cathode to anode', 'Anode to cathode', 'Both ways', 'Neither'], answer: 1, explain: 'Forward bias is anode -> cathode.' },
    { q: 'Reversed, an ideal diode...', options: ['Conducts more', 'Blocks current', 'Explodes', 'Doubles voltage'], answer: 1, explain: 'It acts as an open in reverse.' },
    { q: 'Diodes are used for...', options: ['Rectification', 'Storing charge', 'Making sound', 'Cooling'], answer: 0, explain: 'Converting AC toward DC.' }
  ]
});
lesson({
  id: 'i12', level: 'intermediate', n: 22, title: 'LEDs',
  summary: 'Diodes that emit light.',
  theory: [
    { type: 'p', text: 'A Light Emitting Diode is a diode that glows when forward biased. Like all diodes it is one-way, and it needs a *current-limiting resistor* or it burns out.' },
    { type: 'eq', text: 'R_limit = (V_supply − V_led) / I_led' },
    { type: 'tip', text: 'In the sim the LED lights only when forward biased and the resistor keeps current sane. Reverse the battery and it stays dark.' }
  ],
  circuit: { parts: [P('battery', 1, 0, 0, 0, 'b', 5), P('resistor', 1, 0, 2, 0, 'r', 220), P('led', 2, 0, 3, 0, 'd'), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'An LED is a diode that...', options: ['Stores energy', 'Emits light when forward biased', 'Blocks both ways', 'Amplifies'], answer: 1, explain: 'Light Emitting Diode.' },
    { q: 'An LED needs a series resistor to...', options: ['Make it brighter only', 'Limit current', 'Reverse the voltage', 'Store charge'], answer: 1, explain: 'Without it the LED draws too much current.' },
    { q: 'Reverse the battery on an LED and it...', options: ['Glows brighter', 'Stays off (blocks)', 'Changes colour', 'Melts'], answer: 1, explain: 'Diodes block reverse current.' }
  ]
});

/* ---- ADVANCED ---- */
lesson({
  id: 'a1', level: 'advanced', n: 23, title: 'AC vs DC',
  summary: 'Why the mains alternates.',
  theory: [
    { type: 'p', text: '*DC* (direct current) flows one way at a steady value — batteries. *AC* (alternating current) reverses direction periodically — wall outlets. AC is easy to transform to high voltage for long-distance transmission.' },
    { type: 'p', text: 'The simulator now uses phasor (complex) math to find AC voltages and currents, and the oscilloscope shows the waveforms.' },
    { type: 'tip', text: 'Switch the source below to AC and watch the electrons oscillate and the scope draw a sine wave.' }
  ],
  circuit: { parts: [P('acsrc', 1, 0, 0, 0, 'a', 10), P('resistor', 1, 0, 2, 0, 'r', 100), P('ammeter', 2, 0, 3, 0, 'am'), W(3, 0, 3, 1, 'w1'), W(3, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Wall outlets supply...', options: ['DC', 'AC', 'Neither', 'Static'], answer: 1, explain: 'Mains power alternates.' },
    { q: 'A battery supplies...', options: ['AC', 'DC', 'Both', 'None'], answer: 1, explain: 'Batteries are direct current.' },
    { q: 'AC is preferred for transmission because it can be...', options: ['Stored easily', 'Transformed to high voltage', 'Made DC', 'Reversed'], answer: 1, explain: 'Transformers step voltage up/down efficiently.' }
  ]
});
lesson({
  id: 'a2', level: 'advanced', n: 24, title: 'Sine waves & frequency',
  summary: 'Describing alternating voltage.',
  theory: [
    { type: 'p', text: 'AC voltage follows a sine wave: v(t) = V_peak × sin(2π f t). *Frequency* f is in hertz (Hz) — cycles per second. Mains is 50 or 60 Hz.' },
    { type: 'eq', text: 'v(t) = V_peak · sin(2π f t + φ)' },
    { type: 'def', term: 'Period', text: 'The time for one full cycle: T = 1 / f.' },
    { type: 'tip', text: 'In the sim, raise the frequency slider and the scope compresses — more cycles fit on screen.' }
  ],
  circuit: { parts: [P('acsrc', 1, 0, 0, 0, 'a', 12), P('resistor', 1, 0, 2, 0, 'r', 220), W(2, 0, 2, 1, 'w1'), W(2, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Frequency is measured in...', options: ['Volts', 'Hertz', 'Ohms', 'Seconds'], answer: 1, explain: 'Cycles per second = hertz.' },
    { q: 'A 50 Hz signal has a period of...', options: ['50 s', '0.02 s', '1 s', '2 s'], answer: 1, explain: 'T = 1/50 = 0.02 s.' },
    { q: 'Higher frequency means...', options: ['Fewer cycles per second', 'More cycles per second', 'DC', 'Lower voltage'], answer: 1, explain: 'Hz counts cycles each second.' }
  ]
});
lesson({
  id: 'a3', level: 'advanced', n: 25, title: 'RMS values',
  summary: 'The "DC equivalent" of AC.',
  theory: [
    { type: 'p', text: 'Because AC swings positive and negative, its average is zero. *RMS* (root-mean-square) is the equivalent DC value that delivers the same power.' },
    { type: 'eq', text: 'V_rms = V_peak / √2     (for a sine wave)' },
    { type: 'p', text: 'Mains "230 V" or "120 V" are RMS values. The actual peak is √2 times higher.' },
    { type: 'tip', text: 'The sim’s AC readings are RMS, just like a real multimeter.' }
  ],
  circuit: { parts: [W(1, 1, 1, 0, 'vt1'), P('voltmeter', 1, 0, 2, 0, 'vm'), W(2, 0, 2, 1, 'vt2'), P('acsrc', 1, 1, 0, 1, 'a', 10), P('resistor', 1, 1, 2, 1, 'r', 100), P('ammeter', 2, 1, 3, 1, 'am'), W(3, 1, 3, 2, 'w1'), W(3, 2, 0, 2, 'w2'), W(0, 2, 0, 1, 'w3'), G(0, 1, 'g')] },
  quiz: [
    { q: 'RMS is the AC value equal in power to...', options: ['Peak DC', 'A DC of the same heating effect', 'Zero', 'Double the peak'], answer: 1, explain: 'RMS matches DC heating power.' },
    { q: 'For a sine, V_rms = V_peak /', options: ['2', '√2', 'π', '½'], answer: 1, explain: 'V_rms = V_peak/√2 ≈ 0.707 V_peak.' },
    { q: 'Mains "230 V" is a(n) ... value.', options: ['Peak', 'RMS', 'Instantaneous', 'DC'], answer: 1, explain: 'Listed voltages are RMS.' }
  ]
});
lesson({
  id: 'a4', level: 'advanced', n: 26, title: 'Capacitive reactance',
  summary: 'How capacitors oppose AC.',
  theory: [
    { type: 'p', text: 'A capacitor’s opposition to AC is *capacitive reactance* Xc. It falls as frequency rises — capacitors pass high frequencies and block low ones.' },
    { type: 'eq', text: 'Xc = 1 / (2π f C)' },
    { type: 'p', text: 'In an RC circuit the current *leads* the voltage. The scope shows the current wave peaking before the voltage wave.' },
    { type: 'tip', text: 'In the sim, raise frequency and the capacitor current grows as Xc shrinks.' }
  ],
  circuit: { parts: [P('acsrc', 1, 0, 0, 0, 'a', 10), P('resistor', 1, 0, 2, 0, 'r', 100), P('capacitor', 2, 0, 3, 0, 'c', 1e-5), P('ammeter', 3, 0, 4, 0, 'am'), W(4, 0, 4, 1, 'w1'), W(4, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Capacitive reactance Xc =', options: ['2π f C', '1/(2π f C)', '1/(2π f L)', 'R × C'], answer: 1, explain: 'Xc = 1/(2π f C).' },
    { q: 'As frequency rises, Xc...', options: ['Rises', 'Falls', 'Stays fixed', 'Doubles'], answer: 1, explain: 'More cycles charge/discharge the cap faster.' },
    { q: 'In an RC circuit, current ... voltage.', options: ['Lags', 'Leads', 'Equals', 'Ignores'], answer: 1, explain: 'Capacitive current leads voltage.' }
  ]
});
lesson({
  id: 'a5', level: 'advanced', n: 27, title: 'Inductive reactance',
  summary: 'How inductors oppose AC.',
  theory: [
    { type: 'p', text: 'An inductor’s opposition to AC is *inductive reactance* XL. It grows with frequency — inductors block high frequencies and pass low ones.' },
    { type: 'eq', text: 'XL = 2π f L' },
    { type: 'p', text: 'In an RL circuit the current *lags* the voltage — the opposite phase to a capacitor.' },
    { type: 'tip', text: 'In the sim, raise frequency and the inductor current drops as XL grows.' }
  ],
  circuit: { parts: [P('acsrc', 1, 0, 0, 0, 'a', 10), P('resistor', 1, 0, 2, 0, 'r', 47), P('inductor', 2, 0, 3, 0, 'l', 0.1), P('ammeter', 3, 0, 4, 0, 'am'), W(4, 0, 4, 1, 'w1'), W(4, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Inductive reactance XL =', options: ['1/(2π f L)', '2π f L', '1/(2π f C)', 'R / L'], answer: 1, explain: 'XL = 2π f L.' },
    { q: 'As frequency rises, XL...', options: ['Falls', 'Rises', 'Vanishes', 'Stays fixed'], answer: 1, explain: 'Inductors resist fast changes.' },
    { q: 'In an RL circuit, current ... voltage.', options: ['Leads', 'Lags', 'Equals', 'Cancels'], answer: 1, explain: 'Inductive current lags voltage.' }
  ]
});
lesson({
  id: 'a6', level: 'advanced', n: 28, title: 'Impedance & phasors',
  summary: 'AC resistance is complex.',
  theory: [
    { type: 'p', text: 'In AC, resistance and reactance combine into *impedance* Z, a complex number. The phase angle tells you how much current leads or lags voltage.' },
    { type: 'eq', text: 'Z = R + jX      |Z| = √(R² + X²)' },
    { type: 'p', text: 'Phasors are arrows representing magnitude and phase; the simulator solves the whole network as complex numbers at once.' },
    { type: 'tip', text: 'The RLC sim below shows both reactances fighting: near resonance their effects cancel and current peaks.' }
  ],
  circuit: { parts: [P('acsrc', 1, 0, 0, 0, 'a', 10), P('resistor', 1, 0, 2, 0, 'r', 30), P('inductor', 2, 0, 3, 0, 'l', 0.05), P('capacitor', 3, 0, 4, 0, 'c', 1e-5), P('ammeter', 4, 0, 5, 0, 'am'), W(5, 0, 5, 1, 'w1'), W(5, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Impedance Z =', options: ['R − X', 'R + jX', 'R / X', 'R × X'], answer: 1, explain: 'Z combines resistance and reactance as a complex number.' },
    { q: '|Z| =', options: ['R + X', '√(R²+X²)', 'R×X', 'R−X'], answer: 1, explain: 'Magnitude is the Pythagorean sum.' },
    { q: 'A purely resistive load has phase angle...', options: ['90°', '0°', '45°', '180°'], answer: 1, explain: 'Current and voltage are in phase.' }
  ]
});
lesson({
  id: 'a7', level: 'advanced', n: 29, title: 'Transformers',
  summary: 'Changing voltage with magnetism.',
  theory: [
    { type: 'p', text: 'A transformer has two coils sharing a magnetic core. An AC input in the primary induces a proportional AC output in the secondary. The ratio of turns sets the voltage ratio.' },
    { type: 'eq', text: 'V_secondary / V_primary = N_secondary / N_primary' },
    { type: 'p', text: 'Step-up raises voltage (lowers current); step-down does the reverse. This is why the grid transmits at high voltage.' },
    { type: 'tip', text: 'Transformers only work with AC — they rely on a *changing* magnetic field.' }
  ],
  circuit: null,
  quiz: [
    { q: 'A transformer changes...', options: ['DC to AC', 'AC voltage level', 'Resistance', 'Frequency'], answer: 1, explain: 'By the turns ratio, for AC only.' },
    { q: 'If secondary turns double the primary, voltage...', options: ['Halves', 'Doubles', 'Stays same', 'Vanishes'], answer: 1, explain: 'V_s/V_p = N_s/N_p.' },
    { q: 'Transformers require...', options: ['DC', 'AC (changing field)', 'No core', 'A battery'], answer: 1, explain: 'A steady field induces no voltage.' }
  ]
});
lesson({
  id: 'a8', level: 'advanced', n: 30, title: 'Three-phase power',
  summary: 'How industry moves huge power.',
  theory: [
    { type: 'p', text: 'Three-phase power uses three AC waveforms, each offset by 120°. It delivers constant power and runs large motors efficiently with fewer wires.' },
    { type: 'p', text: 'Homes usually get one phase; factories use all three. The line-to-line voltage is √3 times the phase voltage.' },
    { type: 'eq', text: 'V_line = √3 × V_phase' },
    { type: 'tip', text: 'Think of three scope traces evenly spaced — that is three-phase.' }
  ],
  circuit: null,
  quiz: [
    { q: 'Three-phase uses how many offset waveforms?', options: ['One', 'Two', 'Three (120° apart)', 'Six'], answer: 2, explain: 'Three sine waves, 120° shifted.' },
    { q: 'V_line relates to V_phase by...', options: ['× 2', '× √3', '÷ 3', 'No relation'], answer: 1, explain: 'V_line = √3 × V_phase.' },
    { q: 'A key advantage of three-phase is...', options: ['Constant power delivery', 'Lower frequency', 'No wires', 'DC only'], answer: 0, explain: 'Power never drops to zero.' }
  ]
});
lesson({
  id: 'a9', level: 'advanced', n: 31, title: 'Electric motors',
  summary: 'Turning electricity into rotation.',
  theory: [
    { type: 'p', text: 'A motor uses the force between a current-carrying coil and a magnetic field (Lorentz force) to produce torque. Commutators or electronics keep the rotor turning.' },
    { type: 'eq', text: 'F = B × I × L   (force on a wire in a field)' },
    { type: 'p', text: 'DC motors use brushes and a commutator; AC motors often use rotating magnetic fields. Generators do the reverse — motion makes electricity.' },
    { type: 'tip', text: 'Every motor is also, briefly, a generator: it fights the supply with a back-EMF as it spins faster.' }
  ],
  circuit: null,
  quiz: [
    { q: 'A motor produces rotation from...', options: ['A battery’s weight', 'Force on current in a magnetic field', 'Heat', 'Light'], answer: 1, explain: 'Lorentz force on the coil.' },
    { q: 'A generator does the reverse: it makes...', options: ['Light from motion', 'Electricity from motion', 'Magnets from wire', 'Heat from cold'], answer: 1, explain: 'Motion induces voltage.' },
    { q: 'Back-EMF in a spinning motor...', options: ['Helps the supply', 'Opposes the supply', 'Is zero', 'Doubles voltage'], answer: 1, explain: 'It limits current as speed rises.' }
  ]
});
lesson({
  id: 'a10', level: 'advanced', n: 32, title: 'Transistors (BJT)',
  summary: 'The switch and amplifier behind all chips.',
  theory: [
    { type: 'p', text: 'A bipolar transistor has three terminals: base, collector, emitter. A small base current *controls* a larger collector current — it amplifies and switches.' },
    { type: 'eq', text: 'I_c ≈ β × I_b   (current gain β)' },
    { type: 'p', text: 'Used as a switch it turns a motor or LED on/off from a tiny signal; used as an amplifier it boosts audio and sensor signals.' },
    { type: 'tip', text: 'This is why diodes mattered: the transistor is built from layered semiconductor junctions.' }
  ],
  circuit: null,
  quiz: [
    { q: 'A transistor’s three terminals are...', options: ['+, −, ground', 'Base, Collector, Emitter', 'Anode, Cathode, Gate', 'Line, Load, Earth'], answer: 1, explain: 'B, C, E.' },
    { q: 'A small base current controls a larger...', options: ['Emitter current', 'Collector current', 'Magnetic field only', 'Nothing'], answer: 1, explain: 'That is the amplifying action.' },
    { q: 'As a switch, a transistor can turn a load on from a...', options: ['Large battery', 'Tiny control signal', 'Magnet', 'Capacitor'], answer: 1, explain: 'Low-power signal drives a high-power load.' }
  ]
});
lesson({
  id: 'a11', level: 'advanced', n: 33, title: 'Operational amplifiers',
  summary: 'The universal analog building block.',
  theory: [
    { type: 'p', text: 'An op-amp is a high-gain differential amplifier. With a few resistors in feedback it becomes an inverter, follower, summer or filter.' },
    { type: 'eq', text: 'V_out = A × (V+ − V−)   (then feedback sets the gain)' },
    { type: 'p', text: 'The golden rules: with negative feedback, the op-amp drives its two inputs to (nearly) the same voltage and draws no input current.' },
    { type: 'tip', text: 'Op-amps are the workhorses of sensors, audio and control systems.' }
  ],
  circuit: null,
  quiz: [
    { q: 'An op-amp amplifies the difference between its...', options: ['Two inputs', 'Supply and ground', 'Output and input', 'Case and pin'], answer: 0, explain: 'V_out = A(V+ − V−).' },
    { q: 'Negative feedback makes the inputs...', options: ['Very different', 'Nearly equal', 'Shorted to ground', 'Reversed'], answer: 1, explain: 'The golden rule with feedback.' },
    { q: 'With feedback, an op-amp can become a...', options: ['Inverter or filter', 'Battery', 'Transformer', 'Fuse'], answer: 0, explain: 'Configured by external resistors.' }
  ]
});
lesson({
  id: 'a12', level: 'advanced', n: 34, title: 'Power factor',
  summary: 'Using AC power efficiently.',
  theory: [
    { type: 'p', text: 'In AC, not all current does useful work. *Power factor* = real power / apparent power. Reactive loads (motors, inductors) shift current out of phase, wasting capacity.' },
    { type: 'eq', text: 'PF = cos(φ)      P_real = V_rms × I_rms × cos(φ)' },
    { type: 'p', text: 'Capacitors are added to "correct" power factor, bringing current back in phase and freeing up the grid.' },
    { type: 'tip', text: 'The RLC sim earlier showed phase shift in action — power factor is its practical consequence.' }
  ],
  circuit: { parts: [P('acsrc', 1, 0, 0, 0, 'a', 12), P('resistor', 1, 0, 2, 0, 'r', 47), P('inductor', 2, 0, 3, 0, 'l', 0.08), P('capacitor', 3, 0, 4, 0, 'c', 1e-5), P('ammeter', 4, 0, 5, 0, 'am'), W(5, 0, 5, 1, 'w1'), W(5, 1, 0, 1, 'w2'), W(0, 1, 0, 0, 'w3'), G(0, 0, 'g')] },
  quiz: [
    { q: 'Power factor =', options: ['V / I', 'cos(φ)', 'R / X', 'P × Q'], answer: 1, explain: 'PF = cos(phase angle).' },
    { q: 'A purely inductive load has power factor...', options: ['1', '0 (current 90° lag)', '−1', '0.5'], answer: 1, explain: 'All current is reactive.' },
    { q: 'Adding capacitors can...', options: ['Worsen PF', 'Correct (improve) PF', 'Raise frequency', 'Lower voltage'], answer: 1, explain: 'They cancel lagging inductive current.' }
  ]
});

/* --------------------------- levels ------------------------------------- */
const LEVELS = [
  { id: 'beginner', name: 'Beginner', desc: 'Charge, voltage, current, resistance and Ohm’s law — the foundation.', icon: 'zap' },
  { id: 'intermediate', name: 'Intermediate', desc: 'Power, Kirchhoff’s laws, dividers, R/C/L parts and diodes.', icon: 'layers' },
  { id: 'advanced', name: 'Advanced', desc: 'AC, reactance, impedance, transformers, motors and transistors.', icon: 'rocket' }
];

/* --------------------------- reference guide ---------------------------- */
const GUIDE = { title: 'ElecSim Reference Handbook', chapters: [
  { title: '1. Foundations', body: [
    { h: 'Charge & current' },
    { p: 'Electric charge (coulombs) is carried by electrons in wires. Current I (amperes) is charge per second: I = Q/t.' },
    { h: 'Voltage' },
    { p: 'Voltage V (volts) is electric potential difference — the push that drives current. Measured across two points.' },
    { eq: 'V = W / Q' },
    { h: 'Resistance & Ohm’s Law' },
    { p: 'Resistance R (ohms) opposes current. Ohm’s Law: V = I × R.' },
    { eq: 'I = V / R     R = V / I' },
    { bullets: ['Conductors: copper, aluminium. Insulators: plastic, glass, air.', 'A closed loop is required for current.'] }
  ] },
  { title: '2. Power & energy', body: [
    { h: 'Power' },
    { p: 'Power P (watts) is the rate of energy use. P = V × I = I²R = V²/R.' },
    { h: 'Energy & bills' },
    { p: 'Energy = Power × time. Utility metering uses kilowatt-hours: 1 kWh = 1 kW for 1 hour.' },
    { eq: 'E(kWh) = P(kW) × t(h)' }
  ] },
  { title: '3. Circuit laws', body: [
    { h: 'Kirchhoff’s Current Law (KCL)' },
    { p: 'At any node, current in equals current out (charge is conserved).' },
    { eq: 'Σ I_in = Σ I_out' },
    { h: 'Kirchhoff’s Voltage Law (KVL)' },
    { p: 'Around any loop, voltage rises equal voltage drops; the sum is zero.' },
    { eq: 'Σ V = 0  (around a loop)' },
    { h: 'Series vs parallel' },
    { bullets: ['Series: same current, R_total = R1+R2+…', 'Parallel: same voltage, 1/R_total = 1/R1 + 1/R2 + …'] }
  ] },
  { title: '4. Passive components', body: [
    { h: 'Resistors' }, { p: 'Set current; divide voltages; limit LED current.' },
    { h: 'Capacitors' }, { p: 'Store energy in an electric field, Q = C·V. Block DC, pass AC. Xc = 1/(2π f C).' },
    { h: 'Inductors' }, { p: 'Store energy in a magnetic field. Short in DC steady state. XL = 2π f L.' },
    { h: 'Diodes & LEDs' }, { p: 'Conduct one way (anode -> cathode). LEDs emit light and need a current-limiting resistor.' }
  ] },
  { title: '5. AC theory', body: [
    { h: 'Sine waves' }, { p: 'v(t) = V_peak·sin(2π f t + φ). Frequency f in Hz; period T = 1/f.' },
    { h: 'RMS' }, { p: 'RMS is the DC-equivalent heating value: V_rms = V_peak/√2 for a sine.' },
    { h: 'Impedance & phasors' }, { p: 'Z = R + jX, |Z| = √(R²+X²). Reactance shifts current phase vs voltage.' },
    { bullets: ['RC: current leads voltage.', 'RL: current lags voltage.', 'RLC near resonance: reactances cancel, current peaks.'] }
  ] },
  { title: '6. Machines & electronics', body: [
    { h: 'Transformers' }, { p: 'AC only. V_s/V_p = N_s/N_p. Step up/down by turns ratio.' },
    { h: 'Three-phase' }, { p: 'Three 120°-offset sines; V_line = √3·V_phase; constant power.' },
    { h: 'Motors & generators' }, { p: 'Force F = B·I·L turns current into torque; generators reverse it. Back-EMF limits motor current.' },
    { h: 'Transistors' }, { p: 'BJT: base current controls collector current (I_c ≈ β·I_b). Switch and amplify.' },
    { h: 'Op-amps' }, { p: 'High-gain diff amp; with feedback becomes inverter/filter/etc. PF = cos(φ).' }
  ] },
  { title: '7. Safety & practice', body: [
    { h: 'Protection' }, { p: 'Fuses and breakers protect wiring from overload by opening the circuit.' },
    { h: 'Power factor' }, { p: 'cos(φ) = real/apparent power. Capacitors correct lagging loads.' },
    { h: 'Good habits' }, { bullets: ['Never short a battery.', 'Use the right current-limiting resistor for LEDs.', 'Measure voltage in parallel, current in series.', 'Respect mains voltage — it is dangerous.'] }
  ] }
] };

/* ------------------------------- write ---------------------------------- */
function main() {
  var out = process.argv[2] || 'data';
  mkdirSync(out, { recursive: true });
  var topics = {
    version: APP_VERSION, author: APP_AUTHOR,
    levels: LEVELS,
    topics: L.map(function (t, i) { return Object.assign({ n: i + 1 }, t); })
  };
  // assign sequential n within level; gi is the global unlocking order
  var counters = {};
  topics.topics.forEach(function (t, gi) {
    counters[t.level] = (counters[t.level] || 0) + 1;
    t.n = counters[t.level];
    t.gi = gi + 1;
  });
  writeFileSync(out + '/topics.json', JSON.stringify(topics, null, 1));
  writeFileSync(out + '/guide.json', JSON.stringify(GUIDE, null, 1));
  var withCircuit = topics.topics.filter(function (t) { return t.circuit; }).length;
  console.log('gen_course: ' + topics.topics.length + ' lessons (' + withCircuit + ' with live circuits), ' + GUIDE.chapters.length + ' guide chapters -> ' + out);
}
main();
