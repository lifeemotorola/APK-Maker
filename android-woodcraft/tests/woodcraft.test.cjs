// WoodCraft Studio unit tests: content integrity, workshop rules, wood grain
// generator and storage fallback. Run: node --test android-woodcraft/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WEB = path.join(__dirname, '..', 'web');
function load(files, extra) {
  const ctx = Object.assign({ console, Math, JSON, Date, Promise, setTimeout, clearTimeout, Uint8Array, Float32Array }, extra || {});
  ctx.window = ctx;
  vm.createContext(ctx);
  files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), ctx, { filename: f }));
  return ctx;
}
const ctx = load(['data.js', 'craft.js', 'grain.js', 'bench3d.js']);
const D = ctx.WoodData, C = ctx.WoodCraft, G = ctx.WoodGrain, B = ctx.WoodBench;
const ids = (list) => list.map((x) => x.id);
const HEX = /^#[0-9a-f]{6}$/i;

test('every list has unique ids and the expected size', () => {
  const sizes = { CATEGORIES: 6, ART: 10, SPECIES: 20, TOOLS: 22, JOINTS: 14, FINISHES: 11, STAINS: 7, PROJECTS: 6 };
  for (const k of Object.keys(sizes)) {
    assert.equal(D[k].length, sizes[k], k);
    assert.equal(new Set(ids(D[k])).size, D[k].length, k + ' ids unique');
  }
  assert.ok(D.SAFETY.length >= 8);
  assert.ok(D.BASICS.length >= 5);
});

test('gallery art references existing wood, finish, tools, category, project and images', () => {
  for (const a of D.ART) {
    assert.ok(D.species(a.wood), a.id + ' wood ' + a.wood);
    assert.ok(D.finish(a.finish), a.id + ' finish ' + a.finish);
    assert.ok(D.category(a.category), a.id + ' category');
    if (a.project !== null) assert.ok(D.project(a.project), a.id + ' project');
    assert.ok(a.level >= 1 && a.level <= 5);
    assert.ok(a.hours > 0 && a.steps.length >= 3 && a.blurb.length > 40);
    for (const t of a.tools) assert.ok(D.tool(t), a.id + ' tool ' + t);
    for (const dir of ['art', 'thumb']) {
      const f = path.join(WEB, 'img', dir, a.id + '.jpg');
      assert.ok(fs.existsSync(f), 'missing ' + f);
      assert.ok(fs.statSync(f).size > 10000, 'image too small ' + f);
    }
  }
  // every category has at least one piece
  for (const c of D.CATEGORIES) assert.ok(D.ART.some((a) => a.category === c.id), 'empty category ' + c.id);
});

test('species carry valid grain parameters', () => {
  const figures = ['knots', 'straight', 'cathedral', 'interlocked', 'ribbon', 'curly', 'rays', 'burl'];
  for (const s of D.SPECIES) {
    const g = s.grain;
    for (const k of ['light', 'dark', 'base']) assert.match(g[k], HEX, s.id + ' ' + k);
    assert.ok(figures.includes(g.figure), s.id + ' figure');
    assert.ok(g.rings >= 2 && g.rings <= 40, s.id + ' rings');
    for (const k of ['contrast', 'pores', 'warp']) assert.ok(g[k] >= 0 && g[k] <= 1.5, s.id + ' ' + k);
    assert.ok(s.janka > 100 && s.janka < 4000 && s.density > 100 && s.density < 1400, s.id);
    assert.ok(['softwood', 'hardwood'].includes(s.kind));
    assert.ok(s.price >= 1 && s.price <= 5);
  }
});

test('tools use icons that exist in the app icon set', () => {
  const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
  const icons = new Set([...app.matchAll(/^\s{4}(\w+): '</gm)].map((m) => m[1]));
  assert.ok(icons.size > 50);
  for (const t of D.TOOLS) {
    assert.ok(icons.has(t.icon), 'icon ' + t.icon);
    assert.ok(['measure', 'hand', 'power', 'safety'].includes(t.kind));
    assert.ok(t.what && t.tip && typeof t.safety === 'string');
  }
});

test('joints reference tools and have a 3D model', () => {
  for (const j of D.JOINTS) {
    for (const t of j.tools) assert.ok(D.tool(t), j.id + ' tool ' + t);
    assert.ok(j.strength >= 1 && j.strength <= 5 && j.difficulty >= 1 && j.difficulty <= 5);
    const build = B.JOINT_BUILD[j.id];
    assert.equal(typeof build, 'function', 'no 3D model for ' + j.id);
    const m = build();
    assert.ok(m.a.length && m.b.length && m.dir.length === 3, j.id);
    for (const s of m.a.concat(m.b)) assert.ok(s.box || s.poly || s.cyl, j.id + ' shape');
  }
});

test('finishes and stains are well formed', () => {
  for (const f of D.FINISHES) {
    for (const k of ['sheen', 'build', 'amber', 'wet']) assert.ok(f[k] >= 0 && f[k] <= 1, f.id + ' ' + k);
    assert.ok(f.coats >= 1 && f.dry > 0 && f.protect >= 1 && f.protect <= 5);
    assert.equal(typeof f.food, 'boolean'); assert.equal(typeof f.outdoor, 'boolean');
  }
  assert.ok(D.FINISHES.some((f) => f.food) && D.FINISHES.some((f) => f.outdoor));
  assert.equal(D.STAINS[0].id, 'none');
  for (const s of D.STAINS.slice(1)) { assert.match(s.tint, HEX); assert.ok(s.strength > 0 && s.strength <= 1); }
});

test('projects: joints, woods and parts are consistent and sit on the bench', () => {
  for (const p of D.PROJECTS) {
    assert.ok(Object.keys(p.joints).length >= 2, p.id);
    for (const j of Object.keys(p.joints)) { assert.ok(D.joint(j), p.id + ' joint ' + j); assert.ok([1, 2, 3].includes(p.joints[j])); }
    assert.ok(Object.values(p.joints).includes(3), p.id + ' needs a best joint');
    for (const w of p.woods) assert.ok(D.species(w), p.id + ' wood ' + w);
    assert.equal(new Set(ids(p.parts)).size, p.parts.length);
    let minY = Infinity;
    for (const pt of p.parts) {
      assert.equal(pt.size.length, 3); assert.equal(pt.pos.length, 3); assert.equal(pt.explode.length, 3);
      assert.ok(pt.size.every((v) => v > 0), p.id + '.' + pt.id + ' size');
      assert.ok(['x', 'y', 'z'].includes(pt.grain));
      // the grain runs along the longest dimension (wood is long-grain stock)
      const d = B.stockDims(pt);
      assert.ok(d.len > d.thk, p.id + '.' + pt.id + ' grain must not run through the thickness');
      minY = Math.min(minY, pt.pos[1] - pt.size[1] / 2);
    }
    assert.ok(Math.abs(minY) < 1, p.id + ' rests on the bench (min y ' + minY + ')');
    // parts may touch but must not substantially overlap
    for (let i = 0; i < p.parts.length; i++) for (let k = i + 1; k < p.parts.length; k++) {
      const a = p.parts[i], b = p.parts[k];
      let vol = 1;
      for (let ax = 0; ax < 3; ax++) {
        const lo = Math.max(a.pos[ax] - a.size[ax] / 2, b.pos[ax] - b.size[ax] / 2), hi = Math.min(a.pos[ax] + a.size[ax] / 2, b.pos[ax] + b.size[ax] / 2);
        vol *= Math.max(0, hi - lo);
      }
      const small = Math.min(a.size[0] * a.size[1] * a.size[2], b.size[0] * b.size[1] * b.size[2]);
      assert.ok(vol / small < 0.02, p.id + ': ' + a.id + ' overlaps ' + b.id + ' (' + Math.round(vol / small * 100) + ' percent)');
    }
    assert.ok(p.steps.length >= 4);
  }
});

test('units: fractions and inch parsing', () => {
  assert.equal(C.toFraction(19.05), '3/4 in');
  assert.equal(C.toFraction(304.8), '12 in');
  assert.equal(C.toFraction(38.1), '1 1/2 in');
  assert.equal(C.toFraction(0.79375), '1/32 in');
  assert.ok(Math.abs(C.parseInches('1 1/2') - 38.1) < 1e-9);
  assert.ok(Math.abs(C.parseInches('3/4"') - 19.05) < 1e-9);
  assert.ok(Math.abs(C.parseInches('12 in') - 304.8) < 1e-9);
  assert.ok(Number.isNaN(C.parseInches('abc')));
  assert.equal(C.fmtLen(450, 'mm'), '450 mm');
  assert.equal(C.fmtLen(12.25, 'mm'), '12.3 mm');
});

test('calculators: board feet, volume, weight and finish', () => {
  assert.ok(Math.abs(C.boardFeet(304.8, 304.8, 25.4) - 1) < 1e-9);
  assert.ok(Math.abs(C.boardFeet(304.8, 304.8, 25.4, 3) - 3) < 1e-9);
  assert.ok(Math.abs(C.cubicMetres(1000, 100, 20) - 0.002) < 1e-12);
  assert.ok(Math.abs(C.weightKg(D.species('walnut'), 1000, 100, 20) - 0.002 * D.species('walnut').density) < 1e-9);
  assert.equal(C.finishLitres(12, 1), 1);
  assert.ok(Math.abs(C.partArea([1000, 1000, 1]) - 2.004) < 1e-9);
  const st = C.projectStock(D.project('board'), D.species('maple'));
  assert.ok(st.boardFeet > 1 && st.boardFeet < 5 && st.kg > 1 && st.kg < 5);
});

test('cutting: strokes and accuracy', () => {
  const pt = D.project('sidetable').parts[0];
  assert.ok(C.strokesFor(D.species('ebony'), pt) > C.strokesFor(D.species('pine'), pt), 'hard wood takes more strokes');
  for (const p of D.PROJECTS) for (const part of p.parts) { const n = C.strokesFor(D.species('maple'), part); assert.ok(n >= 4 && n <= 40); }
  assert.equal(C.cutAccuracy(0.4), 1);
  assert.equal(C.cutAccuracy(-0.5), 1);
  assert.ok(C.cutAccuracy(1.5) > 0.5 && C.cutAccuracy(1.5) < 1);
  assert.equal(C.cutAccuracy(3), 0);
  assert.match(C.cutVerdict(0.2), /Perfect/);
  assert.match(C.cutVerdict(5), /long/);
  assert.match(C.cutVerdict(-5), /short/);
});

test('sanding: full progression scores best, skipping and stopping early cost points', () => {
  const full = { 80: 1, 120: 1, 180: 1, 220: 1 };
  assert.equal(C.sandScore(full, [80, 120, 180, 220]).score, 1);
  const skip = C.sandScore({ 80: 1, 120: 0, 180: 0, 220: 1 }, [80, 220]);
  assert.ok(skip.score < 0.8 && skip.skipped === 2 && skip.notes.length);
  const early = C.sandScore({ 80: 1, 120: 0, 180: 0, 220: 0 }, [80]);
  assert.ok(early.score <= 0.65 && early.finest === 80);
  assert.equal(C.sandScore({}, []).score, 0);
  // roughness falls with work and skipping grits leaves it rougher
  assert.equal(C.roughnessFor({}), 1);
  assert.ok(Math.abs(C.roughnessFor(full) - 0.05) < 1e-9);
  assert.ok(C.roughnessFor({ 220: 1 }) > 0.4, 'jumping straight to 220 leaves scratches');
  let prev = 1;
  for (let i = 1; i <= 10; i++) { const r = C.roughnessFor({ 80: i / 10 }); assert.ok(r <= prev); prev = r; }
});

test('finishing: food safety, outdoor use, coats and stain', () => {
  const board = D.project('board'), table = D.project('sidetable');
  assert.equal(C.finishScore(board, D.finish('mineral'), 3, 'none').score, 1);
  assert.ok(C.finishScore(board, D.finish('poly-oil'), 3, 'none').score <= 0.5, 'varnish on a cutting board');
  assert.ok(C.finishScore(board, D.finish('mineral'), 3, 'walnut').score < 1, 'stain on a food surface');
  assert.ok(C.finishScore(table, D.finish('danish'), 1, 'none').score < 1, 'too few coats');
  assert.equal(C.finishScore(table, null, 0).score, 0);
  // tint: white without finish, darker with stain/finish
  assert.equal(C.finishTint(null, null, 1), '#ffffff');
  const lum = (h) => { const c = C.hexToRgb(h); return c[0] + c[1] + c[2]; };
  const oiled = C.finishTint(D.finish('tung'), null, 1), ebony = C.finishTint(D.finish('tung'), D.stain('ebony'), 1);
  assert.match(oiled, HEX); assert.match(ebony, HEX);
  assert.ok(lum(ebony) < lum(oiled) && lum(oiled) < 765);
  assert.ok(lum(C.finishTint(D.finish('tung'), null, 0.5)) > lum(oiled), 'partial coverage is lighter');
  for (const f of D.FINISHES) for (const s of D.STAINS) assert.match(C.finishTint(f, s, 1), HEX);
});

test('scores: totals, stars and titles', () => {
  assert.equal(C.totalScore({ cut: 1, joint: 1, sand: 1, finish: 1 }), 100);
  assert.equal(C.totalScore({ cut: 0, joint: 0, sand: 0, finish: 0 }), 0);
  assert.equal(C.totalScore({ cut: 1, joint: 0, sand: 0, finish: 0 }), 35);
  assert.equal(C.starsFor(95), 3); assert.equal(C.starsFor(75), 2); assert.equal(C.starsFor(10), 1); assert.equal(C.starsFor(0), 0);
  assert.equal(C.title(99), 'Master craftsman');
  assert.equal(C.jointScore(D.project('board'), 'edge'), 1);
  assert.ok(C.jointScore(D.project('board'), 'butt') < C.jointScore(D.project('board'), 'dowel'));
  assert.equal(C.jointScore(D.project('board'), 'dovetail'), 0.3);
});

test('wood grain: deterministic, seamless, in range and distinct per species', () => {
  const means = {};
  for (const s of D.SPECIES) {
    const a = G.sampler(s), b = G.sampler(s);
    let sum = 0, sum2 = 0, n = 0;
    for (let y = 0; y < 24; y++) for (let x = 0; x < 48; x++) {
      const u = x / 48, v = y / 24, t = a(u, v);
      assert.ok(t.t >= 0 && t.t <= 1, s.id + ' tone range');
      assert.equal(t.t, b(u, v).t, s.id + ' deterministic');
      sum += t.t; sum2 += t.t * t.t; n++;
    }
    // seamless: the tile wraps in both directions
    for (let k = 0; k < 10; k++) {
      const v = k / 10 + 0.013, u = k / 10 + 0.021;
      assert.ok(Math.abs(a(0, v).t - a(1, v).t) < 1e-9, s.id + ' wraps along the grain');
      assert.ok(Math.abs(a(u, 0).t - a(u, 1).t) < 1e-9, s.id + ' wraps across the grain');
    }
    const mean = sum / n, sd = Math.sqrt(sum2 / n - mean * mean);
    assert.ok(sd > 0.04, s.id + ' has visible figure (sd ' + sd.toFixed(3) + ')');
    means[s.id] = mean;
  }
  // grain hash differs between species
  assert.notEqual(G.hashStr('walnut'), G.hashStr('maple'));
});

test('bench geometry helpers: stock dims and rotation basis', () => {
  const pt = { size: [40, 450, 40], grain: 'y' };
  assert.equal(JSON.stringify(B.stockDims(pt)), JSON.stringify({ len: 450, thk: 40, wid: 40 }));
  const top = { size: [400, 22, 300], grain: 'x' };
  assert.equal(JSON.stringify(B.stockDims(top)), JSON.stringify({ len: 400, thk: 22, wid: 300 }));
});

test('storage falls back to memory and round-trips data and photos', async () => {
  let n = 0;
  const s = load(['store.js'], {
    fetch: () => Promise.reject(new Error('offline')),
    URL: { createObjectURL: () => 'blob:' + (++n), revokeObjectURL() {} }
  });
  const Store = s.WoodStore;
  assert.equal(await Store.init(), 'mem');
  assert.equal(await Store.get('state'), null);
  await Store.set('state', { favs: ['bowl'], n: 2 });
  assert.equal(JSON.stringify(await Store.get('state')), JSON.stringify({ favs: ['bowl'], n: 2 }));
  const name = await Store.savePhoto({ type: 'image/jpeg', size: 10 }, 'jpg');
  assert.match(name, /^p\d+-\d+\.jpg$/);
  assert.match(await Store.url(name), /^blob:/);
  await Store.deletePhoto(name);
  assert.equal(await Store.url(name), '');
});

test('storage uses the native API when the app server answers', async () => {
  const calls = [];
  const s = load(['store.js'], {
    fetch: (url, opt) => {
      calls.push([url, (opt && opt.method) || 'GET']);
      if (url === '/api/ping') return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, native: true }) });
      if (url.indexOf('/api/photos?') === 0) return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, name: 'p1-2.jpg', url: '/my/p1-2.jpg' }) });
      if (url === '/api/kv/state' && (!opt || !opt.method)) return Promise.resolve({ ok: true, json: () => Promise.resolve({ a: 1 }) });
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
    }
  });
  const Store = s.WoodStore;
  assert.equal(await Store.init(), 'native');
  assert.equal(JSON.stringify(await Store.get('state')), '{"a":1}');
  assert.equal(await Store.set('state', { a: 2 }), true);
  assert.equal(await Store.savePhoto({ type: 'image/jpeg' }, 'jpg'), 'p1-2.jpg');
  assert.equal(await Store.url('p1-2.jpg'), '/my/p1-2.jpg');
  await Store.deletePhoto('p1-2.jpg');
  assert.ok(calls.some((c) => c[0] === '/api/kv/state' && c[1] === 'PUT'));
  assert.ok(calls.some((c) => c[0] === '/api/photos/p1-2.jpg' && c[1] === 'DELETE'));
});

test('web sources are wired together', () => {
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const order = ['data.js', 'craft.js', 'grain.js', 'store.js', 'vendor/three.min.js', 'bench3d.js', 'app.js', 'workshop.js'];
  let last = -1;
  for (const f of order) { const i = html.indexOf('src="' + f + '"'); assert.ok(i > last, f + ' order'); last = i; }
  assert.match(html, /<title>WoodCraft Studio<\/title>/);
  const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
  assert.match(app, /WoodUpdater/); assert.match(app, /'WoodCraft\.apk'/); assert.match(app, /window\.WoodUpdate = Upd/);
  // every data-act used in the UI has a handler
  const ws = fs.readFileSync(path.join(WEB, 'workshop.js'), 'utf8');
  const used = new Set([...(app + ws).matchAll(/data-act="([\w-]+)"/g)].map((m) => m[1]));
  const defined = new Set([...(app + ws).matchAll(/ACTS(?:\.(\w+)|\['([\w-]+)'\])\s*=/g)].map((m) => m[1] || m[2]));
  for (const a of used) assert.ok(defined.has(a), 'no handler for data-act="' + a + '"');
});
