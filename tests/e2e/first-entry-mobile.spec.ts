import { expect, test, type Page } from '@playwright/test';

/**
 * First entry on a small phone, inside a Telegram Mini App: title → school pick → «نبرد!» →
 * tutorial → wave 1 → the White Div and his two first-run guide lines.
 *
 * Runs at 360×640 (a small 9:16 phone) with touch, and with a stub `window.Telegram.WebApp`
 * installed before the bundle loads, so the bridge, the haptics path, the frame colours and the
 * safe areas are the real Telegram code paths. The run is the real first-play flow (no `?god=1`,
 * fresh storage): the tutorial is skipped with its own button, then the QA hooks skip the waves
 * and the boss intro. No gameplay rule is changed by this spec.
 */
const GAME_URL = '/?qa=1&perf=0&omen=&mood=day';
const DESIGN = { width: 1080, height: 1920 } as const;
const SCHOOL_ROSTAMI = { x: 790, y: 1120 } as const;

// A small 9:16 phone (the smallest common Android size).
test.use({ viewport: { width: 360, height: 640 } });

interface TouchDriver {
  start: (x: number, y: number) => Promise<void>;
  end: () => Promise<void>;
}

type Rect = { x: number; y: number; w: number; h: number };

/** True when a HUD box covers the aim corridor above the bow (the dotted preview's first stretch). */
function coversAimPath(r: Rect, bow: { x: number; y: number }): boolean {
  const left = bow.x - 140;
  const right = bow.x + 140;
  return r.x < right && r.x + r.w > left && r.y < bow.y && r.y + r.h > 0;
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

async function canvasBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.locator('#game > canvas').boundingBox();
  if (!box) throw new Error('Game canvas is not laid out');
  return box;
}

async function designToViewport(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = await canvasBox(page);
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

test('First entry on 360×640 in a Telegram Mini App: title, tutorial, boss guide cues', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.addInitScript(() => {
    const calls = {
      ready: 0, expand: 0, header: [] as string[], background: [] as string[], bottom: [] as string[],
      swipes: 0, closing: [] as boolean[], impacts: [] as string[], selections: 0, backShown: 0,
    };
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
      enableClosingConfirmation: () => { calls.closing.push(true); },
      disableClosingConfirmation: () => { calls.closing.push(false); },
      setHeaderColor: (c: string) => { calls.header.push(c); },
      setBackgroundColor: (c: string) => { calls.background.push(c); },
      setBottomBarColor: (c: string) => { calls.bottom.push(c); },
      openTelegramLink: () => undefined,
      onEvent: () => undefined,
      offEvent: () => undefined,
      HapticFeedback: {
        impactOccurred: (style: string) => { calls.impacts.push(style); },
        notificationOccurred: () => undefined,
        selectionChanged: () => { calls.selections++; },
      },
      BackButton: { show: () => { calls.backShown++; }, hide: () => undefined, onClick: () => undefined, offClick: () => undefined },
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
  });
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const t = w.__game?.scene.getScene('Title');
    const button = t?.layer?.find((o: any) => o.type === 'Container' && o.y === 1430 && o.input);
    return !!button && button.scaleY > 0.9;
  }, null, { timeout: 30_000 });

  // Small screen: the whole 9:16 canvas is on screen, and the start button is inside the viewport.
  const box = await canvasBox(page);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360.5);
  expect(box.y + box.height).toBeLessThanOrEqual(640.5);
  const start = await designToViewport(page, 540, 1430);
  expect(start.y).toBeLessThan(640);

  // Telegram bridge ran: ready/expand, frame colours, vertical swipes locked.
  const tg = await page.evaluate(() => (window as unknown as { __tg: any }).__tg);
  expect(tg.ready).toBe(1);
  expect(tg.expand).toBe(1);
  expect(tg.swipes).toBe(1);
  expect(tg.header.length).toBeGreaterThan(0);
  expect(tg.header[0]).toBe('#1a120c');
  expect(tg.bottom[0]).toBe('#1a120c');

  // The safe areas shifted the HUD down: 40 CSS px top + 30 CSS px bottom at 1/3 scale.
  const hudTop = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const hs = w.__game.scene.getScene('Hud');
    return { pauseY: hs.pause.y as number, groupY: hs.groupBar.root.y as number };
  });
  expect(hudTop.pauseY).toBeGreaterThan(84 + 100);
  expect(hudTop.groupY).toBeGreaterThan(70 + 100);

  const touch = await createTouch(page);

  // Pick a school: the tap saves the choice and sends a Telegram selection haptic.
  await tapDesign(page, touch, SCHOOL_ROSTAMI.x, SCHOOL_ROSTAMI.y);
  await page.waitForFunction(() => (window as unknown as { __svc: any }).__svc.settings.school === 'rostami');
  const picked = await page.evaluate(() => {
    const w = window as unknown as { __tg: any; __svc: any };
    return { chosen: w.__svc.settings.schoolChosen as boolean, selections: w.__tg.selections as number };
  });
  expect(picked.chosen).toBe(true);
  expect(picked.selections).toBeGreaterThan(0);

  // «نبرد!» with a real touch: the heavy Telegram impact fires and the tutorial starts.
  const before = await page.evaluate(() => (window as unknown as { __tg: any }).__tg.impacts.length as number);
  await tapDesign(page, touch, 540, 1430);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return gs?.mode === 'play' && gs.pendingStart === false && gs.tutorial !== null;
  }, null, { timeout: 30_000 });
  const afterStart = await page.evaluate(() => {
    const w = window as unknown as { __tg: any };
    return { impacts: w.__tg.impacts as string[], lastClosing: w.__tg.closing[w.__tg.closing.length - 1] as boolean };
  });
  expect(afterStart.impacts.length).toBeGreaterThan(before);
  expect(afterStart.impacts).toContain('heavy');
  expect(afterStart.lastClosing).toBe(true);

  // The tutorial caption and the skip button are on screen above the bottom safe area.
  const tut = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const hs = w.__game.scene.getScene('Hud');
    return {
      captionY: gs.tutorial.caption.y as number,
      captionVisible: gs.tutorial.caption.visible as boolean,
      skip: hs.skip ? { x: hs.skip.x as number, y: hs.skip.y as number, alpha: hs.skip.alpha as number } : null,
    };
  });
  expect(tut.captionVisible).toBe(true);
  expect(tut.captionY).toBeGreaterThan(0);
  expect(tut.captionY).toBeLessThan(DESIGN.height);
  expect(tut.skip).not.toBeNull();
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const hs = w.__game.scene.getScene('Hud');
    return !!hs.skip && hs.skip.alpha > 0.8;
  }, null, { timeout: 5_000 });
  const skipPos = await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const hs = w.__game.scene.getScene('Hud');
    return { x: hs.skip.x as number, y: hs.skip.y as number };
  });
  // Bottom safe inset is 90 design px: the skip button sits above it.
  expect(skipPos.y).toBeLessThan(DESIGN.height - 90 - 40);
  const skipView = await designToViewport(page, skipPos.x, skipPos.y);
  expect(skipView.y).toBeLessThan(640);

  // Skip the tutorial with its own button: the power orb appears and wave 1 starts.
  await tapDesign(page, touch, skipPos.x, skipPos.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return gs?.tutorial === null && gs?.waves.stopped === false && gs.powerAvailable === true;
  }, null, { timeout: 10_000 });

  // The first-run power-orb line arrives after the wave banner (skipped tutorial does not show it),
  // so check the orb is visible instead and move on to the boss.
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
  await page.evaluate(() => (window as unknown as { __game: any }).__game.scene.getScene('Game').boss.skipIntro());
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any; __elephant?: any };
    const gs = w.__game?.scene.getScene('Game');
    return gs?.boss.brain.state === 'phase1' && gs.aim.enabled === true && w.__elephant?.guideShown() === true;
  }, null, { timeout: 20_000 });

  // First-run boss guide: the chest-gem line appears once the intro ends, in the corner tip
  // (not the centre banner) so the dotted aim line to the gem stays visible.
  const intro = await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const hs = w.__game?.scene.getScene('Hud');
    const gs = w.__game?.scene.getScene('Game');
    if (hs?.guideVisible !== true || hs.guideTitle !== 'به نگین سینه بزن') return false;
    return { title: hs.guideTitle as string, sub: hs.guideSub as string, rect: hs.guideRect as Rect, bow: { x: gs.hero.bowX as number, y: gs.hero.bowY as number } };
  }, null, { timeout: 5_000 }).then((h) => h.jsonValue());
  expect(intro.sub).toContain('دو برابر');
  // The tip is on screen and stays below the bow: it never covers the aiming path.
  expect(intro.rect.x).toBeGreaterThanOrEqual(0);
  expect(intro.rect.x + intro.rect.w).toBeLessThanOrEqual(DESIGN.width);
  expect(intro.rect.y + intro.rect.h).toBeLessThanOrEqual(DESIGN.height);
  expect(coversAimPath(intro.rect, intro.bow)).toBe(false);

  // The 50% barrier forms: the second guide line says how to break the ward.
  await page.evaluate(() => {
    const w = window as unknown as { __game: any };
    const gs = w.__game.scene.getScene('Game');
    const brain = gs.boss.brain;
    while (brain.hpPct > 0.5) brain.hit({ damage: Math.round(brain.maxHp * 0.05), crit: true, gem: false });
    gs.hud.setBossHp(brain.hpPct);
  });
  const barrier = await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    const hs = w.__game?.scene.getScene('Hud');
    if (gs?.boss.brain.state !== 'armor') return false;
    if (!(hs?.guideVisible === true && hs.guideTitle === 'سپر دیو بلند شد' && hs.barArmorOn === true)) return false;
    return {
      title: hs.guideTitle as string, sub: hs.guideSub as string, rect: hs.guideRect as Rect,
      armor: hs.barArmorOn as boolean, bow: { x: gs.hero.bowX as number, y: gs.hero.bowY as number },
    };
  }, null, { timeout: 10_000 }).then((h) => h.jsonValue());
  expect(barrier).toMatchObject({ title: 'سپر دیو بلند شد', armor: true });
  // The barrier line names the real rule: a golden arrow passes, a golden gem hit stuns him.
  expect(barrier.sub).toContain('طلایی');
  expect(barrier.sub).toContain('نگین');
  expect(coversAimPath(barrier.rect, barrier.bow)).toBe(false);

  expect(pageErrors).toEqual([]);
});
