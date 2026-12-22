import Phaser from 'phaser';
import { FONT_FAMILY } from '../config/display';
import type { IcePhase } from '../systems/iceRules';

const W = 480;
const H = 100;

/**
 * The Frozen Div's heart window: a chip at the bottom right, in the same slot as the caravan
 * wind and the elephant barding, so the gem and the dotted bank line above it stay clear.
 *
 * The arena already cracks the shell and throws its shards, but both can be missed while the
 * finger is on the bow. This chip keeps the phase in one place: a hex seal that stays shut,
 * cracks, or breaks apart, the one word that matters («قلب باز — کمانه بزن!») and a slim phase
 * clock. It is a status read, not a tutorial: it only appears once the Frozen Div is fighting.
 * Sized for a 360 px phone: a 36 px label and a 480-wide chip keep the Persian word readable.
 */
export class IceCue {
  readonly root: Phaser.GameObjects.Container;
  private readonly icon: Phaser.GameObjects.Graphics;
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private phase: IcePhase | null = null;
  private progress = 0;
  private t = 0;

  constructor(private readonly scene: Phaser.Scene, x: number, y: number, depth: number) {
    const bg = scene.add.graphics();
    bg.fillStyle(0x000000, 0.3).fillRoundedRect(-W / 2 + 5, -H / 2 + 8, W, H, 26);
    bg.fillStyle(0x0c1230, 0.94).fillRoundedRect(-W / 2, -H / 2, W, H, 28);
    bg.lineStyle(3, 0x9fd8f0, 0.8).strokeRoundedRect(-W / 2, -H / 2, W, H, 28);
    bg.lineStyle(1, 0xfff0c0, 0.2).strokeRoundedRect(-W / 2 + 6, -H / 2 + 6, W - 12, H - 12, 22);
    this.icon = scene.add.graphics();
    this.bar = scene.add.graphics();
    this.label = scene.add.text(148, -10, '', {
      fontFamily: FONT_FAMILY, fontSize: '36px', fontStyle: '900', color: '#cfeaf8',
      rtl: true, stroke: '#06131e', strokeThickness: 5, align: 'right',
    }).setOrigin(1, 0.5);
    this.root = scene.add.container(x, y, [bg, this.label, this.icon, this.bar]).setDepth(depth).setVisible(false);
  }

  /** `phase: null` hides the chip (other eras, before the fight, after the run). */
  set(phase: IcePhase | null, progress = 0): void {
    if (phase === null) {
      this.phase = null;
      if (this.root.visible) this.root.setVisible(false);
      return;
    }
    if (!this.root.visible) {
      this.root.setVisible(true).setAlpha(0).setScale(0.82);
      this.scene.tweens.add({ targets: this.root, alpha: 1, scale: 1, duration: 280, ease: 'Back.easeOut' });
    }
    if (phase !== this.phase) {
      // The open window is the one phase the chip must not announce quietly.
      if (this.phase === 'thaw' && phase === 'open') {
        this.root.setScale(1.1);
        this.scene.tweens.add({ targets: this.root, scale: 1, duration: 320, ease: 'Back.easeOut' });
      }
      this.phase = phase;
      // Text is a canvas texture: update it on the phase, never on every frame.
      this.label
        .setText(phase === 'open' ? 'قلب باز — کمانه بزن!' : phase === 'thaw' ? 'قلب یخی: ترک می‌خورد' : 'قلب یخی: بسته')
        .setColor(phase === 'open' ? '#ffffff' : phase === 'thaw' ? '#e8fbff' : '#cfeaf8');
      if (this.label.width > 360) this.label.setScale(360 / this.label.width);
      else this.label.setScale(1);
    }
    this.progress = Phaser.Math.Clamp(progress, 0, 1);
  }

  /** The visible word, for the mobile smoke test (never colour-only). */
  get text(): string {
    return this.phase === null ? '' : this.label.text;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  hide(): void {
    this.phase = null;
    this.root.setVisible(false);
  }

  /** Safe-area layout: keep the chip above a home bar. */
  setY(y: number): void {
    this.root.setY(y);
  }

  update(ms: number): void {
    if (!this.root.visible || this.phase === null) return;
    this.t += ms;
    const phase = this.phase;
    const open = phase === 'open';
    const thaw = phase === 'thaw';
    const pulse = 0.5 + 0.5 * Math.sin(this.t / 180);
    const icy = open ? 0xe8ffff : thaw ? 0x9fe8ff : 0x7aa8c0;
    this.label.setAlpha(open ? 0.82 + 0.18 * pulse : 1);

    const g = this.icon.clear();
    const cx = 190;
    const cy = -8;
    const r = 23 + (open ? 1.5 * pulse : 0);
    const hex = (rad: number): { x: number; y: number }[] => {
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 3;
        pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
      }
      return pts;
    };
    if (open) {
      // Two halves pulled apart: the seal is broken, not merely lit.
      const off = 4 + 2 * pulse;
      for (const side of [-1, 1]) {
        const pts = hex(r).map((p) => ({ x: p.x + side * off, y: p.y }));
        g.lineStyle(3, 0xe8ffff, 0.85).strokePoints(pts, true);
      }
      g.fillStyle(0xffffff, 0.75 + 0.25 * pulse).fillCircle(cx, cy, 4);
    } else {
      const pts = hex(r);
      g.fillStyle(0x8fd8f4, thaw ? 0.2 + 0.25 * this.progress : 0.35).fillPoints(pts, true);
      g.lineStyle(3, 0xe8fbff, thaw ? 0.6 + 0.4 * this.progress : 0.75).strokePoints(pts, true);
      if (thaw) {
        for (let i = 0; i < 3; i++) {
          const a = -1.2 + i * 0.9;
          g.lineStyle(2, 0xffffff, 0.5 + 0.5 * this.progress)
            .lineBetween(cx - 8, cy - 7, cx + Math.cos(a) * 15, cy + Math.sin(a) * 15);
        }
      } else {
        // Sealed: a solid band across the crystal.
        g.lineStyle(3, 0xe8fbff, 0.5).lineBetween(cx - 13, cy, cx + 13, cy);
      }
    }

    // The clock: filled from the right, RTL, through the current phase.
    const w = 436;
    const left = -218;
    const y = 33;
    const b = this.bar.clear();
    b.fillStyle(0x07121c, 0.85).fillRoundedRect(left, y - 4, w, 8, 4);
    b.lineStyle(1, 0x9fd8f0, 0.35).strokeRoundedRect(left, y - 4, w, 8, 4);
    const fillW = Math.max(8, w * Math.max(0.03, this.progress));
    b.fillStyle(icy, open ? 0.95 : 0.75).fillRoundedRect(left + w - fillW, y - 4, fillW, 8, 4);
  }
}
