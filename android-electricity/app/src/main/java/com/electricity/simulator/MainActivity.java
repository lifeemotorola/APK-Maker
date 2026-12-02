package com.electricity.simulator;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.print.PrintManager;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;

/**
 * ElecSim — Android offline shell.
 *
 * Starts a loopback HTTP server ({@link LocalServer} bound to 127.0.0.1 on an
 * ephemeral port) serving the bundled circuit simulator + interactive course
 * from assets/www, and points the WebView at http://127.0.0.1:&lt;port&gt;/ .
 *
 * Cleartext is permitted only for 127.0.0.1/localhost via
 * network_security_config.xml and external navigations are blocked, keeping the
 * app 100% offline. Progress and saved circuits persist on-device.
 */
public class MainActivity extends Activity {

    public static final String TAG = "ElecSim";

    private WebView webView;
    private LocalServer server;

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
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void printPage() {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                            pm.print("ElecSim Certificate",
                                    webView.createPrintDocumentAdapter("ElecSim-Certificate"), null);
                        } catch (Throwable t) {
                            Log.e(TAG, "print failed", t);
                        }
                    }
                });
            }

            @JavascriptInterface
            @SuppressWarnings("deprecation")
            public void haptic(final int ms) {
                try {
                    Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                    if (v != null && v.hasVibrator()) {
                        int dur = Math.max(8, Math.min(120, ms));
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
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                            if (cm != null) {
                                cm.setPrimaryClip(ClipData.newPlainText(
                                        label != null ? label : "ElecSim",
                                        text != null ? text : ""));
                            }
                        } catch (Throwable t) {
                            Log.w(TAG, "clipboard copy failed", t);
                        }
                    }
                });
            }

            @JavascriptInterface
            public void shareText(final String title, final String text) {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Intent send = new Intent(Intent.ACTION_SEND);
                            send.setType("text/plain");
                            if (title != null) send.putExtra(Intent.EXTRA_SUBJECT, title);
                            send.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                            startActivity(Intent.createChooser(send, title != null ? title : "Share from ElecSim"));
                        } catch (Throwable t) {
                            Log.w(TAG, "share failed", t);
                        }
                    }
                });
            }
        }, "Android");

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void notifyBack() {
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        webView.evaluateJavascript(
                                "window.__back ? (window.__back() ? '1' : '0') : '0'", null);
                    }
                });
            }
        }, "AndroidBridge");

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
        }, "ElecUpdater");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String scheme = u.getScheme();
                if (scheme != null && (scheme.equals("http") || scheme.equals("https"))) {
                    String host = u.getHost();
                    if (!"127.0.0.1".equals(host) && !"localhost".equals(host)) return true;
                }
                return false;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                Log.d(TAG, "JS[" + consoleMessage.sourceId() + ":" + consoleMessage.lineNumber() + "] "
                        + consoleMessage.message());
                return true;
            }
        });

        handleUpdateIntent(getIntent());
        Updater.schedule(this);
        askNotificationPermissionOnce();

        if (port > 0) {
            webView.loadUrl("http://127.0.0.1:" + port + "/");
        } else {
            webView.loadData("<h1 style='font:600 22px system-ui;padding:40px'>"
                    + "The local server could not start.</h1>", "text/html", "UTF-8");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        // Real-time: check as soon as the app is opened / returned to, then every 10 minutes.
        ui.removeCallbacks(periodicCheck);
        long since = System.currentTimeMillis() - Updater.prefs(this).getLong("lastCheck", 0);
        ui.postDelayed(periodicCheck, since > 2 * 60 * 1000 ? 1500 : FOREGROUND_CHECK_MS);
        if (installAfterPermission && Updater.canInstall(this)) {
            installAfterPermission = false;
            installNow();
        }
    }

    @Override
    protected void onPause() {
        ui.removeCallbacks(periodicCheck);
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleUpdateIntent(intent);
    }

    /* ------------------------------ updates ------------------------------- */

    private void handleUpdateIntent(Intent intent) {
        if (intent == null || intent.getAction() == null) return;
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
        }, "elecsim-update-check").start();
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
        }, "elecsim-update-download").start();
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
                emitError("Allow 'Install unknown apps' for ElecSim in Android Settings, then tap Install.");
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
        }, "elecsim-update-install").start();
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

    /** Deliver an updater event to the web UI: window.ElecUpdate.onEvent(type, json). */
    private void emit(final String type, final String json) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (webView == null) return;
                webView.evaluateJavascript("window.ElecUpdate && window.ElecUpdate.onEvent("
                        + JSONObject.quote(type) + "," + JSONObject.quote(json) + ")", null);
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.__back ? (window.__back() ? '1' : '0') : '0'",
                    new android.webkit.ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            boolean handled = "\"1\"".equals(value);
                            if (!handled) {
                                if (webView.canGoBack()) webView.goBack();
                                else MainActivity.super.onBackPressed();
                            }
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
