# Canyon Courier

A browser game, **in Arabic and English** (switchable), that teaches PID control from first principles to
professional practice. The learner is assumed to know only derivatives and integrals; everything else
(differential equations, exponentials, complex numbers, Laplace, frequency response, sampling) is built
on the way, with a searchable glossary and a math primer one click away. Every equation is typeset
with KaTeX (vendored, offline).

The curriculum follows the structure of Åström & Hägglund, *PID Controllers: Theory, Design, and
Tuning* (2nd ed., 1995): the PID controller, process models, design and tuning, automatic tuning and
diagnosis, and control paradigms. It is preceded by a foundations part. There are 23 chapters, 79 missions,
a Lab, an Expedition and a final exam. Book numbers that the game reproduces are pinned by regression
tests; where the book's printed number is wrong, the lesson says so and shows the corrected value.

No dependencies, no build step. Node ≥ 18 to serve and test.

## Launch

```bash
npm start
```

Open http://localhost:8080/ . (Any static server works; the game uses ES modules, so it must be served
over HTTP rather than opened as a file.) The original game this replaced is kept, unmodified, at
http://localhost:8080/legacy/ .

### Language

The game is in **Arabic (default) and English**. Switch with the **English / العربية** button at the right
end of the top bar; the choice is saved in the browser and the page reloads in the other language (and the
layout flips between right-to-left and left-to-right). A link can also force a language:
http://localhost:8080/?lang=en or `?lang=ar`. Progress is shared between the two languages.

For contributors: every user-facing string is written as `L('عربي', 'English')` (`src/i18n.js`);
`tests/i18n.test.mjs` fails if any fixed curriculum string is still Arabic in English mode, and
`npm run test:ui` checks every route and mission beat in English for leftover Arabic.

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

1. The map opens with **ابدأ الطيران ←** ("start flying") focused. Press Enter (or tap it).
2. **The Workshop** (design: `docs/DESIGN.md`). *By hand*: fly the drone into the light with ▲ ▼; then
   your exact inputs are replayed with one gust, beside a ghost of the same inputs without it.
3. *Wires*: the controller is a few rows of blocks. Rewire `a = y − y` into the error `r − y`, then find
   that the drone also needs hover thrust `w`: you have built P. Every level has test cases; one design
   must pass them all.
4. *Brake*: build a speedometer from "previous value" blocks (that is the derivative), then use it to
   brake under an arch: D. *Memory*: a parcel leaves an offset; build a running sum: I.
5. Then the book-based parts: foundations (open loop, on/off, time constant), hover school, and on.

## Where things are

- **Flight School**: the map, grouped into seven parts (الأبواب): the Workshop first, then six parts after the book.
- **Glossary** (`#glossary`, «المسرد» in the top bar): Arabic term, English term, symbol, plain
  definition, link to the primer topic. Searchable.
- **Math primer** (`#primer`, «تمهيد رياضي»): calculus refresher, differential equations, the
  exponential, second-order systems, sinusoids, complex numbers, Laplace, transfer functions, poles,
  frequency response, sampling; each with a worked plot. Deep links: `#primer/<topic>`.
- **Lab** (`#lab`): every plant (drone, heated case, cliff winch, process `K e^{-sL}/(1+sT)^n`), all
  gains, weather, sample time, limits, live events, A/B comparison, CSV/JSON export, analysis tab.
- **Expedition** (`#expedition`) and **Final exam** (`#exam`): linked from the map.
- Code: `src/sim/` (one deterministic simulator, metrics, analysis), `src/game/` (content, grading,
  Expedition and exam rules), `src/ui/` (canyon, scope, controls, screens, `reference.js` for the
  glossary and primer), `tests/`, `tools/`. Rich text: `$…$` inline math, `$$…$$` display, `**bold**`.

## Chapter-to-skill map

Chapters are numbered in play order. "Book" is the chapter of Åström & Hägglund (1995) the part draws on.

| # | Chapter | Skill | Verified by |
|---|---|---|---|
| | **The Workshop** (build the controller from blocks) | | |
| W1–W4 | بيدك، الأسلاك، الكابح، الذاكرة | Why feedback; error; hover bias (P); derivative from two readings (D); running sum (I) | starting blocks fail a case and a reference design passes every case (content test); browser check wires a block and passes |
| | **Part 1: foundations** | | |
| 1 | قبل الإقلاع: ما التحكم؟ | Open vs closed loop, on/off control and hysteresis, first-order step (K, T, Euler step) | open-loop power flight; hysteresis switch-count contract; K and T63 read from the trace |
| 2 | مدرسة التحويم | Newton's law as an ODE, exponential decay, error, sign of a correction, first P | manual hold in the band; gap-sign exploration; first P flights compared |
| | **Part 2: the PID controller** (book ch. 3) | | |
| 3 | البوابة الضيقة | Rise, overshoot, settling, damping ratio from the characteristic equation | predictions checked against flights; peak measured on the scope |
| 4 | الكابح المفقود | Derivative action, speed vs damping | first-arch contract in the real sim; ghost A/B |
| 5 | الطرد الثقيل | P offset, integral action, Routh bound on Ki | offset predicted and measured; I read from the log; Ki bound checked |
| 6 | صيغ المتحكم | Ideal/series/parallel forms and conversion, derivative filter, setpoint weights b and c | form conversion numerics; filter ripple vs IAE flight; weight flight |
| 7 | الصعود الطويل | Saturation, windup, conditional integration, back-calculation | windup recovery contract; seeded transfer |
| 8 | مطرٌ على الحساس | Noise, derivative kick, D on measurement, filtering | kick predictions; thrust-jitter limit |
| 9 | المرحِّل المتأخر | Lag, delay, sample period, a hand-computed digital update | hand update vs logged u; repair flight |
| | **Part 3: process models** (book ch. 2) | | |
| 10 | مهندس الميدان | Step-test FOPDT identification, SIMC, validation on fresh data | K, τ, θ from your step test; night flight |
| 11 | قراءة استجابة الخطوة | Tangent method, area method (A0, A1, T_ar), normalized dead time τ | areas computed from the trace by the trapezoid rule; book Ex. 2.7 reproduced |
| 12 | حدّ الاستقرار | Transfer function, poles, critical gain, sampled boundary | Routh prediction; bracket flights |
| 13 | المرحِّل يجد الحد | Ultimate gain and period, relay experiment, describing function, hysteresis | K_u = 8 on 1/(s+1)^3 exactly; relay estimate within 5 % |
| | **Part 4: design and tuning** (book ch. 4–5) | | |
| 14 | طيف العاصفة | Bode, bandwidth, margins, S and T | sine-gust amplitudes; tradeoff flight; margin numeric |
| 15 | طريقة زيغلر ونيكولز | Specs (IAE, IE, Ms), ZN step and frequency methods and why they are too aggressive | book Ex. 4.1 tuning reproduced; Ms measured; transfer fly to 1.5 ≤ Ms ≤ 1.8 |
| 16 | ضبط لامدا | Direct synthesis, λ-PI, pole cancellation and when it fails (Haalman) | IE = Kp(L+λT) measured within 0.5 %; load-tail comparison |
| 17 | κ وτ وجداول الضبط | κ–τ classification, Kappa-Tau tables, choosing a rule | Table 5.2 / Ex. 5.2–5.3 numbers reproduced; per-process rule contract |
| | **Part 5: automatic tuning and diagnosis** (book ch. 6) | | |
| 18 | الضبط بضغطة زر | Relay auto-tuning, noise, step-based pre-tune, commissioning, loop diagnosis (stiction) | relay tune flight; diagnosis from a trace |
| 19 | دفتر الحالات: العوسق منخفض | Persistent force vs actuator limit vs sensor bias | separating experiment simulated on every case |
| | **Part 6: control paradigms** (book ch. 7) | | |
| 20 | حمولةٌ في موعدها | Feedforward, ramps, setpoint weighting | pickup flight with ff; superposition prediction |
| 21 | كبير المهندسين | Cascade, gain schedule, bumpless transfer | cascade contract; three-payload schedule test |
| 22 | متحكمان ومسخّن واحد | Selector/override control, windup with selectors, split range | limit contract on the heated case; tracking vs no tracking |
| 23 | حلقتان تتدافعان | Interacting loops, relative gain array, pairing, Rosenbrock's process | RGA computed and checked on 2×2 flights |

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

- Learning has not been measured with people (see above). No Arabic-speaking player has read the text;
  the language was checked against the project's Arabic style rules and by rendering, not by a native
  reviewer. The English is a translation of the Arabic (reusing the earlier English where it matched),
  checked by script and in the browser, not by a human editor.
- The canyon is 2D; only the drone is a 3D model (three.js, vendored, procedural; falls back to the 2D
  sprite without WebGL). The rotor sound is synthesized from rotor physics, not a recording.
- Only Workshop worlds W1–W4 are built; W5–W10 are planned in `docs/DESIGN.md`. The Workshop's unlocked
  "slope" and "memory" blocks are built-in equivalents of what the player built, not their exact rows.
- The book's PPI controller is taught in theory only; flights use the λ-PI form. Derivative is ideal
  (Tf = 0) in the design chapters so numbers match the book; those processes are noise-free.
- Split-range behaviour in the override chapter is computed, not simulated as two actuators. The RGA
  missions draw their 2×2 plots on the lesson card rather than the canyon.
- Changing a tuning-rule slider (Ti, Td, λ, rule) mid-flight takes effect at the next launch.
- Display equations were checked not to overflow a 350 px lesson panel; this covers fixed text only,
  not text generated at run time.
- The FOPDT/SIMC chapter and the analysis tab use linear small-signal models; limits and the floor are
  ignored there, and each screen says so.
- Some transfer cases are numeric or decision questions computed from fresh simulations rather than new
  flights.
- Visual polish is uneven in places (canvas labels overlap on phones; tall floor rocks can hide the
  lower height ruler; at 200 % zoom the flight stage is short).
- Not checked here: real screen readers, real phone hardware, audio, frame rate on slow devices.
