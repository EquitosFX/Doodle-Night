// Phase 3 end-to-end (game + podium + gallery + remote menu): settings, writing words, two full rounds of pick/draw/guess, final scores.
// Run: NODE_PATH=/tmp/npmdl/node_modules node dev/playtest2.js   (server on :8080)
const { chromium } = require('playwright-core');
const fs = require('fs');
const OUT = '/tmp/shots5';
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:8080';
const SPEED = 6;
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
  async function phone(name, colour, face) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Wake Lock/.test(m.text())) errors.push(name + ' console: ' + m.text()); });
    p.on('dialog', (d) => d.accept());
    await p.goto(BASE + '/');
    await p.waitForSelector('#scrJoin:not(.hidden)');
    await sleep(2000); // people take a moment to type: the join screen must stay usable
    if (!(await p.$eval('#reconnect', (e) => e.classList.contains('hidden')))) errors.push(name + ': reconnect box covering the join screen');
    await p.fill('#nameInput', name);
    await p.click('#colourPick .swatch[data-i="' + colour + '"]');
    await p.click('#facePick .face[data-i="' + face + '"]');
    await p.click('#lookTabs button[data-tab="hat"]');
    await p.click('#facePick .face[data-i="' + ((face * 3 + 2) % 13) + '"]');
    await p.click('#lookTabs button[data-tab="extra"]');
    await p.click('#facePick .face[data-i="' + ((face + 1) % 9) + '"]');
    if (name === 'Connor') await shot(p, '00-phone-join-style');
    await p.click('#joinBtn');
    await p.waitForSelector('#scrLobby:not(.hidden)');
    return p;
  }
  phones[1] = await phone('Connor', 0, 3);
  phones[2] = await phone('Sam', 5, 1);
  phones[3] = await phone('Ella', 8, 6);
  const host = phones[1];
  // Lobby emotes.
  await phones[2].click('#emoteBar .emote-btn[data-i="0"]');
  await phones[3].click('#emoteBar .emote-btn[data-i="2"]');
  await sleep(350);
  await shot(tv, '00b-tv-lobby-emotes');
  await shot(phones[2], '00c-phone-lobby-emotes');

  // Host settings: 2 rounds, 3 words each.
  await host.click('#settingsBtn');
  await host.click('.seg[data-k="rounds"] button[data-v="2"]');
  await sleep(200);
  await host.click('.seg[data-k="wordsEach"] button[data-v="3"]');
  await sleep(300);
  await shot(host, '01-phone-settings');
  await host.click('.sheet-btn.close');
  await sleep(300);
  await shot(tv, '02-tv-lobby-settings');

  // Start: writing phase.
  await host.click('#startBtn');
  await sleep(2200);
  const words = {
    1: [['cat', 'easy'], ['lighthouse', 'medium'], ['time travel', 'hard']],
    2: [['pizza', 'easy'], ['volcano', 'medium'], ['déjà vu', 'hard']],
    3: [['frog', 'easy'], ['roller coaster', 'medium'], ['black hole', 'hard']]
  };
  async function writeWords(pid, list) {
    const p = phones[pid];
    await p.waitForSelector('#scrWrite:not(.hidden)');
    const inputs = await p.$$('.word-input');
    for (let i = 0; i < list.length; i++) {
      await inputs[i].fill(list[i][0]);
      await p.click('.write-row[data-i="' + i + '"] .dp[data-d="' + list[i][1] + '"]');
    }
  }
  await writeWords(1, words[1]);
  await writeWords(2, words[2]);
  // Ella first tries something rude, gets told off, then fixes it.
  await writeWords(3, [['frog', 'easy'], ['shit', 'medium'], ['black hole', 'hard']]);
  await phones[3].click('#writeDoneBtn');
  await phones[3].waitForSelector('#writeError:not(.hidden)', { timeout: 3000 });
  const rudeMsg = await phones[3].textContent('#writeError');
  await shot(phones[3], '03-phone-write-error');
  await writeWords(3, words[3]);
  await phones[1].click('#writeDoneBtn');
  await sleep(400);
  await shot(tv, '04-tv-writing');
  await shot(phones[1], '05-phone-write-done');
  await phones[2].click('#writeDoneBtn');
  await phones[3].click('#writeDoneBtn');
  console.log('rude word message:', rudeMsg);

  // Play turns until the final screen.
  const tvState = () => tv.evaluate(() => {
    const g = window.__dn.game;
    return { phase: g.phase, drawer: g.drawerPid, word: g.word && g.word.text, author: g.word && g.word.author, round: g.round, turnId: g.turnId,
      scores: window.__dn.players().map((p) => [p.name, p.score]), pool: window.__dn.pool().length };
  });
  let turns = 0, firstTurnShots = false, seenRoundBanner = false;
  const log = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 160000) {
    const s = await tvState();
    if (s.phase === 'final') break;
    if (s.phase === 'roundIntro' && !seenRoundBanner && s.round === 1) {
      await sleep(400); await shot(tv, '06-tv-round2-banner'); seenRoundBanner = true;
    }
    if (s.phase !== 'pick') { await sleep(80); continue; }
    turns++;
    const dp = phones[s.drawer];
    await dp.waitForSelector('#scrPick:not(.hidden) .pick-card', { timeout: 5000 });
    if (!firstTurnShots) { await shot(dp, '07-phone-pick'); await shot(tv, '08-tv-choosing'); }
    const cards = await dp.$$eval('.pick-card', (els) => els.map((e) => ({ id: e.dataset.id, word: e.querySelector('.pc-word').textContent, diff: e.className })));
    { global.__offered = global.__offered || []; const seen = new Set(global.__offered); cards.forEach((c) => { if (seen.has(c.word)) console.log('REPEATED OFFER:', c.word); }); cards.forEach((c) => global.__offered.push(c.word)); console.log('offered:', cards.map((c) => c.word).join(' / ')); }
    // Pick the hardest card.
    await dp.click('.pick-card:last-child');
    await dp.waitForSelector('#scrDraw:not(.hidden)', { timeout: 6000 });
    const st = await tvState();
    const word = st.word, author = st.author;
    log.push({ turn: turns, round: st.round + 1, drawer: s.drawer, word, author, cards: cards.map((c) => c.word).join(' / ') });
    if (!firstTurnShots) {
      // Shape tools: rectangle, then circle, then a line.
      const bx = await dp.$eval('#pad', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
      const drag = async (a, b) => { await dp.mouse.move(bx.x + bx.w * a[0], bx.y + bx.h * a[1]); await dp.mouse.down(); await dp.mouse.move(bx.x + bx.w * b[0], bx.y + bx.h * b[1], { steps: 8 }); await dp.mouse.up(); await sleep(60); };
      await dp.click('#shapeBtn'); // line... tap again for rect
      await dp.click('#shapeBtn');
      await drag([0.15, 0.55], [0.85, 0.9]);
      await dp.click('#shapeBtn');
      await drag([0.62, 0.08], [0.9, 0.3]);
      await dp.click('#shapeBtn');
      await drag([0.1, 0.2], [0.5, 0.45]);
      await dp.click('.tool[data-tool="pen"]');
      console.log('shape ops on TV:', await tv.evaluate(() => window.__dn.surface.ops.map((o) => o.k + (o.p ? o.p.length / 2 : '')).join(',')));
    }
    // Draw a quick squiggle.
    const box = await dp.$eval('#pad', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    await dp.mouse.move(box.x + box.w * 0.2, box.y + box.h * 0.5); await dp.mouse.down();
    for (let i = 1; i <= 12; i++) await dp.mouse.move(box.x + box.w * (0.2 + i * 0.05), box.y + box.h * (0.5 + Math.sin(i) * 0.15), { steps: 3 });
    await dp.mouse.up();
    // Guessers: wrong, close (typo), then right.
    const guessers = [1, 2, 3].filter((pid) => pid !== s.drawer && pid !== author);
    for (const pid of guessers) {
      const p = phones[pid];
      await p.waitForSelector('#guessArea:not(.hidden)', { timeout: 4000 });
      await p.fill('#guessInput', 'banana boat');
      await p.click('#guessBtn');
      await sleep(400);
      const typo = word.length > 4 ? word.slice(0, -1) + (word.slice(-1) === 'x' ? 'y' : 'x') : null;
      if (typo) { await p.fill('#guessInput', typo); await p.click('#guessBtn'); await sleep(400); }
    }
    if (!firstTurnShots) {
      await sleep(200);
      await shot(tv, '09-tv-guessing');
      await shot(phones[guessers[0]], '10-phone-close');
      if (author && phones[author]) await shot(phones[author], '11-phone-author');
      await shot(dp, '12-phone-drawer');
      await sleep(10);
    }
    for (const pid of guessers) {
      const p = phones[pid];
      await p.fill('#guessInput', 'The ' + word.toUpperCase().replace(/ /g, '-'));
      await p.click('#guessBtn');
      await sleep(380);
    }
    if (!firstTurnShots) {
      await sleep(150);
      await shot(phones[guessers[0]], '13-phone-got-it');
      await phones[guessers[0]].click('#reactBar .react-btn[data-i="0"]');
    }
    // Wait for the reveal.
    for (let i = 0; i < 60; i++) { if ((await tvState()).phase === 'reveal') break; await sleep(80); }
    if (!firstTurnShots) {
      await sleep(700);
      await shot(tv, '14-tv-reveal');
      await shot(phones[guessers[0]], '15-phone-reveal');
      firstTurnShots = true;
    }
    log[log.length - 1].scores = (await tvState()).scores.map((x) => x.join(' ')).join(', ');
  }
  // Podium sequence (timings are divided by SPEED on the TV; the curtain is not).
  await sleep(1900 + 4200); await shot(tv, '16a-tv-podium-early');
  await sleep(3000); await shot(tv, '16b-tv-podium-winner');
  await sleep(3500); await shot(tv, '16c-tv-podium-awards');
  await shot(phones[1], '17-phone-final-host');
  await shot(phones[2], '18-phone-final');
  const fin = await tvState();
  console.log('turns played:', turns, '| final phase:', fin.phase);
  log.forEach((l) => console.log(JSON.stringify(l)));
  console.log('final:', fin.scores);
  console.log('own-word violations:', log.filter((l) => l.author === l.drawer).length);
  console.log('gallery size:', await tv.evaluate(() => window.__dn.game.gallery.length));

  // Host opens the gallery; replay mid-way, then flick to the next one.
  await phones[1].click('#galleryBtn');
  await sleep(450); await shot(tv, '19a-tv-gallery-replaying');
  await sleep(1400); await shot(tv, '19b-tv-gallery-done');
  await shot(phones[1], '20-phone-gallery-controls');
  await phones[1].click('#galNext');
  await sleep(300);
  console.log('gallery index after next:', await tv.evaluate(() => window.__dn.game.galleryIndex));

  // A player saves their drawings.
  await phones[2].click('#saveBtn');
  await phones[2].waitForSelector('.my-drawings img', { timeout: 4000 });
  await sleep(300);
  await shot(phones[2], '21-phone-my-drawings');
  console.log('saved drawings offered:', await phones[2].$$eval('.md-save', (a) => a.map((x) => x.getAttribute('download')).join(', ')));
  await phones[2].click('.sheet-btn.close');

  // Remote control: open the menu with OK, turn the music up, close it with Back.
  await tv.keyboard.press('Enter');
  await sleep(300);
  await shot(tv, '22-tv-menu');
  for (let i = 0; i < 8; i++) {
    const label = await tv.$eval('.tvm-item.focus .lbl', (e) => e.textContent);
    if (label.startsWith('🎵')) break;
    await tv.keyboard.press('ArrowDown');
  }
  const before = await tv.evaluate(() => window.__dn.settings.music);
  await tv.keyboard.press('ArrowRight');
  await sleep(200);
  console.log('music level via remote:', before, '->', await tv.evaluate(() => window.__dn.settings.music), '| phone sees:', await phones[1].evaluate(() => 1));
  await tv.keyboard.press('Escape');
  await sleep(200);
  console.log('menu closed:', await tv.$eval('#tvMenu', (e) => e.classList.contains('hidden')));

  // Play again goes back through the lobby into writing.
  await phones[1].click('#playAgainBtn');
  await sleep(3500);
  console.log('after play again, TV phase:', (await tvState()).phase, '| gallery cleared:', await tv.evaluate(() => window.__dn.game.gallery.length === 0));
  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); console.log('ERRORS:', errors); process.exit(1); });
