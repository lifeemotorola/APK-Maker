package com.accentcoach.app;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;

/**
 * Kolokwa Accent Coach — Android shell.
 *
 * Starts a loopback HTTP server ({@link LocalServer} on 127.0.0.1, random
 * port) that serves the bundled web app (assets/www) and points the WebView
 * at it. The web app handles all UI and recording via WebAudio/MediaRecorder
 * inside the WebView, using the RECORD_AUDIO permission granted here.
 *
 * External navigation is blocked so the app stays fully offline.
 */
public class MainActivity extends Activity {

    public static final String TAG = "AccentCoach";

    private WebView webView;
    private LocalServer server;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 1);
        }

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
            public boolean hasAudioPermission() {
                return checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED;
            }

            @JavascriptInterface
            public void log(String msg) {
                Log.d(TAG, "page: " + msg);
            }

            @JavascriptInterface
            public String saveRecording(String base64Data, String fileName) {
                try {
                    java.io.File dir = new java.io.File(
                            getExternalFilesDir(null), "KolokwaCoach");
                    if (!dir.exists()) dir.mkdirs();
                    java.io.File out = new java.io.File(dir, fileName);
                    byte[] data = android.util.Base64.decode(
                            base64Data, android.util.Base64.NO_WRAP);
                    try (java.io.FileOutputStream fos = new java.io.FileOutputStream(out)) {
                        fos.write(data);
                    }
                    Log.d(TAG, "Saved recording: " + out.getAbsolutePath()
                            + " (" + data.length + " bytes)");
                    return fileName;
                } catch (Exception e) {
                    Log.e(TAG, "Failed to save recording: " + e.getMessage(), e);
                    return "";
                }
            }

            @JavascriptInterface
            public String getRecordingsPath() {
                java.io.File dir = new java.io.File(
                        getExternalFilesDir(null), "KolokwaCoach");
                if (!dir.exists()) dir.mkdirs();
                return dir.getAbsolutePath();
            }
        }, "AndroidBridge");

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

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                // Grant all requested resources (microphone) to the WebView.
                // This is required for navigator.mediaDevices.getUserMedia()
                // to work inside a WebView — the app-level RECORD_AUDIO
                // permission alone does not satisfy WebView's permission
                // gate.
                Log.d(TAG, "WebView permission request for: "
                        + java.util.Arrays.toString(request.getResources()));
                request.grant(request.getResources());
            }
        });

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
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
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
