# Code Studio (`com.codeeditor.studio`)

An advanced code editor for Android that **runs** what you write. Core languages
run on the phone with no internet; 30+ more run on a free online compiler when
connected.

## Running code

| Engine | Languages |
| --- | --- |
| Offline, bundled engines | Python 3.14 (Pyodide, full standard library), JavaScript, TypeScript 5.9, SQL (SQLite via sql.js), Lua 5.3 (Fengari) |
| Offline, built-in interpreters (`web/interp/`) | C (MiniC: most of C99, stdio/string/stdlib/math, segfault checks), Shell (MiniShell: ~60 commands on a virtual filesystem of the project), Scheme, BASIC, Brainfuck |
| Offline preview / check | HTML + CSS + JS live preview (project CSS/JS/SVG inlined, console captured), Markdown, JSON and YAML validation |
| Online ([Wandbox](https://wandbox.org)) | Java, C, C++, Go, Rust, C#, Swift, Ruby, PHP, Perl, Haskell, Scala, R, Julia, Pascal, Erlang, Elixir, D, Nim, Zig, OCaml, Groovy, Crystal, Lisp, Bash and more; compiler version picker |
| Online ([Compiler Explorer](https://godbolt.org)) | Kotlin, Dart, Fortran, F# (languages Wandbox does not offer) |

Interactive input works for offline runs: `input()`, `scanf`, `read`, `io.read`,
`prompt()` block in the runner Web Worker on a synchronous request to the app's
loopback server (`/__io/wait`, `LocalServer.java`) until you type a line in the
console. **EOF** ends input. Online runs are not interactive, so input is typed
before the run (pre-filled when the program reads input).

## Editor

CodeMirror 5 with syntax highlighting for 50+ language modes, line numbers, tabs for many
files, projects with folders, find and replace with regex/case/whole word and
`$1` groups, undo/redo, auto-indent, bracket matching and auto-close, code
folding, suggestions, snippets with placeholders, 17 themes, font size, a symbol
keys bar above the keyboard, format document (JS/TS/JSON), go to line, desktop
shortcuts (Sublime keymap). Projects are stored in IndexedDB on the phone;
files and zip archives can be imported, exported, shared, and opened from other
apps (SEND/VIEW).

The installed app checks the `apk-downloads` GitHub release for newer builds and
offers a verified in-app update (`Updater.java`, same flow as ElecSim).

## Build

```sh
./android-codeeditor/build.sh          # -> CodeStudio.apk at the repo root
node android-codeeditor/web/codestudio.test.cjs
node android-codeeditor/devserver.cjs  # browser dev server with the /__io stdin endpoints
```

`fetch-vendor.sh` downloads pinned npm packages (codemirror 5.65.21, pyodide
314.0.8, sql.js 1.17.0, fengari-web 0.1.4, marked 18.4.0, typescript 5.9.3,
js-yaml 4.1.0), verifies their sha512 integrity, and assembles `web/vendor/`
(gitignored, cached in `.cache/codestudio-npm/`). Everything else is the shared
offline toolchain in `android/tools` (ecj, d8, aapt2, apksigner; minSdk 23,
targetSdk 34, v1+v2 signed).

Network use: the online compiler services, optional extra Python packages
(downloaded from the Pyodide CDN on first import) and the update check. The
WebView itself only loads `127.0.0.1` (`network_security_config.xml`).
