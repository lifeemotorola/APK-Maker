#!/usr/bin/env bash
# ============================================================================
# Code Studio - fetch the offline language runtimes + editor (vendor files).
#
# Everything comes from registry.npmjs.org with pinned versions, and every
# tarball is verified against its pinned sha512 integrity before use:
#
#   codemirror 5   editor core, 45+ syntax modes, addons, themes
#   pyodide        CPython 3.14 compiled to WebAssembly (Python offline)
#   typescript     TypeScript to JavaScript transpiler (TS offline)
#   sql.js         SQLite compiled to WebAssembly (SQL offline)
#   fengari-web    Lua 5.3 VM written in JavaScript (Lua offline)
#   marked         Markdown renderer (Markdown preview)
#   js-yaml        YAML parser (YAML validate / convert)
#
# Output: android-codeeditor/web/vendor/  (gitignored, ~30 MB unpacked).
# Tarballs are cached in .cache/codestudio-npm/ so rebuilds stay offline.
# ============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CACHE="${CODESTUDIO_NPM_CACHE:-$ROOT/.cache/codestudio-npm}"
OUT="$HERE/web/vendor"
STAMP="$OUT/.stamp"

PKGS=(
  "codemirror@5.65.21 sha512-6teYk0bA0nR3QP0ihGMoxuKzpl5W80FpnHpBJpgy66NK3cZv5b/d/HY8PnRvfSsCG1MTfr92u2WUl+wT0E40mQ=="
  "pyodide@314.0.8 sha512-74Wq1kXOC+CCEzAfxuRAO701nAcCMLjf8NrwvWpu8S41dVMXwXmLQ05dYB+F4e46AdnGo0oq7YHSVUpHsoarLQ=="
  "sql.js@1.17.0 sha512-HNdo5+2eSTEm7iLcfXUd2mjZX3Oe+5mJ0uDgIpirS7gSLHhZIw9kWDWxNcDVeFGEIBxJlkgo525g0CZJoH8GgA=="
  "fengari-web@0.1.4 sha512-f+W/Csx9VNyKttxYjZnk6290+Pcs7w7noDVhkuPEt0e51GWoD32vSNHFXhZYzTe8Ni/bhbk5VocNV1RBIgO5iA=="
  "marked@18.4.0 sha512-evbvoaiBPFO2lk2kSkIbrwjPMuX/HjKyefPdZbtwccsJWY91xlLF/SzB5hRsAOwStztmKC09i+IGsUcTYMt//A=="
  "typescript@5.9.3 sha512-jl1vZzPDinLr9eUt3J/t7V6FgNEw9QjvBPdysz9KfQDD41fQrC2Y4vKQdiaUpFT4bXlb1RHhLpp8wtm6M5TgSw=="
  "js-yaml@4.1.0 sha512-wpxZs9NoxZaJESJGIZTyDEaYpl0FKSA+FB9aJiyemKhMwkxQg63h4T1KJgUGHpTqPDNRcmmYLugrRjJlBtWvRA=="
)

WANT="$(printf '%s\n' "${PKGS[@]}" | sha256sum | cut -c1-16)-v4"
if [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$WANT" ]; then
    echo "vendor files up to date ($OUT)"
    exit 0
fi

mkdir -p "$CACHE"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

for entry in "${PKGS[@]}"; do
    spec="${entry%% *}"
    integrity="${entry#* }"
    name="${spec%@*}"
    ver="${spec##*@}"
    tgz="$CACHE/${name//\//-}-$ver.tgz"
    if [ ! -f "$tgz" ]; then
        echo "Fetching $spec from npm..."
        (cd "$WORK" && npm pack "$spec" --silent >/dev/null)
        mv "$WORK"/*.tgz "$tgz"
    fi
    got="sha512-$(openssl dgst -sha512 -binary "$tgz" | base64 -w0)"
    if [ "$got" != "$integrity" ]; then
        echo "Integrity mismatch for $spec" >&2
        echo "  expected $integrity" >&2
        echo "  got      $got" >&2
        rm -f "$tgz"
        exit 1
    fi
    mkdir -p "$WORK/$name"
    tar xzf "$tgz" -C "$WORK/$name"
done

rm -rf "$OUT"
mkdir -p "$OUT/pyodide" "$OUT/sqljs"

# ---- CodeMirror: one JS bundle + one CSS bundle ----------------------------
CM="$WORK/codemirror/package"
ADDONS="mode/overlay mode/simple mode/multiplex edit/matchbrackets edit/closebrackets
edit/closetag edit/matchtags edit/trailingspace selection/active-line
selection/mark-selection search/searchcursor search/match-highlighter
scroll/annotatescrollbar search/matchesonscrollbar comment/comment
comment/continuecomment fold/foldcode fold/foldgutter fold/brace-fold
fold/indent-fold fold/xml-fold fold/markdown-fold fold/comment-fold
hint/show-hint hint/anyword-hint hint/javascript-hint hint/css-hint
hint/xml-hint hint/html-hint hint/sql-hint display/placeholder display/rulers
dialog/dialog"
# order matters: dependencies first (xml/js/css before htmlmixed, clike before php...)
MODES="meta xml javascript css htmlmixed clike python sql lua markdown gfm yaml go
rust scheme commonlisp clojure shell php ruby perl swift haskell r julia pascal
fortran erlang d dart groovy crystal mllike vb vbscript brainfuck coffeescript
cobol octave powershell tcl toml dockerfile sass stylus properties diff elm
smalltalk haxe cmake nginx protobuf verilog vhdl jsx pug handlebars"
{
    echo "/* CodeMirror 5.65.21 (MIT) - bundled for Code Studio */"
    cat "$CM/lib/codemirror.js"
    for a in $ADDONS; do echo; cat "$CM/addon/$a.js"; done
    echo; cat "$CM/keymap/sublime.js"
    for m in $MODES; do
        if [ "$m" = "meta" ]; then f="$CM/mode/meta.js"; else f="$CM/mode/$m/$m.js"; fi
        echo; cat "$f"
    done
} > "$OUT/codemirror.js"
THEMES="material-darker monokai dracula solarized nord ayu-dark gruvbox-dark
eclipse idea oceanic-next tomorrow-night-eighties darcula duotone-light
base16-light material-palenight"
{
    cat "$CM/lib/codemirror.css"
    for c in fold/foldgutter hint/show-hint dialog/dialog search/matchesonscrollbar; do
        echo; cat "$CM/addon/$c.css"
    done
    for t in $THEMES; do echo; cat "$CM/theme/$t.css"; done
} > "$OUT/codemirror.css"
cp "$CM/LICENSE" "$OUT/LICENSE.codemirror.txt"

# ---- Pyodide (Python 3.14 + standard library) -------------------------------
PY="$WORK/pyodide/package"
cp "$PY/pyodide.mjs" "$PY/pyodide.asm.mjs" "$PY/pyodide.asm.wasm" \
   "$PY/python_stdlib.zip" "$PY/pyodide-lock.json" "$OUT/pyodide/"
cp "$PY/pyodide.js" "$OUT/pyodide/"

# ---- sql.js, fengari, marked, typescript, js-yaml ----------------------------
cp "$WORK/sql.js/package/dist/sql-wasm.js" "$WORK/sql.js/package/dist/sql-wasm.wasm" "$OUT/sqljs/"
cp "$WORK/fengari-web/package/dist/fengari-web.js" "$OUT/fengari-web.js"
cp "$WORK/marked/package/lib/marked.umd.js" "$OUT/marked.umd.js"
cp "$WORK/typescript/package/lib/typescript.js" "$OUT/typescript.js"
# js-yaml marks tabs in error snippets with an arrow glyph; use spaces instead
# (and its grammar comments use a double arrow; plain ASCII keeps the glyph gate green)
sed -e "s/replace(\/\\\\t\/g, '\xe2\x86\x92')/replace(\/\\\\t\/g, '  ')/" \
    -e "s/\xe2\x87\x92/=>/g" \
    "$WORK/js-yaml/package/dist/js-yaml.js" > "$OUT/js-yaml.js"

# strip source-map references (maps are not shipped)
find "$OUT" -name '*.js' -o -name '*.mjs' | while read -r f; do
    sed -i 's|^//# sourceMappingURL=.*$||' "$f"
done

echo "$WANT" > "$STAMP"
echo "vendor files ready:"
du -sh "$OUT"/* | sed 's/^/  /'
