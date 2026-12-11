import { easeInOutSine } from '../utils/ease';

/**
 * خوارزمشاهی — the Gate of Gurganj's frozen pillar and the Frozen Div's ice heart.
 *
 * One rule, taught in wave 1 and tested by the boss: the pillar angles a ricochet, so the dotted
 * aim line bends. The pillar only slides while nothing is being aimed or flown, so the preview and
 * the arrow always share the same geometry (ArenaCollider owns both).
 *
 * The heart is sealed behind an ice shell, thaws (the readable telegraph), then opens for a short
 * window. Inside the window a straight shot chips the shell; a bank shot (bounces ≥ 1) into the
 * gem pays the full reward. Sealed, every arrow clangs off.
 */

export interface IcePillarTuning {
  /** The two sockets the pillar slides between (base-centre x, world px). */
  dockA: number;
  dockB: number;
  glideMs: number;
  dwellMs: number;
  /** Collision footprint of the ice column (the preview and the arrow use this exact rect). */
  width: number;
  height: number;
  /** Base anchor (feet) of the pillar. */
  y: number;
}

export const ICE_PILLAR: IcePillarTuning = {
  // Two sockets, two different ricochet answers. At dock A (400) the pillar leaves the hero's
  // centre lane open and its right face at x = 455 is the exact bank mirror for the Div's heart;
  // at dock B (500) the shaft covers the centre lane (x 445..555), so a straight shot meets ice.
  // The pillar holds still while the player aims, and the Frozen Div locks it at dock A when he
  // rises: the wave-1 lesson (watch the pillar) becomes the boss's readable bank.
  dockA: 400,
  dockB: 500,
  glideMs: 2400,
  dwellMs: 2800,
  width: 110,
  height: 300,
  y: 1120,
};

export interface IceHeartTuning {
  sealedMs: number;
  thawMs: number;
  openMs: number;
  /** A bank shot into the open heart: damage multiplier. */
  bankDamageMul: number;
  /** A straight shot into the open heart: only chips the shell. */
  chipDamageMul: number;
  /** A bank shot keeps the window open a little longer. */
  bankWindowBonusMs: number;
}

export const ICE_HEART: IceHeartTuning = {
  sealedMs: 5200,
  thawMs: 1100,
  openMs: 3600,
  bankDamageMul: 3,
  chipDamageMul: 0.5,
  bankWindowBonusMs: 1200,
};

/**
 * sealed (shell shut) → thaw (cracks glow: the telegraph) → open (the weak window) → sealed.
 * `closed` is every phase but open, so arrows clang until the window actually opens.
 */
export type IcePhase = 'sealed' | 'thaw' | 'open';

export class IceHeart {
  phase: IcePhase = 'sealed';
  /** Time left in the current phase. */
  left: number;

  constructor(private readonly cfg: IceHeartTuning = ICE_HEART) {
    this.left = cfg.sealedMs;
  }

  get open(): boolean {
    return this.phase === 'open';
  }

  /** The weak point is open (same as `open`, named for the arrow rule). */
  get exposed(): boolean {
    return this.phase === 'open';
  }

  get warning(): boolean {
    return this.phase === 'thaw';
  }

  /** How far through the current phase, 0..1 (the visuals breathe with it). */
  get progress(): number {
    const d = this.phase === 'sealed' ? this.cfg.sealedMs : this.phase === 'thaw' ? this.cfg.thawMs : this.cfg.openMs;
    return Math.min(1, Math.max(0, 1 - this.left / d));
  }

  /** Advances the clock. Returns the phase just entered, or null while it stays put. */
  tick(dt: number): IcePhase | null {
    this.left -= dt;
    if (this.left > 0) return null;
    if (this.phase === 'sealed') {
      this.phase = 'thaw';
      this.left = this.cfg.thawMs;
    } else if (this.phase === 'thaw') {
      this.phase = 'open';
      this.left = this.cfg.openMs;
    } else {
      this.phase = 'sealed';
      this.left = this.cfg.sealedMs;
    }
    return this.phase;
  }

  /** A bank shot landed: hold the heart open a little longer (never past the end of the window). */
  extend(ms: number): void {
    if (!this.open) return;
    this.left = Math.min(this.cfg.openMs, this.left + ms);
  }

  reset(): void {
    this.phase = 'sealed';
    this.left = this.cfg.sealedMs;
  }
}

export interface IceShotRule {
  /** The ice shell turned the arrow away. */
  blocked: boolean;
  /** The arrow ricocheted before it reached the heart. */
  bank: boolean;
  /** The hit is critical (a bank shot is always a critic). */
  crit: boolean;
  /** Damage after the ice rule. */
  damage: number;
}

/**
 * The heart's one rule for an arrow that reached the Div's body. `throughGem` is checked by the
 * caller; this only answers what the ice does to the shot.
 */
export function iceShotRule(open: boolean, bounces: number, baseDamage: number): IceShotRule {
  if (!open) return { blocked: true, bank: false, crit: false, damage: 0 };
  const bank = bounces >= 1;
  return {
    blocked: false,
    bank,
    crit: bank,
    damage: Math.max(1, Math.round(baseDamage * (bank ? ICE_HEART.bankDamageMul : ICE_HEART.chipDamageMul))),
  };
}

/** The collision rect of the pillar at a base position (shared by the preview and the arrows). */
export function icePillarRect(x: number, y = ICE_PILLAR.y): { x: number; y: number; w: number; h: number } {
  return { x: x - ICE_PILLAR.width / 2, y: y - ICE_PILLAR.height - 40, w: ICE_PILLAR.width, h: ICE_PILLAR.height };
}

/**
 * True when a preview rebound at (x, y) lies on the given bank surface. The surface is the frozen
 * pillar's live rect only; `null` means this era has no bank surface. Ordinary pillars and walls
 * are never passed here, so the «کمانه» tag cannot name them.
 */
export function isOnBankSurface(
  x: number, y: number, rect: { x: number; y: number; w: number; h: number } | null, margin = 8,
): boolean {
  if (!rect) return false;
  return x >= rect.x - margin && x <= rect.x + rect.w + margin && y >= rect.y - margin && y <= rect.y + rect.h + margin;
}

/**
 * The pillar's clock. It dwells at one socket, glides to the other, dwells again. `hold` freezes it
 * completely: the player's aim (and any arrow in flight) sees the pillar where the shot will meet it.
 */
export class IcePillarCycle {
  x: number;
  /** The socket it is resting at (or sliding away from). */
  dock = 0;
  /** The socket it is heading to while sliding. */
  target = 0;
  private phase: 'dwell' | 'glide' = 'dwell';
  private left: number;
  private t = 0;
  private from: number;
  private to: number;
  /** The Frozen Div freezes the pillar in one socket for the whole fight. */
  private locked = false;

  constructor(private readonly cfg: IcePillarTuning = ICE_PILLAR) {
    this.x = cfg.dockA;
    this.from = this.to = cfg.dockA;
    this.left = cfg.dwellMs;
  }

  get sliding(): boolean {
    return this.phase === 'glide';
  }

  get isLocked(): boolean {
    return this.locked;
  }

  /** The boss fight: the pillar stops in one socket (the bank socket) for good. */
  lock(dock = 0): void {
    this.locked = true;
    this.phase = 'dwell';
    this.dock = this.target = dock;
    this.x = this.from = this.to = dock === 0 ? this.cfg.dockA : this.cfg.dockB;
    this.t = 0;
    this.left = this.cfg.dwellMs;
  }

  /** 0..1 through the current dwell or glide (the chevron points the way). */
  get progress(): number {
    return this.phase === 'glide' ? this.t / this.cfg.glideMs : 1 - this.left / this.cfg.dwellMs;
  }

  update(dt: number, hold = false): void {
    if (hold || this.locked) return;
    if (this.phase === 'dwell') {
      this.left -= dt;
      if (this.left > 0) return;
      this.phase = 'glide';
      this.t = 0;
      this.from = this.x;
      this.target = 1 - this.dock;
      this.to = this.target === 0 ? this.cfg.dockA : this.cfg.dockB;
      return;
    }
    this.t = Math.min(this.cfg.glideMs, this.t + dt);
    this.x = this.from + (this.to - this.from) * easeInOutSine(this.t / this.cfg.glideMs);
    if (this.t >= this.cfg.glideMs) {
      this.phase = 'dwell';
      this.dock = this.target;
      this.x = this.to;
      this.left = this.cfg.dwellMs;
    }
  }
}
