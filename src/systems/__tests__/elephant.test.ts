import { describe, expect, it } from 'vitest';
import { ENEMIES, GHAZNAVID } from '../../data/entities';
import { ERAS } from '../../data/eras';
import { WAVES, scheduleWave } from '../../data/waves';
import { ELEPHANT, ElephantCycle } from '../elephantRules';

const ghaz = ERAS.find((e) => e.id === 'ghaznavid')!;

describe('ElephantCycle', () => {
  it('starts guarded: the barding turns arrows and no weak point is open', () => {
    const c = new ElephantCycle();
    expect(c.phase).toBe('guard');
    expect(c.guarded).toBe(true);
    expect(c.exposed).toBe(false);
    expect(c.open).toBe(false);
    expect(c.flank).toBe(false);
    expect(c.damageMul).toBe(1);
    expect(c.stagger()).toBe(false);
  });

  it('telegraphs a wind-up, then charges, then reels when the neck is missed', () => {
    const c = new ElephantCycle();
    expect(c.tick(ELEPHANT.guardMs)).toEqual(['windup']);
    expect(c.phase).toBe('windup');
    expect(c.open).toBe(true);
    expect(c.exposed).toBe(true);
    expect(c.tick(ELEPHANT.windupMs)).toEqual(['charge']);
    expect(c.phase).toBe('charge');
    expect(c.open).toBe(true);
    expect(c.tick(ELEPHANT.chargeMs)).toEqual(['reel']);
    expect(c.flank).toBe(true);
    expect(c.open).toBe(false);
    expect(c.damageMul).toBe(ELEPHANT.reelDamageMul);
    expect(c.tick(ELEPHANT.reelMs)).toEqual(['guard']);
    expect(c.roundsSurvived).toBe(1);
  });

  it('a neck hit while the plates are open crashes him into the long, harder-hitting window', () => {
    const c = new ElephantCycle();
    c.tick(ELEPHANT.guardMs);
    expect(c.stagger()).toBe(true);
    expect(c.phase).toBe('crash');
    expect(c.flank).toBe(true);
    expect(c.open).toBe(false);
    expect(c.damageMul).toBe(ELEPHANT.crashDamageMul);
    expect(c.tick(ELEPHANT.crashMs)).toEqual(['guard']);
  });

  it('a late neck hit during the charge still brings him down', () => {
    const c = new ElephantCycle();
    c.tick(ELEPHANT.guardMs + ELEPHANT.windupMs + ELEPHANT.chargeMs / 2);
    expect(c.phase).toBe('charge');
    expect(c.stagger()).toBe(true);
    expect(c.phase).toBe('crash');
    // A crash is the only way to get the long window.
    expect(ELEPHANT.crashMs).toBeGreaterThan(ELEPHANT.reelMs);
    expect(ELEPHANT.crashDamageMul).toBeGreaterThan(ELEPHANT.reelDamageMul);
  });

  it('cannot be staggered while guarded or already down', () => {
    const c = new ElephantCycle();
    expect(c.stagger()).toBe(false);
    c.tick(ELEPHANT.guardMs);
    c.stagger();
    expect(c.stagger()).toBe(false);
    c.tick(ELEPHANT.crashMs);
    expect(c.stagger()).toBe(false);
  });

  it('the guard window shrinks each round, but never below the floor', () => {
    const c = new ElephantCycle();
    c.tick(ELEPHANT.guardMs);
    c.stagger();
    c.tick(ELEPHANT.crashMs);
    // Round 1: the guard is already shorter than the opening one.
    expect(c.tick(ELEPHANT.guardMs - ELEPHANT.guardStepMs - 1)).toEqual([]);
    expect(c.tick(1)).toEqual(['windup']);
    c.stagger();
    c.tick(ELEPHANT.crashMs);
    // Cross enough rounds to reach the floor: the player always gets the same minimum read.
    for (let i = 0; i < 9; i++) {
      c.tick(ELEPHANT.guardMs);
      c.stagger();
      c.tick(ELEPHANT.crashMs);
    }
    expect(c.roundsSurvived).toBeGreaterThanOrEqual(10);
    expect(c.tick(ELEPHANT.guardMinMs - 1)).toEqual([]);
    expect(c.tick(1)).toEqual(['windup']);
  });

  it('carries leftover time across a long frame without skipping a phase', () => {
    const c = new ElephantCycle();
    const phases = c.tick(ELEPHANT.guardMs + ELEPHANT.windupMs + 5);
    expect(phases).toEqual(['windup', 'charge']);
    expect(c.phase).toBe('charge');
  });

  it('has a telegraph long enough to read and a crash window worth aiming at', () => {
    expect(ELEPHANT.windupMs).toBeGreaterThanOrEqual(1800);
    expect(ELEPHANT.crashMs).toBeGreaterThanOrEqual(3000);
    expect(ELEPHANT.reelMs).toBeLessThan(ELEPHANT.crashMs);
  });
});

describe('Ghaznavid era data', () => {
  it('is playable, uses its own waves and carries its own boss scaling', () => {
    expect(ghaz.playable).toBe(true);
    expect(ghaz.waves).not.toBe(WAVES);
    expect(ghaz.waves).toHaveLength(4);
    expect(ghaz.bossName).toBe('فیل‌دیو جنگی');
    expect(ghaz.skin).toBe('e5');
    expect(ghaz.bossHpScale).toBeGreaterThan(1);
    expect(ghaz.hpScale).toBeGreaterThan(1);
  });

  it('teaches the barded line in wave 1 and mixes it through every wave', () => {
    const waves = ghaz.waves.map((w) => scheduleWave(w, () => 0.5));
    expect(waves[0][0]).toMatchObject({ at: 0, type: 'shield', armored: true });
    for (const wave of waves) {
      expect(wave.some((s) => s.armored)).toBe(true);
      expect(wave.filter((s) => s.armored).every((s) => s.type === 'shield')).toBe(true);
    }
    // The last wave is the test: more than one barded champion, and an elite among them.
    expect(waves[3].filter((s) => s.armored).length).toBeGreaterThanOrEqual(2);
  });

  it('only spawns known enemy types with balance entries', () => {
    for (const w of ghaz.waves) {
      for (const g of w.spawns) {
        expect(ENEMIES[g.type]).toBeDefined();
        expect(g.at).toBeGreaterThanOrEqual(0);
        expect(g.count ?? 1).toBeGreaterThanOrEqual(1);
      }
      expect(scheduleWave(w, Math.random).length).toBeGreaterThan(0);
    }
  });

  it('opens the neck in the wind-up and turns the flank in the crash', () => {
    const idle = GHAZNAVID.zones.boss_idle;
    const neck = GHAZNAVID.zones.boss_roar.gem;
    const flank = GHAZNAVID.zones.boss_stunned.gem;
    // Generous hit circles for a small touchscreen.
    expect(neck.r).toBeGreaterThanOrEqual(84);
    expect(flank.r).toBeGreaterThanOrEqual(84);
    // The weak point actually moves with the body: throat → flank.
    expect(Math.hypot(neck.x - flank.x, neck.y - flank.y)).toBeGreaterThan(140);
    expect(neck.y).toBeLessThan(idle.gem.y);
    expect(flank.x).toBeGreaterThan(140);
    // Every pose the Boss asks for exists.
    for (const pose of ['boss_idle', 'boss_roar', 'boss_stunned']) {
      expect(GHAZNAVID.zones[pose]).toBeDefined();
      expect(GHAZNAVID.zones[pose].body.r).toBeGreaterThan(0);
    }
  });
});
