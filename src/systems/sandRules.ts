/**
 * عصر سلجوقی — بادِ کاروان (the caravan wind).
 *
 * The caravanserai sits in the open desert. On a cadence the wind rises: first a clear warning
 * (the vane snaps, dust streams, the HUD says «باد می‌آید»), then a gust that bends every arrow.
 * When the sand settles there is a clean window: the vane stills, the shroud drops, and the shot
 * goes where it is aimed. The boss uses the same clock: while the gust blows its chest gem is
 * wrapped in sand and arrows clang away; in the calm the gem is open.
 *
 * Pure (no Phaser) so the timing, the safe window and the drift can be tuned and unit tested in
 * one place. `tick` returns the phases entered on that call, oldest first.
 */
export type SandPhase = 'calm' | 'warning' | 'gust' | 'settle';

export interface SandTiming {
  /** The clean window: arrows fly straight and the boss's gem is open. */
  calmMs: number;
  /** The telegraph: the vane snaps and dust begins to stream. */
  warningMs: number;
  /** The gust: arrows curve hard; the boss is shrouded. */
  gustMs: number;
  /** The tail: the wind drops and the shroud clears. */
  settleMs: number;
  /** Arrow drift while the gust is at full strength, deg/s. */
  gustDriftDegPerSec: number;
  /** Drift as the wind rises / falls, deg/s. */
  warningDriftDegPerSec: number;
  settleDriftDegPerSec: number;
}

/** Waves: a long enough calm to line up a shot, then a readable warning and gust. */
export const SAND: SandTiming = {
  calmMs: 7000,
  warningMs: 1800,
  gustMs: 3200,
  settleMs: 1200,
  gustDriftDegPerSec: 26,
  warningDriftDegPerSec: 8,
  settleDriftDegPerSec: 4,
};

/** The Desert Giant: less calm, a longer storm — every safe window is earned. */
export const SAND_BOSS: SandTiming = {
  calmMs: 5600,
  warningMs: 1600,
  gustMs: 3800,
  settleMs: 1000,
  gustDriftDegPerSec: 30,
  warningDriftDegPerSec: 10,
  settleDriftDegPerSec: 5,
};

export class SandCycle {
  phase: SandPhase = 'calm';
  private clock = 0;
  private rounds = 0;

  constructor(private readonly t: SandTiming = SAND) {}

  /** Time left in the current phase (ms). */
  get phaseLeft(): number {
    return Math.max(0, this.duration - this.clock);
  }

  /** 0 → the phase just began, 1 → it is ending. */
  get phaseProgress(): number {
    return this.duration > 0 ? Math.min(1, this.clock / this.duration) : 1;
  }

  /** How many full storms have passed. */
  get roundsSurvived(): number {
    return this.rounds;
  }

  /** The clean shot window: arrows fly straight and the Desert Giant's gem is open. */
  get safe(): boolean {
    return this.phase === 'calm';
  }

  /** The wind is rising or blowing. */
  get blowing(): boolean {
    return this.phase === 'warning' || this.phase === 'gust';
  }

  /** 0..1 for the vane, the sand streaks and the HUD cue. */
  get wind(): number {
    switch (this.phase) {
      case 'warning': return 0.35 + 0.65 * this.phaseProgress;
      case 'gust': return 1;
      case 'settle': return 0.3 * (1 - this.phaseProgress);
      default: return 0;
    }
  }

  /** Extra arrow drift for this frame, deg/s (added to the day's wind). */
  get driftDegPerSec(): number {
    switch (this.phase) {
      case 'warning': return this.t.warningDriftDegPerSec * (0.3 + 0.7 * this.phaseProgress);
      case 'gust': return this.t.gustDriftDegPerSec;
      case 'settle': return this.t.settleDriftDegPerSec * (1 - this.phaseProgress);
      default: return 0;
    }
  }

  /** Advances the clock; returns the phases entered this tick (oldest first). */
  tick(dt: number): SandPhase[] {
    const out: SandPhase[] = [];
    if (dt <= 0) return out;
    this.clock += dt;
    // A long frame (a tab returning, a hit-stop carry-over) can carry past a whole phase; the
    // loop bound keeps a pathological dt from spinning.
    for (let hops = 0; hops < 8 && this.clock >= this.duration; hops++) {
      const over = this.clock - this.duration;
      this.advance(out);
      this.clock = over;
    }
    return out;
  }

  reset(): void {
    this.phase = 'calm';
    this.clock = 0;
    this.rounds = 0;
  }

  private get duration(): number {
    switch (this.phase) {
      case 'calm': return this.t.calmMs;
      case 'warning': return this.t.warningMs;
      case 'gust': return this.t.gustMs;
      case 'settle': return this.t.settleMs;
    }
  }

  private advance(out: SandPhase[]): void {
    switch (this.phase) {
      case 'calm': this.phase = 'warning'; break;
      case 'warning': this.phase = 'gust'; break;
      case 'gust': this.phase = 'settle'; break;
      case 'settle':
        this.rounds++;
        this.phase = 'calm';
        break;
    }
    out.push(this.phase);
  }
}
