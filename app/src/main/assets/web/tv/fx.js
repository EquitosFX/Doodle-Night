/* Doodle Night TV effects: synthesised sounds, confetti, curtain wipes, floating reactions. */
(function (global) {
  'use strict';

  /* ---------------- Sound (Web Audio, no files needed) ---------------- */
  // Two volume buses: sound effects and music, each with levels 0 (off) to 3 (high).
  let ctx = null, master = null, sfxBus = null, musicBus = null;
  const SFX_LEVELS = [0, 0.35, 0.7, 1], MUSIC_LEVELS = [0, 0.14, 0.28, 0.45];
  let sfxLevel = 2, musicLevel = 1;
  let appHidden = false;
  // Silence everything while the app is in the background (Home button, another app on top).
  function setAppHidden(hidden) {
    appHidden = !!hidden;
    if (!ctx) return;
    if (appHidden) ctx.suspend().catch(() => {});
    else { nextTime = Math.max(nextTime, ctx.currentTime + 0.05); ctx.resume().catch(() => {}); }
  }
  document.addEventListener('visibilitychange', () => setAppHidden(document.visibilityState === 'hidden'));

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.6;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp); comp.connect(ctx.destination);
      sfxBus = ctx.createGain(); sfxBus.gain.value = SFX_LEVELS[sfxLevel]; sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = MUSIC_LEVELS[musicLevel]; musicBus.connect(master);
    }
    if (ctx.state === 'suspended' && !appHidden) ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, dur, opts) {
    const c = ac(); if (!c) return;
    opts = opts || {};
    const bus = opts.music ? musicBus : sfxBus;
    if (!bus.gain.value && !opts.music) return;
    const t0 = opts.at != null ? opts.at : c.currentTime + (opts.delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t0 + dur);
    const vol = opts.vol == null ? 0.3 : opts.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.015, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(bus);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  let noiseBuf = null;
  function noise(dur, opts) {
    const c = ac(); if (!c) return;
    opts = opts || {};
    const bus = opts.music ? musicBus : sfxBus;
    if (!bus.gain.value && !opts.music) return;
    const t0 = opts.at != null ? opts.at : c.currentTime + (opts.delay || 0);
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = c.createBufferSource(); src.buffer = noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(opts.from || 400, t0);
    f.frequency.exponentialRampToValueAtTime(opts.to || 3000, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(opts.vol || 0.35, t0 + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(bus);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  const SFX = {
    join() { tone(520, 0.09, { to: 900, type: 'triangle', vol: 0.35 }); tone(1040, 0.12, { delay: 0.08, type: 'sine', vol: 0.25 }); },
    leave() { tone(600, 0.22, { to: 220, type: 'triangle', vol: 0.25 }); },
    whoosh() { noise(0.55, { from: 300, to: 4000, vol: 0.3 }); },
    tick() { tone(1500, 0.035, { type: 'square', vol: 0.06 }); },
    reveal() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { delay: i * 0.09, type: 'triangle', vol: 0.3 })); },
    count() { tone(660, 0.16, { type: 'triangle', vol: 0.35 }); },
    go() { tone(880, 0.12, { type: 'triangle', vol: 0.35 }); tone(1320, 0.35, { delay: 0.1, type: 'triangle', vol: 0.35 }); },
    clock() { tone(1000, 0.04, { type: 'sine', vol: 0.2 }); },
    clockLow() { tone(760, 0.06, { type: 'square', vol: 0.12 }); },
    timesUp() { tone(220, 0.5, { type: 'sawtooth', vol: 0.18, to: 150 }); tone(165, 0.5, { type: 'square', vol: 0.1, to: 110 }); },
    react() { tone(800 + Math.random() * 500, 0.06, { type: 'sine', vol: 0.08 }); },
    love() { tone(990, 0.08, { type: 'sine', vol: 0.12 }); tone(1320, 0.1, { delay: 0.06, type: 'sine', vol: 0.1 }); },
    crown() { tone(1319, 0.3, { type: 'sine', vol: 0.25 }); tone(1760, 0.45, { delay: 0.12, type: 'sine', vol: 0.22 }); },
    fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i === 5 ? 0.6 : 0.16, { delay: i * 0.12, type: 'triangle', vol: 0.3 })); },
    pause() { tone(440, 0.15, { type: 'triangle', vol: 0.25 }); tone(330, 0.2, { delay: 0.12, type: 'triangle', vol: 0.25 }); },
    nav() { tone(900, 0.04, { type: 'sine', vol: 0.12 }); },
    correct() { [784, 988, 1319].forEach((f, i) => tone(f, 0.16, { delay: i * 0.07, type: 'triangle', vol: 0.3 })); },
    wrong() { tone(330, 0.07, { type: 'sine', vol: 0.08 }); },
    hint() { [1568, 2093, 2637].forEach((f, i) => tone(f, 0.12, { delay: i * 0.05, type: 'sine', vol: 0.12 })); },
    roundStart() { tone(392, 0.18, { type: 'triangle', vol: 0.3 }); tone(523, 0.18, { delay: 0.16, type: 'triangle', vol: 0.3 }); tone(784, 0.5, { delay: 0.32, type: 'triangle', vol: 0.32 }); noise(0.5, { from: 600, to: 5000, vol: 0.12, delay: 0.3 }); },
    allGuessed() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.2, { delay: i * 0.08, type: 'triangle', vol: 0.3 })); },
    pick() { tone(1200, 0.06, { type: 'triangle', vol: 0.2 }); tone(1600, 0.1, { delay: 0.05, type: 'triangle', vol: 0.18 }); },
    drumroll(dur) { for (let i = 0; i < (dur || 1.6) * 22; i++) noise(0.05, { delay: i / 22, from: 180, to: 260, vol: 0.06 + i * 0.004 }); },
    cymbal() { noise(1.2, { from: 6000, to: 9000, vol: 0.25 }); },
    podium() { tone(523, 0.12, { type: 'triangle', vol: 0.3 }); tone(784, 0.25, { delay: 0.1, type: 'triangle', vol: 0.3 }); },
    page() { noise(0.18, { from: 1200, to: 3000, vol: 0.12 }); },
    tally() { tone(1400 + Math.random() * 300, 0.05, { type: 'square', vol: 0.05 }); }
  };

  function play(name) { try { if (SFX[name]) SFX[name](); } catch (e) { /* audio is optional */ } }

  function setVolumes(music, sfx) {
    musicLevel = Math.max(0, Math.min(3, music | 0));
    sfxLevel = Math.max(0, Math.min(3, sfx | 0));
    if (!ctx) return;
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t); musicBus.gain.setTargetAtTime(duck ? MUSIC_LEVELS[musicLevel] * 0.35 : MUSIC_LEVELS[musicLevel], t, 0.1);
    sfxBus.gain.cancelScheduledValues(t); sfxBus.gain.setValueAtTime(SFX_LEVELS[sfxLevel], t);
  }

  /* ---------------- Background music ----------------
   * A tiny step sequencer: each track is a chord loop with bass, arpeggio and light drums,
   * scheduled slightly ahead of time for steady timing.
   */
  const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
  const TRACKS = {
    // Bouncy lobby loop: C - Am - F - G
    lobby: { bpm: 108, chords: [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62]],
      arp: [1, 2, 3, 2, 1, 2, 3, 2, 1, 2, 3, 2, 1, 3, 2, 3], arpType: 'square', arpVol: 0.06, arpOct: 12,
      bass: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0], kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
      lead: [72, 0, 0, 74, 76, 0, 79, 0, 76, 0, 74, 0, 72, 0, 0, 0,  69, 0, 0, 72, 76, 0, 0, 74, 72, 0, 69, 0, 67, 0, 0, 0,
        69, 0, 0, 72, 77, 0, 76, 0, 74, 0, 72, 0, 69, 0, 0, 0,  71, 0, 0, 74, 79, 0, 0, 77, 76, 0, 74, 0, 71, 0, 0, 0] },
    // Gentle thinking music while people draw and guess: F - Dm - Bb - C
    game: { bpm: 96, chords: [[41, 60, 65, 69], [38, 57, 62, 65], [46, 58, 62, 65], [48, 60, 64, 67]],
      arp: [1, 0, 3, 0, 2, 0, 3, 0, 1, 0, 3, 0, 2, 3, 0, 2], arpType: 'triangle', arpVol: 0.09, arpOct: 12,
      bass: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0], kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], hat: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0] },
    // Celebration for the podium: C - F - G - C
    final: { bpm: 128, chords: [[48, 60, 64, 67], [41, 57, 60, 65], [43, 55, 59, 62], [48, 60, 64, 67]],
      arp: [1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 2], arpType: 'square', arpVol: 0.055, arpOct: 12,
      bass: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1], kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0], hat: [0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1],
      lead: [76, 0, 79, 0, 84, 0, 0, 0, 79, 0, 84, 0, 88, 0, 0, 0,  77, 0, 81, 0, 84, 0, 0, 0, 81, 0, 84, 0, 89, 0, 0, 0,
        79, 0, 83, 0, 86, 0, 0, 0, 83, 0, 86, 0, 91, 0, 0, 0,  88, 0, 0, 0, 84, 0, 0, 0, 79, 0, 0, 0, 72, 0, 0, 0] }
  };
  // More styles: each has a lobby tune; the drawing and finale versions are derived from it.
  const STYLE_BASES = {
    // Mellow lo-fi: Fmaj7 - Em7 - Dm7 - Cmaj7
    chill: { bpm: 80, chords: [[41, 57, 60, 64], [40, 55, 59, 62], [38, 53, 57, 60], [36, 52, 55, 59]],
      arp: [1, 0, 0, 2, 0, 0, 3, 0, 1, 0, 0, 3, 0, 2, 0, 0], arpType: 'sine', arpVol: 0.12, arpOct: 12,
      bass: [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0], bassType: 'sine', kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
      hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0], snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], leadType: 'sine', leadVol: 0.1,
      lead: [76, 0, 0, 0, 74, 0, 72, 0, 0, 0, 0, 0, 69, 0, 0, 0, 71, 0, 0, 0, 72, 0, 74, 0, 0, 0, 0, 0, 67, 0, 0, 0,
        72, 0, 0, 0, 69, 0, 65, 0, 0, 0, 0, 0, 64, 0, 0, 0, 67, 0, 0, 0, 71, 0, 74, 0, 0, 0, 72, 0, 0, 0, 0, 0] },
    // Retro arcade chiptune: Am - F - C - G
    arcade: { bpm: 138, chords: [[45, 57, 60, 64], [41, 57, 60, 65], [48, 60, 64, 67], [43, 55, 59, 62]],
      arp: [1, 2, 3, 2, 1, 2, 3, 2, 1, 2, 3, 2, 1, 2, 3, 2], arpType: 'square', arpVol: 0.04, arpOct: 12,
      bass: [1, 0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0], bassType: 'square', bassVol: 0.16,
      kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0], snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
      leadType: 'square', leadVol: 0.055,
      lead: [81, 0, 79, 0, 76, 0, 79, 0, 81, 0, 84, 0, 83, 0, 79, 0, 77, 0, 76, 0, 72, 0, 76, 0, 77, 0, 81, 0, 79, 0, 0, 0,
        76, 0, 79, 0, 84, 0, 83, 0, 79, 0, 76, 0, 72, 0, 74, 0, 74, 0, 71, 0, 67, 0, 71, 0, 74, 0, 79, 0, 77, 0, 74, 0] },
    // Funky disco: Dm7 - G7 - Cmaj7 - A7
    funky: { bpm: 116, chords: [[38, 53, 57, 60], [43, 55, 59, 65], [36, 52, 55, 59], [45, 55, 61, 64]],
      arp: [0, 0, 0, 4, 0, 0, 4, 0, 0, 4, 0, 0, 0, 0, 4, 0], arpType: 'square', arpVol: 0.035, arpOct: 12,
      bass: [1, 0, 2, 0, 1, 0, 2, 1, 0, 1, 2, 0, 1, 2, 0, 2], bassType: 'triangle', bassVol: 0.34,
      kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1], snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      leadType: 'triangle', leadVol: 0.13,
      lead: [74, 0, 0, 77, 0, 74, 0, 72, 0, 0, 69, 0, 72, 0, 74, 0, 71, 0, 0, 74, 0, 77, 0, 79, 0, 0, 77, 0, 74, 0, 0, 0,
        76, 0, 0, 79, 0, 76, 0, 74, 0, 0, 71, 0, 72, 0, 76, 0, 73, 0, 0, 76, 0, 79, 0, 81, 0, 79, 0, 76, 0, 73, 0, 0] }
  };
  TRACKS.speed = Object.assign({}, TRACKS.final, { bpm: 160 });
  function derive(base, mood) {
    if (mood === 'speed') return Object.assign({}, base, { bpm: Math.round(base.bpm * 1.3) });
    if (mood === 'game') return Object.assign({}, base, { bpm: Math.round(base.bpm * 0.88), lead: null, hat: base.hat.map((h, i) => (i % 8 === 2 ? h : 0)) });
    if (mood === 'final') return Object.assign({}, base, { bpm: Math.round(base.bpm * 1.12) });
    return base;
  }
  const STYLES = { party: TRACKS };
  Object.keys(STYLE_BASES).forEach((k) => { STYLES[k] = { lobby: derive(STYLE_BASES[k], 'lobby'), game: derive(STYLE_BASES[k], 'game'), final: derive(STYLE_BASES[k], 'final'), speed: derive(STYLE_BASES[k], 'speed') }; });
  const STYLE_KEYS = Object.keys(STYLES);
  let musicStyle = 'party', playingStyle = 'party';

  let track = null, trackName = "none", seqStep = 0, nextTime = 0, seqTimer = null, duck = false;

  function scheduleStep(tr, s, t) {
    const bar = Math.floor(s / 16) % tr.chords.length, i = s % 16, chord = tr.chords[bar];
    const sixteenth = 60 / tr.bpm / 4;
    if (tr.bass[i]) tone(midi(chord[0] + (tr.bass[i] === 2 ? 12 : 0)), sixteenth * 2.6, { at: t, type: tr.bassType || 'triangle', vol: tr.bassVol || 0.32, music: true });
    if (tr.arp[i] === 4) [1, 2, 3].forEach((k) => tone(midi(chord[k] + tr.arpOct), sixteenth * 1.4, { at: t, type: tr.arpType, vol: tr.arpVol, music: true }));
    else if (tr.arp[i]) tone(midi(chord[tr.arp[i]] + tr.arpOct), sixteenth * 1.6, { at: t, type: tr.arpType, vol: tr.arpVol, music: true });
    if (tr.kick[i]) tone(120, 0.12, { at: t, type: 'sine', vol: 0.4, to: 45, music: true });
    if (tr.hat[i]) noise(0.04, { at: t, from: 7000, to: 9000, vol: 0.06, music: true });
    if (tr.snare && tr.snare[i]) noise(0.12, { at: t, from: 1200, to: 2600, vol: 0.12, music: true });
    if (tr.lead) { const n = tr.lead[s % tr.lead.length]; if (n) tone(midi(n), sixteenth * 1.8, { at: t, type: tr.leadType || 'triangle', vol: tr.leadVol || 0.12, music: true }); }
  }
  function sequencer() {
    if (!ctx || !track || appHidden) return;
    while (nextTime < ctx.currentTime + 0.15) {
      scheduleStep(track, seqStep, nextTime);
      nextTime += 60 / track.bpm / 4;
      seqStep++;
    }
  }
  function setMusicStyle(style) {
    if (!STYLES[style] && style !== 'shuffle') style = 'party';
    if (style === musicStyle) return;
    musicStyle = style;
    const current = trackName;
    trackName = 'none';
    if (current !== 'none') setMusic(current);
  }
  function setMusic(name) {
    if (name === trackName) return;
    trackName = name;
    playingStyle = musicStyle === 'shuffle' ? STYLE_KEYS[Math.floor(Math.random() * STYLE_KEYS.length)] : musicStyle;
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    const target = () => duck ? MUSIC_LEVELS[musicLevel] * 0.35 : MUSIC_LEVELS[musicLevel];
    musicBus.gain.cancelScheduledValues(t);
    musicBus.gain.setTargetAtTime(0, t, 0.12);
    setTimeout(() => {
      if (trackName !== name) return;
      track = (STYLES[playingStyle] || TRACKS)[name] || null;
      seqStep = 0;
      nextTime = ctx.currentTime + 0.05;
      musicBus.gain.cancelScheduledValues(ctx.currentTime);
      musicBus.gain.setTargetAtTime(target(), ctx.currentTime, 0.2);
    }, 450);
    if (!seqTimer) seqTimer = setInterval(sequencer, 40);
  }
  // Quieter music while people concentrate (drawing and guessing).
  function setDuck(on) {
    if (duck === !!on) return;
    duck = !!on;
    if (!ctx) return;
    musicBus.gain.setTargetAtTime(duck ? MUSIC_LEVELS[musicLevel] * 0.35 : MUSIC_LEVELS[musicLevel], ctx.currentTime, 0.4);
  }
  // Any key press on the remote also counts as permission to make sound.
  addEventListener('keydown', () => ac(), true);

  /* ---------------- Confetti ---------------- */
  const COLOURS = ['#ffd23f', '#ff5d8f', '#3fa7ff', '#7bd94f', '#b46cff', '#ff9f1c', '#ffffff'];
  let confettiCanvas = null, parts = [], running = false;
  function confetti(n, originX, originY) {
    if (!confettiCanvas) {
      confettiCanvas = document.createElement('canvas');
      confettiCanvas.className = 'confetti';
      confettiCanvas.width = 1920; confettiCanvas.height = 1080;
      document.getElementById('stage').appendChild(confettiCanvas);
    }
    n = n || 160;
    for (let i = 0; i < n; i++) {
      const fromSides = originX == null;
      const x = fromSides ? (i % 2 ? -20 : 1940) : originX;
      const y = fromSides ? 700 + Math.random() * 300 : originY;
      const dir = fromSides ? (i % 2 ? 1 : -1) : (Math.random() * 2 - 1);
      parts.push({
        x, y,
        vx: fromSides ? dir * (8 + Math.random() * 14) : dir * 9,
        vy: fromSides ? -(16 + Math.random() * 16) : -(6 + Math.random() * 14),
        r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
        w: 10 + Math.random() * 12, h: 6 + Math.random() * 8,
        c: COLOURS[(Math.random() * COLOURS.length) | 0], life: 0
      });
    }
    if (!running) { running = true; requestAnimationFrame(step); }
  }
  function step() {
    const g = confettiCanvas.getContext('2d');
    g.clearRect(0, 0, 1920, 1080);
    parts = parts.filter((p) => p.y < 1150 && p.life < 400);
    for (const p of parts) {
      p.life++; p.vy += 0.45; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r);
      g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.life / 6)));
      g.restore();
    }
    if (parts.length) requestAnimationFrame(step);
    else { running = false; g.clearRect(0, 0, 1920, 1080); }
  }

  /* ---------------- Curtain wipe between screens ---------------- */
  // Three bold diagonal panels sweep across; `swap` runs while the screen is covered.
  let curtainBusy = false;
  function curtain(swap, label) {
    const el = document.getElementById('curtain');
    if (curtainBusy) { swap(); return; }
    curtainBusy = true;
    document.getElementById('curtainLabel').textContent = label || '';
    el.classList.remove('hidden', 'out');
    void el.offsetWidth;
    el.classList.add('in');
    play('whoosh');
    setTimeout(() => {
      swap();
      el.classList.remove('in');
      void el.offsetWidth;
      el.classList.add('out');
      setTimeout(() => { el.classList.add('hidden'); el.classList.remove('out'); curtainBusy = false; }, 650);
    }, label ? 1100 : 650);
  }

  /* ---------------- Floating reactions ---------------- */
  let lastSide = 0;
  function floatReaction(emoji, avatarSvg) {
    const layer = document.getElementById('reactions');
    const el = document.createElement('div');
    el.className = 'reaction';
    lastSide = 1 - lastSide;
    // Rise up the gaps either side of the drawing.
    const x = lastSide ? 470 + Math.random() * 70 : 1310 + Math.random() * 70;
    el.style.left = x + 'px';
    el.style.setProperty('--drift', ((Math.random() - 0.5) * 80).toFixed(0) + 'px');
    el.style.setProperty('--tilt', ((Math.random() - 0.5) * 40).toFixed(0) + 'deg');
    el.innerHTML = '<span class="e">' + emoji + '</span>' + (avatarSvg || '');
    layer.appendChild(el);
    setTimeout(() => el.remove(), 2600);
    while (layer.children.length > 40) layer.removeChild(layer.firstChild);
  }

  function floatAt(emoji, x, y) {
    const layer = document.getElementById('reactions');
    const el = document.createElement('div');
    el.className = 'reaction emote';
    el.style.left = (x - 38) + 'px';
    el.style.top = (y - 40) + 'px';
    el.style.bottom = 'auto';
    el.style.setProperty('--drift', ((Math.random() - 0.5) * 60).toFixed(0) + 'px');
    el.style.setProperty('--tilt', ((Math.random() - 0.5) * 30).toFixed(0) + 'deg');
    el.innerHTML = '<span class="e">' + emoji + '</span>';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 2000);
  }

  /* ---------------- Announcer ---------------- */
  // Uses the TV's own text-to-speech through the app; in a desktop browser, the browser's voice.
  let announcer = true;
  function setAnnouncer(on) { announcer = !!on; if (!announcer) hush(); }
  function hush() {
    try { if (window.AndroidTV && AndroidTV.stopSpeaking) AndroidTV.stopSpeaking(); } catch (e) { /* ignore */ }
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }
  // Announcer characters: an accent, which installed voice to use, pitch, speed and a few catchphrases.
  const VOICES = {
    host:     { name: 'Game show host', e: '🎤', lang: 'en-GB', v: 0, pitch: 1.08, rate: 1.05, pre: [] },
    butler:   { name: 'Posh butler',    e: '🎩', lang: 'en-GB', v: 1, pitch: 0.78, rate: 0.86, pre: ['Ahem.', 'If I may.', 'Very good.', 'Splendid.'] },
    trailer:  { name: 'Movie trailer',  e: '🎬', lang: 'en-US', v: 0, pitch: 0.5,  rate: 0.8,  pre: ['In a world...', 'This winter...', 'Coming soon...'] },
    chipmunk: { name: 'Chipmunk',       e: '🐿️', lang: 'en-GB', v: 2, pitch: 2.0,  rate: 1.35, pre: ['Wheee!', 'Ooh ooh!'] },
    robot:    { name: 'Robot',          e: '🤖', lang: 'en-US', v: 1, pitch: 0.35, rate: 0.78, pre: ['Beep boop.', 'Processing.', 'Calculating.'] },
    nan:      { name: 'Your nan',       e: '👵', lang: 'en-GB', v: 3, pitch: 1.35, rate: 0.75, pre: ['Ooh, lovely.', 'Ooh, I say.', 'Bless.'] },
    aussie:   { name: 'Aussie',         e: '🦘', lang: 'en-AU', v: 0, pitch: 1.0,  rate: 1.1,  pre: ['Crikey!', 'Strewth!', 'Fair dinkum!'] },
    yank:     { name: 'American',       e: '🗽', lang: 'en-US', v: 2, pitch: 1.05, rate: 1.12, pre: ['Alright folks!', 'Oh boy!', 'Awesome!'] },
    hyper:    { name: 'Hyper',          e: '⚡', lang: 'en-US', v: 3, pitch: 1.45, rate: 1.5,  pre: ['Oh my gosh!', 'No way!', 'Yesss!'] },
    sleepy:   { name: 'Sleepy',         e: '😴', lang: 'en-GB', v: 1, pitch: 0.72, rate: 0.6,  pre: ['Mmm...', 'Oh... right...', 'Hmm...'] },
    shuffle:  { name: 'Surprise me',    e: '🔀' }
  };
  const VOICE_IDS = Object.keys(VOICES).filter((k) => k !== 'shuffle');
  let voiceId = 'host';
  function setVoice(id) { if (VOICES[id]) voiceId = id; }

  function say(text, delayMs, opts) {
    if (!announcer || !text) return;
    const go = () => {
      if (appHidden) return;
      const id = voiceId === 'shuffle' ? VOICE_IDS[Math.floor(Math.random() * VOICE_IDS.length)] : voiceId;
      const vc = VOICES[id] || VOICES.host;
      let line = text;
      if (vc.pre.length && ((opts && opts.flair) || Math.random() < 0.3)) line = vc.pre[Math.floor(Math.random() * vc.pre.length)] + ' ' + text;
      try {
        if (window.AndroidTV && AndroidTV.speakAs && AndroidTV.speakAs(line, vc.lang, vc.v, vc.pitch, vc.rate)) return;
        if (window.AndroidTV && AndroidTV.speak && AndroidTV.speak(line)) return;
      } catch (e) { /* fall through */ }
      try {
        if (!window.speechSynthesis) return;
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(line);
        u.lang = vc.lang; u.rate = vc.rate; u.pitch = Math.min(2, vc.pitch);
        const vs = speechSynthesis.getVoices().filter((x) => x.lang.replace('_', '-').toLowerCase() === vc.lang.toLowerCase());
        if (vs.length) u.voice = vs[vc.v % vs.length];
        speechSynthesis.speak(u);
      } catch (e) { /* no voice available */ }
    };
    if (delayMs) setTimeout(go, delayMs); else go();
  }

  global.FX = { say, setVoice, VOICES, setAnnouncer, hush, floatAt, setMusicStyle, setAppHidden, play, setVolumes, setMusic, setDuck, confetti, curtain, floatReaction };
})(window);
