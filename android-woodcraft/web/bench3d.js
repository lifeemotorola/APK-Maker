/* WoodCraft Studio - 3D workshop (three.js, global THREE).
 *
 *   WoodBench.supported()                       -> WebGL available?
 *   WoodBench.mount(host, opts)                 -> workshop view
 *     opts: { D, C, G, project, species, onRub(px, kind), onPick(partId) }
 *     view: stageCut(part, stockExtraMm), setMark(mm), setSaw(progress, phase),
 *           finishCut(cb), stageAssembly(fittedIds), fitPart(id, cb), setClamps(on),
 *           setNext(id), setRough(r), setFinish(tint, finish, coverage, coats),
 *           setMode('orbit'|'sand'|'brush'), turntable(on), snapshot(), destroy()
 *   WoodBench.joint(host, jointId, species, G)  -> animated joint viewer { destroy }
 *
 * World units are metres; project data is in millimetres. The bench top is y = 0.
 */
(function (root) {
  'use strict';
  var T = root.THREE;
  var MM = 0.001;

  function supported() {
    try {
      var c = document.createElement('canvas');
      return !!(root.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch (e) { return false; }
  }

  /* ----------------------- wood geometry + materials ---------------------- */
  // Re-map any geometry so wood grain runs along `grain` ('x'|'y'|'z'):
  // long-grain faces use group 0 (face texture), end-grain faces group 1.
  function woodify(geo, grain, seed) {
    var g = geo.index ? geo.toNonIndexed() : geo;
    var pos = g.attributes.position, n = pos.count, ax = grain === 'y' ? 1 : grain === 'z' ? 2 : 0;
    var off = seed != null ? seed : Math.random();
    var faceTris = [], endTris = [];
    var a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), nrm = new T.Vector3();
    for (var i = 0; i < n; i += 3) {
      a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
      nrm.subVectors(c, b).cross(b.clone().sub(a)).normalize();
      var na = [Math.abs(nrm.x), Math.abs(nrm.y), Math.abs(nrm.z)];
      (na[ax] > 0.7 ? endTris : faceTris).push([i, na]);
    }
    var P = [], U = [];
    function emit(list, end) {
      list.forEach(function (t) {
        var na = t[1], o = [0, 1, 2].filter(function (k) { return k !== ax; });
        // in-plane axis across the grain = the one the normal is NOT along
        var across = na[o[0]] > na[o[1]] ? o[1] : o[0];
        for (var k = 0; k < 3; k++) {
          var v = [pos.getX(t[0] + k), pos.getY(t[0] + k), pos.getZ(t[0] + k)];
          P.push(v[0], v[1], v[2]);
          if (end) {
            var e2 = [0, 1, 2].filter(function (q) { return na[q] < 0.7; });
            U.push(v[e2[0]] / 0.22 + 0.3, v[e2[1]] / 0.22 + 0.1);
          } else U.push(v[ax] / 0.8 + off, v[across] / 0.26 + off * 0.37);
        }
      });
    }
    emit(faceTris, false); emit(endTris, true);
    var out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    out.setAttribute('uv', new T.Float32BufferAttribute(U, 2));
    out.computeVertexNormals();
    out.addGroup(0, faceTris.length * 3, 0);
    out.addGroup(faceTris.length * 3, endTris.length * 3, 1);
    if (g !== geo) g.dispose();
    geo.dispose();
    return out;
  }

  function woodMaterials(G, sp, opt) {
    opt = opt || {};
    var f = G.face(sp, opt.size || 1024);
    var tex = new T.CanvasTexture(f.canvas); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
    var bump = new T.CanvasTexture(f.bump); bump.wrapS = bump.wrapT = T.RepeatWrapping;
    var etex = new T.CanvasTexture(G.end(sp, 256)); etex.wrapS = etex.wrapT = T.RepeatWrapping; etex.colorSpace = T.SRGBColorSpace;
    var face = new T.MeshPhysicalMaterial({ map: tex, bumpMap: bump, bumpScale: 0.8, roughness: 0.82, metalness: 0, clearcoat: 0, clearcoatRoughness: 0.3, envMapIntensity: 0.9 });
    var end = new T.MeshPhysicalMaterial({ map: etex, bumpMap: bump, bumpScale: 1.2, roughness: 0.9, metalness: 0, clearcoat: 0, clearcoatRoughness: 0.4, envMapIntensity: 0.7 });
    return [face, end];
  }

  // Rotation that maps stock frame (x = length, y = thickness, z = width) onto the part's world size.
  function partQuat(part) {
    var s = part.size, g = part.grain === 'y' ? 1 : part.grain === 'z' ? 2 : 0;
    var o = [0, 1, 2].filter(function (k) { return k !== g; });
    var thk = s[o[0]] <= s[o[1]] ? o[0] : o[1], wid = thk === o[0] ? o[1] : o[0];
    function e(i, sg) { var v = new T.Vector3(); v.setComponent(i, sg || 1); return v; }
    var X = e(g), Y = e(thk), Z = e(wid);
    if (new T.Vector3().crossVectors(X, Y).dot(Z) < 0) Z.negate();
    var m = new T.Matrix4().makeBasis(X, Y, Z);
    return new T.Quaternion().setFromRotationMatrix(m);
  }
  function stockDims(part) {
    var s = part.size, g = part.grain === 'y' ? 1 : part.grain === 'z' ? 2 : 0;
    var o = [0, 1, 2].filter(function (k) { return k !== g; });
    return { len: s[g], thk: Math.min(s[o[0]], s[o[1]]), wid: Math.max(s[o[0]], s[o[1]]) };
  }

  /* ------------------------------- textures ------------------------------- */
  function canvasTex(w, h, draw, srgb) {
    var c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    var t = new T.CanvasTexture(c); if (srgb !== false) t.colorSpace = T.SRGBColorSpace; return t;
  }
  function pegboardTex() {
    return canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = '#9c7a55'; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 2200; i++) { g.fillStyle = 'rgba(60,40,20,' + (Math.random() * 0.08) + ')'; g.fillRect(Math.random() * w, Math.random() * h, 2, 1); }
      g.fillStyle = '#3a2a1c';
      for (var y = 16; y < h; y += 32) for (var x = 16; x < w; x += 32) { g.beginPath(); g.arc(x, y, 3.2, 0, 6.283); g.fill(); }
    });
  }
  function concreteTex() {
    return canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = '#6f6a64'; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 6000; i++) { var l = 80 + Math.random() * 60; g.fillStyle = 'rgba(' + l + ',' + (l - 4) + ',' + (l - 8) + ',0.25)'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    });
  }
  function tapeTex(lenMm) {
    var W = 2048, H = 64;
    return canvasTex(W, H, function (g) {
      g.fillStyle = '#f2c230'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#1b1b1b'; g.font = 'bold 20px sans-serif'; g.textBaseline = 'bottom';
      for (var mm = 0; mm <= lenMm; mm++) {
        var x = mm / lenMm * W, big = mm % 10 === 0, mid = mm % 5 === 0;
        if (W / lenMm < 1.6 && !mid) continue;
        g.fillRect(x, 0, mm % 100 === 0 ? 3 : 1.4, big ? 26 : mid ? 18 : 10);
        if (mm % 50 === 0 && mm > 0) { g.fillStyle = mm % 100 === 0 ? '#b3121b' : '#1b1b1b'; g.fillText(String(mm / 10), x + 3, H - 6); g.fillStyle = '#1b1b1b'; }
      }
    });
  }

  /* --------------------------------- scene -------------------------------- */
  function baseScene(host, o) {
    var renderer = new T.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: !!o.preserve });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = !o.noShadow;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);
    var scene = new T.Scene();
    scene.background = new T.Color(o.bg || 0x2a211b);
    var pm = new T.PMREMGenerator(renderer);
    var envRT = pm.fromScene(new T.RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pm.dispose();
    var camera = new T.PerspectiveCamera(o.fov || 40, 1, 0.01, 30);
    var controls = new T.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.09;
    controls.minDistance = o.minD || 0.25; controls.maxDistance = o.maxD || 4;
    controls.maxPolarAngle = Math.PI * 0.49;
    var hemi = new T.HemisphereLight(0xfff1dc, 0x3a2a1e, 0.55); scene.add(hemi);
    var sun = new T.DirectionalLight(0xfff0d8, 1.8);
    sun.position.set(1.2, 2.2, 1.4);
    sun.castShadow = !o.noShadow;
    sun.shadow.mapSize.set(1024, 1024);
    var sc = sun.shadow.camera; sc.left = -1.1; sc.right = 1.1; sc.top = 1.1; sc.bottom = -1.1; sc.near = 0.5; sc.far = 6;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    scene.add(sun);
    var fill = new T.DirectionalLight(0xcfe0ff, 0.45); fill.position.set(-1.5, 1, -0.6); scene.add(fill);
    function resize() {
      var w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    resize();
    var ro = root.ResizeObserver ? new root.ResizeObserver(resize) : null;
    if (ro) ro.observe(host); else root.addEventListener('resize', resize);
    return {
      renderer: renderer, scene: scene, camera: camera, controls: controls, sun: sun, resize: resize,
      dispose: function () {
        if (ro) ro.disconnect(); else root.removeEventListener('resize', resize);
        controls.dispose();
        scene.traverse(function (ob) {
          if (ob.geometry) ob.geometry.dispose();
          var ms = ob.material ? (Array.isArray(ob.material) ? ob.material : [ob.material]) : [];
          ms.forEach(function (m) { ['map', 'bumpMap'].forEach(function (k) { if (m[k]) m[k].dispose(); }); m.dispose(); });
        });
        envRT.dispose();
        renderer.dispose();
        if (renderer.forceContextLoss) renderer.forceContextLoss();
        if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
  }

  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  /* ------------------------------- workshop ------------------------------- */
  function mount(host, o) {
    var D = o.D, G = o.G, C = o.C, project = o.project, sp = o.species;
    var B = baseScene(host, { bg: 0x2b2119, preserve: false });
    var renderer = B.renderer, scene = B.scene, camera = B.camera, controls = B.controls;
    var alive = true, tweens = [], raf = 0, last = 0;

    // workshop: floor, back wall pegboard, bench
    var floor = new T.Mesh(new T.PlaneGeometry(8, 8), new T.MeshStandardMaterial({ map: (function () { var t = concreteTex(); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(8, 8); return t; })(), roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.88; floor.receiveShadow = true; scene.add(floor);
    var wall = new T.Mesh(new T.PlaneGeometry(4, 2.4), new T.MeshStandardMaterial({ map: (function () { var t = pegboardTex(); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(10, 6); return t; })(), roughness: 0.9 }));
    wall.position.set(0, 0.3, -0.75); wall.receiveShadow = true; scene.add(wall);
    var benchSp = D.species('whiteoak');
    var benchMats = woodMaterials(G, benchSp, { size: 512 });
    benchMats.forEach(function (m) { m.roughness = 0.6; m.clearcoat = 0.25; m.color.set(0x9c8064); });
    var benchTop = new T.Mesh(woodify(new T.BoxGeometry(1.7, 0.07, 0.8), 'x', 0.2), benchMats);
    benchTop.position.y = -0.035; benchTop.receiveShadow = true; benchTop.castShadow = true; scene.add(benchTop);
    var legMat = new T.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.8 });
    [[-0.75, -0.32], [0.75, -0.32], [-0.75, 0.32], [0.75, 0.32]].forEach(function (p) {
      var l = new T.Mesh(new T.BoxGeometry(0.08, 0.81, 0.08), legMat); l.position.set(p[0], -0.475, p[1]); l.castShadow = true; scene.add(l);
    });
    var stretcher = new T.Mesh(new T.BoxGeometry(1.5, 0.08, 0.05), legMat); stretcher.position.set(0, -0.7, 0); scene.add(stretcher);
    // a vice block and a mallet for atmosphere
    var vice = new T.Mesh(new T.BoxGeometry(0.22, 0.09, 0.05), legMat); vice.position.set(-0.68, -0.03, 0.43); scene.add(vice);
    var mallet = new T.Group();
    var mh = new T.Mesh(new T.BoxGeometry(0.12, 0.07, 0.07), new T.MeshStandardMaterial({ color: 0x9a6b3f, roughness: 0.7 })); mallet.add(mh);
    var mhl = new T.Mesh(new T.CylinderGeometry(0.012, 0.014, 0.22, 10), new T.MeshStandardMaterial({ color: 0xc89a62, roughness: 0.6 })); mhl.rotation.x = Math.PI / 2; mhl.position.z = 0.13; mallet.add(mhl);
    mallet.position.set(0.66, 0.035, -0.25); mallet.rotation.y = 0.6; mallet.traverse(function (m) { m.castShadow = true; }); scene.add(mallet);

    // the project's wood
    var mats = woodMaterials(G, sp, { size: 1024 });
    var sawTex = new T.CanvasTexture(G.sawMarks()); sawTex.wrapS = sawTex.wrapT = T.RepeatWrapping; sawTex.colorSpace = T.SRGBColorSpace;
    var roughMat = new T.MeshStandardMaterial({ map: sawTex, transparent: true, opacity: 0.6, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

    function makePiece(dims, grain, seed) {
      var geo = woodify(new T.BoxGeometry(dims.len * MM, dims.thk * MM, dims.wid * MM), 'x', seed);
      var g = new T.Group();
      var m = new T.Mesh(geo, mats); m.castShadow = true; m.receiveShadow = true; g.add(m);
      var ov = new T.Mesh(geo, roughMat); ov.renderOrder = 2; g.add(ov);
      g.userData = { mesh: m, overlay: ov };
      return g;
    }

    var parts = {}; // id -> { group, part, dims, fitted }
    var assembly = new T.Group(); scene.add(assembly);
    var stock = null, offcut = null, tape = null, markLine = null, kerf = null, saw = null, curPart = null, stockExtra = 150;

    // sawdust particles
    var DUST = 160, dustPos = new Float32Array(DUST * 3), dustVel = new Float32Array(DUST * 3), dustLife = new Float32Array(DUST);
    var dustGeo = new T.BufferGeometry(); dustGeo.setAttribute('position', new T.BufferAttribute(dustPos, 3));
    var dustMat = new T.PointsMaterial({ color: new T.Color(sp.grain.light), size: 0.006, transparent: true, opacity: 0.9, depthWrite: false });
    var dust = new T.Points(dustGeo, dustMat); dust.frustumCulled = false; scene.add(dust);
    for (var di = 0; di < DUST; di++) dustPos[di * 3 + 1] = -10;
    var dustNext = 0;
    function puff(x, y, z, n, spread) {
      for (var k = 0; k < n; k++) {
        var i = dustNext++ % DUST;
        dustPos[i * 3] = x + (Math.random() - 0.5) * spread; dustPos[i * 3 + 1] = y; dustPos[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
        dustVel[i * 3] = (Math.random() - 0.5) * 0.25; dustVel[i * 3 + 1] = Math.random() * 0.35; dustVel[i * 3 + 2] = (Math.random() - 0.5) * 0.25;
        dustLife[i] = 1;
      }
    }

    // saw mesh: blade in the y-z plane
    function makeSaw() {
      var g = new T.Group();
      var blade = new T.Mesh(new T.BoxGeometry(0.0009, 0.085, 0.3), new T.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.95, roughness: 0.25 }));
      blade.position.set(0, 0.0425, 0); g.add(blade);
      var spine = new T.Mesh(new T.BoxGeometry(0.004, 0.012, 0.3), new T.MeshStandardMaterial({ color: 0x2b2b2b, metalness: 0.6, roughness: 0.4 }));
      spine.position.set(0, 0.088, 0); g.add(spine);
      var handle = new T.Mesh(new T.BoxGeometry(0.026, 0.1, 0.12), new T.MeshStandardMaterial({ color: 0x8a4b22, roughness: 0.55 }));
      handle.position.set(0, 0.07, 0.2); g.add(handle);
      g.traverse(function (m) { m.castShadow = true; });
      return g;
    }

    /* ------------------------------- camera ------------------------------- */
    var camTween = null;
    function frame(target, dist, dir, instant) {
      dir = (dir || new T.Vector3(0.35, 0.75, 1)).clone().normalize();
      var to = target.clone(), cp = to.clone().add(dir.multiplyScalar(dist));
      if (instant) { controls.target.copy(to); camera.position.copy(cp); controls.update(); return; }
      camTween = { t: 0, fT: controls.target.clone(), tT: to, fC: camera.position.clone(), tC: cp };
    }
    function fitDist(sizeM) {
      var vf = camera.fov * Math.PI / 360, hf = Math.atan(Math.tan(vf) * camera.aspect);
      return Math.max(0.35, (sizeM / 2) / Math.tan(Math.min(vf, hf)) * 1.25);
    }
    function projectBox() {
      var b = new T.Box3();
      project.parts.forEach(function (p) {
        var c = new T.Vector3(p.pos[0], p.pos[1], p.pos[2]).multiplyScalar(MM), h = new T.Vector3(p.size[0], p.size[1], p.size[2]).multiplyScalar(MM / 2);
        b.expandByPoint(c.clone().sub(h)); b.expandByPoint(c.clone().add(h));
      });
      return b;
    }

    /* ------------------------------ stage: cut ---------------------------- */
    var cutX0 = 0, markMm = 0;
    function clearStock() {
      [stock, offcut, tape, markLine, kerf, saw].forEach(function (m) { if (m) { scene.remove(m); } });
      stock = offcut = tape = markLine = kerf = saw = null;
    }
    function stageCut(part, extraMm) {
      clearStock();
      curPart = part; stockExtra = extraMm || 150;
      var d = stockDims(part), total = d.len + stockExtra;
      cutX0 = -total * MM / 2 - 0.08;
      stock = makePiece({ len: total, thk: d.thk, wid: d.wid }, 'x', Math.random());
      stock.position.set(cutX0 + total * MM / 2, d.thk * MM / 2, 0.08);
      scene.add(stock);
      // tape measure along the front edge, hooked on the left end
      var tlen = Math.ceil(total / 50) * 50;
      tape = new T.Mesh(new T.PlaneGeometry(tlen * MM, 0.019), new T.MeshStandardMaterial({ map: tapeTex(tlen), roughness: 0.5, metalness: 0.1 }));
      tape.rotation.x = -Math.PI / 2; tape.position.set(cutX0 + tlen * MM / 2, d.thk * MM + 0.0012, 0.08 + d.wid * MM / 2 - 0.011);
      tape.receiveShadow = true; scene.add(tape);
      var hook = new T.Mesh(new T.BoxGeometry(0.002, d.thk * MM + 0.004, 0.02), new T.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.9, roughness: 0.3 }));
      hook.position.set(-tlen * MM / 2 - 0.001, -d.thk * MM / 2, 0); tape.add(hook); hook.rotation.x = Math.PI / 2;
      markLine = new T.Mesh(new T.BoxGeometry(0.0007, 0.0004, d.wid * MM * 0.9), new T.MeshBasicMaterial({ color: 0x1a1a1a }));
      scene.add(markLine);
      kerf = new T.Mesh(new T.BoxGeometry(0.0016, 1, d.wid * MM + 0.0005), new T.MeshBasicMaterial({ color: 0x140d08 }));
      kerf.visible = false; scene.add(kerf);
      saw = makeSaw(); scene.add(saw);
      setMark(d.len);
      setSaw(0, 0);
      frame(new T.Vector3(cutX0 + d.len * MM, 0.02, 0.08), Math.max(0.42, d.wid * MM * 2.6), new T.Vector3(0.05, 0.9, 0.75));
      wake();
    }
    function setMark(mm) {
      markMm = mm;
      if (!curPart) return;
      var d = stockDims(curPart), x = cutX0 + mm * MM;
      markLine.position.set(x, d.thk * MM + 0.0003, 0.08 - 0.004);
      kerf.position.x = x;
      saw.position.set(x, d.thk * MM, 0.08);
      camTarget(x);
      wake();
    }
    function camTarget(x) {
      if (camTween) camTween.tT.x = x; else { var dx = x - controls.target.x; controls.target.x += dx; camera.position.x += dx; }
    }
    function setSaw(progress, phase) {
      if (!curPart) return;
      var d = stockDims(curPart), t = d.thk * MM, depth = Math.min(1, progress) * t;
      saw.position.y = t - depth;
      saw.position.z = 0.08 + Math.sin(phase || 0) * 0.07;
      saw.visible = progress < 1;
      kerf.visible = progress > 0.001;
      kerf.scale.y = Math.max(0.0001, depth); kerf.position.y = t - depth / 2 + 0.0002;
      if (progress > 0 && progress < 1) puff(saw.position.x, t - depth, 0.08 + d.wid * MM / 2 * (Math.random() > 0.5 ? 1 : -1), 3, 0.01);
      wake();
    }
    // Split the stock: the part goes to the cut pile, the offcut slides away.
    function pileSlot(d) {
      var stackY = Object.keys(parts).reduce(function (s, k) { return s + (parts[k].fitted ? 0 : parts[k].dims.thk * MM); }, 0);
      return new T.Vector3(0.18, stackY + d.thk * MM / 2, -0.38);
    }
    // Put an already-cut part straight onto the pile (resumed builds, quick cut).
    function addToPile(part) {
      if (parts[part.id]) return;
      var d = stockDims(part), g = makePiece(d, 'x', Math.random()), to = pileSlot(d);
      g.position.copy(to); scene.add(g);
      parts[part.id] = { group: g, part: part, dims: d, fitted: false, pile: to.clone() };
      wake();
    }
    function finishCut(part, cb) {
      var d = stockDims(part);
      var lenL = markMm, lenR = d.len + stockExtra - markMm;
      scene.remove(stock); stock = null;
      var pg = makePiece({ len: lenL, thk: d.thk, wid: d.wid }, 'x', Math.random());
      pg.position.set(cutX0 + lenL * MM / 2, d.thk * MM / 2, 0.08); scene.add(pg);
      offcut = makePiece({ len: lenR, thk: d.thk, wid: d.wid }, 'x', Math.random());
      offcut.position.set(cutX0 + (lenL + lenR / 2) * MM, d.thk * MM / 2, 0.08); scene.add(offcut);
      [markLine, kerf, saw].forEach(function (m) { if (m) scene.remove(m); });
      markLine = kerf = saw = null;
      var oc = offcut;
      tween(0.6, function (e) { oc.position.x += 0.004; oc.position.z = 0.08 + e * 0.12; oc.rotation.y = e * 0.25; }, function () {
        tween(0.5, function (e) { oc.position.y = d.thk * MM / 2 - e * 0.9; oc.rotation.z = -e * 1.2; }, function () { scene.remove(oc); });
      });
      // carry the part to the pile at the back of the bench
      var to = pileSlot(d), from = pg.position.clone();
      tween(0.9, function (e) {
        pg.position.lerpVectors(from, to, e); pg.position.y += Math.sin(e * Math.PI) * 0.12;
      }, function () { cb && cb(); });
      if (tape) { scene.remove(tape); tape = null; }
      parts[part.id] = { group: pg, part: part, dims: d, fitted: false, pile: to.clone() };
      curPart = null;
      wake();
    }

    /* --------------------------- stage: assembly -------------------------- */
    var nextId = null, clamps = null;
    function finalPos(p) { return new T.Vector3(p.pos[0], p.pos[1], p.pos[2]).multiplyScalar(MM); }
    function stageAssembly() {
      clearStock();
      // make sure every part exists (e.g. resumed build) at its pile slot or fitted
      project.parts.forEach(function (p) { addToPile(p); });
      var bb = projectBox(), c = bb.getCenter(new T.Vector3()), sz = bb.getSize(new T.Vector3());
      frame(new T.Vector3(c.x, c.y * 0.92, c.z * 0.5 - 0.05), fitDist(Math.max(Math.max(sz.x, sz.z, sz.y) + 0.3, sz.length() + 0.12)), new T.Vector3(0.55, 0.6, 1));
      wake();
    }
    function fitPart(id, cb) {
      var P = parts[id]; if (!P) { cb && cb(); return; }
      var g = P.group, from = g.position.clone(), q0 = g.quaternion.clone(), q1 = partQuat(P.part);
      var to = finalPos(P.part), ex = new T.Vector3().fromArray(P.part.explode).normalize().multiplyScalar(0.16), mid = to.clone().add(ex);
      tween(0.7, function (e) { g.position.lerpVectors(from, mid, e); g.position.y += Math.sin(e * Math.PI) * 0.1; g.quaternion.slerpQuaternions(q0, q1, e); }, function () {
        tween(0.45, function (e) { g.position.lerpVectors(mid, to, e); }, function () {
          P.fitted = true; puff(to.x, to.y, to.z, 10, 0.05); cb && cb();
        });
      });
      setNext(null);
    }
    function placeFitted(ids) {
      ids.forEach(function (id) { var P = parts[id]; if (!P) return; P.group.position.copy(finalPos(P.part)); P.group.quaternion.copy(partQuat(P.part)); P.fitted = true; });
      wake();
    }
    function setNext(id) {
      nextId = id;
      Object.keys(parts).forEach(function (k) { var m = parts[k].group.userData.mesh; m.material = mats; });
      wake();
    }
    var glowT = 0;
    function makeClamp(len) {
      var g = new T.Group(), steel = new T.MeshStandardMaterial({ color: 0x3d4247, metalness: 0.85, roughness: 0.35 });
      var red = new T.MeshStandardMaterial({ color: 0xc0262d, roughness: 0.5, metalness: 0.2 });
      var bar = new T.Mesh(new T.BoxGeometry(len + 0.12, 0.012, 0.025), steel); g.add(bar);
      [-1, 1].forEach(function (s) {
        var jaw = new T.Mesh(new T.BoxGeometry(0.03, 0.07, 0.035), red); jaw.position.set(s * (len / 2 + 0.018), -0.035, 0); g.add(jaw);
      });
      var handle = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 0.09, 12), new T.MeshStandardMaterial({ color: 0x1d1d1d, roughness: 0.6 }));
      handle.rotation.z = Math.PI / 2; handle.position.set(len / 2 + 0.08, -0.035, 0); g.add(handle);
      g.traverse(function (m) { m.castShadow = true; });
      return g;
    }
    function setClamps(on) {
      if (clamps) { scene.remove(clamps); clamps = null; }
      if (on) {
        var bb = projectBox(), sz = bb.getSize(new T.Vector3()), c = bb.getCenter(new T.Vector3());
        clamps = new T.Group();
        var n = sz.z > 0.3 ? 3 : 2;
        for (var i = 0; i < n; i++) {
          var cl = makeClamp(sz.x + 0.004);
          cl.position.set(c.x, bb.max.y + 0.012, bb.min.z + (i + 0.5) * sz.z / n);
          clamps.add(cl);
        }
        clamps.position.y = 0.2;
        scene.add(clamps);
        var cg = clamps;
        tween(0.5, function (e) { cg.position.y = 0.2 * (1 - e); });
      }
      wake();
    }

    /* ---------------------------- sand / finish --------------------------- */
    function setRough(r) {
      roughMat.opacity = Math.max(0, Math.min(1, r)) * 0.6;
      roughMat.visible = r > 0.01;
      mats[0].roughness = 0.62 + r * 0.25; mats[1].roughness = 0.7 + r * 0.25;
      mats[0].bumpScale = 0.4 + r * 1.2;
      wake();
    }
    function setFinish(tint, fin, cov, coats) {
      var k = Math.max(0, Math.min(1, cov));
      mats.forEach(function (m, i) {
        m.color.set(tint || '#ffffff');
        if (fin) {
          var film = fin.build * Math.min(1, (coats || 1) / Math.max(1, fin.coats)) * k;
          m.clearcoat = Math.min(1, film * 1.1 + fin.sheen * 0.25 * k);
          m.clearcoatRoughness = 0.06 + (1 - fin.sheen) * 0.55;
          m.roughness = (i ? 0.7 : 0.62) - fin.sheen * 0.35 * k;
          m.bumpScale = (0.4 - film * 0.35) * (i ? 1.5 : 1);
          m.sheen = 0; // fabric sheen off
        } else { m.clearcoat = 0; }
        m.needsUpdate = true;
      });
      wake();
    }

    var mode = 'orbit', brush = null;
    function setMode(m) {
      mode = m;
      if (brush) { scene.remove(brush); brush = null; }
      if (m === 'sand') {
        brush = new T.Group();
        var blk = new T.Mesh(new T.BoxGeometry(0.11, 0.035, 0.065), new T.MeshStandardMaterial({ color: 0x2f62a8, roughness: 0.7 }));
        var pap = new T.Mesh(new T.BoxGeometry(0.112, 0.004, 0.067), new T.MeshStandardMaterial({ color: 0xc9a46c, roughness: 1 }));
        pap.position.y = -0.019; brush.add(blk); brush.add(pap);
      } else if (m === 'brush') {
        brush = new T.Group();
        var hd = new T.Mesh(new T.BoxGeometry(0.06, 0.03, 0.012), new T.MeshStandardMaterial({ color: 0xb0a090, roughness: 0.9 }));
        var fer = new T.Mesh(new T.BoxGeometry(0.062, 0.025, 0.014), new T.MeshStandardMaterial({ color: 0xc0c4c8, metalness: 0.9, roughness: 0.3 }));
        fer.position.y = 0.027;
        var hdl = new T.Mesh(new T.CylinderGeometry(0.008, 0.011, 0.14, 10), new T.MeshStandardMaterial({ color: 0x9b2d1f, roughness: 0.5 }));
        hdl.position.y = 0.105;
        brush.add(hd); brush.add(fer); brush.add(hdl); brush.rotation.z = 0.5;
      }
      if (brush) { brush.visible = false; brush.traverse(function (x) { x.castShadow = true; }); scene.add(brush); }
      wake();
    }

    /* ------------------------------- input -------------------------------- */
    var ray = new T.Raycaster(), ndc = new T.Vector2(), rubbing = false, lastPt = null, down = null;
    function pick(e) {
      var rc = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      var meshes = []; Object.keys(parts).forEach(function (k) { if (parts[k].fitted || mode === 'orbit') meshes.push(parts[k].group.userData.mesh); });
      return ray.intersectObjects(meshes, false)[0] || null;
    }
    function onDown(e) {
      down = { x: e.clientX, y: e.clientY, t: Date.now() };
      if (mode === 'sand' || mode === 'brush') {
        var h = pick(e);
        if (h) { rubbing = true; controls.enabled = false; lastPt = { x: e.clientX, y: e.clientY }; moveBrush(h); try { renderer.domElement.setPointerCapture(e.pointerId); } catch (x) {} }
      }
      wake();
    }
    function moveBrush(h) {
      if (!brush || !h) return;
      brush.visible = true;
      var nrm = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new T.Vector3(0, 1, 0);
      brush.position.copy(h.point).add(nrm.clone().multiplyScalar(mode === 'sand' ? 0.021 : 0.006));
      brush.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), nrm);
    }
    function onMove(e) {
      if (!rubbing) return;
      var h = pick(e);
      var dx = e.clientX - lastPt.x, dy = e.clientY - lastPt.y, dist = Math.sqrt(dx * dx + dy * dy);
      lastPt = { x: e.clientX, y: e.clientY };
      if (h) {
        moveBrush(h);
        if (dist > 0.5) {
          o.onRub && o.onRub(dist, mode);
          if (mode === 'sand' && Math.random() < 0.6) puff(h.point.x, h.point.y + 0.01, h.point.z, 2, 0.04);
        }
      }
      wake();
    }
    function onUp(e) {
      if (rubbing) { rubbing = false; controls.enabled = true; if (brush) brush.visible = false; }
      if (down && mode === 'orbit' && o.onPick) {
        var moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y);
        if (moved < 8 && Date.now() - down.t < 500) { var h = pick(e); if (h) { var id = null; Object.keys(parts).forEach(function (k) { if (parts[k].group.userData.mesh === h.object) id = k; }); if (id) o.onPick(id); } }
      }
      down = null; wake();
    }
    var cvs = renderer.domElement;
    cvs.addEventListener('pointerdown', onDown);
    cvs.addEventListener('pointermove', onMove);
    cvs.addEventListener('pointerup', onUp);
    cvs.addEventListener('pointercancel', onUp);
    controls.addEventListener('change', wake);

    /* -------------------------------- loop -------------------------------- */
    function tween(dur, fn, done) { tweens.push({ t: 0, d: dur, fn: fn, done: done }); wake(); }
    var idle = 0;
    function wake() { idle = 0; if (!raf && alive) { last = 0; raf = root.requestAnimationFrame(loop); } }
    function loop(now) {
      raf = 0;
      if (!alive) return;
      var dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016; last = now;
      var active = false;
      if (camTween) {
        camTween.t = Math.min(1, camTween.t + dt / 0.8); var e = ease(camTween.t);
        controls.target.lerpVectors(camTween.fT, camTween.tT, e); camera.position.lerpVectors(camTween.fC, camTween.tC, e);
        if (camTween.t >= 1) camTween = null; active = true;
      }
      for (var i = tweens.length - 1; i >= 0; i--) {
        var tw = tweens[i]; tw.t = Math.min(1, tw.t + dt / tw.d); tw.fn(ease(tw.t));
        if (tw.t >= 1) { tweens.splice(i, 1); if (tw.done) tw.done(); }
        active = true;
      }
      var anyDust = false;
      for (var k = 0; k < DUST; k++) {
        if (dustLife[k] <= 0) continue;
        anyDust = true;
        dustLife[k] -= dt * 0.8;
        dustVel[k * 3 + 1] -= dt * 1.4;
        dustPos[k * 3] += dustVel[k * 3] * dt; dustPos[k * 3 + 1] += dustVel[k * 3 + 1] * dt; dustPos[k * 3 + 2] += dustVel[k * 3 + 2] * dt;
        if (dustPos[k * 3 + 1] < 0.0015 && Math.abs(dustPos[k * 3]) < 0.85 && Math.abs(dustPos[k * 3 + 2]) < 0.4) { dustPos[k * 3 + 1] = 0.0015; dustVel[k * 3] = dustVel[k * 3 + 1] = dustVel[k * 3 + 2] = 0; }
        if (dustLife[k] <= 0) dustPos[k * 3 + 1] = -10;
      }
      if (anyDust) { dustGeo.attributes.position.needsUpdate = true; active = true; }
      if (nextId && parts[nextId]) {
        glowT += dt;
        var m = parts[nextId].group.userData.mesh;
        if (m.material === mats) m.material = mats.map(function (x) { var c = x.clone(); c.emissive = new T.Color(0xffa64d); return c; });
        m.material.forEach(function (x) { x.emissiveIntensity = 0.12 + Math.sin(glowT * 5) * 0.1; });
        active = true;
      }
      if (controls.autoRotate) active = true;
      if (controls.update()) active = true;
      renderer.render(scene, camera);
      if (active || rubbing || idle++ < 6) raf = root.requestAnimationFrame(loop);
    }

    frame(new T.Vector3(0, 0.05, 0), 1.1, new T.Vector3(0.4, 0.7, 1), true);
    wake();

    return {
      stageCut: stageCut, addToPile: addToPile, clearStock: clearStock, setMark: setMark, setSaw: setSaw, finishCut: finishCut,
      stageAssembly: stageAssembly, fitPart: fitPart, placeFitted: placeFitted, setNext: setNext, setClamps: setClamps,
      setRough: setRough, setFinish: setFinish, setMode: setMode,
      turntable: function (on) {
        controls.autoRotate = !!on; controls.autoRotateSpeed = 1.6;
        if (on) { var bb = projectBox(), c = bb.getCenter(new T.Vector3()), sz = bb.getSize(new T.Vector3()); frame(c, fitDist(Math.max(Math.max(sz.x, sz.y, sz.z) + 0.15, sz.length() + 0.05)), new T.Vector3(0.6, 0.55, 1)); }
        wake();
      },
      hasPart: function (id) { return !!parts[id]; },
      snapshot: function (w) {
        renderer.render(scene, camera);
        var src = renderer.domElement;
        try {
          var c = document.createElement('canvas'), k = Math.min(1, (w || 1200) / src.width);
          c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
          c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
          return c.toDataURL('image/jpeg', 0.9);
        } catch (e) { return ''; }
      },
      info: function () { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, parts: Object.keys(parts).length, cam: camera.position.toArray(), target: controls.target.toArray(), size: [renderer.domElement.width, renderer.domElement.height] }; },
      destroy: function () {
        alive = false; if (raf) root.cancelAnimationFrame(raf);
        cvs.removeEventListener('pointerdown', onDown); cvs.removeEventListener('pointermove', onMove);
        cvs.removeEventListener('pointerup', onUp); cvs.removeEventListener('pointercancel', onUp);
        B.dispose();
      }
    };
  }

  /* ----------------------------- joint viewer ----------------------------- */
  // Builders return pieces { a: [...], b: [...], dir: [x,y,z] } in millimetres.
  // Shape: { box: [x0,x1,y0,y1,z0,z1], grain } or { poly: [[p,q],...], plane: 'xy'|'xz', d0, d1, grain }
  // or { cyl: [x,y,z,r,len], axis, grain }
  function bx(x0, x1, y0, y1, z0, z1, g) { return { box: [x0, x1, y0, y1, z0, z1], grain: g }; }
  var JOINT_BUILD = {
    butt: function () { return { a: [bx(0, 200, 0, 20, 0, 80, 'x')], b: [bx(0, 20, 20, 170, 0, 80, 'y')], dir: [0, 1, 0] }; },
    miter: function () {
      return { a: [{ poly: [[0, 0], [200, 0], [200, 20], [20, 20]], plane: 'xy', d0: 0, d1: 80, grain: 'x' }],
        b: [{ poly: [[0, 0], [20, 20], [20, 200], [0, 200]], plane: 'xy', d0: 0, d1: 80, grain: 'y' }], dir: [-1, 1, 0] };
    },
    dowel: function () {
      return { a: [bx(0, 200, 0, 20, 0, 80, 'x')], b: [bx(0, 20, 20, 170, 0, 80, 'y'), { cyl: [10, 8, 22, 4, 28], axis: 'y', grain: 'y', dowel: true }, { cyl: [10, 8, 58, 4, 28], axis: 'y', grain: 'y', dowel: true }], dir: [0, 1, 0] };
    },
    pocket: function () {
      return { a: [bx(0, 200, 0, 20, 0, 80, 'x')], b: [bx(0, 20, 20, 170, 0, 80, 'y'), { cyl: [30, 40, 40, 2.2, 52], axis: 'y', tilt: -0.28, grain: 'y', steel: true }], dir: [0, 1, 0] };
    },
    biscuit: function () {
      return { a: [bx(0, 200, 0, 20, -80, 0, 'x')], b: [bx(0, 200, 0, 20, 0, 80, 'x'), { cyl: [100, 10, 0, 22, 4], axis: 'y', flat: true, grain: 'x', biscuit: true }], dir: [0, 0, 1] };
    },
    rabbet: function () { return { a: [bx(20, 200, 0, 20, 0, 80, 'x'), bx(0, 20, 0, 10, 0, 80, 'x')], b: [bx(0, 20, 10, 160, 0, 80, 'y')], dir: [0, 1, 0] }; },
    dado: function () { return { a: [bx(-100, -10, 0, 20, 0, 120, 'x'), bx(10, 100, 0, 20, 0, 120, 'x'), bx(-10, 10, 0, 13, 0, 120, 'x')], b: [bx(-10, 10, 13, 150, 0, 120, 'y')], dir: [0, 1, 0] }; },
    halflap: function () {
      return { a: [bx(-110, -20, 0, 20, -20, 20, 'x'), bx(20, 110, 0, 20, -20, 20, 'x'), bx(-20, 20, 0, 10, -20, 20, 'x')],
        b: [bx(-20, 20, 0, 20, -110, -20, 'z'), bx(-20, 20, 0, 20, 20, 110, 'z'), bx(-20, 20, 10, 20, -20, 20, 'z')], dir: [0, 1, 0] };
    },
    mortise: function () {
      return { a: [bx(-20, 20, 0, 110, -20, 20, 'y'), bx(-20, 20, 170, 220, -20, 20, 'y'), bx(-20, 20, 110, 170, -20, -7, 'y'), bx(-20, 20, 110, 170, 7, 20, 'y')],
        b: [bx(20, 200, 105, 175, -15, 15, 'x'), bx(-20, 20, 110, 170, -7, 7, 'x')], dir: [1, 0, 0] };
    },
    dovetail: function () {
      var a = [bx(20, 200, 0, 20, 0, 80, 'x')], b = [bx(0, 20, 20, 180, 0, 80, 'y')], cs = [24, 56], k;
      function poly(pts, g) { return { poly: pts.map(function (p) { return [p[0], -p[1]]; }), plane: 'xz', d0: 0, d1: 20, grain: g }; }
      for (k = 0; k < cs.length; k++) a.push(poly([[0, cs[k] - 12], [20, cs[k] - 7], [20, cs[k] + 7], [0, cs[k] + 12]], 'x'));
      b.push(poly([[0, 0], [20, 0], [20, cs[0] - 7], [0, cs[0] - 12]], 'y'));
      b.push(poly([[0, cs[0] + 12], [20, cs[0] + 7], [20, cs[1] - 7], [0, cs[1] - 12]], 'y'));
      b.push(poly([[0, cs[1] + 12], [20, cs[1] + 7], [20, 80], [0, 80]], 'y'));
      return { a: a, b: b, dir: [0, 1, 0] };
    },
    boxjoint: function () {
      var a = [bx(20, 200, 0, 20, 0, 80, 'x')], b = [bx(0, 20, 20, 180, 0, 80, 'y')];
      for (var i = 0; i < 8; i++) (i % 2 ? a : b).push(bx(0, 20, 0, 20, i * 10, i * 10 + 10, i % 2 ? 'x' : 'y'));
      return { a: a, b: b, dir: [0, 1, 0] };
    },
    tongue: function () { return { a: [bx(0, 200, 0, 20, -80, -15, 'x'), bx(0, 200, 0, 7, -15, 0, 'x'), bx(0, 200, 13, 20, -15, 0, 'x')], b: [bx(0, 200, 0, 20, 0, 80, 'x'), bx(0, 200, 7, 13, -15, 0, 'x')], dir: [0, 0, 1] }; },
    bridle: function () {
      return { a: [bx(40, 200, 0, 40, 0, 30, 'x'), bx(0, 40, 0, 40, 10, 20, 'x')], b: [bx(0, 40, 40, 200, 0, 30, 'y'), bx(0, 40, 0, 40, 0, 10, 'y'), bx(0, 40, 0, 40, 20, 30, 'y')], dir: [0, 1, 0] };
    },
    edge: function () { return { a: [bx(0, 220, 0, 22, -80, 0, 'x')], b: [bx(0, 220, 0, 22, 0, 80, 'x')], dir: [0, 0, 1] }; }
  };

  function shapeGeo(s) {
    var geo;
    if (s.box) {
      var b = s.box; geo = new T.BoxGeometry((b[1] - b[0]) * MM, (b[3] - b[2]) * MM, (b[5] - b[4]) * MM);
      geo.translate((b[0] + b[1]) / 2 * MM, (b[2] + b[3]) / 2 * MM, (b[4] + b[5]) / 2 * MM);
    } else if (s.poly) {
      var sh = new T.Shape();
      s.poly.forEach(function (p, i) { if (i) sh.lineTo(p[0] * MM, p[1] * MM); else sh.moveTo(p[0] * MM, p[1] * MM); });
      geo = new T.ExtrudeGeometry(sh, { depth: (s.d1 - s.d0) * MM, bevelEnabled: false });
      if (s.plane === 'xz') { geo.rotateX(-Math.PI / 2); geo.translate(0, s.d0 * MM, 0); }
      else geo.translate(0, 0, s.d0 * MM);
    } else if (s.cyl) {
      var c = s.cyl;
      geo = new T.CylinderGeometry(c[3] * MM, c[3] * MM, c[4] * MM, 18);
      if (s.flat) geo.scale(1, 1, 0.45);
      if (s.tilt) geo.rotateZ(s.tilt);
      geo.translate(c[0] * MM, c[1] * MM, c[2] * MM);
    }
    return geo;
  }

  function joint(host, jointId, sp, G) {
    var B = baseScene(host, { bg: 0x2b2119, fov: 35, minD: 0.15, maxD: 1.5, noShadow: false });
    var scene = B.scene, camera = B.camera, controls = B.controls, renderer = B.renderer;
    var build = (JOINT_BUILD[jointId] || JOINT_BUILD.butt)();
    var mats = woodMaterials(G, sp, { size: 512 });
    mats.forEach(function (m) { m.roughness = 0.55; m.clearcoat = 0.3; m.bumpScale = 0.4; });
    var ga = new T.Group(), gb = new T.Group();
    var alt = [mats[0].clone(), mats[1].clone()]; alt.forEach(function (m) { m.color.set(0xd8c6b0); });
    function add(list, group, ms) {
      list.forEach(function (s, i) {
        var geo = shapeGeo(s);
        var mesh;
        if (s.steel) mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.3 }));
        else if (s.biscuit) mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xd9b67a, roughness: 0.8 }));
        else if (s.dowel) mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xe0c08a, roughness: 0.7 }));
        else mesh = new T.Mesh(woodify(geo, s.grain, (i * 0.137) % 1), ms);
        mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
      });
    }
    add(build.a, ga, mats); add(build.b, gb, alt);
    var root3 = new T.Group(); root3.add(ga); root3.add(gb); scene.add(root3);
    var bb = new T.Box3().setFromObject(root3), c = bb.getCenter(new T.Vector3()), sz = bb.getSize(new T.Vector3());
    root3.position.sub(new T.Vector3(c.x, bb.min.y, c.z));
    var ground = new T.Mesh(new T.PlaneGeometry(3, 3), new T.ShadowMaterial({ opacity: 0.35 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    var floorMat = woodMaterials(G, sp.id === 'maple' ? { id: 'walnut', grain: { light: '#5a4030', dark: '#2c1d14', base: '#3e2a1d', rings: 7, contrast: 0.4, figure: 'straight', pores: 0.3, warp: 0.4 } } : { id: 'maple2', grain: { light: '#5a4030', dark: '#2c1d14', base: '#3e2a1d', rings: 7, contrast: 0.4, figure: 'straight', pores: 0.3, warp: 0.4 } }, { size: 512 });
    var board = new T.Mesh(woodify(new T.BoxGeometry(1.2, 0.02, 1.2), 'x', 0.4), floorMat);
    board.position.y = -0.0101; board.receiveShadow = true; scene.add(board);
    var dist = Math.max(sz.x, sz.y, sz.z) * 2.4 + 0.08;
    camera.position.set(dist * 0.62, dist * 0.55, dist * 0.75); controls.target.set(0, sz.y * 0.4, 0); controls.update();
    controls.autoRotate = true; controls.autoRotateSpeed = 1.2;
    var dir = new T.Vector3().fromArray(build.dir).normalize(), t = 0, alive = true, raf = 0, last = 0;
    var paused = false;
    function loop(now) {
      if (!alive) return;
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
      if (!paused) t += dt;
      // cycle: apart (1.2 s) -> assemble (1 s) -> hold (1.6 s) -> separate (1 s)
      var cyc = t % 4.8, e;
      if (cyc < 1.2) e = 1; else if (cyc < 2.2) e = 1 - ease(cyc - 1.2); else if (cyc < 3.8) e = 0; else e = ease(cyc - 3.8);
      gb.position.copy(dir).multiplyScalar(e * 0.07);
      controls.update();
      renderer.render(scene, camera);
      raf = root.requestAnimationFrame(loop);
    }
    raf = root.requestAnimationFrame(loop);
    return {
      pause: function (p) { paused = !!p; },
      destroy: function () { alive = false; root.cancelAnimationFrame(raf); B.dispose(); }
    };
  }

  root.WoodBench = { supported: supported, mount: mount, joint: joint, partQuat: partQuat, stockDims: stockDims, JOINT_BUILD: JOINT_BUILD };
})(typeof window !== 'undefined' ? window : this);
