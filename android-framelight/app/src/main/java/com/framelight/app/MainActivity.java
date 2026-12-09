package com.framelight.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Log;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.IOException;

/**
 * Framelight Studio — Android shell.
 *
 * Serves the bundled web app (assets/www) from a real loopback HTTP server
 * ({@link LocalServer}) so the WebView gets standard HTTP semantics. The app
 * itself has no Cloudflare credentials: the user pastes their own Worker URL
 * and STUDIO_API_KEY, which are stored in the WebView's localStorage and only
 * ever sent to that origin over HTTPS.
 *
 * Hardware BACK walks the in-app stack via window.__back(); at the root it
 * exits like a normal APK. Downloads go through the system DownloadManager.
 */
public class MainActivity extends Activity {

    public static final String TAG = "Framelight";

    private WebView webView;
    private LocalServer server;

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
        webView.setLayoutParams(new android.view.ViewGroup.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);

        // Downloads (token URLs minted by the user's own backend) go to the
        // system DownloadManager, which handles the file without us requesting
        // storage access on modern Android.
        webView.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface
            public void download(final String url, final String filename) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        startDownload(url, filename);
                    }
                });
            }
        }, "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String scheme = u.getScheme();
                if (scheme != null && (scheme.equals("http") || scheme.equals("https"))) {
                    String host = u.getHost();
                    if (host == null) return true;
                    // stay inside the app: loopback only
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

        // Android 13+ shows a notification when a download completes; ask politely.
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 42);
        }

        if (port > 0) {
            webView.loadUrl("http://127.0.0.1:" + port + "/");
        } else {
            webView.loadData("<h1 style=\"font:600 22px system-ui;padding:40px\">"
                    + "The local server could not start.</h1>", "text/html", "UTF-8");
        }
    }

    private void startDownload(String url, String filename) {
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme();
            if (scheme == null || !(scheme.equals("https") || scheme.equals("http"))) {
                Toast.makeText(this, "Unsupported download link.", Toast.LENGTH_LONG).show();
                return;
            }
            String safe = filename == null ? "framelight-video.mp4"
                    : filename.replaceAll("[^A-Za-z0-9._-]", "_");
            if (!safe.toLowerCase(java.util.Locale.US).endsWith(".mp4")) safe += ".mp4";
            DownloadManager.Request request = new DownloadManager.Request(uri);
            request.setTitle("Framelight Studio video");
            request.setDescription(safe);
            request.setMimeType("video/mp4");
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(true);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safe);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) {
                Toast.makeText(this, "Download manager is unavailable on this device.", Toast.LENGTH_LONG).show();
                return;
            }
            manager.enqueue(request);
            Toast.makeText(this, "Download started — check Downloads.", Toast.LENGTH_LONG).show();
        } catch (Throwable t) {
            Log.e(TAG, "download failed", t);
            Toast.makeText(this, "Download failed: " + t.getMessage(), Toast.LENGTH_LONG).show();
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
