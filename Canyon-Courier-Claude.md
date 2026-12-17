# Canyon Courier | Claude Code master prompt

## Start here if you are launching the task

This file is the complete assignment. Give Claude Code access to the game repository and this file. No earlier chat, second prompt file or design summary is needed.

**For a cloud run** put `Canyon-Courier-Claude.md` in the repository root on a working branch and push that branch so the cloud session can read it. In [Claude Code on the web](https://claude.ai/code), select that repository and branch. Choose **Auto** under **+ → Permission mode** if available. A cloud session can keep working with your laptop closed. Confirm it can see both the brief and the game files before stepping away.

**For a local run** place this file in the project root, open a terminal there and start `claude --permission-mode auto` in a trusted checkout. Keep the computer awake and the session open. Use an isolated working branch. Check that the project does not expose unnecessary credentials.

**Paste this one line in Claude Code to launch or resume the assignment.** If your interface does not support `/goal`, send the text after `/goal` as an ordinary task. Check that work starts. A regular prompt has no separate goal evaluator.

```text
/goal Read Canyon-Courier-Claude.md in full and implement it in this repository. Resume from PID_PROGRESS.md if present. Finish when all 12 chapters, Lab, Expedition and the final exam are playable, the acceptance checks in the file pass, and you have shown the verification results and launch instructions. Keep working through fixes and retests. Preserve existing work and stay on a working branch.
```

**After an interruption** reopen the same session or working branch. Check `/goal` for an active goal. If it is inactive, paste the same line again. If it is active but waiting, address any reported cause and ask Claude to continue from the first unfinished checkpoint. Use `/goal clear` to remove the goal early.

A goal can pause or end because of usage limits, missing permissions, authentication, an error or a judgment that it cannot be completed. The Markdown file cannot start a new session on its own. Review the resulting branch before merging. See Anthropic’s [goal guide](https://code.claude.com/docs/en/goal) and [cloud quickstart](https://code.claude.com/docs/en/web-quickstart).

---

## Claude, begin implementation here

This is a development task. Read the entire file before making changes. Work through implementation, gameplay testing, visual inspection, corrections and final verification in this session. The launch example above is for the operator. Do not start another Claude process or create a recurring task.

I want to learn PID control from zero through graduate-level control engineering. Help me build intuition, mathematical understanding, practical tuning skills and engineering judgment. For each concept, help me answer four questions.

1. What changed in the system?
2. Why did the response change?
3. Which experiment would distinguish competing explanations?
4. When would my proposed fix fail?

Act as a control engineering professor, educational game designer, art director, simulation specialist and senior software engineer. You have creative freedom over visuals, gameplay, controls, architecture and technology. Introduce complexity gradually. Keep the advanced engineering rigorous even when the interface is simple.

## How to work while I am away

- Inspect repository guidance, version control status, the existing game and current tests. Record any pre-existing failures. Preserve unrelated changes. If the game lives in a subdirectory, work there. If the checkout is genuinely empty and contains only this brief, use the game description below to build a standalone browser version.
- Make ordinary reversible design and engineering decisions yourself. Choose workable defaults, document material assumptions and proceed. Do not wait for my approval between milestones. A plan, prototype, successful build or polished first chapter is an intermediate result.
- Use the session’s dedicated working branch or an isolated local branch. Keep changes scoped to this project. Cloud sessions may save the result to their own task branch in the same repository. Do not push to the default branch, merge, deploy, publish, spend money, change account permissions, disable safeguards or overwrite someone else’s work.
- Maintain a concise `PID_PROGRESS.md` in the project. At the start, list the milestones and acceptance checks near the end of this file. After each milestone record what works, relevant files, commands and results, unresolved issues and the next concrete action. Keep the game runnable between milestones. A checkpoint is a recovery aid. Continue immediately.
- If a test fails, reproduce the problem, repair it and rerun the affected tests. If an approach fails repeatedly, change the approach. Prefer available dependencies and local assets if a service is unavailable. If a specific step needs my input, record that blocker and complete all independent work first.
- After context compression or a restart, read this assignment and the progress file, inspect the actual changes, rerun the most relevant check and resume from the first unfinished item. Verify any inherited claim before relying on it.
- Conclude when the acceptance checks below are satisfied or no further authorized work can advance the project. Be candid about anything still blocked. Never fabricate measurements, playtests, screenshots, pass counts or claims of learning.

## Game identity and intended outcome

The existing concept is a single-player browser game. The player tunes an altitude controller to deliver medicine through a canyon. The original design combines a one-dimensional drone, drag, motor lag, a thrust limit, gusts, steady downdrafts, sensor noise, low arches, changing payloads and a post-flight scope. It has a short flight school and eight-leg seasonal challenges. Inspect what the repository actually contains. Preserve its best ideas and evolve the rest.

Keep Kestrel, the medicine deliveries, the lantern keeper and the storm canyon. Keep useful work from Game-Anything and the existing simulation. You can change the stack if it materially improves the result. Preserve a straightforward local launch and existing saves where feasible. Treat earlier summaries and bot scores as leads to check against the actual code.

**The sole design goal is deep, transferable understanding of PID control.** Someone who has never heard of feedback should enjoy the first minute. By the end, that person should be able to predict, calculate, implement, tune, diagnose, defend and teach a controller for an unfamiliar system. Every mechanic must help the player make or test an engineering decision.

## Build this moment first

Start at dawn on a training pad. Kestrel is hovering below a lit delivery window. Put one instruction in the world. “Lift the vial into the light. Let go when you think it will stop.”

1. Give the player a spring-centered thrust control. Releasing it returns to hover thrust. The drone keeps moving. Allow immediate, consequence-free retries. Show a direction arrow and a short trail. No formulas, gains, storm clock or inventory yet.
2. Ask “What should the autopilot look at?” Let the player move the target and see the signed gap grow, shrink and reverse. Turn on an autopilot with a single control, **Push (P)**. Compare a gentle climb with a stronger one.
3. On a brisk climb, freeze at the first target crossing. The gap is almost zero and the drone is still rising. Ask “What happens next?” Offer stop, keep rising or fall. Resume to reveal the result. Let the player point to the speed arrow that explains it.
4. Unlock **Brake (D)**. Replay the same climb with only D changed. Show a faint ghost of the completed run. Give the player a low arch and a delivery deadline so that slowing everything down has a cost.
5. Introduce a sustained downdraft. When the drone settles short, ask “If the gap became zero, what would keep pushing against the wind?” Unlock **Memory (I)**. Let the player see a nonzero integral contribution holding the drone at the target. Remove the wind and see what that stored push does next.

Spread these beats across short missions. Aim for first interaction within 10 seconds. Teach P, then D, then I here because the player encounters momentum before persistent load. Offer a placement challenge and an unrestricted lab for experienced players.

Give the first arch a concrete contract. “Climb to 2 m. Stay below 2.20 m. Hold within 10 cm of the light for one full second by 3 s.” Use the benchmark at the end of this brief. For this challenge hold Kp at 4, keep I off and let the Brake control move in steps of 0.25 from 0 to 4. Mark the start of the successful hold on the replay. Ask the player to find two different tunes that pass and choose one for a fragile vial.

## Make every lesson an experiment

Use a repeatable cycle of prediction, flight, evidence, one change, comparison and transfer. Each mission has one new idea, a visible success condition and a reason to care. Introduce technical vocabulary after the player has seen the phenomenon.

- **Replay and branch.** Scrub a completed flight to any instant. Inspect the drone and instruments at the same timestamp. Restart from launch or branch from that instant with one change. Restore the physical state, controller memory, filter, delay history and disturbance sequence. Mark the change on the plot. Distinguish an in-flight switch from a fresh run.
- **Fair comparisons.** Keep the same initial state, target and weather for A/B tests. Show the original and revised traces on shared axes, with the changed parameter and measured differences. Offer fresh weather separately. Never reveal an unflown future or a predicted win marker in a challenge.
- **Three depths.** “Show me” animates the mechanism. “Show the numbers” works through the selected sample with values and units. “Derive it” builds the equations, assumptions and limits, then offers a problem the player can check. Keep these views linked to the flight.
- **A coach who uses evidence.** The keeper points to one moment and asks one useful question. For example, “The motor was at its limit for 1.8 s. During that time, what happened to I?” Compute the duration from the log. If several explanations fit, offer a test that separates them. Give hints in stages, with a worked solution on request.
- **Mastery.** Record prediction, successful control, explanation and transfer separately. A lucky landing earns the delivery. Demonstrating understanding earns mastery. Let learners select a trace segment and pair it with a causal explanation, or calculate a value with tolerance. Use deterministic grading and worked comparisons for open answers. Revisit missed concepts on new routes. Save progress and the learner’s best comparisons locally.

### Example of the three teaching depths

At the first crossing, freeze the film, the scope and the equation together. Use the actual selected sample. Here is the style to aim for.

- **Show me.** “The gap has nearly vanished. Look at the arrow. Kestrel is still climbing. What could slow it down before the window?”
- **Show the numbers.** Suppose the filtered upward speed is 2.6 m/s and Kd is 2 N·s/m. The D contribution is −5.2 N, which reduces the requested upward thrust. Make clear that this is one contribution to the command. The actual motor force still depends on the other terms, limits and motor lag.
- **Derive it.** Start from vertical force balance. Show why negative velocity feedback adds damping in the simplified ideal model. Restore the filter, lag and sampling one at a time. Ask which prediction still holds and have the learner test it.

After each depth, give the learner a new case. For example, show the same altitude with downward velocity and ask for the sign of D. Let them check their answer against the simulation. Use short, specific language throughout the interface.

## Build a curriculum with real experiments

Use several short missions where needed. Add a quick visual bridge for slope, area, units, exponentials, complex poles and logarithmic scales before each becomes necessary. Increase conceptual difficulty while keeping the controls familiar.

| Chapter | Playable problem | Evidence of understanding |
|---|---|---|
| 1. Hover school | Fly manually, then close the feedback loop. Change the target and separately apply a gust. | Identify reference, measurement, error, command and disturbance. Predict the sign of the correction. |
| 2. The narrow gate | Change P alone. Race a deadline and measure the first peak. | Distinguish rise time, overshoot, settling and sustained oscillation. Find a case where more P hurts. |
| 3. The missing brake | Compare two drones at the same altitude with different velocities. Add D. | Predict the sign of D on ascent and descent and explain the speed versus damping tradeoff. |
| 4. The heavy parcel | Apply an unknown steady force. Compare P, PI and PID. Shade signed error area. | Predict the residual gap, explain why I can stay nonzero at zero error and observe when excessive I hurts. |
| 5. The long climb | Hit a thrust limit, then lower the target. Try no protection, conditional integration and back-calculation. | Mark the saturation interval, identify windup and compare recovery with the same gains. |
| 6. Rain on the sensor | Compare a true gust with noisy readings. Switch derivative source, step the target and vary derivative filtering. | Separate derivative kick from noise amplification. Reduce chatter while preserving response. |
| 7. The delayed relay | Vary motor lag, pure transport delay, sample period and sensor resolution separately. | Compute one digital PID update by hand. Explain why a formerly stable tune oscillates. |
| 8. The scheduled pickup | Use a known payload estimate, then make it inaccurate. Compare feedforward, feedback, setpoint ramps and proportional setpoint weighting. | Improve tracking without sacrificing recovery from an unexpected load. Show what feedforward cannot correct. |
| 9. The field engineer | Identify a model from a step test on a temperature-controlled medicine case. Estimate gain, time constant and dead time. | Apply a documented SIMC/IMC tuning rule to a suitable model, convert its gain convention and compare with manual tuning on fresh data. |
| 10. The stability boundary | Return to the original drone. Derive its transfer function, close the loop and move poles with the gains. Compare continuous and sampled stability. | Predict a critical gain, test just below and above it, and explain a discrepancy. |
| 11. The storm spectrum | Inject sinusoidal disturbances at adjustable frequencies. Connect the time trace to Bode plots, bandwidth, gain and phase margins, sensitivity and complementary sensitivity. | Predict which disturbances get through. Defend a tradeoff between rejection, sensor noise and robustness. |
| 12. The chief engineer | Compare a single PID with an inner velocity loop and outer altitude loop. Try a payload-based gain schedule and a smooth manual-to-auto handover. | Justify the architecture, test transitions and find where a simpler controller is sufficient. |

**Diagnostic missions.** Give three flights the same symptom. Kestrel is low. In one, the controller needs a persistent correction. In another, the motor cannot supply the required force. In the third, the sensor reads too high. Let the player request a trusted height reading, inspect the limit and change the load. Reward the smallest experiment that distinguishes the causes. Include a digital controller repair puzzle where a missing sample-period factor becomes obvious when the update rate changes.

**Final exam — defend your design.** Give the player an unfamiliar system, such as a winch with different inertia and delay. Publish performance limits and uncertainty ranges. Allow a small number of identification tests, then freeze their design and run unseen, reproducible cases. Ask the learner to assemble the controller update from blocks or pseudocode and match its output to a reference trace. Require a prediction, a tuning rationale, a marked failure cause and a revision. Include one deliberately infeasible request where the correct answer is to demonstrate a physical limit and propose a feasible target. End with a teach-back challenge in which the player corrects a trainee’s plausible but wrong explanation using flight evidence.

## Make the canyon an instrument

Aim for a hand-illustrated side-view adventure with layered sandstone silhouettes, atmospheric depth, warm lanterns, a distinctive drone silhouette and a visibly suspended vial. Use parallax, rotor wash, cloth windsocks and short delivery animations. Give the keeper a few clear reactions. A safe handoff lights a window in the valley. Make the world change as villages receive medicine.

- Put the flight in the largest area. Anchor the target band, altitude scale, clearance and signed gap to the world. Keep the drone’s vertical motion faithful to the simulation. Horizontal travel represents mission time unless separately modeled.
- Show a gust through moving streamers. Show sensor noise through a jittering reading beside the actual drone. Let rotor sound follow delivered thrust. Make saturation visible as a pinned gauge with a second marker for requested thrust.
- Keep target, actual, measured and prior-run traces distinguishable by line style and label. Use signed, zero-centered P, I and D bars with consistent colors and symbols across controls, equations and plots. Label axes, units and events. Allow soloing a signal.
- Use a compact bottom control strip and an expandable scope. On phones use a thumb-friendly drawer, with the mission objective and flight visible. Reserve space for feedback and actions. Check small screens, zoom, keyboard focus, touch, color-vision accessibility, reduced motion and mute. No text over critical flight paths or overlapping panels.

## Controls and modes

- **Manual flight** uses holdable up/down keys or touch buttons for thrust above or below hover. **Autopilot** gives the player tuning authority. Make the active mode unmistakable.
- Offer sliders, large plus/minus buttons, editable numerical values with units, fine adjustment, undo and reset. Reveal only relevant controls. Keep the previous tune available. Label every action. Use a prominent Launch button.
- Space launches or pauses, R retries the same conditions, arrows adjust a focused gain, and Shift gives fine adjustment. Respect text fields and native controls. Provide touch equivalents, pause, single controller step, slow motion and fast replay.
- **Flight School** has free retries and no resource pressure. **Lab** lets players change plant, target, gains, weather, sample time and limits, inject events live, compare runs and export data. **Expedition** combines learned skills on seeded routes.
- In Expedition, deliver five vials for an immediate win. Offer remaining legs as optional rescues with the win secured. Resolve a successful fifth delivery before clock expiry on the same leg. Rebalance time and routes around that rule. Show the exact net cost of each route before commitment, including any failure penalty. Vary early legs within taught concepts. Remove wrench limits unless they create a meaningful control decision. Verify every scored route has a viable strategy.

## Simulation contract

Use one deterministic simulation for play, replay, charts, tests and grading. Separate physics steps, controller samples and rendering. Use consistent physical units and explicit initial conditions. Model vertical motion, drag, gravity or a documented hover equilibrium, motor lag, thrust limits, external forces and a separate sensor. Never grade from a specific gain combination.

For the default parallel controller, display the equation that actually runs. With target r, measured height yₘ, sample period h and integral contribution I in force units, a suitable implementation is

    e[k] = r[k] − yₘ[k]
    P[k] = Kp · e[k]
    v̂[k] = (Tf · v̂[k−1] + yₘ[k] − yₘ[k−1]) / (Tf + h)
    D[k] = −Kd · v̂[k]
    uRaw[k] = hoverBias + feedforward[k] + P[k] + I[k] + D[k]
    u[k] = clamp(uRaw[k], uMin, uMax)
    I[k+1] = I[k] + h · Ki · e[k]                         (unprotected)
    I[k+1] = I[k] + h · (Ki · e[k] + Kaw · (u[k] − uRaw[k])) (back-calculation)

Use one integral update at a time. Initialize the prior measurement sensibly. For conditional integration, block increments that drive saturation deeper and permit unwinding. Document reset, gain changes, disabled terms and bumpless transfer. Keep hover compensation separate from extra payload feedforward. Log requested, limited and delivered thrust separately.

Avoid false rules. P-only offset depends on the plant, bias and load. Integral action needs a stable loop and an achievable equilibrium to remove a constant offset. Derivative on measurement opposes measured motion and behaves differently from derivative on error during a target change. Show heat only as a defined model or explicitly labeled effort proxy. Diagnose from the trace.

Build advanced plots from the implemented feedback path. For unity feedback, form the loop transfer Lₒ from the plant and the controller acting on the measurement, including the derivative filter. Show S = 1/(1+Lₒ) and T = Lₒ/(1+Lₒ). With derivative on measurement or setpoint weighting, derive the reference response separately. Label the disturbance injection point. Give one worked calculation with units before asking the player to do another.

Define mission metrics visibly. Use only the relevant ones at first. Later include 10–90% rise time, overshoot, settling within a stated band for a stated observation window, signed final-window error, integrated absolute error, saturation duration and total command variation. Distinguish “never settled” from a measured settling time. Separate tracking tests from disturbance recovery tests.

## Reference experiment and regression checks

Use this reproducible benchmark as a dedicated lab preset, even if the main game uses different parameters. It connects the first visual puzzle to the advanced mathematics. All numbers below are checks for the simulator. Compute the actual flights.

    m · y″ = F − mg − b · y′ − L
    τ · F′ = u − F
    m = 1 kg, g = 9.81 m/s², b = 1.2 N·s/m, τ = 0.08 s
    F(0) = hoverBias = mg, u ∈ [0, 20] N
    y(0) = y′(0) = I(0) = v̂(0) = 0
    h = 0.01 s, Tf = 0.04 s, r steps from 0 to 2 m at t = 0
    No noise or delay. Hold u constant between samples. L is a downward force.

- With L = 0 and Kp = 4 N/m alone, expect the first crossing near 1.01 s at about +2.63 m/s and a peak near 2.99 m. With Kd = 2 N·s/m added from launch, expect a peak near 2.02 m. Allow small numerical tolerances. A 2.20 m arch makes the difference visible. As regression cases, Kd values of 1.75, 2 and 2.25 should all pass the first arch. Kd = 1 overshoots and Kd = 3 is too slow. Keep these answers out of the mission briefing.
- With L = 2 N from launch and P alone at the same gain, the equilibrium error is 2/4 = 0.50 m. Try Kp = 4, Kd = 2 and Ki = 1 N/(m·s) in the same conditions. Check that the stable loop approaches 2 m while I approaches 2 N.
- In the advanced lab, use the unsaturated, small-signal model around hover. Derive G(s) = 1/[(τs+1)(ms²+bs)]. With P alone, derive τm s³ + (m+τb)s² + bs + Kp = 0. The continuous stability interval is 0 < Kp < b(m+τb)/(τm) = 16.44 N/m. With exact zero-order hold at 10 ms and no added delay, the sampled upper boundary is about 15.39 N/m. Have the player investigate Kp = 16 using a tiny step. Check poles as well as traces. Label all linear approximations and their limits.

## Build and verify

Start by running the existing tests. Deliver the opening, comparison tools and reference experiment as a polished playable sequence first. Then extend the same mechanics through the curriculum, expedition and exam. Continue through implementation and verification. Avoid empty chapters, decorative graphs, hard-coded diagnoses and unearned mastery badges.

Check numerical convergence, frame-rate independence, replay determinism, branching state, P-only balance, windup recovery, derivative kick, noise filtering, scoring boundaries, seeded solvability, save/reload and desktop and phone layouts. Test whether a player can pass simply by repeating one preset. Distinguish automated performance from evidence that people learned. If no new players were observed, provide a short blind playtest script and identify that gap.

Use credible references for the in-game derivations and tuning rules. Useful starting points are [Åström and Murray, Feedback Systems, chapters 9–14](https://www.cds.caltech.edu/~murray/FBS/Second_Edition.html), [Skogestad on model reduction and tuning](https://skoge.folk.ntnu.no/publications/2003/tuningPID/finalpaper.pdf), [MathWorks on anti-windup](https://www.mathworks.com/help/simulink/slref/anti-windup-control-using-a-pid-controller.html) and [Control Guru on derivative action](https://controlguru.com/pid-control-and-derivative-on-measurement/).

Return the playable build or exact launch command, a short controls guide, a chapter-to-skill map, the tests actually run and any remaining gaps. If an execution limit interrupts work, preserve a runnable build and state precisely where to resume.

## Milestones to complete in order

| Milestone | Runnable result and inspection |
|---|---|
| 1. Baseline and simulation | Identify the current launch path. Demonstrate deterministic flights, logging and the reference preset with automated checks. |
| 2. First playable journey | Play from a fresh save through manual hover, P, D and I. Check the target crossing, the two-run comparison, the arch and the steady load. |
| 3. Instruments and interaction | Finish the visual design, accessible controls, live scope, branching replay, three explanation depths, save system and Lab. Inspect desktop and phone layouts. |
| 4. Practical engineering | Complete chapters 5–8 and the diagnostic cases. Check the difference between noisy measurements, real motion, persistent force and inadequate actuator authority. |
| 5. Advanced engineering | Complete chapters 9–12, including model identification, genuine computed plots, stability checks and architecture comparisons. |
| 6. Independent performance | Complete Expedition, the unfamiliar-system exam, teach-back and progress tracking. Test the win and loss boundaries and the feasibility challenge. |
| 7. Release review | Play through the connected experience, fix defects, rerun verification and provide a concise handoff. |

## Acceptance checks for the goal

Use this checklist in `PID_PROGRESS.md`. Connect each checked item to concrete evidence. Where practical, offer a single documented verification command. Never weaken a test, hide an error, remove a requirement or replace a simulation with a scripted success to get a passing result.

- [ ] **Launch.** Starting from the documented setup produces a playable game with a visible first action. A new player can enter the first flight, pause, retry, finish a mission and continue. Existing relevant tests and the new tests pass, with any unavoidable pre-existing failures separately identified.
- [ ] **Flight School.** All 12 chapters are reachable. Each has a runnable experiment, a learner decision, feedback based on actual data and a fresh transfer case. Include a chapter-by-chapter record of the mechanic and the check used to verify it. A row of unlocked titles, a quiz alone or a static chart cannot count as a chapter.
- [ ] **Controls and presentation.** Exercise keyboard, pointer and touch paths. Inspect the opening, active flight, failure, comparison, advanced scope and results on desktop and phone. Try 1440 × 900 and 390 × 844 as reference sizes. Check that the keeper, formulas, route labels and buttons do not obscure each other. Inspect rendered output and correct problems. Clearly flag any check the environment cannot perform.
- [ ] **Simulation.** Show measured versus expected values for the first arch, steady load and stability benchmarks. Verify fixed-seed replay, no dependence on rendering rate, stateful branching, actuator limits, anti-windup recovery, derivative source selection and sensor filtering. Exercise both passing and failing cases.
- [ ] **Lab and instruction.** Verify that changing one input changes the real simulation, the matching plots, the worked numerical sample and the diagnosis consistently. Check save/reload, trace comparison and export. Confirm that a lucky delivery alone does not award mastery.
- [ ] **Expedition.** Validate a fifth delivery on the final clock tick, early success, optional post-win rescues, visible route cost, varied initial legs and a genuine loss. Use reproducible scenarios and report which seeds were actually tested.
- [ ] **Final exam.** Demonstrate a passing design, a failed attempt with a meaningful diagnosis and a correctly identified infeasible specification. Include evidence that the exam tests an unfamiliar system.
- [ ] **Handoff.** Rerun checks after the last changes. Print the actual command results and a short acceptance summary in the conversation so the goal evaluator can see them. Include the branch used, how to launch, the controls, a 60-second walkthrough of the first lesson, where the advanced material lives and any remaining limitations. Leave the working tree and progress record consistent with that report.

Use the time available to finish and verify the requested game. When the checks are satisfied, give the handoff and stop. Do not invent extra work to keep the session busy.
