// Simulation contract checks: the reference experiment from the brief, determinism, branching,
// limits, anti-windup, derivative source, filtering and the linear analysis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fly, createSim, branch, benchmarkConfig } from '../src/sim/engine.js';
import * as M from '../src/sim/metrics.js';
import * as A from '../src/sim/analysis.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);
const bench = (ctrl, extra = {}) => fly(benchmarkConfig({ ctrl, ...extra }));
const firstArch = (log) => ({ peak: M.peak(log).y, hold: M.hold(log, 2, 0.1, 1, 3) });
const passesArch = (log) => { const a = firstArch(log); return a.peak < 2.2 && a.hold.ok; };

test('benchmark: P alone, Kp = 4 — first crossing ≈ 1.01 s at ≈ +2.63 m/s, peak ≈ 2.99 m', () => {
  const { log } = bench({ Kp: 4 });
  const c = M.crossing(log, 2);
  near(c.t, 1.01, 0.01, 'crossing time');
  near(c.v, 2.63, 0.02, 'crossing speed');
  near(M.peak(log).y, 2.99, 0.01, 'peak');
});

test('benchmark: Kd = 2 from launch — peak ≈ 2.02 m', () => {
  near(M.peak(bench({ Kp: 4, Kd: 2 }).log).y, 2.02, 0.01, 'peak');
});

test('first arch regression: Kd 1.75 / 2 / 2.25 pass; Kd 1 overshoots; Kd 3 too slow', () => {
  for (const Kd of [1.75, 2, 2.25]) assert.ok(passesArch(bench({ Kp: 4, Kd }).log), `Kd=${Kd} should pass`);
  const k1 = firstArch(bench({ Kp: 4, Kd: 1 }).log); assert.ok(k1.peak >= 2.2, 'Kd=1 should hit the arch');
  const k3 = firstArch(bench({ Kp: 4, Kd: 3 }).log); assert.ok(k3.peak < 2.2 && !k3.hold.ok, 'Kd=3 clears the arch but misses the deadline');
});

test('first arch grid (Kp 4, Brake 0..4 step 0.25) has at least two distinct passing tunes', () => {
  const pass = [];
  for (let i = 0; i <= 16; i++) { const Kd = i * 0.25; if (passesArch(bench({ Kp: 4, Kd }).log)) pass.push(Kd); }
  assert.ok(pass.length >= 2, `passing: ${pass}`);
});

test('steady load: P alone settles 0.50 m short; PID (4, 1, 2) reaches 2 m with I → 2 N', () => {
  const L = [{ type: 'load', F: 2 }];
  const p = bench({ Kp: 4 }, { disturbances: L, duration: 40 });
  near(p.log.at(-1).y, 1.5, 0.005, 'P-only equilibrium');
  const pid = bench({ Kp: 4, Kd: 2, Ki: 1 }, { disturbances: L, duration: 40 });
  near(pid.log.at(-1).y, 2, 0.005, 'PID final height');
  near(pid.log.at(-1).I, 2, 0.01, 'integral contribution');
  assert.ok(M.oscillation(pid.log, 2, { t0: 5 }).sustained === false);
});

test('stability benchmark: Routh 16.44, sampled 15.39, and the sim agrees at Kp 16', () => {
  const p = { m: 1, b: 1.2, tau: 0.08 };
  near(A.droneRouthKp(p), 16.44, 0.005, 'Routh bound');
  near(A.criticalKp('drone', p, { Kp: 1, Tf: 0.04 }), 16.44, 0.01, 'continuous critical Kp');
  near(A.criticalKp('drone', p, { Kp: 1, Tf: 0.04, h: 0.01 }, { discrete: true }), 15.39, 0.01, 'sampled critical Kp');
  // Tiny step: 0.05 m. Kp 15 decays, Kp 16 grows in the sampled sim (continuous theory says stable).
  const amp = (Kp) => {
    const { log } = fly(benchmarkConfig({ ctrl: { Kp }, duration: 60, extra: { target: { r0: 0.05 } } }));
    const e1 = log.filter((q) => q.t > 20 && q.t < 25).map((q) => Math.abs(q.y - 0.05));
    const e2 = log.filter((q) => q.t > 55).map((q) => Math.abs(q.y - 0.05));
    return { early: Math.max(...e1), late: Math.max(...e2) };
  };
  const a15 = amp(15), a16 = amp(16);
  assert.ok(a15.late < a15.early, `Kp 15 should decay: ${JSON.stringify(a15)}`);
  assert.ok(a16.late > a16.early, `Kp 16 should grow: ${JSON.stringify(a16)}`);
  assert.ok(A.spectralRadius(A.discretePoles('drone', p, { Kp: 16, h: 0.01 })) > 1);
  assert.ok(A.maxReal(A.continuousPoles('drone', p, { Kp: 16 })) < 0);
});

test('fixed-seed replay is bit-identical; a different seed changes the noise', () => {
  const cfg = benchmarkConfig({ ctrl: { Kp: 4, Kd: 2, Ki: 1 }, extra: { sensor: { noise: 0.02 }, weather: { gustRate: 1, gustF: 3, seed: 11 }, seed: 5 } });
  const a = fly(cfg).log, b = fly(cfg).log;
  assert.deepEqual(a, b);
  const c = fly({ ...cfg, seed: 6 }).log;
  assert.notDeepEqual(a.map((p) => p.ym), c.map((p) => p.ym));
});

test('no dependence on rendering rate: stepping in different frame chunks gives the same log', () => {
  const cfg = benchmarkConfig({ ctrl: { Kp: 4, Kd: 2, Ki: 1 }, extra: { sensor: { noise: 0.01 }, seed: 3 } });
  const whole = fly(cfg).log;
  for (const fps of [30, 60, 144, 7]) {
    const s = createSim(cfg);
    let acc = 0;
    while (!s.done) { acc += 1 / fps; const n = s.advance(acc); acc -= n * s.h; if (n === 0 && acc > 1) break; }
    assert.deepEqual(s.log, whole, `fps ${fps}`);
  }
});

test('stateful branching: snapshot/restore equals replay, and a branch keeps the past exactly', () => {
  const cfg = benchmarkConfig({ ctrl: { Kp: 4, Ki: 1 }, extra: { sensor: { noise: 0.02 }, weather: { gustRate: 2, gustF: 3, seed: 9 }, actuator: { delay: 0.02 }, seed: 8 } });
  const full = fly(cfg).log;
  const s = createSim(cfg);
  for (let i = 0; i < 150; i++) s.step();
  const snap = s.snapshot();
  s.runAll();
  s.restore(snap);
  s.runAll();
  assert.deepEqual(s.log, full, 'restore then continue reproduces the flight');
  const b = branch(cfg, [], 150, [{ type: 'param', path: 'ctrl.Kd', value: 2 }]);
  assert.deepEqual(b.log.slice(0, 150), full.slice(0, 150), 'history before the branch is identical');
  assert.notDeepEqual(b.log[160].u, full[160].u, 'after the branch the command differs');
  assert.equal(b.marks[0].t, 1.5);
  // same noise sequence after the branch point: the sensor noise component is identical
  const noiseA = full.slice(150).map((p) => p.ym - p.y), noiseB = b.log.slice(150).map((p) => p.ym - p.y);
  noiseA.forEach((n, i) => near(n, noiseB[i], 1e-12, 'noise'));
});

test('actuator limits: requested, limited and delivered thrust are logged separately', () => {
  const { log } = fly(benchmarkConfig({ ctrl: { Kp: 30 }, params: { uMax: 14 } }));
  const p0 = log[0];
  assert.ok(p0.uRaw > 14 && p0.u === 14 && p0.sat);
  assert.ok(log.every((p) => p.u <= 14 + 1e-12 && p.u >= 0));
  assert.ok(log.every((p) => p.F <= 14 + 1e-9), 'motor cannot deliver more than the limit');
});

test('anti-windup: same gains, conditional and back-calculation recover faster than none', () => {
  // Long climb into the thrust limit, then the target is lowered.
  const base = (aw) => fly({
    plant: 'drone', params: { uMax: 13 }, ctrl: { Kp: 4, Ki: 3, Kd: 2.5, aw, Kaw: 8 },
    target: { r0: 8, steps: [{ t: 6, r: 4 }] }, duration: 16,
  }).log;
  const res = {};
  for (const aw of ['none', 'conditional', 'backcalc']) {
    const log = base(aw);
    res[aw] = { over: M.peak(log, { t0: 0, t1: 6 }).y, Imax: M.maxIn(log, 'I', 0, 6).v, sat: M.satDuration(log),
      iae: M.iae(log, 6, 16), settle: M.settling(log, 4, 0.1, { t0: 6, window: 2 }) };
  }
  assert.ok(res.none.Imax > res.conditional.Imax + 3, `windup should store far more I: ${JSON.stringify(res)}`);
  assert.ok(res.none.Imax > res.backcalc.Imax + 3);
  assert.ok(res.none.over > res.backcalc.over + 0.2, 'windup overshoots the long climb');
  assert.ok(res.conditional.iae < res.none.iae && res.backcalc.iae < res.none.iae);
});

test('derivative source: derivative on error kicks at a target step; on measurement it does not', () => {
  const run = (dSource) => fly({ plant: 'drone', ctrl: { Kp: 4, Kd: 2, Tf: 0.01, dSource }, target: { r0: 0, steps: [{ t: 1, r: 1 }] }, duration: 3 }).log;
  const onErr = run('error'), onMeas = run('measurement');
  const kick = (log) => M.maxIn(log, 'D', 0.99, 1.02).v;
  assert.ok(kick(onErr) > 50, `error-derivative kick ${kick(onErr)}`);
  assert.ok(Math.abs(kick(onMeas)) < 1, `measurement-derivative ${kick(onMeas)}`);
  assert.ok(M.maxIn(onErr, 'uRaw', 0.99, 1.02).v > 20 && M.maxIn(onMeas, 'uRaw', 0.99, 1.02).v < 20);
});

test('sensor filtering: a longer Tf reduces D-term noise for the same flight', () => {
  const run = (Tf) => fly({ plant: 'drone', ctrl: { Kp: 4, Kd: 2, Tf }, target: { r0: 2 }, sensor: { noise: 0.01 }, seed: 4, duration: 6 }).log;
  const r0 = M.roughness(run(0), 'D', 3), r1 = M.roughness(run(0.04), 'D', 3), r2 = M.roughness(run(0.15), 'D', 3);
  assert.ok(r0 > r1 && r1 > r2, `${r0} > ${r1} > ${r2}`);
  // Tf = 0 → D noise ≈ Kd·σ·√2/h ≈ 2·0.01·1.41/0.01 ≈ 2.8 N rms per sample (differences of differences)
  assert.ok(r0 > 2);
});

test('storm spectrum: simulated disturbance amplitude matches |Gd·S| from the analysis', () => {
  const p = { m: 1, b: 1.2, tau: 0.08 }, ctrl = { Kp: 6, Ki: 2, Kd: 2.5, Tf: 0.04, h: 0.01 };
  for (const f of [0.1, 0.5, 2]) {
    const w = 2 * Math.PI * f;
    const pred = 2 * A.C.abs(A.loopAt('drone', p, ctrl, w, 0, { sampled: true }).Yd);
    const cont = 2 * A.C.abs(A.loopAt('drone', p, ctrl, w).Yd);
    near(cont, pred, 0.05 * pred, 'continuous model is close but ignores sampling');
    const dur = Math.max(30, 12 / f);
    const { log } = fly({ plant: 'drone', params: p, ctrl, target: { r0: 0 }, disturbances: [{ type: 'sine', A: 2, f }], duration: dur });
    const meas = M.sineAmplitude(log, f, dur * 0.5);
    near(meas, pred, Math.max(0.005 * pred, 0.0005), `f=${f} Hz amplitude`);
  }
});

test('identification: FOPDT fit of the medicine case and SIMC PI give a stable, sensible loop', () => {
  const cfg = { plant: 'thermal', ctrl: { mode: 'manual', manualDelta: 10, h: 0.5 }, target: { r0: 0 }, sensor: { delay: 3 }, duration: 300, physicsDt: 0.01, init: { y: -1, T1: 3 } };
  const s = createSim(cfg, [{ type: 'manual', delta: 30, k: 40 }]); // step 10 W → 30 W at t = 20 s
  // starts in equilibrium at 10 W: T2 = Ta + 10·R2a = −1 °C, T1 = T2 + 10·R12 = 3 °C
  s.runAll();
  const fit = A.fitFOPDT(s.log, { tStep: 20, du: 20, key: 'ym' });
  assert.ok(fit, 'fit found');
  near(fit.K, 0.5, 0.03, 'static gain K (°C/W)');
  assert.ok(fit.tau > 15 && fit.tau < 45, `tau ${fit.tau}`);
  assert.ok(fit.theta > 3 && fit.theta < 15, `theta ${fit.theta}`);
  const t = A.simcPI(fit);
  near(t.Kc, fit.tau / (fit.K * 2 * fit.theta), 1e-9, 'SIMC Kc with τc = θ');
  const cl = fly({ plant: 'thermal', ctrl: { Kp: t.Kp, Ki: t.Ki, h: 0.5, hoverBias: 0 }, target: { r0: 6 }, sensor: { delay: 3 }, duration: 400, physicsDt: 0.01, init: { y: -6 } });
  near(cl.log.at(-1).y, 6, 0.05, 'reaches 6 °C');
  assert.ok(M.overshoot(cl.log, -6, 6) < 25, `overshoot ${M.overshoot(cl.log, -6, 6)}`);
});

test('analysis transfer function matches the brief: G(s) = 1/[(τs+1)(ms²+bs)]', () => {
  const a = A.plantTF('drone', { m: 1, b: 1.2, tau: 0.08 }).G, b = A.droneTF({ m: 1, b: 1.2, tau: 0.08 });
  const lead = (p) => p.at(-1);
  for (const w of [0.3, 2, 9]) {
    const ga = A.tf.evalS(a, w), gb = A.tf.evalS(b, w);
    near(A.C.abs(ga), A.C.abs(gb), 1e-9 * A.C.abs(gb), 'magnitude'); near(A.C.arg(ga), A.C.arg(gb), 1e-9, 'phase');
  }
  void lead;
});

test('numerical convergence: halving the physics step changes the benchmark peak by < 1e-5 m', () => {
  const a = M.peak(fly({ ...benchmarkConfig({ ctrl: { Kp: 4 } }), physicsDt: 0.001 }).log).y;
  const b = M.peak(fly({ ...benchmarkConfig({ ctrl: { Kp: 4 } }), physicsDt: 0.0005 }).log).y;
  near(a, b, 1e-5, 'peak convergence');
});
