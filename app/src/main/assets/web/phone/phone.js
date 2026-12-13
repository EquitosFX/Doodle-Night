/* Doodle Night: phone controller. Shows what the TV tells it and sends taps and strokes back. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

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
  let state = null, gone = null; // gone: 'left' | 'kicked'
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
    ws = null; bound = false;
    endActiveStroke();
    updateConnUi();
    retryTimer = setTimeout(connect, retryMs);
    retryMs = Math.min(3000, retryMs * 1.6);
  }

  // Heartbeat: the relay answers "hb", so silence for 10s means the link is dead even if the socket hasn't noticed.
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

  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  let connUiTimer = null;
  function updateConnUi() {
    clearTimeout(connUiTimer);
    if (bound || gone) { $('reconnect').classList.add('hidden'); return; }
    // Wait a moment before showing anything, so quick blips don't flash a spinner.
    connUiTimer = setTimeout(() => {
      if (bound || gone) return;
      if (everBound) {
        $('reconnect').classList.remove('hidden');
        $('reconnectText').textContent = tvSeen || ws ? 'Reconnecting to the TV…' : 'Lost the TV. Is Doodle Night still open?';
      } else if (!$('scrJoin').classList.contains('hidden')) {
        $('reconnect').classList.remove('hidden');
        $('reconnectText').textContent = 'Reconnecting…';
      } else {
        $('connText').textContent = ws && ws.readyState === 1 ? 'Waiting for the TV… is Doodle Night open on it?' : 'Connecting to the TV…';
      }
    }, 1200);
  }

  /* ---------------- Messages from the TV ---------------- */
  function onMessage(m) {
    switch (m.t) {
      case 'who':
        tvSeen = true;
        send({ t: 'hello', token });
        break;
      case 'welcome':
        if (m.you) {
          bound = true; everBound = true; gone = null;
        } else {
          bound = false;
          if (!gone) showJoin();
        }
        updateConnUi();
        break;
      case 'joinInfo':
        joinInfo = m;
        if (!$('scrJoin').classList.contains('hidden')) renderJoin();
        break;
      case 'joinError':
        $('joinBtn').disabled = false;
        showJoinError(m.msg);
        break;
      case 'profileOk':
        editMode = false;
        render();
        break;
      case 'state':
        state = m;
        stateAt = performance.now();
        render();
        break;
      case 'ops':
        turnId = m.turnId;
        pad.setOps(m.ops || []);
        break;
      case 'kicked':
        bound = false; gone = 'kicked'; state = null;
        showGone('The host removed you from the game');
        break;
    }
  }

  /* ---------------- Screens ---------------- */
  const SCREENS = ['scrConnecting', 'scrJoin', 'scrLobby', 'scrWait', 'scrDraw', 'scrGone'];
  let current = 'scrConnecting';
  function show(id) {
    if (current !== id) {
      SCREENS.forEach((s) => $(s).classList.toggle('hidden', s !== id));
      current = id;
      if (id === 'scrDraw') requestAnimationFrame(sizePad);
    }
    $('bar').classList.toggle('hidden', !(id === 'scrLobby' || id === 'scrWait' || id === 'scrDraw'));
  }

  function showGone(title) {
    closeSheet();
    $('pausedOverlay').classList.add('hidden');
    $('goneTitle').textContent = title;
    show('scrGone');
    updateConnUi();
  }
  $('rejoinBtn').addEventListener('click', () => { gone = null; showJoin(); send({ t: 'hello', token }); });

  /* ---------------- Join ---------------- */
  let joinInfo = { taken: [], full: false, names: [] };
  let pick = {
    colour: parseInt(store.get('dn_colour') || '', 10),
    face: parseInt(store.get('dn_face') || '', 10)
  };
  if (!(pick.colour >= 0 && pick.colour < DN.PLAYER_COLOURS.length)) pick.colour = Math.floor(Math.random() * DN.PLAYER_COLOURS.length);
  if (!(pick.face >= 0 && pick.face < DN.FACE_COUNT)) pick.face = Math.floor(Math.random() * DN.FACE_COUNT);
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
    showJoin();
  }
  $('cancelEditBtn').addEventListener('click', () => { editMode = false; render(); });

  function renderJoin() {
    const taken = editMode && state
      ? state.players.filter((p) => p.pid !== state.you.pid).map((p) => p.colour)
      : (joinInfo.taken || []);
    if (taken.indexOf(pick.colour) >= 0) {
      const free = DN.PLAYER_COLOURS.findIndex((_, i) => taken.indexOf(i) < 0);
      if (free >= 0) pick.colour = free;
    }
    $('colourPick').innerHTML = DN.PLAYER_COLOURS.map((c, i) =>
      '<button class="swatch' + (i === pick.colour ? ' sel' : '') + '" data-i="' + i + '" style="background:' + c + '"' +
      (taken.indexOf(i) >= 0 ? ' disabled' : '') + ' aria-label="Colour ' + (i + 1) + '"></button>').join('');
    const col = DN.PLAYER_COLOURS[pick.colour];
    $('facePick').innerHTML = Array.from({ length: DN.FACE_COUNT }, (_, i) =>
      '<button class="face' + (i === pick.face ? ' sel' : '') + '" data-i="' + i + '">' + DN.avatarSVG(col, i, 64) + '</button>').join('');
    if (joinInfo.full && !editMode) showJoinError('Sorry, the game is full (10 players).');
  }

  $('colourPick').addEventListener('click', (e) => {
    const b = e.target.closest('.swatch');
    if (!b || b.disabled) return;
    pick.colour = +b.dataset.i;
    renderJoin();
  });
  $('facePick').addEventListener('click', (e) => {
    const b = e.target.closest('.face');
    if (!b) return;
    pick.face = +b.dataset.i;
    renderJoin();
  });
  function showJoinError(msg) {
    const el = $('joinError');
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
  }
  function doJoin() {
    const name = $('nameInput').value.replace(/\s+/g, ' ').trim();
    if (!name) { showJoinError('Type your name first.'); $('nameInput').focus(); return; }
    showJoinError('');
    store.set('dn_name', name); store.set('dn_colour', pick.colour); store.set('dn_face', pick.face);
    $('nameInput').blur();
    $('joinBtn').disabled = true;
    setTimeout(() => { $('joinBtn').disabled = false; }, 4000);
    if (editMode) send({ t: 'profile', name, colour: pick.colour, face: pick.face });
    else send({ t: 'join', token, name, colour: pick.colour, face: pick.face });
  }
  $('joinBtn').addEventListener('click', doJoin);
  $('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });

  /* ---------------- Rendering game state ---------------- */
  let stateAt = 0;
  let turnId = null;
  const av = (p, size) => DN.avatarSVG(DN.PLAYER_COLOURS[p.colour], p.face, size);
  const esc = DN.escapeHtml;

  function remaining() {
    if (!state) return 0;
    if (state.paused) return state.remaining;
    return Math.max(0, state.remaining - (performance.now() - stateAt));
  }

  let wasHost = null;
  function render() {
    if (!state || !bound || gone) return;
    const s = state, you = s.you;
    if (wasHost === false && s.isHost) buzz([60, 40, 60]);
    wasHost = s.isHost;
    if (s.phase !== 'lobby') editMode = false;
    if (editMode) { $('me').innerHTML = ''; return; }
    $('me').innerHTML = av(you, 34) + '<span>' + esc(you.name) + (s.isHost ? ' 👑' : '') + '</span>';

    if (s.turnId !== turnId) {
      turnId = s.turnId;
      pad.setOps([]);
      endActiveStroke();
    }

    if (s.phase === 'lobby') {
      show('scrLobby');
      $('lobbyAvatar').innerHTML = av(you, 140);
      const others = s.players.filter((p) => p.connected).length;
      if (s.isHost) {
        $('lobbyTitle').textContent = 'You\'re the host!';
        $('lobbyText').textContent = others >= 2 ? 'Start when everyone\'s in.' : 'Waiting for others to join. You can start a practice round on your own.';
        $('startBtn').classList.remove('hidden');
        $('startBtn').textContent = others >= 2 ? 'Start game' : 'Start practice round';
      } else {
        const h = s.players.find((p) => p.host);
        $('lobbyTitle').textContent = 'You\'re in, ' + you.name + '!';
        $('lobbyText').textContent = 'Look at the TV. Waiting for ' + (h ? h.name : 'the host') + ' to start…';
        $('startBtn').classList.add('hidden');
      }
      const canManage = s.isHost && s.players.length > 1;
      $('lobbyHint').classList.toggle('hidden', !canManage);
      $('lobbyPlayers').innerHTML = s.players.map((p) =>
        '<div class="chip' + (p.connected ? '' : ' off') + (canManage && p.pid !== you.pid ? ' tappable' : '') + '" data-pid="' + p.pid + '">' +
        av(p, 30) + esc(p.name) + (p.host ? ' 👑' : '') + '</div>').join('');
    } else if (s.phase === 'drawing' && s.isDrawer) {
      show('scrDraw');
      $('scrDraw').classList.toggle('locked', !!s.paused);
    } else {
      show('scrWait');
      const d = s.drawer;
      let title = '', text = '', who = d || you;
      if (s.phase === 'intro') {
        title = ''; text = ''; // filled in by updateIntro()
      } else if (s.phase === 'drawing') {
        title = (d ? d.name : 'Someone') + ' is drawing';
        text = 'Watch the TV and send reactions! Typing guesses comes in the next build.';
      } else if (s.phase === 'turnEnd') {
        if (s.isDrawer && s.endReason === 'time' && lastEnd !== s.turnId) { lastEnd = s.turnId; buzz(220); }
        title = { time: 'Time\'s up!', skipped: 'Turn skipped', hostSkipped: 'Turn skipped', drawerLeft: 'The drawer dropped out' }[s.endReason] || 'Turn over';
        if (s.nextDrawer) {
          who = s.nextDrawer;
          text = s.nextDrawer.pid === you.pid ? 'You\'re up next. Get ready to draw!' : 'Next up: ' + s.nextDrawer.name;
        } else text = 'That\'s the end of the round.';
      }
      if (s.phase !== 'intro') {
        $('waitAvatar').innerHTML = av(who, 140);
        $('waitAvatar').classList.remove('spin');
        $('waitTitle').textContent = title;
        $('waitText').textContent = text;
        $('countBig').classList.add('hidden');
      }
      $('waitTimer').classList.toggle('hidden', s.phase !== 'drawing');
      const canReact = (s.phase === 'drawing' || s.phase === 'turnEnd') && !s.isDrawer;
      $('reactBar').classList.toggle('hidden', !canReact);
      const heart = $('reactBar').querySelector('[data-i="0"]');
      if (heart) heart.classList.toggle('loved', !!s.loved);
    }
    updateIntro();

    // Paused overlay
    const showPause = !!s.paused && s.phase !== 'lobby';
    $('pausedOverlay').classList.toggle('hidden', !showPause);
    $('resumeBtn').classList.toggle('hidden', !s.isHost);
    $('pausedText').textContent = s.isHost ? 'Everyone\'s waiting on you.' : 'Waiting for the host to resume.';
    if (!$('sheet').classList.contains('hidden')) {
      if (sheetFor != null) { if (!s.isHost || !s.players.some((q) => q.pid === sheetFor)) closeSheet(); }
      else openSheet(); // refresh menu contents
    }
    renderTimers();
  }

  /* ---------------- Intro: roulette, "your turn", 3-2-1-GO ---------------- */
  let lastEnd = null;
  let introUi = { turnId: null, stage: null, num: null, spinAt: 0, spinIdx: 0 };
  function updateIntro() {
    const s = state;
    if (!s || s.phase !== 'intro' || !s.intro || current !== 'scrWait' || editMode) return;
    if (introUi.turnId !== s.turnId) introUi = { turnId: s.turnId, stage: null, num: null, spinAt: 0, spinIdx: 0 };
    const i = s.intro, elapsed = i.total - remaining();
    const stage = elapsed < i.lead + i.roulette ? 'spin' : elapsed < i.lead + i.roulette + i.reveal ? 'reveal' : 'count';
    const d = s.drawer || s.you;
    if (stage === 'spin') {
      // Flick through everyone's faces like the roulette on the TV.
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
        $('countBig').classList.add('hidden');
      }
    } else if (stage === 'reveal' && introUi.stage !== 'reveal') {
      $('waitAvatar').classList.remove('spin');
      $('waitAvatar').innerHTML = av(d, 140);
      $('countBig').classList.add('hidden');
      if (s.isDrawer) { $('waitTitle').textContent = 'You\'re drawing!'; $('waitText').textContent = 'Get ready… your canvas appears after the countdown.'; buzz([80, 60, 80]); }
      else { $('waitTitle').textContent = d.name + ' is drawing!'; $('waitText').textContent = 'Eyes on the TV!'; }
    } else if (stage === 'count') {
      if (introUi.stage !== 'count') {
        $('waitAvatar').classList.remove('spin');
        $('waitAvatar').innerHTML = av(d, 140);
      }
      const step = i.count / 4;
      const n = 3 - Math.floor((elapsed - i.lead - i.roulette - i.reveal) / step);
      const label = n >= 1 ? String(n) : 'GO!';
      if (label !== introUi.num) {
        introUi.num = label;
        const el = $('countBig');
        el.textContent = label;
        el.classList.remove('hidden', 'pop'); void el.offsetWidth; el.classList.add('pop');
        if (s.isDrawer) buzz(label === 'GO!' ? 120 : 25);
      }
    }
    introUi.stage = stage;
  }
  setInterval(updateIntro, 80);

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

  function renderTimers() {
    if (!state) return;
    const secs = Math.ceil(remaining() / 1000);
    const low = secs <= 10;
    [$('drawTimer'), $('waitTimer')].forEach((el) => { el.textContent = secs; el.classList.toggle('low', low); });
  }
  setInterval(renderTimers, 250);

  $('startBtn').addEventListener('click', () => send({ t: 'start' }));
  $('editBtn').addEventListener('click', startEdit);
  $('lobbyPlayers').addEventListener('click', (e) => {
    const c = e.target.closest('.chip.tappable');
    if (c) openPlayerSheet(+c.dataset.pid);
  });
  $('resumeBtn').addEventListener('click', () => send({ t: 'resume' }));
  $('skipBtn').addEventListener('click', () => { if (confirm('Skip your turn?')) send({ t: 'skipTurn' }); });

  /* ---------------- Menu sheet ---------------- */
  function openSheet() {
    if (!state) return;
    const s = state;
    let h = '';
    if (s.phase === 'drawing' && s.isDrawer) h += '<button class="sheet-btn" data-a="skipTurn">Skip my turn</button>';
    if (s.isHost) {
      h += '<div class="sheet-title">Host controls</div>';
      if (s.phase !== 'lobby') {
        h += s.paused ? '<button class="sheet-btn" data-a="resume">Resume game</button>' : '<button class="sheet-btn" data-a="pause">Pause game</button>';
        if ((s.phase === 'drawing' || s.phase === 'intro') && !s.isDrawer) h += '<button class="sheet-btn" data-a="skipDrawer">Skip ' + esc(s.drawer ? s.drawer.name : 'drawer') + '\'s turn</button>';
        h += '<button class="sheet-btn" data-a="toLobby">Back to lobby</button>';
      }
      h += '<button class="sheet-btn" data-a="sound">' + (s.sound ? '🔊 TV sound effects: On' : '🔇 TV sound effects: Off') + '</button>';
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
  function closeSheet() { $('sheet').classList.add('hidden'); sheetFor = null; }
  let sheetFor = null;
  function openPlayerSheet(pid) {
    const p = state && state.players.find((q) => q.pid === pid);
    if (!p || !state.isHost) return;
    sheetFor = pid;
    $('sheetCard').innerHTML =
      '<div class="prow" style="background:none">' + av(p, 48) + '<span class="nm" style="font-size:22px">' + esc(p.name) + '</span></div>' +
      '<button class="sheet-btn" data-a="makeHost" data-pid="' + p.pid + '">👑 Make ' + esc(p.name) + ' the host</button>' +
      '<button class="sheet-btn danger" data-a="kick" data-pid="' + p.pid + '">Remove ' + esc(p.name) + '</button>' +
      '<button class="sheet-btn close" data-a="close">Close</button>';
    $('sheet').classList.remove('hidden');
  }
  $('menuBtn').addEventListener('click', openSheet);
  $('sheet').addEventListener('click', (e) => {
    if (e.target === $('sheet')) return closeSheet();
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset.a, pid = +b.dataset.pid;
    if (a === 'close') return closeSheet();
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
    if (a === 'sound') { send({ t: 'sound', on: !state.sound }); return; }
    if (a === 'leave') {
      if (!confirm('Leave the game?')) return;
      send({ t: 'leave' });
      gone = 'left'; bound = false; state = null;
      return showGone('You left the game');
    }
    if (a === 'skipTurn' && !confirm('Skip your turn?')) return;
    if (a === 'toLobby' && !confirm('End this round and go back to the lobby?')) return;
    send({ t: a });
    closeSheet();
  });

  /* ---------------- Drawing pad ---------------- */
  const canvas = $('pad');
  const pad = new DN.Surface(canvas);
  let ink = DN.INK_COLOURS[0], size = DN.BRUSH_SIZES[1], tool = 'pen';
  let seq = 0, active = null, pending = [];

  function renderTools() {
    $('inkRow').innerHTML = DN.INK_COLOURS.concat(DN.INK_EXTRA).map((c) =>
      '<button class="ink' + (c === ink && tool !== 'eraser' ? ' sel' : '') + (c === '#ffffff' || c === '#c7c7cc' ? ' light' : '') +
      '" data-c="' + c + '" style="background:' + c + '"></button>').join('');
    $('sizeRow').innerHTML = DN.BRUSH_SIZES.map((w, i) =>
      '<button class="size' + (w === size ? ' sel' : '') + '" data-w="' + w + '"><i style="width:' + [8, 15, 26][i] + 'px;height:' + [8, 15, 26][i] + 'px"></i></button>').join('');
    document.querySelectorAll('.tool[data-tool]').forEach((b) => b.classList.toggle('sel', b.dataset.tool === tool));
  }
  $('inkRow').addEventListener('click', (e) => {
    const b = e.target.closest('.ink'); if (!b) return;
    ink = b.dataset.c; if (tool === 'eraser') tool = 'pen'; renderTools();
  });
  $('sizeRow').addEventListener('click', (e) => {
    const b = e.target.closest('.size'); if (!b) return;
    size = +b.dataset.w; if (tool === 'fill') tool = 'pen'; renderTools();
  });
  document.querySelectorAll('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => { tool = b.dataset.tool; renderTools(); }));
  $('undoBtn').addEventListener('click', () => { if (canDraw()) { pad.undo(); send({ t: 'u' }); } });
  $('clearBtn').addEventListener('click', () => { if (canDraw() && pad.ops.length && confirm('Clear your whole drawing?')) { pad.clear(); send({ t: 'c' }); } });
  renderTools();

  function canDraw() { return !!state && bound && state.phase === 'drawing' && state.isDrawer && !state.paused; }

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
  }
  addEventListener('resize', () => requestAnimationFrame(sizePad));
  addEventListener('orientationchange', () => setTimeout(sizePad, 300));

  function toLogical(e) {
    const r = canvas.getBoundingClientRect();
    return [
      Math.round((e.clientX - r.left) / r.width * DN.CANVAS_W),
      Math.round((e.clientY - r.top) / r.height * DN.CANVAS_H)
    ];
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (active || !canDraw()) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const [x, y] = toLogical(e);
    if (tool === 'fill') {
      pad.fill(x, y, ink);
      send({ t: 'f', x, y, c: ink });
      return;
    }
    const id = ++seq;
    const c = tool === 'eraser' ? DN.ERASER : ink;
    pad.startStroke(String(id), c, size, [x, y]);
    send({ t: 's', id, c, w: size, p: [x, y] });
    active = { pointer: e.pointerId, id, lx: x, ly: y };
    pending = [];
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== active.pointer) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const list = evs.length ? evs : [e];
    for (const ev of list) {
      const [x, y] = toLogical(ev);
      const dx = x - active.lx, dy = y - active.ly;
      if (dx * dx + dy * dy < 4) continue;
      active.lx = x; active.ly = y;
      pad.addPoints(String(active.id), [x, y]);
      pending.push(x, y);
    }
  });

  function flush() {
    if (active && pending.length) {
      send({ t: 'p', id: active.id, p: pending });
      pending = [];
    }
  }
  setInterval(flush, 30);

  function endActiveStroke() {
    if (!active) return;
    flush();
    pad.endStroke(String(active.id));
    send({ t: 'e', id: active.id });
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
