import { describe, expect, it } from 'vitest';
import { BLESSINGS, pickBlessings } from '../../data/blessings';

describe('pickBlessings', () => {
  it('offers three different blessings', () => {
    const offer = pickBlessings();
    expect(offer).toHaveLength(3);
    expect(new Set(offer.map((b) => b.kind)).size).toBe(3);
    for (const b of offer) expect(BLESSINGS).toContain(b);
  });

  it('never draws more than the pool holds', () => {
    expect(pickBlessings(BLESSINGS, 99)).toHaveLength(BLESSINGS.length);
    expect(pickBlessings([], 3)).toEqual([]);
    expect(pickBlessings(BLESSINGS, 0)).toEqual([]);
  });

  it('respects a filtered pool (a run never offers the same blessing twice)', () => {
    const pool = BLESSINGS.filter((b) => b.kind !== 'heart');
    const offer = pickBlessings(pool, 3);
    expect(offer.some((b) => b.kind === 'heart')).toBe(false);
  });

  it('is deterministic for a fixed rng', () => {
    const rnd = () => 0;
    expect(pickBlessings(BLESSINGS, 3, rnd).map((b) => b.kind)).toEqual(
      pickBlessings(BLESSINGS, 3, rnd).map((b) => b.kind),
    );
  });

  it('keeps a distinct kind, a name and an effect line for every blessing', () => {
    expect(new Set(BLESSINGS.map((b) => b.kind)).size).toBe(BLESSINGS.length);
    for (const b of BLESSINGS) {
      expect(b.name.length).toBeGreaterThan(0);
      expect(b.line.length).toBeGreaterThan(0);
    }
  });
});
