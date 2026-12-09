/* Code Studio - MiniScheme: a small, tail-call-optimised Scheme interpreter.
 *
 * Supports: define (incl. curried/dotted args), lambda, let, let*, letrec,
 * named let, do, if, cond (incl. =>), case, and, or, when, unless, begin,
 * set!, quote, quasiquote/unquote/unquote-splicing, define-syntax-free macros
 * are NOT supported. Data: numbers, strings, chars, booleans, symbols, pairs,
 * vectors. Library: list ops, higher-order (map, for-each, filter, reduce,
 * fold-left, fold-right, apply, assoc/assq/member), strings, chars, math,
 * display/write/newline/read-line/read, error, exit.
 *
 * run(code, io) -> io: { out(text), readLine() -> string|null }
 */
(function (root) {
  'use strict';

  class Sym { constructor(n) { this.name = n; } toString() { return this.name; } }
  const symtab = new Map();
  const sym = n => { let s = symtab.get(n); if (!s) { s = new Sym(n); symtab.set(n, s); } return s; };
  class Pair { constructor(a, d) { this.car = a; this.cdr = d; } }
  class Char { constructor(c) { this.ch = c; } }
  class SStr { constructor(s) { this.s = s; } toString() { return this.s; } }
  const NIL = { toString: () => '()' };
  const UNSPEC = { toString: () => '' };
  class Lambda { constructor(params, rest, body, env, name) { this.params = params; this.rest = rest; this.body = body; this.env = env; this.name = name || 'lambda'; } }
  class SchemeError extends Error { constructor(m, irritants) { super(m); this.irritants = irritants || []; } }
  class ExitSignal { constructor(code) { this.code = code; } }

  const S = {
    quote: sym('quote'), quasiquote: sym('quasiquote'), unquote: sym('unquote'), unquoteSplicing: sym('unquote-splicing'),
    define: sym('define'), lambda: sym('lambda'), if: sym('if'), set: sym('set!'), begin: sym('begin'), let: sym('let'),
    letStar: sym('let*'), letrec: sym('letrec'), letrecStar: sym('letrec*'), cond: sym('cond'), else: sym('else'), arrow: sym('=>'),
    case: sym('case'), and: sym('and'), or: sym('or'), when: sym('when'), unless: sym('unless'), do: sym('do'),
    delay: sym('delay'), dot: sym('.'), defineRecord: sym('define-record-type'), namedLambda: sym('named-lambda'),
  };

  const list = (...xs) => { let r = NIL; for (let i = xs.length - 1; i >= 0; i--) r = new Pair(xs[i], r); return r; };
  const toArray = l => { const a = []; while (l instanceof Pair) { a.push(l.car); l = l.cdr; } return a; };
  const fromArray = (a, tail = NIL) => { let r = tail; for (let i = a.length - 1; i >= 0; i--) r = new Pair(a[i], r); return r; };

  /* ------------------------------- reader -------------------------------- */
  function tokenize(src) {
    const toks = []; let i = 0, line = 1;
    while (i < src.length) {
      const c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === ';') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '#' && src[i + 1] === '|') { const e = src.indexOf('|#', i + 2); const end = e < 0 ? src.length : e + 2; for (let k = i; k < end; k++) if (src[k] === '\n') line++; i = end; continue; }
      if (c === '#' && src[i + 1] === ';') { toks.push({ t: '#;', line }); i += 2; continue; }
      if ('()[]\'`'.includes(c)) { toks.push({ t: c === '[' ? '(' : c === ']' ? ')' : c, line }); i++; continue; }
      if (c === ',') { if (src[i + 1] === '@') { toks.push({ t: ',@', line }); i += 2; } else { toks.push({ t: ',', line }); i++; } continue; }
      if (c === '#' && src[i + 1] === '(') { toks.push({ t: '#(', line }); i += 2; continue; }
      if (c === '"') {
        let s = ''; i++;
        while (i < src.length && src[i] !== '"') {
          if (src[i] === '\\') { i++; const e = src[i]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e === '0' ? '\0' : e; }
          else { if (src[i] === '\n') line++; s += src[i]; }
          i++;
        }
        if (i >= src.length) throw new SchemeError('unterminated string (line ' + line + ')');
        i++; toks.push({ t: 'str', v: s, line }); continue;
      }
      let j = i;
      if (c === '#' && src[i + 1] === '\\') { j = i + 3; while (j < src.length && /[A-Za-z0-9-]/.test(src[j]) && /[A-Za-z]/.test(src[i + 2])) j++; }
      else while (j < src.length && !/[\s()[\]'`",;]/.test(src[j])) j++;
      toks.push({ t: 'atom', v: src.slice(i, j), line }); i = j;
    }
    return toks;
  }
  const CHAR_NAMES = { space: ' ', newline: '\n', tab: '\t', nul: '\0', null: '\0', return: '\r', linefeed: '\n', altmode: '\x1b', escape: '\x1b', backspace: '\b', delete: '\x7f', alarm: '\x07' };
  function atom(v) {
    if (v === '#t' || v === '#true') return true;
    if (v === '#f' || v === '#false') return false;
    if (v.startsWith('#\\')) { const n = v.slice(2); if (n.length === 1) return new Char(n); const nm = CHAR_NAMES[n.toLowerCase()]; if (nm !== undefined) return new Char(nm); if (/^x[0-9a-f]+$/i.test(n)) return new Char(String.fromCodePoint(parseInt(n.slice(1), 16))); throw new SchemeError('unknown character #\\' + n); }
    if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v)) return Number(v);
    if (/^[+-]?\d+\/\d+$/.test(v)) { const [a, b] = v.split('/'); return Number(a) / Number(b); }
    if (/^#x[0-9a-f]+$/i.test(v)) return parseInt(v.slice(2), 16);
    if (/^#b[01]+$/i.test(v)) return parseInt(v.slice(2), 2);
    return sym(v.toLowerCase() === v ? v : v);
  }
  function parse(src) {
    const toks = tokenize(src); let p = 0;
    function read() {
      if (p >= toks.length) throw new SchemeError('unexpected end of input (missing ")")');
      const tk = toks[p++];
      if (tk.t === '(') {
        const items = []; let tail = NIL;
        for (;;) {
          if (p >= toks.length) throw new SchemeError('missing ")" for "(" opened on line ' + tk.line);
          if (toks[p].t === ')') { p++; break; }
          if (toks[p].t === 'atom' && toks[p].v === '.') { p++; tail = read(); if (!toks[p] || toks[p].t !== ')') throw new SchemeError('bad dotted list (line ' + tk.line + ')'); p++; break; }
          if (toks[p].t === '#;') { p++; read(); continue; }
          items.push(read());
        }
        return fromArray(items, tail);
      }
      if (tk.t === '#(') { const items = []; while (p < toks.length && toks[p].t !== ')') items.push(read()); p++; return items; }
      if (tk.t === ')') throw new SchemeError('unexpected ")" on line ' + tk.line);
      if (tk.t === "'") return list(S.quote, read());
      if (tk.t === '`') return list(S.quasiquote, read());
      if (tk.t === ',') return list(S.unquote, read());
      if (tk.t === ',@') return list(S.unquoteSplicing, read());
      if (tk.t === '#;') { read(); return read(); }
      if (tk.t === 'str') return new SStr(tk.v);
      return atom(tk.v);
    }
    const forms = [];
    while (p < toks.length) { if (toks[p].t === '#;') { p++; read(); continue; } forms.push(read()); }
    return forms;
  }

  /* ------------------------------ printer -------------------------------- */
  function show(x, write) {
    if (x === true) return '#t';
    if (x === false) return '#f';
    if (x === NIL) return '()';
    if (x === UNSPEC || x === undefined) return '';
    if (typeof x === 'number') return fmtNum(x);
    if (x instanceof SStr) return write ? JSON.stringify(x.s) : x.s;
    if (typeof x === 'string') return write ? JSON.stringify(x) : x;
    if (x instanceof Sym) return x.name;
    if (x instanceof Char) return write ? '#\\' + (Object.keys(CHAR_NAMES).find(k => CHAR_NAMES[k] === x.ch && k.length > 1) || x.ch) : x.ch;
    if (Array.isArray(x)) return '#(' + x.map(e => show(e, write)).join(' ') + ')';
    if (x instanceof Lambda) return '#<procedure ' + x.name + '>';
    if (typeof x === 'function') return '#<procedure ' + (x.sname || 'builtin') + '>';
    if (x instanceof Pair) {
      if (x.car === S.quote && x.cdr instanceof Pair && x.cdr.cdr === NIL) return "'" + show(x.cdr.car, write);
      const parts = []; let l = x;
      while (l instanceof Pair) { parts.push(show(l.car, write)); l = l.cdr; }
      return '(' + parts.join(' ') + (l !== NIL ? ' . ' + show(l, write) : '') + ')';
    }
    if (x && x.promise) return '#<promise>';
    if (x && x.record) return '#<' + x.record + '>';
    if (x && x.eofObject) return '#<eof>';
    return String(x);
  }
  function fmtNum(n) {
    if (Number.isInteger(n)) return Math.abs(n) >= 1e21 ? n.toExponential() : String(n);
    if (!isFinite(n)) return n > 0 ? '+inf.0' : n < 0 ? '-inf.0' : '+nan.0';
    return String(n);
  }

  /* ----------------------------- environment ----------------------------- */
  class Env {
    constructor(parent) { this.vars = new Map(); this.parent = parent; }
    lookup(s) { let e = this; while (e) { if (e.vars.has(s)) return e.vars.get(s); e = e.parent; } throw new SchemeError('unbound variable: ' + s.name); }
    set(s, v) { let e = this; while (e) { if (e.vars.has(s)) { e.vars.set(s, v); return; } e = e.parent; } throw new SchemeError('set!: unbound variable: ' + s.name); }
    define(s, v) { this.vars.set(s, v); }
  }

  const truthy = v => v !== false;

  function bindParams(fn, args) {
    const env = new Env(fn.env);
    const n = fn.params.length;
    if (args.length < n || (!fn.rest && args.length > n)) throw new SchemeError(fn.name + ': expected ' + (fn.rest ? 'at least ' : '') + n + ' argument(s), got ' + args.length);
    for (let i = 0; i < n; i++) env.define(fn.params[i], args[i]);
    if (fn.rest) env.define(fn.rest, fromArray(args.slice(n)));
    return env;
  }

  function makeLambda(paramSpec, body, env, name) {
    const params = []; let rest = null; let p = paramSpec;
    if (p instanceof Sym) rest = p;
    else { while (p instanceof Pair) { params.push(p.car); p = p.cdr; } if (p instanceof Sym) rest = p; }
    return new Lambda(params, rest, body, env, name);
  }

  function quasi(x, env, depth) {
    if (!(x instanceof Pair)) { if (Array.isArray(x)) return toArray(quasi(fromArray(x), env, depth)); return x; }
    if (x.car === S.unquote) { if (depth === 1) return evaluate(x.cdr.car, env); return list(S.unquote, quasi(x.cdr.car, env, depth - 1)); }
    if (x.car === S.quasiquote) return list(S.quasiquote, quasi(x.cdr.car, env, depth + 1));
    if (x.car instanceof Pair && x.car.car === S.unquoteSplicing && depth === 1) {
      const spliced = evaluate(x.car.cdr.car, env);
      const rest = quasi(x.cdr, env, depth);
      return fromArray(toArray(spliced), rest);
    }
    return new Pair(quasi(x.car, env, depth), quasi(x.cdr, env, depth));
  }

  let steps = 0;
  function evaluate(x, env) {
    for (;;) {
      if (++steps > 2e8) throw new SchemeError('step limit reached (possible infinite loop)');
      if (x instanceof Sym) return env.lookup(x);
      if (!(x instanceof Pair)) { if (x instanceof SStr) return x; return x; }
      const op = x.car;
      if (op instanceof Sym) {
        switch (op) {
          case S.quote: return x.cdr.car;
          case S.quasiquote: return quasi(x.cdr.car, env, 1);
          case S.if: {
            const t = evaluate(x.cdr.car, env);
            if (truthy(t)) { x = x.cdr.cdr.car; continue; }
            if (x.cdr.cdr.cdr === NIL) return UNSPEC;
            x = x.cdr.cdr.cdr.car; continue;
          }
          case S.define: {
            let target = x.cdr.car;
            if (target instanceof Pair) {
              // (define (name . params) body...) incl. curried (define ((f a) b) ...)
              let body = x.cdr.cdr;
              while (target.car instanceof Pair) { body = list(new Pair(S.lambda, new Pair(target.cdr, body))); target = target.car; }
              env.define(target.car, makeLambda(target.cdr, body, env, target.car.name));
              return UNSPEC;
            }
            const v = x.cdr.cdr === NIL ? UNSPEC : evaluate(x.cdr.cdr.car, env);
            if (v instanceof Lambda && v.name === 'lambda') v.name = target.name;
            env.define(target, v);
            return UNSPEC;
          }
          case S.set: env.set(x.cdr.car, evaluate(x.cdr.cdr.car, env)); return UNSPEC;
          case S.lambda: return makeLambda(x.cdr.car, x.cdr.cdr, env);
          case S.namedLambda: return makeLambda(x.cdr.car.cdr, x.cdr.cdr, env, x.cdr.car.car.name);
          case S.begin: {
            if (x.cdr === NIL) return UNSPEC;
            let b = x.cdr;
            while (b.cdr !== NIL) { evaluate(b.car, env); b = b.cdr; }
            x = b.car; continue;
          }
          case S.let: {
            let rest = x.cdr;
            let name = null;
            if (rest.car instanceof Sym) { name = rest.car; rest = rest.cdr; }
            const binds = toArray(rest.car);
            const vars = binds.map(b => b instanceof Pair ? b.car : b);
            const vals = binds.map(b => b instanceof Pair && b.cdr !== NIL ? evaluate(b.cdr.car, env) : UNSPEC);
            const body = rest.cdr;
            let e2 = new Env(env);
            if (name) {
              const fn = new Lambda(vars, null, body, e2, name.name);
              e2.define(name, fn);
              e2 = new Env(e2);
            }
            vars.forEach((v, i) => e2.define(v, vals[i]));
            env = e2; x = new Pair(S.begin, body); continue;
          }
          case S.letStar: {
            let e2 = env;
            for (const b of toArray(x.cdr.car)) { const n = new Env(e2); n.define(b.car, b.cdr === NIL ? UNSPEC : evaluate(b.cdr.car, e2)); e2 = n; }
            env = new Env(e2); x = new Pair(S.begin, x.cdr.cdr); continue;
          }
          case S.letrec: case S.letrecStar: {
            const e2 = new Env(env);
            const binds = toArray(x.cdr.car);
            for (const b of binds) e2.define(b.car, UNSPEC);
            for (const b of binds) e2.define(b.car, evaluate(b.cdr.car, e2));
            env = e2; x = new Pair(S.begin, x.cdr.cdr); continue;
          }
          case S.cond: {
            let clauses = x.cdr; let next = null;
            while (clauses !== NIL) {
              const c = clauses.car;
              if (c.car === S.else) { next = new Pair(S.begin, c.cdr); break; }
              const t = evaluate(c.car, env);
              if (truthy(t)) {
                if (c.cdr === NIL) return t;
                if (c.cdr.car === S.arrow) { const f = evaluate(c.cdr.cdr.car, env); return apply(f, [t]); }
                next = new Pair(S.begin, c.cdr); break;
              }
              clauses = clauses.cdr;
            }
            if (!next) return UNSPEC;
            x = next; continue;
          }
          case S.case: {
            const key = evaluate(x.cdr.car, env);
            let clauses = x.cdr.cdr; let next = null;
            while (clauses !== NIL) {
              const c = clauses.car;
              if (c.car === S.else || toArray(c.car).some(d => eqv(d, key))) {
                if (c.cdr.car === S.arrow) return apply(evaluate(c.cdr.cdr.car, env), [key]);
                next = new Pair(S.begin, c.cdr); break;
              }
              clauses = clauses.cdr;
            }
            if (!next) return UNSPEC;
            x = next; continue;
          }
          case S.and: {
            if (x.cdr === NIL) return true;
            let b = x.cdr;
            while (b.cdr !== NIL) { if (!truthy(evaluate(b.car, env))) return false; b = b.cdr; }
            x = b.car; continue;
          }
          case S.or: {
            let b = x.cdr;
            if (b === NIL) return false;
            while (b.cdr !== NIL) { const v = evaluate(b.car, env); if (truthy(v)) return v; b = b.cdr; }
            x = b.car; continue;
          }
          case S.when: case S.unless: {
            const t = truthy(evaluate(x.cdr.car, env));
            if (t === (op === S.when)) { x = new Pair(S.begin, x.cdr.cdr); continue; }
            return UNSPEC;
          }
          case S.do: {
            const specs = toArray(x.cdr.car);
            const test = x.cdr.cdr.car;
            const body = x.cdr.cdr.cdr;
            let e2 = new Env(env);
            for (const s of specs) e2.define(s.car, evaluate(s.cdr.car, env));
            for (;;) {
              if (truthy(evaluate(test.car, e2))) {
                let r = UNSPEC; for (const t of toArray(test.cdr)) r = evaluate(t, e2); return r;
              }
              for (const b of toArray(body)) evaluate(b, e2);
              const e3 = new Env(env);
              for (const s of specs) e3.define(s.car, s.cdr.cdr !== NIL ? evaluate(s.cdr.cdr.car, e2) : e2.lookup(s.car));
              e2 = e3;
            }
          }
          case S.delay: return { promise: true, done: false, expr: x.cdr.car, env };
          case S.defineRecord: {
            // (define-record-type point (make-point x y) point? (x point-x set-point-x!) ...)
            const typeName = x.cdr.car instanceof Pair ? x.cdr.car.car.name : x.cdr.car.name;
            const ctor = x.cdr.cdr.car; const pred = x.cdr.cdr.cdr.car; const fields = toArray(x.cdr.cdr.cdr.cdr);
            const fieldNames = fields.map(f => (f instanceof Pair ? f.car : f).name);
            const ctorArgs = toArray(ctor.cdr).map(s => s.name);
            const mk = (...a) => { const r = { record: typeName, f: {} }; fieldNames.forEach(n => { r.f[n] = UNSPEC; }); ctorArgs.forEach((n, i) => { r.f[n] = a[i]; }); return r; };
            env.define(ctor.car, mk);
            env.define(pred, v => !!(v && v.record === typeName));
            for (const f of fields) {
              if (!(f instanceof Pair)) continue;
              const fn = f.car.name; const acc = f.cdr !== NIL ? f.cdr.car : null; const mod = f.cdr !== NIL && f.cdr.cdr !== NIL ? f.cdr.cdr.car : null;
              if (acc) env.define(acc, r => r.f[fn]);
              if (mod) env.define(mod, (r, v) => { r.f[fn] = v; return UNSPEC; });
            }
            return UNSPEC;
          }
        }
      }
      // application
      const f = evaluate(op, env);
      const args = [];
      for (let a = x.cdr; a !== NIL; a = a.cdr) args.push(evaluate(a.car, env));
      if (f instanceof Lambda) {
        env = bindParams(f, args);
        let b = f.body;
        if (b === NIL) return UNSPEC;
        while (b.cdr !== NIL) { evaluate(b.car, env); b = b.cdr; }
        x = b.car; continue;
      }
      if (typeof f === 'function') return f(...args);
      throw new SchemeError('not a procedure: ' + show(f, true));
    }
  }

  function apply(f, args) {
    if (f instanceof Lambda) {
      const env = bindParams(f, args);
      let r = UNSPEC;
      for (let b = f.body; b !== NIL; b = b.cdr) r = evaluate(b.car, env);
      return r;
    }
    if (typeof f === 'function') return f(...args);
    throw new SchemeError('not a procedure: ' + show(f, true));
  }

  function eqv(a, b) {
    if (a instanceof Char && b instanceof Char) return a.ch === b.ch;
    if (a instanceof SStr && b instanceof SStr) return a === b;
    return a === b || (typeof a === 'number' && typeof b === 'number' && a === b);
  }
  function equal(a, b) {
    if (eqv(a, b)) return true;
    if (a instanceof SStr && b instanceof SStr) return a.s === b.s;
    if (a instanceof Pair && b instanceof Pair) return equal(a.car, b.car) && equal(a.cdr, b.cdr);
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]));
    return false;
  }

  function num(x, who) { if (typeof x !== 'number') throw new SchemeError(who + ': expected a number, got ' + show(x, true)); return x; }
  function str(x, who) { if (!(x instanceof SStr)) throw new SchemeError(who + ': expected a string, got ' + show(x, true)); return x.s; }

  function globalEnv(io) {
    const g = new Env(null);
    const def = (name, fn) => { fn.sname = name; g.define(sym(name), fn); };
    const out = s => io.out(s);
    // numbers
    def('+', (...a) => a.reduce((s, x) => s + num(x, '+'), 0));
    def('*', (...a) => a.reduce((s, x) => s * num(x, '*'), 1));
    def('-', (a, ...r) => r.length ? r.reduce((s, x) => s - num(x, '-'), num(a, '-')) : -num(a, '-'));
    def('/', (a, ...r) => { if (!r.length) return 1 / num(a, '/'); return r.reduce((s, x) => { if (x === 0) throw new SchemeError('/: division by zero'); return s / x; }, num(a, '/')); });
    const cmp = (name, f) => def(name, (...a) => { for (let i = 0; i + 1 < a.length; i++) if (!f(num(a[i], name), num(a[i + 1], name))) return false; return true; });
    cmp('=', (a, b) => a === b); cmp('<', (a, b) => a < b); cmp('>', (a, b) => a > b); cmp('<=', (a, b) => a <= b); cmp('>=', (a, b) => a >= b);
    def('quotient', (a, b) => { if (b === 0) throw new SchemeError('quotient: division by zero'); return Math.trunc(a / b); });
    def('remainder', (a, b) => a % b);
    def('modulo', (a, b) => ((a % b) + b) % b);
    def('abs', a => Math.abs(a)); def('min', (...a) => Math.min(...a)); def('max', (...a) => Math.max(...a));
    def('gcd', (...a) => a.reduce((x, y) => { x = Math.abs(x); y = Math.abs(y); while (y) [x, y] = [y, x % y]; return x; }, 0));
    def('lcm', (...a) => a.reduce((x, y) => { if (!x || !y) return 0; let p = Math.abs(x), q = Math.abs(y); while (q) [p, q] = [q, p % q]; return Math.abs(x * y) / p; }, 1));
    def('expt', (a, b) => Math.pow(a, b)); def('exp', Math.exp); def('log', (a, b) => b === undefined ? Math.log(a) : Math.log(a) / Math.log(b));
    def('sqrt', Math.sqrt); def('exact-integer-sqrt', a => Math.floor(Math.sqrt(a)));
    def('sin', Math.sin); def('cos', Math.cos); def('tan', Math.tan); def('asin', Math.asin); def('acos', Math.acos); def('atan', (a, b) => b === undefined ? Math.atan(a) : Math.atan2(a, b));
    def('floor', Math.floor); def('ceiling', Math.ceil); def('truncate', Math.trunc); def('round', a => { const r = Math.round(a); return (Math.abs(a % 1) === 0.5 && r % 2 !== 0) ? r - 1 : r; });
    def('number?', a => typeof a === 'number'); def('integer?', a => Number.isInteger(a)); def('real?', a => typeof a === 'number'); def('rational?', a => typeof a === 'number' && isFinite(a));
    def('exact?', a => Number.isInteger(a)); def('inexact?', a => !Number.isInteger(a)); def('exact', a => Math.round(a)); def('inexact', a => a);
    def('exact->inexact', a => a); def('inexact->exact', a => Math.round(a));
    def('zero?', a => a === 0); def('positive?', a => a > 0); def('negative?', a => a < 0); def('odd?', a => Math.abs(a % 2) === 1); def('even?', a => a % 2 === 0);
    def('square', a => a * a); def('1+', a => a + 1); def('1-', a => a - 1); def('add1', a => a + 1); def('sub1', a => a - 1);
    def('number->string', (a, radix) => radix ? a.toString(radix) : new SStr(fmtNum(a)));
    def('string->number', (s, radix) => { const t = str(s, 'string->number'); const v = radix ? parseInt(t, radix) : Number(t); return t.trim() === '' || isNaN(v) ? false : v; });
    def('random', n => Number.isInteger(n) ? Math.floor(Math.random() * n) : Math.random() * n);
    // booleans / equivalence
    def('not', a => a === false); def('boolean?', a => typeof a === 'boolean');
    def('eq?', (a, b) => a === b || (typeof a === 'number' && a === b) || (a instanceof Char && b instanceof Char && a.ch === b.ch)); def('eqv?', eqv); def('equal?', equal);
    // pairs & lists
    def('cons', (a, b) => new Pair(a, b));
    def('car', p => { if (!(p instanceof Pair)) throw new SchemeError('car: expected a pair, got ' + show(p, true)); return p.car; });
    def('cdr', p => { if (!(p instanceof Pair)) throw new SchemeError('cdr: expected a pair, got ' + show(p, true)); return p.cdr; });
    for (const path of ['aa', 'ad', 'da', 'dd', 'aaa', 'aad', 'ada', 'add', 'daa', 'dad', 'dda', 'ddd', 'addd']) {
      def('c' + path + 'r', p => { for (let i = path.length - 1; i >= 0; i--) { if (!(p instanceof Pair)) throw new SchemeError('c' + path + 'r: bad list'); p = path[i] === 'a' ? p.car : p.cdr; } return p; });
    }
    def('set-car!', (p, v) => { p.car = v; return UNSPEC; }); def('set-cdr!', (p, v) => { p.cdr = v; return UNSPEC; });
    def('list', (...a) => fromArray(a)); def('cons*', (...a) => fromArray(a.slice(0, -1), a[a.length - 1]));
    def('pair?', a => a instanceof Pair); def('null?', a => a === NIL); def('list?', a => { while (a instanceof Pair) a = a.cdr; return a === NIL; });
    def('length', l => toArray(l).length);
    def('append', (...ls) => { if (!ls.length) return NIL; let r = ls[ls.length - 1]; for (let i = ls.length - 2; i >= 0; i--) r = fromArray(toArray(ls[i]), r); return r; });
    def('reverse', l => fromArray(toArray(l).reverse()));
    def('list-tail', (l, k) => { while (k-- > 0) l = l.cdr; return l; });
    def('list-ref', (l, k) => { const a = toArray(l); if (k < 0 || k >= a.length) throw new SchemeError('list-ref: index out of range'); return a[k]; });
    def('list-copy', l => fromArray(toArray(l)));
    def('last-pair', l => { while (l.cdr instanceof Pair) l = l.cdr; return l; });
    def('iota', (n, start = 0, step = 1) => fromArray(Array.from({ length: n }, (_, i) => start + i * step)));
    def('make-list', (n, fill = UNSPEC) => fromArray(Array(n).fill(fill)));
    const mem = (name, eq) => def(name, (x, l, pred) => { while (l instanceof Pair) { if (pred ? truthy(apply(pred, [x, l.car])) : eq(x, l.car)) return l; l = l.cdr; } return false; });
    mem('memq', (a, b) => a === b); mem('memv', eqv); mem('member', equal);
    const ass = (name, eq) => def(name, (x, l) => { while (l instanceof Pair) { if (l.car instanceof Pair && eq(x, l.car.car)) return l.car; l = l.cdr; } return false; });
    ass('assq', (a, b) => a === b); ass('assv', eqv); ass('assoc', equal);
    // higher order
    def('apply', (f, ...a) => { const last = a.pop(); return apply(f, a.concat(toArray(last))); });
    def('map', (f, ...ls) => { const arrs = ls.map(toArray); const n = Math.min(...arrs.map(a => a.length)); const r = []; for (let i = 0; i < n; i++) r.push(apply(f, arrs.map(a => a[i]))); return fromArray(r); });
    def('for-each', (f, ...ls) => { const arrs = ls.map(toArray); const n = Math.min(...arrs.map(a => a.length)); for (let i = 0; i < n; i++) apply(f, arrs.map(a => a[i])); return UNSPEC; });
    def('vector-map', (f, v) => v.map(x => apply(f, [x]))); def('vector-for-each', (f, v) => { v.forEach(x => apply(f, [x])); return UNSPEC; });
    def('filter', (f, l) => fromArray(toArray(l).filter(x => truthy(apply(f, [x])))));
    def('remove', (f, l) => fromArray(toArray(l).filter(x => !truthy(apply(f, [x])))));
    def('partition', (f, l) => { const a = toArray(l); return list(fromArray(a.filter(x => truthy(apply(f, [x])))), fromArray(a.filter(x => !truthy(apply(f, [x]))))); });
    def('reduce', (f, init, l) => { const a = toArray(l); if (!a.length) return init; return a.slice(1).reduce((acc, x) => apply(f, [x, acc]), a[0]); });
    def('fold-left', (f, init, ...ls) => { const arrs = ls.map(toArray); let acc = init; const n = Math.min(...arrs.map(a => a.length)); for (let i = 0; i < n; i++) acc = apply(f, [acc, ...arrs.map(a => a[i])]); return acc; });
    def('fold-right', (f, init, ...ls) => { const arrs = ls.map(toArray); let acc = init; const n = Math.min(...arrs.map(a => a.length)); for (let i = n - 1; i >= 0; i--) acc = apply(f, [...arrs.map(a => a[i]), acc]); return acc; });
    def('fold', (f, init, l) => toArray(l).reduce((acc, x) => apply(f, [x, acc]), init));
    def('delete', (x, l) => fromArray(toArray(l).filter(y => !equal(x, y))));
    def('delete-duplicates', l => { const r = []; for (const x of toArray(l)) if (!r.some(y => equal(x, y))) r.push(x); return fromArray(r); });
    def('find', (f, l) => { for (const x of toArray(l)) if (truthy(apply(f, [x]))) return x; return false; });
    def('any', (f, l) => { for (const x of toArray(l)) { const v = apply(f, [x]); if (truthy(v)) return v; } return false; });
    def('every', (f, l) => { let v = true; for (const x of toArray(l)) { v = apply(f, [x]); if (!truthy(v)) return false; } return v; });
    def('count', (f, l) => toArray(l).filter(x => truthy(apply(f, [x]))).length);
    def('sort', (l, f) => { if (typeof l === 'function' || l instanceof Lambda) [l, f] = [f, l]; const isVec = Array.isArray(l); const a = (isVec ? l.slice() : toArray(l)).sort((x, y) => truthy(apply(f, [x, y])) ? -1 : truthy(apply(f, [y, x])) ? 1 : 0); return isVec ? a : fromArray(a); });
    def('list-index', (f, l) => { const a = toArray(l); for (let i = 0; i < a.length; i++) if (truthy(apply(f, [a[i]]))) return i; return false; });
    def('assq-set!', () => UNSPEC);
    // symbols, chars, strings
    def('symbol?', a => a instanceof Sym); def('symbol->string', s => new SStr(s.name)); def('string->symbol', s => sym(str(s, 'string->symbol')));
    def('procedure?', a => a instanceof Lambda || typeof a === 'function');
    def('string?', a => a instanceof SStr); def('char?', a => a instanceof Char); def('vector?', a => Array.isArray(a));
    def('string-length', s => str(s, 'string-length').length);
    def('string-ref', (s, k) => { const t = str(s, 'string-ref'); if (k < 0 || k >= t.length) throw new SchemeError('string-ref: index out of range'); return new Char(t[k]); });
    def('substring', (s, a, b) => new SStr(str(s, 'substring').slice(a, b)));
    def('string-append', (...a) => new SStr(a.map(x => str(x, 'string-append')).join('')));
    def('string-copy', s => new SStr(str(s, 'string-copy')));
    def('string', (...cs) => new SStr(cs.map(c => c instanceof Char ? c.ch : show(c)).join('')));
    def('make-string', (n, c) => new SStr((c ? c.ch : ' ').repeat(n)));
    def('string->list', s => fromArray([...str(s, 'string->list')].map(c => new Char(c))));
    def('list->string', l => new SStr(toArray(l).map(c => c.ch).join('')));
    def('string->vector', s => [...s.s].map(c => new Char(c))); def('vector->string', v => new SStr(v.map(c => c.ch).join('')));
    def('string-upcase', s => new SStr(s.s.toUpperCase())); def('string-downcase', s => new SStr(s.s.toLowerCase()));
    def('string-index', (s, c) => { const i = s.s.indexOf(c.ch); return i < 0 ? false : i; });
    def('string-search-forward', (p, s, start) => { const i = s.s.indexOf(p.s, start || 0); return i < 0 ? false : i; });
    def('string-contains', (s, p) => { const i = s.s.indexOf(p.s); return i < 0 ? false : i; });
    def('string-split', (s, c) => fromArray(s.s.split(c instanceof Char ? c.ch : c.s).map(x => new SStr(x))));
    def('string-join', (l, d) => new SStr(toArray(l).map(x => x.s).join(d ? d.s : ' ')));
    def('string-trim', s => new SStr(s.s.trim()));
    def('string-reverse', s => new SStr([...s.s].reverse().join('')));
    def('string-null?', s => s.s.length === 0);
    def('string-set!', (s, k, c) => { s.s = s.s.slice(0, k) + c.ch + s.s.slice(k + 1); return UNSPEC; });
    def('string-fill!', (s, c) => { s.s = c.ch.repeat(s.s.length); return UNSPEC; });
    const scmp = (name, f, ci) => def(name, (...a) => { for (let i = 0; i + 1 < a.length; i++) { let x = str(a[i], name), y = str(a[i + 1], name); if (ci) { x = x.toLowerCase(); y = y.toLowerCase(); } if (!f(x, y)) return false; } return true; });
    scmp('string=?', (a, b) => a === b); scmp('string<?', (a, b) => a < b); scmp('string>?', (a, b) => a > b); scmp('string<=?', (a, b) => a <= b); scmp('string>=?', (a, b) => a >= b); scmp('string-ci=?', (a, b) => a === b, true);
    def('char->integer', c => c.ch.codePointAt(0)); def('integer->char', n => new Char(String.fromCodePoint(n)));
    def('char-upcase', c => new Char(c.ch.toUpperCase())); def('char-downcase', c => new Char(c.ch.toLowerCase()));
    def('char-alphabetic?', c => /\p{L}/u.test(c.ch)); def('char-numeric?', c => /\d/.test(c.ch)); def('char-whitespace?', c => /\s/.test(c.ch));
    def('char-upper-case?', c => c.ch !== c.ch.toLowerCase()); def('char-lower-case?', c => c.ch !== c.ch.toUpperCase());
    def('digit-value', c => /\d/.test(c.ch) ? Number(c.ch) : false);
    const ccmp = (name, f) => def(name, (...a) => { for (let i = 0; i + 1 < a.length; i++) if (!f(a[i].ch, a[i + 1].ch)) return false; return true; });
    ccmp('char=?', (a, b) => a === b); ccmp('char<?', (a, b) => a < b); ccmp('char>?', (a, b) => a > b); ccmp('char<=?', (a, b) => a <= b); ccmp('char>=?', (a, b) => a >= b);
    // vectors
    def('vector', (...a) => a); def('make-vector', (n, fill = 0) => Array(n).fill(fill));
    def('vector-ref', (v, k) => { if (k < 0 || k >= v.length) throw new SchemeError('vector-ref: index ' + k + ' out of range'); return v[k]; });
    def('vector-set!', (v, k, x) => { if (k < 0 || k >= v.length) throw new SchemeError('vector-set!: index ' + k + ' out of range'); v[k] = x; return UNSPEC; });
    def('vector-length', v => v.length); def('vector->list', v => fromArray(v)); def('list->vector', l => toArray(l));
    def('vector-fill!', (v, x) => { v.fill(x); return UNSPEC; }); def('vector-copy', v => v.slice()); def('vector-append', (...vs) => [].concat(...vs));
    def('vector-grow', (v, n) => v.concat(Array(n - v.length).fill(0)));
    // hash tables (SRFI-69 style)
    const key = k => k instanceof SStr ? 's:' + k.s : k instanceof Char ? 'c:' + k.ch : typeof k === 'number' ? 'n:' + k : k instanceof Sym ? 'y:' + k.name : k;
    def('make-hash-table', () => ({ hash: new Map() })); def('make-equal-hash-table', () => ({ hash: new Map() })); def('make-strong-eqv-hash-table', () => ({ hash: new Map() }));
    def('hash-table-set!', (h, k, v) => { h.hash.set(key(k), [k, v]); return UNSPEC; });
    def('hash-table-ref', (h, k, fail) => { const e = h.hash.get(key(k)); if (e) return e[1]; if (fail) return apply(fail, []); throw new SchemeError('hash-table-ref: key not found'); });
    def('hash-table-ref/default', (h, k, d) => { const e = h.hash.get(key(k)); return e ? e[1] : d; });
    def('hash-table/get', (h, k, d) => { const e = h.hash.get(key(k)); return e ? e[1] : d; });
    def('hash-table/put!', (h, k, v) => { h.hash.set(key(k), [k, v]); return UNSPEC; });
    def('hash-table-delete!', (h, k) => { h.hash.delete(key(k)); return UNSPEC; });
    def('hash-table-contains?', (h, k) => h.hash.has(key(k))); def('hash-table-exists?', (h, k) => h.hash.has(key(k)));
    def('hash-table-count', h => h.hash.size); def('hash-table-size', h => h.hash.size);
    def('hash-table-keys', h => fromArray([...h.hash.values()].map(e => e[0]))); def('hash-table-values', h => fromArray([...h.hash.values()].map(e => e[1])));
    def('hash-table->alist', h => fromArray([...h.hash.values()].map(e => new Pair(e[0], e[1]))));
    def('hash-table-update!', (h, k, f, dflt) => { const e = h.hash.get(key(k)); const cur = e ? e[1] : dflt ? apply(dflt, []) : (() => { throw new SchemeError('hash-table-update!: key not found'); })(); h.hash.set(key(k), [k, apply(f, [cur])]); return UNSPEC; });
    def('hash-table-update!/default', (h, k, f, d) => { const e = h.hash.get(key(k)); h.hash.set(key(k), [k, apply(f, [e ? e[1] : d])]); return UNSPEC; });
    def('hash-table-walk', (h, f) => { for (const [k, v] of h.hash.values()) apply(f, [k, v]); return UNSPEC; });
    // promises
    def('force', p => { if (!p || !p.promise) return p; if (!p.done) { p.value = evaluate(p.expr, p.env); p.done = true; } return p.value; });
    def('make-promise', v => ({ promise: true, done: true, value: v }));
    // I/O
    def('display', x => { out(show(x, false)); return UNSPEC; });
    def('write', x => { out(show(x, true)); return UNSPEC; });
    def('write-string', x => { out(show(x, false)); return UNSPEC; });
    def('write-char', c => { out(c.ch); return UNSPEC; });
    def('newline', () => { out('\n'); return UNSPEC; });
    def('print', (...a) => { out(a.map(x => show(x, false)).join(' ') + '\n'); return UNSPEC; });
    def('displayln', x => { out(show(x, false) + '\n'); return UNSPEC; });
    const EOFO = { eofObject: true };
    def('eof-object', () => EOFO); def('eof-object?', x => x === EOFO);
    def('read-line', () => { const l = io.readLine(); return l === null ? EOFO : new SStr(l); });
    def('read', () => { const l = io.readLine(); if (l === null) return EOFO; const f = parse(l); return f.length ? f[0] : EOFO; });
    def('read-char', () => { const l = io.readLine(); return l === null ? EOFO : new Char(l[0] || '\n'); });
    def('read-number', () => { const l = io.readLine(); if (l === null) return EOFO; const v = Number(l.trim()); return isNaN(v) ? false : v; });
    def('error', (msg, ...irritants) => { throw new SchemeError((msg instanceof SStr ? msg.s : show(msg, false)) + (irritants.length ? ' ' + irritants.map(x => show(x, true)).join(' ') : ''), irritants); });
    def('assert', (v, msg) => { if (!truthy(v)) throw new SchemeError('assertion failed' + (msg ? ': ' + show(msg) : '')); return UNSPEC; });
    def('exit', (code = 0) => { throw new ExitSignal(code === true ? 0 : code === false ? 1 : code); });
    def('void', () => UNSPEC);
    def('runtime', () => Date.now() / 1000); def('current-time', () => Math.floor(Date.now() / 1000)); def('current-milliseconds', () => Date.now());
    def('call-with-current-continuation', f => {
      const tag = {};
      const k = (...v) => { throw { contTag: tag, value: v.length === 1 ? v[0] : v[0] }; };
      try { return apply(f, [k]); } catch (e) { if (e && e.contTag === tag) return e.value; throw e; }
    });
    g.define(sym('call/cc'), g.lookup(sym('call-with-current-continuation')));
    def('values', (...v) => v.length === 1 ? v[0] : { values: v });
    def('call-with-values', (producer, consumer) => { const v = apply(producer, []); return apply(consumer, v && v.values ? v.values : [v]); });
    def('dynamic-wind', (before, thunk, after) => { apply(before, []); try { return apply(thunk, []); } finally { apply(after, []); } });
    def('with-exception-handler', (handler, thunk) => { try { return apply(thunk, []); } catch (e) { if (e instanceof ExitSignal) throw e; return apply(handler, [e instanceof SchemeError ? new SStr(e.message) : e]); } });
    def('error-object-message', e => e instanceof SStr ? e : new SStr(String(e && e.message || e)));
    def('raise', x => { throw new SchemeError(show(x, true), [x]); });
    def('eval', (x) => evaluate(x, g));
    def('gensym', () => sym('g' + Math.random().toString(36).slice(2, 8)));
    return g;
  }

  function run(code, io) {
    steps = 0;
    const env = globalEnv(io);
    let forms;
    try { forms = parse(code); } catch (e) { io.out('Syntax error: ' + e.message + '\n'); return 1; }
    try {
      for (const f of forms) evaluate(f, env);
      return 0;
    } catch (e) {
      if (e instanceof ExitSignal) return Number(e.code) || 0;
      if (e && e.contTag) return 0;
      if (e instanceof SchemeError) { io.out('\nError: ' + e.message + '\n'); return 1; }
      if (e instanceof RangeError) { io.out('\nError: recursion too deep (stack overflow)\n'); return 1; }
      throw e;
    }
  }

  const api = { run, parse, show, version: 'MiniScheme 1.0' };
  root.MiniScheme = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
