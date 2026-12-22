/**
 * First hints in a boss fight, shown once per run at the moment they matter.
 *
 * The barrier bosses (the White Div and every other Div with the 50% golden ward) are the only
 * fights a new player can reach without having met their rule before: an ordinary arrow clangs
 * off the ward. These lines say what to do in one short sentence, never twice in a run, and only
 * for eras that have no teaching of their own (the Library, the War Elephant, the Desert Giant
 * and the Frozen Div each carry their own cues).
 *
 * Each line matches the real rule at the moment it shows:
 * - before the barrier, a gem hit doubles the damage (`gemMultiplier`);
 * - when the barrier rises, only a golden arrow gets through, and a golden arrow into the gem
 *   stuns the Div so the barrier drops (`stunMs`);
 * - if an ordinary arrow is turned away, one short reminder says how to pass the barrier.
 *
 * Pure (no Phaser) so the wording and the one-shot rule are unit tested.
 */
export type BossGuideKind = 'intro' | 'barrier' | 'blocked';

export interface BossGuideLine {
  title: string;
  sub: string;
}

/** Eras whose boss has its own teaching and must not get the generic ward hints. */
const SELF_TAUGHT = new Set(['samanid', 'ghaznavid', 'seljuk', 'khwarazmian']);

const LINES: Record<BossGuideKind, BossGuideLine> = {
  intro: { title: 'به نگین سینه بزن', sub: 'هر تیر به نگین دو برابر آسیب می‌زند' },
  barrier: { title: 'سپر دیو بلند شد', sub: 'تیر طلایی از سپر می‌گذرد — به نگین بزن تا مبهوت شود' },
  blocked: { title: 'سپر تیر را پس زد', sub: 'درخشش طلایی را رها کن تا از سپر بگذرد' },
};

export class BossGuide {
  private readonly shown = new Set<BossGuideKind>();

  /** Forget the cues (a new run). */
  reset(): void {
    this.shown.clear();
  }

  /**
   * The line to show for `kind` in `eraId`, or null if it was already shown this run or if this
   * era teaches itself. Each kind is one-shot: the barrier line teaches the ward, and the first
   * ordinary arrow turned away by it still gets its own short reminder once.
   */
  take(kind: BossGuideKind, eraId: string): BossGuideLine | null {
    if (SELF_TAUGHT.has(eraId)) return null;
    if (this.shown.has(kind)) return null;
    this.shown.add(kind);
    return LINES[kind];
  }

  /** True once `kind` was shown this run (used by tests and the QA hook). */
  wasShown(kind: BossGuideKind): boolean {
    return this.shown.has(kind);
  }
}
