// Chapters 9–12: The field engineer, The stability boundary, The storm spectrum, The chief engineer.
// Model identification and a documented tuning rule, transfer functions and poles, frequency
// response and margins, cascade / gain scheduling / bumpless transfer. Every answer is computed from
// the simulation or from the same linear model the Lab plots.

import { h, clear, fmt } from '../../ui/dom.js';
import { fly, predict, choice, numeric, bridge, info, continueBtn } from '../../ui/beats.js';
import { drone, scene, M, flyNow, fmtN, sgnN } from './common.js';
import { fitFOPDT, simcPI, continuousPoles, criticalKp, droneRouthKp, bode, margins } from '../../sim/analysis.js';
import { drawBode, drawPoles } from '../../ui/plots.js';
import { PAL } from '../../ui/world.js';

const G = 9.81;
const DRONE_P = { m: 1, b: 1.2, tau: 0.08, g: G };

// ---- chapter 9: the heated medicine case -------------------------------------------------------
// Equilibrium with heater power u: T2 = Ta + u·R2a, T1 = T2 + u·R12.
const CASE = { C1: 20, C2: 60, R12: 0.4, R2a: 0.5, Ta: -6, uMin: 0, uMax: 60 };
function eqT(p, u) { const T2 = p.Ta + u * p.R2a; return { T2, T1: T2 + u * p.R12 }; }
function stepTestCfg(p = CASE, { u0 = 30, du = 10, noise = 0.05, seed = 3 } = {}) {
  const e = eqT(p, u0);
  return { plant: 'thermal', params: { ...p }, ctrl: { mode: 'manual', hoverBias: u0, manualDelta: 0, h: 0.5, Kp: 0, Ki: 0, Kd: 0 }, target: { r0: e.T2 }, init: { y: e.T2, T1: e.T1 }, duration: 480, physicsDt: 0.05, fineDt: 0.5, sensor: { noise }, seed, schedule: [{ t: 60, path: 'ctrl.manualDelta', value: du, label: `heater ${u0} → ${u0 + du} W` }], meta: { du } };
}
const fitOf = (run) => fitFOPDT(run.log, { tStep: 60, du: run.cfg.meta?.du ?? 10, key: 'ym', window: 40 });
const thermalScene = (o = {}) => scene({ time: 'night', band: { half: 0.3 }, yMin: 2, yMax: 18, ...o });
const THERMAL_PARAMS = [{ id: 'Kp', unit: 'W/K', min: 0, max: 30, step: 0.1, label: 'Heater push' }, { id: 'Ki', unit: 'W/(K·s)', min: 0, max: 0.6, step: 0.005, fine: 0.001, label: 'Memory' }];
function freshNight(p = CASE, { Ta = -14, Kp = 2, Ki = 0.01 } = {}) {
  const pp = { ...p, Ta }; const r0 = 4; const u = (r0 - Ta) / pp.R2a; const T1 = r0 + u * pp.R12;
  return { plant: 'thermal', params: pp, ctrl: { Kp, Ki, Kd: 0, h: 0.5, aw: 'conditional', hoverBias: 0 }, target: { r0, steps: [{ t: 30, r: 7 }] }, init: { y: r0, T1, I: u }, duration: 600, physicsDt: 0.05, fineDt: 0.5, sensor: { noise: 0.05 }, seed: 8, disturbances: [{ type: 'load', t0: 400, t1: 520, F: 10 }] };
}
function nightCheck(run) {
  const os = M.overshoot(run.log, 4, 7, 30);
  const pre = run.log.filter((p) => p.t < 400);
  const st = M.settling(pre, 7, 0.3, { t0: 30, window: 40 });
  const dip = 7 - M.trough(run.log, { t0: 400 }).y;
  const fails = [];
  if (os > 15) fails.push(`overshoot ${os.toFixed(1)} % (limit 15 %)`);
  if (!st.settled || st.t - 30 > 250) fails.push(st.settled ? `settled ${(st.t - 30).toFixed(0)} s after the step (limit 250 s)` : 'never settled within ±0.3 K before the door opened');
  if (dip > 1.2) fails.push(`door opening cooled the case by ${dip.toFixed(2)} K (limit 1.2 K)`);
  return { ok: !fails.length, msg: fails.length ? fails.join('; ') + '.' : `Overshoot ${os.toFixed(1)} %, settled ${(st.t - 30).toFixed(0)} s after the step, door dip ${dip.toFixed(2)} K.` };
}

// ---- chapter 10 helpers -------------------------------------------------------------------------
function poleStats(cfg) {
  const ps = continuousPoles('drone', { ...DRONE_P, ...cfg.params }, cfg.ctrl, cfg.actuator?.delay || 0);
  const slow = Math.max(...ps.map((p) => p[0]));
  const cx = ps.filter((p) => Math.abs(p[1]) > 1e-6);
  const zeta = cx.length ? Math.min(...cx.map((p) => -p[0] / Math.hypot(p[0], p[1]))) : 1;
  return { ps, slow, zeta };
}
// A small nudge from hover keeps the motor inside its limits, so growth or decay is the linear loop's.
const nudgeCfg = (Kp, h = 0.01, o = {}) => drone({ ctrl: { Kp, Ki: 0, Kd: 0, h }, target: { r0: 2.1 }, init: { y: 2, Fmatch: true }, duration: 20, params: o.params || {} });
function swingTrend(run) {
  const amp = (t0, t1) => { const w = run.log.filter((p) => p.t >= t0 && p.t <= t1); return (Math.max(...w.map((p) => p.y)) - Math.min(...w.map((p) => p.y))) / 2; };
  const a1 = amp(2, 6), a2 = amp(16, 20);
  return { a1, a2, grows: a2 > a1 * 1.05 };
}

// Live analysis panel under a flight: redraws when a parameter changes.
function livePoles(api) {
  const cv = h('canvas.plot.square', { role: 'img', 'aria-label': 'Closed-loop poles for the current gains' });
  const txt = h('p.small');
  const draw = () => {
    const cfg = api.fv.currentCfg(); const st = poleStats(cfg);
    drawPoles(cv, [{ poles: st.ps, label: 'closed-loop poles (current gains)', color: st.slow < 0 ? PAL.ok : PAL.danger }]);
    txt.textContent = `Slowest pole real part ${st.slow.toFixed(2)} 1/s · smallest damping ratio ζ = ${st.zeta.toFixed(2)}. Poles: ${st.ps.map((p) => `${p[0].toFixed(2)}${Math.abs(p[1]) > 1e-6 ? ` ${p[1] > 0 ? '+' : '−'} ${Math.abs(p[1]).toFixed(2)}j` : ''}`).join(', ')}.`;
  };
  const off = api.fv.on('param', () => requestAnimationFrame(draw));
  api.cleanup(off);
  requestAnimationFrame(draw);
  return h('div.live-analysis', {}, cv, txt);
}
function liveBode(api, { key = 'magYd', label = '|Y/L| load → height', f = null } = {}) {
  const cv = h('canvas.plot', { role: 'img', 'aria-label': 'Frequency response for the current gains' });
  const txt = h('p.small');
  const draw = () => {
    const cfg = api.fv.currentCfg();
    const pts = bode('drone', { ...DRONE_P, ...cfg.params }, cfg.ctrl, { wMin: 0.1, wMax: 100, n: 240 });
    const mg = margins('drone', { ...DRONE_P, ...cfg.params }, cfg.ctrl);
    const fg = typeof f === 'function' ? f() : f;
    drawBode(cv, pts, { series: [{ key, label, color: PAL.D }, { key: 'magL', label: '|L|', color: PAL.P, dash: [5, 3] }], markers: [...(fg ? [{ w: 2 * Math.PI * fg, label: `gust ${fg} Hz`, color: PAL.target }] : []), { w: mg.wc, label: 'ωc', color: PAL.ok, row: 1 }] });
    txt.textContent = `Phase margin ${mg.pm != null ? mg.pm.toFixed(1) + '°' : '—'} at ωc = ${mg.wc ? mg.wc.toFixed(2) : '—'} rad/s · gain margin ${mg.gm ? mg.gm.toFixed(2) + '×' : '∞'} · peak sensitivity Ms = ${mg.Ms.toFixed(2)}.`;
  };
  const off = api.fv.on('param', () => requestAnimationFrame(draw));
  const off2 = api.fv.on('done', () => requestAnimationFrame(draw));
  api.cleanup(off); api.cleanup(off2);
  requestAnimationFrame(draw);
  return h('div.live-analysis', {}, cv, txt);
}

// ---- chapter 11 helpers -------------------------------------------------------------------------
const sineMutate = (c) => { const f = c.meta?.f ?? 0.3; c.disturbances = [{ type: 'sine', A: c.meta?.A ?? 2, f, label: `${f} Hz storm` }]; c.duration = Math.max(20, Math.ceil(8 / f + 6)); };
const stormCfg = (f = 0.3, ctrl = { Kp: 8, Ki: 2, Kd: 3 }, o = {}) => { const c = drone({ ctrl, target: { r0: 2 }, init: { y: 2, Fmatch: true }, duration: 24, sensor: o.noise ? { noise: o.noise } : {}, seed: o.seed ?? 4, meta: { f, A: 2 } }); sineMutate(c); return c; };
const ampOf = (run) => { const f = run.cfg.meta.f; return M.sineAmplitude(run.log, f, Math.max(8, 3 / f)); };

// ---- chapter 12 helpers -------------------------------------------------------------------------
const climbCfg = (o = {}) => drone({ ctrl: { Kp: 4, Kd: 2.5, Ki: 0.5, structure: 'pid', KpO: 2, vMax: 2.5, KpV: 6, KiV: 6, ...(o.ctrl || {}) }, params: { payload: 0.3 }, target: { r0: 6 }, duration: 10 });
const scheduleRuns = (cfg) => [0, 0.4, 0.8].map((mp) => { const c = JSON.parse(JSON.stringify(cfg)); c.params = { ...c.params, payload: mp }; c.ctrl = { ...c.ctrl, mEstimate: 1 + mp, mNominal: 1, ff: mp * G }; return { mp, run: flyNow(c) }; });
const handoverCfg = (o = {}) => drone({ ctrl: { Kp: 6, Kd: 3, Ki: 2, mode: 'manual', manualDelta: 0.3 * G, bumpless: false, ...(o.ctrl || {}) }, params: { payload: 0.3 }, target: { r0: 1.5 }, init: { y: 1.5, Fmatch: true }, duration: 8, schedule: [{ t: 3, path: 'ctrl.mode', value: 'auto', label: 'autopilot takes over' }] });
// The four architectures compared on a spec; returns which pass (computed).
const ARCHS = [
  { id: 'p', text: 'P only (Kp 6)', ctrl: { Kp: 6, Kd: 0, Ki: 0 } },
  { id: 'pd', text: 'PD (Kp 6, Kd 3)', ctrl: { Kp: 6, Kd: 3, Ki: 0 } },
  { id: 'pid', text: 'PID (Kp 6, Ki 2, Kd 3)', ctrl: { Kp: 6, Kd: 3, Ki: 2 } },
  { id: 'casc', text: 'Cascade (Kpo 2, Kpv 6, Kiv 6)', ctrl: { structure: 'cascade', KpO: 2, vMax: 2.5, KpV: 6, KiV: 6 } },
];
function archSpec(kind) {
  const load = kind === 'windy' ? [{ type: 'load', t0: 4, F: 1.5 }] : [];
  return { cfg: (ctrl) => drone({ ctrl, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 10, disturbances: load }), test: (run) => M.overshoot(run.log, 2, 2.5) <= 10 && Math.abs(M.finalError(run.log, 1)) <= 0.03 && M.hold(run.log, 2.5, 0.05, 1, 4).ok };
}
const simplestPassing = (kind) => { const sp = archSpec(kind); return ARCHS.find((a) => sp.test(flyNow(sp.cfg(a.ctrl))))?.id ?? 'none'; };

export const CH09_12 = [
  {
    id: 'ch9', num: 9, title: 'The field engineer', place: 'Night clinic', skill: 'Step-test identification (gain, time constant, dead time), SIMC tuning, gain-convention conversion, validation on fresh data.',
    missions: [
      {
        id: 'c9-step', title: 'A step test on the medicine case',
        explain: {
          show: (c, s) => `Case ${fmtN(s.y, 2)} °C (reading ${fmtN(s.ym, 2)} °C), heater ${fmtN(s.u, 1)} W.`,
          derive: ['First-order-plus-dead-time model: G(s) = K·e^(−θs)/(τs + 1). After a step Δu, y rises by K·Δu, reaching 28.3 % at θ + τ/3 and 63.2 % at θ + τ.', 'Two-point (Smith) method: τ = 1.5·(t63 − t28), θ = t63 − τ (time measured from the step).', 'This case has two heat stores in series (block and case). One lag plus a delay can only approximate it — the fitted θ stands in for the faster lag.'],
        },
        beats: [
          fly({
            say: 'Medicine must stay at 4–8 °C through a freezing night. Before tuning, learn the case. The heater runs at a steady 30 W; at 60 s the keeper turns it up to 40 W and nobody touches anything.',
            objective: 'Run the open-loop step test and watch the case temperature.',
            setup: () => ({ cfg: stepTestCfg(), scene: thermalScene({ band: false }), panels: ['height', 'thrust'], showMeasured: true }),
            check: (run) => ({ ok: true, msg: `Recorded. Before the step: ${fitOf(run).y0.toFixed(2)} °C; at the end: ${fitOf(run).yInf.toFixed(2)} °C.` }), deliver: false,
          }),
          numeric({
            question: 'Process gain K: how many kelvin per watt does the case settle up by?',
            value: (ctx) => fitOf(ctx.lastRun).K, tol: { rel: 0.08 }, unit: 'K/W', digits: 3,
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return [`Δy = ${f.yInf.toFixed(2)} − ${f.y0.toFixed(2)} °C; Δu = 10 W.`]; },
            solution: (ctx, v) => `K = Δy/Δu = ${v.toFixed(3)} K/W.`,
          }),
          bridge({
            title: 'Exponential rise',
            say: 'Bridge: a first-order system covers 63 % of its final change after one time constant, 86 % after two, 95 % after three.',
            min: 10, max: 80, step: 5, value: 40, sliderLabel: 'τ (s)',
            draw: (g, W, H, v) => { g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 200; i++) { const t = i * 1.2; const y = 1 - Math.exp(-t / v); const x = 20 + (W - 40) * i / 200; const yy = H - 20 - y * (H - 50); i ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); const xT = 20 + (W - 40) * (v / 240); g.strokeStyle = '#ffd27a'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(xT, H - 20); g.lineTo(xT, H - 20 - 0.632 * (H - 50)); g.lineTo(20, H - 20 - 0.632 * (H - 50)); g.stroke(); g.setLineDash([]); g.fillStyle = '#ffd27a'; g.font = '12px system-ui'; g.fillText(`63 % at t = τ = ${v} s`, xT + 4, H - 26 - 0.632 * (H - 50)); },
            check: { question: 'A first-order lag with τ = 30 s: what percentage of its final change has it covered after 60 s?', value: () => 100 * (1 - Math.exp(-2)), tol: { abs: 1.5 }, unit: '%', hints: () => ['1 − e^(−t/τ) with t/τ = 2.'], solution: () => '1 − e^(−2) = 86.5 %.' },
          }),
          numeric({
            question: 'Time constant τ from the 28 % and 63 % points (Smith method).',
            value: (ctx) => fitOf(ctx.lastRun).tau, tol: { rel: 0.15 }, unit: 's', digits: 1,
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return ['Find when the rise reaches 28.3 % and 63.2 % of its total change.', `In this flight: t28 ≈ ${f.t28.toFixed(1)} s, t63 ≈ ${f.t63.toFixed(1)} s. τ = 1.5 × (t63 − t28).`]; },
            solution: (ctx, v) => `τ = 1.5 × (${fitOf(ctx.lastRun).t63.toFixed(1)} − ${fitOf(ctx.lastRun).t28.toFixed(1)}) = ${v.toFixed(1)} s.`,
          }),
          numeric({
            question: 'Dead time θ (measured from the step at 60 s).',
            value: (ctx) => fitOf(ctx.lastRun).theta, tol: { abs: 3 }, unit: 's', digits: 1,
            hints: () => ['θ = (t63 − 60 s) − τ.'],
            solution: (ctx, v) => `θ = (${fitOf(ctx.lastRun).t63.toFixed(1)} − 60) − ${fitOf(ctx.lastRun).tau.toFixed(1)} = ${v.toFixed(1)} s.`,
          }),
          choice({
            question: (ctx) => { const f = fitOf(ctx.lastRun); return `Your model: K = ${f.K.toFixed(3)} K/W, τ = ${f.tau.toFixed(1)} s, θ = ${f.theta.toFixed(1)} s. The case has no transport delay at all (heat flows straight from the block into the case). Where does θ come from?`; },
            options: [{ id: 'lag', text: 'The heater block is a second, faster lag; the fit lumps it into an apparent delay' }, { id: 'sensor', text: 'The sensor is slow' }, { id: 'wrong', text: 'The fit is wrong and should be discarded' }],
            answer: 'lag',
            feedback: (ctx, id) => (id === 'lag' ? 'Right. FOPDT is an approximation that is good enough for tuning — as long as you remember it is one, and validate on fresh data.' : id === 'sensor' ? 'This sensor has no lag in the model; the delay-like start comes from the heater block warming first.' : 'An approximate model is still useful. Its job is to tune, then the tune is checked on real data.'),
          }),
        ],
      },
      {
        id: 'c9-simc', title: 'A documented rule',
        explain: {
          show: (c, s) => `Heater ${fmtN(s.u, 1)} W, P ${sgnN(s.P, 2)} W, I ${sgnN(s.I, 2)} W.`,
          derive: ['SIMC PI rule (Skogestad, 2003) for G = K·e^(−θs)/(τs + 1), with closed-loop time constant τc (τc = θ for a tight but robust tune):', 'Kc = τ / (K·(τc + θ)),   τI = min(τ, 4·(τc + θ)).', 'That is the standard (ISA) form u = Kc·(e + (1/τI)∫e dt). This game’s controller is parallel: u = Kp·e + Ki∫e dt, so Kp = Kc and Ki = Kc/τI. Entering τI where Ki belongs is a classic, costly mistake.', 'Vendor conventions differ again: a dimensionless gain in %output/%span is Kc × (measurement span / output span); reset may be given in repeats per minute = 60/τI.'],
        },
        beats: [
          numeric({
            say: 'Back at the clinic with your model. Apply the SIMC rule with τc = θ.',
            prepare: (ctx) => { const run = flyNow(stepTestCfg()); ctx.store.fit = fitOf(run); ctx.store.simc = simcPI(ctx.store.fit); },
            question: (ctx) => { const f = ctx.store.fit; return `Model: K = ${f.K.toFixed(3)} K/W, τ = ${f.tau.toFixed(1)} s, θ = ${f.theta.toFixed(1)} s. With τc = θ, what is the controller gain Kc?`; },
            value: (ctx) => ctx.store.simc.Kc, tol: { rel: 0.05 }, unit: 'W/K', digits: 2,
            hints: (ctx) => ['Kc = τ / (K·(τc + θ)) and τc = θ.', `= ${ctx.store.fit.tau.toFixed(1)} / (${ctx.store.fit.K.toFixed(3)} × ${(2 * ctx.store.fit.theta).toFixed(1)})`],
            solution: (ctx, v) => `Kc = ${v.toFixed(2)} W/K.`,
          }),
          numeric({
            question: 'Integral time τI = min(τ, 4·(τc + θ))?',
            value: (ctx) => ctx.store.simc.tauI, tol: { rel: 0.05 }, unit: 's', digits: 1,
            hints: (ctx) => [`τ = ${ctx.store.fit.tau.toFixed(1)} s; 4·(τc + θ) = ${(8 * ctx.store.fit.theta).toFixed(1)} s.`],
            solution: (ctx, v) => `τI = ${v.toFixed(1)} s.`,
          }),
          numeric({
            question: 'Convert to this game’s parallel controller. What is Ki?',
            value: (ctx) => ctx.store.simc.Ki, tol: { rel: 0.05 }, unit: 'W/(K·s)', digits: 4,
            hints: () => ['Parallel: u = Kp·e + Ki∫e. Standard: u = Kc(e + (1/τI)∫e). Match the ∫e terms.'],
            solution: (ctx, v) => `Ki = Kc/τI = ${ctx.store.simc.Kc.toFixed(2)} / ${ctx.store.simc.tauI.toFixed(1)} = ${v.toFixed(4)} W/(K·s); Kp = Kc = ${ctx.store.simc.Kc.toFixed(2)} W/K.`,
          }),
          numeric({
            question: (ctx) => 'The clinic’s old panel controller wants a dimensionless gain in % output per % of span. The heater spans 0–60 W, the sensor −10 to 30 °C. What gain do you type in?',
            value: (ctx) => ctx.store.simc.Kc * (40 / 60), tol: { rel: 0.05 }, unit: '%/%', digits: 2,
            hints: () => ['1 K is 100/40 % of the sensor span; 1 W is 100/60 % of the heater span.', 'Kc[%/%] = Kc[W/K] × (40 K / 60 W).'],
            solution: (ctx, v) => `${ctx.store.simc.Kc.toFixed(2)} × 40/60 = ${v.toFixed(2)} %/%.`,
          }),
          fly({
            say: 'Validate on fresh data: a colder night (−14 °C), a setpoint change 4 → 7 °C at 30 s, and the door left open for two minutes at 400 s. Try your SIMC numbers, or tune by hand, and compare.',
            objective: 'Overshoot ≤ 15 % · settle within ±0.3 K inside 250 s · door dip ≤ 1.2 K.',
            setup: () => ({ cfg: freshNight(), scene: thermalScene({ yMin: 1, yMax: 10 }), params: THERMAL_PARAMS, panels: ['height', 'terms', 'thrust'], showMeasured: true }),
            check: (run) => nightCheck(run), record: 'control', compare: { r0: 4, r1: 7, band: 0.3, window: 40 },
            afterPass: (ctx, run) => h('p.small', {}, `SIMC on this night: ${nightCheck(flyNow(freshNight(CASE, { Kp: simcPI(fitOf(flyNow(stepTestCfg()))).Kp, Ki: simcPI(fitOf(flyNow(stepTestCfg()))).Ki }))).msg}`),
          }),
        ],
      },
      {
        id: 'c9-transfer', title: 'Another clinic',
        vars: (rng) => ({ C2: Math.round(40 + rng.next() * 50), R2a: Math.round((0.4 + rng.next() * 0.2) * 100) / 100 }),
        explain: { show: (c, s) => `Case ${fmtN(s.y, 2)} °C.`, derive: ['Same rule, new data: identify, then apply Kc = τ/(K·2θ), τI = min(τ, 8θ), Ki = Kc/τI.'] },
        beats: [
          fly({
            say: (ctx) => 'Transfer: a bigger case in another clinic. Run its step test (30 → 40 W at 60 s).',
            objective: 'Run the step test.',
            setup: (ctx) => ({ cfg: stepTestCfg({ ...CASE, C2: ctx.vars.C2, R2a: ctx.vars.R2a }, { seed: 6 }), scene: thermalScene({ band: false, yMax: 22 }), panels: ['height', 'thrust'], showMeasured: true }),
            check: () => ({ ok: true, msg: 'Recorded.' }), deliver: false,
          }),
          numeric({
            record: 'transfer',
            question: 'Identify the model from this trace and give the SIMC proportional gain Kp (= Kc, τc = θ) for the parallel controller.',
            value: (ctx) => simcPI(fitOf(ctx.lastRun)).Kp, tol: { rel: 0.2 }, unit: 'W/K', digits: 2,
            tolText: 'Tolerance ±20 %: reading 28 % and 63 % points off a noisy trace is approximate.',
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return [`Δy/Δu ≈ ${f.K.toFixed(3)} K/W.`, `t28 ≈ ${f.t28.toFixed(0)} s, t63 ≈ ${f.t63.toFixed(0)} s (step at 60 s).`]; },
            solution: (ctx, v) => { const f = fitOf(ctx.lastRun); return `K = ${f.K.toFixed(3)}, τ = ${f.tau.toFixed(1)} s, θ = ${f.theta.toFixed(1)} s → Kc = τ/(K·2θ) = ${v.toFixed(2)} W/K.`; },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch10', num: 10, title: 'The stability boundary', place: 'Knife ridge', skill: 'Transfer functions, closed-loop poles, critical gain, continuous versus sampled stability.',
    missions: [
      {
        id: 'c10-tf', title: 'Kestrel as an equation',
        explain: {
          show: () => 'Laplace turns the differential equations into algebra: each derivative becomes a factor s.',
          derive: ['m·y″ + b·y′ = F − L (after the hover bias cancels gravity);  τ·F′ + F = u.', 'Transform with zero initial conditions: (m·s² + b·s)·Y = F − L and (τ·s + 1)·F = U.', 'So Y/U = G(s) = 1 / ((m·s² + b·s)(τ·s + 1)) = 1 / (s·(m·s + b)·(τ·s + 1)): poles at 0, −b/m and −1/τ.'],
        },
        beats: [
          choice({
            say: 'Return to the original Kestrel (m 1 kg, b 1.2 N·s/m, τ 0.08 s). Write it as a transfer function from command u to height y.',
            question: 'Which is Kestrel’s transfer function Y(s)/U(s)?',
            options: [{ id: 'right', text: '1 / ((m·s² + b·s)(τ·s + 1))' }, { id: 'nolag', text: '1 / (m·s² + b·s)' }, { id: 'zero', text: '(τ·s + 1) / (m·s² + b·s)' }, { id: 'first', text: '1 / (m·s + b)' }],
            answer: 'right',
            feedback: (ctx, id) => (id === 'right' ? 'Yes: a free integrator (height from speed), the drag pole at −b/m = −1.2 and the motor pole at −1/τ = −12.5.' : id === 'nolag' ? 'That forgets the motor lag τ·F′ + F = u.' : id === 'zero' ? 'The motor lag divides, it does not multiply.' : 'That is speed, not height: one integrator short.'),
          }),
          bridge({
            title: 'Complex poles',
            say: 'Bridge: a pair of poles at −σ ± jω gives a response that oscillates at ω rad/s inside an envelope e^(−σt). Further left decays faster; further from the axis swings faster.',
            min: 0.1, max: 3, step: 0.1, value: 0.6, sliderLabel: 'σ (decay rate, 1/s) with ω = 3 rad/s',
            draw: (g, W, H, v) => { const w = 3; g.strokeStyle = 'rgba(246,234,216,0.3)'; g.beginPath(); g.moveTo(10, H / 2); g.lineTo(W - 10, H / 2); g.stroke(); g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 300; i++) { const t = i / 300 * 8; const y = Math.exp(-v * t) * Math.cos(w * t); const x = 10 + (W - 20) * i / 300; i ? g.lineTo(x, H / 2 - y * (H / 2 - 20)) : g.moveTo(x, H / 2 - y * (H / 2 - 20)); } g.stroke(); g.fillStyle = '#ffd27a'; g.font = '12px system-ui'; g.fillText(`poles −${v.toFixed(1)} ± 3j: ζ = ${(v / Math.hypot(v, w)).toFixed(2)}`, 14, 16); },
            check: { question: 'Poles at −0.5 ± 2j. What is the oscillation period?', value: () => 2 * Math.PI / 2, tol: { rel: 0.03 }, unit: 's', hints: () => ['Period = 2π/ω.'], solution: () => '2π/2 = 3.14 s.' },
          }),
          fly({
            say: 'Close the loop with Push and Brake and move the poles. The pole map updates as you change the gains; the flight shows the matching response.',
            objective: 'Slowest pole real part ≤ −1.5 1/s · damping ζ ≥ 0.6 · then fly to confirm overshoot ≤ 8 % on a 0.5 m step.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0, Ki: 0, Tf: 0.04 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }), scene: scene({ yMin: 1.6, yMax: 3.4 }), params: [{ id: 'Kp', min: 1, max: 30, step: 1 }, { id: 'Kd', min: 0, max: 8, step: 0.5 }] }),
            extraUI: (api) => livePoles(api),
            check: (run) => { const st = poleStats(run.cfg); const os = M.overshoot(run.log, 2, 2.5); const ok = st.slow <= -1.5 && st.zeta >= 0.6 && os <= 8; return { ok, msg: `Slowest pole ${st.slow.toFixed(2)} 1/s, ζ = ${st.zeta.toFixed(2)}; the flight overshot ${os.toFixed(1)} %.${ok ? ' Poles and flight agree.' : st.zeta < 0.6 ? ' Poles too close to the imaginary axis direction: add Brake.' : st.slow > -1.5 ? ' A pole is too close to zero: the response is slow.' : ''}` }; },
            record: 'control',
          }),
        ],
      },
      {
        id: 'c10-critical', title: 'Just below, just above',
        explain: {
          show: (c, s) => `Height ${fmtN(s.y, 3)} m.`,
          derive: ['P control: 1 + Kp·G = 0 ⇒ m·τ·s³ + (m + b·τ)·s² + b·s + Kp = 0.', 'Routh: a cubic a3s³ + a2s² + a1s + a0 is stable iff all coefficients are positive and a2·a1 > a3·a0, i.e. Kp < b·(m + b·τ)/(m·τ).', 'For Kestrel: 1.2 × (1 + 0.096)/0.08 = 16.44 N/m. At the boundary the poles sit on the imaginary axis at ω = √(b/(m·τ)) = 3.87 rad/s.', 'The digital controller holds its command for h seconds — roughly a delay of h/2 — so the sampled loop goes unstable at a lower gain.'],
        },
        beats: [
          numeric({
            record: 'prediction',
            say: 'P-only Kestrel. Before flying, predict where it stops being stable.',
            question: 'Using the Routh condition, predict the critical Kp (continuous model).',
            value: () => droneRouthKp(DRONE_P), tol: { rel: 0.03 }, unit: 'N/m',
            hints: () => ['Characteristic polynomial: m·τ·s³ + (m + b·τ)·s² + b·s + Kp.', 'Stable iff (m + b·τ)·b > m·τ·Kp.'],
            solution: (ctx, v) => `Kp_crit = b(m + bτ)/(mτ) = 1.2 × 1.096 / 0.08 = ${v.toFixed(2)} N/m.`,
          }),
          fly({
            say: 'Test it. Kestrel hovers and gets a 10 cm nudge — small enough that the motor never hits its limits. Fly once just below your prediction and once just above.',
            objective: 'One flight that decays with Kp ≥ 14, and one that grows with Kp ≤ 18.',
            setup: () => ({ cfg: nudgeCfg(15), scene: scene({ yMin: 1.4, yMax: 2.8 }), params: [{ id: 'Kp', min: 10, max: 20, step: 0.5 }], panels: ['height', 'thrust'] }),
            check: (run, ctx) => {
              const tr = swingTrend(run); const kp = run.cfg.ctrl.Kp;
              ctx.store.seen = ctx.store.seen || {};
              if (!tr.grows && kp >= 14) ctx.store.seen.below = kp;
              if (tr.grows && kp <= 18) ctx.store.seen.above = kp;
              const ok = ctx.store.seen.below != null && ctx.store.seen.above != null;
              return { ok, pending: !ok, msg: `Kp ${kp}: swing ${(tr.a1 * 100).toFixed(1)} cm early → ${(tr.a2 * 100).toFixed(1)} cm late, ${tr.grows ? 'GROWING' : 'decaying'}. ${ok ? `Bracketed between ${ctx.store.seen.below} and ${ctx.store.seen.above}.` : ctx.store.seen.below != null ? 'Now find one that grows.' : ctx.store.seen.above != null ? 'Now find one that decays.' : ''}` };
            },
            record: 'control',
          }),
          predict({
            id: 'sampled', askBefore: true,
            say: 'Now the relay updates only every h = 0.05 s. Same nudge, Kp = 13 — comfortably below the 16.44 your Routh test predicted.',
            setup: () => ({ cfg: nudgeCfg(13, 0.05), scene: scene({ yMin: 1.2, yMax: 3 }), panels: ['height', 'thrust'] }),
            question: 'What will the swing do?',
            options: [{ id: 'decay', text: 'Decay: 13 is below the critical gain' }, { id: 'grow', text: 'Grow' }],
            outcome: (run) => (swingTrend(run).grows ? 'grow' : 'decay'),
            reveal: (ctx, run) => { const tr = swingTrend(run); return `Swing ${(tr.a1 * 100).toFixed(1)} cm → ${(tr.a2 * 100).toFixed(1)} cm. The sampled-loop analysis puts the boundary at ${criticalKp('drone', DRONE_P, { Kp: 1, h: 0.05 }, { discrete: true }).toFixed(2)} N/m for h = 0.05 s (and ${criticalKp('drone', DRONE_P, { Kp: 1, h: 0.01 }, { discrete: true }).toFixed(2)} for h = 0.01 s), not 16.44.`; },
          }),
          choice({
            question: 'Why is the sampled boundary lower than the continuous one?',
            options: [{ id: 'hold', text: 'Holding the command between samples acts like an extra delay of about h/2, adding phase lag at the oscillation frequency' }, { id: 'noise', text: 'Sampling adds noise' }, { id: 'gain', text: 'Sampling raises the plant gain' }],
            answer: 'hold',
            feedback: (ctx, id) => (id === 'hold' ? `Yes. At ω ≈ 3.9 rad/s, h/2 = 0.025 s of delay costs ${(3.87 * 0.025 * 180 / Math.PI).toFixed(1)}° of phase — enough to lower the critical gain by a quarter.` : 'Look at the gain: unchanged. The difference is timing.'),
          }),
        ],
      },
      {
        id: 'c10-transfer', title: 'A different airframe',
        vars: (rng) => ({ m: Math.round((0.8 + rng.next() * 0.8) * 100) / 100, b: Math.round((0.8 + rng.next() * 1.0) * 100) / 100, tau: Math.round((0.05 + rng.next() * 0.1) * 1000) / 1000 }),
        explain: { show: () => 'Kp_crit = b(m + bτ)/(mτ) for any airframe of this form.', derive: ['The same Routh condition; only the numbers change.'] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `Transfer: a cargo airframe with m = ${ctx.vars.m} kg, b = ${ctx.vars.b} N·s/m, motor lag τ = ${ctx.vars.tau} s.`,
            question: 'Predict its continuous-model critical Kp under P control.',
            value: (ctx) => criticalKp('drone', { m: ctx.vars.m, b: ctx.vars.b, tau: ctx.vars.tau, g: G }, { Kp: 1, Ki: 0, Kd: 0, h: 0.01 }), tol: { rel: 0.04 }, unit: 'N/m',
            hints: () => ['Kp_crit = b(m + bτ)/(mτ).'],
            solution: (ctx, v) => `${ctx.vars.b} × (${ctx.vars.m} + ${ctx.vars.b} × ${ctx.vars.tau}) / (${ctx.vars.m} × ${ctx.vars.tau}) = ${v.toFixed(2)} N/m (pole analysis agrees).`,
          }),
        ],
      },
    ],
  },

  {
    id: 'ch11', num: 11, title: 'The storm spectrum', place: 'Storm gap', skill: 'Frequency response, Bode plots, bandwidth, gain and phase margins, sensitivity S and complementary sensitivity T.',
    missions: [
      {
        id: 'c11-spectrum', title: 'Which gusts get through?',
        explain: {
          show: (c, s) => `Load now ${sgnN(s.load, 2)} N.`,
          derive: ['A sinusoidal load A·sin(ωt) on a stable linear loop produces, after transients, a height wobble of amplitude A·|Y/L(jω)| at the same frequency.', 'Y/L = Gd·S where Gd is the plant from force to height and S = 1/(1 + L) is the sensitivity. Integral action makes S small at low frequency; the plant’s inertia makes Gd small at high frequency; in between, gusts get through.'],
        },
        beats: [
          predict({
            id: 'storm', askBefore: true,
            say: 'The storm gap pushes in waves. Tune: Kp 8, Ki 2, Kd 3. A ±2 N sinusoidal gust can come slowly (0.05 Hz), at 0.3 Hz, or fast (3 Hz).',
            setup: () => ({ cfg: stormCfg(0.3), scene: scene({ time: 'storm', yMin: 1.4, yMax: 2.6 }), panels: ['height', 'thrust'] }),
            question: 'Which frequency will shake Kestrel the most?',
            options: [{ id: '0.05', text: 'Slow waves, 0.05 Hz' }, { id: '0.3', text: 'Medium, 0.3 Hz' }, { id: '3', text: 'Fast, 3 Hz' }],
            outcome: () => { const a = ['0.05', '0.3', '3'].map((f) => [f, ampOf(flyNow(stormCfg(Number(f))))]); return a.sort((x, y) => y[1] - x[1])[0][0]; },
            reveal: () => { const a = [0.05, 0.3, 3].map((f) => `${f} Hz → ±${(ampOf(flyNow(stormCfg(f))) * 100).toFixed(1)} cm`); return `Measured wobble: ${a.join(', ')}. Slow waves are cancelled by integral action; fast waves are filtered by Kestrel’s inertia; the middle gets through.`; },
          }),
          fly({
            say: 'Map the spectrum yourself. Change the gust frequency, fly, and watch your measured points land on the Bode curve of |Y/L|.',
            objective: 'Fly at least three frequencies spanning a factor of 10.',
            setup: () => ({ cfg: stormCfg(0.1), scene: scene({ time: 'storm', yMin: 1.4, yMax: 2.6 }), params: ['fdist'], panels: ['height', 'thrust'], mutate: sineMutate }),
            extraUI: (api) => liveBode(api, { f: () => api.fv.currentCfg().meta?.f ?? 0.3 }),
            check: (run, ctx) => {
              const f = run.cfg.meta.f, amp = ampOf(run);
              const pts = ctx.store.points = (ctx.store.points || []).filter((p) => p.f !== f).concat([{ f, amp }]);
              const bd = bode('drone', DRONE_P, run.cfg.ctrl, { wMin: 2 * Math.PI * f, wMax: 2 * Math.PI * f * 1.0001, n: 2 })[0];
              const fs = pts.map((p) => p.f); const span = Math.max(...fs) / Math.min(...fs);
              const ok = pts.length >= 3 && span >= 10;
              return { ok, pending: !ok, msg: `${f} Hz: measured ±${(amp * 100).toFixed(2)} cm; Bode predicts ±${(2 * bd.magYd * 100).toFixed(2)} cm. Frequencies flown: ${fs.sort((a, b) => a - b).join(', ')} Hz${ok ? '.' : ' — keep going.'}` };
            },
          }),
          numeric({
            question: 'From the Bode curve of |Y/L| for this tune, at what frequency (Hz) are gusts amplified most?',
            value: () => { const pts = bode('drone', DRONE_P, { Kp: 8, Ki: 2, Kd: 3, Tf: 0.04, h: 0.01 }, { wMin: 0.1, wMax: 100, n: 600 }); const best = pts.reduce((a, p) => (p.magYd > a.magYd ? p : a)); return best.w / (2 * Math.PI); },
            tol: { rel: 0.3 }, unit: 'Hz', digits: 2,
            hints: () => ['Find the peak of the orange curve, read ω in rad/s, divide by 2π.'],
            solution: (ctx, v) => `The peak is near ${v.toFixed(2)} Hz (${(v * 2 * Math.PI).toFixed(2)} rad/s).`,
          }),
        ],
      },
      {
        id: 'c11-tradeoff', title: 'Rejection, noise, robustness',
        explain: {
          show: (c, s) => `Command ${fmtN(s.u, 2)} N.`,
          derive: ['S + T = 1. Pushing |S| down (better rejection) at some frequencies pushes it up elsewhere (the waterbed effect); its peak Ms is a robustness measure: the Nyquist curve stays at least 1/Ms from −1.', 'T = L/(1 + L) maps sensor noise to height, and C·S maps noise to the motor command. More gain at high frequency = more chatter.', 'Ms ≤ 1.7 guarantees a gain margin ≥ Ms/(Ms − 1) ≈ 2.4 and a phase margin ≥ 2·asin(1/(2Ms)) ≈ 34°.'],
        },
        beats: [
          fly({
            say: 'Defend the trade: a ±2 N storm at 0.3 Hz, a 1 cm noisy altimeter, and the chief engineer’s robustness rule.',
            objective: 'Wobble at 0.3 Hz ≤ ±20 cm · command noise std ≤ 2.1 N · peak sensitivity Ms ≤ 1.7.',
            setup: () => ({ cfg: stormCfg(0.3, { Kp: 4, Ki: 0.5, Kd: 2 }, { noise: 0.01 }), scene: scene({ time: 'storm', yMin: 1.2, yMax: 2.8 }), params: [{ id: 'Kp', min: 4, max: 16, step: 1 }, { id: 'Ki', min: 0, max: 8, step: 1 }, { id: 'Kd', min: 1, max: 6, step: 0.5 }], panels: ['height', 'terms', 'thrust'], mutate: sineMutate }),
            extraUI: (api) => liveBode(api, { key: 'magS', label: '|S|', f: 0.3 }),
            check: (run) => {
              const amp = ampOf(run); const sd = M.stdIn(run.log, 'u', 4, run.cfg.duration); const mg = margins('drone', DRONE_P, run.cfg.ctrl);
              const fails = [];
              if (amp > 0.2) fails.push(`wobble ±${(amp * 100).toFixed(1)} cm`);
              if (sd > 2.1) fails.push(`command noise ${sd.toFixed(2)} N`);
              if (mg.Ms > 1.7) fails.push(`Ms ${mg.Ms.toFixed(2)} (fragile)`);
              return { ok: !fails.length, msg: `Wobble ±${(amp * 100).toFixed(1)} cm, command noise ${sd.toFixed(2)} N, Ms ${mg.Ms.toFixed(2)}, phase margin ${mg.pm.toFixed(0)}°.${fails.length ? ` Over the limit: ${fails.join(', ')}.` : ''}` };
            },
            record: 'control', compare: { r1: 2 },
          }),
          choice({
            question: (ctx) => { const r = ctx.lastRun; const c = r?.cfg?.ctrl ?? { Kp: 12, Ki: 4, Kd: 4 }; const hot = { ...c, Kp: c.Kp + 4, Ki: c.Ki + 2 }; const mg = margins('drone', DRONE_P, hot); return `Someone proposes raising Kp by 4 and Ki by 2 from your tune to cut the wobble further. The analysis gives Ms = ${mg.Ms.toFixed(2)} and a phase margin of ${mg.pm.toFixed(0)}° for that. What do you tell them?`; },
            options: [{ id: 'trade', text: 'The wobble would shrink, but robustness drops: a modest model error or extra delay could make it ring or go unstable' }, { id: 'free', text: 'Do it: more gain is always better' }, { id: 'noeffect', text: 'It would make no difference to the wobble' }],
            answer: 'trade',
            feedback: (ctx, id) => (id === 'trade' ? 'That is the trade: rejection at 0.3 Hz is bought with sensitivity near crossover. The margin is your insurance against the model being wrong.' : 'Check the margins: the waterbed pushes |S| up near crossover.'),
          }),
        ],
      },
      {
        id: 'c11-margin', title: 'How much delay can it take?',
        vars: (rng) => ({ Kp: [6, 8, 10][rng.int(0, 2)], Kd: [2.5, 3, 3.5][rng.int(0, 2)] }),
        explain: { show: () => 'Delay tolerance = phase margin / crossover frequency.', derive: ['A delay θ multiplies L by e^(−jωθ): same gain, phase lag ωθ. At crossover the loop can absorb a phase lag equal to the phase margin: θmax = PM (rad) / ωc.', 'This is a linear estimate; the true boundary can differ a little because crossover itself moves as the phase changes elsewhere.'] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `Transfer: a PD tune with Kp = ${ctx.vars.Kp}, Kd = ${ctx.vars.Kd}. The Lab’s analysis gives the margins below.`,
            question: (ctx) => { const mg = margins('drone', DRONE_P, { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Tf: 0.04, h: 0.01 }); return `Phase margin ${mg.pm.toFixed(1)}° at ωc = ${mg.wc.toFixed(2)} rad/s. Estimate the largest relay delay (in seconds) before the loop loses stability.`; },
            value: (ctx) => { const mg = margins('drone', DRONE_P, { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Tf: 0.04, h: 0.01 }); return (mg.pm * Math.PI / 180) / mg.wc; },
            tol: { rel: 0.05 }, unit: 's', digits: 3,
            hints: () => ['Convert degrees to radians, then divide by ωc.'],
            solution: (ctx, v) => `θmax ≈ ${v.toFixed(3)} s.`,
            after: (ctx, v) => { const c = (d) => drone({ ctrl: { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Ki: 0 }, target: { r0: 2.1 }, init: { y: 2, Fmatch: true }, duration: 20, actuator: { delay: Math.round(d * 100) / 100 } }); const lo = swingTrend(flyNow(c(v * 0.8))), hi = swingTrend(flyNow(c(v * 1.25))); return `Checked in flight: with ${(Math.round(v * 0.8 * 100) / 100).toFixed(2)} s of delay the swing ${lo.grows ? 'grows' : 'decays'}; with ${(Math.round(v * 1.25 * 100) / 100).toFixed(2)} s it ${hi.grows ? 'grows' : 'decays'}.`; },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch12', num: 12, title: 'The chief engineer', place: 'Summit hospital', skill: 'Cascade control, gain scheduling, bumpless manual-to-auto transfer, and knowing when a simpler controller is enough.',
    missions: [
      {
        id: 'c12-cascade', title: 'Two loops',
        explain: {
          show: (c, s) => s.vRef != null ? `Outer loop asks for ${sgnN(s.vRef, 2)} m/s; Kestrel moves at ${sgnN(s.v, 2)} m/s.` : `Single loop: P ${sgnN(s.P, 2)} N, D ${sgnN(s.D, 2)} N.`,
          derive: ['Cascade: the outer loop turns height error into a requested climb speed, clamped to ±vmax; the inner loop turns speed error into thrust with PI.', 'The clamp is a speed limit you can state in physical terms, and the inner integrator carries the payload weight so the outer loop does not need memory.', 'The inner loop must be clearly faster than the outer, or the two fight.'],
        },
        beats: [
          fly({
            say: 'The summit hospital wants a 6 m climb with a 0.3 kg parcel, but its vaccine must never travel faster than 2 m/s. Compare the single PID with a cascade.',
            objective: 'Climb rate ≤ 2.0 m/s · overshoot ≤ 0.1 m · hold 6 ± 0.1 m for 1 s by 7 s.',
            setup: () => ({ cfg: climbCfg(), scene: scene({ time: 'day', yMin: -0.4, yMax: 7.5, band: { half: 0.1 }, deadline: 7 }), choices: ['structure'], params: [{ id: 'vMax', min: 0.5, max: 4, step: 0.25 }, { id: 'KpO', min: 0.5, max: 4, step: 0.5 }], panels: ['height', 'terms', 'thrust'] }),
            check: (run) => { const vmax = Math.max(...run.log.map((p) => p.v)); const os = M.peak(run.log).y - 6; const hd = M.hold(run.log, 6, 0.1, 1, 7); const ok = vmax <= 2 && os <= 0.1 && hd.ok; return { ok, holdOk: hd.ok, msg: `${run.cfg.ctrl.structure === 'cascade' ? 'Cascade' : 'Single PID'}: top speed ${vmax.toFixed(2)} m/s, overshoot ${Math.max(0, os).toFixed(2)} m, ${hd.ok ? `hold from ${hd.start.toFixed(2)} s` : 'no hold by 7 s'}.`, marks: hd.ok ? [{ t: hd.start, label: 'hold', kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 6, band: 0.1 }), record: 'control', compare: { r1: 6 },
          }),
          choice({
            question: 'Why does the cascade meet the speed limit when the single PID does not?',
            options: [{ id: 'clamp', text: 'Its outer loop requests a speed, and that request is clamped to vmax; the inner loop then holds that speed' }, { id: 'gain', text: 'It simply has lower gains' }, { id: 'ff', text: 'It uses feedforward' }],
            answer: 'clamp',
            feedback: (ctx, id) => (id === 'clamp' ? 'Yes: the constraint lives in a signal you control. A single PID only sees height error, so its speed is whatever the dynamics produce.' : 'Compare the flights: the single PID could only limit speed by being slow everywhere.'),
          }),
        ],
      },
      {
        id: 'c12-schedule', title: 'Schedule the gains',
        explain: {
          show: (c, s) => `Gain scale ${fmtN(s.sc ?? 1, 2)} (estimated mass / nominal mass).`,
          derive: ['A heavier drone accelerates less for the same force, so the same gains give a slower, less damped loop.', 'Scheduling multiplies P, I and D by m_est/m_nom, so the loop behaves as designed for each payload — if the estimate is right. Feedforward carries the extra weight.'],
        },
        beats: [
          fly({
            say: 'Parcels range from nothing to 0.8 kg, and the hospital wants each one on the ledge fast. The dispatcher knows each mass. The tune (Kp 8, Kd 3, Ki 0, with payload feedforward) is judged on all three parcels.',
            objective: 'For 0, 0.4 and 0.8 kg: overshoot ≤ 8 % and settled within 5 cm by 1.2 s (held 1 s) on a 0.5 m step.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 0, schedule: false }, params: { payload: 0.8 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }), scene: scene({ yMin: 1.6, yMax: 3.1 }), choices: ['schedule'], params: [{ id: 'Kd', min: 1, max: 6, step: 0.5 }], mutate: (c) => { const mp = c.params.payload; c.ctrl = { ...c.ctrl, mNominal: 1, mEstimate: 1 + mp, ff: mp * G }; } }),
            check: (run) => {
              const rs = scheduleRuns(run.cfg);
              const rows = rs.map(({ mp, run: r }) => ({ mp, os: M.overshoot(r.log, 2, 2.5), hd: M.hold(r.log, 2.5, 0.05, 1, 2.2) }));
              const ok = rows.every((r) => r.os <= 8 && r.hd.ok);
              return { ok, msg: rows.map((r) => `${r.mp} kg: overshoot ${r.os.toFixed(1)} %, ${r.hd.ok ? `settled ${r.hd.start.toFixed(2)} s` : 'not settled by 1.2 s'}`).join(' · ') + (run.cfg.ctrl.schedule ? ' (scheduled)' : ' (fixed gains)') };
            },
            record: 'control',
          }),
          choice({
            question: 'The dispatcher writes 0.4 kg but the parcel is really 0.8 kg. What does the scheduled controller do?',
            options: [{ id: 'detuned', text: 'It behaves like an unscheduled controller tuned for the wrong mass: underdamped, and feedback must carry the missing weight' }, { id: 'perfect', text: 'Nothing changes: scheduling makes it immune' }, { id: 'crash', text: 'It becomes unstable immediately' }],
            answer: 'detuned',
            feedback: (ctx, id) => { const c = drone({ ctrl: { Kp: 8, Kd: 3, Ki: 0, schedule: true, mNominal: 1, mEstimate: 1.4, ff: 0.4 * G }, params: { payload: 0.8 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }); const r = flyNow(c); return id === 'detuned' ? `Right — simulated: overshoot ${M.overshoot(r.log, 2, 2.5).toFixed(1)} % and it settles ${M.finalError(r.log, 1).toFixed(3)} m low with no integral action. A schedule is only as good as its scheduling variable.` : `Simulated: overshoot ${M.overshoot(r.log, 2, 2.5).toFixed(1)} %, final error ${M.finalError(r.log, 1).toFixed(3)} m.`; },
          }),
        ],
      },
      {
        id: 'c12-handover', title: 'Hand it over smoothly',
        explain: {
          show: (c, s) => `Mode ${s.mode}. Command ${fmtN(s.u, 2)} N; I ${sgnN(s.I, 2)} N.`,
          derive: ['In manual mode the integrator tracks: I = u_manual − (hover + ff + P + D). At the switch, the automatic output equals the manual one — no bump.', 'Without tracking, I starts at whatever it held (here 0) and the command jumps by the difference.'],
        },
        beats: [
          fly({
            say: 'A rescuer flies Kestrel by hand at 1.5 m, carrying 0.3 kg, then hands over to the autopilot at 3 s.',
            objective: 'At the handover: thrust must not jump by more than 0.5 N and Kestrel must stay within 5 cm.',
            setup: () => ({ cfg: handoverCfg(), scene: scene({ yMin: 0.8, yMax: 2.2, band: { half: 0.05 } }), choices: ['bumpless'], panels: ['height', 'terms', 'thrust'] }),
            check: (run) => { const i = run.log.findIndex((p) => p.t >= 3); const jump = Math.abs(run.log[i].u - run.log[i - 1].u); const lo = M.trough(run.log, { t0: 3 }).y, hi = M.peak(run.log, { t0: 3 }).y; const ok = jump <= 0.5 && lo >= 1.45 && hi <= 1.55; return { ok, msg: `Thrust jump at the switch ${jump.toFixed(2)} N; height after ${lo.toFixed(3)}–${hi.toFixed(3)} m.`, marks: [{ t: 3, label: 'handover', kind: 'switch' }] }; },
            record: 'control',
          }),
        ],
      },
      {
        id: 'c12-simplest', title: 'Enough controller',
        vars: (rng) => ({ kind: rng.next() < 0.5 ? 'calm' : 'windy' }),
        explain: { show: () => 'Each extra piece of a controller has a cost: tuning effort, failure modes, and things to explain to the next engineer.', derive: ['Integral action is needed only when there is a persistent force the hover trim does not know. A cascade earns its place when there is an inner variable worth constraining (speed) or a fast inner disturbance.'] },
        beats: [
          info({
            say: (ctx) => `Transfer: the chief engineer asks for the simplest controller that meets a ${ctx.vars.kind === 'calm' ? 'calm-day' : 'windy-day (a steady 1.5 N downdraft from 4 s)'} spec: 0.5 m step, overshoot ≤ 10 %, final error ≤ 3 cm, hold within 5 cm for 1 s by 4 s.`,
            body: (ctx) => { const sp = archSpec(ctx.vars.kind); return [h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 'controller'), h('th', {}, 'overshoot'), h('th', {}, 'final error'), h('th', {}, 'hold by 4 s'))), h('tbody', {}, ...ARCHS.map((a) => { const r = flyNow(sp.cfg(a.ctrl)); const hd = M.hold(r.log, 2.5, 0.05, 1, 4); return h('tr', {}, h('th', {}, a.text), h('td', {}, `${M.overshoot(r.log, 2, 2.5).toFixed(1)} %`), h('td', {}, `${(M.finalError(r.log, 1) * 100).toFixed(1)} cm`), h('td', {}, hd.ok ? `from ${hd.start.toFixed(2)} s` : 'no')); }))), h('p.small', {}, 'Every row is a simulated flight of the spec.')]; },
          }),
          choice({
            record: 'transfer',
            question: 'Which is the simplest controller that meets the spec?',
            options: ARCHS.map((a) => ({ id: a.id, text: a.text })),
            answer: (ctx) => simplestPassing(ctx.vars.kind),
            feedback: (ctx, id, ans) => (id === ans ? `Yes. ${ans === 'pd' ? 'With no persistent load the hover trim is right, so memory adds nothing but overshoot risk.' : ans === 'pid' ? 'The steady downdraft needs memory; a cascade adds nothing this spec asks for.' : 'Check the table again.'}` : 'Read the table: which is the least complex row that meets every limit?'),
          }),
        ],
      },
    ],
  },
];
void clear; void fmt; void continueBtn;
