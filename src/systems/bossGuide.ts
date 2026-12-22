/**
 * First hints in a boss fight, shown once per run at the moment they matter.
 *
 * The barrier bosses (the White Div and every other Div with the 50% golden ward) are the only
 * fights a new player can reach without having met their rule before: an ordinary arrow clangs
 * off the ward. These lines say what to do in one short sentence, never twice in a run, and only
 * for eras that have no teaching of their own (the Library, the War Elephant, the Desert Giant
 * and the Frozen Div each carry their own cues).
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

/** Lines for the ward bosses. A one-line difference names the era's own twist when it has one. */
const LINES: Record<BossGuideKind, BossGuideLine> = {
  intro: { title: 'به نگین سینه بزن', sub: 'تیر طلایی از زره و سپر می‌گذرد' },
  barrier: { title: 'سپر دیو بلند شد', sub: 'تیر طلایی از سپر می‌گذرد — به نگین بزن' },
  blocked: { title: 'تیر پس زده شد', sub: 'درخشش طلایی را رها کن تا زره بشکند' },
};

export class BossGuide {
  private readonly shown = new Set<BossGuideKind>();

  /** Forget the cues (a new run). */
  reset(): void {
    this.shown.clear();
  }

  /**
   * The line to show for `kind` in `eraId`, or null if it was already shown, if this era teaches
   * itself, or if the player already learned the barrier rule this run (`blocked` yields to it).
   */
  take(kind: BossGuideKind, eraId: string): BossGuideLine | null {
    if (SELF_TAUGHT.has(eraId)) return null;
    if (kind === 'blocked' && (this.shown.has('blocked') || this.shown.has('barrier'))) return null;
    if (this.shown.has(kind)) return null;
    this.shown.add(kind);
    // The barrier line already teaches the ward: no need for the "blocked" follow-up.
    if (kind === 'barrier') this.shown.add('blocked');
    return LINES[kind];
  }

  /** True once `kind` was shown this run (used by tests and the QA hook). */
  wasShown(kind: BossGuideKind): boolean {
    return this.shown.has(kind);
  }
}
