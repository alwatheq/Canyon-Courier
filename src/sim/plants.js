// Plant models. Each one is a small set of ODEs in SI units plus its linearisation about the
// operating point, so the time-domain flight and the frequency-domain plots come from the same
// numbers. `load` is always an external effort that opposes the controlled variable
// (a downward force on the drone, heat lost by the medicine case, a snag on the winch line).

import { L } from '../i18n.js';

const G = 9.81;

export const PLANTS = {
  // Kestrel: m·y'' = F − m·g − b·y' − L,  τ·F' = u − F.  (The brief's reference model.)
  drone: {
    id: 'drone',
    label: L('العوسق، طائرة الساعي', 'Kestrel, the courier drone'),
    y: { name: L('الارتفاع', 'height'), unit: 'm' }, u: { name: L('الدفع', 'thrust'), unit: 'N' }, load: { unit: 'N' },
    states: ['y', 'v', 'F'],
    defaults: { m: 1, payload: 0, g: G, b: 1.2, tau: 0.08, uMin: 0, uMax: 20, ground: null },
    mass: (p) => p.m + (p.payload || 0),
    // Hover bias the controller adds: the weight of the empty drone it was trimmed for.
    trim: (p) => p.m * p.g,
    weight: (p) => (p.m + (p.payload || 0)) * p.g,
    init(p, ic = {}) {
      const m = p.m + (p.payload || 0);
      return [ic.y ?? 0, ic.v ?? 0, ic.F ?? (ic.Fmatch ? m * p.g : p.m * p.g)];
    },
    deriv(x, u, load, p) {
      const m = p.m + (p.payload || 0);
      const dF = p.tau > 1e-4 ? (u - x[2]) / p.tau : 0;
      return [x[1], (x[2] - m * p.g - p.b * x[1] - load) / m, dF];
    },
    // Motor with no lag tracks the command algebraically.
    algebraic(x, u, p) { if (!(p.tau > 1e-4)) x[2] = u; },
    // Hard floor of the canyon: Kestrel rests on it instead of falling through.
    contact(x, p) {
      if (p.ground != null && x[0] < p.ground) { x[0] = p.ground; if (x[1] < 0) x[1] = 0; return true; }
      return false;
    },
    measured: (x) => x[0], velocity: (x) => x[1], delivered: (x) => x[2],
    accel(x, load, p) { const m = p.m + (p.payload || 0); return (x[2] - m * p.g - p.b * x[1] - load) / m; },
    linear(p) {
      const m = p.m + (p.payload || 0), tau = Math.max(p.tau, 1e-3);
      return {
        A: [[0, 1, 0], [0, -p.b / m, 1 / m], [0, 0, -1 / tau]],
        B: [0, 0, 1 / tau], Bd: [0, -1 / m, 0], C: [1, 0, 0],
        assumptions: p.tau > 1e-4
          ? L('نموذج إشارة صغيرة حول التحويم: دفع التحويم يلغي الجاذبية، وحدود الدفع والأرض مهمَلة.', 'Small-signal model about hover: the hover thrust cancels gravity; thrust limits and the ground are ignored.')
          : L('نموذج إشارة صغيرة حول التحويم، وتأخر المحرك فيه 1 ms (نموذج المحرك بلا تأخر).', 'Small-signal model about hover, with the motor lag set to 1 ms (the motor model has no lag).'),
      };
    },
  },

  // The medicine case for chapter 9: heater block (T1) warms the vial case (T2), which leaks heat
  // to the night air. Two lags in series, so a first-order-plus-dead-time fit is an approximation.
  thermal: {
    id: 'thermal',
    label: L('صندوق الدواء المسخَّن', 'Heated medicine case'),
    y: { name: L('حرارة الصندوق', 'case temperature'), unit: '°C' }, u: { name: L('قدرة المسخّن', 'heater power'), unit: 'W' }, load: { unit: 'W' },
    states: ['T1', 'T2'],
    defaults: { C1: 20, C2: 60, R12: 0.4, R2a: 0.5, Ta: -6, uMin: 0, uMax: 60 },
    trim: () => 0, weight: () => 0, mass: () => 0,
    init(p, ic = {}) { const T = ic.y ?? p.Ta; return [ic.T1 ?? T, T]; },
    deriv(x, u, load, p) {
      const q12 = (x[0] - x[1]) / p.R12, qa = (x[1] - p.Ta) / p.R2a;
      return [(u - q12) / p.C1, (q12 - qa - load) / p.C2];
    },
    algebraic() {}, contact: () => false,
    measured: (x) => x[1], velocity: () => 0, delivered: () => NaN, accel: () => 0,
    // Auxiliary output for selector (override) control: the heater-block temperature T1.
    aux: (x) => x[0], auxName: L('حرارة كتلة المسخّن', 'heater block temperature'),
    linear(p) {
      const a = 1 / (p.C1 * p.R12);
      return {
        A: [[-a, a], [1 / (p.C2 * p.R12), -(1 / p.R12 + 1 / p.R2a) / p.C2]],
        B: [1 / p.C1, 0], Bd: [0, -1 / p.C2], C: [0, 1],
        assumptions: L('سريان حرارة خطي. المسخّن لا يبرّد (القدرة ≥ 0)، وهذا القيد مهمَل في النموذج الخطي.', 'Linear heat flow. The heater cannot cool (power ≥ 0); this limit is ignored in the linear model.'),
      };
    },
  },

  // Exam winch: a crate on a cable wound on a drum. Torque command, motor lag, drum inertia.
  winch: {
    id: 'winch',
    label: L('رافعة الجرف', 'Cliff winch'),
    y: { name: L('ارتفاع الصندوق', 'crate height'), unit: 'm' }, u: { name: L('عزم المحرك', 'motor torque'), unit: 'N·m' }, load: { unit: 'N' },
    states: ['y', 'v', 'T'],
    defaults: { m: 4, J: 0.02, r: 0.1, c: 3, tauM: 0.05, g: G, uMin: 0, uMax: 8, mNominal: 4 },
    mass: (p) => p.m + p.J / (p.r * p.r),
    trim: (p) => p.mNominal * p.g * p.r,
    weight: (p) => p.m * p.g * p.r,
    init(p, ic = {}) { return [ic.y ?? 0, ic.v ?? 0, ic.F ?? (ic.Fmatch ? p.m * p.g * p.r : p.mNominal * p.g * p.r)]; },
    deriv(x, u, load, p) {
      const M = p.m + p.J / (p.r * p.r);
      return [x[1], (x[2] / p.r - p.m * p.g - p.c * x[1] - load) / M, (u - x[2]) / p.tauM];
    },
    algebraic() {}, contact: () => false,
    measured: (x) => x[0], velocity: (x) => x[1], delivered: (x) => x[2],
    accel(x, load, p) { const M = p.m + p.J / (p.r * p.r); return (x[2] / p.r - p.m * p.g - p.c * x[1] - load) / M; },
    linear(p) {
      const M = p.m + p.J / (p.r * p.r);
      return {
        A: [[0, 1, 0], [0, -p.c / M, 1 / (p.r * M)], [0, 0, -1 / p.tauM]],
        B: [0, 0, 1 / p.tauM], Bd: [0, -1 / M, 0], C: [1, 0, 0],
        assumptions: L('نموذج إشارة صغيرة حول الصندوق المعلّق: تمدد الحبل وارتخاؤه وحدود العزم مهمَلة.', 'Small-signal model about the hanging crate: cable stretch, slack and torque limits are ignored.'),
      };
    },
  },

  // Generic process for the modelling and design chapters (Åström & Hägglund's test batch):
  //   G(s) = K e^{-sL} / (1 + sT)^n, optionally with an integrator (K e^{-sL} / (s (1 + sT)^n)).
  // The dead time L is the actuator delay (cfg.actuator.delay). The load disturbance enters at the
  // process input, as in the book: the process sees u − l.
  process: {
    id: 'process',
    label: L('عملية صناعية', 'Industrial process'),
    y: { name: L('المخرج', 'output'), unit: '' }, u: { name: L('إشارة التحكم', 'control signal'), unit: '' }, load: { unit: '' },
    states: [],
    defaults: { K: 1, T: 1, n: 1, integ: 0, uMin: -1e6, uMax: 1e6 },
    trim: () => 0, weight: () => 0, mass: () => 0,
    order: (p) => Math.max(1, Math.round(p.n)) + (p.integ ? 1 : 0),
    init(p, ic = {}) {
      const n = Math.max(1, Math.round(p.n)), y0 = ic.y ?? 0;
      // Steady state with constant input u0 = y0/K (no integrator); with an integrator all lags rest at 0.
      const lags = Array.from({ length: n }, () => (p.integ ? 0 : y0));
      return p.integ ? [...lags, y0] : lags;
    },
    deriv(x, u, load, p) {
      const n = Math.max(1, Math.round(p.n)), T = Math.max(p.T, 1e-6);
      const d = new Array(x.length);
      d[0] = (p.K * (u - load) - x[0]) / T;
      for (let i = 1; i < n; i++) d[i] = (x[i - 1] - x[i]) / T;
      if (p.integ) d[n] = x[n - 1];
      return d;
    },
    algebraic() {}, contact: () => false,
    measured: (x) => x[x.length - 1],
    // Auxiliary output for selector (override) control: the first lag, an intermediate variable
    // that responds to u before the measured output does.
    aux: (x) => x[0], auxName: L('المتغير الوسيط', 'intermediate variable'),
    velocity(x, p) { return 0; },
    delivered: () => NaN, accel: () => 0,
    linear(p) {
      const n = Math.max(1, Math.round(p.n)), T = Math.max(p.T, 1e-6), N = n + (p.integ ? 1 : 0);
      const A = Array.from({ length: N }, () => new Array(N).fill(0));
      for (let i = 0; i < n; i++) { A[i][i] = -1 / T; if (i > 0) A[i][i - 1] = 1 / T; }
      if (p.integ) A[n][n - 1] = 1;
      const B = new Array(N).fill(0); B[0] = p.K / T;
      const Bd = B.map((v) => -v);
      const Cm = new Array(N).fill(0); Cm[N - 1] = 1;
      return { A, B, Bd, C: Cm, assumptions: L('نموذج خطي تام: هذه العملية خطية أصلًا، والزمن الميت يُعالَج على حدة.', 'Exact linear model: this process is linear already, and the dead time is handled separately.') };
    },
  },
};

export function plantParams(kind, overrides = {}) {
  return { ...PLANTS[kind].defaults, ...overrides };
}
