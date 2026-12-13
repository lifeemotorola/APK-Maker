package com.musicdownloader.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tiny HTTP/1.1 server bound to 127.0.0.1 that serves the bundled Music
 * Downloader web app (assets/www) plus locally downloaded songs:
 *
 *   / , /index.html, /app.js ...  -> static files under assets/www
 *   /dl/<id>                      -> a downloaded song, streamed from its
 *                                    MediaStore/content Uri (registry kept
 *                                    in SharedPreferences by NativeBridge)
 *
 * A real loopback socket is used instead of shouldInterceptRequest because
 * intercepted frame-navigation responses are not reliably honoured with
 * their Content-Type on every WebView version.
 */
public class LocalServer {

    private final Context context;
    private ServerSocket serverSocket;
    private ExecutorService pool;
    private volatile boolean running;

    public LocalServer(Context context) {
        this.context = context.getApplicationContext();
    }

    // Android WebView partitions localStorage/IndexedDB/cookies per origin,
    // and an origin INCLUDES THE PORT. Binding an ephemeral port made every
    // app launch a brand-new origin, so all saved data (settings, progress,
    // presets) appeared to vanish on restart. Each app binds its own stable
    // preferred port instead. If that exact port is taken, it tries the next
    // few ports; only as a last resort it falls back to an ephemeral port
    // (the app still starts, but storage will not persist for that launch).
    // Port range 21000-22999 is far below the typical ephemeral range and
    // outside well-known service ports.
    private static final int LOCAL_PORT = 21810;
    private ServerSocket bindLoopback(int preferred, int backlog) throws IOException {
        IOException last = null;
        for (int port = preferred; port < preferred + 10; port++) {
            try {
                return new ServerSocket(port, backlog, InetAddress.getByName("127.0.0.1"));
            } catch (IOException e) {
                last = e;
            }
        }
        try {
            return new ServerSocket(0, backlog, InetAddress.getByName("127.0.0.1"));
        } catch (IOException e) {
            throw last != null ? last : e;
        }
    }

    public int start() throws IOException {
        serverSocket = bindLoopback(LOCAL_PORT, 50);
        pool = Executors.newCachedThreadPool();
        running = true;
        final int port = serverSocket.getLocalPort();
        Thread accept = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        final Socket client = serverSocket.accept();
                        pool.execute(new Runnable() {
                            @Override
                            public void run() {
                                handle(client);
                            }
                        });
                    } catch (IOException e) {
                        if (running) {
                            android.util.Log.e(MainActivity.TAG, "accept failed", e);
                        }
                    }
                }
            }
        }, "musicdl-http-accept");
        accept.setDaemon(true);
        accept.start();
        return port;
    }

    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        if (pool != null) pool.shutdownNow();
    }

    private void handle(Socket client) {
        try {
            client.setSoTimeout(20000);
            InputStream in = client.getInputStream();
            OutputStream out = client.getOutputStream();

            String requestLine = readLine(in);
            if (requestLine == null) {
                client.close();
                return;
            }
            String path = requestLine.split(" ")[1];
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                // drain headers
            }

            if (path.contains("..")) {
                writeResponse(out, 403, "text/plain", "forbidden".getBytes("UTF-8"));
                client.close();
                return;
            }
            if (path.equals("/") || path.equals("/index.html")) path = "/index.html";

            if (path.startsWith("/dl/")) {
                serveDownload(path.substring(4), out);
                client.close();
                return;
            }

            String assetPath = "www" + path;
            try {
                InputStream asset = context.getAssets().open(assetPath);
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = asset.read(buf)) != -1) bos.write(buf, 0, n);
                asset.close();
                writeResponse(out, 200, contentType(path), bos.toByteArray());
            } catch (IOException notFound) {
                writeResponse(out, 404, "text/plain", "not found".getBytes("UTF-8"));
            }
            client.close();
        } catch (Exception e) {
            try {
                client.close();
            } catch (IOException ignored) {
            }
        }
    }

    /** Stream a downloaded song from its stored content Uri. */
    private void serveDownload(String id, OutputStream out) throws IOException {
        try {
            SharedPreferences prefs = context.getSharedPreferences(NativeBridge.PREFS_NAME, Context.MODE_PRIVATE);
            String reg = prefs.getString(NativeBridge.PREFS_KEY, "{}");
            JSONObject obj = new JSONObject(reg);
            if (!obj.has(id)) {
                writeResponse(out, 404, "text/plain", "not found".getBytes("UTF-8"));
                return;
            }
            JSONObject rec = obj.getJSONObject(id);
            String uriStr = rec.optString("uri", "");
            String mime = rec.optString("mime", "audio/mpeg");
            if (uriStr.isEmpty()) {
                writeResponse(out, 404, "text/plain", "not ready".getBytes("UTF-8"));
                return;
            }
            InputStream asset = context.getContentResolver().openInputStream(Uri.parse(uriStr));
            if (asset == null) {
                writeResponse(out, 404, "text/plain", "gone".getBytes("UTF-8"));
                return;
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = asset.read(buf)) != -1) bos.write(buf, 0, n);
            asset.close();
            writeResponse(out, 200, mime, bos.toByteArray());
        } catch (Exception e) {
            writeResponse(out, 500, "text/plain", ("error: " + e.getMessage()).getBytes("UTF-8"));
        }
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        int c;
        boolean sawAny = false;
        while ((c = in.read()) != -1) {
            sawAny = true;
            if (c == '\n') break;
            if (c != '\r') bos.write(c);
        }
        if (!sawAny && c == -1) return null;
        return new String(bos.toByteArray(), "UTF-8");
    }

    private static void writeResponse(OutputStream out, int code, String type, byte[] body)
            throws IOException {
        String reason = code == 200 ? "OK" : (code == 403 ? "Forbidden" : (code == 404 ? "Not Found" : "Error"));
        String head = "HTTP/1.1 " + code + " " + reason + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Connection: close\r\n"
                + "Cache-Control: no-store\r\n"
                + "\r\n";
        out.write(head.getBytes("UTF-8"));
        out.write(body);
        out.flush();
    }

    private static String contentType(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".wav")) return "audio/wav";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".ogg") || p.endsWith(".opus")) return "audio/ogg";
        if (p.endsWith(".m4a")) return "audio/mp4";
        if (p.endsWith(".flac")) return "audio/flac";
        if (p.endsWith(".wma")) return "audio/x-ms-wma";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }
}
