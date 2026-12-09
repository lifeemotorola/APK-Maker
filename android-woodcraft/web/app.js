/* WoodCraft Studio - app shell: navigation, gallery, learn, my photos,
 * settings and app updates. The 3D workshop lives in workshop.js and
 * registers itself on window.WC before boot. */
(function () {
  'use strict';
  var D = window.WoodData, C = window.WoodCraft, G = window.WoodGrain, Store = window.WoodStore;
  var APP_VERSION = '1.0';

  /* ------------------------------- helpers -------------------------------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var ICONS = {
    gallery: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/><path d="M8 7h7M8 11h5"/>',
    bench: '<path d="M2 9h20v3H2z"/><path d="M4 12v9M20 12v9M4 17h16"/><path d="M7 9V6h4v3"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    heart: '<path d="M12 20s-7-4.4-9.2-8.6C1.3 8.4 3 5 6.4 5c2 0 3.6 1.2 4.6 2.6h2C14 6.2 15.6 5 17.6 5 21 5 22.7 8.4 21.2 11.4 19 15.6 12 20 12 20z"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chevL: '<path d="M15 5l-7 7 7 7"/>',
    chevR: '<path d="M9 5l7 7-7 7"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M8 11h6M11 8v6"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M8 11h6"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/>',
    arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    ruler: '<path d="M3 16L16 3l5 5L8 21z"/><path d="M7 12l2 2M10 9l2 2M13 6l2 2"/>',
    saw: '<path d="M2 17L15 6h3v5L6 20z"/><path d="M18 6l3-1v6h-3"/><path d="M5 18l1-1M8 15.5l1-1M11 13l1-1M14 10.5l1-1"/>',
    chisel: '<path d="M15 3l6 6-3 3-6-6z"/><path d="M12 9l-8 8 3 3 8-8"/>',
    gouge: '<path d="M15 3l6 6-3 3-6-6z"/><path d="M12 9l-7 7c-1.5 1.5-1 3.5 1 4 1 .3 2-.2 3-1l7-7"/>',
    knife: '<path d="M3 21l8-8"/><path d="M11 13l9-9c1 3-1 7-5 9l-2 2z"/>',
    mallet: '<path d="M14.5 2.5l7 7-4 4-7-7z"/><path d="M12.5 11.5l-9 9"/>',
    plane: '<path d="M3 17h18l-2-6H9l-2-4H4z"/><path d="M12 11l3-5h3"/>',
    scraper: '<rect x="4" y="7" width="16" height="10" rx="1"/><path d="M7 17v2M11 17v2M15 17v2"/>',
    rasp: '<path d="M4 20L18 6l2 2L6 22z"/><path d="M18 6l2-3 1 1-1 3"/><path d="M8 17l1 1M11 14l1 1M14 11l1 1"/>',
    clamp: '<path d="M5 3v18"/><path d="M5 4h9v3M5 20h9v-6"/><path d="M14 7v3M12 10h4"/>',
    sand: '<rect x="4" y="8" width="16" height="7" rx="1.5"/><path d="M5 18h1M9 18h1M13 18h1M17 18h1"/>',
    drill: '<path d="M3 8h11l3 2v1l-3 2H3z"/><path d="M17 10.5h5"/><path d="M6 13l-1 8h4l1-8"/>',
    jigsaw: '<path d="M4 6h12a3 3 0 0 1 3 3v3H8L4 9z"/><path d="M10 12v8M9 20h2"/>',
    circular: '<circle cx="12" cy="13" r="7"/><circle cx="12" cy="13" r="1.5"/><path d="M4 6h16"/>',
    router: '<path d="M7 3h10v4H7z"/><path d="M5 7h14l-2 9H7z"/><path d="M12 16v5"/>',
    sander: '<path d="M5 14h14v4H5z"/><path d="M8 14V9a4 4 0 0 1 8 0v5"/>',
    lathe: '<path d="M2 18h20"/><path d="M4 18V9h4v9M16 18v-7h4v7"/><path d="M8 13h8"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    tape: '<rect x="3" y="6" width="13" height="13" rx="3"/><circle cx="9.5" cy="12.5" r="2.5"/><path d="M16 15h5v3h-5"/>',
    square: '<path d="M4 3v18h17v-5H9V3z"/>',
    gauge: '<path d="M3 10h15v4H3z"/><path d="M18 8v8h3V8z"/>',
    calipers: '<path d="M4 4h16v4H4z"/><path d="M6 8v12l3-4V8M14 8v8l3 4V8"/>',
    tree: '<path d="M12 21V11"/><path d="M12 3c4 2 6 5 6 8a6 6 0 0 1-12 0c0-3 2-6 6-8z"/>',
    rings: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2"/>',
    joint: '<path d="M3 14h4l-1.5-6h5L9 14h6l-1.5-6h5L17 14h4v6H3z"/>',
    drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    brush: '<path d="M18 3l3 3-9 9-3-3z"/><path d="M9 12c-3 0-5 2-5 5 0 1.5-1 2.5-2 3 3 1 7 0 8.5-2 1-1.5 1-3.5-1.5-6z"/>',
    glue: '<path d="M9 8h6v13H9z"/><path d="M10 8V5l2-3 2 3v3"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    tip: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/>',
    spin: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 12l9-5M12 12v10M12 12L3 7"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
    food: '<path d="M7 3v8a2 2 0 0 0 4 0V3M9 11v10M16 3c-2 1-3 4-3 7h3v11"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    weight: '<path d="M6 8h12l2 12H4z"/><circle cx="12" cy="5" r="2"/>',
    hand: '<path d="M9 11V5a1.5 1.5 0 0 1 3 0v6M12 10V4a1.5 1.5 0 0 1 3 0v7M15 9a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 14a1.5 1.5 0 0 1 2.5-1.6L9 15V8a1.5 1.5 0 0 1 3 0"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    dot: '<circle cx="12" cy="12" r="3"/>'
  };
  function I(n, cls) { return '<svg class="i' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[n] || ICONS.dot) + '</svg>'; }
  function level(n) { var h = '<span class="level" aria-label="Level ' + n + ' of 5">'; for (var i = 1; i <= 5; i++) h += I('star', i <= n ? 'fill' : 'fill off'); return h + '</span>'; }
  function bar(frac) { return '<div class="bar"><i style="width:' + Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%"></i></div>'; }
  function L(mm) { return C.fmtLen(mm, S.units); }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  var toastT = 0;
  function toast(msg, icon) {
    var t = $('toast'); t.innerHTML = (icon ? I(icon) : '') + '<span>' + esc(msg) + '</span>'; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function haptic(ms) { if (!S.haptic) return; try { if (window.Android && window.Android.haptic) window.Android.haptic(ms || 12); else if (navigator.vibrate) navigator.vibrate(ms || 12); } catch (e) {} }
  function share(title, text) {
    try { if (window.Android && window.Android.shareText) { window.Android.shareText(title, text); return; } } catch (e) {}
    if (navigator.share) { navigator.share({ title: title, text: text }).catch(function () {}); return; }
    try { navigator.clipboard.writeText(text); toast('Copied to clipboard', 'check'); } catch (e) { toast('Sharing is not available here'); }
  }

  /* -------------------------------- state --------------------------------- */
  var S = { favs: [], steps: {}, units: 'mm', haptic: true, sound: true, challenge: false, photos: [], builds: [], wb: null, updSnooze: null, seen: 0 };
  var saveT = 0;
  function save() { clearTimeout(saveT); saveT = setTimeout(function () { Store.set('state', S); }, 200); }
  function saveNow() { clearTimeout(saveT); return Store.set('state', S); }
  var UI = { galFilter: 'all', spSort: 'name', spKind: 'all', labSp: 'walnut', labStain: 'none', labFin: 'danish', labCoats: 3, jointSp: 'cherry', photoFilter: 'all' };

  /* ------------------------------ navigation ------------------------------ */
  var VIEWS = {}, ACTS = {};
  var tab = 'gallery';
  var stacks = { gallery: [], learn: [], workshop: [], photos: [] };
  var roots = { gallery: { v: 'gallery' }, learn: { v: 'learn' }, workshop: { v: 'workshop' }, photos: { v: 'photos' } };
  var cleanups = [], overlays = [];
  var view = null;
  function cur() { var s = stacks[tab]; return s.length ? s[s.length - 1] : roots[tab]; }
  function cleanupView() { while (cleanups.length) { try { cleanups.pop()(); } catch (e) { console.error(e); } } }
  function render() {
    cleanupView();
    var r = cur(), V = VIEWS[r.v] || VIEWS.gallery, out;
    try { out = V(r); } catch (e) { console.error(e); out = { title: 'Something went wrong', html: '<div class="empty">' + I('warn') + '<p>' + esc(e.message) + '</p></div>' }; }
    view.className = out.fixed ? 'fixed' : '';
    view.innerHTML = out.fixed ? out.html : '<div class="page">' + out.html + '</div>';
    var sub = stacks[tab].length > 0;
    $('back-btn').hidden = !sub;
    $('brand').querySelector('.brand-mark').style.display = sub ? 'none' : '';
    $('top-title').textContent = out.title || 'WoodCraft Studio';
    $('top-sub').textContent = out.sub || (sub ? '' : 'Real wood art, learn and build');
    $('top-sub').style.display = $('top-sub').textContent ? '' : 'none';
    [].forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    if (out.mount) { try { var c = out.mount(view); if (typeof c === 'function') cleanups.push(c); } catch (e) { console.error(e); } }
    fillSwatches(view); fillPhotos(view);
    Upd.paint();
  }
  function refresh() { var st = view.scrollTop; render(); view.scrollTop = st; }
  function go(r) { cur().scroll = view.scrollTop; stacks[tab].push(r); render(); view.scrollTop = 0; }
  function setTab(t, reset) {
    if (t === tab && !reset) { if (stacks[t].length) { stacks[t] = []; render(); view.scrollTop = 0; } else view.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    cur().scroll = view.scrollTop;
    tab = t; if (reset) stacks[t] = [];
    render(); view.scrollTop = cur().scroll || 0;
  }
  function back() {
    if (overlays.length) { overlays[overlays.length - 1].close(); return true; }
    if (Upd.sheet) { Upd.sheet = false; Upd.paint(); return true; }
    if (stacks[tab].length) { stacks[tab].pop(); render(); view.scrollTop = cur().scroll || 0; return true; }
    if (tab !== 'gallery') { setTab('gallery'); return true; }
    return false;
  }
  window.__back = back;

  /* ------------------------------- overlays ------------------------------- */
  function pushOverlay(el, onClose) {
    var o = { el: el, close: function () { var i = overlays.indexOf(o); if (i >= 0) overlays.splice(i, 1); if (el.parentNode) el.parentNode.removeChild(el); if (onClose) onClose(); } };
    overlays.push(o); $('overlay-root').appendChild(el); return o;
  }
  function sheet(html, bind) {
    var el = document.createElement('div'); el.className = 'shade';
    el.innerHTML = '<div class="sheet" role="dialog"><div class="grab"></div>' + html + '</div>';
    var o = pushOverlay(el);
    el.addEventListener('click', function (e) { if (e.target === el) o.close(); });
    if (bind) bind(el.querySelector('.sheet'), o.close);
    return o;
  }
  function confirmSheet(title, text, ok, cb, danger) {
    sheet('<h2>' + esc(title) + '</h2><p class="muted" style="margin-top:6px">' + esc(text) + '</p>' +
      '<div class="two" style="margin-top:14px"><button type="button" class="btn ghost" data-x="no">Cancel</button><button type="button" class="btn ' + (danger ? 'red' : 'amber') + '" data-x="ok">' + esc(ok) + '</button></div>',
    function (sh, close) {
      sh.querySelector('[data-x=no]').onclick = close;
      sh.querySelector('[data-x=ok]').onclick = function () { close(); cb(); };
    });
  }

  // Full-screen image viewer: pinch / wheel / double-tap zoom, pan, swipe between items.
  function openZoom(items, idx) {
    var el = document.createElement('div'); el.className = 'zoom';
    el.innerHTML = '<div class="zbar"><button type="button" class="icon-btn" data-z="close" aria-label="Close">' + I('x') + '</button><b></b>' +
      '<button type="button" class="icon-btn" data-z="info" aria-label="Details">' + I('info') + '</button></div><img alt=""><div class="count"></div>' +
      '<div class="zfoot"><button type="button" class="btn sm" data-z="prev" aria-label="Previous">' + I('chevL') + '</button>' +
      '<button type="button" class="btn sm" data-z="out" aria-label="Zoom out">' + I('zoomOut') + '</button>' +
      '<button type="button" class="btn sm" data-z="fit" aria-label="Fit">' + I('expand') + '</button>' +
      '<button type="button" class="btn sm" data-z="in" aria-label="Zoom in">' + I('zoomIn') + '</button>' +
      '<button type="button" class="btn sm" data-z="next" aria-label="Next">' + I('chevR') + '</button></div>';
    var img = el.querySelector('img'), s = 1, tx = 0, ty = 0, fit = 1, iw = 1, ih = 1, ptrs = {}, pinch = null, drag = null, lastTap = 0, swipeDx = 0;
    var o = pushOverlay(el);
    function W() { return el.clientWidth; } function H() { return el.clientHeight; }
    function clampPan() {
      var w = iw * s, h = ih * s;
      tx = w <= W() ? (W() - w) / 2 : Math.min(0, Math.max(W() - w, tx));
      ty = h <= H() ? (H() - h) / 2 : Math.min(0, Math.max(H() - h, ty));
    }
    function apply(anim) { img.style.transition = anim ? 'transform 0.2s ease-out' : 'none'; img.style.transform = 'translate(' + (tx + swipeDx) + 'px,' + ty + 'px) scale(' + s + ')'; }
    function zoomAt(ns, cx, cy, anim) {
      ns = Math.max(fit, Math.min(fit * 6, ns));
      tx = cx - (cx - tx) * (ns / s); ty = cy - (cy - ty) * (ns / s); s = ns; clampPan(); apply(anim);
    }
    function reset(anim) { fit = Math.min(W() / iw, H() / ih); s = fit; tx = (W() - iw * s) / 2; ty = (H() - ih * s) / 2; apply(anim); }
    function show(i) {
      idx = (i + items.length) % items.length;
      var it = items[idx];
      el.querySelector('.zbar b').textContent = it.title || '';
      el.querySelector('.count').textContent = items.length > 1 ? (idx + 1) + ' / ' + items.length : '';
      el.querySelector('[data-z=info]').style.visibility = it.open ? '' : 'hidden';
      ['prev', 'next'].forEach(function (k) { el.querySelector('[data-z=' + k + ']').style.visibility = items.length > 1 ? '' : 'hidden'; });
      img.style.opacity = '0.3';
      img.onload = function () { iw = img.naturalWidth || 1; ih = img.naturalHeight || 1; img.style.width = iw + 'px'; img.style.height = ih + 'px'; img.style.opacity = '1'; reset(false); };
      img.src = it.src;
    }
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-z]'); if (!b) return;
      var k = b.dataset.z;
      if (k === 'close') o.close();
      else if (k === 'prev') show(idx - 1);
      else if (k === 'next') show(idx + 1);
      else if (k === 'in') zoomAt(s * 1.6, W() / 2, H() / 2, true);
      else if (k === 'out') zoomAt(s / 1.6, W() / 2, H() / 2, true);
      else if (k === 'fit') reset(true);
      else if (k === 'info') { var it = items[idx]; o.close(); if (it.open) it.open(); }
    });
    img.addEventListener('pointerdown', function (e) {
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; try { img.setPointerCapture(e.pointerId); } catch (x) {}
      var ids = Object.keys(ptrs);
      if (ids.length === 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; drag = null;
      } else if (ids.length === 1) {
        drag = { x: e.clientX, y: e.clientY, tx: tx, ty: ty, t: Date.now() };
        var now = Date.now();
        if (now - lastTap < 300) { if (s > fit * 1.05) reset(true); else zoomAt(fit * 2.6, e.clientX, e.clientY, true); lastTap = 0; drag = null; }
        else lastTap = now;
      }
    });
    img.addEventListener('pointermove', function (e) {
      if (!ptrs[e.pointerId]) return;
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(ptrs);
      if (pinch && ids.length === 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
        zoomAt(pinch.s * d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2, false);
      } else if (drag) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (s > fit * 1.02) { tx = drag.tx + dx; ty = drag.ty + dy; clampPan(); apply(false); }
        else if (items.length > 1) { swipeDx = dx; apply(false); }
      }
    });
    function up(e) {
      delete ptrs[e.pointerId];
      if (Object.keys(ptrs).length < 2) pinch = null;
      if (drag && swipeDx) {
        var dx = swipeDx; swipeDx = 0;
        if (Math.abs(dx) > 70) { show(idx + (dx < 0 ? 1 : -1)); } else apply(true);
      }
      if (!Object.keys(ptrs).length) drag = null;
    }
    img.addEventListener('pointerup', up); img.addEventListener('pointercancel', up);
    el.addEventListener('wheel', function (e) { e.preventDefault(); zoomAt(s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY, false); }, { passive: false });
    var onRes = function () { reset(false); };
    window.addEventListener('resize', onRes);
    var oc = o.close; o.close = function () { window.removeEventListener('resize', onRes); oc(); };
    show(idx || 0);
    return o;
  }

  /* ---------------------------- lazy fill-ins ----------------------------- */
  var swQueue = [], swBusy = false;
  function fillSwatches(root) {
    swQueue = [].slice.call(root.querySelectorAll('[data-sw]'));
    if (swBusy) return;
    swBusy = true;
    (function next() {
      var e = swQueue.shift();
      if (!e) { swBusy = false; return; }
      if (document.body.contains(e)) {
        var sp = D.species(e.dataset.sw), o = e.dataset.swo ? JSON.parse(e.dataset.swo) : {};
        if (sp) { var u = G.swatchURL(sp, +e.dataset.w || 160, +e.dataset.h || 110, o); if (e.tagName === 'IMG') e.src = u; else e.style.backgroundImage = 'url(' + u + ')'; }
        e.removeAttribute('data-sw');
      }
      setTimeout(next, 0);
    })();
  }
  function sw(spId, w, h, opt, cls, tag) {
    return '<' + (tag || 'div') + ' class="' + (cls || 'swatch') + '" data-sw="' + esc(spId) + '" data-w="' + w + '" data-h="' + h + '"' + (opt ? " data-swo='" + esc(JSON.stringify(opt)) + "'" : '') + '></' + (tag || 'div') + '>';
  }
  function fillPhotos(root) {
    [].forEach.call(root.querySelectorAll('img[data-ph]'), function (im) {
      var n = im.dataset.ph; im.removeAttribute('data-ph');
      Store.url(n).then(function (u) { if (u) im.src = u; else im.alt = 'Photo missing'; });
    });
  }

  /* --------------------------------- gallery ------------------------------ */
  function isFav(id) { return S.favs.indexOf(id) >= 0; }
  function artImg(a, kind) { return 'img/' + (kind || 'art') + '/' + a.id + '.jpg'; }
  function artTile(a) {
    var sp = D.species(a.wood);
    return '<div class="tile" data-act="art" data-id="' + a.id + '" role="button" tabindex="0"><div class="img"><img loading="lazy" src="' + artImg(a, 'thumb') + '" alt="' + esc(a.title) + '"></div>' +
      '<div class="cap"><b>' + esc(a.title) + '</b><small>' + esc(a.technique) + '</small><small>' + esc(sp ? sp.name : a.wood) + '</small></div>' +
      '<button type="button" class="fav' + (isFav(a.id) ? ' on' : '') + '" data-act="fav" data-id="' + a.id + '" aria-label="Favourite">' + I('heart', isFav(a.id) ? 'fill' : '') + '</button></div>';
  }
  function galleryList() {
    var f = UI.galFilter;
    return D.ART.filter(function (a) { return f === 'all' || (f === 'favs' ? isFav(a.id) : a.category === f); });
  }
  VIEWS.gallery = function () {
    var day = Math.floor(Date.now() / 86400000), feat = D.ART[day % D.ART.length], fsp = D.species(feat.wood);
    var list = galleryList();
    var chips = [{ id: 'all', name: 'All' }, { id: 'favs', name: 'Favourites', icon: 'heart' }].concat(D.CATEGORIES);
    var h = '<div class="hero" data-act="art" data-id="' + feat.id + '" role="button" tabindex="0"><img src="' + artImg(feat) + '" alt="' + esc(feat.title) + '">' +
      '<div class="hero-cap"><small>Piece of the day</small><h2>' + esc(feat.title) + '</h2><p>' + esc(feat.technique) + ' in ' + esc(fsp ? fsp.name.toLowerCase() : feat.wood) + '</p></div></div>';
    h += '<div class="sec-title"><h2>Wood art gallery</h2><span class="muted">' + plural(list.length, 'piece') + '</span></div>';
    h += '<div class="chips">' + chips.map(function (c) {
      return '<button type="button" class="chip' + (UI.galFilter === c.id ? ' on' : '') + '" data-act="cat" data-id="' + c.id + '">' + (c.icon ? I(c.icon) : '') + esc(c.name) + '</button>';
    }).join('') + '</div>';
    if (!list.length) h += '<div class="empty">' + I('heart') + '<p>' + (UI.galFilter === 'favs' ? 'Tap the heart on any piece to keep it here.' : 'No pieces in this category yet.') + '</p></div>';
    else h += '<div class="grid">' + list.map(artTile).join('') + '</div>';
    if (S.photos.length) {
      h += '<div class="sec-title"><h2>From your workshop</h2><button type="button" class="btn sm ghost" data-act="tab" data-id="photos">See all</button></div>';
      h += '<div class="ph-grid" style="margin-top:0">' + S.photos.slice(0, 6).map(photoTile).join('') + '</div>';
    }
    h += '<p class="note" style="text-align:center;margin-top:18px">Gallery pieces are photo-realistic studio renderings made for learning. Add photos of your own work in My photos.</p>';
    return { title: 'WoodCraft Studio', html: h };
  };
  VIEWS.art = function (r) {
    var a = D.art(r.id), sp = D.species(a.wood), fin = D.finish(a.finish), cat = D.category(a.category), pr = a.project ? D.project(a.project) : null;
    var h = '<div class="detail-img"><img src="' + artImg(a) + '" alt="' + esc(a.title) + '" data-act="zoom-art" data-id="' + a.id + '"><span class="zoom-hint">' + I('zoomIn') + 'Tap to zoom</span></div>';
    h += '<div class="detail-head"><div class="row-between"><div class="grow"><span class="tag">' + esc(cat.name) + '</span> ' + level(a.level) + '<h1 style="margin-top:6px">' + esc(a.title) + '</h1><div class="muted">' + esc(a.technique) + '</div></div>' +
      '<div class="row"><button type="button" class="icon-btn" data-act="share-art" data-id="' + a.id + '" aria-label="Share">' + I('share') + '</button>' +
      '<button type="button" class="icon-btn fav-big' + (isFav(a.id) ? ' on' : '') + '" data-act="fav" data-id="' + a.id + '" aria-label="Favourite" style="color:' + (isFav(a.id) ? '#ff7a6b' : 'inherit') + '">' + I('heart', isFav(a.id) ? 'fill' : '') + '</button></div></div></div>';
    h += '<p>' + esc(a.blurb) + '</p>';
    h += '<div class="specs">' +
      '<button type="button" class="spec" data-act="go" data-v="species" data-id="' + sp.id + '"><span>Wood</span><b>' + esc(sp.name) + '</b></button>' +
      '<button type="button" class="spec" data-act="go" data-v="finish" data-id="' + fin.id + '"><span>Finish</span><b>' + esc(fin.name) + '</b></button>' +
      '<div class="spec"><span>Size</span><b>' + esc(a.size) + '</b></div>' +
      '<div class="spec"><span>Time</span><b>About ' + a.hours + ' hours</b></div></div>';
    h += '<div class="card" style="display:flex;gap:12px;align-items:center" data-act="go" data-v="species" data-id="' + sp.id + '" role="button">' + sw(sp.id, 220, 130, null, 'swatch" style="width:86px;height:64px') +
      '<div class="grow"><b>' + esc(sp.name) + '</b><div class="small muted">' + esc(sp.color) + '</div><div class="small dim">Hardness ' + sp.janka + ' lbf . ' + esc(sp.kind) + '</div></div>' + I('chevR') + '</div>';
    h += '<div class="sec-title"><h2>How it was made</h2></div><ol class="steps">' + a.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    h += '<div class="sec-title"><h2>Tools used</h2></div><div class="tools-row">' + a.tools.map(function (t) {
      var tl = D.tool(t); return '<button type="button" class="tool-pill" data-act="go" data-v="tool" data-id="' + tl.id + '">' + I(tl.icon) + esc(tl.name) + '</button>';
    }).join('') + '</div>';
    if (pr) {
      h += '<button type="button" class="link-card" data-act="build" data-project="' + pr.id + '" data-species="' + (pr.woods.indexOf(a.wood) >= 0 ? a.wood : pr.woods[0]) + '"><span class="ico-box">' + I('cube') + '</span>' +
        '<span class="grow"><b style="display:block">Build a ' + esc(pr.name.toLowerCase()) + ' in 3D</b><small class="muted">A beginner-friendly cousin of this piece: measure, cut, join, sand and finish it in the workshop.</small></span>' + I('chevR') + '</button>';
    }
    var i = D.ART.indexOf(a), prev = D.ART[(i + D.ART.length - 1) % D.ART.length], next = D.ART[(i + 1) % D.ART.length];
    h += '<div class="two" style="margin-top:16px"><button type="button" class="btn ghost" data-act="art-swap" data-id="' + prev.id + '">' + I('chevL') + ' Previous</button><button type="button" class="btn ghost" data-act="art-swap" data-id="' + next.id + '">Next ' + I('chevR') + '</button></div>';
    return { title: a.title, sub: cat.name + ' . ' + sp.name, html: h };
  };
  ACTS.art = function (el) { go({ v: 'art', id: el.dataset.id }); };
  ACTS['art-swap'] = function (el) { stacks[tab][stacks[tab].length - 1] = { v: 'art', id: el.dataset.id }; render(); view.scrollTop = 0; };
  ACTS.cat = function (el) { UI.galFilter = el.dataset.id; refresh(); };
  ACTS.fav = function (el) {
    var id = el.dataset.id, i = S.favs.indexOf(id);
    if (i >= 0) S.favs.splice(i, 1); else { S.favs.push(id); haptic(15); toast('Saved to favourites', 'heart'); }
    save();
    if (UI.galFilter === 'favs' || cur().v === 'art') refresh();
    else { el.classList.toggle('on', i < 0); el.innerHTML = I('heart', i < 0 ? 'fill' : ''); }
  };
  ACTS['zoom-art'] = function (el) {
    var list = cur().v === 'art' ? D.ART : galleryList(), idx = Math.max(0, list.map(function (a) { return a.id; }).indexOf(el.dataset.id));
    openZoom(list.map(function (a) { return { src: artImg(a), title: a.title, open: function () { if (cur().id !== a.id) { stacks[tab][stacks[tab].length - 1] = { v: 'art', id: a.id }; render(); view.scrollTop = 0; } } }; }), idx);
  };
  ACTS['share-art'] = function (el) {
    var a = D.art(el.dataset.id), sp = D.species(a.wood);
    share(a.title, a.title + ': ' + a.technique.toLowerCase() + ' in ' + sp.name.toLowerCase() + ', about ' + a.hours + ' hours of work. ' + a.blurb + ' (WoodCraft Studio)');
  };
  ACTS.tab = function (el) { setTab(el.dataset.id, true); };
  ACTS.go = function (el) { go({ v: el.dataset.v, id: el.dataset.id }); };

  /* ---------------------------------- learn ------------------------------- */
  VIEWS.learn = function () {
    var doneSteps = Object.keys(S.steps).reduce(function (n, k) { return n + (S.steps[k] || []).length; }, 0);
    var totalSteps = D.PROJECTS.reduce(function (n, p) { return n + p.steps.length; }, 0);
    function card(v, icon, title, sub, bg) {
      return '<button type="button" class="learn-card" data-act="go" data-v="' + v + '">' + (bg ? '<span class="bg" style="background-image:url(' + bg + ')"></span>' : '') +
        '<span class="ico-box">' + I(icon) + '</span><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></button>';
    }
    var h = '<h1>Learn woodworking</h1><p class="muted" style="margin-top:4px">From your first cut to a finished heirloom. Everything works offline.</p>';
    h += '<button type="button" class="learn-card wide" data-act="go" data-v="projects" style="margin:12px 0 10px;background:linear-gradient(120deg,#4a3220,#2e2119)"><span class="ico-box" style="background:var(--amber);color:#23160b">' + I('layers') + '</span>' +
      '<span class="grow" style="display:block"><b style="display:block">Step-by-step projects</b><small style="display:block">' + D.PROJECTS.length + ' projects . ' + doneSteps + ' of ' + totalSteps + ' steps done</small><span style="display:block;margin-top:6px">' + bar(doneSteps / totalSteps) + '</span></span>' + I('chevR') + '</button>';
    h += '<div class="learn-grid">' +
      card('tools', 'saw', 'Tools', D.TOOLS.length + ' hand and power tools') +
      card('species-list', 'tree', 'Wood species', D.SPECIES.length + ' woods with real grain') +
      card('joints', 'joint', 'Joints', D.JOINTS.length + ' joints in 3D') +
      card('finishes', 'drop', 'Finishes', D.FINISHES.length + ' finishes and ' + (D.STAINS.length - 1) + ' stains') +
      card('lab', 'brush', 'Finish lab', 'Try stain and finish on any wood') +
      card('calc', 'calc', 'Calculators', 'Board feet, weight, finish, inches') +
      card('basics', 'tip', 'Basics', D.BASICS.length + ' things every maker knows') +
      card('safety', 'shield', 'Safety', D.SAFETY.length + ' rules that save fingers') +
      '</div>';
    return { title: 'Learn', html: h };
  };

  VIEWS.projects = function () {
    var h = '<p class="muted">Each project lists the cut list, the joints that suit it and the steps. Tick steps as you go, or build it in the 3D workshop first.</p><div class="list">';
    D.PROJECTS.forEach(function (p) {
      var done = (S.steps[p.id] || []).length;
      h += '<button type="button" class="item" data-act="go" data-v="project" data-id="' + p.id + '">' + sw(p.woods[0], 160, 120, { tint: '#f0e0c8', sheen: 0.4 }, 'swatch" style="width:58px;height:58px') +
        '<span class="grow"><b>' + esc(p.name) + '</b><small>' + level(p.level) + ' . ' + p.hours + ' h . ' + plural(p.parts.length, 'part') + '</small><small>' + done + ' of ' + p.steps.length + ' steps</small></span>' + I('chevR', 'chev') + '</button>';
    });
    return { title: 'Projects', html: h + '</div>' };
  };
  VIEWS.project = function (r) {
    var p = D.project(r.id), done = S.steps[p.id] || [];
    var jl = Object.keys(p.joints).sort(function (a, b) { return p.joints[b] - p.joints[a]; });
    var art = D.ART.filter(function (a) { return a.project === p.id; });
    var h = '<div class="row wrap" style="margin-bottom:8px">' + level(p.level) + '<span class="tag">' + I('clock') + p.hours + ' hours</span>' + (p.food ? '<span class="tag green">' + I('food') + 'Food contact</span>' : '') + (p.outdoor ? '<span class="tag blue">' + I('sun') + 'Outdoor</span>' : '') + '</div>';
    h += '<p>' + esc(p.blurb) + '</p>';
    h += '<button type="button" class="btn big amber" data-act="build" data-project="' + p.id + '" data-species="' + p.woods[0] + '">' + I('cube') + ' Build it in the 3D workshop</button>';
    h += '<div class="sec-title"><h2>Cut list</h2><span class="muted">' + esc(p.stock) + '</span></div><div class="card">';
    p.parts.forEach(function (pt) {
      var d = stockDims(pt);
      h += '<div class="kv"><span>' + esc(pt.name) + '</span><b>' + L(d.len) + ' x ' + L(d.wid) + ' x ' + L(d.thk) + '</b></div>';
    });
    var stock = C.projectStock(p);
    h += '<p class="note">Length x width x thickness. Buy about ' + C.round(stock.boardFeet, 1) + ' board feet (' + C.round(stock.m3 * 1000, 1) + ' litres of wood) including 25 percent for waste.</p></div>';
    h += '<div class="sec-title"><h2>Joints that suit it</h2></div><div class="list">' + jl.map(function (j) {
      var J = D.joint(j), r2 = p.joints[j];
      return '<button type="button" class="item" data-act="go" data-v="joint" data-id="' + j + '"><span class="ico-box">' + I('joint') + '</span><span class="grow"><b>' + esc(J.name) + '</b><small>' + (r2 >= 3 ? 'Best choice' : r2 === 2 ? 'Good choice' : 'Works, but weaker') + '</small></span>' + level(r2 + 2 > 5 ? 5 : r2 + 2) + '</button>';
    }).join('') + '</div>';
    h += '<div class="sec-title"><h2>Recommended woods</h2></div><div class="pick-row">' + p.woods.map(function (w) {
      var s = D.species(w); return '<button type="button" class="pick" data-act="go" data-v="species" data-id="' + w + '">' + sw(w, 184, 104, null, 'sw') + '<span>' + esc(s.name) + '</span></button>';
    }).join('') + '</div>';
    h += '<div class="sec-title"><h2>Steps</h2><span class="muted">' + done.length + ' of ' + p.steps.length + '</span></div><ol class="steps check">' + p.steps.map(function (s, i) {
      return '<li class="' + (done.indexOf(i) >= 0 ? 'done' : '') + '" data-act="step" data-id="' + p.id + '" data-i="' + i + '">' + esc(s) + '</li>';
    }).join('') + '</ol><p class="note">Tap a step to tick it off. Your progress is saved on this phone.</p>';
    if (art.length) h += '<div class="sec-title"><h2>Inspired by</h2></div><div class="grid">' + art.map(artTile).join('') + '</div>';
    return { title: p.name, sub: 'Project . level ' + p.level, html: h };
  };
  ACTS.step = function (el) {
    var id = el.dataset.id, i = +el.dataset.i, a = S.steps[id] || (S.steps[id] = []), k = a.indexOf(i);
    if (k >= 0) a.splice(k, 1); else { a.push(i); haptic(10); }
    save();
    if (a.length === D.project(id).steps.length && k < 0) toast('Project complete. Well done!', 'star');
    refresh();
  };

  var KINDS = [['measure', 'Measuring and marking'], ['hand', 'Hand tools'], ['power', 'Power tools'], ['safety', 'Safety gear']];
  VIEWS.tools = function () {
    var h = '';
    KINDS.forEach(function (k) {
      var list = D.TOOLS.filter(function (t) { return t.kind === k[0]; });
      if (!list.length) return;
      h += '<div class="sec-title"><h2>' + k[1] + '</h2><span class="muted">' + list.length + '</span></div><div class="list">' + list.map(function (t) {
        return '<button type="button" class="item" data-act="go" data-v="tool" data-id="' + t.id + '"><span class="ico-box">' + I(t.icon) + '</span><span class="grow"><b>' + esc(t.name) + '</b><small>' + esc(t.what) + '</small></span>' + I('chevR', 'chev') + '</button>';
      }).join('') + '</div>';
    });
    return { title: 'Tools', html: h };
  };
  VIEWS.tool = function (r) {
    var t = D.tool(r.id), kind = KINDS.filter(function (k) { return k[0] === t.kind; })[0];
    var art = D.ART.filter(function (a) { return a.tools.indexOf(t.id) >= 0; });
    var joints = D.JOINTS.filter(function (j) { return j.tools.indexOf(t.id) >= 0; });
    var h = '<div class="card" style="display:flex;gap:14px;align-items:center"><span class="ico-box" style="width:72px;height:72px">' + I(t.icon).replace('class="i"', 'class="i" style="width:44px;height:44px"') + '</span><div><h1>' + esc(t.name) + '</h1><span class="tag">' + esc(kind ? kind[1] : t.kind) + '</span></div></div>';
    h += '<div class="sec-title"><h2>What it does</h2></div><p>' + esc(t.what) + '</p>';
    h += '<div class="card"><div class="row" style="color:var(--amber2)">' + I('tip') + '<b>Pro tip</b></div><p style="margin:6px 0 0">' + esc(t.tip) + '</p></div>';
    if (t.safety) h += '<div class="card"><div class="row" style="color:var(--red)">' + I('shield') + '<b>Safety</b></div><p style="margin:6px 0 0">' + esc(t.safety) + '</p></div>';
    if (joints.length) h += '<div class="sec-title"><h2>Used for these joints</h2></div><div class="tools-row">' + joints.map(function (j) { return '<button type="button" class="tool-pill" data-act="go" data-v="joint" data-id="' + j.id + '">' + I('joint') + esc(j.name) + '</button>'; }).join('') + '</div>';
    if (art.length) h += '<div class="sec-title"><h2>Seen in the gallery</h2></div><div class="grid">' + art.map(artTile).join('') + '</div>';
    return { title: t.name, sub: kind ? kind[1] : '', html: h };
  };

  var MAXJ = 3500;
  VIEWS['species-list'] = function () {
    var list = D.SPECIES.filter(function (s) { return UI.spKind === 'all' || s.kind === UI.spKind; }).slice();
    list.sort(UI.spSort === 'hard' ? function (a, b) { return a.janka - b.janka; } : function (a, b) { return a.name < b.name ? -1 : 1; });
    var h = '<div class="seg" style="margin-bottom:10px"><button type="button" data-act="sp-sort" data-id="name" class="' + (UI.spSort === 'name' ? 'on' : '') + '">A to Z</button><button type="button" data-act="sp-sort" data-id="hard" class="' + (UI.spSort === 'hard' ? 'on' : '') + '">Soft to hard</button></div>';
    h += '<div class="chips">' + [['all', 'All woods'], ['softwood', 'Softwoods'], ['hardwood', 'Hardwoods']].map(function (c) { return '<button type="button" class="chip' + (UI.spKind === c[0] ? ' on' : '') + '" data-act="sp-kind" data-id="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>';
    h += '<div class="list">' + list.map(function (s) {
      return '<button type="button" class="item" data-act="go" data-v="species" data-id="' + s.id + '">' + sw(s.id, 180, 130, null, 'swatch" style="width:64px;height:48px') +
        '<span class="grow"><b>' + esc(s.name) + '</b><small>' + esc(s.origin) + ' . ' + s.janka + ' lbf</small><span style="display:block;margin-top:5px">' + bar(s.janka / MAXJ) + '</span></span></button>';
    }).join('') + '</div><p class="note">Hardness is the Janka rating: the force in pounds needed to press a steel ball halfway into the wood.</p>';
    return { title: 'Wood species', sub: D.SPECIES.length + ' woods', html: h };
  };
  ACTS['sp-sort'] = function (el) { UI.spSort = el.dataset.id; refresh(); };
  ACTS['sp-kind'] = function (el) { UI.spKind = el.dataset.id; refresh(); };
  VIEWS.species = function (r) {
    var s = D.species(r.id);
    var art = D.ART.filter(function (a) { return a.wood === s.id; });
    var projs = D.PROJECTS.filter(function (p) { return p.woods.indexOf(s.id) >= 0; });
    var h = '<div class="wood-hero"><figure>' + sw(s.id, 640, 300, null, '', 'img') + '<figcaption>Face grain</figcaption></figure><figure>' + sw(s.id, 300, 300, { end: true }, '', 'img') + '<figcaption>End grain</figcaption></figure></div>';
    h += '<div class="two" style="margin-top:4px"><figure style="margin:0;position:relative">' + sw(s.id, 400, 180, { tint: C.finishTint(D.finish('danish'), null, 1), sheen: 0.45 }, 'lab-swatch" style="height:84px;border-radius:0 0 0 14px') + '<figcaption class="tag" style="position:absolute;left:6px;bottom:6px">Oiled</figcaption></figure>' +
      '<figure style="margin:0;position:relative">' + sw(s.id, 400, 180, { tint: C.finishTint(D.finish('poly-oil'), null, 1), sheen: 0.85, offset: 0.4 }, 'lab-swatch" style="height:84px;border-radius:0 0 14px 0') + '<figcaption class="tag" style="position:absolute;left:6px;bottom:6px">Varnished</figcaption></figure></div>';
    h += '<div class="detail-head"><h1>' + esc(s.name) + '</h1><div class="muted"><i>' + esc(s.latin) + '</i> . ' + esc(s.origin) + '</div></div>';
    h += '<div class="card"><div class="row-between"><b>Hardness</b><span class="tag">' + s.janka + ' lbf</span></div><div class="janka"><i style="left:calc(' + (s.janka / MAXJ * 100) + '% - 2px)"></i><span style="left:4px">Soft</span><span style="right:4px">Very hard</span></div>' +
      '<div class="kv" style="margin-top:8px"><span>Type</span><b>' + esc(s.kind) + '</b></div><div class="kv"><span>Density</span><b>' + s.density + ' kg/m3</b></div><div class="kv"><span>Price</span><b>' + ['', 'Budget', 'Low', 'Medium', 'High', 'Premium'][s.price] + '</b></div>' +
      '<div class="kv"><span>Colour</span><b>' + esc(s.color) + '</b></div></div>';
    h += '<div class="sec-title"><h2>Working it</h2></div><p>' + esc(s.work) + '</p><div class="sec-title"><h2>Best for</h2></div><p>' + esc(s.uses) + '</p>';
    if (s.note) h += '<div class="card"><div class="row" style="color:var(--amber2)">' + I('info') + '<b>Good to know</b></div><p style="margin:6px 0 0">' + esc(s.note) + '</p></div>';
    h += '<button type="button" class="btn big ghost" data-act="lab-sp" data-id="' + s.id + '">' + I('brush') + ' Try stains and finishes on ' + esc(s.name.toLowerCase()) + '</button>';
    if (projs.length) h += '<div class="sec-title"><h2>Build with it</h2></div><div class="list">' + projs.map(function (p) {
      return '<button type="button" class="item" data-act="build" data-project="' + p.id + '" data-species="' + s.id + '"><span class="ico-box">' + I('cube') + '</span><span class="grow"><b>' + esc(p.name) + '</b><small>Open in the 3D workshop with ' + esc(s.name.toLowerCase()) + '</small></span>' + I('chevR', 'chev') + '</button>';
    }).join('') + '</div>';
    if (art.length) h += '<div class="sec-title"><h2>In the gallery</h2></div><div class="grid">' + art.map(artTile).join('') + '</div>';
    return { title: s.name, sub: s.kind + ' . ' + s.janka + ' lbf', html: h };
  };
  ACTS['lab-sp'] = function (el) { UI.labSp = el.dataset.id; go({ v: 'lab' }); };

  VIEWS.joints = function () {
    var h = '<p class="muted">Strength and difficulty are rated from 1 to 5. Open a joint to see it come together in 3D.</p><div class="list">' + D.JOINTS.map(function (j) {
      return '<button type="button" class="item" data-act="go" data-v="joint" data-id="' + j.id + '"><span class="ico-box">' + I('joint') + '</span><span class="grow"><b>' + esc(j.name) + '</b><small>' + esc(j.uses) + '</small>' +
        '<small>Strength ' + j.strength + ' . Difficulty ' + j.difficulty + '</small></span>' + I('chevR', 'chev') + '</button>';
    }).join('') + '</div>';
    return { title: 'Joints', html: h };
  };
  VIEWS.joint = function (r) {
    var j = D.joint(r.id), has3d = window.WoodBench && window.THREE && window.WoodBench.supported();
    var woods = ['cherry', 'walnut', 'maple', 'whiteoak', 'mahogany'];
    var h = has3d ? '<div class="viewer3d" id="jv"><span class="vtag">Drag to turn . pinch to zoom</span></div>' : '<div class="card no3d">' + I('cube') + '<p>3D needs WebGL, which this device does not provide.</p></div>';
    if (has3d) h += '<div class="chips">' + woods.map(function (w) { return '<button type="button" class="chip' + (UI.jointSp === w ? ' on' : '') + '" data-act="joint-sp" data-id="' + w + '">' + esc(D.species(w).name) + '</button>'; }).join('') + '</div>';
    h += '<h1>' + esc(j.name) + '</h1><p class="muted" style="margin-top:4px">' + esc(j.uses) + '</p>';
    h += '<div class="two"><div class="card"><div class="small muted">Strength</div>' + level(j.strength) + '</div><div class="card" style="margin-top:0"><div class="small muted">Difficulty</div>' + level(j.difficulty) + '</div></div>';
    h += '<p style="margin-top:12px">' + esc(j.about) + '</p>';
    h += '<div class="sec-title"><h2>How to cut it</h2></div><ol class="steps">' + j.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    h += '<div class="sec-title"><h2>Tools</h2></div><div class="tools-row">' + j.tools.map(function (t) { var tl = D.tool(t); return '<button type="button" class="tool-pill" data-act="go" data-v="tool" data-id="' + tl.id + '">' + I(tl.icon) + esc(tl.name) + '</button>'; }).join('') + '</div>';
    var projs = D.PROJECTS.filter(function (p) { return p.joints[j.id]; });
    if (projs.length) h += '<div class="sec-title"><h2>Practise it</h2></div><div class="list">' + projs.map(function (p) {
      return '<button type="button" class="item" data-act="build" data-project="' + p.id + '" data-species="' + p.woods[0] + '" data-joint="' + j.id + '"><span class="ico-box">' + I('cube') + '</span><span class="grow"><b>' + esc(p.name) + '</b><small>' + (p.joints[j.id] >= 3 ? 'Best use of this joint' : 'Suitable') + '</small></span>' + I('chevR', 'chev') + '</button>';
    }).join('') + '</div>';
    return {
      title: j.name, sub: 'Joint', html: h,
      mount: function () {
        if (!has3d) return;
        var host = $('jv'), v = null;
        // Defer one frame so the swatch queue gets going first and layout is final.
        var t = setTimeout(function () { try { v = window.WoodBench.joint(host, j.id, D.species(UI.jointSp), G); } catch (e) { console.error(e); host.innerHTML = '<div class="no3d">The 3D view could not start.</div>'; } }, 30);
        return function () { clearTimeout(t); if (v) v.destroy(); };
      }
    };
  };
  ACTS['joint-sp'] = function (el) { UI.jointSp = el.dataset.id; refresh(); };

  VIEWS.finishes = function () {
    var h = '<button type="button" class="link-card" data-act="go" data-v="lab" style="margin-top:0"><span class="ico-box">' + I('brush') + '</span><span class="grow"><b style="display:block">Open the finish lab</b><small class="muted">See any stain and finish on any of the ' + D.SPECIES.length + ' woods.</small></span>' + I('chevR') + '</button>';
    h += '<div class="sec-title"><h2>Finishes</h2></div><div class="list">' + D.FINISHES.map(function (f) {
      return '<button type="button" class="item" data-act="go" data-v="finish" data-id="' + f.id + '">' + sw('cherry', 160, 120, { tint: C.finishTint(f, null, 1), sheen: f.sheen }) +
        '<span class="grow"><b>' + esc(f.name) + '</b><small>' + (f.food ? 'Food safe . ' : '') + (f.outdoor ? 'Outdoor . ' : '') + f.coats + ' coats . dry ' + f.dry + ' h</small><span style="display:block;margin-top:5px">' + bar(f.protect / 5) + '</span></span></button>';
    }).join('') + '</div>';
    h += '<div class="sec-title"><h2>Stains</h2></div><div class="pick-row">' + D.STAINS.map(function (s) {
      return '<button type="button" class="pick" data-act="lab-stain" data-id="' + s.id + '">' + sw('maple', 184, 104, { tint: C.finishTint(D.finish('danish'), s, 1), sheen: 0.3 }, 'sw') + '<span>' + esc(s.name) + '</span></button>';
    }).join('') + '</div><p class="note">The bar shows how well a finish protects against water, heat and wear.</p>';
    return { title: 'Finishes and stains', html: h };
  };
  ACTS['lab-stain'] = function (el) { UI.labStain = el.dataset.id; go({ v: 'lab' }); };
  VIEWS.finish = function (r) {
    var f = D.finish(r.id);
    var h = '<div class="two">' + sw('maple', 400, 260, { tint: C.finishTint(f, null, 1), sheen: f.sheen }, 'lab-swatch') + sw('walnut', 400, 260, { tint: C.finishTint(f, null, 1), sheen: f.sheen, offset: 0.3 }, 'lab-swatch') + '</div>';
    h += '<div class="detail-head"><h1>' + esc(f.name) + '</h1><div class="row wrap" style="margin-top:6px">' + (f.food ? '<span class="tag green">' + I('food') + 'Food safe</span>' : '<span class="tag red">Not for food</span>') + (f.outdoor ? '<span class="tag blue">' + I('sun') + 'Outdoor</span>' : '') + '</div></div>';
    h += '<p>' + esc(f.about) + '</p><div class="card">' +
      '<div class="kv"><span>Look</span><b>' + (f.sheen < 0.25 ? 'Matt, natural' : f.sheen < 0.55 ? 'Satin' : f.sheen < 0.8 ? 'Semi-gloss' : 'Gloss') + '</b></div>' +
      '<div class="kv"><span>Builds a film</span><b>' + (f.build > 0.5 ? 'Yes, thick' : f.build > 0.1 ? 'Thin' : 'No, soaks in') + '</b></div>' +
      '<div class="kv"><span>Colour change</span><b>' + (f.amber > 0.4 ? 'Warms to amber' : f.amber > 0.15 ? 'Slightly warmer' : 'Stays clear') + '</b></div>' +
      '<div class="kv"><span>Coats</span><b>' + f.coats + '</b></div><div class="kv"><span>Dry between coats</span><b>' + f.dry + ' hours</b></div>' +
      '<div class="kv"><span>Protection</span><b>' + f.protect + ' of 5</b></div></div>';
    h += '<button type="button" class="btn big ghost" data-act="lab-fin" data-id="' + f.id + '">' + I('brush') + ' Try it in the finish lab</button>';
    return { title: f.name, sub: 'Finish', html: h };
  };
  ACTS['lab-fin'] = function (el) { UI.labFin = el.dataset.id; go({ v: 'lab' }); };

  VIEWS.lab = function () {
    var sp = D.species(UI.labSp), st = D.stain(UI.labStain), f = UI.labFin === 'raw' ? null : D.finish(UI.labFin);
    var cov = f ? Math.min(1, UI.labCoats / f.coats) : 0;
    var tint = C.finishTint(f, st, f ? 1 : 1);
    var h = sw(sp.id, 720, 360, { tint: tint, sheen: f ? f.sheen * (0.4 + 0.6 * cov) : 0 }, 'lab-swatch" style="height:190px');
    h += '<div class="row-between" style="margin:10px 0 2px"><b>' + esc(sp.name) + '</b><span class="muted small">' + esc(st && st.id !== 'none' ? st.name : 'No stain') + ' . ' + esc(f ? f.name : 'Bare wood') + '</span></div>';
    h += '<label class="fl">Wood</label><div class="pick-row">' + D.SPECIES.map(function (s) {
      return '<button type="button" class="pick' + (s.id === sp.id ? ' on' : '') + '" data-act="lab-set" data-k="labSp" data-id="' + s.id + '">' + sw(s.id, 184, 104, null, 'sw') + '<span>' + esc(s.name) + '</span></button>';
    }).join('') + '</div>';
    h += '<label class="fl">Stain</label><div class="pick-row">' + D.STAINS.map(function (s) {
      return '<button type="button" class="pick' + (s.id === UI.labStain ? ' on' : '') + '" data-act="lab-set" data-k="labStain" data-id="' + s.id + '">' + sw(sp.id, 184, 104, { tint: C.finishTint(null, s, 1) }, 'sw') + '<span>' + esc(s.name) + '</span></button>';
    }).join('') + '</div>';
    h += '<label class="fl">Finish</label><div class="pick-row"><button type="button" class="pick' + (!f ? ' on' : '') + '" data-act="lab-set" data-k="labFin" data-id="raw">' + sw(sp.id, 184, 104, null, 'sw') + '<span>Bare wood</span></button>' + D.FINISHES.map(function (x) {
      return '<button type="button" class="pick' + (f && x.id === f.id ? ' on' : '') + '" data-act="lab-set" data-k="labFin" data-id="' + x.id + '">' + sw(sp.id, 184, 104, { tint: C.finishTint(x, null, 1), sheen: x.sheen }, 'sw') + '<span>' + esc(x.name) + (x.food ? '<small>Food safe</small>' : '') + '</span></button>';
    }).join('') + '</div>';
    if (f) {
      h += '<label class="fl">Coats</label><div class="seg">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" class="' + (n === UI.labCoats ? 'on' : '') + '" data-act="lab-set" data-k="labCoats" data-id="' + n + '">' + n + '</button>'; }).join('') + '</div>';
      h += '<p class="note">' + esc(f.about) + ' Recommended: ' + f.coats + ' coats, ' + f.dry + ' hours apart.' + (UI.labCoats < f.coats ? ' With fewer coats the wood is less protected.' : '') + '</p>';
    }
    return { title: 'Finish lab', sub: 'Stain and finish preview', html: h };
  };
  ACTS['lab-set'] = function (el) { var k = el.dataset.k; UI[k] = k === 'labCoats' ? +el.dataset.id : el.dataset.id; refresh(); };

  VIEWS.calc = function () {
    var c = UI.calc || (UI.calc = { len: 1200, wid: 150, thk: 25, qty: 1, sp: 'pine', area: 1.2, coats: 3, inch: '3/4' });
    var sp = D.species(c.sp), bf = C.boardFeet(c.len, c.wid, c.thk, c.qty), m3 = C.cubicMetres(c.len, c.wid, c.thk, c.qty), kg = C.weightKg(sp, c.len, c.wid, c.thk, c.qty);
    var inMm = C.parseInches(c.inch);
    function num(k, label, unit) { return '<div><label class="fl">' + label + '</label><input type="number" inputmode="decimal" min="0" data-calc="' + k + '" value="' + c[k] + '" aria-label="' + label + ' ' + unit + '"></div>'; }
    var h = '<div class="card"><h2>' + I('ruler') + ' Board feet and weight</h2><p class="note">All sizes in millimetres.</p>' +
      '<div class="two">' + num('len', 'Length', 'mm') + num('wid', 'Width', 'mm') + num('thk', 'Thickness', 'mm') + num('qty', 'Pieces', '') + '</div>' +
      '<label class="fl">Wood</label><select data-calc="sp">' + D.SPECIES.map(function (s) { return '<option value="' + s.id + '"' + (s.id === c.sp ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select>' +
      '<div style="margin-top:10px" id="calc-out1"><div class="kv"><span>Board feet</span><b>' + C.round(bf, 2) + ' bf</b></div><div class="kv"><span>Volume</span><b>' + C.round(m3, 4) + ' m3</b></div><div class="kv"><span>Weight</span><b>' + C.round(kg, 1) + ' kg</b></div></div></div>';
    h += '<div class="card"><h2>' + I('drop') + ' How much finish?</h2><div class="two"><div><label class="fl">Area (m2)</label><input type="number" inputmode="decimal" min="0" step="0.1" data-calc="area" value="' + c.area + '"></div>' +
      '<div><label class="fl">Coats</label><input type="number" inputmode="numeric" min="1" max="10" data-calc="coats" value="' + c.coats + '"></div></div>' +
      '<div class="kv" style="margin-top:10px"><span>You need about</span><b>' + C.round(C.finishLitres(c.area, c.coats) * 1000) + ' ml</b></div><p class="note">Based on about 12 m2 per litre per coat for brushed oil or varnish. A cutting board is about 0.2 m2, a side table about 1.5 m2.</p></div>';
    h += '<div class="card"><h2>' + I('tape') + ' Inches to millimetres</h2><label class="fl">Inches (for example 3/4 or 1 1/2)</label><input type="text" data-calc="inch" value="' + esc(c.inch) + '">' +
      '<div class="kv" style="margin-top:10px"><span>Millimetres</span><b>' + (isNaN(inMm) ? 'Type a size' : C.round(inMm, 2) + ' mm') + '</b></div>' +
      '<div class="kv"><span>Nominal 2 x 4 is really</span><b>38 x 89 mm</b></div><div class="kv"><span>Nominal 1 x 6 is really</span><b>19 x 140 mm</b></div></div>';
    return {
      title: 'Calculators', html: h,
      mount: function (root) {
        root.querySelectorAll('[data-calc]').forEach(function (inp) {
          inp.addEventListener('change', function () {
            var k = inp.dataset.calc; c[k] = (k === 'sp' || k === 'inch') ? inp.value : Math.max(0, parseFloat(inp.value) || 0);
            var st = view.scrollTop; render(); view.scrollTop = st;
          });
        });
      }
    };
  };

  VIEWS.safety = function () {
    var h = '<div class="card" style="background:linear-gradient(120deg,#4a2620,#2e1d18)"><div class="row">' + I('shield') + '<b>Sharp tools and spinning blades do not forgive. Read these before you start.</b></div></div><div class="list" style="margin-top:10px">' +
      D.SAFETY.map(function (s, i) { return '<div class="item"><span class="ico-box">' + (i + 1) + '</span><span class="grow">' + esc(s) + '</span></div>'; }).join('') + '</div>';
    return { title: 'Workshop safety', html: h };
  };
  VIEWS.basics = function () {
    var h = D.BASICS.map(function (b) { return '<div class="card"><h3>' + esc(b.title) + '</h3><p style="margin:6px 0 0">' + esc(b.text) + '</p></div>'; }).join('');
    return { title: 'Basics', html: h };
  };

  /* -------------------------------- photos -------------------------------- */
  function photoTile(p) {
    return '<button type="button" class="ph" data-act="photo" data-id="' + esc(p.name) + '"><img data-ph="' + esc(p.name) + '" alt="' + esc(p.title || 'My photo') + '">' + (p.src === 'build' ? '<span class="badge">' + I('cube') + '</span>' : '') + '</button>';
  }
  function photoMeta(name) { return S.photos.filter(function (p) { return p.name === name; })[0]; }
  VIEWS.photos = function () {
    var f = UI.photoFilter, list = S.photos.filter(function (p) { return f === 'all' || (f === 'build' ? p.src === 'build' : p.src !== 'build'); });
    var h = '<h1>My photos</h1><p class="muted" style="margin-top:4px">Keep a record of your own wood art. Photos stay private on this phone.</p>';
    h += '<div class="add-row" style="margin-top:12px"><label class="add-btn">' + I('camera') + 'Take a photo<small>Use the camera</small><input type="file" accept="image/*" capture="environment" id="ph-cam"></label>' +
      '<label class="add-btn">' + I('image') + 'From gallery<small>Pick one or more</small><input type="file" accept="image/*" multiple id="ph-pick"></label></div>';
    if (S.photos.length) {
      h += '<div class="chips" style="margin-top:12px">' + [['all', 'All ' + S.photos.length], ['mine', 'My pieces'], ['build', '3D builds']].map(function (c) {
        return '<button type="button" class="chip' + (f === c[0] ? ' on' : '') + '" data-act="ph-filter" data-id="' + c[0] + '">' + c[1] + '</button>';
      }).join('') + '</div>';
      h += list.length ? '<div class="ph-grid" style="margin-top:0">' + list.map(photoTile).join('') + '</div>' : '<div class="empty">' + I('image') + '<p>Nothing here yet.</p></div>';
    } else {
      h += '<div class="empty">' + I('camera') + '<p>No photos yet. Snap your latest carving, bowl or build, add the wood and technique, and watch your portfolio grow.</p></div>';
    }
    return {
      title: 'My photos', html: h,
      mount: function (root) {
        var cam = root.querySelector('#ph-cam'), pick = root.querySelector('#ph-pick');
        cam.addEventListener('change', function () { addFiles(cam.files, 'camera'); cam.value = ''; });
        pick.addEventListener('change', function () { addFiles(pick.files, 'gallery'); pick.value = ''; });
      }
    };
  };
  ACTS['ph-filter'] = function (el) { UI.photoFilter = el.dataset.id; refresh(); };
  function addFiles(files, src) {
    files = [].slice.call(files || []);
    if (!files.length) return;
    toast(files.length > 1 ? 'Saving ' + files.length + ' photos...' : 'Saving photo...', 'download');
    var added = [], chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return Store.prepareImage(f, 1600).then(function (r) {
          return Store.savePhoto(r.blob, 'jpg').then(function (name) {
            var m = { name: name, title: '', species: '', category: '', notes: '', date: Date.now(), w: r.w, h: r.h, src: src };
            S.photos.unshift(m); added.push(m);
          });
        }).catch(function (e) { toast(e.message || 'Could not add that photo', 'warn'); });
      });
    });
    return chain.then(function () {
      if (!added.length) return;
      return saveNow().then(function () {
        if (cur().v === 'photos') refresh();
        if (added.length === 1) editPhoto(added[0].name, true); else toast(added.length + ' photos added', 'check');
        haptic(20);
      });
    });
  }
  function addPhotoBlob(blob, meta) {
    return Store.savePhoto(blob, 'jpg').then(function (name) {
      var m = Object.assign({ name: name, title: '', species: '', category: '', notes: '', date: Date.now(), src: 'build' }, meta || {});
      S.photos.unshift(m); return saveNow().then(function () { return m; });
    });
  }
  function editPhoto(name, isNew) {
    var p = photoMeta(name); if (!p) return;
    var cats = D.CATEGORIES.concat([{ id: 'other', name: 'Other' }]);
    sheet('<h2>' + (isNew ? 'Describe your piece' : 'Edit details') + '</h2>' +
      '<label class="fl">Title</label><input type="text" id="pe-title" maxlength="80" placeholder="For example: Walnut serving bowl" value="' + esc(p.title) + '">' +
      '<div class="two"><div><label class="fl">Type of work</label><select id="pe-cat"><option value="">Not set</option>' + cats.map(function (c) { return '<option value="' + c.id + '"' + (p.category === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div>' +
      '<div><label class="fl">Wood</label><select id="pe-sp"><option value="">Not set</option>' + D.SPECIES.map(function (s) { return '<option value="' + s.id + '"' + (p.species === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '<option value="other"' + (p.species === 'other' ? ' selected' : '') + '>Other wood</option></select></div></div>' +
      '<label class="fl">Notes</label><textarea id="pe-notes" maxlength="1200" placeholder="Finish used, hours spent, what you learned...">' + esc(p.notes) + '</textarea>' +
      '<button type="button" class="btn big amber" id="pe-save">' + I('check') + ' Save</button>',
    function (sh, close) {
      sh.querySelector('#pe-save').onclick = function () {
        p.title = sh.querySelector('#pe-title').value.trim().slice(0, 80);
        p.category = sh.querySelector('#pe-cat').value; p.species = sh.querySelector('#pe-sp').value;
        p.notes = sh.querySelector('#pe-notes').value.trim().slice(0, 1200);
        save(); close(); refresh(); toast('Saved', 'check');
      };
    });
  }
  ACTS.photo = function (el) { go({ v: 'photo', id: el.dataset.id }); };
  VIEWS.photo = function (r) {
    var p = photoMeta(r.id);
    if (!p) return { title: 'Photo', html: '<div class="empty">' + I('image') + '<p>This photo was deleted.</p></div>' };
    var sp = p.species && p.species !== 'other' ? D.species(p.species) : null, cat = p.category && p.category !== 'other' ? D.category(p.category) : null;
    var h = '<div class="detail-img"><img data-ph="' + esc(p.name) + '" alt="' + esc(p.title || 'My photo') + '" data-act="zoom-photo" data-id="' + esc(p.name) + '"><span class="zoom-hint">' + I('zoomIn') + 'Tap to zoom</span></div>';
    h += '<div class="detail-head"><h1>' + esc(p.title || (p.src === 'build' ? 'My 3D build' : 'Untitled piece')) + '</h1><div class="muted small">' + esc(new Date(p.date).toLocaleString()) + (p.src === 'build' ? ' . 3D workshop' : '') + '</div></div>';
    h += '<div class="specs">' + (sp ? '<button type="button" class="spec" data-act="go" data-v="species" data-id="' + sp.id + '"><span>Wood</span><b>' + esc(sp.name) + '</b></button>' : '<div class="spec"><span>Wood</span><b>' + (p.species === 'other' ? 'Other' : 'Not set') + '</b></div>') +
      '<div class="spec"><span>Type</span><b>' + esc(cat ? cat.name : p.category === 'other' ? 'Other' : 'Not set') + '</b></div>' +
      (p.score != null ? '<div class="spec"><span>Workshop score</span><b>' + p.score + ' of 100</b></div>' : '') + (p.w ? '<div class="spec"><span>Size</span><b>' + p.w + ' x ' + p.h + ' px</b></div>' : '') + '</div>';
    if (p.notes) h += '<div class="card"><p style="margin:0;white-space:pre-wrap">' + esc(p.notes) + '</p></div>';
    h += '<div class="two" style="margin-top:12px"><button type="button" class="btn ghost" data-act="ph-edit" data-id="' + esc(p.name) + '">' + I('edit') + ' Edit</button><button type="button" class="btn red" data-act="ph-del" data-id="' + esc(p.name) + '">' + I('trash') + ' Delete</button></div>';
    return { title: p.title || 'My photo', html: h };
  };
  ACTS['ph-edit'] = function (el) { editPhoto(el.dataset.id); };
  ACTS['ph-del'] = function (el) {
    var name = el.dataset.id;
    confirmSheet('Delete this photo?', 'It is removed from this phone. This cannot be undone.', 'Delete', function () {
      Store.deletePhoto(name).then(function () {
        S.photos = S.photos.filter(function (p) { return p.name !== name; }); save();
        if (cur().v === 'photo') back(); else refresh();
        toast('Photo deleted', 'trash');
      });
    }, true);
  };
  ACTS['zoom-photo'] = function (el) {
    var list = S.photos, idx = Math.max(0, list.map(function (p) { return p.name; }).indexOf(el.dataset.id));
    Promise.all(list.map(function (p) { return Store.url(p.name); })).then(function (urls) {
      openZoom(list.map(function (p, i) { return { src: urls[i], title: p.title || 'My photo', open: function () { stacks[tab][stacks[tab].length - 1] = { v: 'photo', id: p.name }; render(); } }; }), idx);
    });
  };

  /* ------------------------------- settings ------------------------------- */
  VIEWS.settings = function () {
    function tog(k, label, sub) { return '<div class="row-between" style="padding:8px 0"><div class="grow"><b>' + label + '</b>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div><button type="button" class="toggle' + (S[k] ? ' on' : '') + '" data-act="set-tog" data-id="' + k + '" aria-label="' + label + '" aria-pressed="' + !!S[k] + '"></button></div>'; }
    var h = '<div class="card"><h2>Workshop</h2><label class="fl">Units</label><div class="seg"><button type="button" data-act="set-units" data-id="mm" class="' + (S.units === 'mm' ? 'on' : '') + '">Millimetres</button><button type="button" data-act="set-units" data-id="in" class="' + (S.units === 'in' ? 'on' : '') + '">Inches</button></div>' +
      tog('challenge', 'Read the tape yourself', 'Hide the number readout when marking cuts in the 3D workshop.') + tog('haptic', 'Vibration', 'Feel each saw stroke and fitted part.') + tog('sound', 'Workshop sounds', 'Sawing and sanding sounds.') + '</div>';
    h += '<div class="card" id="upd-card"></div>';
    h += '<div class="card"><h2>Your data</h2><div class="kv"><span>Favourites</span><b>' + S.favs.length + '</b></div><div class="kv"><span>My photos</span><b>' + S.photos.length + '</b></div><div class="kv"><span>Finished 3D builds</span><b>' + S.builds.length + '</b></div>' +
      '<div class="kv"><span>Stored</span><b>' + (Store.mode() === 'native' ? 'On this phone (app storage)' : Store.mode() === 'idb' ? 'In this browser' : 'Memory only') + '</b></div>' +
      '<div class="two" style="margin-top:10px"><button type="button" class="btn ghost" data-act="reset-progress">Reset progress</button><button type="button" class="btn ghost" data-act="reset-favs">Clear favourites</button></div></div>';
    h += '<div class="card"><h2>About</h2><p class="muted" style="margin-top:6px">WoodCraft Studio ' + esc((Upd.info && Upd.info.name) || APP_VERSION) + '. A real wood art gallery, a woodworking course and a 3D workshop with procedural wood grain for ' + D.SPECIES.length + ' species. Works fully offline; the only network use is the optional update check.</p>' +
      '<p class="note">Gallery pieces are photo-realistic renderings created for this app. Wood grain in the 3D workshop is generated on the phone from real species data (colour, ring spacing, pores, figure).</p></div>';
    return { title: 'Settings', html: h };
  };
  ACTS['set-tog'] = function (el) { var k = el.dataset.id; S[k] = !S[k]; save(); refresh(); };
  ACTS['set-units'] = function (el) { S.units = el.dataset.id; save(); refresh(); };
  ACTS['reset-progress'] = function () { confirmSheet('Reset project progress?', 'All ticked project steps and finished 3D builds are cleared. Photos stay.', 'Reset', function () { S.steps = {}; S.builds = []; S.wb = null; save(); refresh(); toast('Progress reset'); }, true); };
  ACTS['reset-favs'] = function () { confirmSheet('Clear favourites?', 'Your saved gallery favourites are removed.', 'Clear', function () { S.favs = []; save(); refresh(); }, true); };

  /* ============================ APP UPDATES ============================= */
  // Same flow as the other APK-Maker apps: the native WoodUpdater bridge checks
  // the public GitHub release on launch, on resume, every 10 minutes while open
  // and every 30 minutes in the background (notification). Downloads are
  // SHA-256 and signature verified natively before the system installer opens.
  var UPD_API = 'https://api.github.com/repos/lifeemotorola/APK-Maker/releases/tags/apk-downloads';
  var UPD_ASSET = 'WoodCraft.apk';
  var Upd = {
    phase: 'idle', result: null, info: null, pct: 0, done: 0, total: 0, msg: '', sheet: false,
    native: function () { return window.WoodUpdater && typeof window.WoodUpdater.check === 'function' ? window.WoodUpdater : null; },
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
        fetch('build.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (b) {
          Upd.info = { code: b ? b.code : 0, name: b ? b.name : APP_VERSION, commit: b ? b.commit : '', builtAt: b ? b.time : '', auto: true, bridge: false };
          Upd.paint();
        }).catch(function () { Upd.info = { code: 0, name: APP_VERSION, commit: '', bridge: false }; });
      }
    },
    check: function (force) {
      var n = Upd.native();
      Upd.phase = 'checking'; Upd.msg = ''; Upd.paint();
      if (n) { n.check(!!force); return; }
      fetch(UPD_API, { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (rel) {
        var a = (rel.assets || []).filter(function (x) { return x.name === UPD_ASSET; })[0], latest = null;
        if (a) {
          latest = { url: a.browser_download_url, size: a.size, date: a.updated_at };
          String(a.label || '').split(';').forEach(function (p) { var i = p.indexOf('='); if (i > 0) latest[p.slice(0, i)] = p.slice(i + 1); });
          latest.code = parseInt(latest.code, 10) || 0;
        }
        var cur0 = (Upd.info && Upd.info.code) || 0;
        Upd.onEvent('result', JSON.stringify({ ok: true, available: !!latest && latest.code > cur0 && cur0 > 0, latest: latest, currentCode: cur0, checkedAt: Date.now(), browser: true }));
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
      save(); Upd.sheet = false; Upd.paint();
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
        if (d.available && wasAvail !== d.latest.code && !Upd.snoozed()) haptic(30);
      } else if (type === 'progress') {
        Upd.phase = 'downloading'; Upd.done = d.done || 0; Upd.total = d.total || 0;
        Upd.pct = Upd.total ? Math.min(100, Math.round(100 * Upd.done / Upd.total)) : 0;
      } else if (type === 'ready') {
        Upd.phase = 'ready'; Upd.pct = 100;
      } else if (type === 'permission') {
        Upd.phase = 'ready'; Upd.msg = 'Allow "Install unknown apps" for WoodCraft Studio, then come back: installation continues automatically.';
      } else if (type === 'installing') {
        Upd.phase = 'installing'; Upd.msg = 'Confirm the update in the Android installer. Your photos and progress are kept.';
      } else if (type === 'installed') {
        Upd.phase = 'current'; Upd.msg = 'Update installed.';
      } else if (type === 'error') {
        Upd.phase = 'error'; Upd.msg = d.message || 'Update failed.'; Upd.sheet = true;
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
      var root = $('upd-root');
      if (root) {
        var l = Upd.latest(), avail = Upd.result && Upd.result.available;
        var showBanner = avail && !Upd.sheet && !Upd.snoozed() && Upd.phase !== 'current';
        var busy = Upd.phase === 'downloading' || Upd.phase === 'installing';
        var html = '';
        if (showBanner || (busy && !Upd.sheet)) {
          html += '<div class="upd-banner" id="upd-banner"><span class="upd-ico">' + I('refresh') + '</span>' +
            '<div class="upd-bt"><b>' + (busy ? (Upd.phase === 'installing' ? 'Installing update' : 'Downloading update ' + Upd.pct + '%') : 'Update available') + '</b>' +
            '<span>WoodCraft Studio ' + esc(l ? l.version || '' : '') + ' (build ' + (l ? l.code : '') + ')</span></div>' +
            '<button type="button" class="btn sm amber" id="upd-open">' + (busy ? 'View' : 'Update') + '</button>' +
            (busy ? '' : '<button type="button" class="btn sm ghost" id="upd-later" aria-label="Later">' + I('x') + '</button>') + '</div>';
        }
        if (Upd.sheet) {
          var notes = (l && l.notes) || [], ci = Upd.info || {};
          var primary = Upd.phase === 'ready' ? 'Install now' : Upd.phase === 'error' ? 'Try again' : Upd.phase === 'downloading' ? 'Downloading...' : Upd.phase === 'installing' ? 'Waiting for installer...' : Upd.native() ? 'Download and install' : 'Download APK';
          html += '<div class="upd-shade" id="upd-shade"><div class="upd-sheet" role="dialog" aria-label="App update">' +
            '<div class="row-between"><div class="upd-title">' + I('refresh') + ' ' + (avail ? 'Update available' : Upd.phase === 'checking' ? 'Checking for updates' : 'App updates') + '</div>' +
            '<button type="button" class="icon-btn" id="upd-close" aria-label="Close">' + I('x') + '</button></div>' +
            (l && avail ? '<div class="upd-vers"><div><span>Installed</span><b>' + esc(ci.name || APP_VERSION) + '</b><small>build ' + (ci.code || '-') + '</small></div>' +
              '<span class="dim">' + I('chevR') + '</span>' +
              '<div><span>New</span><b>' + esc(l.version || '') + '</b><small>build ' + l.code + (l.size ? ' . ' + Upd.fmtSize(l.size) : '') + '</small></div></div>' +
              (notes.length ? '<label class="fl">What is new</label><ul class="upd-notes">' + notes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '') +
              (l.date ? '<p class="note">Published ' + esc(String(l.date).replace('T', ' ').replace('Z', ' UTC')) + (l.commit ? ' from commit ' + esc(String(l.commit).slice(0, 7)) : '') + '</p>' : '')
              : '<p class="muted" style="margin-top:8px">' + (Upd.phase === 'checking' ? 'Contacting the update server...' : Upd.phase === 'error' ? '' : 'You have the latest version.') + '</p>') +
            (Upd.phase === 'downloading' || Upd.phase === 'ready' ? '<div class="upd-prog">' + bar(Upd.pct / 100) + '</div><div class="muted small" style="margin-top:4px">' + (Upd.total ? Upd.fmtSize(Upd.done) + ' of ' + Upd.fmtSize(Upd.total) : '') + (Upd.phase === 'ready' ? ' Verified (SHA-256 and signature).' : '') + '</div>' : '') +
            (Upd.msg ? '<div class="upd-msg ' + (Upd.phase === 'error' ? 'bad' : '') + '">' + esc(Upd.msg) + '</div>' : '') +
            (avail || Upd.phase === 'error' ? '<button type="button" class="btn big amber" id="upd-go"' + (busy ? ' disabled' : '') + '>' + I('download') + ' ' + primary + '</button>' : '<button type="button" class="btn big ghost" id="upd-recheck">' + I('refresh') + ' Check again</button>') +
            (avail && !busy ? '<button type="button" class="btn big ghost" id="upd-snooze">Remind me later</button>' : '') +
            '<p class="note">Updates come from the official WoodCraft Studio build on GitHub. Your photos, favourites and progress stay on the phone and are kept after updating.</p>' +
            '</div></div>';
        }
        root.innerHTML = html;
        var q = function (id) { return document.getElementById(id); };
        if (q('upd-open')) q('upd-open').onclick = function () { Upd.sheet = true; Upd.paint(); };
        if (q('upd-later')) q('upd-later').onclick = function () { Upd.snooze(); };
        if (q('upd-close')) q('upd-close').onclick = function () { Upd.sheet = false; Upd.paint(); };
        if (q('upd-shade')) q('upd-shade').onclick = function (e) { if (e.target.id === 'upd-shade') { Upd.sheet = false; Upd.paint(); } };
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
      var status = Upd.phase === 'checking' ? 'Checking...' : r && r.available ? 'Update available: ' + (l.version || '') : Upd.phase === 'error' ? 'Check failed' : r ? 'Up to date' : 'Not checked yet';
      return '<div class="row-between"><h2>App updates</h2><span class="tag' + (r && r.available ? ' upd-tag-new' : '') + '">' + esc(status) + '</span></div>' +
        '<div class="kv"><span>Installed version</span><b>' + esc(i.name || APP_VERSION) + (i.code ? ' (build ' + i.code + ')' : '') + '</b></div>' +
        (i.commit ? '<div class="kv"><span>Source commit</span><b>' + esc(String(i.commit).slice(0, 7)) + '</b></div>' : '') +
        '<div class="kv"><span>Last checked</span><b>' + (when ? esc(when.toLocaleString()) : 'Never') + '</b></div>' +
        (i.bridge ? '<div class="row-between" style="margin-top:6px"><span>Check automatically</span><button type="button" class="toggle' + (i.auto !== false ? ' on' : '') + '" id="upd-auto" aria-label="Check automatically"></button></div>' +
          '<p class="note" style="margin:4px 0 0">On: checks when you open the app, every 10 minutes while it is open and every 30 minutes in the background, with a notification.</p>' : '<p class="note">Automatic updates run in the installed Android app.</p>') +
        '<div class="two" style="margin-top:10px"><button type="button" class="btn ghost" id="upd-check">' + I('refresh') + ' Check now</button>' +
        (r && r.available ? '<button type="button" class="btn amber" id="upd-card-go">' + I('download') + ' Update</button>' : '<span></span>') + '</div>';
    },
    bindCard: function () {
      var c = document.getElementById('upd-check'); if (c) c.onclick = function () { Upd.check(true); };
      var a = document.getElementById('upd-auto'); if (a) a.onclick = function () { Upd.setAuto(!(Upd.info && Upd.info.auto !== false)); Upd.paint(); };
      var g = document.getElementById('upd-card-go'); if (g) g.onclick = function () { Upd.sheet = true; Upd.paint(); };
    }
  };
  window.WoodUpdate = Upd;

  /* --------------------------------- shared ------------------------------- */
  function stockDims(part) {
    if (window.WoodBench) return window.WoodBench.stockDims(part);
    var s = part.size, g = part.grain === 'y' ? 1 : part.grain === 'z' ? 2 : 0, o = [0, 1, 2].filter(function (k) { return k !== g; });
    return { len: s[g], thk: Math.min(s[o[0]], s[o[1]]), wid: Math.max(s[o[0]], s[o[1]]) };
  }
  // Exposed for workshop.js (registered before boot).
  window.WC = {
    D: D, C: C, G: G, Store: Store, VIEWS: VIEWS, ACTS: ACTS, UI: UI,
    get S() { return S; }, save: save, saveNow: saveNow, I: I, esc: esc, level: level, bar: bar, L: L, plural: plural, sw: sw,
    toast: toast, haptic: haptic, sheet: sheet, confirmSheet: confirmSheet, go: go, back: back, refresh: refresh, render: render,
    setTab: setTab, cur: cur, stacks: stacks, addPhotoBlob: addPhotoBlob, stockDims: stockDims, fillSwatches: function (el) { fillSwatches(el); },
    tab: function () { return tab; }
  };

  /* ---------------------------------- boot -------------------------------- */
  function boot() {
    view = $('view');
    $('back-btn').innerHTML = I('chevL');
    $('settings-btn').innerHTML = I('gear');
    [].forEach.call(document.querySelectorAll('[data-ico]'), function (e) { e.innerHTML = I(e.dataset.ico); });
    $('back-btn').onclick = back;
    $('settings-btn').onclick = function () { if (cur().v !== 'settings') go({ v: 'settings' }); };
    $('brand').onclick = function () { if (!stacks[tab].length) view.scrollTo({ top: 0, behavior: 'smooth' }); };
    [].forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.onclick = function () { setTab(b.dataset.tab); }; });
    document.addEventListener('click', function (e) {
      var el = e.target.closest('[data-act]');
      if (!el || !document.body.contains(el)) return;
      var fn = ACTS[el.dataset.act];
      if (fn) { e.preventDefault(); e.stopPropagation(); fn(el, e); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') back();
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-act][role=button]')) { e.preventDefault(); e.target.click(); }
    });
    Store.init().then(function () { return Store.get('state'); }).then(function (st) {
      if (st && typeof st === 'object') Object.keys(S).forEach(function (k) { if (st[k] !== undefined) S[k] = st[k]; });
      if (!Array.isArray(S.favs)) S.favs = [];
      if (!Array.isArray(S.photos)) S.photos = [];
      if (!Array.isArray(S.builds)) S.builds = [];
      if (S.wb && !D.project(S.wb.project)) S.wb = null;
    }).catch(function (e) { console.warn('state load failed', e); }).then(function () {
      render();
      Upd.init();
      document.documentElement.setAttribute('data-ready', '1');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
})();
