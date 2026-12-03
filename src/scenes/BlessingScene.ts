import Phaser from 'phaser';
import { DESIGN_H, DESIGN_W, FONT_FAMILY } from '../config/display';
import type { BlessingDef, BlessingKind } from '../data/blessings';
import { services } from '../services';
import { dimTex, dividerTex, gradientText, panelTex, shamsehTex } from '../ui/kit';

const W = 900;
const H = 1140;
const ROW_W = 780;
const ROW_H = 220;
const ROW_GAP = 30;

export interface BlessingSceneData {
  blessings: readonly BlessingDef[];
  onPick: (kind: BlessingKind) => void;
}

/**
 * برکتِ راه — between two waves of a run.
 *
 * The Game and Hud scenes are paused (the world truly freezes, like the pause menu): a lapis page
 * with a turning shamseh offers three blessings, each with its medallion, name and exact effect.
 * Picking one fades the page away, applies the boon and resumes the fight. Keyboard 1/2/3 works
 * too, for desktop and automation.
 */
export class BlessingScene extends Phaser.Scene {
  private payload!: BlessingSceneData;
  private closing = false;
  private dim!: Phaser.GameObjects.Image;
  private panel!: Phaser.GameObjects.Container;

  constructor() {
    super('Blessing');
  }

  create(data: BlessingSceneData): void {
    if (!data || data.blessings.length === 0) {
      this.scene.stop();
      return;
    }
    this.payload = data;
    this.closing = false;
    this.scene.pause('Game');
    this.scene.pause('Hud');
    services.audio.play('ui');

    const cx = DESIGN_W / 2;
    const cy = DESIGN_H / 2;
    this.dim = this.add.image(0, 0, dimTex(this)).setOrigin(0).setDisplaySize(DESIGN_W, DESIGN_H).setInteractive().setAlpha(0);
    const shamseh = this.add.image(0, -H / 2 - 74, shamsehTex(this, 88));
    const title = gradientText(this.add.text(0, -H / 2 + 78, 'برکتِ راه', {
      fontFamily: FONT_FAMILY, fontSize: '78px', fontStyle: '900', rtl: true,
      stroke: '#2a1204', strokeThickness: 10, padding: { top: 20, bottom: 24, left: 20, right: 20 },
    }).setOrigin(0.5), ['#fffbe0', '#ffe07a', '#e8a030']);
    const sub = this.add.text(0, -H / 2 + 176, 'یکی از سه برکت را برای ادامهٔ نبرد برگزین', {
      fontFamily: FONT_FAMILY, fontSize: '30px', fontStyle: '900', color: '#b9c3e6', rtl: true,
    }).setOrigin(0.5);
    const rule = this.add.image(0, -H / 2 + 238, dividerTex(this, 640)).setScale(0, 1);

    const parts: Phaser.GameObjects.GameObject[] = [
      shamseh,
      this.add.image(0, 0, panelTex(this, W, H)),
      title,
      sub,
      rule,
    ];

    const top = -190;
    const rows: Phaser.GameObjects.Container[] = [];
    data.blessings.forEach((b, i) => {
      const row = this.buildRow(b, top + i * (ROW_H + ROW_GAP));
      row.setAlpha(0);
      row.y += 36;
      rows.push(row);
      parts.push(row);
    });

    const hint = this.add.text(0, H / 2 - 76, 'برکت با تو می‌ماند تا پایان همین نبرد', {
      fontFamily: FONT_FAMILY, fontSize: '26px', fontStyle: '700', color: '#9aa6cc', rtl: true,
    }).setOrigin(0.5).setAlpha(0);

    this.panel = this.add.container(cx, cy, [...parts, hint]).setAlpha(0).setScale(0.9);
    this.tweens.add({ targets: this.dim, alpha: 1, duration: 220 });
    this.tweens.add({ targets: this.panel, alpha: 1, scale: 1, duration: 320, ease: 'Back.easeOut' });
    this.tweens.add({ targets: rule, scaleX: 1, duration: 520, delay: 120, ease: 'Cubic.easeOut' });
    shamseh.setScale(0.4).setAngle(-40);
    this.tweens.add({ targets: shamseh, scale: 1, angle: 0, duration: 620, delay: 80, ease: 'Back.easeOut' });
    this.tweens.add({ targets: shamseh, angle: 360, duration: 60000, delay: 700, repeat: -1 });
    rows.forEach((row, i) => {
      this.tweens.add({ targets: row, alpha: 1, y: `-=${36}`, duration: 360, delay: 180 + i * 110, ease: 'Cubic.easeOut' });
    });
    this.tweens.add({ targets: hint, alpha: 1, duration: 360, delay: 520 });

    const keys = ['ONE', 'TWO', 'THREE'];
    data.blessings.forEach((b, i) => {
      if (!keys[i]) return;
      this.input.keyboard?.on(`keydown-${keys[i]}`, () => this.choose(b, rows[i]));
    });
  }

  /** One blessing laid out as a parchment-lit row: medallion, name, and exactly what it does. */
  private buildRow(b: BlessingDef, y: number): Phaser.GameObjects.Container {
    const g = this.add.graphics();
    g.fillStyle(0x16264a, 0.96).fillRoundedRect(-ROW_W / 2, -ROW_H / 2, ROW_W, ROW_H, 30);
    g.lineStyle(3, b.color, 0.55).strokeRoundedRect(-ROW_W / 2, -ROW_H / 2, ROW_W, ROW_H, 30);
    g.fillStyle(b.color, 0.16).fillCircle(ROW_W / 2 - 86, 0, 64);
    g.lineStyle(3, b.color, 0.85).strokeCircle(ROW_W / 2 - 86, 0, 64);
    const star = this.add.image(ROW_W / 2 - 86, 0, 'fx_star').setTint(b.color).setScale(0.85);
    const name = this.add.text(ROW_W / 2 - 178, -44, b.name, {
      fontFamily: FONT_FAMILY, fontSize: '44px', fontStyle: '900', color: '#fff4dc', rtl: true,
    }).setOrigin(1, 0.5);
    const line = this.add.text(ROW_W / 2 - 178, 36, b.line, {
      fontFamily: FONT_FAMILY, fontSize: '28px', fontStyle: '700', color: '#c8d2ee', rtl: true,
      align: 'right', wordWrap: { width: ROW_W - 300 },
    }).setOrigin(1, 0.5);
    const zone = this.add.zone(0, 0, ROW_W, ROW_H).setInteractive({ useHandCursor: true });
    const row = this.add.container(0, y, [g, star, name, line, zone]);

    zone.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
      if (this.closing) return;
      this.tweens.add({ targets: row, scale: 1.025, duration: 140, ease: 'Cubic.easeOut' });
      star.setScale(1.05);
    });
    zone.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
      if (this.closing) return;
      this.tweens.add({ targets: row, scale: 1, duration: 140, ease: 'Cubic.easeOut' });
      star.setScale(0.85);
    });
    zone.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, () => this.choose(b, row));
    return row;
  }

  private choose(b: BlessingDef, row?: Phaser.GameObjects.Container): void {
    if (this.closing) return;
    this.closing = true;
    services.audio.play('newBest');
    services.haptics.play('heavy');
    if (row) this.tweens.add({ targets: row, scale: 1.06, duration: 120, yoyo: true, ease: 'Quad.easeOut' });
    this.tweens.add({ targets: this.dim, alpha: 0, duration: 240, delay: 120 });
    this.tweens.add({
      targets: this.panel, alpha: 0, scale: 0.94, duration: 240, delay: 120, ease: 'Cubic.easeIn',
      onComplete: () => {
        this.payload.onPick(b.kind);
        this.scene.resume('Game');
        this.scene.resume('Hud');
        this.scene.stop();
      },
    });
  }
}
