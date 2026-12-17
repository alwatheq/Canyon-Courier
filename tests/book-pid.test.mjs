// Regression tests for the chapters «صيغ المتحكم», «قراءة استجابة الخطوة» and «المرحِّل يجد الحد»
// (src/game/content/book-pid.js). Every number the lessons quote from the book, and every number
// the missions grade against, is reproduced here from the simulator or from exact analysis.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOK_PID, BOOK_PID_LAB as LAB, integrate, stepStats, relayStats, seriesToStandard, standardToSeries, standardToParallel,
  noiseSpread, loadBias, ultimateOf,
} from '../src/game/content/book-pid.js';
import { flyNow, M } from '../src/game/content/common.js';
import { criticalKp } from '../src/sim/analysis.js';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got}, want ${want} ± ${tol}`);
const rel = (got, want, r, what) => assert.ok(Math.abs(got - want) <= r * Math.abs(want), `${what}: got ${got}, want ${want} ± ${100 * r} %`);

// Exact step response of n equal unit lags 1/(s + 1)^n (Erlang distribution) and helpers.
const fact = (k) => (k <= 1 ? 1 : k * fact(k - 1));
const sN = (n, t) => { let s = 0; for (let k = 0; k < n; k++) s += t ** k / fact(k); return 1 - Math.exp(-t) * s; };
const dsN = (n, t) => (t ** (n - 1) / fact(n - 1)) * Math.exp(-t);
const simpson = (f, a, b, m = 4000) => { const hh = (b - a) / m; let s = f(a) + f(b); for (let i = 1; i < m; i++) s += (i % 2 ? 4 : 2) * f(a + i * hh); return (s * hh) / 3; };
function exactTanks(n) {
  const ti = n - 1, si = sN(n, ti), R = dsN(n, ti), L = ti - si / R;
  let lo = 0, hi = 5 * n; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (sN(n, m) < 1 - Math.exp(-1)) lo = m; else hi = m; }
  const t63 = (lo + hi) / 2;
  const A1 = simpson((t) => sN(n, t), 0, n), T = Math.E * A1, La = n - T;
  return { ti, si, R, L, a: R * L, TAC: 1 / R, t63, T63: t63 - L, A0: n, A1, T, La, tauTangent: L / n, tauArea: La / n };
}

test('book-pid: three chapters with the agreed ids, unique prefixed mission ids, 3–5 missions each', () => {
  assert.deepEqual(BOOK_PID.map((c) => c.id), ['forms', 'areas', 'relay']);
  const prefix = { forms: 'fo-', areas: 'ar-', relay: 're-' };
  for (const ch of BOOK_PID) {
    assert.ok(ch.missions.length >= 3 && ch.missions.length <= 5, ch.id);
    for (const m of ch.missions) { assert.ok(m.id.startsWith(prefix[ch.id]), m.id); assert.ok(m.explain?.show && m.explain?.derive, m.id); }
    // beats.js defaults: predict → 'prediction'; choice, numeric and bridge checks → 'explanation'; fly → only if set
    const def = { predict: 'prediction', choice: 'explanation', numeric: 'explanation' };
    const recs = new Set(ch.missions.flatMap((m) => m.beats.map((b) => b.spec?.record ?? def[b.kind]).filter(Boolean)));
    for (const r of ['prediction', 'control', 'explanation', 'transfer']) assert.ok(recs.has(r), `${ch.id} lacks ${r}`);
    assert.ok(ch.missions.some((m) => m.vars && m.beats.some((b) => b.spec?.record === 'transfer')), `${ch.id}: transfer with randomized vars`);
  }
});

// ------------------------------------------------------------------------------------------------
// «صيغ المتحكم»
// ------------------------------------------------------------------------------------------------

test('forms: conversions between series, standard and parallel forms (book eqs. 3.16–3.17)', () => {
  const s = seriesToStandard({ K: 1, Ti: 10, Td: 1 });   // the book's example
  near(s.K, 1.1, 1e-12, 'K'); near(s.Ti, 11, 1e-12, 'Ti'); near(s.Td, 10 / 11, 1e-12, 'Td = 0.909');
  const back = standardToSeries(s);
  near(back.K, 1, 1e-12, "K'"); near(back.Ti, 10, 1e-12, "Ti'"); near(back.Td, 1, 1e-12, "Td'");
  const q = standardToSeries({ K: 2, Ti: 8, Td: 1 });
  near(q.K, 1 + Math.SQRT1_2, 1e-12, "K' = 1.7071"); near(q.Ti, 4 + 2 * Math.SQRT2, 1e-12, "Ti' = 6.8284"); near(q.Td, 4 - 2 * Math.SQRT2, 1e-12, "Td' = 1.1716");
  const edge = standardToSeries({ K: 1, Ti: 4, Td: 1 });   // Ti = 4 Td: a double root
  near(edge.K, 0.5, 1e-12, 'edge K'); near(edge.Ti, 2, 1e-12, 'edge Ti'); near(edge.Td, 2, 1e-12, 'edge Td');
  assert.equal(standardToSeries({ K: 3, Ti: 2, Td: 0.7 }), null, 'the book tune of Fig. 3.11 has Ti < 4Td: no series equivalent');
  near(1 - (4 * 0.7) / 2, -0.4, 1e-12, 'discriminant quoted in the feedback');
  assert.ok(standardToSeries({ K: 3, Ti: 2, Td: 0.1 }), 'with Td = 0.1 it exists'); near(1 - (4 * 0.1) / 2, 0.8, 1e-12, 'discriminant 0.8');
  assert.deepEqual(standardToParallel({ K: 3, Ti: 2, Td: 0.7 }), { Kp: 3, Ki: 1.5, Kd: 3 * 0.7 });
  near(LAB.MANUAL_STD.K, 2.5, 1e-12, 'manual K'); near(LAB.MANUAL_STD.Ti, 2.5, 1e-12, 'manual Ti'); near(LAB.MANUAL_STD.Td, 0.4, 1e-12, 'manual Td');
  near(LAB.MANUAL_PAR.Kp, 2.5, 1e-12, 'Kp'); near(LAB.MANUAL_PAR.Ki, 1, 1e-12, 'Ki'); near(LAB.MANUAL_PAR.Kd, 1, 1e-12, 'Kd');
  // round trip on random tunes with Ti ≥ 4 Td
  for (let i = 0; i < 50; i++) {
    const Td = 0.1 + i * 0.03, Ti = 4 * Td * (1 + (i % 7) * 0.3), K = 0.5 + (i % 5);
    const z = seriesToStandard(standardToSeries({ K, Ti, Td }));
    near(z.K, K, 1e-9, 'rt K'); near(z.Ti, Ti, 1e-9, 'rt Ti'); near(z.Td, Td, 1e-9, 'rt Td');
  }
});

test('forms: the series manual flown through the parallel controller matches only after conversion', () => {
  assert.ok(LAB.manualCheck(flyNow(LAB.manualCfg(LAB.MANUAL_PAR))).ok);
  // Copying the series numbers naively (Kp = K', Ki = K'/Ti', Kd = K'Td') does not match.
  const naive = { Kp: LAB.MANUAL.K, Ki: LAB.MANUAL.K / LAB.MANUAL.Ti, Kd: LAB.MANUAL.K * LAB.MANUAL.Td };
  assert.ok(!LAB.manualCheck(flyNow(LAB.manualCfg(naive))).ok);
  assert.ok(!LAB.manualCheck(flyNow(LAB.manualCfg({ Kp: 2, Ki: 0.5, Kd: 0.5 }))).ok, 'the starting tune fails');
});

test('forms: with a constant error the integral term equals the proportional term at t = Ti', () => {
  const run = flyNow(LAB.openCfg({ Kp: 2, Ki: 0.5 }));   // Ti = Kp/Ki = 4 s
  const t = run.log.find((p) => p.t > 0 && p.I >= p.P - 1e-9).t;
  near(t, 4, 0.02, 'I = P at Ti');
});

test('forms: P + D on a ramping error acts on the error Td seconds ahead', () => {
  const run = flyNow(LAB.openCfg({ Kp: 2, Kd: 1, Tf: 0.01, dSource: 'error', ramp: 0.25 }, { target: { r0: 10 } }));
  const u4 = M.at(run.log, 4).u, t = M.crossing(run.log, u4, { key: 'P' }).t;
  near(t - 4, 0.5, 0.03, 'Td = Kd/Kp = 0.5 s');
});

test('forms: the book tune K = 3, Ti = 2, Td = 0.7 (Fig. 3.11) is stable on 1/(s + 1)^3', () => {
  const run = flyNow(LAB.weightCfg({ bw: 1, dSource: 'measurement' }));
  const pre = run.log.filter((p) => p.t < 20);
  near(M.at(run.log, 19.9).y, 1, 0.01, 'settles on the setpoint');
  const os = M.overshoot(pre, 0, 1, 1);
  assert.ok(os > 20 && os < 35, `overshoot with b = 1 is ${os}`);
});

test('forms: unfiltered derivative amplifies 10 Hz sensor vibration by Kd·a·ω', () => {
  const raw = flyNow(LAB.filterCfg(0));
  const w = 2 * Math.PI * LAB.VIB.f, KdA = LAB.PAR311.Kd * LAB.VIB.A;
  rel(LAB.rippleOf(raw, 'D'), KdA * w, 0.01, 'Kd a ω = 1.32');
  assert.ok(LAB.rippleOf(raw) > 0.7, 'the prediction outcome is «d»');
  near(LAB.VIB.A * w, 0.628, 0.001, 'a ω quoted in the lesson');
  assert.ok(M.stdIn(raw.log, 'y', 0.5, 5) < 1e-4, 'the true level barely moves');
});

test('forms: filtered derivative amplitude follows Kd a ω / sqrt(1 + (ωTf)^2) and stays below K N a', () => {
  const w = 2 * Math.PI * 10;
  for (const Tf of [0.03, 0.07, 0.1, 0.3]) {
    const got = LAB.rippleOf(flyNow(LAB.filterCfg(Tf)), 'D');
    const want = (2.1 * 0.01 * w) / Math.sqrt(1 + (w * Tf) ** 2);
    rel(got, want, 0.03, `D ripple at Tf = ${Tf}`);
  }
  const d07 = LAB.rippleOf(flyNow(LAB.filterCfg(0.07)), 'D');
  near((2.1 * 0.01 * w) / Math.sqrt(1 + (w * 0.07) ** 2), 0.293, 0.001, 'hand value 0.293');
  near(w * 0.07, 4.40, 0.005, 'ωTf = 4.40');
  assert.ok(d07 <= 3 * 10 * 0.01, 'below K N a = 0.3');
});

test('forms: the filter mission trade-off is real (ripple vs. load response)', () => {
  const at = (Tf) => LAB.filterCheck(flyNow(LAB.filterCfg(Tf)));
  assert.ok(!at(0).ok, 'no filter: ripple too large');
  assert.ok(at(0.07).ok, 'N = 10 passes');
  assert.ok(!at(1.5).ok, 'a long filter spoils the load response');
  const iae07 = LAB.loadIAE(flyNow(LAB.filterCfg(0.07))), iae15 = LAB.loadIAE(flyNow(LAB.filterCfg(1.5)));
  assert.ok(iae15 > iae07 + 0.05, `IAE ${iae07} → ${iae15}`);
});

test('forms: every transfer case of the filter mission is predicted by the continuous formula within 5 %', () => {
  for (const Kp of [2, 3, 4]) for (const Td of [0.4, 0.6, 0.8]) for (const N of [5, 8, 10, 15]) for (const a of [0.005, 0.02]) for (const f of [4, 6, 8]) {
    const got = LAB.rippleOf(flyNow(LAB.transferFilterCfg({ Kp, Td, N, a, f })), 'D', f);
    const w = 2 * Math.PI * f, want = (Kp * Td * a * w) / Math.sqrt(1 + (w * Td / N) ** 2);
    rel(got, want, 0.05, `Kp ${Kp} Td ${Td} N ${N} a ${a} f ${f}`);
  }
});

test('forms: derivative kick and setpoint weights (b, c)', () => {
  const kick = flyNow(LAB.weightCfg());   // b = 1, c = 1
  const i = kick.log.findIndex((p) => p.t >= 1);
  rel(kick.log[i].D, 2.1 / 0.08, 0.01, 'Kd Δr/(Tf + h) = 26.3');
  near(kick.log[i].u, 20, 1e-9, 'clipped to the valve limit');
  near(LAB.jumpAt(flyNow(LAB.weightCfg({ bw: 0.5, dSource: 'measurement' })).log, 1), 1.5, 0.015, 'K b Δr = 1.5');
  // overshoot grows with b (derivative on the measurement)
  const os = [0, 0.25, 0.5, 1].map((b) => M.overshoot(flyNow(LAB.weightCfg({ bw: b, dSource: 'measurement' })).log.filter((p) => p.t < 20), 0, 1, 1));
  for (let k = 1; k < os.length; k++) assert.ok(os[k] > os[k - 1], `overshoot ${os}`);
  // the load response is the same for every b and c
  const dips = [];
  for (const bw of [0, 0.5, 1]) for (const dSource of ['measurement', 'error']) dips.push(LAB.loadDip(flyNow(LAB.weightCfg({ bw, dSource })).log));
  for (const d of dips) near(d, dips[0], 1e-4, 'load dip');   // equal up to the not-quite-settled state at 20 s
  near(dips[0], 0.119, 0.002, 'load dip 0.119');
  assert.ok(!LAB.weightCheck(kick).ok, 'starting tune fails');
  assert.ok(LAB.weightCheck(flyNow(LAB.weightCfg({ bw: 0.2, dSource: 'measurement' }))).ok);
});

test('forms: transfer kick on the drone is Kp·b·Δr + Kd·Δr/(Tf + h) for every case', () => {
  for (const Kp of [4, 6, 8]) for (const Kd of [1.5, 2, 2.5, 3]) for (const b of [0.3, 0.5, 0.7]) for (const dr of [0.5, 1]) {
    const got = LAB.jumpAt(flyNow(LAB.transferKickCfg({ Kp, Kd, b, dr })).log, 1, 'uRaw');
    rel(got, Kp * b * dr + (Kd * dr) / 0.05, 0.02, `Kp ${Kp} Kd ${Kd} b ${b} dr ${dr}`);
  }
});

// ------------------------------------------------------------------------------------------------
// «قراءة استجابة الخطوة»
// ------------------------------------------------------------------------------------------------

test('areas: Examples 2.1 and 2.2 on 1/(s + 1)^8, exact analysis vs. the book', () => {
  const x = exactTanks(8);
  near(x.ti, 7, 0, 'inflection at t = n − 1');
  near(x.L, 4.3, 0.05, 'L = 4.3 (book)'); near(x.L, 4.307, 0.001, 'L exact');
  near(x.a, 0.64, 0.005, 'a = 0.64 (book)');
  near(x.TAC, 6.7, 0.05, 'T by point C = 6.7 (book)');
  near(x.T63, 4.3, 0.05, 'T by 63 % = 4.3 (book)'); near(x.t63, 8.638, 0.002, 't63');
});

test('areas: the tangent and 63 % readings from the logged flight agree with the exact values', () => {
  const x = exactTanks(8), st = stepStats(flyNow(LAB.EIGHT()).log, { tStep: 0, du: 1 });
  near(st.K, 1, 1e-3, 'K'); near(st.tInfl, 7, 0.1, 't_i');
  near(st.Lt, x.L, 0.05, 'L'); near(st.a, x.a, 0.01, 'a'); near(st.t63, x.t63, 0.03, 't63'); near(st.T63, x.T63, 0.06, 'T63'); near(st.TAC, x.TAC, 0.08, 'TAC');
  // the model built from point C (T = TAC) is slower than the process at t63: the prediction outcome «slow»
  const model = flyNow({ ...LAB.stepCfg({ n: 1, T: Math.round(st.TAC * 10) / 10, L: Math.round(st.Lt * 10) / 10 }) });
  assert.ok(M.at(model.log, st.t63).y < 0.632 - 0.05);
});

test('areas: Example 2.7, method of areas on 1/(s + 1)^8', () => {
  const x = exactTanks(8), st = stepStats(flyNow(LAB.EIGHT()).log, { tStep: 0, du: 1 });
  near(st.A0, 8, 0.01, 'A0 = 8.0 (book)'); near(st.Tar, 8, 0.01, 'T_ar');
  near(x.A1, 1.1167, 0.0005, 'A1 exact'); near(st.A1, x.A1, 0.005, 'A1 from the log');
  near(x.A1, 1.1, 0.02, 'book A1 = 1.1 is rounded');
  near(x.T, 3.0, 0.05, 'book T = 3.0'); near(x.La, 5.0, 0.05, 'book L = 5.0');
  near(st.T, 3.035, 0.02, 'T from log'); near(st.L, 4.965, 0.02, 'L from log');
  // the trapezoid sums from the readings tables
  const run = flyNow(LAB.EIGHT()), yAt = (t) => M.at(run.log, t).y;
  let a0 = 0; for (let t = 2; t <= 24; t += 2) a0 += (2 * ((1 - yAt(t - 2)) + (1 - yAt(t)))) / 2;
  near(a0 + integrate(run.log, (p) => 1 - p.y, 24, 30), 8, 0.1, 'A0 trapezoid, Δt = 2');
  let a1 = 0; for (let t = 1; t <= 8; t++) a1 += (yAt(t - 1) + yAt(t)) / 2;
  near(a1, x.A1, 0.03, 'A1 trapezoid, Δt = 1');
});

test('areas: the area method is exact for a first-order process with dead time', () => {
  for (const [K, T, L] of [[1, 3, 2], [0.5, 1, 2.5], [2, 4, 0.5], [1.3, 1.5, 1]]) {
    const st = stepStats(flyNow(LAB.stepCfg({ K, T, n: 1, L, duration: Math.ceil(L + 6 * T) + 4 })).log, { tStep: 0, du: 1 });
    near(st.K, K, 0.01 * K, 'K'); near(st.T, T, 0.03 * T + 0.02, 'T'); near(st.L, L, 0.03, 'L');
    near(st.tau, L / (L + T), 0.01, 'τ');
  }
});

test('areas: Table 2.1 normalized dead time of 1/(s + 1)^n, book vs. tangent and area methods', () => {
  const book = { 2: 0.15, 3: 0.25, 4: 0.35, 8: 0.55 };
  const tang = { 2: 0.14, 3: 0.27, 4: 0.36, 8: 0.54 };   // the values the lesson quotes
  for (const n of [2, 3, 4, 8]) {
    const x = exactTanks(n);
    near(x.tauTangent, tang[n], 0.005, `tangent τ, n = ${n}`);
    near(x.tauTangent, book[n], 0.03, `book τ, n = ${n}`);
    const st = stepStats(flyNow(LAB.stepCfg({ n, duration: 6 * n + 10 })).log, { tStep: 0, du: 1, win: 0.1 });
    near(st.tauT, x.tauTangent, 0.01, `tangent τ from log, n = ${n}`);
    near(st.tau, x.tauArea, 0.01, `area τ from log, n = ${n}`);
  }
  near(exactTanks(3).tauArea, 0.39, 0.005, 'area τ for three tanks');
});

test('areas: noise spreads the tangent L more than the area L; a load change biases the area L more', () => {
  const s = noiseSpread();
  assert.ok(s.tangent > 3 * s.area, `σ tangent ${s.tangent}, area ${s.area}`);
  near(s.tangent, 0.142, 0.005, 'σ tangent'); near(s.area, 0.027, 0.003, 'σ area');
  const b = loadBias();
  assert.ok(Math.abs(b.area - b.area0) > Math.abs(b.tangent - b.tangent0), JSON.stringify(b));
});

test('areas: step-size mission needs SNR ≥ 40 without crossing the ceiling', () => {
  const fly = (du) => { const c = LAB.sizeCfg(du); LAB.sizeMutate(c); return LAB.sizeCheck(flyNow(c)); };
  assert.ok(!fly(0.1).ok, 'start 0.1: too small');
  assert.ok(fly(0.4).ok, '0.4 passes');
  assert.ok(!fly(0.7).ok, '0.7 overflows');
  const c = LAB.sizeCfg(0.4); LAB.sizeMutate(c);
  const st = stepStats(flyNow(c).log, { tStep: 5, du: 0.4, key: 'ym' });
  near(st.K, 2, 0.03, 'static gain from the noisy test');
});

// ------------------------------------------------------------------------------------------------
// «المرحِّل يجد الحد»
// ------------------------------------------------------------------------------------------------

test('relay: ultimate point of 1/(s + 1)^3 is Ku = 8, Tu = 2π/√3 = 3.63 s', () => {
  const u = ultimateOf({ K: 1, T: 1, n: 3 });
  near(u.Ku, 8, 1e-9, 'Ku'); near(u.Tu, 3.628, 0.001, 'Tu');
  near(criticalKp('process', LAB.TANKS, { Kp: 1, Tf: 0 }), 8, 1e-3, 'criticalKp (continuous)');
  near(LAB.KU_SAMPLED(), 7.88, 0.01, 'criticalKp with h = 0.01');
  const u4 = ultimateOf({ K: 1, T: 1, n: 4 }); near(u4.Ku, 4, 1e-9, 'n = 4'); near(u4.Tu, 2 * Math.PI, 1e-9, 'n = 4 Tu');
  near((1 + 27) ** -1.5, 1 / 148, 1e-4, 'third harmonic attenuation');
  near((3 * 148) / 8, 55.5, 0.01, 'first vs third harmonic ratio');
});

test('relay: P control on the tanks decays below Ku and grows above it', () => {
  assert.ok(!LAB.swing(flyNow(LAB.ultCfg(7.5))).grows);
  const at = (Kp) => M.oscillation(flyNow(LAB.ultCfg(Kp)).log, (0.2 * Kp) / (1 + Kp), { t0: 5 });   // around the P-control level
  assert.ok(at(7.5).ratio < 0.97 && at(8.25).ratio > 1.03, `ratios ${at(7.5).ratio} ${at(8.25).ratio}`);
  rel(at(8).period, 3.628, 0.02, 'period near Ku');
  assert.ok(LAB.swing(flyNow(LAB.ultCfg(8.5))).grows);
});

test('relay: relay experiment on 1/(s + 1)^3 (d = 1) and the describing-function estimate', () => {
  const s = relayStats(flyNow(LAB.relayCfg(1)).log, 1, 15);
  near(s.a, 0.1651, 0.001, 'a (h = 0.01)'); near(s.P, 3.70, 0.02, 'P (h = 0.01)'); near(s.Ku, 7.71, 0.03, 'Ku estimate (h = 0.01)');
  near(s.perPeriod, 2, 0.05, 'clean switching');
  const fine = relayStats(flyNow({ ...LAB.relayCfg(1), ctrl: { ...LAB.relayCfg(1).ctrl, h: 0.001 }, physicsDt: 0.0005 }).log, 1, 15);
  near(fine.Ku, 7.80, 0.03, 'Ku estimate (h = 0.001)'); near(fine.P, 3.68, 0.02, 'P (h = 0.001)');
  assert.ok(fine.Ku < 8 && s.Ku < fine.Ku, 'both below the true 8, the sampled one lower');
  const two = relayStats(flyNow(LAB.relayCfg(2)).log, 2, 15);
  rel(two.a / s.a, 2, 0.01, 'amplitude ∝ d'); rel(two.P, s.P, 0.01, 'period independent of d');
  near(8 / Math.PI, 2.546, 0.001, 'b1 for d = 2');
});

test('relay: hysteresis lowers the frequency to where arg G = −180° + arcsin(ε/a)', () => {
  const digest = { 0.05: { a: 0.2324, P: 4.33 }, 0.1: { a: 0.286, P: 4.79 } };
  for (const eps of [0.02, 0.05, 0.1]) {
    const s = relayStats(flyNow(LAB.relayCfg(1, eps)).log, 1, 15);
    if (digest[eps]) { rel(s.a, digest[eps].a, 0.02, `a at ε = ${eps}`); rel(s.P, digest[eps].P, 0.02, `P at ε = ${eps}`); }
    const w = (2 * Math.PI) / s.P, phase = (-3 * Math.atan(w) * 180) / Math.PI;
    near(phase, -180 + (Math.asin(eps / s.a) * 180) / Math.PI, 2.5, `phase at ε = ${eps}`);
    near((4 / (Math.PI * s.a)) * (1 + w * w) ** -1.5, 1, 0.06, `|G| = πa/4d at ε = ${eps}`);
  }
  near((Math.asin(0.05 / 0.234) * 180) / Math.PI, 12.34, 0.05, 'arcsin(ε/a) in degrees');
});

test('relay: the noisy hysteresis mission needs a margin and a large enough relay', () => {
  const chk = (d, eps) => LAB.hystCheck(flyNow(LAB.relayCfg(d, eps, { noise: 0.01 }))).ok;
  assert.ok(!chk(1, 0), 'no margin: the relay chatters');
  assert.ok(chk(0.8, 0.02));
  assert.ok(!chk(1, 0.1), 'a wide margin lengthens the period');
  assert.ok(!chk(3, 0.01), 'a large relay exceeds the level limit');
});

test('relay: every transfer case is predicted by a = 4d/(π Ku) within the 7 % tolerance', () => {
  for (const K of [0.5, 1, 1.5, 2]) for (const T of [1, 1.5, 2, 3]) for (const n of [3, 4]) for (const d of [0.5, 1, 2]) {
    const u = ultimateOf({ K, T, n });
    const s = relayStats(flyNow(LAB.relayCfg(d, 0, { params: { K, T, n }, duration: Math.ceil(15 + 6 * u.Tu) })).log, d, 15);
    rel(s.a, (4 * d) / (Math.PI * u.Ku), 0.07, `K ${K} T ${T} n ${n} d ${d}`);
    rel(s.P, u.Tu, 0.06, `period K ${K} T ${T} n ${n}`);
  }
});
