/**
 * Khwarazmian full-run driver (QA evidence, not part of the suite).
 *
 * One end-to-end Normal run at 390x844 with real CDP touch: no god flag, no wave skips, no HP
 * writes, no invulnerability. State is read through the read-only `?qa=1` handle; every shot,
 * blessing pick, finisher hold and chapter tap is a real finger.
 *
 * Run against the production build: `npm run build && npm run preview -- --port 4173` then
 * `node qa-evidence/khwarazmian/full-run-driver.mjs`. It writes attempt.json + run.log to QA_OUT
 * and prints one JSON event per line.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(new URL('../../package.json', import.meta.url));
const { chromium } = require('playwright-core');

// Output folder: point QA_OUT anywhere writable (defaults to ./out beside this file).
const OUT = process.env.QA_OUT ?? new URL('./out', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
fs.mkdirSync(OUT, { recursive: true });
const events = [];
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
const secs = () => Number(now().toFixed(1));

function note(kind, extra = {}) {
  const e = { at: secs(), kind, ...extra };
  events.push(e);
  fs.writeFileSync(path.join(OUT, 'run.log'), events.map((x) => JSON.stringify(x)).join('\n') + '\n');
  console.log(JSON.stringify(e));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ args: ['--disable-3d-apis'] });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  hasTouch: true,
  isMobile: true,
  locale: 'fa-IR',
});
await context.addInitScript(() => {
  try {
    localStorage.setItem('darafsh.tutorialDone', '1');
    localStorage.setItem('darafsh.bossIntroSeen', '1');
  } catch {
    /* ignore */
  }
});
const page = await context.newPage();
page.on('pageerror', (err) => note('pageerror', { message: String(err.message).slice(0, 300) }));
page.on('console', (m) => {
  if (m.type() === 'error') note('console.error', { message: m.text().slice(0, 300) });
});

const cdp = await context.newCDPSession(page);
const finger = {
  down: (x, y, id = 1) =>
    cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id, radiusX: 4, radiusY: 4, force: 1 }] }),
  move: (x, y, id = 1) =>
    cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id, radiusX: 4, radiusY: 4, force: 1 }] }),
  up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
};

const box = () => page.locator('#game > canvas').boundingBox();
async function toCss(x, y) {
  const b = await box();
  if (!b) throw new Error('canvas not laid out');
  return { x: b.x + (x / 1080) * b.width, y: b.y + (y / 1920) * b.height };
}
async function tapDesign(x, y) {
  const p = await toCss(x, y);
  await finger.down(p.x, p.y);
  await sleep(40);
  await finger.up();
}

const state = () =>
  page.evaluate(() => {
    const g = window.__game;
    if (!g) return { ready: false };
    const active = (k) => g.scene.isActive(k);
    const gs = g.scene.getScene('Game');
    const r = g.scene.getScene('Result');
    const out = {
      ready: true, title: active('Title'), game: active('Game'), blessing: active('Blessing'),
      pause: active('Pause'), result: active('Result'),
    };
    if (out.game && gs) {
      out.mode = gs.mode;
      out.hearts = gs.hearts;
      out.wave = gs.waves?.info?.index ?? -1;
      out.reachedBoss = !!gs.reachedBoss;
      out.ended = !!gs.ended;
      out.defeated = !!gs.defeated;
      out.boss = gs.boss
        ? {
            state: gs.boss.state, hp: Math.round(gs.boss.brain.hp), maxHp: Math.round(gs.boss.brain.maxHp),
            ice: gs.boss.icePhase, open: !!gs.boss.iceOpen,
          }
        : null;
      out.finisher = gs.finisher?.phase ?? null;
      out.aiming = gs.aim.aiming;
      out.bow = { x: Math.round(gs.hero.bowX), y: Math.round(gs.hero.bowY) };
      out.iceOpenLeft = window.__ice ? Math.round(window.__ice.openLeft()) : 0;
      out.enemies = gs.waves.enemies
        .filter((e) => e.active)
        .map((e) => ({ id: e.id, type: e.type, x: Math.round(e.x), y: Math.round(e.y), r: Math.round(e.hitR), alive: e.alive }));
      out.gem = (() => {
        if (!gs.boss) return null;
        const p = gs.boss.gemPoint({ x: 0, y: 0 });
        return { x: Math.round(p.x), y: Math.round(p.y) };
      })();
    }
    if (out.result && r?.d) {
      out.won = r.d?.stats?.won ?? null;
      out.panelY = r.panel?.y ?? null;
    }
    return out;
  });

/**
 * One sweep of the real collider over the aim fan. Every leg of every flight is tested against
 * every enemy, so the shot that lands closest to the enemy nearest the hero wins. Shield-bearers
 * reject head-on arrivals exactly as the game does.
 */
const bestShot = () =>
  page.evaluate(() => {
    const gs = window.__game.scene.getScene('Game');
    const bow = { x: gs.hero.bowX, y: gs.hero.bowY };
    // Lead the walkers a little: the arrow takes ~0.4 s to cross the arena.
    const enemies = gs.waves.enemies
      .filter((e) => e.alive)
      .map((e) => ({ id: e.id, x: e.hitX, y: e.hitY + 40, r: e.hitR + 14, shield: e.type === 'shield' }));
    if (!enemies.length) return null;
    const RAD = Math.PI / 180;
    const pts = [];
    let best = null;
    for (let deg = -174; deg <= -6; deg += 1) {
      const dx = Math.cos(deg * RAD);
      const dy = Math.sin(deg * RAD);
      gs.collider.tracePath(bow.x, bow.y, dx, dy, 2, 2600, 1100, pts);
      for (let i = 2; i < pts.length; i += 2) {
        const x0 = pts[i - 2];
        const y0 = pts[i - 1];
        const x1 = pts[i];
        const y1 = pts[i + 1];
        const sx = x1 - x0;
        const sy = y1 - y0;
        const l2 = sx * sx + sy * sy || 1;
        const len = Math.sqrt(l2) || 1;
        const ny = sy / len;
        for (const e of enemies) {
          let t = ((e.x - x0) * sx + (e.y - y0) * sy) / l2;
          t = Math.max(0, Math.min(1, t));
          const d = Math.hypot(x0 + sx * t - e.x, y0 + sy * t - e.y);
          if (d > e.r + 6) continue;
          if (e.shield && -ny > Math.cos(50 * RAD)) continue;
          // Prefer the enemy closest to the hero (largest y), then the tightest line.
          const score = d + (1700 - e.y) * 0.02;
          if (!best || score < best.score) best = { score, d, y: e.y, id: e.id, dirX: dx, dirY: dy };
        }
      }
    }
    if (!best) return null;
    return { x: bow.x + best.dirX * 440, y: bow.y + best.dirY * 440, dist: Math.round(best.d), id: best.id };
  });

/** The bank line into the open ice heart: reflection paths only. */
const bankShot = () =>
  page.evaluate(() => {
    const gs = window.__game.scene.getScene('Game');
    if (!gs.boss?.iceOpen) return null;
    const bow = { x: gs.hero.bowX, y: gs.hero.bowY };
    const gem = gs.boss.gemPoint({ x: 0, y: 0 });
    const RAD = Math.PI / 180;
    const pts = [];
    let best = null;
    for (let deg = -174; deg <= -6; deg += 0.5) {
      const dx = Math.cos(deg * RAD);
      const dy = Math.sin(deg * RAD);
      gs.collider.tracePath(bow.x, bow.y, dx, dy, 2, 2600, 1100, pts);
      for (let i = 2; i < pts.length; i += 2) {
        if (i / 2 - 1 < 1) continue;
        const x0 = pts[i - 2];
        const y0 = pts[i - 1];
        const sx = pts[i] - x0;
        const sy = pts[i + 1] - y0;
        const l2 = sx * sx + sy * sy || 1;
        let t = ((gem.x - x0) * sx + (gem.y - y0) * sy) / l2;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(x0 + sx * t - gem.x, y0 + sy * t - gem.y);
        if (d > 46) continue;
        if (!best || d < best.d) best = { d, dirX: dx, dirY: dy };
      }
    }
    if (!best) return null;
    return { x: bow.x + best.dirX * 440, y: bow.y + best.dirY * 440, dist: Math.round(best.d) };
  });

async function waitFor(fn, timeoutMs, label) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await page.evaluate(fn);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${label}`);
    await sleep(40);
  }
}

async function aimReady() {
  try {
    await waitFor(() => {
      const gs = window.__game?.scene.getScene('Game');
      return !!gs && gs.aim.aiming === false && gs.aim.cooldownLeft <= 0 && gs.aim.enabled;
    }, 4000, 'aim ready');
    return true;
  } catch {
    return false;
  }
}

/**
 * One real-touch shot. The game clamps its frame step (min(delta, 50)), so the bow charges in game
 * time, not wall time: wait for the golden pulse instead of sleeping. Aim again while it draws.
 */
async function fire(planFn, label) {
  // All waiting happens inside the page (no per-poll round trips): the run needs the cadence.
  const ready = await page
    .waitForFunction(() => {
      const gs = window.__game?.scene.getScene('Game');
      return !!gs && gs.mode === 'play' && gs.aim.enabled && !gs.aim.aiming && gs.aim.cooldownLeft <= 0;
    }, null, { timeout: 2500, polling: 30 })
    .then(() => true)
    .catch(() => false);
  if (!ready) return { fired: false, error: 'not-ready' };
  const p = await planFn();
  if (!p) return { fired: false, plan: null };
  const a = await toCss(p.x, p.y);
  await finger.down(a.x, a.y);
  const outcome = await page
    .waitForFunction(() => {
      const gs = window.__game?.scene.getScene('Game');
      if (!gs) return 'gone';
      if (!gs.aim.aiming) return 'cancelled';
      if (!gs.aim.charging) return 'blocked';
      return gs.aim.state.phase === 'golden' ? 'golden' : false;
    }, null, { timeout: 8000, polling: 25 })
    .then((h) => h.jsonValue())
    .catch(() => 'timeout');
  await finger.up();
  if (outcome !== 'golden') return { fired: false, error: outcome, plan: p };
  return { fired: true, plan: p, phase: 'golden', label };
}

// ---------------------------------------------------------------- boot
await page.goto('http://127.0.0.1:4173/?era=khwarazmian&qa=1&perf=0&omen=&mood=day');
await waitFor(() => !!window.__game?.scene.isActive('Title'), 90_000, 'title');
await waitFor(() => {
  const t = window.__game?.scene.getScene('Title');
  const b = t?.layer?.find((o) => o.type === 'Container' && o.y === 1430 && o.input);
  return !!b && b.scaleY > 0.9;
}, 30_000, 'title button');
note('tap-start');
await tapDesign(540, 1430);
await waitFor(() => {
  const gs = window.__game?.scene.getScene('Game');
  return gs?.mode === 'play' && gs.pendingStart === false;
}, 30_000, 'play');
const chapter = await page.evaluate(() => {
  const gs = window.__game.scene.getScene('Game');
  return {
    era: gs.era.id, difficulty: window.__ice.difficulty(), taught: window.__ice.taught(),
    tutorial: !!gs.tutorial, testRun: !!gs.testRun, wave: gs.waves.info.index,
    hearts: gs.hearts, bossHp: Math.round(gs.boss?.brain?.maxHp ?? 0),
  };
});
note('chapter', chapter);
await page.evaluate(() => {
  const gs = window.__game.scene.getScene('Game');
  window.__qa = { waves: [], clears: [], hearts: [], bossIntroAt: null, iceOpenAt: [], banks: [] };
  gs.waves.onWaveStart.add((i) => window.__qa.waves.push({ wave: i.index, t: Math.round(performance.now()), hearts: gs.hearts }));
  gs.waves.onWaveCleared.add((i) => window.__qa.clears.push({ wave: i.index, t: Math.round(performance.now()), hearts: gs.hearts }));
  const ice = window.__ice;
  let lastOpen = false;
  window.__qaTimer = setInterval(() => {
    const open = ice.open();
    if (open !== lastOpen) {
      lastOpen = open;
      window.__qa.iceOpenAt.push({ open, t: Math.round(performance.now()), hp: Math.round(gs.boss.brain.hp) });
    }
    window.__qa.hearts.push(gs.hearts);
  }, 200);
});

// ---------------------------------------------------------------- the run
const DEADLINE = Date.now() + 13 * 60_000;
let shots = 0;
let banks = 0;
let lastWave = -2;
let lastHearts = 3;
let lastBossNote = '';
let lastTick = 0;
let lastMissNote = 0;
let lastFinNote = 0;
let resultSeen = null;
let idleSince = Date.now();

while (Date.now() < DEADLINE) {
  const s = await state();
  if (!s.ready) { await sleep(200); continue; }

  if (s.result) { resultSeen = s; break; }

  if (s.blessing) {
    const pick = await page.evaluate(() => {
      const b = window.__game.scene.getScene('Blessing');
      const rows = b.panel?.list?.filter((o) => o.type === 'Container' && Array.isArray(o.list) && o.list.some((c) => c.type === 'Zone'));
      const row = rows?.[0];
      return row ? { x: Math.round(b.panel.x + row.x), y: Math.round(b.panel.y + row.y), count: rows.length } : null;
    });
    note('blessing', pick ?? {});
    if (pick) { await tapDesign(pick.x, pick.y); await sleep(700); }
    continue;
  }

  if (s.pause) { note('pause-seen'); await tapDesign(540, 1180); await sleep(500); continue; }
  if (!s.game) { await sleep(200); continue; }

  if (secs() - lastTick > 4) {
    lastTick = secs();
    note('tick', {
      wave: s.wave, hearts: s.hearts, aiming: s.aiming, n: s.enemies.length,
      fin: s.finisher, boss: s.boss ? `${s.boss.state}/${s.boss.ice}/${s.boss.hp}` : null,
      proj: await page.evaluate(() => window.__game.scene.getScene('Game').projectiles.activeCount),
    });
  }
  if (s.wave !== lastWave) { lastWave = s.wave; note('wave', { wave: s.wave, hearts: s.hearts }); }
  if (s.hearts !== lastHearts) { note('hearts', { from: lastHearts, to: s.hearts, wave: s.wave }); lastHearts = s.hearts; }

  if (s.finisher) {
    if (s.finisher === 'waiting') {
      note('finisher', { phase: s.finisher });
      const ring = await toCss(540, 1540);
      await finger.down(ring.x, ring.y);
      try {
        await waitFor(() => window.__game.scene.getScene('Game').finisher?.phase === 'ready', 60_000, 'finisher ready');
      } catch (e) {
        note('finisher-error', { message: String(e) });
      } finally {
        await finger.up();
      }
      note('finisher-fired');
      await sleep(1200);
    } else {
      if (secs() - lastFinNote > 2) { lastFinNote = secs(); note('finisher-play', { phase: s.finisher }); }
      await sleep(200);
    }
    continue;
  }

  const bossNote = s.boss ? `${s.boss.state}/${s.boss.ice}/${s.boss.hp}` : 'none';
  if (bossNote !== lastBossNote) { lastBossNote = bossNote; if (s.boss) note('boss', s.boss); }

  const live = s.enemies.filter((e) => e.alive);
  if (live.length) {
    const r = await fire(bestShot, 'enemy');
    shots++;
    if (r.fired) {
      idleSince = Date.now();
      if (shots % 10 === 0) note('shot-sample', { shots, plan: r.plan, phase: r.phase });
    } else if (secs() - lastMissNote > 4) {
      lastMissNote = secs();
      note('shot-miss', { ordered: live.slice(0, 3).map((e) => e.type + '@' + e.y), error: r.error ?? null, plan: r.plan ?? null });
    }
    continue;
  }

  if (s.boss && s.boss.open && s.iceOpenLeft > 1500) {
    const r = await fire(bankShot, 'bank');
    shots++;
    if (r.fired) { banks++; note('bank-shot', { plan: r.plan, phase: r.phase, hp: s.boss.hp }); }
    continue;
  }

  // Nothing to shoot: let the boss take his time (intro, sealed heart).
  if (s.boss && (s.boss.state === 'intro' || s.boss.state === 'hidden')) { await sleep(250); continue; }
  await sleep(200);
}

// ---------------------------------------------------------------- the result
const final = await state();
await page.evaluate(() => clearInterval(window.__qaTimer));
const summary = {
  url: 'http://127.0.0.1:4173/?era=khwarazmian&qa=1&perf=0&omen=&mood=day',
  entry: 'chapter entry + read-only QA handle only; no god, no wave stop, no enemy removal, no HP writes, no invulnerability',
  device: '390x844 CSS, DPR 2, Chromium headless, Canvas2D (--disable-3d-apis), real CDP touch',
  startedAt: new Date(t0).toISOString(),
  durationSec: secs(),
  chapter,
  waveLog: await page.evaluate(() => {
    const qa = window.__qa;
    return {
      waves: qa.waves, clears: qa.clears,
      heartsMin: Math.min(...qa.hearts), iceWindows: qa.iceOpenAt.length,
    };
  }),
  ice: await page.evaluate(() => {
    const ice = window.__ice;
    return ice ? { bankHits: ice.bankHits(), lastBank: ice.lastBank(), heart: ice.heart(), pillarX: ice.pillarX(), dock: ice.dock() } : null;
  }),
  shots,
  banks,
  result: null,
  unverified: [],
  events: events.length,
};
if (final.result) {
  await page.evaluate(() => {
    const r = window.__game.scene.getScene('Result');
    r.fast = true;
    r.tweens.timeScale = 8;
  });
  await page.waitForFunction(() => {
    const r = window.__game.scene.getScene('Result');
    const find = (o) => !!o && (o.text === '⏳ زمان‌ها' || (Array.isArray(o.list) && o.list.some(find)));
    return !!r?.panel && find(r.panel);
  }, null, { timeout: 60_000 }).catch(() => null);
  summary.result = await page.evaluate(() => {
    const r = window.__game.scene.getScene('Result');
    const texts = [];
    const walk = (o) => {
      if (!o) return;
      if (typeof o.text === 'string' && o.text) texts.push(o.text);
      if (Array.isArray(o.list)) o.list.forEach(walk);
    };
    walk(r.panel);
    walk(r.unlockBanner);
    walk(r.unlockNote);
    const buttons = [];
    const findButtons = (o) => {
      if (!o) return;
      if (o.type === 'Container' && Array.isArray(o.list) && o.list.length === 3) buttons.push(o.list.map((c) => c.text ?? c.type).join('|'));
      if (Array.isArray(o.list)) o.list.forEach(findButtons);
    };
    findButtons(r.panel);
    return {
      won: r.d?.stats?.won ?? null, stars: r.d?.stats?.stars ?? null, score: r.d?.stats?.score ?? null,
      nextEra: r.d?.nextEra?.name ?? null, unlockedEra: r.d?.unlockedEra?.name ?? null,
      directEntry: !!r.d?.directEntry, banner: r.unlockBanner ? r.unlockBanner.visible : false,
      note: r.unlockNote?.text ?? null, texts,
    };
  });
} else {
  summary.result = { reached: false, finalState: final, atSec: secs() };
  summary.unverified.push('Result screen: the run did not finish');
}

fs.writeFileSync(path.join(OUT, 'attempt.json'), JSON.stringify(summary, null, 2));
note('done', { won: summary.result?.won ?? null, banks, shots });
await browser.close();
console.log('SUMMARY', JSON.stringify({ won: summary.result?.won ?? null, durationSec: summary.durationSec, shots, banks, waveLog: summary.waveLog }));
