package com.woodcraft.studio;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tiny HTTP/1.1 loopback server bound strictly to 127.0.0.1. It serves the
 * bundled WoodCraft Studio web app (assets/www) and a small on-device storage
 * API so data survives restarts (the server port changes on every launch, so
 * the WebView's own storage cannot be relied on):
 *
 *   GET    /api/ping              {"ok":true,"native":true}
 *   GET    /api/kv/NAME           saved JSON document (404 when missing)
 *   PUT    /api/kv/NAME           save a JSON document (max 4 MB)
 *   POST   /api/photos?ext=jpg    save an image (max 16 MB) -> {"ok":true,"name":...}
 *   DELETE /api/photos/NAME       delete a saved image
 *   GET    /my/NAME               serve a saved image
 *
 * Everything lives in the app's private files directory.
 */
public class LocalServer {

    private static final long MAX_KV = 4L * 1024 * 1024;
    private static final long MAX_PHOTO = 16L * 1024 * 1024;

    private final Context ctx;
    private final File kvDir;
    private final File photoDir;
    private ServerSocket serverSocket;
    private int port = -1;
    private ExecutorService pool;
    private volatile boolean running = false;

    public LocalServer(Context ctx) {
        this.ctx = ctx.getApplicationContext();
        this.kvDir = new File(this.ctx.getFilesDir(), "kv");
        this.photoDir = new File(this.ctx.getFilesDir(), "photos");
        kvDir.mkdirs();
        photoDir.mkdirs();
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
    private static final int LOCAL_PORT = 22010;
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

    public synchronized int start() throws IOException {
        if (running) return port;
        serverSocket = bindLoopback(LOCAL_PORT, 50);
        port = serverSocket.getLocalPort();
        pool = Executors.newCachedThreadPool();
        running = true;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() { acceptLoop(); }
        }, "woodcraft-http-accept");
        t.setDaemon(true);
        t.start();
        return port;
    }

    public synchronized void stop() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (IOException ignored) {}
        if (pool != null) pool.shutdownNow();
    }

    private void acceptLoop() {
        while (running) {
            try {
                final Socket s = serverSocket.accept();
                s.setSoTimeout(30000);
                s.setTcpNoDelay(true);
                pool.execute(new Runnable() {
                    @Override
                    public void run() {
                        try { handle(s); } catch (Exception ignored) {
                        } finally { try { s.close(); } catch (IOException ignored) {} }
                    }
                });
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private void handle(Socket s) throws IOException {
        InputStream in = new BufferedInputStream(s.getInputStream());
        OutputStream out = s.getOutputStream();
        String head = readHead(in, 64 * 1024);
        if (head == null) return;
        String[] lines = head.split("\r\n");
        String[] req = lines[0].split(" ");
        if (req.length < 2) { json(out, 400, "{\"ok\":false}", false); return; }
        String method = req[0].toUpperCase(Locale.US);
        String target = req[1];
        Map<String, String> headers = new HashMap<>();
        for (int i = 1; i < lines.length; i++) {
            int c = lines[i].indexOf(':');
            if (c > 0) headers.put(lines[i].substring(0, c).trim().toLowerCase(Locale.US), lines[i].substring(c + 1).trim());
        }
        long cl = parseLong(headers.get("content-length"), 0);
        String path = target, query = "";
        int q = path.indexOf('?');
        if (q >= 0) { query = path.substring(q + 1); path = path.substring(0, q); }
        if (path.isEmpty()) path = "/";

        byte[] body = null;
        boolean writes = method.equals("PUT") || method.equals("POST");
        if (writes) {
            long max = path.startsWith("/api/photos") ? MAX_PHOTO : MAX_KV;
            if (cl < 0 || cl > max) { skipFully(in, Math.min(cl, max)); json(out, 413, "{\"ok\":false,\"error\":\"too large\"}", false); return; }
            body = readFully(in, (int) cl);
        } else if (cl > 0) {
            skipFully(in, Math.min(cl, MAX_KV));
        }
        try {
            route(method, path, query, body, out);
        } catch (Exception e) {
            try { json(out, 500, "{\"ok\":false,\"error\":\"server error\"}", false); } catch (IOException ignored) {}
        }
    }

    private void route(String method, String path, String query, byte[] body, OutputStream out) throws IOException {
        boolean head = method.equals("HEAD");
        if (method.equals("OPTIONS")) { writeBytes(out, 204, "No Content", "text/plain", new byte[0], "no-store", false); return; }

        if (path.equals("/api/ping")) { json(out, 200, "{\"ok\":true,\"native\":true}", head); return; }

        if (path.startsWith("/api/kv/")) {
            String name = safeName(path.substring(8));
            if (name == null) { json(out, 400, "{\"ok\":false}", head); return; }
            File f = new File(kvDir, name + ".json");
            if (method.equals("GET") || head) {
                if (!f.isFile()) { json(out, 404, "null", head); return; }
                writeBytes(out, 200, "OK", "application/json; charset=utf-8", readFile(f), "no-store", head);
            } else if (method.equals("PUT") || method.equals("POST")) {
                writeAtomic(f, body);
                json(out, 200, "{\"ok\":true}", false);
            } else if (method.equals("DELETE")) {
                f.delete();
                json(out, 200, "{\"ok\":true}", false);
            } else json(out, 405, "{\"ok\":false}", head);
            return;
        }

        if (path.equals("/api/photos") && method.equals("POST")) {
            String ext = "jpg";
            for (String kv : query.split("&")) if (kv.startsWith("ext=")) ext = kv.substring(4).toLowerCase(Locale.US);
            if (!Arrays.asList("jpg", "png", "webp").contains(ext)) ext = "jpg";
            if (body == null || body.length == 0) { json(out, 400, "{\"ok\":false}", false); return; }
            String name = "p" + System.currentTimeMillis() + "-" + (int) (Math.random() * 100000) + "." + ext;
            writeAtomic(new File(photoDir, name), body);
            json(out, 200, "{\"ok\":true,\"name\":\"" + name + "\",\"url\":\"/my/" + name + "\"}", false);
            return;
        }
        if (path.startsWith("/api/photos/") && method.equals("DELETE")) {
            String name = safeName(path.substring(12));
            if (name != null) new File(photoDir, name).delete();
            json(out, 200, "{\"ok\":true}", false);
            return;
        }
        if (path.startsWith("/my/")) {
            String name = safeName(path.substring(4));
            File f = name == null ? null : new File(photoDir, name);
            if (f == null || !f.isFile()) { json(out, 404, "{\"ok\":false}", head); return; }
            writeBytes(out, 200, "OK", mimeFor(name), readFile(f), "max-age=31536000, immutable", head);
            return;
        }

        if (!method.equals("GET") && !head) { json(out, 405, "{\"ok\":false}", head); return; }
        String rel = path.equals("/") ? "index.html" : path.substring(1);
        String clean = sanitize(rel);
        if (clean == null) { json(out, 403, "{\"ok\":false}", head); return; }
        if (clean.isEmpty() || clean.endsWith("/")) clean += "index.html";
        byte[] data = assetBytes("www/" + clean);
        if (data == null) {
            writeBytes(out, 404, "Not Found", "text/plain; charset=utf-8", "not found".getBytes("UTF-8"), "no-store", head);
            return;
        }
        String ext = extOf(clean);
        String cache = (ext.equals(".html") || ext.equals(".css") || ext.equals(".js") || ext.equals(".json")) ? "no-cache" : "max-age=86400";
        writeBytes(out, 200, "OK", mimeFor(clean), data, cache, head);
    }

    /* ------------------------------- helpers -------------------------------- */

    private static String safeName(String s) {
        if (s == null || s.isEmpty() || s.length() > 120) return null;
        if (!s.matches("[A-Za-z0-9_.-]+") || s.contains("..") || s.startsWith(".")) return null;
        return s;
    }

    private static void writeAtomic(File f, byte[] data) throws IOException {
        File tmp = new File(f.getParentFile(), f.getName() + ".tmp");
        FileOutputStream fo = new FileOutputStream(tmp);
        try { fo.write(data == null ? new byte[0] : data); fo.getFD().sync(); } finally { fo.close(); }
        if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) throw new IOException("rename failed"); }
    }

    private static byte[] readFile(File f) throws IOException {
        FileInputStream in = new FileInputStream(f);
        try { return readAll(in); } finally { in.close(); }
    }

    private void json(OutputStream out, int status, String body, boolean head) throws IOException {
        writeBytes(out, status, status == 200 ? "OK" : "Error", "application/json; charset=utf-8", body.getBytes("UTF-8"), "no-store", head);
    }

    private void writeBytes(OutputStream out, int status, String reason, String mime, byte[] data,
                            String cache, boolean head) throws IOException {
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n");
        h.append("Content-Type: ").append(mime).append("\r\n");
        h.append("Content-Length: ").append(data.length).append("\r\n");
        if (cache != null) h.append("Cache-Control: ").append(cache).append("\r\n");
        h.append("X-Content-Type-Options: nosniff\r\n");
        h.append("Connection: close\r\n\r\n");
        out.write(h.toString().getBytes("ISO-8859-1"));
        if (!head && data.length > 0) out.write(data);
        out.flush();
    }

    private static String readHead(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b, matched = 0;
        while (buf.size() < maxBytes && (b = in.read()) != -1) {
            buf.write(b);
            if ((matched == 0 || matched == 2) && b == '\r') matched++;
            else if ((matched == 1 || matched == 3) && b == '\n') matched++;
            else matched = (b == '\r') ? 1 : 0;
            if (matched == 4) break;
        }
        if (buf.size() == 0) return null;
        return new String(buf.toByteArray(), "ISO-8859-1");
    }

    private static byte[] readFully(InputStream in, int n) throws IOException {
        byte[] b = new byte[n];
        int off = 0;
        while (off < n) {
            int r = in.read(b, off, n - off);
            if (r < 0) throw new IOException("short body");
            off += r;
        }
        return b;
    }

    private static long parseLong(String s, long def) {
        try { return s == null ? def : Long.parseLong(s.trim()); } catch (Exception e) { return def; }
    }

    private static void skipFully(InputStream in, long n) throws IOException {
        long left = n;
        while (left > 0) {
            long s = in.skip(left);
            if (s <= 0) { if (in.read() == -1) return; s = 1; }
            left -= s;
        }
    }

    private byte[] assetBytes(String path) {
        InputStream in;
        try { in = ctx.getAssets().open(path); } catch (IOException e) { return null; }
        try { return readAll(in); } catch (IOException e) { return null; }
        finally { try { in.close(); } catch (IOException ignored) {} }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    private static String sanitize(String path) {
        if (path == null) return null;
        String clean = path.replace('\\', '/');
        if (clean.startsWith("/")) clean = clean.substring(1);
        if (!clean.isEmpty() && (!clean.matches("[A-Za-z0-9_./-]+") || clean.contains(".."))) return null;
        return clean;
    }

    public static String mimeFor(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".txt")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    private static String extOf(String path) {
        int i = path.lastIndexOf('.');
        return i >= 0 ? path.substring(i).toLowerCase(Locale.US) : "";
    }
}
