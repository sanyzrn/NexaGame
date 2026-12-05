import { describe, expect, it } from 'vitest';
import { SAND, SAND_BOSS, SandCycle } from '../sandRules';

describe('SandCycle', () => {
  it('starts in a calm, straight-shot window', () => {
    const s = new SandCycle();
    expect(s.phase).toBe('calm');
    expect(s.safe).toBe(true);
    expect(s.wind).toBe(0);
    expect(s.driftDegPerSec).toBe(0);
    expect(s.phaseLeft).toBe(SAND.calmMs);
  });

  it('telegraphs before it blows, and the gust is not safe', () => {
    const s = new SandCycle();
    expect(s.tick(SAND.calmMs)).toEqual(['warning']);
    expect(s.phase).toBe('warning');
    expect(s.safe).toBe(false);
    expect(s.wind).toBeGreaterThan(0);
    expect(s.driftDegPerSec).toBeGreaterThan(0);

    expect(s.tick(SAND.warningMs)).toEqual(['gust']);
    expect(s.phase).toBe('gust');
    expect(s.safe).toBe(false);
    expect(s.wind).toBe(1);
    expect(s.driftDegPerSec).toBe(SAND.gustDriftDegPerSec);
  });

  it('settles, then returns to a clean window', () => {
    const s = new SandCycle();
    s.tick(SAND.calmMs + SAND.warningMs + SAND.gustMs);
    expect(s.phase).toBe('settle');
    expect(s.wind).toBeLessThan(0.4);
    expect(s.driftDegPerSec).toBeLessThan(SAND.gustDriftDegPerSec);

    expect(s.tick(SAND.settleMs)).toEqual(['calm']);
    expect(s.safe).toBe(true);
    expect(s.wind).toBe(0);
    expect(s.driftDegPerSec).toBe(0);
    expect(s.roundsSurvived).toBe(1);
  });

  it('carries a long frame through several phases without spinning', () => {
    const s = new SandCycle();
    const entered = s.tick(SAND.calmMs + SAND.warningMs + SAND.gustMs + SAND.settleMs + 100);
    expect(entered).toEqual(['warning', 'gust', 'settle', 'calm']);
    expect(s.phase).toBe('calm');
    expect(s.phaseLeft).toBe(SAND.calmMs - 100);
  });

  it('gives the boss a shorter calm and a longer storm', () => {
    expect(SAND_BOSS.calmMs).toBeLessThan(SAND.calmMs);
    expect(SAND_BOSS.gustMs).toBeGreaterThan(SAND.gustMs);
    expect(SAND_BOSS.gustDriftDegPerSec).toBeGreaterThan(SAND.gustDriftDegPerSec);
    const s = new SandCycle(SAND_BOSS);
    expect(s.phaseLeft).toBe(SAND_BOSS.calmMs);
  });
});
