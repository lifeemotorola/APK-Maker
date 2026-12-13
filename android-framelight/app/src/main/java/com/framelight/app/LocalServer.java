package com.framelight.app;

import android.content.Context;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tiny HTTP/1.1 server bound to 127.0.0.1 on an ephemeral port. Serves the
 * bundled web app (assets/www) to the WebView. No uploads, no API routes —
 * the app talks directly to the user's own cloud backend over HTTPS.
 */
public class LocalServer {

    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put(".html", "text/html; charset=utf-8");
        MIME.put(".css", "text/css; charset=utf-8");
        MIME.put(".js", "text/javascript; charset=utf-8");
        MIME.put(".mjs", "text/javascript; charset=utf-8");
        MIME.put(".json", "application/json; charset=utf-8");
        MIME.put(".svg", "image/svg+xml");
        MIME.put(".png", "image/png");
        MIME.put(".jpg", "image/jpeg");
        MIME.put(".jpeg", "image/jpeg");
        MIME.put(".webp", "image/webp");
        MIME.put(".ico", "image/x-icon");
        MIME.put(".woff2", "font/woff2");
        MIME.put(".mp4", "video/mp4");
    }

    private final Context context;
    private final ExecutorService executor = Executors.newFixedThreadPool(4);
    private ServerSocket serverSocket;
    private volatile boolean running = false;
    private Thread acceptThread;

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
    private static final int LOCAL_PORT = 21410;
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
        serverSocket = bindLoopback(LOCAL_PORT, 16);
        serverSocket.setSoTimeout(2000);
        running = true;
        final int port = serverSocket.getLocalPort();
        acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                acceptLoop(port);
            }
        }, "framelight-local-server");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return port;
    }

    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
            // already closing
        }
        executor.shutdownNow();
        if (acceptThread != null) acceptThread.interrupt();
    }

    private void acceptLoop(int port) {
        while (running) {
            try {
                Socket socket = serverSocket.accept();
                final Socket client = socket;
                executor.execute(new Runnable() {
                    @Override
                    public void run() {
                        handle(client);
                    }
                });
            } catch (SocketTimeoutException e) {
                // keep waiting
            } catch (IOException e) {
                if (running) e.printStackTrace();
            }
        }
    }

    private void handle(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(10000);
            InputStream in = s.getInputStream();
            StringBuilder requestLine = new StringBuilder();
            int c;
            // read just the request line; headers are ignored on purpose
            while ((c = in.read()) != -1) {
                requestLine.append((char) c);
                if (c == '\n' || requestLine.length() > 8192) break;
            }
            String request = requestLine.toString().split("\r?\n", 2)[0].trim();
            String[] parts = request.split(" ");
            if (parts.length < 2) {
                write(s, 400, "text/plain", "Bad request".getBytes(java.nio.charset.StandardCharsets.UTF_8));
                return;
            }
            String method = parts[0].toUpperCase(Locale.US);
            if (!method.equals("GET") && !method.equals("HEAD")) {
                write(s, 405, "text/plain", "Method not allowed".getBytes(java.nio.charset.StandardCharsets.UTF_8));
                return;
            }
            String path = parts[1].split("\\?", 2)[0];
            String asset = assetFor(path);
            if (asset == null) {
                write(s, 404, "text/plain", "Not found".getBytes(java.nio.charset.StandardCharsets.UTF_8));
                return;
            }
            try (InputStream assetStream = context.getAssets().open(asset)) {
                java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int read;
                while ((read = assetStream.read(chunk)) != -1) {
                    buffer.write(chunk, 0, read);
                }
                byte[] body = buffer.toByteArray();
                String contentType = MIME.getOrDefault(extOf(asset), "application/octet-stream");
                OutputStream out = s.getOutputStream();
                String headers = "HTTP/1.1 200 OK\r\n"
                        + "Content-Type: " + contentType + "\r\n"
                        + "Content-Length: " + body.length + "\r\n"
                        + "Cache-Control: no-store\r\n"
                        + "X-Content-Type-Options: nosniff\r\n"
                        + "Connection: close\r\n\r\n";
                out.write(headers.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                if (method.equals("GET")) out.write(body);
                out.flush();
            } catch (IOException e) {
                write(s, 404, "text/plain", "Not found".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            }
        } catch (IOException ignored) {
            // client went away
        }
    }

    private static String assetFor(String rawPath) {
        String path = rawPath == null ? "/" : rawPath;
        if (path.contains("..")) return null;
        if (path.equals("/") ) path = "/index.html";
        String relative = path.startsWith("/") ? path.substring(1) : path;
        if (relative.isEmpty()) relative = "index.html";
        // only simple file paths; no directories outside www
        if (!relative.matches("[A-Za-z0-9._/-]+")) return null;
        return "www/" + relative;
    }

    private static String extOf(String path) {
        int i = path.lastIndexOf('.');
        return i >= 0 ? path.substring(i).toLowerCase(Locale.US) : "";
    }

    private static void write(Socket s, int status, String contentType, byte[] body) throws IOException {
        String reason = status == 200 ? "OK" : status == 400 ? "Bad Request" : status == 404 ? "Not Found" : status == 405 ? "Method Not Allowed" : "Error";
        OutputStream out = s.getOutputStream();
        String headers = "HTTP/1.1 " + status + " " + reason + "\r\n"
                + "Content-Type: " + contentType + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Cache-Control: no-store\r\n"
                + "Connection: close\r\n\r\n";
        out.write(headers.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }
}
