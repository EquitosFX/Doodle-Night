# Doodle Night

A drawing-and-guessing party game for the NVIDIA Shield TV (and Google TV), played with phones as controllers.

- The TV app runs a small web server on your Wi-Fi. Phones scan the QR code on the TV and play in their browser, with nothing to install.
- The TV page holds the whole game. Phones send their taps and strokes, and the TV sends back what each phone should show.

## What's in so far

- **Joining:** scan the QR code, pick a name, colour and face. Players can change these in the lobby.
- **Host:** the first player to join gets the crown. They can tap any player in the lobby to pass the crown or remove them (the in-game menu does the same). The host can also start, pause, skip the drawer, go back to the lobby, and turn TV sound on or off.
- **Live drawing:** 20 colours including skin tones, 3 brush sizes, fill, eraser, undo and clear. Strokes appear on the TV as they're drawn.
- **Run-up to each turn:** a curtain wipe, a "Who's drawing next?" roulette, the artist reveal, then 3-2-1-GO! Phones count down too and buzz for the artist (Android only).
- **Watching:** six emoji reactions float up the TV beside the drawing. Each heart counts towards that drawing's ❤️ total, kept for a "crowd favourite" award later.
- **Tension and finish:** a ticking clock and red pulsing edge in the final seconds, a TIME'S UP stamp with a screen shake, and confetti with a fanfare when the round ends.
- **Sound:** all sound effects are generated in the app, so no audio files are needed.

## Phase 2: the actual game

- **Host settings:** rounds (1–5), drawing time (Classic 75/60/45s, Relaxed 90s or Quick 45s), word source (your own words, your words mixed with built-in ones, or built-in only), how many words each player writes (2–6), letter hints, wrong guesses shown on the TV, a bonus for the word's writer, and a family-friendly filter.
- **Writing:** each player secretly writes their words on their phone and marks each one Easy, Medium or Hard. The TV ticks people off as they finish, and the host can start without waiting. Your own words need 3 or more players; with fewer, the game uses the 511-word built-in bank.
- **Each turn:** roulette → "X's turn" → the artist picks one of 3 cards (Easy/Medium/Hard, never their own word) → 3-2-1-GO → draw.
- **Guessing:** guessers type on their phones. Matching ignores capitals, punctuation, accents, "a/an/the" and plurals. A near miss gets a private "So close!". Wrong guesses show in the TV feed, and correct ones show as "Sam got it!" without giving the word away. Letters are revealed at 50% and 75% of the time. The word's writer can't guess it and gets a bonus if someone else does.
- **Scoring:** guessers get 100/150/200 for Easy/Medium/Hard, scaled by how much time was left (never below 25%). The artist gets half that for each correct guess. Points are ×2 in round 2 and ×3 from round 3. The turn ends early when everyone has guessed.
- **End of turn:** the word is revealed with who wrote it and who scored what, then the scoreboard re-sorts itself.
- **Final scores:** winner (ties are handled), standings, and Best Artist, Best Guesser, Crowd Favourite and Quick Draw awards. The host can play again or go back to the lobby.

## Phase 3: finale, gallery, music and polish

- **Podium:** third and second rise up, a drum roll plays, then the winner rises with a crown, a cymbal crash and confetti. The awards follow, and anyone placed 4th or lower is listed alongside.
- **Gallery:** every drawing from the game is replayed stroke by stroke in a picture frame, with the word, the artist, who wrote the word, how many people guessed it and its hearts. It moves on by itself. The host's phone has Previous and Next, and so do ◀ ▶ on the remote.
- **Save your drawings:** after the game, each player can save their own drawings to their phone as pictures.
- **Music:** background music made in the app (a lobby tune, quieter thinking music while people draw, and a celebration for the finale). It goes quieter during drawing and when paused.
- **Volume:** music and sound effects each have Off, Low, Medium and High, set from the host's phone or the remote. Settings are remembered on the TV.
- **Remote menu:** press OK or Back on the Shield remote to start, pause, skip, open the gallery, play again, change volumes, end the game or exit, without a phone.

## Characters, music and extras

- **Characters:** 16 colours, 12 faces, 12 hats (cap, beanie, party hat, top hat, bow, headphones, flower, horns, halo, cowboy, wizard, antenna) and 8 extras (moustache, glasses, freckles, beard, eye patch, plaster, monocle, bow tie). The join screen has a live preview and a 🎲 Surprise me button. You can change your look any time in the lobby.
- **Photo avatars:** "📷 Take a selfie" or "🖼️ Choose a photo" on the join screen, line it up inside your character's outline (drag and zoom), and your own face becomes your character. Hats and extras still go on top. Photos are shrunk to about 5KB, stay on your Wi-Fi, and are forgotten when the TV app closes. Your phone remembers yours for next time.
- **Music styles:** Party, Chill (lo-fi), Arcade (chiptune), Funky (disco) or Shuffle. Each has lobby, drawing and finale versions. Set it from the host's phone or the remote.
- **Lobby emotes:** tap 👋 😂 🎉 😎 🙈 💃 on your phone and your character jumps on the TV.
- **Shape tools:** the drawing toolbar has a shape button. Tap it again to switch between straight line, rectangle and circle, then drag to draw with a live preview.
- **First and streaks:** the first correct guess gets a 🥇 bonus (25 × the round's multiplier). Guessing several in a row shows a 🔥 streak on the scoreboard and earns the On Fire award.
- **Artist's counter:** while drawing, the artist sees how many have guessed it (e.g. 1/3 ✓).
- **Smoother motion:** overlays fade out, phone screens slide in, and the timer ring and word line animate.

## Updating from inside the app

Like Skyfall, Doodle Night checks GitHub for a newer build each time it opens (at most once every 10 minutes). When one is available, a banner appears in the lobby. Press OK on the remote and choose **Update to build N**, or the host taps **Update the TV app** on their phone. It downloads with a progress bar, checks the file, and Android asks you to confirm the install. The first time, Android asks you to allow Doodle Night to install apps. Allow it and press Back, and the update carries on. Updates are only offered in the lobby or on the final scores, never mid-game.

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

1. **Connection, lobby and live drawing**, plus transitions, reactions and host handover
2. **Word writing, typed guessing, scoring and rounds**
3. **Podium, awards, gallery, music, remote menu and polish** (this build)

Signing uses the fixed key in `app/debug.keystore` (password `android`), so updates install over the top. That's fine for personal sideloading but not for publishing to a store.

## Game modes and extras (build 10)

- **Classic** – draw and guess, as before. Optional **Speed round** at the end: 25 seconds, triple points, no hints.
- **Telephone** – everyone writes a phrase, then it's passed round: drawn, guessed, drawn again. The chains are revealed one by one on the TV at the end. Best with 4 or more players.
- **Fake Out** – everyone draws a secret prompt, then the others write fake titles for each drawing and vote for the real one. You score for fooling people and for spotting the real title.
- **Word themes** – tick one or more of 10 themes (Animals, Food & drink, Christmas, Very British…). Tick none to use every word.
- **Hall of Fame** – the best drawing of each game is saved on the TV. The host can open it from their phone.
- **Leaderboard and player stats** – wins, games, best score, correct guesses and hearts are remembered on the TV for each player.
- **Announcer** – the Shield's text-to-speech reads out turns, the answer, round banners and the winner. You can turn it off in settings.

## Build 11

- **No word repeats** – every built-in word shown as a choice counts as used, picked or not. A player's own word that someone else has already seen is only used when nothing else is left.
- **Ruder adult mode** – about 360 adult words (up from 176) and 72 rude prompts.
- **Announcer voices** – 10 characters (game show host, posh butler, movie trailer, chipmunk, robot, your nan, Aussie, American, hyper, sleepy) or Surprise me. Each uses a different installed voice, accent, pitch and speed, plus its own catchphrases.
