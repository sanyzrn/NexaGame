import { expect, test, type Page } from '@playwright/test';

/**
 * Seljuk mobile regression: the caravan wind at 390×844 with touch.
 *
 * This is a focused interaction smoke, not a survival playthrough. QA setup skips later waves,
 * protects the hero during the boss interaction checks and seeds the finisher HP. The title tap,
 * wind transitions, projectile interactions and finisher still use real gameplay. The smoke pins:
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

/** Waits for the boss to be up and in a calm window with enough time left to release. */
async function waitForBossCalm(page: Page, minLeft = 5_200): Promise<void> {
  const state = await page.waitForFunction((min) => {
    const w = window as unknown as { __game?: any; __sand?: any };
    if (w.__game?.scene.getScene('Game')?.defeated || w.__game?.scene.isActive('Result')) {
      return 'ended';
    }
    return w.__sand?.boss() === true && w.__sand?.phase() === 'calm' &&
      w.__sand?.safe() === true && w.__sand?.left() > min ? 'calm' : false;
  }, minLeft, { timeout: 20_000 });
  try {
    expect(await state.jsonValue(), 'The fight ended before the next calm window').toBe('calm');
  } finally {
    await state.dispose();
  }
}

/**
 * Fires a real touch at the Desert Giant's gem in the calm. If the browser stalls and the warning
 * starts before release, it cancels the shot (the aim cancel is exactly what a drag-down does) and
 * retries in the next calm. `finisher` also drops the boss to the scripted shortcut HP first.
 */
async function shootGemFromCalm(
  page: Page,
  touch: TouchDriver,
  mode: 'damage' | 'finisher',
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await waitForBossCalm(page);
    // The Giant keeps summoning imps while the wind clock runs; the wave cleanup above only
    // clears the ones alive at the intro. An imp standing in the line to the gem eats the arrow,
    // so clear the lane right before each real shot (the same fixture shortcut as `vanish`).
    await page.evaluate(() => {
      const w = window as unknown as { __game: any };
      for (const e of w.__game.scene.getScene('Game').waves.enemies) e.vanish();
    });
    if (mode === 'finisher') {
      await page.evaluate(() => {
        const w = window as unknown as { __game: any };
        const gs = w.__game.scene.getScene('Game');
        const boss = gs.boss;
        boss.brain.hp = Math.round(boss.brain.maxHp * 0.1) + 1;
        gs.hud.setBossHp(boss.brain.hpPct);
      });
    }
    const before = await page.evaluate(() => {
      const w = window as unknown as { __game: any };
      const gs = w.__game.scene.getScene('Game');
      const p = gs.boss.gemPoint({ x: 0, y: 0 });
      const cam = gs.cameras.main;
      return {
        hp: gs.boss.brain.hp,
        x: (p.x - cam.worldView.x) * cam.zoom,
        y: (p.y - cam.worldView.y) * cam.zoom,
      };
    });
    const gem = await designToViewport(page, before.x, before.y);
    await touch.start(gem.x, gem.y);
    let aiming = false;
    try {
      await page.waitForFunction(() => {
        const w = window as unknown as { __game?: any };
        return w.__game?.scene.getScene('Game').aim.aiming === true;
      }, null, { timeout: 4_000 });
      aiming = true;
    } catch {
      // The tap landed on an overlay: lift and retry.
    }
    if (!aiming) {
      await touch.end();
      continue;
    }
    const stillSafe = await page.evaluate(() => {
      const w = window as unknown as { __game: any; __sand: any };
      const gs = w.__game.scene.getScene('Game');
      return gs.aim.aiming && w.__sand.safe() && w.__sand.left() > 1_800;
    });
    if (!stillSafe) {
      await page.evaluate(() => {
        const w = window as unknown as { __game: any };
        w.__game.scene.getScene('Game').aim.cancel();
      });
      await touch.end();
      continue;
    }
    await touch.end();
    const landed = await page.waitForFunction(({ mode, hp }) => {
      const w = window as unknown as { __game?: any };
      const gs = w.__game?.scene.getScene('Game');
      return mode === 'finisher' ? !!gs?.finisher && gs.finisher.phase === 'waiting' : gs?.boss.brain.hp < hp;
    }, { mode, hp: before.hp }, { timeout: 5_000 }).then(() => true).catch(() => false);
    if (landed) return;
  }
  throw new Error('gem shot did not land in a calm window after three tries');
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

  // ?god=1 enables test-era selection, not invulnerability. The failed CI trace reached the
  // defeat screen while this test waited for the next calm window. Protect the fixture from
  // unrelated boss damage without disabling attacks or altering wind/aim/finisher logic.
  // A stagger calls Hero.hurt(), which overwrites the revive timer, so make the read-only
  // invulnerability flag stable on this test's hero instead of relying on a mutable timer.
  await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    gs.waves.stop();
    for (const e of gs.waves.enemies) e.vanish();
    Object.defineProperty(gs.hero, 'invulnerable', { get: () => true });
    gs.startBossIntro();
  });
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').boss.inIntro === true;
  }, null, { timeout: 20_000 });
  // Let the cinematic finish naturally: a skip can race the intro's camera tween. The shortcut is
  // the wave/HP setup, not the camera.
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    const hs = w.__game?.scene.getScene('Hud');
    const cam = gs?.cameras.main;
    // The intro's zoom/pan is still returning while brain.state is already phase1; aiming at a
    // moving camera-space gem would read an old screen point. Let the camera settle first.
    return gs?.boss.brain.state === 'phase1' && hs?.bar && hs.bar.y > 200 &&
      !!cam && Math.abs(cam.zoom - 1) < 0.01 && Math.abs(cam.worldView.x) < 2 && Math.abs(cam.worldView.y) < 2;
  }, null, { timeout: 20_000 });

  // The boss starts in the calm and carries the same cue; aim at the chest gem with a real touch.
  await shootGemFromCalm(page, touch, 'damage');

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

  // Put him at the finisher floor during a fresh calm and let the real arrow start it.
  await shootGemFromCalm(page, touch, 'finisher');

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
