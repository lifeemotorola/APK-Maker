/* Code Studio - running code: console, worker lifecycle, interactive stdin, online (Wandbox), previews. */
(function (root) {
  'use strict';
  var CS = root.CS;
  var R = CS.Runner = {
    running: false, worker: null, pyWorker: null, ch: null, ioOk: false, waiting: false, startT: 0,
    onState: function () {}, onPreview: function () {},
  };
  var WANDBOX = 'https://wandbox.org/api/';

  /* ------------------------------------------------------------ console */
  var con = null, conLen = 0, CON_MAX = 400000;
  var ansi = { fg: null, bold: false };
  var ANSI_COLORS = ['#4d4d4d', '#e5534b', '#57ab5a', '#c69026', '#539bf5', '#b083f0', '#39c5cf', '#d0d7de'];
  var ANSI_BRIGHT = ['#768390', '#ff6a69', '#6bc46d', '#daaa3f', '#6cb6ff', '#dcbdfb', '#56d4dd', '#ffffff'];
  R.attachConsole = function (el) { con = el; };
  function trimConsole() {
    while (conLen > CON_MAX && con.firstChild) { conLen -= (con.firstChild.textContent || '').length; con.removeChild(con.firstChild); }
  }
  function appendSpan(text, cls, style) {
    if (!con || !text) return;
    var last = con.lastChild;
    if (last && last.nodeType === 1 && last.className === (cls || '') && (last.getAttribute('style') || '') === (style || '') && last.textContent.length < 4000) {
      last.appendChild(document.createTextNode(text));
    } else {
      var s = document.createElement('span');
      if (cls) s.className = cls;
      if (style) s.setAttribute('style', style);
      s.textContent = text;
      con.appendChild(s);
    }
    conLen += text.length;
    if (conLen > CON_MAX) trimConsole();
  }
  R.print = function (text, cls) {
    if (text == null) return;
    text = String(text);
    var host = con && con.parentNode;
    var stick = host ? host.scrollHeight - host.scrollTop - host.clientHeight < 40 : true;
    if (text.indexOf('\x1b') < 0 && text.indexOf('\f') < 0) appendSpan(text, cls);
    else {
      var re = /\x1b\[([\d;]*)([A-Za-z])|\f/g, last = 0, m;
      while ((m = re.exec(text))) {
        if (m.index > last) appendSpan(text.slice(last, m.index), cls, styleOf());
        last = re.lastIndex;
        if (m[0] === '\f' || (m[2] === 'J' && m[1] === '2')) { R.clear(); continue; }
        if (m[2] !== 'm') continue;
        (m[1] || '0').split(';').forEach(function (c) {
          c = +c;
          if (c === 0) { ansi.fg = null; ansi.bold = false; }
          else if (c === 1) ansi.bold = true;
          else if (c === 22) ansi.bold = false;
          else if (c >= 30 && c <= 37) ansi.fg = ANSI_COLORS[c - 30];
          else if (c >= 90 && c <= 97) ansi.fg = ANSI_BRIGHT[c - 90];
          else if (c === 39) ansi.fg = null;
        });
      }
      if (last < text.length) appendSpan(text.slice(last), cls, styleOf());
    }
    if (stick && host) host.scrollTop = host.scrollHeight;
  };
  function styleOf() { return (ansi.fg ? 'color:' + ansi.fg + ';' : '') + (ansi.bold ? 'font-weight:700;' : ''); }
  R.clear = function () { if (con) { con.textContent = ''; conLen = 0; } ansi.fg = null; ansi.bold = false; };
  R.text = function () { return con ? con.textContent : ''; };

  /* ------------------------------------------------------------- stdin */
  R.checkIO = function () {
    return fetch('__io/ping', { cache: 'no-store' }).then(function (r) { R.ioOk = r.ok; return R.ioOk; }).catch(function () { R.ioOk = false; return false; });
  };
  R.send = function (line) {
    if (!R.running || !R.ch) return false;
    R.print(line + '\n', 'in');
    if (R.ioOk) fetch('__io/send?ch=' + encodeURIComponent(R.ch) + '&data=' + encodeURIComponent(line), { cache: 'no-store' }).catch(function () {});
    R.waiting = false; R.onState();
    return true;
  };
  R.sendEOF = function () {
    if (!R.running || !R.ch) return;
    R.print('^D\n', 'dim');
    if (R.ioOk) fetch('__io/send?ch=' + encodeURIComponent(R.ch) + '&eof=1', { cache: 'no-store' }).catch(function () {});
  };
  function closeChannel(ch) { if (ch && R.ioOk) fetch('__io/close?ch=' + encodeURIComponent(ch), { cache: 'no-store' }).catch(function () {}); }

  /* ----------------------------------------------------- offline run */
  function newPyWorker() { return new Worker('pyworker.mjs', { type: 'module' }); }
  function getWorker(runner) {
    if (runner === 'python') {
      if (!R.pyWorker) R.pyWorker = newPyWorker();
      return R.pyWorker;
    }
    return new Worker('worker.js');
  }
  R.preloadPython = function () {
    if (R.pyWorker) return;
    try { R.pyWorker = newPyWorker(); R.pyWorker.postMessage({ type: 'preload', runner: 'python' }); } catch (e) { /* ignore */ }
  };
  R.runOffline = function (opts) {
    // opts: {runner, code, file, files, stdin, label}
    R.stop(true);
    var ch = 'c' + CS.uid();
    R.ch = ch; R.running = true; R.waiting = false; R.startT = Date.now(); R.status = 'Running ' + opts.label;
    R.mode = 'offline';
    R.onState();
    var w = getWorker(opts.runner);
    R.worker = w;
    w.onmessage = function (ev) {
      if (R.worker !== w) return;
      var m = ev.data;
      if (m.type === 'out') R.print(m.s, m.err ? 'err' : '');
      else if (m.type === 'status') { R.status = m.s || ('Running ' + opts.label); R.onState(); }
      else if (m.type === 'wait') { R.waiting = true; R.onState(); }
      else if (m.type === 'got' || m.type === 'eof') { R.waiting = false; R.onState(); }
      else if (m.type === 'clear') R.clear();
      else if (m.type === 'done') finish(m.code, m.ms);
    };
    w.onerror = function (e) {
      if (R.worker !== w) return;
      R.print('\n[worker error] ' + (e.message || 'unknown') + '\n', 'err');
      finish(1, Date.now() - R.startT);
      e.preventDefault && e.preventDefault();
    };
    w.postMessage({ type: 'run', runner: opts.runner, code: opts.code, file: opts.file, files: opts.files, ch: ch, ioOk: R.ioOk, stdin: opts.stdin || '' });
  };
  function finish(code, ms) {
    var w = R.worker;
    if (w && w !== R.pyWorker) w.terminate();
    closeChannel(R.ch);
    R.worker = null; R.running = false; R.waiting = false;
    R.lastExit = { code: code, ms: ms };
    R.print('\n', '');
    R.print('[' + (code === 0 ? 'Finished' : 'Exited with code ' + code) + ' in ' + fmtMs(ms) + ']\n', code === 0 ? 'ok' : 'bad');
    R.status = null;
    R.onState('done', code);
  }
  function fmtMs(ms) { return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s'; }
  R.stop = function (silent) {
    if (!R.running) return;
    if (R.abort) { try { R.abort.abort(); } catch (e) { /* ignore */ } R.abort = null; }
    if (R.worker) {
      R.worker.terminate();
      if (R.worker === R.pyWorker) R.pyWorker = null;
    }
    closeChannel(R.ch);
    R.worker = null; R.running = false; R.waiting = false; R.status = null;
    if (!silent) R.print('\n[Stopped after ' + fmtMs(Date.now() - R.startT) + ']\n', 'bad');
    R.onState('stopped');
  };

  /* ------------------------------------------------------ online run */
  R.compilers = null;
  R.loadCompilers = function (force) {
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem('cs:wandbox') || 'null'); } catch (e) { cached = null; }
    if (!force && cached && Date.now() - cached.t < 24 * 3600 * 1000 && cached.list && cached.list.length) { R.compilers = cached.list; return Promise.resolve(R.compilers); }
    return fetch(WANDBOX + 'list.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (list) {
      var slim = list.map(function (c) { return { name: c.name, version: c.version, language: c.language, display: c['display-name'], cmd: c['display-compile-command'] }; });
      R.compilers = slim;
      try { localStorage.setItem('cs:wandbox', JSON.stringify({ t: Date.now(), list: slim })); } catch (e) { /* ignore */ }
      return slim;
    }).catch(function (e) {
      if (cached && cached.list) { R.compilers = cached.list; return cached.list; }
      throw e;
    });
  };
  R.languagesOnline = function () {
    var by = {};
    (R.compilers || []).forEach(function (c) { (by[c.language] = by[c.language] || []).push(c); });
    return by;
  };
  function wandboxFor(lang) {
    var names = (lang.online || []).map(function (s) { return s.toLowerCase(); });
    return (R.compilers || []).filter(function (c) { return names.indexOf(String(c.language).toLowerCase()) >= 0; });
  }
  R.compilersFor = function (lang) {
    var w = wandboxFor(lang);
    if (w.length || !lang.ce) return w;
    return R.ce[lang.ce] || [];
  };

  /* Compiler Explorer (godbolt.org): free, keyless, CORS-enabled. Used for languages
   * Wandbox does not offer (Kotlin, Dart, Fortran, F#). */
  var CE = 'https://godbolt.org/api/';
  var CE_SKIP = /ildasm|ilspy|crossgen|nativeaot|aarch64|arm64|\barm\b|risc|mips|power|loongarch|hppa|s390|sparc|\bdev\b|trunk|\(main\)|nightly|snapshot|latest/i;
  function verKey(name) { return (String(name).match(/\d+/g) || []).map(Number); }
  function cmpVer(a, b) { for (var i = 0; i < Math.max(a.length, b.length); i++) { var d = (b[i] || 0) - (a[i] || 0); if (d) return d; } return 0; }
  function ceRank(lang, name) {
    if (lang === 'fortran') return /gfortran/i.test(name) && /x86-64/i.test(name) ? 0 : /gfortran/i.test(name) ? 1 : /flang/i.test(name) ? 2 : 3;
    if (lang === 'fsharp') return /coreclr/i.test(name) ? 0 : 1;
    return 0;
  }
  R.ce = {};
  R.loadCE = function (ceLang, force) {
    var key = 'cs:ce:' + ceLang, cached = null;
    try { cached = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { cached = null; }
    if (!force && cached && Date.now() - cached.t < 24 * 3600 * 1000 && cached.list && cached.list.length) { R.ce[ceLang] = cached.list; return Promise.resolve(cached.list); }
    return fetch(CE + 'compilers/' + encodeURIComponent(ceLang) + '?fields=id,name,supportsExecute', { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (list) {
        var slim = list.filter(function (c) { return c.supportsExecute && !CE_SKIP.test(c.name + ' ' + c.id); })
          .sort(function (a, b) { return (ceRank(ceLang, a.name) - ceRank(ceLang, b.name)) || cmpVer(verKey(a.name), verKey(b.name)); })
          .map(function (c) { return { name: 'ce:' + c.id, version: '', language: ceLang, display: c.name, cmd: 'Compiler Explorer (godbolt.org)' }; });
        R.ce[ceLang] = slim;
        try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), list: slim })); } catch (e) { /* ignore */ }
        return slim;
      })
      .catch(function (e) { if (cached && cached.list) { R.ce[ceLang] = cached.list; return cached.list; } throw e; });
  };
  // Load whichever online compiler list serves this language.
  R.loadCompilersFor = function (lang, force) {
    return R.loadCompilers(force).then(function () { return null; }, function (e) { return e; }).then(function (wErr) {
      if (wandboxFor(lang).length) return R.compilersFor(lang);
      if (lang.ce) return R.loadCE(lang.ce, force).then(function () { return R.compilersFor(lang); });
      if (wErr) throw wErr;
      return [];
    });
  };
  R.defaultCompiler = function (lang, pref) {
    var list = R.compilersFor(lang);
    if (pref && list.some(function (c) { return c.name === pref; })) return pref;
    var stable = list.filter(function (c) { return !/head|dev|nightly|trunk|snapshot/i.test(c.name + ' ' + c.version); });
    return (stable[0] || list[0] || {}).name || null;
  };
  R.runOnline = function (opts) {
    // opts: {lang, compiler, code, file, files, stdin, label}
    if (/^ce:/.test(opts.compiler)) return runCE(opts);
    R.stop(true);
    R.running = true; R.waiting = false; R.startT = Date.now(); R.mode = 'online';
    R.status = 'Compiling ' + opts.label + ' online';
    R.ch = null;
    R.onState();
    var ctrl = root.AbortController ? new AbortController() : null;
    R.abort = ctrl;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 90000);
    var body = { compiler: opts.compiler, code: opts.code, stdin: opts.stdin || '', options: '', 'compiler-option-raw': '', 'runtime-option-raw': '', save: false };
    // extra project sources (multi-file C/C++ and headers)
    var extra = opts.extraFiles || {};
    var ek = Object.keys(extra);
    if (ek.length) {
      body.codes = ek.map(function (k) { return { file: k, code: extra[k] }; });
      if (opts.compileExtra && opts.compileExtra.length) body['compiler-option-raw'] = opts.compileExtra.join('\n');
    }
    R.print('$ ' + (opts.cmd || opts.compiler) + '\n', 'dim');
    return fetch(WANDBOX + 'compile.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + (t ? ': ' + t.slice(0, 200) : '')); }); return r.json(); })
      .then(function (res) {
        clearTimeout(timer);
        if (!R.running || R.mode !== 'online') return;
        if (res.compiler_message) R.print(res.compiler_message, /error/i.test(res.compiler_error || '') ? 'err' : 'warn');
        if (res.program_output) R.print(res.program_output, '');
        if (res.program_error) R.print(res.program_error, 'err');
        var code = res.status != null && res.status !== '' ? parseInt(res.status, 10) : (res.signal ? 128 : 0);
        if (res.signal) R.print('\n[signal ' + res.signal + ']\n', 'bad');
        R.abort = null;
        finishOnline(isNaN(code) ? 1 : code);
      })
      .catch(function (e) {
        clearTimeout(timer);
        if (!R.running || R.mode !== 'online') return;
        R.abort = null;
        var msg = e && e.name === 'AbortError' ? 'Timed out waiting for the online compiler.' : (e && e.message || String(e));
        R.print('\n[online run failed] ' + msg + '\n' + (navigator.onLine === false ? 'You appear to be offline. Online languages need an internet connection.\n' : 'The free online compiler service may be busy. Try again in a moment.\n'), 'err');
        finishOnline(1);
      });
  };
  function runCE(opts) {
    R.stop(true);
    R.running = true; R.waiting = false; R.startT = Date.now(); R.mode = 'online';
    R.status = 'Compiling ' + opts.label + ' online';
    R.ch = null;
    R.onState();
    var ctrl = root.AbortController ? new AbortController() : null;
    R.abort = ctrl;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 90000);
    var id = opts.compiler.slice(3);
    var body = {
      source: opts.code, lang: opts.lang && opts.lang.ce, allowStoreCodeDebug: false,
      options: { userArguments: '', executeParameters: { args: [], stdin: opts.stdin || '' }, compilerOptions: { executorRequest: true, skipAsm: true }, filters: { execute: true }, tools: [], libraries: [] },
    };
    var txt = function (a) { return (a || []).map(function (x) { return x && x.text != null ? x.text : ''; }).join('\n'); };
    var nl = function (s) { return s && !/\n$/.test(s) ? s + '\n' : s; };
    R.print('$ ' + (opts.cmd || id) + '\n', 'dim');
    return fetch(CE + 'compiler/' + encodeURIComponent(id) + '/compile', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + (t ? ': ' + t.slice(0, 200) : '')); }); return r.json(); })
      .then(function (res) {
        clearTimeout(timer);
        if (!R.running || R.mode !== 'online') return;
        R.abort = null;
        var b = res.buildResult || {}, bText = nl(txt(b.stdout)) + nl(txt(b.stderr));
        if (typeof b.code === 'number' && b.code !== 0) { R.print(bText || 'Compilation failed.\n', 'err'); finishOnline(b.code); return; }
        if (bText.trim()) R.print(bText, 'warn');
        var out = txt(res.stdout), er = txt(res.stderr);
        if (out) R.print(nl(out), '');
        if (er) R.print(nl(er), 'err');
        if (res.didExecute === false && !out && !er) R.print('The program could not be executed by the online service.\n', 'err');
        if (res.timedOut) R.print('[time limit exceeded]\n', 'bad');
        var code = typeof res.code === 'number' ? res.code : (res.didExecute === false ? 1 : 0);
        finishOnline(code);
      })
      .catch(function (e) {
        clearTimeout(timer);
        if (!R.running || R.mode !== 'online') return;
        R.abort = null;
        var msg = e && e.name === 'AbortError' ? 'Timed out waiting for the online compiler.' : (e && e.message || String(e));
        R.print('\n[online run failed] ' + msg + '\n' + (navigator.onLine === false ? 'You appear to be offline. Online languages need an internet connection.\n' : 'Compiler Explorer may be busy. Try again in a moment.\n'), 'err');
        finishOnline(1);
      });
  }
  function finishOnline(code) {
    var ms = Date.now() - R.startT;
    R.running = false; R.waiting = false; R.status = null;
    R.lastExit = { code: code, ms: ms };
    R.print('\n[' + (code === 0 ? 'Finished' : 'Exited with code ' + code) + ' in ' + fmtMs(ms) + ', online]\n', code === 0 ? 'ok' : 'bad');
    R.onState('done', code);
  }

  /* ----------------------------------------------------------- previews */
  function resolveRel(fromFile, ref) {
    if (/^(https?:|data:|blob:|\/\/|#|mailto:|javascript:)/i.test(ref)) return null;
    var dir = CS.dirname(fromFile);
    return CS.normPath((ref.charAt(0) === '/' ? '' : (dir ? dir + '/' : '')) + ref.split('?')[0].split('#')[0]);
  }
  var CAPTURE = '<script>(function(){var P=function(t,a){try{parent.postMessage({__cs:1,t:t,a:a},"*")}catch(e){}};' +
    'var f=function(v){try{if(typeof v==="string")return v;if(v instanceof Error)return v.name+": "+v.message;return JSON.stringify(v,function(k,x){return typeof x==="function"?"[Function]":x;})}catch(e){return String(v)}};' +
    '["log","info","warn","error","debug"].forEach(function(k){var o=console[k];console[k]=function(){P(k,Array.prototype.map.call(arguments,f).join(" "));o&&o.apply(console,arguments)}});' +
    'window.onerror=function(m,s,l,c){P("error",m+(l?" (line "+l+")":""));};window.addEventListener("unhandledrejection",function(e){P("error","Unhandled rejection: "+f(e.reason))});})();<\/script>';
  R.buildHtml = function (files, entry, extraCss) {
    var html = files[entry] || '';
    html = html.replace(/<link\b([^>]*?)href\s*=\s*["']([^"']+)["']([^>]*)>/gi, function (m, a, href, b) {
      if (!/stylesheet/i.test(a + b)) return m;
      var p = resolveRel(entry, href);
      return p != null && files[p] != null ? '<style data-file="' + CS.esc(p) + '">\n' + files[p].replace(/<\/style/gi, '<\\/style') + '\n</style>' : m;
    });
    html = html.replace(/<script\b([^>]*?)src\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, function (m, a, src, b) {
      var p = resolveRel(entry, src);
      if (p == null || files[p] == null) return m;
      return '<script' + a + b + '>\n' + files[p].replace(/<\/script/gi, '<\\/script') + '\n//# sourceURL=' + p + '\n<\/script>';
    });
    // inline project images referenced as SVG text
    html = html.replace(/(<img\b[^>]*?src\s*=\s*["'])([^"']+\.svg)(["'])/gi, function (m, a, src, b) {
      var p = resolveRel(entry, src);
      return p != null && files[p] != null ? a + 'data:image/svg+xml;base64,' + CS.b64(files[p]) + b : m;
    });
    var inject = CAPTURE + (extraCss ? '<style>' + extraCss + '</style>' : '');
    if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, function (h) { return h + inject; });
    else html = inject + html;
    return html;
  };
  R.markdownDoc = function (md, dark) {
    var body = root.marked ? root.marked.parse(md, { gfm: true, breaks: false }) : '<pre>' + CS.esc(md) + '</pre>';
    var css = 'body{font:15px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;padding:16px 18px 40px;color:' + (dark ? '#d7dce2' : '#1f2328') + ';background:' + (dark ? '#161b22' : '#ffffff') + ';word-wrap:break-word}' +
      'h1,h2{border-bottom:1px solid ' + (dark ? '#30363d' : '#d8dee4') + ';padding-bottom:.3em}a{color:#4493f8}code{font:13px/1.4 ui-monospace,Menlo,Consolas,monospace;background:' + (dark ? '#2d333b' : '#eff1f3') + ';padding:.15em .35em;border-radius:4px}' +
      'pre{background:' + (dark ? '#0d1117' : '#f6f8fa') + ';padding:12px;border-radius:8px;overflow:auto}pre code{background:none;padding:0}blockquote{margin:0;padding:0 1em;color:' + (dark ? '#9198a1' : '#59636e') + ';border-left:.25em solid ' + (dark ? '#3d444d' : '#d1d9e0') + '}' +
      'table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid ' + (dark ? '#3d444d' : '#d1d9e0') + ';padding:6px 12px}img{max-width:100%}hr{border:0;border-top:1px solid ' + (dark ? '#30363d' : '#d8dee4') + '}input[type=checkbox]{margin-right:6px}';
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css + '</style></head><body>' + body + '</body></html>';
  };

  /* ------------------------------------------------- input heuristics */
  R.readsInput = function (langId, code) {
    var re = {
      java: /Scanner|System\.in|BufferedReader/, cpp: /\bcin\b|scanf|getline|getchar/, c: /scanf|getchar|fgets|gets\(/, csharp: /Console\.Read/,
      go: /fmt\.Scan|bufio\.NewReader|bufio\.NewScanner/, rust: /stdin\(\)/, kotlin: /readLine|readln|Scanner/, python: /input\(|sys\.stdin/,
      ruby: /\bgets\b|STDIN/, php: /STDIN|fgets|readline/, perl: /<STDIN>|<>/, haskell: /getLine|getContents|interact/, swift: /readLine/,
      javascript: /readline|process\.stdin|prompt\(|input\(/, typescript: /readline|process\.stdin|prompt\(|input\(/, pascal: /readln|read\(/i,
      scala: /StdIn|readLine/, dart: /stdin/, r: /readline|readLines|scan\(/, julia: /readline/, lua: /io\.read/, shell: /\bread\b/
    }[langId];
    return re ? re.test(code) : /input|read|scan|stdin/i.test(code);
  };
})(typeof window !== 'undefined' ? window : globalThis);
