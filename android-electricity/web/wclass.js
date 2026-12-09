/* ============================================================================
 * ElecSim — Wiring Class: guided, step-by-step lessons that teach how to
 * connect a lamp holder, a single-pole switch, a receptacle, pigtailed
 * receptacles, a 2-gang switch, multi-lamp circuits and 3-way switches,
 * plus 100 appliance lessons: 80 hands-on 120 V circuits (dedicated, shared,
 * GFCI, switched, room, fixture and fan circuits with the real appliance
 * plugged in and running) and 20 240 V appliances sized on a live bench.
 *
 * Each lesson = know the device (terminal anatomy) + key rules + "wire it
 * with me" on the live Wiring Workshop board (one explained conductor per
 * step, every step checked) + a short quiz + a link to practise solo.
 * `whys[i]` explains step i of the matching workshop mission solution.
 * No emoji or glyph symbols anywhere (build check).
 * ==========================================================================*/
(function (root, factory) {
  var api = factory(root || {});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ElecWiringClass = api;
})(this, function (root) {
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
    },
    {
      id: 'c10', title: 'GFCI receptacle (LINE and LOAD)', device: 'gfci', mission: 'p-gfci1-J', whys: null,
      goal: 'Install a GFCI and use its LOAD terminals to protect a second outlet downstream.',
      intro: 'A GFCI (ground fault circuit interrupter) compares the current going out on the hot with the current coming back on the neutral. If more than about 5 mA is missing, it is leaking through something, maybe a person, and the GFCI trips in a fraction of a second. It has two pairs of screws: LINE, where the supply lands, and LOAD, which feeds outlets further down the run so they are protected too.',
      anatomy: [
        { img: 'gfci', name: 'GFCI receptacle', text: 'TEST trips it on purpose, RESET re-arms it. Required in bathrooms, kitchens, outdoors and garages.' },
        { dot: 'brass', name: 'LINE hot (brass, top)', text: 'The black supply from the breaker. Usually under a sticker that says LINE.' },
        { dot: 'silver', name: 'LINE neutral (silver, top)', text: 'The white supply neutral.' },
        { dot: 'brass', name: 'LOAD hot (brass, bottom)', text: 'Feeds the hot of downstream outlets. They lose power when the GFCI trips.' },
        { dot: 'silver', name: 'LOAD neutral (silver, bottom)', text: 'Downstream neutral must return through the GFCI or it will trip constantly.' },
        { dot: 'green', name: 'Green screw', text: 'Ground. A GFCI still protects people without a ground, but bond it whenever one exists.' }
      ],
      rules: [
        'The supply always lands on LINE. Fed on LOAD, a modern GFCI refuses to reset and its face stays dead.',
        'Only what is wired to LOAD is protected. Outlets spliced to the LINE side are not.',
        'Keep the LOAD hot and LOAD neutral together: both downstream conductors go to the LOAD pair.',
        'Press TEST after installing: the GFCI and every protected outlet must go dead. Press RESET to restore.'
      ],
      quiz: [
        { q: 'Where does the supply from the breaker land on a GFCI?', o: ['LOAD terminals', 'LINE terminals', 'Either pair', 'The green screw'], a: 1, why: 'Supply on LINE. LOAD only feeds protected outlets downstream.' },
        { q: 'You press TEST and the downstream outlet stays live. Why?', o: ['It is fed from the LINE side, so it is not protected', 'The breaker is too small', 'The neutral is reversed', 'This is normal'], a: 0, why: 'Only outlets fed from LOAD lose power when the GFCI trips.' },
        { q: 'A GFCI trips when...', o: ['The lamp is too bright', 'Hot and neutral currents differ by about 5 mA', 'The voltage reaches 120 V', 'Two outlets are connected'], a: 1, why: 'Missing current is leaking to ground, possibly through a person.' }
      ]
    },
    {
      id: 'c11', title: 'Dimmer switch', device: 'dimmer', mission: 'p-dimmer-J', whys: null,
      goal: 'Wire a dimmer in place of a switch and control the brightness of the light.',
      intro: 'A dimmer goes exactly where a single-pole switch goes: in the HOT leg, between the line and the lamp. Inside, it chops part of each AC cycle so the lamp gets less power. On the board you can turn it on, off, and step the brightness from 25 to 100 percent and watch the watts change live.',
      anatomy: [
        { img: 'dimmer', name: 'Rotary dimmer', text: 'Push for on and off, turn for brightness. Rated in watts: never exceed it.' },
        { dot: 'brass', name: 'Line screw (brass)', text: 'Always-hot black from the breaker.' },
        { dot: 'brass', name: 'Load screw (brass)', text: 'Switched, dimmed hot to the lamp brass L screw.' },
        { dot: 'green', name: 'Green screw', text: 'Ground for the metal strap.' }
      ],
      rules: [
        'Wire a dimmer in the hot leg, never in the neutral.',
        'Neutral bypasses the dimmer and goes straight to the lamp N screw.',
        'Check the dimmer watt rating against the total lamp load.',
        'Use dimmable lamps; a plain fan motor needs a fan speed control, not a light dimmer.'
      ],
      quiz: [
        { q: 'A dimmer is wired...', o: ['In the neutral', 'In the hot leg like a switch', 'Across hot and neutral', 'To the ground bar'], a: 1, why: 'It replaces a switch, so it sits in the hot leg.' },
        { q: 'At 25 percent the 100 W lamp uses about...', o: ['100 W', '25 W', '0 W', '200 W'], a: 1, why: 'Power scales with the setting; the board shows it live.' },
        { q: 'The neutral to the lamp...', o: ['Goes through the dimmer', 'Goes straight to the lamp N screw', 'Is not needed', 'Goes to ground'], a: 1, why: 'Neutral is never switched or dimmed.' }
      ]
    },
    {
      id: 'c12', title: 'Ceiling fan + light (2-gang)', device: 'fan', mission: 'p-fanlight-J', whys: null,
      goal: 'Run a fan and a light separately from a 2-gang switch.',
      intro: 'Many rooms have a ceiling fan with its own light. Using a 2-gang switch, the line lands once on L / COM, gang 1 output feeds the fan motor and gang 2 output feeds the light. Both loads share the neutral. On the board the fan spins when its gang is ON.',
      anatomy: [
        { img: 'fan', name: 'Ceiling fan', text: 'Motor leads: black (L) for power, white (N) for neutral. Hang it from a fan-rated box.' },
        { img: 'switch2', name: '2-gang switch', text: 'One line-in screw bridged to two outputs, one per rocker.' },
        { dot: 'brass', name: 'L1 / L2 outputs', text: 'Gang 1 to the fan, gang 2 to the light: label them so the customer knows which is which.' },
        { dot: 'silver', name: 'Shared neutral', text: 'Fan N and light N splice together with the neutral from the panel.' }
      ],
      rules: [
        'One line hot on COM feeds both gangs through the internal bridge.',
        'Each load gets its own switched leg.',
        'Fans must hang from a box rated for fan support.',
        'Neutrals of both loads splice to the circuit neutral, never to a switch.'
      ],
      quiz: [
        { q: 'Gang 1 is ON, gang 2 OFF. What runs?', o: ['Only the fan', 'Only the light', 'Both', 'Neither'], a: 0, why: 'Gang 1 output feeds the fan.' },
        { q: 'How many neutral conductors go to the switch?', o: ['One', 'Two', 'None', 'Three'], a: 2, why: 'Switches break the hot; neutrals splice in the box.' },
        { q: 'A ceiling fan must hang from...', o: ['Any plastic box', 'A fan-rated box', 'The switch box', 'The panel'], a: 1, why: 'A fan is heavy and vibrates; the box must be rated for it.' }
      ]
    },
    {
      id: 'c13', title: 'Switch loop: two boxes', device: 'jbox', mission: 'p-switched-L', whys: null,
      goal: 'Feed the ceiling box first, then drop a switch loop down to the switch box.',
      intro: 'Not every job has one big junction box in the middle. Often the power cable arrives at the ceiling box, and a second cable, the switch loop, runs down the wall to the switch box. You only need a wire nut where three or more conductors meet; a straight run of two goes screw to screw. Both metal boxes must be bonded to ground.',
      anatomy: [
        { img: 'jbox', name: 'Ceiling box', text: 'Where the supply arrives and the lamp mounts. Grounds splice here.' },
        { img: 'switch', name: 'Switch box', text: 'Holds the switch. The loop brings an always-hot and returns the switched leg.' },
        { img: 'wirenut', name: 'Splice only where needed', text: 'A nut joins three or more conductors. Two-point runs need no splice.' },
        { dot: 'wgreen', name: 'Ground in both boxes', text: 'Each box has its own ground nut and box screw, linked by the ground in the cable.' }
      ],
      rules: [
        'Power comes into the ceiling box first; the switch loop drops to the switch.',
        'The loop carries the always-hot down and the switched leg back up.',
        'Splice only where three or more conductors meet.',
        'Bond BOTH metal boxes to ground.'
      ],
      quiz: [
        { q: 'In a switch loop, the cable to the switch carries...', o: ['Neutral and ground only', 'Always-hot down, switched leg back', 'Two neutrals', 'Nothing'], a: 1, why: 'A switch only needs the hot and the switched return.' },
        { q: 'When is a wire nut needed?', o: ['Always', 'Where three or more conductors meet', 'Never', 'Only on neutrals'], a: 1, why: 'Two conductors can just run screw to screw.' },
        { q: 'How many boxes must be bonded to ground?', o: ['Only the ceiling box', 'Only the switch box', 'Both', 'Neither'], a: 2, why: 'Every metal box gets a ground.' }
      ]
    },
    {
      id: 'c14', title: 'Surface conduit: feed-through outlets', device: 'outlet', mission: 'p-light2out-D', whys: null,
      goal: 'Wire a light and two outlets with no junction box, feeding through the receptacle screw pairs.',
      intro: 'In surface conduit (common in block-wall buildings) cables run device to device in pipe, with no central junction box. A duplex receptacle has two brass and two silver screws joined by a metal tab, so the supply lands on one pair and continues to the next device from the other pair. Grounds home-run to the ground bar.',
      anatomy: [
        { img: 'outlet', name: 'Duplex receptacle', text: 'Two screws per side, bridged by break-off tabs: feed in on one, out on the other.' },
        { dot: 'brass', name: 'Brass pair', text: 'Hot in on the top screw, hot out to the next device on the bottom screw.' },
        { dot: 'silver', name: 'Silver pair', text: 'Neutral in and neutral out, the same way.' },
        { dot: 'green', name: 'Green screw', text: 'One ground per device, run back to the ground bar.' }
      ],
      rules: [
        'One conductor per screw: use the second screw of the pair to continue.',
        'Hot continues on brass, neutral on silver. Never mix them.',
        'A lamp holder has one screw per side, so it is the end of a run.',
        'Every device still needs a ground.'
      ],
      quiz: [
        { q: 'How does power continue past a receptacle without a nut?', o: ['From the second screw of the same pair', 'From the green screw', 'Through the neutral', 'It cannot'], a: 0, why: 'The metal tab joins both screws on a side.' },
        { q: 'Which device ends a run?', o: ['A duplex receptacle', 'A lamp holder', 'The panel', 'A wire nut'], a: 1, why: 'It has only one L and one N screw.' },
        { q: 'If you break the brass tab of a receptacle...', o: ['Nothing changes', 'Top and bottom halves get separate hots', 'It becomes a GFCI', 'Neutral is lost'], a: 1, why: 'That is how a half-switched outlet is made.' }
      ]
    },
    {
      id: 'c15', title: '4-way: three switch locations', device: 'switch', mission: 'p-fourway-S', whys: null,
      goal: 'Control one light from three places with two 3-way switches and a 4-way in the middle.',
      intro: 'Add a 4-way switch between two 3-ways and the light can be controlled from any number of places. The 4-way has four traveler screws: an IN pair from the first 3-way and an OUT pair to the last 3-way. Flipping it swaps the travelers between straight and crossed.',
      anatomy: [
        { img: 'switch', name: '4-way switch', text: 'No ON or OFF marks: it only swaps two travelers.' },
        { dot: 'dark', name: 'IN pair (I1, I2)', text: 'Travelers from the first 3-way switch.' },
        { dot: 'brass', name: 'OUT pair (O1, O2)', text: 'Travelers on to the last 3-way switch.' },
        { dot: 'dark', name: '3-way COMMON', text: 'Line hot on the first 3-way COMMON; the last 3-way COMMON feeds the lamp.' }
      ],
      rules: [
        'Line to COMMON of the first 3-way; COMMON of the last 3-way to the lamp.',
        'Travelers from the first 3-way land on the 4-way IN pair.',
        'The 4-way OUT pair runs to the last 3-way travelers.',
        'Never mix one IN and one OUT traveler from the same side.'
      ],
      quiz: [
        { q: 'How many 3-way switches does a 4-way circuit need?', o: ['None', 'One', 'Two', 'Four'], a: 2, why: 'One at each end; 4-ways go in between.' },
        { q: 'Flipping the 4-way...', o: ['Breaks the neutral', 'Swaps the travelers straight or crossed', 'Turns off the breaker', 'Feeds the ground'], a: 1, why: 'Swapping travelers always changes the light state.' },
        { q: 'Where does the line hot land?', o: ['On the 4-way IN pair', 'On COMMON of the first 3-way', 'On the lamp N', 'On the 4-way OUT pair'], a: 1, why: 'Line to COMMON of the first 3-way.' }
      ]
    }
  ];

  /* =================== APPLIANCE WIRING CLASS (100 lessons) =================== */
  // 80 hands-on 120 V lessons: each one wires the real branch circuit an appliance
  // needs (dedicated, shared, GFCI, switched, room, fixture, fan ...) on the live
  // MNA board with the appliance already plugged in, and the inspection proves it
  // runs. 20 lessons for 240 V appliances: anatomy + rules + a live sizing bench
  // (voltage, 2-pole breaker, wire gauge, voltage drop) solved on the MNA engine.
  var A = root.ElecAppliances || null, P = root.ElecPractice || null, WS = root.ElecWorkshop || null;
  if (!A && typeof require === 'function') { try { A = require('./appliances.js'); } catch (e) { A = null; } }

  // Circuit templates: practice circuit key + which receptacle the appliance plugs into.
  var TPL = {
    dedicated: { key: 'outlet', plug: 'out1', name: 'Dedicated receptacle', kind: 'recep' },
    shared: { key: 'out2', plug: 'out2', name: 'Shared receptacle circuit', kind: 'recep' },
    run3: { key: 'out3', plug: 'out3', name: 'Three-receptacle run', kind: 'recep' },
    gfci: { key: 'gfci', plug: 'gf1', name: 'GFCI receptacle', kind: 'gfci' },
    gfdown: { key: 'gfci1', plug: 'out1', name: 'GFCI-protected outlet', kind: 'gfdown' },
    counter: { key: 'gfci2', plug: 'out2', name: 'GFCI countertop run', kind: 'gfdown' },
    switched: { key: 'swout', plug: 'out1', name: 'Switched receptacle', kind: 'swout' },
    room: { key: 'lightout', plug: 'out1', name: 'Room circuit (light + receptacle)', kind: 'room' },
    bedroom: { key: 'light2out', plug: 'out2', name: 'Bedroom circuit (light + 2 receptacles)', kind: 'room' },
    dimroom: { key: 'dimout', plug: 'out1', name: 'Dimmer + receptacle', kind: 'room' },
    living: { key: 'twolampsout', plug: 'out1', name: 'Living room (2 lights + receptacle)', kind: 'room' },
    stair: { key: 'threewayout', plug: 'out1', name: '3-way light + receptacle', kind: 'room' },
    fixOn: { key: 'lamp', name: 'Always-on fixture', kind: 'fix' },
    fixSw: { key: 'switched', name: 'Switched fixture', kind: 'fix' },
    fixDim: { key: 'dimmer', name: 'Dimmed fixture', kind: 'fix' },
    fixTwo: { key: 'twolamps', name: 'Two fixtures, one switch', kind: 'fix' },
    fix2sw: { key: 'twosw', name: 'Two fixtures, two switches', kind: 'fix' },
    fixGang: { key: 'gang2', name: 'Two fixtures on a 2-gang switch', kind: 'fix' },
    fix3way: { key: 'threeway', name: '3-way switched fixture', kind: 'fix' },
    fix4way: { key: 'fourway', name: '3-way + 4-way switched fixture', kind: 'fix' },
    fanSw: { key: 'fan', name: 'Switched fan motor', kind: 'fan' },
    fanLight: { key: 'fanlight', name: 'Fan + light on a 2-gang switch', kind: 'fan' },
    fan2sw: { key: 'fan2sw', name: 'Fan + light, two switches', kind: 'fan' }
  };
  // [appliance id, template] in category order; 240 V appliances are added automatically.
  var PICKS = [
    ['kettle', 'counter'], ['toaster', 'counter'], ['microwave', 'dedicated'], ['coffee', 'counter'], ['airfryer', 'counter'],
    ['blender', 'gfci'], ['ricecooker', 'gfci'], ['inductionplate', 'dedicated'], ['icemaker', 'gfdown'],
    ['dishwasher', 'gfci'], ['disposal', 'gfci'], ['rangehood', 'fanLight'], ['warmingdrawer', 'dedicated'],
    ['fridge', 'dedicated'], ['minifridge', 'shared'], ['freezer', 'dedicated'], ['winecooler', 'room'], ['beveragecooler', 'dedicated'],
    ['washer', 'gfci'], ['gasdryer', 'dedicated'], ['iron', 'shared'], ['steamer', 'room'], ['sewing', 'bedroom'],
    ['windowac', 'room'], ['windowac2', 'dedicated'], ['portableac', 'dedicated'], ['ceilingfan', 'fanLight'], ['boxfan', 'switched'],
    ['standfan', 'bedroom'], ['towerfan', 'living'], ['evapcooler', 'gfdown'], ['exhaustfan', 'fan2sw'], ['atticfan', 'fanSw'],
    ['spaceheater', 'dedicated'], ['oilheater', 'room'], ['furnacefan', 'dedicated'], ['blanket', 'bedroom'], ['heatlamp', 'fixSw'], ['towelwarmer', 'gfci'],
    ['tv55', 'living'], ['tv75', 'room'], ['soundbar', 'shared'], ['console', 'stair'], ['projector', 'dimroom'],
    ['laptop', 'bedroom'], ['desktop', 'room'], ['gamingpc', 'dedicated'], ['router', 'run3'],
    ['led', 'fixSw'], ['incandescent', 'fixDim'], ['halogen', 'fix3way'], ['fluorescent', 'fix2sw'], ['ledtube', 'fix4way'],
    ['ledflood', 'fixOn'], ['desklamp', 'switched'], ['holidayled', 'gfdown'], ['aquarium', 'gfci'],
    ['hairdryer', 'gfci'], ['flatiron', 'gfdown'], ['shaver', 'gfci'], ['cpap', 'bedroom'], ['oxygen', 'dedicated'],
    ['vacuum', 'shared'], ['airpurifier', 'bedroom'], ['humidifier', 'dimroom'], 
    ['drill', 'gfdown'], ['circsaw', 'gfci'], ['mitersaw', 'counter'], ['tablesaw', 'dedicated'], ['compressor', 'dedicated'],
    ['shopvac', 'gfci'], ['batterycharger', 'stair'],
    ['pressurewash', 'gfdown'], ['garageopener', 'gfci'], ['sumppump', 'dedicated'], ['mower', 'gfdown'], ['leafblower', 'gfci'],
    ['ev1', 'dedicated'], ['fountain', 'gfci'], ['borehole', 'gfci']
  ];
  var LAYS = ['J', 'S', 'L', 'D'];
  var LAY_NAME = { J: 'junction box', S: '4-inch square box', L: 'switch loop (2 boxes)', D: 'surface conduit' };
  var ROOM = { kitchen: 'kitchen', cooking: 'kitchen', cold: 'kitchen', laundry: 'laundry room', cool: 'room', heat: 'room', media: 'living room', office: 'office', light: 'room', care: 'bathroom', clean: 'home', tools: 'garage workshop', outdoor: 'outdoor / garage' };
  var APPL_MISSIONS = [];

  function nf(x) { return x < 1 ? String(Math.round(x * 100) / 100) : String(Math.round(x * 10) / 10); }
  function art(w) { return (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w; }
  function hashStr(str) { var h = 7; for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 1000003; return h; }
  // Put the correct option at a deterministic position so answers are spread over a-d.
  function mcq(q, correct, wrong, seed, why) {
    var w = wrong.filter(function (x, i, arr) { return x !== correct && arr.indexOf(x) === i; }).slice(0, 3);
    var o = w.slice(), pos = seed % (w.length + 1);
    o.splice(pos, 0, correct);
    return { q: q, o: o, a: pos, why: why };
  }
  function lc(str) { return /^[A-Z][a-z]/.test(str) ? str.charAt(0).toLowerCase() + str.slice(1) : str; }
  function lower(a) { return lc(a.name); }

  function ruleList(a, t) {
    var r = [];
    if (t.kind === 'fix' || t.kind === 'fan') {
      r.push('The switch breaks the HOT leg (black in, red switched leg out); white neutral goes straight to the fixture.');
      r.push(t.kind === 'fan' ? 'Black motor lead to the switched hot, white motor lead to neutral; the fan must hang from a fan-rated box.' : 'Switched hot lands on the brass L (centre contact); neutral on the silver N (screw shell), so the shell is never live.');
    } else {
      r.push('Hot (black) on the brass screw, neutral (white) on the silver screw, ground (green) on the green screw.');
      if (t.kind === 'gfci' || t.kind === 'gfdown') r.push('The supply always lands on the GFCI LINE terminals; LOAD only feeds the outlets it protects downstream.');
      if (t.kind === 'swout') r.push('The wall switch sits in the hot leg ahead of the receptacle, so OFF really disconnects the ' + lower(a) + '.');
      if (t.kind === 'room') r.push('The receptacle that feeds the ' + lower(a) + ' is on the always-hot line, not on the switched leg of the light.');
    }
    if (a.dedicated) r.push('Dedicated circuit: nothing else shares this ' + a.breaker + ' A breaker, so another load can never trip the ' + lower(a) + '.');
    if (a.smallAppliance) r.push('Kitchen countertop receptacles are on 20 A small-appliance circuits on 12 AWG copper, GFCI protected.');
    if (a.gfci) r.push('Water, damp floors or outdoors: GFCI protection is required for the ' + lower(a) + '.');
    if (a.continuous) r.push('Continuous load (3 hours or more): size the breaker for 125 percent, ' + nf(a.amps) + ' A x 1.25 = ' + nf(a.designAmps) + ' A.');
    if (a.surge >= 3) r.push('Motor start-up surge is about ' + a.surge + ' times running current (' + nf(a.surgeAmps) + ' A): a thermal-magnetic breaker rides through it.');
    if (a.watts >= 1000 && a.volts === 120) r.push('Plug it straight into the wall: never into a power strip or a light extension cord.');
    r.push('Breaker ' + a.breaker + ' A on ' + a.wire + ' AWG copper. Lock out the MAIN and prove it dead before you touch a conductor.');
    return r.slice(0, 6);
  }
  function kindQ(a, seed) {
    var K = A.KINDS, names = Object.keys(K).map(function (k) { return K[k].name; });
    return mcq('What kind of electrical load is ' + art(lower(a)) + '?', K[a.kind].name, names.filter(function (n) { return n !== K[a.kind].name; }).sort(function (x, y) { return hashStr(x + a.id) - hashStr(y + a.id); }), seed, K[a.kind].how);
  }
  function circuitQ(a, t, seed) {
    var n = lower(a);
    switch (t.kind) {
      case 'gfci': return mcq('Where does the cable from the panel land on the GFCI that feeds the ' + n + '?', 'On the LINE terminals', ['On the LOAD terminals', 'On the ground screw only', 'Either pair, it does not matter'], seed, 'The supply lands on LINE. Fed on LOAD, a modern GFCI will not reset and the face stays dead.');
      case 'gfdown': return mcq('The ' + n + ' is plugged into the downstream outlet. What happens when you press TEST on the GFCI?', 'The outlet dies, so the ' + n + ' is protected', ['Nothing, only the GFCI face goes dead', 'The main breaker trips', 'The ' + n + ' runs faster'], seed, 'The downstream outlet is fed from the GFCI LOAD terminals, so it is protected: TEST kills both.');
      case 'swout': return mcq('With the wall switch OFF, what does the ' + n + ' do?', 'It stops: the switch opens the hot leg', ['It keeps running on the neutral', 'It runs at half power', 'The breaker trips'], seed, 'A switched receptacle gets its hot through the switch. OFF opens the hot, so the receptacle is dead.');
      case 'room': return mcq('The ' + n + ' must keep running when the light is switched off. Which conductor feeds its receptacle?', 'The always-hot line (black)', ['The switched leg (red)', 'The neutral (white)', 'The ground (green)'], seed, 'The receptacle is tapped from the line before the switch, so the light switch never cuts the ' + n + '.');
      case 'fan': return mcq('Where does the black motor lead of the ' + n + ' connect?', 'To the switched hot from the switch', ['To the neutral bar', 'To the ground screw', 'Straight to the breaker, bypassing the switch'], seed, 'The switch controls the motor by breaking the hot; white motor lead to neutral.');
      case 'fix': return mcq('In the ' + n + ' fixture, where does the switched hot land?', 'On the brass L terminal (centre contact)', ['On the silver N terminal (screw shell)', 'On the ground screw', 'On the box'], seed, 'Hot to the centre contact keeps the screw shell at neutral, so nobody touches a live shell when changing a lamp.');
      default: return mcq('Why does the ' + n + ' circuit need a ground conductor on the green screw?', 'A fault to metal trips the breaker instead of shocking someone', ['It carries the normal return current', 'It makes the ' + n + ' use less power', 'It is only needed on 240 V'], seed, 'The equipment ground bonds every metal part to the ground bar, so a hot-to-case fault draws a big current and trips the breaker.');
    }
  }

  function addApplianceLessons() {
    if (!A || !P || !WS || !A.LIST) return;
    var picks = PICKS.filter(function (p) { var a = A.byId(p[0]); return a && a.volts === 120 && TPL[p[1]]; });
    var high = A.LIST.filter(function (a) { return a.volts === 240; });
    var order = A.CATS.map(function (c) { return c.id; });
    var items = picks.map(function (p) { return { a: A.byId(p[0]), t: TPL[p[1]], tk: p[1] }; })
      .concat(high.map(function (a) { return { a: a, t: null }; }));
    items.sort(function (x, y) { return (order.indexOf(x.a.cat) - order.indexOf(y.a.cat)) || ((x.t ? 0 : 1) - (y.t ? 0 : 1)); });
    var li = 0;
    items.forEach(function (it) {
      var a = it.a, t = it.t, seed = hashStr(a.id), n = lower(a);
      var cat = A.catById(a.cat).name;
      var L;
      if (t) {
        // Hands-on: clone the practice job for this template into an appliance mission.
        var base = null, lay = null;
        for (var k = 0; k < 4 && !base; k++) { lay = LAYS[(li + k) % 4]; base = P.byId('p-' + t.key + '-' + lay); }
        if (!base) return;
        li++;
        var m = {
          id: 'a-' + a.id, appl: a.id, title: a.name + ': ' + lc(t.name), level: base.level,
          breaker: t.plug ? a.breaker : base.breaker, devices: base.devices, boxes: base.boxes, route: base.route, layout: base.layout,
          solution: base.solution, whys: base.whys, n: 0,
          brief: 'Wire the ' + lc(t.name) + ' for ' + art(n) + ' (' + a.watts + ' W, ' + nf(a.amps) + ' A at 120 V) using a ' + LAY_NAME[base.layout] + '. ' + base.brief
        };
        var checks = (base.checks || []).slice();
        if (t.plug) {
          var on = Object.assign({}, (base.checks && base.checks[0] && base.checks[0].set) || {});
          if (t.kind === 'gfci' || t.kind === 'gfdown') on['gf1:trip'] = false;
          var pl = {}; pl[t.plug] = a.id;
          var ex = {}; ex[t.plug] = 'run';
          checks.push({ label: a.name + ' plugged in runs at full power (' + a.watts + ' W)', set: on, plug: pl, expect: ex });
          if (t.kind === 'swout') { var ex2 = {}; ex2[t.plug] = 'stop'; checks.push({ label: 'Switch OFF: the ' + n + ' stops', set: { sw1: false }, plug: pl, expect: ex2 }); }
          if (t.kind === 'gfdown' || t.kind === 'gfci') { var ex3 = {}; ex3[t.plug] = 'stop'; checks.push({ label: 'GFCI TEST: the ' + n + ' is cut off', set: { 'gf1:trip': true }, plug: pl, expect: ex3 }); }
          m.plug = pl;
        }
        m.checks = checks;
        APPL_MISSIONS.push(m);
        var devName = t.kind === 'gfci' ? 'GFCI receptacle' : t.kind === 'gfdown' ? 'GFCI-protected receptacle' : t.kind === 'fix' ? 'Fixture (lamp holder)' : t.kind === 'fan' ? 'Fan motor' : 'Receptacle';
        var devImg = t.kind === 'gfci' || t.kind === 'gfdown' ? 'gfci' : t.kind === 'fix' ? 'lamp' : t.kind === 'fan' ? 'fan' : t.kind === 'swout' ? 'switch' : 'outlet';
        L = {
          id: 'ap-' + a.id, cat: a.cat, appl: a.id, title: a.name, sub: t.name, device: a.img, mission: m.id,
          goal: 'Wire the ' + lc(t.name) + ' that powers ' + art(n) + ' in the ' + ROOM[a.cat] + ', then prove it ' + (t.plug ? 'runs' : 'works') + ' live.',
          intro: a.note + ' ' + A.KINDS[a.kind].how + ' At ' + a.watts + ' W it draws ' + nf(a.amps) + ' A at 120 V' + (t.plug ? ', so it goes on ' + art(lc(t.name)) + ' fed by a ' + a.breaker + ' A breaker.' : '. On the board the fixture is modelled as a 100 W lamp load so you can see it light.'),
          anatomy: [
            { img: a.img, name: a.name, text: a.watts + ' W at 120 V, ' + nf(a.amps) + ' A running' + (a.surge > 1.2 ? ', about ' + nf(a.surgeAmps) + ' A for a moment at start-up' : '') + '. ' + A.KINDS[a.kind].name + '.' },
            { img: devImg, name: devName, text: t.plug ? (a.receptacle + '. ' + (t.kind === 'swout' ? 'A wall switch controls this receptacle.' : t.kind === 'gfci' ? 'Trips at 5 mA of leakage to protect people.' : t.kind === 'gfdown' ? 'Fed from the GFCI LOAD terminals, so it is protected too.' : 'Brass = hot, silver = neutral, green = ground.')) : 'Hardwired: no plug. Brass L = switched hot, silver N = neutral.' },
            { img: 'panel', name: a.breaker + ' A breaker, ' + a.wire + ' AWG', text: (a.continuous ? 'Continuous load: ' + nf(a.amps) + ' A x 1.25 = ' + nf(a.designAmps) + ' A. ' : '') + (a.codeRule ? a.codeRule + ' ' : '') + 'The wire must be rated for the breaker: ' + a.wire + ' AWG carries ' + A.AMPACITY[a.wire] + ' A.' },
            { dot: 'black', name: t.kind === 'fix' || t.kind === 'fan' || t.kind === 'swout' ? 'Black hot, red switched leg' : 'Black = HOT', text: 'Carries 120 V from the breaker LOAD screw.' },
            { dot: 'white', name: 'White = NEUTRAL', text: 'Returns the ' + nf(a.amps) + ' A to the neutral bar. Never switched.' },
            { dot: 'wgreen', name: 'Green = GROUND', text: 'Bonds boxes and yokes so a fault trips the breaker.' }
          ],
          rules: ruleList(a, t),
          quiz: []
        };
      } else {
        // 240 V: study + live sizing bench (appliances.js PRACTICE size-<id>).
        var sz = A.practiceById('size-' + a.id);
        if (!sz) return;
        var rules = [
          '240 V needs TWO hot conductors (L1 black, L2 red) on a 2-pole breaker: both legs open together.',
          a.neutral ? 'It also needs a neutral (white) for its 120 V clock, lights and controls: a 4-wire 120/240 V circuit.' : 'Pure 240 V load: no neutral is needed (2 hots + ground). Re-mark a white conductor used as a hot with black or red tape.',
          'Breaker ' + a.breaker + ' A on ' + a.wire + ' AWG copper' + (a.continuous ? ', sized at 125 percent of ' + nf(a.amps) + ' A for a continuous load' : '') + '.',
          a.hardwired ? 'Hardwired with a disconnect within sight of the appliance so it can be locked off for service.' : 'Cord-and-plug connected: ' + a.receptacle + ' receptacle.',
          'Keep voltage drop at or below 3 percent over the cable run: longer runs need a heavier gauge.'
        ];
        if (a.gfci) rules.push('Water nearby: GFCI protection (a 2-pole GFCI breaker) is required.');
        L = {
          id: 'ap-' + a.id, cat: a.cat, appl: a.id, title: a.name, sub: '240 V circuit design', device: a.img, mission: null, size: sz.id, high: true,
          goal: 'Learn the 240 V circuit ' + art(n) + ' needs, then size it live: voltage, 2-pole breaker and wire gauge.',
          intro: a.note + ' ' + A.KINDS[a.kind].how + ' At ' + a.watts + ' W and 240 V it draws ' + nf(a.amps) + ' A, half of what the same power would need at 120 V.',
          anatomy: [
            { img: a.img, name: a.name, text: a.watts + ' W at 240 V, ' + nf(a.amps) + ' A. ' + A.KINDS[a.kind].name + '.' },
            { img: 'panel', name: '2-pole ' + a.breaker + ' A breaker', text: 'Clips onto both hot bus bars: 120 V each to neutral, 240 V between them. ' + a.wire + ' AWG copper.' },
            { img: a.hardwired ? 'jbox' : 'outlet', name: a.hardwired ? 'Hardwired + disconnect' : a.receptacle, text: a.hardwired ? 'Cable terminates in the appliance junction box; a disconnect switch sits within sight.' : 'The plug blades only fit a matching 240 V receptacle, so it cannot go on a 120 V outlet.' },
            { dot: 'black', name: 'Black = L1 (hot)', text: '120 V to ground, 240 V to L2.' },
            { dot: 'red', name: 'Red = L2 (hot)', text: 'The second leg from the other bus bar.' }
          ].concat(a.neutral ? [{ dot: 'white', name: 'White = NEUTRAL', text: 'Only for the 120 V parts (clock, light, controls, motor).' }] : [])
            .concat([{ dot: 'wgreen', name: 'Green = GROUND', text: 'Bonds the frame. Never use the neutral as the ground.' }]),
          rules: rules,
          quiz: []
        };
      }
      // Quiz: current, breaker, energy (appliances.js), load kind, circuit-specific.
      var base3 = A.quizFor(a).slice(0, 3);
      L.quiz = base3.concat([kindQ(a, seed >> 2), t ? circuitQ(a, t, seed >> 4) :
        mcq('How many hot conductors does the ' + n + ' circuit need?', 'Two (L1 and L2) on a 2-pole breaker', ['One hot and a neutral', 'Three hots', 'One hot on a single-pole breaker'], seed >> 4, '240 V is measured between the two hot legs of the panel, so both are needed and a 2-pole breaker opens them together.')]);
      if (!t) L.quiz.push(mcq('Which connection does the ' + n + ' use?', a.receptacle, ['NEMA 5-15 (standard 15 A)', 'NEMA 14-' + a.breaker + ' (4-wire 120/240 V)', 'NEMA 6-' + a.breaker + ' (240 V)', 'Hardwired (no plug)', 'NEMA 5-20 (20 A, T-slot)'], seed >> 6, a.hardwired ? 'It is a hardwired appliance: the circuit connects directly in its junction box with a disconnect nearby.' : a.neutral ? 'It needs 120/240 V, so the receptacle has 2 hots, a neutral and a ground: NEMA 14.' : 'Pure 240 V: 2 hots and a ground, so a NEMA 6 receptacle.'));
      LESSONS.push(L);
    });
    APPL_MISSIONS.forEach(function (m, i) { m.n = i + 1; });
    WS.addMissions(APPL_MISSIONS);
  }
  addApplianceLessons();

  function lessonById(id) {
    for (var i = 0; i < LESSONS.length; i++) if (LESSONS[i].id === id) return LESSONS[i];
    return LESSONS[0];
  }
  function lessonForMission(mid) {
    for (var i = 0; i < LESSONS.length; i++) if (LESSONS[i].mission === mid) return LESSONS[i];
    return null;
  }

  // Lesson groups for the class filter: the 15 device lessons, then each appliance category.
  function groups() {
    var out = [{ id: 'devices', name: 'Devices and basics', count: LESSONS.filter(function (l) { return !l.appl; }).length }];
    if (A) A.CATS.forEach(function (c) {
      var n = LESSONS.filter(function (l) { return l.cat === c.id; }).length;
      if (n) out.push({ id: c.id, name: c.name, count: n, img: A.IMG[c.img] });
    });
    return out;
  }
  function inGroup(l, g) { return !g || g === 'all' || (g === 'devices' ? !l.appl : l.cat === g); }
  function applianceLessons() { return LESSONS.filter(function (l) { return !!l.appl; }); }

  return {
    LESSONS: LESSONS, lessonById: lessonById, lessonForMission: lessonForMission,
    APPL_MISSIONS: APPL_MISSIONS, groups: groups, inGroup: inGroup, applianceLessons: applianceLessons
  };
});
