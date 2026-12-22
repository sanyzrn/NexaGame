import { expect, test, type Page } from '@playwright/test';

/**
 * The campaign unlock as a player meets it, end to end:
 *   pick خوارزمشاهی on the era wall (no `?era=`, no god mode) → start the run → beat the Frozen
 *   Div through the game's own completion path → the Result screen names the newly opened era
 *   (ایلخانی) → «darafsh.era.unlocked» advanced → it survives a reload.
 *
 * Only the combat is shortened (`?qa=1` handle, waves skipped, the boss's last sliver of hp set);
 * the chapter choice, the run, the finisher and the unlock are the real ones. `?qa=1` is needed
 * because the production bundle exposes `window.__game` only in dev builds or with that param
 * (src/main.ts); the era wall and the win are untouched by it.
 */

const GAME_URL = '/?qa=1&perf=0&omen=&mood=day';
const DESIGN = { width: 1080, height: 1920 } as const;
const START_BUTTON = { x: 540, y: 1430 } as const;
const FINISHER_RING = { x: 540, y: 1540 } as const;

const KHWARAZMIAN_INDEX = 6;
const ILKHANATE_INDEX = 7;

interface TouchDriver {
  start: (x: number, y: number) => Promise<void>;
  end: () => Promise<void>;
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

/** The button under the title that opens the era wall. */
async function eraWallButton(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const t = (window as unknown as { __game: any }).__game.scene.getScene('Title');
    let hit: any = null;
    const find = (o: any): boolean => {
      if (!o) return false;
      if (o.text === '⏳ زمان‌ها') return true;
      return Array.isArray(o.list) && o.list.some(find);
    };
    for (const o of t.layer) {
      if (find(o)) {
        hit = o;
        break;
      }
    }
    if (!hit) throw new Error('The era-wall button is not on the title');
    // Climb to the interactive Button container (the label sits inside the button's press face).
    let button = hit;
    while (button && !button.input) button = button.parentContainer;
    return { x: button.x, y: button.y };
  });
}

test('picking Khwarazmian on the era wall and winning opens Ilkhanate, named on the Result screen', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.addInitScript(() => {
    const w = window as unknown as { __smokeErrors?: string[] };
    w.__smokeErrors = [];
    window.addEventListener('error', (e) => w.__smokeErrors?.push(e.message));
    window.addEventListener('unhandledrejection', (e) => w.__smokeErrors?.push(String(e.reason)));
  });

  // Campaign state before the run: Khwarazmian is open already, the player still stands on Seljuk
  // (so the wall opens near it). Only the tutorial/intro skips are settings. On the reload below
  // the progress key exists, so this seed leaves it alone.
  await page.addInitScript(() => {
    try {
      if (localStorage.getItem('darafsh.era.unlocked') !== null) return;
      localStorage.setItem('darafsh.era.unlocked', '6');
      localStorage.setItem('darafsh.era.current', 'seljuk');
      localStorage.setItem('darafsh.tutorialDone', '1');
      localStorage.setItem('darafsh.bossIntroSeen', '1');
    } catch {
      /* storage blocked: the run then starts at the first era and the test fails loudly */
    }
  });

  await page.goto(GAME_URL);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return !!w.__game?.scene.isActive('Title');
  }, null, { timeout: 90_000 });
  await page.waitForFunction(() => {
    const t = (window as unknown as { __game?: any }).__game?.scene.getScene('Title');
    return !!t?.layer?.some((o: any) => o.y === 1430 && o.input && o.scaleY > 0.9);
  }, null, { timeout: 30_000 });

  const touch = await createTouch(page);

  // 1. The era wall, opened with a real touch.
  const wallButton = await eraWallButton(page);
  await tapDesign(page, touch, wallButton.x, wallButton.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return !!w.__game?.scene.isActive('Eras');
  }, null, { timeout: 30_000 });

  // 2. Khwarazmian is on the wall as an open card; tap it for real.
  const card = await page.evaluate(() => {
    const eras = (window as unknown as { __game: any }).__game.scene.getScene('Eras');
    let idx = -1;
    const hasName = (o: any): boolean => {
      if (!o) return false;
      if (o.text === 'خوارزمشاهی') return true;
      return Array.isArray(o.list) && o.list.some(hasName);
    };
    (eras.list.list as any[]).forEach((c, i) => {
      if (hasName(c)) idx = i;
    });
    const c = (eras.list.list as any[])[idx];
    return { idx, x: c.x, y: c.y + eras.list.y };
  });
  expect(card.idx).toBe(KHWARAZMIAN_INDEX);
  await tapDesign(page, touch, card.x, card.y);

  // 3. The title comes back on the chosen chapter; «نبرد!» starts a normal run.
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return !!gs && gs.mode === 'title' && w.__game.scene.isActive('Title') && gs.era.id === 'khwarazmian';
  }, null, { timeout: 60_000 });
  const chosen = await page.evaluate(() => {
    const w = window as unknown as { __game: any; __svc: any };
    const gs = w.__game.scene.getScene('Game');
    return {
      era: gs.era.id as string,
      testRun: gs.testRun as boolean,
      current: localStorage.getItem('darafsh.era.current'),
      unlocked: localStorage.getItem('darafsh.era.unlocked'),
    };
  });
  expect(chosen.era).toBe('khwarazmian');
  expect(chosen.testRun).toBe(false);
  expect(chosen.current).toBe('khwarazmian');
  expect(chosen.unlocked).toBe(String(KHWARAZMIAN_INDEX));

  // The rebuilt title slides its «نبرد!» button in; wait for its entrance tween.
  await page.waitForFunction(() => {
    const t = (window as unknown as { __game?: any }).__game?.scene.getScene('Title');
    return !!t?.layer?.some((o: any) => o.y === 1430 && o.input && o.scaleY > 0.9);
  }, null, { timeout: 30_000 });
  await tapDesign(page, touch, START_BUTTON.x, START_BUTTON.y);
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.mode === 'play' && gs.pendingStart === false;
  }, null, { timeout: 30_000 });

  // 4. Shorten the fight: skip the waves, bring the Frozen Div up, sell him down to a sliver.
  await page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    gs.waves.stop();
    for (const e of gs.waves.enemies) e.vanish();
    gs.startBossIntro();
  });
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.boss.inIntro === true;
  }, null, { timeout: 20_000 });
  await page.evaluate(() => {
    (window as unknown as { __game: any }).__game.scene.getScene('Game').boss.skipIntro();
  });
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.boss.brain.state === 'phase1' && gs.aim.enabled === true && gs.aim.cooldownLeft <= 0;
  }, null, { timeout: 20_000 });
  await page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    // The finisher floor is 10% of his hp: one real arrow from here is the last hit.
    gs.boss.brain.hp = Math.round(gs.boss.brain.maxHp * 0.1) + 1;
    gs.hud.setBossHp(gs.boss.brain.hpPct);
  });

  // The ice heart is sealed at first. Wait for its window, then put a real arrow into the gem.
  await page.waitForFunction(() => {
    const ice = (window as unknown as { __ice?: any }).__ice;
    return ice?.open() === true;
  }, null, { timeout: 60_000 });

  const gem = await page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    const cam = gs.cameras.main;
    const p = gs.boss.gemPoint({ x: 0, y: 0 });
    return { x: (p.x - cam.worldView.x) * cam.zoom, y: (p.y - cam.worldView.y) * cam.zoom };
  });
  const finger = await designToViewport(page, gem.x, gem.y);
  await touch.start(finger.x, finger.y);
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.aim.aiming === true && gs.aim.state.charge > 0.4;
  }, null, { timeout: 5_000 });
  await touch.end();

  // 5. The real hit crossed the floor: the game itself offers its team finisher.
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return !!gs?.finisher && gs.finisher.phase === 'waiting' && gs.finisher.ringIn >= 0.6;
  }, null, { timeout: 15_000 });

  const ring = await designToViewport(page, FINISHER_RING.x, FINISHER_RING.y);
  await touch.start(ring.x, ring.y);
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.finisher?.phase === 'holding';
  }, null, { timeout: 5_000 });
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.finisher?.phase === 'ready';
  }, null, { timeout: 30_000 });
  await touch.end();

  // 6. The game's own completion path takes the run to Result.
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const g = w.__game;
    const r = g?.scene.getScene('Result');
    return g?.scene.isActive('Result') && r?.d?.stats?.won === true && r.d.era.id === 'khwarazmian';
  }, null, { timeout: 60_000 });
  // The panel slides in first; the unlock banner follows it. Wait for that banner to land.
  await page.waitForFunction(() => {
    const r = (window as unknown as { __game: any }).__game.scene.getScene('Result');
    return !!r?.unlockBanner?.visible && r.unlockBanner.alpha > 0.9;
  }, null, { timeout: 30_000 });
  // A real tap above the panel hurries the count, the stars and the buttons along; the buttons
  // land last, and the big one offers the newly opened era.
  await tapDesign(page, touch, 540, 400);
  await page.waitForFunction(() => {
    const r = (window as unknown as { __game: any }).__game.scene.getScene('Result');
    const has = (o: any): boolean => {
      if (!o) return false;
      if (typeof o.text === 'string' && o.text.includes('سفر به عصر ایلخانی')) return true;
      return Array.isArray(o.list) && o.list.some(has);
    };
    return has(r?.panel);
  }, null, { timeout: 30_000 });

  const result = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const r = w.__game.scene.getScene('Result');
    const texts: string[] = [];
    const walk = (o: any): void => {
      if (!o) return;
      if (typeof o.text === 'string' && o.text) texts.push(o.text);
      if (Array.isArray(o.list)) o.list.forEach(walk);
    };
    walk(r.panel);
    walk(r.unlockBanner);
    return {
      era: r.d.era.id as string,
      directEntry: r.d.directEntry as boolean,
      nextEra: r.d.nextEra ? (r.d.nextEra.id as string) : null,
      unlockedEra: r.d.unlockedEra ? (r.d.unlockedEra.id as string) : null,
      bannerVisible: !!r.unlockBanner?.visible,
      bannerAlpha: r.unlockBanner?.alpha ?? 0,
      texts,
      unlocked: localStorage.getItem('darafsh.era.unlocked'),
      pageErrors: (w.__smokeErrors as string[]) ?? [],
    };
  });
  expect(result.era).toBe('khwarazmian');
  expect(result.directEntry).toBe(false);
  expect(result.unlockedEra).toBe('ilkhanate');
  expect(result.nextEra).toBe('ilkhanate');
  // The new chapter is named on the Result screen, above the panel.
  expect(result.bannerVisible).toBe(true);
  expect(result.bannerAlpha).toBeGreaterThan(0.9);
  expect(result.texts.join(' | ')).toContain('عصر تازه باز شد: ایلخانی');
  expect(result.texts.join(' | ')).toContain('سفر به عصر ایلخانی');
  // The unlock was written by the game, not the test.
  expect(result.unlocked).toBe(String(ILKHANATE_INDEX));
  expect(result.pageErrors).toEqual([]);
  expect(pageErrors).toEqual([]);

  // 7. It persists: reload, and the title itself offers the new era («جدید!» tag).
  await page.reload();
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return !!w.__game?.scene.isActive('Title');
  }, null, { timeout: 90_000 });
  const persisted = await page.evaluate(() => localStorage.getItem('darafsh.era.unlocked'));
  expect(persisted).toBe(String(ILKHANATE_INDEX));
  await page.waitForFunction(() => {
    const t = (window as unknown as { __game?: any }).__game?.scene.getScene('Title');
    const hasNew = (o: any): boolean => {
      if (!o) return false;
      if (o.text === 'جدید!') return true;
      return Array.isArray(o.list) && o.list.some(hasNew);
    };
    return !!t?.layer?.some(hasNew);
  }, null, { timeout: 30_000 });
});
