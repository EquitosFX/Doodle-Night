/* Doodle Night: TV host. Holds all game state; phones are thin controllers. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const MAX_PLAYERS = 10;
  const NAME_MAX = 12;
  const WORD_MAX = 30;
  // Test hook: ?speed=10 runs every timer ten times faster (used by the automated play-test only).
  const SPEED = Math.max(1, +(new URLSearchParams(location.search).get('speed') || 1));
  const ms = (x) => Math.round(x / SPEED);

  const T = { roundIntro: 3400, pick: 10000, countdown: 2400, reveal: 7000, revealShort: 4500 };
  const INTRO = { roulette: 2600, reveal: 2000 };
  const BASE = { easy: 100, medium: 150, hard: 200 };
  const DIFFS = ['easy', 'medium', 'hard'];
  const AUTHOR_BONUS = 50;
  const DRAWER_GRACE = 10000, HOST_GRACE = 15000, LOBBY_DROP = 60000;

  const TIMINGS = {
    classic: { label: 'Classic (75 / 60 / 45s)', secs: [75, 60, 45] },
    relaxed: { label: 'Relaxed (90s)', secs: [90, 90, 90] },
    quick: { label: 'Quick (45s)', secs: [45, 45, 45] }
  };
  const WORD_MODES = { ours: 'Our words only', mix: 'Our words + built-in', bank: 'Built-in words only' };

  /* ---------------- State ---------------- */
  let players = [];
  let nextPid = 1;
  let hostPid = null;
  const conns = new Map();
  const settings = {
    music: 1, sfx: 2, musicStyle: 'party', rounds: 3, timing: 'classic', wordsEach: 4, wordMode: 'ours',
    hints: true, showWrong: true, authorBonus: true, filter: true, adult: false,
    mode: 'classic', speedRound: false, categories: [], announcer: true, voice: 'host'
  };
  // Settings are remembered on the TV between games and app restarts.
  try {
    const saved = JSON.parse(localStorage.getItem('dn_settings') || '{}');
    Object.keys(settings).forEach((k) => { if (saved[k] != null && typeof saved[k] === typeof settings[k]) settings[k] = saved[k]; });
  } catch (e) { /* storage unavailable */ }
  function saveSettings() { try { localStorage.setItem('dn_settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } }
  FX.setVolumes(settings.music, settings.sfx);
  FX.setMusicStyle(settings.musicStyle);
  FX.setAnnouncer(settings.announcer);
  FX.setVoice(settings.voice);
  const MODES = { classic: 'Classic', telephone: 'Telephone', fakeout: 'Fake Out' };
  const STYLE_NAMES = { party: 'Party', chill: 'Chill', arcade: 'Arcade', funky: 'Funky', shuffle: 'Shuffle' };
  const STYLE_ORDER = Object.keys(STYLE_NAMES);
  const FIRST_BONUS = 25;
  const LEVELS = ['Off', 'Low', 'Medium', 'High'];
  const game = {
    phase: 'lobby',       // lobby | writing | roundIntro | intro | pick | countdown | drawing | reveal | final
    round: 0, order: [], turn: -1, drawerPid: null,
    phaseEndsAt: 0, phaseTotal: 0, paused: false, pausedRemaining: 0,
    endReason: null, turnId: 0, intro: null,
    loves: new Set(),
    choices: null, word: null, revealed: [], hintAt: [], letterIdx: [],
    guessed: new Map(),   // pid -> points this turn
    gains: [],            // [{pid, pts, kind}] this turn
    feed: [],
    finalInfo: null,
    usingOwnWords: true,
    drawOwn: false,       // with fewer than 3 players, everyone draws their own secret words
    gallery: [],          // finished drawings: {word, artist, author, ops, loves, round}
    galleryOpen: false, galleryIndex: 0
  };
  let pool = [];          // custom words: {id, text, diff, author, used}
  let bankUsed = new Set();
  let recentBank = [];    // built-in words offered in the last few turns
  let nextWordId = 1;
  const surface = new DN.Surface($('drawing'));

  const byPid = (pid) => players.find((p) => p.pid === pid) || null;
  const host = () => byPid(hostPid);
  const drawer = () => byPid(game.drawerPid);
  const connectedPlayers = () => players.filter((p) => p.connected);
  const av = (p, size) => DN.avatarSVG(DN.PLAYER_COLOURS[p.colour], p.face, size, p.hat, p.extra, p.photo);
  const esc = DN.escapeHtml;
  const inGame = () => ['roundIntro', 'intro', 'pick', 'countdown', 'drawing', 'reveal'].indexOf(game.phase) >= 0;
  // An optional speed round is added after the normal rounds: 25 seconds, no hints, triple points.
  const totalRounds = () => settings.rounds + (settings.speedRound ? 1 : 0);
  const isSpeed = () => settings.speedRound && game.round === settings.rounds;
  const multiplier = () => isSpeed() ? 3 : Math.min(game.round + 1, 3);
  const drawSecs = () => isSpeed() ? 25 : TIMINGS[settings.timing].secs[Math.min(game.round, 2)];
  const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);
  const TURN_ACTIVE = ['intro', 'pick', 'countdown', 'drawing'];

  function newPlayerStats(p) {
    p.score = 0; p.loves = 0; p.guessPts = 0; p.drawPts = 0; p.wrong = 0; p.fastest = null; p.correct = 0; p.streak = 0; p.bestStreak = 0;
  }

  /* ---------------- Connection to the relay ---------------- */
  let ws = null, wsOpen = false;
  function connect() {
    ws = new WebSocket('ws://' + location.host + '/ws?role=tv');
    ws.onopen = () => { wsOpen = true; };
    ws.onmessage = (e) => handleRaw(e.data);
    ws.onclose = () => { wsOpen = false; conns.clear(); setTimeout(connect, 700); };
    ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
  }
  setInterval(() => { if (wsOpen) ws.send('hb'); }, 5000);

  function handleRaw(s) {
    if (s === 'hb') return;
    const a = s.indexOf('|');
    if (a < 0) return;
    const kind = s.slice(0, a), rest = s.slice(a + 1);
    if (kind === 'open') { const id = +rest; conns.set(id, null); sendTo(id, { t: 'who' }); }
    else if (kind === 'close') onConnClosed(+rest);
    else if (kind === 'msg') {
      const b = rest.indexOf('|');
      const id = +rest.slice(0, b);
      let m;
      try { m = JSON.parse(rest.slice(b + 1)); } catch (e) { return; }
      if (m && typeof m === 'object') onMessage(id, m);
    }
  }
  function sendTo(target, obj) { if (wsOpen && target != null) ws.send(target + '|' + JSON.stringify(obj)); }

  /* ---------------- Messages from phones ---------------- */
  function onMessage(id, m) {
    if (!conns.has(id)) conns.set(id, null);
    if (m.t === 'hello') return onHello(id, m);
    if (m.t === 'join') return onJoin(id, m);
    const pid = conns.get(id);
    const p = pid != null ? byPid(pid) : null;
    if (!p || p.conn !== id) return;
    onPlayerMessage(p, m);
  }

  function onHello(id, m) {
    const token = typeof m.token === 'string' ? m.token.slice(0, 64) : '';
    const p = token ? players.find((q) => q.token === token) : null;
    if (!p) { sendTo(id, { t: 'welcome', you: false }); sendJoinInfo(id); return; }
    if (p.conn != null && p.conn !== id && conns.get(p.conn) === p.pid) conns.set(p.conn, null);
    const wasOff = !p.connected;
    p.conn = id; p.connected = true; p.offSince = 0;
    conns.set(id, p.pid);
    sendTo(id, { t: 'welcome', you: true });
    sendAllPhotos(id);
    if (isModeStep() || game.phase === 'tReveal') sendTask(p);
    if (wasOff) toast(p.name + ' is back');
    broadcastState();
    if (p.pid === game.drawerPid && game.phase === 'drawing') {
      Object.keys(surface.live).forEach((sid) => surface.endStroke(sid));
      sendTo(id, { t: 'ops', ops: surface.ops, turnId: game.turnId });
    }
  }

  // Photos travel separately from the game state (they're big), and only when they change.
  function sharePhoto(p) {
    conns.forEach((pid, id) => { if (pid != null) sendTo(id, { t: 'photo', pid: p.pid, v: p.photoV, data: p.photo }); });
  }
  function sendAllPhotos(id) {
    players.forEach((p) => { if (p.photo) sendTo(id, { t: 'photo', pid: p.pid, v: p.photoV, data: p.photo }); });
  }

  function cleanName(s) {
    return String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  }
  function takenColours(exceptPid) { return players.filter((p) => p.pid !== exceptPid).map((p) => p.colour); }

  function vetProfile(m, selfPid) {
    const name = cleanName(m.name);
    if (!name) return { error: 'Type a name first.' };
    if (settings.filter && WORDBANK.isRude(name)) return { error: 'Let\'s keep names family-friendly.' };
    const clash = players.find((q) => q.pid !== selfPid && q.name.toLowerCase() === name.toLowerCase());
    if (clash) return { error: 'There\'s already a ' + clash.name + ' playing. Try another name.' };
    let colour = (m.colour | 0);
    if (colour < 0 || colour >= DN.PLAYER_COLOURS.length) colour = 0;
    const taken = takenColours(selfPid);
    if (taken.indexOf(colour) >= 0) {
      colour = DN.PLAYER_COLOURS.findIndex((_, i) => taken.indexOf(i) < 0);
      if (colour < 0) colour = 0;
    }
    let face = (m.face | 0);
    if (face < 0 || face >= DN.FACE_COUNT) face = 0;
    let hat = (m.hat | 0);
    if (hat < 0 || hat >= DN.HAT_COUNT) hat = 0;
    let extra = (m.extra | 0);
    if (extra < 0 || extra >= DN.EXTRA_COUNT) extra = 0;
    // Photo: undefined = keep the current one, '' = remove, otherwise a small JPEG from the phone.
    let photo;
    if (m.photo === '' || m.photo === null) photo = '';
    else if (m.photo != null) { if (!DN.okPhoto(m.photo)) return { error: 'That photo didn\'t come through. Try another one.' }; photo = m.photo; }
    return { name, colour, face, hat, extra, photo };
  }

  function onJoin(id, m) {
    if (conns.get(id) != null) return;
    const token = typeof m.token === 'string' ? m.token.slice(0, 64) : '';
    if (!token) return;
    if (players.some((q) => q.token === token)) return onHello(id, { token });
    if (players.length >= MAX_PLAYERS) return sendTo(id, { t: 'joinError', msg: 'Sorry, the game is full (10 players).' });
    const v = vetProfile(m, null);
    if (v.error) return sendTo(id, { t: 'joinError', msg: v.error });
    const p = { pid: nextPid++, token, name: v.name, colour: v.colour, face: v.face, hat: v.hat, extra: v.extra, photo: v.photo || '', photoV: v.photo ? 1 : 0, conn: id, connected: true, offSince: 0, lastReact: 0, lastGuess: 0, words: [], wordsDone: false };
    newPlayerStats(p);
    players.push(p);
    conns.set(id, p.pid);
    if (!host()) hostPid = p.pid;
    if (inGame()) game.order.push(p.pid);
    sendTo(id, { t: 'welcome', you: true });
    sendAllPhotos(id);
    if (p.photo) sharePhoto(p);
    toast(p.name + ' joined!');
    FX.play('join');
    broadcastState();
  }

  function cleanPts(a) {
    const out = [];
    if (!Array.isArray(a)) return out;
    for (let i = 0; i + 1 < a.length && i < 4000; i += 2) {
      const x = +a[i], y = +a[i + 1];
      if (isFinite(x) && isFinite(y)) out.push(Math.max(-50, Math.min(850, x)), Math.max(-50, Math.min(1050, y)));
    }
    return out;
  }
  const okColour = (c) => DN.INK_COLOURS.indexOf(c) >= 0 || DN.INK_EXTRA.indexOf(c) >= 0 || c === DN.ERASER;

  let lastReactSound = 0;
  function onPlayerMessage(p, m) {
    if (onModeMessage(p, m)) return;
    const isHost = p.pid === hostPid;
    const isDrawing = game.phase === 'drawing' && p.pid === game.drawerPid && !game.paused;
    switch (m.t) {
      case 's': if (isDrawing && okColour(m.c) && DN.BRUSH_SIZES.indexOf(m.w) >= 0) surface.startStroke(String(m.id), m.c, m.w, cleanPts(m.p)); break;
      case 'p': if (isDrawing) surface.addPoints(String(m.id), cleanPts(m.p)); break;
      case 'e': if (isDrawing) surface.endStroke(String(m.id)); break;
      case 'f': if (isDrawing && okColour(m.c) && isFinite(m.x) && isFinite(m.y)) surface.fill(+m.x, +m.y, m.c); break;
      case 'u': if (isDrawing) surface.undo(); break;
      case 'c': if (isDrawing) surface.clear(); break;

      case 'guess': onGuess(p, m.text); break;
      case 'choose':
        if (game.phase === 'pick' && p.pid === game.drawerPid && !game.paused) {
          const c = (game.choices || []).find((w) => w.id === m.id);
          if (c) chooseWord(c);
        }
        break;
      case 'words': onWords(p, m); break;
      case 'suggest': {
        if (game.phase !== 'writing') break;
        const diff = DIFFS.indexOf(m.diff) >= 0 ? m.diff : 'medium';
        const taken = new Set(players.flatMap((q) => (q.words || []).map((w) => w.text.toLowerCase())));
        const opts = bankList(diff).filter((t) => !taken.has(t.toLowerCase()));
        const text = opts[Math.floor(Math.random() * opts.length)] || '';
        sendTo(p.conn, { t: 'suggestion', row: m.row | 0, text });
        break;
      }

      case 'react': {
        const i = m.i | 0, now = Date.now();
        if (i < 0 || i >= DN.REACTIONS.length) break;
        const modeReact = ['tReveal', 'fLie', 'fVote', 'fResult'].indexOf(game.phase) >= 0;
        if (p.pid === game.drawerPid || !(game.phase === 'drawing' || game.phase === 'reveal' || modeReact)) break;
        if (modeReact) {
          if (now - p.lastReact < 300) break;
          p.lastReact = now;
          FX.floatReaction(DN.REACTIONS[i], av(p, 40));
          if (i === 0) {
            if (game.phase === 'tReveal') {
              const e = (tel.chains[tel.rv.chain] || { entries: [] }).entries[tel.rv.entry];
              if (e && e.type === 'draw' && !e.loves.has(p.pid) && e.pid !== p.pid) { e.loves.add(p.pid); if (e.gallery) e.gallery.loves = e.loves.size; const a = byPid(e.pid); if (a) a.loves++; renderShow(); FX.play('love'); }
            } else {
              const item = fk.items[fk.idx];
              if (item && item.pid !== p.pid && !game.loves.has(p.pid)) { game.loves.add(p.pid); item.gallery.loves = game.loves.size; const a = byPid(item.pid); if (a) a.loves++; FX.play('love'); sendTo(p.conn, stateFor(p)); }
            }
          } else FX.play('react');
          break;
        }
        if (now - p.lastReact < 300) break;
        p.lastReact = now;
        FX.floatReaction(DN.REACTIONS[i], av(p, 40));
        if (i === 0 && !game.loves.has(p.pid)) {
          game.loves.add(p.pid);
          const d = drawer();
          if (d) d.loves++;
          renderLoves();
          FX.play('love');
          sendTo(p.conn, stateFor(p));
        } else if (now - lastReactSound > 120) { lastReactSound = now; FX.play('react'); }
        break;
      }

      case 'profile': {
        if (game.phase !== 'lobby') break;
        const v = vetProfile(m, p.pid);
        if (v.error) { sendTo(p.conn, { t: 'joinError', msg: v.error }); break; }
        p.name = v.name; p.colour = v.colour; p.face = v.face; p.hat = v.hat; p.extra = v.extra;
        if (v.photo !== undefined && v.photo !== p.photo) { p.photo = v.photo; p.photoV = (p.photoV || 0) + 1; sharePhoto(p); }
        sendTo(p.conn, { t: 'profileOk' });
        broadcastState();
        break;
      }

      case 'skipTurn':
        if ((game.phase === 'drawing' || game.phase === 'pick') && p.pid === game.drawerPid) endTurn('skipped');
        break;
      case 'leave': removePlayer(p, 'left'); break;

      // Host
      case 'start': if (isHost && game.phase === 'lobby' && connectedPlayers().length >= 1) startGame(); break;
      case 'startRounds': if (isHost && game.phase === 'writing') beginRounds(); break;
      case 'settings': if (isHost && game.phase === 'lobby') applySettings(m.s || {}); break;
      case 'pause': if (isHost) setPaused(true); break;
      case 'resume': if (isHost) setPaused(false); break;
      case 'skipDrawer': if (isHost && TURN_ACTIVE.indexOf(game.phase) >= 0) endTurn('hostSkipped'); break;
      case 'toLobby': if (isHost && game.phase !== 'lobby') backToLobby(game.phase === 'final' ? null : 'The host ended the game.'); break;
      case 'playAgain': if (isHost && (game.phase === 'final' || (game.phase === 'tReveal' && tel.rv.done))) { backToLobby(); setTimeout(() => { if (game.phase === 'lobby') startGame(); }, ms(1400)); } break;
      case 'volume': if (isHost) setVolume(m.music, m.sfx); break;
      case 'musicStyle': if (isHost) setMusicStyle(m.style); break;
      case 'showHof': if (isHost && (game.phase === 'lobby' || game.phase === 'final')) openHof(0); break;
      case 'hofStep': if (isHost && hofOpen) openHof(hofIndex + (m.d < 0 ? -1 : 1)); break;
      case 'closeHof': if (isHost) closeHof(); break;
      case 'showBoard': if (isHost && (game.phase === 'lobby' || game.phase === 'final')) openBoard(); break;
      case 'closeBoard': if (isHost) closeBoard(); break;
      case 'emote': {
        const i = m.i | 0, now = Date.now();
        if (i < 0 || i >= DN.EMOTES.length || game.phase !== 'lobby' || now - p.lastReact < 500) break;
        p.lastReact = now;
        emoteInLobby(p, DN.EMOTES[i]);
        break;
      }
      case 'updateApp': if (isHost) installUpdate(); break;
      case 'checkUpdate': if (isHost) checkForUpdate(); break;
      case 'showGallery': if (isHost && game.phase === 'final') openGallery(0); break;
      case 'galleryStep': if (isHost && game.galleryOpen) openGallery(game.galleryIndex + (m.d < 0 ? -1 : 1)); break;
      case 'closeGallery': if (isHost) closeGallery(); break;
      case 'galleryData':
        sendTo(p.conn, { t: 'galleryData', items: game.gallery.map((g) => ({ word: g.word, artist: g.artist, artistPid: g.artistPid, ops: g.ops })) });
        break;
      case 'kick': { const q = byPid(m.pid | 0); if (isHost && q && q !== p) removePlayer(q, 'kicked'); break; }
      case 'makeHost': { const q = byPid(m.pid | 0); if (isHost && q && q !== p) setHost(q); break; }
    }
  }

  function applySettings(s) {
    if (s.rounds != null) settings.rounds = Math.max(1, Math.min(5, s.rounds | 0));
    if (s.timing && TIMINGS[s.timing]) settings.timing = s.timing;
    if (s.wordsEach != null) settings.wordsEach = Math.max(2, Math.min(6, s.wordsEach | 0));
    if (s.wordMode && WORD_MODES[s.wordMode]) settings.wordMode = s.wordMode;
    ['hints', 'showWrong', 'authorBonus', 'filter', 'adult', 'speedRound', 'announcer'].forEach((k) => { if (s[k] != null) settings[k] = !!s[k]; });
    if (s.mode && MODES[s.mode]) settings.mode = s.mode;
    if (Array.isArray(s.categories)) settings.categories = s.categories.filter((c) => WORDBANK.CATEGORIES[c]);
    if (s.toggleCategory && WORDBANK.CATEGORIES[s.toggleCategory]) {
      const i = settings.categories.indexOf(s.toggleCategory);
      if (i >= 0) settings.categories.splice(i, 1); else settings.categories.push(s.toggleCategory);
    }
    FX.setAnnouncer(settings.announcer);
    if (s.voice && FX.VOICES[s.voice]) {
      settings.voice = s.voice;
      FX.setVoice(s.voice);
      if (settings.announcer) FX.say(s.voice === 'shuffle' ? 'Surprise! A different voice every time.' : 'Hello everyone! I\'ll be your announcer tonight.', 0, { flair: true });
    }
    if (s.adult === true) settings.filter = false;   // adult mode turns the family-friendly filter off
    if (s.filter === true) settings.adult = false;
    saveSettings();
    FX.play('nav');
    broadcastState();
  }

  function setVolume(music, sfx) {
    if (music != null) settings.music = Math.max(0, Math.min(3, music | 0));
    if (sfx != null) settings.sfx = Math.max(0, Math.min(3, sfx | 0));
    FX.setVolumes(settings.music, settings.sfx);
    saveSettings();
    FX.play('nav');
    broadcastState();
    renderTvMenu();
  }

  function setMusicStyle(style) {
    if (!STYLE_NAMES[style]) return;
    settings.musicStyle = style;
    FX.setMusicStyle(style);
    saveSettings();
    toast('🎶 Music: ' + STYLE_NAMES[style]);
    broadcastState();
    renderTvMenu();
  }

  // Lobby emotes: the player's tile jumps and their emoji floats up from it.
  function emoteInLobby(p, emoji) {
    const idx = players.indexOf(p);
    const el = slotEls[idx];
    if (!el || shownScreen !== 'lobby') return;
    el.classList.remove('jump'); void el.offsetWidth; el.classList.add('jump');
    const stage = $('stage').getBoundingClientRect(), r = el.getBoundingClientRect();
    const scale = stage.width / 1920 || 1;
    const x = (r.left - stage.left + r.width / 2) / scale, y = (r.top - stage.top) / scale;
    FX.floatAt(emoji, x, y);
    FX.play('react');
  }

  function setHost(q) {
    if (!q || q.pid === hostPid) return;
    hostPid = q.pid;
    toast('👑 ' + q.name + ' is now the host');
    FX.play('crown');
    crownArrived = q.pid;
    broadcastState();
  }

  function onConnClosed(id) {
    const pid = conns.get(id);
    conns.delete(id);
    const p = pid != null ? byPid(pid) : null;
    if (p && p.conn === id) { p.conn = null; p.connected = false; p.offSince = Date.now(); broadcastState(); }
  }

  function removePlayer(p, why) {
    const idx = players.indexOf(p);
    if (idx < 0) return;
    players.splice(idx, 1);
    if (p.conn != null) { if (why === 'kicked') sendTo(p.conn, { t: 'kicked' }); conns.set(p.conn, null); }
    toast(why === 'kicked' ? p.name + ' was removed' : p.name + ' left');
    FX.play('leave');
    if (p.pid === hostPid) { const next = connectedPlayers()[0] || players[0]; hostPid = null; if (next) setHost(next); }
    if (p.pid === game.drawerPid && TURN_ACTIVE.indexOf(game.phase) >= 0) endTurn('drawerLeft', p.name);
    if (players.length === 0 && game.phase !== 'lobby') backToLobby();
    checkWritingDone();
    checkAllGuessed();
    broadcastState();
  }

  /* ---------------- Writing secret words ---------------- */
  function onWords(p, m) {
    if (game.phase !== 'writing') return;
    const list = Array.isArray(m.list) ? m.list.slice(0, settings.wordsEach) : [];
    const words = [], problems = [];
    list.forEach((w) => {
      const text = String((w && w.text) || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, WORD_MAX);
      const diff = DIFFS.indexOf(w && w.diff) >= 0 ? w.diff : 'medium';
      if (!text) return;
      if (!/[a-z]/i.test(WORDBANK.normalise(text))) { problems.push('"' + text + '" needs some letters'); return; }
      if (settings.filter && WORDBANK.isRude(text)) { problems.push('"' + text + '" isn\'t family-friendly'); return; }
      if (words.some((x) => WORDBANK.isMatch(x.text, text))) return;
      words.push({ text, diff });
    });
    p.words = words;
    const was = p.wordsDone;
    if (m.done && problems.length) {
      p.wordsDone = false;
      sendTo(p.conn, { t: 'wordsError', msg: problems.join(', ') + '.' });
    } else if (m.done && words.length < settings.wordsEach) {
      p.wordsDone = false;
      sendTo(p.conn, { t: 'wordsError', msg: 'Write ' + settings.wordsEach + ' different words first.' });
    } else {
      p.wordsDone = !!m.done;
      if (p.wordsDone && !was) FX.play('pick');
    }
    broadcastState();
    checkWritingDone();
  }

  function checkWritingDone() {
    if (game.phase !== 'writing') return;
    const cp = connectedPlayers();
    if (cp.length && cp.every((p) => p.wordsDone)) {
      setTimeout(() => {
        if (game.phase === 'writing' && connectedPlayers().every((p) => p.wordsDone)) beginRounds();
      }, ms(900));
    }
  }

  function buildPool() {
    pool = [];
    shuffle(players.slice()).forEach((p) => (p.words || []).forEach((w) => {
      if (pool.some((x) => WORDBANK.isMatch(x.text, w.text))) return;
      pool.push({ id: 'w' + (nextWordId++), text: w.text, diff: w.diff, author: p.pid, used: false });
    }));
  }

  /* ---------------- Game flow ---------------- */
  function setPhase(phase, dur) {
    game.phase = phase;
    game.phaseTotal = dur ? ms(dur) : 0;
    game.phaseEndsAt = dur ? Date.now() + ms(dur) : 0;
  }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  function startGame() {
    closeHof(); closeBoard();
    if (settings.mode === 'telephone') return startTelephone();
    if (settings.mode === 'fakeout') return startFakeout();
    players.forEach((p) => { newPlayerStats(p); p.words = []; p.wordsDone = false; });
    game.paused = false;
    game.round = 0;
    game.finalInfo = null;
    game.guessed = new Map();
    bankUsed = new Set(); recentBank = [];
    pool = [];
    scoreOrder = [];
    game.gallery = [];
    closeGallery(true);
    game.usingOwnWords = settings.wordMode !== 'bank';
    game.drawOwn = connectedPlayers().length < 3;
    if (game.usingOwnWords && game.drawOwn) toast('Just a few of you, so everyone draws their own secret words', 6000);
    if (game.usingOwnWords) { setPhase('writing'); broadcastState(); }
    else beginRounds();
  }

  function beginRounds() {
    if (game.phase !== 'writing' && game.phase !== 'lobby') return;
    if (game.usingOwnWords) buildPool();
    game.round = 0;
    startRound(true);
  }

  function startRound(first) {
    game.order = shuffle(connectedPlayers().map((p) => p.pid));
    game.turn = -1;
    game.drawerPid = null;
    game.word = null;
    game.guessed = new Map();
    surface.setOps([]);
    game.feed = [];
    hideOverlays();
    roundBannerShown = false;
    // The first round waits for the curtain to clear before the banner drops in.
    roundBannerDelay = first ? 1500 : 0;
    setPhase('roundIntro', T.roundIntro + roundBannerDelay);
    broadcastState();
  }

  function nextTurn() {
    let p = null;
    while (!p) {
      game.turn++;
      if (game.turn >= game.order.length) {
        game.round++;
        if (game.round >= totalRounds()) return finishGame();
        return startRound(false);
      }
      const cand = byPid(game.order[game.turn]);
      if (cand && cand.connected) p = cand;
    }
    game.drawerPid = p.pid;
    game.endReason = null;
    game.turnId++;
    game.loves = new Set();
    game.word = null; game.choices = null; game.revealed = []; game.guessed = new Map(); game.gains = [];
    game.feed = [];
    surface.setOps([]);
    const intro = { lead: 300, roulette: connectedPlayers().length >= 2 ? INTRO.roulette : 0, reveal: INTRO.reveal };
    intro.total = intro.lead + intro.roulette + intro.reveal;
    game.intro = { lead: ms(intro.lead), roulette: ms(intro.roulette), reveal: ms(intro.reveal), total: ms(intro.total) };
    introShown = { turnId: game.turnId, stage: null };
    hideOverlays();
    setPhase('intro', intro.total);
    broadcastState();
  }

  function startPick() {
    hideOverlays();
    const d = drawer();
    game.choices = pickChoices(d);
    setPhase('pick', T.pick);
    $('choosingAvatar').innerHTML = av(d, 160);
    $('choosingText').innerHTML = '<b>' + esc(d.name) + '</b> is choosing a word…';
    showEl($('choosing'));
    broadcastState();
  }

  // Three cards for the drawer: one per difficulty where possible, never their own words.
  function pickChoices(d) {
    const out = [];
    const guessers = connectedPlayers().filter((p) => p.pid !== d.pid);
    const takeCustom = (diff, allowSeen) => {
      const c = pool.filter((w) => !w.used && (!diff || w.diff === diff) && out.indexOf(w) < 0 &&
        (game.drawOwn ? w.author === d.pid
          // Never your own word, and never one whose writer would be the only person able to guess it.
          : w.author !== d.pid && !(guessers.length === 1 && guessers[0].pid === w.author)));
      // Words another player has already seen as a choice would give the answer away: use fresh ones first.
      const seenByOther = (w) => w.seenBy && Array.from(w.seenBy).some((pid) => pid !== d.pid);
      const fresh = c.filter((w) => !seenByOther(w));
      const from = fresh.length ? fresh : allowSeen ? c : [];
      return from.length ? from[Math.floor(Math.random() * from.length)] : null;
    };
    const takeBank = (diff) => {
      const notOut = (t) => !out.some((w) => w.text === t);
      let options = bankList(diff).filter((t) => !bankUsed.has(t) && notOut(t));
      if (!options.length) {
        // Every word in this list has been shown: start it again, but never with anything from the last few turns.
        bankList(diff).forEach((t) => { if (recentBank.indexOf(t) < 0) bankUsed.delete(t); });
        options = bankList(diff).filter((t) => !bankUsed.has(t) && notOut(t));
      }
      if (!options.length) return null;
      const t = options[Math.floor(Math.random() * options.length)];
      return { id: 'b' + (nextWordId++), text: t, diff, author: null, bank: true };
    };
    DIFFS.forEach((diff) => {
      let w = null;
      if (game.usingOwnWords) {
        if (settings.wordMode === 'mix' && Math.random() < 0.4) w = takeBank(diff);
        w = w || takeCustom(diff) || (settings.wordMode === 'ours' ? takeCustom(null) : null);
      }
      // A built-in word beats one of ours that someone else has already seen; a seen one is the last resort.
      w = w || takeBank(diff) || takeBank('medium') || takeBank('easy') || (game.usingOwnWords ? takeCustom(diff, true) || takeCustom(null, true) : null);
      if (w) out.push(w);
    });
    // Everything offered counts as seen, picked or not, so it can't turn up for the next player.
    out.forEach((w) => {
      if (w.bank) { bankUsed.add(w.text); recentBank.push(w.text); }
      else { (w.seenBy = w.seenBy || new Set()).add(d.pid); }
    });
    if (recentBank.length > 30) recentBank.splice(0, recentBank.length - 30);
    return out.sort((a, b) => DIFFS.indexOf(a.diff) - DIFFS.indexOf(b.diff));
  }

  // Built-in words: adult set, the chosen categories, or everything.
  const EVERYTHING = {};
  DIFFS.forEach((d) => {
    const all = WORDBANK.WORDS[d].slice();
    Object.keys(WORDBANK.CATEGORIES).forEach((c) => WORDBANK.CATEGORIES[c][d].forEach((w) => { if (all.indexOf(w) < 0) all.push(w); }));
    EVERYTHING[d] = all;
  });
  const bankList = (diff) => {
    if (settings.adult) return WORDBANK.ADULT[diff];
    if (settings.categories.length) {
      const out = [];
      settings.categories.forEach((c) => WORDBANK.CATEGORIES[c][diff].forEach((w) => { if (out.indexOf(w) < 0) out.push(w); }));
      if (out.length) return out;
    }
    return EVERYTHING[diff];
  };

  function chooseWord(w) {
    if (game.phase !== 'pick' || !w) return;
    game.word = w;
    if (w.bank) bankUsed.add(w.text); else w.used = true;
    const letters = [];
    for (let i = 0; i < w.text.length; i++) if (isLetter(w.text[i])) letters.push(i);
    game.letterIdx = letters;
    game.revealed = [];
    game.hintAt = !settings.hints || isSpeed() ? [] : letters.length >= 5 ? [0.5, 0.75] : letters.length >= 3 ? [0.65] : [];
    fadeOut($('choosing'));
    FX.play('pick');
    countShown = null;
    setPhase('countdown', T.countdown);
    broadcastState();
  }

  function autoChoose() {
    const c = game.choices || [];
    chooseWord(c.find((w) => w.diff === 'medium') || c[0]);
  }

  function beginDrawing() {
    hideOverlays();
    showCountdown('GO!');
    setTimeout(hideCountdown, 650);
    setPhase('drawing', drawSecs() * 1000);
    broadcastState();
  }

  /* ---------------- Guessing ---------------- */
  function eligibleGuessers() {
    const author = game.word ? game.word.author : null;
    return connectedPlayers().filter((p) => p.pid !== game.drawerPid && p.pid !== author);
  }

  function onGuess(p, raw) {
    if (game.phase !== 'drawing' || game.paused || !game.word) return;
    if (p.pid === game.drawerPid || p.pid === game.word.author || game.guessed.has(p.pid)) return;
    const now = Date.now();
    if (now - p.lastGuess < 350) return;
    p.lastGuess = now;
    const text = String(raw || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!text) return;
    if (WORDBANK.isMatch(text, game.word.text)) {
      const frac = Math.max(0.25, remainingMs() / game.phaseTotal);
      const mult = multiplier();
      const base = BASE[game.word.diff] || 150;
      const pts = round5(base * frac) * mult;
      const dpts = round5(base * 0.5 * frac) * mult;
      const first = game.guessed.size === 0;
      const bonus = first && eligibleGuessers().length > 1 ? FIRST_BONUS * mult : 0;
      p.score += pts + bonus; p.guessPts += pts + bonus; p.correct++;
      p.streak = (p.streak || 0) + 1;
      p.bestStreak = Math.max(p.bestStreak || 0, p.streak);
      const took = (game.phaseTotal - remainingMs()) * SPEED;
      if (p.fastest == null || took < p.fastest) p.fastest = took;
      game.guessed.set(p.pid, pts + bonus);
      addGain(p.pid, pts + bonus, 'guess');
      const d = drawer();
      if (d) { d.score += dpts; d.drawPts += dpts; addGain(d.pid, dpts, 'draw'); }
      game.feed.push({ kind: 'correct', pid: p.pid, text: p.name + (bonus ? ' got it first! 🥇' : ' got it!'), pts: pts + bonus });
      if (p.streak >= 3) game.feed.push({ kind: 'streak', pid: p.pid, text: '🔥 ' + p.name + ' is on a ' + p.streak + '-guess streak!' });
      FX.play('correct');
      sendTo(p.conn, { t: 'guessResult', ok: true, pts: pts + bonus, first: !!bonus, streak: p.streak });
      broadcastState();
      checkAllGuessed();
    } else if (WORDBANK.isClose(text, game.word.text)) {
      sendTo(p.conn, { t: 'guessResult', close: true, text });
    } else {
      p.wrong++;
      if (settings.showWrong && !(settings.filter && WORDBANK.isRude(text))) {
        game.feed.push({ kind: 'wrong', pid: p.pid, text });
        if (game.feed.length > 30) game.feed.shift();
        renderFeed();
      }
      FX.play('wrong');
      sendTo(p.conn, { t: 'guessResult', ok: false, text });
    }
  }

  function addGain(pid, pts, kind) {
    const g = game.gains.find((x) => x.pid === pid && x.kind === kind);
    if (g) g.pts += pts; else game.gains.push({ pid, pts, kind });
  }

  function checkAllGuessed() {
    if (game.phase !== 'drawing') return;
    const everyone = () => { const el = eligibleGuessers(); return el.length && el.every((p) => game.guessed.has(p.pid)); };
    if (everyone()) setTimeout(() => { if (game.phase === 'drawing' && everyone()) endTurn('allGuessed'); }, ms(700));
  }

  function revealHint() {
    const hidden = game.letterIdx.filter((i) => game.revealed.indexOf(i) < 0);
    if (hidden.length <= 1) return;
    game.revealed.push(hidden[Math.floor(Math.random() * hidden.length)]);
    FX.play('hint');
    broadcastState();
  }

  const isLetter = (ch) => /[\p{L}\p{N}]/u.test(ch);
  function blanks(revealAll) {
    if (!game.word) return [];
    return game.word.text.split('').map((ch, i) => {
      if (ch === ' ') return ' ';
      if (!isLetter(ch)) return ch;
      return revealAll || game.revealed.indexOf(i) >= 0 ? ch.toUpperCase() : '_';
    });
  }

  /* ---------------- End of turn ---------------- */
  function endTurn(reason, nameOverride) {
    const d = drawer();
    const dname = nameOverride || (d ? d.name : 'The drawer');
    game.endReason = reason;
    hideOverlays();
    const author = game.word && game.word.author ? byPid(game.word.author) : null;
    if (game.phase === 'drawing' && game.word && settings.authorBonus && author && author.pid !== game.drawerPid && game.guessed.size > 0) {
      const b = AUTHOR_BONUS * multiplier();
      author.score += b; addGain(author.pid, b, 'author');
    }
    const ribbon = {
      time: 'TIME\'S UP!',
      allGuessed: 'EVERYONE GOT IT!',
      skipped: dname + ' skipped',
      hostSkipped: 'The host skipped ' + dname,
      drawerLeft: dname + ' disconnected'
    }[reason] || 'Turn over';
    if (reason === 'time') { FX.play('timesUp'); shakeCanvas(); FX.say('Time\'s up! It was ' + (game.word ? game.word.text : ''), 700); }
    else if (reason === 'allGuessed') { FX.play('allGuessed'); FX.confetti(70, 960, 600); FX.say('Everyone got it!', 500); }
    else FX.play('leave');
    const drew = game.phase === 'drawing' && game.word;
    if (drew) eligibleGuessers().forEach((q) => { if (!game.guessed.has(q.pid)) q.streak = 0; });
    if (drew && surface.ops.length && d) {
      game.gallery.push({
        word: game.word.text, artist: d.name, artistPid: d.pid, colour: d.colour, face: d.face, hat: d.hat, extra: d.extra, photo: d.photo,
        author: author ? author.name : null, ops: JSON.parse(JSON.stringify(surface.ops)), loves: game.loves.size,
        round: game.round + 1, guessed: game.guessed.size
      });
    }
    if (drew) {
      showReveal(ribbon, reason, author);
      setPhase('reveal', T.reveal);
    } else {
      if (game.word && !game.word.bank) game.word.used = false; // never drawn: it can come round again
      game.word = null;
      const next = upcomingDrawer();
      announce(null, esc(ribbon), next ? 'Next up: ' + next.name : '', true);
      setPhase('reveal', T.revealShort);
    }
    broadcastState();
    setTimeout(() => sortScores(true), ms(1200));
  }

  function showReveal(ribbon, reason, author) {
    $('revealRibbon').textContent = ribbon;
    $('revealRibbon').className = 'reveal-ribbon ' + (reason === 'allGuessed' ? 'good' : reason === 'time' ? 'bad' : '');
    $('revealWord').textContent = game.word.text.toUpperCase();
    $('revealAuthor').innerHTML = author ? 'Word by ' + av(author, 40) + ' <b>' + esc(author.name) + '</b>' : (game.word.bank ? 'From the word bank' : '');
    const gains = game.gains.slice().sort((a, b) => b.pts - a.pts);
    $('revealGains').innerHTML = gains.length
      ? gains.map((g, i) => {
        const p = byPid(g.pid);
        if (!p) return '';
        const lbl = g.kind === 'draw' ? '✏️' : g.kind === 'author' ? '📝' : '✅';
        return '<div class="gain" style="animation-delay:' + (0.5 + i * 0.15) + 's">' + av(p, 40) + '<span>' + esc(p.name) + ' ' + lbl + '</span><b>+' + g.pts + '</b></div>';
      }).join('')
      : '<div class="no-gains">Nobody got it this time!</div>';
    const el = $('reveal');
    showEl(el);
    const card = el.querySelector('.reveal-card');
    card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
    gains.forEach((g, i) => setTimeout(() => FX.play('tally'), (500 + i * 150) / SPEED));
  }

  function upcomingDrawer() {
    for (let i = game.turn + 1; i < game.order.length; i++) {
      const p = byPid(game.order[i]);
      if (p && p.connected) return p;
    }
    return null;
  }

  function finishGame() {
    hideOverlays();
    const standings = players.slice().sort((a, b) => b.score - a.score);
    const best = (key) => {
      const c = players.filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key])[0];
      return c ? c.pid : null;
    };
    const fastest = players.filter((p) => p.fastest != null).sort((a, b) => a.fastest - b.fastest)[0];
    const fakeAwards = settings.mode === 'fakeout' ? [
      { title: 'Best Liar', pid: best('fooled'), detail: 'fooled the most people' },
      { title: 'Sharpest Eye', pid: best('found'), detail: 'found the most real titles' },
      { title: 'Best Artist', pid: best('drawPts'), detail: 'drawings others recognised' },
      { title: 'Crowd Favourite', pid: best('loves'), detail: 'most hearts' }
    ].filter((a) => a.pid != null) : null;
    game.finalInfo = {
      standings: standings.map((p) => p.pid),
      awards: fakeAwards || [
        { title: 'Best Artist', pid: best('drawPts'), detail: 'most drawing points' },
        { title: 'Best Guesser', pid: best('guessPts'), detail: 'most guessing points' },
        { title: 'Crowd Favourite', pid: best('loves'), detail: 'most hearts' },
        { title: 'On Fire', pid: (players.filter((p) => p.bestStreak >= 2).sort((a, b) => b.bestStreak - a.bestStreak)[0] || {}).pid || null,
          detail: 'longest guess streak: ' + Math.max(0, ...players.map((p) => p.bestStreak || 0)) },
        { title: 'Quick Draw', pid: fastest ? fastest.pid : null, detail: fastest ? 'fastest guess: ' + (fastest.fastest / 1000).toFixed(1) + 's' : '' }
      ].filter((a) => a.pid != null)
    };
    game.drawerPid = null;
    game.word = null;
    pendingCurtainLabel = 'Final scores!';
    game.galleryOpen = false;
    setPhase('final');
    broadcastState();
    // Podium: third, then second, a drum roll, then the winner.
    const n = standings.length;
    if (n >= 3) setTimeout(() => FX.play('podium'), ms(PODIUM.p3 * 1000));
    if (n >= 2) setTimeout(() => FX.play('podium'), ms(PODIUM.p2 * 1000));
    setTimeout(() => { FX.play('drumroll', 1.6); FX.say('And the winner is…'); }, ms((PODIUM.p1 - 1.7) * 1000));
    setTimeout(() => {
      FX.play('cymbal'); FX.play('fanfare'); FX.confetti(260);
      const top = standings.filter((q) => standings[0] && q.score === standings[0].score);
      FX.say(top.length > 1 ? 'It\'s a tie! ' + top.map((q) => q.name).join(' and ') + '!' : (standings[0] ? standings[0].name + '!' : ''));
    }, ms(PODIUM.p1 * 1000));
    recordStats(standings);
    const topDrawing = game.gallery.slice().sort((a, b) => (b.loves - a.loves) || ((b.guessed || 0) - (a.guessed || 0)))[0];
    if (topDrawing) saveToHof(topDrawing);
  }

  /* ---------------- Player stats, remembered on the TV for each phone ---------------- */
  function loadJSON(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || '') || fallback; } catch (e) { return fallback; } }
  function saveJSON(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; } }
  let stats = loadJSON('dn_stats', {});
  function recordStats(standings) {
    if (!standings.length) return;
    const topScore = standings[0].score;
    standings.forEach((p) => {
      const st = stats[p.token] || { games: 0, wins: 0, best: 0, total: 0, guesses: 0, hearts: 0, drawings: 0 };
      st.name = p.name;
      st.games++;
      if (p.score === topScore && topScore > 0) st.wins++;
      p.newBest = p.score > st.best && st.games > 1;
      st.best = Math.max(st.best, p.score);
      st.total += p.score;
      st.guesses += p.correct || 0;
      st.hearts += p.loves || 0;
      st.drawings += game.gallery.filter((g) => g.artistPid === p.pid).length;
      st.last = Date.now();
      stats[p.token] = st;
    });
    saveJSON('dn_stats', stats);
  }
  const statsFor = (p) => stats[p.token] || null;

  /* ---------------- Hall of Fame: the best drawing from each game, kept on the TV ---------------- */
  let hof = loadJSON('dn_hof', []);
  function saveToHof(g) {
    hof.unshift({ word: g.word, artist: g.artist, colour: g.colour, face: g.face, hat: g.hat, extra: g.extra, photo: g.photo || '',
      ops: g.ops, loves: g.loves || 0, date: Date.now(), mode: settings.mode });
    hof = hof.slice(0, 30);
    while (hof.length && !saveJSON('dn_hof', hof)) hof.pop(); // drop the oldest if the TV's storage is full
  }
  let hofIndex = 0, hofReplay = null, hofOpen = false;
  const hofSurface = new DN.Surface($('hofCanvas'));
  function openHof(i) {
    if (!hof.length) { toast('The Hall of Fame is empty. Finish a game to add the best drawing!'); return; }
    hofIndex = ((i % hof.length) + hof.length) % hof.length;
    const first = !hofOpen;
    hofOpen = true;
    closeBoard();
    showEl($('hof'));
    FX.play(first ? 'whoosh' : 'page');
    const g = hof[hofIndex];
    const card = $('hofCard'); card.classList.remove('flip'); void card.offsetWidth; card.classList.add('flip');
    $('hofCount').textContent = (hofIndex + 1) + ' / ' + hof.length;
    $('hofWord').textContent = g.word;
    $('hofArtist').innerHTML = av(g, 64) + '<span>Drawn by <b>' + esc(g.artist) + '</b></span>';
    $('hofMeta').textContent = new Date(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + (g.loves ? ' · ❤️ ' + g.loves : '') + ' · ' + (MODES[g.mode] || 'Classic');
    const s = $('stage').getBoundingClientRect().height / 1080 || 1, dpr = window.devicePixelRatio || 1;
    const pw = Math.min(1600, 600 * s * dpr);
    hofSurface.setPixelSize(pw, pw * DN.CANVAS_H / DN.CANVAS_W);
    if (hofReplay) hofReplay.stop();
    hofReplay = DN.Replay(hofSurface, g.ops, 4500);
    broadcastState();
  }
  function closeHof() { if (!hofOpen) return; hofOpen = false; if (hofReplay) hofReplay.stop(); fadeOut($('hof')); broadcastState(); }

  /* ---------------- Leaderboard of everyone the TV remembers ---------------- */
  let boardOpen = false;
  function openBoard() {
    const rows = Object.values(stats).sort((a, b) => (b.wins - a.wins) || (b.best - a.best)).slice(0, 10);
    if (!rows.length) { toast('No stats yet. Finish a game first!'); return; }
    closeHof();
    boardOpen = true;
    $('boardRows').innerHTML = rows.map((r, i) => '<div class="br"><span class="pos">' + (i + 1) + '</span><span class="nm">' + esc(r.name) + '</span>' +
      '<span>🏆 ' + r.wins + '</span><span>🎮 ' + r.games + '</span><span>⭐ ' + r.best + '</span><span>✅ ' + r.guesses + '</span><span>❤️ ' + r.hearts + '</span></div>').join('');
    showEl($('board'));
    FX.play('whoosh');
    broadcastState();
  }
  function closeBoard() { if (!boardOpen) return; boardOpen = false; fadeOut($('board')); broadcastState(); }

  /* ---------------- Gallery: every drawing replayed stroke by stroke ---------------- */
  const PODIUM = { p3: 2.2, p2: 3.4, p1: 6.0, awards: 7.4 };
  let galleryReplay = null, galleryTimer = null;
  const galSurface = new DN.Surface($('galCanvas'));
  function openGallery(i) {
    if (game.phase !== 'final' || !game.gallery.length) return;
    const n = game.gallery.length;
    game.galleryIndex = ((i % n) + n) % n;
    const first = !game.galleryOpen;
    game.galleryOpen = true;
    $('gallery').classList.remove('hidden');
    if (first) FX.play('whoosh'); else FX.play('page');
    const g = game.gallery[game.galleryIndex];
    const card = $('galCard');
    card.classList.remove('flip'); void card.offsetWidth; card.classList.add('flip');
    $('galCount').textContent = (game.galleryIndex + 1) + ' / ' + n;
    $('galWord').textContent = g.word;
    const ap = { colour: g.colour, face: g.face, hat: g.hat, extra: g.extra, photo: g.photo };
    $('galArtist').innerHTML = av(ap, 64) + '<span>Drawn by <b>' + esc(g.artist) + '</b></span>';
    $('galMeta').innerHTML = 'Round ' + g.round + (g.author ? ' · word by ' + esc(g.author) : '') +
      '<br>' + (g.guessed ? g.guessed + ' guessed it' : 'nobody guessed it') + (g.loves ? ' · ❤️ ' + g.loves : '');
    sizeGallery();
    if (galleryReplay) galleryReplay.stop();
    clearTimeout(galleryTimer);
    galleryReplay = DN.Replay(galSurface, g.ops, ms(5500), () => {
      galleryTimer = setTimeout(() => { if (game.galleryOpen) openGallery(game.galleryIndex + 1); }, ms(3500));
    });
    broadcastState();
  }
  function closeGallery(quiet) {
    if (galleryReplay) galleryReplay.stop();
    clearTimeout(galleryTimer);
    const was = game.galleryOpen;
    game.galleryOpen = false;
    $('gallery').classList.add('hidden');
    if (was && !quiet) broadcastState();
  }
  function sizeGallery() {
    const s = $('stage').getBoundingClientRect().height / 1080 || 1;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.min(1600, 640 * s * dpr);
    galSurface.setPixelSize(pw, pw * DN.CANVAS_H / DN.CANVAS_W);
  }

  function backToLobby(msg) {
    clearTimeout(tel.timer); clearTimeout(fk.timer);
    subs.clear(); drafts.clear(); tasks.clear();
    if (showReplay) showReplay.stop();
    FX.hush();
    closeGallery(true);
    hideOverlays();
    game.paused = false;
    game.drawerPid = null;
    game.word = null;
    game.guessed = new Map();
    setPhase('lobby');
    if (msg) toast(msg, 5000);
    broadcastState();
  }

  function setPaused(on) {
    if (game.phase === 'lobby' || game.phase === 'writing' || game.phase === 'final' || game.paused === on) return;
    if (on) game.pausedRemaining = Math.max(0, game.phaseEndsAt - Date.now());
    else game.phaseEndsAt = Date.now() + game.pausedRemaining;
    game.paused = on;
    FX.play('pause');
    broadcastState();
  }

  function remainingMs() {
    if (game.paused) return game.pausedRemaining;
    return Math.max(0, game.phaseEndsAt - Date.now());
  }

  /* ---------------- Clock ---------------- */
  let lastClockSec = null, roundBannerShown = false, roundBannerDelay = 0, countShown = null;
  function tick() {
    const now = Date.now();
    if (game.phaseEndsAt && !game.paused && now >= game.phaseEndsAt) {
      switch (game.phase) {
        case 'roundIntro': nextTurn(); break;
        case 'intro': startPick(); break;
        case 'pick': autoChoose(); break;
        case 'countdown': beginDrawing(); break;
        case 'drawing': endTurn('time'); break;
        case 'reveal': nextTurn(); break;
        case 'tWrite': case 'tDraw': case 'tGuess': case 'fDraw': case 'fLie': case 'fVote': onModeTimeout(); break;
        case 'fResult': afterFakeResult(); break;
      }
    }
    if (game.phase === 'roundIntro' && !roundBannerShown && !game.paused && game.phaseTotal - remainingMs() >= ms(roundBannerDelay)) {
      roundBannerShown = true;
      showRoundBanner();
    }
    if (game.phase === 'intro') runIntro();
    if (isModeStep()) {
      const secs = Math.ceil(remainingMs() * SPEED / 1000);
      const wt = $('writeTimer');
      wt.textContent = secs; wt.classList.toggle('low', secs <= 10);
      if (secs !== lastClockSec && secs <= 5 && secs > 0 && !game.paused) FX.play('clockLow');
      lastClockSec = secs;
    }
    if (game.phase === 'countdown') {
      const elapsed = game.phaseTotal - remainingMs();
      const n = 3 - Math.floor(elapsed / (game.phaseTotal / 4));
      const label = n >= 1 ? String(n) : 'GO!';
      if (label !== countShown) { countShown = label; FX.play(n >= 1 ? 'count' : 'go'); showCountdown(label); }
    }
    if (game.phase === 'drawing' && !game.paused) {
      const rem = remainingMs();
      const secs = Math.ceil(rem * SPEED / 1000);
      if (secs !== lastClockSec && secs <= 10 && secs > 0) FX.play(secs <= 5 ? 'clockLow' : 'clock');
      lastClockSec = secs;
      $('stage').classList.toggle('urgent', secs <= 5);
      const frac = 1 - rem / game.phaseTotal;
      while (game.hintAt.length && frac >= game.hintAt[0]) { game.hintAt.shift(); revealHint(); }
    } else {
      $('stage').classList.remove('urgent');
      lastClockSec = null;
    }
    const d = drawer();
    if (d && !d.connected && TURN_ACTIVE.indexOf(game.phase) >= 0 && !game.paused && now - d.offSince > DRAWER_GRACE) endTurn('drawerLeft');
    const h = host();
    if (h && !h.connected && now - h.offSince > HOST_GRACE) { const next = connectedPlayers()[0]; if (next) setHost(next); }
    if (game.phase === 'lobby') players.filter((p) => !p.connected && now - p.offSince > LOBBY_DROP).forEach((p) => removePlayer(p, 'left'));
    renderTimer();
  }
  setInterval(tick, 100);

  /* ---------------- Intro: roulette and reveal ---------------- */
  let introShown = { turnId: -1, stage: null };
  function runIntro() {
    const i = game.intro, d = drawer();
    if (!i || !d) return;
    const elapsed = i.total - remainingMs();
    const stage = elapsed < i.lead ? 'lead' : elapsed < i.lead + i.roulette ? 'roulette' : 'reveal';
    if (stage === introShown.stage) return;
    introShown.stage = stage;
    if (stage === 'roulette') startRoulette(d, i.roulette);
    if (stage === 'reveal') {
      hideRoulette();
      renderGame();
      FX.play('reveal');
      announce(d, '<b>' + esc(d.name) + '</b>\'s turn to draw!', (isSpeed() ? '⚡ Speed round · ×3 points' : 'Round ' + (game.round + 1) + ' of ' + totalRounds() + (multiplier() > 1 ? ' · ×' + multiplier() + ' points' : '')));
      FX.say(d.name + '\'s turn to draw!');
    }
  }

  let rouletteRaf = 0;
  function startRoulette(d, dur) {
    const ring = connectedPlayers();
    if (ring.length < 2 || ring.indexOf(d) < 0) return;
    const box = $('roulette'), strip = $('rouletteStrip');
    const ITEM = 240, reps = 7;
    let html = '';
    for (let r = 0; r < reps; r++) ring.forEach((p) => { html += '<div class="r-item">' + av(p, 170) + '<span>' + esc(p.name) + '</span></div>'; });
    strip.innerHTML = html;
    const targetIndex = (reps - 2) * ring.length + ring.indexOf(d);
    const centre = 960 - ITEM / 2;
    strip.style.transition = 'none';
    strip.style.transform = 'translateX(' + (centre - ITEM) + 'px)';
    showEl(box);
    box.classList.remove('landed');
    void strip.offsetWidth;
    strip.style.transition = 'transform ' + Math.max(100, dur - ms(500)) + 'ms cubic-bezier(.1,.75,.15,1)';
    strip.style.transform = 'translateX(' + (centre - ITEM * targetIndex) + 'px)';
    let lastIdx = -1;
    cancelAnimationFrame(rouletteRaf);
    const t0 = performance.now();
    (function watch() {
      const m = new DOMMatrixReadOnly(getComputedStyle(strip).transform);
      const idx = Math.round((centre - m.m41) / ITEM);
      if (idx !== lastIdx) { lastIdx = idx; FX.play('tick'); }
      if (performance.now() - t0 < dur - ms(450)) rouletteRaf = requestAnimationFrame(watch);
      else box.classList.add('landed');
    })();
  }
  function hideRoulette() { cancelAnimationFrame(rouletteRaf); fadeOut($('roulette')); }

  function showCountdown(text) {
    const el = $('countdown');
    el.textContent = text;
    el.classList.remove('hidden', 'pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }
  function hideCountdown() { $('countdown').classList.add('hidden'); }

  function showRoundBanner() {
    const r = game.round + 1, mult = multiplier();
    const last = r === totalRounds() && totalRounds() > 1;
    $('rbRound').textContent = isSpeed() ? '⚡ Speed round!' : last ? 'Final round!' : 'Round ' + r;
    $('rbMult').textContent = mult === 1 ? 'Normal points' : mult === 2 ? 'Double points!' : 'Triple points!';
    $('rbMult').className = 'rb-mult m' + mult;
    $('rbSub').textContent = drawSecs() + ' seconds to draw' + (isSpeed() ? ' · no hints' : '');
    const nums = ['one', 'two', 'three', 'four', 'five', 'six'];
    FX.say(isSpeed() ? 'Speed round! Twenty five seconds, triple points!' : (last ? 'Final round!' : 'Round ' + (nums[r - 1] || r) + '.') + (mult === 2 ? ' Double points!' : mult === 3 ? ' Triple points!' : ''), 400);
    const el = $('roundBanner');
    showEl(el);
    const card = el.querySelector('.rb-card');
    card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
    FX.play('roundStart');
  }

  // Show/hide an overlay with a short fade rather than snapping.
  function showEl(el) { clearTimeout(el._fade); el.classList.remove('hidden', 'leaving'); }
  function fadeOut(el) {
    if (el.classList.contains('hidden') || el.classList.contains('leaving')) return;
    el.classList.add('leaving');
    el._fade = setTimeout(() => { el.classList.add('hidden'); el.classList.remove('leaving'); }, 280);
  }

  function hideOverlays() {
    hideAnnounce(); hideRoulette(); hideCountdown();
    fadeOut($('roundBanner'));
    fadeOut($('choosing'));
    fadeOut($('reveal'));
  }

  /* ---------------- State to phones ---------------- */
  function publicPlayer(p) {
    return {
      pid: p.pid, name: p.name, colour: p.colour, face: p.face, hat: p.hat, extra: p.extra, photoV: p.photo ? p.photoV : 0, connected: p.connected, host: p.pid === hostPid,
      score: p.score, guessed: game.guessed.has(p.pid), wordsDone: !!p.wordsDone
    };
  }

  function stateFor(p) {
    const d = drawer();
    const next = game.phase === 'reveal' ? upcomingDrawer() : null;
    const w = game.word;
    const isDrawer = !!d && d.pid === p.pid;
    const isAuthor = !!w && w.author === p.pid;
    const showWord = w && (game.phase === 'reveal' || ((isDrawer || isAuthor) && (game.phase === 'countdown' || game.phase === 'drawing')));
    const s = {
      t: 'state',
      phase: game.phase,
      paused: game.paused,
      you: publicPlayer(p),
      isHost: p.pid === hostPid,
      players: players.map(publicPlayer),
      drawer: d ? publicPlayer(d) : null,
      isDrawer, isAuthor,
      nextDrawer: next ? publicPlayer(next) : null,
      remaining: remainingMs() * SPEED,
      phaseTotal: game.phaseTotal * SPEED,
      round: game.round + 1, rounds: totalRounds(), mult: multiplier(), drawSecs: drawSecs(), speed: SPEED, isSpeed: isSpeed(),
      intro: game.phase === 'intro' && game.intro ? { lead: game.intro.lead * SPEED, roulette: game.intro.roulette * SPEED, total: game.intro.total * SPEED } : null,
      endReason: game.endReason,
      turnId: game.turnId,
      loved: game.loves.has(p.pid),
      music: settings.music, sfx: settings.sfx, musicStyle: settings.musicStyle,
      myStats: statsFor(p), newBest: !!p.newBest, hofCount: hof.length, hofOpen, boardOpen,
      modeName: MODES[settings.mode], mode: settings.mode,
      submitted: subs.has(p.pid), hasTask: tasks.has(p.pid),
      telDone: game.phase === 'tReveal' && tel.rv.done,
      fake: ['fLie', 'fVote', 'fResult'].indexOf(game.phase) >= 0 && fk.items[fk.idx] ? (() => {
        const item = fk.items[fk.idx];
        const mine = item.options.findIndex((o) => o.pid === p.pid);
        const r = game.phase === 'fResult' ? fk.reveal[fk.rStep] : null;
        return { isArtist: item.pid === p.pid, artist: (byPid(item.pid) || {}).name, n: fk.idx + 1, of: fk.items.length,
          options: game.phase === 'fVote' ? item.options.map((o) => o.text) : null, mine, myVote: item.votes.has(p.pid) ? item.votes.get(p.pid) : null,
          result: r ? { text: r.o.text, real: r.o.pid == null, by: r.o.pid != null ? (byPid(r.o.pid) || {}).name : null, fooledMe: r.voters.indexOf(p.pid) >= 0 } : null };
      })() : null,
      update: p.pid === hostPid && upd ? { state: upd.state, current: upd.current, available: upd.available, ready: updateReady() } : null,
      settings: settings,
      labels: { timing: TIMINGS[settings.timing].label, wordMode: WORD_MODES[settings.wordMode] },
      usingOwnWords: game.usingOwnWords,
      guessedCount: game.guessed.size,
      guessersCount: game.phase === 'drawing' ? eligibleGuessers().length : 0,
      streak: p.streak || 0,
      drawOwn: game.drawOwn
    };
    if (game.phase === 'writing') { s.myWords = p.words || []; s.myWordsDone = !!p.wordsDone; s.wordsEach = settings.wordsEach; }
    if (game.phase === 'pick' && isDrawer) s.choices = (game.choices || []).map((c) => ({ id: c.id, text: c.text, diff: c.diff, pts: BASE[c.diff] * multiplier() }));
    if (showWord) s.word = w.text;
    if (w && (game.phase === 'drawing' || game.phase === 'countdown')) { s.blanks = blanks(false); s.diff = w.diff; }
    if (game.guessed.has(p.pid)) s.myPts = game.guessed.get(p.pid);
    if (game.phase === 'reveal') {
      const author = w && w.author ? byPid(w.author) : null;
      s.reveal = { word: w ? w.text : null, author: author ? author.name : null, gains: game.gains.map((g) => ({ pid: g.pid, pts: g.pts, kind: g.kind })) };
    }
    if (game.phase === 'final' && game.finalInfo) {
      s.final = game.finalInfo;
      s.galleryCount = game.gallery.length;
      s.galleryOpen = game.galleryOpen;
      s.galleryIndex = game.galleryIndex;
      s.myDrawings = game.gallery.filter((g) => g.artistPid === p.pid).length;
    }
    return s;
  }

  function sendJoinInfo(id) { sendTo(id, { t: 'joinInfo', taken: takenColours(), full: players.length >= MAX_PLAYERS }); }

  function broadcastState() {
    conns.forEach((pid, id) => {
      const p = pid != null ? byPid(pid) : null;
      if (p && p.conn === id) sendTo(id, stateFor(p));
      else sendJoinInfo(id);
    });
    render();
  }

  /* ---------------- Rendering ---------------- */
  const CROWN = '<svg class="crown" viewBox="0 0 64 48"><path d="M6 40 L2 10 L20 24 L32 4 L44 24 L62 10 L58 40 Z" fill="#ffd23f" stroke="#b8860b" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="30" r="5" fill="#ff5d8f"/></svg>';
  let shownScreen = null, pendingCurtainLabel = null, crownArrived = null;
  const SCREENS = ['lobby', 'writing', 'game', 'final', 'show'];
  const screenFor = (phase) => {
    if (phase === 'lobby' || phase === 'writing' || phase === 'final') return phase;
    if (['tWrite', 'tDraw', 'tGuess', 'fDraw'].indexOf(phase) >= 0) return 'writing';
    if (['tReveal', 'fLie', 'fVote', 'fResult'].indexOf(phase) >= 0) return 'show';
    return 'game';
  };

  function render() {
    const want = screenFor(game.phase);
    if (shownScreen === null) applyScreen(want);
    else if (want !== shownScreen) {
      const label = pendingCurtainLabel || { writing: 'Get writing!', game: 'Let\'s draw!', final: 'Final scores!', lobby: '', show: '' }[want];
      pendingCurtainLabel = null;
      shownScreen = want;
      FX.curtain(() => { applyScreen(want); showKey = ''; renderBody(); }, label);
    }
    $('pausedOverlay').classList.toggle('hidden', !game.paused);
    FX.setMusic(want === 'final' ? 'final' : want === 'game' ? (isSpeed() ? 'speed' : 'game') : want === 'show' || want === 'tele' ? 'game' : 'lobby');
    if (typeof renderUpdate === 'function' && upd) renderUpdate(upd);
    FX.setDuck(game.paused || game.phase === 'drawing' || game.galleryOpen);
    renderBody();
    renderTvMenu();
  }
  function applyScreen(name) {
    shownScreen = name;
    SCREENS.forEach((s) => $(s).classList.toggle('hidden', s !== name));
    $('stage').classList.toggle('in-lobby', name === 'lobby');
    $('stage').classList.toggle('in-writing', name === 'writing');
  }
  function renderBody() {
    if (!$('lobby').classList.contains('hidden')) renderLobby();
    if (!$('writing').classList.contains('hidden')) renderWriting();
    if (!$('game').classList.contains('hidden')) renderGame();
    if (!$('final').classList.contains('hidden')) renderFinal();
    if (!$('show').classList.contains('hidden')) renderShow();
  }

  function renderSlots(container, els, contentFor) {
    if (!els.length) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const el = document.createElement('div');
        el.className = 'slot';
        container.appendChild(el);
        els.push(el);
      }
    }
    let firstEmpty = true;
    els.forEach((el, i) => {
      const p = players[i];
      if (!p) {
        const k = 'empty' + firstEmpty;
        if (el.dataset.key !== k) {
          el.className = 'slot';
          el.style.animation = '';
          el.innerHTML = firstEmpty ? '<span class="join-now">Join now!</span>' : '';
          el.dataset.key = k;
        }
        firstEmpty = false;
        return;
      }
      const c = contentFor(p);
      if (el.dataset.key === c.key) return;
      const isNew = !el.dataset.key || el.dataset.key.split(':')[0] !== String(p.pid);
      el.dataset.key = c.key;
      el.className = 'slot filled' + (p.connected ? '' : ' offline') + (c.cls ? ' ' + c.cls : '');
      el.style.animation = isNew ? '' : 'none';
      el.innerHTML = c.html;
      if (p.pid === hostPid && crownArrived === p.pid) {
        const cr = el.querySelector('.crown');
        if (cr) cr.classList.add('arrive');
        crownArrived = null;
      }
    });
  }

  const slotEls = [];
  function renderLobby() {
    renderSlots($('slots'), slotEls, (p) => {
      const isHostP = p.pid === hostPid;
      return {
        key: [p.pid, p.name, p.colour, p.face, p.hat, p.extra, p.photoV, p.connected, isHostP, statsFor(p) ? statsFor(p).wins : 0].join(':'),
        html: av(p, 170) + '<div class="name">' + esc(p.name) + '</div>' +
          (p.connected ? (statsFor(p) && statsFor(p).wins ? '<div class="status wins">🏆 ' + statsFor(p).wins + ' win' + (statsFor(p).wins > 1 ? 's' : '') + '</div>' : '') : '<div class="status">Reconnecting…</div>') + (isHostP ? CROWN : '')
      };
    });
    $('playerCount').textContent = players.length + '/' + MAX_PLAYERS;
    const h = host();
    let status;
    if (!players.length) status = 'Scan the code with your phone camera to join';
    else if (players.length === 1) status = 'Waiting for more players… <b>' + esc(h ? h.name : '') + '</b> can start a practice game';
    else status = '<b>' + esc(h ? h.name : '') + '</b> can start the game from their phone';
    $('lobbyStatus').innerHTML = status;
    const words = settings.wordMode === 'bank' ? 'Built-in words' : WORD_MODES[settings.wordMode] + ' · ' + settings.wordsEach + ' each';
    $('settingsSummary').innerHTML =
      '<span>🎮 ' + MODES[settings.mode] + '</span>' +
      (settings.mode === 'classic' ? '<span>🔁 ' + settings.rounds + ' round' + (settings.rounds > 1 ? 's' : '') + (settings.speedRound ? ' + ⚡ speed round' : '') + '</span>' : '') +
      (settings.categories.length && !settings.adult ? '<span>🗂️ ' + settings.categories.map((c) => WORDBANK.CATEGORIES[c].name).join(', ') + '</span>' : '') +
      (settings.mode === 'classic' ? '<span>⏱️ ' + TIMINGS[settings.timing].label + '</span><span>📝 ' + esc(words) + '</span>' + (settings.hints ? '<span>💡 Letter hints</span>' : '') : '') +
      (settings.announcer ? '<span>🗣️ Announcer</span>' : '') +
      (settings.adult ? '<span class="adult-chip">🔞 Adult mode</span>' : '');
  }

  const writeEls = [];
  function renderWriting() {
    $('writeTimer').classList.toggle('hidden', !isModeStep());
    if (game.phase !== 'writing') {
      const mp = modeProgress();
      $('writeTitle').textContent = mp.title;
      $('writeSub').textContent = mp.sub;
      renderSlots($('writeSlots'), writeEls, (p) => {
        const act = mp.active(p), done = mp.done(p);
        return {
          key: [p.pid, game.phase, tel.step, act, done, p.connected, p.photoV].join(':'),
          cls: !act ? '' : done ? 'done' : 'busy',
          html: av(p, 150) + '<div class="name">' + esc(p.name) + '</div>' +
            (!act ? '<div class="status">Watching</div>' : done ? '<div class="tick">✓ Done</div>' : '<div class="status writing-dots">' + (game.phase === 'tGuess' ? 'Thinking' : game.phase === 'tWrite' ? 'Writing' : 'Drawing') + '<i>.</i><i>.</i><i>.</i></div>')
        };
      });
      const act = players.filter(mp.active), ready = act.filter(mp.done).length;
      $('writeStatus').innerHTML = ready + ' of ' + act.length + ' done';
      return;
    }
    $('writeTitle').textContent = 'Write your secret words!';
    renderSlots($('writeSlots'), writeEls, (p) => ({
      key: [p.pid, p.wordsDone, p.connected].join(':'),
      cls: p.wordsDone ? 'done' : 'busy',
      html: av(p, 150) + '<div class="name">' + esc(p.name) + '</div>' +
        (p.wordsDone ? '<div class="tick">✓ Ready</div>' : '<div class="status writing-dots">Writing<i>.</i><i>.</i><i>.</i></div>')
    }));
    const cp = connectedPlayers();
    const ready = cp.filter((p) => p.wordsDone).length;
    const h = host();
    $('writeSub').textContent = game.drawOwn
      ? 'Write ' + settings.wordsEach + ' words on your phone that you\'ll draw for the others to guess. Keep them secret!'
      : 'Write ' + settings.wordsEach + ' words on your phone for the others to draw. Don\'t let anyone see!';
    $('writeStatus').innerHTML = ready + ' of ' + cp.length + ' ready' +
      (ready < cp.length && h ? ' · <b>' + esc(h.name) + '</b> can start without waiting' : '');
  }

  // Score list: one row per player, re-ordered with a slide when places change.
  const rowEls = new Map();
  let scoreOrder = [];
  function renderScoreList(d) {
    const box = $('scoreList');
    if (scoreOrder.length !== players.length || scoreOrder.some((pid) => !byPid(pid))) {
      scoreOrder = players.slice().sort((a, b) => b.score - a.score).map((p) => p.pid);
    }
    players.forEach((p) => {
      let el = rowEls.get(p.pid);
      if (!el) { el = document.createElement('div'); rowEls.set(p.pid, el); }
      const guessed = game.guessed.has(p.pid);
      const isD = d && p.pid === d.pid;
      const isAuthor = game.word && game.word.author === p.pid && game.phase === 'drawing';
      const html = av(p, 52) + '<span class="nm">' + esc(p.name) + (p.pid === hostPid ? ' <small>👑</small>' : '') + (p.streak >= 2 ? ' <small class="flame">🔥' + p.streak + '</small>' : '') + '</span>' +
        '<span class="pts">' + p.score + '</span>' +
        (isD ? '<span class="pencil">✏️</span>' : guessed ? '<span class="pencil">✅</span>' : isAuthor ? '<span class="pencil">📝</span>' : '');
      const bump = el.dataset.score != null && +el.dataset.score !== p.score;
      el.dataset.score = p.score;
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
      el.className = 'score-row' + (isD ? ' drawer' : '') + (guessed ? ' got' : '') + (p.connected ? '' : ' offline');
      if (bump) { void el.offsetWidth; el.classList.add('bump'); }
    });
    for (const [pid, el] of rowEls) if (!byPid(pid)) { el.remove(); rowEls.delete(pid); }
    scoreOrder.forEach((pid) => { const el = rowEls.get(pid); if (el && el.parentNode !== box) box.appendChild(el); });
  }
  function sortScores(animate) {
    const box = $('scoreList');
    const first = new Map();
    rowEls.forEach((el, pid) => first.set(pid, el.getBoundingClientRect().top));
    scoreOrder = players.slice().sort((a, b) => b.score - a.score).map((p) => p.pid);
    scoreOrder.forEach((pid) => { const el = rowEls.get(pid); if (el) box.appendChild(el); });
    if (!animate) return;
    const scale = $('stage').getBoundingClientRect().height / 1080 || 1;
    rowEls.forEach((el, pid) => {
      const dy = (first.get(pid) - el.getBoundingClientRect().top) / scale;
      if (!dy) return;
      el.style.transition = 'none';
      el.style.transform = 'translateY(' + dy + 'px)';
      void el.offsetWidth;
      el.style.transition = 'transform .7s cubic-bezier(.3,1.3,.5,1)';
      el.style.transform = '';
    });
  }

  function drawerRevealed() {
    return game.phase !== 'intro' || introShown.stage === 'reveal' || !game.intro || !game.intro.roulette;
  }
  function renderGame() {
    const d = drawerRevealed() ? drawer() : null;
    renderScoreList(d);
    const tag = $('drawerTag');
    const html = d ? av(d, 76) + '<span><b>' + esc(d.name) + '</b> is drawing</span>' :
      game.phase === 'roundIntro' ? '<span>' + (isSpeed() ? '⚡ Speed round' : 'Round ' + (game.round + 1) + ' of ' + totalRounds()) + '</span>' : '<span>Picking an artist…</span>';
    if (tag.dataset.html !== html) {
      tag.dataset.html = html;
      tag.innerHTML = html;
      tag.classList.remove('slide'); void tag.offsetWidth; tag.classList.add('slide');
    }
    const wb = $('wordBlanks');
    const wbKey = game.turnId + ':' + game.phase;
    if (wb.dataset.k !== wbKey) { wb.dataset.k = wbKey; wb.classList.remove('swap'); void wb.offsetWidth; wb.classList.add('swap'); }
    if (game.word && (game.phase === 'drawing' || game.phase === 'countdown' || game.phase === 'reveal')) {
      const all = game.phase === 'reveal';
      wb.classList.remove('free');
      wb.classList.toggle('long', game.word.text.length > 11 && game.word.text.length <= 18);
      wb.classList.toggle('xlong', game.word.text.length > 18);
      wb.innerHTML = blanks(all).map((c) => c === ' ' ? '<i class="gap"></i>' : '<i' + (c !== '_' ? ' class="shown"' : '') + '>' + esc(c === '_' ? '' : c) + '</i>').join('');
      $('wordMeta').innerHTML = all ? '' : '<span class="diff ' + game.word.diff + '">' + game.word.diff + '</span> ' + game.letterIdx.length + ' letters' +
        (multiplier() > 1 ? ' <span class="mult">×' + multiplier() + '</span>' : '');
    } else {
      wb.classList.add('free');
      wb.textContent = game.phase === 'pick' ? 'Choosing a word…' : isSpeed() ? '⚡ Speed round' : 'Round ' + (game.round + 1) + ' of ' + totalRounds();
      $('wordMeta').innerHTML = multiplier() > 1 ? '<span class="mult">×' + multiplier() + ' points</span>' : '';
    }
    renderFeed();
    renderLoves();
    renderTimer();
  }

  let feedKey = '';
  function renderFeed() {
    const f = game.feed;
    const key = game.turnId + ':' + game.phase + ':' + f.length;
    if (key === feedKey) return;
    feedKey = key;
    const box = $('feed');
    if (!f.length) {
      box.innerHTML = '<div class="feed-empty">' + (game.phase === 'drawing' ? 'Type your guesses on your phone!' : '') + '</div>';
      return;
    }
    box.innerHTML = f.slice(-11).map((e, i, arr) => {
      const p = byPid(e.pid);
      const avh = p ? av(p, 40) : '';
      const fresh = i === arr.length - 1 ? ' fresh' : '';
      if (e.kind === 'correct') return '<div class="fe correct' + fresh + '">' + avh + '<span>' + esc(e.text) + '</span><b>+' + e.pts + '</b></div>';
      if (e.kind === 'streak') return '<div class="fe streak' + fresh + '"><span>' + esc(e.text) + '</span></div>';
      return '<div class="fe' + fresh + '">' + avh + '<span><small>' + esc(p ? p.name : '') + '</small>' + esc(e.text) + '</span></div>';
    }).join('');
  }

  let shownLoves = -1;
  function renderLoves() {
    const n = game.loves.size;
    const el = $('loves');
    el.textContent = '❤️ ' + n;
    el.classList.toggle('hidden', n === 0 || !inGame());
    if (n !== shownLoves) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    shownLoves = n;
  }

  function renderTimer() {
    if (!inGame()) return;
    const total = drawSecs() * 1000;
    const rem = game.phase === 'drawing' ? remainingMs() * SPEED : (game.phase === 'reveal' ? 0 : total);
    const secs = Math.ceil(rem / 1000);
    $('timerText').textContent = secs;
    $('timerArc').style.strokeDashoffset = (276.46 * (1 - rem / total)).toFixed(1);
    $('timer').classList.toggle('low', game.phase === 'drawing' && secs <= 10);
  }

  let finalKey = '';
  function renderFinal() {
    const f = game.finalInfo;
    if (!f) return;
    const key = JSON.stringify(f) + players.map((p) => p.pid).join(',');
    if (key !== finalKey) {
      finalKey = key;
      const standings = f.standings.map(byPid).filter(Boolean);
      const place = (p) => 1 + standings.filter((q) => q.score > p.score).length;
      const top = standings.slice(0, 3);
      const order = [top[1], top[0], top[2]]; // second, first, third across the podium
      const delays = [PODIUM.p2, PODIUM.p1, PODIUM.p3];
      $('podium').innerHTML = order.map((p, i) => {
        if (!p) return '<div class="pod empty"></div>';
        const pl = place(p);
        return '<div class="pod pl' + Math.min(pl, 3) + (i === 1 ? ' first' : '') + '" style="--d:' + delays[i] + '">' +
          '<div class="pod-top">' + (pl === 1 ? CROWN : '') + av(p, i === 1 ? 190 : 150) +
          '<div class="pod-name">' + esc(p.name) + '</div><div class="pod-pts">' + p.score + ' pts</div></div>' +
          '<div class="pod-block"><span>' + pl + '</span></div></div>';
      }).join('');
      const rest = standings.slice(3);
      $('finalRest').innerHTML = rest.map((p, i) =>
        '<div class="fl-row" style="animation-delay:' + (1.9 + i * 0.12) + 's"><span class="pos">' + place(p) + '</span>' + av(p, 44) +
        '<span class="nm">' + esc(p.name) + '</span><b>' + p.score + '</b></div>').join('');
      $('finalRest').classList.toggle('hidden', !rest.length);
      const tiedTop = standings.filter((p) => place(p) === 1);
      $('finalTitle').textContent = tiedTop.length > 1 ? 'It\'s a tie!' : 'Final scores';
      $('finalAwards').innerHTML = f.awards.map((a, i) => {
        const p = byPid(a.pid);
        return p ? '<div class="award" style="animation-delay:' + (PODIUM.awards + i * 0.35) + 's"><div class="aw-title">' + esc(a.title) + '</div>' + av(p, 56) +
          '<div class="aw-name">' + esc(p.name) + '</div><div class="aw-detail">' + esc(a.detail) + '</div></div>' : '';
      }).join('');
    }
    const h = host();
    $('finalStatus').innerHTML = h ? '<b>' + esc(h.name) + '</b> can ' + (game.gallery.length ? 'open the gallery, ' : '') + 'play again or go back to the lobby' : '';
  }

  /* ---------------- Overlays ---------------- */
  function announce(p, html, sub, low) {
    $('announceAvatar').innerHTML = p ? av(p, 200) : '';
    $('announceText').innerHTML = html;
    $('announceSub').textContent = sub || '';
    const el = $('announce');
    showEl(el);
    el.classList.remove('stamped');
    const card = el.querySelector('.announce-card');
    card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
    el.classList.toggle('low', !!low);
  }
  function shakeCanvas() {
    const card = document.querySelector('.canvas-card');
    card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
  }
  function hideAnnounce() { fadeOut($('announce')); }

  function toast(msg, dur) {
    const box = $('toasts');
    while (box.children.length >= 3) box.removeChild(box.firstChild);
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, dur || 3200);
  }

  /* ---------------- Layout ---------------- */
  // Scale the 1920x1080 stage to whatever size the screen really is. The TV's built-in browser can
  // report its size late or change it after loading, so this keeps checking.
  let fitW = 0, fitH = 0;
  function viewSize() {
    const de = document.documentElement;
    const w = (window.visualViewport && visualViewport.width) || de.clientWidth || innerWidth;
    const h = (window.visualViewport && visualViewport.height) || de.clientHeight || innerHeight;
    return [w, h];
  }
  function fit() {
    const [W, H] = viewSize();
    fitW = W; fitH = H;
    const s = Math.min(W / 1920, H / 1080);
    $('stage').style.transform = 'translate(' + ((W - 1920 * s) / 2) + 'px,' + ((H - 1080 * s) / 2) + 'px) scale(' + s + ')';
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.min(1600, 704 * s * dpr);
    surface.setPixelSize(pw, pw * DN.CANVAS_H / DN.CANVAS_W);
  }
  addEventListener('resize', () => { fit(); if (game.galleryOpen) sizeGallery(); });
  setInterval(() => { const [w, h] = viewSize(); if (w !== fitW || h !== fitH) { fit(); if (game.galleryOpen) sizeGallery(); } }, 500);

  /* ---------------- Join address + QR ---------------- */
  let shownUrl = '';
  function loadInfo() {
    fetch('/info', { cache: 'no-store' }).then((r) => r.json()).then((info) => {
      const ip = info.ips && info.ips[0];
      const h = $('netHint');
      if (!ip) {
        $('url').textContent = 'no network';
        $('qr').innerHTML = '';
        shownUrl = '';
        h.textContent = 'The TV doesn\'t seem to be on a network. Connect it to your Wi-Fi or Ethernet, then come back.';
        h.classList.add('warn');
        return;
      }
      const url = 'http://' + ip + ':' + info.port + '/';
      if (url === shownUrl) return;
      shownUrl = url;
      $('url').textContent = ip + ':' + info.port;
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      $('qr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
      h.textContent = 'Phone won\'t connect? Make sure it\'s on the same Wi-Fi as the TV, not guest Wi-Fi or mobile data.';
      h.classList.remove('warn');
    }).catch(() => {});
  }
  setInterval(loadInfo, 15000);

  /* ---------------- App updates (handled by the Android side, like Skyfall) ---------------- */
  let upd = null, userAskedUpdate = false;
  try { if (window.AndroidTV && AndroidTV.updateState) upd = JSON.parse(AndroidTV.updateState()); } catch (e) { /* not on the TV */ }
  const updateReady = () => !!upd && upd.available > upd.current && ['available', 'permission', 'failed'].indexOf(upd.state) >= 0;
  const canUpdateNow = () => game.phase === 'lobby' || game.phase === 'final';
  window.onUpdate = function (j) {
    const prev = upd;
    upd = j;
    renderUpdate(prev);
    renderTvMenu();
    broadcastState();
  };
  function checkForUpdate() { if (window.AndroidTV) { userAskedUpdate = true; AndroidTV.checkUpdate(); } }
  function installUpdate() { if (window.AndroidTV && canUpdateNow()) { userAskedUpdate = true; AndroidTV.installUpdate(); } }
  function renderUpdate(prev) {
    const st = upd && upd.state;
    $('buildTag').textContent = upd ? 'Build ' + upd.current : 'Test build';
    const banner = $('updateBanner');
    const showBanner = (st === 'available' || st === 'permission') && game.phase === 'lobby';
    banner.classList.toggle('hidden', !showBanner);
    if (st === 'available') banner.innerHTML = '⬆️ <b>Update available</b> (build ' + upd.available + '). Press OK on the remote, or the host can update from their phone.';
    if (st === 'permission') banner.innerHTML = '⚠️ ' + esc(upd.message);
    const busy = st === 'downloading' || st === 'installing';
    $('updateOverlay').classList.toggle('hidden', !busy);
    if (busy) {
      $('uoFill').style.width = (st === 'installing' ? 100 : upd.progress) + '%';
      $('uoText').textContent = st === 'installing' ? 'Installing… press Install if Android asks. The app restarts when it\'s done.' : 'Downloading build ' + upd.available + '… ' + upd.progress + '%';
    }
    if (userAskedUpdate && prev && prev.state !== st) {
      if (st === 'failed') { toast(upd.message, 8000); userAskedUpdate = false; }
      if (st === 'uptodate') { toast('You\'re on the latest build (' + upd.current + ')', 4000); userAskedUpdate = false; }
    }
  }
  renderUpdate(null);

  /* ---------------- Remote control: D-pad menu on the TV ---------------- */
  let menuFocus = 0, menuItems = [];
  const menuOpen = () => !$('tvMenu').classList.contains('hidden');
  function buildMenuItems() {
    const items = [];
    const ph = game.phase;
    if (ph === 'lobby' && connectedPlayers().length) items.push({ label: '▶ Start game', act: () => { closeMenu(); startGame(); } });
    if (ph === 'writing') items.push({ label: '▶ Start without waiting', act: () => { closeMenu(); beginRounds(); } });
    if (inGame()) {
      items.push({ label: game.paused ? '▶ Resume' : '⏸ Pause', act: () => { setPaused(!game.paused); closeMenu(); } });
      if (TURN_ACTIVE.indexOf(ph) >= 0) items.push({ label: '⏭ Skip this turn', act: () => { closeMenu(); endTurn('hostSkipped'); } });
    }
    if (ph === 'tReveal' && !tel.rv.done) items.push({ label: '⏭ Next', act: () => { closeMenu(); telAdvance(true); } });
    if (ph === 'tReveal' && tel.rv.done) items.push({ label: '🔁 Play again', act: () => { closeMenu(); backToLobby(); setTimeout(() => { if (game.phase === 'lobby') startGame(); }, ms(1400)); } });
    if (ph === 'lobby' || ph === 'final') {
      if (hofOpen) items.push({ label: '✕ Close the Hall of Fame', act: () => { closeMenu(); closeHof(); } });
      else items.push({ label: '🏆 Hall of Fame (' + hof.length + ')', act: () => { closeMenu(); openHof(0); } });
      if (boardOpen) items.push({ label: '✕ Close the leaderboard', act: () => { closeMenu(); closeBoard(); } });
      else items.push({ label: '📊 Leaderboard', act: () => { closeMenu(); openBoard(); } });
      items.push({ label: '🗣️ Announcer: ' + (settings.announcer ? 'On' : 'Off'), act: () => { applySettings({ announcer: !settings.announcer }); renderTvMenu(); } });
      if (settings.announcer) items.push({ label: '🎙️ Voice: ' + FX.VOICES[settings.voice].e + ' ' + FX.VOICES[settings.voice].name, act: () => { const ids = Object.keys(FX.VOICES); applySettings({ voice: ids[(ids.indexOf(settings.voice) + 1) % ids.length] }); renderTvMenu(); } });
    }
    if (ph === 'final') {
      if (game.gallery.length) items.push({ label: game.galleryOpen ? '🏆 Back to the scores' : '🖼 Show the gallery', act: () => { closeMenu(); if (game.galleryOpen) closeGallery(); else openGallery(0); } });
      items.push({ label: '🔁 Play again', act: () => { closeMenu(); backToLobby(); setTimeout(() => { if (game.phase === 'lobby') startGame(); }, ms(1400)); } });
    }
    items.push({ label: '🎵 Music: ' + LEVELS[settings.music], adjust: (d) => setVolume(settings.music + d, null), act: () => setVolume((settings.music + 1) % 4, null) });
    items.push({ label: '🎶 Music style: ' + STYLE_NAMES[settings.musicStyle],
      adjust: (d) => setMusicStyle(STYLE_ORDER[(STYLE_ORDER.indexOf(settings.musicStyle) + d + STYLE_ORDER.length) % STYLE_ORDER.length]),
      act: () => setMusicStyle(STYLE_ORDER[(STYLE_ORDER.indexOf(settings.musicStyle) + 1) % STYLE_ORDER.length]) });
    items.push({ label: '🔊 Sound effects: ' + LEVELS[settings.sfx], adjust: (d) => setVolume(null, settings.sfx + d), act: () => setVolume(null, (settings.sfx + 1) % 4) });
    if (window.AndroidTV && canUpdateNow() && upd) {
      if (updateReady()) items.push({ label: '⬆️ Update to build ' + upd.available, act: () => { closeMenu(); installUpdate(); } });
      else items.push({ label: upd.state === 'checking' ? '🔄 Checking for updates…' : '🔄 Check for updates (build ' + upd.current + ')', act: () => checkForUpdate() });
    }
    if (ph !== 'lobby') items.push({ label: '🏠 End game, back to lobby', act: () => { closeMenu(); backToLobby(ph === 'final' ? null : 'The game was ended from the TV.'); } });
    items.push({ label: '🚪 Exit Doodle Night', act: () => { closeMenu(); openExit(); } });
    return items;
  }
  function renderTvMenu() {
    if (!menuOpen()) return;
    menuItems = buildMenuItems();
    menuFocus = Math.max(0, Math.min(menuFocus, menuItems.length - 1));
    $('tvMenuItems').innerHTML = menuItems.map((it, i) =>
      '<div class="tvm-item' + (i === menuFocus ? ' focus' : '') + (it.adjust ? ' adj' : '') + '">' +
      (it.adjust ? '<span class="arr">◀</span>' : '') + '<span class="lbl">' + esc(it.label) + '</span>' + (it.adjust ? '<span class="arr">▶</span>' : '') + '</div>').join('');
  }
  function openMenu() { $('tvMenu').classList.remove('hidden'); menuFocus = 0; renderTvMenu(); FX.play('nav'); }
  function closeMenu() { $('tvMenu').classList.add('hidden'); }

  let dialogFocus = 0;
  function dialogOpen() { return !$('exitDialog').classList.contains('hidden'); }
  function setDialogFocus(i) {
    dialogFocus = i;
    $('exitDialog').querySelectorAll('.tvbtn').forEach((b, j) => b.classList.toggle('focus', j === i));
  }
  function openExit() { $('exitDialog').classList.remove('hidden'); setDialogFocus(0); }
  function dialogActivate() {
    const act = $('exitDialog').querySelectorAll('.tvbtn')[dialogFocus].dataset.act;
    $('exitDialog').classList.add('hidden');
    if (act === 'exit' && window.AndroidTV) window.AndroidTV.exit();
  }
  // Called by the app when the remote's Back button is pressed.
  window.tvBack = function () {
    if (dialogOpen()) $('exitDialog').classList.add('hidden');
    else if (!menuOpen() && hofOpen) closeHof();
    else if (!menuOpen() && boardOpen) closeBoard();
    else if (menuOpen()) closeMenu();
    else openMenu();
    FX.play('nav');
    return true;
  };
  const isOk = (e) => e.key === 'Enter' || e.key === ' ' || e.keyCode === 23 || e.keyCode === 66;
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack' || e.key === 'BrowserBack') { e.preventDefault(); window.tvBack(); return; }
    if (dialogOpen()) {
      if (e.key === 'ArrowLeft') { setDialogFocus(0); FX.play('nav'); }
      else if (e.key === 'ArrowRight') { setDialogFocus(1); FX.play('nav'); }
      else if (isOk(e)) { e.preventDefault(); dialogActivate(); }
      return;
    }
    if (menuOpen()) {
      e.preventDefault();
      const it = menuItems[menuFocus];
      if (e.key === 'ArrowDown') { menuFocus = (menuFocus + 1) % menuItems.length; FX.play('nav'); renderTvMenu(); }
      else if (e.key === 'ArrowUp') { menuFocus = (menuFocus - 1 + menuItems.length) % menuItems.length; FX.play('nav'); renderTvMenu(); }
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && it && it.adjust) it.adjust(e.key === 'ArrowLeft' ? -1 : 1);
      else if (isOk(e) && it) it.act();
      return;
    }
    if (hofOpen && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { openHof(hofIndex + (e.key === 'ArrowLeft' ? -1 : 1)); return; }
    // In the gallery, left and right flick between drawings.
    if (game.phase === 'tReveal' && e.key === 'ArrowRight') { telAdvance(true); return; }
    if (game.galleryOpen && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { openGallery(game.galleryIndex + (e.key === 'ArrowLeft' ? -1 : 1)); return; }
    if (isOk(e) || e.key === 'ContextMenu' || e.key === 'm' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); openMenu(); }
  });

  /* ======================================================================
   * Game modes beyond Classic
   *   Telephone (Gartic Phone style): write → draw → guess → draw…, passed round everyone.
   *   Fake Out (Drawful style): draw a weird prompt, everyone else invents a fake title, vote for the real one.
   * Both use timed "everyone at once" steps: phones send drafts as they go, so a timeout keeps what's there.
   * ==================================================================== */
  const TEL_TIME = { write: 60000, draw: 75000, guess: 35000 };
  const FAKE_TIME = { draw: 80000, lie: 40000, vote: 25000, resultStep: 2800, resultEnd: 4500 };
  const MODE_STEPS = ['tWrite', 'tDraw', 'tGuess', 'fDraw', 'fLie', 'fVote'];
  const isModeStep = () => MODE_STEPS.indexOf(game.phase) >= 0;
  const tel = { order: [], chains: [], step: 0, steps: 0, rv: { chain: 0, entry: -1, done: false }, timer: null };
  const fk = { items: [], idx: 0, reveal: [], rStep: -1, timer: null };
  const subs = new Map(), drafts = new Map();   // this step's finished answers and work in progress
  const tasks = new Map();                      // pid -> what their phone should be doing this step

  function cleanOps(list) {
    const out = [];
    if (!Array.isArray(list)) return out;
    for (let i = 0; i < list.length && out.length < 3000; i++) {
      const o = list[i];
      if (!o || typeof o !== 'object') continue;
      if (o.k === 's' && okColour(o.c) && DN.BRUSH_SIZES.indexOf(o.w) >= 0) { const p = cleanPts(o.p); if (p.length) out.push({ k: 's', id: String(i), c: o.c, w: o.w, p }); }
      else if (o.k === 'f' && okColour(o.c) && isFinite(o.x) && isFinite(o.y)) out.push({ k: 'f', x: +o.x, y: +o.y, c: o.c });
      else if (o.k === 'c') out.push({ k: 'c' });
    }
    return out;
  }
  const cleanText = (t) => String(t || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);

  function sendTask(p) {
    const t = tasks.get(p.pid);
    if (p.conn != null) sendTo(p.conn, Object.assign({ t: 'task', phase: game.phase, key: game.phase + ':' + tel.step + ':' + fk.idx, done: subs.has(p.pid) }, t || { type: 'wait' }));
  }
  function sendAllTasks() { players.forEach(sendTask); }

  function resetForMode() {
    players.forEach((p) => { newPlayerStats(p); p.fooled = 0; p.found = 0; });
    game.paused = false; game.finalInfo = null; game.guessed = new Map(); game.drawerPid = null; game.word = null;
    game.gallery = []; closeGallery(true); scoreOrder = [];
    subs.clear(); drafts.clear(); tasks.clear();
  }

  // Phone messages for both modes.
  function onModeMessage(p, m) {
    if (m.t === 'mNext' && p.pid === hostPid) { if (game.phase === 'tReveal') telAdvance(true); return true; }
    if (m.t === 'mVote') { fakeVote(p, m.i | 0); return true; }
    if (m.t !== 'mText' && m.t !== 'mOps') return false;
    if (!isModeStep() || !tasks.has(p.pid) || subs.has(p.pid)) return true;
    const task = tasks.get(p.pid);
    let value;
    if (m.t === 'mOps' && task.type === 'draw') value = cleanOps(m.ops);
    else if (m.t === 'mText' && (task.type === 'write' || task.type === 'guess' || task.type === 'lie')) value = cleanText(m.text);
    else return true;
    if (!m.done) { drafts.set(p.pid, value); return true; }
    if (typeof value === 'string' && !value) { sendTo(p.conn, { t: 'mError', msg: 'Type something first!' }); return true; }
    if (task.type === 'lie') {
      const item = fk.items[fk.idx];
      if (WORDBANK.isMatch(value, item.prompt) || WORDBANK.isClose(value, item.prompt)) { sendTo(p.conn, { t: 'mError', msg: 'Ooh, that\'s too close to the real title! Write something else.' }); return true; }
      for (const [pid, lie] of item.lies) if (pid !== p.pid && WORDBANK.isMatch(value, lie)) { sendTo(p.conn, { t: 'mError', msg: 'Someone already wrote that! Try another.' }); return true; }
      if (settings.filter && WORDBANK.isRude(value)) { sendTo(p.conn, { t: 'mError', msg: 'Let\'s keep it family-friendly!' }); return true; }
    }
    subs.set(p.pid, value);
    FX.play('pick');
    sendTask(p);
    broadcastState();
    const waiting = Array.from(tasks.keys()).filter((pid) => { const q = byPid(pid); return q && q.connected && !subs.has(pid); });
    if (!waiting.length) setTimeout(() => { if (isModeStep()) onModeTimeout(); }, ms(800));
    return true;
  }

  function onModeTimeout() {
    if (game.phase.charAt(0) === 't') endTelStep();
    else if (game.phase === 'fDraw') endFakeDraw();
    else if (game.phase === 'fLie') endFakeLie();
    else if (game.phase === 'fVote') endFakeVote();
  }

  /* ---------------- Telephone ---------------- */
  function startTelephone() {
    resetForMode();
    tel.order = shuffle(connectedPlayers().map((p) => p.pid));
    tel.steps = Math.max(2, tel.order.length);
    tel.chains = tel.order.map((pid) => ({ owner: pid, entries: [] }));
    tel.step = 0;
    pendingCurtainLabel = 'Telephone!';
    startTelStep();
  }
  const telType = (step) => step === 0 ? 'write' : step % 2 === 1 ? 'draw' : 'guess';
  function startTelStep() {
    subs.clear(); drafts.clear(); tasks.clear();
    const type = telType(tel.step), N = tel.order.length;
    tel.order.forEach((pid, i) => {
      const chain = tel.chains[((i - tel.step) % N + N) % N];
      const prev = chain.entries[chain.entries.length - 1];
      if (type === 'write') tasks.set(pid, { type: 'write', title: 'Write something for someone to draw', hint: 'A thing, an animal, a silly situation… Tap 🎲 for an idea.' });
      else if (type === 'draw') tasks.set(pid, { type: 'draw', text: prev ? prev.text : '???', title: 'Draw this' });
      else tasks.set(pid, { type: 'guess', ops: prev ? prev.ops : [], title: 'What is this drawing?' });
    });
    setPhase(type === 'write' ? 'tWrite' : type === 'draw' ? 'tDraw' : 'tGuess', TEL_TIME[type]);
    FX.say(type === 'write' ? 'Write something for someone else to draw!' : type === 'draw' ? 'Time to draw!' : 'What on earth is that? Time to guess!', tel.step === 0 ? 1800 : 300);
    sendAllTasks();
    broadcastState();
  }
  function endTelStep() {
    if (['tWrite', 'tDraw', 'tGuess'].indexOf(game.phase) < 0) return;
    const type = telType(tel.step), N = tel.order.length;
    tel.order.forEach((pid, i) => {
      const chain = tel.chains[((i - tel.step) % N + N) % N];
      let v = subs.has(pid) ? subs.get(pid) : drafts.get(pid);
      if (type === 'draw') chain.entries.push({ type: 'draw', pid, ops: Array.isArray(v) ? v : [], loves: new Set() });
      else {
        if (!v) v = type === 'write' ? bankList('medium')[Math.floor(Math.random() * bankList('medium').length)] : '(no idea!)';
        chain.entries.push({ type: 'text', pid, text: v });
      }
    });
    tel.step++;
    if (tel.step >= tel.steps) startTelReveal(); else startTelStep();
  }
  function startTelReveal() {
    subs.clear(); drafts.clear(); tasks.clear();
    tel.chains.forEach((ch) => ch.entries.forEach((e, k) => {
      if (e.type !== 'draw' || !e.ops.length) return;
      const a = byPid(e.pid) || { name: '?', colour: 0, face: 0 };
      e.gallery = { word: (ch.entries[k - 1] || {}).text || '', artist: a.name, artistPid: e.pid, colour: a.colour, face: a.face, hat: a.hat, extra: a.extra, photo: a.photo, ops: e.ops, loves: 0, guessed: 0, round: 1 };
      game.gallery.push(e.gallery);
    }));
    tel.rv = { chain: 0, entry: -1, done: false };
    pendingCurtainLabel = 'The big reveal!';
    setPhase('tReveal');
    sendAllTasks();
    broadcastState();
    clearTimeout(tel.timer);
    tel.timer = setTimeout(() => telAdvance(false), ms(2200));
  }
  // Shows the next entry of the chain (or the next chain). The host can skip ahead.
  function telAdvance(manual) {
    if (game.phase !== 'tReveal' || tel.rv.done) return;
    clearTimeout(tel.timer);
    const ch = tel.chains[tel.rv.chain];
    if (tel.rv.entry < ch.entries.length - 1) {
      tel.rv.entry++;
      const e = ch.entries[tel.rv.entry];
      FX.play(e.type === 'draw' ? 'page' : 'pick');
      if (e.type === 'text') FX.say(e.text, 300);
      tel.timer = setTimeout(() => telAdvance(false), ms(e.type === 'draw' ? 6000 : 4000));
    } else if (tel.rv.chain < tel.chains.length - 1) {
      tel.rv.chain++; tel.rv.entry = -1;
      FX.play('whoosh');
      tel.timer = setTimeout(() => telAdvance(false), ms(2200));
    } else {
      tel.rv.done = true;
      FX.play('fanfare'); FX.confetti(160);
      FX.say('That\'s every chain! What a mess.', 500);
      const best = game.gallery.slice().sort((a, b) => b.loves - a.loves)[0];
      if (best && best.loves) saveToHof(best);
    }
    renderShow();
    broadcastState();
  }

  /* ---------------- Fake Out ---------------- */
  function startFakeout() {
    resetForMode();
    const cp = connectedPlayers();
    const list = shuffle((settings.adult ? WORDBANK.ADULT_PROMPTS : WORDBANK.PROMPTS).slice());
    fk.items = cp.map((p, i) => ({ pid: p.pid, prompt: list[i % list.length], ops: [], lies: new Map(), votes: new Map(), options: [] }));
    fk.idx = 0;
    cp.forEach((p, i) => tasks.set(p.pid, { type: 'draw', text: fk.items[i].prompt, title: 'Draw this (keep it secret!)' }));
    pendingCurtainLabel = 'Fake Out!';
    setPhase('fDraw', FAKE_TIME.draw);
    FX.say('Draw your secret prompt. Don\'t let anyone see!', 1800);
    sendAllTasks();
    broadcastState();
  }
  function endFakeDraw() {
    if (game.phase !== 'fDraw') return;
    fk.items.forEach((it) => {
      const v = subs.has(it.pid) ? subs.get(it.pid) : drafts.get(it.pid);
      it.ops = Array.isArray(v) ? v : [];
      const a = byPid(it.pid) || { name: '?', colour: 0, face: 0 };
      it.gallery = { word: it.prompt, artist: a.name, artistPid: it.pid, colour: a.colour, face: a.face, hat: a.hat, extra: a.extra, photo: a.photo, ops: it.ops, loves: 0, guessed: 0, round: 1 };
      if (it.ops.length) game.gallery.push(it.gallery);
    });
    fk.idx = 0;
    startFakeLie();
  }
  function startFakeLie() {
    subs.clear(); drafts.clear(); tasks.clear();
    const item = fk.items[fk.idx];
    game.loves = new Set();
    connectedPlayers().forEach((p) => {
      if (p.pid === item.pid) return;
      tasks.set(p.pid, { type: 'lie', ops: item.ops, title: 'Write a fake title for this drawing', hint: 'Fool the others into picking yours!' });
    });
    setPhase('fLie', FAKE_TIME.lie);
    FX.say('What is this? Write a fake title!', 400);
    sendAllTasks();
    broadcastState();
    showDrawing(item.ops, 3500);
  }
  function endFakeLie() {
    if (game.phase !== 'fLie') return;
    const item = fk.items[fk.idx];
    subs.forEach((text, pid) => item.lies.set(pid, text));
    item.options = shuffle([{ text: item.prompt, pid: null }].concat(Array.from(item.lies, ([pid, text]) => ({ text, pid }))));
    subs.clear(); drafts.clear(); tasks.clear();
    setPhase('fVote', FAKE_TIME.vote);
    FX.say('Which one is the real title? Vote now!', 300);
    sendAllTasks();
    broadcastState();
  }
  function fakeVote(p, i) {
    if (game.phase !== 'fVote') return;
    const item = fk.items[fk.idx];
    if (p.pid === item.pid || i < 0 || i >= item.options.length || item.options[i].pid === p.pid || item.votes.has(p.pid)) return;
    item.votes.set(p.pid, i);
    FX.play('pick');
    broadcastState();
    const voters = connectedPlayers().filter((q) => q.pid !== item.pid);
    if (voters.every((q) => item.votes.has(q.pid))) setTimeout(() => { if (game.phase === 'fVote') endFakeVote(); }, ms(800));
  }
  function endFakeVote() {
    if (game.phase !== 'fVote') return;
    const item = fk.items[fk.idx];
    const votersOf = (i) => Array.from(item.votes).filter(([, v]) => v === i).map(([pid]) => pid);
    // Reveal the lies that fooled someone (least popular first), then the truth.
    const lies = item.options.map((o, i) => ({ o, i, voters: votersOf(i) })).filter((x) => x.o.pid != null && x.voters.length).sort((a, b) => a.voters.length - b.voters.length);
    const real = item.options.map((o, i) => ({ o, i, voters: votersOf(i) })).find((x) => x.o.pid == null);
    fk.reveal = lies.concat([real]);
    fk.rStep = -1;
    setPhase('fResult', FAKE_TIME.resultStep * fk.reveal.length + FAKE_TIME.resultEnd);
    broadcastState();
    fakeResultStep();
  }
  function fakeResultStep() {
    if (game.phase !== 'fResult') return;
    fk.rStep++;
    const item = fk.items[fk.idx];
    const r = fk.reveal[fk.rStep];
    if (!r) return;
    const artist = byPid(item.pid);
    if (r.o.pid != null) {
      const liar = byPid(r.o.pid);
      if (liar) { liar.score += 100 * r.voters.length; liar.fooled += r.voters.length; }
      FX.play('timesUp');
      FX.say((liar ? liar.name : 'Someone') + ' fooled ' + r.voters.length + (r.voters.length === 1 ? ' player' : ' players') + '!', 200);
    } else {
      r.voters.forEach((pid) => { const q = byPid(pid); if (q) { q.score += 150; q.found++; q.correct++; } });
      if (artist) { artist.score += 100 * r.voters.length; artist.drawPts += 100 * r.voters.length; }
      item.gallery.guessed = r.voters.length;
      FX.play(r.voters.length ? 'allGuessed' : 'leave');
      FX.say('The real title was… ' + item.prompt, 200);
      if (r.voters.length) FX.confetti(70, 960, 500);
    }
    renderShow();
    broadcastState();
    setTimeout(() => sortScores(true), ms(900));
    if (fk.rStep < fk.reveal.length - 1) fk.timer = setTimeout(fakeResultStep, ms(FAKE_TIME.resultStep));
  }
  function afterFakeResult() {
    fk.idx++;
    if (fk.idx >= fk.items.length) finishGame();
    else startFakeLie();
  }

  /* ---------------- The "show" screen: one big drawing plus a side panel ---------------- */
  const showSurface = new DN.Surface($('showCanvas'));
  let showReplay = null, showKey = '';
  function showDrawing(ops, dur) {
    const s = $('stage').getBoundingClientRect().height / 1080 || 1, dpr = window.devicePixelRatio || 1;
    const pw = Math.min(1600, 600 * s * dpr);
    showSurface.setPixelSize(pw, pw * DN.CANVAS_H / DN.CANVAS_W);
    if (showReplay) showReplay.stop();
    showReplay = DN.Replay(showSurface, ops || [], ms(dur || 3000));
  }
  function renderShow() {
    if (shownScreen !== 'show') return;
    const frame = $('showFrame'), text = $('showText'), side = $('showSide'), head = $('showHead');
    if (game.phase === 'tReveal') {
      const ch = tel.chains[tel.rv.chain];
      const owner = byPid(ch.owner) || { name: '?', colour: 0, face: 0 };
      head.innerHTML = tel.rv.done ? 'That\'s every chain!' : av(owner, 64) + '<span><b>' + esc(owner.name) + '</b>\'s chain · ' + (tel.rv.chain + 1) + ' of ' + tel.chains.length + '</span>';
      const e = ch.entries[tel.rv.entry];
      const key = 't' + tel.rv.chain + ':' + tel.rv.entry;
      if (key !== showKey) {
        showKey = key;
        if (!e) {
          frame.classList.add('hidden'); text.classList.remove('hidden');
          text.innerHTML = '<div class="st-by">Chain ' + (tel.rv.chain + 1) + ' of ' + tel.chains.length + '</div><div class="st-text chain-title">' + av(owner, 120) + '<span>' + esc(owner.name) + '\'s chain</span></div>';
          popIn(text);
        }
        else if (e.type === 'draw') { text.classList.add('hidden'); frame.classList.remove('hidden'); showDrawing(e.ops, 3500); popIn(frame); }
        else { frame.classList.add('hidden'); text.classList.remove('hidden'); const a = byPid(e.pid); text.innerHTML = '<div class="st-by">' + (a ? av(a, 56) + esc(a.name) : '') + (tel.rv.entry === 0 ? ' wrote' : ' guessed') + '</div><div class="st-text">' + esc(e.text) + '</div>'; popIn(text); }
      }
      setHtml(side, ch.entries.slice(0, tel.rv.entry + 1).map((x, k) => {
        const a = byPid(x.pid) || { name: '?', colour: 0, face: 0 };
        return '<div class="se' + (k === tel.rv.entry ? ' now' : '') + '">' + av(a, 40) + '<span>' + (x.type === 'draw' ? '🖼️ ' + esc(a.name) + ' drew it' : esc(x.text)) + '</span>' + (x.type === 'draw' && x.loves.size ? '<b>❤️ ' + x.loves.size + '</b>' : '') + '</div>';
      }).join('') + (tel.rv.done ? '<div class="se end">🎉 Thanks for playing!</div>' : ''));
      return;
    }
    const item = fk.items[fk.idx];
    if (!item) return;
    const artist = byPid(item.pid) || { name: '?', colour: 0, face: 0 };
    head.innerHTML = av(artist, 64) + '<span>Drawing ' + (fk.idx + 1) + ' of ' + fk.items.length + ' · by <b>' + esc(artist.name) + '</b></span>';
    text.classList.add('hidden'); frame.classList.remove('hidden');
    if (showKey !== 'f' + fk.idx) { showKey = 'f' + fk.idx; showDrawing(item.ops, 3500); }
    if (game.phase === 'fLie') {
      const need = Array.from(tasks.keys()).map(byPid).filter(Boolean);
      setHtml(side, '<div class="sp-title">Write a fake title on your phone!</div>' + need.map((p) => '<div class="se' + (subs.has(p.pid) ? ' done' : '') + '">' + av(p, 40) + '<span>' + esc(p.name) + '</span><b>' + (subs.has(p.pid) ? '✓' : '…') + '</b></div>').join(''));
    } else if (game.phase === 'fVote') {
      const optKey = 'v' + fk.idx;
      if (side.dataset.k !== optKey) {
        side.dataset.k = optKey;
        side.dataset.h = '';
        side.innerHTML = '<div class="sp-title">Which is the real title?</div>' + item.options.map((o, i) => '<div class="opt" style="animation-delay:' + (i * 0.12) + 's"><span class="n">' + (i + 1) + '</span>' + esc(o.text) + '</div>').join('') + '<div class="sp-sub" id="voteCount"></div>';
      }
      const vc = document.getElementById('voteCount');
      if (vc) vc.textContent = item.votes.size + ' of ' + connectedPlayers().filter((q) => q.pid !== item.pid).length + ' voted';
    } else if (game.phase === 'fResult') {
      setHtml(side, fk.reveal.slice(0, fk.rStep + 1).map((r, k) => {
        const liar = r.o.pid != null ? byPid(r.o.pid) : null;
        const voters = r.voters.map(byPid).filter(Boolean);
        return '<div class="res' + (r.o.pid == null ? ' real' : '') + (k === fk.rStep ? ' now' : '') + '"><div class="rt">"' + esc(r.o.text) + '"</div>' +
          '<div class="rb">' + (liar ? 'A fake by ' + av(liar, 32) + '<b>' + esc(liar.name) + '</b> · fooled ' + voters.length + ' <i>+' + 100 * voters.length + '</i>' :
            '✅ THE REAL TITLE · ' + (voters.length ? voters.map((q) => esc(q.name)).join(', ') + ' found it <i>+150 each</i>' : 'nobody found it!')) + '</div>' +
          '<div class="rv">' + voters.map((q) => av(q, 34)).join('') + '</div></div>';
      }).join(''));
    }
  }
  function setHtml(el, html) { if (el.dataset.h === html) return; el.dataset.h = html; el.dataset.k = ''; el.innerHTML = html; }
  function popIn(el) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }

  // Progress screen (re-uses the word-writing screen) for the "everyone at once" steps.
  function modeProgress() {
    const ph = game.phase;
    const titles = {
      tWrite: ['Write something to draw!', 'Each phone: write a phrase. It gets passed on to be drawn, then guessed, then drawn…'],
      tDraw: ['Draw what you were given!', 'Step ' + (tel.step + 1) + ' of ' + tel.steps + ' · draw the phrase on your phone'],
      tGuess: ['What on earth is that?', 'Step ' + (tel.step + 1) + ' of ' + tel.steps + ' · describe the drawing on your phone'],
      fDraw: ['Draw your secret prompt!', 'Everyone has a different weird prompt. Don\'t show anyone!']
    }[ph] || ['', ''];
    return { title: titles[0], sub: titles[1], done: (p) => subs.has(p.pid), active: (p) => tasks.has(p.pid) };
  }

  /* ---------------- Start ---------------- */
  fit();
  render();
  loadInfo();
  connect();
  window.__dn = { players: () => players, game, surface, settings, pool: () => pool, openMenu, tvBack: () => window.tvBack(), tel, fk, hof: () => hof, stats: () => stats };
})();
