/* ElecSim - 3D House: data + live electrical model (no DOM, no WebGL).
 *
 * A single-storey family house with a porch, garage, laundry, kitchen, dining, living room,
 * hallway, two bedrooms, bathroom and a backyard patio. Every breaker in the panel feeds one
 * branch circuit, and every circuit is a real hands-on Wiring Workshop job: the learner wires it
 * (panel -> junction box -> devices) and passes the inspection to energize that part of the house.
 *
 * Once energized, the circuit runs on the workshop's own Modified Nodal Analysis model
 * (ElecWorkshop.simulate with the job-sheet wiring): switches, 3-way/2-gang/dimmer logic, GFCI
 * relays and the real appliance impedances from appliances.js. Breakers follow a time-delay
 * trip curve (thermal overload, instant magnetic trip at 5x), sped up for the game.
 *
 * Coordinates are metres. x runs west -> east, z runs north (back, negative) -> south (front,
 * positive, where the street and the porch are). y is height above the floor.
 * Wall-mounted devices carry `face`: the direction the plate faces (n, s, e, w) or 'd' (ceiling).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ElecHouse = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var WALL_H = 2.6;
  var MAIN_AMPS = 150;

  /* --------------------------------- rooms -------------------------------- */
  var ROOMS = [
    { id: 'porch', name: 'Front porch', rect: [-3.5, 5, 0.5, 7], floor: 'deck', outdoor: true, icon: 'home',
      blurb: 'The first light a visitor sees. A wall-mounted porch light switched from inside the front door.' },
    { id: 'living', name: 'Living room', rect: [-4.5, -0.5, 1.5, 5], floor: 'wood', icon: 'image',
      blurb: 'Two ceiling lights and the TV receptacle on one circuit, plus a ceiling fan with a light kit on a 2-gang switch.' },
    { id: 'kitchen', name: 'Kitchen', rect: [-4.5, -6, -1.5, -0.5], floor: 'tile', icon: 'flame',
      blurb: 'The busiest room in the panel: a 20 A GFCI countertop circuit, dedicated refrigerator and microwave circuits, and the light + range hood.' },
    { id: 'dining', name: 'Dining room', rect: [-1.5, -6, 1.5, -0.5], floor: 'wood', icon: 'sun',
      blurb: 'A chandelier on a dimmer, and the back door to the patio.' },
    { id: 'hall', name: 'Hallway', rect: [1.5, -6, 3, 5], floor: 'wood', icon: 'cable',
      blurb: 'One light, two 3-way switches: turn it on at one end and off at the other.' },
    { id: 'master', name: 'Main bedroom', rect: [3, -0.5, 9, 5], floor: 'carpet', icon: 'moon',
      blurb: 'Ceiling light with two bedside receptacles, and a dedicated circuit for the window air conditioner.' },
    { id: 'bed2', name: 'Kids bedroom', rect: [3, -6, 6.5, -0.5], floor: 'carpet', icon: 'star',
      blurb: 'Light plus two receptacles for a study desk: laptop and a pedestal fan.' },
    { id: 'bath', name: 'Bathroom', rect: [6.5, -6, 9, -0.5], floor: 'tile', icon: 'wave',
      blurb: 'Exhaust fan and light on separate switches, and a 20 A GFCI receptacle at the vanity.' },
    { id: 'laundry', name: 'Laundry room', rect: [-9, -6, -4.5, -2.5], floor: 'tile', icon: 'refresh',
      blurb: 'A GFCI-protected washing machine circuit, and a light with a receptacle for the iron.' },
    { id: 'garage', name: 'Garage', rect: [-9, -2.5, -4.5, 5], floor: 'concrete', icon: 'wrench',
      blurb: 'Home of the service panel. Two tube fixtures on two switches, the garage door opener and an EV charging receptacle.' },
    { id: 'patio', name: 'Backyard patio', rect: [-4.5, -9, 1.5, -6], floor: 'deck', outdoor: true, icon: 'sun',
      blurb: 'A floodlight on 3-way switches and a weatherproof GFCI for the garden fountain.' }
  ];

  // Openings. axis 'x' = the wall runs along x at constant z (opening spans x +- w/2);
  // axis 'z' = the wall runs along z at constant x.
  var DOORS = [
    { id: 'front', axis: 'x', z: 5, x: -1.5, w: 1.0, kind: 'door' },
    { id: 'garage', axis: 'x', z: 5, x: -6.75, w: 3.0, kind: 'garage' },
    { id: 'gar-laun', axis: 'x', z: -2.5, x: -6.75, w: 0.9, kind: 'door' },
    { id: 'gar-liv', axis: 'z', x: -4.5, z: 2, w: 0.9, kind: 'door' },
    { id: 'laun-kit', axis: 'z', x: -4.5, z: -4.5, w: 0.9, kind: 'door' },
    { id: 'kit-liv', axis: 'x', z: -0.5, x: -3, w: 1.6, kind: 'open' },
    { id: 'din-liv', axis: 'x', z: -0.5, x: 0, w: 2.0, kind: 'open' },
    { id: 'kit-din', axis: 'z', x: -1.5, z: -3.2, w: 1.6, kind: 'open' },
    { id: 'liv-hall', axis: 'z', x: 1.5, z: 2.5, w: 1.0, kind: 'door' },
    { id: 'din-hall', axis: 'z', x: 1.5, z: -3, w: 0.9, kind: 'door' },
    { id: 'hall-mas', axis: 'z', x: 3, z: 2, w: 0.9, kind: 'door' },
    { id: 'hall-bed2', axis: 'z', x: 3, z: -3.5, w: 0.9, kind: 'door' },
    { id: 'mas-bath', axis: 'x', z: -0.5, x: 7.75, w: 0.8, kind: 'door' },
    { id: 'back', axis: 'x', z: -6, x: 0, w: 1.0, kind: 'door' }
  ];
  var WINDOWS = [
    { axis: 'x', z: 5, x: 0.4, w: 1.6 },
    { axis: 'x', z: 5, x: 6, w: 2.0 },
    { axis: 'z', x: 9, z: 2.2, w: 1.6 },
    { axis: 'x', z: -6, x: 4.75, w: 1.4 },
    { axis: 'z', x: 9, z: -3.2, w: 0.8 },
    { axis: 'z', x: -9, z: -4.2, w: 1.0 },
    { axis: 'x', z: 5, x: 2.25, w: 0.8 }
  ];
  var PANEL = { x: -5.3, z: -2.5, y: 1.5, face: 's', room: 'garage' };

  /* -------------------------------- circuits ------------------------------ */
  // place: device id -> position. Ceiling devices: { x, z } (y defaults per type).
  // Wall devices: { x, z, face, y }. plugs: receptacle id -> appliance plugged into it.
  var CIRCUITS = [
    { id: 'porch', room: 'porch', name: 'Porch light', mission: 'p-switched-J',
      place: { lamp1: { x: 0.35, z: 6.85, y: 2.2, mount: 'post' }, sw1: { x: -2.2, z: 5, face: 'n', y: 1.0 } },
      labels: { sw1: 'Porch light' } },
    { id: 'living', room: 'living', name: 'Living room lights + TV', mission: 'a-tv55',
      place: { lamp1: { x: -3.1, z: 1.3 }, lamp2: { x: 0.1, z: 1.3 }, sw1: { x: 1.5, z: 3.3, face: 'w' }, out1: { x: -4.5, z: 3.6, face: 'e' } },
      plugs: { out1: { appl: 'tv55', x: -4.3, z: 3.6, y: 0.55, face: 'e' } },
      labels: { sw1: 'Ceiling lights' } },
    { id: 'livfan', room: 'living', name: 'Living room ceiling fan', mission: 'a-ceilingfan',
      place: { fan1: { x: -1.6, z: 3.4 }, lamp1: { x: -1.6, z: 3.4, y: 2.15, kit: true }, sw1: { x: 1.5, z: 3.8, face: 'w' } },
      labels: { sw1: 'Fan', 'sw1:b': 'Fan light' } },
    { id: 'counter', room: 'kitchen', name: 'Kitchen countertop (GFCI)', mission: 'a-kettle',
      place: { gf1: { x: -4.15, z: -6, face: 's', y: 1.1 }, out1: { x: -2.95, z: -6, face: 's', y: 1.1 }, out2: { x: -2.55, z: -6, face: 's', y: 1.1 } },
      plugs: { gf1: { appl: 'toaster', x: -4.15, z: -5.72, y: 0.92 }, out1: { appl: 'coffee', x: -2.95, z: -5.74, y: 0.92 }, out2: { appl: 'kettle', x: -2.55, z: -5.72, y: 0.92 } },
      labels: {} , lesson: 'Kettle + toaster on one 20 A circuit is about 22 A: that is why kitchens get two countertop circuits.' },
    { id: 'fridge', room: 'kitchen', name: 'Refrigerator (dedicated)', mission: 'a-fridge',
      place: { out1: { x: -1.95, z: -6, face: 's', y: 1.3 } },
      plugs: { out1: { appl: 'fridge', x: -1.95, z: -5.6, y: 0 } }, defaultOn: { out1: true } },
    { id: 'micro', room: 'kitchen', name: 'Microwave (dedicated)', mission: 'a-microwave',
      place: { out1: { x: -4.5, z: -2.0, face: 'e', y: 1.1 } },
      plugs: { out1: { appl: 'microwave', x: -4.2, z: -2.0, y: 0.92, face: 'e' } } },
    { id: 'kitlight', room: 'kitchen', name: 'Kitchen light + range hood', mission: 'a-rangehood',
      place: { fan1: { x: -3.45, z: -5.72, y: 1.75, mount: 'hood' }, lamp1: { x: -3.0, z: -3.0 }, sw1: { x: -4.15, z: -0.5, face: 'n' } },
      labels: { sw1: 'Range hood fan', 'sw1:b': 'Kitchen light' } },
    { id: 'dining', room: 'dining', name: 'Dining chandelier (dimmer)', mission: 'p-dimmer-J',
      place: { lamp1: { x: 0, z: -3.25, y: 2.15, chandelier: true }, dm1: { x: 1.5, z: -2.2, face: 'w' } },
      labels: { dm1: 'Chandelier' } },
    { id: 'hall', room: 'hall', name: 'Hallway light (3-way)', mission: 'p-threeway-J',
      place: { lamp1: { x: 2.25, z: -0.5 }, sw1: { x: 3, z: 4.3, face: 'w' }, sw2: { x: 1.5, z: -5.3, face: 'e' } },
      labels: { sw1: 'Front end', sw2: 'Back end' } },
    { id: 'master', room: 'master', name: 'Main bedroom light + receptacles', mission: 'p-light2out-J',
      place: { lamp1: { x: 6, z: 2.3 }, sw1: { x: 3, z: 2.8, face: 'e' }, out1: { x: 4.3, z: -0.5, face: 's' }, out2: { x: 6.9, z: -0.5, face: 's' } },
      plugs: { out1: { appl: 'blanket', x: 5.6, z: 0.6, y: 0.62 }, out2: { appl: 'airpurifier', x: 7.0, z: -0.15, y: 0 } },
      labels: { sw1: 'Ceiling light' } },
    { id: 'ac', room: 'master', name: 'Window air conditioner (dedicated)', mission: 'a-windowac2',
      place: { out1: { x: 7.4, z: 5, face: 'n', y: 0.4 } },
      plugs: { out1: { appl: 'windowac2', x: 6, z: 4.85, y: 1.0, face: 'n' } } },
    { id: 'bed2', room: 'bed2', name: 'Kids bedroom light + desk', mission: 'a-laptop',
      place: { lamp1: { x: 4.75, z: -3.25 }, sw1: { x: 3, z: -2.8, face: 'e' }, out1: { x: 3, z: -5.3, face: 'e' }, out2: { x: 5.6, z: -6, face: 's' } },
      plugs: { out1: { appl: 'standfan', x: 3.45, z: -5.3, y: 0 }, out2: { appl: 'laptop', x: 5.4, z: -5.7, y: 0.75 } },
      labels: { sw1: 'Ceiling light' } },
    { id: 'bathfan', room: 'bath', name: 'Bathroom fan + light', mission: 'a-exhaustfan',
      place: { fan1: { x: 7.75, z: -4.6, mount: 'exhaust' }, lamp1: { x: 7.75, z: -2.4 }, sw1: { x: 7.05, z: -0.5, face: 'n' }, sw2: { x: 8.45, z: -0.5, face: 'n' } },
      labels: { sw1: 'Exhaust fan', sw2: 'Light' } },
    { id: 'bathgf', room: 'bath', name: 'Bathroom vanity (GFCI)', mission: 'a-hairdryer',
      place: { gf1: { x: 6.5, z: -2.6, face: 'e', y: 1.1 } },
      plugs: { gf1: { appl: 'hairdryer', x: 6.8, z: -2.9, y: 0.88 } } },
    { id: 'washer', room: 'laundry', name: 'Washing machine (GFCI)', mission: 'a-washer',
      place: { gf1: { x: -8.4, z: -6, face: 's', y: 1.1 } },
      plugs: { gf1: { appl: 'washer', x: -8.4, z: -5.6, y: 0 } } },
    { id: 'laundry', room: 'laundry', name: 'Laundry light + receptacle', mission: 'p-lightout-J',
      place: { lamp1: { x: -6.75, z: -4.25 }, sw1: { x: -7.6, z: -2.5, face: 'n' }, out1: { x: -4.5, z: -3.3, face: 'w' } },
      plugs: { out1: { appl: 'iron', x: -5.4, z: -3.3, y: 0.86 } },
      labels: { sw1: 'Laundry light' } },
    { id: 'garlight', room: 'garage', name: 'Garage lights (two switches)', mission: 'a-fluorescent',
      place: { lamp1: { x: -6.75, z: -0.4, tube: true }, lamp2: { x: -6.75, z: 3.0, tube: true }, sw1: { x: -4.5, z: 2.8, face: 'w' }, sw2: { x: -6.0, z: -2.5, face: 's' } },
      labels: { sw1: 'Front fixture', sw2: 'Back fixture' } },
    { id: 'opener', room: 'garage', name: 'Garage door opener (GFCI)', mission: 'a-garageopener',
      place: { gf1: { x: -6.75, z: 1.4, face: 'd', y: 2.58 } },
      plugs: { gf1: { appl: 'garageopener', x: -6.75, z: 1.9, y: 2.3 } } },
    { id: 'ev', room: 'garage', name: 'EV charging receptacle', mission: 'a-ev1',
      place: { out1: { x: -9, z: 0.4, face: 'e', y: 1.0 } },
      plugs: { out1: { appl: 'ev1', x: -8.85, z: 0.4, y: 1.0, face: 'e' } } },
    { id: 'flood', room: 'patio', name: 'Patio floodlight (3-way)', mission: 'a-halogen',
      place: { lamp1: { x: -1.0, z: -6, y: 2.35, face: 'n', mount: 'flood' }, sw1: { x: 0.8, z: -6, face: 's' }, sw2: { x: -1.5, z: -5.1, face: 'e' } },
      labels: { sw1: 'Back door', sw2: 'Kitchen side' } },
    { id: 'fountain', room: 'patio', name: 'Garden fountain (weatherproof GFCI)', mission: 'a-fountain',
      place: { gf1: { x: 1.2, z: -8.6, face: 'w', y: 0.5, post: true } },
      plugs: { gf1: { appl: 'fountain', x: 0.2, z: -8.0, y: 0 } } }
  ];
  CIRCUITS.forEach(function (c, i) { c.n = i + 1; c.plugs = c.plugs || {}; c.labels = c.labels || {}; c.defaultOn = c.defaultOn || {}; });

  // Furniture and fixtures that are not electrical (drawn by house3d.js from primitives).
  var DECOR = [
    { kind: 'sofa', x: -0.9, z: 3.6, rot: 'w' },
    { kind: 'tvstand', x: -4.25, z: 3.6, rot: 'e' },
    { kind: 'rug', x: -2.0, z: 3.4, w: 2.6, d: 1.8, color: 0x8a5a44 },
    { kind: 'coffeetable', x: -2.2, z: 3.4 },
    { kind: 'counter', x: -3.2, z: -5.7, w: 2.6, d: 0.6 },
    { kind: 'counter', x: -4.2, z: -2.0, w: 0.6, d: 1.0 },
    { kind: 'stove', x: -3.45, z: -5.7 },
    { kind: 'table', x: 0, z: -3.25, w: 1.6, d: 0.9 },
    { kind: 'bed', x: 5.6, z: 0.55, w: 1.6, d: 2.1, color: 0x5577aa },
    { kind: 'nightstand', x: 4.4, z: -0.25 },
    { kind: 'wardrobe', x: 8.65, z: 3.4, rot: 'w' },
    { kind: 'bed', x: 6.0, z: -2.6, w: 0.95, d: 1.95, color: 0xd9734a, along: 'z' },
    { kind: 'desk', x: 5.4, z: -5.7 },
    { kind: 'tub', x: 7.75, z: -5.6 },
    { kind: 'toilet', x: 8.7, z: -3.8 },
    { kind: 'vanity', x: 6.8, z: -2.6 },
    { kind: 'dryer', x: -7.6, z: -5.6 },
    { kind: 'ironboard', x: -5.4, z: -3.3 },
    { kind: 'shelf', x: -8.75, z: -1.2 },
    { kind: 'car', x: -6.6, z: 1.6 },
    { kind: 'patioset', x: -2.4, z: -7.6 },
    { kind: 'chairs', x: -1.6, z: 6.2 },
    { kind: 'plant', x: 0.2, z: 6.5 },
    { kind: 'plant', x: -3.2, z: 6.5 },
    { kind: 'plant', x: -4.1, z: -8.6 }
  ];

  /* --------------------------------- helpers ------------------------------ */
  var RMAP = {}, CMAP = {};
  ROOMS.forEach(function (r) { RMAP[r.id] = r; });
  CIRCUITS.forEach(function (c) { CMAP[c.id] = c; });
  function roomById(id) { return RMAP[id] || null; }
  function circuitById(id) { return CMAP[id] || null; }
  function circuitsIn(roomId) { return CIRCUITS.filter(function (c) { return c.room === roomId; }); }
  function r2(v) { return Math.round(v * 1000) / 1000; }
  function inRect(rect, x, z, pad) {
    pad = pad || 0;
    return x >= rect[0] - pad && x <= rect[2] + pad && z >= rect[1] - pad && z <= rect[3] + pad;
  }
  function roomAt(x, z) {
    for (var i = 0; i < ROOMS.length; i++) if (inRect(ROOMS[i].rect, x, z)) return ROOMS[i];
    return null;
  }

  /* ---------------------------------- walls ------------------------------- */
  // Walls are derived from the indoor room rectangles: every room edge is split at all
  // breakpoints on its line, shared stretches become interior walls, the rest exterior walls,
  // then doors cut gaps and windows become sill + header + glass pieces.
  function buildWalls() {
    var lines = {};
    function add(axis, c, a, b, room) {
      var key = axis + ':' + r2(c);
      (lines[key] = lines[key] || { axis: axis, c: c, edges: [] }).edges.push({ a: Math.min(a, b), b: Math.max(a, b), room: room });
    }
    ROOMS.forEach(function (r) {
      if (r.outdoor) return;
      var q = r.rect;
      add('x', q[1], q[0], q[2], r.id); add('x', q[3], q[0], q[2], r.id);
      add('z', q[0], q[1], q[3], r.id); add('z', q[2], q[1], q[3], r.id);
    });
    var out = [];
    Object.keys(lines).forEach(function (key) {
      var L = lines[key], pts = [];
      L.edges.forEach(function (e) { pts.push(e.a, e.b); });
      pts = pts.map(r2).sort(function (p, q) { return p - q; }).filter(function (p, i, arr) { return i === 0 || p !== arr[i - 1]; });
      var segs = [];
      for (var i = 0; i + 1 < pts.length; i++) {
        var a = pts[i], b = pts[i + 1], mid = (a + b) / 2;
        var rooms = L.edges.filter(function (e) { return e.a <= mid && e.b >= mid; }).map(function (e) { return e.room; });
        if (!rooms.length) continue;
        var ext = rooms.length === 1;
        var last = segs[segs.length - 1];
        if (last && last.b === a && last.ext === ext && last.rooms.join() === rooms.join()) last.b = b;
        else segs.push({ a: a, b: b, ext: ext, rooms: rooms });
      }
      segs.forEach(function (sg) {
        var cuts = [];
        DOORS.forEach(function (d) { if (d.axis === L.axis && r2(L.axis === 'x' ? d.z : d.x) === r2(L.c)) cuts.push({ a: (L.axis === 'x' ? d.x : d.z) - d.w / 2, b: (L.axis === 'x' ? d.x : d.z) + d.w / 2, kind: d.kind, id: d.id }); });
        WINDOWS.forEach(function (w) { if (w.axis === L.axis && r2(L.axis === 'x' ? w.z : w.x) === r2(L.c)) cuts.push({ a: (L.axis === 'x' ? w.x : w.z) - w.w / 2, b: (L.axis === 'x' ? w.x : w.z) + w.w / 2, kind: 'window' }); });
        cuts = cuts.filter(function (c) { return c.b > sg.a && c.a < sg.b; }).sort(function (p, q) { return p.a - q.a; });
        var pos = sg.a;
        function piece(a, b, kind, id) {
          if (b - a < 0.005) return;
          out.push({ axis: L.axis, c: L.c, a: r2(a), b: r2(b), ext: sg.ext, kind: kind, id: id || null, rooms: sg.rooms });
        }
        cuts.forEach(function (c) { piece(pos, Math.max(pos, c.a), 'wall'); piece(Math.max(pos, c.a), Math.min(sg.b, c.b), c.kind, c.id); pos = Math.min(sg.b, c.b); });
        piece(pos, sg.b, 'wall');
      });
    });
    return out;
  }
  var WALLS = buildWalls();

  // Is (x, z) on a solid wall piece (not a door or window gap)? Used to validate device mounts.
  function onSolidWall(x, z) {
    return WALLS.some(function (w) {
      if (w.kind !== 'wall') return false;
      if (w.axis === 'x') return Math.abs(z - w.c) < 0.01 && x >= w.a - 0.001 && x <= w.b + 0.001;
      return Math.abs(x - w.c) < 0.01 && z >= w.a - 0.001 && z <= w.b + 0.001;
    });
  }

  /* -------------------------- devices of a circuit ------------------------ */
  function missionOf(WS, c) { return WS && WS.missionById ? WS.missionById(c.mission) : null; }
  function devicesOf(WS, c) {
    var m = missionOf(WS, c);
    if (!m) return [];
    return m.devices.map(function (d) {
      var p = c.place[d.id] || {};
      var y = p.y != null ? p.y : d.type === 'lamp' ? 2.5 : d.type === 'fan' ? 2.35 : (d.type === 'outlet' || d.type === 'gfci') ? 0.35 : 1.2;
      return { id: d.id, type: d.type, x: p.x, z: p.z, y: y, face: p.face || null, place: p, plug: c.plugs[d.id] || null };
    });
  }
  // UI controls derived from the job's devices (so the 3D house always matches the wiring).
  function controlsOf(WS, c) {
    var out = [];
    devicesOf(WS, c).forEach(function (d) {
      var lb = c.labels[d.id];
      if (d.type === 'switch' || d.type === 'switch3' || d.type === 'switch4') out.push({ kind: 'toggle', key: d.id, dev: d.id, label: lb || (d.type === 'switch' ? 'Switch' : d.type === 'switch3' ? '3-way switch' : '4-way switch') });
      else if (d.type === 'switch2') {
        out.push({ kind: 'toggle', key: d.id, dev: d.id, label: c.labels[d.id] || 'Switch A' });
        out.push({ kind: 'toggle', key: d.id + ':b', dev: d.id, label: c.labels[d.id + ':b'] || 'Switch B' });
      } else if (d.type === 'dimmer') {
        out.push({ kind: 'toggle', key: d.id, dev: d.id, label: lb || 'Dimmer' });
        out.push({ kind: 'dim', key: d.id + ':dim', dev: d.id, label: 'Brightness' });
      }
      if (d.type === 'gfci') out.push({ kind: 'gfci', key: d.id + ':trip', dev: d.id, label: 'GFCI' });
      if (d.plug) out.push({ kind: 'appl', key: d.id, dev: d.id, appl: d.plug.appl, label: d.plug.appl });
    });
    return out;
  }

  /* ---------------------------- live house model -------------------------- */
  // Seconds of sustained overload before a breaker trips (sped up from real minutes).
  function tripDelay(ratio) {
    if (!(ratio > 1.0005)) return Infinity;
    if (ratio >= 5) return 0;            // magnetic (instant) trip
    if (ratio >= 2) return 1.2;
    if (ratio >= 1.5) return 3;
    if (ratio >= 1.25) return 5;
    return 8;
  }

  function freshState() {
    return { done: {}, sw: {}, on: {}, tripped: {}, main: true, night: true, wires: false, room: 'living', preview: false, kwh: 0 };
  }
  function normalizeState(s) {
    var f = freshState();
    if (!s || typeof s !== 'object') return f;
    Object.keys(f).forEach(function (k) {
      if (s[k] == null || typeof s[k] !== typeof f[k]) s[k] = f[k];
    });
    if (!RMAP[s.room]) s.room = 'living';
    return s;
  }

  function create(opts) {
    var WS = opts.workshop, A = opts.appliances;
    var st = normalizeState(opts.state);
    var over = {}, mainOver = 0, last = null, flash = {};
    var solCache = {};
    function sol(c) {
      if (solCache[c.id]) return solCache[c.id];
      var m = missionOf(WS, c);
      return (solCache[c.id] = m ? m.solution.map(function (s) { return { a: s[0], b: s[1], color: s[2] }; }) : []);
    }
    function isDone(cid) { return (st.done[cid] | 0) > 0; }
    function isLive(cid) { return isDone(cid) || !!st.preview; }
    function swOf(cid) { return st.sw[cid] || (st.sw[cid] = {}); }
    function onOf(cid) {
      if (!st.on[cid]) {
        var c = CMAP[cid]; st.on[cid] = {};
        Object.keys(c.defaultOn).forEach(function (k) { st.on[cid][k] = !!c.defaultOn[k]; });
      }
      return st.on[cid];
    }

    function solveCircuit(c) {
      var m = missionOf(WS, c);
      var res = { id: c.id, n: c.n, live: isLive(c.id), done: isDone(c.id), tripped: !!st.tripped[c.id], breaker: m ? m.breaker : 15,
        amps: 0, watts: 0, lamps: {}, plugs: {}, gfci: {}, ratio: 0, tripIn: null };
      if (!m || !res.live) return res;
      var plug = {}, on = onOf(c.id);
      Object.keys(c.plugs).forEach(function (dev) { if (on[dev]) plug[dev] = c.plugs[dev].appl; });
      var sim = WS.simulate(c.mission, { wires: sol(c), power: !!st.main, tripped: !!st.tripped[c.id], sw: swOf(c.id), plug: plug, tester: {} }, { breaker: m.breaker * 5 });
      // An open switch is a very large resistance in the MNA model: drop the nano-amp leakage.
      function clean(v, eps) { return v > eps ? v : 0; }
      res.amps = clean(sim.totalAmps || 0, 1e-3);
      Object.keys(sim.lamps).forEach(function (id) {
        var L = sim.lamps[id], w = clean(L.watts, 0.05);
        res.lamps[id] = { level: w ? L.level : 0, watts: w, on: L.on, lit: L.level > 0.08 };
        res.watts += w;
      });
      Object.keys(sim.plugs).forEach(function (id) { var P = sim.plugs[id], w = clean(P.watts, 0.05); res.plugs[id] = { appl: P.appl.id, running: P.running, watts: w, amps: clean(P.amps, 1e-3) }; res.watts += w; });
      Object.keys(sim.gfci || {}).forEach(function (id) { res.gfci[id] = { tripped: sim.gfci[id].tripped, closed: sim.gfci[id].closed }; });
      if (sim.tripped) { res.amps = sim.faultAmps; res.magnetic = true; }
      res.ratio = res.amps / res.breaker;
      var d = tripDelay(res.ratio);
      res.tripIn = isFinite(d) ? Math.max(0, d - (over[c.id] || 0)) : null;
      return res;
    }

    function solve() {
      var out = { circuits: {}, amps: 0, watts: 0, live: 0, done: 0, total: CIRCUITS.length, main: !!st.main, mainAmps: MAIN_AMPS };
      CIRCUITS.forEach(function (c) {
        var r = solveCircuit(c);
        out.circuits[c.id] = r;
        out.amps += r.tripped ? 0 : r.amps;
        out.watts += r.tripped ? 0 : r.watts;
        if (r.live) out.live++;
        if (r.done) out.done++;
      });
      out.mainRatio = out.amps / MAIN_AMPS;
      out.mainTripIn = isFinite(tripDelay(out.mainRatio)) ? Math.max(0, tripDelay(out.mainRatio) * 2 - mainOver) : null;
      last = out;
      return out;
    }

    // Advance overload timers. Returns events such as { type: 'trip', id } for the UI.
    function tick(dt) {
      if (!last) solve();
      var events = [];
      CIRCUITS.forEach(function (c) {
        var r = last.circuits[c.id];
        if (!r.live || r.tripped || !(r.ratio > 1.0005)) { over[c.id] = Math.max(0, (over[c.id] || 0) - dt * 2); return; }
        over[c.id] = (over[c.id] || 0) + dt;
        if (over[c.id] >= tripDelay(r.ratio)) {
          st.tripped[c.id] = true; over[c.id] = 0;
          events.push({ type: 'trip', id: c.id, amps: r.amps, breaker: r.breaker });
        }
      });
      if (st.main && last.mainRatio > 1.0005) {
        mainOver += dt;
        if (mainOver >= tripDelay(last.mainRatio) * 2) { st.main = false; mainOver = 0; events.push({ type: 'main', amps: last.amps }); }
      } else mainOver = Math.max(0, mainOver - dt * 2);
      if (last.watts > 0 && st.main) st.kwh += last.watts * dt / 3600000;
      if (events.length) solve();
      return events;
    }
    function overloaded() {
      if (!last) return false;
      if (last.mainRatio > 1.0005) return true;
      return CIRCUITS.some(function (c) { var r = last.circuits[c.id]; return r.live && !r.tripped && r.ratio > 1.0005; });
    }

    var api = {
      state: st,
      solve: solve,
      tick: tick,
      overloaded: overloaded,
      last: function () { return last || solve(); },
      isDone: isDone,
      isLive: isLive,
      markDone: function (cid, stars) { if ((stars | 0) > (st.done[cid] | 0)) st.done[cid] = stars | 0; flash[cid] = 1; solve(); },
      takeFlash: function () { var f = Object.keys(flash); flash = {}; return f; },
      switchOn: function (cid, key) { return !!swOf(cid)[key]; },
      dimLevel: function (cid, dev) { var v = swOf(cid)[dev + ':dim']; return typeof v === 'number' ? v : 1; },
      applOn: function (cid, dev) { return !!onOf(cid)[dev]; },
      toggle: function (cid, key) { var s = swOf(cid); s[key] = !s[key]; solve(); return s[key]; },
      setDim: function (cid, dev, v) { var s = swOf(cid); s[dev + ':dim'] = Math.max(0.1, Math.min(1, +v || 1)); solve(); },
      toggleAppl: function (cid, dev) { var o = onOf(cid); o[dev] = !o[dev]; solve(); return o[dev]; },
      gfciTest: function (cid, dev) { swOf(cid)[dev + ':trip'] = true; solve(); },
      gfciReset: function (cid, dev) { swOf(cid)[dev + ':trip'] = false; solve(); },
      resetBreaker: function (cid) { st.tripped[cid] = false; over[cid] = 0; solve(); },
      setBreaker: function (cid, on) { st.tripped[cid] = !on; over[cid] = 0; solve(); },
      setMain: function (on) { st.main = !!on; mainOver = 0; solve(); },
      setPreview: function (on) { st.preview = !!on; solve(); },
      // Turn every light in the house on/off (only circuits that are live).
      allLights: function (on) {
        on = !!on;
        CIRCUITS.forEach(function (c) {
          if (!isLive(c.id)) return;
          controlsOf(WS, c).forEach(function (k) {
            if (k.kind !== 'toggle') return;
            var lab = (k.label || '').toLowerCase();
            if (/fan/.test(lab) && !/light/.test(lab)) return;
            swOf(c.id)[k.key] = on;
          });
          // 3-way / 4-way: a light can be ON with both switches "down"; flip one traveller
          // switch if the lamp did not end up where we want it.
          var s3 = devicesOf(WS, c).filter(function (d) { return d.type === 'switch3'; });
          if (s3.length) {
            var sim = solveCircuit(c);
            var wrong = Object.keys(sim.lamps).some(function (id) { return sim.lamps[id].lit !== on; });
            if (wrong) swOf(c.id)[s3[0].id] = !swOf(c.id)[s3[0].id];
          }
        });
        solve();
      },
      roomStatus: function (roomId) {
        var cs = circuitsIn(roomId), done = cs.filter(function (c) { return isDone(c.id); }).length;
        return { total: cs.length, done: done, lit: cs.length > 0 && done === cs.length };
      },
      summary: function () {
        var done = CIRCUITS.filter(function (c) { return isDone(c.id); }).length;
        var rooms = ROOMS.filter(function (r) { return api.roomStatus(r.id).lit; }).length;
        return { done: done, total: CIRCUITS.length, rooms: rooms, roomsTotal: ROOMS.length, stars: CIRCUITS.reduce(function (s, c) { return s + (st.done[c.id] | 0); }, 0) };
      }
    };
    solve();
    return api;
  }

  return {
    WALL_H: WALL_H, MAIN_AMPS: MAIN_AMPS, ROOMS: ROOMS, DOORS: DOORS, WINDOWS: WINDOWS, WALLS: WALLS, PANEL: PANEL,
    CIRCUITS: CIRCUITS, DECOR: DECOR,
    roomById: roomById, circuitById: circuitById, circuitsIn: circuitsIn, roomAt: roomAt, inRect: inRect,
    onSolidWall: onSolidWall, devicesOf: devicesOf, controlsOf: controlsOf, tripDelay: tripDelay,
    freshState: freshState, normalizeState: normalizeState, create: create
  };
});
