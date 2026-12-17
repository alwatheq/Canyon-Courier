// Final exam — defend your design. Pure logic (no DOM) so every grading rule is testable.
//
// The plant is the cliff winch: a crate on a cable wound on a drum, torque-commanded through a
// motor with lag and a relay with dead time. Nothing in Flight School used it. The published
// limits and uncertainty ranges below are what the learner designs against; the test unit and the
// unseen cases are drawn inside those ranges from a seed, so every exam is reproducible.

import { fly } from '../sim/engine.js';
import { ctrlStep, createCtrlState } from '../sim/controller.js';
import { createRng, hashSeed } from '../sim/rng.js';
import { margins } from '../sim/analysis.js';
import * as M from '../sim/metrics.js';
import { L } from '../i18n.js';

export const G = 9.81;
export const R_DRUM = 0.1;          // m
export const U_MAX = 8;             // N·m
export const M_NOMINAL = 4;         // kg, what the trim (holding torque) is set for
export const TRIM = M_NOMINAL * G * R_DRUM;   // 3.924 N·m
export const H = 0.01;              // s, controller sample period (fixed by the winch computer)

// Published uncertainty ranges (inclusive).
export const RANGES = {
  m: { lo: 3, hi: 6, unit: 'kg', name: L('كتلة الصندوق', 'crate mass') },
  J: { lo: 0.015, hi: 0.025, unit: 'kg·m²', name: L('عزم قصور الأسطوانة', 'drum moment of inertia') },
  c: { lo: 2, hi: 4, unit: 'N·s/m', name: L('احتكاك الحبل', 'cable friction') },
  tauM: { lo: 0.04, hi: 0.06, unit: 's', name: L('تأخر المحرك', 'motor lag') },
  delay: { lo: 0.03, hi: 0.06, unit: 's', name: L('الزمن الميت للمرحِّل', 'relay dead time') },
  snagF: { lo: 20, hi: 25, unit: 'N', name: L('قوة العلوق (مدتها 0.3 s)', 'snag force (lasts 0.3 s)') },
};

// Published performance limits. Every case: lift from rest at 0 m to 1.5 m at t = 0, snag at 5 s.
export const SPEC = {
  r: 1.5, peakMax: 1.68, band: 0.05, settleBy: 4.0, settleWindow: 0.5,
  snagT: 5, snagDur: 0.3, dipMax: 0.25, recoverWithin: 2.5, duration: 8.5,
};

export const ID_BUDGET = 3;
export const MAX_REVISIONS = 2;

export const DESIGN_DEFAULT = { Kp: 6, Ki: 1, Kd: 1.5, Tf: 0.03, bw: 1, ramp: 0, aw: 'none', dSource: 'measurement' };
// A reference design that meets the limits at every corner of the published box (verified in tests).
export const REFERENCE_DESIGN = { Kp: 8, Ki: 8, Kd: 3, Tf: 0.03, bw: 0.5, ramp: 0, aw: 'conditional', dSource: 'measurement' };
// The trainee's design used by the teach-back (plain error, no setpoint weight).
export const TRAINEE_DESIGN = { Kp: 8, Ki: 8, Kd: 3, Tf: 0.03, bw: 1, ramp: 0, aw: 'conditional', dSource: 'measurement' };

export const NOMINAL_CASE = { id: 'nominal', m: 4.5, J: 0.02, c: 3, tauM: 0.05, delay: 0.045, snagF: 25 };

const r3 = (v) => Math.round(v * 1000) / 1000;
const pick = (rng, { lo, hi }) => lo + (hi - lo) * rng.next();

export function examSeed(attempt) { return hashSeed('final-exam', attempt) >>> 0; }

export function sanitizeDesign(d = {}) {
  const x = { ...DESIGN_DEFAULT, ...d };
  return { Kp: +x.Kp, Ki: +x.Ki, Kd: +x.Kd, Tf: +x.Tf, bw: +x.bw, ramp: +x.ramp, aw: x.aw, dSource: x.dSource };
}

// Flight config for one case. `extra` may add disturbances or override the target/duration.
export function caseCfg(design, kase, extra = {}) {
  const d = sanitizeDesign(design);
  return {
    plant: 'winch',
    params: { m: kase.m, J: kase.J, r: R_DRUM, c: kase.c, tauM: kase.tauM, g: G, uMin: 0, uMax: U_MAX, mNominal: M_NOMINAL },
    ctrl: { ...d, h: H, Kaw: 10, mNominal: M_NOMINAL, mEstimate: M_NOMINAL },
    actuator: { delay: kase.delay },
    target: { r0: SPEC.r },
    init: { y: 0 },
    duration: SPEC.duration,
    disturbances: kase.snagF ? [{ type: 'gust', t: SPEC.snagT, dur: SPEC.snagDur, F: kase.snagF }] : [],
    seed: 1,
    meta: { exam: true, caseId: kase.id },
    ...extra,
  };
}

export function runCase(design, kase, extra) { const sim = fly(caseCfg(design, kase, extra)); return { cfg: sim.cfg, log: sim.log, marks: sim.marks, events: [] }; }

// Draw a case inside the published box. `bias` pins the crate mass to one end, so each set of
// unseen cases exercises both the light and the heavy end of the range.
function drawCase(rng, id, bias) {
  const k = { id };
  for (const key of ['m', 'J', 'c', 'tauM', 'delay', 'snagF']) k[key] = r3(pick(rng, RANGES[key]));
  if (bias === 'light') k.m = r3(3 + 0.3 * rng.next());
  if (bias === 'heavy') k.m = r3(5.7 + 0.3 * rng.next());
  if (bias === 'slow') { k.delay = r3(0.055 + 0.005 * rng.next()); k.tauM = r3(0.055 + 0.005 * rng.next()); }
  return k;
}

// The hidden test unit the identification tests run on.
export function testUnit(seed) { const rng = createRng(hashSeed('unit', seed)); return drawCase(rng, 'test unit'); }

// Unseen cases for the frozen design: five, then three fresh ones for each revision round.
export function unseenCases(seed, round = 0) {
  const rng = createRng(hashSeed('unseen', seed, round));
  const biases = round === 0 ? ['light', 'heavy', 'slow', null, null] : ['light', 'heavy', null];
  return biases.map((b, i) => drawCase(rng, `${round === 0 ? 'U' : `R${round}-`}${i + 1}`, b));
}

// The out-of-range stress case used for the failure review only if every unseen case passed.
export const STRESS_CASE = { id: 'stress: 7.5 kg crate, 0.09 s relay', m: 7.5, J: 0.025, c: 4, tauM: 0.06, delay: 0.09, snagF: 25 };

// Display names for the case ids (the ids themselves stay as they are; U1, R1-2 … show as is).
export const CASE_NAMES = {
  nominal: L('الحالة الاسمية', 'nominal case'), 'test unit': L('وحدة الاختبار', 'test unit'), 'bench winch': L('رافعة منصة الاختبار', 'bench winch'),
  'light crate': L('الصندوق الخفيف', 'light crate'), 'trainee on the light crate': L('تصميم المتدرّب على الصندوق الخفيف', 'the trainee’s design on the light crate'),
  'foreman’s crate': L('صندوق رئيس العمّال', 'the foreman’s crate'), [STRESS_CASE.id]: L('حالة قاسية: صندوق 7.5 kg ومرحِّل 0.09 s', 'stress case: 7.5 kg crate and 0.09 s relay'),
};
export const caseName = (k) => CASE_NAMES[k?.id] ?? k?.id;

// ---- grading one flight against the published limits ---------------------------------------------
export function gradeCase(log) {
  const S = SPEC;
  const pre = log.filter((p) => p.t < S.snagT);
  const pk = M.peak(pre);
  const st = M.settling(pre, S.r, S.band, { window: S.settleWindow });
  const tr = M.trough(log, { t0: S.snagT });
  const dip = S.r - tr.y;
  const rec = M.settling(log, S.r, S.band, { t0: S.snagT, window: S.settleWindow });
  const sat = M.satDuration(pre);
  const checks = [
    { id: 'peak', label: L(`القمة لا تتجاوز ${S.peakMax} m`, `Peak no higher than ${S.peakMax} m`), ok: pk.y <= S.peakMax, value: pk.y, unit: 'm', t: pk.t },
    { id: 'settle', label: L(`داخل ±${S.band} m قبل ${S.settleBy} s`, `Inside ±${S.band} m by ${S.settleBy} s`), ok: st.settled && st.t <= S.settleBy, value: st.settled ? st.t : null, unit: 's' },
    { id: 'dip', label: L(`الهبوط عند العلوق لا يتجاوز ${S.dipMax} m`, `Dip at the snag no more than ${S.dipMax} m`), ok: dip <= S.dipMax, value: dip, unit: 'm', t: tr.t },
    { id: 'recover', label: L(`العودة إلى ±${S.band} m في ${S.recoverWithin} s بعد العلوق`, `Back inside ±${S.band} m within ${S.recoverWithin} s after the snag`), ok: rec.settled && rec.t <= S.recoverWithin, value: rec.settled ? rec.t : null, unit: 's' },
  ];
  return { ok: checks.every((c) => c.ok), checks, peak: pk.y, peakT: pk.t, settle: st.settled ? st.t : null, dip, dipT: tr.t, recover: rec.settled ? rec.t : null, sat };
}

export function evaluate(design, cases) {
  return cases.map((k) => { const run = runCase(design, k); return { kase: k, run, grade: gradeCase(run.log) }; });
}

// ---- failure causes, computed from the trace -------------------------------------------------------
export const CAUSES = [
  { id: 'windup', text: L('لزم العزمُ حدَّه في أثناء الرفع، والتكامل $I$ المخزون يكبر، فحمل الصندوقَ إلى ما بعد الهدف.', 'The torque sat at its limit during the lift while the stored integral $I$ kept growing, so it carried the crate past the target.') },
  { id: 'kick', text: L('وقعت قفزة الهدف كلها على $P$ دفعةً واحدة (بلا وزن للمرجع ولا منحدر): فأفرط $P$ مع فائض عزم الإمساك في الرفع، وتجاوز الصندوقُ الهدف.', 'The whole target step hit $P$ at once (no setpoint weight and no ramp): $P$, together with the surplus holding torque, overdrove the lift and the crate overshot the target.') },
  { id: 'ringing', text: L('أكل الزمنُ الميت للمرحِّل وتأخرُ المحرك هامشَ الطور، فتذبذبت الحلقة.', 'The relay dead time and the motor lag ate the phase margin, so the loop oscillated.') },
  { id: 'offset', text: L('عزم الإمساك محسوب لصندوق كتلته 4 kg، ومع صندوق غيره أبطأ التكاملُ عن إزالة الخطأ الدائم في وقته.', 'The holding torque is set for a 4 kg crate; with a different crate the integral was too slow to remove the steady-state error in time.') },
  { id: 'soft', text: L('ضعُفت الصلابة والكبح أمام العلوق: فهبط الصندوق أبعد مما ينبغي، أو عاد أبطأ مما ينبغي.', 'Too little stiffness and braking against the snag: the crate dropped too far, or came back too slowly.') },
  { id: 'noise', text: L('اضطرب حدُّ التفاضل بضجيج القياس.', 'Measurement noise made the derivative term jitter.') },
];

// Which causes explain this failing flight, and where. Returns [{id, seg:[t0,t1]}] (several can apply).
export function diagnose(log, design) {
  const S = SPEC, g = gradeCase(log), out = [];
  const pre = log.filter((p) => p.t < S.snagT);
  const osc = M.oscillation(pre, S.r, { t0: 0.5, minAmp: 0.03 });
  const exts = M.extrema(pre).filter((e) => e.t > 0.3);
  const above = exts.filter((e) => e.y > S.r + S.band).length;
  if (!g.checks[0].ok) {
    const seg = segAbove(pre, S.peakMax);
    const satBefore = M.satIntervals(pre.filter((p) => p.t <= g.peakT)).reduce((a, [s, e]) => a + (e - s), 0);
    const Imax = Math.max(...pre.filter((p) => p.t <= g.peakT).map((p) => p.I));
    if (satBefore >= 0.1 && (design?.aw ?? 'none') === 'none' && Imax > 0.3) out.push({ id: 'windup', seg });
    if ((design?.bw ?? 1) > 0.75 && (design?.ramp ?? 0) === 0) out.push({ id: 'kick', seg });
    if (osc.sustained || (osc.ratio ?? 0) > 0.6 || above >= 3) out.push({ id: 'ringing', seg: [g.peakT - 0.3, Math.min(S.snagT, g.peakT + 2)] });
    if (!out.length) out.push({ id: 'kick', seg });
  }
  if (!g.checks[1].ok) {
    if (osc.sustained || (osc.ratio ?? 0) > 0.6 || above >= 3) { if (!out.some((o) => o.id === 'ringing')) out.push({ id: 'ringing', seg: [0.5, S.snagT] }); }
    else {
      // Out of band at the deadline on the same side for a long stretch: the offset was not removed.
      const late = pre.filter((p) => p.t >= S.settleBy - 1.5 && p.t <= S.snagT);
      const signs = late.map((p) => Math.sign(p.y - S.r));
      const side = signs.filter((s) => s === signs.at(-1)).length / Math.max(1, signs.length);
      if (side > 0.8) out.push({ id: 'offset', seg: [S.settleBy - 1.5, S.snagT] });
      else if (!out.length) out.push({ id: 'ringing', seg: [0.5, S.snagT] });
    }
  }
  if (!g.checks[2].ok || !g.checks[3].ok) {
    const post = log.filter((p) => p.t >= S.snagT);
    const oscP = M.oscillation(post, S.r, { t0: S.snagT, minAmp: 0.03 });
    if (oscP.sustained || (oscP.ratio ?? 0) > 0.6) { if (!out.some((o) => o.id === 'ringing')) out.push({ id: 'ringing', seg: [S.snagT, S.snagT + 2.5] }); }
    else out.push({ id: 'soft', seg: [S.snagT, S.snagT + S.recoverWithin] });
  }
  return out;
}

function segAbove(log, level) {
  let a = null, b = null;
  for (const p of log) if (p.y > level) { if (a === null) a = p.t; b = p.t; }
  return a === null ? [0, 0] : [a, Math.max(b, a + 0.05)];
}

// A marked failure is right if the cause is one the trace supports and the marked stretch overlaps
// the stretch where that cause shows (at least 30 % of the shorter of the two).
export function gradeFailureMark(log, design, causeId, seg) {
  const dx = diagnose(log, design);
  const hit = dx.find((d) => d.id === causeId);
  if (!hit || !seg) return { ok: false, causes: dx, causeOk: !!hit, segOk: false };
  const [a0, a1] = seg, [b0, b1] = hit.seg;
  const ov = Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  const segOk = ov >= 0.3 * Math.max(0.05, Math.min(a1 - a0, b1 - b0));
  return { ok: segOk, causes: dx, causeOk: true, segOk, seg: hit.seg };
}

// ---- the failing flight for the review -------------------------------------------------------------
// Prefer the learner's own failure; otherwise the stress case; otherwise the trainee's design.
export function failureSource(design, results, seed) {
  const own = results.find((r) => !r.grade.ok);
  if (own) return { source: 'own', design, kase: own.kase, run: own.run, grade: own.grade };
  const sRun = runCase(design, STRESS_CASE);
  const sg = gradeCase(sRun.log);
  if (!sg.ok) return { source: 'stress', design, kase: STRESS_CASE, run: sRun, grade: sg };
  const light = { ...unseenCases(seed)[0], id: 'trainee on the light crate' };
  const tRun = runCase(TRAINEE_DESIGN, light);
  return { source: 'trainee', design: TRAINEE_DESIGN, kase: light, run: tRun, grade: gradeCase(tRun.log) };
}

// ---- identification tests (on the hidden test unit) ------------------------------------------------
export const ID_TESTS = {
  step: {
    label: L('قفزة عزم (حلقة مفتوحة)', 'Torque step (open loop)'),
    describe: L('يمسك بعزم الإمساك (3.92 N·m، وهو ما يناسب صندوقًا كتلته 4 kg) ثانيةً، ثم يزيده 1.5 N·m ثانيةً أخرى. بلا تغذية راجعة.', 'Holds the holding torque (3.92 N·m, right for a 4 kg crate) for 1 s, then adds 1.5 N·m for another second. No feedback.'),
    cfg: (unit) => ({ ...caseCfg({ ...DESIGN_DEFAULT }, { ...unit, snagF: 0 }), ctrl: { mode: 'manual', manualDelta: 0, h: H, Kp: 0, Ki: 0, Kd: 0, bumpless: false }, duration: 2.2, target: { r0: 0 },
      schedule: [{ t: 1, path: 'ctrl.manualDelta', value: 1.5, label: '\u200E+1.5 N·m', kind: 'switch' }] }),
  },
  pulse: {
    label: L('نبضة قصيرة (الزمن الميت)', 'Short pulse (dead time)'),
    describe: L('عزم الإمساك، ثم نبضة قدرها \u200E+3 N·m مدتها 0.1 s عند 0.5 s. انظر متى يستجيب الصندوق أول مرة.', 'Holding torque, then a pulse of +3 N·m lasting 0.1 s at 0.5 s. Watch when the crate first responds.'),
    cfg: (unit) => ({ ...caseCfg({ ...DESIGN_DEFAULT }, { ...unit, snagF: 0 }), ctrl: { mode: 'manual', manualDelta: 0, h: H, Kp: 0, Ki: 0, Kd: 0, bumpless: false }, duration: 1.2, target: { r0: 0 },
      schedule: [{ t: 0.5, path: 'ctrl.manualDelta', value: 3, label: L('نبضة \u200E+3 N·m', 'pulse +3 N·m'), kind: 'switch' }, { t: 0.6, path: 'ctrl.manualDelta', value: 0 }] }),
  },
  trial: {
    label: L('تجربة تصميمك الحالي', 'Trial of your current design'),
    describe: L('كسوبك الحالية على وحدة الاختبار: الرفع كله ثم العلوق، ويُحكم عليهما بالحدود المعلنة.', 'Your current gains on the test unit: the whole lift, then the snag, judged against the published limits.'),
    cfg: (unit, design) => caseCfg(design, unit),
  },
};

// Instrument readings an engineer would take from the logged trace (least-squares slopes of v).
export function idReadings(kind, log) {
  const slope = (t0, t1) => {
    const pts = log.filter((p) => p.t >= t0 && p.t <= t1);
    const n = pts.length, mt = pts.reduce((a, p) => a + p.t, 0) / n, mv = pts.reduce((a, p) => a + p.v, 0) / n;
    let sxy = 0, sxx = 0; for (const p of pts) { sxy += (p.t - mt) * (p.v - mv); sxx += (p.t - mt) ** 2; }
    return sxy / sxx;
  };
  if (kind === 'step') {
    // Window late enough that the relay and motor lag have passed, early enough that drag is small.
    // Two short windows either side of the step, after the relay and motor have caught up: the
    // speed barely changes between them, so drag nearly cancels in the difference.
    return { a1: slope(0.8, 1.0), a2: slope(1.25, 1.45), note: L('كل تسارع ميلُ خطٍّ مستقيم طوبق بالمربعات الصغرى على السرعة المقيسة: الأول بين 0.8 و1.0 s، والثاني بين 1.25 و1.45 s.', 'Each acceleration is the slope of a least-squares straight-line fit to the measured speed: the first between 0.8 and 1.0 s, the second between 1.25 and 1.45 s.') };
  }
  if (kind === 'pulse') {
    // Extrapolate the slow pre-pulse drift of the acceleration (a straight line through 0.3–0.5 s)
    // and report the first sample that leaves it by more than 0.05 m/s².
    const base = log.filter((p) => p.t >= 0.3 && p.t < 0.5);
    const n = base.length, mt = base.reduce((a, p) => a + p.t, 0) / n, ma = base.reduce((a, p) => a + p.a, 0) / n;
    let sxy = 0, sxx = 0; for (const p of base) { sxy += (p.t - mt) * (p.a - ma); sxx += (p.t - mt) ** 2; }
    const k = sxy / sxx, trend = (t) => ma + k * (t - mt);
    const first = log.find((p) => p.t >= 0.5 && Math.abs(p.a - trend(p.t)) > 0.05);
    return { respond: first ? first.t - 0.5 : null, note: L('هذه أول عيّنة بعد أمر النبضة يخرج فيها تسارع الصندوق عن مساره قبل النبضة بأكثر من 0.05 m/s². وتشمل المدة الزمنَ الميت للمرحِّل وأولَ تأخر المحرك.', 'This is the first sample after the pulse command where the crate’s acceleration leaves its pre-pulse trend by more than 0.05 m/s². The time includes the relay dead time and the start of the motor lag.') };
  }
  return {};
}

// From the step readings: M_eff = (Δu/r)/(a2 − a1) and m = (trim/r − a1·M_eff)/g — ignoring drag.
export function estimateFromStep({ a1, a2 }) {
  const Meff = (1.5 / R_DRUM) / (a2 - a1);
  const m = (TRIM / R_DRUM - a1 * Meff) / G;
  return { Meff, m, J: (Meff - m) * R_DRUM * R_DRUM };
}

// Margins of a design on a model (linear, small-signal, with the relay as a pure delay).
export function designMargins(design, model) {
  const d = sanitizeDesign(design);
  const params = { m: model.m, J: model.J, r: R_DRUM, c: model.c, tauM: model.tauM, g: G, uMin: 0, uMax: U_MAX, mNominal: M_NOMINAL };
  const ctrl = { ...d, h: H };
  return margins('winch', params, ctrl, model.delay, { sampled: true });
}

// ---- the controller update, assembled from blocks ---------------------------------------------------
// Each block reads/writes a state object s = {r, ym, ymPrev, e, P, I, D, vhat, uRaw, u} with gains g.
// `code` is the plain form (aria labels); `tex` is what the learner sees, typeset (← is assignment).
export const BLOCKS = [
  { id: 'err', code: 'e = r − ym', tex: '$e \\leftarrow r - y_m$', run: (s) => { s.e = s.r - s.ym; } },
  { id: 'p', code: 'P = Kp · (b·r − ym)', tex: '$P \\leftarrow K_p\\,(b\\,r - y_m)$', run: (s, g) => { s.P = g.Kp * (g.bw * s.r - s.ym); } },
  { id: 'vhat', code: 'v̂ = (Tf·v̂ + ym − ym_prev) / (Tf + h)', tex: '$\\hat v \\leftarrow \\dfrac{T_f\\,\\hat v + y_m - y_{m,\\mathrm{prev}}}{T_f + h}$', run: (s, g) => { s.vhat = (g.Tf * s.vhat + s.ym - s.ymPrev) / (g.Tf + g.h); } },
  { id: 'd', code: 'D = −Kd · v̂', tex: '$D \\leftarrow -K_d\\,\\hat v$', run: (s, g) => { s.D = -g.Kd * s.vhat; } },
  { id: 'sum', code: 'u_raw = trim + P + I + D', tex: '$u_{\\mathrm{raw}} \\leftarrow u_0 + P + I + D$', run: (s, g) => { s.uRaw = g.trim + s.P + s.I + s.D; } },
  { id: 'clamp', code: 'u = clamp(u_raw, 0, 8)', tex: '$u \\leftarrow \\min\\big(8,\\ \\max(0,\\ u_{\\mathrm{raw}})\\big)$', run: (s) => { s.u = Math.max(0, Math.min(U_MAX, s.uRaw)); } },
  { id: 'icond', code: L('إن لم يكن (u_raw > 8 و e > 0) ولا (u_raw < 0 و e < 0): I = I + h·Ki·e', 'if not (u_raw > 8 and e > 0) and not (u_raw < 0 and e < 0): I = I + h·Ki·e'), tex: L('إن لم يكن ($u_{\\mathrm{raw}} > 8$ و$e > 0$) ولا ($u_{\\mathrm{raw}} < 0$ و$e < 0$): $I \\leftarrow I + h\\,K_i\\,e$', 'if not ($u_{\\mathrm{raw}} > 8$ and $e > 0$) and not ($u_{\\mathrm{raw}} < 0$ and $e < 0$): $I \\leftarrow I + h\\,K_i\\,e$'), run: (s, g) => { const inc = g.h * g.Ki * s.e; if (!((s.uRaw > U_MAX && inc > 0) || (s.uRaw < 0 && inc < 0))) s.I += inc; } },
  { id: 'prev', code: 'ym_prev = ym', tex: '$y_{m,\\mathrm{prev}} \\leftarrow y_m$', run: (s) => { s.ymPrev = s.ym; } },
  // distractors — each is a plausible mistake
  { id: 'inoh', code: 'I = I + Ki · e', tex: '$I \\leftarrow I + K_i\\,e$', run: (s, g) => { s.I += g.Ki * s.e; } },
  { id: 'dplus', code: 'D = +Kd · v̂', tex: '$D \\leftarrow +K_d\\,\\hat v$', run: (s, g) => { s.D = g.Kd * s.vhat; } },
  { id: 'vraw', code: 'v̂ = (ym − ym_prev) / h', tex: '$\\hat v \\leftarrow \\dfrac{y_m - y_{m,\\mathrm{prev}}}{h}$', run: (s, g) => { s.vhat = (s.ym - s.ymPrev) / g.h; } },
  { id: 'iall', code: 'I = I + h·Ki·e', tex: '$I \\leftarrow I + h\\,K_i\\,e$', run: (s, g) => { s.I += g.h * g.Ki * s.e; } },
  { id: 'pe', code: 'P = Kp · e', tex: '$P \\leftarrow K_p\\,e$', run: (s, g) => { s.P = g.Kp * s.e; } },
];
export const BLOCK_SOLUTION = ['err', 'p', 'vhat', 'd', 'sum', 'clamp', 'icond', 'prev'];

// The reference trace: the real controller (ctrlStep) on a recorded crate measurement.
// It uses a different winch from the test unit and gains that do NOT meet the limits, so the
// assembly stage leaks neither the hidden unit nor a passing design.
export const BLOCK_DESIGN = { Kp: 12, Ki: 3, Kd: 2, Tf: 0.03, bw: 0.7, ramp: 0, aw: 'conditional', dSource: 'measurement' };
export function benchUnit(seed) { const rng = createRng(hashSeed('bench', seed)); return drawCase(rng, 'bench winch'); }
export function referenceCfg(seed) { return caseCfg(BLOCK_DESIGN, { ...benchUnit(seed), snagF: 0 }, { duration: 1.5 }); }
export function referenceTrace(seed) {
  const cfg = referenceCfg(seed);
  const log = fly(cfg).log;
  const c = { ...cfg.ctrl, mode: 'auto', structure: 'pid', useP: true, useI: true, useD: true, ff: 0, schedule: false, hoverBias: null, bug: null, Kaw: 10 };
  const st = createCtrlState();
  const ys = log.map((p) => p.ym);
  const us = ys.map((ym) => ctrlStep(c, st, SPEC.r, ym, TRIM, { uMin: 0, uMax: U_MAX }).u);
  return { ym: ys, u: us, t: log.map((p) => p.t), gains: { Kp: c.Kp, Ki: c.Ki, Kd: c.Kd, Tf: c.Tf, bw: c.bw, h: H, trim: TRIM }, r: SPEC.r };
}

// Run the learner's program on the recorded measurements. Every block id runs once per sample.
export function runProgram(order, ref) {
  const byId = Object.fromEntries(BLOCKS.map((b) => [b.id, b]));
  const s = { r: ref.r, ym: ref.ym[0], ymPrev: ref.ym[0], e: 0, P: 0, I: 0, D: 0, vhat: 0, uRaw: TRIM, u: TRIM };
  const out = [];
  for (let k = 0; k < ref.ym.length; k++) {
    s.ym = ref.ym[k];
    for (const id of order) byId[id].run(s, ref.gains);
    out.push(s.u);
  }
  return out;
}

export function gradeProgram(order, ref) {
  if (!order.includes('clamp')) return { ok: false, firstBad: 0, maxErr: Infinity, u: [], why: L('لا سطر في البرنامج يسند قيمةً إلى $u$، فلا يخرج منه أمرٌ أبدًا.', 'No line in the program assigns a value to $u$, so it never produces a command.') };
  const u = runProgram(order, ref);
  let firstBad = -1, maxErr = 0;
  for (let k = 0; k < u.length; k++) { const d = Math.abs(u[k] - ref.u[k]); if (!Number.isFinite(d)) { maxErr = Infinity; if (firstBad < 0) firstBad = k; break; } if (d > maxErr) maxErr = d; if (d > 1e-6 && firstBad < 0) firstBad = k; }
  return { ok: firstBad < 0, firstBad, maxErr, u };
}

// ---- tuning rationale -------------------------------------------------------------------------------
// Each statement is checked against the frozen design and the model margins. False rules are never valid.
export const RATIONALE = [
  { id: 'iTrim', text: L('يلزم التكامل: عزم الإمساك محسوب لكتلة 4 kg، والصندوق بين 3 و6 kg، فالتناسبي وحده يُبقي خطأً دائمًا.', 'Integral action is needed: the holding torque is set for 4 kg, but the crate is between 3 and 6 kg, so P alone leaves a steady-state error.'), valid: (d) => d.Ki > 0 },
  { id: 'bw', text: L('وزن المرجع $b < 1$ يليّن قفزة الهدف في $P$ وحده، فيقلّ تجاوز الرفع، ويبقى للعودة بعد العلوق صلابتها كاملة.', 'A setpoint weight $b < 1$ softens the target step in $P$ only, so the lift overshoots less, while the recovery after the snag keeps its full stiffness.'), valid: (d) => d.bw < 1 },
  { id: 'ramp', text: L('منحدر الهدف يمنع طلب العزم من الارتطام بالحد 8 N·m في أول الرفع.', 'A target ramp keeps the torque request from slamming into the 8 N·m limit at the start of the lift.'), valid: (d) => d.ramp > 0 },
  { id: 'aw', text: L('الحماية من تراكم التكامل توقف نموّ $I$ ما دام العزم لازمًا حدَّه.', 'Anti-windup stops $I$ from growing while the torque is held at its limit.'), valid: (d) => d.Ki > 0 && d.aw !== 'none' },
  { id: 'dMeas', text: L('التفاضل على القياس يكبح الحركة الحقيقية، ولا يقفز إذا قفز الهدف.', 'Derivative on measurement brakes the real motion and does not spike when the target steps.'), valid: (d) => d.Kd > 0 && d.dSource === 'measurement' },
  { id: 'margin', text: L('حسبتُ هامش الطور على نموذجي مع الزمن الميت للمرحِّل، وأبقيته فوق 25°، لأن التأخير يأكل التخميد.', 'I computed the phase margin on my model including the relay dead time and kept it above 25°, because delay eats damping.'), valid: (d, mg) => d.Kd > 0 && mg && Number.isFinite(mg.pm) && mg.pm >= 25 },
  { id: 'fastKp', text: L('رفعُ $K_p$ يسرّع الاستجابة دائمًا بلا ثمن، فرفعتُه إلى أقصاه.', 'Raising $K_p$ always makes the response faster at no cost, so I raised it as far as it goes.'), valid: () => false },
  { id: 'iAny', text: L('التكامل يزيل كل خطأ دائم، استقرت الحلقة أم لم تستقر.', 'Integral action removes any steady-state error, whether or not the loop is stable.'), valid: () => false },
  { id: 'tfh', text: L('لا بد أن يقصُر زمن مرشّح التفاضل $T_f$ عن دور العيّنة $h$.', 'The derivative filter time $T_f$ must be shorter than the sample period $h$.'), valid: () => false },
];

export function gradeRationale(ids, design, model) {
  const d = sanitizeDesign(design);
  const mg = model ? designMargins(d, model) : null;
  const res = ids.map((id) => { const s = RATIONALE.find((x) => x.id === id); return { id, valid: !!s && !!s.valid(d, mg) }; });
  const good = res.filter((r) => r.valid).length, bad = res.filter((r) => !r.valid).length;
  return { ok: good >= 2 && bad === 0, good, bad, res, pm: mg?.pm };
}

// ---- the infeasible request -------------------------------------------------------------------------
// "Lift the 6 kg crate (heavy end of every range) to 1.5 m and hold it inside ±5 cm by 0.8 s."
export const INFEASIBLE = { kase: { id: 'foreman’s crate', m: 6, J: 0.025, c: 4, tauM: 0.06, delay: 0.06, snagF: 0 }, deadline: 0.8, r: 1.5 };

// The physical-limit demonstration: torque pinned at 8 N·m from t = 0 (nothing can do better).
export function fullTorqueCfg() {
  const base = caseCfg(DESIGN_DEFAULT, INFEASIBLE.kase, { duration: 2 });
  return { ...base, ctrl: { mode: 'manual', manualDelta: U_MAX - TRIM, h: H, Kp: 0, Ki: 0, Kd: 0, bumpless: false }, target: { r0: INFEASIBLE.r } };
}
export function fullTorqueReach() {
  const log = fly(fullTorqueCfg()).log;
  const c = M.crossing(log, INFEASIBLE.r);
  return { t: c ? c.t : null, v: c ? c.v : null, log };
}
// A proposed deadline is accepted if it is at least 20 % beyond the full-torque reach time (the crate
// must also brake to a stop) and not absurdly lax (≤ 4 s).
export function gradeProposal(seconds) {
  const { t } = fullTorqueReach();
  const lo = 1.2 * t;
  return { ok: Number.isFinite(seconds) && seconds >= lo && seconds <= 4, min: lo, reach: t };
}

// ---- teach-back -------------------------------------------------------------------------------------
// Trainee: “The crate overshoots on the light crate because the brake (D) pushes it past the target.
//            Halve Kd.” Evidence comes from two real flights.
export function teachBackRuns(seed) {
  const kase = { ...unseenCases(seed)[0], snagF: 0, id: 'light crate' };
  const a = runCase(TRAINEE_DESIGN, kase, { duration: 5 });
  const b = runCase({ ...TRAINEE_DESIGN, Kd: TRAINEE_DESIGN.Kd / 2 }, kase, { duration: 5 });
  return { kase, a, b };
}

export function teachBackFacts({ a, b }) {
  const lgA = a.log;
  const pkA = M.peak(lgA, { t1: 5 }), pkB = M.peak(b.log, { t1: 5 });
  const climb = lgA.filter((p) => p.t > 0.05 && p.t < pkA.t && p.v > 0.05);
  const dMin = Math.min(...climb.map((p) => p.D)), dMax = Math.max(...climb.map((p) => p.D));
  const atMin = climb.find((p) => p.D === dMin);
  const Ipk = lgA.find((p) => p.t >= pkA.t)?.I ?? 0;
  const P0 = lgA[0].P;
  return { peakA: pkA.y, peakB: pkB.y, tPeak: pkA.t, dMin, dMax, tDmin: atMin?.t, Ipk, P0, satA: M.satDuration(lgA) };
}

export function teachBackOptions(f) {
  return {
    claims: [
      { id: 'right', text: L('المتدرّب مصيب: دفع $D$ الصندوقَ إلى ما بعد الهدف، فإذا قلّ $D$ قلّ التجاوز.', 'The trainee is right: $D$ pushed the crate past the target, so less $D$ means less overshoot.'), ok: false },
      { id: 'brake', text: L('ما فعل $D$ في الصعود إلا أن كبحه. وإنما جاء التجاوز من قفزة الهدف كاملةً في $P$ (ومن مخزون $I$)، وتنصيف $K_d$ ينزع الكبح فيزيد التجاوز.', '$D$ did nothing in the climb but brake it. The overshoot came from the full target step in $P$ (and from the stored $I$); halving $K_d$ removes braking and so increases the overshoot.'), ok: f.dMax <= 0 && f.peakB > f.peakA },
      { id: 'noise', text: L('أخطأ الاثنان: التجاوز من ضجيج القياس.', 'Both are wrong: the overshoot comes from measurement noise.'), ok: false },
    ],
    evidence: [
      { id: 'dneg', text: L(`في أثناء صعود الصندوق بقي $D$ بين $${f.dMin.toFixed(2)}$ و$${f.dMax.toFixed(2)}\\,\\mathrm{N{\\cdot}m}$: لم يصِر موجبًا قط، فلم يدفع إلى أعلى أبدًا.`, `While the crate climbed, $D$ stayed between $${f.dMin.toFixed(2)}$ and $${f.dMax.toFixed(2)}\\,\\mathrm{N{\\cdot}m}$: it never became positive, so it never pushed upward.`), ok: f.dMax <= 0 },
      { id: 'peaks', text: L(`تنصيف $K_d$ رفع القمة من ${f.peakA.toFixed(3)} m إلى ${f.peakB.toFixed(3)} m.`, `Halving $K_d$ raised the peak from ${f.peakA.toFixed(3)} m to ${f.peakB.toFixed(3)} m.`), ok: f.peakB > f.peakA },
      { id: 'pstep', text: L(`عند الإقلاع طلب $P$ وحده $${f.P0.toFixed(2)}\\,\\mathrm{N{\\cdot}m}$ فوق عزم الإمساك: وقعت القفزة كلها (1.5 m) على $P$ دفعةً واحدة.`, `At launch, $P$ alone asked for $${f.P0.toFixed(2)}\\,\\mathrm{N{\\cdot}m}$ on top of the holding torque: the whole step (1.5 m) hit $P$ at once.`), ok: f.P0 > 5 },
      { id: 'dpos', text: L('كان $D$ موجبًا في أثناء الصعود، فزاد العزم.', '$D$ was positive during the climb, so it added torque.'), ok: f.dMax > 0 },
      { id: 'kdless', text: L('تنصيف $K_d$ خفض القمة.', 'Halving $K_d$ lowered the peak.'), ok: f.peakB < f.peakA },
    ],
  };
}

export function gradeTeachBack(claimId, evidenceIds, f) {
  const o = teachBackOptions(f);
  const claim = o.claims.find((c) => c.id === claimId);
  const ev = evidenceIds.map((id) => o.evidence.find((e) => e.id === id)).filter(Boolean);
  const good = ev.filter((e) => e.ok).length, bad = ev.filter((e) => !e.ok).length;
  return { ok: !!claim?.ok && good >= 2 && bad === 0, claimOk: !!claim?.ok, good, bad };
}

// ---- final report -----------------------------------------------------------------------------------
export function examVerdict(r) {
  const items = [
    { id: 'blocks', label: L('رتّبتَ تحديث المتحكم فوافق المنحنى المرجعي', 'You ordered the controller update and it matched the reference trace'), ok: !!r.blocks },
    { id: 'design', label: L(`التصميم المجمَّد يفي بالحدود المعلنة في كل حالة لم ترها (${MAX_REVISIONS === 2 ? 'مراجعتان' : `${MAX_REVISIONS} مراجعات`} على الأكثر)`, `The frozen design meets the published limits on every case you had not seen (at most ${MAX_REVISIONS} revisions)`), ok: !!r.designOk },
    { id: 'rationale', label: L('أسباب الضبط توافق التصميم والنموذج', 'The tuning reasons agree with the design and the model'), ok: !!r.rationale },
    { id: 'failure', label: L('علّمتَ موضع الإخفاق على المنحنى وسمّيتَ سببه', 'You marked where the failure is on the trace and named its cause'), ok: !!r.failure },
    { id: 'revision', label: L('أصلحت المراجعةُ الحالةَ الفاشلة', 'The revision fixed the failing case'), ok: !!r.revision },
    { id: 'infeasible', label: L('الطلب المستحيل: أظهرتَ الحد الفيزيائي واقترحتَ هدفًا ممكنًا', 'The impossible request: you showed the physical limit and proposed a feasible target'), ok: !!r.infeasible },
    { id: 'teach', label: L('شرح المتدرّب: صحّحتَ فهمه ببيّنة من التجارب', 'Teaching the trainee: you corrected their understanding with evidence from the tests'), ok: !!r.teach },
  ];
  return { items, passed: items.every((i) => i.ok), prediction: r.prediction ?? null };
}
