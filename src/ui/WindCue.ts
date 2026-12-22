import Phaser from 'phaser';
import { DESIGN_H, FONT_FAMILY } from '../config/display';
import { faDigits } from '../utils/fa';
import type { SandPhase } from '../systems/sandRules';

const W = 380;
const H = 96;

/**
 * The caravan-wind cue, bottom right (the power orb owns the bottom left).
 *
 * It is deliberately more than a colour: a wind vane turns, three pips fill, and the label says
 * «آرام» / «باد می‌آید» / «باد» / «نشست». A player who cannot tell the desert gold from the storm
 * red can still read the shape and the word. The caravan in the arena carries the same vane.
 * Sized for a 360 px phone: a 36 px label and a 380-wide chip keep the Persian word readable.
 */
export class WindCue {
  readonly root: Phaser.GameObjects.Container;
  private readonly vane: Phaser.GameObjects.Graphics;
  private readonly pips: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private phase: SandPhase | null = null;
  private progress = 0;
  private strength = 0;
  private seconds = 0;
  private t = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, depth: number) {
    const bg = scene.add.graphics();
    bg.fillStyle(0x000000, 0.3).fillRoundedRect(-W / 2 + 5, -H / 2 + 8, W, H, 26);
    bg.fillStyle(0x0c1230, 0.92).fillRoundedRect(-W / 2, -H / 2, W, H, 28);
    bg.lineStyle(3, 0xd9aa45, 0.85).strokeRoundedRect(-W / 2, -H / 2, W, H, 28);
    bg.lineStyle(1, 0xfff0c0, 0.25).strokeRoundedRect(-W / 2 + 6, -H / 2 + 6, W - 12, H - 12, 22);
    this.vane = scene.add.graphics();
    this.pips = scene.add.graphics();
    this.label = scene.add.text(176, -12, '', {
      fontFamily: FONT_FAMILY, fontSize: '36px', fontStyle: '900', color: '#f6e7c8',
      rtl: true, stroke: '#1a0e04', strokeThickness: 5, align: 'right',
    }).setOrigin(1, 0.5);
    this.root = scene.add.container(x, y, [bg, this.vane, this.pips, this.label]).setDepth(depth).setVisible(false);
  }

  /** 0..1 phase progress, 0..1 wind strength, seconds left for the countdown. */
  set(phase: SandPhase | null, progress = 0, strength = 0, seconds = 0): void {
    if (phase === null) {
      this.phase = null;
      this.root.setVisible(false);
      return;
    }
    this.phase = phase;
    this.progress = progress;
    this.strength = strength;
    this.seconds = Math.max(0, Math.ceil(seconds));
    this.root.setVisible(true);
    const count = this.seconds > 0 ? ` · ${faDigits(String(this.seconds))}` : '';
    this.label.setText(
      phase === 'calm' ? 'آرام'
        : phase === 'warning' ? `باد می‌آید${count}`
          : phase === 'gust' ? `باد${count}`
            : 'نشست',
    );
    this.label.setColor(
      phase === 'calm' ? '#d8fff8'
        : phase === 'warning' ? '#ffe0a0'
          : phase === 'gust' ? '#ffb080'
            : '#e8e0c8',
    );
    if (this.label.width > 286) this.label.setScale(286 / this.label.width);
    else this.label.setScale(1);
  }

  /** The visible word, for the QA smoke test (never colour-only). */
  get text(): string {
    return this.phase === null ? '' : this.label.text;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  relayout(safeBottom: number): void {
    this.root.setY(DESIGN_H - 118 - safeBottom);
  }

  hide(): void {
    this.set(null);
  }

  update(ms: number): void {
    if (!this.root.visible || this.phase === null) return;
    this.t += ms;
    const g = this.vane;
    g.clear();
    // A small brass vane: a ring, a long pointer and a tail feather.
    const cx = -150;
    const cy = -4;
    g.fillStyle(0x1b2340, 1).fillCircle(cx, cy, 30);
    g.lineStyle(3, 0xd9aa45, 0.9).strokeCircle(cx, cy, 30);
    g.lineStyle(2, 0x6e5320, 0.9).strokeCircle(cx, cy, 22);

    let angle = -Math.PI / 2;
    if (this.phase === 'warning') angle += Math.sin(this.t / 80) * (0.22 + 0.2 * this.strength);
    else if (this.phase === 'gust') angle += this.t * 0.01;
    else if (this.phase === 'settle') angle += (1 - this.progress) * 0.55;

    const dx = Math.cos(angle) * 24;
    const dy = Math.sin(angle) * 24;
    const tipX = cx + dx;
    const tipY = cy + dy;
    g.lineStyle(6, 0xffe0a0, 0.95).lineBetween(cx - dx * 0.55, cy - dy * 0.55, tipX, tipY);
    // Arrow head as a filled triangle.
    const a = angle;
    const hx = Math.cos(a) * 8;
    const hy = Math.sin(a) * 8;
    const px = Math.cos(a + Math.PI / 2) * 7;
    const py = Math.sin(a + Math.PI / 2) * 7;
    g.fillStyle(0xfff0c0, 0.95).fillTriangle(tipX + hx, tipY + hy, tipX - hx + px, tipY - hy + py, tipX - hx - px, tipY - hy - py);
    // Tail feather.
    g.lineStyle(3, 0xd9aa45, 0.8).lineBetween(cx - dx * 0.55, cy - dy * 0.55, cx - dx * 0.8 + px * 0.8, cy - dy * 0.8 + py * 0.8);

    // Three pips under the word (RTL: the first pip sits on the right): filled = wind strength.
    const p = this.pips;
    p.clear();
    const lit = Math.round(this.strength * 3);
    for (let i = 0; i < 3; i++) {
      const x = 158 - i * 22;
      const y = 30;
      const r = 5;
      const pts = [{ x, y: y - r }, { x: x + r, y }, { x, y: y + r }, { x: x - r, y }];
      p.fillStyle(i < lit ? 0xffd24a : 0x0c1230, i < lit ? 1 : 0.9).fillPoints(pts, true);
      p.lineStyle(2, 0xffd24a, i < lit ? 1 : 0.45).strokePoints(pts, true);
    }
  }
}
