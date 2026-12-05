import { expect, test, type Page } from '@playwright/test';

/**
 * Seljuk mobile regression: the caravan wind at 390×844 with touch.
 *
 * The run is shortened with the existing QA hooks (`?qa=1`, `?god=1`): the title tap, the neck of
 * the run, the boss setup and the finisher are all real input/gameplay. The smoke pins:
 * - the wave clock reaches warning → gust → calm and the HUD cue says so in words (not only hue);
 * - a calm-window arrow hurts the Desert Giant, while the same input during a gust is blocked;
 * - the real finisher reaches the Result screen with the Seljuk era and no uncaught page errors.
 */
const GAME_URL = '/?era=seljuk&god=1&qa=1&perf=0&omen=&mood=day';
const DESIGN = { width: 1080, height: 1920 } as const;
const START_BUTTON = { x: 540, y: 1430 } as const;
const FINISHER_RING = { x: 540, y: 1540 } as const;

interface TouchDriver {
  start: (x: number, y: number) => Promise<void>;
  end: () => Promise<void>;
}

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

test('Seljuk: wind cue, calm shot, gust block, finisher reaches Result', async ({ page }) => {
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
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const t = w.__game?.scene.getScene('Title');
    const button = t?.layer?.find((o: any) => o.type === 'Container' && o.y === 1430 && o.input);
    return !!button && button.scaleY > 0.9;
  }, null, { timeout: 30_000 });

  const touch = await createTouch(page);
  await tapDesign(page, touch, START_BUTTON.x, START_BUTTON.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return gs?.mode === 'play' && gs.pendingStart === false;
  }, null, { timeout: 30_000 });

  // The first wave starts in the calm: the cue must be visible and name the safe window.
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any; __sand?: any };
    return w.__game?.scene.getScene('Game').waves.info.index === 0 && w.__sand?.phase() === 'calm';
  }, null, { timeout: 15_000 });
  await page.waitForFunction(() => {
    const w = window as unknown as { __sand?: any };
    return w.__sand?.cueVisible() === true && w.__sand?.cue() === 'آرام';
  }, null, { timeout: 5_000 });

  const calm = await page.evaluate(() => {
    const w = window as unknown as { __sand: any };
    return { phase: w.__sand.phase(), safe: w.__sand.safe(), drift: w.__sand.drift(), cue: w.__sand.cue() };
  });
  expect(calm.phase).toBe('calm');
  expect(calm.safe).toBe(true);
  expect(calm.drift).toBe(0);
  expect(calm.cue).toContain('آرام');

  // The telegraph and the gust: arrows curve, and the cue says the window is closing.
  await page.waitForFunction(() => {
    const w = window as unknown as { __sand?: any };
    return w.__sand?.phase() === 'warning';
  }, null, { timeout: 20_000 });
  const warning = await page.evaluate(() => {
    const w = window as unknown as { __sand: any };
    return { safe: w.__sand.safe(), drift: w.__sand.drift(), cue: w.__sand.cue() };
  });
  expect(warning.safe).toBe(false);
  expect(warning.drift).toBeGreaterThan(0);
  expect(warning.cue).toContain('باد');

  await page.waitForFunction(() => {
    const w = window as unknown as { __sand?: any };
    return w.__sand?.phase() === 'gust';
  }, null, { timeout: 10_000 });
  const gust = await page.evaluate(() => {
    const w = window as unknown as { __sand: any };
    return { safe: w.__sand.safe(), drift: w.__sand.drift(), wind: w.__sand.wind(), cue: w.__sand.cue() };
  });
  expect(gust.safe).toBe(false);
  expect(gust.drift).toBeGreaterThan(15);
  expect(gust.wind).toBe(1);
  expect(gust.cue).toContain('باد');

  // And the clean window returns.
  await page.waitForFunction(() => {
    const w = window as unknown as { __sand?: any };
    return w.__sand?.phase() === 'calm' && w.__sand?.safe() === true && w.__sand?.drift() === 0;
  }, null, { timeout: 10_000 });
  expect(await page.evaluate(() => (window as any).__sand.cue())).toContain('آرام');

  // QA setup: skip the rest of the waves, bring the Desert Giant up, and skip his cinematic.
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

  // The boss starts in the calm and carries the same cue; aim at the chest gem with a real touch.
  // Start the shot at the top of a calm window: a late-window arrow could reach him as the gust
  // warning begins, which would test the block rather than the clean hit.
  await page.waitForFunction(() => {
    const w = window as unknown as { __sand?: any };
    return w.__sand?.boss() === true && w.__sand?.phase() === 'calm' &&
      w.__sand?.safe() === true && w.__sand?.left() > 4_500;
  }, null, { timeout: 15_000 });
  const before = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const p = gs.boss.gemPoint({ x: 0, y: 0 });
    const cam = gs.cameras.main;
    return { hp: gs.boss.brain.hp, x: (p.x - cam.worldView.x) * cam.zoom, y: (p.y - cam.worldView.y) * cam.zoom };
  });
  const gem = await designToViewport(page, before.x, before.y);
  await touch.start(gem.x, gem.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').aim.aiming === true;
  }, null, { timeout: 5_000 });
  await touch.end();
  await page.waitForFunction((hp) => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').boss.brain.hp < hp;
  }, before.hp, { timeout: 8_000 });

  // The same shot during the gust must not hurt him, and the target reports the block.
  await page.waitForFunction(() => {
    const w = window as unknown as { __sand?: any };
    return w.__sand?.phase() === 'gust';
  }, null, { timeout: 12_000 });
  const blocked = await page.evaluate(() => {
    const w = window as unknown as { __game: any; __sand: any };
    const gs = w.__game.scene.getScene('Game');
    return { hp: gs.boss.brain.hp, blocks: gs.boss.target.blocks(0, -1, true), safe: w.__sand.safe() };
  });
  expect(blocked.safe).toBe(false);
  expect(blocked.blocks).toBe(true);

  const gustGem = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const p = gs.boss.gemPoint({ x: 0, y: 0 });
    const cam = gs.cameras.main;
    return { x: (p.x - cam.worldView.x) * cam.zoom, y: (p.y - cam.worldView.y) * cam.zoom };
  });
  const waste = await designToViewport(page, gustGem.x, gustGem.y);
  await touch.start(waste.x, waste.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').aim.aiming === true;
  }, null, { timeout: 5_000 });
  await touch.end();
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return gs.projectiles.activeCount > 0;
  }, null, { timeout: 3_000 });
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').projectiles.activeCount === 0;
  }, null, { timeout: 5_000 });
  const afterWaste = await page.evaluate(() => (window as any).__game.scene.getScene('Game').boss.brain.hp);
  expect(afterWaste).toBe(blocked.hp);

  // Put him at the finisher floor during the next calm and let the real arrow start it.
  // A fresh, full calm: setup + aim + flight must finish before the warning, or the finisher arrow
  // would be blocked by the gust (the mechanic working as intended).
  await page.waitForFunction(() => {
    const w = window as unknown as { __sand?: any };
    return w.__sand?.phase() === 'calm' && w.__sand?.left() > 5_000;
  }, null, { timeout: 20_000 });
  await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const boss = gs.boss;
    boss.brain.hp = Math.round(boss.brain.maxHp * 0.1) + 1;
    gs.hud.setBossHp(boss.brain.hpPct);
  });
  const floor = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const p = gs.boss.gemPoint({ x: 0, y: 0 });
    const cam = gs.cameras.main;
    return { x: (p.x - cam.worldView.x) * cam.zoom, y: (p.y - cam.worldView.y) * cam.zoom };
  });
  const finisherGem = await designToViewport(page, floor.x, floor.y);
  await touch.start(finisherGem.x, finisherGem.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').aim.aiming === true;
  }, null, { timeout: 5_000 });
  await touch.end();
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return !!gs?.finisher && gs.finisher.phase === 'waiting';
  }, null, { timeout: 8_000 });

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
    return g?.scene.isActive('Result') && r?.d?.stats?.won === true && r.d.era.id === 'seljuk';
  }, null, { timeout: 30_000 });

  const result = await page.evaluate(() => {
    const w = window as unknown as { __game: any; __smokeErrors?: string[] };
    const r = w.__game.scene.getScene('Result');
    return { won: r.d.stats.won as boolean, reachedBoss: r.d.stats.reachedBoss as boolean, era: r.d.era.id as string, pageErrors: w.__smokeErrors ?? [] };
  });
  expect(result.won).toBe(true);
  expect(result.reachedBoss).toBe(true);
  expect(result.era).toBe('seljuk');
  expect(result.pageErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
