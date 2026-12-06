/* WoodCraft Studio - the 3D workshop flow.
 * Pick a project, a wood and a joint, then: measure and saw every part,
 * glue and clamp the joints, sand through the grits and brush on a stain and
 * finish. Every step is scored with the rules in craft.js. Progress is saved
 * after each action, so a build can be resumed after leaving the app. */
(function () {
  'use strict';
  var WC = window.WC, D = WC.D, C = WC.C, G = WC.G, I = WC.I, esc = WC.esc;
  function S() { return WC.S; }
  var STAGES = [['cut', 'saw', 'Measure and cut'], ['assemble', 'glue', 'Join and glue'], ['sand', 'sand', 'Sand'], ['finish', 'brush', 'Finish'], ['done', 'star', 'Done']];
  var GRIT_TIP = {
    80: 'Coarse. Removes saw marks and levels the joints.',
    120: 'Medium. Removes the scratches left by 80 grit.',
    180: 'Fine. The wood starts to feel smooth.',
    220: 'Very fine. The last pass before the finish.'
  };
  var bench = null, no3d = false, W = {}, timers = [];
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function proj() { return D.project(S().wb.project); }
  function spec() { return D.species(S().wb.species); }
  function panel() { return document.getElementById('ws-panel'); }
  function has3d() { return !!(window.THREE && window.WoodBench && window.WoodBench.supported()); }

  /* -------------------------------- sound --------------------------------- */
  var AC = null, noiseBuf = null, lastSand = 0;
  function ac() {
    if (!S().sound) return null;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      if (!noiseBuf) {
        noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.5, AC.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      return AC;
    } catch (e) { return null; }
  }
  function noise(dur, freq, q, gain) {
    var a = ac(); if (!a) return;
    var s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), t = a.currentTime;
    s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(a.destination); s.start(t); s.stop(t + dur + 0.05);
  }
  var sfx = {
    saw: function () { noise(0.2, 2200 + Math.random() * 800, 1.1, 0.35); },
    sand: function () { var n = Date.now(); if (n - lastSand > 90) { lastSand = n; noise(0.14, 4800, 0.6, 0.1); } },
    brush: function () { var n = Date.now(); if (n - lastSand > 120) { lastSand = n; noise(0.16, 1500, 0.5, 0.05); } },
    knock: function () { noise(0.09, 260, 2.5, 0.7); }
  };

  /* -------------------------------- setup --------------------------------- */
  function bestJoint(p) { return Object.keys(p.joints).sort(function (a, b) { return p.joints[b] - p.joints[a]; })[0]; }
  function ws() {
    var u = WC.UI.ws;
    if (!u) { var p = D.PROJECTS[0]; u = WC.UI.ws = { project: p.id, species: p.woods[0], joint: bestJoint(p) }; }
    return u;
  }
  function setupView() {
    var u = ws(), p = D.project(u.project), sp = D.species(u.species);
    var woods = p.woods.concat(D.SPECIES.map(function (s) { return s.id; }).filter(function (id) { return p.woods.indexOf(id) < 0; }));
    var jl = Object.keys(p.joints).sort(function (a, b) { return p.joints[b] - p.joints[a]; });
    var stock = C.projectStock(p, sp);
    var h = '<h1>3D workshop</h1><p class="muted" style="margin-top:4px">Build a real piece step by step: measure and saw each part, glue the joints, sand through the grits and brush on a finish. The wood grain is generated from real species data.</p>';
    if (!has3d()) h += '<div class="card" style="margin-top:10px"><div class="row" style="color:var(--amber2)">' + I('warn') + '<b>3D is not available on this device</b></div><p class="small muted" style="margin:6px 0 0">You can still do every step from the controls below the view.</p></div>';
    h += '<div class="sec-title"><h2>1. Choose a project</h2></div><div class="list">' + D.PROJECTS.map(function (x) {
      return '<button type="button" class="item" data-act="ws-proj" data-id="' + x.id + '" style="' + (x.id === p.id ? 'box-shadow:inset 0 0 0 2px var(--amber)' : '') + '"><span class="ico-box">' + I(x.id === p.id ? 'check' : 'cube') + '</span>' +
        '<span class="grow"><b>' + esc(x.name) + '</b><small>' + WC.level(x.level) + ' . ' + WC.plural(x.parts.length, 'part') + ' . ' + x.hours + ' h in real life</small></span></button>';
    }).join('') + '</div>';
    h += '<div class="sec-title"><h2>2. Choose the wood</h2><span class="muted">' + esc(sp.name) + '</span></div><div class="pick-row">' + woods.map(function (id) {
      var s = D.species(id);
      return '<button type="button" class="pick' + (id === sp.id ? ' on' : '') + '" data-act="ws-sp" data-id="' + id + '">' + WC.sw(id, 184, 104, null, 'sw') + '<span>' + esc(s.name) + (p.woods.indexOf(id) >= 0 ? '<small>Recommended</small>' : '') + '</span></button>';
    }).join('') + '</div>';
    if (p.food && ['pine', 'cedar', 'poplar', 'basswood', 'redoak', 'ash'].indexOf(sp.id) >= 0) h += '<p class="note" style="color:var(--amber2)">' + esc(sp.name) + ' is open-pored or soft: not ideal for a cutting board. You can still try it.</p>';
    h += '<div class="sec-title"><h2>3. Choose the joint</h2></div><div class="list">' + jl.map(function (j) {
      var J = D.joint(j), r = p.joints[j];
      return '<button type="button" class="item" data-act="ws-joint" data-id="' + j + '" style="' + (j === u.joint ? 'box-shadow:inset 0 0 0 2px var(--amber)' : '') + '"><span class="ico-box">' + I(j === u.joint ? 'check' : 'joint') + '</span>' +
        '<span class="grow"><b>' + esc(J.name) + '</b><small>' + (r >= 3 ? 'Best choice for this project' : r === 2 ? 'Good choice' : 'Works, but weaker') + ' . difficulty ' + J.difficulty + '</small></span></button>';
    }).join('') + '</div>';
    h += '<div class="card" style="margin-top:12px"><div class="kv"><span>Wood to buy (with waste)</span><b>' + C.round(stock.boardFeet, 1) + ' board feet</b></div><div class="kv"><span>Finished weight</span><b>' + C.round(stock.kg, 1) + ' kg</b></div>' +
      '<div class="kv"><span>Hardness</span><b>' + sp.janka + ' lbf' + (sp.janka > 1800 ? ', more saw strokes' : sp.janka < 600 ? ', cuts easily' : '') + '</b></div></div>';
    h += '<button type="button" class="btn big amber" data-act="ws-start">' + I('play') + ' Start building</button>';
    var b = S().builds;
    if (b.length) {
      h += '<div class="sec-title"><h2>Your finished builds</h2><span class="muted">' + b.length + '</span></div><div class="list">' + b.slice(0, 8).map(function (x) {
        var px = D.project(x.project), sx = D.species(x.species);
        return '<div class="item"><span class="ico-box" style="font-weight:700;font-size:15px">' + x.total + '</span><span class="grow"><b>' + esc(px ? px.name : x.project) + '</b><small>' + esc(sx ? sx.name : '') + ' . ' + esc(C.title(x.total)) + ' . ' + esc(new Date(x.date).toLocaleDateString()) + '</small></span>' + stars(C.starsFor(x.total), 14) + '</div>';
      }).join('') + '</div>';
    }
    return { title: '3D workshop', html: h };
  }
  function stars(n, size) {
    var h = '<span class="level">';
    for (var i = 1; i <= 3; i++) h += I('star', i <= n ? 'fill' : 'fill off').replace('class="i', 'style="width:' + (size || 14) + 'px;height:' + (size || 14) + 'px" class="i');
    return h + '</span>';
  }
  WC.ACTS['ws-proj'] = function (el) { var u = ws(), p = D.project(el.dataset.id); u.project = p.id; u.joint = bestJoint(p); if (p.woods.indexOf(u.species) < 0) u.species = p.woods[0]; WC.refresh(); };
  WC.ACTS['ws-sp'] = function (el) { ws().species = el.dataset.id; WC.refresh(); };
  WC.ACTS['ws-joint'] = function (el) { ws().joint = el.dataset.id; WC.refresh(); };
  WC.ACTS['ws-start'] = function () {
    var u = ws();
    S().wb = { project: u.project, species: u.species, joint: u.joint, stage: 'cut', cuts: {}, fitted: [], glued: false, sand: { 80: 0, 120: 0, 180: 0, 220: 0 }, sandOrder: [], stain: 'none', finish: null, coats: 0, coverage: 0, scores: {}, started: Date.now() };
    WC.save(); WC.render();
  };
  // From the gallery / learn pages: preset the setup and open the workshop.
  WC.ACTS.build = function (el) {
    var p = D.project(el.dataset.project);
    function open() {
      WC.UI.ws = { project: p.id, species: el.dataset.species || p.woods[0], joint: el.dataset.joint && p.joints[el.dataset.joint] ? el.dataset.joint : bestJoint(p) };
      WC.setTab('workshop', true);
    }
    var wb = S().wb;
    if (wb && wb.stage !== 'done') {
      WC.confirmSheet('Start a new build?', 'Your ' + D.project(wb.project).name.toLowerCase() + ' build is still in progress. Starting a new one scraps it.', 'Start new', function () { S().wb = null; WC.save(); open(); }, true);
    } else { S().wb = null; open(); }
  };

  /* ------------------------------ build view ------------------------------ */
  function buildView() {
    var wb = S().wb, p = proj(), sp = spec(), si = stageIndex();
    var h = '<div class="ws"><div class="ws-stage" id="ws-stage"><div class="ws-hud"><div class="ws-steps">' + STAGES.map(function (s, i) {
      return '<span class="' + (i === si ? 'on' : i < si ? 'done' : '') + '" title="' + s[2] + '">' + I(i < si ? 'check' : s[1]) + '</span>';
    }).join('') + '</div><div class="ws-mini"><button type="button" data-act="ws-spin" id="ws-spin" aria-label="Spin the piece">' + I('spin') + '</button><button type="button" data-act="ws-quit" aria-label="Leave this build">' + I('x') + '</button></div></div>' +
      '<div class="ws-readout" id="ws-readout" hidden></div><div class="no3d" id="ws-loading" style="position:absolute;inset:0;display:grid;place-items:center">' + (has3d() ? '<span><span class="busy"></span> Preparing the ' + esc(sp.name.toLowerCase()) + '...</span>' : '<span>' + I('cube') + '<br>3D view not available. Use the controls below.</span>') + '</div></div>' +
      '<div class="ws-panel" id="ws-panel"></div></div>';
    return {
      title: p.name, sub: sp.name + ' . ' + D.joint(wb.joint).name, html: h, fixed: true,
      mount: function (root) {
        W = { mark: 0, target: 0, strokes: 0, need: 1, locked: false, grit: 80, drying: false, busy: false, spin: false };
        renderPanel();
        later(function () {
          var stage = root.querySelector('#ws-stage');
          no3d = !has3d();
          if (!no3d) {
            try { bench = window.WoodBench.mount(stage, { D: D, C: C, G: G, project: p, species: sp, onRub: onRub, onPick: onPick }); }
            catch (e) { console.error(e); no3d = true; }
          }
          if (no3d) bench = stubBench();
          var ld = root.querySelector('#ws-loading'); if (ld && !no3d) ld.remove();
          restore();
          renderPanel();
        }, 40);
        return function () { timers.forEach(clearTimeout); timers = []; if (bench) bench.destroy(); bench = null; };
      }
    };
  }
  function stubBench() {
    var n = function () {};
    return { stageCut: n, addToPile: n, clearStock: n, setMark: n, setSaw: n, finishCut: function (pt, cb) { if (cb) later(cb, 60); }, stageAssembly: n, fitPart: function (id, cb) { if (cb) later(cb, 60); },
      placeFitted: n, setNext: n, setClamps: n, setRough: n, setFinish: n, setMode: n, turntable: n, snapshot: function () { return ''; }, destroy: n, hasPart: function () { return false; } };
  }
  function stageIndex() { var st = S().wb.stage; for (var i = 0; i < STAGES.length; i++) if (STAGES[i][0] === st) return i; return 0; }
  function allIds() { return proj().parts.map(function (p) { return p.id; }); }
  function restore() {
    var wb = S().wb, p = proj();
    if (wb.stage === 'cut') {
      p.parts.forEach(function (pt) { if (pt.id in wb.cuts) bench.addToPile(pt); });
      startPartCut();
      return;
    }
    bench.stageAssembly();
    bench.placeFitted(wb.stage === 'assemble' ? wb.fitted : allIds());
    if (wb.stage === 'assemble') { highlightNext(); return; }
    bench.setRough(C.roughnessFor(wb.sand));
    if (wb.stage === 'sand') { bench.setMode('sand'); return; }
    applyFinishVisual();
    if (wb.stage === 'finish') bench.setMode('brush');
    else { bench.setMode('orbit'); bench.turntable(true); W.spin = true; }
  }
  function renderPanel() {
    var el = panel(); if (!el) return;
    var st = S().wb.stage;
    if (st === 'cut') panelCut(el);
    else if (st === 'assemble') panelAssemble(el);
    else if (st === 'sand') panelSand(el);
    else if (st === 'finish') panelFinish(el);
    else panelDone(el);
    WC.fillSwatches(el);
    var sb = document.getElementById('ws-spin'); if (sb) sb.classList.toggle('on', !!W.spin);
  }
  function setStage(st) {
    S().wb.stage = st; WC.save();
    var steps = document.querySelectorAll('.ws-steps span'), si = stageIndex();
    [].forEach.call(steps, function (s, i) { s.className = i === si ? 'on' : i < si ? 'done' : ''; s.innerHTML = I(i < si ? 'check' : STAGES[i][1]); });
    var pe = document.getElementById('ws-panel'); if (pe) pe.scrollTop = 0;
  }

  /* --------------------------------- cut ---------------------------------- */
  function curCutPart() { var wb = S().wb; return proj().parts.filter(function (pt) { return !(pt.id in wb.cuts); })[0]; }
  function startPartCut() {
    var pt = curCutPart(); readout('');
    if (!pt) { bench.clearStock(); renderPanel(); return; }
    var d = WC.stockDims(pt);
    W.target = d.len; W.strokes = 0; W.need = C.strokesFor(spec(), pt); W.locked = false;
    W.mark = d.len + (Math.random() < 0.5 ? -1 : 1) * (15 + Math.round(Math.random() * 30));
    bench.stageCut(pt, 150); bench.setMark(W.mark);
    readout();
  }
  function readout(txt) {
    var r = document.getElementById('ws-readout'); if (!r) return;
    if (txt === '') { r.hidden = true; return; }
    if (S().wb.stage !== 'cut' || !curCutPart()) { r.hidden = true; return; }
    r.hidden = false;
    r.textContent = S().challenge ? 'Read the tape: target ' + WC.L(W.target) : 'Pencil mark at ' + WC.L(W.mark) + '   target ' + WC.L(W.target);
  }
  function cutRows() {
    var wb = S().wb, nxt = curCutPart();
    return '<div class="parts-list">' + proj().parts.map(function (pt) {
      var d = WC.stockDims(pt), done = pt.id in wb.cuts, err = wb.cuts[pt.id];
      return '<div class="part-row' + (done ? ' done' : '') + (nxt && nxt.id === pt.id ? ' cur' : '') + '"><span class="st">' + I(done ? 'check' : 'saw') + '</span><span class="grow">' + esc(pt.name) + ' <small>' + WC.L(d.len) + '</small></span>' +
        (done ? '<small>' + (err === 0 ? 'exact' : (err > 0 ? '+' : '') + C.round(err, 1) + ' mm') + '</small>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function panelCut(el) {
    var pt = curCutPart(), p = proj(), wb = S().wb, n = p.parts.length, k = Object.keys(wb.cuts).length;
    if (!pt) {
      var acc = cutScore();
      el.innerHTML = '<h2>All ' + n + ' parts are cut</h2><p class="lead">Average accuracy ' + Math.round(acc * 100) + ' percent. Accurate parts make tight joints.</p>' + cutRows() +
        '<button type="button" class="btn big amber" data-act="ws-to-assemble">' + I('glue') + ' Next: join and glue</button>';
      return;
    }
    var inch = S().units === 'in', steps = inch ? [-6.35, -0.79375, 0.79375, 6.35] : [-10, -1, 1, 10];
    var labels = inch ? ['- 1/4', '- 1/32', '+ 1/32', '+ 1/4'] : ['- 10', '- 1', '+ 1', '+ 10'];
    el.innerHTML = '<div class="row-between"><h2>Cut ' + esc(pt.name.toLowerCase()) + '</h2><span class="tag">Part ' + (k + 1) + ' of ' + n + '</span></div>' +
      '<p class="lead">Target length <b style="color:var(--amber2)">' + WC.L(W.target) + '</b>. The tape is hooked on the left end of the board. Move the pencil line to the target, then saw.</p>' +
      '<input type="range" id="cut-range" min="' + (W.target - 70) + '" max="' + (W.target + 70) + '" step="0.5" value="' + W.mark + '"' + (W.locked ? ' disabled' : '') + ' aria-label="Pencil mark position">' +
      '<div class="nudge">' + steps.map(function (s, i) { return '<button type="button" class="btn sm" data-nudge="' + s + '"' + (W.locked ? ' disabled' : '') + '>' + labels[i] + '</button>'; }).join('') + '</div>' +
      '<div class="saw-pad" id="saw-pad" role="button" aria-label="Saw: drag back and forth"><span class="knob" id="saw-knob">' + I('saw') + '</span><span class="lbl" id="saw-lbl">Drag the saw back and forth</span></div>' +
      '<div class="row-between small" style="margin-top:6px"><span class="muted">Strokes <b id="saw-n">' + W.strokes + '</b> of ' + W.need + (spec().janka > 1800 ? ' (hard wood)' : '') + '</span><span id="saw-pct" class="muted">' + Math.round(W.strokes / W.need * 100) + ' percent</span></div>' +
      '<div style="margin-top:4px" id="saw-bar">' + WC.bar(W.strokes / W.need) + '</div>' +
      cutRows() +
      '<button type="button" class="btn ghost wide" style="margin-top:10px" data-act="ws-quick">' + I('play') + ' Quick cut the remaining parts</button>' +
      '<p class="note">Tip: measure twice, cut once. A cut within half a millimetre is perfect.</p>';
    var range = el.querySelector('#cut-range');
    range.addEventListener('input', function () { setMark(parseFloat(range.value)); });
    [].forEach.call(el.querySelectorAll('[data-nudge]'), function (b) { b.onclick = function () { setMark(W.mark + parseFloat(b.dataset.nudge)); range.value = W.mark; WC.haptic(6); }; });
    bindSawPad(el.querySelector('#saw-pad'), el.querySelector('#saw-knob'));
  }
  function setMark(v) {
    if (W.locked) return;
    W.mark = Math.max(W.target - 70, Math.min(W.target + 70, Math.round(v * 100) / 100));
    bench.setMark(W.mark); readout();
  }
  function bindSawPad(pad, knob) {
    var drag = null;
    function place(x) {
      var r = pad.getBoundingClientRect(), half = knob.offsetWidth / 2, cx = Math.max(r.left + half, Math.min(r.right - half, x));
      knob.style.left = (cx - r.left - half) + 'px';
      return ((cx - r.left - half) / Math.max(1, r.width - 2 * half)) * 2 - 1;
    }
    place(pad.getBoundingClientRect().left + pad.offsetWidth / 2);
    pad.addEventListener('pointerdown', function (e) {
      try { pad.setPointerCapture(e.pointerId); } catch (x) {}
      drag = { x: e.clientX, dir: 0, travel: 0, moved: 0 };
      ac();
    });
    pad.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x; drag.x = e.clientX; drag.moved += Math.abs(dx);
      var n = place(e.clientX), dir = dx > 0 ? 1 : dx < 0 ? -1 : drag.dir;
      if (dir !== drag.dir && drag.dir !== 0) { if (drag.travel > 24) stroke(n); drag.travel = 0; }
      drag.dir = dir; drag.travel += Math.abs(dx);
      if (!W.locked || W.strokes < W.need) bench.setSaw(W.strokes / W.need, Math.asin(Math.max(-1, Math.min(1, n))));
    });
    function up() {
      if (drag) { if (drag.travel > 24) stroke(0); else if (drag.moved < 6) stroke(0); }
      drag = null;
    }
    pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', function () { drag = null; });
  }
  function stroke(n) {
    var pt = curCutPart(); if (!pt || W.strokes >= W.need) return;
    if (!W.locked) {
      W.locked = true;
      var el = panel(); [].forEach.call(el.querySelectorAll('#cut-range,[data-nudge]'), function (b) { b.disabled = true; });
    }
    W.strokes++; sfx.saw(); WC.haptic(8);
    var prog = W.strokes / W.need;
    bench.setSaw(prog, Math.asin(Math.max(-1, Math.min(1, n || 0))));
    var a = document.getElementById('saw-n'); if (a) a.textContent = W.strokes;
    var b = document.getElementById('saw-pct'); if (b) b.textContent = Math.round(prog * 100) + ' percent';
    var c = document.getElementById('saw-bar'); if (c) c.innerHTML = WC.bar(prog);
    if (W.strokes >= W.need) completeCut(pt);
  }
  function completeCut(pt) {
    var wb = S().wb, err = Math.round((W.mark - W.target) * 10) / 10;
    wb.cuts[pt.id] = err; WC.save();
    WC.toast(C.cutVerdict(err) + ' (' + (err > 0 ? '+' : '') + err + ' mm)', Math.abs(err) <= 1.5 ? 'check' : 'warn');
    WC.haptic(25); readout('');
    var lb = document.getElementById('saw-lbl'); if (lb) lb.textContent = 'Cut!';
    bench.finishCut(pt, function () { startPartCut(); renderPanel(); });
  }
  WC.ACTS['ws-quick'] = function () {
    var wb = S().wb;
    bench.clearStock();
    proj().parts.forEach(function (pt) {
      if (pt.id in wb.cuts) return;
      wb.cuts[pt.id] = Math.round((Math.random() * 2.4 - 1.2) * 2) / 2;
      bench.addToPile(pt);
    });
    WC.save(); readout(''); renderPanel();
  };
  function cutScore() {
    var wb = S().wb, ids = Object.keys(wb.cuts);
    if (!ids.length) return 0;
    return ids.reduce(function (s, k) { return s + C.cutAccuracy(wb.cuts[k]); }, 0) / ids.length;
  }

  /* ------------------------------- assemble -------------------------------- */
  WC.ACTS['ws-to-assemble'] = function () {
    setStage('assemble'); bench.stageAssembly(); bench.placeFitted(S().wb.fitted); highlightNext(); renderPanel();
  };
  function nextFit() { var wb = S().wb; return proj().parts.filter(function (pt) { return wb.fitted.indexOf(pt.id) < 0; })[0]; }
  function highlightNext() { var n = nextFit(); bench.setNext(n ? n.id : null); }
  function fit(id) {
    if (W.busy) return;
    W.busy = true;
    bench.fitPart(id, function () {
      var wb = S().wb;
      if (wb.fitted.indexOf(id) < 0) wb.fitted.push(id);
      WC.save(); W.busy = false; sfx.knock(); WC.haptic(20);
      highlightNext(); renderPanel();
    });
  }
  function onPick(id) {
    var wb = S().wb; if (!wb) return;
    if (wb.stage !== 'assemble') return;
    var n = nextFit();
    if (n && n.id === id) fit(id);
    else if (wb.fitted.indexOf(id) >= 0) WC.toast('That part is already in place');
    else if (n) WC.toast('Fit the glowing part next: ' + n.name.toLowerCase());
  }
  function jointNote() {
    var wb = S().wb, p = proj(), r = p.joints[wb.joint] || 0, J = D.joint(wb.joint);
    return r >= 3 ? J.name + ' is the ideal joint for a ' + p.name.toLowerCase() + '.' : r === 2 ? J.name + ' is a good, strong choice here.' : J.name + ' works, but it is weaker than the best options for this project.';
  }
  function panelAssemble(el) {
    var wb = S().wb, p = proj(), J = D.joint(wb.joint), n = nextFit(), done = wb.fitted.length, total = p.parts.length;
    var h = '<div class="row-between"><h2>Join and glue</h2><span class="tag">' + done + ' of ' + total + ' fitted</span></div>';
    h += '<div class="card" style="margin-top:8px;display:flex;gap:12px;align-items:center"><span class="ico-box">' + I('joint') + '</span><div class="grow"><b>' + esc(J.name) + '</b><div class="small muted">' + esc(J.about) + '</div></div></div>';
    if (n) {
      h += '<p class="lead">Spread a thin, even layer of glue on both faces, then fit the parts in order. Tap the glowing part in 3D or use the button.</p>' +
        '<button type="button" class="btn big amber" data-act="ws-fit"' + (W.busy ? ' disabled' : '') + '>' + I('glue') + ' Glue and fit ' + esc(n.name.toLowerCase()) + '</button>';
    } else if (!wb.glued) {
      h += '<p class="lead">Everything is dry-fitted and glued. Clamp it square and leave the glue to cure.</p>' +
        '<button type="button" class="btn big amber" data-act="ws-clamp" id="ws-clamp"' + (W.busy ? ' disabled' : '') + '>' + I('clamp') + ' Clamp and let it dry</button><div id="dry-bar" style="margin-top:8px"></div>';
    } else {
      var sc = C.jointScore(p, wb.joint);
      h += '<div class="card" style="margin-top:10px"><div class="row" style="color:var(--green)">' + I('check') + '<b>Glue-up complete</b></div><p class="small" style="margin:6px 0 0">' + esc(jointNote()) + ' Joint score ' + Math.round(sc * 100) + ' percent.</p></div>' +
        '<button type="button" class="btn big amber" data-act="ws-to-sand">' + I('sand') + ' Next: sanding</button>';
    }
    h += '<div class="parts-list">' + p.parts.map(function (pt) {
      var f = wb.fitted.indexOf(pt.id) >= 0;
      return '<div class="part-row' + (f ? ' done' : '') + (n && n.id === pt.id ? ' cur' : '') + '"><span class="st">' + I(f ? 'check' : 'dot') + '</span><span class="grow">' + esc(pt.name) + '</span></div>';
    }).join('') + '</div><p class="note">Squeeze-out is a good sign: it means there is enough glue. Wipe it off with a damp cloth before it dries, or it will block the finish.</p>';
    el.innerHTML = h;
  }
  WC.ACTS['ws-fit'] = function () { var n = nextFit(); if (n) fit(n.id); };
  WC.ACTS['ws-clamp'] = function (btn) {
    if (W.busy) return;
    W.busy = true; btn.disabled = true; bench.setClamps(true); WC.haptic(30); sfx.knock();
    var t0 = Date.now(), dur = 3200;
    (function tick() {
      var k = Math.min(1, (Date.now() - t0) / dur), b = document.getElementById('dry-bar');
      if (b) b.innerHTML = WC.bar(k) + '<div class="small muted" style="margin-top:4px">Glue drying: ' + Math.round(k * 60) + ' of 60 minutes (sped up)</div>';
      if (k < 1) { later(tick, 80); return; }
      bench.setClamps(false);
      var wb = S().wb; wb.glued = true; wb.scores.joint = C.jointScore(proj(), wb.joint); WC.save();
      W.busy = false; renderPanel();
    })();
  };

  /* --------------------------------- sand ---------------------------------- */
  WC.ACTS['ws-to-sand'] = function () { setStage('sand'); W.grit = firstOpenGrit(); bench.setMode('sand'); bench.setRough(C.roughnessFor(S().wb.sand)); renderPanel(); };
  function firstOpenGrit() { var s = S().wb.sand; for (var i = 0; i < C.GRITS.length; i++) if ((s[C.GRITS[i]] || 0) < 0.999) return C.GRITS[i]; return 220; }
  function areaFactor() { return Math.max(0.7, Math.min(2.2, C.projectArea(proj()) / 0.3)); }
  var saveSoon = 0;
  function onRub(dist, mode) {
    var wb = S().wb; if (!wb) return;
    if (mode === 'sand' && wb.stage === 'sand') {
      var g = W.grit, before = wb.sand[g] || 0;
      wb.sand[g] = Math.min(1, before + dist / (1700 * areaFactor()));
      if (wb.sandOrder[wb.sandOrder.length - 1] !== g) wb.sandOrder.push(g);
      bench.setRough(C.roughnessFor(wb.sand)); sfx.sand();
      if (before < 0.999 && wb.sand[g] >= 0.999) {
        WC.haptic(30);
        var nx = C.GRITS[C.GRITS.indexOf(g) + 1];
        WC.toast(g + ' grit done.' + (nx ? ' Switch to ' + nx + '.' : ' Silky smooth.'), 'check');
        renderPanel();
      } else updateGrits();
    } else if (mode === 'brush' && wb.stage === 'finish') {
      if (W.drying || !wb.finish) return;
      wb.coverage = Math.min(1, wb.coverage + dist / (1300 * areaFactor()));
      sfx.brush();
      if (wb.coverage >= 1) {
        wb.coats++; wb.coverage = 0; W.drying = true;
        var f = D.finish(wb.finish);
        WC.toast('Coat ' + wb.coats + ' done. Drying (' + f.dry + ' h in real life)...', 'clock'); WC.haptic(30);
        applyFinishVisual(); renderPanel();
        later(function () { W.drying = false; renderPanel(); }, 1600);
      } else { applyFinishVisual(); updateCoverage(); }
    }
    clearTimeout(saveSoon); saveSoon = later(WC.save, 600);
  }
  function updateGrits() {
    var wb = S().wb;
    C.GRITS.forEach(function (g) { var b = document.querySelector('[data-grit="' + g + '"] .bar i'); if (b) b.style.width = Math.round((wb.sand[g] || 0) * 100) + '%'; });
  }
  function panelSand(el) {
    var wb = S().wb, anyDone = C.GRITS.some(function (g) { return (wb.sand[g] || 0) >= 0.999; });
    var h = '<div class="row-between"><h2>Sand it smooth</h2><span class="tag">' + W.grit + ' grit</span></div>' +
      '<p class="lead">' + (no3d ? 'Rub the wood below with your finger, along the grain.' : 'Rub the wood in the 3D view with your finger, along the grain. Drag outside the piece to turn it.') + ' Work through the grits from coarse to fine.</p>' +
      '<div class="grits">' + C.GRITS.map(function (g) {
        return '<button type="button" class="grit' + (g === W.grit ? ' on' : '') + '" data-act="ws-grit" data-id="' + g + '" data-grit="' + g + '"><b>' + g + '</b><small>' + ['Coarse', 'Medium', 'Fine', 'Extra fine'][C.GRITS.indexOf(g)] + '</small>' + WC.bar(wb.sand[g] || 0) + '</button>';
      }).join('') + '</div>' +
      '<p class="note" style="margin-top:8px">' + esc(GRIT_TIP[W.grit]) + '</p>' + rubPad('sand') +
      '<button type="button" class="btn big ' + (wb.sand[220] >= 0.999 ? 'amber' : 'ghost') + '" data-act="ws-sand-done"' + (anyDone ? '' : ' disabled') + '>' + I('brush') + ' Done sanding: apply the finish</button>' +
      '<p class="note">Skipping grits leaves deep scratches that show up under the finish. Stopping before 180 leaves the surface rough.</p>';
    el.innerHTML = h; bindRubPad(el);
  }
  // Fallback rub surface when the device has no WebGL.
  function rubPad(kind) {
    if (!no3d) return '';
    return '<div class="lab-swatch" id="rub-pad" style="height:110px;margin-top:10px;touch-action:none;display:grid;place-items:center;color:#fff;text-shadow:0 1px 3px #000" data-sw="' + S().wb.species + '" data-w="600" data-h="200">Rub here to ' + (kind === 'sand' ? 'sand' : 'brush') + '</div>';
  }
  function bindRubPad(el) {
    var pad = el.querySelector('#rub-pad'); if (!pad) return;
    var last = null, kind = S().wb.stage === 'sand' ? 'sand' : 'brush';
    pad.addEventListener('pointerdown', function (e) { last = { x: e.clientX, y: e.clientY }; try { pad.setPointerCapture(e.pointerId); } catch (x) {} });
    pad.addEventListener('pointermove', function (e) { if (!last) return; var d = Math.hypot(e.clientX - last.x, e.clientY - last.y); last = { x: e.clientX, y: e.clientY }; if (d > 0.5) onRub(d, kind); });
    pad.addEventListener('pointerup', function () { last = null; });
  }
  WC.ACTS['ws-grit'] = function (el) { W.grit = +el.dataset.id; WC.haptic(8); renderPanel(); };
  WC.ACTS['ws-sand-done'] = function () {
    var wb = S().wb, r = C.sandScore(wb.sand, wb.sandOrder);
    wb.scores.sand = r.score; wb.sandNotes = r.notes;
    function go() {
      setStage('finish');
      if (!wb.finish) wb.finish = proj().food ? 'mineral' : proj().outdoor ? 'spar' : 'danish';
      bench.setMode('brush'); applyFinishVisual(); WC.save(); renderPanel();
    }
    if (r.finest < 180) WC.confirmSheet('Stop sanding at ' + r.finest + ' grit?', 'The surface is still rough and will look blotchy under a finish. Most makers sand to 180 or 220.', 'Finish anyway', go);
    else go();
  };

  /* -------------------------------- finish --------------------------------- */
  function applyFinishVisual() {
    var wb = S().wb, f = wb.finish ? D.finish(wb.finish) : null, st = D.stain(wb.stain || 'none');
    var applied = wb.coats > 0 || wb.coverage > 0, cov = wb.coats > 0 ? 1 : wb.coverage;
    var tint = C.finishTint(applied ? f : null, applied ? st : null, cov);
    bench.setFinish(tint, applied ? f : null, cov, Math.max(1, wb.coats));
  }
  function updateCoverage() {
    var b = document.getElementById('coat-bar'); if (b) b.innerHTML = WC.bar(S().wb.coverage);
    var t = document.getElementById('coat-pct'); if (t) t.textContent = Math.round(S().wb.coverage * 100) + ' percent covered';
  }
  function panelFinish(el) {
    var wb = S().wb, p = proj(), f = wb.finish ? D.finish(wb.finish) : null, locked = wb.coats > 0 || wb.coverage > 0;
    var h = '<div class="row-between"><h2>Stain and finish</h2><span class="tag">' + WC.plural(wb.coats, 'coat') + '</span></div>';
    if (!locked) {
      h += '<label class="fl">Stain' + (p.food ? ' (not for food surfaces)' : '') + '</label><div class="pick-row">' + D.STAINS.map(function (s) {
        return '<button type="button" class="pick' + (s.id === (wb.stain || 'none') ? ' on' : '') + '" data-act="ws-stain" data-id="' + s.id + '">' + WC.sw(wb.species, 184, 104, { tint: C.finishTint(null, s, 1) }, 'sw') + '<span>' + esc(s.name) + '</span></button>';
      }).join('') + '</div>';
      h += '<label class="fl">Finish</label><div class="pick-row">' + D.FINISHES.map(function (x) {
        return '<button type="button" class="pick' + (f && x.id === f.id ? ' on' : '') + '" data-act="ws-fin" data-id="' + x.id + '">' + WC.sw(wb.species, 184, 104, { tint: C.finishTint(x, D.stain(wb.stain || 'none'), 1), sheen: x.sheen }, 'sw') +
          '<span>' + esc(x.name) + (x.food ? '<small>Food safe</small>' : x.outdoor ? '<small style="color:var(--blue)">Outdoor</small>' : '') + '</span></button>';
      }).join('') + '</div>';
    } else {
      h += '<div class="card" style="margin-top:8px"><div class="kv"><span>Stain</span><b>' + esc(D.stain(wb.stain || 'none').name) + '</b></div><div class="kv"><span>Finish</span><b>' + esc(f.name) + '</b></div><div class="kv"><span>Recommended</span><b>' + f.coats + ' coats, ' + f.dry + ' h apart</b></div></div>';
    }
    if (f) {
      h += '<p class="lead" style="margin-top:10px">' + (W.drying ? 'Letting the coat dry...' : 'Brush the finish on by rubbing ' + (no3d ? 'the wood below' : 'the piece in 3D') + ', with long strokes along the grain. Each full cover is one coat.') + '</p>' +
        '<div id="coat-bar">' + WC.bar(wb.coverage) + '</div><div class="row-between small" style="margin-top:4px"><span class="muted" id="coat-pct">' + Math.round(wb.coverage * 100) + ' percent covered</span><span class="muted">Coat ' + (wb.coats + 1) + '</span></div>' + rubPad('brush');
      if (p.food && !f.food) h += '<p class="note" style="color:var(--red)">' + esc(f.name) + ' is not food safe. A cutting board needs mineral oil, tung oil, wax or shellac.</p>';
      if (p.outdoor && !f.outdoor) h += '<p class="note" style="color:var(--amber2)">This piece lives outdoors: an exterior finish such as spar varnish lasts much longer.</p>';
    }
    h += '<button type="button" class="btn big ' + (f && wb.coats >= f.coats ? 'amber' : 'ghost') + '" data-act="ws-finish-done"' + (wb.coats >= 1 && !W.drying ? '' : ' disabled') + '>' + I('star') + ' Finish the piece</button>';
    if (locked) h += '<button type="button" class="btn ghost wide" style="margin-top:8px" data-act="ws-strip">' + I('refresh') + ' Strip it and choose again</button>';
    el.innerHTML = h; bindRubPad(el);
  }
  WC.ACTS['ws-stain'] = function (el) { S().wb.stain = el.dataset.id; WC.save(); applyFinishVisual(); renderPanel(); };
  WC.ACTS['ws-fin'] = function (el) { S().wb.finish = el.dataset.id; WC.save(); applyFinishVisual(); renderPanel(); };
  WC.ACTS['ws-strip'] = function () { var wb = S().wb; wb.coats = 0; wb.coverage = 0; WC.save(); applyFinishVisual(); renderPanel(); };
  WC.ACTS['ws-finish-done'] = function () {
    var wb = S().wb, p = proj(), f = D.finish(wb.finish);
    var fr = C.finishScore(p, f, wb.coats, wb.stain);
    wb.scores.cut = cutScore(); wb.scores.finish = fr.score;
    if (wb.scores.joint == null) wb.scores.joint = C.jointScore(p, wb.joint);
    if (wb.scores.sand == null) wb.scores.sand = C.sandScore(wb.sand, wb.sandOrder).score;
    wb.finishNotes = fr.notes;
    wb.total = C.totalScore(wb.scores);
    setStage('done');
    S().builds.unshift({ project: wb.project, species: wb.species, joint: wb.joint, finish: wb.finish, stain: wb.stain, total: wb.total, date: Date.now() });
    S().builds = S().builds.slice(0, 40);
    WC.save(); bench.setMode('orbit'); bench.turntable(true); W.spin = true;
    WC.haptic(60); renderPanel();
  };

  /* --------------------------------- done ---------------------------------- */
  function panelDone(el) {
    var wb = S().wb, p = proj(), sc = wb.scores, total = wb.total || 0, r = 52, circ = 2 * Math.PI * r;
    var notes = [];
    var bad = Object.keys(wb.cuts).filter(function (k) { return Math.abs(wb.cuts[k]) > 1.5; });
    if (bad.length) notes.push(WC.plural(bad.length, 'part') + ' cut more than 1.5 mm off: the joints show gaps.');
    if ((p.joints[wb.joint] || 0) < 3) notes.push(jointNote());
    notes = notes.concat(wb.sandNotes || [], wb.finishNotes || []);
    var rows = [['Measuring and cutting', sc.cut, 35], ['Joinery', sc.joint, 20], ['Sanding', sc.sand, 25], ['Finish', sc.finish, 20]];
    el.innerHTML = '<div class="score-ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="' + r + '" fill="none" stroke="#3a2b20" stroke-width="10"/><circle cx="60" cy="60" r="' + r + '" fill="none" stroke="#e0a458" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + circ + '" stroke-dashoffset="' + (circ * (1 - total / 100)) + '"/></svg><b>' + total + '</b></div>' +
      '<div class="stars">' + [1, 2, 3].map(function (i) { return I('star', i <= C.starsFor(total) ? 'fill' : 'fill off'); }).join('') + '</div>' +
      '<h2 style="text-align:center;margin-top:6px">' + esc(C.title(total)) + '</h2><p class="lead" style="text-align:center">' + esc(p.name) + ' in ' + esc(spec().name.toLowerCase()) + ', ' + esc(D.finish(wb.finish).name.toLowerCase()) + '</p>' +
      '<div class="card">' + rows.map(function (x) { return '<div style="margin:6px 0"><div class="row-between small"><span>' + x[0] + '</span><b>' + Math.round((x[1] || 0) * x[2]) + ' / ' + x[2] + '</b></div>' + WC.bar(x[1] || 0) + '</div>'; }).join('') + '</div>' +
      (notes.length ? '<div class="card"><b>How to do even better</b><ul class="upd-notes" style="margin-top:6px">' + notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>' : '<div class="card"><div class="row" style="color:var(--green)">' + I('check') + '<b>Flawless work. Nothing to improve.</b></div></div>') +
      '<button type="button" class="btn big amber" data-act="ws-photo">' + I('camera') + ' Save a photo to My photos</button>' +
      '<div class="two" style="margin-top:8px"><button type="button" class="btn ghost" data-act="ws-refinish">' + I('brush') + ' Try another finish</button><button type="button" class="btn ghost" data-act="ws-new">' + I('plus') + ' New build</button></div>';
  }
  WC.ACTS['ws-photo'] = function (btn) {
    var wb = S().wb, p = proj(), sp = spec();
    var url = bench && bench.snapshot(1400);
    if (!url) { WC.toast('No 3D picture available on this device', 'warn'); return; }
    btn.disabled = true;
    WC.addPhotoBlob(WC.Store.dataURLToBlob(url), {
      title: p.name + ' in ' + sp.name.toLowerCase(), species: sp.id, category: p.id === 'board' ? 'kitchen' : 'furniture', score: wb.total, src: 'build',
      notes: '3D workshop build. ' + D.joint(wb.joint).name + ', ' + D.stain(wb.stain || 'none').name.toLowerCase() + ', ' + D.finish(wb.finish).name.toLowerCase() + ' (' + WC.plural(wb.coats, 'coat') + '). Score ' + wb.total + ' of 100.'
    }).then(function () { WC.toast('Saved to My photos', 'check'); btn.innerHTML = I('check') + ' Saved to My photos'; })
      .catch(function (e) { btn.disabled = false; WC.toast(e.message || 'Could not save', 'warn'); });
  };
  WC.ACTS['ws-refinish'] = function () {
    var wb = S().wb; wb.coats = 0; wb.coverage = 0; wb.scores.finish = null;
    setStage('finish'); bench.turntable(false); W.spin = false; bench.setMode('brush'); applyFinishVisual(); renderPanel();
  };
  WC.ACTS['ws-new'] = function () { var wb = S().wb; WC.UI.ws = { project: wb.project, species: wb.species, joint: wb.joint }; S().wb = null; WC.save(); WC.render(); };
  WC.ACTS['ws-spin'] = function (el) { W.spin = !W.spin; bench.turntable(W.spin); el.classList.toggle('on', W.spin); };
  WC.ACTS['ws-quit'] = function () {
    var wb = S().wb;
    if (wb.stage === 'done') { WC.ACTS['ws-new'](); return; }
    WC.confirmSheet('Scrap this build?', 'Your progress on this ' + proj().name.toLowerCase() + ' is lost. To keep it, just switch tabs: the build is saved.', 'Scrap it', function () { S().wb = null; WC.save(); WC.render(); }, true);
  };

  WC.VIEWS.workshop = function () { return S().wb ? buildView() : setupView(); };
  window.WoodWorkshop = { stubBench: stubBench, bench: function () { return bench; } };
})();
