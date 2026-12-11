import Phaser from 'phaser';
import { Art } from '../assets/Art';
import { worldDepth } from '../config/display';
import { PILLAR } from '../data/entities';
import { Shadow } from '../render/Shadow';
import type { AABB } from '../utils/geom';
import { ICE_PILLAR, IcePillarCycle, icePillarRect } from '../systems/iceRules';

const ICE_TINT = 0xbfeaff;
const ICE_GLOW = 0x7ad8ff;
/** A tiny inset so the drawn footprint is the collision rect, not one pixel proud of it. */
const OUTLINE_INSET = 1;

/**
 * The Gate of Gurganj's frozen pillar. It slides between two sockets on the arena's centre line,
 * and it is the exact geometry arrows bounce from: the collision rect it keeps in sync with
 * `ArenaCollider.pillars` is the same rect the dotted preview traces.
 *
 * Readable without colour: the collision footprint is outlined, the rail between the sockets is
 * drawn on the floor, and a chevron points at the socket it is heading to. The pillar holds still
 * while the player aims or an arrow is in flight, so the preview never lies.
 */
export class IcePillar {
  readonly cycle = new IcePillarCycle();
  /** Live collision rect (mutated in place so the collider keeps the same object). */
  readonly rect: AABB;
  private readonly base: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly shadow: Shadow;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private t = 0;
  holding = false;

  constructor(scene: Phaser.Scene, collider: { pillars: AABB[] }) {
    this.rect = icePillarRect(this.cycle.x);
    collider.pillars.push(this.rect);

    this.shadow = new Shadow(scene, PILLAR.shadow, PILLAR.scale);
    this.base = Art.image(scene, this.cycle.x, ICE_PILLAR.y, PILLAR.key)
      .setScale(PILLAR.scale)
      .setTint(ICE_TINT)
      .setDepth(worldDepth(ICE_PILLAR.y));
    this.glow = scene.add.image(this.cycle.x, ICE_PILLAR.y - 180, 'fx_glow')
      .setTint(ICE_GLOW)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(1.5, 3.4)
      .setAlpha(0.24)
      .setDepth(worldDepth(ICE_PILLAR.y) - 0.5);
    this.gfx = scene.add.graphics().setDepth(worldDepth(ICE_PILLAR.y) + 0.6);
    this.place();
    this.draw();
  }

  get x(): number {
    return this.cycle.x;
  }

  get dock(): number {
    return this.cycle.dock;
  }

  get sliding(): boolean {
    return this.cycle.sliding;
  }

  get locked(): boolean {
    return this.cycle.isLocked;
  }

  /** The Frozen Div freezes the pillar in the bank socket (GameScene calls this as he rises). */
  lock(dock = 0): void {
    this.cycle.lock(dock);
    this.place();
    this.draw();
  }

  /** `hold`: aiming or an arrow in flight — the pillar must not move under the preview. */
  update(dt: number, hold: boolean): void {
    this.holding = hold;
    this.t += dt;
    const before = this.cycle.x;
    this.cycle.update(dt, hold);
    if (this.cycle.x !== before) this.place();
    this.draw();
  }

  private place(): void {
    this.rect.x = this.cycle.x - ICE_PILLAR.width / 2;
    this.base.setX(this.cycle.x);
    this.glow.setX(this.cycle.x);
    this.shadow.place(this.cycle.x, ICE_PILLAR.y);
  }

  /**
   * The marked footprint: a double outline of the exact collision rect, ice ticks down the shaft,
   * the rail between the two sockets and a chevron at the foot pointing where it is heading.
   */
  private draw(): void {
    const g = this.gfx.clear();
    const y = ICE_PILLAR.y;
    const r = this.rect;
    const top = r.y + OUTLINE_INSET;
    const pulse = 0.5 + 0.5 * Math.sin(this.t / 320);
    const moving = this.holding ? 0 : this.cycle.sliding ? 1 : 0.25;

    // Rail between the sockets: the travel is part of the read.
    g.lineStyle(3, 0x9fd8f0, 0.35 + moving * 0.35);
    g.lineBetween(ICE_PILLAR.dockA, y + 12, ICE_PILLAR.dockB, y + 12);
    for (const dx of [ICE_PILLAR.dockA, ICE_PILLAR.dockB]) {
      g.lineStyle(4, 0xdff6ff, 0.7);
      g.lineBetween(dx - 26, y + 22, dx + 26, y + 22);
    }

    // The collision footprint (what the preview and the arrow both hit).
    g.lineStyle(5, 0xe8fbff, 0.55 + pulse * 0.35).strokeRect(r.x, top, r.w, r.h);
    g.lineStyle(2, 0x8fd8f4, 0.6).strokeRect(r.x + 6, top + 6, r.w - 12, r.h - 12);
    // Ice bands: a cold ladder, so the shaft reads as frozen stone, not a dark obstacle.
    for (let i = 0; i < 5; i++) {
      const by = top + 28 + i * ((r.h - 56) / 4);
      g.lineStyle(6, 0xd8f6ff, 0.16 + 0.1 * pulse).lineBetween(r.x + 12, by, r.x + r.w - 12, by);
    }

    // The bank rune: a frost arrow strikes the face and leaves at the mirror angle. It stays on
    // the shaft after the one-time wave hint, so the pillar still reads as a ricochet surface.
    const gy = top + r.h * 0.52;
    const fx = r.x + r.w - 10;
    const ga = 0.42 + 0.15 * pulse;
    g.fillStyle(0x081a26, 0.46).fillCircle(r.x + r.w / 2, gy, 42);
    g.lineStyle(2, 0xdff6ff, 0.32).strokeCircle(r.x + r.w / 2, gy, 42);
    g.lineStyle(5, 0xe8fbff, ga).beginPath()
      .moveTo(fx - 70, gy + 36)
      .lineTo(fx, gy)
      .lineTo(fx - 52, gy - 46)
      .strokePath();
    // The impact spark and a generous arrowhead: at phone scale the bent arrow must not read as a crack.
    g.fillStyle(0xffffff, ga + 0.18).fillCircle(fx, gy, 5);
    g.fillTriangle(fx - 52, gy - 46, fx - 31, gy - 40, fx - 44, gy - 23);

    // The chevron: the shape says which socket it is heading to, no colour needed.
    const dir = this.cycle.sliding ? (this.cycle.target === 1 ? 1 : -1) : 0;
    if (dir !== 0) {
      const cx = this.cycle.x + dir * (ICE_PILLAR.width / 2 + 30);
      const a = 0.55 + pulse * 0.45;
      g.fillStyle(0xe8fbff, a);
      g.fillTriangle(cx + dir * 22, y - 54, cx - dir * 8, y - 78, cx - dir * 8, y - 30);
      g.fillStyle(0xe8fbff, a * 0.6);
      g.fillTriangle(cx + dir * 6, y - 60, cx - dir * 14, y - 74, cx - dir * 14, y - 46);
    }
    g.lineStyle(3, 0xdff6ff, 0.5).lineBetween(ICE_PILLAR.dockA - 30, y + 36, ICE_PILLAR.dockB + 30, y + 36);
  }
}
