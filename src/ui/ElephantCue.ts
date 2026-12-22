import Phaser from 'phaser';
import { FONT_FAMILY } from '../config/display';

export type ElephantCueState = 'guard' | 'open' | 'flank';

const W = 480;
const H = 100;

/**
 * فیل‌دیو جنگی's guard cycle, in one chip at the bottom right (the caravan wind's slot) — the
 * Ghaznavid mirror of the Frozen Div's heart seal. It stays clear of the boss, because the
 * open neck it announces is the very point the player has to aim at. One glance tells the
 * player what the barding is doing right now:
 * closed (wait), neck open (shoot now), flank open (shoot harder). Shape carries the state too:
 * a shut shield, a split shield with the neck showing, a fallen shield with the flank showing.
 * The slim clock under the word shows how much of the current phase is left.
 * Sized for a 360 px phone: a 36 px label and a 480-wide chip keep the Persian word readable.
 */
export class ElephantCue {
  readonly root: Phaser.GameObjects.Container;
  private readonly icon: Phaser.GameObjects.Graphics;
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private state: ElephantCueState | null = null;
  private progress = 0;
  private t = 0;

  constructor(private readonly scene: Phaser.Scene, x: number, y: number, depth: number) {
    const bg = scene.add.graphics();
    bg.fillStyle(0x000000, 0.3).fillRoundedRect(-W / 2 + 5, -H / 2 + 8, W, H, 26);
    bg.fillStyle(0x120c18, 0.94).fillRoundedRect(-W / 2, -H / 2, W, H, 28);
    bg.lineStyle(3, 0xe0b060, 0.85).strokeRoundedRect(-W / 2, -H / 2, W, H, 28);
    bg.lineStyle(1, 0xfff0c0, 0.22).strokeRoundedRect(-W / 2 + 6, -H / 2 + 6, W - 12, H - 12, 22);
    this.icon = scene.add.graphics();
    this.bar = scene.add.graphics();
    this.label = scene.add.text(148, -10, '', {
      fontFamily: FONT_FAMILY, fontSize: '36px', fontStyle: '900', color: '#f2e2c4',
      rtl: true, stroke: '#170d06', strokeThickness: 5, align: 'right',
    }).setOrigin(1, 0.5);
    this.root = scene.add.container(x, y, [bg, this.label, this.icon, this.bar]).setDepth(depth).setVisible(false);
  }

  /** `state: null` hides the chip (other eras, before the fight, after the run). */
  set(state: ElephantCueState | null, progress = 0): void {
    if (state === null) {
      this.state = null;
      if (this.root.visible) this.root.setVisible(false);
      return;
    }
    if (!this.root.visible) {
      this.root.setVisible(true).setAlpha(0).setScale(0.82);
      this.scene.tweens.add({ targets: this.root, alpha: 1, scale: 1, duration: 280, ease: 'Back.easeOut' });
    }
    if (state !== this.state) {
      // The opening is the moment to act: the chip pops so the eye catches it.
      if (state !== 'guard' && this.state === 'guard') {
        this.root.setScale(1.1);
        this.scene.tweens.add({ targets: this.root, scale: 1, duration: 320, ease: 'Back.easeOut' });
      }
      this.state = state;
      // Text is a canvas texture: update it on the state change, never on every frame.
      this.label
        .setText(state === 'open' ? 'گردن باز — بزن!' : state === 'flank' ? 'پهلو باز — بزن!' : 'زرهٔ پیل: بسته')
        .setColor(state === 'open' ? '#fff4c8' : state === 'flank' ? '#ffffff' : '#d8c8a8');
      if (this.label.width > 360) this.label.setScale(360 / this.label.width);
      else this.label.setScale(1);
    }
    this.progress = Phaser.Math.Clamp(progress, 0, 1);
  }

  /** The visible word, for the mobile smoke test (never colour-only). */
  get text(): string {
    return this.state === null ? '' : this.label.text;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  hide(): void {
    this.state = null;
    this.root.setVisible(false);
  }

  /** Safe-area layout: keep the chip above a home bar. */
  setY(y: number): void {
    this.root.setY(y);
  }

  update(ms: number): void {
    if (!this.root.visible || this.state === null) return;
    this.t += ms;
    const state = this.state;
    const open = state === 'open';
    const flank = state === 'flank';
    const pulse = 0.5 + 0.5 * Math.sin(this.t / 170);
    const gold = flank ? 0xfff6d8 : 0xffd24a;
    this.label.setAlpha(open || flank ? 0.82 + 0.18 * pulse : 1);

    const g = this.icon.clear();
    const cx = 190;
    const cy = -8;
    const r = 21 + ((open || flank) ? 1.5 * pulse : 0);
    if (state === 'guard') {
      // A shut shield: filled plate with a horizontal band.
      g.fillStyle(0x8a7a62, 0.5).fillRoundedRect(cx - r, cy - r, r * 2, r * 2, 8);
      g.lineStyle(3, 0xd8c8a8, 0.85).strokeRoundedRect(cx - r, cy - r, r * 2, r * 2, 8);
      g.lineStyle(3, 0xd8c8a8, 0.55).lineBetween(cx - r + 5, cy, cx + r - 5, cy);
    } else if (open) {
      // Two halves pulled apart, the gold weak point bright between them.
      const off = 7 + 2 * pulse;
      for (const side of [-1, 1]) {
        const px = cx + side * (r * 0.62 + off);
        g.lineStyle(3, gold, 0.95).strokeRoundedRect(px - r * 0.42, cy - r, r * 0.84, r * 2, 5);
      }
      g.fillStyle(0xffffff, 0.8 + 0.2 * pulse).fillCircle(cx, cy, 5);
    } else {
      // The shield has fallen on its side; the flank is wide open.
      g.fillStyle(gold, 0.25).fillCircle(cx, cy, r + 2);
      g.lineStyle(3, gold, 0.95).strokeRoundedRect(cx - r, cy - r * 0.55, r * 2, r * 1.1, 6);
      g.lineStyle(3, 0xffffff, 0.7 + 0.3 * pulse).lineBetween(cx - r + 6, cy + r * 0.55, cx + r - 6, cy + r * 0.55);
    }

    // The phase clock: filled from the right (RTL), through the current phase.
    const w = 436;
    const left = -218;
    const y = 33;
    const b = this.bar.clear();
    b.fillStyle(0x07121c, 0.85).fillRoundedRect(left, y - 4, w, 8, 4);
    b.lineStyle(1, 0xe0b060, 0.35).strokeRoundedRect(left, y - 4, w, 8, 4);
    const fillW = Math.max(8, w * Math.max(0.03, 1 - this.progress));
    b.fillStyle(gold, open || flank ? 0.95 : 0.6).fillRoundedRect(left + w - fillW, y - 4, fillW, 8, 4);
  }
}
