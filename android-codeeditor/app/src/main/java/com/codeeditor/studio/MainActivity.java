package com.codeeditor.studio;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Code Studio - Android shell.
 *
 * Starts a loopback HTTP server ({@link LocalServer} bound to 127.0.0.1 on an
 * ephemeral port) serving the bundled code editor and its offline language
 * runtimes (JavaScript, TypeScript, Python via Pyodide, SQLite, Lua, Scheme,
 * BASIC, mini C, Brainfuck, shell) from assets/www, and points the WebView at
 * http://127.0.0.1:&lt;port&gt;/ .
 *
 * The WebView may call HTTPS APIs (the optional online compilers on
 * wandbox.org for Java, C++, Go, Rust and 30+ more languages), but it never
 * navigates away from the app. Files are imported/exported with the system
 * document picker, so no storage permission is needed.
 */
public class MainActivity extends Activity {

    public static final String TAG = "CodeStudio";
    private static final int REQ_CHOOSE = 501;
    private static final int REQ_SAVE = 502;
    private static final int MAX_IMPORT_BYTES = 8 * 1024 * 1024;

    private WebView webView;
    private LocalServer server;

    private ValueCallback<Uri[]> chooserCallback;
    private byte[] pendingSave;
    private String pendingSaveName;
    private volatile String incoming;

    // ---- in-app updates (see Updater) ----
    private static final long FOREGROUND_CHECK_MS = 10L * 60L * 1000L;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private volatile JSONObject lastResult;
    private volatile File readyApk;
    private volatile boolean busy;
    private boolean installAfterPermission;
    private boolean openUpdateOnLoad;
    private final Runnable periodicCheck = new Runnable() {
        @Override
        public void run() {
            if (Updater.autoEnabled(MainActivity.this)) checkAsync(false);
            ui.postDelayed(this, FOREGROUND_CHECK_MS);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        server = new LocalServer(this);
        int port = -1;
        try {
            port = server.start();
        } catch (IOException e) {
            Log.e(TAG, "local server failed to start", e);
        }

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);

        webView.addJavascriptInterface(new HostBridge(), "Android");

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public String info() {
                JSONObject o = Updater.info(MainActivity.this);
                try {
                    o.put("bridge", true);
                    o.put("busy", busy);
                    o.put("ready", readyApk != null);
                    o.put("openUpdate", openUpdateOnLoad);
                    openUpdateOnLoad = false;
                } catch (Exception ignored) { }
                return o.toString();
            }

            @JavascriptInterface
            public void check(boolean force) { checkAsync(force); }

            @JavascriptInterface
            public void download() { downloadAsync(); }

            @JavascriptInterface
            public void install() { ui.post(new Runnable() { @Override public void run() { installNow(); } }); }

            @JavascriptInterface
            public void setAuto(boolean on) {
                Updater.prefs(MainActivity.this).edit().putBoolean("auto", on).apply();
                Updater.schedule(MainActivity.this);
            }
        }, "CodeUpdater");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String scheme = u.getScheme();
                if (scheme != null && (scheme.equals("http") || scheme.equals("https"))) {
                    String host = u.getHost();
                    if (!"127.0.0.1".equals(host) && !"localhost".equals(host)) return true;
                    return false;
                }
                // about:srcdoc / blob: previews stay inside, everything else is blocked
                return !(scheme != null && (scheme.equals("about") || scheme.equals("blob") || scheme.equals("data")));
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                Log.d(TAG, "JS[" + consoleMessage.sourceId() + ":" + consoleMessage.lineNumber() + "] "
                        + consoleMessage.message());
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (chooserCallback != null) chooserCallback.onReceiveValue(null);
                chooserCallback = callback;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                        params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(i, REQ_CHOOSE);
                } catch (Exception e) {
                    chooserCallback = null;
                    return false;
                }
                return true;
            }
        });

        handleIntent(getIntent());
        Updater.schedule(this);
        askNotificationPermissionOnce();

        if (port > 0) {
            webView.loadUrl("http://127.0.0.1:" + port + "/");
        } else {
            webView.loadData("<h1 style='font:600 22px system-ui;padding:40px'>"
                    + "The local server could not start.</h1>", "text/html", "UTF-8");
        }
    }

    /** JavaScript bridge: window.Android */
    private class HostBridge {
        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public void haptic(final int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null && v.hasVibrator()) {
                    int dur = Math.max(5, Math.min(80, ms));
                    if (Build.VERSION.SDK_INT >= 26) {
                        v.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        v.vibrate(dur);
                    }
                }
            } catch (Throwable t) {
                Log.w(TAG, "haptic unavailable", t);
            }
        }

        @JavascriptInterface
        public void copyText(final String label, final String text) {
            ui.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null) cm.setPrimaryClip(ClipData.newPlainText(
                                label != null ? label : "Code Studio", text != null ? text : ""));
                    } catch (Throwable t) {
                        Log.w(TAG, "clipboard copy failed", t);
                    }
                }
            });
        }

        @JavascriptInterface
        public String pasteText() {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip().getItemCount() > 0) {
                    CharSequence t = cm.getPrimaryClip().getItemAt(0).coerceToText(MainActivity.this);
                    return t == null ? "" : t.toString();
                }
            } catch (Throwable t) {
                Log.w(TAG, "clipboard paste failed", t);
            }
            return "";
        }

        @JavascriptInterface
        public void shareText(final String title, final String text) {
            ui.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType("text/plain");
                        if (title != null) send.putExtra(Intent.EXTRA_SUBJECT, title);
                        send.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                        startActivity(Intent.createChooser(send, title != null ? title : "Share code"));
                    } catch (Throwable t) {
                        Log.w(TAG, "share failed", t);
                    }
                }
            });
        }

        /** Save bytes (base64) to a user-chosen document via the system picker. */
        @JavascriptInterface
        public void saveFile(final String name, final String mime, final String base64) {
            ui.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        pendingSave = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
                        pendingSaveName = name == null ? "file.txt" : name;
                        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                        i.addCategory(Intent.CATEGORY_OPENABLE);
                        i.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                        i.putExtra(Intent.EXTRA_TITLE, pendingSaveName);
                        startActivityForResult(i, REQ_SAVE);
                    } catch (Throwable t) {
                        pendingSave = null;
                        hostEvent("saved", "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(t.getMessage())) + "}");
                    }
                }
            });
        }

        /** A file or text shared/opened into the app ({name,text}) or "". */
        @JavascriptInterface
        public String takeIncoming() {
            String s = incoming;
            incoming = null;
            return s == null ? "" : s;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_CHOOSE) {
            if (chooserCallback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    ClipData cd = data.getClipData();
                    result = new Uri[cd.getItemCount()];
                    for (int i = 0; i < cd.getItemCount(); i++) result[i] = cd.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            chooserCallback.onReceiveValue(result);
            chooserCallback = null;
        } else if (requestCode == REQ_SAVE) {
            final byte[] bytes = pendingSave;
            final String name = pendingSaveName;
            pendingSave = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || bytes == null) {
                hostEvent("saved", "{\"ok\":false,\"cancelled\":true}");
                return;
            }
            final Uri uri = data.getData();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    OutputStream os = null;
                    try {
                        os = getContentResolver().openOutputStream(uri, "wt");
                        if (os == null) throw new IOException("cannot open destination");
                        os.write(bytes);
                        os.flush();
                        hostEvent("saved", "{\"ok\":true,\"name\":" + JSONObject.quote(name) + "}");
                    } catch (Throwable t) {
                        hostEvent("saved", "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(t.getMessage())) + "}");
                    } finally {
                        try { if (os != null) os.close(); } catch (IOException ignored) { }
                    }
                }
            }, "codestudio-save").start();
        }
    }

    /** Accept text shared to the app or a text/code file opened with it. */
    private void handleIntent(Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (Updater.ACTION_SHOW_UPDATE.equals(action) || Updater.ACTION_INSTALL_STATUS.equals(action)) {
            handleUpdateIntent(intent);
            return;
        }
        try {
            String name = null;
            String text = null;
            if (Intent.ACTION_SEND.equals(action)) {
                Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (stream != null) {
                    name = displayName(stream);
                    text = readText(stream);
                } else {
                    CharSequence cs = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                    text = cs == null ? null : cs.toString();
                    String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                    name = subject != null && subject.matches("[\\w .-]{1,60}\\.[A-Za-z0-9]{1,8}") ? subject : "shared.txt";
                }
            } else if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
                name = displayName(intent.getData());
                text = readText(intent.getData());
            }
            if (text != null) {
                JSONObject o = new JSONObject();
                o.put("name", name == null ? "opened.txt" : name);
                o.put("text", text);
                incoming = o.toString();
                hostEvent("incoming", "{}");
            }
        } catch (Throwable t) {
            Log.w(TAG, "could not read incoming file", t);
        }
    }

    private String displayName(Uri uri) {
        String name = null;
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Throwable ignored) {
        } finally {
            if (c != null) c.close();
        }
        if (name == null) name = uri.getLastPathSegment();
        return name;
    }

    private String readText(Uri uri) throws IOException {
        InputStream in = getContentResolver().openInputStream(uri);
        if (in == null) return null;
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_IMPORT_BYTES) throw new IOException("file too large");
            }
            return new String(out.toByteArray(), "UTF-8");
        } finally {
            in.close();
        }
    }

    /** Deliver a host event to the web UI: window.CodeHost.onEvent(type, json). */
    private void hostEvent(final String type, final String json) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (webView == null) return;
                webView.evaluateJavascript("window.CodeHost && window.CodeHost.onEvent("
                        + JSONObject.quote(type) + "," + JSONObject.quote(json) + ")", null);
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        ui.removeCallbacks(periodicCheck);
        long since = System.currentTimeMillis() - Updater.prefs(this).getLong("lastCheck", 0);
        ui.postDelayed(periodicCheck, since > 2 * 60 * 1000 ? 4000 : FOREGROUND_CHECK_MS);
        if (installAfterPermission && Updater.canInstall(this)) {
            installAfterPermission = false;
            installNow();
        }
    }

    @Override
    protected void onPause() {
        ui.removeCallbacks(periodicCheck);
        if (webView != null) {
            webView.evaluateJavascript("window.__flushSave && window.__flushSave()", null);
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent);
    }

    /* ------------------------------ updates ------------------------------- */

    private void handleUpdateIntent(Intent intent) {
        if (Updater.ACTION_SHOW_UPDATE.equals(intent.getAction())) {
            openUpdateOnLoad = true;
            emit("open", "{}");
        } else if (Updater.ACTION_INSTALL_STATUS.equals(intent.getAction())) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -999);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) {
                    try { startActivity(confirm); } catch (Exception e) { emitError("Could not open the installer: " + e.getMessage()); }
                }
                emit("installing", "{}");
            } else if (status == PackageInstaller.STATUS_SUCCESS) {
                emit("installed", "{}");
            } else {
                String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                busy = false;
                emitError(status == PackageInstaller.STATUS_FAILURE_ABORTED
                        ? "Installation cancelled. Tap Install to try again."
                        : "Installation failed" + (msg != null ? ": " + msg : "."));
            }
        }
    }

    private void checkAsync(final boolean force) {
        if (busy) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    JSONObject r = Updater.check(MainActivity.this);
                    lastResult = r;
                    emit("result", r.toString());
                    if (r.optBoolean("available")) Updater.maybeNotify(MainActivity.this, r);
                } catch (Throwable t) {
                    if (force) emitError("Could not reach the update server. Check your internet connection. (" + t.getMessage() + ")");
                    else emit("offline", "{}");
                }
            }
        }, "codestudio-update-check").start();
    }

    private void downloadAsync() {
        if (busy) return;
        busy = true;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    JSONObject r = lastResult;
                    if (r == null || !r.optBoolean("available")) r = Updater.check(MainActivity.this);
                    if (!r.optBoolean("available")) { busy = false; emit("result", r.toString()); return; }
                    readyApk = Updater.download(MainActivity.this, r.getJSONObject("latest"), new Updater.Progress() {
                        @Override
                        public void onProgress(long done, long total) {
                            emit("progress", "{\"done\":" + done + ",\"total\":" + total + "}");
                        }
                    });
                    busy = false;
                    emit("ready", "{}");
                    ui.post(new Runnable() { @Override public void run() { installNow(); } });
                } catch (Throwable t) {
                    busy = false;
                    emitError(t.getMessage() != null ? t.getMessage() : "Download failed.");
                }
            }
        }, "codestudio-update-download").start();
    }

    private void installNow() {
        final File apk = readyApk;
        if (apk == null || !apk.isFile()) { downloadAsync(); return; }
        if (!Updater.canInstall(this)) {
            installAfterPermission = true;
            emit("permission", "{}");
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())));
            } catch (Exception e) {
                emitError("Allow 'Install unknown apps' for Code Studio in Android Settings, then tap Install.");
            }
            return;
        }
        busy = true;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    Updater.cancelNotification(MainActivity.this);
                    Updater.install(MainActivity.this, apk);
                    emit("installing", "{}");
                } catch (Throwable t) {
                    emitError("Installation failed: " + t.getMessage());
                } finally {
                    busy = false;
                }
            }
        }, "codestudio-update-install").start();
    }

    private void askNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) return;
        if (Updater.prefs(this).getBoolean("askedNotify", false)) return;
        Updater.prefs(this).edit().putBoolean("askedNotify", true).apply();
        try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 77); } catch (Exception ignored) { }
    }

    private void emitError(String msg) {
        emit("error", "{\"message\":" + JSONObject.quote(msg == null ? "Update failed." : msg) + "}");
    }

    /** Deliver an updater event to the web UI: window.CodeUpdate.onEvent(type, json). */
    private void emit(final String type, final String json) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (webView == null) return;
                webView.evaluateJavascript("window.CodeUpdate && window.CodeUpdate.onEvent("
                        + JSONObject.quote(type) + "," + JSONObject.quote(json) + ")", null);
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.__back ? (window.__back() ? '1' : '0') : '0'",
                    new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            boolean handled = "\"1\"".equals(value);
                            if (!handled) MainActivity.super.onBackPressed();
                        }
                    });
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacks(periodicCheck);
        if (server != null) {
            server.stop();
            server = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
