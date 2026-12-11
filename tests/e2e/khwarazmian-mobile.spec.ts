import { expect, test, type Page } from '@playwright/test';

/**
 * Mobile regression: عصر خوارزمشاهی — دیو یخ‌زده at the Gate of Gurganj.
 *
 * Runs against the production build at a 390×844 touch viewport. `?qa=1`/`?god=1` only skip the
 * chapter's waves and set the boss's last sliver of hp; the aim, the bank shot, the ice window and
 * the full team finisher are driven through real CDP touch events.
 *
 * What this pins:
 * - the frozen pillar exists and holds still while the player aims (the preview is the flight);
 * - a pillar rebound shows «کمانه» at the bend, and the heart-window chip names the phase;
 * - the ice heart's open window accepts a real bank shot off the side wall, and the boss reaches
 *   the finisher from it;
 * - the touch finisher carries the run to Result on Normal, with no campaign progress from QA.
 */
const GAME_URL = '/?era=khwarazmian&god=1&qa=1&perf=0&omen=&mood=day';
const DESIGN = { width: 1080, height: 1920 } as const;
const START_BUTTON = { x: 540, y: 1430 } as const;
const FINISHER_RING = { x: 540, y: 1540 } as const;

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

/**
 * Where to put the finger for the ice-pillar bank into the gem: reflect the gem across the
 * pillar's right face, then aim at the mirror image (the ray the collider traces).
 */
async function bankFinger(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const w = window as unknown as { __game: any; __ice: any };
    const gs = w.__game.scene.getScene('Game');
    const bow = { x: gs.hero.bowX, y: gs.hero.bowY };
    const gem = gs.boss.gemPoint({ x: 0, y: 0 });
    const rect = w.__ice.rect();
    const face = rect.x + rect.w;
    const vx = 2 * face - gem.x;
    const dx = vx - bow.x;
    const dy = gem.y - bow.y;
    const len = Math.hypot(dx, dy);
    return { x: bow.x + (dx / len) * 440, y: bow.y + (dy / len) * 440 };
  });
}

test('Khwarazmian boss: the frozen pillar, a real bank shot, and the finisher reach Result', async ({ page }) => {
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

  const chapter = await page.evaluate(() => {
    const w = window as unknown as { __game: any; __ice: any };
    const gs = w.__game.scene.getScene('Game');
    return {
      era: gs.era.id,
      normal: w.__ice.difficulty(),
      taught: w.__ice.taught(),
      pillar: w.__ice.pillarX(),
      rect: w.__ice.rect(),
    };
  });
  expect(chapter.era).toBe('khwarazmian');
  expect(chapter.normal).toBe('normal');
  expect(chapter.taught).toBe(true);
  expect(chapter.pillar).toBeGreaterThan(0);
  expect(chapter.rect).not.toBeNull();

  // The HUD fade is part of the input gate: wait until it is visible before touching the arena.
  await page.waitForFunction(() => {
    const hud = (window as unknown as { __game?: any }).__game?.scene.getScene('Hud');
    return hud?.cameras.main.alpha > 0.9;
  }, null, { timeout: 10_000 });

  // Regression: an ordinary arena pillar is not the bank surface. A real touch on its shaft must
  // produce a rebound, and the «کمانه» tag must stay hidden.
  const ordinary = await page.evaluate(() => {
    const ice = (window as unknown as { __ice: any }).__ice;
    return (ice.ordinaryPillars() as { x: number; y: number; w: number; h: number }[])[0];
  });
  expect(ordinary).toBeTruthy();
  const ordinaryPoint = await designToViewport(page, ordinary.x + ordinary.w / 2, ordinary.y + ordinary.h / 2);
  await touch.start(ordinaryPoint.x, ordinaryPoint.y);
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.aim.aiming === true;
  }, null, { timeout: 5_000 });
  await page.waitForTimeout(200);
  const ordinaryBounce = await page.evaluate(() => {
    const ice = (window as unknown as { __ice: any }).__ice;
    const path: number[] = ice.aimPath();
    const bx = path[2];
    const by = path[3];
    const rects = ice.ordinaryPillars() as { x: number; y: number; w: number; h: number }[];
    return {
      hint: ice.bankHint() as boolean,
      bounces: path.length > 4,
      onOrdinary: rects.some((r) => bx >= r.x - 8 && bx <= r.x + r.w + 8 && by >= r.y - 8 && by <= r.y + r.h + 8),
    };
  });
  expect(ordinaryBounce.onOrdinary).toBe(true); // the preview really banked off an ordinary column
  expect(ordinaryBounce.bounces).toBe(true);
  expect(ordinaryBounce.hint).toBe(false);
  await touch.end();
  await page.waitForTimeout(350);

  // QA setup: skip the chapter's waves and bring the Frozen Div up. The fight itself is real.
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
    return gs?.boss.brain.state === 'phase1' && gs.aim.enabled === true;
  }, null, { timeout: 20_000 });

  // The ice heart is sealed at first; the window only opens after the thaw. The chip under the
  // boss bar names the current phase, so the state is readable without watching the chest.
  expect(await page.evaluate(() => (window as unknown as { __ice: any }).__ice.open())).toBe(false);
  const sealedCue = await page.evaluate(() => {
    const ice = (window as unknown as { __ice: any }).__ice;
    return { text: ice.cue() as string, visible: ice.cueVisible() as boolean };
  });
  expect(sealedCue.visible).toBe(true);
  expect(sealedCue.text).toContain('قلب');
  // The bank line exists while the pillar rests at dock A; the window must still be open when the
  // arrow lands, so wait for a fresh open window and a resting pillar together.
  await page.waitForFunction(() => {
    const ice = (window as unknown as { __ice?: any }).__ice;
    return ice?.open() === true && ice?.dock() === 0 && ice?.sliding() === false && ice?.openLeft() > 2200;
  }, null, { timeout: 90_000 });
  expect(await page.evaluate(() => (window as unknown as { __ice: any }).__ice.heart())).toBe('open');
  expect(await page.evaluate(() => (window as unknown as { __ice: any }).__ice.dock())).toBe(0);
  const openCue = await page.evaluate(() => {
    const ice = (window as unknown as { __ice: any }).__ice;
    return { text: ice.cue() as string, visible: ice.cueVisible() as boolean };
  });
  expect(openCue.visible).toBe(true);
  expect(openCue.text).toContain('باز');

  // One bank shot is the last hit before the finisher's floor.
  await page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    gs.boss.brain.hp = Math.round(gs.boss.brain.maxHp * 0.115);
    gs.hud.setBossHp(gs.boss.brain.hpPct);
  });

  // Record the real arrow's end/hit so a miss names its own cause.
  await page.evaluate(() => {
    const w = window as unknown as { __game: any; __arrowLog?: any };
    const gs = w.__game.scene.getScene('Game');
    w.__arrowLog = { end: null, hit: null };
    gs.projectiles.onEnd.add((e: any) => { w.__arrowLog.end = { kind: e.kind, x: Math.round(e.x), y: Math.round(e.y), hits: e.hits, bounces: e.bounces }; });
    gs.projectiles.onHit.add((h: any) => { w.__arrowLog.hit = { id: h.target.id, outcome: h.outcome, damage: h.damage, bounces: h.bounces }; });
  });

  const finger = await bankFinger(page);
  const p = await designToViewport(page, finger.x, finger.y);
  await touch.start(p.x, p.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').aim.aiming === true;
  }, null, { timeout: 5_000 });

  // The preview is the flight: the pillar must freeze for the whole read, and the dotted path
  // must show a real bounce that passes through the heart.
  const held = await page.evaluate(() => {
    const ice = (window as unknown as { __ice: any }).__ice;
    const path: number[] = ice.aimPath();
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    const gem = gs.boss.gemPoint({ x: 0, y: 0 });
    let minD = Infinity;
    for (let i = 2; i < path.length; i += 2) {
      const x0 = path[i - 2]; const y0 = path[i - 1]; const x1 = path[i]; const y1 = path[i + 1];
      const dx = x1 - x0; const dy = y1 - y0; const l2 = dx * dx + dy * dy || 1;
      let t = ((gem.x - x0) * dx + (gem.y - y0) * dy) / l2;
      t = Math.max(0, Math.min(1, t));
      minD = Math.min(minD, Math.hypot(x0 + dx * t - gem.x, y0 + dy * t - gem.y));
    }
    return { x: ice.pillarX(), holding: ice.holding(), path, minD, bankHint: ice.bankHint() as boolean };
  });
  expect(held.holding).toBe(true);
  expect(held.bankHint).toBe(true); // the «کمانه» word sits at the pillar rebound
  expect(held.path.length).toBeGreaterThan(4); // it bounces
  expect(held.minD).toBeLessThan(40); // …and the preview reaches the heart
  await page.waitForTimeout(250);
  const stillHeld = await page.evaluate(() => {
    const ice = (window as unknown as { __ice: any }).__ice;
    return { x: ice.pillarX(), holding: ice.holding() };
  });
  expect(stillHeld.holding).toBe(true);
  expect(stillHeld.x).toBe(held.x);

  await touch.end();
  await page.waitForTimeout(1800);
  const shot = await page.evaluate(() => {
    const w = window as unknown as { __game: any; __ice: any; __arrowLog: any };
    const gs = w.__game.scene.getScene('Game');
    return {
      hits: w.__ice.bankHits() as number,
      lastBank: w.__ice.lastBank() as boolean,
      hp: gs.boss.brain.hp as number,
      heart: w.__ice.heart() as string,
      lastShot: gs.lastShot as string,
      arrow: w.__arrowLog,
    };
  });
  console.log('SHOT', JSON.stringify(shot));
  expect(shot.arrow?.hit, `arrow never hit: ${JSON.stringify(shot)}`).toBeTruthy();
  expect(shot.hits, `no bank hit: ${JSON.stringify(shot)}`).toBeGreaterThanOrEqual(1);
  expect(shot.lastBank).toBe(true);

  // The real bank hit crossed the finisher threshold.
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return !!gs?.finisher && gs.finisher.phase === 'waiting';
  }, null, { timeout: 10_000 });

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
    return g?.scene.isActive('Result') && r?.d?.stats?.won === true && r.d.era.id === 'khwarazmian';
  }, null, { timeout: 30_000 });

  const result = await page.evaluate(() => {
    const w = window as unknown as { __game: any; __ice: any; __smokeErrors?: string[] };
    const r = w.__game.scene.getScene('Result');
    const gs = w.__game.scene.getScene('Game');
    return {
      won: r.d.stats.won as boolean,
      reachedBoss: r.d.stats.reachedBoss as boolean,
      era: r.d.era.id as string,
      nextEra: r.d.nextEra ? (r.d.nextEra.id as string) : null,
      bankHits: w.__ice.bankHits() as number,
      pageErrors: w.__smokeErrors ?? [],
    };
  });
  expect(result.won).toBe(true);
  expect(result.reachedBoss).toBe(true);
  expect(result.era).toBe('khwarazmian');
  // Direct QA entry (?era=…) must not grant campaign progress, so no time jump is offered.
  expect(result.nextEra).toBeNull();
  expect(result.bankHits).toBeGreaterThanOrEqual(1);
  expect(result.pageErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
