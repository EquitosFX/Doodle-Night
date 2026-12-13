package com.equitosfx.doodlenight;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * A small web server that runs on the TV.
 *
 * It serves the phone controller page and the TV page, and relays messages between them over
 * WebSockets. It knows nothing about the game: the TV page holds all the game state.
 *
 * Relay protocol (text frames):
 *   to the TV:    "open|ID"  "close|ID"  "msg|ID|JSON"
 *   from the TV:  "ID|JSON"  "ID,ID|JSON"  "*|JSON" (all phones)
 *   either side:  "hb" is answered with "hb" by the server itself.
 *
 * Plain Java with no Android imports, so the exact same code can be run and tested on a computer.
 */
public final class GameServer {

    /** Where the web files come from: the APK's assets on Android, a folder when testing. */
    public interface Assets {
        /** Returns the file at this path (e.g. "phone/index.html"), or null if there's no such file. */
        InputStream open(String path);
    }

    public interface Logger {
        void log(String message);
    }

    private static final String WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final int MAX_FRAME = 1 << 20;
    private static final int WS_READ_TIMEOUT_MS = 30000;
    private static final int HTTP_READ_TIMEOUT_MS = 10000;

    private final Assets assets;
    private final Logger logger;
    private final AtomicInteger nextId = new AtomicInteger(1);
    private final Map<Integer, Conn> phones = new ConcurrentHashMap<>();
    private final Object tvLock = new Object();
    private volatile Conn tv;
    private volatile boolean running;
    private ServerSocket serverSocket;
    private int port;
    private ExecutorService pool;
    private ScheduledExecutorService pinger;

    public GameServer(Assets assets, Logger logger) {
        this.assets = assets;
        this.logger = logger;
    }

    /** Starts listening on the first free port from {@code preferredPort} upwards. Returns the port. */
    public synchronized int start(int preferredPort) throws IOException {
        IOException last = null;
        for (int p = preferredPort; p < preferredPort + 20; p++) {
            try {
                ServerSocket s = new ServerSocket();
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(p));
                serverSocket = s;
                port = p;
                break;
            } catch (IOException e) {
                last = e;
            }
        }
        if (serverSocket == null) throw last != null ? last : new IOException("No free port");
        running = true;
        pool = Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "dn-conn");
            t.setDaemon(true);
            return t;
        });
        pinger = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "dn-ping");
            t.setDaemon(true);
            return t;
        });
        pool.execute(this::acceptLoop);
        pinger.scheduleAtFixedRate(this::pingAll, 10, 10, TimeUnit.SECONDS);
        log("Listening on port " + port);
        return port;
    }

    public int getPort() {
        return port;
    }

    public synchronized void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        Conn t = tv;
        if (t != null) t.close();
        for (Conn c : phones.values()) c.close();
        phones.clear();
        if (pinger != null) pinger.shutdownNow();
        if (pool != null) pool.shutdownNow();
    }

    private void log(String s) {
        if (logger != null) logger.log(s);
    }

    // ------------------------------------------------------------------ accepting

    private void acceptLoop() {
        while (running) {
            try {
                Socket s = serverSocket.accept();
                s.setTcpNoDelay(true);
                pool.execute(() -> handle(s));
            } catch (IOException e) {
                if (running) log("Accept failed: " + e);
            }
        }
    }

    private void handle(Socket socket) {
        try {
            socket.setSoTimeout(HTTP_READ_TIMEOUT_MS);
            DataInputStream in = new DataInputStream(new java.io.BufferedInputStream(socket.getInputStream(), 16384));
            OutputStream out = new java.io.BufferedOutputStream(socket.getOutputStream(), 16384);
            String head = readHead(in);
            if (head == null) {
                socket.close();
                return;
            }
            String[] lines = head.split("\r\n");
            String[] req = lines[0].split(" ");
            if (req.length < 2) {
                socket.close();
                return;
            }
            String method = req[0];
            String target = req[1];
            Map<String, String> headers = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int c = lines[i].indexOf(':');
                if (c > 0) headers.put(lines[i].substring(0, c).trim().toLowerCase(Locale.ROOT), lines[i].substring(c + 1).trim());
            }
            String path = target;
            String query = "";
            int q = target.indexOf('?');
            if (q >= 0) {
                path = target.substring(0, q);
                query = target.substring(q + 1);
            }

            String upgrade = headers.get("upgrade");
            if ("/ws".equals(path) && upgrade != null && upgrade.equalsIgnoreCase("websocket")) {
                webSocket(socket, in, out, headers, query.contains("role=tv"));
                return;
            }
            serveHttp(out, method, path);
            socket.close();
        } catch (IOException e) {
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }

    /** Reads the request line and headers, up to the blank line. */
    private static String readHead(DataInputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(512);
        int state = 0;
        while (buf.size() < 16384) {
            int b = in.read();
            if (b < 0) return null;
            buf.write(b);
            if (b == '\r' && (state == 0 || state == 2)) state++;
            else if (b == '\n' && (state == 1 || state == 3)) state++;
            else state = 0;
            if (state == 4) return buf.toString("ISO-8859-1").trim();
        }
        return null;
    }

    // ------------------------------------------------------------------ HTTP

    private void serveHttp(OutputStream out, String method, String path) throws IOException {
        if (!"GET".equals(method) && !"HEAD".equals(method)) {
            respond(out, 405, "text/plain", "Method not allowed".getBytes(StandardCharsets.UTF_8), method);
            return;
        }
        if ("/info".equals(path)) {
            StringBuilder sb = new StringBuilder("{\"port\":").append(port).append(",\"ips\":[");
            List<String> ips = lanAddresses();
            for (int i = 0; i < ips.size(); i++) {
                if (i > 0) sb.append(',');
                sb.append('"').append(ips.get(i)).append('"');
            }
            sb.append("]}");
            respond(out, 200, "application/json", sb.toString().getBytes(StandardCharsets.UTF_8), method);
            return;
        }
        if ("/tv".equals(path)) {
            redirect(out, "/tv/");
            return;
        }
        String file;
        if ("/".equals(path) || "/index.html".equals(path)) file = "phone/index.html";
        else if ("/tv/".equals(path)) file = "tv/index.html";
        else file = path.substring(1);
        if (file.contains("..") || file.contains("\\") || file.startsWith("/")) {
            respond(out, 404, "text/plain", "Not found".getBytes(StandardCharsets.UTF_8), method);
            return;
        }
        byte[] body = readAsset(file);
        if (body == null) {
            respond(out, 404, "text/plain", "Not found".getBytes(StandardCharsets.UTF_8), method);
            return;
        }
        respond(out, 200, contentType(file), body, method);
    }

    private byte[] readAsset(String file) {
        InputStream is = null;
        try {
            is = assets.open(file);
            if (is == null) return null;
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            int n;
            while ((n = is.read(b)) > 0) bo.write(b, 0, n);
            return bo.toByteArray();
        } catch (IOException e) {
            return null;
        } finally {
            if (is != null) {
                try {
                    is.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    private static String contentType(String f) {
        String l = f.toLowerCase(Locale.ROOT);
        if (l.endsWith(".html")) return "text/html; charset=utf-8";
        if (l.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (l.endsWith(".css")) return "text/css; charset=utf-8";
        if (l.endsWith(".json")) return "application/json";
        if (l.endsWith(".svg")) return "image/svg+xml";
        if (l.endsWith(".png")) return "image/png";
        if (l.endsWith(".jpg") || l.endsWith(".jpeg")) return "image/jpeg";
        if (l.endsWith(".woff2")) return "font/woff2";
        if (l.endsWith(".mp3")) return "audio/mpeg";
        if (l.endsWith(".ogg")) return "audio/ogg";
        if (l.endsWith(".wav")) return "audio/wav";
        return "application/octet-stream";
    }

    private static void respond(OutputStream out, int code, String type, byte[] body, String method) throws IOException {
        String status = code == 200 ? "OK" : code == 404 ? "Not Found" : code == 405 ? "Method Not Allowed" : "Error";
        boolean longCache = type.startsWith("font/");
        String head = "HTTP/1.1 " + code + " " + status + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Cache-Control: " + (longCache ? "max-age=604800" : "no-cache") + "\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.ISO_8859_1));
        if (!"HEAD".equals(method)) out.write(body);
        out.flush();
    }

    private static void redirect(OutputStream out, String to) throws IOException {
        String head = "HTTP/1.1 302 Found\r\nLocation: " + to + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.ISO_8859_1));
        out.flush();
    }

    // ------------------------------------------------------------------ WebSocket

    private void webSocket(Socket socket, DataInputStream in, OutputStream out, Map<String, String> headers, boolean isTv) throws IOException {
        String key = headers.get("sec-websocket-key");
        if (key == null) {
            socket.close();
            return;
        }
        String accept;
        try {
            MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
            accept = Base64.getEncoder().encodeToString(sha1.digest((key + WS_GUID).getBytes(StandardCharsets.ISO_8859_1)));
        } catch (Exception e) {
            socket.close();
            return;
        }
        String resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n";
        out.write(resp.getBytes(StandardCharsets.ISO_8859_1));
        out.flush();
        socket.setSoTimeout(WS_READ_TIMEOUT_MS);

        Conn conn = new Conn(nextId.getAndIncrement(), socket, out, isTv);
        onOpen(conn);
        try {
            readFrames(conn, in);
        } finally {
            conn.close();
            onClose(conn);
        }
    }

    private void readFrames(Conn conn, DataInputStream in) {
        ByteArrayOutputStream fragments = null;
        try {
            while (running && !conn.closed) {
                int b0 = in.read();
                if (b0 < 0) return;
                int b1 = in.readUnsignedByte();
                boolean fin = (b0 & 0x80) != 0;
                int op = b0 & 0x0F;
                boolean masked = (b1 & 0x80) != 0;
                long len = b1 & 0x7F;
                if (len == 126) len = in.readUnsignedShort();
                else if (len == 127) len = in.readLong();
                if (len < 0 || len > MAX_FRAME) return;
                byte[] mask = null;
                if (masked) {
                    mask = new byte[4];
                    in.readFully(mask);
                }
                byte[] data = new byte[(int) len];
                in.readFully(data);
                if (mask != null) {
                    for (int i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
                }
                switch (op) {
                    case 0x0: // continuation
                        if (fragments == null) return;
                        fragments.write(data, 0, data.length);
                        if (fragments.size() > MAX_FRAME) return;
                        if (fin) {
                            onText(conn, new String(fragments.toByteArray(), StandardCharsets.UTF_8));
                            fragments = null;
                        }
                        break;
                    case 0x1: // text
                    case 0x2: // binary (treated as text)
                        if (fin) {
                            onText(conn, new String(data, StandardCharsets.UTF_8));
                        } else {
                            fragments = new ByteArrayOutputStream();
                            fragments.write(data, 0, data.length);
                        }
                        break;
                    case 0x8: // close
                        conn.sendFrame(0x8, data.length >= 2 ? new byte[]{data[0], data[1]} : new byte[0]);
                        return;
                    case 0x9: // ping
                        conn.sendFrame(0xA, data);
                        break;
                    case 0xA: // pong
                        break;
                    default:
                        return;
                }
            }
        } catch (SocketTimeoutException e) {
            log("Connection " + conn.id + " timed out");
        } catch (EOFException e) {
            // closed
        } catch (IOException e) {
            // dropped
        }
    }

    // ------------------------------------------------------------------ relay

    private void onOpen(Conn c) {
        if (c.isTv) {
            Conn old;
            synchronized (tvLock) {
                old = tv;
                tv = c;
            }
            if (old != null) old.close();
            log("TV connected");
            // Tell the (possibly reloaded) TV page about every phone already here.
            for (Integer id : new ArrayList<>(phones.keySet())) c.send("open|" + id);
        } else {
            phones.put(c.id, c);
            log("Phone " + c.id + " connected");
            Conn t = tv;
            if (t != null) t.send("open|" + c.id);
        }
    }

    private void onClose(Conn c) {
        if (c.isTv) {
            synchronized (tvLock) {
                if (tv == c) tv = null;
            }
            log("TV disconnected");
        } else if (phones.remove(c.id) != null) {
            log("Phone " + c.id + " disconnected");
            Conn t = tv;
            if (t != null) t.send("close|" + c.id);
        }
    }

    private void onText(Conn c, String text) {
        if ("hb".equals(text)) {
            c.send("hb");
            return;
        }
        if (!c.isTv) {
            Conn t = tv;
            if (t != null) t.send("msg|" + c.id + "|" + text);
            return;
        }
        if (c != tv) return;
        int bar = text.indexOf('|');
        if (bar <= 0) return;
        String targets = text.substring(0, bar);
        String payload = text.substring(bar + 1);
        if ("*".equals(targets)) {
            for (Conn p : phones.values()) p.send(payload);
            return;
        }
        for (String t : targets.split(",")) {
            try {
                Conn p = phones.get(Integer.parseInt(t.trim()));
                if (p != null) p.send(payload);
            } catch (NumberFormatException ignored) {
            }
        }
    }

    private void pingAll() {
        Conn t = tv;
        if (t != null) t.ping();
        for (Conn c : phones.values()) c.ping();
    }

    // ------------------------------------------------------------------ connection

    private static final class Conn {
        final int id;
        final Socket socket;
        final OutputStream out;
        final boolean isTv;
        volatile boolean closed;

        Conn(int id, Socket socket, OutputStream out, boolean isTv) {
            this.id = id;
            this.socket = socket;
            this.out = out;
            this.isTv = isTv;
        }

        void send(String text) {
            sendFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
        }

        void ping() {
            sendFrame(0x9, new byte[0]);
        }

        synchronized void sendFrame(int opcode, byte[] data) {
            if (closed) return;
            try {
                int len = data.length;
                out.write(0x80 | opcode);
                if (len < 126) {
                    out.write(len);
                } else if (len < 65536) {
                    out.write(126);
                    out.write((len >>> 8) & 0xFF);
                    out.write(len & 0xFF);
                } else {
                    out.write(127);
                    for (int i = 7; i >= 0; i--) out.write((int) (((long) len >>> (8 * i)) & 0xFF));
                }
                out.write(data);
                out.flush();
            } catch (IOException e) {
                close();
            }
        }

        void close() {
            if (closed) return;
            closed = true;
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }

    // ------------------------------------------------------------------ network address

    /** The TV's addresses on the local network, best first (Wi-Fi/Ethernet private IPv4). */
    public static List<String> lanAddresses() {
        List<String[]> found = new ArrayList<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback() || ni.isVirtual()) continue;
                String name = ni.getName() == null ? "" : ni.getName().toLowerCase(Locale.ROOT);
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress() || a.isLinkLocalAddress()) continue;
                    int score = 0;
                    if (a.isSiteLocalAddress()) score += 10;
                    if (name.startsWith("wlan") || name.startsWith("eth") || name.startsWith("en") || name.startsWith("wl")) score += 5;
                    if (name.startsWith("rmnet") || name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("docker") || name.startsWith("br-")) score -= 20;
                    found.add(new String[]{String.valueOf(score), a.getHostAddress()});
                }
            }
        } catch (Exception ignored) {
        }
        Collections.sort(found, (x, y) -> Integer.parseInt(y[0]) - Integer.parseInt(x[0]));
        List<String> out = new ArrayList<>();
        for (String[] f : found) out.add(f[1]);
        return out;
    }
}
