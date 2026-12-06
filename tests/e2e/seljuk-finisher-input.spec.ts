import { expect, test, type Page } from '@playwright/test';

async function boot(page: Page, era: 'seljuk' | 'ghaznavid') {
  await page.goto(`/?era=${era}&god=1&qa=1&perf=0&omen=&mood=day`);
  await page.waitForFunction(() => {
    const title = (window as any).__game?.scene.getScene('Title');
    const start = title?.layer?.find((obj: any) => obj.type === 'Container' && obj.y === 1430 && obj.input);
    return title?.scene.isActive() && start?.scaleY > 0.9;
  }, null, { timeout: 30_000 });
  const canvas = await page.locator('#game > canvas').boundingBox();
  if (!canvas) throw new Error('Game canvas is not laid out');
  const x = canvas.x + canvas.width / 2;
  const y = canvas.y + canvas.height * 1540 / 1920;
  await page.touchscreen.tap(x, canvas.y + canvas.height * 1430 / 1920);
  await page.waitForFunction(() => {
    const gs = (window as any).__game?.scene.getScene('Game');
    return gs?.mode === 'play' && gs.pendingStart === false;
  }, null, { timeout: 30_000 });
  expect(await page.evaluate(() => (window as any).__game.scene.getScene('Game').era.id)).toBe(era);
  const cdp = await page.context().newCDPSession(page);
  return {
    x, y,
    down: () => cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x, y, id: 1 }],
    }),
    up: (type: 'touchEnd' | 'touchCancel' = 'touchEnd') =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [] }),
  };
}

async function startFinisher(page: Page) {
  // Seed the scene at the finisher. Step just its intro clock so a slow machine cannot
  // turn an intended early press into a ready press. Inputs still go through Chromium and Phaser.
  await page.evaluate(() => {
    const gs = (window as any).__game.scene.getScene('Game');
    gs.startFinisher();
    gs.hud.events.off('update', gs.finisher.onUpdate);
  });
}

async function advanceFinisher(page: Page) {
  await page.evaluate(() => {
    const finisher = (window as any).__game.scene.getScene('Game').finisher;
    for (let frame = 0; frame < 20; frame++) finisher.update(16);
  });
}

async function state(page: Page) {
  return page.evaluate(() => {
    const f = (window as any).__game.scene.getScene('Game').finisher;
    return f && { phase: f.phase, pending: f.pendingTouch != null, ringIn: f.ringIn as number };
  });
}

test('Seljuk: only a new touch held through readiness starts the finisher', async ({ page }) => {
  const input = await boot(page, 'seljuk');
  await input.down(); // An in-flight gameplay press must not be inherited.
  await startFinisher(page);
  expect(await state(page)).toEqual({ phase: 'waiting', pending: false, ringIn: 0 });
  await input.up();

  await page.mouse.move(input.x, input.y);
  await page.mouse.down();
  expect(await state(page)).toMatchObject({ phase: 'waiting', pending: false });
  await page.mouse.up();

  for (const end of ['touchEnd', 'touchCancel'] as const) {
    await input.down();
    expect(await state(page)).toMatchObject({ phase: 'waiting', pending: true });
    await input.up(end);
    expect(await state(page)).toMatchObject({ phase: 'waiting', pending: false });
  }

  await input.down();
  expect(await state(page)).toMatchObject({ phase: 'waiting', pending: true });
  await advanceFinisher(page);
  expect(await state(page)).toMatchObject({ phase: 'holding', pending: false });
  await input.up();
  expect(await state(page)).toBeNull();
});

test('Ghaznavid: early touch is ignored and a new ready press still starts the finisher', async ({ page }) => {
  const input = await boot(page, 'ghaznavid');
  await startFinisher(page);
  await input.down();
  expect(await state(page)).toMatchObject({ phase: 'waiting', pending: false });
  await advanceFinisher(page);
  expect(await state(page)).toMatchObject({ phase: 'waiting', pending: false });
  await input.up();
  await input.down();
  expect(await state(page)).toMatchObject({ phase: 'holding', pending: false });
  await input.up();
  expect(await state(page)).toBeNull();
});
