#!/usr/bin/env bash
# ============================================================================
# Kolokwa Accent Coach — Android APK build (fully offline toolchain).
#
# Pipeline:
#   1. Staging the web app (index.html, styles.css, app.js, icons.js,
#      lame.min.js) into app/src/main/assets/www
#   2. Generating wordbank.js from wordbank.json (node web/gen_wordbank.js)
#   3. ecj (Eclipse compiler) Java -> .class   (compiled against android.jar)
#   4. d8 (R8) .class -> classes.dex
#   5. aapt2 compile/link resources + manifest -> unsigned APK (+ assets)
#   6. python pack_apk.py: align + add classes.dex
#   7. apksigner: v1+v2 sign with the debug keystore
#
# The WebView shell serves the app from a real loopback HTTP server
# (LocalServer on http://127.0.0.1:<port>/) — see MainActivity.java.
#
# Output: android-accentcoach/app/build/Kolokwa-Accent-Coach-1.0.apk
#         (also copied to the repo root as Kolokwa-Accent-Coach.apk)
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

if [ ! -f "$TOOLS/d8.jar" ] || [ ! -x "$TOOLS/aapt2" ]; then
    "$ROOT/android/fetch-tools.sh"
fi

echo "==> [1/5] Staging web app into APK assets"
rm -rf "$WWW"
mkdir -p "$WWW"

echo "==> [2/5] Generating wordbank.js from wordbank.json"
node "$WEB/gen_wordbank.js" "$WWW/wordbank.js"

cp "$WEB/index.html" "$WEB/styles.css" "$WEB/app.js" "$WEB/icons.js" "$WWW/"
cp "$WEB/lame.min.js" "$WWW/lame.min.js"

python3 "$ROOT/scripts/check_no_emoji.py" "$WEB" "$WWW"

echo "==> [3/5] Compiling Java sources (ecj, against android.jar API 34)"
rm -rf "$BUILD/classes"
mkdir -p "$BUILD/classes"
"$JAVA" -jar "$TOOLS/ecj.jar" -nowarn -proc:none -encoding UTF-8 \
    -source 1.8 -target 1.8 \
    -bootclasspath "$TOOLS/android.jar" \
    -cp "$TOOLS/android.jar" \
    -d "$BUILD/classes" \
    $(find "$APP/src/main/java" -name '*.java')

echo "==> [4/5] Dexing with d8 (min-api 23)"
rm -rf "$BUILD/dex"
mkdir -p "$BUILD/dex"
"$JAVA" -cp "$TOOLS/d8.jar" com.android.tools.r8.D8 \
    --release --min-api 23 --lib "$TOOLS/android.jar" \
    --output "$BUILD/dex" \
    $(find "$BUILD/classes" -name '*.class')

echo "==> [5/5] Packaging resources/manifest (aapt2)"
rm -f "$BUILD/res.zip" "$BUILD/unsigned.apk" "$BUILD/aligned.apk" "$BUILD"/Kolokwa-Accent-Coach-*.apk
"$TOOLS/aapt2" compile --dir "$APP/src/main/res" -o "$BUILD/res.zip"
"$TOOLS/aapt2" link -o "$BUILD/unsigned.apk" \
    -I "$TOOLS/android.jar" \
    --manifest "$APP/src/main/AndroidManifest.xml" \
    --min-sdk-version 23 --target-sdk-version 34 \
    --version-code 1 --version-name 1.0 \
    "$BUILD/res.zip" \
    -A "$APP/src/main/assets"

echo "==> Aligning + adding classes.dex (pack_apk.py)"
python3 "$TOOLS/pack_apk.py" "$BUILD/unsigned.apk" "$BUILD/dex/classes.dex" "$BUILD/aligned.apk"

echo "==> Signing (apksigner, v1+v2, debug key)"
"$JAVA" -jar "$TOOLS/apksigner.jar" sign \
    --ks "$TOOLS/debug.keystore" \
    --ks-key-alias androiddebugkey \
    --ks-pass pass:android \
    --key-pass pass:android \
    --out "$BUILD/Kolokwa-Accent-Coach-1.0.apk" \
    "$BUILD/aligned.apk"

echo "==> Verifying signature"
"$JAVA" -jar "$TOOLS/apksigner.jar" verify --print-certs "$BUILD/Kolokwa-Accent-Coach-1.0.apk"

echo "==> APK badging"
"$TOOLS/aapt2" dump badging "$BUILD/Kolokwa-Accent-Coach-1.0.apk" > "$BUILD/badging.txt" || true
head -25 "$BUILD/badging.txt"

cp "$BUILD/Kolokwa-Accent-Coach-1.0.apk" "$ROOT/Kolokwa-Accent-Coach.apk"
echo
echo "DONE: $BUILD/Kolokwa-Accent-Coach-1.0.apk"
echo "      (also copied to $ROOT/Kolokwa-Accent-Coach.apk)"
