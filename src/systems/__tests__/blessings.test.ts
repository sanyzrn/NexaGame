import { describe, expect, it } from 'vitest';
import { BLESSINGS, SYNERGIES, pickBlessings, quiverGain, synergiesFor } from '../../data/blessings';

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

  it('ships 12–15 cards, each with a category and a rarity', () => {
    expect(BLESSINGS.length).toBeGreaterThanOrEqual(12);
    expect(BLESSINGS.length).toBeLessThanOrEqual(15);
    for (const b of BLESSINGS) {
      expect(['offense', 'defense', 'utility']).toContain(b.category);
      expect(['common', 'rare', 'epic']).toContain(b.rarity);
    }
    // Every category is represented (an offer can always mix play styles).
    for (const c of ['offense', 'defense', 'utility']) {
      expect(BLESSINGS.some((b) => b.category === c)).toBe(true);
    }
  });
});

describe('synergies', () => {
  it('wakes a named synergy only when both halves are held', () => {
    expect(synergiesFor(['quiver'])).toEqual([]);
    expect(synergiesFor(['quiver', 'flame']).map((s) => s.id)).toEqual(['dragon']);
    expect(synergiesFor(['ward', 'heart']).map((s) => s.id)).toEqual(['simorgh']);
    expect(synergiesFor(['feather', 'pierce']).map((s) => s.id)).toEqual(['arash']);
    expect(synergiesFor(['quiver', 'flame', 'heart', 'ward']).map((s) => s.id)).toEqual(['dragon', 'simorgh']);
  });

  it('points every synergy at two real blessings', () => {
    for (const s of SYNERGIES) {
      for (const k of s.pair) expect(BLESSINGS.some((b) => b.kind === k)).toBe(true);
    }
  });
});

describe('quiverGain', () => {
  it('fills the quiver and reports what the cap did not take', () => {
    expect(quiverGain(0, 3, 9)).toEqual({ next: 3, wasted: 0 });
    expect(quiverGain(8, 3, 9)).toEqual({ next: 9, wasted: 2 });
    expect(quiverGain(9, 3, 9)).toEqual({ next: 9, wasted: 3 });
  });
});
