#!/usr/bin/env bash
# ============================================================================
# Code Studio - Android APK build (offline toolchain; vendor libs from npm).
#
# Advanced code editor that runs code: CodeMirror editor with tabs, projects,
# folders, regex find/replace, snippets, themes and a symbol keys bar; offline
# runners for Python 3 (Pyodide), JavaScript, TypeScript, C, Lua, SQL (SQLite),
# Scheme, BASIC, Brainfuck, Shell, HTML/CSS/JS live preview, Markdown, JSON and
# YAML; 30+ more languages (Java, C++, Go, Rust, C#, Kotlin...) online via
# Wandbox. Interactive input() through the app's loopback server.
#
# Pipeline:
#   1. Fetch pinned vendor libs (fetch-vendor.sh, sha512 checked, cached),
#      unit tests, stage web app to assets/www, write build.json, emoji gate
#   2. ecj Java -> .class            (against android.jar API 34)
#   3. d8 .class -> classes.dex      (min-api 23)
#   4. aapt2 compile/link resources + manifest -> unsigned APK (+ assets)
#   5. python pack_apk.py: align + add classes.dex
#   6. apksigner: v1+v2 sign + verify with the debug keystore
#
# Output: android-codeeditor/app/build/CodeStudio-1.0.apk
#         (also copied to the repo root as CodeStudio.apk)
# ============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
TOOLS="$ROOT/android/tools"
APP="$HERE/app"
BUILD="$APP/build"
WEB="$HERE/web"
WWW="$APP/src/main/assets/www"
VENV="${APK_VENV:-$HOME/apk-venv}"

# --- Java runtime for the Java tools (d8 / ecj / apksigner) ----------------
if command -v java >/dev/null 2>&1; then
    JAVA="$(command -v java)"
else
    if [ ! -x "$VENV/bin/python" ]; then
        python3 -m venv "$VENV"
        "$VENV/bin/pip" install --quiet jdk4py
    fi
    JAVA="$("$VENV/bin/python" -c 'import jdk4py, os; print(os.path.join(jdk4py.JAVA_HOME, "bin", "java"))')"
fi
echo "Using Java: $JAVA ($("$JAVA" -version 2>&1 | head -1))"

# --- shared toolchain -------------------------------------------------------
if [ ! -f "$TOOLS/d8.jar" ] || [ ! -x "$TOOLS/aapt2" ]; then
    "$ROOT/android/fetch-tools.sh"
fi

# --- version: every commit gets a higher versionCode -----------------------
# versionCode = minutes since 2023-11-14 of the source commit, so each change
# merged to main is published with a larger code than any installed build and
# the in-app updater (Updater.java) offers it automatically.
VERSION_NAME="${CODESTUDIO_VERSION_NAME:-1.1}"
BUILD_COMMIT="${GITHUB_SHA:-$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)}"
COMMIT_TIME="$(git -C "$ROOT" log -1 --format=%ct 2>/dev/null || date +%s)"
VERSION_CODE="${CODESTUDIO_VERSION_CODE:-$(( (COMMIT_TIME - 1700000000) / 60 ))}"
echo "Version: $VERSION_NAME (code $VERSION_CODE, commit $BUILD_COMMIT)"

echo "==> [1/6] Vendor libraries, unit tests, staging assets"
"$HERE/fetch-vendor.sh"
node "$WEB/codestudio.test.cjs"

rm -rf "$WWW"
mkdir -p "$WWW"
cp "$WEB/index.html" "$WEB/styles.css" "$WEB/favicon.svg" "$WEB/icons.js" "$WEB/langs.js" "$WEB/autofill.js" \
   "$WEB/core.js" "$WEB/runner.js" "$WEB/app.js" "$WEB/worker.js" "$WEB/pyworker.mjs" "$WWW/"
cp -R "$WEB/interp" "$WWW/interp"
cp -R "$WEB/vendor" "$WWW/vendor"
rm -f "$WWW/vendor/.stamp"* 2>/dev/null || true
printf '{"code":%s,"name":"%s","commit":"%s","time":"%s"}\n' "$VERSION_CODE" "$VERSION_NAME" "$BUILD_COMMIT" \
    "$(date -u -d "@$COMMIT_TIME" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u +%Y-%m-%dT%H:%M:%SZ)" > "$WWW/build.json"
find "$WWW" \( -name '.DS_Store' -o -name '*.map' -o -name '*.d.ts' \) -delete 2>/dev/null || true
echo "Staged assets: $(du -sh "$WWW" | cut -f1)"

# UI, data and bundled libraries must not contain emoji/symbol glyphs
python3 "$ROOT/scripts/check_no_emoji.py" "$WEB/index.html" "$WEB/styles.css" "$WEB/icons.js" "$WEB/langs.js" "$WEB/autofill.js" \
    "$WEB/core.js" "$WEB/runner.js" "$WEB/app.js" "$WEB/worker.js" "$WEB/pyworker.mjs" "$WEB/interp" \
    "$WWW" "$APP/src/main/java" "$APP/src/main/res" "$APP/src/main/AndroidManifest.xml"

echo "==> [2/6] Compiling Java sources (ecj, against android.jar API 34)"
rm -rf "$BUILD/classes"
mkdir -p "$BUILD/classes"
# shellcheck disable=SC2046
"$JAVA" -jar "$TOOLS/ecj.jar" -nowarn -proc:none -encoding UTF-8 \
    -source 1.8 -target 1.8 \
    -bootclasspath "$TOOLS/android.jar" \
    -cp "$TOOLS/android.jar" \
    -d "$BUILD/classes" \
    $(find "$APP/src/main/java" -name '*.java')

echo "==> [3/6] Dexing with d8 (min-api 23)"
rm -rf "$BUILD/dex"
mkdir -p "$BUILD/dex"
# shellcheck disable=SC2046
"$JAVA" -cp "$TOOLS/d8.jar" com.android.tools.r8.D8 \
    --release --min-api 23 --lib "$TOOLS/android.jar" \
    --output "$BUILD/dex" \
    $(find "$BUILD/classes" -name '*.class')

echo "==> [4/6] Packaging resources/manifest (aapt2)"
rm -f "$BUILD/res.zip" "$BUILD/unsigned.apk" "$BUILD/aligned.apk" "$BUILD"/CodeStudio-*.apk
"$TOOLS/aapt2" compile --dir "$APP/src/main/res" -o "$BUILD/res.zip"
"$TOOLS/aapt2" link -o "$BUILD/unsigned.apk" \
    -I "$TOOLS/android.jar" \
    --manifest "$APP/src/main/AndroidManifest.xml" \
    --min-sdk-version 23 --target-sdk-version 34 \
    --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
    "$BUILD/res.zip" \
    -A "$APP/src/main/assets"

echo "==> [5/6] Aligning + adding classes.dex (pack_apk.py)"
python3 "$TOOLS/pack_apk.py" "$BUILD/unsigned.apk" "$BUILD/dex/classes.dex" "$BUILD/aligned.apk"

echo "==> [6/6] Signing (apksigner, v1+v2, debug key)"
"$JAVA" -jar "$TOOLS/apksigner.jar" sign \
    --ks "$TOOLS/debug.keystore" \
    --ks-key-alias androiddebugkey \
    --ks-pass pass:android \
    --key-pass pass:android \
    --v1-signing-enabled true --v2-signing-enabled true \
    --out "$BUILD/CodeStudio-1.0.apk" \
    "$BUILD/aligned.apk"

echo "==> Verifying signature"
"$JAVA" -jar "$TOOLS/apksigner.jar" verify --verbose --print-certs "$BUILD/CodeStudio-1.0.apk" | head -12

echo "==> APK badging"
"$TOOLS/aapt2" dump badging "$BUILD/CodeStudio-1.0.apk" > "$BUILD/badging.txt" || true
head -25 "$BUILD/badging.txt"

cp "$BUILD/CodeStudio-1.0.apk" "$ROOT/CodeStudio.apk"
echo
echo "DONE: $BUILD/CodeStudio-1.0.apk ($(du -h "$BUILD/CodeStudio-1.0.apk" | cut -f1))"
echo "      (also copied to $ROOT/CodeStudio.apk)"
