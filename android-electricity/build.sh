#!/usr/bin/env bash
# ============================================================================
# ElecSim — Android APK build (fully offline toolchain).
#
# Real-time interactive electricity simulator + structured course from beginner
# to pro: Modified Nodal Analysis (DC + AC phasors), 34 lessons, 27 live
# circuits, free-build Sandbox, oscilloscope, quizzes, 34-question final exam,
# printable certificate, and 7-chapter reference handbook.
#
# Pipeline:
#   1. Test engine, generate + validate course data, stage web app, emoji gate
#   2. ecj Java -> .class            (against android.jar API 34)
#   3. d8 .class -> classes.dex      (min-api 23)
#   4. aapt2 compile/link resources + manifest -> unsigned APK (+ assets)
#   5. python pack_apk.py: align + add classes.dex
#   6. apksigner: v1+v2 sign + verify with the debug keystore
#
# Output: android-electricity/app/build/ElecSim-1.0.apk
#         (also copied to the repo root as ElecSim.apk)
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
VERSION_NAME="${ELECSIM_VERSION_NAME:-3.0}"
BUILD_COMMIT="${GITHUB_SHA:-$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)}"
COMMIT_TIME="$(git -C "$ROOT" log -1 --format=%ct 2>/dev/null || date +%s)"
VERSION_CODE="${ELECSIM_VERSION_CODE:-$(( (COMMIT_TIME - 1700000000) / 60 ))}"
echo "Version: $VERSION_NAME (code $VERSION_CODE, commit $BUILD_COMMIT)"

echo "==> [1/6] Testing MNA engine, generating + validating course, staging assets"
node "$WEB/engine.test.cjs"
node "$WEB/workshop.test.cjs"
node "$WEB/appliances.test.cjs"
node "$WEB/energy.test.cjs"
node "$WEB/gym.test.cjs"
node "$WEB/house.test.cjs"

# 3D house renderer: pinned three.js, bundled offline into web/vendor/
"$HERE/fetch-vendor.sh"

rm -rf "$WWW"
mkdir -p "$WWW/data"
cp "$WEB/index.html" "$WEB/styles.css" "$WEB/icons.js" "$WEB/engine.js" "$WEB/appliances.js" "$WEB/energy.js" "$WEB/gym.js" "$WEB/tools.js" "$WEB/workshop.js" "$WEB/practice.js" "$WEB/wclass.js" "$WEB/house.js" "$WEB/house3d.js" "$WEB/app.js" "$WEB/favicon.svg" "$WWW/"
cp -R "$WEB/img" "$WWW/img"
mkdir -p "$WWW/vendor"
cp "$WEB/vendor/three.min.js" "$WEB/vendor/LICENSE.three.txt" "$WWW/vendor/"
printf '{"code":%s,"name":"%s","commit":"%s","time":"%s"}\n' "$VERSION_CODE" "$VERSION_NAME" "$BUILD_COMMIT" \
    "$(date -u -d "@$COMMIT_TIME" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u +%Y-%m-%dT%H:%M:%SZ)" > "$WWW/build.json"

node "$WEB/gen_course.js" "$WWW/data"
node "$WEB/test_course.js" "$WWW/data"
node "$WEB/test_ui.cjs" "$WWW/data"

find "$WWW" -name '.DS_Store' -delete 2>/dev/null || true

# UI and data must use inline SVG icons, never emoji/symbol glyphs
python3 "$ROOT/scripts/check_no_emoji.py" "$WEB" "$WWW" "$APP/src/main"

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
rm -f "$BUILD/res.zip" "$BUILD/unsigned.apk" "$BUILD/aligned.apk" "$BUILD"/ElecSim-*.apk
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
    --out "$BUILD/ElecSim-1.0.apk" \
    "$BUILD/aligned.apk"

echo "==> Verifying signature"
"$JAVA" -jar "$TOOLS/apksigner.jar" verify --print-certs "$BUILD/ElecSim-1.0.apk"

echo "==> APK badging"
"$TOOLS/aapt2" dump badging "$BUILD/ElecSim-1.0.apk" > "$BUILD/badging.txt" || true
head -25 "$BUILD/badging.txt"

cp "$BUILD/ElecSim-1.0.apk" "$ROOT/ElecSim.apk"
echo
echo "DONE: $BUILD/ElecSim-1.0.apk"
echo "      (also copied to $ROOT/ElecSim.apk)"
