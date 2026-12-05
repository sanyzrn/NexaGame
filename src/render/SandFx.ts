import Phaser from 'phaser';
import { DEPTH, DESIGN_H, DESIGN_W } from '../config/display';
import type { SandPhase } from '../systems/sandRules';

/**
 * The blowing-sand screen layer for the Seljuk era.
 *
 * A low sand veil and a set of diagonal streaks crossing the arena, tied to the SandCycle's wind.
 * It is pure motion + opacity (no reliance on a colour change), cheap enough for Canvas 2D on a
 * phone, and only built in the Seljuk era. In the calm it disappears completely so the clean
 * window is unmistakable.
 */
export class SandFx {
  private readonly streaks: Phaser.GameObjects.Graphics;
  private readonly veil: Phaser.GameObjects.Rectangle;
  private t = 0;

  constructor(scene: Phaser.Scene) {
    this.veil = scene.add.rectangle(0, 0, DESIGN_W, DESIGN_H, 0xc8a060, 1)
      .setOrigin(0).setScrollFactor(0).setDepth(DEPTH.grade + 1).setAlpha(0);
    this.streaks = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH.grade + 2);
  }

  update(dt: number, wind: number, phase: SandPhase): void {
    this.t += dt;
    this.veil.setAlpha(wind * 0.075);
    const g = this.streaks;
    g.clear();
    if (wind <= 0.02) return;
    const gust = phase === 'gust';
    const count = gust ? 16 : 9;
    for (let i = 0; i < count; i++) {
      const seed = i * 97.31;
      const speed = 540 + (i % 5) * 150;
      const x = -180 + ((this.t * speed) / 1000 + seed * 11) % (DESIGN_W + 360);
      const y = 220 + ((i * 137 + 53) % 1480);
      const len = 70 + (i % 4) * 55 + (gust ? 40 : 0);
      const alpha = wind * (0.22 + (i % 3) * 0.09);
      g.lineStyle(2 + (i % 3), 0xf0d090, alpha);
      g.lineBetween(x, y, x + len, y + len * 0.09);
      g.lineStyle(1, 0xfff0c0, alpha * 0.8);
      g.lineBetween(x + 8, y - 4, x + len * 0.72, y + len * 0.05);
    }
  }
}
