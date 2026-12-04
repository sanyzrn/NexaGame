# غزنوی — فیل‌دیو جنگی (the War Elephant Div)

The fifth era. Four waves through the war camp before Ghazni, then **فیل‌دیو جنگی**, a boss with
its own rule instead of the shared barrier-and-gem loop.

## The mechanic: زرهٔ پیل (elephant barding)

| Phase | What the player sees | What arrows do |
| --- | --- | --- |
| `guard` (4.2 s → 3 s as the fight goes on) | Iron plates shut over the chest, bronze collar closed | **Clang off**, no damage; the aim reticle does not promise a weak point |
| `windup` (2.1 s) | Trunk up, plates swing apart, a gold ring on the **neck**, dust and a drum | Reach him; an arrow through the glowing neck **staggers** him |
| `charge` (1.1 s) | The body coils and drives down into the wall, camera shake | The neck is still open — a late hit also staggers |
| `crash` (3.8 s) | He goes down with his **flank** turned to the player, stars, a gold flank glyph | **×1.5 damage**, the flank is the gem weak point (×2 on top) |
| `reel` (1.7 s) | The charge hit the wall with the neck missed: short stumble, rubble falls | ×1.25 damage, a short opening before the barding shuts |

The neck is the `boss_roar` gem zone and the flank is the `boss_stunned` gem zone
(`GHAZNAVID` in `src/data/entities.ts`), so the existing bow lock-on, reticle and hit pipeline all
work unchanged — the weak point literally moves with his pose. The cycle is a pure state machine in
`src/systems/elephantRules.ts` (unit tested, no Phaser).

Why this over a reskinned barrier: the fight is a **read-and-punish rhythm**, not a damage-threshold
gate. Waiting for the telegraph and hitting a moving weak point is the skill; the reward is a long,
visually unmistakable window. Every phase has a different silhouette and colour state, so it reads
on a phone at a glance.

## Teaching it without a wall of text

One hint, fired with the **first wind-up**, at the moment it matters:

> **گردن پیل باز شد** — تیر به گردن بزن تا به دیوار بکوبد

Everything else is shown: the plates physically part, the neck glow pulses gold, the charge shakes
the camera, and a missed charge drops two shootable rocks near the hero (`hazards.rock`). The era's
one-line rule on the run-start card says the same thing.

## Waves: introduce → combine → test

The era's combat vocabulary is the **barded line**: plain arrows turn off iron plates, so a golden
arrow (or a shot into an opening) is the way through. The waves teach that; the boss turns it into
timing.

1. **پیش‌قراولان** — one barded champion walks out alone; imps and flyers teach the golden release.
2. **صف زره‌پوش** — the barded line plus slingers reading from the gallery.
3. **کوس و گرد** — plates, candle-bombers and wraiths: pick which threat gets the golden arrow.
4. **اردوی جنگ** — everything at once, two barded champions, one of them an elite.

## Fallback art (what is missing, exactly)

The real art is **not** in `assets-src/` yet. The e5 skin currently gets the generic test-art clone
(recoloured base poses, with the «تصویر آزمایشی» stamp), plus a **coded barding overlay** drawn by
`Boss.ts` (`updateElephantVisuals`): a two-halved iron chest harness with bronze bands, rivets and a
sternum buckle that parts when the neck opens, and the gold flank glyph while he is down.

To finish the art, drop these in `/assets-src` (prompts and sizes are in `docs/ERA_ASSETS.md §7`):

- `e5_boss_idle.png`, `e5_boss_roar.png`, `e5_boss_stunned.png` — **the important ones.**
  Same 1024 box and anchor as `boss_*` (0.5, 0.86); the wind-up pose must expose the throat/neck
  and the stunned pose must turn the flank to the camera, matching `GHAZNAVID.zones` (neck at
  roughly x 4, y −452; flank at x 232, y −268 in source px).
- `e5_bg_arena_01.png` — the Ghazni palace courtyard; without it the arena is the tinted placeholder.
- The rest of the e5 set (`e5_hero_*`, `e5_imp_*`, `e5_shield_*`, `e5_flyer_*`, `e5_slinger_*`,
  `e5_bomber_*`, `e5_wraith_*`, `e5_pillar_01`, `e5_banner`, `e5_brazier`, `e5_pot`, `e5_arrow`,
  `e5_rock`, `e5_boulder`).

When the real boss art lands, the coded plates stay harmless (they are drawn over the art) — remove
`updateElephantVisuals` and the `elephantGfx` field once the art carries the barding itself.

## Files

- `src/systems/elephantRules.ts` — `ElephantCycle` + `ELEPHANT` timings (pure, tested).
- `src/data/entities.ts` — `GHAZNAVID` anatomy: the neck and flank weak points.
- `src/data/eras.ts` — the era definition and its four waves.
- `src/entities/Boss.ts` — barding blocks, neck stagger, flank damage, the overlay, the poses.
- `src/scenes/GameScene.ts` — the one hint, camera/audio, rubble on a missed charge, the QA hook
  (`window.__elephant` under `?qa=1` or dev).
- `src/systems/__tests__/elephant.test.ts` — cycle timing, the two windows, and era/wave data.
