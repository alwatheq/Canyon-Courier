# Canyon Courier: game design (the Workshop redesign)

## The core loop

You don't read about PID and then tune three sliders. You **build the controller from blocks**,
fly it, watch it fail on a test case, and fix the design. The controller is a short program of rows,
run top to bottom every 0.01 s:

```
r · target      y · height      w · hover thrust        (sources, with live values)
a = − r y                         −0.48
b = × a 6                         −2.89
d = d/dt y                        −1.20
f = × d −3                         3.60
c = + w b f                       10.52
motor ← c        blocks: 4 (par 4)
```

Each level gives you a few block types, two or three **test cases**, and a **contract** (hold ±0.1 m for
1 s by 3 s, don't touch the arch at 2.2 m). One design has to pass every case. The case on screen is
graded from the flight you watched; the others are flown headlessly with the same design. A failed case
has a "Watch" button that flies it.

The loop is: guess → build → fly → see the exact moment it failed (scope cursor, the value of every row
at that sample) → change one thing → fly again, with the previous flight as a ghost.

## Levels (built: W1–W4)

| Level | What you do | What you discover |
|---|---|---|
| **W1 By hand** · Hands without eyes | Fly into the light with ▲ ▼. Then your exact inputs are replayed with one gust, next to a ghost of the same inputs without it. | A fixed plan fails on anything it did not expect. You need something that **measures**. |
| **W2 Wires** · The eye | Row `a` subtracts the height from itself. Rewire it. | Error `e = r − y`. Wiring it `y − r` flips the sign: the drone runs away in one case and sits on the pad in the other. |
| **W2 Wires** · Weight | The error is wired, `u = 2e`, and the drone won't lift off. You get one `add` block. | It needs `w + k·e`: hover thrust carries the weight, the error corrects. Named afterwards: **P**. |
| **W3 Brake** · Speedometer | No speed sensor. Build a row that equals the true speed from "previous value", subtract and multiply blocks. | `(y − y_prev) × 100` is the speed. Named afterwards: the **slope** (derivative). Unlocks the ready-made slope block. |
| **W3 Brake** · The arch | More gain arrives sooner, then hits the arch. Pass a climb under an arch and a descent above a floor. | Subtract `k·slope`: a **brake**. Named afterwards: **D**. |
| **W4 Memory** · The parcel | Predict where the drone settles with a 0.3 kg parcel (checked against the flight). Then build `s = s_prev + 0.01·e` from previous value, add and multiply, and add it in. | A steady error stays until something **remembers** it. Named afterwards: **I**. Unlocks the memory block. |
| **W4 Memory** · Unknown parcels | Three parcels of unknown weight, one with a gust. One design for all three. | Integral action works without knowing the load. |

After W4 the player has built PID themselves. The existing book chapters follow (forms, windup,
noise, models, tuning rules, architectures), now read as "why the thing you built behaves this way".

## Why this is fun (and which game each idea comes from)

| Mechanic | Taken from | Why it helps learning |
|---|---|---|
| Build the controller from blocks; P, D and I are named only after you have built them | Turing Complete, Human Resource Machine | You own the idea before it has a name. The formula becomes a description of your machine. |
| Several test cases per level, one design for all | Infinifactory, SpaceChem | A tune that works once may fail elsewhere. Prevents slider-wiggling to a lucky pass. |
| Separate records: fewest blocks, fastest settle, least overshoot | Opus Magnum | After passing there is still a reason to improve, and the axes are real engineering trade-offs. |
| Prebuilt wrong design to repair (`a = y − y`; sign flip) | Baba Is You, TIS-100 | Breaking the rule is how you learn what the rule does. |
| Your hand inputs replayed with a gust | Autonauts | Shows why open loop fails using the player's own successful flight, not a lecture. |
| Ghost of the previous flight, scope cursor shows every block's value at that instant | Poly Bridge replays, Factorio graphs | Cause and effect at a specific moment, not "it overshot somehow". |
| One small room per new block, then combine with earlier ones | Portal | Each concept gets its own level before it is mixed with others. |
| Arriving with too much speed misses | Portal (momentum) | The motivation for D is felt before it is explained. |

Text per level is one or two short sentences. The formula appears once, in the level outro, after you built it.

## The drone and the sound

- The drone is a 3D quadcopter (four arms, motors, spinning rotors, landing skids) rendered with
  three.js into the 2D canyon, with a small cosmetic tilt (the simulated drone moves only vertically). If WebGL is unavailable it falls back to the
  2D sprite. It is a procedural model, not a scan of a real product.
- The sound is synthesized from rotor physics, not a recording: four rotors whose speed follows the
  thrust the simulator commands (rpm ∝ √thrust), blade-pass tone and harmonics, slight detuning between
  rotors (the beating real quadcopters have), broadband prop-wash noise and a motor whine. It reacts to
  the controller in real time, which a looped recording could not. No recording was used because none
  with a verifiable licence could be fetched here; a licensed recording could replace the synth later.

## Planned worlds (not built yet)

| World | Mechanic | Concept |
|---|---|---|
| W5 Limits | Motor slots visibly fill up; a long climb with a big error | Saturation, windup, clamping the memory block |
| W6 Rain | Noisy sensor you can hear in the motor; a filter block | Noise, D on measurement, low-pass filtering |
| W7 Time | Step one controller cycle by hand, with numbers; add a delay block | Sampling, delay, why delay limits gain |
| W8 Models | Fit a model from a step test; tuning recipes as unlockable "macros" (ZN, λ, κ–τ); repair jobs | Identification and tuning rules |
| W9 Detective | Given a recorded flight, find the fault (sticky valve, biased sensor, too much gain) | Diagnosis |
| W10 Architectures | Loop inside a loop; feedforward; override; two coupled tanks | Cascade, feedforward, selectors, interaction |
| Finale | Expedition and exam, with an optional code bench | Independent performance |

The book-based theory chapters stay as an optional codex; nothing was deleted.

## What is honest to say about this design

- No one has played it. Whether this is more fun or teaches better than the slider version is a
  hypothesis; the playtest script in the README is how to check it.
- Each level is proven solvable by test (`tests/content.test.mjs`: the starting blocks fail at least one
  case and a reference design passes every case), not proven to be learnable.
- The unlocked "slope" and "memory" blocks are built-in equivalents of what the player built, not the
  player's exact rows.
