# خوارزمشاهی on WebGL — narrow touch viewport

A check of the production build (`dist/`, `npm run build` → `npm run preview`) with the **WebGL
renderer active**, at a narrow touch viewport with a notched safe area. The Canvas2D CI suite is
unchanged and was not run.

## What the browser was

| | |
| --- | --- |
| Browser | Chrome 158 (Playwright 1.65.2), headless cloud browser on a remote Windows host |
| Viewport | 390 × 844 CSS px, DPR 3 (simulated iPhone-class phone), portrait |
| Touch | CDP `Emulation.setTouchEmulationEnabled`, real `Input.dispatchTouchEvent` |
| Safe area | CDP `Emulation.setSafeAreaInsetsOverride`, top 47 / bottom 34 CSS px |
| Renderer (read, not assumed) | `window.__game.renderer.type === 2` → **Phaser.WEBGL** |
| GPU string | `ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x00002206) Direct3D11 vs_5_0 ps_5_0, D3D11)` |

**This is emulation, not a real phone.** The desktop class GPU is not a phone GPU, the touch
events are synthetic, and there is no physical notch. The canvas is letterboxed at 390 × 694 CSS
(`y = 74`), so the notch band sits above the canvas and `designInsets.top` correctly measured 0.

## Route to the screens

Existing QA checkpoints only — no campaign run.
`/?era=khwarazmian&god=1&qa=1&perf=0&omen=&mood=day`, the title's «نبرد!» pressed with a real
touch, then the same boss checkpoint the mobile spec uses (`waves.stop()`, `boss.startBossIntro()`,
`boss.skipIntro()`), and the boss hp sliver. The finisher overlay was raised through
`GameScene.startFinisher()` when the ice window could not be caught in this slow session.

## Results

| Check | Result |
| --- | --- |
| Renderer | WebGL active for the whole session; no fallback to Canvas |
| Title at 390 × 844 | Fits, no letterbox glitch, group chip and pause clear of the top edge |
| Ice-pillar aim preview | The dotted path bends at the frozen pillar («کمانه» tag at the rebound), `bankHint = true`, closest approach to the gem 1 design px, and the pillar stays frozen while the finger is down (`holding = true`, x unchanged) |
| Open-heart cue | Chip under the boss bar reads «قلب باز — کمانه بزن!», visible, inside the canvas (CSS y 199–213) |
| Finisher overlay | Calligraphic «تیر آرش» + «لشکر میآید», gold ring and prompt «نگه دار… لشکر میآید» (CSS y 728–751), then «رها کن!» at ready; press → holding → ready worked and the release ended the run with `won = true` |
| Console | No errors; only `GL Driver Message … GPU stall due to ReadPixels` warnings, which the screenshot capture causes |
| Safe areas | Canvas top 74 CSS is below the 47 px inset, so `safeTop` stayed 0 by design; power orb bottom edge 753 CSS is 57 px above the canvas bottom |

Touch targets in CSS px at 390 wide (design px scaled by 0.361):

| Target | Size | Note |
| --- | --- | --- |
| Pause button | 34.7 | Below the 44 px guideline, but clear of the notch |
| Power orb (hit circle) | 62.2 | Comfortable |
| Ice cue chip | 63 × 13.4 | Status only, not a touch target; the 27 design px text is about 10 CSS px |

## Not fixed

No rendering or touch defect was reproduced. One screenshot of the finisher's ready frame showed
a sharp black square at the hero's hands plus a small yellow square on the floor. It did not
recur in the frames taken right before and after, it is not visible in the Canvas2D CI suite, and
it could not be reproduced in this session (2–5 fps, remote capture). It is reported here as
unverified rather than fixed.

## Not covered

- A real phone, a real phone GPU and frame rate, or a real notch.
- iOS Safari and the Telegram client (safe-area and back-button paths).
- The Canvas2D CI path (deliberately unchanged) and the full campaign run.

## Screenshots

All at 390 × 844 CSS, WebGL, safe area 47/34, downscaled to 540 px wide.

- `webgl-open-heart-390.png` — the open ice heart with the cue chip.
- `webgl-aim-preview-390.png` — the bank preview bending at the frozen pillar.
- `webgl-finisher-waiting-390.png` — the finisher overlay at «نگه دار…».
- `webgl-finisher-ready.png` — the ready frame («رها کن!»), captured at 1024 × 768 after the
  emulation session ended; the black square mentioned above is in this one.
