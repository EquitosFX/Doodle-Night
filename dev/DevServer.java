import com.equitosfx.doodlenight.GameServer;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

/**
 * Runs the real game server on a computer, serving the web files from the app's assets folder.
 * Open http://localhost:8080/tv/ for the TV screen and http://localhost:8080/ on phones.
 *
 *   javac -d dev/out app/src/main/java/com/equitosfx/doodlenight/GameServer.java dev/DevServer.java
 *   java -cp dev/out DevServer
 */
public class DevServer {
    public static void main(String[] args) throws Exception {
        File root = new File(args.length > 0 ? args[0] : "app/src/main/assets/web");
        GameServer server = new GameServer(path -> {
            File f = new File(root, path);
            try {
                return f.isFile() ? new FileInputStream(f) : null;
            } catch (IOException e) {
                return null;
            }
        }, msg -> System.out.println("[server] " + msg));
        int port = server.start(args.length > 1 ? Integer.parseInt(args[1]) : 8080);
        System.out.println("TV screen:  http://localhost:" + port + "/tv/");
        System.out.println("Phones:     http://" + (GameServer.lanAddresses().isEmpty() ? "localhost" : GameServer.lanAddresses().get(0)) + ":" + port + "/");
        Thread.currentThread().join();
    }
}
