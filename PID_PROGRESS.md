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
| 1 | Baseline and simulation | in progress |
| 2 | First playable journey | pending |
| 3 | Instruments and interaction | pending |
| 4 | Practical engineering (ch 5–8 + diagnostics) | pending |
| 5 | Advanced engineering (ch 9–12) | pending |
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

(entries appended per milestone)
