# خوارزمشاهی — the chapter gate

The four-wave chapter is already on `main` (`5a0a0ba`, `2e3a7b0`, `af7ace0`). Branch #20
(`feat/khwarazmian-ice-gate`) added QA evidence only, so no chapter code is reapplied here. Its
useful file is kept as `attempt-old.json`; the 1.7 MB wave-1 screenshot was dropped, and the cue it
showed is recorded in that file as text.

## Old attempt — `attempt-old.json` (from #20, commit `af7ace0`)

One Normal session at 390×844 reached wave 4 and was defeated there. The Frozen Div, a real bank
hit, the thaw cue, the finisher and the Result stayed unverified. The record names its own blocker:
the scripted aim could not keep four waves clean.

## New run — `attempt-full-run.json`, `full-run.jsonl`

One Normal session, 390×844 CSS at DPR 2, headless Chromium on Canvas2D, real CDP touch. Entry
`/?era=khwarazmian&qa=1&perf=0&omen=&mood=day`: chapter entry plus the read-only `?qa=1` handle —
no `god`, no wave stop, no enemy removal, no HP writes, no invulnerability.

**Won in 276.6 s with 119 real-touch shots.**

| Step | What happened |
| --- | --- |
| Wave 1 | started 9.7 s, cleared 43.8 s. One heart lost at 44.1 s; never below 2 after that. |
| Wave 2 | started 51.1 s, cleared 85.9 s. Blessing taken with a real tap each time one appeared. |
| Wave 3 | started 91.4 s, cleared 136.0 s. |
| Wave 4 | started 141.7 s, cleared 176.9 s. |
| Frozen Div | rose ~197 s, 10 sealed → thaw → open windows. Pillar locked at dock A (x = 400). |
| Bank shot | 4 real releases into the open heart, finger at design ≈ (463, 1046), 6 bank hits. Boss hp 6900 → 0. |
| Finisher | ring pressed with a real finger: waiting → ready → release; boss dead at 272.8 s. |
| Result | «پیروزی لشکر!», 3 stars, 57,556. |

The run came in through `?era=`, so the Result shows «پیوند مستقیم (?era): پیشرفت فصل‌ها ثبت
نمی‌شود» and no unlock banner, and the big button stays «دوباره» — the #21 rule, seen on a real win.

## Notes

- `full-run-driver.mjs` is the driver used for this record: `npm run build`, `npm run preview --
  --port 4173`, then `node qa-evidence/khwarazmian/full-run-driver.mjs`. It only reads state
  through `?qa=1`; all input is CDP touch.
- Not covered here: a real campaign unlock won by picking the chapter on the era wall on a phone
  (the fixture test in `tests/e2e/result-unlock.spec.ts` covers that path), WebGL rendering, and
  frame rate on real devices.
