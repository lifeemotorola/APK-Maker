/* ============================================================================
 * ElecSim — Wiring Class: guided, step-by-step lessons that teach how to
 * connect a lamp holder, a single-pole switch, a receptacle, pigtailed
 * receptacles, a 2-gang switch, multi-lamp circuits and 3-way switches.
 *
 * Each lesson = know the device (terminal anatomy) + key rules + "wire it
 * with me" on the live Wiring Workshop board (one explained conductor per
 * step, every step checked) + a short quiz + a link to practise solo.
 * `whys[i]` explains step i of the matching workshop mission solution.
 * No emoji or glyph symbols anywhere (build check).
 * ==========================================================================*/
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ElecWiringClass = api;
})(this, function () {
  'use strict';

  var LESSONS = [
    {
      id: 'c1', title: 'Safety, tools and wire colours', device: 'panel', mission: null,
      goal: 'Learn the rules every electrician follows before touching a single conductor.',
      intro: 'House wiring runs at 120 V or 230 V: enough to kill. Professionals stay safe with a fixed routine: switch the circuit off, lock it, prove it dead with a tester, then work. Every conductor has a job, and its insulation colour tells you which job it is.',
      anatomy: [
        { img: 'panel', name: 'Service panel', text: 'The MAIN breaker kills the whole house. Each branch breaker protects one circuit and trips on overloads and short circuits.' },
        { img: 'multimeter', name: 'Voltage tester', text: 'Always prove a conductor is dead before you touch it. Test the tester on a live circuit first.' },
        { img: 'wirenut', name: 'Wire and wire nuts', text: 'Twist-on wire nuts join 2 to 4 conductors inside a junction box. Strip about 19 mm (3/4 in), twist clockwise until tight.' },
        { dot: 'black', name: 'Black (or red) = HOT', text: 'Carries 120 V from the breaker. Red usually marks a switched hot or a traveler.' },
        { dot: 'white', name: 'White = NEUTRAL', text: 'The return path back to the neutral bar. Never switch it, never fuse it.' },
        { dot: 'wgreen', name: 'Green (or bare) = GROUND', text: 'Bonds every metal box and device to the ground bar so a fault trips the breaker instead of shocking you.' }
      ],
      rules: [
        'Lockout / tagout: MAIN (or the circuit breaker) OFF before touching anything, and prove it dead.',
        'Screw terminals take ONE conductor each. Join extra wires with a wire nut and a short pigtail.',
        'Wrap a conductor clockwise around a screw so tightening pulls it in, not out.',
        'Brass screw = hot, silver screw = neutral, green screw = ground.',
        'All splices live inside a covered junction box, never buried in a wall.'
      ],
      quiz: [
        { q: 'What is the first thing you do before connecting any wire?', o: ['Strip the insulation', 'Turn the breaker OFF and prove the circuit dead', 'Put on the cover plate', 'Twist the wire nut'], a: 1, why: 'Lock out the power and test it. Everything else comes after.' },
        { q: 'Which colour is the neutral conductor?', o: ['Black', 'Red', 'White', 'Green'], a: 2, why: 'White (or grey) is neutral. Black and red are hot, green or bare is ground.' },
        { q: 'You need to connect three wires together. What do you use?', o: ['Put all three under one screw', 'A wire nut in the junction box', 'Electrical tape only', 'Twist them and leave them in the wall'], a: 1, why: 'A screw takes one conductor. Splice three or more with a wire nut inside a box.' },
        { q: 'Which screw colour is for the ground wire?', o: ['Brass', 'Silver', 'Green', 'Black'], a: 2, why: 'Green screw = equipment ground.' }
      ]
    },
    {
      id: 'c2', title: 'Light bulb holder', device: 'lamp', mission: 'w0',
      goal: 'Connect a ceiling lamp holder so the bulb lights as soon as the breaker is ON.',
      intro: 'A lamp holder (batten or socket) has two terminals. The brass one feeds the small centre contact at the bottom of the socket; the silver one connects to the threaded metal shell. Getting them the right way round is a safety rule, not a preference.',
      anatomy: [
        { img: 'lamp', name: 'Lamp holder + bulb', text: 'A 100 W, 120 V bulb draws about 0.83 A and has a hot-filament resistance of about 144 ohms.' },
        { dot: 'brass', name: 'Brass screw (L)', text: 'Connects to the centre contact. Always the HOT (black) conductor.' },
        { dot: 'silver', name: 'Silver screw (N)', text: 'Connects to the screw shell you can touch while changing a bulb. Always the NEUTRAL (white).' }
      ],
      rules: [
        'Hot goes to the centre contact so the exposed shell is neutral.',
        'Without a switch, the lamp is controlled only by the breaker.',
        'Cables run panel to junction box, then box to the light.'
      ],
      whys: [
        'The breaker LOAD screw is where the protected hot leaves the panel. Black = hot. Land it in wire nut A in the junction box.',
        'From nut A, a black lead goes to the brass L screw: the centre contact at the bottom of the socket.',
        'Neutral is the return path. It starts at the neutral bar and is always white. Land it in nut B.',
        'White lands on the silver N screw: the threaded shell. Silver = neutral, every time.',
        'The ground bar feeds the green ground nut. Ground carries no current unless something goes wrong.',
        'Bond the metal box: a green pigtail from the ground nut to the green box screw, so a loose hot can never make the box live.'
      ],
      quiz: [
        { q: 'Which lamp holder screw gets the black hot wire?', o: ['Silver (N)', 'Brass (L)', 'Either one', 'Green'], a: 1, why: 'Brass L feeds the centre contact, which must be the hot.' },
        { q: 'Why must the screw shell be neutral?', o: ['It makes the bulb brighter', 'You can touch the shell while changing a bulb', 'It saves energy', 'The bulb will not fit otherwise'], a: 1, why: 'The shell is exposed when a bulb is half screwed in. Keeping it neutral prevents shocks.' },
        { q: 'A 100 W bulb on 120 V draws about...', o: ['0.08 A', '0.83 A', '8.3 A', '83 A'], a: 1, why: 'I = P / V = 100 / 120 = 0.83 A.' }
      ]
    },
    {
      id: 'c3', title: 'Single-pole switch + light', device: 'switch', mission: 'w1',
      goal: 'Control a ceiling light from a wall switch, with the switch breaking the hot.',
      intro: 'A single-pole switch is a simple break in a conductor. It has two brass screws (line in and switched out, interchangeable) and a green ground screw. The golden rule: the switch goes in the HOT leg. The neutral runs straight to the light.',
      anatomy: [
        { img: 'switch', name: 'Single-pole switch', text: 'Two positions: ON closes the contact between its brass screws, OFF opens it.' },
        { dot: 'brass', name: 'Brass screw 1 (line)', text: 'Receives the always-hot black from the breaker.' },
        { dot: 'brass', name: 'Brass screw 2 (switched)', text: 'Sends hot to the light only when the switch is ON. Often marked with a red wire.' },
        { dot: 'green', name: 'Green screw (ground)', text: 'Grounds the metal mounting strap and plate screws.' }
      ],
      rules: [
        'Switch the HOT, never the neutral: a switched neutral leaves the socket live when OFF.',
        'The neutral goes straight from the neutral bar to the lamp silver screw.',
        'Use red (or re-marked tape) for the switched hot so the next electrician knows.'
      ],
      whys: [
        'Line hot leaves the breaker LOAD screw on a black conductor and lands in nut A.',
        'From nut A, black goes down to brass screw 1 of the switch: the line side, hot all the time.',
        'Brass screw 2 is the switched side. Use RED to mark it: it is hot only when the switch is ON.',
        'Nut B carries the switched hot up to the lamp brass L screw.',
        'Neutral from the neutral bar to nut C. Notice the neutral never goes near the switch.',
        'Neutral continues straight to the lamp silver N screw.',
        'Ground bar to the green ground nut.',
        'Bond the metal junction box with a green pigtail to its ground screw.',
        'Ground the switch on its green screw so the metal strap and plate screws are safe to touch.'
      ],
      quiz: [
        { q: 'Which conductor must a light switch interrupt?', o: ['Neutral', 'Ground', 'Hot', 'Any of them'], a: 2, why: 'Switch the hot. With a switched neutral the lamp goes dark but the socket stays live.' },
        { q: 'Where does the white neutral go in a switch-and-light circuit?', o: ['To the switch', 'Straight to the lamp silver screw', 'To the green screw', 'Nowhere'], a: 1, why: 'Neutral runs straight to the light. The switch only sees hot conductors.' },
        { q: 'Why is the switched leg often red?', o: ['Red is cheaper', 'It marks a conductor that is hot only when the switch is ON', 'Red means ground', 'Red carries more current'], a: 1, why: 'Red marks the switched hot so it is never confused with the line or neutral.' }
      ]
    },
    {
      id: 'c4', title: 'Receptacle (wall outlet)', device: 'outlet', mission: 'w2',
      goal: 'Wire a duplex receptacle with correct polarity and prove it with a plug-in tester.',
      intro: 'A duplex receptacle has two brass screws, two silver screws and a green ground screw. The brass side feeds the short (narrow) slots, the silver side feeds the tall (wide) slots, and the green screw feeds the round ground hole. Break-off tabs join each pair of screws.',
      anatomy: [
        { img: 'outlet', name: 'Duplex receptacle', text: 'Two outlets on one yoke. Polarised plugs only fit one way, so wiring polarity matters.' },
        { dot: 'brass', name: 'Brass screws (H)', text: 'HOT, black. Feed the short slots.' },
        { dot: 'silver', name: 'Silver screws (N)', text: 'NEUTRAL, white. Feed the tall slots.' },
        { dot: 'green', name: 'Green screw (G)', text: 'GROUND. Feeds the half-round hole.' }
      ],
      rules: [
        'Hot to brass, neutral to silver, ground to green. Never reversed.',
        'Prove it: a 3-light plug-in tester should read CORRECT (two amber lamps).',
        'A 20 A receptacle circuit needs 12 AWG copper conductors.'
      ],
      whys: [
        'Line hot from the breaker LOAD screw into nut A on a black conductor.',
        'Black from nut A to a BRASS screw on the outlet: hot feeds the short slot.',
        'Neutral from the neutral bar to nut B, always white.',
        'White from nut B to a SILVER screw on the outlet: neutral feeds the tall slot.',
        'Ground bar to the green ground nut.',
        'Bond the metal box to the ground nut.',
        'Green from the ground nut to the outlet green screw: this is what makes the round hole a real ground.'
      ],
      quiz: [
        { q: 'The black hot conductor lands on which receptacle screw?', o: ['Silver', 'Green', 'Brass', 'Either'], a: 2, why: 'Brass = hot. It feeds the short slot.' },
        { q: 'The tester shows HOT / NEUTRAL REVERSED. What happened?', o: ['Ground is missing', 'Black is on silver and white is on brass', 'The breaker tripped', 'The tester is broken'], a: 1, why: 'Reversed polarity: swap the black and white so black is on brass.' },
        { q: 'Which slot is the neutral?', o: ['The short slot', 'The tall (wide) slot', 'The round hole', 'Both slots'], a: 1, why: 'The tall slot is neutral; the round hole is ground.' }
      ]
    },
    {
      id: 'c5', title: 'Two receptacles with pigtails', device: 'wirenut', mission: 'w7',
      goal: 'Feed two receptacles from one box using pigtail splices.',
      intro: 'When one cable has to feed several devices, professionals pigtail: they splice the incoming hot, neutral and ground under wire nuts in the box and run a short lead to each device. Every outlet then has its own connection, so one loose screw cannot kill everything downstream.',
      anatomy: [
        { img: 'wirenut', name: 'Pigtail splice', text: 'Incoming conductor plus one short lead per device, twisted together under one wire nut.' },
        { img: 'outlet', name: 'Two receptacles', text: 'Each gets its own black, white and green pigtail.' }
      ],
      rules: [
        'One wire nut per conductor group: all hots together, all neutrals together, all grounds together.',
        'Never mix a white into the hot nut or a black into the neutral nut.',
        'Count conductors: a yellow wire nut holds up to four.'
      ],
      whys: [
        'Line hot from the breaker into nut A. This nut becomes the hot splice for both outlets.',
        'First black pigtail: nut A to the brass screw of outlet 1.',
        'Second black pigtail: nut A to the brass screw of outlet 2. Nut A now joins three hots.',
        'Neutral from the neutral bar to nut B, the neutral splice.',
        'White pigtail from nut B to the silver screw of outlet 1.',
        'White pigtail from nut B to the silver screw of outlet 2.',
        'Ground bar to the green ground nut.',
        'Bond the metal box.',
        'Green pigtail to outlet 1 ground screw.',
        'Green pigtail to outlet 2 ground screw. The ground nut now holds four conductors: its limit.'
      ],
      quiz: [
        { q: 'What is a pigtail?', o: ['A loose wire in the wall', 'A short lead spliced in the box to feed one device', 'A type of breaker', 'A ground rod'], a: 1, why: 'A pigtail is a short conductor joined under a wire nut so each device has its own connection.' },
        { q: 'Why pigtail instead of looping through the outlet screws?', o: ['It uses less wire', 'One loose outlet will not cut power to the others', 'It is required for lamps only', 'It makes the breaker bigger'], a: 1, why: 'Each device hangs off the splice, so a failure at one device does not open the circuit for the rest.' },
        { q: 'Which wires go together under one wire nut?', o: ['Black with white', 'All the hots together', 'Hot with ground', 'Any two wires'], a: 1, why: 'Hots with hots, neutrals with neutrals, grounds with grounds.' }
      ]
    },
    {
      id: 'c6', title: '2-gang switch (two lights)', device: 'switch2', mission: 'w8',
      goal: 'Control two lights independently from a 2-gang switch in one box.',
      intro: 'A 2-gang (double) switch is two switches on one plate. The incoming hot lands once on the common L (COM) screw, and an internal bridge feeds both gangs. Output L1 switches the first light and output L2 switches the second. Both lights share one neutral.',
      anatomy: [
        { img: 'switch2', name: '2-gang switch', text: 'Two rockers, one plate, one line-in terminal bridged to both gangs.' },
        { dot: 'dark', name: 'L / COM screw', text: 'Line-in. The always-hot black from the breaker lands here once.' },
        { dot: 'brass', name: 'L1 screw', text: 'Switched output of gang 1 (red) to lamp 1.' },
        { dot: 'brass', name: 'L2 screw', text: 'Switched output of gang 2 (red) to lamp 2.' },
        { dot: 'green', name: 'Green screw', text: 'Ground for the metal strap.' }
      ],
      rules: [
        'The line hot lands ONCE on the common screw: no jumper needed, the bridge is inside.',
        'Each output gets its own switched leg to its own lamp.',
        'Both lamp neutrals share one neutral splice.'
      ],
      whys: [
        'Line hot from the breaker into nut A.',
        'Black from nut A to the dark L / COM screw. The internal bridge feeds both gangs from this one wire.',
        'Gang 1 output L1 sends a RED switched leg to nut B.',
        'Nut B feeds the brass L screw of lamp 1.',
        'Gang 2 output L2 sends a second RED switched leg to nut C.',
        'Nut C feeds the brass L screw of lamp 2.',
        'Neutral from the neutral bar to nut D: the shared neutral splice.',
        'White from nut D to lamp 1 silver N screw.',
        'White from nut D to lamp 2 silver N screw.',
        'Ground bar to the ground nut.',
        'Bond the metal box.',
        'Ground the 2-gang switch strap on its green screw.'
      ],
      quiz: [
        { q: 'On a 2-gang switch, where does the incoming line hot go?', o: ['On L1 and L2 separately', 'Once on the common L / COM screw', 'On the green screw', 'To the neutral bar'], a: 1, why: 'The line lands once on COM; an internal bridge feeds both gangs.' },
        { q: 'Gang 2 is OFF and gang 1 is ON. Which lamps are lit?', o: ['Both', 'Neither', 'Only lamp 1', 'Only lamp 2'], a: 2, why: 'Each gang controls its own lamp independently.' },
        { q: 'How many neutral splices do the two lamps need?', o: ['One shared neutral splice', 'Two separate neutral bars', 'None', 'One per switch gang'], a: 0, why: 'Both lamps return through one neutral splice to the neutral bar.' }
      ]
    },
    {
      id: 'c7', title: 'Two lights, one switch', device: 'lamp', mission: 'w4',
      goal: 'Wire two lamps in parallel so one switch controls both at full brightness.',
      intro: 'Household lights are always wired in PARALLEL: every lamp connects across the full 120 V. Splice both lamp L terminals to the switched leg and both N terminals to the neutral. Wire them in series by mistake and each lamp gets only half the voltage and glows dim.',
      anatomy: [
        { img: 'lamp', name: 'Two lamp holders', text: 'Each lamp sees 120 V and draws 0.83 A: 1.67 A total.' },
        { img: 'switch', name: 'One switch', text: 'Interrupts the shared switched hot.' }
      ],
      rules: [
        'Parallel = every load across full voltage. Series = loads share the voltage.',
        'Total current adds up: check it stays below the breaker rating.'
      ],
      whys: [
        'Line hot from the breaker into nut A.',
        'Black from nut A to brass screw 1 of the switch.',
        'Red switched leg from switch screw 2 to nut B.',
        'Nut B to lamp 1 brass L: first lamp on the switched leg.',
        'Nut B to lamp 2 brass L as well: both lamps share the switched hot, in parallel.',
        'Neutral from the neutral bar to nut C.',
        'Nut C to lamp 1 silver N.',
        'Nut C to lamp 2 silver N: each lamp now sits across the full 120 V.',
        'Ground bar to the ground nut.',
        'Bond the metal box.',
        'Ground the switch strap.'
      ],
      quiz: [
        { q: 'House lights are normally wired in...', o: ['Series', 'Parallel', 'Either', 'A ring only'], a: 1, why: 'Parallel, so each lamp gets the full supply voltage and works independently.' },
        { q: 'Two 100 W lamps on 120 V in parallel draw about...', o: ['0.83 A', '1.67 A', '3.3 A', '12 A'], a: 1, why: 'Currents add: 0.83 + 0.83 = 1.67 A.' },
        { q: 'If wired in series by mistake, the lamps will...', o: ['Glow dim', 'Be brighter', 'Trip the breaker', 'Work normally'], a: 0, why: 'In series each lamp gets only about half the voltage, so they glow dim.' }
      ]
    },
    {
      id: 'c8', title: 'Light + outlet on one circuit', device: 'outlet', mission: 'w3',
      goal: 'Feed a switched light and an always-hot outlet from the same circuit.',
      intro: 'A real room circuit mixes devices. The line hot is spliced so it feeds both the switch and the receptacle. The switch then sends a switched leg to the light, while the outlet stays live all the time. Neutral and ground are shared through splices.',
      anatomy: [
        { img: 'switch', name: 'Switch', text: 'Controls only the light.' },
        { img: 'outlet', name: 'Receptacle', text: 'Always hot: it takes its feed from the line splice, not from the switch.' },
        { img: 'lamp', name: 'Light', text: 'Fed by the red switched leg.' }
      ],
      rules: [
        'Feed the outlet from the LINE splice, before the switch, or it will only work when the light is on.',
        'Shared neutral splice for every load on the circuit.'
      ],
      whys: [
        'Line hot from the breaker into nut A: the line splice.',
        'Black from nut A to switch screw 1 (line side).',
        'Black from nut A to the outlet brass screw: the outlet is fed from the line, so it is always hot.',
        'Red switched leg from switch screw 2 to nut B.',
        'Nut B to the lamp brass L.',
        'Neutral from the neutral bar to nut C: the shared neutral splice.',
        'Nut C to the lamp silver N.',
        'Nut C to the outlet silver screw.',
        'Ground bar to the ground nut.',
        'Bond the metal box.',
        'Ground the switch.',
        'Ground the outlet. The ground nut now holds four conductors.'
      ],
      quiz: [
        { q: 'Why is the outlet fed from nut A and not from the switch?', o: ['So it stays live when the light is off', 'To make the light brighter', 'Because outlets need no hot', 'To save wire'], a: 0, why: 'Feeding from the line splice keeps the outlet hot all the time.' },
        { q: 'How many conductors may a yellow wire nut hold in this lesson?', o: ['1', '2', 'Up to 4', 'Unlimited'], a: 2, why: 'The workshop wire nuts are rated for up to four conductors.' },
        { q: 'The switch is OFF. Which device still has power?', o: ['The light', 'The outlet', 'Neither', 'Both'], a: 1, why: 'The outlet is on the line splice, independent of the switch.' }
      ]
    },
    {
      id: 'c9', title: 'Stairway 3-way switching', device: 'switch', mission: 'w5',
      goal: 'Control one light from two places using a pair of 3-way switches.',
      intro: 'A 3-way switch has a dark COMMON screw and two brass TRAVELER screws. It connects COMMON to either T1 or T2. Feed the line hot to COMMON of switch 1, link T1 to T1 and T2 to T2 with two travelers, and take the switched hot from COMMON of switch 2 to the light. Flipping either switch toggles the light.',
      anatomy: [
        { img: 'switch', name: '3-way switch', text: 'No ON or OFF marking: each position just picks a traveler.' },
        { dot: 'dark', name: 'COMMON (dark screw)', text: 'Line in on switch 1, switched hot out on switch 2.' },
        { dot: 'brass', name: 'T1 / T2 (brass)', text: 'Travelers between the two switches, red and black.' }
      ],
      rules: [
        'Line hot to COMMON of the first switch, lamp feed from COMMON of the second.',
        'Travelers connect brass to brass: T1 to T1, T2 to T2.',
        'The light is ON when both switches pick the same traveler.'
      ],
      whys: [
        'Line hot from the breaker into nut A.',
        'Black from nut A to the dark COMMON screw of the bottom 3-way switch.',
        'Traveler 1 (red) from bottom switch T1 to nut B.',
        'Nut B continues traveler 1 to T1 of the top switch.',
        'Traveler 2 (black) from bottom switch T2 to nut C.',
        'Nut C continues traveler 2 to T2 of the top switch.',
        'The top switch COMMON is now the switched hot: run it to nut D.',
        'Nut D feeds the lamp brass L screw.',
        'Neutral from the neutral bar to nut E.',
        'Nut E straight to the lamp silver N screw.',
        'Ground bar to the ground nut.',
        'Bond the metal box.',
        'Ground the bottom 3-way switch.',
        'Ground the top 3-way switch.'
      ],
      quiz: [
        { q: 'On a 3-way switch, the line hot connects to...', o: ['A brass traveler screw', 'The dark COMMON screw', 'The green screw', 'The neutral bar'], a: 1, why: 'Line hot goes to COMMON on the first switch.' },
        { q: 'The travelers connect...', o: ['T1 to T1 and T2 to T2', 'COMMON to COMMON', 'T1 to neutral', 'Ground to T2'], a: 0, why: 'Travelers link the brass screws of the two switches.' },
        { q: 'Both switches are DOWN. The light is...', o: ['ON', 'OFF', 'Dim', 'Tripped'], a: 0, why: 'Both pick traveler 2, so the path is complete and the light is ON.' }
      ]
    }
  ];

  function lessonById(id) {
    for (var i = 0; i < LESSONS.length; i++) if (LESSONS[i].id === id) return LESSONS[i];
    return LESSONS[0];
  }
  function lessonForMission(mid) {
    for (var i = 0; i < LESSONS.length; i++) if (LESSONS[i].mission === mid) return LESSONS[i];
    return null;
  }

  return { LESSONS: LESSONS, lessonById: lessonById, lessonForMission: lessonForMission };
});
