# Doodle Night

A drawing-and-guessing party game for the NVIDIA Shield TV (and Google TV), played with phones as controllers.

- The TV app runs a small web server on your Wi-Fi. Phones scan the QR code on the TV and play in their browser, with nothing to install.
- The TV page holds the whole game. Phones send their taps and strokes, and the TV sends back what each phone should show.

## Install on the Shield

Every push to `main` builds a signed APK and publishes it as the **latest** release. Download `doodle-night.apk` from the repo's Releases page and sideload it (for example with Downloader or Send Files to TV). Each new build installs over the old one.

## Layout

| Path | What it is |
|---|---|
| `app/src/main/java/.../GameServer.java` | HTTP + WebSocket relay (plain Java, testable on a PC) |
| `app/src/main/java/.../MainActivity.java` | Starts the server and shows the TV page full-screen |
| `app/src/main/assets/web/tv/` | TV screen and all game logic |
| `app/src/main/assets/web/phone/` | Phone controller |
| `app/src/main/assets/web/shared.js` | Drawing engine and avatars used by both |
| `dev/` | Desktop server, server checks, browser play-test |

## Try it on a computer

```
javac -d dev/out app/src/main/java/com/equitosfx/doodlenight/GameServer.java dev/DevServer.java
java -cp dev/out DevServer
```

Open `http://localhost:8080/tv/` as the TV, and open `http://<computer-ip>:8080/` on phones.

## Build phases

1. **Connection, lobby and live drawing** (this build)
2. Word writing, typed guessing, scoring and rounds
3. Awards, gallery, sounds and polish

Signing uses the fixed key in `app/debug.keystore` (password `android`), so updates install over the top. That's fine for personal sideloading but not for publishing to a store.
