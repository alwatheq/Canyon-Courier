// Tests for the chapters «الضبط بضغطة زر», «متحكمان ومسخّن واحد» and «حلقتان تتدافعان»
// (src/game/content/book-auto.js): the simulator additions they need (override/selector structure,
// valve stiction, auxiliary output logging), every book number the lessons quote, and the custom 2×2
// beats that tests/content.test.mjs cannot play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fly } from '../src/sim/engine.js';
import { CTRL_DEFAULTS, createCtrlState, ctrlStep } from '../src/sim/controller.js';
import * as A from '../src/sim/analysis.js';
import * as M from '../src/sim/metrics.js';
import { createRng, hashSeed } from '../src/sim/rng.js';
import * as X from '../src/game/content/mimo.js';
import * as B from '../src/game/content/book-auto.js';
import { CHAPTERS } from '../src/game/content/index.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);
const proc = (params, ctrl, extra = {}) => ({ plant: 'process', params: { K: 1, T: 1, n: 3, uMin: -1e6, uMax: 1e6, ...params }, ctrl: { Kp: 0, Ki: 0, Kd: 0, Tf: 0, h: 0.01, hoverBias: 0, ...ctrl }, target: { r0: 0 }, init: { y: 0 }, duration: 30, seed: 1, ...extra });

// ---- simulator additions ----------------------------------------------------------------------------
test('sim: new keys are inert unless asked for (stiction 0, override keys without the override structure)', () => {
  const base = proc({ n: 2 }, { Kp: 1, Ki: 0.5 }, { target: { r0: 1 }, actuator: { delay: 0.3 }, disturbances: [{ type: 'load', t0: 10, F: 0.2 }] });
  const ref = fly(base);
  const same = fly({ ...base, ctrl: { ...base.ctrl, KpZ: 5, KiZ: 1, zSp: 0.1, selector: 'max', track: true }, actuator: { delay: 0.3, stiction: 0 } });
  assert.equal(JSON.stringify(same.log), JSON.stringify(ref.log));
  assert.ok(!('z' in ref.log[5]) && !('active' in ref.log[5]), 'no extra log fields by default');
  const th = { plant: 'thermal', params: { C1: 20, C2: 60, R12: 0.4, R2a: 0.5, Ta: -6, uMin: 0, uMax: 60 }, ctrl: { Kp: 10, Ki: 0.1, h: 0.5, hoverBias: 0 }, target: { r0: 15 }, init: { y: -6, T1: -6 }, duration: 200, physicsDt: 0.05 };
  const a = fly(th), b = fly({ ...th, meta: { logAux: true } });
  assert.deepEqual(a.log.map((p) => p.y), b.log.map((p) => p.y), 'logging the auxiliary output changes nothing else');
  assert.ok(b.log.every((p) => Number.isFinite(p.z)) && !('z' in a.log[0]));
  near(b.log[0].z, -6, 1e-12, 'z is T1 of the thermal plant');
});

test('controller: the override structure applies min/max of the two commands and reports which one leads', () => {
  const c = { ...CTRL_DEFAULTS, Kp: 2, Ki: 0, Kd: 0, Tf: 0, h: 0.1, hoverBias: 0, structure: 'override', KpZ: 3, zSp: 1 };
  for (const [sel, zm, expect] of [['min', 0.5, 'main'], ['min', 0.9, 'limit'], ['max', 0.9, 'main'], ['max', 0.5, 'limit']]) {
    const st = createCtrlState();
    const out = ctrlStep({ ...c, selector: sel }, st, 1, 0.5, 0, { uMin: -10, uMax: 10 }, zm);
    const v = 2 * 0.5, vz = 3 * (1 - zm);
    near(out.ov.uMain, v, 1e-12, 'main command'); near(out.ov.uLim, vz, 1e-12, 'limit command');
    near(out.uRaw, sel === 'min' ? Math.min(v, vz) : Math.max(v, vz), 1e-12, `${sel} selector`);
    assert.equal(out.ov.active, expect, `${sel}, z = ${zm}`);
  }
});

test('engine: init.Iz parks the limit controller; tracking pulls the deselected integrator to the applied command', () => {
  const parked = fly(B.ovCfg({ KpZ: 2, KiZ: 0.2 }));
  assert.equal(parked.log[0].active, 'main', 'the parked limit controller is not selected at t = 0');
  near(parked.log[0].Iz, 120, 1e-9, 'Iz starts at init.Iz');
  // before the wind the limit controller tracks u: dIz/dt = K_iz e_z + K_aw (u − v_z) = 0 leaves v_z − u = K_iz e_z / K_aw
  const p = M.at(parked.log, 250);
  near(p.uLim - p.u, (0.2 * (36 - p.z)) / 0.2, 0.05, 'tracking offset of the deselected controller');
  assert.equal(p.active, 'main');
});

test('override chapter: tracking keeps T1 under its limit and the case without overshoot; the naive wiring fails (numbers quoted in ov-limit/ov-windup)', () => {
  const alone = fly(B.ovCfg({ structure: 'pid' }));
  near(Math.max(...alone.log.map((q) => q.z)), 42.12, 0.05, 'T1 peak with the case controller alone');
  // steady state in the wind: T1 = T2 + R12 u with u = 42 + 25 = 67 W → 41.8 °C (lesson)
  near(M.at(alone.log, 549).z, 15 + 0.4 * 67, 0.3, 'T1 at the end of the wind ≈ 41.8');
  const tracked = B.ovMeasure(fly(B.ovCfg({ KpZ: 2, KiZ: 0.2 })), 36, 25);
  near(tracked.T1max, 36.14, 0.05, 'T1 peak with tracking');
  assert.ok(tracked.after <= 15.05, `no case overshoot after the wind with tracking: ${tracked.after}`);
  const naive = B.ovMeasure(fly(B.ovCfg({ KpZ: 2, KiZ: 0.2, track: false })), 36, 25);
  assert.ok(naive.T1max > 40 && naive.over > 50, `naive wiring overheats the block: ${naive.T1max} °C for ${naive.over} s`);
  near(naive.after, 16.49, 0.05, 'case overshoot after the wind without tracking');
  for (const aw of ['none', 'conditional', 'backcalc']) assert.ok(!B.ovCheck(fly(B.ovCfg({ KpZ: 2, KiZ: 0.2, track: false, aw })), 36, 25).ok, `aw ${aw} without tracking fails`);
  assert.ok(B.ovCheck(fly(B.ovCfg({ KpZ: 2, KiZ: 0.2, track: true })), 36, 25).ok);
  assert.ok(!B.ovCheck(fly(B.ovCfg({ KpZ: 2, KiZ: 0.2, selector: 'max' })), 36, 25).ok, 'a max selector lets the block overheat');
});

test('override chapter: case temperature with the block at its limit, (2.5 zSp − 12 − W)/4.5, matches the simulation', () => {
  near(B.t2AtLimit(36, 25), 11.78, 0.01, 'formula');
  const run = fly(B.ovCfg({ KpZ: 10, KiZ: 1 }));
  near(M.at(run.log, 549).y, B.t2AtLimit(36, 25), 0.25, 'T2 at the end of the wind');
  near(M.at(run.log, 549).z, 36, 0.05, 'T1 held at its limit');
});

test('split range (computed, not simulated): equal slopes at 20 %, gain ratio 4 at a 50 % split', () => {
  near(B.splitEqual(), 20, 1e-9, 'split point');
  const s = B.splitEqual();
  near(-B.splitHeat(0, s) / s, B.splitHeat(100, s) / (100 - s), 1e-9, 'equal slopes');
  near((B.splitHeat(100, 50) / 50) / (-B.splitHeat(0, 50) / 50), 4, 1e-9, 'ratio');
  near(B.splitHeat(50, 50, 10), 0, 1e-12, 'dead zone gives zero heat');
});

test('stiction: stick-slip valve gives a limit cycle; halving the gains lengthens it and leaves the amplitude (book §6.7)', () => {
  const st = fly(B.diagCfg('stiction'));
  const o = B.oscOf(st.log, 150);
  near(o.a, 0.051, 0.005, 'amplitude'); near(o.T, 12.1, 0.5, 'period');
  const c = B.diagCfg('stiction'); c.ctrl.Kp /= 2; c.ctrl.Ki /= 2;
  const half = B.oscOf(fly(c).log, 150);
  assert.ok(half.T > 1.5 * o.T && half.a > 0.7 * o.a, `half gains: T ${half.T}, a ${half.a}`);
  // the valve only moves in jumps of at least S = 0.1
  const moves = []; for (let i = 1; i < st.log.length; i++) if (st.log[i].uAct !== st.log[i - 1].uAct && st.log[i].t > 10) moves.push(Math.abs(st.log[i].uAct - st.log[i - 1].uAct));
  assert.ok(moves.length > 10 && moves.every((d) => d >= 0.1 - 1e-12), 'valve jumps ≥ S');
});

test('diagnosis: the three experiments separate stiction, an external disturbance and bad tuning', () => {
  const cls = {};
  for (const id of ['stiction', 'external', 'tuning']) { const cfg = B.diagCfg(id); const run = fly(cfg); cls[id] = B.DIAG_EXPERIMENTS.map((e) => e.run(cfg, run, null).cls).join('/'); }
  assert.equal(cls.stiction, 'stops/sticks/slower');
  assert.equal(cls.external, 'persists/follows/same-period');
  assert.equal(cls.tuning, 'stops/follows/vanishes');
  assert.ok(B.ultimate({ K: 1, T: 1, n: 1 }, 0.5).Ku < 4.4, 'the tuning case has Kp above K_u');
});

// ---- relay auto-tuner -------------------------------------------------------------------------------
test('relay on 1/(s+1)^3: a, T_osc and K_u = 4d/(πa) (at-relay; the digest computes a = 0.1633, T = 3.682, K_u ≈ 7.80)', () => {
  const run = fly(proc({}, { mode: 'relay', relayD: 1, h: 0.002 }));
  const q = B.relayRead(run.log, 15);
  near(q.a, 0.1633, 0.002, 'amplitude'); near(q.T, 3.682, 0.01, 'period');
  near(B.kuOf(q), 7.80, 0.05, 'K_u estimate');
  near(B.ultimate({ K: 1, T: 1, n: 3 }).Ku, 8, 1e-3, 'true K_u'); near(B.ultimate({ K: 1, T: 1, n: 3 }).Tu, 2 * Math.PI / Math.sqrt(3), 1e-3, 'true T_u');
  near(q.duty, 0.5, 0.01, 'symmetric without load');
  const loaded = B.relayRead(fly(proc({}, { mode: 'relay', relayD: 1, h: 0.002 }, { disturbances: [{ type: 'load', t0: 10, F: 0.15 }] })).log, 15);
  assert.ok(loaded.duty > 0.54, `a load makes the relay stay longer on +d: ${loaded.duty}`);
  const biased = B.relayRead(fly(proc({}, { mode: 'relay', relayD: 1, h: 0.002, hoverBias: 0.15 }, { disturbances: [{ type: 'load', t0: 0, F: 0.15 }] })).log, 15);
  near(biased.duty, 0.5, 0.01, 'a relay bias equal to the load restores symmetry');
});

test('relay on e^{−s}/(1+s): the describing-function estimate is about 11 % low (at-relay feedback text; digest −11 %)', () => {
  const run = fly(proc({ n: 1 }, { mode: 'relay', relayD: 1, h: 0.002 }, { actuator: { delay: 1 }, duration: 40, physicsDt: 0.001 }));
  const q = B.relayRead(run.log, 20);
  near(q.a, 1 - Math.exp(-1), 0.005, 'exact FOTD relay amplitude K d (1 − e^{−L/T})');
  const tru = B.ultimate({ K: 1, T: 1, n: 1 }, 1);
  near(tru.Ku, 2.262, 0.005, 'true K_u');
  near(B.kuOf(q) / tru.Ku - 1, -0.11, 0.01, 'relative error');
});

test('relay with hysteresis ε = 0.1, d = 1: a ≈ 0.286, T ≈ 4.79 (digest), and the noise trade-off of at-noise', () => {
  const q = B.relayRead(fly(proc({}, { mode: 'relay', relayD: 1, relayHyst: 0.1, h: 0.002 })).log, 15);
  near(q.a, 0.286, 0.006, 'amplitude'); near(q.T, 4.79, 0.08, 'period');
  const noisy = (eps) => B.relayRead(fly(proc({}, { mode: 'relay', relayD: 1, relayHyst: eps, h: 0.01 }, { duration: 60, sensor: { noise: 0.02 }, seed: 3 })).log, 25);
  assert.ok(noisy(0).perPeriod > 8, 'chatter without hysteresis');
  const ok = noisy(0.04);
  assert.ok(ok.perPeriod <= 2.3 && ok.T <= 1.15 * 2 * Math.PI / Math.sqrt(3), `ε = 0.04 is clean and short: ${ok.perPeriod}, ${ok.T}`);
  assert.ok(noisy(0.08).T > 1.15 * 2 * Math.PI / Math.sqrt(3), 'a wide band lengthens the period');
});

test('pre-tuning: Foxboro EXACT rule (book eq. 6.2) and the step-test fit of at-step', () => {
  const fx = B.foxboro({ K: 1, theta: 1, tau: 5 });
  near(fx.PB, 24, 1e-9, 'PB %'); near(fx.K, 100 / 24, 1e-9, 'K = 4.17'); near(fx.Ti, 1.5, 1e-12, 'Ti');
  const run = fly(proc({ K: 1.6, T: 2, n: 2 }, { hoverBias: 0 }, { actuator: { delay: 1 }, schedule: [{ t: 2, path: 'ctrl.hoverBias', value: 1 }], duration: 40 }));
  const f = A.fitFOPDT(run.log, { tStep: 2, du: 1, window: 1.5 });
  near(f.K, 1.6, 0.01, 'static gain from the step');
  const loaded = fly(proc({ K: 1.6, T: 2, n: 2 }, { hoverBias: 0 }, { actuator: { delay: 1 }, schedule: [{ t: 2, path: 'ctrl.hoverBias', value: 1 }], duration: 40, disturbances: [{ type: 'load', t0: 8, F: 0.3 }] }));
  assert.ok(A.fitFOPDT(loaded.log, { tStep: 2, du: 1, window: 1.5 }).K < 1.3, 'a load during the test biases the gain low');
});

test('commissioning: relay + Ziegler–Nichols PI passes the load test on random processes; the relay K_u is a few % low', () => {
  const at = CHAPTERS.flatMap((c) => c.missions).find((m) => m.id === 'at-commission');
  for (let i = 0; i < 6; i++) {
    const v = at.vars(createRng(hashSeed('commission-test', i)));
    const relay = fly(B.commRelayCfg(v));
    const q = B.relayRead(relay.log, relay.cfg.duration / 2);
    const tru = B.ultimate({ K: v.K, T: v.T, n: v.n }, v.L);
    const ku = B.kuOf(q);
    assert.ok(ku < tru.Ku && ku > 0.85 * tru.Ku, `relay K_u ${ku} vs ${tru.Ku}`);
    near(q.T, tru.Tu, 0.06 * tru.Tu, 'relay period vs T_u');
    const Kp = 0.4 * ku, Ki = Kp / (0.8 * q.T);
    const res = B.commissionCheck(fly(B.commLoopCfg(v, { Kp, Ki })), v);
    assert.ok(res.ok, `ZN PI on ${JSON.stringify(v)}: ${JSON.stringify(res)}`);
    assert.ok(res.ms > 1.8, `ZN gives a sharp loop (M_s ${res.ms})`);
  }
});

// ---- 2×2 process ----------------------------------------------------------------------------------
test('mimo: each channel integrates exactly; open-loop steps give the static gains', () => {
  const s = X.simulate({ G: X.ROSENBROCK, h: 0.01, duration: 6, loops: [{ auto: false, steps: [{ t: 0.5, v: 1 }] }, { auto: false }] });
  for (const t of [1, 2, 4]) near(M.at(s.log.map((p) => ({ ...p, y: p.y1 })), t).y, 1 - Math.exp(-(t - 0.5)), 1e-9, `y1(${t})`);
  const K = B.measuredK(X.ROSENBROCK);
  near(K[0][1], 2 / 3, 1e-4, 'g12'); near(K[0][0], 1, 1e-4, 'g11');
});

test('RGA: Rosenbrock λ = 3, R = [[3,−2],[−2,3]], G(0)⁻¹ = [[3,−2],[−3,3]], tight loop 2 cuts loop 1 to 1/3 (book §7.8)', () => {
  const K = X.gain0(X.ROSENBROCK);
  near(X.lambda(K), 3, 1e-12, 'λ'); assert.deepEqual(X.rga(K).flat().map((v) => Math.round(v * 1e9) / 1e9), [3, -2, -2, 3]);
  assert.deepEqual(X.inv2(K).flat().map((v) => Math.round(v * 1e9) / 1e9), [3, -2, -3, 3]);
  assert.deepEqual(X.staticDecoupler(K).flat().map((v) => Math.round(v * 1e9) / 1e9), [3, -2, -3, 3]);
  const tight = X.simulate(B.tightCfg(X.ROSENBROCK)).log.at(-1);
  near(tight.y1, 1 / 3, 1e-3, 'u1 → y1 with loop 2 tight'); near(tight.y2, 0, 1e-3, 'y2 held');
  // with the static decoupler the steady coupling c2 → y1 vanishes, the transient does not
  const dec = X.simulate({ G: X.ROSENBROCK, h: 0.01, duration: 10, D: X.staticDecoupler(K), loops: [{ auto: false }, { auto: false, steps: [{ t: 0.5, v: 1 }] }] });
  near(dec.log.at(-1).y1, 0, 1e-3, 'no static coupling'); assert.ok(Math.max(...dec.log.map((p) => p.y1)) > 0.5, 'transient coupling stays');
});

test('Rosenbrock: K = 19, T_i = 0.19 gives ζ = 1.0 (the book prints 0.7) and is unstable with both loops closed', () => {
  near(B.piZeta(19, 0.19), 1.0, 1e-9, 'ζ'); near(Math.sqrt(19 / 0.19), 10, 1e-9, 'ω0');
  near(B.piZeta(13, 0.13), 0.7, 1e-9, 'the gains that would give 0.7');
  const poles = X.closedLoopPoles({ G: X.ROSENBROCK, loops: [{ Kp: 19, Ki: 100 }, { Kp: 19, Ki: 100 }] }).map((z) => z[0]).sort((a, b) => a - b);
  for (const [want, i] of [[-41.677, 0], [1.177, 4], [7.801, 5]]) near(poles[i], want, 0.01, `pole ${want}`);
  assert.ok(X.simulate({ G: X.ROSENBROCK, h: 0.005, duration: 5, loops: [{ Kp: 19, Ki: 100 }, { Kp: 19, Ki: 100 }], r: [[{ t: 0, v: 1 }], []], limit: 50 }).diverged);
  const det = (s) => 1 / ((s + 1) * (s + 1)) - (2 / (s + 3)) * (1 / (s + 1));
  near(det(1), 0, 1e-12, 'transmission zero at s = +1 (the book prints −1)');
  assert.ok(Math.abs(det(-0.999)) > 100, 's = −1 is a pole, not a zero');
});

test('Rosenbrock detuned (2/0.5, 0.8/0.7): stable, slowest pole −0.436 (digest), u → (1, 0)', () => {
  const r = X.closedLoopPoles({ G: X.ROSENBROCK, loops: [{ Kp: 2, Ki: 4 }, { Kp: 0.8, Ki: 0.8 / 0.7 }] });
  near(X.maxRe(r), -0.436, 0.002, 'slowest pole');
  const s = X.simulate({ G: X.ROSENBROCK, h: 0.01, duration: 25, loops: [{ Kp: 2, Ki: 4 }, { Kp: 0.8, Ki: 0.8 / 0.7 }], r: [[{ t: 0, v: 1 }], [{ t: 0, v: 1 }]] }).log.at(-1);
  near(s.u1, 1, 2e-3, 'u1'); near(s.u2, 0, 2e-3, 'u2');
});

test('negative relative gain: λ = −1/3; the diagonal pairing diverges, the swapped one settles', () => {
  const NEG = [[{ K: 0.5, T: 1 }, { K: 2, T: 2 }], [{ K: 1, T: 1.5 }, { K: 1, T: 1 }]];
  near(X.lambda(X.gain0(NEG)), -1 / 3, 1e-12, 'λ');
  const loops = [{ Kp: 0.5, Ki: 0.5 }, { Kp: 0.5, Ki: 0.5 }];
  assert.ok(X.maxRe(X.closedLoopPoles({ G: NEG, pair: 'diag', loops })) > 0);
  assert.ok(X.maxRe(X.closedLoopPoles({ G: NEG, pair: 'swap', loops })) < 0);
});

// ---- the custom 2×2 beats (content.test skips them) ---------------------------------------------------
const book = CHAPTERS.filter((c) => ['autotune', 'override', 'rga'].includes(c.id));
function gridOf(spec, ctx) {
  const axes = [];
  for (const c of spec.choices ? (typeof spec.choices === 'function' ? spec.choices(ctx) : spec.choices) : []) axes.push({ key: c.key, vals: c.options.map((o) => o[0]) });
  for (const p of spec.params ? (typeof spec.params === 'function' ? spec.params(ctx) : spec.params) : []) {
    const n = Math.round((p.max - p.min) / p.step), stride = Math.max(1, Math.ceil(n / 24));
    const vals = []; for (let i = 0; i <= n; i += stride) vals.push(Math.round((p.min + i * p.step) * 1e6) / 1e6);
    axes.push({ key: p.key, vals });
  }
  let combos = [{}];
  for (const ax of axes) combos = combos.flatMap((c) => ax.vals.map((v) => ({ ...c, [ax.key]: v })));
  return combos;
}
for (const ch of book) for (const m of ch.missions) for (const attempt of m.vars ? [0, 1, 2, 3] : [0]) {
  if (!m.beats.some((b) => b.kind.startsWith('mimo'))) continue;
  test(`custom beats ${m.id}${m.vars ? ` attempt ${attempt}` : ''}: 2×2 runs are solvable and graded from the simulation`, () => {
    const ctx = { vars: m.vars ? m.vars(createRng(hashSeed(m.id, attempt))) : {}, runs: [], picks: {}, store: {}, flags: {} };
    for (const [i, b] of m.beats.entries()) {
      const where = `${m.id} beat ${i + 1} (${b.kind})`, s = b.spec;
      if (b.kind === 'mimoTest') for (const t of s.tests) { const txt = t.read(X.simulate(t.cfg(ctx)), ctx); assert.ok(!/NaN|undefined/.test(txt), `${where}: ${txt}`); }
      if (b.kind === 'mimoPredict') {
        const sim = X.simulate(s.setup(ctx));
        const truth = s.outcome(sim, ctx);
        assert.ok(s.options.map((o) => o.id).includes(truth), `${where}: outcome ${truth}`);
        const txt = s.reveal(ctx, sim, truth, truth);
        assert.ok(typeof txt === 'string' && !/NaN|undefined/.test(txt), `${where}: ${txt}`);
      }
      if (b.kind === 'mimoFly') {
        const start = {}; for (const c of s.choices || []) start[c.key] = c.value; for (const p of s.params || []) start[p.key] = p.value;
        assert.ok(!s.check(X.simulate(s.build(s.setup(ctx), start, ctx)), ctx, start).ok, `${where}: the starting tune already passes`);
        const pass = gridOf(s, ctx).find((v) => s.check(X.simulate(s.build(s.setup(ctx), v, ctx)), ctx, v).ok);
        assert.ok(pass, `${where}: no passing tune in the exposed controls`);
      }
    }
  });
}

test('the three chapters: ids, prefixes, 3–5 missions, explain tabs, and all four mastery records', () => {
  assert.deepEqual(book.map((c) => c.id), ['autotune', 'override', 'rga']);
  const ids = CHAPTERS.flatMap((c) => c.missions.map((m) => m.id));
  assert.equal(new Set(ids).size, ids.length, 'mission ids are unique');
  const prefix = { autotune: 'at-', override: 'ov-', rga: 'rg-' };
  for (const ch of book) {
    assert.ok(ch.missions.length >= 3 && ch.missions.length <= 5, `${ch.id}: ${ch.missions.length} missions`);
    const rec = new Set();
    for (const m of ch.missions) {
      assert.ok(m.id.startsWith(prefix[ch.id]), m.id);
      assert.ok(typeof m.explain?.show === 'function' && m.explain.derive?.length, `${m.id} explain`);
      for (const b of m.beats) {
        const s = b.spec || {};
        if (b.kind === 'predict' || b.kind === 'mimoPredict') rec.add(s.record ?? 'prediction');
        if ((b.kind === 'fly' || b.kind === 'mimoFly') && s.record) rec.add(s.record);
        if (['choice', 'numeric', 'diagnose', 'bridge'].includes(b.kind)) rec.add(s.record ?? 'explanation');
        if (s.record === 'transfer') assert.ok(m.vars, `${m.id}: a transfer record needs randomized vars`);
      }
    }
    for (const k of ['prediction', 'control', 'explanation', 'transfer']) assert.ok(rec.has(k), `${ch.id} exercises ${k}`);
  }
});

test('randomized vars terminate even with a constant stub generator (as tests/exam.test.mjs uses)', () => {
  const stub = { next: () => 0.5, int: (a) => a, pick: (x) => x[0] };
  for (const ch of book) for (const m of ch.missions) if (m.vars) assert.ok(m.vars(stub), m.id);
});
