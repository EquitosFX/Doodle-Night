// Telephone and Fake Out end-to-end with three phones (server on :8080).
const { chromium } = require('playwright-core');
const fs = require('fs');
const OUT = '/tmp/shots6';
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:8080';
const SPEED = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const shot = async (page, name) => page.screenshot({ path: OUT + '/' + name + '.png' });

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell' });
  const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  tv.on('pageerror', (e) => errors.push('TV: ' + e.message));
  tv.on('console', (m) => { if (m.type() === 'error') errors.push('TV console: ' + m.text()); });
  await tv.goto(BASE + '/tv/?speed=' + SPEED);
  await sleep(800);
  const phones = {};
  async function phone(pid, name, colour, face, hat) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Wake Lock/.test(m.text())) errors.push(name + ' console: ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    await p.goto(BASE + '/');
    await p.waitForSelector('#scrJoin:not(.hidden)');
    await p.fill('#nameInput', name);
    await p.click('#colourPick .swatch[data-i="' + colour + '"]');
    await p.click('#facePick .face[data-i="' + face + '"]');
    await p.click('#lookTabs button[data-tab="hat"]');
    await p.click('#facePick .face[data-i="' + hat + '"]');
    await p.click('#joinBtn');
    await p.waitForSelector('#scrLobby:not(.hidden)');
    phones[pid] = p;
  }
  await phone(1, 'Connor', 0, 3, 11);
  await phone(2, 'Sam', 5, 1, 2);
  await phone(3, 'Ella', 8, 6, 7);
  const host = phones[1];
  const tvState = () => tv.evaluate(() => ({ phase: window.__dn.game.phase, step: window.__dn.tel.step, rv: window.__dn.tel.rv, fkIdx: window.__dn.fk.idx }));
  const waitPhase = async (ph, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await tvState()).phase === ph) return true; await sleep(100); } throw new Error('never reached ' + ph); };
  async function scribble(p, seed) {
    await p.waitForSelector('#scrDraw:not(.hidden)');
    const box = await p.$eval('#pad', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    await p.mouse.move(box.x + box.w * 0.2, box.y + box.h * 0.4); await p.mouse.down();
    for (let i = 1; i <= 10; i++) await p.mouse.move(box.x + box.w * (0.2 + i * 0.06), box.y + box.h * (0.45 + Math.sin(i + seed) * 0.2), { steps: 3 });
    await p.mouse.up();
    await sleep(100);
  }

  // ---------- Settings: Telephone, a category, announcer, speed round shown only in Classic
  await host.click('#settingsBtn');
  await host.click('.seg[data-k="mode"] button[data-v="telephone"]'); await sleep(250);
  await host.click('.cat[data-cat="animals"]'); await sleep(250);
  await shot(host, '01-phone-settings-telephone');
  await host.click('.sheet-btn.close'); await sleep(300);
  await shot(tv, '02-tv-lobby-telephone');

  // ---------- Telephone
  await host.click('#startBtn');
  await waitPhase('tWrite');
  await sleep(1900);
  const phrases = { 1: 'a cat on a skateboard', 2: 'grandma doing karate', 3: 'a shark in a bath' };
  for (const pid of [1, 2, 3]) {
    const p = phones[pid];
    await p.waitForSelector('#scrTask:not(.hidden)');
    await p.fill('#taskInput', phrases[pid]);
    if (pid === 1) await shot(p, '03-phone-tel-write');
    await p.click('#taskSend');
  }
  await sleep(200);
  await shot(tv, '04-tv-tel-progress');
  await waitPhase('tDraw');
  await sleep(300);
  for (const pid of [1, 2, 3]) {
    await scribble(phones[pid], pid);
    if (pid === 1) await shot(phones[1], '05-phone-tel-draw');
    await phones[pid].click('#doneDrawBtn');
  }
  await waitPhase('tGuess');
  await sleep(500);
  await shot(phones[2], '06-phone-tel-guess');
  for (const pid of [1, 2, 3]) {
    await phones[pid].fill('#taskInput', ['a wiggly snake', 'my ex', 'mountains'][pid - 1]);
    await phones[pid].click('#taskSend');
  }
  await waitPhase('tReveal');
  await sleep(1900 + 2300 / SPEED);
  await shot(tv, '07-tv-tel-reveal-text');
  await phones[2].click('#reactBar .react-btn[data-i="0"]');
  await host.click('#modeHost button[data-a="mNext"]');
  await sleep(500);
  await shot(tv, '08-tv-tel-reveal-drawing');
  await phones[3].click('#reactBar .react-btn[data-i="0"]');
  await sleep(200);
  await shot(host, '09-phone-tel-reveal-host');
  for (let i = 0; i < 20; i++) { const st = await tvState(); if (st.rv.done) break; await host.click('#modeHost button[data-a="mNext"]').catch(() => {}); await sleep(350); }
  await sleep(500);
  await shot(tv, '10-tv-tel-done');
  const chains = await tv.evaluate(() => window.__dn.tel.chains.map((c) => c.entries.map((e) => e.type === 'text' ? e.text : '[drawing ' + e.ops.length + ' ops]').join(' → ')));
  chains.forEach((c) => console.log('chain:', c));
  console.log('hall of fame after telephone:', await tv.evaluate(() => window.__dn.hof().length));

  // ---------- Fake Out
  await host.click('#modeHost button[data-a="toLobby"]');
  await waitPhase('lobby');
  await sleep(1200);
  await host.click('#settingsBtn');
  await host.click('.seg[data-k="mode"] button[data-v="fakeout"]'); await sleep(250);
  await host.click('.sheet-btn.close'); await sleep(300);
  await host.click('#startBtn');
  await waitPhase('fDraw');
  await sleep(1900);
  await shot(phones[2], '11-phone-fake-draw-prompt');
  for (const pid of [1, 2, 3]) { await scribble(phones[pid], pid * 2); await phones[pid].click('#doneDrawBtn'); }
  const items = await tv.evaluate(() => window.__dn.fk.items.map((i) => ({ pid: i.pid, prompt: i.prompt })));
  console.log('fake out prompts:', items.map((i) => i.pid + ': ' + i.prompt).join(' | '));
  for (let k = 0; k < items.length; k++) {
    await waitPhase('fLie');
    await sleep(600);
    const item = items[k];
    const writers = [1, 2, 3].filter((pid) => pid !== item.pid);
    // First writer tries the real title (should be refused), then writes a lie.
    const w0 = phones[writers[0]];
    await w0.waitForSelector('#scrTask:not(.hidden)');
    await w0.fill('#taskInput', item.prompt.toUpperCase());
    await w0.click('#taskSend');
    await w0.waitForSelector('#taskError:not(.hidden)', { timeout: 3000 });
    if (k === 0) { console.log('real-title attempt says:', await w0.textContent('#taskError')); await shot(w0, '12-phone-fake-lie-refused'); }
    const lies = ['a hairy potato', 'my nan on a monday', 'the queen of spaghetti', 'a lost sock', 'two ducks in a coat', 'the end of the world'];
    for (const [j, pid] of writers.entries()) { await phones[pid].fill('#taskInput', lies[(k * 2 + j) % lies.length]); await phones[pid].click('#taskSend'); }
    if (k === 0) { await sleep(200); await shot(tv, '13-tv-fake-lie'); }
    await waitPhase('fVote');
    await sleep(500);
    if (k === 0) { await shot(tv, '14-tv-fake-vote'); await shot(phones[writers[0]], '15-phone-fake-vote'); }
    for (const pid of writers) {
      const opts = await phones[pid].$$eval('.vote-opt', (b) => b.map((x) => ({ i: +x.dataset.i, dis: x.disabled, text: x.textContent })));
      // one voter picks the real title, the other picks the first lie they can
      const real = opts.find((o) => o.text.toLowerCase().indexOf(item.prompt.toLowerCase()) >= 0);
      const pick = (pid === writers[0] && real) ? real : opts.find((o) => !o.dis && o !== real) || real;
      await phones[pid].click('.vote-opt[data-i="' + pick.i + '"]');
    }
    await waitPhase('fResult');
    await sleep(2800 / SPEED * 2 + 300);
    if (k === 0) { await shot(tv, '16-tv-fake-result'); await shot(phones[writers[1]], '17-phone-fake-result'); }
  }
  await waitPhase('final', 30000);
  await sleep(9500);
  await shot(tv, '18-tv-fake-final');
  const fin = await tv.evaluate(() => window.__dn.players().map((p) => [p.name, p.score, 'fooled ' + p.fooled, 'found ' + p.found]));
  console.log('fake out final:', JSON.stringify(fin));
  console.log('stats saved:', await tv.evaluate(() => Object.values(window.__dn.stats()).map((s) => s.name + ' ' + s.games + 'g ' + s.wins + 'w').join(', ')));
  console.log('hall of fame:', await tv.evaluate(() => window.__dn.hof().map((h) => h.word + ' by ' + h.artist).join(' | ')));

  // Hall of Fame and leaderboard from the host phone
  await host.click('#toLobbyBtn');
  await waitPhase('lobby');
  await sleep(1500);
  await shot(host, '19-phone-lobby-stats');
  await host.click('#hofBtn'); await sleep(900);
  await shot(tv, '20-tv-hof');
  await host.click('#boardBtn'); await sleep(700);
  await shot(tv, '21-tv-leaderboard');
  await host.click('#boardBtn'); await sleep(400);
  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message); console.log('ERRORS:', errors); process.exit(1); });
