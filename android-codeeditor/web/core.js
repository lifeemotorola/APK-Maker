/* Code Studio - core helpers: storage (IndexedDB with localStorage fallback), zip, projects. */
(function (root) {
  'use strict';
  var CS = root.CS = root.CS || {};

  /* ----------------------------------------------------------- utils */
  CS.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  CS.uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); };
  CS.debounce = function (fn, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); }; };
  CS.normPath = function (p) {
    var out = [];
    String(p || '').replace(/\\/g, '/').split('/').forEach(function (s) { s = s.trim(); if (!s || s === '.') return; if (s === '..') out.pop(); else out.push(s); });
    return out.join('/');
  };
  CS.dirname = function (p) { var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
  CS.basename = function (p) { return String(p).split('/').pop(); };
  CS.validName = function (n) { return !!n && !/[\u0000-\u001f<>:"|?*]/.test(n) && n.split('/').every(function (s) { return s && s !== '.' && s !== '..' && s.length < 120; }); };
  CS.fmtBytes = function (n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; };
  CS.loadScript = function (src) {
    CS._scripts = CS._scripts || {};
    if (CS._scripts[src]) return CS._scripts[src];
    CS._scripts[src] = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = function () { res(); }; s.onerror = function () { delete CS._scripts[src]; rej(new Error('failed to load ' + src)); };
      document.head.appendChild(s);
    });
    return CS._scripts[src];
  };
  CS.b64 = function (str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  CS.b64bytes = function (bytes) { var bin = ''; for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); };

  /* --------------------------------------------------------- storage */
  var DB_NAME = 'codestudio', STORE = 'kv', dbp = null;
  function openDB() {
    if (dbp) return dbp;
    dbp = new Promise(function (res) {
      if (!root.indexedDB) return res(null);
      var req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { return res(null); }
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { res(null); };
      req.onblocked = function () { res(null); };
    });
    return dbp;
  }
  CS.kvGet = function (key) {
    return openDB().then(function (db) {
      if (!db) { try { var v = localStorage.getItem('cs:' + key); return v == null ? null : JSON.parse(v); } catch (e) { return null; } }
      return new Promise(function (res) {
        try {
          var r = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
          r.onsuccess = function () { res(r.result == null ? null : r.result); };
          r.onerror = function () { res(null); };
        } catch (e) { res(null); }
      });
    });
  };
  CS.kvSet = function (key, val) {
    return openDB().then(function (db) {
      if (!db) { try { localStorage.setItem('cs:' + key, JSON.stringify(val)); } catch (e) { /* quota */ } return; }
      return new Promise(function (res) {
        try {
          var tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(val, key);
          tx.oncomplete = function () { res(true); };
          tx.onerror = tx.onabort = function () { res(false); };
        } catch (e) { res(false); }
      });
    });
  };
  CS.kvDel = function (key) {
    return openDB().then(function (db) {
      if (!db) { try { localStorage.removeItem('cs:' + key); } catch (e) { /* ignore */ } return; }
      return new Promise(function (res) { try { var tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); tx.oncomplete = function () { res(); }; tx.onerror = function () { res(); }; } catch (e) { res(); } });
    });
  };

  /* ------------------------------------------------------------- zip */
  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  CS.crc32 = crc32;
  // files: {path: string}; returns Uint8Array (stored, no compression)
  CS.zip = function (files, rootDir) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    var d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff, dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
    Object.keys(files).sort().forEach(function (p) {
      var name = enc.encode((rootDir ? rootDir + '/' : '') + p), data = enc.encode(files[p]), crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var csize = central.reduce(function (a, b) { return a + b.length; }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, Object.keys(files).length, true); e.setUint16(10, Object.keys(files).length, true);
    e.setUint32(12, csize, true); e.setUint32(16, offset, true);
    var all = parts.concat(central, [new Uint8Array(e.buffer)]);
    var total = all.reduce(function (a, b) { return a + b.length; }, 0), out = new Uint8Array(total), pos = 0;
    all.forEach(function (b) { out.set(b, pos); pos += b.length; });
    return out;
  };
  // returns Promise<{path: string}> ; supports stored + deflate (via DecompressionStream)
  CS.unzip = function (bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), dec = new TextDecoder();
    var eocd = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return Promise.reject(new Error('not a zip file'));
    var n = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true), jobs = [];
    for (var k = 0; k < n; k++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      var method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), nlen = dv.getUint16(off + 28, true), xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true), lho = dv.getUint32(off + 42, true);
      var name = dec.decode(bytes.subarray(off + 46, off + 46 + nlen));
      off += 46 + nlen + xlen + clen;
      if (/\/$/.test(name)) continue;
      var lnl = dv.getUint16(lho + 26, true), lxl = dv.getUint16(lho + 28, true);
      var data = bytes.subarray(lho + 30 + lnl + lxl, lho + 30 + lnl + lxl + csize);
      jobs.push((function (name, method, data) {
        if (method === 0) return Promise.resolve([name, data]);
        if (method === 8 && root.DecompressionStream) {
          var ds = new DecompressionStream('deflate-raw');
          var stream = new Blob([data]).stream().pipeThrough(ds);
          return new Response(stream).arrayBuffer().then(function (ab) { return [name, new Uint8Array(ab)]; });
        }
        return Promise.resolve([name, null]);
      })(name, method, data));
    }
    return Promise.all(jobs).then(function (list) {
      var files = {}, skipped = 0;
      list.forEach(function (e) {
        if (!e[1]) { skipped++; return; }
        if (e[1].length > 4 * 1024 * 1024) { skipped++; return; }
        // skip binary files
        var sample = e[1].subarray(0, 4096), bin = false;
        for (var i = 0; i < sample.length; i++) if (sample[i] === 0) { bin = true; break; }
        if (bin) { skipped++; return; }
        files[e[0]] = dec.decode(e[1]);
      });
      // strip common root folder
      var keys = Object.keys(files);
      if (keys.length && keys.every(function (p) { return p.indexOf('/') > 0 && p.split('/')[0] === keys[0].split('/')[0]; })) {
        var pre = keys[0].split('/')[0] + '/', out = {};
        keys.forEach(function (p) { out[p.slice(pre.length)] = files[p]; });
        files = out; files.__root = pre.slice(0, -1);
      }
      files.__skipped = skipped;
      return files;
    });
  };

  /* -------------------------------------------------------- projects */
  CS.newProject = function (name, files, folders) {
    var p = { id: CS.uid(), name: name, files: files || {}, folders: folders || [], open: [], active: null, cursors: {}, created: Date.now(), updated: Date.now() };
    var keys = Object.keys(p.files);
    if (keys.length) { p.active = keys[0]; p.open = [keys[0]]; }
    return p;
  };
  CS.projectFolders = function (p) {
    var set = {};
    (p.folders || []).forEach(function (f) { var parts = f.split('/'); for (var i = 1; i <= parts.length; i++) set[parts.slice(0, i).join('/')] = 1; });
    Object.keys(p.files).forEach(function (f) { var parts = f.split('/'); for (var i = 1; i < parts.length; i++) set[parts.slice(0, i).join('/')] = 1; });
    return Object.keys(set).sort();
  };
  CS.uniqueName = function (p, path) {
    if (p.files[path] == null) return path;
    var dir = CS.dirname(path), base = CS.basename(path), m = /^(.*?)(\.[^.]*)?$/.exec(base), stem = m[1], ext = m[2] || '';
    for (var i = 2; i < 1000; i++) { var c = (dir ? dir + '/' : '') + stem + '-' + i + ext; if (p.files[c] == null) return c; }
    return path + '-' + Date.now();
  };

  CS.welcomeFiles = function () {
    var L = root.Langs.byId;
    return {
      'README.md': '# Welcome to Code Studio\n\nAn offline code editor that **runs your code** right on the phone.\n\n## Runs offline\n- Python 3, JavaScript, TypeScript\n- HTML / CSS / JS with live preview\n- SQL (SQLite), Lua, Markdown, JSON, YAML\n- C (built-in interpreter), Scheme, BASIC, Brainfuck, Shell\n\n## Runs online (when connected)\nJava, C++, real gcc C, Go, Rust, C#, Kotlin, Ruby, PHP, Swift, Haskell and many more.\n\n## Tips\n- Tap **Run** (or Ctrl+Enter). Programs that ask for input wait in the console below.\n- Open the **file drawer** (top left) for projects, folders, import and export.\n- The keys bar above the keyboard has symbols, Tab and cursor arrows.\n- **Search** supports regular expressions and replace-all.\n',
      'examples/hello.py': L.python.template,
      'examples/hello.js': L.javascript.template,
      'examples/hello.ts': L.typescript.template,
      'examples/hello.c': L.c.template,
      'examples/Main.java': L.java.template,
      'examples/hello.cpp': L.cpp.template,
      'examples/hello.lua': L.lua.template,
      'examples/students.sql': L.sql.template,
      'examples/hello.scm': L.scheme.template,
      'examples/hello.bas': L.basic.template,
      'examples/hello.bf': L.brainfuck.template,
      'examples/hello.sh': L.shell.template,
      'examples/data.json': L.json.template,
      'examples/config.yaml': L.yaml.template,
      'web/index.html': L.html.template,
      'web/style.css': L.css.template,
      'web/script.js': 'const btn = document.getElementById("btn");\nconst out = document.getElementById("out");\nlet clicks = 0;\nbtn.addEventListener("click", () => {\n  clicks++;\n  out.textContent = `Clicked ${clicks} time${clicks === 1 ? "" : "s"}`;\n  console.log("click", clicks);\n});\n',
      'python/guess.py': 'import random\n\nsecret = random.randint(1, 100)\ntries = 0\nprint("I am thinking of a number between 1 and 100.")\nwhile True:\n    text = input("Your guess: ")\n    if not text.strip().isdigit():\n        print("Please type a whole number.")\n        continue\n    guess = int(text)\n    tries += 1\n    if guess < secret:\n        print("Higher!")\n    elif guess > secret:\n        print("Lower!")\n    else:\n        print(f"Correct! You needed {tries} tries.")\n        break\n',
      'python/stats.py': 'from statistics import mean, median, stdev\nfrom collections import Counter\n\nscores = [72, 85, 91, 66, 85, 99, 78, 85, 60]\nprint("mean  :", round(mean(scores), 2))\nprint("median:", median(scores))\nprint("stdev :", round(stdev(scores), 2))\nprint("most common:", Counter(scores).most_common(2))\n\nfor s in sorted(scores, reverse=True)[:3]:\n    print("#" * (s // 5), s)\n',
      'python/mymath.py': '"""A small module imported by use_module.py."""\n\ndef is_prime(n: int) -> bool:\n    if n < 2:\n        return False\n    i = 2\n    while i * i <= n:\n        if n % i == 0:\n            return False\n        i += 1\n    return True\n',
      'python/use_module.py': 'from mymath import is_prime\n\nprint([n for n in range(50) if is_prime(n)])\n',
    };
  };
  CS.templateFiles = function (lang) {
    var L = root.Langs;
    if (lang.id === 'html') return { 'index.html': lang.template, 'style.css': L.byId.css.template, 'script.js': 'document.getElementById("btn").onclick = () => {\n  document.getElementById("out").textContent = "Hello from JavaScript!";\n};\n' };
    var f = {}; f[L.mainFile(lang)] = lang.template || ''; return f;
  };
})(typeof window !== 'undefined' ? window : globalThis);
