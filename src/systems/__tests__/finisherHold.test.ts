import { describe, expect, it } from 'vitest';
import { FinisherHold, READY_RING_IN } from '../finisherHold';

describe('finisher early hold', () => {
  it('a press held through the intro starts the charge at readiness, never before', () => {
    const hold = new FinisherHold();
    expect(hold.press(1, 0, true)).toBe('pending');
    expect(hold.holdingId).toBe(-1);
    // The ring is still opening: the held press must not charge yet.
    expect(hold.tick(0, true)).toBeNull();
    expect(hold.tick(READY_RING_IN - 0.01, true)).toBeNull();
    expect(hold.holdingId).toBe(-1);
    // The ring is ready and the finger is still down: charging starts exactly then.
    expect(hold.tick(READY_RING_IN, true)).toBe('start');
    expect(hold.holdingId).toBe(1);
    expect(hold.pendingId).toBe(-1);
    // Releasing ends the charge, and the host fires the arrow.
    expect(hold.release(1)).toBe('release');
    expect(hold.holdingId).toBe(-1);
  });

  it('a press released during the intro is forgotten and never charges at readiness', () => {
    const hold = new FinisherHold();
    expect(hold.press(2, 0.1, true)).toBe('pending');
    expect(hold.release(2)).toBe('forget');
    expect(hold.tick(1, true)).toBeNull();
    expect(hold.holdingId).toBe(-1);
  });

  it('a remembered press whose pointer is no longer down is dropped, even before readiness', () => {
    const hold = new FinisherHold();
    expect(hold.press(3, 0.2, true)).toBe('pending');
    // A missed release (for example the browser cancelled the touch) still clears it.
    expect(hold.tick(0.3, false)).toBeNull();
    expect(hold.pendingId).toBe(-1);
    expect(hold.tick(1, false)).toBeNull();
    expect(hold.release(3)).toBeNull();
  });

  it('the normal press after readiness starts charging immediately', () => {
    const hold = new FinisherHold();
    expect(hold.press(4, READY_RING_IN, false)).toBe('start');
    expect(hold.holdingId).toBe(4);
    expect(hold.tick(1, true)).toBeNull();
    expect(hold.release(4)).toBe('release');
  });

  it('a second intro press does not replace the remembered one', () => {
    const hold = new FinisherHold();
    expect(hold.press(5, 0, true)).toBe('pending');
    expect(hold.press(6, 0.2, true)).toBeNull();
    expect(hold.pendingId).toBe(5);
    expect(hold.tick(READY_RING_IN, true)).toBe('start');
    expect(hold.holdingId).toBe(5);
  });

  it('ignores a non-bufferable early press without blocking the usual ready press', () => {
    const hold = new FinisherHold();
    expect(hold.press(8, 0.1, false)).toBeNull();
    expect(hold.tick(1, true)).toBeNull();
    expect(hold.press(8, READY_RING_IN, false)).toBe('start');
    expect(hold.release(8)).toBe('release');
  });

  it('a ready press before the next tick supersedes a pending touch', () => {
    const hold = new FinisherHold();
    expect(hold.press(1, 0.1, true)).toBe('pending');
    expect(hold.press(2, READY_RING_IN, false)).toBe('start');
    expect(hold.pendingId).toBe(-1);
    expect(hold.release(1)).toBeNull();
    expect(hold.release(2)).toBe('release');
  });

  it('leaving the scene forgets the remembered touch', () => {
    const hold = new FinisherHold();
    expect(hold.press(7, 0.2, true)).toBe('pending');
    hold.cancel();
    expect(hold.pendingId).toBe(-1);
    expect(hold.tick(1, true)).toBeNull();
    expect(hold.release(7)).toBeNull();
  });
});
