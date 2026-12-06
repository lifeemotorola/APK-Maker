package com.accentcoach.app;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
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

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.File;
import java.io.FileOutputStream;

/**
 * Kolokwa Accent Coach — Android shell.
 *
 * Starts a loopback HTTP server ({@link LocalServer} on 127.0.0.1, random
 * port) that serves the bundled web app (assets/www) and points the WebView
 * at it.
 *
 * Audio recording is done natively with {@link AudioRecord} (16 kHz mono
 * PCM_16BIT, VOICE_RECOGNITION source) — NOT via WebView getUserMedia, which
 * is unreliable across Android versions. The raw PCM is returned to the web
 * layer as base64, which encodes it to MP3 via lamejs and saves via the
 * native bridge to the KolokwaCoach/ directory.
 *
 * External navigation is blocked so the app stays fully offline.
 */
public class MainActivity extends Activity {

    public static final String TAG = "AccentCoach";

    private WebView webView;
    private LocalServer server;

    // Native recording
    private AudioRecord audioRecord;
    private boolean isRecording = false;
    private Thread readThread;
    private ByteArrayOutputStream pcmBuffer;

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

            /**
             * Start native audio recording.
             * Records 16 kHz mono PCM_16BIT from VOICE_RECOGNITION source.
             * Returns "ok" on success, or an error message on failure.
             */
            @JavascriptInterface
            public String startRecording() {
                try {
                    if (isRecording) return "already-recording";
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                            != PackageManager.PERMISSION_GRANTED) {
                        return "no-permission";
                    }

                    int sampleRate = 16000;
                    int channelConfig = AudioFormat.CHANNEL_IN_MONO;
                    int audioFormat = AudioFormat.ENCODING_PCM_16BIT;
                    int minBufferSize = AudioRecord.getMinBufferSize(
                            sampleRate, channelConfig, audioFormat);

                    if (minBufferSize <= 0) {
                        return "buffer-error: " + minBufferSize;
                    }

                    pcmBuffer = new ByteArrayOutputStream();
                    audioRecord = new AudioRecord(
                            MediaRecorder.AudioSource.VOICE_RECOGNITION,
                            sampleRate, channelConfig, audioFormat,
                            minBufferSize * 2);

                    if (audioRecord.getState() != AudioRecord.STATE_INITIALIZED) {
                        return "init-failed";
                    }

                    audioRecord.startRecording();
                    isRecording = true;

                    final ByteArrayOutputStream buffer = pcmBuffer;
                    final AudioRecord recorder = audioRecord;
                    readThread = new Thread(new Runnable() {
                        @Override
                        public void run() {
                            byte[] chunk = new byte[minBufferSize];
                            while (isRecording) {
                                int read = recorder.read(chunk, 0, chunk.length);
                                if (read > 0) {
                                    buffer.write(chunk, 0, read);
                                }
                            }
                        }
                    }, "accentcoach-audio-read");
                    readThread.setDaemon(true);
                    readThread.start();

                    Log.d(TAG, "Recording started (16kHz mono PCM)");
                    return "ok";
                } catch (Exception e) {
                    Log.e(TAG, "startRecording failed", e);
                    return "error: " + e.getMessage();
                }
            }

            /**
             * Stop native recording and return the raw PCM data as base64.
             * Returns "" on failure.
             */
            @JavascriptInterface
            public String stopRecording() {
                try {
                    if (!isRecording) return "";

                    isRecording = false;
                    if (audioRecord != null) {
                        try {
                            audioRecord.stop();
                        } catch (IllegalStateException ignored) {}
                        try {
                            audioRecord.release();
                        } catch (Exception ignored) {}
                        audioRecord = null;
                    }
                    if (readThread != null) {
                        try { readThread.join(2000); } catch (InterruptedException ignored) {}
                        readThread = null;
                    }

                    byte[] pcm = pcmBuffer.toByteArray();
                    pcmBuffer = null;

                    Log.d(TAG, "Recording stopped (" + pcm.length + " bytes PCM)");
                    return Base64.encodeToString(pcm, Base64.NO_WRAP);
                } catch (Exception e) {
                    Log.e(TAG, "stopRecording failed", e);
                    return "";
                }
            }

            @JavascriptInterface
            public boolean isRecording() {
                return isRecording;
            }

            /**
             * Save a base64-encoded MP3 file to the KolokwaCoach directory.
             */
            @JavascriptInterface
            public String saveRecording(String base64Data, String fileName) {
                try {
                    File dir = new File(
                            getExternalFilesDir(null), "KolokwaCoach");
                    if (!dir.exists()) dir.mkdirs();
                    File out = new File(dir, fileName);
                    byte[] data = Base64.decode(base64Data, Base64.NO_WRAP);
                    try (FileOutputStream fos = new FileOutputStream(out)) {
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
                File dir = new File(
                        getExternalFilesDir(null), "KolokwaCoach");
                if (!dir.exists()) dir.mkdirs();
                return dir.getAbsolutePath();
            }

            /**
             * List saved recordings in the KolokwaCoach directory.
             * Returns JSON array of file names.
             */
            @JavascriptInterface
            public String listRecordings() {
                try {
                    File dir = new File(
                            getExternalFilesDir(null), "KolokwaCoach");
                    if (!dir.exists()) return "[]";
                    File[] files = dir.listFiles(new java.io.FileFilter() {
                        @Override
                        public boolean accept(File f) {
                            return f.isFile() && f.getName().endsWith(".mp3");
                        }
                    });
                    if (files == null || files.length == 0) return "[]";
                    StringBuilder sb = new StringBuilder("[");
                    for (int i = 0; i < files.length; i++) {
                        if (i > 0) sb.append(",");
                        sb.append("\"").append(files[i].getName()).append("\"");
                    }
                    sb.append("]");
                    return sb.toString();
                } catch (Exception e) {
                    return "[]";
                }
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
        // Stop any active native recording
        if (isRecording) {
            isRecording = false;
            if (audioRecord != null) {
                try { audioRecord.stop(); } catch (IllegalStateException ignored) {}
                try { audioRecord.release(); } catch (Exception ignored) {}
                audioRecord = null;
            }
            if (readThread != null) {
                try { readThread.join(2000); } catch (InterruptedException ignored) {}
                readThread = null;
            }
            pcmBuffer = null;
        }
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
