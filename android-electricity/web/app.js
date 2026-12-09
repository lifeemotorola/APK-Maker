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

  var APP_VERSION = '3.0';
  var APP_AUTHOR = 'Emmanuel Suah';
  var Engine = window.ElecEngine;
  var Tools = window.ElecTools;
  var Workshop = window.ElecWorkshop;
  var WClass = window.ElecWiringClass;
  var Practice = window.ElecPractice;
  var Appl = window.ElecAppliances;

  /* ------------------------ audio, haptics & share ----------------------- */
  var audioCtx = null;
  function haptic(ms) {
    try {
      if (window.Android && typeof window.Android.haptic === 'function') window.Android.haptic(ms || 15);
      else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(ms || 15);
    } catch (e) {}
  }
  function sfx(kind) {
    if (kind === 'trip') haptic(45);
    else if (kind === 'win') haptic(35);
    else haptic(12);
    if (S && S.sound === false) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();
      var now = audioCtx.currentTime;
      if (kind === 'win') {
        [523.25, 659.25, 783.99].forEach(function (hz, idx) {
          var o = audioCtx.createOscillator(), g = audioCtx.createGain();
          o.type = 'triangle';
          o.frequency.setValueAtTime(hz, now + idx * 0.07);
          g.gain.setValueAtTime(0.08, now + idx * 0.07);
          g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.22);
          o.connect(g); g.connect(audioCtx.destination);
          o.start(now + idx * 0.07); o.stop(now + idx * 0.07 + 0.23);
        });
        return;
      }
      var osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
      osc.connect(gain); gain.connect(audioCtx.destination);
      if (kind === 'trip') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
        osc.start(now); osc.stop(now + 0.105);
      } else if (kind === 'probe') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1650, now);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
        osc.start(now); osc.stop(now + 0.045);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.exponentialRampToValueAtTime(310, now + 0.028);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
        osc.start(now); osc.stop(now + 0.032);
      }
    } catch (e) {}
  }
  function copyText(label, text) {
    try {
      if (window.Android && typeof window.Android.copyText === 'function') {
        window.Android.copyText(label, text);
        toast('Copied to clipboard', 'copy');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('Copied to clipboard', 'copy'); });
        return;
      }
    } catch (e) {}
    toast('Copied: ' + String(text).slice(0, 32), 'copy');
  }
  function shareText(title, text) {
    try {
      if (window.Android && typeof window.Android.shareText === 'function') {
        window.Android.shareText(title, text);
        return;
      }
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        navigator.share({ title: title, text: text }).catch(function () {});
        return;
      }
    } catch (e) {}
    copyText(title, text);
  }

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
  function defaultState() {
    return {
      quiz: {}, done: {}, exam: null, name: '', theme: 'day', simView: 'real',
      sound: true, stars: {}, labs: {}, savedCircuits: [], activeTool: 'resistor',
      days: {}, sandbox: null, workshop: {}, wstars: {}, wclass: {}, pwork: {}, pstars: {}, astudied: {}, astars: {}, bench: null, rate: 0.15, home: null, solar: null, estars: {}, gym: null, house: null
    };
  }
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
        '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">' +
          '<span class="mode-sub muted"></span>' +
          '<button type="button" class="probe-btn no-print" id="sim-probe-btn">' + I('probe') + 'Probe</button>' +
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
      '<div class="probe-host no-print"></div>' +
      '<div class="live-stage-host no-print"></div>' +
      (opts.editable ? '<div class="sim-tools"></div>' : '') +
      '<div class="scope-host no-print"></div>';

    var probeBtn = $('#sim-probe-btn', root);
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
    var probeHost = $('.probe-host', root);
    var liveHost = $('.live-stage-host', root);
    var scopeHost = $('.scope-host', root);

    var parts = cloneParts(initialParts || []);
    var tool = opts.editable ? 'select' : null;
    var selected = null;
    var result = null;
    var freq = opts.initialFreq || 50;
    var W = 0, H = 0, minX = 0, minY = 0, maxX = 1, maxY = 1;
    var raf = null, phase = 0, lastTs = 0;
    var partPhase = {};
    var litLevel = {};
    var probeMode = false, probeRed = null, probeBlk = null, nextLead = 'red';
    var prevTripSig = '';
    var api = null;

    if (probeBtn) {
      probeBtn.onclick = function () {
        probeMode = !probeMode;
        probeBtn.classList.toggle('on', probeMode);
        if (probeMode) { closeInspector(); ensureDefaultProbes(); sfx('probe'); }
        drawSchematic();
      };
    }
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
      var curTrip = (result && result.tripped) ? Object.keys(result.tripped).sort().join(',') : '';
      if (curTrip && curTrip !== prevTripSig && api) sfx('trip');
      prevTripSig = curTrip;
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
    function nodePhasorAt(pt) {
      if (!result || !result.nodes || !result.voltages || !pt) return { re: 0, im: 0 };
      for (var i = 0; i < result.nodes.length; i++) {
        var nd = result.nodes[i];
        if (nd.x === pt.x && nd.y === pt.y) return result.voltages[i] || { re: 0, im: 0 };
      }
      return { re: 0, im: 0 };
    }
    function ensureDefaultProbes() {
      if (!result || !result.nodes || !result.nodes.length) return;
      if (!probeBlk) {
        var gPart = parts.find(function (p) { return p.type === 'ground'; });
        probeBlk = gPart ? termPts(gPart)[0] : { x: result.nodes[0].x, y: result.nodes[0].y };
      }
      if (!probeRed) {
        var best = result.nodes[0], bestMag = -1;
        result.nodes.forEach(function (nd, idx) {
          var v = (result.voltages && result.voltages[idx]) || { re: 0, im: 0 };
          var m = Math.hypot(v.re, v.im);
          if (m > bestMag) { bestMag = m; best = nd; }
        });
        probeRed = { x: best.x, y: best.y };
      }
    }
    function probeOverlaySVG() {
      if (!probeMode || !result || !result.nodes) return '';
      ensureDefaultProbes();
      var out = '';
      result.nodes.forEach(function (nd, idx) {
        var v = (result.voltages && result.voltages[idx]) || { re: 0, im: 0 };
        var mag = isAC() ? Math.hypot(v.re, v.im) : v.re;
        var txt = (isAC() ? '' : (mag >= 0 ? '+' : '')) + mag.toFixed(Math.abs(mag) >= 10 ? 1 : 2) + 'V';
        var px = sx(nd.x), py = sy(nd.y) - 13;
        var w = Math.max(34, txt.length * 6.2 + 8);
        out += '<g pointer-events="none">' +
          '<rect x="' + (px - w / 2).toFixed(1) + '" y="' + (py - 9).toFixed(1) + '" width="' + w.toFixed(1) + '" height="14" rx="4" fill="#071a2f" stroke="#366296" stroke-width="1"/>' +
          '<text x="' + px.toFixed(1) + '" y="' + (py + 1).toFixed(1) + '" text-anchor="middle" font-size="9.2" font-weight="800" fill="#8fe3ff">' + esc(txt) + '</text></g>';
      });
      if (probeBlk) {
        out += '<g pointer-events="none"><circle cx="' + sx(probeBlk.x).toFixed(1) + '" cy="' + sy(probeBlk.y).toFixed(1) + '" r="8" fill="none" stroke="#cbd7f2" stroke-width="2.4"/>' +
          '<text x="' + (sx(probeBlk.x) + 11).toFixed(1) + '" y="' + (sy(probeBlk.y) + 4).toFixed(1) + '" font-size="9.5" font-weight="800" fill="#cbd7f2">COM</text></g>';
      }
      if (probeRed) {
        out += '<g pointer-events="none"><circle cx="' + sx(probeRed.x).toFixed(1) + '" cy="' + sy(probeRed.y).toFixed(1) + '" r="8" fill="none" stroke="#ff6b6b" stroke-width="2.6"/>' +
          '<text x="' + (sx(probeRed.x) + 11).toFixed(1) + '" y="' + (sy(probeRed.y) - 5).toFixed(1) + '" font-size="9.5" font-weight="800" fill="#ff8585">V+</text></g>';
      }
      return out;
    }
    function renderProbeBar() {
      if (!probeHost) return;
      if (!probeMode) { probeHost.innerHTML = ''; return; }
      ensureDefaultProbes();
      var vr = nodePhasorAt(probeRed), vb = nodePhasorAt(probeBlk);
      var dre = vr.re - vb.re, dim = vr.im - vb.im;
      var dText, rText, bText;
      if (isAC()) {
        var mag = Math.hypot(dre, dim);
        var ang = mag > 1e-6 ? (Math.atan2(dim, dre) * 180 / Math.PI) : 0;
        dText = Engine.formatSI(mag, 'V') + ' AC (' + (ang >= 0 ? '+' : '') + ang.toFixed(0) + ' deg)';
        rText = Engine.formatSI(Math.hypot(vr.re, vr.im), 'V');
        bText = Engine.formatSI(Math.hypot(vb.re, vb.im), 'V');
      } else {
        dText = (dre >= 0 ? '+' : '-') + Engine.formatSI(Math.abs(dre), 'V') + ' DC';
        rText = (vr.re >= 0 ? '+' : '-') + Engine.formatSI(Math.abs(vr.re), 'V');
        bText = (vb.re >= 0 ? '+' : '-') + Engine.formatSI(Math.abs(vb.re), 'V');
      }
      probeHost.innerHTML = '<div class="probe-bar">' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<span class="probe-lcd" id="probe-lcd">' + esc(dText) + '</span>' +
          '<div class="probe-leads">' +
            '<span class="lead-pill red">V+ (' + probeRed.x + ',' + probeRed.y + '): ' + esc(rText) + '</span>' +
            '<span class="lead-pill blk">COM (' + probeBlk.x + ',' + probeBlk.y + '): ' + esc(bText) + '</span>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:6px">' +
          '<span class="muted" style="font-size:11px">Tap nodes (' + (nextLead === 'red' ? 'next: V+' : 'next: COM') + ')</span>' +
          '<button type="button" class="btn sm ghost" id="probe-swap" style="padding:4px 9px;font-size:11px">' + I('refresh') + ' Swap</button>' +
        '</div></div>';
      var swp = $('#probe-swap', probeHost);
      if (swp) swp.onclick = function () {
        var tmp = probeRed; probeRed = probeBlk; probeBlk = tmp;
        sfx('probe'); drawSchematic();
      };
    }

    function renderLiveStage() {
      if (!liveHost) return;
      var loads = parts.filter(function (p) { return p.type === 'lamp' || p.type === 'led'; });
      if (!loads.length) { liveHost.innerHTML = ''; return; }
      var switchers = parts.filter(function (p) { return p.type === 'switch' || p.type === 'breaker'; });
      var lampTotal = loads.filter(function (p) { return p.type === 'lamp'; }).length;
      var swTotal = switchers.filter(function (p) { return p.type === 'switch'; }).length;
      var lampIdx = 0;
      var html = '<div class="live-stage">';
      loads.forEach(function (p, idx) {
        var br = steadyBrightness(p);
        litLevel[p.id] = br;
        var isLamp = (p.type === 'lamp');
        if (isLamp) lampIdx++;
        var pw = powerOf(p), curI = magCurrent(p), vd = partVoltageDrop(p);
        var isOn = br > 0.01;
        var badgeCls = isOn ? (isLamp ? 'live-badge on' : 'live-badge led-on') : 'live-badge';
        var lampName = isLamp ? (lampTotal > 1 ? ('Bulb ' + lampIdx) : 'Bulb') : 'LED';
        var badgeTxt = lampName + (isOn ? ' ON' : ' OFF');
        var metricTxt = isLamp ? (pw.toFixed(2) + ' W') : Engine.formatSI(curI, 'A');
        var glowShadow = isOn
          ? (isLamp ? ('0 0 ' + Math.round(10 + 24 * br) + 'px rgba(255,209,102,' + (0.35 + 0.45 * br).toFixed(2) + ')')
                    : ('0 0 ' + Math.round(10 + 20 * br) + 'px rgba(255,82,82,' + (0.35 + 0.45 * br).toFixed(2) + ')'))
          : 'none';
        var borderCol = isOn ? (isLamp ? '#ffd166' : '#ff6b6b') : '#2c437c';
        var quickHTML = '';
        if (idx === 0 && switchers.length) {
          var sNum = 0;
          quickHTML = '<div class="live-quick">' + switchers.map(function (sw) {
            if (sw.type === 'switch') sNum++;
            var tripped = !!(result && result.tripped && result.tripped[sw.id]);
            var closed = sw.state !== 'open' && !tripped;
            var cls = tripped ? 'tripped' : (closed ? 'on' : '');
            var prefix = (sw.type === 'breaker') ? 'MCB: ' : (swTotal > 1 ? ('Switch ' + sNum + ': ') : 'Switch: ');
            var txt = prefix + (tripped ? 'TRIPPED' : (closed ? 'ON (tap OFF)' : 'OFF (tap ON)'));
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
          sfx('click');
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
      inner += probeOverlaySVG();
      svg.innerHTML = inner;
      renderProbeBar();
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
      if (probeMode) {
        var nx = Math.round(pt.fx), ny = Math.round(pt.fy);
        if (nextLead === 'red') { probeRed = { x: nx, y: ny }; nextLead = 'blk'; }
        else { probeBlk = { x: nx, y: ny }; nextLead = 'red'; }
        sfx('probe');
        drawSchematic();
        return;
      }
      if (!opts.editable) return;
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
    stage.addEventListener('pointerdown', onStageTap);
    function placeGround(gx, gy) {
      var np = { id: 'u' + (Date.now() % 100000) + Math.floor(Math.random() * 1000), type: 'ground', ax: gx, ay: gy, bx: gx, by: gy };
      parts.push(np);
      sfx('click');
      selected = np; render(); openInspector(np);
      notifyChange();
      toast('Placed Ground');
    }
    function placePart(type, cx, cy, rot) {
      var np = { id: 'u' + (Date.now() % 100000) + Math.floor(Math.random() * 1000), type: type, x: cx, y: cy, rot: rot || 0 };
      if (DEFAULT_VALUE[type] != null && type !== 'switch') np.value = DEFAULT_VALUE[type];
      if (type === 'switch' || type === 'breaker') np.state = 'closed';
      parts.push(np);
      sfx('click');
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
          sfx('click');
          flipPart(p); solve(); drawSchematic(); notifySolve();
        };
      });
      $all('.toggle[data-id]', box).forEach(function (tg) {
        var id = tg.getAttribute('data-id');
        $all('button', tg).forEach(function (b) { b.onclick = function () {
          var p = parts.find(function (q) { return q.id === id; }); if (!p) return;
          p.state = b.getAttribute('data-s');
          sfx('click');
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

    function calcPowerFactor() {
      if (!isAC()) return 1;
      var ref = acRefCurrent();
      if (!ref || Math.hypot(ref.re, ref.im) < 1e-9) return 0;
      return Math.abs(Math.cos(Math.atan2(ref.im, ref.re)));
    }

    api = {
      el: root,
      getParts: function () { return cloneParts(parts); },
      setParts: function (pp) { parts = cloneParts(pp); selected = null; closeInspector(); render(); },
      getFreq: function () { return freq; },
      setFreq: function (nf) { freq = nf; render(); },
      powerOf: powerOf,
      magCurrent: magCurrent,
      powerFactor: calcPowerFactor,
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
    var left = leftAction ? '<button class="icon-btn" id="tb-back" title="Back">' + I('chevL') + '</button>' : '<span class="brand"><span class="brand-ico">' + I('bolt') + '</span>ElecSim</span>';
    var sndOn = S.sound !== false;
    return '<div class="topbar">' + left +
      (title ? '<div style="font-weight:800;font-size:16px">' + esc(title) + '</div>' : '<div></div>') +
      '<div class="topbar-right">' +
        '<button class="icon-btn" id="tb-sound" title="Sound effects">' + I(sndOn ? 'volume' : 'mute') + '</button>' +
        '<button class="icon-btn" id="tb-theme" title="Toggle theme">' + I(S.theme === 'day' ? 'moon' : 'sun') + '</button>' +
      '</div></div>';
  }
  function bindTop() {
    var b = $('#tb-back', app); if (b) b.onclick = function () { if (!window.__back() && screen.name !== 'home') goTab('home'); };
    var sn = $('#tb-sound', app); if (sn) sn.onclick = function () { toggleSound(); };
    var th = $('#tb-theme', app); if (th) th.onclick = function () { toggleTheme(); };
  }
  function navbar(active) {
    var items = [
      ['home', 'home', 'Home'],
      ['levels', 'layers', 'Learn'],
      ['workshop', 'cable', 'Wire'],
      ['sandbox', 'grid', 'Sandbox'],
      ['tools', 'wrench', 'Tools'],
      ['profile', 'award', 'You']
    ];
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
  function toggleSound() {
    S.sound = (S.sound === false);
    kvSet('state', S);
    if (S.sound) sfx('click');
    toast(S.sound ? 'Sound effects ON' : 'Sound effects muted', S.sound ? 'volume' : 'mute');
    render();
  }
  function solvedLabCount() {
    var labs = (Tools && Tools.FAULT_LABS) || [];
    return labs.filter(function (l) { return S.labs && S.labs[l.id]; }).length;
  }
  function workshopJobs() { return (Workshop && Workshop.MISSIONS) ? Workshop.MISSIONS.filter(function (m) { return !m.free; }) : []; }
  function workshopTotal() { return workshopJobs().length; }
  function workshopDoneCount() { return workshopJobs().filter(function (m) { return S.wstars && S.wstars[m.id] > 0; }).length; }
  function practiceList() { return (Practice && Practice.PRACTICES) || []; }
  function practiceTotal() { return practiceList().length; }
  function practiceDoneCount() { return practiceList().filter(function (p) { return S.pstars && S.pstars[p.id] > 0; }).length; }
  function practiceStarTotal() { return practiceList().reduce(function (a, p) { return a + ((S.pstars && S.pstars[p.id]) || 0); }, 0); }
  function workshopStarTotal() { return workshopJobs().reduce(function (a, m) { return a + ((S.wstars && S.wstars[m.id]) || 0); }, 0); }
  function wclassTotal() { return (WClass && WClass.LESSONS) ? WClass.LESSONS.length : 0; }
  function wclassDoneCount() { return ((WClass && WClass.LESSONS) || []).filter(function (l) { return S.wclass && S.wclass[l.id]; }).length; }
  function starCount() {
    return Object.keys(S.stars || {}).filter(function (k) { return S.stars[k]; }).length;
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
      case 'tools': renderToolsHub(); break;
      case 'labs': renderLabs(); break;
      case 'lab': renderLab(screen.id); break;
      case 'workshop': renderWorkshop(); break;
      case 'wclass': renderWClass(); break;
      case 'wlesson': renderWLesson(screen.id); break;
      case 'wjob': renderWorkshopJob(screen.id); break;
      case 'house': renderHouse(); break;
      case 'practice': renderPracticeLab(); break;
      case 'appl': renderApplGuide(); break;
      case 'appd': renderApplDetail(screen.id); break;
      case 'bench': renderBench(screen.appl); break;
      case 'apractice': renderApplPractice(); break;
      case 'ajob': renderApplJob(screen.id); break;
      case 'energy': renderEnergyHub(); break;
      case 'homeplan': renderHomePlan(); break;
      case 'solar': renderSolar(); break;
      case 'echal': renderEnergyChallenges(); break;
      case 'ejob': renderEnergyJob(screen.id); break;
      case 'gym': renderGym(); break;
      case 'gymtopic': renderGymTopic(screen.id); break;
      case 'gymrun': renderGymRun(screen); break;
      case 'gymformulas': renderGymFormulas(); break;
      case 'gymbadges': renderGymBadges(); break;
      case 'pjob': renderPracticeJob(screen.id); break;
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

  function goSandboxPreset(preset, customParts) {
    screen = { name: 'sandbox', preset: preset, customParts: customParts || null };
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
    var totalLabs = (Tools && Tools.FAULT_LABS) ? Tools.FAULT_LABS.length : 6;
    h(topbar('', false) +
      '<div class="hero">' +
        '<h1>Electricity, <span class="grad">live.</span></h1>' +
        '<p>Wire a real house circuit with your own hands: breaker panel, junction box, wire nuts, switches, lamps and outlets. Build circuits with real-world hardware and schematic views. Diagnose live faults, size wires and resistors, and master DC/AC power — 100% offline.</p>' +
        '<div class="stat-strip">' +
          '<span class="chip">' + I('layers') + doneCount() + ' / ' + (COURSE ? COURSE.topics.length : '?') + ' lessons</span>' +
          '<span class="chip">' + I('cable') + workshopDoneCount() + ' / ' + workshopTotal() + ' wiring jobs</span>' +
          '<span class="chip">' + I('target') + practiceDoneCount() + ' / ' + practiceTotal() + ' practices</span>' +
          '<span class="chip">' + I('plug') + applStudied() + ' / ' + applTotal() + ' appliances</span>' +
          '<span class="chip">' + I('wrench') + solvedLabCount() + ' / ' + totalLabs + ' fault labs</span>' +
          '<span class="chip">' + I('flame') + streak() + ' day streak</span>' +
          '<span class="chip">' + I('award') + 'Level ' + gymRank().level + ' ' + esc(gymRank().title) + '</span>' +
        '</div>' +
        '<button class="btn big amber" data-go="workshop" id="home-workshop">' + I('cable') + ' Hands-on wiring workshop</button>' +
        (window.ElecHouse ? '<button class="btn big hs-home-btn" id="home-house">' + I('home') + ' 3D house: electrify every room (' + houseDoneCount() + ' / ' + houseTotal() + ' circuits)</button>' : '') +
        '<button class="btn big ghost" id="home-gym">' + I('zap') + ' Exercise gym: ' + Gym.bookTotal() + ' exercises, daily workout, speed drill</button>' +
        '<button class="btn big ghost" id="home-wclass">' + I('book') + ' Wiring class: step-by-step lessons</button>' +
        '<button class="btn big ghost" id="home-practice">' + I('target') + ' Practice lab: ' + practiceTotal() + ' hands-on jobs</button>' +
        '<button class="btn big ghost" id="home-appl">' + I('plug') + ' Appliances: ' + applTotal() + ' guide, load bench, ' + aprList().length + ' challenges</button>' +
        '<button class="btn big ghost" id="home-energy">' + I('sun') + ' Energy and solar: home planner, solar designer, ' + enChal().length + ' challenges</button>' +
        '<button class="btn big ghost" data-go="levels">' + I('rocket') + ' Start learning</button>' +
        '<div class="two-col" style="margin-top:8px">' +
          '<button class="btn ghost" style="width:100%" data-go="sandbox">' + I('grid') + ' Open sandbox</button>' +
          '<button class="btn ghost" style="width:100%" id="home-labs">' + I('alert') + ' Fault lab (' + solvedLabCount() + '/' + totalLabs + ')</button>' +
        '</div>' +
        '<button class="btn big ghost" data-go="tools">' + I('calc') + ' Electrician toolkit (5 calculators)</button>' +
        '<button class="btn big ghost" data-go="guide" id="home-guide">' + I('book') + ' Field reference guide</button>' +
      '</div>' +
      '<div class="group-label">Real-world hardware bench (tap to simulate)</div>' +
      hwCardsHTML() +
      '<div class="group-label">Why ElecSim</div>' +
      '<div class="card-list">' +
        card('bolt', 'Real-time simulation + Two-probe meter', 'Every circuit is solved with Modified Nodal Analysis. Probe any two nodes with live V+ / COM multimeter leads.') +
        card('wrench', 'Hands-on fault troubleshooting + Toolkit', 'Diagnose 6 broken real-world circuits, decode 4/5-band resistors, size AWG cables for voltage drop, and calculate kWh backup.') +
        card('layers', 'Beginner to pro', '34 lessons take you from charge and Ohm’s law to residential breakers, AC phasors, transformers, motors and transistors.') +
        card('shield', 'Private & offline', 'No account, no network. Your progress and custom saved circuits stay on your device.') +
      '</div>' +
      '<div class="credit">by ' + esc(APP_AUTHOR) + ' &middot; v' + APP_VERSION + '</div>' +
      navbar('home'));
    $all('[data-go]', app).forEach(function (b) { b.onclick = function () { goTab(b.getAttribute('data-go')); }; });
    var hl = $('#home-labs', app); if (hl) hl.onclick = function () { go('labs'); };
    var hwc = $('#home-wclass', app); if (hwc) hwc.onclick = function () { go('wclass'); };
    var hpr = $('#home-practice', app); if (hpr) hpr.onclick = function () { go('practice'); };
    var hap = $('#home-appl', app); if (hap) hap.onclick = function () { go('appl'); };
    var hen = $('#home-energy', app); if (hen) hen.onclick = function () { go('energy'); };
    var hgy = $('#home-gym', app); if (hgy) hgy.onclick = function () { go('gym'); };
    var hhs = $('#home-house', app); if (hhs) hhs.onclick = function () { go('house'); };
    bindHardwareCards();
  }
  function card(icon, title, body) {
    return '<div class="card"><div class="row-between"><div style="font-weight:700;font-size:16px">' + esc(title) + '</div><span style="color:var(--accent);width:26px;height:26px;display:grid;place-items:center">' + I(icon) + '</span></div><p class="muted" style="margin:6px 0 0">' + esc(body) + '</p></div>';
  }

  function renderLevels() {
    var totalLabs = (Tools && Tools.FAULT_LABS) ? Tools.FAULT_LABS.length : 6;
    h(topbar('Learn', true) +
      '<div class="screen-title">Choose your level</div><div class="screen-sub">Work through in order, search any topic, or practice live troubleshooting.</div>' +
      '<div class="search-row"><span class="s-ico">' + I('search') + '</span><input id="learn-search" placeholder="Search 34 lessons, formulas, Ohm, AC, LED..."></div>' +
      '<div class="stat-strip" style="justify-content:flex-start;margin:0 0 12px">' +
        '<button type="button" class="btn sm ghost" id="learn-star-filter">' + I('star') + ' Bookmarked (' + starCount() + ')</button>' +
        '<button type="button" class="btn sm ghost" id="learn-open-labs">' + I('alert') + ' Fault-finding lab (' + solvedLabCount() + '/' + totalLabs + ')</button>' +
        '<button type="button" class="btn sm ghost" id="learn-open-guide">' + I('book') + ' Field guide</button>' +
        '<button type="button" class="btn sm ghost" id="learn-open-workshop">' + I('cable') + ' Wiring workshop</button>' +
        '<button type="button" class="btn sm ghost" id="learn-open-wclass">' + I('book') + ' Wiring class (' + wclassDoneCount() + '/' + wclassTotal() + ')</button>' +
      '</div>' +
      '<div class="card level-card" id="learn-open-appl" style="margin-bottom:12px">' +
        '<div class="lc-ico">' + I('plug') + '</div>' +
        '<div style="flex:1"><h3>Appliance guide</h3><p>' + applTotal() + ' household appliances: ratings, the circuit each needs, energy cost and safety, with a quiz for each (' + applStudied() + ' studied).</p>' +
        '<div class="progressbar" style="margin-top:8px"><i style="width:' + (100 * applStudied() / Math.max(1, applTotal())) + '%"></i></div></div>' +
        I('chevR') +
      '</div>' +
      '<div class="card level-card" id="learn-open-gym" style="margin-bottom:12px">' +
        '<div class="lc-ico">' + I('zap') + '</div>' +
        '<div style="flex:1"><h3>Exercise gym</h3><p>Practise what you learn: ' + Gym.TOPICS.length + ' skills, ' + Gym.bookTotal() + ' book exercises, a daily workout and a speed drill (' + gymS().correct + ' solved).</p>' +
        '<div class="progressbar" style="margin-top:8px"><i style="width:' + (100 * gymBookDone() / Gym.bookTotal()) + '%"></i></div></div>' +
        I('chevR') +
      '</div>' +
      '<div id="learn-results"></div>' +
      '<div class="card-list" id="levels-list">' +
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
    var labBtn = $('#learn-open-labs', app); if (labBtn) labBtn.onclick = function () { go('labs'); };
    var gdBtn = $('#learn-open-guide', app); if (gdBtn) gdBtn.onclick = function () { go('guide'); };
    var wkBtn = $('#learn-open-workshop', app); if (wkBtn) wkBtn.onclick = function () { goTab('workshop'); };
    var wcBtn = $('#learn-open-wclass', app); if (wcBtn) wcBtn.onclick = function () { go('wclass'); };
    var apBtn = $('#learn-open-appl', app); if (apBtn) apBtn.onclick = function () { go('appl'); };
    var gyBtn = $('#learn-open-gym', app); if (gyBtn) gyBtn.onclick = function () { go('gym'); };
    var starOnly = false;
    var sInput = $('#learn-search', app), sRes = $('#learn-results', app), lvList = $('#levels-list', app), stBtn = $('#learn-star-filter', app);
    function updateFilter() {
      var q = (sInput.value || '').trim().toLowerCase();
      if (!q && !starOnly) {
        sRes.innerHTML = '';
        lvList.style.display = '';
        return;
      }
      lvList.style.display = 'none';
      var matches = COURSE.topics.filter(function (t) {
        if (starOnly && !(S.stars && S.stars[t.id])) return false;
        if (!q) return true;
        var hay = (t.title + ' ' + (t.theory || []).map(function (b) { return (b.text || '') + ' ' + (b.term || ''); }).join(' ')).toLowerCase();
        return hay.indexOf(q) >= 0;
      });
      if (!matches.length) {
        sRes.innerHTML = '<div class="card center"><p class="muted" style="margin:0">No matching lessons found.</p></div>';
        return;
      }
      sRes.innerHTML = '<div class="card-list">' + matches.map(function (t) {
        var unlocked = lessonUnlocked(t), done = lessonDone(t), starred = !!(S.stars && S.stars[t.id]);
        return '<div class="card lesson-row ' + (done ? 'done' : '') + (unlocked ? '' : ' locked') + '" data-topic="' + t.id + '">' +
          '<div class="num">' + (done ? I('check') : (unlocked ? t.gi : I('lock'))) + '</div>' +
          '<div style="flex:1"><h4>' + esc(t.title) + '</h4>' +
          '<div class="lr-sub"><span class="tag">' + esc(levelOf(t).name) + '</span>' +
          (t.circuit ? '<span class="tag">' + I('bolt') + ' Live sim</span>' : '') +
          (starred ? '<span class="tag" style="color:var(--accent)">Bookmarked</span>' : '') + '</div></div>' +
          (unlocked ? '<span style="color:var(--muted)">' + I('chevR') + '</span>' : '') + '</div>';
      }).join('') + '</div>';
      $all('[data-topic]', sRes).forEach(function (b) {
        b.onclick = function () {
          var tp = topicById(b.getAttribute('data-topic'));
          if (!lessonUnlocked(tp)) { toast('Finish the previous lesson first', 'lock'); return; }
          go('lesson', { id: tp.id });
        };
      });
    }
    if (sInput) sInput.oninput = updateFilter;
    if (stBtn) stBtn.onclick = function () {
      starOnly = !starOnly;
      stBtn.classList.toggle('amber', starOnly);
      stBtn.classList.toggle('ghost', !starOnly);
      updateFilter();
    };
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
          var starred = !!(S.stars && S.stars[t.id]);
          return '<div class="card lesson-row ' + (done ? 'done' : '') + (unlocked ? '' : 'locked') + '" data-topic="' + t.id + '">' +
            '<div class="num">' + (done ? I('check') : (unlocked ? t.n : I('lock'))) + '</div>' +
            '<div style="flex:1"><h4>' + esc(t.title) + '</h4>' +
            '<div class="lr-sub"><span class="tag">' + (unlocked ? 'Ready' : 'Locked') + '</span>' +
            (t.circuit ? '<span class="tag">' + I('bolt') + ' Live sim</span>' : '') +
            (starred ? '<span class="tag" style="color:var(--accent)">Saved</span>' : '') +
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
    var starred = !!(S.stars && S.stars[t.id]);
    h(topbar(t.title, true) +
      '<div class="row-between" style="margin:8px 0 6px">' +
        '<div class="group-label" style="margin:0">' + esc(lv.name) + ' &middot; Lesson ' + t.n + '</div>' +
        '<button type="button" class="star-btn' + (starred ? ' on' : '') + '" id="lesson-star" title="Bookmark lesson">' + I(starred ? 'starFill' : 'star') + '</button>' +
      '</div>' +
      '<div class="card"><div id="theory"></div></div>' +
      (t.circuit ? '<div class="group-label">Live simulation</div>' + lessonHardwareHTML(t.circuit.parts) + '<div id="sim-host"></div><div id="controls-host"></div><div id="readouts-host"></div>' : '') +
      '<div class="group-label">Check your understanding</div>' +
      '<button class="btn big" data-quiz="' + t.id + '">' + I('target') + ' Take the quiz</button>' +
      navbar('levels'));
    var sb = $('#lesson-star', app);
    if (sb) sb.onclick = function () {
      if (!S.stars) S.stars = {};
      S.stars[t.id] = !S.stars[t.id];
      kvSet('state', S);
      sfx('click');
      toast(S.stars[t.id] ? 'Bookmarked lesson' : 'Removed bookmark', 'star');
      renderLesson(id);
    };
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
    duallamp: function () {
      return [
        { id: 'ac', type: 'acsrc', ax: 1, ay: 0, bx: 0, by: 0, value: 120 },
        { id: 'mcb', type: 'breaker', ax: 1, ay: 0, bx: 2, by: 0, value: 20, state: 'closed' },
        { id: 'sw1', type: 'switch', ax: 2, ay: 0, bx: 3, by: 0, state: 'closed' },
        { id: 'lmp1', type: 'lamp', ax: 3, ay: 0, bx: 4, by: 0, value: 100 },
        { id: 'wf', type: 'wire', ax: 2, ay: 0, bx: 2, by: 1 },
        { id: 'sw2', type: 'switch', ax: 2, ay: 1, bx: 3, by: 1, state: 'closed' },
        { id: 'lmp2', type: 'lamp', ax: 3, ay: 1, bx: 4, by: 1, value: 150 },
        { id: 'wn1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
        { id: 'wn2', type: 'wire', ax: 4, ay: 1, bx: 4, by: 2 },
        { id: 'wb1', type: 'wire', ax: 4, ay: 2, bx: 2, by: 2 },
        { id: 'wb2', type: 'wire', ax: 2, ay: 2, bx: 0, by: 2 },
        { id: 'wl1', type: 'wire', ax: 0, ay: 2, bx: 0, by: 1 },
        { id: 'wl2', type: 'wire', ax: 0, ay: 1, bx: 0, by: 0 },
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
    bridge: function () {
      return [
        { id: 'b', type: 'battery', ax: 1, ay: 0, bx: 0, by: 0, value: 9 },
        { id: 'd1', type: 'diode', ax: 1, ay: 0, bx: 2, by: 0 },
        { id: 'r', type: 'resistor', ax: 2, ay: 0, bx: 3, by: 0, value: 330 },
        { id: 'led1', type: 'led', ax: 3, ay: 0, bx: 4, by: 0 },
        { id: 'cap', type: 'capacitor', ax: 2, ay: 0, bx: 2, by: 1, value: 1e-4 },
        { id: 'w1', type: 'wire', ax: 4, ay: 0, bx: 4, by: 1 },
        { id: 'w2a', type: 'wire', ax: 4, ay: 1, bx: 2, by: 1 },
        { id: 'd2', type: 'diode', ax: 2, ay: 1, bx: 0, by: 1 },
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
    var seed;
    if (screen.customParts) seed = cloneParts(screen.customParts);
    else if (screen.preset && SANDBOX_PRESETS[screen.preset]) seed = SANDBOX_PRESETS[screen.preset]();
    else seed = S.sandbox || defaultSandbox();
    delete screen.preset;
    delete screen.customParts;

    var hist = [cloneParts(seed)], histIdx = 0;

    h(topbar('Sandbox', true) +
      '<div class="group-label" style="margin-top:6px">Build any circuit</div>' +
      '<p class="note">Pick a real-world part below the canvas, tap between grid dots to wire it, or tap Probe to measure node voltages.</p>' +
      '<div class="stat-strip" style="justify-content:flex-start;margin:8px 0">' +
        '<button class="btn sm ghost" data-preset="house">' + I('breaker') + ' House wiring</button>' +
        '<button class="btn sm ghost" data-preset="duallamp">' + I('bulb') + ' Dual lamps</button>' +
        '<button class="btn sm ghost" data-preset="lamp">' + I('bulb') + ' Lamp loop</button>' +
        '<button class="btn sm ghost" data-preset="parallel">' + I('layers') + ' Parallel</button>' +
        '<button class="btn sm ghost" data-preset="led">' + I('led') + ' Switch + LED</button>' +
        '<button class="btn sm ghost" data-preset="bridge">' + I('diode') + ' Rectifier + Cap</button>' +
        '<button class="btn sm ghost" data-preset="rlc">' + I('wave') + ' AC RLC</button>' +
      '</div>' +
      '<div id="sb-host"></div>' +
      '<div class="row-between" style="margin-top:10px">' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn sm ghost" id="sb-undo" disabled title="Undo">' + I('undo') + ' Undo</button>' +
          '<button class="btn sm ghost" id="sb-redo" disabled title="Redo">' + I('redo') + ' Redo</button>' +
          '<button class="btn sm ghost" id="sb-clear">' + I('trash') + ' Clear</button>' +
          '<button class="btn sm ghost" id="sb-reset">' + I('refresh') + ' Reset</button>' +
        '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn sm ghost" id="sb-io-toggle">' + I('share') + ' Export / Import</button>' +
          '<button class="btn sm amber" id="sb-save">' + I('check') + ' Save</button>' +
        '</div>' +
      '</div>' +
      '<div id="sb-io-box" style="display:none;margin-top:10px"></div>' +
      '<div id="sb-ctl"></div><div id="sb-ro"></div>' +
      '<div class="group-label">Saved circuits library</div>' +
      '<div class="card">' +
        '<div style="display:flex;gap:8px;align-items:center">' +
          '<input id="sb-slot-name" placeholder="Circuit name (e.g. Hallway 2-Lamp)" maxlength="36" style="flex:1;background:var(--card2);border:1px solid var(--border);border-radius:9px;color:var(--text);padding:9px 11px;font:inherit;font-size:14px">' +
          '<button class="btn sm" id="sb-slot-add">' + I('folder') + ' Save slot</button>' +
        '</div>' +
        '<div id="sb-saved-list"></div>' +
      '</div>' +
      navbar('sandbox'));

    sandboxSim = null;
    var undoBtn = $('#sb-undo', app), redoBtn = $('#sb-redo', app);
    function updateUndoBtns() {
      if (undoBtn) undoBtn.disabled = histIdx <= 0;
      if (redoBtn) redoBtn.disabled = histIdx >= hist.length - 1;
    }
    function pushHistory(pp) {
      var snap = JSON.stringify(pp);
      if (histIdx >= 0 && JSON.stringify(hist[histIdx]) === snap) return;
      hist = hist.slice(0, histIdx + 1);
      hist.push(cloneParts(pp));
      if (hist.length > 30) hist.shift();
      histIdx = hist.length - 1;
      updateUndoBtns();
    }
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
      onChange: function (parts, inst) {
        pushHistory(parts);
        syncControls(inst);
      }
    });
    $('#sb-host', app).appendChild(sandboxSim.el);
    syncControls(sandboxSim);
    $('#sb-ro', app).innerHTML = sandboxSim.readouts();
    currentSim = sandboxSim;

    function loadIntoSandbox(pp, msg) {
      sandboxSim.setParts(pp);
      pushHistory(sandboxSim.getParts());
      syncControls(sandboxSim);
      if (msg) toast(msg, 'bolt');
    }

    $all('[data-preset]', app).forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-preset');
        if (SANDBOX_PRESETS[k]) loadIntoSandbox(SANDBOX_PRESETS[k](), 'Loaded preset');
      };
    });
    undoBtn.onclick = function () {
      if (histIdx <= 0) return;
      histIdx--;
      sandboxSim.setParts(hist[histIdx]);
      syncControls(sandboxSim);
      updateUndoBtns();
    };
    redoBtn.onclick = function () {
      if (histIdx >= hist.length - 1) return;
      histIdx++;
      sandboxSim.setParts(hist[histIdx]);
      syncControls(sandboxSim);
      updateUndoBtns();
    };
    $('#sb-clear', app).onclick = function () { loadIntoSandbox([{ id: 'g', type: 'ground', ax: 0, ay: 0, bx: 0, by: 0 }], 'Canvas cleared'); };
    $('#sb-reset', app).onclick = function () { S.sandbox = null; kvSet('state', S); loadIntoSandbox(defaultSandbox(), 'Sandbox reset'); };
    $('#sb-save', app).onclick = function () { S.sandbox = sandboxSim.getParts(); kvSet('state', S); sfx('click'); toast('Sandbox saved', 'check'); };

    // Export / Import JSON box
    var ioBox = $('#sb-io-box', app);
    $('#sb-io-toggle', app).onclick = function () {
      if (ioBox.style.display === 'none') {
        var code = JSON.stringify(sandboxSim.getParts());
        ioBox.style.display = 'block';
        ioBox.innerHTML = '<div class="card">' +
          '<div class="field" style="margin-top:0"><label>Circuit blueprint JSON (copy, share, or paste to import)</label>' +
          '<textarea id="sb-json-txt" rows="3" style="font-family:monospace;font-size:12px">' + esc(code) + '</textarea></div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn sm ghost" id="sb-json-copy">' + I('copy') + ' Copy JSON</button>' +
            '<button class="btn sm ghost" id="sb-json-share">' + I('share') + ' Share</button>' +
            '<button class="btn sm amber" id="sb-json-load">' + I('check') + ' Import JSON</button>' +
          '</div></div>';
        $('#sb-json-copy', ioBox).onclick = function () { copyText('ElecSim Circuit', $('#sb-json-txt', ioBox).value); };
        $('#sb-json-share', ioBox).onclick = function () { shareText('ElecSim Circuit Blueprint', $('#sb-json-txt', ioBox).value); };
        $('#sb-json-load', ioBox).onclick = function () {
          try {
            var arr = JSON.parse($('#sb-json-txt', ioBox).value);
            if (!Array.isArray(arr) || !arr.length) throw new Error('Invalid');
            loadIntoSandbox(arr, 'Circuit imported');
          } catch (e) { toast('Invalid circuit JSON', 'alert'); }
        };
      } else {
        ioBox.style.display = 'none';
      }
    };

    // Named Saved Circuits Library
    function renderSavedList() {
      var host = $('#sb-saved-list', app);
      var list = S.savedCircuits || [];
      if (!list.length) {
        host.innerHTML = '<p class="note" style="margin:8px 0 0">No named slots saved yet. Save your favorite circuits above for one-tap recall.</p>';
        return;
      }
      host.innerHTML = list.map(function (item, idx) {
        return '<div class="saved-row">' +
          '<div><b>' + esc(item.name) + '</b><div class="muted" style="font-size:11.5px">' + (item.parts ? item.parts.length : 0) + ' parts</div></div>' +
          '<div style="display:flex;gap:6px">' +
            '<button class="btn sm ghost" data-slot-load="' + idx + '">Load</button>' +
            '<button class="btn sm ghost" data-slot-share="' + idx + '" title="Share">' + I('share') + '</button>' +
            '<button class="btn sm ghost" style="color:var(--bad)" data-slot-del="' + idx + '" title="Delete">' + I('trash') + '</button>' +
          '</div></div>';
      }).join('');
      $all('[data-slot-load]', host).forEach(function (b) {
        b.onclick = function () {
          var it = S.savedCircuits[parseInt(b.getAttribute('data-slot-load'), 10)];
          if (it && it.parts) loadIntoSandbox(it.parts, 'Loaded ' + it.name);
        };
      });
      $all('[data-slot-share]', host).forEach(function (b) {
        b.onclick = function () {
          var it = S.savedCircuits[parseInt(b.getAttribute('data-slot-share'), 10)];
          if (it) shareText('ElecSim: ' + it.name, JSON.stringify(it.parts));
        };
      });
      $all('[data-slot-del]', host).forEach(function (b) {
        b.onclick = function () {
          S.savedCircuits.splice(parseInt(b.getAttribute('data-slot-del'), 10), 1);
          kvSet('state', S);
          renderSavedList();
        };
      });
    }
    $('#sb-slot-add', app).onclick = function () {
      if (!Array.isArray(S.savedCircuits)) S.savedCircuits = [];
      var inp = $('#sb-slot-name', app);
      var nm = (inp.value || '').trim() || ('Circuit ' + (S.savedCircuits.length + 1));
      S.savedCircuits.unshift({ name: nm, parts: sandboxSim.getParts(), ts: Date.now() });
      if (S.savedCircuits.length > 20) S.savedCircuits.length = 20;
      inp.value = '';
      kvSet('state', S);
      sfx('click');
      toast('Saved "' + nm + '"', 'folder');
      renderSavedList();
    };
    renderSavedList();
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

  /* ==================== ELECTRICIAN'S TOOLKIT HUB ======================= */
  var toolState = {
    is5Band: false,
    bands4: ['yellow', 'violet', 'red', 'gold'],
    bands5: ['brown', 'black', 'black', 'brown', 'brown'],
    ohm: { v: '120', i: '', r: '100', p: '' },
    wire: { material: 'cu', phases: '1P', voltage: '120', current: '15', lengthM: '25', awg: '12 AWG' },
    led: { vs: '9', vf: '2.0', count: '1', targetMa: '15' },
    energy: { watts: '150', hoursPerDay: '6', ratePerKwh: '0.18', battV: '12', battAh: '100', app: '' }
  };

  function renderToolsHub() {
    var active = S.activeTool || 'resistor';
    var totalLabs = (Tools && Tools.FAULT_LABS) ? Tools.FAULT_LABS.length : 6;
    var tabs = [
      ['resistor', 'slider', 'Resistor Bands'],
      ['ohm', 'bolt', 'Ohm & Power'],
      ['wire', 'gauge', 'Wire Drop'],
      ['led', 'led', 'LED Sizer'],
      ['energy', 'battery', 'kWh & Backup']
    ];
    h(topbar('Toolkit', true) +
      '<div class="screen-title">Electrician toolkit</div>' +
      '<div class="screen-sub">Offline field calculators, component decoders, and live fault diagnostics.</div>' +
      '<div class="card level-card" id="tools-go-labs" style="margin-bottom:12px">' +
        '<div class="lc-ico">' + I('alert') + '</div>' +
        '<div style="flex:1"><h3>Live Fault-Finding Lab</h3>' +
        '<p>Diagnose and repair 6 realistic circuit faults (' + solvedLabCount() + ' / ' + totalLabs + ' solved).</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="card level-card" id="tools-go-gym" style="margin-bottom:12px">' +
        '<div class="lc-ico">' + I('zap') + '</div>' +
        '<div style="flex:1"><h3>Exercise gym</h3>' +
        '<p>' + Gym.bookTotal() + ' calculation and code exercises with worked solutions, a daily workout, a 60-second speed drill and mistake review.</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="card level-card" id="tools-go-energy" style="margin-bottom:12px">' +
        '<div class="lc-ico">' + I('sun') + '</div>' +
        '<div style="flex:1"><h3>Energy and Solar Designer</h3>' +
        '<p>Plan a house load and panel schedule, size solar, batteries, inverter and generator, and simulate a day of power cuts.</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="card level-card" id="tools-go-bench" style="margin-bottom:12px">' +
        '<div class="lc-ico">' + I('plug') + '</div>' +
        '<div style="flex:1"><h3>Appliance Load Bench</h3>' +
        '<p>Plug any of ' + applTotal() + ' appliances into a live branch circuit: breaker trips, voltage drop, motor surge and running cost.</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="card level-card" id="tools-go-workshop" style="margin-bottom:12px">' +
        '<div class="lc-ico">' + I('cable') + '</div>' +
        '<div style="flex:1"><h3>Hands-on Wiring Workshop</h3>' +
        '<p>Wire panel, junction box, switches, lamps and outlets screw by screw (' + workshopDoneCount() + ' / ' + workshopTotal() + ' jobs passed).</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="tool-tabs">' + tabs.map(function (tb) {
        return '<button type="button" class="tool-tab' + (active === tb[0] ? ' on' : '') + '" data-tool-tab="' + tb[0] + '">' + I(tb[1]) + esc(tb[2]) + '</button>';
      }).join('') + '</div>' +
      '<div id="tool-body"></div>' +
      navbar('tools'));

    $('#tools-go-labs', app).onclick = function () { go('labs'); };
    $('#tools-go-workshop', app).onclick = function () { goTab('workshop'); };
    $('#tools-go-bench', app).onclick = function () { go('bench'); };
    $('#tools-go-energy', app).onclick = function () { go('energy'); };
    $('#tools-go-gym', app).onclick = function () { go('gym'); };
    $all('[data-tool-tab]', app).forEach(function (b) {
      b.onclick = function () {
        S.activeTool = b.getAttribute('data-tool-tab');
        kvSet('state', S);
        sfx('click');
        renderToolsHub();
      };
    });
    var body = $('#tool-body', app);
    if (active === 'resistor') mountResistorTool(body);
    else if (active === 'ohm') mountOhmTool(body);
    else if (active === 'wire') mountWireTool(body);
    else if (active === 'led') mountLedTool(body);
    else mountEnergyTool(body);
  }

  function mountResistorTool(host) {
    function draw() {
      var is5 = toolState.is5Band;
      var bands = is5 ? toolState.bands5 : toolState.bands4;
      var res = Tools.decodeResistor(bands, is5);
      var labels = is5 ? ['Band 1 (1st digit)', 'Band 2 (2nd digit)', 'Band 3 (3rd digit)', 'Band 4 (Multiplier)', 'Band 5 (Tolerance)']
                       : ['Band 1 (1st digit)', 'Band 2 (2nd digit)', 'Band 3 (Multiplier)', 'Band 4 (Tolerance)'];
      var groups = labels.map(function (lbl, bIdx) {
        var isMult = bIdx === (is5 ? 3 : 2);
        var isTol = bIdx === (is5 ? 4 : 3);
        var opts = Tools.RESISTOR_COLORS.filter(function (c) {
          if (isTol) return c.tol != null;
          if (isMult) return c.mult != null;
          return c.digit != null && (bIdx > 0 || c.digit > 0);
        });
        return '<div class="band-group"><div class="band-label">' + esc(lbl) + '</div><div class="swatch-row">' +
          opts.map(function (c) {
            var sub = isTol ? ('+-' + c.tol + '%') : (isMult ? '' : c.digit);
            return '<button type="button" class="swatch' + (bands[bIdx] === c.id ? ' on' : '') + '" data-bidx="' + bIdx + '" data-cid="' + c.id + '" ' +
              'style="background:' + c.hex + ';color:' + c.text + '">' + esc(c.name) + (sub !== '' ? ' ' + sub : '') + '</button>';
          }).join('') + '</div></div>';
      }).join('');

      host.innerHTML = '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px"><b>Color-band resistor decoder</b>' +
          '<div class="toggle"><button type="button" data-bm="4" class="' + (!is5 ? 'on' : '') + '">4-Band</button>' +
          '<button type="button" data-bm="5" class="' + (is5 ? 'on' : '') + '">5-Band</button></div></div>' +
        '<div class="res-stage">' + Tools.resistorSVG(bands, is5) +
          '<div class="res-big" id="res-val-out">' + esc(Engine.formatSI(res.ohms, 'Ω')) + ' &plusmn;' + res.tol + '%</div>' +
          '<div class="res-sub">Range: ' + esc(Engine.formatSI(res.min, 'Ω')) + ' to ' + esc(Engine.formatSI(res.max, 'Ω')) + '</div>' +
        '</div>' +
        groups +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">' +
          '<button type="button" class="btn sm amber" id="res-to-sb">' + I('bolt') + ' Simulate in Sandbox</button>' +
          '<button type="button" class="btn sm ghost" id="res-copy">' + I('copy') + ' Copy value</button>' +
        '</div></div>';

      $all('[data-bm]', host).forEach(function (b) {
        b.onclick = function () { toolState.is5Band = (b.getAttribute('data-bm') === '5'); sfx('click'); draw(); };
      });
      $all('[data-bidx]', host).forEach(function (b) {
        b.onclick = function () {
          var bi = parseInt(b.getAttribute('data-bidx'), 10);
          var cid = b.getAttribute('data-cid');
          if (toolState.is5Band) toolState.bands5[bi] = cid; else toolState.bands4[bi] = cid;
          sfx('click');
          draw();
        };
      });
      $('#res-copy', host).onclick = function () { copyText('Resistor', Engine.formatSI(res.ohms, 'Ω') + ' +-' + res.tol + '%'); };
      $('#res-to-sb', host).onclick = function () {
        var rClamped = Math.max(1, Math.min(10000, Math.round(res.ohms)));
        var ckt = defaultSandbox();
        ckt.forEach(function (p) { if (p.id === 'r') p.value = rClamped; });
        goSandboxPreset(null, ckt);
      };
    }
    draw();
  }

  function mountOhmTool(host) {
    host.innerHTML = '<div class="card">' +
      '<div class="row-between"><b>Ohm’s law &amp; power wheel</b>' +
        '<button type="button" class="btn sm ghost" id="ohm-clear">' + I('refresh') + ' Clear</button></div>' +
      '<p class="note" style="margin:4px 0 8px">Enter any <b>two</b> positive values below — the other two compute automatically.</p>' +
      '<div class="two-col">' +
        '<div class="field"><label>Voltage V (Volts)</label><input type="number" step="any" id="ohm-v" value="' + esc(toolState.ohm.v) + '" placeholder="e.g. 120"></div>' +
        '<div class="field"><label>Current I (Amps)</label><input type="number" step="any" id="ohm-i" value="' + esc(toolState.ohm.i) + '" placeholder="e.g. 1.2"></div>' +
        '<div class="field"><label>Resistance R (Ohms)</label><input type="number" step="any" id="ohm-r" value="' + esc(toolState.ohm.r) + '" placeholder="e.g. 100"></div>' +
        '<div class="field"><label>Power P (Watts)</label><input type="number" step="any" id="ohm-p" value="' + esc(toolState.ohm.p) + '" placeholder="e.g. 144"></div>' +
      '</div>' +
      '<div id="ohm-out"></div></div>';

    var iv = $('#ohm-v', host), ii = $('#ohm-i', host), ir = $('#ohm-r', host), ip = $('#ohm-p', host), out = $('#ohm-out', host);
    function recalc() {
      toolState.ohm = { v: iv.value, i: ii.value, r: ir.value, p: ip.value };
      var r = Tools.solveOhm({
        v: parseFloat(iv.value), i: parseFloat(ii.value),
        r: parseFloat(ir.value), p: parseFloat(ip.value)
      });
      if (!r.ok) {
        out.innerHTML = '<div class="tip" style="margin-top:10px">' + esc(r.msg) + '</div>';
        return;
      }
      out.innerHTML = '<div class="eq" style="margin-top:10px">' + esc(r.formula) + '</div>' +
        '<div class="calc-grid">' +
          '<div class="calc-kpi"><div class="k">Voltage</div><div class="v">' + esc(Engine.formatSI(r.v, 'V')) + '</div></div>' +
          '<div class="calc-kpi"><div class="k">Current</div><div class="v">' + esc(Engine.formatSI(r.i, 'A')) + '</div></div>' +
          '<div class="calc-kpi"><div class="k">Resistance</div><div class="v">' + esc(Engine.formatSI(r.r, 'Ω')) + '</div></div>' +
          '<div class="calc-kpi"><div class="k">Real Power</div><div class="v">' + esc(Engine.formatSI(r.p, 'W')) + '</div></div>' +
        '</div>';
    }
    [iv, ii, ir, ip].forEach(function (el) { el.oninput = recalc; });
    $('#ohm-clear', host).onclick = function () { iv.value = ''; ii.value = ''; ir.value = ''; ip.value = ''; recalc(); };
    recalc();
  }

  function mountWireTool(host) {
    var w = toolState.wire;
    host.innerHTML = '<div class="card">' +
      '<b>Wire gauge (AWG / mm&sup2;) &amp; voltage drop</b>' +
      '<div class="two-col" style="margin-top:8px">' +
        '<div class="field"><label>Conductor</label><select id="wd-mat"><option value="cu"' + (w.material === 'cu' ? ' selected' : '') + '>Copper (Cu)</option><option value="al"' + (w.material === 'al' ? ' selected' : '') + '>Aluminum (Al)</option></select></div>' +
        '<div class="field"><label>System</label><select id="wd-ph"><option value="DC"' + (w.phases === 'DC' ? ' selected' : '') + '>DC 2-wire</option><option value="1P"' + (w.phases === '1P' ? ' selected' : '') + '>AC Single-phase</option><option value="3P"' + (w.phases === '3P' ? ' selected' : '') + '>AC Three-phase</option></select></div>' +
        '<div class="field"><label>Supply voltage (V)</label><input type="number" step="any" id="wd-v" value="' + esc(w.voltage) + '"></div>' +
        '<div class="field"><label>Load current (A)</label><input type="number" step="any" id="wd-i" value="' + esc(w.current) + '"></div>' +
        '<div class="field"><label>One-way length (m)</label><input type="number" step="any" id="wd-l" value="' + esc(w.lengthM) + '"></div>' +
        '<div class="field"><label>Selected wire size</label><select id="wd-awg">' +
          Tools.WIRE_GAUGES.map(function (g) {
            return '<option value="' + esc(g.awg) + '"' + (g.awg === w.awg ? ' selected' : '') + '>' + esc(g.awg + ' (' + g.mm2 + ' mm2)') + '</option>';
          }).join('') +
        '</select></div>' +
      '</div>' +
      '<div id="wd-out"></div></div>';

    var out = $('#wd-out', host);
    function recalc() {
      toolState.wire = {
        material: $('#wd-mat', host).value,
        phases: $('#wd-ph', host).value,
        voltage: $('#wd-v', host).value,
        current: $('#wd-i', host).value,
        lengthM: $('#wd-l', host).value,
        awg: $('#wd-awg', host).value
      };
      var res = Tools.solveWireDrop(toolState.wire);
      var pillCls = res.status === 'good' ? 'good' : (res.status === 'warn' ? 'warn' : 'bad');
      var pillTxt = res.status === 'over-ampacity'
        ? ('Exceeds ' + res.ampLimit + ' A ampacity!')
        : (res.status === 'good' ? 'NEC <= 3% branch drop OK' : (res.status === 'warn' ? '3% - 5% feeder range' : 'Excessive drop (> 5%)'));
      out.innerHTML = '<div style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
          '<span class="status-pill ' + pillCls + '">' + I(res.status === 'good' ? 'check' : 'alert') + esc(pillTxt) + '</span>' +
          '<span class="note">Recommended (&le;3%): <b>' + esc(res.recommended ? (res.recommended.awg + ' / ' + res.recommended.mm2 + ' mm2') : 'Parallel feeders') + '</b></span>' +
        '</div>' +
        '<div class="calc-grid">' +
          '<div class="calc-kpi"><div class="k">Voltage Drop</div><div class="v">' + res.vDrop.toFixed(2) + ' V (' + res.pctDrop.toFixed(2) + '%)</div></div>' +
          '<div class="calc-kpi"><div class="k">Voltage at Load</div><div class="v">' + res.vLoad.toFixed(1) + ' V</div></div>' +
          '<div class="calc-kpi"><div class="k">Cable Heat Loss</div><div class="v">' + res.pLoss.toFixed(1) + ' W</div></div>' +
          '<div class="calc-kpi"><div class="k">Max Ampacity</div><div class="v">' + res.ampLimit + ' A</div></div>' +
        '</div>';
    }
    ['#wd-mat', '#wd-ph', '#wd-v', '#wd-i', '#wd-l', '#wd-awg'].forEach(function (s) {
      var el = $(s, host); el.oninput = recalc; el.onchange = recalc;
    });
    recalc();
  }

  function mountLedTool(host) {
    var l = toolState.led;
    host.innerHTML = '<div class="card">' +
      '<b>LED series resistor &amp; E12 wattage sizer</b>' +
      '<div class="stat-strip" style="justify-content:flex-start;margin:8px 0">' +
        '<button type="button" class="btn sm ghost" data-vf="2.0">Red / Amber 2.0V</button>' +
        '<button type="button" class="btn sm ghost" data-vf="2.2">Green 2.2V</button>' +
        '<button type="button" class="btn sm ghost" data-vf="3.2">Blue / White 3.2V</button>' +
      '</div>' +
      '<div class="two-col">' +
        '<div class="field"><label>Supply Vs (V)</label><input type="number" step="any" id="ld-vs" value="' + esc(l.vs) + '"></div>' +
        '<div class="field"><label>LED forward Vf (V)</label><input type="number" step="any" id="ld-vf" value="' + esc(l.vf) + '"></div>' +
        '<div class="field"><label>LEDs in series</label><input type="number" min="1" max="20" step="1" id="ld-cnt" value="' + esc(l.count) + '"></div>' +
        '<div class="field"><label>Target current (mA)</label><input type="number" step="any" id="ld-ma" value="' + esc(l.targetMa) + '"></div>' +
      '</div>' +
      '<div id="ld-out"></div></div>';

    var out = $('#ld-out', host);
    function recalc() {
      toolState.led = {
        vs: $('#ld-vs', host).value,
        vf: $('#ld-vf', host).value,
        count: $('#ld-cnt', host).value,
        targetMa: $('#ld-ma', host).value
      };
      var res = Tools.solveLED(toolState.led);
      if (!res.ok) {
        out.innerHTML = '<div class="tip" style="margin-top:10px">' + esc(res.msg) + '</div>';
        return;
      }
      out.innerHTML = '<div class="res-stage" style="margin-top:10px">' +
          Tools.resistorSVG(res.bands, false) +
          '<div class="res-big">Use ' + esc(Engine.formatSI(res.rStd, 'Ω')) + ' (E12 standard)</div>' +
          '<div class="res-sub">Exact: ' + esc(Engine.formatSI(res.rExact, 'Ω')) + ' &middot; Recommended rating: ' + esc(res.pkg) + '</div>' +
        '</div>' +
        '<div class="calc-grid">' +
          '<div class="calc-kpi"><div class="k">Actual LED Current</div><div class="v">' + res.actualMa.toFixed(1) + ' mA</div></div>' +
          '<div class="calc-kpi"><div class="k">Resistor Heat</div><div class="v">' + (res.pResW * 1000).toFixed(0) + ' mW</div></div>' +
          '<div class="calc-kpi"><div class="k">Package Rating</div><div class="v">' + esc(res.pkg) + '</div></div>' +
        '</div>' +
        '<button type="button" class="btn sm amber" style="margin-top:12px" id="ld-sim">' + I('led') + ' Simulate LED circuit in Sandbox</button>';
      $('#ld-sim', out).onclick = function () {
        var ckt = SANDBOX_PRESETS.led();
        ckt.forEach(function (p) {
          if (p.id === 'b') p.value = Math.min(24, Math.max(2, res.vs));
          if (p.id === 'r') p.value = Math.min(10000, Math.max(1, Math.round(res.rStd)));
        });
        goSandboxPreset(null, ckt);
      };
    }
    $all('[data-vf]', host).forEach(function (b) {
      b.onclick = function () { $('#ld-vf', host).value = b.getAttribute('data-vf'); sfx('click'); recalc(); };
    });
    ['#ld-vs', '#ld-vf', '#ld-cnt', '#ld-ma'].forEach(function (s) { $(s, host).oninput = recalc; });
    recalc();
  }

  // Auto fill for the energy tool: choose one of the 100+ appliances and its typical watts and
  // daily run time fill the form (from appliances.js), ready to adjust.
  function energyPickerHTML(sel) {
    if (!Appl || !Appl.LIST || !Appl.LIST.length) return '';
    var groups = Appl.CATS.map(function (c) {
      var items = Appl.LIST.filter(function (a) { return a.cat === c.id; });
      if (!items.length) return '';
      return '<optgroup label="' + esc(c.name) + '">' + items.map(function (a) {
        return '<option value="' + esc(a.id) + '"' + (a.id === sel ? ' selected' : '') + '>' + esc(a.name) + ' (' + a.watts + ' W)</option>';
      }).join('') + '</optgroup>';
    }).join('');
    return '<div class="field en-pick" style="margin-top:8px"><label>Auto-fill from an appliance (' + Appl.LIST.length + ')</label>' +
      '<select id="en-app"><option value="">Type my own numbers</option>' + groups + '</select></div>' +
      '<div class="en-af" id="en-af" hidden></div>';
  }

  function mountEnergyTool(host) {
    var e = toolState.energy;
    host.innerHTML = '<div class="card">' +
      '<b>Appliance energy (kWh), bill &amp; battery backup</b>' +
      energyPickerHTML(e.app) +
      '<div class="two-col" style="margin-top:8px">' +
        '<div class="field"><label>Load power (Watts)</label><input type="number" step="any" id="en-w" value="' + esc(e.watts) + '"></div>' +
        '<div class="field"><label>Usage (hours / day)</label><input type="number" step="any" id="en-h" value="' + esc(e.hoursPerDay) + '"></div>' +
        '<div class="field"><label>Tariff ($ / kWh)</label><input type="number" step="0.01" id="en-r" value="' + esc(e.ratePerKwh) + '"></div>' +
        '<div class="field"><label>Battery voltage (V)</label><input type="number" step="any" id="en-bv" value="' + esc(e.battV) + '"></div>' +
        '<div class="field"><label>Battery capacity (Ah)</label><input type="number" step="any" id="en-bah" value="' + esc(e.battAh) + '"></div>' +
      '</div>' +
      '<div id="en-out"></div></div>';

    var out = $('#en-out', host);
    var pick = $('#en-app', host);
    function showPicked() {
      var a = pick && pick.value && Appl && Appl.byId(pick.value);
      var box = $('#en-af', host);
      if (!box) return;
      if (!a) { box.hidden = true; box.innerHTML = ''; return; }
      var amps = a.amps != null ? a.amps : a.watts / a.volts;
      var edited = String(a.watts) !== $('#en-w', host).value || String(a.hours) !== $('#en-h', host).value;
      box.hidden = false;
      box.innerHTML = '<img src="' + esc(a.img) + '" alt="">' +
        '<div><b>' + esc(a.name) + '</b><small>' + a.watts + ' W at ' + a.volts + ' V (' + amps.toFixed(1) + ' A), about ' + a.hours + ' h / day' +
        (edited ? '. You changed the numbers: tap Refill to restore.' : '. Auto-filled: adjust to match your own use.') + '</small></div>' +
        (edited ? '<button type="button" class="btn sm ghost" id="en-refill">Refill</button>' : '');
      var rf = $('#en-refill', host);
      if (rf) rf.onclick = function () { fillFrom(a); };
    }
    function fillFrom(a) {
      $('#en-w', host).value = String(a.watts);
      $('#en-h', host).value = String(a.hours);
      recalc();
    }
    if (pick) pick.onchange = function () {
      var a = pick.value && Appl && Appl.byId(pick.value);
      if (a) fillFrom(a); else recalc();
    };
    function recalc() {
      toolState.energy = {
        app: pick ? pick.value : '',
        watts: $('#en-w', host).value,
        hoursPerDay: $('#en-h', host).value,
        ratePerKwh: $('#en-r', host).value,
        battV: $('#en-bv', host).value,
        battAh: $('#en-bah', host).value
      };
      var res = Tools.solveEnergy(toolState.energy);
      out.innerHTML = '<div class="calc-grid">' +
        '<div class="calc-kpi"><div class="k">Daily Energy</div><div class="v">' + res.dayKwh.toFixed(2) + ' kWh</div></div>' +
        '<div class="calc-kpi"><div class="k">Monthly (30d)</div><div class="v">' + res.monKwh.toFixed(1) + ' kWh ($' + res.monCost.toFixed(2) + ')</div></div>' +
        '<div class="calc-kpi"><div class="k">Yearly (365d)</div><div class="v">' + res.yrKwh.toFixed(0) + ' kWh ($' + res.yrCost.toFixed(2) + ')</div></div>' +
        '<div class="calc-kpi"><div class="k">Battery Backup (85%)</div><div class="v">' + res.runtimeHrs.toFixed(1) + ' hrs (' + res.usableWh.toFixed(0) + ' Wh)</div></div>' +
      '</div>';
      showPicked();
    }
    ['#en-w', '#en-h', '#en-r', '#en-bv', '#en-bah'].forEach(function (s) { $(s, host).oninput = recalc; });
    recalc();
  }

  /* ==================== FAULT-FINDING LAB SCREENS ======================= */
  function renderLabs() {
    var labs = (Tools && Tools.FAULT_LABS) || [];
    h(topbar('Fault Lab', true) +
      '<div class="screen-title">Fault-finding lab</div>' +
      '<div class="screen-sub">Diagnose and repair 6 broken real-world circuits using live MNA telemetry, switches, sliders, wires, and multimeter probes.</div>' +
      '<div class="progressbar" style="margin-bottom:12px"><i style="width:' + (labs.length ? (100 * solvedLabCount() / labs.length) : 0) + '%"></i></div>' +
      '<div class="card-list">' + labs.map(function (lb) {
        var solved = !!(S.labs && S.labs[lb.id]);
        return '<div class="card lesson-row ' + (solved ? 'done' : '') + '" data-lab-id="' + esc(lb.id) + '">' +
          '<div class="num">' + (solved ? I('check') : lb.n) + '</div>' +
          '<div style="flex:1"><h4>' + esc(lb.title) + '</h4>' +
          '<div class="lr-sub"><span class="tag">' + esc(lb.difficulty) + '</span><span class="tag">' + esc(lb.tag) + '</span>' +
          (solved ? '<span class="tag" style="color:var(--good)">Repaired</span>' : '') + '</div></div>' +
          I('chevR') + '</div>';
      }).join('') + '</div>' +
      navbar('tools'));
    $all('[data-lab-id]', app).forEach(function (b) {
      b.onclick = function () { go('lab', { id: b.getAttribute('data-lab-id') }); };
    });
  }

  function renderLab(id) {
    var labs = (Tools && Tools.FAULT_LABS) || [];
    var lb = labs.find(function (x) { return x.id === id; }) || labs[0];
    var lbIdx = labs.indexOf(lb);
    var nextLb = labs[lbIdx + 1] || null;
    var wasSolved = !!(S.labs && S.labs[lb.id]);

    h(topbar('Fault ' + lb.n + ': ' + lb.title, true) +
      '<div class="group-label" style="margin-top:6px">' + esc(lb.difficulty) + ' &middot; ' + esc(lb.tag) + '</div>' +
      '<div class="card">' +
        '<div style="font-weight:800;font-size:15.5px;margin-bottom:4px">Reported symptom</div>' +
        '<p style="margin:0 0 8px" class="muted">' + esc(lb.symptom) + '</p>' +
        '<div class="def" style="margin:0"><b>Repair objective:</b> ' + esc(lb.goal) + '</div>' +
      '</div>' +
      '<div id="lab-status"></div>' +
      '<div id="lab-sim"></div>' +
      '<div class="row-between" style="margin-top:10px">' +
        '<button type="button" class="btn sm ghost" id="lab-hint-btn">' + I('bulb') + ' Show field hint</button>' +
        '<button type="button" class="btn sm ghost" id="lab-reset-btn">' + I('refresh') + ' Reset fault</button>' +
      '</div>' +
      '<div id="lab-hint-box" style="display:none" class="tip"><b>Field technician hint:</b> ' + esc(lb.hint) + '</div>' +
      '<div id="lab-ctl"></div><div id="lab-ro"></div>' +
      '<div id="lab-next-wrap"></div>' +
      navbar('tools'));

    var labSim = null;
    function syncLabControls(inst) {
      var s = inst || labSim;
      var ch = $('#lab-ctl', app); if (!ch || !s) return;
      ch.innerHTML = '';
      var ctl = s.controls(); if (ctl) ch.appendChild(ctl);
    }
    function checkDiagnostic(res, parts, inst) {
      var s = inst || labSim;
      if (!s) return;
      var ro = $('#lab-ro', app); if (ro) ro.innerHTML = s.readouts();
      var diag = lb.evaluate({
        findPart: function (pid) { return parts.find(function (q) { return q.id === pid; }); },
        powerOf: function (p) { return s.powerOf(p); },
        currentOf: function (p) { return s.magCurrent(p); },
        anyTripped: function () { return !!(res && res.tripped && Object.keys(res.tripped).length); },
        powerFactor: function () { return s.powerFactor(); },
        freq: function () { return s.getFreq(); }
      });
      var st = $('#lab-status', app);
      if (st) {
        st.innerHTML = '<div class="lab-banner' + (diag.pass ? ' ok' : '') + '">' +
          I(diag.pass ? 'check' : 'wrench') + '<span>' + esc(diag.status) + '</span></div>';
      }
      if (diag.pass) {
        if (!S.labs) S.labs = {};
        if (!S.labs[lb.id]) {
          S.labs[lb.id] = true;
          kvSet('state', S);
          if (!wasSolved) { wasSolved = true; sfx('win'); toast('Fault repaired!', 'medal'); }
        }
        var nw = $('#lab-next-wrap', app);
        if (nw && !nw.innerHTML) {
          nw.innerHTML = nextLb
            ? ('<button type="button" class="btn big amber" id="lab-next-btn">' + I('arrowR') + ' Next fault: ' + esc(nextLb.title) + '</button>')
            : ('<button type="button" class="btn big amber" id="lab-done-btn">' + I('medal') + ' All faults complete — back to Lab</button>');
          var nb = $('#lab-next-btn', nw); if (nb) nb.onclick = function () { go('lab', { id: nextLb.id }); };
          var db = $('#lab-done-btn', nw); if (db) db.onclick = function () { go('labs'); };
        }
      }
    }

    labSim = createSim(lb.parts(), {
      editable: !!lb.editable,
      initialFreq: lb.freq || 50,
      modeIcon: 'wrench',
      onSolve: checkDiagnostic,
      onChange: function (parts, inst) { syncLabControls(inst); }
    });
    $('#lab-sim', app).appendChild(labSim.el);
    syncLabControls(labSim);
    checkDiagnostic(labSim.getResult(), labSim.getParts(), labSim);
    currentSim = labSim;

    $('#lab-hint-btn', app).onclick = function () {
      var hb = $('#lab-hint-box', app);
      hb.style.display = (hb.style.display === 'none') ? 'block' : 'none';
    };
    $('#lab-reset-btn', app).onclick = function () {
      labSim.setParts(lb.parts());
      labSim.setFreq(lb.freq || 50);
      syncLabControls(labSim);
      toast('Fault reset', 'refresh');
    };
  }

  /* ---- guide ---- */
  /* ======================= HANDS-ON WIRING WORKSHOP ===================== */
  function workshopUnlocked(m) {
    var jobs = workshopJobs();
    var i = jobs.indexOf(m);
    if (m.free || i <= 0) return true;
    if (S.wstars && S.wstars[m.id] > 0) return true;
    var taught = WClass && WClass.lessonForMission(m.id);
    if (taught && S.wclass && S.wclass[taught.id]) return true;
    return !!(S.wstars && S.wstars[jobs[i - 1].id] > 0);
  }
  function renderWorkshop() {
    var ms = (Workshop && Workshop.MISSIONS) || [];
    var IMG = (Workshop && Workshop.IMG) || {};
    h(topbar('Wiring Workshop', true) +
      '<div class="screen-title">Hands-on wiring workshop</div>' +
      '<div class="screen-sub">Lock out the panel, pull conductors, splice them under wire nuts and land them on real screws. Then restore power and prove it live.</div>' +
      '<div class="ws-materials">' + [
        [IMG.panel, 'Service panel', 'MAIN, breaker, bars'],
        [IMG.jbox, 'Junction box', 'Octagon ceiling cup'],
        [IMG.wirenut, 'Wire + nuts', 'Black, red, white, green'],
        [IMG.switch, 'Switches', 'Single-pole + 3-way'],
        [IMG.lamp, 'Lamp holder', 'Brass L, silver N'],
        [IMG.outlet, 'Outlet', 'Brass H, silver N, green G'],
        [IMG.gfci, 'GFCI', 'LINE in, LOAD protected'],
        [IMG.dimmer, 'Dimmer', 'Sits in the hot leg'],
        [IMG.fan, 'Ceiling fan', 'Motor L + N leads']
      ].map(function (it) {
        return '<div class="ws-mat"><img src="' + it[0] + '" alt="' + esc(it[1]) + '" loading="lazy"><b>' + esc(it[1]) + '</b><span>' + esc(it[2]) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="card level-card" id="ws-open-class" style="margin-top:12px">' +
        '<div class="lc-ico">' + I('book') + '</div>' +
        '<div style="flex:1"><h3>Wiring class</h3>' +
        '<p>Step-by-step lessons: lamp holder, switch, receptacle, 2-gang, 3-way, plus 100 appliance circuits from kettles to EV chargers (' + wclassDoneCount() + ' / ' + wclassTotal() + ' done).</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="card level-card" id="ws-open-practice" style="margin-top:10px">' +
        '<div class="lc-ico">' + I('target') + '</div>' +
        '<div style="flex:1"><h3>Practice lab</h3>' +
        '<p>' + practiceTotal() + ' hands-on jobs: junction box, square box, switch loop and surface conduit builds, plus troubleshooting service calls (' + practiceDoneCount() + ' passed).</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="card level-card" id="ws-open-energy" style="margin-top:10px">' +
        '<div class="lc-ico">' + I('sun') + '</div>' +
        '<div style="flex:1"><h3>Energy design challenges</h3>' +
        '<p>' + enChal().length + ' jobs: solar systems for Liberian homes and shops, service sizing, generators (' + enDone() + ' passed).</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="card level-card" id="ws-open-appl" style="margin-top:10px">' +
        '<div class="lc-ico">' + I('plug') + '</div>' +
        '<div style="flex:1"><h3>Appliance practice</h3>' +
        '<p>' + aprList().length + ' load challenges with ' + applTotal() + ' real appliances: size circuits, predict trips, split loads (' + aprDone() + ' passed). Tip: every outlet on a wiring board also accepts appliances.</p></div>' +
        I('chevR') +
      '</div>' +
      '<div class="progressbar" style="margin:12px 0"><i style="width:' + (workshopTotal() ? 100 * workshopDoneCount() / workshopTotal() : 0) + '%"></i></div>' +
      '<div class="card-list">' + ms.map(function (m) {
        var stars = (S.wstars && S.wstars[m.id]) || 0;
        var unlocked = workshopUnlocked(m);
        var starsH = '';
        if (!m.free) for (var i = 0; i < 3; i++) starsH += '<span class="ws-mini-star' + (i < stars ? ' on' : '') + '">' + I(i < stars ? 'starFill' : 'star') + '</span>';
        var inProgress = S.workshop && S.workshop[m.id] && S.workshop[m.id].wires && S.workshop[m.id].wires.length;
        return '<div class="card lesson-row' + (stars ? ' done' : '') + (unlocked ? '' : ' locked') + '" data-wjob="' + esc(m.id) + '">' +
          '<div class="num">' + (stars ? I('check') : (unlocked ? (m.free ? I('cable') : m.n) : I('lock'))) + '</div>' +
          '<div style="flex:1"><h4>' + esc(m.title) + '</h4>' +
          '<div class="lr-sub"><span class="tag">' + esc(m.level) + '</span><span class="tag">' + m.breaker + ' A circuit</span>' +
          (m.free ? '' : '<span class="tag">' + m.solution.length + ' conductors</span>') +
          (inProgress && !stars ? '<span class="tag" style="color:var(--accent)">In progress</span>' : '') +
          (starsH ? '<span class="ws-mini-stars">' + starsH + '</span>' : '') + '</div></div>' +
          (unlocked ? '<span style="color:var(--muted)">' + I('chevR') + '</span>' : '') + '</div>';
      }).join('') + '</div>' +
      '<div class="tip"><b>Shop rule:</b> the MAIN breaker must be OFF while you touch any conductor. Working live costs you a star, just like a real inspection.</div>' +
      navbar('workshop'));
    var oc = $('#ws-open-class', app); if (oc) oc.onclick = function () { go('wclass'); };
    var op = $('#ws-open-practice', app); if (op) op.onclick = function () { go('practice'); };
    var oa = $('#ws-open-appl', app); if (oa) oa.onclick = function () { go('apractice'); };
    var oe = $('#ws-open-energy', app); if (oe) oe.onclick = function () { go('echal'); };
    $all('[data-wjob]', app).forEach(function (b) {
      b.onclick = function () {
        var m = Workshop.missionById(b.getAttribute('data-wjob'));
        if (!workshopUnlocked(m)) { toast('Pass the previous job, or finish its Wiring class lesson first', 'lock'); return; }
        go('wjob', { id: m.id });
      };
    });
  }
  /* ============================== 3D HOUSE =============================== */
  /* A walk-around 3D house. Every room is fed by real wiring jobs: wire the  */
  /* job by hand in the workshop and that part of the house is electrified.   */
  var HouseM = window.ElecHouse, house3dLoad = null;
  // three.js (about 600 KB) is only loaded when the house is opened, so app start stays fast.
  function loadHouse3D() {
    if (window.ElecHouse3D) return Promise.resolve(true);
    if (house3dLoad) return house3dLoad;
    function add(src) {
      return new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
    }
    house3dLoad = add('/vendor/three.min.js').then(function () { return add('/house3d.js'); })
      .then(function () { return !!window.ElecHouse3D; }, function () { house3dLoad = null; return false; });
    return house3dLoad;
  }
  var HOUSE_ICON = { tv: 'image', droplet: 'wave', leaf: 'sun', arrowR: 'cable' };
  function houseIcon(r) { var k = HOUSE_ICON[r.icon] || r.icon; return window.ELEC_ICONS && window.ELEC_ICONS[k] ? k : 'home'; }
  function houseStarsFor(c) { return Math.max((S.wstars && S.wstars[c.mission]) || 0, (S.pstars && S.pstars[c.mission]) || 0); }
  function houseJobRoute(c) { return /^p-/.test(c.mission) ? 'pjob' : 'wjob'; }
  function houseDoneCount() { return HouseM ? HouseM.CIRCUITS.filter(function (c) { return houseStarsFor(c) > 0; }).length : 0; }
  function houseTotal() { return HouseM ? HouseM.CIRCUITS.length : 0; }
  function houseModel() {
    S.house = HouseM.normalizeState(S.house);
    var m = HouseM.create({ workshop: Workshop, appliances: Appl, state: S.house });
    HouseM.CIRCUITS.forEach(function (c) { var s = houseStarsFor(c); if (s > (S.house.done[c.id] | 0)) m.markDone(c.id, s); });
    return m;
  }
  function houseApplName(id) { var a = Appl && Appl.byId(id); return a ? a.name : id; }
  function fmtA(a) { return (a >= 10 ? a.toFixed(1) : a.toFixed(2)) + ' A'; }
  function fmtW(w) { return w >= 1000 ? (w / 1000).toFixed(2) + ' kW' : Math.round(w) + ' W'; }

  function renderHouse() {
    if (!HouseM || !Workshop) { goTab('home'); return; }
    if (!window.ElecHouse3D && !screen.no3d) {
      h(topbar('3D house', true) + '<div class="hs-loading"><div class="hs-spin"></div>Building the house...</div>' + navbar('workshop'));
      var me = screen;
      loadHouse3D().then(function (ok) { if (screen !== me) return; if (!ok) me.no3d = true; render(); });
      return;
    }
    var House3D = window.ElecHouse3D;
    var house = houseModel(), st = house.state;
    var gl = House3D && House3D.supported();
    var mode = screen.panel ? 'panel' : 'room';
    h(topbar('3D house', true) +
      '<div class="hs-sum" id="hs-sum"></div>' +
      (gl ? '<div class="hs-stage" id="hs-stage"><div class="hs-gl" id="hs-gl"></div>' +
        '<div class="hs-tools">' +
          '<button type="button" class="hs-tool" id="hs-night" title="Day or night">' + I(st.night ? 'sun' : 'moon') + '</button>' +
          '<button type="button" class="hs-tool' + (st.wires ? ' on' : '') + '" id="hs-wires" title="X-ray: show the cables">' + I('cable') + '</button>' +
          '<button type="button" class="hs-tool" id="hs-whole" title="Whole house">' + I('home') + '</button>' +
          '<button type="button" class="hs-tool" id="hs-lights" title="All lights">' + I('bulb') + '</button>' +
          '<button type="button" class="hs-tool" id="hs-panelbtn" title="Service panel">' + I('breaker') + '</button>' +
        '</div>' +
        '<div class="hs-meter" id="hs-meter"></div>' +
        '<div class="hs-hint">Drag to orbit, pinch to zoom. Tap a room, a switch or an appliance.</div>' +
      '</div>' : '<div class="tip">3D graphics are not available on this device, so the house is shown as a list. Everything else works the same.</div>') +
      '<div class="hs-rooms" id="hs-rooms"></div>' +
      '<div id="hs-detail"></div>' +
      '<div class="card hs-prev"><div class="row-between"><div><b>Preview mode</b><div class="muted" style="font-size:13px">Power every circuit as if the whole house were already wired. Turn it off to see only the work you have done.</div></div>' +
        '<div class="toggle"><button type="button" id="hs-prev-off" class="' + (st.preview ? '' : 'on') + '">Off</button><button type="button" id="hs-prev-on" class="' + (st.preview ? 'on' : '') + '">On</button></div></div></div>' +
      navbar('workshop'));

    var saveT = null;
    function save() { clearTimeout(saveT); saveT = setTimeout(function () { kvSet('state', S); }, 400); }
    var view = null;

    function sync(full) {
      var res = house.last();
      if (view) view.update(res);
      drawSummary(res); drawMeter(res);
      if (full !== false) { drawRooms(); drawDetail(res); }
      save();
    }
    function drawSummary(res) {
      var s = house.summary();
      $('#hs-sum', app).innerHTML =
        '<span class="chip">' + I('cable') + s.done + ' / ' + s.total + ' circuits wired</span>' +
        '<span class="chip">' + I('home') + s.rooms + ' / ' + s.roomsTotal + ' rooms electrified</span>' +
        '<span class="chip">' + I('gauge') + fmtA(res.amps) + ' &middot; ' + fmtW(res.watts) + '</span>' +
        '<span class="chip">' + I('battery') + st.kwh.toFixed(3) + ' kWh</span>';
    }
    function drawMeter(res) {
      var el = $('#hs-meter', app); if (!el) return;
      var pct = Math.min(100, res.mainRatio * 100), warn = '';
      HouseM.CIRCUITS.forEach(function (c) {
        var r = res.circuits[c.id];
        if (!warn && r.live && !r.tripped && r.tripIn != null) warn = c.name + ': overloaded, trips in ' + Math.ceil(r.tripIn) + ' s';
      });
      if (!warn && res.mainTripIn != null) warn = 'Main breaker overloaded, trips in ' + Math.ceil(res.mainTripIn) + ' s';
      el.className = 'hs-meter' + (warn ? ' warn' : '') + (st.main ? '' : ' off');
      el.innerHTML = '<div class="hs-m-top"><b>' + (st.main ? 'MAIN ON' : 'MAIN OFF') + '</b><span>' + fmtA(res.amps) + ' / ' + HouseM.MAIN_AMPS + ' A</span></div>' +
        '<div class="hs-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' + (warn ? '<div class="hs-warn">' + I('alert') + esc(warn) + '</div>' : '');
    }
    function drawRooms() {
      var el = $('#hs-rooms', app);
      el.innerHTML = '<button type="button" class="hs-room-chip' + (mode === 'panel' ? ' on' : '') + '" data-hpanel="1">' + I('breaker') + '<span>Panel</span></button>' +
        HouseM.ROOMS.map(function (r) {
          var rs = house.roomStatus(r.id), tripped = HouseM.circuitsIn(r.id).some(function (c) { return st.tripped[c.id]; });
          var cls = tripped ? 'trip' : rs.lit ? 'lit' : rs.done ? 'part' : '';
          return '<button type="button" class="hs-room-chip ' + cls + (mode === 'room' && st.room === r.id ? ' on' : '') + '" data-hroom="' + r.id + '">' + I(houseIcon(r)) +
            '<span>' + esc(r.name) + '</span><em>' + rs.done + '/' + rs.total + '</em></button>';
        }).join('');
      $all('[data-hroom]', el).forEach(function (b) { b.onclick = function () { pickRoom(b.getAttribute('data-hroom'), true); }; });
      $('[data-hpanel]', el).onclick = function () { showPanel(); };
      var on = $('.hs-room-chip.on', el); if (on && on.scrollIntoView) try { on.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {}
    }
    function pickRoom(id, focus) {
      mode = 'room'; st.room = id; screen.panel = false;
      if (view && focus) view.focusRoom(id);
      drawRooms(); drawDetail(house.last()); save();
    }
    function showPanel() {
      mode = 'panel'; screen.panel = true;
      if (view) view.focusRoom('garage');
      drawRooms(); drawDetail(house.last());
    }

    function circuitCard(c, r) {
      var m = Workshop.missionById(c.mission), stars = houseStarsFor(c), starsH = '';
      for (var i = 0; i < 3; i++) starsH += '<span class="ws-mini-star' + (i < stars ? ' on' : '') + '">' + I(i < stars ? 'starFill' : 'star') + '</span>';
      var live = r.live && !r.tripped && st.main;
      var status;
      if (!r.live) status = '<div class="hs-st none">' + I('lock') + 'Not wired yet. Wire this circuit by hand to bring power here.</div>';
      else if (r.tripped) status = '<div class="hs-st trip">' + I('alert') + 'Breaker tripped' + (r.magnetic ? ' (short circuit)' : ' (overload)') + '. Unplug something, then reset it.' +
        '<button type="button" class="btn sm amber" data-hreset="' + c.id + '">' + I('refresh') + ' Reset breaker</button></div>';
      else if (!st.main) status = '<div class="hs-st none">' + I('power') + 'The main breaker is off.</div>';
      else {
        var pct = Math.min(100, r.ratio * 100);
        status = '<div class="hs-st ok"><span>' + (r.done ? 'Wired and live' : 'Preview power') + '</span><span>' + fmtA(r.amps) + ' &middot; ' + fmtW(r.watts) + ' of ' + r.breaker + ' A</span></div>' +
          '<div class="hs-bar sm' + (r.ratio > 1 ? ' over' : r.ratio > 0.8 ? ' high' : '') + '"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
          (r.tripIn != null ? '<div class="hs-warn">' + I('alert') + 'Overloaded: ' + fmtA(r.amps) + ' on a ' + r.breaker + ' A breaker. It trips in ' + Math.ceil(r.tripIn) + ' s.</div>' : '');
      }
      var ctrls = HouseM.controlsOf(Workshop, c).map(function (k) {
        var dis = live ? '' : ' disabled';
        if (k.kind === 'toggle') {
          var on = house.switchOn(c.id, k.key);
          return '<div class="hs-ctrl"><span>' + I('toggle') + esc(k.label) + '</span><button type="button" class="hs-sw' + (on ? ' on' : '') + '" data-hsw="' + c.id + '|' + esc(k.key) + '"' + dis + '><i></i>' + (on ? 'ON' : 'OFF') + '</button></div>';
        }
        if (k.kind === 'dim') {
          var lv = house.dimLevel(c.id, k.dev);
          return '<div class="hs-ctrl col"><span>' + I('slider') + 'Brightness <b data-hdimv="' + c.id + '">' + Math.round(lv * 100) + '%</b></span><input type="range" min="10" max="100" step="5" value="' + Math.round(lv * 100) + '" data-hdim="' + c.id + '|' + esc(k.dev) + '"' + dis + '></div>';
        }
        if (k.kind === 'gfci') {
          var g = r.gfci[k.dev], trip = house.switchOn(c.id, k.key) || (g && g.tripped);
          return '<div class="hs-ctrl"><span>' + I('shield') + 'GFCI ' + (trip ? '<b class="bad">TRIPPED</b>' : '<b class="good">protecting</b>') + '</span>' +
            '<span class="hs-pair"><button type="button" class="btn sm ghost" data-hgtest="' + c.id + '|' + k.dev + '"' + dis + '>Test</button><button type="button" class="btn sm ghost" data-hgreset="' + c.id + '|' + k.dev + '"' + dis + '>Reset</button></span></div>';
        }
        if (k.kind === 'appl') {
          var a = Appl.byId(k.appl), aon = house.applOn(c.id, k.dev), p = r.plugs[k.dev];
          var img = a && a.img ? '<img src="' + esc(a.img) + '" alt="" loading="lazy">' : I('plug');
          return '<div class="hs-ctrl appl"><span class="hs-ap">' + img + '<span><b>' + esc(houseApplName(k.appl)) + '</b><em>' + (a ? a.watts + ' W rated' : '') + (p && p.watts ? ' &middot; drawing ' + fmtW(p.watts) : '') + '</em></span></span>' +
            '<button type="button" class="hs-sw' + (aon ? ' on' : '') + '" data-happl="' + c.id + '|' + k.dev + '"' + dis + '><i></i>' + (aon ? 'ON' : 'OFF') + '</button></div>';
        }
        return '';
      }).join('');
      return '<div class="card hs-circ' + (r.tripped ? ' trip' : live ? ' live' : '') + '" id="hs-c-' + c.id + '">' +
        '<div class="row-between"><div><div class="hs-c-name">' + esc(c.name) + '</div>' +
        '<div class="lr-sub"><span class="tag">' + r.breaker + ' A breaker</span><span class="tag">' + esc(m ? m.title : c.mission) + '</span>' + (stars ? '<span class="ws-mini-stars">' + starsH + '</span>' : '') + '</div></div></div>' +
        status + (ctrls ? '<div class="hs-ctrls">' + ctrls + '</div>' : '') +
        (c.lesson ? '<div class="def" style="margin:8px 0 0">' + esc(c.lesson) + '</div>' : '') +
        '<button type="button" class="btn ' + (stars ? 'ghost' : 'amber') + ' hs-job" data-hjob="' + c.id + '">' + I('cable') + (stars ? ' Rewire this circuit' : ' Wire it by hand') + '</button>' +
      '</div>';
    }

    function drawDetail(res) {
      var el = $('#hs-detail', app);
      if (mode === 'panel') {
        el.innerHTML = '<div class="card hs-panel"><div class="row-between"><div><div class="hs-c-name">' + I('breaker') + 'Service panel (garage)</div><div class="muted" style="font-size:13px">' + HouseM.MAIN_AMPS + ' A main, ' + houseTotal() + ' branch circuits</div></div>' +
          '<button type="button" class="hs-sw big' + (st.main ? ' on' : '') + '" id="hs-main"><i></i>' + (st.main ? 'MAIN ON' : 'MAIN OFF') + '</button></div>' +
          '<div class="hs-brk">' + HouseM.CIRCUITS.map(function (c) {
            var r = res.circuits[c.id], on = !st.tripped[c.id];
            return '<button type="button" class="hs-b' + (on ? ' on' : ' off') + (r.live ? '' : ' dead') + '" data-hbrk="' + c.id + '"><span class="hs-b-h"><i></i><b>' + r.breaker + '</b></span>' +
              '<span class="hs-b-n">' + esc(c.name) + '</span><span class="hs-b-a">' + (!r.live ? 'not wired' : !on ? 'OFF' : fmtA(st.main ? r.amps : 0)) + '</span></button>';
          }).join('') + '</div>' +
          '<div class="tip" style="margin-top:10px">Tap a breaker to switch it off or on. A tripped breaker shows OFF: fix the cause first, then switch it back on.</div></div>';
      } else {
        var room = HouseM.roomById(st.room) || HouseM.ROOMS[0], rs = house.roomStatus(room.id);
        el.innerHTML = '<div class="hs-room-head"><span class="hs-rh-ico">' + I(houseIcon(room)) + '</span><div><div class="screen-title" style="margin:0">' + esc(room.name) + '</div>' +
          '<div class="muted" style="font-size:13px">' + (rs.lit ? 'Fully electrified' : rs.done + ' of ' + rs.total + ' circuits wired') + (room.outdoor ? ' &middot; outdoor, wet location' : '') + '</div></div></div>' +
          '<p class="muted" style="margin:4px 0 10px">' + esc(room.blurb) + '</p>' +
          '<div class="card-list">' + HouseM.circuitsIn(room.id).map(function (c) { return circuitCard(c, res.circuits[c.id]); }).join('') + '</div>';
      }
      bindDetail(el);
    }
    function parts(v) { return v.split('|'); }
    function bindDetail(el) {
      $all('[data-hsw]', el).forEach(function (b) { b.onclick = function () { var p = parts(b.getAttribute('data-hsw')); house.toggle(p[0], p[1]); sfx('click'); sync(); }; });
      $all('[data-happl]', el).forEach(function (b) { b.onclick = function () { var p = parts(b.getAttribute('data-happl')); house.toggleAppl(p[0], p[1]); sfx('click'); sync(); }; });
      $all('[data-hdim]', el).forEach(function (inp) {
        inp.oninput = function () {
          var p = parts(inp.getAttribute('data-hdim')); house.setDim(p[0], p[1], inp.value / 100);
          var v = $('[data-hdimv="' + p[0] + '"]', el); if (v) v.textContent = inp.value + '%';
          sync(false);
        };
        inp.onchange = function () { sync(); };
      });
      $all('[data-hgtest]', el).forEach(function (b) { b.onclick = function () { var p = parts(b.getAttribute('data-hgtest')); house.gfciTest(p[0], p[1]); sfx('click'); toast('GFCI test: the receptacle cut the power', 'shield'); sync(); }; });
      $all('[data-hgreset]', el).forEach(function (b) { b.onclick = function () { var p = parts(b.getAttribute('data-hgreset')); house.gfciReset(p[0], p[1]); sfx('click'); sync(); }; });
      $all('[data-hreset]', el).forEach(function (b) { b.onclick = function () { house.resetBreaker(b.getAttribute('data-hreset')); sfx('click'); sync(); }; });
      $all('[data-hjob]', el).forEach(function (b) { b.onclick = function () { var c = HouseM.circuitById(b.getAttribute('data-hjob')); kvSet('state', S); go(houseJobRoute(c), { id: c.mission }); }; });
      $all('[data-hbrk]', el).forEach(function (b) {
        b.onclick = function () { var id = b.getAttribute('data-hbrk'); house.setBreaker(id, !!st.tripped[id]); sfx('click'); sync(); };
      });
      var mn = $('#hs-main', el); if (mn) mn.onclick = function () { house.setMain(!st.main); sfx('click'); toast(st.main ? 'Main breaker ON' : 'Main breaker OFF: the whole house is dark', 'breaker'); sync(); };
    }

    function onDevice(hit) {
      var c = HouseM.circuitById(hit.cid); if (!c) return;
      if (st.room !== c.room || mode !== 'room') { mode = 'room'; st.room = c.room; screen.panel = false; drawRooms(); }
      var r = house.last().circuits[c.id];
      if (!r.live) { drawDetail(house.last()); toast(c.name + ' is not wired yet. Wire it by hand to power it.', 'lock'); scrollCard(c.id); return; }
      if (r.tripped) { drawDetail(house.last()); toast('The ' + c.name + ' breaker is tripped', 'alert'); scrollCard(c.id); return; }
      if (hit.pick === 'switch') { house.toggle(c.id, hit.key); sfx('click'); }
      else if (hit.pick === 'appl' && c.plugs[hit.dev]) { var on = house.toggleAppl(c.id, hit.dev); sfx('click'); toast(houseApplName(c.plugs[hit.dev].appl) + (on ? ' switched on' : ' switched off'), 'plug'); }
      else if (hit.pick === 'gfci') { var g = r.gfci[hit.dev]; if (house.switchOn(c.id, hit.dev + ':trip') || (g && g.tripped)) { house.gfciReset(c.id, hit.dev); toast('GFCI reset', 'shield'); } else { house.gfciTest(c.id, hit.dev); toast('GFCI test: tripped', 'shield'); } sfx('click'); }
      else scrollCard(c.id);
      sync();
    }
    function scrollCard(cid) { var e = $('#hs-c-' + cid, app); if (e) { e.classList.remove('hs-flash'); void e.offsetWidth; e.classList.add('hs-flash'); } }

    if (gl) {
      try {
        view = House3D.mount($('#hs-gl', app), {
          H: HouseM, house: house, WS: Workshop, night: st.night, wires: st.wires, room: mode === 'panel' ? 'garage' : (screen.focus ? st.room : null),
          onRoom: function (id) { pickRoom(id, true); },
          onDevice: onDevice,
          onPanel: showPanel
        });
      } catch (e) {
        view = null;
        var stg = $('#hs-stage', app);
        if (stg) stg.outerHTML = '<div class="tip">3D graphics could not start on this device, so the house is shown as a list.</div>';
      }
    }
    var fl = house.takeFlash();
    if (view && fl.length) { view.flash(fl); setTimeout(function () { toast(fl.length === 1 ? HouseM.circuitById(fl[0]).name + ' is now electrified' : fl.length + ' circuits are now electrified', 'bolt'); }, 400); }

    function bindTool(id, fn) { var b = $('#' + id, app); if (b) b.onclick = fn; }
    bindTool('hs-night', function () { st.night = !st.night; view.setNight(st.night); this.innerHTML = I(st.night ? 'sun' : 'moon'); sync(false); });
    bindTool('hs-wires', function () { st.wires = !st.wires; view.setWires(st.wires); this.classList.toggle('on', st.wires); toast(st.wires ? 'X-ray: cables from the panel to every device' : 'Cables hidden', 'cable'); sync(false); });
    bindTool('hs-whole', function () { view.focusRoom(null); });
    bindTool('hs-lights', function () {
      var anyLit = HouseM.CIRCUITS.some(function (c) { var r = house.last().circuits[c.id]; return Object.keys(r.lamps).some(function (k) { return r.lamps[k].lit && !/fan/.test(k); }); });
      house.allLights(!anyLit); sfx('click'); toast(anyLit ? 'All lights off' : 'All wired lights on', 'bulb'); sync();
    });
    bindTool('hs-panelbtn', showPanel);
    $('#hs-prev-on', app).onclick = function () { house.setPreview(true); this.classList.add('on'); $('#hs-prev-off', app).classList.remove('on'); sync(); };
    $('#hs-prev-off', app).onclick = function () { house.setPreview(false); this.classList.add('on'); $('#hs-prev-on', app).classList.remove('on'); sync(); };

    // Real-time loop: overload timers, breaker trips and the energy meter.
    var lastT = Date.now(), ticks = 0;
    var timer = setInterval(function () {
      var now = Date.now(), dt = Math.min(1, (now - lastT) / 1000); lastT = now;
      var ev = house.tick(dt);
      ev.forEach(function (e) {
        sfx('trip');
        if (e.type === 'main') toast('MAIN breaker tripped: ' + fmtA(e.amps) + ' is more than the ' + HouseM.MAIN_AMPS + ' A service', 'alert');
        else toast(HouseM.circuitById(e.id).name + ': breaker tripped at ' + fmtA(e.amps) + ' on ' + e.breaker + ' A', 'alert');
      });
      if (ev.length) sync();
      else { drawMeter(house.last()); if (++ticks % 4 === 0) { drawSummary(house.last()); if (house.overloaded()) drawDetail(house.last()); } }
    }, 250);
    currentSim = { destroy: function () { clearInterval(timer); clearTimeout(saveT); kvSet('state', S); if (view) view.destroy(); view = null; } };
    sync();
  }

  function renderWorkshopJob(id) {
    var m = Workshop.missionById(id);
    var jobs = m.appl && WClass && WClass.APPL_MISSIONS ? WClass.APPL_MISSIONS : workshopJobs();
    var next = jobs[jobs.indexOf(m) + 1] || null;
    var best = (S.wstars && S.wstars[m.id]) || 0;
    h(topbar((m.free ? '' : (m.appl ? 'Appliance job ' : 'Job ') + m.n + ': ') + m.title, true) +
      '<div class="group-label" style="margin-top:6px">' + esc(m.level) + ' &middot; ' + m.breaker + ' A &middot; 120 V 60 Hz</div>' +
      '<div class="card"><div style="font-weight:800;font-size:15.5px;margin-bottom:4px">Work order</div>' +
        '<p style="margin:0" class="muted">' + esc(m.brief) + '</p>' +
        (best ? '<div class="def" style="margin:8px 0 0"><b>Best result:</b> ' + best + ' / 3 stars</div>' : '') +
      '</div>' +
      '<div id="ws-host"></div>' +
      '<div id="ws-next"></div>' +
      '<div class="row-between" style="margin-top:10px">' +
        '<button type="button" class="btn sm ghost" id="ws-restart">' + I('refresh') + ' Fresh board</button>' +
        (m.free ? '' : '<button type="button" class="btn sm ghost" id="ws-demo">' + I('eye') + ' Show finished job</button>') +
      '</div>' +
      navbar('workshop'));
    var host = $('#ws-host', app);
    S.workshop = S.workshop || {};
    S.wstars = S.wstars || {};
    function showNext() {
      var nx = $('#ws-next', app); if (!nx) return;
      if (!(S.wstars[m.id] > 0) || !next) { nx.innerHTML = ''; return; }
      nx.innerHTML = '<button type="button" class="btn big amber" id="ws-next-btn">' + I('arrowR') + ' Next job: ' + esc(next.title) + '</button>';
      $('#ws-next-btn', nx).onclick = function () { go('wjob', { id: next.id }); };
    }
    var inst = Workshop.mount(host, m.id, {
      saved: S.workshop[m.id] || null,
      icon: I,
      sfx: sfx,
      toast: toast,
      onSave: function (lite) { S.workshop[m.id] = lite; kvSet('state', S); },
      onComplete: function (mid, stars) {
        var prev = S.wstars[mid] || 0;
        if (stars > prev) S.wstars[mid] = stars;
        kvSet('state', S);
        toast('Inspection passed: ' + stars + ' / 3 stars', 'trophy');
        showNext();
      }
    });
    currentSim = { destroy: function () { inst.destroy(); } };
    showNext();
    $('#ws-restart', app).onclick = function () {
      S.workshop[m.id] = { wires: [], strikes: 0 };
      kvSet('state', S);
      renderWorkshopJob(m.id);
    };
    var demo = $('#ws-demo', app);
    if (demo) demo.onclick = function () {
      if (inst.state().power) { inst.act('main'); }
      inst.act('autowire');
      toast('Finished job loaded. Study each conductor, then try it yourself with Fresh board.', 'eye');
    };
  }

  /* ========================== APPLIANCE LIBRARY ========================= */
  // Course (guide + quiz), hands-on (Load Bench) and practice for 160 appliances.
  function applList() { return (Appl && Appl.LIST) || []; }
  function applTotal() { return applList().length; }
  function applStudied() { return applList().filter(function (a) { return S.astudied && S.astudied[a.id]; }).length; }
  function aprList() { return (Appl && Appl.PRACTICE) || []; }
  function aprDone() { return aprList().filter(function (p) { return S.astars && S.astars[p.id] > 0; }).length; }
  function aprStars() { return aprList().reduce(function (s, p) { return s + ((S.astars && S.astars[p.id]) || 0); }, 0); }
  function rate() { var r = parseFloat(S.rate); return isFinite(r) && r > 0 ? r : 0.15; }
  function money(x) { return '$' + (x < 10 ? x.toFixed(2) : x.toFixed(0)); }
  var AF = { q: '', cat: 'all', limit: 40 };
  function renderApplGuide() {
    var A = Appl;
    h(topbar('Appliance Guide', true) +
      '<div class="screen-title">Appliance guide</div>' +
      '<div class="screen-sub">' + applTotal() + ' real household appliances: how they work, the current they draw, the breaker, wire and outlet they need, what they cost to run and how to use them safely. Pass each quiz to mark it studied.</div>' +
      '<div class="pl-stats" style="grid-template-columns:repeat(3,1fr)">' +
        '<div><b>' + applStudied() + '</b><span>studied</span></div>' +
        '<div><b>' + applTotal() + '</b><span>appliances</span></div>' +
        '<div><b>' + aprDone() + '</b><span>practices passed</span></div>' +
      '</div>' +
      '<div class="progressbar" style="margin:10px 0 12px"><i style="width:' + (100 * applStudied() / Math.max(1, applTotal())) + '%"></i></div>' +
      '<div class="two-col">' +
        '<button type="button" class="btn amber" style="width:100%" id="ap-bench">' + I('plug') + ' Load bench</button>' +
        '<button type="button" class="btn ghost" style="width:100%" id="ap-practice">' + I('target') + ' Practice (' + aprList().length + ')</button>' +
      '</div>' +
      '<details class="card ap-basics"><summary><b>Appliance basics: read this first</b></summary>' +
        '<ul class="wl-rules">' + [
          'Current: I = P / (V x pf). Power factor (pf) is 1 for heaters and about 0.8 for motors, which draw extra magnetising current.',
          'Breakers protect the WIRE. 14 AWG = 15 A, 12 AWG = 20 A, 10 AWG = 30 A, 8 AWG = 50 A, 6 AWG = 65 A.',
          'Continuous loads (3 hours or more) must not exceed 80 percent of the breaker, so size for 125 percent of their current.',
          'Kitchen countertop outlets are on 20 A small-appliance circuits. Bathrooms, laundry, outdoors and anywhere near water need GFCI protection.',
          'Big loads (range, dryer, water heater, AC, EV charger) run on 240 V: the same power at half the current.',
          'Long, thin cables waste voltage. Keep voltage drop at or below 3 percent: pick a thicker wire for long runs.',
          'Energy: kWh = watts x hours / 1000. Monthly cost = kWh per day x 30 x your price per kWh.'
        ].map(function (r) { return '<li><span class="ws-ck">' + I('check') + '</span><span>' + esc(r) + '</span></li>'; }).join('') + '</ul>' +
        '<div class="group-label" style="margin:10px 0 6px">Load types</div>' +
        Object.keys(A.KINDS).map(function (k) { var kd = A.KINDS[k]; return '<div class="ap-kind"><b>' + esc(kd.name) + '</b> <span class="tag">pf ' + kd.pf + '</span> <span class="tag">surge x' + kd.surge + '</span><p class="muted">' + esc(kd.how) + '</p></div>'; }).join('') +
      '</details>' +
      '<div class="search-row"><span class="s-ico">' + I('search') + '</span><input id="ap-search" placeholder="Search appliances: kettle, AC, dryer, drill..." value="' + esc(AF.q) + '"></div>' +
      '<div class="pl-chips" id="ap-cats">' + [['all', 'All']].concat(A.CATS.map(function (c) { return [c.id, c.name]; })).map(function (c) {
        return '<button type="button" class="pl-chip' + (AF.cat === c[0] ? ' on' : '') + '" data-acat="' + c[0] + '">' + esc(c[1]) + '</button>';
      }).join('') + '</div>' +
      '<div id="ap-list"></div>' +
      navbar('levels'));
    function list() {
      var q = AF.q.trim().toLowerCase();
      var items = applList().filter(function (a) {
        if (AF.cat !== 'all' && a.cat !== AF.cat) return false;
        return !q || (a.name + ' ' + a.note + ' ' + A.catById(a.cat).name).toLowerCase().indexOf(q) >= 0;
      });
      var shown = items.slice(0, AF.limit);
      $('#ap-list', app).innerHTML = '<div class="group-label">' + items.length + ' appliance' + (items.length === 1 ? '' : 's') + '</div>' +
        '<div class="card-list">' + shown.map(function (a) {
          var done = S.astudied && S.astudied[a.id];
          return '<div class="card ap-row' + (done ? ' done' : '') + '" data-appl="' + a.id + '"><img src="' + a.img + '" alt="" loading="lazy">' +
            '<div style="flex:1;min-width:0"><h4>' + esc(a.name) + (done ? ' <span class="ap-ok">' + I('check') + '</span>' : '') + '</h4>' +
            '<div class="lr-sub"><span class="tag">' + a.watts + ' W</span><span class="tag">' + a.volts + ' V</span><span class="tag">' + Appl.r1(a.amps) + ' A</span><span class="tag">' + a.breaker + ' A breaker</span>' +
            (a.gfci ? '<span class="tag pl-tag-fix">GFCI</span>' : '') + (a.dedicated ? '<span class="tag">Dedicated</span>' : '') + '</div></div>' +
            '<span style="color:var(--muted)">' + I('chevR') + '</span></div>';
        }).join('') + '</div>' +
        (items.length > shown.length ? '<button type="button" class="btn big ghost" id="ap-more">' + I('plus') + ' Show more (' + (items.length - shown.length) + ' left)</button>' : '');
      $all('[data-appl]', app).forEach(function (b) { b.onclick = function () { go('appd', { id: b.getAttribute('data-appl') }); }; });
      var more = $('#ap-more', app); if (more) more.onclick = function () { AF.limit += 40; list(); };
    }
    list();
    var si = $('#ap-search', app);
    si.oninput = function () { AF.q = si.value; AF.limit = 40; list(); };
    $all('[data-acat]', app).forEach(function (b) {
      b.onclick = function () {
        AF.cat = b.getAttribute('data-acat'); AF.limit = 40;
        $all('[data-acat]', app).forEach(function (x) { x.classList.toggle('on', x === b); });
        list();
      };
    });
    $('#ap-bench', app).onclick = function () { go('bench'); };
    $('#ap-practice', app).onclick = function () { go('apractice'); };
  }

  function renderApplDetail(id) {
    var A = Appl, a = A.byId(id) || applList()[0];
    var all = applList(), i = all.indexOf(a), prev = all[i - 1], next = all[i + 1];
    var z = A.impedance(a), kd = A.KINDS[a.kind];
    var answers = {};
    var qs = A.quizFor(a);
    S.astudied = S.astudied || {};
    function row(k, v) { return '<div class="ap-spec"><span>' + esc(k) + '</span><b>' + v + '</b></div>'; }
    var safety = [];
    if (a.gfci) safety.push('Protect it with a GFCI: it is used near water, outdoors or in a wet location.');
    if (a.dedicated) safety.push('Give it its own dedicated circuit so other loads never overload or trip it.');
    if (a.continuous) safety.push('Continuous load: keep it at or below 80 percent of the breaker rating.');
    if (a.kind === 'm' || a.kind === 'c') safety.push('Motor start-up surge is about ' + A.r1(a.surgeAmps) + ' A for a split second; thin extension cords make motors overheat.');
    if (a.amps >= 10 && a.volts === 120 && !a.hardwired) safety.push('At ' + A.r1(a.amps) + ' A, plug it directly into a wall outlet. Never use a light-duty extension cord or a power strip.');
    if (a.kind === 'r' || a.kind === 'h') safety.push('Heating appliance: keep clearance from curtains, paper and bedding, and unplug when not in use.');
    if (a.hardwired) safety.push('Hardwired: lock out the breaker and test dead before opening the connection box.');
    if (a.volts === 240) safety.push('240 V uses a double-pole breaker: both hot legs switch off together.');
    if (!safety.length) safety.push('Low-power appliance: safe on any general-purpose outlet. Replace damaged cords and plugs.');
    h(topbar(a.name, true) +
      '<div class="card ap-head"><img src="' + a.img + '" alt=""><div><div class="wl-title">' + esc(a.name) + '</div>' +
        '<div class="muted" style="font-size:13px">' + esc(A.catById(a.cat).name) + ' . ' + esc(kd.name) + '</div>' +
        '<div class="lr-sub" style="margin-top:6px"><span class="tag">' + a.watts + ' W</span><span class="tag">' + a.volts + ' V</span><span class="tag">' + A.r1(a.amps) + ' A</span>' +
        (S.astudied[a.id] ? '<span class="tag" style="color:var(--good)">' + I('check') + ' Studied</span>' : '') + '</div></div></div>' +
      '<div class="group-label">How it works</div>' +
      '<div class="card"><p style="margin:0 0 6px">' + esc(a.note) + '</p><p class="muted" style="margin:0">' + esc(kd.how) + '</p></div>' +
      '<div class="group-label">Electrical ratings</div>' +
      '<div class="card ap-specs">' +
        row('Rated power', a.watts + ' W') + row('Supply voltage', a.volts + ' V AC, 60 Hz') +
        row('Running current', A.r1(a.amps) + ' A') + row('Power factor', a.pf) +
        row('Apparent power', Math.round(a.va) + ' VA') + row('Start-up surge', A.r1(a.surgeAmps) + ' A') +
        row('Equivalent impedance', A.r1(z.z) + ' ohm (R ' + A.r1(z.R) + ', X ' + A.r1(z.X) + ')') +
      '</div>' +
      '<div class="group-label">The circuit it needs</div>' +
      '<div class="card ap-specs">' +
        row('Breaker', a.breaker + ' A ' + (a.volts === 240 ? 'double-pole' : 'single-pole')) +
        row('Wire (copper)', a.wire + ' AWG' + (a.volts === 240 ? (a.neutral ? ', 4-wire' : ', 3-wire') : '')) +
        row('Receptacle', esc(a.receptacle)) +
        row('Design current', A.r1(a.designAmps) + ' A' + (a.continuous ? ' (125 percent, continuous)' : '')) +
        row('Dedicated circuit', a.dedicated ? 'Yes' : 'No') + row('GFCI protection', a.gfci ? 'Required' : 'Not required') +
      '</div>' +
      '<div class="group-label">Energy and cost</div>' +
      '<div class="card ap-specs" id="ap-energy"></div>' +
      '<div class="group-label">Safety</div>' +
      '<div class="card"><ul class="wl-rules">' + safety.map(function (t) { return '<li><span class="ws-ck">' + I('shield') + '</span><span>' + esc(t) + '</span></li>'; }).join('') + '</ul></div>' +
      '<div class="two-col">' +
        '<button type="button" class="btn amber" style="width:100%" id="ap-try">' + I('plug') + ' Try on the bench</button>' +
        '<button type="button" class="btn ghost" style="width:100%" id="ap-size">' + I('target') + ' Size its circuit</button>' +
      '</div>' +
      '<div class="group-label">Quiz: ' + qs.length + ' questions</div>' +
      '<div id="ap-quiz"></div><div id="ap-fin"></div>' +
      '<div class="row-between" style="margin-top:10px">' +
        (prev ? '<button type="button" class="btn sm ghost" id="ap-prev">' + I('chevL') + ' ' + esc(prev.name) + '</button>' : '<span></span>') +
        (next ? '<button type="button" class="btn sm ghost" id="ap-next">' + esc(next.name) + ' ' + I('chevR') + '</button>' : '<span></span>') +
      '</div>' +
      navbar('levels'));
    function energy() {
      var r = rate();
      $('#ap-energy', app).innerHTML = row('Typical use', a.hours + ' h per day') + row('Energy per day', A.r2(a.kwhDay) + ' kWh') +
        row('Energy per month', A.r1(a.kwhDay * 30) + ' kWh') + row('Cost per hour of use', money(a.watts / 1000 * r)) +
        row('Cost per month', money(A.monthlyCost(a, r))) +
        '<div class="field" style="margin:8px 0 0"><label>Your electricity price per kWh ($)</label><input id="ap-rate" type="number" step="0.01" min="0.01" value="' + r + '"></div>';
      var ri = $('#ap-rate', app);
      ri.onchange = function () { var v = parseFloat(ri.value); if (v > 0) { S.rate = v; kvSet('state', S); energy(); } };
    }
    energy();
    function quiz() {
      var host = $('#ap-quiz', app);
      host.innerHTML = qs.map(function (q, qi) {
        var ans = answers[qi];
        return '<div class="card wl-q"><div class="wl-qt">' + (qi + 1) + '. ' + esc(q.q) + '</div>' +
          q.o.map(function (o, oi) {
            var cls = ans === oi ? (oi === q.a ? ' right' : ' wrong') : '';
            return '<button type="button" class="opt wl-opt' + cls + '" data-aq="' + qi + '" data-ao="' + oi + '">' + esc(o) + '</button>';
          }).join('') +
          (ans != null ? '<div class="wl-why ' + (ans === q.a ? 'ok' : 'bad') + '">' + (ans === q.a ? '<b>Correct.</b> ' : '<b>Not quite.</b> ') + esc(q.why) + '</div>' : '') + '</div>';
      }).join('');
      $all('[data-aq]', host).forEach(function (b) {
        b.onclick = function () {
          var qi = +b.getAttribute('data-aq'), oi = +b.getAttribute('data-ao');
          answers[qi] = oi;
          sfx(oi === qs[qi].a ? 'probe' : 'trip');
          quiz();
          var ok = qs.every(function (q, k) { return answers[k] === q.a; });
          if (ok && !S.astudied[a.id]) { S.astudied[a.id] = true; kvSet('state', S); sfx('win'); toast('Studied: ' + a.name + ' (' + applStudied() + ' / ' + applTotal() + ')', 'trophy'); }
          $('#ap-fin', app).innerHTML = ok ? '<div class="card wl-done"><div class="wl-title" style="color:var(--good)">' + I('trophy') + ' ' + esc(a.name) + ' studied</div>' +
            (next ? '<button type="button" class="btn big amber" id="ap-fin-next">' + I('arrowR') + ' Next: ' + esc(next.name) + '</button>' : '') + '</div>' : '';
          var fn = $('#ap-fin-next', app); if (fn) fn.onclick = function () { go('appd', { id: next.id }); };
        };
      });
    }
    quiz();
    $('#ap-try', app).onclick = function () { go('bench', { appl: a.id }); };
    $('#ap-size', app).onclick = function () { go('ajob', { id: 'size-' + a.id }); };
    var pv = $('#ap-prev', app); if (pv) pv.onclick = function () { screen = { name: 'appd', id: prev.id }; navStack[navStack.length - 1] = screen; render(); };
    var nx = $('#ap-next', app); if (nx) nx.onclick = function () { screen = { name: 'appd', id: next.id }; navStack[navStack.length - 1] = screen; render(); };
  }

  /* ----------------------------- Load bench ------------------------------ */
  function defaultCircuit(v) { return { volts: v || 120, breaker: v === 240 ? 30 : 20, awg: v === 240 ? '10' : '12', length: 50, tripped: false, loads: [] }; }
  function benchSelect(name, val, opts, ci) {
    return '<label class="bn-sel"><span>' + esc(name) + '</span><select data-bn="' + ci + ':' + name + '">' + opts.map(function (o) {
      return '<option value="' + o[0] + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select></label>';
  }
  function benchSetupHTML(c, ci, lock) {
    var A = Appl;
    return '<div class="bn-setup">' +
      (lock && lock.volts ? '' : benchSelect('Voltage', c.volts, [[120, '120 V'], [240, '240 V']], ci)) +
      (lock && lock.breaker ? '' : benchSelect('Breaker', c.breaker, A.BREAKERS.map(function (b) { return [b, b + ' A']; }), ci)) +
      (lock && lock.awg ? '' : benchSelect('Wire', c.awg, A.AWG.map(function (g) { return [g, g + ' AWG (' + A.AMPACITY[g] + ' A)']; }), ci)) +
      (lock && lock.length ? '' : benchSelect('Run', c.length, A.LENGTHS.map(function (l) { return [l, l + ' ft']; }), ci)) +
      '</div>';
  }
  function benchMeterHTML(c, r) {
    var pct = Math.min(1.25, r.loadPct);
    var cls = r.tripped ? 'bad' : r.loadPct > 1 ? 'bad' : r.loadPct > 0.8 ? 'warn' : 'ok';
    var warn = [];
    if (!r.wireOk) warn.push(c.awg + ' AWG is only rated ' + Appl.AMPACITY[c.awg] + ' A: a ' + c.breaker + ' A breaker lets it overheat. Use thicker wire or a smaller breaker.');
    if (r.wireHot) warn.push('Wire carrying more than its rating: insulation is overheating.');
    if (r.drop > Appl.MAX_DROP) warn.push('Voltage drop ' + (r.drop * 100).toFixed(1) + ' percent is above 3 percent: motors run hot and heaters lose power. Use thicker wire or a shorter run.');
    if (!r.tripped && r.loadPct > 0.8 && r.loadPct <= 1) warn.push('Above 80 percent of the breaker: fine briefly, too much for continuous loads.');
    return '<div class="bn-meter ' + cls + '"><div class="row-between"><b>' + (r.tripped ? 'TRIPPED' : r.amps.toFixed(1) + ' A of ' + c.breaker + ' A') + '</b><span>' + (r.tripped ? 'reset the breaker' : Math.round(r.loadPct * 100) + '%') + '</span></div>' +
      '<div class="bn-bar"><i style="width:' + Math.min(100, pct / 1.25 * 100) + '%"></i><em style="left:' + (0.8 / 1.25 * 100) + '%"></em><em class="lim" style="left:' + (1 / 1.25 * 100) + '%"></em></div>' +
      '<div class="bn-read"><span>' + (r.tripped ? 0 : r.watts.toFixed(0)) + ' W</span><span>' + r.vload.toFixed(1) + ' V at the load</span><span>drop ' + (r.drop * 100).toFixed(1) + '%</span></div>' +
      (warn.length ? '<div class="bn-warn">' + warn.map(function (w) { return '<div>' + I('alert') + ' ' + esc(w) + '</div>'; }).join('') + '</div>' : '') + '</div>';
  }
  function benchLoadRow(ld, k, ci, lr, a, opts) {
    var on = lr && lr.running;
    return '<div class="bn-load' + (on ? ' on' : '') + (ld.burned ? ' burned' : '') + '">' +
      '<img src="' + a.img + '" alt="">' +
      '<div class="bn-ld-t"><b>' + esc(a.name) + '</b><span>' + a.watts + ' W . ' + a.volts + ' V' +
        (ld.burned ? ' . BURNED OUT' : on ? ' . ' + lr.amps.toFixed(1) + ' A . ' + lr.watts.toFixed(0) + ' W' + (lr.ratio < 0.9 ? ' (' + Math.round(lr.ratio * 100) + '%)' : '') : ld.on ? ' . no power' : ' . off') + '</span></div>' +
      (ld.burned ? '' : '<button type="button" class="btn sm ' + (ld.on ? 'amber' : 'ghost') + '" data-bl="' + ci + ':' + k + ':t">' + (ld.on ? 'ON' : 'OFF') + '</button>') +
      (opts && opts.noRemove ? '' : '<button type="button" class="btn sm ghost" data-bl="' + ci + ':' + k + ':x" aria-label="Remove">' + I('x') + '</button>') + '</div>';
  }
  function applPickerHTML(ci, q) {
    var A = Appl;
    q = (q || '').toLowerCase();
    var items = applList().filter(function (a) { return !q || a.name.toLowerCase().indexOf(q) >= 0 || A.catById(a.cat).name.toLowerCase().indexOf(q) >= 0; }).slice(0, 60);
    return '<div class="bn-pick"><div class="search-row" style="margin:6px 0"><span class="s-ico">' + I('search') + '</span><input id="bn-pq" placeholder="Search 160 appliances" value="' + esc(q) + '"></div>' +
      '<div class="bn-pick-list">' + items.map(function (a) {
        return '<button type="button" class="bn-pick-it" data-bp="' + ci + ':' + a.id + '"><img src="' + a.img + '" alt="" loading="lazy"><span><b>' + esc(a.name) + '</b><small>' + a.watts + ' W . ' + a.volts + ' V . ' + A.r1(a.amps) + ' A</small></span></button>';
      }).join('') + '</div></div>';
  }
  // Shared interactive bench used by the Load Bench and by practice challenges.
  function mountBench(host, model, opts) {
    opts = opts || {};
    var ui = { pick: -1, pq: '' };
    function toggleLoad(c, k) {
      var ld = c.loads[k], a = Appl.byId(ld.id);
      if (!ld.on && a.volts < c.volts) { ld.burned = true; ld.on = false; sfx('trip'); toast(a.name + ' is a ' + a.volts + ' V appliance: on ' + c.volts + ' V it got 4 times its power and BURNED OUT.', 'alert'); return; }
      ld.on = !ld.on;
      sfx('click');
      if (ld.on && a.surge >= 3) toast('Start-up surge: about ' + Appl.r1(a.surgeAmps) + ' A for a split second while the motor gets going.', 'bolt');
      if (ld.on && a.volts > c.volts) toast(a.name + ' needs ' + a.volts + ' V. On ' + c.volts + ' V it only gets a quarter of its power.', 'info');
    }
    function draw() {
      var res = Appl.simulateBench(model.circuits);
      res.circuits.forEach(function (r, ci) {
        if (r.tripNow) { model.circuits[ci].tripped = true; sfx('trip'); toast('Circuit ' + 'AB'[ci] + ' breaker TRIPPED at ' + r.faultAmps.toFixed(1) + ' A (rated ' + model.circuits[ci].breaker + ' A). Switch something off, then reset.', 'alert'); }
      });
      if (res.circuits.some(function (r) { return r.tripNow; })) res = Appl.simulateBench(model.circuits);
      var r0 = rate();
      host.innerHTML = '<div class="bn-sum"><span class="ws-chip">' + I('bolt') + (res.totalWatts / 1000).toFixed(2) + ' kW</span><span class="ws-chip">' + I('current') + res.totalAmps.toFixed(1) + ' A</span><span class="ws-chip">' + I('clock') + money(res.totalWatts / 1000 * r0) + ' per hour</span></div>' +
        model.circuits.map(function (c, ci) {
          var r = res.circuits[ci];
          return '<div class="card bn-circ' + (c.tripped ? ' tripped' : '') + '">' +
            '<div class="bn-head"><img src="' + (c.tripped ? '/img/parts/breaker_off.jpg' : '/img/parts/breaker.jpg') + '" alt="" data-bn-reset="' + ci + '">' +
            '<div style="flex:1"><b>' + (model.circuits.length > 1 ? 'Circuit ' + 'AB'[ci] : 'Branch circuit') + '</b><div class="muted" style="font-size:12.5px">' + c.volts + ' V . ' + c.breaker + ' A ' + (c.volts === 240 ? 'double-pole' : 'single-pole') + ' . ' + c.awg + ' AWG . ' + c.length + ' ft</div></div>' +
            (c.tripped ? '<button type="button" class="btn sm amber" data-bn-reset="' + ci + '">' + I('refresh') + ' Reset</button>' : '') +
            (!opts.fixed && model.circuits.length > 1 ? '<button type="button" class="btn sm ghost" data-bn-del="' + ci + '" aria-label="Remove circuit">' + I('x') + '</button>' : '') + '</div>' +
            (opts.fixed ? '' : benchSetupHTML(c, ci, opts.lock)) +
            benchMeterHTML(c, r) +
            '<div class="bn-loads">' + (c.loads.length ? c.loads.map(function (ld, k) { return benchLoadRow(ld, k, ci, r.loads[k], Appl.byId(ld.id), opts); }).join('') : '<div class="muted" style="padding:6px 2px">No appliances plugged in.</div>') + '</div>' +
            (opts.noAdd ? '' : (ui.pick === ci ? applPickerHTML(ci, ui.pq) : '<button type="button" class="btn sm ghost" data-bn-add="' + ci + '">' + I('plus') + ' Plug in an appliance</button>')) +
            (opts.extra ? opts.extra(c, ci, r) : '') +
            '</div>';
        }).join('') +
        (!opts.fixed && model.circuits.length < 2 ? '<button type="button" class="btn big ghost" id="bn-add-circ">' + I('plus') + ' Add a second circuit</button>' : '');
      bind();
      if (opts.onChange) opts.onChange(res);
    }
    function bind() {
      $all('[data-bn]', host).forEach(function (el) {
        el.onchange = function () {
          var p = el.getAttribute('data-bn').split(':'), c = model.circuits[+p[0]];
          var key = { Voltage: 'volts', Breaker: 'breaker', Wire: 'awg', Run: 'length' }[p[1]];
          c[key] = key === 'awg' ? el.value : +el.value;
          c.tripped = false; sfx('click'); save(); draw();
        };
      });
      $all('[data-bl]', host).forEach(function (el) {
        el.onclick = function () {
          var p = el.getAttribute('data-bl').split(':'), c = model.circuits[+p[0]], k = +p[1];
          if (p[2] === 'x') c.loads.splice(k, 1); else toggleLoad(c, k);
          save(); draw();
        };
      });
      $all('[data-bn-reset]', host).forEach(function (el) {
        el.onclick = function () {
          var c = model.circuits[+el.getAttribute('data-bn-reset')];
          if (!c.tripped) { toast('Breaker is ON. It trips by itself on overload.', 'info'); return; }
          c.tripped = false; sfx('click'); toast('Breaker reset.', 'refresh'); save(); draw();
        };
      });
      $all('[data-bn-del]', host).forEach(function (el) { el.onclick = function () { model.circuits.splice(+el.getAttribute('data-bn-del'), 1); save(); draw(); }; });
      $all('[data-bn-add]', host).forEach(function (el) { el.onclick = function () { ui.pick = +el.getAttribute('data-bn-add'); ui.pq = ''; draw(); }; });
      $all('[data-bp]', host).forEach(function (el) {
        el.onclick = function () {
          var p = el.getAttribute('data-bp').split(':');
          model.circuits[+p[0]].loads.push({ id: p[1], on: false });
          ui.pick = -1; sfx('click'); save(); draw();
        };
      });
      var pq = $('#bn-pq', host);
      if (pq) { pq.oninput = function () { ui.pq = pq.value; var l = $('.bn-pick', host); var tmp = document.createElement('div'); tmp.innerHTML = applPickerHTML(ui.pick, ui.pq); l.querySelector('.bn-pick-list').innerHTML = tmp.querySelector('.bn-pick-list').innerHTML; bind(); }; }
      var ac = $('#bn-add-circ', host); if (ac) ac.onclick = function () { model.circuits.push(defaultCircuit(120)); save(); draw(); };
    }
    function save() { if (opts.onSave) opts.onSave(model); }
    draw();
    return { redraw: draw, model: model };
  }
  function renderBench(preset) {
    S.bench = S.bench && S.bench.circuits && S.bench.circuits.length ? S.bench : { circuits: [defaultCircuit(120)] };
    if (preset) {
      var a = Appl.byId(preset);
      if (a) {
        var c = defaultCircuit(a.volts); c.breaker = a.breaker; c.awg = Appl.recommendWire(a, 50); c.loads = [{ id: a.id, on: false }];
        S.bench = { circuits: [c] };
      }
    }
    h(topbar('Load Bench', true) +
      '<div class="screen-title">Load bench</div>' +
      '<div class="screen-sub">Plug real appliances into a branch circuit and switch them on. The MNA solver computes every amp: breakers trip on overload, long thin cables drop voltage, motors surge on start-up and 240 V appliances starve on 120 V.</div>' +
      '<div id="bn-host"></div>' +
      '<div class="tip"><b>Try:</b> a kettle, a toaster and a microwave on one 20 A kitchen circuit. Then split them across two circuits. Or run a 1500 W heater through 150 ft of 14 AWG and watch the voltage drop.</div>' +
      '<div class="two-col" style="margin-top:8px"><button type="button" class="btn ghost" style="width:100%" id="bn-clear">' + I('trash') + ' Clear bench</button><button type="button" class="btn ghost" style="width:100%" id="bn-guide">' + I('book') + ' Appliance guide</button></div>' +
      navbar('tools'));
    mountBench($('#bn-host', app), S.bench, { onSave: function () { kvSet('state', S); } });
    $('#bn-clear', app).onclick = function () { S.bench = { circuits: [defaultCircuit(120)] }; kvSet('state', S); renderBench(); };
    $('#bn-guide', app).onclick = function () { go('appl'); };
  }

  /* ------------------------------ practice ------------------------------- */
  var APF = { type: 'all', limit: 30 };
  var APT = { size: ['Size the circuit', 'target'], trip: ['Will it trip?', 'alert'], split: ['Split the load', 'layers'] };
  function renderApplPractice() {
    var list = aprList().filter(function (p) { return APF.type === 'all' || p.type === APF.type; });
    var shown = list.slice(0, APF.limit);
    h(topbar('Appliance Practice', true) +
      '<div class="screen-title">Appliance practice</div>' +
      '<div class="screen-sub">' + aprList().length + ' hands-on challenges on the live load bench: size the circuit for every appliance, predict which combinations trip a breaker, and split loads across two circuits.</div>' +
      '<div class="pl-stats" style="grid-template-columns:repeat(3,1fr)"><div><b>' + aprDone() + '</b><span>passed</span></div><div><b>' + aprStars() + '</b><span>stars</span></div><div><b>' + aprList().length + '</b><span>challenges</span></div></div>' +
      '<div class="progressbar" style="margin:10px 0 12px"><i style="width:' + (100 * aprDone() / Math.max(1, aprList().length)) + '%"></i></div>' +
      '<button type="button" class="btn big amber" id="apr-random">' + I('target') + ' Random unfinished challenge</button>' +
      '<div class="pl-chips">' + [['all', 'All']].concat(Object.keys(APT).map(function (k) { return [k, APT[k][0] + ' (' + aprList().filter(function (p) { return p.type === k; }).length + ')']; })).map(function (t) {
        return '<button type="button" class="pl-chip' + (APF.type === t[0] ? ' on' : '') + '" data-apt="' + t[0] + '">' + esc(t[1]) + '</button>';
      }).join('') + '</div>' +
      '<div class="group-label">' + list.length + ' challenges</div>' +
      '<div class="card-list">' + shown.map(function (p) {
        var st = (S.astars && S.astars[p.id]) || 0, a = Appl.byId(p.appl[0]), stars = '';
        for (var i = 0; i < 3; i++) stars += '<span class="ws-mini-star' + (i < st ? ' on' : '') + '">' + I(i < st ? 'starFill' : 'star') + '</span>';
        return '<div class="card ap-row' + (st ? ' done' : '') + '" data-apj="' + p.id + '"><img src="' + a.img + '" alt="" loading="lazy">' +
          '<div style="flex:1;min-width:0"><h4>' + esc(p.title) + '</h4><div class="lr-sub"><span class="tag">' + esc(APT[p.type][0]) + '</span><span class="tag">' + esc(p.level) + '</span><span class="ws-mini-stars">' + stars + '</span></div></div>' +
          '<span style="color:var(--muted)">' + I('chevR') + '</span></div>';
      }).join('') + '</div>' +
      (list.length > shown.length ? '<button type="button" class="btn big ghost" id="apr-more">' + I('plus') + ' Show more (' + (list.length - shown.length) + ' left)</button>' : '') +
      navbar('workshop'));
    $all('[data-apt]', app).forEach(function (b) { b.onclick = function () { APF.type = b.getAttribute('data-apt'); APF.limit = 30; renderApplPractice(); }; });
    $all('[data-apj]', app).forEach(function (b) { b.onclick = function () { go('ajob', { id: b.getAttribute('data-apj') }); }; });
    var m = $('#apr-more', app); if (m) m.onclick = function () { APF.limit += 30; renderApplPractice(); };
    $('#apr-random', app).onclick = function () {
      var pool = list.filter(function (p) { return !(S.astars && S.astars[p.id] > 0); });
      if (!pool.length) pool = list;
      go('ajob', { id: pool[Math.floor(Math.random() * pool.length)].id });
    };
  }
  function renderApplJob(id) {
    var p = Appl.practiceById(id) || aprList()[0];
    var all = aprList(), next = all[all.indexOf(p) + 1];
    S.astars = S.astars || {};
    var best = S.astars[p.id] || 0;
    var a0 = Appl.byId(p.appl[0]);
    h(topbar(APT[p.type][0] + ' ' + p.n + ' / ' + all.length, true) +
      '<div class="card ap-head"><img src="' + a0.img + '" alt=""><div><div class="wl-title">' + esc(p.title) + '</div><div class="muted" style="font-size:13px">' + esc(p.level) + (best ? ' . best ' + best + ' / 3 stars' : '') + '</div></div></div>' +
      '<div class="card"><p style="margin:0">' + esc(p.brief) + '</p></div>' +
      '<div id="aj-host"></div><div id="aj-report"></div><div id="aj-next"></div>' +
      navbar('workshop'));
    function award(stars, msg) {
      if (stars > (S.astars[p.id] || 0)) S.astars[p.id] = stars;
      kvSet('state', S);
      if (stars) { sfx('win'); toast(msg + ' ' + stars + ' / 3 stars', 'trophy'); }
      if (stars && next) {
        $('#aj-next', app).innerHTML = '<button type="button" class="btn big amber" id="aj-next-btn">' + I('arrowR') + ' Next challenge</button>';
        $('#aj-next-btn', app).onclick = function () { go('ajob', { id: next.id }); };
      }
    }
    function starsHTML(n) { var s = ''; for (var i = 0; i < 3; i++) s += '<span class="ws-star ' + (i < n ? 'on' : '') + '">' + I(i < n ? 'starFill' : 'star') + '</span>'; return '<div class="ws-stars">' + s + '</div>'; }
    var host = $('#aj-host', app);
    if (p.type === 'size') {
      var model = { circuits: [{ volts: 120, breaker: 15, awg: '14', length: p.length, tripped: false, loads: [{ id: a0.id, on: false }] }] };
      var tries = 0;
      var sb = mountBench(host, model, {
        noAdd: true, noRemove: true, lock: { length: true },
        extra: function () {
          return '<div class="ap-specs" style="margin-top:8px">' +
            '<div class="ap-spec"><span>Cable run</span><b>' + p.length + ' ft (fixed by the job)</b></div>' +
            '<div class="ap-spec"><span>Appliance</span><b>' + a0.watts + ' W . ' + a0.volts + ' V . pf ' + a0.pf + (a0.continuous ? ' . continuous' : '') + '</b></div></div>' +
            '<button type="button" class="btn big amber" id="aj-test">' + I('power') + ' Energise and inspect</button>' +
            '<button type="button" class="btn sm ghost" id="aj-ans">' + I('eye') + ' Show the answer</button>';
        },
        onChange: function () {
          $('#aj-test', app).onclick = function () {
            tries++;
            var c = model.circuits[0];
            var g = Appl.gradeSize(p, { volts: c.volts, breaker: c.breaker, awg: c.awg });
            c.tripped = false;
            c.loads[0].burned = false;
            c.loads[0].on = a0.volts >= c.volts;
            $('#aj-report', app).innerHTML = '<div class="card ws-report ' + (g.pass ? 'pass' : 'fail') + '"><div class="row-between"><div class="ws-rep-title">' + (g.pass ? 'Circuit PASSED' : 'Circuit FAILED') + '</div>' + starsHTML(g.stars) + '</div>' +
              '<div class="muted" style="font-size:13px">' + (g.pass ? (g.exact ? 'Exactly the right size: safe and economical.' : 'Safe, but bigger than needed: the smallest correct breaker and wire earn 3 stars.') : 'Fix the items marked below.') + '</div>' +
              '<ul class="ws-list">' + g.items.map(function (it) { return '<li class="' + (it.ok ? 'ok' : 'bad') + '"><span class="ws-ck">' + I(it.ok ? 'check' : 'x') + '</span><div><b>' + esc(it.title) + '</b>' + (it.detail ? '<small>' + esc(it.detail) + '</small>' : '') + '</div></li>'; }).join('') + '</ul></div>';
            sfx(g.pass ? 'probe' : 'trip');
            if (g.pass) award(g.stars, 'Circuit passed:');
            sb.redraw();
          };
          $('#aj-ans', app).onclick = function () {
            toast('Answer: ' + p.answer.volts + ' V, ' + p.answer.breaker + ' A breaker, ' + p.answer.awg + ' AWG for ' + p.length + ' ft.', 'eye');
          };
        }
      });
    } else if (p.type === 'trip') {
      var predicted = null, firstTry = true;
      var mdl = { circuits: [{ volts: 120, breaker: p.breaker, awg: p.awg, length: p.length, tripped: false, loads: p.appl.map(function (i) { return { id: i, on: false }; }) }] };
      var bench = null;
      function predictUI() {
        $('#aj-report', app).innerHTML = predicted == null ?
          '<div class="card"><b>Your prediction</b><p class="muted" style="margin:4px 0 8px">Add up the currents and compare them with the breaker.</p><div class="two-col"><button type="button" class="btn ghost" style="width:100%" id="aj-hold">' + I('check') + ' It will HOLD</button><button type="button" class="btn ghost" style="width:100%" id="aj-trip">' + I('zap') + ' It will TRIP</button></div></div>' :
          '<div class="card"><b>You predicted: ' + (predicted ? 'TRIP' : 'HOLD') + '</b><p class="muted" style="margin:4px 0 8px">Now switch every appliance ON (or use the button) and watch the breaker.</p><button type="button" class="btn big amber" id="aj-allon">' + I('power') + ' Switch everything on</button></div>';
        var hb = $('#aj-hold', app), tb = $('#aj-trip', app), ab = $('#aj-allon', app);
        if (hb) hb.onclick = function () { predicted = false; predictUI(); };
        if (tb) tb.onclick = function () { predicted = true; predictUI(); };
        if (ab) ab.onclick = function () { mdl.circuits[0].loads.forEach(function (l) { l.on = true; }); bench.redraw(); };
      }
      bench = mountBench(host, mdl, {
        fixed: true, noAdd: true, noRemove: true,
        onChange: function (res) {
          var allOn = mdl.circuits[0].loads.every(function (l) { return l.on; });
          if (predicted == null && mdl.circuits[0].loads.some(function (l) { return l.on; })) {
            mdl.circuits[0].loads.forEach(function (l) { l.on = false; });
            mdl.circuits[0].tripped = false;
            toast('Make your prediction first: HOLD or TRIP.', 'info');
            if (bench) bench.redraw();
            return;
          }
          if (predicted != null && allOn) {
            var c = res.circuits[0], tripped = mdl.circuits[0].tripped;
            var ok = tripped === predicted;
            var tot = mdl.circuits[0].loads.reduce(function (s, l) { return s + Appl.byId(l.id).amps; }, 0);
            var stars = ok ? (firstTry ? 3 : 1) : 0;
            $('#aj-report', app).innerHTML = '<div class="card ws-report ' + (ok ? 'pass' : 'fail') + '"><div class="row-between"><div class="ws-rep-title">' + (ok ? 'Correct prediction' : 'Wrong prediction') + '</div>' + starsHTML(stars) + '</div>' +
              '<p class="muted" style="margin:6px 0">Total current ' + tot.toFixed(1) + ' A on a ' + p.breaker + ' A breaker: it ' + (tripped ? 'TRIPS' : 'HOLDS') + '. ' + mdl.circuits[0].loads.map(function (l) { var a = Appl.byId(l.id); return a.name + ' ' + Appl.r1(a.amps) + ' A'; }).join(' + ') + '.</p>' +
              (ok ? '' : '<button type="button" class="btn sm ghost" id="aj-retry">' + I('refresh') + ' Try again</button>') + '</div>';
            if (ok) award(stars, 'Correct:');
            var rt = $('#aj-retry', app); if (rt) rt.onclick = function () { firstTry = false; predicted = null; mdl.circuits[0].tripped = false; mdl.circuits[0].loads.forEach(function (l) { l.on = false; }); bench.redraw(); predictUI(); };
          }
        }
      });
      predictUI();
    } else {
      var assign = p.appl.map(function () { return 0; });
      var md = { circuits: [defaultCircuit(120), defaultCircuit(120)] };
      md.circuits.forEach(function (c) { c.length = p.length; c.breaker = 20; c.awg = '12'; });
      function rebuild() {
        md.circuits.forEach(function (c) { c.loads = []; c.tripped = false; });
        p.appl.forEach(function (id, i) { md.circuits[assign[i]].loads.push({ id: id, on: false }); });
      }
      rebuild();
      var bn = mountBench(host, md, {
        fixed: true, noAdd: true, noRemove: true,
        onChange: function () {}
      });
      function planUI() {
        $('#aj-report', app).innerHTML = '<div class="card"><b>Plan: tap A or B for each appliance</b>' +
          p.appl.map(function (id, i) {
            var a = Appl.byId(id);
            return '<div class="aj-assign"><img src="' + a.img + '" alt=""><span><b>' + esc(a.name) + '</b><small>' + Appl.r1(a.amps) + ' A</small></span>' +
              '<button type="button" class="btn sm ' + (assign[i] === 0 ? 'amber' : 'ghost') + '" data-as="' + i + ':0">A</button><button type="button" class="btn sm ' + (assign[i] === 1 ? 'amber' : 'ghost') + '" data-as="' + i + ':1">B</button></div>';
          }).join('') +
          '<button type="button" class="btn big amber" id="aj-run">' + I('power') + ' Run everything</button></div><div id="aj-res"></div>';
        $all('[data-as]', app).forEach(function (b) { b.onclick = function () { var v = b.getAttribute('data-as').split(':'); assign[+v[0]] = +v[1]; rebuild(); bn.redraw(); planUI(); }; });
        $('#aj-run', app).onclick = function () {
          rebuild();
          md.circuits.forEach(function (c) { c.loads.forEach(function (l) { l.on = true; }); });
          bn.redraw();
          var res = Appl.simulateBench(md.circuits);
          var tripped = md.circuits.some(function (c) { return c.tripped; });
          var tots = md.circuits.map(function (c) { return c.loads.reduce(function (s, l) { return s + Appl.byId(l.id).amps; }, 0); });
          var mx = Math.max(tots[0], tots[1]);
          var stars = tripped ? 0 : (mx <= Math.max(16, p.answer.maxAmps + 0.01) ? 3 : 2);
          $('#aj-res', app).innerHTML = '<div class="card ws-report ' + (tripped ? 'fail' : 'pass') + '"><div class="row-between"><div class="ws-rep-title">' + (tripped ? 'A breaker TRIPPED' : 'Both circuits hold') + '</div>' + starsHTML(stars) + '</div>' +
            '<p class="muted" style="margin:6px 0">Circuit A ' + tots[0].toFixed(1) + ' A, circuit B ' + tots[1].toFixed(1) + ' A (each 20 A). ' + (tripped ? 'Move a big load to the other circuit and try again.' : stars === 3 ? 'Well balanced.' : 'Works, but balance them better to keep both under 16 A.') + '</p></div>';
          if (!tripped) award(stars, 'Load split:');
        };
      }
      planUI();
    }
  }

  /* ======================= ENERGY & SOLAR DESIGNER ====================== */
  var En = window.ElecEnergy;
  function enChal() { return (En && En.CHALLENGES) || []; }
  function enDone() { return enChal().filter(function (c) { return S.estars && S.estars[c.id] > 0; }).length; }
  function enStars() { return enChal().reduce(function (s, c) { return s + ((S.estars && S.estars[c.id]) || 0); }, 0); }
  function kw(w) { return w >= 1000 ? (w / 1000).toFixed(w >= 10000 ? 0 : 1) + ' kW' : Math.round(w) + ' W'; }
  function kwh(wh) { return wh >= 1000 ? (wh / 1000).toFixed(wh >= 10000 ? 0 : 1) + ' kWh' : Math.round(wh) + ' Wh'; }
  function enSave() { kvSet('state', S); }
  function enHome() { if (!S.home || !S.home.rooms) S.home = En.defaultHome(); return S.home; }
  function enSolar() {
    if (!S.solar || !S.solar.items) S.solar = { preset: 'family', items: En.presetItems('family'), opts: { mode: 'backup', gridHours: 8, autonomy: 1, chem: 'lfp', psh: 4.8, generator: false } };
    return S.solar;
  }
  function enPickerHTML(key, q) {
    q = (q || '').toLowerCase();
    var items = applList().filter(function (a) { return !q || a.name.toLowerCase().indexOf(q) >= 0 || Appl.catById(a.cat).name.toLowerCase().indexOf(q) >= 0; }).slice(0, 50);
    return '<div class="bn-pick"><div class="search-row" style="margin:6px 0"><span class="s-ico">' + I('search') + '</span><input class="en-pq" data-enq="' + key + '" placeholder="Search 160 appliances" value="' + esc(q) + '"></div>' +
      '<div class="bn-pick-list">' + items.map(function (a) {
        return '<button type="button" class="bn-pick-it" data-enp="' + key + ':' + a.id + '"><img src="' + a.img + '" alt="" loading="lazy"><span><b>' + esc(a.name) + '</b><small>' + a.watts + ' W . ' + a.volts + ' V . ' + a.hours + ' h a day typical</small></span></button>';
      }).join('') + '</div></div>';
  }
  // One editable appliance row: qty and hours steppers.
  function enItemRow(it, key, k) {
    var a = Appl.byId(it.id); if (!a) return '';
    return '<div class="en-item"><img src="' + a.img + '" alt=""><div class="en-it-t"><b>' + esc(a.name) + '</b><span>' + a.watts + ' W . ' + kwh(a.watts * it.qty * it.hours) + ' a day</span></div>' +
      '<div class="en-step"><button type="button" class="btn sm ghost" data-ens="' + key + ':' + k + ':qty:-1" aria-label="Fewer">' + I('chevL') + '</button><span><b>' + it.qty + '</b><small>qty</small></span><button type="button" class="btn sm ghost" data-ens="' + key + ':' + k + ':qty:1" aria-label="More">' + I('chevR') + '</button></div>' +
      '<div class="en-step"><button type="button" class="btn sm ghost" data-ens="' + key + ':' + k + ':hours:-1" aria-label="Fewer hours">' + I('chevL') + '</button><span><b>' + (it.hours < 1 ? it.hours.toFixed(2).replace(/0$/, '') : it.hours) + '</b><small>h/day</small></span><button type="button" class="btn sm ghost" data-ens="' + key + ':' + k + ':hours:1" aria-label="More hours">' + I('chevR') + '</button></div>' +
      '<button type="button" class="btn sm ghost" data-ens="' + key + ':' + k + ':del:0" aria-label="Remove">' + I('x') + '</button></div>';
  }
  function stepHours(h, d) {
    var steps = [0.05, 0.1, 0.2, 0.25, 0.3, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24];
    var i = 0; while (i < steps.length - 1 && steps[i] < h - 1e-9) i++;
    if (steps[i] > h + 1e-9 && d < 0) return steps[Math.max(0, i - 1)];
    return steps[Math.max(0, Math.min(steps.length - 1, i + d))];
  }
  function bindItemEditor(host, lists, onChange) {
    $all('[data-ens]', host).forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute('data-ens').split(':'), list = lists(p[0]), k = +p[1], it = list[k];
        if (!it) return;
        if (p[2] === 'del') list.splice(k, 1);
        else if (p[2] === 'qty') it.qty = Math.max(1, Math.min(50, it.qty + +p[3]));
        else it.hours = stepHours(it.hours, +p[3]);
        sfx('click'); onChange();
      };
    });
    $all('[data-enp]', host).forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute('data-enp').split(':'), a = Appl.byId(p[1]);
        lists(p[0]).push({ id: a.id, qty: 1, hours: a.hours });
        sfx('click'); onChange('picked');
      };
    });
  }

  function renderEnergyHub() {
    h(topbar('Energy and Solar', true) +
      '<div class="screen-title">Energy and solar designer</div>' +
      '<div class="screen-sub">Plan a whole house from real appliances, size its electrical service and panel, then design a solar and battery backup system and watch it run hour by hour through a day of power cuts.</div>' +
      '<div class="en-hero"><img src="' + En.IMG.panel + '" alt=""><img src="' + En.IMG.mppt + '" alt=""><img src="' + En.IMG.battery + '" alt=""><img src="' + En.IMG.inverter + '" alt=""></div>' +
      '<div class="card level-card" id="en-go-home"><div class="lc-ico">' + I('home') + '</div><div style="flex:1"><h3>Home load planner</h3><p>Rooms and appliances, NEC demand load, service size, panel schedule balanced across both legs, monthly kWh and bill.</p></div>' + I('chevR') + '</div>' +
      '<div class="card level-card" id="en-go-solar"><div class="lc-ico">' + I('sun') + '</div><div style="flex:1"><h3>Solar and backup designer</h3><p>Inverter, battery bank, panels and charge controller, generator comparison and a live 24-hour simulation with grid outages.</p></div>' + I('chevR') + '</div>' +
      '<div class="card level-card" id="en-go-chal"><div class="lc-ico">' + I('target') + '</div><div style="flex:1"><h3>Design challenges</h3><p>' + enChal().length + ' jobs: solar systems for Liberian homes and shops, service sizing and generator sizing (' + enDone() + ' passed, ' + enStars() + ' stars).</p></div>' + I('chevR') + '</div>' +
      '<div class="tip"><b>Did you know?</b> Monrovia gets about 4.8 peak sun hours a day on average: a 400 W panel makes roughly 1.5 kWh a day after real-world losses.</div>' +
      navbar('tools'));
    $('#en-go-home', app).onclick = function () { go('homeplan'); };
    $('#en-go-solar', app).onclick = function () { go('solar'); };
    $('#en-go-chal', app).onclick = function () { go('echal'); };
  }

  /* ---------------------------- Home load planner ------------------------ */
  var HP = { pick: '', pq: '', open: {} };
  function renderHomePlan() {
    var home = enHome();
    h(topbar('Home Load Planner', true) +
      '<div class="screen-title">Home load planner</div>' +
      '<div class="screen-sub">Add rooms and the appliances in them. ElecSim works out the dwelling demand load (NEC 220.82 optional method), the main service, a full panel schedule and your monthly bill.</div>' +
      '<div class="card"><div class="field" style="margin:0"><label>Floor area (square feet)</label><input id="hp-area" type="number" min="200" max="10000" step="50" value="' + home.area + '"></div></div>' +
      '<div id="hp-rooms"></div>' +
      '<div class="group-label">Add a room</div><div class="pl-chips">' + En.ROOM_TYPES.map(function (t) { return '<button type="button" class="pl-chip" data-hp-add="' + t.id + '">' + I('plus') + ' ' + esc(t.name) + '</button>'; }).join('') + '</div>' +
      '<div id="hp-out"></div>' +
      navbar('tools'));
    function rooms() {
      $('#hp-rooms', app).innerHTML = home.rooms.map(function (rm, ri) {
        var wh = rm.items.reduce(function (s, it) { var a = Appl.byId(it.id); return s + (a ? a.watts * it.qty * it.hours : 0); }, 0);
        var open = HP.open[rm.id];
        return '<div class="card en-room"><div class="row-between en-room-h" data-hp-tog="' + rm.id + '"><div><b>' + esc(rm.name) + '</b><div class="muted" style="font-size:12.5px">' + rm.items.length + ' appliances . ' + kwh(wh) + ' a day</div></div>' +
          '<div style="display:flex;gap:6px"><button type="button" class="btn sm ghost" data-hp-del="' + ri + '" aria-label="Remove room">' + I('trash') + '</button><span class="en-chev' + (open ? ' open' : '') + '">' + I('chevR') + '</span></div></div>' +
          (open ? '<div class="en-items">' + rm.items.map(function (it, k) { return enItemRow(it, 'r' + ri, k); }).join('') + '</div>' +
            (HP.pick === 'r' + ri ? enPickerHTML('r' + ri, HP.pq) : '<button type="button" class="btn sm ghost" data-hp-pick="r' + ri + '">' + I('plus') + ' Add an appliance</button>') : '') +
          '</div>';
      }).join('');
      var host = $('#hp-rooms', app);
      bindItemEditor(host, function (key) { return home.rooms[+key.slice(1)].items; }, function (why) { if (why === 'picked') HP.pick = ''; enSave(); rooms(); out(); });
      $all('[data-hp-tog]', host).forEach(function (el) { el.onclick = function (e) { if (e && e.target && e.target.closest && e.target.closest('[data-hp-del]')) return; var id = el.getAttribute('data-hp-tog'); HP.open[id] = !HP.open[id]; rooms(); }; });
      $all('[data-hp-del]', host).forEach(function (b) { b.onclick = function (e) { if (e && e.stopPropagation) e.stopPropagation(); home.rooms.splice(+b.getAttribute('data-hp-del'), 1); enSave(); rooms(); out(); }; });
      $all('[data-hp-pick]', host).forEach(function (b) { b.onclick = function () { HP.pick = b.getAttribute('data-hp-pick'); HP.pq = ''; rooms(); }; });
      var pq = $('.en-pq', host); if (pq) pq.oninput = function () { HP.pq = pq.value; var l = pq.closest ? pq.closest('.bn-pick') : null; var tmp = document.createElement('div'); tmp.innerHTML = enPickerHTML(HP.pick, HP.pq); if (l) { l.querySelector('.bn-pick-list').innerHTML = tmp.querySelector('.bn-pick-list').innerHTML; bindItemEditor(host, function (key) { return home.rooms[+key.slice(1)].items; }, function () { HP.pick = ''; enSave(); rooms(); out(); }); } };
    }
    function out() {
      var L = En.homeLoad(home), P = L.panel, r = rate();
      var top = L.profile.detail.slice().sort(function (a, b) { return b.wh - a.wh; }).slice(0, 6);
      var maxWh = top.length ? top[0].wh : 1;
      $('#hp-out', app).innerHTML =
        '<div class="group-label">Service</div>' +
        '<div class="card en-service"><img src="' + En.IMG.loadcenter + '" alt=""><div><div class="en-big">' + L.service + ' A</div><div class="muted">120/240 V single-phase service</div>' +
          '<div class="lr-sub" style="margin-top:6px"><span class="tag">' + kw(L.demandVA).replace('W', 'VA') + ' demand</span><span class="tag">' + En.r1(L.amps) + ' A calculated</span><span class="tag">' + esc(L.serviceWire) + '</span><span class="tag">' + P.panelSpaces + '-space panel</span></div></div></div>' +
        '<details class="card"><summary><b>Demand load calculation (NEC 220.82)</b></summary><div class="ap-specs" style="padding:4px 0">' +
          L.lines.map(function (l) { return '<div class="ap-spec"><span>' + esc(l.name) + '</span><b>' + Math.round(l.va) + ' VA</b></div>'; }).join('') +
          '<div class="ap-spec"><span>Subtotal general load</span><b>' + Math.round(L.subtotal) + ' VA</b></div>' +
          '<div class="ap-spec"><span>First 10 000 VA at 100 percent</span><b>' + Math.round(L.first10k) + ' VA</b></div>' +
          '<div class="ap-spec"><span>Remainder ' + Math.round(L.rest) + ' VA at 40 percent</span><b>' + Math.round(L.restAt40) + ' VA</b></div>' +
          '<div class="ap-spec"><span>' + esc(L.hvac.name) + '</span><b>' + Math.round(L.hvac.va) + ' VA</b></div>' +
          '<div class="ap-spec"><span><b>Demand load</b></span><b>' + Math.round(L.demandVA) + ' VA / 240 V = ' + En.r1(L.amps) + ' A</b></div>' +
          '<p class="note">One-family dwellings need at least a 100 A service. The next standard size at or above the calculated current is chosen.</p></div></details>' +
        '<div class="group-label">Panel schedule (' + P.circuits.length + ' circuits, ' + P.spaces + ' spaces)</div>' +
        '<div class="card en-legs"><div class="row-between"><span>Leg A <b>' + En.r1(P.legAmps.A) + ' A</b></span><span>Leg B <b>' + En.r1(P.legAmps.B) + ' A</b></span></div>' +
          '<div class="en-legbar"><i style="width:' + (100 * P.legs.A / Math.max(1, P.legs.A + P.legs.B)) + '%"></i></div>' +
          '<div class="muted" style="font-size:12.5px">' + (P.imbalance <= 0.15 ? 'Well balanced: ' : 'Unbalanced: move 120 V circuits to the lighter leg. ') + Math.round(P.imbalance * 100) + ' percent difference. Unbalanced current returns on the neutral.</div></div>' +
        '<div class="card en-sched">' + P.circuits.map(function (c) {
          return '<div class="en-ckt' + (c.loadPct > 0.8 ? ' hot' : '') + '"><span class="en-slot">' + c.slot + (c.poles === 2 ? '-' + (c.slot + 1) : '') + '</span><span class="en-leg en-leg-' + c.leg + '">' + c.leg + '</span>' +
            '<div class="en-ckt-t"><b>' + esc(c.name) + '</b><small>' + (c.items.length ? esc(c.items.map(function (x) { return x.name; }).join(', ')) : c.kind === 'light' ? 'Ceiling lights, 3 VA per sq ft' : 'Countertop receptacles') + '</small></div>' +
            '<div class="en-ckt-r"><b>' + c.breaker + ' A ' + c.poles + 'P</b><small>' + c.awg + ' AWG' + (c.gfci ? ' . GFCI' : '') + '</small><small>' + Math.round(c.va) + ' VA</small></div></div>';
        }).join('') + '</div>' +
        '<div class="group-label">Energy and bill</div>' +
        '<div class="card"><div class="pl-stats" style="grid-template-columns:repeat(3,1fr);margin:0"><div><b>' + kwh(L.dailyWh) + '</b><span>per day</span></div><div><b>' + Math.round(L.monthlyKWh) + ' kWh</b><span>per month</span></div><div><b>' + money(L.monthlyKWh * r) + '</b><span>per month</span></div></div>' +
          '<div class="group-label" style="margin:10px 0 4px">Biggest energy users</div>' +
          top.map(function (d) { return '<div class="en-bar"><span>' + esc((d.qty > 1 ? d.qty + ' x ' : '') + d.appl.name) + '</span><div><i style="width:' + (100 * d.wh / maxWh) + '%"></i></div><b>' + kwh(d.wh) + '</b></div>'; }).join('') +
          '<p class="note">At ' + money(r) + ' per kWh (change it on any appliance page). Connected load ' + kw(L.connectedW) + '.</p></div>' +
        '<button type="button" class="btn big amber" id="hp-solar">' + I('sun') + ' Design solar backup for this house</button>';
      $('#hp-solar', app).onclick = function () {
        var items = [];
        home.rooms.forEach(function (rm) { rm.items.forEach(function (it) { var a = Appl.byId(it.id); if (!a || a.volts === 240 && a.watts > 4000) return; var ex = items.filter(function (x) { return x.id === it.id && x.hours === it.hours; })[0]; if (ex) ex.qty += it.qty; else items.push({ id: it.id, qty: it.qty, hours: it.hours }); }); });
        var sol = enSolar(); sol.items = items; sol.preset = 'home'; enSave();
        toast('Loaded ' + items.length + ' appliances (big 240 V heaters and ranges left on the grid).', 'sun');
        go('solar');
      };
    }
    $('#hp-area', app).onchange = function () { var v = parseInt($('#hp-area', app).value, 10); if (v >= 200) { home.area = Math.min(10000, v); enSave(); out(); } };
    $all('[data-hp-add]', app).forEach(function (b) {
      b.onclick = function () {
        var n = home.rooms.length + 1, rm = En.roomFromType(b.getAttribute('data-hp-add'), n + '-' + Date.now() % 100000);
        var same = home.rooms.filter(function (x) { return x.type === rm.type; }).length;
        if (same) rm.name += ' ' + (same + 1);
        home.rooms.push(rm); HP.open[rm.id] = true; enSave(); sfx('click'); rooms(); out();
      };
    });
    rooms(); out();
  }

  /* --------------------------- Solar designer ---------------------------- */
  var SD = { pick: false, pq: '', hour: 19, timer: null, weather: 1 };
  function chartSVG(sim, hour, cap) {
    var W = 340, H = 150, padL = 30, padR = 30, padT = 10, padB = 22, cw = (W - padL - padR) / 24;
    var maxW = Math.max(100, Math.max.apply(null, sim.hours.map(function (x) { return Math.max(x.pv, x.load); })));
    function y(v) { return padT + (H - padT - padB) * (1 - v / maxW); }
    function ys(s) { return padT + (H - padT - padB) * (1 - s); }
    var g = '';
    sim.hours.forEach(function (x, i) { if (x.grid) g += '<rect x="' + (padL + i * cw) + '" y="' + padT + '" width="' + cw + '" height="' + (H - padT - padB) + '" class="ch-grid"/>'; });
    var pv = 'M' + padL + ' ' + y(0) + sim.hours.map(function (x, i) { return ' L' + (padL + (i + 0.5) * cw).toFixed(1) + ' ' + y(x.pv).toFixed(1); }).join('') + ' L' + (W - padR) + ' ' + y(0) + ' Z';
    var ld = sim.hours.map(function (x, i) { return (i ? 'L' : 'M') + (padL + (i + 0.5) * cw).toFixed(1) + ' ' + y(x.load).toFixed(1); }).join(' ');
    var sc = sim.hours.map(function (x, i) { return (i ? 'L' : 'M') + (padL + (i + 0.5) * cw).toFixed(1) + ' ' + ys(x.soc).toFixed(1); }).join(' ');
    var shed = sim.hours.map(function (x, i) { return x.shed > 0.5 ? '<rect x="' + (padL + i * cw + 1) + '" y="' + (H - padB - 5) + '" width="' + (cw - 2) + '" height="5" class="ch-shed"/>' : ''; }).join('');
    var axis = '';
    [0, 6, 12, 18, 24].forEach(function (t) { axis += '<text x="' + (padL + t * cw) + '" y="' + (H - 6) + '" class="ch-t" text-anchor="middle">' + (t < 10 ? '0' : '') + t + ':00</text>'; });
    axis += '<text x="' + (padL - 4) + '" y="' + (y(maxW) + 8) + '" class="ch-t" text-anchor="end">' + kw(maxW) + '</text><text x="' + (W - padR + 4) + '" y="' + (padT + 8) + '" class="ch-t">100%</text><text x="' + (W - padR + 4) + '" y="' + ys(sim.floor) + '" class="ch-t">' + Math.round(sim.floor * 100) + '%</text>';
    var cx = padL + (hour + 0.5) * cw;
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="en-chart" role="img" aria-label="24-hour simulation chart">' + g +
      '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + ys(sim.floor) + '" y2="' + ys(sim.floor) + '" class="ch-floor"/>' +
      '<path d="' + pv + '" class="ch-pv"/><path d="' + ld + '" class="ch-load"/><path d="' + sc + '" class="ch-soc"/>' + shed +
      '<line x1="' + cx + '" x2="' + cx + '" y1="' + padT + '" y2="' + (H - padB) + '" class="ch-now"/>' + axis + '</svg>';
  }
  function liveHTML(sim, d, hour) {
    var x = sim.hours[hour];
    var served = x.shed < 0.5, sunUp = x.pv > 1;
    var src = x.grid ? 'Grid' : x.gen ? 'Generator' : x.discharge > 0 && x.pv < x.load ? 'Battery' : sunUp ? 'Solar' : 'Battery';
    return '<div class="en-live">' +
      '<div class="en-node' + (sunUp ? ' on' : '') + '"><img src="' + En.IMG.panel + '" alt=""><b>' + kw(x.pv) + '</b><small>' + (sunUp ? 'solar' : 'night') + '</small></div>' +
      '<div class="en-flow' + (sunUp ? ' on' : '') + '"></div>' +
      '<div class="en-node' + (x.charge > 1 || x.discharge > 1 ? ' on' : '') + '"><img src="' + En.IMG.battery + '" alt=""><div class="en-soc"><i style="width:' + Math.round(x.soc * 100) + '%" class="' + (x.soc <= sim.floor + 0.05 ? 'low' : '') + '"></i></div><b>' + Math.round(x.soc * 100) + '%</b><small>' + (x.charge > 1 ? 'charging' : x.discharge > 1 ? 'discharging' : 'idle') + '</small></div>' +
      '<div class="en-flow' + (served && x.load > 0 ? ' on' : '') + '"></div>' +
      '<div class="en-node' + (served ? ' on' : ' off') + '"><img src="' + (served ? '/img/parts/lamp_on.jpg' : '/img/parts/lamp.jpg') + '" alt=""><b>' + kw(x.load) + '</b><small>' + (served ? 'house on' : 'LOAD SHED') + '</small></div>' +
      '</div>' +
      '<div class="en-live-s"><span class="ws-chip ' + (x.grid ? 'on' : 'off') + '">' + I('power') + 'Grid ' + (x.grid ? 'ON' : 'OFF') + '</span><span class="ws-chip">' + I('bolt') + 'Supplied by ' + src + '</span>' +
        (x.gen ? '<span class="ws-chip">' + I('flame') + 'Generator running</span>' : '') + (x.overload ? '<span class="ws-chip bad">' + I('alert') + 'Inverter overloaded</span>' : '') + '</div>';
  }
  function renderSolar() {
    var sol = enSolar(), o = sol.opts;
    if (SD.timer) { clearInterval(SD.timer); SD.timer = null; }
    h(topbar('Solar Designer', true) +
      '<div class="screen-title">Solar and backup designer</div>' +
      '<div class="screen-sub">Choose the loads to keep running, the grid situation and the battery type. ElecSim sizes every part and simulates the day hour by hour.</div>' +
      '<div class="group-label">Loads to back up</div>' +
      '<div class="pl-chips">' + En.PRESETS.map(function (p) { return '<button type="button" class="pl-chip' + (sol.preset === p.id ? ' on' : '') + '" data-sd-pre="' + p.id + '">' + esc(p.name) + '</button>'; }).join('') +
        '<button type="button" class="pl-chip' + (sol.preset === 'home' ? ' on' : '') + '" id="sd-from-home">' + I('home') + ' From my home plan</button></div>' +
      '<div class="card" id="sd-items"></div>' +
      '<div class="group-label">Site and battery</div>' +
      '<div class="card bn-setup" style="grid-template-columns:1fr 1fr">' +
        sdSel('mode', 'Grid', o.mode, [['offgrid', 'No grid (off-grid)'], ['backup', 'Grid with outages']]) +
        (o.mode === 'backup' ? sdSel('gridHours', 'Grid hours a day', o.gridHours, [2, 4, 6, 8, 10, 12, 16, 20].map(function (x) { return [x, x + ' h']; })) : '') +
        sdSel('chem', 'Battery', o.chem, [['lfp', 'Lithium (LiFePO4)'], ['lead', 'Lead-acid']]) +
        sdSel('autonomy', 'Backup days', o.autonomy, [[0.5, 'Half a day'], [1, '1 day'], [2, '2 days'], [3, '3 days']]) +
        sdSel('psh', 'Peak sun hours', o.psh, [[3.5, '3.5 (rainy season)'], [4.2, '4.2'], [4.8, '4.8 (Monrovia avg)'], [5.5, '5.5 (dry season)']]) +
        sdSel('generator', 'Backup generator', o.generator ? 1 : 0, [[0, 'None'], [1, 'Auto-start generator']]) +
      '</div>' +
      '<div id="sd-out"></div>' +
      navbar('tools'));
    function sdSel(key, label, val, opts) { return '<label class="bn-sel"><span>' + esc(label) + '</span><select data-sd="' + key + '">' + opts.map(function (x) { return '<option value="' + x[0] + '"' + (String(x[0]) === String(val) ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select></label>'; }
    function items() {
      var host = $('#sd-items', app);
      host.innerHTML = '<div class="en-items">' + sol.items.map(function (it, k) { return enItemRow(it, 's', k); }).join('') + '</div>' +
        (SD.pick ? enPickerHTML('s', SD.pq) : '<button type="button" class="btn sm ghost" id="sd-add">' + I('plus') + ' Add an appliance</button>');
      bindItemEditor(host, function () { return sol.items; }, function (why) { if (why === 'picked') SD.pick = false; sol.preset = 'custom'; enSave(); items(); out(); });
      var ad = $('#sd-add', host); if (ad) ad.onclick = function () { SD.pick = true; SD.pq = ''; items(); };
      var pq = $('.en-pq', host); if (pq) pq.oninput = function () { SD.pq = pq.value; var tmp = document.createElement('div'); tmp.innerHTML = enPickerHTML('s', SD.pq); host.querySelector('.bn-pick-list').innerHTML = tmp.querySelector('.bn-pick-list').innerHTML; bindItemEditor(host, function () { return sol.items; }, function () { SD.pick = false; sol.preset = 'custom'; enSave(); items(); out(); }); };
    }
    function out() {
      var hostO = $('#sd-out', app);
      if (!sol.items.length) { hostO.innerHTML = '<div class="card center"><p class="muted" style="margin:0">Add at least one appliance.</p></div>'; return; }
      var d = En.design(sol.items, o);
      var sys = Object.assign({}, o, { arrayW: d.arrayW, batteryWh: d.battery.wh, inverter: d.inverter, genset: d.genset });
      var sim = En.simulate(sol.items, sys, SD.weather);
      var b = d.battery;
      hostO.innerHTML =
        '<div class="pl-stats" style="grid-template-columns:repeat(3,1fr)"><div><b>' + kwh(d.dailyWh) + '</b><span>per day</span></div><div><b>' + kw(d.runningW) + '</b><span>max at once</span></div><div><b>' + kw(d.surgeW) + '</b><span>with motor start</span></div></div>' +
        '<div class="group-label">Your system</div>' +
        '<div class="en-parts">' +
          '<div class="card en-part"><img src="' + En.IMG.panel + '" alt=""><b>' + d.panels + ' x ' + (o.panelW || En.DEFAULTS.panelW) + ' W panels</b><small>' + kw(d.arrayW) + ' array . needs ' + kw(d.arrayNeed) + ' for ' + kwh(o.mode === 'backup' ? d.offWh : d.dailyWh) + ' at ' + (o.psh || En.DEFAULTS.psh) + ' sun hours x ' + Math.round(100 * En.DEFAULTS.derate) + ' percent</small></div>' +
          '<div class="card en-part"><img src="' + En.IMG.mppt + '" alt=""><b>' + (d.mpptUnits > 1 ? d.mpptUnits + ' x ' : '') + d.mppt + ' A MPPT</b><small>' + kw(d.arrayW) + ' / ' + d.volts + ' V x 1.25 = ' + Math.round(d.mpptAmps) + ' A</small></div>' +
          '<div class="card en-part"><img src="' + En.IMG.battery + '" alt=""><b>' + (b.series * b.parallel) + ' x ' + b.unitV + ' V ' + b.unitAh + ' Ah</b><small>' + b.series + ' in series x ' + b.parallel + ' parallel = ' + d.volts + ' V ' + b.ah + ' Ah = ' + kwh(b.wh) + ' (' + Math.round(d.chem.dod * 100) + ' percent usable)</small></div>' +
          '<div class="card en-part"><img src="' + En.IMG.inverter + '" alt=""><b>' + kw(d.inverter) + ' ' + d.volts + ' V inverter</b><small>' + (d.splitPhase ? '120/240 V split-phase . ' : '') + 'needs ' + kw(d.runningW) + ' x 1.25 and ' + kw(d.surgeW) + ' surge</small></div>' +
        '</div>' +
        '<div class="group-label">24-hour simulation (day 3, steady state)</div>' +
        '<div class="card en-simcard">' +
          '<div class="row-between"><div class="pl-chips" style="margin:0">' + [[1, 'Sunny'], [0.6, 'Cloudy'], [0.3, 'Heavy rain']].map(function (w) { return '<button type="button" class="pl-chip' + (SD.weather === w[0] ? ' on' : '') + '" data-sd-w="' + w[0] + '">' + w[1] + '</button>'; }).join('') + '</div></div>' +
          '<div id="sd-chart">' + chartSVG(sim, SD.hour) + '</div>' +
          '<div class="en-legend"><span class="lg-pv">Solar</span><span class="lg-load">Load</span><span class="lg-soc">Battery</span>' + (o.mode === 'backup' ? '<span class="lg-grid">Grid on</span>' : '') + '<span class="lg-shed">Load shed</span></div>' +
          '<div class="en-time"><button type="button" class="btn sm amber" id="sd-play">' + I('play') + ' Play day</button><input type="range" min="0" max="23" step="1" value="' + SD.hour + '" id="sd-hour" aria-label="Hour of day"><b id="sd-hlabel">' + (SD.hour < 10 ? '0' : '') + SD.hour + ':00</b></div>' +
          '<div id="sd-live">' + liveHTML(sim, d, SD.hour) + '</div>' +
          '<div class="ap-specs" style="padding:4px 0">' +
            '<div class="ap-spec"><span>Load served</span><b>' + kwh(sim.totals.served) + ' of ' + kwh(sim.totals.load) + '</b></div>' +
            '<div class="ap-spec"><span>Load shed</span><b style="color:' + (sim.totals.shed > 1 ? 'var(--bad)' : 'var(--good)') + '">' + kwh(sim.totals.shed) + '</b></div>' +
            '<div class="ap-spec"><span>Solar share of the day</span><b>' + Math.round(sim.totals.solarFraction * 100) + '%</b></div>' +
            '<div class="ap-spec"><span>Battery lowest / end of day</span><b>' + Math.round(sim.totals.minSoc * 100) + '% / ' + Math.round(sim.totals.endSoc * 100) + '%</b></div>' +
            (o.mode === 'backup' ? '<div class="ap-spec"><span>Energy from the grid</span><b>' + kwh(sim.totals.grid) + '</b></div>' : '') +
            (o.generator ? '<div class="ap-spec"><span>Generator run time</span><b>' + sim.totals.genHours + ' h (' + kwh(sim.totals.gen) + ')</b></div>' : '') +
          '</div>' +
          (sim.totals.shed > 1 ? '<div class="bn-warn"><div>' + I('alert') + ' ' + (SD.weather < 1 ? 'Bad weather: the panels cannot refill the battery. Add panels, more battery days or a generator.' : 'Load is being shed. Add battery capacity or panels.') + '</div></div>' : '') +
        '</div>' +
        '<div class="group-label">Solar or generator?</div>' +
        '<div class="card en-vs"><div class="en-vs-c"><img src="' + En.IMG.panel + '" alt=""><b>Solar system</b><span>' + money(d.cost.total) + ' once</span><small>Panels ' + money(d.cost.panels) + ', battery ' + money(d.cost.battery) + ', inverter ' + money(d.cost.inverter) + ', controller ' + money(d.cost.mppt) + ', cables and fuses ' + money(d.cost.bos) + '</small></div>' +
          '<div class="en-vs-c"><img src="' + En.IMG.generator + '" alt=""><b>' + kw(d.genset) + ' generator</b><span>' + money(d.genMonthly) + ' a month</span><small>About ' + En.r1(d.fuelLday) + ' L of petrol a day at ' + money(o.fuelPrice || En.DEFAULTS.fuelPrice) + ' per litre, plus servicing</small></div></div>' +
        '<div class="tip">The solar system pays for itself in about <b>' + Math.max(1, Math.round(d.paybackMonths)) + ' months</b> compared with running the generator every day, with no fumes or noise. Prices are rough estimates for planning.</div>';
      var hr = $('#sd-hour', app), lab = $('#sd-hlabel', app);
      function setHour(v) { SD.hour = v; hr.value = v; lab.textContent = (v < 10 ? '0' : '') + v + ':00'; $('#sd-chart', app).innerHTML = chartSVG(sim, v); $('#sd-live', app).innerHTML = liveHTML(sim, d, v); }
      hr.oninput = function () { setHour(+hr.value); };
      $('#sd-play', app).onclick = function () {
        if (SD.timer) { clearInterval(SD.timer); SD.timer = null; $('#sd-play', app).innerHTML = I('play') + ' Play day'; return; }
        var v = 0; setHour(0); $('#sd-play', app).innerHTML = I('x') + ' Stop';
        SD.timer = setInterval(function () { if (!document.getElementById('sd-hour')) { clearInterval(SD.timer); SD.timer = null; return; } v++; if (v > 23) { clearInterval(SD.timer); SD.timer = null; var pb = document.getElementById('sd-play'); if (pb) pb.innerHTML = I('play') + ' Play day'; return; } setHour(v); }, 450);
      };
      $all('[data-sd-w]', app).forEach(function (bt) { bt.onclick = function () { SD.weather = +bt.getAttribute('data-sd-w'); out(); }; });
    }
    $all('[data-sd]', app).forEach(function (el) {
      el.onchange = function () {
        var k = el.getAttribute('data-sd'), v = el.value;
        o[k] = k === 'mode' || k === 'chem' ? v : k === 'generator' ? v === '1' : +v;
        enSave();
        if (k === 'mode') renderSolar(); else out();
      };
    });
    $all('[data-sd-pre]', app).forEach(function (b) { b.onclick = function () { sol.preset = b.getAttribute('data-sd-pre'); sol.items = En.presetItems(sol.preset); enSave(); renderSolar(); }; });
    $('#sd-from-home', app).onclick = function () { go('homeplan'); };
    items(); out();
  }

  /* ---------------------------- challenges ------------------------------- */
  var ECF = { type: 'all' };
  var ECT = { solar: ['Solar system', 'sun'], service: ['Service size', 'home'], gen: ['Generator', 'bolt'] };
  function renderEnergyChallenges() {
    var list = enChal().filter(function (c) { return ECF.type === 'all' || c.type === ECF.type; });
    h(topbar('Design Challenges', true) +
      '<div class="screen-title">Design challenges</div>' +
      '<div class="screen-sub">' + enChal().length + ' real design jobs graded by the NEC calculation and the 24-hour simulation.</div>' +
      '<div class="pl-stats" style="grid-template-columns:repeat(3,1fr)"><div><b>' + enDone() + '</b><span>passed</span></div><div><b>' + enStars() + '</b><span>stars</span></div><div><b>' + enChal().length + '</b><span>challenges</span></div></div>' +
      '<div class="pl-chips">' + [['all', 'All']].concat(Object.keys(ECT).map(function (k) { return [k, ECT[k][0] + ' (' + enChal().filter(function (c) { return c.type === k; }).length + ')']; })).map(function (t) {
        return '<button type="button" class="pl-chip' + (ECF.type === t[0] ? ' on' : '') + '" data-ect="' + t[0] + '">' + esc(t[1]) + '</button>';
      }).join('') + '</div>' +
      '<div class="card-list">' + list.map(function (c) {
        var st = (S.estars && S.estars[c.id]) || 0, stars = '';
        for (var i = 0; i < 3; i++) stars += '<span class="ws-mini-star' + (i < st ? ' on' : '') + '">' + I(i < st ? 'starFill' : 'star') + '</span>';
        var img = c.type === 'solar' ? En.IMG.panel : c.type === 'service' ? En.IMG.loadcenter : En.IMG.generator;
        return '<div class="card ap-row' + (st ? ' done' : '') + '" data-ejob="' + c.id + '"><img src="' + img + '" alt="" loading="lazy"><div style="flex:1;min-width:0"><h4>' + esc(c.title) + '</h4><div class="lr-sub"><span class="tag">' + esc(ECT[c.type][0]) + '</span><span class="tag">' + esc(c.level) + '</span><span class="ws-mini-stars">' + stars + '</span></div></div><span style="color:var(--muted)">' + I('chevR') + '</span></div>';
      }).join('') + '</div>' +
      navbar('workshop'));
    $all('[data-ect]', app).forEach(function (b) { b.onclick = function () { ECF.type = b.getAttribute('data-ect'); renderEnergyChallenges(); }; });
    $all('[data-ejob]', app).forEach(function (b) { b.onclick = function () { go('ejob', { id: b.getAttribute('data-ejob') }); }; });
  }
  function renderEnergyJob(id) {
    var c = En.challengeById(id) || enChal()[0], all = enChal(), next = all[all.indexOf(c) + 1];
    S.estars = S.estars || {};
    function starsHTML(n) { var s = ''; for (var i = 0; i < 3; i++) s += '<span class="ws-star ' + (i < n ? 'on' : '') + '">' + I(i < n ? 'starFill' : 'star') + '</span>'; return '<div class="ws-stars">' + s + '</div>'; }
    function sel(id2, label, opts, val) { return '<label class="bn-sel"><span>' + esc(label) + '</span><select id="' + id2 + '">' + opts.map(function (x) { return '<option value="' + x[0] + '"' + (String(x[0]) === String(val) ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select></label>'; }
    var img = c.type === 'solar' ? En.IMG.panel : c.type === 'service' ? En.IMG.loadcenter : En.IMG.generator;
    var loads = c.items ? c.items : [];
    if (c.type === 'service') c.home.rooms.forEach(function (rm) { rm.items.forEach(function (it) { loads.push(it); }); });
    var form = '';
    if (c.type === 'solar') {
      form = sel('ej-inv', 'Inverter', En.INVERTERS.map(function (w) { return [w, kw(w)]; }), 1000) +
        sel('ej-bat', 'Battery bank', En.batteryOptions(c).map(function (o2) { return [o2.wh, o2.label]; }), En.batteryOptions(c)[0].wh) +
        '<label class="bn-sel"><span>' + En.DEFAULTS.panelW + ' W panels</span><input id="ej-pan" type="number" min="1" max="60" value="1"></label>';
    } else if (c.type === 'service') {
      form = sel('ej-svc', 'Main service', En.SERVICES.map(function (a) { return [a, a + ' A']; }), 100);
    } else {
      form = sel('ej-gen', 'Generator (rated watts)', En.GENSETS.map(function (w) { return [w, kw(w)]; }), 1000);
    }
    h(topbar(ECT[c.type][0] + ' ' + c.n + ' / ' + all.length, true) +
      '<div class="card ap-head"><img src="' + img + '" alt=""><div><div class="wl-title">' + esc(c.title) + '</div><div class="muted" style="font-size:13px">' + esc(c.level) + (S.estars[c.id] ? ' . best ' + S.estars[c.id] + ' / 3 stars' : '') + '</div></div></div>' +
      '<div class="card"><p style="margin:0">' + esc(c.brief) + '</p></div>' +
      (c.type === 'service' ? '<div class="card ap-specs"><div class="ap-spec"><span>Floor area</span><b>' + c.home.area + ' sq ft</b></div><div class="ap-spec"><span>Rooms</span><b>' + esc(c.home.rooms.map(function (r) { return r.name; }).join(', ')) + '</b></div></div>' : '') +
      '<div class="group-label">Loads</div><div class="card en-items">' + (c.type === 'service' ? loads.filter(function (it) { var a = Appl.byId(it.id); return a && (a.volts === 240 || a.dedicated || a.watts >= 1000); }) : loads).map(function (it) {
        var a = Appl.byId(it.id);
        return '<div class="en-item"><img src="' + a.img + '" alt=""><div class="en-it-t"><b>' + (it.qty > 1 ? it.qty + ' x ' : '') + esc(a.name) + '</b><span>' + a.watts + ' W' + (a.volts === 240 ? ' at 240 V' : '') + ' . ' + it.hours + ' h a day' + (a.surge >= 3 ? ' . motor, starts at ' + Math.round(a.watts * Math.min(3, a.surge)) + ' W' : '') + '</span></div></div>';
      }).join('') + (c.type === 'service' ? '<p class="note" style="margin:6px 0 0">Plus the lights and plug-in appliances in every room (shown in the calculation after you submit).</p>' : '') + '</div>' +
      '<div class="group-label">Your design</div><div class="card bn-setup" style="grid-template-columns:1fr">' + form + '</div>' +
      '<button type="button" class="btn big amber" id="ej-go">' + I('power') + ' ' + (c.type === 'solar' ? 'Run the 24-hour simulation' : 'Check my design') + '</button>' +
      '<div id="ej-rep"></div><div id="ej-next"></div>' +
      navbar('workshop'));
    $('#ej-go', app).onclick = function () {
      var g;
      if (c.type === 'solar') g = En.gradeSolar(c, { inverter: +$('#ej-inv', app).value, batteryWh: +$('#ej-bat', app).value, panels: parseInt($('#ej-pan', app).value, 10) || 0 });
      else if (c.type === 'service') g = En.gradeService(c, { service: +$('#ej-svc', app).value });
      else g = En.gradeGen(c, { genset: +$('#ej-gen', app).value });
      var extra = '';
      if (c.type === 'solar') extra = '<div class="en-simmini">' + chartSVG(g.sim, 19) + '</div><div class="en-legend"><span class="lg-pv">Solar</span><span class="lg-load">Load</span><span class="lg-soc">Battery</span>' + (c.opts.mode === 'backup' ? '<span class="lg-grid">Grid on</span>' : '') + '<span class="lg-shed">Load shed</span></div>';
      if (c.type === 'service') extra = '<div class="ap-specs">' + g.load.lines.map(function (l) { return '<div class="ap-spec"><span>' + esc(l.name) + '</span><b>' + Math.round(l.va) + ' VA</b></div>'; }).join('') + '<div class="ap-spec"><span>10 000 VA + 40 percent of ' + Math.round(g.load.rest) + ' VA</span><b>' + Math.round(g.load.generalDemand) + ' VA</b></div><div class="ap-spec"><span>' + esc(g.load.hvac.name) + '</span><b>' + Math.round(g.load.hvac.va) + ' VA</b></div><div class="ap-spec"><span><b>Demand</b></span><b>' + Math.round(g.load.demandVA) + ' VA = ' + En.r1(g.load.amps) + ' A</b></div></div>';
      $('#ej-rep', app).innerHTML = '<div class="card ws-report ' + (g.pass ? 'pass' : 'fail') + '"><div class="row-between"><div class="ws-rep-title">' + (g.pass ? 'Design PASSED' : 'Design FAILED') + '</div>' + starsHTML(g.stars) + '</div>' +
        '<ul class="ws-list">' + g.items.map(function (it) { return '<li class="' + (it.ok ? 'ok' : 'bad') + '"><span class="ws-ck">' + I(it.ok ? 'check' : 'x') + '</span><div><b>' + esc(it.title) + '</b>' + (it.detail ? '<small>' + esc(it.detail) + '</small>' : '') + '</div></li>'; }).join('') + '</ul>' + extra +
        (g.pass && g.stars < 3 ? '<p class="muted" style="font-size:13px">It works, but a smaller design passes too: the smallest correct choice earns 3 stars.</p>' : '') + '</div>';
      sfx(g.pass ? 'win' : 'trip');
      if (g.pass) {
        if (g.stars > (S.estars[c.id] || 0)) S.estars[c.id] = g.stars;
        enSave();
        toast('Design passed: ' + g.stars + ' / 3 stars', 'trophy');
        if (next) { $('#ej-next', app).innerHTML = '<button type="button" class="btn big amber" id="ej-next-btn">' + I('arrowR') + ' Next challenge</button>'; $('#ej-next-btn', app).onclick = function () { go('ejob', { id: next.id }); }; }
      }
    };
  }

  /* ============================== EXERCISE GYM ============================ */
  /* v2.7: 43 skills x 3 levels of generated exercises with worked solutions, */
  /* daily workout, 60 s speed drill, mistake review, exercise book, XP ranks */
  /* and badges. Engine: gym.js (window.ElecGym).                            */
  var Gym = window.ElecGym;
  var GY = { lv: {}, unit: 'all' };
  var GLV = { 1: 'Easy', 2: 'Medium', 3: 'Hard' };
  function gymS() {
    var g = S.gym || (S.gym = {});
    g.xp = g.xp || 0; g.hist = g.hist || {}; g.book = g.book || {}; g.daily = g.daily || {};
    g.mistakes = g.mistakes || []; g.total = g.total || 0; g.correct = g.correct || 0;
    g.speedBest = g.speedBest || 0; g.bestCombo = g.bestCombo || 0; g.fixed = g.fixed || 0;
    return g;
  }
  function gymBookDone(topicId) {
    var b = gymS().book;
    return Object.keys(b).filter(function (k) { return !topicId || k.split(':')[0] === topicId; }).length;
  }
  function gymMastered(id) { var hh = gymS().hist[id]; return !!hh && hh.length >= 10 && Gym.mastery(hh) >= 0.9; }
  function gymStats() {
    var g = gymS(), dd = Object.keys(g.daily).filter(function (k) { return g.daily[k].done && !g.daily[k].replay; });
    return {
      correct: g.correct, total: g.total, dailyDone: dd.length,
      perfectDaily: dd.filter(function (k) { return g.daily[k].score >= 10; }).length,
      streak: streak(), speedBest: g.speedBest, bestCombo: g.bestCombo,
      mastered: Gym.TOPICS.filter(function (t) { return gymMastered(t.id); }).length,
      unitsMastered: Gym.UNITS.filter(function (u) { return Gym.topicsInUnit(u.id).every(function (t) { return gymMastered(t.id); }); }).length,
      book: gymBookDone(), fixed: g.fixed,
      workshop: workshopDoneCount(), practice: practiceDoneCount(), energy: enDone()
    };
  }
  function gymBadges() { return Gym.badges(gymStats()); }
  function gymBadgeCount() { return gymBadges().filter(function (b) { return b.got; }).length; }
  function gymRank() { return Gym.rank(gymS().xp); }
  function gymRankHTML() {
    var rk = gymRank();
    return '<div class="card gym-rank"><span class="gym-rank-ico">' + I('award') + '<b>' + rk.level + '</b></span>' +
      '<div style="flex:1;min-width:0"><div class="row-between"><b>' + esc(rk.title) + '</b><span class="count">' + rk.xp + ' XP</span></div>' +
      '<div class="gym-mbar"><i style="width:' + Math.round(100 * rk.pct) + '%"></i></div>' +
      '<small class="muted">' + (rk.next ? (rk.next - rk.xp) + ' XP to ' + esc(rk.nextTitle) : 'Top rank reached') + '</small></div></div>';
  }
  function gymVisual(ex) {
    if (!ex.visual) return '';
    if (ex.visual.type === 'img') return '<div class="gym-visual"><img src="' + ex.visual.src + '" alt=""></div>';
    return '<div class="gym-visual">' + ex.visual.svg + '</div>';
  }
  function gymSwatch(cols) {
    if (!cols || !cols.length) return '';
    return '<span class="gym-sw">' + cols.map(function (c) { return '<i style="background:' + c + '"></i>'; }).join('') + '</span>';
  }
  function gymMode(id, icon, title, desc, cls) {
    return '<button type="button" class="card gym-mode' + (cls ? ' ' + cls : '') + '" id="' + id + '"><span class="gym-mode-ico">' + I(icon) + '</span>' +
      '<span class="gym-mode-t"><b>' + esc(title) + '</b><small>' + esc(desc) + '</small></span>' + I('chevR') + '</button>';
  }

  function renderGym() {
    var g = gymS(), today = dayStr(new Date()), dd = g.daily[today];
    var acc = g.total ? Math.round(100 * g.correct / g.total) : 0;
    var units = Gym.UNITS.filter(function (u) { return GY.unit === 'all' || u.id === GY.unit; });
    h(topbar('Exercise Gym', true) +
      '<div class="screen-title">Exercise gym</div>' +
      '<div class="screen-sub">' + Gym.bookTotal() + ' numbered exercises plus endless practice across ' + Gym.TOPICS.length + ' skills. Every answer comes with a worked solution.</div>' +
      gymRankHTML() +
      '<div class="pl-stats" style="grid-template-columns:repeat(4,1fr)"><div><b>' + g.correct + '</b><span>correct</span></div><div><b>' + acc + '%</b><span>accuracy</span></div><div><b>' + streak() + '</b><span>day streak</span></div><div><b>' + g.speedBest + '</b><span>speed best</span></div></div>' +
      '<div class="gym-modes">' +
        gymMode('gym-daily', 'clock', 'Daily workout', dd && dd.done ? 'Done today: ' + dd.score + ' / 10. Tap to replay, a new set comes tomorrow.' : '10 mixed exercises, a new set every day' + (dd && dd.i ? ' (' + dd.i + ' / 10 answered)' : ''), dd && dd.done ? 'done' : 'amber') +
        gymMode('gym-speed', 'gauge', '60-second speed drill', 'Answer as many as you can before time runs out. Best: ' + g.speedBest) +
        gymMode('gym-review', 'refresh', 'Review mistakes', g.mistakes.length ? g.mistakes.length + ' waiting. Get one right to clear it.' : 'Nothing waiting. Exercises you miss land here.') +
        '<div class="gym-2col">' +
          gymMode('gym-formulas', 'book', 'Formula sheet', Gym.TOPICS.length + ' skills') +
          gymMode('gym-badges', 'medal', 'Badges', gymBadgeCount() + ' of ' + Gym.BADGES.length) +
        '</div>' +
      '</div>' +
      '<div class="group-label">Skills (' + Gym.TOPICS.filter(function (t) { return gymMastered(t.id); }).length + ' mastered, ' + gymBookDone() + ' / ' + Gym.bookTotal() + ' book exercises)</div>' +
      '<div class="pl-chips">' + [['all', 'All']].concat(Gym.UNITS.map(function (u) { return [u.id, u.name]; })).map(function (x) {
        return '<button type="button" class="pl-chip' + (GY.unit === x[0] ? ' on' : '') + '" data-gunit="' + x[0] + '">' + esc(x[1]) + '</button>';
      }).join('') + '</div>' +
      units.map(function (u) {
        return '<div class="group-label">' + esc(u.name) + '</div><div class="card-list">' + Gym.topicsInUnit(u.id).map(function (t) {
          var m = Math.round(100 * Gym.mastery(g.hist[t.id])), bd = gymBookDone(t.id);
          return '<div class="card gym-topic' + (gymMastered(t.id) ? ' mastered' : '') + '" data-gtopic="' + t.id + '"><span class="gym-t-ico">' + I(gymMastered(t.id) ? 'medal' : u.icon) + '</span>' +
            '<div style="flex:1;min-width:0"><h4>' + esc(t.name) + '</h4><div class="gym-mbar"><i style="width:' + m + '%"></i></div>' +
            '<small class="muted">Mastery ' + m + '% . Book ' + bd + ' / ' + (3 * Gym.BOOK_PER) + '</small></div>' + I('chevR') + '</div>';
        }).join('') + '</div>';
      }).join('') +
      navbar('levels'));
    $('#gym-daily', app).onclick = function () { go('gymrun', { mode: 'daily' }); };
    $('#gym-speed', app).onclick = function () { go('gymrun', { mode: 'speed' }); };
    $('#gym-review', app).onclick = function () { if (!gymS().mistakes.length) { toast('No mistakes to review yet', 'check'); return; } go('gymrun', { mode: 'review' }); };
    $('#gym-formulas', app).onclick = function () { go('gymformulas'); };
    $('#gym-badges', app).onclick = function () { go('gymbadges'); };
    $all('[data-gunit]', app).forEach(function (b) { b.onclick = function () { GY.unit = b.getAttribute('data-gunit'); renderGym(); }; });
    $all('[data-gtopic]', app).forEach(function (b) { b.onclick = function () { go('gymtopic', { id: b.getAttribute('data-gtopic') }); }; });
  }

  function renderGymTopic(id) {
    var t = Gym.topicById(id) || Gym.TOPICS[0], u = Gym.unitById(t.unit), g = gymS(), lv = GY.lv[t.id] || 1;
    var m = Math.round(100 * Gym.mastery(g.hist[t.id])), book = Gym.bookList(t.id), hh = g.hist[t.id] || [];
    h(topbar('Skill ' + t.n + ' / ' + Gym.TOPICS.length, true) +
      '<div class="screen-title">' + esc(t.name) + '</div>' +
      '<div class="screen-sub">' + esc(u.name) + '. ' + esc(u.desc) + '</div>' +
      '<div class="card gym-formula"><small>Formula</small><div class="gym-f">' + esc(t.formula) + '</div><p>' + esc(t.tip) + '</p></div>' +
      '<div class="card"><div class="row-between"><b>Mastery</b><b>' + m + '%' + (gymMastered(t.id) ? ' ' + I('medal') : '') + '</b></div>' +
        '<div class="gym-mbar"><i style="width:' + m + '%"></i></div>' +
        '<div class="gym-dots">' + hh.slice(-10).map(function (x) { return '<i class="' + (x ? 'ok' : 'no') + '"></i>'; }).join('') + '</div>' +
        '<small class="muted">Based on your last 10 answers. Get 9 of 10 right to master the skill.</small></div>' +
      '<div class="group-label">Endless practice</div>' +
      '<div class="pl-chips">' + [1, 2, 3].map(function (L) { return '<button type="button" class="pl-chip' + (L === lv ? ' on' : '') + '" data-glv="' + L + '">' + GLV[L] + '</button>'; }).join('') + '</div>' +
      '<button class="btn big amber" id="gym-practice">' + I('play') + ' Practise ' + GLV[lv].toLowerCase() + ' exercises</button>' +
      '<div class="group-label">Exercise book (' + gymBookDone(t.id) + ' / ' + book.length + ')</div>' +
      '<div class="gym-book">' + book.map(function (k, i) {
        var L = +k.split(':')[1], done = !!g.book[k];
        return '<button type="button" class="gym-bk lv' + L + (done ? ' done' : '') + '" data-gbook="' + i + '"><b>' + t.n + '.' + (i + 1) + '</b><small>' + GLV[L] + '</small>' + (done ? I('check') : '') + '</button>';
      }).join('') + '</div>' +
      navbar('levels'));
    $all('[data-glv]', app).forEach(function (b) { b.onclick = function () { GY.lv[t.id] = +b.getAttribute('data-glv'); renderGymTopic(t.id); }; });
    $('#gym-practice', app).onclick = function () { go('gymrun', { mode: 'topic', topic: t.id, level: lv }); };
    $all('[data-gbook]', app).forEach(function (b) { b.onclick = function () { go('gymrun', { mode: 'book', topic: t.id, start: +b.getAttribute('data-gbook') }); }; });
  }

  function renderGymRun(p) {
    var g = gymS(), mode = p.mode || 'topic', today = dayStr(new Date());
    var R = { i: 0, n: 0, right: 0, xp: 0, combo: 0, list: null, done: false, replay: false, ticks: 0, left: 60, flash: '' };
    R.before = gymBadges().filter(function (b) { return b.got; }).map(function (b) { return b.id; });
    var dd = null, title = 'Practice';
    if (mode === 'daily') {
      R.list = Gym.daily(today); title = 'Daily workout';
      dd = g.daily[today] || (g.daily[today] = { i: 0, score: 0, done: false });
      if (dd.done) R.replay = true; else R.i = dd.i || 0;
      if (R.i >= R.list.length) R.i = 0;
    } else if (mode === 'book') {
      R.list = Gym.bookList(p.topic); R.i = Math.max(0, Math.min(R.list.length - 1, p.start || 0)); title = 'Exercise book';
    } else if (mode === 'review') {
      R.list = g.mistakes.slice(0, 10).map(function (x) { return x.k; }); title = 'Review mistakes';
    } else if (mode === 'speed') title = 'Speed drill';
    else title = (Gym.topicById(p.topic) || {}).name || 'Practice';
    h(topbar(title, true) + '<div id="gym-host"></div>' + navbar('levels'));
    var host = $('#gym-host', app);

    function keyNow() {
      if (R.list) return R.list[R.i];
      if (mode === 'topic') return Gym.randomKey(p.topic, p.level);
      return Gym.randomKey(null, Math.random() < 0.35 ? 2 : 1);
    }
    function show() {
      if (R.list && R.i >= R.list.length) { finish(); return; }
      var ex = Gym.parseKey(keyNow()); R.ex = ex; R.hint = false; R.answered = false;
      var asMcq = ex.kind === 'mcq' || mode === 'speed' || ex.level === 1;
      var ch = asMcq ? Gym.choices(ex) : null; R.ch = ch;
      var head;
      if (mode === 'speed') {
        head = '<div class="gym-timer"><i id="gym-tbar" style="width:' + (100 * R.left / 60) + '%"></i></div>' +
          '<div class="row-between gym-hdr"><b id="gym-tleft">' + R.left + ' s</b><span class="gym-flash ' + (R.flash ? R.flash.cls : '') + '">' + (R.flash ? R.flash.html : '') + '</span><b>Score <span id="gym-score">' + R.right + '</span></b></div>';
      } else if (R.list) {
        head = '<div class="row-between gym-hdr"><span class="count">' + (R.i + 1) + ' / ' + R.list.length + (R.replay ? ' (replay)' : '') + '</span><span class="count">' + R.right + ' right . +' + R.xp + ' XP</span></div>' +
          '<div class="progressbar" style="margin-bottom:10px"><i style="width:' + (100 * R.i / R.list.length) + '%"></i></div>';
      } else {
        head = '<div class="row-between gym-hdr"><span class="count">Exercise ' + (R.n + 1) + '</span><span class="count">' + R.right + ' right . +' + R.xp + ' XP</span></div>';
      }
      host.innerHTML = head +
        '<div class="card gym-card" data-gkey="' + esc(ex.key) + '">' +
          '<div class="lr-sub"><span class="tag">' + esc(ex.topicName) + '</span><span class="tag gym-lv' + ex.level + '">' + GLV[ex.level] + '</span>' +
            (mode === 'book' ? '<span class="tag">No. ' + Gym.topicById(ex.topic).n + '.' + (R.i + 1) + '</span>' : '') +
            (R.combo >= 3 ? '<span class="tag gym-combo">' + I('flame') + ' ' + R.combo + ' in a row</span>' : '') + '</div>' +
          '<div class="gym-q">' + esc(ex.q) + '</div>' +
          (ex.visual && !ex.hideVisualUntilAnswered ? gymVisual(ex) : '') +
          (asMcq ? '<div class="gym-opts">' + ch.options.map(function (o, i) {
              return '<button type="button" class="opt gym-opt" data-gi="' + i + '">' + gymSwatch(ch.optColors && ch.optColors[i]) + '<span>' + esc(o) + '</span><span class="opt-ico"></span></button>';
            }).join('') + '</div>'
            : '<div class="gym-input"><input id="gym-ans" type="text" inputmode="decimal" autocomplete="off" placeholder="Your answer"><span class="gym-unit">' + esc(ex.unit) + '</span></div>' +
              '<div class="gym-2col"><button type="button" class="btn ghost" id="gym-hint">' + I('help') + ' Hint</button><button type="button" class="btn amber" id="gym-check">' + I('check') + ' Check</button></div>') +
          '<div id="gym-fb"></div>' +
        '</div>' +
        '<div id="gym-next-row"></div>';
      if (asMcq) {
        $all('.gym-opt', host).forEach(function (b) {
          b.onclick = function () {
            if (R.answered) return;
            var i = +b.getAttribute('data-gi'), ok = i === ch.correct;
            $all('.gym-opt', host).forEach(function (x, k) { if (k === ch.correct) x.classList.add('correct'); else if (k === i) x.classList.add('wrong'); });
            answered(ok);
          };
        });
      } else {
        var inp = $('#gym-ans', host);
        $('#gym-check', host).onclick = function () {
          if (R.answered) return;
          var res = Gym.check(ex, inp.value);
          if (res === null) { toast('Type a number first', 'info'); return; }
          inp.disabled = true; inp.classList.add(res ? 'ok' : 'no');
          answered(res);
        };
        inp.onkeydown = function (e) { if (e.key === 'Enter') $('#gym-check', host).onclick(); };
        $('#gym-hint', host).onclick = function () {
          if (R.answered || R.hint) return;
          R.hint = true;
          $('#gym-fb', host).innerHTML = '<div class="gym-hintbox"><b>' + I('help') + ' Formula</b><div class="gym-f">' + esc(ex.formula) + '</div><small>' + esc(ex.tip) + ' (A hint halves the XP for this one.)</small></div>';
        };
      }
    }
    function answered(ok) {
      var ex = R.ex; R.answered = true; R.n++;
      var gain = 0;
      g.total++;
      var hh = g.hist[ex.topic] || (g.hist[ex.topic] = []);
      hh.push(ok ? 1 : 0); if (hh.length > 20) hh.splice(0, hh.length - 20);
      if (ok) {
        g.correct++; R.right++; R.combo++; if (R.combo > g.bestCombo) g.bestCombo = R.combo;
        gain = mode === 'speed' ? 5 : Gym.xpFor(ex.level, R.hint);
        if (mode === 'book') g.book[ex.key] = 1;
        if (mode === 'review') {
          var before = g.mistakes.length;
          g.mistakes = g.mistakes.filter(function (x) { return x.k !== ex.key; });
          if (g.mistakes.length < before) g.fixed++;
        }
      } else {
        R.combo = 0;
        if (mode !== 'review' && !g.mistakes.some(function (x) { return x.k === ex.key; })) {
          g.mistakes.push({ k: ex.key, t: Date.now() });
          if (g.mistakes.length > 60) g.mistakes.splice(0, g.mistakes.length - 60);
        }
      }
      if (mode === 'daily' && !R.replay) {
        dd.i = R.i + 1; if (ok) dd.score++;
        if (dd.i >= R.list.length) { dd.done = true; gain += 50; R.bonus = 50; }
      }
      g.xp += gain; R.xp += gain;
      recordDay(); kvSet('state', S);
      sfx(ok ? 'win' : 'click');
      if (mode === 'speed') {
        R.flash = ok ? { cls: 'ok', html: I('check') + ' +5' } : { cls: 'no', html: I('x') + ' Answer: ' + esc(ex.display) };
        show(); return;
      }
      var fb = $('#gym-fb', host);
      fb.innerHTML = '<div class="quiz-feedback show ' + (ok ? 'ok' : 'no') + '">' +
          (ok ? I('check') + ' <b>Correct!</b> +' + gain + ' XP' + (R.combo >= 3 ? ' . ' + R.combo + ' in a row' : '') : I('x') + ' <b>Not quite.</b> The answer is <b>' + esc(ex.display) + '</b>.' + (mode !== 'review' ? ' Saved to your review list.' : '')) +
        '</div>' +
        (ex.visual && ex.hideVisualUntilAnswered ? gymVisual(ex) : '') +
        '<div class="gym-sol"><b>' + I('book') + ' Worked solution</b><ol>' + ex.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
      var last = R.list && R.i >= R.list.length - 1;
      $('#gym-next-row', host).innerHTML = '<div class="gym-2col">' +
        (R.list ? '<button type="button" class="btn ghost" id="gym-quit">' + I('x') + ' Stop</button>' : '<button type="button" class="btn ghost" id="gym-quit">' + I('flag') + ' Finish session</button>') +
        '<button type="button" class="btn amber" id="gym-next">' + (last ? I('trophy') + ' See results' : 'Next ' + I('chevR')) + '</button></div>';
      $('#gym-next', host).onclick = function () { if (R.list) R.i++; show(); window.scrollTo(0, 0); };
      $('#gym-quit', host).onclick = function () { finish(); };
    }
    function finish() {
      if (R.done) return;
      R.done = true;
      var newBest = false;
      if (mode === 'speed' && R.right > g.speedBest) { g.speedBest = R.right; newBest = true; }
      kvSet('state', S);
      var fresh = gymBadges().filter(function (b) { return b.got && R.before.indexOf(b.id) < 0; });
      var big = mode === 'speed' ? R.right + ' correct' : R.right + ' / ' + R.n;
      var msg = mode === 'speed' ? (newBest ? 'New personal best!' : 'Best: ' + g.speedBest)
        : mode === 'daily' ? (R.replay ? 'Replay finished. Today\'s score stays ' + dd.score + ' / 10.' : dd.done ? 'Daily workout complete, +50 XP bonus. See you tomorrow.' : 'You can finish the rest later today.')
        : mode === 'review' ? g.mistakes.length + ' mistakes still waiting.'
        : mode === 'book' ? gymBookDone(p.topic) + ' / ' + (3 * Gym.BOOK_PER) + ' book exercises solved for this skill.'
        : 'Mastery ' + Math.round(100 * Gym.mastery(g.hist[p.topic])) + '% on this skill.';
      var ok = R.n && R.right / R.n >= 0.7;
      host.innerHTML = '<div class="card center gym-result">' +
          '<div class="gym-res-ico ' + (ok || mode === 'speed' ? 'ok' : '') + '">' + I(mode === 'speed' ? 'gauge' : ok ? 'trophy' : 'refresh') + '</div>' +
          '<h2>' + big + '</h2><p class="muted">+' + R.xp + ' XP' + (R.bonus ? ' (includes the 50 XP daily bonus)' : '') + '</p><p><b>' + esc(msg) + '</b></p>' +
        '</div>' +
        gymRankHTML() +
        (fresh.length ? '<div class="group-label">New badges</div><div class="gym-badges">' + fresh.map(function (b) { return '<div class="card gym-badge got"><span>' + I(b.icon) + '</span><b>' + esc(b.name) + '</b><small>' + esc(b.desc) + '</small></div>'; }).join('') + '</div>' : '') +
        '<div class="gym-2col" style="margin-top:10px"><button type="button" class="btn ghost" id="gym-back">' + I('chevL') + ' Gym</button>' +
        '<button type="button" class="btn amber" id="gym-again">' + I('refresh') + ' ' + (mode === 'book' ? 'Skill page' : 'Go again') + '</button></div>';
      if (fresh.length || newBest) sfx('win');
      $('#gym-back', host).onclick = function () { goTab('gym'); };
      $('#gym-again', host).onclick = function () {
        if (mode === 'book') { navStack.pop(); screen = navStack[navStack.length - 1]; render(); return; }
        if (mode === 'review' && !gymS().mistakes.length) { goTab('gym'); return; }
        navStack.pop(); go('gymrun', p);
      };
      window.scrollTo(0, 0);
    }
    if (mode === 'speed') {
      var t0 = Date.now();
      var timer = setInterval(function () {
        if (R.done || !document.getElementById('gym-host')) { clearInterval(timer); return; }
        R.ticks++;
        R.left = Math.max(0, 60 - Math.max(R.ticks, Math.floor((Date.now() - t0) / 1000)));
        var tl = document.getElementById('gym-tleft'), tb = document.getElementById('gym-tbar');
        if (tl) tl.textContent = R.left + ' s';
        if (tb) tb.style.width = (100 * R.left / 60) + '%';
        if (R.left <= 0) { clearInterval(timer); finish(); }
      }, 1000);
    }
    if (R.list && !R.list.length) { finish(); return; }
    show();
  }

  function renderGymFormulas() {
    h(topbar('Formula Sheet', true) +
      '<div class="screen-title">Formula sheet</div>' +
      '<div class="screen-sub">Every formula used in the exercise gym, with the tip that goes with it. Tap a skill to practise it.</div>' +
      Gym.UNITS.map(function (u) {
        return '<div class="group-label">' + esc(u.name) + '</div>' + Gym.topicsInUnit(u.id).map(function (t) {
          return '<div class="card gym-formula gym-fs" data-gtopic="' + t.id + '"><small>' + t.n + '. ' + esc(t.name) + '</small><div class="gym-f">' + esc(t.formula) + '</div><p>' + esc(t.tip) + '</p></div>';
        }).join('');
      }).join('') +
      navbar('levels'));
    $all('[data-gtopic]', app).forEach(function (b) { b.onclick = function () { go('gymtopic', { id: b.getAttribute('data-gtopic') }); }; });
  }

  function renderGymBadges() {
    var bs = gymBadges(), rk = gymRank();
    h(topbar('Badges', true) +
      '<div class="screen-title">Badges and ranks</div>' +
      '<div class="screen-sub">' + bs.filter(function (b) { return b.got; }).length + ' of ' + bs.length + ' badges earned. Earn XP in the gym to climb the ranks.</div>' +
      gymRankHTML() +
      '<div class="gym-badges">' + bs.map(function (b) {
        return '<div class="card gym-badge' + (b.got ? ' got' : '') + '"><span>' + I(b.got ? b.icon : 'lock') + '</span><b>' + esc(b.name) + '</b><small>' + esc(b.desc) + '</small></div>';
      }).join('') + '</div>' +
      '<div class="group-label">Ranks</div><div class="card gym-ranks">' + Gym.RANKS.map(function (x, i) {
        return '<div class="row-between' + (i + 1 === rk.level ? ' on' : '') + '"><span>' + (i + 1) + '. ' + esc(x[1]) + '</span><span class="count">' + x[0] + ' XP</span></div>';
      }).join('') + '</div>' +
      navbar('levels'));
  }

  /* ============================ PRACTICE LAB ============================ */
  var PF = { cat: 'all', lay: 'all', dev: 'all', limit: 30 };
  var PDEV = [['all', 'Any device'], ['lamp', 'Lamps'], ['switch', 'Switches'], ['switch3', '3 / 4-way'], ['outlet', 'Receptacles'], ['gfci', 'GFCI'], ['dimmer', 'Dimmer'], ['fan', 'Fan']];
  function practiceFiltered() {
    return practiceList().filter(function (p) {
      if (PF.cat !== 'all' && p.category !== PF.cat) return false;
      if (PF.lay !== 'all' && p.layout !== PF.lay) return false;
      if (PF.dev !== 'all' && !p.devices.some(function (d) { return d.type === PF.dev || (PF.dev === 'switch3' && d.type === 'switch4') || (PF.dev === 'switch' && d.type === 'switch2'); })) return false;
      return true;
    });
  }
  function renderPracticeLab() {
    var L = (Practice && Practice.LAYOUTS) || {};
    var list = practiceFiltered();
    var builds = practiceList().filter(function (p) { return p.category === 'build'; }).length;
    function chip(group, val, label, n) {
      return '<button type="button" class="pl-chip' + (PF[group] === val ? ' on' : '') + '" data-pf="' + group + ':' + val + '">' + esc(label) + (n != null ? ' <small>' + n + '</small>' : '') + '</button>';
    }
    var shown = list.slice(0, PF.limit);
    h(topbar('Practice Lab', true) +
      '<div class="screen-title">Practice lab</div>' +
      '<div class="screen-sub">' + practiceTotal() + ' hands-on wiring jobs on the live board. Build each circuit in four kinds of enclosure, then take service calls and troubleshoot real faults.</div>' +
      '<div class="pl-stats">' +
        '<div><b>' + practiceDoneCount() + '</b><span>passed</span></div>' +
        '<div><b>' + practiceStarTotal() + '</b><span>stars</span></div>' +
        '<div><b>' + builds + '</b><span>builds</span></div>' +
        '<div><b>' + (practiceTotal() - builds) + '</b><span>service calls</span></div>' +
      '</div>' +
      '<div class="progressbar" style="margin:10px 0 12px"><i style="width:' + (practiceTotal() ? 100 * practiceDoneCount() / practiceTotal() : 0) + '%"></i></div>' +
      '<button type="button" class="btn big amber" id="pl-random">' + I('target') + ' Random unfinished job</button>' +
      '<div class="group-label">Type</div>' +
      '<div class="pl-chips">' + chip('cat', 'all', 'All') + chip('cat', 'build', 'Build it') + chip('cat', 'fix', 'Troubleshoot') + '</div>' +
      '<div class="group-label">Enclosure</div>' +
      '<div class="pl-chips">' + chip('lay', 'all', 'Any') + ['J', 'S', 'L', 'D'].map(function (k) { return chip('lay', k, L[k] ? L[k].short : k); }).join('') + '</div>' +
      '<div class="group-label">Device</div>' +
      '<div class="pl-chips">' + PDEV.map(function (d) { return chip('dev', d[0], d[1]); }).join('') + '</div>' +
      '<div class="group-label">' + list.length + ' job' + (list.length === 1 ? '' : 's') + '</div>' +
      '<div class="card-list">' + shown.map(function (p) {
        var stars = (S.pstars && S.pstars[p.id]) || 0;
        var starsH = '';
        for (var i = 0; i < 3; i++) starsH += '<span class="ws-mini-star' + (i < stars ? ' on' : '') + '">' + I(i < stars ? 'starFill' : 'star') + '</span>';
        var inProg = S.pwork && S.pwork[p.id] && S.pwork[p.id].wires;
        return '<div class="card lesson-row pl-row' + (stars ? ' done' : '') + '" data-pjob="' + esc(p.id) + '">' +
          '<div class="num' + (p.category === 'fix' ? ' pl-fix' : '') + '">' + (stars ? I('check') : p.category === 'fix' ? I('wrench') : p.n) + '</div>' +
          '<div style="flex:1;min-width:0"><h4>' + esc(p.title) + '</h4>' +
          '<div class="lr-sub"><span class="tag">' + esc(L[p.layout] ? L[p.layout].short : p.layout) + '</span><span class="tag">' + esc(p.level) + '</span>' +
          (p.category === 'fix' ? '<span class="tag pl-tag-fix">Service call</span>' : '<span class="tag">' + p.solution.length + ' conductors</span>') +
          (inProg && !stars ? '<span class="tag" style="color:var(--accent)">In progress</span>' : '') +
          '<span class="ws-mini-stars">' + starsH + '</span></div></div>' +
          '<span style="color:var(--muted)">' + I('chevR') + '</span></div>';
      }).join('') + '</div>' +
      (list.length > shown.length ? '<button type="button" class="btn big ghost" id="pl-more">' + I('plus') + ' Show ' + Math.min(30, list.length - shown.length) + ' more (' + (list.length - shown.length) + ' left)</button>' : '') +
      '<div class="tip"><b>Service calls</b> start with a board someone else wired. Read the symptom, lock out, use the tester, remove the bad conductor and rewire it. Only a clean inspection signs the job off.</div>' +
      navbar('workshop'));
    $all('[data-pf]', app).forEach(function (b) {
      b.onclick = function () { var v = b.getAttribute('data-pf').split(':'); PF[v[0]] = v[1]; PF.limit = 30; sfx('click'); renderPracticeLab(); };
    });
    $all('[data-pjob]', app).forEach(function (b) { b.onclick = function () { go('pjob', { id: b.getAttribute('data-pjob') }); }; });
    var more = $('#pl-more', app); if (more) more.onclick = function () { PF.limit += 30; renderPracticeLab(); };
    $('#pl-random', app).onclick = function () {
      var pool = practiceFiltered().filter(function (p) { return !(S.pstars && S.pstars[p.id] > 0); });
      if (!pool.length) pool = practiceFiltered();
      if (!pool.length) { toast('No jobs match these filters', 'info'); return; }
      go('pjob', { id: pool[Math.floor(Math.random() * pool.length)].id });
    };
  }
  function renderPracticeJob(id) {
    var m = Practice.byId(id) || practiceList()[0];
    var L = Practice.LAYOUTS;
    var seq = practiceFiltered(); if (seq.indexOf(m) < 0) seq = practiceList();
    var next = seq[seq.indexOf(m) + 1] || null;
    S.pwork = S.pwork || {}; S.pstars = S.pstars || {};
    var best = S.pstars[m.id] || 0;
    var fix = m.category === 'fix';
    h(topbar('Practice ' + m.n + ' of ' + practiceTotal(), true) +
      '<div class="group-label" style="margin-top:6px">' + esc(L[m.layout].name) + ' &middot; ' + esc(m.level) + ' &middot; ' + m.breaker + ' A &middot; 120 V 60 Hz</div>' +
      '<div class="card' + (fix ? ' pl-call' : '') + '"><div style="font-weight:800;font-size:15.5px;margin-bottom:4px">' + (fix ? I('wrench') + ' Service call: ' : '') + esc(m.title) + '</div>' +
        (fix ? '<div class="pl-symptom"><b>Customer complaint:</b> ' + esc(m.symptom) + '</div><p class="muted" style="margin:6px 0 0">Lock out, find the fault with the tester and the inspection, remove the bad conductor and rewire it. The job is signed off only when the inspection is clean. Stuck? Next wire points at a suspect conductor.</p>'
             : '<p style="margin:0" class="muted">' + esc(m.brief) + '</p>') +
        (best ? '<div class="def" style="margin:8px 0 0"><b>Best result:</b> ' + best + ' / 3 stars</div>' : '') +
      '</div>' +
      '<div id="ws-host"></div>' +
      '<div id="ws-next"></div>' +
      '<div class="row-between" style="margin-top:10px">' +
        '<button type="button" class="btn sm ghost" id="ws-restart">' + I('refresh') + (fix ? ' Reset service call' : ' Fresh board') + '</button>' +
        '<button type="button" class="btn sm ghost" id="ws-demo">' + I('eye') + ' Show finished job</button>' +
      '</div>' +
      navbar('workshop'));
    var host = $('#ws-host', app);
    function showNext() {
      var nx = $('#ws-next', app); if (!nx) return;
      if (!(S.pstars[m.id] > 0) || !next) { nx.innerHTML = ''; return; }
      nx.innerHTML = '<button type="button" class="btn big amber" id="ws-next-btn">' + I('arrowR') + ' Next: ' + esc(next.title) + '</button>';
      $('#ws-next-btn', nx).onclick = function () { go('pjob', { id: next.id }); };
    }
    var inst = Workshop.mount(host, m.id, {
      saved: S.pwork[m.id] || null,
      icon: I, sfx: sfx, toast: toast,
      onSave: function (lite) { S.pwork[m.id] = lite; kvSet('state', S); },
      onComplete: function (mid, stars) {
        if (stars > (S.pstars[mid] || 0)) S.pstars[mid] = stars;
        kvSet('state', S);
        toast((fix ? 'Fault fixed. ' : 'Inspection passed: ') + stars + ' / 3 stars', 'trophy');
        showNext();
      }
    });
    currentSim = { destroy: function () { inst.destroy(); } };
    showNext();
    $('#ws-restart', app).onclick = function () {
      delete S.pwork[m.id];
      kvSet('state', S);
      renderPracticeJob(m.id);
    };
    $('#ws-demo', app).onclick = function () {
      if (inst.state().power) { inst.act('main'); }
      inst.act('autowire');
      toast('Finished job loaded. Study it, then ' + (fix ? 'reset the service call' : 'start a fresh board') + ' and do it yourself.', 'eye');
    };
  }

  /* ============================ WIRING CLASS ============================ */
  var SCREW_FILL = { brass: ['#e0b23a', '#7a5a00'], silver: ['#dfe5ec', '#66717f'], green: ['#36b24f', '#145a22'], dark: ['#3a3d45', '#0b0c0f'], black: ['#1d1f24', '#000'], red: ['#d62828', '#7d0f0f'], white: ['#f4f4f2', '#8d96a8'], wgreen: ['#2e9e44', '#145a22'] };
  function screwDot(kind) {
    var c = SCREW_FILL[kind] || SCREW_FILL.brass;
    var isWire = kind === 'black' || kind === 'red' || kind === 'white' || kind === 'wgreen';
    if (isWire) return '<svg viewBox="0 0 40 20" class="wl-dot"><rect x="2" y="6" width="36" height="8" rx="4" fill="' + c[0] + '" stroke="' + c[1] + '" stroke-width="1.5"/></svg>';
    return '<svg viewBox="0 0 20 20" class="wl-dot"><circle cx="10" cy="10" r="8" fill="' + c[0] + '" stroke="' + c[1] + '" stroke-width="1.6"/><path d="M5.5 5.5 14.5 14.5" stroke="' + c[1] + '" stroke-width="1.8"/></svg>';
  }
  function wclassImg(key) { if (key && key.charAt(0) === '/') return key; return (Workshop && Workshop.IMG && Workshop.IMG[key]) || PART_IMG.switch; }
  var wcGroup = 'all';
  function renderWClass() {
    var ls = (WClass && WClass.LESSONS) || [];
    var grps = WClass && WClass.groups ? WClass.groups() : [];
    if (wcGroup !== 'all' && !grps.some(function (g) { return g.id === wcGroup; })) wcGroup = 'all';
    var applN = WClass && WClass.applianceLessons ? WClass.applianceLessons().length : 0;
    var shown = ls.map(function (l, i) { return { l: l, i: i }; }).filter(function (x) { return !WClass.inGroup || WClass.inGroup(x.l, wcGroup); });
    var lastCat = null;
    h(topbar('Wiring Class', true) +
      '<div class="screen-title">Wiring class</div>' +
      '<div class="screen-sub">Learn how to connect each device and ' + applN + ' real appliances step by step: what every screw does, the rules, then wire it with a guide on the live board, quiz yourself and practise solo.</div>' +
      '<div class="progressbar" style="margin-bottom:8px"><i style="width:' + (ls.length ? 100 * wclassDoneCount() / ls.length : 0) + '%"></i></div>' +
      '<div class="muted" style="font-size:13px;margin-bottom:8px">' + wclassDoneCount() + ' / ' + ls.length + ' lessons completed</div>' +
      (grps.length > 1 ? '<div class="pl-chips wl-chips" id="wl-groups">' + [{ id: 'all', name: 'All', count: ls.length }].concat(grps).map(function (g) {
        return '<button type="button" class="pl-chip' + (wcGroup === g.id ? ' on' : '') + '" data-wgroup="' + esc(g.id) + '">' + esc(g.name) + ' (' + g.count + ')</button>';
      }).join('') + '</div>' : '') +
      '<div class="card-list">' + shown.map(function (x) {
        var l = x.l, i = x.i;
        var done = !!(S.wclass && S.wclass[l.id]);
        var m = l.mission && Workshop ? Workshop.missionById(l.mission) : null;
        var head = '';
        var catKey = l.appl ? l.cat : 'devices';
        if (catKey !== lastCat) {
          lastCat = catKey;
          var g = grps.filter(function (q) { return q.id === catKey; })[0];
          if (g && wcGroup === 'all') head = '<div class="group-label wl-group">' + esc(g.name) + '</div>';
        }
        return head + '<div class="card lesson-row wl-row' + (done ? ' done' : '') + '" data-wlesson="' + esc(l.id) + '">' +
          '<img class="wl-thumb" src="' + wclassImg(l.device) + '" alt="">' +
          '<div style="flex:1"><h4>' + (i + 1) + '. ' + esc(l.title) + '</h4>' +
          (l.sub ? '<div class="wl-sub">' + esc(l.sub) + '</div>' : '') +
          '<div class="lr-sub">' + (m ? '<span class="tag">' + I('cable') + ' Guided wiring: ' + m.solution.length + ' steps</span>' : l.size ? '<span class="tag">' + I('gauge') + ' Live 240 V sizing</span>' : '<span class="tag">' + I('shield') + ' Safety basics</span>') +
          (m && m.plug ? '<span class="tag">' + I('plug') + ' Runs live</span>' : '') +
          '<span class="tag">' + l.quiz.length + ' quiz</span>' +
          (done ? '<span class="tag" style="color:var(--good)">Completed</span>' : '') + '</div></div>' +
          '<span style="color:var(--muted)">' + I(done ? 'check' : 'chevR') + '</span></div>';
      }).join('') + '</div>' +
      navbar('workshop'));
    $all('[data-wgroup]', app).forEach(function (b) { b.onclick = function () { wcGroup = b.getAttribute('data-wgroup'); sfx('click'); render(); }; });
    $all('[data-wlesson]', app).forEach(function (b) { b.onclick = function () { go('wlesson', { id: b.getAttribute('data-wlesson') }); }; });
  }
  function renderWLesson(id) {
    var ls = WClass.LESSONS;
    var L = WClass.lessonById(id);
    var idx = ls.indexOf(L);
    var nextL = ls[idx + 1] || null;
    var m = L.mission ? Workshop.missionById(L.mission) : null;
    var szP = L.size && Appl ? Appl.practiceById(L.size) : null;
    var wired = !m && !szP, answers = {}, sec = 1;
    S.wclass = S.wclass || {};
    h(topbar('Lesson ' + (idx + 1) + ' of ' + ls.length, true) +
      '<div class="card wl-head"><img src="' + wclassImg(L.device) + '" alt=""><div><div class="wl-title">' + esc(L.title) + '</div><div class="muted" style="font-size:13.5px">' + esc(L.goal) + '</div></div></div>' +
      '<div class="group-label">' + (sec++) + '. Know the device</div>' +
      '<div class="card"><p style="margin:0 0 10px">' + esc(L.intro) + '</p>' +
        '<div class="wl-anatomy">' + L.anatomy.map(function (a) {
          return '<div class="wl-part">' + (a.img ? '<img src="' + wclassImg(a.img) + '" alt="">' : '<span class="wl-dot-wrap">' + screwDot(a.dot) + '</span>') +
            '<div><b>' + esc(a.name) + '</b><span>' + esc(a.text) + '</span></div></div>';
        }).join('') + '</div></div>' +
      '<div class="group-label">' + (sec++) + '. Key rules</div>' +
      '<div class="card"><ul class="wl-rules">' + L.rules.map(function (r) { return '<li><span class="ws-ck">' + I('check') + '</span><span>' + esc(r) + '</span></li>'; }).join('') + '</ul></div>' +
      (m ? '<div class="group-label">' + (sec++) + '. Wire it with me</div>' +
        '<div class="tip"><b>How it works:</b> the board shows one conductor at a time. Tap the two glowing terminals to run it, read why, and keep going. When every wire is in, tap MAIN ON to test it live.' +
        (m.plug ? ' The ' + esc(L.title.toLowerCase()) + ' is already plugged in: when the circuit is right it runs at full power.' : '') + '</div>' +
        '<div id="wl-board"></div>' : '') +
      (szP ? '<div class="group-label">' + (sec++) + '. Size it live</div>' +
        '<div class="tip"><b>Hands-on:</b> pick the supply voltage, the breaker and the wire gauge for a ' + szP.length + ' ft run, then energise it. The MNA solver runs the real ' + esc(L.title.toLowerCase()) + ' on your circuit: it must hold, the wire must match the breaker and voltage drop must stay at or below 3 percent.</div>' +
        '<div id="wl-bench"></div><div id="wl-bench-report"></div>' : '') +
      '<div class="group-label">' + (sec++) + '. Check your understanding</div>' +
      '<div id="wl-quiz"></div>' +
      '<div id="wl-finish"></div>' +
      navbar('workshop'));

    function finish() {
      var quizOk = L.quiz.every(function (q, qi) { return answers[qi] === q.a; });
      var fin = $('#wl-finish', app); if (!fin) return;
      if (!(wired && quizOk) && !S.wclass[L.id]) {
        fin.innerHTML = '<div class="card wl-progress muted">' + (m ? (wired ? I('check') + ' Wiring done. ' : 'Finish the guided wiring. ') : szP ? (wired ? I('check') + ' Circuit sized. ' : 'Size the circuit on the live bench. ') : '') + (quizOk ? I('check') + ' Quiz done.' : 'Answer every question correctly to complete the lesson.') + '</div>';
        return;
      }
      if (!S.wclass[L.id]) { S.wclass[L.id] = true; kvSet('state', S); sfx('win'); toast('Lesson complete: ' + L.title, 'trophy'); }
      fin.innerHTML = '<div class="card wl-done"><div class="wl-title" style="color:var(--good)">' + I('trophy') + ' Lesson complete</div>' +
        '<p class="muted" style="margin:4px 0 0">' + (m ? 'Now do it without the guide: no hints, no glowing terminals, a full inspection and up to 3 stars.' : szP ? 'You can size a 240 V circuit. Try the full challenge in the appliance practice.' : 'You know the safety rules. Next, connect your first light.') + '</p>' +
        (m ? '<button type="button" class="btn big amber" id="wl-practice">' + I('cable') + ' Practise solo: ' + esc(m.title) + '</button>' : '') +
        (szP ? '<button type="button" class="btn big amber" id="wl-sizejob">' + I('gauge') + ' ' + esc(szP.title) + '</button>' : '') +
        (nextL ? '<button type="button" class="btn big ' + (m ? 'ghost' : 'amber') + '" id="wl-next">' + I('arrowR') + ' Next lesson: ' + esc(nextL.title) + '</button>' :
          '<button type="button" class="btn big ghost" id="wl-all">' + I('list') + ' All lessons</button>') + '</div>';
      var pr = $('#wl-practice', fin); if (pr) pr.onclick = function () { go(m.category ? 'pjob' : 'wjob', { id: m.id }); };
      var sj = $('#wl-sizejob', fin); if (sj) sj.onclick = function () { go('ajob', { id: szP.id }); };
      var nx = $('#wl-next', fin); if (nx) nx.onclick = function () { go('wlesson', { id: nextL.id }); };
      var al = $('#wl-all', fin); if (al) al.onclick = function () { go('wclass'); };
    }
    function drawQuiz() {
      var host = $('#wl-quiz', app);
      host.innerHTML = L.quiz.map(function (q, qi) {
        var ans = answers[qi];
        return '<div class="card wl-q"><div class="wl-qt">' + (qi + 1) + '. ' + esc(q.q) + '</div>' +
          q.o.map(function (o, oi) {
            var cls = ans === oi ? (oi === q.a ? ' right' : ' wrong') : '';
            return '<button type="button" class="opt wl-opt' + cls + '" data-wq="' + qi + '" data-wo="' + oi + '">' + esc(o) + '</button>';
          }).join('') +
          (ans != null ? '<div class="wl-why ' + (ans === q.a ? 'ok' : 'bad') + '">' + (ans === q.a ? '<b>Correct.</b> ' : '<b>Not quite.</b> ') + esc(q.why) + '</div>' : '') +
          '</div>';
      }).join('');
      $all('[data-wq]', host).forEach(function (b) {
        b.onclick = function () {
          var qi = +b.getAttribute('data-wq'), oi = +b.getAttribute('data-wo');
          answers[qi] = oi;
          sfx(oi === L.quiz[qi].a ? 'probe' : 'trip');
          drawQuiz();
          finish();
        };
      });
    }
    var inst = null;
    if (m) {
      inst = Workshop.mount($('#wl-board', app), m.id, {
        icon: I, sfx: sfx, toast: toast,
        guide: {
          whys: L.whys || m.whys || [],
          onDone: function () { wired = true; toast('It works! The live test passed.', 'check'); finish(); }
        }
      });
      currentSim = { destroy: function () { inst.destroy(); } };
    }
    if (szP) {
      var a0 = Appl.byId(szP.appl[0]);
      var model = { circuits: [{ volts: 120, breaker: 15, awg: '14', length: szP.length, tripped: false, loads: [{ id: a0.id, on: false }] }] };
      var sb = mountBench($('#wl-bench', app), model, {
        noAdd: true, noRemove: true, lock: { length: true },
        extra: function () {
          return '<div class="ap-specs" style="margin-top:8px">' +
            '<div class="ap-spec"><span>Cable run</span><b>' + szP.length + ' ft (fixed)</b></div>' +
            '<div class="ap-spec"><span>Appliance</span><b>' + a0.watts + ' W . ' + a0.volts + ' V . pf ' + a0.pf + (a0.continuous ? ' . continuous' : '') + '</b></div></div>' +
            '<button type="button" class="btn big amber" id="wl-size-test">' + I('power') + ' Energise and inspect</button>';
        },
        onChange: function () {
          var tb = $('#wl-size-test', app); if (!tb) return;
          tb.onclick = function () {
            var c = model.circuits[0];
            var g = Appl.gradeSize(szP, { volts: c.volts, breaker: c.breaker, awg: c.awg });
            c.tripped = false; c.loads[0].burned = false; c.loads[0].on = a0.volts >= c.volts;
            $('#wl-bench-report', app).innerHTML = '<div class="card ws-report ' + (g.pass ? 'pass' : 'fail') + '" id="wl-size-rep"><div class="ws-rep-title">' + (g.pass ? 'Circuit PASSED' : 'Circuit FAILED') + '</div>' +
              '<div class="muted" style="font-size:13px">' + (g.pass ? (g.exact ? 'Exactly the right size: safe and economical.' : 'Safe, but bigger than needed: the smallest correct breaker and wire are best.') : 'Fix the items marked below and energise again.') + '</div>' +
              '<ul class="ws-list">' + g.items.map(function (it) { return '<li class="' + (it.ok ? 'ok' : 'bad') + '"><span class="ws-ck">' + I(it.ok ? 'check' : 'x') + '</span><div><b>' + esc(it.title) + '</b>' + (it.detail ? '<small>' + esc(it.detail) + '</small>' : '') + '</div></li>'; }).join('') + '</ul></div>';
            sfx(g.pass ? 'probe' : 'trip');
            if (g.pass) {
              S.astars = S.astars || {};
              if (g.stars > (S.astars[szP.id] || 0)) { S.astars[szP.id] = g.stars; kvSet('state', S); }
              if (!wired) { wired = true; toast('Circuit sized: it runs safely.', 'check'); }
              finish();
            }
            sb.redraw();
          };
        }
      });
    }
    drawQuiz();
    finish();
  }

  function renderGuide() {
    h(topbar('Reference guide', true) +
      '<div class="screen-title">Electricity reference</div><div class="screen-sub">A compact handbook from first principles to power systems.</div>' +
      '<div class="search-row"><span class="s-ico">' + I('search') + '</span><input id="guide-search" placeholder="Search handbook chapters, formulas, safety..."></div>' +
      '<div class="card-list" id="guide-list"></div>' +
      '<div class="group-label">Real-world hardware catalog (tap to test live)</div>' +
      hwCardsHTML() +
      navbar('levels'));
    var gList = $('#guide-list', app), gSearch = $('#guide-search', app);
    function drawChapters() {
      var q = (gSearch.value || '').trim().toLowerCase();
      var chs = (GUIDE.chapters || []).map(function (c, i) { return { c: c, i: i }; }).filter(function (x) {
        if (!q) return true;
        var hay = (x.c.title + ' ' + JSON.stringify(x.c.body || [])).toLowerCase();
        return hay.indexOf(q) >= 0;
      });
      gList.innerHTML = chs.length ? chs.map(function (x) {
        return '<div class="card lesson-row" data-ch="' + x.i + '"><div class="num">' + (x.i + 1) + '</div>' +
          '<div style="flex:1"><h4>' + esc(x.c.title) + '</h4><p class="muted" style="margin:2px 0 0">' + esc((x.c.body || []).length) + ' sections</p></div>' +
          I('chevR') + '</div>';
      }).join('') : '<div class="card center"><p class="muted" style="margin:0">No matching chapters.</p></div>';
      $all('[data-ch]', gList).forEach(function (b) { b.onclick = function () { go('guideChapter', { id: parseInt(b.getAttribute('data-ch'), 10) }); }; });
    }
    if (gSearch) gSearch.oninput = drawChapters;
    drawChapters();
    bindHardwareCards();
  }
  function renderGuideChapter(i) {
    var c = GUIDE.chapters[i];
    h(topbar(c.title, true) +
      '<div class="screen-title">' + esc(c.title) + '</div>' +
      '<div class="card"><div id="gbody"></div></div>' + navbar('levels'));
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
          if (i === q.answer) { b.classList.add('correct'); correct++; sfx('click'); }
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
      if (pass) { sfx('win'); go('certificate'); }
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
    var totalLabs = (Tools && Tools.FAULT_LABS) ? Tools.FAULT_LABS.length : 6;
    h(topbar('You', true) +
      '<div class="screen-title">Your progress</div>' +
      '<div class="card">' +
        '<div class="field"><label>Your name (for certificate)</label><input id="pname" value="' + esc(S.name) + '" placeholder="Your name" maxlength="40"></div>' +
        '<div class="row-between"><span class="count">Lessons completed</span><b>' + doneCount() + ' / ' + (COURSE ? COURSE.topics.length : 0) + '</b></div>' +
        '<div class="progressbar" style="margin:8px 0"><i style="width:' + (100 * doneCount() / (COURSE ? COURSE.topics.length : 1)) + '%"></i></div>' +
        '<div class="row-between"><span class="count">Wiring class lessons</span><b>' + wclassDoneCount() + ' / ' + wclassTotal() + '</b></div>' +
        '<div class="row-between"><span class="count">Wiring jobs passed</span><b>' + workshopDoneCount() + ' / ' + workshopTotal() + ' (' + workshopStarTotal() + ' stars)</b></div>' +
        '<div class="row-between"><span class="count">Practice lab</span><b>' + practiceDoneCount() + ' / ' + practiceTotal() + ' (' + practiceStarTotal() + ' stars)</b></div>' +
        '<div class="row-between"><span class="count">Appliances studied</span><b>' + applStudied() + ' / ' + applTotal() + '</b></div>' +
        '<div class="row-between"><span class="count">Energy design challenges</span><b>' + enDone() + ' / ' + enChal().length + ' (' + enStars() + ' stars)</b></div>' +
        '<div class="row-between"><span class="count">Appliance challenges</span><b>' + aprDone() + ' / ' + aprList().length + ' (' + aprStars() + ' stars)</b></div>' +
        '<div class="row-between"><span class="count">Fault labs repaired</span><b>' + solvedLabCount() + ' / ' + totalLabs + '</b></div>' +
        '<div class="row-between"><span class="count">Bookmarked lessons</span><b>' + starCount() + '</b></div>' +
        '<div class="row-between"><span class="count">Saved circuits</span><b>' + ((S.savedCircuits || []).length) + '</b></div>' +
        '<div class="row-between"><span class="count">Exercise gym</span><b>Level ' + gymRank().level + ' ' + esc(gymRank().title) + ' (' + gymS().xp + ' XP)</b></div>' +
        '<div class="row-between"><span class="count">Gym exercises solved</span><b>' + gymS().correct + ' (' + gymBookDone() + ' / ' + Gym.bookTotal() + ' book)</b></div>' +
        '<div class="row-between" id="prof-badges" style="cursor:pointer"><span class="count">Badges</span><b>' + gymBadgeCount() + ' / ' + Gym.BADGES.length + ' ' + I('chevR') + '</b></div>' +
        '<div class="row-between"><span class="count">Day streak</span><b>' + I('flame') + ' ' + streak() + '</b></div>' +
        '<div class="row-between"><span class="count">Exam</span><b>' + (examOk ? (S.exam.score + '% ' + I('medal')) : 'Not taken') + '</b></div>' +
      '</div>' +
      (examOk ? '<button class="btn big amber" data-cert="1">' + I('certificate') + ' View certificate</button>'
              : '<button class="btn big" data-exam="1">' + I('target') + ' Take final exam</button>') +
      '<div class="card upd-card" id="upd-card">' + Upd.cardInner() + '</div>' +
      '<div class="two-col" style="margin-top:8px">' +
        '<button class="btn ghost" style="width:100%" id="prof-share">' + I('share') + ' Share progress</button>' +
        '<button class="btn ghost" style="width:100%" data-set="1">' + I('settings') + ' Settings</button>' +
      '</div>' +
      navbar('profile'));
    Upd.bindCard();
    var nm = $('#pname', app); if (nm) nm.oninput = function () { S.name = nm.value; kvSet('state', S); };
    var ps = $('#prof-share', app);
    if (ps) ps.onclick = function () {
      var who = S.name || 'ElecSim Student';
      shareText('ElecSim Progress', who + ' completed ' + doneCount() + '/' + (COURSE ? COURSE.topics.length : 34) +
        ' lessons, passed ' + workshopDoneCount() + '/' + workshopTotal() + ' hands-on wiring jobs and repaired ' + solvedLabCount() + '/' + totalLabs + ' fault labs in ElecSim v' + APP_VERSION + '!');
    };
    $all('[data-cert]', app).forEach(function (b) { b.onclick = function () { go('certificate'); }; });
    $all('[data-exam]', app).forEach(function (b) { b.onclick = function () { go('exam'); }; });
    $all('[data-set]', app).forEach(function (b) { b.onclick = function () { go('settings'); }; });
    var pb = $('#prof-badges', app); if (pb) pb.onclick = function () { go('gymbadges'); };
  }
  function renderSettings() {
    var sndOn = S.sound !== false;
    h(topbar('Settings', true) +
      '<div class="screen-title">Settings</div>' +
      '<div class="card">' +
        '<div class="row-between"><span>Theme</span><button class="btn sm ghost" id="th">' + I(S.theme === 'day' ? 'moon' : 'sun') + ' ' + (S.theme === 'day' ? 'Night' : 'Day') + '</button></div>' +
        '<div class="divider"></div>' +
        '<div class="row-between"><span>Tactile sound &amp; haptics</span><button class="btn sm ghost" id="set-snd">' + I(sndOn ? 'volume' : 'mute') + ' ' + (sndOn ? 'Enabled' : 'Muted') + '</button></div>' +
        '<div class="divider"></div>' +
        '<div class="row-between"><span>App updates</span><button class="btn sm ghost" id="set-upd">' + I('refresh') + ' Check for updates</button></div>' +
        '<div class="divider"></div>' +
        '<div class="row-between"><span>Reset progress</span><button class="btn sm" style="border-color:var(--bad);color:var(--bad)" id="rst">' + I('trash') + ' Reset</button></div>' +
        '<p class="note" style="margin-top:8px">Resets lesson completions, quiz scores, fault labs and saved circuits. Cannot be undone.</p>' +
      '</div>' +
      '<button class="btn big ghost" data-h="1">Back</button>' + navbar('profile'));
    $('#th', app).onclick = function () { toggleTheme(); };
    $('#set-snd', app).onclick = function () { toggleSound(); };
    $('#set-upd', app).onclick = function () { Upd.sheet = true; Upd.check(true); };
    $('#rst', app).onclick = function () { S = defaultState(); S.theme = document.documentElement.dataset.theme; kvSet('state', S); toast('Progress reset', 'check'); goTab('home'); };
    $all('[data-h]', app).forEach(function (b) { b.onclick = function () { goTab('profile'); }; });
  }

  /* ============================ APP UPDATES ============================= */
  // Real-time update prompts. In the Android app the native ElecUpdater bridge
  // checks the public GitHub release on launch, on resume, every 10 minutes
  // while open and every 30 minutes in the background (notification). When a
  // newer build exists we show a banner + sheet: download (with progress,
  // SHA-256 + signature verified natively) and install via the system
  // installer. In a plain browser we query the same release directly.
  var UPD_REPO = 'lifeemotorola/APK-Maker';
  var UPD_API = 'https://api.github.com/repos/' + UPD_REPO + '/releases/tags/apk-downloads';
  var Upd = {
    phase: 'idle', result: null, info: null, pct: 0, done: 0, total: 0, msg: '', sheet: false,
    native: function () { return window.ElecUpdater && typeof window.ElecUpdater.check === 'function' ? window.ElecUpdater : null; },
    root: function () { return document.getElementById('upd-root'); },
    readInfo: function () {
      var n = Upd.native();
      if (n) { try { Upd.info = JSON.parse(n.info()); } catch (e) { Upd.info = null; } }
      if (Upd.info && Upd.info.last && !Upd.result) Upd.result = Upd.info.last;
      return Upd.info;
    },
    init: function () {
      var n = Upd.native();
      if (n) {
        Upd.readInfo();
        if (Upd.info && Upd.info.busy) Upd.phase = 'downloading';
        if (Upd.info && Upd.info.ready) Upd.phase = 'ready';
        if (Upd.info && Upd.info.openUpdate) Upd.sheet = true;
        Upd.paint();
        if (!Upd.info || Upd.info.auto !== false) n.check(false);
      } else {
        fetch('/build.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (b) {
          Upd.info = { code: b ? b.code : 0, name: b ? b.name : APP_VERSION, commit: b ? b.commit : '', builtAt: b ? b.time : '', auto: true, bridge: false };
        }).catch(function () { Upd.info = { code: 0, name: APP_VERSION, commit: '', bridge: false }; });
      }
    },
    check: function (force) {
      var n = Upd.native();
      Upd.phase = 'checking'; Upd.msg = ''; Upd.paint();
      if (n) { n.check(!!force); return; }
      // Browser preview: read the same public release.
      fetch(UPD_API, { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (rel) {
        var a = (rel.assets || []).filter(function (x) { return x.name === 'ElecSim.apk'; })[0];
        var latest = null;
        if (a) {
          latest = { url: a.browser_download_url, size: a.size, date: a.updated_at };
          String(a.label || '').split(';').forEach(function (p) { var i = p.indexOf('='); if (i > 0) latest[p.slice(0, i)] = p.slice(i + 1); });
          latest.code = parseInt(latest.code, 10) || 0;
        }
        var cur = (Upd.info && Upd.info.code) || 0;
        Upd.onEvent('result', JSON.stringify({ ok: true, available: !!latest && latest.code > cur && cur > 0, latest: latest, currentCode: cur, checkedAt: Date.now(), browser: true }));
      }).catch(function (e) {
        Upd.onEvent('error', JSON.stringify({ message: 'Could not reach the update server (' + e.message + ').' }));
      });
    },
    start: function () {
      var n = Upd.native();
      if (!n) { if (Upd.result && Upd.result.latest) { try { window.open(Upd.result.latest.url, '_blank'); } catch (e) {} } return; }
      if (Upd.phase === 'ready') { n.install(); return; }
      Upd.phase = 'downloading'; Upd.pct = 0; Upd.msg = ''; Upd.paint();
      n.download();
    },
    setAuto: function (on) {
      var n = Upd.native();
      if (n) n.setAuto(!!on);
      if (Upd.info) Upd.info.auto = !!on;
      if (on) Upd.check(false);
    },
    snooze: function () {
      var l = Upd.result && Upd.result.latest;
      S.updSnooze = { code: l ? l.code : 0, until: Date.now() + 6 * 3600 * 1000 };
      kvSet('state', S);
      Upd.sheet = false; Upd.paint();
    },
    snoozed: function () {
      var l = Upd.result && Upd.result.latest, z = S.updSnooze;
      return !!(l && z && z.code === l.code && Date.now() < z.until);
    },
    onEvent: function (type, json) {
      var d = {};
      try { d = typeof json === 'string' ? JSON.parse(json || '{}') : (json || {}); } catch (e) { d = {}; }
      if (type === 'result') {
        var wasAvail = Upd.result && Upd.result.available && Upd.result.latest && Upd.result.latest.code;
        Upd.result = d;
        if (Upd.phase !== 'downloading' && Upd.phase !== 'installing' && Upd.phase !== 'ready') { Upd.phase = d.available ? 'available' : 'current'; Upd.msg = ''; }
        if (d.available && wasAvail !== d.latest.code && !Upd.snoozed()) { sfx('win'); }
      } else if (type === 'progress') {
        Upd.phase = 'downloading'; Upd.done = d.done || 0; Upd.total = d.total || 0;
        Upd.pct = Upd.total ? Math.min(100, Math.round(100 * Upd.done / Upd.total)) : 0;
      } else if (type === 'ready') {
        Upd.phase = 'ready'; Upd.pct = 100;
      } else if (type === 'permission') {
        Upd.phase = 'ready'; Upd.msg = 'Allow "Install unknown apps" for ElecSim, then come back: installation continues automatically.';
      } else if (type === 'installing') {
        Upd.phase = 'installing'; Upd.msg = 'Confirm the update in the Android installer. Your progress is kept.';
      } else if (type === 'installed') {
        Upd.phase = 'current'; Upd.msg = 'Update installed.';
      } else if (type === 'error') {
        Upd.phase = 'error'; Upd.msg = d.message || 'Update failed.';
        Upd.sheet = true;
      } else if (type === 'offline') {
        if (Upd.phase === 'checking') Upd.phase = 'idle';
      } else if (type === 'open') {
        Upd.sheet = true;
        if (!Upd.result || !Upd.result.available) Upd.check(false);
      }
      Upd.paint();
    },
    fmtSize: function (b) { return b > 0 ? (b / 1048576).toFixed(1) + ' MB' : ''; },
    latest: function () { return Upd.result && Upd.result.latest; },
    paint: function () {
      var root = Upd.root();
      if (root) {
        var l = Upd.latest();
        var avail = Upd.result && Upd.result.available;
        var showBanner = avail && !Upd.sheet && !Upd.snoozed() && Upd.phase !== 'current';
        var busy = Upd.phase === 'downloading' || Upd.phase === 'installing';
        var html = '';
        if (showBanner || (busy && !Upd.sheet)) {
          html += '<div class="upd-banner" id="upd-banner"><span class="upd-ico">' + I('refresh') + '</span>' +
            '<div class="upd-bt"><b>' + (busy ? (Upd.phase === 'installing' ? 'Installing update' : 'Downloading update ' + Upd.pct + '%') : 'Update available') + '</b>' +
            '<span>ElecSim ' + esc(l ? l.version || '' : '') + ' (build ' + (l ? l.code : '') + ')</span></div>' +
            '<button type="button" class="btn sm amber" id="upd-open">' + (busy ? 'View' : 'Update') + '</button>' +
            (busy ? '' : '<button type="button" class="btn sm ghost" id="upd-later" aria-label="Later">' + I('x') + '</button>') + '</div>';
        }
        if (Upd.sheet) {
          var notes = (l && l.notes) || [];
          var cur = Upd.info || {};
          var primary = Upd.phase === 'ready' ? 'Install now' : Upd.phase === 'error' ? 'Try again' : Upd.phase === 'downloading' ? 'Downloading...' : Upd.phase === 'installing' ? 'Waiting for installer...' : Upd.native() ? 'Download and install' : 'Download APK';
          html += '<div class="upd-shade" id="upd-shade"><div class="upd-sheet" role="dialog" aria-label="App update">' +
            '<div class="row-between"><div class="wl-title">' + I('refresh') + ' ' + (avail ? 'Update available' : Upd.phase === 'checking' ? 'Checking for updates' : 'App updates') + '</div>' +
            '<button type="button" class="btn sm ghost" id="upd-close" aria-label="Close">' + I('x') + '</button></div>' +
            (l && avail ? '<div class="upd-vers"><div><span>Installed</span><b>' + esc(cur.name || APP_VERSION) + '</b><small>build ' + (cur.code || '-') + '</small></div>' +
              '<span class="upd-arrow">' + I('chevR') + '</span>' +
              '<div><span>New</span><b>' + esc(l.version || '') + '</b><small>build ' + l.code + (l.size ? ' . ' + Upd.fmtSize(l.size) : '') + '</small></div></div>' +
              (notes.length ? '<div class="group-label" style="margin:10px 0 4px">What is new</div><ul class="upd-notes">' + notes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '') +
              (l.date ? '<p class="muted" style="font-size:12px;margin:6px 0 0">Published ' + esc(String(l.date).replace('T', ' ').replace('Z', ' UTC')) + (l.commit ? ' from commit ' + esc(String(l.commit).slice(0, 7)) : '') + '</p>' : '')
              : '<p class="muted">' + (Upd.phase === 'checking' ? 'Contacting the update server...' : Upd.phase === 'error' ? '' : 'You have the latest version.') + '</p>') +
            (Upd.phase === 'downloading' || Upd.phase === 'ready' ? '<div class="progressbar upd-prog"><i style="width:' + Upd.pct + '%"></i></div><div class="muted" style="font-size:12px">' + (Upd.total ? Upd.fmtSize(Upd.done) + ' of ' + Upd.fmtSize(Upd.total) : '') + (Upd.phase === 'ready' ? ' Verified (SHA-256 and signature).' : '') + '</div>' : '') +
            (Upd.msg ? '<div class="upd-msg ' + (Upd.phase === 'error' ? 'bad' : '') + '">' + esc(Upd.msg) + '</div>' : '') +
            (avail || Upd.phase === 'error' ? '<button type="button" class="btn big amber" id="upd-go"' + (busy ? ' disabled' : '') + '>' + I('arrowR') + ' ' + primary + '</button>' : '<button type="button" class="btn big ghost" id="upd-recheck">' + I('refresh') + ' Check again</button>') +
            (avail && !busy ? '<button type="button" class="btn big ghost" id="upd-snooze">Remind me later</button>' : '') +
            '<p class="note" style="margin-top:8px">Updates come from the official ElecSim build on GitHub. Your lessons, stars and saved circuits stay on the phone and are kept after updating.</p>' +
            '</div></div>';
        }
        root.innerHTML = html;
        var q = function (id) { return document.getElementById(id); };
        if (q('upd-open')) q('upd-open').onclick = function () { Upd.sheet = true; Upd.paint(); };
        if (q('upd-later')) q('upd-later').onclick = function () { Upd.snooze(); };
        if (q('upd-close')) q('upd-close').onclick = function () { Upd.sheet = false; Upd.paint(); };
        if (q('upd-snooze')) q('upd-snooze').onclick = function () { Upd.snooze(); toast('We will remind you in 6 hours.', 'clock'); };
        if (q('upd-recheck')) q('upd-recheck').onclick = function () { Upd.check(true); };
        if (q('upd-go')) q('upd-go').onclick = function () {
          if (Upd.phase === 'error' && !(Upd.result && Upd.result.available)) { Upd.check(true); return; }
          Upd.start();
        };
      }
      var card = document.getElementById('upd-card');
      if (card) { card.innerHTML = Upd.cardInner(); Upd.bindCard(); }
    },
    cardInner: function () {
      var i = Upd.info || { name: APP_VERSION }, r = Upd.result, l = r && r.latest;
      var when = r && r.checkedAt ? new Date(r.checkedAt) : (i.lastCheck ? new Date(i.lastCheck) : null);
      var status = Upd.phase === 'checking' ? 'Checking...' : r && r.available ? 'Update available: ' + (l.version || '') + ' (build ' + l.code + ')' : Upd.phase === 'error' ? 'Check failed' : r ? 'Up to date' : 'Not checked yet';
      return '<div class="row-between"><b>' + I('refresh') + ' App updates</b><span class="tag' + (r && r.available ? ' upd-tag-new' : '') + '">' + esc(status) + '</span></div>' +
        '<div class="ap-spec"><span>Installed version</span><b>' + esc(i.name || APP_VERSION) + (i.code ? ' (build ' + i.code + ')' : '') + '</b></div>' +
        (i.commit ? '<div class="ap-spec"><span>Source commit</span><b>' + esc(String(i.commit).slice(0, 7)) + '</b></div>' : '') +
        '<div class="ap-spec"><span>Last checked</span><b>' + (when ? esc(when.toLocaleString()) : 'Never') + '</b></div>' +
        (i.bridge ? '<div class="row-between" style="margin-top:6px"><span>Check automatically</span><button type="button" class="btn sm ' + (i.auto !== false ? 'amber' : 'ghost') + '" id="upd-auto">' + (i.auto !== false ? 'On' : 'Off') + '</button></div>' +
          '<p class="note" style="margin:4px 0 0">On: checks when you open the app, every 10 minutes while it is open and every 30 minutes in the background, with a notification.</p>' : '<p class="note" style="margin:6px 0 0">Automatic updates run in the installed Android app.</p>') +
        '<div class="two-col" style="margin-top:8px"><button type="button" class="btn ghost" style="width:100%" id="upd-check">' + I('refresh') + ' Check now</button>' +
        (r && r.available ? '<button type="button" class="btn amber" style="width:100%" id="upd-card-go">' + I('arrowR') + ' Update</button>' : '<span></span>') + '</div>';
    },
    bindCard: function () {
      var c = document.getElementById('upd-check'); if (c) c.onclick = function () { Upd.check(true); };
      var a = document.getElementById('upd-auto'); if (a) a.onclick = function () { Upd.setAuto(!(Upd.info && Upd.info.auto !== false)); Upd.paint(); };
      var g = document.getElementById('upd-card-go'); if (g) g.onclick = function () { Upd.sheet = true; Upd.paint(); };
    }
  };
  window.ElecUpdate = Upd;

  /* ============================== BOOT ================================== */
  function boot() {
    Promise.all([loadCourse(), loadGuide(), kvGet('state')]).then(function (res) {
      if (res[2]) S = Object.assign(defaultState(), res[2]);
      if (!S.theme) S.theme = 'day';
      document.documentElement.dataset.theme = S.theme;
      render();
      recordDay();
      try { Upd.init(); } catch (e) { console.error(e); }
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
