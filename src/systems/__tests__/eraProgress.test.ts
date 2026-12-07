import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ERAS } from '../../data/eras';

const saved = new Map<string, string>();
const location = { search: '' };

beforeEach(() => {
  saved.clear();
  location.search = '';
  vi.resetModules();
  vi.stubGlobal('window', {
    location,
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('era progression', () => {
  it('unlocks every era in order as the previous boss falls', async () => {
    const progress = await import('../eraProgress');
    expect(ERAS).toHaveLength(17);
    expect(progress.canSelectEra(1)).toBe(false);
    for (let i = 0; i < ERAS.length; i++) {
      expect(progress.selectEra(i)).toBe(true);
      expect(progress.currentEra().id).toBe(ERAS[i].id);
      expect(progress.completeEra(progress.currentEra())?.id).toBe(ERAS[i + 1]?.id);
    }
  });

  it('lets the tester visit any era and restores their campaign selection on exit', async () => {
    const progress = await import('../eraProgress');
    progress.completeEra(progress.currentEra());
    expect(progress.selectEra(1)).toBe(true);
    const campaign = [...saved];
    progress.setEraTestMode(true);
    expect(progress.currentIndex()).toBe(1);
    for (let i = ERAS.length - 1; i >= 0; i--) {
      expect(progress.selectEra(i)).toBe(true);
      expect(progress.currentIndex()).toBe(i);
      expect(progress.completeEra(progress.currentEra())).toBeNull();
    }
    expect(progress.selectEra(ERAS.length)).toBe(false);
    expect([...saved]).toEqual(campaign);
    progress.setEraTestMode(false);
    expect(progress.currentIndex()).toBe(1);
    expect(progress.unlockedIndex()).toBe(1);
  });

  it('opens Khwarazmian after a normal Seljuk campaign win', async () => {
    const progress = await import('../eraProgress');
    // Unlock up to the Seljuk chapter through the campaign, one boss at a time.
    for (let i = 0; i < 5; i++) {
      expect(progress.selectEra(i)).toBe(true);
      expect(progress.completeEra(progress.currentEra())?.id).toBe(ERAS[i + 1].id);
    }
    expect(progress.unlockedIndex()).toBe(5);
    expect(progress.selectEra(5)).toBe(true);
    expect(progress.currentEra().id).toBe('seljuk');
    const next = progress.completeEra(progress.currentEra());
    expect(next?.id).toBe('khwarazmian');
    expect(progress.isUnlocked(6)).toBe(true);
    expect(saved.get('darafsh.era.unlocked')).toBe('6');
  });

  it('never grants campaign progress from a direct ?era= QA entry', async () => {
    location.search = '?era=khwarazmian&qa=1';
    const progress = await import('../eraProgress');
    expect(progress.currentEra().id).toBe('khwarazmian');
    expect(progress.completeEra(progress.currentEra())).toBeNull();
    expect(progress.unlockedIndex()).toBe(0);
    expect(saved.size).toBe(0);
    // Nor does a direct Seljuk run open Khwarazmian.
    location.search = '?era=seljuk&qa=1';
    expect(progress.completeEra(ERAS[5])).toBeNull();
    expect(progress.isUnlocked(6)).toBe(false);
    expect(saved.size).toBe(0);
  });

  it('accepts a web link into an exact era and leaves it when the tester exits', async () => {
    location.search = '?god=1&era=sasanian';
    const progress = await import('../eraProgress');
    expect(progress.isEraTestMode()).toBe(true);
    expect(progress.currentEra().id).toBe('sasanian');
    progress.setEraTestMode(false);
    expect(progress.currentIndex()).toBe(0);
  });
});
