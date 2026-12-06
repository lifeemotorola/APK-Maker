/* WoodCraft Studio - workshop rules and calculators (pure logic, no DOM).
 * Shared by the 3D workshop, the calculators and the unit tests. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WoodCraft = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var GRITS = [80, 120, 180, 220];
  var MM_PER_IN = 25.4;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function round(v, d) { var p = Math.pow(10, d || 0); return Math.round(v * p) / p; }

  /* ------------------------------- units --------------------------------- */
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  // 304.8 -> "12 in" ; 22 -> "7/8 in" ; 450 -> "17 23/32 in" (nearest 1/32 in)
  function toFraction(mm, denom) {
    denom = denom || 32;
    var inches = mm / MM_PER_IN, whole = Math.floor(inches), n = Math.round((inches - whole) * denom);
    if (n === denom) { whole++; n = 0; }
    if (!n) return whole + ' in';
    var g = gcd(n, denom);
    return (whole ? whole + ' ' : '') + (n / g) + '/' + (denom / g) + ' in';
  }
  // "7/8", "1 1/2", "12", "3.5" (inches) -> mm
  function parseInches(s) {
    s = String(s || '').trim().replace(/in(ch(es)?)?$/i, '').replace(/"/g, '').trim();
    if (!s) return NaN;
    var m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (m) return (+m[1] + (+m[2]) / (+m[3])) * MM_PER_IN;
    m = s.match(/^(\d+)\/(\d+)$/);
    if (m) return (+m[1] / +m[2]) * MM_PER_IN;
    var v = parseFloat(s);
    return /^\d*\.?\d+$/.test(s) ? v * MM_PER_IN : NaN;
  }
  function fmtLen(mm, units) {
    if (units === 'in') return toFraction(mm);
    return (Math.abs(mm - Math.round(mm)) < 0.05 ? Math.round(mm) : round(mm, 1)) + ' mm';
  }

  /* ---------------------------- calculators ------------------------------ */
  // Board feet = thickness(in) x width(in) x length(in) / 144.
  function boardFeet(lenMm, widMm, thkMm, qty) {
    return (thkMm / MM_PER_IN) * (widMm / MM_PER_IN) * (lenMm / MM_PER_IN) / 144 * (qty || 1);
  }
  function cubicMetres(lenMm, widMm, thkMm, qty) { return lenMm * widMm * thkMm * 1e-9 * (qty || 1); }
  function weightKg(species, lenMm, widMm, thkMm, qty) { return cubicMetres(lenMm, widMm, thkMm, qty) * species.density; }
  // Finish needed: coverage about 12 m2 per litre per coat for brushed oil/varnish.
  function finishLitres(areaM2, coats, coverage) { return areaM2 * (coats || 1) / (coverage || 12); }
  function partArea(size) { var x = size[0], y = size[1], z = size[2]; return 2 * (x * y + y * z + x * z) * 1e-6; }
  function projectArea(project) { return project.parts.reduce(function (s, p) { return s + partArea(p.size); }, 0); }
  function projectStock(project, species) {
    var vol = 0, bf = 0;
    project.parts.forEach(function (p) { vol += cubicMetres(p.size[0], p.size[1], p.size[2]); bf += boardFeet(p.size[0], p.size[1], p.size[2]); });
    var waste = 1.25; // 25 percent allowance for cuts, defects and milling
    return { m3: vol * waste, boardFeet: bf * waste, kg: species ? vol * species.density : 0 };
  }

  /* ------------------------------ cutting -------------------------------- */
  function partLength(part) {
    var i = part.grain === 'y' ? 1 : part.grain === 'z' ? 2 : 0;
    return part.size[i];
  }
  // Cross-section the saw passes through (the two dimensions that are not the length).
  function cutSection(part) {
    var s = part.size, i = part.grain === 'y' ? 1 : part.grain === 'z' ? 2 : 0;
    var o = [0, 1, 2].filter(function (k) { return k !== i; });
    return { w: Math.max(s[o[0]], s[o[1]]), t: Math.min(s[o[0]], s[o[1]]) };
  }
  // Saw strokes needed: harder and bigger cross sections take more strokes.
  function strokesFor(species, part) {
    var c = cutSection(part), area = c.w * c.t; // mm2
    var hard = species.janka / 1000;
    return clamp(Math.round(3 + area / 900 * (0.6 + hard * 0.7)), 4, 40);
  }
  // Accuracy of one cut: within 0.5 mm is perfect, 3 mm or more scores zero.
  function cutAccuracy(errMm) {
    var e = Math.abs(errMm);
    if (e <= 0.5) return 1;
    return clamp(1 - (e - 0.5) / 2.5, 0, 1);
  }
  function cutVerdict(errMm) {
    var e = Math.abs(errMm);
    if (e <= 0.5) return 'Perfect cut';
    if (e <= 1.5) return 'Good cut';
    if (e <= 3) return 'A little off: the joint will show a gap';
    return errMm > 0 ? 'Too long: you will need to trim it' : 'Too short: this part will not fit well';
  }

  /* ------------------------------- joints -------------------------------- */
  // Each project rates the joints that suit it from 1 to 3.
  function jointScore(project, jointId) {
    var r = project.joints[jointId] || 0;
    return r >= 3 ? 1 : r === 2 ? 0.8 : r === 1 ? 0.55 : 0.3;
  }

  /* ------------------------------ sanding -------------------------------- */
  // progress: { 80: 0..1, 120: 0..1, ... } and order: grits in the order used.
  function sandScore(progress, order) {
    var done = GRITS.filter(function (g) { return (progress[g] || 0) >= 0.999; });
    var skipped = 0, prev = -1, notes = [];
    order = (order || []).filter(function (g, i, a) { return a.indexOf(g) === i; });
    order.forEach(function (g) {
      var idx = GRITS.indexOf(g);
      if (idx > prev + 1) skipped += idx - prev - 1;
      if (idx < prev) notes.push('Going back to a coarser grit undid some of your work.');
      prev = Math.max(prev, idx);
    });
    var finest = done.length ? Math.max.apply(null, done) : 0;
    var score = 1;
    if (!done.length) return { score: 0, finest: 0, skipped: 0, notes: ['The piece was not sanded.'] };
    if (skipped) { score -= 0.15 * skipped; notes.push('Skipped ' + skipped + ' grit' + (skipped > 1 ? 's' : '') + ': deep scratches will show under the finish.'); }
    if (finest < 180) { score -= finest < 120 ? 0.35 : 0.2; notes.push('Stopped at ' + finest + ' grit: the surface is still rough.'); }
    if (done.indexOf(80) < 0 && order[0] !== 120) { score -= 0.1; notes.push('Saw marks were left because the first grit was too fine.'); }
    return { score: clamp(score, 0, 1), finest: finest, skipped: skipped, notes: notes };
  }
  // Visible roughness 1 (raw saw marks) .. 0.05 (silky), used by the 3D view.
  // Each grit can only bring the surface down to its own scratch depth, and a
  // finer grit works slowly when the previous grit was skipped or unfinished.
  var GRIT_FLOOR = [0.55, 0.32, 0.15, 0.05];
  function roughnessFor(progress) {
    var r = 1;
    GRITS.forEach(function (g, i) {
      var p = clamp(progress[g] || 0, 0, 1); if (!p) return;
      var eff = (i === 0 || r <= GRIT_FLOOR[i - 1] + 0.02) ? 1 : 0.45;
      if (r > GRIT_FLOOR[i]) r -= p * eff * (r - GRIT_FLOOR[i]);
    });
    return clamp(r, 0, 1);
  }

  /* ------------------------------ finishing ------------------------------ */
  function finishScore(project, finish, coats, stainId) {
    var notes = [], s = 1;
    if (!finish) return { score: 0, notes: ['No finish: the wood is unprotected.'] };
    if (project.food && !finish.food) { s -= 0.5; notes.push(finish.name + ' is not food safe: use mineral oil, tung oil, wax or shellac on a cutting board.'); }
    if (project.outdoor && !finish.outdoor) { s -= 0.3; notes.push('Outdoor work needs an exterior finish such as spar varnish.'); }
    if (project.food && stainId && stainId !== 'none') { s -= 0.2; notes.push('Do not stain surfaces that touch food.'); }
    var need = finish.coats;
    if (coats < need) { s -= 0.12 * (need - coats); notes.push('Only ' + coats + ' of ' + need + ' recommended coats.'); }
    if (coats > need + 2) { s -= 0.1; notes.push('Too many coats: the film can turn cloudy or soft.'); }
    return { score: clamp(s, 0, 1), notes: notes };
  }
  // Colour of the finished surface: base colour, stain, amber and wet darkening.
  function hexToRgb(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function rgbToHex(c) { return '#' + c.map(function (v) { v = Math.round(clamp(v, 0, 255)); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  // Multiplier applied over the bare wood texture (white = unchanged).
  function finishTint(finish, stain, coverage) {
    var c = [255, 255, 255], k = clamp(coverage == null ? 1 : coverage, 0, 1);
    if (stain && stain.tint) {
      // multiply blend toward the (brightened) stain colour
      var t = hexToRgb(stain.tint), st = stain.strength * k;
      c = c.map(function (v, i) { return v * (1 - st) + Math.min(255, t[i] * 1.6) * st; });
    }
    if (finish) {
      var w = 1 - finish.wet * 0.55 * k, am = finish.amber * 0.35 * k;
      c = [c[0] * w, c[1] * w * (1 - am * 0.25), c[2] * w * (1 - am)];
    }
    return rgbToHex(c);
  }

  /* ------------------------------- totals -------------------------------- */
  function totalScore(parts) {
    // weights: measuring and cutting 35, joinery 20, sanding 25, finish 20
    var s = parts.cut * 35 + parts.joint * 20 + parts.sand * 25 + parts.finish * 20;
    return Math.round(clamp(s, 0, 100));
  }
  function starsFor(score) { return score >= 90 ? 3 : score >= 70 ? 2 : score > 0 ? 1 : 0; }
  function title(score) {
    return score >= 95 ? 'Master craftsman' : score >= 85 ? 'Journeyman' : score >= 70 ? 'Skilled apprentice' : score >= 50 ? 'Apprentice' : 'Beginner';
  }

  return {
    GRITS: GRITS, MM_PER_IN: MM_PER_IN,
    toFraction: toFraction, parseInches: parseInches, fmtLen: fmtLen,
    boardFeet: boardFeet, cubicMetres: cubicMetres, weightKg: weightKg, finishLitres: finishLitres,
    partArea: partArea, projectArea: projectArea, projectStock: projectStock,
    partLength: partLength, cutSection: cutSection, strokesFor: strokesFor, cutAccuracy: cutAccuracy, cutVerdict: cutVerdict,
    jointScore: jointScore, sandScore: sandScore, roughnessFor: roughnessFor,
    finishScore: finishScore, finishTint: finishTint, hexToRgb: hexToRgb, rgbToHex: rgbToHex,
    totalScore: totalScore, starsFor: starsFor, title: title, clamp: clamp, round: round
  };
});
