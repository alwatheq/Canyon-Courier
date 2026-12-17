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
| 1 | Baseline and simulation | done (396b2f8) |
| 2 | First playable journey (ch 1–4, opening, first arch) | done (a7036df) |
| 3 | Instruments and interaction (Lab, analysis plots, explain depths, save) | done (f869c06; browser suite in M7) |
| 4 | Practical engineering (ch 5–8 + casebook) | done (d15f5e7) |
| 5 | Advanced engineering (ch 9–12) | done (5281c9c) |
| 6 | Independent performance (Expedition, exam, teach-back) | done (4d0d046) |
| 7 | Release review (browser suite, verify script, README, instruction tests, fixes) | done (15dddd7, merged as PR #1) |
| 8 | Arabic RTL game, LaTeX (KaTeX) math everywhere | done (b24443d) |
| 9 | Foundations, fundamentals-first rewrite of ch 1–4, glossary + math primer | done (b24443d) |
| 10 | Book-structured curriculum (Åström & Hägglund 1995): parts, 9 new chapters, regression tests | done (85b64b8) |
| 11 | Arabic Lab/Expedition/exam, browser suite in Arabic, docs | done (85b64b8) |
| 12 | Bilingual: Arabic and English, switchable | done (9eb6586) |
| 13 | Workshop redesign (build PID from blocks), 3D drone, rotor-physics sound | done (this commit) |

## Acceptance checks

Evidence is from commands run in this container after the last code change (see the M7 log entry for
the printed output). "Inspected" means I looked at the screenshot myself; no human players were observed.

- [x] **Launch** — `npm start` serves http://localhost:8080/ with no build step and no dependencies;
  the map's first focused action is "Start flying" (ui-check: desktop keyboard first lesson). The old
  game still runs at `legacy/index.html`.
- [x] **Flight School (12 chapters)** — 12 chapters + casebook, 44 missions. `tests/content.test.mjs`
  (98 tests) proves for every mission that each flight beat has a passing tune within the exposed
  controls, that each answer is graded from simulated data, and runs 4 seeded attempts of every
  transfer mission. Chapter-by-chapter record (experiment → decision → data feedback → fresh transfer):

  | Ch | Runnable experiment | Decision | Data feedback | Fresh transfer (seeded) |
  |---|---|---|---|---|
  | 1 | manual hover, gap-sign exploration | which way to push / match loop words | gap & thrust on the scope | c1-gust |
  | 2 | P flights at several Kp | predict peak / when more P hurts | measured peak, segment marking | c2-hurts |
  | 3 | Brake sweep on the first arch | two distinct passing Kd | contract checks + ghost A/B table | c3-descent |
  | 4 | payload with P, then I | predict offset L/Kp; how much I | offset & I read from the log | c4-short, c4-memory, c4-toomuch, c4-payload |
  | 5 | long climb into the thrust limit | windup method | saturation stretch, recovery time | c5-transfer |
  | 6 | noisy sensor, target steps | D source, filter Tf | kick size, thrust jitter | c6-transfer |
  | 7 | lag/delay/h/resolution knobs | hand-computed update | your u vs logged u; repair flight | c7-hand, c7-repair |
  | 8 | pickup with feedforward | ff estimate, ramp, b | superposition check vs flight | c8-pickup, c8-transfer |
  | CB | three causes of "Kestrel is low" | cheapest separating experiment | experiment results per case | cb-low |
  | 9 | thermal step test | K, τ, θ → SIMC PI | fit vs data; fresh-night validation | c9-transfer |
  | 10 | flights bracketing critical Kp | Routh / sampled boundary prediction | growth vs decay in the sim | c10-transfer |
  | 11 | sine gusts at several ω | rejection/noise/robustness trade | amplitude vs |Gd·S| | c11-margin |
  | 12 | cascade, schedule, handover | simplest sufficient architecture | computed comparison table | c12-simplest |

  Honest gap: in ch 6, 10, 11 and 12 the transfer is a numeric or decision answer computed from a fresh
  simulation, not a new free flight.
- [x] **Controls and presentation** — ui-check: all 48 routes at 1440×900 and 390×844 with no console
  errors, no horizontal overflow, no stage/keeper/transport overlap, no unnamed buttons; first lesson
  completed keyboard-only (desktop) and touch-only (phone) including pause, resume, retry, continue;
  arrow keys + Shift-fine on gains; mute persists; reduced motion; 200 % zoom (720×450 CSS px at 2×) on
  six key screens. Inspected screenshots: opening/map, active flight (c1-light, c3-arch), failure
  (c3-arch Kd 0), comparison (c3-ghost phone, Lab A/B), advanced scope/analysis (Lab analysis,
  c10-critical), results (mission complete, exam report, Expedition result) at both sizes; deuteranopia,
  protanopia and achromatopsia emulation of the scope (traces stay distinguishable by dash pattern and
  brightness). **Not checkable here:** real screen readers, real phones/touch hardware, audio quality,
  frame rate on low-end devices.
- [x] **Simulation** — `npm run verify` benchmark table 13/13 (measured vs brief): crossing 1.007 s at
  2.633 m/s, peak 2.992 (Kd 0) / 2.019 (Kd 2); first arch Kd 1 fails, 1.75/2/2.25 pass, 3 fails;
  L = 2 N offset 0.500; PID(4,1,2) y 2.000, I 2.000; Routh 16.44, sampled 15.39; Kp 15 decays, Kp 16
  grows. `tests/sim.test.mjs` (17): bit-identical replay, frame-chunk independence, branching = replay,
  separate requested/limited/delivered thrust, anti-windup (none vs conditional vs back-calc), D on
  measurement vs error kick, Tf filtering, spectrum vs |Gd·S|, FOPDT/SIMC, transfer function,
  convergence (< 1e-5 m when halving the physics step). Each has a passing and a failing case.
- [x] **Lab and instruction** — `tests/instruction.test.mjs`: Kd 0 → 2 changes the flight (2.992 →
  2.019), the |T| resonance and phase margin, the worked-sample D line (equals the logged D) and the
  coach's top finding together; mastery needs first-try prediction + explanation + control + transfer
  (ten deliveries and a control pass alone do not award it; revised answers do not count); save/reload
  and a corrupt save. ui-check: CSV export header and 601 rows = 601 log samples; saved Lab setup
  (Brake 3.5) restored after reload. Exam verdict also refuses a lucky design without the other parts.
- [x] **Expedition** — `tests/expedition.test.mjs` (8): fifth delivery on the final hour wins (delivery
  resolves before the clock); a route costing more than the remaining hours cannot be committed; early
  success with optional rescues keeping the win; displayed net cost = clock loss; genuine loss by
  failures; every offered route on seeds 0–5, legs 1–7 has a viable tune that passes in the real sim
  and a default that fails; seeds 0–11 vary the early legs (ch 1–4 concepts) and draw later legs from
  ch 5–8; fixed presets on fixed tiers win ≤ 5 % on seeds 0–7. ui-check on seed 15286: costs shown,
  failed long-way leg charges 18 → 12 h, state survives reload.
- [x] **Final exam** — cliff winch, which no Flight School mission flies (test). `tests/exam.test.mjs`
  (12). Passing design: reference (Kp 8, Ki 8, Kd 3, b 0.5, conditional AW) passes every unseen case on
  examSeed(0…9) × 3 rounds; e.g. seed 0: peaks 1.50–1.55 m (limit 1.68), settle 1.38–2.06 s (limit 4).
  Failed attempt: the default design fails all five seed-0 cases (peaks 1.86–2.38 m); diagnosis lists
  windup/kick 0.75–2.93 s, ringing, soft recovery, and the marking accepts the true cause and rejects
  "noise" and far-away segments. Infeasible spec: full torque from t = 0 reaches 1.5 m only at 1.438 s
  > 0.8 s deadline; proposals ≥ 1.73 s accepted, 1.0 s rejected. Teach-back claim is false in the flights.
  ui-check completed the whole exam on desktop and phone (seed 971352461). Caveat: the Lab has a winch
  preset, so a player who explored the Lab has seen the plant family (not its exam parameters).
- [x] **Handoff** — `npm run verify` rerun after the last code change; output, branch, launch, controls,
  first-lesson walkthrough, limitations in README.md and the final message.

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


### M5 — chapters 9–12 (commit 5281c9c)
- Thermal plant step-test ID + SIMC + gain conventions; poles and critical gain (continuous vs sampled);
  storm spectrum and margins; cascade, gain schedule, bumpless handover; forced-response coaching; fast
  playback for slow plants. `npm test` → 115 pass.

### M6 — Expedition and final exam (commit 4d0d046)
- `src/game/expedition.js`, `src/ui/expedition.js`: 18-hour storm clock, five vials, three route tiers
  with exact net costs, seven templates, offers regenerated until a viable tune exists (checked by the
  real sim), optional rescues after the win, persisted state.
- `src/game/exam.js`, `src/ui/exam.js`: winch plant, controller blocks matched to a reference trace,
  three ID tests, frozen design + rationale, prediction, five unseen seeded cases, failure marking,
  revision on fresh cases, infeasible request, teach-back.
- Bug found and fixed: `bode()` phase unwrap gave the winch PM ≈ 387°; now anchored (test added).
- Balance script (seeds 0–11): fixed preset strategies won 0–1 / 12; per-leg viable tune 12 / 12.

### M7 — release review (this commit)
- `tools/ui-check.mjs` (16 browser checks), `tools/verify.mjs` (benchmark table + tests + browser),
  `tests/instruction.test.mjs`, README (launch, controls, first 60 s, chapter-to-skill map, playtest
  script, limitations).
- Fixes found by the browser suite and screenshot inspection: phone exam buttons hidden under the
  sticky stage/transport (scroll margins); Shift-fine values snapped back on the slider (`step="any"`);
  gap label colliding with the height ruler; gauge labelled "thrust" on the heater/winch; Lab restored
  setup still showed the preset's description; comparison table coloured an improved signed error red.
- Final command results (after the last code change):
  - `npm run verify` → benchmark 13/13 PASS; `node --test tests/*.test.mjs` 138 pass, 0 fail; browser
    checks 16 passed, 0 failed → "verify: benchmark 13/13, tests pass, browser pass → OK".

### M8 — Arabic RTL and KaTeX (commit b24443d)
- Request (second round): equations in LaTeX; assume only derivatives and integrals; follow Åström &
  Hägglund, *PID Controllers* (2nd ed.); whole game in Arabic following `.claude/skills/arabiya-engine`.
- `html lang="ar" dir="rtl"`; IBM Plex Sans Arabic and KaTeX vendored (offline). Rich text `$…$`,
  `$$…$$`, `**…**` rendered by `rich()`. Canvases, plots and number fields stay LTR; signs get U+200E.
- Bug found by screenshots: `rich()` reused a global regex across a recursive call and hung any page with
  bold text. Fixed with a local regex.

### M9 — foundations (commit b24443d)
- New first chapter (open loop, on/off with hysteresis, first-order step), calibrated in the simulator
  (42 W holds 15.00 °C; the 6 W wind drops it to 12.02 °C; hysteresis 0.4–0.7 keeps ≤ 10 switches).
- Chapters 1–4 rewritten fundamentals-first: Newton's law as an ODE, exponential decay checked by
  differentiation, damping ratio from the characteristic equation, Riemann-sum integral, Routh bound on
  Ki (12.8 lag-free; ≈ 11.1 with motor lag and filter, measured 11.12 in the discrete sim).
- Glossary and math primer (`src/ui/reference.js`).

### M10 — book-structured curriculum (this commit)
- Six parts following the book (PID controller ch. 3, models ch. 2, design ch. 4–5, auto-tuning ch. 6,
  paradigms ch. 7) plus foundations. Nine new chapters: controller forms, step-response areas, relay /
  ultimate point, Ziegler–Nichols, lambda tuning, Kappa-Tau, auto-tuning and diagnosis, override /
  split range, interacting loops and RGA. 23 chapters, 79 missions.
- Written by three subagents from a shared brief and per-chapter digests of the book; reviewed, rendered
  and integrated here. New simulator features: relay controller mode, process plant
  `K e^{-sL}/(1+sT)^n`, override structure (selector, tracking), valve stiction, a 2×2 process.
- Regression tests: `tests/book.test.mjs`, `book-pid.test.mjs`, `book-auto.test.mjs`,
  `book-design.test.mjs` pin the book's worked examples (e.g. Ex. 4.1 L = 0.806, a = 0.218, tuning
  5.50/1.61/0.403; K_u = 8, T_u = 3.63 on 1/(s+1)^3; Ex. 5.2/5.3 Kappa-Tau numbers; λ-PI IE = Kp(L+λT)
  within 0.5 %).
- Book misprints found while reproducing numbers, each stated in the lesson with the corrected value:
  Cohen–Coon PI 0.92 → 0.092 (with 0.92 the loop has Ms ≈ 34); Ex. 4.2 Td 0.44 → 0.45 (Ms 2.13);
  "Ms ≈ 2 − λT/L" wrong beyond small λT/L; Ex. 2.7 values rounded (exact 1.1167, 3.04, 4.96). Others
  noted in the digests: Rosenbrock example and transmission zero, Table 2.1 τ approximate.
- Correction: the relay estimate K_u ≈ 7.80 in `tests/book.test.mjs` is a fine-step simulation value,
  not a number printed in the book (the book gives the formula, eq. 2.36). An earlier note said
  otherwise.
- Lesson fix: an opening info beat now shows the scene of the mission's first flight instead of the
  drone canyon (seen on the heated-case and process missions).
- Display equations: a probe rendered every fixed `$$…$$` string at a 350 px panel width and found 24
  that overflowed; all were split into `aligned`/`gathered` lines or tables. Re-run: 0 overflow.
- Missions that never use the canyon stage (the four RGA missions, split range) set `noStage`: the
  stage is hidden and the card widens, instead of showing an idle drone unrelated to the lesson.
- Arabic text writes the book's authors as «أستروم وهاغلوند»; Latin names inside Arabic sentences were
  reordered by the bidi algorithm and read wrongly.

### M11 — Arabic Lab, Expedition, exam; checks; docs (this commit)
- Lab, Expedition, exam, casebook and chapters 5–12 translated (subagents); browser suite rewritten to
  select by Arabic text or data attributes.
- Results after the last code change: `npm test` 288 pass, 0 fail; `npm run test:ui` 16 passed, 0 failed
  (86 routes on desktop and phone without console errors, overflow, overlap or unnamed buttons; first
  lesson by keyboard and touch; exam end to end on desktop and phone; Expedition; Lab); `npm run
  verify` → "verify: benchmark 13/13, tests pass, browser pass → OK".
- Screenshots inspected by eye: c1-light, c2-next, c4-toomuch derive, glossary, primer, f1-onoff,
  f1-first, ov-limit, ar-areas, fo-weights, zn-freq, ka-tables, phone map/c2-peak/primer/la-synth.
- Not done: the requested "ponytail" skill is not in this environment's plugin or skill catalog; work
  proceeded without it. 3D was not built (see README limitations).

### M12 — Arabic and English (commit 9eb6586)
- Request: both languages, switchable. `src/i18n.js`: `LANG` from `?lang=` or localStorage `cc-lang`
  (default Arabic) and `L(ar, en)`; every user-facing string is written in both languages side by side, so
  text and logic stay single-sourced. The top-bar button stores the choice and reloads; `<html dir>`
  flips RTL/LTR. Progress is shared between languages.
- English written by seven subagents on disjoint files from one brief: reuse of the pre-Arabic English
  (commit 19c59b9) where the Arabic still matched, fresh translation for the rewritten and new chapters.
  Arabic wrapped by script, never retyped.
- Guards: `tests/i18n.test.mjs` (no Arabic in any fixed curriculum string in English mode); a dump of
  all fixed Arabic strings before/after shows only the two deliberate corrections below; the browser suite
  now loads every route in English at desktop and phone, walks every mission beat on desktop for leftover
  Arabic, and clicks the language button both ways.
- Bugs found and fixed on the way: coach hints dropped TeX backslashes in untagged template literals
  (`\mathrm` rendered as "mathrm"); Expedition planning crashed when a "Ledge pickup" route was offered
  (contract check on a 1 s dummy log read `.y` of null; regression test added); the match-the-loop
  dropdowns overflowed the card (grid column could not shrink); the top bar overflowed at 390 px with the
  new button (now wraps).
- Arabic corrected where reviewers found it wrong: series-form lesson said (integral coefficient)/K gives
  T_i (it is K/(integral coefficient)); c4-payload said "proportional alone" while K_d = 2 (now "no integral
  term"); three unclear sentences in the auto-tuning and selector missions reworded.
- Results after the last code change: `npm test` 291 pass, 0 fail (Arabic); content and instruction
  tests in English mode 172 pass, 0 fail; `npm run verify`: benchmark 13/13, tests pass; `npm run
  test:ui` 21 passed, 0 failed (rerun after excluding the bilingual `<noscript>` text from the
  leftover-Arabic probe, which had flagged it on every route).

### M13 — the Workshop, 3D drone, rotor sound (this commit)
- Request: fewer words, learn-by-building like Turing Complete, ideas from a list of teaching games, a
  real drone model and sound. Design and the game-to-idea mapping: `docs/DESIGN.md`.
- Simulator: a `graph` controller structure (`evalGraph` in `src/sim/controller.js`): rows of sub, add,
  gain, previous value, slope and memory, evaluated every sample; block values logged as `g`.
  `tests/graph.test.mjs`: P + D built from blocks matches the built-in PD to 1e-9; a hand-built running
  sum equals the memory block; P without hover thrust sags.
- `src/ui/build.js`: the block editor (live value of every block at the scope cursor), test cases flown
  headlessly with the same design, "Watch" a failed case, records (blocks, settling, overshoot).
  `src/game/content/workshop.js`: worlds W1–W4, 7 missions, shown first on the map.
- Solvability: for every Workshop level the content test asserts the starting blocks fail and a
  reference design passes every case. Browser check: wiring `r − y` passes both cases, the hand replay runs.
- 3D drone (`src/ui/drone3d.js`, three.js vendored in `vendor/three/`, MIT) and rotor-physics synth
  (`src/ui/audio.js`) by a subagent; non-drone plants now get a plain backdrop instead of the canyon,
  and the mode badge reads OPEN LOOP / ON/OFF / YOUR CONTROLLER / AUTOPILOT / MANUAL.
- Results after the last code change: `npm test` 301 pass, 0 fail; `npm run test:ui` 23 passed, 0 failed
  (includes the Workshop check at desktop and phone).

## Remaining limitations
- No human playtests (script in README). Nothing here measures learning.
- Linear analyses (Bode, FOPDT/SIMC) ignore limits and the floor; screens say so.
- Some transfers are numeric/decision answers (ch 6, 10, 11, 12).
- Cosmetic: tall floor rocks can hide the lower ruler; at 200 % zoom the flight stage is short and the
  drone sprite overlaps ruler labels; the transport bar stays visible on report screens; phone keeper
  card is dense.
- No native Arabic or English reviewer has read the text; the English is a translation checked by script
  and by rendering, not by a human editor.
- The PPI controller is theory only; split range is computed,
  not simulated as two actuators.

