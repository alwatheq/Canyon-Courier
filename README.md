# Canyon Courier

A browser game that teaches PID control by flying medicine up a storm canyon: from a first manual hover
to step-test identification, stability boundaries, Bode margins and cascade control — then an
Expedition and a final exam on a system you have never seen.

No dependencies, no build step. Node ≥ 18 to serve and test.

## Launch

```bash
npm start
```

Open http://localhost:8080/ . (Any static server works; the game uses ES modules, so it must be served
over HTTP rather than opened as a file.) The original game this replaced is kept, unmodified, at
http://localhost:8080/legacy/ .

## Verify

```bash
npm test          # simulator, content solvability, Expedition and exam tests (node --test)
npm run test:ui   # browser checks with Playwright/Chromium (screenshots in .ui-check/)
npm run verify    # benchmark numbers vs the brief + both of the above
```

`npm run test:ui` needs Playwright and a Chromium it can launch (preinstalled in the development
container; elsewhere `npm i -D playwright && npx playwright install chromium`).

## Controls

| Input | Action |
|---|---|
| Space | Launch / pause / resume (when focus is not on a button or field) |
| R | Retry with exactly the same conditions |
| . | Advance one controller sample |
| ↑ / W, ↓ / S (hold) | Manual thrust above / below hover |
| ← → on a focused gain slider | Adjust the gain (Shift = fine step) |
| ← → on the scope | Move the cursor one sample (Shift = 10) |
| Scope legend | Click a signal to hide it; double-click (or Shift+Enter) to solo it |
| ⑂ Branch from here | Pause or finish, scrub, change one gain, then branch: the past is replayed exactly |

Touch: hold the ▲ ▼ pads to fly manually, drag on the scope to scrub; every gain has − / + buttons,
an editable number with units, undo, reset and "previous tune". Speed menu: 0.1× slow motion to 60×.
The bar at the top has a Controls sheet and a persistent mute toggle. Reduced-motion preferences are
respected.

## The first 60 seconds

1. The map opens with **Start flying →** focused. Press Enter (or tap it).
2. *Into the light*: the keeper asks you to lift the vial into the lit band and let go "when you think
   it will stop". Hold ↑ (or the ▲ pad) — Kestrel climbs. Let go: thrust returns to hover, but the drone
   keeps coasting, slowed only by drag. Most first tries overshoot. Press R and try again.
3. Stay in the light for one second and the mission completes; a window lights in the valley. Open
   **Explain this flight**: *Show me* says what happened, *Show the numbers* works one sample under the
   scope cursor, *Derive it* gives m·y″ = F − m·g − b·y′ and the coast distance v₀·m/b, with a new case
   to check.
4. **Next** takes you to *What should the autopilot look at?* — the signed gap, then your first Push (P)
   gain.

## Where things are

- **Flight School** (chapters 1–12 + the *Kestrel is low* casebook): the canyon map.
- **Lab** (`#lab`): every plant (Kestrel, the heated medicine case, the cliff winch), all gains,
  weather, sample time, limits, live events, A/B comparison, CSV/JSON export, and the analysis tab
  (Bode of L/S/T continuous or sampled, pole maps, margins, critical gain). The brief's reference
  experiment is the *Benchmark* preset.
- **Expedition** (`#expedition`) and **Final exam** (`#exam`): linked from the map.
- Code: `src/sim/` (one deterministic simulator, metrics, analysis), `src/game/` (content, grading,
  Expedition and exam rules), `src/ui/` (canyon, scope, controls, screens), `tests/`, `tools/`.

## Chapter-to-skill map

| Ch | Title | Skill | Verified by |
|---|---|---|---|
| 1 | Hover school | Reference, measurement, error, command, disturbance; sign of a correction | manual hold in the band; gap-sign exploration; loop matching; first P flights compared |
| 2 | The narrow gate | Rise, overshoot, settling, sustained oscillation; when more P hurts | predictions checked against flights; peak measured on the scope; segment marking |
| 3 | The missing brake | Sign of D on ascent/descent; speed vs damping | first-arch contract (≤ 2.2 m, ±0.1 m for 1 s by 3 s) in the real sim; ghost A/B |
| 4 | The heavy parcel | P-only offset, integral action, too much I | offset predicted (L/Kp) and measured; I value read from the log; fresh payload case |
| 5 | The long climb | Saturation, windup, conditional / back-calculation | saturation stretch marked; windup recovery contract; seeded transfer wall |
| 6 | Rain on the sensor | Noise vs motion, derivative kick, D source, filtering | gust-vs-rain segmentation; kick predictions; thrust-jitter limit; noise numeric |
| 7 | The delayed relay | Lag, delay, sample period, resolution; a hand-computed update; missing-h bug | one-knob explorations measured; hand update vs logged u; repair flight |
| 8 | The scheduled pickup | Feedforward, its limits, ramps, setpoint weighting | pickup flight with ff; wrong-estimate prediction; superposition prediction |
| — | Casebook: Kestrel is low | Persistent force vs actuator limit vs sensor bias | the separating experiment is computed by simulating every experiment on every case |
| 9 | The field engineer | Step-test FOPDT ID, SIMC, gain conventions, fresh-data validation | K, τ, θ from your step test; SIMC numbers; night flight on fresh data |
| 10 | The stability boundary | Transfer function, poles, critical gain, continuous vs sampled | Routh prediction; bracket flights below/above; sampled-boundary prediction |
| 11 | The storm spectrum | Bode, bandwidth, margins, S and T | sine-gust amplitudes vs |Yd|; rejection/noise/robustness tradeoff flight; margin numeric |
| 12 | The chief engineer | Cascade, gain schedule, bumpless transfer, simplest sufficient controller | cascade contract; three-payload schedule test; handover flight; architecture choice from computed table |

Each chapter's missions are checked automatically for solvability (`tests/content.test.mjs`): every
flight beat has a tune within its exposed controls that passes, and seeded transfer cases are tested
across several attempts.

## Expedition rules

Storm clock 18 h. Each leg offers three routes (long/safe 5 h, standard 3 h, short/demanding 2 h), each
with its contract, controls and exact cost on success and on failure (cost + penalty) shown before you
commit. Five vials win immediately — a fifth delivery that spends the last hour still counts. Leftover
hours become optional rescues; the win is kept. Retuning is unlimited; the first completed flight of a
committed leg decides it. Every offered route has been checked in the simulator to have a passing tune
using only its listed controls. Early legs draw on chapters 1–4, later ones on 5–8. Seeds are shown and
reproducible.

## Final exam — defend your design

A cliff winch (torque-driven drum, motor lag, relay dead time), published limits and uncertainty ranges.
Assemble the controller update from blocks and match a reference torque trace; spend up to three
identification tests on a hidden test unit; freeze a design with a rationale; predict; fly five unseen
seeded cases; mark a failure cause on a trace; revise (checked on fresh cases too); answer an infeasible
request by demonstrating the torque limit and proposing a feasible deadline; correct a trainee's wrong
explanation with flight evidence.

## Blind playtest script (not yet run)

No human players have been observed. Automated checks show the game is playable and its grading is
consistent; they say nothing about whether people learn. To find out:

1. Recruit 3–5 people with no control background and 2 with some. No briefing beyond "it's a game
   about flying a drone".
2. Before: ask them to sketch what happens when a drone set to "push harder the farther it is from the
   target" climbs to a target. Ask what would fix an overshoot.
3. Watch silently for 30 minutes from a fresh save. Note: time to first action; where they hesitate
   more than 10 s; hints and worked answers opened; retries per mission; anything misread on the canvas.
4. After: repeat the sketch question; then give an unseen case (e.g. a heavier drone with a steady
   downdraft) and ask them to predict the P-only offset and how to remove it.
5. Score before/after predictions blind to condition. Record which chapter each person reached and the
   questions they asked.

## Known limitations

- Learning has not been measured with people (see above).
- The FOPDT/SIMC chapter and the analysis tab use linear small-signal models; limits and the floor are
  ignored there, and each screen says so.
- Some transfer cases (chapters 6, 10, 11, 12) are numeric or decision questions computed from fresh
  simulations rather than new flights.
- Visual polish is uneven in places (dense keeper card on phones; tall floor rocks can hide the lower
  height ruler; at 200 % zoom the flight stage is short and the drone sprite overlaps ruler labels; the
  transport bar stays visible on report screens).
- The final exam's winch is new to Flight School, but the Lab has a winch preset, so a player who
  explored the Lab has met the plant family (not the exam's parameters or limits).
- Not checked here: real screen readers, real phone hardware, audio, frame rate on slow devices.
