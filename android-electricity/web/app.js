/* ============================================================================
 * ElecSim — offline, real-time electricity learning app (beginner -> pro).
 *
 * A live circuit simulator (DC + AC phasor, Modified Nodal Analysis from
 * engine.js) powers every lesson and a free-build Sandbox. Lessons progress
 * from charge & Ohm's law to AC, reactance, transformers, motors and
 * transistors. Quizzes gate progression; a final exam unlocks a printable
 * certificate. Progress is cached in the WebView's local SQLite database
 * (WebSQL) with a localStorage fallback. Icons are inline SVG only (no emoji).
 * ==========================================================================*/
(function () {
  'use strict';

  var APP_VERSION = '1.0';
  var APP_AUTHOR = 'Emmanuel Suah';
  var Engine = window.ElecEngine;

  /* ------------------------------ dom helpers ---------------------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');
  var toastTimer = null;
  function toast(msg, icon) {
    toastEl.innerHTML = (icon ? '<span class="t-ico">' + I(icon) + '</span>' : '') + '<span>' + esc(msg) + '</span>';
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  }
  toastEl.addEventListener('click', function () { clearTimeout(toastTimer); toastEl.classList.remove('show'); });
  function dismissSplash() {
    var sp = document.getElementById('splash');
    if (!sp || sp.classList.contains('done')) return;
    sp.classList.add('done');
    setTimeout(function () { sp.remove(); }, 700);
  }
  function h(html) { app.innerHTML = html; bindTop(); bindNav(); dismissSplash(); window.scrollTo(0, 0); }

  /* --------------------------- local storage ----------------------------- */
  var sqlDB = null, useFallback = false;
  function dbOpen() {
    return new Promise(function (resolve) {
      if (sqlDB || useFallback) return resolve();
      try {
        if (typeof window.openDatabase === 'function') {
          sqlDB = window.openDatabase('elecsim', '1.0', 'ElecSim progress', 3 * 1024 * 1024);
          sqlDB.transaction(function (tx) {
            tx.executeSql('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)');
          }, function () { useFallback = true; sqlDB = null; resolve(); }, function () { resolve(); });
        } else { useFallback = true; resolve(); }
      } catch (e) { useFallback = true; sqlDB = null; resolve(); }
    });
  }
  function kvGet(k) {
    return dbOpen().then(function () {
      if (useFallback) { try { return JSON.parse(localStorage.getItem('es_' + k) || 'null'); } catch (e) { return null; } }
      return new Promise(function (res) {
        sqlDB.transaction(function (tx) {
          tx.executeSql('SELECT v FROM kv WHERE k = ?', [k], function (t, rs) {
            res(rs.rows.length ? JSON.parse(rs.rows.item(0).v) : null);
          });
        }, function () { try { res(JSON.parse(localStorage.getItem('es_' + k) || 'null')); } catch (e) { res(null); } });
      });
    });
  }
  function kvSet(k, v) {
    return dbOpen().then(function () {
      var s = JSON.stringify(v);
      try { localStorage.setItem('es_' + k, s); } catch (e) {}
      if (useFallback) return;
      return new Promise(function (res) {
        sqlDB.transaction(function (tx) { tx.executeSql('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', [k, s]); },
          function () {}, function () { res(); });
      });
    });
  }

  /* ------------------------------ state ---------------------------------- */
  function defaultState() { return { quiz: {}, done: {}, exam: null, name: '', theme: 'day', simView: 'real', stars: {}, days: {}, sandbox: null }; }
  var S = defaultState();

  /* ------------------------------ course data ---------------------------- */
  var COURSE = null, GUIDE = null;
  function loadCourse() {
    return fetch('/data/topics.json').then(function (r) { return r.json(); }).then(function (j) { COURSE = j; });
  }
  function loadGuide() {
    return fetch('/data/guide.json').then(function (r) { return r.json(); }).then(function (j) { GUIDE = j; }).catch(function () { GUIDE = { chapters: [] }; });
  }
  function topicById(id) { return COURSE.topics.find(function (t) { return t.id === id; }); }
  function lessonDone(t) { return !!S.done[t.id]; }
  function lessonUnlocked(t) {
    if (t.gi <= 1) return true;
    var prev = COURSE.topics[t.gi - 2];
    return lessonDone(prev);
  }
  function levelOf(t) { return COURSE.levels.find(function (l) { return l.id === t.level; }); }
  function doneCount() { return COURSE.topics.filter(lessonDone).length; }
  function dayStr(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function recordDay() {
    var t = dayStr(new Date());
    if (!S.days[t]) { S.days[t] = true; kvSet('state', S); }
  }
  function streak() {
    var n = 0, d = new Date();
    if (!S.days[dayStr(d)]) d.setDate(d.getDate() - 1);
    while (S.days[dayStr(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  /* ============================== SIMULATOR ============================== */
  /* Real-time circuit engine + grid editor + electron animation + scope.   */
  function cloneParts(p) { return p.map(function (x) { return Object.assign({}, x); }); }
  function partAnchor(p) {
    if (p.ax != null) return { cx: Math.min(p.ax, p.bx), cy: Math.min(p.ay, p.by) };
    return { cx: p.x | 0, cy: p.y | 0 };
  }
  var DEFAULT_VALUE = {
    battery: 9, acsrc: 120, resistor: 1000, lamp: 100, capacitor: 1e-5,
    inductor: 1e-2, currentsrc: 0.01, breaker: 16, switch: 'closed'
  };
  var PART_LABEL = {
    wire: 'Wire', battery: 'Battery', acsrc: 'AC outlet', resistor: 'Resistor', lamp: 'Ceiling lamp',
    switch: 'Wall switch', breaker: 'MCB breaker', capacitor: 'Capacitor', inductor: 'Inductor',
    diode: 'Diode', led: 'LED', ground: 'Ground', voltmeter: 'Voltmeter', ammeter: 'Ammeter',
    currentsrc: 'Current source'
  };
  var PART_IMG = {
    breaker: '/img/parts/breaker.jpg',
    switch: '/img/parts/switch.jpg',
    lamp: '/img/parts/lamp.jpg',
    acsrc: '/img/parts/outlet.jpg',
    battery: '/img/parts/battery.jpg',
    resistor: '/img/parts/resistor.jpg',
    capacitor: '/img/parts/capacitor.jpg',
    inductor: '/img/parts/inductor.jpg',
    diode: '/img/parts/diode.jpg',
    led: '/img/parts/led.jpg',
    voltmeter: '/img/parts/multimeter.jpg',
    ammeter: '/img/parts/multimeter.jpg',
    ground: '/img/parts/ground.jpg'
  };
  var PART_IMG_LIT = {
    lamp: '/img/parts/lamp_on.jpg',
    led: '/img/parts/led_on.jpg'
  };
  var PART_IMG_OFF = {
    breaker: '/img/parts/breaker_off.jpg'
  };
  var HARDWARE_BENCH = [
    { type: 'lamp', title: 'Ceiling Lamp & Bulb', tag: 'Load . Real-time glow', desc: 'A19 bulb in porcelain E27 batten socket that lights up in real time proportional to watts.', preset: 'house' },
    { type: 'breaker', title: '2-Pole MCB Breaker', tag: 'Protection . L / N', desc: 'Thermal-magnetic DIN breaker that trips open automatically on overload or short circuit.', preset: 'house' },
    { type: 'switch', title: 'Wall Rocker Switch', tag: 'Control . Single-pole', desc: 'Interrupts the live conductor to switch the ceiling bulb or loads on and off in real time.', preset: 'house' },
    { type: 'acsrc', title: 'AC Wall Outlet', tag: 'Supply . 120/240 V AC', desc: 'Tamper-resistant grounded duplex receptacle delivering sinusoidal AC mains voltage.', preset: 'house' },
    { type: 'battery', title: '9V DC Battery', tag: 'Supply . 9 V DC', desc: 'Electrochemical DC source maintaining steady potential between + and - snap terminals.', preset: 'lamp' },
    { type: 'resistor', title: 'Axial Resistor', tag: 'Passive . Ohms', desc: 'Carbon-film color-coded resistor that limits current and dims or brightens loads.', preset: 'parallel' },
    { type: 'capacitor', title: 'Electrolytic Capacitor', tag: 'Reactive . Farads', desc: 'Polarized aluminum capacitor storing energy in an electric field; blocks steady DC, passes AC.', preset: 'rlc' },
    { type: 'inductor', title: 'Toroidal Inductor', tag: 'Reactive . Henrys', desc: 'Copper-wound ferrite coil storing magnetic flux and opposing rapid current changes.', preset: 'rlc' },
    { type: 'diode', title: '1N4007 Diode', tag: 'Semiconductor . PN', desc: 'Silicon rectifier conducting forward from anode to silver-band cathode for AC-to-DC conversion.', preset: 'led' },
    { type: 'led', title: '5mm Red LED', tag: 'Optoelectronic . ~2 V', desc: 'Light-emitting diode that illuminates ruby-red in real time when forward-biased.', preset: 'led' },
    { type: 'voltmeter', title: 'Digital Multimeter', tag: 'Meter . Volts / Amps', desc: 'High-impedance voltmeter and series ammeter measuring live drop and branch current.', preset: 'rlc' },
    { type: 'ground', title: 'PE Earth Busbar', tag: 'Safety . 0 V Ref', desc: 'Solid brass protective-earth terminal block Bonding circuits to 0 V reference.', preset: 'house' }
  ];

  function createSim(initialParts, opts) {
    opts = opts || {};
    function isRealView() { return S.simView !== 'schematic'; }
    function cellPx() { return isRealView() ? 78 : 52; }
    function padPx() { return isRealView() ? 42 : 30; }

    var root = document.createElement('div');
    root.className = 'sim-wrap';
    root.innerHTML =
      '<div class="sim-head">' +
        '<span class="mode">' + I(opts.modeIcon || 'bolt') + '<span class="mode-txt">Simulation</span></span>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">' +
          '<span class="mode-sub muted"></span>' +
          '<div class="view-seg no-print">' +
            '<button type="button" data-v="real" class="' + (isRealView() ? 'on' : '') + '">' + I('image') + 'Real world</button>' +
            '<button type="button" data-v="schematic" class="' + (!isRealView() ? 'on' : '') + '">' + I('bolt') + 'Schematic</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sim-stage" style="overflow:auto">' +
        '<svg class="sim-svg" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"></svg>' +
        '<canvas class="sim-canvas"></canvas>' +
      '</div>' +
      '<div class="live-stage-host no-print"></div>' +
      (opts.editable ? '<div class="sim-tools"></div>' : '') +
      '<div class="scope-host no-print"></div>';

    $all('.view-seg button', root).forEach(function (vb) {
      vb.onclick = function () {
        S.simView = vb.getAttribute('data-v');
        $all('.view-seg button', root).forEach(function (x) { x.classList.toggle('on', x === vb); });
        kvSet('state', S);
        render();
      };
    });

    var stage = $('.sim-stage', root);
    var svg = $('.sim-svg', root);
    var canvas = $('.sim-canvas', root);
    var ctx = canvas.getContext('2d');
    var modeSub = $('.mode-sub', root);
    var liveHost = $('.live-stage-host', root);
    var scopeHost = $('.scope-host', root);

    var parts = cloneParts(initialParts || []);
    var tool = opts.editable ? 'select' : null;
    var selected = null;
    var result = null;
    var freq = 50;
    var W = 0, H = 0, minX = 0, minY = 0, maxX = 1, maxY = 1;
    var raf = null, phase = 0, lastTs = 0;
    var partPhase = {};
    var litLevel = {};
    var api = null;
    function notifySolve() { if (opts.onSolve && api) opts.onSolve(result, parts, api); }
    function notifyChange() { if (opts.onChange && api) opts.onChange(parts, api); }

    function hasAC() { return parts.some(function (p) { return p.type === 'acsrc'; }); }
    function isAC() { return hasAC(); }

    /* ---- coordinate transform ---- */
    function sx(gx) { return padPx() + (gx - minX) * cellPx(); }
    function sy(gy) { return padPx() + (gy - minY) * cellPx(); }
    function bounds() {
      var xs = [], ys = [];
      parts.forEach(function (p) {
        var t = termPts(p);
        xs.push(t[0].x, t[1].x); ys.push(t[0].y, t[1].y);
      });
      if (opts.editable) { xs.push(0, 5); ys.push(0, 3); }
      if (!xs.length) { xs = [0, 1]; ys = [0, 1]; }
      minX = Math.min.apply(null, xs); minY = Math.min.apply(null, ys);
      maxX = Math.max.apply(null, xs); maxY = Math.max.apply(null, ys);
      if (opts.editable) { maxX += 1; maxY += 1; }
      W = Math.max(240, (maxX - minX) * cellPx() + padPx() * 2);
      H = Math.max(165, (maxY - minY) * cellPx() + padPx() * 2);
    }
    function termPts(p) {
      return Engine.termCoords(p);
    }

    /* ---- solve ---- */
    function solve() {
      try {
        result = isAC() ? Engine.solveAC(parts, freq) : Engine.solveDC(parts);
      } catch (e) { result = { ok: false, currents: {}, voltages: {}, powers: {} }; }
      drawScopeStatic();
    }

    /* ---- drawing components ---- */
    function compSVG(p) {
      var t = termPts(p);
      var A = { x: sx(t[0].x), y: sy(t[0].y) };
      var B = { x: sx(t[1].x), y: sy(t[1].y) };
      var mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
      var ang = Math.atan2(B.y - A.y, B.x - A.x) * 180 / Math.PI;
      var sel = (selected && selected.id === p.id);
      var body = symbolFor(p, A, B);
      var termCircle = '<circle cx="' + A.x.toFixed(1) + '" cy="' + A.y.toFixed(1) + '" r="3.5" fill="#7fd6ff"/>' +
                       '<circle cx="' + B.x.toFixed(1) + '" cy="' + B.y.toFixed(1) + '" r="3.5" fill="#7fd6ff"/>';
      var selRing = sel ? '<rect x="' + (Math.min(A.x, B.x) - 16) + '" y="' + (Math.min(A.y, B.y) - 16) +
        '" width="' + (Math.abs(B.x - A.x) + 32) + '" height="' + (Math.abs(B.y - A.y) + 32) +
        '" rx="8" fill="none" stroke="#ffd166" stroke-width="2" stroke-dasharray="4 3"/>' : '';
      return '<g>' + selRing + body + termCircle + '</g>';
    }

    function symbolFor(p, A, B) {
      var mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
      var len = Math.hypot(B.x - A.x, B.y - A.y);
      var ang = Math.atan2(B.y - A.y, B.x - A.x) * 180 / Math.PI;
      var half = len / 2, d = Math.min(16, Math.max(8, half - 4));
      var tr = 'translate(' + mx + ',' + my + ') rotate(' + ang + ')';
      var isVert = Math.abs(B.y - A.y) > Math.abs(B.x - A.x);
      var label = valueLabel(p);
      var isTripped = !!(result && result.tripped && result.tripped[p.id]);
      if (isRealView() && PART_IMG[p.type]) {
        if (p.type === 'ground') {
          var gSz = 26, gHalf = gSz / 2, gx = A.x - 10;
          return '<g class="comp" data-id="' + esc(p.id) + '">' +
            '<polyline points="' + A.x.toFixed(1) + ',' + A.y.toFixed(1) + ' ' + gx.toFixed(1) + ',' + (A.y + 10).toFixed(1) + '" fill="none" stroke="#5ee68a" stroke-width="2.2"/>' +
            '<rect x="' + (gx - gHalf).toFixed(1) + '" y="' + (A.y + 9).toFixed(1) + '" width="' + gSz + '" height="' + gSz + '" rx="6" fill="#ffffff" stroke="#5ee68a" stroke-width="1.6"/>' +
            '<image x="' + (gx - gHalf + 2).toFixed(1) + '" y="' + (A.y + 11).toFixed(1) + '" width="' + (gSz - 4) + '" height="' + (gSz - 4) + '" href="' + PART_IMG.ground + '" xlink:href="' + PART_IMG.ground + '" preserveAspectRatio="xMidYMid meet"/></g>';
        }
        var boxSz = (p.type === 'lamp') ? 56 : 50, halfBox = boxSz / 2;
        var realLbl = '';
        if (label) {
          if (isVert) realLbl = '<text x="' + (mx + halfBox + 6).toFixed(1) + '" y="' + (my + 4).toFixed(1) + '" text-anchor="start" font-size="10.5" font-weight="700" fill="#dbe7ff">' + esc(label) + '</text>';
          else realLbl = '<text x="' + mx.toFixed(1) + '" y="' + (my + halfBox + 13).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="#dbe7ff">' + esc(label) + '</text>';
        }
        var copper = '<line x1="' + A.x.toFixed(1) + '" y1="' + A.y.toFixed(1) + '" x2="' + B.x.toFixed(1) + '" y2="' + B.y.toFixed(1) + '" stroke="#d9934c" stroke-width="3.4"/>';
        var bInit = steadyBrightness(p);
        var glowReal = '';
        if (p.type === 'lamp' && bInit > 0.01) {
          glowReal = '<circle cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="' + (halfBox + 8 + 14 * bInit).toFixed(1) + '" fill="rgba(255,209,102,' + (0.42 * bInit).toFixed(2) + ')"/>';
        } else if (p.type === 'led' && bInit > 0.01) {
          glowReal = '<circle cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="' + (halfBox + 10 * bInit).toFixed(1) + '" fill="rgba(255,82,82,' + (0.38 * bInit).toFixed(2) + ')"/>';
        }
        var borderCol = isTripped ? '#ff6b6b' : (p.type === 'lamp' && bInit > 0.02 ? '#ffd166' : (p.type === 'led' && bInit > 0.02 ? '#ff6b6b' : ((p.type === 'switch' || p.type === 'breaker') && p.state === 'open' ? '#ffd166' : '#4cc9f0')));
        var opacityAttr = (p.type === 'switch' && p.state === 'open') ? ' opacity="0.72"' : '';
        var badge = '';
        if (p.type === 'breaker' || p.type === 'switch') {
          var bCol = isTripped ? '#ff5252' : (p.state === 'open' ? '#ffd166' : '#5ee68a');
          badge = '<circle cx="' + (mx + halfBox - 5).toFixed(1) + '" cy="' + (my - halfBox + 5).toFixed(1) + '" r="4.5" fill="' + bCol + '" stroke="#0a1330" stroke-width="1.3"/>';
        } else if (p.type === 'voltmeter' || p.type === 'ammeter') {
          var mTag = p.type === 'voltmeter' ? 'V' : 'A';
          badge = '<rect x="' + (mx + halfBox - 14).toFixed(1) + '" y="' + (my - halfBox + 2).toFixed(1) + '" width="12" height="12" rx="3" fill="#0a1330" stroke="#5ee68a" stroke-width="1"/>' +
            '<text x="' + (mx + halfBox - 8).toFixed(1) + '" y="' + (my - halfBox + 11).toFixed(1) + '" text-anchor="middle" font-size="8.5" font-weight="800" fill="#5ee68a">' + mTag + '</text>';
        }
        var pol = '';
        if (p.type === 'battery' || p.type === 'diode' || p.type === 'led') {
          var ux = (B.x - A.x) / (len || 1), uy = (B.y - A.y) / (len || 1);
          var pxA = mx - ux * (halfBox + 7), pyA = my - uy * (halfBox + 7);
          pol = '<text x="' + pxA.toFixed(1) + '" y="' + (pyA + 3.5).toFixed(1) + '" text-anchor="middle" font-size="10" font-weight="800" fill="#5ee68a">+</text>';
        }
        var imgUrl = ((p.type === 'breaker') && (p.state === 'open' || isTripped) && PART_IMG_OFF.breaker) ? PART_IMG_OFF.breaker : PART_IMG[p.type];
        var litImgLayer = '';
        if (PART_IMG_LIT[p.type]) {
          var onUrl = PART_IMG_LIT[p.type];
          litImgLayer = '<image class="part-lit" data-lit-id="' + esc(p.id) + '" x="' + (mx - halfBox + 3).toFixed(1) + '" y="' + (my - halfBox + 3).toFixed(1) + '" width="' + (boxSz - 6) + '" height="' + (boxSz - 6) + '" href="' + onUrl + '" xlink:href="' + onUrl + '" preserveAspectRatio="xMidYMid meet" opacity="' + bInit.toFixed(3) + '"/>';
        }
        return '<g class="comp" data-id="' + esc(p.id) + '">' + glowReal + copper +
          '<rect x="' + (mx - halfBox).toFixed(1) + '" y="' + (my - halfBox).toFixed(1) + '" width="' + boxSz + '" height="' + boxSz + '" rx="10" fill="#ffffff" stroke="' + borderCol + '" stroke-width="2.2"/>' +
          '<image x="' + (mx - halfBox + 3).toFixed(1) + '" y="' + (my - halfBox + 3).toFixed(1) + '" width="' + (boxSz - 6) + '" height="' + (boxSz - 6) + '" href="' + imgUrl + '" xlink:href="' + imgUrl + '" preserveAspectRatio="xMidYMid meet"' + opacityAttr + '/>' +
          litImgLayer + badge + pol + '</g>' + realLbl;
      }
      var lbl = '';
      if (label) {
        if (isVert) lbl = '<text x="' + (mx + d + 7).toFixed(1) + '" y="' + (my + 4).toFixed(1) + '" text-anchor="start" font-size="11" fill="#cfe0ff">' + esc(label) + '</text>';
        else lbl = '<text x="' + mx.toFixed(1) + '" y="' + (my + d + 16).toFixed(1) + '" text-anchor="middle" font-size="11" fill="#cfe0ff">' + esc(label) + '</text>';
      }
      var lead = '<line x1="' + (-half) + '" y1="0" x2="' + (-d) + '" y2="0" stroke="#9fb6e6" stroke-width="2.4"/>' +
                 '<line x1="' + d + '" y1="0" x2="' + half + '" y2="0" stroke="#9fb6e6" stroke-width="2.4"/>';
      switch (p.type) {
        case 'wire':
          return '<g transform="' + tr + '"><line x1="' + (-half) + '" y1="0" x2="' + half + '" y2="0" stroke="#9fb6e6" stroke-width="2.6"/></g>';
        case 'resistor': {
          var z = ''; var n = 6, w = (2 * d) / n, x0 = -d;
          for (var i = 0; i < n; i++) {
            z += '<line x1="' + (x0 + i * w) + '" y1="' + (i % 2 === 0 ? 6 : -6) + '" x2="' + (x0 + (i + 1) * w) + '" y2="' + (i % 2 === 0 ? -6 : 6) + '" stroke="#ffd166" stroke-width="2.4"/>';
          }
          return '<g transform="' + tr + '">' + lead + z + '</g>' + lbl;
        }
        case 'lamp': {
          var pw = powerOf(p);
          var glow = Math.max(0.08, Math.min(1, Math.sqrt(pw / 1.5)));
          var halo = pw > 0.01 ? '<circle cx="0" cy="0" r="' + (d + 7 * glow).toFixed(1) + '" fill="rgba(255,214,102,' + (0.24 * glow).toFixed(2) + ')"/>' : '';
          return '<g transform="' + tr + '">' + halo + lead + '<circle cx="0" cy="0" r="' + d + '" fill="rgba(255,209,102,' + (0.35 * glow).toFixed(2) + ')" stroke="#ffd166" stroke-width="2.4"/>' +
            '<path d="M' + (-d * 0.5) + ' 0 L' + (-d * 0.15) + ' ' + (-d * 0.5) + ' L' + (d * 0.15) + ' ' + (d * 0.5) + ' L' + (d * 0.5) + ' 0" stroke="#ffe9a8" stroke-width="2" fill="none"/></g>' + lbl;
        }
        case 'battery': {
          // long plate = + (terminal 0 = n1 = A, at local -x)
          return '<g transform="' + tr + '">' +
            '<line x1="' + (-half) + '" y1="0" x2="-3" y2="0" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<line x1="3" y1="0" x2="' + half + '" y2="0" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<line x1="-3" y1="-9" x2="-3" y2="9" stroke="#5ee68a" stroke-width="3.4"/>' +
            '<line x1="3" y1="-5" x2="3" y2="5" stroke="#9fb6e6" stroke-width="3.4"/>' +
            '<g transform="translate(-10,-11) rotate(' + (-ang) + ')"><text x="0" y="4" text-anchor="middle" font-size="11" font-weight="700" fill="#5ee68a">+</text></g>' +
            '</g>' + lbl;
        }
        case 'acsrc':
          return '<g transform="' + tr + '">' + lead +
            '<circle cx="0" cy="0" r="' + d + '" fill="#0a1330" stroke="#4cc9f0" stroke-width="2.4"/>' +
            '<path d="M' + (-d * 0.7) + ' 0 q ' + (d * 0.35) + ' ' + (-d * 0.7) + ' ' + (d * 0.7) + ' 0 q ' + (d * 0.35) + ' ' + (d * 0.7) + ' ' + (d * 0.7) + ' 0" stroke="#4cc9f0" stroke-width="2" fill="none"/></g>' + lbl;
        case 'switch': {
          var closed = p.state !== 'open';
          var gap = closed ? '' : '<line x1="' + (-d) + '" y1="0" x2="' + (d * 0.85) + '" y2="' + (-d * 0.8) + '" stroke="#ffd166" stroke-width="2.6"/>';
          return '<g transform="' + tr + '">' + lead +
            '<circle cx="' + (-d) + '" cy="0" r="2.5" fill="#9fb6e6"/><circle cx="' + d + '" cy="0" r="2.5" fill="#9fb6e6"/>' +
            (closed ? '<line x1="' + (-d) + '" y1="0" x2="' + d + '" y2="0" stroke="#5ee68a" stroke-width="2.6"/>' : gap) + '</g>' + lbl;
        }
        case 'breaker': {
          var bClosed = p.state !== 'open' && !isTripped;
          var bCol2 = isTripped ? '#ff6b6b' : (bClosed ? '#5ee68a' : '#ffd166');
          return '<g transform="' + tr + '">' + lead +
            '<rect x="' + (-d) + '" y="-8" width="' + (2 * d) + '" height="16" rx="3" fill="#0a1330" stroke="' + bCol2 + '" stroke-width="2"/>' +
            (bClosed ? '<path d="M' + (-d * 0.6) + ' 0 a ' + (d * 0.6) + ' 5 0 0 1 ' + (d * 1.2) + ' 0" stroke="' + bCol2 + '" stroke-width="2.2" fill="none"/>'
                     : '<line x1="' + (-d * 0.55) + '" y1="3" x2="' + (d * 0.55) + '" y2="-4" stroke="' + bCol2 + '" stroke-width="2.2"/>') +
            '</g>' + lbl;
        }
        case 'capacitor':
          return '<g transform="' + tr + '">' +
            '<line x1="' + (-half) + '" y1="0" x2="-3.5" y2="0" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<line x1="3.5" y1="0" x2="' + half + '" y2="0" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<line x1="-3.5" y1="-9" x2="-3.5" y2="9" stroke="#c9a0ff" stroke-width="3"/>' +
            '<line x1="3.5" y1="-9" x2="3.5" y2="9" stroke="#c9a0ff" stroke-width="3"/></g>' + lbl;
        case 'inductor': {
          var arcs = '';
          for (var k = -1; k <= 1; k++) arcs += '<path d="M' + (k * d * 0.55 - 4) + ' 0 a 5 5 0 0 1 10 0" stroke="#c9a0ff" stroke-width="2.2" fill="none"/>';
          return '<g transform="' + tr + '">' + lead + arcs + '</g>' + lbl;
        }
        case 'diode':
        case 'led': {
          var iMag = magCurrent(p);
          var lit = p.type === 'led' && iMag > 2e-4;
          var fill = p.type === 'led' ? (lit ? '#ff5252' : 'rgba(180,70,70,0.32)') : '#4cc9f0';
          var ledHalo = lit ? '<circle cx="0" cy="0" r="17" fill="rgba(255,82,82,0.28)"/>' : '';
          var arrows = p.type === 'led' ? '<path d="M1 -10 l4 -4 M5 -8 l4 -4" stroke="' + (lit ? '#ff9e9e' : '#7b5868') + '" stroke-width="1.6" fill="none"/>' : '';
          return '<g transform="' + tr + '">' + ledHalo +
            '<line x1="' + (-half) + '" y1="0" x2="-7" y2="0" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<line x1="7" y1="0" x2="' + half + '" y2="0" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<path d="M-7 -8 L7 0 L-7 8 Z" fill="' + fill + '" stroke="' + (p.type === 'led' ? '#ff7b7b' : '#4cc9f0') + '" stroke-width="1.6"/>' +
            '<line x1="7" y1="-8" x2="7" y2="8" stroke="#9fb6e6" stroke-width="2.8"/>' + arrows + '</g>' + lbl;
        }
        case 'voltmeter':
          return '<g transform="' + tr + '">' + lead + '<circle cx="0" cy="0" r="' + d + '" fill="#0a1330" stroke="#5ee68a" stroke-width="2.4"/><g transform="rotate(' + (-ang) + ')"><text x="0" y="4.5" text-anchor="middle" font-size="13" fill="#5ee68a" font-weight="700">V</text></g></g>' + lbl;
        case 'ammeter':
          return '<g transform="' + tr + '">' + lead + '<circle cx="0" cy="0" r="' + d + '" fill="#0a1330" stroke="#5ee68a" stroke-width="2.4"/><g transform="rotate(' + (-ang) + ')"><text x="0" y="4.5" text-anchor="middle" font-size="13" fill="#5ee68a" font-weight="700">A</text></g></g>' + lbl;
        case 'currentsrc':
          return '<g transform="' + tr + '">' + lead +
            '<circle cx="0" cy="0" r="' + d + '" fill="#0a1330" stroke="#ffd166" stroke-width="2.4"/>' +
            '<path d="M-6 0 L6 0 M2 -4 L6 0 L2 4" stroke="#ffd166" stroke-width="2" fill="none"/></g>' + lbl;
        case 'ground':
          return '<g transform="translate(' + A.x + ',' + A.y + ')"><line x1="0" y1="0" x2="0" y2="14" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<line x1="-9" y1="14" x2="9" y2="14" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<line x1="-5" y1="18" x2="5" y2="18" stroke="#9fb6e6" stroke-width="2.4"/>' +
            '<line x1="-2" y1="22" x2="2" y2="22" stroke="#9fb6e6" stroke-width="2.4"/></g>';
        default:
          return '<g transform="' + tr + '">' + lead + '</g>' + lbl;
      }
    }

    function valueLabel(p) {
      if (p.type === 'battery' || p.type === 'acsrc') return Engine.formatSI(p.value || 0, 'V');
      if (p.type === 'resistor' || p.type === 'lamp') return Engine.formatSI(p.value || 0, 'Ω');
      if (p.type === 'capacitor') return Engine.formatSI(p.value || 0, 'F');
      if (p.type === 'inductor') return Engine.formatSI(p.value || 0, 'H');
      if (p.type === 'currentsrc') return Engine.formatSI(p.value || 0, 'A');
      if (p.type === 'breaker') {
        if (result && result.tripped && result.tripped[p.id]) return 'TRIPPED';
        return (p.state === 'open' ? 'OFF . ' : 'C') + Math.round(p.value || 16) + 'A';
      }
      if (p.type === 'switch') return p.state === 'open' ? 'OFF' : 'ON';
      return '';
    }
    function powerOf(p) {
      if (!result || !result.powers || !result.powers[p.id]) return 0;
      var s = result.powers[p.id];
      return Math.abs(s.re);
    }
    function currentOf(p) {
      if (!result || !result.currents || !result.currents[p.id]) return 0;
      return result.currents[p.id].re;
    }
    function magCurrent(p) {
      if (!result || !result.currents || !result.currents[p.id]) return 0;
      var c = result.currents[p.id];
      return isAC() ? Math.hypot(c.re, c.im) : Math.abs(c.re);
    }
    function partVoltageDrop(p) {
      if (!result || !result.voltages) return 0;
      var t = termPts(p);
      var nA = nodeIndex(t[0]), nB = nodeIndex(t[1]);
      var vp = result.voltages;
      if (vp[nA] && vp[nB]) return Math.hypot((vp[nA].re - vp[nB].re), (vp[nA].im - vp[nB].im));
      return 0;
    }
    function nominalLampWatts() {
      var maxV = 0;
      parts.forEach(function (q) {
        if ((q.type === 'acsrc' || q.type === 'battery') && (q.value || 0) > maxV) maxV = q.value || 0;
      });
      return maxV > 30 ? 100 : 1.2;
    }
    function steadyBrightness(p) {
      if (p.type === 'lamp') {
        var pw = powerOf(p);
        if (pw < 0.002) return 0;
        var nom = nominalLampWatts();
        return Math.max(0.16, Math.min(1, Math.pow(pw / nom, 0.38)));
      }
      if (p.type === 'led') {
        var im = magCurrent(p);
        if (im < 1.5e-4) return 0;
        return Math.max(0.24, Math.min(1, Math.pow(im / 0.015, 0.45)));
      }
      return 0;
    }
    function renderLiveStage() {
      if (!liveHost) return;
      var loads = parts.filter(function (p) { return p.type === 'lamp' || p.type === 'led'; });
      if (!loads.length) { liveHost.innerHTML = ''; return; }
      var switchers = parts.filter(function (p) { return p.type === 'switch' || p.type === 'breaker'; });
      var html = '<div class="live-stage">';
      loads.forEach(function (p, idx) {
        var br = steadyBrightness(p);
        litLevel[p.id] = br;
        var isLamp = (p.type === 'lamp');
        var pw = powerOf(p), curI = magCurrent(p), vd = partVoltageDrop(p);
        var isOn = br > 0.01;
        var badgeCls = isOn ? (isLamp ? 'live-badge on' : 'live-badge led-on') : 'live-badge';
        var badgeTxt = isOn ? (isLamp ? 'Bulb ON' : 'LED ON') : (isLamp ? 'Bulb OFF' : 'LED OFF');
        var metricTxt = isLamp ? (pw.toFixed(2) + ' W') : Engine.formatSI(curI, 'A');
        var glowShadow = isOn
          ? (isLamp ? ('0 0 ' + Math.round(10 + 24 * br) + 'px rgba(255,209,102,' + (0.35 + 0.45 * br).toFixed(2) + ')')
                    : ('0 0 ' + Math.round(10 + 20 * br) + 'px rgba(255,82,82,' + (0.35 + 0.45 * br).toFixed(2) + ')'))
          : 'none';
        var borderCol = isOn ? (isLamp ? '#ffd166' : '#ff6b6b') : '#2c437c';
        var quickHTML = '';
        if (idx === 0 && switchers.length) {
          quickHTML = '<div class="live-quick">' + switchers.map(function (sw) {
            var tripped = !!(result && result.tripped && result.tripped[sw.id]);
            var closed = sw.state !== 'open' && !tripped;
            var cls = tripped ? 'tripped' : (closed ? 'on' : '');
            var txt = (sw.type === 'breaker' ? 'MCB: ' : 'Switch: ') + (tripped ? 'TRIPPED' : (closed ? 'ON (tap OFF)' : 'OFF (tap ON)'));
            return '<button type="button" class="' + cls + '" data-quick-sw="' + esc(sw.id) + '">' + I(sw.type === 'breaker' ? 'breaker' : 'toggle') + esc(txt) + '</button>';
          }).join('') + '</div>';
        }
        html += '<div class="live-item" data-live-card="' + esc(p.id) + '">' +
          '<div class="bulb-stage" data-stage-box="' + esc(p.id) + '" style="box-shadow:' + glowShadow + ';border-color:' + borderCol + '">' +
            '<img class="bulb-base" src="' + PART_IMG[p.type] + '" alt="">' +
            '<img class="bulb-on" data-stage-lit="' + esc(p.id) + '" src="' + PART_IMG_LIT[p.type] + '" alt="" style="opacity:' + br.toFixed(3) + '">' +
          '</div>' +
          '<div class="live-meta">' +
            '<div class="live-top"><span class="' + badgeCls + '" data-stage-badge="' + esc(p.id) + '">' + badgeTxt + '</span>' +
              '<span class="live-watts" data-stage-watts="' + esc(p.id) + '">' + esc(metricTxt) + '</span></div>' +
            '<div class="live-sub" data-stage-sub="' + esc(p.id) + '">' + esc(Engine.formatSI(curI, 'A') + ' . ' + Engine.formatSI(vd, 'V') + ' drop . ' + Math.round(br * 100) + '% brightness') + '</div>' +
            '<div class="live-bar' + (isLamp ? '' : ' led') + '"><i data-stage-bar="' + esc(p.id) + '" style="width:' + Math.round(br * 100) + '%"></i></div>' +
            quickHTML +
          '</div></div>';
      });
      html += '</div>';
      liveHost.innerHTML = html;
      $all('[data-quick-sw]', liveHost).forEach(function (qb) {
        qb.onclick = function () {
          var id = qb.getAttribute('data-quick-sw');
          var sw = parts.find(function (q) { return q.id === id; });
          if (!sw) return;
          sw.state = (sw.state === 'open') ? 'closed' : 'open';
          solve(); drawSchematic(); notifySolve(); notifyChange();
          $all('.controls .toggle[data-id="' + id + '"] button').forEach(function (tb) {
            tb.classList.toggle('on', tb.getAttribute('data-s') === sw.state);
          });
        };
      });
    }

    function drawSchematic() {
      var inner = '';
      if (opts.editable) {
        for (var gy = minY; gy <= maxY; gy++) {
          for (var gx = minX; gx <= maxX; gx++) {
            inner += '<circle cx="' + sx(gx) + '" cy="' + sy(gy) + '" r="2" fill="#233764"/>';
          }
        }
      }
      parts.forEach(function (p) { if (p.type !== 'ground') inner += compSVG(p); });
      parts.forEach(function (p) { if (p.type === 'ground') inner += compSVG(p); });
      svg.innerHTML = inner;
      renderLiveStage();
      var m = $('.mode-txt', root);
      var maxI = 0;
      if (result && result.currents) {
        Object.keys(result.currents).forEach(function (k) {
          var c = result.currents[k];
          maxI = Math.max(maxI, isAC() ? Math.hypot(c.re, c.im) : Math.abs(c.re));
        });
      }
      if (m) m.textContent = maxI > 25 ? 'Short / Overload!' : (isAC() ? 'AC simulation' : 'DC simulation');
      if (m) m.style.color = maxI > 25 ? 'var(--bad)' : 'var(--accent)';
      if (modeSub) {
        if (isAC()) {
          var br = acRefCurrent();
          var extra = '';
          if (br && Math.hypot(br.re, br.im) > 1e-9) {
            var deg = Math.atan2(br.im, br.re) * 180 / Math.PI;
            var pf = Math.abs(Math.cos(deg * Math.PI / 180));
            extra = ' · φ ' + (deg >= 0 ? '+' : '') + deg.toFixed(0) + '° · PF ' + pf.toFixed(2);
          }
          modeSub.textContent = freq.toFixed(0) + ' Hz' + extra;
        } else {
          modeSub.textContent = maxI > 1e-7 ? ('Peak branch ' + Engine.formatSI(maxI, 'A')) : 'Open / 0 A';
        }
      }
    }

    function acRefCurrent() {
      if (!result || !result.currents) return null;
      var src = parts.find(function (p) { return p.type === 'acsrc'; });
      if (src && result.currents[src.id]) {
        var sc = result.currents[src.id];
        // current leaving + terminal into circuit is -I_source
        return { re: -sc.re, im: -sc.im };
      }
      var b = parts.find(function (p) { return p.type === 'resistor' || p.type === 'lamp' || p.type === 'ammeter'; });
      return b ? result.currents[b.id] : null;
    }

    /* ---- render ---- */
    function render() {
      bounds();
      svg.setAttribute('width', W); svg.setAttribute('height', H);
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      svg.style.width = W + 'px'; svg.style.height = H + 'px';
      canvas.width = W; canvas.height = H; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      solve();
      drawSchematic();
      if (opts.editable) renderTools();
      notifySolve();
      startAnim();
    }

    /* ---- electron animation ---- */
    function startAnim() {
      if (raf) cancelAnimationFrame(raf);
      lastTs = 0;
      function frame(ts) {
        if (!lastTs) lastTs = ts;
        var dt = Math.min(0.05, (ts - lastTs) / 1000); lastTs = ts;
        var acRate = 1.6 + (freq / 500) * 4.4; // visual rad/s scales with Hz
        phase += dt * (isAC() ? acRate : 1.0);
        drawElectrons(dt);
        if (isAC()) drawScope();
        raf = requestAnimationFrame(frame);
      }
      raf = requestAnimationFrame(frame);
    }
    function drawElectrons(dt) {
      ctx.clearRect(0, 0, W, H);
      // Real-time filament / LED brightness & canvas radiant bloom
      parts.forEach(function (p) {
        if (p.type !== 'lamp' && p.type !== 'led') return;
        var baseB = steadyBrightness(p);
        var target = baseB;
        if (isAC() && baseB > 0.01 && freq < 45) {
          var cp = (result && result.currents && result.currents[p.id]) || { re: 0, im: 0 };
          var s = Math.abs(Math.sin(phase + Math.atan2(cp.im, cp.re)));
          var ripple = Math.max(0, 1 - freq / 45) * 0.42;
          target = baseB * ((1 - ripple) + ripple * s);
        }
        var prev = (litLevel[p.id] != null) ? litLevel[p.id] : target;
        var alpha = Math.min(1, dt / 0.045);
        var cur = prev + (target - prev) * alpha;
        if (Math.abs(cur - target) < 0.002) cur = target;
        litLevel[p.id] = cur;
        var svgImg = $('.part-lit[data-lit-id="' + p.id + '"]', svg);
        if (svgImg) svgImg.setAttribute('opacity', cur.toFixed(3));
        var stImg = liveHost ? $('[data-stage-lit="' + p.id + '"]', liveHost) : null;
        if (stImg) stImg.style.opacity = cur.toFixed(3);
        var stBar = liveHost ? $('[data-stage-bar="' + p.id + '"]', liveHost) : null;
        if (stBar) stBar.style.width = Math.round(cur * 100) + '%';
        if (cur > 0.02 && ctx.createRadialGradient) {
          var tp = termPts(p);
          var mx = (sx(tp[0].x) + sx(tp[1].x)) / 2;
          var my = (sy(tp[0].y) + sy(tp[1].y)) / 2 - (isRealView() && p.type === 'lamp' ? 6 : 0);
          var rad = (p.type === 'lamp' ? 42 : 28) * (0.55 + 0.55 * cur);
          var grd = ctx.createRadialGradient(mx, my, 2, mx, my, rad);
          if (p.type === 'lamp') {
            grd.addColorStop(0, 'rgba(255,244,185,' + (0.48 * cur).toFixed(3) + ')');
            grd.addColorStop(0.45, 'rgba(255,205,86,' + (0.24 * cur).toFixed(3) + ')');
            grd.addColorStop(1, 'rgba(255,205,86,0)');
          } else {
            grd.addColorStop(0, 'rgba(255,110,110,' + (0.45 * cur).toFixed(3) + ')');
            grd.addColorStop(1, 'rgba(255,82,82,0)');
          }
          ctx.beginPath(); ctx.arc(mx, my, rad, 0, 2 * Math.PI);
          ctx.fillStyle = grd; ctx.fill();
        }
      });
      parts.forEach(function (p) {
        if (p.type === 'ground' || p.type === 'voltmeter') return;
        var t = termPts(p);
        var A = { x: sx(t[0].x), y: sy(t[0].y) };
        var B = { x: sx(t[1].x), y: sy(t[1].y) };
        var inst;
        if (isAC()) {
          var c = (result && result.currents && result.currents[p.id]) || { re: 0, im: 0 };
          var peak = Math.sqrt(2) * Math.hypot(c.re, c.im);
          inst = peak * Math.sin(phase + Math.atan2(c.im, c.re));
          if (p.type === 'acsrc') inst = -inst; // external convention inside source
        } else {
          inst = currentOf(p);
          if (p.type === 'battery') inst = -inst; // inside source: - to +
        }
        var mag = Math.abs(inst);
        if (mag < 1e-7) return;
        var speed = Math.min(1.6, 0.22 + Math.log10(1 + mag * 1000) * 0.25);
        var dir = inst >= 0 ? 1 : -1;
        var curOff = (partPhase[p.id] || 0) + dt * speed * dir;
        curOff = curOff - Math.floor(curOff);
        partPhase[p.id] = curOff;
        var segLen = Math.hypot(B.x - A.x, B.y - A.y);
        var np = Math.max(2, Math.round(segLen / 18));
        var r = 2.5 + Math.min(2.0, Math.log10(1 + mag * 100) * 0.9);
        for (var i = 0; i < np; i++) {
          var f = ((i / np) + curOff) % 1; if (f < 0) f += 1;
          var x = A.x + (B.x - A.x) * f, y = A.y + (B.y - A.y) * f;
          ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
          ctx.fillStyle = 'rgba(120,220,255,0.95)'; ctx.fill();
        }
      });
    }

    /* ---- oscilloscope (AC) ---- */
    var scopeCanvas = null;
    function ensureScope() {
      if (scopeCanvas) return scopeCanvas;
      scopeHost.innerHTML = '<div class="scope no-print" style="margin:0;border:none;border-top:1px solid #1a2547;border-radius:0"><canvas></canvas><div class="scope-legend"><span><i class="swatch" style="background:#ffd166"></i>Voltage</span><span><i class="swatch" style="background:#4cc9f0"></i>Current</span><span class="muted" id="scope-note">live waveform</span></div></div>';
      scopeCanvas = scopeHost.querySelector('canvas');
      return scopeCanvas;
    }
    function drawScopeStatic() {
      if (!isAC()) {
        if (scopeCanvas) { scopeHost.innerHTML = ''; scopeCanvas = null; }
      } else { ensureScope(); }
    }
    function drawScope() {
      if (!scopeCanvas) return;
      var cv = scopeCanvas, c = cv.getContext('2d');
      var w = cv.width = cv.clientWidth || 320, hh = cv.height = 140;
      c.clearRect(0, 0, w, hh);
      c.strokeStyle = '#16305c'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(0, hh / 2); c.lineTo(w, hh / 2); c.stroke();
      var src = parts.find(function (p) { return p.type === 'acsrc'; });
      var iphasor = acRefCurrent();
      var Ipk = iphasor ? Math.sqrt(2) * Math.hypot(iphasor.re, iphasor.im) : 0;
      var periods = 1.1 + (freq / 110);
      function trace(normAmp, ph, color) {
        c.strokeStyle = color; c.lineWidth = 2.2; c.beginPath();
        for (var px = 0; px <= w; px += 2) {
          var th = (px / w) * periods * 2 * Math.PI - phase;
          var y = hh / 2 - normAmp * (hh / 2 - 12) * Math.sin(th + ph);
          if (px === 0) c.moveTo(px, y); else c.lineTo(px, y);
        }
        c.stroke();
      }
      if (src && (src.value || 0) > 0) trace(0.88, 0, '#ffd166');
      if (iphasor && Ipk > 1e-8) {
        var iNorm = Math.min(0.82, 0.20 + Math.log10(1 + Ipk * 80) * 0.34);
        trace(iNorm, Math.atan2(iphasor.im, iphasor.re), '#4cc9f0');
      }
    }
    function nodeOfPart(p) {
      if (!result || !result.nodes) return 0;
      var t = termPts(p);
      // node index whose coord matches terminal 0
      for (var i = 0; i < result.nodes.length; i++) {
        var nd = result.nodes[i];
        if (nd.x === t[0].x && nd.y === t[0].y) return i;
      }
      return 0;
    }

    /* ---- readouts ---- */
    function readoutsHTML() {
      if (!result) return '';
      var rows = '', banner = '';
      if (result.tripped) {
        Object.keys(result.tripped).forEach(function (id) {
          var bp = parts.find(function (q) { return q.id === id; });
          var flt = result.tripped[id];
          var lim = bp ? (bp.value || 16) : 16;
          banner += '<div class="trip-banner">' + I('shield') +
            '<span>MCB breaker tripped on overload (' + esc(Engine.formatSI(flt, 'A')) + ' exceeded ' + esc(Engine.formatSI(lim, 'A')) + ' rating). Increase load resistance or raise rating to restore power.</span></div>';
        });
      }
      parts.forEach(function (p) {
        if (p.type === 'wire' || p.type === 'ground') return;
        var c = result.currents[p.id] || { re: 0, im: 0 };
        var vd = 0, vp = result.voltages || {};
        // voltage drop across this part
        var t = termPts(p);
        var nA = nodeIndex(t[0]), nB = nodeIndex(t[1]);
        if (vp[nA] && vp[nB]) vd = Math.hypot((vp[nA].re - vp[nB].re), (vp[nA].im - vp[nB].im));
        var curI = isAC() ? Math.hypot(c.re, c.im) : Math.abs(c.re);
        var icon = iconForPart(p.type);
        var roSrc = PART_IMG[p.type];
        if ((p.type === 'lamp' || p.type === 'led') && steadyBrightness(p) > 0.02 && PART_IMG_LIT[p.type]) roSrc = PART_IMG_LIT[p.type];
        else if (p.type === 'breaker' && (p.state === 'open' || (result.tripped && result.tripped[p.id])) && PART_IMG_OFF.breaker) roSrc = PART_IMG_OFF.breaker;
        var thumb = roSrc ? '<img class="ro-thumb" src="' + roSrc + '" alt="">' : I(icon);
        var big;
        if (p.type === 'voltmeter') big = Engine.formatSI(vd, 'V');
        else if (p.type === 'ammeter') big = Engine.formatSI(curI, 'A');
        else if (p.type === 'lamp') big = powerOf(p).toFixed(2) + ' W';
        else if (p.type === 'breaker' && result.tripped && result.tripped[p.id]) big = 'TRIPPED';
        else big = Engine.formatSI(curI, 'A');
        rows += '<div class="ro"><div class="ro-k">' + thumb + esc(PART_LABEL[p.type] || p.type) + '</div>' +
          '<div class="ro-v">' + esc(big) + (p.type === 'voltmeter' || p.type === 'ammeter' ? '' : ' <small>' + Engine.formatSI(vd, 'V') + ' drop</small>') + '</div></div>';
      });
      return banner + (rows ? '<div class="readouts">' + rows + '</div>' : '');
    }
    function nodeIndex(coord) {
      if (!result || !result.nodes) return 0;
      for (var i = 0; i < result.nodes.length; i++) {
        var nd = result.nodes[i];
        if (nd.x === coord.x && nd.y === coord.y) return i;
      }
      return 0;
    }
    function iconForPart(t) {
      return ({ wire: 'wire', ground: 'ground', currentsrc: 'current',
        battery: 'battery', acsrc: 'wave', resistor: 'slider', lamp: 'bulb', switch: 'toggle',
        breaker: 'breaker', capacitor: 'capacitor', inductor: 'inductor', diode: 'diode',
        led: 'led', voltmeter: 'voltmeter', ammeter: 'ammeter' })[t] || 'zap';
    }

    /* ---- editable tools ---- */
    function renderTools() {
      var tools = ['select', 'wire', 'breaker', 'switch', 'lamp', 'acsrc', 'battery', 'resistor', 'capacitor', 'inductor', 'diode', 'led', 'ground', 'voltmeter', 'ammeter'];
      var html = '';
      tools.forEach(function (tp) {
        var ic = tp === 'select' ? 'target' : (PART_LABEL[tp] ? iconForPart(tp) : 'grid');
        var inner = PART_IMG[tp] ? '<img class="tool-img" src="' + PART_IMG[tp] + '" alt="">' : I(ic || 'grid');
        html += '<button class="tool' + (tool === tp ? ' active' : '') + '" data-tool="' + tp + '" title="' + esc(PART_LABEL[tp] || 'Select') + '">' + inner + '</button>';
      });
      var tb = $('.sim-tools', root); tb.innerHTML = html;
      $all('.tool', tb).forEach(function (b) {
        b.onclick = function () { tool = b.getAttribute('data-tool'); renderTools(); if (tool !== 'select') closeInspector(); };
      });
    }
    function stagePoint(ev) {
      var rect = stage.getBoundingClientRect();
      var px = (ev.clientX - rect.left) + stage.scrollLeft;
      var py = (ev.clientY - rect.top) + stage.scrollTop;
      return { px: px, py: py, fx: (px - padPx()) / cellPx() + minX, fy: (py - padPx()) / cellPx() + minY };
    }
    function hitPartAt(px, py) {
      var best = null, bestD = 22;
      parts.forEach(function (p) {
        var t = termPts(p);
        var mx = (sx(t[0].x) + sx(t[1].x)) / 2;
        var my = (sy(t[0].y) + sy(t[1].y)) / 2 + (p.type === 'ground' ? 11 : 0);
        var d = Math.hypot(px - mx, py - my);
        if (d < bestD) { bestD = d; best = p; }
      });
      return best;
    }
    function snapEdge(fx, fy) {
      // Nearest horizontal unit edge (hx..hx+1, hy) vs vertical unit edge (vx, vy..vy+1)
      var hx = Math.floor(fx), hy = Math.round(fy);
      var dh = Math.hypot(fx - (hx + 0.5), fy - hy);
      var vx = Math.round(fx), vy = Math.floor(fy);
      var dv = Math.hypot(fx - vx, fy - (vy + 0.5));
      if (dh <= dv) return { x: hx, y: hy, rot: 0, mx: hx + 0.5, my: hy };
      return { x: vx, y: vy, rot: 1, mx: vx, my: vy + 0.5 };
    }
    function onStageTap(ev) {
      ev.preventDefault();
      var pt = stagePoint(ev);
      if (!tool || tool === 'select') {
        var hit = hitPartAt(pt.px, pt.py);
        if (hit) { selected = hit; openInspector(hit); render(); }
        else { selected = null; closeInspector(); render(); }
        return;
      }
      if (tool === 'ground') {
        var gx = Math.round(pt.fx), gy = Math.round(pt.fy);
        var gHit = parts.find(function (p) { var t = termPts(p); return p.type === 'ground' && t[0].x === gx && t[0].y === gy; });
        if (gHit) { selected = gHit; openInspector(gHit); render(); return; }
        placeGround(gx, gy);
        return;
      }
      var edge = snapEdge(pt.fx, pt.fy);
      var occ = parts.find(function (p) {
        if (p.type === 'ground') return false;
        var t = termPts(p);
        return ((t[0].x + t[1].x) / 2 === edge.mx) && ((t[0].y + t[1].y) / 2 === edge.my);
      });
      if (occ) { selected = occ; openInspector(occ); render(); toast('Selected existing part on that edge'); return; }
      placePart(tool, edge.x, edge.y, edge.rot);
    }
    if (opts.editable) {
      stage.addEventListener('pointerdown', onStageTap);
    }
    function placeGround(gx, gy) {
      var np = { id: 'u' + (Date.now() % 100000) + Math.floor(Math.random() * 1000), type: 'ground', ax: gx, ay: gy, bx: gx, by: gy };
      parts.push(np);
      selected = np; render(); openInspector(np);
      notifyChange();
      toast('Placed Ground');
    }
    function placePart(type, cx, cy, rot) {
      var np = { id: 'u' + (Date.now() % 100000) + Math.floor(Math.random() * 1000), type: type, x: cx, y: cy, rot: rot || 0 };
      if (DEFAULT_VALUE[type] != null && type !== 'switch') np.value = DEFAULT_VALUE[type];
      if (type === 'switch' || type === 'breaker') np.state = 'closed';
      parts.push(np);
      selected = np; render(); openInspector(np);
      notifyChange();
      toast('Placed ' + (PART_LABEL[type] || type));
    }

    function rotatePart90(p) {
      var t = termPts(p);
      var x0 = Math.min(t[0].x, t[1].x), y0 = Math.min(t[0].y, t[1].y);
      var curRot;
      if (p.rot != null && p.ax == null) curRot = ((p.rot | 0) % 4 + 4) % 4;
      else if (t[0].y === t[1].y) curRot = (t[0].x < t[1].x) ? 0 : 2;
      else curRot = (t[0].y < t[1].y) ? 1 : 3;
      delete p.ax; delete p.ay; delete p.bx; delete p.by;
      p.x = x0; p.y = y0; p.rot = (curRot + 1) % 4;
    }
    function flipPart(p) {
      if (p.ax != null) { var t = p.ax; p.ax = p.bx; p.bx = t; var u = p.ay; p.ay = p.by; p.by = u; }
      else { p.rot = (((p.rot || 0) + 2) % 4 + 4) % 4; }
    }

    /* ---- inspector ---- */
    var inspector = null;
    function openInspector(p) {
      closeInspector();
      inspector = document.createElement('div');
      inspector.className = 'inspector';
      var vctl = '';
      var hasVal = (p.type === 'battery' || p.type === 'acsrc' || p.type === 'resistor' || p.type === 'lamp' || p.type === 'capacitor' || p.type === 'inductor' || p.type === 'currentsrc' || p.type === 'breaker');
      if (hasVal) {
        var rg = rangeFor(p.type);
        var valTitle = (p.type === 'breaker') ? 'Trip current rating' : 'Value';
        vctl = '<div class="field"><label>' + valTitle + '</label>' +
          '<input type="range" min="' + rg.min + '" max="' + rg.max + '" step="' + rg.step + '" value="' + (p.value != null ? p.value : rg.min) + '" id="insp-val">' +
          '<span class="ctrl-val" id="insp-val-t">' + esc(Engine.formatSI(p.value || 0, unitFor(p.type))) + '</span></div>';
      }
      var toggle = (p.type === 'switch' || p.type === 'breaker') ? '<div class="field"><label>State</label><div class="toggle"><button data-s="closed" class="' + (p.state !== 'open' ? 'on' : '') + '">Closed (ON)</button><button data-s="open" class="' + (p.state === 'open' ? 'on' : '') + '">Open (OFF)</button></div></div>' : '';
      var inspImg = PART_IMG[p.type];
      if ((p.type === 'lamp' || p.type === 'led') && steadyBrightness(p) > 0.02 && PART_IMG_LIT[p.type]) inspImg = PART_IMG_LIT[p.type];
      else if (p.type === 'breaker' && (p.state === 'open' || (result && result.tripped && result.tripped[p.id])) && PART_IMG_OFF.breaker) inspImg = PART_IMG_OFF.breaker;
      var headLead = inspImg ? '<img class="insp-thumb" src="' + inspImg + '" alt="">' : I(iconForPart(p.type));
      inspector.innerHTML =
        '<h4>' + headLead + '<span>' + esc(PART_LABEL[p.type] || p.type) + '</span></h4>' +
        vctl + toggle +
        '<div class="insp-btns">' +
          (p.type !== 'ground' ? '<button class="btn sm ghost" id="insp-rot">' + I('rotate') + ' Rotate</button>' : '') +
          (p.type === 'diode' || p.type === 'led' || p.type === 'battery' || p.type === 'acsrc' || p.type === 'currentsrc' ? '<button class="btn sm ghost" id="insp-flip">' + I('refresh') + ' Flip</button>' : '') +
          '<button class="btn sm" style="border-color:var(--bad);color:var(--bad)" id="insp-del">' + I('trash') + ' Delete</button>' +
        '</div>';
      document.body.appendChild(inspector);
      requestAnimationFrame(function () { inspector.classList.add('open'); });
      var valEl = $('#insp-val', inspector), valT = $('#insp-val-t', inspector);
      if (valEl) valEl.oninput = function () {
        p.value = parseFloat(valEl.value); valT.textContent = Engine.formatSI(p.value, unitFor(p.type));
        solve(); drawSchematic(); notifySolve(); notifyChange();
      };
      var tg = $('.toggle', inspector);
      if (tg) $all('button', tg).forEach(function (b) { b.onclick = function () { p.state = b.getAttribute('data-s'); openInspector(p); render(); notifyChange(); }; });
      var rot = $('#insp-rot', inspector); if (rot) rot.onclick = function () { rotatePart90(p); render(); };
      var flip = $('#insp-flip', inspector); if (flip) flip.onclick = function () { flipPart(p); render(); };
      var del = $('#insp-del', inspector); if (del) del.onclick = function () {
        parts = parts.filter(function (q) { return q.id !== p.id; }); selected = null; closeInspector(); render();
        notifyChange();
      };
    }
    function closeInspector() { if (inspector) { inspector.remove(); inspector = null; } }
    function rangeFor(type) {
      if (type === 'battery') return { min: 0, max: 24, step: 0.5 };
      if (type === 'acsrc') return { min: 0, max: 240, step: 1 };
      if (type === 'breaker') return { min: 1, max: 63, step: 1 };
      if (type === 'resistor' || type === 'lamp') return { min: 1, max: 10000, step: 1 };
      if (type === 'capacitor') return { min: 1e-7, max: 5e-3, step: 1e-7 };
      if (type === 'inductor') return { min: 1e-4, max: 2, step: 1e-4 };
      if (type === 'currentsrc') return { min: 0, max: 0.2, step: 0.001 };
      return { min: 0, max: 10, step: 1 };
    }
    function unitFor(type) {
      return ({ battery: 'V', acsrc: 'V', breaker: 'A', resistor: 'Ω', lamp: 'Ω', capacitor: 'F', inductor: 'H', currentsrc: 'A' })[type] || '';
    }

    /* ---- auto controls (live parameters) ---- */
    function controlsHTML() {
      var html = '';
      if (isAC()) {
        html += '<div class="ctrl"><div class="ctrl-top"><span>AC frequency</span><span class="ctrl-val" id="ctl-freq-t">' + freq.toFixed(0) + ' Hz</span></div>' +
          '<input type="range" min="10" max="500" step="5" value="' + freq + '" id="ctl-freq"></div>';
      }
      parts.forEach(function (p) {
        if (p.type === 'switch') {
          html += '<div class="ctrl"><div class="ctrl-top"><span>' + esc(PART_LABEL[p.type]) + '</span></div>' +
            '<div class="toggle" data-id="' + p.id + '"><button data-s="closed" class="' + (p.state !== 'open' ? 'on' : '') + '">Closed (ON)</button><button data-s="open" class="' + (p.state === 'open' ? 'on' : '') + '">Open (OFF)</button></div></div>';
        } else if (p.type === 'breaker') {
          var brg = rangeFor('breaker');
          html += '<div class="ctrl"><div class="ctrl-top"><span>' + esc(PART_LABEL[p.type]) + ' . Trip rating</span><span class="ctrl-val" id="ctl-' + p.id + '-t">' + esc(Engine.formatSI(p.value || 16, 'A')) + '</span></div>' +
            '<input type="range" min="' + brg.min + '" max="' + brg.max + '" step="' + brg.step + '" value="' + (p.value != null ? p.value : 16) + '" data-id="' + p.id + '" class="ctl-range">' +
            '<div style="margin-top:6px"><div class="toggle" data-id="' + p.id + '"><button data-s="closed" class="' + (p.state !== 'open' ? 'on' : '') + '">Breaker ON</button><button data-s="open" class="' + (p.state === 'open' ? 'on' : '') + '">Breaker OFF</button></div></div></div>';
        } else if (['battery', 'acsrc', 'resistor', 'lamp', 'capacitor', 'inductor', 'currentsrc'].indexOf(p.type) >= 0) {
          var rg = rangeFor(p.type);
          var flipBtn = (p.type === 'battery') ? ' <button class="btn sm ghost ctl-flip" data-flip="' + p.id + '" style="padding:3px 9px;font-size:11.5px">' + I('refresh') + ' Flip +/-</button>' : '';
          html += '<div class="ctrl"><div class="ctrl-top"><span>' + esc(PART_LABEL[p.type]) + flipBtn + '</span><span class="ctrl-val" id="ctl-' + p.id + '-t">' + esc(Engine.formatSI(p.value || 0, unitFor(p.type))) + '</span></div>' +
            '<input type="range" min="' + rg.min + '" max="' + rg.max + '" step="' + rg.step + '" value="' + (p.value != null ? p.value : rg.min) + '" data-id="' + p.id + '" class="ctl-range"></div>';
        }
      });
      if (!html) return '';
      var box = document.createElement('div'); box.className = 'controls no-print';
      box.innerHTML = html;
      var f = $('#ctl-freq', box);
      if (f) f.oninput = function () {
        freq = parseFloat(f.value); $('#ctl-freq-t', box).textContent = freq.toFixed(0) + ' Hz';
        solve(); drawSchematic(); notifySolve();
      };
      $all('.ctl-flip', box).forEach(function (fb) {
        fb.onclick = function () {
          var id = fb.getAttribute('data-flip');
          var p = parts.find(function (q) { return q.id === id; }); if (!p) return;
          flipPart(p); solve(); drawSchematic(); notifySolve();
        };
      });
      $all('.toggle[data-id]', box).forEach(function (tg) {
        var id = tg.getAttribute('data-id');
        $all('button', tg).forEach(function (b) { b.onclick = function () {
          var p = parts.find(function (q) { return q.id === id; }); if (!p) return;
          p.state = b.getAttribute('data-s');
          $all('button', tg).forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on');
          solve(); drawSchematic(); notifySolve();
        }; });
      });
      $all('.ctl-range', box).forEach(function (r) {
        var id = r.getAttribute('data-id');
        r.oninput = function () {
          var p = parts.find(function (q) { return q.id === id; }); if (!p) return;
          p.value = parseFloat(r.value);
          var t = $('#ctl-' + id + '-t', box); if (t) t.textContent = Engine.formatSI(p.value, unitFor(p.type));
          solve(); drawSchematic(); notifySolve();
        };
      });
      return box;
    }

    api = {
      el: root,
      getParts: function () { return cloneParts(parts); },
      setParts: function (pp) { parts = cloneParts(pp); selected = null; closeInspector(); render(); },
      solve: function () { solve(); return result; },
      getResult: function () { return result; },
      readouts: function () { return readoutsHTML(); },
      controls: function () { return controlsHTML(); },
      refresh: function () { render(); },
      destroy: function () { if (raf) cancelAnimationFrame(raf); closeInspector(); }
    };
    render();
    return api;
  }

  /* ============================ SCREEN ROUTER ============================ */
  var screen = { name: 'home' };
  var currentSim = null;
  var navStack = [screen];
  function go(name, params) {
    screen = Object.assign({ name: name }, params || {});
    navStack.push(screen);
    if (navStack.length > 40) navStack.shift();
    render(); window.scrollTo(0, 0);
  }
  function goTab(name) { screen = { name: name }; navStack.length = 0; navStack.push(screen); render(); window.scrollTo(0, 0); }
  window.__back = function () {
    if (navStack.length > 1) { navStack.pop(); screen = navStack[navStack.length - 1]; render(); window.scrollTo(0, 0); return true; }
    return false;
  };

  function topbar(title, leftAction) {
    var left = leftAction ? '<button class="icon-btn" id="tb-back">' + I('chevL') + '</button>' : '<span class="brand"><span class="brand-ico">' + I('bolt') + '</span>ElecSim</span>';
    return '<div class="topbar">' + left +
      (title ? '<div style="font-weight:800;font-size:16px">' + esc(title) + '</div>' : '<div></div>') +
      '<button class="icon-btn" id="tb-theme">' + I(S.theme === 'day' ? 'moon' : 'sun') + '</button></div>';
  }
  function bindTop() {
    var b = $('#tb-back', app); if (b) b.onclick = function () { if (!window.__back() && screen.name !== 'home') goTab('home'); };
    var th = $('#tb-theme', app); if (th) th.onclick = function () { toggleTheme(); };
  }
  function navbar(active) {
    var items = [['home', 'home', 'Home'], ['levels', 'layers', 'Learn'], ['sandbox', 'grid', 'Sandbox'], ['guide', 'book', 'Guide'], ['profile', 'award', 'You']];
    return '<div class="navbar">' + items.map(function (it) {
      return '<button class="nav-btn' + (active === it[0] ? ' active' : '') + '" data-go="' + it[0] + '">' + I(it[1]) + esc(it[2]) + '</button>';
    }).join('') + '</div>';
  }
  function bindNav() {
    $all('.nav-btn', app).forEach(function (b) { b.onclick = function () { goTab(b.getAttribute('data-go')); }; });
  }
  function toggleTheme() {
    S.theme = S.theme === 'day' ? 'night' : 'day';
    document.documentElement.dataset.theme = S.theme;
    kvSet('state', S); render();
  }

  /* ============================== SCREENS =============================== */
  function render() {
    document.documentElement.dataset.theme = S.theme;
    if (currentSim) { try { currentSim.destroy(); } catch (e) {} currentSim = null; }
    switch (screen.name) {
      case 'home': renderHome(); break;
      case 'levels': renderLevels(); break;
      case 'level': renderLevel(screen.id); break;
      case 'lesson': renderLesson(screen.id); break;
      case 'quiz': renderQuiz(screen.id); break;
      case 'sandbox': renderSandbox(); break;
      case 'guide': renderGuide(); break;
      case 'guideChapter': renderGuideChapter(screen.id); break;
      case 'exam': renderExam(); break;
      case 'certificate': renderCertificate(); break;
      case 'profile': renderProfile(); break;
      case 'settings': renderSettings(); break;
      default: renderHome();
    }
    bindTop();
    bindNav();
  }

  function goSandboxPreset(preset) {
    screen = { name: 'sandbox', preset: preset };
    navStack.push(screen);
    if (navStack.length > 40) navStack.shift();
    render(); window.scrollTo(0, 0);
  }
  function hwCardsHTML() {
    return '<div class="hw-grid">' + HARDWARE_BENCH.map(function (it) {
      return '<button type="button" class="hw-card" data-hw-preset="' + esc(it.preset) + '">' +
        '<div class="hw-photo"><img src="' + PART_IMG[it.type] + '" alt="' + esc(it.title) + '" loading="lazy"></div>' +
        '<div class="hw-tag">' + esc(it.tag) + '</div>' +
        '<h4>' + esc(it.title) + '</h4>' +
        '<p>' + esc(it.desc) + '</p></button>';
    }).join('') + '</div>';
  }
  function bindHardwareCards() {
    $all('[data-hw-preset]', app).forEach(function (b) {
      b.onclick = function () { goSandboxPreset(b.getAttribute('data-hw-preset')); };
    });
  }
  function lessonHardwareHTML(parts) {
    var seen = {}, chips = '';
    (parts || []).forEach(function (p) {
      if (!PART_IMG[p.type] || seen[p.type]) return;
      seen[p.type] = true;
      chips += '<span class="lesson-hw-chip"><img src="' + PART_IMG[p.type] + '" alt=""><span>' + esc(PART_LABEL[p.type] || p.type) + '</span></span>';
    });
    return chips ? '<div class="lesson-hw">' + chips + '</div>' : '';
  }

  function renderHome() {
    h(topbar('', false) +
      '<div class="hero">' +
        '<h1>Electricity, <span class="grad">live.</span></h1>' +
        '<p>Build real circuits with real-world electrical hardware and schematic views. Watch current flow from beginner basics to AC, breakers, lamps and semiconductors — 100% offline.</p>' +
        '<div class="stat-strip">' +
          '<span class="chip">' + I('layers') + doneCount() + ' / ' + (COURSE ? COURSE.topics.length : '?') + ' lessons</span>' +
          '<span class="chip">' + I('flame') + streak() + ' day streak</span>' +
          '<span class="chip">' + I('bolt') + 'Real-world + Schematic</span>' +
        '</div>' +
        '<button class="btn big amber" data-go="levels">' + I('rocket') + ' Start learning</button>' +
        '<button class="btn big ghost" data-go="sandbox">' + I('grid') + ' Open the sandbox</button>' +
      '</div>' +
      '<div class="group-label">Real-world hardware bench (tap to simulate)</div>' +
      hwCardsHTML() +
      '<div class="group-label">Why ElecSim</div>' +
      '<div class="card-list">' +
        card('bolt', 'Real-time simulation', 'Every circuit is solved with Modified Nodal Analysis. Switch seamlessly between real-world hardware photos and IEC/IEEE schematics.') +
        card('layers', 'Beginner to pro', '34 lessons take you from charge and Ohm’s law to residential breakers, AC phasors, transformers, motors and transistors.') +
        card('target', 'Learn by doing', 'Flip wall switches, test MCB overload trips, watch ceiling lamps glow and multimeters read. Then prove it with a quiz.') +
        card('shield', 'Private & offline', 'No account, no network. Your progress stays on your device.') +
      '</div>' +
      '<div class="credit">by ' + esc(APP_AUTHOR) + ' &middot; v' + APP_VERSION + '</div>' +
      navbar('home'));
    $all('[data-go]', app).forEach(function (b) { b.onclick = function () { goTab(b.getAttribute('data-go')); }; });
    bindHardwareCards();
  }
  function card(icon, title, body) {
    return '<div class="card"><div class="row-between"><div style="font-weight:700;font-size:16px">' + esc(title) + '</div><span style="color:var(--accent);width:26px;height:26px;display:grid;place-items:center">' + I(icon) + '</span></div><p class="muted" style="margin:6px 0 0">' + esc(body) + '</p></div>';
  }

  function renderLevels() {
    h(topbar('Learn', true) +
      '<div class="screen-title">Choose your level</div><div class="screen-sub">Work through in order — each lesson unlocks the next.</div>' +
      '<div class="card-list">' +
        COURSE.levels.map(function (lv) {
          var ts = COURSE.topics.filter(function (t) { return t.level === lv.id; });
          var done = ts.filter(lessonDone).length;
          return '<div class="card level-card" data-level="' + lv.id + '">' +
            '<div class="lc-ico">' + I(lv.icon || 'layers') + '</div>' +
            '<div style="flex:1"><h3>' + esc(lv.name) + '</h3><p>' + esc(lv.desc) + '</p>' +
            '<div class="progressbar" style="margin-top:8px"><i style="width:' + (100 * done / ts.length) + '%"></i></div>' +
            '<div class="count" style="margin-top:4px">' + done + ' / ' + ts.length + ' complete</div></div></div>';
        }).join('') +
      '</div>' + navbar('levels'));
    $all('[data-level]', app).forEach(function (b) { b.onclick = function () { go('level', { id: b.getAttribute('data-level') }); }; });
  }

  function renderLevel(id) {
    var lv = COURSE.levels.find(function (l) { return l.id === id; });
    var ts = COURSE.topics.filter(function (t) { return t.level === id; });
    h(topbar(lv.name, true) +
      '<div class="screen-title">' + esc(lv.name) + '</div><div class="screen-sub">' + esc(lv.desc) + '</div>' +
      '<div class="card-list">' +
        ts.map(function (t) {
          var unlocked = lessonUnlocked(t);
          var done = lessonDone(t);
          return '<div class="card lesson-row ' + (done ? 'done' : '') + (unlocked ? '' : 'locked') + '" data-topic="' + t.id + '">' +
            '<div class="num">' + (done ? I('check') : (unlocked ? t.n : I('lock'))) + '</div>' +
            '<div style="flex:1"><h4>' + esc(t.title) + '</h4>' +
            '<div class="lr-sub"><span class="tag">' + (unlocked ? 'Ready' : 'Locked') + '</span>' +
            (t.circuit ? '<span class="tag">' + I('bolt') + ' Live sim</span>' : '') +
            (done ? '<span class="tag" style="color:var(--good)">Completed</span>' : '') + '</div></div>' +
            (unlocked ? '<span style="color:var(--muted)">' + I('chevR') + '</span>' : '') + '</div>';
        }).join('') +
      '</div>' + navbar('levels'));
    $all('[data-topic]', app).forEach(function (b) {
      b.onclick = function () {
        var t = topicById(b.getAttribute('data-topic'));
        if (!lessonUnlocked(t)) { toast('Finish the previous lesson first', 'lock'); return; }
        go('lesson', { id: t.id });
      };
    });
  }

  function renderLesson(id) {
    var t = topicById(id);
    var lv = levelOf(t);
    h(topbar(t.title, true) +
      '<div class="group-label" style="margin-top:6px">' + esc(lv.name) + ' &middot; Lesson ' + t.n + '</div>' +
      '<div class="card"><div id="theory"></div></div>' +
      (t.circuit ? '<div class="group-label">Live simulation</div>' + lessonHardwareHTML(t.circuit.parts) + '<div id="sim-host"></div><div id="controls-host"></div><div id="readouts-host"></div>' : '') +
      '<div class="group-label">Check your understanding</div>' +
      '<button class="btn big" data-quiz="' + t.id + '">' + I('target') + ' Take the quiz</button>' +
      navbar('levels'));
    // theory
    var th = $('#theory', app);
    th.innerHTML = (t.theory || []).map(theoryBlock).join('');
    if (t.circuit) {
      var sim = null;
      sim = createSim(t.circuit.parts, {
        editable: false, modeIcon: 'bolt',
        onSolve: function (res, parts, inst) {
          var s = inst || sim;
          var ro = $('#readouts-host', app); if (ro && s) ro.innerHTML = s.readouts();
        }
      });
      $('#sim-host', app).appendChild(sim.el);
      var ch = $('#controls-host', app);
      var ctl = sim.controls(); if (ctl) ch.appendChild(ctl);
      var ro = $('#readouts-host', app); if (ro) ro.innerHTML = sim.readouts();
      currentSim = sim;
    }
    $all('[data-quiz]', app).forEach(function (b) { b.onclick = function () { go('quiz', { id: b.getAttribute('data-quiz') }); }; });
  }

  function theoryBlock(b) {
    if (b.type === 'p') return '<p>' + inline(b.text) + '</p>';
    if (b.type === 'h') return '<h3 style="margin:14px 0 2px;font-size:17px">' + esc(b.text) + '</h3>';
    if (b.type === 'def') return '<div class="def"><b>' + esc(b.term) + '</b> — ' + inline(b.text) + '</div>';
    if (b.type === 'eq') return '<div class="eq">' + esc(b.text) + '</div>';
    if (b.type === 'tip') return '<div class="tip"><b>Tip:</b> ' + inline(b.text) + '</div>';
    if (b.type === 'list') return '<ul style="margin:8px 0;padding-left:20px">' + (b.items || []).map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</ul>';
    return '';
  }
  function inline(s) {
    return esc(s).replace(/\*([^*]+)\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code class="kbd">$1</code>');
  }

  /* ---- quiz ---- */
  function renderQuiz(id) {
    var t = topicById(id);
    var qs = t.quiz || [];
    var idx = 0, correct = 0, answered = [];
    h(topbar(t.title + ' quiz', true) +
      '<div class="screen-title">Quiz</div><div class="screen-sub">' + qs.length + ' questions &middot; answer to learn.</div>' +
      '<div id="quiz-host"></div>' + navbar('levels'));
    function show() {
      var host = $('#quiz-host', app);
      if (idx >= qs.length) { finish(); return; }
      var q = qs[idx];
      host.innerHTML = '<div class="quiz-q">' + (idx + 1) + '. ' + inline(q.q) + '</div>' +
        q.options.map(function (o, i) {
          return '<button class="opt" data-i="' + i + '">' + inline(o) + '<span class="opt-ico"></span></button>';
        }).join('') +
        '<div class="quiz-feedback" id="qfb"></div>' +
        '<div class="row-between" style="margin-top:12px"><span class="count">' + (idx + 1) + ' / ' + qs.length + '</span>' +
        '<button class="btn sm" id="qnext" disabled>' + (idx === qs.length - 1 ? 'Finish' : 'Next') + ' ' + I('chevR') + '</button></div>';
      $all('.opt', host).forEach(function (b) {
        b.onclick = function () {
          if (b.hasAttribute('data-done')) return;
          $all('.opt', host).forEach(function (x) { x.setAttribute('data-done', '1'); });
          var i = parseInt(b.getAttribute('data-i'), 10);
          var right = (i === q.answer);
          if (right) { b.classList.add('correct'); correct++; }
          else { b.classList.add('wrong'); var rb = $all('.opt', host)[q.answer]; if (rb) rb.classList.add('correct'); }
          answered.push(right);
          var fb = $('#qfb', host);
          fb.className = 'quiz-feedback show ' + (right ? 'ok' : 'no');
          fb.innerHTML = (right ? I('check') + ' Correct. ' : I('x') + ' Not quite. ') + inline(q.explain || '');
          $('#qnext', host).disabled = false;
        };
      });
      $('#qnext', host).onclick = function () { idx++; show(); };
    }
    function finish() {
      var pct = Math.round(100 * correct / qs.length);
      var pass = correct >= Math.ceil(qs.length * 0.6);
      S.quiz[t.id] = { score: pct, correct: correct, total: qs.length };
      if (pass) { S.done[t.id] = true; recordDay(); }
      kvSet('state', S);
      h(topbar('Result', true) +
        '<div class="card center" style="margin-top:18px">' +
        '<div style="font-size:46px;color:' + (pass ? 'var(--good)' : 'var(--bad)') + '">' + I(pass ? 'medal' : 'refresh') + '</div>' +
        '<h2 style="margin:6px 0">' + pct + '%</h2>' +
        '<p class="muted">' + correct + ' of ' + qs.length + ' correct.</p>' +
        (pass ? '<p style="color:var(--good);font-weight:700">' + I('check') + ' Lesson complete! Next lesson unlocked.</p>'
              : '<p style="color:var(--bad)">You need 60% to pass. Review the lesson and try again.</p>') +
        '<button class="btn big" data-act="retry">' + I('refresh') + ' ' + (pass ? 'Continue' : 'Retry quiz') + '</button>' +
        (pass ? '<button class="btn big ghost" data-act="next">Next lesson ' + I('chevR') + '</button>' : '') +
        '</div>' + navbar('levels'));
      $all('[data-act]', app).forEach(function (b) {
        b.onclick = function () {
          var a = b.getAttribute('data-act');
          if (a === 'retry') { if (pass) { var nx = nextTopic(t); if (nx) go('lesson', { id: nx.id }); else go('levels'); } else go('quiz', { id: t.id }); }
          else if (a === 'next') { var nx2 = nextTopic(t); if (nx2) go('lesson', { id: nx2.id }); else go('levels'); }
        };
      });
    }
    show();
  }
  function nextTopic(t) {
    var i = COURSE.topics.indexOf(t);
    return COURSE.topics[i + 1] || null;
  }

  /* ---- sandbox ---- */
  var sandboxSim = null;
  var SANDBOX_PRESETS = {
    house: function () {
      return [
        { id: 'ac', type: 'acsrc', ax: 1, ay: 0, bx: 0, by: 0, value: 120 },
        { id: 'mcb', type: 'breaker', ax: 1, ay: 0, bx: 2, by: 0, value: 16, state: 'closed' },
        { id: 'sw', type: 'switch', ax: 2, ay: 0, bx: 3, by: 0, state: 'closed' },
        { id: 'lmp', type: 'lamp', ax: 3, ay: 0, bx: 4, by: 0, value: 100 },
        { id: 'w1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
        { id: 'w2a', type: 'wire', ax: 4, ay: 1, bx: 2, by: 1 },
        { id: 'w2b', type: 'wire', ax: 2, ay: 1, bx: 0, by: 1 },
        { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
        { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
      ];
    },
    lamp: function () { return defaultSandbox(); },
    parallel: function () {
      return [
        { id: 'b', type: 'battery', ax: 0, ay: 0, bx: 0, by: 1, value: 9 },
        { id: 'wt1', type: 'wire', ax: 0, ay: 0, bx: 1, by: 0 },
        { id: 'wt2', type: 'wire', ax: 1, ay: 0, bx: 2, by: 0 },
        { id: 'r1', type: 'resistor', ax: 1, ay: 0, bx: 1, by: 1, value: 100 },
        { id: 'r2', type: 'resistor', ax: 2, ay: 0, bx: 2, by: 1, value: 220 },
        { id: 'wb2', type: 'wire', ax: 2, ay: 1, bx: 1, by: 1 },
        { id: 'wb1', type: 'wire', ax: 1, ay: 1, bx: 0, by: 1 },
        { id: 'g', type: 'ground', ax: 0, ay: 1, bx: 0, by: 1 }
      ];
    },
    led: function () {
      return [
        { id: 'b', type: 'battery', ax: 1, ay: 0, bx: 0, by: 0, value: 5 },
        { id: 's', type: 'switch', ax: 1, ay: 0, bx: 2, by: 0, state: 'closed' },
        { id: 'r', type: 'resistor', ax: 2, ay: 0, bx: 3, by: 0, value: 220 },
        { id: 'd', type: 'led', ax: 3, ay: 0, bx: 4, by: 0 },
        { id: 'w1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
        { id: 'w2a', type: 'wire', ax: 4, ay: 1, bx: 2, by: 1 },
        { id: 'w2b', type: 'wire', ax: 2, ay: 1, bx: 0, by: 1 },
        { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
        { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
      ];
    },
    rlc: function () {
      return [
        { id: 'a', type: 'acsrc', ax: 1, ay: 0, bx: 0, by: 0, value: 10 },
        { id: 'r', type: 'resistor', ax: 1, ay: 0, bx: 2, by: 0, value: 30 },
        { id: 'l', type: 'inductor', ax: 2, ay: 0, bx: 3, by: 0, value: 0.05 },
        { id: 'c', type: 'capacitor', ax: 3, ay: 0, bx: 4, by: 0, value: 1e-5 },
        { id: 'am', type: 'ammeter', ax: 4, ay: 0, bx: 5, by: 0 },
        { id: 'w1', type: 'wire', ax: 5, ay: 0, bx: 5, by: 1 },
        { id: 'w2a', type: 'wire', ax: 5, ay: 1, bx: 2, by: 1 },
        { id: 'w2b', type: 'wire', ax: 2, ay: 1, bx: 0, by: 1 },
        { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
        { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
      ];
    }
  };
  function renderSandbox() {
    var seed = (screen.preset && SANDBOX_PRESETS[screen.preset]) ? SANDBOX_PRESETS[screen.preset]() : (S.sandbox || defaultSandbox());
    delete screen.preset;
    h(topbar('Sandbox', true) +
      '<div class="group-label" style="margin-top:6px">Build any circuit</div>' +
      '<p class="note">Pick a real-world part below the canvas, then tap between two grid dots to wire it (or toggle Real world / Schematic in the header).</p>' +
      '<div class="stat-strip" style="justify-content:flex-start;margin:8px 0">' +
        '<button class="btn sm ghost" data-preset="house">' + I('breaker') + ' House wiring</button>' +
        '<button class="btn sm ghost" data-preset="lamp">' + I('bulb') + ' Lamp loop</button>' +
        '<button class="btn sm ghost" data-preset="parallel">' + I('layers') + ' Parallel</button>' +
        '<button class="btn sm ghost" data-preset="led">' + I('led') + ' Switch + LED</button>' +
        '<button class="btn sm ghost" data-preset="rlc">' + I('wave') + ' AC RLC</button>' +
      '</div>' +
      '<div id="sb-host"></div><div id="sb-ctl"></div><div id="sb-ro"></div>' +
      '<div class="row-between" style="margin-top:10px">' +
        '<button class="btn sm ghost" id="sb-clear">' + I('trash') + ' Clear</button>' +
        '<button class="btn sm ghost" id="sb-reset">' + I('refresh') + ' Reset</button>' +
        '<button class="btn sm ghost" id="sb-save">' + I('check') + ' Save</button>' +
      '</div>' + navbar('sandbox'));
    sandboxSim = null;
    function syncControls(inst) {
      var s = inst || sandboxSim;
      var ch = $('#sb-ctl', app); if (!ch || !s) return;
      ch.innerHTML = '';
      var ctl = s.controls(); if (ctl) ch.appendChild(ctl);
    }
    sandboxSim = createSim(seed, {
      editable: true,
      onSolve: function (res, parts, inst) {
        var s = inst || sandboxSim;
        var ro = $('#sb-ro', app); if (ro && s) ro.innerHTML = s.readouts();
      },
      onChange: function (parts, inst) { syncControls(inst); }
    });
    $('#sb-host', app).appendChild(sandboxSim.el);
    syncControls(sandboxSim);
    $('#sb-ro', app).innerHTML = sandboxSim.readouts();
    currentSim = sandboxSim;
    $all('[data-preset]', app).forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-preset');
        if (SANDBOX_PRESETS[k]) {
          sandboxSim.setParts(SANDBOX_PRESETS[k]());
          syncControls(sandboxSim);
          toast('Loaded preset', 'bolt');
        }
      };
    });
    $('#sb-clear', app).onclick = function () { sandboxSim.setParts([{ id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }]); syncControls(sandboxSim); };
    $('#sb-reset', app).onclick = function () { S.sandbox = null; kvSet('state', S); sandboxSim.setParts(defaultSandbox()); syncControls(sandboxSim); toast('Sandbox reset', 'refresh'); };
    $('#sb-save', app).onclick = function () { S.sandbox = sandboxSim.getParts(); kvSet('state', S); toast('Sandbox saved', 'check'); };
  }
  function defaultSandbox() {
    // a simple battery + switch + resistor + lamp loop
    return [
      { id: 'b', type: 'battery', ax: 1, ay: 0, bx: 0, by: 0, value: 9 },
      { id: 's', type: 'switch', ax: 1, ay: 0, bx: 2, by: 0, state: 'closed' },
      { id: 'r', type: 'resistor', ax: 2, ay: 0, bx: 3, by: 0, value: 100 },
      { id: 'l', type: 'lamp', ax: 3, ay: 0, bx: 4, by: 0, value: 100 },
      { id: 'w1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
      { id: 'w2a', type: 'wire', ax: 4, ay: 1, bx: 2, by: 1 },
      { id: 'w2b', type: 'wire', ax: 2, ay: 1, bx: 0, by: 1 },
      { id: 'w3', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
      { id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }
    ];
  }

  /* ---- guide ---- */
  function renderGuide() {
    h(topbar('Reference guide', true) +
      '<div class="screen-title">Electricity reference</div><div class="screen-sub">A compact handbook from first principles to power systems.</div>' +
      '<div class="card-list">' +
        (GUIDE.chapters || []).map(function (c, i) {
          return '<div class="card lesson-row" data-ch="' + i + '"><div class="num">' + (i + 1) + '</div>' +
            '<div style="flex:1"><h4>' + esc(c.title) + '</h4><p class="muted" style="margin:2px 0 0">' + esc((c.body || []).length) + ' sections</p></div>' +
            I('chevR') + '</div>';
        }).join('') +
      '</div>' +
      '<div class="group-label">Real-world hardware catalog (tap to test live)</div>' +
      hwCardsHTML() +
      navbar('guide'));
    $all('[data-ch]', app).forEach(function (b) { b.onclick = function () { go('guideChapter', { id: parseInt(b.getAttribute('data-ch'), 10) }); }; });
    bindHardwareCards();
  }
  function renderGuideChapter(i) {
    var c = GUIDE.chapters[i];
    h(topbar(c.title, true) +
      '<div class="screen-title">' + esc(c.title) + '</div>' +
      '<div class="card"><div id="gbody"></div></div>' + navbar('guide'));
    $('#gbody', app).innerHTML = (c.body || []).map(function (b) {
      if (b.h) return '<h3 style="margin:14px 0 2px;font-size:17px">' + esc(b.h) + '</h3>';
      if (b.eq) return '<div class="eq">' + esc(b.eq) + '</div>';
      if (b.bullets) return '<ul style="margin:8px 0;padding-left:20px">' + b.bullets.map(function (x) { return '<li>' + inline(x) + '</li>'; }).join('') + '</ul>';
      return '<p>' + inline(b.p || '') + '</p>';
    }).join('');
  }

  /* ---- exam + certificate ---- */
  function renderExam() {
    var qs = [];
    COURSE.topics.forEach(function (t) { if (t.quiz && t.quiz.length) qs.push(t.quiz[Math.floor(Math.random() * t.quiz.length)]); });
    var idx = 0, correct = 0;
    h(topbar('Final exam', true) +
      '<div class="screen-title">Final exam</div><div class="screen-sub">' + qs.length + ' questions, one per lesson. Score 70% or more to earn your certificate.</div>' +
      '<div id="exam-host"></div>' + navbar('profile'));
    function show() {
      var host = $('#exam-host', app);
      if (idx >= qs.length) { finish(); return; }
      var q = qs[idx];
      host.innerHTML = '<div class="quiz-q">' + (idx + 1) + '. ' + inline(q.q) + '</div>' +
        q.options.map(function (o, i) { return '<button class="opt" data-i="' + i + '">' + inline(o) + '<span class="opt-ico"></span></button>'; }).join('') +
        '<div class="quiz-feedback" id="efb"></div>' +
        '<div class="row-between" style="margin-top:12px"><span class="count">' + (idx + 1) + ' / ' + qs.length + '</span>' +
        '<button class="btn sm" id="enext" disabled>' + (idx === qs.length - 1 ? 'See result' : 'Next') + ' ' + I('chevR') + '</button></div>';
      $all('.opt', host).forEach(function (b) {
        b.onclick = function () {
          if (b.hasAttribute('data-done')) return;
          $all('.opt', host).forEach(function (x) { x.setAttribute('data-done', '1'); });
          var i = parseInt(b.getAttribute('data-i'), 10);
          if (i === q.answer) { b.classList.add('correct'); correct++; }
          else { b.classList.add('wrong'); $all('.opt', host)[q.answer].classList.add('correct'); }
          var fb = $('#efb', host); fb.className = 'quiz-feedback show ' + (i === q.answer ? 'ok' : 'no');
          fb.innerHTML = (i === q.answer ? I('check') + ' ' : I('x') + ' ') + inline(q.explain || '');
          $('#enext', host).disabled = false;
        };
      });
      $('#enext', host).onclick = function () { idx++; show(); };
    }
    function finish() {
      var pct = Math.round(100 * correct / qs.length);
      var pass = pct >= 70;
      S.exam = { score: pct, correct: correct, total: qs.length, pass: pass, date: new Date().toISOString() };
      kvSet('state', S);
      if (pass) go('certificate');
      else {
        h(topbar('Exam result', true) +
          '<div class="card center" style="margin-top:18px"><div style="font-size:46px;color:var(--bad)">' + I('refresh') + '</div>' +
          '<h2>' + pct + '%</h2><p class="muted">' + correct + '/' + qs.length + '. You need 70% for the certificate.</p>' +
          '<button class="btn big" data-r="1">' + I('refresh') + ' Try again</button>' +
          '<button class="btn big ghost" data-h="1">Back to lessons</button></div>' + navbar('profile'));
        $all('[data-r]', app).forEach(function (b) { b.onclick = function () { renderExam(); }; });
        $all('[data-h]', app).forEach(function (b) { b.onclick = function () { goTab('levels'); }; });
      }
    }
    show();
  }
  function renderCertificate() {
    var ex = S.exam || { score: 0 };
    var name = S.name || 'Student';
    var date = (ex.date ? new Date(ex.date) : new Date()).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    h(topbar('Certificate', true) +
      '<div class="cert">' +
        '<div class="c-sub">Certificate of Achievement</div>' +
        '<h2>ELECSIM</h2>' +
        '<p class="muted" style="margin:6px 0">This certifies that</p>' +
        '<div class="c-name">' + esc(name) + '</div>' +
        '<p style="margin:10px 0 0">has completed the ElecSim electricity course<br>from first principles to AC power and electronics</p>' +
        '<div class="c-meta">Final exam score: <b>' + (ex.score || 0) + '%</b> &middot; ' + date + '</div>' +
        '<div class="c-seal">' + I('award') + '</div>' +
        '<div class="c-meta" style="margin-top:6px">Instructor: ' + esc(APP_AUTHOR) + '</div>' +
      '</div>' +
      '<button class="btn big amber" id="print">' + I('print') + ' Print / save PDF</button>' +
      '<button class="btn big ghost" data-h="1">Back</button>' + navbar('profile'));
    $('#print', app).onclick = function () {
      try { if (window.Android && window.Android.printPage) window.Android.printPage(); else window.print(); }
      catch (e) { window.print(); }
    };
    $all('[data-h]', app).forEach(function (b) { b.onclick = function () { goTab('profile'); }; });
  }

  /* ---- profile / settings ---- */
  function renderProfile() {
    var examOk = S.exam && S.exam.pass;
    h(topbar('You', true) +
      '<div class="screen-title">Your progress</div>' +
      '<div class="card">' +
        '<div class="field"><label>Your name (for certificate)</label><input id="pname" value="' + esc(S.name) + '" placeholder="Your name" maxlength="40"></div>' +
        '<div class="row-between"><span class="count">Lessons completed</span><b>' + doneCount() + ' / ' + (COURSE ? COURSE.topics.length : 0) + '</b></div>' +
        '<div class="progressbar" style="margin:8px 0"><i style="width:' + (100 * doneCount() / (COURSE ? COURSE.topics.length : 1)) + '%"></i></div>' +
        '<div class="row-between"><span class="count">Day streak</span><b>' + I('flame') + ' ' + streak() + '</b></div>' +
        '<div class="row-between"><span class="count">Exam</span><b>' + (examOk ? (S.exam.score + '% ' + I('medal')) : 'Not taken') + '</b></div>' +
      '</div>' +
      (examOk ? '<button class="btn big amber" data-cert="1">' + I('certificate') + ' View certificate</button>'
              : '<button class="btn big" data-exam="1">' + I('target') + ' Take final exam</button>') +
      '<button class="btn big ghost" data-set="1">' + I('settings') + ' Settings</button>' +
      navbar('profile'));
    var nm = $('#pname', app); if (nm) nm.oninput = function () { S.name = nm.value; kvSet('state', S); };
    $all('[data-cert]', app).forEach(function (b) { b.onclick = function () { go('certificate'); }; });
    $all('[data-exam]', app).forEach(function (b) { b.onclick = function () { go('exam'); }; });
    $all('[data-set]', app).forEach(function (b) { b.onclick = function () { go('settings'); }; });
  }
  function renderSettings() {
    h(topbar('Settings', true) +
      '<div class="screen-title">Settings</div>' +
      '<div class="card">' +
        '<div class="row-between"><span>Theme</span><button class="btn sm ghost" id="th">' + I(S.theme === 'day' ? 'moon' : 'sun') + ' ' + (S.theme === 'day' ? 'Night' : 'Day') + '</button></div>' +
        '<div class="divider"></div>' +
        '<div class="row-between"><span>Reset progress</span><button class="btn sm" style="border-color:var(--bad);color:var(--bad)" id="rst">' + I('trash') + ' Reset</button></div>' +
        '<p class="note" style="margin-top:8px">Resets lesson completions, quiz scores and your saved sandbox. Cannot be undone.</p>' +
      '</div>' +
      '<button class="btn big ghost" data-h="1">Back</button>' + navbar('profile'));
    $('#th', app).onclick = function () { toggleTheme(); };
    $('#rst', app).onclick = function () { S = defaultState(); S.theme = document.documentElement.dataset.theme; kvSet('state', S); toast('Progress reset', 'check'); goTab('home'); };
    $all('[data-h]', app).forEach(function (b) { b.onclick = function () { goTab('profile'); }; });
  }

  /* ============================== BOOT ================================== */
  function boot() {
    Promise.all([loadCourse(), loadGuide(), kvGet('state')]).then(function (res) {
      if (res[2]) S = Object.assign(defaultState(), res[2]);
      if (!S.theme) S.theme = 'day';
      document.documentElement.dataset.theme = S.theme;
      render();
      recordDay();
    }).catch(function (e) {
      console.error(e);
      h('<div class="card center" style="margin-top:30px"><h2>Could not load course</h2><p class="muted">' + esc(String(e)) + '</p></div>');
    });
  }
  window.addEventListener('error', function (e) {
    try {
      $all('.errbox').forEach(function (x) { x.remove(); });
      var d = document.createElement('div'); d.className = 'errbox';
      d.innerHTML = '<b>Error</b> <span class="err-msg"></span><button class="err-x">&times;</button>';
      d.querySelector('.err-msg').textContent = (e.message || e.type) + ' @ ' + (e.filename || '').split('/').pop() + ':' + e.lineno;
      d.querySelector('.err-x').onclick = function () { d.remove(); };
      document.body.appendChild(d);
      setTimeout(function () { d.remove(); }, 12000);
    } catch (ignore) {}
  });
  boot();
})();
