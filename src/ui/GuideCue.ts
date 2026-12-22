import Phaser from 'phaser';
import { FONT_FAMILY } from '../config/display';

const W = 520;
const ICON_X = -W / 2 + 56;
const TEXT_RIGHT = W / 2 - 24;
const WRAP = TEXT_RIGHT - (ICON_X + 42);

export type GuideAnchor = (height: number) => number;

/**
 * First-run hints during a fight (the boss's chest gem, the blocked barrier, the power orb, each
 * era's own rule). It sits in the bottom-right corner, the slot the status chips use, so the
 * dotted aim line from the bow to the target never runs behind it the way it did under a
 * centre-screen banner. One tip at a time: a new tip replaces the old one with a small pop, and
 * the tip leaves on its own after a few seconds.
 *
 * Pure presentation: the text comes from systems/bossGuide, GameScene and BookWard.
 */
export class GuideCue {
  static readonly W = W;
  readonly root: Phaser.GameObjects.Container;
  private readonly bg: Phaser.GameObjects.Graphics;
  private readonly icon: Phaser.GameObjects.Graphics;
  private readonly iconImg: Phaser.GameObjects.Image;
  private readonly title: Phaser.GameObjects.Text;
  private readonly sub: Phaser.GameObjects.Text;
  private h = 0;
  private shown = false;
  private hasIconTex = false;
  private t = 0;
  private hideEvent: Phaser.Time.TimerEvent | null = null;

  constructor(private readonly scene: Phaser.Scene, depth: number) {
    this.bg = scene.add.graphics();
    this.icon = scene.add.graphics();
    this.iconImg = scene.add.image(ICON_X, 0, '__MISSING').setVisible(false);
    this.title = scene.add.text(TEXT_RIGHT, 0, '', {
      fontFamily: FONT_FAMILY, fontSize: '38px', fontStyle: '900', color: '#ffe9a8', rtl: true,
      stroke: '#1a0e04', strokeThickness: 5, align: 'right',
    }).setOrigin(1, 0);
    this.sub = scene.add.text(TEXT_RIGHT, 0, '', {
      fontFamily: FONT_FAMILY, fontSize: '30px', fontStyle: '700', color: '#f2e2c4', rtl: true,
      align: 'right', wordWrap: { width: WRAP }, lineSpacing: 2,
    }).setOrigin(1, 0);
    this.root = scene.add.container(0, 0, [this.bg, this.icon, this.iconImg, this.title, this.sub])
      .setDepth(depth).setVisible(false);
  }

  get width(): number {
    return W;
  }

  get height(): number {
    return this.h;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  /** The tip is on screen or sliding out (used to keep its corner anchor while it lives). */
  get active(): boolean {
    return this.shown;
  }

  get titleText(): string {
    return this.shown ? this.title.text : '';
  }

  get subText(): string {
    return this.shown ? this.sub.text : '';
  }

  /** Screen-space box, for the layout check (it must stay clear of the aim line and the edges). */
  get rect(): { x: number; y: number; w: number; h: number } {
    return { x: this.root.x - W / 2, y: this.root.y - this.h / 2, w: W, h: this.h };
  }

  /**
   * Shows a tip at `x` with its vertical centre from `yOf(height)` (the HUD decides the row,
   * safe area and whether a status chip sits under it).
   */
  show(title: string, sub: string, iconTex: string | null, x: number, yOf: GuideAnchor): void {
    this.hideEvent?.remove(false);
    this.hideEvent = null;
    this.scene.tweens.killTweensOf(this.root);

    // Measure the new text first: the card grows to fit a two-line Persian sub.
    this.title.setText(title);
    if (this.title.width > WRAP) this.title.setScale(WRAP / this.title.width);
    else this.title.setScale(1);
    this.sub.setText(sub).setWordWrapWidth(WRAP).setVisible(sub !== '');
    const titleH = this.title.height * this.title.scaleY;
    const pad = 18;
    const h = Math.round(pad + titleH + 6 + (sub ? this.sub.height : 0) + pad + 2);
    this.h = h;

    const g = this.bg.clear();
    g.fillStyle(0x000000, 0.35).fillRoundedRect(-W / 2 + 5, -h / 2 + 8, W, h, 28);
    g.fillStyle(0x101834, 0.95).fillRoundedRect(-W / 2, -h / 2, W, h, 28);
    g.lineStyle(3, 0xe0b060, 0.9).strokeRoundedRect(-W / 2, -h / 2, W, h, 28);
    g.lineStyle(1, 0xfff0c0, 0.22).strokeRoundedRect(-W / 2 + 6, -h / 2 + 6, W - 12, h - 12, 22);

    const y0 = -h / 2 + pad;
    this.title.setPosition(TEXT_RIGHT, y0);
    this.sub.setPosition(TEXT_RIGHT, y0 + titleH + 6);

    this.hasIconTex = iconTex !== null;
    if (iconTex) {
      this.iconImg.setTexture(iconTex).setDisplaySize(66, 66).setVisible(true);
      this.icon.clear();
    } else {
      this.iconImg.setVisible(false);
    }

    const y = yOf(h);
    this.root.setPosition(x + 44, y).setVisible(true).setAlpha(0).setScale(0.92);
    this.shown = true;
    this.scene.tweens.add({ targets: this.root, x, alpha: 1, scale: 1, duration: 280, ease: 'Back.easeOut' });
    this.hideEvent = this.scene.time.delayedCall(6800, () => this.hide());
  }

  /** Moves a live tip when the safe area or the row under it changes (no animation). */
  setAnchor(x: number, y: number): void {
    this.root.setPosition(x, y);
  }

  hide(): void {
    this.hideEvent?.remove(false);
    this.hideEvent = null;
    if (!this.root.visible) {
      this.shown = false;
      return;
    }
    this.shown = false;
    this.scene.tweens.killTweensOf(this.root);
    this.scene.tweens.add({
      targets: this.root, alpha: 0, y: this.root.y + 16, duration: 240, ease: 'Cubic.easeIn',
      onComplete: () => {
        if (!this.shown) this.root.setVisible(false);
      },
    });
  }

  update(ms: number): void {
    if (!this.root.visible) return;
    this.t += ms;
    const pulse = 0.5 + 0.5 * Math.sin(this.t / 260);
    if (this.hasIconTex) {
      const s = 66 * (1 + 0.04 * pulse);
      this.iconImg.setDisplaySize(s, s).setAlpha(0.86 + 0.14 * pulse);
      return;
    }
    const g = this.icon.clear();
    g.fillStyle(0x1b2340, 1).fillCircle(ICON_X, 0, 29);
    g.lineStyle(3, 0xd9aa45, 0.9).strokeCircle(ICON_X, 0, 29);
    // A small four-point spark, breathing so the tip catches the eye without moving the text.
    const r = 11 + 2 * pulse;
    const q = 5;
    g.fillStyle(0xffe08a, 0.82 + 0.18 * pulse).fillPoints([
      { x: ICON_X, y: -r }, { x: ICON_X + q, y: -q }, { x: ICON_X + r, y: 0 }, { x: ICON_X + q, y: q },
      { x: ICON_X, y: r }, { x: ICON_X - q, y: q }, { x: ICON_X - r, y: 0 }, { x: ICON_X - q, y: -q },
    ], true);
  }
}
