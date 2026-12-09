/* WoodCraft Studio - procedural wood grain.
 * Generates seamless face-grain textures (growth rings, cathedral arches,
 * ribbon stripe, curl, oak rays, pine knots, burl swirls, pores and fibres),
 * end-grain ring textures, bump maps, saw-mark overlays and finished swatches
 * from the per-species parameters in data.js. Everything is drawn on <canvas>,
 * so the app needs no texture downloads. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WoodGrain = api;
})(typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  /* ------------------------------ noise ---------------------------------- */
  function rng(seed) {
    var s = seed >>> 0 || 1;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function hashStr(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  function Noise(seed) {
    var r = rng(seed), p = new Uint8Array(512), v = new Float32Array(256), i;
    for (i = 0; i < 256; i++) { p[i] = i; v[i] = r(); }
    for (i = 255; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = p[i]; p[i] = p[j]; p[j] = t; }
    for (i = 0; i < 256; i++) p[i + 256] = p[i];
    // Periodic value noise: the lattice wraps every px by py cells, so textures tile.
    function vn(x, y, px, py) {
      var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      var x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
      x0 &= 255; x1 &= 255; y0 &= 255; y1 &= 255;
      var a = v[p[p[x0] + y0]], b = v[p[p[x1] + y0]], c = v[p[p[x0] + y1]], d = v[p[p[x1] + y1]];
      var u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
      return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
    }
    // u, v in 0..1 (one tile); fx, fy = integer cells per tile.
    this.n = function (u, v, fx, fy) { return vn(u * fx, v * fy, fx, fy); };
    this.fbm = function (u, v, fx, fy, oct) {
      var s = 0, a = 0.5, t = 0;
      for (var k = 0; k < (oct || 3); k++) { s += a * vn(u * fx, v * fy, fx, fy); t += a; a *= 0.5; fx *= 2; fy *= 2; }
      return s / t;
    };
  }

  var TAU = Math.PI * 2;
  function smooth(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function hex(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function frac(x) { return x - Math.floor(x); }

  /* ------------------------ face grain sampler --------------------------- */
  // Returns tone 0 (light earlywood) .. 1 (dark latewood) plus a height value,
  // for u along the grain and v across it (both 0..1, seamless).
  function sampler(sp, seedExtra) {
    var g = sp.grain, N = new Noise(hashStr(sp.id + (seedExtra || '')));
    var rings = Math.max(2, Math.round(g.rings)), fig = g.figure, warp = g.warp, con = g.contrast;
    var knots = [];
    if (fig === 'knots') { knots = [[0.28, 0.35, 0.05], [0.74, 0.8, 0.035]]; }
    // Log-slice model: the board is a plane cut through the cone-shaped growth
    // rings of a log. v (across the grain) is mirrored around the board centre
    // (seamless, like a flat-sawn board whose heart is in the middle), the
    // distance from the pith wobbles slowly along the length (taper, sweep),
    // so flat-sawn woods show nested cathedral arches and quarter-sawn woods
    // show nearly straight, slightly uneven lines.
    var flat = fig === 'cathedral' || fig === 'knots';
    var d0 = flat ? 0.1 : fig === 'rays' ? 0.45 : 0.9;          // board distance from the pith
    var amp = flat ? 0.09 : fig === 'rays' ? 0.06 : 0.04;        // sweep along the length
    var ph = (hashStr(sp.id) % 628) / 100;
    var rmin = d0 - amp, rmax = Math.sqrt(0.25 + (d0 + amp) * (d0 + amp));
    var k = rings * 2.2 / (rmax - rmin);
    return function (u, v) {
      var t, h, lw;
      if (fig === 'burl') {
        var rb0 = (v + (N.fbm(u, v, 4, 4, 4) - 0.5) * 1.6 * warp + (N.fbm(u, v, 9, 9, 2) - 0.5) * 0.35) * rings;
        var fb = frac(rb0);
        lw = Math.pow(fb, 2.6) * (1 - smooth(0.93, 1, fb));
        t = (1 - con) * 0.35 + con * lw + (N.n(u, v, 32, 32) - 0.5) * 0.14;
        h = 1 - lw * 0.6;
      } else {
        for (var q = 0; q < knots.length; q++) {
          var kx = u - knots[q][0], ky = v - knots[q][1];
          kx -= Math.round(kx); ky -= Math.round(ky);
          var kr = knots[q][2], e2 = (kx * kx) / (kr * kr * 9) + (ky * ky) / (kr * kr);
          if (e2 < 1) return { t: Math.min(1, 0.72 + 0.28 * (1 - e2) + (N.n(u, v, 64, 64) - 0.5) * 0.12), h: 0.2 };
        }
        var dv = Math.abs(frac(v) - 0.5);
        var dz = d0 + amp * Math.sin(TAU * u + ph) + amp * 0.35 * Math.sin(2 * TAU * u + ph * 1.7) + (N.fbm(u, v, 2, 1, 2) - 0.5) * 0.06 * warp;
        // rings bend around knots
        for (var q2 = 0; q2 < knots.length; q2++) {
          var ax = u - knots[q2][0], ay = v - knots[q2][1];
          ax -= Math.round(ax); ay -= Math.round(ay);
          dz -= Math.exp(-(ax * ax) / (knots[q2][2] * knots[q2][2] * 40) - (ay * ay) / (knots[q2][2] * knots[q2][2] * 6)) * 0.035;
        }
        // flat-sawn: true cone slice (arches); quarter-sawn: near-parallel lines that sweep about one ring
        var r = flat ? Math.sqrt(dv * dv + dz * dz) * k
          : dv * rings * 4.4 + (dz - d0) / amp * 0.9 + (N.fbm(u, v, 3, 2, 2) - 0.5) * 1.4 * warp;
        r += (N.fbm(u, v, 1, 5, 3) - 0.5) * 1.2 * warp;              // uneven ring widths
        var f = frac(r);
        lw = smooth(0.5, 0.9, f) * (1 - smooth(0.94, 1, f));         // gradual early-to-latewood, sharp boundary
        t = (1 - con) * 0.38 + con * lw * 0.95;
        h = 1 - lw * 0.6;
      }
      t += (N.n(u, v, 6, 320) - 0.5) * 0.13 + (N.n(u, v, 20, 700) - 0.5) * 0.07; // fibre streaks along the grain
      t += (N.fbm(u, v, 1, 3, 2) - 0.5) * 0.14;                                    // broad colour variation
      if (fig === 'ribbon' || fig === 'interlocked') {
        var rb = Math.sin(TAU * (v * (fig === 'ribbon' ? 9 : 6) + 0.08 * Math.sin(TAU * u)));
        t += rb * (fig === 'ribbon' ? 0.12 : 0.07);
      }
      if (fig === 'curly') t += Math.sin(TAU * (u * 34 + (N.n(u, v, 3, 4) - 0.5) * 1.5)) * 0.08;
      if (fig === 'rays') { var fl = N.n(u, v, 96, 18); if (fl > 0.8) { t -= (fl - 0.8) * 1.5; h += 0.2; } }
      if (g.pores > 0) {
        var pn = N.n(u, v, 70, 460);
        if (pn > 1 - g.pores * 0.3) { t += 0.2 * g.pores + 0.08; h -= 0.5; }
      }
      return { t: Math.max(0, Math.min(1, t)), h: h };
    };
  }

  function makeCanvas(w, h) {
    if (root && root.document) { var c = root.document.createElement('canvas'); c.width = w; c.height = h; return c; }
    return null;
  }

  var cache = {};
  // Face grain texture: x runs along the grain. Physical size of one tile: FACE_M metres.
  var FACE_M = [0.8, 0.26];
  function face(sp, size) {
    size = size || 512;
    var key = 'f' + sp.id + size;
    if (cache[key]) return cache[key];
    var W = size, H = size >> 1;
    var c = makeCanvas(W, H), b = makeCanvas(W, H);
    var ctx = c.getContext('2d'), bctx = b.getContext('2d');
    var img = ctx.createImageData(W, H), bimg = bctx.createImageData(W, H);
    var L = hex(sp.grain.light), D = hex(sp.grain.dark), S = sampler(sp);
    for (var y = 0; y < H; y++) {
      var v = y / H;
      for (var x = 0; x < W; x++) {
        var s = S(x / W, v), i = (y * W + x) * 4, t = s.t;
        img.data[i] = L[0] + (D[0] - L[0]) * t;
        img.data[i + 1] = L[1] + (D[1] - L[1]) * t;
        img.data[i + 2] = L[2] + (D[2] - L[2]) * t;
        img.data[i + 3] = 255;
        var hv = Math.max(0, Math.min(255, s.h * 255));
        bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = hv; bimg.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0); bctx.putImageData(bimg, 0, 0);
    return (cache[key] = { canvas: c, bump: b, metres: FACE_M });
  }

  // End grain: growth rings around an off-centre pith, with radial rays.
  function end(sp, size) {
    size = size || 256;
    var key = 'e' + sp.id + size;
    if (cache[key]) return cache[key];
    var c = makeCanvas(size, size), ctx = c.getContext('2d'), img = ctx.createImageData(size, size);
    var L = hex(sp.grain.light), D = hex(sp.grain.dark), N = new Noise(hashStr(sp.id + 'end'));
    var px = 0.5 + (N.n(0.3, 0.3, 4, 4) - 0.5) * 0.6, py = -0.9, rings = sp.grain.rings * 2.2;
    for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
      var u = x / size, v = y / size, dx = u - px, dy = v - py;
      var d = Math.sqrt(dx * dx + dy * dy), a = Math.atan2(dy, dx);
      var r = d * rings + (N.fbm(u, v, 4, 4, 3) - 0.5) * sp.grain.warp * 0.8;
      var f = frac(r), lw = Math.pow(f, 2.4) * (1 - smooth(0.92, 1, f));
      var t = (1 - sp.grain.contrast) * 0.4 + sp.grain.contrast * lw * 1.1;
      var ray = N.n(a * 3 / TAU + 0.5, d, 180, 6);
      if (ray > 0.86) t -= 0.12;
      t += (N.n(u, v, 128, 128) - 0.5) * 0.14 + 0.08;
      t = Math.max(0, Math.min(1, t));
      var i = (y * size + x) * 4;
      img.data[i] = L[0] + (D[0] - L[0]) * t; img.data[i + 1] = L[1] + (D[1] - L[1]) * t; img.data[i + 2] = L[2] + (D[2] - L[2]) * t; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return (cache[key] = c);
  }

  // Saw marks and raised fibres for unsanded wood (transparent overlay).
  function sawMarks() {
    if (cache.saw) return cache.saw;
    var W = 512, H = 256, c = makeCanvas(W, H), ctx = c.getContext('2d'), img = ctx.createImageData(W, H), N = new Noise(77);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var u = x / W, v = y / H;
      // arcs across the grain (circular saw / planer marks), every ~12 px
      var arc = frac(u * 40 + 0.35 * Math.pow(v - 0.5, 2) * 4 + (N.n(u, v, 16, 8) - 0.5) * 0.3);
      var mark = smooth(0.7, 0.92, arc) * (1 - smooth(0.92, 1, arc));
      var fuzz = N.n(u, v, 160, 300);
      var a = mark * 0.32 + Math.max(0, fuzz - 0.62) * 0.7;
      var i = (y * W + x) * 4, l = 235 + fuzz * 20;
      img.data[i] = l; img.data[i + 1] = l * 0.97; img.data[i + 2] = l * 0.9; img.data[i + 3] = Math.min(255, a * 255);
    }
    ctx.putImageData(img, 0, 0);
    return (cache.saw = c);
  }

  // A finished-looking swatch for lists and details (canvas).
  function swatch(sp, w, h, opt) {
    opt = opt || {};
    var c = makeCanvas(w, h), ctx = c.getContext('2d');
    var src = opt.end ? end(sp, 256) : face(sp, 512).canvas;
    if (opt.end) ctx.drawImage(src, 0, 0, w, h);
    else {
      var sw0 = src.width * Math.min(1, (w / h) / 2), sx = Math.min((opt.offset || 0) * src.width, src.width - sw0);
      ctx.drawImage(src, Math.max(0, sx), 0, sw0, src.height, 0, 0, w, h);
    }
    if (opt.tint && opt.tint.toLowerCase() !== '#ffffff') {
      ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = opt.tint; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (opt.sheen) {
      var g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.42, 'rgba(255,255,255,' + (0.05 + opt.sheen * 0.1) + ')');
      g.addColorStop(0.5, 'rgba(255,255,255,' + (opt.sheen * 0.42) + ')');
      g.addColorStop(0.58, 'rgba(255,255,255,' + (0.05 + opt.sheen * 0.1) + ')');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    return c;
  }
  function swatchURL(sp, w, h, opt) {
    var key = 's' + sp.id + w + 'x' + h + JSON.stringify(opt || {});
    if (cache[key]) return cache[key];
    try { return (cache[key] = swatch(sp, w, h, opt).toDataURL('image/jpeg', 0.86)); } catch (e) { return ''; }
  }

  return { Noise: Noise, sampler: sampler, face: face, end: end, sawMarks: sawMarks, swatch: swatch, swatchURL: swatchURL, FACE_M: FACE_M, hashStr: hashStr };
});
