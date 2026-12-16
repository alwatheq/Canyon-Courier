# PID_PROGRESS — Canyon Courier

Branch: `claude/gracious-turing-0z4aee` · Brief: `Canyon-Courier-Claude.md`

## Baseline (start of session)

- Repo held one commit: a turn-based "Game-Anything" kernel game (`ga-kernel.js`, `rules.js`, `main.js`,
  `school.js`, `i18n/`), 5 flight-school chapters + 8-leg seasons. No tests, no package.json.
- Launch path then: serve the folder over HTTP (it `fetch`es `i18n/en.json`) and open `index.html`.
- Pre-existing failures: none (there were no tests to fail).
- Decision: keep the original game intact and launchable at `legacy/index.html` (its localStorage keys
  `pid-*` are untouched). Build the new game as dependency-free ES modules at the root.

## Milestones

| # | Milestone | Status |
|---|---|---|
| 1 | Baseline and simulation | done (commit 396b2f8) |
| 2 | First playable journey (ch 1–4, opening, first arch) | done (commit a7036df) |
| 3 | Instruments and interaction (Lab, analysis plots, explain depths, save) | Lab done (f869c06); UI check script pending |
| 4 | Practical engineering (ch 5–8 + diagnostics) | done (d15f5e7) |
| 5 | Advanced engineering (ch 9–12) | in progress |
| 6 | Independent performance (Expedition, exam, teach-back) | pending |
| 7 | Release review | pending |

## Acceptance checks

- [ ] Launch
- [ ] Flight School (12 chapters)
- [ ] Controls and presentation
- [ ] Simulation
- [ ] Lab and instruction
- [ ] Expedition
- [ ] Final exam
- [ ] Handoff

## Log

### M1 — simulation core (commit 396b2f8)
- Files: `src/sim/{rng,plants,controller,engine,metrics,analysis}.js`, `tests/sim.test.mjs`, `tools/serve.mjs`.
- Benchmark (brief): Kp 4 P-only crosses 2 m at 1.007 s at 2.633 m/s, peak 2.992 m. First-arch grid
  Kd 0…4 step 0.25 passes exactly {1.75, 2.0, 2.25}. Routh bound 16.44; continuous critical Kp 16.44;
  sampled (h = 0.01) critical Kp 15.39; sim at Kp 15 decays, Kp 16 grows.
- Command: `npm test` → 17/17 sim tests pass.

### M2 — first playable journey (commit a7036df)
- Canyon renderer, scope (solo/toggle, scrub, select), param panel, flight session (replay, branch,
  freeze, ghost), beat kit, chapters 1–4, mission screen with three explain depths.
- `npm test` → 32 pass, 0 fail. Screenshots inspected at 1440×900 and 390×844 (map, c1-light, c3-arch).

### M3 — Lab (commit f869c06)
- `src/ui/lab.js`, `src/ui/plots.js`: 10 presets incl. the brief's benchmark, all parameters per
  plant (drone, thermal case, winch), live gusts/loads/target steps/manual handover, A/B with pinned
  run + fairness note, saved comparisons, CSV/JSON export, config load, saved Lab setup, Bode of L/S/T
  (continuous or sampled), pole maps (s and z), margins, Ms, bandwidth, critical Kp both ways.
- Inspected screenshots: benchmark analysis (continuous and sampled: crit Kp 16.44 / 15.39 match M1),
  A/B after Kd 0→2 (peak 2.992→2.019), thermal and winch presets. Fixed: legend/title overlaps in the
  Bode plot, clipped curve flattening, gap label clipped at the left edge, "null" text node, axis label
  collisions on long time axes.

### M4 — chapters 5–8 and casebook (commit d15f5e7)
- `src/game/content/ch05-08.js`, `src/game/content/casebook.js`; engine gained `cfg.schedule`
  (scheduled parameter changes, e.g. a pickup) — included in snapshots.
- New beats: `explore` (one knob at a time, logs measured effect of each) and `diagnose`
  (experiments return data; cause chosen; cost counted). Casebook's "which single experiment separates
  all three causes" answer is computed by simulating every experiment on every case.
- Content tests now also search choices (windup method, derivative source), apply the FlightView
  `mutate` hook, test the explore knobs and diagnosis experiments, and run four seeded attempts for
  missions with random transfer cases. The multi-attempt run caught an unsolvable c5-transfer variant
  (overhang too low for fast climbs); redesigned (overhang r2+4 m, deadline 13 s).
- `npm test` → 90 pass, 0 fail. All 15 new missions load with no console errors (Playwright).

**Next:** chapters 9–12 (thermal ID + SIMC, stability boundary, storm spectrum, chief engineer), then
Expedition, exam, UI check script, full playthrough.
