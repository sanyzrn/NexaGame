import { expect, test, type Page } from '@playwright/test';

/**
 * Mobile regression: عصر غزنوی — فیل‌دیو جنگی.
 *
 * Runs against the production build at a 390×844 touch viewport. The QA hooks (`?qa=1`,
 * `?god=1`) are used only to reach the boss and set up the short fight; the neck shot,
 * the flank opening and the full team finisher are driven through real touch input.
 *
 * What this pins:
 * - on the first wind-up the neck cue sits below the boss health bar (the 2026-12 mobile fix);
 * - a real arrow into the exposed neck crashes him and opens the flank;
 * - the real touch finisher (held until every segment is lit) reaches the Result screen;
 * - no uncaught browser errors.
 */
const GAME_URL = '/?era=ghaznavid&god=1&qa=1&perf=0&omen=&mood=day';
const DESIGN = { width: 1080, height: 1920 } as const;
const START_BUTTON = { x: 540, y: 1430 } as const;
const FINISHER_RING = { x: 540, y: 1540 } as const;

interface TouchDriver {
  start: (x: number, y: number) => Promise<void>;
  end: () => Promise<void>;
}

interface CueInfo {
  phase: string;
  open: boolean;
  flank: boolean;
  hintShown: boolean;
  cue: { x: number; y: number };
  cueGlowTop: number;
  cueGlowVisible: boolean;
  cueGlowAlpha: number;
  bar: { left: number; right: number; top: number; bottom: number } | null;
  aimEnabled: boolean;
  aimCooldown: number;
  hp: number;
  maxHp: number;
  cueText: string;
  cueVisible: boolean;
}

/** Real CDP touch events: the game sees a finger, not synthetic pointer objects. */
async function createTouch(page: Page): Promise<TouchDriver> {
  const cdp = await page.context().newCDPSession(page);
  return {
    async start(x, y) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }],
      });
    },
    async end() {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
  };
}

/** Design px (1080×1920) → CSS px inside the letterboxed canvas. */
async function designToViewport(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('#game > canvas').boundingBox();
  if (!box) throw new Error('Game canvas is not laid out');
  return {
    x: box.x + (x / DESIGN.width) * box.width,
    y: box.y + (y / DESIGN.height) * box.height,
  };
}

async function tapDesign(page: Page, touch: TouchDriver, x: number, y: number): Promise<void> {
  const p = await designToViewport(page, x, y);
  await touch.start(p.x, p.y);
  await touch.end();
}

async function readCue(page: Page): Promise<CueInfo> {
  return page.evaluate(() => {
    const w = window as unknown as { __game: any; __elephant: any };
    const game = w.__game;
    const gs = game.scene.getScene('Game');
    const hs = game.scene.getScene('Hud');
    const boss = gs.boss;
    const cam = gs.cameras.main;
    const world = boss.gemPoint({ x: 0, y: 0 });
    const glow = boss.gemHalo.getBounds();
    const bar = hs.bar ? hs.bar.getBounds() : null;
    return {
      phase: w.__elephant.phase(),
      open: w.__elephant.open(),
      flank: w.__elephant.flank(),
      hintShown: w.__elephant.hintShown(),
      cue: {
        x: (world.x - cam.worldView.x) * cam.zoom,
        y: (world.y - cam.worldView.y) * cam.zoom,
      },
      cueGlowTop: (glow.top - cam.worldView.y) * cam.zoom,
      cueGlowVisible: boss.gemHalo.visible,
      cueGlowAlpha: boss.gemHalo.alpha,
      bar: bar ? { left: bar.left, right: bar.right, top: bar.top, bottom: bar.bottom } : null,
      aimEnabled: gs.aim.enabled,
      aimCooldown: gs.aim.cooldownLeft,
      hp: boss.brain.hp,
      maxHp: boss.brain.maxHp,
      cueText: w.__elephant.cue() as string,
      cueVisible: w.__elephant.cueVisible() as boolean,
    };
  });
}

test('Ghaznavid boss: neck cue below the bar, flank opens, finisher reaches Result', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.addInitScript(() => {
    const w = window as unknown as { __smokeErrors?: string[] };
    w.__smokeErrors = [];
    window.addEventListener('error', (e) => w.__smokeErrors?.push(e.message));
    window.addEventListener('unhandledrejection', (e) => w.__smokeErrors?.push(String(e.reason)));
  });

  await page.goto(GAME_URL);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return !!w.__game?.scene.isActive('Title');
  });
  // Wait for the title button's entrance tween, not a clock: its hit area has no size until then.
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const t = w.__game?.scene.getScene('Title');
    const button = t?.layer?.find((o: any) => o.type === 'Container' && o.y === 1430 && o.input);
    return !!button && button.scaleY > 0.9;
  }, null, { timeout: 30_000 });

  // Start the run with a real touch tap. ?god=1 skips the tutorial and marks this as a test run,
  // so no score is submitted and the boss intro can be skipped.
  const touch = await createTouch(page);
  await tapDesign(page, touch, START_BUTTON.x, START_BUTTON.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return gs?.mode === 'play' && gs.pendingStart === false;
  }, null, { timeout: 30_000 });

  // QA setup: skip the era's waves and bring the Ghaznavid boss up. Everything after this
  // point is the real fight path.
  await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    gs.waves.stop();
    for (const e of gs.waves.enemies) e.vanish();
    gs.startBossIntro();
  });
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').boss.inIntro === true;
  }, null, { timeout: 20_000 });

  // Skip the cinematic (the QA test path) so the fight starts with the bar visible.
  await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    w.__game.scene.getScene('Game').boss.skipIntro();
  });
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    const hs = w.__game?.scene.getScene('Hud');
    return gs?.boss.brain.state === 'phase1' && hs?.bar && hs.bar.y > 200;
  }, null, { timeout: 20_000 });

  // First telegraph. The neck cue is the gold glow at the boss's neck while the plates are open.
  await page.waitForFunction(() => {
    const w = window as unknown as { __elephant?: any };
    return w.__elephant?.phase() === 'windup';
  }, null, { timeout: 30_000 });

  const cue = await readCue(page);
  expect(cue.phase).toBe('windup');
  expect(cue.open).toBe(true);
  expect(cue.hintShown).toBe(true);
  expect(cue.bar).not.toBeNull();
  // The mobile regression: the cue is fully below the boss health bar and on-screen.
  expect(cue.cueGlowVisible).toBe(true);
  expect(cue.cueGlowAlpha).toBeGreaterThan(0.1);
  expect(cue.cue.y).toBeGreaterThan(cue.bar!.bottom + 8);
  expect(cue.cueGlowTop).toBeGreaterThan(cue.bar!.bottom);
  expect(cue.cue.x).toBeGreaterThan(0);
  expect(cue.cue.x).toBeLessThan(DESIGN.width);
  expect(cue.cue.y).toBeLessThan(DESIGN.height);
  expect(cue.aimEnabled).toBe(true);
  expect(cue.aimCooldown).toBeLessThanOrEqual(0);
  // The barding cue chip under the boss bar names the open neck in words, not only in glow.
  expect(cue.cueVisible).toBe(true);
  expect(cue.cueText).toContain('گردن');

  // Test setup: one real neck arrow will be the last hit that reaches the finisher trigger.
  await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const boss = gs.boss;
    boss.brain.hp = Math.round(boss.brain.maxHp * 0.1) + 1;
    gs.hud.setBossHp(boss.brain.hpPct);
  });

  // Aim at the exposed neck and release: a real touch, a real arrow.
  const neck = await readCue(page);
  const neckPoint = await designToViewport(page, neck.cue.x, neck.cue.y);
  await touch.start(neckPoint.x, neckPoint.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').aim.aiming === true;
  }, null, { timeout: 5_000 });
  await touch.end();

  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any; __elephant?: any };
    const gs = w.__game?.scene.getScene('Game');
    return gs?.boss.neckStaggered === true && w.__elephant?.phase() === 'crash' && w.__elephant?.flank() === true;
  }, null, { timeout: 15_000 });

  const flank = await readCue(page);
  expect(flank.phase).toBe('crash');
  expect(flank.flank).toBe(true);
  expect(flank.open).toBe(false);
  // The neck shot was the last hit before the finisher, so the HUD cue has handed over to it:
  // the chip is hidden while the Arrow of Arash owns the screen.
  expect(flank.cueVisible).toBe(false);
  // The real neck arrow did damage (and crossed the finisher threshold), it did not just change pose.
  expect(flank.hp).toBeLessThan(neck.hp);

  // The real neck hit also crossed the 10% floor: the finisher is now on screen, not called directly.
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return !!gs?.finisher && gs.finisher.phase === 'waiting' && gs.finisher.ringIn >= 0.6;
  }, null, { timeout: 10_000 });

  // Hold the real finisher ring until every group segment has landed, then release.
  const ring = await designToViewport(page, FINISHER_RING.x, FINISHER_RING.y);
  await touch.start(ring.x, ring.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').finisher?.phase === 'holding';
  }, null, { timeout: 5_000 });
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').finisher?.phase === 'ready';
  }, null, { timeout: 30_000 });
  await touch.end();

  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const g = w.__game;
    const r = g?.scene.getScene('Result');
    return g?.scene.isActive('Result') && r?.d?.stats?.won === true && r.d.era.id === 'ghaznavid';
  }, null, { timeout: 30_000 });

  const result = await page.evaluate(() => {
    const w = window as unknown as { __game: any; __smokeErrors?: string[] };
    const r = w.__game.scene.getScene('Result');
    const gs = w.__game.scene.getScene('Game');
    return {
      won: r.d.stats.won as boolean,
      reachedBoss: r.d.stats.reachedBoss as boolean,
      era: r.d.era.id as string,
      neckHit: gs.boss.neckStaggered as boolean,
      pageErrors: w.__smokeErrors ?? [],
    };
  });
  expect(result.won).toBe(true);
  expect(result.reachedBoss).toBe(true);
  expect(result.era).toBe('ghaznavid');
  expect(result.neckHit).toBe(true);
  expect(result.pageErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
