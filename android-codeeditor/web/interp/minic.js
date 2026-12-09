/* Code Studio - MiniC: an offline interpreter for a large, practical subset of C.
 *
 * Pipeline: preprocessor (#define incl. function-like macros, #ifdef,
 * #include ignored) -> lexer -> typed parser (declarators, typedef, struct,
 * union, enum, function pointers) -> closure compiler -> run main().
 *
 * Supported: char/short/int/long/long long (signed/unsigned), float/double,
 * _Bool, pointers & pointer arithmetic, multi-dimensional arrays, strings,
 * structs (value semantics, ., ->), enums, typedef, function pointers,
 * recursion, all C operators, if/else, while, do/while, for, switch,
 * break/continue/return, goto-free code.
 * Library: stdio (printf, scanf, puts, putchar, getchar, gets, fgets,
 * sprintf, snprintf), string.h, stdlib.h (malloc/calloc/realloc/free, atoi,
 * atof, rand, srand, abs, qsort, exit), math.h, ctype.h, time.h basics.
 * Memory model: cells (one value per element), sizeof follows LP64.
 * Runtime checks: null pointer and out-of-bounds access report a segfault
 * with the line number instead of crashing silently.
 *
 * run(code, io) -> exit code; io: { out(text), readLine() -> string|null }
 */
(function (root) {
  'use strict';

  class CError extends Error { constructor(msg, line) { super(msg); this.cline = line; } }
  class ExitSignal { constructor(code) { this.code = code; } }

  /* ------------------------------ types ---------------------------------- */
  const T = {
    void: { k: 'void' }, bool: { k: 'bool' }, char: { k: 'char' }, uchar: { k: 'char', u: true },
    short: { k: 'short' }, ushort: { k: 'short', u: true }, int: { k: 'int' }, uint: { k: 'int', u: true },
    long: { k: 'long' }, ulong: { k: 'long', u: true }, float: { k: 'float' }, double: { k: 'double' },
  };
  const ptr = to => ({ k: 'ptr', to });
  const arr = (of, n) => ({ k: 'arr', of, n });
  const isInt = t => t && (t.k === 'char' || t.k === 'short' || t.k === 'int' || t.k === 'long' || t.k === 'bool' || t.k === 'enum');
  const isFloat = t => t && (t.k === 'float' || t.k === 'double');
  const isArith = t => isInt(t) || isFloat(t);
  const isPtr = t => t && (t.k === 'ptr' || t.k === 'arr');
  const isStruct = t => t && t.k === 'struct';
  const isFn = t => t && t.k === 'fn';
  const target = t => t.k === 'ptr' ? t.to : t.k === 'arr' ? t.of : null;
  function cells(t) { if (t.k === 'arr') return (t.n || 0) * cells(t.of); return 1; }
  function sizeOf(t) {
    switch (t.k) {
      case 'char': case 'bool': return 1; case 'short': return 2; case 'int': case 'float': case 'enum': return 4;
      case 'long': case 'double': case 'ptr': return 8; case 'arr': return (t.n || 0) * sizeOf(t.of);
      case 'struct': { if (!t.fields) return 0; if (t.union) return Math.max(1, ...t.fields.map(f => sizeOf(f.ty))); let s = 0, al = 1; for (const f of t.fields) { const a = align(f.ty); al = Math.max(al, a); s = Math.ceil(s / a) * a + sizeOf(f.ty); } return Math.ceil(s / al) * al; }
      case 'fn': return 8; default: return 1;
    }
  }
  function align(t) { if (t.k === 'arr') return align(t.of); if (t.k === 'struct') return Math.max(1, ...(t.fields || []).map(f => align(f.ty))); return Math.min(8, sizeOf(t)) || 1; }
  function tname(t) {
    if (!t) return '?';
    switch (t.k) {
      case 'ptr': return tname(t.to) + '*'; case 'arr': return tname(t.of) + '[' + (t.n == null ? '' : t.n) + ']';
      case 'struct': return (t.union ? 'union ' : 'struct ') + (t.name || '{...}'); case 'fn': return tname(t.ret) + '(*)()';
      default: return (t.u ? 'unsigned ' : '') + t.k;
    }
  }
  function conv(t) {
    switch (t.k) {
      case 'int': case 'enum': return t.u ? v => (typeof v === 'number' ? v : ptrToNum(v)) >>> 0 : v => (typeof v === 'number' ? v : ptrToNum(v)) | 0;
      case 'char': return t.u ? v => (typeof v === 'number' ? v : 0) & 255 : v => (((typeof v === 'number' ? v : 0) | 0) << 24) >> 24;
      case 'short': return t.u ? v => v & 65535 : v => ((v | 0) << 16) >> 16;
      case 'long': return t.u ? v => { v = Math.trunc(typeof v === 'number' ? v : ptrToNum(v)); return v < 0 ? v + 18446744073709551616 : v; } : v => (typeof v === 'number' ? (isFinite(v) ? Math.trunc(v) : 0) : ptrToNum(v));
      case 'bool': return v => (v && v !== 0 ? 1 : 0);
      case 'float': return v => Math.fround(v);
      case 'double': return v => +v;
      case 'ptr': return v => (v === 0 ? null : v);
      default: return v => v;
    }
  }
  let ptrIds = new WeakMap(); let nextPtrId = 0x1000;
  function ptrToNum(p) { if (!p) return 0; if (p.fn) return 0x400000; let id = ptrIds.get(p.m); if (!id) { id = (nextPtrId += 0x1000); ptrIds.set(p.m, id); } return id + (typeof p.o === 'number' ? p.o * 4 : 0); }

  function arithResult(a, b) {
    if (isFloat(a) || isFloat(b)) return T.double;
    if (a.k === 'long' || b.k === 'long') return (a.k === 'long' && a.u) || (b.k === 'long' && b.u) ? T.ulong : T.long;
    if ((a.k === 'int' && a.u) || (b.k === 'int' && b.u)) return T.uint;
    return T.int;
  }

  /* --------------------------- preprocessor ------------------------------ */
  function preprocess(src) {
    const macros = new Map([['NULL', { body: '((void*)0)' }], ['EOF', { body: '(-1)' }], ['true', { body: '1' }], ['false', { body: '0' }],
      ['RAND_MAX', { body: '2147483647' }], ['INT_MAX', { body: '2147483647' }], ['INT_MIN', { body: '(-2147483647-1)' }],
      ['UINT_MAX', { body: '4294967295U' }], ['LONG_MAX', { body: '9223372036854775807L' }], ['LONG_MIN', { body: '(-9223372036854775807L-1)' }], ['LLONG_MAX', { body: '9223372036854775807LL' }], ['LLONG_MIN', { body: '(-9223372036854775807LL-1)' }],
      ['CHAR_MAX', { body: '127' }], ['CHAR_MIN', { body: '(-128)' }], ['SHRT_MAX', { body: '32767' }], ['UCHAR_MAX', { body: '255' }], ['M_PI', { body: '3.14159265358979323846' }], ['M_E', { body: '2.7182818284590452354' }],
      ['EXIT_SUCCESS', { body: '0' }], ['EXIT_FAILURE', { body: '1' }], ['FLT_MAX', { body: '3.402823466e+38' }], ['DBL_MAX', { body: '1.7976931348623157e+308' }], ['DBL_MIN', { body: '2.2250738585072014e-308' }], ['FLT_EPSILON', { body: '1.192092896e-07' }], ['DBL_EPSILON', { body: '2.2204460492503131e-016' }],
      ['CLOCKS_PER_SEC', { body: '1000000' }], ['INFINITY', { body: '(1.0/0.0)' }], ['NAN', { body: '(0.0/0.0)' }], ['__STDC__', { body: '1' }], ['SIZE_MAX', { body: '18446744073709551615UL' }]]);
    // join continuation lines, keep line count stable
    const rawLines = src.replace(/\r\n?/g, '\n').split('\n');
    const lines = [];
    for (let i = 0; i < rawLines.length; i++) {
      let l = rawLines[i]; let extra = 0;
      while (l.endsWith('\\') && i + 1 < rawLines.length) { l = l.slice(0, -1) + rawLines[++i]; extra++; }
      lines.push(l); for (let k = 0; k < extra; k++) lines.push('');
    }
    const out = []; const cond = []; // stack of {active, taken}
    const active = () => cond.every(c => c.active);
    for (let n = 0; n < lines.length; n++) {
      const line = lines[n];
      const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
      if (!m) { out.push(active() ? line : ''); continue; }
      const [, dir, rest] = m;
      out.push('');
      switch (dir) {
        case 'ifdef': case 'ifndef': { const def = macros.has(rest.trim().split(/\s+/)[0]); const on = dir === 'ifdef' ? def : !def; cond.push({ active: on, taken: on }); break; }
        case 'if': { const on = evalPPCond(rest, macros); cond.push({ active: on, taken: on }); break; }
        case 'elif': { const c = cond[cond.length - 1]; if (!c) throw new CError('#elif without #if', n + 1); if (c.taken) c.active = false; else { c.active = evalPPCond(rest, macros); c.taken = c.active; } break; }
        case 'else': { const c = cond[cond.length - 1]; if (!c) throw new CError('#else without #if', n + 1); c.active = !c.taken; c.taken = true; break; }
        case 'endif': if (!cond.length) throw new CError('#endif without #if', n + 1); cond.pop(); break;
        case 'define': {
          if (!active()) break;
          const dm = /^([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/.exec(rest);
          if (!dm) throw new CError('bad #define', n + 1);
          macros.set(dm[1], dm[2] ? { params: dm[3].split(',').map(s => s.trim()).filter(Boolean), body: dm[4].replace(/\/\/.*$/, '') } : { body: dm[4].replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '') });
          break;
        }
        case 'undef': macros.delete(rest.trim()); break;
        case 'error': if (active()) throw new CError('#error ' + rest, n + 1); break;
        default: break; // include, pragma, line, warning
      }
    }
    return { text: out.join('\n'), macros };
  }
  function evalPPCond(expr, macros) {
    let e = expr.replace(/defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)/g, (_, a, b) => (macros.has(a || b) ? '1' : '0'));
    e = e.replace(/[A-Za-z_]\w*/g, w => { const m = macros.get(w); return m && !m.params && /^[\d\s()+\-*/<>=!&|]+$/.test(m.body) ? '(' + m.body + ')' : '0'; });
    if (!/^[\d\s()+\-*/%<>=!&|?:]*$/.test(e)) return false;
    try { return !!Function('return (' + e + ')')(); } catch (_) { return false; }
  }

  /* ------------------------------- lexer --------------------------------- */
  const KW = new Set(['auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extern', 'float', 'for', 'goto', 'if',
    'inline', 'int', 'long', 'register', 'restrict', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'typedef', 'union', 'unsigned',
    'void', 'volatile', 'while', '_Bool', 'bool']);
  const PUNCT = ['>>=', '<<=', '...', '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
    '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}'];
  const ESC = { n: 10, t: 9, r: 13, 0: 0, a: 7, b: 8, f: 12, v: 11, '\\': 92, "'": 39, '"': 34, '?': 63, e: 27 };
  function readEscape(s, i) {
    const c = s[i];
    if (c === 'x') { const m = /^[0-9a-fA-F]+/.exec(s.slice(i + 1)); return [parseInt(m ? m[0] : '0', 16) & 255, 1 + (m ? m[0].length : 0)]; }
    if (/[0-7]/.test(c)) { const m = /^[0-7]{1,3}/.exec(s.slice(i)); return [parseInt(m[0], 8) & 255, m[0].length]; }
    if (c in ESC) return [ESC[c], 1];
    return [c.charCodeAt(0), 1];
  }
  const enc = new TextEncoder();
  function lex(src, macros) {
    const toks = []; let i = 0, line = 1;
    const n = src.length;
    while (i < n) {
      const c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; for (let k = i; k < end; k++) if (src[k] === '\n') line++; i = end; continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1]))) {
        const m = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)([uUlLfF]*)/.exec(src.slice(i, i + 64));
        const body = m[1]; const suf = m[4].toLowerCase();
        let v, ty;
        if (/^0[xX]/.test(body)) { v = parseInt(body, 16); ty = T.int; }
        else if (/^0[bB]/.test(body)) { v = parseInt(body.slice(2), 2); ty = T.int; }
        else if (/[.eE]/.test(body)) { v = parseFloat(body); ty = suf.includes('f') ? T.float : T.double; }
        else { v = /^0\d/.test(body) ? parseInt(body, 8) : Number(body); ty = T.int; }
        if (!isFloat(ty)) {
          if (suf.includes('l') || v > 2147483647) ty = suf.includes('u') ? T.ulong : T.long;
          else if (suf.includes('u')) ty = T.uint;
        }
        toks.push({ t: 'num', v, ty, line }); i += m[0].length; continue;
      }
      if (c === "'") {
        let j = i + 1; let v;
        if (src[j] === '\\') { const [code, len] = readEscape(src, j + 1); v = code; j += 1 + len; }
        else { const cp = src.codePointAt(j); v = cp > 127 ? cp : cp; j += cp > 0xffff ? 2 : 1; }
        if (src[j] !== "'") throw new CError('bad character literal', line);
        toks.push({ t: 'num', v: v > 127 && v < 256 ? (v << 24) >> 24 : v, ty: T.int, line, ch: true }); i = j + 1; continue;
      }
      if (c === '"') {
        const bytes = [];
        let j = i + 1;
        while (j < n && src[j] !== '"') {
          if (src[j] === '\n') throw new CError('missing terminating " character', line);
          if (src[j] === '\\') { const [code, len] = readEscape(src, j + 1); bytes.push(code); j += 1 + len; }
          else { const cp = src.codePointAt(j); const s = String.fromCodePoint(cp); for (const b of enc.encode(s)) bytes.push(b); j += s.length; }
        }
        if (j >= n) throw new CError('missing terminating " character', line);
        const last = toks[toks.length - 1];
        if (last && last.t === 'str') last.bytes.push(...bytes); // adjacent literal concatenation
        else toks.push({ t: 'str', bytes, line });
        i = j + 1; continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        const m = /^[A-Za-z_]\w*/.exec(src.slice(i, i + 256));
        const w = m[0];
        i += w.length;
        toks.push({ t: KW.has(w) ? 'kw' : 'id', v: w, line });
        continue;
      }
      let p = null;
      for (const q of PUNCT) if (src.startsWith(q, i)) { p = q; break; }
      if (!p) throw new CError('stray "' + c + '" in program', line);
      toks.push({ t: 'p', v: p, line }); i += p.length;
    }
    return expandMacros(toks, macros);
  }
  function expandMacros(toks, macros, depth = 0, hide = new Set()) {
    if (depth > 40) return toks;
    const out = [];
    for (let i = 0; i < toks.length; i++) {
      const tk = toks[i];
      const m = tk.t === 'id' && !hide.has(tk.v) && macros.get(tk.v);
      if (!m) { out.push(tk); continue; }
      const bodyToks = () => lexBody(m.body, tk.line);
      if (!m.params) {
        const h = new Set(hide); h.add(tk.v);
        out.push(...expandMacros(bodyToks(), macros, depth + 1, h));
        continue;
      }
      if (!toks[i + 1] || toks[i + 1].v !== '(') { out.push(tk); continue; }
      // collect arguments
      const args = []; let cur = []; let lvl = 0; let j = i + 2;
      for (; j < toks.length; j++) {
        const t = toks[j];
        if (t.v === '(' && t.t === 'p') lvl++;
        if (t.v === ')' && t.t === 'p') { if (lvl === 0) break; lvl--; }
        if (t.v === ',' && t.t === 'p' && lvl === 0) { args.push(cur); cur = []; continue; }
        cur.push(t);
      }
      if (cur.length || args.length) args.push(cur);
      i = j;
      const body = bodyToks(); const res = [];
      for (let k = 0; k < body.length; k++) {
        const bt = body[k];
        if (bt.t === 'p' && bt.v === '#' ) continue;
        const pi = bt.t === 'id' ? m.params.indexOf(bt.v) : -1;
        if (pi >= 0) res.push(...(args[pi] || []).map(a => ({ ...a, line: tk.line })));
        else res.push(bt);
      }
      const h = new Set(hide); h.add(tk.v);
      out.push(...expandMacros(res, macros, depth + 1, h));
    }
    return out;
  }
  function lexBody(body, line) { try { return lex(body, new Map()).map(t => ({ ...t, line })); } catch (e) { throw new CError('bad macro: ' + e.message, line); } }

  /* ------------------------------- parser -------------------------------- */
  const BUILTINS = new Set(['printf', 'puts', 'putchar', 'scanf', 'getchar', 'gets', 'fgets', 'sprintf', 'snprintf', 'fprintf', 'fputs', 'fputc', 'putc', 'getc', 'fgetc', 'sscanf', 'fflush', 'perror',
    'strlen', 'strcpy', 'strncpy', 'strcat', 'strncat', 'strcmp', 'strncmp', 'strchr', 'strrchr', 'strstr', 'strdup', 'strtok', 'strrev', 'strupr', 'strlwr', 'memset', 'memcpy', 'memmove', 'memcmp', 'strcasecmp',
    'atoi', 'atol', 'atoll', 'atof', 'strtol', 'strtod', 'abs', 'labs', 'llabs', 'fabs', 'fabsf', 'sqrt', 'sqrtf', 'cbrt', 'pow', 'powf', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh',
    'exp', 'exp2', 'log', 'log10', 'log2', 'floor', 'ceil', 'round', 'trunc', 'fmod', 'hypot', 'fmax', 'fmin', 'lround', 'rand', 'srand', 'time', 'clock', 'malloc', 'calloc', 'realloc', 'free', 'exit', 'abort',
    'toupper', 'tolower', 'isdigit', 'isalpha', 'isalnum', 'isspace', 'isupper', 'islower', 'ispunct', 'isxdigit', 'isprint', 'iscntrl', 'qsort', 'bsearch', 'assert', 'sleep', 'usleep', 'difftime', 'system', 'getpid', 'max', 'min', 'isnan', 'isinf']);
  const STREAMS = { stdin: 0, stdout: 1, stderr: 2 };

  function parse(toks) {
    let p = 0;
    const peek = (o = 0) => toks[p + o];
    const line = () => (toks[p] || toks[toks.length - 1] || { line: 1 }).line;
    const err = (m, ln) => { throw new CError(m, ln || line()); };
    const is = (v, o = 0) => { const t = toks[p + o]; return t && (t.t === 'p' || t.t === 'kw') && t.v === v; };
    const accept = v => { if (is(v)) { p++; return true; } return false; };
    const expect = v => { if (!is(v)) { const t = peek(); err('expected "' + v + '" before ' + (t ? '"' + (t.v !== undefined ? t.v : t.t === 'str' ? 'string' : t.t) + '"' : 'end of file'), t ? t.line : undefined); } return toks[p++]; };

    // scopes
    const globals = []; let fnCtx = null;
    const scopes = [new Map()]; const tags = [new Map()];
    const pushScope = () => { scopes.push(new Map()); tags.push(new Map()); };
    const popScope = () => { scopes.pop(); tags.pop(); };
    const lookup = name => { for (let i = scopes.length - 1; i >= 0; i--) { const d = scopes[i].get(name); if (d) return d; } return null; };
    const lookupTag = name => { for (let i = tags.length - 1; i >= 0; i--) { const d = tags[i].get(name); if (d) return d; } return null; };
    const isTypedef = name => { const d = lookup(name); return d && d.kind === 'typedef'; };
    const functions = new Map();
    const strings = [];

    function declare(name, decl, ln) {
      const sc = scopes[scopes.length - 1];
      const prev = sc.get(name);
      if (prev && !(prev.kind === 'fn' && decl.kind === 'fn') && !(prev.extern || decl.extern) && !(scopes.length === 1 && prev.kind === 'var' && decl.kind === 'var'))
        err("redefinition of '" + name + "'", ln);
      if (prev && prev.kind === 'fn' && decl.kind === 'fn') return prev;
      if (prev && scopes.length === 1 && prev.kind === 'var' && decl.kind === 'var') return prev;
      sc.set(name, decl);
      if (decl.kind === 'var') {
        if (scopes.length === 1) { decl.global = true; decl.slot = globals.length; globals.push(decl); }
        else { decl.slot = fnCtx.nslots++; }
      }
      return decl;
    }

    function startsType(o = 0) {
      const t = peek(o);
      if (!t) return false;
      if (t.t === 'kw') return ['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', 'struct', 'union', 'enum', 'const', 'volatile', 'static', 'extern', 'register', 'typedef', 'inline', 'auto', '_Bool', 'bool', 'restrict'].includes(t.v);
      return t.t === 'id' && (isTypedef(t.v) || t.v === 'size_t' || t.v === 'FILE' || t.v === 'time_t' || t.v === 'clock_t' || /^u?int(8|16|32|64)_t$/.test(t.v) || t.v === 'ssize_t' || t.v === 'ptrdiff_t' || t.v === 'intptr_t' || t.v === 'uintptr_t');
    }

    function declSpec() {
      let base = null; let signed = null; let longs = 0; let short = false; let typedef = false; let isStatic = false; let isExtern = false; let sawInt = false;
      for (;;) {
        const t = peek();
        if (!t) break;
        if (t.t === 'kw') {
          switch (t.v) {
            case 'const': case 'volatile': case 'register': case 'inline': case 'auto': case 'restrict': p++; continue;
            case 'static': isStatic = true; p++; continue;
            case 'extern': isExtern = true; p++; continue;
            case 'typedef': typedef = true; p++; continue;
            case 'signed': signed = true; p++; continue;
            case 'unsigned': signed = false; p++; continue;
            case 'short': short = true; p++; continue;
            case 'long': longs++; p++; continue;
            case 'int': sawInt = true; p++; continue;
            case 'char': base = T.char; p++; continue;
            case 'float': base = T.float; p++; continue;
            case 'double': base = T.double; p++; continue;
            case 'void': base = T.void; p++; continue;
            case '_Bool': case 'bool': base = T.bool; p++; continue;
            case 'struct': case 'union': base = structSpec(); continue;
            case 'enum': base = enumSpec(); continue;
          }
          break;
        }
        if (t.t === 'id' && !base && !sawInt && !short && !longs && signed === null) {
          const d = lookup(t.v);
          if (d && d.kind === 'typedef') { base = d.ty; p++; continue; }
          const std = { size_t: T.ulong, ssize_t: T.long, ptrdiff_t: T.long, intptr_t: T.long, uintptr_t: T.ulong, time_t: T.long, clock_t: T.long, int8_t: T.char, uint8_t: T.uchar, int16_t: T.short, uint16_t: T.ushort, int32_t: T.int, uint32_t: T.uint, int64_t: T.long, uint64_t: T.ulong, FILE: { k: 'struct', name: 'FILE', fields: [] } }[t.v];
          if (std) { base = std; p++; continue; }
        }
        break;
      }
      if (!base) {
        if (short) base = signed === false ? T.ushort : T.short;
        else if (longs) base = signed === false ? T.ulong : T.long;
        else if (sawInt || signed !== null) base = signed === false ? T.uint : T.int;
        else return null;
      } else if (base === T.char && signed === false) base = T.uchar;
      else if (base === T.double && longs) base = T.double;
      return { ty: base, typedef, isStatic, isExtern };
    }

    function structSpec() {
      const union = toks[p++].v === 'union';
      let name = null;
      if (peek() && peek().t === 'id') name = toks[p++].v;
      let st = name ? lookupTag((union ? 'union ' : 'struct ') + name) : null;
      if (is('{')) {
        if (!st || st.fields) { st = { k: 'struct', name, union, fields: null }; if (name) tags[tags.length - 1].set((union ? 'union ' : 'struct ') + name, st); }
        p++;
        const fields = [];
        while (!is('}')) {
          const spec = declSpec();
          if (!spec) err('expected a field type');
          do {
            const d = declarator(spec.ty);
            if (!d.name) err('expected a field name');
            if (accept(':')) constExpr(); // bit-field width ignored
            fields.push({ name: d.name, ty: d.ty });
          } while (accept(','));
          expect(';');
        }
        p++;
        st.fields = fields;
        return st;
      }
      if (!st) { st = { k: 'struct', name, union, fields: null }; tags[tags.length - 1].set((union ? 'union ' : 'struct ') + name, st); }
      return st;
    }
    function enumSpec() {
      p++;
      let name = null;
      if (peek() && peek().t === 'id') name = toks[p++].v;
      if (accept('{')) {
        let v = 0;
        while (!is('}')) {
          const id = toks[p++];
          if (!id || id.t !== 'id') err('expected an enumerator name');
          if (accept('=')) v = constExpr();
          declare(id.v, { kind: 'enum', ty: T.int, value: v }, id.line);
          v++;
          if (!accept(',')) break;
        }
        expect('}');
      }
      return { k: 'int', enumName: name };
    }
    function constExpr() {
      const e = ternary();
      const fn = compileExpr(e);
      try { return fn(null); } catch (_) { err('expected a constant expression'); }
    }

    // declarator: returns {name, ty, params}
    function declarator(base, abstract) {
      const build = declInner(abstract);
      const r = build(base);
      return r;
    }
    function declInner(abstract) {
      let ptrs = 0;
      while (is('*')) { p++; ptrs++; while (is('const') || is('volatile') || is('restrict')) p++; }
      let inner = null; let name = null; let nameLine = line();
      if (is('(') && !startsType(1) && !is(')', 1)) { p++; inner = declInner(abstract); expect(')'); }
      else if (peek() && peek().t === 'id' && !(abstract === 'type')) { nameLine = peek().line; name = toks[p++].v; }
      const suffixes = [];
      for (;;) {
        if (is('[')) {
          p++;
          let n = null;
          if (!is(']')) { while (is('static') || is('const')) p++; n = constExpr(); if (n < 0) err('size of array is negative'); }
          expect(']');
          suffixes.push({ arr: n });
        } else if (is('(')) {
          p++;
          suffixes.push({ fn: paramList() });
        } else break;
      }
      return base => {
        let t = base;
        for (let i = 0; i < ptrs; i++) t = ptr(t);
        let params = null;
        for (let i = suffixes.length - 1; i >= 0; i--) {
          const s = suffixes[i];
          if (s.fn) { t = { k: 'fn', ret: t, params: s.fn.params.map(x => x.ty), variadic: s.fn.variadic }; params = s.fn; }
          else t = arr(t, s.arr);
        }
        if (inner) { const r = inner(t); if (!r.params && params && !inner.direct) r.params = null; return r; }
        return { name, ty: t, params, line: nameLine };
      };
    }
    function paramList() {
      const params = []; let variadic = false;
      if (is(')')) { p++; return { params, variadic: true, unspecified: true }; }
      if (is('void') && is(')', 1)) { p += 2; return { params, variadic: false }; }
      for (;;) {
        if (accept('...')) { variadic = true; break; }
        const spec = declSpec();
        if (!spec) err('expected a parameter type');
        const d = declarator(spec.ty, true);
        let ty = d.ty;
        if (ty.k === 'arr') ty = ptr(ty.of);
        if (ty.k === 'fn') ty = ptr(ty);
        params.push({ name: d.name, ty, line: d.line });
        if (!accept(',')) break;
      }
      expect(')');
      return { params, variadic };
    }
    function typeName() {
      const spec = declSpec();
      if (!spec) return null;
      return declarator(spec.ty, 'type').ty;
    }

    /* ---- expressions (typed AST) ---- */
    const node = (k, ty, props) => Object.assign({ k, ty, line: line() }, props);
    function decay(e) {
      if (e.ty.k === 'arr') return node('decay', ptr(e.ty.of), { e, line: e.line });
      if (e.ty.k === 'fn') return node('fnptr', ptr(e.ty), { e, line: e.line });
      return e;
    }
    function expr() { let e = assign(); while (is(',')) { p++; const r = assign(); e = node('comma', r.ty, { l: e, r }); } return e; }
    const ASSIGN_OPS = ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='];
    function assign() {
      const l = ternary();
      const t = peek();
      if (t && t.t === 'p' && ASSIGN_OPS.includes(t.v)) {
        p++;
        const r = assign();
        checkLvalue(l, t.v);
        if (l.ty.k === 'arr') err('assignment to an array (use strcpy or a loop)', t.line);
        if (t.v === '=') checkAssignable(l.ty, decay(r), t.line);
        return node('assign', l.ty, { op: t.v, l, r: decay(r), line: t.line });
      }
      return l;
    }
    function checkLvalue(e, op) {
      if (!['id', 'deref', 'index', 'member', 'arrow'].includes(e.k)) err('lvalue required as left operand of ' + (op === '++' || op === '--' ? op : 'assignment'), e.line);
      if (e.k === 'id' && e.decl.kind !== 'var') err("cannot assign to '" + e.name + "'", e.line);
    }
    function checkAssignable(lt, r, ln) {
      if (isStruct(lt) && !(isStruct(r.ty) && r.ty === lt)) err('incompatible types when assigning to type ' + tname(lt) + ' from ' + tname(r.ty), ln);
      if (isArith(lt) && isStruct(r.ty)) err('incompatible types when assigning to type ' + tname(lt) + ' from ' + tname(r.ty), ln);
    }
    function ternary() {
      const c = binary(0);
      if (is('?')) {
        p++;
        const a = decay(expr()); expect(':'); const b = decay(ternary());
        const ty = isArith(a.ty) && isArith(b.ty) ? arithResult(a.ty, b.ty) : isPtr(a.ty) ? a.ty : b.ty;
        return node('cond', ty, { c: decay(c), a, b });
      }
      return c;
    }
    const PREC = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    function binary(lvl) {
      if (lvl >= PREC.length) return unary();
      let l = binary(lvl + 1);
      for (;;) {
        const t = peek();
        if (!t || t.t !== 'p' || !PREC[lvl].includes(t.v)) return l;
        p++;
        const r = binary(lvl + 1);
        l = makeBinary(t.v, decay(l), decay(r), t.line);
      }
    }
    function makeBinary(op, l, r, ln) {
      if (op === '&&' || op === '||') return node('logic', T.int, { op, l, r, line: ln });
      if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
        if (isStruct(l.ty) || isStruct(r.ty)) err('invalid operands to binary ' + op + ' (struct)', ln);
        return node('cmp', T.int, { op, l, r, ptr: isPtr(l.ty) || isPtr(r.ty), line: ln });
      }
      if (op === '+' || op === '-') {
        if (isPtr(l.ty) && isInt(r.ty)) return node('ptradd', l.ty, { op, l, r, stride: cells(target(l.ty)), line: ln });
        if (op === '+' && isInt(l.ty) && isPtr(r.ty)) return node('ptradd', r.ty, { op, l: r, r: l, stride: cells(target(r.ty)), line: ln });
        if (op === '-' && isPtr(l.ty) && isPtr(r.ty)) return node('ptrdiff', T.long, { l, r, stride: cells(target(l.ty)), line: ln });
      }
      if (!isArith(l.ty) || !isArith(r.ty)) err('invalid operands to binary ' + op + ' (have ' + tname(l.ty) + ' and ' + tname(r.ty) + ')', ln);
      if (['%', '<<', '>>', '&', '|', '^'].includes(op) && (isFloat(l.ty) || isFloat(r.ty))) err('invalid operands to binary ' + op + ' (floating point)', ln);
      const ty = (op === '<<' || op === '>>') ? (l.ty.k === 'long' ? l.ty : (l.ty.k === 'int' && l.ty.u ? T.uint : T.int)) : arithResult(l.ty, r.ty);
      return node('bin', ty, { op, l, r, line: ln });
    }
    function unary() {
      const t = peek();
      if (!t) err('expected an expression');
      if (t.t === 'p') {
        switch (t.v) {
          case '++': case '--': { p++; const e = unary(); checkLvalue(e, t.v); return node('preinc', e.ty, { op: t.v, e, stride: isPtr(e.ty) ? cells(target(e.ty)) : 1, line: t.line }); }
          case '-': case '+': { p++; const e = decay(cast()); if (!isArith(e.ty)) err('wrong type argument to unary ' + t.v, t.line); return node('neg', isFloat(e.ty) ? T.double : e.ty.k === 'long' ? e.ty : T.int, { op: t.v, e }); }
          case '!': { p++; return node('not', T.int, { e: decay(cast()) }); }
          case '~': { p++; const e = decay(cast()); return node('bnot', e.ty.k === 'long' ? e.ty : T.int, { e }); }
          case '*': {
            p++; const e = decay(cast());
            if (!isPtr(e.ty)) err('invalid type argument of unary "*" (have ' + tname(e.ty) + ')', t.line);
            if (e.ty.to.k === 'fn') return e;
            if (e.ty.to.k === 'void') err('dereferencing a void* pointer (cast it first)', t.line);
            return node('deref', e.ty.to, { e, line: t.line });
          }
          case '&': {
            p++; const e = cast();
            if (e.k === 'id' && e.decl.kind === 'fn') return node('fnptr', ptr(e.ty), { e });
            checkLvalue(e, '&');
            if (e.k === 'id') e.decl.addrTaken = true;
            return node('addr', ptr(e.ty), { e, line: t.line });
          }
          case '(':
            if (startsType(1)) {
              const save = p; p++;
              const ty = typeName();
              expect(')');
              if (is('{')) { p = save; break; } // compound literal not supported -> falls to error
              const e = decay(cast());
              return node('cast', ty, { e, line: t.line });
            }
            break;
        }
      }
      if (t.t === 'kw' && t.v === 'sizeof') {
        p++;
        if (is('(') && startsType(1)) { p++; const ty = typeName(); expect(')'); return node('num', T.ulong, { v: sizeOf(ty) }); }
        const e = unary();
        return node('num', T.ulong, { v: sizeOf(e.ty) });
      }
      return postfix(primary());
    }
    function cast() { return unary(); }
    function postfix(e) {
      for (;;) {
        const t = peek();
        if (!t || t.t !== 'p') return e;
        if (t.v === '[') {
          p++; const idx = decay(expr()); expect(']');
          let base = decay(e), i = idx;
          if (isInt(base.ty) && isPtr(idx.ty)) { base = idx; i = decay(e); }
          if (!isPtr(base.ty)) err('subscripted value is neither array nor pointer', t.line);
          if (!isInt(i.ty)) err('array subscript is not an integer', t.line);
          e = node('index', base.ty.to, { base, i, stride: cells(base.ty.to), line: t.line });
        } else if (t.v === '(') {
          p++;
          const args = [];
          if (!is(')')) { do { args.push(decay(assign())); } while (accept(',')); }
          expect(')');
          e = makeCall(e, args, t.line);
        } else if (t.v === '.' || t.v === '->') {
          p++;
          const f = toks[p++];
          if (!f || f.t !== 'id') err('expected a field name', t.line);
          let st = e.ty;
          if (t.v === '->') { if (!isPtr(e.ty) || !isStruct(target(e.ty))) err("invalid type argument of '->' (have " + tname(e.ty) + ')', t.line); st = target(e.ty); }
          else if (!isStruct(st)) err("request for member '" + f.v + "' in something not a structure", t.line);
          if (!st.fields) err('dereferencing an incomplete struct type ' + tname(st), t.line);
          const field = st.fields.find(x => x.name === f.v);
          if (!field) err(tname(st) + " has no member named '" + f.v + "'", t.line);
          e = node(t.v === '.' ? 'member' : 'arrow', field.ty, { e: t.v === '->' ? decay(e) : e, field: f.v, union: st.union, st, line: t.line });
        } else if (t.v === '++' || t.v === '--') {
          p++; checkLvalue(e, t.v);
          e = node('postinc', e.ty, { op: t.v, e, stride: isPtr(e.ty) ? cells(target(e.ty)) : 1, line: t.line });
        } else return e;
      }
    }
    function makeCall(callee, args, ln) {
      if (callee.k === 'id' && callee.decl.kind === 'builtin') return node('builtin', builtinType(callee.name, args), { name: callee.name, args, line: ln });
      let fty = callee.ty;
      if (isPtr(fty) && fty.to.k === 'fn') fty = fty.to;
      if (!isFn(fty)) err('called object is not a function or function pointer', ln);
      if (!fty.variadic && args.length !== fty.params.length) err((args.length < fty.params.length ? 'too few' : 'too many') + " arguments to function" + (callee.name ? " '" + callee.name + "'" : '') + ' (expected ' + fty.params.length + ', have ' + args.length + ')', ln);
      if (fty.variadic && args.length < fty.params.length) err('too few arguments to function' + (callee.name ? " '" + callee.name + "'" : ''), ln);
      args.forEach((a, i) => { if (fty.params[i]) checkAssignable(fty.params[i], a, ln); });
      return node('call', fty.ret, { callee: callee.k === 'id' && callee.decl.kind === 'fn' ? callee : decay(callee), direct: callee.k === 'id' && callee.decl.kind === 'fn', fty, args, line: ln });
    }
    function builtinType(name, args) {
      if (['malloc', 'calloc', 'realloc'].includes(name)) return ptr(T.void);
      if (['strcpy', 'strncpy', 'strcat', 'strncat', 'strchr', 'strrchr', 'strstr', 'strdup', 'strtok', 'strrev', 'strupr', 'strlwr', 'gets', 'fgets', 'memset', 'memcpy', 'memmove'].includes(name)) return ptr(name.startsWith('mem') ? T.void : T.char);
      if (name === 'bsearch') return ptr(T.void);
      if (['sqrt', 'sqrtf', 'cbrt', 'pow', 'powf', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'exp', 'exp2', 'log', 'log10', 'log2', 'floor', 'ceil', 'round', 'trunc', 'fmod', 'hypot', 'fmax', 'fmin', 'fabs', 'fabsf', 'atof', 'strtod', 'difftime'].includes(name)) return T.double;
      if (['strlen', 'time', 'clock', 'atol', 'atoll', 'strtol', 'labs', 'llabs', 'lround'].includes(name)) return T.long;
      if (name === 'max' || name === 'min') return args.length === 2 && (isFloat(args[0].ty) || isFloat(args[1].ty)) ? T.double : T.int;
      if (['free', 'srand', 'exit', 'abort', 'qsort', 'perror', 'assert'].includes(name)) return T.void;
      return T.int;
    }
    function primary() {
      const t = toks[p++];
      if (!t) err('expected an expression');
      if (t.t === 'num') return node('num', t.ty, { v: t.v, line: t.line });
      if (t.t === 'str') {
        const bytes = t.bytes.map(b => (b << 24) >> 24).concat([0]);
        strings.push(bytes);
        return node('str', arr(T.char, bytes.length), { bytes, line: t.line });
      }
      if (t.t === 'id') {
        let d = lookup(t.v);
        if (!d) {
          if (t.v in STREAMS) return node('num', ptr(T.void), { v: STREAMS[t.v], stream: true, line: t.line });
          if (BUILTINS.has(t.v)) return node('id', T.int, { name: t.v, decl: { kind: 'builtin' }, line: t.line });
          if (is('(')) {
            // implicit declaration (C89) - must be defined later in the file
            d = { kind: 'fn', name: t.v, ty: { k: 'fn', ret: T.int, params: [], variadic: true }, implicit: true, line: t.line };
            scopes[0].set(t.v, d);
          } else err("'" + t.v + "' undeclared (first use in this function)", t.line);
        }
        if (d.kind === 'enum') return node('num', T.int, { v: d.value, line: t.line });
        if (d.kind === 'typedef') err("unexpected type name '" + t.v + "'", t.line);
        return node('id', d.ty, { name: t.v, decl: d, line: t.line });
      }
      if (t.t === 'p' && t.v === '(') { const e = expr(); expect(')'); return e; }
      err('expected an expression before "' + (t.v !== undefined ? t.v : 'string') + '"', t.line);
    }

    /* ---- statements ---- */
    function statement() {
      const t = peek();
      if (!t) err('unexpected end of file');
      const ln = t.line;
      if (t.t === 'p' && t.v === '{') return compound(true);
      if (t.t === 'p' && t.v === ';') { p++; return { k: 'empty', line: ln }; }
      if (t.t === 'kw') {
        switch (t.v) {
          case 'if': { p++; expect('('); const c = decay(expr()); expect(')'); const a = statement(); let b = null; if (accept('else')) b = statement(); return { k: 'if', c, a, b, line: ln }; }
          case 'while': { p++; expect('('); const c = decay(expr()); expect(')'); fnCtx.loops++; const body = statement(); fnCtx.loops--; return { k: 'while', c, body, line: ln }; }
          case 'do': { p++; fnCtx.loops++; const body = statement(); fnCtx.loops--; expect('while'); expect('('); const c = decay(expr()); expect(')'); expect(';'); return { k: 'do', c, body, line: ln }; }
          case 'for': {
            p++; expect('('); pushScope();
            let init = null;
            if (startsType()) init = declaration(false);
            else { if (!is(';')) init = { k: 'expr', e: expr(), line: ln }; expect(';'); }
            const c = is(';') ? null : decay(expr()); expect(';');
            const step = is(')') ? null : expr(); expect(')');
            fnCtx.loops++; const body = statement(); fnCtx.loops--;
            popScope();
            return { k: 'for', init, c, step, body, line: ln };
          }
          case 'switch': {
            p++; expect('('); const e = decay(expr()); expect(')');
            if (!isInt(e.ty)) err('switch quantity not an integer', ln);
            fnCtx.switches++;
            const body = statement();
            fnCtx.switches--;
            return { k: 'switch', e, body, line: ln };
          }
          case 'case': { p++; const v = constExpr(); expect(':'); return { k: 'case', v, line: ln }; }
          case 'default': { p++; expect(':'); return { k: 'default', line: ln }; }
          case 'break': p++; expect(';'); if (!fnCtx.loops && !fnCtx.switches) err('break statement not within loop or switch', ln); return { k: 'break', line: ln };
          case 'continue': p++; expect(';'); if (!fnCtx.loops) err('continue statement not within a loop', ln); return { k: 'continue', line: ln };
          case 'return': {
            p++;
            const e = is(';') ? null : decay(expr());
            expect(';');
            if (e && fnCtx.ret.k === 'void' && e.ty.k !== 'void') err("'return' with a value, in function returning void", ln);
            return { k: 'return', e, line: ln };
          }
          case 'goto': err('goto is not supported by the offline C interpreter (use the online gcc runner)', ln);
        }
      }
      if (startsType()) return declaration(false);
      if (t.t === 'id' && is(':', 1)) err('labels / goto are not supported offline', ln);
      const e = expr();
      expect(';');
      return { k: 'expr', e, line: ln };
    }
    function compound(scoped) {
      const ln = expect('{').line;
      if (scoped) pushScope();
      const items = [];
      while (!is('}')) { if (!peek()) err('expected "}" at end of input', ln); items.push(statement()); }
      p++;
      if (scoped) popScope();
      return { k: 'block', items, line: ln };
    }
    function initializer(ty) {
      if (is('{')) {
        const ln = line(); p++;
        const items = [];
        while (!is('}')) {
          if (is('.') && peek(1) && peek(1).t === 'id') { p++; const name = toks[p++].v; expect('='); items.push({ field: name, init: initializer(null) }); }
          else if (is('[')) { p++; const idx = constExpr(); expect(']'); expect('='); items.push({ index: idx, init: initializer(null) }); }
          else items.push({ init: initializer(null) });
          if (!accept(',')) break;
        }
        expect('}');
        return { list: items, line: ln };
      }
      return { e: decay(assign()) };
    }
    function declaration(top) {
      const ln = line();
      const spec = declSpec();
      if (!spec) err('expected a type');
      const decls = [];
      if (is(';')) { p++; return { k: 'decl', decls, line: ln }; }
      for (;;) {
        const d = declarator(spec.ty);
        if (!d.name) err('expected an identifier');
        if (spec.typedef) { declare(d.name, { kind: 'typedef', ty: d.ty }, d.line); }
        else if (d.ty.k === 'fn') {
          const existing = lookup(d.name);
          const fd = existing && existing.kind === 'fn' ? existing : declare(d.name, { kind: 'fn', name: d.name, ty: d.ty, line: d.line }, d.line);
          if (fd.implicit) { fd.ty = d.ty; fd.implicit = false; }
          if (top && is('{')) {
            if (fd.body) err("redefinition of function '" + d.name + "'", d.line);
            fd.ty = d.ty;
            functionBody(fd, d);
            return { k: 'fndef', line: ln };
          }
        } else {
          if (d.ty.k === 'void') err("variable '" + d.name + "' declared void", d.line);
          let init = null;
          if (accept('=')) init = initializer(d.ty);
          let ty = d.ty;
          if (ty.k === 'arr' && ty.n == null) {
            if (init && init.list) ty = arr(ty.of, init.list.reduce((mx, it, i) => Math.max(mx, (it.index !== undefined ? it.index : i) + 1), 0) / (ty.of.k === 'arr' ? 1 : 1));
            else if (init && init.e && init.e.k === 'decay' && init.e.e.k === 'str') ty = arr(ty.of, init.e.e.bytes.length);
            else if (!spec.isExtern) err("array size missing in '" + d.name + "'", d.line);
          }
          if (isStruct(ty) && !ty.fields) err("storage size of '" + d.name + "' isn't known", d.line);
          const decl = declare(d.name, { kind: 'var', ty, name: d.name, isStatic: spec.isStatic && !top, extern: spec.isExtern }, d.line);
          if (decl.ty !== ty && decl.ty.k === 'arr' && ty.k === 'arr' && decl.ty.n == null) decl.ty = ty;
          if (decl.isStatic) { decl.global = true; decl.slot = globals.length; globals.push(decl); }
          decls.push({ decl, init, line: d.line });
        }
        if (!accept(',')) break;
      }
      expect(';');
      return { k: 'decl', decls, line: ln };
    }
    function functionBody(fd, d) {
      const outer = fnCtx;
      fnCtx = { nslots: 0, ret: d.ty.ret, loops: 0, switches: 0, name: d.name };
      pushScope();
      const params = (d.params ? d.params.params : []).map(pr => {
        if (!pr.name) return { decl: null, ty: pr.ty };
        return { decl: declare(pr.name, { kind: 'var', ty: pr.ty, name: pr.name }, pr.line), ty: pr.ty };
      });
      const body = compound(false);
      popScope();
      fd.body = body; fd.params = params; fd.nslots = fnCtx.nslots;
      functions.set(d.name, fd);
      fnCtx = outer;
    }

    const topDecls = [];
    while (p < toks.length) {
      if (accept(';')) continue;
      if (!startsType() && peek().t === 'id' && is('(', 1)) {
        // old-style "main() { ... }" without a return type
        toks.splice(p, 0, { t: 'kw', v: 'int', line: peek().line });
      }
      if (!startsType()) err('expected a declaration (type name), got "' + (peek().v || peek().t) + '"');
      const d = declaration(true);
      if (d.k === 'decl' && d.decls.length) topDecls.push(d);
    }
    for (const [, d] of scopes[0]) {
      if (d.kind === 'fn' && d.implicit && !d.body) err("implicit declaration of function '" + d.name + "' (it is never defined)", d.line);
    }
    return { functions, globals, topDecls, compileExpr };
  }

  /* ------------------------- runtime + compiler -------------------------- */
  let R = null; // current runtime (line, io, frame helpers)
  const BRK = 1, CONT = 2, RET = 3;
  function fault(msg) { throw new CError(msg, R ? R.line : 0); }
  function segv(what) { fault('Segmentation fault (' + what + ')'); }

  function makeStorage(ty) {
    if (ty.k === 'arr') {
      const n = cells(ty); const leaf = leafType(ty);
      const a = new Array(n);
      if (isStruct(leaf)) for (let i = 0; i < n; i++) a[i] = makeStruct(leaf);
      else a.fill(leaf.k === 'ptr' ? null : 0);
      return a;
    }
    if (isStruct(ty)) return makeStruct(ty);
    return ty.k === 'ptr' ? null : 0;
  }
  function leafType(ty) { while (ty.k === 'arr') ty = ty.of; return ty; }
  function makeStruct(st) {
    const o = { __st: st };
    if (st.fields) for (const f of st.fields) o[f.name] = makeStorage(f.ty);
    return o;
  }
  function cloneVal(v) {
    if (Array.isArray(v)) return v.map(cloneVal);
    if (v && typeof v === 'object' && v.__st) { const o = { __st: v.__st }; for (const k in v) if (k !== '__st') o[k] = cloneVal(v[k]); return o; }
    return v;
  }
  function arrPtr(a) { return a.__p || (a.__p = { m: a, o: 0 }); }
  // scalars/structs whose address is taken live in a 1-cell box so pointers can alias them;
  // all others are stored unboxed directly in the frame slot (much faster)
  const boxed = d => !!d.addrTaken;
  const condOf = e => { const c = compileExpr(e); return isFloat(e.ty) ? f => c(f) !== 0 : c; };

  function compileExpr(e) {
    switch (e.k) {
      case 'num': { const v = e.v; if (e.stream) return () => ({ stream: v, m: [], o: 0 }); return () => v; }
      case 'str': { const bytes = e.bytes; return () => arrPtr(bytes); }
      case 'id': {
        const d = e.decl;
        if (d.kind === 'fn') return () => ({ fn: d });
        if (d.kind === 'builtin') return () => ({ builtin: e.name });
        const slot = d.slot;
        if (e.ty.k === 'arr' || !boxed(d)) return d.global ? () => R.G[slot] : f => f[slot];
        return d.global ? () => R.G[slot][0] : f => f[slot][0];
      }
      case 'decay': {
        const inner = e.e;
        if (inner.k === 'str') return compileExpr(inner);
        if (inner.k === 'id') {
          const d = inner.decl; const slot = d.slot;
          return d.global ? () => arrPtr(R.G[slot]) : f => arrPtr(f[slot]);
        }
        const ref = compileRef(inner);
        return f => { const r = ref(f); const v = r[0][r[1]]; if (Array.isArray(v)) return arrPtr(v); return { m: r[0], o: r[1] }; };
      }
      case 'fnptr': { const inner = e.e; if (inner.k === 'id' && inner.decl.kind === 'fn') { const d = inner.decl; return () => ({ fn: d }); } return compileExpr(inner); }
      case 'comma': { const l = compileExpr(e.l), r = compileExpr(e.r); return f => { l(f); return r(f); }; }
      case 'cast': {
        const v = compileExpr(e.e);
        if (e.ty.k === 'void') return f => { v(f); return 0; };
        if (isPtr(e.ty)) { if (isInt(e.e.ty)) return f => { const x = v(f); return x === 0 ? null : x; }; return v; }
        if (isStruct(e.ty)) return v;
        const c = conv(e.ty);
        if (isPtr(e.e.ty)) return f => c(ptrToNum(v(f)));
        return f => c(v(f));
      }
      case 'assign': return compileAssign(e);
      case 'cond': {
        const c = compileExpr(e.c), a = compileExpr(e.a), b = compileExpr(e.b);
        const ca = isArith(e.ty) ? conv(e.ty) : x => x;
        return f => (truth(c(f)) ? ca(a(f)) : ca(b(f)));
      }
      case 'logic': {
        const l = compileExpr(e.l), r = compileExpr(e.r);
        return e.op === '&&' ? f => (truth(l(f)) && truth(r(f)) ? 1 : 0) : f => (truth(l(f)) || truth(r(f)) ? 1 : 0);
      }
      case 'cmp': {
        const l = compileExpr(e.l), r = compileExpr(e.r);
        if (e.ptr) {
          const eq = (a, b) => (a === b) || (a && b && ((a.m === b.m && a.o === b.o) || (a.fn && a.fn === b.fn))) || (!a && !b) || (a === 0 && b === null) || (a === null && b === 0);
          const ord = (a, b) => { if (!a || !b) return (a ? 1 : 0) - (b ? 1 : 0); if (a.m !== b.m) return ptrToNum(a) - ptrToNum(b); return a.o - b.o; };
          switch (e.op) {
            case '==': return f => (eq(l(f), r(f)) ? 1 : 0); case '!=': return f => (eq(l(f), r(f)) ? 0 : 1);
            case '<': return f => (ord(l(f), r(f)) < 0 ? 1 : 0); case '>': return f => (ord(l(f), r(f)) > 0 ? 1 : 0);
            case '<=': return f => (ord(l(f), r(f)) <= 0 ? 1 : 0); case '>=': return f => (ord(l(f), r(f)) >= 0 ? 1 : 0);
          }
        }
        const ct = arithResult(e.l.ty, e.r.ty);
        const cl = ct.u ? conv(ct) : null;
        const L = cl ? f => cl(l(f)) : l, Rr = cl ? f => cl(r(f)) : r;
        switch (e.op) {
          case '==': return f => (L(f) === Rr(f) ? 1 : 0); case '!=': return f => (L(f) !== Rr(f) ? 1 : 0);
          case '<': return f => (L(f) < Rr(f) ? 1 : 0); case '>': return f => (L(f) > Rr(f) ? 1 : 0);
          case '<=': return f => (L(f) <= Rr(f) ? 1 : 0); case '>=': return f => (L(f) >= Rr(f) ? 1 : 0);
        }
        break;
      }
      case 'bin': return compileBin(e.op, compileExpr(e.l), compileExpr(e.r), e.ty, e.l.ty, e.r.ty);
      case 'ptradd': {
        const l = compileExpr(e.l), r = compileExpr(e.r); const s = e.stride; const neg = e.op === '-';
        return f => { const pp = l(f); const n = r(f); if (!pp) { if (n === 0) return pp; segv('arithmetic on a NULL pointer'); } if (typeof pp.o !== 'number') segv('pointer arithmetic outside an array'); return { m: pp.m, o: pp.o + (neg ? -n : n) * s }; };
      }
      case 'ptrdiff': { const l = compileExpr(e.l), r = compileExpr(e.r); const s = e.stride; return f => { const a = l(f), b = r(f); if (!a || !b) segv('NULL pointer subtraction'); return Math.trunc((a.o - b.o) / s); }; }
      case 'neg': { const v = compileExpr(e.e); const c = conv(e.ty); return e.op === '-' ? f => c(-v(f)) : f => c(v(f)); }
      case 'not': { const v = compileExpr(e.e); return f => (truth(v(f)) ? 0 : 1); }
      case 'bnot': { const v = compileExpr(e.e); const c = conv(e.ty); return f => c(~v(f)); }
      case 'deref': case 'index': case 'member': case 'arrow': {
        const ref = compileRef(e);
        if (e.ty.k === 'arr') return f => { const r = ref(f); const v = r[0][r[1]]; if (Array.isArray(v)) return v; return r[0]; };
        if (isStruct(e.ty)) return f => { const r = ref(f); let v = r[0][r[1]]; if (!v || typeof v !== 'object') { v = makeStruct(e.ty); r[0][r[1]] = v; } return v; };
        return f => { const r = ref(f); const v = r[0][r[1]]; if (v === undefined) segv('invalid memory read'); return v; };
      }
      case 'addr': {
        const inner = e.e;
        if (inner.k === 'id') { const d = inner.decl; const slot = d.slot; if (inner.ty.k === 'arr') return d.global ? () => arrPtr(R.G[slot]) : f => arrPtr(f[slot]); return d.global ? () => ({ m: R.G[slot], o: 0 }) : f => ({ m: f[slot], o: 0 }); }
        if (inner.k === 'deref') return compileExpr(inner.e);
        const ref = compileRef(inner);
        if (inner.ty.k === 'arr') return f => { const r = ref(f); const v = r[0][r[1]]; return Array.isArray(v) ? arrPtr(v) : { m: r[0], o: r[1] }; };
        return f => { const r = ref(f); return { m: r[0], o: r[1] }; };
      }
      case 'preinc': case 'postinc': {
        const ref = compileRef(e.e); const post = e.k === 'postinc'; const d = e.op === '++' ? 1 : -1;
        if (isPtr(e.ty)) {
          const s = e.stride * d;
          return f => { const r = ref(f); const old = r[0][r[1]]; if (!old) segv('increment of a NULL pointer'); const nv = { m: old.m, o: old.o + s }; r[0][r[1]] = nv; return post ? old : nv; };
        }
        const c = conv(e.ty);
        if (e.e.k === 'id' && !boxed(e.e.decl)) {
          const dd = e.e.decl; const slot = dd.slot;
          if (dd.global) return post ? () => { const G = R.G; const old = G[slot]; G[slot] = c(old + d); return old; } : () => { const G = R.G; return (G[slot] = c(G[slot] + d)); };
          return post ? f => { const old = f[slot]; f[slot] = c(old + d); return old; } : f => (f[slot] = c(f[slot] + d));
        }
        if (e.e.k === 'id') {
          const dd = e.e.decl; const slot = dd.slot;
          if (dd.global) return post ? () => { const b = R.G[slot]; const old = b[0]; b[0] = c(old + d); return old; } : () => { const b = R.G[slot]; return (b[0] = c(b[0] + d)); };
          return post ? f => { const b = f[slot]; const old = b[0]; b[0] = c(old + d); return old; } : f => { const b = f[slot]; return (b[0] = c(b[0] + d)); };
        }
        return f => { const r = ref(f); const old = r[0][r[1]]; if (old === undefined) segv('invalid memory access'); const nv = c(old + d); r[0][r[1]] = nv; return post ? old : nv; };
      }
      case 'call': return compileCall(e);
      case 'builtin': return compileBuiltin(e);
    }
    throw new CError('cannot compile expression ' + e.k, e.line);
  }
  const truth = v => !!v;

  function compileBin(op, l, r, ty, lt, rt) {
    const fl = isFloat(ty);
    const c = conv(ty);
    const isI32 = ty.k === 'int' && !ty.u;
    switch (op) {
      case '+': return isI32 ? f => (l(f) + r(f)) | 0 : f => c(l(f) + r(f));
      case '-': return isI32 ? f => (l(f) - r(f)) | 0 : f => c(l(f) - r(f));
      case '*': return isI32 ? f => Math.imul(l(f), r(f)) : ty.k === 'int' ? f => Math.imul(l(f), r(f)) >>> 0 : f => c(l(f) * r(f));
      case '/':
        if (fl) return f => l(f) / r(f);
        if (isI32) return f => { const a = l(f), b = r(f); if (b === 0) fault('Floating point exception (integer division by zero)'); return (a / b) | 0; };
        return f => { const b = r(f); if (b === 0) fault('Floating point exception (integer division by zero)'); return c(Math.trunc(l(f) / b)); };
      case '%': if (isI32) return f => { const a = l(f), b = r(f); if (b === 0) fault('Floating point exception (integer modulo by zero)'); return (a % b) | 0; };
        return f => { const b = r(f); if (b === 0) fault('Floating point exception (integer modulo by zero)'); return c(l(f) % b); };
      case '<<': return ty.k === 'long' ? f => c(l(f) * Math.pow(2, r(f))) : f => c(l(f) << r(f));
      case '>>': return ty.k === 'long' ? f => c(Math.floor(l(f) / Math.pow(2, r(f)))) : ty.u ? f => c(l(f) >>> r(f)) : f => c(l(f) >> r(f));
      case '&': return ty.k === 'long' ? f => c(Number(BigInt.asIntN(64, BigInt(l(f)) & BigInt(r(f))))) : f => c(l(f) & r(f));
      case '|': return ty.k === 'long' ? f => c(Number(BigInt.asIntN(64, BigInt(l(f)) | BigInt(r(f))))) : f => c(l(f) | r(f));
      case '^': return ty.k === 'long' ? f => c(Number(BigInt.asIntN(64, BigInt(l(f)) ^ BigInt(r(f))))) : f => c(l(f) ^ r(f));
    }
    void lt; void rt;
    throw new CError('bad operator ' + op, 0);
  }

  // reference: f => [container, key]
  function compileRef(e) {
    switch (e.k) {
      case 'id': {
        const d = e.decl; const slot = d.slot;
        if (d.kind !== 'var') throw new CError("'" + e.name + "' is not a variable", e.line);
        if (e.ty.k === 'arr' || !boxed(d)) return d.global ? () => [R.G, slot] : f => [f, slot];
        return d.global ? () => [R.G[slot], 0] : f => [f[slot], 0];
      }
      case 'deref': {
        const pv = compileExpr(e.e);
        return f => { const pp = pv(f); if (!pp) segv('NULL pointer dereference'); if (pp.stream !== undefined) segv('dereferencing a FILE*'); return [pp.m, pp.o]; };
      }
      case 'index': {
        const base = compileExpr(e.base), idx = compileExpr(e.i); const s = e.stride;
        if (e.ty.k === 'arr') return f => { const pp = base(f); if (!pp) segv('NULL pointer dereference'); return [pp.m, pp.o + idx(f) * s, true]; };
        return f => {
          const pp = base(f);
          if (!pp) segv('NULL pointer dereference');
          const o = pp.o + idx(f) * s;
          if (o < 0 || o >= pp.m.length) segv('array index ' + ((o - pp.o) / s) + ' out of bounds');
          return [pp.m, o];
        };
      }
      case 'member': {
        const obj = compileExpr(e.e); const name = e.field;
        return f => { const o = obj(f); return [o, name]; };
      }
      case 'arrow': {
        const pv = compileExpr(e.e); const name = e.field; const st = e.st;
        return f => {
          const pp = pv(f);
          if (!pp) segv("NULL pointer dereference with '->'");
          let o = pp.m[pp.o];
          if (o === undefined) segv('invalid struct pointer');
          if (!o || typeof o !== 'object') { o = makeStruct(st); pp.m[pp.o] = o; }
          return [o, name];
        };
      }
    }
    throw new CError('lvalue required', e.line);
  }

  function compileAssign(e) {
    const lt = e.l.ty;
    const rv = compileExpr(e.r);
    if (e.op === '=') {
      let val;
      if (isStruct(lt)) val = f => cloneVal(rv(f));
      else if (isPtr(lt)) val = isInt(e.r.ty) ? f => { const x = rv(f); return x === 0 ? null : x; } : rv;
      else { const c = conv(lt); val = isPtr(e.r.ty) ? f => c(ptrToNum(rv(f))) : f => c(rv(f)); }
      if (e.l.k === 'id' && lt.k !== 'arr') {
        const d = e.l.decl; const slot = d.slot;
        if (!boxed(d)) return d.global ? f => (R.G[slot] = val(f)) : f => (f[slot] = val(f));
        return d.global ? f => (R.G[slot][0] = val(f)) : f => (f[slot][0] = val(f));
      }
      const ref = compileRef(e.l);
      return f => { const r = ref(f); const v = val(f); r[0][r[1]] = v; return v; };
    }
    const op = e.op.slice(0, -1);
    const ref = compileRef(e.l);
    let combine;
    if (isPtr(lt) && (op === '+' || op === '-')) {
      const s = cells(target(lt)); const neg = op === '-';
      combine = (a, b) => { if (!a) segv('arithmetic on a NULL pointer'); return { m: a.m, o: a.o + (neg ? -b : b) * s }; };
    } else {
      const ty = (op === '<<' || op === '>>') ? lt : arithResult(lt, e.r.ty);
      const fn = compileBin(op, f => f.a, f => f.b, ty, lt, e.r.ty);
      const c = conv(lt);
      const tmp = { a: 0, b: 0 };
      combine = (a, b) => { tmp.a = a; tmp.b = b; return c(fn(tmp)); };
    }
    return f => { const r = ref(f); const b = rv(f); const a = r[0][r[1]]; if (a === undefined) segv('invalid memory access'); const v = combine(a, b); r[0][r[1]] = v; return v; };
  }

  function argConverter(ty) {
    if (!ty) return v => (Array.isArray(v) ? arrPtr(v) : v);
    if (isStruct(ty)) return cloneVal;
    if (isPtr(ty)) return v => (v === 0 ? null : v);
    return conv(ty);
  }
  function compileCall(e) {
    const args = e.args.map(compileExpr);
    const convs = e.args.map((a, i) => argConverter(e.fty.params[i]));
    const nargs = args.length;
    let getFn;
    if (e.direct) { const d = e.callee.decl; getFn = () => d; }
    else { const cv = compileExpr(e.callee); getFn = f => { const v = cv(f); if (!v) segv('call through a NULL function pointer'); if (v.builtin) return v; if (!v.fn) segv('call through an invalid function pointer'); return v.fn; }; }
    return f => {
      const fd = getFn(f);
      const vals = new Array(nargs);
      for (let i = 0; i < nargs; i++) vals[i] = convs[i](args[i](f));
      if (fd.builtin) return R.callBuiltinByName(fd.builtin, vals);
      return invoke(fd, vals);
    };
  }
  function invoke(fd, vals) {
    if (!fd.body) { const real = R.functions && R.functions.get(fd.name); if (!real) fault("undefined reference to '" + fd.name + "'"); fd = real; }
    if (!fd.compiled) compileFunction(fd);
    const frame = new Array(fd.nslots + 1).fill(0);
    const ps = fd.params;
    for (let i = 0; i < ps.length; i++) { const pd = ps[i].decl; if (pd) frame[pd.slot] = pd.addrTaken ? [vals[i]] : vals[i]; }
    const savedLine = R.line;
    if (++R.depth > 20000) fault('Stack overflow (recursion too deep)');
    const sig = fd.compiled(frame);
    R.depth--;
    R.line = savedLine;
    if (sig === RET) return frame[fd.nslots];
    return fd.ty.ret.k === 'void' ? undefined : 0;
  }
  function compileFunction(fd) {
    fd.compiled = () => RET; // guard for recursion during compile
    const body = compileStmt(fd.body, fd);
    const rc = fd.ty.ret.k === 'void' ? null : isStruct(fd.ty.ret) ? cloneVal : isPtr(fd.ty.ret) ? (v => (v === 0 ? null : v)) : conv(fd.ty.ret);
    fd.retConv = rc;
    fd.compiled = body;
  }

  function compileInit(decl, init, line) {
    const ty = decl.ty;
    const slot = decl.slot;
    const store = decl.global ? () => R.G : f => f;
    if (ty.k === 'arr') {
      if (!init) return f => { store(f)[slot] = makeStorage(ty); };
      if (init.e) {
        // char s[] = "text" / char s[20] = "text"
        if (init.e.k === 'decay' && init.e.e.k === 'str' && (ty.of.k === 'char')) {
          const bytes = init.e.e.bytes; const n = cells(ty);
          return f => { const a = makeStorage(ty); for (let i = 0; i < Math.min(n, bytes.length); i++) a[i] = bytes[i]; store(f)[slot] = a; };
        }
        throw new CError('invalid initializer for array', line);
      }
      const filler = listFiller(ty, init.list, line);
      return f => { const a = makeStorage(ty); filler(f, a, 0); store(f)[slot] = a; };
    }
    if (isStruct(ty)) {
      const B = boxed(decl);
      const put = B ? (f, v) => { store(f)[slot] = [v]; } : (f, v) => { store(f)[slot] = v; };
      if (!init) return f => put(f, makeStruct(ty));
      if (init.e) { const v = compileExpr(init.e); return f => put(f, cloneVal(v(f))); }
      const filler = structFiller(ty, init.list, line);
      return f => { const o = makeStruct(ty); filler(f, o); put(f, o); };
    }
    const B = boxed(decl);
    if (!init) { const z = ty.k === 'ptr' ? null : 0; return B ? f => { store(f)[slot] = [z]; } : f => { store(f)[slot] = z; }; }
    let e = init.e;
    if (init.list) { if (!init.list.length) { const z = ty.k === 'ptr' ? null : 0; return B ? f => { store(f)[slot] = [z]; } : f => { store(f)[slot] = z; }; } e = init.list[0].init.e; }
    const v = compileExpr(e);
    const c = isPtr(ty) ? (x => (x === 0 ? null : x)) : (isPtr(e.ty) ? (x => conv(ty)(ptrToNum(x))) : conv(ty));
    if (decl.global) return B ? () => { R.G[slot] = [c(v(null))]; } : () => { R.G[slot] = c(v(null)); };
    return B ? f => { f[slot] = [c(v(f))]; } : f => { f[slot] = c(v(f)); };
  }
  function listFiller(ty, list, line) {
    // fills array storage `a` starting at offset `base`
    const elem = ty.of; const stride = cells(elem); const n = ty.n;
    const steps = [];
    let idx = 0;
    const flat = [];
    for (const it of list) {
      if (it.index !== undefined) idx = it.index;
      if (n != null && idx >= n) throw new CError('excess elements in array initializer', line);
      if (elem.k === 'arr') {
        if (it.init.list) { const sub = listFiller(elem, it.init.list, line); const at = idx; steps.push((f, a, base) => sub(f, a, base + at * stride)); idx++; }
        else flat.push(it); // brace elision: flat list for multi-dim arrays
      } else if (isStruct(elem)) {
        const at = idx;
        if (it.init.list) { const sub = structFiller(elem, it.init.list, line); steps.push((f, a, base) => { const o = makeStruct(elem); sub(f, o); a[base + at] = o; }); }
        else { const v = compileExpr(it.init.e); steps.push((f, a, base) => { a[base + at] = cloneVal(v(f)); }); }
        idx++;
      } else {
        const at = idx;
        if (it.init.list) throw new CError('braces around scalar initializer', line);
        if (elem.k === 'char' && it.init.e.k === 'decay' && it.init.e.e.k === 'str') throw new CError('invalid initializer', line);
        const v = compileExpr(it.init.e); const c = isPtr(elem) ? (x => (x === 0 ? null : x)) : conv(elem);
        steps.push((f, a, base) => { a[base + at] = c(v(f)); });
        idx++;
      }
    }
    if (flat.length) {
      const leaf = leafType(ty); const c = isPtr(leaf) ? (x => (x === 0 ? null : x)) : conv(leaf);
      const fns = flat.map(it => { if (it.init.e && it.init.e.k === 'decay' && it.init.e.e.k === 'str' && leaf.k === 'char') return null; return compileExpr(it.init.e); });
      // rows of char strings: char names[3][10] = {"ab", "cd"}
      if (fns.some(x => x === null)) {
        const rows = flat.map(it => it.init.e.e.bytes);
        steps.push((f, a, base) => { rows.forEach((b, r) => { for (let i = 0; i < Math.min(b.length, stride); i++) a[base + r * stride + i] = b[i]; }); });
      } else steps.push((f, a, base) => { fns.forEach((fn, i) => { a[base + i] = c(fn(f)); }); });
    }
    return (f, a, base) => { for (const s of steps) s(f, a, base); };
  }
  function structFiller(st, list, line) {
    const steps = []; let fi = 0;
    for (const it of list) {
      let field;
      if (it.field) { fi = st.fields.findIndex(x => x.name === it.field); if (fi < 0) throw new CError(tname(st) + " has no member named '" + it.field + "'", line); }
      field = st.fields[fi];
      if (!field) throw new CError('excess elements in struct initializer', line);
      const name = field.name; const fty = field.ty;
      if (fty.k === 'arr') {
        if (it.init.list) { const sub = listFiller(fty, it.init.list, line); steps.push((f, o) => sub(f, o[name], 0)); }
        else if (it.init.e && it.init.e.k === 'decay' && it.init.e.e.k === 'str') { const b = it.init.e.e.bytes; steps.push((f, o) => { for (let i = 0; i < Math.min(b.length, o[name].length); i++) o[name][i] = b[i]; }); }
        else throw new CError('invalid initializer for array member', line);
      } else if (isStruct(fty)) {
        if (it.init.list) { const sub = structFiller(fty, it.init.list, line); steps.push((f, o) => sub(f, o[name])); }
        else { const v = compileExpr(it.init.e); steps.push((f, o) => { o[name] = cloneVal(v(f)); }); }
      } else {
        const v = compileExpr(it.init.list ? it.init.list[0].init.e : it.init.e); const c = isPtr(fty) ? (x => (x === 0 ? null : x)) : conv(fty);
        steps.push((f, o) => { o[name] = c(v(f)); });
      }
      fi++;
      if (st.union) break;
    }
    return (f, o) => { for (const s of steps) s(f, o); };
  }

  function compileStmt(s, fd) {
    const ln = s.line;
    switch (s.k) {
      case 'empty': return () => 0;
      case 'expr': { const e = compileExpr(s.e); return f => { R.line = ln; e(f); return 0; }; }
      case 'decl': {
        const inits = s.decls.filter(d => !d.decl.extern).map(d => {
          if (d.decl.isStatic) {
            // static locals are initialised once
            const once = compileInit(d.decl, d.init, d.line); let done = false;
            return f => { if (!done) { done = true; once(f); } };
          }
          return compileInit(d.decl, d.init, d.line);
        });
        if (inits.length === 1) { const i0 = inits[0]; return f => { R.line = ln; i0(f); return 0; }; }
        return f => { R.line = ln; for (const i of inits) i(f); return 0; };
      }
      case 'block': {
        const items = s.items.map(x => compileStmt(x, fd));
        const n = items.length;
        if (n === 1) return items[0];
        return f => { for (let i = 0; i < n; i++) { const r = items[i](f); if (r) return r; } return 0; };
      }
      case 'if': {
        const c = condOf(s.c), a = compileStmt(s.a, fd), b = s.b ? compileStmt(s.b, fd) : null;
        return b ? f => { R.line = ln; return c(f) ? a(f) : b(f); } : f => { R.line = ln; return c(f) ? a(f) : 0; };
      }
      case 'while': {
        const c = condOf(s.c), body = compileStmt(s.body, fd);
        return f => { while (c(f)) { const r = body(f); if (r === BRK) break; if (r === RET) return RET; } return 0; };
      }
      case 'do': {
        const c = condOf(s.c), body = compileStmt(s.body, fd);
        return f => { do { const r = body(f); if (r === BRK) break; if (r === RET) return RET; } while (c(f)); return 0; };
      }
      case 'for': {
        const init = s.init ? compileStmt(s.init, fd) : null;
        const c = s.c ? condOf(s.c) : () => 1;
        const step = s.step ? compileExpr(s.step) : null;
        const body = compileStmt(s.body, fd);
        return f => {
          if (init) init(f);
          if (step) { for (; c(f); step(f)) { const r = body(f); if (r === BRK) break; if (r === RET) return RET; } }
          else { for (; c(f);) { const r = body(f); if (r === BRK) break; if (r === RET) return RET; } }
          return 0;
        };
      }
      case 'switch': {
        const e = compileExpr(s.e);
        const items = s.body.k === 'block' ? s.body.items : [s.body];
        const compiled = []; const cases = new Map(); let dflt = -1;
        items.forEach(it => {
          if (it.k === 'case') { if (cases.has(it.v)) throw new CError('duplicate case value ' + it.v, it.line); cases.set(it.v, compiled.length); }
          else if (it.k === 'default') dflt = compiled.length;
          else compiled.push(compileStmt(it, fd));
        });
        const n = compiled.length;
        return f => {
          R.line = ln;
          const v = e(f);
          let start = cases.has(v) ? cases.get(v) : dflt;
          if (start < 0) return 0;
          for (let i = start; i < n; i++) { const r = compiled[i](f); if (r === BRK) return 0; if (r) return r; }
          return 0;
        };
      }
      case 'case': case 'default': return () => 0; // stray labels inside nested blocks
      case 'break': return () => BRK;
      case 'continue': return () => CONT;
      case 'return': {
        if (!s.e) return () => RET;
        const e = compileExpr(s.e);
        const rt = fd.ty.ret;
        const rc = rt.k === 'void' ? (() => undefined) : isStruct(rt) ? cloneVal : isPtr(rt) ? (v => (v === 0 ? null : v)) : (isPtr(s.e.ty) ? (v => conv(rt)(ptrToNum(v))) : conv(rt));
        const rs = fd.nslots;
        return f => { R.line = ln; f[rs] = rc(e(f)); return RET; };
      }
      case 'fndef': return () => 0;
    }
    throw new CError('cannot compile statement ' + s.k, ln);
  }

  /* ------------------------------ library -------------------------------- */
  const dec = new TextDecoder();
  function cstr(pp, max) {
    if (!pp) segv('NULL string pointer');
    if (pp.stream !== undefined) segv('FILE* used as a string');
    const bytes = []; const m = pp.m; let i = pp.o; const lim = max == null ? Infinity : max;
    while (bytes.length < lim) {
      const c = m[i++];
      if (c === undefined) segv('string is not NUL-terminated (read past the end of its array)');
      if (c === 0 || c === null) break;
      if (typeof c !== 'number') segv('not a char array');
      bytes.push(c & 255);
    }
    return dec.decode(new Uint8Array(bytes));
  }
  function writeCstr(pp, s, max) {
    if (!pp) segv('NULL destination pointer');
    const bytes = enc.encode(s); const m = pp.m;
    let n = bytes.length; if (max != null) n = Math.min(n, max - 1);
    if (pp.o + n >= m.length) segv('buffer overflow: writing ' + (n + 1) + ' bytes into ' + (m.length - pp.o));
    for (let i = 0; i < n; i++) m[pp.o + i] = (bytes[i] << 24) >> 24;
    m[pp.o + n] = 0;
    return pp;
  }

  function formatC(fmt, args, startIdx) {
    let ai = startIdx || 0; let out = '';
    const next = () => { if (ai >= args.length) return 0; return args[ai++]; };
    for (let i = 0; i < fmt.length; i++) {
      const ch = fmt[i];
      if (ch !== '%') { out += ch; continue; }
      if (fmt[i + 1] === '%') { out += '%'; i++; continue; }
      const m = /^([-+ #0]*)(\*|\d+)?(?:\.(\*|\d+))?(hh|h|ll|l|L|z|j|t)?([diouxXeEfFgGcspn])/.exec(fmt.slice(i + 1));
      if (!m) { out += ch; continue; }
      i += m[0].length;
      const flags = m[1]; let width = m[2] === '*' ? next() : m[2] ? Number(m[2]) : 0; let prec = m[3] === '*' ? next() : m[3] !== undefined ? Number(m[3]) : null;
      let left = flags.includes('-'); if (width < 0) { left = true; width = -width; }
      const conv1 = m[5];
      let s; let numeric = false; let neg = false;
      const v = next();
      switch (conv1) {
        case 'd': case 'i': {
          let n = typeof v === 'number' ? Math.trunc(v) : ptrToNum(v);
          if (m[4] === 'hh') n = (n << 24) >> 24; else if (m[4] === 'h') n = (n << 16) >> 16;
          neg = n < 0; s = String(Math.abs(n)); if (Math.abs(n) >= 1e21) s = BigInt(Math.round(Math.abs(n))).toString();
          if (prec !== null) s = s.padStart(prec, '0'); numeric = true; break;
        }
        case 'u': { let n = Math.trunc(typeof v === 'number' ? v : ptrToNum(v)); if (n < 0) n += m[4] === 'l' || m[4] === 'll' || m[4] === 'z' ? 18446744073709551616 : 4294967296; s = String(n); numeric = true; break; }
        case 'x': case 'X': case 'o': {
          let n = Math.trunc(typeof v === 'number' ? v : ptrToNum(v));
          if (n < 0) n = m[4] === 'l' || m[4] === 'll' ? Number(BigInt.asUintN(64, BigInt(n))) : n >>> 0;
          s = n.toString(conv1 === 'o' ? 8 : 16); if (conv1 === 'X') s = s.toUpperCase();
          if (prec !== null) s = s.padStart(prec, '0');
          if (flags.includes('#') && n !== 0) s = (conv1 === 'o' ? '0' : conv1 === 'X' ? '0X' : '0x') + s;
          numeric = true; break;
        }
        case 'f': case 'F': { const n = +v; neg = n < 0 || Object.is(n, -0); s = isFinite(n) ? Math.abs(n).toFixed(prec === null ? 6 : prec) : (isNaN(n) ? 'nan' : 'inf'); if (flags.includes('#') && prec === 0) s += '.'; numeric = true; break; }
        case 'e': case 'E': { const n = +v; neg = n < 0; s = isFinite(n) ? expFmt(Math.abs(n), prec === null ? 6 : prec) : (isNaN(n) ? 'nan' : 'inf'); if (conv1 === 'E') s = s.toUpperCase(); numeric = true; break; }
        case 'g': case 'G': { const n = +v; neg = n < 0; s = isFinite(n) ? gFmt(Math.abs(n), prec === null ? 6 : prec, flags.includes('#')) : (isNaN(n) ? 'nan' : 'inf'); if (conv1 === 'G') s = s.toUpperCase(); numeric = true; break; }
        case 'c': s = String.fromCharCode((typeof v === 'number' ? v : 0) & 255); if (((typeof v === 'number' ? v : 0) & 255) > 127) s = dec.decode(new Uint8Array([v & 255])); break;
        case 's': s = v === null || v === 0 ? '(null)' : cstr(v, prec); break;
        case 'p': s = v ? '0x' + ptrToNum(v).toString(16).padStart(12, '0').replace(/^0+(?=.)/, '') : '(nil)'; break;
        case 'n': s = ''; break;
      }
      if (numeric) {
        const sign = neg ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
        if (flags.includes('0') && !left && (prec === null || /[fFeEgG]/.test(conv1))) s = sign + s.padStart(Math.max(0, width - sign.length), '0');
        else s = sign + s;
      }
      if (s.length < width) s = left ? s.padEnd(width) : s.padStart(width);
      out += s;
    }
    return out;
  }
  function expFmt(n, prec) {
    let s = n.toExponential(prec);
    return s.replace(/e([+-])(\d)$/, 'e$10$2');
  }
  function gFmt(n, prec, alt) {
    if (n === 0) return '0';
    const P = prec === 0 ? 1 : prec;
    const X = Math.floor(Math.log10(n));
    const ex = Number(n.toExponential(P - 1).split('e')[1]);
    let s;
    if (P > ex && ex >= -4) s = n.toFixed(Math.max(0, P - 1 - ex));
    else s = expFmt(n, P - 1);
    void X;
    if (!alt) { if (s.includes('e')) s = s.replace(/\.?0+e/, 'e'); else if (s.includes('.')) s = s.replace(/\.?0+$/, ''); }
    return s;
  }

  function makeRuntime(io) {
    let outBytes = '';
    let inBuf = null; let inPos = 0; let eof = false; let seed = 1;
    const rt = {
      line: 0, depth: 0, G: null, ticks: 0,
      out(s) { outBytes += s; if (outBytes.length > 2048 || s.includes('\n')) rt.flush(); },
      flush() { if (outBytes) { io.out(outBytes); outBytes = ''; } },
    };
    // stdin as a char stream
    function fill() {
      if (inBuf !== null && inPos < inBuf.length) return true;
      if (eof) return false;
      rt.flush();
      const l = io.readLine();
      if (l === null) { eof = true; return false; }
      inBuf = l + '\n'; inPos = 0; return true;
    }
    const peekc = () => (fill() ? inBuf[inPos] : null);
    const getc = () => (fill() ? inBuf[inPos++] : null);
    function skipWs() { for (;;) { const c = peekc(); if (c === null || !/\s/.test(c)) return c; inPos++; } }
    function scanToken(re) {
      skipWs();
      if (!fill()) return null;
      const m = re.exec(inBuf.slice(inPos));
      if (!m || !m[0]) return '';
      inPos += m[0].length;
      return m[0];
    }
    function store(pp, v, isFl) {
      if (!pp) segv('scanf into a NULL pointer (did you forget &?)');
      if (typeof pp !== 'object' || pp.m === undefined) segv('scanf argument is not a pointer (did you forget &?)');
      pp.m[pp.o] = isFl ? v : Math.trunc(v);
    }
    function scanf(fmt, ptrs, src) {
      // src: optional string source for sscanf
      let count = 0; let pi = 0;
      let sp = 0; const S = src;
      const sPeek = () => (S !== undefined ? (sp < S.length ? S[sp] : null) : peekc());
      const sGet = () => (S !== undefined ? (sp < S.length ? S[sp++] : null) : getc());
      const sSkip = () => { for (;;) { const c = sPeek(); if (c === null || !/\s/.test(c)) return c; sGet(); } };
      const sTok = re => { sSkip(); if (S !== undefined) { const m = re.exec(S.slice(sp)); if (!m || !m[0]) return sp >= S.length ? null : ''; sp += m[0].length; return m[0]; } return scanToken(re); };
      for (let i = 0; i < fmt.length; i++) {
        const ch = fmt[i];
        if (/\s/.test(ch)) { sSkip(); continue; }
        if (ch !== '%') { const c = sSkip() === ch ? sGet() : null; if (c !== ch) return count; continue; }
        const m = /^(\*)?(\d+)?(hh|h|ll|l|L|z)?([diuxofeEgGcs[])/.exec(fmt.slice(i + 1));
        if (!m) continue;
        i += m[0].length;
        const suppress = !!m[1]; const width = m[2] ? Number(m[2]) : null; const c = m[4];
        if (c === '[') {
          const close = fmt.indexOf(']', i + 2); const set = fmt.slice(i + 1, close); i = close;
          const negate = set.startsWith('^'); const chars = negate ? set.slice(1) : set;
          let s = ''; for (;;) { const k = sPeek(); if (k === null || k === '\n' && !negate) break; const inSet = chars.includes(k); if (negate ? inSet : !inSet) break; if (width && s.length >= width) break; s += sGet(); }
          if (!s) return count || (sPeek() === null ? -1 : 0);
          if (!suppress) { writeCstr(ptrs[pi++], s); count++; }
          continue;
        }
        let tok;
        if (c === 'c') { const k = sGet(); if (k === null) return count || -1; if (!suppress) { store(ptrs[pi++], k.charCodeAt(0)); count++; } continue; }
        if (c === 's') tok = sTok(width ? new RegExp('^\\S{1,' + width + '}') : /^\S+/);
        else if ('fFeEgG'.includes(c)) tok = sTok(/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?|^[+-]?(inf|nan)/i);
        else if (c === 'x') tok = sTok(/^[+-]?(0[xX])?[0-9a-fA-F]+/);
        else if (c === 'o') tok = sTok(/^[+-]?[0-7]+/);
        else tok = sTok(width ? new RegExp('^[+-]?\\d{1,' + width + '}') : /^[+-]?\d+/);
        if (tok === null) return count || -1;
        if (tok === '') return count;
        if (suppress) continue;
        const pp = ptrs[pi++];
        if (c === 's') writeCstr(pp, tok);
        else if ('fFeEgG'.includes(c)) store(pp, parseFloat(tok), true);
        else if (c === 'x') store(pp, parseInt(tok, 16));
        else if (c === 'o') store(pp, parseInt(tok, 8));
        else if (c === 'u') store(pp, Number(tok) >>> 0);
        else store(pp, Number(tok));
        count++;
      }
      return count;
    }
    function readLine(keepNl) {
      if (!fill()) return null;
      let s = inBuf.slice(inPos); inPos = inBuf.length;
      if (!keepNl) s = s.replace(/\n$/, '');
      return s;
    }
    let tokState = null;
    const heapBytes = n => { n = Math.max(0, Math.trunc(n)); if (n > 64 * 1024 * 1024) return null; return n; };
    function cmpFnCaller(fnv) {
      if (!fnv || (!fnv.fn && !fnv.builtin)) segv('invalid comparison function');
      return (a, b) => { const r = invoke(fnv.fn, [a, b]); return r; };
    }
    const B = {
      printf: a => { const s = formatC(cstr(a[0]), a, 1); rt.out(s); return enc.encode(s).length; },
      fprintf: a => { const s = formatC(cstr(a[1]), a, 2); if (a[0] && a[0].stream === 2) { rt.flush(); io.err ? io.err(s) : io.out(s); } else rt.out(s); return s.length; },
      sprintf: a => { const s = formatC(cstr(a[1]), a, 2); writeCstr(a[0], s); return s.length; },
      snprintf: a => { const s = formatC(cstr(a[2]), a, 3); if (a[1] > 0) writeCstr(a[0], s, a[1]); return s.length; },
      puts: a => { rt.out(cstr(a[0]) + '\n'); return 1; },
      fputs: a => { const s = cstr(a[0]); if (a[1] && a[1].stream === 2) { rt.flush(); (io.err || io.out)(s); } else rt.out(s); return 1; },
      putchar: a => { rt.out(String.fromCharCode(a[0] & 255)); return a[0]; },
      fputc: a => { rt.out(String.fromCharCode(a[0] & 255)); return a[0]; },
      putc: a => { rt.out(String.fromCharCode(a[0] & 255)); return a[0]; },
      perror: a => { rt.flush(); (io.err || io.out)((a[0] ? cstr(a[0]) + ': ' : '') + 'error\n'); },
      fflush: () => { rt.flush(); return 0; },
      getchar: () => { const c = getc(); return c === null ? -1 : c.charCodeAt(0); },
      getc: () => { const c = getc(); return c === null ? -1 : c.charCodeAt(0); },
      fgetc: () => { const c = getc(); return c === null ? -1 : c.charCodeAt(0); },
      scanf: a => scanf(cstr(a[0]), a.slice(1)),
      sscanf: a => scanf(cstr(a[1]), a.slice(2), cstr(a[0])),
      gets: a => { const l = readLine(false); if (l === null) return null; writeCstr(a[0], l); return a[0]; },
      fgets: a => {
        const n = a[1];
        if (!fill()) return null;
        let s = '';
        while (s.length < n - 1) { const c = getc(); if (c === null) break; s += c; if (c === '\n') break; }
        writeCstr(a[0], s, n);
        return a[0];
      },
      strlen: a => { if (!a[0]) segv('strlen(NULL)'); let i = a[0].o; const m = a[0].m; while (m[i] !== 0) { if (m[i] === undefined) segv('string is not NUL-terminated'); i++; } return i - a[0].o; },
      strcpy: a => { writeCstr(a[0], cstr(a[1])); return a[0]; },
      strncpy: a => { const src = a[1]; const n = a[2]; const d = a[0]; let i = 0; for (; i < n; i++) { const c = src.m[src.o + i]; if (c === 0 || c === undefined) break; if (d.o + i >= d.m.length) segv('strncpy buffer overflow'); d.m[d.o + i] = c; } for (; i < n; i++) { if (d.o + i >= d.m.length) break; d.m[d.o + i] = 0; } return d; },
      strcat: a => { const d = a[0]; const len = B.strlen([d]); writeCstr({ m: d.m, o: d.o + len }, cstr(a[1])); return d; },
      strncat: a => { const d = a[0]; const len = B.strlen([d]); writeCstr({ m: d.m, o: d.o + len }, cstr(a[1]).slice(0, a[2])); return d; },
      strcmp: a => { const x = cstr(a[0]), y = cstr(a[1]); return x < y ? -1 : x > y ? 1 : 0; },
      strncmp: a => { const x = cstr(a[0]).slice(0, a[2]), y = cstr(a[1]).slice(0, a[2]); return x < y ? -1 : x > y ? 1 : 0; },
      strcasecmp: a => { const x = cstr(a[0]).toLowerCase(), y = cstr(a[1]).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; },
      strchr: a => { const pp = a[0]; let i = pp.o; for (;;) { const c = pp.m[i]; if (c === undefined) return null; if ((c & 255) === (a[1] & 255)) return { m: pp.m, o: i }; if (c === 0) return null; i++; } },
      strrchr: a => { const pp = a[0]; let i = pp.o; let found = null; for (;;) { const c = pp.m[i]; if (c === undefined) return found; if ((c & 255) === (a[1] & 255)) found = { m: pp.m, o: i }; if (c === 0) return found; i++; } },
      strstr: a => { const h = cstr(a[0]); const n = cstr(a[1]); const k = enc.encode(h.slice(0, Math.max(0, h.indexOf(n)))).length; return h.indexOf(n) < 0 ? null : { m: a[0].m, o: a[0].o + k }; },
      strdup: a => { const s = cstr(a[0]); const bytes = enc.encode(s); const m = new Array(bytes.length + 1).fill(0); bytes.forEach((b, i) => { m[i] = (b << 24) >> 24; }); return { m, o: 0 }; },
      strrev: a => { const s = cstr(a[0]); writeCstr(a[0], [...s].reverse().join('')); return a[0]; },
      strupr: a => { writeCstr(a[0], cstr(a[0]).toUpperCase()); return a[0]; },
      strlwr: a => { writeCstr(a[0], cstr(a[0]).toLowerCase()); return a[0]; },
      strtok: a => {
        const delims = cstr(a[1]);
        if (a[0]) tokState = { m: a[0].m, o: a[0].o };
        if (!tokState) return null;
        const m = tokState.m; let i = tokState.o;
        const isD = c => c !== 0 && delims.includes(String.fromCharCode(c & 255));
        while (m[i] !== 0 && m[i] !== undefined && isD(m[i])) i++;
        if (m[i] === 0 || m[i] === undefined) { tokState = null; return null; }
        const start = i;
        while (m[i] !== 0 && m[i] !== undefined && !isD(m[i])) i++;
        if (m[i] === 0 || m[i] === undefined) tokState = null; else { m[i] = 0; tokState = { m, o: i + 1 }; }
        return { m, o: start };
      },
      memset: a => { const d = a[0]; if (!d) segv('memset(NULL)'); const n = a[2]; const isCharArr = true; void isCharArr; const cellsN = Math.min(d.m.length - d.o, n); for (let i = 0; i < cellsN; i++) { if (typeof d.m[d.o + i] === 'object' && d.m[d.o + i] !== null) continue; d.m[d.o + i] = a[1] === 0 ? (d.m[d.o + i] === null ? null : 0) : a[1]; } return d; },
      memcpy: a => { const d = a[0], s = a[1]; const n = Math.min(a[2], s.m.length - s.o, d.m.length - d.o); for (let i = 0; i < n; i++) d.m[d.o + i] = cloneVal(s.m[s.o + i]); return d; },
      memmove: a => { const d = a[0], s = a[1]; const n = Math.min(a[2], s.m.length - s.o, d.m.length - d.o); const tmp = s.m.slice(s.o, s.o + n); for (let i = 0; i < n; i++) d.m[d.o + i] = cloneVal(tmp[i]); return d; },
      memcmp: a => { const x = a[0], y = a[1]; for (let i = 0; i < a[2]; i++) { const p1 = x.m[x.o + i], p2 = y.m[y.o + i]; if (p1 !== p2) return p1 < p2 ? -1 : 1; } return 0; },
      atoi: a => { const v = parseInt(cstr(a[0]).trim(), 10); return isNaN(v) ? 0 : v | 0; },
      atol: a => { const v = parseInt(cstr(a[0]).trim(), 10); return isNaN(v) ? 0 : v; },
      atoll: a => { const v = parseInt(cstr(a[0]).trim(), 10); return isNaN(v) ? 0 : v; },
      atof: a => { const v = parseFloat(cstr(a[0]).trim()); return isNaN(v) ? 0 : v; },
      strtol: a => { const s = cstr(a[0]); const v = parseInt(s.trim(), a[2] || 10); if (a[1]) { const m = /^\s*[+-]?[0-9a-zA-Z]*/.exec(s); a[1].m[a[1].o] = { m: a[0].m, o: a[0].o + (m ? m[0].length : 0) }; } return isNaN(v) ? 0 : v; },
      strtod: a => { const s = cstr(a[0]); const m = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s); if (a[1]) a[1].m[a[1].o] = { m: a[0].m, o: a[0].o + (m ? m[0].length : 0) }; return m ? parseFloat(m[0]) : 0; },
      abs: a => Math.abs(a[0]) | 0, labs: a => Math.abs(a[0]), llabs: a => Math.abs(a[0]), fabs: a => Math.abs(a[0]), fabsf: a => Math.abs(a[0]),
      sqrt: a => Math.sqrt(a[0]), sqrtf: a => Math.sqrt(a[0]), cbrt: a => Math.cbrt(a[0]), pow: a => Math.pow(a[0], a[1]), powf: a => Math.pow(a[0], a[1]),
      sin: a => Math.sin(a[0]), cos: a => Math.cos(a[0]), tan: a => Math.tan(a[0]), asin: a => Math.asin(a[0]), acos: a => Math.acos(a[0]), atan: a => Math.atan(a[0]), atan2: a => Math.atan2(a[0], a[1]),
      sinh: a => Math.sinh(a[0]), cosh: a => Math.cosh(a[0]), tanh: a => Math.tanh(a[0]),
      exp: a => Math.exp(a[0]), exp2: a => Math.pow(2, a[0]), log: a => Math.log(a[0]), log10: a => Math.log10(a[0]), log2: a => Math.log2(a[0]),
      floor: a => Math.floor(a[0]), ceil: a => Math.ceil(a[0]), round: a => (a[0] < 0 ? -Math.round(-a[0]) : Math.round(a[0])), trunc: a => Math.trunc(a[0]), lround: a => (a[0] < 0 ? -Math.round(-a[0]) : Math.round(a[0])),
      fmod: a => a[0] % a[1], hypot: a => Math.hypot(a[0], a[1]), fmax: a => Math.max(a[0], a[1]), fmin: a => Math.min(a[0], a[1]),
      isnan: a => (isNaN(a[0]) ? 1 : 0), isinf: a => (a[0] === Infinity ? 1 : a[0] === -Infinity ? -1 : 0),
      max: a => Math.max(a[0], a[1]), min: a => Math.min(a[0], a[1]),
      rand: () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 1) & 0x7fffffff; },
      srand: a => { seed = a[0] >>> 0; },
      time: a => { const t = Math.floor(Date.now() / 1000); if (a[0]) a[0].m[a[0].o] = t; return t; },
      clock: () => Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 1000),
      difftime: a => a[0] - a[1],
      malloc: a => { const n = heapBytes(a[0]); if (n === null) return null; return { m: new Array(n || 1).fill(0), o: 0, heap: true }; },
      calloc: a => { const n = heapBytes(a[0] * a[1]); if (n === null) return null; return { m: new Array(n || 1).fill(0), o: 0, heap: true }; },
      realloc: a => { const n = heapBytes(a[1]); if (n === null) return null; const m = new Array(n || 1).fill(0); if (a[0]) for (let i = 0; i < Math.min(n, a[0].m.length - a[0].o); i++) m[i] = a[0].m[a[0].o + i]; return { m, o: 0, heap: true }; },
      free: () => undefined,
      exit: a => { throw new ExitSignal(a[0] | 0); },
      abort: () => { rt.flush(); throw new ExitSignal(134); },
      assert: a => { if (!truth(a[0])) fault('Assertion failed'); },
      system: () => -1, getpid: () => 4242, sleep: () => 0, usleep: () => 0,
      toupper: a => (a[0] >= 97 && a[0] <= 122 ? a[0] - 32 : a[0]), tolower: a => (a[0] >= 65 && a[0] <= 90 ? a[0] + 32 : a[0]),
      isdigit: a => (a[0] >= 48 && a[0] <= 57 ? 1 : 0), isalpha: a => (/[A-Za-z]/.test(String.fromCharCode(a[0])) ? 1 : 0), isalnum: a => (/[A-Za-z0-9]/.test(String.fromCharCode(a[0])) ? 1 : 0),
      isspace: a => (/[ \t\n\r\f\v]/.test(String.fromCharCode(a[0])) ? 1 : 0), isupper: a => (a[0] >= 65 && a[0] <= 90 ? 1 : 0), islower: a => (a[0] >= 97 && a[0] <= 122 ? 1 : 0),
      ispunct: a => (a[0] > 32 && a[0] < 127 && !/[A-Za-z0-9]/.test(String.fromCharCode(a[0])) ? 1 : 0), isxdigit: a => (/[0-9a-fA-F]/.test(String.fromCharCode(a[0])) ? 1 : 0),
      isprint: a => (a[0] >= 32 && a[0] < 127 ? 1 : 0), iscntrl: a => (a[0] < 32 || a[0] === 127 ? 1 : 0),
      qsort: a => {
        const base = a[0], n = a[1], cmp = cmpFnCaller(a[3]);
        const size = a[2];
        // element stride in cells: struct/pointer arrays use 1 cell per element, scalar arrays too
        const stride = 1; void size;
        const items = []; for (let i = 0; i < n; i++) items.push(base.m[base.o + i * stride]);
        const tmpA = [0], tmpB = [0];
        items.sort((x, y) => { tmpA[0] = x; tmpB[0] = y; return cmp({ m: tmpA, o: 0 }, { m: tmpB, o: 0 }); });
        for (let i = 0; i < n; i++) base.m[base.o + i * stride] = items[i];
      },
      bsearch: a => {
        const key = a[0], base = a[1], n = a[2], cmp = cmpFnCaller(a[4]);
        let lo = 0, hi = n - 1;
        while (lo <= hi) { const mid = (lo + hi) >> 1; const r = cmp(key, { m: base.m, o: base.o + mid }); if (r === 0) return { m: base.m, o: base.o + mid }; if (r < 0) hi = mid - 1; else lo = mid + 1; }
        return null;
      },
    };
    rt.builtins = B;
    rt.callBuiltinByName = (name, vals) => { const b = B[name]; if (!b) fault("'" + name + "' is not available offline"); return b(vals); };
    return rt;
  }

  function compileBuiltin(e) {
    const name = e.name;
    const args = e.args.map(compileExpr);
    const n = args.length;
    const argTypes = e.args.map(a => a.ty);
    // float arguments to variadic printf are already doubles in JS
    if (name === 'printf' && n >= 1) {
      // warn-free fast path
    }
    void argTypes;
    return f => {
      const vals = new Array(n);
      for (let i = 0; i < n; i++) vals[i] = args[i](f);
      const b = R.builtins[name];
      if (!b) fault("'" + name + "' is not available offline");
      return b(vals);
    };
  }

  function run(code, io) {
    let prog;
    try {
      const pp = preprocess(code);
      const toks = lex(pp.text, pp.macros);
      prog = parse(toks);
    } catch (e) {
      if (e instanceof CError) { io.out('Compile error' + (e.cline ? ' (line ' + e.cline + ')' : '') + ': ' + e.message + '\n'); return 1; }
      throw e;
    }
    const main = prog.functions.get('main');
    if (!main) { io.out("Link error: undefined reference to 'main'\n"); return 1; }
    const saved = R;
    R = makeRuntime(io);
    R.functions = prog.functions;
    ptrIds = new WeakMap(); nextPtrId = 0x1000;
    try {
      // compile all functions first so compile errors surface before output
      for (const fd of prog.functions.values()) if (!fd.compiled) compileFunction(fd);
      R.G = new Array(prog.globals.length);
      for (const g of prog.globals) R.G[g.slot] = g.ty.k === 'arr' ? makeStorage(g.ty) : boxed(g) ? [makeStorage(g.ty)] : makeStorage(g.ty);
      for (const d of prog.topDecls) for (const it of d.decls) if (!it.decl.extern && !it.decl.isStatic) compileInit(it.decl, it.init, it.line)(null);
      for (const d of prog.topDecls) void d;
      const argvArr = [arrPtr([112, 114, 111, 103, 0]), null];
      const args = main.params.length >= 2 ? [1, arrPtr(argvArr)] : main.params.length === 1 ? [1] : [];
      const rc = invoke(main, args);
      R.flush();
      return main.ty.ret.k === 'void' ? 0 : (rc | 0);
    } catch (e) {
      R.flush();
      if (e instanceof ExitSignal) return e.code;
      if (e instanceof CError) { io.out('\nRuntime error' + (e.cline ? ' (line ' + e.cline + ')' : '') + ': ' + e.message + '\n'); return 139; }
      if (e instanceof RangeError) { io.out('\nRuntime error' + (R.line ? ' (line ' + R.line + ')' : '') + ': Stack overflow (recursion too deep)\n'); return 139; }
      throw e;
    } finally {
      R = saved;
    }
  }

  const api = { run, preprocess, lex, formatC, version: 'MiniC 1.0' };
  root.MiniC = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
