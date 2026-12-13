package com.codeeditor.studio;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * Tiny HTTP/1.1 loopback server bound strictly to 127.0.0.1 that serves the
 * bundled Code Studio web app (assets/www) to the WebView.
 *
 * Besides static files it offers one small endpoint family used for
 * interactive program input (stdin): a code runner inside a Web Worker blocks
 * on a synchronous request to /__io/wait until the editor UI delivers the line
 * the user typed via /__io/send. That is what makes Python input(), C scanf(),
 * BASIC INPUT and friends work interactively, completely offline.
 */
public class LocalServer {

    public interface AssetStore {
        InputStream open(String path);
    }

    private static final Map<String, String> ROUTES = new HashMap<>();
    static {
        ROUTES.put("/", "index.html");
        ROUTES.put("/index.html", "index.html");
    }

    /** Pending stdin lines per run channel. A null-marker string means EOF. */
    private static final String EOF = "\u0000EOF";
    private final ConcurrentHashMap<String, LinkedBlockingQueue<String>> channels = new ConcurrentHashMap<>();

    private final AssetStore assets;
    private ServerSocket serverSocket;
    private int port = -1;
    private Thread acceptThread;
    private ExecutorService pool;
    private volatile boolean running = false;

    public LocalServer(AssetStore assets) {
        this.assets = assets;
    }

    public LocalServer(final Context ctx) {
        this(new AssetStore() {
            @Override
            public InputStream open(String path) {
                String clean = sanitize(path);
                if (clean == null) return null;
                try {
                    return ctx.getAssets().open(clean);
                } catch (IOException e) {
                    return null;
                }
            }
        });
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
    private static final int LOCAL_PORT = 21210;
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
        acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                acceptLoop();
            }
        }, "codestudio-http-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        System.out.println("[CodeStudio] local server on " + baseUrl());
        return port;
    }

    public synchronized void stop() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (IOException ignored) {}
        if (pool != null) pool.shutdownNow();
        channels.clear();
    }

    public String baseUrl() {
        return "http://127.0.0.1:" + port + "/";
    }

    public int port() {
        return port;
    }

    private void acceptLoop() {
        while (running) {
            try {
                final Socket s = serverSocket.accept();
                s.setSoTimeout(60000);
                s.setTcpNoDelay(true);
                pool.execute(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            handle(s);
                        } catch (Exception ignored) {
                        } finally {
                            try { s.close(); } catch (IOException ignored) {}
                        }
                    }
                });
            } catch (IOException e) {
                if (running) System.out.println("[CodeStudio] accept error: " + e);
            }
        }
    }

    private void handle(Socket s) throws IOException {
        InputStream in = new BufferedInputStream(s.getInputStream());
        OutputStream out = s.getOutputStream();
        String head = readHead(in, 64 * 1024);
        if (head == null) return;
        String[] lines = head.split("\r\n");
        if (lines.length == 0) return;
        String[] req = lines[0].split(" ");
        if (req.length < 2) {
            writeSimple(out, 400, "Bad Request", "text/plain; charset=utf-8", "bad request", false);
            return;
        }
        String method = req[0].toUpperCase(Locale.US);
        String target = req[1];
        Map<String, String> headers = new HashMap<>();
        for (int i = 1; i < lines.length; i++) {
            int c = lines[i].indexOf(':');
            if (c > 0) {
                headers.put(lines[i].substring(0, c).trim().toLowerCase(Locale.US),
                        lines[i].substring(c + 1).trim());
            }
        }
        long cl = parseLong(headers.get("content-length"), 0);
        if (cl > 0) skipFully(in, Math.min(cl, 8L * 1024 * 1024));

        String path = target;
        String query = "";
        int q = path.indexOf('?');
        if (q >= 0) {
            query = path.substring(q + 1);
            path = path.substring(0, q);
        }
        if (path.isEmpty()) path = "/";
        try {
            if (path.startsWith("/__io/")) {
                io(path.substring(6), parseQuery(query), out, method.equals("HEAD"));
            } else {
                route(method, path, out);
            }
        } catch (Exception e) {
            try {
                writeSimple(out, 500, "Internal Server Error", "application/json",
                        "{\"ok\":false,\"error\":\"server error\"}", false);
            } catch (IOException ignored) {}
        }
    }

    /* ----------------------------- stdin channel ---------------------------- */

    private LinkedBlockingQueue<String> channel(String id) {
        if (id == null || !id.matches("[A-Za-z0-9_-]{1,48}")) return null;
        LinkedBlockingQueue<String> ch = channels.get(id);
        if (ch == null) {
            if (channels.size() > 64) channels.clear();
            LinkedBlockingQueue<String> fresh = new LinkedBlockingQueue<>();
            ch = channels.putIfAbsent(id, fresh);
            if (ch == null) ch = fresh;
        }
        return ch;
    }

    private void io(String op, Map<String, String> params, OutputStream out, boolean head) throws IOException {
        if (op.equals("ping")) {
            writeSimple(out, 200, "OK", "text/plain; charset=utf-8", "ok", head);
            return;
        }
        LinkedBlockingQueue<String> ch = channel(params.get("ch"));
        if (ch == null) {
            writeSimple(out, 400, "Bad Request", "text/plain; charset=utf-8", "bad channel", head);
            return;
        }
        if (op.equals("send")) {
            String data = params.get("data");
            if ("1".equals(params.get("eof"))) ch.offer(EOF);
            else ch.offer(data == null ? "" : data);
            writeSimple(out, 200, "OK", "text/plain; charset=utf-8", "ok", head);
        } else if (op.equals("wait")) {
            String line = null;
            try {
                line = ch.poll(25, TimeUnit.SECONDS);
            } catch (InterruptedException ignored) { }
            if (line == null) {
                writeSimple(out, 204, "No Content", "text/plain; charset=utf-8", "", head);
            } else if (line.equals(EOF)) {
                writeSimple(out, 410, "Gone", "text/plain; charset=utf-8", "", head);
            } else {
                writeSimple(out, 200, "OK", "text/plain; charset=utf-8", line, head);
            }
        } else if (op.equals("close")) {
            channels.remove(params.get("ch"));
            writeSimple(out, 200, "OK", "text/plain; charset=utf-8", "ok", head);
        } else {
            writeSimple(out, 404, "Not Found", "text/plain; charset=utf-8", "unknown", head);
        }
    }

    private static Map<String, String> parseQuery(String q) {
        Map<String, String> m = new HashMap<>();
        if (q == null || q.isEmpty()) return m;
        for (String part : q.split("&")) {
            int e = part.indexOf('=');
            try {
                String k = URLDecoder.decode(e >= 0 ? part.substring(0, e) : part, "UTF-8");
                String v = e >= 0 ? URLDecoder.decode(part.substring(e + 1), "UTF-8") : "";
                m.put(k, v);
            } catch (Exception ignored) { }
        }
        return m;
    }

    /* ------------------------------ static files ---------------------------- */

    private void route(String method, String path, OutputStream out) throws IOException {
        boolean head = method.equals("HEAD");
        if (method.equals("OPTIONS")) {
            writeSimple(out, 204, "No Content", "text/plain", "", head);
            return;
        }
        if (!method.equals("GET") && !method.equals("HEAD")) {
            writeSimple(out, 405, "Method Not Allowed", "application/json; charset=utf-8",
                    "{\"ok\":false}", head);
            return;
        }

        if (path.equals("/favicon.ico")) {
            byte[] fav = assetBytes("www/favicon.svg");
            if (fav != null) {
                writeBytes(out, 200, "OK", "image/svg+xml", fav, "max-age=86400", head);
                return;
            }
        }

        String rel = ROUTES.containsKey(path) ? ROUTES.get(path) : path.substring(1);
        String clean = sanitize(rel);
        if (clean == null) {
            writeSimple(out, 403, "Forbidden", "application/json; charset=utf-8",
                    "{\"ok\":false,\"error\":\"forbidden\"}", head);
            return;
        }
        rel = clean;
        if (rel.isEmpty() || rel.endsWith("/")) rel += "index.html";

        String assetPath = "www/" + rel;
        String ext = extOf(rel);
        byte[] data = assetBytes(assetPath);
        if (data == null) {
            writeSimple(out, 404, "Not Found", "text/html; charset=utf-8",
                    "<h1 style='font:600 22px system-ui;padding:40px'>404 - Not Found</h1>", head);
            return;
        }
        boolean vendor = rel.startsWith("vendor/");
        String cache = vendor ? "max-age=86400"
                : (ext.equals(".html") || ext.equals(".css") || ext.equals(".js") || ext.equals(".mjs") || ext.equals(".json"))
                ? "no-cache" : "max-age=3600";
        writeBytes(out, 200, "OK", mimeFor(rel), data, cache, head);
    }

    private void writeSimple(OutputStream out, int status, String reason, String mime, String body, boolean head)
            throws IOException {
        writeBytes(out, status, reason, mime, body.getBytes("UTF-8"), "no-store", head);
    }

    private void writeBytes(OutputStream out, int status, String reason, String mime, byte[] data,
                            String cache, boolean head) throws IOException {
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n");
        h.append("Content-Type: ").append(mime).append("\r\n");
        h.append("Content-Length: ").append(data.length).append("\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        h.append("X-Content-Type-Options: nosniff\r\n");
        if (cache != null) h.append("Cache-Control: ").append(cache).append("\r\n");
        h.append("Connection: close\r\n\r\n");
        out.write(h.toString().getBytes("ISO-8859-1"));
        if (!head && data.length > 0) out.write(data);
        out.flush();
    }

    private static String readHead(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        int matched = 0;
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

    private static long parseLong(String s, long def) {
        try { return s == null ? def : Long.parseLong(s.trim()); }
        catch (Exception e) { return def; }
    }

    private static void skipFully(InputStream in, long n) throws IOException {
        long left = n;
        while (left > 0) {
            long s = in.skip(left);
            if (s <= 0) {
                if (in.read() == -1) return;
                s = 1;
            }
            left -= s;
        }
    }

    private byte[] assetBytes(String path) {
        InputStream in = assets.open(path);
        if (in == null) return null;
        try {
            return readAll(in);
        } catch (IOException e) {
            return null;
        } finally {
            try { in.close(); } catch (IOException ignored) {}
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    static String sanitize(String path) {
        if (path == null) return null;
        String clean = path.replace('\\', '/');
        if (clean.startsWith("/")) clean = clean.substring(1);
        if (!clean.matches("[A-Za-z0-9_./-]+") || clean.contains("..")) return null;
        return clean;
    }

    public static String mimeFor(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".zip")) return "application/zip";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".xml")) return "application/xml";
        if (p.endsWith(".txt")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    private static String extOf(String path) {
        int i = path.lastIndexOf('.');
        return i >= 0 ? path.substring(i).toLowerCase(Locale.US) : "";
    }
}
