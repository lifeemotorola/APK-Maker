#!/usr/bin/env node
/* ============================================================================
 * test_ui.cjs — Zero-dependency runtime UI & DOM integration test for ElecSim.
 *
 * Executes icons.js + engine.js + app.js inside a lightweight DOM VM and
 * exercises every screen, all 34 lessons (27 live MNA simulations), quizzes,
 * Sandbox presets + controls + part placement + inspector, Guide chapters,
 * 34-question Final Exam, Certificate, Settings, Theme toggle, and back-nav.
 * ==========================================================================*/
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WEB = __dirname;
const DATA_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(WEB, 'data');

/* ------------------------- minimal DOM harness ------------------------- */
function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&middot;/g, '.')
    .replace(/&times;/g, 'x');
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

class MiniElement {
  constructor(tag, ownerDoc) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.ownerDocument = ownerDoc;
    this.parentNode = null;
    this.children = [];
    this.attributes = Object.create(null);
    this.dataset = Object.create(null);
    this.style = Object.create(null);
    this.listeners = Object.create(null);
    this._text = '';
    this._value = undefined;
    this.disabled = false;
    this.scrollLeft = 0;
    this.scrollTop = 0;
    const self = this;
    this.classList = {
      _set() {
        const raw = self.attributes.class || '';
        return new Set(raw.split(/\s+/).filter(Boolean));
      },
      _sync(st) {
        self.attributes.class = Array.from(st).join(' ');
      },
      add() {
        const st = this._set();
        for (const a of arguments) if (a) st.add(a);
        this._sync(st);
      },
      remove() {
        const st = this._set();
        for (const a of arguments) st.delete(a);
        this._sync(st);
      },
      contains(c) { return this._set().has(c); },
      toggle(c) {
        const st = this._set();
        if (st.has(c)) { st.delete(c); this._sync(st); return false; }
        st.add(c); this._sync(st); return true;
      }
    };
  }

  get id() { return this.attributes.id || ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return this.attributes.class || ''; }
  set className(v) { this.setAttribute('class', v); }
  get value() {
    if (this._value !== undefined) return this._value;
    return this.attributes.value !== undefined ? this.attributes.value : '';
  }
  set value(v) { this._value = String(v); }

  setAttribute(k, v) {
    const key = String(k);
    const val = String(v);
    this.attributes[key] = val;
    if (key.startsWith('data-')) {
      const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = val;
    }
    if (key === 'style') {
      for (const pair of val.split(';')) {
        const idx = pair.indexOf(':');
        if (idx > 0) {
          const pk = pair.slice(0, idx).trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.style[pk] = pair.slice(idx + 1).trim();
        }
      }
    }
    if (key === 'disabled') this.disabled = true;
  }
  getAttribute(k) {
    return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null;
  }
  hasAttribute(k) {
    return Object.prototype.hasOwnProperty.call(this.attributes, k);
  }
  removeAttribute(k) {
    delete this.attributes[k];
    if (k === 'disabled') this.disabled = false;
  }

  appendChild(child) {
    if (!child) return child;
    if (child.parentNode) {
      const idx = child.parentNode.children.indexOf(child);
      if (idx >= 0) child.parentNode.children.splice(idx, 1);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }

  get textContent() {
    if (!this.children.length) return this._text;
    return this._text + this.children.map(c => c.textContent).join('');
  }
  set textContent(v) {
    this.children = [];
    this._text = String(v == null ? '' : v);
  }

  get innerHTML() {
    if (!this.children.length) return this._text;
    return this.children.map(c => c.outerHTML).join('');
  }
  set innerHTML(html) {
    this.children = [];
    this._text = '';
    parseHTMLInto(String(html == null ? '' : html), this, this.ownerDocument);
  }
  get outerHTML() {
    const tag = this.tagName.toLowerCase();
    if (tag === '#text') return this._text;
    const attrs = Object.keys(this.attributes).map(k => `${k}="${this.attributes[k]}"`).join(' ');
    const open = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
    if (VOID_TAGS.has(tag)) return open;
    return `${open}${this.innerHTML}</${tag}>`;
  }

  addEventListener(type, fn) {
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  }
  dispatchEvent(ev) {
    ev.target = ev.target || this;
    if (!ev.preventDefault) ev.preventDefault = function () {};
    const list = this.listeners[ev.type] || [];
    for (const fn of list) fn.call(this, ev);
    const prop = 'on' + ev.type;
    if (typeof this[prop] === 'function') this[prop].call(this, ev);
  }
  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: 'click' });
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 360, height: 240, right: 360, bottom: 240 };
  }
  getContext() {
    return {
      setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
      arc() {}, fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, fillText() {},
      save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, closePath() {},
      setLineDash() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; }
    };
  }

  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  querySelectorAll(sel) {
    const groups = String(sel).split(',').map(s => s.trim()).filter(Boolean);
    const out = [];
    const seen = new Set();
    for (const g of groups) {
      const tokens = g.split(/\s+/).filter(Boolean);
      const matches = findChain(this, tokens, 0);
      for (const m of matches) {
        if (!seen.has(m)) { seen.add(m); out.push(m); }
      }
    }
    return out;
  }
}

function findChain(root, tokens, idx) {
  const tok = tokens[idx];
  const descendants = [];
  (function walk(node) {
    for (const ch of node.children) {
      if (ch.tagName !== '#TEXT') {
        if (matchesSimple(ch, tok)) descendants.push(ch);
        walk(ch);
      }
    }
  })(root);
  if (idx === tokens.length - 1) return descendants;
  const res = [];
  for (const d of descendants) {
    for (const r of findChain(d, tokens, idx + 1)) res.push(r);
  }
  return res;
}

function matchesSimple(el, sel) {
  let rest = sel;
  const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/g);
  if (idMatch) {
    for (const m of idMatch) {
      if (el.id !== m.slice(1)) return false;
      rest = rest.replace(m, '');
    }
  }
  const attrRe = /\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g;
  let am;
  while ((am = attrRe.exec(rest)) !== null) {
    if (!el.hasAttribute(am[1])) return false;
    if (am[2] !== undefined && el.getAttribute(am[1]) !== am[2]) return false;
  }
  rest = rest.replace(attrRe, '');
  const clsMatch = rest.match(/\.([a-zA-Z0-9_-]+)/g);
  if (clsMatch) {
    for (const m of clsMatch) {
      if (!el.classList.contains(m.slice(1))) return false;
      rest = rest.replace(m, '');
    }
  }
  return true;
}

function parseHTMLInto(html, rootEl, doc) {
  const stack = [rootEl];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:_-]+)\s*>|<([a-zA-Z0-9:_-]+)((?:\s+[a-zA-Z0-9:_-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[1]) {
      const closeTag = m[1].toUpperCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === closeTag) { stack.length = i; break; }
      }
    } else if (m[2]) {
      const tag = m[2];
      const attrStr = m[3] || '';
      const selfClose = !!m[4] || VOID_TAGS.has(tag.toLowerCase());
      const el = new MiniElement(tag, doc);
      const attrRe = /([a-zA-Z0-9:_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const val = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
        el.setAttribute(am[1], decodeEntities(val));
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose) stack.push(el);
    } else if (m[5]) {
      const txt = new MiniElement('#text', doc);
      txt._text = decodeEntities(m[5]);
      stack[stack.length - 1].appendChild(txt);
    }
  }
}

/* ------------------------ boot ElecSim in VM --------------------------- */
async function runSuite() {
  const doc = {
    documentElement: new MiniElement('html', null),
    body: null,
    createElement(t) { return new MiniElement(t, doc); },
    querySelector(s) { return doc.documentElement.querySelector(s); },
    querySelectorAll(s) { return doc.documentElement.querySelectorAll(s); },
    getElementById(id) { return doc.documentElement.querySelector('#' + id); }
  };
  doc.documentElement.ownerDocument = doc;
  const indexHTML = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const bodyInner = (indexHTML.match(/<body[^>]*>([\s\S]*?)<\/body>/i) || [null, ''])[1]
    .replace(/<script[\s\S]*?<\/script>/gi, '');
  doc.body = new MiniElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.body.innerHTML = bodyInner;

  const store = new Map();
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
  };

  const topicsJSON = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'topics.json'), 'utf8'));
  const guideJSON = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'guide.json'), 'utf8'));

  const runtimeErrors = [];
  const win = {
    document: doc,
    localStorage,
    devicePixelRatio: 1,
    scrollTo() {},
    print() { win._printed = true; },
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    setTimeout(fn) { return 1; },
    clearTimeout() {},
    _intervals: [],
    setInterval(fn) { win._intervals.push(fn); return win._intervals.length; },
    clearInterval(id) { win._intervals[id - 1] = null; },
    addEventListener(type, fn) { (win._listeners[type] = win._listeners[type] || []).push(fn); },
    _listeners: Object.create(null),
    fetch(url) {
      if (url.endsWith('/data/topics.json')) return Promise.resolve({ json: () => Promise.resolve(topicsJSON) });
      if (url.endsWith('/data/guide.json')) return Promise.resolve({ json: () => Promise.resolve(guideJSON) });
      return Promise.reject(new Error('Unexpected fetch: ' + url));
    },
    console: {
      log: console.log,
      warn: console.warn,
      error() { runtimeErrors.push(Array.from(arguments).map(String).join(' ')); }
    }
  };
  const ctx = vm.createContext(Object.assign({
    Math, Date, Promise, JSON, Object, Array, String, Number, Boolean, RegExp, Error, TypeError,
    parseFloat, parseInt, isNaN, isFinite
  }, win));
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.self = ctx;

  const bridgeCalls = { haptics: 0, copies: 0, shares: 0 };
  ctx.Android = {
    printPage() { win._printed = true; },
    haptic() { bridgeCalls.haptics++; },
    copyText() { bridgeCalls.copies++; },
    shareText() { bridgeCalls.shares++; }
  };
  const updCalls = [];
  let updAuto = true;
  ctx.ElecUpdater = {
    info() { return JSON.stringify({ bridge: true, code: 1600000, name: '2.5', commit: 'abcdef1234567', auto: updAuto, lastCheck: 0, canInstall: true }); },
    check(force) { updCalls.push('check:' + force); },
    download() { updCalls.push('download'); },
    install() { updCalls.push('install'); },
    setAuto(on) { updAuto = on; updCalls.push('auto:' + on); }
  };

  vm.runInContext(fs.readFileSync(path.join(WEB, 'icons.js'), 'utf8'), ctx, { filename: 'icons.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'engine.js'), 'utf8'), ctx, { filename: 'engine.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'appliances.js'), 'utf8'), ctx, { filename: 'appliances.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'energy.js'), 'utf8'), ctx, { filename: 'energy.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'gym.js'), 'utf8'), ctx, { filename: 'gym.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'tools.js'), 'utf8'), ctx, { filename: 'tools.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'workshop.js'), 'utf8'), ctx, { filename: 'workshop.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'practice.js'), 'utf8'), ctx, { filename: 'practice.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'wclass.js'), 'utf8'), ctx, { filename: 'wclass.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'app.js'), 'utf8'), ctx, { filename: 'app.js' });

  // Flush boot promises
  for (let i = 0; i < 8; i++) await Promise.resolve();

  const app = doc.getElementById('app');
  assert.strictEqual(runtimeErrors.length, 0, 'boot errors: ' + runtimeErrors.join('; '));
  assert.ok(app.querySelector('.hero'), 'Home hero rendered on boot');

  // Verify all 15 real-world studio hardware images exist on disk and render on Home
  const expectedImgs = [
    'breaker', 'breaker_off', 'switch', 'lamp', 'lamp_on', 'outlet', 'battery',
    'resistor', 'capacitor', 'inductor', 'diode', 'led', 'led_on', 'multimeter', 'ground'
  ];
  for (const name of expectedImgs) {
    const imgPath = path.join(WEB, 'img', 'parts', name + '.jpg');
    assert.ok(fs.existsSync(imgPath) && fs.statSync(imgPath).size > 1024, `Studio image ${name}.jpg exists and non-empty`);
  }
  const hwCards = app.querySelectorAll('.hw-card');
  assert.strictEqual(hwCards.length, 12, 'All 12 real-world hardware bench cards rendered on Home');

  // Clicking first hardware card (Ceiling Lamp & Bulb) launches Sandbox with House wiring preset
  hwCards[0].click();
  assert.ok(app.querySelector('#sb-host .sim-wrap'), 'Sandbox simulator mounted from hardware card');
  assert.ok(app.querySelector('#sb-host image'), 'Real-world <image> tiles rendered inside circuit SVG');
  assert.ok(app.querySelector('#sb-ro .readouts'), 'Sandbox readouts rendered immediately without TypeError');
  assert.ok(app.querySelector('#sb-ro .ro-thumb'), 'Real-world thumbnails rendered inside readouts');
  assert.ok(app.querySelector('#sb-ctl .ctrl'), 'Sandbox live controls rendered');

  // Verify real-time bulb ON -> OFF -> ON transitions via quick switch toggle and slider dimming
  let svgLit = app.querySelector('#sb-host .part-lit[data-lit-id="lmp"]');
  let stageLit = app.querySelector('#sb-host [data-stage-lit="lmp"]');
  let stageBadge = app.querySelector('#sb-host [data-stage-badge="lmp"]');
  assert.ok(svgLit && stageLit && stageBadge, 'Real-time bulb overlay & live-stage spotlight rendered');
  assert.strictEqual(parseFloat(svgLit.getAttribute('opacity')), 1, 'Bulb starts at full brightness (1.0) on 120V AC');
  assert.strictEqual(parseFloat(stageLit.style.opacity), 1, 'Live-stage bulb starts glowing (opacity 1.0)');
  assert.strictEqual(stageBadge.textContent, 'Bulb ON', 'Live-stage badge indicates Bulb ON');

  // Toggle wall switch OFF via live-stage quick button -> bulb turns OFF immediately in real time
  const quickSw = app.querySelector('#sb-host [data-quick-sw="sw"]');
  assert.ok(quickSw, 'Quick switch button rendered next to real-time bulb');
  quickSw.click();
  svgLit = app.querySelector('#sb-host .part-lit[data-lit-id="lmp"]');
  stageLit = app.querySelector('#sb-host [data-stage-lit="lmp"]');
  stageBadge = app.querySelector('#sb-host [data-stage-badge="lmp"]');
  assert.strictEqual(parseFloat(svgLit.getAttribute('opacity')), 0, 'Bulb turns OFF (opacity 0) immediately when switch opens');
  assert.strictEqual(parseFloat(stageLit.style.opacity), 0, 'Live-stage bulb turns OFF (opacity 0)');
  assert.strictEqual(stageBadge.textContent, 'Bulb OFF', 'Live-stage badge indicates Bulb OFF');

  // Toggle wall switch back ON -> bulb lights back up immediately in real time
  app.querySelector('#sb-host [data-quick-sw="sw"]').click();
  assert.strictEqual(parseFloat(app.querySelector('#sb-host .part-lit[data-lit-id="lmp"]').getAttribute('opacity')), 1, 'Bulb turns back ON in real time');

  // Dimming AC supply voltage smoothly dims bulb brightness in real time
  const acSlider = app.querySelector('#sb-ctl .ctl-range[data-id="ac"]');
  acSlider.value = '40';
  acSlider.dispatchEvent({ type: 'input' });
  const dimmedOp = parseFloat(app.querySelector('#sb-host .part-lit[data-lit-id="lmp"]').getAttribute('opacity'));
  assert.ok(dimmedOp > 0.25 && dimmedOp < 0.85, `Bulb dims smoothly in real time at 40V (opacity=${dimmedOp})`);
  acSlider.value = '120';
  acSlider.dispatchEvent({ type: 'input' });

  // Test MCB overload trip in House wiring (120V / 5 Ohm = 24A > 16A) -> trips breaker & extinguishes bulb!
  const lampSlider = app.querySelector('#sb-ctl .ctl-range[data-id="lmp"]');
  assert.ok(lampSlider, 'House wiring ceiling lamp slider exists');
  lampSlider.value = '5';
  lampSlider.dispatchEvent({ type: 'input' });
  assert.ok(app.querySelector('#sb-ro .trip-banner'), 'MCB breaker overload trip banner rendered');
  assert.strictEqual(parseFloat(app.querySelector('#sb-host .part-lit[data-lit-id="lmp"]').getAttribute('opacity')), 0, 'Tripped MCB automatically turns bulb OFF');
  assert.ok(app.querySelector('#sb-host').innerHTML.includes('/img/parts/breaker_off.jpg'), 'Tripped MCB switches to breaker_off.jpg');

  // Toggle Schematic <-> Real world view
  app.querySelector('.view-seg button[data-v="schematic"]').click();
  assert.strictEqual(app.querySelector('#sb-host image'), null, 'Schematic mode uses vector symbols');
  app.querySelector('.view-seg button[data-v="real"]').click();
  assert.ok(app.querySelector('#sb-host image'), 'Real-world mode restores studio hardware images');

  // Test Live Two-Probe Multimeter mode
  app.querySelector('[data-preset="house"]').click();
  const probeBtn = app.querySelector('#sim-probe-btn');
  assert.ok(probeBtn, 'Probe multimeter button exists in simulator header');
  probeBtn.click();
  assert.ok(app.querySelector('#probe-lcd'), 'Live multimeter LCD bar opens in Probe mode');
  assert.ok(app.querySelector('#probe-lcd').textContent.includes('120'), 'Multimeter LCD reads 120V AC');
  app.querySelector('#probe-swap').click();
  app.querySelector('.sim-stage').dispatchEvent({ type: 'pointerdown', clientX: 120, clientY: 50 });
  probeBtn.click(); // exit probe mode so editable stage placement works below
  assert.strictEqual(app.querySelector('#probe-lcd'), null, 'Probe bar closes cleanly');

  for (const preset of ['house', 'duallamp', 'lamp', 'parallel', 'led', 'bridge', 'rlc']) {
    const pb = app.querySelector(`[data-preset="${preset}"]`);
    assert.ok(pb, `Preset button ${preset} exists`);
    pb.click();
    assert.ok(app.querySelector('#sb-ro .readouts'), `Preset ${preset} rendered readouts`);
    if (preset === 'duallamp') {
      assert.strictEqual(app.querySelectorAll('#sb-host .live-item').length, 2, 'Dual lamps preset renders 2 independent real-time bulbs');
    }
    const slider = app.querySelector('#sb-ctl .ctl-range');
    if (slider) {
      slider.value = '12';
      slider.dispatchEvent({ type: 'input' });
    }
    const freq = app.querySelector('#ctl-freq');
    if (freq) {
      freq.value = '120';
      freq.dispatchEvent({ type: 'input' });
    }
    const swOpen = app.querySelector('#sb-ctl .toggle button[data-s="open"]');
    if (swOpen) swOpen.click();
    const flip = app.querySelector('#sb-ctl .ctl-flip');
    if (flip) flip.click();
  }

  // Place component in Sandbox + exercise inspector (with studio thumbnail) + Undo/Redo + Saved slots + JSON Export/Import
  app.querySelector('.sim-tools .tool[data-tool="battery"]').click();
  app.querySelector('.sim-stage').dispatchEvent({ type: 'pointerdown', clientX: 72, clientY: 242 });
  const insp = doc.body.querySelector('.inspector');
  assert.ok(insp, 'Inspector opened on placed battery');
  assert.ok(insp.querySelector('.insp-thumb'), 'Inspector displays real-world hardware thumbnail');
  insp.querySelector('#insp-val').value = '15';
  insp.querySelector('#insp-val').dispatchEvent({ type: 'input' });
  insp.querySelector('#insp-rot').click();
  insp.querySelector('#insp-flip').click();
  insp.querySelector('#insp-del').click();
  assert.strictEqual(doc.body.querySelector('.inspector'), null, 'Inspector closed after delete');

  assert.ok(!app.querySelector('#sb-undo').disabled, 'Undo enabled after circuit edits');
  app.querySelector('#sb-undo').click();
  assert.ok(!app.querySelector('#sb-redo').disabled, 'Redo enabled after Undo');
  app.querySelector('#sb-redo').click();

  const slotName = app.querySelector('#sb-slot-name');
  slotName.value = 'Test Rig 1';
  app.querySelector('#sb-slot-add').click();
  assert.ok(app.querySelector('[data-slot-load="0"]'), 'Named circuit saved to library');
  app.querySelector('[data-slot-load="0"]').click();
  app.querySelector('[data-slot-share="0"]').click();
  assert.ok(bridgeCalls.shares >= 1, 'Android share bridge invoked');

  app.querySelector('#sb-io-toggle').click();
  assert.ok(app.querySelector('#sb-json-txt'), 'JSON Export/Import drawer opened');
  app.querySelector('#sb-json-copy').click();
  assert.ok(bridgeCalls.copies >= 1, 'Android clipboard bridge invoked');
  app.querySelector('#sb-json-load').click();

  app.querySelector('#sb-save').click();
  app.querySelector('#sb-clear').click();
  app.querySelector('#sb-reset').click();

  // Test Electrician's Toolkit Hub (all 5 calculators) + Fault-Finding Lab (all 6 challenges)
  app.querySelector('.navbar [data-go="tools"]').click();
  assert.ok(app.querySelector('#res-val-out').textContent.includes('4.70 kΩ'), '4-Band decoder defaults to 4.70 kOhm');
  app.querySelector('[data-bm="5"]').click();
  assert.ok(app.querySelector('#res-val-out').textContent.includes('1.00 kΩ'), '5-Band decoder computes 1.00 kOhm');
  app.querySelector('[data-tool-tab="ohm"]').click();
  assert.ok(app.querySelector('#ohm-out').textContent.includes('144.00 W'), 'Ohm/Power solver computes 144 W for 120V / 100 Ohm');
  app.querySelector('[data-tool-tab="wire"]').click();
  assert.ok(app.querySelector('#wd-out').textContent.includes('Voltage Drop'), 'Wire Gauge & Voltage Drop calculator rendered');
  app.querySelector('[data-tool-tab="led"]').click();
  app.querySelector('[data-vf="3.2"]').click();
  assert.ok(app.querySelector('#ld-out').textContent.includes('E12 standard'), 'LED E12 series resistor sizer rendered');
  app.querySelector('[data-tool-tab="energy"]').click();
  assert.ok(app.querySelector('#en-out').textContent.includes('Battery Backup'), 'kWh & Battery Backup calculator rendered');

  // Open Live Fault-Finding Lab and verify all 6 challenges + solve Fault 2, 3, 4, 6 live!
  app.querySelector('#tools-go-labs').click();
  assert.strictEqual(app.querySelectorAll('[data-lab-id]').length, 6, 'All 6 Fault-Finding Lab challenges listed');

  // Solve Fault 2 (lab_trip: raise lamp from 4 Ohm -> 100 Ohm)
  app.querySelector('[data-lab-id="lab_trip"]').click();
  assert.strictEqual(app.querySelector('.lab-banner.ok'), null, 'Fault 2 starts unsolved (MCB tripped)');
  app.querySelector('#lab-hint-btn').click();
  const f2Slider = app.querySelector('#lab-ctl .ctl-range[data-id="lmp"]');
  f2Slider.value = '100';
  f2Slider.dispatchEvent({ type: 'input' });
  assert.ok(app.querySelector('.lab-banner.ok'), 'Fault 2 solved in real time once overload cleared');

  // Solve Fault 3 (lab_led: flip battery polarity + set resistor to 390 Ohm)
  app.querySelector('#lab-next-btn').click();
  app.querySelector('#lab-ctl .ctl-flip').click();
  const f3Res = app.querySelector('#lab-ctl .ctl-range[data-id="r"]');
  f3Res.value = '390';
  f3Res.dispatchEvent({ type: 'input' });
  assert.ok(app.querySelector('.lab-banner.ok'), 'Fault 3 (reversed LED) solved in real time');

  // Solve Fault 4 (lab_splice: lower corroded joint from 1200 Ohm -> 2 Ohm)
  app.querySelector('#lab-next-btn').click();
  const f4Res = app.querySelector('#lab-ctl .ctl-range[data-id="bad_joint"]');
  f4Res.value = '2';
  f4Res.dispatchEvent({ type: 'input' });
  assert.ok(app.querySelector('.lab-banner.ok'), 'Fault 4 (corroded splice) solved in real time');

  // Solve Fault 6 (lab_rlc: sweep AC frequency to 335 Hz resonance!)
  app.querySelector('.navbar [data-go="tools"]').click();
  app.querySelector('#tools-go-labs').click();
  app.querySelector('[data-lab-id="lab_rlc"]').click();
  const f6Freq = app.querySelector('#ctl-freq');
  f6Freq.value = '335';
  f6Freq.dispatchEvent({ type: 'input' });
  assert.ok(app.querySelector('.lab-banner.ok'), 'Fault 6 (AC RLC resonance) solved at 335 Hz');
  assert.ok(bridgeCalls.haptics >= 1, 'Android haptic vibration bridge invoked during interactions');

  // Hands-on Wiring Workshop: wire Job 1 screw by screw, power it, flip the switch, inspect.
  app.querySelector('.navbar [data-go="workshop"]').click();
  const WSAPI = ctx.ElecWorkshop;
  assert.strictEqual(app.querySelectorAll('[data-wjob]').length, WSAPI.MISSIONS.length, 'All wiring jobs listed');
  assert.ok(app.querySelectorAll('.ws-mat img').length >= 6, 'Materials shelf shows real hardware photos');
  app.querySelector('[data-wjob="w1"]').click();
  assert.strictEqual(app.querySelector('.ws-board'), null, 'Switch job locked until lamp job or its lesson is done');

  // ---- Wiring Class: guided step-by-step lessons
  const WC = ctx.ElecWiringClass;
  app.querySelector('#ws-open-class').click();
  assert.strictEqual(app.querySelectorAll('[data-wlesson]').length, WC.LESSONS.length, 'All wiring class lessons listed');
  function answerQuiz(lesson) {
    const q0 = lesson.quiz[0];
    app.querySelector(`.wl-opt[data-wq="0"][data-wo="${(q0.a + 1) % q0.o.length}"]`).click();
    assert.ok(app.querySelector('#wl-quiz .wl-why.bad'), lesson.id + ' wrong answer explained');
    lesson.quiz.forEach((q, qi) => app.querySelector(`.wl-opt[data-wq="${qi}"][data-wo="${q.a}"]`).click());
  }
  function guidedWire(lessonId) {
    const L = WC.lessonById(lessonId), m = WSAPI_.missionById(L.mission);
    assert.ok(app.querySelector('#wl-board .ws-board'), lessonId + ' guided board mounted');
    assert.ok(app.querySelector('#ws-status').textContent.includes('Step 1 of ' + m.solution.length), lessonId + ' step 1 shown');
    assert.ok(app.querySelector('#ws-status .ws-why'), lessonId + ' step explains why');
    app.querySelector('[data-term="panel.gb4"]').click();
    assert.strictEqual(app.querySelectorAll('#wl-board [data-wire]').length, 0, lessonId + ' wrong terminal refused');
    app.querySelector('#ws-main').click();
    assert.ok(!app.querySelector('#wl-board .ws-stage.live'), lessonId + ' power blocked until every step is done');
    for (const [a, b] of m.solution) {
      app.querySelector(`#wl-board [data-term="${a}"]`).click();
      app.querySelector(`#wl-board [data-term="${b}"]`).click();
    }
    assert.strictEqual(app.querySelectorAll('#wl-board [data-wire]').length, m.solution.length, lessonId + ' all guided conductors run');
    app.querySelector('#ws-main').click();
    assert.ok(app.querySelector('#wl-board #ws-report.pass'), lessonId + ' guided build passes live test');
  }
  const WSAPI_ = ctx.ElecWorkshop;
  app.querySelector('[data-wlesson="c1"]').click();
  assert.ok(app.querySelectorAll('.wl-part').length >= 5, 'Safety lesson shows tools + colour anatomy');
  answerQuiz(WC.lessonById('c1'));
  assert.ok(app.querySelector('#wl-finish .wl-done'), 'Safety lesson completes after quiz');
  app.querySelector('#wl-next').click();
  guidedWire('c2');
  answerQuiz(WC.lessonById('c2'));
  assert.ok(app.querySelector('#wl-practice'), 'Lamp lesson offers solo practice');

  // 2-gang switch lesson: each gang controls its own lamp
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-class').click();
  app.querySelector('[data-wlesson="c6"]').click();
  guidedWire('c6');
  const lit = id => parseFloat(app.querySelector(`#wl-board .ws-lit[data-ws-lit="${id}"]`).getAttribute('opacity'));
  assert.ok(lit('lamp1') === 1 && lit('lamp2') === 1, '2-gang: both lamps lit');
  app.querySelector('#wl-board [data-ws-sw="sw1:b"]').click();
  assert.ok(lit('lamp1') === 1 && lit('lamp2') === 0, '2-gang: gang 2 OFF darkens only lamp 2');
  app.querySelector('#wl-board [data-ws-sw="sw1"]').click();
  assert.ok(lit('lamp1') === 0 && lit('lamp2') === 0, '2-gang: both gangs OFF');
  answerQuiz(WC.lessonById('c6'));
  assert.ok(app.querySelector('#wl-finish .wl-done'), '2-gang lesson complete');

  // Receptacle + switch lessons, then practise the switch job solo
  for (const id of ['c4', 'c3']) {
    app.querySelector('.navbar [data-go="workshop"]').click();
    app.querySelector('#ws-open-class').click();
    app.querySelector(`[data-wlesson="${id}"]`).click();
    guidedWire(id);
    answerQuiz(WC.lessonById(id));
    assert.ok(app.querySelector('#wl-finish .wl-done'), id + ' lesson complete');
  }
  for (let i = 0; i < 8; i++) await Promise.resolve();
  const wc = JSON.parse(localStorage.getItem('es_state')).wclass;
  assert.ok(wc.c1 && wc.c2 && wc.c3 && wc.c4 && wc.c6, 'Lesson progress saved');
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('[data-wjob="w7"]').click();
  assert.strictEqual(app.querySelector('.ws-board'), null, 'Pigtail job still locked (lesson not done)');
  app.querySelector('.navbar [data-go="workshop"]').click();

  // ---- Practice lab: 100+ jobs, filters, build + troubleshoot + GFCI
  const PRL = ctx.ElecPractice;
  app.querySelector('#ws-open-practice').click();
  assert.ok(PRL.PRACTICES.length >= 100, 'At least 100 practices');
  assert.ok(app.querySelector('.screen-title').textContent.includes('Practice lab'), 'Practice lab opens');
  assert.strictEqual(app.querySelectorAll('[data-pjob]').length, 30, 'First page shows 30 jobs');
  app.querySelector('#pl-more').click();
  assert.strictEqual(app.querySelectorAll('[data-pjob]').length, 60, 'Show more pages in 30 more');
  app.querySelector('[data-pf="cat:fix"]').click();
  assert.ok([...app.querySelectorAll('[data-pjob]')].every(el => el.getAttribute('data-pjob').startsWith('f-')), 'Troubleshoot filter shows service calls only');
  app.querySelector('[data-pf="cat:build"]').click();
  app.querySelector('[data-pf="lay:D"]').click();
  assert.ok([...app.querySelectorAll('[data-pjob]')].every(el => PRL.byId(el.getAttribute('data-pjob')).layout === 'D'), 'Enclosure filter: surface conduit only');
  app.querySelector('[data-pf="dev:gfci"]').click();
  const gfRows = [...app.querySelectorAll('[data-pjob]')].map(el => el.getAttribute('data-pjob'));
  assert.ok(gfRows.length >= 3 && gfRows.every(id => PRL.byId(id).devices.some(d => d.type === 'gfci')), 'Device filter: GFCI jobs');

  // Build a GFCI + downstream outlet on surface conduit (no junction box: device to device)
  app.querySelector('[data-pjob="p-gfci1-D"]').click();
  assert.ok(app.querySelector('.ws-board'), 'Practice board mounted');
  assert.ok(!app.querySelector('.ws-board').innerHTML.includes('JUNCTION BOX'), 'Surface conduit board has no junction box');
  const pg = PRL.byId('p-gfci1-D');
  for (const [a, b, c] of pg.solution) {
    app.querySelector(`[data-ws-color="${c}"]`).click();
    app.querySelector(`[data-term="${a}"]`).click();
    app.querySelector(`[data-term="${b}"]`).click();
  }
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, pg.solution.length, 'Device-to-device conductors accepted without a box');
  app.querySelector('#ws-main').click();
  app.querySelector('[data-ws-tester="out1"]').click();
  assert.ok(app.querySelector('.ws-ros').textContent.includes('Correct wiring'), 'Downstream outlet tests CORRECT');
  app.querySelector('.ws-ros [data-ws-gfci="gf1:test"]').click();
  assert.ok(app.querySelector('.ws-ros').textContent.includes('TRIPPED'), 'GFCI TEST trips it');
  assert.ok(!app.querySelector('.ws-ros').textContent.includes('Correct wiring'), 'Downstream outlet dead after TEST');
  app.querySelector('.ws-ros [data-ws-gfci="gf1:reset"]').click();
  assert.ok(app.querySelector('.ws-ros').textContent.includes('Correct wiring'), 'RESET restores protected outlet');
  app.querySelector('#ws-inspect').click();
  assert.ok(app.querySelector('#ws-report.pass'), 'GFCI surface-conduit build passes');
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.strictEqual(JSON.parse(localStorage.getItem('es_state')).pstars['p-gfci1-D'], 3, 'Practice stars saved');
  assert.ok(app.querySelector('#ws-next-btn'), 'Next practice offered');

  // Troubleshoot: reversed polarity service call
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-practice').click();
  app.querySelector('[data-pf="cat:fix"]').click();
  app.querySelector('[data-pf="lay:all"]').click();
  app.querySelector('[data-pf="dev:all"]').click();
  const fx = PRL.byId('f-outlet-rev');
  while (!app.querySelector('[data-pjob="f-outlet-rev"]') && app.querySelector('#pl-more')) app.querySelector('#pl-more').click();
  app.querySelector('[data-pjob="f-outlet-rev"]').click();
  assert.ok(app.querySelector('.pl-symptom').textContent.includes('REVERSED'), 'Service call shows the customer complaint');
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, fx.start.length, 'Service call starts pre-wired');
  app.querySelector('#ws-main').click();
  app.querySelector('[data-ws-tester="out1"]').click();
  assert.ok(app.querySelector('.ws-ros').textContent.includes('reversed'), 'Tester shows reversed polarity');
  app.querySelector('#ws-main').click();
  app.querySelector('#ws-restart').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, fx.start.length, 'Reset service call restores the faulty board');
  // Fix it: "Next wire" points at each suspect conductor; remove it, then run the missing ones
  let removed = 0;
  for (let pass = 0; pass < 8; pass++) {
    app.querySelector('#ws-hint').click();
    const rm = app.querySelector('#ws-status [data-ws-act="remove"]');
    if (!rm) break;
    rm.click(); removed++;
  }
  assert.ok(removed >= 1, 'Hint located the faulty conductor(s): ' + removed);
  const key = (x, y, c) => [x, y].sort().join('|') + '|' + c;
  const kept = new Set(fx.start.map(w => key(w[0], w[1], w[2])).filter(k => fx.solution.some(w => key(w[0], w[1], w[2]) === k)));
  for (const [a, b, c] of fx.solution) {
    if (kept.has(key(a, b, c))) continue;
    app.querySelector(`[data-ws-color="${c}"]`).click();
    app.querySelector(`[data-term="${a}"]`).click();
    app.querySelector(`[data-term="${b}"]`).click();
  }
  app.querySelector('#ws-inspect').click();
  assert.ok(app.querySelector('#ws-report.pass'), 'Reversed-polarity service call fixed and signed off');

  // ---- Appliances: guide + quiz, load bench, practice, workshop outlet plugs
  const AP = ctx.ElecAppliances;
  assert.ok(AP.LIST.length >= 100, '100+ appliances');
  app.querySelector('.navbar [data-go="workshop"]').click();
  assert.ok(app.querySelector('#ws-open-appl'), 'Workshop offers appliance practice');
  app.querySelector('.navbar [data-go="levels"]').click();
  app.querySelector('#learn-open-appl').click();
  assert.ok(app.querySelector('.screen-title').textContent.includes('Appliance guide'), 'Appliance guide opens from Learn');
  assert.strictEqual(app.querySelectorAll('[data-appl]').length, 40, 'Guide pages 40 appliances');
  app.querySelector('#ap-more').click();
  assert.strictEqual(app.querySelectorAll('[data-appl]').length, 80, 'Show more pages in 40 more');
  app.querySelector('[data-acat="laundry"]').click();
  assert.ok([...app.querySelectorAll('[data-appl]')].every(el => AP.byId(el.getAttribute('data-appl')).cat === 'laundry'), 'Category filter');
  const si = app.querySelector('#ap-search'); si.value = 'kettle'; si.dispatchEvent({ type: 'input' });
  app.querySelector('[data-acat="all"]').click();
  assert.ok(app.querySelector('[data-appl="kettle"]'), 'Search finds the kettle');
  app.querySelector('[data-appl="kettle"]').click();
  assert.ok(app.querySelector('.ap-specs').textContent.includes('12.5 A'), 'Kettle detail shows 12.5 A');
  assert.ok(app.querySelector('#ap-energy').textContent.includes('kWh'), 'Energy and cost shown');
  const kq = AP.quizFor(AP.byId('kettle'));
  kq.forEach((q, i) => app.querySelector(`[data-aq="${i}"][data-ao="${q.a}"]`).click());
  assert.ok(app.querySelector('#ap-fin .wl-done'), 'Kettle quiz complete');
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.ok(JSON.parse(localStorage.getItem('es_state')).astudied.kettle, 'Studied appliance saved');
  // Bench: kettle preset, add a toaster, both on -> 20 A breaker trips
  app.querySelector('#ap-try').click();
  assert.ok(app.querySelector('.screen-title').textContent.includes('Load bench'), 'Load bench opens');
  app.querySelector('[data-bl="0:0:t"]').click();
  assert.ok(app.querySelector('.bn-meter').textContent.includes('12.'), 'Kettle runs on the bench');
  assert.ok(app.querySelector('.bn-load.on'), 'Running appliance highlighted');
  app.querySelector('[data-bn-add="0"]').click();
  app.querySelector('[data-bp="0:toaster"]').click();
  app.querySelector('[data-bl="0:1:t"]').click();
  assert.ok(app.querySelector('.bn-circ.tripped'), 'Kettle + toaster trip the 20 A breaker');
  app.querySelector('[data-bl="0:1:t"]').click();
  app.querySelector('button[data-bn-reset="0"]').click();
  assert.ok(!app.querySelector('.bn-circ.tripped') && app.querySelector('.bn-load.on'), 'Reset with one load off restores power');
  const len = app.querySelector('[data-bn="0:Run"]'); len.value = '150'; len.dispatchEvent({ type: 'change' });
  const awg = app.querySelector('[data-bn="0:Wire"]'); awg.value = '14'; awg.dispatchEvent({ type: 'change' });
  assert.ok(app.querySelector('.bn-warn'), 'Undersized wire / long run warning');
  // Practice: size, trip, split
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-appl').click();
  assert.ok(AP.PRACTICE.length >= 100 && app.querySelectorAll('[data-apj]').length === 30, 'Appliance practice lists 30 of 100+');
  app.querySelector('[data-apj="size-kettle"]').click();
  const sp = AP.practiceById('size-kettle');
  let sel = app.querySelector('[data-bn="0:Breaker"]'); sel.value = '15'; sel.dispatchEvent({ type: 'change' });
  app.querySelector('#aj-test').click();
  assert.ok(app.querySelector('.ws-report.fail'), '15 A kitchen circuit fails');
  sel = app.querySelector('[data-bn="0:Breaker"]'); sel.value = String(sp.answer.breaker); sel.dispatchEvent({ type: 'change' });
  sel = app.querySelector('[data-bn="0:Wire"]'); sel.value = sp.answer.awg; sel.dispatchEvent({ type: 'change' });
  app.querySelector('#aj-test').click();
  assert.ok(app.querySelector('.ws-report.pass'), 'Correct kettle circuit passes');
  assert.ok(app.querySelector('.bn-load.on'), 'Kettle energised on pass');
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.strictEqual(JSON.parse(localStorage.getItem('es_state')).astars['size-kettle'], 3, 'Size stars saved');
  const tp = AP.PRACTICE.find(p => p.type === 'trip' && p.answer.trips);
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-appl').click();
  app.querySelector('[data-apt="trip"]').click();
  app.querySelector(`[data-apj="${tp.id}"]`).click();
  app.querySelector('#aj-trip').click();
  app.querySelector('#aj-allon').click();
  assert.ok(app.querySelector('.bn-circ.tripped') && app.querySelector('.ws-report.pass'), 'Trip prediction confirmed live');
  const spl = AP.PRACTICE.find(p => p.type === 'split');
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-appl').click();
  app.querySelector('[data-apt="split"]').click();
  app.querySelector(`[data-apj="${spl.id}"]`).click();
  const bs = AP.bestSplit(spl.appl.map(AP.byId), 20);
  spl.appl.forEach((id, i) => app.querySelector(`[data-as="${i}:${(bs.mask & (1 << i)) ? 0 : 1}"]`).click());
  app.querySelector('#aj-run').click();
  assert.ok(app.querySelector('#aj-res .ws-report.pass'), 'Best split holds on both circuits');
  // Workshop outlet accepts a real appliance
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('[data-wjob="w2"]').click();
  for (const [a, b, c] of WSAPI.missionById('w2').solution) {
    app.querySelector(`[data-ws-color="${c}"]`).click();
    app.querySelector(`[data-term="${a}"]`).click();
    app.querySelector(`[data-term="${b}"]`).click();
  }
  app.querySelector('#ws-main').click();
  const pl = app.querySelector('[data-ws-plug="out1"]');
  assert.ok(pl, 'Outlet offers appliance plug-in');
  pl.value = 'kettle'; pl.dispatchEvent({ type: 'change' });
  assert.ok(app.querySelector('.ws-plug-st.on') && app.querySelector('.ws-plug-st.on').textContent.includes('A'), 'Kettle runs from the wired outlet');
  const pl2 = app.querySelector('[data-ws-plug="out1"]'); pl2.value = ''; pl2.dispatchEvent({ type: 'change' });
  app.querySelector('#ws-main').click();
  app.querySelector('#ws-restart').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, 0, 'Outlet job reset for the later workshop suite');
  app.querySelector('.navbar [data-go="profile"]').click();
  assert.ok(app.textContent.includes('Appliances studied'), 'Profile shows appliance progress');

  // ---- In-app updates: native bridge check, banner, sheet, download, install
  const U = ctx.ElecUpdate;
  assert.ok(updCalls.includes('check:false'), 'Automatic update check on launch');
  const card = app.querySelector('#upd-card');
  assert.ok(card && card.textContent.includes('App updates') && card.textContent.includes('build 1600000'), 'Profile shows installed version + build');
  card.querySelector('#upd-check').click();
  assert.ok(updCalls.includes('check:true'), 'Check now forces a check');
  assert.ok(app.querySelector('#upd-card').textContent.includes('Checking'), 'Card shows checking state');
  U.onEvent('result', JSON.stringify({ ok: true, available: false, currentCode: 1600000, checkedAt: Date.now() }));
  assert.ok(app.querySelector('#upd-card').textContent.includes('Up to date'), 'Up to date state');
  assert.strictEqual(doc.getElementById('upd-banner'), null, 'No banner when current');
  U.onEvent('result', JSON.stringify({ ok: true, available: true, currentCode: 1600000, checkedAt: Date.now(),
    latest: { code: 1600900, version: '2.6', commit: 'f'.repeat(40), size: 600000, url: 'https://github.com/x/ElecSim.apk', notes: ['Add 40 new appliances', 'Fix bench trip toast'] } }));
  const banner = doc.getElementById('upd-banner');
  assert.ok(banner && banner.textContent.includes('Update available') && banner.textContent.includes('1600900'), 'Real-time update banner appears');
  assert.ok(app.querySelector('#upd-card').textContent.includes('Update available'), 'Profile card shows the new build');
  doc.getElementById('upd-open').click();
  const sheet = doc.getElementById('upd-root');
  assert.ok(sheet.textContent.includes('What is new') && sheet.textContent.includes('Add 40 new appliances'), 'Update sheet lists changes');
  assert.ok(sheet.textContent.includes('Download and install'), 'Download and install offered');
  doc.getElementById('upd-go').click();
  assert.ok(updCalls.includes('download'), 'Download requested from native updater');
  U.onEvent('progress', JSON.stringify({ done: 300000, total: 600000 }));
  assert.ok(doc.getElementById('upd-root').querySelector('.upd-prog'), 'Download progress bar shown');
  assert.ok(doc.getElementById('upd-go').disabled, 'Button disabled while downloading');
  U.onEvent('ready', '{}');
  assert.ok(doc.getElementById('upd-root').textContent.includes('Install now'), 'Install now after verified download');
  doc.getElementById('upd-go').click();
  assert.ok(updCalls.includes('install'), 'Install handed to the system installer');
  U.onEvent('error', JSON.stringify({ message: 'Installation cancelled. Tap Install to try again.' }));
  assert.ok(doc.getElementById('upd-root').querySelector('.upd-msg.bad'), 'Installer errors shown');
  doc.getElementById('upd-close').click();
  assert.strictEqual(doc.getElementById('upd-root').querySelector('.upd-sheet'), null, 'Sheet closes');
  U.onEvent('ready', '{}');
  U.onEvent('result', JSON.stringify({ ok: true, available: true, latest: { code: 1600900, version: '2.6' } }));
  doc.getElementById('upd-later').click();
  assert.strictEqual(doc.getElementById('upd-banner'), null, 'Later snoozes the banner');
  app.querySelector('#upd-auto').click();
  assert.ok(updCalls.includes('auto:false'), 'Automatic checks can be turned off');
  app.querySelector('#upd-auto').click();

  // ---- Energy and solar designer: home planner, solar designer + 24 h sim, challenges
  const EN = ctx.ElecEnergy;
  app.querySelector('.navbar [data-go="tools"]').click();
  app.querySelector('#tools-go-energy').click();
  assert.ok(app.querySelector('.screen-title').textContent.includes('Energy and solar'), 'Energy hub opens from Tools');
  app.querySelector('#en-go-home').click();
  assert.ok(app.querySelector('.en-service .en-big').textContent.includes('100 A'), 'Default house gets a 100 A service');
  assert.ok(app.querySelectorAll('.en-ckt').length >= 8, 'Panel schedule lists the circuits');
  assert.ok(app.querySelector('#hp-out').textContent.includes('NEC 220.82'), 'Demand calculation shown');
  const nRooms = app.querySelectorAll('.en-room').length;
  app.querySelector('[data-hp-add="cooling"]').click();
  assert.strictEqual(app.querySelectorAll('.en-room').length, nRooms + 1, 'Room added');
  assert.ok(app.querySelector('#hp-out').textContent.includes('Air conditioning'), 'AC appears in the schedule');
  app.querySelector('[data-hp-tog]').click();
  app.querySelector('[data-hp-pick="r0"]').click();
  app.querySelector('[data-enp="r0:kettle"]').click();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  const st0 = JSON.parse(localStorage.getItem('es_state')).home;
  assert.ok(st0.rooms.length === nRooms + 1 && st0.rooms[0].items.some(x => x.id === 'kettle'), 'House plan saved with the new appliance');
  const q0 = st0.rooms[0].items[0].qty;
  app.querySelector('[data-ens="r0:0:qty:1"]').click();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.strictEqual(JSON.parse(localStorage.getItem('es_state')).home.rooms[0].items[0].qty, q0 + 1, 'Quantity stepper');
  app.querySelector('#hp-solar').click();
  assert.ok(app.querySelector('.screen-title').textContent.includes('Solar and backup'), 'Solar designer opens from the house plan');
  assert.strictEqual(app.querySelectorAll('.en-part').length, 4, 'Panels, controller, battery and inverter sized');
  assert.ok(app.querySelector('.en-chart'), '24-hour chart rendered');
  const hr = app.querySelector('#sd-hour'); hr.value = '13'; hr.dispatchEvent({ type: 'input' });
  assert.ok(app.querySelector('#sd-hlabel').textContent === '13:00' && app.querySelector('#sd-live .en-node.on'), 'Hour slider drives the live diagram');
  app.querySelector('[data-sd-pre="essentials"]').click();
  const md = app.querySelector('[data-sd="mode"]'); md.value = 'offgrid'; md.dispatchEvent({ type: 'change' });
  assert.ok(!app.querySelector('[data-sd="gridHours"]'), 'Off-grid hides grid hours');
  assert.ok(app.querySelector('#sd-out').textContent.includes('Load shed'), 'Simulation totals shown');
  app.querySelector('[data-sd-w="0.3"]').click();
  assert.ok(app.querySelector('[data-sd-w="0.3"]').classList.contains('on'), 'Weather switch');
  assert.ok(app.querySelector('.en-vs'), 'Solar versus generator comparison');
  // Challenges
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-energy').click();
  assert.ok(EN.CHALLENGES.length >= 40 && app.querySelectorAll('[data-ejob]').length === EN.CHALLENGES.length, '40+ design challenges listed');
  app.querySelector('[data-ejob="solar-1"]').click();
  app.querySelector('#ej-go').click();
  assert.ok(app.querySelector('.ws-report.fail'), 'Tiny solar design fails the simulation');
  const s1 = EN.challengeById('solar-1');
  app.querySelector('#ej-inv').value = String(s1.answer.inverter);
  app.querySelector('#ej-bat').value = String(EN.batteryOptions(s1).find(o => Math.abs(o.wh - s1.answer.batteryWh) < 1).wh);
  app.querySelector('#ej-pan').value = String(s1.answer.panels);
  app.querySelector('#ej-go').click();
  assert.ok(app.querySelector('.ws-report.pass') && app.querySelector('.en-simmini .en-chart'), 'Correct solar design passes with its simulation chart');
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.strictEqual(JSON.parse(localStorage.getItem('es_state')).estars['solar-1'], 3, 'Energy stars saved');
  app.querySelector('#ej-next-btn').click();
  for (const id of ['service-8', 'gen-3']) {
    const c = EN.challengeById(id);
    app.querySelector('.navbar [data-go="workshop"]').click();
    app.querySelector('#ws-open-energy').click();
    app.querySelector(`[data-ejob="${id}"]`).click();
    if (c.type === 'service') app.querySelector('#ej-svc').value = String(c.answer.service); else app.querySelector('#ej-gen').value = String(c.answer.genset);
    app.querySelector('#ej-go').click();
    assert.ok(app.querySelector('.ws-report.pass') && app.querySelectorAll('.ws-report .ws-star.on').length === 3, id + ' answer earns 3 stars');
  }

  // ---- Exercise gym: skills, typed answers + worked solutions, hints, review, book, daily workout, speed drill, badges
  const GYM = ctx.ElecGym;
  const goTabFromNav = (t) => app.querySelector('.navbar [data-go="' + t + '"]').click();
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const gymState = () => JSON.parse(localStorage.getItem('es_state')).gym;
  const curEx = () => GYM.parseKey(app.querySelector('.gym-card').getAttribute('data-gkey'));
  function answerCurrent(right) {
    const ex = curEx();
    if (app.querySelector('.gym-opt')) {
      const c = GYM.choices(ex), idx = right ? c.correct : (c.correct + 1) % 4;
      app.querySelectorAll('.gym-opt')[idx].click();
    } else {
      app.querySelector('#gym-ans').value = right ? String(ex.answer) : String(ex.answer * 3 + 7);
      app.querySelector('#gym-check').click();
    }
    return ex;
  }
  app.querySelector('.navbar [data-go="levels"]').click();
  app.querySelector('#learn-open-gym').click();
  assert.ok(app.querySelector('.screen-title').textContent.includes('Exercise gym'), 'Gym opens from Learn');
  assert.strictEqual(app.querySelectorAll('[data-gtopic]').length, 43, '43 skills listed');
  app.querySelector('[data-gunit="ac"]').click();
  assert.strictEqual(app.querySelectorAll('[data-gtopic]').length, 6, 'Unit filter');
  app.querySelector('[data-gunit="all"]').click();
  app.querySelector('[data-gtopic="ohm_i"]').click();
  assert.ok(app.querySelector('.gym-formula .gym-f').textContent.includes('I = V / R'), 'Skill page shows the formula');
  assert.strictEqual(app.querySelectorAll('[data-gbook]').length, 12, '12 book exercises per skill');
  app.querySelector('[data-glv="2"]').click();
  app.querySelector('#gym-practice').click();
  assert.ok(app.querySelector('#gym-ans'), 'Medium exercises take a typed answer');
  app.querySelector('#gym-ans').value = '';
  app.querySelector('#gym-check').click();
  assert.ok(!app.querySelector('.quiz-feedback'), 'Empty answer is not graded');
  let ex1 = curEx();
  assert.strictEqual(ex1.topic, 'ohm_i');
  app.querySelector('#gym-ans').value = ex1.display.split(' ')[0];
  app.querySelector('#gym-check').click();
  assert.ok(app.querySelector('.quiz-feedback.ok') && app.querySelectorAll('.gym-sol li').length >= 2, 'Rounded answer accepted with a worked solution');
  await flush();
  assert.ok(gymState().xp === 20 && gymState().correct === 1, 'XP awarded (medium = 20)');
  app.querySelector('#gym-next').click();
  app.querySelector('#gym-hint').click();
  assert.ok(app.querySelector('.gym-hintbox'), 'Hint shows the formula');
  const missed = answerCurrent(false);
  assert.ok(app.querySelector('.quiz-feedback.no').textContent.includes(missed.display), 'Wrong answer reveals the right one');
  await flush();
  assert.strictEqual(gymState().mistakes.length, 1, 'Mistake saved for review');
  app.querySelector('#gym-quit').click();
  assert.ok(app.querySelector('.gym-result h2').textContent.includes('1 / 2'), 'Session result');
  app.querySelector('#gym-back').click();
  app.querySelector('#gym-review').click();
  assert.strictEqual(curEx().key, missed.key, 'Review replays the missed exercise');
  answerCurrent(true);
  await flush();
  assert.ok(gymState().mistakes.length === 0 && gymState().fixed === 1, 'Fixing a mistake clears it');
  app.querySelector('#gym-next').click();
  assert.ok(app.querySelector('.gym-result'), 'Review finishes when the list is done');
  // exercise book with a visual (resistor colour bands)
  goTabFromNav('levels'); app.querySelector('#learn-open-gym').click();
  app.querySelector('[data-gtopic="color_read"]').click();
  app.querySelector('[data-gbook="0"]').click();
  assert.ok(app.querySelector('.gym-visual svg') && app.querySelectorAll('.gym-opt').length === 4, 'Colour code exercise draws the resistor');
  const bk = answerCurrent(true);
  await flush();
  assert.ok(gymState().book[bk.key] === 1, 'Book exercise recorded');
  app.querySelector('#gym-next').click();
  assert.strictEqual(curEx().key, GYM.bookList('color_read')[1], 'Book continues with the next numbered exercise');
  // daily workout: 10 right = perfect day + bonus
  goTabFromNav('levels'); app.querySelector('#learn-open-gym').click();
  const xpBefore = gymState().xp;
  app.querySelector('#gym-daily').click();
  for (let i = 0; i < 10; i++) { answerCurrent(true); app.querySelector('#gym-next').click(); }
  assert.ok(app.querySelector('.gym-result h2').textContent.includes('10 / 10'), 'Daily workout 10 / 10');
  assert.ok(app.querySelector('.gym-result').textContent.includes('+50 XP bonus'), 'Daily bonus');
  assert.ok(app.querySelectorAll('.gym-badge.got').length >= 3, 'New badges announced');
  await flush();
  assert.ok(gymState().xp > xpBefore + 50, 'Daily XP saved');
  app.querySelector('#gym-back').click();
  assert.ok(app.querySelector('#gym-daily').textContent.includes('Done today: 10 / 10'), 'Daily marked done');
  // speed drill
  win._intervals.length = 0;
  app.querySelector('#gym-speed').click();
  for (let i = 0; i < 3; i++) answerCurrent(true);
  answerCurrent(false);
  assert.ok(app.querySelector('#gym-score').textContent === '3' && app.querySelector('.gym-flash.no'), 'Speed drill scores and flashes the right answer');
  const tick = win._intervals.filter(Boolean)[0];
  for (let i = 0; i < 60; i++) tick();
  assert.ok(app.querySelector('.gym-result h2').textContent.includes('3 correct'), 'Speed drill ends after 60 s');
  await flush();
  assert.strictEqual(gymState().speedBest, 3, 'Speed best saved');
  app.querySelector('#gym-back').click();
  app.querySelector('#gym-formulas').click();
  assert.strictEqual(app.querySelectorAll('.gym-fs').length, 43, 'Formula sheet lists every skill');
  goTabFromNav('levels'); app.querySelector('#learn-open-gym').click();
  app.querySelector('#gym-badges').click();
  assert.strictEqual(app.querySelectorAll('.gym-badge').length, 20, '20 badges');
  assert.ok(app.querySelectorAll('.gym-badge.got').length >= 4, 'Earned badges unlocked');
  app.querySelector('.navbar [data-go="profile"]').click();
  assert.ok(app.querySelector('#prof-badges'), 'Profile links to badges');

  // Wiring class: new GFCI lesson uses generated step explanations
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-class').click();
  assert.strictEqual(app.querySelectorAll('[data-wlesson]').length, 115, '115 wiring class lessons (15 devices + 100 appliances)');
  app.querySelector('[data-wlesson="c10"]').click();
  assert.ok(app.querySelector('#ws-status .ws-why'), 'GFCI lesson explains each step');

  // Appliance wiring class: category filter, guided wiring with a live appliance, 240 V sizing bench
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-class').click();
  assert.ok(app.querySelectorAll('[data-wgroup]').length === 15, 'Class filter: All + devices + 13 appliance categories');
  assert.ok(app.querySelectorAll('.wl-group').length === 14, 'Lessons grouped by category');
  app.querySelector('[data-wgroup="kitchen"]').click();
  assert.strictEqual(app.querySelectorAll('[data-wlesson]').length, WC.LESSONS.filter(l => l.cat === 'kitchen').length, 'Kitchen filter shows only kitchen lessons');
  assert.ok(app.querySelector('[data-wgroup="kitchen"]').className.includes('on'), 'Kitchen chip active');
  app.querySelector('[data-wlesson="ap-kettle"]').click();
  assert.ok(app.querySelector('.wl-head img').getAttribute('src').includes('/img/appl/kettle.jpg'), 'Kettle lesson shows the appliance photo');
  assert.ok(app.querySelectorAll('.wl-part').length === 6, 'Kettle anatomy: appliance, receptacle, breaker, 3 conductors');
  assert.ok(app.querySelector('#wl-board select[data-ws-plug="out2"]') && app.querySelector('#wl-board .ws-plug img').getAttribute('src').includes('kettle'), 'Kettle pre-plugged into the protected countertop outlet');
  guidedWire('ap-kettle');
  assert.ok(app.querySelector('#wl-board .ws-plug-st.on') && app.querySelector('#wl-board .ws-plug-st.on').textContent.includes('12.'), 'Kettle runs live at about 12.5 A');
  answerQuiz(WC.lessonById('ap-kettle'));
  assert.ok(app.querySelector('#wl-finish .wl-done'), 'Kettle lesson complete');
  app.querySelector('#wl-practice').click();
  assert.ok(app.querySelector('.topbar').textContent.includes('Appliance job'), 'Solo appliance job opens');
  assert.ok(app.querySelector('#ws-host .ws-board'), 'Solo appliance board mounted');
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-class').click();
  app.querySelector('[data-wgroup="laundry"]').click();
  app.querySelector('[data-wlesson="ap-dryer"]').click();
  assert.ok(app.querySelector('#wl-bench') && !app.querySelector('#wl-board'), '240 V lesson has a sizing bench, not a 120 V board');
  assert.ok(app.querySelector('#wl-finish').textContent.includes('Size the circuit'), '240 V lesson asks for sizing first');
  const dsz = ctx.ElecAppliances.practiceById('size-dryer');
  let bsel = app.querySelector('#wl-bench [data-bn="0:Voltage"]'); bsel.value = '240'; bsel.dispatchEvent({ type: 'change' });
  app.querySelector('#wl-size-test').click();
  assert.ok(app.querySelector('#wl-size-rep.fail'), '15 A dryer circuit fails');
  bsel = app.querySelector('#wl-bench [data-bn="0:Breaker"]'); bsel.value = String(dsz.answer.breaker); bsel.dispatchEvent({ type: 'change' });
  bsel = app.querySelector('#wl-bench [data-bn="0:Wire"]'); bsel.value = dsz.answer.awg; bsel.dispatchEvent({ type: 'change' });
  app.querySelector('#wl-size-test').click();
  assert.ok(app.querySelector('#wl-size-rep.pass'), 'Correct 240 V dryer circuit passes');
  answerQuiz(WC.lessonById('ap-dryer'));
  assert.ok(app.querySelector('#wl-finish .wl-done') && app.querySelector('#wl-sizejob'), 'Dryer lesson complete, sizing challenge offered');
  for (let i = 0; i < 8; i++) await Promise.resolve();
  const wc2 = JSON.parse(localStorage.getItem('es_state')).wclass;
  assert.ok(wc2['ap-kettle'] && wc2['ap-dryer'], 'Appliance lesson progress saved');
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('#ws-open-class').click();
  app.querySelector('[data-wgroup="all"]').click();
  assert.strictEqual(app.querySelectorAll('[data-wlesson]').length, 115, 'All filter restores 115 lessons');
  app.querySelector('.navbar [data-go="workshop"]').click();
  app.querySelector('[data-wjob="w1"]').click();
  assert.ok(app.querySelector('#ws-host .ws-board'), 'Workshop wiring board rendered');
  assert.ok(app.querySelector('[data-term="panel.load"]') && app.querySelector('[data-term="jb.A"]') && app.querySelector('[data-term="sw1.s1"]') && app.querySelector('[data-term="lamp1.L"]'), 'Panel, junction box, switch and lamp terminals present');

  // Route rule: device-to-panel direct runs are refused; screw capacity enforced
  app.querySelector('[data-term="panel.load"]').click();
  app.querySelector('[data-term="sw1.s1"]').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, 0, 'Panel-to-device direct run refused (must land in junction box)');

  const job1 = WSAPI.missionById('w1').solution;
  for (const [a, b, color] of job1) {
    app.querySelector(`[data-ws-color="${color}"]`).click();
    app.querySelector(`[data-term="${a}"]`).click();
    app.querySelector(`[data-term="${b}"]`).click();
  }
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, job1.length, 'All Job 1 conductors connected by tapping terminals');
  app.querySelector('[data-term="panel.load"]').click();
  app.querySelector('[data-term="jb.D"]').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, job1.length, 'Single-conductor screw refuses a second wire');

  // Select + remove + undo a wire
  app.querySelector('[data-wire="0"]').click();
  app.querySelector('#ws-status [data-ws-act="remove"]').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, job1.length - 1, 'Selected wire removed');
  app.querySelector('#ws-undo').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, job1.length, 'Undo restores wire');

  // Restore power: lamp lights in real time, switch controls it, current flows
  app.querySelector('#ws-main').click();
  assert.ok(app.querySelector('.ws-stage.live'), 'Board energised after MAIN ON');
  assert.strictEqual(parseFloat(app.querySelector('.ws-lit[data-ws-lit="lamp1"]').getAttribute('opacity')), 1, 'Ceiling lamp lights at full 100 W');
  assert.ok(app.querySelectorAll('.ws-flow').length >= 4, 'Live current-flow animation on energised conductors');
  app.querySelector('[data-ws-sw="sw1"]').click();
  assert.strictEqual(parseFloat(app.querySelector('.ws-lit[data-ws-lit="lamp1"]').getAttribute('opacity')), 0, 'Switch OFF darkens lamp in real time');
  app.querySelector('[data-ws-sw="sw1"]').click();
  // Voltage tester reads 120 V on the switch line screw
  app.querySelector('#ws-meter').click();
  app.querySelector('[data-term="sw1.s1"]').click();
  assert.ok(/(119\.\d|120\.\d) V AC/.test(app.querySelector('#ws-status').textContent), 'Voltage tester reads ~120 V on the line screw: ' + app.querySelector('#ws-status').textContent);
  app.querySelector('#ws-meter').click();
  app.querySelector('#ws-inspect').click();
  assert.ok(app.querySelector('#ws-report').classList.contains('pass'), 'Job 1 inspection PASSED');
  assert.strictEqual(app.querySelectorAll('#ws-report .ws-star.on').length, 3, 'Clean job earns 3 stars');
  assert.ok(app.querySelector('#ws-next-btn'), 'Next job unlocked');
  app.querySelector('#ws-next-btn').click();

  // Job 2: working live is a shock + lost star; outlet tester; dead short trips breaker
  assert.ok(app.querySelector('[data-term="out1.h1"]'), 'Job 2 outlet terminals present');
  app.querySelector('#ws-main').click();
  app.querySelector('[data-term="panel.load"]').click();
  app.querySelector('[data-term="jb.A"]').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, 0, 'Wiring blocked while circuit is live');
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.strictEqual(JSON.parse(localStorage.getItem('es_state')).workshop.w2.strikes, 1, 'Working live recorded as a safety strike');
  app.querySelector('#ws-main').click();
  app.querySelector('#ws-hint').click();
  assert.ok(app.querySelector('.ws-ghost'), 'Next-wire hint shows a ghost conductor');
  // Dead short: load -> nut A -> neutral bar
  app.querySelector('[data-ws-color="black"]').click();
  app.querySelector('[data-term="panel.load"]').click();
  app.querySelector('[data-term="jb.A"]').click();
  app.querySelector('[data-term="jb.A"]').click();
  app.querySelector('[data-term="panel.nb2"]').click();
  app.querySelector('#ws-main').click();
  assert.ok(app.querySelector('#ws-host').innerHTML.includes('TRIPPED'), 'Dead short trips the 20 A branch breaker');
  app.querySelector('#ws-main').click();
  app.querySelector('#ws-clear').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, 0, 'Strip all clears the board');
  app.querySelector('#ws-demo').click();
  app.querySelector('[data-ws-tester="out1"]').click();
  app.querySelector('#ws-main').click();
  assert.ok(app.querySelector('.ws-ro-card').textContent.includes('Correct wiring'), 'Plug-in receptacle tester reads Correct wiring');
  app.querySelector('#ws-inspect').click();
  assert.ok(app.querySelector('#ws-report').textContent.includes('demo wiring'), 'Demo wiring cannot earn stars');
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.ok(!(JSON.parse(localStorage.getItem('es_state')).wstars.w2 > 0), 'No stars stored for demo wiring');
  app.querySelector('#ws-main').click();
  app.querySelector('#ws-restart').click();
  assert.strictEqual(app.querySelectorAll('[data-wire]').length, 0, 'Fresh board resets the job');

  // 2. Test Learn search + Bookmark star, complete Lesson 1 quiz, then verify all 34 lessons + live sims!
  app.querySelector('.navbar [data-go="levels"]').click();
  assert.strictEqual(app.querySelectorAll('[data-level]').length, topicsJSON.levels.length, 'All levels listed');
  const learnSearch = app.querySelector('#learn-search');
  learnSearch.value = 'Ohm';
  learnSearch.dispatchEvent({ type: 'input' });
  assert.ok(app.querySelectorAll('#learn-results [data-topic]').length >= 1, 'Instant lesson search finds Ohm lessons');
  learnSearch.value = '';
  learnSearch.dispatchEvent({ type: 'input' });

  app.querySelector('[data-level]').click();
  app.querySelector('[data-topic]').click();
  assert.ok(app.querySelector('#theory'), 'Lesson 1 theory rendered');
  app.querySelector('#lesson-star').click();
  assert.ok(app.querySelector('#lesson-star').classList.contains('on'), 'Lesson 1 bookmarked');
  app.querySelector('[data-quiz]').click();
  for (const q of topicsJSON.topics[0].quiz) {
    app.querySelector(`.opt[data-i="${q.answer}"]`).click();
    app.querySelector('#qnext').click();
  }
  assert.ok(app.querySelector('[data-act="retry"]'), 'Quiz result rendered');

  // Unlock all 34 lessons and verify every lesson + live circuit mounts cleanly
  const saved = JSON.parse(localStorage.getItem('es_state') || '{}');
  saved.done = {};
  for (const t of topicsJSON.topics) saved.done[t.id] = true;
  localStorage.setItem('es_state', JSON.stringify(saved));

  // Re-open each level and every single one of the 34 lessons
  // Also trigger done state reload via quiz/state or unlock sequentially by passing quizzes!
  app.querySelector('.navbar [data-go="levels"]').click();
  let liveSimLessons = 0;
  for (const lv of topicsJSON.levels) {
    app.querySelector('.navbar [data-go="levels"]').click();
    app.querySelector(`[data-level="${lv.id}"]`).click();
    const lvTopics = topicsJSON.topics.filter(t => t.level === lv.id);
    for (const t of lvTopics) {
      const row = app.querySelector(`[data-topic="${t.id}"]`);
      assert.ok(row, `Row for ${t.id} rendered`);
      row.click();
      // If locked because in-memory S only loaded once at boot, pass previous lesson quiz!
      if (!app.querySelector('#theory')) {
        throw new Error(`Expected lesson ${t.id} to open`);
      }
      if (t.circuit) {
        liveSimLessons++;
        assert.ok(app.querySelector('#sim-host .sim-wrap'), `Live sim mounted in ${t.id}`);
        assert.ok(app.querySelector('#readouts-host .readouts'), `Readouts rendered in ${t.id}`);
        const slider = app.querySelector('#controls-host .ctl-range');
        if (slider) {
          slider.value = slider.getAttribute('max') || '10';
          slider.dispatchEvent({ type: 'input' });
        }
      }
      // Pass this lesson's quiz so the next lesson unlocks organically!
      app.querySelector(`[data-quiz="${t.id}"]`).click();
      for (const q of t.quiz) {
        app.querySelector(`.opt[data-i="${q.answer}"]`).click();
        app.querySelector('#qnext').click();
      }
      // Return to level list
      app.querySelector('.navbar [data-go="levels"]').click();
      app.querySelector(`[data-level="${lv.id}"]`).click();
    }
  }
  assert.strictEqual(liveSimLessons, 27, 'All 27 live-circuit lessons mounted and solved cleanly');

  // 3. Guide + all 7 chapters
  app.querySelector('.navbar [data-go="levels"]').click();
  app.querySelector('#learn-open-guide').click();
  assert.strictEqual(app.querySelectorAll('[data-ch]').length, guideJSON.chapters.length, 'All guide chapters rendered');
  for (let i = 0; i < guideJSON.chapters.length; i++) {
    app.querySelector(`[data-ch="${i}"]`).click();
    assert.ok(app.querySelector('#gbody'), `Guide chapter ${i} rendered`);
    app.querySelector('#tb-back').click();
  }

  // 4. Profile -> 34-question Final Exam -> Certificate -> Print -> Settings -> Theme -> Reset
  app.querySelector('.navbar [data-go="profile"]').click();
  const pname = app.querySelector('#pname');
  pname.value = 'Michael Faraday';
  pname.dispatchEvent({ type: 'input' });
  app.querySelector('[data-exam="1"]').click();

  for (let i = 0; i < topicsJSON.topics.length; i++) {
    const qText = app.querySelector('#exam-host .quiz-q').textContent.replace(/^\d+\.\s*/, '').trim();
    let ans = 0;
    for (const t of topicsJSON.topics) {
      for (const q of t.quiz) {
        const plain = q.q.replace(/\*/g, '').replace(/`/g, '').trim();
        if (plain === qText) { ans = q.answer; break; }
      }
    }
    app.querySelector(`#exam-host .opt[data-i="${ans}"]`).click();
    app.querySelector('#enext').click();
  }
  assert.ok(app.querySelector('.cert'), 'Certificate rendered after passing exam');
  assert.ok(app.querySelector('.cert .c-name').textContent.includes('Michael Faraday'), 'Certificate displays student name');
  app.querySelector('#print').click();
  assert.strictEqual(win._printed, true, 'Certificate print invoked');

  app.querySelector('.navbar [data-go="profile"]').click();
  app.querySelector('[data-set="1"]').click();
  app.querySelector('#th').click();
  assert.strictEqual(doc.documentElement.dataset.theme, 'night', 'Theme switched to night');
  app.querySelector('#tb-theme').click();
  assert.strictEqual(doc.documentElement.dataset.theme, 'day', 'Theme switched back to day');
  assert.strictEqual(ctx.__back(), true, 'window.__back() navigates back cleanly');

  app.querySelector('[data-set="1"]').click();
  app.querySelector('#rst').click();
  assert.ok(app.querySelector('.hero'), 'Reset returns cleanly to Home');
  assert.strictEqual(runtimeErrors.length, 0, 'Zero console/runtime errors across entire app');

  console.log(`UI tests: PASS (Home, Sandbox + 7 presets + Probe meter + Undo/Redo + Saved slots, Toolkit 5 calculators, 6 Fault Labs, Wiring Class (115 lessons: 15 devices + 100 appliances, category filter, guided wiring with live appliances, 240 V sizing bench, quizzes, 2-gang), Practice Lab (100+ jobs, filters, surface-conduit GFCI build, TEST/RESET, service-call fix), Appliances (160 guide + quiz, load bench trip/drop, size/trip/split practice, outlet plug-in), In-app updates (check, banner, sheet, download, install, snooze), Exercise gym (43 skills, typed + choice answers, hints, review, book, daily workout, speed drill, badges), Energy (home planner + NEC service + panel schedule, solar designer + 24 h sim, 46 design challenges), Wiring Workshop (wire/power/test/inspect/shock/short/tester), all ${topicsJSON.topics.length} lessons + ${liveSimLessons} live sims + search/bookmarks, ${guideJSON.chapters.length} guide chapters, 34-q Final Exam + Certificate, Android bridge)`);
}

runSuite().catch(err => {
  console.error(err);
  process.exit(1);
});
