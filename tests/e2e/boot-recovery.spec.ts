import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * Boot UI recovery, as a player meets it on the production bundle:
 *   - a normal start never exposes the hidden retry screen to the keyboard;
 *   - a bundle that never arrives shows the Persian error panel, with a Retry button that takes
 *     focus and is usable from the keyboard once the network is back;
 *   - a slow boot that crosses the 25 s timeout clears the stale error panel when it finally runs.
 *
 * Only the bundle response is held or aborted. The startup, splash, timeout and game boot are the
 * real ones. `?qa=1` exposes `window.__game` in the production build so the Title scene can be read.
 */

const BUNDLE = /\/bundle\/.*\.js$/;
const ERROR_TITLE = 'میدان آماده نشد';
const ERROR_NOTE = 'اتصال اینترنت را بررسی کن و دوباره تلاش کن.';
const RETRY = 'تلاش دوباره';

interface BootProbe {
  __game?: { scene: { isActive: (key: string) => boolean } };
  __darafshBooted?: boolean;
}

async function waitForTitle(page: Page, timeout = 90_000): Promise<void> {
  await page.waitForFunction(() => {
    const w = window as unknown as BootProbe;
    return w.__darafshBooted === true && w.__game?.scene.isActive('Title') === true;
  }, null, { timeout });
}

async function focusInsideErrorScreen(page: Page): Promise<boolean> {
  return page.evaluate(() => !!(document.activeElement as Element | null)?.closest?.('#error-screen'));
}

test('normal startup keeps the hidden retry screen out of the tab order', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // Hold the bundle for a moment so the pre-boot splash is still on screen while the keyboard is
  // probed. The hidden retry panel must stay unreachable before the game boots, not only after.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const holdBundle = async (route: Route) => {
    await held;
    await route.continue();
  };
  await page.route(BUNDLE, holdBundle);

  await page.goto('/?qa=1&perf=0', { waitUntil: 'commit' });

  const screen = page.locator('#error-screen');
  const retry = page.locator('#boot-error-retry');
  const splash = page.locator('#splash');

  await expect(splash).toBeVisible();
  await expect(screen).toBeHidden();
  await expect(screen).toHaveAttribute('inert', '');
  expect(await focusInsideErrorScreen(page)).toBe(false);

  // Real Tab presses during the splash must never land on the invisible retry button.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInsideErrorScreen(page), `Tab ${i + 1} during the splash focused the hidden retry screen`).toBe(false);
  }
  // The splash is still up, so these presses happened before the game booted.
  await expect(splash).toBeVisible();

  release();
  await waitForTitle(page);

  await expect(screen).toBeHidden();
  await expect(screen).toHaveAttribute('aria-hidden', 'true');
  await expect(screen).toHaveAttribute('inert', '');
  await expect(retry).toBeHidden();

  // After the boot the retry button stays unreachable too.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInsideErrorScreen(page), `Tab ${i + 1} focused the hidden retry screen`).toBe(false);
  }
  // Neither can a programmatic focus.
  const programmatic = await page.evaluate(() => {
    const button = document.getElementById('boot-error-retry') as HTMLButtonElement | null;
    button?.focus();
    return document.activeElement === button;
  });
  expect(programmatic).toBe(false);

  // The successful screen owns the page: splash gone, canvas laid out, no fatal errors.
  await expect(page.locator('#splash')).toHaveCount(0);
  await expect(page.locator('#game > canvas')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('a failed bundle shows the Persian retry panel, focused and usable from the keyboard', async ({ page }) => {
  const block = (route: Route) => route.abort();
  await page.route(BUNDLE, block);

  await page.goto('/?qa=1&perf=0', { waitUntil: 'commit' });

  const screen = page.locator('#error-screen');
  await expect(screen).toHaveClass(/error-visible/, { timeout: 35_000 });
  await expect(screen).toBeVisible();

  const dialog = page.getByRole('alertdialog', { name: ERROR_TITLE });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(ERROR_NOTE);
  await expect(screen).toHaveAttribute('aria-hidden', 'false');
  await expect(screen).not.toHaveAttribute('inert', '');

  const retry = page.getByRole('button', { name: RETRY });
  await expect(retry).toBeVisible();
  await expect(retry).toBeFocused();
  expect(await retry.evaluate((el) => (el as HTMLElement).tabIndex)).toBe(0);

  // With the network back, Enter on the focused button reloads into the game.
  await page.unroute(BUNDLE, block);
  await page.keyboard.press('Enter');
  await waitForTitle(page);

  await expect(screen).toBeHidden();
  await expect(screen).toHaveAttribute('aria-hidden', 'true');
  await expect(screen).toHaveAttribute('inert', '');
  expect(await page.evaluate(() => (window as unknown as BootProbe).__darafshBooted === true)).toBe(true);
});

test('a successful late boot clears the stale timeout error overlay', async ({ page }) => {
  const slow = async (route: Route) => {
    await new Promise((resolve) => setTimeout(resolve, 27_000));
    await route.continue();
  };
  await page.route(BUNDLE, slow);

  await page.goto('/?qa=1&perf=0', { waitUntil: 'commit' });

  const screen = page.locator('#error-screen');
  // The timeout shows the panel before the delayed bundle arrives.
  await expect(screen).toHaveClass(/error-visible/, { timeout: 32_000 });
  await expect(page.getByRole('alertdialog', { name: ERROR_TITLE })).toBeVisible();

  await waitForTitle(page, 120_000);

  // The late boot won: the stale panel is gone and no longer interactive.
  await expect(screen).not.toHaveClass(/error-visible/);
  await expect(screen).toBeHidden();
  await expect(screen).toHaveAttribute('aria-hidden', 'true');
  await expect(screen).toHaveAttribute('inert', '');
  expect(await focusInsideErrorScreen(page)).toBe(false);
  await expect(page.locator('#splash')).toHaveCount(0);
  await expect(page.locator('#game > canvas')).toBeVisible();
});
