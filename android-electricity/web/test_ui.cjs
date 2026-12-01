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

  vm.runInContext(fs.readFileSync(path.join(WEB, 'icons.js'), 'utf8'), ctx, { filename: 'icons.js' });
  vm.runInContext(fs.readFileSync(path.join(WEB, 'engine.js'), 'utf8'), ctx, { filename: 'engine.js' });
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

  for (const preset of ['house', 'lamp', 'parallel', 'led', 'rlc']) {
    const pb = app.querySelector(`[data-preset="${preset}"]`);
    assert.ok(pb, `Preset button ${preset} exists`);
    pb.click();
    assert.ok(app.querySelector('#sb-ro .readouts'), `Preset ${preset} rendered readouts`);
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

  // Place component in Sandbox + exercise inspector (with studio thumbnail)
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

  app.querySelector('#sb-save').click();
  app.querySelector('#sb-clear').click();
  app.querySelector('#sb-reset').click();

  // 2. Complete Lesson 1 quiz, then unlock all 34 lessons and render EVERY lesson + live sim!
  app.querySelector('.navbar [data-go="levels"]').click();
  assert.strictEqual(app.querySelectorAll('[data-level]').length, topicsJSON.levels.length, 'All levels listed');
  app.querySelector('[data-level]').click();
  app.querySelector('[data-topic]').click();
  assert.ok(app.querySelector('#theory'), 'Lesson 1 theory rendered');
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
  app.querySelector('.navbar [data-go="guide"]').click();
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

  console.log(`UI tests: PASS (Home, Sandbox + 4 presets + inspector, all ${topicsJSON.topics.length} lessons + ${liveSimLessons} live sims + quizzes, ${guideJSON.chapters.length} guide chapters, 34-q Final Exam + Certificate, Settings, Theme, Back)`);
}

runSuite().catch(err => {
  console.error(err);
  process.exit(1);
});
