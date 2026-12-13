// Plays Phase 1 end to end: TV page + three phones against the real Java server on :8080.
// Run: PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_PATH=/tmp/npmdl/node_modules node dev/playtest.js
const { chromium } = require('playwright-core');
const fs = require('fs');
const OUT = '/tmp/shots';
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:8080';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

(async () => {
  let exe;
  try { exe = require('fs').readdirSync('/opt/pw-browsers').includes('chromium-1243') ? undefined : undefined; } catch (e) {}
  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: process.env.CHROME || '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell' });
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await tvCtx.newPage();
  tv.on('pageerror', (e) => errors.push('TV: ' + e.message));
  tv.on('console', (m) => { if (m.type() === 'error') errors.push('TV console: ' + m.text()); });
  await tv.goto(BASE + '/tv/');
  await sleep(1200);
  await tv.screenshot({ path: OUT + '/01-tv-lobby-empty.png' });

  const phoneOpts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
  async function phone(label) {
    const ctx = await browser.newContext(phoneOpts);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(label + ': ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(label + ' console: ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    await p.goto(BASE + '/');
    return { ctx, p };
  }
  async function join(ph, name, colourIdx, faceIdx) {
    await ph.p.waitForSelector('#scrJoin:not(.hidden)', { timeout: 5000 });
    await ph.p.fill('#nameInput', name);
    if (colourIdx != null) await ph.p.click('#colourPick .swatch[data-i="' + colourIdx + '"]');
    if (faceIdx != null) await ph.p.click('#facePick .face[data-i="' + faceIdx + '"]');
    await ph.p.click('#joinBtn');
  }

  const a = await phone('Connor');
  await sleep(600);
  await a.p.screenshot({ path: OUT + '/02-phone-join.png' });
  await join(a, 'Connor', 0, 3);
  await a.p.waitForSelector('#scrLobby:not(.hidden)', { timeout: 5000 });

  const b = await phone('Sam');
  await join(b, 'Sam', 5, 1);
  await b.p.waitForSelector('#scrLobby:not(.hidden)', { timeout: 5000 });

  const c = await phone('Ella');
  // Duplicate name check, and colour 0 should be greyed out (taken by Connor).
  await c.p.waitForSelector('#scrJoin:not(.hidden)');
  await sleep(300);
  const takenDisabled = await c.p.$eval('#colourPick .swatch[data-i="0"]', (el) => el.disabled);
  await join(c, 'sam', null, 6);
  await c.p.waitForSelector('#joinError:not(.hidden)', { timeout: 3000 });
  const dupMsg = await c.p.textContent('#joinError');
  await c.p.fill('#nameInput', 'Ella');
  await c.p.click('#colourPick .swatch[data-i="8"]');
  await c.p.click('#joinBtn');
  await c.p.waitForSelector('#scrLobby:not(.hidden)', { timeout: 5000 });
  await sleep(700);
  await tv.screenshot({ path: OUT + '/03-tv-lobby-3.png' });
  await a.p.screenshot({ path: OUT + '/04-phone-host-lobby.png' });
  await b.p.screenshot({ path: OUT + '/05-phone-guest-lobby.png' });
  console.log('colour 0 disabled for 3rd phone:', takenDisabled, '| duplicate msg:', dupMsg);

  // Host passes the crown to Sam from the lobby, Sam passes it back.
  await a.p.click('#lobbyPlayers .chip.tappable[data-pid="2"]');
  await a.p.screenshot({ path: OUT + '/05b-phone-player-sheet.png' });
  await a.p.click('.sheet-btn[data-a="makeHost"]');
  await sleep(300);
  await tv.screenshot({ path: OUT + '/05c-tv-crown-moved.png' });
  const samHost = await b.p.textContent('#lobbyTitle');
  console.log('Sam after handover:', samHost);
  await b.p.click('#lobbyPlayers .chip.tappable[data-pid="1"]');
  await b.p.click('.sheet-btn[data-a="makeHost"]');
  await a.p.waitForSelector('#startBtn:not(.hidden)', { timeout: 3000 });

  // Ella edits her player: a taken name is refused, then a new name and face.
  await c.p.click('#editBtn');
  await c.p.fill('#nameInput', 'connor');
  await c.p.click('#joinBtn');
  await c.p.waitForSelector('#joinError:not(.hidden)', { timeout: 3000 });
  console.log('edit clash msg:', await c.p.textContent('#joinError'));
  await c.p.fill('#nameInput', 'Ella B');
  await c.p.click('#facePick .face[data-i="2"]');
  await c.p.click('#joinBtn');
  await c.p.waitForSelector('#scrLobby:not(.hidden)', { timeout: 3000 });
  await sleep(500);
  await tv.screenshot({ path: OUT + '/05d-tv-after-edit.png' });

  // Host starts: curtain, roulette, reveal, countdown.
  await a.p.click('#startBtn');
  await sleep(700);
  await tv.screenshot({ path: OUT + '/06a-tv-curtain.png' });
  await sleep(2200);
  await tv.screenshot({ path: OUT + '/06b-tv-roulette.png' });
  await b.p.screenshot({ path: OUT + '/06c-phone-roulette.png' });
  await sleep(2300);
  await tv.screenshot({ path: OUT + '/06d-tv-reveal.png' });
  await a.p.screenshot({ path: OUT + '/07-phone-drawer-intro.png' });
  await sleep(1300);
  await tv.screenshot({ path: OUT + '/06e-tv-countdown.png' });
  await b.p.screenshot({ path: OUT + '/06f-phone-countdown.png' });
  await a.p.waitForSelector('#scrDraw:not(.hidden)', { timeout: 6000 });
  await sleep(300);

  // Draw a house + sun on Connor's phone with the mouse (pointer events).
  const box = await a.p.$eval('#pad', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const P = (fx, fy) => [box.x + fx * box.w, box.y + fy * box.h];
  async function stroke(points, steps = 6) {
    await a.p.mouse.move(...P(...points[0]));
    await a.p.mouse.down();
    for (let i = 1; i < points.length; i++) {
      await a.p.mouse.move(...P(...points[i]), { steps });
      await sleep(10);
    }
    await a.p.mouse.up();
    await sleep(40);
  }
  // House body
  await stroke([[0.2, 0.55], [0.2, 0.88], [0.8, 0.88], [0.8, 0.55], [0.2, 0.55]], 8);
  // Roof
  await stroke([[0.15, 0.57], [0.5, 0.3], [0.85, 0.57]], 10);
  // Door (brown, thick)
  await a.p.click('#inkRow .ink[data-c="#8b5a2b"]');
  await a.p.click('#sizeRow .size[data-w="34"]');
  await stroke([[0.47, 0.86], [0.47, 0.72], [0.55, 0.72], [0.55, 0.86]], 6);
  // Sun (yellow circle) then fill it orange
  await a.p.click('#inkRow .ink[data-c="#ffd60a"]');
  await a.p.click('#sizeRow .size[data-w="16"]');
  const sun = [];
  for (let i = 0; i <= 24; i++) { const t = i / 24 * Math.PI * 2; sun.push([0.8 + 0.09 * Math.cos(t), 0.15 + 0.072 * Math.sin(t)]); }
  await stroke(sun, 2);
  await a.p.click('#inkRow .ink[data-c="#ff8a00"]');
  await a.p.click('.tool[data-tool="fill"]');
  await a.p.mouse.click(...P(0.8, 0.15));
  // A scribble, then undo it.
  await a.p.click('.tool[data-tool="pen"]');
  await a.p.click('#inkRow .ink[data-c="#e63946"]');
  await stroke([[0.1, 0.1], [0.3, 0.2], [0.1, 0.3]], 5);
  await a.p.click('#undoBtn');
  // Green grass with the fill tool inside the house (fill the walls light blue)
  await a.p.click('#inkRow .ink[data-c="#38b6ff"]');
  await a.p.click('.tool[data-tool="fill"]');
  await a.p.mouse.click(...P(0.3, 0.7));
  await sleep(500);

  // Watchers react: hearts from both, plus a few others.
  for (const [ph, idx] of [[b, 0], [c, 1], [b, 5], [c, 0], [b, 4], [c, 2]]) { await ph.p.click('#reactBar .react-btn[data-i="' + idx + '"]'); await sleep(320); }
  await sleep(500);
  await tv.screenshot({ path: OUT + '/09b-tv-reactions.png' });
  console.log('loves on TV:', await tv.textContent('#loves'));
  await a.p.screenshot({ path: OUT + '/08-phone-drawing.png' });
  await tv.screenshot({ path: OUT + '/09-tv-drawing.png' });
  await b.p.screenshot({ path: OUT + '/10-phone-watching.png' });

  // Compare the TV's ops with the phone's ops.
  const tvOps = await tv.evaluate(() => window.__dn.surface.ops.map((o) => o.k + (o.p ? o.p.length : '')).join(','));
  console.log('TV ops:', tvOps);

  // Drop the drawer's phone and bring it back: canvas should be restored from the TV.
  const url = a.p.url();
  await a.p.close();
  await sleep(1500);
  await tv.screenshot({ path: OUT + '/11-tv-drawer-offline.png' });
  const a2 = await a.ctx.newPage();
  a2.on('pageerror', (e) => errors.push('Connor2: ' + e.message));
  a2.on('dialog', (d) => d.accept());
  await a2.goto(url);
  await a2.waitForSelector('#scrDraw:not(.hidden)', { timeout: 6000 });
  await sleep(600);
  const restored = await a2.evaluate(() => document.getElementById('pad').toDataURL().length);
  await a2.screenshot({ path: OUT + '/12-phone-drawer-rejoined.png' });
  console.log('restored canvas data length:', restored);

  // Host pauses from the menu.
  await a2.click('#menuBtn');
  await a2.screenshot({ path: OUT + '/13-phone-host-menu.png' });
  await a2.click('.sheet-btn[data-a="pause"]');
  await sleep(500);
  await tv.screenshot({ path: OUT + '/14-tv-paused.png' });
  await a2.click('#resumeBtn');
  await sleep(300);

  // Drawer skips; next turn goes to Sam.
  await a2.click('#skipBtn');
  await sleep(1000);
  await tv.screenshot({ path: OUT + '/15-tv-turn-end.png' });
  await b.p.screenshot({ path: OUT + '/16-phone-next-up.png' });
  await b.p.waitForSelector('#scrDraw:not(.hidden)', { timeout: 16000 });
  const samCanvasEmpty = await b.p.evaluate(() => window.document.getElementById('pad').width > 0);
  console.log('Sam is drawing now:', samCanvasEmpty);

  // Host removes Ella.
  await a2.click('#menuBtn');
  await a2.click('.sheet-btn[data-a="sound"]');
  await sleep(300);
  console.log('TV sound after toggle:', await tv.evaluate(() => window.__dn.settings.sound));
  await a2.click('.prow button.danger >> nth=1');
  await sleep(600);
  await c.p.screenshot({ path: OUT + '/17-phone-removed.png' });
  await tv.screenshot({ path: OUT + '/18-tv-after-remove.png' });

  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); console.log('ERRORS:', errors); process.exit(1); });
