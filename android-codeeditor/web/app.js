/* Code Studio - main UI: editor, tabs, projects and files, find/replace, keys bar, run, settings, updates. */
(function () {
  'use strict';
  var CS = window.CS, R = CS.Runner, Langs = window.Langs, ic = window.Icons.I, esc = CS.esc;
  var APP_VERSION = '1.1';
  var UPD_API = 'https://api.github.com/repos/lifeemotorola/APK-Maker/releases/tags/apk-downloads';

  var THEMES = [
    { id: 'material-darker', name: 'Material Darker', dark: true, bg: '#212121', bar: '#181818', fg: '#eeffff', acc: '#82aaff' },
    { id: 'dracula', name: 'Dracula', dark: true, bg: '#282a36', bar: '#1f2029', fg: '#f8f8f2', acc: '#bd93f9' },
    { id: 'monokai', name: 'Monokai', dark: true, bg: '#272822', bar: '#1e1f1a', fg: '#f8f8f2', acc: '#a6e22e' },
    { id: 'nord', name: 'Nord', dark: true, bg: '#2e3440', bar: '#262b35', fg: '#d8dee9', acc: '#88c0d0' },
    { id: 'material-palenight', name: 'Palenight', dark: true, bg: '#292d3e', bar: '#222534', fg: '#a6accd', acc: '#c792ea' },
    { id: 'oceanic-next', name: 'Oceanic Next', dark: true, bg: '#304148', bar: '#27363c', fg: '#f8f8f2', acc: '#5fb3b3' },
    { id: 'gruvbox-dark', name: 'Gruvbox', dark: true, bg: '#282828', bar: '#1d2021', fg: '#ebdbb2', acc: '#fabd2f' },
    { id: 'ayu-dark', name: 'Ayu Dark', dark: true, bg: '#0a0e14', bar: '#06090d', fg: '#b3b1ad', acc: '#ffb454' },
    { id: 'darcula', name: 'Darcula', dark: true, bg: '#2b2b2b', bar: '#232323', fg: '#a9b7c6', acc: '#cc7832' },
    { id: 'tomorrow-night-eighties', name: 'Eighties', dark: true, bg: '#000000', bar: '#111111', fg: '#cccccc', acc: '#f99157' },
    { id: 'solarized dark', name: 'Solarized Dark', dark: true, bg: '#002b36', bar: '#00222b', fg: '#93a1a1', acc: '#b58900' },
    { id: 'solarized light', name: 'Solarized Light', dark: false, bg: '#fdf6e3', bar: '#eee8d5', fg: '#586e75', acc: '#268bd2' },
    { id: 'idea', name: 'IntelliJ Light', dark: false, bg: '#ffffff', bar: '#f2f3f5', fg: '#1f2328', acc: '#2f6fde' },
    { id: 'eclipse', name: 'Eclipse', dark: false, bg: '#ffffff', bar: '#eef0f3', fg: '#1f2328', acc: '#7f0055' },
    { id: 'base16-light', name: 'Base16 Light', dark: false, bg: '#f5f5f5', bar: '#e8e8e8', fg: '#202020', acc: '#6a9fb5' },
    { id: 'duotone-light', name: 'Duotone Light', dark: false, bg: '#faf8f5', bar: '#efebe4', fg: '#2d2006', acc: '#b29762' },
    { id: 'default', name: 'Classic', dark: false, bg: '#ffffff', bar: '#f0f2f5', fg: '#1f2328', acc: '#3b82f6' },
  ];
  var DEFAULTS = {
    theme: 'material-darker', fontSize: 14, tabSize: 4, softTabs: true, wrap: false, lineNumbers: true, autoClose: true,
    autoHint: true, keysBar: 'auto', activeLine: true, clearOnRun: true, sublime: true, livePreview: true, panelRatio: 0.42,
    engines: {}, compilers: {}, stdin: {}, fold: true,
    sigHelp: true, tabExpand: true, autoParens: true, recent: {},
  };

  var S = { settings: null, index: [], project: null };
  var cm = null, docs = {}, saveTimer = null, dirty = false;
  var $ = function (id) { return document.getElementById(id); };
  var hasAndroid = function () { return !!(window.Android && window.Android.saveFile); };

  /* ================================================================ boot */
  function boot() {
    paintStaticIcons();
    Promise.all([CS.kvGet('settings'), CS.kvGet('index'), CS.kvGet('current')]).then(function (r) {
      S.settings = Object.assign({}, DEFAULTS, r[0] || {});
      ['engines', 'compilers', 'stdin', 'recent'].forEach(function (k) { S.settings[k] = Object.assign({}, DEFAULTS[k], (r[0] || {})[k] || {}); });
      S.index = Array.isArray(r[1]) ? r[1] : [];
      var cur = r[2];
      var first = !S.index.length;
      var p = first ? Promise.resolve(null) : CS.kvGet('proj:' + (cur && S.index.some(function (x) { return x.id === cur; }) ? cur : S.index[0].id));
      return p.then(function (proj) {
        if (!proj) {
          proj = CS.newProject('Welcome', CS.welcomeFiles(), ['examples', 'web', 'python']);
          proj.open = ['README.md', 'examples/hello.py'];
          proj.active = 'examples/hello.py';
          proj.expanded = { examples: true };
          S.index = [{ id: proj.id, name: proj.name, updated: proj.updated }];
        }
        S.project = proj;
        initEditor();
        applySettings();
        openProject(proj);
        bindUI();
        saveIndex();
        R.checkIO();
        Upd.init();
        checkIncoming();
        if (first) setTimeout(function () { toast('Welcome! Tap Run to try the Python example.', 'play'); }, 600);
      });
    }).catch(function (e) { document.body.insertAdjacentHTML('beforeend', '<pre style="color:#f66;padding:16px">Startup failed: ' + esc(e && e.stack || e) + '</pre>'); });
  }

  function paintStaticIcons() {
    var set = function (id, name) { var el = $(id); if (el) el.insertAdjacentHTML('afterbegin', ic(name)); };
    set('bDrawer', 'menu'); set('bUndo', 'undo'); set('bRedo', 'redo'); set('bFind', 'search'); set('bMore', 'more');
    set('pClear', 'trash'); set('pCopy', 'copy'); set('pMax', 'maximize'); set('pClose', 'x');
    set('cSend', 'arrowR'); set('fPrev', 'chevU'); set('fNext', 'chevD'); set('fClose', 'x');
    set('fRe', 'regex'); set('fCase', 'caseSens'); set('fWord', 'word'); set('fToggle', 'replace');
    set('prRefresh', 'refresh'); set('ptCon', 'terminal'); set('ptPrev', 'eye');
  }

  /* ============================================================== editor */
  function theme() { var t = S.settings.theme; return THEMES.filter(function (x) { return x.id === t; })[0] || THEMES[0]; }
  function initEditor() {
    cm = CodeMirror($('editor'), {
      value: '', lineNumbers: true, matchBrackets: true, autoCloseBrackets: true, autoCloseTags: true,
      styleActiveLine: true, foldGutter: true, gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'],
      highlightSelectionMatches: { minChars: 2, showToken: false, annotateScrollbar: false },
      inputStyle: 'contenteditable', spellcheck: false, autocorrect: false, autocapitalize: false,
      viewportMargin: 20, dragDrop: false, cursorScrollMargin: 40,
      extraKeys: {
        'Ctrl-Enter': function () { run(); }, 'Cmd-Enter': function () { run(); },
        'Ctrl-S': function () { saveNow(); toast('Saved', 'check'); }, 'Cmd-S': function () { saveNow(); toast('Saved', 'check'); },
        'Ctrl-F': function () { openFind(false); }, 'Cmd-F': function () { openFind(false); },
        'Ctrl-H': function () { openFind(true); }, 'Cmd-Alt-F': function () { openFind(true); },
        'Ctrl-Space': function () { hint(true); },
        'Ctrl-/': 'toggleComment', 'Cmd-/': 'toggleComment',
        'Ctrl-G': function () { gotoLine(); }, 'Cmd-L': function () { gotoLine(); },
        'Shift-Alt-F': function () { formatDoc(); },
        'Tab': function (c) { tabKey(c); },
        'Shift-Tab': function (c) { if (snip) snipGo(snip.idx - 1); else c.indentSelection('subtract'); },
        'Esc': function () { if (snip) { endSnippet(); return; } hideSig(); if (!$('find').hidden) closeFind(); },
      },
    });
    cm.on('cursorActivity', CS.debounce(updateStatus, 60));
    cm.on('cursorActivity', function () { snipCheck(); sigSoon(); });
    cm.on('changes', function (c, chs) {
      markDirty(); if (findState.open) findRefresh();
      if (snip && !chs.every(function (x) { return x.origin === '+snipmirror'; })) snipSyncMirrors();
      updateTplBar();
    });
    cm.on('inputRead', function (c, ch) {
      var t = ch.text.join('');
      if (t === '(' || t === ',') sigSoon();
      if (!S.settings.autoHint || c.state.completionActive) return;
      if (/^[A-Za-z_$.:>@]$/.test(t)) hint(false);
    });
    cm.on('blur', function () { setTimeout(function () { if (!cm.hasFocus()) hideSig(); }, 150); });
    cm.on('focus', function () { keysVisible(true); });
    cm.on('blur', function () { setTimeout(function () { if (!cm.hasFocus() && !keysTouch) keysVisible(false); }, 200); });
  }
  function applySettings() {
    var s = S.settings, t = theme();
    cm.setOption('theme', t.id);
    cm.setOption('lineNumbers', !!s.lineNumbers);
    cm.setOption('tabSize', s.tabSize);
    cm.setOption('indentUnit', s.tabSize);
    cm.setOption('indentWithTabs', !s.softTabs);
    cm.setOption('lineWrapping', !!s.wrap);
    cm.setOption('autoCloseBrackets', !!s.autoClose);
    cm.setOption('autoCloseTags', !!s.autoClose);
    cm.setOption('styleActiveLine', !!s.activeLine);
    cm.setOption('keyMap', s.sublime ? 'sublime' : 'default');
    cm.setOption('foldGutter', !!s.fold);
    cm.setOption('gutters', s.fold ? ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'] : ['CodeMirror-linenumbers']);
    var root = document.documentElement.style;
    root.setProperty('--ed-bg', t.bg); root.setProperty('--bar', t.bar); root.setProperty('--fg', t.fg); root.setProperty('--acc', t.acc);
    root.setProperty('--fs', s.fontSize + 'px');
    document.documentElement.setAttribute('data-ui', t.dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.setAttribute('content', t.bar);
    $('editor').style.fontSize = s.fontSize + 'px';
    cm.refresh();
    layoutPanel();
    keysVisible(cm.hasFocus());
  }
  function saveSettings() { CS.kvSet('settings', S.settings); }

  function modeFor(path) { var l = Langs.forFile(path); return l.mode; }
  function getDoc(path) {
    if (!docs[path]) {
      var d = CodeMirror.Doc(S.project.files[path] == null ? '' : S.project.files[path], modeFor(path));
      docs[path] = d;
    }
    return docs[path];
  }
  function flushDocs() {
    Object.keys(docs).forEach(function (p) { if (S.project.files[p] != null) S.project.files[p] = docs[p].getValue(); });
  }
  function markDirty() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 900);
    renderTabsDirty();
    if (S.settings.livePreview && panel.open && panel.tab === 'preview' && panel.previewOf) schedulePreview();
  }
  function saveNow() {
    clearTimeout(saveTimer);
    if (!S.project) return Promise.resolve();
    flushDocs();
    var p = S.project;
    if (cm && p.active) p.cursors[p.active] = cm.getCursor();
    p.updated = Date.now();
    dirty = false;
    renderTabsDirty();
    var ent = S.index.filter(function (x) { return x.id === p.id; })[0];
    if (ent) { ent.updated = p.updated; ent.name = p.name; ent.files = Object.keys(p.files).length; }
    return Promise.all([CS.kvSet('proj:' + p.id, p), saveIndex(), CS.kvSet('current', p.id)]);
  }
  function saveIndex() { return CS.kvSet('index', S.index); }
  window.__flushSave = function () { saveNow(); saveSettings(); return true; };
  window.addEventListener('beforeunload', function () { saveNow(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveNow(); });

  /* ============================================================ projects */
  function openProject(p) {
    docs = {};
    S.project = p;
    p.cursors = p.cursors || {}; p.folders = p.folders || []; p.expanded = p.expanded || {};
    p.open = (p.open || []).filter(function (f) { return p.files[f] != null; });
    if (p.active && p.files[p.active] == null) p.active = null;
    if (!p.active && p.open.length) p.active = p.open[0];
    if (!p.active) { var k = Object.keys(p.files); if (k.length) { p.active = k[0]; p.open = [k[0]]; } }
    CS.kvSet('current', p.id);
    if (p.active) openFile(p.active, true); else showEmpty();
    renderDrawer();
    renderTabs();
  }
  function switchProject(id) {
    saveNow().then(function () { return CS.kvGet('proj:' + id); }).then(function (p) {
      if (!p) { toast('Could not open that project', 'alert'); return; }
      R.stop(true);
      openProject(p); closeDrawer(); closeSheet();
      toast('Opened ' + p.name, 'folderOpen');
    });
  }
  function createProject(name, files, folders) {
    var p = CS.newProject(name, files, folders);
    S.index.unshift({ id: p.id, name: p.name, updated: p.updated, files: Object.keys(files).length });
    return saveNow().then(function () { return CS.kvSet('proj:' + p.id, p); }).then(function () { openProject(p); saveIndex(); closeDrawer(); closeSheet(); toast('Project "' + name + '" created', 'check'); });
  }
  function deleteProject(id) {
    var ent = S.index.filter(function (x) { return x.id === id; })[0];
    if (!ent) return;
    confirmBox('Delete project "' + ent.name + '"?', 'All of its files are removed from this phone. Export it first if you want a copy.', 'Delete', true).then(function (ok) {
      if (!ok) return;
      S.index = S.index.filter(function (x) { return x.id !== id; });
      CS.kvDel('proj:' + id);
      saveIndex();
      if (S.project.id === id) {
        if (S.index.length) switchProject(S.index[0].id);
        else createProject('My Project', { 'main.py': Langs.byId.python.template });
      } else renderProjectSheet();
      toast('Project deleted', 'trash');
    });
  }

  /* =============================================================== files */
  function openFile(path, quiet) {
    var p = S.project;
    if (p.files[path] == null) return;
    if (cm.getDoc() && p.active && docs[p.active] === cm.getDoc()) p.cursors[p.active] = cm.getCursor();
    if (p.open.indexOf(path) < 0) p.open.push(path);
    p.active = path;
    $('empty').hidden = true; $('editor').hidden = false;
    var d = getDoc(path);
    endSnippet(); hideSig();
    cm.swapDoc(d);
    updateTplBar();
    var c = p.cursors[path];
    if (c && !d.__restored) { d.__restored = true; try { cm.setCursor(c); cm.scrollIntoView(null, 120); } catch (e) { /* ignore */ } }
    renderTabs(); updateTitle(); updateStatus(); updateRunButton();
    if (!quiet) { markDirty(); }
    if (findState.open) findRefresh();
    var tabEl = document.querySelector('.tab.on'); if (tabEl && tabEl.scrollIntoView) tabEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (Langs.forFile(path).runner === 'python') R.preloadPython();
  }
  function closeFile(path) {
    var p = S.project, i = p.open.indexOf(path);
    if (i < 0) return;
    p.open.splice(i, 1);
    if (p.active === path) {
      var next = p.open[i] || p.open[i - 1];
      if (next) openFile(next, true); else { p.active = null; showEmpty(); }
    }
    renderTabs(); markDirty();
  }
  function showEmpty() {
    $('editor').hidden = true;
    var e = $('empty'); e.hidden = false;
    e.innerHTML = '<div class="emptyin">' + ic('fileCode', 'big') + '<h2>No file open</h2><p>Create a file or pick one from the project.</p>' +
      '<div class="row"><button class="btn acc" id="eNew">' + ic('filePlus') + 'New file</button><button class="btn" id="eOpen">' + ic('folderOpen') + 'Browse files</button></div></div>';
    $('eNew').onclick = function () { newFileDialog(''); };
    $('eOpen').onclick = openDrawer;
    endSnippet(); hideSig(); updateTplBar();
    updateTitle(); updateStatus(); renderTabs(); updateRunButton();
  }
  function addFile(path, content, open) {
    var p = S.project;
    path = CS.uniqueName(p, CS.normPath(path));
    p.files[path] = content == null ? '' : content;
    var dir = CS.dirname(path); if (dir) p.expanded[dir] = true;
    if (open !== false) openFile(path);
    renderDrawer(); markDirty();
    return path;
  }
  function renamePath(oldPath, newPath, isFolder) {
    var p = S.project;
    newPath = CS.normPath(newPath);
    if (!CS.validName(newPath)) { toast('Invalid name', 'alert'); return false; }
    if (oldPath === newPath) return true;
    var moves = [];
    if (isFolder) {
      Object.keys(p.files).forEach(function (f) { if (f.indexOf(oldPath + '/') === 0) moves.push([f, newPath + f.slice(oldPath.length)]); });
      p.folders = p.folders.map(function (f) { return f === oldPath || f.indexOf(oldPath + '/') === 0 ? newPath + f.slice(oldPath.length) : f; });
      if (p.folders.indexOf(newPath) < 0) p.folders.push(newPath);
    } else {
      if (p.files[newPath] != null) { toast('A file with that name already exists', 'alert'); return false; }
      moves.push([oldPath, newPath]);
    }
    if (moves.some(function (m) { return p.files[m[1]] != null && moves.every(function (x) { return x[0] !== m[1]; }); })) { toast('That would overwrite an existing file', 'alert'); return false; }
    flushDocs();
    var langChanged = [];
    moves.forEach(function (m) {
      p.files[m[1]] = p.files[m[0]]; delete p.files[m[0]];
      if (docs[m[0]]) { docs[m[1]] = docs[m[0]]; delete docs[m[0]]; if (modeFor(m[0]) !== modeFor(m[1])) langChanged.push(m[1]); }
      var oi = p.open.indexOf(m[0]); if (oi >= 0) p.open[oi] = m[1];
      if (p.active === m[0]) p.active = m[1];
      if (p.cursors[m[0]]) { p.cursors[m[1]] = p.cursors[m[0]]; delete p.cursors[m[0]]; }
    });
    langChanged.forEach(function (f) { if (docs[f] === cm.getDoc()) cm.setOption('mode', modeFor(f)); else delete docs[f]; });
    renderTabs(); renderDrawer(); updateTitle(); updateStatus(); updateRunButton(); markDirty();
    return true;
  }
  function deletePath(path, isFolder) {
    var p = S.project;
    var list = isFolder ? Object.keys(p.files).filter(function (f) { return f.indexOf(path + '/') === 0; }) : [path];
    confirmBox('Delete ' + (isFolder ? 'folder' : 'file') + ' "' + CS.basename(path) + '"?', isFolder ? list.length + ' file(s) inside will be deleted.' : 'This cannot be undone.', 'Delete', true).then(function (ok) {
      if (!ok) return;
      list.forEach(function (f) { delete p.files[f]; delete docs[f]; delete p.cursors[f]; var i = p.open.indexOf(f); if (i >= 0) p.open.splice(i, 1); });
      if (isFolder) p.folders = p.folders.filter(function (f) { return f !== path && f.indexOf(path + '/') !== 0; });
      if (list.indexOf(p.active) >= 0) { p.active = p.open[0] || null; if (p.active) openFile(p.active, true); else showEmpty(); }
      renderTabs(); renderDrawer(); markDirty();
      toast('Deleted', 'trash');
    });
  }

  /* ================================================================ tabs */
  function renderTabs() {
    var p = S.project, el = $('tabs');
    var html = p.open.map(function (f) {
      var l = Langs.forFile(f);
      var same = p.open.filter(function (g) { return CS.basename(g) === CS.basename(f); }).length > 1;
      return '<div class="tab' + (f === p.active ? ' on' : '') + '" data-f="' + esc(f) + '" title="' + esc(f) + '"><i class="dot" style="background:' + l.color + '"></i><span class="tn">' + esc(CS.basename(f)) + (same ? '<small>' + esc(CS.dirname(f) || '/') + '</small>' : '') + '</span><button class="tx" data-x="' + esc(f) + '" aria-label="Close tab">' + ic('x') + '</button></div>';
    }).join('');
    el.innerHTML = html + '<button class="tab add" id="tabAdd" aria-label="New file">' + ic('plus') + '</button>';
    renderTabsDirty();
  }
  function renderTabsDirty() {
    var on = document.querySelector('.tab.on');
    document.querySelectorAll('.tab.dirty').forEach(function (t) { t.classList.remove('dirty'); });
    if (dirty && on) on.classList.add('dirty');
  }
  function updateTitle() {
    var p = S.project;
    $('tFile').textContent = p.active ? CS.basename(p.active) : 'Code Studio';
    $('tProj').textContent = p.name + (p.active && CS.dirname(p.active) ? ' / ' + CS.dirname(p.active) : '');
    document.title = (p.active ? CS.basename(p.active) + ' - ' : '') + 'Code Studio';
  }
  function updateStatus() {
    var p = S.project, el = $('status');
    if (!p.active) { el.innerHTML = '<span>' + esc(p.name) + '</span>'; return; }
    var l = Langs.forFile(p.active), c = cm.getCursor(), sel = cm.getSelection();
    var eng = engineOf(l);
    el.innerHTML = '<button class="sb" id="sbPos">Ln ' + (c.line + 1) + ', Col ' + (c.ch + 1) + (sel ? ' (' + sel.length + ' sel)' : '') + '</button>' +
      '<button class="sb" id="sbLang"><i class="dot" style="background:' + l.color + '"></i>' + esc(l.name) + '</button>' +
      '<button class="sb" id="sbEng">' + (eng === 'online' ? ic('cloud') + 'online' : eng === 'offline' ? ic('cpu') + 'offline' : eng === 'preview' ? ic('eye') + 'preview' : ic('info') + 'no runner') + '</button>' +
      '<button class="sb" id="sbTab">' + (S.settings.softTabs ? 'Spaces' : 'Tabs') + ': ' + S.settings.tabSize + '</button>' +
      '<span class="sp"></span><button class="sb" id="sbCon">' + ic('terminal') + '</button>';
    $('sbPos').onclick = gotoLine;
    $('sbLang').onclick = function () { engineSheet(l); };
    $('sbEng').onclick = function () { engineSheet(l); };
    $('sbTab').onclick = function () { S.settings.tabSize = S.settings.tabSize === 4 ? 2 : S.settings.tabSize === 2 ? 8 : 4; applySettings(); saveSettings(); updateStatus(); toast('Indent: ' + S.settings.tabSize + ' ' + (S.settings.softTabs ? 'spaces' : 'tab width'), 'indent'); };
    $('sbCon').onclick = function () { panel.open && panel.tab === 'console' ? hidePanel() : showPanel('console'); };
  }
  function engineOf(l) {
    if (l.runner === 'html' || l.runner === 'md') return 'preview';
    if (l.runner === 'json' || l.runner === 'yaml') return 'offline';
    var e = S.settings.engines[l.id];
    if (l.runner && e !== 'online') return 'offline';
    if (l.online.length) return 'online';
    return 'none';
  }

  /* ============================================================== drawer */
  function openDrawer() { renderDrawer(); $('drawer').classList.add('open'); cm.getInputField().blur(); }
  function closeDrawer() { $('drawer').classList.remove('open'); }
  function renderDrawer() {
    var p = S.project;
    var folders = CS.projectFolders(p);
    var files = Object.keys(p.files).sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; });
    function children(dir) {
      var pre = dir ? dir + '/' : '';
      var subs = folders.filter(function (f) { return f.indexOf(pre) === 0 && f !== dir && f.slice(pre.length).indexOf('/') < 0; });
      var fl = files.filter(function (f) { return f.indexOf(pre) === 0 && f.slice(pre.length).indexOf('/') < 0; });
      return { subs: subs, files: fl };
    }
    function tree(dir, depth) {
      var ch = children(dir), h = '';
      ch.subs.forEach(function (f) {
        var open = !!p.expanded[f];
        h += '<div class="row fold" data-d="' + esc(f) + '" style="padding-left:' + (10 + depth * 16) + 'px">' + ic(open ? 'chevD' : 'chevR', 'chev') + ic(open ? 'folderOpen' : 'folder', 'fic') + '<span class="rn">' + esc(CS.basename(f)) + '</span><button class="rm" data-md="' + esc(f) + '" aria-label="Folder actions">' + ic('more') + '</button></div>';
        if (open) h += tree(f, depth + 1);
      });
      ch.files.forEach(function (f) {
        var l = Langs.forFile(f);
        h += '<div class="row file' + (f === p.active ? ' on' : '') + '" data-f="' + esc(f) + '" style="padding-left:' + (28 + depth * 16) + 'px"><i class="dot" style="background:' + l.color + '"></i><span class="rn">' + esc(CS.basename(f)) + '</span><span class="rs">' + CS.fmtBytes((p.files[f] || '').length) + '</span><button class="rm" data-mf="' + esc(f) + '" aria-label="File actions">' + ic('more') + '</button></div>';
      });
      return h;
    }
    $('dpanel').innerHTML =
      '<div class="dhead"><button class="projbtn" id="dProj">' + ic('layers') + '<span><b>' + esc(p.name) + '</b><small>' + files.length + ' files, ' + S.index.length + ' project' + (S.index.length === 1 ? '' : 's') + '</small></span>' + ic('chevD') + '</button>' +
      '<button class="ib" id="dClose" aria-label="Close">' + ic('x') + '</button></div>' +
      '<div class="dtools"><button class="dt" id="dNewF">' + ic('filePlus') + '<span>File</span></button><button class="dt" id="dNewD">' + ic('folderPlus') + '<span>Folder</span></button><button class="dt" id="dImp">' + ic('upload') + '<span>Import</span></button><button class="dt" id="dZip">' + ic('zip') + '<span>Export</span></button></div>' +
      '<div class="dtree" id="dtree">' + (files.length || folders.length ? tree('', 0) : '<p class="muted pad">This project is empty. Create a file to start.</p>') + '</div>' +
      '<div class="dfoot"><button class="dt wide" id="dSet">' + ic('settings') + '<span>Settings</span></button><button class="dt wide" id="dHelp">' + ic('book') + '<span>Help</span></button></div>';
    $('dClose').onclick = closeDrawer;
    $('dProj').onclick = projectSheet;
    $('dNewF').onclick = function () { newFileDialog(''); };
    $('dNewD').onclick = function () { newFolderDialog(''); };
    $('dImp').onclick = importFiles;
    $('dZip').onclick = exportProject;
    $('dSet').onclick = function () { closeDrawer(); settingsSheet(); };
    $('dHelp').onclick = function () { closeDrawer(); helpSheet(); };
    $('dtree').onclick = function (e) {
      var mf = e.target.closest('[data-mf]'), md = e.target.closest('[data-md]');
      if (mf) { e.stopPropagation(); fileMenu(mf.getAttribute('data-mf')); return; }
      if (md) { e.stopPropagation(); folderMenu(md.getAttribute('data-md')); return; }
      var r = e.target.closest('.row'); if (!r) return;
      if (r.hasAttribute('data-d')) { var d = r.getAttribute('data-d'); p.expanded[d] = !p.expanded[d]; renderDrawer(); markDirty(); return; }
      if (r.hasAttribute('data-f')) { openFile(r.getAttribute('data-f')); closeDrawer(); }
    };
  }

  /* ============================================================== sheets */
  var sheetStack = 0;
  function openSheet(html, cls) {
    var w = $('sheetwrap'), s = $('sheet');
    s.className = 'sheet' + (cls ? ' ' + cls : '');
    s.innerHTML = html;
    w.hidden = false;
    sheetStack = 1;
    requestAnimationFrame(function () { w.classList.add('show'); });
    var x = s.querySelector('[data-close]');
    if (x) x.onclick = closeSheet;
    return s;
  }
  function closeSheet() {
    var w = $('sheetwrap');
    if (w.hidden) return;
    w.classList.remove('show');
    sheetStack = 0;
    if (window.__sheetResolve) { var r = window.__sheetResolve; window.__sheetResolve = null; r(null); }
    setTimeout(function () { if (!sheetStack) { w.hidden = true; $('sheet').innerHTML = ''; } }, 180);
  }
  function sheetHead(title, iconName) { return '<div class="shead"><div class="stitle">' + (iconName ? ic(iconName) : '') + '<span>' + esc(title) + '</span></div><button class="ib" data-close aria-label="Close">' + ic('x') + '</button></div>'; }
  function menuSheet(title, items) {
    var s = openSheet(sheetHead(title) + '<div class="menu">' + items.map(function (it, i) {
      if (it.sep) return '<div class="msep">' + esc(it.sep) + '</div>';
      return '<button class="mi' + (it.danger ? ' danger' : '') + '" data-i="' + i + '"' + (it.disabled ? ' disabled' : '') + '>' + ic(it.icon || 'chevR') + '<span class="ml"><b>' + esc(it.label) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</span>' + (it.kbd ? '<kbd>' + esc(it.kbd) + '</kbd>' : '') + '</button>';
    }).join('') + '</div>');
    s.querySelector('.menu').onclick = function (e) {
      var b = e.target.closest('[data-i]'); if (!b) return;
      var it = items[+b.getAttribute('data-i')];
      if (!it.keep) closeSheet();
      setTimeout(function () { it.action(); }, it.keep ? 0 : 60);
    };
  }
  function promptBox(title, label, value, okText, opts) {
    opts = opts || {};
    return new Promise(function (res) {
      var s = openSheet(sheetHead(title) + '<form class="form" id="pf"><label class="lbl">' + esc(label) + '</label><input class="inp" id="pv" value="' + esc(value || '') + '" autocomplete="off" autocapitalize="off" spellcheck="false"' + (opts.numeric ? ' inputmode="numeric"' : '') + '>' + (opts.extra || '') +
        '<div class="row end"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn acc">' + esc(okText || 'OK') + '</button></div></form>');
      window.__sheetResolve = res;
      var inp = s.querySelector('#pv');
      setTimeout(function () { inp.focus(); var v = inp.value, dot = opts.selectStem ? v.lastIndexOf('.') : -1; var slash = v.lastIndexOf('/') + 1; inp.setSelectionRange(opts.selectStem ? slash : 0, dot > slash ? dot : v.length); }, 120);
      s.querySelector('[data-close]').onclick = function () { closeSheet(); };
      if (opts.bind) opts.bind(s, inp);
      s.querySelector('#pf').onsubmit = function (e) { e.preventDefault(); var v = inp.value; window.__sheetResolve = null; closeSheet(); res(v); };
    });
  }
  function confirmBox(title, text, okText, danger) {
    return new Promise(function (res) {
      var s = openSheet(sheetHead(title, danger ? 'alert' : 'info') + '<p class="ptext">' + esc(text) + '</p><div class="row end"><button class="btn" id="cbNo">Cancel</button><button class="btn ' + (danger ? 'danger' : 'acc') + '" id="cbOk">' + esc(okText || 'OK') + '</button></div>');
      window.__sheetResolve = function () { res(false); };
      s.querySelector('#cbNo').onclick = function () { closeSheet(); };
      s.querySelector('#cbOk').onclick = function () { window.__sheetResolve = null; closeSheet(); res(true); };
    });
  }

  /* ---------------------------------------------------- file dialogs */
  function newFileDialog(dir) {
    var quick = ['python', 'javascript', 'html', 'c', 'java', 'cpp', 'typescript', 'sql', 'lua', 'markdown', 'json', 'shell', 'go', 'rust', 'kotlin', 'csharp', 'scheme', 'basic'];
    var chips = '<div class="lbl" style="margin-top:12px">Quick start with a template</div><div class="chips">' + quick.map(function (id) { var l = Langs.byId[id]; return '<button type="button" class="chip" data-l="' + id + '"><i class="dot" style="background:' + l.color + '"></i>' + esc(l.name) + '</button>'; }).join('') + '</div>' +
      '<label class="check"><input type="checkbox" id="pTpl" checked> Fill new file with a starter template</label>';
    promptBox('New file', 'File name (use / for folders, e.g. src/app.py)', (dir ? dir + '/' : '') + 'untitled.py', 'Create', {
      extra: chips, selectStem: true,
      bind: function (s, inp) {
        s.querySelector('.chips').onclick = function (e) {
          var b = e.target.closest('[data-l]'); if (!b) return;
          var l = Langs.byId[b.getAttribute('data-l')];
          var v = inp.value, d = CS.dirname(v), base = CS.basename(v).replace(/\.[^.]*$/, '') || 'untitled';
          var name = l.id === 'java' ? 'Main.java' : base + '.' + l.exts[0];
          inp.value = (d ? d + '/' : '') + name; inp.focus();
          var st = inp.value.lastIndexOf('/') + 1, dot = inp.value.lastIndexOf('.');
          inp.setSelectionRange(st, dot > st ? dot : inp.value.length);
        };
        window.__tplChk = s.querySelector('#pTpl');
      }
    }).then(function (name) {
      if (name == null) return;
      name = CS.normPath(name);
      if (!CS.validName(name)) { toast('Invalid file name', 'alert'); return; }
      var useTpl = window.__tplChk ? window.__tplChk.checked : true;
      var l = Langs.forFile(name);
      addFile(name, useTpl ? (l.template || '') : '');
      closeDrawer();
    });
  }
  function newFolderDialog(dir) {
    promptBox('New folder', 'Folder name', (dir ? dir + '/' : '') + 'folder', 'Create', { selectStem: false }).then(function (name) {
      if (name == null) return;
      name = CS.normPath(name);
      if (!CS.validName(name)) { toast('Invalid folder name', 'alert'); return; }
      var p = S.project;
      if (p.folders.indexOf(name) < 0) p.folders.push(name);
      p.expanded[name] = true; var d = CS.dirname(name); if (d) p.expanded[d] = true;
      renderDrawer(); markDirty();
    });
  }
  function fileMenu(f) {
    var l = Langs.forFile(f);
    menuSheet(CS.basename(f), [
      { icon: 'file', label: 'Open', action: function () { openFile(f); closeDrawer(); } },
      { icon: 'play', label: 'Run', sub: l.name, disabled: engineOf(l) === 'none', action: function () { openFile(f); closeDrawer(); run(); } },
      { icon: 'edit', label: 'Rename or move', action: function () { promptBox('Rename', 'New path', f, 'Rename', { selectStem: true }).then(function (n) { if (n != null) renamePath(f, n, false); }); } },
      { icon: 'duplicate', label: 'Duplicate', action: function () { flushDocs(); addFile(f, S.project.files[f], false); toast('Duplicated', 'duplicate'); } },
      { icon: 'download', label: 'Save to device', sub: 'Export this file', action: function () { flushDocs(); exportFile(CS.basename(f), S.project.files[f]); } },
      { icon: 'share', label: 'Share', action: function () { flushDocs(); shareText(CS.basename(f), S.project.files[f]); } },
      { icon: 'copy', label: 'Copy contents', action: function () { flushDocs(); copyText(S.project.files[f]); } },
      { icon: 'trash', label: 'Delete', danger: true, action: function () { deletePath(f, false); } },
    ]);
  }
  function folderMenu(d) {
    menuSheet(d, [
      { icon: 'filePlus', label: 'New file here', action: function () { newFileDialog(d); } },
      { icon: 'folderPlus', label: 'New subfolder', action: function () { newFolderDialog(d); } },
      { icon: 'edit', label: 'Rename folder', action: function () { promptBox('Rename folder', 'New path', d, 'Rename').then(function (n) { if (n != null) renamePath(d, n, true); }); } },
      { icon: 'zip', label: 'Export folder as zip', action: function () { flushDocs(); var files = {}; Object.keys(S.project.files).forEach(function (f) { if (f.indexOf(d + '/') === 0) files[f.slice(d.length + 1)] = S.project.files[f]; }); exportBytes(CS.basename(d) + '.zip', 'application/zip', CS.zip(files, CS.basename(d))); } },
      { icon: 'trash', label: 'Delete folder', danger: true, action: function () { deletePath(d, true); } },
    ]);
  }
  function projectSheet() { renderProjectSheet(); }
  function renderProjectSheet() {
    var cur = S.project.id;
    var list = S.index.slice().sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); });
    var s = openSheet(sheetHead('Projects', 'layers') +
      '<div class="plist">' + list.map(function (e) {
        return '<div class="prow' + (e.id === cur ? ' on' : '') + '" data-id="' + e.id + '">' + ic(e.id === cur ? 'folderOpen' : 'folder') + '<span class="ml"><b>' + esc(e.name) + '</b><small>' + (e.files != null ? e.files + ' files, ' : '') + 'edited ' + new Date(e.updated || Date.now()).toLocaleString() + '</small></span>' +
          '<button class="ib sm" data-ren="' + e.id + '" aria-label="Rename">' + ic('edit') + '</button><button class="ib sm" data-del="' + e.id + '" aria-label="Delete">' + ic('trash') + '</button></div>';
      }).join('') + '</div>' +
      '<div class="lbl">New project from a template</div><div class="chips" id="tplChips">' + ['python', 'javascript', 'html', 'c', 'cpp', 'java', 'typescript', 'sql', 'lua', 'go', 'rust', 'kotlin', 'csharp', 'shell', 'markdown', 'scheme', 'basic'].map(function (id) { var l = Langs.byId[id]; return '<button class="chip" data-l="' + id + '"><i class="dot" style="background:' + l.color + '"></i>' + esc(l.name) + '</button>'; }).join('') +
      '<button class="chip" data-l="empty">' + ic('folder') + 'Empty</button><button class="chip" data-l="welcome">' + ic('star') + 'Examples</button></div>' +
      '<div class="row"><button class="btn" id="pDup">' + ic('duplicate') + 'Duplicate current</button><button class="btn" id="pImpZip">' + ic('zip') + 'Import zip</button></div>');
    s.querySelector('.plist').onclick = function (e) {
      var ren = e.target.closest('[data-ren]'), del = e.target.closest('[data-del]');
      if (ren) { var id = ren.getAttribute('data-ren'), ent = S.index.filter(function (x) { return x.id === id; })[0]; promptBox('Rename project', 'Project name', ent.name, 'Rename').then(function (n) { if (!n) return; ent.name = n.trim().slice(0, 60); if (id === S.project.id) { S.project.name = ent.name; renderDrawer(); updateTitle(); markDirty(); } else CS.kvGet('proj:' + id).then(function (p) { if (p) { p.name = ent.name; CS.kvSet('proj:' + id, p); } }); saveIndex(); }); return; }
      if (del) { deleteProject(del.getAttribute('data-del')); return; }
      var row = e.target.closest('[data-id]'); if (!row) return;
      var pid = row.getAttribute('data-id');
      if (pid === S.project.id) closeSheet(); else switchProject(pid);
    };
    s.querySelector('#tplChips').onclick = function (e) {
      var b = e.target.closest('[data-l]'); if (!b) return;
      var id = b.getAttribute('data-l');
      if (id === 'welcome') return createProject('Examples', CS.welcomeFiles(), ['examples', 'web', 'python']);
      if (id === 'empty') return promptBox('New project', 'Project name', 'My Project', 'Create').then(function (n) { if (n) createProject(n.trim().slice(0, 60), {}); });
      var l = Langs.byId[id];
      promptBox('New ' + l.name + ' project', 'Project name', l.name + ' Project', 'Create').then(function (n) { if (n) createProject(n.trim().slice(0, 60), CS.templateFiles(l)); });
    };
    s.querySelector('#pDup').onclick = function () { flushDocs(); var src = S.project; createProject(src.name + ' copy', JSON.parse(JSON.stringify(src.files)), (src.folders || []).slice()); };
    s.querySelector('#pImpZip').onclick = function () { closeSheet(); importFiles(); };
  }

  /* ======================================================== import/export */
  function importFiles() {
    var inp = $('fileIn');
    inp.value = '';
    inp.onchange = function () {
      var list = Array.prototype.slice.call(inp.files || []);
      if (!list.length) return;
      var done = 0, added = [], skipped = 0;
      list.forEach(function (f) {
        var isZip = /\.zip$/i.test(f.name);
        var reader = new FileReader();
        reader.onload = function () {
          if (isZip) {
            CS.unzip(new Uint8Array(reader.result)).then(function (files) {
              var name = files.__root || f.name.replace(/\.zip$/i, ''); var sk = files.__skipped; delete files.__root; delete files.__skipped;
              if (!Object.keys(files).length) { toast('No text files found in ' + f.name, 'alert'); return; }
              createProject(name, files).then(function () { if (sk) toast(sk + ' binary or large file(s) skipped', 'info'); });
            }).catch(function (e) { toast('Could not read zip: ' + e.message, 'alert'); });
          } else {
            var text = reader.result;
            if (/\u0000/.test(text.slice(0, 4000))) skipped++;
            else added.push(addFile(f.name, text, false));
          }
          if (++done === list.length) finishImport();
        };
        reader.onerror = function () { skipped++; if (++done === list.length) finishImport(); };
        if (f.size > 8 * 1024 * 1024) { skipped++; if (++done === list.length) finishImport(); return; }
        if (isZip) reader.readAsArrayBuffer(f); else reader.readAsText(f);
      });
      function finishImport() {
        if (added.length) { openFile(added[added.length - 1]); closeDrawer(); toast('Imported ' + added.length + ' file' + (added.length === 1 ? '' : 's'), 'upload'); }
        if (skipped) toast(skipped + ' file(s) skipped (binary or larger than 8 MB)', 'alert');
      }
    };
    inp.click();
  }
  function mimeFor(name) {
    var e = (/\.([^.]+)$/.exec(name) || [])[1] || '';
    return { html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json', md: 'text/markdown', xml: 'text/xml', svg: 'image/svg+xml', zip: 'application/zip', csv: 'text/csv' }[e.toLowerCase()] || 'text/plain';
  }
  function exportFile(name, text) { exportBytes(name, mimeFor(name), new TextEncoder().encode(text)); }
  function exportBytes(name, mime, bytes) {
    if (hasAndroid()) { try { window.Android.saveFile(name, mime, CS.b64bytes(bytes)); return; } catch (e) { /* fall through */ } }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: mime }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    toast('Downloading ' + name, 'download');
  }
  function exportProject() {
    flushDocs();
    var p = S.project, name = p.name.replace(/[^\w.-]+/g, '_') || 'project';
    exportBytes(name + '.zip', 'application/zip', CS.zip(p.files, name));
  }
  function shareText(title, text) {
    if (window.Android && window.Android.shareText) { window.Android.shareText(title, text); return; }
    if (navigator.share) { navigator.share({ title: title, text: text }).catch(function () {}); return; }
    copyText(text);
  }
  function copyText(text) {
    if (window.Android && window.Android.copyText) { window.Android.copyText('Code Studio', text); toast('Copied', 'copy'); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('Copied', 'copy'); }, function () { toast('Copy failed', 'alert'); });
  }
  function pasteText() {
    if (window.Android && window.Android.pasteText) { var t = window.Android.pasteText(); if (t) cm.replaceSelection(t); return; }
    if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then(function (t) { cm.replaceSelection(t); }).catch(function () { toast('Paste is not available here', 'alert'); });
  }
  function checkIncoming() {
    if (!window.Android || !window.Android.takeIncoming) return;
    try { var j = window.Android.takeIncoming(); if (j) importIncoming(j); } catch (e) { /* ignore */ }
  }
  function importIncoming(json) {
    var d; try { d = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return; }
    if (!d || d.text == null) return;
    var name = CS.normPath(d.name || 'shared.txt') || 'shared.txt';
    if (!/\.[^.]+$/.test(name)) name += '.txt';
    var path = addFile('inbox/' + CS.basename(name), d.text);
    toast('Opened ' + CS.basename(path), 'fileCode');
  }
  window.CodeHost = {
    onEvent: function (type, json) {
      var d = {}; try { d = JSON.parse(json || '{}'); } catch (e) { d = {}; }
      if (type === 'saved') { if (d.ok) toast('Saved ' + (d.name || 'file'), 'check'); else if (!d.cancelled) toast('Save failed: ' + (d.error || 'unknown error'), 'alert'); }
      else if (type === 'incoming') importIncoming(json);
    }
  };

  /* ========================================================= find/replace */
  var findState = { open: false, re: false, cas: false, word: false, overlay: null, marks: [], count: 0, idx: 0 };
  function openFind(replace) {
    var f = $('find');
    f.hidden = false; findState.open = true;
    f.classList.toggle('rep', !!replace || f.classList.contains('rep'));
    var sel = cm.getSelection();
    if (sel && sel.indexOf('\n') < 0) $('fq').value = sel;
    setTimeout(function () { var el = replace ? $('fr') : $('fq'); el.focus(); el.select(); }, 30);
    findRefresh();
  }
  function closeFind() {
    $('find').hidden = true; findState.open = false;
    if (findState.overlay) { cm.removeOverlay(findState.overlay); findState.overlay = null; }
    cm.focus();
  }
  function findQuery() {
    var q = $('fq').value;
    if (!q) return null;
    try {
      var src = findState.re ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (findState.word) src = '\\b(?:' + src + ')\\b';
      var re = new RegExp(src, findState.cas ? 'g' : 'gi');
      if (re.test('')) return { bad: 'matches empty text' };
      re.lastIndex = 0;
      return re;
    } catch (e) { return { bad: 'invalid regex' }; }
  }
  function findRefresh() {
    if (findState.overlay) { cm.removeOverlay(findState.overlay); findState.overlay = null; }
    ['fRe', 'fCase', 'fWord'].forEach(function (id) { $(id).classList.toggle('on', !!findState[{ fRe: 're', fCase: 'cas', fWord: 'word' }[id]]); });
    var re = findQuery();
    if (!re) { $('fcount').textContent = ''; return; }
    if (re.bad) { $('fcount').textContent = re.bad; $('fcount').className = 'fcount bad'; return; }
    $('fcount').className = 'fcount';
    var text = cm.getValue(), n = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(text)) && n < 100000) { n++; if (!m[0].length) re.lastIndex++; }
    findState.count = n;
    var ore = new RegExp(re.source, re.flags.replace('g', '') + 'y');
    findState.overlay = { token: function (stream) { ore.lastIndex = stream.pos; var mm = ore.exec(stream.string); if (mm && mm[0].length) { stream.pos += mm[0].length; return 'searching'; } stream.next(); return null; } };
    cm.addOverlay(findState.overlay);
    updateFindCount();
  }
  function updateFindCount() {
    var re = findQuery();
    if (!re || re.bad) return;
    var cur = cm.getCursor('from'), idx = 0, text = cm.getValue(), pos = cm.indexFromPos(cur), m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) { if (m.index >= pos) break; idx++; if (!m[0].length) re.lastIndex++; }
    var selMatches = cm.somethingSelected() && re.source && new RegExp('^(?:' + re.source + ')$', re.flags.replace('g', '')).test(cm.getSelection());
    $('fcount').textContent = findState.count ? (selMatches ? (idx + 1) + ' of ' : '') + findState.count + (selMatches ? '' : ' found') : 'No results';
  }
  function findNext(back) {
    var re = findQuery(); if (!re || re.bad) return;
    var text = cm.getValue(), from = cm.indexFromPos(cm.getCursor(back ? 'from' : 'to')), m, hit = null;
    re.lastIndex = 0;
    if (!back) { re.lastIndex = from; m = re.exec(text); if (!m) { re.lastIndex = 0; m = re.exec(text); } hit = m; }
    else { var last = null; while ((m = re.exec(text))) { if (m.index >= from) break; last = m; if (!m[0].length) re.lastIndex++; } if (!last) { re.lastIndex = 0; while ((m = re.exec(text))) { last = m; if (!m[0].length) re.lastIndex++; } } hit = last; }
    if (!hit) { updateFindCount(); return; }
    var a = cm.posFromIndex(hit.index), b = cm.posFromIndex(hit.index + hit[0].length);
    cm.setSelection(a, b);
    cm.scrollIntoView({ from: a, to: b }, 80);
    updateFindCount();
  }
  function replaceOne() {
    var re = findQuery(); if (!re || re.bad) return;
    var sel = cm.getSelection();
    var one = new RegExp('^(?:' + re.source + ')$', re.flags.replace('g', ''));
    if (sel && one.test(sel)) {
      var rep = $('fr').value;
      cm.replaceSelection(findState.re ? sel.replace(one, rep) : rep, 'around');
      var to = cm.getCursor('to'); cm.setCursor(to);
    }
    findNext(false); findRefresh();
  }
  function replaceAll() {
    var re = findQuery(); if (!re || re.bad) return;
    var rep = $('fr').value, n = 0;
    var text = cm.getValue();
    var out = text.replace(re, function () { n++; if (!findState.re) return rep; var args = arguments; return rep.replace(/\$(\d|&)/g, function (m, g) { return g === '&' ? args[0] : (args[+g] == null ? '' : args[+g]); }); });
    if (!n) { toast('No matches', 'search'); return; }
    var c = cm.getCursor(), sc = cm.getScrollInfo();
    cm.operation(function () { cm.setValue(out); cm.setCursor(c); cm.scrollTo(sc.left, sc.top); });
    toast('Replaced ' + n + ' match' + (n === 1 ? '' : 'es'), 'replace');
    findRefresh();
  }

  /* ============================================================ keys bar */
  var KEYS = [
    { k: 'tab', icon: 'tab', label: 'Tab' }, { k: 'left', icon: 'arrowL' }, { k: 'right', icon: 'arrowR' }, { k: 'up', icon: 'arrowU' }, { k: 'down', icon: 'arrowD' },
    { k: '{' }, { k: '}' }, { k: '(' }, { k: ')' }, { k: '[' }, { k: ']' }, { k: ';' }, { k: ':' }, { k: '"' }, { k: "'" }, { k: '=' }, { k: '<' }, { k: '>' },
    { k: '+' }, { k: '-' }, { k: '*' }, { k: '/' }, { k: '\\' }, { k: '|' }, { k: '&' }, { k: '!' }, { k: '_' }, { k: '#' }, { k: '$' }, { k: '%' }, { k: '^' }, { k: '~' }, { k: '`' }, { k: ',' }, { k: '.' }, { k: '?' }, { k: '@' },
    { k: 'undo', icon: 'undo', label: 'Undo' }, { k: 'redo', icon: 'redo', label: 'Redo' }, { k: 'home', icon: 'home' }, { k: 'end', icon: 'end' }, { k: 'sel', icon: 'selectAll' }, { k: 'cmt', icon: 'comment' }, { k: 'paste', icon: 'paste' }, { k: 'snip', icon: 'book' }, { k: 'hide', icon: 'chevD' },
  ];
  var keysTouch = false;
  function renderKeys() {
    $('keys').innerHTML = KEYS.map(function (x, i) { return '<button class="key' + (x.icon ? ' ki' : '') + '" data-k="' + i + '" aria-label="' + esc(x.label || x.k) + '">' + (x.icon ? ic(x.icon) : esc(x.k)) + '</button>'; }).join('');
    var bar = $('keys'), sx = 0, sy = 0, moved = false;
    bar.addEventListener('touchstart', function (e) { keysTouch = true; var t = e.touches[0]; sx = t.clientX; sy = t.clientY; moved = false; }, { passive: true });
    bar.addEventListener('touchmove', function (e) { var t = e.touches[0]; if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) moved = true; }, { passive: true });
    bar.addEventListener('touchend', function (e) {
      setTimeout(function () { keysTouch = false; }, 300);
      var b = e.target.closest('[data-k]');
      if (!b || moved) return;
      e.preventDefault();
      keyAction(KEYS[+b.getAttribute('data-k')]);
    });
    bar.addEventListener('mousedown', function (e) { e.preventDefault(); });
    bar.addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (b) keyAction(KEYS[+b.getAttribute('data-k')]); });
  }
  var PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
  function keyAction(x) {
    haptic(8);
    var k = x.k;
    if (!cm.hasFocus() && k !== 'hide') cm.focus();
    switch (k) {
      case 'tab': tabKey(cm); return;
      case 'left': cm.execCommand('goCharLeft'); return;
      case 'right': cm.execCommand('goCharRight'); return;
      case 'up': cm.execCommand('goLineUp'); return;
      case 'down': cm.execCommand('goLineDown'); return;
      case 'home': cm.execCommand('goLineStartSmart'); return;
      case 'end': cm.execCommand('goLineEnd'); return;
      case 'sel': cm.execCommand('selectAll'); return;
      case 'undo': cm.undo(); return;
      case 'redo': cm.redo(); return;
      case 'cmt': cm.toggleComment(); return;
      case 'paste': pasteText(); return;
      case 'snip': snippetsSheet(); return;
      case 'hide': cm.getInputField().blur(); keysVisible(false); return;
    }
    if (S.settings.autoClose && PAIRS[k] && cm.somethingSelected()) { cm.replaceSelection(k + cm.getSelection() + PAIRS[k]); return; }
    // let closebrackets handle pairs as if typed
    var handled = false;
    if (S.settings.autoClose && cm.state.closeBrackets) {
      var km = cm.state.keyMaps.filter(function (m) { return m["'" + k + "'"]; })[0];
      if (km) { var r = km["'" + k + "'"](cm); handled = r !== CodeMirror.Pass; }
    }
    if (!handled) cm.replaceSelection(k);
  }
  function keysVisible(on) {
    var mode = S.settings.keysBar;
    var show = mode === 'always' || (mode === 'auto' && on);
    document.body.classList.toggle('keys-on', !!show && !!S.project && !!S.project.active);
  }

  /* ============================================================ auto fill */
  // Completion from autofill.js: keywords, built-ins, library members (math. console. ...),
  // names defined in every project file, snippets; fuzzy matching ranked by what you pick most.
  var AF = window.Autofill;
  var KIND_TAG = { function: 'f', method: 'm', property: 'p', field: 'p', variable: 'v', class: 'C', keyword: 'k', snippet: 's', constant: 'c', type: 'T', text: 'w' };
  var usage = null, fileSymCache = { key: '', at: 0, syms: [], texts: [] }, docSymCache = { doc: null, gen: -1, syms: [] };
  function loadUsage() { if (!usage) { try { usage = JSON.parse(localStorage.getItem('cs:usage') || '{}') || {}; } catch (e) { usage = {}; } } return usage; }
  function bumpUsage(key) {
    var u = loadUsage(); u[key] = Math.min(40, (u[key] || 0) + 1);
    var ks = Object.keys(u);
    if (ks.length > 800) ks.sort(function (x, y) { return u[x] - u[y]; }).slice(0, 300).forEach(function (k) { delete u[k]; });
    try { localStorage.setItem('cs:usage', JSON.stringify(u)); } catch (e) { /* storage full */ }
  }
  function docSymbols(l) {
    var d = cm.getDoc(), gen = d.changeGeneration();
    if (docSymCache.doc !== d || docSymCache.gen !== gen || docSymCache.lang !== l.id) docSymCache = { doc: d, gen: gen, lang: l.id, syms: AF.symbols(d.getValue(), l.id) };
    return docSymCache.syms;
  }
  function sameFamily(a, b) { return a === b || (a === 'javascript' && b === 'typescript') || (a === 'typescript' && b === 'javascript'); }
  function fileSymbols(l) {
    var p = S.project, now = Date.now(), key = p.id + '|' + p.active + '|' + l.id;
    if (fileSymCache.key === key && now - fileSymCache.at < 5000) return fileSymCache;
    var syms = [], texts = [], n = 0;
    Object.keys(p.files).forEach(function (f) {
      if (f === p.active || n >= 40) return;
      var fl = Langs.forFile(f);
      if (!sameFamily(fl.id, l.id)) return;
      var t = docs[f] ? docs[f].getValue() : p.files[f];
      if (typeof t !== 'string' || t.length > 300000) return;
      n++; texts.push(t); syms = syms.concat(AF.symbols(t, fl.id));
    });
    fileSymCache = { key: key, at: now, syms: syms, texts: texts };
    return fileSymCache;
  }
  function renderHint(el, self, data) {
    var it = data.it;
    el.className += ' afi';
    el.innerHTML = '<i class="hk k-' + it.kind + '">' + (KIND_TAG[it.kind] || 'w') + '</i><span class="hl">' + esc(it.label) + '</span>' +
      (it.detail && it.detail !== it.label ? '<small>' + esc(it.detail) + '</small>' : '');
  }
  function pickHint(c, self, data) {
    var it = data.it, from = self.from, to = self.to;
    bumpUsage((data.member ? '.' : '') + it.label);
    if (it.kind === 'snippet') { insertSnippet(it.snippet, from, to); return; }
    var next = c.getLine(to.line).charAt(to.ch);
    if (it.call && S.settings.autoParens && next !== '(') {
      c.replaceRange(it.text + '()', from, to, '+complete');
      if (it.params && it.params.length) { var cur = c.getCursor(); c.setCursor(cur.line, cur.ch - 1); sigSoon(); }
    } else c.replaceRange(it.text, from, to, '+complete');
  }
  function hint(explicit) {
    if (!S.project.active || !AF) return;
    var l = Langs.forFile(S.project.active);
    var H = CodeMirror.hint, langHint = { css: H.css, html: H.html, xml: H.xml }[l.id];
    var tok = cm.getTokenAt(cm.getCursor());
    if (!explicit && tok.type && /comment|string/.test(tok.type) && !langHint) return;
    cm.showHint({
      completeSingle: !!explicit, closeCharacters: /[\s()\[\]{};,]/, alignWithWord: true,
      hint: function (c) {
        var cur = c.getCursor();
        if (langHint) { var lh = null; try { lh = langHint(c, { completeSingle: false }); } catch (e) { lh = null; } if (lh && lh.list && lh.list.length) return lh; }
        var tk = c.getTokenAt(cur);
        if (!explicit && tk.type && /comment|string/.test(tk.type)) return null;
        var fs = fileSymbols(l);
        var r = AF.complete({ lang: l.id, before: c.getLine(cur.line).slice(0, cur.ch), doc: c.getValue(), docSymbols: docSymbols(l), fileSymbols: fs.syms, files: fs.texts, snippets: AF.snippetsFor(l), usage: loadUsage(), explicit: !!explicit });
        if (!r) return null;
        return { from: CodeMirror.Pos(cur.line, r.from), to: cur, list: r.list.map(function (it) { return { text: it.text, displayText: it.label, it: it, member: r.member, render: renderHint, hint: pickHint }; }) };
      }
    });
  }

  /* ------------------------------------------------------- parameter hints */
  var sigTimer = 0, sigEl = null;
  function sigSoon() { clearTimeout(sigTimer); sigTimer = setTimeout(updateSig, 90); }
  function hideSig() { clearTimeout(sigTimer); if (sigEl) sigEl.hidden = true; }
  function updateSig() {
    if (!S.settings.sigHelp || !AF || !S.project.active || !cm.hasFocus() || cm.somethingSelected()) { hideSig(); return; }
    var l = Langs.forFile(S.project.active), cur = cm.getCursor();
    var before = cm.getRange(CodeMirror.Pos(Math.max(0, cur.line - 40), 0), cur);
    var sg = AF.signature({ lang: l.id, before: before, docSymbols: docSymbols(l), fileSymbols: fileSymbols(l).syms, comment: l.comment });
    if (!sg) { hideSig(); return; }
    if (!sigEl) { sigEl = document.createElement('div'); sigEl.className = 'sigtip'; sigEl.id = 'sigtip'; document.body.appendChild(sigEl); }
    sigEl.innerHTML = '<span class="sn">' + esc(sg.name) + '</span>(' + sg.params.map(function (pr, i) { return i === sg.active ? '<b>' + esc(pr) + '</b>' : esc(pr); }).join(', ') + ')';
    sigEl.hidden = false;
    var cc = cm.cursorCoords(cur, 'window'), w = sigEl.offsetWidth, h = sigEl.offsetHeight;
    var x = Math.max(6, Math.min(window.innerWidth - w - 6, cc.left - 24)), y = cc.top - h - 6;
    if (y < 4) y = cc.bottom + 6;
    sigEl.style.left = x + 'px'; sigEl.style.top = y + 'px';
  }

  /* ---------------------------------------------- empty file starter template */
  var tplDismissed = {};
  function updateTplBar() {
    var b = $('tplbar'); if (!b) return;
    var p = S.project, path = p && p.active, l = path ? Langs.forFile(path) : null;
    var show = !!(path && !$('editor').hidden && l && l.template && !tplDismissed[p.id + ':' + path] && cm.getValue().trim() === '');
    if (show && !b.hidden && b.getAttribute('data-p') === path) return;
    b.hidden = !show;
    if (!show) return;
    b.setAttribute('data-p', path);
    b.innerHTML = ic('magic') + '<span>Empty ' + esc(l.name) + ' file</span><button class="chip acc" id="tplFill">Fill with starter code</button><button class="ib sm" id="tplX" aria-label="Dismiss">' + ic('x') + '</button>';
    $('tplFill').onclick = function () { cm.setValue(l.template); cm.focus(); cm.setCursor(cm.lineCount() - 1, 0); toast('Starter code added', 'magic'); updateTplBar(); };
    $('tplX').onclick = function () { tplDismissed[p.id + ':' + path] = 1; updateTplBar(); };
  }

  /* ============================================================ snippets */
  function snippetsSheet() {
    var p = S.project; if (!p.active) return;
    var l = Langs.forFile(p.active);
    var list = AF ? AF.snippetsFor(l) : (l.snippets || []);
    if (!list.length) { toast('No snippets for ' + l.name, 'book'); return; }
    var s = openSheet(sheetHead(l.name + ' snippets', 'book') + '<div class="snips">' + list.map(function (sn, i) {
      var trig = AF ? AF.snippetTrigger(sn) : '';
      return '<button class="snip" data-i="' + i + '"><b>' + esc(sn.name) + (trig ? '<small class="trig">' + esc(trig) + ' + Tab</small>' : '') + '</b><pre>' + esc(sn.body.replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\{([^}]*)\}/g, '$1').replace(/\$\d/g, '')).slice(0, 160) + '</pre></button>';
    }).join('') + '</div>');
    s.querySelector('.snips').onclick = function (e) { var b = e.target.closest('[data-i]'); if (!b) return; closeSheet(); insertSnippet(list[+b.getAttribute('data-i')].body); };
  }
  // Snippet session: placeholders are marked; Tab / Shift+Tab move between them, repeated
  // placeholders (class Name ... Name()) are filled together, Esc or leaving the snippet ends it.
  var snip = null;
  function insertSnippet(body, from, to) {
    endSnippet();
    var f = from || cm.getCursor('from'), t = to || cm.getCursor('to');
    var indent = /^\s*/.exec(cm.getLine(f.line))[0];
    var unit = cm.getOption('indentWithTabs') ? '\t' : new Array(cm.getOption('indentUnit') + 1).join(' ');
    var ps = AF ? AF.parseSnippet(body, indent, unit) : { text: body.replace(/\$\{([^}]*)\}/g, '$1').replace(/\$0/g, ''), stops: [], end: null };
    var start = cm.indexFromPos(f);
    cm.focus();
    cm.operation(function () {
      cm.replaceRange(ps.text, f, t, '+snippet');
      var P = function (i) { return cm.posFromIndex(start + i); };
      var opt = { className: 'cs-stop', clearWhenEmpty: false, inclusiveLeft: true, inclusiveRight: true };
      var marks = ps.stops.map(function (st) {
        return { m: cm.markText(P(st.from), P(st.to), opt), mir: st.mirrors.map(function (x) { return cm.markText(P(x.from), P(x.to), { className: 'cs-stop mir', clearWhenEmpty: false, inclusiveLeft: true, inclusiveRight: true }); }) };
      });
      var endPos = P(ps.end == null ? ps.text.length : ps.end);
      if (!marks.length) { cm.setCursor(endPos); return; }
      snip = { marks: marks, idx: -1, end: cm.setBookmark(endPos) };
      snipGo(0);
    });
  }
  function snipSyncMirrors() {
    if (!snip || snip.idx < 0 || snip.syncing) return;
    var cur = snip.marks[snip.idx], r = cur && cur.m.find(); if (!r) return;
    var txt = cm.getRange(r.from, r.to);
    snip.syncing = true;
    try {
      cur.mir.forEach(function (mm) { var q = mm.find(); if (q && cm.getRange(q.from, q.to) !== txt) cm.replaceRange(txt, q.from, q.to, '+snipmirror'); });
    } finally { if (snip) snip.syncing = false; }
  }
  function snipGo(i) {
    if (!snip) return;
    snipSyncMirrors();
    if (i < 0) i = 0;
    if (i >= snip.marks.length) { var e = snip.end.find(); endSnippet(); if (e) cm.setCursor(e); return; }
    snip.idx = i;
    var r = snip.marks[i].m.find();
    if (!r) { snipGo(i + 1); return; }
    cm.setSelection(r.from, r.to);
  }
  function snipCheck() {
    if (!snip || cm.somethingSelected()) return;
    var cur = cm.getCursor();
    var inside = snip.marks.some(function (st) { var r = st.m.find(); return r && CodeMirror.cmpPos(cur, r.from) >= 0 && CodeMirror.cmpPos(cur, r.to) <= 0; });
    var e = snip.end.find(); if (e && CodeMirror.cmpPos(cur, e) === 0) inside = true;
    if (!inside) endSnippet();
  }
  function endSnippet() {
    if (!snip) return;
    var s0 = snip; snip = null;
    s0.marks.forEach(function (st) { st.m.clear(); st.mir.forEach(function (x) { x.clear(); }); });
    s0.end.clear();
  }
  // Tab: next snippet field, else expand a snippet whose trigger is the word before the cursor
  // (def, class, function, forrange ...), else indent.
  function tabKey(c) {
    if (snip) { snipGo(snip.idx + 1); return; }
    if (c.somethingSelected()) { c.indentSelection('add'); return; }
    if (S.settings.tabExpand && AF && S.project.active) {
      var cur = c.getCursor(), before = c.getLine(cur.line).slice(0, cur.ch), m = /[A-Za-z_][\w]*$/.exec(before);
      if (m && /(^|[^\w.$])$/.test(before.slice(0, before.length - m[0].length))) {
        var sn = AF.snippetForWord(AF.snippetsFor(Langs.forFile(S.project.active)), m[0]);
        if (sn) { bumpUsage(sn.name); insertSnippet(sn.body, CodeMirror.Pos(cur.line, cur.ch - m[0].length), cur); return; }
      }
    }
    if (c.getOption('indentWithTabs')) c.replaceSelection('\t'); else c.execCommand('insertSoftTab');
  }

  /* =========================================================== edit tools */
  function gotoLine() {
    if (!S.project.active) return;
    promptBox('Go to line', 'Line number (1 - ' + cm.lineCount() + '), optionally line:column', String(cm.getCursor().line + 1), 'Go', { numeric: true }).then(function (v) {
      if (!v) return;
      var m = /^(\d+)(?::(\d+))?$/.exec(v.trim()); if (!m) return;
      var ln = Math.max(1, Math.min(cm.lineCount(), +m[1])) - 1;
      cm.focus(); cm.setCursor(ln, m[2] ? +m[2] - 1 : 0); cm.scrollIntoView(null, 120);
    });
  }
  function formatDoc() {
    var p = S.project; if (!p.active) return;
    var l = Langs.forFile(p.active), code = cm.getValue(), tab = S.settings.tabSize;
    var apply = function (out) {
      if (out === code) { toast('Already formatted', 'check'); return; }
      var c = cm.getCursor(), sc = cm.getScrollInfo();
      cm.operation(function () { cm.setValue(out); cm.setCursor(c); cm.scrollTo(sc.left, sc.top); });
      toast('Formatted', 'magic');
    };
    if (l.id === 'json') { try { apply(JSON.stringify(JSON.parse(code), null, tab) + '\n'); } catch (e) { toast('JSON error: ' + e.message, 'alert'); } return; }
    if (l.id === 'javascript' || l.id === 'typescript') {
      toast('Formatting...', 'magic');
      CS.loadScript('vendor/typescript.js').then(function () { apply(tsFormat(code, l.id === 'typescript' ? 'f.ts' : 'f.js', tab)); }).catch(function (e) { toast(e.message, 'alert'); });
      return;
    }
    if (l.id === 'python' || l.id === 'yaml' || l.id === 'markdown' || l.id === 'text') { toast('Use re-indent only for brace languages; ' + l.name + ' indentation is meaningful.', 'info'); return; }
    cm.operation(function () { for (var i = 0; i < cm.lineCount(); i++) cm.indentLine(i, 'smart'); });
    toast('Re-indented', 'indent');
  }
  function tsFormat(code, fileName, tab) {
    var ts = window.ts;
    var host = {
      getScriptFileNames: function () { return [fileName]; }, getScriptVersion: function () { return '1'; },
      getScriptSnapshot: function (n) { return n === fileName ? ts.ScriptSnapshot.fromString(code) : undefined; },
      getCurrentDirectory: function () { return ''; }, getCompilationSettings: function () { return { allowJs: true, noLib: true }; },
      getDefaultLibFileName: function () { return 'lib.d.ts'; }, fileExists: function (n) { return n === fileName; }, readFile: function (n) { return n === fileName ? code : undefined; },
    };
    var ls = ts.createLanguageService(host, ts.createDocumentRegistry());
    var edits = ls.getFormattingEditsForDocument(fileName, { indentSize: tab, tabSize: tab, convertTabsToSpaces: S.settings.softTabs, newLineCharacter: '\n', insertSpaceAfterCommaDelimiter: true, insertSpaceAfterSemicolonInForStatements: true, insertSpaceBeforeAndAfterBinaryOperators: true, insertSpaceAfterKeywordsInControlFlowStatements: true, insertSpaceAfterFunctionKeywordForAnonymousFunctions: true, insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces: true, placeOpenBraceOnNewLineForFunctions: false, placeOpenBraceOnNewLineForControlBlocks: false, indentStyle: ts.IndentStyle.Smart });
    edits.sort(function (a, b) { return b.span.start - a.span.start; }).forEach(function (e) { code = code.slice(0, e.span.start) + e.newText + code.slice(e.span.start + e.span.length); });
    return code;
  }

  /* ================================================================ panel */
  var panel = { open: false, max: false, tab: 'console', previewOf: null };
  function showPanel(tab) {
    panel.open = true; if (tab) panel.tab = tab;
    $('ptCon').classList.toggle('on', panel.tab === 'console');
    $('ptPrev').classList.toggle('on', panel.tab === 'preview');
    $('conWrap').hidden = panel.tab !== 'console';
    $('prevWrap').hidden = panel.tab !== 'preview';
    $('cin').hidden = panel.tab !== 'console';
    $('pstat').hidden = panel.tab !== 'console';
    if (panel.tab === 'console') $('ptCon').classList.remove('badge');
    layoutPanel();
  }
  function hidePanel() { panel.open = false; panel.max = false; layoutPanel(); }
  function layoutPanel() {
    var app = document.body;
    app.classList.toggle('panel-open', panel.open);
    app.classList.toggle('panel-max', panel.open && panel.max);
    var r = Math.max(0.15, Math.min(0.85, S.settings ? S.settings.panelRatio : 0.42));
    $('panel').style.flexBasis = (r * 100) + '%';
    $('pMax').innerHTML = ic(panel.max ? 'minimize' : 'maximize');
    if (cm) setTimeout(function () { cm.refresh(); }, 30);
  }
  function bindSplitter() {
    var sp = $('split'), work = $('work'), drag = false;
    sp.addEventListener('pointerdown', function (e) { drag = true; sp.setPointerCapture(e.pointerId); document.body.classList.add('dragging'); });
    sp.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var rc = work.getBoundingClientRect(), side = getComputedStyle(work).flexDirection === 'row';
      var ratio = side ? (rc.right - e.clientX) / rc.width : (rc.bottom - e.clientY) / rc.height;
      S.settings.panelRatio = Math.max(0.15, Math.min(0.85, ratio));
      $('panel').style.flexBasis = (S.settings.panelRatio * 100) + '%';
    });
    var end = function () { if (!drag) return; drag = false; document.body.classList.remove('dragging'); saveSettings(); cm.refresh(); };
    sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
  }
  R.onState = function (ev, code) {
    updateRunButton();
    var st = $('pstat');
    if (R.running) st.innerHTML = '<i class="spin"></i><span>' + esc(R.waiting ? 'Waiting for input' : (R.status || 'Running')) + '</span>';
    else if (R.lastExit) st.innerHTML = '<span class="' + (R.lastExit.code === 0 ? 'ok' : 'bad') + '">' + (R.lastExit.code === 0 ? 'Finished' : 'Exit ' + R.lastExit.code) + '</span>';
    else st.textContent = '';
    $('cin').classList.toggle('live', R.running);
    $('cin').classList.toggle('waiting', R.running && R.waiting);
    $('cinput').disabled = !R.running;
    $('cinput').placeholder = R.running ? (R.mode === 'online' ? 'Online runs read input given before running' : (R.waiting ? 'Type input and press Enter' : 'Type ahead input here')) : 'Run a program to type input';
    if (R.running && R.waiting && panel.tab === 'console') { $('cinput').focus(); }
    if (ev === 'done') { haptic(code === 0 ? 15 : 40); if (document.activeElement === $('cinput')) $('cinput').blur(); }
    renderRecall();
  };
  function updateRunButton() {
    var b = $('bRun'), p = S.project;
    var l = p && p.active ? Langs.forFile(p.active) : null;
    var e = l ? engineOf(l) : 'none';
    b.classList.toggle('stop', R.running);
    b.disabled = !R.running && (!l || e === 'none' || onlinePending);
    $('runIco').innerHTML = ic(R.running ? 'stop' : (e === 'preview' ? 'eye' : 'play'));
    $('runTxt').textContent = R.running ? 'Stop' : e === 'preview' ? 'Preview' : e === 'online' ? 'Run' : 'Run';
    b.classList.toggle('cloud', !R.running && e === 'online');
  }

  /* ================================================================== run */
  // Console auto fill: the last inputs typed for each file come back as one-tap chips (and Up / Down).
  function recentInputs() { var k = lastRunPath || (S.project && S.project.active); return (k && S.settings.recent[k]) || []; }
  function rememberInput(v) {
    var k = lastRunPath || (S.project && S.project.active); if (!k || !String(v).trim()) return;
    var a = (S.settings.recent[k] || []).filter(function (x) { return x !== v; });
    a.unshift(v); S.settings.recent[k] = a.slice(0, 8);
    var keys = Object.keys(S.settings.recent); if (keys.length > 60) delete S.settings.recent[keys[0]];
    histIdx = -1; saveSettings();
  }
  function renderRecall() {
    var el = $('crec'); if (!el) return;
    var list = recentInputs().slice(0, 6), show = R.running && R.mode !== 'online' && list.length > 0;
    el.hidden = !show;
    if (!show) return;
    el.innerHTML = '<span class="clbl">Fill</span>' + list.map(function (v, i) { return '<button type="button" class="chip" data-i="' + i + '">' + esc(v.length > 24 ? v.slice(0, 22) + '..' : v) + '</button>'; }).join('');
  }
  var onlinePending = false, lastRunPath = null, histIdx = -1;
  function run() {
    if (R.running) { R.stop(); return; }
    if (onlinePending) return;
    var p = S.project;
    if (!p.active) { toast('Open a file to run', 'info'); return; }
    flushDocs(); saveNow();
    var path = p.active, l = Langs.forFile(path), code = p.files[path], e = engineOf(l);
    lastRunPath = path; histIdx = -1;
    if (e === 'none') { toast(l.name + ' files cannot be run. Use Preview for HTML or Markdown.', 'info'); return; }
    if (e === 'preview') { runPreview(path, l); return; }
    if (l.runner === 'json' || l.runner === 'yaml') { checkData(l, path, code); return; }
    showPanel('console');
    if (S.settings.clearOnRun) R.clear();
    if (e === 'offline') {
      R.print('$ run ' + path + '  (' + l.name + ', offline)\n', 'dim');
      R.runOffline({ runner: l.runner, code: code, file: path, files: projectFiles(), label: CS.basename(path), stdin: S.settings.stdin[path] || '' });
    } else runOnlineFlow(l, path, code, false);
  }
  function projectFiles() { var o = {}; Object.keys(S.project.files).forEach(function (f) { o[f] = S.project.files[f]; }); return o; }
  function runOnlineFlow(l, path, code, askedStdin) {
    if (navigator.onLine === false) { R.print('You are offline. ' + l.name + ' runs on an online compiler.\n' + (l.runner ? 'Switch the engine back to offline in the status bar.\n' : 'Offline languages: Python, JavaScript, TypeScript, C, Lua, SQL, Scheme, BASIC, Shell, HTML.\n'), 'err'); return; }
    if (!askedStdin) R.print('Loading online compilers...\n', 'dim');
    onlinePending = true; updateRunButton();
    var done = function () { onlinePending = false; updateRunButton(); };
    R.loadCompilersFor(l, false).then(function () {
      done();
      var comp = R.defaultCompiler(l, S.settings.compilers[l.id]);
      if (!comp) { R.print(l.name + ' is not offered by the online service right now.\n', 'err'); return; }
      if (!askedStdin && R.readsInput(l.id, code)) { stdinSheet(l, path, function () { runOnlineFlow(l, path, code, true); }); return; }
      var info = R.compilersFor(l).filter(function (c) { return c.name === comp; })[0] || {};
      var src = code, extra = {}, compileExtra = [];
      if (l.id === 'java' && /public\s+(final\s+)?class\s+\w+/.test(src)) { src = src.replace(/public\s+((?:final\s+)?class\s+\w+)/g, '$1'); R.print('note: "public" removed from top-level classes (the online compiler saves code as prog.java)\n', 'dim'); }
      if (l.id === 'c' || l.id === 'cpp') {
        var dir = CS.dirname(path);
        Object.keys(S.project.files).forEach(function (f) {
          if (f === path || CS.dirname(f) !== dir) return;
          if (/\.(h|hpp|hh|c|cc|cpp|cxx)$/i.test(f)) { extra[CS.basename(f)] = S.project.files[f]; if (/\.(c|cc|cpp|cxx)$/i.test(f) && Langs.forFile(f).id === l.id) compileExtra.push(CS.basename(f)); }
        });
      }
      R.runOnline({ lang: l, compiler: comp, code: src, file: path, stdin: S.settings.stdin[path] || '', label: CS.basename(path), extraFiles: extra, compileExtra: compileExtra, cmd: [info.display || comp, info.version].filter(Boolean).join(' ') + (info.cmd ? '  (' + info.cmd + ')' : '') });
    }).catch(function (err) { done(); R.print('Could not reach the online compiler service: ' + (err && err.message || err) + '\n', 'err'); });
  }
  function stdinSheet(l, path, then) {
    var s = openSheet(sheetHead('Program input', 'keyboard') + '<p class="ptext">Online runs are not interactive. Type everything the program will read, one value or line per line. Leave empty for no input.</p>' +
      '<textarea class="inp area" id="stdinTx" spellcheck="false" autocapitalize="off" placeholder="e.g.\nAda\n42">' + esc(S.settings.stdin[path] || '') + '</textarea>' +
      '<div class="row end"><button class="btn" data-close>Cancel</button><button class="btn acc" id="stdinGo">' + ic('play') + 'Run</button></div>');
    setTimeout(function () { s.querySelector('#stdinTx').focus(); }, 150);
    s.querySelector('#stdinGo').onclick = function () { S.settings.stdin[path] = s.querySelector('#stdinTx').value; saveSettings(); closeSheet(); then(); };
  }
  function checkData(l, path, code) {
    showPanel('console');
    if (S.settings.clearOnRun) R.clear();
    if (l.id === 'json') {
      try {
        var v = JSON.parse(code);
        R.print('Valid JSON (' + describe(v) + ')\n', 'ok');
        R.print(JSON.stringify(v, null, 2) + '\n');
      } catch (e) {
        var m = /position (\d+)/.exec(e.message), where = '';
        if (m) { var pos = cm.posFromIndex(+m[1]); where = ' at line ' + (pos.line + 1) + ', column ' + (pos.ch + 1); cm.setCursor(pos); }
        R.print('Invalid JSON' + where + ': ' + e.message + '\n', 'err');
      }
      return;
    }
    CS.loadScript('vendor/js-yaml.js').then(function () {
      try {
        var docsY = window.jsyaml.loadAll(code);
        R.print('Valid YAML: ' + docsY.length + ' document' + (docsY.length === 1 ? '' : 's') + '\n', 'ok');
        docsY.forEach(function (d) { R.print(JSON.stringify(d, null, 2) + '\n'); });
      } catch (e) {
        R.print('YAML error: ' + e.message + '\n', 'err');
        if (e.mark) cm.setCursor(e.mark.line, e.mark.column);
      }
    }).catch(function (e) { R.print(e.message + '\n', 'err'); });
  }
  function describe(v) { return Array.isArray(v) ? 'array of ' + v.length : v && typeof v === 'object' ? 'object with ' + Object.keys(v).length + ' keys' : typeof v; }

  /* -------------------------------------------------------------- preview */
  var schedulePreview = CS.debounce(function () { if (panel.previewOf) refreshPreview(); }, 700);
  function runPreview(path, l) {
    var files = projectFiles(), entry = path;
    if (l.id === 'css' || l.id === 'javascript') {
      var dir = CS.dirname(path), cand = [(dir ? dir + '/' : '') + 'index.html', 'index.html'];
      entry = cand.filter(function (c) { return files[c] != null; })[0] || null;
      if (!entry) { toast('No index.html found next to this file', 'info'); return; }
    }
    panel.previewOf = entry;
    showPanel('preview');
    refreshPreview();
  }
  function refreshPreview() {
    flushDocs();
    var entry = panel.previewOf, files = S.project.files;
    if (!entry || files[entry] == null) return;
    var l = Langs.forFile(entry), frame = $('prev');
    $('prTitle').textContent = entry;
    if (l.id === 'markdown') {
      frame.setAttribute('sandbox', '');
      CS.loadScript('vendor/marked.umd.js').then(function () { frame.srcdoc = R.markdownDoc(files[entry], theme().dark); });
      return;
    }
    frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
    if (l.id === 'xml') { frame.srcdoc = /<svg[\s>]/i.test(files[entry]) ? '<!DOCTYPE html><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#fff">' + files[entry] + '</body>' : '<pre style="white-space:pre-wrap">' + esc(files[entry]) + '</pre>'; return; }
    frame.srcdoc = R.buildHtml(files, entry);
  }
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || !d.__cs || e.source !== $('prev').contentWindow) return;
    R.print('[preview ' + d.t + '] ' + d.a + '\n', d.t === 'error' ? 'err' : d.t === 'warn' ? 'warn' : '');
    if (panel.tab !== 'console') $('ptCon').classList.add('badge');
  });

  /* ======================================================= engine sheet */
  function engineSheet(l) {
    var hasOff = !!l.runner && ['html', 'md', 'json', 'yaml'].indexOf(l.runner) < 0;
    var cur = engineOf(l);
    var html = sheetHead(l.name + ': how to run', l.runner ? 'cpu' : 'cloud');
    if (l.runner === 'html' || l.runner === 'md') html += '<p class="ptext">' + esc(l.name) + ' opens in the live Preview tab. Edits refresh the preview automatically.</p>';
    else if (l.runner === 'json' || l.runner === 'yaml') html += '<p class="ptext">Run validates the file and prints it as formatted JSON.</p>';
    else {
      html += '<div class="opts">' +
        (hasOff ? '<button class="opt' + (cur === 'offline' ? ' on' : '') + '" data-e="offline">' + ic('cpu') + '<span><b>Offline</b><small>' + esc(offlineDesc(l)) + '</small></span></button>' : '') +
        (l.online.length ? '<button class="opt' + (cur === 'online' ? ' on' : '') + '" data-e="online">' + ic('cloud') + '<span><b>Online</b><small>Real compiler on a free online service (' + (l.ce ? 'Wandbox or Compiler Explorer' : 'Wandbox') + '). Needs internet; input is given before running.</small></span></button>' : '') +
        '</div>';
      if (l.online.length) html += '<div class="lbl">Online compiler</div><div id="compList" class="complist"><p class="muted">Loading list...</p></div>';
      if (!hasOff && !l.online.length) html += '<p class="ptext">There is no runner for this file type.</p>';
    }
    html += '<div class="lbl">Change language of this file</div><div class="chips" id="langChips">' + Langs.list.filter(function (x) { return x.id !== l.id; }).slice(0, 60).map(function (x) { return '<button class="chip sm" data-l="' + x.id + '"><i class="dot" style="background:' + x.color + '"></i>' + esc(x.name) + '</button>'; }).join('') + '</div>' +
      '<p class="note">Changing the language renames the file extension.</p>';
    var s = openSheet(html);
    var opts = s.querySelector('.opts');
    if (opts) opts.onclick = function (e) {
      var b = e.target.closest('[data-e]'); if (!b) return;
      S.settings.engines[l.id] = b.getAttribute('data-e'); saveSettings();
      s.querySelectorAll('.opt').forEach(function (o) { o.classList.toggle('on', o === b); });
      updateStatus(); updateRunButton();
    };
    s.querySelector('#langChips').onclick = function (e) {
      var b = e.target.closest('[data-l]'); if (!b || !S.project.active) return;
      var nl = Langs.byId[b.getAttribute('data-l')], f = S.project.active;
      var nn = f.replace(/\.[^./]*$/, '') + '.' + nl.exts[0];
      if (nl.id === 'java') nn = (CS.dirname(f) ? CS.dirname(f) + '/' : '') + 'Main.java';
      closeSheet();
      if (renamePath(f, CS.uniqueName(S.project, nn), false)) toast('Now ' + nl.name, 'code');
    };
    if (l.online.length && s.querySelector('#compList')) {
      R.loadCompilersFor(l, false).then(function () {
        var list = R.compilersFor(l), sel = R.defaultCompiler(l, S.settings.compilers[l.id]);
        var box = s.querySelector('#compList'); if (!box) return;
        if (!list.length) { box.innerHTML = '<p class="muted">Not available on the online service right now.</p>'; return; }
        box.innerHTML = list.slice(0, 40).map(function (c) { return '<button class="comp' + (c.name === sel ? ' on' : '') + '" data-c="' + esc(c.name) + '"><b>' + esc(c.display || c.name) + ' ' + esc(c.version) + '</b><small>' + esc(c.cmd || c.name) + '</small></button>'; }).join('');
        box.onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; S.settings.compilers[l.id] = b.getAttribute('data-c'); if (hasOff) S.settings.engines[l.id] = 'online'; saveSettings(); box.querySelectorAll('.comp').forEach(function (x) { x.classList.toggle('on', x === b); }); if (opts) opts.querySelectorAll('.opt').forEach(function (o) { o.classList.toggle('on', o.getAttribute('data-e') === 'online'); }); updateStatus(); updateRunButton(); toast('Compiler: ' + b.querySelector('b').textContent, 'cloud'); };
      }).catch(function () { var box = s.querySelector('#compList'); if (box) box.innerHTML = '<p class="muted">Could not load the list (offline?).</p>'; });
    }
  }
  function offlineDesc(l) {
    return { python: 'Python 3.14 (Pyodide). Full standard library, interactive input().', javascript: 'Built-in JavaScript engine with input(), require() of project files.', typescript: 'TypeScript 5.9 compiler, then JavaScript.', c: 'MiniC interpreter: most of C99, stdio/string/stdlib/math, segfault checks.', lua: 'Lua 5.3 (Fengari).', sql: 'SQLite 3 (sql.js), fresh database each run.', scheme: 'MiniScheme interpreter.', basic: 'TinyBASIC+ interpreter.', brainfuck: 'Optimising Brainfuck interpreter.', shell: 'MiniShell with ~60 commands on a virtual filesystem.' }[l.id] || 'Runs on the phone without internet.';
  }

  /* ============================================================= settings */
  function settingsSheet() {
    var s0 = S.settings;
    var tog = function (k, label, sub) { return '<label class="set"><span><b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><input type="checkbox" class="sw" data-k="' + k + '"' + (s0[k] ? ' checked' : '') + '></label>'; };
    var html = sheetHead('Settings', 'settings') +
      '<div class="lbl">Theme</div><div class="themes">' + THEMES.map(function (t) { return '<button class="th' + (t.id === s0.theme ? ' on' : '') + '" data-t="' + t.id + '" style="background:' + t.bg + ';color:' + t.fg + '"><i style="background:' + t.acc + '"></i>' + esc(t.name) + '</button>'; }).join('') + '</div>' +
      '<div class="lbl">Editor</div>' +
      '<div class="set"><span><b>Font size</b><small id="fsv">' + s0.fontSize + ' px</small></span><div class="stepper"><button class="ib sm" id="fsDn">' + ic('minus') + '</button><input type="range" min="10" max="28" value="' + s0.fontSize + '" id="fsR"><button class="ib sm" id="fsUp">' + ic('plus') + '</button></div></div>' +
      '<div class="set"><span><b>Indent size</b></span><div class="seg" id="tabSeg">' + [2, 4, 8].map(function (n) { return '<button class="' + (s0.tabSize === n ? 'on' : '') + '" data-n="' + n + '">' + n + '</button>'; }).join('') + '</div></div>' +
      tog('softTabs', 'Indent with spaces', 'Off inserts real tab characters') + tog('wrap', 'Word wrap') + tog('lineNumbers', 'Line numbers') + tog('autoClose', 'Auto-close brackets and quotes') +
      tog('autoHint', 'Suggestions while typing', 'Keywords, functions, library members and names from your files. Ctrl+Space always shows them') +
      tog('sigHelp', 'Parameter hints', 'Shows the arguments of the function you are calling') + tog('tabExpand', 'Tab expands snippets', 'Type def, class, function... then Tab; Tab again jumps to the next field') +
      tog('autoParens', 'Add brackets after functions', 'Picking print gives print() with the cursor inside') + tog('activeLine', 'Highlight current line') + tog('fold', 'Code folding arrows') + tog('sublime', 'Desktop shortcuts (Sublime keymap)', 'Multi-cursor, duplicate line, move lines') +
      '<div class="set"><span><b>Symbol keys bar</b><small>Extra keys above the keyboard</small></span><div class="seg" id="kbSeg">' + [['auto', 'Auto'], ['always', 'Always'], ['off', 'Off']].map(function (o) { return '<button class="' + (s0.keysBar === o[0] ? 'on' : '') + '" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="lbl">Running</div>' + tog('clearOnRun', 'Clear console before each run') + tog('livePreview', 'Live preview', 'Refresh HTML and Markdown previews as you type') +
      '<button class="set link" id="engBtn"><span><b>Languages and online compilers</b><small>Choose offline or online engine per language</small></span>' + ic('chevR') + '</button>' +
      '<div class="lbl">App</div><div id="upd-card" class="card"></div>' +
      '<button class="set link" id="aboutBtn"><span><b>About Code Studio</b><small>Version ' + APP_VERSION + ', open source components</small></span>' + ic('chevR') + '</button>';
    var s = openSheet(html, 'tall');
    s.querySelectorAll('.sw').forEach(function (cb) { cb.onchange = function () { s0[cb.getAttribute('data-k')] = cb.checked; applySettings(); saveSettings(); updateStatus(); }; });
    s.querySelector('.themes').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; s0.theme = b.getAttribute('data-t'); s.querySelectorAll('.th').forEach(function (x) { x.classList.toggle('on', x === b); }); applySettings(); saveSettings(); };
    var setFs = function (v) { s0.fontSize = Math.max(10, Math.min(28, v)); s.querySelector('#fsR').value = s0.fontSize; s.querySelector('#fsv').textContent = s0.fontSize + ' px'; applySettings(); saveSettings(); };
    s.querySelector('#fsR').oninput = function () { setFs(+this.value); };
    s.querySelector('#fsDn').onclick = function () { setFs(s0.fontSize - 1); };
    s.querySelector('#fsUp').onclick = function () { setFs(s0.fontSize + 1); };
    s.querySelector('#tabSeg').onclick = function (e) { var b = e.target.closest('[data-n]'); if (!b) return; s0.tabSize = +b.getAttribute('data-n'); s.querySelectorAll('#tabSeg button').forEach(function (x) { x.classList.toggle('on', x === b); }); applySettings(); saveSettings(); updateStatus(); };
    s.querySelector('#kbSeg').onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; s0.keysBar = b.getAttribute('data-v'); s.querySelectorAll('#kbSeg button').forEach(function (x) { x.classList.toggle('on', x === b); }); applySettings(); saveSettings(); };
    s.querySelector('#engBtn').onclick = languagesSheet;
    s.querySelector('#aboutBtn').onclick = aboutSheet;
    Upd.paint();
  }
  function languagesSheet() {
    var rows = Langs.list.filter(function (l) { return l.id !== 'text'; }).map(function (l) {
      var e = engineOf(l);
      return '<button class="lrow" data-l="' + l.id + '"><i class="dot" style="background:' + l.color + '"></i><span class="ml"><b>' + esc(l.name) + '</b><small>.' + esc(l.exts.join(' .')) + '</small></span><span class="tag ' + e + '">' + (e === 'offline' ? 'offline' : e === 'online' ? 'online' : e === 'preview' ? 'preview' : 'edit only') + '</span></button>';
    }).join('');
    var s = openSheet(sheetHead('Languages', 'code') + '<p class="ptext">' + Langs.list.filter(function (l) { return l.runner; }).length + ' file types run offline. Every language with an online compiler runs when connected. Tap a language to choose its engine.</p><div class="llist">' + rows + '</div><div id="onlineAll" class="note"></div>', 'tall');
    s.querySelector('.llist').onclick = function (e) { var b = e.target.closest('[data-l]'); if (b) engineSheet(Langs.byId[b.getAttribute('data-l')]); };
    R.loadCompilers(false).then(function () { var by = R.languagesOnline(), el = s.querySelector('#onlineAll'); if (el) el.textContent = 'Wandbox languages (' + Object.keys(by).length + '): ' + Object.keys(by).sort().join(', ') + '. Compiler Explorer adds ' + Langs.list.filter(function (l) { return l.ce; }).map(function (l) { return l.name; }).join(', ') + '.'; }).catch(function () {});
  }
  function aboutSheet() {
    openSheet(sheetHead('About Code Studio', 'info') +
      '<p class="ptext"><b>Code Studio ' + APP_VERSION + '</b>: an offline code editor and runner for Android.</p>' +
      '<ul class="about"><li>Editor: CodeMirror 5.65 (MIT)</li><li>Python: Pyodide 314.0.8, CPython 3.14 (MPL-2.0 / PSF)</li><li>SQLite: sql.js 1.17 (MIT)</li><li>Lua: Fengari 0.1.4 (MIT)</li><li>TypeScript 5.9 (Apache-2.0)</li><li>Markdown: marked (MIT), YAML: js-yaml (MIT)</li><li>MiniC, MiniScheme, TinyBASIC+, MiniShell and Brainfuck interpreters written for this app</li><li>Online languages: Wandbox (wandbox.org) and Compiler Explorer (godbolt.org), free public services</li></ul>' +
      '<p class="note">Your projects are stored only on this phone. The app uses the internet only for online compilers, optional Python packages and update checks.</p>');
  }
  function helpSheet() {
    openSheet(sheetHead('Help', 'book') + '<div class="help">' +
      '<h4>Running code</h4><p>Tap <b>Run</b> or press Ctrl+Enter. Output appears in the console. When a program asks for input, type it in the box under the console and press Enter. <b>EOF</b> ends the input (like Ctrl+D).</p>' +
      '<h4>Offline and online</h4><p>Python, JavaScript, TypeScript, C, Lua, SQL, Scheme, BASIC, Brainfuck and Shell run on the phone. Java, C++, Go, Rust, C#, Kotlin and many more run on a free online compiler when you are connected. Tap the engine label in the status bar to switch.</p>' +
      '<h4>Web pages</h4><p>Run an HTML file to open the live preview. Linked CSS and JS files from the project are included, and console messages appear in the Console tab.</p>' +
      '<h4>Projects</h4><p>Open the drawer (top left) to manage files and folders, switch projects, import files or zip archives, and export a project as a zip.</p>' +
      '<h4>Editing</h4><p>Long-press to select, the keys bar gives symbols, Tab and arrow keys. Search supports regular expressions, case and whole-word matching, with replace and replace-all ($1 groups work in regex mode). Snippets insert common code; the first placeholder is selected.</p>' +
      '<h4>Keyboard shortcuts</h4><p>Ctrl+Enter run, Ctrl+S save, Ctrl+F find, Ctrl+H replace, Ctrl+G go to line, Ctrl+/ comment, Ctrl+Space suggestions, Tab expand snippet / next field, Shift+Alt+F format, Ctrl+D select next match, Ctrl+Shift+Up/Down move line.</p>' +
      '</div>', 'tall');
  }

  /* ============================================================ more menu */
  function moreMenu() {
    var p = S.project, f = p.active, l = f ? Langs.forFile(f) : null;
    var items = [];
    if (f) {
      items.push({ sep: 'Run' });
      items.push({ icon: R.running ? 'stop' : 'play', label: R.running ? 'Stop' : 'Run ' + CS.basename(f), kbd: 'Ctrl+Enter', action: run });
      if (l.online.length || l.runner) items.push({ icon: 'cpu', label: 'Engine and compiler', sub: engineOf(l), action: function () { engineSheet(l); } });
      if (l.online.length) items.push({ icon: 'keyboard', label: 'Program input for online runs', action: function () { stdinSheet(l, f, function () { toast('Input saved', 'check'); }); } });
      items.push({ icon: 'terminal', label: panel.open ? 'Hide console' : 'Show console', action: function () { panel.open ? hidePanel() : showPanel('console'); } });
      items.push({ sep: 'Edit' });
      items.push({ icon: 'replace', label: 'Find and replace', kbd: 'Ctrl+H', action: function () { openFind(true); } });
      items.push({ icon: 'goto', label: 'Go to line', kbd: 'Ctrl+G', action: gotoLine });
      items.push({ icon: 'book', label: 'Snippets', action: snippetsSheet });
      items.push({ icon: 'magic', label: 'Format document', kbd: 'Shift+Alt+F', action: formatDoc });
      items.push({ icon: 'comment', label: 'Toggle comment', kbd: 'Ctrl+/', action: function () { cm.toggleComment(); } });
      items.push({ icon: 'wrap', label: S.settings.wrap ? 'Word wrap: on' : 'Word wrap: off', action: function () { S.settings.wrap = !S.settings.wrap; applySettings(); saveSettings(); } });
      items.push({ sep: 'File' });
      items.push({ icon: 'download', label: 'Save to device', sub: CS.basename(f), action: function () { flushDocs(); exportFile(CS.basename(f), p.files[f]); } });
      items.push({ icon: 'share', label: 'Share code', action: function () { flushDocs(); shareText(CS.basename(f), p.files[f]); } });
      items.push({ icon: 'edit', label: 'Rename file', action: function () { promptBox('Rename', 'New path', f, 'Rename', { selectStem: true }).then(function (n) { if (n != null) renamePath(f, n, false); }); } });
    }
    items.push({ icon: 'filePlus', label: 'New file', action: function () { newFileDialog(f ? CS.dirname(f) : ''); } });
    items.push({ icon: 'upload', label: 'Open files from device', action: importFiles });
    items.push({ sep: 'App' });
    items.push({ icon: 'settings', label: 'Settings', action: settingsSheet });
    items.push({ icon: 'type', label: 'Text size: ' + S.settings.fontSize + ' px', sub: 'Tap to make text larger', keep: false, action: function () { S.settings.fontSize = S.settings.fontSize >= 22 ? 12 : S.settings.fontSize + 2; applySettings(); saveSettings(); toast('Text size ' + S.settings.fontSize + ' px', 'type'); } });
    items.push({ icon: 'refresh', label: 'Check for updates', action: function () { Upd.sheet = true; Upd.check(true); } });
    items.push({ icon: 'book', label: 'Help', action: helpSheet });
    menuSheet('Menu', items);
  }

  /* ================================================================ misc */
  var toastTimer = null;
  function toast(msg, iconName) {
    var t = $('toast');
    t.innerHTML = (iconName ? ic(iconName) : '') + '<span>' + esc(msg) + '</span>';
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  CS.toast = toast;
  function haptic(ms) { try { if (window.Android && window.Android.haptic) window.Android.haptic(ms); else if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ } }

  window.__back = function () {
    if (!$('sheetwrap').hidden) { closeSheet(); return true; }
    if (document.querySelector('.CodeMirror-hints')) { cm.closeHint && cm.closeHint(); var h = document.querySelector('.CodeMirror-hints'); if (h) h.remove(); return true; }
    if ($('drawer').classList.contains('open')) { closeDrawer(); return true; }
    if (findState.open) { closeFind(); return true; }
    if (panel.max) { panel.max = false; layoutPanel(); return true; }
    if (panel.open) { hidePanel(); return true; }
    saveNow();
    return false;
  };

  /* ================================================================= bind */
  function bindUI() {
    renderKeys();
    bindSplitter();
    R.attachConsole($('con'));
    var keep = function (el, fn) {
      // run an action without stealing focus from the editor (keeps the soft keyboard open)
      el.addEventListener('mousedown', function (e) { e.preventDefault(); });
      el.addEventListener('click', fn);
    };
    $('bDrawer').onclick = openDrawer;
    $('dshade').onclick = closeDrawer;
    keep($('bUndo'), function () { cm.undo(); });
    keep($('bRedo'), function () { cm.redo(); });
    $('bFind').onclick = function () { findState.open ? closeFind() : openFind(false); };
    $('bRun').onclick = run;
    $('bMore').onclick = moreMenu;
    $('title').onclick = openDrawer;
    $('shade').onclick = closeSheet;
    $('tabs').onclick = function (e) {
      var x = e.target.closest('[data-x]'); if (x) { e.stopPropagation(); closeFile(x.getAttribute('data-x')); return; }
      if (e.target.closest('#tabAdd')) { newFileDialog(S.project.active ? CS.dirname(S.project.active) : ''); return; }
      var t = e.target.closest('[data-f]'); if (t) openFile(t.getAttribute('data-f'), true);
    };
    // find bar
    $('fq').addEventListener('input', function () { findRefresh(); if ($('fq').value) { var c = cm.getCursor('from'); cm.setCursor(c); findNext(false); } });
    $('fq').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey); } else if (e.key === 'Escape') closeFind(); });
    $('fr').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.metaKey) replaceAll(); else replaceOne(); } else if (e.key === 'Escape') closeFind(); });
    $('fNext').onclick = function () { findNext(false); };
    $('fPrev').onclick = function () { findNext(true); };
    $('fClose').onclick = closeFind;
    $('fRe').onclick = function () { findState.re = !findState.re; findRefresh(); };
    $('fCase').onclick = function () { findState.cas = !findState.cas; findRefresh(); };
    $('fWord').onclick = function () { findState.word = !findState.word; findRefresh(); };
    $('fToggle').onclick = function () { $('find').classList.toggle('rep'); if ($('find').classList.contains('rep')) $('fr').focus(); };
    $('fRep').onclick = replaceOne;
    $('fAll').onclick = replaceAll;
    // panel
    $('ptCon').onclick = function () { showPanel('console'); };
    $('ptPrev').onclick = function () { if (!panel.previewOf) { var f = S.project.active, l = f && Langs.forFile(f); if (l && (l.runner === 'html' || l.runner === 'md')) { runPreview(f, l); return; } toast('Run an HTML or Markdown file to preview it', 'eye'); return; } showPanel('preview'); refreshPreview(); };
    $('pClear').onclick = function () { R.clear(); };
    $('pCopy').onclick = function () { copyText(R.text()); };
    $('pMax').onclick = function () { panel.max = !panel.max; layoutPanel(); };
    $('pClose').onclick = hidePanel;
    $('prRefresh').onclick = refreshPreview;
    $('cin').onsubmit = function (e) { e.preventDefault(); var v = $('cinput').value; if (!R.running) return; if (R.mode === 'online') { toast('Online runs cannot read live input. Use "Program input" in the menu.', 'info'); return; } rememberInput(v); R.send(v); $('cinput').value = ''; renderRecall(); };
    $('crec').onclick = function (e) {
      var b = e.target.closest('[data-i]'); if (!b || !R.running || R.mode === 'online') return;
      var v = recentInputs()[+b.getAttribute('data-i')]; if (v == null) return;
      rememberInput(v); R.send(v); renderRecall(); haptic(8);
    };
    $('cinput').addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      var a = recentInputs(); if (!a.length) return;
      e.preventDefault();
      histIdx = e.key === 'ArrowUp' ? Math.min(a.length - 1, histIdx + 1) : Math.max(-1, histIdx - 1);
      $('cinput').value = histIdx < 0 ? '' : a[histIdx];
    });
    $('cEof').onclick = function () { R.sendEOF(); };
    $('cinput').addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); R.sendEOF(); } if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C') && !window.getSelection().toString()) { e.preventDefault(); R.stop(); } });
    $('conWrap').onclick = function () { if (R.running && !window.getSelection().toString()) $('cinput').focus(); };
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !cm.hasFocus()) { e.preventDefault(); run(); }
      if (e.key === 'Escape' && !$('sheetwrap').hidden) closeSheet();
    });
    window.addEventListener('resize', CS.debounce(function () { cm.refresh(); }, 100));
    window.addEventListener('online', updateStatus); window.addEventListener('offline', updateStatus);
    R.onState();
  }

  /* ============================================================== updates */
  var Upd = {
    info: null, result: null, phase: 'idle', pct: 0, done: 0, total: 0, msg: '', sheet: false,
    native: function () { return window.CodeUpdater || null; },
    readInfo: function () { var n = Upd.native(); if (n) { try { Upd.info = JSON.parse(n.info()); } catch (e) { Upd.info = null; } } if (Upd.info && Upd.info.last && !Upd.result) Upd.result = Upd.info.last; return Upd.info; },
    init: function () {
      var n = Upd.native();
      if (n) {
        Upd.readInfo();
        if (Upd.info && Upd.info.busy) Upd.phase = 'downloading';
        if (Upd.info && Upd.info.ready) Upd.phase = 'ready';
        if (Upd.info && Upd.info.openUpdate) Upd.sheet = true;
        Upd.paint();
        if (!Upd.info || Upd.info.auto !== false) n.check(false);
      } else {
        fetch('build.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (b) { Upd.info = { code: b ? b.code : 0, name: b ? b.name : APP_VERSION, commit: b ? b.commit : '', builtAt: b ? b.time : '', auto: true, bridge: false }; }).catch(function () { Upd.info = { code: 0, name: APP_VERSION, bridge: false }; });
      }
    },
    check: function (force) {
      var n = Upd.native();
      Upd.phase = 'checking'; Upd.msg = ''; Upd.paint();
      if (n) { n.check(!!force); return; }
      fetch(UPD_API, { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (rel) {
        var a = (rel.assets || []).filter(function (x) { return x.name === 'CodeStudio.apk'; })[0], latest = null;
        if (a) { latest = { url: a.browser_download_url, size: a.size, date: a.updated_at }; String(a.label || '').split(';').forEach(function (p) { var i = p.indexOf('='); if (i > 0) latest[p.slice(0, i)] = p.slice(i + 1); }); latest.code = parseInt(latest.code, 10) || 0; }
        var cur = (Upd.info && Upd.info.code) || 0;
        Upd.onEvent('result', JSON.stringify({ ok: true, available: !!latest && latest.code > cur && cur > 0, latest: latest, currentCode: cur, checkedAt: Date.now(), browser: true }));
      }).catch(function (e) { Upd.onEvent('error', JSON.stringify({ message: 'Could not reach the update server (' + e.message + ').' })); });
    },
    start: function () {
      var n = Upd.native();
      if (!n) { if (Upd.result && Upd.result.latest) { try { window.open(Upd.result.latest.url, '_blank'); } catch (e) { /* ignore */ } } return; }
      if (Upd.phase === 'ready') { n.install(); return; }
      Upd.phase = 'downloading'; Upd.pct = 0; Upd.msg = ''; Upd.paint(); n.download();
    },
    setAuto: function (on) { var n = Upd.native(); if (n) n.setAuto(!!on); if (Upd.info) Upd.info.auto = !!on; if (on) Upd.check(false); },
    onEvent: function (type, json) {
      var d = {}; try { d = typeof json === 'string' ? JSON.parse(json || '{}') : (json || {}); } catch (e) { d = {}; }
      if (type === 'result') { Upd.result = d; if (Upd.phase !== 'downloading' && Upd.phase !== 'installing' && Upd.phase !== 'ready') { Upd.phase = d.available ? 'available' : 'current'; Upd.msg = ''; } }
      else if (type === 'progress') { Upd.phase = 'downloading'; Upd.done = d.done || 0; Upd.total = d.total || 0; Upd.pct = Upd.total ? Math.min(100, Math.round(100 * Upd.done / Upd.total)) : 0; }
      else if (type === 'ready') { Upd.phase = 'ready'; Upd.pct = 100; }
      else if (type === 'permission') { Upd.phase = 'ready'; Upd.msg = 'Allow "Install unknown apps" for Code Studio, then come back: installation continues automatically.'; }
      else if (type === 'installing') { Upd.phase = 'installing'; Upd.msg = 'Confirm the update in the Android installer. Your projects are kept.'; }
      else if (type === 'installed') { Upd.phase = 'current'; Upd.msg = 'Update installed.'; }
      else if (type === 'error') { Upd.phase = 'error'; Upd.msg = d.message || 'Update failed.'; if (Upd.sheet || $('upd-card')) Upd.sheet = Upd.sheet; }
      else if (type === 'offline') { if (Upd.phase === 'checking') Upd.phase = 'idle'; }
      else if (type === 'open') { Upd.sheet = true; if (!Upd.result || !Upd.result.available) Upd.check(false); }
      Upd.paint();
    },
    latest: function () { return Upd.result && Upd.result.latest; },
    paint: function () {
      var root = $('upd-root');
      if (root) {
        var l = Upd.latest(), avail = Upd.result && Upd.result.available, busy = Upd.phase === 'downloading' || Upd.phase === 'installing';
        var html = '';
        if ((avail && !Upd.sheet && !Upd.dismissed && Upd.phase !== 'current') || (busy && !Upd.sheet)) {
          html += '<div class="upd-banner">' + ic('refresh') + '<div class="ub"><b>' + (busy ? (Upd.phase === 'installing' ? 'Installing update' : 'Downloading update ' + Upd.pct + '%') : 'Update available') + '</b><span>Code Studio ' + esc(l ? l.version || '' : '') + ' (build ' + (l ? l.code : '') + ')</span></div>' +
            '<button class="btn sm acc" id="updOpen">' + (busy ? 'View' : 'Update') + '</button>' + (busy ? '' : '<button class="ib sm" id="updLater" aria-label="Later">' + ic('x') + '</button>') + '</div>';
        }
        if (Upd.sheet) {
          var cur = Upd.info || {}, notes = (l && l.notes) || [];
          var primary = Upd.phase === 'ready' ? 'Install now' : Upd.phase === 'error' ? 'Try again' : Upd.phase === 'downloading' ? 'Downloading...' : Upd.phase === 'installing' ? 'Waiting for installer...' : Upd.native() ? 'Download and install' : 'Download APK';
          html += '<div class="upd-shade" id="updShade"><div class="upd-sheet"><div class="shead"><div class="stitle">' + ic('refresh') + '<span>' + (avail ? 'Update available' : Upd.phase === 'checking' ? 'Checking for updates' : 'App updates') + '</span></div><button class="ib" id="updClose" aria-label="Close">' + ic('x') + '</button></div>' +
            (l && avail ? '<div class="upd-vers"><div><span>Installed</span><b>' + esc(cur.name || APP_VERSION) + '</b><small>build ' + (cur.code || '-') + '</small></div>' + ic('arrowR') + '<div><span>New</span><b>' + esc(l.version || '') + '</b><small>build ' + l.code + (l.size ? ', ' + CS.fmtBytes(l.size) : '') + '</small></div></div>' +
              (notes.length ? '<div class="lbl">What is new</div><ul class="upd-notes">' + notes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '')
              : '<p class="ptext">' + (Upd.phase === 'checking' ? 'Contacting the update server...' : Upd.phase === 'error' ? '' : 'You have the latest version.') + '</p>') +
            (Upd.phase === 'downloading' || Upd.phase === 'ready' ? '<div class="prog"><i style="width:' + Upd.pct + '%"></i></div><p class="note">' + (Upd.total ? CS.fmtBytes(Upd.done) + ' of ' + CS.fmtBytes(Upd.total) : '') + (Upd.phase === 'ready' ? ' Verified (SHA-256 and signature).' : '') + '</p>' : '') +
            (Upd.msg ? '<div class="upd-msg' + (Upd.phase === 'error' ? ' bad' : '') + '">' + esc(Upd.msg) + '</div>' : '') +
            (avail || Upd.phase === 'error' ? '<button class="btn acc big" id="updGo"' + (busy ? ' disabled' : '') + '>' + ic('download') + primary + '</button>' : '<button class="btn big" id="updRe">' + ic('refresh') + 'Check again</button>') +
            '<p class="note">Updates come from the official Code Studio build on GitHub. Your projects stay on the phone and are kept after updating.</p></div></div>';
        }
        root.innerHTML = html;
        var q = function (id) { return document.getElementById(id); };
        if (q('updOpen')) q('updOpen').onclick = function () { Upd.sheet = true; Upd.paint(); };
        if (q('updLater')) q('updLater').onclick = function () { Upd.dismissed = true; Upd.paint(); };
        if (q('updClose')) q('updClose').onclick = function () { Upd.sheet = false; Upd.paint(); };
        if (q('updShade')) q('updShade').onclick = function (e) { if (e.target === q('updShade')) { Upd.sheet = false; Upd.paint(); } };
        if (q('updRe')) q('updRe').onclick = function () { Upd.check(true); };
        if (q('updGo')) q('updGo').onclick = function () { if (Upd.phase === 'error' && !(Upd.result && Upd.result.available)) { Upd.check(true); return; } Upd.start(); };
      }
      var card = $('upd-card');
      if (card) {
        var i = Upd.info || { name: APP_VERSION }, r = Upd.result, lt = r && r.latest;
        var when = r && r.checkedAt ? new Date(r.checkedAt) : (i.lastCheck ? new Date(i.lastCheck) : null);
        card.innerHTML = '<div class="crow"><span><b>Version ' + esc(i.name || APP_VERSION) + '</b><small>build ' + (i.code || '-') + (i.commit ? ', ' + esc(String(i.commit).slice(0, 7)) : '') + '</small></span><button class="btn sm" id="updCheck">' + ic('refresh') + (Upd.phase === 'checking' ? 'Checking' : 'Check') + '</button></div>' +
          '<p class="note">' + (r && r.available && lt ? 'Version ' + esc(lt.version || '') + ' (build ' + lt.code + ') is available.' : Upd.phase === 'error' ? esc(Upd.msg) : 'Up to date' + (when ? ', checked ' + when.toLocaleString() : '') + '.') + '</p>' +
          '<label class="set"><span><b>Check automatically</b><small>Notify me when a new build is published</small></span><input type="checkbox" class="sw" id="updAuto"' + (!i || i.auto !== false ? ' checked' : '') + '></label>' +
          (r && r.available ? '<button class="btn acc" id="updCardGo">' + ic('download') + 'Update now</button>' : '');
        q2('updCheck', function () { Upd.check(true); });
        q2('updCardGo', function () { closeSheet(); Upd.sheet = true; Upd.paint(); });
        var au = $('updAuto'); if (au) au.onchange = function () { Upd.setAuto(au.checked); };
      }
      function q2(id, fn) { var el = $(id); if (el) el.onclick = fn; }
    },
  };
  window.CodeUpdate = Upd;
  CS.app = { run: run, openFile: openFile, addFile: addFile, state: S, cm: function () { return cm; }, saveNow: saveNow, toast: toast, settings: function () { return S.settings; }, applySettings: applySettings, findNext: findNext, openFind: openFind, replaceAll: replaceAll, insertSnippet: insertSnippet, renamePath: renamePath, showPanel: showPanel, refreshPreview: refreshPreview, panel: panel };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
