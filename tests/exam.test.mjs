// Final exam: unfamiliar plant, passing and failing designs, diagnosis, infeasible request,
// block assembly and teach-back — all against the real simulation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../src/game/exam.js';
import { CHAPTERS } from '../src/game/content/index.js';
import { margins } from '../src/sim/analysis.js';
import { fly } from '../src/sim/engine.js';

const SEEDS = Array.from({ length: 10 }, (_, a) => X.examSeed(a));

test('the exam plant is unfamiliar: no Flight School mission flies the winch', () => {
  const plants = new Set();
  const scan = (o) => { if (!o || typeof o !== 'object') return; if (typeof o.plant === 'string') plants.add(o.plant); for (const v of Object.values(o)) if (typeof v === 'object') scan(v); };
  for (const ch of CHAPTERS) for (const m of ch.missions) for (const b of m.beats) { try { const s = b.spec?.setup; const ctx = { vars: m.vars ? m.vars({ next: () => 0.5, int: (a) => a, pick: (x) => x[0] }) : {}, runs: [], picks: {}, store: {}, flags: {} }; scan(typeof s === 'function' ? s(ctx) : s); } catch { /* setups needing flight context */ } }
  assert.ok(!plants.has('winch'), `chapters use: ${[...plants].join(', ')}`);
  const c = X.caseCfg(X.REFERENCE_DESIGN, X.NOMINAL_CASE);
  assert.equal(c.plant, 'winch'); assert.equal(c.params.uMax, 8); assert.ok(c.actuator.delay > 0);
});

test('test unit and unseen cases are reproducible and inside the published ranges', () => {
  for (const seed of SEEDS) {
    assert.deepEqual(X.unseenCases(seed), X.unseenCases(seed));
    assert.deepEqual(X.testUnit(seed), X.testUnit(seed));
    for (const k of [X.testUnit(seed), ...X.unseenCases(seed, 0), ...X.unseenCases(seed, 1)]) for (const [key, R] of Object.entries(X.RANGES)) assert.ok(k[key] >= R.lo && k[key] <= R.hi, `${k.id} ${key}=${k[key]}`);
    const u = X.unseenCases(seed);
    assert.ok(u[0].m <= 3.3 && u[1].m >= 5.7, 'light and heavy ends are both exercised');
  }
});

test('a passing design exists: the reference design meets every limit on all unseen cases (10 seeds, 3 rounds)', () => {
  for (const seed of SEEDS) for (const round of [0, 1, 2]) for (const r of X.evaluate(X.REFERENCE_DESIGN, X.unseenCases(seed, round))) assert.ok(r.grade.ok, `seed ${seed} ${r.kase.id}: ${r.grade.checks.filter((c) => !c.ok).map((c) => c.id)}`);
});

test('a failed attempt gets a meaningful diagnosis that the marking checks against the trace', () => {
  const seed = SEEDS[0];
  const res = X.evaluate(X.DESIGN_DEFAULT, X.unseenCases(seed));
  const bad = res.find((r) => !r.grade.ok);
  assert.ok(bad, 'the default design fails');
  const dx = X.diagnose(bad.run.log, X.DESIGN_DEFAULT);
  assert.ok(dx.length > 0);
  const top = dx[0];
  assert.equal(X.gradeFailureMark(bad.run.log, X.DESIGN_DEFAULT, top.id, top.seg).ok, true);
  assert.equal(X.gradeFailureMark(bad.run.log, X.DESIGN_DEFAULT, 'noise', top.seg).ok, false, 'sensor noise is not a cause here (no noise in the model)');
  assert.equal(X.gradeFailureMark(bad.run.log, X.DESIGN_DEFAULT, top.id, [7.9, 8.4]).ok, top.seg[1] > 7.9 && top.seg[0] < 8.4, 'a mark far from the failure is rejected');
  // Trainee design: plain error (b = 1) overshoots the light crate through the P step; b = 0.5 fixes it.
  const src = X.failureSource(X.REFERENCE_DESIGN, X.evaluate(X.REFERENCE_DESIGN, X.unseenCases(seed)), seed);
  assert.equal(src.source, 'trainee');
  assert.ok(!src.grade.ok);
  assert.ok(X.diagnose(src.run.log, src.design).some((d) => d.id === 'kick'));
  assert.ok(X.evaluate({ ...X.TRAINEE_DESIGN, bw: 0.5 }, [src.kase, ...X.unseenCases(seed)]).every((r) => r.grade.ok));
});

test('an aggressive no-protection design fails with windup or kick, never a made-up cause', () => {
  const d = { Kp: 14, Ki: 10, Kd: 2, Tf: 0.03, bw: 1, ramp: 0, aw: 'none', dSource: 'measurement' };
  const res = X.evaluate(d, X.unseenCases(SEEDS[1]));
  const fails = res.filter((r) => !r.grade.ok);
  assert.ok(fails.length > 0);
  for (const f of fails) for (const c of X.diagnose(f.run.log, d)) assert.ok(['windup', 'kick', 'ringing', 'offset', 'soft'].includes(c.id));
});

test('the infeasible request is physically impossible: even full torque from t = 0 arrives too late', () => {
  const { t, v } = X.fullTorqueReach();
  assert.ok(t > X.INFEASIBLE.deadline + 0.4, `full torque reaches 1.5 m at ${t}`);
  assert.ok(v > 1, 'and is still moving fast, so it must also brake');
  for (const Kp of [10, 30, 60]) {
    const run = X.runCase({ Kp, Ki: 0, Kd: Kp / 5, Tf: 0.03, bw: 1, ramp: 0, aw: 'conditional', dSource: 'measurement' }, X.INFEASIBLE.kase, { duration: 3 });
    const inside = run.log.filter((p) => p.t <= X.INFEASIBLE.deadline && Math.abs(p.y - 1.5) <= 0.05);
    assert.equal(inside.length, 0, `Kp ${Kp} cannot be inside ±5 cm by 0.8 s`);
  }
  assert.equal(X.gradeProposal(0.8).ok, false);
  assert.equal(X.gradeProposal(t).ok, false, 'arriving is not stopping');
  assert.equal(X.gradeProposal(1.25 * t).ok, true);
  assert.equal(X.gradeProposal(10).ok, false);
});

test('controller blocks: the correct program reproduces the real controller; each plausible mistake does not', () => {
  for (const seed of SEEDS.slice(0, 4)) {
    const ref = X.referenceTrace(seed);
    assert.ok(ref.u.some((u) => u >= X.U_MAX), 'the reference saturates, so windup protection matters');
    assert.equal(X.gradeProgram(X.BLOCK_SOLUTION, ref).ok, true);
    const swaps = { p: 'pe', icond: 'iall', d: 'dplus', vhat: 'vraw' };
    for (const [good, wrong] of Object.entries(swaps)) assert.equal(X.gradeProgram(X.BLOCK_SOLUTION.map((x) => (x === good ? wrong : x)), ref).ok, false, `${wrong} must not match`);
    assert.equal(X.gradeProgram(X.BLOCK_SOLUTION.map((x) => (x === 'icond' ? 'inoh' : x)), ref).ok, false);
    assert.equal(X.gradeProgram(['prev', ...X.BLOCK_SOLUTION.filter((x) => x !== 'prev')], ref).ok, false, 'updating ym_prev first kills the derivative');
    assert.equal(X.gradeProgram(['err', 'p', 'vhat', 'd', 'icond', 'sum', 'clamp', 'prev'], ref).ok, false, 'integrating before the sum uses I one sample early');
    assert.equal(X.gradeProgram(['vhat', 'd', 'err', 'p', 'sum', 'clamp', 'icond', 'prev'], ref).ok, true, 'another valid order also matches');
    assert.equal(X.gradeProgram([], ref).ok, false);
  }
  // The block stage's gains do not meet the limits (it must not leak a passing design).
  assert.ok(!X.evaluate(X.BLOCK_DESIGN, X.unseenCases(SEEDS[0])).every((r) => r.grade.ok));
});

test('rationale: statements are checked against the design; false rules never count', () => {
  const m = X.NOMINAL_CASE;
  assert.equal(X.gradeRationale(['iTrim', 'bw', 'aw'], X.REFERENCE_DESIGN, m).ok, true);
  assert.equal(X.gradeRationale(['iTrim', 'bw', 'fastKp'], X.REFERENCE_DESIGN, m).ok, false);
  assert.equal(X.gradeRationale(['iTrim', 'ramp'], X.REFERENCE_DESIGN, m).ok, false, 'no ramp in this design');
  assert.equal(X.gradeRationale(['iAny', 'tfh'], X.REFERENCE_DESIGN, m).ok, false);
});

test('margins of the winch loop are wrapped correctly (two integrators: PM is ~27°, not ~387°)', () => {
  const mg = X.designMargins(X.REFERENCE_DESIGN, X.NOMINAL_CASE);
  assert.ok(mg.pm > 15 && mg.pm < 45, `pm ${mg.pm}`);
  const pmDrone = margins('drone', { m: 1, b: 1.2, tau: 0.08, g: 9.81 }, { Kp: 8, Ki: 8, Kd: 3, Tf: 0.04, h: 0.01 }).pm;
  assert.ok(pmDrone > 0 && pmDrone < 90, `drone pm ${pmDrone}`);
});

test('identification tests read physically sensible numbers from the hidden unit', () => {
  for (const seed of SEEDS.slice(0, 5)) {
    const u = X.testUnit(seed);
    const p = X.idReadings('pulse', fly(X.ID_TESTS.pulse.cfg(u)).log);
    assert.ok(p.respond >= u.delay - 1e-9 && p.respond <= u.delay + 0.03, `respond ${p.respond} vs delay ${u.delay}`);
    const est = X.estimateFromStep(X.idReadings('step', fly(X.ID_TESTS.step.cfg(u)).log));
    assert.ok(Math.abs(est.m - u.m) < 0.8, `mass estimate ${est.m} vs ${u.m}`);
  }
});

test('teach-back: the trainee’s claim is false in the flights, and the evidence statements are computed from them', () => {
  for (const seed of SEEDS.slice(0, 5)) {
    const f = X.teachBackFacts(X.teachBackRuns(seed));
    assert.ok(f.dMax <= 0, 'D never pushed upward while climbing');
    assert.ok(f.peakB > f.peakA, 'halving Kd raised the peak');
    assert.equal(X.gradeTeachBack('brake', ['dneg', 'peaks'], f).ok, true);
    assert.equal(X.gradeTeachBack('right', ['dneg', 'peaks'], f).ok, false);
    assert.equal(X.gradeTeachBack('brake', ['dneg', 'kdless'], f).ok, false);
  }
});

test('verdict requires every part; a lucky design alone does not pass', () => {
  assert.equal(X.examVerdict({ designOk: true }).passed, false);
  assert.equal(X.examVerdict({ blocks: true, designOk: true, rationale: true, failure: true, revision: true, infeasible: true, teach: true }).passed, true);
});
