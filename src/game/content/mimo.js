// A two-input, two-output process for the interacting-loops chapter (book §7.8), simulated by real
// numerical integration. Every channel g_ij (input j → output i) is a first-order lag with dead time,
//     g_ij(s) = K_ij e^{−s L_ij} / (1 + s T_ij),   (T_ij = 0: a static gain)
// and each output is the sum of its two channels: y_i = g_i1 u_1 + g_i2 u_2. A channel state obeys
// T ẋ + x = K u(t − L); between controller samples u is held, so one sample is the exact solution
//     x[k+1] = a x[k] + (1 − a) K u[k − L/h],   a = e^{−h/T}.
// Two PI controllers close the loops. `pair: 'diag'` lets controller 1 read y1 and drive u1 (and 2 → 2);
// `pair: 'swap'` lets controller 1 read y1 and drive u2, controller 2 read y2 and drive u1. A static
// decoupler D (2×2) maps the controller outputs c to the inputs: u = D c. Each loop can be open
// (`auto: false`), and then its controller output is held at `hold`.

import { mat, poly } from '../../sim/analysis.js';

export const ROSENBROCK = [[{ K: 1, T: 1 }, { K: 2 / 3, T: 1 / 3 }], [{ K: 1, T: 1 }, { K: 1, T: 1 }]];

export const gain0 = (G) => G.map((row) => row.map((c) => c.K));

// Relative gain of the diagonal pairing (book §7.8): λ = g11 g22 / (g11 g22 − g12 g21).
export function lambda(K) { return (K[0][0] * K[1][1]) / (K[0][0] * K[1][1] - K[0][1] * K[1][0]); }
export function rga(K) { const l = lambda(K); return [[l, 1 - l], [1 - l, l]]; }
export function inv2(K) {
  const d = K[0][0] * K[1][1] - K[0][1] * K[1][0];
  return [[K[1][1] / d, -K[0][1] / d], [-K[1][0] / d, K[0][0] / d]];
}
// Static decoupler: D = G(0)⁻¹ diag(g11, g22) for the diagonal pairing, so the loops see a diagonal
// static process with their own gains g11 and g22.
export function staticDecoupler(K) { const H = inv2(K); return [[H[0][0] * K[0][0], H[0][1] * K[1][1]], [H[1][0] * K[0][0], H[1][1] * K[1][1]]]; }

const I2 = [[1, 0], [0, 1]];

// cfg: { G, h, duration, pair, D, loops: [{ Kp, Ki, auto, hold, b }, …], r: [[{t, r}], [{t, r}]],
//        u0: [u1, u2] (open-loop input steps: [[{t, u}], …] while a loop is open), limit }
export function simulate(cfg) {
  const G = cfg.G, h = cfg.h ?? 0.01, dur = cfg.duration ?? 10, pair = cfg.pair ?? 'diag';
  const D = cfg.D ?? I2;
  const loops = [0, 1].map((i) => ({ Kp: 0, Ki: 0, auto: true, hold: 0, b: 1, ...(cfg.loops?.[i] || {}) }));
  const x = [[0, 0], [0, 0]];
  const a = G.map((row) => row.map((c) => (c.T > 0 ? Math.exp(-h / c.T) : 0)));
  const lagN = G.map((row) => row.map((c) => Math.round((c.L || 0) / h)));
  const hist = [[], []];                    // past inputs u_j, newest last
  const I = [0, 0];
  const steps = (list, t, v0) => { let v = v0; for (const s of list || []) if (t >= s.t - 1e-9) v = s.v; return v; };
  const limit = cfg.limit ?? 1e6;
  const log = [];
  const n = Math.round(dur / h);
  // Controller i reads output i; it drives input i (diag) or the other input (swap).
  const drives = pair === 'swap' ? [1, 0] : [0, 1];
  for (let k = 0; k <= n; k++) {
    const t = k * h;
    const y = [x[0][0] + x[0][1], x[1][0] + x[1][1]];
    const r = [steps(cfg.r?.[0], t, 0), steps(cfg.r?.[1], t, 0)];
    const c = [0, 0];
    for (let i = 0; i < 2; i++) {
      const L = loops[i];
      if (L.auto) { const e = r[i] - y[i]; c[i] = L.Kp * (L.b * r[i] - y[i]) + I[i]; I[i] += h * L.Ki * e; }
      else c[i] = steps(L.steps, t, L.hold);
    }
    // controller outputs → inputs: route by pairing, then the decoupler
    const cIn = [0, 0]; cIn[drives[0]] = c[0]; cIn[drives[1]] = c[1];
    const u = [D[0][0] * cIn[0] + D[0][1] * cIn[1], D[1][0] * cIn[0] + D[1][1] * cIn[1]];
    log.push({ t, y1: y[0], y2: y[1], u1: u[0], u2: u[1], r1: r[0], r2: r[1] });
    if (!(Math.abs(y[0]) < limit && Math.abs(y[1]) < limit)) { log.at(-1).diverged = true; break; }
    for (let j = 0; j < 2; j++) hist[j].push(u[j]);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const lag = lagN[i][j];
      const uj = hist[j].length > lag ? hist[j][hist[j].length - 1 - lag] : 0;
      x[i][j] = a[i][j] * x[i][j] + (1 - a[i][j]) * G[i][j].K * uj;
    }
    const keep = Math.max(...lagN.flat()) + 2;
    for (let j = 0; j < 2; j++) if (hist[j].length > keep) hist[j].splice(0, hist[j].length - keep);
  }
  return { cfg, log, diverged: !!log.at(-1).diverged };
}

// Closed-loop poles of the continuous system (channels without dead time), both loops PI, for the
// tests and the reveal texts. States: x11, x12, x21, x22, I1, I2.
export function closedLoopPoles({ G, pair = 'diag', D = I2, loops }) {
  const drives = pair === 'swap' ? [1, 0] : [0, 1];
  // u = D · route(c), c_i = −Kp_i y_i + I_i (r = 0)
  const route = [[0, 0], [0, 0]]; route[drives[0]][0] = 1; route[drives[1]][1] = 1;
  const M = [[D[0][0] * route[0][0] + D[0][1] * route[1][0], D[0][0] * route[0][1] + D[0][1] * route[1][1]],
    [D[1][0] * route[0][0] + D[1][1] * route[1][0], D[1][0] * route[0][1] + D[1][1] * route[1][1]]];   // u = M c
  const A = Array.from({ length: 6 }, () => new Array(6).fill(0));
  const yRow = [[1, 1, 0, 0], [0, 0, 1, 1]];   // y_i from x (x11, x12, x21, x22)
  const idx = (i, j) => i * 2 + j;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const g = G[i][j], r = idx(i, j);
    if (!(g.T > 0)) throw new Error('closedLoopPoles needs lags on every channel');
    A[r][r] += -1 / g.T;
    // + K/T · u_j,  u_j = Σ_m M[j][m] c_m,  c_m = −Kp_m y_m + I_m
    for (let m = 0; m < 2; m++) {
      const f = (g.K / g.T) * M[j][m];
      for (let s = 0; s < 4; s++) A[r][s] += -f * loops[m].Kp * yRow[m][s];
      A[r][4 + m] += f;
    }
  }
  for (let m = 0; m < 2; m++) for (let s = 0; s < 4; s++) A[4 + m][s] = -loops[m].Ki * yRow[m][s];
  return poly.roots(mat.charpoly(A));
}
export const maxRe = (roots) => Math.max(...roots.map((z) => z[0]));
