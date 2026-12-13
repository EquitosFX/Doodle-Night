/* Doodle Night TV effects: synthesised sounds, confetti, curtain wipes, floating reactions. */
(function (global) {
  'use strict';

  /* ---------------- Sound (Web Audio, no files needed) ---------------- */
  let ctx = null, master = null, enabled = true;

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp); comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, dur, opts) {
    const c = ac(); if (!c || !enabled) return;
    opts = opts || {};
    const t0 = c.currentTime + (opts.delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t0 + dur);
    const vol = opts.vol == null ? 0.3 : opts.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.015, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  function noise(dur, opts) {
    const c = ac(); if (!c || !enabled) return;
    opts = opts || {};
    const t0 = c.currentTime + (opts.delay || 0);
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(opts.from || 400, t0);
    f.frequency.exponentialRampToValueAtTime(opts.to || 3000, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(opts.vol || 0.35, t0 + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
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
    tally() { tone(1400 + Math.random() * 300, 0.05, { type: 'square', vol: 0.05 }); }
  };

  function play(name) { try { if (SFX[name]) SFX[name](); } catch (e) { /* audio is optional */ } }
  function setSound(on) { enabled = !!on; }
  function soundOn() { return enabled; }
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

  global.FX = { play, setSound, soundOn, confetti, curtain, floatReaction };
})(window);
