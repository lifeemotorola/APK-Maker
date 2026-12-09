/* ============================================================================
 * ElecSim — Electrician's Toolkit & Live Fault-Finding Lab definitions.
 *
 * Pure offline calculators (4/5-band resistor color decoder + encoder, Ohm's
 * law & power wheel solver, AWG/mm2 wire voltage-drop & ampacity calculator,
 * LED series-resistor E12 sizer, appliance kWh/cost & battery backup estimator)
 * plus 6 hands-on MNA circuit troubleshooting challenges. No emoji anywhere.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var RESISTOR_COLORS = [
    { id: 'black',  name: 'Black',  hex: '#1c202b', text: '#ffffff', digit: 0, mult: 1,    tol: null },
    { id: 'brown',  name: 'Brown',  hex: '#7f461b', text: '#ffffff', digit: 1, mult: 10,   tol: 1 },
    { id: 'red',    name: 'Red',    hex: '#d92b2b', text: '#ffffff', digit: 2, mult: 100,  tol: 2 },
    { id: 'orange', name: 'Orange', hex: '#ef7d1a', text: '#1a1300', digit: 3, mult: 1e3,  tol: null },
    { id: 'yellow', name: 'Yellow', hex: '#f2c922', text: '#1a1300', digit: 4, mult: 1e4,  tol: null },
    { id: 'green',  name: 'Green',  hex: '#249e48', text: '#ffffff', digit: 5, mult: 1e5,  tol: 0.5 },
    { id: 'blue',   name: 'Blue',   hex: '#2468d8', text: '#ffffff', digit: 6, mult: 1e6,  tol: 0.25 },
    { id: 'violet', name: 'Violet', hex: '#7c39c9', text: '#ffffff', digit: 7, mult: 1e7,  tol: 0.1 },
    { id: 'grey',   name: 'Grey',   hex: '#7d8492', text: '#ffffff', digit: 8, mult: 1e8,  tol: 0.05 },
    { id: 'white',  name: 'White',  hex: '#f4f6fb', text: '#141a29', digit: 9, mult: 1e9,  tol: null },
    { id: 'gold',   name: 'Gold',   hex: '#d4a017', text: '#1a1300', digit: null, mult: 0.1,  tol: 5 },
    { id: 'silver', name: 'Silver', hex: '#a9b2c3', text: '#141a29', digit: null, mult: 0.01, tol: 10 }
  ];

  var COLOR_MAP = {};
  RESISTOR_COLORS.forEach(function (c) { COLOR_MAP[c.id] = c; });

  function decodeResistor(bands, is5Band) {
    if (is5Band) {
      var d1 = (COLOR_MAP[bands[0]] && COLOR_MAP[bands[0]].digit != null) ? COLOR_MAP[bands[0]].digit : 1;
      var d2 = (COLOR_MAP[bands[1]] && COLOR_MAP[bands[1]].digit != null) ? COLOR_MAP[bands[1]].digit : 0;
      var d3 = (COLOR_MAP[bands[2]] && COLOR_MAP[bands[2]].digit != null) ? COLOR_MAP[bands[2]].digit : 0;
      var m5 = (COLOR_MAP[bands[3]] && COLOR_MAP[bands[3]].mult != null) ? COLOR_MAP[bands[3]].mult : 1;
      var t5 = (COLOR_MAP[bands[4]] && COLOR_MAP[bands[4]].tol != null) ? COLOR_MAP[bands[4]].tol : 1;
      var val5 = (d1 * 100 + d2 * 10 + d3) * m5;
      return {
        ohms: val5,
        tol: t5,
        min: val5 * (1 - t5 / 100),
        max: val5 * (1 + t5 / 100)
      };
    }
    var a = (COLOR_MAP[bands[0]] && COLOR_MAP[bands[0]].digit != null) ? COLOR_MAP[bands[0]].digit : 4;
    var b = (COLOR_MAP[bands[1]] && COLOR_MAP[bands[1]].digit != null) ? COLOR_MAP[bands[1]].digit : 7;
    var m = (COLOR_MAP[bands[2]] && COLOR_MAP[bands[2]].mult != null) ? COLOR_MAP[bands[2]].mult : 100;
    var t = (COLOR_MAP[bands[3]] && COLOR_MAP[bands[3]].tol != null) ? COLOR_MAP[bands[3]].tol : 5;
    var val = (a * 10 + b) * m;
    return {
      ohms: val,
      tol: t,
      min: val * (1 - t / 100),
      max: val * (1 + t / 100)
    };
  }

  function encodeResistor4Band(ohms, tolId) {
    var v = Math.max(0.1, Number(ohms) || 100);
    var exp = Math.floor(Math.log10(v)) - 1;
    var sig = Math.round(v / Math.pow(10, exp));
    if (sig >= 100) { sig = Math.round(sig / 10); exp += 1; }
    if (sig < 10) { sig = 10; }
    var d1 = Math.floor(sig / 10) % 10;
    var d2 = sig % 10;
    var digitNames = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'];
    var multId = 'brown';
    var targetMult = Math.pow(10, exp);
    RESISTOR_COLORS.forEach(function (c) {
      if (c.mult != null && Math.abs(c.mult - targetMult) / targetMult < 1e-6) multId = c.id;
    });
    return [digitNames[d1], digitNames[d2], multId, tolId || 'gold'];
  }

  function resistorSVG(bands, is5Band) {
    var xs = is5Band ? [92, 118, 144, 172, 214] : [98, 130, 162, 210];
    var used = bands.slice(0, is5Band ? 5 : 4);
    var rects = used.map(function (cid, i) {
      var col = COLOR_MAP[cid] || COLOR_MAP.brown;
      var x = xs[i];
      var y = (i === 0 || i === used.length - 1) ? 14 : 18;
      var h = (i === 0 || i === used.length - 1) ? 44 : 36;
      return '<rect x="' + x + '" y="' + y + '" width="13" height="' + h + '" rx="2" fill="' + col.hex + '" stroke="rgba(0,0,0,0.22)" stroke-width="1"/>';
    }).join('');
    return '<svg viewBox="0 0 310 72" width="100%" height="72" aria-hidden="true">' +
      '<line x1="8" y1="36" x2="302" y2="36" stroke="#9aa6bc" stroke-width="6" stroke-linecap="round"/>' +
      '<line x1="8" y1="35" x2="302" y2="35" stroke="#dce4f2" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M68,18 C68,12 104,12 112,18 L198,18 C206,12 242,12 242,18 L242,54 C242,60 206,60 198,54 L112,54 C104,60 68,60 68,54 Z" fill="#e5c899" stroke="#b38d54" stroke-width="2"/>' +
      rects +
      '<path d="M74,21 L236,21" stroke="rgba(255,255,255,0.45)" stroke-width="3" stroke-linecap="round"/>' +
      '</svg>';
  }

  /* ---- Ohm's Law & Power Solver ---- */
  function solveOhm(inp) {
    var v = inp.v > 0 ? Number(inp.v) : null;
    var i = inp.i > 0 ? Number(inp.i) : null;
    var r = inp.r > 0 ? Number(inp.r) : null;
    var p = inp.p > 0 ? Number(inp.p) : null;
    var count = (v != null ? 1 : 0) + (i != null ? 1 : 0) + (r != null ? 1 : 0) + (p != null ? 1 : 0);
    if (count < 2) return { ok: false, msg: 'Enter any two positive values to calculate the remaining two.' };
    var formula = '';
    if (v != null && i != null) {
      r = v / i; p = v * i; formula = 'R = V / I  |  P = V * I';
    } else if (v != null && r != null) {
      i = v / r; p = (v * v) / r; formula = 'I = V / R  |  P = V^2 / R';
    } else if (v != null && p != null) {
      i = p / v; r = (v * v) / p; formula = 'I = P / V  |  R = V^2 / P';
    } else if (i != null && r != null) {
      v = i * r; p = i * i * r; formula = 'V = I * R  |  P = I^2 * R';
    } else if (i != null && p != null) {
      v = p / i; r = p / (i * i); formula = 'V = P / I  |  R = P / I^2';
    } else if (r != null && p != null) {
      i = Math.sqrt(p / r); v = Math.sqrt(p * r); formula = 'I = sqrt(P / R)  |  V = sqrt(P * R)';
    }
    return { ok: true, v: v, i: i, r: r, p: p, formula: formula };
  }

  /* ---- Wire Gauge & Voltage Drop ---- */
  var WIRE_GAUGES = [
    { awg: '18 AWG', mm2: 0.823, ampCu: 7,   ampAl: 5 },
    { awg: '16 AWG', mm2: 1.31,  ampCu: 10,  ampAl: 8 },
    { awg: '14 AWG', mm2: 2.08,  ampCu: 15,  ampAl: 12 },
    { awg: '12 AWG', mm2: 3.31,  ampCu: 20,  ampAl: 15 },
    { awg: '10 AWG', mm2: 5.26,  ampCu: 30,  ampAl: 25 },
    { awg: '8 AWG',  mm2: 8.37,  ampCu: 50,  ampAl: 40 },
    { awg: '6 AWG',  mm2: 13.3,  ampCu: 65,  ampAl: 50 },
    { awg: '4 AWG',  mm2: 21.2,  ampCu: 85,  ampAl: 65 },
    { awg: '2 AWG',  mm2: 33.6,  ampCu: 115, ampAl: 90 },
    { awg: '1/0 AWG', mm2: 53.5, ampCu: 150, ampAl: 120 },
    { awg: '2/0 AWG', mm2: 67.4, ampCu: 175, ampAl: 135 }
  ];

  function solveWireDrop(opts) {
    var mat = opts.material === 'al' ? 'al' : 'cu';
    var rho = mat === 'al' ? 0.0285 : 0.0175; // ohm * mm^2 / m
    var phases = opts.phases || '1P';
    var V = Math.max(1, Number(opts.voltage) || 120);
    var Iload = Math.max(0.01, Number(opts.current) || 12);
    var L = Math.max(0.5, Number(opts.lengthM) || 25);
    var g = WIRE_GAUGES.find(function (x) { return x.awg === opts.awg; }) || WIRE_GAUGES[3];

    var factor = (phases === '3P') ? Math.sqrt(3) : 2;
    var rOneWay = (rho * L) / g.mm2;
    var vDrop = Iload * rOneWay * factor;
    var pct = (vDrop / V) * 100;
    var vLoad = Math.max(0, V - vDrop);
    var pLoss = (phases === '3P') ? (3 * Iload * Iload * rOneWay) : (2 * Iload * Iload * rOneWay);
    var ampLimit = mat === 'al' ? g.ampAl : g.ampCu;
    var ampOk = Iload <= ampLimit;

    // Recommend minimum gauge meeting <= 3% drop AND ampacity
    var rec = null;
    for (var idx = 0; idx < WIRE_GAUGES.length; idx++) {
      var cand = WIRE_GAUGES[idx];
      var cAmp = mat === 'al' ? cand.ampAl : cand.ampCu;
      var cDrop = (Iload * ((rho * L) / cand.mm2) * factor / V) * 100;
      if (Iload <= cAmp && cDrop <= 3.0) { rec = cand; break; }
    }
    var status = (!ampOk) ? 'over-ampacity' : (pct <= 3.0 ? 'good' : (pct <= 5.0 ? 'warn' : 'high-drop'));
    return {
      gauge: g,
      vDrop: vDrop,
      pctDrop: pct,
      vLoad: vLoad,
      pLoss: pLoss,
      ampLimit: ampLimit,
      ampOk: ampOk,
      status: status,
      recommended: rec
    };
  }

  /* ---- LED Series Resistor Sizer ---- */
  var E12_BASE = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
  function nearestE12Up(ohms) {
    var target = Math.max(1, ohms);
    var dec = 1;
    while (dec < 1e7) {
      for (var i = 0; i < E12_BASE.length; i++) {
        var val = +(E12_BASE[i] * dec).toPrecision(4);
        if (val >= target * 0.999) return val;
      }
      dec *= 10;
    }
    return 1e6;
  }

  function solveLED(opts) {
    var vs = Math.max(0.5, Number(opts.vs) || 9);
    var vf = Math.max(0.5, Number(opts.vf) || 2.0);
    var count = Math.max(1, Math.floor(Number(opts.count) || 1));
    var targetMa = Math.max(0.5, Number(opts.targetMa) || 15);
    var vLedTotal = vf * count;
    if (vs <= vLedTotal + 0.1) {
      return { ok: false, msg: 'Supply voltage (' + vs.toFixed(1) + ' V) must exceed total LED forward voltage (' + vLedTotal.toFixed(1) + ' V).' };
    }
    var iTarget = targetMa / 1000;
    var rExact = (vs - vLedTotal) / iTarget;
    var rStd = nearestE12Up(rExact);
    var iActual = (vs - vLedTotal) / rStd;
    var pRes = iActual * iActual * rStd;
    var pSafe = pRes * 2; // 2x derating factor
    var pkg = pSafe <= 0.25 ? '1/4 W (0.25 W)' : (pSafe <= 0.5 ? '1/2 W (0.5 W)' : (pSafe <= 1 ? '1 W' : (pSafe <= 2 ? '2 W' : '5 W wirewound')));
    var bands = encodeResistor4Band(rStd, 'gold');
    return {
      ok: true,
      vs: vs,
      vf: vf,
      count: count,
      rExact: rExact,
      rStd: rStd,
      actualMa: iActual * 1000,
      pResW: pRes,
      pkg: pkg,
      bands: bands
    };
  }

  /* ---- Appliance Energy, Cost & Battery Backup ---- */
  function solveEnergy(opts) {
    var watts = Math.max(0, Number(opts.watts) || 100);
    var hrs = Math.max(0, Math.min(24, Number(opts.hoursPerDay) || 5));
    var rate = Math.max(0, Number(opts.ratePerKwh) || 0.18);
    var battV = Math.max(1, Number(opts.battV) || 12);
    var battAh = Math.max(0, Number(opts.battAh) || 100);

    var dayKwh = (watts * hrs) / 1000;
    var monKwh = dayKwh * 30;
    var yrKwh = dayKwh * 365;
    var usableWh = battV * battAh * 0.85;
    var runtimeHrs = watts > 0 ? (usableWh / watts) : 0;

    return {
      dayKwh: dayKwh,
      monKwh: monKwh,
      yrKwh: yrKwh,
      dayCost: dayKwh * rate,
      monCost: monKwh * rate,
      yrCost: yrKwh * rate,
      usableWh: usableWh,
      runtimeHrs: runtimeHrs
    };
  }

  /* ---- 6 Live Circuit Troubleshooting Challenges (Fault Lab) ---- */
  var FAULT_LABS = [
    {
      id: 'lab_open',
      n: 1,
      title: 'Dead Ceiling Lamp',
      difficulty: 'Beginner',
      tag: 'Continuity . House 120V AC',
      symptom: 'A homeowner flips the wall switch, yet the 120 V ceiling bulb stays completely dark (0 W). Both an open control switch and a missing neutral return jumper are interrupting the loop.',
      goal: 'Complete the missing neutral wire on the bottom rail and close the wall switch so the ceiling bulb shines at >= 120 W without tripping the C16A MCB.',
      hint: 'Select the Wire tool below the circuit and connect grid dot (2, 1) to (0, 1) on the bottom return line, then tap Switch: OFF (tap ON).',
      editable: true,
      freq: 50,
      parts: function () {
        return [
          { id: 'ac', type: 'acsrc', ax: 1, ay: 0, bx: 0, by: 0, value: 120 },
          { id: 'mcb', type: 'breaker', ax: 1, ay: 0, bx: 2, by: 0, value: 16, state: 'closed' },
          { id: 'sw', type: 'switch', ax: 2, ay: 0, bx: 3, by: 0, state: 'open' },
          { id: 'lmp', type: 'lamp', ax: 3, ay: 0, bx: 4, by: 0, value: 100 },
          { id: 'w1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
          { id: 'w2a', type: 'wire', ax: 4, ay: 1, bx: 2, by: 1 },
          // Neutral gap between (2,1) and (0,1)!
          { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
          { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
        ];
      },
      evaluate: function (ctx) {
        var lamp = ctx.findPart('lmp');
        var pw = lamp ? ctx.powerOf(lamp) : 0;
        var tripped = ctx.anyTripped();
        var pass = !tripped && pw >= 120;
        return {
          pass: pass,
          status: pass ? 'Ceiling bulb restored (' + pw.toFixed(1) + ' W) — circuit healthy!'
                       : (tripped ? 'MCB tripped! Remove any short circuit and reset the breaker.'
                                  : 'Lamp power: ' + pw.toFixed(2) + ' W (target >= 120 W). Trace the open return path and switch.')
        };
      }
    },
    {
      id: 'lab_trip',
      n: 2,
      title: 'Nuisance Tripping MCB',
      difficulty: 'Beginner',
      tag: 'Overcurrent . C16A Protection',
      symptom: 'Every time the 16 A miniature circuit breaker is turned ON, a 4-ohm faulted load draws 30 A and trips the MCB open immediately.',
      goal: 'Adjust the Ceiling Lamp impedance so steady current stays safely <= 14 A (at least 60 W illumination) and keep the MCB closed without tripping.',
      hint: 'Drag the Ceiling lamp resistance slider up from 4 ohms to ~80-120 ohms (e.g. 100 ohms = 1.20 A, 144 W) so current is well below 16 A.',
      editable: false,
      freq: 50,
      parts: function () {
        return [
          { id: 'ac', type: 'acsrc', ax: 1, ay: 0, bx: 0, by: 0, value: 120 },
          { id: 'mcb', type: 'breaker', ax: 1, ay: 0, bx: 2, by: 0, value: 16, state: 'closed' },
          { id: 'sw', type: 'switch', ax: 2, ay: 0, bx: 3, by: 0, state: 'closed' },
          { id: 'lmp', type: 'lamp', ax: 3, ay: 0, bx: 4, by: 0, value: 4 },
          { id: 'w1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
          { id: 'w2a', type: 'wire', ax: 4, ay: 1, bx: 2, by: 1 },
          { id: 'w2b', type: 'wire', ax: 2, ay: 1, bx: 0, by: 1 },
          { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
          { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
        ];
      },
      evaluate: function (ctx) {
        var lamp = ctx.findPart('lmp');
        var mcb = ctx.findPart('mcb');
        var pw = lamp ? ctx.powerOf(lamp) : 0;
        var cur = lamp ? ctx.currentOf(lamp) : 0;
        var tripped = ctx.anyTripped() || (mcb && mcb.state === 'open');
        var pass = !tripped && cur > 0.4 && cur <= 14 && pw >= 60;
        return {
          pass: pass,
          status: pass ? 'Breaker holding steady at ' + cur.toFixed(2) + ' A (' + pw.toFixed(0) + ' W)!'
                       : (ctx.anyTripped() ? 'MCB TRIPPED on overload! Increase load resistance above 9 ohms.'
                                           : 'Current: ' + cur.toFixed(2) + ' A, Power: ' + pw.toFixed(1) + ' W (need <= 14 A and >= 60 W with MCB ON).')
        };
      }
    },
    {
      id: 'lab_led',
      n: 3,
      title: 'Reversed & Dim Red LED',
      difficulty: 'Intermediate',
      tag: 'Polarity . PN Diode Sizing',
      symptom: 'An indicator panel 5mm red LED will not light because the 9 V DC battery was snapped in backwards and a 4700-ohm resistor was installed by mistake.',
      goal: 'Flip the battery polarity so the LED is forward-biased, then tune the series resistor for a healthy 12 mA to 22 mA LED drive current.',
      hint: 'Click Flip +/- on the Battery control card, then lower the Resistor slider into the ~330-560 ohm range until LED current reads 12-22 mA.',
      editable: false,
      freq: 50,
      parts: function () {
        return [
          { id: 'b', type: 'battery', ax: 0, ay: 0, bx: 1, by: 0, value: 9 },
          { id: 'sw', type: 'switch', ax: 1, ay: 0, bx: 2, by: 0, state: 'closed' },
          { id: 'r', type: 'resistor', ax: 2, ay: 0, bx: 3, by: 0, value: 4700 },
          { id: 'd', type: 'led', ax: 3, ay: 0, bx: 4, by: 0 },
          { id: 'w1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
          { id: 'w2a', type: 'wire', ax: 4, ay: 1, bx: 2, by: 1 },
          { id: 'w2b', type: 'wire', ax: 2, ay: 1, bx: 0, by: 1 },
          { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
          { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
        ];
      },
      evaluate: function (ctx) {
        var led = ctx.findPart('d');
        var ma = (led ? ctx.currentOf(led) : 0) * 1000;
        var pass = ma >= 12 && ma <= 22;
        return {
          pass: pass,
          status: pass ? 'LED forward-biased at ' + ma.toFixed(1) + ' mA — crisp ruby glow!'
                       : (ma < 0.1 ? 'LED current is 0.0 mA (reverse-biased or open). Flip +/- on the battery!'
                                   : 'LED current is ' + ma.toFixed(1) + ' mA (target 12.0 - 22.0 mA). Adjust series resistor.')
        };
      }
    },
    {
      id: 'lab_splice',
      n: 4,
      title: 'High-Resistance Corroded Splice',
      difficulty: 'Intermediate',
      tag: 'Voltage Drop . Series Fault',
      symptom: 'Moisture corroded a junction box splice into a 1200-ohm series resistance, starving the 100-ohm ceiling bulb down to less than 1 W.',
      goal: 'Eliminate the voltage drop across the corroded series resistor (reduce it to <= 8 ohms) so the ceiling bulb receives >= 120 W at 120 V AC.',
      hint: 'Use the Probe button to see over 110 V lost across the 1200-ohm series resistor, then drag the Resistor slider down below 8 ohms.',
      editable: false,
      freq: 50,
      parts: function () {
        return [
          { id: 'ac', type: 'acsrc', ax: 1, ay: 0, bx: 0, by: 0, value: 120 },
          { id: 'mcb', type: 'breaker', ax: 1, ay: 0, bx: 2, by: 0, value: 16, state: 'closed' },
          { id: 'bad_joint', type: 'resistor', ax: 2, ay: 0, bx: 3, by: 0, value: 1200 },
          { id: 'lmp', type: 'lamp', ax: 3, ay: 0, bx: 4, by: 0, value: 100 },
          { id: 'w1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
          { id: 'w2a', type: 'wire', ax: 4, ay: 1, bx: 2, by: 1 },
          { id: 'w2b', type: 'wire', ax: 2, ay: 1, bx: 0, by: 1 },
          { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
          { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
        ];
      },
      evaluate: function (ctx) {
        var lamp = ctx.findPart('lmp');
        var pw = lamp ? ctx.powerOf(lamp) : 0;
        var pass = !ctx.anyTripped() && pw >= 120;
        return {
          pass: pass,
          status: pass ? 'Splice voltage drop eliminated — ceiling bulb at ' + pw.toFixed(1) + ' W!'
                       : 'Lamp only receiving ' + pw.toFixed(2) + ' W (target >= 120 W). Lower the corroded series resistance!'
        };
      }
    },
    {
      id: 'lab_dual',
      n: 5,
      title: 'Two-Room Parallel Lamp Repair',
      difficulty: 'Advanced',
      tag: 'Parallel Wiring . 2 Bulbs',
      symptom: 'Hallway Bulb 1 works, but Bedroom Bulb 2 on the lower branch is missing its live feed wire and its wall switch is OFF.',
      goal: 'Wire the live jumper to feed Branch 2 in parallel and close both wall switches so BOTH ceiling bulbs shine at >= 110 W simultaneously.',
      hint: 'Select Wire and connect (2, 0) down to (2, 1) to feed the second switch from the MCB output, then turn Switch 2 ON.',
      editable: true,
      freq: 50,
      parts: function () {
        return [
          { id: 'ac', type: 'acsrc', ax: 1, ay: 0, bx: 0, by: 0, value: 120 },
          { id: 'mcb', type: 'breaker', ax: 1, ay: 0, bx: 2, by: 0, value: 20, state: 'closed' },
          // Branch 1 (top row y=0)
          { id: 'sw1', type: 'switch', ax: 2, ay: 0, bx: 3, by: 0, state: 'closed' },
          { id: 'lmp1', type: 'lamp', ax: 3, ay: 0, bx: 4, by: 0, value: 100 },
          // Branch 2 (middle row y=1 — missing jumper from (2,0) to (2,1)!)
          { id: 'sw2', type: 'switch', ax: 2, ay: 1, bx: 3, by: 1, state: 'open' },
          { id: 'lmp2', type: 'lamp', ax: 3, ay: 1, bx: 4, by: 1, value: 100 },
          // Neutral return bus along x=4 -> y=2 -> x=0
          { id: 'wn1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
          { id: 'wn2', type: 'wire', ax: 4, ay: 1, bx: 4, by: 2 },
          { id: 'wb1', type: 'wire', ax: 4, ay: 2, bx: 2, by: 2 },
          { id: 'wb2', type: 'wire', ax: 2, ay: 2, bx: 0, by: 2 },
          { id: 'wl1', type: 'wire', ax: 0, ay: 2, bx: 0, by: 1 },
          { id: 'wl2', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
          { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
        ];
      },
      evaluate: function (ctx) {
        var l1 = ctx.findPart('lmp1'), l2 = ctx.findPart('lmp2');
        var p1 = l1 ? ctx.powerOf(l1) : 0;
        var p2 = l2 ? ctx.powerOf(l2) : 0;
        var tripped = ctx.anyTripped();
        var pass = !tripped && p1 >= 110 && p2 >= 110;
        return {
          pass: pass,
          status: pass ? 'Both parallel bulbs illuminated (' + p1.toFixed(0) + ' W + ' + p2.toFixed(0) + ' W)!'
                       : (tripped ? 'MCB tripped! Check for accidental live-to-neutral short.'
                                  : 'Bulb 1: ' + p1.toFixed(0) + ' W, Bulb 2: ' + p2.toFixed(0) + ' W (both need >= 110 W).')
        };
      }
    },
    {
      id: 'lab_rlc',
      n: 6,
      title: 'AC Series Resonance Tuning',
      difficulty: 'Advanced',
      tag: 'Phasors . X_L = X_C',
      symptom: 'An industrial 24 V AC series RLC tank (R = 20 ohms, L = 15 mH, C = 15 uF) is detuned at 50 Hz, suffering reactive phase lag/lead and low current.',
      goal: 'Tune the AC frequency slider until inductive and capacitive reactances cancel (Power Factor >= 0.97 and loop current >= 1.10 A).',
      hint: 'Compute f0 = 1 / (2 * pi * sqrt(0.015 * 0.000015)) ~ 335 Hz, then slide AC frequency to ~335 Hz and watch the oscilloscope align in phase!',
      editable: false,
      freq: 50,
      parts: function () {
        return [
          { id: 'a', type: 'acsrc', ax: 1, ay: 0, bx: 0, by: 0, value: 24 },
          { id: 'r', type: 'resistor', ax: 1, ay: 0, bx: 2, by: 0, value: 20 },
          { id: 'l', type: 'inductor', ax: 2, ay: 0, bx: 3, by: 0, value: 0.015 },
          { id: 'c', type: 'capacitor', ax: 3, ay: 0, bx: 4, by: 0, value: 1.5e-5 },
          { id: 'am', type: 'ammeter', ax: 4, ay: 0, bx: 5, by: 0 },
          { id: 'w1', type: 'wire', ax: 5, ay: 0, bx: 5, by: 1 },
          { id: 'w2a', type: 'wire', ax: 5, ay: 1, bx: 2, by: 1 },
          { id: 'w2b', type: 'wire', ax: 2, ay: 1, bx: 0, by: 1 },
          { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
          { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
        ];
      },
      evaluate: function (ctx) {
        var am = ctx.findPart('am');
        var cur = am ? ctx.currentOf(am) : 0;
        var pf = ctx.powerFactor();
        var pass = pf >= 0.97 && cur >= 1.10;
        return {
          pass: pass,
          status: pass ? 'Resonance locked! PF = ' + pf.toFixed(2) + ', Current = ' + cur.toFixed(2) + ' A at ' + ctx.freq().toFixed(0) + ' Hz!'
                       : 'At ' + ctx.freq().toFixed(0) + ' Hz: PF = ' + pf.toFixed(2) + ', Current = ' + cur.toFixed(2) + ' A (target PF >= 0.97, I >= 1.10 A).'
        };
      }
    }
  ];

  var API = {
    RESISTOR_COLORS: RESISTOR_COLORS,
    COLOR_MAP: COLOR_MAP,
    decodeResistor: decodeResistor,
    encodeResistor4Band: encodeResistor4Band,
    resistorSVG: resistorSVG,
    solveOhm: solveOhm,
    WIRE_GAUGES: WIRE_GAUGES,
    solveWireDrop: solveWireDrop,
    solveLED: solveLED,
    solveEnergy: solveEnergy,
    FAULT_LABS: FAULT_LABS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  global.ElecTools = API;
})(typeof window !== 'undefined' ? window : globalThis);
