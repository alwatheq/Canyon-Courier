// One deterministic simulator for play, replay, plots, tests and grading.
//
// Time is split three ways: physics substeps (RK4, ≤1 ms), controller samples (period h, command
// held between samples = zero-order hold) and rendering (reads the log; never advances physics).
// A flight is fully described by its config plus a list of timed events keyed to sample indices,
// so replaying the same config + events reproduces it bit-for-bit, at any frame rate.

import { PLANTS, plantParams } from './plants.js';
import { CTRL_DEFAULTS, createCtrlState, ctrlStep } from './controller.js';
import { createRng } from './rng.js';

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

export function normalizeConfig(cfg = {}) {
  const plant = cfg.plant ?? 'drone';
  const params = plantParams(plant, cfg.params);
  const ctrl = { ...CTRL_DEFAULTS, ...(cfg.ctrl || {}) };
  const out = {
    plant, params, ctrl,
    sensor: { noise: 0, bias: 0, res: 0, delay: 0, ...(cfg.sensor || {}) },
    actuator: { delay: 0, ...(cfg.actuator || {}) },
    target: { r0: 0, steps: [], ...(cfg.target || {}) },
    // Planned changes known in advance (a scheduled pickup, a timed feedforward): applied at their sample.
    schedule: clone(cfg.schedule || []),
    disturbances: clone(cfg.disturbances || []),
    weather: cfg.weather ? { ...cfg.weather } : null,
    seed: cfg.seed ?? 1,
    duration: cfg.duration ?? 6,
    init: { y: 0, v: 0, I: 0, ...(cfg.init || {}) },
    physicsDt: cfg.physicsDt ?? 0.001,
    fineDt: cfg.fineDt ?? 0.01,
    meta: cfg.meta ? clone(cfg.meta) : {},
  };
  // Random weather becomes an explicit list of gusts once, so it is part of the flight description.
  if (out.weather?.gustRate > 0) {
    const rng = createRng(out.weather.seed ?? 7);
    let t = 0.3;
    while (true) {
      t += -Math.log(Math.max(rng.next(), 1e-9)) / out.weather.gustRate;
      if (t >= out.duration) break;
      const F = (out.weather.gustF ?? 3) * (0.5 + rng.next()) * (rng.next() < (out.weather.upFraction ?? 0.3) ? -1 : 1);
      out.disturbances.push({ type: 'gust', t: Math.round(t * 100) / 100, dur: 0.2 + 0.3 * rng.next(), F: Math.round(F * 100) / 100, weather: true });
    }
    out.weather.gustRate = 0;   // already expanded
  }
  return out;
}

// External effort that opposes y at time t (N for the drone).
export function loadAt(dists, t) {
  let L = 0;
  for (const d of dists) {
    if (d.type === 'load') { if (t >= (d.t0 ?? 0) && t < (d.t1 ?? Infinity)) L += d.F; }
    else if (d.type === 'gust') { if (t >= d.t && t < d.t + d.dur) { const s = Math.sin(Math.PI * (t - d.t) / d.dur); L += d.F * s * s; } }
    else if (d.type === 'sine') { if (t >= (d.t0 ?? 0) && t < (d.t1 ?? Infinity)) L += d.A * Math.sin(2 * Math.PI * d.f * (t - (d.t0 ?? 0))); }
  }
  return L;
}
function sensorOffsetAt(dists, t) {
  let s = 0;
  for (const d of dists) if (d.type === 'sensorSine' && t >= (d.t0 ?? 0) && t < (d.t1 ?? Infinity)) s += d.A * Math.sin(2 * Math.PI * d.f * (t - (d.t0 ?? 0)));
  return s;
}

export function createSim(cfgIn, eventsIn = []) {
  const cfg = normalizeConfig(cfgIn);
  const P = PLANTS[cfg.plant];
  const h = cfg.ctrl.h;
  const nSub = Math.max(1, Math.round(h / cfg.physicsDt));
  const dt = h / nSub;
  const fineStride = Math.max(1, Math.round(cfg.fineDt / dt));
  const totalSamples = Math.round(cfg.duration / h);

  // Mutable flight state (everything a snapshot must hold).
  let k = 0;
  let params = clone(cfg.params), ctrl = clone(cfg.ctrl), sensor = clone(cfg.sensor), actuator = clone(cfg.actuator);
  let dists = clone(cfg.disturbances);
  let x = P.init(params, cfg.init);
  let st = createCtrlState();
  st.I = cfg.init.I ?? 0;
  st.Iz = cfg.init.Iz ?? 0;              // override structure: the limit controller's integral
  const rng = createRng(cfg.seed);
  let r = cfg.target.r0;
  let aQueue = [];                       // [{t, u}] commands with their arrival time at the motor
  let yHist = [];                        // true y at past samples, for sensor delay
  let uActive = P.trim(params);
  let steps = clone(cfg.target.steps).sort((a, b) => a.t - b.t);
  let sched = clone(cfg.schedule).sort((a, b) => a.t - b.t);
  let ground = false;
  const events = clone(eventsIn).sort((a, b) => a.k - b.k || (a.seq ?? 0) - (b.seq ?? 0));
  let evIndex = 0, seq = events.length;

  const log = [], fine = [];
  const marks = [];                      // changes applied during the flight, for the plot

  const lim = () => ({ uMin: params.uMin, uMax: params.uMax });

  function setPath(path, value) {
    const [root, key] = path.split('.');
    const tgt = { ctrl, params, sensor, actuator }[root];
    if (!tgt) throw new Error(`bad path ${path}`);
    tgt[key] = value;
  }

  function applyEvent(ev) {
    switch (ev.type) {
      case 'param': {
        const before = ev.path.split('.').reduce((o, p) => o?.[p], { ctrl, params, sensor, actuator });
        setPath(ev.path, ev.value);
        if (ev.path === 'ctrl.mode' && ev.value === 'auto') { /* bumpless: I already tracks in manual */ }
        if (ev.path === 'ctrl.resetI' ) st.I = 0;
        if (!ev.silent) marks.push({ k, t: k * h, label: ev.label ?? `${ev.path.split('.')[1]} ${fmt(before)}→${fmt(ev.value)}`, kind: ev.kind ?? 'switch' });
        break;
      }
      case 'target': r = ev.r; if (!ev.silent) marks.push({ k, t: k * h, label: ev.label ?? `target → ${fmt(ev.r)}`, kind: 'target' }); break;
      case 'disturb': dists.push({ ...ev.d }); if (!ev.silent) marks.push({ k, t: k * h, label: ev.label ?? ev.d.type, kind: 'disturb' }); break;
      case 'clearLoads': dists = dists.filter((d) => d.type !== 'load' || (d.t1 ?? Infinity) <= k * h); for (const d of dists) if (d.type === 'load' && (d.t1 ?? Infinity) > k * h) d.t1 = k * h; if (!ev.silent) marks.push({ k, t: k * h, label: ev.label ?? 'load removed', kind: 'disturb' }); break;
      case 'endLoad': for (const d of dists) if (d.type === 'load' && (d.t1 ?? Infinity) > k * h && (d.t0 ?? 0) <= k * h) d.t1 = k * h; if (!ev.silent) marks.push({ k, t: k * h, label: ev.label ?? 'wind stops', kind: 'disturb' }); break;
      case 'manual': ctrl.manualDelta = ev.delta; break;
      case 'resetI': st.I = 0; marks.push({ k, t: k * h, label: 'I reset', kind: 'switch' }); break;
      default: throw new Error(`unknown event ${ev.type}`);
    }
  }

  // Scheduled target steps from the config are applied as silent events at their sample.
  function targetFromSteps(t) {
    while (steps.length && steps[0].t <= t + 1e-9) { r = steps.shift().r; }
    while (sched.length && sched[0].t <= t + 1e-9) {
      const c = sched.shift(); setPath(c.path, c.value);
      if (c.label) marks.push({ k, t: k * h, label: c.label, kind: c.kind ?? 'disturb' });
    }
  }

  // Valve stiction (book §6.7, actuator.stiction = S > 0): a simple stick-slip model. The valve does
  // not move until the command differs from its position by at least S; then it jumps to the command.
  function inputAt(tSub) {
    while (aQueue.length && aQueue[0].t <= tSub + 1e-9) {
      const c = aQueue.shift().u;
      uActive = actuator.stiction > 0 && Math.abs(c - uActive) < actuator.stiction ? uActive : c;
    }
    return uActive;
  }

  function rk4(xs, u, t) {
    const f = (xx, tt) => P.deriv(xx, u, loadAt(dists, tt), params);
    const k1 = f(xs, t);
    const x2 = xs.map((v, i) => v + 0.5 * dt * k1[i]); const k2 = f(x2, t + dt / 2);
    const x3 = xs.map((v, i) => v + 0.5 * dt * k2[i]); const k3 = f(x3, t + dt / 2);
    const x4 = xs.map((v, i) => v + dt * k3[i]); const k4 = f(x4, t + dt);
    return xs.map((v, i) => v + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }

  function step() {
    if (k > totalSamples) return false;
    const t = k * h;
    targetFromSteps(t);
    while (evIndex < events.length && events[evIndex].k <= k) applyEvent(events[evIndex++]);

    // Sensor: possibly delayed, biased, noisy, quantised. One normal draw per sample, always.
    const yTrue = P.measured(x);
    yHist.push(yTrue);
    const dS = Math.round((sensor.delay || 0) / h);
    if (yHist.length > dS + 1) yHist.splice(0, yHist.length - dS - 1);
    const ySeen = yHist.length > dS ? yHist[yHist.length - 1 - dS] : yHist[0];
    const n = rng.normal();
    let ym = ySeen + (sensor.bias || 0) + (sensor.noise || 0) * n + sensorOffsetAt(dists, t);
    if (sensor.res > 0) ym = Math.round(ym / sensor.res) * sensor.res;

    // Override structure: the limit controller reads the plant's auxiliary output (noise-free).
    const zm = ctrl.structure === 'override' ? (P.aux ? P.aux(x) : NaN) : undefined;
    const out = ctrlStep(ctrl, st, r, ym, P.trim(params), lim(), zm);
    const dA = Math.max(0, Math.round((actuator.delay || 0) / dt) * dt);
    aQueue.push({ t: t + dA, u: out.u });

    const load0 = loadAt(dists, t);
    log.push({
      k, t, r, rEff: out.rEff, y: yTrue, v: P.velocity(x), F: P.delivered(x), ym, e: out.e,
      P: out.P, I: out.I, D: out.D, ff: out.ff, hover: out.hover, uRaw: out.uRaw, u: out.u,
      uAct: uActive, load: load0, sat: out.sat, mode: ctrl.mode, vhat: out.vhat, vRef: out.vRef, relay: out.relay,
      a: P.accel(x, load0, params), ground, payload: params.payload ?? 0,
      ...(out.g ? { g: out.g } : {}),
      ...(out.ov ? { z: out.ov.z, zSp: ctrl.zSp ?? 0, uMain: out.ov.uMain, uLim: out.ov.uLim, Iz: out.ov.Iz, active: out.ov.active } : {}),
      ...(!out.ov && cfg.meta.logAux && P.aux ? { z: P.aux(x) } : {}),   // the auxiliary output, logged on request only
    });
    if (k === totalSamples) { k++; return true; }

    for (let i = 0; i < nSub; i++) {
      const ts = t + i * dt;
      const u = inputAt(ts);
      x = rk4(x, u, ts);
      P.algebraic(x, u, params);
      ground = P.contact(x, params) || false;
      if (((k * nSub + i) % fineStride) === 0) fine.push({ t: ts, y: P.measured(x), v: P.velocity(x), F: P.delivered(x), u });
    }
    k++;
    return true;
  }

  function runAll() { while (step()); return api; }

  function snapshot() {
    return clone({ k, params, ctrl, sensor, actuator, dists, x, st, rng: rng.state, r, aQueue, yHist, uActive, steps, sched, ground, evIndex, logLen: log.length, fineLen: fine.length, marksLen: marks.length });
  }
  function restore(s) {
    ({ k, params, ctrl, sensor, actuator, dists, x, st, r, aQueue, yHist, uActive, steps, sched, ground, evIndex } = clone(s));
    rng.state = s.rng;
    log.length = s.logLen; fine.length = s.fineLen; marks.length = s.marksLen;
  }

  // Schedule a live change at the next sample (what the UI calls while flying).
  function schedule(ev) {
    const e = { ...ev, k: ev.k ?? k, seq: seq++ };
    events.push(e);
    events.sort((a, b) => a.k - b.k || a.seq - b.seq);
    if (e.k < k) throw new Error('cannot schedule in the past');
    return e;
  }

  const api = {
    cfg, h, dt, nSub, totalSamples, log, fine, marks, events,
    step, runAll, snapshot, restore, schedule,
    get k() { return k; }, get t() { return k * h; }, get done() { return k > totalSamples; },
    get x() { return x.slice(); }, get ctrlState() { return { ...st }; }, get ctrl() { return { ...ctrl }; },
    get params() { return { ...params }; }, get dists() { return clone(dists); }, get target() { return r; },
    // Advance by real elapsed time × speed. Deterministic: always whole samples.
    advance(simSeconds) { let n = Math.floor(simSeconds / h + 1e-9); let c = 0; while (n-- > 0 && step()) c++; return c; },
  };
  return api;
}

function fmt(v) { return typeof v === 'number' ? (Math.abs(v) >= 100 ? v.toFixed(0) : String(Math.round(v * 1000) / 1000)) : String(v); }

// Fly a whole flight. Returns the sim (with .log/.fine/.marks).
export function fly(cfg, events = []) { return createSim(cfg, events).runAll(); }

// Branch: replay the original flight (same config + its events) to sample k, then apply changes.
// Everything — plant, controller memory, filter, delay buffers, noise and gust sequence — is
// therefore exactly what the original flight had at that instant.
export function branch(cfg, events, k, changes) {
  const keep = events.filter((e) => e.k < k);
  const add = changes.map((c, i) => ({ ...c, k, seq: 1e6 + i, kind: c.kind ?? 'branch' }));
  return createSim(cfg, [...keep, ...add]).runAll();
}

// The benchmark from the brief (dedicated Lab preset).
export function benchmarkConfig(over = {}) {
  return {
    plant: 'drone',
    params: { m: 1, g: 9.81, b: 1.2, tau: 0.08, uMin: 0, uMax: 20, ground: null, ...(over.params || {}) },
    ctrl: { Kp: 4, Ki: 0, Kd: 0, Tf: 0.04, h: 0.01, ...(over.ctrl || {}) },
    target: { r0: 2, steps: [] },
    disturbances: over.disturbances ?? [],
    duration: over.duration ?? 6,
    seed: 1,
    ...(over.extra || {}),
  };
}
