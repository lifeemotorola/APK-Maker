#!/usr/bin/env bash
# ============================================================================
# WoodCraft Studio - fetch + bundle the 3D workshop renderer (vendor files).
#
#   three@0.187.0   WebGL renderer + OrbitControls  (MIT)
#   esbuild@0.28.2  bundler used at build time only (not shipped)
#
# Both come from registry.npmjs.org with pinned versions; the three tarball is
# verified against its pinned sha512 integrity before use. Only the classes in
# vendor-src/three-entry.mjs are bundled (tree-shaken, minified, ES2018) into
#
#   android-woodcraft/web/vendor/three.min.js   (gitignored, global THREE)
#
# Tarballs are cached in .cache/elecsim-npm/ (shared with ElecSim, same pinned
# three tarball) so rebuilds stay offline. The app
# itself never touches the network for 3D: the bundle ships inside the APK.
# ============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CACHE="${WOODCRAFT_NPM_CACHE:-$ROOT/.cache/elecsim-npm}"
OUT="$HERE/web/vendor"
STAMP="$OUT/.stamp"

THREE_SPEC="three@0.187.0"
THREE_SHA="sha512-Qiu7R+Cmh8CstZsY1uJOSWnVlfo7ZtNLV7mF8Jltk3LB3AtDu9cRZlcnRKkAk8Y4z6KKw35z7Y7Urd7jWY8etA=="
ESBUILD_SPEC="esbuild@0.28.2"

WANT="$( (echo "$THREE_SPEC $THREE_SHA $ESBUILD_SPEC"; cat "$HERE/vendor-src/three-entry.mjs") | sha256sum | cut -c1-16)-v1"
if [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$WANT" ] && [ -s "$OUT/three.min.js" ]; then
    echo "vendor files up to date ($OUT)"
    exit 0
fi

mkdir -p "$CACHE"
TGZ="$CACHE/three-0.187.0.tgz"
if [ ! -f "$TGZ" ]; then
    echo "Fetching $THREE_SPEC from npm..."
    (cd "$CACHE" && npm pack "$THREE_SPEC" --silent >/dev/null)
fi
GOT="sha512-$(openssl dgst -sha512 -binary "$TGZ" | base64 -w0)"
if [ "$GOT" != "$THREE_SHA" ]; then
    echo "Integrity mismatch for $THREE_SPEC" >&2
    exit 1
fi

# esbuild (build tool only) installed once into the cache with an exact version.
EB="$CACHE/esbuild"
if [ ! -x "$EB/node_modules/.bin/esbuild" ]; then
    echo "Installing $ESBUILD_SPEC (build tool)..."
    mkdir -p "$EB"
    (cd "$EB" && [ -f package.json ] || echo '{"name":"woodcraft-vendor-tools","private":true}' > "$EB/package.json")
    (cd "$EB" && npm install --silent --no-audit --no-fund --save-exact "$ESBUILD_SPEC" >/dev/null)
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/node_modules/three"
tar -xzf "$TGZ" -C "$WORK/node_modules/three" --strip-components=1
cp "$HERE/vendor-src/three-entry.mjs" "$WORK/entry.mjs"

rm -rf "$OUT"
mkdir -p "$OUT"
"$EB/node_modules/.bin/esbuild" "$WORK/entry.mjs" --bundle --minify --format=iife --global-name=THREE \
    --target=es2018 --legal-comments=none --log-level=warning --outfile="$OUT/three.min.js"
cp "$WORK/node_modules/three/LICENSE" "$OUT/LICENSE.three.txt"
echo "$WANT" > "$STAMP"
echo "three.js bundled: $OUT/three.min.js ($(du -h "$OUT/three.min.js" | cut -f1))"
