/**
 * عصر غزنوی — فیل‌دیو جنگی (the War Elephant Div).
 *
 * He wears a coat of iron barding (زرهٔ پیل): while he is on his feet, every arrow turns off it.
 * On a cadence he rears, trumpets and **telegraphs a charge** — the barding swings apart and his
 * neck is open. An arrow through the neck makes him crash into the wall instead: he goes down with
 * his flank turned to the player for a long, generous window. If the neck is missed, the charge
 * still hits the wall, but he only reels for a moment before the barding closes again.
 *
 * The loop: read the wind-up → hit the neck → punish the flank during the recovery.
 * While down (`crash`/`reel`) arrows do more damage (`damageMul`); the flank itself is the weak
 * point (`data/entities.ts`, `GHAZNAVID.zones.boss_stunned.gem`).
 *
 * Pure (no Phaser) so the timing can be tuned and unit tested in one place. `tick` returns the
 * phases entered on that call (usually none or one), oldest first.
 */
export type ElephantPhase = 'guard' | 'windup' | 'charge' | 'crash' | 'reel';

export interface ElephantTiming {
  /** The barding is closed; arrows clang off it. Shortened every round (down to guardMinMs). */
  guardMs: number;
  guardMinMs: number;
  guardStepMs: number;
  /** The telegraph: trunk up, plates open, neck exposed. */
  windupMs: number;
  /** The lunge itself; the neck stays exposed (a late hit still staggers him). */
  chargeMs: number;
  /** He crashed on a neck hit: the long flank window. */
  crashMs: number;
  /** The charge hit the wall unhit: a short opening, then the barding closes. */
  reelMs: number;
  /** Damage multiplier on arrows landing in each downed phase. */
  crashDamageMul: number;
  reelDamageMul: number;
}

export const ELEPHANT: ElephantTiming = {
  guardMs: 4200,
  guardMinMs: 3000,
  guardStepMs: 240,
  windupMs: 2100,
  chargeMs: 1100,
  crashMs: 3800,
  reelMs: 1700,
  crashDamageMul: 1.5,
  reelDamageMul: 1.25,
};

export class ElephantCycle {
  phase: ElephantPhase = 'guard';
  private clock = 0;
  private rounds = 0;

  constructor(private readonly t: ElephantTiming = ELEPHANT) {}

  /** Time left in the current phase (ms). */
  get phaseLeft(): number {
    return Math.max(0, this.duration - this.clock);
  }

  /** 0 → the phase just began, 1 → it is ending. */
  get phaseProgress(): number {
    return this.duration > 0 ? Math.min(1, this.clock / this.duration) : 1;
  }

  /** Rounds survived: the barding closes faster as the fight goes on. */
  get roundsSurvived(): number {
    return this.rounds;
  }

  /** The neck is open: an arrow through it staggers him. */
  get open(): boolean {
    return this.phase === 'windup' || this.phase === 'charge';
  }

  /** He is down: the flank is open. */
  get flank(): boolean {
    return this.phase === 'crash' || this.phase === 'reel';
  }

  /** Anything an arrow can reach (the neck in the wind-up, the flank on the ground). */
  get exposed(): boolean {
    return this.open || this.flank;
  }

  /** The barding turns every arrow away. */
  get guarded(): boolean {
    return this.phase === 'guard';
  }

  /** Arrows landing while he is down hit harder. */
  get damageMul(): number {
    if (this.phase === 'crash') return this.t.crashDamageMul;
    if (this.phase === 'reel') return this.t.reelDamageMul;
    return 1;
  }

  /** Advances the clock; returns the phases entered this tick (oldest first). */
  tick(dt: number): ElephantPhase[] {
    const out: ElephantPhase[] = [];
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

  /**
   * An arrow through the neck while the plates are open: he crashes early instead of completing
   * the charge. Returns true only when it actually staggered him (the cycle must be open).
   */
  stagger(): boolean {
    if (!this.open) return false;
    this.phase = 'crash';
    this.clock = 0;
    return true;
  }

  reset(): void {
    this.phase = 'guard';
    this.clock = 0;
    this.rounds = 0;
  }

  private get duration(): number {
    switch (this.phase) {
      case 'guard': return Math.max(this.t.guardMinMs, this.t.guardMs - this.rounds * this.t.guardStepMs);
      case 'windup': return this.t.windupMs;
      case 'charge': return this.t.chargeMs;
      case 'crash': return this.t.crashMs;
      case 'reel': return this.t.reelMs;
      default: return 0;
    }
  }

  private advance(out: ElephantPhase[]): void {
    switch (this.phase) {
      case 'guard':
        this.phase = 'windup';
        break;
      case 'windup':
        this.phase = 'charge';
        break;
      case 'charge':
        this.phase = 'reel';
        break;
      case 'crash':
      case 'reel':
        this.rounds++;
        this.phase = 'guard';
        break;
    }
    out.push(this.phase);
  }
}
