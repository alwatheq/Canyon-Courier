// الباب الرابع: التصميم والضبط، على الفصلين الرابع والخامس من كتاب أستروم وهاغلوند (1995).
// ثلاثة فصول: طريقة زيغلر ونيكولز (zn)، وضبط لامدا وفخ حذف القطب (lambda)، وطريقة كابا-تاو (kappa).
// كل قاعدة ضبط مكتوبة هنا مرة واحدة (RULES)، ومختبَرة في tests/book-design.test.mjs على أرقام الكتاب
// وعلى أرقام الملخص المحسوبة. كل جواب مصحَّح يأتي من الطيرة أو من التحليل الخطي (margins) لا من نص ثابت.
// Conventions: docs/STYLE_AR.md; reference chapter: extra.js (F1).

import { h, setRich } from '../../ui/dom.js';
import { fly, predict, choice, numeric, info, bridge } from '../../ui/beats.js';
import { scene, M, fmtN, flyNow } from './common.js';
import { margins, loopAt, C } from '../../sim/analysis.js';
import { L } from '../../i18n.js';

const tx = String.raw;
const FONT = '12px "IBM Plex Sans Arabic", system-ui';
// paras may be a function, so that lessons quoting simulated numbers compute them when shown, not at import.
const lesson = (say, paras, extra = {}) => info({ say, body: () => (typeof paras === 'function' ? paras() : paras).map((p) => h('p.lesson', {}, p)), ...extra });

// =================================================================================================
// RULES: the tuning formulas of chapters 4 and 5, written once. Standard (ISA) form
//   u = K (b·r − y) + (K/Ti)∫e dt − K·Td·dy/dt,
// converted to the game's parallel controller by toCtrl(). Ideal derivative (Tf = 0) unless stated:
// the book's figures do not state N, and the digest's computed regression values assume N → ∞.
// =================================================================================================
const H = 0.02;   // controller sample period for every process flight in this part

export const RULES = {
  // Standard form → the game's parallel controller (k = K, ki = K/Ti, kd = K·Td).
  toCtrl({ K, Ti = Infinity, Td = 0, b = 1 }, extra = {}) {
    return { Kp: K, Ki: Number.isFinite(Ti) && Ti > 0 ? K / Ti : 0, Kd: K * Td, Tf: 0, bw: b, h: H, hoverBias: 0, ...extra };
  },
  // Table 4.1: Ziegler–Nichols step-response method (a = intercept of the steepest tangent, L = apparent dead time).
  znStep(a, L, type = 'PID') {
    if (type === 'P') return { K: 1 / a };
    if (type === 'PI') return { K: 0.9 / a, Ti: 3 * L };
    return { K: 1.2 / a, Ti: 2 * L, Td: L / 2 };
  },
  // Table 4.2: Ziegler–Nichols frequency-response method.
  znFreq(Ku, Tu, type = 'PID') {
    if (type === 'P') return { K: 0.5 * Ku };
    if (type === 'PI') return { K: 0.4 * Ku, Ti: 0.8 * Tu };
    return { K: 0.6 * Ku, Ti: 0.5 * Tu, Td: 0.125 * Tu };
  },
  // Table 4.3: Chien–Hrones–Reswick, load-disturbance response (0 % or 20 % overshoot).
  chrLoad(a, L, type = 'PID', os = 0) {
    if (os === 0) return type === 'PI' ? { K: 0.6 / a, Ti: 4 * L } : { K: 0.95 / a, Ti: 2.4 * L, Td: 0.42 * L };
    return type === 'PI' ? { K: 0.7 / a, Ti: 2.3 * L } : { K: 1.2 / a, Ti: 2 * L, Td: 0.42 * L };
  },
  // Table 4.8: Cohen–Coon, with the PI coefficient 0.092 (the extracted 0.92 is a misprint: digest flag 1).
  cohenCoon(a, tau, L, type = 'PID') {
    const r = tau / (1 - tau);
    if (type === 'PI') return { K: (0.9 / a) * (1 + 0.092 * r), Ti: ((3.3 - 3.0 * tau) / (1 + 1.2 * tau)) * L };
    return { K: (1.35 / a) * (1 + 0.18 * r), Ti: ((2.5 - 2.0 * tau) / (1 - 0.39 * tau)) * L, Td: ((0.37 - 0.37 * tau) / (1 - 0.81 * tau)) * L };
  },
  // λ-tuning, PI form (eq. 4.35 with e^{−sL} ≈ 1 − sL; equal to IMC with T_f = λT): K = T/(Kp(L + λT)), Ti = T.
  lambdaPI({ Kp = 1, T, L }, lambda) { return { K: T / (Kp * (L + lambda * T)), Ti: T }; },
  // Haalman (eq. 4.40–4.41): target loop (2/(3Ls)) e^{−sL}; on an FOTD this gives K = 2T/(3 Kp L), Ti = T.
  haalmanPI({ Kp = 1, T, L }) { return { K: (2 * T) / (3 * Kp * L), Ti: T }; },
  // The exact predictive PI (PPI) sensitivity S = 1 − e^{−sL}/(1 + sλT) depends only on x = λT/L.
  ppiMs(x) {
    let m = 0;
    for (let i = 0; i <= 40000; i++) {
      const w = 1e-3 * 1e6 ** (i / 40000);          // ω·L from 0.001 to 1000
      const q = C.div(C.exp([0, -w]), [1, w * x]);
      m = Math.max(m, C.abs(C.sub([1, 0], q)));
    }
    return m;
  },
  // Chapter 5, KT (kappa–tau) fits f(x) = a0·exp(a1·x + a2·x²). Coefficients [a0, a1, a2] by Ms target.
  KT: {
    stepPI: { 1.4: { aK: [0.29, -2.7, 3.7], TiL: [8.9, -6.6, 3.0], b: [0.81, 0.73, 1.9] }, 2: { aK: [0.78, -4.1, 5.7], TiL: [8.9, -6.6, 3.0], b: [0.44, 0.78, -0.45] } },
    stepPID: { 1.4: { aK: [3.8, -8.4, 7.3], TiL: [5.2, -2.5, -1.4], TdL: [0.89, -0.37, -4.1], b: [0.40, 0.18, 2.8] }, 2: { aK: [8.4, -9.6, 9.8], TiL: [3.2, -1.5, -0.93], TdL: [0.86, -1.9, -0.44], b: [0.22, 0.65, 0.051] } },
    freqPI: { 1.4: { KKu: [0.053, 2.9, -2.6], TiTu: [0.90, -4.4, 2.7], b: [1.1, -0.0061, 1.8] }, 2: { KKu: [0.13, 1.9, -1.3], TiTu: [0.90, -4.4, 2.7], b: [0.48, 0.40, -0.17] } },
    freqPID: { 1.4: { KKu: [0.33, -0.31, -1.0], TiTu: [0.76, -1.6, -0.36], TdTu: [0.17, -0.46, -2.1], b: [0.58, -1.3, 3.5] }, 2: { KKu: [0.72, -1.6, 1.2], TiTu: [0.59, -1.3, 0.38], TdTu: [0.15, -1.4, 0.56], b: [0.25, 0.56, -0.12] } },
  },
  ktf([a0, a1, a2], x) { return a0 * Math.exp(a1 * x + a2 * x * x); },
  // Tables 5.1/5.2: step data (a, L, τ) → K, Ti, Td, b.
  ktStep({ a, L, tau }, Ms = 2, type = 'PID') {
    const t = RULES.KT[type === 'PI' ? 'stepPI' : 'stepPID'][Ms], f = (c) => RULES.ktf(c, tau);
    const out = { K: f(t.aK) / a, Ti: f(t.TiL) * L, b: f(t.b) };
    if (type !== 'PI') out.Td = f(t.TdL) * L;
    return out;
  },
  // Tables 5.5/5.6: frequency data (Ku, Tu, κ) → K, Ti, Td, b.
  ktFreq({ Ku, Tu, kappa }, Ms = 2, type = 'PID') {
    const t = RULES.KT[type === 'PI' ? 'freqPI' : 'freqPID'][Ms], f = (c) => RULES.ktf(c, kappa);
    const out = { K: f(t.KKu) * Ku, Ti: f(t.TiTu) * Tu, b: f(t.b) };
    if (type !== 'PI') out.Td = f(t.TdTu) * Tu;
    return out;
  },
  // Normalized dead time and gain ratio (chapter 2, used in chapters 4–5).
  tau: (L, T) => L / (L + T),
  kappa: (Ku, Kp = 1) => 1 / (Kp * Ku),
  // Chapter 5 §5.6 classification by τ: lag-dominated, balanced (PID's home ground), delay-dominated.
  classify: (tau) => (tau < 0.1 ? 'lag' : tau <= 0.7 ? 'balanced' : 'delay'),
  // Chapter 4 §4.3: the Ziegler–Nichols cases (boundaries τ ≈ 0.15 and 0.4).
  znCase: (tau) => (tau < 0.15 ? 1 : tau <= 0.4 ? 2 : 3),
  // Second-order closed loop: decay ratio d and overshoot o from ζ (eqs. 4.17–4.18).
  decayOfZeta: (z) => Math.exp((-2 * Math.PI * z) / Math.sqrt(1 - z * z)),
  overshootOfZeta: (z) => Math.exp((-Math.PI * z) / Math.sqrt(1 - z * z)),
  // Ms of the pure-I second-order loop (§4.2; exact for that case only, digest flag 11).
  msOfZeta(z) { const q = Math.sqrt(1 + 8 * z * z); return Math.sqrt((1 + 8 * z * z + (1 + 4 * z * z) * q) / (1 + 8 * z * z + (4 * z * z - 1) * q)); },
};


// ---- the process plant: K e^{−sL}/(1 + sT)^n ------------------------------------------------------
// p = { K, T, n, L }. The dead time is the actuator delay, as in src/sim/plants.js. The valve limits
// (±20) are wide enough that no stable tuning in this part saturates, so the linear analysis applies.
const PP = (p) => ({ K: p.K ?? 1, T: p.T ?? 1, n: p.n ?? 1 });
export function procCfg(p, ctrl = {}, o = {}) {
  return {
    plant: 'process', params: { ...PP(p), uMin: -(o.uLim ?? 20), uMax: o.uLim ?? 20 }, actuator: { delay: p.L ?? 0 },
    ctrl: { Kp: 0, Ki: 0, Kd: 0, Tf: 0, hoverBias: 0, ...ctrl, h: H },
    target: { r0: 0, steps: o.tSp === null ? [] : [{ t: o.tSp ?? 1, r: o.r1 ?? 1 }] }, init: { y: 0 },
    duration: o.dur ?? 60, physicsDt: H, fineDt: H, seed: 1,
    disturbances: o.tL != null ? [{ type: 'load', t0: o.tL, F: o.F ?? 1 }] : [],
    meta: { ...(o.meta || {}) },
  };
}
// Open-loop unit step at t = 0 (the controller only feeds u = 1 forward).
export function stepCfg(p, dur) { return procCfg(p, { ff: 1 }, { tSp: null, dur }); }
// A standard-form tune (K, Ti, Td, b) flown on a process; Ti and Td ride along in ctrl for the sliders.
export function stdCfg(p, std, o = {}) { return procCfg(p, { ...RULES.toCtrl(std), Ti: std.Ti ?? 0, Td: std.Td ?? 0 }, o); }
// What the panel's K, Ti, Td sliders mean: ki = K/Ti, kd = K·Td.
export const stdMutate = (c) => { const K = c.ctrl.Kp, Ti = c.ctrl.Ti, Td = c.ctrl.Td ?? 0; c.ctrl.Ki = Ti > 0 ? K / Ti : 0; c.ctrl.Kd = K * Td; };

// Exact frequency data of the process: ultimate gain, period and frequency (phase −180°).
export function ultimate(p) {
  const { T, n } = PP(p), L = p.L ?? 0;
  const ph = (w) => -n * Math.atan(w * T) - w * L;
  let lo = 1e-6, hi = 1;
  while (ph(hi) > -Math.PI) { hi *= 2; if (hi > 1e6) return { Ku: Infinity, Tu: NaN, wu: NaN }; }
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (ph(m) > -Math.PI) lo = m; else hi = m; }
  const wu = (lo + hi) / 2;
  const mag = C.abs(loopAt('process', PP(p), { Kp: 1, Ki: 0, Kd: 0, Tf: 0 }, wu, L).G);
  return { Ku: 1 / mag, Tu: (2 * Math.PI) / wu, wu };
}
// Maximum sensitivity of the continuous loop, from the same analysis the Lab uses. It is only
// meaningful for a stable loop; grade() checks stability on the flight before it trusts this number.
export const msOf = (p, ctrl) => margins('process', PP(p), ctrl, p.L ?? 0).Ms;
// The loop value L(iω) = G(iω) C(iω) at one frequency (complex [re, im]).
export const loopValue = (p, ctrl, w) => loopAt('process', PP(p), ctrl, w, p.L ?? 0).L;

// Steepest tangent of a recorded step response (ZN step method), and the 63 % lag of chapter 5.
export function stepFeatures(log, du = 1) {
  let best = { s: -Infinity, i: 1 };
  for (let i = 1; i < log.length - 1; i++) {
    const s = (log[i + 1].y - log[i - 1].y) / (log[i + 1].t - log[i - 1].t);
    if (s > best.s) best = { s, i };
  }
  const p = log[best.i], y0 = log[0].y, yInf = log.at(-1).y;
  const L = p.t - (p.y - y0) / best.s;
  const Kp = (yInf - y0) / du;
  const t63 = M.crossing(log, y0 + 0.632 * (yInf - y0))?.t ?? NaN;
  const T = t63 - L;
  // a: the ZN intercept of the tangent (chapter 4). aKT = Kp·L/T with the 63 % lag T (chapter 5 §5.3);
  // the two agree for a pure FOTD process and differ for multi-lag processes (0.218 vs 0.328 on 1/(s+1)^3).
  return { slope: best.s / du, tInf: p.t, yInf: p.y, L, a: (best.s / du) * L, Kp, t63, T, tau: L / (L + T), aKT: (Kp * L) / T };
}
// Decay ratio of a setpoint response: second overshoot over the first.
export function decayRatio(log, r, t0 = 0) {
  const pk = M.extrema(log, t0).filter((e) => e.max && e.y > r + 1e-4);
  return pk.length < 2 ? 0 : (pk[1].y - r) / (pk[0].y - r);
}
// Sustained-oscillation test for the ultimate-gain hunt: ratio of the last two peak-to-peak swings.
export function sustain(log, t0 = 2) {
  const ex = M.extrema(log, t0);
  const mx = ex.filter((e) => e.max), mn = ex.filter((e) => !e.max);
  const pp = [];
  for (const a of mx) { const b = mn.find((m) => m.t > a.t); if (b && a.y - b.y > 1e-3) pp.push({ t: a.t, v: a.y - b.y }); }
  if (pp.length < 3) return { cycles: pp.length, ratio: 0, period: NaN, amp: 0 };
  const ts = pp.slice(-3).map((q) => q.t);
  return { cycles: pp.length, ratio: pp.at(-1).v / pp.at(-2).v, period: (ts[2] - ts[0]) / 2, amp: pp.at(-1).v / 2 };
}
// A flight is stable if its error has died out at the end (the analysis Ms means nothing otherwise).
export function stableRun(run) {
  const end = run.log.at(-1).t, tail = run.log.filter((q) => q.t >= 0.9 * end);
  return tail.every((q) => Number.isFinite(q.y) && Math.abs(q.r - q.y) < 0.05);
}
// Everything a design mission grades: setpoint overshoot and decay, load IE, IAE and peak error, Ms.
export function grade(run, p, tL) {
  const sp = run.log.filter((q) => q.t < tL), ld = run.log.filter((q) => q.t >= tL);
  const stable = stableRun(run);
  return {
    stable, os: sp.length ? M.overshoot(sp, 0, 1, 1) : 0, d: sp.length ? decayRatio(sp, 1, 1) : 0,
    iae: M.iae(run.log, tL), ie: M.signedArea(run.log, tL).net,
    emax: Math.max(...ld.map((q) => q.r - q.y)),
    Ms: stable ? msOf(p, run.cfg.ctrl) : Infinity,
  };
}
export function assess(p, std, { tL = 40, dur = 100, ctrl = null, tSp } = {}) {
  const c = ctrl ?? RULES.toCtrl(std);
  const run = flyNow(procCfg(p, c, { tL, dur, tSp }));
  return { run, ...grade(run, p, tL) };
}
const msTxt = (ms) => (Number.isFinite(ms) ? ms.toFixed(2) : '\\infty');
const lazy = (f) => { let v; return () => (v === undefined ? (v = f()) : v); };
const r2 = (x) => Math.round(x * 100) / 100;
// The flight shown under the cursor (explain.show receives the mission ctx, the sample and the session).
const cfgOf = (sess) => sess?.cfg ?? { ctrl: {}, params: {} };
// A flight and its playback speed: long process flights play faster so the learner is not kept waiting.
const sv = (cfg) => ({ cfg, speed: cfg.duration > 150 ? 10 : cfg.duration > 80 ? 4 : cfg.duration > 45 ? 2 : 1 });

// ---- shared mission pieces ------------------------------------------------------------------------
const P3 = { n: 3 };            // 1/(1+s)^3: the book's running example (Ex. 4.1–4.5, 5.2)
const FOTD = { L: 1 };          // e^{−s}/(1+s): τ = 0.5
const SLOW = { L: 1, T: 10 };   // e^{−s}/(1+10s): the cancellation trap (Fig. 4.20)
const P5 = { n: 3, L: 5 };      // e^{−5s}/(1+s)^3: dead-time dominated (Ex. 4.4, 5.3)
const PK = { K: 1, T: 2, n: 2, L: 1 };   // e^{−s}/(1+2s)^2: the κ–τ measurement case
const SF3 = lazy(() => stepFeatures(flyNow(stepCfg(P3, 14)).log));
const U3 = lazy(() => ultimate(P3));
const procScene = (yMin, yMax, o = {}) => scene({ time: 'day', band: false, yMin, yMax, ...o });
const PANELS = ['height', 'thrust'];
const TERM_PANELS = ['height', 'terms', 'thrust'];
const pK = (o = {}) => ({ id: 'K', path: 'ctrl.Kp', name: L('الكسب', 'Gain'), sym: 'K', unit: '', tex: 'K', min: 0, max: 10, step: 0.1, fine: 0.01, group: L('المتحكم', 'Controller'), help: L('كسب المتحكم في الصيغة القياسية، وهو الكسب التناسبي نفسه.', 'Controller gain in the standard form; it is the proportional gain itself.'), ...o });
const pTi = (o = {}) => ({ id: 'Ti', path: 'ctrl.Ti', name: L('زمن التكامل', 'Integral time'), sym: 'Ti', unit: 's', tex: 'T_i', min: 0.2, max: 10, step: 0.1, fine: 0.01, group: L('المتحكم', 'Controller'), help: L('الكسب التكاملي K/Ti: كلما قصُر Ti قوي التكامل.', 'Integral gain K/Ti: the shorter Ti, the stronger the integral action.'), ...o });
const pTd = (o = {}) => ({ id: 'Td', path: 'ctrl.Td', name: L('زمن التفاضل', 'Derivative time'), sym: 'Td', unit: 's', tex: 'T_d', min: 0, max: 3, step: 0.05, fine: 0.01, group: L('المتحكم', 'Controller'), help: L('الكسب التفاضلي K·Td.', 'Derivative gain K·Td.'), ...o });
const pB = (o = {}) => ({ id: 'bw', name: L('وزن المرجع', 'Setpoint weight'), ...o });
const pLam = (o = {}) => ({ id: 'lam', path: 'ctrl.lam', name: L('لامدا', 'Lambda'), sym: 'λ', unit: '', tex: '\\lambda', min: 0.1, max: 3, step: 0.05, fine: 0.01, group: L('المتحكم', 'Controller'), help: L('الثابت الزمني المطلوب للحلقة المغلقة مقسومًا على T.', 'Desired closed-loop time constant divided by T.'), ...o });

// A live line under the sliders, redrawn whenever a parameter changes.
function liveLine(api, text) {
  const el = h('p.small.live-line');
  const draw = () => { const c = api.fv.currentCfg(); setRich(el, text(c)); };
  api.cleanup(api.fv.on('param', () => requestAnimationFrame(draw)));
  requestAnimationFrame(draw);
  return el;
}

// Nyquist sketch: the curve L(iω), the point −1 and the circle of radius 1/Ms around it.
function drawNyquist(g, W, H2, pts, { Ms = null, marks = [], view = [-2.6, 0.6, -2.0, 1.0] } = {}) {
  const [x0, x1, y0, y1] = view;
  const sc = Math.min((W - 20) / (x1 - x0), (H2 - 20) / (y1 - y0));
  const ox = 10 + ((W - 20) - sc * (x1 - x0)) / 2, oy = 10 + ((H2 - 20) - sc * (y1 - y0)) / 2;
  const X = (x) => ox + (x - x0) * sc, Y = (y) => oy + (y1 - y) * sc;
  g.strokeStyle = 'rgba(255,244,224,0.25)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(X(x0), Y(0)); g.lineTo(X(x1), Y(0)); g.moveTo(X(0), Y(y0)); g.lineTo(X(0), Y(y1)); g.stroke();
  if (Ms && Number.isFinite(Ms)) { g.strokeStyle = 'rgba(127,209,255,0.8)'; g.setLineDash([4, 3]); g.beginPath(); g.arc(X(-1), Y(0), sc / Ms, 0, 2 * Math.PI); g.stroke(); g.setLineDash([]); }
  g.save(); g.beginPath(); g.rect(X(x0), Y(y1), (x1 - x0) * sc, (y1 - y0) * sc); g.clip();
  g.strokeStyle = '#ffd27a'; g.lineWidth = 2; g.beginPath();
  pts.forEach((q, i) => (i ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1])))); g.stroke();
  for (const m of marks) { g.fillStyle = m.color ?? '#7fd1ff'; g.beginPath(); g.arc(X(m.z[0]), Y(m.z[1]), 4, 0, 7); g.fill(); }
  g.restore();
  g.fillStyle = '#ff9a6e'; g.beginPath(); g.arc(X(-1), Y(0), 4, 0, 7); g.fill();
  g.fillStyle = '#fff4e0'; g.font = FONT; g.fillText('−1', X(-1) - 6, Y(0) + 16);
}
const nyqPts = (p, ctrl, wMin = 0.05, wMax = 30, n = 220) => Array.from({ length: n }, (_, i) => loopValue(p, ctrl, wMin * (wMax / wMin) ** (i / (n - 1))));

// =================================================================================================
// الفصل الأول من الباب: طريقة زيغلر ونيكولز (الفقرتان 4.2 و4.3 من الكتاب)
// =================================================================================================
const SPEC_A = { K: 0.48, Ti: 1.53 };    // Table 4.10, Ms = 1.4 row
const SPEC_B = { K: 1.09, Ti: 1.6 };     // Table 4.10, Ms = 2.0 row
const ZN_PI3 = { K: 3.2, Ti: 2.9 };      // Ex. 4.3: ZN frequency PI on 1/(1+s)^3
const loadCfg = (p, std, dur = 40) => stdCfg(p, std, { tSp: null, tL: 1, dur });
const ieOf = (run, t0 = 1) => M.signedArea(run.log, t0).net;
const slopeAt = (sess) => { const lg = sess?.log ?? [], i = sess?.viewIndex ?? 0; if (lg.length < 3) return 0; const a = lg[Math.max(0, i - 1)], b = lg[Math.min(lg.length - 1, i + 1)]; return b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0; };

// Ultimate-gain hunt: P control on 1/(1+s)^3 after a setpoint step.
const kuCfg = (Kp) => procCfg(P3, { Kp, Ki: 0, Kd: 0 }, { dur: 40 });
const kuOf = (ctx) => ctx.store.Ku ?? 7.8;
const tuOf = (ctx) => ctx.store.Tu ?? sustain(flyNow(kuCfg(7.8)).log).period;

// zn-transfer: a fresh FOTD process K e^{−sL}/(1 + sT) with 0.3 ≤ L/T ≤ 1.
function znVars(rng) {
  const T = [1, 1.5, 2, 3][Math.floor(rng.next() * 4)];
  const L = Math.max(0.3 * T, Math.min(T, Math.round(((0.3 + 0.7 * rng.next()) * T) / 0.05) * 0.05));
  const K = [0.5, 1, 2][Math.floor(rng.next() * 3)];
  return { K, T, L: r2(L) };
}
const znModel = (v) => ({ K: v.K, T: v.T, L: v.L });
const znTune = (v) => RULES.znStep((v.K * v.L) / v.T, v.L);

// Flight length scaled to the process: setpoint at 1 s, load once the setpoint response has settled.
const znTL = (v) => Math.round(1 + 12 * (v.L + v.T));
const znFlightCfg = (v, std) => stdCfg(znModel(v), std, { tL: znTL(v), dur: znTL(v) + Math.round(16 * (v.L + v.T)) });
// Ms of whatever the panel is set to (the cfg carries the process and its dead time).
const msCfg = (c) => margins('process', { K: c.params.K, T: c.params.T, n: c.params.n }, c.ctrl, c.actuator?.delay ?? 0).Ms;

const ZN = {
  id: 'zn', num: 0, title: L('طريقة زيغلر ونيكولز', 'Ziegler–Nichols methods'), place: L('مصفاة الوادي', 'Canyon Refinery'),
  skill: L('مواصفات الضبط (IAE وIE والتجاوز ونسبة الاضمحلال والحساسية القصوى)، وطريقتا زيغلر ونيكولز بالخطوة وبالاستجابة الترددية، ومعناهما على منحنى نايكويست، ولماذا تخرج ضبطاتهما عصبية.', 'Tuning specifications (IAE, IE, overshoot, decay ratio and maximum sensitivity), the Ziegler–Nichols step-response and frequency-response methods, what they mean on the Nyquist curve, and why their tunings come out aggressive.'),
  missions: [
    // ---------------------------------------------------------------------------------------------
    {
      id: 'zn-specs', title: L('ماذا نطلب من الحلقة؟', 'What do we ask of the loop?'),
      outro: L('صار لك ميزان: مساحة الخطأ، وتكامل الخطأ المطلق، والتجاوز، ونسبة الاضمحلال، والحساسية القصوى. بها تحكم على كل قاعدة ضبط بعد الآن.', 'You now have a yardstick: integrated error, integrated absolute error, overshoot, decay ratio and maximum sensitivity. From now on you judge every tuning rule by them.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => L(tx`الحِمل الآن $l = ${(s.load ?? 0).toFixed(2)}$، والخطأ $e = ${(s.e ?? 0).toFixed(3)}$، وإشارة التحكم $u = ${(s.u ?? 0).toFixed(3)}$. في السكون الأخير يجب أن يكون $u = l$: الصمام يعوّض الحِمل كله.`, tx`The load is now $l = ${(s.load ?? 0).toFixed(2)}$, the error $e = ${(s.e ?? 0).toFixed(3)}$ and the control signal $u = ${(s.u ?? 0).toFixed(3)}$. At the final rest $u = l$ must hold: the valve compensates the whole load.`),
        derive: [
          L(tx`**أربع عائلات من المواصفات** (الفقرة 4.2 من الكتاب): صدّ اضطراب الحِمل، وألّا يُضخَّم ضجيج القياس، والمتانة أمام خطأ النموذج، وتتبّع المرجع. الأولى والثانية تتعارضان: الكسب الذي يصدّ الحِمل يضخّم الضجيج. والأولى والرابعة لا تتعارضان، لأن **وزن المرجع** $b$ يغيّر استجابة المرجع ولا يمسّ استجابة الحِمل.`, tx`**Four families of specifications** (section 4.2 of the book): load disturbance rejection, not amplifying measurement noise, robustness to model errors, and setpoint following. The first and second conflict: the gain that rejects load amplifies noise. The first and fourth do not conflict, because the **setpoint weight** $b$ changes the setpoint response without touching the load response.`),
          L(tx`**المعايير**: بعد خطوة حِمل يُقاس الخطأ $e(t)$ كله: $$\text{IAE} = \int_0^\infty |e(t)|\,dt, \qquad \text{IE} = \int_0^\infty e(t)\,dt.$$ الأول يجمع المساحة كلها موجبةً، والثاني يطرح ما تحت الصفر مما فوقه.`, tx`**The criteria**: after a load step the whole error $e(t)$ is measured: $$\text{IAE} = \int_0^\infty |e(t)|\,dt, \qquad \text{IE} = \int_0^\infty e(t)\,dt.$$ The first adds up the whole area as positive; the second subtracts the area below zero from the area above it.`),
          L(tx`**لماذا $\text{IE} = 1/K_i$؟** المتحكم $u = K e + K_i\int_0^t e\,d\tau$. في البداية $e = 0$ و$u = 0$. وفي النهاية يعود الخطأ إلى الصفر، والعملية لا تسكن إلا إذا رأت مدخلها الأول، أي $u - l = 0$، فإن $u(\infty) = l_0$. عوّض: $$\begin{gathered} l_0 = u(\infty) = K\cdot 0 + K_i\int_0^\infty e\,dt \\ \Longrightarrow\quad \text{IE} = \frac{l_0}{K_i} = \frac{l_0\,T_i}{K}. \end{gathered}$$ ما استعملنا إلا تعريف التكامل، ولا شيئًا عن العملية. فهي صحيحة لكل حلقة مستقرة فيها تكامل.`, tx`**Why $\text{IE} = 1/K_i$?** The controller is $u = K e + K_i\int_0^t e\,d\tau$. At the start $e = 0$ and $u = 0$. At the end the error returns to zero, and the process only comes to rest when it sees its original input, $u - l = 0$, so $u(\infty) = l_0$. Substitute: $$\begin{gathered} l_0 = u(\infty) = K\cdot 0 + K_i\int_0^\infty e\,dt \\ \Longrightarrow\quad \text{IE} = \frac{l_0}{K_i} = \frac{l_0\,T_i}{K}. \end{gathered}$$ We used only the definition of the integral, and nothing about the process. So it holds for every stable loop with integral action.`),
          L(tx`**نسبة الاضمحلال** $d$: القمة الثانية فوق المرجع على الأولى. لمنظومة رتبة ثانية بنسبة تخميد $\zeta$: $$d = e^{-2\pi\zeta/\sqrt{1-\zeta^2}}$$ والتجاوز $$o = e^{-\pi\zeta/\sqrt{1-\zeta^2}} = \sqrt{d}.$$`, tx`**Decay ratio** $d$: the second peak above the setpoint divided by the first. For a second-order system with damping ratio $\zeta$: $$d = e^{-2\pi\zeta/\sqrt{1-\zeta^2}}$$ and the overshoot is $$o = e^{-\pi\zeta/\sqrt{1-\zeta^2}} = \sqrt{d}.$$`),
          L(tx`**الحساسية القصوى**: $|1 + L(i\omega)|$ هو بُعد النقطة $L(i\omega)$ عن $-1$، لأن $1 + L = L - (-1)$. فإن $$M_s = \max_\omega \frac{1}{|1 + L(i\omega)|} = \frac{1}{\min_\omega |1 + L(i\omega)|}.$$ المنحنى لا يدخل الدائرة التي نصف قطرها $1/M_s$ حول $-1$، فلا يقطع المحور الحقيقي السالب أقرب من $-(1 - 1/M_s)$، فإن هامش الكسب $A_m \ge \frac{M_s}{M_s - 1}$. وبالهندسة نفسها $\varphi_m \ge 2\arcsin\frac{1}{2M_s}$ (المعادلة 4.10).`, tx`**Maximum sensitivity**: $|1 + L(i\omega)|$ is the distance from the point $L(i\omega)$ to $-1$, because $1 + L = L - (-1)$. So $$M_s = \max_\omega \frac{1}{|1 + L(i\omega)|} = \frac{1}{\min_\omega |1 + L(i\omega)|}.$$ The curve does not enter the circle of radius $1/M_s$ around $-1$, so it does not cross the negative real axis closer than $-(1 - 1/M_s)$, hence the gain margin $A_m \ge \frac{M_s}{M_s - 1}$. By the same geometry $\varphi_m \ge 2\arcsin\frac{1}{2M_s}$ (equation 4.10).`),
        ],
      },
      beats: [
        lesson(L('أهلًا في المصفاة. هنا عمليات بطيئة لا تعرف قوانينها إلا من تجربة. وقبل أن تضبط متحكمًا، قرِّر ما تطلبه منه.', 'Welcome to the refinery. Here the processes are slow, and their laws are known only from experiment. Before you tune a controller, decide what you ask of it.'), [
          L(tx`**المواصفات** (specifications) أربع عائلات في كتاب أستروم وهاغلوند: صدّ **اضطراب الحِمل**، وألّا يُضخَّم **ضجيج القياس**، و**المتانة** أمام خطأ النموذج، وتتبّع **المرجع**. وفي الصناعة يتقدّمها صدّ الحِمل غالبًا.`, tx`**Specifications** come in four families in Åström and Hägglund’s book: rejecting **load disturbances**, not amplifying **measurement noise**, **robustness** to model errors, and following the **setpoint**. In industry load rejection usually comes first.`),
          L(tx`**اضطراب الحِمل** (load disturbance) دفعة تدخل عند مدخل العملية: العملية ترى $u - l$ بدل $u$. ونموذجه في الكتاب خطوة وحدة $l: 0 \to 1$. فإذا أبقى المتحكم $u$ على حاله هبط المخرج.`, tx`A **load disturbance** is a push that enters at the process input: the process sees $u - l$ instead of $u$. The book models it as a unit step $l: 0 \to 1$. If the controller keeps $u$ unchanged, the output drops.`),
          L(tx`عمليتنا ثلاثة خزانات متتالية، كل واحد يسقي الذي بعده: $G(s) = \frac{1}{(1+s)^3}$، أي ثلاث منظومات من الرتبة الأولى ثابتها الزمني $1\,\mathrm{s}$ متسلسلة. وهو المثال الذي يرافق الفصل الرابع من الكتاب كله. (ضرب دوال التحويل في التسلسل تجده في التمهيد الرياضي، باب «دالة التحويل والحلقة المغلقة».)`, tx`Our process is three tanks in a row, each feeding the next: $G(s) = \frac{1}{(1+s)^3}$, that is, three first-order systems with time constant $1\,\mathrm{s}$ in series. It is the example that runs through the whole of chapter 4 of the book. (Multiplying transfer functions in series is in the Math primer, section “The transfer function and the closed loop”.)`),
          L(tx`نقيس الخطأ بعد خطوة الحِمل بعددين: **تكامل الخطأ المطلق** $\text{IAE} = \int_0^\infty |e|\,dt$، و**مساحة الخطأ** $\text{IE} = \int_0^\infty e\,dt$. كلاهما مساحة تحت منحنى، وهذا ما تعرفه من التكامل.`, tx`We measure the error after the load step with two numbers: the **integrated absolute error** $\text{IAE} = \int_0^\infty |e|\,dt$, and the **integrated error** $\text{IE} = \int_0^\infty e\,dt$. Both are areas under a curve, which you know from integration.`),
        ]),
        predict({
          id: 'ie-guess', askBefore: true,
          say: L(tx`متحكم PI: $K = 0.48$ و$T_i = 1.53\,\mathrm{s}$، أي $K_i = K/T_i = 0.314$. المرجع صفر، ويدخل حِمل مقداره 1 عند $t = 1\,\mathrm{s}$.`, tx`A PI controller: $K = 0.48$ and $T_i = 1.53\,\mathrm{s}$, that is, $K_i = K/T_i = 0.314$. The setpoint is zero, and a load of size 1 enters at $t = 1\,\mathrm{s}$.`),
          setup: () => ({ ...sv(loadCfg(P3, SPEC_A)), scene: procScene(-0.6, 0.2), panels: TERM_PANELS, showMeasured: false }),
          question: L(tx`كم تبلغ مساحة الخطأ $\text{IE} = \int e\,dt$ بعد أن يزول أثر الحِمل؟`, tx`How large is the integrated error $\text{IE} = \int e\,dt$ once the effect of the load has died out?`),
          options: [{ id: 'kti', text: L(tx`نحو $K\,T_i = 0.73$`, tx`About $K\,T_i = 0.73$`) }, { id: 'tik', text: L(tx`نحو $T_i/K = 3.19$`, tx`About $T_i/K = 3.19$`) }, { id: 'k1', text: L(tx`نحو $1/K = 2.08$`, tx`About $1/K = 2.08$`) }],
          outcome: (run) => { const ie = ieOf(run); const opts = { kti: 0.734, tik: 3.1875, k1: 2.083 }; return Object.entries(opts).sort((a, b) => Math.abs(a[1] - ie) - Math.abs(b[1] - ie))[0][0]; },
          reveal: (ctx, run) => L(tx`قاست الطيرة $\text{IE} = ${ieOf(run).toFixed(3)}$، و$T_i/K = ${(1.53 / 0.48).toFixed(3)}$. واستقر الصمام على $u = ${run.log.at(-1).u.toFixed(3)}$: عوّض الحِمل كله. سترى الآن لماذا يتطابق العددان.`, tx`The flight measured $\text{IE} = ${ieOf(run).toFixed(3)}$, and $T_i/K = ${(1.53 / 0.48).toFixed(3)}$. The valve settled at $u = ${run.log.at(-1).u.toFixed(3)}$: it compensated the whole load. You will now see why the two numbers agree.`),
        }),
        lesson(L('ليس هذا التطابق صدفة. يكفيك تعريف التكامل لتبرهنه.', 'This agreement is no coincidence. The definition of the integral is enough to prove it.'), [
          L(tx`المتحكم $u(t) = K\,e(t) + K_i\int_0^t e\,d\tau$. قبل الحِمل كان كل شيء ساكنًا: $e = 0$ و$u = 0$.`, tx`The controller is $u(t) = K\,e(t) + K_i\int_0^t e\,d\tau$. Before the load everything was at rest: $e = 0$ and $u = 0$.`),
          L(tx`في النهاية يعود الخطأ إلى الصفر، والعملية لا تسكن إلا إذا رأت مدخلها القديم: $u - l = 0$، أي $u(\infty) = 1$. فالحد التناسبي صار صفرًا، وبقي التكامل وحده يحمل الحِمل: $$1 = u(\infty) = K_i\int_0^\infty e\,dt \quad\Longrightarrow\quad \text{IE} = \frac{1}{K_i} = \frac{T_i}{K}.$$`, tx`At the end the error returns to zero, and the process only comes to rest when it sees its old input: $u - l = 0$, that is, $u(\infty) = 1$. The proportional term is now zero, and the integral alone carries the load: $$1 = u(\infty) = K_i\int_0^\infty e\,dt \quad\Longrightarrow\quad \text{IE} = \frac{1}{K_i} = \frac{T_i}{K}.$$`),
          L(tx`**معناه للمهندس**: الكسب التكاملي يشتري صدّ الحِمل شراءً مباشرًا. ضاعِف $K_i$ تنتصف مساحة الخطأ، أيًّا كانت العملية، ما دامت الحلقة مستقرة.`, tx`**What it means for the engineer**: integral gain buys load rejection directly. Double $K_i$ and the integrated error halves, whatever the process, as long as the loop is stable.`),
          L(tx`**وحدّه**: $\text{IE}$ يساوي $\text{IAE}$ إذا لم يعبر الخطأ الصفر. فإن تذبذب طرح الجزء السالب من الموجب، فبدا الضبط أحسن مما هو.`, tx`**Its limit**: $\text{IE}$ equals $\text{IAE}$ only if the error does not cross zero. If it oscillates, the negative part is subtracted from the positive part, and the tuning looks better than it is.`),
        ]),
        numeric({
          say: L('طبّق البرهان قبل أن تطير.', 'Apply the proof before you fly.'),
          question: L(tx`متحكم آخر: $K = 1.09$ و$T_i = 1.6\,\mathrm{s}$، وخطوة الحِمل نفسها. كم تكون $\text{IE}$؟`, tx`Another controller: $K = 1.09$ and $T_i = 1.6\,\mathrm{s}$, with the same load step. What is $\text{IE}$?`),
          value: () => SPEC_B.Ti / SPEC_B.K, tol: { rel: 0.02 }, unit: '', digits: 3,
          hints: () => [tx`$\text{IE} = T_i/K$.`],
          solution: () => tx`$\text{IE} = \frac{1.6}{1.09} = ${(1.6 / 1.09).toFixed(3)}$.`,
          after: () => L(tx`وبالطيرة: $\text{IE} = ${ieOf(flyNow(loadCfg(P3, SPEC_B))).toFixed(3)}$.`, tx`And from the flight: $\text{IE} = ${ieOf(flyNow(loadCfg(P3, SPEC_B))).toFixed(3)}$.`),
        }),
        predict({
          id: 'iae-vs-ie', askBefore: true,
          say: L(tx`ضبط أعصب، أخذناه من قاعدة سنلقاها بعد قليل: $K = 3.2$ و$T_i = 2.9\,\mathrm{s}$. خطوة الحِمل نفسها.`, tx`A more aggressive tuning, taken from a rule we will meet shortly: $K = 3.2$ and $T_i = 2.9\,\mathrm{s}$. The same load step.`),
          setup: () => ({ ...sv(loadCfg(P3, ZN_PI3, 50)), scene: procScene(-0.4, 0.3), panels: TERM_PANELS, showMeasured: false }),
          question: L(tx`قارن تكامل الخطأ المطلق IAE بمساحة الخطأ IE في هذه الطيرة:`, tx`Compare the integrated absolute error IAE with the integrated error IE in this flight:`),
          options: [{ id: 'same', text: L('متساويان تقريبًا', 'About equal') }, { id: 'more', text: L('IAE أكبر بوضوح (أكثر من 1.3 مرة)', 'IAE clearly larger (more than 1.3 times)') }, { id: 'less', text: L('IAE أصغر', 'IAE smaller') }],
          outcome: (run) => { const r = M.iae(run.log, 1) / ieOf(run); return r > 1.3 ? 'more' : r < 0.97 ? 'less' : 'same'; },
          reveal: (ctx, run) => L(tx`$\text{IE} = ${ieOf(run).toFixed(3)}$، وهو $T_i/K = ${(2.9 / 3.2).toFixed(3)}$ كما برهنّا. غير أنّ $\text{IAE} = ${M.iae(run.log, 1).toFixed(3)}$: الخطأ عبر الصفر مرات، فطرحت المساحات السالبة من الموجبة في IE وحده. لهذا يحكم الكتاب بـ IAE إذا لم يكن التخميد حسنًا.`, tx`$\text{IE} = ${ieOf(run).toFixed(3)}$, which is $T_i/K = ${(2.9 / 3.2).toFixed(3)}$ as we proved. But $\text{IAE} = ${M.iae(run.log, 1).toFixed(3)}$: the error crossed zero several times, so in IE alone the negative areas were subtracted from the positive ones. This is why the book judges by IAE when the damping is not good.`),
        }),
        lesson(L('بقيت المتانة. النموذج لا يطابق العملية أبدًا، فكم تحتمل الحلقة؟', 'Robustness remains. The model never matches the process, so how much can the loop tolerate?'), [
          L(tx`تذكّر من التمهيد الرياضي، باب «الاستجابة الترددية: بودي ونايكويست والهوامش»: إذا دخل الحلقةَ جيبٌ تردده $\omega$ خرج مضروبًا في $|L(i\omega)|$ ومتأخرًا بـ $\arg L(i\omega)$، حيث $L = GC$ **كسب الحلقة**. ارسم النقطة $L(i\omega)$ في المستوى المركّب لكل $\omega$ تحصل على **منحنى نايكويست** (Nyquist curve).`, tx`Recall from the Math primer, section “Frequency response: Bode, Nyquist and the margins”: if a sine of frequency $\omega$ enters the loop, it comes out multiplied by $|L(i\omega)|$ and delayed by $\arg L(i\omega)$, where $L = GC$ is the **loop gain**. Plot the point $L(i\omega)$ in the complex plane for every $\omega$ and you get the **Nyquist curve**.`),
          L(tx`اضطراب تردده $\omega$ يمر في الحلقة المغلقة مضروبًا في **دالة الحساسية** $S(i\omega) = \frac{1}{1 + L(i\omega)}$. و$1 + L = L - (-1)$، فـ $|1 + L(i\omega)|$ هو **بُعد** نقطة المنحنى عن النقطة $-1$.`, tx`A disturbance of frequency $\omega$ passes through the closed loop multiplied by the **sensitivity function** $S(i\omega) = \frac{1}{1 + L(i\omega)}$. And $1 + L = L - (-1)$, so $|1 + L(i\omega)|$ is the **distance** from a point of the curve to the point $-1$.`),
          L(tx`**الحساسية القصوى** $M_s = \max_\omega |S(i\omega)|$ هي إذن مقلوب أقرب مسافة بين المنحنى و$-1$. والنقطة $-1$ خطِرة لأن الإشارة عندها تدور في الحلقة بكسب 1 وتأخر $180°$ فتُديم نفسها (باب «الجيب: السعة والتردد والطور» في التمهيد الرياضي).`, tx`The **maximum sensitivity** $M_s = \max_\omega |S(i\omega)|$ is therefore the inverse of the shortest distance between the curve and $-1$. The point $-1$ is dangerous because there the signal goes round the loop with gain 1 and a delay of $180°$ and sustains itself (section “The sine: amplitude, frequency and phase” in the Math primer).`),
          L(tx`يعدّ الكتاب $M_s$ بين $1.3$ و$2$ معقولًا (الصفحتان 125 و126؛ ويذكر التمهيد 1.2 طرفًا أحذر). والمعنى العملي: إذا بقي المنحنى خارج دائرة نصف قطرها $1/M_s$ حول $-1$، احتملت الحلقة أن يكبر كسب العملية $\frac{M_s}{M_s - 1}$ مرة قبل أن تتذبذب: مرتين إذا كان $M_s = 2$، و$3.5$ مرة إذا كان $1.4$.`, tx`The book considers $M_s$ between $1.3$ and $2$ reasonable (pages 125 and 126; the primer mentions 1.2 as a more cautious end). In practice: if the curve stays outside a circle of radius $1/M_s$ around $-1$, the loop tolerates the process gain growing $\frac{M_s}{M_s - 1}$ times before it oscillates: twice if $M_s = 2$, and $3.5$ times if it is $1.4$.`),
        ]),
        bridge({
          title: L('منحنى نايكويست ودائرة الأمان', 'The Nyquist curve and the safety circle'),
          say: L(tx`حرّك $K$ (و$T_i = 1.6\,\mathrm{s}$ ثابت). الدائرة المتقطعة نصف قطرها $1/M_s$ حول $-1$، والنقطة الزرقاء $L(i\omega)$ الأقرب إليها.`, tx`Move $K$ (with $T_i = 1.6\,\mathrm{s}$ fixed). The dashed circle has radius $1/M_s$ around $-1$, and the blue dot is the point $L(i\omega)$ closest to it.`),
          min: 0.2, max: 2.4, step: 0.01, value: 0.6, sliderLabel: 'K',
          draw: (g, W, Hh, v) => {
            const c = RULES.toCtrl({ K: v, Ti: 1.6 });
            const pts = nyqPts(P3, c, 0.08, 20), ms = msOf(P3, c);
            const near = pts.reduce((b, q) => (C.abs(C.add([1, 0], q)) < C.abs(C.add([1, 0], b)) ? q : b), pts[0]);
            drawNyquist(g, W, Hh, pts, { Ms: ms, marks: [{ z: near }] });
            g.fillStyle = '#fff4e0'; g.font = FONT; g.fillText(`Ms = ${ms.toFixed(2)}   1/Ms = ${(1 / ms).toFixed(3)}`, 14, 18);
          },
          check: {
            question: L(tx`اجعل $K = 1.09$. كم أقصر مسافة من المنحنى إلى $-1$؟`, tx`Set $K = 1.09$. What is the shortest distance from the curve to $-1$?`),
            value: () => 1 / msOf(P3, RULES.toCtrl(SPEC_B)), tol: { abs: 0.02 }, unit: '',
            hints: () => [L('اقرأ Ms في أعلى الرسم ثم اقلبه.', 'Read Ms at the top of the plot, then invert it.')],
            solution: () => { const ms = msOf(P3, RULES.toCtrl(SPEC_B)); return L(tx`$M_s = ${ms.toFixed(3)}$، فالمسافة $1/M_s = ${(1 / ms).toFixed(3)}$.`, tx`$M_s = ${ms.toFixed(3)}$, so the distance is $1/M_s = ${(1 / ms).toFixed(3)}$.`); },
          },
        }),
        fly({
          say: L(tx`اضبط $K$ و$T_i$ بنفسك. المطلوب حلقة تصدّ الحِمل وتبقى متينة.`, tx`Tune $K$ and $T_i$ yourself. The goal is a loop that rejects the load and stays robust.`),
          objective: L(tx`بعد خطوة الحِمل: $\text{IAE} \le 2.6$ و$M_s \le 1.7$.`, tx`After the load step: $\text{IAE} \le 2.6$ and $M_s \le 1.7$.`),
          setup: () => ({ ...sv(loadCfg(P3, { K: 0.3, Ti: 3 })), scene: procScene(-1, 0.3), params: [pK({ min: 0.1, max: 2, step: 0.05 }), pTi({ min: 0.5, max: 4, step: 0.1 })], panels: TERM_PANELS, showMeasured: false, mutate: stdMutate }),
          extraUI: (api) => liveLine(api, (c) => L(tx`قبل الطيران: $\text{IE} = T_i/K = ${(c.ctrl.Ti / c.ctrl.Kp).toFixed(2)}$، و$M_s = ${msTxt(msOf(P3, c.ctrl))}$.`, tx`Before flying: $\text{IE} = T_i/K = ${(c.ctrl.Ti / c.ctrl.Kp).toFixed(2)}$, and $M_s = ${msTxt(msOf(P3, c.ctrl))}$.`)),
          check: (run) => {
            const iae = M.iae(run.log, 1);
            if (!stableRun(run)) return { ok: false, msg: L('لم يسكن الخطأ قبل نهاية الطيرة: الحلقة تتذبذب أو لم تستقر بعد. أنقِص $K$ أو أطِل $T_i$.', 'The error did not settle before the end of the flight: the loop oscillates or has not settled yet. Lower $K$ or lengthen $T_i$.') };
            const ms = msOf(P3, run.cfg.ctrl);
            const ok = iae <= 2.6 && ms <= 1.7;
            return { ok, msg: L(tx`$\text{IAE} = ${iae.toFixed(2)}$ (والحد 2.6)، و$M_s = ${ms.toFixed(2)}$ (والحد 1.7). ${ok ? 'حلقة متينة تصدّ الحِمل.' : iae > 2.6 ? 'الصدّ بطيء: قوِّ التكامل (قصّر Ti أو ارفع K).' : 'المنحنى يقترب من −1: أنقِص K أو أطِل Ti.'}`, tx`$\text{IAE} = ${iae.toFixed(2)}$ (limit 2.6), and $M_s = ${ms.toFixed(2)}$ (limit 1.7). ${ok ? 'A robust loop that rejects the load.' : iae > 2.6 ? 'Rejection is slow: strengthen the integral action (shorten Ti or raise K).' : 'The curve comes close to −1: lower K or lengthen Ti.'}`) };
          },
          record: 'control',
        }),
      ],
    },
    // ---------------------------------------------------------------------------------------------
    {
      id: 'zn-step', title: L('طريقة استجابة الخطوة', 'The step-response method'),
      outro: L('قرأتَ عمليةً من مماس واحد، وطبّقتَ جدول 1942، ورأيتَ ثمنه: ربع اضمحلال وتجاوزٌ يقارب الثلثين.', 'You read a process from a single tangent, applied the 1942 table, and saw its price: quarter-amplitude decay and an overshoot of nearly two thirds.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => L(tx`$y = ${(s.y ?? 0).toFixed(3)}$ عند $t = ${(s.t ?? 0).toFixed(2)}\,\mathrm{s}$، وميل المنحنى هنا $\dot y \approx ${slopeAt(sess).toFixed(3)}\,\mathrm{s^{-1}}$.`, tx`$y = ${(s.y ?? 0).toFixed(3)}$ at $t = ${(s.t ?? 0).toFixed(2)}\,\mathrm{s}$, and the slope of the curve here is $\dot y \approx ${slopeAt(sess).toFixed(3)}\,\mathrm{s^{-1}}$.`),
        derive: [
          L(tx`**نموذج زيغلر ونيكولز** (1942): بعد زمن ميت $L$ يصعد المخرج صعودًا مستقيمًا بميل $R$: كأن العملية مكامِل يأتيه الدخل متأخرًا، $G(s) \approx \frac{R}{s}e^{-sL}$. **المماس** عند أشد نقطة انحدارًا يقطع محور الزمن عند $L$، ويقطع محور $y$ عند $-a$، و$a = RL$.`, tx`**The Ziegler–Nichols model** (1942): after a dead time $L$ the output rises in a straight line with slope $R$, as if the process were an integrator whose input arrives late, $G(s) \approx \frac{R}{s}e^{-sL}$. The **tangent** at the steepest point crosses the time axis at $L$ and the $y$ axis at $-a$, with $a = RL$.`),
          L(tx`**أشد نقطة انحدارًا** هي حيث $\dot y$ أكبر ما يكون، أي حيث $\ddot y = 0$ (نقطة الانعطاف). لعمليتنا $y(t) = 1 - e^{-t}\left(1 + t + \tfrac{t^2}{2}\right)$، فإن $\dot y = \tfrac{t^2}{2}e^{-t}$، و$\ddot y = \left(t - \tfrac{t^2}{2}\right)e^{-t} = 0$ عند $t = 2$. وعندها $\dot y = 2e^{-2} = 0.271$ و$y = 1 - 5e^{-2} = 0.323$.`, tx`**The steepest point** is where $\dot y$ is largest, that is, where $\ddot y = 0$ (the inflection point). For our process $y(t) = 1 - e^{-t}\left(1 + t + \tfrac{t^2}{2}\right)$, so $\dot y = \tfrac{t^2}{2}e^{-t}$, and $\ddot y = \left(t - \tfrac{t^2}{2}\right)e^{-t} = 0$ at $t = 2$. There $\dot y = 2e^{-2} = 0.271$ and $y = 1 - 5e^{-2} = 0.323$.`),
          L(tx`المماس $y = 0.323 + 0.271\,(t - 2)$ يقطع الصفر عند $L = 2 - \frac{0.323}{0.271} = 0.806\,\mathrm{s}$، و$a = 0.271 \times 0.806 = 0.218$. وهما رقما الكتاب في المثال 4.1.`, tx`The tangent $y = 0.323 + 0.271\,(t - 2)$ crosses zero at $L = 2 - \frac{0.323}{0.271} = 0.806\,\mathrm{s}$, and $a = 0.271 \times 0.806 = 0.218$. These are the book’s numbers in Example 4.1.`),
          L(tx`**الجدول 4.1**: $$\begin{array}{lccc} & K & T_i & T_d \\ \hline \text{P} & 1/a & & \\ \text{PI} & 0.9/a & 3L & \\ \text{PID} & 1.2/a & 2L & L/2 \end{array}$$ وقد صُمِّم بالمحاكاة لهدف واحد: أن يضمحل اضطراب الحِمل بنسبة **ربع** في كل دور.`, tx`**Table 4.1**: $$\begin{array}{lccc} & K & T_i & T_d \\ \hline \text{P} & 1/a & & \\ \text{PI} & 0.9/a & 3L & \\ \text{PID} & 1.2/a & 2L & L/2 \end{array}$$ It was designed by simulation for a single goal: that a load disturbance decays by a ratio of **one quarter** per period.`),
          L(tx`**ربع الاضمحلال** $d = \tfrac14$ يعني في منظومة رتبة ثانية $\zeta \approx 0.22$، فالتجاوز $\sqrt{d} = 50\,\%$، والحساسية القصوى نحو $2.6$. يقول الكتاب: تخميد قليل ومتانة ضعيفة.`, tx`**Quarter-amplitude decay** $d = \tfrac14$ means $\zeta \approx 0.22$ in a second-order system, so the overshoot is $\sqrt{d} = 50\,\%$ and the maximum sensitivity about $2.6$. The book says: poor damping and poor robustness.`),
        ],
      },
      beats: [
        lesson(L('أقدم قواعد الضبط وأشهرها: زيغلر ونيكولز، سنة 1942. تحتاج إلى تجربة واحدة ومسطرة.', 'The oldest and best-known tuning rules: Ziegler and Nichols, 1942. They need one experiment and a ruler.'), [
          L(tx`افتح الصمام خطوةً $u: 0 \to 1$ والمتحكم مفصول، وسجّل المخرج. ثم ارسم **المماس** عند أشد نقاط المنحنى انحدارًا. يقطع المماس محور الزمن عند **الزمن الميت الظاهري** $L$، ويقطع المحور الرأسي تحت الصفر عند $-a$.`, tx`Open the valve with a step $u: 0 \to 1$ with the controller disconnected, and record the output. Then draw the **tangent** at the steepest point of the curve. The tangent crosses the time axis at the **apparent dead time** $L$, and crosses the vertical axis below zero at $-a$.`),
          L(tx`وأشد نقطة انحدارًا هي حيث المشتقة $\dot y$ أكبر ما تكون، أي حيث المشتقة الثانية $\ddot y = 0$: نقطة الانعطاف. فإن كان الميل عندها $R$ فإن $a = R\,L$.`, tx`The steepest point is where the derivative $\dot y$ is largest, that is, where the second derivative $\ddot y = 0$: the inflection point. If the slope there is $R$, then $a = R\,L$.`),
        ]),
        fly({
          say: L(tx`الصمام يقفز من $0$ إلى $1$ عند $t = 0$. أقلِع وشاهد المخرج.`, tx`The valve jumps from $0$ to $1$ at $t = 0$. Take off and watch the output.`),
          objective: L('شغّل التجربة حتى النهاية، ثم ابحث بالمؤشر عن أشد أجزاء المنحنى انحدارًا.', 'Run the experiment to the end, then use the cursor to find the steepest part of the curve.'),
          setup: () => ({ ...sv(stepCfg(P3, 14)), scene: procScene(-0.1, 1.2), panels: PANELS, showMeasured: false }),
          check: () => ({ ok: true, msg: L('سُجّلت استجابة الخطوة. لوحة «بالأرقام» والمؤشر يعطيانك الميل عند أي لحظة.', 'The step response is recorded. The “In numbers” panel and the cursor give you the slope at any instant.') }), deliver: false,
        }),
        numeric({
          say: L('ابحث عن اللحظة التي يبلغ فيها الميل أكبر قيمة، ثم مدّ المماس إلى محور الزمن.', 'Find the instant at which the slope is largest, then extend the tangent to the time axis.'),
          question: L(tx`أين يقطع المماس محور الزمن؟ أي ما **الزمن الميت الظاهري** $L$ بالثانية؟`, tx`Where does the tangent cross the time axis? That is, what is the **apparent dead time** $L$ in seconds?`),
          value: (ctx) => stepFeatures(ctx.lastRun?.log ?? flyNow(stepCfg(P3, 14)).log).L, tol: { abs: 0.05 }, unit: 's', digits: 3,
          hints: (ctx) => { const f = stepFeatures(ctx.lastRun?.log ?? flyNow(stepCfg(P3, 14)).log); return [L(tx`أشد الميل عند $t \approx ${f.tInf.toFixed(2)}\,\mathrm{s}$، و$y = ${f.yInf.toFixed(3)}$ عندها.`, tx`The steepest slope is at $t \approx ${f.tInf.toFixed(2)}\,\mathrm{s}$, with $y = ${f.yInf.toFixed(3)}$ there.`), L(tx`الميل عندها $\dot y = ${f.slope.toFixed(3)}\,\mathrm{s^{-1}}$. المماس $y = ${f.yInf.toFixed(3)} + ${f.slope.toFixed(3)}\,(t - ${f.tInf.toFixed(2)})$: اجعل $y = 0$.`, tx`The slope there is $\dot y = ${f.slope.toFixed(3)}\,\mathrm{s^{-1}}$. The tangent is $y = ${f.yInf.toFixed(3)} + ${f.slope.toFixed(3)}\,(t - ${f.tInf.toFixed(2)})$: set $y = 0$.`)]; },
          solution: (ctx, v) => L(tx`$L = t_{\text{انعطاف}} - \frac{y}{\dot y} \approx ${v.toFixed(3)}\,\mathrm{s}$. والكتاب يعطي $0.806$.`, tx`$L = t_{\text{infl}} - \frac{y}{\dot y} \approx ${v.toFixed(3)}\,\mathrm{s}$. The book gives $0.806$.`),
        }),
        numeric({
          question: L(tx`وما $a$، بُعد نقطة التقاطع تحت الصفر على المحور الرأسي؟ ($a = \dot y_{\max}\,L$)`, tx`And what is $a$, the distance of the intercept below zero on the vertical axis? ($a = \dot y_{\max}\,L$)`),
          value: (ctx) => stepFeatures(ctx.lastRun?.log ?? flyNow(stepCfg(P3, 14)).log).a, tol: { rel: 0.05 }, unit: '', digits: 3,
          hints: (ctx) => { const f = stepFeatures(ctx.lastRun?.log ?? flyNow(stepCfg(P3, 14)).log); return [tx`$a = ${f.slope.toFixed(3)} \times ${f.L.toFixed(3)}$.`]; },
          solution: (ctx, v) => L(tx`$a \approx ${v.toFixed(3)}$. والكتاب يعطي $0.218$.`, tx`$a \approx ${v.toFixed(3)}$. The book gives $0.218$.`),
        }),
        lesson(L('من المماس إلى المتحكم: جدول من ثلاثة أسطر.', 'From the tangent to the controller: a three-row table.'), [
          L(tx`**الجدول 4.1 في الكتاب** (طريقة استجابة الخطوة): $$\begin{array}{lccc} & K & T_i & T_d \\ \hline \text{P} & 1/a & & \\ \text{PI} & 0.9/a & 3L & \\ \text{PID} & 1.2/a & 2L & L/2 \end{array}$$`, tx`**Table 4.1 in the book** (step-response method): $$\begin{array}{lccc} & K & T_i & T_d \\ \hline \text{P} & 1/a & & \\ \text{PI} & 0.9/a & 3L & \\ \text{PID} & 1.2/a & 2L & L/2 \end{array}$$`),
          L(tx`والمتحكم بالصيغة القياسية: $u = K\left(b\,r - y\right) + \frac{K}{T_i}\int e\,dt - K T_d\,\dot y$. فـ $K_p = K$ و$K_i = K/T_i$ و$K_d = K T_d$ في متحكم اللعبة المتوازي. والتفاضل هنا على القياس ($c = 0$) بلا مرشّح، لأن هذه العملية بلا ضجيج.`, tx`The controller in standard form: $u = K\left(b\,r - y\right) + \frac{K}{T_i}\int e\,dt - K T_d\,\dot y$. So $K_p = K$, $K_i = K/T_i$ and $K_d = K T_d$ in the game’s parallel controller. The derivative acts on the measurement here ($c = 0$) without a filter, because this process has no noise.`),
        ]),
        numeric({
          say: L('طبّق السطر الثالث على ما قِستَه.', 'Apply the third row to what you measured.'),
          question: L(tx`ما كسب متحكم PID بطريقة زيغلر ونيكولز، $K = 1.2/a$؟`, tx`What is the gain of a Ziegler–Nichols PID controller, $K = 1.2/a$?`),
          value: () => 1.2 / SF3().a, tol: { rel: 0.03 }, unit: '', digits: 2,
          hints: () => [tx`$a \approx ${SF3().a.toFixed(3)}$.`],
          solution: () => L(tx`$K = \frac{1.2}{${SF3().a.toFixed(3)}} = ${(1.2 / SF3().a).toFixed(2)}$. والكتاب يعطي $5.50$.`, tx`$K = \frac{1.2}{${SF3().a.toFixed(3)}} = ${(1.2 / SF3().a).toFixed(2)}$. The book gives $5.50$.`),
          after: () => L(tx`ومعه $T_i = 2L = ${(2 * SF3().L).toFixed(2)}\,\mathrm{s}$ و$T_d = L/2 = ${(SF3().L / 2).toFixed(3)}\,\mathrm{s}$ (والكتاب: $1.61$ و$0.403$).`, tx`Along with $T_i = 2L = ${(2 * SF3().L).toFixed(2)}\,\mathrm{s}$ and $T_d = L/2 = ${(SF3().L / 2).toFixed(3)}\,\mathrm{s}$ (the book: $1.61$ and $0.403$).`),
        }),
        predict({
          id: 'zn-step-os', askBefore: true,
          say: L(tx`طِر بالضبط الذي حسبته: خطوة مرجع إلى 1 عند $t = 1\,\mathrm{s}$، ثم خطوة حِمل عند $t = 30\,\mathrm{s}$. وزن المرجع $b = 1$.`, tx`Fly the tuning you computed: a setpoint step to 1 at $t = 1\,\mathrm{s}$, then a load step at $t = 30\,\mathrm{s}$. Setpoint weight $b = 1$.`),
          setup: () => ({ ...sv(stdCfg(P3, RULES.znStep(SF3().a, SF3().L), { tL: 30, dur: 60 })), scene: procScene(-0.2, 1.8), panels: TERM_PANELS, showMeasured: false }),
          question: L('كم يتجاوز المخرج المرجعَ بعد خطوة المرجع؟', 'How far does the output overshoot the setpoint after the setpoint step?'),
          options: [{ id: 'lo', text: L('أقل من 15 %', 'Less than 15 %') }, { id: 'mid', text: L('بين 15 % و40 %', 'Between 15 % and 40 %') }, { id: 'hi', text: L('أكثر من 40 %', 'More than 40 %') }],
          outcome: (run) => { const o = grade(run, P3, 30).os; return o < 15 ? 'lo' : o <= 40 ? 'mid' : 'hi'; },
          reveal: (ctx, run) => { const g = grade(run, P3, 30); return L(tx`التجاوز ${g.os.toFixed(1)} %، ونسبة الاضمحلال $d = ${g.d.toFixed(2)}$. وبعد الحِمل: $\text{IAE} = ${g.iae.toFixed(2)}$ وأكبر خطأ ${g.emax.toFixed(3)}. والحساسية القصوى $M_s = ${msTxt(g.Ms)}$، فوق الحد الذي يعدّه الكتاب معقولًا. (الكتاب يذكر نسبة اضمحلال نحو الربع في المثال 4.1؛ والتجاوز و$M_s$ هنا محسوبان في اللعبة.)`, tx`Overshoot ${g.os.toFixed(1)} %, decay ratio $d = ${g.d.toFixed(2)}$. After the load: $\text{IAE} = ${g.iae.toFixed(2)}$ and the largest error ${g.emax.toFixed(3)}. The maximum sensitivity is $M_s = ${msTxt(g.Ms)}$, above the limit the book considers reasonable. (The book mentions a decay ratio of about one quarter in Example 4.1; the overshoot and $M_s$ here are computed in the game.)`); },
        }),
        numeric({
          say: L('اقرأ القمتين بنفسك.', 'Read the two peaks yourself.'),
          question: L(tx`في الطيرة السابقة: القمة الثانية فوق المرجع مقسومةً على الأولى. ما **نسبة الاضمحلال** $d$؟`, tx`In the previous flight: the second peak above the setpoint divided by the first. What is the **decay ratio** $d$?`),
          value: (ctx) => decayRatio((ctx.lastRun ?? flyNow(stdCfg(P3, RULES.znStep(SF3().a, SF3().L), { tL: 30, dur: 60 }))).log.filter((q) => q.t < 30), 1, 1), tol: { abs: 0.04 }, unit: '', digits: 2,
          hints: () => [L('القمة الأولى بعد الخطوة بنحو ثانيتين، والثانية بعدها بدور كامل. اطرح 1 (المرجع) من كلٍّ منهما ثم اقسم.', 'The first peak is about two seconds after the step, and the second one a full period later. Subtract 1 (the setpoint) from each, then divide.')],
          solution: (ctx, v) => L(tx`$d \approx ${v.toFixed(2)}$: قريب من الربع الذي قصده زيغلر ونيكولز.`, tx`$d \approx ${v.toFixed(2)}$: close to the quarter that Ziegler and Nichols aimed for.`),
        }),
        choice({
          question: L('لماذا جاء الضبط بهذا التذبذب؟', 'Why did the tuning come out this oscillatory?'),
          options: [
            { id: 'quarter', text: L('صُمّم الجدول بالمحاكاة لاضمحلال الربع (ζ ≈ 0.22)، فالتجاوز نحو 50 % والحساسية القصوى فوق 2', 'The table was designed by simulation for quarter-amplitude decay (ζ ≈ 0.22), so the overshoot is about 50 % and the maximum sensitivity above 2') },
            { id: 'measure', text: L('أخطأنا في قراءة المماس', 'We misread the tangent') },
            { id: 'sampling', text: L('أخذ العيّنات كل 0.02 s يزعزع الحلقة', 'Sampling every 0.02 s destabilizes the loop') },
          ],
          answer: 'quarter',
          feedback: (ctx, id) => (id === 'quarter' ? L(tx`نعم. $d = e^{-2\pi\zeta/\sqrt{1-\zeta^2}} = \tfrac14$ تعطي $\zeta = ${0.215}$، فالتجاوز $e^{-\pi\zeta/\sqrt{1-\zeta^2}} = ${(100 * RULES.overshootOfZeta(0.215)).toFixed(0)}\,\%$، و$M_s = ${RULES.msOfZeta(0.215).toFixed(2)}$ لحلقة الرتبة الثانية. والكتاب يعدّ هذا التخميد قليلًا. وعلاجه: كسب أصغر، و$b < 1$ لتجاوز المرجع.`, tx`Yes. $d = e^{-2\pi\zeta/\sqrt{1-\zeta^2}} = \tfrac14$ gives $\zeta = ${0.215}$, so the overshoot is $e^{-\pi\zeta/\sqrt{1-\zeta^2}} = ${(100 * RULES.overshootOfZeta(0.215)).toFixed(0)}\,\%$, and $M_s = ${RULES.msOfZeta(0.215).toFixed(2)}$ for the second-order loop. The book considers this damping poor. The remedy: a smaller gain, and $b < 1$ for the setpoint overshoot.`) : id === 'measure' ? L('قراءتك وافقت أرقام الكتاب (0.806 و0.218). الجدول نفسه يطلب هذا التذبذب.', 'Your reading matched the book’s numbers (0.806 and 0.218). The table itself asks for this oscillation.') : L('دور العيّنة صغير جدًّا هنا: الحساسية القصوى المحسوبة للحلقة المستمرة 2.78، والعيّنات تزيدها قليلًا لا غير.', 'The sampling period is very small here: the computed maximum sensitivity of the continuous loop is 2.78, and sampling raises it only slightly.')),
          record: 'explanation',
        }),
      ],
    },
    // ---------------------------------------------------------------------------------------------
    {
      id: 'zn-freq', title: L('طريقة الاستجابة الترددية', 'The frequency-response method'),
      outro: L('وجدتَ حافة التذبذب بيدك، وعرفتَ أن جدول زيغلر ونيكولز يحرّك نقطة واحدة من منحنى نايكويست إلى موضع ثابت.', 'You found the edge of oscillation by hand, and learned that the Ziegler–Nichols table moves one point of the Nyquist curve to a fixed position.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => { const q = sustain(sess?.log ?? [], 2); return L(tx`$K = ${(c.ctrl.Kp ?? 0).toFixed(2)}$. ${q.cycles >= 3 ? tx`نسبة آخر تأرجحين $${q.ratio.toFixed(3)}$، والدور $${q.period.toFixed(2)}\,\mathrm{s}$.` : 'لم تكتمل ثلاث دورات بعد.'}`, tx`$K = ${(c.ctrl.Kp ?? 0).toFixed(2)}$. ${q.cycles >= 3 ? tx`Ratio of the last two swings $${q.ratio.toFixed(3)}$, period $${q.period.toFixed(2)}\,\mathrm{s}$.` : 'Three cycles are not complete yet.'}`); },
        derive: [
          L(tx`**الكسب الحرج** $K_u$: بمتحكم تناسبي وحده يُرفع الكسب حتى يتذبذب المخرج تذبذبًا لا يكبر ولا يصغر. و**الدور الحرج** $T_u$ دور هذا التذبذب.`, tx`**Ultimate gain** $K_u$: with a proportional controller alone, the gain is raised until the output oscillates with an amplitude that neither grows nor shrinks. The **ultimate period** $T_u$ is the period of this oscillation.`),
          L(tx`**المعنى على منحنى نايكويست**: التذبذب المستديم يعني أن $L(i\omega_u) = K_u G(i\omega_u) = -1$. فـ $\arg G(i\omega_u) = -180°$ و$|G(i\omega_u)| = 1/K_u$. أي أن منحنى العملية يقطع المحور الحقيقي السالب عند $-1/K_u$، و$\omega_u = 2\pi/T_u$.`, tx`**What it means on the Nyquist curve**: a sustained oscillation means $L(i\omega_u) = K_u G(i\omega_u) = -1$. So $\arg G(i\omega_u) = -180°$ and $|G(i\omega_u)| = 1/K_u$. That is, the process curve crosses the negative real axis at $-1/K_u$, and $\omega_u = 2\pi/T_u$.`),
          L(tx`لعمليتنا $\arg G = -3\arctan\omega = -180°$ تعطي $\omega_u = \tan 60° = \sqrt3$، و$|G| = (1 + 3)^{-3/2} = \tfrac18$. فـ $K_u = 8$ و$T_u = 2\pi/\sqrt3 = 3.63\,\mathrm{s}$ (المثال 4.2 في الكتاب).`, tx`For our process $\arg G = -3\arctan\omega = -180°$ gives $\omega_u = \tan 60° = \sqrt3$, and $|G| = (1 + 3)^{-3/2} = \tfrac18$. So $K_u = 8$ and $T_u = 2\pi/\sqrt3 = 3.63\,\mathrm{s}$ (Example 4.2 in the book).`),
          L(tx`**الجدول 4.2**: $$\begin{array}{lccc} & K & T_i & T_d \\ \hline \text{P} & 0.5K_u & & \\ \text{PI} & 0.4K_u & 0.8T_u & \\ \text{PID} & 0.6K_u & 0.5T_u & 0.125T_u \end{array}$$`, tx`**Table 4.2**: $$\begin{array}{lccc} & K & T_i & T_d \\ \hline \text{P} & 0.5K_u & & \\ \text{PI} & 0.4K_u & 0.8T_u & \\ \text{PID} & 0.6K_u & 0.5T_u & 0.125T_u \end{array}$$`),
          L(tx`**أين تذهب النقطة؟** عند $\omega_u$: $\omega_u T_i = \pi$ و$\omega_u T_d = \pi/4$، فـ $$\begin{aligned} C(i\omega_u) &= 0.6K_u\left(1 + i\left(\tfrac{\pi}{4} - \tfrac{1}{\pi}\right)\right) \\ L(i\omega_u) &= -\tfrac{1}{K_u}\,C(i\omega_u) = -0.6 - 0.280\,i. \end{aligned}$$ ولمتحكم PI: $C = 0.4K_u\left(1 - \tfrac{i}{0.8\cdot 2\pi}\right)$، فـ $L(i\omega_u) = -0.4 + 0.080\,i$.`, tx`**Where does the point go?** At $\omega_u$: $\omega_u T_i = \pi$ and $\omega_u T_d = \pi/4$, so $$\begin{aligned} C(i\omega_u) &= 0.6K_u\left(1 + i\left(\tfrac{\pi}{4} - \tfrac{1}{\pi}\right)\right) \\ L(i\omega_u) &= -\tfrac{1}{K_u}\,C(i\omega_u) = -0.6 - 0.280\,i. \end{aligned}$$ For a PI controller: $C = 0.4K_u\left(1 - \tfrac{i}{0.8\cdot 2\pi}\right)$, so $L(i\omega_u) = -0.4 + 0.080\,i$.`),
          L(tx`ولأن $M_s \ge 1/|1 + L(i\omega)|$ عند كل $\omega$، فإن ضبط PID بهذا الجدول يعطي $M_s \ge 1/|0.4 - 0.28i| = 2.05$ **لكل عملية**، وPI يعطي $M_s \ge 1/|0.6 + 0.08i| = 1.65$.`, tx`And since $M_s \ge 1/|1 + L(i\omega)|$ at every $\omega$, a PID tuning by this table gives $M_s \ge 1/|0.4 - 0.28i| = 2.05$ **for every process**, and PI gives $M_s \ge 1/|0.6 + 0.08i| = 1.65$.`),
        ],
      },
      beats: [
        lesson(L('الطريقة الثانية لا تحتاج إلى مماس. تحتاج إلى جرأة: أن تقود الحلقة إلى حافة التذبذب.', 'The second method needs no tangent. It needs nerve: taking the loop to the edge of oscillation.'), [
          L(tx`افصل التكامل والتفاضل، واترك متحكمًا تناسبيًّا $u = K(r - y)$. ارفع $K$ شيئًا فشيئًا. بكسب صغير يخمد الاهتزاز بعد خطوة المرجع، وبكسب كبير يكبر. وبينهما **الكسب الحرج** $K_u$: تذبذب ثابت السعة، دوره **الدور الحرج** $T_u$.`, tx`Switch off the integral and derivative actions and keep a proportional controller $u = K(r - y)$. Raise $K$ step by step. With a small gain the ringing after a setpoint step dies out; with a large gain it grows. In between is the **ultimate gain** $K_u$: an oscillation of constant amplitude, whose period is the **ultimate period** $T_u$.`),
          L(tx`**لماذا يثبت التذبذب؟** إشارة جيبية تدور في الحلقة تعود مضروبةً في $-L(i\omega) = -K\,G(i\omega)$ (الإشارة السالبة من التغذية الراجعة). فإن كان $L(i\omega_u) = -1$ عادت كما خرجت تمامًا: لا تكبر ولا تصغر. وهذا يتطلب أن يؤخر $G$ الجيب $180°$ بالضبط وأن يكون $|G(i\omega_u)| = 1/K_u$.`, tx`**Why does the oscillation stay constant?** A sine travelling round the loop comes back multiplied by $-L(i\omega) = -K\,G(i\omega)$ (the minus sign is the negative feedback). If $L(i\omega_u) = -1$ it comes back exactly as it left: it neither grows nor shrinks. This requires $G$ to delay the sine by exactly $180°$ and $|G(i\omega_u)| = 1/K_u$.`),
        ]),
        fly({
          say: L(tx`متحكم تناسبي وحده على $\frac{1}{(1+s)^3}$، وخطوة مرجع عند $t = 1\,\mathrm{s}$. ابحث عن $K$ الذي يُبقي التذبذب ثابت السعة.`, tx`A proportional controller alone on $\frac{1}{(1+s)^3}$, and a setpoint step at $t = 1\,\mathrm{s}$. Find the $K$ that keeps the oscillation at constant amplitude.`),
          objective: L(tx`تذبذب مستديم: أربع دورات على الأقل، ونسبة آخر تأرجحين بين $0.95$ و$1.05$.`, tx`A sustained oscillation: at least four cycles, and the ratio of the last two swings between $0.95$ and $1.05$.`),
          setup: () => ({ ...sv(kuCfg(3)), scene: procScene(-0.5, 2), params: [pK({ min: 2, max: 12, step: 0.1, help: L('كسب المتحكم التناسبي وحده (Ki = Kd = 0).', 'Gain of the proportional controller alone (Ki = Kd = 0).') })], panels: PANELS, showMeasured: false }),
          check: (run) => {
            const q = sustain(run.log, 2);
            if (q.cycles < 4) return { ok: false, msg: L(tx`لم تكتمل أربع دورات تأرجح: الاهتزاز يخمد سريعًا. ارفع $K$.`, tx`Four swing cycles were not completed: the ringing dies out quickly. Raise $K$.`) };
            const ok = q.ratio >= 0.95 && q.ratio <= 1.05;
            return { ok, msg: L(tx`نسبة آخر تأرجحين $${q.ratio.toFixed(3)}$، والدور $${q.period.toFixed(2)}\,\mathrm{s}$. ${ok ? 'هذه حافة التذبذب.' : q.ratio < 0.95 ? 'الاهتزاز يخمد: ارفع K.' : 'الاهتزاز يكبر: أنقِص K.'}`, tx`Ratio of the last two swings $${q.ratio.toFixed(3)}$, period $${q.period.toFixed(2)}\,\mathrm{s}$. ${ok ? 'This is the edge of oscillation.' : q.ratio < 0.95 ? 'The ringing dies out: raise K.' : 'The ringing grows: lower K.'}`) };
          },
          onPass: (ctx, run) => { ctx.store.Ku = run.cfg.ctrl.Kp; ctx.store.Tu = sustain(run.log, 2).period; },
        }),
        numeric({
          say: L('قِس الدور من القمم.', 'Measure the period from the peaks.'),
          question: L(tx`كم **الدور الحرج** $T_u$ في طيرتك الناجحة؟ (الزمن بين قمتين متتاليتين)`, tx`What is the **ultimate period** $T_u$ in your successful flight? (The time between two consecutive peaks)`),
          value: (ctx) => tuOf(ctx), tol: { rel: 0.04 }, unit: 's', digits: 2,
          hints: () => [L('ضع المؤشر على قمتين متتاليتين في آخر الطيرة واطرح زمنيهما.', 'Put the cursor on two consecutive peaks at the end of the flight and subtract their times.')],
          solution: (ctx, v) => tx`$T_u \approx ${v.toFixed(2)}\,\mathrm{s}$.`,
        }),
        lesson(L('قارن ما وجدتَه بالحساب الدقيق.', 'Compare what you found with the exact calculation.'), () => [
          L(tx`للعملية $\frac{1}{(1+s)^3}$: $\arg G(i\omega) = -3\arctan\omega$، و$-180°$ تعني $\arctan\omega_u = 60°$، أي $\omega_u = \sqrt3$. ثم $|G(i\omega_u)| = \frac{1}{(1 + 3)^{3/2}} = \frac18$. فالحساب يعطي $K_u = ${U3().Ku.toFixed(3)}$ و$T_u = \frac{2\pi}{\sqrt3} = ${U3().Tu.toFixed(3)}\,\mathrm{s}$، وهما رقما الكتاب (8 و3.63).`, tx`For the process $\frac{1}{(1+s)^3}$: $\arg G(i\omega) = -3\arctan\omega$, and $-180°$ means $\arctan\omega_u = 60°$, that is, $\omega_u = \sqrt3$. Then $|G(i\omega_u)| = \frac{1}{(1 + 3)^{3/2}} = \frac18$. So the calculation gives $K_u = ${U3().Ku.toFixed(3)}$ and $T_u = \frac{2\pi}{\sqrt3} = ${U3().Tu.toFixed(3)}\,\mathrm{s}$, the book’s numbers (8 and 3.63).`),
          L(tx`ستجد حافتك أدنى قليلًا (نحو $7.8$) ودورك أطول قليلًا: المتحكم يقرأ القياس كل $0.02\,\mathrm{s}$ ويمسك الأمر بينهما، وهذا تأخير صغير يزيد على تأخير العملية. وفي المصنع، تجربة كهذه تهزّ الإنتاج، ولهذا اقترح أستروم وهاغلوند تجربة **المرحّل** (relay) التي تصل إلى الحافة نفسها بسعة محدودة.`, tx`You will find your edge a little lower (about $7.8$) and your period a little longer: the controller reads the measurement every $0.02\,\mathrm{s}$ and holds the command in between, which is a small delay added to the process delay. In a plant, an experiment like this shakes production, which is why Åström and Hägglund proposed the **relay** experiment, which reaches the same edge with a limited amplitude.`),
          L(tx`**الجدول 4.2 في الكتاب** (طريقة الاستجابة الترددية): $$\begin{array}{lccc} & K & T_i & T_d \\ \hline \text{P} & 0.5K_u & & \\ \text{PI} & 0.4K_u & 0.8T_u & \\ \text{PID} & 0.6K_u & 0.5T_u & 0.125T_u \end{array}$$`, tx`**Table 4.2 in the book** (frequency-response method): $$\begin{array}{lccc} & K & T_i & T_d \\ \hline \text{P} & 0.5K_u & & \\ \text{PI} & 0.4K_u & 0.8T_u & \\ \text{PID} & 0.6K_u & 0.5T_u & 0.125T_u \end{array}$$`),
        ]),
        numeric({
          question: (ctx) => L(tx`بالكسب الحرج الذي وجدتَه ($K_u = ${kuOf(ctx).toFixed(2)}$): ما كسب متحكم PID بالجدول 4.2؟`, tx`With the ultimate gain you found ($K_u = ${kuOf(ctx).toFixed(2)}$): what is the gain of a PID controller by Table 4.2?`),
          value: (ctx) => 0.6 * kuOf(ctx), tol: { rel: 0.02 }, unit: '', digits: 2,
          hints: () => [tx`$K = 0.6\,K_u$.`],
          solution: (ctx, v) => L(tx`$K = 0.6 \times ${kuOf(ctx).toFixed(2)} = ${v.toFixed(2)}$، و$T_i = 0.5T_u = ${(0.5 * tuOf(ctx)).toFixed(2)}\,\mathrm{s}$، و$T_d = 0.125T_u = ${(0.125 * tuOf(ctx)).toFixed(3)}\,\mathrm{s}$. (الكتاب بالقيم الدقيقة: $4.8$ و$1.81$ و$0.44$. والأخير زلّة صغيرة: $0.125 \times 3.63 = 0.45$.)`, tx`$K = 0.6 \times ${kuOf(ctx).toFixed(2)} = ${v.toFixed(2)}$, $T_i = 0.5T_u = ${(0.5 * tuOf(ctx)).toFixed(2)}\,\mathrm{s}$, and $T_d = 0.125T_u = ${(0.125 * tuOf(ctx)).toFixed(3)}\,\mathrm{s}$. (The book, with the exact values: $4.8$, $1.81$ and $0.44$. The last is a small slip: $0.125 \times 3.63 = 0.45$.)`),
        }),
        predict({
          id: 'zn-freq-ms', askBefore: true,
          say: L(tx`طِر بهذا الضبط: خطوة مرجع عند $t = 1\,\mathrm{s}$، وخطوة حِمل عند $t = 30\,\mathrm{s}$.`, tx`Fly this tuning: a setpoint step at $t = 1\,\mathrm{s}$, and a load step at $t = 30\,\mathrm{s}$.`),
          setup: (ctx) => ({ ...sv(stdCfg(P3, RULES.znFreq(kuOf(ctx), tuOf(ctx)), { tL: 30, dur: 60 })), scene: procScene(-0.2, 1.8), panels: TERM_PANELS, showMeasured: false }),
          question: L(tx`كم تتوقع **الحساسية القصوى** $M_s$ لهذه الحلقة؟`, tx`What **maximum sensitivity** $M_s$ do you expect for this loop?`),
          options: [{ id: 'lo', text: L(tx`أقل من $1.6$: متينة`, tx`Less than $1.6$: robust`) }, { id: 'mid', text: L(tx`بين $1.6$ و$2$`, tx`Between $1.6$ and $2$`) }, { id: 'hi', text: L(tx`أكثر من $2$`, tx`More than $2$`) }],
          outcome: (run) => { const ms = grade(run, P3, 30).Ms; return ms < 1.6 ? 'lo' : ms <= 2 ? 'mid' : 'hi'; },
          reveal: (ctx, run) => { const g = grade(run, P3, 30); return L(tx`$M_s = ${msTxt(g.Ms)}$، والتجاوز ${g.os.toFixed(1)} %، ونسبة الاضمحلال $${g.d.toFixed(2)}$، و$\text{IAE} = ${g.iae.toFixed(2)}$ بعد الحِمل. أحسن من طريقة الخطوة ($M_s = 2.78$ على هذه العملية)، ${g.Ms > 2 ? 'وما زال فوق 2' : 'وما زال عند حافة 2'}. سترى الآن أن هذا ليس صدفة.`, tx`$M_s = ${msTxt(g.Ms)}$, overshoot ${g.os.toFixed(1)} %, decay ratio $${g.d.toFixed(2)}$, and $\text{IAE} = ${g.iae.toFixed(2)}$ after the load. Better than the step method ($M_s = 2.78$ on this process), ${g.Ms > 2 ? 'but still above 2' : 'but still at the edge of 2'}. You will now see that this is no coincidence.`); },
        }),
        lesson(L('ما يفعله الجدول 4.2 على منحنى نايكويست.', 'What Table 4.2 does on the Nyquist curve.'), [
          L(tx`بالتناسبي وحده عند $K_u$ يمر المنحنى بالنقطة $-1$ عند $\omega_u$. والجدول يغيّر المتحكم، فينقل هذه النقطة. عند $\omega_u$: $\omega_u T_i = 2\pi \cdot 0.5 = \pi$ و$\omega_u T_d = 2\pi \cdot 0.125 = \pi/4$. والمتحكم $C(i\omega) = K\left(1 + \frac{1}{i\omega T_i} + i\omega T_d\right)$ يصير $$\begin{aligned} C(i\omega_u) &= 0.6K_u\left(1 + i\left(\tfrac{\pi}{4} - \tfrac{1}{\pi}\right)\right) \\ &= 0.6K_u\,(1 + 0.467\,i). \end{aligned}$$`, tx`With proportional control alone at $K_u$, the curve passes through the point $-1$ at $\omega_u$. The table changes the controller, and so moves this point. At $\omega_u$: $\omega_u T_i = 2\pi \cdot 0.5 = \pi$ and $\omega_u T_d = 2\pi \cdot 0.125 = \pi/4$. The controller $C(i\omega) = K\left(1 + \frac{1}{i\omega T_i} + i\omega T_d\right)$ becomes $$\begin{aligned} C(i\omega_u) &= 0.6K_u\left(1 + i\left(\tfrac{\pi}{4} - \tfrac{1}{\pi}\right)\right) \\ &= 0.6K_u\,(1 + 0.467\,i). \end{aligned}$$`),
          L(tx`و$G(i\omega_u) = -1/K_u$، فـ $L(i\omega_u) = -0.6 - 0.280\,i$. لاحظ أن $K_u$ اختفى: **النقطة تذهب إلى الموضع نفسه أيًّا كانت العملية**. والطريقة لا تعرف عن المنحنى إلا هذه النقطة.`, tx`And $G(i\omega_u) = -1/K_u$, so $L(i\omega_u) = -0.6 - 0.280\,i$. Notice that $K_u$ has dropped out: **the point goes to the same position whatever the process**. And the method knows nothing about the curve except this point.`),
        ]),
        numeric({
          say: L('هذه النقطة تحدّ المتانة من أسفل.', 'This point bounds the robustness from below.'),
          question: L(tx`كم يبعد $L(i\omega_u) = -0.6 - 0.280\,i$ عن $-1$؟ أي ما $|1 + L(i\omega_u)|$؟`, tx`How far is $L(i\omega_u) = -0.6 - 0.280\,i$ from $-1$? That is, what is $|1 + L(i\omega_u)|$?`),
          value: () => C.abs(C.add([1, 0], loopValue(P3, RULES.toCtrl(RULES.znFreq(U3().Ku, U3().Tu)), U3().wu))), tol: { abs: 0.01 }, unit: '', digits: 3,
          hints: () => [L(tx`$1 + L = 0.4 - 0.280\,i$، وطوله $\sqrt{0.4^2 + 0.28^2}$.`, tx`$1 + L = 0.4 - 0.280\,i$, and its length is $\sqrt{0.4^2 + 0.28^2}$.`)],
          solution: (ctx, v) => L(tx`$|1 + L| = ${v.toFixed(3)}$. ولأن $M_s$ مقلوب **أقرب** مسافة، فإن $M_s \ge 1/${v.toFixed(3)} = ${(1 / v).toFixed(2)}$ لكل عملية تُضبط بهذا الجدول إذا قيس $K_u$ و$T_u$ بدقة؛ وقياسك أدنى قليلًا من الحافة الحقيقية، فخرجت $M_s$ في طيرتك أصغر بقليل. وبالقيم الدقيقة ($K_u = 8$ و$T_u = 3.63$) على عمليتنا: $M_s = ${msOf(P3, RULES.toCtrl(RULES.znFreq(U3().Ku, U3().Tu))).toFixed(2)}$.`, tx`$|1 + L| = ${v.toFixed(3)}$. Since $M_s$ is the inverse of the **shortest** distance, $M_s \ge 1/${v.toFixed(3)} = ${(1 / v).toFixed(2)}$ for every process tuned by this table, if $K_u$ and $T_u$ are measured accurately; your measurement was slightly below the true edge, so $M_s$ in your flight came out a little smaller. With the exact values ($K_u = 8$ and $T_u = 3.63$) on our process: $M_s = ${msOf(P3, RULES.toCtrl(RULES.znFreq(U3().Ku, U3().Tu))).toFixed(2)}$.`),
        }),
        choice({
          question: L('أي الطريقتين تعتمد على معلومة أدق عن العملية؟', 'Which of the two methods relies on more accurate information about the process?'),
          options: [
            { id: 'freq', text: L('طريقة الاستجابة الترددية: تضع نقطة معلومة من منحنى نايكويست في موضع محدد', 'The frequency-response method: it places a known point of the Nyquist curve at a set position') },
            { id: 'step', text: L('طريقة الخطوة: المماس يلخص الاستجابة كلها', 'The step method: the tangent summarizes the whole response') },
            { id: 'same', text: L('سواء: كلتاهما تعطي الضبط نفسه', 'Neither: both give the same tuning') },
          ],
          answer: 'freq',
          feedback: (ctx, id) => (id === 'freq' ? L(tx`نعم. نقطة $\omega_u$ قيست بالتجربة نفسها، والجدول يضعها عند $-0.6 - 0.28i$. أما طريقة الخطوة فتقرّب العملية بمكامِل وزمن ميت، أي بمعلومة عن الترددات المنخفضة، ثم تستنتج منها ما يجري عند $\omega_u$. على عمليتنا: $M_s = 2.78$ بالخطوة و$${msOf(P3, RULES.toCtrl(RULES.znFreq(U3().Ku, U3().Tu))).toFixed(2)}$ بالتردد.`, tx`Yes. The point $\omega_u$ was measured by the experiment itself, and the table places it at $-0.6 - 0.28i$. The step method instead approximates the process by an integrator with dead time, that is, by information about low frequencies, and then infers from it what happens at $\omega_u$. On our process: $M_s = 2.78$ with the step method and $${msOf(P3, RULES.toCtrl(RULES.znFreq(U3().Ku, U3().Tu))).toFixed(2)}$ with the frequency method.`) : id === 'step' ? L(tx`المماس يلخص بداية الاستجابة، أي الترددات المنخفضة، والاستقرار يُحسم عند $\omega_u$. لهذا جاء $M_s = 2.78$ بالخطوة مقابل $2.13$ بالتردد على عمليتنا.`, tx`The tangent summarizes the start of the response, that is, the low frequencies, and stability is decided at $\omega_u$. This is why $M_s = 2.78$ came out with the step method against $2.13$ with the frequency method on our process.`) : L(tx`طرت بالضبطين: $K = 5.5$ مقابل $4.8$، و$T_i = 1.61$ مقابل $1.81$. والحساسية القصوى $2.78$ مقابل $2.13$.`, tx`You flew both tunings: $K = 5.5$ against $4.8$, and $T_i = 1.61$ against $1.81$. The maximum sensitivity is $2.78$ against $2.13$.`)),
          record: 'explanation',
        }),
      ],
    },
    // ---------------------------------------------------------------------------------------------
    {
      id: 'zn-transfer', title: L('عيوب القاعدة القديمة', 'Shortcomings of the old rule'),
      vars: znVars,
      outro: L('روّضتَ ضبط زيغلر ونيكولز على عملية لم ترها من قبل. القاعدة نقطة بداية، والحساسية القصوى هي الحَكَم.', 'You tamed a Ziegler–Nichols tuning on a process you had never seen. The rule is a starting point, and the maximum sensitivity is the judge.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => L(tx`$K = ${(c.ctrl.Kp ?? 0).toFixed(2)}$، و$T_i = ${(c.ctrl.Ti ?? 0).toFixed(2)}\,\mathrm{s}$، و$T_d = ${(c.ctrl.Td ?? 0).toFixed(2)}\,\mathrm{s}$. الخطأ الآن $e = ${(s.e ?? 0).toFixed(3)}$.`, tx`$K = ${(c.ctrl.Kp ?? 0).toFixed(2)}$, $T_i = ${(c.ctrl.Ti ?? 0).toFixed(2)}\,\mathrm{s}$, and $T_d = ${(c.ctrl.Td ?? 0).toFixed(2)}\,\mathrm{s}$. The error is now $e = ${(s.e ?? 0).toFixed(3)}$.`),
        derive: [
          L(tx`**عملية الرتبة الأولى بزمن ميت** $G(s) = \frac{K_p\,e^{-sL}}{1 + sT}$: استجابتها للخطوة صفر حتى $L$، ثم $K_p\left(1 - e^{-(t-L)/T}\right)$. أشد الميل عند $t = L$ نفسه ومقداره $K_p/T$، فالمماس يقطع محور الزمن عند $L$، و$a = \frac{K_p}{T}\,L$.`, tx`**The first-order process with dead time** $G(s) = \frac{K_p\,e^{-sL}}{1 + sT}$: its step response is zero until $L$, then $K_p\left(1 - e^{-(t-L)/T}\right)$. The steepest slope is at $t = L$ itself and equals $K_p/T$, so the tangent crosses the time axis at $L$, and $a = \frac{K_p}{T}\,L$.`),
          L(tx`**الزمن الميت المعياري** $\tau = \frac{L}{L + T}$ بين 0 و1: قريب من الصفر إذا غلب الثابت الزمني، وقريب من 1 إذا غلب الزمن الميت. وحالات الكتاب: الأولى $\tau < 0.15$، والثانية $0.15 \le \tau \le 0.4$ (موطن PID بزيغلر ونيكولز)، والثالثة $\tau > 0.4$ (يسوء فيها الأداء).`, tx`**The normalized dead time** $\tau = \frac{L}{L + T}$ lies between 0 and 1: close to zero when the time constant dominates, and close to 1 when the dead time dominates. The book’s cases: the first $\tau < 0.15$, the second $0.15 \le \tau \le 0.4$ (the home ground of Ziegler–Nichols PID), and the third $\tau > 0.4$ (where performance deteriorates).`),
          L(tx`**ما ينقص الطريقة** (الفقرة 4.3): صُمّمت لربع الاضمحلال، فالكسب أكبر من اللازم بمرتين إلى ثلاث مرات، كما يقول الكتاب، و$M_s > 2$. وتجاوز المرجع كبير، ويُخفَّض بوزن المرجع $b < 1$. وPI بها ضعيف التكامل إذا زاد $\tau$ على نحو $0.3$.`, tx`**What the method lacks** (section 4.3): it was designed for quarter-amplitude decay, so the gain is two to three times too large, as the book says, and $M_s > 2$. The setpoint overshoot is large, and is reduced with setpoint weight $b < 1$. Its PI has weak integral action when $\tau$ exceeds about $0.3$.`),
          L(tx`**والعلاج الأبسط**: أبقِ $T_i$ و$T_d$ وأنقِص $K$. لا يمس هذا نسبة الحدود الثلاثة عند تردد ما، وإنما يقصّر المتجه $L(i\omega)$ كله نحو الأصل، فيبعد المنحنى عن $-1$.`, tx`**And the simplest remedy**: keep $T_i$ and $T_d$ and lower $K$. This does not change the ratio of the three terms at any frequency; it shrinks the whole vector $L(i\omega)$ towards the origin, which moves the curve away from $-1$.`),
        ],
      },
      beats: [
        lesson(L('عملية جديدة في المصفاة: خزان واحد يسبقه أنبوب طويل.', 'A new process in the refinery: a single tank preceded by a long pipe.'), [
          L(tx`نموذجها **رتبة أولى بزمن ميت**: $G(s) = \frac{K_p\,e^{-sL}}{1 + sT}$. الخطوة لا تظهر في المخرج قبل $L$، ثم يصعد المخرج بأشد ميل له، $K_p/T$، ويتباطأ. فالمماس عند $t = L$ يعطي $a = K_p L/T$ بالضبط.`, tx`Its model is **first order with dead time**: $G(s) = \frac{K_p\,e^{-sL}}{1 + sT}$. The step does not appear at the output before $L$; then the output rises with its steepest slope, $K_p/T$, and slows down. So the tangent at $t = L$ gives exactly $a = K_p L/T$.`),
          L(tx`ويقيس الكتاب صعوبة العملية بـ **الزمن الميت المعياري** $\tau = \frac{L}{L + T}$. الحالة الأولى ($\tau < 0.15$): الثابت الزمني غالب، والعملية سهلة. الثانية ($0.15$ إلى $0.4$): موطن PID بزيغلر ونيكولز. الثالثة ($\tau > 0.4$): الزمن الميت غالب، والطريقة تسيء.`, tx`The book measures how hard the process is by the **normalized dead time** $\tau = \frac{L}{L + T}$. Case one ($\tau < 0.15$): the time constant dominates, and the process is easy. Case two ($0.15$ to $0.4$): the home ground of Ziegler–Nichols PID. Case three ($\tau > 0.4$): the dead time dominates, and the method does badly.`),
          L(tx`**وعيوب الطريقة كما يعدّها الكتاب**: صُمّمت لربع الاضمحلال، فالكسب أكبر من اللازم بمرتين إلى ثلاث مرات، و$M_s > 2$، وتجاوز المرجع كبير. والعلاج الأبسط: أبقِ $T_i$ و$T_d$ وأنقِص $K$، فيصغر $L(i\omega)$ عند كل تردد بالنسبة نفسها ويبعد المنحنى عن $-1$.`, tx`**The method’s shortcomings, as the book lists them**: it was designed for quarter-amplitude decay, so the gain is two to three times too large, $M_s > 2$, and the setpoint overshoot is large. The simplest remedy: keep $T_i$ and $T_d$ and lower $K$, so that $L(i\omega)$ shrinks by the same ratio at every frequency and the curve moves away from $-1$.`),
        ]),
        numeric({
          say: (ctx) => L(tx`العملية: $K_p = ${ctx.vars.K}$، و$T = ${ctx.vars.T}\,\mathrm{s}$، و$L = ${ctx.vars.L}\,\mathrm{s}$.`, tx`The process: $K_p = ${ctx.vars.K}$, $T = ${ctx.vars.T}\,\mathrm{s}$, and $L = ${ctx.vars.L}\,\mathrm{s}$.`),
          question: L(tx`احسب $a = K_pL/T$، ثم كسب PID بطريقة الخطوة، $K = 1.2/a$.`, tx`Compute $a = K_pL/T$, then the gain of a PID by the step method, $K = 1.2/a$.`),
          value: (ctx) => znTune(ctx.vars).K, tol: { rel: 0.02 }, unit: '', digits: 2,
          hints: (ctx) => [tx`$a = ${ctx.vars.K} \times ${ctx.vars.L} / ${ctx.vars.T} = ${((ctx.vars.K * ctx.vars.L) / ctx.vars.T).toFixed(3)}$.`],
          solution: (ctx, v) => L(tx`$K = 1.2/a = ${v.toFixed(2)}$، و$T_i = 2L = ${(2 * ctx.vars.L).toFixed(2)}\,\mathrm{s}$، و$T_d = L/2 = ${(ctx.vars.L / 2).toFixed(2)}\,\mathrm{s}$. و$\tau = ${RULES.tau(ctx.vars.L, ctx.vars.T).toFixed(2)}$.`, tx`$K = 1.2/a = ${v.toFixed(2)}$, $T_i = 2L = ${(2 * ctx.vars.L).toFixed(2)}\,\mathrm{s}$, and $T_d = L/2 = ${(ctx.vars.L / 2).toFixed(2)}\,\mathrm{s}$. And $\tau = ${RULES.tau(ctx.vars.L, ctx.vars.T).toFixed(2)}$.`),
        }),
        predict({
          id: 'zn-transfer-ms', askBefore: true,
          say: L('طِر بضبط زيغلر ونيكولز على هذه العملية: خطوة مرجع، ثم خطوة حِمل.', 'Fly the Ziegler–Nichols tuning on this process: a setpoint step, then a load step.'),
          setup: (ctx) => ({ ...sv(znFlightCfg(ctx.vars, znTune(ctx.vars))), scene: procScene(-0.3, 1.9), panels: TERM_PANELS, showMeasured: false }),
          question: L(tx`هل تتجاوز الحساسية القصوى $M_s$ القيمة $2$؟`, tx`Does the maximum sensitivity $M_s$ exceed $2$?`),
          options: [{ id: 'yes', text: L(tx`نعم، $M_s > 2$`, tx`Yes, $M_s > 2$`) }, { id: 'no', text: L(tx`لا، $M_s \le 2$`, tx`No, $M_s \le 2$`) }],
          outcome: (run, ctx) => (grade(run, znModel(ctx.vars), znTL(ctx.vars)).Ms > 2 ? 'yes' : 'no'),
          reveal: (ctx, run) => { const g = grade(run, znModel(ctx.vars), znTL(ctx.vars)); return L(tx`$M_s = ${msTxt(g.Ms)}$، والتجاوز ${g.os.toFixed(1)} %، و$\text{IAE} = ${g.iae.toFixed(2)}$ بعد الحِمل. ${g.Ms > 2 ? 'عصبية كما وعد الكتاب.' : 'هذه المرة بقيت دون 2.'}`, tx`$M_s = ${msTxt(g.Ms)}$, overshoot ${g.os.toFixed(1)} %, and $\text{IAE} = ${g.iae.toFixed(2)}$ after the load. ${g.Ms > 2 ? 'Aggressive, as the book promised.' : 'This time it stayed below 2.'}`); },
        }),
        fly({
          say: L(tx`أبقِ $T_i$ و$T_d$ على قيم زيغلر ونيكولز، وأنقِص الكسب وحده.`, tx`Keep $T_i$ and $T_d$ at the Ziegler–Nichols values, and lower the gain alone.`),
          objective: L(tx`$1.5 \le M_s \le 1.8$: متينة دون إفراط في الحذر، والحلقة مستقرة.`, tx`$1.5 \le M_s \le 1.8$: robust without excessive caution, and the loop stable.`),
          setup: (ctx) => {
            const z = znTune(ctx.vars);
            return { ...sv(znFlightCfg(ctx.vars, z)), scene: procScene(-0.3, 1.9), params: [pK({ min: r2(0.2 * z.K), max: r2(z.K), step: Math.max(0.01, r2(z.K / 20)), fine: 0.01 })], panels: TERM_PANELS, showMeasured: false, mutate: stdMutate };
          },
          extraUI: (api) => liveLine(api, (c) => L(tx`قبل الطيران: $M_s = ${msTxt(msCfg(c))}$ لهذا الكسب.`, tx`Before flying: $M_s = ${msTxt(msCfg(c))}$ for this gain.`)),
          check: (run, ctx) => {
            const g = grade(run, znModel(ctx.vars), znTL(ctx.vars));
            if (!g.stable) return { ok: false, msg: L('لم يسكن الخطأ قبل نهاية الطيرة. أنقِص K.', 'The error did not settle before the end of the flight. Lower K.') };
            const ok = g.Ms >= 1.5 && g.Ms <= 1.8;
            return { ok, msg: L(tx`$M_s = ${g.Ms.toFixed(2)}$، والتجاوز ${g.os.toFixed(1)} %، و$\text{IAE} = ${g.iae.toFixed(2)}$. ${ok ? 'في المدى المطلوب.' : g.Ms > 1.8 ? 'ما زال الكسب كبيرًا.' : 'أفرطت في الحذر: ارفع K قليلًا.'}`, tx`$M_s = ${g.Ms.toFixed(2)}$, overshoot ${g.os.toFixed(1)} %, and $\text{IAE} = ${g.iae.toFixed(2)}$. ${ok ? 'In the required range.' : g.Ms > 1.8 ? 'The gain is still too large.' : 'You were overcautious: raise K a little.'}`) };
          },
          onPass: (ctx, run) => { ctx.store.Kpass = run.cfg.ctrl.Kp; },
          record: 'transfer',
        }),
        numeric({
          question: L(tx`كم مرة كان كسب زيغلر ونيكولز أكبر من كسبك الناجح؟ ($K_{ZN}/K$)`, tx`How many times larger was the Ziegler–Nichols gain than your successful gain? ($K_{ZN}/K$)`),
          value: (ctx) => znTune(ctx.vars).K / (ctx.store.Kpass ?? 0.55 * znTune(ctx.vars).K), tol: { rel: 0.03 }, unit: '', digits: 2,
          hints: (ctx) => [L(tx`$K_{ZN} = ${znTune(ctx.vars).K.toFixed(2)}$، وكسبك $${(ctx.store.Kpass ?? 0).toFixed(2)}$.`, tx`$K_{ZN} = ${znTune(ctx.vars).K.toFixed(2)}$, and your gain is $${(ctx.store.Kpass ?? 0).toFixed(2)}$.`)],
          solution: (ctx, v) => L(tx`$${v.toFixed(2)}$ مرة. والكتاب يقول: الكسب أكبر من اللازم بمرتين إلى ثلاث مرات في الغالب. على هذه العملية، بلغ الحد $M_s \le 1.8$ بنحو ${v.toFixed(1)} مرة.`, tx`$${v.toFixed(2)}$ times. The book says the gain is usually two to three times too large. On this process, the limit $M_s \le 1.8$ was reached at about ${v.toFixed(1)} times.`),
        }),
        choice({
          question: L('ما خلاصة ما رأيته في طريقتي زيغلر ونيكولز؟', 'What is the lesson of what you saw in the two Ziegler–Nichols methods?'),
          options: [
            { id: 'start', text: L('تعطيان نقطة بداية سريعة، لكنهما تستهدفان ربع الاضمحلال، فالكسب كبير وMs فوق 2؛ يُنقَص الكسب ويُقاس Ms', 'They give a quick starting point, but they aim at quarter-amplitude decay, so the gain is large and Ms above 2; lower the gain and measure Ms') },
            { id: 'final', text: L('تعطيان الضبط النهائي الأمثل لكل عملية', 'They give the final, optimal tuning for every process') },
            { id: 'never', text: L('لا تصلحان لشيء', 'They are good for nothing') },
          ],
          answer: 'start',
          feedback: (ctx, id) => (id === 'start' ? L('نعم. وفي فصلي «ضبط لامدا» و«κ وτ وجداول الضبط» قاعدتان تبدآن من المتانة نفسها.', 'Yes. The chapters “Lambda tuning” and “κ, τ and the tuning tables” give two rules that start from robustness itself.') : id === 'final' ? L(tx`رأيت $M_s > 2$ على عمليتين، وتجاوزًا قارب ثلثي المسافة. القاعدة تستهدف ربع الاضمحلال، وهذا تخميد قليل.`, tx`You saw $M_s > 2$ on two processes, and an overshoot of nearly two thirds of the distance. The rule aims at quarter-amplitude decay, and that is poor damping.`) : L('كانت ضبطاتها مستقرة، وبعد إنقاص الكسب صارت متينة. هي نقطة بداية رخيصة.', 'Their tunings were stable, and after lowering the gain they became robust. They are a cheap starting point.')),
          record: 'explanation',
        }),
      ],
    },
  ],
};

// =================================================================================================
// الفصل الثاني من الباب: ضبط لامدا وفخ حذف القطب (الفقرة 4.5 من الكتاب)
// =================================================================================================
// The λ slider means: PI with K = T/(Kp(L + λT)) and Ti = T, read from the process in the cfg.
const lamMutate = (c) => {
  const s = RULES.lambdaPI({ Kp: c.params.K, T: c.params.T, L: c.actuator?.delay ?? 0 }, c.ctrl.lam);
  c.ctrl.Kp = s.K; c.ctrl.Ki = s.K / s.Ti; c.ctrl.Kd = 0; c.ctrl.Ti = s.Ti;
};
const lamStd = (p, lam) => RULES.lambdaPI({ Kp: p.K ?? 1, T: p.T ?? 1, L: p.L ?? 0 }, lam);
const lamCfg = (p, lam, o) => { const c = stdCfg(p, lamStd(p, lam), o); c.ctrl.lam = lam; return c; };
// Smallest λ with Ms ≤ target (Ms falls monotonically as λ grows).
function lamMin(p, target) {
  const ms = (l) => msOf(p, RULES.toCtrl(lamStd(p, l)));
  let lo = 0.02, hi = 6;
  if (ms(lo) <= target) return lo;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (ms(m) <= target) hi = m; else lo = m; }
  return hi;
}
// After a load step at tL: the peak error, and how long after that peak the error stays above 10 % of it.
function tailTime(log, tL) {
  const ld = log.filter((q) => q.t >= tL);
  let pk = ld[0];
  for (const q of ld) if (Math.abs(q.r - q.y) > Math.abs(pk.r - pk.y)) pk = q;
  const e0 = Math.abs(pk.r - pk.y);
  let last = pk.t;
  for (const q of ld) if (q.t > pk.t && Math.abs(q.r - q.y) > 0.1 * e0) last = q.t;
  return { peak: e0, tPeak: pk.t, tail: last - pk.t };
}
// Ms against λ for e^{−s}/(1+s) (so λT/L = λ): exact predictive PI, its PI form, and the book's printed formula.
const LAM_CURVE = lazy(() => Array.from({ length: 30 }, (_, i) => { const l = 0.1 * 30 ** (i / 29); return { l, ppi: RULES.ppiMs(l), pi: msOf(FOTD, RULES.toCtrl(lamStd(FOTD, l))) }; }));
const HAAL = RULES.haalmanPI({ Kp: 1, T: 10, L: 1 });      // K = 6.67, Ti = 10 (Fig. 4.20)
const HAAL_F = RULES.haalmanPI({ Kp: 1, T: 1, L: 1 });     // K = 2/3, Ti = 1 (Fig. 4.19)
const trapCfg = (std) => stdCfg(SLOW, std, { tL: 30, dur: 90 });
const TRAP = new Map();
const assessTrap = (std) => { const k = JSON.stringify(std); if (!TRAP.has(k)) { const run = flyNow(trapCfg(std)); TRAP.set(k, grade(run, SLOW, 30)); } return TRAP.get(k); };
const FAST0 = lazy(() => grade(flyNow(stdCfg(FOTD, HAAL_F, { tL: 30, dur: 90 })), FOTD, 30));
const assessFast = () => FAST0();

// la-transfer: a fresh FOTD process with 0.4 ≤ L/T ≤ 1.2.
function lamVars(rng) {
  const K = [0.5, 1, 2][Math.floor(rng.next() * 3)];
  const T = [2, 3, 4][Math.floor(rng.next() * 3)];
  const L = r2(Math.round(((0.4 + 0.8 * rng.next()) * T) / 0.1) * 0.1);
  return { K, T, L };
}
const lamDur = (v) => Math.round(1 + 10 * (v.L + 2.5 * v.T));
const lamLoad = (v, lam) => lamCfg(v, lam, { tSp: null, tL: 1, dur: lamDur(v) });
const LAM_MIN = new Map();
const lamMinOf = (v) => { const k = `${v.K}/${v.T}/${v.L}`; if (!LAM_MIN.has(k)) LAM_MIN.set(k, lamMin(v, 1.6)); return LAM_MIN.get(k); };
const ieCap = (v) => v.K * (v.L + (lamMinOf(v) + 0.3) * v.T);

const LAMBDA = {
  id: 'lambda', num: 0, title: L('ضبط لامدا', 'Lambda tuning'), place: L('مصفاة الوادي', 'Canyon Refinery'),
  skill: L('التصميم المباشر من حلقة مغلقة مطلوبة، وضبط لامدا لعملية الرتبة الأولى بزمن ميت، ومقايضة السرعة بالمتانة باختيار λ، وفخ حذف القطب البطيء أمام اضطراب الحِمل.', 'Direct synthesis from a desired closed loop, lambda tuning of a first-order process with dead time, trading speed for robustness through the choice of λ, and the trap of cancelling a slow pole when a load disturbance arrives.'),
  missions: [
    // ---------------------------------------------------------------------------------------------
    {
      id: 'la-synth', title: L('اطلب الحلقة التي تريد', 'Ask for the loop you want'),
      outro: L('اخترتَ سرعة الحلقة المغلقة بعدد واحد، وعرفتَ ثمنها بالحساسية القصوى.', 'You chose the speed of the closed loop with a single number, and learned its price in maximum sensitivity.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => { const lam = c.ctrl.lam ?? 1; return L(tx`$\lambda = ${lam.toFixed(2)}$، فالثابت الزمني المطلوب للحلقة $\lambda T = ${(lam * (c.params?.T ?? 1)).toFixed(2)}\,\mathrm{s}$، و$K = ${(c.ctrl.Kp ?? 0).toFixed(3)}$. الخطأ الآن $e = ${(s.e ?? 0).toFixed(3)}$.`, tx`$\lambda = ${lam.toFixed(2)}$, so the desired closed-loop time constant is $\lambda T = ${(lam * (c.params?.T ?? 1)).toFixed(2)}\,\mathrm{s}$, and $K = ${(c.ctrl.Kp ?? 0).toFixed(3)}$. The error is now $e = ${(s.e ?? 0).toFixed(3)}$.`); },
        derive: [
          L(tx`**التصميم المباشر** (المعادلة 4.34): الحلقة المغلقة من المرجع إلى المخرج $G_0 = \frac{GC}{1 + GC}$. اضرب الطرفين في $1 + GC$: $G_0 + G_0 GC = GC$، أي $GC(1 - G_0) = G_0$، فإن $$C = \frac{1}{G}\cdot\frac{G_0}{1 - G_0}.$$ المتحكم يقلب العملية: كل قطب في $G$ يصير صفرًا في $C$ ويُحذَف.`, tx`**Direct synthesis** (equation 4.34): the closed loop from setpoint to output is $G_0 = \frac{GC}{1 + GC}$. Multiply both sides by $1 + GC$: $G_0 + G_0 GC = GC$, that is, $GC(1 - G_0) = G_0$, so $$C = \frac{1}{G}\cdot\frac{G_0}{1 - G_0}.$$ The controller inverts the process: every pole of $G$ becomes a zero of $C$ and is cancelled.`),
          L(tx`**ضبط لامدا** (Dahlin وHigham، 1968): للعملية $G = \frac{K_p e^{-sL}}{1 + sT}$ نطلب $G_0 = \frac{e^{-sL}}{1 + s\lambda T}$: الزمن الميت نفسه (لا يُلغى)، ثم رتبة أولى ثابتها $\lambda T$. فـ $$C = \frac{1 + sT}{K_p\left(1 + s\lambda T - e^{-sL}\right)} \quad (4.35)$$ وهذا **متحكم PI التنبّئي** (PPI): PI يطرح أثر ما أرسله ولم يظهر بعد في القياس.`, tx`**Lambda tuning** (Dahlin and Higham, 1968): for the process $G = \frac{K_p e^{-sL}}{1 + sT}$ we ask for $G_0 = \frac{e^{-sL}}{1 + s\lambda T}$: the same dead time (it is not removed), then a first-order lag with time constant $\lambda T$. So $$C = \frac{1 + sT}{K_p\left(1 + s\lambda T - e^{-sL}\right)} \quad (4.35)$$ This is the **predictive PI controller** (PPI): a PI that subtracts the effect of what it has sent but has not yet appeared in the measurement.`),
          L(tx`**صيغة PI**: قرّب $e^{-sL} \approx 1 - sL$ (أول حدّين من متسلسلة تايلور). يصير المقام $K_p\,s\,(L + \lambda T)$، فـ $$\begin{gathered} C \approx \frac{1 + sT}{K_p s (L + \lambda T)} = K\left(1 + \frac{1}{sT}\right), \\ K = \frac{T}{K_p(L + \lambda T)}, \quad T_i = T. \end{gathered}$$ وهي نتيجة IMC نفسها بمرشّح $T_f = \lambda T$.`, tx`**The PI form**: approximate $e^{-sL} \approx 1 - sL$ (the first two terms of the Taylor series). The denominator becomes $K_p\,s\,(L + \lambda T)$, so $$\begin{gathered} C \approx \frac{1 + sT}{K_p s (L + \lambda T)} = K\left(1 + \frac{1}{sT}\right), \\ K = \frac{T}{K_p(L + \lambda T)}, \quad T_i = T. \end{gathered}$$ This is the same result as IMC with filter $T_f = \lambda T$.`),
          L(tx`**مساحة الخطأ**: $\text{IE} = T_i/K = K_p(L + \lambda T)$، للصيغتين كلتيهما (الكتاب يبرهنها للـ PPI بمكاملة 4.38).`, tx`**Integrated error**: $\text{IE} = T_i/K = K_p(L + \lambda T)$, for both forms (the book proves it for the PPI by integrating 4.38).`),
          L(tx`**المتانة**: لـ PPI الدقيق $S = 1 - \frac{e^{-sL}}{1 + s\lambda T}$، و$|S| \le 1 + \frac{1}{|1 + i\omega\lambda T|} < 2$، فـ $M_s < 2$ دائمًا، وتتوقف على $\lambda T/L$ وحدها.`, tx`**Robustness**: for the exact PPI $S = 1 - \frac{e^{-sL}}{1 + s\lambda T}$, and $|S| \le 1 + \frac{1}{|1 + i\omega\lambda T|} < 2$, so $M_s < 2$ always, and it depends on $\lambda T/L$ alone.`),
        ],
      },
      beats: [
        lesson(L('في فصل «طريقة زيغلر ونيكولز» أعطتك القاعدة متحكمًا، وحكمتَ أنت على الحلقة بعده. هنا تبدأ من الحلقة.', 'In the “Ziegler–Nichols methods” chapter the rule gave you a controller, and you judged the loop afterwards. Here you start from the loop.'), [
          L(tx`**التصميم المباشر**: قرِّر أولًا الحلقة المغلقة التي تريدها، $G_0 = \frac{Y}{R}$، ثم احسب المتحكم الذي يعطيها. من $G_0 = \frac{GC}{1 + GC}$: اضرب في $1 + GC$ واجمع حدود $GC$، تحصل على $$C = \frac{1}{G}\cdot\frac{G_0}{1 - G_0}.$$`, tx`**Direct synthesis**: first decide the closed loop you want, $G_0 = \frac{Y}{R}$, then compute the controller that gives it. From $G_0 = \frac{GC}{1 + GC}$: multiply by $1 + GC$ and collect the $GC$ terms, and you get $$C = \frac{1}{G}\cdot\frac{G_0}{1 - G_0}.$$`),
          L(tx`عمليتنا رتبة أولى بزمن ميت: $G = \frac{K_p e^{-sL}}{1 + sT}$. الزمن الميت لا يُلغى (لا متحكم يرى المستقبل)، فنطلب $G_0 = \frac{e^{-sL}}{1 + s\lambda T}$: يتأخر المخرج $L$ ثم يتبع المرجع برتبة أولى ثابتها الزمني $\lambda T$. فـ $\lambda = 1$ سرعة العملية نفسها، و$\lambda < 1$ أسرع، و$\lambda > 1$ أبطأ.`, tx`Our process is first order with dead time: $G = \frac{K_p e^{-sL}}{1 + sT}$. The dead time cannot be removed (no controller sees the future), so we ask for $G_0 = \frac{e^{-sL}}{1 + s\lambda T}$: the output is delayed by $L$, then follows the setpoint as a first-order lag with time constant $\lambda T$. So $\lambda = 1$ is the speed of the process itself, $\lambda < 1$ is faster, and $\lambda > 1$ slower.`),
          L(tx`عوّض وقرّب $e^{-sL} \approx 1 - sL$ (من متسلسلة تايلور)، تحصل على متحكم PI: $$K = \frac{T}{K_p(L + \lambda T)}, \qquad T_i = T.$$ لاحظ $T_i = T$: صفر المتحكم عند $s = -1/T$ يحذف قطب العملية. احفظ هذه الملاحظة، فستعود إليها في المهمة التالية.`, tx`Substitute and approximate $e^{-sL} \approx 1 - sL$ (from the Taylor series), and you get a PI controller: $$K = \frac{T}{K_p(L + \lambda T)}, \qquad T_i = T.$$ Notice $T_i = T$: the controller zero at $s = -1/T$ cancels the process pole. Keep this in mind; you will come back to it in the next mission.`),
        ]),
        predict({
          id: 'la-t63', askBefore: true,
          say: L(tx`العملية $\frac{e^{-s}}{1 + s}$ ($K_p = 1$ و$T = 1$ و$L = 1$)، وضبط لامدا بـ $\lambda = 1$: $K = 0.5$ و$T_i = 1$. خطوة مرجع عند $t = 1\,\mathrm{s}$.`, tx`The process $\frac{e^{-s}}{1 + s}$ ($K_p = 1$, $T = 1$ and $L = 1$), with lambda tuning at $\lambda = 1$: $K = 0.5$ and $T_i = 1$. A setpoint step at $t = 1\,\mathrm{s}$.`),
          setup: () => ({ ...sv(lamCfg(FOTD, 1, { dur: 15 })), scene: procScene(-0.1, 1.3), panels: TERM_PANELS, showMeasured: false }),
          question: L(tx`بعد كم ثانية من خطوة المرجع يبلغ المخرج $63\,\%$ من قيمته النهائية؟`, tx`How many seconds after the setpoint step does the output reach $63\,\%$ of its final value?`),
          options: [{ id: '1', text: L(tx`نحو $1\,\mathrm{s}$`, tx`About $1\,\mathrm{s}$`) }, { id: '2', text: L(tx`نحو $2\,\mathrm{s}$`, tx`About $2\,\mathrm{s}$`) }, { id: '4', text: L(tx`نحو $4\,\mathrm{s}$`, tx`About $4\,\mathrm{s}$`) }],
          outcome: (run) => { const t = (M.crossing(run.log, 0.632)?.t ?? 99) - 1; return t < 1.5 ? '1' : t < 3 ? '2' : '4'; },
          reveal: (ctx, run) => { const t = (M.crossing(run.log, 0.632)?.t ?? NaN) - 1; return L(tx`بلغ $63\,\%$ بعد $${t.toFixed(2)}\,\mathrm{s}$. والحلقة المطلوبة $\frac{e^{-s}}{1 + s}$ تبلغه بعد $L + \lambda T = 2\,\mathrm{s}$. الفرق من تقريب $e^{-sL} \approx 1 - sL$: متحكم PI لا يطابق الحلقة المطلوبة تمامًا.`, tx`It reached $63\,\%$ after $${t.toFixed(2)}\,\mathrm{s}$. The desired loop $\frac{e^{-s}}{1 + s}$ reaches it after $L + \lambda T = 2\,\mathrm{s}$. The difference comes from the approximation $e^{-sL} \approx 1 - sL$: a PI controller does not match the desired loop exactly.`); },
        }),
        lesson(L('كم يكلّف الحِمل مع هذا الضبط؟', 'What does a load cost with this tuning?'), [
          L(tx`تعرف من فصل «طريقة زيغلر ونيكولز» أن $\text{IE} = T_i/K$. وبضبط لامدا $T_i = T$ و$K = \frac{T}{K_p(L + \lambda T)}$، فإن $$\text{IE} = \frac{T}{T / \left(K_p(L + \lambda T)\right)} = K_p(L + \lambda T).$$`, tx`You know from the “Ziegler–Nichols methods” chapter that $\text{IE} = T_i/K$. With lambda tuning $T_i = T$ and $K = \frac{T}{K_p(L + \lambda T)}$, so $$\text{IE} = \frac{T}{T / \left(K_p(L + \lambda T)\right)} = K_p(L + \lambda T).$$`),
          L(tx`أي أن الحلقة تدفع **الزمن الميت كاملًا** ثم $\lambda T$ فوقه. وصغر $\lambda$ يصغّر المساحة، لكنه لا ينزل بها تحت $K_p L$ أبدًا.`, tx`That is, the loop pays **the whole dead time** and then $\lambda T$ on top. A smaller $\lambda$ makes the area smaller, but it never takes it below $K_p L$.`),
        ]),
        numeric({
          question: L(tx`على العملية نفسها ($K_p = 1$ و$T = 1$ و$L = 1$) بـ $\lambda = 1.5$: كم $\text{IE}$ بعد خطوة حِمل مقدارها 1؟`, tx`On the same process ($K_p = 1$, $T = 1$ and $L = 1$) with $\lambda = 1.5$: what is $\text{IE}$ after a load step of size 1?`),
          value: () => { const s = lamStd(FOTD, 1.5); return s.Ti / s.K; }, tol: { rel: 0.02 }, unit: '', digits: 3,
          hints: () => [tx`$\text{IE} = K_p(L + \lambda T)$.`],
          solution: () => tx`$\text{IE} = 1 \times (1 + 1.5 \times 1) = 2.5$.`,
          after: () => L(tx`وبالطيرة: $\text{IE} = ${ieOf(flyNow(lamCfg(FOTD, 1.5, { tSp: null, tL: 1, dur: 40 }))).toFixed(3)}$.`, tx`And from the flight: $\text{IE} = ${ieOf(flyNow(lamCfg(FOTD, 1.5, { tSp: null, tL: 1, dur: 40 }))).toFixed(3)}$.`),
        }),
        lesson(L('والثمن؟ كلما أسرعتَ اقترب المنحنى من −1.', 'And the price? The faster you go, the closer the curve comes to −1.'), () => [
          L(tx`للـ PPI الدقيق دالة حساسية بسيطة: $S = 1 - G_0 = 1 - \frac{e^{-sL}}{1 + s\lambda T}$. و$|e^{-i\omega L}| = 1$، فإن $|S(i\omega)| \le 1 + \frac{1}{|1 + i\omega\lambda T|} < 2$. **فالحساسية القصوى أقل من 2 دائمًا**، وتتوقف على $\lambda T/L$ وحدها (عوّض $\omega L = x$).`, tx`The exact PPI has a simple sensitivity function: $S = 1 - G_0 = 1 - \frac{e^{-sL}}{1 + s\lambda T}$. And $|e^{-i\omega L}| = 1$, so $|S(i\omega)| \le 1 + \frac{1}{|1 + i\omega\lambda T|} < 2$. **So the maximum sensitivity is always less than 2**, and it depends on $\lambda T/L$ alone (substitute $\omega L = x$).`),
          L(tx`يطبع الكتاب تقريبًا لها: $M_s \approx 2 - \lambda T/L$. **وهذا التقريب خطأ** إلا لـ $\lambda T/L$ صغيرة: عند $\lambda T/L = 1$ يعطي $1$، والقيمة الصحيحة $${RULES.ppiMs(1).toFixed(2)}$؛ وعند $2$ يعطي صفرًا، والصحيح $${RULES.ppiMs(2).toFixed(2)}$ (و$M_s \ge 1$ لكل حلقة). والصيغة $2 - \frac{\lambda T}{L + \lambda T}$ أقرب إلى الأرقام المحسوبة.`, tx`The book prints an approximation for it: $M_s \approx 2 - \lambda T/L$. **This approximation is wrong** except for small $\lambda T/L$: at $\lambda T/L = 1$ it gives $1$, while the correct value is $${RULES.ppiMs(1).toFixed(2)}$; at $2$ it gives zero, while the correct value is $${RULES.ppiMs(2).toFixed(2)}$ (and $M_s \ge 1$ for every loop). The formula $2 - \frac{\lambda T}{L + \lambda T}$ is closer to the computed numbers.`),
          L(tx`ومتحكم اللعبة PI لا PPI: بلا حدّ التنبؤ ترتفع $M_s$ فوق قيمة PPI، وتتجاوز 2 إذا صغر $\lambda$ كثيرًا. والمدى العملي في الكتاب: $\lambda$ بين $0.5$ و$5$.`, tx`The game’s controller is a PI, not a PPI: without the prediction term $M_s$ rises above the PPI value, and exceeds 2 if $\lambda$ is made very small. The practical range in the book: $\lambda$ between $0.5$ and $5$.`),
        ]),
        bridge({
          title: L('الحساسية القصوى أمام λ', 'Maximum sensitivity against λ'),
          say: L(tx`العملية $\frac{e^{-s}}{1 + s}$، فـ $\lambda T/L = \lambda$. الأصفر: صيغة PI التي ستطير بها. الأزرق: PPI الدقيق. المتقطع: تقريب الكتاب $2 - \lambda T/L$.`, tx`The process $\frac{e^{-s}}{1 + s}$, so $\lambda T/L = \lambda$. Yellow: the PI form you will fly. Blue: the exact PPI. Dashed: the book’s approximation $2 - \lambda T/L$.`),
          min: 0.1, max: 3, step: 0.01, value: 1, sliderLabel: 'λ',
          draw: (g, W, Hh, v) => {
            const pts = LAM_CURVE(), x0 = 40, x1 = W - 14, y0 = Hh - 26, y1 = 14;
            const X = (l) => x0 + ((Math.log(l) - Math.log(0.1)) / (Math.log(3) - Math.log(0.1))) * (x1 - x0), Y = (m) => y0 - ((m - 0.5) / (3 - 0.5)) * (y0 - y1);
            g.strokeStyle = 'rgba(255,244,224,0.25)'; g.lineWidth = 1; g.beginPath();
            for (const m of [1, 1.5, 2, 2.5]) { g.moveTo(x0, Y(m)); g.lineTo(x1, Y(m)); } g.stroke();
            g.fillStyle = '#fff4e0'; g.font = FONT; for (const m of [1, 1.5, 2, 2.5]) g.fillText(String(m), 8, Y(m) + 4);
            const line = (key, color, dash = []) => { g.strokeStyle = color; g.setLineDash(dash); g.lineWidth = 2; g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(X(q.l), Y(key(q))) : g.moveTo(X(q.l), Y(key(q))))); g.stroke(); g.setLineDash([]); };
            g.save(); g.beginPath(); g.rect(x0, y1, x1 - x0, y0 - y1); g.clip();
            line((q) => q.pi, '#ffd27a'); line((q) => q.ppi, '#7fd1ff'); line((q) => 2 - q.l, 'rgba(255,154,110,0.9)', [5, 4]);
            g.restore();
            const pi = msOf(FOTD, RULES.toCtrl(lamStd(FOTD, v)));
            g.strokeStyle = 'rgba(255,244,224,0.6)'; g.beginPath(); g.moveTo(X(v), y1); g.lineTo(X(v), y0); g.stroke();
            g.fillStyle = '#fff4e0'; g.fillText(`λ = ${v.toFixed(2)}   Ms(PI) = ${pi.toFixed(2)}   Ms(PPI) = ${RULES.ppiMs(v).toFixed(2)}   2 − λ = ${(2 - v).toFixed(2)}`, x0 + 4, y1 + 12);
          },
          check: {
            question: L(tx`اجعل $\lambda = 0.25$. كم الحساسية القصوى لصيغة PI؟`, tx`Set $\lambda = 0.25$. What is the maximum sensitivity of the PI form?`),
            value: () => msOf(FOTD, RULES.toCtrl(lamStd(FOTD, 0.25))), tol: { abs: 0.03 }, unit: '',
            hints: () => [L('اقرأ Ms(PI) في أعلى الرسم.', 'Read Ms(PI) at the top of the plot.')],
            solution: () => L(tx`$M_s = ${msOf(FOTD, RULES.toCtrl(lamStd(FOTD, 0.25))).toFixed(2)}$: فوق 2، مع أن PPI الدقيق عند هذه القيمة $${RULES.ppiMs(0.25).toFixed(2)}$.`, tx`$M_s = ${msOf(FOTD, RULES.toCtrl(lamStd(FOTD, 0.25))).toFixed(2)}$: above 2, although the exact PPI at this value has $${RULES.ppiMs(0.25).toFixed(2)}$.`),
          },
        }),
        fly({
          say: L(tx`اختر $\lambda$. اللوحة تحسب منه $K$ و$T_i$. حِمل مقداره 1 عند $t = 1\,\mathrm{s}$.`, tx`Choose $\lambda$. The panel computes $K$ and $T_i$ from it. A load of size 1 at $t = 1\,\mathrm{s}$.`),
          objective: L(tx`$\text{IE} \le 2.6$ و$M_s \le 1.5$.`, tx`$\text{IE} \le 2.6$ and $M_s \le 1.5$.`),
          setup: () => ({ ...sv(lamCfg(FOTD, 0.5, { tSp: null, tL: 1, dur: 40 })), scene: procScene(-1, 0.3), params: [pLam({ min: 0.1, max: 3, step: 0.05 })], panels: TERM_PANELS, showMeasured: false, mutate: lamMutate }),
          extraUI: (api) => liveLine(api, (c) => L(tx`$K = ${c.ctrl.Kp.toFixed(3)}$، و$T_i = ${c.ctrl.Ti.toFixed(2)}$، فـ $\text{IE} = ${(c.ctrl.Ti / c.ctrl.Kp).toFixed(2)}$ و$M_s = ${msTxt(msCfg(c))}$.`, tx`$K = ${c.ctrl.Kp.toFixed(3)}$ and $T_i = ${c.ctrl.Ti.toFixed(2)}$, so $\text{IE} = ${(c.ctrl.Ti / c.ctrl.Kp).toFixed(2)}$ and $M_s = ${msTxt(msCfg(c))}$.`)),
          check: (run) => {
            if (!stableRun(run)) return { ok: false, msg: L('لم يسكن الخطأ قبل نهاية الطيرة. كبّر λ.', 'The error did not settle before the end of the flight. Increase λ.') };
            const ie = ieOf(run), ms = msOf(FOTD, run.cfg.ctrl), ok = ie <= 2.6 && ms <= 1.5;
            return { ok, msg: L(tx`$\text{IE} = ${ie.toFixed(3)}$ (والحد 2.6)، و$M_s = ${ms.toFixed(2)}$ (والحد 1.5). ${ok ? 'سرعة ومتانة معًا.' : ms > 1.5 ? 'الحلقة عصبية: كبّر λ.' : 'الحلقة بطيئة: صغّر λ.'}`, tx`$\text{IE} = ${ie.toFixed(3)}$ (limit 2.6), and $M_s = ${ms.toFixed(2)}$ (limit 1.5). ${ok ? 'Speed and robustness together.' : ms > 1.5 ? 'The loop is aggressive: increase λ.' : 'The loop is slow: decrease λ.'}`) };
          },
          record: 'control',
        }),
        choice({
          question: L(tx`ما معنى $\lambda$ في ضبط لامدا؟`, tx`What does $\lambda$ mean in lambda tuning?`),
          options: [
            { id: 'ratio', text: L('نسبة الثابت الزمني المطلوب للحلقة المغلقة إلى الثابت الزمني للعملية', 'The ratio of the desired closed-loop time constant to the process time constant') },
            { id: 'gain', text: L('كسب المتحكم مباشرة', 'The controller gain directly') },
            { id: 'delay', text: L('نسبة الزمن الميت إلى الثابت الزمني', 'The ratio of the dead time to the time constant') },
          ],
          answer: 'ratio',
          feedback: (ctx, id) => (id === 'ratio' ? L(tx`نعم: الحلقة المطلوبة $\frac{e^{-sL}}{1 + s\lambda T}$. صغيرها أسرع وأقل متانة، وكبيرها أبطأ وأمتن، و$\text{IE} = K_p(L + \lambda T)$.`, tx`Yes: the desired loop is $\frac{e^{-sL}}{1 + s\lambda T}$. A small one is faster and less robust, a large one slower and more robust, and $\text{IE} = K_p(L + \lambda T)$.`) : id === 'gain' ? L(tx`الكسب $K = \frac{T}{K_p(L + \lambda T)}$ يتبع $\lambda$ ولا يساويه: كبّر $\lambda$ يصغر $K$.`, tx`The gain $K = \frac{T}{K_p(L + \lambda T)}$ follows $\lambda$ but does not equal it: increase $\lambda$ and $K$ decreases.`) : L(tx`تلك $L/T$، وهي من العملية لا من اختيارك. و$\lambda$ تختاره أنت.`, tx`That is $L/T$, and it comes from the process, not from your choice. You choose $\lambda$.`)),
          record: 'explanation',
        }),
      ],
    },
    // ---------------------------------------------------------------------------------------------
    {
      id: 'la-trap', title: L('النمط البطيء المخفي', 'The hidden slow mode'),
      outro: L('رأيتَ متحكمًا يحذف قطب العملية فيبدو كاملًا أمام المرجع، ثم يعجز أمام الحِمل. وعرفتَ متى يجوز الحذف.', 'You saw a controller cancel the process pole and look perfect for the setpoint, then fail against the load. And you learned when cancellation is allowed.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => L(tx`$T_i = ${(c.ctrl.Ti ?? 0).toFixed(2)}\,\mathrm{s}$ و$b = ${(c.ctrl.bw ?? 1).toFixed(2)}$. الحِمل $l = ${(s.load ?? 0).toFixed(2)}$، والصمام $u = ${(s.u ?? 0).toFixed(3)}$، والخطأ $e = ${(s.e ?? 0).toFixed(3)}$.`, tx`$T_i = ${(c.ctrl.Ti ?? 0).toFixed(2)}\,\mathrm{s}$ and $b = ${(c.ctrl.bw ?? 1).toFixed(2)}$. Load $l = ${(s.load ?? 0).toFixed(2)}$, valve $u = ${(s.u ?? 0).toFixed(3)}$, and error $e = ${(s.e ?? 0).toFixed(3)}$.`),
        derive: [
          L(tx`**طريقة هالمان** (Haalman، 1965؛ المعادلتان 4.40 و4.41): اختر كسب الحلقة $L(s) = \frac{2}{3Ls}e^{-sL}$، ثم $C = L(s)/G$. للعملية $\frac{K_p e^{-sL}}{1 + sT}$: $$C = \frac{2(1 + sT)}{3K_pLs} = \frac{2T}{3K_pL}\left(1 + \frac{1}{sT}\right),$$ أي $K = \frac{2T}{3K_pL}$ و$T_i = T$. ولهذه الحلقة $M_s = 1.9$ أيًّا كانت العملية.`, tx`**Haalman’s method** (Haalman, 1965; equations 4.40 and 4.41): choose the loop gain $L(s) = \frac{2}{3Ls}e^{-sL}$, then $C = L(s)/G$. For the process $\frac{K_p e^{-sL}}{1 + sT}$: $$C = \frac{2(1 + sT)}{3K_pLs} = \frac{2T}{3K_pL}\left(1 + \frac{1}{sT}\right),$$ that is, $K = \frac{2T}{3K_pL}$ and $T_i = T$. This loop has $M_s = 1.9$ whatever the process.`),
          L(tx`**المثال 4.6**: العملية $\dot y = \frac{1}{T}\left(u(t - L) - y\right)$، والمتحكم PI بـ $T_i = T$ والمرجع صفر: $\dot u = -K\left(\dot y + \frac{y}{T}\right)$. غير أنّ $\dot y + \frac{y}{T} = \frac{u(t - L)}{T}$ من معادلة العملية، فإن $$\dot u(t) = -\frac{K}{T}\,u(t - L).$$ لا أثر لـ $y$ في هذه المعادلة.`, tx`**Example 4.6**: the process $\dot y = \frac{1}{T}\left(u(t - L) - y\right)$, and a PI controller with $T_i = T$ and zero setpoint: $\dot u = -K\left(\dot y + \frac{y}{T}\right)$. But $\dot y + \frac{y}{T} = \frac{u(t - L)}{T}$ from the process equation, so $$\dot u(t) = -\frac{K}{T}\,u(t - L).$$ There is no trace of $y$ in this equation.`),
          L(tx`فإن بدأت العملية من $y(0) = 1$ و$u = 0$ على $[-L, 0]$، كان $\dot u = 0$ دائمًا، فـ $u \equiv 0$، و$y(t) = e^{-t/T}$ كأن الحلقة مفتوحة: **المتحكم لا يرى النمط $e^{-t/T}$**. صار النمط غير قابل للتحكم.`, tx`So if the process starts from $y(0) = 1$ with $u = 0$ on $[-L, 0]$, then $\dot u = 0$ always, so $u \equiv 0$, and $y(t) = e^{-t/T}$ as if the loop were open: **the controller does not see the mode $e^{-t/T}$**. The mode has become uncontrollable.`),
          L(tx`**ومع الحِمل**: الحِمل يدخل عند مدخل العملية، بعد المتحكم، فيثير قطب العملية مباشرة. وخطوة المرجع تمر بالمتحكم أولًا، وصفره يحذف القطب، فلا يظهر النمط البطيء في استجابة المرجع.`, tx`**And with a load**: the load enters at the process input, after the controller, so it excites the process pole directly. A setpoint step passes through the controller first, and its zero cancels the pole, so the slow mode does not show in the setpoint response.`),
        ],
      },
      beats: [
        lesson(L('خزان ضخم: ثابته الزمني عشر ثوانٍ، وزمنه الميت ثانية واحدة.', 'A huge tank: its time constant is ten seconds, and its dead time one second.'), [
          L(tx`العملية $G = \frac{e^{-s}}{1 + 10s}$، و$\tau = \frac{1}{11} = 0.09$: الثابت الزمني غالب.`, tx`The process is $G = \frac{e^{-s}}{1 + 10s}$, and $\tau = \frac{1}{11} = 0.09$: the time constant dominates.`),
          L(tx`**طريقة هالمان** من عائلة التصميم المباشر: اختر كسب الحلقة $L(s) = \frac{2}{3Ls}e^{-sL}$، أي مكامِلًا بزمن ميت، ثم احسب $C = L(s)/G$. لعملية رتبة أولى بزمن ميت يعطي ذلك PI بـ $K = \frac{2T}{3K_pL}$ و$T_i = T$. وهنا: $K = ${HAAL.K.toFixed(2)}$ و$T_i = 10\,\mathrm{s}$ (الشكل 4.20 في الكتاب). ومرة أخرى $T_i = T$: المتحكم يحذف القطب.`, tx`**Haalman’s method** belongs to the direct-synthesis family: choose the loop gain $L(s) = \frac{2}{3Ls}e^{-sL}$, that is, an integrator with dead time, then compute $C = L(s)/G$. For a first-order process with dead time this gives a PI with $K = \frac{2T}{3K_pL}$ and $T_i = T$. Here: $K = ${HAAL.K.toFixed(2)}$ and $T_i = 10\,\mathrm{s}$ (Figure 4.20 in the book). Once again $T_i = T$: the controller cancels the pole.`),
        ]),
        predict({
          id: 'la-tail', askBefore: true,
          say: L(tx`ضبط هالمان: $K = 6.67$ و$T_i = 10\,\mathrm{s}$. خطوة مرجع عند $t = 1\,\mathrm{s}$، ثم حِمل مقداره 1 عند $t = 30\,\mathrm{s}$.`, tx`Haalman’s tuning: $K = 6.67$ and $T_i = 10\,\mathrm{s}$. A setpoint step at $t = 1\,\mathrm{s}$, then a load of size 1 at $t = 30\,\mathrm{s}$.`),
          setup: () => ({ ...sv(trapCfg(HAAL)), scene: procScene(-0.3, 1.4), panels: TERM_PANELS, showMeasured: false }),
          question: L('بعد أن يبلغ خطأ الحِمل قمته، كم ثانية يبقى فوق 10 % من تلك القمة؟', 'After the load error reaches its peak, for how many seconds does it stay above 10 % of that peak?'),
          options: [{ id: '3', text: L('نحو 3 ثوانٍ', 'About 3 seconds') }, { id: '8', text: L('نحو 8 ثوانٍ', 'About 8 seconds') }, { id: '20', text: L('20 ثانية أو أكثر', '20 seconds or more') }],
          outcome: (run) => { const t = tailTime(run.log, 30).tail; return t < 5.5 ? '3' : t <= 14 ? '8' : '20'; },
          reveal: (ctx, run) => { const g = grade(run, SLOW, 30), t = tailTime(run.log, 30); return L(tx`بقي الخطأ فوق 10 % من قمته (${t.peak.toFixed(3)}) مدة $${t.tail.toFixed(1)}\,\mathrm{s}$، و$\text{IAE} = ${g.iae.toFixed(2)}$ بعد الحِمل. أما خطوة المرجع فجاءت نظيفة: تجاوز ${g.os.toFixed(1)} %، و$M_s = ${msTxt(g.Ms)}$. الذيل البطيء ينحدر بثابت زمني قريب من $T = 10\,\mathrm{s}$: هو قطب العملية نفسه.`, tx`The error stayed above 10 % of its peak (${t.peak.toFixed(3)}) for $${t.tail.toFixed(1)}\,\mathrm{s}$, and $\text{IAE} = ${g.iae.toFixed(2)}$ after the load. The setpoint step, on the other hand, came out clean: overshoot ${g.os.toFixed(1)} %, and $M_s = ${msTxt(g.Ms)}$. The slow tail decays with a time constant close to $T = 10\,\mathrm{s}$: it is the process pole itself.`); },
        }),
        lesson(L('لماذا عجز المتحكم؟ المثال 4.6 في الكتاب يجيب بمعادلة واحدة.', 'Why did the controller fail? Example 4.6 in the book answers with a single equation.'), [
          L(tx`العملية $\dot y = \frac{1}{T}\left(u(t - L) - y\right)$. والمتحكم PI بـ $T_i = T$ والمرجع صفر: $u = -K\left(y + \frac{1}{T}\int y\,dt\right)$، فاشتقّ: $\dot u = -K\left(\dot y + \frac{y}{T}\right)$.`, tx`The process is $\dot y = \frac{1}{T}\left(u(t - L) - y\right)$. The controller is a PI with $T_i = T$ and zero setpoint: $u = -K\left(y + \frac{1}{T}\int y\,dt\right)$; differentiate: $\dot u = -K\left(\dot y + \frac{y}{T}\right)$.`),
          L(tx`ومن معادلة العملية $\dot y + \frac{y}{T} = \frac{u(t - L)}{T}$. عوّض: $$\dot u(t) = -\frac{K}{T}\,u(t - L).$$ اختفى $y$. فإن اضطربت العملية وحدها ($y(0) = 1$ و$u = 0$ قبل الصفر) بقي $\dot u = 0$ وبقي $u = 0$، وانحدر $y$ بـ $e^{-t/T}$ كأن المتحكم غير موجود.`, tx`From the process equation $\dot y + \frac{y}{T} = \frac{u(t - L)}{T}$. Substitute: $$\dot u(t) = -\frac{K}{T}\,u(t - L).$$ $y$ has disappeared. So if the process alone is disturbed ($y(0) = 1$ and $u = 0$ before zero), $\dot u$ stays $0$ and $u$ stays $0$, and $y$ decays as $e^{-t/T}$ as if the controller were not there.`),
          L(tx`يقول الكتاب: **الحذف يجعل النمط غير قابل للتحكم**. وهو يجوز إذا غلب الزمن الميت، ولا يجوز إذا غلب الثابت الزمني.`, tx`The book says: **cancellation makes the mode uncontrollable**. It is acceptable when the dead time dominates, and not when the time constant dominates.`),
        ]),
        choice({
          question: L('لماذا بدت خطوة المرجع ممتازة، والحِمل سيئًا؟', 'Why did the setpoint step look excellent, and the load bad?'),
          options: [
            { id: 'path', text: L('المرجع يمر بالمتحكم أولًا فيحذف صفرُه القطبَ البطيء، والحِمل يدخل بعد المتحكم فيثير القطب مباشرة', 'The setpoint passes through the controller first, so its zero cancels the slow pole; the load enters after the controller and excites the pole directly') },
            { id: 'size', text: L('لأن الحِمل أكبر من خطوة المرجع', 'Because the load is larger than the setpoint step') },
            { id: 'sat', text: L('لأن الصمام يتشبع بعد الحِمل', 'Because the valve saturates after the load') },
          ],
          answer: 'path',
          feedback: (ctx, id) => (id === 'path' ? L(tx`نعم. من المرجع: $\frac{GC}{1 + GC}$، والقطب $1 + 10s$ يُختصر من $GC$. ومن الحِمل إلى المخرج: $\frac{G}{1 + GC}$، وفيه $G$ وحده في البسط، فيبقى القطب البطيء. لذلك لا يكفي اختبار المرجع لتقييم ضبط.`, tx`Yes. From the setpoint: $\frac{GC}{1 + GC}$, and the pole $1 + 10s$ cancels out of $GC$. From the load to the output: $\frac{G}{1 + GC}$, with $G$ alone in the numerator, so the slow pole remains. This is why a setpoint test is not enough to assess a tuning.`) : id === 'size' ? L('كلاهما مقداره 1. الفرق في الطريق الذي يدخل منه كلٌّ منهما.', 'Both have size 1. The difference is the path through which each one enters.') : L('الصمام لم يقترب من حدوده: الحِمل 1 والصمام يعوّضه بقيمة 1.', 'The valve did not come near its limits: the load is 1 and the valve compensates it with a value of 1.')),
          record: 'explanation',
        }),
        fly({
          say: L(tx`أبقِ $K = 6.67$. قصّر $T_i$ ليعمل التكامل على الحِمل، وأنزِل وزن المرجع $b$ ليبقى تجاوز المرجع صغيرًا.`, tx`Keep $K = 6.67$. Shorten $T_i$ so that the integral acts on the load, and lower the setpoint weight $b$ to keep the setpoint overshoot small.`),
          objective: L(tx`بعد الحِمل: $\text{IAE} \le 0.7$. وتجاوز المرجع $\le 15\,\%$، و$M_s \le 2.5$.`, tx`After the load: $\text{IAE} \le 0.7$. Setpoint overshoot $\le 15\,\%$, and $M_s \le 2.5$.`),
          setup: () => ({ ...sv(trapCfg(HAAL)), scene: procScene(-0.3, 1.5), params: [pK({ min: HAAL.K, max: HAAL.K, locked: true }), pTi({ min: 1, max: 10, step: 0.5 }), pB({ min: 0, max: 1, step: 0.1 })], panels: TERM_PANELS, showMeasured: false, mutate: stdMutate }),
          extraUI: (api) => liveLine(api, (c) => L(tx`قبل الطيران: $\text{IE} = T_i/K = ${(c.ctrl.Ti / c.ctrl.Kp).toFixed(2)}$، و$M_s = ${msTxt(msCfg(c))}$.`, tx`Before flying: $\text{IE} = T_i/K = ${(c.ctrl.Ti / c.ctrl.Kp).toFixed(2)}$, and $M_s = ${msTxt(msCfg(c))}$.`)),
          check: (run) => {
            const g = grade(run, SLOW, 30);
            if (!g.stable) return { ok: false, msg: L('لم يسكن الخطأ قبل نهاية الطيرة. أطِل $T_i$.', 'The error did not settle before the end of the flight. Lengthen $T_i$.') };
            const ok = g.iae <= 0.7 && g.os <= 15 && g.Ms <= 2.5;
            const why = g.iae > 0.7 ? L('الحِمل ما زال يزحف: قصّر Ti.', 'The load is still creeping: shorten Ti.') : g.Ms > 2.5 ? L('المنحنى يقترب من −1: أطِل Ti قليلًا.', 'The curve comes close to −1: lengthen Ti a little.') : L('تجاوز المرجع كبير: أنزِل b.', 'The setpoint overshoot is large: lower b.');
            return { ok, msg: L(tx`$\text{IAE} = ${g.iae.toFixed(2)}$، وتجاوز المرجع ${g.os.toFixed(1)} %، و$M_s = ${g.Ms.toFixed(2)}$. ${ok ? 'صار التكامل يرى الحِمل، ولم يُفسَد المرجع.' : why}`, tx`$\text{IAE} = ${g.iae.toFixed(2)}$, setpoint overshoot ${g.os.toFixed(1)} %, and $M_s = ${g.Ms.toFixed(2)}$. ${ok ? 'The integral now sees the load, and the setpoint response is not spoiled.' : why}`) };
          },
          record: 'control',
        }),
        lesson(L('ضبط الكتاب في الشكل 4.20: $T_i = 3$ و$b = 0.5$.', 'The book’s tuning in Figure 4.20: $T_i = 3$ and $b = 0.5$.'), () => [
          L(tx`بالمحاكاة: $\text{IAE}$ بعد الحِمل ${assessTrap({ K: HAAL.K, Ti: 3, b: 0.5 }).iae.toFixed(2)} مقابل ${assessTrap(HAAL).iae.toFixed(2)} لضبط هالمان: نحو ثلاث مرات أحسن. والثمن متانة أقل: $M_s = ${assessTrap({ K: HAAL.K, Ti: 3, b: 0.5 }).Ms.toFixed(2)}$ مقابل $${assessTrap(HAAL).Ms.toFixed(2)}$. ووزن المرجع $b = 0.5$ أبقى تجاوز المرجع ${assessTrap({ K: HAAL.K, Ti: 3, b: 0.5 }).os.toFixed(1)} %.`, tx`From the simulation: $\text{IAE}$ after the load is ${assessTrap({ K: HAAL.K, Ti: 3, b: 0.5 }).iae.toFixed(2)} against ${assessTrap(HAAL).iae.toFixed(2)} for Haalman’s tuning: about three times better. The price is less robustness: $M_s = ${assessTrap({ K: HAAL.K, Ti: 3, b: 0.5 }).Ms.toFixed(2)}$ against $${assessTrap(HAAL).Ms.toFixed(2)}$. And the setpoint weight $b = 0.5$ kept the setpoint overshoot at ${assessTrap({ K: HAAL.K, Ti: 3, b: 0.5 }).os.toFixed(1)} %.`),
          L(tx`و$b$ لا يمسّ استجابة الحِمل ولا $M_s$: كلاهما يتوقف على $K$ و$T_i$ وحدهما. وهذا ما يجعل صدّ الحِمل وتتبّع المرجع مسألتين منفصلتين.`, tx`And $b$ touches neither the load response nor $M_s$: both depend on $K$ and $T_i$ alone. This is what makes load rejection and setpoint following two separate problems.`),
        ]),
        predict({
          id: 'la-fast', askBefore: true,
          say: L(tx`العملية الآن سريعة: $\frac{e^{-s}}{1 + s}$ ($\tau = 0.5$). هالمان يعطي $K = 2/3$ و$T_i = 1$. فلنطبّق الدرس السابق ونقصّر $T_i$ إلى $0.5$.`, tx`The process is now fast: $\frac{e^{-s}}{1 + s}$ ($\tau = 0.5$). Haalman gives $K = 2/3$ and $T_i = 1$. Let us apply the previous lesson and shorten $T_i$ to $0.5$.`),
          setup: () => ({ ...sv(stdCfg(FOTD, { K: HAAL_F.K, Ti: 0.5 }, { tL: 30, dur: 90 })), scene: procScene(-1.5, 2.2), panels: TERM_PANELS, showMeasured: false }),
          question: L(tx`مقارنةً بضبط هالمان ($T_i = 1$)، كيف يصير IAE بعد الحِمل؟`, tx`Compared with Haalman’s tuning ($T_i = 1$), what happens to IAE after the load?`),
          options: [{ id: 'better', text: L('أصغر: التكامل الأقوى يصدّ الحِمل أسرع', 'Smaller: the stronger integral rejects the load faster') }, { id: 'worse', text: L('أكبر: تقصير Ti هنا يضرّ', 'Larger: shortening Ti hurts here') }],
          outcome: (run) => (grade(run, FOTD, 30).iae < assessFast(HAAL_F).iae ? 'better' : 'worse'),
          reveal: (ctx, run) => { const g = grade(run, FOTD, 30), h0 = assessFast(HAAL_F); return L(tx`$\text{IAE} = ${g.iae.toFixed(2)}$ و$M_s = ${msTxt(g.Ms)}$، مقابل $\text{IAE} = ${h0.iae.toFixed(2)}$ و$M_s = ${h0.Ms.toFixed(2)}$ لضبط هالمان. على عملية يغلب فيها الزمن الميت ليس في القطب ما يُخفى: نمطه أسرع من الزمن الميت، فالحذف لا يضرّ، وتقصير $T_i$ يقرّب المنحنى من $-1$ وحسب.`, tx`$\text{IAE} = ${g.iae.toFixed(2)}$ and $M_s = ${msTxt(g.Ms)}$, against $\text{IAE} = ${h0.iae.toFixed(2)}$ and $M_s = ${h0.Ms.toFixed(2)}$ for Haalman’s tuning. On a process where the dead time dominates, the pole has nothing to hide: its mode is faster than the dead time, so cancellation does no harm, and shortening $T_i$ only brings the curve closer to $-1$.`); },
        }),
        choice({
          question: L('ما القاعدة؟', 'What is the rule?'),
          options: [
            { id: 'rule', text: L('حذف قطب العملية بصفر المتحكم مقبول إذا غلب الزمن الميت، ويُفسد صدّ الحِمل إذا كان القطب أبطأ كثيرًا من الزمن الميت', 'Cancelling the process pole with the controller zero is acceptable when the dead time dominates, and spoils load rejection when the pole is much slower than the dead time') },
            { id: 'never', text: L('لا تجعل Ti = T أبدًا', 'Never set Ti = T') },
            { id: 'always', text: L('اجعل Ti = T دائمًا، فهو يعطي أحسن استجابة للمرجع', 'Always set Ti = T, since it gives the best setpoint response') },
          ],
          answer: 'rule',
          feedback: (ctx, id) => (id === 'rule' ? L(tx`نعم، وهذا نص الكتاب. على $\frac{e^{-s}}{1 + s}$ كان $T_i = T$ ممتازًا، وعلى $\frac{e^{-s}}{1 + 10s}$ ترك ذيلًا مدته نحو عشرين ثانية. وضبط لامدا يحذف القطب أيضًا، فاحذر به العمليات ذات $\tau$ الصغير.`, tx`Yes, and this is what the book says. On $\frac{e^{-s}}{1 + s}$, $T_i = T$ was excellent, and on $\frac{e^{-s}}{1 + 10s}$ it left a tail of about twenty seconds. Lambda tuning also cancels the pole, so be careful with it on processes with small $\tau$.`) : id === 'never' ? L(tx`على العملية السريعة كان $T_i = T$ أحسن من $T_i = 0.5$ بوضوح.`, tx`On the fast process $T_i = T$ was clearly better than $T_i = 0.5$.`) : L('استجابة المرجع الجميلة أخفت ذيل الحِمل على الخزان الضخم.', 'The nice setpoint response hid the load tail on the huge tank.')),
          record: 'explanation',
        }),
      ],
    },
    // ---------------------------------------------------------------------------------------------
    {
      id: 'la-transfer', title: L('لامدا على عملية جديدة', 'Lambda on a new process'),
      vars: lamVars,
      outro: L('اخترتَ λ على عملية لم ترها من قبل، بالحساب أولًا ثم بالطيران.', 'You chose λ for a process you had never seen, by calculation first and then by flying.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => L(tx`$\lambda = ${(c.ctrl.lam ?? 0).toFixed(2)}$، و$K = ${(c.ctrl.Kp ?? 0).toFixed(3)}$، و$T_i = ${(c.ctrl.Ti ?? 0).toFixed(2)}\,\mathrm{s}$. الخطأ الآن $e = ${(s.e ?? 0).toFixed(3)}$.`, tx`$\lambda = ${(c.ctrl.lam ?? 0).toFixed(2)}$, $K = ${(c.ctrl.Kp ?? 0).toFixed(3)}$, and $T_i = ${(c.ctrl.Ti ?? 0).toFixed(2)}\,\mathrm{s}$. The error is now $e = ${(s.e ?? 0).toFixed(3)}$.`),
        derive: [
          L(tx`$K = \frac{T}{K_p(L + \lambda T)}$ و$T_i = T$، و$\text{IE} = K_p(L + \lambda T)$.`, tx`$K = \frac{T}{K_p(L + \lambda T)}$ and $T_i = T$, and $\text{IE} = K_p(L + \lambda T)$.`),
          L(tx`**مقارنة بزيغلر ونيكولز** (الفقرة 4.5): لـ PID بطريقة الخطوة $\text{IE} = \frac{T_i}{K} = \frac{2L}{1.2T/(K_pL)} = \frac{K_pL^2}{0.6T}$. ولضبط لامدا بـ $\lambda = 1$: $K_p(L + T)$. يتساويان إذا $\frac{L^2}{0.6T} = L + T$، أي $\left(\frac{L}{T}\right)^2 - 0.6\frac{L}{T} - 0.6 = 0$، فـ $\frac{L}{T} = 1.13$. فوقها يكسب لامدا، وتحتها يكسب زيغلر ونيكولز (بمتانة أسوأ).`, tx`**Comparison with Ziegler–Nichols** (section 4.5): for a PID by the step method $\text{IE} = \frac{T_i}{K} = \frac{2L}{1.2T/(K_pL)} = \frac{K_pL^2}{0.6T}$. For lambda tuning with $\lambda = 1$: $K_p(L + T)$. They are equal when $\frac{L^2}{0.6T} = L + T$, that is, $\left(\frac{L}{T}\right)^2 - 0.6\frac{L}{T} - 0.6 = 0$, so $\frac{L}{T} = 1.13$. Above it lambda wins, and below it Ziegler–Nichols wins (with worse robustness).`),
        ],
      },
      beats: [
        numeric({
          say: (ctx) => L(tx`عملية جديدة: $K_p = ${ctx.vars.K}$، و$T = ${ctx.vars.T}\,\mathrm{s}$، و$L = ${ctx.vars.L}\,\mathrm{s}$.`, tx`A new process: $K_p = ${ctx.vars.K}$, $T = ${ctx.vars.T}\,\mathrm{s}$, and $L = ${ctx.vars.L}\,\mathrm{s}$.`),
          question: L(tx`بـ $\lambda = 1$: كم $\text{IE}$ بعد خطوة حِمل مقدارها 1؟`, tx`With $\lambda = 1$: what is $\text{IE}$ after a load step of size 1?`),
          value: (ctx) => { const s = lamStd(ctx.vars, 1); return s.Ti / s.K; }, tol: { rel: 0.02 }, unit: '', digits: 3,
          hints: () => [tx`$\text{IE} = K_p(L + \lambda T)$.`],
          solution: (ctx, v) => tx`$\text{IE} = ${ctx.vars.K} \times (${ctx.vars.L} + ${ctx.vars.T}) = ${v.toFixed(3)}$.`,
        }),
        predict({
          id: 'la-tr-ms', askBefore: true,
          say: L(tx`طِر بـ $\lambda = 1$: حِمل مقداره 1 عند $t = 1\,\mathrm{s}$.`, tx`Fly with $\lambda = 1$: a load of size 1 at $t = 1\,\mathrm{s}$.`),
          setup: (ctx) => ({ ...sv(lamLoad(ctx.vars, 1)), scene: procScene(-2.2, 0.4), panels: TERM_PANELS, showMeasured: false }),
          question: L(tx`هل تبقى الحساسية القصوى $M_s \le 1.6$ بـ $\lambda = 1$ على هذه العملية؟`, tx`Does the maximum sensitivity stay at $M_s \le 1.6$ with $\lambda = 1$ on this process?`),
          options: [{ id: 'yes', text: L(tx`نعم، $M_s \le 1.6$`, tx`Yes, $M_s \le 1.6$`) }, { id: 'no', text: L(tx`لا، $M_s > 1.6$`, tx`No, $M_s > 1.6$`) }],
          outcome: (run, ctx) => (msOf(ctx.vars, run.cfg.ctrl) <= 1.6 ? 'yes' : 'no'),
          reveal: (ctx, run) => L(tx`$M_s = ${msOf(ctx.vars, run.cfg.ctrl).toFixed(2)}$، و$L/T = ${(ctx.vars.L / ctx.vars.T).toFixed(2)}$. وقاست الطيرة $\text{IE} = ${ieOf(run).toFixed(3)}$، والصيغة $K_p(L + T) = ${(ctx.vars.K * (ctx.vars.L + ctx.vars.T)).toFixed(3)}$. كلما طال الزمن الميت نسبةً إلى $T$ ارتفعت $M_s$ بالـ $\lambda$ نفسه، لأن تقريب $e^{-sL} \approx 1 - sL$ يسوء.`, tx`$M_s = ${msOf(ctx.vars, run.cfg.ctrl).toFixed(2)}$, and $L/T = ${(ctx.vars.L / ctx.vars.T).toFixed(2)}$. The flight measured $\text{IE} = ${ieOf(run).toFixed(3)}$, and the formula gives $K_p(L + T) = ${(ctx.vars.K * (ctx.vars.L + ctx.vars.T)).toFixed(3)}$. The longer the dead time relative to $T$, the higher $M_s$ for the same $\lambda$, because the approximation $e^{-sL} \approx 1 - sL$ gets worse.`),
        }),
        fly({
          say: L(tx`اختر $\lambda$ لهذه العملية.`, tx`Choose $\lambda$ for this process.`),
          objective: (ctx) => L(tx`$M_s \le 1.6$، و$\text{IE} \le ${ieCap(ctx.vars).toFixed(2)}$.`, tx`$M_s \le 1.6$, and $\text{IE} \le ${ieCap(ctx.vars).toFixed(2)}$.`),
          setup: (ctx) => ({ ...sv(lamLoad(ctx.vars, 0.2)), scene: procScene(-2.2, 0.4), params: [pLam({ min: 0.1, max: 2.5, step: 0.1 })], panels: TERM_PANELS, showMeasured: false, mutate: lamMutate }),
          extraUI: (api) => liveLine(api, (c) => L(tx`$K = ${c.ctrl.Kp.toFixed(3)}$، و$T_i = ${c.ctrl.Ti.toFixed(2)}$، و$M_s = ${msTxt(msCfg(c))}$.`, tx`$K = ${c.ctrl.Kp.toFixed(3)}$, $T_i = ${c.ctrl.Ti.toFixed(2)}$, and $M_s = ${msTxt(msCfg(c))}$.`)),
          check: (run, ctx) => {
            if (!stableRun(run)) return { ok: false, msg: L('لم يسكن الخطأ قبل نهاية الطيرة. كبّر λ.', 'The error did not settle before the end of the flight. Increase λ.') };
            const ie = ieOf(run), ms = msOf(ctx.vars, run.cfg.ctrl), cap = ieCap(ctx.vars), ok = ms <= 1.6 && ie <= cap;
            return { ok, msg: L(tx`$M_s = ${ms.toFixed(2)}$ (والحد 1.6)، و$\text{IE} = ${ie.toFixed(2)}$ (والحد ${cap.toFixed(2)}). ${ok ? 'سريعة بما تسمح به المتانة.' : ms > 1.6 ? 'كبّر λ.' : 'أبطأ مما يلزم: صغّر λ.'}`, tx`$M_s = ${ms.toFixed(2)}$ (limit 1.6), and $\text{IE} = ${ie.toFixed(2)}$ (limit ${cap.toFixed(2)}). ${ok ? 'As fast as robustness allows.' : ms > 1.6 ? 'Increase λ.' : 'Slower than needed: decrease λ.'}`) };
          },
          onPass: (ctx, run) => { ctx.store.lam = run.cfg.ctrl.lam; },
          record: 'transfer',
        }),
        numeric({
          question: (ctx) => L(tx`بـ $\lambda = ${(ctx.store.lam ?? 1).toFixed(2)}$ الذي نجح: كم كسب المتحكم $K = \frac{T}{K_p(L + \lambda T)}$؟`, tx`With the $\lambda = ${(ctx.store.lam ?? 1).toFixed(2)}$ that succeeded: what is the controller gain $K = \frac{T}{K_p(L + \lambda T)}$?`),
          value: (ctx) => lamStd(ctx.vars, ctx.store.lam ?? 1).K, tol: { rel: 0.02 }, unit: '', digits: 3,
          hints: (ctx) => [tx`$K = \frac{${ctx.vars.T}}{${ctx.vars.K}\,(${ctx.vars.L} + ${(ctx.store.lam ?? 1).toFixed(2)} \times ${ctx.vars.T})}$.`],
          solution: (ctx, v) => L(tx`$K = ${v.toFixed(3)}$، و$T_i = T = ${ctx.vars.T}\,\mathrm{s}$.`, tx`$K = ${v.toFixed(3)}$, and $T_i = T = ${ctx.vars.T}\,\mathrm{s}$.`),
        }),
        choice({
          question: L(tx`على هذه العملية، أيهما يعطي $\text{IE}$ أصغر: PID بطريقة زيغلر ونيكولز للخطوة، أم ضبط لامدا بـ $\lambda = 1$؟`, tx`On this process, which gives the smaller $\text{IE}$: a Ziegler–Nichols step-method PID, or lambda tuning with $\lambda = 1$?`),
          options: [{ id: 'zn', text: L('زيغلر ونيكولز', 'Ziegler–Nichols') }, { id: 'lam', text: L('لامدا', 'Lambda') }],
          answer: (ctx) => ((ctx.vars.L * ctx.vars.L) / (0.6 * ctx.vars.T) < ctx.vars.L + ctx.vars.T ? 'zn' : 'lam'),
          feedback: (ctx) => { const v = ctx.vars, zn = (v.K * v.L * v.L) / (0.6 * v.T), la = v.K * (v.L + v.T); return L(tx`زيغلر ونيكولز: $\text{IE} = \frac{K_pL^2}{0.6T} = ${zn.toFixed(2)}$. لامدا: $K_p(L + T) = ${la.toFixed(2)}$. وحدّ التساوي $L/T = 1.13$، وعمليتك $L/T = ${(v.L / v.T).toFixed(2)}$. وتذكّر أن ضبط زيغلر ونيكولز يدفع ثمن صغر IE بحساسية قصوى فوق 2.`, tx`Ziegler–Nichols: $\text{IE} = \frac{K_pL^2}{0.6T} = ${zn.toFixed(2)}$. Lambda: $K_p(L + T) = ${la.toFixed(2)}$. The break-even point is $L/T = 1.13$, and your process has $L/T = ${(v.L / v.T).toFixed(2)}$. And remember that the Ziegler–Nichols tuning pays for its small IE with a maximum sensitivity above 2.`); },
          record: 'explanation',
        }),
      ],
    },
  ],
};

// =================================================================================================
// الفصل الثالث من الباب: κ وτ وجداول الضبط (الفصل الخامس من الكتاب، والفقرة 4.3)
// =================================================================================================
// Everything a rule needs about a process, measured the way an engineer would: an open-loop step
// (tangent L and a, 63 % lag T, static gain Kp, τ) and the ultimate point (Ku, Tu, κ = 1/(Kp Ku)).
const MODEL = new Map();
export function modelData(p) {
  const key = JSON.stringify(PP(p)) + (p.L ?? 0);
  if (!MODEL.has(key)) {
    const { T, n } = PP(p), dur = Math.ceil(8 * ((p.L ?? 0) + n * T)) + 5;
    const f = stepFeatures(flyNow(stepCfg(p, dur)).log), u = ultimate(p);
    MODEL.set(key, { ...f, ...u, kappa: RULES.kappa(u.Ku, f.Kp) });
  }
  return MODEL.get(key);
}
// The rule menu of the last mission. Each maps measured data to a standard-form tune.
export const RULE_MENU = [
  { id: 'znStepPID', label: L('زيغلر ونيكولز، خطوة', 'Ziegler–Nichols, step'), tune: (m) => RULES.znStep(m.a, m.L) },
  { id: 'znFreqPID', label: L('زيغلر ونيكولز، تردد', 'Ziegler–Nichols, frequency'), tune: (m) => RULES.znFreq(m.Ku, m.Tu) },
  { id: 'ccPID', label: L('كوهين وكون', 'Cohen–Coon'), tune: (m) => RULES.cohenCoon(m.a, m.tau, m.L) },
  { id: 'lam1', label: L('لامدا λ = 1 (PI)', 'Lambda λ = 1 (PI)'), tune: (m) => RULES.lambdaPI({ Kp: m.Kp, T: m.T, L: m.L }, 1) },
  { id: 'haal', label: L('هالمان (PI)', 'Haalman (PI)'), tune: (m) => RULES.haalmanPI({ Kp: m.Kp, T: m.T, L: m.L }) },
  { id: 'ktS2', label: L('κ–τ خطوة، Ms = 2', 'κ–τ step, Ms = 2'), tune: (m) => RULES.ktStep({ a: m.aKT, L: m.L, tau: m.tau }, 2) },
  { id: 'ktF2', label: L('κ–τ تردد، Ms = 2', 'κ–τ frequency, Ms = 2'), tune: (m) => RULES.ktFreq({ Ku: m.Ku, Tu: m.Tu, kappa: m.kappa }, 2) },
  { id: 'ktF14', label: L('κ–τ تردد، Ms = 1.4', 'κ–τ frequency, Ms = 1.4'), tune: (m) => RULES.ktFreq({ Ku: m.Ku, Tu: m.Tu, kappa: m.kappa }, 1.4) },
];
const ruleById = (id) => RULE_MENU.find((r) => r.id === id) ?? RULE_MENU[0];
const procOf = (c) => ({ K: c.params.K, T: c.params.T, n: c.params.n, L: c.actuator?.delay ?? 0 });
const ruleMutate = (c) => {
  const s = ruleById(c.ctrl.rule).tune(modelData(procOf(c)));
  Object.assign(c.ctrl, RULES.toCtrl(s), { Ti: s.Ti ?? 0, Td: s.Td ?? 0, rule: c.ctrl.rule });
};
const ruleChoice = (o = {}) => ({ id: 'rule', path: 'ctrl.rule', name: L('القاعدة', 'Rule'), options: RULE_MENU.map((r) => [r.id, r.label]), ...o });
// Flight plan for a process: setpoint step at 1 s, load step once that has settled.
const kaTL = (p) => Math.round(1 + 12 * ((p.L ?? 0) + PP(p).n * PP(p).T));
const kaDur = (p) => kaTL(p) + Math.round(20 * ((p.L ?? 0) + PP(p).n * PP(p).T));
const ruleCfg = (p, id) => { const c = procCfg(p, { rule: id }, { tL: kaTL(p), dur: kaDur(p) }); ruleMutate(c); return c; };
// Grade every rule on a process once (cached): the par for the transfer flight.
const RULE_GRADES = new Map();
export function ruleTable(p) {
  const key = JSON.stringify(p);
  if (!RULE_GRADES.has(key)) RULE_GRADES.set(key, RULE_MENU.map((r) => ({ id: r.id, ...grade(flyNow(ruleCfg(p, r.id)), p, kaTL(p)) })));
  return RULE_GRADES.get(key);
}
const bestIAE = (p) => Math.min(...ruleTable(p).filter((g) => g.stable && g.Ms <= 2).map((g) => g.iae));
const DECK = [{ K: 2, T: 8, L: 0.6 }, { K: 1, T: 2, n: 2, L: 1 }, { K: 0.5, T: 1, n: 4 }, { K: 1, T: 1, L: 1 }, { K: 1, T: 1, L: 4 }];
const CLASS_TXT = { lag: L('يغلب الثابت الزمني', 'Lag-dominated'), balanced: L('متوازنة', 'Balanced'), delay: L('يغلب الزمن الميت', 'Delay-dominated') };
// KT step PID on 1/(1+s)^3 with a chosen Ms target and b (ka-tables).
const ktMutate = (c) => {
  const m = modelData(P3), s = RULES.ktStep({ a: m.aKT, L: m.L, tau: m.tau }, c.ctrl.msd, 'PID');
  const b = c.ctrl.bw;
  Object.assign(c.ctrl, RULES.toCtrl({ ...s, b }), { Ti: s.Ti, Td: s.Td });
};
const ktCfg = (msd, b) => { const c = procCfg(P3, { msd, bw: b }, { tL: 30, dur: 60 }); ktMutate(c); return c; };
const msdChoice = { id: 'msd', path: 'ctrl.msd', name: L('الحساسية القصوى المطلوبة', 'Desired maximum sensitivity'), options: [[1.4, 'Ms = 1.4'], [2, 'Ms = 2']] };
const PKM = () => modelData(PK);
const P3M = () => modelData(P3);
const P5M = () => modelData(P5);
const p5Cfg = () => stdCfg(P5, RULES.znFreq(P5M().Ku, P5M().Tu), { tL: 80, dur: 180 });
const ZNF3 = lazy(() => grade(flyNow(stdCfg(P3, RULES.znFreq(U3().Ku, U3().Tu), { tL: 30, dur: 60 })), P3, 30));
const ktF3 = () => RULES.ktFreq({ Ku: U3().Ku, Tu: U3().Tu, kappa: RULES.kappa(U3().Ku, 1) }, 2);
const deckOf = (ctx) => DECK[ctx.vars.deck ?? 0];

const KAPPA = {
  id: 'kappa', num: 0, title: L('κ وτ وجداول الضبط', 'κ, τ and the tuning tables'), place: L('مصفاة الوادي', 'Canyon Refinery'),
  skill: L('قياس الزمن الميت المعياري τ ونسبة الكسب κ، وتصنيف العملية بهما، وجداول κ–τ في الكتاب لحساسية قصوى 1.4 أو 2، واختيار قاعدة الضبط والتحقق منها بـ Ms وIAE.', 'Measuring the normalized dead time τ and the gain ratio κ, classifying the process with them, the book’s κ–τ tables for a maximum sensitivity of 1.4 or 2, and choosing a tuning rule and checking it with Ms and IAE.'),
  missions: [
    // ---------------------------------------------------------------------------------------------
    {
      id: 'ka-measure', title: L('عددان يصفان الصعوبة', 'Two numbers that describe difficulty'),
      outro: L('قِستَ τ وκ لعملية مجهولة، وصنّفتها قبل أن تضبطها.', 'You measured τ and κ for an unknown process, and classified it before tuning it.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => L(tx`$y = ${(s.y ?? 0).toFixed(3)}$ عند $t = ${(s.t ?? 0).toFixed(2)}\,\mathrm{s}$، والميل $\dot y \approx ${slopeAt(sess).toFixed(3)}\,\mathrm{s^{-1}}$.`, tx`$y = ${(s.y ?? 0).toFixed(3)}$ at $t = ${(s.t ?? 0).toFixed(2)}\,\mathrm{s}$, and the slope is $\dot y \approx ${slopeAt(sess).toFixed(3)}\,\mathrm{s^{-1}}$.`),
        derive: [
          L(tx`**الزمن الميت المعياري** $\tau = \frac{L}{L + T}$: $L$ الزمن الميت الظاهري (تقاطع المماس مع محور الزمن)، و$T$ الثابت الزمني الظاهري: الزمن من $L$ إلى بلوغ $63\,\%$ من القيمة النهائية. لماذا $63\,\%$؟ للرتبة الأولى $y = K_p\left(1 - e^{-(t - L)/T}\right)$، وعند $t = L + T$: $1 - e^{-1} = 0.632$.`, tx`**Normalized dead time** $\tau = \frac{L}{L + T}$: $L$ is the apparent dead time (where the tangent crosses the time axis), and $T$ the apparent time constant: the time from $L$ until the output reaches $63\,\%$ of its final value. Why $63\,\%$? For a first-order process $y = K_p\left(1 - e^{-(t - L)/T}\right)$, and at $t = L + T$: $1 - e^{-1} = 0.632$.`),
          L(tx`**نسبة الكسب** $\kappa = \frac{1}{K_pK_u}$: $K_p$ الكسب الساكن (القيمة النهائية بعد خطوة وحدة)، و$1/K_u = |G(i\omega_u)|$. فـ $\kappa = \frac{|G(i\omega_u)|}{G(0)}$: كم يضعف كسب العملية بين التردد الصفري وتردد الطور $-180°$.`, tx`**Gain ratio** $\kappa = \frac{1}{K_pK_u}$: $K_p$ is the static gain (the final value after a unit step), and $1/K_u = |G(i\omega_u)|$. So $\kappa = \frac{|G(i\omega_u)|}{G(0)}$: how much the process gain falls between zero frequency and the frequency where the phase is $-180°$.`),
          L(tx`**لعملية رتبة أولى بزمن ميت** يرتبط العددان: الطور $-\arctan(\omega T) - \omega L = -\pi$ يعطي $\omega_u$، ثم $\kappa = \frac{1}{\sqrt{1 + \omega_u^2T^2}}$. إذا $L \to 0$ صار $\omega_u \to \infty$ و$\kappa \to 0$، وإذا $T \to 0$ صار $|G|$ ثابتًا و$\kappa \to 1$. فالعددان يتحركان معًا من 0 (يغلب الثابت الزمني) إلى 1 (يغلب الزمن الميت).`, tx`**For a first-order process with dead time** the two numbers are linked: the phase $-\arctan(\omega T) - \omega L = -\pi$ gives $\omega_u$, then $\kappa = \frac{1}{\sqrt{1 + \omega_u^2T^2}}$. If $L \to 0$ then $\omega_u \to \infty$ and $\kappa \to 0$; if $T \to 0$ then $|G|$ is constant and $\kappa \to 1$. So the two numbers move together from 0 (lag-dominated) to 1 (delay-dominated).`),
          L(tx`**التصنيف** (الفقرة 5.6 من الكتاب): $\tau < 0.1$ أو $\kappa < 0.06$: يغلب الثابت الزمني، وPID يعمل، غير أنّ الأعقد منه يتفوق عليه. $0.1 \le \tau \le 0.7$: موطن PID، والتفاضل ينفع بوضوح. $\tau > 0.7$ أو $\kappa > 0.7$: يغلب الزمن الميت، فيُنظر في تعويض الزمن الميت.`, tx`**Classification** (section 5.6 of the book): $\tau < 0.1$ or $\kappa < 0.06$: lag-dominated; PID works, but more complex controllers do better. $0.1 \le \tau \le 0.7$: PID’s home ground, and derivative action clearly helps. $\tau > 0.7$ or $\kappa > 0.7$: delay-dominated, so dead-time compensation should be considered.`),
        ],
      },
      beats: [
        lesson(L('في فصل «ضبط لامدا» رأيتَ القاعدة نفسها تنجح على عملية وتفشل على أخرى. يلزمك عدد يصف صعوبة العملية قبل أن تختار.', 'In the “Lambda tuning” chapter you saw the same rule succeed on one process and fail on another. You need a number that describes how hard the process is before you choose.'), [
          L(tx`**الزمن الميت المعياري** $\tau = \frac{L}{L + T}$ يُقرأ من استجابة الخطوة: $L$ من المماس كما في طريقة زيغلر ونيكولز، و$T$ من نقطة $63\,\%$: الزمن من $L$ حتى يبلغ المخرج $63\,\%$ من تغيّره الكلي. فـ $T = t_{63} - L$.`, tx`The **normalized dead time** $\tau = \frac{L}{L + T}$ is read from the step response: $L$ from the tangent, as in the Ziegler–Nichols method, and $T$ from the $63\,\%$ point: the time from $L$ until the output reaches $63\,\%$ of its total change. So $T = t_{63} - L$.`),
          L(tx`ولماذا $63\,\%$؟ لعملية رتبة أولى $y = K_p\left(1 - e^{-(t - L)/T}\right)$، وعند $t = L + T$ يكون $1 - e^{-1} = 0.632$. فالتعريف يعيد الثابت الزمني الحقيقي إذا كانت العملية رتبة أولى فعلًا.`, tx`And why $63\,\%$? For a first-order process $y = K_p\left(1 - e^{-(t - L)/T}\right)$, and at $t = L + T$ we get $1 - e^{-1} = 0.632$. So the definition returns the true time constant if the process really is first order.`),
          L(tx`و**نسبة الكسب** $\kappa = \frac{1}{K_pK_u}$ تحتاج إلى الكسب الحرج $K_u$ وإلى **الكسب الساكن** $K_p$ (القيمة النهائية بعد خطوة وحدة). كلا العددين بين 0 و1.`, tx`The **gain ratio** $\kappa = \frac{1}{K_pK_u}$ needs the ultimate gain $K_u$ and the **static gain** $K_p$ (the final value after a unit step). Both numbers lie between 0 and 1.`),
        ]),
        fly({
          say: L(tx`عملية جديدة في المصفاة. الصمام يقفز من 0 إلى 1 عند $t = 0$.`, tx`A new process in the refinery. The valve jumps from 0 to 1 at $t = 0$.`),
          objective: L('شغّل التجربة حتى النهاية، ثم اقرأ المماس ونقطة 63 % بالمؤشر.', 'Run the experiment to the end, then read the tangent and the 63 % point with the cursor.'),
          setup: () => ({ ...sv(stepCfg(PK, 30)), scene: procScene(-0.1, 1.2), panels: PANELS, showMeasured: false }),
          check: () => ({ ok: true, msg: L('سُجّلت استجابة الخطوة.', 'The step response is recorded.') }), deliver: false,
        }),
        numeric({
          question: L(tx`ما الزمن الميت الظاهري $L$ (تقاطع المماس الأشد انحدارًا مع محور الزمن)؟`, tx`What is the apparent dead time $L$ (where the steepest tangent crosses the time axis)?`),
          value: (ctx) => stepFeatures(ctx.lastRun?.log ?? flyNow(stepCfg(PK, 30)).log).L, tol: { abs: 0.08 }, unit: 's', digits: 2,
          hints: (ctx) => { const f = stepFeatures(ctx.lastRun?.log ?? flyNow(stepCfg(PK, 30)).log); return [L(tx`أشد الميل عند $t \approx ${f.tInf.toFixed(2)}\,\mathrm{s}$، و$y = ${f.yInf.toFixed(3)}$، والميل $${f.slope.toFixed(3)}\,\mathrm{s^{-1}}$.`, tx`The steepest slope is at $t \approx ${f.tInf.toFixed(2)}\,\mathrm{s}$, with $y = ${f.yInf.toFixed(3)}$ and slope $${f.slope.toFixed(3)}\,\mathrm{s^{-1}}$.`)]; },
          solution: (ctx, v) => tx`$L \approx ${v.toFixed(2)}\,\mathrm{s}$.`,
        }),
        numeric({
          question: L(tx`والقيمة النهائية $K_p = 1$. متى يبلغ المخرج $0.632$؟ اطرح منه $L$: ما الثابت الزمني الظاهري $T$؟`, tx`The final value is $K_p = 1$. When does the output reach $0.632$? Subtract $L$ from that: what is the apparent time constant $T$?`),
          value: (ctx) => stepFeatures(ctx.lastRun?.log ?? flyNow(stepCfg(PK, 30)).log).T, tol: { rel: 0.05 }, unit: 's', digits: 2,
          hints: (ctx) => { const f = stepFeatures(ctx.lastRun?.log ?? flyNow(stepCfg(PK, 30)).log); return [L(tx`يبلغ المخرج $0.632$ عند $t_{63} \approx ${f.t63.toFixed(2)}\,\mathrm{s}$.`, tx`The output reaches $0.632$ at $t_{63} \approx ${f.t63.toFixed(2)}\,\mathrm{s}$.`)]; },
          solution: (ctx, v) => tx`$T = t_{63} - L \approx ${v.toFixed(2)}\,\mathrm{s}$.`,
        }),
        numeric({
          question: L(tx`احسب الزمن الميت المعياري $\tau = \frac{L}{L + T}$.`, tx`Compute the normalized dead time $\tau = \frac{L}{L + T}$.`),
          value: () => PKM().tau, tol: { abs: 0.02 }, unit: '', digits: 3,
          hints: () => [L(tx`$L \approx ${PKM().L.toFixed(2)}$ و$T \approx ${PKM().T.toFixed(2)}$.`, tx`$L \approx ${PKM().L.toFixed(2)}$ and $T \approx ${PKM().T.toFixed(2)}$.`)],
          solution: (ctx, v) => tx`$\tau = \frac{${PKM().L.toFixed(2)}}{${PKM().L.toFixed(2)} + ${PKM().T.toFixed(2)}} = ${v.toFixed(3)}$.`,
          after: () => L(tx`والعملية في الحقيقة $\frac{e^{-s}}{(1 + 2s)^2}$: زمن ميت حقيقي $1\,\mathrm{s}$، وخزانان. المماس أعطى زمنًا ميتًا ظاهريًّا أطول (${PKM().L.toFixed(2)})، لأن الخزانين يضيفان تأخرًا يشبه الزمن الميت.`, tx`In fact the process is $\frac{e^{-s}}{(1 + 2s)^2}$: a true dead time of $1\,\mathrm{s}$, and two tanks. The tangent gave a longer apparent dead time (${PKM().L.toFixed(2)}), because the two tanks add a lag that looks like dead time.`),
        }),
        numeric({
          say: L(tx`وتجربة الكسب الحرج على العملية نفسها أعطت $K_u = 4.69$ (والحساب الدقيق من طور العملية يعطي العدد نفسه).`, tx`The ultimate-gain experiment on the same process gave $K_u = 4.69$ (and the exact calculation from the process phase gives the same number).`),
          question: L(tx`مع $K_p = 1$ و$K_u = 4.69$: ما نسبة الكسب $\kappa = \frac{1}{K_pK_u}$؟`, tx`With $K_p = 1$ and $K_u = 4.69$: what is the gain ratio $\kappa = \frac{1}{K_pK_u}$?`),
          value: () => PKM().kappa, tol: { rel: 0.03 }, unit: '', digits: 3,
          hints: () => [tx`$\kappa = 1/4.69$.`],
          solution: (ctx, v) => L(tx`$\kappa = ${v.toFixed(3)}$ (و$K_u$ الدقيق $${PKM().Ku.toFixed(3)}$، و$T_u = ${PKM().Tu.toFixed(2)}\,\mathrm{s}$).`, tx`$\kappa = ${v.toFixed(3)}$ (the exact $K_u$ is $${PKM().Ku.toFixed(3)}$, and $T_u = ${PKM().Tu.toFixed(2)}\,\mathrm{s}$).`),
        }),
        choice({
          question: () => L(tx`بـ $\tau \approx ${PKM().tau.toFixed(2)}$ و$\kappa \approx ${PKM().kappa.toFixed(2)}$: كيف تصنّف هذه العملية؟`, tx`With $\tau \approx ${PKM().tau.toFixed(2)}$ and $\kappa \approx ${PKM().kappa.toFixed(2)}$: how do you classify this process?`),
          options: [{ id: 'lag', text: L('يغلب الثابت الزمني (τ < 0.1)', 'Lag-dominated (τ < 0.1)') }, { id: 'balanced', text: L('متوازنة (0.1 ≤ τ ≤ 0.7): موطن PID', 'Balanced (0.1 ≤ τ ≤ 0.7): PID’s home ground') }, { id: 'delay', text: L('يغلب الزمن الميت (τ > 0.7)', 'Delay-dominated (τ > 0.7)') }],
          answer: () => RULES.classify(PKM().tau),
          feedback: (ctx, id, ans) => (id === ans ? L(tx`نعم. والتفاضل ينفع هنا بوضوح، كما يقول الكتاب. وبحالات زيغلر ونيكولز هي الحالة الثانية ($0.15 \le \tau \le 0.4$).`, tx`Yes. And derivative action clearly helps here, as the book says. Among the Ziegler–Nichols cases it is the second case ($0.15 \le \tau \le 0.4$).`) : L(tx`$\tau = ${PKM().tau.toFixed(2)}$ و$\kappa = ${PKM().kappa.toFixed(2)}$: كلاهما في المدى الأوسط.`, tx`$\tau = ${PKM().tau.toFixed(2)}$ and $\kappa = ${PKM().kappa.toFixed(2)}$: both are in the middle range.`)),
          record: 'explanation',
        }),
        predict({
          id: 'ka-p5', askBefore: true,
          say: () => L(tx`عملية أخرى: $\frac{e^{-5s}}{(1 + s)^3}$ (المثال 4.4 في الكتاب). زمنها الميت خمس ثوانٍ. $K_u = ${P5M().Ku.toFixed(2)}$ و$T_u = ${P5M().Tu.toFixed(1)}\,\mathrm{s}$ (والكتاب: $1.25$ و$15.7$)، فـ $\kappa = ${P5M().kappa.toFixed(2)}$. نضبطها بطريقة زيغلر ونيكولز الترددية: خطوة مرجع، ثم حِمل عند $t = 80\,\mathrm{s}$.`, tx`Another process: $\frac{e^{-5s}}{(1 + s)^3}$ (Example 4.4 in the book). Its dead time is five seconds. $K_u = ${P5M().Ku.toFixed(2)}$ and $T_u = ${P5M().Tu.toFixed(1)}\,\mathrm{s}$ (the book: $1.25$ and $15.7$), so $\kappa = ${P5M().kappa.toFixed(2)}$. We tune it with the Ziegler–Nichols frequency method: a setpoint step, then a load at $t = 80\,\mathrm{s}$.`),
          setup: () => ({ ...sv(p5Cfg()), scene: procScene(-0.6, 1.8), panels: TERM_PANELS, showMeasured: false }),
          question: L(tx`كم تتوقع الحساسية القصوى $M_s$؟`, tx`What maximum sensitivity $M_s$ do you expect?`),
          options: [{ id: 'lo', text: L(tx`أقل من $2$`, tx`Less than $2$`) }, { id: 'mid', text: L(tx`بين $2$ و$2.5$`, tx`Between $2$ and $2.5$`) }, { id: 'hi', text: L(tx`أكثر من $2.5$`, tx`More than $2.5$`) }],
          outcome: (run) => { const ms = grade(run, P5, 80).Ms; return ms < 2 ? 'lo' : ms <= 2.5 ? 'mid' : 'hi'; },
          reveal: (ctx, run) => { const g = grade(run, P5, 80); return L(tx`$M_s = ${msTxt(g.Ms)}$، و$\text{IE} = ${g.ie.toFixed(1)}$ بعد الحِمل، و$\text{IAE} = ${g.iae.toFixed(1)}$. يقول الكتاب إن الاستجابات متذبذبة واسترداد الحِمل بطيء. بـ $\kappa = ${P5M().kappa.toFixed(2)}$ (و$\tau = ${P5M().tau.toFixed(2)}$) هذه عملية يغلب فيها الزمن الميت، والحالة الثالثة عند زيغلر ونيكولز: قاعدتهما لا تصلح هنا.`, tx`$M_s = ${msTxt(g.Ms)}$, $\text{IE} = ${g.ie.toFixed(1)}$ after the load, and $\text{IAE} = ${g.iae.toFixed(1)}$. The book says the responses are oscillatory and the load recovery is slow. With $\kappa = ${P5M().kappa.toFixed(2)}$ (and $\tau = ${P5M().tau.toFixed(2)}$) this is a delay-dominated process, the third Ziegler–Nichols case: their rule does not work here.`); },
        }),
      ],
    },
    // ---------------------------------------------------------------------------------------------
    {
      id: 'ka-tables', title: L('جداول κ–τ', 'The κ–τ tables'),
      outro: L('استعملتَ جداول الكتاب، وعرفتَ أنها منحنيات مُطابَقة تخطئ بربع القيمة أحيانًا، فتحقّقتَ من الحلقة بنفسك.', 'You used the book’s tables, learned that they are fitted curves that are sometimes off by a quarter of the value, and checked the loop yourself.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => L(tx`$K = ${(c.ctrl.Kp ?? 0).toFixed(3)}$، و$T_i = ${(c.ctrl.Ti ?? 0).toFixed(3)}$، و$T_d = ${(c.ctrl.Td ?? 0).toFixed(3)}$، و$b = ${(c.ctrl.bw ?? 1).toFixed(2)}$.`, tx`$K = ${(c.ctrl.Kp ?? 0).toFixed(3)}$, $T_i = ${(c.ctrl.Ti ?? 0).toFixed(3)}$, $T_d = ${(c.ctrl.Td ?? 0).toFixed(3)}$, and $b = ${(c.ctrl.bw ?? 1).toFixed(2)}$.`),
        derive: [
          L(tx`**طريقة κ–τ** (الفصل الخامس): صمّم المؤلفان لكل عملية في مجموعة اختبار متحكمًا يعظّم الكسب التكاملي $k_i$ (فيصغّر $\text{IE} = 1/k_i$) بشرط $M_s = 1.4$ أو $M_s = 2$. ثم رسما كل معامل معياري أمام $\tau$ (أو $\kappa$)، وطابقا منحنى $$f(x) = a_0\,e^{a_1x + a_2x^2}.$$ فـ $\ln f = \ln a_0 + a_1x + a_2x^2$: قطع مكافئ في $x$.`, tx`**The κ–τ method** (chapter 5): for each process in a test batch, the authors designed a controller that maximizes the integral gain $k_i$ (and so minimizes $\text{IE} = 1/k_i$) subject to $M_s = 1.4$ or $M_s = 2$. Then they plotted each normalized parameter against $\tau$ (or $\kappa$), and fitted a curve $$f(x) = a_0\,e^{a_1x + a_2x^2}.$$ So $\ln f = \ln a_0 + a_1x + a_2x^2$: a parabola in $x$.`),
          L(tx`**المعاملات المعيارية لطريقة الخطوة**: $aK$ و$T_i/L$ و$T_d/L$ و$b$، حيث $a = K_pL/T$ و$T$ من نقطة $63\,\%$. انتبه: هذا $a$ غير $a$ زيغلر ونيكولز (تقاطع المماس) إلا لعملية رتبة أولى. على $\frac{1}{(1+s)^3}$: $0.328$ مقابل $0.218$.`, tx`**The normalized parameters of the step method**: $aK$, $T_i/L$, $T_d/L$ and $b$, where $a = K_pL/T$ with $T$ from the $63\,\%$ point. Careful: this $a$ differs from the Ziegler–Nichols $a$ (the tangent intercept) except for a first-order process. On $\frac{1}{(1+s)^3}$: $0.328$ against $0.218$.`),
          L(tx`**الجدول 5.2** (PID، الخطوة): $$\begin{array}{l|ccc} M_s = 1.4 & a_0 & a_1 & a_2 \\ \hline aK & 3.8 & -8.4 & 7.3 \\ T_i/L & 5.2 & -2.5 & -1.4 \\ T_d/L & 0.89 & -0.37 & -4.1 \\ b & 0.40 & 0.18 & 2.8 \end{array}$$ $$\begin{array}{l|ccc} M_s = 2 & a_0 & a_1 & a_2 \\ \hline aK & 8.4 & -9.6 & 9.8 \\ T_i/L & 3.2 & -1.5 & -0.93 \\ T_d/L & 0.86 & -1.9 & -0.44 \\ b & 0.22 & 0.65 & 0.051 \end{array}$$ وتؤكد أمثلة الكتاب الجدولين 5.2 و5.6؛ والمطابقة تقريبية: نحو $\pm 25\,\%$ لـ PID.`, tx`**Table 5.2** (PID, step): $$\begin{array}{l|ccc} M_s = 1.4 & a_0 & a_1 & a_2 \\ \hline aK & 3.8 & -8.4 & 7.3 \\ T_i/L & 5.2 & -2.5 & -1.4 \\ T_d/L & 0.89 & -0.37 & -4.1 \\ b & 0.40 & 0.18 & 2.8 \end{array}$$ $$\begin{array}{l|ccc} M_s = 2 & a_0 & a_1 & a_2 \\ \hline aK & 8.4 & -9.6 & 9.8 \\ T_i/L & 3.2 & -1.5 & -0.93 \\ T_d/L & 0.86 & -1.9 & -0.44 \\ b & 0.22 & 0.65 & 0.051 \end{array}$$ The book’s examples confirm Tables 5.2 and 5.6; the fit is approximate: about $\pm 25\,\%$ for PID.`),
          L(tx`**الجدول 5.6** (PID، التردد) بالشكل نفسه مع $K/K_u$ و$T_i/T_u$ و$T_d/T_u$ و$b$ دوالَّ في $\kappa$. لـ $M_s = 2$: $K/K_u$: $(0.72, -1.6, 1.2)$، و$T_i/T_u$: $(0.59, -1.3, 0.38)$، و$T_d/T_u$: $(0.15, -1.4, 0.56)$، و$b$: $(0.25, 0.56, -0.12)$.`, tx`**Table 5.6** (PID, frequency) has the same form, with $K/K_u$, $T_i/T_u$, $T_d/T_u$ and $b$ as functions of $\kappa$. For $M_s = 2$: $K/K_u$: $(0.72, -1.6, 1.2)$, $T_i/T_u$: $(0.59, -1.3, 0.38)$, $T_d/T_u$: $(0.15, -1.4, 0.56)$, and $b$: $(0.25, 0.56, -0.12)$.`),
        ],
      },
      beats: [
        lesson(L('زيغلر ونيكولز وصفا العملية بعددين. جداول κ–τ تضيف ثالثًا: الصعوبة.', 'Ziegler and Nichols described the process with two numbers. The κ–τ tables add a third: difficulty.'), () => [
          L(tx`صمّم أستروم وهاغلوند متحكمات مُثلى لمجموعة كبيرة من العمليات: أعظم كسب تكاملي $k_i$ (أي أصغر $\text{IE}$) بشرط أن تبقى $M_s$ عند $1.4$ (حذر) أو $2$ (المعتاد). ثم رسما كل معامل معياري أمام $\tau$، ووضعا عليه منحنى $f(\tau) = a_0\,e^{a_1\tau + a_2\tau^2}$.`, tx`Åström and Hägglund designed optimal controllers for a large batch of processes: the largest integral gain $k_i$ (that is, the smallest $\text{IE}$) subject to $M_s$ staying at $1.4$ (cautious) or $2$ (usual). Then they plotted each normalized parameter against $\tau$, and fitted a curve $f(\tau) = a_0\,e^{a_1\tau + a_2\tau^2}$ to it.`),
          L(tx`**الجدول 5.2 في الكتاب** (PID من استجابة الخطوة)، سطر الكسب لـ $M_s = 2$: $aK = 8.4\,e^{-9.6\tau + 9.8\tau^2}$، حيث $a = K_pL/T$ بـ $T$ من نقطة $63\,\%$. ولـ $T_i/L$ و$T_d/L$ و$b$ أسطر مثله (انظر تبويب الاشتقاق).`, tx`**Table 5.2 in the book** (PID from the step response), the gain row for $M_s = 2$: $aK = 8.4\,e^{-9.6\tau + 9.8\tau^2}$, where $a = K_pL/T$ with $T$ from the $63\,\%$ point. $T_i/L$, $T_d/L$ and $b$ have similar rows (see the derivation tab).`),
          L(tx`على عمليتنا المألوفة $\frac{1}{(1+s)^3}$: $L = ${P3M().L.toFixed(3)}$، و$T = ${P3M().T.toFixed(3)}$، فـ $\tau = ${P3M().tau.toFixed(3)}$ و$a = K_pL/T = ${P3M().aKT.toFixed(3)}$.`, tx`On our familiar process $\frac{1}{(1+s)^3}$: $L = ${P3M().L.toFixed(3)}$ and $T = ${P3M().T.toFixed(3)}$, so $\tau = ${P3M().tau.toFixed(3)}$ and $a = K_pL/T = ${P3M().aKT.toFixed(3)}$.`),
        ]),
        numeric({
          question: () => L(tx`احسب $aK = 8.4\,e^{-9.6\tau + 9.8\tau^2}$ بـ $\tau = ${P3M().tau.toFixed(3)}$.`, tx`Compute $aK = 8.4\,e^{-9.6\tau + 9.8\tau^2}$ with $\tau = ${P3M().tau.toFixed(3)}$.`),
          value: () => RULES.ktf(RULES.KT.stepPID[2].aK, P3M().tau), tol: { rel: 0.03 }, unit: '', digits: 3,
          hints: () => [L(tx`الأس: $-9.6 \times 0.247 + 9.8 \times 0.247^2 = ${(-9.6 * 0.247 + 9.8 * 0.247 ** 2).toFixed(3)}$.`, tx`The exponent: $-9.6 \times 0.247 + 9.8 \times 0.247^2 = ${(-9.6 * 0.247 + 9.8 * 0.247 ** 2).toFixed(3)}$.`)],
          solution: (ctx, v) => L(tx`$aK = ${v.toFixed(3)}$، فـ $K = ${v.toFixed(3)}/${P3M().aKT.toFixed(3)} = ${(v / P3M().aKT).toFixed(2)}$. والكتاب (المثال 5.2): $K = 4.3$ تقريبًا، وهو ما نحسبه: $${RULES.ktStep({ a: P3M().aKT, L: P3M().L, tau: P3M().tau }, 2).K.toFixed(2)}$.`, tx`$aK = ${v.toFixed(3)}$, so $K = ${v.toFixed(3)}/${P3M().aKT.toFixed(3)} = ${(v / P3M().aKT).toFixed(2)}$. The book (Example 5.2): $K = 4.3$ approximately, which is what we compute: $${RULES.ktStep({ a: P3M().aKT, L: P3M().L, tau: P3M().tau }, 2).K.toFixed(2)}$.`),
        }),
        fly({
          say: L(tx`المتحكم من الجدول 5.2. اختر الحساسية القصوى المطلوبة ووزن المرجع $b$. خطوة مرجع، ثم حِمل عند $t = 30\,\mathrm{s}$.`, tx`The controller comes from Table 5.2. Choose the desired maximum sensitivity and the setpoint weight $b$. A setpoint step, then a load at $t = 30\,\mathrm{s}$.`),
          objective: L(tx`بعد الحِمل $\text{IAE} \le 0.7$، وتجاوز المرجع $\le 15\,\%$.`, tx`After the load $\text{IAE} \le 0.7$, and setpoint overshoot $\le 15\,\%$.`),
          setup: () => ({ ...sv(ktCfg(1.4, 1)), scene: procScene(-0.2, 1.6), params: [pB({ min: 0, max: 1, step: 0.05 })], choices: [msdChoice], panels: TERM_PANELS, showMeasured: false, mutate: ktMutate }),
          extraUI: (api) => liveLine(api, (c) => L(tx`$K = ${c.ctrl.Kp.toFixed(2)}$، و$T_i = ${c.ctrl.Ti.toFixed(2)}$، و$T_d = ${c.ctrl.Td.toFixed(3)}$. والجدول يقترح $b = ${RULES.ktStep({ a: P3M().aKT, L: P3M().L, tau: P3M().tau }, c.ctrl.msd).b.toFixed(2)}$. و$M_s$ المحققة: $${msTxt(msCfg(c))}$.`, tx`$K = ${c.ctrl.Kp.toFixed(2)}$, $T_i = ${c.ctrl.Ti.toFixed(2)}$, and $T_d = ${c.ctrl.Td.toFixed(3)}$. The table suggests $b = ${RULES.ktStep({ a: P3M().aKT, L: P3M().L, tau: P3M().tau }, c.ctrl.msd).b.toFixed(2)}$. The achieved $M_s$: $${msTxt(msCfg(c))}$.`)),
          check: (run) => {
            const g = grade(run, P3, 30);
            if (!g.stable) return { ok: false, msg: L('لم يسكن الخطأ قبل نهاية الطيرة.', 'The error did not settle before the end of the flight.') };
            const ok = g.iae <= 0.7 && g.os <= 15;
            return { ok, msg: L(tx`$\text{IAE} = ${g.iae.toFixed(2)}$، والتجاوز ${g.os.toFixed(1)} %، و$M_s = ${g.Ms.toFixed(2)}$ (المطلوبة ${run.cfg.ctrl.msd}). ${ok ? 'صدٌّ سريع وتجاوز صغير.' : g.iae > 0.7 ? 'الصدّ بطيء: ضبط Ms = 1.4 حذِر أكثر من اللازم هنا.' : 'التجاوز كبير: أنزِل b.'}`, tx`$\text{IAE} = ${g.iae.toFixed(2)}$, overshoot ${g.os.toFixed(1)} %, and $M_s = ${g.Ms.toFixed(2)}$ (target ${run.cfg.ctrl.msd}). ${ok ? 'Fast rejection and small overshoot.' : g.iae > 0.7 ? 'Rejection is slow: the Ms = 1.4 tuning is more cautious than needed here.' : 'The overshoot is large: lower b.'}`) };
          },
          record: 'control',
        }),
        lesson(L('لاحظ $M_s$ المحققة.', 'Notice the achieved $M_s$.'), () => [
          L(tx`طلبتَ $M_s = 2$ فحصلتَ على $${msOf(P3, ktCfg(2, 0.26).ctrl).toFixed(2)}$، وطلبتَ $1.4$ فحصلتَ على $${msOf(P3, ktCfg(1.4, 0.5).ctrl).toFixed(2)}$. الجداول منحنيات مُطابَقة على مجموعة عمليات، والكتاب نفسه يقول إن خطأها يبلغ نحو $\pm 25\,\%$ لـ PID. فاحسب $M_s$ دائمًا بعد الجدول.`, tx`You asked for $M_s = 2$ and got $${msOf(P3, ktCfg(2, 0.26).ctrl).toFixed(2)}$, and you asked for $1.4$ and got $${msOf(P3, ktCfg(1.4, 0.5).ctrl).toFixed(2)}$. The tables are curves fitted to a batch of processes, and the book itself says their error reaches about $\pm 25\,\%$ for PID. So always compute $M_s$ after using the table.`),
          L(tx`و$b$ لم يغيّر $\text{IAE}$ ولا $M_s$: يعمل على المرجع وحده. لهذا يعطي الجدول $b$ منفصلًا.`, tx`And $b$ changed neither $\text{IAE}$ nor $M_s$: it acts on the setpoint alone. This is why the table gives $b$ separately.`),
        ]),
        predict({
          id: 'ka-vs-zn', askBefore: true,
          say: () => L(tx`الآن طريقة التردد بجدول κ–τ (الجدول 5.6، $M_s = 2$) على العملية نفسها، بـ $K_u = 8$ و$T_u = 3.63$ و$\kappa = 0.125$، ومعها $b$ من الجدول. طريقة زيغلر ونيكولز الترددية تجاوزت هنا ${ZNF3().os.toFixed(0)} %.`, tx`Now the frequency method with a κ–τ table (Table 5.6, $M_s = 2$) on the same process, with $K_u = 8$, $T_u = 3.63$ and $\kappa = 0.125$, along with $b$ from the table. The Ziegler–Nichols frequency method overshot by ${ZNF3().os.toFixed(0)} % here.`),
          setup: () => ({ ...sv(stdCfg(P3, ktF3(), { tL: 30, dur: 60 })), scene: procScene(-0.2, 1.8), panels: TERM_PANELS, showMeasured: false }),
          question: L('كيف يكون تجاوز المرجع؟', 'What will the setpoint overshoot be?'),
          options: [{ id: 'less', text: L('أقل من نصف تجاوز زيغلر ونيكولز', 'Less than half the Ziegler–Nichols overshoot') }, { id: 'same', text: L('قريبًا منه', 'Close to it') }, { id: 'more', text: L('أكبر منه', 'Larger than it') }],
          outcome: (run) => { const o = grade(run, P3, 30).os, z = ZNF3().os; return o < 0.5 * z ? 'less' : o <= 1.1 * z ? 'same' : 'more'; },
          reveal: (ctx, run) => { const g = grade(run, P3, 30), z = ZNF3(); return L(tx`κ–τ: تجاوز ${g.os.toFixed(1)} %، و$M_s = ${msTxt(g.Ms)}$، و$\text{IAE} = ${g.iae.toFixed(3)}$. زيغلر ونيكولز: تجاوز ${z.os.toFixed(1)} %، و$M_s = ${z.Ms.toFixed(2)}$، و$\text{IAE} = ${z.iae.toFixed(3)}$. صدّ الحِمل متقارب والمتانة متقاربة، والفرق كله تقريبًا في وزن المرجع $b = ${ktF3().b.toFixed(2)}$.`, tx`κ–τ: overshoot ${g.os.toFixed(1)} %, $M_s = ${msTxt(g.Ms)}$, and $\text{IAE} = ${g.iae.toFixed(3)}$. Ziegler–Nichols: overshoot ${z.os.toFixed(1)} %, $M_s = ${z.Ms.toFixed(2)}$, and $\text{IAE} = ${z.iae.toFixed(3)}$. Load rejection and robustness are similar, and nearly all the difference is in the setpoint weight $b = ${ktF3().b.toFixed(2)}$.`); },
        }),
        choice({
          question: L(tx`في جدولي PI (5.1 و5.5) معاملات $T_i$ واحدة لـ $M_s = 1.4$ ولـ $M_s = 2$. فما الذي يجعل الضبط أمتن؟`, tx`In the two PI tables (5.1 and 5.5) the $T_i$ coefficients are the same for $M_s = 1.4$ and for $M_s = 2$. So what makes the tuning more robust?`),
          options: [
            { id: 'gain', text: L('الكسب K أصغر (ومعه b مختلف للمرجع)', 'A smaller gain K (with a different b for the setpoint)') },
            { id: 'ti', text: L('Ti أطول', 'A longer Ti') },
            { id: 'td', text: L('التفاضل', 'The derivative') },
          ],
          answer: 'gain',
          feedback: (ctx, id) => (id === 'gain' ? L(tx`نعم. على $\frac{1}{(1+s)^3}$ بالجدول 5.5: $K = ${RULES.ktFreq({ Ku: 8, Tu: U3().Tu, kappa: 0.125 }, 1.4, 'PI').K.toFixed(2)}$ لـ $1.4$ و$${RULES.ktFreq({ Ku: 8, Tu: U3().Tu, kappa: 0.125 }, 2, 'PI').K.toFixed(2)}$ لـ $2$، و$T_i = ${RULES.ktFreq({ Ku: 8, Tu: U3().Tu, kappa: 0.125 }, 2, 'PI').Ti.toFixed(2)}$ في الحالتين. تقصير الكسب يقصّر $L(i\omega)$ كله نحو الأصل.`, tx`Yes. On $\frac{1}{(1+s)^3}$ with Table 5.5: $K = ${RULES.ktFreq({ Ku: 8, Tu: U3().Tu, kappa: 0.125 }, 1.4, 'PI').K.toFixed(2)}$ for $1.4$ and $${RULES.ktFreq({ Ku: 8, Tu: U3().Tu, kappa: 0.125 }, 2, 'PI').K.toFixed(2)}$ for $2$, with $T_i = ${RULES.ktFreq({ Ku: 8, Tu: U3().Tu, kappa: 0.125 }, 2, 'PI').Ti.toFixed(2)}$ in both cases. Lowering the gain shrinks the whole of $L(i\omega)$ towards the origin.`) : id === 'ti' ? L(tx`$T_i$ في الجدولين واحد: $0.90\,e^{-4.4\kappa + 2.7\kappa^2}\,T_u$ لكلا الهدفين.`, tx`$T_i$ is the same in both tables: $0.90\,e^{-4.4\kappa + 2.7\kappa^2}\,T_u$ for both targets.`) : L('جدولا PI بلا تفاضل.', 'The two PI tables have no derivative.')),
          record: 'explanation',
        }),
      ],
    },
    // ---------------------------------------------------------------------------------------------
    {
      id: 'ka-choose', title: L('أي قاعدة لأي عملية؟', 'Which rule for which process?'),
      vars: (rng) => ({ deck: Math.floor(rng.next() * DECK.length) }),
      outro: L('صنّفتَ عملية مجهولة بـ τ، واخترتَ لها قاعدة، وحكمتَ عليها بالحساسية القصوى وتكامل الخطأ المطلق. هذا عمل مهندس الضبط.', 'You classified an unknown process by τ, chose a rule for it, and judged it by maximum sensitivity and integrated absolute error. This is the work of a control engineer.'),
      explain: {
        show: (_x, s, sess, c = cfgOf(sess)) => { if (c.plant !== 'process' || !c.ctrl.rule) return L('اختر قاعدة وأقلِع، ثم حرّك المؤشر على الراسم.', 'Choose a rule and take off, then move the cursor on the scope.'); const m = modelData(procOf(c)); return L(tx`القاعدة: ${ruleById(c.ctrl.rule).label}. $\tau = ${m.tau.toFixed(2)}$، و$\kappa = ${m.kappa.toFixed(2)}$. المتحكم: $K = ${(c.ctrl.Kp ?? 0).toFixed(3)}$، و$T_i = ${(c.ctrl.Ti ?? 0).toFixed(2)}$، و$T_d = ${(c.ctrl.Td ?? 0).toFixed(2)}$.`, tx`Rule: ${ruleById(c.ctrl.rule).label}. $\tau = ${m.tau.toFixed(2)}$, and $\kappa = ${m.kappa.toFixed(2)}$. Controller: $K = ${(c.ctrl.Kp ?? 0).toFixed(3)}$, $T_i = ${(c.ctrl.Ti ?? 0).toFixed(2)}$, and $T_d = ${(c.ctrl.Td ?? 0).toFixed(2)}$.`); },
        derive: [
          L(tx`**القواعد في القائمة**: زيغلر ونيكولز بالخطوة (الجدول 4.1) وبالتردد (4.2)؛ كوهين وكون (الجدول 4.8، بمعامل $0.092$ في PI؛ والمعامل $0.92$ الذي ظهر في النص المستخرج من الكتاب خطأ، فبه يكاد PI يفقد الاستقرار على $\frac{e^{-s}}{1 + s}$: $M_s \approx 34$)؛ لامدا بـ $\lambda = 1$ وهالمان (PI بحذف القطب)؛ κ–τ بالخطوة لـ $M_s = 2$ وبالتردد لـ $M_s = 2$ و$1.4$.`, tx`**The rules in the menu**: Ziegler–Nichols by step (Table 4.1) and by frequency (4.2); Cohen–Coon (Table 4.8, with the coefficient $0.092$ in PI; the coefficient $0.92$ that appeared in the text extracted from the book is an error, and with it the PI nearly loses stability on $\frac{e^{-s}}{1 + s}$: $M_s \approx 34$); lambda with $\lambda = 1$ and Haalman (PI with pole cancellation); κ–τ by step for $M_s = 2$ and by frequency for $M_s = 2$ and $1.4$.`),
          L(tx`**ما تحتاجه كل قاعدة**: زيغلر ونيكولز للخطوة وكوهين وكون: $a$ و$L$ (و$\tau$)؛ لامدا وهالمان: $K_p$ و$T$ و$L$؛ κ–τ للخطوة: $a = K_pL/T$ و$L$ و$\tau$؛ وللتردد: $K_u$ و$T_u$ و$\kappa$. وكلها تُقاس هنا من الطيرة المفتوحة ومن نقطة $\omega_u$.`, tx`**What each rule needs**: Ziegler–Nichols step and Cohen–Coon: $a$ and $L$ (and $\tau$); lambda and Haalman: $K_p$, $T$ and $L$; κ–τ step: $a = K_pL/T$, $L$ and $\tau$; and frequency: $K_u$, $T_u$ and $\kappa$. All of them are measured here from the open-loop flight and from the point $\omega_u$.`),
          L(tx`**الحَكَم**: $M_s \le 2$ أولًا (المتانة)، ثم $\text{IAE}$ بعد خطوة الحِمل. قاعدة تعطي $\text{IAE}$ صغيرًا بـ $M_s = 3$ مرفوضة: خطأ صغير في النموذج يزعزعها.`, tx`**The judge**: $M_s \le 2$ first (robustness), then $\text{IAE}$ after the load step. A rule that gives a small $\text{IAE}$ with $M_s = 3$ is rejected: a small model error destabilizes it.`),
        ],
      },
      beats: [
        lesson(L('صار في يدك عدد من القواعد. أيها تختار؟', 'You now have a number of rules at hand. Which one do you choose?'), [
          L(tx`**ثماني قواعد** من الكتاب: زيغلر ونيكولز بالخطوة وبالتردد، وكوهين وكون، ولامدا بـ $\lambda = 1$، وهالمان، وκ–τ بالخطوة ($M_s = 2$) وبالتردد ($M_s = 2$ و$1.4$). كلها PID إلا لامدا وهالمان فهما PI.`, tx`**Eight rules** from the book: Ziegler–Nichols by step and by frequency, Cohen–Coon, lambda with $\lambda = 1$, Haalman, and κ–τ by step ($M_s = 2$) and by frequency ($M_s = 2$ and $1.4$). All are PID except lambda and Haalman, which are PI.`),
          L(tx`**والحَكَم واحد**: $M_s \le 2$ أولًا، ثم أصغر $\text{IAE}$ بعد خطوة الحِمل. والعملية الأولى مألوفة لك: $\frac{e^{-s}}{1 + s}$، و$\tau = 0.5$.`, tx`**And there is one judge**: $M_s \le 2$ first, then the smallest $\text{IAE}$ after the load step. The first process is familiar to you: $\frac{e^{-s}}{1 + s}$, with $\tau = 0.5$.`),
        ]),
        fly({
          say: L(tx`العملية $\frac{e^{-s}}{1 + s}$. اختر القاعدة؛ اللوحة تقيس العملية وتحسب المتحكم. خطوة مرجع، ثم حِمل.`, tx`The process is $\frac{e^{-s}}{1 + s}$. Choose the rule; the panel measures the process and computes the controller. A setpoint step, then a load.`),
          objective: L(tx`$M_s \le 2$، و$\text{IAE} \le 1.6$ بعد الحِمل.`, tx`$M_s \le 2$, and $\text{IAE} \le 1.6$ after the load.`),
          setup: () => ({ ...sv(ruleCfg(FOTD, 'znStepPID')), scene: procScene(-0.8, 1.6), choices: [ruleChoice()], panels: TERM_PANELS, showMeasured: false, mutate: ruleMutate }),
          extraUI: (api) => liveLine(api, (c) => L(tx`$K = ${c.ctrl.Kp.toFixed(3)}$، و$T_i = ${c.ctrl.Ti.toFixed(2)}$، و$T_d = ${c.ctrl.Td.toFixed(2)}$، و$b = ${(c.ctrl.bw ?? 1).toFixed(2)}$. و$M_s = ${msTxt(msCfg(c))}$.`, tx`$K = ${c.ctrl.Kp.toFixed(3)}$, $T_i = ${c.ctrl.Ti.toFixed(2)}$, $T_d = ${c.ctrl.Td.toFixed(2)}$, and $b = ${(c.ctrl.bw ?? 1).toFixed(2)}$. And $M_s = ${msTxt(msCfg(c))}$.`)),
          check: (run) => {
            const g = grade(run, FOTD, kaTL(FOTD));
            if (!g.stable) return { ok: false, msg: L('لم يسكن الخطأ قبل نهاية الطيرة.', 'The error did not settle before the end of the flight.') };
            const ok = g.Ms <= 2 && g.iae <= 1.6;
            return { ok, msg: L(tx`${ruleById(run.cfg.ctrl.rule).label}: $M_s = ${g.Ms.toFixed(2)}$، و$\text{IAE} = ${g.iae.toFixed(2)}$، والتجاوز ${g.os.toFixed(1)} %. ${ok ? 'متينة وسريعة.' : g.Ms > 2 ? 'قريبة من −1 أكثر مما يُحتمل.' : 'متينة لكن صدّها بطيء.'}`, tx`${ruleById(run.cfg.ctrl.rule).label}: $M_s = ${g.Ms.toFixed(2)}$, $\text{IAE} = ${g.iae.toFixed(2)}$, and overshoot ${g.os.toFixed(1)} %. ${ok ? 'Robust and fast.' : g.Ms > 2 ? 'Closer to −1 than can be tolerated.' : 'Robust, but its rejection is slow.'}`) };
          },
          record: 'control',
        }),
        lesson(L('هذه نتائج القواعد الثماني على العملية نفسها، كلها بالمحاكاة.', 'These are the results of the eight rules on the same process, all from simulation.'), () => {
          const tb = ruleTable(FOTD);
          return [
            L(tx`$$\begin{array}{lccc} \text{القاعدة} & M_s & \text{IAE} & \text{التجاوز} \\ \hline ${tb.map((g) => `\\text{${ruleById(g.id).label}} & ${msTxt(g.Ms)} & ${g.iae.toFixed(2)} & ${g.os.toFixed(0)}\\,\\% `).join('\\\\ ')} \end{array}$$`, tx`$$\begin{array}{lccc} \text{Rule} & M_s & \text{IAE} & \text{Overshoot} \\ \hline ${tb.map((g) => `\\text{${ruleById(g.id).label}} & ${msTxt(g.Ms)} & ${g.iae.toFixed(2)} & ${g.os.toFixed(0)}\\,\\% `).join('\\\\ ')} \end{array}$$`),
            L(tx`قارن بالكتاب: يذكر لزيغلر ونيكولز الترددية $M_s > 2$ دائمًا، ولهالمان $M_s = 1.9$، وكلاهما ظاهر في الجدول. وكوهين وكون أعصب الجميع هنا.`, tx`Compare with the book: it states $M_s > 2$ always for the Ziegler–Nichols frequency method, and $M_s = 1.9$ for Haalman, and both show in the table. Cohen–Coon is the most aggressive of all here.`),
          ];
        }),
        predict({
          id: 'ka-class', askBefore: true,
          say: L('عملية مجهولة من المصفاة. أقلِع تجربة الخطوة.', 'An unknown process from the refinery. Fly the step experiment.'),
          setup: (ctx) => { const p = deckOf(ctx); return { ...sv(stepCfg(p, Math.ceil(8 * ((p.L ?? 0) + PP(p).n * PP(p).T)) + 5)), scene: procScene(-0.1, 1.15 * PP(p).K), panels: PANELS, showMeasured: false }; },
          question: L('من شكل الاستجابة: كيف تصنّف هذه العملية؟', 'From the shape of the response: how do you classify this process?'),
          options: [{ id: 'lag', text: L('يغلب الثابت الزمني (τ < 0.1)', 'Lag-dominated (τ < 0.1)') }, { id: 'balanced', text: L('متوازنة (0.1 ≤ τ ≤ 0.7)', 'Balanced (0.1 ≤ τ ≤ 0.7)') }, { id: 'delay', text: L('يغلب الزمن الميت (τ > 0.7)', 'Delay-dominated (τ > 0.7)') }],
          outcome: (run) => RULES.classify(stepFeatures(run.log).tau),
          reveal: (ctx, run) => { const f = stepFeatures(run.log), m = modelData(deckOf(ctx)); return L(tx`$L = ${f.L.toFixed(2)}$، و$T = ${f.T.toFixed(2)}$، فـ $\tau = ${f.tau.toFixed(2)}$: ${CLASS_TXT[RULES.classify(f.tau)]}. وتجربة الكسب الحرج تعطي $\kappa = ${m.kappa.toFixed(2)}$.`, tx`$L = ${f.L.toFixed(2)}$ and $T = ${f.T.toFixed(2)}$, so $\tau = ${f.tau.toFixed(2)}$: ${CLASS_TXT[RULES.classify(f.tau)]}. The ultimate-gain experiment gives $\kappa = ${m.kappa.toFixed(2)}$.`); },
        }),
        fly({
          say: L('اختر القاعدة لهذه العملية.', 'Choose the rule for this process.'),
          objective: (ctx) => L(tx`$M_s \le 2$، و$\text{IAE} \le ${(1.3 * bestIAE(deckOf(ctx))).toFixed(2)}$ بعد الحِمل (أي في حدود $30\,\%$ من أحسن قاعدة متينة).`, tx`$M_s \le 2$, and $\text{IAE} \le ${(1.3 * bestIAE(deckOf(ctx))).toFixed(2)}$ after the load (that is, within $30\,\%$ of the best robust rule).`),
          setup: (ctx) => { const p = deckOf(ctx); return { ...sv(ruleCfg(p, 'znStepPID')), scene: procScene(-0.6 * PP(p).K - 0.4, 1.8), choices: [ruleChoice()], panels: TERM_PANELS, showMeasured: false, mutate: ruleMutate }; },
          extraUI: (api) => liveLine(api, (c) => { const m = modelData(procOf(c)); return L(tx`$\tau = ${m.tau.toFixed(2)}$، و$\kappa = ${m.kappa.toFixed(2)}$. $K = ${c.ctrl.Kp.toFixed(3)}$، و$T_i = ${c.ctrl.Ti.toFixed(2)}$، و$T_d = ${c.ctrl.Td.toFixed(2)}$. و$M_s = ${msTxt(msCfg(c))}$.`, tx`$\tau = ${m.tau.toFixed(2)}$ and $\kappa = ${m.kappa.toFixed(2)}$. $K = ${c.ctrl.Kp.toFixed(3)}$, $T_i = ${c.ctrl.Ti.toFixed(2)}$, and $T_d = ${c.ctrl.Td.toFixed(2)}$. And $M_s = ${msTxt(msCfg(c))}$.`); }),
          check: (run, ctx) => {
            const p = deckOf(ctx), g = grade(run, p, kaTL(p)), cap = 1.3 * bestIAE(p);
            if (!g.stable) return { ok: false, msg: L(tx`${ruleById(run.cfg.ctrl.rule).label}: لم يسكن الخطأ قبل نهاية الطيرة، فالحلقة غير مستقرة أو تكاد.`, tx`${ruleById(run.cfg.ctrl.rule).label}: the error did not settle before the end of the flight, so the loop is unstable or nearly so.`) };
            const ok = g.Ms <= 2 && g.iae <= cap;
            return { ok, msg: L(tx`${ruleById(run.cfg.ctrl.rule).label}: $M_s = ${g.Ms.toFixed(2)}$، و$\text{IAE} = ${g.iae.toFixed(2)}$ (والحد ${cap.toFixed(2)}). ${ok ? 'اختيار موفق.' : g.Ms > 2 ? 'غير متينة.' : 'متينة لكن بطيئة.'}`, tx`${ruleById(run.cfg.ctrl.rule).label}: $M_s = ${g.Ms.toFixed(2)}$, and $\text{IAE} = ${g.iae.toFixed(2)}$ (limit ${cap.toFixed(2)}). ${ok ? 'A good choice.' : g.Ms > 2 ? 'Not robust.' : 'Robust but slow.'}`) };
          },
          onPass: (ctx, run) => { ctx.store.rule = run.cfg.ctrl.rule; },
          record: 'transfer',
        }),
        choice({
          question: L('ما الذي تعلّمته عن اختيار القاعدة؟', 'What have you learned about choosing a rule?'),
          options: [
            { id: 'measure', text: L('قِس τ أو κ أولًا، واختر قاعدة صُمّمت لمتانة محددة، ثم تحقّق من Ms وIAE على النموذج', 'Measure τ or κ first, choose a rule designed for a specific robustness, then check Ms and IAE on the model') },
            { id: 'zn', text: L('زيغلر ونيكولز يكفي دائمًا لأنه الأشهر', 'Ziegler–Nichols is always enough because it is the best known') },
            { id: 'one', text: L('قاعدة واحدة هي الأحسن على كل عملية', 'One rule is the best on every process') },
          ],
          answer: 'measure',
          feedback: (ctx, id) => (id === 'measure' ? L(tx`نعم. على عمليتك: ${ruleTable(deckOf(ctx)).filter((g) => g.stable && g.Ms <= 2).map((g) => `${ruleById(g.id).label} (IAE ${g.iae.toFixed(2)})`).join('، ')} بقيت متينة، والبقية تجاوزت $M_s = 2$.`, tx`Yes. On your process: ${ruleTable(deckOf(ctx)).filter((g) => g.stable && g.Ms <= 2).map((g) => `${ruleById(g.id).label} (IAE ${g.iae.toFixed(2)})`).join(', ')} stayed robust, and the rest exceeded $M_s = 2$.`) : id === 'zn' ? L(tx`ضبط زيغلر ونيكولز للخطوة تجاوز $M_s = 2$ على كل عملية جربناها في هذا الباب.`, tx`The Ziegler–Nichols step tuning exceeded $M_s = 2$ on every process we tried in this part.`) : L('رأيتَ أن الفائز تغيّر من عملية إلى أخرى.', 'You saw that the winner changed from one process to another.')),
          record: 'explanation',
        }),
      ],
    },
  ],
};

export const BOOK_DESIGN = [ZN, LAMBDA, KAPPA];
