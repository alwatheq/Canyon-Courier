// Linear analysis computed from the implemented feedback path: transfer functions, poles, Bode
// data, margins, sensitivity, exact zero-order-hold discretisation and critical gains.
// Polynomials are arrays of coefficients in ASCENDING powers: [a0, a1, a2] = a0 + a1·s + a2·s².

import { PLANTS, plantParams } from './plants.js';

// ---- complex ---------------------------------------------------------------------------------
export const C = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
  mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
  div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; },
  abs: (a) => Math.hypot(a[0], a[1]),
  arg: (a) => Math.atan2(a[1], a[0]),
  exp: (a) => { const m = Math.exp(a[0]); return [m * Math.cos(a[1]), m * Math.sin(a[1])]; },
};

// ---- polynomials -----------------------------------------------------------------------------
export const poly = {
  trim(p) { const q = p.slice(); while (q.length > 1 && Math.abs(q.at(-1)) < 1e-14) q.pop(); return q; },
  add(a, b) { const n = Math.max(a.length, b.length), o = []; for (let i = 0; i < n; i++) o.push((a[i] || 0) + (b[i] || 0)); return poly.trim(o); },
  scale(a, s) { return a.map((x) => x * s); },
  mul(a, b) { const o = new Array(a.length + b.length - 1).fill(0); a.forEach((x, i) => b.forEach((y, j) => { o[i + j] += x * y; })); return o; },
  shift(a, n) { return [...new Array(n).fill(0), ...a]; },
  eval(p, z) { let acc = [0, 0]; for (let i = p.length - 1; i >= 0; i--) acc = C.add(C.mul(acc, z), [p[i], 0]); return acc; },
  evalReal(p, x) { let acc = 0; for (let i = p.length - 1; i >= 0; i--) acc = acc * x + p[i]; return acc; },
  // Aberth–Ehrlich simultaneous root finder.
  roots(pIn) {
    const p = poly.trim(pIn);
    const n = p.length - 1;
    if (n < 1) return [];
    let lead = p[n];
    const a = p.map((x) => x / lead);
    // strip zero roots exactly
    let z0 = 0; while (z0 < n && Math.abs(a[z0]) < 1e-300) z0++;
    if (z0) { const r = poly.roots(a.slice(z0)); return [...new Array(z0).fill([0, 0]), ...r]; }
    const dp = a.slice(1).map((x, i) => x * (i + 1));
    const R = 1 + Math.max(...a.slice(0, n).map(Math.abs));
    let z = Array.from({ length: n }, (_, i) => C.mul([Math.min(R, 2) * 0.9 + 0.1, 0], C.exp([0, (2 * Math.PI * i) / n + 0.4])));
    for (let it = 0; it < 500; it++) {
      let maxStep = 0;
      const next = z.map((zi, i) => {
        const ratio = C.div(poly.eval(a, zi), poly.eval(dp, zi));
        let s = [0, 0];
        z.forEach((zj, j) => { if (j !== i) { const d = C.sub(zi, zj); if (C.abs(d) > 1e-300) s = C.add(s, C.div([1, 0], d)); } });
        const w = C.div(ratio, C.sub([1, 0], C.mul(ratio, s)));
        if (!Number.isFinite(w[0]) || !Number.isFinite(w[1])) return zi;
        maxStep = Math.max(maxStep, C.abs(w) / (1 + C.abs(zi)));
        return C.sub(zi, w);
      });
      z = next;
      if (maxStep < 1e-14) break;
    }
    return z.map((r) => [r[0], Math.abs(r[1]) < 1e-9 * (1 + Math.abs(r[0])) ? 0 : r[1]]);
  },
};

// ---- small dense matrices --------------------------------------------------------------------
const mat = {
  eye: (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))),
  mul: (A, B) => A.map((row) => B[0].map((_, j) => row.reduce((s, a, k) => s + a * B[k][j], 0))),
  add: (A, B) => A.map((r, i) => r.map((v, j) => v + B[i][j])),
  scale: (A, s) => A.map((r) => r.map((v) => v * s)),
  norm1: (A) => Math.max(...A[0].map((_, j) => A.reduce((s, r) => s + Math.abs(r[j]), 0))),
  // Scaling and squaring with a Taylor series: plenty for these well-conditioned 3–5 state models.
  expm(A) {
    const n = A.length, nrm = mat.norm1(A);
    const sq = Math.max(0, Math.ceil(Math.log2(Math.max(nrm, 1e-16))) + 4);
    const As = mat.scale(A, 1 / 2 ** sq);
    let E = mat.eye(n), term = mat.eye(n);
    for (let k = 1; k < 30; k++) { term = mat.scale(mat.mul(term, As), 1 / k); E = mat.add(E, term); }
    for (let i = 0; i < sq; i++) E = mat.mul(E, E);
    return E;
  },
  // Faddeev–LeVerrier characteristic polynomial (ascending): det(zI − A).
  charpoly(A) {
    const n = A.length; let M = mat.eye(n); const c = new Array(n + 1).fill(0); c[n] = 1;
    let AM = null;
    for (let k = 1; k <= n; k++) {
      AM = mat.mul(A, M);
      const tr = AM.reduce((s, r, i) => s + r[i], 0);
      c[n - k] = -tr / k;
      M = mat.add(AM, mat.scale(mat.eye(n), c[n - k]));
    }
    const big = Math.max(...c.map(Math.abs));
    return c.map((v) => (Math.abs(v) < 1e-12 * big ? 0 : v));
  },
};
export { mat };

// ---- transfer functions ----------------------------------------------------------------------
// Continuous plant from its linear state-space model: G(s) = C (sI − A)⁻¹ B, Gd for the load.
export function plantTF(kind, pIn = {}) {
  const p = plantParams(kind, pIn);
  const { A, B, Bd, C: Cr, assumptions } = PLANTS[kind].linear(p);
  const den = mat.charpoly(A);
  const tf = (Bv) => {
    // det(sI − A + B C) − det(sI − A) = C adj(sI − A) B for single-input single-output.
    const ABC = A.map((row, i) => row.map((v, j) => v - Bv[i] * Cr[j]));
    return { num: poly.trim(poly.add(mat.charpoly(ABC), poly.scale(den, -1))), den };
  };
  return { G: tf(B), Gd: tf(Bd), assumptions, A, B, Bd, C: Cr };
}

// Drone G(s) = 1 / [(τs+1)(ms² + bs)], written out explicitly for the derivation screens.
export function droneTF({ m = 1, b = 1.2, tau = 0.08 } = {}) {
  return { num: [1], den: poly.mul([1, tau], [0, b, m]) };
}

// Controller acting on the measurement, as it is implemented: C_y(s) = Kp + Ki/s + Kd·s/(Tf·s + 1).
// The implemented filter is the backward-Euler discretisation of s/(Tf s + 1).
export function controllerTF({ Kp = 0, Ki = 0, Kd = 0, Tf = 0.04, useP = true, useI = true, useD = true } = {}) {
  const kp = useP ? Kp : 0, ki = useI ? Ki : 0, kd = useD ? Kd : 0;
  // Only keep the factors that are really there, so no artificial pole/zero cancels at s = 0.
  const sF = ki ? [0, 1] : [1], fF = kd ? [1, Tf] : [1];
  const den = poly.mul(sF, fF);
  let num = poly.scale(den, kp);
  if (ki) num = poly.add(num, poly.scale(fF, ki));
  if (kd) num = poly.add(num, poly.scale(poly.mul(sF, [0, 1]), kd));
  return { num: poly.trim(num), den: poly.trim(den) };
}

export const tf = {
  mul: (a, b) => ({ num: poly.mul(a.num, b.num), den: poly.mul(a.den, b.den) }),
  evalS(t, w) { const s = [0, w]; return C.div(poly.eval(t.num, s), poly.eval(t.den, s)); },
};

// Padé (1,1) for e^{−θs}: (1 − θs/2)/(1 + θs/2). Labelled as an approximation wherever shown.
export const pade1 = (theta) => ({ num: [1, -theta / 2], den: [1, theta / 2] });

// Closed-loop characteristic polynomial 1 + L = 0 for L = Cy·G (optionally with a Padé delay).
export function closedLoopPoly(G, Cy, delay = 0) {
  let L = tf.mul(Cy, G);
  if (delay > 0) L = tf.mul(L, pade1(delay));
  return poly.add(L.den, L.num);
}
export function continuousPoles(kind, params, ctrl, delay = 0) {
  const { G } = plantTF(kind, params);
  return poly.roots(closedLoopPoly(G, controllerTF(ctrl), delay));
}

// Frequency response of the implemented loop. Delay is exact here (e^{−jωθ}).
// With `sampled`, the loop uses the exact ZOH plant and the implemented discrete controller,
// L(e^{jωh}); the continuous load path Gd(jω) is kept, so Yd = Gd·S is the hybrid prediction.
const zCache = new Map();
function zModels(kind, params, ctrl) {
  const key = JSON.stringify([kind, params, ctrl.h]);
  if (!zCache.has(key)) { if (zCache.size > 200) zCache.clear(); zCache.set(key, plantTFz(kind, params, ctrl.h)); }
  return zCache.get(key);
}
export function loopAt(kind, params, ctrl, w, delay = 0, { sampled = false } = {}) {
  const { G, Gd } = plantTF(kind, params);
  const gd = tf.evalS(Gd, w);
  const kp = ctrl.useP === false ? 0 : ctrl.Kp, ki = ctrl.useI === false ? 0 : ctrl.Ki;
  let g, c, cr, L, dl;
  if (sampled) {
    const h = ctrl.h ?? 0.01, z = C.exp([0, w * h]);
    const Gz = zModels(kind, params, ctrl), Cz = controllerTFz({ ...ctrl, h });
    g = C.div(poly.eval(Gz.num, z), poly.eval(Gz.den, z));
    c = C.div(poly.eval(Cz.num, z), poly.eval(Cz.den, z));
    cr = C.add([(ctrl.bw ?? 1) * kp, 0], ki ? C.div([h * ki, 0], C.sub(z, [1, 0])) : [0, 0]);
    dl = C.exp([0, -w * Math.round(delay / h) * h]);
    L = C.mul(C.mul(c, g), dl);
  } else {
    g = tf.evalS(G, w); c = tf.evalS(controllerTF(ctrl), w);
    cr = C.add([(ctrl.bw ?? 1) * kp, 0], ki ? C.div([ki, 0], [0, w]) : [0, 0]);
    dl = C.exp([0, -w * delay]);
    L = C.mul(C.mul(c, g), dl);
  }
  const onePlusL = C.add([1, 0], L);
  const S = C.div([1, 0], onePlusL), T = C.div(L, onePlusL);
  // Reference path with derivative on measurement and setpoint weight bw: Y/R = G·(bw·Kp + Ki/s)·S
  const Yr = C.mul(C.mul(C.mul(cr, g), dl), S);
  // Load disturbance enters at the plant force input (after the motor lag): Y/Ld = Gd·S
  const Yd = C.mul(gd, S);
  return { L, S, T, Yr, Yd, G: g, Cy: c };
}

export function bode(kind, params, ctrl, { wMin = 0.05, wMax = 300, n = 240, delay = 0, sampled = false } = {}) {
  const pts = [];
  let unwrap = 0, prev = null;
  for (let i = 0; i < n; i++) {
    const w = wMin * (wMax / wMin) ** (i / (n - 1));
    if (sampled && w >= Math.PI / (ctrl.h ?? 0.01)) break;
    const r = loopAt(kind, params, ctrl, w, delay, { sampled });
    let ph = C.arg(r.L) * 180 / Math.PI;
    if (prev !== null) { while (ph + unwrap - prev > 180) unwrap -= 360; while (ph + unwrap - prev < -180) unwrap += 360; }
    ph += unwrap; prev = ph;
    pts.push({ w, magL: C.abs(r.L), phL: ph, magS: C.abs(r.S), magT: C.abs(r.T), magYd: C.abs(r.Yd), magYr: C.abs(r.Yr) });
  }
  // Anchor the unwrapped phase at the low-frequency end: a loop with up to two integrators starts
  // between about −270° and +60°. atan2 alone can report −184° as +176°, which shifts every margin.
  if (pts.length) { let sh = 0; while (pts[0].phL + sh > 60) sh -= 360; while (pts[0].phL + sh <= -300) sh += 360; if (sh) for (const q of pts) q.phL += sh; }
  return pts;
}

// Gain and phase margins of L(jω), found by bisection on a log grid.
export function margins(kind, params, ctrl, delay = 0, { sampled = false } = {}) {
  const pts = bode(kind, params, ctrl, { wMin: 0.01, wMax: 2000, n: 1200, delay, sampled });
  let wc = null, pm = null, w180 = null, gm = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (wc === null && a.magL >= 1 && b.magL < 1) {
      const f = Math.log(a.magL) / (Math.log(a.magL) - Math.log(b.magL));
      wc = a.w * (b.w / a.w) ** f; pm = 180 + (a.phL + f * (b.phL - a.phL));
    }
    // phase crossing −180° − n·360° going downward
    if (w180 === null && b.phL < a.phL) {
      const n = Math.ceil((-180 - a.phL) / 360 - 1e-12);
      const target = -180 - 360 * Math.max(0, n) ;
      const lvl = a.phL >= target && b.phL < target ? target : null;
      if (lvl !== null) {
        const f = (a.phL - lvl) / (a.phL - b.phL);
        w180 = a.w * (b.w / a.w) ** f;
        const mag = Math.exp(Math.log(a.magL) + f * (Math.log(b.magL) - Math.log(a.magL)));
        gm = 1 / mag;
      }
    }
  }
  let Ms = 0, wMs = null, wb = null;
  for (const p of pts) { if (p.magS > Ms) { Ms = p.magS; wMs = p.w; } }
  for (const p of pts) if (wb === null && p.magT < Math.SQRT1_2 && p.w > (wc ?? 0) * 0.1) wb = p.w;
  return { wc, pm, w180, gm, gmDb: gm ? 20 * Math.log10(gm) : null, Ms, wMs, wb };
}

// ---- sampled-data analysis -------------------------------------------------------------------
// Exact zero-order-hold discretisation of the plant (Ad, Bd) at period h.
export function zoh(A, B, h) {
  const n = A.length;
  const M = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i < n ? (j < n ? A[i][j] : B[i]) : 0)));
  const E = mat.expm(mat.scale(M, h));
  return { Ad: E.slice(0, n).map((r) => r.slice(0, n)), Bd: E.slice(0, n).map((r) => r[n]) };
}

// Discrete plant transfer function G(z) from the ZOH model.
export function plantTFz(kind, params, h) {
  const { A, B, C: Cr } = plantTF(kind, params);
  const { Ad, Bd } = zoh(A, B, h);
  const den = mat.charpoly(Ad);
  const ABC = Ad.map((row, i) => row.map((v, j) => v - Bd[i] * Cr[j]));
  return { num: poly.trim(poly.add(mat.charpoly(ABC), poly.scale(den, -1))), den, Ad, Bd };
}

// The implemented discrete controller on the measurement, in z:
//   P: Kp      I: h·Ki/(z − 1)      D: Kd·(z − 1)/((Tf + h)·z − Tf)
export function controllerTFz({ Kp = 0, Ki = 0, Kd = 0, Tf = 0.04, h = 0.01, useP = true, useI = true, useD = true } = {}) {
  const kp = useP ? Kp : 0, ki = useI ? Ki : 0, kd = useD ? Kd : 0;
  const zm1 = ki ? [-1, 1] : [1], filt = kd ? [-Tf, Tf + h] : [1];
  const den = poly.mul(zm1, filt);
  let num = poly.scale(den, kp);
  if (ki) num = poly.add(num, poly.scale(filt, h * ki));
  if (kd) num = poly.add(num, poly.scale(poly.mul(zm1, [-1, 1]), kd));
  return { num: poly.trim(num), den };
}

// Closed-loop discrete poles including an integer number of samples of transport delay.
export function discretePoles(kind, params, ctrl, delay = 0) {
  const h = ctrl.h ?? 0.01;
  const G = plantTFz(kind, params, h), Cz = controllerTFz({ ...ctrl, h });
  const d = Math.round(delay / h);
  const ch = poly.add(poly.shift(poly.mul(G.den, Cz.den), d), poly.mul(G.num, Cz.num));
  return poly.roots(ch);
}
export const spectralRadius = (zs) => Math.max(...zs.map(C.abs));
export const maxReal = (ss) => Math.max(...ss.map((s) => s[0]));

// Critical proportional gain (others fixed) by bisection on the pole locations.
export function criticalKp(kind, params, ctrl, { discrete = false, delay = 0, hi = 200 } = {}) {
  const unstable = (kp) => {
    const c = { ...ctrl, Kp: kp };
    return discrete ? spectralRadius(discretePoles(kind, params, c, delay)) >= 1 : maxReal(continuousPoles(kind, params, c, discrete ? 0 : delay)) >= 0;
  };
  let lo = 1e-6; let up = hi;
  if (!unstable(up)) return Infinity;
  if (unstable(lo)) return 0;
  for (let i = 0; i < 60; i++) { const mid = (lo + up) / 2; if (unstable(mid)) up = mid; else lo = mid; }
  return (lo + up) / 2;
}

// Routh–Hurwitz bound for the drone under P control (the derivation shown in chapter 10).
export function droneRouthKp({ m = 1, b = 1.2, tau = 0.08 } = {}) { return (b * (m + tau * b)) / (tau * m); }

// ---- identification and tuning rules ---------------------------------------------------------
// Two-point (Smith) FOPDT fit from an open-loop step: K = Δy/Δu, τ = 1.5(t63 − t28), θ = t63 − τ.
export function fitFOPDT(log, { tStep, du, key = 'y', window = 10 } = {}) {
  const before = log.filter((p) => p.t < tStep && p.t >= tStep - window);
  const y0 = before.length ? before.reduce((s, p) => s + p[key], 0) / before.length : log[0][key];
  const end = log.at(-1).t;
  const tail = log.filter((p) => p.t >= end - window);
  const yInf = tail.reduce((s, p) => s + p[key], 0) / tail.length;
  const dy = yInf - y0;
  const tAt = (frac) => {
    const lvl = y0 + frac * dy;
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1], b = log[i];
      if (b.t < tStep) continue;
      if ((a[key] - lvl) * Math.sign(dy) < 0 && (b[key] - lvl) * Math.sign(dy) >= 0) return a.t + (lvl - a[key]) / (b[key] - a[key]) * (b.t - a.t);
    }
    return null;
  };
  const t28 = tAt(0.283), t63 = tAt(0.632);
  if (t28 === null || t63 === null) return null;
  const tau = 1.5 * (t63 - t28);
  const theta = Math.max(0, t63 - tStep - tau);
  return { K: dy / du, tau, theta, y0, yInf, t28, t63 };
}

// SIMC PI rule (Skogestad 2003) for a FOPDT model, in the ISA/standard form, then converted to
// this game's parallel form: Kp = Kc, Ki = Kc/τI.
export function simcPI({ K, tau, theta }, tauC = null) {
  const tc = tauC ?? Math.max(theta, 1e-6);
  const Kc = tau / (K * (tc + theta));
  const tauI = Math.min(tau, 4 * (tc + theta));
  return { Kc, tauI, tauC: tc, Kp: Kc, Ki: Kc / tauI };
}
