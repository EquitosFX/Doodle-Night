/* Doodle Night: phone controller. Shows what the TV tells it and sends taps, words, guesses and strokes back. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = DN.escapeHtml;
  const photos = {}; // pid -> photo, sent by the TV when someone sets one
  const av = (p, size) => DN.avatarSVG(DN.PLAYER_COLOURS[p.colour], p.face, size, p.hat, p.extra, p.photoV ? photos[p.pid] : '');
  const DIFF_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  const LEVELS = ['Off', 'Low', 'Medium', 'High'];
  const VOICE_NAMES = [['host', '🎤 Game show host'], ['butler', '🎩 Posh butler'], ['trailer', '🎬 Movie trailer'], ['chipmunk', '🐿️ Chipmunk'],
    ['robot', '🤖 Robot'], ['nan', '👵 Your nan'], ['aussie', '🦘 Aussie'], ['yank', '🗽 American'], ['hyper', '⚡ Hyper'], ['sleepy', '😴 Sleepy'], ['shuffle', '🔀 Surprise me']];
  const CAT_NAMES = { animals: '🐾 Animals', food: '🍕 Food & drink', home: '🏠 Around the house', fantasy: '🧙 Fairy tales', sport: '⚽ Sport & hobbies', jobs: '👩‍🚒 Jobs & people', places: '🗺️ Places & travel', christmas: '🎄 Christmas', british: '🇬🇧 Very British', actions: '🤸 Actions' };

  /* ---------------- Identity (kept so a dropped phone rejoins as the same player) ---------------- */
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  };
  let token = store.get('dn_token');
  if (!token) {
    token = Array.from({ length: 20 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
    store.set('dn_token', token);
  }

  /* ---------------- Haptics (Android phones; iPhones ignore this) ---------------- */
  function buzz(pattern) { try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* ignore */ } }

  /* ---------------- Keep the screen awake ---------------- */
  const noSleep = typeof NoSleep === 'function' ? new NoSleep() : null;
  function wakeUp() {
    if (noSleep && !noSleep.isEnabled) { try { const r = noSleep.enable(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* ignore */ } }
  }
  document.addEventListener('touchend', wakeUp, { passive: true });
  document.addEventListener('click', wakeUp);

  /* ---------------- Connection ---------------- */
  let ws = null, lastRx = 0, retryMs = 400, bound = false, everBound = false, retryTimer = null;
  let linked = false; // the TV has answered on this connection, whether or not we've joined yet
  let state = null, stateAt = 0, gone = null;
  let tvSeen = false;

  function connect() {
    clearTimeout(retryTimer);
    const sock = new WebSocket('ws://' + location.host + '/ws?role=phone');
    ws = sock;
    sock.onopen = () => { if (ws !== sock) return; retryMs = 400; lastRx = Date.now(); };
    sock.onmessage = (e) => {
      if (ws !== sock) return;
      lastRx = Date.now();
      if (e.data === 'hb') return;
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      onMessage(m);
    };
    sock.onclose = () => { if (ws === sock) lost(); };
    sock.onerror = () => { try { sock.close(); } catch (err) { /* ignore */ } };
  }

  function lost() {
    if (ws) { ws.onclose = ws.onmessage = ws.onopen = null; try { ws.close(); } catch (e) { /* ignore */ } }
    ws = null; bound = false; linked = false;
    endActiveStroke();
    updateConnUi();
    retryTimer = setTimeout(connect, retryMs);
    retryMs = Math.min(3000, retryMs * 1.6);
  }

  setInterval(() => {
    if (ws && ws.readyState === 1) {
      ws.send('hb');
      if (Date.now() - lastRx > 10000) lost();
    }
  }, 4000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!ws || ws.readyState > 1 || Date.now() - lastRx > 6000) lost();
    wakeUp();
  });

  function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

  let connUiTimer = null;
  function updateConnUi() {
    clearTimeout(connUiTimer);
    if (linked || gone) { $('reconnect').classList.add('hidden'); return; }
    connUiTimer = setTimeout(() => {
      if (linked || gone) return;
      if (everBound || !$('scrJoin').classList.contains('hidden')) {
        $('reconnect').classList.remove('hidden');
        $('reconnectText').textContent = tvSeen || ws ? 'Reconnecting to the TV…' : 'Lost the TV. Is Doodle Night still open?';
      } else {
        $('connText').textContent = ws && ws.readyState === 1 ? 'Waiting for the TV… is Doodle Night open on it?' : 'Connecting to the TV…';
      }
    }, 1200);
  }

  /* ---------------- Messages from the TV ---------------- */
  function onMessage(m) {
    switch (m.t) {
      case 'who': tvSeen = true; send({ t: 'hello', token }); break;
      case 'welcome':
        linked = true;
        if (m.you) { bound = true; everBound = true; gone = null; }
        else { bound = false; if (!gone) showJoin(); }
        updateConnUi();
        break;
      case 'joinInfo':
        joinInfo = m;
        if (current === 'scrJoin' && !editMode) renderJoin();
        break;
      case 'joinError': $('joinBtn').disabled = false; showJoinError(m.msg); break;
      case 'photo': photos[m.pid] = m.data || ''; render(); break;
      case 'profileOk': editMode = false; render(); break;
      case 'state': {
        const prev = state;
        state = m; stateAt = performance.now();
        onStateChange(prev, m);
        render();
        break;
      }
      case 'ops': turnId = m.turnId; pad.setOps(m.ops || []); break;
      case 'guessResult': onGuessResult(m); break;
      case 'galleryData': showMyDrawings(m.items || []); break;
      case 'task': onTask(m); break;
      case 'mError': showTaskError(m.msg); break;
      case 'wordsError': showWriteError(m.msg); break;
      case 'suggestion': {
        if (!m.text || !writeDraft[m.row]) break;
        writeDraft[m.row].text = m.text;
        const input = document.querySelector('.write-row[data-i="' + m.row + '"] .word-input');
        if (input) { input.value = m.text; input.classList.remove('flash'); void input.offsetWidth; input.classList.add('flash'); }
        saveDraftSoon();
        break;
      }
      case 'kicked':
        bound = false; gone = 'kicked'; state = null;
        showGone('The host removed you from the game');
        break;
    }
  }

  /* ---------------- Screens ---------------- */
  const SCREENS = ['scrConnecting', 'scrJoin', 'scrLobby', 'scrWrite', 'scrPick', 'scrWait', 'scrDraw', 'scrFinal', 'scrGone', 'scrTask', 'scrVote'];
  let current = 'scrConnecting';
  function show(id) {
    if (current !== id) {
      SCREENS.forEach((s) => $(s).classList.toggle('hidden', s !== id));
      const el = $(id);
      el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
      current = id;
      if (id === 'scrDraw') requestAnimationFrame(sizePad);
    }
    $('bar').classList.toggle('hidden', ['scrConnecting', 'scrJoin', 'scrGone'].indexOf(id) >= 0);
  }

  function showGone(title) {
    closeSheet();
    $('pausedOverlay').classList.add('hidden');
    $('goneTitle').textContent = title;
    show('scrGone');
    updateConnUi();
  }
  $('rejoinBtn').addEventListener('click', () => { gone = null; showJoin(); send({ t: 'hello', token }); });

  /* ---------------- Join / edit ---------------- */
  let joinInfo = { taken: [], full: false };
  const pick = {
    colour: parseInt(store.get('dn_colour') || '', 10),
    face: parseInt(store.get('dn_face') || '', 10)
  };
  if (!(pick.colour >= 0 && pick.colour < DN.PLAYER_COLOURS.length)) pick.colour = Math.floor(Math.random() * DN.PLAYER_COLOURS.length);
  if (!(pick.face >= 0 && pick.face < DN.FACE_COUNT)) pick.face = Math.floor(Math.random() * DN.FACE_COUNT);
  pick.hat = parseInt(store.get('dn_hat') || '0', 10) || 0;
  pick.extra = parseInt(store.get('dn_extra') || '0', 10) || 0;
  if (!(pick.hat >= 0 && pick.hat < DN.HAT_COUNT)) pick.hat = 0;
  if (!(pick.extra >= 0 && pick.extra < DN.EXTRA_COUNT)) pick.extra = 0;
  let lookTab = 'face';
  pick.photo = store.get('dn_photo') || '';
  if (!DN.okPhoto(pick.photo)) pick.photo = '';
  $('nameInput').value = store.get('dn_name') || '';

  let editMode = false;
  function showJoin() {
    show('scrJoin');
    $('joinBtn').disabled = false;
    $('joinBtn').textContent = editMode ? 'Save' : 'Join game';
    $('joinTitle').classList.toggle('hidden', !editMode);
    $('cancelEditBtn').classList.toggle('hidden', !editMode);
    showJoinError('');
    renderJoin();
  }
  function startEdit() {
    if (!state) return;
    editMode = true;
    $('nameInput').value = state.you.name;
    pick.colour = state.you.colour;
    pick.face = state.you.face;
    pick.hat = state.you.hat | 0;
    pick.extra = state.you.extra | 0;
    pick.photo = state.you.photoV ? (photos[state.you.pid] || '') : '';
    showJoin();
  }
  $('cancelEditBtn').addEventListener('click', () => { editMode = false; render(); });

  function renderJoin() {
    const taken = editMode && state ? state.players.filter((p) => p.pid !== state.you.pid).map((p) => p.colour) : (joinInfo.taken || []);
    if (taken.indexOf(pick.colour) >= 0) {
      const free = DN.PLAYER_COLOURS.findIndex((_, i) => taken.indexOf(i) < 0);
      if (free >= 0) pick.colour = free;
    }
    $('colourPick').innerHTML = DN.PLAYER_COLOURS.map((c, i) =>
      '<button class="swatch' + (i === pick.colour ? ' sel' : '') + '" data-i="' + i + '" style="background:' + c + '"' +
      (taken.indexOf(i) >= 0 ? ' disabled' : '') + ' aria-label="Colour ' + (i + 1) + '"></button>').join('');
    const col = DN.PLAYER_COLOURS[pick.colour];
    $('joinPreview').innerHTML = DN.avatarSVG(col, pick.face, 110, pick.hat, pick.extra, pick.photo);
    $('photoRemove').classList.toggle('hidden', !pick.photo);
    const count = { face: DN.FACE_COUNT, hat: DN.HAT_COUNT, extra: DN.EXTRA_COUNT }[lookTab];
    $('facePick').innerHTML = Array.from({ length: count }, (_, i) => {
      const f = lookTab === 'face' ? i : pick.face, h = lookTab === 'hat' ? i : pick.hat, x = lookTab === 'extra' ? i : pick.extra;
      const label = lookTab === 'hat' ? DN.HAT_NAMES[i] : lookTab === 'extra' ? DN.EXTRA_NAMES[i] : '';
      return '<button class="face' + (i === pick[lookTab] ? ' sel' : '') + '" data-i="' + i + '" aria-label="' + esc(label || 'Face ' + (i + 1)) + '">' +
        DN.avatarSVG(col, f, 56, h, x, lookTab === 'face' ? '' : pick.photo) + (label ? '<small>' + esc(label) + '</small>' : '') + '</button>';
    }).join('');
    document.querySelectorAll('#lookTabs button').forEach((b) => b.classList.toggle('sel', b.dataset.tab === lookTab));
    if (joinInfo.full && !editMode) showJoinError('Sorry, the game is full (10 players).');
  }
  $('colourPick').addEventListener('click', (e) => {
    const b = e.target.closest('.swatch');
    if (!b || b.disabled) return;
    pick.colour = +b.dataset.i; renderJoin();
  });
  $('facePick').addEventListener('click', (e) => {
    const b = e.target.closest('.face');
    if (!b) return;
    pick[lookTab] = +b.dataset.i; renderJoin();
    const pv = $('joinPreview'); pv.classList.remove('boing'); void pv.offsetWidth; pv.classList.add('boing');
  });
  $('lookTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    lookTab = b.dataset.tab; renderJoin();
  });
  $('surpriseBtn').addEventListener('click', () => {
    const r = (n) => Math.floor(Math.random() * n);
    pick.face = r(DN.FACE_COUNT);
    pick.hat = Math.random() < 0.8 ? 1 + r(DN.HAT_COUNT - 1) : 0;
    pick.extra = Math.random() < 0.6 ? 1 + r(DN.EXTRA_COUNT - 1) : 0;
    const taken = editMode && state ? state.players.filter((p) => p.pid !== state.you.pid).map((p) => p.colour) : (joinInfo.taken || []);
    const free = DN.PLAYER_COLOURS.map((_, i) => i).filter((i) => taken.indexOf(i) < 0);
    if (free.length) pick.colour = free[r(free.length)];
    renderJoin();
    const pv = $('joinPreview'); pv.classList.remove('boing'); void pv.offsetWidth; pv.classList.add('boing');
  });
  function showJoinError(msg) { const el = $('joinError'); el.textContent = msg; el.classList.toggle('hidden', !msg); }
  function doJoin() {
    const name = $('nameInput').value.replace(/\s+/g, ' ').trim();
    if (!name) { showJoinError('Type your name first.'); $('nameInput').focus(); return; }
    showJoinError('');
    store.set('dn_name', name); store.set('dn_colour', pick.colour); store.set('dn_face', pick.face);
    store.set('dn_hat', pick.hat); store.set('dn_extra', pick.extra); store.set('dn_photo', pick.photo || '');
    $('nameInput').blur();
    $('joinBtn').disabled = true;
    setTimeout(() => { $('joinBtn').disabled = false; }, 4000);
    const look = { colour: pick.colour, face: pick.face, hat: pick.hat, extra: pick.extra, photo: pick.photo || '' };
    if (editMode) send(Object.assign({ t: 'profile', name }, look));
    else send(Object.assign({ t: 'join', token, name }, look));
  }
  $('joinBtn').addEventListener('click', doJoin);

  /* ---------------- Photo avatar: take or choose a picture, then line it up ---------------- */
  // Live camera needs a secure (https) page, so this uses the phone's own camera app via a file picker.
  const pe = { img: null, zoom: 1, ox: 0, oy: 0, drag: null };
  $('photoTake').addEventListener('click', () => $('photoCam').click());
  $('photoPick').addEventListener('click', () => $('photoFile').click());
  $('photoRemove').addEventListener('click', () => { pick.photo = ''; renderJoin(); });
  ['photoCam', 'photoFile'].forEach((id) => $(id).addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const img = new Image();
    img.onload = () => { pe.img = img; pe.zoom = 1; pe.ox = 0; pe.oy = 0; $('peZoom').value = 1; $('photoEditor').classList.remove('hidden'); drawEditor(); };
    img.onerror = () => showJoinError('Couldn\'t open that picture. Try another one.');
    img.src = URL.createObjectURL(f);
  }));
  // Where the picture sits in a square of side `size`, covering it, then zoomed and moved.
  function placement(size) {
    const img = pe.img, base = Math.max(size / img.width, size / img.height) * pe.zoom;
    const w = img.width * base, h = img.height * base;
    const maxX = Math.max(0, (w - size) / 2), maxY = Math.max(0, (h - size) / 2);
    pe.ox = Math.max(-maxX, Math.min(maxX, pe.ox)); pe.oy = Math.max(-maxY, Math.min(maxY, pe.oy));
    return { x: (size - w) / 2 + pe.ox * size, y: (size - h) / 2 + pe.oy * size, w, h };
  }
  function drawEditor() {
    const c = $('peCanvas'), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    // offsets are stored as a fraction of the square so they carry over to the small export
    const pl = placement(1);
    g.drawImage(pe.img, pl.x * c.width, pl.y * c.height, pl.w * c.width, pl.h * c.height);
  }
  $('peZoom').addEventListener('input', (e) => { pe.zoom = +e.target.value; drawEditor(); });
  $('peStage').addEventListener('pointerdown', (e) => {
    pe.drag = { x: e.clientX, y: e.clientY, ox: pe.ox, oy: pe.oy };
    try { $('peStage').setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  $('peStage').addEventListener('pointermove', (e) => {
    if (!pe.drag) return;
    const r = $('peStage').getBoundingClientRect();
    pe.ox = pe.drag.ox + (e.clientX - pe.drag.x) / r.width;
    pe.oy = pe.drag.oy + (e.clientY - pe.drag.y) / r.height;
    drawEditor();
  });
  ['pointerup', 'pointercancel'].forEach((t) => $('peStage').addEventListener(t, () => { pe.drag = null; }));
  $('peCancel').addEventListener('click', () => $('photoEditor').classList.add('hidden'));
  $('peUse').addEventListener('click', () => {
    const out = document.createElement('canvas');
    out.width = out.height = 168;
    const g = out.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 168, 168);
    const pl = placement(1);
    g.drawImage(pe.img, pl.x * 168, pl.y * 168, pl.w * 168, pl.h * 168);
    let data = out.toDataURL('image/jpeg', 0.82);
    if (data.length > 70000) data = out.toDataURL('image/jpeg', 0.6);
    pick.photo = data;
    $('photoEditor').classList.add('hidden');
    renderJoin();
    const pv = $('joinPreview'); pv.classList.remove('boing'); void pv.offsetWidth; pv.classList.add('boing');
    buzz(30);
  });
  $('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });

  /* ---------------- State changes that trigger one-off effects ---------------- */
  let turnId = null, wasHost = null;
  function onStateChange(prev, s) {
    if (wasHost === false && s.isHost) buzz([60, 40, 60]);
    wasHost = s.isHost;
    if (s.turnId !== turnId) {
      turnId = s.turnId;
      pad.setOps([]);
      endActiveStroke();
      myGuesses = [];
      guessFeedback('', '');
      $('guessInput').value = '';
    }
    if (prev && prev.phase !== s.phase) {
      if (s.phase === 'pick' && s.isDrawer) buzz([80, 60, 80]);
      if (s.phase === 'reveal' && s.isDrawer && s.endReason === 'time') buzz(220);
      if (s.phase === 'writing') writeDraftLoaded = false;
      if (s.phase === 'drawing' && !s.isDrawer && !s.isAuthor) setTimeout(() => { if (current === 'scrWait') $('guessInput').focus(); }, 300);
    }
  }

  /* ---------------- Rendering ---------------- */
  const remaining = () => {
    if (!state) return 0;
    if (state.paused) return state.remaining;
    return Math.max(0, state.remaining - (performance.now() - stateAt) * (state.speed || 1));
  };

  function render() {
    if (!state || !bound || gone) return;
    const s = state, you = s.you;
    if (s.phase !== 'lobby') editMode = false;
    if (editMode) return;
    $('me').innerHTML = av(you, 34) + '<span>' + esc(you.name) + (s.isHost ? ' 👑' : '') + '</span>';
    $('barScore').textContent = s.phase === 'lobby' || s.phase === 'writing' || s.mode === 'telephone' ? '' : you.score + ' pts';

    switch (s.phase) {
      case 'lobby': renderLobby(s); break;
      case 'writing': renderWriting(s); break;
      case 'pick': if (s.isDrawer) renderPick(s); else renderWait(s); break;
      case 'drawing': if (s.isDrawer) renderDraw(s); else renderWait(s); break;
      case 'final': renderFinal(s); break;
      case 'tWrite': case 'tDraw': case 'tGuess': case 'fDraw': case 'fLie': renderTask(s); break;
      case 'fVote': renderVote(s); break;
      case 'tReveal': case 'fResult': renderModeWait(s); break;
      default: renderWait(s);
    }

    const showPause = !!s.paused && ['lobby', 'writing', 'final', 'tReveal'].indexOf(s.phase) < 0;
    $('pausedOverlay').classList.toggle('hidden', !showPause);
    $('resumeBtn').classList.toggle('hidden', !s.isHost);
    $('pausedText').textContent = s.isHost ? 'Everyone\'s waiting on you.' : 'Waiting for the host to resume.';
    if (!$('sheet').classList.contains('hidden')) refreshSheet();
    renderTimers();
  }

  /* Lobby */
  function renderLobby(s) {
    show('scrLobby');
    const you = s.you;
    $('lobbyAvatar').innerHTML = av(you, 140);
    const online = s.players.filter((p) => p.connected).length;
    if (s.isHost) {
      $('lobbyTitle').textContent = 'You\'re the host!';
      $('lobbyText').textContent = online >= 2 ? 'Check the settings, then start when everyone\'s in.' : 'Waiting for others to join. You can start a practice game on your own.';
      $('startBtn').classList.remove('hidden');
      $('startBtn').textContent = online >= 2 ? 'Start game' : 'Start practice game';
    } else {
      const h = s.players.find((p) => p.host);
      $('lobbyTitle').textContent = 'You\'re in, ' + you.name + '!';
      $('lobbyText').textContent = 'Look at the TV. Waiting for ' + (h ? h.name : 'the host') + ' to start…';
      $('startBtn').classList.add('hidden');
    }
    $('settingsBtn').classList.toggle('hidden', !s.isHost);
    const ms = s.myStats;
    $('myStats').classList.toggle('hidden', !ms);
    if (ms) $('myStats').innerHTML = '<b>Your record on this TV</b><span>🎮 ' + ms.games + ' games</span><span>🏆 ' + ms.wins + ' wins</span><span>⭐ best ' + ms.best + '</span><span>✅ ' + ms.guesses + ' guesses</span>';
    $('hostExtras').classList.toggle('hidden', !s.isHost);
    $('hofBtn').textContent = s.hofOpen ? '✕ Close Hall of Fame' : '🏆 Hall of Fame (' + (s.hofCount || 0) + ')';
    $('boardBtn').textContent = s.boardOpen ? '✕ Close leaderboard' : '📊 Leaderboard';
    const u = s.update;
    $('updateBtn').classList.toggle('hidden', !(u && u.ready));
    if (u && u.ready) $('updateBtn').textContent = '⬆️ Update the TV app to build ' + u.available;
    const st = s.settings;
    $('lobbySettings').innerHTML = '<span>🎮 ' + esc(s.modeName) + '</span>' + (st.mode === 'classic' ? '<span>' + st.rounds + ' round' + (st.rounds > 1 ? 's' : '') + (st.speedRound ? ' + ⚡' : '') + '</span><span>' + esc(s.labels.timing) + '</span><span>' +
      esc(s.labels.wordMode) + (st.wordMode !== 'bank' ? ' · ' + st.wordsEach + ' each' : '') + '</span>' : '') +
      (st.adult ? '<span class="adult-chip">🔞 Adult mode</span>' : '');
    const canManage = s.isHost && s.players.length > 1;
    $('lobbyHint').classList.toggle('hidden', !canManage);
    $('lobbyPlayers').innerHTML = s.players.map((p) =>
      '<div class="chip' + (p.connected ? '' : ' off') + (canManage && p.pid !== you.pid ? ' tappable' : '') + '" data-pid="' + p.pid + '">' +
      av(p, 30) + esc(p.name) + (p.host ? ' 👑' : '') + '</div>').join('');
  }

  /* Writing */
  let writeDraftLoaded = false, writeDraft = [], writeTimer = null;
  function renderWriting(s) {
    show('scrWrite');
    const n = s.wordsEach;
    if (!writeDraftLoaded || writeDraft.length !== n) {
      writeDraftLoaded = true;
      const mine = s.myWords || [];
      writeDraft = Array.from({ length: n }, (_, i) => mine[i] ? { text: mine[i].text, diff: mine[i].diff } : (writeDraft[i] || { text: '', diff: ['easy', 'medium', 'hard', 'medium', 'easy', 'hard'][i] }));
      buildWriteList();
    }
    $('writeIntro').textContent = s.drawOwn
      ? 'Write ' + n + ' words or phrases that YOU will draw for the others to guess, and say how hard each one is. Stuck? Tap 🎲 for an idea.'
      : 'Write ' + n + ' words or phrases for the others to draw, and say how hard each one is. Stuck? Tap 🎲 for an idea.';
    const done = !!s.myWordsDone;
    $('writeList').classList.toggle('hidden', done);
    $('writeDoneBtn').classList.toggle('hidden', done);
    $('writeWaiting').classList.toggle('hidden', !done);
    if (done) showWriteError('');
    const online = s.players.filter((p) => p.connected);
    const ready = online.filter((p) => p.wordsDone).length;
    $('writeProgress').textContent = ready + ' of ' + online.length + ' players ready. Look at the TV!';
    $('writeStartBtn').classList.toggle('hidden', !s.isHost || ready === online.length);
  }
  function buildWriteList() {
    $('writeList').innerHTML = writeDraft.map((w, i) =>
      '<div class="write-row" data-i="' + i + '"><span class="num">' + (i + 1) + '</span>' +
      '<div class="wi-wrap"><input class="word-input" maxlength="30" value="' + esc(w.text) + '" placeholder="Word or phrase" autocomplete="off" autocapitalize="none" spellcheck="true" enterkeyhint="next">' +
      '<button class="dice" data-row="' + i + '" aria-label="Suggest a word">🎲</button></div>' +
      '<div class="diff-pick">' + ['easy', 'medium', 'hard'].map((d) =>
        '<button class="dp ' + d + (w.diff === d ? ' sel' : '') + '" data-d="' + d + '">' + DIFF_LABEL[d] + '</button>').join('') + '</div></div>').join('');
  }
  function saveDraftSoon() {
    clearTimeout(writeTimer);
    writeTimer = setTimeout(() => send({ t: 'words', list: writeDraft, done: false }), 700);
  }
  $('writeList').addEventListener('input', (e) => {
    const row = e.target.closest('.write-row');
    if (!row) return;
    writeDraft[+row.dataset.i].text = e.target.value;
    saveDraftSoon();
  });
  $('writeList').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const inputs = Array.from(document.querySelectorAll('.word-input'));
    const i = inputs.indexOf(e.target);
    if (i >= 0 && i < inputs.length - 1) inputs[i + 1].focus(); else e.target.blur();
  });
  $('writeList').addEventListener('click', (e) => {
    const dice = e.target.closest('.dice');
    if (dice) {
      const i = +dice.dataset.row;
      send({ t: 'suggest', row: i, diff: writeDraft[i].diff });
      dice.classList.remove('roll'); void dice.offsetWidth; dice.classList.add('roll');
      buzz(15);
      return;
    }
    const b = e.target.closest('.dp');
    if (!b) return;
    const row = b.closest('.write-row');
    writeDraft[+row.dataset.i].diff = b.dataset.d;
    row.querySelectorAll('.dp').forEach((x) => x.classList.toggle('sel', x === b));
    saveDraftSoon();
  });
  $('writeDoneBtn').addEventListener('click', () => {
    const filled = writeDraft.filter((w) => w.text.trim());
    if (filled.length < writeDraft.length) { showWriteError('Fill in all ' + writeDraft.length + ' words first.'); return; }
    clearTimeout(writeTimer);
    showWriteError('');
    send({ t: 'words', list: writeDraft, done: true });
    buzz(30);
  });
  $('writeEditBtn').addEventListener('click', () => { send({ t: 'words', list: writeDraft, done: false }); });
  $('writeStartBtn').addEventListener('click', () => {
    if (confirm('Start now? Anyone still writing will only use the words they\'ve typed so far.')) send({ t: 'startRounds' });
  });
  function showWriteError(msg) { const el = $('writeError'); el.textContent = msg; el.classList.toggle('hidden', !msg); }

  /* Word choice */
  let pickKey = '';
  function renderPick(s) {
    show('scrPick');
    const key = s.turnId + JSON.stringify(s.choices || []);
    if (key === pickKey) return;
    pickKey = key;
    $('pickSub').textContent = s.mult > 1 ? 'Round ' + s.round + ': points are ×' + s.mult + ' this round!' : 'Harder words score more if someone guesses them.';
    $('pickCards').innerHTML = (s.choices || []).map((c, i) =>
      '<button class="pick-card ' + c.diff + '" data-id="' + esc(c.id) + '" style="animation-delay:' + (i * 0.08) + 's">' +
      '<span class="pc-diff">' + DIFF_LABEL[c.diff] + '</span><span class="pc-word">' + esc(c.text) + '</span><span class="pc-pts">up to ' + c.pts + ' pts</span></button>').join('');
  }
  $('pickCards').addEventListener('click', (e) => {
    const b = e.target.closest('.pick-card');
    if (!b) return;
    document.querySelectorAll('.pick-card').forEach((x) => { x.disabled = true; x.classList.toggle('chosen', x === b); });
    send({ t: 'choose', id: b.dataset.id });
    buzz(40);
  });

  /* Drawing */
  function renderDraw(s) {
    show('scrDraw');
    $('skipBtn').classList.remove('hidden'); $('doneDrawBtn').classList.add('hidden');
    $('scrDraw').classList.toggle('locked', !!s.paused);
    $('drawPrompt').innerHTML = s.word ? 'Draw: <b>' + esc(s.word) + '</b>' : 'Draw anything!';
    $('drawPrompt').classList.toggle('wrap', !!s.word && s.word.length > 14);
    const dc = $('drawCount');
    dc.classList.toggle('hidden', !s.guessersCount);
    dc.classList.toggle('some', !!s.guessedCount);
    dc.textContent = s.guessedCount + '/' + s.guessersCount + ' ✓';
  }

  /* Waiting, guessing, between turns */
  let myGuesses = [];
  let lastFirst = null;
  let introUi = { turnId: null, stage: null, num: null, spinAt: 0, spinIdx: 0 };
  function renderWait(s) {
    show('scrWait');
    if ($('modeHost')) $('modeHost').innerHTML = '';
    $('skipBtn').classList.remove('hidden'); $('doneDrawBtn').classList.add('hidden');
    const you = s.you, d = s.drawer;
    const guessing = s.phase === 'drawing' && !s.isDrawer && !s.isAuthor;
    let title = '', text = '', who = d || you, big = '';
    $('waitRound').classList.toggle('hidden', !(s.phase === 'drawing' || s.phase === 'roundIntro'));
    $('waitRound').textContent = 'Round ' + s.round + '/' + s.rounds + (s.mult > 1 ? ' · ×' + s.mult : '');

    if (s.phase === 'roundIntro') {
      title = s.round === s.rounds && s.rounds > 1 ? 'Final round!' : 'Round ' + s.round;
      text = (s.mult === 1 ? 'Normal points' : s.mult === 2 ? 'Double points!' : 'Triple points!') + ' · ' + s.drawSecs + ' seconds to draw';
      who = you;
    } else if (s.phase === 'pick') {
      title = (d ? d.name : 'Someone') + ' is choosing a word';
      text = 'Get ready to guess!';
    } else if (s.phase === 'countdown') {
      if (s.isDrawer) { title = 'Get ready to draw!'; big = s.word || ''; text = 'Your canvas opens on GO!'; }
      else if (s.isAuthor) { title = 'It\'s your word!'; big = s.word || ''; text = 'You can\'t guess this one. Watch the fun!'; }
      else { title = (d ? d.name : 'Someone') + ' is about to draw'; text = 'Type your guesses as fast as you can.'; }
    } else if (s.phase === 'drawing') {
      if (s.isAuthor) { title = 'This is your word!'; big = s.word || ''; text = 'Sit back and watch. You get a bonus if someone guesses it.'; }
      else if (s.myPts != null) { title = ''; text = ''; }
      else { title = ''; text = ''; who = null; }
    } else if (s.phase === 'reveal') {
      title = { time: 'Time\'s up!', allGuessed: 'Everyone got it!', skipped: 'Turn skipped', hostSkipped: 'Turn skipped', drawerLeft: 'The drawer dropped out' }[s.endReason] || 'Turn over';
      if (s.nextDrawer) { who = s.nextDrawer; text = s.nextDrawer.pid === you.pid ? 'You\'re up next. Get ready to draw!' : 'Next up: ' + s.nextDrawer.name; }
      else { text = 'That\'s the end of the round.'; who = you; }
    }

    const intro = s.phase === 'intro';
    if (!intro) {
      $('waitAvatar').classList.remove('spin');
      $('waitAvatar').classList.toggle('hidden', !who || guessing);
      if (who) $('waitAvatar').innerHTML = av(who, s.phase === 'reveal' ? 90 : 140);
      $('waitTitle').textContent = title;
      $('waitText').textContent = text;
      $('countBig').classList.toggle('hidden', s.phase !== 'countdown');
      $('waitTitle').classList.toggle('hidden', !title);
      $('waitText').classList.toggle('hidden', !text);
    }
    $('bigWord').classList.toggle('hidden', !big);
    $('bigWord').textContent = big;
    $('waitTimer').classList.toggle('hidden', !(s.phase === 'drawing' || s.phase === 'pick'));

    // Guess box
    $('guessArea').classList.toggle('hidden', !guessing || s.myPts != null);
    if (guessing || (s.phase === 'drawing' && s.myPts != null)) renderBlanks(s.blanks || []);
    $('guessInput').disabled = !!s.paused;

    // Got it
    const got = s.phase === 'drawing' && s.myPts != null;
    $('gotIt').classList.toggle('hidden', !got);
    if (got) $('gotIt').innerHTML = '<div class="gi-tick">✓</div><div class="gi-title">' + (lastFirst === s.turnId ? 'You got it first! 🥇' : 'You got it!') + '</div><div class="gi-pts">+' + s.myPts + ' points</div>' +
      (s.streak >= 2 ? '<div class="gi-streak">🔥 ' + s.streak + ' in a row!</div>' : '') + '<div class="soft">Send some love to the artist 👇</div>';

    // End-of-turn reveal
    const rv = s.phase === 'reveal' && s.reveal && s.reveal.word;
    $('revealBox').classList.toggle('hidden', !rv);
    if (rv) {
      const mine = (s.reveal.gains || []).filter((g) => g.pid === you.pid).reduce((a, g) => a + g.pts, 0);
      $('revealBox').innerHTML = '<div class="rv-label">The word was</div><div class="rv-word">' + esc(s.reveal.word) + '</div>' +
        (s.reveal.author ? '<div class="rv-author">Word by ' + esc(s.reveal.author) + '</div>' : '') +
        '<div class="rv-mine' + (mine ? ' plus' : '') + '">' + (mine ? '+' + mine + ' points for you!' : 'No points this time') + '</div>';
    }

    const canReact = (s.phase === 'drawing' || s.phase === 'reveal') && !s.isDrawer && (s.phase === 'reveal' || s.isAuthor || s.myPts != null);
    $('reactBar').classList.toggle('hidden', !canReact);
    const heart = $('reactBar').querySelector('[data-i="0"]');
    if (heart) heart.classList.toggle('loved', !!s.loved);
    updateIntro();
  }

  function renderBlanks(b) {
    $('blanks').innerHTML = b.map((c) => c === ' ' ? '<i class="gap"></i>' : '<i' + (c !== '_' ? ' class="shown"' : '') + '>' + esc(c === '_' ? '' : c) + '</i>').join('');
  }

  // Intro: flick through faces while the TV roulette spins, then reveal who's drawing.
  function updateIntro() {
    const s = state;
    if (!s || s.phase !== 'intro' || !s.intro || current !== 'scrWait' || editMode) return;
    if (introUi.turnId !== s.turnId) introUi = { turnId: s.turnId, stage: null, num: null, spinAt: 0, spinIdx: 0 };
    const i = s.intro, elapsed = i.total - remaining();
    const stage = elapsed < i.lead + i.roulette ? 'spin' : 'reveal';
    const d = s.drawer || s.you;
    $('waitAvatar').classList.remove('hidden');
    $('countBig').classList.add('hidden');
    if (stage === 'spin') {
      const now = performance.now();
      if (now - introUi.spinAt > 140) {
        introUi.spinAt = now;
        const ring = s.players.filter((p) => p.connected);
        const p = ring[introUi.spinIdx++ % Math.max(1, ring.length)] || d;
        $('waitAvatar').innerHTML = av(p, 140);
      }
      if (introUi.stage !== 'spin') {
        $('waitAvatar').classList.add('spin');
        $('waitTitle').textContent = 'Who\'s drawing next?';
        $('waitText').textContent = 'Eyes on the TV!';
        $('waitTitle').classList.remove('hidden'); $('waitText').classList.remove('hidden');
      }
    } else if (introUi.stage !== 'reveal') {
      $('waitAvatar').classList.remove('spin');
      $('waitAvatar').innerHTML = av(d, 140);
      if (s.isDrawer) { $('waitTitle').textContent = 'You\'re drawing!'; $('waitText').textContent = 'Pick your word in a moment…'; buzz([80, 60, 80]); }
      else { $('waitTitle').textContent = d.name + ' is drawing!'; $('waitText').textContent = 'Get ready to guess!'; }
      $('waitTitle').classList.remove('hidden'); $('waitText').classList.remove('hidden');
    }
    introUi.stage = stage;
  }
  setInterval(updateIntro, 80);

  function updateCountdown() {
    const s = state;
    if (!s || s.phase !== 'countdown' || current !== 'scrWait') return;
    const elapsed = s.phaseTotal - remaining();
    const n = 3 - Math.floor(elapsed / (s.phaseTotal / 4));
    const label = n >= 1 ? String(n) : 'GO!';
    const el = $('countBig');
    if (el.textContent !== label) {
      el.textContent = label;
      el.classList.remove('hidden', 'pop'); void el.offsetWidth; el.classList.add('pop');
      if (s.isDrawer) buzz(label === 'GO!' ? 120 : 25);
    }
  }
  setInterval(updateCountdown, 80);

  /* Guessing */
  $('guessForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('guessInput').value.trim();
    if (!text || !state || state.phase !== 'drawing') return;
    send({ t: 'guess', text });
    $('guessInput').value = '';
    $('guessInput').focus();
  });
  function onGuessResult(m) {
    if (m.ok) { buzz([40, 30, 120]); guessFeedback('', ''); if (m.first && state) lastFirst = state.turnId; return; }
    if (m.close) { guessFeedback('So close! 🔥 "' + m.text + '" is nearly right', 'close'); buzz([20, 30, 20]); addMyGuess(m.text, true); return; }
    addMyGuess(m.text, false);
    guessFeedback('Nope, keep guessing!', 'wrong');
  }
  let fbTimer = null;
  function guessFeedback(text, cls) {
    const el = $('guessFeedback');
    el.textContent = text;
    el.className = 'guess-feedback ' + (cls || '');
    if (text) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
    clearTimeout(fbTimer);
    if (text) fbTimer = setTimeout(() => { el.textContent = ''; el.className = 'guess-feedback'; }, cls === 'close' ? 4000 : 1600);
  }
  function addMyGuess(text, close) {
    myGuesses.unshift({ text, close });
    myGuesses = myGuesses.slice(0, 8);
    $('myGuesses').innerHTML = myGuesses.map((g) => '<span class="mg' + (g.close ? ' close' : '') + '">' + esc(g.text) + '</span>').join('');
  }

  /* Final */
  let finalKey = '';
  function renderFinal(s) {
    show('scrFinal');
    const f = s.final;
    if (!f) return;
    const scoreOf = (pid) => { const p = s.players.find((q) => q.pid === pid); return p ? p.score : 0; };
    const pos = 1 + f.standings.filter((pid) => scoreOf(pid) > s.you.score).length;
    const tiedTop = pos === 1 && f.standings.filter((pid) => scoreOf(pid) === s.you.score).length > 1;
    const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
    const key = JSON.stringify(f) + s.isHost;
    if (key !== finalKey) {
      finalKey = key;
      const byPid = (pid) => s.players.find((p) => p.pid === pid);
      $('finalAvatar').innerHTML = av(s.you, 130);
      $('finalTitle').textContent = tiedTop ? 'Tied for first! 🏆' : pos === 1 ? 'You won! 🏆' : 'You came ' + ord(pos) + '!';
      $('finalText').textContent = s.you.score + ' points';
      $('finalBest').classList.toggle('hidden', !s.newBest);
      if (pos === 1) buzz([100, 60, 100, 60, 300]);
      $('finalList').innerHTML = f.standings.map((pid, i) => {
        const p = byPid(pid);
        return p ? '<div class="fl' + (pid === s.you.pid ? ' me' : '') + '"><span class="pos">' + (1 + f.standings.filter((q) => scoreOf(q) > p.score).length) + '</span>' + av(p, 32) + '<span class="nm">' + esc(p.name) + '</span><b>' + p.score + '</b></div>' : '';
      }).join('');
      $('finalAwards').innerHTML = f.awards.map((a) => {
        const p = byPid(a.pid);
        return p ? '<div class="aw"><b>' + esc(a.title) + '</b> ' + esc(p.name) + '</div>' : '';
      }).join('');
    }
    $('playAgainBtn').classList.toggle('hidden', !s.isHost);
    $('toLobbyBtn').classList.toggle('hidden', !s.isHost);
    $('galleryBtn').classList.toggle('hidden', !s.isHost || !s.galleryCount);
    $('galleryBtn').textContent = s.galleryOpen ? '🏆 Back to the scores' : '🖼️ Show the gallery';
    $('galleryCtl').classList.toggle('hidden', !s.isHost || !s.galleryOpen);
    $('saveBtn').classList.toggle('hidden', !s.myDrawings);
    $('saveBtn').textContent = s.myDrawings === 1 ? '💾 Save my drawing' : '💾 Save my ' + (s.myDrawings || 0) + ' drawings';
  }
  $('galleryBtn').addEventListener('click', () => send({ t: state && state.galleryOpen ? 'closeGallery' : 'showGallery' }));
  $('galPrev').addEventListener('click', () => send({ t: 'galleryStep', d: -1 }));
  $('galNext').addEventListener('click', () => send({ t: 'galleryStep', d: 1 }));
  $('saveBtn').addEventListener('click', () => { send({ t: 'galleryData' }); $('saveBtn').textContent = 'Getting your drawings…'; });

  // Render each of your drawings to a picture you can keep.
  function showMyDrawings(items) {
    const mine = items.filter((g) => state && g.artistPid === state.you.pid);
    if (!mine.length) return;
    let h = '<h2 class="sheet-h">Your drawings</h2><p class="sheet-note">Tap Save, or press and hold a picture to save it to your phone.</p><div class="my-drawings">';
    mine.forEach((g, i) => {
      const c = document.createElement('canvas');
      const surf = new DN.Surface(c);
      surf.setOps(g.ops);
      surf.setPixelSize(800, 1000);
      const url = c.toDataURL('image/png');
      const name = 'doodle-night-' + g.word.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.png';
      h += '<div class="md"><img src="' + url + '" alt="' + esc(g.word) + '"><div class="md-word">' + esc(g.word) + '</div><a class="md-save" download="' + name + '" href="' + url + '">Save</a></div>';
    });
    h += '</div><button class="sheet-btn close" data-a="close">Close</button>';
    sheetMode = 'drawings';
    $('sheetCard').innerHTML = h;
    $('sheet').classList.remove('hidden');
    render();
  }
  $('playAgainBtn').addEventListener('click', () => send({ t: 'playAgain' }));
  $('toLobbyBtn').addEventListener('click', () => send({ t: 'toLobby' }));

  /* ---------------- Telephone + Fake Out ---------------- */
  let task = null, taskKey = '';
  const taskSurface = new DN.Surface($('taskView'));
  function onTask(m) {
    const fresh = m.key !== taskKey;
    task = m;
    if (fresh) {
      taskKey = m.key;
      showTaskError('');
      if (m.type === 'draw') { pad.setOps([]); endActiveStroke(); }
      if (m.type === 'write' || m.type === 'guess' || m.type === 'lie') $('taskInput').value = '';
    }
    render();
  }
  function localDraw() { return !!state && (state.phase === 'tDraw' || state.phase === 'fDraw') && !!task && task.type === 'draw'; }
  function renderTask(s) {
    if (!task || !s.hasTask || task.type === 'wait') return renderModeWait(s);
    if (task.type === 'draw') {
      show('scrDraw');
      $('drawPrompt').innerHTML = 'Draw: <b>' + esc(task.text || '') + '</b>';
      $('drawPrompt').classList.add('wrap');
      $('skipBtn').classList.add('hidden');
      $('doneDrawBtn').classList.toggle('hidden', !!s.submitted);
      $('drawCount').classList.add('hidden');
      $('scrDraw').classList.toggle('locked', !!s.submitted || !!s.paused);
      if (s.submitted) $('drawPrompt').innerHTML = '✓ Sent! Waiting for the others…';
      return;
    }
    show('scrTask');
    $('taskTitle').textContent = task.title || '';
    $('taskHint').textContent = task.hint || (task.type === 'guess' ? 'Describe it in a few words.' : '');
    $('taskHint').classList.toggle('hidden', !$('taskHint').textContent);
    $('taskDice').classList.toggle('hidden', task.type !== 'write');
    const view = $('taskView');
    const needView = task.type === 'guess' || task.type === 'lie';
    view.classList.toggle('hidden', !needView);
    if (needView && view.dataset.k !== taskKey) {
      view.dataset.k = taskKey;
      requestAnimationFrame(() => {
        const w = Math.min(view.parentElement.clientWidth - 40, 300);
        view.style.width = w + 'px'; view.style.height = (w * 1.25) + 'px';
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        taskSurface.setPixelSize(w * dpr, w * 1.25 * dpr);
        taskSurface.setOps(task.ops || []);
      });
    }
    $('taskInput').placeholder = task.type === 'write' ? 'e.g. a cat on a skateboard' : task.type === 'lie' ? 'Your fake title…' : 'I think it\'s…';
    $('taskForm').classList.toggle('hidden', !!s.submitted);
    $('taskSent').classList.toggle('hidden', !s.submitted);
  }
  function showTaskError(msg) { const el = $('taskError'); el.textContent = msg || ''; el.classList.toggle('hidden', !msg); if (msg) buzz([30, 40, 30]); }
  let taskDraftTimer = null;
  $('taskInput').addEventListener('input', () => {
    clearTimeout(taskDraftTimer);
    taskDraftTimer = setTimeout(() => send({ t: 'mText', text: $('taskInput').value, done: false }), 600);
  });
  function sendTaskText() {
    const text = $('taskInput').value.trim();
    if (!text) { showTaskError('Type something first!'); return; }
    showTaskError('');
    send({ t: 'mText', text, done: true });
    $('taskInput').blur();
    buzz(30);
  }
  $('taskSend').addEventListener('click', sendTaskText);
  $('taskInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendTaskText(); } });
  $('taskDice').addEventListener('click', () => {
    const ideas = ['a cat on a skateboard', 'a pirate eating spaghetti', 'a snowman at the beach', 'a dog in a tuxedo', 'a dragon at the dentist', 'grandma doing karate', 'a ghost on a rollercoaster', 'a shark in a bath', 'an alien buying chips', 'a penguin on holiday', 'a robot walking a dog', 'a cow jumping over the moon', 'a wizard stuck in traffic', 'a bear eating a picnic', 'a giraffe in a lift', 'a tortoise winning a race', 'a sheep at a disco', 'a king on a bouncy castle', 'a burger with sunglasses', 'a monkey playing drums'];
    $('taskInput').value = ideas[Math.floor(Math.random() * ideas.length)];
    send({ t: 'mText', text: $('taskInput').value, done: false });
    const d = $('taskDice'); d.classList.remove('roll'); void d.offsetWidth; d.classList.add('roll');
  });
  // Local drawing (Telephone / Fake Out): nothing streams live, the drawing is sent as drafts and on Done.
  let drawDraftTimer = null;
  function saveDrawingSoon() {
    clearTimeout(drawDraftTimer);
    drawDraftTimer = setTimeout(() => { if (localDraw()) send({ t: 'mOps', ops: pad.ops.filter((o) => !(o.k === 's' && pad.live[o.id])), done: false }); }, 1200);
  }
  $('doneDrawBtn').addEventListener('click', () => {
    if (!localDraw()) return;
    if (!pad.ops.length && !confirm('Send a blank drawing?')) return;
    endActiveStroke();
    send({ t: 'mOps', ops: pad.ops, done: true });
    buzz(30);
  });

  function renderVote(s) {
    const f = s.fake;
    if (!f || f.isArtist || !f.options) return renderModeWait(s);
    show('scrVote');
    const key = taskKey + JSON.stringify(f.options) + f.myVote;
    if ($('voteList').dataset.k === key) return;
    $('voteList').dataset.k = key;
    $('voteList').innerHTML = f.options.map((t, i) =>
      '<button class="vote-opt' + (f.myVote === i ? ' sel' : '') + '" data-i="' + i + '"' + (i === f.mine || f.myVote != null ? ' disabled' : '') + '><span class="n">' + (i + 1) + '</span><span>' + esc(t) + (i === f.mine ? ' <small>(yours)</small>' : '') + '</span></button>').join('') +
      (f.myVote != null ? '<p class="soft">✓ Vote in! Waiting for the others…</p>' : '');
  }
  $('voteList').addEventListener('click', (e) => {
    const b = e.target.closest('.vote-opt');
    if (!b || b.disabled) return;
    send({ t: 'mVote', i: +b.dataset.i });
    buzz(30);
  });

  // Watching screens: Telephone reveal, Fake Out results, and anyone sitting a step out.
  function renderModeWait(s) {
    show('scrWait');
    ['guessArea', 'gotIt', 'revealBox', 'countBig', 'bigWord', 'waitTimer'].forEach((id) => $(id).classList.add('hidden'));
    $('waitRound').classList.add('hidden');
    $('waitAvatar').classList.remove('hidden', 'spin');
    $('waitTitle').classList.remove('hidden'); $('waitText').classList.remove('hidden');
    let title = '', text = '', who = s.you;
    const f = s.fake;
    if (s.phase === 'tReveal') {
      title = s.telDone ? 'That\'s every chain!' : 'The big reveal!';
      text = s.telDone ? (s.isHost ? 'Play again or head back to the lobby.' : 'Waiting for the host…') : 'Watch the TV! Send ❤️ to drawings you love.' + (s.isHost ? ' Tap Next to skip ahead.' : '');
    } else if (s.phase === 'fResult' && f && f.result) {
      if (f.result.real) { title = 'The real title: "' + f.result.text + '"'; text = f.isArtist ? 'That was your drawing!' : 'Did you find it?'; }
      else { title = '"' + f.result.text + '" was fake!'; text = f.result.fooledMe ? 'You fell for ' + (f.result.by || 'someone') + '\'s lie! 😂' : 'A fake by ' + (f.result.by || 'someone') + '.'; }
    } else if (f && f.isArtist && (s.phase === 'fLie' || s.phase === 'fVote')) {
      title = 'This is your drawing!'; text = s.phase === 'fLie' ? 'The others are writing fake titles for it. Shh!' : 'Watch them vote…';
    } else {
      title = 'Sit tight'; text = 'You\'re watching this step. Look at the TV!';
    }
    $('waitAvatar').innerHTML = av(who, 120);
    $('waitTitle').textContent = title;
    $('waitText').textContent = text;
    const canReact = s.phase === 'tReveal' || s.phase === 'fResult' || (f && !f.isArtist && s.phase === 'fVote');
    $('reactBar').classList.toggle('hidden', !canReact);
    const heart = $('reactBar').querySelector('[data-i="0"]');
    if (heart) heart.classList.toggle('loved', !!s.loved);
    $('galleryCtl').classList.add('hidden');
    let extra = $('modeHost');
    if (!extra) {
      extra = document.createElement('div'); extra.id = 'modeHost'; extra.className = 'mode-host';
      $('waitScroll').appendChild(extra);
      extra.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) send({ t: b.dataset.a }); });
    }
    extra.innerHTML = s.isHost && s.phase === 'tReveal' ? (s.telDone ? '<button class="big-btn" data-a="playAgain">Play again</button><button class="small-btn" data-a="toLobby">Back to lobby</button>' : '<button class="big-btn alt" data-a="mNext">⏭ Next</button>') : '';
  }

  /* Timers */
  function renderTimers() {
    if (!state) return;
    const secs = Math.ceil(remaining() / 1000);
    const low = secs <= 10 && state.phase === 'drawing';
    [$('drawTimer'), $('waitTimer'), $('pickTimer'), $('taskTimer'), $('voteTimer')].forEach((el) => { el.textContent = secs; el.classList.toggle('low', low || (state.phase === 'pick' && secs <= 3)); });
  }
  setInterval(renderTimers, 250);

  $('startBtn').addEventListener('click', () => send({ t: 'start' }));
  $('resumeBtn').addEventListener('click', () => send({ t: 'resume' }));
  $('skipBtn').addEventListener('click', () => { if (confirm('Skip your turn?')) send({ t: 'skipTurn' }); });
  $('editBtn').addEventListener('click', startEdit);
  $('settingsBtn').addEventListener('click', openSettings);
  $('hofBtn').addEventListener('click', () => send({ t: state && state.hofOpen ? 'closeHof' : 'showHof' }));
  $('boardBtn').addEventListener('click', () => send({ t: state && state.boardOpen ? 'closeBoard' : 'showBoard' }));
  $('updateBtn').addEventListener('click', () => {
    if (confirm('Update the TV app now? It closes and restarts, so everyone will need to rejoin.')) send({ t: 'updateApp' });
  });
  $('lobbyPlayers').addEventListener('click', (e) => {
    const c = e.target.closest('.chip.tappable');
    if (c) openPlayerSheet(+c.dataset.pid);
  });

  /* ---------------- Lobby emotes ---------------- */
  $('emoteBar').innerHTML = DN.EMOTES.map((e, i) => '<button class="emote-btn" data-i="' + i + '">' + e + '</button>').join('');
  $('emoteBar').addEventListener('click', (e) => {
    const b = e.target.closest('.emote-btn');
    if (!b) return;
    send({ t: 'emote', i: +b.dataset.i });
    buzz(12);
    b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    const pv = $('lobbyAvatar'); pv.classList.remove('hop'); void pv.offsetWidth; pv.classList.add('hop');
  });

  /* ---------------- Reactions ---------------- */
  $('reactBar').innerHTML = DN.REACTIONS.map((e, i) => '<button class="react-btn" data-i="' + i + '">' + e + '</button>').join('');
  $('reactBar').addEventListener('click', (e) => {
    const b = e.target.closest('.react-btn');
    if (!b) return;
    const i = +b.dataset.i;
    send({ t: 'react', i });
    buzz(12);
    b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    const r = b.getBoundingClientRect();
    const f = document.createElement('div');
    f.className = 'flying';
    f.textContent = DN.REACTIONS[i];
    f.style.left = (r.left + r.width / 2 - 23) + 'px';
    f.style.top = (r.top - 10) + 'px';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 950);
  });

  /* ---------------- Sheets: menu, player actions, settings ---------------- */
  let sheetMode = null, sheetPid = null;
  function refreshSheet() {
    if (sheetMode === 'menu') openSheet();
    else if (sheetMode === 'player') { if (!state.isHost || !state.players.some((q) => q.pid === sheetPid)) closeSheet(); }
    else if (sheetMode === 'settings') { if (!state.isHost || state.phase !== 'lobby') closeSheet(); else openSettings(); }
    else if (sheetMode === 'drawings' && state.phase !== 'final') closeSheet();
  }
  function openSheet() {
    if (!state) return;
    sheetMode = 'menu';
    const s = state;
    let h = '';
    if ((s.phase === 'drawing' || s.phase === 'pick') && s.isDrawer) h += '<button class="sheet-btn" data-a="skipTurn">Skip my turn</button>';
    if (s.isHost) {
      h += '<div class="sheet-title">Host controls</div>';
      if (s.phase === 'lobby') h += '<button class="sheet-btn" data-a="settings">⚙️ Game settings</button>';
      if (['lobby', 'writing', 'final'].indexOf(s.phase) < 0) {
        h += s.paused ? '<button class="sheet-btn" data-a="resume">Resume game</button>' : '<button class="sheet-btn" data-a="pause">Pause game</button>';
        if (['intro', 'pick', 'countdown', 'drawing'].indexOf(s.phase) >= 0 && !s.isDrawer) h += '<button class="sheet-btn" data-a="skipDrawer">Skip ' + esc(s.drawer ? s.drawer.name : 'drawer') + '\'s turn</button>';
      }
      if (s.phase === 'writing') h += '<button class="sheet-btn" data-a="startRounds">Start without waiting</button>';
      if (s.phase === 'tReveal' && !s.telDone) h += '<button class="sheet-btn" data-a="mNext">⏭ Next</button>';
      if (s.phase === 'final' && s.galleryCount) h += '<button class="sheet-btn" data-a="' + (s.galleryOpen ? 'closeGallery' : 'showGallery') + '">' + (s.galleryOpen ? '🏆 Back to the scores' : '🖼️ Show the gallery') + '</button>';
      if (s.phase !== 'lobby') h += '<button class="sheet-btn" data-a="toLobby">End game and go back to lobby</button>';
      if (s.update && (s.phase === 'lobby' || s.phase === 'final')) {
        h += s.update.ready ? '<button class="sheet-btn" data-a="updateApp">⬆️ Update the TV app to build ' + s.update.available + '</button>'
          : '<button class="sheet-btn" data-a="checkUpdate">🔄 Check the TV app for updates (build ' + s.update.current + ')</button>';
      }
      h += '<button class="sheet-btn" data-a="music">🎵 TV music: ' + LEVELS[s.music] + '</button>';
      h += '<button class="sheet-btn" data-a="musicStyle">🎶 Music style: ' + ({ party: 'Party', chill: 'Chill', arcade: 'Arcade', funky: 'Funky', shuffle: 'Shuffle' }[s.musicStyle] || 'Party') + '</button>';
      h += '<button class="sheet-btn" data-a="sfx">🔊 TV sound effects: ' + LEVELS[s.sfx] + '</button>';
      const others = s.players.filter((p) => p.pid !== s.you.pid);
      if (others.length) {
        h += '<div class="sheet-title">Players</div>';
        h += others.map((p) => '<div class="prow">' + av(p, 36) + '<span class="nm">' + esc(p.name) + (p.connected ? '' : ' (offline)') + '</span>' +
          '<button data-a="makeHost" data-pid="' + p.pid + '">Make host</button><button class="danger" data-a="kick" data-pid="' + p.pid + '">Remove</button></div>').join('');
      }
    }
    h += '<div class="sheet-title">You</div><button class="sheet-btn danger" data-a="leave">Leave game</button>';
    h += '<button class="sheet-btn close" data-a="close">Close</button>';
    $('sheetCard').innerHTML = h;
    $('sheet').classList.remove('hidden');
  }
  function closeSheet() { $('sheet').classList.add('hidden'); sheetMode = null; sheetPid = null; }
  function openPlayerSheet(pid) {
    const p = state && state.players.find((q) => q.pid === pid);
    if (!p || !state.isHost) return;
    sheetMode = 'player'; sheetPid = pid;
    $('sheetCard').innerHTML =
      '<div class="prow" style="background:none">' + av(p, 48) + '<span class="nm" style="font-size:22px">' + esc(p.name) + '</span></div>' +
      '<button class="sheet-btn" data-a="makeHost" data-pid="' + p.pid + '">👑 Make ' + esc(p.name) + ' the host</button>' +
      '<button class="sheet-btn danger" data-a="kick" data-pid="' + p.pid + '">Remove ' + esc(p.name) + '</button>' +
      '<button class="sheet-btn close" data-a="close">Close</button>';
    $('sheet').classList.remove('hidden');
  }

  function seg(key, options, value) {
    return '<div class="seg" data-k="' + key + '">' + options.map((o) =>
      '<button class="' + (String(o[0]) === String(value) ? 'sel' : '') + '" data-v="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>';
  }
  function toggle(key, label, value) {
    return '<button class="tgl' + (value ? ' on' : '') + '" data-k="' + key + '" data-v="' + (!value) + '"><span>' + label + '</span><i></i></button>';
  }
  function openSettings() {
    if (!state || !state.isHost) return;
    sheetMode = 'settings';
    const st = state.settings;
    $('sheetCard').innerHTML =
      '<h2 class="sheet-h">Game settings</h2>' +
      '<div class="sheet-title">Game mode</div>' + seg('mode', [['classic', 'Classic<small>draw & guess</small>'], ['telephone', 'Telephone<small>pass it on</small>'], ['fakeout', 'Fake Out<small>spot the real title</small>']], st.mode) +
      '<p class="sheet-note">' + ({ classic: 'Take turns drawing while everyone types guesses.', telephone: 'Everyone writes a phrase. It\'s passed round: drawn, guessed, drawn again… then the chains are revealed. Best with 4+.', fakeout: 'Everyone draws a weird secret prompt. The others write fake titles, then vote for the real one. Fool people for points! 3+ players.' }[st.mode]) + '</p>' +
      (st.mode === 'classic' ?
        '<div class="sheet-title">Rounds</div>' + seg('rounds', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']], st.rounds) +
        toggle('speedRound', '⚡ Speed round finale: 25s, no hints, ×3', st.speedRound) +
        '<div class="sheet-title">Drawing time</div>' + seg('timing', [['classic', 'Classic<small>75 / 60 / 45s</small>'], ['relaxed', 'Relaxed<small>90s</small>'], ['quick', 'Quick<small>45s</small>']], st.timing) +
        '<div class="sheet-title">Words</div>' + seg('wordMode', [['ours', 'Our words'], ['mix', 'Ours + built-in'], ['bank', 'Built-in only']], st.wordMode) +
        (st.wordMode !== 'bank' ? '<div class="sheet-title">Words each player writes</div>' + seg('wordsEach', [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], st.wordsEach) : '') : '') +
      (st.mode !== 'fakeout' && !st.adult ? '<div class="sheet-title">Built-in word themes <small>(none ticked = everything)</small></div><div class="cats">' +
        Object.keys(CAT_NAMES).map((k) => '<button class="cat' + (st.categories.indexOf(k) >= 0 ? ' sel' : '') + '" data-cat="' + k + '">' + CAT_NAMES[k] + '</button>').join('') + '</div>' : '') +
      '<div class="sheet-title">TV music</div>' + seg('music', LEVELS.map((l, i) => [i, l]), state.music) +
      '<div class="sheet-title">Music style</div>' + seg('musicStyle', [['party', 'Party'], ['chill', 'Chill'], ['arcade', 'Arcade'], ['funky', 'Funky'], ['shuffle', '🔀']], state.musicStyle) +
      '<div class="sheet-title">TV sound effects</div>' + seg('sfx', LEVELS.map((l, i) => [i, l]), state.sfx) +
      '<div class="sheet-title">Options</div>' +
      toggle('hints', '💡 Letter hints as time runs out', st.hints) +
      toggle('showWrong', '💬 Show wrong guesses on the TV', st.showWrong) +
      toggle('authorBonus', '📝 Bonus for the word\'s writer', st.authorBonus) +
      toggle('filter', '🧼 Family-friendly filter', st.filter) +
      toggle('adult', '🔞 Adult mode: rude words, no filter', st.adult) +
      toggle('announcer', '🗣️ Announcer voice on the TV', st.announcer) +
      (st.announcer ? '<div class="sheet-title">Announcer voice <small>(tap to hear it on the TV)</small></div><div class="cats">' +
        VOICE_NAMES.map(([k, n]) => '<button class="cat' + ((st.voice || 'host') === k ? ' sel' : '') + '" data-voice="' + k + '">' + n + '</button>').join('') + '</div>' : '') +
      '<p class="sheet-note">Points go ×2 in round 2 and ×3 from round 3 onwards. With 3 or more players, someone else draws your words. With 2, you each draw your own. Adult mode swaps the built-in words and 🎲 ideas for rude ones.</p>' +
      '<button class="sheet-btn close" data-a="close">Done</button>';
    $('sheet').classList.remove('hidden');
  }

  $('menuBtn').addEventListener('click', openSheet);
  $('sheet').addEventListener('click', (e) => {
    if (e.target === $('sheet')) return closeSheet();
    if (e.target.closest('a.md-save')) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (sheetMode === 'settings' && b.dataset.voice) { send({ t: 'settings', s: { voice: b.dataset.voice } }); buzz(10); return; }
    if (sheetMode === 'settings' && b.dataset.cat) { send({ t: 'settings', s: { toggleCategory: b.dataset.cat } }); buzz(10); return; }
    if (sheetMode === 'settings' && b.closest('[data-k]')) {
      const k = b.closest('[data-k]').dataset.k;
      let v = b.dataset.v;
      if (v === 'true' || v === 'false') v = v === 'true';
      else if (/^\d+$/.test(v)) v = +v;
      if (k === 'music' || k === 'sfx') { const o = { t: 'volume' }; o[k] = v; send(o); buzz(10); return; }
      if (k === 'musicStyle') { send({ t: 'musicStyle', style: v }); buzz(10); return; }
      const s = {}; s[k] = v;
      send({ t: 'settings', s });
      buzz(10);
      return;
    }
    const a = b.dataset.a, pid = +b.dataset.pid;
    if (a === 'close') return closeSheet();
    if (a === 'settings') return openSettings();
    if (a === 'kick') {
      const p = state.players.find((q) => q.pid === pid);
      if (p && confirm('Remove ' + p.name + ' from the game?')) send({ t: 'kick', pid });
      return closeSheet();
    }
    if (a === 'makeHost') {
      const p = state.players.find((q) => q.pid === pid);
      if (p && confirm('Hand the crown to ' + p.name + '? They\'ll control the game.')) send({ t: 'makeHost', pid });
      return closeSheet();
    }
    if (a === 'music') { send({ t: 'volume', music: (state.music + 1) % 4 }); return; }
    if (a === 'musicStyle') { const order = ['party', 'chill', 'arcade', 'funky', 'shuffle']; send({ t: 'musicStyle', style: order[(order.indexOf(state.musicStyle) + 1) % order.length] }); return; }
    if (a === 'sfx') { send({ t: 'volume', sfx: (state.sfx + 1) % 4 }); return; }
    if (a === 'leave') {
      if (!confirm('Leave the game?')) return;
      send({ t: 'leave' });
      gone = 'left'; bound = false; state = null;
      return showGone('You left the game');
    }
    if (a === 'skipTurn' && !confirm('Skip your turn?')) return;
    if (a === 'toLobby' && !confirm('End the game and go back to the lobby?')) return;
    if (a === 'updateApp' && !confirm('Update the TV app now? It closes and restarts, so everyone will need to rejoin.')) return;
    send({ t: a });
    closeSheet();
  });

  /* ---------------- Drawing pad ---------------- */
  const canvas = $('pad');
  const pad = new DN.Surface(canvas);
  let ink = DN.INK_COLOURS[0], size = DN.BRUSH_SIZES[1], tool = 'pen';
  const SHAPES = ['line', 'rect', 'circle'];
  const SHAPE_ICONS = {
    line: '<svg viewBox="0 0 24 24"><path d="M5 19L19 5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
    rect: '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
    circle: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>'
  };
  let shape = 'line';
  const preview = $('padPreview');
  const pctx = preview.getContext('2d');
  let seq = 0, active = null, pending = [];

  function renderTools() {
    $('inkRow').innerHTML = DN.INK_COLOURS.concat(DN.INK_EXTRA).map((c) =>
      '<button class="ink' + (c === ink && tool !== 'eraser' ? ' sel' : '') + (c === '#ffffff' || c === '#c7c7cc' ? ' light' : '') +
      '" data-c="' + c + '" style="background:' + c + '"></button>').join('');
    $('sizeRow').innerHTML = DN.BRUSH_SIZES.map((w, i) =>
      '<button class="size' + (w === size ? ' sel' : '') + '" data-w="' + w + '"><i style="width:' + [8, 15, 26][i] + 'px;height:' + [8, 15, 26][i] + 'px"></i></button>').join('');
    document.querySelectorAll('.tool[data-tool]').forEach((b) => b.classList.toggle('sel', b.dataset.tool === tool));
    $('shapeBtn').innerHTML = SHAPE_ICONS[shape];
  }
  $('inkRow').addEventListener('click', (e) => {
    const b = e.target.closest('.ink'); if (!b) return;
    ink = b.dataset.c; if (tool === 'eraser') tool = 'pen'; renderTools();
  });
  $('sizeRow').addEventListener('click', (e) => {
    const b = e.target.closest('.size'); if (!b) return;
    size = +b.dataset.w; if (tool === 'fill') tool = 'pen'; renderTools();
  });
  document.querySelectorAll('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => {
    // Tapping the shape tool again switches between line, rectangle and circle.
    if (b.dataset.tool === 'shape' && tool === 'shape') shape = SHAPES[(SHAPES.indexOf(shape) + 1) % SHAPES.length];
    tool = b.dataset.tool; renderTools();
  }));
  $('undoBtn').addEventListener('click', () => { if (canDraw()) { pad.undo(); sendStroke({ t: 'u' }); } });
  $('clearBtn').addEventListener('click', () => { if (canDraw() && pad.ops.length && confirm('Clear your whole drawing?')) { pad.clear(); sendStroke({ t: 'c' }); } });
  renderTools();

  function canDraw() {
    if (!state || !bound || state.paused) return false;
    if (localDraw()) return !state.submitted;
    return state.phase === 'drawing' && state.isDrawer;
  }
  // In Classic every stroke streams to the TV; in Telephone/Fake Out drawings stay on the phone until sent.
  function sendStroke(obj) { if (localDraw()) saveDrawingSoon(); else send(obj); }

  function sizePad() {
    if (current !== 'scrDraw') return;
    const wrap = $('canvasWrap');
    const aw = wrap.clientWidth, ah = wrap.clientHeight;
    if (!aw || !ah) return;
    const ratio = DN.CANVAS_W / DN.CANVAS_H;
    const w = Math.floor(Math.min(aw, ah * ratio));
    const h = Math.floor(w / ratio);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    pad.setPixelSize(w * dpr, h * dpr);
    preview.style.width = w + 'px'; preview.style.height = h + 'px';
    preview.style.left = canvas.offsetLeft + 'px'; preview.style.top = canvas.offsetTop + 'px';
    preview.width = Math.round(w * dpr); preview.height = Math.round(h * dpr);
  }
  addEventListener('resize', () => requestAnimationFrame(sizePad));
  addEventListener('orientationchange', () => setTimeout(sizePad, 300));

  function toLogical(e) {
    const r = canvas.getBoundingClientRect();
    return [Math.round((e.clientX - r.left) / r.width * DN.CANVAS_W), Math.round((e.clientY - r.top) / r.height * DN.CANVAS_H)];
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (active || !canDraw()) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const [x, y] = toLogical(e);
    if (tool === 'fill') { pad.fill(x, y, ink); sendStroke({ t: 'f', x, y, c: ink }); return; }
    if (tool === 'shape') { active = { pointer: e.pointerId, shape: true, x0: x, y0: y, x1: x, y1: y }; drawPreview(); return; }
    const id = ++seq;
    const c = tool === 'eraser' ? DN.ERASER : ink;
    pad.startStroke(String(id), c, size, [x, y]);
    sendStroke({ t: 's', id, c, w: size, p: [x, y] });
    active = { pointer: e.pointerId, id, lx: x, ly: y };
    pending = [];
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== active.pointer) return;
    e.preventDefault();
    if (active.shape) { [active.x1, active.y1] = toLogical(e); drawPreview(); return; }
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of (evs.length ? evs : [e])) {
      const [x, y] = toLogical(ev);
      const dx = x - active.lx, dy = y - active.ly;
      if (dx * dx + dy * dy < 4) continue;
      active.lx = x; active.ly = y;
      pad.addPoints(String(active.id), [x, y]);
      pending.push(x, y);
    }
  });
  function flush() { if (active && pending.length) { if (!localDraw()) send({ t: 'p', id: active.id, p: pending }); pending = []; } }
  setInterval(flush, 30);
  // Shape points in drawing units; straight edges get extra points so corners stay sharp when smoothed.
  function shapePoints(a) {
    const out = [];
    const edge = (x0, y0, x1, y1) => {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 8));
      for (let i = 0; i < n; i++) out.push(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n));
    };
    const { x0, y0, x1, y1 } = a;
    if (shape === 'line') { edge(x0, y0, x1, y1); out.push(x1, y1); }
    else if (shape === 'rect') { edge(x0, y0, x1, y0); edge(x1, y0, x1, y1); edge(x1, y1, x0, y1); edge(x0, y1, x0, y0); out.push(x0, y0); }
    else {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2;
      for (let i = 0; i <= 72; i++) { const t = i / 72 * Math.PI * 2; out.push(Math.round(cx + rx * Math.cos(t)), Math.round(cy + ry * Math.sin(t))); }
    }
    return out;
  }
  function drawPreview() {
    pctx.clearRect(0, 0, preview.width, preview.height);
    if (!active || !active.shape) return;
    const pts = shapePoints(active), sc = preview.width / DN.CANVAS_W;
    pctx.save(); pctx.scale(sc, sc);
    pctx.strokeStyle = ink; pctx.lineWidth = size; pctx.lineCap = 'round'; pctx.lineJoin = 'round';
    pctx.globalAlpha = 0.7;
    pctx.beginPath(); pctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) pctx.lineTo(pts[i], pts[i + 1]);
    pctx.stroke(); pctx.restore();
  }
  function finishShape() {
    const a = active;
    active = null;
    pctx.clearRect(0, 0, preview.width, preview.height);
    if (Math.hypot(a.x1 - a.x0, a.y1 - a.y0) < 6 || !canDraw()) return;
    const pts = shapePoints(a);
    const id = ++seq;
    pad.startStroke(String(id), ink, size, pts);
    pad.endStroke(String(id));
    if (localDraw()) saveDrawingSoon(); else { send({ t: 's', id, c: ink, w: size, p: pts }); send({ t: 'e', id }); }
  }

  function endActiveStroke() {
    if (!active) return;
    if (active.shape) { finishShape(); return; }
    flush();
    pad.endStroke(String(active.id));
    sendStroke({ t: 'e', id: active.id });
    active = null;
  }
  canvas.addEventListener('pointerup', (e) => { if (active && e.pointerId === active.pointer) endActiveStroke(); });
  canvas.addEventListener('pointercancel', (e) => { if (active && e.pointerId === active.pointer) endActiveStroke(); });
  canvas.addEventListener('lostpointercapture', (e) => { if (active && e.pointerId === active.pointer) endActiveStroke(); });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  /* ---------------- Start ---------------- */
  show('scrConnecting');
  updateConnUi();
  connect();
})();
