/* ElecSim - 3D House renderer (three.js, bundled offline in vendor/three.min.js).
 *
 * Draws the house from house.js as a roofless "dollhouse": floors, walls with doors and windows,
 * furniture, every light fixture, switch, receptacle and appliance of every circuit, the service
 * panel, and (X-ray) the branch-circuit cable runs with current flowing through them.
 * Live state comes from the house model (MNA results): lamps glow with their real power, fans
 * spin, the TV, microwave, washer, fountain and garage door react, tripped circuits go dark.
 *
 *   ElecHouse3D.supported()            -> WebGL available?
 *   ElecHouse3D.mount(host, opts)      -> view { update, setNight, setWires, focusRoom, flash, destroy }
 *   opts: { H, house, WS, onRoom(roomId), onDevice(hit), onPanel(), night, wires, room }
 */
(function (root) {
  'use strict';

  function supported() {
    try {
      if (!root.THREE) return false;
      var c = document.createElement('canvas');
      return !!(root.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch (e) { return false; }
  }

  var FACE_ROT = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };
  var FACE_VEC = { s: [0, 1], n: [0, -1], e: [1, 0], w: [-1, 0] };

  function mount(host, o) {
    var T = root.THREE, H = o.H, house = o.house, WS = o.WS;
    var W = Math.max(1, host.clientWidth), HH = Math.max(1, host.clientHeight);

    var renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 1.75));
    renderer.setSize(W, HH);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = 'h3d-canvas';
    host.appendChild(renderer.domElement);

    var scene = new T.Scene();
    var camera = new T.PerspectiveCamera(46, W / HH, 0.1, 220);
    var controls = new T.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.maxPolarAngle = 1.38;
    controls.minDistance = 4;
    controls.maxDistance = 48;
    controls.target.set(0, 0, -1);
    camera.position.set(1.5, 19, 17);
    controls.update();

    /* ----------------------------- materials ----------------------------- */
    var matCache = {};
    function mat(color, extra) {
      var key = color + JSON.stringify(extra || {});
      if (matCache[key] && !(extra && extra.unique)) return matCache[key];
      var p = { color: color };
      if (extra) for (var k in extra) if (k !== 'unique') p[k] = extra[k];
      var m = new T.MeshLambertMaterial(p);
      if (!(extra && extra.unique)) matCache[key] = m;
      return m;
    }
    function glowMat(color) { return new T.MeshLambertMaterial({ color: color, emissive: color, emissiveIntensity: 0 }); }
    var geoBox = new T.BoxGeometry(1, 1, 1);
    function box(w, h, d, color, x, y, z, parent, m) {
      var me = new T.Mesh(geoBox, m || mat(color));
      me.scale.set(w, h, d); me.position.set(x, y, z);
      (parent || scene).add(me);
      return me;
    }
    function cyl(rt, rb, h, color, x, y, z, parent, m, seg) {
      var me = new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg || 20), m || mat(color));
      me.position.set(x, y, z);
      (parent || scene).add(me);
      return me;
    }
    function sphere(r, color, x, y, z, parent, m) {
      var me = new T.Mesh(new T.SphereGeometry(r, 18, 12), m || mat(color));
      me.position.set(x, y, z);
      (parent || scene).add(me);
      return me;
    }
    function group(x, y, z, face, parent) {
      var g = new T.Group(); g.position.set(x, y || 0, z);
      if (face && FACE_ROT[face] != null) g.rotation.y = FACE_ROT[face];
      (parent || scene).add(g);
      return g;
    }

    /* ------------------------- procedural textures ------------------------ */
    function canvasTex(size, draw, rx, ry) {
      var c = document.createElement('canvas'); c.width = c.height = size;
      draw(c.getContext('2d'), size);
      var t = new T.CanvasTexture(c);
      t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx || 1, ry || 1);
      t.anisotropy = 4;
      return t;
    }
    function noise(g, s, base, spread, n) {
      g.fillStyle = base; g.fillRect(0, 0, s, s);
      for (var i = 0; i < n; i++) {
        var v = Math.floor((Math.random() - 0.5) * spread);
        g.fillStyle = 'rgba(' + (v > 0 ? '255,255,255,' : '0,0,0,') + (Math.abs(v) / 255).toFixed(3) + ')';
        g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
      }
    }
    var TEX = {
      wood: function (rx, ry) {
        return canvasTex(256, function (g, s) {
          var cols = ['#b07a4a', '#a8723f', '#ba8452', '#a06a3a'];
          for (var i = 0; i < 8; i++) {
            g.fillStyle = cols[i % 4]; g.fillRect(0, i * 32, s, 32);
            g.fillStyle = 'rgba(60,30,10,.35)'; g.fillRect(0, i * 32, s, 1.5);
            g.fillRect(((i * 97) % s), i * 32, 1.5, 32);
            for (var k = 0; k < 6; k++) { g.fillStyle = 'rgba(80,40,10,.10)'; g.fillRect(0, i * 32 + 4 + k * 4.5, s, 1); }
          }
        }, rx, ry);
      },
      tile: function (rx, ry) {
        return canvasTex(128, function (g, s) {
          noise(g, s, '#e9e5dc', 26, 500);
          g.strokeStyle = '#b9b2a6'; g.lineWidth = 2;
          for (var i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, s); g.stroke(); g.beginPath(); g.moveTo(0, i * 32); g.lineTo(s, i * 32); g.stroke(); }
        }, rx, ry);
      },
      carpet: function (rx, ry) { return canvasTex(128, function (g, s) { noise(g, s, '#8d97b3', 40, 2600); }, rx, ry); },
      concrete: function (rx, ry) { return canvasTex(128, function (g, s) { noise(g, s, '#a9a9a4', 34, 1800); }, rx, ry); },
      deck: function (rx, ry) {
        return canvasTex(128, function (g, s) {
          for (var i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#8c6844' : '#94704a'; g.fillRect(i * 16, 0, 16, s); g.fillStyle = 'rgba(40,20,5,.45)'; g.fillRect(i * 16, 0, 1.5, s); }
        }, rx, ry);
      },
      grass: function (rx, ry) { return canvasTex(256, function (g, s) { noise(g, s, '#4f7d3a', 60, 9000); }, rx, ry); }
    };
    var FLOOR_SCALE = { wood: 1.6, tile: 1.2, carpet: 2, concrete: 3, deck: 1.6 };

    var haloTex = (function () {
      var c = document.createElement('canvas'); c.width = c.height = 128;
      var g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,240,210,1)'); gr.addColorStop(0.18, 'rgba(255,214,150,0.75)'); gr.addColorStop(0.5, 'rgba(255,190,110,0.22)'); gr.addColorStop(1, 'rgba(255,180,100,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
    })();
    function halo(x, y, z, size) {
      var sp = new T.Sprite(new T.SpriteMaterial({ map: haloTex, color: 0xffffff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
      sp.position.set(x, y, z); sp.scale.set(size, size, 1); sp.renderOrder = 5;
      scene.add(sp);
      return sp;
    }

    /* ------------------------------- lighting ----------------------------- */
    var hemi = new T.HemisphereLight(0xbcd4ff, 0x40382c, 1);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xffffff, 1);
    sun.position.set(-12, 22, 14);
    scene.add(sun);
    var night = !!o.night;
    function applySky() {
      if (night) {
        scene.background = new T.Color(0x0a1022);
        scene.fog = new T.Fog(0x0a1022, 34, 90);
        hemi.color.set(0x8098d8); hemi.groundColor.set(0x2a241c); hemi.intensity = 0.62;
        sun.color.set(0xa8bcff); sun.intensity = 0.42;
      } else {
        scene.background = new T.Color(0x9cc8ef);
        scene.fog = new T.Fog(0x9cc8ef, 50, 120);
        hemi.color.set(0xdfeaff); hemi.groundColor.set(0x5a5040); hemi.intensity = 1.25;
        sun.color.set(0xfff3dd); sun.intensity = 1.7;
      }
      dirty = 3;
    }

    /* -------------------------------- ground ------------------------------ */
    var gr = new T.Mesh(new T.PlaneGeometry(90, 90), new T.MeshLambertMaterial({ map: TEX.grass(18, 18) }));
    gr.rotation.x = -Math.PI / 2; gr.position.y = -0.04; scene.add(gr);
    box(3.7, 0.02, 8.5, 0x9c9a94, -6.75, -0.02, 9.25);                 // driveway
    box(1.0, 0.02, 6.2, 0xb5ada0, -1.5, -0.02, 10.1);                  // front walk
    box(90, 0.02, 4.2, 0x2f3236, 0, -0.025, 15.4);                     // street
    for (var di = -40; di < 40; di += 4) box(1.8, 0.022, 0.14, 0xe8d36a, di, -0.02, 15.4);
    box(18.6, 0.1, 11.6, 0x6d6255, 0, -0.03, -0.5);                    // slab edge
    [[-12, 3], [-12, -7], [12, 4], [12, -7.5], [6, 10], [-12.5, 10.5], [4, -11], [-8, -11.5]].forEach(function (p, i) {
      var g = group(p[0], 0, p[1]);
      cyl(0.13, 0.18, 1.4, 0x6b4a2e, 0, 0.7, 0, g);
      var c = new T.Mesh(new T.ConeGeometry(1.2 + (i % 3) * 0.2, 2.6, 10), mat(i % 2 ? 0x2f6b34 : 0x3a7a3c));
      c.position.y = 2.6; g.add(c);
    });

    /* --------------------------------- floors ----------------------------- */
    var floors = [];
    H.ROOMS.forEach(function (r) {
      var q = r.rect, w = q[2] - q[0], d = q[3] - q[1], sc = FLOOR_SCALE[r.floor] || 2;
      var m = new T.MeshLambertMaterial({ map: TEX[r.floor](w / sc, d / sc) });
      var f = new T.Mesh(new T.PlaneGeometry(w, d), m);
      f.rotation.x = -Math.PI / 2; f.position.set((q[0] + q[2]) / 2, r.outdoor ? 0.035 : 0.02, (q[1] + q[3]) / 2);
      f.userData = { pick: 'room', room: r.id };
      scene.add(f); floors.push(f);
    });
    // porch posts + steps, patio rail
    [[-3.35, 6.85], [0.35, 6.85]].forEach(function (p) { box(0.14, 2.6, 0.14, 0xf4efe6, p[0], 1.3, p[1]); });
    box(1.4, 0.12, 0.35, 0x8c6844, -1.5, 0.0, 7.2);
    [[-4.4, -9], [1.4, -9]].forEach(function (p) { box(0.08, 0.9, 0.08, 0x6b4a2e, p[0], 0.45, p[1]); });
    box(5.9, 0.06, 0.06, 0x6b4a2e, -1.5, 0.9, -8.97);

    /* --------------------------------- walls ------------------------------ */
    var WH = H.WALL_H;
    var wallInt = mat(0xf1ece3), wallExt = mat(0xe3d5bd), cap = mat(0x5b4b3d), glass = new T.MeshLambertMaterial({ color: 0x9fc6e6, transparent: true, opacity: 0.32, emissive: 0x1a2a3a, emissiveIntensity: 0.4 });
    var garageDoor = null, cutWalls = [], CUT_H = 1.1;
    H.WALLS.forEach(function (w) {
      var len = w.b - w.a, mid = (w.a + w.b) / 2, t = w.ext ? 0.18 : 0.12;
      var rec = null;
      if (w.ext) {
        var rr = H.roomById(w.rooms[0]).rect, cx = (rr[0] + rr[2]) / 2, cz = (rr[1] + rr[3]) / 2;
        rec = { nx: w.axis === 'z' ? (w.c > cx ? 1 : -1) : 0, nz: w.axis === 'x' ? (w.c > cz ? 1 : -1) : 0, parts: [], low: false };
        cutWalls.push(rec);
      }
      function piece(y0, y1, m) {
        var h = y1 - y0; if (h <= 0) return;
        var me = new T.Mesh(geoBox, m);
        if (w.axis === 'x') { me.scale.set(len, h, t); me.position.set(mid, y0 + h / 2, w.c); }
        else { me.scale.set(t, h, len); me.position.set(w.c, y0 + h / 2, mid); }
        scene.add(me);
        if (rec) rec.parts.push({ m: me, y0: y0, y1: y1 });
        if (y1 >= WH - 0.001 && m !== glass) {
          var cp = new T.Mesh(geoBox, cap);
          if (w.axis === 'x') { cp.scale.set(len, 0.025, t + 0.01); cp.position.set(mid, WH + 0.012, w.c); }
          else { cp.scale.set(t + 0.01, 0.025, len); cp.position.set(w.c, WH + 0.012, mid); }
          scene.add(cp);
          if (rec) rec.parts.push({ m: cp, cap: true });
        }
      }
      var m = w.ext ? wallExt : wallInt;
      if (w.kind === 'wall') piece(0, WH, m);
      else if (w.kind === 'window') { piece(0, 0.9, m); piece(2.1, WH, m); piece(0.9, 2.1, glass); }
      else if (w.kind === 'door') piece(2.1, WH, m);
      else if (w.kind === 'garage') {
        piece(2.3, WH, m);
        // tilt-up garage door: pivots at the header, swings up into the garage when the opener runs
        var pivot = new T.Group();
        pivot.position.set(mid, 2.3, w.c - 0.02);
        scene.add(pivot);
        var panel = box(len - 0.06, 2.28, 0.05, 0xd8d3c8, 0, -1.14, 0, pivot);
        for (var gi = 1; gi < 4; gi++) box(len - 0.1, 0.03, 0.06, 0xb9b3a6, 0, -gi * 0.57, 0.005, pivot);
        garageDoor = { pivot: pivot, panel: panel, open: 0, want: 0 };
      }
    });

    /* -------------------------------- furniture --------------------------- */
    function decor(d) {
      var g = group(d.x, 0, d.z, d.rot);
      switch (d.kind) {
        case 'sofa':
          box(2.0, 0.42, 0.85, 0x4b6584, 0, 0.21, 0, g); box(2.0, 0.5, 0.2, 0x3d5470, 0, 0.62, -0.33, g);
          box(0.18, 0.6, 0.85, 0x3d5470, -1.0, 0.3, 0, g); box(0.18, 0.6, 0.85, 0x3d5470, 1.0, 0.3, 0, g); break;
        case 'tvstand': box(1.5, 0.48, 0.42, 0x3a3029, 0, 0.24, 0, g); break;
        case 'rug': box(d.w, 0.012, d.d, d.color, 0, 0.03, 0, g); break;
        case 'coffeetable': box(1.0, 0.06, 0.55, 0x7a5232, 0, 0.42, 0, g); [[-0.45, -0.22], [0.45, -0.22], [-0.45, 0.22], [0.45, 0.22]].forEach(function (p) { box(0.05, 0.4, 0.05, 0x5a3a22, p[0], 0.2, p[1], g); }); break;
        case 'counter': box(d.w, 0.88, d.d, 0xf2efe8, 0, 0.44, 0, g); box(d.w + 0.02, 0.04, d.d + 0.02, 0x3c3f45, 0, 0.9, 0, g); break;
        case 'stove':
          box(0.74, 0.02, 0.56, 0x15171a, 0, 0.925, 0, g);
          [[-0.18, -0.12], [0.18, -0.12], [-0.18, 0.13], [0.18, 0.13]].forEach(function (p) { cyl(0.08, 0.08, 0.012, 0x444, p[0], 0.94, p[1], g); });
          box(0.7, 0.5, 0.02, 0x22252a, 0, 0.5, 0.305, g); break;
        case 'table':
          box(d.w, 0.05, d.d, 0x6e4a2c, 0, 0.75, 0, g);
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (p) { box(0.06, 0.74, 0.06, 0x553820, p[0] * (d.w / 2 - 0.08), 0.37, p[1] * (d.d / 2 - 0.08), g); });
          [-0.5, 0, 0.5].forEach(function (x) { [-1, 1].forEach(function (s) { box(0.4, 0.05, 0.4, 0x8a6a4a, x, 0.45, s * (d.d / 2 + 0.25), g); box(0.4, 0.45, 0.05, 0x7a5a3a, x, 0.7, s * (d.d / 2 + 0.43), g); }); });
          break;
        case 'bed': {
          var bw = d.along === 'z' ? d.w : d.w, bd = d.d;
          box(bw, 0.35, bd, 0x6e4a2c, 0, 0.18, 0, g); box(bw - 0.06, 0.2, bd - 0.06, 0xf4f1ea, 0, 0.45, 0, g);
          box(bw - 0.04, 0.06, bd * 0.62, d.color, 0, 0.57, bd * 0.17, g);
          box(bw * 0.38, 0.1, 0.32, 0xffffff, -bw * 0.22, 0.6, -bd / 2 + 0.26, g); box(bw * 0.38, 0.1, 0.32, 0xffffff, bw * 0.22, 0.6, -bd / 2 + 0.26, g);
          box(bw + 0.06, 0.9, 0.07, 0x5a3a22, 0, 0.45, -bd / 2 - 0.02, g); break;
        }
        case 'nightstand': box(0.45, 0.5, 0.4, 0x7a5232, 0, 0.25, 0, g); break;
        case 'wardrobe': box(1.3, 2.0, 0.6, 0xc9b49a, 0, 1.0, 0, g); box(0.02, 1.9, 0.01, 0x8a7a64, 0, 1.0, 0.305, g); break;
        case 'desk': box(1.2, 0.04, 0.6, 0xe2d6c2, 0, 0.73, 0, g); box(0.04, 0.72, 0.56, 0xb8aa94, -0.56, 0.36, 0, g); box(0.04, 0.72, 0.56, 0xb8aa94, 0.56, 0.36, 0, g);
          box(0.45, 0.05, 0.45, 0x3d5470, 0, 0.45, 0.55, g); box(0.45, 0.5, 0.05, 0x3d5470, 0, 0.72, 0.78, g); break;
        case 'tub': box(1.6, 0.55, 0.74, 0xf7f7f7, 0, 0.28, 0, g); box(1.42, 0.02, 0.56, 0xbcd7ea, 0, 0.5, 0, g); break;
        case 'toilet': box(0.38, 0.4, 0.5, 0xf7f7f7, 0, 0.2, 0, g); box(0.42, 0.35, 0.18, 0xf2f2f2, 0.12, 0.6, 0, g).rotation.y = Math.PI / 2; break;
        case 'vanity': box(0.55, 0.85, 1.0, 0x8a6a4a, 0, 0.425, 0, g); box(0.56, 0.04, 1.02, 0xefefef, 0, 0.87, 0, g); cyl(0.17, 0.12, 0.06, 0xffffff, 0.02, 0.88, -0.25, g); box(0.02, 0.8, 0.7, 0xbfd8ee, -0.27, 1.55, 0, g); break;
        case 'dryer': box(0.66, 0.88, 0.62, 0xf3f3f3, 0, 0.44, 0, g); cyl(0.2, 0.2, 0.02, 0x9aa3ad, 0, 0.45, 0.31, g).rotation.x = Math.PI / 2; break;
        case 'ironboard': box(1.2, 0.03, 0.36, 0xd7e3f0, 0, 0.84, 0, g); box(0.03, 0.84, 0.03, 0x888, -0.3, 0.42, 0, g); box(0.03, 0.84, 0.03, 0x888, 0.3, 0.42, 0, g); break;
        case 'shelf': box(0.45, 1.8, 1.6, 0x777b80, 0, 0.9, 0, g); [0.4, 0.9, 1.4].forEach(function (y) { box(0.4, 0.25, 0.4, 0xc0603a, 0.02, y + 0.12, -0.4, g); box(0.35, 0.2, 0.35, 0x3a7a9c, 0.02, y + 0.1, 0.35, g); }); break;
        case 'car':
          box(1.8, 0.55, 4.2, 0x2e6fb0, 0, 0.5, 0, g); box(1.6, 0.5, 2.1, 0x2a5f96, 0, 1.02, -0.2, g);
          box(1.5, 0.42, 0.02, 0x1a2430, 0, 1.03, 0.86, g); box(1.5, 0.4, 0.02, 0x1a2430, 0, 1.03, -1.26, g);
          [[-0.85, 1.35], [0.85, 1.35], [-0.85, -1.35], [0.85, -1.35]].forEach(function (p) { var wh = cyl(0.33, 0.33, 0.22, 0x15171a, p[0], 0.33, p[1], g); wh.rotation.z = Math.PI / 2; });
          break;
        case 'patioset': cyl(0.55, 0.55, 0.04, 0xeeeeee, 0, 0.72, 0, g); cyl(0.04, 0.04, 0.72, 0x999, 0, 0.36, 0, g);
          [0, 1, 2, 3].forEach(function (i) { var a = i * Math.PI / 2; box(0.42, 0.05, 0.42, 0x3a6a8a, Math.cos(a) * 0.85, 0.44, Math.sin(a) * 0.85, g); }); break;
        case 'chairs': [-0.5, 0.5].forEach(function (x) { box(0.5, 0.06, 0.5, 0xffffff, x, 0.42, 0, g); box(0.5, 0.5, 0.06, 0xffffff, x, 0.67, -0.24, g); }); break;
        case 'plant': cyl(0.2, 0.15, 0.35, 0x9c5a3c, 0, 0.18, 0, g); sphere(0.35, 0x3f7f3a, 0, 0.62, 0, g); break;
      }
      return g;
    }
    H.DECOR.forEach(decor);

    /* --------------------------- electrical devices ----------------------- */
    var pickables = [];
    var C = {};          // circuit id -> { lamps:{}, fans:{}, appl:{}, nubs:[], plates:[], wire }
    function hit(w, h, d, x, y, z, parent, data) {
      var hm = new T.Mesh(geoBox, new T.MeshBasicMaterial({ visible: false }));
      hm.scale.set(w, h, d); hm.position.set(x, y, z); hm.userData = data;
      parent.add(hm); pickables.push(hm);
      return hm;
    }
    function wallGroup(dv, off) {
      if (dv.face === 'd') { var gd = group(dv.x, dv.y, dv.z); gd.rotation.x = Math.PI / 2; return gd; }
      var v = FACE_VEC[dv.face] || [0, 0], k = off == null ? 0.1 : off;
      return group(dv.x + v[0] * k, dv.y, dv.z + v[1] * k, dv.face);
    }
    var plateMat = mat(0xf6f4ee), plateDead = mat(0xb9b5ad), nubMat = mat(0xffffff), slotMat = mat(0x2a2a2a);

    function buildSwitch(cid, dv, cc) {
      var g = wallGroup(dv, 0.1);
      var wide = dv.type === 'switch2';
      var plate = box(wide ? 0.13 : 0.08, 0.125, 0.012, 0, 0, 0, 0, g, plateMat);
      cc.plates.push(plate);
      function nub(x, key) {
        var n = box(0.018, 0.034, 0.02, 0, x, 0, 0.012, g, nubMat);
        cc.nubs.push({ mesh: n, key: key });
        hit(wide ? 0.13 : 0.2, 0.3, 0.2, x * 2.2, 0, 0.05, g, { pick: 'switch', cid: cid, key: key, dev: dv.id });
      }
      if (dv.type === 'switch2') { nub(-0.03, dv.id); nub(0.03, dv.id + ':b'); }
      else if (dv.type === 'dimmer') {
        var sl = box(0.012, 0.07, 0.01, 0x999999, 0.02, 0, 0.01, g);
        var kn = box(0.024, 0.016, 0.02, 0, 0.02, 0, 0.016, g, nubMat);
        cc.dimmers.push({ knob: kn, dev: dv.id, rail: sl });
        var n = box(0.02, 0.03, 0.02, 0, -0.018, 0, 0.012, g, nubMat);
        cc.nubs.push({ mesh: n, key: dv.id });
        hit(0.22, 0.3, 0.2, 0, 0, 0.05, g, { pick: 'switch', cid: cid, key: dv.id, dev: dv.id });
      } else nub(0, dv.id);
    }
    function buildRecep(cid, dv, cc) {
      var g = wallGroup(dv, 0.1);
      var post = dv.place && dv.place.post;
      if (post) { var pg = group(dv.x, 0, dv.z); box(0.1, dv.y + 0.1, 0.1, 0x6b4a2e, 0, (dv.y + 0.1) / 2, 0, pg); g.position.set(dv.x - 0.06, dv.y, dv.z); }
      var plate = box(0.075, 0.12, 0.012, 0, 0, 0, 0, g, plateMat);
      cc.plates.push(plate);
      if (dv.type === 'gfci') {
        box(0.05, 0.016, 0.006, 0x222222, 0, 0.034, 0.008, g); box(0.05, 0.016, 0.006, 0x222222, 0, -0.034, 0.008, g);
        var t = box(0.016, 0.012, 0.008, 0, -0.012, 0, 0.009, g, mat(0x111111)); var r = box(0.016, 0.012, 0.008, 0, 0.012, 0, 0.009, g, mat(0xc23b3b));
        var led = box(0.006, 0.006, 0.004, 0, 0.026, 0.0, 0.01, g, glowMat(0x37d067));
        cc.gfciLeds.push({ mesh: led, dev: dv.id });
      } else {
        [0.027, -0.027].forEach(function (y) { box(0.006, 0.014, 0.004, 0, -0.008, y + 0.004, 0.008, g, slotMat); box(0.006, 0.018, 0.004, 0, 0.008, y + 0.004, 0.008, g, slotMat); });
      }
      hit(0.22, 0.25, 0.2, 0, 0, 0.05, g, { pick: dv.plug ? 'appl' : (dv.type === 'gfci' ? 'gfci' : 'recep'), cid: cid, dev: dv.id });
    }
    function lampFixture(cid, dv, cc) {
      var p = dv.place || {};
      var lightY = dv.y - 0.12, g, bulbM = glowMat(0xfff1d2), bulbs = [];
      if (p.mount === 'post') {
        g = group(dv.x, dv.y, dv.z);
        box(0.2, 0.04, 0.2, 0x222222, 0, 0.16, 0, g); box(0.16, 0.03, 0.16, 0x222222, 0, -0.14, 0, g);
        bulbs.push(box(0.14, 0.26, 0.14, 0, 0, 0.01, 0, g, bulbM));
        lightY = dv.y - 0.1;
      } else if (p.mount === 'wall') {
        g = wallGroup(dv, 0.12);
        box(0.12, 0.18, 0.04, 0x222222, 0, 0.0, -0.05, g);
        bulbs.push(box(0.11, 0.18, 0.11, 0, 0, -0.05, 0.03, g, bulbM));
        box(0.14, 0.03, 0.14, 0x222222, 0, 0.06, 0.03, g);
      } else if (p.mount === 'flood') {
        g = wallGroup(dv, 0.12);
        box(0.1, 0.06, 0.08, 0x30343a, 0, 0, -0.04, g);
        var hd = box(0.26, 0.18, 0.12, 0x30343a, 0, -0.08, 0.06, g); hd.rotation.x = 0.5;
        var lens = box(0.22, 0.14, 0.01, 0, 0, -0.11, 0.125, g, bulbM); lens.rotation.x = 0.5; bulbs.push(lens);
        lightY = dv.y - 0.25;
      } else if (p.tube) {
        g = group(dv.x, dv.y, dv.z);
        box(0.24, 0.06, 1.25, 0xdddddd, 0, 0, 0, g);
        bulbs.push(box(0.07, 0.04, 1.2, 0, -0.04, -0.03, 0, g, bulbM)); bulbs.push(box(0.07, 0.04, 1.2, 0, 0.04, -0.03, 0, g, bulbM));
        lightY = dv.y - 0.15;
      } else if (p.chandelier) {
        g = group(dv.x, dv.y, dv.z);
        cyl(0.008, 0.008, WH - dv.y, 0x333333, 0, (WH - dv.y) / 2, 0, g);
        var ring = new T.Mesh(new T.TorusGeometry(0.28, 0.018, 8, 28), mat(0xb08a3c)); ring.rotation.x = Math.PI / 2; g.add(ring);
        for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; bulbs.push(sphere(0.045, 0, Math.cos(a) * 0.28, 0.06, Math.sin(a) * 0.28, g, bulbM)); }
        lightY = dv.y - 0.1;
      } else if (p.kit) {
        g = group(dv.x, dv.y, dv.z);
        bulbs.push(sphere(0.11, 0, 0, 0, 0, g, bulbM));
        lightY = dv.y - 0.12;
      } else {
        g = group(dv.x, dv.y, dv.z);
        cyl(0.2, 0.2, 0.03, 0, 0, 0.09, 0, g, bulbM);
        var dome = new T.Mesh(new T.SphereGeometry(0.17, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), bulbM);
        dome.rotation.x = Math.PI; dome.position.y = 0.08; g.add(dome); bulbs.push(dome);
      }
      var L = new T.PointLight(0xffd7a0, 0, p.mount === 'flood' ? 12 : 7.5, 1.7);
      L.position.set(dv.x + (p.mount ? (FACE_VEC[dv.face] || [0, 0])[0] * 0.4 : 0), lightY, dv.z + (p.mount ? (FACE_VEC[dv.face] || [0, 0])[1] * 0.4 : 0));
      scene.add(L);
      var hs = p.mount === 'flood' ? 2.6 : p.tube ? 2.2 : p.chandelier ? 1.9 : 1.6;
      var hl = halo(L.position.x, dv.y + (p.mount ? 0 : 0.12), L.position.z, hs);
      cc.lamps[dv.id] = { light: L, mat: bulbM, halo: hl, kind: p.mount === 'flood' ? 'flood' : p.tube ? 'tube' : 'lamp', level: 0 };
      hit(0.5, 0.4, 0.5, 0, 0, 0, g, { pick: 'lamp', cid: cid, dev: dv.id });
    }
    function fanFixture(cid, dv, cc) {
      var p = dv.place || {}, g, rotor, led = null;
      if (p.mount === 'hood') {
        g = group(dv.x, dv.y, dv.z);
        box(0.76, 0.12, 0.5, 0xb8bcc2, 0, 0, 0.04, g);
        var ch = new T.Mesh(new T.CylinderGeometry(0.14, 0.32, 0.35, 4), mat(0xb8bcc2)); ch.rotation.y = Math.PI / 4; ch.position.y = 0.23; g.add(ch);
        box(0.22, WH - dv.y - 0.4, 0.22, 0xaeb2b8, 0, (WH - dv.y) / 2 + 0.2, -0.05, g);
        led = box(0.03, 0.012, 0.01, 0, 0.28, -0.04, 0.295, g, glowMat(0x4fc3ff));
        rotor = new T.Group(); rotor.position.set(0, -0.065, 0.04); g.add(rotor);
        for (var i = 0; i < 4; i++) { var b = box(0.18, 0.004, 0.05, 0x666a70, 0, 0, 0, rotor); b.rotation.y = i * Math.PI / 2; b.position.set(Math.cos(i * Math.PI / 2) * 0.09, 0, Math.sin(i * Math.PI / 2) * 0.09); }
      } else if (p.mount === 'exhaust') {
        g = group(dv.x, WH - 0.02, dv.z);
        box(0.34, 0.03, 0.34, 0xf2f2f2, 0, 0, 0, g);
        rotor = new T.Group(); rotor.position.y = -0.02; g.add(rotor);
        for (var j = 0; j < 5; j++) { var bb = box(0.12, 0.004, 0.035, 0x9aa0a8, 0, 0, 0, rotor); bb.rotation.y = j * Math.PI * 2 / 5; bb.position.set(Math.cos(j * Math.PI * 2 / 5) * 0.06, 0, -Math.sin(j * Math.PI * 2 / 5) * 0.06); }
        for (var s2 = -2; s2 <= 2; s2++) box(0.3, 0.006, 0.012, 0xdddddd, 0, -0.025, s2 * 0.06, g);
      } else {
        g = group(dv.x, dv.y, dv.z);
        cyl(0.012, 0.012, WH - dv.y, 0x333333, 0, (WH - dv.y) / 2, 0, g);
        cyl(0.12, 0.12, 0.14, 0x3b3b3b, 0, 0, 0, g);
        rotor = new T.Group(); rotor.position.y = -0.03; g.add(rotor);
        for (var k = 0; k < 4; k++) {
          var a = k * Math.PI / 2, bl = box(0.62, 0.012, 0.14, 0x7a5232, Math.cos(a) * 0.42, 0, -Math.sin(a) * 0.42, rotor);
          bl.rotation.y = a;
        }
      }
      cc.fans[dv.id] = { rotor: rotor, led: led, speed: 0, level: 0 };
      hit(0.9, 0.4, 0.9, 0, 0, 0, g, { pick: 'fan', cid: cid, dev: dv.id });
    }

    /* ------------------------------- appliances --------------------------- */
    function applModel(cid, dev, pl, face) {
      var g = group(pl.x, pl.y || 0, pl.z, pl.face || face);
      var a = { g: g, on: false, t: 0, glow: [], spin: null, kind: pl.appl, extra: {} };
      function glow(me) { a.glow.push(me.material); return me; }
      switch (pl.appl) {
        case 'tv55':
          box(0.06, 0.2, 0.3, 0x111111, 0, 0.1, 0, g).rotation.y = Math.PI / 2;
          box(1.24, 0.74, 0.05, 0x0d0d0f, 0, 0.58, 0, g);
          a.screen = box(1.18, 0.68, 0.01, 0, 0, 0.58, 0.028, g, new T.MeshBasicMaterial({ color: 0x050608 }));
          break;
        case 'toaster':
          box(0.28, 0.19, 0.17, 0xc9ccd1, 0, 0.095, 0, g);
          glow(box(0.2, 0.005, 0.03, 0, 0, 0.191, -0.035, g, glowMat(0xff5a1f))); glow(box(0.2, 0.005, 0.03, 0, 0, 0.191, 0.035, g, glowMat(0xff5a1f)));
          break;
        case 'coffee':
          box(0.2, 0.32, 0.24, 0x1f1f22, 0, 0.16, -0.02, g); cyl(0.06, 0.07, 0.12, 0x2b1a10, 0, 0.07, 0.07, g, mat(0x3a2a20, { transparent: true, opacity: 0.85 }));
          glow(box(0.02, 0.02, 0.01, 0, 0.06, 0.25, 0.1, g, glowMat(0xff3030)));
          break;
        case 'kettle':
          cyl(0.1, 0.1, 0.02, 0x222222, 0, 0.01, 0, g); cyl(0.075, 0.09, 0.22, 0xe6e6e6, 0, 0.13, 0, g);
          glow(cyl(0.091, 0.091, 0.012, 0, 0, 0.03, 0, g, glowMat(0x39a0ff)));
          a.steam = [0, 1, 2].map(function (i) { var s = sphere(0.035, 0xffffff, 0, 0.3, 0, g, new T.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0 })); s.userData.ph = i / 3; return s; });
          break;
        case 'fridge':
          box(0.78, 1.8, 0.7, 0xf2f2f0, 0, 0.9, 0, g); box(0.78, 0.01, 0.71, 0xc8c8c4, 0, 1.15, 0.001, g);
          box(0.03, 0.4, 0.03, 0xa0a4a8, 0.33, 1.42, 0.37, g); box(0.03, 0.5, 0.03, 0xa0a4a8, 0.33, 0.75, 0.37, g);
          glow(box(0.05, 0.02, 0.01, 0, -0.25, 1.62, 0.355, g, glowMat(0x4fc3ff)));
          break;
        case 'microwave':
          box(0.5, 0.29, 0.37, 0x2a2c30, 0, 0.145, 0, g);
          a.window = glow(box(0.3, 0.18, 0.01, 0, -0.06, 0.15, 0.188, g, glowMat(0xffc46b)));
          glow(box(0.08, 0.03, 0.01, 0, 0.17, 0.22, 0.188, g, glowMat(0x37d067)));
          break;
        case 'blanket':
          a.blanket = box(1.5, 0.03, 1.0, 0, 0, 0, 0, g, new T.MeshLambertMaterial({ color: 0xb2445a, emissive: 0xff3b3b, emissiveIntensity: 0 }));
          a.glow.push(a.blanket.material);
          box(0.06, 0.03, 0.1, 0x222222, 0.8, 0.0, 0.1, g);
          break;
        case 'airpurifier':
          cyl(0.14, 0.15, 0.58, 0xf4f4f4, 0, 0.29, 0, g); cyl(0.12, 0.12, 0.01, 0x777777, 0, 0.585, 0, g);
          var ringL = glow(new T.Mesh(new T.TorusGeometry(0.1, 0.008, 6, 24), glowMat(0x4fc3ff)));
          ringL.rotation.x = Math.PI / 2; ringL.position.y = 0.592; g.add(ringL);
          break;
        case 'windowac2':
          box(0.62, 0.4, 0.5, 0xe8e8e4, 0, 0, 0, g);
          for (var i = 0; i < 5; i++) box(0.52, 0.012, 0.02, 0xbcbcb8, 0, -0.14 + i * 0.05, -0.255, g);
          glow(box(0.05, 0.015, 0.01, 0, 0.22, 0.12, -0.256, g, glowMat(0x4fc3ff)));
          g.rotation.y += Math.PI;   // grille faces into the bedroom
          a.air = makeParticles(0x9fd8ff, 24, 0.05);
          break;
        case 'standfan': {
          cyl(0.16, 0.18, 0.03, 0x333333, 0, 0.015, 0, g); cyl(0.015, 0.015, 1.05, 0x888888, 0, 0.53, 0, g);
          var head = group(0, 1.1, 0, null, g); head.rotation.y = Math.PI / 2;
          cyl(0.06, 0.06, 0.12, 0x333333, 0, 0, -0.04, head).rotation.x = Math.PI / 2;
          var cage = new T.Mesh(new T.TorusGeometry(0.21, 0.006, 6, 30), mat(0x999999)); cage.position.z = 0.04; head.add(cage);
          a.spin = new T.Group(); a.spin.position.z = 0.04; head.add(a.spin);
          for (var b = 0; b < 3; b++) { var bl = box(0.17, 0.07, 0.005, 0x4fa3d1, 0, 0, 0, a.spin); bl.rotation.z = b * Math.PI * 2 / 3; bl.position.set(Math.cos(b * Math.PI * 2 / 3) * 0.09, Math.sin(b * Math.PI * 2 / 3) * 0.09, 0); }
          break;
        }
        case 'laptop':
          box(0.34, 0.015, 0.24, 0x9da3aa, 0, 0.008, 0, g);
          var lid = group(0, 0.015, -0.12, null, g); lid.rotation.x = -0.25;
          box(0.34, 0.23, 0.01, 0x9da3aa, 0, 0.115, 0, lid);
          a.screen = box(0.31, 0.2, 0.002, 0, 0, 0.115, 0.006, lid, new T.MeshBasicMaterial({ color: 0x050608 }));
          break;
        case 'hairdryer':
          cyl(0.04, 0.045, 0.2, 0x7a3fa0, 0, 0.05, 0, g).rotation.z = Math.PI / 2; box(0.04, 0.12, 0.035, 0x7a3fa0, -0.04, -0.03, 0, g);
          glow(cyl(0.03, 0.03, 0.005, 0, 0.1, 0.05, 0, g, glowMat(0xff6a00))).rotation.z = Math.PI / 2;
          break;
        case 'washer': {
          box(0.62, 0.86, 0.62, 0xf6f6f6, 0, 0.43, 0, g);
          var door = new T.Mesh(new T.TorusGeometry(0.19, 0.025, 8, 30), mat(0xb8bec6)); door.position.set(0, 0.44, 0.315); g.add(door);
          a.spin = new T.Group(); a.spin.position.set(0, 0.44, 0.31); g.add(a.spin);
          cyl(0.17, 0.17, 0.01, 0x8fb5d6, 0, 0, 0, a.spin, mat(0x8fb5d6, { transparent: true, opacity: 0.9 })).rotation.x = Math.PI / 2;
          box(0.2, 0.04, 0.02, 0x2a6f9c, 0, 0.06, 0.01, a.spin); box(0.04, 0.2, 0.02, 0x2a6f9c, 0, 0, 0.012, a.spin);
          glow(box(0.06, 0.02, 0.01, 0, 0.2, 0.79, 0.312, g, glowMat(0x37d067)));
          break;
        }
        case 'iron':
          box(0.2, 0.06, 0.1, 0x3a7fc0, 0, 0.03, 0, g); box(0.12, 0.05, 0.03, 0x2a5f90, 0, 0.09, 0, g);
          glow(box(0.2, 0.006, 0.1, 0, 0, 0.001, 0, g, glowMat(0xff3a1a)));
          break;
        case 'garageopener':
          box(0.4, 0.18, 0.5, 0x5a5e64, 0, 0, 0, g);
          box(0.06, 0.04, 3.1, 0x777b80, 0, 0.05, 1.5, g);
          glow(box(0.3, 0.02, 0.2, 0, 0, -0.1, -0.05, g, glowMat(0xfff1c4)));
          a.light = new T.PointLight(0xfff1c4, 0, 5, 1.8); a.light.position.set(0, -0.3, 0); g.add(a.light);
          break;
        case 'ev1':
          box(0.22, 0.34, 0.1, 0x222428, 0, 0, 0, g);
          a.evled = box(0.12, 0.02, 0.01, 0, 0, 0.08, 0.051, g, glowMat(0x37d067)); a.glow.push(a.evled.material);
          var curve = new T.CatmullRomCurve3([new T.Vector3(0, -0.17, 0.05), new T.Vector3(0.2, -0.75, 0.3), new T.Vector3(0.6, -0.5, 0.95), new T.Vector3(0.62, -0.25, 1.32)]);
          a.cable = new T.Mesh(new T.TubeGeometry(curve, 24, 0.012, 6), mat(0x15171a)); g.add(a.cable);
          break;
        case 'fountain':
          cyl(0.55, 0.62, 0.3, 0x9a958c, 0, 0.15, 0, g); cyl(0.5, 0.5, 0.02, 0x3a7fb5, 0, 0.28, 0, g, mat(0x3a7fb5, { transparent: true, opacity: 0.85 }));
          cyl(0.08, 0.1, 0.6, 0x9a958c, 0, 0.5, 0, g); cyl(0.25, 0.18, 0.08, 0x9a958c, 0, 0.82, 0, g);
          a.water = cyl(0.025, 0.05, 0.5, 0, 0, 1.1, 0, g, new T.MeshLambertMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0, emissive: 0x2a6f9c, emissiveIntensity: 0.4 }));
          a.drops = makeParticles(0xbfe6ff, 40, 0.06);
          break;
      }
      hit(0.7, 0.8, 0.7, 0, 0.3, 0, g, { pick: 'appl', cid: cid, dev: dev });
      return a;
    }
    function makeParticles(color, n, size) {
      var geo = new T.BufferGeometry(), arr = new Float32Array(n * 3);
      geo.setAttribute('position', new T.Float32BufferAttribute(arr, 3));
      var p = new T.Points(geo, new T.PointsMaterial({ color: color, size: size, transparent: true, opacity: 0.85, depthWrite: false }));
      p.visible = false; p.frustumCulled = false;
      scene.add(p);
      return { pts: p, n: n, seed: Array.from({ length: n }, function () { return Math.random(); }) };
    }

    /* ---------------------------------- panel ----------------------------- */
    var P = H.PANEL;
    var pg = group(P.x, P.y, P.z + 0.1, P.face);
    box(0.5, 0.76, 0.1, 0x8a9098, 0, 0, 0, pg); box(0.44, 0.7, 0.01, 0x9aa1aa, 0, 0, 0.051, pg);
    for (var br = 0; br < 10; br++) { box(0.07, 0.035, 0.01, 0x222222, -0.07, 0.25 - br * 0.055, 0.058, pg); box(0.07, 0.035, 0.01, 0x222222, 0.07, 0.25 - br * 0.055, 0.058, pg); }
    var mainLed = box(0.03, 0.03, 0.01, 0, 0.17, 0.33, 0.058, pg, glowMat(0x37d067));
    hit(0.7, 1.0, 0.4, 0, 0, 0.1, pg, { pick: 'panel' });

    /* --------------------------- circuits + wiring ------------------------ */
    var wireGroup = new T.Group(); wireGroup.visible = !!o.wires; scene.add(wireGroup);
    var CEIL = WH - 0.06, PANEL_TOP = new T.Vector3(P.x, CEIL, P.z + 0.15);
    H.CIRCUITS.forEach(function (c, ci) {
      var cc = C[c.id] = { lamps: {}, fans: {}, appl: {}, nubs: [], plates: [], dimmers: [], gfciLeds: [] };
      var devs = H.devicesOf(WS, c);
      devs.forEach(function (dv) {
        if (dv.type === 'lamp') lampFixture(c.id, dv, cc);
        else if (dv.type === 'fan') fanFixture(c.id, dv, cc);
        else if (dv.type === 'outlet' || dv.type === 'gfci') buildRecep(c.id, dv, cc);
        else buildSwitch(c.id, dv, cc);
        if (dv.plug) cc.appl[dv.id] = applModel(c.id, dv.id, dv.plug, dv.face);
      });
      // cable run: panel -> along the ceiling to the circuit's junction box -> drops to each device
      var bx = 0, bz = 0;
      devs.forEach(function (d) { bx += d.x; bz += d.z; });
      bx /= devs.length; bz /= devs.length;
      var lane = (ci % 7) * 0.05 - 0.15;
      var home = [new T.Vector3(P.x, P.y + 0.4, P.z + 0.15), PANEL_TOP.clone(), new T.Vector3(P.x, CEIL, P.z + 0.15 + 0.3 + lane), new T.Vector3(bx, CEIL, P.z + 0.45 + lane), new T.Vector3(bx, CEIL, bz)];
      var segs = [];
      for (var i = 0; i + 1 < home.length; i++) segs.push(home[i], home[i + 1]);
      devs.forEach(function (d) {
        var top = new T.Vector3(d.x, CEIL, d.z);
        segs.push(new T.Vector3(bx, CEIL, bz), new T.Vector3(d.x, CEIL, bz), new T.Vector3(d.x, CEIL, bz), top);
        if (d.y < CEIL - 0.05) segs.push(top, new T.Vector3(d.x, d.y, d.z));
      });
      var geo = new T.BufferGeometry().setFromPoints(segs);
      var lm = new T.LineBasicMaterial({ color: 0x777777, transparent: true, opacity: 0.9, depthTest: false });
      var line = new T.LineSegments(geo, lm); line.renderOrder = 10; wireGroup.add(line);
      var box1 = box(0.16, 0.08, 0.16, 0x6b6f75, bx, CEIL - 0.03, bz, wireGroup, new T.MeshBasicMaterial({ color: 0x8a8f96, depthTest: false }));
      box1.renderOrder = 11;
      // current-flow dots along the home run
      var pathLen = 0, cum = [0];
      for (var j = 0; j + 1 < home.length; j++) { pathLen += home[j].distanceTo(home[j + 1]); cum.push(pathLen); }
      var dotsGeo = new T.BufferGeometry(); var nd = 8;
      dotsGeo.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(nd * 3), 3));
      var dots = new T.Points(dotsGeo, new T.PointsMaterial({ color: 0xffc23d, size: 0.16, transparent: true, depthTest: false, opacity: 0.95 }));
      dots.renderOrder = 12; dots.frustumCulled = false; dots.visible = false; wireGroup.add(dots);
      cc.wire = { line: line, mat: lm, jbox: box1, dots: dots, home: home, cum: cum, len: pathLen, n: nd, phase: Math.random(), amps: 0 };
    });

    /* ------------------------------ room labels --------------------------- */
    var labels = {};
    function drawLabel(lab, name, status, color) {
      var c = lab.canvas, g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      g.fillStyle = 'rgba(14,20,34,0.82)';
      var r = 26, w = c.width, h = c.height;
      g.beginPath(); g.moveTo(r, 0); g.lineTo(w - r, 0); g.quadraticCurveTo(w, 0, w, r); g.lineTo(w, h - r); g.quadraticCurveTo(w, h, w - r, h); g.lineTo(r, h); g.quadraticCurveTo(0, h, 0, h - r); g.lineTo(0, r); g.quadraticCurveTo(0, 0, r, 0); g.fill();
      g.fillStyle = color; g.beginPath(); g.arc(34, h / 2, 12, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; g.font = '700 34px system-ui, sans-serif'; g.textBaseline = 'middle';
      g.fillText(name, 60, h / 2 - 15);
      g.fillStyle = '#c9d3e6'; g.font = '600 26px system-ui, sans-serif';
      g.fillText(status, 60, h / 2 + 20);
      lab.tex.needsUpdate = true;
    }
    H.ROOMS.forEach(function (r) {
      var cv = document.createElement('canvas'); cv.width = 420; cv.height = 104;
      var tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
      var sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
      sp.renderOrder = 20;
      var q = r.rect;
      sp.position.set((q[0] + q[2]) / 2, WH + 0.6, (q[1] + q[3]) / 2);
      sp.scale.set(0.15, 0.0375, 1);
      sp.userData = { pick: 'room', room: r.id };
      scene.add(sp); pickables.push(sp);
      labels[r.id] = { sprite: sp, canvas: cv, tex: tex, key: '' };
    });

    /* ------------------------------ live update --------------------------- */
    var lastRes = null, rings = [];
    function update(res) {
      lastRes = res;
      H.CIRCUITS.forEach(function (c) {
        var r = res.circuits[c.id], cc = C[c.id], live = r.live && !r.tripped && res.main;
        Object.keys(cc.lamps).forEach(function (id) {
          var L = cc.lamps[id], lv = live && r.lamps[id] ? r.lamps[id].level : 0;
          L.level = lv;
          var base = L.kind === 'flood' ? 26 : L.kind === 'tube' ? 9 : 7;
          L.light.intensity = lv * base;
          L.mat.emissiveIntensity = lv > 0.02 ? 0.4 + lv * 1.6 : 0;
          L.mat.color.set(lv > 0.02 ? 0xfff6e0 : 0xe8e4da);
          L.halo.material.opacity = lv > 0.02 ? Math.min(1, 0.25 + lv * 0.85) * (night ? 1 : 0.55) : 0;
          L.halo.visible = lv > 0.02;
        });
        Object.keys(cc.fans).forEach(function (id) {
          var F = cc.fans[id], lv = live && r.lamps[id] ? r.lamps[id].level : 0;
          F.level = lv;
          if (F.led) F.led.material.emissiveIntensity = lv > 0.05 ? 1.5 : 0;
        });
        Object.keys(cc.appl).forEach(function (dev) {
          var a = cc.appl[dev], p = live && r.plugs[dev];
          a.on = !!(p && p.running);
          a.glow.forEach(function (m) { m.emissiveIntensity = a.on ? 1.4 : 0; });
          if (a.screen) a.screen.material.color.set(a.on ? 0x2a6fd6 : 0x050608);
          if (a.light) a.light.intensity = a.on ? 3 : 0;
          if (a.kind === 'garageopener' && garageDoor) garageDoor.want = a.on ? 1 : 0;
          if (a.air) a.air.pts.visible = a.on;
          if (a.drops) a.drops.pts.visible = a.on;
          if (a.water) a.water.material.opacity = a.on ? 0.75 : 0;
        });
        cc.nubs.forEach(function (n) {
          var on = house.switchOn(c.id, n.key);
          n.mesh.position.y = on ? 0.012 : -0.012;
          n.mesh.material = live || r.live ? nubMat : plateDead;
        });
        cc.dimmers.forEach(function (d) { d.knob.position.y = -0.03 + 0.06 * house.dimLevel(c.id, d.dev); });
        cc.plates.forEach(function (p) { p.material = r.live ? plateMat : plateDead; });
        cc.gfciLeds.forEach(function (g) { g.mesh.material.emissiveIntensity = live && r.gfci[g.dev] && r.gfci[g.dev].closed ? 1.6 : 0; });
        var w = cc.wire;
        w.amps = live ? r.amps : 0;
        w.mat.color.set(!r.live ? 0x6b6f75 : r.tripped || !res.main ? 0xd24b4b : w.amps > 0.05 ? (r.ratio > 1 ? 0xff5a3c : 0xffb02e) : 0xb87333);
        w.dots.visible = w.amps > 0.05;
      });
      mainLed.material.emissiveIntensity = 1.4;
      mainLed.material.color.set(res.main ? 0x37d067 : 0xd24b4b); mainLed.material.emissive.set(res.main ? 0x37d067 : 0xd24b4b);
      H.ROOMS.forEach(function (r) {
        var stt = house.roomStatus(r.id), lab = labels[r.id];
        var tripped = H.circuitsIn(r.id).some(function (c) { return res.circuits[c.id].tripped; });
        var status = tripped ? 'Breaker tripped' : stt.lit ? 'Electrified' : stt.done ? stt.done + ' / ' + stt.total + ' circuits' : 'Not wired';
        var color = tripped ? '#ff5a4a' : stt.lit ? '#37d067' : stt.done ? '#ffb02e' : '#7d8799';
        if (o.house.state.preview && !stt.lit) { status = 'Preview'; color = '#9b7dff'; }
        var key = status + color;
        if (lab.key !== key) { lab.key = key; drawLabel(lab, r.name, status, color); }
      });
      dirty = 3;
    }

    function flash(cids) {
      (cids || []).forEach(function (cid) {
        var cc = C[cid]; if (!cc) return;
        var b = cc.wire.jbox.position;
        var ring = new T.Mesh(new T.RingGeometry(0.2, 0.32, 40), new T.MeshBasicMaterial({ color: 0x37d067, transparent: true, opacity: 0.9, side: T.DoubleSide, depthTest: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.set(b.x, 0.08, b.z); ring.renderOrder = 15;
        scene.add(ring); rings.push({ m: ring, t: 0 });
      });
    }

    /* ------------------------------ camera focus -------------------------- */
    var tween = null;
    function focusRoom(id, instant) {
      var r = H.roomById(id);
      var tx, tz, dist;
      // fit the room (or the whole lot) to the narrower of the two field-of-view angles
      var span;
      if (!r) { tx = 0; tz = -0.6; span = 21; }
      else { var q = r.rect; tx = (q[0] + q[2]) / 2; tz = (q[1] + q[3]) / 2; span = Math.max(q[2] - q[0], (q[3] - q[1]) * 0.8) + 2.2; }
      var vf = camera.fov * Math.PI / 360, hf = Math.atan(Math.tan(vf) * camera.aspect);
      dist = Math.max(6.5, (span / 2) / Math.tan(Math.min(vf, hf)) * 1.02);
      var to = new T.Vector3(tx, 0.4, tz);
      var dir = camera.position.clone().sub(controls.target).normalize();
      if (dir.y < 0.78) { var hz = Math.sqrt(dir.x * dir.x + dir.z * dir.z) || 1; dir.x = dir.x / hz * 0.55; dir.z = dir.z / hz * 0.55; dir.y = 0.84; dir.normalize(); }
      var camTo = to.clone().add(dir.multiplyScalar(dist));
      if (instant) { controls.target.copy(to); camera.position.copy(camTo); controls.update(); dirty = 3; return; }
      tween = { t: 0, fromT: controls.target.clone(), toT: to, fromC: camera.position.clone(), toC: camTo };
    }

    /* -------------------------------- picking ----------------------------- */
    var ray = new T.Raycaster(), ndc = new T.Vector2(), down = null;
    function onDown(e) { down = { x: e.clientX, y: e.clientY, t: Date.now() }; interacting = true; }
    function onUp(e) {
      interacting = false; dirty = 3;
      if (!down) return;
      var moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y), dt = Date.now() - down.t;
      down = null;
      if (moved > 8 || dt > 600) return;
      var rc = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      var hits = ray.intersectObjects(pickables, false);
      var devHit = hits.filter(function (h) { return h.object.userData.pick !== 'room'; })[0];
      var labelHit = hits.filter(function (h) { return h.object.isSprite; })[0];
      if (labelHit) { o.onRoom && o.onRoom(labelHit.object.userData.room); return; }
      if (devHit) {
        var d = devHit.object.userData;
        if (d.pick === 'panel') { o.onPanel && o.onPanel(); return; }
        o.onDevice && o.onDevice(d);
        return;
      }
      var fh = ray.intersectObjects(floors, false)[0];
      if (fh) o.onRoom && o.onRoom(fh.object.userData.room);
    }
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    controls.addEventListener('change', function () { dirty = 2; });

    // Lower the exterior walls on the side facing the camera so you can always see inside.
    var cutKey = '';
    function updateCutaway() {
      var dx = camera.position.x - controls.target.x, dz = camera.position.z - controls.target.z, hl = Math.sqrt(dx * dx + dz * dz) || 1;
      dx /= hl; dz /= hl;
      var key = Math.round(dx * 8) + ',' + Math.round(dz * 8);
      if (key === cutKey) return;
      cutKey = key;
      cutWalls.forEach(function (rec) {
        var low = rec.nx * dx + rec.nz * dz > 0.3;
        if (low === rec.low) return;
        rec.low = low;
        rec.parts.forEach(function (p) {
          if (p.cap) { p.m.position.y = low ? CUT_H + 0.012 : WH + 0.012; return; }
          if (low && p.y0 >= CUT_H) { p.m.visible = false; return; }
          p.m.visible = true;
          var y1 = low ? Math.min(p.y1, CUT_H) : p.y1;
          p.m.scale.y = y1 - p.y0; p.m.position.y = p.y0 + (y1 - p.y0) / 2;
        });
      });
      dirty = 3;
    }

    /* --------------------------------- loop ------------------------------- */
    var clock = { last: 0, elapsedTime: 0, getDelta: function () { var n = (root.performance || Date).now() / 1000, d = this.last ? n - this.last : 0; this.last = n; this.elapsedTime += d; return d; } };
    var raf = 0, dirty = 3, interacting = false, alive = true;
    var tmpV = new T.Vector3();
    function pointOnPath(w, s, out) {
      s = ((s % w.len) + w.len) % w.len;
      for (var i = 0; i + 1 < w.home.length; i++) {
        if (s <= w.cum[i + 1] || i + 2 === w.home.length) {
          var f = (s - w.cum[i]) / Math.max(1e-6, w.cum[i + 1] - w.cum[i]);
          return out.copy(w.home[i]).lerp(w.home[i + 1], Math.min(1, Math.max(0, f)));
        }
      }
      return out.copy(w.home[0]);
    }
    function frame() {
      if (!alive) return;
      raf = root.requestAnimationFrame(frame);
      var dt = Math.min(0.05, clock.getDelta()), anim = false, t = clock.elapsedTime;
      if (tween) {
        tween.t = Math.min(1, tween.t + dt / 0.7);
        var e = tween.t < 0.5 ? 2 * tween.t * tween.t : 1 - Math.pow(-2 * tween.t + 2, 2) / 2;
        controls.target.lerpVectors(tween.fromT, tween.toT, e);
        camera.position.lerpVectors(tween.fromC, tween.toC, e);
        if (tween.t >= 1) tween = null;
        anim = true;
      }
      if (controls.update()) anim = true;
      updateCutaway();
      Object.keys(C).forEach(function (cid) {
        var cc = C[cid];
        Object.keys(cc.fans).forEach(function (id) {
          var F = cc.fans[id];
          F.speed += ((F.level * 9) - F.speed) * Math.min(1, dt * 1.5);
          if (F.speed > 0.02) { F.rotor.rotation.y += F.speed * dt; anim = true; }
        });
        Object.keys(cc.appl).forEach(function (dev) {
          var a = cc.appl[dev];
          if (!a.on) { if (a.steam) a.steam.forEach(function (s) { s.material.opacity = 0; }); return; }
          anim = true; a.t += dt;
          if (a.spin) { if (a.kind === 'washer') a.spin.rotation.z += dt * 6; else a.spin.rotation.z += dt * 18; }
          if (a.screen && a.kind === 'tv55') a.screen.material.color.setHSL((t * 0.05) % 1, 0.55, 0.42 + Math.sin(t * 2.1) * 0.06);
          if (a.screen && a.kind === 'laptop') a.screen.material.color.setHSL(0.58, 0.5, 0.55);
          if (a.steam) a.steam.forEach(function (s) { var ph = (a.t * 0.5 + s.userData.ph) % 1; s.position.set(Math.sin(ph * 9) * 0.02, 0.27 + ph * 0.35, 0); s.material.opacity = (1 - ph) * 0.6; s.scale.setScalar(0.6 + ph * 1.4); });
          if (a.evled) a.evled.material.emissiveIntensity = 0.7 + Math.sin(t * 4) * 0.6;
          if (a.water) a.water.scale.set(1, 0.9 + Math.sin(t * 9) * 0.1, 1);
          if (a.air) animParticles(a.air, a.g, t, function (s, k, out) { var ph = (t * 0.35 + s) % 1; out.set(-0.25 + (k % 5) * 0.12, 0.05 + ((k * 7) % 5) * 0.06 - ph * 0.5, 0.3 + ph * 2.0); });
          if (a.drops) animParticles(a.drops, a.g, t, function (s, k, out) { var ph = (t * 0.8 + s) % 1, ang = s * 6.283; out.set(Math.cos(ang) * ph * 0.42, 1.35 + ph * 0.4 - ph * ph * 1.4, Math.sin(ang) * ph * 0.42); });
        });
        var w = cc.wire;
        if (w.dots.visible && wireGroup.visible) {
          anim = true;
          var speed = 0.6 + Math.min(4, w.amps * 0.25);
          w.phase += dt * speed;
          var pos = w.dots.geometry.attributes.position;
          for (var k = 0; k < w.n; k++) { pointOnPath(w, w.phase + k * w.len / w.n, tmpV); pos.setXYZ(k, tmpV.x, tmpV.y, tmpV.z); }
          pos.needsUpdate = true;
        }
      });
      if (garageDoor && Math.abs(garageDoor.open - garageDoor.want) > 0.001) {
        garageDoor.open += Math.sign(garageDoor.want - garageDoor.open) * Math.min(Math.abs(garageDoor.want - garageDoor.open), dt * 0.45);
        garageDoor.pivot.rotation.x = -garageDoor.open * Math.PI / 2 * 0.98;
        anim = true;
      }
      for (var ri = rings.length - 1; ri >= 0; ri--) {
        var R = rings[ri]; R.t += dt; anim = true;
        R.m.scale.setScalar(1 + R.t * 9); R.m.material.opacity = Math.max(0, 0.9 - R.t * 0.6);
        if (R.t > 1.5) { scene.remove(R.m); R.m.geometry.dispose(); R.m.material.dispose(); rings.splice(ri, 1); }
      }
      if (anim || interacting || dirty > 0) {
        renderer.render(scene, camera);
        if (dirty > 0) dirty--;
      }
    }
    function animParticles(P2, g, t, fn) {
      var pos = P2.pts.geometry.attributes.position, v = tmpV;
      g.updateMatrixWorld();
      for (var k = 0; k < P2.n; k++) { fn(P2.seed[k], k, v); v.applyMatrix4(g.matrixWorld); pos.setXYZ(k, v.x, v.y, v.z); }
      pos.needsUpdate = true;
    }

    /* -------------------------------- resize ------------------------------ */
    function resize() {
      var w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = 3;
    }
    var ro = root.ResizeObserver ? new root.ResizeObserver(resize) : null;
    if (ro) ro.observe(host); else root.addEventListener('resize', resize);

    applySky();
    focusRoom(o.room || null, true);
    frame();

    return {
      update: update,
      flash: flash,
      focusRoom: focusRoom,
      setNight: function (v) { night = !!v; applySky(); },
      setWires: function (v) { wireGroup.visible = !!v; dirty = 3; },
      resize: resize,
      info: function () { return { pickables: pickables.length, lights: Object.keys(C).reduce(function (s, k) { return s + Object.keys(C[k].lamps).length; }, 0), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; },
      destroy: function () {
        alive = false;
        root.cancelAnimationFrame(raf);
        if (ro) ro.disconnect(); else root.removeEventListener('resize', resize);
        renderer.domElement.removeEventListener('pointerdown', onDown);
        renderer.domElement.removeEventListener('pointerup', onUp);
        controls.dispose();
        scene.traverse(function (ob) {
          if (ob.geometry && ob.geometry !== geoBox) ob.geometry.dispose();
          if (ob.material && ob.material.map) ob.material.map.dispose();
        });
        Object.keys(matCache).forEach(function (k) { matCache[k].dispose(); });
        geoBox.dispose();
        renderer.dispose();
        if (renderer.forceContextLoss) renderer.forceContextLoss();
        if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
  }

  root.ElecHouse3D = { supported: supported, mount: mount };
})(typeof window !== 'undefined' ? window : this);
