/* WoodCraft Studio - storage.
 * In the Android app, data and photos are saved by the native LocalServer in
 * the app's private files (they survive restarts and updates). In a plain
 * browser (preview / tests) IndexedDB is used instead, with the same API. */
(function (root) {
  'use strict';
  var mode = null; // 'native' | 'idb' | 'mem'
  var mem = { kv: {}, photos: {} };
  var dbp = null;

  function idb() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!root.indexedDB) { rej(new Error('no indexedDB')); return; }
      var r = root.indexedDB.open('woodcraft', 1);
      r.onupgradeneeded = function () { var d = r.result; d.createObjectStore('kv'); d.createObjectStore('photos'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function tx(store, fn) {
    return idb().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(store, 'readwrite'), s = t.objectStore(store), out = fn(s);
        t.oncomplete = function () { res(out && out.result !== undefined ? out.result : undefined); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }

  function init() {
    if (mode) return Promise.resolve(mode);
    return fetch('/api/ping', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (j) {
        if (j && j.native) return (mode = 'native');
        return idb().then(function () { return (mode = 'idb'); }, function () { return (mode = 'mem'); });
      });
  }

  var objectURLs = {};
  var Store = {
    mode: function () { return mode; },
    init: init,
    get: function (key) {
      return init().then(function () {
        if (mode === 'native') return fetch('/api/kv/' + key, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
        if (mode === 'idb') return tx('kv', function (s) { return s.get(key); }).then(function (v) { return v == null ? null : JSON.parse(v); });
        return mem.kv[key] ? JSON.parse(mem.kv[key]) : null;
      });
    },
    set: function (key, value) {
      var body = JSON.stringify(value);
      return init().then(function () {
        if (mode === 'native') return fetch('/api/kv/' + key, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: body }).then(function (r) { return r.ok; });
        if (mode === 'idb') return tx('kv', function (s) { s.put(body, key); }).then(function () { return true; });
        mem.kv[key] = body; return true;
      });
    },
    // Save an image Blob; resolves to a photo name used with url().
    savePhoto: function (blob, ext) {
      ext = ext || 'jpg';
      return init().then(function () {
        if (mode === 'native') {
          return fetch('/api/photos?ext=' + ext, { method: 'POST', headers: { 'Content-Type': blob.type || 'image/jpeg' }, body: blob })
            .then(function (r) { if (!r.ok) throw new Error('Could not save the photo (' + r.status + ')'); return r.json(); })
            .then(function (j) { return j.name; });
        }
        var name = 'p' + Date.now() + '-' + Math.floor(Math.random() * 1e5) + '.' + ext;
        if (mode === 'idb') return tx('photos', function (s) { s.put(blob, name); }).then(function () { return name; });
        mem.photos[name] = blob; return name;
      });
    },
    deletePhoto: function (name) {
      if (objectURLs[name]) { try { URL.revokeObjectURL(objectURLs[name]); } catch (e) {} delete objectURLs[name]; }
      return init().then(function () {
        if (mode === 'native') return fetch('/api/photos/' + encodeURIComponent(name), { method: 'DELETE' }).then(function () { return true; });
        if (mode === 'idb') return tx('photos', function (s) { s.delete(name); }).then(function () { return true; });
        delete mem.photos[name]; return true;
      });
    },
    // Resolve a displayable URL for a saved photo.
    url: function (name) {
      if (!name) return Promise.resolve('');
      if (mode === 'native') return Promise.resolve('/my/' + name);
      if (objectURLs[name]) return Promise.resolve(objectURLs[name]);
      var p = mode === 'idb' ? tx('photos', function (s) { return s.get(name); }) : Promise.resolve(mem.photos[name]);
      return p.then(function (b) { if (!b) return ''; return (objectURLs[name] = URL.createObjectURL(b)); });
    },
    // Synchronous URL when already known (native, or cached object URL).
    urlSync: function (name) { return mode === 'native' ? '/my/' + name : (objectURLs[name] || ''); }
  };

  // Resize a picked image File to at most maxSide pixels as a JPEG Blob.
  Store.prepareImage = function (file, maxSide) {
    maxSide = maxSide || 1600;
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, maxSide / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? res({ blob: b, w: c.width, h: c.height }) : rej(new Error('Could not read the image')); }, 'image/jpeg', 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('This file is not an image the phone can read')); };
      img.src = url;
    });
  };
  Store.dataURLToBlob = function (d) {
    var parts = d.split(','), bin = atob(parts[1]), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg' });
  };

  root.WoodStore = Store;
})(typeof window !== 'undefined' ? window : this);
