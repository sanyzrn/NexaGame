import { expect, test, type Page } from '@playwright/test';

/**
 * Mobile regression: backgrounding the game while a touch is held mid-run.
 *
 * Real CDP touch starts a draw, the page goes hidden (home button / app switch), the old finger
 * lifts while the app is away, and the page comes back. The run must freeze behind the pause menu
 * and the stale press must not leak into the resumed run:
 * - the pause menu opens exactly once, even if visibilitychange fires twice;
 * - hearts, the run clock and the wave clock do not advance while the menu is open;
 * - lifting the old touch fires no arrow (and leaves no aim latched);
 * - «ادامه» resumes, and a fresh touch aims and shoots normally.
 *
 * EMULATION LIMIT: Chromium headless (the PR check runner) cannot background a tab, so
 * document.hidden / visibilityState are overridden and a real `visibilitychange` event is
 * dispatched. main.ts's real listener, GameScene.autoPause and PauseScene all run unmodified;
 * only the browser's own visibility transition (and the pointercancel some mobile browsers send
 * when they background) is simulated. The game loop is paused by Phaser's own handler while
 * "hidden", as in a real background tab; the freeze checks run after the page is visible again
 * with the pause menu still open.
 */
const GAME_URL = '/?era=seljuk&god=1&qa=1&perf=0&omen=&mood=day';
const DESIGN = { width: 1080, height: 1920 } as const;
const START_BUTTON = { x: 540, y: 1430 } as const;
/** Clear of the HUD, above the hero: a normal aim press. */
const AIM_POINT = { x: 540, y: 1150 } as const;
/** PauseScene's «ادامه» button (PauseScene.ts: panel centre + (-W/2 + 236)). */
const RESUME_BUTTON = { x: 540, y: 676 } as const;

interface TouchDriver {
  start: (x: number, y: number, id?: number) => Promise<void>;
  end: () => Promise<void>;
}

async function createTouch(page: Page): Promise<TouchDriver> {
  const cdp = await page.context().newCDPSession(page);
  return {
    async start(x, y, id = 1) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y, id, radiusX: 4, radiusY: 4, force: 1 }],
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

/** Overrides the document visibility state and dispatches the real visibilitychange event. */
async function installVisibilitySwitch(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __setVisibility?: (next: 'visible' | 'hidden') => void };
    let state: 'visible' | 'hidden' = document.visibilityState === 'hidden' ? 'hidden' : 'visible';
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    w.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
}

async function setVisibility(page: Page, next: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((s) => {
    (window as unknown as { __setVisibility: (n: 'visible' | 'hidden') => void }).__setVisibility(s);
  }, next);
}

interface RunState {
  hearts: number;
  runMs: number;
  waveIndex: number;
  waveT: number;
  waveWaitLeft: number;
  shots: number;
  projectiles: number;
  aiming: boolean;
}

async function readRun(page: Page): Promise<RunState> {
  return page.evaluate(() => {
    const gs = (window as any).__game.scene.getScene('Game');
    return {
      hearts: gs.hearts as number,
      runMs: gs.runMs as number,
      waveIndex: gs.waves.info.index as number,
      waveT: gs.waves.waveT as number,
      waveWaitLeft: gs.waves.waitLeft as number,
      shots: gs.shots as number,
      projectiles: gs.projectiles.activeCount as number,
      aiming: gs.aim.aiming as boolean,
    };
  });
}

test('Seljuk mobile: backgrounding a held touch opens pause once and the resume is clean', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(GAME_URL);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const t = w.__game?.scene.getScene('Title');
    const button = t?.layer?.find((o: any) => o.type === 'Container' && o.y === 1430 && o.input);
    return !!button && button.scaleY > 0.9;
  }, null, { timeout: 30_000 });

  // Count every time the pause menu is built, so a double event cannot open two menus unseen.
  await page.evaluate(() => {
    const w = window as unknown as { __game: any; __pauseOpens?: number };
    w.__pauseOpens = 0;
    w.__game.scene.getScene('Pause').events.on('create', () => {
      w.__pauseOpens = (w.__pauseOpens ?? 0) + 1;
    });
  });
  await installVisibilitySwitch(page);

  const touch = await createTouch(page);
  await tapDesign(page, touch, START_BUTTON.x, START_BUTTON.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const gs = w.__game?.scene.getScene('Game');
    return gs?.mode === 'play' && gs.pendingStart === false;
  }, null, { timeout: 30_000 });

  // Push the waves forward so both the wave clock and the run clock are live.
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').waves.info.index >= 0;
  }, null, { timeout: 20_000 });

  // Hold a real mid-run draw: the bow is charging when the app goes away.
  const aim = await designToViewport(page, AIM_POINT.x, AIM_POINT.y);
  await touch.start(aim.x, aim.y);
  await page.waitForFunction(() => (window as any).__game.scene.getScene('Game').aim.aiming === true, null, { timeout: 5_000 });
  // The shot count at the moment the app goes away: nothing after this may add to it until
  // the player makes a fresh shot on purpose.
  const held = await readRun(page);
  expect(held.aiming).toBe(true);

  // Background the app while the finger is still down (twice: one real transition, one duplicate).
  await setVisibility(page, 'hidden');
  await setVisibility(page, 'hidden');
  // The old finger lifts while the app is away; the browser owes the page no pointerup.
  await touch.end();
  // Return to the app: Phaser's loop wakes, the queued pause menu builds.
  await setVisibility(page, 'visible');

  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const g = w.__game;
    return g?.scene.isActive('Pause') === true && g.scene.isPaused('Game') === true;
  }, null, { timeout: 10_000 });
  await page.waitForTimeout(250);

  const opened = await page.evaluate(() => {
    const w = window as unknown as { __game: any; __pauseOpens?: number };
    const pauseScenes = w.__game.scene.getScenes(false).filter((s: any) => s.scene.key === 'Pause');
    return { opens: w.__pauseOpens ?? 0, instances: pauseScenes.length, active: w.__game.scene.isActive('Pause') };
  });
  expect(opened.opens, 'one backgrounding event opened more than one pause menu').toBe(1);
  expect(opened.instances, 'a second Pause scene was left behind').toBe(1);
  expect(opened.active).toBe(true);

  // With the page visible again and the menu open, the whole run must be frozen.
  const before = await readRun(page);
  await page.waitForTimeout(1_000);
  const after = await readRun(page);
  expect(after.hearts, 'hearts changed while the pause menu was open').toBe(before.hearts);
  expect(after.runMs, 'the run clock advanced while the pause menu was open').toBe(before.runMs);
  expect(after.waveIndex, 'the wave advanced while the pause menu was open').toBe(before.waveIndex);
  expect(after.waveT, 'the wave clock advanced while the pause menu was open').toBe(before.waveT);
  expect(after.waveWaitLeft, 'the between-waves clock advanced while the pause menu was open').toBe(before.waveWaitLeft);
  expect(after.aiming, 'the stale held touch is still latched after backgrounding').toBe(false);
  expect(after.projectiles, 'lifting the old touch fired an arrow').toBe(0);
  expect(after.shots, 'lifting the old touch counted a shot').toBe(held.shots);

  // «ادامه» resumes the run, and a fresh touch must aim and shoot normally.
  await tapDesign(page, touch, RESUME_BUTTON.x, RESUME_BUTTON.y);
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    const g = w.__game;
    return g?.scene.isActive('Pause') === false && g.scene.isPaused('Game') === false;
  }, null, { timeout: 10_000 });
  const resumedBeforeTouch = await readRun(page);
  expect(resumedBeforeTouch.aiming, 'the resumed run cannot accept a fresh touch').toBe(false);
  expect(resumedBeforeTouch.shots, 'a shot was counted before the fresh touch').toBe(held.shots);

  await touch.start(aim.x, aim.y, 2);
  await page.waitForFunction(() => (window as any).__game.scene.getScene('Game').aim.aiming === true, null, { timeout: 5_000 });
  await touch.end();
  await page.waitForFunction(() => {
    const w = window as unknown as { __game?: any };
    return w.__game?.scene.getScene('Game').projectiles.activeCount > 0;
  }, null, { timeout: 5_000 });

  const resumed = await readRun(page);
  expect(resumed.projectiles, 'the fresh touch after Resume did not shoot').toBeGreaterThan(0);
  expect(resumed.shots, 'the fresh touch after Resume did not count exactly one shot').toBe(held.shots + 1);
  expect(pageErrors).toEqual([]);
});
