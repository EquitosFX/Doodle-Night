/* Doodle Night: TV host. Holds all game state; phones are thin controllers. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const MAX_PLAYERS = 10;
  const NAME_MAX = 12;
  const TIMING = { intro: 3000, turnEnd: 4000, drawSeconds: 75 };
  const DRAWER_GRACE = 10000;  // drawer offline this long -> skip their turn
  const HOST_GRACE = 15000;    // host offline this long -> pass the crown on
  const LOBBY_DROP = 60000;    // offline in the lobby this long -> removed

  /* ---------------- State ---------------- */
  let players = [];            // {pid, token, name, colour, face, conn, connected, offSince, score}
  let nextPid = 1;
  let hostPid = null;
  const conns = new Map();     // connId -> pid (or null while on the join screen)
  const game = {
    phase: 'lobby',            // lobby | intro | drawing | turnEnd
    order: [], turn: -1, drawerPid: null,
    phaseEndsAt: 0, paused: false, pausedRemaining: 0,
    endReason: null, turnId: 0
  };
  const surface = new DN.Surface($('drawing'));

  const byPid = (pid) => players.find((p) => p.pid === pid) || null;
  const host = () => byPid(hostPid);
  const drawer = () => byPid(game.drawerPid);
  const connectedPlayers = () => players.filter((p) => p.connected);

  /* ---------------- Connection to the relay ---------------- */
  let ws = null, wsOpen = false;
  function connect() {
    ws = new WebSocket('ws://' + location.host + '/ws?role=tv');
    ws.onopen = () => { wsOpen = true; };
    ws.onmessage = (e) => handleRaw(e.data);
    ws.onclose = () => {
      wsOpen = false;
      // Every phone connection is gone from our point of view until the relay re-announces it.
      conns.clear();
      setTimeout(connect, 700);
    };
    ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
  }
  setInterval(() => { if (wsOpen) ws.send('hb'); }, 5000);

  function handleRaw(s) {
    if (s === 'hb') return;
    const a = s.indexOf('|');
    if (a < 0) return;
    const kind = s.slice(0, a), rest = s.slice(a + 1);
    if (kind === 'open') {
      const id = +rest;
      conns.set(id, null);
      sendTo(id, { t: 'who' });
    } else if (kind === 'close') {
      onConnClosed(+rest);
    } else if (kind === 'msg') {
      const b = rest.indexOf('|');
      const id = +rest.slice(0, b);
      let m;
      try { m = JSON.parse(rest.slice(b + 1)); } catch (e) { return; }
      if (m && typeof m === 'object') onMessage(id, m);
    }
  }

  function sendTo(target, obj) {
    if (wsOpen && target != null) ws.send(target + '|' + JSON.stringify(obj));
  }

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
    if (!p) {
      sendTo(id, { t: 'welcome', you: false });
      sendJoinInfo(id);
      return;
    }
    if (p.conn != null && p.conn !== id && conns.get(p.conn) === p.pid) conns.set(p.conn, null);
    const wasOff = !p.connected;
    p.conn = id; p.connected = true; p.offSince = 0;
    conns.set(id, p.pid);
    sendTo(id, { t: 'welcome', you: true });
    if (wasOff) toast(p.name + ' is back');
    broadcastState();
    if (p.pid === game.drawerPid && game.phase === 'drawing') {
      // Any stroke that was mid-air when they dropped is finished off, then their canvas is restored.
      Object.keys(surface.live).forEach((sid) => surface.endStroke(sid));
      sendTo(id, { t: 'ops', ops: surface.ops, turnId: game.turnId });
    }
  }

  function cleanName(s) {
    return String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  }

  function takenColours(exceptPid) {
    return players.filter((p) => p.pid !== exceptPid).map((p) => p.colour);
  }

  function onJoin(id, m) {
    if (conns.get(id) != null) return;
    const token = typeof m.token === 'string' ? m.token.slice(0, 64) : '';
    if (!token) return;
    if (players.some((q) => q.token === token)) return onHello(id, { token });
    const name = cleanName(m.name);
    if (!name) return sendTo(id, { t: 'joinError', msg: 'Type a name first.' });
    if (players.some((q) => q.name.toLowerCase() === name.toLowerCase())) {
      return sendTo(id, { t: 'joinError', msg: 'There\'s already a ' + players.find((q) => q.name.toLowerCase() === name.toLowerCase()).name + ' playing. Try another name.' });
    }
    if (players.length >= MAX_PLAYERS) return sendTo(id, { t: 'joinError', msg: 'Sorry, the game is full (10 players).' });
    let colour = (m.colour | 0);
    if (colour < 0 || colour >= DN.PLAYER_COLOURS.length) colour = 0;
    const taken = takenColours();
    if (taken.indexOf(colour) >= 0) {
      colour = DN.PLAYER_COLOURS.findIndex((_, i) => taken.indexOf(i) < 0);
      if (colour < 0) colour = 0;
    }
    let face = (m.face | 0);
    if (face < 0 || face >= DN.FACE_COUNT) face = 0;

    const p = { pid: nextPid++, token, name, colour, face, conn: id, connected: true, offSince: 0, score: 0 };
    players.push(p);
    conns.set(id, p.pid);
    if (!host()) hostPid = p.pid;
    if (game.phase !== 'lobby') game.order.push(p.pid); // late joiners get a turn later this round
    sendTo(id, { t: 'welcome', you: true });
    toast(name + ' joined!');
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
  const okColour = (c) => DN.INK_COLOURS.indexOf(c) >= 0 || c === DN.ERASER;

  function onPlayerMessage(p, m) {
    const isHost = p.pid === hostPid;
    const isDrawing = game.phase === 'drawing' && p.pid === game.drawerPid && !game.paused;
    switch (m.t) {
      // Drawing
      case 's':
        if (isDrawing && okColour(m.c) && DN.BRUSH_SIZES.indexOf(m.w) >= 0) surface.startStroke(String(m.id), m.c, m.w, cleanPts(m.p));
        break;
      case 'p':
        if (isDrawing) surface.addPoints(String(m.id), cleanPts(m.p));
        break;
      case 'e':
        if (isDrawing) surface.endStroke(String(m.id));
        break;
      case 'f':
        if (isDrawing && okColour(m.c) && isFinite(m.x) && isFinite(m.y)) surface.fill(+m.x, +m.y, m.c);
        break;
      case 'u':
        if (isDrawing) surface.undo();
        break;
      case 'c':
        if (isDrawing) surface.clear();
        break;

      // Turn and player actions
      case 'skipTurn':
        if (game.phase === 'drawing' && p.pid === game.drawerPid) endTurn('skipped');
        break;
      case 'leave':
        removePlayer(p, 'left');
        break;

      // Host actions
      case 'start':
        if (isHost && game.phase === 'lobby' && connectedPlayers().length >= 1) startGame();
        break;
      case 'pause':
        if (isHost) setPaused(true);
        break;
      case 'resume':
        if (isHost) setPaused(false);
        break;
      case 'skipDrawer':
        if (isHost && (game.phase === 'drawing' || game.phase === 'intro')) endTurn('hostSkipped');
        break;
      case 'toLobby':
        if (isHost && game.phase !== 'lobby') backToLobby('The host ended the round.');
        break;
      case 'kick': {
        const q = byPid(m.pid | 0);
        if (isHost && q && q !== p) removePlayer(q, 'kicked');
        break;
      }
      case 'makeHost': {
        const q = byPid(m.pid | 0);
        if (isHost && q && q !== p) { hostPid = q.pid; toast(q.name + ' is now the host'); broadcastState(); }
        break;
      }
    }
  }

  function onConnClosed(id) {
    const pid = conns.get(id);
    conns.delete(id);
    const p = pid != null ? byPid(pid) : null;
    if (p && p.conn === id) {
      p.conn = null; p.connected = false; p.offSince = Date.now();
      broadcastState();
    }
  }

  function removePlayer(p, why) {
    const idx = players.indexOf(p);
    if (idx < 0) return;
    players.splice(idx, 1);
    if (p.conn != null) {
      if (why === 'kicked') sendTo(p.conn, { t: 'kicked' });
      conns.set(p.conn, null);
    }
    toast(why === 'kicked' ? p.name + ' was removed' : p.name + ' left');
    if (p.pid === hostPid) {
      const next = connectedPlayers()[0] || players[0];
      hostPid = next ? next.pid : null;
      if (next) toast(next.name + ' is now the host');
    }
    if (p.pid === game.drawerPid && (game.phase === 'drawing' || game.phase === 'intro')) endTurn('drawerLeft', p.name);
    if (players.length === 0 && game.phase !== 'lobby') backToLobby();
    broadcastState();
  }

  /* ---------------- Game flow ---------------- */
  function setPhase(phase, ms) {
    game.phase = phase;
    game.phaseEndsAt = ms ? Date.now() + ms : 0;
  }

  function startGame() {
    game.order = players.map((p) => p.pid);
    game.turn = -1;
    players.forEach((p) => { p.score = 0; });
    game.paused = false;
    nextTurn();
  }

  function nextTurn() {
    let p = null;
    while (!p) {
      game.turn++;
      if (game.turn >= game.order.length) return backToLobby('Everyone\'s had a turn! The host can start another round.');
      const cand = byPid(game.order[game.turn]);
      if (cand && cand.connected) p = cand;
    }
    game.drawerPid = p.pid;
    game.endReason = null;
    game.turnId++;
    surface.setOps([]);
    setPhase('intro', TIMING.intro);
    announce(p, '<b>' + DN.escapeHtml(p.name) + '</b>\'s turn to draw!', 'Grab your pencils…');
    broadcastState();
  }

  function beginDrawing() {
    hideAnnounce();
    setPhase('drawing', TIMING.drawSeconds * 1000);
    broadcastState();
  }

  function endTurn(reason, nameOverride) {
    const d = drawer();
    const name = DN.escapeHtml(nameOverride || (d ? d.name : 'The drawer'));
    game.endReason = reason;
    setPhase('turnEnd', TIMING.turnEnd);
    const nextUp = upcomingDrawer();
    const sub = nextUp ? 'Next up: ' + DN.escapeHtml(nextUp.name) : 'That\'s the end of the round';
    const text = {
      time: 'Time\'s up!',
      skipped: name + ' skipped their turn',
      hostSkipped: 'The host skipped ' + name,
      drawerLeft: name + ' disconnected'
    }[reason] || 'Turn over';
    announce(null, text, sub, true);
    broadcastState();
  }

  function upcomingDrawer() {
    for (let i = game.turn + 1; i < game.order.length; i++) {
      const p = byPid(game.order[i]);
      if (p && p.connected) return p;
    }
    return null;
  }

  function backToLobby(msg) {
    hideAnnounce();
    game.paused = false;
    game.drawerPid = null;
    setPhase('lobby');
    if (msg) toast(msg, 5000);
    broadcastState();
  }

  function setPaused(on) {
    if (game.phase === 'lobby' || game.paused === on) return;
    if (on) {
      game.pausedRemaining = Math.max(0, game.phaseEndsAt - Date.now());
    } else {
      game.phaseEndsAt = Date.now() + game.pausedRemaining;
    }
    game.paused = on;
    broadcastState();
  }

  function remainingMs() {
    if (game.paused) return game.pausedRemaining;
    return Math.max(0, game.phaseEndsAt - Date.now());
  }

  // Runs five times a second: phase deadlines, timer display, disconnect rules.
  function tick() {
    const now = Date.now();
    if (game.phase !== 'lobby' && !game.paused && game.phaseEndsAt && now >= game.phaseEndsAt) {
      if (game.phase === 'intro') beginDrawing();
      else if (game.phase === 'drawing') endTurn('time');
      else if (game.phase === 'turnEnd') nextTurn();
    }
    // Drawer dropped for too long.
    const d = drawer();
    if (d && !d.connected && (game.phase === 'drawing' || game.phase === 'intro') && !game.paused && now - d.offSince > DRAWER_GRACE) {
      endTurn('drawerLeft');
    }
    // Host dropped for too long: crown goes to the next connected player.
    const h = host();
    if (h && !h.connected && now - h.offSince > HOST_GRACE) {
      const next = connectedPlayers()[0];
      if (next) { hostPid = next.pid; toast(next.name + ' is now the host'); broadcastState(); }
    }
    // In the lobby, people who've gone for a minute are tidied away.
    if (game.phase === 'lobby') {
      players.filter((p) => !p.connected && now - p.offSince > LOBBY_DROP).forEach((p) => removePlayer(p, 'left'));
    }
    renderTimer();
  }
  setInterval(tick, 200);

  /* ---------------- State to phones ---------------- */
  function publicPlayer(p) {
    return { pid: p.pid, name: p.name, colour: p.colour, face: p.face, connected: p.connected, host: p.pid === hostPid, score: p.score };
  }

  function stateFor(p) {
    const d = drawer();
    const next = game.phase === 'turnEnd' ? upcomingDrawer() : null;
    return {
      t: 'state',
      phase: game.phase,
      paused: game.paused,
      you: publicPlayer(p),
      isHost: p.pid === hostPid,
      players: players.map(publicPlayer),
      drawer: d ? publicPlayer(d) : null,
      isDrawer: !!d && d.pid === p.pid,
      nextDrawer: next ? publicPlayer(next) : null,
      remaining: game.phase === 'lobby' ? 0 : remainingMs(),
      drawSeconds: TIMING.drawSeconds,
      endReason: game.endReason,
      turnId: game.turnId
    };
  }

  function sendJoinInfo(id) {
    sendTo(id, { t: 'joinInfo', taken: takenColours(), full: players.length >= MAX_PLAYERS, names: players.map((p) => p.name) });
  }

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

  function render() {
    const inLobby = game.phase === 'lobby';
    $('lobby').classList.toggle('hidden', !inLobby);
    $('game').classList.toggle('hidden', inLobby);
    $('stage').classList.toggle('in-lobby', inLobby);
    $('pausedOverlay').classList.toggle('hidden', !game.paused);
    if (inLobby) renderLobby(); else renderGame();
  }

  const slotEls = [];
  function renderLobby() {
    const box = $('slots');
    if (!slotEls.length) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const el = document.createElement('div');
        el.className = 'slot';
        box.appendChild(el);
        slotEls.push(el);
      }
    }
    let firstEmpty = true;
    slotEls.forEach((el, i) => {
      const p = players[i];
      if (!p) {
        if (el.dataset.key !== 'empty' + firstEmpty) {
          el.className = 'slot';
          el.innerHTML = firstEmpty ? 'Join now!' : '';
          el.dataset.key = 'empty' + firstEmpty;
        }
        firstEmpty = false;
        return;
      }
      const key = [p.pid, p.name, p.colour, p.face, p.connected, p.pid === hostPid].join(':');
      if (el.dataset.key === key) return;
      const isNew = !el.dataset.key || el.dataset.key.split(':')[0] !== String(p.pid);
      el.dataset.key = key;
      el.className = 'slot filled' + (p.connected ? '' : ' offline');
      if (!isNew) el.style.animation = 'none';
      else el.style.animation = '';
      el.innerHTML = DN.avatarSVG(DN.PLAYER_COLOURS[p.colour], p.face, 170) +
        '<div class="name">' + DN.escapeHtml(p.name) + '</div>' +
        (p.connected ? '' : '<div class="status">Reconnecting…</div>') +
        (p.pid === hostPid ? CROWN : '');
    });
    $('playerCount').textContent = players.length + '/' + MAX_PLAYERS;
    const h = host();
    let status;
    if (!players.length) status = 'Scan the code with your phone camera to join';
    else if (players.length === 1) status = 'Waiting for more players… <b>' + DN.escapeHtml(h.name) + '</b> can start a practice round';
    else status = '<b>' + DN.escapeHtml(h ? h.name : '') + '</b> can start the game from their phone';
    $('lobbyStatus').innerHTML = status;
  }

  function renderGame() {
    const d = drawer();
    $('scoreList').innerHTML = players.map((p) =>
      '<div class="score-row' + (p.pid === game.drawerPid ? ' drawer' : '') + (p.connected ? '' : ' offline') + '">' +
      DN.avatarSVG(DN.PLAYER_COLOURS[p.colour], p.face, 52) +
      '<span class="nm">' + DN.escapeHtml(p.name) + '</span><span class="pts">' + p.score + '</span>' +
      (p.pid === game.drawerPid ? '<span class="pencil">✏️</span>' : '') + '</div>').join('');
    $('drawerTag').innerHTML = d ? DN.avatarSVG(DN.PLAYER_COLOURS[d.colour], d.face, 76) + '<span><b>' + DN.escapeHtml(d.name) + '</b> is drawing</span>' : '';
    $('wordBlanks').textContent = 'Draw anything!';
    $('wordBlanks').classList.add('free');
    renderTimer();
  }

  function renderTimer() {
    if (game.phase === 'lobby') return;
    const total = TIMING.drawSeconds * 1000;
    const rem = game.phase === 'drawing' ? remainingMs() : (game.phase === 'intro' ? total : 0);
    const secs = Math.ceil(rem / 1000);
    $('timerText').textContent = secs;
    $('timerArc').style.strokeDashoffset = (276.46 * (1 - rem / total)).toFixed(1);
    $('timer').classList.toggle('low', game.phase === 'drawing' && secs <= 10);
  }

  /* ---------------- Overlays ---------------- */
  function announce(p, html, sub, small) {
    $('announceAvatar').innerHTML = p ? DN.avatarSVG(DN.PLAYER_COLOURS[p.colour], p.face, 200) : '';
    $('announceText').innerHTML = html;
    $('announceSub').textContent = sub || '';
    const el = $('announce');
    el.classList.remove('hidden');
    const card = el.querySelector('.announce-card');
    card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
    el.classList.toggle('low', !!small);
  }
  function hideAnnounce() { $('announce').classList.add('hidden'); }

  function toast(msg, ms) {
    const box = $('toasts');
    while (box.children.length >= 3) box.removeChild(box.firstChild);
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, ms || 3200);
  }

  /* ---------------- Layout ---------------- */
  function fit() {
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    const st = $('stage');
    st.style.transform = 'translate(' + ((innerWidth - 1920 * s) / 2) + 'px,' + ((innerHeight - 1080 * s) / 2) + 'px) scale(' + s + ')';
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.min(1600, 704 * s * dpr);
    surface.setPixelSize(pw, pw * DN.CANVAS_H / DN.CANVAS_W);
  }
  addEventListener('resize', fit);

  /* ---------------- Join address + QR ---------------- */
  let shownUrl = '';
  function loadInfo() {
    fetch('/info', { cache: 'no-store' }).then((r) => r.json()).then((info) => {
      const ip = info.ips && info.ips[0];
      if (!ip) {
        $('url').textContent = 'no network';
        $('qr').innerHTML = '';
        shownUrl = '';
        const h = $('netHint');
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
      const h = $('netHint');
      h.textContent = 'Phone won\'t connect? Make sure it\'s on the same Wi-Fi as the TV, not guest Wi-Fi or mobile data.';
      h.classList.remove('warn');
    }).catch(() => {});
  }
  setInterval(loadInfo, 15000);

  /* ---------------- Remote control: Back -> exit dialog ---------------- */
  let dialogFocus = 0;
  function dialogOpen() { return !$('exitDialog').classList.contains('hidden'); }
  function setDialogFocus(i) {
    dialogFocus = i;
    $('exitDialog').querySelectorAll('.tvbtn').forEach((b, j) => b.classList.toggle('focus', j === i));
  }
  function dialogActivate() {
    const act = $('exitDialog').querySelectorAll('.tvbtn')[dialogFocus].dataset.act;
    $('exitDialog').classList.add('hidden');
    if (act === 'exit' && window.AndroidTV) window.AndroidTV.exit();
  }
  window.tvBack = function () {
    if (dialogOpen()) $('exitDialog').classList.add('hidden');
    else { $('exitDialog').classList.remove('hidden'); setDialogFocus(0); }
    return true;
  };
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack' || e.key === 'BrowserBack') { e.preventDefault(); window.tvBack(); return; }
    if (!dialogOpen()) return;
    if (e.key === 'ArrowLeft') setDialogFocus(0);
    else if (e.key === 'ArrowRight') setDialogFocus(1);
    else if (e.key === 'Enter' || e.key === ' ' || e.keyCode === 23) { e.preventDefault(); dialogActivate(); }
  });

  /* ---------------- Start ---------------- */
  fit();
  render();
  loadInfo();
  connect();
  window.__dn = { players: () => players, game, surface }; // handy for debugging
})();
