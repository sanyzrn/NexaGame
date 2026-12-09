import { expect, test, type Page } from '@playwright/test';

/**
 * The three result states after a victory, checked with a fixture instead of a full playthrough:
 *  1. a real campaign unlock — a chapter really opened (gold «عصر تازه باز شد» banner);
 *  2. a replay of an open chapter — nothing was granted (no unlock message);
 *  3. a direct `?era=` entry — the campaign is never touched (no unlock message, storage unchanged).
 * Every state must also show the way back to chapter selection («⏳ زمان‌ها»).
 */

const URL = '/?god=1&perf=0&omen=&mood=day';

const ERA = { id: 'samanid', name: 'سامانی', bossName: 'دیو کتاب‌سوز' };
const NEXT = { id: 'ghaznavid', name: 'غزنوی', bossName: 'دیو فیل' };

const STATS = {
  won: true, kills: 18, shots: 22, goldenShots: 9, bestCombo: 11, damageDealt: 4200, groupDamage: 950,
  heartsLost: 1, heartsLeft: 2, rescued: false, reachedBoss: true, goldenPct: 9 / 22, score: 14500, stars: 3,
};

type Kind = 'unlock' | 'replay' | 'direct';

/** Opens the Result scene straight away with fixture data (no run). */
async function openResult(page: Page, kind: Kind): Promise<void> {
  await page.goto(URL);
  await page.waitForFunction(() => !!(window as unknown as { __game?: any }).__game?.scene.isActive('Title'), null, { timeout: 90_000 });
  await page.evaluate(({ kind, stats, era, next }) => {
    const w = window as unknown as { __game: any };
    w.__game.scene.stop('Title');
    w.__game.scene.start('Result', {
      stats,
      heroName: 'پهلوان',
      groupName: 'لشکر دوستان',
      groupHp: 5400,
      groupHpMax: 9000,
      members: [],
      isNewBest: false,
      epicLine: 'تیرت از میان دو دیو گذشت',
      school: 'rostami',
      homa: false,
      omen: null,
      moment: 'یک تیر، دو دیو',
      blessings: [],
      synergies: [],
      challenge: null,
      era,
      nextEra: kind === 'unlock' ? next : null,
      unlockedEra: kind === 'unlock' ? next : null,
      directEntry: kind === 'direct',
    });
  }, { kind, stats: STATS, era: ERA, next: NEXT });
  // The panel lands, then hurry the counting; wait until its buttons are on screen.
  await page.waitForFunction(() => (window as unknown as { __game: any }).__game.scene.getScene('Result')?.panel?.y === 0, null, { timeout: 30_000 });
  await page.evaluate(() => {
    const r = (window as unknown as { __game: any }).__game.scene.getScene('Result');
    r.fast = true;
    r.tweens.timeScale = 6;
  });
  await page.waitForFunction(() => {
    const r = (window as unknown as { __game: any }).__game.scene.getScene('Result');
    const find = (o: any): boolean => {
      if (!o) return false;
      if (o.text === '⏳ زمان‌ها') return true;
      return Array.isArray(o.list) && o.list.some(find);
    };
    return !!r?.panel && find(r.panel);
  }, null, { timeout: 30_000 });
}

/** Every text string on the result screen (panel and the notice above it). */
async function texts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const r = (window as unknown as { __game: any }).__game.scene.getScene('Result');
    const out: string[] = [];
    const walk = (o: any): void => {
      if (!o) return;
      if (typeof o.text === 'string' && o.text) out.push(o.text);
      if (Array.isArray(o.list)) o.list.forEach(walk);
    };
    walk(r.panel);
    walk(r.unlockBanner);
    walk(r.unlockNote);
    return out;
  });
}

test('a real unlock names the new era and offers the time jump and the chapter list', async ({ page }) => {
  await openResult(page, 'unlock');
  const all = await texts(page);
  const banner = await page.evaluate(() => {
    const r = (window as unknown as { __game: any }).__game.scene.getScene('Result');
    const out: string[] = [];
    const walk = (o: any): void => {
      if (!o) return;
      if (typeof o.text === 'string' && o.text) out.push(o.text);
      if (Array.isArray(o.list)) o.list.forEach(walk);
    };
    walk(r.unlockBanner);
    return { visible: !!r.unlockBanner?.visible, alpha: r.unlockBanner?.alpha ?? 0, text: out.join(' | ') };
  });
  expect(banner.visible).toBe(true);
  expect(banner.alpha).toBeGreaterThan(0.9);
  expect(banner.text).toContain('عصر تازه باز شد: غزنوی');
  expect(all.join(' | ')).toContain('سفر به عصر غزنوی');
  expect(all).toContain('⏳ زمان‌ها');
  await page.screenshot({ path: 'test-results/result-unlock.png' });
});

test('a replay that granted nothing shows no unlock message, only the quiet line', async ({ page }) => {
  await openResult(page, 'replay');
  const all = await texts(page);
  const state = await page.evaluate(() => {
    const r = (window as unknown as { __game: any }).__game.scene.getScene('Result');
    return { banner: !!r.unlockBanner, note: r.unlockNote?.text ?? null, alpha: r.unlockNote?.alpha ?? 0 };
  });
  expect(state.banner).toBe(false);
  expect(state.note).toContain('عصر تازه‌ای باز نشد');
  expect(state.alpha).toBeGreaterThan(0.9);
  expect(all.join(' | ')).not.toContain('عصر تازه باز شد');
  expect(all).not.toContain('سفر به عصر غزنوی');
  // No unlock means the plain replay button stays.
  expect(all.join(' | ')).toContain('دوباره');
  expect(all).toContain('⏳ زمان‌ها');
});

test('a direct ?era= entry never shows an unlock message and leaves progress alone', async ({ page }) => {
  await page.goto(URL);
  const before = await page.evaluate(() => localStorage.getItem('darafsh.era.unlocked'));
  await openResult(page, 'direct');
  const all = await texts(page);
  const state = await page.evaluate(() => {
    const r = (window as unknown as { __game: any }).__game.scene.getScene('Result');
    return { banner: !!r.unlockBanner, note: r.unlockNote?.text ?? null };
  });
  expect(state.banner).toBe(false);
  expect(state.note).toContain('پیوند مستقیم');
  expect(all.join(' | ')).not.toContain('عصر تازه باز شد');
  expect(all).toContain('⏳ زمان‌ها');
  const after = await page.evaluate(() => localStorage.getItem('darafsh.era.unlocked'));
  expect(after).toBe(before);
});
