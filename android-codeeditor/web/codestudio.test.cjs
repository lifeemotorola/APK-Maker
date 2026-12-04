#!/usr/bin/env node
/* Code Studio - offline unit tests (run by build.sh and CI).
 * Language table consistency, welcome/template projects, zip/unzip, and the five
 * bundled interpreters (MiniC, MiniShell, MiniScheme, TinyBASIC, Brainfuck) with stdin. */
'use strict';
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const WEB = __dirname;
const ctx = { console, TextEncoder, TextDecoder, performance, setTimeout, clearTimeout, Promise, Uint8Array, DecompressionStream: globalThis.DecompressionStream, Response: globalThis.Response, Blob: globalThis.Blob };
ctx.self = ctx; ctx.window = ctx;
vm.createContext(ctx);
const load = (f) => vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), ctx, { filename: f });
['icons.js', 'langs.js', 'core.js', 'interp/minic.js', 'interp/shell.js', 'interp/scheme.js', 'interp/basic.js', 'interp/brainfuck.js'].forEach(load);
const { Langs, CS, Icons } = ctx;

let passed = 0, failed = 0;
const pending = [];
function test(name, fn) {
  try {
    const r = fn();
    if (r && r.then) { pending.push(r.then(() => { passed++; }, (e) => { failed++; console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); })); return; }
    passed++;
  } catch (e) { failed++; console.error('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}
function run(G, code, input, files) {
  let o = '';
  const ins = (input || []).slice();
  const rc = G.run(code, { out: (s) => { o += s; }, err: (s) => { o += s; }, readLine: () => (ins.length ? ins.shift() : null), files: files || {}, file: 'main', clear: () => {} });
  return { o, rc };
}

/* ------------------------------------------------------------ languages */
test('language table is consistent', () => {
  assert.ok(Langs.list.length >= 45, 'expected 45+ languages, got ' + Langs.list.length);
  const exts = {};
  const RUNNERS = ['js', 'ts', 'python', 'html', 'md', 'json', 'yaml', 'sql', 'lua', 'c', 'scheme', 'basic', 'bf', 'sh', null];
  for (const l of Langs.list) {
    assert.ok(l.id && l.name && Array.isArray(l.exts) && l.exts.length, 'bad entry ' + l.id);
    assert.ok(RUNNERS.includes(l.runner === undefined ? null : l.runner), l.id + ' runner ' + l.runner);
    assert.ok(Array.isArray(l.online), l.id + ' online list');
    assert.match(l.color, /^#[0-9a-f]{3,8}$/i, l.id + ' color');
    if (l.id !== 'text') assert.ok(l.template && l.template.length > 5, l.id + ' template');
    for (const e of l.exts) { assert.ok(!exts[e], 'extension .' + e + ' used by ' + exts[e] + ' and ' + l.id); exts[e] = l.id; }
    for (const s of l.snippets || []) {
      assert.ok(s.name && s.body, l.id + ' snippet');
      assert.equal((s.body.match(/\$\{/g) || []).length, (s.body.match(/\$\{[^}]*\}/g) || []).length, l.id + ' snippet placeholder syntax: ' + s.name);
    }
    if (!l.runner && l.id !== 'text') assert.ok(l.online.length || ['css', 'xml', 'toml', 'dockerfile'].includes(l.id), l.id + ' has no way to run');
  }
  const ce = Langs.list.filter((l) => l.ce).map((l) => l.id + ':' + l.ce).sort();
  assert.equal(JSON.stringify(ce), JSON.stringify(['dart:dart', 'fortran:fortran', 'fsharp:fsharp', 'kotlin:kotlin']), 'Compiler Explorer languages');
  const onlineLangs = Langs.list.filter((l) => l.online.length).length;
  assert.ok(onlineLangs >= 30, 'online languages: ' + onlineLangs);
  assert.equal(Langs.forFile('a/b/Main.java').id, 'java');
  assert.equal(Langs.forFile('x.PY').id, 'python');
  assert.equal(Langs.forFile('Dockerfile').id, 'dockerfile');
  assert.equal(Langs.forFile('notes').id, 'text');
});

test('every language with an offline runner has a worker or interpreter', () => {
  const worker = fs.readFileSync(path.join(WEB, 'worker.js'), 'utf8');
  for (const r of ['js', 'ts', 'python', 'sql', 'lua']) assert.ok(new RegExp("'" + r + "'").test(worker), 'worker handles ' + r);
  for (const [r, g] of [['scheme', 'MiniScheme'], ['basic', 'TinyBasic'], ['bf', 'Brainfuck'], ['c', 'MiniC'], ['sh', 'MiniShell']]) {
    assert.ok(worker.includes(r + ": ['interp/") && worker.includes("'" + g + "'"), 'INTERP map for ' + r);
    assert.equal(typeof ctx[g].run, 'function', g + '.run');
  }
});

test('welcome and template projects', () => {
  const w = CS.welcomeFiles();
  assert.ok(Object.keys(w).length >= 20);
  for (const f of Object.keys(w)) { assert.ok(CS.validName(f), 'valid name ' + f); assert.equal(typeof w[f], 'string'); }
  for (const l of Langs.list) {
    if (l.id === 'text') continue;
    const t = CS.templateFiles(l);
    assert.ok(Object.keys(t).length >= 1, 'template files for ' + l.id);
    assert.equal(Langs.forFile(Object.keys(t)[0]).id, l.id, 'template main file language for ' + l.id);
  }
  const p = CS.newProject('T', { 'a.py': 'x' }, ['src']);
  assert.equal(CS.uniqueName(p, 'a.py'), 'a-2.py');
  assert.equal(CS.uniqueName(p, 'b.py'), 'b.py');
  assert.deepEqual(Array.from(CS.projectFolders(p)).sort(), ['src']);
});

test('path helpers', () => {
  assert.equal(CS.normPath('/a//b/./c/../d.txt'), 'a/b/d.txt');
  assert.equal(CS.dirname('a/b/c.js'), 'a/b');
  assert.equal(CS.basename('a/b/c.js'), 'c.js');
  assert.ok(!CS.validName(''));
  assert.ok(!CS.validName('a/../../x'));
  assert.ok(CS.validName('src/main.c'));
});

test('zip -> unzip round trip keeps text and folders', () => {
  const files = { 'main.py': 'print("hi")\n', 'src/util.js': 'export const x = 1;\n', 'docs/readme.md': '# Title\nUnicode: \u00e9\u4e2d\n' };
  const z = CS.zip(files, 'proj');
  assert.ok(z instanceof Uint8Array || z.constructor.name === 'Uint8Array');
  assert.equal(z[0], 0x50); assert.equal(z[1], 0x4b);
  return CS.unzip(z).then((out) => {
    assert.equal(out.__root, 'proj');
    for (const k of Object.keys(files)) assert.equal(out[k], files[k], k);
  });
});

test('crc32 matches the reference value', () => {
  assert.equal(CS.crc32(new TextEncoder().encode('123456789')) >>> 0, 0xcbf43926);
});

/* ---------------------------------------------------------------- MiniC */
test('MiniC: welcome hello.c with input', () => {
  const r = run(ctx.MiniC, CS.welcomeFiles()['examples/hello.c'], ['Ada', '3']);
  assert.equal(r.rc, 0, r.o);
  assert.match(r.o, /Hello, Ada!/);
  assert.match(r.o, /3 squared is 9/);
});
test('MiniC: structs, pointers, recursion, strings, malloc, printf', () => {
  const code = [
    '#include <stdio.h>', '#include <stdlib.h>', '#include <string.h>',
    'typedef struct { int x, y; } Pt;',
    'struct Node { int v; struct Node *next; };',
    'int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }',
    'void swap(int *a, int *b) { int t = *a; *a = *b; *b = t; }',
    'int main(void) {',
    '  Pt p = {3, 4}; Pt *pp = &p; pp->x += 1;',
    '  int a = 1, b = 2; swap(&a, &b);',
    '  char s[32]; strcpy(s, "abc"); strcat(s, "def");',
    '  struct Node *head = NULL;',
    '  for (int i = 0; i < 4; i++) { struct Node *n = malloc(sizeof(struct Node)); n->v = i * i; n->next = head; head = n; }',
    '  int sum = 0; while (head) { struct Node *n = head; sum += n->v; head = n->next; free(n); }',
    '  int arr[5] = {5, 1, 4, 2, 3};',
    '  for (int i = 0; i < 5; i++) for (int j = 0; j + 1 < 5 - i; j++) if (arr[j] > arr[j + 1]) swap(&arr[j], &arr[j + 1]);',
    '  printf("%d %d|%d %d|%s %zu|%d|%d|%.2f|%5s|%-3d|%x\\n", p.x, p.y, a, b, s, strlen(s), sum, fib(15), 3.14159, "hi", 7, 255);',
    '  for (int i = 0; i < 5; i++) printf("%d", arr[i]);',
    '  printf("\\n");',
    '  return 0;',
    '}'].join('\n');
  const r = run(ctx.MiniC, code);
  assert.equal(r.rc, 0, r.o);
  assert.equal(r.o, '4 4|2 1|abcdef 6|14|610|3.14|   hi|7  |ff\n12345\n');
});
test('MiniC: compile error and segfault are reported', () => {
  const e = run(ctx.MiniC, 'int main() { int x = ; }');
  assert.equal(e.rc, 1); assert.match(e.o, /error/i);
  const s = run(ctx.MiniC, 'int main() { int *p = 0; return *p; }');
  assert.equal(s.rc, 139, s.o);
});
test('MiniC: scanf and return code', () => {
  const r = run(ctx.MiniC, '#include <stdio.h>\nint main(){int a,b; scanf("%d %d",&a,&b); printf("%d\\n",a*b); return 3;}', ['6 7']);
  assert.equal(r.o, '42\n'); assert.equal(r.rc, 3);
});

/* ------------------------------------------------------------ MiniShell */
test('MiniShell: welcome hello.sh', () => {
  const w = CS.welcomeFiles();
  const r = run(ctx.MiniShell, w['examples/hello.sh'], ['Ann'], w);
  assert.equal(r.rc, 0, r.o);
  assert.match(r.o, /Hello, Ann!/);
});
test('MiniShell: pipes, loops, functions, arithmetic, files', () => {
  const code = [
    'greet() { echo "hi $1"; }', 'greet bob',
    'for i in 1 2 3; do echo $((i * i)); done | sort -rn | head -2 | tr "\\n" " "; echo',
    'x=5; while [ $x -gt 2 ]; do x=$((x - 1)); done; echo "x=$x"',
    'echo "a,b,c" | cut -d, -f2',
    'printf "%s-%03d\\n" id 7',
    'echo hello > out.txt; echo world >> out.txt; wc -l < out.txt; cat out.txt | grep -c o',
    'arr=(one two three); echo "${#arr[@]} ${arr[1]}"',
    'case "$x" in 2) echo two;; *) echo other;; esac',
    'cat data.csv | tail -n +2 | sort -t, -k2 -n | head -1',
  ].join('\n');
  const r = run(ctx.MiniShell, code, [], { 'data.csv': 'name,age\nann,30\nbob,25\n' });
  assert.equal(r.rc, 0, r.o);
  assert.equal(r.o, 'hi bob\n9 4 \nx=2\nb\nid-007\n2\n2\n3 two\ntwo\nbob,25\n');
});
test('MiniShell: unknown command gives 127', () => {
  const r = run(ctx.MiniShell, 'nosuchcmd');
  assert.equal(r.rc, 127);
});

/* ---------------------------------------------------------- MiniScheme */
test('MiniScheme: welcome example and tail recursion', () => {
  const r = run(ctx.MiniScheme, CS.welcomeFiles()['examples/hello.scm'], ['Ada']);
  assert.match(r.o, /Hello, Ada!/);
  assert.match(r.o, /3628800/);
  const t = run(ctx.MiniScheme, '(define (loop n acc) (if (= n 0) acc (loop (- n 1) (+ acc 1))))\n(display (loop 100000 0))\n(newline)\n(display (map (lambda (x) (* x x)) (list 1 2 3)))');
  assert.equal(t.o, '100000\n(1 4 9)');
});

/* ------------------------------------------------------------ TinyBasic */
test('TinyBasic: welcome example and arithmetic', () => {
  const r = run(ctx.TinyBasic, CS.welcomeFiles()['examples/hello.bas'], ['Ada']);
  assert.match(r.o, /Hello, Ada!/);
  const t = run(ctx.TinyBasic, '10 LET S = 0\n20 FOR I = 1 TO 10\n30 S = S + I\n40 NEXT I\n50 PRINT "SUM="; S\n60 END');
  assert.match(t.o, /SUM=\s*55/);
});

/* ------------------------------------------------------------ Brainfuck */
test('Brainfuck: hello world and echo until EOF', () => {
  const r = run(ctx.Brainfuck, CS.welcomeFiles()['examples/hello.bf'], ['hi']);
  assert.equal(r.rc, 0);
  assert.equal(r.o, 'Hello World!\nhi\n');
});

/* ----------------------------------------------------------- web files */
test('web files: icons exist, scripts are wired, no bare "I" local in app.js', () => {
  const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
  const names = new Set(Icons.names);
  const used = new Set();
  for (const m of app.matchAll(/\bic\('([A-Za-z]+)'/g)) used.add(m[1]);
  for (const m of app.matchAll(/icon: '([A-Za-z]+)'/g)) used.add(m[1]);
  for (const m of app.matchAll(/toast\([^;]*?, '([A-Za-z]+)'\)/g)) used.add(m[1]);
  const missing = [...used].filter((n) => !names.has(n));
  assert.deepEqual(missing, [], 'missing icons: ' + missing.join(' '));
  assert.ok(!/\bvar I\b|\blet I\b|\bconst I\b/.test(app), 'local named I in app.js');
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const order = ['vendor/codemirror.js', 'icons.js', 'langs.js', 'core.js', 'runner.js', 'app.js'].map((s) => html.indexOf('src="' + s + '"'));
  assert.ok(order.every((i) => i > 0), 'all scripts referenced');
  assert.deepEqual(order.slice().sort((a, b) => a - b), order, 'script order');
  for (const m of app.matchAll(/\$\('([A-Za-z]+)'\)/g)) {
    const id = m[1];
    if (/^(eNew|eOpen|dProj|dClose|dNewF|dNewD|dImp|dZip|dSet|dHelp|dtree|sbPos|sbLang|sbEng|sbTab|sbCon|tabAdd|upd-card|updAuto|pv|pf)$/.test(id)) continue;
    assert.ok(html.includes('id="' + id + '"'), 'index.html is missing #' + id);
  }
});

Promise.all(pending).then(() => {
  console.log('codestudio tests: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
});
