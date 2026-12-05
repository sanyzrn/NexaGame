import Phaser from 'phaser';
import { worldDepth } from '../config/display';
import type { SandPhase } from '../systems/sandRules';

/**
 * The caravan parked at the caravanserai, drawn in code (no e6 prop art exists yet).
 *
 * It is not an escort unit and has no health: it is the fixed thing the waves are defending and
 * the diegetic wind gauge. Its vane turns and its canopy tugs in the gust, its lantern steadies in
 * the calm. The HUD carries the same word + pips for players looking at the bow, not the wagon.
 */
export class Caravan {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly x: number;
  private readonly y: number;
  private readonly scale: number;
  private t = 0;
  private phase: SandPhase = 'calm';
  private wind = 0;

  /** Parked on the right side of the inn yard: inside the walls, above the pillar, clear of the pots. */
  constructor(scene: Phaser.Scene, x = 870, y = 970, scale = 0.82) {
    this.x = x;
    this.y = y;
    this.scale = scale;
    this.g = scene.add.graphics().setPosition(x, y).setScale(scale).setDepth(worldDepth(y));
    this.glow = scene.add.image(x - 86 * scale, y - 160 * scale, 'fx_glow')
      .setTint(0xffd24a).setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(worldDepth(y) + 0.1).setScale(2.4 * scale);
    this.draw();
  }

  update(dt: number, wind: number, phase: SandPhase): void {
    this.t += dt;
    this.wind = wind;
    this.phase = phase;
    this.draw();
  }

  private draw(): void {
    const g = this.g;
    g.clear();
    // Ground shadow.
    g.fillStyle(0x1a0e04, 0.28).fillEllipse(0, 2, 230, 38);

    // Wheels: dark rims, spokes, brass hubs.
    for (const wx of [-64, 64]) {
      g.fillStyle(0x2a1a10, 0.95).fillCircle(wx, -34, 34);
      g.fillStyle(0x8a5a2a, 1).fillCircle(wx, -34, 26);
      g.lineStyle(4, 0x3a2414, 0.9).strokeCircle(wx, -34, 34);
      g.lineStyle(2, 0x3a2414, 0.8).strokeCircle(wx, -34, 14);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.lineStyle(3, 0x3a2414, 0.75).lineBetween(wx + Math.cos(a) * 5, -34 + Math.sin(a) * 5, wx + Math.cos(a) * 24, -34 + Math.sin(a) * 24);
      }
      g.fillStyle(0xd9aa45, 0.95).fillCircle(wx, -34, 5);
    }

    // Wagon bed and planks.
    g.fillStyle(0x7a4a22, 1).fillRoundedRect(-96, -108, 192, 78, 10);
    g.lineStyle(3, 0x3a2414, 0.9).strokeRoundedRect(-96, -108, 192, 78, 10);
    for (let i = -70; i <= 70; i += 28) g.lineStyle(2, 0x4a2e16, 0.5).lineBetween(i, -104, i, -34);
    g.fillStyle(0xa86a34, 0.8).fillRoundedRect(-88, -102, 176, 8, 4);

    // Canopy: a half-ellipse of indigo cloth with a gold hem, tugged by the wind.
    const tug = Math.sin(this.t / 140) * 5 * this.wind;
    const pts: { x: number; y: number }[] = [{ x: -90, y: -106 }];
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI - (i / 12) * Math.PI;
      pts.push({ x: Math.cos(a) * 90 + Math.sin(i * 1.7 + this.t / 220) * 3 * this.wind, y: -106 - Math.sin(a) * 78 + tug * Math.sin(i * 0.5) });
    }
    pts.push({ x: 90, y: -106 });
    g.fillStyle(0x2a3a6a, 0.98).fillPoints(pts, true);
    g.lineStyle(3, 0xd9aa45, 0.9).strokePoints(pts, true);
    // Cloth seams.
    for (let i = -60; i <= 60; i += 30) {
      g.lineStyle(2, 0x4a5a8a, 0.55).lineBetween(i, -108, i + Math.sin(this.t / 200 + i) * 4 * this.wind, -178);
    }
    g.fillStyle(0xd9aa45, 0.9).fillRect(-90, -112, 180, 8);

    // A hanging lantern at the back corner: steady in the calm, guttering in the wind.
    const swing = Math.sin(this.t / 260) * (0.08 + 0.2 * this.wind);
    const lx = -80 + Math.sin(swing) * 42;
    const ly = -142 + Math.cos(swing) * 8;
    g.lineStyle(2, 0x3a2414, 0.8).lineBetween(-94, -112, lx, ly - 10);
    g.fillStyle(0x2a1a10, 1).fillRoundedRect(lx - 9, ly - 10, 18, 24, 4);
    g.fillStyle(0xffd24a, this.phase === 'gust' ? 0.35 : 0.95).fillRoundedRect(lx - 6, ly - 6, 12, 15, 2);
    g.lineStyle(2, 0xd9aa45, 0.8).strokeRoundedRect(lx - 9, ly - 10, 18, 24, 4);
    this.glow.setPosition(this.x + lx * this.scale, this.y + ly * this.scale)
      .setAlpha(this.phase === 'gust' ? 0.12 : 0.42 + 0.12 * Math.sin(this.t / 180));

    // The vane pole and pointer: the readable wind cue.
    g.lineStyle(5, 0x3a2414, 1).lineBetween(84, -108, 84, -246);
    g.fillStyle(0xd9aa45, 0.95).fillCircle(84, -246, 6);
    let angle = -Math.PI / 2;
    if (this.phase === 'warning') angle += Math.sin(this.t / 80) * (0.25 + 0.2 * this.wind);
    else if (this.phase === 'gust') angle += this.t * 0.01;
    else if (this.phase === 'settle') angle += 0.55 * (1 - this.wind);
    const len = 40;
    const tx = 84 + Math.cos(angle) * len;
    const ty = -246 + Math.sin(angle) * len;
    g.lineStyle(4, 0xffe0a0, 0.95).lineBetween(84 - Math.cos(angle) * 14, -246 - Math.sin(angle) * 14, tx, ty);
    const hx = Math.cos(angle) * 9;
    const hy = Math.sin(angle) * 9;
    const px = Math.cos(angle + Math.PI / 2) * 7;
    const py = Math.sin(angle + Math.PI / 2) * 7;
    g.fillStyle(0xfff0c0, 0.95).fillTriangle(tx + hx, ty + hy, tx - hx + px, ty - hy + py, tx - hx - px, ty - hy - py);
    // A small pennant under the vane: tugs hard in the gust.
    const flap = Math.sin(this.t / 90) * 8 * this.wind;
    g.fillStyle(0xb3261e, 0.9).fillTriangle(84, -238, 84 + 36 + flap, -230, 84, -218);
  }
}
