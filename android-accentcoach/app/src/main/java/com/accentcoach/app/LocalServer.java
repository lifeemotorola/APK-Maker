package com.accentcoach.app;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tiny HTTP/1.1 server bound to 127.0.0.1 that serves the bundled Kolokwa
 * Accent Coach web app (assets/www) to the WebView.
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

    private final AssetStore assets;
    private ServerSocket serverSocket;
    private int port = -1;
    private Thread acceptThread;
    private ExecutorService pool;
    private volatile boolean running = false;

    public LocalServer(final Context ctx) {
        this.assets = new AssetStore() {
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
        };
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
    private static final int LOCAL_PORT = 21010;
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
        }, "accentcoach-http-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        System.out.println("[AccentCoach] local server on http://127.0.0.1:" + port + "/");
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
                        try {
                            handle(s);
                        } catch (Exception e) {
                        } finally {
                            try { s.close(); } catch (IOException ignored) {}
                        }
                    }
                });
            } catch (IOException e) {
                if (running) System.out.println("[AccentCoach] accept error: " + e);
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
            writeSimple(out, 400, "Bad Request", "text/plain; charset=utf-8", "bad request", false, in);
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
        if (cl > 0) skipFully(in, Math.min(cl, 256L * 1024 * 1024));

        String path = target;
        int q = path.indexOf('?');
        if (q >= 0) path = path.substring(0, q);
        if (path.isEmpty()) path = "/";
        try {
            route(method, path, out, in);
        } catch (Exception e) {
            System.out.println("[AccentCoach] route error for " + method + " " + path + ": " + e);
            try {
                writeSimple(out, 500, "Internal Server Error", "text/plain; charset=utf-8",
                        "server error", false, in);
            } catch (IOException ignored) {}
        }
    }

    private void route(String method, String path, OutputStream out, InputStream in)
            throws IOException {
        boolean head = method.equals("HEAD");
        if (method.equals("OPTIONS")) {
            writeSimple(out, 204, "No Content", "text/plain", "", head, in);
            return;
        }
        if (!method.equals("GET") && !method.equals("HEAD")) {
            writeSimple(out, 405, "Method Not Allowed", "text/plain; charset=utf-8",
                    "method not allowed", head, in);
            return;
        }

        if (path.equals("/favicon.ico")) {
            byte[] svg = ("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'>"
                    + "<rect width='40' height='40' rx='9' fill='#1a5f2a'/>"
                    + "<circle cx='20' cy='16' r='7' fill='none' stroke='#7fdb99' stroke-width='2.5'/>"
                    + "<path d='M12 28c0-5 4-8 8-8s8 3 8 8' fill='none' stroke='#7fdb99' stroke-width='2.5' stroke-linecap='round'/>"
                    + "</svg>").getBytes("UTF-8");
            writeBytes(out, 200, "image/svg+xml", svg, "no-cache", head);
            return;
        }

        String file = ROUTES.getOrDefault(path, path.substring(1));
        byte[] data = assetBytes("www/" + file);
        if (data == null) {
            writeSimple(out, 404, "Not Found", "text/plain; charset=utf-8",
                    "404 - " + path, head, in);
            return;
        }
        String mime = mimeFor(file);
        writeBytes(out, 200, mime, data, "no-cache", head);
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

    private void writeBytes(OutputStream out, int status, String mime, byte[] data,
                            String cache, boolean head) throws IOException {
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
        h.append("Content-Type: ").append(mime).append("\r\n");
        h.append("Content-Length: ").append(data.length).append("\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        if (cache != null) h.append("Cache-Control: ").append(cache).append("\r\n");
        h.append("Connection: close\r\n\r\n");
        out.write(h.toString().getBytes("ISO-8859-1"));
        if (!head) out.write(data);
        out.flush();
    }

    private void writeSimple(OutputStream out, int status, String reason, String mime,
                             String body, boolean head, InputStream in) throws IOException {
        byte[] data = body.getBytes("UTF-8");
        writeBytes(out, status, mime, data, "no-cache", head);
    }

    private static String reason(int code) {
        switch (code) {
            case 200: return "OK";
            case 204: return "No Content";
            case 400: return "Bad Request";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 500: return "Internal Server Error";
            default: return "OK";
        }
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

    private static String sanitize(String path) {
        if (path == null) return null;
        String clean = path.replace('\\', '/');
        if (clean.startsWith("/")) clean = clean.substring(1);
        if (!clean.matches("[A-Za-z0-9_./-]+") || clean.contains("..")) return null;
        return clean;
    }

    static String mimeFor(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".wav")) return "audio/wav";
        if (p.endsWith(".txt")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }
}
