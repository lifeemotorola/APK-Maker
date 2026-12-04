/* Code Studio - program runner (Web Worker).
 * Messages in : {type:'run', runner, code, file, files, ch, ioOk, stdin}
 * Messages out: {type:'out', s, err?} {type:'status', s} {type:'wait'} {type:'got'} {type:'done', code, ms, error?}
 * Interactive input: synchronous XHR long-poll on /__io/wait?ch=..., served by the app's
 * loopback server (LocalServer.java) or devserver.cjs. The UI posts lines to /__io/send.
 */
'use strict';
var BASE = new URL('.', self.location.href).href;
var OUT_CAP = 4 * 1024 * 1024;

var job = null;
var buf = '', bufErr = false, lastFlush = 0, total = 0, capped = false;

function post(m) { self.postMessage(m); }
function flush() {
  if (buf) { post({ type: 'out', s: buf, err: bufErr }); buf = ''; }
  lastFlush = Date.now();
}
function write(s, isErr) {
  if (capped) return;
  s = String(s);
  if (!s) return;
  total += s.length;
  if (total > OUT_CAP) { capped = true; flush(); post({ type: 'out', s: '\n[output limit reached: further output is hidden]\n', err: true }); return; }
  if (!!isErr !== bufErr && buf) flush();
  bufErr = !!isErr;
  buf += s;
  if (buf.length > 8192 || Date.now() - lastFlush > 40) flush();
}
var out = function (s) { write(s, false); };
var err = function (s) { write(s, true); };
function status(s) { flush(); post({ type: 'status', s: s }); }

var seq = 0;
function readLine() {
  // End of input is sticky: once reached, further reads return null at once without
  // another request or UI message (programs that keep reading at EOF must not flood the UI).
  if (job.eof) return null;
  flush();
  post({ type: 'wait' });
  var gotEof = function () { job.eof = true; post({ type: 'eof' }); return null; };
  if (!job.ioOk) {
    var l = job.stdinLines.length ? job.stdinLines.shift() : null;
    if (l == null) return gotEof();
    post({ type: 'got', s: l });
    return l;
  }
  for (;;) {
    var x = new XMLHttpRequest();
    x.open('GET', BASE + '__io/wait?ch=' + encodeURIComponent(job.ch) + '&_=' + (++seq), false);
    try { x.send(); } catch (e) { return gotEof(); }
    if (x.status === 200) { post({ type: 'got' }); return x.responseText; }
    if (x.status !== 204) return gotEof();
  }
}
function readAll() { var s = '', l; while ((l = readLine()) != null) s += l + '\n'; return s; }

/* ------------------------------------------------------------ inspect */
function inspect(v, depth, seen, inner) {
  depth = depth == null ? 0 : depth;
  seen = seen || [];
  var t = typeof v;
  if (v === null) return 'null';
  if (t === 'undefined') return 'undefined';
  if (t === 'string') return inner ? JSON.stringify(v) : v;
  if (t === 'number') return Object.is(v, -0) ? '-0' : String(v);
  if (t === 'bigint') return v + 'n';
  if (t === 'boolean') return String(v);
  if (t === 'symbol') return v.toString();
  if (t === 'function') return v.toString().slice(0, 6) === 'class ' ? '[class ' + (v.name || 'anonymous') + ']' : '[Function: ' + (v.name || 'anonymous') + ']';
  if (seen.indexOf(v) >= 0) return '[Circular]';
  if (v instanceof Error) return (v.stack && v.stack.indexOf(v.message) >= 0 ? v.name + ': ' + v.message : String(v));
  if (v instanceof Date) return isNaN(v) ? 'Invalid Date' : v.toISOString();
  if (v instanceof RegExp) return String(v);
  if (depth > 3) return Array.isArray(v) ? '[Array]' : '[Object]';
  seen = seen.concat([v]);
  var parts, open, close, name = '';
  if (Array.isArray(v) || ArrayBuffer.isView(v)) {
    var arr = Array.prototype.slice.call(v, 0, 100);
    parts = arr.map(function (x) { return inspect(x, depth + 1, seen, true); });
    if (v.length > 100) parts.push('... ' + (v.length - 100) + ' more items');
    open = '['; close = ']';
    if (!Array.isArray(v)) name = v.constructor.name + '(' + v.length + ') ';
  } else if (v instanceof Map) {
    parts = []; v.forEach(function (val, k) { parts.push(inspect(k, depth + 1, seen, true) + ' => ' + inspect(val, depth + 1, seen, true)); });
    name = 'Map(' + v.size + ') '; open = '{'; close = '}';
  } else if (v instanceof Set) {
    parts = []; v.forEach(function (val) { parts.push(inspect(val, depth + 1, seen, true)); });
    name = 'Set(' + v.size + ') '; open = '{'; close = '}';
  } else if (typeof Promise !== 'undefined' && v instanceof Promise) {
    return 'Promise { <pending> }';
  } else {
    var keys = Object.keys(v);
    parts = keys.slice(0, 100).map(function (k) { return (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ': ' + inspect(v[k], depth + 1, seen, true); });
    var ctor = v.constructor && v.constructor.name;
    if (ctor && ctor !== 'Object') name = ctor + ' ';
    open = '{'; close = '}';
    if (!parts.length) return name + '{}';
  }
  var oneLine = name + open + (parts.length ? (open === '[' ? '' : ' ') + parts.join(', ') + (open === '[' ? '' : ' ') : '') + close;
  if (oneLine.length <= 76 && oneLine.indexOf('\n') < 0) return oneLine;
  var pad = new Array(depth + 2).join('  ');
  return name + open + '\n' + parts.map(function (p) { return pad + p; }).join(',\n') + '\n' + pad.slice(2) + close;
}
function fmtArgs(args) {
  if (typeof args[0] === 'string' && /%[sdifoOjc%]/.test(args[0]) && args.length > 1) {
    var i = 1, f = args[0].replace(/%([sdifoOjc%])/g, function (m, c) {
      if (c === '%') return '%';
      if (i >= args.length) return m;
      var a = args[i++];
      if (c === 's') return String(a);
      if (c === 'd' || c === 'i') return String(parseInt(a, 10));
      if (c === 'f') return String(parseFloat(a));
      if (c === 'c') return '';
      return inspect(a, 0, [], true);
    });
    return [f].concat(Array.prototype.slice.call(args, i).map(function (a) { return inspect(a); })).join(' ');
  }
  return Array.prototype.map.call(args, function (a) { return inspect(a); }).join(' ');
}

/* -------------------------------------------------------- JavaScript */
var tsLoaded = false;
function loadTS() {
  if (!tsLoaded) { status('Loading TypeScript compiler...'); importScripts(BASE + 'vendor/typescript.js'); tsLoaded = true; status(''); }
  return self.ts;
}
function transpile(code, file, isTs) {
  var ts = loadTS();
  var r = ts.transpileModule(code, {
    fileName: file, reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.React, allowJs: !isTs, sourceMap: false, removeComments: false }
  });
  var diags = (r.diagnostics || []).filter(function (d) { return d.category === ts.DiagnosticCategory.Error; });
  if (diags.length) {
    diags.forEach(function (d) {
      var pos = d.file && d.start != null ? d.file.getLineAndCharacterOfPosition(d.start) : null;
      err(file + (pos ? ':' + (pos.line + 1) + ':' + (pos.character + 1) : '') + ' - error TS' + d.code + ': ' + ts.flattenDiagnosticMessageText(d.messageText, '\n') + '\n');
    });
    return null;
  }
  return r.outputText;
}
var timers = 0, timerWaiters = [];
function timerDone() { timers--; if (timers <= 0) { timers = 0; var w = timerWaiters; timerWaiters = []; w.forEach(function (f) { f(); }); } }
function lineOffsetFix(stack, file) {
  // Function constructor adds 2 header lines
  return String(stack || '').split('\n').filter(function (l) { return l.indexOf('worker.js') < 0; }).map(function (l) {
    return l.replace(new RegExp('(' + file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '):(\\d+)(?::(\\d+))?', 'g'), function (m, f, ln, col) { return f + ':' + Math.max(1, ln - 2) + (col ? ':' + col : ''); });
  }).join('\n');
}
function runJS(code, file, files, isTs) {
  var nativeST = self.setTimeout, nativeCT = self.clearTimeout, nativeSI = self.setInterval, nativeCI = self.clearInterval;
  var live = {};
  var con = {
    log: function () { out(fmtArgs(arguments) + '\n'); },
    info: function () { out(fmtArgs(arguments) + '\n'); },
    debug: function () { out(fmtArgs(arguments) + '\n'); },
    warn: function () { err(fmtArgs(arguments) + '\n'); },
    error: function () { err(fmtArgs(arguments) + '\n'); },
    clear: function () { flush(); post({ type: 'clear' }); },
    table: function (data) {
      if (!data || typeof data !== 'object') { con.log(data); return; }
      var rows = Array.isArray(data) ? data : Object.keys(data).map(function (k) { return data[k]; });
      var idx = Array.isArray(data) ? data.map(function (_, i) { return String(i); }) : Object.keys(data);
      var cols = [];
      rows.forEach(function (r) { if (r && typeof r === 'object') Object.keys(r).forEach(function (k) { if (cols.indexOf(k) < 0) cols.push(k); }); });
      var head = ['(index)'].concat(cols.length ? cols : ['Values']);
      var body = rows.map(function (r, i) { return [idx[i]].concat(cols.length ? cols.map(function (c) { return r && r[c] !== undefined ? inspect(r[c], 0, [], true) : ''; }) : [inspect(r, 0, [], true)]); });
      out(asciiTable(head, body));
    },
    time: function (l) { con._t[l || 'default'] = Date.now(); },
    timeEnd: function (l) { var k = l || 'default'; out(k + ': ' + (Date.now() - (con._t[k] || Date.now())) + 'ms\n'); },
    assert: function (c) { if (!c) err('Assertion failed' + (arguments.length > 1 ? ': ' + fmtArgs(Array.prototype.slice.call(arguments, 1)) : '') + '\n'); },
    count: function (l) { var k = l || 'default'; con._c[k] = (con._c[k] || 0) + 1; out(k + ': ' + con._c[k] + '\n'); },
    group: function () { if (arguments.length) con.log.apply(null, arguments); }, groupEnd: function () {},
    dir: function (o) { out(inspect(o) + '\n'); },
    _t: {}, _c: {},
  };
  var input = function (p) { if (p != null) out(String(p)); return readLine(); };
  var sT = function (fn, ms) { var a = Array.prototype.slice.call(arguments, 2); timers++; var id = nativeST(function () { delete live[id]; try { fn.apply(null, a); } catch (e) { reportJsError(e, file); } finally { timerDone(); } }, ms); live[id] = 't'; return id; };
  var cT = function (id) { if (live[id] === 't') { delete live[id]; nativeCT(id); timerDone(); } };
  var sI = function (fn, ms) { var a = Array.prototype.slice.call(arguments, 2); timers++; var id = nativeSI(function () { try { fn.apply(null, a); } catch (e) { reportJsError(e, file); nativeCI(id); delete live[id]; timerDone(); } }, Math.max(4, ms || 0)); live[id] = 'i'; return id; };
  var cI = function (id) { if (live[id] === 'i') { delete live[id]; nativeCI(id); timerDone(); } };
  var cache = {};
  function makeRequire(fromFile) {
    return function require(name) {
      if (/^(fs|path|readline|process|os|util)$/.test(name)) return builtinModule(name);
      var dir = fromFile.indexOf('/') >= 0 ? fromFile.slice(0, fromFile.lastIndexOf('/') + 1) : '';
      var p = normPath(dir + name);
      var cands = [p, p + '.js', p + '.ts', p + '.mjs', p + '/index.js', p + '.json'];
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        if (files[c] == null) continue;
        if (cache[c]) return cache[c].exports;
        var mod = { exports: {} }; cache[c] = mod;
        if (/\.json$/.test(c)) { mod.exports = JSON.parse(files[c]); return mod.exports; }
        var src = files[c];
        if (/\.ts$/.test(c) || /^\s*(import|export)\s/m.test(src)) { src = transpile(src, c, /\.ts$/.test(c)); if (src == null) throw new Error('compile error in ' + c); }
        var fn = new Function('exports', 'require', 'module', '__filename', '__dirname', 'console', 'input', 'prompt', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', src + '\n//# sourceURL=' + c);
        fn(mod.exports, makeRequire(c), mod, c, dir, con, input, input, sT, cT, sI, cI);
        return mod.exports;
      }
      throw new Error("Cannot find module '" + name + "' (only project files and fs, path, readline, process, os, util are available offline)");
    };
  }
  function builtinModule(name) {
    if (name === 'fs') return {
      readFileSync: function (p) { p = normPath(String(p).replace(/^\.\//, '')); if (files[p] == null) { var e = new Error("ENOENT: no such file or directory, open '" + p + "'"); e.code = 'ENOENT'; throw e; } return files[p]; },
      writeFileSync: function (p, d) { files[normPath(String(p))] = String(d); },
      existsSync: function (p) { return files[normPath(String(p))] != null; },
      readdirSync: function () { return Object.keys(files); },
    };
    if (name === 'path') return { join: function () { return normPath(Array.prototype.join.call(arguments, '/')); }, basename: function (p) { return String(p).split('/').pop(); }, extname: function (p) { var m = /\.[^./]*$/.exec(p); return m ? m[0] : ''; }, dirname: function (p) { var s = String(p); return s.indexOf('/') < 0 ? '.' : s.slice(0, s.lastIndexOf('/')); }, sep: '/' };
    if (name === 'readline') return {
      createInterface: function () {
        var handlers = {};
        var rl = {
          question: function (q, cb) { var a = input(q); nativeST(function () { cb(a == null ? '' : a); }, 0); },
          on: function (ev, cb) { handlers[ev] = cb; if (ev === 'line') { timers++; nativeST(function pump() { var l = readLine(); if (l == null) { if (handlers.close) handlers.close(); timerDone(); return; } cb(l); nativeST(pump, 0); }, 0); } return rl; },
          close: function () { if (handlers.close) { var c = handlers.close; handlers.close = null; c(); } },
          [Symbol.asyncIterator]: function () { return { next: function () { var l = readLine(); return Promise.resolve(l == null ? { done: true } : { value: l, done: false }); } }; },
          prompt: function () {}, setPrompt: function () {},
        };
        return rl;
      }
    };
    if (name === 'process') return proc;
    if (name === 'os') return { EOL: '\n', platform: function () { return 'android'; } };
    if (name === 'util') return { inspect: function (o) { return inspect(o); }, format: function () { return fmtArgs(arguments); } };
  }
  var proc = {
    argv: ['node', file], env: {}, platform: 'android',
    stdout: { write: function (s) { out(String(s)); return true; } },
    stderr: { write: function (s) { err(String(s)); return true; } },
    stdin: { on: function () {} },
    exit: function (c) { throw { __exit: c || 0 }; },
    hrtime: { bigint: function () { return BigInt(Math.round(performance.now() * 1e6)); } },
  };
  var src = code;
  if (isTs || /^\s*(import|export)\s/m.test(code)) { src = transpile(code, file, isTs); if (src == null) return Promise.resolve(1); }
  var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  var body = isTs || src !== code ? src : src;
  var fn;
  try {
    var useAsync = /\bawait\b/.test(body);
    var params = ['console', 'input', 'prompt', 'alert', 'require', 'module', 'exports', 'process', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'print'];
    fn = useAsync ? new AsyncFunction(params.join(','), body + '\n//# sourceURL=' + file) : new Function(params.join(','), body + '\n//# sourceURL=' + file);
  } catch (e) {
    reportSyntax(e, code, file);
    return Promise.resolve(1);
  }
  var mod = { exports: {} };
  var alertFn = function (m) { out(String(m) + '\n'); };
  var printFn = function () { out(Array.prototype.map.call(arguments, String).join(' ') + '\n'); };
  return new Promise(function (resolve) {
    var finished = false;
    function finish(code) { if (finished) return; finished = true; resolve(code); }
    self.onunhandledrejection = function (ev) { reportJsError(ev.reason, file); ev.preventDefault(); };
    var r;
    try { r = fn(con, input, input, alertFn, makeRequire(file), mod, mod.exports, proc, sT, cT, sI, cI, printFn); }
    catch (e) { if (e && e.__exit != null) return finish(e.__exit); reportJsError(e, file); return finish(1); }
    Promise.resolve(r).then(function () {
      if (timers <= 0) finish(0); else timerWaiters.push(function () { finish(0); });
    }, function (e) { if (e && e.__exit != null) return finish(e.__exit); reportJsError(e, file); finish(1); });
  });
}
function reportSyntax(e, code, file) {
  // locate the syntax error line by bisecting with the Function constructor
  var lines = code.split('\n'), line = 0;
  for (var i = 1; i <= lines.length; i++) {
    try { new Function(lines.slice(0, i).join('\n')); } catch (x) {
      if (!/Unexpected end of input|missing \) after|Unterminated template/.test(x.message)) { line = i; break; }
    }
  }
  err(file + (line ? ':' + line : '') + ' - ' + e.name + ': ' + e.message + '\n');
  if (line) err('    ' + lines[line - 1].trim() + '\n');
}
function reportJsError(e, file) {
  if (e && typeof e === 'object' && e.stack) {
    var st = lineOffsetFix(e.stack, file).split('\n');
    var keep = [st[0]];
    for (var i = 1; i < st.length; i++) if (st[i].indexOf(file) >= 0 || /\.(js|ts)\b/.test(st[i]) && st[i].indexOf('/vendor/') < 0) keep.push(st[i]);
    err('Uncaught ' + keep.join('\n') + '\n');
  } else err('Uncaught ' + inspect(e, 0, [], true) + '\n');
}
function normPath(p) {
  var out2 = [];
  String(p).split('/').forEach(function (s) { if (!s || s === '.') return; if (s === '..') out2.pop(); else out2.push(s); });
  return out2.join('/');
}
function asciiTable(head, rows) {
  var w = head.map(function (h, i) { return Math.max(String(h).length, Math.max.apply(null, rows.map(function (r) { return String(r[i] == null ? '' : r[i]).length; }).concat([0]))); });
  w = w.map(function (x) { return Math.min(x, 48); });
  var cut = function (s, n) { s = String(s == null ? 'NULL' : s).replace(/\n/g, ' '); return s.length > n ? s.slice(0, n - 3) + '...' : s; };
  var line = '+' + w.map(function (x) { return new Array(x + 3).join('-'); }).join('+') + '+\n';
  var fmt = function (r) { return '| ' + r.map(function (c, i) { var s = cut(c, w[i]); return typeof c === 'number' ? padL(s, w[i]) : padR(s, w[i]); }).join(' | ') + ' |\n'; };
  return line + fmt(head) + line + rows.map(fmt).join('') + line;
}
function padR(s, n) { while (s.length < n) s += ' '; return s; }
function padL(s, n) { while (s.length < n) s = ' ' + s; return s; }

/* ------------------------------------------------------------- Python */
var py = null, pyLoading = null;
var PY_CDN = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
function loadPy() {
  if (py) return Promise.resolve(py);
  if (pyLoading) return pyLoading;
  status('Starting Python (first run takes a few seconds)...');
  if (!self.loadPyodide) importScripts(BASE + 'vendor/pyodide/pyodide.js');
  pyLoading = self.loadPyodide({ indexURL: BASE + 'vendor/pyodide/', packageBaseUrl: PY_CDN, stdout: function (s) { out(s + '\n'); }, stderr: function (s) { err(s + '\n'); } }).then(function (p) {
    py = p;
    var dec = new TextDecoder(), decE = new TextDecoder();
    try {
      p.setStdout({ write: function (b) { out(dec.decode(b, { stream: true })); return b.length; } });
      p.setStderr({ write: function (b) { err(decE.decode(b, { stream: true })); return b.length; } });
    } catch (e) {
      p.setStdout({ batched: function (s) { out(s + '\n'); } });
      p.setStderr({ batched: function (s) { err(s + '\n'); } });
    }
    p.setStdin({ stdin: function () { var l = readLine(); return l == null ? null : l + '\n'; }, isatty: false });
    p.runPython('import sys, os\nos.makedirs("/home/pyodide/project", exist_ok=True)\n');
    status('');
    return p;
  });
  return pyLoading;
}
function cleanTraceback(msg) {
  var lines = String(msg).split('\n'), outL = [];
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i];
    if (/^\s+File "\/lib\/python[^"]*\/_pyodide\//.test(l) || /^\s+File "<exec>"/.test(l) && /_pyodide/.test(lines[i + 1] || '')) {
      // skip the frame's detail lines (source, carets, "...<N lines>..."), all indented 4+
      while (i + 1 < lines.length && /^ {4}/.test(lines[i + 1])) i++;
      continue;
    }
    outL.push(l);
  }
  return outL.join('\n').replace(/\n+$/, '') + '\n';
}
function runPython(code, file, files) {
  return loadPy().then(function (p) {
    var FS = p.FS, root = '/home/pyodide/project';
    // sync project files into the Pyodide filesystem
    try { p.runPython('import shutil, os\nshutil.rmtree("/home/pyodide/project", ignore_errors=True)\nos.makedirs("/home/pyodide/project", exist_ok=True)'); } catch (e) { /* ignore */ }
    Object.keys(files).forEach(function (f) {
      var full = root + '/' + f;
      var dir = full.slice(0, full.lastIndexOf('/'));
      try { FS.mkdirTree(dir); FS.writeFile(full, files[f]); } catch (e) { /* skip */ }
    });
    var dirOfFile = file.indexOf('/') >= 0 ? root + '/' + file.slice(0, file.lastIndexOf('/')) : root;
    p.globals.set('__cs_dir', dirOfFile);
    p.runPython('import sys, os\nfor _m in [k for k, v in list(sys.modules.items()) if getattr(v, "__file__", None) and str(getattr(v, "__file__", "")).startswith("/home/pyodide/project")]:\n    del sys.modules[_m]\nos.chdir(__cs_dir)\nif __cs_dir not in sys.path: sys.path.insert(0, __cs_dir)\nif "/home/pyodide/project" not in sys.path: sys.path.insert(0, "/home/pyodide/project")\nsys.argv = [' + JSON.stringify(file) + ']');
    var pre = Promise.resolve();
    if (/^\s*(import|from)\s+\w/m.test(code)) {
      pre = p.loadPackagesFromImports(code, {
        messageCallback: function (m) { if (/Loading|Loaded/.test(m)) status(m); },
        errorCallback: function (m) { err('[packages] ' + m + '\n'); }
      }).catch(function (e) { err('[packages] could not download packages (internet needed for numpy, pandas and other non-standard modules): ' + (e && e.message ? e.message.split('\n')[0] : e) + '\n'); });
    }
    return pre.then(function () {
      status('');
      var g = p.globals.get('dict')();
      g.set('__name__', '__main__');
      g.set('__file__', root + '/' + file);
      return p.runPythonAsync(code, { globals: g, filename: file }).then(function () {
        try { p.runPython('import sys\nsys.stdout.flush()\nsys.stderr.flush()'); } catch (e) { /* ignore */ }
        g.destroy();
        return 0;
      }, function (e) {
        try { p.runPython('import sys\nsys.stdout.flush()'); } catch (x) { /* ignore */ }
        g.destroy();
        var msg = String(e && e.message || e);
        var m = /SystemExit: (\d+)?/.exec(msg);
        if (m && /SystemExit/.test(msg.split('\n').filter(Boolean).pop() || '')) return m[1] ? +m[1] : 0;
        if (/KeyboardInterrupt/.test(msg)) { err('\nKeyboardInterrupt\n'); return 130; }
        err(cleanTraceback(msg));
        if (/ModuleNotFoundError/.test(msg)) err('Hint: only the Python standard library is bundled. Packages like numpy download automatically when you are online.\n');
        return 1;
      });
    });
  });
}

/* ---------------------------------------------------------------- SQL */
var SQL = null;
function runSQL(code) {
  var p = SQL ? Promise.resolve(SQL) : (function () {
    status('Starting SQLite...');
    importScripts(BASE + 'vendor/sqljs/sql-wasm.js');
    return self.initSqlJs({ locateFile: function (f) { return BASE + 'vendor/sqljs/' + f; } }).then(function (s) { SQL = s; status(''); return s; });
  })();
  return p.then(function (S) {
    var db = new S.Database();
    var n = 0, rc = 0;
    try {
      var it = db.iterateStatements(code);
      for (;;) {
        var stmt;
        try { var nx = it.next(); if (nx.done) break; stmt = nx.value; }
        catch (e) { err('Error: ' + e.message + '\n'); var rem = it.getRemainingSQL ? it.getRemainingSQL() : ''; if (rem) err('  near: ' + rem.trim().split('\n')[0].slice(0, 80) + '\n'); rc = 1; break; }
        n++;
        // drop leading -- and /* */ comments so the statement is labelled by its keyword
        var sqlText = stmt.getSQL().replace(/^(\s*(--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/))+/, '').trim();
        try {
          var cols = stmt.getColumnNames();
          if (cols.length) {
            var rows = [];
            while (stmt.step()) { rows.push(stmt.get()); if (rows.length > 5000) { err('(only the first 5000 rows are shown)\n'); break; } }
            out(asciiTable(cols, rows.map(function (r) { return r.map(function (v) { return v instanceof Uint8Array ? '<blob ' + v.length + ' bytes>' : v; }); })));
            out('(' + rows.length + ' row' + (rows.length === 1 ? '' : 's') + ')\n\n');
          } else {
            stmt.step();
            var ch = db.getRowsModified();
            if (/^\s*(insert|update|delete|replace)/i.test(sqlText)) out('OK, ' + ch + ' row' + (ch === 1 ? '' : 's') + ' affected.\n');
            else out('OK: ' + sqlText.split(/\s+/).slice(0, 3).join(' ') + '\n');
          }
        } catch (e) {
          err('Error in statement ' + n + ': ' + e.message + '\n  ' + sqlText.split('\n')[0].slice(0, 100) + '\n');
          rc = 1; stmt.free(); break;
        }
        stmt.free();
      }
    } finally { db.close(); }
    if (!n && !rc) out('(no statements)\n');
    return rc;
  });
}

/* ---------------------------------------------------------------- Lua */
var fengariLoaded = false;
function runLua(code, file) {
  if (!fengariLoaded) { self.window = self; importScripts(BASE + 'vendor/fengari-web.js'); fengariLoaded = true; }
  var F = self.fengari, lua = F.lua, lauxlib = F.lauxlib, lualib = F.lualib, tl = F.to_luastring, tj = F.to_jsstring;
  var L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  function str(i) { return tj(lauxlib.luaL_tolstring(L, i)); }
  lua.lua_pushjsfunction(L, function (L2) {
    var n = lua.lua_gettop(L2), parts = [];
    for (var i = 1; i <= n; i++) { parts.push(tj(lauxlib.luaL_tolstring(L2, i))); lua.lua_pop(L2, 1); }
    out(parts.join('\t') + '\n'); return 0;
  });
  lua.lua_setglobal(L, tl('print'));
  void str;
  // io table: write / read / lines
  lua.lua_getglobal(L, tl('io'));
  if (lua.lua_type(L, -1) !== lua.LUA_TTABLE) { lua.lua_pop(L, 1); lua.lua_newtable(L); }
  var ioWrite = function (L2) {
    var n = lua.lua_gettop(L2);
    for (var i = 1; i <= n; i++) {
      if (lua.lua_type(L2, i) === lua.LUA_TTABLE) continue; // io.stdout:write passes self
      out(tj(lauxlib.luaL_tolstring(L2, i))); lua.lua_pop(L2, 1);
    }
    return 0;
  };
  var pending = '';
  var ioRead = function (L2) {
    var n = lua.lua_gettop(L2), start = 1;
    if (n >= 1 && lua.lua_type(L2, 1) === lua.LUA_TTABLE) start = 2;
    var fmts = [];
    for (var i = start; i <= n; i++) fmts.push(lua.lua_type(L2, i) === lua.LUA_TNUMBER ? lua.lua_tonumber(L2, i) : tj(lua.lua_tostring(L2, i)));
    if (!fmts.length) fmts = ['l'];
    var count = 0;
    for (var k = 0; k < fmts.length; k++) {
      var f = fmts[k];
      if (typeof f === 'string') f = f.replace(/^\*/, '');
      if (f === 'n') {
        var line = pending || readLine(); pending = '';
        if (line == null) { lua.lua_pushnil(L2); count++; break; }
        var m = /^\s*([-+]?(?:0x[0-9a-f]+|\d+\.?\d*(?:e[-+]?\d+)?|\.\d+))(.*)$/i.exec(line);
        if (!m) { lua.lua_pushnil(L2); count++; break; }
        pending = m[2].trim() ? m[2] : '';
        lua.lua_pushnumber(L2, Number(m[1])); count++;
      } else if (f === 'a') {
        var all = (pending ? pending + '\n' : '') + readAll(); pending = '';
        lua.lua_pushstring(L2, tl(all)); count++;
      } else if (typeof f === 'number') {
        var l2 = pending || readLine(); pending = '';
        if (l2 == null) { lua.lua_pushnil(L2); count++; break; }
        lua.lua_pushstring(L2, tl(l2.slice(0, f))); count++;
      } else {
        var l3 = pending || readLine(); pending = '';
        if (l3 == null) { lua.lua_pushnil(L2); count++; break; }
        lua.lua_pushstring(L2, tl(f === 'L' ? l3 + '\n' : l3)); count++;
      }
    }
    return count;
  };
  var ioLines = function (L2) {
    lua.lua_pushjsfunction(L2, function (L3) { var l = readLine(); if (l == null) lua.lua_pushnil(L3); else lua.lua_pushstring(L3, tl(l)); return 1; });
    return 1;
  };
  lua.lua_pushjsfunction(L, ioWrite); lua.lua_setfield(L, -2, tl('write'));
  lua.lua_pushjsfunction(L, ioRead); lua.lua_setfield(L, -2, tl('read'));
  lua.lua_pushjsfunction(L, ioLines); lua.lua_setfield(L, -2, tl('lines'));
  // io.stdout:write(...) support
  lua.lua_newtable(L);
  lua.lua_pushjsfunction(L, ioWrite); lua.lua_setfield(L, -2, tl('write'));
  lua.lua_pushjsfunction(L, function () { flush(); return 0; }); lua.lua_setfield(L, -2, tl('flush'));
  lua.lua_pushjsfunction(L, function () { return 0; }); lua.lua_setfield(L, -2, tl('setvbuf'));
  lua.lua_setfield(L, -2, tl('stdout'));
  lua.lua_newtable(L);
  lua.lua_pushjsfunction(L, ioRead); lua.lua_setfield(L, -2, tl('read'));
  lua.lua_pushjsfunction(L, ioLines); lua.lua_setfield(L, -2, tl('lines'));
  lua.lua_setfield(L, -2, tl('stdin'));
  lua.lua_newtable(L);
  lua.lua_pushjsfunction(L, function (L2) { var n = lua.lua_gettop(L2); for (var i = 1; i <= n; i++) { if (lua.lua_type(L2, i) === lua.LUA_TTABLE) continue; err(tj(lauxlib.luaL_tolstring(L2, i))); lua.lua_pop(L2, 1); } return 0; }); lua.lua_setfield(L, -2, tl('write'));
  lua.lua_setfield(L, -2, tl('stderr'));
  lua.lua_setglobal(L, tl('io'));
  // os.exit
  lua.lua_getglobal(L, tl('os'));
  if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
    lua.lua_pushjsfunction(L, function (L2) { var c = lua.lua_gettop(L2) >= 1 ? (lua.lua_type(L2, 1) === lua.LUA_TBOOLEAN ? (lua.lua_toboolean(L2, 1) ? 0 : 1) : lua.lua_tointeger(L2, 1)) : 0; throw { __exit: c }; });
    lua.lua_setfield(L, -2, tl('exit'));
  }
  lua.lua_pop(L, 1);
  var st = lauxlib.luaL_loadbuffer(L, tl(code), null, tl('@' + file));
  if (st !== lua.LUA_OK) { err(tj(lua.lua_tostring(L, -1)) + '\n'); return Promise.resolve(1); }
  // message handler with traceback
  lua.lua_pushjsfunction(L, function (L2) {
    var msg = lua.lua_tostring(L2, 1);
    if (msg === null) { msg = tl('(error object is not a string)'); }
    lauxlib.luaL_traceback(L2, L2, msg, 1);
    return 1;
  });
  lua.lua_insert(L, 1);
  try {
    st = lua.lua_pcall(L, 0, 0, 1);
  } catch (e) {
    if (e && e.__exit != null) return Promise.resolve(e.__exit);
    throw e;
  }
  if (st !== lua.LUA_OK) {
    var m = tj(lua.lua_tostring(L, -1));
    err(m.split('\n').filter(function (l) { return !/\[C\]: in \?|\[C\]: in function 'xpcall'/.test(l); }).join('\n') + '\n');
    return Promise.resolve(1);
  }
  return Promise.resolve(0);
}

/* ------------------------------------------------- built-in interpreters */
var INTERP = { scheme: ['interp/scheme.js', 'MiniScheme'], basic: ['interp/basic.js', 'TinyBasic'], bf: ['interp/brainfuck.js', 'Brainfuck'], c: ['interp/minic.js', 'MiniC'], sh: ['interp/shell.js', 'MiniShell'] };
function runInterp(kind, code, file, files) {
  var spec = INTERP[kind];
  if (!self[spec[1]]) importScripts(BASE + spec[0]);
  var rc = self[spec[1]].run(code, { out: out, err: err, readLine: readLine, files: files, file: file, clear: function () { flush(); post({ type: 'clear' }); } });
  return Promise.resolve(rc == null ? 0 : rc);
}

/* ------------------------------------------------------------ dispatch */
self.onmessage = function (ev) {
  var m = ev.data || {};
  if (m.type === 'preload') { if (m.runner === 'python') loadPy().catch(function () {}); return; }
  if (m.type !== 'run') return;
  job = { ch: m.ch, ioOk: !!m.ioOk, stdinLines: String(m.stdin || '').length ? String(m.stdin).replace(/\n$/, '').split('\n') : [] };
  total = 0; capped = false; buf = ''; timers = 0; timerWaiters = [];
  var t0 = Date.now();
  var files = m.files || {};
  var p;
  try {
    switch (m.runner) {
      case 'js': p = runJS(m.code, m.file, files, false); break;
      case 'ts': p = runJS(m.code, m.file, files, true); break;
      case 'python': p = runPython(m.code, m.file, files); break;
      case 'sql': p = runSQL(m.code); break;
      case 'lua': p = runLua(m.code, m.file); break;
      default:
        if (INTERP[m.runner]) p = runInterp(m.runner, m.code, m.file, files);
        else { err('No offline runner for "' + m.runner + '".\n'); p = Promise.resolve(1); }
    }
  } catch (e) {
    if (e && e.__exit != null) p = Promise.resolve(e.__exit);
    else { err('Internal error: ' + (e && e.message || e) + '\n'); p = Promise.resolve(1); }
  }
  p.then(function (code) { flush(); post({ type: 'done', code: code | 0, ms: Date.now() - t0 }); },
    function (e) { flush(); err('Internal error: ' + (e && e.message || e) + '\n'); flush(); post({ type: 'done', code: 1, ms: Date.now() - t0 }); });
};
post({ type: 'ready' });
