import { describe, expect, it } from 'vitest';
import { ERAS } from '../../data/eras';
import { scheduleWave } from '../../data/waves';
import { ICE_HEART, ICE_PILLAR, IceHeart, IcePillarCycle, icePillarRect, iceShotRule, isOnBankSurface } from '../iceRules';

describe('the frozen pillar (Gate of Gurganj)', () => {
  it('dwells at one socket, glides to the other, and alternates', () => {
    const p = new IcePillarCycle(ICE_PILLAR);
    expect(p.dock).toBe(0);
    expect(p.x).toBe(ICE_PILLAR.dockA);
    p.update(ICE_PILLAR.dwellMs - 1);
    expect(p.sliding).toBe(false);
    expect(p.x).toBe(ICE_PILLAR.dockA);
    p.update(2);
    expect(p.sliding).toBe(true);
    expect(p.target).toBe(1);
    p.update(ICE_PILLAR.glideMs);
    expect(p.sliding).toBe(false);
    expect(p.dock).toBe(1);
    expect(p.x).toBeCloseTo(ICE_PILLAR.dockB);
    // …and back again.
    p.update(ICE_PILLAR.dwellMs + 1);
    p.update(ICE_PILLAR.glideMs);
    expect(p.dock).toBe(0);
    expect(p.x).toBeCloseTo(ICE_PILLAR.dockA);
  });

  it('holds perfectly still while the player aims or a shot is in flight', () => {
    const p = new IcePillarCycle(ICE_PILLAR);
    p.update(ICE_PILLAR.dwellMs + 10);
    expect(p.sliding).toBe(true);
    const x = p.x;
    p.update(9000, true);
    expect(p.x).toBe(x);
    expect(p.sliding).toBe(true);
    p.update(1, false);
    expect(p.x).not.toBe(x);
  });

  it('changes the shot at each socket: one leaves the lane open, the other covers it', () => {
    const centre = 540;
    const a = icePillarRect(ICE_PILLAR.dockA);
    const b = icePillarRect(ICE_PILLAR.dockB);
    // Dock A: the whole shaft is left of the hero's line, so its right face is a bank mirror.
    expect(a.x + a.w).toBeLessThan(centre);
    // Dock B: the shaft sits over the hero's line, so a straight shot meets ice instead.
    expect(b.x).toBeLessThan(centre);
    expect(b.x + b.w).toBeGreaterThan(centre);
    expect(a.x).not.toBe(b.x);
  });

  it('never tags a rebound that is not on the frozen pillar', () => {
    const ice = icePillarRect(ICE_PILLAR.dockA);
    expect(isOnBankSurface(ice.x + ice.w, ice.y + ice.h / 2, ice)).toBe(true);
    expect(isOnBankSurface(306, 1046, ice)).toBe(false); // a real ordinary-pillar rebound
    expect(isOnBankSurface(0, ice.y + ice.h / 2, ice)).toBe(false); // a wall
    expect(isOnBankSurface(540, 900, null)).toBe(false); // another era
  });
});

describe('the Frozen Div’s ice heart', () => {
  it('thaws, opens, then seals again on schedule', () => {
    const h = new IceHeart(ICE_HEART);
    expect(h.phase).toBe('sealed');
    expect(h.tick(ICE_HEART.sealedMs - 1)).toBeNull();
    expect(h.tick(2)).toBe('thaw');
    expect(h.warning).toBe(true);
    expect(h.open).toBe(false);
    expect(h.tick(ICE_HEART.thawMs + 1)).toBe('open');
    expect(h.open).toBe(true);
    expect(h.tick(ICE_HEART.openMs + 1)).toBe('sealed');
    expect(h.open).toBe(false);
  });

  it('extends only an open window, never past its own length', () => {
    const h = new IceHeart(ICE_HEART);
    h.tick(ICE_HEART.sealedMs);
    h.tick(ICE_HEART.thawMs);
    expect(h.open).toBe(true);
    h.tick(1000); // burn a second of the window first
    const before = h.left;
    h.extend(ICE_HEART.bankWindowBonusMs * 10);
    expect(h.left).toBeGreaterThan(before);
    expect(h.left).toBeLessThanOrEqual(ICE_HEART.openMs);
    h.tick(99999);
    h.extend(1000);
    expect(h.phase).toBe('sealed');
  });

  it('clangs while sealed, chips a straight shot, and pays a bank shot', () => {
    expect(iceShotRule(false, 0, 100)).toMatchObject({ blocked: true, damage: 0, bank: false });
    expect(iceShotRule(false, 2, 100).blocked).toBe(true);
    expect(iceShotRule(true, 0, 100)).toMatchObject({ blocked: false, bank: false, crit: false, damage: 50 });
    expect(iceShotRule(true, 1, 100)).toMatchObject({ blocked: false, bank: true, crit: true, damage: 300 });
    // Two ricochets are still a bank shot; the rule only asks for one.
    expect(iceShotRule(true, 2, 100).damage).toBe(300);
  });
});

describe('the Khwarazmian chapter', () => {
  it('is its own four-wave chapter with the pillar as its signature rule', () => {
    const era = ERAS.find((e) => e.id === 'khwarazmian')!;
    expect(era.playable).toBe(true);
    expect(era.waves).toHaveLength(4);
    expect(era.waves).not.toBe(ERAS[0].waves);
    expect(era.rule).toContain('ستون یخ');
    expect(era.bossName).toBe('دیو یخ‌زده');
  });

  it('teaches the bank in wave one and gets harder wave by wave', () => {
    const era = ERAS.find((e) => e.id === 'khwarazmian')!;
    const waves = era.waves.map((w) => scheduleWave(w, () => 0.5));
    // Wave 1 opens with the shield that a head-on arrow cannot hurt: the bank is the lesson.
    expect(waves[0][0]).toMatchObject({ at: 0, type: 'shield', x: 0.5 });
    const counts = waves.map((w) => w.length);
    expect(counts[3]).toBeGreaterThan(counts[2]);
    expect(counts[2]).toBeGreaterThan(counts[1]);
    expect(counts[1]).toBeGreaterThan(counts[0]);
    // The later waves add the armoured plate and the wraith, never in the teaching wave.
    expect(waves[0].some((s) => s.armored)).toBe(false);
    expect(waves[2].some((s) => s.armored)).toBe(true);
    expect(waves[3].some((s) => s.type === 'wraith')).toBe(true);
  });
});
