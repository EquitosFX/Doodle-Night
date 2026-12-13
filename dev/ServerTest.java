import com.equitosfx.doodlenight.GameServer;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Checks the game server end to end: pages are served and messages are relayed both ways. */
public class ServerTest {
    static int failures = 0;

    static void check(boolean ok, String what) {
        System.out.println((ok ? "PASS " : "FAIL ") + what);
        if (!ok) failures++;
    }

    static final class Client implements WebSocket.Listener {
        final LinkedBlockingQueue<String> got = new LinkedBlockingQueue<>();
        final StringBuilder part = new StringBuilder();
        WebSocket ws;

        @Override
        public CompletionStage<?> onText(WebSocket w, CharSequence data, boolean last) {
            part.append(data);
            if (last) {
                got.add(part.toString());
                part.setLength(0);
            }
            w.request(1);
            return null;
        }

        String next() throws InterruptedException {
            String s = got.poll(3, TimeUnit.SECONDS);
            return s == null ? "<timeout>" : s;
        }
    }

    static Client open(HttpClient http, int port, String role) throws Exception {
        Client c = new Client();
        c.ws = http.newWebSocketBuilder().buildAsync(URI.create("ws://127.0.0.1:" + port + "/ws?role=" + role), c).get(5, TimeUnit.SECONDS);
        return c;
    }

    public static void main(String[] args) throws Exception {
        File root = new File(args.length > 0 ? args[0] : "app/src/main/assets/web");
        GameServer server = new GameServer(path -> {
            File f = new File(root, path);
            try {
                return f.isFile() ? new FileInputStream(f) : null;
            } catch (IOException e) {
                return null;
            }
        }, null);
        int port = server.start(18080);
        HttpClient http = HttpClient.newHttpClient();
        String base = "http://127.0.0.1:" + port;

        HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(base + "/")).build(), HttpResponse.BodyHandlers.ofString());
        check(r.statusCode() == 200 && r.body().contains("phone.js"), "phone page served at /");
        r = http.send(HttpRequest.newBuilder(URI.create(base + "/tv/")).build(), HttpResponse.BodyHandlers.ofString());
        check(r.statusCode() == 200 && r.body().contains("tv.js"), "TV page served at /tv/");
        r = http.send(HttpRequest.newBuilder(URI.create(base + "/info")).build(), HttpResponse.BodyHandlers.ofString());
        check(r.statusCode() == 200 && r.body().contains("\"port\":" + port), "/info reports the port");
        r = http.send(HttpRequest.newBuilder(URI.create(base + "/fonts/fredoka-latin-700-normal.woff2")).build(), HttpResponse.BodyHandlers.ofString());
        check(r.statusCode() == 200 && r.headers().firstValue("content-type").orElse("").equals("font/woff2"), "font served");
        r = http.send(HttpRequest.newBuilder(URI.create(base + "/nope.js")).build(), HttpResponse.BodyHandlers.ofString());
        check(r.statusCode() == 404, "missing file is 404");

        Client tv = open(http, port, "tv");
        Client phone = open(http, port, "phone");
        String opened = tv.next();
        check(opened.startsWith("open|"), "TV told a phone joined (" + opened + ")");
        String id = opened.substring(5);

        phone.ws.sendText("{\"t\":\"hello\"}", true).get();
        check(tv.next().equals("msg|" + id + "|{\"t\":\"hello\"}"), "phone message relayed to TV");

        tv.ws.sendText(id + "|{\"t\":\"who\"}", true).get();
        check(phone.next().equals("{\"t\":\"who\"}"), "TV message relayed to one phone");

        tv.ws.sendText("*|{\"t\":\"all\"}", true).get();
        check(phone.next().equals("{\"t\":\"all\"}"), "TV broadcast reaches phones");

        StringBuilder big = new StringBuilder("{\"t\":\"p\",\"p\":[");
        for (int i = 0; i < 20000; i++) big.append(i % 800).append(',');
        big.append("0]}");
        phone.ws.sendText(big.toString(), true).get();
        check(tv.next().length() > 70000, "large message (" + big.length() + " chars) relayed");

        phone.ws.sendText("hb", true).get();
        check(phone.next().equals("hb"), "heartbeat answered");

        // A reloaded TV page is told about the phones already connected.
        Client tv2 = open(http, port, "tv");
        check(tv2.next().equals("open|" + id), "new TV connection learns existing phones");

        phone.ws.sendClose(WebSocket.NORMAL_CLOSURE, "bye").get();
        check(tv2.next().equals("close|" + id), "TV told the phone left");

        server.stop();
        System.out.println(failures == 0 ? "All server checks passed" : failures + " check(s) failed");
        System.exit(failures == 0 ? 0 : 1);
    }
}
