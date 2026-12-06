/**
 * The finisher's touch rules, kept free of Phaser so they can be tested without a browser.
 *
 * A press starts the charge only once the ring is ready. A press that begins during the ring's
 * intro is remembered only when the caller opts in: if it is still held when the ring becomes ready, the charge starts
 * then, never earlier. Releasing it (the browser reports a cancelled touch as a release too) or
 * leaving the scene forgets it. Only a new press can be remembered, so a touch that was already
 * down before the finisher existed is never inherited.
 */

/** The ring's opening progress (0..1) at which a press may start the charge. */
export const READY_RING_IN = 0.6;

export class FinisherHold {
  /** Pointer pressed during the intro: no charge yet, waiting for the ring. */
  private pending = -1;
  /** Pointer charging (or waiting for its release). */
  private holding = -1;

  get holdingId(): number {
    return this.holding;
  }

  get pendingId(): number {
    return this.pending;
  }

  /**
   * A new input on the arena. `'start'` begins the charge now, `'pending'` remembers the touch
   * until the ring is ready, and `null` ignores it (another touch already owns the finisher).
   */
  press(id: number, ringIn: number, bufferIntro: boolean): 'start' | 'pending' | null {
    if (this.holding !== -1) return null;
    if (ringIn >= READY_RING_IN) {
      this.pending = -1;
      this.holding = id;
      return 'start';
    }
    if (!bufferIntro || this.pending !== -1) return null;
    this.pending = id;
    return 'pending';
  }

  /**
   * Called every frame while the finisher is up. A remembered press that is no longer down is
   * forgotten, and one still held starts the charge the moment the ring is ready (never before).
   */
  tick(ringIn: number, stillDown: boolean): 'start' | null {
    if (this.pending === -1) return null;
    if (!stillDown) {
      this.pending = -1;
      return null;
    }
    if (ringIn < READY_RING_IN || this.holding !== -1) return null;
    this.holding = this.pending;
    this.pending = -1;
    return 'start';
  }

  /**
   * A touch ends. `'forget'` drops a remembered intro press, `'release'` ends the charge (the
   * host fires the arrow), and `null` belongs to a touch this finisher does not own.
   */
  release(id: number): 'release' | 'forget' | null {
    if (this.pending === id) {
      this.pending = -1;
      return 'forget';
    }
    if (this.holding !== id) return null;
    this.holding = -1;
    return 'release';
  }

  /** The finisher is leaving (its scene exits): forget every touch. */
  cancel(): void {
    this.pending = -1;
    this.holding = -1;
  }
}
