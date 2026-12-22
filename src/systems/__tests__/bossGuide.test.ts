import { describe, expect, it } from 'vitest';
import { BossGuide } from '../bossGuide';

describe('BossGuide', () => {
  it('teaches the barrier once per run for the first era', () => {
    const g = new BossGuide();
    const intro = g.take('intro', 'achaemenid');
    expect(intro).not.toBeNull();
    expect(intro!.title).toContain('نگین');
    expect(g.take('intro', 'achaemenid')).toBeNull();
    const barrier = g.take('barrier', 'achaemenid');
    expect(barrier).not.toBeNull();
    // The barrier line already covers the blocked follow-up.
    expect(g.take('blocked', 'achaemenid')).toBeNull();
  });

  it('shows the blocked line only when the barrier line was missed', () => {
    const g = new BossGuide();
    const blocked = g.take('blocked', 'parthian');
    expect(blocked).not.toBeNull();
    expect(blocked!.sub).toContain('طلایی');
    expect(g.take('blocked', 'parthian')).toBeNull();
    // Later the barrier forms: it still gets its own line, but no second blocked line.
    expect(g.take('barrier', 'parthian')).not.toBeNull();
  });

  it('leaves self-taught eras alone', () => {
    for (const era of ['samanid', 'ghaznavid', 'seljuk', 'khwarazmian']) {
      const g = new BossGuide();
      expect(g.take('intro', era)).toBeNull();
      expect(g.take('barrier', era)).toBeNull();
      expect(g.take('blocked', era)).toBeNull();
      expect(g.wasShown('intro')).toBe(false);
    }
  });

  it('reset clears the one-shot memory for a new run', () => {
    const g = new BossGuide();
    expect(g.take('intro', 'achaemenid')).not.toBeNull();
    g.reset();
    expect(g.take('intro', 'achaemenid')).not.toBeNull();
  });
});
