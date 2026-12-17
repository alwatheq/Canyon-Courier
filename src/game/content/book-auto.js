// Book chapters (part: auto, paradigms). Written to the conventions in docs/STYLE_AR.md; see extra.js (F1)
// for a reference chapter. Three chapters on Åström & Hägglund (1995): chapter 6 (the relay auto-tuner,
// pre-tuning, step-test tuning, diagnosis of a sticky valve) and chapter 7 (selector/override control and
// split range; interacting loops and the relative gain array). Every graded answer is computed from a
// simulation: the game engine for single loops, src/game/content/mimo.js for the 2×2 process.

import { h, clear, fmt } from '../../ui/dom.js';
import { fly, predict, choice, numeric, info, bridge, continueBtn } from '../../ui/beats.js';
import { diagnose } from './ch05-08.js';
import { scene, M, fmtN, flyNow } from './common.js';
import * as A from '../../sim/analysis.js';
import * as X from './mimo.js';

const tx = String.raw;
const FONT = '12px "IBM Plex Sans Arabic", system-ui';
const lesson = (say, paras, extra = {}) => info({ say, body: () => paras.map((p) => h('p.lesson', {}, p)), ...extra });
const deg = (r) => (r * 180) / Math.PI;
const fz = (v, d = 3) => (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d);   // no “−0.000”

// ---- shared measurements --------------------------------------------------------------------------
// Relay oscillation read from the true output after t0: amplitude a (half the peak-to-peak), period T
// (between upward crossings of the mid level), switches of u per period, and the relay half-swing d.
export function relayRead(log, t0) {
  const tail = log.filter((p) => p.t >= t0);
  const ys = tail.map((p) => p.y);
  const hi = Math.max(...ys), lo = Math.min(...ys), mid = (hi + lo) / 2;
  const ups = [];
  for (let i = 1; i < tail.length; i++) {
    const p = tail[i - 1], q = tail[i];
    if (p.y < mid && q.y >= mid) ups.push(p.t + ((mid - p.y) / (q.y - p.y)) * (q.t - p.t));
  }
  const T = ups.length > 1 ? (ups.at(-1) - ups[0]) / (ups.length - 1) : NaN;
  // fraction of whole periods spent on the upper relay level
  let on = 0;
  if (ups.length > 1) for (let i = 1; i < tail.length; i++) { const p = tail[i]; if (p.t > ups[0] && p.t <= ups.at(-1) && tail[i - 1].u > tail[i - 1].hover) on += p.t - tail[i - 1].t; }
  let sw = 0;
  for (let i = 1; i < tail.length; i++) if (tail[i].u !== tail[i - 1].u) sw++;
  const us = tail.map((p) => p.u);
  const span = tail.at(-1).t - tail[0].t;
  return { a: (hi - lo) / 2, T, sw, duty: ups.length > 1 ? on / (ups.at(-1) - ups[0]) : NaN, perPeriod: Number.isFinite(T) ? sw / (span / T) : Infinity, d: (Math.max(...us) - Math.min(...us)) / 2, mid };
}
export const kuOf = (q) => (4 * q.d) / (Math.PI * q.a);

// Ultimate gain and period of a process with dead time, from the exact frequency response.
export function ultimate(params, L = 0) {
  const mg = A.margins('process', params, { Kp: 1, Ki: 0, Kd: 0, Tf: 0 }, L);
  return { Ku: mg.gm, Tu: (2 * Math.PI) / mg.w180 };
}

// Oscillation summary between t0 and t1 (diagnosis): amplitude, period and valve jumps.
export function oscOf(log, t0, t1 = Infinity) {
  const seg = log.filter((p) => p.t >= t0 && p.t <= t1);
  const ys = seg.map((p) => p.y);
  const a = (Math.max(...ys) - Math.min(...ys)) / 2, mid = (Math.max(...ys) + Math.min(...ys)) / 2;
  const ups = [];
  for (let i = 1; i < seg.length; i++) if (seg[i - 1].y < mid && seg[i].y >= mid) ups.push(seg[i].t);
  let jumps = 0;
  for (let i = 1; i < seg.length; i++) if (seg[i].uAct !== seg[i - 1].uAct) jumps++;
  return { a, T: ups.length > 1 ? (ups.at(-1) - ups[0]) / (ups.length - 1) : NaN, n: ups.length, jumps };
}

function procCfg(params, ctrl = {}, extra = {}) {
  return { plant: 'process', params: { K: 1, T: 1, n: 3, uMin: -1e6, uMax: 1e6, ...params }, ctrl: { Kp: 0, Ki: 0, Kd: 0, Tf: 0, h: 0.01, hoverBias: 0, ...ctrl }, target: { r0: 0 }, init: { y: 0 }, duration: 30, seed: 1, ...extra };
}
const procScene = (half, lo, hi, o = {}) => scene({ time: 'day', band: half ? { half } : false, yMin: lo, yMax: hi, ...o });

// ---- chapter: auto-tuning and diagnosis (book ch. 6) ----------------------------------------------
// Example 5.2 of the book: G(s) = 1/(s+1)³, K_u = 8, ω_u = √3 (T_u = 2π/√3 = 3.63).
const G3 = { K: 1, T: 1, n: 3 };
const RELAY_H = 0.002;                          // fine sampling, so the relay switches close to the crossing
const relayCfg = (ctrl = {}, extra = {}) => procCfg(G3, { mode: 'relay', relayD: 2, relayHyst: 0, h: RELAY_H, ...ctrl }, { duration: 30, ...extra });
const RELAY_T0 = 15;
const AMP = { lo: 0.05, hi: 0.1 };
const NOISE = { sigma: 0.02, seed: 3 };
const noiseCfg = (eps) => procCfg(G3, { mode: 'relay', relayD: 1, relayHyst: eps, h: 0.01 }, { duration: 60, sensor: { noise: NOISE.sigma }, seed: NOISE.seed });
const NOISE_T0 = 25;
const TU3 = ultimate(G3).Tu;

// Open-loop step test on a process the tuner does not know (pre-tuning, book §6.4).
const STEP_P = { K: 1.6, T: 2, n: 2 }, STEP_L = 1, STEP_T = 2;
const stepCfg = (extra = {}) => procCfg(STEP_P, { hoverBias: 0 }, { actuator: { delay: STEP_L }, schedule: [{ t: STEP_T, path: 'ctrl.hoverBias', value: 1, label: 'خطوة الصمام' }], duration: 40, ...extra });
const fitOf = (run) => A.fitFOPDT(run.log, { tStep: STEP_T, du: 1, window: 1.5 });
export const foxboro = (f) => { const a = (f.K * f.theta) / f.tau; return { a, PB: 120 * a, K: 100 / (120 * a), Ti: 1.5 * f.theta }; };

// Commissioning: a random process, a relay experiment, a rule, and a load test of the closed loop.
function commissionVars(rng) {
  const T = [1, 1.5, 2, 2.5, 3][rng.int(0, 4)];
  const n = rng.int(2, 3);
  const L = Math.round((0.3 + 0.6 * rng.next()) * T * 10) / 10;
  const K = Math.round((0.5 + 2.5 * rng.next()) * 10) / 10;
  return { K, T, n, L };
}
const commP = (v) => ({ K: v.K, T: v.T, n: v.n });
const nice = (x) => { const p = 10 ** Math.floor(Math.log10(x)); const m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
function commRange(v) {
  const { Ku, Tu } = ultimate(commP(v), v.L);
  const sKp = nice(Ku / 10), sKi = nice(Ku / Tu / 16);
  return { Ku, Tu, sKp, sKi };
}
export const commRelayCfg = (v) => { const { Tu } = ultimate(commP(v), v.L); return procCfg(commP(v), { mode: 'relay', relayD: 1, h: 0.02 }, { actuator: { delay: v.L }, duration: Math.ceil(12 * Tu + 10), physicsDt: 0.004 }); };
export const commLoopCfg = (v, ctrl = {}) => { const { Tu } = ultimate(commP(v), v.L); return procCfg(commP(v), { Kp: 0, Ki: 0, h: 0.05, ...ctrl }, { actuator: { delay: v.L }, duration: Math.ceil(Math.max(40, 12 * Tu)), physicsDt: 0.01, disturbances: [{ type: 'load', t0: 1, F: 1 }] }); };
export function decayRatio(log, scale) {
  const ex = M.extrema(log, 0).filter((e) => Math.abs(e.y) > 0.02 * scale);
  if (!ex.length) return 0;
  const first = ex.reduce((m, e) => (Math.abs(e.y) > Math.abs(m.y) ? e : m), ex[0]);
  const next = ex.find((e) => e.t > first.t && Math.sign(e.y) === Math.sign(first.y));
  return next ? next.y / first.y : 0;
}
export function commissionCheck(run, v) {
  const { Ku, Tu } = ultimate(commP(v), v.L);
  const lg = run.log;
  const tail = lg.filter((p) => p.t >= run.cfg.duration * 0.8);
  const endErr = Math.max(...tail.map((p) => Math.abs(p.y)));
  const iae = M.iae(lg), iaeMax = (4 * Tu) / Ku;
  const dr = decayRatio(lg, v.K);
  const c = run.cfg.ctrl;
  const ms = c.Kp > 0 || c.Ki > 0 ? A.margins('process', commP(v), { Kp: c.Kp, Ki: c.Ki, Kd: 0, Tf: 0 }, v.L).Ms : NaN;
  const ok = Number.isFinite(endErr) && endErr <= 0.03 * v.K && iae <= iaeMax && dr <= 0.35;
  return { ok, endErr, iae, iaeMax, dr, ms, Ku, Tu };
}

// Diagnosis: one loop, three possible causes of the same oscillation (book §6.7, Figure 6.12).
const DP = { K: 1, T: 1, n: 1, uMin: 0, uMax: 2 }, DL = 0.5, DH = 0.05;
export function diagCfg(id) {
  const c = procCfg(DP, { Kp: 0.4, Ki: 0.4, h: DH, aw: 'conditional' }, { actuator: { delay: DL }, target: { r0: 1 }, init: { y: 0.93, I: 0.9 }, duration: 300, physicsDt: 0.005 });
  if (id === 'stiction') c.actuator.stiction = 0.1;
  if (id === 'external') c.disturbances = [{ type: 'sine', A: 0.15, f: 0.05 }];
  if (id === 'tuning') c.ctrl = { ...c.ctrl, Kp: 4.4, Ki: 1.5 };
  c.meta = { caseId: id };
  return c;
}
const DIAG_T0 = 150;
const kOf = (t) => Math.round(t / DH);
export const DIAG_EXPERIMENTS = [
  {
    id: 'manual', label: 'حوِّل المتحكم إلى اليدوي وثبِّت الأمر', cost: 1,
    run(cfg, run, fv) {
      const seg = run.log.filter((p) => p.t >= 100 && p.t < DIAG_T0);
      const mu = seg.reduce((s, p) => s + p.u, 0) / seg.length;
      const r = flyNow(cfg, [{ type: 'manual', delta: mu, k: kOf(DIAG_T0) }, { type: 'param', path: 'ctrl.mode', value: 'manual', k: kOf(DIAG_T0), label: 'يدوي' }]);
      const before = oscOf(run.log, 100, DIAG_T0), after = oscOf(r.log, 200);
      if (fv) { fv.o.compare = () => [{ log: r.log, color: '#c9a7ff', dash: [6, 4], label: 'في اليدوي من 150 s' }]; fv.dirty = true; }
      return after.a > 0.3 * before.a
        ? { cls: 'persists', text: `ثبّتُّ الأمر على ${fmtN(mu, 3)} من 150 s، فبقي الاهتزاز: سعته ${fmtN(after.a, 3)} بعد التحويل (كانت ${fmtN(before.a, 3)})، ودوره ${fmtN(after.T, 1)} s. فالاهتزاز يأتي من خارج الحلقة.` }
        : { cls: 'stops', text: `ثبّتُّ الأمر على ${fmtN(mu, 3)} من 150 s، فسكن المخرج: سعته ${fmtN(after.a, 3)} بعد التحويل (كانت ${fmtN(before.a, 3)}). فالاهتزاز يولد داخل الحلقة.` };
    },
  },
  {
    id: 'valve', label: 'اختبار الصمام بخطوات صغيرة (في اليدوي)', cost: 1,
    run(cfg) {
      // Open loop from rest at u = 1: six steps of +0.03, ten seconds apart, the valve position logged.
      const c = JSON.parse(JSON.stringify(cfg));
      c.ctrl = { ...c.ctrl, mode: 'manual', manualDelta: 1 }; c.disturbances = []; c.init = { y: 1, I: 0 }; c.duration = 80;
      const ev = []; for (let i = 1; i <= 6; i++) ev.push({ type: 'manual', delta: 1 + 0.03 * i, k: kOf(10 * i) });
      const r = flyNow(c, ev);
      const seg = r.log.filter((p) => p.t >= 5);
      let moves = 0; for (let i = 1; i < seg.length; i++) if (seg[i].uAct !== seg[i - 1].uAct) moves++;
      const dy = r.log.at(-1).y - M.at(r.log, 9).y;
      return moves < 6
        ? { cls: 'sticks', text: `رفعتُ الأمر ست مرات، كل مرة 0.03. لم يتحرك الصمام إلا ${moves === 1 ? 'مرة واحدة' : moves === 2 ? 'مرتين' : `${moves} مرات`}، يثبت ثم يقفز. والمخرج تغيّر ${fmtN(dy, 3)} كله في قفزات.` }
        : { cls: 'follows', text: `رفعتُ الأمر ست مرات، كل مرة 0.03، فتبعه الصمام في كل مرة (${moves} حركات)، وارتفع المخرج ${fmtN(dy, 3)} بخطوات متساوية.` };
    },
  },
  {
    id: 'detune', label: 'أنصِف الكسبين (ما يفعله ضابط آلي)', cost: 2,
    run(cfg, run, fv) {
      const c = JSON.parse(JSON.stringify(cfg));
      c.ctrl = { ...c.ctrl, Kp: c.ctrl.Kp / 2, Ki: c.ctrl.Ki / 2 };
      const r = flyNow(c);
      const a0 = oscOf(run.log, DIAG_T0), a1 = oscOf(r.log, DIAG_T0);
      if (fv) { fv.o.compare = () => [{ log: r.log, color: '#c9a7ff', dash: [6, 4], label: 'بنصف الكسبين' }]; fv.dirty = true; }
      if (a1.a < 0.3 * a0.a) return { cls: 'vanishes', text: `بنصف الكسبين زال الاهتزاز: سعته ${fmtN(a1.a, 3)} (كانت ${fmtN(a0.a, 3)}).` };
      if (Math.abs(a1.T - a0.T) < 0.15 * a0.T) return { cls: 'same-period', text: `بنصف الكسبين بقي الاهتزاز بدوره نفسِه تقريبًا: ${fmtN(a1.T, 1)} s (كان ${fmtN(a0.T, 1)} s)، وسعته ${fmtN(a1.a, 3)}.` };
      return { cls: 'slower', text: `بنصف الكسبين بقي الاهتزاز وطال دوره: ${fmtN(a1.T, 1)} s بدل ${fmtN(a0.T, 1)} s، وسعته ${fmtN(a1.a, 3)} (كانت ${fmtN(a0.a, 3)}).` };
    },
  },
];
export const DIAG_CAUSES = [
  { id: 'stiction', text: 'احتكاك سكوني في الصمام: الصيانة لا إعادة الضبط' },
  { id: 'external', text: 'اضطراب دوري من خارج الحلقة: ابحث عن مصدره أو غذِّه أماميًّا' },
  { id: 'tuning', text: 'الضبط نفسه: الكسب أكبر مما تحتمله الحلقة' },
];
const DIAG_WHY = {
  stiction: (run) => { const o = oscOf(run.log, DIAG_T0); return tx`الصمام يثبت حتى يبلغ الفرق بين الأمر وموضعه حدّ الاحتكاك، ثم يقفز. ففي هذه الطيرة قفز ${o.jumps} مرة في آخر ${300 - DIAG_T0} s، والأمر $u$ يصعد وينزل كأسنان المنشار. والضبط لا يُصلحه: إنقاص الكسب يطيل الدور ولا يُسكن الاهتزاز.`; },
  external: (run) => { const o = oscOf(run.log, DIAG_T0); return `دور الاهتزاز ${fmtN(o.T, 1)} s ثابتٌ مهما فعلت بالمتحكم، لأنه دور الاضطراب نفسه. والكتاب يقول: أزِل المصدر، فإن لم تقدر فقِسه وغذِّه أماميًّا، فإن لم تقدر فخفِّف أثره بالضبط.`; },
  tuning: (run) => { const o = oscOf(run.log, DIAG_T0); return tx`الكسب التناسبي $4.4$ فوق الكسب الحرج لهذه العملية (نحو ${fmtN(ultimate(DP, DL).Ku, 2)})، فالحلقة غير مستقرة ويحدّ الصمامُ بين حدّيه الاهتزازَ (سعته ${fmtN(o.a, 2)}). هنا وحده ينفع إنقاص الكسب.`; },
};
function diagBeat(slot) {
  return diagnose({
    caseOf: (ctx) => { const id = ctx.vars.order[slot]; return { id, cfg: diagCfg(id), why: DIAG_WHY[id] }; },
    say: () => `الحلقة ${slot + 1} من 3 في محطة الضخ. يشكو المشغِّل: «المخرج يهتز حول المرجع منذ الصباح». أهو الصمام، أم شيء من خارج الحلقة، أم الضبط؟`,
    experiments: DIAG_EXPERIMENTS,
    causes: DIAG_CAUSES,
  });
}

export const AUTOTUNE = {
  id: 'autotune', num: null, title: 'الضبط بضغطة زر', place: 'محطة الضخ',
  skill: 'المضبِّط الآلي بالمرحِّل (الكسب الحرج والدور الحرج من الدورة الحدّية)، وهامش التبديل أمام الضجيج، والضبط التمهيدي باختبار الخطوة، وتشغيل حلقات مجهولة، وتشخيص الصمام اللاصق قبل الضبط.',
  missions: [
    {
      id: 'at-relay', title: 'المرحِّل يقيس العملية',
      outro: 'قستَ الكسب الحرج والدور الحرج بتجربة واحدة، ولم تعرف عن العملية شيئًا قبلها.',
      explain: {
        show: (c, s) => tx`المرحِّل يرسل $u = ${(s.u ?? 0).toFixed(2)}$، والمخرج $y = ${(s.y ?? 0).toFixed(3)}$. يقلب المرحِّل إشارته كلما عبر الخطأ الصفر.`,
        derive: [
          tx`**الضبط الآلي** (auto-tuning) في الكتاب (الفصل 6) ثلاث خطوات: أن تُحدث في العملية اضطرابًا، ثم تقيس جوابها، ثم تحسب منه معاملات المتحكم. والمضبِّط بالمرحِّل يفصل المتحكم PID مؤقتًا ويضع مكانه مرحِّلًا: $u = +d$ إذا كان الخطأ موجبًا، و$u = -d$ إذا كان سالبًا.`,
          tx`**التوافقية الأولى.** إشارة المرحِّل موجة مربعة بين $+d$ و$-d$ دورها $T$. أقرب جيب إليها $b_1 \sin\omega t$ حيث $\omega = 2\pi/T$، ومعامله تكامل: $$\begin{aligned} b_1 &= \frac{2}{T}\int_0^T u(t)\sin\omega t\,dt = \frac{4d}{T}\int_0^{T/2}\sin\omega t\,dt \\ &= \frac{4d}{T}\cdot\frac{2}{\omega} = \frac{4d}{\pi}. \end{aligned}$$ (الاستعمال الثاني لتكامل الجيب: $\int_0^{T/2}\sin\omega t\,dt = \frac{1 - \cos\pi}{\omega} = \frac{2}{\omega}$.)`,
          tx`**لماذا الدور الحرج؟** العملية تُضعف التوافقيات العليا ($3\omega$، $5\omega$، …) أكثر مما تُضعف الأولى، فيخرج $y$ قريبًا من جيب سعته $a$. والمخرج يعاكس المدخل في الطور (المرحِّل يقلب حين يعبر $y$ الصفر)، فالحلقة تهتز عند التردد الذي يتأخر فيه طور العملية $180^\circ$، وهو التردد الحرج $\omega_u$. وكسب العملية هناك نسبة السعتين: $$\begin{gathered} |G(i\omega_u)| \approx \frac{a}{4d/\pi} = \frac{\pi a}{4d} \\ \Longrightarrow\quad K_u = \frac{1}{|G(i\omega_u)|} \approx \frac{4d}{\pi a},\qquad T_u \approx T_{osc}. \end{gathered}$$`,
          tx`**تقريب لا مساواة.** $y$ ليس جيبًا خالصًا، فقمته أعلى قليلًا من سعة توافقيته الأولى، فيخرج $K_u$ المقدَّر أقل قليلًا من الحقيقي. وللمرحِّل أيضًا أن يقلب عند العيّنة التالية للعبور، لا عند العبور نفسه. لذلك نأخذ العيّنات هنا كل $2\,\mathrm{ms}$. وعلى $G(s) = \frac{1}{(s+1)^3}$ الكسب الحرج الصحيح $K_u = 8$ والدور $T_u = \frac{2\pi}{\sqrt 3} = 3.63\,\mathrm{s}$.`,
          tx`**السعة المعلومة.** العملية خطية، فإذا ضاعفتَ $d$ تضاعف $a$ وبقيت نسبتهما. لذلك لا يحتاج المضبِّط قبل التجربة إلا قيمة أولى لـ $d$، ثم يعدّلها حتى تقع السعة $a$ في الحدود التي يحتملها الإنتاج (الكتاب، الفقرة 6.4).`,
        ],
      },
      beats: [
        lesson('محطة الضخ في أسفل الوادي. فيها عشرات الحلقات، ولا يعرف أحدٌ نماذجها. والمضبِّط الآلي يقيس كل حلقة بتجربة قصيرة ثم يحسب ضبطها.', [
          tx`**الضبط الآلي** (auto-tuning): أن يضبط المتحكم نفسه إذا طلبتَ منه، بضغطة زر. يجري ذلك في ثلاث خطوات: يُحدث في العملية اضطرابًا، ثم يقيس جوابها، ثم يحسب المعاملات.`,
          tx`عرفتَ تجربة **التغذية الراجعة بالمرحِّل** (relay feedback) في فصل «المرحِّل يجد الحد»: $u = \pm d$ بحسب إشارة الخطأ، فتدخل الحلقة في **دورة حدّية**، ومنها $K_u \approx \frac{4d}{\pi a}$ و$T_u \approx T_{osc}$. والمضبِّط بالمرحِّل (relay auto-tuner) يجري هذه التجربة بنفسه، فعليه أن يقرر ما كان المجرِّب يقرره: كم تكون $d$، ومتى يثق بالقراءة.`,
          tx`والإنتاج لا يحتمل كل اهتزاز. فالمضبِّط يُعطى حدًّا للسعة، ويعدّل $d$ حتى تقع $a$ فيه. الاشتقاق في «اشرح لي هذه الطيرة ← الاشتقاق».`,
        ]),
        fly({
          say: tx`العملية تحتمل اهتزازًا صغيرًا لا غير: سعة المخرج يجب ألا تتجاوز $0.10$. وتحت $0.05$ يضيع الاهتزاز في ضجيج المصنع. اختر **سعة المرحِّل** $d$.`,
          objective: tx`سعة المخرج $a$ بين $0.05$ و$0.10$ بعد $${RELAY_T0}\,\mathrm{s}$.`,
          setup: () => ({ cfg: relayCfg(), scene: procScene(AMP.hi, -0.45, 0.45), params: [{ id: 'relayD', min: 0.1, max: 3, step: 0.1, unit: '' }], panels: ['height', 'thrust'], showMeasured: false }),
          check: (run) => {
            const q = relayRead(run.log, RELAY_T0);
            const ok = q.a >= AMP.lo && q.a <= AMP.hi;
            return { ok, msg: tx`بسعة مرحِّل $d = ${q.d.toFixed(2)}$ اهتز المخرج بسعة $a = ${q.a.toFixed(4)}$ ودور $${q.T.toFixed(2)}\,\mathrm{s}$. ${ok ? 'في الحدود.' : q.a > AMP.hi ? 'الاهتزاز أكبر مما يحتمله الإنتاج: أنقِص d.' : 'الاهتزاز أصغر من أن يُقرأ فوق الضجيج: زِد d.'}` };
          },
          record: 'control', deliver: false,
        }),
        numeric({
          say: 'من طيرتك الناجحة: اقرأ السعة على الراسم، أو خذها من رسالة الطيرة.',
          question: tx`احسب الكسب الحرج المقدَّر $K_u \approx \frac{4d}{\pi a}$.`,
          value: (ctx) => kuOf(relayRead(ctx.lastRun.log, RELAY_T0)), tol: { rel: 0.03 }, unit: '', digits: 2,
          hints: (ctx) => { const q = relayRead(ctx.lastRun.log, RELAY_T0); return [tx`$d = ${q.d.toFixed(2)}$ و$a = ${q.a.toFixed(4)}$.`, tx`$\frac{4 \times ${q.d.toFixed(2)}}{\pi \times ${q.a.toFixed(4)}}$.`]; },
          solution: (ctx, v) => tx`$K_u \approx ${v.toFixed(2)}$. والكسب الحرج الصحيح لهذه العملية $8$ (من دالة تحويلها)، فالخطأ ${fmtN(100 * (v - 8) / 8, 1)} %.`,
        }),
        numeric({
          question: tx`وما الدور الحرج المقدَّر $T_u \approx T_{osc}$ بالثانية؟`,
          value: (ctx) => relayRead(ctx.lastRun.log, RELAY_T0).T, tol: { rel: 0.04 }, unit: 's', digits: 2,
          hints: () => ['قِس الزمن بين قمتين متتاليتين للمخرج على الراسم، أو عُدّ عدة أدوار واقسم.'],
          solution: (ctx, v) => tx`$T_{osc} \approx ${v.toFixed(2)}\,\mathrm{s}$. والدور الحرج الصحيح $\frac{2\pi}{\sqrt 3} = ${TU3.toFixed(2)}\,\mathrm{s}$.`,
        }),
        choice({
          question: tx`الكسب الحرج الصحيح $8$، وتقديرك من المرحِّل أقل منه قليلًا. لماذا؟`,
          options: [
            { id: 'harm', text: 'المخرج ليس جيبًا خالصًا: قمته أعلى من سعة توافقيته الأولى، والمعادلة تفترض جيبًا' },
            { id: 'noise', text: 'ضجيج الحساس' },
            { id: 'small', text: 'سعة المرحِّل صغيرة، والتجربة الأكبر أصدق' },
          ],
          answer: 'harm',
          feedback: (ctx, id) => (id === 'harm' ? tx`نعم. $\frac{4d}{\pi}$ سعة التوافقية الأولى للموجة المربعة، والعملية تُمرّر شيئًا من التوافقية الثالثة فتعلو القمة. فيكبر $a$ المقيس ويصغر $K_u$. ويكبر هذا الخطأ في عملية من الرتبة الأولى مع زمن ميت، لأن مخرجها بعيد عن الجيب: على $\frac{e^{-s}}{1+s}$ يخرج التقدير أقل من الصحيح بنحو 11 % (حساب المحاكي، لا رقم من الكتاب).` : id === 'noise' ? 'لا ضجيج على الحساس في هذه الطيرة.' : 'العملية خطية: نسبة السعتين لا تتغير بتغيّر d. ستراه في الخطوة التالية.'),
          record: 'explanation',
        }),
        predict({
          id: 'relay-load', askBefore: true,
          say: (ctx) => { ctx.store.relayBase = ctx.lastRun; const d = relayRead(ctx.lastRun.log, RELAY_T0).d; return tx`أعِد التجربة بسعتك $d = ${d.toFixed(2)}$، غير أنّ حملًا قدره $${(0.15 * d).toFixed(2)}$ يدخل العملية عند $t = 10\,\mathrm{s}$، في وسط التجربة.`; },
          setup: (ctx) => { const base = ctx.store.relayBase ?? ctx.lastRun; ctx.store.relayBase = base; const d = relayRead(base.log, RELAY_T0).d; return { cfg: relayCfg({ relayD: d }, { disturbances: [{ type: 'load', t0: 10, F: 0.15 * d }] }), scene: procScene(AMP.hi, -0.45, 0.45), panels: ['height', 'thrust'], showMeasured: false }; },
          question: 'ماذا يصنع الحمل بالدورة الحدّية؟',
          options: [
            { id: 'asym', text: 'تبقى، غير أنّ المرحِّل يطيل البقاء على جانب واحد: يختلف نصفا الدور' },
            { id: 'same', text: 'لا يتغير شيء: المرحِّل لا يرى الحمل' },
            { id: 'stops', text: 'يتوقف الاهتزاز' },
          ],
          outcome: (run) => { const q = relayRead(run.log, RELAY_T0); return q.sw === 0 ? 'stops' : Math.abs(q.duty - 0.5) > 0.04 ? 'asym' : 'same'; },
          reveal: (ctx, run) => { const q0 = relayRead((ctx.store.relayBase ?? run).log, RELAY_T0), q = relayRead(run.log, RELAY_T0); return tx`بلا حمل قضى المرحِّل ${fmtN(100 * q0.duty, 0)} % من الدور على $+d$. مع الحمل: ${fmtN(100 * q.duty, 0)} %، والدور $${q.T.toFixed(2)}\,\mathrm{s}$ (كان $${q0.T.toFixed(2)}$). الحمل يطرح من مدخل العملية، فيحتاج المرحِّل زمنًا أطول على $+d$ ليعيد المخرج إلى المرجع. والمضبِّط يرى النصفين مختلفين فيعرف أن حملًا دخل، فيُزيح مستوى المرحِّل $u = b \pm d$ حتى يتساويا، أو يعيد التجربة.`; },
        }),
      ],
    },
    {
      id: 'at-noise', title: 'الضجيج وهامش التبديل',
      outro: 'عرفتَ ثمن هامش التبديل: يحمي التجربة من الضجيج، ويطيل الدور المقيس.',
      explain: {
        show: (c, s) => tx`القياس المشوَّش $y_m = ${(s.ym ?? 0).toFixed(3)}$، وهامش التبديل $\varepsilon = ${(c.lastRun?.cfg.ctrl.relayHyst ?? 0).toFixed(2)}$. لا يقلب المرحِّل حتى يخرج الخطأ عن $\pm\varepsilon$.`,
        derive: [
          tx`**الضجيج يقلب المرحِّل.** قرب العبور يكون الخطأ صغيرًا، فيكفي الضجيج ليغيّر إشارته مرات في عيّنات قليلة. فيرتعش المرحِّل، ويضيع الدور الذي نريد قياسه.`,
          tx`**هامش التبديل** (hysteresis) $\varepsilon$: يقلب المرحِّل إلى $+d$ إذا صار $e > \varepsilon$، وإلى $-d$ إذا صار $e < -\varepsilon$، ويبقى على حاله بينهما. فلا يقلبه الضجيج إلا إن تجاوز $\varepsilon$. وفي المضبِّطات التجارية يُحسب $\varepsilon$ من مستوى الضجيج المقيس قبل التجربة.`,
          tx`**ثمنه.** يقلب المرحِّل متأخرًا: حين يبلغ الجيب $a\sin\theta = \varepsilon$، أي بعد زاوية $\theta = \arcsin(\varepsilon/a)$. فالتوافقية الأولى للمرحِّل تسبق المخرج بأقل من نصف دورة، والحلقة تهتز حيث يتأخر طور العملية $180^\circ - \arcsin(\varepsilon/a)$ لا $180^\circ$. وطور العملية يتأخر أكثر كلما علا التردد، فهذا تردد أدنى ودور أطول.`,
          tx`**الدالة الواصفة** (describing function) للمرحِّل ذي الهامش (الكتاب، المعادلة 2.39، أعيد بناؤها من نص ممسوح): $$-\frac{1}{N(a)} = -\frac{\pi}{4d}\left(\sqrt{a^2 - \varepsilon^2} + i\,\varepsilon\right).$$ أي: التجربة تجد نقطة الاستجابة الترددية التي كسبها $\frac{\pi a}{4d}$ وطورها $-180^\circ + \arcsin(\varepsilon/a)$. هي نقطة صحيحة على منحنى العملية، غير أنها ليست النقطة الحرجة.`,
        ],
      },
      beats: [
        lesson('في المصنع ضجيج على كل حساس. والمرحِّل يقرر من إشارة الخطأ وحدها، فانظر ماذا يصنع الضجيج به.', [
          tx`**ضجيج القياس** (measurement noise): اهتزاز سريع عشوائي في القراءة لا يقابله تغيّر في العملية. هنا انحرافه المعياري $\sigma = ${NOISE.sigma}$.`,
          tx`**هامش التبديل** $\varepsilon$ عرفتَه في الترموستات (الباب الأول): لا يقلب المرحِّل حتى يخرج الخطأ عن $\pm\varepsilon$.`,
        ]),
        predict({
          id: 'noise-chatter', askBefore: true,
          say: tx`العملية نفسها $\frac{1}{(s+1)^3}$، والمرحِّل $d = 1$ بلا هامش، والضجيج $\sigma = ${NOISE.sigma}$.`,
          setup: () => ({ cfg: noiseCfg(0), scene: procScene(false, -0.5, 0.5), panels: ['height', 'thrust'], showMeasured: true }),
          question: 'كم مرة يقلب المرحِّل إشارته في الدور الواحد؟',
          options: [{ id: 'clean', text: 'مرتين، كما في التجربة بلا ضجيج' }, { id: 'chatter', text: 'مرات كثيرة: يرتعش عند كل عبور' }, { id: 'never', text: 'لا يقلب أبدًا' }],
          outcome: (run) => { const q = relayRead(run.log, NOISE_T0); return q.sw === 0 ? 'never' : q.perPeriod > 3 ? 'chatter' : 'clean'; },
          reveal: (ctx, run) => { const q = relayRead(run.log, NOISE_T0); return tx`قلب المرحِّل ${q.sw} مرة بعد $${NOISE_T0}\,\mathrm{s}$، أي نحو ${q.perPeriod.toFixed(1)} مرة في الدور الواحد بدل مرتين. كل عبور صار رزمة من القلبات، وكل قلبة طرقة على الصمام.`; },
        }),
        fly({
          say: tx`اختر **هامش التبديل** $\varepsilon$: نظيفًا يقلب مرتين في الدور، وصغيرًا لا يطيل الدور كثيرًا.`,
          objective: tx`قلبتان في الدور (2.3 على الأكثر)، والدور المقيس دون $1.15\,T_u = ${(1.15 * TU3).toFixed(2)}\,\mathrm{s}$.`,
          setup: () => ({ cfg: noiseCfg(0), scene: procScene(false, -0.5, 0.5), params: [{ id: 'relayHyst', min: 0, max: 0.3, step: 0.01, unit: '' }], panels: ['height', 'thrust'], showMeasured: true }),
          check: (run) => {
            const q = relayRead(run.log, NOISE_T0), eps = run.cfg.ctrl.relayHyst;
            const clean = q.perPeriod <= 2.3, short = q.T <= 1.15 * TU3;
            return { ok: clean && short, msg: tx`$\varepsilon = ${eps.toFixed(2)}$: ${q.perPeriod.toFixed(1)} قلبة في الدور، والدور $${q.T.toFixed(2)}\,\mathrm{s}$ (الحرج $${TU3.toFixed(2)}$)، والسعة $${q.a.toFixed(3)}$. ${!clean ? 'ما زال الضجيج يقلبه: وسِّع الهامش.' : !short ? 'نظيف، غير أنّ الهامش أطال الدور كثيرًا: ضيِّقه.' : 'نظيف وقريب.'}` };
          },
          record: 'control', deliver: false,
        }),
        choice({
          question: 'لماذا طال الدور المقيس حين وسّعتَ الهامش؟',
          options: [
            { id: 'late', text: 'يقلب المرحِّل متأخرًا بعد العبور، فتهتز الحلقة حيث يتأخر طور العملية أقل من 180°، أي عند تردد أدنى' },
            { id: 'gain', text: 'الهامش يُنقص كسب العملية' },
            { id: 'noise', text: 'الضجيج يُبطئ العملية' },
          ],
          answer: 'late',
          feedback: (ctx, id) => (id === 'late' ? tx`نعم. التأخر زاويته $\arcsin(\varepsilon/a)$. والمخرج المقدَّر من هذه التجربة ليس $T_u$ بل دور نقطة أخرى على منحنى العملية. والكتاب ينبّه: الهامش يحمي من الضجيج ويُطيل الدور، فيبالغ في تقدير $T_u$.` : 'العملية لم تتغير. الذي تغيّر لحظة قلب المرحِّل.'),
          record: 'explanation',
        }),
        numeric({
          say: 'احسب الطور الذي تقيسه تجربتك فعلًا.',
          question: (ctx) => { const q = relayRead(ctx.lastRun.log, NOISE_T0); return tx`$\varepsilon = ${ctx.lastRun.cfg.ctrl.relayHyst.toFixed(2)}$ و$a = ${q.a.toFixed(4)}$. كم درجة يتقدّم بها طور النقطة المقيسة على $-180^\circ$؟ أي $\arcsin(\varepsilon/a)$ بالدرجات.`; },
          value: (ctx) => deg(Math.asin(ctx.lastRun.cfg.ctrl.relayHyst / relayRead(ctx.lastRun.log, NOISE_T0).a)), tol: { abs: 0.6 }, unit: '°', digits: 1,
          hints: () => [tx`$\arcsin$ تعطي الزاوية بالراديان، فاضربها في $\frac{180}{\pi}$.`],
          solution: (ctx, v) => tx`$\arcsin(\varepsilon/a) = ${v.toFixed(1)}^\circ$، فالنقطة المقيسة طورها نحو $${(-180 + v).toFixed(1)}^\circ$.`,
          after: (ctx) => { const q = relayRead(ctx.lastRun.log, NOISE_T0); const w = (2 * Math.PI) / q.T; return tx`وطور العملية الحقيقي عند تردد اهتزازك $\omega = ${w.toFixed(3)}\,\mathrm{rad/s}$ هو $-3\arctan\omega = ${(-3 * deg(Math.atan(w))).toFixed(1)}^\circ$. يقترب منه التقريب، والضجيج يزيد الفرق.`; },
        }),
      ],
    },
    {
      id: 'at-step', title: 'الضبط التمهيدي باختبار الخطوة',
      outro: 'رأيتَ ما يطلبه اختبار الخطوة قبل أن يبدأ، وما يفسده.',
      explain: {
        show: (c, s) => tx`الصمام $u = ${(s.u ?? 0).toFixed(2)}$ (خطوة إلى $1$ عند $${STEP_T}\,\mathrm{s}$)، والمخرج $y = ${(s.y ?? 0).toFixed(3)}$.`,
        derive: [
          tx`**الطرق العابرة** (الكتاب، الفقرة 6.4): خطوة أو نبضة في مدخل العملية، ثم نموذج من الجواب. وتشترط ثلاثة: أن تكون العملية مستقرة (أو تُستعمل نبضة إن كان فيها تكامل)، وأن تكون في **سكون** حين يبدأ الاختبار، وأن يختار المشغِّل قبله **مقدار الخطوة** و**مدة التجربة**.`,
          tx`**المقدار**: كبير ليظهر فوق الضجيج، وصغير لئلا يفسد الإنتاج ويبقى السلوك خطيًّا. ولا يُختار المقدار المناسب دون معرفة كسب العملية، فلا بد أن يقرره المشغِّل. **المدة**: لا تعرف أن الجواب استقر حتى تعرف ثوابت العملية الزمنية، وهي المجهول الذي تبحث عنه.`,
          tx`**النموذج**: كسب ساكن $K_p$ وزمن ميت ظاهري $L$ وثابت زمني $T$ (الرتبة الأولى مع زمن ميت). نطابقه هنا بطريقة النقطتين: $T = 1.5\,(t_{63} - t_{28})$ و$L = t_{63} - T$ مقيسين من لحظة الخطوة.`,
          tx`**قاعدة الضبط التمهيدي في Foxboro EXACT** (الكتاب، المعادلة 6.2، بصورة المتحكم المتسلسل): $$\begin{gathered} PB = 120\,\frac{K_p L}{T}\ [\%], \\ T_i = 1.5\,L,\qquad T_d = \frac{T_i}{6}. \end{gathered}$$ و**نطاق التناسب** (proportional band) $PB$ صورة أخرى للكسب: $K = \frac{100}{PB}$. فالكسب $K = \frac{100}{120\,a}$ حيث $a = \frac{K_p L}{T}$.`,
          tx`**الاضطراب أثناء الاختبار.** الحمل يدخل مع الصمام في المدخل نفسه، فيرى المطابِق جواب الخطوة وجواب الحمل مجموعين، وينسب الأثرين كليهما إلى الخطوة.`,
        ],
      },
      beats: [
        lesson('قبل المرحِّل كانت المضبِّطات تفتح الصمام خطوةً وتقرأ الجواب. هذا **الضبط التمهيدي** (pre-tuning): ضبط أول يُغلق به الحلقة، ثم يتحسن بعده.', [
          tx`**الضبط التمهيدي**: ضبط أول تُغلق به الحلقة إغلاقًا مقبولًا، قبل أن يعمل مضبِّط أدق أو متحكم تكيّفي. والكتاب يذكر أن المضبِّطات الأذكى تحتاج معرفة أولى أكثر، فأُضيف إليها الضبط التمهيدي بعد ذلك.`,
          tx`ستفتح الصمام خطوة من $0$ إلى $1$ عند $t = ${STEP_T}\,\mathrm{s}$ على عملية لا تعرفها، ثم يطابق المضبِّط الجواب بنموذج الرتبة الأولى مع زمن ميت.`,
        ]),
        fly({
          say: tx`الصمام يقفز من $0$ إلى $1$ عند $${STEP_T}\,\mathrm{s}$، والعملية ساكنة قبلها. أقلِع.`,
          objective: 'شغّل الاختبار حتى نهايته.',
          setup: () => ({ cfg: stepCfg(), scene: procScene(false, -0.2, 2), panels: ['height', 'thrust'], showMeasured: false }),
          check: (run) => { const f = fitOf(run); return { ok: true, msg: tx`طابق المضبِّط الجواب: $K_p = ${f.K.toFixed(2)}$، $L = ${f.theta.toFixed(2)}\,\mathrm{s}$، $T = ${f.tau.toFixed(2)}\,\mathrm{s}$.` }; },
          deliver: false,
        }),
        numeric({
          say: 'احسب ضبط Foxboro التمهيدي من نموذج طيرتك.',
          question: (ctx) => { const f = fitOf(ctx.lastRun); return tx`$K_p = ${f.K.toFixed(2)}$، $L = ${f.theta.toFixed(2)}\,\mathrm{s}$، $T = ${f.tau.toFixed(2)}\,\mathrm{s}$. ما الكسب $K = \frac{100}{PB}$ حيث $PB = 120\,\frac{K_p L}{T}$؟`; },
          value: (ctx) => foxboro(fitOf(ctx.lastRun)).K, tol: { rel: 0.03 }, unit: '', digits: 2,
          hints: (ctx) => { const fx = foxboro(fitOf(ctx.lastRun)); return [tx`$a = \frac{K_p L}{T} = ${fx.a.toFixed(3)}$.`, tx`$PB = 120 \times ${fx.a.toFixed(3)} = ${fx.PB.toFixed(1)}\,\%$.`]; },
          solution: (ctx, v) => { const fx = foxboro(fitOf(ctx.lastRun)); return tx`$PB = ${fx.PB.toFixed(1)}\,\%$، فإن $K = \frac{100}{${fx.PB.toFixed(1)}} = ${v.toFixed(2)}$، و$T_i = 1.5\,L = ${fx.Ti.toFixed(2)}\,\mathrm{s}$.`; },
        }),
        predict({
          id: 'step-load', askBefore: true,
          say: tx`الاختبار نفسه، غير أنّ حملًا قدره $0.3$ يدخل العملية عند $t = 8\,\mathrm{s}$، في وسط الاختبار، ولا يعلم به المضبِّط.`,
          setup: () => ({ cfg: stepCfg({ disturbances: [{ type: 'load', t0: 8, F: 0.3 }] }), scene: procScene(false, -0.2, 2), panels: ['height', 'thrust'], showMeasured: false }),
          question: 'ماذا يصنع الحمل بالكسب الساكن الذي يقدّره المضبِّط؟',
          options: [{ id: 'low', text: 'يخرج أصغر من الحقيقي' }, { id: 'same', text: 'لا يتغير: الخطوة هي هي' }, { id: 'high', text: 'يخرج أكبر من الحقيقي' }],
          outcome: (run) => { const k0 = fitOf(flyNow(stepCfg())).K; const k1 = fitOf(run)?.K ?? 0; return Math.abs(k1 - k0) < 0.03 * k0 ? 'same' : k1 < k0 ? 'low' : 'high'; },
          reveal: (ctx, run) => { const f0 = fitOf(flyNow(stepCfg())), f1 = fitOf(run); return tx`بلا حمل: $K_p = ${f0.K.toFixed(2)}$. مع الحمل: $K_p = ${f1.K.toFixed(2)}$، أي خطأ ${fmtN(100 * (f1.K - f0.K) / f0.K, 0)} %. وتغيّر معه $L$ و$T$، فصار كسب Foxboro $${foxboro(f1).K.toFixed(2)}$ بدل $${foxboro(f0).K.toFixed(2)}$. نسب المطابِق أثر الحمل إلى الخطوة، ولم يعلم أن شيئًا آخر دخل.`; },
        }),
        choice({
          question: 'لماذا يفضّل الكتاب المرحِّل للضبط التمهيدي على اختبار الخطوة؟',
          options: [
            { id: 'time', text: 'لا يحتاج معرفة مسبقة بمقياس الزمن: الاهتزاز يجد تردده بنفسه، ولا يُختار له إلا سعة أولى' },
            { id: 'exact', text: 'لأنه يعطي نموذجًا تامًّا للعملية' },
            { id: 'noise', text: 'لأنه لا يتأثر بالضجيج أبدًا' },
          ],
          answer: 'time',
          feedback: (ctx, id) => (id === 'time' ? 'نعم. اختبار الخطوة يطلب مقدارًا ومدة قبل أن تعرف العملية، ويفسده كل حمل يأتي أثناءه. والمرحِّل يعمل في حلقة مغلقة حول نقطة التشغيل، ولا يطلب إلا سعة أولى يصححها بنفسه.' : id === 'exact' ? 'المرحِّل يعطي نقطة واحدة من الاستجابة الترددية لا نموذجًا تامًّا.' : 'رأيتَ الضجيج يقلبه بلا هامش.'),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'at-commission', title: 'تشغيل حلقة مجهولة',
      outro: 'شغّلتَ حلقة لم تعرف عنها شيئًا: مرحِّل، ثم قاعدة، ثم تجربة حمل تحكم على النتيجة.',
      vars: commissionVars,
      explain: {
        show: (c, s) => tx`المخرج $y = ${(s.y ?? 0).toFixed(3)}$ والأمر $u = ${(s.u ?? 0).toFixed(3)}$.`,
        derive: [
          tx`**إجراء التشغيل** (الكتاب، الفقرة 6.4): تُبلغ العملية نقطة التشغيل وتسكن، ثم يُضغط زر الضبط، فيُقاس الضجيج، ثم يُوضع المرحِّل في الحلقة، ثم تُقرأ السعة والدور إذا ثبتا، ثم تُحسب المعاملات ويعود PID إلى الحلقة.`,
          tx`**قاعدة زيغلر ونيكولز الترددية للمتحكم PI**: $K = 0.4\,K_u$ و$T_i = 0.8\,T_u$. وفي صورة هذه اللعبة المتوازية: $K_p = K$ و$K_i = \frac{K}{T_i}$.`,
          tx`**الحكم على الحلقة** بتجربة حمل: حمل قدره $1$ يدخل العملية عند $t = 1\,\mathrm{s}$. تطلب ثلاثة: أن يزول الأثر في النهاية (التكامل)، وأن يضمحل الاهتزاز بنسبة $\le 0.35$ بين قمتين من جهة واحدة، وأن يكون تكامل الخطأ المطلق $\int|e|\,dt \le \frac{4\,T_u}{K_u}$. والحد الأخير ضعفُ ما يعطيه ضبط زيغلر ونيكولز تقريبًا، لأن تكامل الخطأ لحمل خطوة يساوي $\frac{1}{K_i}$ (الكتاب، الفصل 4)، و$\frac{1}{K_i} = \frac{T_i}{K} = \frac{2\,T_u}{K_u}$ لهذه القاعدة.`,
          tx`**الحساسية القصوى** $M_s$ تُعرض بعد كل طيرة من دالة تحويل الحلقة: كلما كبرت قلّت المتانة. والكتاب يحكم على ضبط زيغلر ونيكولز بأنه حادّ، و$M_s$ عنده يتجاوز $2$ غالبًا.`,
        ],
      },
      beats: [
        lesson('حلقة جديدة في المحطة، والمشغِّل لا يعرف عن عمليتها شيئًا. شغّلها كما يشغّلها المضبِّط الآلي.', [
          tx`ثلاث خطوات: **قِس** بالمرحِّل ($d = 1$)، ثم **احسب** $K_u$ و$T_u$ ومنهما ضبطًا بقاعدة، ثم **تحقّق** بتجربة حمل على الحلقة المغلقة.`,
          tx`هذا هو المضبِّط الآلي حين يُستعمل ضبطًا تمهيديًّا: يعطي الحلقة ضبطها الأول، ثم يبقى ضبطًا ثابتًا أو يبدأ منه متحكم تكيّفي.`,
        ]),
        fly({
          say: tx`المرحِّل في الحلقة بسعة $d = 1$ حول نقطة التشغيل. أقلِع، ودع الاهتزاز يثبت.`,
          objective: 'شغّل التجربة حتى نهايتها، ثم اقرأ السعة والدور من آخرها.',
          setup: (ctx) => { const { Ku } = ultimate(commP(ctx.vars), ctx.vars.L); const a = 4 / (Math.PI * Ku); return { cfg: commRelayCfg(ctx.vars), scene: procScene(false, -2.2 * a, 2.2 * a), panels: ['height', 'thrust'], showMeasured: false }; },
          check: (run) => { const q = relayRead(run.log, run.cfg.duration / 2); return { ok: true, msg: tx`في النصف الثاني من التجربة: السعة $a = ${q.a.toFixed(3)}$ والدور $${q.T.toFixed(2)}\,\mathrm{s}$.` }; },
          deliver: false,
        }),
        numeric({
          question: tx`احسب الكسب الحرج المقدَّر $K_u \approx \frac{4d}{\pi a}$ (و$d = 1$).`,
          value: (ctx) => kuOf(relayRead(ctx.lastRun.log, ctx.lastRun.cfg.duration / 2)), tol: { rel: 0.04 }, unit: '', digits: 3,
          hints: (ctx) => { const q = relayRead(ctx.lastRun.log, ctx.lastRun.cfg.duration / 2); return [tx`$a = ${q.a.toFixed(3)}$ في النصف الثاني.`]; },
          solution: (ctx, v) => tx`$K_u \approx \frac{4}{\pi \times ${relayRead(ctx.lastRun.log, ctx.lastRun.cfg.duration / 2).a.toFixed(3)}} = ${v.toFixed(3)}$.`,
          record: 'transfer',
        }),
        numeric({
          question: tx`والدور الحرج المقدَّر $T_u$ بالثانية؟`,
          value: (ctx) => relayRead(ctx.lastRun.log, ctx.lastRun.cfg.duration / 2).T, tol: { rel: 0.05 }, unit: 's', digits: 2,
          hints: () => ['الزمن بين قمتين متتاليتين للمخرج في آخر التجربة.'],
          solution: (ctx, v) => tx`$T_u \approx ${v.toFixed(2)}\,\mathrm{s}$.`,
          prepare: (ctx) => { const q = relayRead(ctx.lastRun.log, ctx.lastRun.cfg.duration / 2); ctx.store.relay = { Ku: kuOf(q), Tu: q.T }; },
        }),
        fly({
          say: (ctx) => { const r = ctx.store.relay; return r ? tx`من قياسك: $K_u \approx ${r.Ku.toFixed(3)}$ و$T_u \approx ${r.Tu.toFixed(2)}\,\mathrm{s}$. احسب ضبط PI بقاعدة زيغلر ونيكولز ($K_p = 0.4\,K_u$، $K_i = \frac{K_p}{0.8\,T_u}$)، وأدخله، ثم أقلِع لتجربة الحمل.` : tx`احسب ضبط PI بقاعدة زيغلر ونيكولز من قياسك، وأدخله.`; },
          objective: tx`يزول أثر الحمل، ونسبة الاضمحلال $\le 0.35$، و$\int|e|\,dt \le \frac{4\,T_u}{K_u}$.`,
          setup: (ctx) => { const g = commRange(ctx.vars); return { cfg: commLoopCfg(ctx.vars), scene: procScene(false, -1.3 * ctx.vars.K, 0.6 * ctx.vars.K), params: [{ id: 'Kp', min: 0, max: 12 * g.sKp, step: g.sKp, unit: '' }, { id: 'Ki', min: 0, max: 12 * g.sKi, step: g.sKi, unit: '1/s' }], panels: ['height', 'terms', 'thrust'], showMeasured: false }; },
          check: (run, ctx) => {
            const c = commissionCheck(run, ctx.vars);
            const why = c.ok ? (c.ms > 2 ? tx` والحلقة حادّة: $M_s = ${c.ms.toFixed(2)}$ فوق $2$، كما يقول الكتاب عن هذه القاعدة.` : tx` و$M_s = ${c.ms.toFixed(2)}$.`)
              : c.endErr > 0.03 * ctx.vars.K ? ' الأثر لم يزل في آخر التجربة: هل في ضبطك تكامل؟ أم الحلقة غير مستقرة؟' : c.dr > 0.35 ? ' الاهتزاز يضمحل ببطء: الكسب كبير.' : ' الحلقة بطيئة: تكامل الخطأ فوق الحد.';
            return { ok: c.ok, msg: tx`$\int|e|\,dt = ${c.iae.toFixed(2)}$ (الحد $${c.iaeMax.toFixed(2)}$)، ونسبة الاضمحلال $${c.dr.toFixed(2)}$، والأثر الباقي $${c.endErr.toFixed(3)}$.${why}` };
          },
          record: 'transfer',
        }),
        choice({
          question: tx`ضبط زيغلر ونيكولز يعطي هنا غالبًا $M_s$ فوق $2$. ماذا تفعل إن أردتَ حلقة أمتن؟`,
          options: [{ id: 'lower', text: 'أُنقص الكسب التناسبي (وأطيل زمن التكامل)، فتبتعد الحلقة عن النقطة الحرجة' }, { id: 'raise', text: 'أزيد الكسب' }, { id: 'relay', text: 'أكبّر سعة المرحِّل وأعيد التجربة' }],
          answer: 'lower',
          feedback: (ctx, id) => (id === 'lower' ? tx`نعم. الكتاب يرى قاعدة زيغلر ونيكولز حادّة، ويقترح طريقة كابا-تاو، وفيها رقم ثالث: نسبة الكسب $\kappa = \frac{1}{K_p K_u}$، تأتي من قياس الكسب الساكن مع تجربة المرحِّل.` : id === 'raise' ? 'الكسب الأكبر يقرّب الحلقة من النقطة الحرجة.' : 'سعة المرحِّل لا تغيّر K_u ولا T_u في عملية خطية.'),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'at-diagnose', title: 'شخِّص قبل أن تضبط',
      outro: 'عرفتَ لماذا يقول الكتاب إن الذكاء في الأجهزة لا يغني عن معرفة العملية.',
      vars: (rng) => { const o = ['stiction', 'external', 'tuning']; for (let i = o.length - 1; i > 0; i--) { const j = rng.int(0, i); [o[i], o[j]] = [o[j], o[i]]; } return { order: o }; },
      explain: {
        show: (c, s) => tx`الأمر $u = ${(s.u ?? 0).toFixed(3)}$، وموضع الصمام الفعلي $${(s.uAct ?? 0).toFixed(3)}$، والمخرج $y = ${(s.y ?? 0).toFixed(3)}$.`,
        derive: [
          tx`**تدقيق الحلقة** (loop auditing، الكتاب، الفقرتان 6.2 و6.7): كثير من الحلقات تسوء لأسباب لا يُصلحها ضبط: صمام لاصق، أو صمام أكبر من حاجته، أو حساس بطيء، أو اضطراب يأتي من خارج الحلقة.`,
          tx`**الاحتكاك السكوني** (stiction): الصمام لا يتحرك حتى يبلغ الفرق بين الأمر وموضعه حدًّا $S$، ثم يقفز. النموذج في هذه اللعبة: إذا $|u - x_v| \ge S$ صار $x_v = u$، وإلا بقي $x_v$. وفي الحلقة المغلقة: الخطأ يملأ التكامل فيصعد الأمر صعودًا مستقيمًا (موجة مثلثية)، والصمام يثبت ثم يقفز، فيقفز المخرج (يقرب من الموجة المربعة إذا كانت العملية سريعة).`,
          tx`**الفخ.** المشغِّل أو المتحكم التكيّفي يرى الاهتزاز فيُنقص الكسب. غير أنّ الصمام يحتاج أن يتراكم الفرق $S$ كله قبل أن يقفز، وبكسب أصغر يتراكم أبطأ: يطول الدور وتبقى السعة. والكتاب يقول: «لا يغني ما يسمى ذكاءً في الأجهزة عن معرفة العملية».`,
          tx`**إجراء التشخيص** (الشكل 6.12): حوِّل المتحكم إلى اليدوي. أما زال يهتز؟ إن بقي، فالسبب من خارج الحلقة: ابحث عن مصدره، فإن لم تقدر على إزالته فقِسه وغذِّه أماميًّا، فإن لم تقدر فخفِّف أثره بالضبط. وإن سكن، فافحص الصمام بخطوات صغيرة: فيه احتكاك؟ فالصيانة. وإلا فافحص الضبط.`,
        ],
      },
      beats: [
        lesson('ثلاث حلقات في المحطة تهتز، والمضبِّط الآلي مستعد أن يعيد ضبطها كلها. قبل أن تتركه يفعل، اعرف السبب.', [
          tx`**الاحتكاك السكوني** (stiction) في الصمام: يلتصق، فلا يتحرك حتى يكبر الفرق بين الأمر وموضعه، ثم يقفز دفعة واحدة. علامته في الحلقة: أمرٌ $u$ يصعد وينزل في خطوط مستقيمة، وصمامٌ يثبت ثم يقفز.`,
          tx`والصمام الحقيقي يُرى موضعه بمقياس على ساقه. في هذه اللعبة يُحفظ موضعه في سجل الطيرة، وتذكره نتائج التجارب.`,
        ]),
        predict({
          id: 'detune-stiction', askBefore: true,
          say: tx`حلقة فيها صمام لاصق تهتز. عند $t = 150\,\mathrm{s}$ يُنصف المضبِّط الآلي الكسبين ($K_p$ و$K_i$) ليُسكن الاهتزاز.`,
          setup: () => { const c = diagCfg('stiction'); c.schedule = [{ t: 150, path: 'ctrl.Kp', value: 0.2, label: 'نصف الكسبين' }, { t: 150, path: 'ctrl.Ki', value: 0.2 }]; return { cfg: c, scene: procScene(0.05, 0.7, 1.3, { time: 'dusk' }), panels: ['height', 'thrust'], showMeasured: false }; },
          question: 'ماذا يحدث للاهتزاز بعد 150 s؟',
          options: [{ id: 'stops', text: 'يسكن' }, { id: 'slower', text: 'يبقى بسعته تقريبًا، ويطول دوره' }, { id: 'faster', text: 'يبقى، ويقصر دوره' }],
          outcome: (run) => { const a = oscOf(run.log, 60, 150), b = oscOf(run.log, 180); return b.a < 0.3 * a.a ? 'stops' : b.T > 1.15 * a.T ? 'slower' : 'faster'; },
          reveal: (ctx, run) => { const a = oscOf(run.log, 60, 150), b = oscOf(run.log, 180); return tx`قبل: سعة $${a.a.toFixed(3)}$ ودور $${a.T.toFixed(1)}\,\mathrm{s}$. بعد: سعة $${b.a.toFixed(3)}$ ودور $${b.T.toFixed(1)}\,\mathrm{s}$. الصمام يقفز القفزة نفسها، غير أنّ الأمر يحتاج زمنًا أطول ليتراكم الفرق. فإنقاص الكسب لا يُصلح الصمام.`; },
        }),
        diagBeat(0), diagBeat(1), diagBeat(2),
      ],
    },
  ],
};


// ---- chapter: selector (override) control and split range (book ch. 7) --------------------------
// The thermal case of «قبل الإقلاع» with a bigger heater (120 W). T2 (the case) is the controlled output;
// T1 (the heater block) must stay under its limit zSp. The override structure (src/sim/controller.js):
//     u = min(v, v_z),  v = main PI on T2,  v_z = limit PI on T1 with setpoint zSp,
// and with `track` both integrators follow the selected u by back-calculation (K_aw = 1/T_t).
const OVP = { C1: 20, C2: 60, R12: 0.4, R2a: 0.5, Ta: -6, uMin: 0, uMax: 120 };
const OV = { zSp: 36, W: 25, t0: 300, t1: 550, dur: 1100 };
export function ovCfg(ctrl = {}, o = {}) {
  const zSp = o.zSp ?? OV.zSp, W = o.W ?? OV.W;
  return {
    plant: 'thermal', params: { ...OVP },
    ctrl: { Kp: 20, Ki: 0.2, Kd: 0, Tf: 0, h: 0.5, hoverBias: 0, aw: 'conditional', Kaw: 0.2, structure: 'override', selector: 'min', track: true, zSp, KpZ: 0, KiZ: 0, ...ctrl },
    target: { r0: 15 }, init: { y: 15, T1: 31.8, I: 42, Iz: 120 }, duration: OV.dur, physicsDt: 0.25, fineDt: 0.5, sensor: { noise: 0 }, seed: 1,
    disturbances: [{ type: 'load', t0: OV.t0, t1: OV.t1, F: W }], meta: { logAux: true },
  };
}
// Case temperature when the block sits exactly at its limit during the wind (steady state):
// (zSp − T2)/R12 = (T2 − Ta)/R2a + W  ⇒  T2 = (zSp/R12 + Ta/R2a − W)/(1/R12 + 1/R2a).
export const t2AtLimit = (zSp, W) => (zSp / OVP.R12 + OVP.Ta / OVP.R2a - W) / (1 / OVP.R12 + 1 / OVP.R2a);
export function ovMeasure(run, zSp, W) {
  const lg = run.log;
  const T1max = Math.max(...lg.map((p) => p.z));
  const low = M.minIn(lg, 'y', OV.t0, OV.t1 + 10).v;
  const after = M.maxIn(lg, 'y', OV.t1).v;
  const end = lg.at(-1).y;
  const over = lg.filter((p) => p.z > zSp + 0.5).length * run.cfg.ctrl.h;
  const tLim = lg.filter((p) => p.active === 'limit').length * run.cfg.ctrl.h;
  const floor = t2AtLimit(zSp, W) - 1.2;
  const uMainMax = Math.max(...lg.map((p) => p.uMain ?? p.u));
  return { T1max, low, after, end, over, tLim, floor, uMainMax };
}
export function ovCheck(run, zSp, W) {
  const m = ovMeasure(run, zSp, W);
  const fails = [];
  if (m.T1max > zSp + 0.5) fails.push(tx`كتلة المسخّن بلغت $${m.T1max.toFixed(2)}\,^\circ\mathrm{C}$، فوق حدّها $${zSp}$ (وبقيت فوقه ${fmtN(m.over, 0)} s).`);
  if (m.low < m.floor) fails.push(tx`نزل الصندوق في الريح إلى $${m.low.toFixed(2)}\,^\circ\mathrm{C}$. الحد يسمح بـ $${t2AtLimit(zSp, W).toFixed(2)}$ (كتلةٌ عند حدّها تمامًا)، فمتحكم الحد يقطع أكثر مما يلزم.`);
  if (m.after > 15.5) fails.push(tx`بعد الريح تجاوز الصندوق إلى $${m.after.toFixed(2)}\,^\circ\mathrm{C}$.`);
  if (Math.abs(m.end - 15) > 0.3) fails.push(tx`لم يعد الصندوق إلى $15\,^\circ\mathrm{C}$ (انتهى عند $${m.end.toFixed(2)}$).`);
  return { ok: !fails.length, m, fails };
}
const ovScene = () => scene({ time: 'night', band: { half: 0.5 }, yMin: 6, yMax: 20 });

// A small canvas under the beat: the heater block T1 against its limit, the stretches in which the limit
// controller holds the heater, and the two candidate commands v and v_z. Drawn from the live flight log.
function drawOv(g, W, H, log, zSp, tMax) {
  g.fillStyle = '#1f1612'; g.fillRect(0, 0, W, H);
  const padL = 34, padR = 8, padT = 18, padB = 16;
  const lo = 26, hi = 44;
  const X = (t) => padL + (t / tMax) * (W - padL - padR);
  const Y = (v) => padT + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - padT - padB);
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1; g.font = FONT; g.fillStyle = '#bba'; g.textAlign = 'right';
  for (const v of [28, 32, 36, 40, 44]) { g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(W - padR, Y(v)); g.stroke(); g.fillText(String(v), padL - 4, Y(v) + 4); }
  g.fillStyle = 'rgba(255,190,80,0.16)';
  for (let i = 1; i < log.length; i++) if (log[i].active === 'limit') g.fillRect(X(log[i - 1].t), padT, Math.max(1, X(log[i].t) - X(log[i - 1].t)), H - padT - padB);
  g.strokeStyle = '#ff6b5a'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(padL, Y(zSp)); g.lineTo(W - padR, Y(zSp)); g.stroke(); g.setLineDash([]);
  g.strokeStyle = '#ffb347'; g.lineWidth = 2; g.beginPath();
  log.forEach((p, i) => { if (!Number.isFinite(p.z)) return; i ? g.lineTo(X(p.t), Y(p.z)) : g.moveTo(X(p.t), Y(p.z)); });
  g.stroke(); g.lineWidth = 1;
  g.fillStyle = '#eee'; g.textAlign = 'right';
  const last = log.at(-1);
  g.fillText(`حرارة كتلة المسخّن${last && Number.isFinite(last.z) ? `: ${last.z.toFixed(1)}` : ''} (درجة)`, W - padR, 13);
  g.fillStyle = '#ff6b5a'; g.textAlign = 'left'; g.fillText(`الحد ${zSp}`, padL + 4, Y(zSp) - 4);
  if (log.some((p) => p.active)) { g.fillStyle = 'rgba(255,190,80,0.9)'; g.fillText('المظلَّل: متحكم الحد يقود', padL + 4, H - 4); }
}
function ovPanel(api, zSpOf) {
  const cv = h('canvas.bridge-canvas', { width: 320, height: 170, role: 'img', 'aria-label': 'حرارة كتلة المسخّن وحدّها' });
  const note = h('p.small', {}, '');
  let queued = false;
  const paint = () => {
    queued = false;
    const log = api.fv.session?.log || [];
    const g = cv.getContext('2d'); const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const W = cv.clientWidth || 320, H = cv.clientHeight || 170;
    cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const zSp = zSpOf();
    drawOv(g, W, H, log, zSp, OV.dur);
    const p = log.at(-1);
    note.textContent = p && p.uMain !== undefined ? `أمر متحكم الحرارة v = ${p.uMain.toFixed(1)} W، وأمر متحكم الحد v_z = ${p.uLim.toFixed(1)} W، والمنتقى u = ${p.u.toFixed(1)} W.` : p ? `أمر المسخّن u = ${p.u.toFixed(1)} W.` : '';
  };
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  api.cleanup(api.fv.on('change', ask));
  api.cleanup(api.fv.on('done', ask));
  requestAnimationFrame(paint);
  return h('div.ov-panel', {}, cv, note);
}
// Any beat with the T1 panel under it; kind and spec stay, so the headless player still checks it.
function withOv(beat, zSpOf = () => OV.zSp) {
  return { ...beat, enter(api) { const panel = ovPanel(api, () => zSpOf(api.ctx)); beat.enter({ ...api, ui: (el) => api.ui(h('div', {}, el, panel)) }); } };
}

const OV_LESSON = [
  tx`**التحكم بالانتقاء** (selector control)، ويُسمّى **التحكم بالتجاوز** (override control): مشغِّلٌ واحد ومتحكمان أو أكثر، كل منهما يقيس مخرجًا مختلفًا. **المنتقي** (selector) دالة ساكنة: $\min$ يمرّر أصغر المدخلات، و$\max$ أكبرها.`,
  tx`في الشكل 7.18 من الكتاب: متحكم رئيسي يضبط $y$ ويخرج $v$، ومتحكم آخر يقيس المتغير المقيَّد $z$ ومرجعه الحدّ $z_{max}$ ويخرج $v_z$، والمشغِّل يأخذ $$u = \min(v,\ v_z).$$ ما دام $z$ بعيدًا عن حدّه فخطؤه $z_{max} - z$ كبير موجب، فيكون $v_z$ كبيرًا ويمرّ $v$. فإذا اقترب $z$ من الحد صغُر $v_z$ وانتقاه المنتقي، فصار متحكم الحد يضبط $z$ عند حدّه.`,
  tx`وفي كل لحظة متحكمٌ واحد يقود، فيُضبط كل متحكم كأنه حلقة وحده. والمشكلة: **تراكم التكامل** في المتحكم غير المنتقى، لأن خطأه لا يزول وتكامله يجمعه.`,
];
const TRACK_LESSON = [
  tx`**الحساب الراجع** (back-calculation) عرفتَه في باب تراكم التكامل: يُغذّى التكامل بالفرق بين الأمر المطبَّق والأمر المحسوب، $$\frac{dI}{dt} = K_i\,e + \frac{1}{T_t}\big(u - v\big).$$ وفي التحكم بالانتقاء يصير $u$ هو **الأمر المنتقى**، ويُغذّى به كل متحكم: هذا **التتبع** (tracking).`,
  tx`ما دام المتحكم منتقًى فإن $u = v$ والحد الثاني صفر، فلا يتغير شيء. وإذا لم يُنتقَ فإن $u < v$ (في المنتقي $\min$) فيسحب الحدُّ الثاني تكاملَه نحو القيمة التي تجعل $v \approx u$، في زمن قدره $T_t$ تقريبًا. هنا $T_t = 5\,\mathrm{s}$، أي $K_{aw} = 0.2\,\mathrm{s^{-1}}$. وفي الثبات يسكن التكامل حين $K_i\,e + \frac{u - v}{T_t} = 0$، فيبقى المتحكم المعزول فوق الأمر المنتقى بفرق صغير $v - u = K_i\,e\,T_t$.`,
  tx`فإذا زال سبب الانتقاء عاد المتحكم الآخر من حيث يقف الأمر الحالي، لا من ذاكرة جمعها وهو معزول. وبلا تتبع: متحكم الحرارة يجمع خطأ الصندوق كل مدة الريح، فإذا انتهت حمل تكامله الضخم إلى المسخّن.`,
];
const SPLIT = { heat: 120, cool: 30 };
// Net heat (W) for controller output c (%), split point s (%) and dead zone d (%) around s: the cooler
// runs from full at c = 0 to off at s − d/2; the heater from off at s + d/2 to full at c = 100.
export function splitHeat(c, s, d = 0) {
  const a = s - d / 2, b = s + d / 2;
  if (c <= a) return -SPLIT.cool * (a - c) / a;
  if (c >= b) return SPLIT.heat * (c - b) / (100 - b);
  return 0;
}
export const splitEqual = () => (100 * SPLIT.cool) / (SPLIT.cool + SPLIT.heat);

export const OVERRIDE = {
  id: 'override', num: null, title: 'متحكمان ومسخّن واحد', place: 'مستودع الشحنات الحساسة',
  skill: 'التحكم بالانتقاء والتجاوز (المنتقي الأصغر والأكبر)، وتتبع الأمر المنتقى ضد تراكم التكامل في المتحكم المعزول، والتحكم بتقسيم المدى بين مسخّن ومبرّد.',
  missions: [
    {
      id: 'ov-limit', title: 'حدّ كتلة المسخّن',
      outro: 'أضفتَ متحكمًا ثانيًا يحرس الحد، ولا يتدخل إلا إذا اقتربت الكتلة منه.',
      explain: {
        show: (c, s) => tx`الصندوق $T_2 = ${(s.y ?? 0).toFixed(2)}\,^\circ\mathrm{C}$، وكتلة المسخّن $T_1 = ${(s.z ?? 0).toFixed(2)}\,^\circ\mathrm{C}$${s.active ? `، والذي يقود الآن: ${s.active === 'limit' ? 'متحكم الحد' : 'متحكم الحرارة'}` : ''}.`,
        derive: [
          ...OV_LESSON,
          tx`**حرارة الكتلة في الثبات.** تتوازن الكتلة حين يخرج منها ما يدخلها: $u = \frac{T_1 - T_2}{R_{12}}$، أي $T_1 = T_2 + R_{12}\,u$. والصندوق يتوازن حين $\frac{T_1 - T_2}{R_{12}} = \frac{T_2 - T_a}{R_{2a}} + W$ حيث $W$ ما تسرقه الريح. فبلا ريح $u = 42\,\mathrm{W}$ و$T_1 = 15 + 0.4 \times 42 = 31.8\,^\circ\mathrm{C}$. ومع ريح $25\,\mathrm{W}$ يحتاج الصندوق $u = 67\,\mathrm{W}$، فـ $T_1 = 15 + 0.4 \times 67 = 41.8\,^\circ\mathrm{C}$.`,
          tx`**الصندوق عند الحد.** إن ثبتت الكتلة على $T_1 = z_{max}$ فمعادلة الصندوق تعطي $$\begin{aligned} T_2 &= \frac{z_{max}/R_{12} + T_a/R_{2a} - W}{1/R_{12} + 1/R_{2a}} \\ &= \frac{2.5\,z_{max} - 12 - W}{4.5}. \end{aligned}$$ مع $z_{max} = 36$ و$W = 25$: $T_2 = ${t2AtLimit(36, 25).toFixed(2)}\,^\circ\mathrm{C}$. هذا أقصى ما يقدر عليه المسخّن دون أن يتجاوز الحد، والصندوق يبرد إليه حتى تنتهي الريح.`,
        ],
      },
      beats: [
        lesson('مستودع الشحنات الحساسة. صندوق الشحنة نفسه، بمسخّن أقوى (120 W). غير أنّ كتلة المسخّن تتلف إذا تجاوزت 36 °C.', OV_LESSON),
        withOv(predict({
          id: 'ov-hot', askBefore: true,
          say: tx`متحكم الحرارة وحده ($K_p = 20$، $K_i = 0.2$) يحفظ الصندوق على $15\,^\circ\mathrm{C}$. بين $${OV.t0}$ و$${OV.t1}\,\mathrm{s}$ تهب ريح تسرق $${OV.W}\,\mathrm{W}$. والرسم تحت البطاقة يعرض حرارة كتلة المسخّن.`,
          setup: () => ({ cfg: ovCfg({ structure: 'pid' }), scene: ovScene(), panels: ['height', 'thrust'], showMeasured: false }),
          question: 'كم تبلغ حرارة كتلة المسخّن في الريح؟',
          options: [{ id: 'safe', text: 'تبقى دون 36 °C' }, { id: 'near', text: 'بين 36 و40 °C' }, { id: 'far', text: 'فوق 40 °C' }],
          outcome: (run) => { const t = Math.max(...run.log.map((p) => p.z)); return t <= 36 ? 'safe' : t <= 40 ? 'near' : 'far'; },
          reveal: (ctx, run) => tx`بلغت الكتلة $${Math.max(...run.log.map((p) => p.z)).toFixed(2)}\,^\circ\mathrm{C}$. متحكم الحرارة لا يرى إلا الصندوق: رفع المسخّن إلى $${Math.max(...run.log.map((p) => p.u)).toFixed(1)}\,\mathrm{W}$ ليعوّض الريح، والكتلة تحمل هذه القدرة كلها: $T_1 = T_2 + R_{12}\,u$.`,
        })),
        withOv(fly({
          say: tx`أضِف **متحكم الحد**: يقيس كتلة المسخّن، ومرجعه $36\,^\circ\mathrm{C}$، وينضم إلى متحكم الحرارة بالمنتقي $\min$. اختر كسبيه. والتتبع يعمل.`,
          objective: tx`الكتلة لا تتجاوز $36.5\,^\circ\mathrm{C}$، والصندوق لا ينزل أكثر من درجة وخُمس تحت $${t2AtLimit(36, 25).toFixed(2)}\,^\circ\mathrm{C}$، ويعود إلى $15$ بلا تجاوز فوق $15.5$.`,
          setup: () => ({ cfg: ovCfg({ structure: 'pid' }), scene: ovScene(), choices: ['ovStructure'], params: [{ id: 'KpZ', min: 0, max: 10, step: 0.5 }, { id: 'KiZ', min: 0, max: 1, step: 0.05 }], panels: ['height', 'thrust'], showMeasured: false }),
          check: (run) => {
            const c = ovCheck(run, OV.zSp, OV.W);
            if (run.cfg.ctrl.structure !== 'override') return { ok: false, msg: tx`متحكم الحرارة وحده: الكتلة بلغت $${c.m.T1max.toFixed(2)}\,^\circ\mathrm{C}$. اختر البنية «مع متحكم الحد».` };
            return { ok: c.ok, msg: c.ok ? tx`أقصى حرارة للكتلة $${c.m.T1max.toFixed(2)}\,^\circ\mathrm{C}$، وأدنى حرارة للصندوق في الريح $${c.m.low.toFixed(2)}$، وقاد متحكم الحد ${fmtN(c.m.tLim, 0)} s. بعد الريح بلغ الصندوق $${c.m.after.toFixed(2)}$ وانتهى عند $${c.m.end.toFixed(2)}$.` : c.fails.join(' ') };
          },
          record: 'control', deliver: false,
        })),
        choice({
          question: tx`لماذا المنتقي $\min$ هنا، لا $\max$؟`,
          options: [
            { id: 'min', text: 'الحد حدٌّ أعلى: نريد أقل القدرتين، فيغلب متحكم الحد كلما طلب قدرة أقل' },
            { id: 'max', text: 'لأن الصندوق يحتاج أكبر قدرة ممكنة' },
            { id: 'any', text: 'لا فرق بينهما' },
          ],
          answer: 'min',
          feedback: (ctx, id) => (id === 'min' ? tx`نعم. والحد الأدنى (مثل $z_{min}$ لمنع التجمد) يدخل بالمنتقي $\max$: $u = \max\big(v_l,\ \min(v, v_h)\big)$. والكتاب يترك ترتيب المنتقيين للمصمم: الخارجي منهما له الكلمة الأخيرة.` : id === 'max' ? tx`بالمنتقي $\max$ يغلب من يطلب قدرة أكبر، فيبقى متحكم الحرارة يقود والكتلة تحترق.` : 'جرّب في المهمة الأخيرة من هذا الفصل.'),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'ov-windup', title: 'المتحكم المعزول يتذكر',
      outro: 'رأيتَ لماذا يُغذّى كل متحكم في بنية الانتقاء بالأمر المنتقى.',
      explain: {
        show: (c, s) => tx`أمر متحكم الحرارة $v = ${(s.uMain ?? s.u ?? 0).toFixed(1)}\,\mathrm{W}$، وأمر متحكم الحد $v_z = ${(s.uLim ?? 0).toFixed(1)}\,\mathrm{W}$، والمنتقى $u = ${(s.u ?? 0).toFixed(1)}\,\mathrm{W}$.`,
        derive: [
          ...TRACK_LESSON,
          tx`**التكامل المشروط لا يكفي هنا.** التكامل المشروط يوقف التكامل إذا تشبّع أمر المتحكم نفسه عند حدّي المشغِّل. وأمر متحكم الحرارة المعزول لا يتشبّع حتى يبلغ $120\,\mathrm{W}$، وهو بعيد عن الأمر المطبَّق، فيبقى التكامل يجمع. والحساب الراجع على أمره المحدود وحده لا يرى المنتقي أيضًا. الذي يرى المنتقي هو التتبع.`,
        ],
      },
      beats: [
        lesson('متحكم الحد يعمل. فانظر الآن ماذا يفعل متحكم الحرارة وهو معزول.', TRACK_LESSON),
        withOv(predict({
          id: 'ov-naive', askBefore: true,
          say: tx`المتحكمان متصلان بالمنتقي ($K_{pz} = 2$، $K_{iz} = 0.2$)، والتتبع **معطّل**، ولكل متحكم تكامل مشروط.`,
          setup: () => ({ cfg: ovCfg({ KpZ: 2, KiZ: 0.2, track: false }), scene: ovScene(), panels: ['height', 'thrust'], showMeasured: false }),
          question: 'ماذا يحدث؟',
          options: [
            { id: 'fine', text: 'كما في الطيرة السابقة: الكتلة تحت حدّها، والصندوق يعود بلا تجاوز' },
            { id: 'both', text: 'الكتلة تتجاوز حدّها مدة، والصندوق يتجاوز 15 °C بعد الريح' },
            { id: 'hot', text: 'الكتلة تتجاوز حدّها، والصندوق يعود بلا تجاوز' },
          ],
          outcome: (run) => { const m = ovMeasure(run, OV.zSp, OV.W); const a = m.T1max > OV.zSp + 0.5, b = m.after > 15.5; return a && b ? 'both' : a ? 'hot' : b ? 'both' : 'fine'; },
          reveal: (ctx, run) => { const m = ovMeasure(run, OV.zSp, OV.W); const p = M.at(run.log, OV.t1); return tx`الكتلة بلغت $${m.T1max.toFixed(2)}\,^\circ\mathrm{C}$ وبقيت فوق $36.5$ مدة ${fmtN(m.over, 0)} s، والصندوق بلغ $${m.after.toFixed(2)}$ بعد الريح. وعند نهاية الريح كان متحكم الحرارة يطلب $v = ${p.uMain.toFixed(1)}\,\mathrm{W}$ والمسخّن يعطي $${p.u.toFixed(1)}$: تكامله جمع الخطأ وهو معزول. وتكامل متحكم الحد كان عاليًا قبل الريح، لا شيء يسحبه إلى الأمر المطبَّق، فاحتاج زمنًا ليفرغه حتى ينزل أمره تحت أمر متحكم الحرارة.`; },
        })),
        numeric({
          say: 'اقرأ مقدار التراكم من الطيرة.',
          question: tx`في الطيرة بلا تتبع، عند نهاية الريح ($t = ${OV.t1}\,\mathrm{s}$): كم واطًا كان أمر متحكم الحرارة $v$ فوق الأمر المنتقى $u$؟`,
          value: () => { const p = M.at(flyNow(ovCfg({ KpZ: 2, KiZ: 0.2, track: false })).log, OV.t1); return p.uMain - p.u; }, tol: { abs: 1.5 }, unit: 'W', digits: 1,
          hints: () => ['الرسم تحت البطاقة يكتب v وu في كل لحظة. حرِّك الزمن إلى 550 s، أو اقرأهما من رسالة التنبؤ.'],
          solution: (ctx, v) => tx`$v - u \approx ${v.toFixed(1)}\,\mathrm{W}$. هذا ما يصبّه متحكم الحرارة في المسخّن لحظة يعود منتقًى.`,
        }),
        withOv(fly({
          say: 'أصلِح التوصيل: اختر الحماية من تراكم التكامل، وقرّر هل يتتبع كل متحكم الأمر المنتقى.',
          objective: tx`الكتلة لا تتجاوز $36.5\,^\circ\mathrm{C}$، والصندوق يعود إلى $15$ دون أن يتجاوز $15.5$.`,
          setup: () => ({ cfg: ovCfg({ KpZ: 2, KiZ: 0.2, track: false }), scene: ovScene(), choices: ['aw', 'track'], panels: ['height', 'thrust'], showMeasured: false }),
          check: (run) => { const c = ovCheck(run, OV.zSp, OV.W); return { ok: c.ok, msg: c.ok ? tx`الكتلة بلغت $${c.m.T1max.toFixed(2)}\,^\circ\mathrm{C}$ لا غير، والصندوق بعد الريح $${c.m.after.toFixed(2)}$: عاد متحكم الحرارة من الأمر الحالي.` : c.fails.join(' ') }; },
          record: 'control', deliver: false,
        })),
        choice({
          question: 'أي إشارة يتتبعها كل متحكم في بنية الانتقاء؟',
          options: [
            { id: 'selected', text: 'الأمر المنتقى u، أي ما يصل المشغِّل فعلًا' },
            { id: 'own', text: 'أمره هو محدودًا بحدّي المشغِّل' },
            { id: 'other', text: 'أمر المتحكم الآخر' },
          ],
          answer: 'selected',
          feedback: (ctx, id) => (id === 'selected' ? 'نعم. والكتاب يقول: تُتتبَّع تكاملات المتحكمات غير العاملة. والأمر المنتقى يُعاد إلى كل متحكم إشارةَ تتبع.' : id === 'own' ? 'أمره المحدود لا يرى المنتقي: هذا ما فعله الحساب الراجع العادي في طيرتك، وفشل.' : 'في منتقٍ بين متحكمين يتساويان، أما مع ثلاثة متحكمين أو أكثر فلا يكفي.'),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'ov-split', noStage: true, title: 'تقسيم المدى: مسخّن ومبرّد',
      outro: 'قسّمتَ أمر متحكم واحد بين مشغِّلين، وعرفتَ لماذا تقفز قوة الحلقة عند نقطة التقسيم.',
      explain: {
        show: () => tx`هذه المهمة حسابٌ لا طيرة: المحاكي لا يحوي مبرّدًا، فالمنحنيات تُحسب من خريطة التقسيم مباشرة.`,
        derive: [
          tx`**التحكم بتقسيم المدى** (split-range control): قياسٌ واحد ومتحكم واحد ومشغِّلان. وهو مقابل التحكم بالانتقاء، وفيه عدة متحكمات ومشغِّل واحد. أمر المتحكم $c$ من $0$ إلى $100\,\%$ يُقسم: في جزء يحرّك المبرّد، وفي الآخر المسخّن.`,
          tx`**الخريطة هنا.** المبرّد $${SPLIT.cool}\,\mathrm{W}$ يعمل كاملًا عند $c = 0$ ويتوقف عند نقطة التقسيم $s$. والمسخّن $${SPLIT.heat}\,\mathrm{W}$ يبدأ عند $s$ ويبلغ أقصاه عند $c = 100\,\%$. فالحرارة الصافية $q(c)$ خطان مستقيمان ميلاهما $$\frac{dq}{dc} = \frac{${SPLIT.cool}}{s}\ \text{(تبريد)},\qquad \frac{dq}{dc} = \frac{${SPLIT.heat}}{100 - s}\ \text{(تسخين)}.$$`,
          tx`**كسب الحلقة يقفز.** كسب الحلقة يحوي ميل المشغِّل $\frac{dq}{dc}$. فإن اختلف الميلان تغيّر كسب الحلقة عند عبور $s$، فالضبط المناسب لجانب حادٌّ أو بطيء على الجانب الآخر. والكتاب يذكر أن منطقة التبديل حرجة وقد تسبب اهتزازًا. ويتساوى الميلان إذا $\frac{${SPLIT.cool}}{s} = \frac{${SPLIT.heat}}{100 - s}$، أي $s = \frac{100 \times ${SPLIT.cool}}{${SPLIT.cool} + ${SPLIT.heat}} = ${splitEqual().toFixed(0)}\,\%$.`,
          tx`**المنطقة الميتة.** يُترك بين المشغِّلين مجال صغير لا يعمل فيه أيهما، فلا يسخّن المسخّن والمبرّد معًا. وأمر المتحكم يُحدّ بين $0$ و$100\,\%$ مع حماية من تراكم التكامل عند الطرفين.`,
          tx`**تنبيه على الشكل 7.17 في الكتاب.** المحور الأفقي في الكتاب موسوم «المتغير المقيس»، والصحيح أنه أمر المتحكم. والكتاب يرسم التسخين عند الطرف الأدنى للأمر (متحكم يرفع أمره إذا ارتفعت الحرارة)، وهنا رسمناه عند الطرف الأعلى ليعني الأمر الأكبر حرارةً أكثر. الفيزياء واحدة.`,
        ],
      },
      beats: [
        lesson('في المستودع غرفة تحتاج تبريدًا نهارًا وتسخينًا ليلًا. متحكم واحد يقود المسخّن والمبرّد معًا. هذه المهمة حساب على خريطة التقسيم، لا طيرة: المحاكي لا يحوي مبرّدًا.', [
          tx`**التحكم بتقسيم المدى** (split-range control): أمر المتحكم $c$ من $0$ إلى $100\,\%$ يُقسم عند نقطة $s$. تحتها يعمل المبرّد ($${SPLIT.cool}\,\mathrm{W}$ كاملًا عند $c = 0$)، وفوقها المسخّن ($${SPLIT.heat}\,\mathrm{W}$ كاملًا عند $c = 100\,\%$).`,
          tx`**ميل المشغِّل** $\frac{dq}{dc}$: كم واطًا يتغيّر لكل $1\,\%$ من الأمر. وهو جزء من كسب الحلقة، كالكسب الساكن للعملية.`,
        ]),
        bridge({
          title: 'خريطة التقسيم: الحرارة الصافية مقابل أمر المتحكم',
          say: 'حرّك نقطة التقسيم، وانظر إلى ميلي الخطين.',
          min: 5, max: 95, step: 1, value: 50, sliderLabel: 's (%)',
          draw: (g, W, H, s) => {
            const padL = 30, padR = 8, padT = 16, padB = 18;
            const X = (c) => padL + (c / 100) * (W - padL - padR);
            const Y = (q) => padT + (1 - (q + SPLIT.cool) / (SPLIT.heat + SPLIT.cool)) * (H - padT - padB);
            g.strokeStyle = 'rgba(255,255,255,0.2)'; g.beginPath(); g.moveTo(padL, Y(0)); g.lineTo(W - padR, Y(0)); g.stroke();
            g.strokeStyle = '#7fd6ff'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(0), Y(splitHeat(0, s))); g.lineTo(X(s), Y(0)); g.stroke();
            g.strokeStyle = '#ffb347'; g.beginPath(); g.moveTo(X(s), Y(0)); g.lineTo(X(100), Y(splitHeat(100, s))); g.stroke(); g.lineWidth = 1;
            g.font = FONT; g.fillStyle = '#7fd6ff'; g.textAlign = 'left'; g.fillText(`تبريد: ${(SPLIT.cool / s).toFixed(2)} W/%`, padL + 4, H - 4);
            g.fillStyle = '#ffb347'; g.textAlign = 'right'; g.fillText(`تسخين: ${(SPLIT.heat / (100 - s)).toFixed(2)} W/%`, W - padR, 12);
            g.fillStyle = '#bba'; g.textAlign = 'right'; g.fillText('0 W', padL - 2, Y(0) + 4);
          },
          check: {
            question: tx`عند أي نقطة تقسيم $s$ يتساوى الميلان، فلا يقفز كسب الحلقة؟`,
            value: () => splitEqual(), tol: { abs: 1 }, unit: '%',
            hints: [tx`ساوِ $\frac{${SPLIT.cool}}{s}$ بـ $\frac{${SPLIT.heat}}{100 - s}$ وحُلّ.`],
            solution: tx`$${SPLIT.cool}(100 - s) = ${SPLIT.heat}\,s$، فإن $s = ${splitEqual().toFixed(0)}\,\%$.`,
          },
        }),
        numeric({
          question: tx`لو وُضعت نقطة التقسيم في المنتصف ($s = 50\,\%$): كم مرة يكبر كسب الحلقة في مجال التسخين عنه في مجال التبريد؟ (العملية نفسها في الحالتين: $R_{2a} = 0.5\,\mathrm{K/W}$.)`,
          value: () => (splitHeat(100, 50) / 50) / (-splitHeat(0, 50) / 50), tol: { rel: 0.02 }, unit: '', digits: 2,
          hints: () => [tx`كسب الحلقة الساكن من $c$ إلى الحرارة: $R_{2a}\,\frac{dq}{dc}$. والنسبة لا تحتاج $R_{2a}$.`],
          solution: (ctx, v) => tx`تسخين: $0.5 \times \frac{120}{50} = 1.2\,\mathrm{K/\%}$. تبريد: $0.5 \times \frac{30}{50} = 0.3\,\mathrm{K/\%}$. النسبة $${v.toFixed(0)}$: ضبطٌ مناسب للتبريد حادٌّ أربع مرات في التسخين.`,
        }),
        choice({
          question: 'لماذا تُترك منطقة ميتة صغيرة بين المبرّد والمسخّن؟',
          options: [
            { id: 'both', text: 'لئلا يعملا معًا فيبدّدا الطاقة، ولئلا يرتعش الأمر بينهما عند نقطة التقسيم' },
            { id: 'gain', text: 'لتساوي الميلين' },
            { id: 'wind', text: 'لمنع تراكم التكامل' },
          ],
          answer: 'both',
          feedback: (ctx, id) => (id === 'both' ? 'نعم. ثمنها: في المنطقة الميتة لا يفعل الأمر شيئًا، فتتأخر الحلقة قليلًا عند عبورها.' : id === 'gain' ? 'الميلان يتساويان بنقطة التقسيم، لا بالمنطقة الميتة.' : 'تراكم التكامل يُعالج بحدّ الأمر بين 0 و100 % مع حماية التكامل عند الطرفين.'),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'ov-transfer', title: 'صندوق آخر وحد آخر',
      outro: 'وصّلتَ بنية الانتقاء كاملة على صندوق جديد: المنتقي، والتتبع، وكسبا متحكم الحد.',
      vars: (rng) => ({ zSp: [34, 35, 36, 37][rng.int(0, 3)], W: [20, 22.5, 25, 27.5, 30][rng.int(0, 4)] }),
      explain: {
        show: (c, s) => tx`الصندوق $T_2 = ${(s.y ?? 0).toFixed(2)}$، والكتلة $T_1 = ${(s.z ?? 0).toFixed(2)}\,^\circ\mathrm{C}$، وحدّها $${c.vars?.zSp ?? ''}$.`,
        derive: [OV_LESSON[1], TRACK_LESSON[0], tx`والصندوق إذا ثبتت الكتلة على حدّها: $T_2 = \frac{2.5\,z_{max} - 12 - W}{4.5}$.`],
      },
      beats: [
        withOv(fly({
          say: (ctx) => tx`شحنة أخرى: حدّ كتلة المسخّن $${ctx.vars.zSp}\,^\circ\mathrm{C}$، والريح تسرق $${ctx.vars.W}\,\mathrm{W}$ بين $${OV.t0}$ و$${OV.t1}\,\mathrm{s}$. وصِّل البنية كاملة: المنتقي، والتتبع، وكسبا متحكم الحد.`,
          objective: (ctx) => tx`الكتلة دون $${(ctx.vars.zSp + 0.5).toFixed(1)}\,^\circ\mathrm{C}$، والصندوق لا ينزل تحت $${(t2AtLimit(ctx.vars.zSp, ctx.vars.W) - 1.2).toFixed(2)}$، ويعود إلى $15$ دون أن يتجاوز $15.5$.`,
          setup: (ctx) => ({ cfg: ovCfg({ selector: 'max', track: false }, ctx.vars), scene: ovScene(), choices: ['selector', 'track'], params: [{ id: 'KpZ', min: 0, max: 10, step: 1 }, { id: 'KiZ', min: 0, max: 1, step: 0.1 }], panels: ['height', 'thrust'], showMeasured: false }),
          check: (run, ctx) => { const c = ovCheck(run, ctx.vars.zSp, ctx.vars.W); return { ok: c.ok, msg: c.ok ? tx`الكتلة $${c.m.T1max.toFixed(2)}\,^\circ\mathrm{C}$ (الحد $${ctx.vars.zSp}$)، والصندوق في الريح $${c.m.low.toFixed(2)}$ (أقصى الممكن $${t2AtLimit(ctx.vars.zSp, ctx.vars.W).toFixed(2)}$)، وبعدها $${c.m.after.toFixed(2)}$.` : c.fails.join(' ') }; },
          record: 'transfer', deliver: true,
        }), (ctx) => ctx.vars.zSp),
      ],
    },
  ],
};

// ---- chapter: interacting loops and the relative gain array (book §7.8) --------------------------
// The 2×2 process is simulated by src/game/content/mimo.js (exact zero-order-hold integration of every
// channel). The beats below draw its log on their own canvas, because the flight view shows one output.
const C1 = '#ffb347', C2 = '#7fd6ff';
export function drawMimo(g, W, H, log, o = {}) {
  g.fillStyle = '#1f1612'; g.fillRect(0, 0, W, H);
  if (!log.length) return;
  const tMax = o.tMax ?? log.at(-1).t, upto = o.upto ?? Infinity;
  const pts = log.filter((p) => p.t <= upto);
  const padL = 30, padR = 8;
  const X = (t) => padL + (t / tMax) * (W - padL - padR);
  const split = o.inputs === false ? H - 14 : Math.round(H * 0.6);
  const range = (keys, lo0, hi0) => { let lo = lo0, hi = hi0; for (const p of log) for (const k of keys) if (Number.isFinite(p[k])) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); } const c = o.clip ?? 4; lo = Math.max(lo, -c); hi = Math.min(hi, c); const m = 0.08 * (hi - lo || 1); return [lo - m, hi + m]; };
  const panel = (keys, colors, dashes, top, bot, lo0, hi0) => {
    const [lo, hi] = range(keys, lo0, hi0);
    const Y = (v) => top + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (bot - top);
    g.strokeStyle = 'rgba(255,255,255,0.15)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(padL, Y(0)); g.lineTo(W - padR, Y(0)); g.stroke();
    g.font = FONT; g.fillStyle = '#bba'; g.textAlign = 'right';
    for (const v of [lo + (hi - lo) * 0.1, hi - (hi - lo) * 0.1]) g.fillText(v.toFixed(Math.abs(hi - lo) < 3 ? 1 : 0), padL - 3, Y(v) + 4);
    keys.forEach((k, i) => {
      g.strokeStyle = colors[i]; g.setLineDash(dashes[i] || []); g.lineWidth = dashes[i] ? 1 : 2;
      g.beginPath(); let started = false;
      for (const p of pts) { if (!Number.isFinite(p[k])) continue; const x = X(p.t), y = Y(p[k]); started ? g.lineTo(x, y) : g.moveTo(x, y); started = true; }
      g.stroke();
    });
    g.setLineDash([]); g.lineWidth = 1;
  };
  panel(['r1', 'r2', 'y1', 'y2'], [C1, C2, C1, C2], [[4, 4], [4, 4], null, null], 16, split - 4, 0, 1);
  if (o.inputs !== false) panel(['u1', 'u2'], [C1, C2], [null, null], split + 6, H - 6, 0, 0.5);
  g.font = FONT; g.textAlign = 'right';
  g.fillStyle = C1; g.fillText('y1 و u1', W - padR, 12);
  g.fillStyle = C2; g.fillText('y2 و u2', W - padR - 70, 12);
  if (o.inputs !== false) { g.fillStyle = '#bba'; g.textAlign = 'left'; g.fillText('المدخلان', padL + 2, split + 16); }
  const last = log.at(-1);
  if (last.diverged) { g.fillStyle = '#ff6b5a'; g.textAlign = 'left'; g.fillText(`تباعدت الحلقتان عند ${last.t.toFixed(1)} s`, padL + 2, 28); }
}
function mimoCanvas(label, height = 200) {
  const cv = h('canvas.bridge-canvas', { width: 320, height, role: 'img', 'aria-label': label, style: { height: `${height}px` } });
  const paint = (log, o) => {
    const g = cv.getContext('2d'); const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const W = cv.clientWidth || 320, H = cv.clientHeight || height;
    cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMimo(g, W, H, log, o);
  };
  // reveal the curves over ~1.2 s, as if the process ran in front of the learner
  const animate = (log, o, done) => {
    const T = log.at(-1).t, t0 = performance.now();
    const step = () => { const f = Math.min(1, (performance.now() - t0) / 1200); paint(log, { ...o, tMax: o.tMax ?? T, upto: f * T }); if (f < 1) requestAnimationFrame(step); else done?.(); };
    requestAnimationFrame(step);
  };
  return { cv, paint, animate };
}

// Open-loop step tests: each button runs one test and draws both outputs.
function mimoTest(spec) {
  return {
    kind: 'mimoTest', spec,
    enter(api) {
      const { ctx } = api;
      api.keeper(resolve2(spec.say, ctx), 'point');
      api.objective(resolve2(spec.objective, ctx) ?? 'أجرِ التجارب.');
      const view = mimoCanvas('استجابة المخرجين لخطوة في مدخل واحد');
      const fb = h('div.feedback', { role: 'status' });
      const ran = new Set();
      const btns = spec.tests.map((t) => h('button.btn', { type: 'button', onclick: () => {
        const sim = X.simulate(t.cfg(ctx));
        view.animate(sim.log, spec.draw ?? {}, () => {
          clear(fb); fb.append(h('p', {}, t.read(sim, ctx)));
          ran.add(t.id);
          if (ran.size === spec.tests.length) fb.append(continueBtn(api));
        });
      } }, t.label));
      api.ui(h('div.beat-bridge', {}, h('h3', {}, resolve2(spec.title, ctx)), view.cv, h('div.btn-grid', {}, btns), fb));
      requestAnimationFrame(() => view.paint([], {}));
    },
  };
}
const resolve2 = (v, ctx, ...a) => (typeof v === 'function' ? v(ctx, ...a) : v);

// Predict, then watch the 2×2 process: records 'prediction' from the simulated outcome.
function mimoPredict(spec) {
  return {
    kind: 'mimoPredict', spec,
    enter(api) {
      const { ctx } = api;
      api.keeper(resolve2(spec.say, ctx), 'point');
      api.objective('تنبّأ ثم شاهِد.');
      const view = mimoCanvas('استجابة العملية ذات المدخلين');
      const fb = h('div.feedback', { role: 'status' });
      const options = resolve2(spec.options, ctx);
      let done = false;
      const btns = options.map((o, i) => h('button.btn.option', { type: 'button', onclick: () => {
        if (done) return; done = true;
        btns.forEach((b, j) => { b.disabled = true; b.classList.toggle('picked', j === i); });
        const sim = X.simulate(spec.setup(ctx));
        ctx.store.mimo = sim;
        view.animate(sim.log, resolve2(spec.draw, ctx) ?? {}, () => {
          const truth = spec.outcome(sim, ctx);
          const ok = o.id === truth;
          api.record(spec.record ?? 'prediction', ok, { firstTry: true });
          clear(fb);
          fb.append(h(ok ? 'p.ok' : 'p.bad', {}, ok ? '✓ وافق تنبؤك المحاكاة.' : `✗ جرت المحاكاة على غير ما تنبأتَ: ${options.find((x) => x.id === truth)?.text ?? truth}.`));
          fb.append(h('p', {}, spec.reveal(ctx, sim, o.id, truth)), continueBtn(api));
        });
      } }, o.text));
      api.ui(h('div.beat-bridge', {}, view.cv, h('p.q', {}, resolve2(spec.question, ctx)), h('div.options', {}, btns), fb));
      requestAnimationFrame(() => view.paint([], {}));
    },
  };
}

// Tune and run the 2×2 process: sliders and option buttons, one run per click, graded by spec.check.
function mimoFly(spec) {
  return {
    kind: 'mimoFly', spec,
    enter(api) {
      const { ctx } = api;
      api.keeper(resolve2(spec.say, ctx), 'point');
      api.objective(resolve2(spec.objective, ctx));
      const view = mimoCanvas('استجابة الحلقتين');
      const vals = {};
      const controls = [];
      for (const c of resolve2(spec.choices, ctx) || []) {
        vals[c.key] = c.value;
        const bs = c.options.map(([v, label]) => h('button.btn.small', { type: 'button', 'aria-pressed': String(v === c.value), onclick: (e) => { vals[c.key] = v; bs.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); bs.forEach((b) => b.classList.toggle('picked', b === e.currentTarget)); } }, label));
        bs.forEach((b, i) => b.classList.toggle('picked', c.options[i][0] === c.value));
        controls.push(h('div.mimo-choice', {}, h('span.small', {}, `${c.label}: `), ...bs));
      }
      for (const p of resolve2(spec.params, ctx) || []) {
        vals[p.key] = p.value;
        const out = h('output', {}, `${p.label} = ${fmt(p.value, 2)}`);
        const sl = h('input.range', { type: 'range', min: p.min, max: p.max, step: p.step, value: p.value, 'aria-label': p.label, oninput: (e) => { vals[p.key] = Number(e.currentTarget.value); out.textContent = `${p.label} = ${fmt(vals[p.key], 2)}`; } });
        controls.push(h('label.bridge-slider', {}, sl, out));
      }
      const fb = h('div.feedback', { role: 'status' });
      let passed = false, attempts = 0, busy = false;
      const go = h('button.btn.primary', { type: 'button', onclick: () => {
        if (busy) return; busy = true;
        attempts++;
        const sim = X.simulate(spec.build(spec.setup(ctx), { ...vals }, ctx));
        ctx.store.mimo = sim;
        view.animate(sim.log, resolve2(spec.draw, ctx) ?? {}, () => {
          busy = false;
          const res = spec.check(sim, ctx, { ...vals });
          clear(fb);
          fb.append(h(res.ok ? 'p.ok' : 'p.bad', {}, res.ok ? '✓ ' : '✗ ', res.msg));
          if (res.ok && !passed) { passed = true; if (spec.record) api.record(spec.record, true); }
          if (!res.ok && spec.record === 'transfer' && attempts === 1) api.record('transfer', false);
          if (passed) fb.append(continueBtn(api));
        });
      } }, 'شغِّل');
      api.ui(h('div.beat-bridge', {}, view.cv, ...controls, go, fb));
      requestAnimationFrame(() => view.paint([], {}));
    },
  };
}

// Measurements on the 2×2 process.
const ROS = X.ROSENBROCK;
const NEG = [[{ K: 0.5, T: 1 }, { K: 2, T: 2 }], [{ K: 1, T: 1.5 }, { K: 1, T: 1 }]];
const openStep = (G, j, dur = 10) => ({ G, h: 0.01, duration: dur, loops: [{ auto: false, steps: j === 0 ? [{ t: 0.5, v: 1 }] : [] }, { auto: false, steps: j === 1 ? [{ t: 0.5, v: 1 }] : [] }] });
// static gain g_ij read from the end of an open-loop unit step in input j
export function measuredGain(G, i, j) { const s = X.simulate(openStep(G, j, 10 * Math.max(...G.flat().map((c) => c.T)) + 1)); return s.log.at(-1)[i ? 'y2' : 'y1']; }
export const measuredK = (G) => [[measuredGain(G, 0, 0), measuredGain(G, 0, 1)], [measuredGain(G, 1, 0), measuredGain(G, 1, 1)]];
// loop 1 open with a unit step in u1, loop 2 closed tight: the static gain u1 → y1 that remains
export const tightCfg = (G) => ({ G, h: 0.01, duration: 14, loops: [{ auto: false, steps: [{ t: 0.5, v: 1 }] }, { Kp: 2, Ki: 4 }] });
// settling after r1 steps at t = 0 and r2 at t = 10: last time either output is outside ±tol of its target
export function settleAfter(log, tol = 0.05, tStep2 = 10, r2v = 1, r1v = 1) {
  let t1 = 0, t2 = 0;
  for (const p of log) {
    const bad = Math.abs(p.y1 - r1v) > tol || Math.abs(p.y2 - (p.t >= tStep2 ? r2v : 0)) > tol * Math.max(1, r2v);
    if (bad && p.t < tStep2) t1 = p.t;
    if (bad && p.t >= tStep2) t2 = p.t - tStep2;
  }
  return { t1, t2 };
}
// Single-loop PI on 1/(s+1): s² + (1 + K)s + K/T_i = 0, so ω0 = √(K/T_i) and ζ = (1 + K)/(2ω0).
export const piZeta = (K, Ti) => (1 + K) / (2 * Math.sqrt(K / Ti));
const BOOK_PI = { K: 19, Ti: 0.19 };
const rosenCfg = (K1, Ti1, K2, Ti2, o = {}) => ({ G: ROS, h: 0.005, duration: 20, loops: [{ Kp: K1, Ki: K1 / Ti1, b: 1 }, { Kp: K2, Ki: K2 / Ti2, b: 1 }], r: [[{ t: 0, v: 1 }], [{ t: 10, v: 1 }]], limit: 50, ...o });
const ROSEN_GOAL = 6;
export function rosenCheck(sim) {
  if (sim.diverged) return { ok: false, msg: `تباعدت الحلقتان عند ${sim.log.at(-1).t.toFixed(2)} s: الكسب أكبر مما تحتمله العملية.` };
  const s = settleAfter(sim.log);
  const pk = Math.max(...sim.log.filter((p) => p.t >= 10).map((p) => Math.abs(p.y1 - 1)));
  const ok = s.t1 <= ROSEN_GOAL && s.t2 <= ROSEN_GOAL;
  return { ok, s, pk, msg: tx`بعد خطوة المرجع الأول دخل المخرجان حدود $\pm 0.05$ بعد $${s.t1.toFixed(2)}\,\mathrm{s}$، وبعد خطوة الثاني بعد $${s.t2.toFixed(2)}\,\mathrm{s}$ (المطلوب $${ROSEN_GOAL}$ لكلٍّ). وأبعد ما انحرف $y_1$ حين تحرّك المرجع الثاني: $${pk.toFixed(2)}$.${ok ? '' : s.t1 > 9.9 || s.t2 > 9.9 ? ' لم يستقر قبل الخطوة التالية: الحلقة بطيئة جدًّا أو متذبذبة.' : ''}` };
}
const negCfg = (pair, Kp, Ki) => ({ G: NEG, h: 0.01, duration: 30, pair, loops: [{ Kp, Ki }, { Kp, Ki }], r: [[{ t: 1, v: 1 }], [{ t: 1, v: 0.5 }]], limit: 50 });
export function negCheck(sim) {
  if (sim.diverged) return { ok: false, msg: `تباعدت الحلقتان عند ${sim.log.at(-1).t.toFixed(1)} s.` };
  const tail = sim.log.filter((p) => p.t >= 25);
  const e1 = Math.max(...tail.map((p) => Math.abs(p.y1 - 1))), e2 = Math.max(...tail.map((p) => Math.abs(p.y2 - 0.5)));
  const ok = e1 <= 0.03 && e2 <= 0.03;
  return { ok, msg: tx`في آخر خمس ثوانٍ: أبعد $y_1$ عن مرجعه $${e1.toFixed(3)}$، وأبعد $y_2$ $${e2.toFixed(3)}$ (المسموح $0.03$).${ok ? '' : ' لم تصل الحلقتان.'}` };
}
// Random static gains for the transfer case: keep λ away from the ambiguous 0.5.
export function randomGains(rng) {
  for (let tries = 0; tries < 200; tries++) {
    const mag = () => [0.5, 1, 1.5, 2, 3][rng.int(0, 4)];
    const K = [[mag(), mag()], [mag(), mag()]];
    const neg = rng.int(0, 4);
    if (neg < 4) { const i = neg >> 1, j = neg & 1; K[i][j] = -K[i][j]; }
    const det = K[0][0] * K[1][1] - K[0][1] * K[1][0];
    if (Math.abs(det) < 0.2) continue;
    const l = X.lambda(K);
    if (Math.abs(l - 0.5) < 0.2 || Math.abs(l) > 8) continue;
    return { K, T: [[1, 1.5], [2, 1]] };
  }
  return { K: [[0.5, 2], [1, 1]], T: [[1, 1.5], [2, 1]] };   // a generator that never varies (tests that stub rng)
}
const varsG = (v) => v.K.map((row, i) => row.map((K, j) => ({ K, T: v.T[i][j] })));

const MIMO_LESSON = [
  tx`**عملية متعددة المتغيرات**: مدخلان $u_1, u_2$ ومخرجان $y_1, y_2$، وكل مدخل يحرّك المخرجين كليهما. نكتب $g_{ij}$ للأثر من المدخل $j$ إلى المخرج $i$: $$y_1 = g_{11}u_1 + g_{12}u_2,\qquad y_2 = g_{21}u_1 + g_{22}u_2.$$ وفي الثبات يصير كل $g_{ij}$ عددًا: **كسبه الساكن** $g_{ij}(0)$.`,
  tx`**مسألة المزاوجة** (pairing): نريد متحكمين PI بسيطين. أيُّ مدخل يضبط أيَّ مخرج؟ $u_1 \to y_1$ و$u_2 \to y_2$، أم بالعكس؟ إن كان الترابط ضعيفًا فالجواب ظاهر من استجابات الخطوة. وإن كان قويًّا فالحلقتان تتدافعان: كل متحكم يحرّك مخرج صاحبه.`,
];
const RGA_LESSON = [
  tx`**الكسب النسبي من الجبر وحده.** أغلِق الحلقة الثانية إغلاقًا محكمًا، فيبقى $y_2 = 0$ في الثبات: $$g_{21}u_1 + g_{22}u_2 = 0 \;\Rightarrow\; u_2 = -\frac{g_{21}}{g_{22}}\,u_1.$$ عوّض في $y_1$: $$y_1 = \Big(g_{11} - \frac{g_{12}\,g_{21}}{g_{22}}\Big)u_1.$$ فكسب $u_1 \to y_1$ كان $g_{11}$ والحلقة الثانية مفتوحة، وصار $g_{11} - \frac{g_{12}g_{21}}{g_{22}}$ وهي محكمة.`,
  tx`**مصفوفة الكسب النسبي** (relative gain array, RGA) لبريستول: نسبة الكسبين $$\begin{gathered} \lambda = \frac{g_{11}}{g_{11} - g_{12}g_{21}/g_{22}} = \frac{g_{11}\,g_{22}}{g_{11}\,g_{22} - g_{12}\,g_{21}}, \\ R = \begin{pmatrix}\lambda & 1 - \lambda\\ 1 - \lambda & \lambda\end{pmatrix}. \end{gathered}$$ كل صف وكل عمود مجموعه $1$. والعنصر خارج القطر $1 - \lambda$ هو الكسب النسبي للمزاوجة المعكوسة ($u_2 \to y_1$، $u_1 \to y_2$).`,
  tx`**القاعدة** (الكتاب): $\lambda = 1$ لا ترابط. $\lambda = 0$: لا ترابط أيضًا، لكن اعكس المزاوجة. $\lambda < 0.5$: اعكس المزاوجة. $\lambda = 0.5$: أسوأ ترابط. و$\lambda$ خارج $[0.67,\ 1.5]$: **فكّ الترابط** قد يحسّن التحكم كثيرًا. والقاعدة العامة: زاوِج حيث الكسب النسبي **موجب وأقرب إلى 1**، ولا تزاوج على كسب نسبي سالب أبدًا.`,
];
const DECOUPLE_LESSON = [
  tx`**فكّ الترابط** (decoupling، يذكره الكتاب ولا يفصّله؛ الصيغة من خارجه): بين المتحكمين والعملية مصفوفة ثابتة $D$، فالمدخلان $u = D\,c$ حيث $c$ مخرجا المتحكمين. نختار $$D = G(0)^{-1}\begin{pmatrix} g_{11}(0) & 0\\ 0 & g_{22}(0)\end{pmatrix},$$ فتصير العملية في الثبات قُطرية: كل متحكم يرى $g_{ii}(0)$ وحده.`,
  tx`لعملية روزنبروك $G(0) = \begin{pmatrix}1 & 2/3\\ 1 & 1\end{pmatrix}$، والمحدِّد $1 - \frac23 = \frac13$، فإن $$G(0)^{-1} = 3\begin{pmatrix}1 & -2/3\\ -1 & 1\end{pmatrix} = \begin{pmatrix}3 & -2\\ -3 & 3\end{pmatrix} = D.$$ وهو فكٌّ **ساكن**: يُلغي الترابط في الثبات، ويبقى الترابط في الحركة العابرة.`,
];
const ROSEN_LESSON = [
  tx`**عملية روزنبروك** (الكتاب، المثال 7.8): $$\begin{gathered} G(s) = \begin{pmatrix}\dfrac{1}{s+1} & \dfrac{2}{s+3}\\[2mm] \dfrac{1}{s+1} & \dfrac{1}{s+1}\end{pmatrix}, \\ G(0) = \begin{pmatrix}1 & 2/3\\ 1 & 1\end{pmatrix}. \end{gathered}$$`,
  tx`كل حلقة وحدها $\frac{1}{s+1}$. والمتحكم PI ($K_p = K$، $K_i = K/T_i$؛ الوزن $b = 0$ في الكتاب و$b = 1$ هنا، والوزن لا يغيّر الأقطاب) يعطي الحلقة المغلقة $$s^2 + (1 + K)\,s + \frac{K}{T_i} = 0 .$$ (اضرب $1 + C(s)G(s) = 0$ في $s(s+1)$.) فالتردد الطبيعي $\omega_0 = \sqrt{K/T_i}$ ونسبة التخميد $\zeta = \frac{1 + K}{2\,\omega_0}$ (التمهيد الرياضي، باب «الرتبة الثانية»).`,
  tx`**صفر في النصف الأيمن.** أغلِق الحلقة الثانية إغلاقًا محكمًا، فترى الحلقة الأولى $$g_{11} - \frac{g_{12}g_{21}}{g_{22}} = \frac{1}{s+1} - \frac{2}{s+3} = \frac{1 - s}{(s+1)(s+3)} .$$ ومحدِّد المصفوفة $\det G(s) = \frac{1 - s}{(s+1)^2(s+3)}$. كلاهما يُعدم عند $s = +1$: صفر في النصف الأيمن من المستوى، فالعملية **غير أصغرية الطور**، ويبدأ جوابها في الاتجاه المعاكس. والكسب العالي معها مستحيل.`,
  tx`**خطآن في الكتاب.** يقول الكتاب إن $K = 19$ و$T_i = 0.19$ تعطيان $\zeta = 0.7$ و$\omega_0 = 10$. والحساب: $\omega_0 = \sqrt{19/0.19} = 10$ صحيح، و$\zeta = \frac{20}{20} = 1.0$ لا $0.7$. (لـ $\zeta = 0.7$ يلزم $K = 13$ و$T_i = 0.13$.) ويطبع الكتاب الصفر عند $s = -1$، وصوابه $s = +1$، وإلا لما كانت العملية غير أصغرية الطور.`,
];

export const RGA = {
  id: 'rga', num: null, title: 'حلقتان تتدافعان', place: 'وحدة الخلط في محطة الضخ',
  skill: 'العملية ذات المدخلين والمخرجين، ومسألة المزاوجة، ومصفوفة الكسب النسبي من الكسوب الساكنة بالجبر وحده، وقاعدة بريستول، وحدود الكسب العالي مع صفر في النصف الأيمن، ونظرة إلى فكّ الترابط.',
  missions: [
    {
      id: 'rg-interact', noStage: true, title: 'كل صمام يحرّك المخرجين',
      outro: 'قستَ الكسوب الأربعة، وحسبتَ منها ما يحدث لحلقة إذا أُغلقت جارتها.',
      explain: {
        show: () => tx`عملية روزنبروك بمدخلين ومخرجين، تُحاكى بتكامل عددي لكل قناة.`,
        derive: [...MIMO_LESSON, ...RGA_LESSON],
      },
      beats: [
        lesson('في محطة الضخ وحدة خلط بصمامين ومخرجين. كل صمام يحرّك المخرجين كليهما.', MIMO_LESSON),
        mimoTest({
          title: 'اختبارا الخطوة في الحلقة المفتوحة',
          say: 'افتح كل صمام وحده خطوةً قدرها 1 عند 0.5 s، وانظر إلى المخرجين.',
          objective: 'أجرِ الاختبارين.',
          tests: [
            { id: 'u1', label: 'خطوة في u1', cfg: () => openStep(ROS, 0), read: (s) => tx`بعد خطوة $u_1$: $y_1 \to ${s.log.at(-1).y1.toFixed(3)}$ و$y_2 \to ${s.log.at(-1).y2.toFixed(3)}$.` },
            { id: 'u2', label: 'خطوة في u2', cfg: () => openStep(ROS, 1), read: (s) => tx`بعد خطوة $u_2$: $y_1 \to ${s.log.at(-1).y1.toFixed(3)}$ و$y_2 \to ${s.log.at(-1).y2.toFixed(3)}$.` },
          ],
        }),
        numeric({
          question: tx`ما الكسب الساكن $g_{12}(0)$، أي من $u_2$ إلى $y_1$؟`,
          value: () => measuredGain(ROS, 0, 1), tol: { abs: 0.01 }, unit: '', digits: 3,
          hints: () => [tx`الأول من الرقمين بعد خطوة $u_2$، مقسومًا على مقدار الخطوة $1$.`],
          solution: (ctx, v) => tx`$g_{12}(0) = ${v.toFixed(3)} = \frac{2}{3}$.`,
        }),
        lesson('لو أُغلقت الحلقة الثانية: ماذا يبقى من كسب الحلقة الأولى؟', RGA_LESSON),
        numeric({
          question: () => { const K = measuredK(ROS); return tx`من الاختبارين: $g_{11} = ${K[0][0].toFixed(3)}$، $g_{12} = ${K[0][1].toFixed(3)}$، $g_{21} = ${K[1][0].toFixed(3)}$، $g_{22} = ${K[1][1].toFixed(3)}$. احسب الكسب النسبي $\lambda$.`; },
          value: () => X.lambda(measuredK(ROS)), tol: { abs: 0.05 }, unit: '', digits: 2,
          hints: () => [tx`$\lambda = \frac{g_{11}g_{22}}{g_{11}g_{22} - g_{12}g_{21}}$.`, tx`المقام $1 - \frac23 = \frac13$.`],
          solution: (ctx, v) => tx`$\lambda = \frac{1}{1/3} = ${v.toFixed(2)}$، و$R = \begin{pmatrix}3 & -2\\ -2 & 3\end{pmatrix}$.`,
        }),
        mimoPredict({
          id: 'rg-tight',
          say: tx`الحلقة الأولى مفتوحة، و$u_1$ يقفز إلى $1$ عند $0.5\,\mathrm{s}$. والحلقة الثانية مغلقة بمتحكم PI يحفظ $y_2 = 0$.`,
          setup: () => tightCfg(ROS),
          question: tx`إلى كم يستقر $y_1$؟`,
          options: [{ id: 'one', text: 'إلى 1، كما في الحلقة المفتوحة' }, { id: 'third', text: 'إلى 1/3' }, { id: 'three', text: 'إلى 3' }],
          outcome: (sim) => { const y = sim.log.at(-1).y1; return [['one', 1], ['third', 1 / 3], ['three', 3]].reduce((b, c) => (Math.abs(y - c[1]) < Math.abs(y - b[1]) ? c : b))[0]; },
          reveal: (ctx, sim) => { const p = sim.log.at(-1); return tx`استقر $y_1$ على $${fz(p.y1)}$، و$y_2 = ${fz(p.y2)}$، والمتحكم الثاني دفع $u_2$ إلى $${fz(p.u2)}$ ليمسك $y_2$. فالكسب صار $\frac{1}{3}$ بعد أن كان $1$، والنسبة $\lambda = \frac{1}{1/3} = 3$. حلقةٌ ضُبطت وجارتها مفتوحة ينقص كسبها إلى الثلث حين تُغلق جارتها، فتصير أبطأ كثيرًا.`; },
        }),
        choice({
          question: tx`$\lambda = 3$ لهذه العملية. ماذا يعني للمزاوجة؟`,
          options: [
            { id: 'keep', text: tx`المزاوجة القطرية صحيحة (الكسب النسبي الآخر $1 - \lambda = -2$ سالب)، غير أنّ الترابط قوي لأن $\lambda$ خارج $[0.67,\ 1.5]$` },
            { id: 'swap', text: 'اعكس المزاوجة' },
            { id: 'none', text: 'لا ترابط' },
          ],
          answer: 'keep',
          feedback: (ctx, id) => (id === 'keep' ? 'نعم. والكتاب يوصي هنا بفكّ الترابط. وستعرف بعد قليل أن الكسب النسبي لا يقول كل شيء عن هذه العملية.' : id === 'swap' ? tx`المزاوجة المعكوسة كسبها النسبي $1 - 3 = -2$: سالب، فلا تزاوج عليه.` : tx`لا ترابط يعني $\lambda = 1$ أو $0$.`),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'rg-pair', noStage: true, title: 'الكسب النسبي السالب',
      outro: 'رأيتَ أن المزاوجة على كسب نسبي سالب تُسقط الحلقتين، وأن عكسها يصلحهما.',
      explain: {
        show: () => tx`العملية $G(0) = \begin{pmatrix}0.5 & 2\\ 1 & 1\end{pmatrix}$، والثوابت الزمنية $1, 2, 1.5, 1\,\mathrm{s}$.`,
        derive: [
          ...RGA_LESSON,
          tx`**لماذا يُسقط الكسب النسبي السالب الحلقتين؟** مع $\lambda < 0$ يعكس إغلاقُ حلقةٍ إشارةَ الكسب الذي تراه جارتها. فالمتحكم الذي ضُبط إشارته على كسب موجب يرى في الثبات كسبًا سالبًا، فيدفع في الاتجاه الخطأ، وتكامله يجمع الخطأ بلا حد.`,
        ],
      },
      beats: [
        lesson('خلاط آخر في المحطة، بكسوب أخرى. احسب قبل أن تُغلق الحلقتين.', [
          tx`الكسوب الساكنة: $g_{11} = 0.5$، $g_{12} = 2$، $g_{21} = 1$، $g_{22} = 1$. كلها موجبة.`,
          RGA_LESSON[2],
        ]),
        numeric({
          question: tx`احسب $\lambda$ لهذه العملية.`,
          value: () => X.lambda(measuredK(NEG)), tol: { abs: 0.03 }, unit: '', digits: 3,
          hints: () => [tx`$\lambda = \frac{0.5 \times 1}{0.5 \times 1 - 2 \times 1}$.`],
          solution: (ctx, v) => tx`$\lambda = \frac{0.5}{-1.5} = ${v.toFixed(3)}$، والمزاوجة المعكوسة كسبها النسبي $1 - \lambda = ${(1 - v).toFixed(3)}$.`,
        }),
        mimoPredict({
          id: 'rg-neg',
          say: tx`المزاوجة القطرية ($u_1 \to y_1$، $u_2 \to y_2$)، ومتحكما PI متواضعان ($K_p = 0.5$، $K_i = 0.5$). المرجعان $1$ و$0.5$ عند $1\,\mathrm{s}$.`,
          setup: () => negCfg('diag', 0.5, 0.5),
          question: 'ماذا يحدث؟',
          options: [{ id: 'settle', text: 'تستقر الحلقتان، ببطء' }, { id: 'diverge', text: 'تتباعد الحلقتان' }, { id: 'one', text: 'تستقر الأولى وتتباعد الثانية وحدها' }],
          outcome: (sim) => (sim.diverged ? 'diverge' : negCheck(sim).ok ? 'settle' : 'one'),
          reveal: (ctx, sim) => { const r = X.closedLoopPoles({ G: NEG, pair: 'diag', loops: [{ Kp: 0.5, Ki: 0.5 }, { Kp: 0.5, Ki: 0.5 }] }); return tx`${sim.diverged ? `تباعدت الحلقتان: بلغ مخرجٌ 50 عند ${sim.log.at(-1).t.toFixed(1)} s.` : 'لم تتباعد.'} وأكبر جزء حقيقي لأقطاب الحلقة المغلقة $${X.maxRe(r).toFixed(3)}$: موجب، فالمنظومة غير مستقرة مهما صبرت.`; },
        }),
        mimoFly({
          say: 'اختر المزاوجة، ثم كسبي المتحكمين (الكسبان نفسهما للحلقتين).',
          objective: tx`$y_1 \to 1$ و$y_2 \to 0.5$، وكلاهما في حدود $0.03$ في آخر خمس ثوانٍ.`,
          setup: () => negCfg('diag', 0.5, 0.5),
          choices: [{ key: 'pair', label: 'المزاوجة', value: 'diag', options: [['diag', 'u1→y1 و u2→y2'], ['swap', 'u2→y1 و u1→y2']] }],
          params: [{ key: 'Kp', label: 'Kp', min: 0, max: 2, step: 0.1, value: 0.5 }, { key: 'Ki', label: 'Ki', min: 0, max: 2, step: 0.1, value: 0.5 }],
          build: (cfg, v) => negCfg(v.pair, v.Kp, v.Ki),
          check: (sim) => negCheck(sim),
          record: 'control',
        }),
        choice({
          question: 'ما قاعدة بريستول في المزاوجة؟',
          options: [
            { id: 'pos', text: 'زاوِج حيث الكسب النسبي موجب وأقرب إلى 1' },
            { id: 'big', text: 'زاوِج حيث الكسب الساكن g_ij أكبر' },
            { id: 'diag', text: 'زاوِج دائمًا على القطر' },
          ],
          answer: 'pos',
          feedback: (ctx, id) => (id === 'pos' ? tx`نعم. هنا $1 - \lambda = 1.33$ موجب وقريب من $1$، فالمزاوجة المعكوسة. لاحظ أن $g_{11} = 0.5$ صغير و$g_{12} = 2$ كبير، والقاعدة لا تحكم بكسب قناة واحدة.` : id === 'big' ? tx`الكسب الأكبر هنا $g_{12} = 2$، وهو يوافق المزاوجة الصحيحة مصادفةً. القاعدة تحكم بالكسب النسبي، لأنه يرى أثر الحلقة الأخرى.` : 'رأيتَ المزاوجة القطرية تُسقط الحلقتين.'),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'rg-rosen', noStage: true, title: 'ضبطٌ مثالي لحلقة وحدها',
      outro: 'عرفتَ أن الكسب النسبي لا يقول كل شيء: صفرٌ في النصف الأيمن يحدّ سرعة الحلقتين مهما زاوجت.',
      explain: {
        show: () => tx`عملية روزنبروك، والمزاوجة القطرية.`,
        derive: [...ROSEN_LESSON, ...DECOUPLE_LESSON],
      },
      beats: [
        lesson('عُد إلى وحدة الخلط الأولى. الكتاب يضبط كل حلقة وحدها ضبطًا ممتازًا، ثم يغلقهما معًا.', ROSEN_LESSON.slice(0, 2)),
        numeric({
          question: tx`الكتاب يختار $K = ${BOOK_PI.K}$ و$T_i = ${BOOK_PI.Ti}$. احسب نسبة التخميد $\zeta$ لحلقة واحدة $\frac{1}{s+1}$.`,
          value: () => piZeta(BOOK_PI.K, BOOK_PI.Ti), tol: { abs: 0.02 }, unit: '', digits: 2,
          hints: () => [tx`$\omega_0 = \sqrt{19/0.19} = 10$.`, tx`$\zeta = \frac{1 + 19}{2 \times 10}$.`],
          solution: (ctx, v) => tx`$\zeta = ${v.toFixed(2)}$.`,
          after: () => tx`والكتاب يكتب $\zeta = 0.7$: خطأ. الحساب يعطي $1.0$، وجواب الحلقة الواحدة بلا تجاوز.`,
        }),
        mimoPredict({
          id: 'rg-19',
          say: tx`أغلِق الحلقتين معًا بضبط الكتاب $K = 19$، $T_i = 0.19$ لكلٍّ منهما. المرجع الأول يقفز إلى $1$ عند $0$، والثاني عند $10\,\mathrm{s}$.`,
          setup: () => rosenCfg(19, 0.19, 19, 0.19),
          question: 'ماذا يحدث؟',
          options: [{ id: 'fast', text: 'تستقر الحلقتان بسرعة، كما تستقر كل واحدة وحدها' }, { id: 'slow', text: 'تستقران ببطء' }, { id: 'unstable', text: 'تتباعدان' }],
          outcome: (sim) => (sim.diverged ? 'unstable' : rosenCheck(sim).ok ? 'fast' : 'slow'),
          reveal: (ctx, sim) => { const r = X.closedLoopPoles({ G: ROS, loops: [{ Kp: 19, Ki: 100 }, { Kp: 19, Ki: 100 }] }); const pos = r.filter((z) => z[0] > 0).map((z) => z[0].toFixed(2)); return tx`${sim.diverged ? `تباعدتا عند ${sim.log.at(-1).t.toFixed(2)} s.` : ''} الأقطاب ذات الجزء الحقيقي الموجب: $${pos.join(',\\ ')}$. كل حلقة وحدها مستقرة ومخمّدة تمامًا، ومعًا غير مستقرتين.`; },
        }),
        lesson('لماذا؟ انظر إلى ما تراه الحلقة الأولى حين تكون الثانية محكمة.', ROSEN_LESSON.slice(2)),
        mimoFly({
          say: tx`أبطِئ الحلقتين حتى تستقرا. الكتاب يقترح $K = 2$، $T_i = 0.5$ للأولى و$K = 0.8$، $T_i = 0.7$ للثانية: كسوبٌ أصغر من ضبط الحلقة الواحدة بأكثر من رتبة. هنا الضبط نفسه للحلقتين.`,
          objective: tx`تستقر الحلقتان، ويدخل المخرجان حدود $\pm 0.05$ في $${ROSEN_GOAL}\,\mathrm{s}$ بعد كل خطوة.`,
          setup: () => rosenCfg(19, 0.19, 19, 0.19),
          params: [{ key: 'K', label: 'K', min: 0.5, max: 20, step: 0.5, value: 19 }, { key: 'Ti', label: 'Ti', min: 0.05, max: 2.5, step: 0.01, value: 0.19 }],
          build: (cfg, v) => rosenCfg(v.K, v.Ti, v.K, v.Ti),
          check: (sim) => rosenCheck(sim),
          record: 'control',
        }),
        lesson('والكتاب يوصي بفكّ الترابط حين يكون λ بعيدًا عن 1. انظر ما يفعله الفكّ الساكن هنا.', DECOUPLE_LESSON),
        mimoPredict({
          id: 'rg-decouple',
          say: tx`الحلقتان مفتوحتان، وبين المتحكمين والعملية الفكّ $D = \begin{pmatrix}3 & -2\\ -3 & 3\end{pmatrix}$. مخرج المتحكم الثاني $c_2$ يقفز إلى $1$ عند $0.5\,\mathrm{s}$.`,
          setup: () => ({ G: ROS, h: 0.01, duration: 10, D: X.staticDecoupler(X.gain0(ROS)), loops: [{ auto: false }, { auto: false, steps: [{ t: 0.5, v: 1 }] }] }),
          question: tx`ماذا يفعل $y_1$؟`,
          options: [{ id: 'still', text: 'لا يتحرك أبدًا' }, { id: 'bump', text: 'يتحرك ثم يعود إلى 0' }, { id: 'moves', text: 'ينتقل إلى قيمة جديدة ويبقى' }],
          outcome: (sim) => { const pk = Math.max(...sim.log.map((p) => Math.abs(p.y1))), end = Math.abs(sim.log.at(-1).y1); return end > 0.05 ? 'moves' : pk > 0.05 ? 'bump' : 'still'; },
          reveal: (ctx, sim) => { const pk = sim.log.reduce((b, p) => (Math.abs(p.y1) > Math.abs(b.y1) ? p : b)); const e = sim.log.at(-1); return tx`بلغ $y_1$ أقصاه $${pk.y1.toFixed(3)}$ عند $${pk.t.toFixed(2)}\,\mathrm{s}$، ثم عاد إلى $${fz(e.y1)}$، و$y_2 \to ${fz(e.y2)}$. الفكّ الساكن أزال الترابط في الثبات وحده: القناة من $c_2$ إلى $y_1$ صارت $\frac{4s}{(s+1)(s+3)}$، كسبها الساكن صفر وحركتها العابرة لا.`; },
        }),
        choice({
          question: tx`لماذا تعجز الحلقتان عن الكسب العالي في عملية روزنبروك، مع أن كل حلقة وحدها $\frac{1}{s+1}$؟`,
          options: [
            { id: 'rhp', text: tx`حين تُغلق الحلقة الأخرى ترى الحلقة صفرًا في النصف الأيمن عند $s = +1$، والكسب العالي يدفع قطبًا نحوه فيعبر` },
            { id: 'lambda', text: tx`لأن $\lambda$ كبير وحده` },
            { id: 'delay', text: 'بسبب زمن ميت في القنوات' },
          ],
          answer: 'rhp',
          feedback: (ctx, id) => (id === 'rhp' ? tx`نعم. الكسب العالي يدفع أقطاب الحلقة المغلقة نحو أصفار الحلقة المفتوحة، وهذا الصفر في النصف الأيمن. والكتاب يطبعه عند $s = -1$، والصحيح $s = +1$. ومنه حدّ الكتاب: «الكسب النسبي لا يلتقط كل وجوه الترابط».` : id === 'lambda' ? 'الكسب النسبي يأتي من الكسوب الساكنة وحدها، ولا يرى الحركة.' : 'لا زمن ميت في عملية روزنبروك.'),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'rg-transfer', noStage: true, title: 'خلاط مجهول',
      outro: 'حسبتَ الكسب النسبي لعملية جديدة، واخترتَ المزاوجة بقاعدة بريستول.',
      vars: randomGains,
      explain: {
        show: (c) => { const K = c.vars?.K; return K ? tx`$G(0) = \begin{pmatrix}${K[0][0]} & ${K[0][1]}\\ ${K[1][0]} & ${K[1][1]}\end{pmatrix}$.` : ''; },
        derive: RGA_LESSON,
      },
      beats: [
        mimoTest({
          title: 'اختبارا الخطوة على الخلاط الجديد',
          say: 'خلاط جديد في المحطة. افتح كل صمام وحده خطوةً قدرها 1، واقرأ الكسوب الأربعة.',
          objective: 'أجرِ الاختبارين.',
          draw: { clip: 4 },
          tests: [
            { id: 'u1', label: 'خطوة في u1', cfg: (ctx) => openStep(varsG(ctx.vars), 0, 21), read: (s) => tx`بعد خطوة $u_1$: $y_1 \to ${s.log.at(-1).y1.toFixed(3)}$ و$y_2 \to ${s.log.at(-1).y2.toFixed(3)}$.` },
            { id: 'u2', label: 'خطوة في u2', cfg: (ctx) => openStep(varsG(ctx.vars), 1, 21), read: (s) => tx`بعد خطوة $u_2$: $y_1 \to ${s.log.at(-1).y1.toFixed(3)}$ و$y_2 \to ${s.log.at(-1).y2.toFixed(3)}$.` },
          ],
        }),
        numeric({
          question: (ctx) => { const K = measuredK(varsG(ctx.vars)); return tx`الكسوب المقيسة: $g_{11} = ${K[0][0].toFixed(3)}$، $g_{12} = ${K[0][1].toFixed(3)}$، $g_{21} = ${K[1][0].toFixed(3)}$، $g_{22} = ${K[1][1].toFixed(3)}$. احسب $\lambda$.`; },
          value: (ctx) => X.lambda(measuredK(varsG(ctx.vars))), tol: { abs: 0.03 }, unit: '', digits: 3,
          hints: () => [tx`$\lambda = \frac{g_{11}g_{22}}{g_{11}g_{22} - g_{12}g_{21}}$. انتبه للإشارات.`],
          solution: (ctx, v) => tx`$\lambda = ${v.toFixed(3)}$، و$1 - \lambda = ${(1 - v).toFixed(3)}$.`,
          record: 'transfer',
        }),
        choice({
          question: 'أي مزاوجة تختار؟',
          options: [{ id: 'diag', text: 'u1→y1 و u2→y2' }, { id: 'swap', text: 'u2→y1 و u1→y2' }],
          answer: (ctx) => (X.lambda(ctx.vars.K) >= 0.5 ? 'diag' : 'swap'),
          feedback: (ctx, id, ans) => { const l = X.lambda(ctx.vars.K); return id === ans ? tx`نعم. الكسب النسبي للمزاوجة التي اخترتها $${(ans === 'diag' ? l : 1 - l).toFixed(2)}$، موجب وأقرب إلى $1$ من الآخر ($${(ans === 'diag' ? 1 - l : l).toFixed(2)}$).${Math.abs((ans === 'diag' ? l : 1 - l) - 1) > 0.5 ? ' وهو بعيد عن 1، فالترابط قوي، والكتاب يوصي بفكّه.' : ''}` : tx`الكسب النسبي لهذه المزاوجة $${(id === 'diag' ? l : 1 - l).toFixed(2)}$، والآخر $${(id === 'diag' ? 1 - l : l).toFixed(2)}$.`; },
          record: 'transfer',
        }),
      ],
    },
  ],
};

export const BOOK_AUTO = [AUTOTUNE, OVERRIDE, RGA];
