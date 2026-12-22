import { expect, test, type Page } from '@playwright/test';

/**
 * A real new player on a 360×640 phone inside a Telegram Mini App, from the first touch to the
 * first wave and into the White Div fight.
 *
 * Unlike first-entry-mobile.spec.ts (which checks the «رد کردن» skip path), this spec plays the
 * tutorial itself with real CDP touch events: drag → hold → golden release, then a golden
 * ricochet that brings the shield-bearer down; the tutorial ends on its own (no QA call touches
 * the tutorial steps or its state). Then the first wave starts for real and the player's own
 * auto-touch shot kills its first imp.
 *
 * Only after the first wave is under way does the test shorten the run for the boss section
 * (stop the waves, bring the boss up); the boss intro, the five golden gem arrows that raise the
 * 50% barrier, the plain arrow that clangs off it and the finisher-free guide checks are real
 * touch play. Every first-run tip must sit in the corner tip, on screen and clear of the dotted
 * aim path.
 */
const GAME_URL = '/?qa=1&perf=0&omen=&mood=day';
const DESIGN = { width: 1080, height: 1920 } as const;
const SCHOOL_ROSTAMI = { x: 790, y: 1120 } as const;
const START_BUTTON = { x: 540, y: 1430 } as const;

test.use({ viewport: { width: 360, height: 640 } });

type Rect = { x: number; y: number; w: number; h: number };

interface TouchDriver {
  start: (x: number, y: number) => Promise<void>;
  move: (x: number, y: number) => Promise<void>;
  end: () => Promise<void>;
}

async function createTouch(page: Page): Promise<TouchDriver> {
  const cdp = await page.context().newCDPSession(page);
  const point = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  return {
    async start(x, y) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(x, y) });
    },
    async move(x, y) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(x, y) });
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

async function waitAimReady(page: Page, timeout = 8000): Promise<void> {
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return !!gs && gs.mode === 'play' && gs.aim.enabled && !gs.aim.aiming && gs.aim.cooldownLeft <= 0;
  }, null, { timeout, polling: 30 });
}

/**
 * One real-touch shot at a design-space point. `golden` waits for the golden window (the golden
 * release); otherwise the finger lifts after `holdMs`. `onHeld` runs while the finger is still
 * down (to inspect the dotted preview and the guide tip mid-aim).
 */
async function fireAt(
  page: Page, touch: TouchDriver, at: { x: number; y: number },
  opts: { golden?: boolean; holdMs?: number; onHeld?: () => Promise<void> } = {},
): Promise<void> {
  const { golden = true, holdMs = 0, onHeld } = opts;
  await waitAimReady(page, 10000);
  const p = await designToViewport(page, at.x, at.y);
  await touch.start(p.x, p.y);
  try {
    const started = await page.waitForFunction(() => {
      const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
      return gs?.aim.aiming === true;
    }, null, { timeout: 3000, polling: 20 }).then(() => true).catch(() => false);
    if (!started) {
      const state = await page.evaluate(() => {
        const w = window as unknown as { __game: any };
        const gs = w.__game.scene.getScene('Game');
        const hs = w.__game.scene.getScene('Hud');
        const ptr = gs.input.activePointer;
        return {
          aim: { aiming: gs.aim.aiming, enabled: gs.aim.enabled, cooldown: Math.round(gs.aim.cooldownLeft), charging: gs.aim.charging },
          mode: gs.mode, pendingStart: gs.pendingStart, ended: gs.ended, defeated: gs.defeated, tutorial: !!gs.tutorial,
          stagger: Math.round(gs.staggerLeft ?? -1), rescue: !!gs.rescuing, finisher: !!gs.finisher, flight: !!gs.flight,
          boss: gs.boss.brain.state, intro: gs.boss.inIntro,
          ptr: { x: Math.round(ptr.x), y: Math.round(ptr.y), id: ptr.id, down: ptr.isDown, touch: ptr.wasTouch, over: gs.input.manager.pointers.map((p: any) => p.isDown) },
          blocked: hs.isPointerOverUi(ptr), hudEnded: hs.ended, hudAlpha: hs.cameras.main.alpha, hits: hs.input.hitTestPointer(ptr).map((o: any) => o.type + ':' + (o.text || o.name || '')),
          hudInput: hs.input.enabled, active: w.__game.scene.getScenes(true).map((s: any) => s.scene.key),
          target: { x, y },
        };
      }).catch((e) => ({ error: String(e) }));
      throw new Error(`aim did not start after the touch: ${JSON.stringify(state)}`);
    }
    if (golden) {
      await page.waitForFunction(() => {
        const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
        return gs?.aim.charging === true && gs.aim.state.phase === 'golden';
      }, null, { timeout: 9000, polling: 20 });
    } else if (holdMs > 0) {
      await page.waitForTimeout(holdMs);
    }
    if (onHeld) await onHeld();
  } finally {
    await touch.end();
  }
}

/**
 * Checks, in the page, that the visible guide tip is on screen and that none of the dotted aim
 * preview (the real collider path from the bow, same bounces and lengths as the game) runs under
 * it. Called with a finger down so the preview is live.
 */
async function checkGuideDuringAim(page: Page): Promise<{
  visible: boolean; title: string; sub: string; rect: Rect; bow: { x: number; y: number }; pathHits: boolean;
}> {
  return page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const hs = w.__game.scene.getScene('Hud');
    const rect = hs.guideRect as Rect | null;
    const bow = { x: gs.hero.bowX as number, y: gs.hero.bowY as number };
    if (!rect || hs.guideVisible !== true) {
      return { visible: false, title: hs.guideTitle as string, sub: hs.guideSub as string, rect: { x: 0, y: 0, w: 0, h: 0 }, bow, pathHits: false };
    }
    const pts: number[] = [];
    gs.collider.tracePath(bow.x, bow.y, gs.aim.dirX, gs.aim.dirY, 1, 2600, 1100, pts);
    let pathHits = false;
    for (let i = 2; i < pts.length && !pathHits; i += 2) {
      const x0 = pts[i - 2];
      const y0 = pts[i - 1];
      const x1 = pts[i];
      const y1 = pts[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      for (let d = 0; d <= len; d += 14) {
        const x = x0 + ((x1 - x0) * d) / len;
        const y = y0 + ((y1 - y0) * d) / len;
        if (x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h) {
          pathHits = true;
          break;
        }
      }
    }
    return { visible: true, title: hs.guideTitle as string, sub: hs.guideSub as string, rect, bow, pathHits };
  });
}

function expectTipClear(tip: { visible: boolean; rect: Rect; bow: { x: number; y: number }; pathHits: boolean }): void {
  expect(tip.visible).toBe(true);
  expect(tip.rect.x).toBeGreaterThanOrEqual(0);
  expect(tip.rect.y).toBeGreaterThanOrEqual(0);
  expect(tip.rect.x + tip.rect.w).toBeLessThanOrEqual(DESIGN.width);
  expect(tip.rect.y + tip.rect.h).toBeLessThanOrEqual(DESIGN.height);
  // The tip stays below the bow: it never sits in the aim corridor above it.
  expect(tip.rect.y).toBeGreaterThan(tip.bow.y);
  expect(tip.pathHits).toBe(false);
}

test('Real tutorial by touch on 360×640: first wave, power orb intro, boss and barrier guides', async ({ page }) => {
  test.setTimeout(240_000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.addInitScript(() => {
    const calls = { ready: 0, expand: 0, swipes: 0, selections: 0, impacts: [] as string[] };
    (window as unknown as { __tg: typeof calls }).__tg = calls;
    const fake = {
      initData: 'qa=1',
      initDataUnsafe: { user: { id: 7, first_name: 'آرش' } },
      version: '8.0',
      platform: 'ios',
      colorScheme: 'dark',
      themeParams: {},
      isVersionAtLeast: (v: string) => parseFloat(v) <= 8,
      ready: () => { calls.ready++; },
      expand: () => { calls.expand++; },
      disableVerticalSwipes: () => { calls.swipes++; },
      lockOrientation: () => undefined,
      enableClosingConfirmation: () => undefined,
      disableClosingConfirmation: () => undefined,
      setHeaderColor: () => undefined,
      setBackgroundColor: () => undefined,
      setBottomBarColor: () => undefined,
      openTelegramLink: () => undefined,
      onEvent: () => undefined,
      offEvent: () => undefined,
      HapticFeedback: {
        impactOccurred: (style: string) => { calls.impacts.push(style); },
        notificationOccurred: () => undefined,
        selectionChanged: () => { calls.selections++; },
      },
      BackButton: { show: () => undefined, hide: () => undefined, onClick: () => undefined, offClick: () => undefined },
      safeAreaInset: { top: 40, bottom: 0, left: 0, right: 0 },
      contentSafeAreaInset: { top: 0, bottom: 30, left: 0, right: 0 },
    };
    (window as unknown as { Telegram: unknown }).Telegram = { WebApp: fake };
  });
  // Replace the vendored Telegram SDK with the stub above (it would otherwise overwrite it).
  await page.route('**/vendor/telegram-web-app.js', (route) => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto(GAME_URL);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return !!w.__game?.scene.isActive('Title');
  }, null, { timeout: 60_000 });
  await page.waitForFunction(() => {
    const t = (window as unknown as { __game?: any }).__game?.scene.getScene('Title');
    const button = t?.layer?.find((o: any) => o.type === 'Container' && o.y === 1430 && o.input);
    return !!button && button.scaleY > 0.9;
  }, null, { timeout: 30_000 });

  const touch = await createTouch(page);

  // A fresh player: pick a school, then «نبرد!» with a real touch.
  await tapDesign(page, touch, SCHOOL_ROSTAMI.x, SCHOOL_ROSTAMI.y);
  await page.waitForFunction(() => (window as unknown as { __svc: any }).__svc.settings.school === 'rostami');
  await tapDesign(page, touch, START_BUTTON.x, START_BUTTON.y);
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.mode === 'play' && gs.pendingStart === false && gs.tutorial !== null;
  }, null, { timeout: 30_000 });

  const start = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    return {
      testRun: gs.testRun as boolean,
      step: gs.tutorial.step as string,
      caption: gs.tutorial.caption.visible as boolean,
      wavesStopped: gs.waves.stopped as boolean,
      tutorialDone: localStorage.getItem('darafsh.tutorialDone'),
    };
  });
  expect(start.testRun).toBe(false);
  expect(start.wavesStopped).toBe(true);
  expect(start.step).toBe('shoot');
  expect(start.caption).toBe(true);
  expect(start.tutorialDone).toBeNull();
  await page.screenshot({ path: 'qa-evidence/ux-review/04-tutorial-start-360x640.jpg', type: 'jpeg', quality: 82 });

  // ---- step 1: a real first shot (drag → hold → release) --------------------------------
  await fireAt(page, touch, { x: 720, y: 880 }, { golden: false, holdMs: 180 });
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.tutorial?.step === 'golden' && gs.tutorial.line.text.includes('نگه دار');
  }, null, { timeout: 8000 });
  const afterShot1 = await page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    return { shots: gs.shots as number, wavesStopped: gs.waves.stopped as boolean, done: localStorage.getItem('darafsh.tutorialDone') };
  });
  expect(afterShot1.shots).toBe(1);
  expect(afterShot1.wavesStopped).toBe(true); // still in the tutorial, not skipped
  expect(afterShot1.done).toBeNull();

  // ---- step 2: hold for the golden window and release in it --------------------------------
  await fireAt(page, touch, { x: 700, y: 840 }, { golden: true });
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    const t = gs?.tutorial;
    return !!t && t.step === 'ricochet' && t.line.text.includes('سپر از روبه‌رو') && !!t.shield && t.shield.alive === true;
  }, null, { timeout: 10000 });
  const afterGolden = await page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    return { shots: gs.shots as number, golden: gs.goldenShots as number, step: gs.tutorial.step as string };
  });
  expect(afterGolden.shots).toBe(2);
  expect(afterGolden.golden).toBe(1);

  // The ricochet step shows its marching path and ghost finger; no guide covers it.
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'qa-evidence/ux-review/05-tutorial-ricochet-360x640.jpg', type: 'jpeg', quality: 82 });

  // ---- step 3: a golden ricochet into the shield-bearer's side -----------------------------
  // Where to put the finger: sweep the game's own collider for a one-bounce path that meets the
  // shield from the side, leading its walk (the same side-on rule the shield uses).
  const ricochetAim = () => page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    const t = gs.tutorial;
    if (!t || !t.shield || !t.shield.alive) return null;
    const e = t.shield;
    const bow = { x: gs.hero.bowX as number, y: gs.hero.bowY as number };
    const RAD = Math.PI / 180;
    // Lead the walker: ~0.7 s of charge + ~0.4 s of flight at its 40 px/s stride.
    const tx = e.hitX as number;
    const ty = (e.hitY as number) + 48;
    const tr = e.hitR as number;
    const pts: number[] = [];
    const segDist = (x0: number, y0: number, x1: number, y1: number, px: number, py: number): number => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const l2 = dx * dx + dy * dy || 1;
      const u = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2));
      return Math.hypot(x0 + dx * u - px, y0 + dy * u - py);
    };
    let best: { d: number; x: number; y: number } | null = null;
    for (let deg = 10; deg <= 170; deg += 0.25) {
      const dx = Math.cos(deg * RAD);
      const dy = -Math.sin(deg * RAD);
      gs.collider.tracePath(bow.x, bow.y, dx, dy, 1, 2600, 1600, pts);
      if (pts.length < 6) continue;
      const sx = pts[4] - pts[2];
      const sy = pts[5] - pts[3];
      const l2 = sx * sx + sy * sy || 1;
      const len = Math.sqrt(l2);
      // Arriving head-on (up the screen): the shield stops it.
      if (-(sy / len) > Math.cos(50 * RAD)) continue;
      // The first leg must not touch the shield.
      if (segDist(pts[0], pts[1], pts[2], pts[3], e.hitX as number, e.hitY as number) < tr + 16) continue;
      let u = ((tx - pts[2]) * sx + (ty - pts[3]) * sy) / l2;
      u = Math.max(0, Math.min(1, u));
      const d = Math.hypot(pts[2] + sx * u - tx, pts[3] + sy * u - ty);
      if (d > tr * 0.55) continue;
      if (!best || d < best.d) best = { d, x: bow.x + dx * 440, y: bow.y + dy * 440 };
    }
    if (!best && t.hint.length >= 6) best = { d: 999, x: t.hintAim.x as number, y: t.hintAim.y as number };
    return best;
  });

  let shieldDown = false;
  for (let attempt = 0; attempt < 5 && !shieldDown; attempt++) {
    await waitAimReady(page, 10000);
    const aim = await ricochetAim();
    expect(aim, 'a side-on ricochet path for the shield-bearer').not.toBeNull();
    await fireAt(page, touch, { x: aim!.x, y: aim!.y }, { golden: true });
    shieldDown = await page.waitForFunction(() => {
      const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
      if (!gs?.tutorial) return true;
      const t = gs.tutorial;
      return t.step === 'done' || (t.step === 'ricochet' && !!t.shield && t.shield.alive === false);
    }, null, { timeout: 5000 }).then(() => true).catch(() => false);
  }
  expect(shieldDown, 'the golden ricochet brings the shield-bearer down').toBe(true);

  // The tutorial praises and finishes on its own: waves start, the tutorial is saved as done.
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.tutorial === null && gs.waves.stopped === false && gs.powerAvailable === true;
  }, null, { timeout: 15000 });
  const finished = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const hs = w.__game.scene.getScene('Hud');
    return {
      tutorialDone: localStorage.getItem('darafsh.tutorialDone'),
      skipped: !!hs.skip,
      powerVisible: hs.power.root.visible as boolean,
      wavesStopped: gs.waves.stopped as boolean,
    };
  });
  expect(finished.tutorialDone).toBe('1');
  expect(finished.skipped).toBe(false);
  expect(finished.wavesStopped).toBe(false);

  // ---- first wave for real -----------------------------------------------------------------
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.waves.stopped === false && gs.waves.info.index === 0 && gs.waves.enemies.some((e: any) => e.alive);
  }, null, { timeout: 12000 });
  const wave = await page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    return {
      index: gs.waves.info.index as number,
      total: gs.waves.info.total as number,
      imps: gs.waves.enemies.filter((e: any) => e.alive && e.type === 'imp').length,
      powerVisible: gs.hud.power.root.visible as boolean,
    };
  });
  expect(wave.index).toBe(0);
  expect(wave.total).toBeGreaterThan(1);
  expect(wave.imps).toBeGreaterThan(0);
  expect(wave.powerVisible).toBe(true);

  // The power orb introduces itself after the wave banner: corner tip with the school emblem and
  // a callout ring on the orb; it must not cover the aim line while the player draws.
  const powerGuide = await page.waitForFunction(() => {
    const hs = (window as unknown as { __game?: any }).__game?.scene.getScene('Hud');
    return hs?.guideVisible === true && hs.guideTitle === 'گوی قدرت';
  }, null, { timeout: 12000, polling: 50 });
  expect(await powerGuide.jsonValue()).toBe(true);
  const powerCheck = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const hs = w.__game.scene.getScene('Hud');
    const bow = { x: gs.hero.bowX as number, y: gs.hero.bowY as number };
    const target = gs.waves.enemies.find((e: any) => e.alive && e.type === 'imp');
    return {
      sub: hs.guideSub as string,
      rect: hs.guideRect as Rect,
      bow,
      callout: (hs.power.calloutLeft as number) > 0,
      target: target ? { x: target.hitX as number, y: (target.hitY as number) - 6 } : null,
    };
  });
  expect(powerCheck.sub).toContain('طلایی');
  expect(powerCheck.rect.x).toBeGreaterThanOrEqual(0);
  expect(powerCheck.rect.x + powerCheck.rect.w).toBeLessThanOrEqual(DESIGN.width);
  expect(powerCheck.rect.y).toBeGreaterThan(powerCheck.bow.y);
  expect(powerCheck.callout).toBe(true);
  expect(powerCheck.target).not.toBeNull();

  // Aim at the first imp while the tip is up: the dotted preview is live and stays uncovered.
  const firstImp = powerCheck.target!;
  const aimPoint = await designToViewport(page, firstImp.x, firstImp.y);
  await waitAimReady(page, 5000);
  await touch.start(aimPoint.x, aimPoint.y);
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.aim.aiming === true;
  }, null, { timeout: 3000 });
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.aim.charging === true && gs.aim.state.phase === 'golden';
  }, null, { timeout: 9000, polling: 20 });
  const powerAim = await checkGuideDuringAim(page);
  expect(powerAim.title).toBe('گوی قدرت');
  expectTipClear(powerAim);
  await page.screenshot({ path: 'qa-evidence/ux-review/06-power-orb-guide-360x640.jpg', type: 'jpeg', quality: 82 });

  // Re-aim at where the imp will be when the arrow lands, then let the golden shot fly. Imps walk
  // 66 px/s down the lane and pause now and then, so lead the walk and allow a retry.
  const aimImp = (leadPx: number) => page.evaluate((lead) => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    const bow = { x: gs.hero.bowX as number, y: gs.hero.bowY as number };
    const pts: number[] = [];
    const alive = gs.waves.enemies.filter((e: any) => e.alive && e.type === 'imp');
    let best: { x: number; y: number; s: number } | null = null;
    for (const e of alive) {
      const tx = e.hitX as number;
      const ty = (e.hitY as number) + lead;
      const dx = tx - bow.x;
      const dy = ty - bow.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      if (uy > -0.2) continue;
      gs.collider.tracePath(bow.x, bow.y, ux, uy, 0, 2600, 0, pts);
      if (pts.length < 4) continue;
      if (Math.hypot(pts[2] - bow.x, pts[3] - bow.y) < len - 4) continue; // a pillar covers this lane
      const s = Math.abs(tx - bow.x);
      if (!best || s < best.s) best = { x: bow.x + ux * 440, y: bow.y + uy * 440, s };
    }
    if (!best && alive.length) {
      const e = alive[0];
      const dx = (e.hitX as number) - bow.x;
      const dy = ((e.hitY as number) + lead) - bow.y;
      const len = Math.hypot(dx, dy) || 1;
      best = { x: bow.x + (dx / len) * 440, y: bow.y + (dy / len) * 440, s: 0 };
    }
    return best ? { x: best.x, y: best.y } : null;
  }, leadPx);
  const waveHit = async (firstHeld: boolean): Promise<boolean> => {
    if (!firstHeld) {
      await waitAimReady(page, 8000);
      const start = await aimImp(90);
      expect(start, 'an imp lane for the first wave shot').not.toBeNull();
      const sp = await designToViewport(page, start!.x, start!.y);
      await touch.start(sp.x, sp.y);
      await page.waitForFunction(() => {
        const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
        return gs?.aim.aiming === true;
      }, null, { timeout: 3000, polling: 20 });
      await page.waitForFunction(() => {
        const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
        return gs?.aim.charging === true && gs.aim.state.phase === 'golden';
      }, null, { timeout: 9000, polling: 20 });
    }
    const lead = await aimImp(34);
    if (lead) {
      const lp = await designToViewport(page, lead.x, lead.y);
      await touch.move(lp.x, lp.y);
      await page.waitForTimeout(160);
    }
    const before = await page.evaluate(() => {
      const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
      return { kills: gs.kills as number, damage: gs.damageDealt as number };
    });
    await touch.end();
    return page.waitForFunction((b) => {
      const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
      return !!gs && ((gs.kills as number) > b.kills || (gs.damageDealt as number) > b.damage);
    }, before, { timeout: 3500, polling: 30 }).then(() => true).catch(() => false);
  };
  let waveLanded = await waveHit(true);
  for (let attempt = 0; attempt < 2 && !waveLanded; attempt++) waveLanded = await waveHit(false);
  expect(waveLanded, 'the golden wave-1 shot lands on an imp').toBe(true);

  // ---- the White Div: QA only shortens the waves; intro and fight are real -----------------
  await page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    gs.waves.stop();
    for (const e of gs.waves.enemies) e.vanish();
    // A guide/form check should not end on a lost heart or drop the bow mid-aim: the hero stays
    // up and steady for this section. The boss, the barrier and the arrows are untouched.
    Object.defineProperty(gs.hero, 'invulnerable', { get: () => true });
    gs.staggerBow = () => undefined;
    gs.startBossIntro();
  });
  // No skip: the intro plays out; the chest-gem tip lands when it ends.
  await page.waitForFunction(() => {
    const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
    return gs?.boss.brain.state === 'phase1' && gs.aim.enabled === true && gs.aim.cooldownLeft <= 0;
  }, null, { timeout: 25000 });
  const introGuide = await page.waitForFunction(() => {
    const hs = (window as unknown as { __game?: any }).__game?.scene.getScene('Hud');
    if (!(hs?.guideVisible === true && hs.guideTitle === 'به نگین سینه بزن')) return false;
    return { title: hs.guideTitle as string, sub: hs.guideSub as string };
  }, null, { timeout: 6000, polling: 40 }).then((h) => h.jsonValue());
  expect(introGuide.sub).toContain('دو برابر');

  // Five real golden gem arrows (100 × 2.5 crit × 2 gem = 500 each) raise the 50% barrier.
  const gemOnScreen = () => page.evaluate(() => {
    const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
    const cam = gs.cameras.main;
    const p = gs.boss.gemPoint({ x: 0, y: 0 });
    return { x: (p.x - cam.worldView.x) * cam.zoom, y: (p.y - cam.worldView.y) * cam.zoom, hp: gs.boss.brain.hp as number };
  });
  let armored = false;
  for (let attempt = 0; attempt < 12 && !armored; attempt++) {
    await waitAimReady(page, 10000);
    const gem = await gemOnScreen();
    await fireAt(page, touch, { x: gem.x, y: gem.y }, {
      golden: true,
      onHeld: attempt === 0
        ? async () => {
          const check = await checkGuideDuringAim(page);
          expect(check.title).toBe('به نگین سینه بزن');
          expectTipClear(check);
          await page.screenshot({ path: 'qa-evidence/ux-review/07-boss-guide-360x640.jpg', type: 'jpeg', quality: 82 });
        }
        : undefined,
    });
    await page.waitForFunction((hpBefore) => {
      const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
      return !!gs && ((gs.boss.brain.hp as number) < hpBefore || gs.boss.brain.state !== 'phase1');
    }, gem.hp, { timeout: 3000, polling: 30 }).catch(() => undefined);
    armored = await page.evaluate(() => {
      const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
      return gs.boss.brain.state === 'armor' && gs.boss.brain.armored === true;
    });
  }
  expect(armored, 'the barrier forms at 50%').toBe(true);

  // The barrier tip names the real rule: golden passes, golden into the gem stuns him.
  const barrierGuide = await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    const hs = w.__game?.scene.getScene('Hud');
    if (gs?.boss.brain.state !== 'armor') return false;
    if (!(hs?.guideVisible === true && hs.guideTitle === 'سپر دیو بلند شد')) return false;
    return { title: hs.guideTitle as string, sub: hs.guideSub as string, armor: hs.barArmorOn as boolean };
  }, null, { timeout: 6000, polling: 40 }).then((h) => h.jsonValue());
  expect(barrierGuide.armor).toBe(true);
  expect(barrierGuide.sub).toContain('طلایی');
  expect(barrierGuide.sub).toContain('نگین');

  // A plain arrow (not golden) at the barrier: the tip stays up for the read, then the first
  // clang gets the one-shot reminder; the Div takes no damage from it. The Simorgh answers a
  // barrier once with a golden feather: it makes the next arrow golden and guided, so spend it
  // on the gem first and let the barrier close again before the plain arrow.
  const spendSimorgh = async (): Promise<void> => {
    await page.waitForFunction(() => {
      const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
      return gs.simorgh.flying === false;
    }, null, { timeout: 15000, polling: 50 });
    const feathered = await page.evaluate(() => (window as unknown as { __game: any }).__game.scene.getScene('Game').hero.feathered as boolean);
    if (!feathered) return;
    await waitAimReady(page, 10000);
    const gem = await gemOnScreen();
    await fireAt(page, touch, { x: gem.x, y: gem.y }, { golden: true });
    await page.waitForFunction(() => {
      const gs = (window as unknown as { __game: any }).__game.scene.getScene('Game');
      return gs.hero.feathered === false;
    }, null, { timeout: 4000, polling: 30 });
    await page.waitForTimeout(1500); // the guided arrow lands and the barrier answers
  };

  let blocked: { title: string; sub: string; hpBefore: number; hpAfter: number } | null = null;
  for (let attempt = 0; attempt < 5 && !blocked; attempt++) {
    await spendSimorgh();
    await page.waitForFunction(() => {
      const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
      return !!gs && gs.boss.brain.state === 'armor' && gs.hero.feathered === false && gs.simorgh.flying === false
        && gs.aim.enabled === true && gs.aim.aiming === false && gs.aim.cooldownLeft <= 0;
    }, null, { timeout: 30000, polling: 40 });
    const gem = await gemOnScreen();
    const p = await designToViewport(page, gem.x, gem.y);
    await touch.start(p.x, p.y);
    try {
      await page.waitForFunction(() => {
        const gs = (window as unknown as { __game?: any }).__game?.scene.getScene('Game');
        return gs?.aim.aiming === true;
      }, null, { timeout: 3000, polling: 20 });
      await page.waitForTimeout(240); // a short draw: nowhere near the golden window
      if (attempt === 0) {
        const check = await checkGuideDuringAim(page);
        expect(check.title).toBe('سپر دیو بلند شد');
        expectTipClear(check);
        await page.screenshot({ path: 'qa-evidence/ux-review/08-barrier-guide-360x640.jpg', type: 'jpeg', quality: 82 });
      }
    } finally {
      await touch.end();
    }
    blocked = await page.waitForFunction((hpBefore) => {
      const w = window as unknown as { __game?: any };
      const gs = w.__game?.scene.getScene('Game');
      const hs = w.__game?.scene.getScene('Hud');
      if (!(hs?.guideVisible === true && hs.guideTitle === 'سپر تیر را پس زد')) return false;
      if ((gs.boss.brain.hp as number) !== hpBefore) return false;
      return { title: hs.guideTitle as string, sub: hs.guideSub as string, hpBefore, hpAfter: gs.boss.brain.hp as number };
    }, gem.hp, { timeout: 3500, polling: 30 }).then((h) => h.jsonValue()).catch(() => null);
  }
  expect(blocked, 'an ordinary arrow clangs off the barrier and gets the reminder').not.toBeNull();
  expect(blocked!.sub).toContain('طلایی');
  const blockedLayout = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const hs = w.__game.scene.getScene('Hud');
    return { rect: hs.guideRect as Rect, bow: { x: gs.hero.bowX as number, y: gs.hero.bowY as number } };
  });
  expect(blockedLayout.rect.y).toBeGreaterThan(blockedLayout.bow.y);
  await page.screenshot({ path: 'qa-evidence/ux-review/09-blocked-guide-360x640.jpg', type: 'jpeg', quality: 82 });

  expect(pageErrors).toEqual([]);
});
