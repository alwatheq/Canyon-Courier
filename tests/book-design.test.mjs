// Book numbers of the design part (Ziegler–Nichols, λ-tuning, κ–τ tables) reproduced by the simulator
// and the analysis code. Every number the three chapters quote from Åström & Hägglund (1995) is
// checked here against the digest's regression cases (R1–R22) and worked examples.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOK_DESIGN, RULES, procCfg, stepCfg, stdCfg, ultimate, msOf, loopValue, stepFeatures, sustain,
  grade, decayRatio, modelData, ruleTable,
} from '../src/game/content/book-design.js';
import { flyNow, M } from '../src/game/content/common.js';
import { C } from '../src/sim/analysis.js';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got}, want ${want} ± ${tol}`);
const rel = (got, want, r, what) => near(got, want, Math.abs(want) * r, what);
const P3 = { n: 3 }, FOTD = { L: 1 }, SLOW = { L: 1, T: 10 }, P5 = { n: 3, L: 5 }, PK = { K: 1, T: 2, n: 2, L: 1 };
const ctrlOf = (std) => RULES.toCtrl(std);
const loadIE = (p, std, dur = 60) => M.signedArea(flyNow(stdCfg(p, std, { tSp: null, tL: 1, dur })).log, 1).net;

test('chapter structure: ids, order, mission prefixes, four mastery records each', () => {
  assert.deepEqual(BOOK_DESIGN.map((c) => c.id), ['zn', 'lambda', 'kappa']);
  const prefix = { zn: 'zn-', lambda: 'la-', kappa: 'ka-' };
  const seen = new Set();
  for (const ch of BOOK_DESIGN) {
    assert.ok(ch.missions.length >= 3 && ch.missions.length <= 5, `${ch.id}: 3–5 missions`);
    const recs = new Set();
    for (const m of ch.missions) {
      assert.ok(m.id.startsWith(prefix[ch.id]), m.id);
      assert.ok(!seen.has(m.id)); seen.add(m.id);
      assert.ok(m.explain?.show && Array.isArray(m.explain.derive) && m.explain.derive.length, `${m.id}: explain`);
      for (const b of m.beats) {
        if (b.kind === 'predict') recs.add('prediction');
        if (b.spec?.record) recs.add(b.spec.record);
        if (b.kind === 'numeric' && !b.spec.record) recs.add('explanation');
        if (b.spec?.record === 'transfer') assert.ok(m.vars, `${m.id}: a transfer fly needs randomized vars`);
      }
    }
    for (const r of ['prediction', 'control', 'explanation', 'transfer']) assert.ok(recs.has(r), `${ch.id}: no ${r} record`);
  }
});

// ---- Ziegler–Nichols (§4.2–4.3) ------------------------------------------------------------------
test('R1: steepest tangent of 1/(s+1)^3 gives L = 0.806, a = 0.218 (Ex. 4.1)', () => {
  const f = stepFeatures(flyNow(stepCfg(P3, 14)).log);
  near(f.L, 0.806, 0.01, 'L'); near(f.a, 0.218, 0.004, 'a');
  // the analytic tangent quoted in the derive tab: inflection at t = 2, slope 2e^{-2}, y = 1 − 5e^{-2}
  near(2 * Math.exp(-2), 0.271, 0.0005, 'slope'); near(1 - 5 * Math.exp(-2), 0.323, 0.0005, 'y');
  near(2 - (1 - 5 * Math.exp(-2)) / (2 * Math.exp(-2)), 0.806, 0.001, 'analytic L');
});

test('Ex. 4.1: ZN step PID 5.50/1.61/0.403; Ms 2.78, IE 0.293, decay ≈ 1/4, overshoot ≈ 2/3', () => {
  const f = stepFeatures(flyNow(stepCfg(P3, 14)).log), z = RULES.znStep(f.a, f.L);
  rel(z.K, 5.50, 0.01, 'K'); rel(z.Ti, 1.61, 0.01, 'Ti'); rel(z.Td, 0.403, 0.01, 'Td');
  const g = grade(flyNow(stdCfg(P3, z, { tL: 30, dur: 60 })), P3, 30);
  near(g.Ms, 2.78, 0.03, 'Ms'); near(g.ie, 0.293, 0.01, 'IE'); near(g.d, 0.25, 0.04, 'decay'); near(g.os, 66, 3, 'overshoot');
});

test('IE = Ti/K on the flights of zn-specs (Table 4.10 rows and Ex. 4.3 frequency PI)', () => {
  for (const std of [{ K: 0.48, Ti: 1.53 }, { K: 1.09, Ti: 1.6 }, { K: 3.2, Ti: 2.9 }]) rel(loadIE(P3, std), std.Ti / std.K, 0.01, `IE ${std.K}/${std.Ti}`);
  // R7: the Table 4.10 rows behind SPEC_A / SPEC_B have Ms 1.4 and 2.0
  near(msOf(P3, ctrlOf({ K: 0.48, Ti: 1.53 })), 1.4, 0.01, 'Ms row 1.4');
  near(msOf(P3, ctrlOf({ K: 1.09, Ti: 1.6 })), 2.0, 0.01, 'Ms row 2.0');
  // the IAE/IE contrast of the frequency PI (IAE clearly larger)
  const run = flyNow(stdCfg(P3, { K: 3.2, Ti: 2.9 }, { tSp: null, tL: 1, dur: 50 }));
  assert.ok(M.iae(run.log, 1) / M.signedArea(run.log, 1).net > 1.3);
});

test('Ms geometry: gain margin ≥ Ms/(Ms−1) → 2 at Ms = 2, 3.5 at Ms = 1.4; quarter decay ζ = 0.215 → o 50 %, Ms 2.6 (R20)', () => {
  near(2 / (2 - 1), 2, 1e-12, 'Am(2)'); near(1.4 / 0.4, 3.5, 1e-12, 'Am(1.4)');
  near(RULES.decayOfZeta(0.215), 0.25, 0.005, 'd'); near(RULES.overshootOfZeta(0.215), 0.50, 0.005, 'o');
  near(RULES.msOfZeta(0.215), 2.6, 0.05, 'Ms quarter decay');
  near(RULES.msOfZeta(0.3), 2.0, 0.01, 'ζ 0.3'); near(RULES.msOfZeta(0.5), 1.47, 0.01, 'ζ 0.5'); near(RULES.msOfZeta(0.7), 1.28, 0.01, 'ζ 0.7');
});

test('R2/R9/R10: ultimate points (Ku, Tu) of the book processes', () => {
  const u = ultimate(P3); near(u.Ku, 8, 1e-6, 'Ku'); near(u.Tu, 3.628, 0.001, 'Tu');
  const u8 = ultimate({ n: 8 }); near(u8.Ku, 1.884, 0.002, 'Ku8'); near(u8.Tu, 15.17, 0.01, 'Tu8');
  const z8 = RULES.znFreq(u8.Ku, u8.Tu); rel(z8.K, 1.13, 0.01, 'K8'); rel(z8.Ti, 7.58, 0.01, 'Ti8'); rel(z8.Td, 1.90, 0.01, 'Td8');
  const u5 = ultimate(P5); near(u5.Ku, 1.25, 0.005, 'Ku5'); near(u5.Tu, 15.7, 0.02, 'Tu5'); near(RULES.kappa(u5.Ku, 1), 0.80, 0.005, 'κ5');
  const z5 = RULES.znFreq(u5.Ku, u5.Tu); near(z5.K, 0.75, 0.005, 'K5'); near(z5.Ti, 7.9, 0.05, 'Ti5'); near(z5.Td, 2.0, 0.05, 'Td5');
  near(msOf(P5, ctrlOf(z5)), 3.0, 0.05, 'Ms5');
});

test('the sampled ultimate-gain hunt lands just below Ku = 8 (≈ 7.8): ratio crosses 1 between 7.7 and 7.9', () => {
  const ratio = (K) => sustain(flyNow(procCfg(P3, { Kp: K, Ki: 0, Kd: 0 }, { dur: 40 })).log, 2).ratio;
  assert.ok(ratio(7.7) < 1 && ratio(7.9) > 1);
  assert.ok(ratio(7.5) >= 0.95 && ratio(8.0) <= 1.05, 'the 0.95–1.05 window holds the grid values 7.5 and 8.0');
});

test('Ex. 4.2: ZN frequency PID 4.8/1.81/(0.45; book prints 0.44), Ms 2.20, point −0.6−0.28i, Ms ≥ 2.05', () => {
  const u = ultimate(P3), z = RULES.znFreq(u.Ku, u.Tu);
  near(z.K, 4.8, 1e-9, 'K'); near(z.Ti, 1.81, 0.005, 'Ti'); near(z.Td, 0.4535, 0.001, 'Td'); assert.ok(Math.abs(z.Td - 0.44) > 0.01, 'book Td 0.44 is a slip');
  const g = grade(flyNow(stdCfg(P3, z, { tL: 30, dur: 60 })), P3, 30);
  near(msOf(P3, ctrlOf(z)), 2.13, 0.01, 'Ms (the digest 2.20 used the printed Td 0.44)');
  near(msOf(P3, ctrlOf({ ...z, Td: 0.44 })), 2.20, 0.01, 'Ms with the printed Td'); near(g.os, 54, 2, 'overshoot'); near(g.d, 0.15, 0.03, 'decay');
  const Lp = loopValue(P3, ctrlOf(z), u.wu); near(Lp[0], -0.6, 0.001, 'Re'); near(Lp[1], -0.280, 0.002, 'Im');
  const d = C.abs(C.add([1, 0], Lp)); near(d, 0.488, 0.002, '|1+L|'); near(1 / d, 2.05, 0.01, 'Ms bound');
  const zpi = RULES.znFreq(u.Ku, u.Tu, 'PI'), Lq = loopValue(P3, ctrlOf(zpi), u.wu);
  near(Lq[0], -0.4, 0.001, 'PI Re'); near(Lq[1], 0.080, 0.001, 'PI Im'); near(1 / C.abs(C.add([1, 0], Lq)), 1.65, 0.01, 'PI bound');
  // the same bound holds for a different process (the point is process independent)
  const u8 = ultimate({ n: 8 }); assert.ok(msOf({ n: 8 }, ctrlOf(RULES.znFreq(u8.Ku, u8.Tu))) >= 2.05);
});

test('R5: ZN PI on 1/(s+1)^3 — step 4.13/2.42 (Ms ≈ 12), frequency 3.2/2.90 (Ms 4.0)', () => {
  const f = stepFeatures(flyNow(stepCfg(P3, 14)).log), s = RULES.znStep(f.a, f.L, 'PI'), u = ultimate(P3), q = RULES.znFreq(u.Ku, u.Tu, 'PI');
  rel(s.K, 4.13, 0.01, 'K step'); rel(s.Ti, 2.42, 0.01, 'Ti step'); near(q.K, 3.2, 1e-9, 'K freq'); near(q.Ti, 2.90, 0.01, 'Ti freq');
  near(msOf(P3, ctrlOf(q)), 4.0, 0.05, 'Ms freq'); near(msOf(P3, ctrlOf(s)), 12, 1, 'Ms step');
});

test('ZN step PID on FOTD processes with 0.3 ≤ L/T ≤ 1 always has Ms > 2 (zn-transfer)', () => {
  for (const r of [0.3, 0.5, 0.7, 1]) {
    const p = { K: 1, T: 2, L: 2 * r }, z = RULES.znStep(r, p.L);
    assert.ok(msOf(p, ctrlOf(z)) > 2.7, `L/T ${r}`);
  }
});

// ---- λ-tuning and cancellation (§4.5) --------------------------------------------------------------
test('λ-tuning PI: K = T/(Kp(L+λT)), Ti = T; IE = Kp(L+λT) on the flight; Ms on e^{−s}/(1+s)', () => {
  const s = RULES.lambdaPI({ Kp: 1, T: 1, L: 1 }, 1); near(s.K, 0.5, 1e-12, 'K'); near(s.Ti, 1, 1e-12, 'Ti');
  rel(loadIE(FOTD, RULES.lambdaPI({ Kp: 1, T: 1, L: 1 }, 1.5), 40), 2.5, 0.005, 'IE λ 1.5');
  rel(loadIE({ K: 2, T: 3, L: 2 }, RULES.lambdaPI({ Kp: 2, T: 3, L: 2 }, 0.8), 80), 2 * (2 + 0.8 * 3), 0.005, 'IE other process');
  near(msOf(FOTD, ctrlOf(s)), 1.59, 0.01, 'Ms λ 1');
  near(msOf(FOTD, ctrlOf(RULES.lambdaPI({ Kp: 1, T: 1, L: 1 }, 2))), 1.35, 0.01, 'Ms λ 2');
  near(msOf(FOTD, ctrlOf(RULES.lambdaPI({ Kp: 1, T: 1, L: 1 }, 0.25))), 2.28, 0.02, 'Ms λ 0.25');
  // the PI form misses the target closed loop: 63 % after 2.29 s instead of L + λT = 2 s
  const run = flyNow(stdCfg(FOTD, s, { dur: 15 })); near(M.crossing(run.log, 0.632).t - 1, 2.29, 0.05, 't63');
});

test('R21: exact PPI sensitivity peak against λT/L, and the book formula Ms ≈ 2 − λT/L is wrong', () => {
  const want = { 0.1: 1.96, 0.25: 1.85, 0.5: 1.68, 1: 1.48, 2: 1.31, 3: 1.23, 5: 1.15 };
  for (const [x, ms] of Object.entries(want)) near(RULES.ppiMs(Number(x)), ms, 0.01, `λT/L ${x}`);
  for (const x of [1, 2]) assert.ok(Math.abs(RULES.ppiMs(x) - (2 - x)) > 0.45, 'book formula far off');
  for (const x of [0.5, 1, 2]) near(RULES.ppiMs(x), 2 - x / (1 + x), 0.07, `better reading at ${x}`);
});

test('ZN-step PID and λ = 1 have equal IE at L/T = 1.13', () => {
  const r = (0.6 + Math.sqrt(0.36 + 2.4)) / 2;   // (L/T)^2 − 0.6 L/T − 0.6 = 0
  near(r, 1.13, 0.005, 'crossover');
  near(r * r / 0.6, 1 + r, 1e-9, 'IE equal');
});

test('Fig. 4.19–4.20, R12–R13: Haalman 6.67/10 (Ms 1.9), its slow load tail, and the 3/0.5 retune', () => {
  const h = RULES.haalmanPI({ Kp: 1, T: 10, L: 1 }); near(h.K, 6.67, 0.005, 'K'); near(h.Ti, 10, 1e-12, 'Ti');
  near(msOf(SLOW, ctrlOf(h)), 1.92, 0.01, 'Ms slow'); near(msOf(FOTD, ctrlOf(RULES.haalmanPI({ Kp: 1, T: 1, L: 1 }))), 1.92, 0.01, 'Ms fast');
  const a = grade(flyNow(stdCfg(SLOW, h, { tL: 30, dur: 90 })), SLOW, 30);
  const b = grade(flyNow(stdCfg(SLOW, { K: h.K, Ti: 3, b: 0.5 }, { tL: 30, dur: 90 })), SLOW, 30);
  near(a.iae, 1.50, 0.02, 'IAE Haalman'); near(b.iae, 0.48, 0.02, 'IAE retune'); assert.ok(a.iae / b.iae > 2.8, 'about three times');
  near(b.Ms, 2.39, 0.01, 'Ms retune'); near(b.os, 14.5, 1, 'retune overshoot (b = 0.5)');
  // tail: error above 10 % of its peak for about 20 s with Ti = T, a few seconds after the retune
  const tail = (run) => { const ld = run.log.filter((q) => q.t >= 30); let pk = ld[0]; for (const q of ld) if (q.r - q.y > pk.r - pk.y) pk = q; let last = pk.t; for (const q of ld) if (q.t > pk.t && Math.abs(q.r - q.y) > 0.1 * (pk.r - pk.y)) last = q.t; return last - pk.t; };
  assert.ok(tail(flyNow(stdCfg(SLOW, h, { tL: 30, dur: 90 }))) > 15);
  assert.ok(tail(flyNow(stdCfg(SLOW, { K: h.K, Ti: 3, b: 0.5 }, { tL: 30, dur: 90 }))) < 5);
  // on the fast process, shortening Ti below T makes things worse
  const f0 = grade(flyNow(stdCfg(FOTD, { K: 2 / 3, Ti: 1 }, { tL: 30, dur: 90 })), FOTD, 30);
  const f1 = grade(flyNow(stdCfg(FOTD, { K: 2 / 3, Ti: 0.5 }, { tL: 30, dur: 90 })), FOTD, 30);
  near(f0.iae, 1.74, 0.03, 'Haalman fast IAE'); assert.ok(f1.iae > 2 * f0.iae);
});

test('Ex. 4.6: with Ti = T the PI obeys u̇ = −(K/T) u(t−L), so u stays 0 and y decays as e^{−t/T}', () => {
  // Direct Euler integration of the book's example (process (4.42), PI (4.43) started from u(0) = 0).
  const T = 10, L = 1, K = 6.67, dt = 1e-3, nL = Math.round(L / dt);
  let y = 1, I = 0; const u = new Array(nL).fill(0);
  let umax = 0;
  for (let k = 0; k < 10 / dt; k++) {
    const uk = -K * (y - 1) + I;              // u = −K(y − y(0)) − (K/T)∫y, i.e. u(0) = 0
    I += -(K / T) * y * dt;
    u.push(uk); umax = Math.max(umax, Math.abs(uk));
    y += ((u[u.length - 1 - nL] - y) / T) * dt;
  }
  // u(t) = −K(y − 1) − (K/T)∫y vanishes when y = e^{−t/T}: check y and the size of u
  near(y, Math.exp(-1), 0.01, 'y(10) = e^{−1}');
  assert.ok(umax < 0.05, `u stays near 0 (max ${umax})`);
});

// ---- κ–τ (chapter 5, §4.3) ------------------------------------------------------------------------
test('κ and τ of e^{−s}/(1+2s)^2 and the classification thresholds', () => {
  const m = modelData(PK);
  near(m.L, 1.56, 0.02, 'L'); near(m.T, 3.73, 0.03, 'T'); near(m.tau, 0.295, 0.005, 'τ'); near(m.Ku, 4.69, 0.01, 'Ku'); near(m.kappa, 0.213, 0.003, 'κ');
  assert.equal(RULES.classify(m.tau), 'balanced'); assert.equal(RULES.znCase(m.tau), 2);
  assert.equal(RULES.classify(0.07), 'lag'); assert.equal(RULES.classify(0.8), 'delay');
  const m3 = modelData(P3); near(m3.tau, 0.247, 0.003, 'τ P3'); near(m3.aKT, 0.328, 0.003, 'a = KpL/T'); near(m3.a, 0.218, 0.003, 'ZN a');
});

test('Ex. 5.2/5.3: KT tables reproduce the book parameters', () => {
  const m3 = modelData(P3);
  const s2 = RULES.ktStep({ a: m3.aKT, L: m3.L, tau: m3.tau }, 2), s14 = RULES.ktStep({ a: m3.aKT, L: m3.L, tau: m3.tau }, 1.4);
  near(s2.K, 4.3, 0.06, 'K step 2'); near(s2.Ti, 1.7, 0.03, 'Ti step 2'); near(s2.Td, 0.42, 0.01, 'Td step 2'); near(s2.b, 0.26, 0.01, 'b step 2');
  near(s14.K, 2.3, 0.04, 'K step 1.4'); near(s14.Ti, 2.1, 0.04, 'Ti step 1.4'); near(s14.Td, 0.51, 0.01, 'Td step 1.4'); near(s14.b, 0.50, 0.01, 'b step 1.4');
  near(RULES.ktf(RULES.KT.stepPID[2].aK, m3.tau), 1.424, 0.005, 'aK');
  const f2 = RULES.ktFreq({ Ku: 8, Tu: 3.6, kappa: 0.125 }, 2), f14 = RULES.ktFreq({ Ku: 8, Tu: 3.6, kappa: 0.125 }, 1.4);
  near(f2.K, 4.8, 0.01, 'K'); near(f2.Ti, 1.8, 0.02, 'Ti'); near(f2.Td, 0.46, 0.005, 'Td'); near(f2.b, 0.27, 0.005, 'b');
  near(f14.K, 2.5, 0.01, 'K'); near(f14.Ti, 2.2, 0.03, 'Ti'); near(f14.Td, 0.56, 0.005, 'Td'); near(f14.b, 0.52, 0.005, 'b');
  const u5 = ultimate(P5), k5 = RULES.kappa(u5.Ku, 1);
  const g2 = RULES.ktFreq({ Ku: u5.Ku, Tu: u5.Tu, kappa: k5 }, 2), g14 = RULES.ktFreq({ Ku: u5.Ku, Tu: u5.Tu, kappa: k5 }, 1.4);
  near(g2.K, 0.54, 0.005, 'K'); near(g2.Ti, 4.2, 0.05, 'Ti'); near(g2.Td, 1.1, 0.01, 'Td'); near(g2.b, 0.36, 0.005, 'b');
  near(g14.K, 0.17, 0.005, 'K'); near(g14.Ti, 2.6, 0.05, 'Ti'); near(g14.Td, 0.48, 0.005, 'Td'); near(g14.b, 1.9, 0.05, 'b');
  // PI tables: Ti is the same for both Ms targets, only K and b change
  const pa = RULES.ktFreq({ Ku: 8, Tu: 3.628, kappa: 0.125 }, 2, 'PI'), pb = RULES.ktFreq({ Ku: 8, Tu: 3.628, kappa: 0.125 }, 1.4, 'PI');
  near(pa.Ti, pb.Ti, 1e-12, 'PI Ti'); assert.ok(pb.K < pa.K);
});

test('KT tables are fits: achieved Ms on 1/(s+1)^3 and the ka-tables flight', () => {
  const m3 = modelData(P3);
  const c2 = ctrlOf(RULES.ktStep({ a: m3.aKT, L: m3.L, tau: m3.tau }, 2)), c14 = ctrlOf(RULES.ktStep({ a: m3.aKT, L: m3.L, tau: m3.tau }, 1.4));
  near(msOf(P3, c2), 2.30, 0.02, 'achieved Ms (target 2)'); near(msOf(P3, c14), 1.49, 0.02, 'achieved Ms (target 1.4)');
  // relative error within the book's ±25 % for PID fits
  assert.ok(Math.abs(msOf(P3, c2) / 2 - 1) <= 0.25 && Math.abs(msOf(P3, c14) / 1.4 - 1) <= 0.25);
  // KT frequency (Ms 2) vs ZN frequency on the same process: same robustness, far less overshoot
  const u = ultimate(P3);
  const kt = grade(flyNow(stdCfg(P3, RULES.ktFreq({ Ku: u.Ku, Tu: u.Tu, kappa: 0.125 }, 2), { tL: 30, dur: 60 })), P3, 30);
  const zn = grade(flyNow(stdCfg(P3, RULES.znFreq(u.Ku, u.Tu), { tL: 30, dur: 60 })), P3, 30);
  assert.ok(kt.os < 0.5 * zn.os); near(kt.Ms, zn.Ms, 0.15, 'similar Ms'); near(kt.iae, zn.iae, 0.05, 'similar IAE');
});

test('R19: rule table on e^{−s}/(1+s) (Cohen–Coon with 0.092, Haalman Ms 1.9, ZN frequency Ms > 2)', () => {
  const cc = RULES.cohenCoon(1, 0.5, 1, 'PI'); near(cc.K, 0.983, 0.001, 'CC PI K'); near(cc.Ti, 1.125, 0.001, 'CC PI Ti');
  near(msOf(FOTD, ctrlOf({ K: 0.9 * (1 + 0.92), Ti: 1.125 })), 34, 3, 'misprinted 0.92 → Ms ≈ 34');
  const ccd = RULES.cohenCoon(1, 0.5, 1); near(ccd.K, 1.593, 0.002, 'CC PID K'); near(ccd.Ti, 1.863, 0.002, 'Ti'); near(ccd.Td, 0.311, 0.002, 'Td');
  const u = ultimate(FOTD); near(u.Ku, 2.262, 0.002, 'Ku'); near(u.Tu, 3.097, 0.002, 'Tu');
  near(msOf(FOTD, ctrlOf(RULES.znStep(1, 1))), 2.76, 0.02, 'ZN step PID');
  near(msOf(FOTD, ctrlOf(RULES.znFreq(u.Ku, u.Tu))), 2.59, 0.02, 'ZN freq PID');
  const tb = Object.fromEntries(ruleTable(FOTD).map((g) => [g.id, g]));
  assert.ok(tb.znFreqPID.Ms > 2 && tb.znStepPID.Ms > 2 && tb.ccPID.Ms > 2);
  near(tb.haal.Ms, 1.92, 0.01, 'Haalman'); assert.ok(tb.ktS2.Ms <= 2 && tb.ktF2.Ms <= 2);
});

test('ka-choose deck: ZN step PID never robust; every process has a rule with Ms ≤ 2', () => {
  for (const p of [{ K: 2, T: 8, L: 0.6 }, { K: 1, T: 2, n: 2, L: 1 }, { K: 0.5, T: 1, n: 4 }, { K: 1, T: 1, L: 1 }, { K: 1, T: 1, L: 4 }]) {
    const tb = ruleTable(p);
    assert.ok(!(tb[0].stable && tb[0].Ms <= 2), `ZN step on ${JSON.stringify(p)}`);
    assert.ok(tb.some((g) => g.stable && g.Ms <= 2), `robust rule for ${JSON.stringify(p)}`);
  }
  const lag = modelData({ K: 2, T: 8, L: 0.6 }), del = modelData({ K: 1, T: 1, L: 4 });
  assert.equal(RULES.classify(lag.tau), 'lag'); assert.equal(RULES.classify(del.tau), 'delay');
});

test('decay ratio helper matches the second-order formula on a simulated loop', () => {
  // PI on a pure integrator-free first-order lag gives a second-order loop; compare d with e^{-2πζ/√(1−ζ²)}.
  const run = flyNow(procCfg({ T: 1 }, { Kp: 3, Ki: 10, Kd: 0 }, { dur: 15 }));
  // loop: s² + (1+K)s + Ki → ωn = √10, ζ = 4/(2√10); the PI zero changes overshoot but not the decay ratio
  const z = 4 / (2 * Math.sqrt(10));
  near(decayRatio(run.log, 1, 1), RULES.decayOfZeta(z), 0.02, 'decay');
});
