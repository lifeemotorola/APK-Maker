/* MiniShell - a small POSIX-sh flavoured shell for Code Studio.
 * Runs scripts against an in-memory filesystem (seeded from the project files).
 * API: MiniShell.run(code, io{out, err?, readLine, files?}) -> exit code
 *   io.files: optional { "path/name": "text" } seeded into /home/user/project
 * Supports: pipes, && || ; &, redirection (> >> < 2> 2>&1 &> <<heredoc), variables,
 * $(cmd) `cmd` $((arith)) ${var:-def} ${#var}, globbing, if/elif/else, for (list and
 * C-style), while/until, case, functions, local, break/continue/return, [ ] and [[ ]],
 * plus ~60 builtin commands (ls cat grep sed awk sort wc head tail find tr cut ...).
 */
(function (root) {
  'use strict';
  const VERSION = '1.0';

  class ShellError extends Error { constructor(msg, code) { super(msg); this.code = code == null ? 1 : code; } }
  class ExitSignal { constructor(code) { this.code = code; } }
  class BreakSignal { constructor(n) { this.n = n; } }
  class ContinueSignal { constructor(n) { this.n = n; } }
  class ReturnSignal { constructor(code) { this.code = code; } }

  /* ------------------------------------------------------------------ VFS */
  const DIR = { dir: true };
  function makeFS(seed, home) {
    const nodes = new Map();
    nodes.set('/', DIR);
    const fs = {
      norm(path, cwd) {
        if (!path) path = '.';
        if (path === '~' || path.startsWith('~/')) path = home + path.slice(1);
        const abs = path.startsWith('/') ? path : (cwd === '/' ? '' : cwd) + '/' + path;
        const out = [];
        for (const seg of abs.split('/')) {
          if (!seg || seg === '.') continue;
          if (seg === '..') out.pop(); else out.push(seg);
        }
        return '/' + out.join('/');
      },
      exists: p => nodes.has(p),
      isDir: p => nodes.get(p) === DIR,
      isFile: p => nodes.has(p) && nodes.get(p) !== DIR,
      read(p) { const v = nodes.get(p); if (v === undefined) throw new ShellError(p + ': No such file or directory'); if (v === DIR) throw new ShellError(p + ': Is a directory'); return v; },
      parent: p => (p === '/' ? '/' : p.slice(0, p.lastIndexOf('/')) || '/'),
      base: p => (p === '/' ? '/' : p.slice(p.lastIndexOf('/') + 1)),
      write(p, data, append) {
        const par = fs.parent(p);
        if (!fs.isDir(par)) throw new ShellError(p + ': No such file or directory');
        if (fs.isDir(p)) throw new ShellError(p + ': Is a directory');
        nodes.set(p, append && fs.isFile(p) ? nodes.get(p) + data : data);
      },
      mkdir(p, parents) {
        if (nodes.has(p)) { if (parents && fs.isDir(p)) return; throw new ShellError("cannot create directory '" + p + "': File exists"); }
        const par = fs.parent(p);
        if (!fs.isDir(par)) { if (parents) fs.mkdir(par, true); else throw new ShellError("cannot create directory '" + p + "': No such file or directory"); }
        nodes.set(p, DIR);
      },
      list(p) {
        const pre = p === '/' ? '/' : p + '/';
        const out = [];
        for (const k of nodes.keys()) if (k !== p && k.startsWith(pre) && k.indexOf('/', pre.length) < 0) out.push(k.slice(pre.length));
        return out.sort();
      },
      remove(p, recursive) {
        if (!nodes.has(p)) throw new ShellError("cannot remove '" + p + "': No such file or directory");
        if (fs.isDir(p)) {
          const kids = fs.list(p);
          if (kids.length && !recursive) throw new ShellError("cannot remove '" + p + "': Is a directory");
          for (const k of kids) fs.remove((p === '/' ? '' : p) + '/' + k, true);
        }
        nodes.delete(p);
      },
      walk(p, cb) { cb(p); if (fs.isDir(p)) for (const k of fs.list(p)) fs.walk((p === '/' ? '' : p) + '/' + k, cb); },
      copy(src, dst, recursive) {
        if (fs.isDir(src)) {
          if (!recursive) throw new ShellError("-r not specified; omitting directory '" + src + "'");
          fs.mkdir(dst, true);
          for (const k of fs.list(src)) fs.copy(src + '/' + k, dst + '/' + k, true);
        } else fs.write(dst, fs.read(src));
      },
      nodes,
    };
    for (const d of ['/bin', '/tmp', '/home', '/home/user', home]) if (!nodes.has(d)) nodes.set(d, DIR);
    if (seed) for (const name of Object.keys(seed)) {
      const p = fs.norm(name, home);
      fs.mkdir(fs.parent(p), true);
      nodes.set(p, String(seed[name]));
    }
    return fs;
  }

  /* ---------------------------------------------------------------- lexer */
  const OPS = ['<<<', '&&', '||', ';;', '>>', '<<', '&>', '>&', '|', '&', ';', '<', '>', '(', ')'];
  function lex(src) {
    const toks = [];
    let i = 0, line = 1;
    const pendingHeredocs = [];
    const n = src.length;
    function skipBalanced(open, close, start) {
      // returns index just past the matching close, honouring quotes
      let depth = 1, j = start;
      while (j < n && depth) {
        const c = src[j];
        if (c === '\\') { j += 2; continue; }
        if (c === "'") { j = src.indexOf("'", j + 1); if (j < 0) throw new ShellError('syntax error: unterminated quote', 2); j++; continue; }
        if (c === '"') { j = skipDq(j + 1); continue; }
        if (src.startsWith(open, j)) { depth++; j += open.length; continue; }
        if (src.startsWith(close, j)) { depth--; j += close.length; continue; }
        if (c === '\n') line++;
        j++;
      }
      if (depth) throw new ShellError('syntax error: unexpected end of file (missing "' + close + '")', 2);
      return j;
    }
    function skipDq(j) {
      while (j < n && src[j] !== '"') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '$' && src[j + 1] === '(') { j = skipBalanced('(', ')', j + 2); continue; }
        if (src[j] === '`') { j = src.indexOf('`', j + 1); if (j < 0) throw new ShellError('syntax error: unterminated backquote', 2); j++; continue; }
        if (src[j] === '\n') line++;
        j++;
      }
      if (j >= n) throw new ShellError('syntax error: unterminated quote', 2);
      return j + 1;
    }
    let atCmdStart = true;
    while (i < n) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '\\' && src[i + 1] === '\n') { i += 2; line++; continue; }
      if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '\n') {
        toks.push({ t: 'nl', line }); i++; line++; atCmdStart = true;
        // read heredoc bodies
        while (pendingHeredocs.length) {
          const h = pendingHeredocs.shift();
          const lines = [];
          for (;;) {
            if (i >= n) break;
            let e = src.indexOf('\n', i); if (e < 0) e = n;
            let ln = src.slice(i, e); i = e + 1; line++;
            if (h.strip) ln = ln.replace(/^\t+/, '');
            if (ln === h.delim) break;
            lines.push(ln);
          }
          h.tok.body = lines.join('\n') + (lines.length ? '\n' : '');
        }
        continue;
      }
      // (( arith )) at command start
      const prevTok = toks[toks.length - 1];
      if ((atCmdStart || (prevTok && prevTok.t === 'word' && prevTok.v === 'for')) && c === '(' && src[i + 1] === '(') {
        const j = skipBalanced('((', '))', i + 2);
        toks.push({ t: 'arith', v: src.slice(i + 2, j - 2), line });
        i = j; atCmdStart = false; continue;
      }
      // fd redirections like 2> 2>> 2>&1
      const fdm = /^(\d)(>>|>&|>|<)/.exec(src.slice(i, i + 4));
      if (fdm) { toks.push({ t: 'op', v: fdm[2], fd: +fdm[1], line }); i += fdm[0].length; continue; }
      let op = null;
      for (const o of OPS) if (src.startsWith(o, i)) { op = o; break; }
      if (op) {
        if (op === '<<') {
          i += 2;
          let strip = false; if (src[i] === '-') { strip = true; i++; }
          while (src[i] === ' ' || src[i] === '\t') i++;
          let m = /^(['"]?)([A-Za-z_0-9]+)\1/.exec(src.slice(i));
          if (!m) throw new ShellError('syntax error near "<<"', 2);
          i += m[0].length;
          const tok = { t: 'op', v: '<<', line, quoted: !!m[1], body: '' };
          pendingHeredocs.push({ tok, delim: m[2], strip });
          toks.push(tok); continue;
        }
        toks.push({ t: 'op', v: op, line }); i += op.length;
        atCmdStart = op !== '>' && op !== '<' && op !== '>>' && op !== '&>' && op !== '>&';
        continue;
      }
      // word
      let j = i;
      while (j < n) {
        const ch = src[j];
        if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === ';' || ch === '&' || ch === '|' || ch === '<' || ch === '>') break;
        if (ch === '(' && /^[A-Za-z_]\w*\+?=$/.test(src.slice(i, j))) { j = skipBalanced('(', ')', j + 1); continue; }
        if (ch === '(' || ch === ')') break;
        if (ch === '\\') { j += 2; continue; }
        if (ch === "'") { const k = src.indexOf("'", j + 1); if (k < 0) throw new ShellError('syntax error: unterminated quote', 2); for (let q = j; q < k; q++) if (src[q] === '\n') line++; j = k + 1; continue; }
        if (ch === '"') { j = skipDq(j + 1); continue; }
        if (ch === '`') { const k = src.indexOf('`', j + 1); if (k < 0) throw new ShellError('syntax error: unterminated backquote', 2); j = k + 1; continue; }
        if (ch === '$' && src[j + 1] === '(') { j = src[j + 2] === '(' ? skipBalanced('((', '))', j + 3) : skipBalanced('(', ')', j + 2); continue; }
        if (ch === '$' && src[j + 1] === '{') { j = skipBalanced('{', '}', j + 2); continue; }
        j++;
      }
      toks.push({ t: 'word', v: src.slice(i, j), line });
      i = j; atCmdStart = false;
    }
    toks.push({ t: 'nl', line });
    toks.push({ t: 'eof', line });
    return toks;
  }

  /* --------------------------------------------------------------- parser */
  const RESERVED = new Set(['if', 'then', 'elif', 'else', 'fi', 'for', 'in', 'do', 'done', 'while', 'until', 'case', 'esac', 'function', '{', '}', '!', '[[']);
  function parse(src) {
    const toks = lex(src);
    let p = 0;
    const peek = () => toks[p];
    const isWord = (v) => toks[p].t === 'word' && toks[p].v === v;
    const isOp = (v) => toks[p].t === 'op' && toks[p].v === v;
    const fail = (msg) => { throw new ShellError('line ' + toks[p].line + ': syntax error: ' + msg, 2); };
    const expectWord = (v) => { if (!isWord(v)) fail('expected "' + v + '" near "' + (toks[p].v || 'end of file') + '"'); p++; };
    const skipNl = () => { while (toks[p].t === 'nl' || isOp(';')) p++; };

    function list(stops) {
      const items = [];
      skipNl();
      while (toks[p].t !== 'eof') {
        if (toks[p].t === 'word' && stops.includes(toks[p].v)) break;
        if (isOp(')') || isOp(';;')) break;
        const ao = andOr();
        let bg = false;
        if (isOp('&')) { p++; bg = true; }
        items.push({ k: 'ao', ao, bg });
        if (isOp(';') || toks[p].t === 'nl') { skipNl(); continue; }
        if (bg) { skipNl(); continue; }
        break;
      }
      return { k: 'list', items };
    }
    function andOr() {
      const parts = [pipeline()]; const ops = [];
      while (isOp('&&') || isOp('||')) { ops.push(toks[p].v); p++; while (toks[p].t === 'nl') p++; parts.push(pipeline()); }
      return { parts, ops };
    }
    function pipeline() {
      let neg = false;
      if (isWord('!')) { p++; neg = true; }
      const cmds = [command()];
      while (isOp('|')) { p++; while (toks[p].t === 'nl') p++; cmds.push(command()); }
      return { k: 'pipe', cmds, neg };
    }
    function redirects(node) {
      for (;;) {
        const t = toks[p];
        if (t.t !== 'op') break;
        if (t.v === '>' || t.v === '>>' || t.v === '<' || t.v === '&>' || t.v === '>&') {
          p++;
          if (toks[p].t !== 'word') fail('expected file name after "' + t.v + '"');
          node.redirs.push({ op: t.v, fd: t.fd == null ? (t.v === '<' ? 0 : 1) : t.fd, target: toks[p].v });
          p++; continue;
        }
        if (t.v === '<<<') { p++; if (toks[p].t !== 'word') fail('expected word after "<<<"'); node.redirs.push({ op: '<<<', fd: 0, target: toks[p].v }); p++; continue; }
        if (t.v === '<<') { p++; node.redirs.push({ op: '<<', fd: 0, body: t.body, quoted: t.quoted }); continue; }
        break;
      }
    }
    function command() {
      const t = peek();
      let node;
      if (t.t === 'arith') { p++; node = { k: 'arith', src: t.v, redirs: [] }; }
      else if (t.t === 'op' && t.v === '(') { p++; const body = list([]); if (!isOp(')')) fail('expected ")"'); p++; node = { k: 'subshell', body, redirs: [] }; }
      else if (t.t === 'word' && t.v === '{') { p++; const body = list(['}']); expectWord('}'); node = { k: 'group', body, redirs: [] }; }
      else if (t.t === 'word' && t.v === 'if') node = ifCmd();
      else if (t.t === 'word' && (t.v === 'while' || t.v === 'until')) {
        p++; const cond = list(['do']); expectWord('do'); const body = list(['done']); expectWord('done');
        node = { k: 'while', until: t.v === 'until', cond, body, redirs: [] };
      }
      else if (t.t === 'word' && t.v === 'for') node = forCmd();
      else if (t.t === 'word' && t.v === 'case') node = caseCmd();
      else if (t.t === 'word' && t.v === '[[') {
        p++; const words = [];
        while (!isWord(']]')) { if (toks[p].t === 'eof' || toks[p].t === 'nl') fail('expected "]]"'); if (toks[p].t === 'op') { words.push(toks[p].v); p++; continue; } words.push(toks[p].v); p++; }
        p++; node = { k: 'dbl', words, redirs: [] };
      }
      else if (t.t === 'word' && t.v === 'function') {
        p++; const name = toks[p].v; p++;
        if (isOp('(')) { p++; if (!isOp(')')) fail('expected ")"'); p++; }
        skipNl(); const body = command(); node = { k: 'func', name, body, redirs: [] };
        return node;
      }
      else if (t.t === 'word' && toks[p + 1].t === 'op' && toks[p + 1].v === '(' && toks[p + 2].t === 'op' && toks[p + 2].v === ')' && /^[A-Za-z_][\w.-]*$/.test(t.v)) {
        p += 3; skipNl(); const body = command(); return { k: 'func', name: t.v, body, redirs: [] };
      }
      else return simple();
      redirects(node);
      return node;
    }
    function ifCmd() {
      p++;
      const branches = [];
      let cond = list(['then']); expectWord('then');
      let body = list(['elif', 'else', 'fi']);
      branches.push({ cond, body });
      let els = null;
      for (;;) {
        if (isWord('elif')) { p++; cond = list(['then']); expectWord('then'); body = list(['elif', 'else', 'fi']); branches.push({ cond, body }); continue; }
        if (isWord('else')) { p++; els = list(['fi']); }
        expectWord('fi'); break;
      }
      return { k: 'if', branches, els, redirs: [] };
    }
    function forCmd() {
      p++;
      if (toks[p].t === 'arith') {
        const parts = toks[p].v.split(';'); p++;
        if (parts.length !== 3) fail('expected three expressions in for (( ))');
        skipNl(); expectWord('do'); const body = list(['done']); expectWord('done');
        return { k: 'cfor', init: parts[0], cond: parts[1], step: parts[2], body, redirs: [] };
      }
      const name = toks[p].v; if (toks[p].t !== 'word' || !/^[A-Za-z_]\w*$/.test(name)) fail('bad for loop variable'); p++;
      let words = null;
      while (toks[p].t === 'nl') p++;
      if (isWord('in')) { p++; words = []; while (toks[p].t === 'word') { words.push(toks[p].v); p++; } }
      skipNl(); expectWord('do'); const body = list(['done']); expectWord('done');
      return { k: 'for', name, words, body, redirs: [] };
    }
    function caseCmd() {
      p++; const word = toks[p].v; p++;
      while (toks[p].t === 'nl') p++;
      expectWord('in');
      const arms = [];
      skipNl();
      while (!isWord('esac')) {
        if (toks[p].t === 'eof') fail('expected "esac"');
        if (isOp('(')) p++;
        const pats = [];
        for (;;) { if (toks[p].t !== 'word') fail('bad case pattern'); pats.push(toks[p].v); p++; if (isOp('|')) { p++; continue; } break; }
        if (!isOp(')')) fail('expected ")" in case'); p++;
        const body = list(['esac']);
        arms.push({ pats, body });
        if (isOp(';;')) p++;
        skipNl();
      }
      p++;
      return { k: 'case', word, arms, redirs: [] };
    }
    function simple() {
      const node = { k: 'cmd', assigns: [], words: [], redirs: [], line: toks[p].line };
      for (;;) {
        const t = toks[p];
        if (t.t === 'word') {
          if (!node.words.length && /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=/.test(t.v)) { node.assigns.push(t.v); p++; continue; }
          node.words.push(t.v); p++; continue;
        }
        if (t.t === 'op' && (t.v === '>' || t.v === '>>' || t.v === '<' || t.v === '<<' || t.v === '<<<' || t.v === '&>' || t.v === '>&')) { redirects(node); continue; }
        break;
      }
      if (!node.words.length && !node.assigns.length && !node.redirs.length) fail('unexpected "' + (toks[p].v || toks[p].t) + '"');
      return node;
    }
    const prog = list([]);
    if (toks[p].t !== 'eof') fail('unexpected "' + (toks[p].v || toks[p].t) + '"');
    return prog;
  }

  /* -------------------------------------------------------- arithmetic */
  function arith(src, sh) {
    const toks = [];
    const re = /\s*(0x[0-9a-fA-F]+|\d+|[A-Za-z_]\w*|\*\*=|<<=|>>=|\+\+|--|\*\*|<<|>>|<=|>=|==|!=|&&|\|\||[-+*\/%&|^]=|[-+*\/%<>=!~&|^?:(),])/y;
    let m, i = 0;
    src = src.trim();
    while (i < src.length) {
      re.lastIndex = i; m = re.exec(src);
      if (!m) throw new ShellError('arithmetic syntax error: "' + src.slice(i).trim() + '"');
      toks.push(m[1]); i = re.lastIndex;
      while (src[i] === ' ' || src[i] === '\t' || src[i] === '\n') i++;
    }
    let p = 0;
    const isName = t => t && /^[A-Za-z_]/.test(t);
    const getVar = name => { const v = sh.getVar(name); if (v === '' || v == null) return 0; const x = /^\s*-?\d+\s*$/.test(v) ? parseInt(v, 10) : (isName(v.trim()) ? getVar(v.trim()) : Number(v)); return isNaN(x) ? 0 : x; };
    const setVar = (name, v) => { sh.setVar(name, String(v)); return v; };
    const trunc = x => (x < 0 ? Math.ceil(x) : Math.floor(x));
    function expr() { return comma(); }
    function comma() { let v = assign(); while (toks[p] === ',') { p++; v = assign(); } return v; }
    function assign() {
      if (isName(toks[p]) && /^([-+*\/%&|^]|\*\*|<<|>>)?=$/.test(toks[p + 1] || '') && toks[p + 1] !== '==') {
        const name = toks[p]; const op = toks[p + 1]; p += 2;
        const r = assign();
        if (op === '=') return setVar(name, r);
        const cur = getVar(name);
        return setVar(name, binop(op.slice(0, -1), cur, r));
      }
      return ternary();
    }
    function ternary() {
      const c = binary(0);
      if (toks[p] === '?') { p++; const a = assign(); if (toks[p] !== ':') throw new ShellError('arithmetic: expected ":"'); p++; const b = assign(); return c ? a : b; }
      return c;
    }
    const PREC = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    function binop(op, a, b) {
      switch (op) {
        case '+': return a + b; case '-': return a - b; case '*': return a * b;
        case '/': if (b === 0) throw new ShellError('division by 0'); return trunc(a / b);
        case '%': if (b === 0) throw new ShellError('division by 0'); return a % b;
        case '**': return Math.pow(a, b);
        case '<<': return a << b; case '>>': return a >> b;
        case '&': return a & b; case '|': return a | b; case '^': return a ^ b;
        case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b);
        case '==': return +(a === b); case '!=': return +(a !== b);
        case '&&': return +(!!a && !!b); case '||': return +(!!a || !!b);
      }
      throw new ShellError('arithmetic: bad operator ' + op);
    }
    function binary(level) {
      if (level >= PREC.length) return power();
      let v = binary(level + 1);
      while (PREC[level].includes(toks[p])) {
        const op = toks[p++];
        if (op === '&&' && !v) { binary(level + 1); v = 0; continue; }
        if (op === '||' && v) { binary(level + 1); v = 1; continue; }
        v = binop(op, v, binary(level + 1));
      }
      return v;
    }
    function power() { const b = unary(); if (toks[p] === '**') { p++; return Math.pow(b, power()); } return b; }
    function unary() {
      const t = toks[p];
      if (t === '-') { p++; return -unary(); }
      if (t === '+') { p++; return +unary(); }
      if (t === '!') { p++; return +!unary(); }
      if (t === '~') { p++; return ~unary(); }
      if ((t === '++' || t === '--') && isName(toks[p + 1])) { p += 2; return setVar(toks[p - 1], getVar(toks[p - 1]) + (t === '++' ? 1 : -1)); }
      return postfix();
    }
    function postfix() {
      const t = toks[p];
      if (t === '(') { p++; const v = expr(); if (toks[p] !== ')') throw new ShellError('arithmetic: expected ")"'); p++; return v; }
      if (t === undefined) throw new ShellError('arithmetic: unexpected end of expression');
      if (/^0x/i.test(t)) { p++; return parseInt(t, 16); }
      if (/^\d/.test(t)) { p++; return /^0\d/.test(t) ? parseInt(t, 8) : parseInt(t, 10); }
      if (isName(t)) {
        p++;
        if (toks[p] === '++' || toks[p] === '--') { const op = toks[p++]; const old = getVar(t); setVar(t, old + (op === '++' ? 1 : -1)); return old; }
        return getVar(t);
      }
      throw new ShellError('arithmetic syntax error near "' + t + '"');
    }
    if (!toks.length) return 0;
    const v = expr();
    if (p < toks.length) throw new ShellError('arithmetic syntax error near "' + toks[p] + '"');
    return trunc(v);
  }

  /* --------------------------------------------------------- glob/pattern */
  function globToRe(pat, anchored) {
    let re = '';
    for (let i = 0; i < pat.length; i++) {
      const c = pat[i];
      if (c === '\\' && i + 1 < pat.length) { re += '\\' + pat[++i]; continue; }
      if (c === '*') re += '[\\s\\S]*';
      else if (c === '?') re += '[\\s\\S]';
      else if (c === '[') {
        const j = pat.indexOf(']', i + 2);
        if (j < 0) { re += '\\['; continue; }
        let body = pat.slice(i + 1, j); if (body[0] === '!') body = '^' + body.slice(1);
        re += '[' + body.replace(/\\/g, '\\\\') + ']'; i = j;
      } else re += c.replace(/[.+^${}()|\]\\\/]/g, '\\$&');
    }
    return new RegExp(anchored === false ? re : '^' + re + '$');
  }
  const hasGlob = s => /[*?[]/.test(s);

  /* ---------------------------------------------------------------- shell */
  function createShell(io) {
    const out0 = io.out;
    const err0 = io.err || io.out;
    const home = '/home/user/project';
    const fs = makeFS(io.files, home);
    const sh = {
      fs,
      cwd: home,
      vars: new Map([['HOME', home], ['PWD', home], ['USER', 'user'], ['SHELL', '/bin/sh'], ['PATH', '/bin'], ['IFS', ' \t\n'], ['PS1', '$ '], ['RANDOM', ''], ['?', '0']]),
      exported: new Set(['HOME', 'PWD', 'USER', 'SHELL', 'PATH']),
      locals: [],
      funcs: new Map(),
      arrays: new Map(),
      positional: [],
      status: 0,
      getVar(name) {
        if (name === 'RANDOM') return String(Math.floor(Math.random() * 32768));
        if (name === '?') return String(sh.status);
        if (name === '#') return String(sh.positional.length);
        if (name === '@' || name === '*') return sh.positional.join(' ');
        if (name === '$') return '4242';
        if (name === '0') return 'sh';
        if (/^\d+$/.test(name)) return sh.positional[+name - 1] || '';
        if (name === 'PWD') return sh.cwd;
        if (sh.arrays.has(name)) { const a = sh.arrays.get(name); return a[0] == null ? '' : a[0]; }
        const v = sh.vars.get(name);
        return v == null ? '' : v;
      },
      isSet: name => sh.vars.has(name) || (/^\d+$/.test(name) && +name <= sh.positional.length && +name > 0),
      setVar(name, v) {
        if (!/^[A-Za-z_]\w*$/.test(name)) throw new ShellError(name + ': not a valid identifier');
        if (sh.readonly && sh.readonly.has(name)) throw new ShellError(name + ': readonly variable');
        if (sh.arrays.has(name)) { sh.arrays.get(name)[0] = v; return; }
        sh.vars.set(name, v);
      },
    };

    /* ---- word expansion ---- */
    function expandParam(body) {
      // body without ${ }
      let m;
      if ((m = /^(#|!)?([A-Za-z_]\w*)\[([^\]]*)\]$/.exec(body))) {
        const arr = sh.arrays.get(m[2]) || (sh.vars.has(m[2]) ? [sh.vars.get(m[2])] : []);
        const all = m[3] === '@' || m[3] === '*';
        if (m[1] === '#') return { v: String(all ? arr.filter(x => x != null).length : (arr[arith(m[3], sh)] || '').length) };
        if (m[1] === '!') return { v: arr.map((x, k) => (x == null ? null : String(k))).filter(x => x != null).join(' ') };
        if (all) return { v: arr.filter(x => x != null).join(' '), list: arr.filter(x => x != null) };
        let idx = arith(expandStr(m[3]), sh); if (idx < 0) idx += arr.length;
        return { v: arr[idx] == null ? '' : arr[idx] };
      }
      if ((m = /^#([A-Za-z_]\w*|\d+|[@*])$/.exec(body))) return { v: String(m[1] === '@' || m[1] === '*' ? sh.positional.length : sh.getVar(m[1]).length) };
      if ((m = /^([A-Za-z_]\w*|\d+|[@*#?$])(?::?([-=+?])([\s\S]*))?$/.exec(body)) && (body.indexOf(':') < 0 || /^[^:]+:[-=+?]/.test(body) || !body.includes(':'))) {
        const name = m[1], op = m[2], arg = m[3];
        const colon = body.charAt(name.length) === ':';
        const val = sh.getVar(name);
        const unset = colon ? val === '' : !sh.isSet(name);
        if (!op) return { v: val };
        if (op === '-') return { v: unset ? expandStr(arg) : val };
        if (op === '=') { if (unset) { const nv = expandStr(arg); sh.setVar(name, nv); return { v: nv }; } return { v: val }; }
        if (op === '+') return { v: unset ? '' : expandStr(arg) };
        if (op === '?') { if (unset) throw new ShellError(name + ': ' + (arg ? expandStr(arg) : 'parameter null or not set')); return { v: val }; }
      }
      if ((m = /^([A-Za-z_]\w*):(-?\d+)(?::(\d+))?$/.exec(body))) {
        const v = sh.getVar(m[1]); let s = +m[2]; if (s < 0) s = Math.max(0, v.length + s);
        return { v: m[3] != null ? v.substr(s, +m[3]) : v.slice(s) };
      }
      if ((m = /^([A-Za-z_]\w*)(##?|%%?)([\s\S]*)$/.exec(body))) {
        const v = sh.getVar(m[1]); const pat = expandStr(m[3]); const greedy = m[2].length === 2;
        const re = globToRe(pat, false).source;
        if (m[2][0] === '#') { const r = new RegExp('^' + (greedy ? re : re.replace(/\[\\s\\S\]\*/g, '[\\s\\S]*?'))); return { v: v.replace(r, '') }; }
        // suffix removal: try shortest/longest
        let best = v;
        const full = new RegExp('^' + re + '$');
        if (greedy) { for (let k = 0; k <= v.length; k++) if (full.test(v.slice(k))) { best = v.slice(0, k); break; } }
        else { for (let k = v.length; k >= 0; k--) if (full.test(v.slice(k))) { best = v.slice(0, k); break; } }
        return { v: best };
      }
      if ((m = /^([A-Za-z_]\w*)\/(\/?)([^/]*)(?:\/([\s\S]*))?$/.exec(body))) {
        const v = sh.getVar(m[1]); const re = globToRe(expandStr(m[3]), false); const rep = m[4] != null ? expandStr(m[4]) : '';
        return { v: v.replace(new RegExp(re.source, m[2] ? 'g' : ''), () => rep) };
      }
      if ((m = /^([A-Za-z_]\w*)(\^\^?|,,?)$/.exec(body))) {
        const v = sh.getVar(m[1]);
        if (m[2] === '^^') return { v: v.toUpperCase() }; if (m[2] === ',,') return { v: v.toLowerCase() };
        if (m[2] === '^') return { v: v.charAt(0).toUpperCase() + v.slice(1) }; return { v: v.charAt(0).toLowerCase() + v.slice(1) };
      }
      throw new ShellError('${' + body + '}: bad substitution');
    }
    function cmdSubst(src) {
      let buf = '';
      const saved = { out: sh.curOut, err: sh.curErr };
      try { runList(parse(src), { stdin: sh.curIn, out: s => { buf += s; }, err: sh.curErrFn || err0 }); }
      catch (e) { if (!(e instanceof ExitSignal)) throw e; sh.status = e.code; }
      void saved;
      return buf.replace(/\n+$/, '');
    }
    // Expand a raw word into a list of segments [{s, q}] where q=true means quoted (no split/glob)
    function expandSegments(w, inDq) {
      const segs = [];
      let i = 0; const n = w.length;
      let lit = '';
      const flush = (q) => { if (lit) { segs.push({ s: lit, q }); lit = ''; } };
      while (i < n) {
        const c = w[i];
        if (c === '\\') {
          if (inDq) { const d = w[i + 1]; if ('$`"\\\n'.includes(d)) { lit += d === '\n' ? '' : d; i += 2; } else { lit += c; i++; } continue; }
          flush(false); if (i + 1 < n) segs.push({ s: w[i + 1], q: true }); i += 2; continue;
        }
        if (c === "'" && !inDq) { flush(false); const k = w.indexOf("'", i + 1); segs.push({ s: w.slice(i + 1, k), q: true }); i = k + 1; continue; }
        if (c === '"' && !inDq) {
          flush(false);
          let k = i + 1, depth = 0;
          while (k < n) { const d = w[k]; if (d === '\\') { k += 2; continue; } if (d === '$' && w[k + 1] === '(') { depth++; k += 2; continue; } if (d === ')' && depth) { depth--; k++; continue; } if (d === '"' && !depth) break; k++; }
          const inner = expandSegments(w.slice(i + 1, k), true);
          const joined = inner.map(x => x.s).join('');
          segs.push({ s: joined, q: true, dq: true, at: inner.at });
          i = k + 1; continue;
        }
        if (c === '`') { flush(inDq); const k = w.indexOf('`', i + 1); segs.push({ s: cmdSubst(w.slice(i + 1, k)), q: inDq }); i = k + 1; continue; }
        if (c === '$') {
          const d = w[i + 1];
          if (d === '(' && w[i + 2] === '(') {
            flush(inDq);
            let depth = 2, k = i + 3; while (k < n && depth) { if (w[k] === '(') depth++; else if (w[k] === ')') depth--; k++; }
            const inner = w.slice(i + 3, k - 2);
            segs.push({ s: String(arith(expandStr(inner), sh)), q: inDq }); i = k; continue;
          }
          if (d === '(') {
            flush(inDq);
            let depth = 1, k = i + 2;
            while (k < n && depth) { const e = w[k]; if (e === '\\') { k += 2; continue; } if (e === "'") { k = w.indexOf("'", k + 1) + 1; continue; } if (e === '(') depth++; else if (e === ')') depth--; k++; }
            segs.push({ s: cmdSubst(w.slice(i + 2, k - 1)), q: inDq }); i = k; continue;
          }
          if (d === '{') {
            flush(inDq);
            let depth = 1, k = i + 2; while (k < n && depth) { if (w[k] === '{') depth++; else if (w[k] === '}') depth--; k++; }
            segs.push({ s: expandParam(w.slice(i + 2, k - 1)).v, q: inDq }); i = k; continue;
          }
          if (d === '@' && inDq) { flush(true); segs.push({ s: sh.positional.join(' '), q: true }); segs.at = true; i += 2; continue; }
          let m = /^([A-Za-z_]\w*|\d|[@*#?$!-])/.exec(w.slice(i + 1));
          if (m) { flush(inDq); segs.push({ s: sh.getVar(m[1]), q: inDq }); i += 1 + m[1].length; continue; }
          lit += c; i++; continue;
        }
        lit += c; i++;
      }
      flush(inDq);
      if (inDq && segs.length === 0) segs.push({ s: '', q: true });
      return segs;
    }
    function expandStr(w) { return expandSegments(w, false).map(x => x.s).join(''); }
    function expandHeredocBody(body) { return expandSegments(body.replace(/"/g, '\\"'), true).map(x => x.s).join(''); }
    function tilde(w) { return w === '~' ? home : w.startsWith('~/') ? home + w.slice(1) : w; }
    // full expansion: field splitting + globbing
    function expandWords(words) {
      const result = [];
      for (const raw of words) {
        // special: "$@" -> separate words
        if (raw === '"$@"') { for (const a of sh.positional) result.push(a); continue; }
        const am = /^"\$\{([A-Za-z_]\w*)\[[@]\]\}"$/.exec(raw);
        if (am) { for (const a of (sh.arrays.get(am[1]) || []).filter(x => x != null)) result.push(a); continue; }
        const segs = expandSegments(tilde(raw), false);
        const ifs = sh.getVar('IFS');
        const fields = [];
        let cur = '', curHasQuoted = false, curGlob = '', any = false;
        const pushField = () => { if (any || curHasQuoted) fields.push({ s: cur, glob: curGlob }); cur = ''; curGlob = ''; curHasQuoted = false; any = false; };
        for (const seg of segs) {
          if (seg.q) { cur += seg.s; curGlob += seg.s.replace(/[*?[\]\\]/g, '\\$&'); curHasQuoted = true; continue; }
          // unquoted: split on IFS
          for (const ch of seg.s) {
            if (ifs.includes(ch)) { if (any || curHasQuoted) pushField(); continue; }
            cur += ch; curGlob += ch; any = true;
          }
        }
        if (any || curHasQuoted) pushField();
        for (const f of fields) {
          if (!/(^|[^\\])[*?[]/.test(f.glob)) { result.push(f.s); continue; }
          const matches = glob(f.glob);
          if (matches.length) result.push(...matches); else result.push(f.s);
        }
      }
      return result;
    }
    function glob(pat) {
      const abs = pat.startsWith('/');
      const parts = pat.split('/').filter(Boolean);
      let cands = [abs ? '/' : sh.cwd];
      let rels = [abs ? '/' : ''];
      for (let pi = 0; pi < parts.length; pi++) {
        const part = parts[pi];
        const nc = [], nr = [];
        for (let ci = 0; ci < cands.length; ci++) {
          const base = cands[ci], rel = rels[ci];
          const join = (a, b) => (a === '/' ? '/' + b : a ? a + '/' + b : b);
          if (!hasGlob(part)) { const np = fs.norm(part, base); if (fs.exists(np)) { nc.push(np); nr.push(join(rel, part.replace(/\\(.)/g, '$1'))); } continue; }
          if (!fs.isDir(base)) continue;
          const re = globToRe(part);
          for (const name of fs.list(base)) {
            if (name[0] === '.' && part[0] !== '.') continue;
            if (re.test(name)) { nc.push(fs.norm(name, base)); nr.push(join(rel, name)); }
          }
        }
        cands = nc; rels = nr;
      }
      return rels.sort();
    }

    /* ---- stdin helpers ---- */
    function bufferIn(text) {
      let pos = 0;
      return {
        readLine() { if (pos >= text.length) return null; let e = text.indexOf('\n', pos); if (e < 0) e = text.length; const l = text.slice(pos, e); pos = e + 1; return l; },
        readAll() { const r = text.slice(pos); pos = text.length; return r; },
      };
    }
    const ttyIn = {
      tty: true,
      readLine() { const l = io.readLine ? io.readLine() : null; return l == null ? null : String(l).replace(/\n$/, ''); },
      readAll() { let s = ''; for (;;) { const l = ttyIn.readLine(); if (l == null) break; s += l + '\n'; } return s; },
    };
    const nullIn = { readLine: () => null, readAll: () => '' };

    /* ---- execution ---- */
    function runList(list, ctx) {
      let st = 0;
      for (const item of list.items) {
        st = runAndOr(item.ao, ctx);
        sh.status = st;
      }
      return st;
    }
    function runAndOr(ao, ctx) {
      let st = runPipe(ao.parts[0], ctx);
      for (let i = 0; i < ao.ops.length; i++) {
        sh.status = st;
        if (ao.ops[i] === '&&' ? st === 0 : st !== 0) st = runPipe(ao.parts[i + 1], ctx);
      }
      return st;
    }
    function runPipe(pipe, ctx) {
      let st;
      if (pipe.cmds.length === 1) st = runCmd(pipe.cmds[0], ctx);
      else {
        let input = ctx.stdin;
        for (let i = 0; i < pipe.cmds.length; i++) {
          const last = i === pipe.cmds.length - 1;
          let buf = '';
          const c2 = { stdin: input, out: last ? ctx.out : (s => { buf += s; }), err: ctx.err };
          try { st = runCmd(pipe.cmds[i], c2); }
          catch (e) { if (e instanceof ExitSignal && !last) st = e.code; else throw e; }
          input = bufferIn(buf);
        }
      }
      return pipe.neg ? (st === 0 ? 1 : 0) : st;
    }
    function applyRedirs(redirs, ctx) {
      if (!redirs.length) return { ctx, finish: () => {} };
      const nctx = Object.assign({}, ctx);
      const pending = [];
      for (const r of redirs) {
        if (r.op === '<<<') { nctx.stdin = bufferIn(expandStr(tilde(r.target)) + '\n'); continue; }
        if (r.op === '<<') { nctx.stdin = bufferIn(r.quoted ? r.body : expandHeredocBody(r.body)); continue; }
        const target = expandWords([r.target])[0] || '';
        if (r.op === '>&' && /^\d$/.test(target)) {
          if (r.fd === 2 && target === '1') nctx.err = nctx.out;
          else if (r.fd === 1 && target === '2') nctx.out = nctx.err;
          continue;
        }
        const path = fs.norm(target, sh.cwd);
        if (r.op === '<') { nctx.stdin = bufferIn(target === '/dev/null' ? '' : fs.read(path)); continue; }
        if (target === '/dev/null') { if (r.op === '&>' || r.op === '>&') { nctx.out = () => {}; nctx.err = () => {}; } else if (r.fd === 2) nctx.err = () => {}; else nctx.out = () => {}; continue; }
        if (target === '/dev/stdout') { if (r.fd === 2) nctx.err = ctx.out; continue; }
        if (target === '/dev/stderr') { if (r.fd === 1) nctx.out = ctx.err; continue; }
        const append = r.op === '>>';
        if (!append) fs.write(path, ''); else if (!fs.exists(path)) fs.write(path, '');
        const entry = { path, buf: '' };
        pending.push(entry);
        const sink = s => { entry.buf += s; if (entry.buf.length > 4096) { fs.write(path, entry.buf, true); entry.buf = ''; } };
        if (r.op === '&>' || r.op === '>&') { nctx.out = sink; nctx.err = sink; }
        else if (r.fd === 2) nctx.err = sink; else nctx.out = sink;
      }
      return { ctx: nctx, finish: () => { for (const e of pending) if (e.buf) fs.write(e.path, e.buf, true); } };
    }
    function withRedirs(node, ctx, fn) {
      const { ctx: c, finish } = applyRedirs(node.redirs, ctx);
      try { return fn(c); } finally { finish(); }
    }
    let steps = 0;
    function tick() { if (++steps > 1e7) throw new ShellError('step limit reached (possible infinite loop)', 130); }
    function runCmd(node, ctx) {
      tick();
      switch (node.k) {
        case 'cmd': return runSimple(node, ctx);
        case 'group': return withRedirs(node, ctx, c => runList(node.body, c));
        case 'subshell': return withRedirs(node, ctx, c => {
          const saved = { cwd: sh.cwd, vars: new Map(sh.vars), funcs: new Map(sh.funcs) };
          try { return runList(node.body, c); }
          catch (e) { if (e instanceof ExitSignal) return e.code; throw e; }
          finally { sh.cwd = saved.cwd; sh.vars = saved.vars; sh.funcs = saved.funcs; }
        });
        case 'arith': return withRedirs(node, ctx, () => (arith(expandArith(node.src), sh) !== 0 ? 0 : 1));
        case 'if': return withRedirs(node, ctx, c => {
          for (const b of node.branches) if (runList(b.cond, c) === 0) return runList(b.body, c);
          return node.els ? runList(node.els, c) : 0;
        });
        case 'while': return withRedirs(node, ctx, c => {
          let st = 0;
          for (;;) {
            tick();
            const cs = runList(node.cond, c);
            if (node.until ? cs === 0 : cs !== 0) break;
            try { st = runList(node.body, c); }
            catch (e) {
              if (e instanceof BreakSignal) { if (e.n > 1) { e.n--; throw e; } break; }
              if (e instanceof ContinueSignal) { if (e.n > 1) { e.n--; throw e; } continue; }
              throw e;
            }
          }
          return st;
        });
        case 'for': return withRedirs(node, ctx, c => {
          const items = node.words ? expandWords(node.words) : sh.positional.slice();
          let st = 0;
          for (const it of items) {
            tick();
            sh.setVar(node.name, it);
            try { st = runList(node.body, c); }
            catch (e) {
              if (e instanceof BreakSignal) { if (e.n > 1) { e.n--; throw e; } break; }
              if (e instanceof ContinueSignal) { if (e.n > 1) { e.n--; throw e; } continue; }
              throw e;
            }
          }
          return st;
        });
        case 'cfor': return withRedirs(node, ctx, c => {
          let st = 0;
          if (node.init.trim()) arith(expandArith(node.init), sh);
          for (;;) {
            tick();
            if (node.cond.trim() && arith(expandArith(node.cond), sh) === 0) break;
            try { st = runList(node.body, c); }
            catch (e) {
              if (e instanceof BreakSignal) { if (e.n > 1) { e.n--; throw e; } break; }
              if (!(e instanceof ContinueSignal)) throw e;
              if (e.n > 1) { e.n--; throw e; }
            }
            if (node.step.trim()) arith(expandArith(node.step), sh);
          }
          return st;
        });
        case 'case': return withRedirs(node, ctx, c => {
          const w = expandStr(tilde(node.word));
          for (const arm of node.arms) {
            for (const pat of arm.pats) {
              const pp = expandSegments(pat, false).map(s => (s.q ? s.s.replace(/[*?[\]\\]/g, '\\$&') : s.s)).join('');
              if (globToRe(pp).test(w)) return runList(arm.body, c);
            }
          }
          return 0;
        });
        case 'func': sh.funcs.set(node.name, node.body); return 0;
        case 'dbl': return withRedirs(node, ctx, () => dblTest(node.words));
      }
      throw new ShellError('cannot execute node ' + node.k);
    }
    function expandArith(src) {
      // expand $vars and $(..) inside arithmetic, leave bare names for arith()
      return expandSegments(src, true).map(s => s.s).join('');
    }
    function runSimple(node, ctx) {
      const words = expandWords(node.words);
      if (!words.length) {
        for (const a of node.assigns) doAssign(a);
        return withRedirs(node, ctx, () => sh.status);
      }
      const tempVars = [];
      for (const a of node.assigns) {
        const eq = a.indexOf('=');
        const name = a.slice(0, eq).replace(/\+$/, '');
        tempVars.push([name, sh.vars.has(name) ? sh.vars.get(name) : null]);
        doAssign(a);
      }
      try {
        return withRedirs(node, ctx, c => execute(words, c, node.line));
      } finally {
        for (const [name, old] of tempVars) { if (old == null) sh.vars.delete(name); else sh.vars.set(name, old); }
      }
    }
    function doAssign(a) {
      const eq = a.indexOf('=');
      let name = a.slice(0, eq); const plus = name.endsWith('+'); if (plus) name = name.slice(0, -1);
      const rawv = a.slice(eq + 1);
      const im = /^([A-Za-z_]\w*)\[([^\]]*)\]$/.exec(name);
      if (im) {
        const arr = sh.arrays.get(im[1]) || (sh.vars.has(im[1]) ? [sh.vars.get(im[1])] : []);
        let idx = arith(expandStr(im[2]), sh); if (idx < 0) idx += arr.length;
        const v = expandStr(tilde(rawv));
        arr[idx] = plus ? (arr[idx] || '') + v : v;
        sh.arrays.set(im[1], arr); sh.vars.delete(im[1]); return;
      }
      if (rawv[0] === '(' && rawv[rawv.length - 1] === ')') {
        const items = expandWords(lex(rawv.slice(1, -1)).filter(t => t.t === 'word').map(t => t.v));
        const arr = plus ? (sh.arrays.get(name) || []).concat(items) : items;
        sh.arrays.set(name, arr); sh.vars.delete(name); return;
      }
      const v = expandStr(tilde(rawv));
      sh.setVar(name, plus ? sh.getVar(name) + v : v);
    }
    function execute(words, ctx, line) {
      const name = words[0];
      const args = words.slice(1);
      sh.curIn = ctx.stdin; sh.curErrFn = ctx.err;
      if (sh.funcs.has(name)) {
        const savedPos = sh.positional;
        sh.positional = args;
        sh.locals.push(new Map());
        try { return runCmd(sh.funcs.get(name), ctx); }
        catch (e) { if (e instanceof ReturnSignal) return e.code; throw e; }
        finally {
          sh.positional = savedPos;
          const loc = sh.locals.pop();
          for (const [k, old] of loc) { if (old == null) sh.vars.delete(k); else sh.vars.set(k, old); }
        }
      }
      const b = Object.prototype.hasOwnProperty.call(BUILTINS, name) ? BUILTINS[name] : null;
      if (!b) {
        // run a script file from the VFS: ./script.sh or sh script.sh
        if (name.includes('/') && fs.isFile(fs.norm(name, sh.cwd))) return runScriptFile(fs.norm(name, sh.cwd), args, ctx);
        ctx.err('sh: ' + (line ? 'line ' + line + ': ' : '') + name + ': command not found\n');
        return 127;
      }
      try {
        const r = b(args, ctx);
        return r == null ? 0 : r;
      } catch (e) {
        if (e instanceof ShellError) { ctx.err(name + ': ' + e.message + '\n'); return e.code || 1; }
        throw e;
      }
    }
    function runScriptFile(path, args, ctx) {
      const code = fs.read(path);
      const savedPos = sh.positional; sh.positional = args;
      try { return runList(parse(code), ctx); }
      catch (e) { if (e instanceof ExitSignal) return e.code; throw e; }
      finally { sh.positional = savedPos; }
    }

    /* ---- test / [[ ]] ---- */
    function testEval(a, dbl) {
      let p = 0;
      const fileTest = (op, f) => {
        const path = fs.norm(f, sh.cwd);
        switch (op) {
          case '-e': case '-a': return fs.exists(path);
          case '-f': return fs.isFile(path);
          case '-d': return fs.isDir(path);
          case '-s': return fs.isFile(path) && fs.read(path).length > 0;
          case '-r': case '-w': case '-x': return fs.exists(path);
        }
        return null;
      };
      const num = s => { if (!/^\s*-?\d+\s*$/.test(s)) throw new ShellError(s + ': integer expression expected', 2); return parseInt(s, 10); };
      function primary() {
        const t = a[p];
        if (t === '!') { p++; return !primary(); }
        if (t === '(' ) { p++; const v = or(); if (a[p] !== ')') throw new ShellError('missing ")"', 2); p++; return v; }
        if (a.length - p >= 3 && isBinary(a[p + 1])) {
          const l = a[p], op = a[p + 1], r = a[p + 2]; p += 3;
          switch (op) {
            case '=': case '==': return dbl ? globToRe(r).test(l) : l === r;
            case '!=': return dbl ? !globToRe(r).test(l) : l !== r;
            case '<': return l < r; case '>': return l > r;
            case '=~': return new RegExp(r).test(l);
            case '-eq': return num(l) === num(r); case '-ne': return num(l) !== num(r);
            case '-lt': return num(l) < num(r); case '-le': return num(l) <= num(r);
            case '-gt': return num(l) > num(r); case '-ge': return num(l) >= num(r);
          }
        }
        if (/^-[a-z]$/.test(t) && p + 1 < a.length) {
          const f = a[p + 1];
          if (t === '-z') { p += 2; return f === ''; }
          if (t === '-n') { p += 2; return f !== ''; }
          const r = fileTest(t, f);
          if (r !== null) { p += 2; return r; }
        }
        p++;
        return t !== undefined && t !== '';
      }
      function isBinary(op) { return ['=', '==', '!=', '<', '>', '=~', '-eq', '-ne', '-lt', '-le', '-gt', '-ge'].includes(op); }
      function and() { let v = primary(); while (a[p] === '-a' || a[p] === '&&') { p++; const r = primary(); v = v && r; } return v; }
      function or() { let v = and(); while (a[p] === '-o' || a[p] === '||') { p++; const r = and(); v = v || r; } return v; }
      if (!a.length) return false;
      const v = or();
      if (p < a.length) throw new ShellError('too many arguments', 2);
      return v;
    }
    function dblTest(rawWords) {
      // expand without splitting/globbing; keep the right side of == as a pattern
      const words = [];
      for (let i = 0; i < rawWords.length; i++) {
        const w = rawWords[i];
        if (['&&', '||', '!', '(', ')'].includes(w)) { words.push(w); continue; }
        const prev = rawWords[i - 1];
        if (prev === '==' || prev === '=' || prev === '!=') {
          words.push(expandSegments(w, false).map(s => (s.q ? s.s.replace(/[*?[\]\\]/g, '\\$&') : s.s)).join(''));
        } else words.push(expandStr(tilde(w)));
      }
      try { return testEval(words, true) ? 0 : 1; }
      catch (e) { if (e instanceof ShellError) { err0('[[: ' + e.message + '\n'); return 2; } throw e; }
    }

    /* ---- helpers for builtins ---- */
    function parseOpts(args, spec) {
      // spec: string of flag letters; letters followed by ':' take a value
      const flags = {}; const rest = [];
      let i = 0;
      for (; i < args.length; i++) {
        const a = args[i];
        if (a === '--') { i++; break; }
        if (a.length > 1 && a[0] === '-' && !/^-\d/.test(a)) {
          let ok = true;
          for (let k = 1; k < a.length; k++) {
            const ch = a[k]; const idx = spec.indexOf(ch);
            if (idx < 0) { ok = false; break; }
            if (spec[idx + 1] === ':') { flags[ch] = a.slice(k + 1) || args[++i]; break; }
            flags[ch] = true;
          }
          if (ok) continue;
        }
        rest.push(a);
      }
      for (; i < args.length; i++) rest.push(args[i]);
      return { flags, rest };
    }
    function readInputs(files, ctx) {
      if (!files.length || (files.length === 1 && files[0] === '-')) return [{ name: '-', text: ctx.stdin.readAll() }];
      return files.map(f => ({ name: f, text: f === '-' ? ctx.stdin.readAll() : fs.read(fs.norm(f, sh.cwd)) }));
    }
    const linesOf = t => { if (!t) return []; const l = t.split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };
    function escapes(s) {
      return s.replace(/\\(0[0-7]{0,3}|x[0-9a-fA-F]{1,2}|.)/g, (m, e) => {
        switch (e[0]) {
          case 'n': return '\n'; case 't': return '\t'; case 'r': return '\r'; case '\\': return '\\';
          case 'a': return '\x07'; case 'b': return '\b'; case 'e': return '\x1b'; case 'v': return '\v'; case 'f': return '\f';
          case '0': return String.fromCharCode(parseInt(e.slice(1) || '0', 8));
          case 'x': return String.fromCharCode(parseInt(e.slice(1), 16));
          case 'c': return '\u0000STOP';
        }
        return m;
      });
    }
    function printfFormat(fmt, args) {
      let out = ''; let ai = 0; let guard = 0;
      do {
        let used = false;
        out += escapes(fmt).replace(/%([-+ 0#]*)(\d+|\*)?(?:\.(\d+|\*))?([sdiufFeEgGxXocb%])/g, (m, fl, w, pr, conv) => {
          if (conv === '%') return '%';
          used = true;
          if (w === '*') w = args[ai++] || '0';
          if (pr === '*') pr = args[ai++] || '0';
          let a = args[ai++]; if (a === undefined) a = '';
          let s;
          const numArg = () => { if (a === '') return 0; if (/^['"]./.test(a)) return a.charCodeAt(1); const x = Number(a); if (isNaN(x)) { err0('printf: ' + a + ': invalid number\n'); return 0; } return x; };
          switch (conv) {
            case 's': s = pr != null ? String(a).slice(0, +pr) : String(a); break;
            case 'b': s = escapes(String(a)); break;
            case 'c': s = String(a).charAt(0); break;
            case 'd': case 'i': case 'u': { const x = Math.trunc(numArg()); s = String(Math.abs(x)); if (pr != null) s = s.padStart(+pr, '0'); s = (x < 0 ? '-' : fl.includes('+') ? '+' : fl.includes(' ') ? ' ' : '') + s; break; }
            case 'x': case 'X': case 'o': { const x = Math.trunc(numArg()) >>> 0; s = x.toString(conv === 'o' ? 8 : 16); if (conv === 'X') s = s.toUpperCase(); if (fl.includes('#') && x) s = (conv === 'o' ? '0' : conv === 'x' ? '0x' : '0X') + s; break; }
            case 'f': case 'F': { const x = numArg(); s = x.toFixed(pr != null ? +pr : 6); if (x >= 0 && fl.includes('+')) s = '+' + s; break; }
            case 'e': case 'E': { const x = numArg(); s = x.toExponential(pr != null ? +pr : 6).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') s = s.toUpperCase(); break; }
            case 'g': case 'G': { const x = numArg(); s = String(Number(x.toPrecision(pr != null ? Math.max(1, +pr) : 6))); break; }
          }
          if (w != null && s.length < +w) {
            if (fl.includes('-')) s = s.padEnd(+w);
            else if (fl.includes('0') && /[dioxXufFeEgG]/.test(conv)) { const sign = /^[-+ ]/.test(s) ? s[0] : ''; s = sign + s.slice(sign.length).padStart(+w - sign.length, '0'); }
            else s = s.padStart(+w);
          }
          return s;
        });
        if (!used || ai >= args.length) break;
      } while (++guard < 10000);
      const stop = out.indexOf('\u0000STOP');
      return stop >= 0 ? out.slice(0, stop) : out;
    }
    function trSet(s) {
      s = escapes(s)
        .replace(/\[:upper:\]/g, 'A-Z').replace(/\[:lower:\]/g, 'a-z').replace(/\[:digit:\]/g, '0-9')
        .replace(/\[:alpha:\]/g, 'a-zA-Z').replace(/\[:alnum:\]/g, 'a-zA-Z0-9').replace(/\[:space:\]/g, ' \t\n\r\v\f')
        .replace(/\[:punct:\]/g, '!-/:-@[-`{-~');
      let out = '';
      for (let i = 0; i < s.length; i++) {
        if (s[i + 1] === '-' && i + 2 < s.length) { const a = s.charCodeAt(i), b = s.charCodeAt(i + 2); for (let c = a; c <= b; c++) out += String.fromCharCode(c); i += 2; }
        else out += s[i];
      }
      return out;
    }
    function bre(pat, ext, icase) {
      // translate POSIX BRE/ERE to a JS RegExp
      let src = pat;
      if (!ext) src = pat.replace(/\\([(){}|+?])|([(){}|+?])/g, (m, esc, raw) => (esc ? esc : '\\' + raw));
      src = src.replace(/\[\[:(\w+):\]\]/g, (m, c) => ({ upper: '[A-Z]', lower: '[a-z]', digit: '[0-9]', alpha: '[A-Za-z]', alnum: '[A-Za-z0-9]', space: '\\s', punct: '[!-/:-@[-`{-~]' }[c] || m));
      src = src.replace(/\[:(\w+):\]/g, (m, c) => ({ upper: 'A-Z', lower: 'a-z', digit: '0-9', alpha: 'A-Za-z', alnum: 'A-Za-z0-9', space: '\\s' }[c] || m));
      try { return new RegExp(src, icase ? 'i' : ''); } catch (e) { throw new ShellError('invalid regular expression: ' + pat, 2); }
    }
    function fmtDate(d, fmt) {
      const pad = (n, w) => String(n).padStart(w || 2, '0');
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      if (!fmt) return days[d.getDay()].slice(0, 3) + ' ' + months[d.getMonth()].slice(0, 3) + ' ' + String(d.getDate()).padStart(2) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + ' ' + d.getFullYear();
      return fmt.replace(/%([a-zA-Z%])/g, (m, c) => {
        switch (c) {
          case 'Y': return d.getFullYear(); case 'y': return pad(d.getFullYear() % 100); case 'm': return pad(d.getMonth() + 1);
          case 'd': return pad(d.getDate()); case 'e': return String(d.getDate()).padStart(2); case 'H': return pad(d.getHours()); case 'M': return pad(d.getMinutes());
          case 'S': return pad(d.getSeconds()); case 'N': return pad(d.getMilliseconds() * 1e6, 9); case 's': return Math.floor(d.getTime() / 1000);
          case 'A': return days[d.getDay()]; case 'a': return days[d.getDay()].slice(0, 3); case 'B': return months[d.getMonth()]; case 'b': case 'h': return months[d.getMonth()].slice(0, 3);
          case 'j': return pad(Math.floor((d - new Date(d.getFullYear(), 0, 1)) / 864e5) + 1, 3); case 'u': return d.getDay() || 7; case 'w': return d.getDay();
          case 'p': return d.getHours() < 12 ? 'AM' : 'PM'; case 'I': return pad(d.getHours() % 12 || 12);
          case 'F': return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); case 'T': return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
          case 'D': return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + '/' + pad(d.getFullYear() % 100);
          case 'n': return '\n'; case 't': return '\t'; case '%': return '%'; case 'Z': return 'UTC';
        }
        return m;
      });
    }
    function sleepMs(ms) {
      if (ms <= 0) return;
      try { if (typeof SharedArrayBuffer !== 'undefined' && typeof Atomics !== 'undefined') { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(ms, 60000)); return; } } catch (e) { /* main thread: fall through */ }
      const end = Date.now() + Math.min(ms, 5000); while (Date.now() < end) { /* busy wait */ }
    }

    /* ---- awk (subset) ---- */
    function awk(prog, files, ctx, fsep, assigns) {
      // supports: BEGIN{} END{} /re/{} cond{} {print ...} printf, variables, NR NF FS OFS, $N, + - * / %, comparisons, ~, length(), substr(), toupper/tolower, if/else, for, while, +=, ++, arrays
      const env = { NR: 0, NF: 0, FS: fsep || ' ', OFS: ' ', ORS: '\n', FILENAME: '' };
      for (const a of assigns) { const k = a.indexOf('='); env[a.slice(0, k)] = a.slice(k + 1); }
      let fields = [];
      const toks = [];
      const re = /\s*(?:(#[^\n]*)|("(?:[^"\\]|\\.)*")|(\/(?:[^/\\\n]|\\.)+\/)|(\d+\.?\d*(?:e[+-]?\d+)?)|([A-Za-z_]\w*)|(\+\+|--|\+=|-=|\*=|\/=|%=|\^=|==|!=|<=|>=|&&|\|\||!~|>>|[{}()[\];,<>+\-*\/%^!~?:=$\n]))/y;
      let i = 0;
      while (i < prog.length) {
        re.lastIndex = i; const m = re.exec(prog);
        if (!m) { if (/^\s*$/.test(prog.slice(i))) break; throw new ShellError('awk: syntax error near "' + prog.slice(i, i + 12) + '"', 2); }
        i = re.lastIndex;
        if (m[1]) continue;
        if (m[2]) toks.push({ t: 'str', v: escapes(m[2].slice(1, -1)) });
        else if (m[3]) {
          const prev = toks[toks.length - 1];
          if (prev && (prev.t === 'num' || prev.t === 'name' || prev.t === 'str' || (prev.t === 'op' && (prev.v === ')' || prev.v === ']')))) {
            // division, not regex
            i = re.lastIndex - m[3].length + 1; toks.push({ t: 'op', v: '/' }); continue;
          }
          toks.push({ t: 're', v: m[3].slice(1, -1) });
        }
        else if (m[4]) toks.push({ t: 'num', v: parseFloat(m[4]) });
        else if (m[5]) toks.push({ t: 'name', v: m[5] });
        else toks.push({ t: 'op', v: m[6] });
      }
      toks.push({ t: 'eof' });
      let p = 0;
      const pk = () => toks[p];
      const isO = v => toks[p].t === 'op' && toks[p].v === v;
      const eat = v => { if (!isO(v)) throw new ShellError('awk: expected "' + v + '"', 2); p++; };
      const skipT = () => { while (isO('\n') || isO(';')) p++; };
      // parse into closures
      const rules = [];
      function block() {
        eat('{'); const st = [];
        skipT();
        while (!isO('}')) { st.push(stmt()); skipT(); }
        eat('}');
        return () => { for (const s of st) s(); };
      }
      function simpleOrBlock() { skipNlOnly(); if (isO('{')) return block(); const s = stmt(); return s; }
      function skipNlOnly() { while (isO('\n')) p++; }
      const NEXT = { next: true };
      function stmt() {
        const t = pk();
        if (t.t === 'name') {
          if (t.v === 'print' || t.v === 'printf') {
            p++;
            const args = [];
            const paren = isO('(') && t.v === 'printf';
            if (paren) p++;
            if (!isO(';') && !isO('}') && !isO('\n') && !isO('>') && !isO(')')) { args.push(expr(true)); while (isO(',')) { p++; args.push(expr(true)); } }
            if (paren) eat(')');
            let redir = null;
            if (isO('>') || isO('>>')) { const app = toks[p].v === '>>'; p++; const target = primary(); redir = { target, app }; }
            const isPrintf = t.v === 'printf';
            const opened = {};
            return () => {
              let s;
              if (isPrintf) s = printfFormat(String(args[0]()), args.slice(1).map(a => String(a())));
              else s = (args.length ? args.map(a => fmtNum(a())).join(env.OFS) : fields[0]) + env.ORS;
              if (redir) {
                const path = fs.norm(String(redir.target()), sh.cwd);
                if (!redir.app && !opened[path]) { fs.write(path, ''); opened[path] = true; }
                fs.write(path, s, true);
              } else ctx.out(s);
            };
          }
          if (t.v === 'if') {
            p++; eat('('); const c = expr(); eat(')'); const a = simpleOrBlock(); skipT();
            let b = null; if (pk().t === 'name' && pk().v === 'else') { p++; b = simpleOrBlock(); }
            return () => { if (truthy(c())) a(); else if (b) b(); };
          }
          if (t.v === 'while') { p++; eat('('); const c = expr(); eat(')'); const a = simpleOrBlock(); return () => { let g = 0; while (truthy(c())) { a(); if (++g > 1e7) throw new ShellError('awk: loop limit'); } }; }
          if (t.v === 'for') {
            p++; eat('(');
            if (pk().t === 'name' && toks[p + 1].t === 'name' && toks[p + 1].v === 'in') {
              const v = pk().v; p += 2; const arr = pk().v; p++; eat(')'); const a = simpleOrBlock();
              return () => { const o = env[arr] || {}; for (const k of Object.keys(o)) { env[v] = k; a(); } };
            }
            const init = isO(';') ? () => 0 : expr(); eat(';'); const c = isO(';') ? () => 1 : expr(); eat(';'); const step = isO(')') ? () => 0 : expr(); eat(')');
            const a = simpleOrBlock();
            return () => { let g = 0; for (init(); truthy(c()); step()) { a(); if (++g > 1e7) throw new ShellError('awk: loop limit'); } };
          }
          if (t.v === 'next') { p++; return () => { throw NEXT; }; }
          if (t.v === 'exit') { p++; return () => { throw new ExitSignal(0); }; }
          if (t.v === 'delete') { p++; const name = pk().v; p++; if (isO('[')) { p++; const k = expr(); eat(']'); return () => { if (env[name]) delete env[name][key(k())]; }; } return () => { env[name] = {}; }; }
        }
        if (isO('{')) return block();
        const e = expr();
        return () => { e(); };
      }
      const truthy = v => (typeof v === 'number' ? v !== 0 : v !== '' && v !== undefined);
      const num = v => { if (typeof v === 'number') return v; const m = /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(v || ''); return m ? parseFloat(m[0]) : 0; };
      const fmtNum = v => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(6)))) : v === undefined ? '' : v);
      const key = v => fmtNum(v);
      const looksNum = v => typeof v === 'number' || /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(v);
      function lvalue(name, idx) {
        if (name === '$') return { get: () => fieldGet(idx()), set: v => fieldSet(idx(), v) };
        if (idx) return { get: () => { const o = env[name] || (env[name] = {}); const k = key(idx()); return o[k] === undefined ? '' : o[k]; }, set: v => { const o = env[name] || (env[name] = {}); o[key(idx())] = v; } };
        return { get: () => (env[name] === undefined ? '' : env[name]), set: v => { env[name] = v; } };
      }
      function fieldGet(n) { n = num(n); if (n === 0) return fields[0]; const v = fields[n]; return v === undefined ? '' : v; }
      function fieldSet(n, v) { n = num(n); fields[n] = fmtNum(v); if (n > 0) { for (let k = 1; k < n; k++) if (fields[k] === undefined) fields[k] = ''; env.NF = Math.max(env.NF, n); fields[0] = fields.slice(1, env.NF + 1).join(env.OFS); } else splitRec(fields[0]); }
      function expr(noGt) { return ternaryE(noGt); }
      function ternaryE(noGt) { const c = assignE(noGt); if (isO('?')) { p++; const a = ternaryE(noGt); eat(':'); const b = ternaryE(noGt); return () => (truthy(c()) ? a() : b()); } return c; }
      function assignE(noGt) {
        const save = p;
        let lv = null;
        if (pk().t === 'name' && !FUNCS[pk().v]) { const name = pk().v; p++; let idx = null; if (isO('[')) { p++; idx = expr(); eat(']'); } lv = lvalue(name, idx); }
        else if (isO('$')) { p++; const idx = primary(); lv = lvalue('$', idx); }
        if (lv && ['=', '+=', '-=', '*=', '/=', '%=', '^='].includes(pk().v) && pk().t === 'op') {
          const op = pk().v; p++; const r = assignE(noGt);
          return () => { const v = r(); if (op === '=') { lv.set(v); return v; } const cur = num(lv.get()), rv = num(v); const nv = op === '+=' ? cur + rv : op === '-=' ? cur - rv : op === '*=' ? cur * rv : op === '/=' ? cur / rv : op === '%=' ? cur % rv : Math.pow(cur, rv); lv.set(nv); return nv; };
        }
        p = save;
        return orE(noGt);
      }
      function orE(noGt) { let l = andE(noGt); while (isO('||')) { p++; const a = l, b = andE(noGt); l = () => (truthy(a()) || truthy(b()) ? 1 : 0); } return l; }
      function andE(noGt) { let l = inE(noGt); while (isO('&&')) { p++; const a = l, b = inE(noGt); l = () => (truthy(a()) && truthy(b()) ? 1 : 0); } return l; }
      function inE(noGt) {
        let l = matchE(noGt);
        while (pk().t === 'name' && pk().v === 'in') { p++; const arr = pk().v; p++; const k = l; l = () => (env[arr] && key(k()) in env[arr] ? 1 : 0); }
        return l;
      }
      function matchE(noGt) {
        let l = cmpE(noGt);
        while (isO('~') || isO('!~')) { const neg = toks[p].v === '!~'; p++; let r; if (pk().t === 're') { const rx = bre(pk().v, true); p++; r = () => rx; } else { const e = cmpE(noGt); r = () => bre(String(e()), true); } const a = l; l = () => (r().test(String(a())) !== neg ? 1 : 0); }
        return l;
      }
      function cmpE(noGt) {
        let l = concatE();
        for (;;) {
          const t = pk();
          if (t.t !== 'op' || !['<', '<=', '>', '>=', '==', '!='].includes(t.v) || (noGt && t.v === '>')) break;
          p++; const a = l, b = concatE(); const op = t.v;
          l = () => { let x = a(), y = b(); let c; if (looksNum(x) && looksNum(y)) { x = num(x); y = num(y); } else { x = String(fmtNum(x)); y = String(fmtNum(y)); } c = x < y ? -1 : x > y ? 1 : 0; return +(op === '<' ? c < 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : op === '>=' ? c >= 0 : op === '==' ? c === 0 : c !== 0); };
        }
        return l;
      }
      function concatE() {
        let l = addE();
        for (;;) {
          const t = pk();
          if (t.t === 'str' || t.t === 'num' || (t.t === 'name' && t.v !== 'in') || (t.t === 'op' && (t.v === '$' || t.v === '(' || t.v === '!' || t.v === '++' || t.v === '--'))) {
            if (t.t === 'op' && t.v === '-') break;
            const a = l, b = addE(); l = () => String(fmtNum(a())) + String(fmtNum(b()));
          } else break;
        }
        return l;
      }
      function addE() { let l = mulE(); while ((isO('+') || isO('-'))) { const op = toks[p].v; p++; const a = l, b = mulE(); l = op === '+' ? () => num(a()) + num(b()) : () => num(a()) - num(b()); } return l; }
      function mulE() { let l = unaryE(); while (isO('*') || isO('/') || isO('%')) { const op = toks[p].v; p++; const a = l, b = unaryE(); l = op === '*' ? () => num(a()) * num(b()) : op === '/' ? () => { const d = num(b()); if (d === 0) throw new ShellError('awk: division by zero'); return num(a()) / d; } : () => num(a()) % num(b()); } return l; }
      function unaryE() {
        if (isO('!')) { p++; const a = unaryE(); return () => (truthy(a()) ? 0 : 1); }
        if (isO('-')) { p++; const a = unaryE(); return () => -num(a()); }
        if (isO('+')) { p++; const a = unaryE(); return () => num(a()); }
        return powE();
      }
      function powE() { const b = postE(); if (isO('^')) { p++; const e = unaryE(); return () => Math.pow(num(b()), num(e())); } return b; }
      function postE() {
        if (isO('++') || isO('--')) {
          const d = toks[p].v === '++' ? 1 : -1; p++;
          const lv = lvFromPrimary();
          return () => { const v = num(lv.get()) + d; lv.set(v); return v; };
        }
        const save = p;
        if (pk().t === 'name' && !FUNCS[pk().v] || isO('$')) {
          const lv = lvFromPrimary();
          if (isO('++') || isO('--')) { const d = toks[p].v === '++' ? 1 : -1; p++; return () => { const v = num(lv.get()); lv.set(v + d); return v; }; }
          p = save;
        }
        return primary();
      }
      function lvFromPrimary() {
        if (isO('$')) { p++; const idx = primary(); return lvalue('$', idx); }
        const name = pk().v; p++; let idx = null; if (isO('[')) { p++; idx = expr(); eat(']'); }
        return lvalue(name, idx);
      }
      const FUNCS = {
        length: a => (a.length ? String(fmtNum(a[0])).length : fields[0].length),
        substr: a => { const s = String(fmtNum(a[0])); const st = Math.max(1, Math.round(num(a[1]))); return a.length > 2 ? s.substr(st - 1, Math.max(0, Math.round(num(a[2])) - (st - Math.round(num(a[1]))))) : s.slice(st - 1); },
        index: a => String(a[0]).indexOf(String(a[1])) + 1,
        toupper: a => String(fmtNum(a[0])).toUpperCase(), tolower: a => String(fmtNum(a[0])).toLowerCase(),
        int: a => Math.trunc(num(a[0])), sqrt: a => Math.sqrt(num(a[0])), sin: a => Math.sin(num(a[0])), cos: a => Math.cos(num(a[0])),
        exp: a => Math.exp(num(a[0])), log: a => Math.log(num(a[0])), rand: () => Math.random(), srand: () => 0,
        sprintf: a => printfFormat(String(a[0]), a.slice(1).map(x => String(fmtNum(x)))),
      };
      function primary() {
        const t = pk();
        if (t.t === 'num') { p++; return () => t.v; }
        if (t.t === 'str') { p++; return () => t.v; }
        if (t.t === 're') { p++; const rx = bre(t.v, true); return () => (rx.test(fields[0]) ? 1 : 0); }
        if (isO('(')) { p++; const e = expr(); eat(')'); return e; }
        if (isO('$')) { p++; const idx = primary(); return () => fieldGet(idx()); }
        if (t.t === 'name') {
          p++;
          if (t.v === 'split' && isO('(')) {
            p++; const s = expr(); eat(','); const arr = pk().v; p++; let sep = null; if (isO(',')) { p++; if (pk().t === 're') { const rx = new RegExp(pk().v); p++; sep = () => rx; } else { const e = expr(); sep = () => String(e()); } } eat(')');
            return () => { const str = String(fmtNum(s())); const sp = sep ? sep() : env.FS; const parts = str === '' ? [] : sp === ' ' ? str.trim().split(/\s+/) : str.split(sp); env[arr] = {}; parts.forEach((x, k) => { env[arr][k + 1] = x; }); return parts.length; };
          }
          if ((t.v === 'sub' || t.v === 'gsub') && isO('(')) {
            p++; let rx; if (pk().t === 're') { const r0 = pk().v; p++; rx = () => r0; } else { const e = expr(); rx = () => String(e()); }
            eat(','); const rep = expr(); let target = null; if (isO(',')) { p++; target = lvFromPrimary(); } eat(')');
            const g = t.v === 'gsub';
            return () => { const lv = target || lvalue('$', () => 0); const r = bre(rx(), true); const flags = g ? 'g' : ''; let count = 0; const repl = String(rep()); const nv = String(lv.get()).replace(new RegExp(r.source, flags), (m) => { count++; return repl.replace(/\\&/g, '\u0001').replace(/&/g, m).replace(/\u0001/g, '&'); }); lv.set(nv); return count; };
          }
          if (FUNCS[t.v]) {
            const args = [];
            if (isO('(')) { p++; if (!isO(')')) { args.push(expr()); while (isO(',')) { p++; args.push(expr()); } } eat(')'); }
            const f = FUNCS[t.v];
            return () => f(args.map(a => a()));
          }
          if (isO('[')) { p++; const k = expr(); eat(']'); const name = t.v; return () => { const o = env[name] || (env[name] = {}); const v = o[key(k())]; return v === undefined ? '' : v; }; }
          const name = t.v;
          return () => (name === 'NF' ? env.NF : env[name] === undefined ? '' : env[name]);
        }
        throw new ShellError('awk: syntax error near "' + (t.v || t.t) + '"', 2);
      }
      skipT();
      while (pk().t !== 'eof') {
        let kind = 'main', pat = null, pat2 = null;
        if (pk().t === 'name' && pk().v === 'BEGIN') { p++; kind = 'begin'; }
        else if (pk().t === 'name' && pk().v === 'END') { p++; kind = 'end'; }
        else if (!isO('{')) { pat = expr(); if (isO(',')) { p++; pat2 = expr(); } }
        skipNlOnly();
        const act = isO('{') ? block() : null;
        rules.push({ kind, pat, pat2, act, inRange: false });
        skipT();
      }
      function splitRec(line) {
        fields = [line];
        const fsv = env.FS;
        let parts;
        if (fsv === ' ') parts = line.trim() === '' ? [] : line.trim().split(/[ \t]+/);
        else if (fsv.length === 1 && fsv !== '\\') parts = line.split(fsv);
        else parts = line.split(new RegExp(fsv));
        for (const x of parts) fields.push(x);
        env.NF = parts.length;
      }
      const defPrint = () => ctx.out(fields[0] + env.ORS);
      try {
        for (const r of rules) if (r.kind === 'begin') r.act && r.act();
        const hasMain = rules.some(r => r.kind === 'main'); const hasEnd = rules.some(r => r.kind === 'end');
        if (hasMain || hasEnd) {
          for (const inp of readInputs(files, ctx)) {
            env.FILENAME = inp.name;
            for (const line of linesOf(inp.text)) {
              env.NR++; splitRec(line);
              try {
                for (const r of rules) {
                  if (r.kind !== 'main') continue;
                  let ok;
                  if (r.pat2) { if (!r.inRange && truthy(r.pat())) r.inRange = true; ok = r.inRange; if (r.inRange && truthy(r.pat2())) r.inRange = false; }
                  else ok = !r.pat || truthy(r.pat());
                  if (ok) (r.act || defPrint)();
                }
              } catch (e) { if (e !== NEXT) throw e; }
            }
          }
        }
      } catch (e) { if (!(e instanceof ExitSignal)) throw e; }
      for (const r of rules) if (r.kind === 'end') r.act && r.act();
      return 0;
    }

    /* ---- sed (subset) ---- */
    function sed(script, files, ctx, quiet, inplace, ext) {
      const cmds = [];
      const parts = [];
      // split on ; or newline outside s///
      let cur = '', i = 0;
      while (i < script.length) {
        const c = script[i];
        if (c === 's' && /[^\w\s]/.test(script[i + 1] || '') && cur.trim() === '' || (c === 's' && /^\s*(\d+|\$|\/[^/]*\/)?,?(\d+|\$|\/[^/]*\/)?$/.test(cur) && /[^\w\s]/.test(script[i + 1] || ''))) {
          const d = script[i + 1]; let k = i + 2, seen = 0;
          cur += 's' + d;
          while (k < script.length && seen < 2) { if (script[k] === '\\') { cur += script[k] + script[k + 1]; k += 2; continue; } if (script[k] === d) seen++; cur += script[k]; k++; }
          while (k < script.length && /[gip0-9]/.test(script[k])) cur += script[k++];
          i = k; continue;
        }
        if (c === ';' || c === '\n') { if (cur.trim()) parts.push(cur.trim()); cur = ''; i++; continue; }
        cur += c; i++;
      }
      if (cur.trim()) parts.push(cur.trim());
      for (const part of parts) {
        let m = /^(\d+|\$|\/(?:[^/\\]|\\.)*\/)?(?:,(\d+|\$|\/(?:[^/\\]|\\.)*\/))?\s*(!?)\s*([\s\S]*)$/.exec(part);
        const addr = a => (a == null ? null : a === '$' ? { last: true } : /^\d+$/.test(a) ? { line: +a } : { re: bre(a.slice(1, -1), ext) });
        const cmd = { a1: addr(m[1]), a2: addr(m[2]), neg: !!m[3], inRange: false };
        const body = m[4];
        if (body[0] === 's') {
          const d = body[1]; const segs = []; let k = 2, buf = '';
          while (k < body.length && segs.length < 2) { if (body[k] === '\\' && body[k + 1] === d) { buf += d; k += 2; continue; } if (body[k] === '\\') { buf += body[k] + body[k + 1]; k += 2; continue; } if (body[k] === d) { segs.push(buf); buf = ''; k++; continue; } buf += body[k++]; }
          const flags = body.slice(k);
          const rx = bre(segs[0], ext, flags.includes('i'));
          cmd.op = 's'; cmd.re = new RegExp(rx.source, rx.flags + (flags.includes('g') ? 'g' : ''));
          cmd.rep = segs[1].replace(/\\n/g, '\n').replace(/\\t/g, '\t'); cmd.print = flags.includes('p');
        } else if (/^[dpqP=]$/.test(body)) cmd.op = body;
        else if (/^[aic]\\?\s*/.test(body)) { cmd.op = body[0]; cmd.text = body.replace(/^[aic]\\?\s*/, ''); }
        else if (/^y/.test(body)) { const d = body[1]; const [, a, b] = body.split(d); cmd.op = 'y'; cmd.from = a; cmd.to = b; }
        else throw new ShellError('sed: unknown command: "' + body + '"', 1);
        cmds.push(cmd);
      }
      const run = (text, sink) => {
        const lines = linesOf(text);
        let quit = false;
        for (let ln = 0; ln < lines.length && !quit; ln++) {
          let line = lines[ln]; let del = false; const after = []; let before = '';
          const isLast = ln === lines.length - 1;
          const match = a => (a.last ? isLast : a.line != null ? a.line === ln + 1 : a.re.test(line));
          for (const c of cmds) {
            let sel;
            if (!c.a1) sel = true;
            else if (!c.a2) sel = match(c.a1);
            else { if (!c.inRange && match(c.a1)) { c.inRange = true; sel = true; if (c.a2.line != null && c.a2.line <= ln + 1) c.inRange = false; } else if (c.inRange) { sel = true; if (match(c.a2)) c.inRange = false; } else sel = false; }
            if (c.neg) sel = !sel;
            if (!sel) continue;
            if (c.op === 's') {
              let did = false;
              line = line.replace(c.re, (...g) => { did = true; const groups = g.slice(0, -2); return c.rep.replace(/\\(\d)|&|\\&/g, (mm, d) => (mm === '\\&' ? '&' : mm === '&' ? groups[0] : groups[+d] || '')); });
              if (did && c.print) sink(line + '\n');
            } else if (c.op === 'd') { del = true; break; }
            else if (c.op === 'p') sink(line + '\n');
            else if (c.op === '=') sink((ln + 1) + '\n');
            else if (c.op === 'q') { quit = true; break; }
            else if (c.op === 'a') after.push(c.text);
            else if (c.op === 'i') before += c.text + '\n';
            else if (c.op === 'c') { line = c.text; }
            else if (c.op === 'y') { let o = ''; for (const ch of line) { const k = c.from.indexOf(ch); o += k >= 0 ? c.to[k] : ch; } line = o; }
          }
          if (before) sink(before);
          if (!del && !quiet) sink(line + '\n');
          for (const a of after) sink(a + '\n');
        }
      };
      if (inplace) {
        for (const f of files) { const path = fs.norm(f, sh.cwd); let o = ''; run(fs.read(path), s => { o += s; }); fs.write(path, o); }
        return 0;
      }
      for (const inp of readInputs(files, ctx)) run(inp.text, ctx.out);
      return 0;
    }

    /* ---- builtins ---- */
    const BUILTINS = {
      ':': () => 0,
      true: () => 0,
      false: () => 1,
      echo(args, ctx) {
        let nl = true, esc = false, i = 0;
        for (; i < args.length; i++) { if (/^-[neE]+$/.test(args[i])) { if (args[i].includes('n')) nl = false; if (args[i].includes('e')) esc = true; if (args[i].includes('E')) esc = false; } else break; }
        let s = args.slice(i).join(' ');
        if (esc) { s = escapes(s); const k = s.indexOf('\u0000STOP'); if (k >= 0) { ctx.out(s.slice(0, k)); return 0; } }
        ctx.out(s + (nl ? '\n' : ''));
      },
      printf(args, ctx) {
        if (!args.length) throw new ShellError('usage: printf format [arguments]', 2);
        let fmt = args[0], rest = args.slice(1), varName = null;
        if (fmt === '-v') { varName = args[1]; fmt = args[2]; rest = args.slice(3); }
        const s = printfFormat(fmt, rest);
        if (varName) sh.setVar(varName, s); else ctx.out(s);
      },
      pwd(args, ctx) { ctx.out(sh.cwd + '\n'); },
      cd(args) {
        let t = args[0] || home;
        if (t === '-') t = sh.getVar('OLDPWD') || sh.cwd;
        const p = fs.norm(t, sh.cwd);
        if (!fs.isDir(p)) throw new ShellError(t + ': No such file or directory');
        sh.vars.set('OLDPWD', sh.cwd); sh.cwd = p; sh.vars.set('PWD', p);
      },
      ls(args, ctx) {
        const { flags, rest } = parseOpts(args, 'la1ARrtSdhF');
        const targets = rest.length ? rest : ['.'];
        const showAll = flags.a || flags.A;
        const fmtEntry = (path, name) => {
          const dir = fs.isDir(path);
          const nm = name + (flags.F && dir ? '/' : '');
          if (!flags.l) return nm;
          const size = dir ? 4096 : fs.read(path).length;
          return (dir ? 'drwxr-xr-x 2' : '-rw-r--r-- 1') + ' user user ' + String(flags.h ? human(size) : size).padStart(6) + ' ' + fmtDate(new Date(), '%b %e %H:%M') + ' ' + nm;
        };
        const human = n => (n < 1024 ? String(n) : n < 1048576 ? (n / 1024).toFixed(1) + 'K' : (n / 1048576).toFixed(1) + 'M');
        const listDir = (p, label) => {
          let names = fs.list(p);
          if (!showAll) names = names.filter(n => n[0] !== '.');
          if (flags.S) names.sort((a, b) => sizeOf(p + '/' + b) - sizeOf(p + '/' + a));
          if (flags.r) names.reverse();
          if (label) ctx.out(label + ':\n');
          if (flags.l) ctx.out('total ' + names.length + '\n');
          const entries = (flags.a ? ['.', '..'] : []).concat(names).map(n => fmtEntry(n === '.' || n === '..' ? p : (p === '/' ? '' : p) + '/' + n, n));
          if (flags.l || flags['1'] || entries.length === 0) { for (const e of entries) ctx.out(e + '\n'); }
          else ctx.out(entries.join('  ') + '\n');
          if (flags.R) for (const n of names) { const c = (p === '/' ? '' : p) + '/' + n; if (fs.isDir(c)) { ctx.out('\n'); listDir(c, c.replace(sh.cwd + '/', './')); } }
        };
        const sizeOf = p => (fs.isFile(p) ? fs.read(p).length : 0);
        let st = 0;
        const files = [], dirs = [];
        for (const t of targets) {
          const p = fs.norm(t, sh.cwd);
          if (!fs.exists(p)) { ctx.err("ls: cannot access '" + t + "': No such file or directory\n"); st = 2; continue; }
          if (fs.isDir(p) && !flags.d) dirs.push([p, t]); else files.push([p, t]);
        }
        for (const [p, t] of files) ctx.out(fmtEntry(p, t) + '\n');
        dirs.forEach(([p, t], k) => { if (k || files.length) ctx.out('\n'); listDir(p, targets.length > 1 || flags.R ? t : null); });
        return st;
      },
      mkdir(args) { const { flags, rest } = parseOpts(args, 'pv'); if (!rest.length) throw new ShellError('missing operand'); for (const d of rest) fs.mkdir(fs.norm(d, sh.cwd), !!flags.p); },
      rmdir(args) { for (const d of args) { const p = fs.norm(d, sh.cwd); if (!fs.isDir(p)) throw new ShellError("failed to remove '" + d + "': Not a directory"); if (fs.list(p).length) throw new ShellError("failed to remove '" + d + "': Directory not empty"); fs.remove(p); } },
      touch(args) { if (!args.length) throw new ShellError('missing file operand'); for (const f of args) { const p = fs.norm(f, sh.cwd); if (!fs.exists(p)) fs.write(p, ''); } },
      cat(args, ctx) {
        const { flags, rest } = parseOpts(args, 'nbsAE');
        let st = 0; let n = 0;
        const files = rest.length ? rest : ['-'];
        for (const f of files) {
          let text;
          try { text = f === '-' ? ctx.stdin.readAll() : fs.read(fs.norm(f, sh.cwd)); }
          catch (e) { if (e instanceof ShellError) { ctx.err('cat: ' + f + ': No such file or directory\n'); st = 1; continue; } throw e; }
          if (flags.n || flags.b || flags.E) {
            const lines = linesOf(text);
            for (const l of lines) ctx.out(((flags.n || (flags.b && l)) ? String(++n).padStart(6) + '\t' : '') + l + (flags.E ? '$' : '') + '\n');
          } else ctx.out(text);
        }
        return st;
      },
      tac(args, ctx) { for (const inp of readInputs(args, ctx)) for (const l of linesOf(inp.text).reverse()) ctx.out(l + '\n'); },
      rev(args, ctx) { for (const inp of readInputs(args, ctx)) for (const l of linesOf(inp.text)) ctx.out(Array.from(l).reverse().join('') + '\n'); },
      rm(args) {
        const { flags, rest } = parseOpts(args, 'rRfiv');
        for (const f of rest) {
          const p = fs.norm(f, sh.cwd);
          if (!fs.exists(p)) { if (flags.f) continue; throw new ShellError("cannot remove '" + f + "': No such file or directory"); }
          if (fs.isDir(p) && !(flags.r || flags.R)) throw new ShellError("cannot remove '" + f + "': Is a directory");
          if (p === '/' || p === home) throw new ShellError("refusing to remove '" + f + "'");
          fs.remove(p, true);
        }
      },
      cp(args) {
        const { flags, rest } = parseOpts(args, 'rRfiv');
        if (rest.length < 2) throw new ShellError('missing destination file operand');
        const dst = fs.norm(rest[rest.length - 1], sh.cwd);
        const srcs = rest.slice(0, -1);
        if (srcs.length > 1 && !fs.isDir(dst)) throw new ShellError("target '" + rest[rest.length - 1] + "' is not a directory");
        for (const s of srcs) { const sp = fs.norm(s, sh.cwd); if (!fs.exists(sp)) throw new ShellError("cannot stat '" + s + "': No such file or directory"); fs.copy(sp, fs.isDir(dst) ? dst + '/' + fs.base(sp) : dst, flags.r || flags.R); }
      },
      mv(args) {
        const { rest } = parseOpts(args, 'fiv');
        if (rest.length < 2) throw new ShellError('missing destination file operand');
        const dst = fs.norm(rest[rest.length - 1], sh.cwd);
        for (const s of rest.slice(0, -1)) {
          const sp = fs.norm(s, sh.cwd);
          if (!fs.exists(sp)) throw new ShellError("cannot stat '" + s + "': No such file or directory");
          const target = fs.isDir(dst) ? dst + '/' + fs.base(sp) : dst;
          fs.copy(sp, target, true); fs.remove(sp, true);
        }
      },
      head(args, ctx) {
        const norm = args.map(a => (/^-\d+$/.test(a) ? '-n' + a.slice(1) : a));
        const { flags, rest } = parseOpts(norm, 'n:c:q');
        for (const inp of readInputs(rest, ctx)) {
          if (rest.length > 1) ctx.out('==> ' + inp.name + ' <==\n');
          if (flags.c) { ctx.out(inp.text.slice(0, +flags.c)); continue; }
          const n = flags.n == null ? 10 : +flags.n; const l = linesOf(inp.text);
          for (const x of n < 0 ? l.slice(0, n) : l.slice(0, n)) ctx.out(x + '\n');
        }
      },
      tail(args, ctx) {
        const norm = args.map(a => (/^-\d+$/.test(a) ? '-n' + a.slice(1) : a));
        const { flags, rest } = parseOpts(norm, 'n:c:qf');
        for (const inp of readInputs(rest, ctx)) {
          if (rest.length > 1) ctx.out('==> ' + inp.name + ' <==\n');
          if (flags.c) { ctx.out(inp.text.slice(-+flags.c)); continue; }
          const spec = flags.n == null ? '10' : String(flags.n); const l = linesOf(inp.text);
          const sel = spec[0] === '+' ? l.slice(+spec.slice(1) - 1) : l.slice(Math.max(0, l.length - +spec));
          for (const x of sel) ctx.out(x + '\n');
        }
      },
      wc(args, ctx) {
        const { flags, rest } = parseOpts(args, 'lwcm');
        const all = !flags.l && !flags.w && !flags.c && !flags.m;
        const tot = [0, 0, 0];
        const inputs = readInputs(rest, ctx);
        const fmt = (l, w, c, name) => { const cols = []; if (all || flags.l) cols.push(l); if (all || flags.w) cols.push(w); if (all || flags.c || flags.m) cols.push(c); const single = cols.length === 1 && name === '-'; return (single ? cols.join(' ') : cols.map(x => String(x).padStart(all ? 7 : 1)).join(' ')) + (name !== '-' ? ' ' + name : '') + '\n'; };
        for (const inp of inputs) {
          const l = (inp.text.match(/\n/g) || []).length, w = (inp.text.match(/\S+/g) || []).length, c = inp.text.length;
          tot[0] += l; tot[1] += w; tot[2] += c;
          ctx.out(fmt(l, w, c, inp.name));
        }
        if (inputs.length > 1) ctx.out(fmt(tot[0], tot[1], tot[2], 'total'));
      },
      grep(args, ctx) {
        const { flags, rest } = parseOpts(args, 'ivncEFlwoHhqre:');
        let pat = flags.e != null ? flags.e : rest.shift();
        if (pat == null) throw new ShellError('usage: grep [-ivncEFlwoqr] PATTERN [FILE...]', 2);
        let files = rest;
        if (flags.r) { const out = []; for (const f of (files.length ? files : ['.'])) fs.walk(fs.norm(f, sh.cwd), p => { if (fs.isFile(p)) out.push(p.replace(sh.cwd + '/', '')); }); files = out; }
        let rx;
        if (flags.F) rx = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags.i ? 'i' : '');
        else rx = bre(pat, flags.E, flags.i);
        if (flags.w) rx = new RegExp('\\b(?:' + rx.source + ')\\b', rx.flags);
        const multi = files.length > 1 || flags.r;
        let found = false;
        for (const inp of readInputs(files, ctx)) {
          let count = 0;
          linesOf(inp.text).forEach((l, k) => {
            const hit = rx.test(l) !== !!flags.v;
            if (!hit) return;
            found = true; count++;
            if (flags.q || flags.c || flags.l) return;
            const pre = ((multi && !flags.h) || flags.H ? inp.name + ':' : '') + (flags.n ? (k + 1) + ':' : '');
            if (flags.o && !flags.v) { const g = new RegExp(rx.source, rx.flags + 'g'); let m; while ((m = g.exec(l))) { if (!m[0]) { g.lastIndex++; continue; } ctx.out(pre + m[0] + '\n'); } }
            else ctx.out(pre + l + '\n');
          });
          if (flags.c) ctx.out((multi ? inp.name + ':' : '') + count + '\n');
          if (flags.l && count) ctx.out(inp.name + '\n');
        }
        return found ? 0 : 1;
      },
      egrep(args, ctx) { return BUILTINS.grep(['-E'].concat(args), ctx); },
      sort(args, ctx) {
        const { flags, rest } = parseOpts(args, 'rnufbk:t:hR');
        let lines = [];
        for (const inp of readInputs(rest, ctx)) lines = lines.concat(linesOf(inp.text));
        const keyOf = l => {
          let s = l;
          if (flags.k) { const k = parseInt(flags.k, 10); const parts = flags.t ? l.split(flags.t) : l.trim().split(/\s+/); s = parts.slice(k - 1).join(flags.t || ' '); if (/^\d+,\d+/.test(flags.k)) s = parts[k - 1] || ''; }
          if (flags.b) s = s.trim();
          if (flags.f) s = s.toLowerCase();
          return s;
        };
        const numOf = s => { const m = /^\s*-?\d+(\.\d+)?/.exec(s); return m ? parseFloat(m[0]) : 0; };
        const humanOf = s => { const m = /^\s*(-?\d+(?:\.\d+)?)([KMGT]?)/i.exec(s); if (!m) return 0; return parseFloat(m[1]) * Math.pow(1024, ' KMGT'.indexOf((m[2] || ' ').toUpperCase())); };
        const numeric = flags.n || (flags.k && /n/.test(flags.k));
        lines.sort((a, b) => {
          const ka = keyOf(a), kb = keyOf(b);
          let c = flags.h ? humanOf(ka) - humanOf(kb) : numeric ? numOf(ka) - numOf(kb) : (ka < kb ? -1 : ka > kb ? 1 : 0);
          if (c === 0 && !flags.u) c = a < b ? -1 : a > b ? 1 : 0;
          return c;
        });
        if (flags.R) for (let i = lines.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [lines[i], lines[j]] = [lines[j], lines[i]]; }
        if (flags.r) lines.reverse();
        if (flags.u) lines = lines.filter((l, i) => i === 0 || keyOf(l) !== keyOf(lines[i - 1]));
        for (const l of lines) ctx.out(l + '\n');
      },
      uniq(args, ctx) {
        const { flags, rest } = parseOpts(args, 'cdui');
        const lines = linesOf(readInputs(rest.slice(0, 1), ctx)[0].text);
        const groups = [];
        for (const l of lines) { const last = groups[groups.length - 1]; if (last && (flags.i ? last.l.toLowerCase() === l.toLowerCase() : last.l === l)) last.n++; else groups.push({ l, n: 1 }); }
        for (const g of groups) {
          if (flags.d && g.n < 2) continue; if (flags.u && g.n > 1) continue;
          ctx.out((flags.c ? String(g.n).padStart(7) + ' ' : '') + g.l + '\n');
        }
      },
      tr(args, ctx) {
        const { flags, rest } = parseOpts(args, 'dsc');
        const text = ctx.stdin.readAll();
        const a = trSet(rest[0] || ''); let b = trSet(rest[1] || '');
        let out = '';
        if (flags.d) { for (const ch of text) if (!a.includes(ch) === !!flags.c) out += ch; }
        else if (rest.length >= 2) {
          if (b.length < a.length) b = b + (b[b.length - 1] || '').repeat(a.length - b.length);
          for (const ch of text) { const k = a.indexOf(ch); out += k >= 0 ? b[k] : ch; }
        } else out = text;
        if (flags.s) { const set = rest.length >= 2 ? b : a; out = out.replace(/([\s\S])\1+/g, (m, c) => (set.includes(c) ? c : m)); }
        ctx.out(out);
      },
      cut(args, ctx) {
        const { flags, rest } = parseOpts(args, 'd:f:c:s');
        const d = flags.d == null ? '\t' : flags.d;
        const ranges = String(flags.f || flags.c || '').split(',').map(r => { const m = /^(\d*)(-?)(\d*)$/.exec(r); if (!m) throw new ShellError('invalid field list'); const a = m[1] ? +m[1] : 1; const b = m[2] ? (m[3] ? +m[3] : Infinity) : a; return [a, b]; });
        const pick = arr => arr.filter((x, i) => ranges.some(([a, b]) => i + 1 >= a && i + 1 <= b));
        for (const inp of readInputs(rest, ctx)) for (const l of linesOf(inp.text)) {
          if (flags.c) ctx.out(pick(Array.from(l)).join('') + '\n');
          else { if (!l.includes(d)) { if (!flags.s) ctx.out(l + '\n'); continue; } ctx.out(pick(l.split(d)).join(d) + '\n'); }
        }
      },
      paste(args, ctx) {
        const { flags, rest } = parseOpts(args, 'd:s');
        const d = flags.d == null ? '\t' : escapes(flags.d);
        const cols = readInputs(rest, ctx).map(x => linesOf(x.text));
        if (flags.s) { for (const c of cols) ctx.out(c.join(d) + '\n'); return; }
        const n = Math.max(0, ...cols.map(c => c.length));
        for (let i = 0; i < n; i++) ctx.out(cols.map(c => c[i] || '').join(d) + '\n');
      },
      tee(args, ctx) {
        const { flags, rest } = parseOpts(args, 'a');
        const text = ctx.stdin.readAll();
        for (const f of rest) fs.write(fs.norm(f, sh.cwd), text, !!flags.a);
        ctx.out(text);
      },
      seq(args, ctx) {
        const { flags, rest } = parseOpts(args, 's:w');
        const nums = rest.map(Number);
        if (!nums.length || nums.some(isNaN)) throw new ShellError('invalid argument');
        let [a, s, b] = nums.length === 1 ? [1, 1, nums[0]] : nums.length === 2 ? [nums[0], 1, nums[1]] : nums;
        if (s === 0) throw new ShellError('invalid Zero increment value');
        const dec = Math.max(...rest.map(x => (x.split('.')[1] || '').length));
        const out = [];
        for (let x = a, k = 0; s > 0 ? x <= b + 1e-9 : x >= b - 1e-9; x = a + s * ++k) { if (out.length > 1e6) break; out.push(x.toFixed(dec)); }
        const w = flags.w ? Math.max(...out.map(x => x.length)) : 0;
        ctx.out(out.map(x => x.padStart(w, '0')).join(flags.s != null ? escapes(flags.s) : '\n') + (out.length ? '\n' : ''));
      },
      date(args, ctx) {
        const { flags, rest } = parseOpts(args, 'uR');
        const d = new Date();
        const f = rest.find(a => a[0] === '+');
        ctx.out(fmtDate(d, f ? f.slice(1) : null) + '\n');
        void flags;
      },
      expr(args, ctx) {
        // expr a + b, expr length s, expr a : regex
        if (args[0] === 'length') { ctx.out(String((args[1] || '').length) + '\n'); return 0; }
        if (args[1] === ':') { const m = new RegExp('^' + bre(args[2]).source).exec(args[0]); const v = m ? (m[1] != null ? m[1] : String(m[0].length)) : '0'; ctx.out(v + '\n'); return v === '0' || v === '' ? 1 : 0; }
        const src = args.map(a => (a === '=' ? '==' : a === '\\*' ? '*' : a)).join(' ');
        let v;
        if (args.length === 3 && ['=', '!=', '<', '>', '<=', '>='].includes(args[1]) && (isNaN(+args[0]) || isNaN(+args[2]))) {
          const [l, op, r] = args; v = +(op === '=' ? l === r : op === '!=' ? l !== r : op === '<' ? l < r : op === '>' ? l > r : op === '<=' ? l <= r : l >= r);
        } else v = arith(src, { getVar: () => '0', setVar: () => {} });
        ctx.out(v + '\n');
        return v === 0 ? 1 : 0;
      },
      test(args) { try { return testEval(args, false) ? 0 : 1; } catch (e) { if (e instanceof ShellError) { err0('test: ' + e.message + '\n'); return 2; } throw e; } },
      '['(args) {
        if (args[args.length - 1] !== ']') { err0("[: missing ']'\n"); return 2; }
        return BUILTINS.test(args.slice(0, -1));
      },
      read(args, ctx) {
        const { flags, rest } = parseOpts(args, 'p:rsn:a:t:d:');
        if (flags.p != null) ctx.out(flags.p);
        let line = ctx.stdin.readLine();
        if (line == null) { for (const v of rest.length ? rest : ['REPLY']) sh.setVar(v, ''); return 1; }
        if (!flags.r) line = line.replace(/\\(.)/g, '$1');
        if (flags.n) line = line.slice(0, +flags.n);
        if (ctx.stdin.tty && flags.p == null && !flags.s) { /* echo already shown by console */ }
        if (flags.a) { const parts = line.trim() ? line.trim().split(/\s+/) : []; sh.vars.delete(flags.a); sh.arrays.set(flags.a, parts); return 0; }
        const names = rest.length ? rest : ['REPLY'];
        if (names.length === 1 && !rest.length) { sh.setVar('REPLY', line); return 0; }
        const ifs = sh.getVar('IFS');
        const ws = ifs === ' \t\n' || !ifs.trim();
        const parts = ws ? line.trim().split(/[ \t]+/) : line.split(new RegExp('[' + ifs.replace(/[\]\\^-]/g, '\\$&') + ']'));
        names.forEach((v, k) => { sh.setVar(v, k === names.length - 1 ? parts.slice(k).join(ws ? ' ' : ifs[0]) : (parts[k] || '')); });
        return 0;
      },
      export(args, ctx) {
        if (!args.length || args[0] === '-p') { for (const k of [...sh.exported].sort()) ctx.out('export ' + k + '="' + sh.getVar(k) + '"\n'); return; }
        for (const a of args) { const eq = a.indexOf('='); if (eq > 0) { sh.setVar(a.slice(0, eq), a.slice(eq + 1)); sh.exported.add(a.slice(0, eq)); } else sh.exported.add(a); }
      },
      readonly(args) { sh.readonly = sh.readonly || new Set(); for (const a of args) { const eq = a.indexOf('='); if (eq > 0) { sh.setVar(a.slice(0, eq), a.slice(eq + 1)); sh.readonly.add(a.slice(0, eq)); } else sh.readonly.add(a); } },
      unset(args) { for (const a of args) { if (a === '-f' || a === '-v') continue; const m = /^([A-Za-z_]\w*)\[(.*)\]$/.exec(a); if (m && sh.arrays.has(m[1])) { delete sh.arrays.get(m[1])[arith(m[2], sh)]; continue; } sh.vars.delete(a); sh.arrays.delete(a); sh.funcs.delete(a); } },
      local(args) {
        const frame = sh.locals[sh.locals.length - 1];
        if (!frame) throw new ShellError('can only be used in a function');
        for (const a of args) {
          const eq = a.indexOf('='); const name = eq > 0 ? a.slice(0, eq) : a;
          if (!frame.has(name)) frame.set(name, sh.vars.has(name) ? sh.vars.get(name) : null);
          sh.setVar(name, eq > 0 ? a.slice(eq + 1) : '');
        }
      },
      declare(args, ctx) { const rest = args.filter(a => a[0] !== '-'); if (!rest.length) return BUILTINS.set([], ctx); for (const a of rest) { const eq = a.indexOf('='); if (sh.locals.length) BUILTINS.local([a]); else sh.setVar(eq > 0 ? a.slice(0, eq) : a, eq > 0 ? a.slice(eq + 1) : sh.getVar(a)); } },
      let(args) { let v = 0; for (const a of args) v = arith(a, sh); return v !== 0 ? 0 : 1; },
      set(args, ctx) {
        if (!args.length) { for (const k of [...sh.vars.keys()].sort()) if (/^[A-Za-z_]/.test(k)) ctx.out(k + "='" + sh.vars.get(k) + "'\n"); return; }
        if (args[0] === '--') { sh.positional = args.slice(1); return; }
        if (/^[-+][euxo]/.test(args[0])) return 0;
        sh.positional = args.slice();
      },
      shift(args) { const n = args[0] ? +args[0] : 1; if (n > sh.positional.length) return 1; sh.positional = sh.positional.slice(n); },
      env(args, ctx) { for (const k of [...sh.exported].sort()) ctx.out(k + '=' + sh.getVar(k) + '\n'); },
      printenv(args, ctx) { if (args.length) { for (const a of args) ctx.out(sh.getVar(a) + '\n'); return; } return BUILTINS.env(args, ctx); },
      exit(args) { throw new ExitSignal(args[0] != null ? (+args[0] & 255) : sh.status); },
      return(args) { throw new ReturnSignal(args[0] != null ? (+args[0] & 255) : sh.status); },
      break(args) { throw new BreakSignal(args[0] ? +args[0] : 1); },
      continue(args) { throw new ContinueSignal(args[0] ? +args[0] : 1); },
      sleep(args) { const s = parseFloat(args[0] || '0'); if (isNaN(s)) throw new ShellError('invalid time interval'); sleepMs(s * 1000); },
      clear(args, ctx) { if (io.clear) io.clear(); else ctx.out('\x1b[2J\x1b[H'); },
      basename(args, ctx) { if (!args.length) throw new ShellError('missing operand'); let b = args[0].replace(/\/+$/, ''); b = b.slice(b.lastIndexOf('/') + 1) || '/'; if (args[1] && b.endsWith(args[1]) && b !== args[1]) b = b.slice(0, -args[1].length); ctx.out(b + '\n'); },
      dirname(args, ctx) { if (!args.length) throw new ShellError('missing operand'); const a = args[0].replace(/\/+$/, ''); const k = a.lastIndexOf('/'); ctx.out((k < 0 ? '.' : k === 0 ? '/' : a.slice(0, k)) + '\n'); },
      realpath(args, ctx) { for (const a of args) ctx.out(fs.norm(a, sh.cwd) + '\n'); },
      find(args, ctx) {
        let i = 0; const roots = [];
        while (i < args.length && args[i][0] !== '-') roots.push(args[i++]);
        if (!roots.length) roots.push('.');
        let name = null, iname = null, type = null, maxd = Infinity;
        for (; i < args.length; i++) {
          if (args[i] === '-name') name = globToRe(args[++i]);
          else if (args[i] === '-iname') iname = new RegExp(globToRe(args[++i]).source, 'i');
          else if (args[i] === '-type') type = args[++i];
          else if (args[i] === '-maxdepth') maxd = +args[++i];
          else throw new ShellError("unknown predicate '" + args[i] + "'");
        }
        for (const r of roots) {
          const rp = fs.norm(r, sh.cwd);
          if (!fs.exists(rp)) { ctx.err("find: '" + r + "': No such file or directory\n"); continue; }
          const depthOf = p => (p === rp ? 0 : p.slice(rp.length).split('/').length - 1);
          fs.walk(rp, p => {
            if (depthOf(p) > maxd) return;
            const b = fs.base(p);
            if (name && !name.test(b)) return; if (iname && !iname.test(b)) return;
            if (type === 'f' && !fs.isFile(p)) return; if (type === 'd' && !fs.isDir(p)) return;
            ctx.out((p === rp ? r : r.replace(/\/$/, '') + p.slice(rp.length)) + '\n');
          });
        }
      },
      tree(args, ctx) {
        const root = fs.norm(args[0] || '.', sh.cwd);
        let nd = 0, nf = 0;
        ctx.out((args[0] || '.') + '\n');
        const walk = (p, pre) => {
          const kids = fs.list(p).filter(n => n[0] !== '.');
          kids.forEach((k, idx) => {
            const last = idx === kids.length - 1; const cp = (p === '/' ? '' : p) + '/' + k;
            ctx.out(pre + (last ? '`-- ' : '|-- ') + k + '\n');
            if (fs.isDir(cp)) { nd++; walk(cp, pre + (last ? '    ' : '|   ')); } else nf++;
          });
        };
        walk(root, '');
        ctx.out('\n' + nd + ' directories, ' + nf + ' files\n');
      },
      sed(args, ctx) {
        const { flags, rest } = parseOpts(args, 'nirEe:');
        const script = flags.e != null ? flags.e : rest.shift();
        if (script == null) throw new ShellError('usage: sed [-n] [-i] [-E] SCRIPT [FILE...]');
        return sed(script, rest, ctx, !!flags.n, !!flags.i, !!(flags.E || flags.r));
      },
      awk(args, ctx) {
        let fsep = null; const assigns = []; let i = 0;
        for (; i < args.length; i++) {
          if (args[i] === '-F') fsep = args[++i];
          else if (args[i].startsWith('-F')) fsep = args[i].slice(2);
          else if (args[i] === '-v') assigns.push(args[++i]);
          else break;
        }
        if (fsep === '\\t' || fsep === 't') fsep = '\t';
        const prog = args[i]; if (prog == null) throw new ShellError('usage: awk [-F sep] [-v var=val] PROGRAM [FILE...]', 2);
        return awk(prog, args.slice(i + 1), ctx, fsep, assigns);
      },
      xargs(args, ctx) {
        const { flags, rest } = parseOpts(args, 'n:I:');
        const items = (ctx.stdin.readAll().match(/\S+/g) || []);
        const cmd = rest.length ? rest : ['echo'];
        if (flags.I) { let st = 0; for (const it of items) st = execute(cmd.map(a => a.split(flags.I).join(it)), Object.assign({}, ctx, { stdin: nullIn })); return st; }
        const n = flags.n ? +flags.n : items.length || 1; let st = 0;
        for (let k = 0; k < Math.max(items.length, 1); k += n) st = execute(cmd.concat(items.slice(k, k + n)), Object.assign({}, ctx, { stdin: nullIn }));
        return st;
      },
      yes(args, ctx) { const s = (args.join(' ') || 'y') + '\n'; for (let k = 0; k < 1000; k++) ctx.out(s); },
      nl(args, ctx) { let n = 0; for (const inp of readInputs(args, ctx)) for (const l of linesOf(inp.text)) ctx.out(l ? String(++n).padStart(6) + '\t' + l + '\n' : '\n'); },
      fold(args, ctx) { const { flags, rest } = parseOpts(args, 'w:s'); const w = +(flags.w || 80); for (const inp of readInputs(rest, ctx)) for (const l of linesOf(inp.text)) { if (!l) { ctx.out('\n'); continue; } for (let k = 0; k < l.length; k += w) ctx.out(l.slice(k, k + w) + '\n'); } },
      factor(args, ctx) { for (const a of args.length ? args : ctx.stdin.readAll().split(/\s+/).filter(Boolean)) { let n = Math.floor(+a); const fs2 = []; for (let d = 2; d * d <= n; d++) while (n % d === 0) { fs2.push(d); n /= d; } if (n > 1) fs2.push(n); ctx.out(a + ': ' + fs2.join(' ') + '\n'); } },
      bc(args, ctx) {
        const text = ctx.stdin.readAll();
        const { flags } = parseOpts(args, 'l');
        let scale = flags.l ? 20 : 0;
        for (let line of text.split(/[\n;]/)) {
          line = line.trim(); if (!line || line === 'quit') continue;
          const m = /^scale\s*=\s*(\d+)$/.exec(line); if (m) { scale = +m[1]; continue; }
          if (!/^[\d\s+\-*/%^().]+$/.test(line)) { ctx.err('bc: unsupported expression: ' + line + '\n'); continue; }
          // eslint-disable-next-line no-new-func
          let v = Function('"use strict";return (' + line.replace(/\^/g, '**') + ')')();
          if (scale === 0) v = Math.trunc(v);
          let s = scale ? v.toFixed(scale).replace(/\.?0+$/, m2 => (m2.startsWith('.') ? '' : m2)) : String(v);
          if (scale && !s.includes('.') && v % 1) s = String(v);
          ctx.out(s + '\n');
        }
      },
      type(args, ctx) { let st = 0; for (const a of args) { if (sh.funcs.has(a)) ctx.out(a + ' is a function\n'); else if (BUILTINS[a]) ctx.out(a + ' is a shell builtin\n'); else if (RESERVED.has(a)) ctx.out(a + ' is a shell keyword\n'); else { ctx.err('type: ' + a + ': not found\n'); st = 1; } } return st; },
      which(args, ctx) { let st = 0; for (const a of args) { if (BUILTINS[a]) ctx.out('/bin/' + a + '\n'); else st = 1; } return st; },
      source(args, ctx) { if (!args.length) throw new ShellError('filename argument required', 2); const code = fs.read(fs.norm(args[0], sh.cwd)); return runList(parse(code), ctx); },
      '.'(args, ctx) { return BUILTINS.source(args, ctx); },
      sh(args, ctx) {
        if (args[0] === '-c') { const savedPos = sh.positional; sh.positional = args.slice(2); try { return runList(parse(args[1] || ''), ctx); } catch (e) { if (e instanceof ExitSignal) return e.code; throw e; } finally { sh.positional = savedPos; } }
        if (!args.length) throw new ShellError('interactive sub-shells are not supported; pass a script file', 2);
        return runScriptFile(fs.norm(args[0], sh.cwd), args.slice(1), ctx);
      },
      bash(args, ctx) { return BUILTINS.sh(args, ctx); },
      chmod() { return 0; },
      whoami(args, ctx) { ctx.out('user\n'); },
      hostname(args, ctx) { ctx.out('codestudio\n'); },
      uname(args, ctx) { ctx.out(args.includes('-a') ? 'MiniShell codestudio ' + VERSION + ' WebWorker\n' : 'MiniShell\n'); },
      history(args, ctx) { ctx.out('history is not kept in script mode\n'); },
      alias() { return 0; },
      md5sum(args, ctx) { for (const inp of readInputs(args, ctx)) { let h = 0x811c9dc5; for (let k = 0; k < inp.text.length; k++) { h ^= inp.text.charCodeAt(k); h = Math.imul(h, 16777619) >>> 0; } ctx.out(h.toString(16).padStart(8, '0').repeat(4) + '  ' + inp.name + '\n'); } },
      help(args, ctx) {
        ctx.out('MiniShell ' + VERSION + ' - a POSIX-style shell running on a virtual filesystem.\n' +
          'Project files are available in ' + home + ' (changes are not saved back).\n\n' +
          'Syntax: pipes |, && ||, ; &, redirection > >> < 2> 2>&1 &> <<EOF, $VAR ${VAR:-def} ${#VAR}\n' +
          '        $(cmd) `cmd` $((expr)), globs * ? [..], if/elif/else/fi, for/while/until, case/esac,\n' +
          '        functions, local, [ ] and [[ ]], (( )), C-style for ((i=0;i<n;i++)).\n\nCommands:\n');
        const names = Object.keys(BUILTINS).filter(n => /^[a-z]/.test(n)).sort();
        for (let k = 0; k < names.length; k += 8) ctx.out('  ' + names.slice(k, k + 8).map(n => n.padEnd(9)).join('') + '\n');
      },
    };

    return { sh, fs, runList, parse, ttyIn, ExitSignal };
  }

  function run(code, io) {
    io = io || {};
    const out = io.out || (() => {});
    const errf = io.err || out;
    let shell;
    try { shell = createShell(io); }
    catch (e) { errf('sh: ' + e.message + '\n'); return 1; }
    const { runList } = shell;
    let prog;
    try { prog = parse(String(code)); }
    catch (e) { if (e instanceof ShellError) { errf('sh: ' + e.message + '\n'); return 2; } throw e; }
    try {
      return runList(prog, { stdin: shell.ttyIn, out, err: errf });
    } catch (e) {
      if (e instanceof ExitSignal) return e.code;
      if (e instanceof ReturnSignal) return e.code;
      if (e instanceof BreakSignal || e instanceof ContinueSignal) return shell.sh.status;
      if (e instanceof ShellError) { errf('sh: ' + e.message + '\n'); return e.code || 1; }
      if (e instanceof RangeError) { errf('sh: maximum recursion depth exceeded\n'); return 139; }
      throw e;
    }
  }

  const api = { run, parse, lex, arith: (s) => arith(s, { getVar: () => '0', setVar: () => {} }), version: VERSION };
  root.MiniShell = api;
})(typeof self !== 'undefined' ? self : globalThis);
