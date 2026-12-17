// Plant models. Each one is a small set of ODEs in SI units plus its linearisation about the
// operating point, so the time-domain flight and the frequency-domain plots come from the same
// numbers. `load` is always an external effort that opposes the controlled variable
// (a downward force on the drone, heat lost by the medicine case, a snag on the winch line).

const G = 9.81;

export const PLANTS = {
  // Kestrel: m·y'' = F − m·g − b·y' − L,  τ·F' = u − F.  (The brief's reference model.)
  drone: {
    id: 'drone',
    label: 'Kestrel courier drone',
    y: { name: 'height', unit: 'm' }, u: { name: 'thrust', unit: 'N' }, load: { unit: 'N' },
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
          ? 'Small-signal model about hover. Gravity is cancelled by the hover bias; thrust limits and the floor are ignored.'
          : 'Small-signal model about hover with motor lag set to 1 ms (the motor model has no lag).',
      };
    },
  },

  // The medicine case for chapter 9: heater block (T1) warms the vial case (T2), which leaks heat
  // to the night air. Two lags in series, so a first-order-plus-dead-time fit is an approximation.
  thermal: {
    id: 'thermal',
    label: 'Heated medicine case',
    y: { name: 'case temperature', unit: '°C' }, u: { name: 'heater power', unit: 'W' }, load: { unit: 'W' },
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
    linear(p) {
      const a = 1 / (p.C1 * p.R12);
      return {
        A: [[-a, a], [1 / (p.C2 * p.R12), -(1 / p.R12 + 1 / p.R2a) / p.C2]],
        B: [1 / p.C1, 0], Bd: [0, -1 / p.C2], C: [0, 1],
        assumptions: 'Linear heat flow; the heater cannot cool (power ≥ 0) — ignored in the linear model.',
      };
    },
  },

  // Exam winch: a crate on a cable wound on a drum. Torque command, motor lag, drum inertia.
  winch: {
    id: 'winch',
    label: 'Cliff winch',
    y: { name: 'crate height', unit: 'm' }, u: { name: 'motor torque', unit: 'N·m' }, load: { unit: 'N' },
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
        assumptions: 'Small-signal model about the held crate; cable stretch, slack and torque limits ignored.',
      };
    },
  },
};

export function plantParams(kind, overrides = {}) {
  return { ...PLANTS[kind].defaults, ...overrides };
}
