/* ============================================================================
 * ElecSim — offline electricity simulator engine (real-time circuit solver).
 *
 * Two solvers share one Modified Nodal Analysis (MNA) core:
 *   - solveDC : steady-state DC (resistors, sources, switches, diodes, caps
 *               open, inductors short, lamps, meters).
 *   - solveAC : sinusoidal steady-state phasor analysis at a given frequency
 *               (resistors, capacitors, inductors, AC sources, meters).
 *
 * Components are described by GRID coordinates so the on-screen editor and the
 * solver share one data model. buildNetlist() turns placed parts (each with
 * absolute terminal coordinates) into a node graph via union-find, then the
 * MNA core returns node voltages and every branch current / power.
 *
 * No external libraries. Works in the browser (window.ElecEngine) and in Node
 * (module.exports) so the build-time test can verify every shipped circuit.
 * ==========================================================================*/
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ElecEngine = api;
})(this, function () {
  'use strict';

  /* ----------------------------- complex math --------------------------- */
  function C(re, im) { return { re: re || 0, im: im || 0 }; }
  function cAdd(a, b) { return C(a.re + b.re, a.im + b.im); }
  function cSub(a, b) { return C(a.re - b.re, a.im - b.im); }
  function cMul(a, b) { return C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re); }
  function cDiv(a, b) {
    var d = b.re * b.re + b.im * b.im;
    return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
  }
  function cNeg(a) { return C(-a.re, -a.im); }
  function cAbs(a) { return Math.sqrt(a.re * a.re + a.im * a.im); }
  function cConj(a) { return C(a.re, -a.im); }
  function cPhase(a) { return Math.atan2(a.im, a.re); }

  /* --------------------- linear solver (complex) ------------------------ */
  // Square complex system A x = b via Gaussian elimination w/ partial pivot.
  function solveLinear(A, b) {
    var n = b.length;
    // augmented copy
    var M = [];
    for (var i = 0; i < n; i++) {
      M[i] = A[i].slice();
      M[i][n] = b[i];
    }
    for (var col = 0; col < n; col++) {
      // pivot
      var piv = col, best = cAbs(M[col][col]);
      for (var r = col + 1; r < n; r++) {
        var v = cAbs(M[r][col]);
        if (v > best) { best = v; piv = r; }
      }
      if (best < 1e-12) continue; // singular column (handled with tiny conductance)
      if (piv !== col) { var tmp = M[piv]; M[piv] = M[col]; M[col] = tmp; }
      var diag = M[col][col];
      for (var j = col; j <= n; j++) M[col][j] = cDiv(M[col][j], diag);
      for (var r2 = 0; r2 < n; r2++) {
        if (r2 === col) continue;
        var f = M[r2][col];
        if (cAbs(f) < 1e-15) continue;
        for (var k = col; k <= n; k++) M[r2][k] = cSub(M[r2][k], cMul(f, M[col][k]));
      }
    }
    var x = new Array(n);
    for (var i2 = 0; i2 < n; i2++) x[i2] = M[i2][n] || C(0, 0);
    return x;
  }

  /* ----------------------------- component model ----------------------- */
  // A "part" as placed on the grid. We compute its terminal absolute grid
  // coordinates. Two-terminal parts occupy one cell and touch two opposite
  // edges; their terminals are the shared boundary coordinates so adjacent
  // parts chain together naturally.
  //
  // rot: 0 = horizontal (terminals left/right), 1 = vertical (top/bottom),
  //      2 = horizontal reversed, 3 = vertical reversed.
  function termCoords(p) {
    // Allow explicit terminal coordinates (arbitrary 2-node parts).
    if (p.ax != null && p.bx != null) {
      return [{ x: p.ax | 0, y: p.ay | 0 }, { x: p.bx | 0, y: p.by | 0 }];
    }
    var x = p.x | 0, y = p.y | 0;
    var r = ((p.rot | 0) % 4 + 4) % 4;
    if (r === 0) return [{ x: x, y: y }, { x: x + 1, y: y }];
    if (r === 1) return [{ x: x, y: y }, { x: x, y: y + 1 }];
    if (r === 2) return [{ x: x + 1, y: y }, { x: x, y: y }];
    return [{ x: x, y: y + 1 }, { x: x, y: y }];
  }

  // Electrical value extraction (with defaults) ----------------------------
  function num(v, dflt) { var n = Number(v); return isFinite(n) ? n : dflt; }

  // Derive the *linear* two-terminal element the solver should use for DC.
  // Nonlinear parts (diode) are resolved by iteration in solveDC.
  function dcElement(p) {
    switch (p.type) {
      case 'wire': return { kind: 'g', g: 1e6 };            // ~0 ohm
      case 'switch': return (p.state === 'closed')
          ? { kind: 'g', g: 1e6 } : { kind: 'g', g: 1e-9 };  // open ~1e9 ohm
      case 'breaker': return (p.state !== 'open')
          ? { kind: 'g', g: 1e5 } : { kind: 'g', g: 1e-9 };  // closed MCB contact ~10 mOhm
      case 'resistor': return { kind: 'g', g: 1 / Math.max(num(p.value, 1000), 1e-6) };
      case 'lamp': {
        var r = Math.max(num(p.value, 100), 1e-6);
        return { kind: 'g', g: 1 / r, lamp: true, r: r };
      }
      case 'voltmeter': return { kind: 'g', g: 1e-9 };        // ~infinite
      case 'ammeter': return { kind: 'g', g: 1e6 };           // ~0 ohm
      case 'capacitor': return { kind: 'g', g: 1e-9 };        // open at DC
      case 'inductor': return { kind: 'g', g: 1e6 };          // short at DC
      case 'battery': return { kind: 'v', v: num(p.value, 9) };
      case 'acsrc': return { kind: 'v', v: 0 };               // 0 at DC steady
      case 'currentsrc': return { kind: 'i', i: num(p.value, 0) };
      case 'diode':
      case 'led':
        // initial guess: off (high resistance); iterated below
        return { kind: 'diode', g: 1e-9, vforward: p.type === 'led' ? 2.0 : 0.6, on: false };
      default: return { kind: 'g', g: 1e-9 };
    }
  }

  function acElement(p, w) {
    switch (p.type) {
      case 'wire': return { kind: 'y', y: C(1e6, 0) };
      case 'switch': return (p.state === 'closed')
          ? { kind: 'y', y: C(1e6, 0) } : { kind: 'y', y: C(1e-9, 0) };
      case 'breaker': return (p.state !== 'open')
          ? { kind: 'y', y: C(1e5, 0) } : { kind: 'y', y: C(1e-9, 0) };
      case 'resistor': return { kind: 'y', y: C(1 / Math.max(num(p.value, 1000), 1e-6), 0) };
      case 'lamp': return { kind: 'y', y: C(1 / Math.max(num(p.value, 100), 1e-6), 0) };
      case 'voltmeter': return { kind: 'y', y: C(1e-9, 0) };
      case 'ammeter': return { kind: 'y', y: C(1e6, 0) };
      case 'capacitor': return { kind: 'y', y: C(0, w * Math.max(num(p.value, 1e-6), 1e-12)) };
      case 'inductor': return { kind: 'y', y: cDiv(C(1, 0), C(0, w * Math.max(num(p.value, 1e-3), 1e-9))) };
      case 'battery': return { kind: 'v', v: C(0, 0) }; // DC only
      case 'acsrc': return { kind: 'v', v: C(num(p.value, 9), 0) };
      case 'currentsrc': return { kind: 'i', i: C(num(p.value, 0), 0) };
      case 'diode':
      case 'led': return { kind: 'y', y: C(1, 0) };
      default: return { kind: 'y', y: C(1e-9, 0) };
    }
  }

  /* --------------------------- netlist builder -------------------------- */
  // Input: array of parts (with x,y,rot,type,value,state,id). Ground parts
  // (type 'ground') fix their terminal coordinate to reference node 0.
  // Returns { nodes: [{x,y}], nodeOf: Map coord->nodeIndex, comps: [...] }.
  function buildNetlist(parts) {
    var coordMap = {};   // "x,y" -> node index
    var nodeList = [];
    function coordKey(x, y) { return x + ',' + y; }
    function getNode(x, y) {
      var k = coordKey(x, y);
      if (!(k in coordMap)) {
        coordMap[k] = nodeList.length;
        nodeList.push({ x: x, y: y });
      }
      return coordMap[k];
    }
    // All ground coordinates share reference node 0 (grounds are the same node).
    var groundNode = -1;
    parts.forEach(function (p) {
      if (p.type === 'ground') {
        var t = termCoords(p)[0];
        var k = t.x + ',' + t.y;
        if (groundNode === -1) {
          coordMap[k] = 0;
          nodeList[0] = { x: t.x, y: t.y };
          groundNode = 0;
        } else {
          coordMap[k] = 0;
        }
      }
    });
    var comps = [];
    parts.forEach(function (p) {
      if (p.type === 'ground') return;
      var t = termCoords(p);
      var a = getNode(t[0].x, t[0].y);
      var b = getNode(t[1].x, t[1].y);
      comps.push({ part: p, n1: a, n2: b });
    });
    // Reassign ground to index 0 by remapping all node indices (component
    // indices included) so the solver's reference node is the ground.
    if (groundNode > 0) {
      var order = [groundNode];
      for (var gi = 0; gi < nodeList.length; gi++) if (gi !== groundNode) order.push(gi);
      var remap = {};
      order.forEach(function (oldIdx, newIdx) { remap[oldIdx] = newIdx; });
      nodeList = order.map(function (oldIdx) { return nodeList[oldIdx]; });
      comps.forEach(function (c) { c.n1 = remap[c.n1]; c.n2 = remap[c.n2]; });
      for (var ck in coordMap) coordMap[ck] = remap[coordMap[ck]];
      groundNode = 0;
    }
    return { nodes: nodeList, coordMap: coordMap, comps: comps, groundNode: groundNode };
  }

  /* ----------------------------- DC solver ------------------------------ */
  function checkBreakerTrips(parts, result) {
    var tripped = {};
    var any = false;
    if (!result || !result.ok || !result.currents) return { any: false, tripped: tripped };
    parts.forEach(function (p) {
      if (p.type !== 'breaker' || p.state === 'open') return;
      var lim = Math.max(num(p.value, 16), 0.01);
      var c = result.currents[p.id];
      var iMag = c ? cAbs(c) : 0;
      if (iMag > lim * 1.0001) { tripped[p.id] = iMag; any = true; }
    });
    return { any: any, tripped: tripped };
  }

  function withTrippedOpen(parts, tripped) {
    return parts.map(function (p) {
      if (p.type === 'breaker' && tripped[p.id]) {
        var cp = {};
        for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) cp[k] = p[k];
        cp.state = 'open';
        return cp;
      }
      return p;
    });
  }

  function solveDC(parts, _skipTrip) {
    var net = buildNetlist(parts);
    var N = net.nodes.length;
    if (N <= 1) return emptyResult(net, parts, false);

    // Iterative diode/LED resolution (piecewise-linear with Vf + R_on).
    var diodeState = {};
    parts.forEach(function (p) {
      if (p.type === 'diode' || p.type === 'led') diodeState[p.id] = false;
    });

    var result = null;
    for (var iter = 0; iter < 10; iter++) {
      result = mnaSolve(net, parts, dcElement, false, 0, diodeState);
      if (!result.ok) break;
      var changed = false;
      parts.forEach(function (p) {
        if (p.type !== 'diode' && p.type !== 'led') return;
        var c = net.comps.filter(function (x) { return x.part.id === p.id; })[0];
        if (!c) return;
        var va = result.voltages[c.n1], vb = result.voltages[c.n2];
        var vak = (va.re - vb.re);
        var vf = (p.type === 'led') ? 2.0 : 0.6;
        // Turn on above Vf; stay on while forward voltage keeps positive current.
        var wantOn = diodeState[p.id] ? (vak >= vf - 1e-4) : (vak > vf);
        if (wantOn !== diodeState[p.id]) { diodeState[p.id] = wantOn; changed = true; }
      });
      if (!changed) break;
    }
    if (!_skipTrip) {
      var chk = checkBreakerTrips(parts, result);
      if (chk.any) {
        result = solveDC(withTrippedOpen(parts, chk.tripped), true);
        result.tripped = chk.tripped;
        return result;
      }
    }
    if (result) result.tripped = {};
    return result;
  }

  /* ----------------------------- AC solver ------------------------------ */
  function solveAC(parts, freq, _skipTrip) {
    var net = buildNetlist(parts);
    var N = net.nodes.length;
    if (N <= 1) return emptyResult(net, parts, true);
    var w = 2 * Math.PI * freq;
    var result = mnaSolve(net, parts, function (p) { return acElement(p, w); }, true, w, null);
    if (!_skipTrip) {
      var chk = checkBreakerTrips(parts, result);
      if (chk.any) {
        result = solveAC(withTrippedOpen(parts, chk.tripped), freq, true);
        result.tripped = chk.tripped;
        return result;
      }
    }
    if (result) result.tripped = {};
    return result;
  }

  /* ------------------------------ MNA core ------------------------------ */
  function mnaSolve(net, parts, elemFn, isAC, w, diodeState) {
    var N = net.nodes.length;
    var vSources = [], iSources = [];
    parts.forEach(function (p) {
      if (p.type === 'ground') return;
      var e = (isAC ? acElement(p, w) : dcElement(p));
      if (e.kind === 'v') vSources.push(p);
      else if (e.kind === 'i') iSources.push(p);
    });
    // Reference node (0) is removed from the unknowns; all node indices shift by -1.
    var nU = Math.max(0, N - 1);
    var nV = vSources.length;
    var M = nU + nV;
    if (M === 0) return emptyResult(net, parts, isAC);
    var G = [];
    for (var i = 0; i < M; i++) { G[i] = new Array(M); for (var j = 0; j < M; j++) G[i][j] = C(0, 0); }
    var b = new Array(M);
    for (var ib0 = 0; ib0 < M; ib0++) b[ib0] = C(0, 0);
    // Tiny SPICE Gmin to ground keeps disconnected sandbox nodes non-singular.
    for (var gminIdx = 0; gminIdx < nU; gminIdx++) G[gminIdx][gminIdx] = C(1e-12, 0);

    var baseV = nU;
    var vsIndex = {};
    vSources.forEach(function (p, k) { vsIndex[p.id] = k; });
    function col(i) { return i > 0 ? i - 1 : -1; }

    function resolveElem(p) {
      var e = elemFn(p);
      if (e.kind === 'diode' && diodeState) {
        var on = !!diodeState[p.id];
        var gOn = 1 / 0.5;
        return { kind: 'g', g: on ? gOn : 1e-9, vf: on ? (e.vforward || 0.6) : 0 };
      }
      return e;
    }

    // Passive / conductance / admittance elements (plus diode Norton offset).
    net.comps.forEach(function (c) {
      var p = c.part;
      var e = resolveElem(p);
      if (e.kind === 'v' || e.kind === 'i') return;
      if (c.n1 === c.n2) return;
      var y = e.y ? e.y : C(e.g, 0);
      var ca = col(c.n1), cb = col(c.n2);
      if (ca >= 0) {
        G[ca][ca] = cAdd(G[ca][ca], y);
        if (cb >= 0) G[ca][cb] = cSub(G[ca][cb], y);
      }
      if (cb >= 0) {
        G[cb][cb] = cAdd(G[cb][cb], y);
        if (ca >= 0) G[cb][ca] = cSub(G[cb][ca], y);
      }
      if (e.vf) {
        var iOff = C(e.g * e.vf, 0);
        if (ca >= 0) b[ca] = cAdd(b[ca], iOff);
        if (cb >= 0) b[cb] = cSub(b[cb], iOff);
      }
    });

    // Current sources (value flows n2 -> n1, injecting into n1).
    iSources.forEach(function (p) {
      var c = net.comps.filter(function (x) { return x.part.id === p.id; })[0];
      if (!c || c.n1 === c.n2) return;
      var I = C(num(p.value, 0), 0);
      var ca = col(c.n1), cb = col(c.n2);
      if (ca >= 0) b[ca] = cAdd(b[ca], I);
      if (cb >= 0) b[cb] = cSub(b[cb], I);
    });

    // Voltage sources (n1 = + terminal); unknown current at baseV + k.
    vSources.forEach(function (p) {
      var c = net.comps.filter(function (x) { return x.part.id === p.id; })[0];
      if (!c) return;
      var k = vsIndex[p.id];
      var V = isAC ? acElement(p, w).v : C(num(p.value, 0), 0);
      var ca = col(c.n1), cb = col(c.n2), srow = baseV + k;
      if (ca >= 0) { G[ca][srow] = cAdd(G[ca][srow], C(1, 0)); G[srow][ca] = cAdd(G[srow][ca], C(1, 0)); }
      if (cb >= 0) { G[cb][srow] = cSub(G[cb][srow], C(1, 0)); G[srow][cb] = cSub(G[srow][cb], C(1, 0)); }
      b[srow] = cAdd(b[srow], V);
    });

    var x;
    try { x = solveLinear(G, b); }
    catch (e) { return { ok: false, error: 'solver failed', voltages: {}, currents: {} }; }

    var nodeV = new Array(N);
    nodeV[0] = C(0, 0);
    for (var ni = 1; ni < N; ni++) nodeV[ni] = x[ni - 1] || C(0, 0);
    net.nodes.forEach(function (nd, i) { nd.v = nodeV[i]; });

    var voltages = {};
    for (var vi = 0; vi < N; vi++) voltages[vi] = nodeV[vi];

    var currents = {}, powers = {};
    net.comps.forEach(function (c) {
      var p = c.part;
      var e = resolveElem(p);
      var va = nodeV[c.n1], vb = nodeV[c.n2];
      var I = C(0, 0);
      if (e.kind === 'v') {
        var k = vsIndex[p.id];
        I = x[baseV + k] ? x[baseV + k] : C(0, 0); // current flowing n1(+) -> n2(-)
      } else if (e.kind === 'i') {
        I = cNeg(C(num(p.value, 0), 0)); // reported as n1 -> n2
      } else {
        var y = e.y ? e.y : C(e.g, 0);
        var dv = cSub(va, vb);
        if (e.vf) dv = cSub(dv, C(e.vf, 0));
        I = cMul(y, dv);
      }
      currents[p.id] = I;
      powers[p.id] = cMul(cConj(I), cSub(va, vb)); // complex power S = conj(I) * V
    });

    return {
      ok: true, isAC: isAC, freq: isAC ? (w / (2 * Math.PI)) : 0,
      voltages: voltages, currents: currents, powers: powers,
      nodes: net.nodes, groundNode: 0, comps: net.comps
    };
  }

  function emptyResult(net, parts, isAC) {
    var voltages = {}, currents = {}, powers = {};
    net.comps.forEach(function (c) { currents[c.part.id] = C(0, 0); powers[c.part.id] = C(0, 0); });
    net.nodes.forEach(function (nd, i) { voltages[i] = C(0, 0); nd.v = C(0, 0); });
    return { ok: true, isAC: isAC, freq: 0, voltages: voltages, currents: currents, powers: powers, nodes: net.nodes, groundNode: net.groundNode, comps: net.comps };
  }

  /* ------------------------- convenience helpers ----------------------- */
  // Equivalent resistance seen between two nodes of a purely-resistive network
  // (used for the "what is the total resistance?" teaching readouts).
  function equivalentResistance(parts, nodeAcoord, nodeBcoord) {
    var net = buildNetlist(parts);
    var a = net.coordMap[nodeAcoord.x + ',' + nodeAcoord.y];
    var b = net.coordMap[nodeBcoord.x + ',' + nodeBcoord.y];
    if (a == null || b == null) return null;
    // Inject 1 A current source between a(+)->b and solve; R = V(a)-V(b).
    var test = parts.concat([{ id: '__req__', type: 'currentsrc', x: 0, y: 0, value: 1,
      _force: { n1: a, n2: b } }]);
    // Build a custom netlist forcing the injected source's nodes.
    var N = net.nodes.length;
    var M = N + 1;
    var G = [], bb = [];
    for (var i = 0; i < M; i++) { G[i] = new Array(M); bb[i] = C(0, 0); for (var j = 0; j < M; j++) G[i][j] = C(0, 0); }
    net.comps.forEach(function (c) {
      var p = c.part; var e = dcElement(p);
      if (e.kind === 'v' || e.kind === 'i') return;
      if (c.n1 === c.n2) return;
      var y = C(e.g, 0); var x1 = c.n1, x2 = c.n2;
      G[x1][x1] = cAdd(G[x1][x1], y); G[x2][x2] = cAdd(G[x2][x2], y);
      G[x1][x2] = cSub(G[x1][x2], y); G[x2][x1] = cSub(G[x2][x1], y);
    });
    // current source 1A from b to a (injects +1 at a)
    bb[a] = cAdd(bb[a], C(1, 0)); bb[b] = cSub(bb[b], C(1, 0));
    var x = solveLinear(G, bb);
    var va = x[a] || C(0, 0), vb = x[b] || C(0, 0);
    return cAbs(cSub(va, vb));
  }

  function formatSI(v, unit) {
    var a = Math.abs(v);
    var out;
    if (a < 1e-11) out = '0 ';
    else if (a >= 1e9) out = (v / 1e9).toFixed(2) + ' G';
    else if (a >= 1e6) out = (v / 1e6).toFixed(2) + ' M';
    else if (a >= 1e3) out = (v / 1e3).toFixed(2) + ' k';
    else if (a >= 1) out = v.toFixed(2) + ' ';
    else if (a >= 1e-3) out = (v * 1e3).toFixed(2) + ' m';
    else if (a >= 1e-6) out = (v * 1e6).toFixed(2) + ' µ';
    else out = (v * 1e9).toFixed(2) + ' n';
    return (out + (unit || '')).trim();
  }

  return {
    C: C, cAdd: cAdd, cSub: cSub, cMul: cMul, cDiv: cDiv, cAbs: cAbs, cPhase: cPhase,
    solveLinear: solveLinear, buildNetlist: buildNetlist,
    termCoords: termCoords, solveDC: solveDC, solveAC: solveAC,
    equivalentResistance: equivalentResistance, formatSI: formatSI
  };
});
