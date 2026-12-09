/* Code Studio - TinyBASIC+: a classic/QBasic-flavoured BASIC interpreter.
 *
 * Line numbers are optional (labels like "loop:" also work).
 * Statements: PRINT (?), LET, INPUT, LINE INPUT, IF/THEN/ELSE (single line or
 * block IF ... ELSEIF ... ELSE ... END IF), FOR/NEXT/STEP, WHILE/WEND,
 * DO/LOOP [WHILE|UNTIL], EXIT FOR/DO, GOTO, GOSUB/RETURN, ON n GOTO/GOSUB,
 * DIM, DATA/READ/RESTORE, DEF FN, SWAP, RANDOMIZE, CLS, BEEP, SLEEP, END,
 * STOP, REM / '.
 * Functions: ABS INT FIX SGN SQR RND SIN COS TAN ATN LOG EXP LEN VAL ASC
 * LEFT$ RIGHT$ MID$ STR$ CHR$ UCASE$ LCASE$ LTRIM$ RTRIM$ TRIM$ SPACE$
 * STRING$ INSTR HEX$ OCT$ TIMER PI MAX MIN.
 * run(code, io) -> exit code; io: { out(text), readLine() -> string|null }
 */
(function (root) {
  'use strict';

  class BasicError extends Error {}

  const KEYWORDS = new Set(['PRINT', 'LET', 'INPUT', 'LINE', 'IF', 'THEN', 'ELSE', 'ELSEIF', 'END', 'FOR', 'TO', 'STEP', 'NEXT',
    'WHILE', 'WEND', 'DO', 'LOOP', 'UNTIL', 'EXIT', 'GOTO', 'GOSUB', 'RETURN', 'ON', 'DIM', 'DATA', 'READ', 'RESTORE', 'DEF',
    'SWAP', 'RANDOMIZE', 'CLS', 'BEEP', 'SLEEP', 'STOP', 'REM', 'AND', 'OR', 'NOT', 'XOR', 'MOD', 'ENDIF', 'AS', 'SYSTEM']);

  function tokenize(line, lineNo) {
    const toks = []; let i = 0;
    while (i < line.length) {
      const c = line[i];
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '"') {
        let j = i + 1; while (j < line.length && line[j] !== '"') j++;
        toks.push({ t: 'str', v: line.slice(i + 1, j) }); i = j + 1; continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(line[i + 1] || ''))) {
        const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?[#!%&]?/.exec(line.slice(i));
        toks.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue;
      }
      if (c === '&' && /[hH]/.test(line[i + 1])) { const m = /^&[hH]([0-9a-fA-F]+)/.exec(line.slice(i)); if (m) { toks.push({ t: 'num', v: parseInt(m[1], 16) }); i += m[0].length; continue; } }
      if (/[A-Za-z_]/.test(c)) {
        const m = /^[A-Za-z_][A-Za-z0-9_.]*[$%!#&]?/.exec(line.slice(i));
        const word = m[0].toUpperCase();
        if (word === 'REM') { toks.push({ t: 'kw', v: 'REM' }); return toks; }
        toks.push(KEYWORDS.has(word) ? { t: 'kw', v: word } : { t: 'id', v: word });
        i += m[0].length; continue;
      }
      if (c === "'") { toks.push({ t: 'kw', v: 'REM' }); return toks; }
      const two = line.slice(i, i + 2);
      if (two === '<>' || two === '<=' || two === '>=' || two === '><' || two === '=<' || two === '=>') {
        toks.push({ t: 'op', v: two === '><' ? '<>' : two === '=<' ? '<=' : two === '=>' ? '>=' : two }); i += 2; continue;
      }
      if ('+-*/^\\=<>(),;:?'.includes(c)) { toks.push(c === '?' ? { t: 'kw', v: 'PRINT' } : { t: 'op', v: c }); i++; continue; }
      throw new BasicError('unexpected character "' + c + '"' + (lineNo ? ' in line ' + lineNo : ''));
    }
    return toks;
  }

  /* ------------------------------- parser -------------------------------- */
  function Parser(toks, label) {
    let p = 0;
    const peek = (o = 0) => toks[p + o];
    const isOp = v => peek() && peek().t === 'op' && peek().v === v;
    const isKw = v => peek() && peek().t === 'kw' && peek().v === v;
    const expectOp = v => { if (!isOp(v)) throw new BasicError('expected "' + v + '" ' + label()); p++; };
    const expectKw = v => { if (!isKw(v)) throw new BasicError('expected ' + v + ' ' + label()); p++; };
    const atEnd = () => p >= toks.length || isOp(':') || isKw('ELSE') || isKw('ELSEIF');

    function expr() { return orExpr(); }
    function orExpr() { let l = andExpr(); while (isKw('OR') || isKw('XOR')) { const op = toks[p++].v; l = { k: 'bin', op, l, r: andExpr() }; } return l; }
    function andExpr() { let l = notExpr(); while (isKw('AND')) { p++; l = { k: 'bin', op: 'AND', l, r: notExpr() }; } return l; }
    function notExpr() { if (isKw('NOT')) { p++; return { k: 'un', op: 'NOT', e: notExpr() }; } return cmpExpr(); }
    function cmpExpr() {
      let l = addExpr();
      while (peek() && peek().t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().v)) { const op = toks[p++].v; l = { k: 'bin', op, l, r: addExpr() }; }
      return l;
    }
    function addExpr() { let l = modExpr(); while (isOp('+') || isOp('-')) { const op = toks[p++].v; l = { k: 'bin', op, l, r: modExpr() }; } return l; }
    function modExpr() { let l = idivExpr(); while (isKw('MOD')) { p++; l = { k: 'bin', op: 'MOD', l, r: idivExpr() }; } return l; }
    function idivExpr() { let l = mulExpr(); while (isOp('\\')) { p++; l = { k: 'bin', op: '\\', l, r: mulExpr() }; } return l; }
    function mulExpr() { let l = unary(); while (isOp('*') || isOp('/')) { const op = toks[p++].v; l = { k: 'bin', op, l, r: unary() }; } return l; }
    function unary() { if (isOp('-')) { p++; return { k: 'un', op: '-', e: unary() }; } if (isOp('+')) { p++; return unary(); } return power(); }
    function power() { const b = primary(); if (isOp('^')) { p++; return { k: 'bin', op: '^', l: b, r: unary() }; } return b; }
    function primary() {
      const t = peek();
      if (!t) throw new BasicError('expression expected ' + label());
      if (t.t === 'num') { p++; return { k: 'num', v: t.v }; }
      if (t.t === 'str') { p++; return { k: 'str', v: t.v }; }
      if (t.t === 'op' && t.v === '(') { p++; const e = expr(); expectOp(')'); return e; }
      if (t.t === 'id') {
        p++;
        if (isOp('(')) { p++; const args = []; if (!isOp(')')) { args.push(expr()); while (isOp(',')) { p++; args.push(expr()); } } expectOp(')'); return { k: 'call', name: t.v, args }; }
        return { k: 'var', name: t.v };
      }
      throw new BasicError('unexpected ' + (t.v === undefined ? t.t : '"' + t.v + '"') + ' ' + label());
    }
    function lvalue() {
      const t = peek();
      if (!t || t.t !== 'id') throw new BasicError('variable expected ' + label());
      p++;
      if (isOp('(')) { p++; const idx = [expr()]; while (isOp(',')) { p++; idx.push(expr()); } expectOp(')'); return { k: 'idx', name: t.v, idx }; }
      return { k: 'var', name: t.v };
    }
    function stmtList(top) {
      const list = [];
      // a block ELSE / ELSEIF line: "ELSE", "ELSEIF cond THEN"
      if (top && (isKw('ELSE') || isKw('ELSEIF'))) list.push(statement());
      while (p < toks.length && !isKw('ELSE') && !isKw('ELSEIF')) {
        if (isOp(':')) { p++; continue; }
        list.push(statement());
      }
      return list;
    }
    function lineTarget() { const t = peek(); if (t && t.t === 'num') { p++; return { line: t.v }; } if (t && t.t === 'id') { p++; return { label: t.v }; } throw new BasicError('line number or label expected ' + label()); }

    function statement() {
      const t = peek();
      if (t.t === 'id') {
        // implicit LET, or a bare label already stripped
        const lv = lvalue(); expectOp('='); return { k: 'LET', target: lv, e: expr() };
      }
      if (t.t !== 'kw') throw new BasicError('statement expected ' + label());
      p++;
      switch (t.v) {
        case 'REM': p = toks.length; return { k: 'REM' };
        case 'LET': { const lv = lvalue(); expectOp('='); return { k: 'LET', target: lv, e: expr() }; }
        case 'PRINT': {
          const items = [];
          while (!atEnd()) {
            if (isOp(';')) { p++; items.push({ sep: ';' }); continue; }
            if (isOp(',')) { p++; items.push({ sep: ',' }); continue; }
            if (peek().t === 'id' && peek().v === 'TAB' && toks[p + 1] && toks[p + 1].v === '(') { p += 2; const e = expr(); expectOp(')'); items.push({ tab: e }); continue; }
            if (peek().t === 'id' && peek().v === 'SPC' && toks[p + 1] && toks[p + 1].v === '(') { p += 2; const e = expr(); expectOp(')'); items.push({ spc: e }); continue; }
            items.push({ e: expr() });
          }
          return { k: 'PRINT', items };
        }
        case 'INPUT': {
          let prompt = null; let q = true;
          if (peek() && peek().t === 'str') { prompt = toks[p++].v; if (isOp(';')) p++; else if (isOp(',')) { p++; q = false; } }
          const vars = [lvalue()]; while (isOp(',')) { p++; vars.push(lvalue()); }
          return { k: 'INPUT', prompt, q, vars };
        }
        case 'LINE': {
          expectKw('INPUT');
          let prompt = null;
          if (peek() && peek().t === 'str') { prompt = toks[p++].v; if (isOp(';') || isOp(',')) p++; }
          return { k: 'LINEINPUT', prompt, target: lvalue() };
        }
        case 'IF': {
          const cond = expr();
          let thenList; let elseList = null;
          if (isKw('GOTO')) { p++; thenList = [{ k: 'GOTO', target: lineTarget() }]; }
          else {
            expectKw('THEN');
            if (p >= toks.length) return { k: 'BLOCKIF', cond };
            if (peek().t === 'num') thenList = [{ k: 'GOTO', target: lineTarget() }];
            else thenList = stmtList();
          }
          if (isKw('ELSE')) {
            p++;
            if (peek() && peek().t === 'num') elseList = [{ k: 'GOTO', target: lineTarget() }];
            else elseList = stmtList();
          }
          return { k: 'IF', cond, thenList, elseList };
        }
        case 'ELSEIF': { const cond = expr(); expectKw('THEN'); return { k: 'ELSEIF', cond }; }
        case 'ELSE': return { k: 'ELSE' };
        case 'ENDIF': return { k: 'ENDIF' };
        case 'END': {
          if (isKw('IF')) { p++; return { k: 'ENDIF' }; }
          if (peek() && peek().t === 'id' && (peek().v === 'SELECT' || peek().v === 'SUB' || peek().v === 'FUNCTION')) throw new BasicError('END ' + peek().v + ' is not supported ' + label());
          return { k: 'END' };
        }
        case 'SYSTEM': case 'STOP': return { k: 'END' };
        case 'FOR': {
          const v = lvalue(); expectOp('='); const from = expr(); expectKw('TO'); const to = expr();
          let step = { k: 'num', v: 1 }; if (isKw('STEP')) { p++; step = expr(); }
          return { k: 'FOR', v: v.name, from, to, step };
        }
        case 'NEXT': { const vars = []; while (peek() && peek().t === 'id') { vars.push(toks[p++].v); if (isOp(',')) p++; } return { k: 'NEXT', vars }; }
        case 'WHILE': return { k: 'WHILE', cond: expr() };
        case 'WEND': return { k: 'WEND' };
        case 'DO': {
          if (isKw('WHILE')) { p++; return { k: 'DO', cond: expr(), until: false }; }
          if (isKw('UNTIL')) { p++; return { k: 'DO', cond: expr(), until: true }; }
          return { k: 'DO', cond: null };
        }
        case 'LOOP': {
          if (isKw('WHILE')) { p++; return { k: 'LOOP', cond: expr(), until: false }; }
          if (isKw('UNTIL')) { p++; return { k: 'LOOP', cond: expr(), until: true }; }
          return { k: 'LOOP', cond: null };
        }
        case 'EXIT': { const w = toks[p++]; if (!w || !['FOR', 'DO', 'WHILE'].includes(w.v)) throw new BasicError('EXIT FOR / EXIT DO expected ' + label()); return { k: 'EXIT', what: w.v === 'WHILE' ? 'WHILE' : w.v }; }
        case 'GOTO': return { k: 'GOTO', target: lineTarget() };
        case 'GOSUB': return { k: 'GOSUB', target: lineTarget() };
        case 'RETURN': return { k: 'RETURN' };
        case 'ON': {
          const e = expr(); const w = toks[p++];
          if (!w || (w.v !== 'GOTO' && w.v !== 'GOSUB')) throw new BasicError('ON ... GOTO/GOSUB expected ' + label());
          const targets = [lineTarget()]; while (isOp(',')) { p++; targets.push(lineTarget()); }
          return { k: 'ON', e, gosub: w.v === 'GOSUB', targets };
        }
        case 'DIM': {
          const arrs = [];
          do {
            if (isOp(',')) p++;
            const n = toks[p++]; if (!n || n.t !== 'id') throw new BasicError('array name expected ' + label());
            if (isOp('(')) { p++; const dims = [expr()]; while (isOp(',')) { p++; dims.push(expr()); } expectOp(')'); arrs.push({ name: n.v, dims }); }
            else arrs.push({ name: n.v, dims: null });
            if (isKw('AS')) { p++; p++; }
          } while (isOp(','));
          return { k: 'DIM', arrs };
        }
        case 'DATA': {
          const vals = [];
          while (p < toks.length && !isOp(':')) {
            const tk = toks[p++];
            if (tk.t === 'op' && tk.v === ',') continue;
            if (tk.t === 'op' && tk.v === '-' && toks[p] && toks[p].t === 'num') { vals.push(-toks[p++].v); continue; }
            vals.push(tk.t === 'num' ? tk.v : tk.v);
          }
          return { k: 'DATA', vals };
        }
        case 'READ': { const vars = [lvalue()]; while (isOp(',')) { p++; vars.push(lvalue()); } return { k: 'READ', vars }; }
        case 'RESTORE': { if (peek() && (peek().t === 'num' || peek().t === 'id')) return { k: 'RESTORE', target: lineTarget() }; return { k: 'RESTORE' }; }
        case 'DEF': {
          const n = toks[p++]; if (!n || n.t !== 'id' || !n.v.startsWith('FN')) throw new BasicError('DEF FNname(...) expected ' + label());
          const params = []; if (isOp('(')) { p++; if (!isOp(')')) { params.push(toks[p++].v); while (isOp(',')) { p++; params.push(toks[p++].v); } } expectOp(')'); }
          expectOp('='); return { k: 'DEF', name: n.v, params, e: expr() };
        }
        case 'SWAP': { const a = lvalue(); expectOp(','); return { k: 'SWAP', a, b: lvalue() }; }
        case 'RANDOMIZE': { if (!atEnd()) expr(); return { k: 'REM' }; }
        case 'CLS': return { k: 'CLS' };
        case 'BEEP': return { k: 'REM' };
        case 'SLEEP': { if (!atEnd()) expr(); return { k: 'REM' }; }
        default: throw new BasicError('unexpected ' + t.v + ' ' + label());
      }
    }
    return { stmtList, done: () => p >= toks.length };
  }

  /* ------------------------------ program -------------------------------- */
  function load(src) {
    const flat = []; const lineIndex = new Map(); const labels = new Map(); const data = []; const dataLine = new Map();
    const lines = src.split('\n');
    let srcLine = 0;
    for (const raw of lines) {
      srcLine++;
      let text = raw.trim();
      if (!text) continue;
      let num = null;
      const m = /^(\d+)\s*/.exec(text);
      if (m) { num = Number(m[1]); text = text.slice(m[0].length); }
      const lm = /^([A-Za-z_][A-Za-z0-9_]*):(?!=)\s*/.exec(text);
      if (lm && !KEYWORDS.has(lm[1].toUpperCase())) { labels.set(lm[1].toUpperCase(), flat.length); text = text.slice(lm[0].length); }
      const label = () => 'in line ' + (num !== null ? num : srcLine);
      if (num !== null) lineIndex.set(num, flat.length);
      if (!text) continue;
      const toks = tokenize(text, num !== null ? num : srcLine);
      const parser = Parser(toks, label);
      const stmts = parser.stmtList(true);
      if (!parser.done()) throw new BasicError('unexpected ELSE ' + label());
      for (const s of stmts) {
        s.line = num !== null ? num : srcLine;
        if (s.k === 'DATA') { dataLine.set(s.line, data.length); if (num !== null) dataLine.set(num, data.length); data.push(...s.vals); }
        flat.push(s);
      }
    }
    return { flat, lineIndex, labels, data, dataLine };
  }

  function fmtNum(n) {
    if (Number.isInteger(n)) return String(n);
    if (!isFinite(n)) return n > 0 ? 'Infinity' : n < 0 ? '-Infinity' : 'NaN';
    let s = String(Number(n.toPrecision(10)));
    if (s.startsWith('0.')) s = s.slice(1); else if (s.startsWith('-0.')) s = '-' + s.slice(2);
    return s;
  }

  function run(src, io) {
    let prog;
    try { prog = load(src); } catch (e) { if (e instanceof BasicError) { io.out('Syntax error: ' + e.message + '\n'); return 1; } throw e; }
    const { flat, lineIndex, labels, data, dataLine } = prog;
    const vars = new Map(); const arrays = new Map(); const fns = new Map();
    const forStack = []; const gosubStack = []; const loopStack = [];
    let dataPtr = 0; let col = 0;
    const out = s => { if (!s) return; io.out(s); const nl = s.lastIndexOf('\n'); col = nl >= 0 ? s.length - nl - 1 : col + s.length; };
    const isStr = name => name.endsWith('$');
    const where = s => ' in line ' + s.line;

    const resolve = (target, s) => {
      if (target.line !== undefined) { const i = lineIndex.get(target.line); if (i === undefined) throw new BasicError('undefined line ' + target.line + where(s)); return i; }
      const i = labels.get(target.label); if (i === undefined) throw new BasicError('undefined label ' + target.label + where(s)); return i;
    };
    const getArr = (name, n) => {
      let a = arrays.get(name);
      if (!a) { const dims = Array(n).fill(10); a = { dims, data: new Array(dims.reduce((x, d) => x * (d + 1), 1)).fill(isStr(name) ? '' : 0) }; arrays.set(name, a); }
      return a;
    };
    const offset = (a, idx, s) => {
      if (idx.length !== a.dims.length) throw new BasicError('wrong number of subscripts' + where(s));
      let off = 0;
      for (let i = 0; i < idx.length; i++) { const v = Math.floor(idx[i]); if (v < 0 || v > a.dims[i]) throw new BasicError('subscript out of range (' + v + ')' + where(s)); off = off * (a.dims[i] + 1) + v; }
      return off;
    };
    const assign = (lv, val, s) => {
      if (isStr(lv.name) !== (typeof val === 'string')) {
        if (isStr(lv.name)) throw new BasicError('type mismatch: ' + lv.name + ' needs a string' + where(s));
        throw new BasicError('type mismatch: ' + lv.name + ' needs a number' + where(s));
      }
      if (lv.k === 'idx') { const a = getArr(lv.name, lv.idx.length); a.data[offset(a, lv.idx.map(e => num(ev(e, s), s)), s)] = val; }
      else vars.set(lv.name, lv.name.endsWith('%') ? Math.trunc(val) : val);
    };
    const num = (v, s) => { if (typeof v !== 'number') throw new BasicError('type mismatch (number expected)' + where(s)); return v; };
    const strv = (v, s) => { if (typeof v !== 'string') throw new BasicError('type mismatch (string expected)' + where(s)); return v; };
    const bool = v => v ? -1 : 0;

    const FUNCS = {
      ABS: a => Math.abs(a), INT: a => Math.floor(a), FIX: a => Math.trunc(a), SGN: a => Math.sign(a), SQR: a => Math.sqrt(a),
      RND: () => Math.random(), SIN: Math.sin, COS: Math.cos, TAN: Math.tan, ATN: Math.atan, LOG: Math.log, EXP: Math.exp,
      LEN: a => String(a).length, VAL: a => { const v = parseFloat(String(a).trim()); return isNaN(v) ? 0 : v; }, ASC: a => (String(a).charCodeAt(0) || 0),
      'LEFT$': (a, n) => String(a).slice(0, Math.max(0, n)), 'RIGHT$': (a, n) => n <= 0 ? '' : String(a).slice(-n),
      'MID$': (a, st, n) => String(a).substr(Math.max(0, st - 1), n === undefined ? undefined : Math.max(0, n)),
      'STR$': a => (a >= 0 ? ' ' : '') + fmtNum(a), 'CHR$': a => String.fromCharCode(a), 'UCASE$': a => String(a).toUpperCase(), 'LCASE$': a => String(a).toLowerCase(),
      'LTRIM$': a => String(a).replace(/^\s+/, ''), 'RTRIM$': a => String(a).replace(/\s+$/, ''), 'TRIM$': a => String(a).trim(),
      'SPACE$': n => ' '.repeat(Math.max(0, n)), 'STRING$': (n, c) => (typeof c === 'number' ? String.fromCharCode(c) : String(c)[0] || ' ').repeat(Math.max(0, n)),
      INSTR: (a, b, c) => { if (c !== undefined) { const i = String(b).indexOf(String(c), Math.max(0, a - 1)); return i + 1; } return String(a).indexOf(String(b)) + 1; },
      'HEX$': a => Math.trunc(a).toString(16).toUpperCase(), 'OCT$': a => Math.trunc(a).toString(8),
      TIMER: () => (Date.now() % 86400000) / 1000, PI: () => Math.PI, MAX: (...a) => Math.max(...a), MIN: (...a) => Math.min(...a),
      CINT: a => Math.round(a), CDBL: a => a, CSNG: a => a, CLNG: a => Math.round(a),
    };

    function ev(e, s) {
      switch (e.k) {
        case 'num': return e.v;
        case 'str': return e.v;
        case 'var': {
          if (e.name === 'RND') return Math.random();
          if (e.name === 'TIMER') return FUNCS.TIMER();
          if (e.name === 'PI') return Math.PI;
          if (vars.has(e.name)) return vars.get(e.name);
          if (fns.has(e.name)) return callFn(e.name, [], s);
          return isStr(e.name) ? '' : 0;
        }
        case 'call': {
          if (arrays.has(e.name)) { const a = arrays.get(e.name); return a.data[offset(a, e.args.map(x => num(ev(x, s), s)), s)]; }
          if (fns.has(e.name)) return callFn(e.name, e.args.map(x => ev(x, s)), s);
          const f = FUNCS[e.name];
          if (f) return f(...e.args.map(x => ev(x, s)));
          const a = getArr(e.name, e.args.length);
          return a.data[offset(a, e.args.map(x => num(ev(x, s), s)), s)];
        }
        case 'un': { const v = ev(e.e, s); if (e.op === '-') return -num(v, s); return ~Math.trunc(num(v, s)); }
        case 'bin': {
          const l = ev(e.l, s), r = ev(e.r, s);
          switch (e.op) {
            case '+': if (typeof l === 'string' || typeof r === 'string') { if (typeof l !== typeof r) throw new BasicError('type mismatch in +' + where(s)); return l + r; } return l + r;
            case '-': return num(l, s) - num(r, s);
            case '*': return num(l, s) * num(r, s);
            case '/': if (num(r, s) === 0) throw new BasicError('division by zero' + where(s)); return l / r;
            case '\\': if (Math.trunc(num(r, s)) === 0) throw new BasicError('division by zero' + where(s)); return Math.trunc(Math.trunc(l) / Math.trunc(r));
            case 'MOD': if (Math.trunc(num(r, s)) === 0) throw new BasicError('division by zero' + where(s)); return Math.trunc(l) % Math.trunc(r);
            case '^': return Math.pow(num(l, s), num(r, s));
            case '=': return bool(l === r); case '<>': return bool(l !== r);
            case '<': return bool(l < r); case '>': return bool(l > r); case '<=': return bool(l <= r); case '>=': return bool(l >= r);
            case 'AND': return Math.trunc(l) & Math.trunc(r);
            case 'OR': return Math.trunc(l) | Math.trunc(r);
            case 'XOR': return Math.trunc(l) ^ Math.trunc(r);
          }
        }
      }
      throw new BasicError('bad expression' + where(s));
    }
    function callFn(name, args, s) {
      const f = fns.get(name);
      const saved = f.params.map(p => [p, vars.get(p)]);
      f.params.forEach((p, i) => vars.set(p, args[i]));
      try { return ev(f.e, s); } finally { saved.forEach(([p, v]) => { if (v === undefined) vars.delete(p); else vars.set(p, v); }); }
    }

    function readInput(prompt) {
      out(prompt);
      const line = io.readLine();
      if (line === null) throw new BasicError('input past end (no more input)');
      col = 0;
      return line;
    }

    // find the matching block terminator scanning forward from index i
    function scan(i, openKinds, closeKinds, stopKinds) {
      let depth = 0;
      for (let j = i + 1; j < flat.length; j++) {
        const k = flat[j].k;
        if (openKinds.includes(k)) depth++;
        else if (closeKinds.includes(k)) { if (depth === 0) return j; depth--; }
        else if (stopKinds && depth === 0 && stopKinds.includes(k)) return j;
      }
      return -1;
    }

    let pc = 0; let steps = 0;
    // returns: undefined to continue, number to jump, 'END' to stop
    function exec(s, i) {
      switch (s.k) {
        case 'REM': case 'DATA': case 'DEF_DONE': return;
        case 'CLS': io.out('\n'); col = 0; return;
        case 'LET': assign(s.target, ev(s.e, s), s); return;
        case 'PRINT': {
          let buf = ''; let lastSep = null;
          for (const it of s.items) {
            if (it.sep === ';') { lastSep = ';'; continue; }
            if (it.sep === ',') { const cur = col + buf.length; buf += ' '.repeat(14 - (cur % 14)); lastSep = ','; continue; }
            if (it.tab) { const target = Math.max(1, num(ev(it.tab, s), s)) - 1; const cur = col + buf.length; if (target > cur) buf += ' '.repeat(target - cur); lastSep = null; continue; }
            if (it.spc) { buf += ' '.repeat(Math.max(0, num(ev(it.spc, s), s))); lastSep = null; continue; }
            const v = ev(it.e, s);
            // classic BASIC: numbers print with a sign position and a trailing space
            buf += typeof v === 'number' ? (v < 0 ? '' : ' ') + fmtNum(v) + ' ' : v; lastSep = null;
          }
          if (lastSep === null) buf += '\n';
          out(buf);
          return;
        }
        case 'INPUT': {
          for (;;) {
            const line = readInput((s.prompt !== null ? s.prompt : '') + (s.q ? '? ' : ''));
            const parts = s.vars.length > 1 ? line.split(',') : [line];
            if (parts.length < s.vars.length) { out('?Redo from start\n'); continue; }
            let ok = true; const vals = [];
            s.vars.forEach((lv, k) => {
              const t = parts[k].trim();
              if (isStr(lv.name)) vals.push(parts[k].replace(/^ /, '').replace(/^"(.*)"$/, '$1'));
              else { const v = Number(t); if (t === '' || isNaN(v)) ok = false; vals.push(v); }
            });
            if (!ok) { out('?Redo from start\n'); continue; }
            s.vars.forEach((lv, k) => assign(lv, vals[k], s));
            return;
          }
        }
        case 'LINEINPUT': assign(s.target, readInput(s.prompt || ''), s); return;
        case 'IF': {
          const list = ev(s.cond, s) ? s.thenList : s.elseList;
          if (!list) return;
          for (const sub of list) { const r = exec(sub, i); if (r !== undefined) return r; }
          return;
        }
        case 'BLOCKIF': {
          if (ev(s.cond, s)) return;
          // jump to next ELSEIF / ELSE / END IF at this depth
          let j = i;
          for (;;) {
            j = scan(j, ['BLOCKIF'], ['ENDIF'], ['ELSEIF', 'ELSE']);
            if (j < 0) throw new BasicError('IF without END IF' + where(s));
            const t = flat[j];
            if (t.k === 'ELSEIF') { if (ev(t.cond, t)) return j + 1; continue; }
            return j + 1;
          }
        }
        case 'ELSEIF': case 'ELSE': {
          // reached the end of a taken branch: skip to END IF
          const j = scan(i, ['BLOCKIF'], ['ENDIF']);
          if (j < 0) throw new BasicError('ELSE without END IF' + where(s));
          return j + 1;
        }
        case 'ENDIF': return;
        case 'END': return 'END';
        case 'FOR': {
          const from = num(ev(s.from, s), s), to = num(ev(s.to, s), s), step = num(ev(s.step, s), s);
          vars.set(s.v, from);
          while (forStack.length && forStack[forStack.length - 1].v === s.v) forStack.pop();
          if ((step >= 0 && from > to) || (step < 0 && from < to)) {
            const j = scan(i, ['FOR'], ['NEXT']);
            if (j < 0) throw new BasicError('FOR without NEXT' + where(s));
            return j + 1;
          }
          forStack.push({ v: s.v, to, step, body: i + 1 });
          return;
        }
        case 'NEXT': {
          const names = s.vars.length ? s.vars : [null];
          for (const name of names) {
            let f = forStack[forStack.length - 1];
            if (name) { while (f && f.v !== name) { forStack.pop(); f = forStack[forStack.length - 1]; } }
            if (!f) throw new BasicError('NEXT without FOR' + where(s));
            const v = vars.get(f.v) + f.step;
            vars.set(f.v, v);
            if ((f.step >= 0 && v <= f.to) || (f.step < 0 && v >= f.to)) return f.body;
            forStack.pop();
          }
          return;
        }
        case 'WHILE': {
          if (ev(s.cond, s)) { loopStack.push({ kind: 'WHILE', at: i }); return; }
          const j = scan(i, ['WHILE'], ['WEND']);
          if (j < 0) throw new BasicError('WHILE without WEND' + where(s));
          return j + 1;
        }
        case 'WEND': {
          const l = loopStack.pop();
          if (!l || l.kind !== 'WHILE') throw new BasicError('WEND without WHILE' + where(s));
          return l.at;
        }
        case 'DO': {
          if (s.cond) {
            const c = !!ev(s.cond, s);
            if (c === s.until) { const j = scan(i, ['DO'], ['LOOP']); if (j < 0) throw new BasicError('DO without LOOP' + where(s)); return j + 1; }
          }
          loopStack.push({ kind: 'DO', at: i });
          return;
        }
        case 'LOOP': {
          const l = loopStack.pop();
          if (!l || l.kind !== 'DO') throw new BasicError('LOOP without DO' + where(s));
          if (s.cond) { const c = !!ev(s.cond, s); if (c === s.until) return; }
          return l.at;
        }
        case 'EXIT': {
          if (s.what === 'FOR') { forStack.pop(); const j = scan(i, ['FOR'], ['NEXT']); if (j < 0) throw new BasicError('EXIT FOR outside FOR' + where(s)); return j + 1; }
          const open = s.what === 'DO' ? 'DO' : 'WHILE'; const close = s.what === 'DO' ? 'LOOP' : 'WEND';
          while (loopStack.length && loopStack[loopStack.length - 1].kind !== open) loopStack.pop();
          loopStack.pop();
          const j = scan(i, [open], [close]); if (j < 0) throw new BasicError('EXIT ' + s.what + ' outside loop' + where(s)); return j + 1;
        }
        case 'GOTO': return resolve(s.target, s);
        case 'GOSUB': gosubStack.push(nextPc); if (gosubStack.length > 10000) throw new BasicError('GOSUB nested too deeply' + where(s)); return resolve(s.target, s);
        case 'RETURN': { if (!gosubStack.length) throw new BasicError('RETURN without GOSUB' + where(s)); return gosubStack.pop(); }
        case 'ON': {
          const k = Math.trunc(num(ev(s.e, s), s));
          if (k < 1 || k > s.targets.length) return;
          if (s.gosub) gosubStack.push(nextPc);
          return resolve(s.targets[k - 1], s);
        }
        case 'DIM': {
          for (const a of s.arrs) {
            if (!a.dims) { if (!vars.has(a.name)) vars.set(a.name, isStr(a.name) ? '' : 0); continue; }
            const dims = a.dims.map(d => Math.floor(num(ev(d, s), s)));
            arrays.set(a.name, { dims, data: new Array(dims.reduce((x, d) => x * (d + 1), 1)).fill(isStr(a.name) ? '' : 0) });
          }
          return;
        }
        case 'READ': {
          for (const lv of s.vars) {
            if (dataPtr >= data.length) throw new BasicError('out of DATA' + where(s));
            let v = data[dataPtr++];
            if (!isStr(lv.name) && typeof v === 'string') { const n = Number(v); if (isNaN(n)) throw new BasicError('type mismatch reading DATA "' + v + '"' + where(s)); v = n; }
            if (isStr(lv.name)) v = String(v);
            assign(lv, v, s);
          }
          return;
        }
        case 'RESTORE': {
          if (!s.target) { dataPtr = 0; return; }
          const at = s.target.line !== undefined ? dataLine.get(s.target.line) : undefined;
          dataPtr = at === undefined ? 0 : at; return;
        }
        case 'DEF': fns.set(s.name, s); return;
        case 'SWAP': { const a = ev(s.a.k === 'idx' ? { k: 'call', name: s.a.name, args: s.a.idx } : s.a, s); const b = ev(s.b.k === 'idx' ? { k: 'call', name: s.b.name, args: s.b.idx } : s.b, s); assign(s.a, b, s); assign(s.b, a, s); return; }
      }
      throw new BasicError('cannot execute ' + s.k + where(s));
    }

    let nextPc = 0;
    try {
      while (pc < flat.length) {
        if (++steps > 5e8) throw new BasicError('step limit reached (possible infinite loop)');
        nextPc = pc + 1;
        const r = exec(flat[pc], pc);
        if (r === 'END') break;
        pc = r === undefined ? nextPc : r;
      }
      return 0;
    } catch (e) {
      if (e instanceof BasicError) { if (col) io.out('\n'); io.out('Error: ' + e.message + '\n'); return 1; }
      throw e;
    }
  }

  const api = { run, tokenize, load, version: 'TinyBASIC+ 1.0' };
  root.TinyBasic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
