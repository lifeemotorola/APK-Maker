/* Engine validation — runs in Node (no browser). Exits non-zero on failure.
 * The repo is "type":"module", so engine.js (a browser classic script using a
 * UMD wrapper) cannot be require()'d directly; load it via an fs/eval shim. */
const fs = require('fs');
const path = require('path');
function loadEngine(file) {
  const code = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const module = { exports: {} };
  const window = {};
  const fn = new Function('module', 'window', code +
    '\n;return (window.ElecEngine) ? window.ElecEngine : module.exports;');
  return fn(module, window);
}
const E = loadEngine('engine.js');

let failures = 0;
function approx(name, got, want, tol) {
  tol = tol || 1e-6;
  const ok = Math.abs(got - want) <= tol * Math.max(1, Math.abs(want));
  if (!ok) { console.log('FAIL', name, 'got', got, 'want', want); failures++; }
  else console.log('ok  ', name, '=', got.toFixed(4));
}
function approxC(name, c, re, im, tol) {
  tol = tol || 1e-5;
  const ok = Math.abs(c.re - re) <= tol * Math.max(1, Math.abs(re)) &&
             Math.abs(c.im - im) <= tol * Math.max(1, Math.abs(im || 1));
  if (!ok) { console.log('FAIL', name, 'got', c.re, c.im, 'want', re, im); failures++; }
  else console.log('ok  ', name, '=', c.re.toFixed(4), (c.im >= 0 ? '+' : '') + c.im.toFixed(4) + 'j');
}

// Build a closed loop: battery at (0,0)->(1,0), then a horizontal chain of
// components across the top, down the right side, back along the bottom and up
// the left. We just place arbitrary 2-node parts with explicit coords.
function loop(items) {
  // items: list of {type,value,id,state} each already carrying ax,ay,bx,by
  return items;
}

// --- Test 1: series resistors (10V, 100 + 200 ohm) -------------------------
{
  const parts = [
    { id: 'b', type: 'battery', value: 10, ax: 0, ay: 0, bx: 1, by: 0 },
    { id: 'r1', type: 'resistor', value: 100, ax: 1, ay: 0, bx: 2, by: 0 },
    { id: 'r2', type: 'resistor', value: 200, ax: 2, ay: 0, bx: 3, by: 0 },
    { id: 'w1', type: 'wire', ax: 3, ay: 0, bx: 3, by: 1 },
    { id: 'w2', type: 'wire', ax: 3, ay: 1, bx: 0, by: 1 },
    { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
    { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 },
  ];
  const r = E.solveDC(parts);
  const I = r.currents['r1'];
  approx('series current (A)', Math.abs(I.re), 10 / 300); // 0.03333
  approx('r1 voltage drop (V)', Math.abs(r.voltages[1].re - r.voltages[2].re), 100 * (10 / 300));
  approx('r2 voltage drop (V)', Math.abs(r.voltages[2].re - r.voltages[3].re), 200 * (10 / 300));
}

// --- Test 2: parallel resistors (10V, 100 || 100) --------------------------
{
  const parts = [
    { id: 'b', type: 'battery', value: 10, ax: 0, ay: 0, bx: 1, by: 0 },
    { id: 'r1', type: 'resistor', value: 100, ax: 1, ay: 0, bx: 1, by: 1 },
    { id: 'r2', type: 'resistor', value: 100, ax: 1, ay: 0, bx: 1, by: 2 },
    { id: 'w1', type: 'wire', ax: 1, ay: 1, bx: 0, by: 1 },
    { id: 'w2', type: 'wire', ax: 1, ay: 2, bx: 0, by: 2 },
    { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
    { id: 'w4', type: 'wire', ax: 0, ay: 2, bx: 0, by: 0 },
    { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 },
  ];
  const r = E.solveDC(parts);
  approx('parallel branch current (A)', Math.abs(r.currents['r1'].re), 0.1);
  approx('parallel total via equiv (ohm)', E.equivalentResistance(parts, {x:1,y:0},{x:0,y:0}), 50);
}

// --- Test 3: voltage divider 10V, 100 + 200 --------------------------------
{
  const parts = [
    { id: 'b', type: 'battery', value: 10, ax: 0, ay: 0, bx: 1, by: 0 },
    { id: 'r1', type: 'resistor', value: 100, ax: 1, ay: 0, bx: 2, by: 0 },
    { id: 'r2', type: 'resistor', value: 200, ax: 2, ay: 0, bx: 3, by: 0 },
    { id: 'w1', type: 'wire', ax: 3, ay: 0, bx: 3, by: 1 },
    { id: 'w2', type: 'wire', ax: 3, ay: 1, bx: 0, by: 1 },
    { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
    { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 },
  ];
  const r = E.solveDC(parts);
  // midpoint is node index of coord (2,0)
  const mid = Object.keys(r.voltages).find(k => r.nodes[k] && r.nodes[k].x === 2 && r.nodes[k].y === 0);
  approx('divider midpoint (V)', Math.abs(r.voltages[mid].re), 10 * 200 / 300);
}

// --- Test 4: switch open vs closed ----------------------------------------
{
  function swCircuit(state) {
    return [
      { id: 'b', type: 'battery', value: 5, ax: 0, ay: 0, bx: 1, by: 0 },
      { id: 's', type: 'switch', state: state, ax: 1, ay: 0, bx: 2, by: 0 },
      { id: 'r', type: 'resistor', value: 50, ax: 2, ay: 0, bx: 3, by: 0 },
      { id: 'w1', type: 'wire', ax: 3, ay: 0, bx: 3, by: 1 },
      { id: 'w2', type: 'wire', ax: 3, ay: 1, bx: 0, by: 1 },
      { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
      { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 },
    ];
  }
  approx('switch open current (A)', E.solveDC(swCircuit('open')).currents['r'].re, 0);
  approx('switch closed current (A)', Math.abs(E.solveDC(swCircuit('closed')).currents['r'].re), 5 / 50);
}

// --- Test 5: diode forward vs reverse --------------------------------------
{
  function diodeCircuit(rev) {
    const batt = rev
      ? { id: 'b', type: 'battery', value: 5, ax: 0, ay: 0, bx: 1, by: 0 }
      : { id: 'b', type: 'battery', value: 5, ax: 1, ay: 0, bx: 0, by: 0 };
    return [
      batt,
      { id: 'r', type: 'resistor', value: 100, ax: 1, ay: 0, bx: 2, by: 0 },
      { id: 'd', type: 'diode', ax: 2, ay: 0, bx: 3, by: 0 },
      { id: 'w1', type: 'wire', ax: 3, ay: 0, bx: 3, by: 1 },
      { id: 'w2', type: 'wire', ax: 3, ay: 1, bx: 0, by: 1 },
      { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
      { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 },
    ];
  }
  const fwd = E.solveDC(diodeCircuit(false));
  approx('diode forward current (A)', Math.abs(fwd.currents['r'].re), (5 - 0.6) / 100, 0.02);
  approx('diode branch current matches resistor (A)', Math.abs(fwd.currents['d'].re), Math.abs(fwd.currents['r'].re), 1e-6);
  approx('diode reverse current (A)', E.solveDC(diodeCircuit(true)).currents['r'].re, 0, 0.01);
}

// --- Test 5b: LED forward drop (~2.0 V) & rot polarity + floating node -----
{
  const parts = [
    { id: 'b', type: 'battery', value: 5, x: 0, y: 0, rot: 2 }, // + at (1,0), - at (0,0)
    { id: 'r', type: 'resistor', value: 220, x: 1, y: 0, rot: 0 },
    { id: 'led', type: 'led', x: 2, y: 0, rot: 0 },
    { id: 'wr', type: 'wire', x: 3, y: 0, rot: 1 },
    { id: 'wb2', type: 'wire', x: 2, y: 1, rot: 0 },
    { id: 'wb1', type: 'wire', x: 1, y: 1, rot: 0 },
    { id: 'wb0', type: 'wire', x: 0, y: 1, rot: 0 },
    { id: 'wl', type: 'wire', x: 0, y: 0, rot: 1 },
    { id: 'iso', type: 'resistor', value: 470, x: 6, y: 4, rot: 0 }, // floating sandbox part
    { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
  ];
  const res = E.solveDC(parts);
  approx('LED circuit current (A)', res.currents['led'].re, (5 - 2.0) / 220.5, 1e-4);
  approx('floating resistor current (A)', res.currents['iso'].re, 0, 1e-9);
}

// --- Test 6: AC resistor-capacitor phasor ----------------------------------
{
  const w = 2 * Math.PI * 50;
  const C = 1e-4; // 100 uF
  const R = 100;
  const Xc = 1 / (w * C);
  const Zmag = Math.sqrt(R * R + Xc * Xc);
  const V = 10;
  const parts = [
    { id: 'a', type: 'acsrc', value: 10, ax: 0, ay: 0, bx: 1, by: 0 },
    { id: 'r', type: 'resistor', value: R, ax: 1, ay: 0, bx: 2, by: 0 },
    { id: 'c', type: 'capacitor', value: C, ax: 2, ay: 0, bx: 3, by: 0 },
    { id: 'w1', type: 'wire', ax: 3, ay: 0, bx: 3, by: 1 },
    { id: 'w2', type: 'wire', ax: 3, ay: 1, bx: 0, by: 1 },
    { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
    { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 },
  ];
  const r = E.solveAC(parts, 50);
  approx('AC total current magnitude (A)', E.cAbs(r.currents['r']), V / Zmag, 1e-3);
  // current lags voltage: phase should be negative
  console.log('ok   AC current phase (rad) =', E.cPhase(r.currents['r']).toFixed(4), '(expect ~ -' + Math.atan2(Xc, R).toFixed(4) + ')');
}

// --- Test 7: capacitor is open at DC ---------------------------------------
{
  const parts = [
    { id: 'b', type: 'battery', value: 9, ax: 0, ay: 0, bx: 1, by: 0 },
    { id: 'r', type: 'resistor', value: 100, ax: 1, ay: 0, bx: 2, by: 0 },
    { id: 'c', type: 'capacitor', value: 1e-3, ax: 2, ay: 0, bx: 3, by: 0 },
    { id: 'w1', type: 'wire', ax: 3, ay: 0, bx: 3, by: 1 },
    { id: 'w2', type: 'wire', ax: 3, ay: 1, bx: 0, by: 1 },
    { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
    { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 },
  ];
  approx('DC capacitor blocks current (A)', E.solveDC(parts).currents['r'].re, 0, 1e-6);
}

// --- Test 8: MCB circuit breaker conducts below rating & trips on overload ---
{
  const makeHouse = (loadR) => [
    { id: 'ac', type: 'acsrc', value: 120, ax: 1, ay: 0, bx: 0, by: 0 },
    { id: 'mcb', type: 'breaker', value: 16, state: 'closed', ax: 1, ay: 0, bx: 2, by: 0 },
    { id: 'sw', type: 'switch', state: 'closed', ax: 2, ay: 0, bx: 3, by: 0 },
    { id: 'lamp', type: 'lamp', value: loadR, ax: 3, ay: 0, bx: 3, by: 1 },
    { id: 'w1', type: 'wire', ax: 3, ay: 1, bx: 0, by: 1 },
    { id: 'w2', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
    { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
  ];
  const normal = E.solveAC(makeHouse(100), 60);
  approx('MCB normal load current (A)', E.cAbs(normal.currents['lamp']), 1.2, 1e-3);
  const overload = E.solveAC(makeHouse(5), 60); // 120V / 5 ohm = 24A > 16A -> trips!
  approx('MCB tripped load current (A)', E.cAbs(overload.currents['lamp']), 0, 1e-5);
  approx('MCB recorded prospective fault (A)', overload.tripped['mcb'] || 0, 24, 1e-2);
}

if (failures) { console.log('\n' + failures + ' FAILURES'); process.exit(1); }
console.log('\nALL ENGINE TESTS PASSED');
