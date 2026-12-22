import { describe, expect, it } from 'vitest';
import { BossGuide } from '../bossGuide';

describe('BossGuide', () => {
  it('teaches the chest gem, then the barrier, then the blocked reminder, once each', () => {
    const g = new BossGuide();
    const intro = g.take('intro', 'achaemenid');
    expect(intro).not.toBeNull();
    expect(intro!.title).toContain('نگین');
    // The gem line matches the real rule: a gem hit doubles the damage.
    expect(intro!.sub).toContain('دو برابر');
    expect(g.take('intro', 'achaemenid')).toBeNull();

    const barrier = g.take('barrier', 'achaemenid');
    expect(barrier).not.toBeNull();
    expect(barrier!.sub).toContain('طلایی');
    expect(barrier!.sub).toContain('نگین');
    expect(g.take('barrier', 'achaemenid')).toBeNull();

    // An ordinary arrow turned away by the barrier gets its own one-shot reminder.
    const blocked = g.take('blocked', 'achaemenid');
    expect(blocked).not.toBeNull();
    expect(blocked!.sub).toContain('طلایی');
    expect(g.take('blocked', 'achaemenid')).toBeNull();
  });

  it('shows the blocked reminder on its own when the barrier line was not taken', () => {
    const g = new BossGuide();
    const blocked = g.take('blocked', 'parthian');
    expect(blocked).not.toBeNull();
    expect(g.take('blocked', 'parthian')).toBeNull();
    // Later the barrier forms: it still gets its own line, but no second blocked line.
    expect(g.take('barrier', 'parthian')).not.toBeNull();
    expect(g.take('blocked', 'parthian')).toBeNull();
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
