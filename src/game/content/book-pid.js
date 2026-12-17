// Book chapters on the PID controller and on process models, after Åström & Hägglund (1995):
//   forms  — ch. 3 §3.3–3.4: parallel / standard / series forms, Ti and Td, the derivative filter N,
//            setpoint weights b and c (two degrees of freedom) and the derivative kick;
//   areas  — ch. 2 §2.4–2.5: static gain, the tangent and 63 % methods, the method of areas, τ;
//   relay  — ch. 2 §2.6: ultimate gain and period, relay feedback, the describing function 4d/(πa),
//            hysteresis.
// Written to docs/STYLE_AR.md (see extra.js F1 for the reference chapter). Every graded number comes
// from a flight or from a computation on a logged flight; tests/book-pid.test.mjs checks the book values.

import { h } from '../../ui/dom.js';
import { fly, predict, choice, numeric, info, bridge } from '../../ui/beats.js';
import { drone, scene, M, flyNow, fmtN } from './common.js';
import { criticalKp } from '../../sim/analysis.js';
import { L } from '../../i18n.js';

const tx = String.raw;
const FONT = '12px "IBM Plex Sans Arabic", system-ui';
const lesson = (say, paras, extra = {}) => info({ say, body: () => paras.map((p) => h('p.lesson', {}, p)), ...extra });
const deg = (rad) => (rad * 180) / Math.PI;
// stepCfg and tanks take a parameter named L (dead time), which would shadow the translator there.
const stepLabel = (du) => L(`خطوة Δu = ${du}`, `step Δu = ${du}`);

// ---- shared measurements on logged flights (exported for the tests) -----------------------------

// Trapezoid integral of f(p) over the log between t0 and t1, with linear interpolation at the ends.
export function integrate(log, f, t0, t1) {
  let s = 0;
  for (let i = 1; i < log.length; i++) {
    const a = log[i - 1], b = log[i];
    if (b.t <= t0 || a.t >= t1) continue;
    const ta = Math.max(a.t, t0), tb = Math.min(b.t, t1);
    const fa = f(a), fb = f(b), span = b.t - a.t;
    const va = fa + (fb - fa) * ((ta - a.t) / span), vb = fa + (fb - fa) * ((tb - a.t) / span);
    s += 0.5 * (va + vb) * (tb - ta);
  }
  return s;
}
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Step-response analysis of an open-loop test (step of size du at tStep). key: 'y' or 'ym'.
//   K = Δy/Δu;  s(t) = (y − y0)/Δu;  A0 = ∫(K − s) dt;  T_ar = A0/K;  A1 = ∫_0^{T_ar} s dt;
//   T = e·A1/K;  L = T_ar − T;  τ = L/T_ar.  Tangent at the steepest point: L_t, a = R·L_t, T63, T_AC.
export function stepStats(log, { tStep = 0, du = 1, key = 'y', win = 0.5 } = {}) {
  const pre = log.filter((p) => p.t < tStep);
  const y0 = pre.length ? meanOf(pre.map((p) => p[key])) : log[0][key];
  const end = log.at(-1).t;
  const yInf = meanOf(log.filter((p) => p.t >= end - 2).map((p) => p[key]));
  const K = (yInf - y0) / du;
  const s = (p) => (p[key] - y0) / du;
  const A0 = integrate(log, (p) => K - s(p), tStep, end);
  const Tar = A0 / K;
  const A1 = integrate(log, s, tStep, tStep + Tar);
  const T = (Math.E * A1) / K, L = Tar - T;
  // steepest slope by a central difference over ±win seconds
  const dt = log[1].t - log[0].t, w = Math.max(1, Math.round(win / dt));
  let best = { R: -Infinity };
  for (let i = w; i < log.length - w; i++) {
    if (log[i].t < tStep) continue;
    const R = (s(log[i + w]) - s(log[i - w])) / (log[i + w].t - log[i - w].t);
    if (R > best.R) best = { R, t: log[i].t, s: s(log[i]) };
  }
  const Lt = best.t - tStep - best.s / best.R;
  const c63 = M.crossing(log.map((p) => ({ ...p, sN: s(p) })), 0.632 * K, { t0: tStep, key: 'sN' });
  const t63 = c63 ? c63.t - tStep : NaN;
  return { y0, yInf, K, A0, Tar, A1, T, L, tau: L / Tar, R: best.R, tInfl: best.t - tStep, sInfl: best.s, Lt, a: best.R * Lt, TAC: K / best.R, t63, T63: t63 - Lt, tauT: Lt / Tar };
}

// Limit cycle of a relay experiment, measured after t0: half peak-to-peak a, period from upward
// crossings of the mid level, switches per period (2 = clean), and the estimate 4d/(πa).
export function relayStats(log, d, t0 = 15) {
  const lg = log.filter((p) => p.t >= t0);
  const ys = lg.map((p) => p.y);
  const hi = Math.max(...ys), lo = Math.min(...ys), mid = (hi + lo) / 2, a = (hi - lo) / 2;
  const up = [];
  for (let i = 1; i < lg.length; i++) if (lg[i - 1].y < mid && lg[i].y >= mid) up.push(lg[i - 1].t + (mid - lg[i - 1].y) / (lg[i].y - lg[i - 1].y) * (lg[i].t - lg[i - 1].t));
  const P = up.length > 1 ? (up.at(-1) - up[0]) / (up.length - 1) : NaN;
  let sw = 0; for (let i = 1; i < lg.length; i++) if (lg[i].u !== lg[i - 1].u) sw++;
  const span = lg.at(-1).t - lg[0].t;
  return { a, P, Ku: (4 * d) / (Math.PI * a), perPeriod: sw / (span / P), peak: Math.max(Math.abs(hi), Math.abs(lo)) };
}

// Conversions between the three forms (book eqs. 3.16–3.17).
export const seriesToStandard = ({ K, Ti, Td }) => ({ K: (K * (Ti + Td)) / Ti, Ti: Ti + Td, Td: (Ti * Td) / (Ti + Td) });
export function standardToSeries({ K, Ti, Td }) {
  const disc = 1 - (4 * Td) / Ti;
  if (disc < 0) return null;
  const r = Math.sqrt(disc);
  return { K: (K / 2) * (1 + r), Ti: (Ti / 2) * (1 + r), Td: (Ti / 2) * (1 - r) };
}
export const standardToParallel = ({ K, Ti, Td }) => ({ Kp: K, Ki: K / Ti, Kd: K * Td });

// ---- the test processes --------------------------------------------------------------------------
// n equal tanks in series, each T·ẏᵢ + yᵢ = y_{i−1}: the book's test batch K e^{−sL}/(1 + sT)^n.
function tanks({ K = 1, T = 1, n = 3, L = 0, uMin = -20, uMax = 20 } = {}, ctrl = {}, extra = {}) {
  return {
    plant: 'process', params: { K, T, n, uMin, uMax },
    ctrl: { Kp: 0, Ki: 0, Kd: 0, Tf: 0, h: 0.01, hoverBias: 0, bw: 1, dSource: 'measurement', ...ctrl },
    actuator: { delay: L }, target: { r0: 0 }, init: { y: 0 }, duration: 20, physicsDt: 0.005, seed: 1, ...extra,
  };
}
const procScene = (yMin, yMax, o = {}) => scene({ time: 'day', band: false, yMin, yMax, ...o });

// ===================================================================================================
// Chapter «forms»: the PID controller as the book writes it
// ===================================================================================================

// Book Fig. 3.11, the well-damped case: K = 3, Ti = 2, Td = 0.7 on 1/(s + 1)^3.
const STD311 = { K: 3, Ti: 2, Td: 0.7 };
const PAR311 = standardToParallel(STD311);   // Kp 3, Ki 1.5, Kd 2.1
// A manual written for a series-form controller, and its parallel equivalent.
const MANUAL = { K: 2, Ti: 2, Td: 0.5 };
const MANUAL_STD = seriesToStandard(MANUAL);  // K 2.5, Ti 2.5, Td 0.4
const MANUAL_PAR = standardToParallel(MANUAL_STD);   // Kp 2.5, Ki 1, Kd 1
const manualCfg = (ctrl) => tanks({}, { Tf: 0.05, ...ctrl }, { target: { r0: 0, steps: [{ t: 1, r: 1 }] }, disturbances: [{ type: 'load', t0: 14, F: 0.3 }], duration: 24 });
const manualRef = () => flyNow(manualCfg(MANUAL_PAR));
function manualCheck(run) {
  const ref = manualRef().log;
  let dev = 0, at = 0;
  run.log.forEach((p, i) => { const d = Math.abs(p.y - (ref[i]?.y ?? p.y)); if (d > dev) { dev = d; at = p.t; } });
  const ok = dev <= 0.01;
  const c = run.cfg.ctrl;
  return { ok, marks: ok ? [] : [{ t: at, label: L('أكبر فرق', 'largest gap'), kind: 'coach' }], msg: ok ? L(tx`طابقت طيرتُك استجابة الدليل: أكبر فرق ${dev.toFixed(4)}. والمتحكم القياسي المكافئ $K = ${MANUAL_STD.K}$ و$T_i = ${MANUAL_STD.Ti}\,\mathrm{s}$ و$T_d = ${MANUAL_STD.Td}\,\mathrm{s}$.`, tx`Your flight matched the manual’s response: largest gap ${dev.toFixed(4)}. The equivalent standard controller is $K = ${MANUAL_STD.K}$, $T_i = ${MANUAL_STD.Ti}\,\mathrm{s}$, $T_d = ${MANUAL_STD.Td}\,\mathrm{s}$.`) : L(tx`ابتعدت طيرتك عن استجابة الدليل ${dev.toFixed(3)} عند $t = ${at.toFixed(1)}\,\mathrm{s}$، والحد 0.01. كسوبك: $K_p = ${c.Kp}$، $K_i = ${c.Ki}$، $K_d = ${c.Kd}$. حوِّل المتسلسلة إلى القياسية أولًا، ثم القياسية إلى المتوازية.`, tx`Your flight drifted ${dev.toFixed(3)} from the manual’s response at $t = ${at.toFixed(1)}\,\mathrm{s}$; the limit is 0.01. Your gains: $K_p = ${c.Kp}$, $K_i = ${c.Ki}$, $K_d = ${c.Kd}$. Convert the series form to the standard form first, then the standard form to the parallel form.`) };
}

// Disconnected valve: the tanks do not respond (K = 0), so the controller sees the error it is given.
const openCfg = (ctrl, extra = {}) => tanks({ K: 0 }, ctrl, { target: { r0: 1 }, duration: 8, ...extra });
const firstAt = (log, pred) => log.find(pred)?.t ?? NaN;

// The derivative filter mission: a pump shakes the level sensor at 10 Hz with amplitude 1 cm.
const VIB = { A: 0.01, f: 10 };
// The controller samples at 500 Hz here so that the continuous filter formula holds to about 1 %;
// hoverBias 1 holds the level at 1 with I = 0, so the loop starts at rest.
const filterCfg = (Tf, o = {}) => tanks({}, { ...PAR311, Tf, h: 0.002, hoverBias: 1, ...(o.ctrl || {}) }, { target: { r0: 1 }, init: { y: 1 }, duration: 20, physicsDt: 0.001, disturbances: [{ type: 'sensorSine', t0: 0, A: o.A ?? VIB.A, f: o.f ?? VIB.f }, { type: 'load', t0: 5, F: 0.5 }] });
const rippleOf = (run, key = 'u', f = VIB.f) => M.sineAmplitude(run.log.filter((p) => p.t < 5), f, 1, key);
const loadIAE = (run) => M.iae(run.log, 5, 20);
const RIP_MAX = 0.35, IAE_MAX = 0.36;
function filterCheck(run) {
  const rip = rippleOf(run), iae = loadIAE(run), Tf = run.cfg.ctrl.Tf;
  const N = Tf > 0 ? PAR311.Kd / PAR311.Kp / Tf : Infinity;
  const ok = rip <= RIP_MAX && iae <= IAE_MAX;
  return { ok, msg: L(`${Tf > 0 ? tx`$T_f = ${Tf}\,\mathrm{s}$، أي $N = T_d/T_f = ${N.toFixed(1)}$` : tx`بلا مرشّح ($N = \infty$)`}: ارتعاش إشارة التحكم ${rip.toFixed(3)} (والحد ${RIP_MAX})، و$\\mathrm{IAE}$ بعد اضطراب الحمل ${iae.toFixed(3)} (والحد ${IAE_MAX}). ${ok ? 'مقايضة حسنة.' : rip > RIP_MAX ? 'الارتعاش كبير: أطِل $T_f$.' : 'المرشّح بطيء حتى أخّر التفاضل فساء ردّ الحمل: قصِّر $T_f$.'}`, `${Tf > 0 ? tx`$T_f = ${Tf}\,\mathrm{s}$, i.e. $N = T_d/T_f = ${N.toFixed(1)}$` : tx`no filter ($N = \infty$)`}: control-signal ripple ${rip.toFixed(3)} (limit ${RIP_MAX}), and $\\mathrm{IAE}$ after the load disturbance ${iae.toFixed(3)} (limit ${IAE_MAX}). ${ok ? 'A good trade-off.' : rip > RIP_MAX ? 'The ripple is large: lengthen $T_f$.' : 'The filter is so slow that it delayed the derivative and the load response suffered: shorten $T_f$.'}`) };
}

// Setpoint weights: the step at 1 s, then a load step at 20 s.
const weightCfg = (o = {}) => tanks({}, { ...PAR311, Tf: 0.07, bw: 1, dSource: 'error', ...o }, { target: { r0: 0, steps: [{ t: 1, r: 1 }] }, disturbances: [{ type: 'load', t0: 20, F: 0.5 }], duration: 30 });
const jumpAt = (log, t, key = 'u') => { const i = log.findIndex((p) => p.t >= t - 1e-9); return log[i][key] - log[i - 1][key]; };
const loadDip = (log) => 1 - M.trough(log, { t0: 20 }).y;
function weightCheck(run) {
  const pre = run.log.filter((p) => p.t < 20);
  const os = M.overshoot(pre, 0, 1, 1), umax = Math.max(...pre.map((p) => Math.abs(p.u))), iae = M.iae(run.log, 1, 20);
  const fails = [];
  if (os > 5) fails.push(L(`التجاوز ${os.toFixed(1)} % (والحد 5 %)`, `overshoot ${os.toFixed(1)} % (limit 5 %)`));
  if (umax > 5) fails.push(L(`بلغت إشارة التحكم ${umax.toFixed(1)} (والحد 5)`, `the control signal reached ${umax.toFixed(1)} (limit 5)`));
  if (iae > 2.5) fails.push(L(tx`$\mathrm{IAE}$ للمرجع ${iae.toFixed(2)} (والحد 2.5): الاستجابة بطيئة`, tx`setpoint $\mathrm{IAE}$ ${iae.toFixed(2)} (limit 2.5): the response is slow`));
  const c = run.cfg.ctrl;
  return { ok: !fails.length, msg: L(`${tx`$b = ${c.bw}$ و$c = ${c.dSource === 'error' ? 1 : 0}$`}: ${fails.length ? fails.join('؛ ') + '.' : `التجاوز ${os.toFixed(1)} %، وأقصى إشارة تحكم ${umax.toFixed(2)}، و$\\mathrm{IAE}$ ${iae.toFixed(2)}.`} وانخفض المخرج في اضطراب الحمل ${loadDip(run.log).toFixed(3)}، كما ينخفض مع كل $b$ و$c$.`, `${tx`$b = ${c.bw}$ and $c = ${c.dSource === 'error' ? 1 : 0}$`}: ${fails.length ? fails.join('; ') + '.' : `overshoot ${os.toFixed(1)} %, peak control signal ${umax.toFixed(2)}, and $\\mathrm{IAE}$ ${iae.toFixed(2)}.`} In the load disturbance the output dropped ${loadDip(run.log).toFixed(3)}, as it does for every $b$ and $c$.`) };
}

const FORMS_LESSON = [
  L(tx`متحكمك منذ أول الكتاب في **الصيغة المتوازية** (parallel form): ثلاثة كسوب مستقلة، يجمع المتحكم حدودها:`, tx`Since the start of the book your controller has been in **parallel form**: three independent gains, whose terms the controller adds:`),
  tx`$$u = K_p\,e + K_i\int_0^t e(\tau)\,d\tau + K_d\,\frac{de}{dt}$$`,
  L(tx`وأكثر المتحكمات الصناعية، والكتاب معها، تكتبه في **الصيغة القياسية** (standard form، وتسمى ISA أو المثالية): كسبٌ واحد $K$ يضرب الحدود الثلاثة، وزمنان بالثواني:`, tx`Most industrial controllers, and the book with them, write it in **standard form** (also called ISA or ideal form): one gain $K$ multiplies all three terms, and there are two times in seconds:`),
  tx`$$u = K\Big(e + \frac{1}{T_i}\int_0^t e(\tau)\,d\tau + T_d\,\frac{de}{dt}\Big)$$`,
  L(tx`$T_i$ **زمن التكامل** (integral time)، و$T_d$ **زمن التفاضل** (derivative time). وإذا غيّرتَ $K$ تغيّرت الحدود الثلاثة معًا وبقي «شكل» المتحكم.`, tx`$T_i$ is the **integral time**, and $T_d$ the **derivative time**. If you change $K$, all three terms change together and the “shape” of the controller stays.`),
  L(tx`**التحويل:** افتح القوس وطابِق معامل كل حد: $K_p = K$، و$K_i = \frac{K}{T_i}$، و$K_d = K\,T_d$. وبالعكس: $T_i = \frac{K_p}{K_i}$ و$T_d = \frac{K_d}{K_p}$.`, tx`**Conversion:** expand the bracket and match the coefficient of each term: $K_p = K$, $K_i = \frac{K}{T_i}$, and $K_d = K\,T_d$. And back: $T_i = \frac{K_p}{K_i}$ and $T_d = \frac{K_d}{K_p}$.`),
  L(tx`**معنى $T_i$:** ثبّت الخطأ على $e_0$. فالحد التناسبي $K e_0$ ثابت، والتكاملي $\frac{K}{T_i}\int_0^t e_0\,d\tau = \frac{K e_0}{T_i}\,t$ ينمو خطًّا مستقيمًا، فيساويه عند $t = T_i$. أي: **بعد $T_i$ ثانية من خطأ ثابت يعيد التكامل ما فعله التناسبي مرةً**. ولهذا تكتب لوحاتٌ صناعية كثيرة التكامل «تكرارات في الدقيقة»، وهي $60/T_i$.`, tx`**Meaning of $T_i$:** hold the error at $e_0$. The proportional term $K e_0$ is constant, and the integral term $\frac{K}{T_i}\int_0^t e_0\,d\tau = \frac{K e_0}{T_i}\,t$ grows as a straight line, so it equals the proportional term at $t = T_i$. That is: **after $T_i$ seconds of constant error, the integral has repeated what the proportional term did, once**. That is why many industrial panels give the integral in “repeats per minute”, which is $60/T_i$.`),
  L(tx`**معنى $T_d$:** المماس يتنبأ. فقيمة الخطأ بعد $T_d$ ثانية تقارب قيمته الآن مضافًا إليها الميل مضروبًا في المدة: $e(t + T_d) \approx e(t) + T_d\,\dot e(t)$. فـ $K\big(e + T_d\,\dot e\big) \approx K\,e(t + T_d)$: **التناسبي مع التفاضلي يعمل على الخطأ الذي يتوقعه بعد $T_d$ ثانية**، بمدّ المماس.`, tx`**Meaning of $T_d$:** the tangent predicts. The error $T_d$ seconds from now is close to its value now plus the slope times that time: $e(t + T_d) \approx e(t) + T_d\,\dot e(t)$. So $K\big(e + T_d\,\dot e\big) \approx K\,e(t + T_d)$: **proportional plus derivative acts on the error it expects $T_d$ seconds ahead**, by extending the tangent.`),
];
const SERIES_LESSON = [
  L(tx`**الصيغة المتسلسلة** (series form، وتسمى التفاعلية): متحكم PI يتبعه متحكم PD. بدأت في الأجهزة الهوائية، وما تزال أشيع الصيغ في المتحكمات المفردة. الطور الأول:`, tx`**Series form** (also called interacting form): a PI controller followed by a PD controller. It began in pneumatic instruments, and it is still the most common form in single-loop controllers. The first stage:`),
  tx`$$v = K'\Big(e + \frac{1}{T_i'}\int_0^t e\,d\tau\Big),\qquad u = v + T_d'\,\frac{dv}{dt}$$`,
  L(tx`اشتقّ $v$: مشتقة التكامل هي ما تحته، فـ $\dot v = K'\big(\dot e + \frac{e}{T_i'}\big)$. عوِّض في $u$ واجمع معاملات $e$ و$\int e$ و$\dot e$:`, tx`Differentiate $v$: the derivative of an integral is what is under it, so $\dot v = K'\big(\dot e + \frac{e}{T_i'}\big)$. Substitute into $u$ and collect the coefficients of $e$, $\int e$ and $\dot e$:`),
  tx`$$u = K'\Big(1 + \frac{T_d'}{T_i'}\Big)e + \frac{K'}{T_i'}\int_0^t e\,d\tau + K' T_d'\,\dot e$$`,
  L(tx`وطابِقها بالقياسية $K e + \frac{K}{T_i}\int e + K T_d\,\dot e$ (قسمة $K$ على معامل التكامل تعطي $T_i$):`, tx`Match it with the standard form $K e + \frac{K}{T_i}\int e + K T_d\,\dot e$ (dividing $K$ by the integral coefficient gives $T_i$):`),
  tx`$$\begin{gathered} K = K'\,\frac{T_i' + T_d'}{T_i'},\qquad T_i = T_i' + T_d', \\ T_d = \frac{T_i'\,T_d'}{T_i' + T_d'} \end{gathered}$$`,
  L(tx`**والعكس لا يكون دائمًا.** من المعادلتين الأخيرتين: $T_i' + T_d' = T_i$ و$T_i'\,T_d' = T_i\,T_d$. فـ $T_i'$ و$T_d'$ جذرا المعادلة $x^2 - T_i\,x + T_i T_d = 0$، والجذران حقيقيان إذا كان المميِّز غير سالب: $T_i^2 - 4T_iT_d \ge 0$، أي $T_i \ge 4T_d$. وحينئذ:`, tx`**The reverse is not always possible.** From the last two equations: $T_i' + T_d' = T_i$ and $T_i'\,T_d' = T_i\,T_d$. So $T_i'$ and $T_d'$ are the roots of $x^2 - T_i\,x + T_i T_d = 0$, and the roots are real if the discriminant is not negative: $T_i^2 - 4T_iT_d \ge 0$, that is $T_i \ge 4T_d$. Then:`),
  tx`$$\begin{aligned} T_i' &= \tfrac{T_i}{2}\Big(1 + \sqrt{1 - 4T_d/T_i}\Big) \\ T_d' &= \tfrac{T_i}{2}\Big(1 - \sqrt{1 - 4T_d/T_i}\Big) \\ K' &= \tfrac{K}{2}\Big(1 + \sqrt{1 - 4T_d/T_i}\Big) \end{aligned}$$`,
  L(tx`فإن كان $T_i < 4T_d$ لم يكن للمتحكم القياسي مقابلٌ متسلسل. وفي لغة دالة التحويل (تلقاها في باب النماذج) تصير الجذور أصفارًا مركّبة للمتحكم، والمتسلسلة لا تعطي إلا أصفارًا حقيقية. والصيغ الثلاث تتطابق في P وPI وPD، ولا تفترق إلا إذا اجتمع التكامل والتفاضل. **فإذا انتقلتَ من جهاز إلى جهاز فأعِد حساب الأعداد**، ولا تنسخها.`, tx`So if $T_i < 4T_d$, the standard controller has no series equivalent. In the language of transfer functions (you meet them in the chapter on models), the roots become complex zeros of the controller, and the series form gives only real zeros. The three forms coincide for P, PI and PD, and differ only when integral and derivative act together. **So when you move from one device to another, recompute the numbers**; do not copy them.`),
];
const FILTER_LESSON = [
  L(tx`**التفاضل يضخّم الضجيج السريع.** إذا اهتز القياس بجيبٍ صغير $n = a\sin\omega t$ رآه التفاضلي $K T_d\,\dot n = K T_d\,a\,\omega\cos\omega t$: سعته $K T_d\,a\,\omega$ تكبر مع التردد بلا حد. فاهتزاز سنتيمتر واحد بعشرة هرتز ($\omega = 2\pi \times 10 = 62.8\,\mathrm{rad/s}$) يصير في إشارة التحكم كأنه خطأ قدره $0.63$ لكل ثانية من $T_d$.`, tx`**The derivative amplifies fast noise.** If the measurement shakes with a small sine $n = a\sin\omega t$, the derivative term sees $K T_d\,\dot n = K T_d\,a\,\omega\cos\omega t$: its amplitude $K T_d\,a\,\omega$ grows with frequency without limit. So a one-centimetre shake at ten hertz ($\omega = 2\pi \times 10 = 62.8\,\mathrm{rad/s}$) enters the control signal as if it were an error of $0.63$ for every second of $T_d$.`),
  L(tx`**العلاج:** مرشّح من الرتبة الأولى بعد التفاضل، ثابته الزمني $T_f$:`, tx`**The cure:** a first-order filter after the derivative, with time constant $T_f$:`),
  tx`$$T_f\,\frac{dD}{dt} + D = -K T_d\,\frac{dy}{dt},\qquad T_f = \frac{T_d}{N}$$`,
  L(tx`**كم يُضعف المرشّح الجيب؟** ادخل $\sin\omega t$ في $T_f\,\dot x + x = \sin\omega t$، وجرّب حلًّا $x = A\sin\omega t + B\cos\omega t$. اشتقّ وعوِّض ثم طابِق معاملي $\sin$ و$\cos$:`, tx`**How much does the filter weaken the sine?** Feed $\sin\omega t$ into $T_f\,\dot x + x = \sin\omega t$, and try a solution $x = A\sin\omega t + B\cos\omega t$. Differentiate, substitute, then match the coefficients of $\sin$ and $\cos$:`),
  tx`$$\begin{gathered} A - \omega T_f\,B = 1,\qquad B + \omega T_f\,A = 0 \\ \Longrightarrow\; A = \frac{1}{1 + \omega^2T_f^2},\quad B = \frac{-\omega T_f}{1 + \omega^2T_f^2} \end{gathered}$$`,
  L(tx`وسعة الجيب الخارج $\sqrt{A^2 + B^2} = \frac{1}{\sqrt{1 + \omega^2T_f^2}}$، ويتأخر طوره بزاوية $\arctan\omega T_f$. فسعة التفاضلي المرشَّح:`, tx`The output sine has amplitude $\sqrt{A^2 + B^2} = \frac{1}{\sqrt{1 + \omega^2T_f^2}}$, and its phase lags by the angle $\arctan\omega T_f$. So the amplitude of the filtered derivative is:`),
  tx`$$|D| = \frac{K T_d\,a\,\omega}{\sqrt{1 + (\omega T_d/N)^2}} \;\xrightarrow{\;\omega\to\infty\;}\; K N a$$`,
  L(tx`فكسب التفاضلي للضجيج السريع لا يجاوز $KN$، ومع التناسبي $K$ لا يجاوز كسب المتحكم كله $K(1 + N)$. ويذكر الكتاب أن $N$ بين 8 و20 في العادة. وفي متحكم اللعبة: $T_d = K_d/K_p$، ثم $T_f = T_d/N$.`, tx`So the derivative’s gain for fast noise does not exceed $KN$, and with the proportional $K$ the gain of the whole controller does not exceed $K(1 + N)$. The book says $N$ is usually between 8 and 20. In the game’s controller: $T_d = K_d/K_p$, then $T_f = T_d/N$.`),
  L(tx`ومتحكم الأحواض في مهمة المرشّح يقرأ القياس 500 مرة في الثانية، فتصدق فيه هذه الصيغة المتصلة إلى نحو 1 %. والمتحكم الأبطأ يُضعف الاهتزاز السريع أكثر قليلًا مما تقول.`, tx`The tank controller in the filter mission reads the measurement 500 times per second, so this continuous formula holds for it to about 1 %. A slower controller weakens the fast shake a little more than the formula says.`),
];
const WEIGHT_LESSON = [
  L(tx`**الصيغة العامة** في الكتاب تعطي المرجع وزنين: $b$ في التناسبي و$c$ في التفاضلي، وتُبقي التكامل على الخطأ الحقيقي:`, tx`**The general form** in the book gives the setpoint two weights: $b$ in the proportional term and $c$ in the derivative term, and keeps the integral on the true error:`),
  tx`$$\begin{aligned} u = K\Big(&b\,r - y + \frac{1}{T_i}\int_0^t (r - y)\,d\tau \\ &+ T_d\,\frac{d(c\,r - y)}{dt}\Big) \end{aligned}$$`,
  L(tx`في متحكم اللعبة: $b$ هو **وزن المرجع** (setpoint weighting) $b$، و«يعمل التفاضل على الخطأ» معناه $c = 1$، و«على القياس» معناه $c = 0$. ولا يُوزن التكامل: لو كان على $b\,r - y$ لاستقر المخرج على $b\,r$ لا على $r$.`, tx`In the game’s controller: $b$ is the **setpoint weighting** $b$, “derivative on error” means $c = 1$, and “on measurement” means $c = 0$. The integral is not weighted: if it acted on $b\,r - y$, the output would settle at $b\,r$, not at $r$.`),
  L(tx`**درجتا حرية** (two degrees of freedom). افصل ما يأتي من $r$ عمّا يأتي من $y$:`, tx`**Two degrees of freedom.** Separate what comes from $r$ from what comes from $y$:`),
  tx`$$\begin{aligned} u = {}&\underbrace{K\Big(b\,r + \frac{1}{T_i}\int_0^t r\,d\tau + c\,T_d\,\dot r\Big)}_{u_r} \\ &- \underbrace{K\Big(y + \frac{1}{T_i}\int_0^t y\,d\tau + T_d\,\dot y\Big)}_{u_y} \end{aligned}$$`,
  L(tx`الحد الأول $u_r$ يأتي من المرجع، والثاني $u_y$ من القياس.`, tx`The first term $u_r$ comes from the setpoint, and the second, $u_y$, from the measurement.`),
  L(tx`اضطراب الحمل وضجيج القياس لا يدخلان إلا من باب $y$، وهذا الباب لا يرى $b$ ولا $c$. فـ $K$ و$T_i$ و$T_d$ تضبط ردّ الاضطراب، ثم يضبط $b$ و$c$ استجابة المرجع وحدها، ولا يمسّ أحدهما الآخر.`, tx`Load disturbances and measurement noise enter only through the $y$ door, and that door sees neither $b$ nor $c$. So $K$, $T_i$ and $T_d$ set the disturbance response, then $b$ and $c$ set the setpoint response alone, and neither touches the other.`),
  L(tx`**ركلة التفاضل** (derivative kick): إذا قفز المرجع $\Delta r$ مع $c = 1$ قفز $c\,r - y$ في لحظة، فمشتقته بلا حد. والمرشّح يحدّها: أول قيمة للتفاضلي $K T_d\,\Delta r/T_f = K N\,\Delta r$. وفي المتحكم الرقمي بدور عيّنة $h$: $K_d\,\Delta r/(T_f + h)$. ولهذا يجعل الكتاب $c = 0$ في العادة. أما $b$ فيحدد قفزة التناسبي: $K\,b\,\Delta r$. وأصغر التجاوز مع $b = 0$، ويكبر كلما كبر $b$.`, tx`**Derivative kick**: if the setpoint jumps by $\Delta r$ with $c = 1$, then $c\,r - y$ jumps in an instant, so its derivative is unbounded. The filter limits it: the first value of the derivative term is $K T_d\,\Delta r/T_f = K N\,\Delta r$. In a digital controller with sampling period $h$: $K_d\,\Delta r/(T_f + h)$. That is why the book usually sets $c = 0$. And $b$ sets the proportional jump: $K\,b\,\Delta r$. Overshoot is smallest with $b = 0$, and grows as $b$ grows.`),
];

const FORMS = {
  id: 'forms', num: 0, title: L('صيغ المتحكم', 'Controller forms'), place: L('معمل الأحواض', 'The tank lab'),
  skill: L(tx`الصيغ المتوازية والقياسية والمتسلسلة والتحويل بينها، وزمن التكامل وزمن التفاضل، ومرشّح التفاضل وعدده $N$، ووزنا المرجع $b$ و$c$ وركلة التفاضل.`, tx`The parallel, standard and series forms and the conversions between them, the integral time and the derivative time, the derivative filter and its number $N$, the setpoint weights $b$ and $c$, and the derivative kick.`),
  missions: [
    {
      id: 'fo-forms', title: L('ثلاث صيغ لمتحكم واحد', 'Three forms of one controller'),
      outro: L('تقرأ الآن دليل أي متحكم صناعي، وتعرف متى تنقل أعداده كما هي ومتى تحوّلها.', 'You can now read the manual of any industrial controller, and you know when to copy its numbers as they are and when to convert them.'),
      explain: {
        show: (c, s) => L(tx`$P = ${(s.P ?? 0).toFixed(2)}$، و$I = ${(s.I ?? 0).toFixed(2)}$، و$D = ${(s.D ?? 0).toFixed(2)}$، والمجموع $u = ${(s.u ?? 0).toFixed(2)}$.`, tx`$P = ${(s.P ?? 0).toFixed(2)}$, $I = ${(s.I ?? 0).toFixed(2)}$, $D = ${(s.D ?? 0).toFixed(2)}$, and the sum $u = ${(s.u ?? 0).toFixed(2)}$.`),
        derive: [...FORMS_LESSON, ...SERIES_LESSON],
      },
      beats: [
        lesson(L('مرحبًا في معمل الأحواض: ثلاثة أحواض متتالية، يصب كلٌّ منها في الذي يليه، ونضبط مستوى الثالث. وقبل أن نضبطه تعلّم كيف يكتب المصنّعون المتحكم نفسه.', 'Welcome to the tank lab: three tanks in a row, each pouring into the next, and we regulate the level of the third. Before regulating it, learn how manufacturers write the same controller.'), [
          L(tx`**العملية:** كل حوض يتبع معادلة الرتبة الأولى $T\,\dot y_i + y_i = y_{i-1}$ بثابت زمني $T = 1\,\mathrm{s}$، والحوض الأول يتبع الصمام $u$. والمخرج $y$ مستوى الحوض الثالث. هذه عملية الكتاب التي يمتحن بها كل طريقة.`, tx`**The process:** each tank follows the first-order equation $T\,\dot y_i + y_i = y_{i-1}$ with time constant $T = 1\,\mathrm{s}$, and the first tank follows the valve $u$. The output $y$ is the level of the third tank. This is the process on which the book tests every method.`),
          ...FORMS_LESSON,
        ]),
        predict({
          id: 'fo-ti', askBefore: true,
          say: L(tx`فصلنا الصمام عن الأحواض، فالمستوى لا يتحرك والخطأ ثابت: $e = 1$. والمتحكم $K_p = 2$ و$K_i = 0.5$. راقب لوحة P · I · D.`, tx`We have disconnected the valve from the tanks, so the level does not move and the error is constant: $e = 1$. The controller is $K_p = 2$ and $K_i = 0.5$. Watch the P · I · D panel.`),
          setup: () => ({ cfg: openCfg({ Kp: 2, Ki: 0.5 }), scene: procScene(-0.2, 1.4), panels: ['height', 'terms', 'thrust'], showMeasured: false }),
          question: L('متى يبلغ الحد التكاملي $I$ قيمة الحد التناسبي $P$؟', 'When does the integral term $I$ reach the value of the proportional term $P$?'),
          options: [{ id: 'ti', text: L(tx`عند $t = K_p/K_i = 4\,\mathrm{s}$`, tx`At $t = K_p/K_i = 4\,\mathrm{s}$`) }, { id: 'inv', text: L(tx`عند $t = K_i/K_p = 0.25\,\mathrm{s}$`, tx`At $t = K_i/K_p = 0.25\,\mathrm{s}$`) }, { id: 'prod', text: L(tx`عند $t = K_pK_i = 1\,\mathrm{s}$`, tx`At $t = K_pK_i = 1\,\mathrm{s}$`) }],
          outcome: (run) => { const t = firstAt(run.log, (p) => p.I >= p.P - 1e-9 && p.t > 0); const c = [['ti', 4], ['inv', 0.25], ['prod', 1]]; return c.reduce((b, x) => (Math.abs(x[1] - t) < Math.abs(b[1] - t) ? x : b))[0]; },
          reveal: (ctx, run) => { const t = firstAt(run.log, (p) => p.I >= p.P - 1e-9 && p.t > 0); return L(tx`بلغ $I$ قيمة $P = 2$ عند $t = ${t.toFixed(2)}\,\mathrm{s}$. هذا **زمن التكامل** $T_i = K_p/K_i$: في الصيغة القياسية $K = 2$ و$T_i = 4\,\mathrm{s}$.`, tx`$I$ reached the value $P = 2$ at $t = ${t.toFixed(2)}\,\mathrm{s}$. This is the **integral time** $T_i = K_p/K_i$: in standard form $K = 2$ and $T_i = 4\,\mathrm{s}$.`); },
        }),
        predict({
          id: 'fo-td', askBefore: true,
          say: L(tx`الصمام مفصول أيضًا، والمرجع يصعد بانتظام $0.25$ في الثانية، فالخطأ يصعد معه. والمتحكم $K_p = 2$ و$K_d = 1$، والتفاضل على الخطأ.`, tx`The valve is still disconnected, and the setpoint rises steadily at $0.25$ per second, so the error rises with it. The controller is $K_p = 2$ and $K_d = 1$, with the derivative on the error.`),
          setup: () => ({ cfg: openCfg({ Kp: 2, Kd: 1, Tf: 0.01, dSource: 'error', ramp: 0.25 }, { target: { r0: 10 } }), scene: procScene(-0.2, 2.4), panels: ['height', 'terms', 'thrust'], showMeasured: false }),
          question: L(tx`إشارة التحكم $u = P + D$ في كل لحظة تساوي $P$ وحده بعد كم ثانية؟`, tx`The control signal $u = P + D$ at each moment equals $P$ alone how many seconds later?`),
          options: [{ id: 'td', text: L(tx`بعد $K_d/K_p = 0.5\,\mathrm{s}$`, tx`After $K_d/K_p = 0.5\,\mathrm{s}$`) }, { id: 'kd', text: L(tx`بعد $K_d = 1\,\mathrm{s}$`, tx`After $K_d = 1\,\mathrm{s}$`) }, { id: 'kp', text: L(tx`بعد $K_pK_d = 2\,\mathrm{s}$`, tx`After $K_pK_d = 2\,\mathrm{s}$`) }],
          outcome: (run) => { const u4 = M.at(run.log, 4).u; const t = M.crossing(run.log, u4, { key: 'P' })?.t ?? NaN; const s = t - 4; return [['td', 0.5], ['kd', 1], ['kp', 2]].reduce((b, x) => (Math.abs(x[1] - s) < Math.abs(b[1] - s) ? x : b))[0]; },
          reveal: (ctx, run) => { const u4 = M.at(run.log, 4).u; const t = M.crossing(run.log, u4, { key: 'P' }).t; return L(tx`عند $t = 4\,\mathrm{s}$ كانت $u = ${u4.toFixed(3)}$، وبلغها $P$ عند $t = ${t.toFixed(2)}\,\mathrm{s}$: سبقَ المتحكمُ الخطأ بـ $${(t - 4).toFixed(2)}\,\mathrm{s}$. هذا **زمن التفاضل** $T_d = K_d/K_p$. والمماس هنا دقيق لأن الخطأ خطٌّ مستقيم.`, tx`At $t = 4\,\mathrm{s}$ the control signal was $u = ${u4.toFixed(3)}$, and $P$ reached it at $t = ${t.toFixed(2)}\,\mathrm{s}$: the controller was ahead of the error by $${(t - 4).toFixed(2)}\,\mathrm{s}$. This is the **derivative time** $T_d = K_d/K_p$. The tangent is exact here because the error is a straight line.`); },
        }),
        numeric({
          say: L(tx`ضبط الكتاب الحسن لهذه الأحواض (الشكل 3.11): $K = 3$ و$T_i = 2\,\mathrm{s}$ و$T_d = 0.7\,\mathrm{s}$ في الصيغة القياسية.`, tx`The book’s good tuning for these tanks (Fig. 3.11): $K = 3$, $T_i = 2\,\mathrm{s}$ and $T_d = 0.7\,\mathrm{s}$ in standard form.`),
          question: L(tx`حوّله إلى متحكم اللعبة المتوازي. ما $K_i$؟`, tx`Convert it to the game’s parallel controller. What is $K_i$?`),
          value: () => PAR311.Ki, tol: { rel: 0.02 }, unit: '1/s', digits: 2,
          hints: () => [L(tx`طابِق معامل $\int e$: في القياسية $K/T_i$، وفي المتوازية $K_i$.`, tx`Match the coefficient of $\int e$: in standard form it is $K/T_i$, in parallel form $K_i$.`)],
          solution: () => tx`$K_i = K/T_i = 3/2 = 1.5$.`,
        }),
        numeric({
          question: L(tx`والضبط نفسه: ما $K_d$؟`, tx`Same tuning: what is $K_d$?`),
          value: () => PAR311.Kd, tol: { rel: 0.02 }, unit: 's', digits: 2,
          hints: () => [L(tx`طابِق معامل $\dot e$: في القياسية $K T_d$.`, tx`Match the coefficient of $\dot e$: in standard form it is $K T_d$.`)],
          solution: () => tx`$K_d = K\,T_d = 3 \times 0.7 = 2.1$.`,
        }),
        lesson(L('صيغة ثالثة تلقاها في المصانع كثيرًا. اشتقّها معي.', 'A third form you will often meet in plants. Derive it with me.'), SERIES_LESSON),
        numeric({
          say: L(tx`مثال الكتاب: متحكم متسلسل فيه $K' = 1$ و$T_i' = 10\,\mathrm{s}$ و$T_d' = 1\,\mathrm{s}$.`, tx`The book’s example: a series controller with $K' = 1$, $T_i' = 10\,\mathrm{s}$ and $T_d' = 1\,\mathrm{s}$.`),
          question: L(tx`ما زمن التفاضل $T_d$ في الصيغة القياسية المكافئة؟`, tx`What is the derivative time $T_d$ in the equivalent standard form?`),
          value: () => seriesToStandard({ K: 1, Ti: 10, Td: 1 }).Td, tol: { abs: 0.005 }, unit: 's', digits: 3,
          hints: () => [tx`$T_d = \dfrac{T_i'\,T_d'}{T_i' + T_d'}$.`],
          solution: () => L(tx`$T_d = \frac{10 \times 1}{11} = 0.909\,\mathrm{s}$، و$T_i = 11\,\mathrm{s}$، و$K = 1 \times \frac{11}{10} = 1.1$.`, tx`$T_d = \frac{10 \times 1}{11} = 0.909\,\mathrm{s}$, $T_i = 11\,\mathrm{s}$, and $K = 1 \times \frac{11}{10} = 1.1$.`),
        }),
        choice({
          question: L(tx`ضبط الكتاب الحسن $K = 3$، $T_i = 2\,\mathrm{s}$، $T_d = 0.7\,\mathrm{s}$: أيقدر متحكمٌ متسلسل أن يطابقه؟`, tx`The book’s good tuning $K = 3$, $T_i = 2\,\mathrm{s}$, $T_d = 0.7\,\mathrm{s}$: can a series controller match it?`),
          options: [{ id: 'no', text: L(tx`لا: $T_i = 2 < 4T_d = 2.8$، فالجذران غير حقيقيين`, tx`No: $T_i = 2 < 4T_d = 2.8$, so the roots are not real`) }, { id: 'yes', text: L('نعم: كل متحكم قياسي له مقابل متسلسل', 'Yes: every standard controller has a series equivalent') }, { id: 'kd', text: L(tx`نعم، إذا جعلنا $T_d' = T_d$`, tx`Yes, if we set $T_d' = T_d$`) }],
          answer: 'no',
          feedback: (ctx, id) => (id === 'no' ? L(tx`أصبت. المميِّز $1 - 4T_d/T_i = 1 - 1.4 = -0.4 < 0$. وأحسن ضبطٍ في الكتاب لهذه الأحواض لا يبلغه متحكمٌ متسلسل البتة. ومع $T_d = 0.1$ يصير $1 - 0.2 = 0.8$، فيكون له مقابل.`, tx`Correct. The discriminant is $1 - 4T_d/T_i = 1 - 1.4 = -0.4 < 0$. The book’s best tuning for these tanks cannot be reached by any series controller. With $T_d = 0.1$ it becomes $1 - 0.2 = 0.8$, so there is an equivalent.`) : L(tx`احسب المميِّز $1 - 4T_d/T_i$: إن كان سالبًا فلا جذور حقيقية لـ $x^2 - T_i x + T_iT_d = 0$.`, tx`Compute the discriminant $1 - 4T_d/T_i$: if it is negative, $x^2 - T_i x + T_iT_d = 0$ has no real roots.`)),
        }),
        fly({
          say: L(tx`وجدتَ في الخزانة دليل الأحواض، مكتوبًا لمتحكمٍ متسلسل: $K' = ${MANUAL.K}$، و$T_i' = ${MANUAL.Ti}\,\mathrm{s}$، و$T_d' = ${MANUAL.Td}\,\mathrm{s}$. ضع في متحكم اللعبة المتوازي ما يعيد استجابة الدليل بعينها: قفزة المرجع عند 1 s، ثم اضطراب حمل عند 14 s.`, tx`You found the tank manual in the cupboard, written for a series controller: $K' = ${MANUAL.K}$, $T_i' = ${MANUAL.Ti}\,\mathrm{s}$, $T_d' = ${MANUAL.Td}\,\mathrm{s}$. Set the game’s parallel controller so that it reproduces the manual’s response exactly: a setpoint step at 1 s, then a load disturbance at 14 s.`),
          objective: L('أكبر فرق بين طيرتك واستجابة الدليل ≤ 0.01.', 'Largest gap between your flight and the manual’s response ≤ 0.01.'),
          setup: () => ({ cfg: manualCfg({ Kp: MANUAL.K, Ki: 1 / MANUAL.Ti, Kd: MANUAL.Td }), scene: procScene(-0.2, 1.6), params: [{ id: 'Kp', unit: '', min: 1, max: 4, step: 0.25 }, { id: 'Ki', unit: '1/s', min: 0, max: 2, step: 0.125 }, { id: 'Kd', unit: 's', min: 0, max: 2, step: 0.125 }], panels: ['height', 'terms', 'thrust'], showMeasured: false }),
          check: (run) => manualCheck(run), record: 'control', deliver: false,
        }),
      ],
    },
    {
      id: 'fo-filter', title: L('مرشّح التفاضل', 'The derivative filter'),
      explain: {
        show: (c, s) => L(tx`التفاضلي الآن $D = ${(s.D ?? 0).toFixed(3)}$، وإشارة التحكم $u = ${(s.u ?? 0).toFixed(3)}$.`, tx`The derivative term is now $D = ${(s.D ?? 0).toFixed(3)}$, and the control signal $u = ${(s.u ?? 0).toFixed(3)}$.`),
        derive: FILTER_LESSON,
      },
      vars: (rng) => ({ Kp: rng.pick([2, 3, 4]), Td: rng.pick([0.4, 0.6, 0.8]), N: rng.pick([5, 8, 10, 15]), a: rng.pick([0.005, 0.01, 0.02]), f: rng.pick([4, 6, 8]) }),
      beats: [
        lesson(L('مضخةٌ بجوار مقياس المستوى تهزّه عشر مرات في الثانية، فيرتجف القياس سنتيمترًا. والمستوى الحقيقي ساكن.', 'A pump next to the level gauge shakes it ten times per second, so the measurement trembles by a centimetre. The true level is still.'), FILTER_LESSON),
        predict({
          id: 'fo-raw', askBefore: true,
          say: L(tx`ضبط الكتاب $K_p = 3$، $K_i = 1.5$، $K_d = 2.1$ يُمسك المستوى على $1$، والتفاضل خامٌ بلا مرشّح ($T_f = 0$). والقياس يهتز بسعة $a = 0.01$ وتردد $10\,\mathrm{Hz}$.`, tx`The book’s tuning $K_p = 3$, $K_i = 1.5$, $K_d = 2.1$ holds the level at $1$, with a raw derivative and no filter ($T_f = 0$). The measurement shakes with amplitude $a = 0.01$ and frequency $10\,\mathrm{Hz}$.`),
          setup: () => ({ cfg: filterCfg(0), scene: procScene(0.8, 1.2), panels: ['height', 'terms', 'thrust'], showMeasured: true }),
          question: L('كم تبلغ سعة ارتعاش إشارة التحكم قبل اضطراب الحمل؟', 'How large is the control-signal ripple amplitude before the load disturbance?'),
          options: [{ id: 'p', text: L(tx`نحو $K_p a = 0.03$`, tx`About $K_p a = 0.03$`) }, { id: 'mid', text: L(tx`نحو $0.3$`, tx`About $0.3$`) }, { id: 'd', text: L(tx`نحو $K_d a\omega = 1.3$`, tx`About $K_d a\omega = 1.3$`) }],
          outcome: (run) => { const r = rippleOf(run); return r < 0.1 ? 'p' : r < 0.7 ? 'mid' : 'd'; },
          reveal: (ctx, run) => L(tx`ارتعشت إشارة التحكم بسعة ${rippleOf(run).toFixed(3)}، أي ${(rippleOf(run) / VIB.A).toFixed(0)} ضعف اهتزاز القياس، والمستوى الحقيقي لم يتحرك إلا ${(M.stdIn(run.log, 'y', 0.5, 5) * 1000).toFixed(2)} من الألف. والتفاضل وحده يعطي $K_d\,a\,\omega = 2.1 \times 0.01 \times 62.8 = 1.32$.`, tx`The control signal rippled with amplitude ${rippleOf(run).toFixed(3)}, that is ${(rippleOf(run) / VIB.A).toFixed(0)} times the measurement shake, while the true level moved only ${(M.stdIn(run.log, 'y', 0.5, 5) * 1000).toFixed(2)} thousandths. The derivative alone gives $K_d\,a\,\omega = 2.1 \times 0.01 \times 62.8 = 1.32$.`),
        }),
        numeric({
          say: L(tx`ضع مرشّحًا بالعدد $N = 10$ الذي يذكره الكتاب.`, tx`Add a filter with the number $N = 10$ that the book mentions.`),
          question: L(tx`$T_d = K_d/K_p = 0.7\,\mathrm{s}$، فـ $T_f = T_d/N = 0.07\,\mathrm{s}$. تنبّأ بسعة ارتعاش التفاضلي $D$ وحده.`, tx`$T_d = K_d/K_p = 0.7\,\mathrm{s}$, so $T_f = T_d/N = 0.07\,\mathrm{s}$. Predict the ripple amplitude of the derivative term $D$ alone.`),
          prepare: (ctx) => { ctx.store.dAmp = rippleOf(flyNow(filterCfg(0.07)), 'D'); },
          value: (ctx) => ctx.store.dAmp, tol: { rel: 0.08 }, unit: '', digits: 3,
          tolText: L('يُقابَل جوابك بسعة $D$ في طيرةٍ بهذا المرشّح، وحدّ السماح ±8 %.', 'Your answer is compared with the amplitude of $D$ in a flight with this filter; the tolerance is ±8 %.'),
          hints: () => [L(tx`$|D| = \dfrac{K_d\,a\,\omega}{\sqrt{1 + (\omega T_f)^2}}$، و$\omega = 2\pi \times 10$.`, tx`$|D| = \dfrac{K_d\,a\,\omega}{\sqrt{1 + (\omega T_f)^2}}$, and $\omega = 2\pi \times 10$.`), L(tx`$\omega T_f = 62.8 \times 0.07 = 4.40$، و$K_d a \omega = 1.32$.`, tx`$\omega T_f = 62.8 \times 0.07 = 4.40$, and $K_d a \omega = 1.32$.`)],
          solution: (ctx, v) => L(tx`$\frac{1.32}{\sqrt{1 + 4.40^2}} = 0.293$، وقاست الطيرة ${v.toFixed(3)}. والحد الأعلى $K N a = 3 \times 10 \times 0.01 = 0.3$.`, tx`$\frac{1.32}{\sqrt{1 + 4.40^2}} = 0.293$, and the flight measured ${v.toFixed(3)}. The upper bound is $K N a = 3 \times 10 \times 0.01 = 0.3$.`),
        }),
        fly({
          say: L(tx`فنيّ الصمام لا يقبل ارتعاشًا يُبلي الصمام، ومدير المعمل لا يقبل ردًّا بطيئًا لاضطراب الحمل (عند 5 s). اختر $T_f$.`, tx`The valve technician will not accept a ripple that wears out the valve, and the lab manager will not accept a slow response to the load disturbance (at 5 s). Choose $T_f$.`),
          objective: L(tx`سعة ارتعاش إشارة التحكم ≤ ${RIP_MAX} · و$\mathrm{IAE}$ من 5 إلى 20 s ≤ ${IAE_MAX}.`, tx`Control-signal ripple amplitude ≤ ${RIP_MAX} · and $\mathrm{IAE}$ from 5 to 20 s ≤ ${IAE_MAX}.`),
          setup: () => ({ cfg: filterCfg(0), scene: procScene(0.8, 1.2), params: [{ id: 'Kp', unit: '', locked: true }, { id: 'Ki', unit: '1/s', locked: true }, { id: 'Kd', unit: 's', locked: true }, { id: 'Tf', label: L(tx`مرشّح التفاضل $T_f = T_d/N$`, tx`Derivative filter $T_f = T_d/N$`), min: 0, max: 2, step: 0.01 }], panels: ['height', 'terms', 'thrust'], showMeasured: true }),
          check: (run) => filterCheck(run), record: 'control', deliver: false,
        }),
        choice({
          question: L('لماذا لا يكون المرشّح الأطول خيرًا دائمًا؟', 'Why is a longer filter not always better?'),
          options: [{ id: 'lag', text: L('يؤخر التفاضل، فيكبح الحركة الحقيقية متأخرًا ويسوء ردّ الاضطراب', 'It delays the derivative, so it brakes the real motion late and the disturbance response gets worse') }, { id: 'gain', text: L('يرفع كسب المتحكم للضجيج', 'It raises the controller\'s gain for noise') }, { id: 'none', text: L('هو خيرٌ دائمًا، فلا حد له', 'It is always better; there is no limit') }],
          answer: 'lag',
          feedback: (ctx, id) => { const a = loadIAE(flyNow(filterCfg(0.07))), b = loadIAE(flyNow(filterCfg(1.5))); return id === 'lag' ? L(tx`نعم. في هذه الأحواض $\mathrm{IAE}$ بعد الحمل ${a.toFixed(3)} مع $T_f = 0.07$، و${b.toFixed(3)} مع $T_f = 1.5$: كلما طال المرشّح صار التفاضل أقرب إلى لا شيء.`, tx`Yes. In these tanks the $\mathrm{IAE}$ after the load is ${a.toFixed(3)} with $T_f = 0.07$, and ${b.toFixed(3)} with $T_f = 1.5$: the longer the filter, the closer the derivative comes to nothing.`) : L(tx`جرّب في ذهنك $T_f$ كبيرًا جدًّا: يتأخر $D$ حتى لا يبقى منه شيء. في الطيرة: $\mathrm{IAE}$ ${a.toFixed(3)} مع $T_f = 0.07$، و${b.toFixed(3)} مع $1.5$.`, tx`Imagine a very large $T_f$: $D$ is delayed until nothing of it is left. In the flight: $\mathrm{IAE}$ ${a.toFixed(3)} with $T_f = 0.07$, and ${b.toFixed(3)} with $1.5$.`); },
        }),
        numeric({
          record: 'transfer',
          say: (ctx) => L(tx`حالة جديدة: متحكمٌ في معملٍ آخر، $K_p = ${ctx.vars.Kp}$ و$T_d = ${ctx.vars.Td}\,\mathrm{s}$ و$N = ${ctx.vars.N}$، والقياس يهتز بسعة $a = ${ctx.vars.a}$ وتردد $${ctx.vars.f}\,\mathrm{Hz}$.`, tx`A new case: a controller in another lab, with $K_p = ${ctx.vars.Kp}$, $T_d = ${ctx.vars.Td}\,\mathrm{s}$ and $N = ${ctx.vars.N}$, and the measurement shakes with amplitude $a = ${ctx.vars.a}$ and frequency $${ctx.vars.f}\,\mathrm{Hz}$.`),
          question: L(tx`تنبّأ بسعة ارتعاش التفاضلي $D$.`, tx`Predict the ripple amplitude of the derivative term $D$.`),
          value: (ctx) => rippleOf(flyNow(transferFilterCfg(ctx.vars)), 'D', ctx.vars.f),
          tol: { rel: 0.1 }, unit: '', digits: 4, tolText: L('يُقابَل جوابك بطيرةٍ بهذه الأعداد، وحدّ السماح ±10 %.', 'Your answer is compared with a flight using these numbers; the tolerance is ±10 %.'),
          hints: (ctx) => [L(tx`$K_d = K_pT_d$، و$T_f = T_d/N$، و$\omega = 2\pi f$.`, tx`$K_d = K_pT_d$, $T_f = T_d/N$, and $\omega = 2\pi f$.`), tx`$|D| = \dfrac{K_d\,a\,\omega}{\sqrt{1 + (\omega T_f)^2}}$.`],
          solution: (ctx, v) => { const { Kp, Td, N, a, f } = ctx.vars; const w = 2 * Math.PI * f; const pred = (Kp * Td * a * w) / Math.sqrt(1 + (w * Td / N) ** 2); return L(tx`$K_d = ${(Kp * Td).toFixed(2)}$، و$\omega = ${w.toFixed(1)}$، و$\omega T_f = ${(w * Td / N).toFixed(2)}$، فـ $|D| \approx ${pred.toFixed(4)}$. وقاست الطيرة ${v.toFixed(4)}.`, tx`$K_d = ${(Kp * Td).toFixed(2)}$, $\omega = ${w.toFixed(1)}$, and $\omega T_f = ${(w * Td / N).toFixed(2)}$, so $|D| \approx ${pred.toFixed(4)}$. The flight measured ${v.toFixed(4)}.`); },
        }),
      ],
    },
    {
      id: 'fo-weights', title: L('وزنا المرجع', 'The setpoint weights'),
      outro: L('صار عندك مقبضان لكل مهمة: الكسوب للاضطراب، والوزنان للمرجع.', 'You now have two knobs for every task: the gains for disturbances, and the weights for the setpoint.'),
      explain: {
        show: (c, s) => L(tx`$P = K_p(b\,r - y) = ${(s.P ?? 0).toFixed(2)}$، و$D = ${(s.D ?? 0).toFixed(2)}$، و$u = ${(s.u ?? 0).toFixed(2)}$.`, tx`$P = K_p(b\,r - y) = ${(s.P ?? 0).toFixed(2)}$, $D = ${(s.D ?? 0).toFixed(2)}$, and $u = ${(s.u ?? 0).toFixed(2)}$.`),
        derive: WEIGHT_LESSON,
      },
      vars: (rng) => ({ Kp: rng.pick([4, 6, 8]), Kd: rng.pick([1.5, 2, 2.5, 3]), b: rng.pick([0.3, 0.5, 0.7]), dr: rng.pick([0.5, 1]) }),
      beats: [
        lesson(L('الضبط نفسه يردّ اضطراب الحمل ردًّا حسنًا. والآن نريد أن نرفع المستوى من 0 إلى 1 بلا تجاوز ولا صدمة للصمام.', 'The same tuning rejects load disturbances well. Now we want to raise the level from 0 to 1 without overshoot and without jolting the valve.'), WEIGHT_LESSON),
        predict({
          id: 'fo-kick', askBefore: true,
          say: L(tx`ضبط الكتاب مع $N = 10$، و$b = 1$، والتفاضل على الخطأ ($c = 1$). يقفز المرجع من 0 إلى 1 عند 1 s، وحدّا الصمام $\pm 20$.`, tx`The book’s tuning with $N = 10$, $b = 1$, and the derivative on the error ($c = 1$). The setpoint jumps from 0 to 1 at 1 s, and the valve limits are $\pm 20$.`),
          setup: () => ({ cfg: weightCfg(), scene: procScene(-0.2, 1.6), panels: ['height', 'terms', 'thrust'], showMeasured: false }),
          question: L('ماذا تفعل إشارة التحكم في العيّنة الأولى بعد القفزة؟', 'What does the control signal do in the first sample after the jump?'),
          options: [{ id: 'limit', text: L(tx`تقفز إلى الحد $20$`, tx`It jumps to the limit $20$`) }, { id: 'kb', text: L(tx`تقفز $K\,b\,\Delta r = 3$`, tx`It jumps by $K\,b\,\Delta r = 3$`) }, { id: 'none', text: L('لا تقفز، فالمستوى لم يتحرك', 'It does not jump, since the level has not moved') }],
          outcome: (run) => { const j = jumpAt(run.log, 1); return j > 19 ? 'limit' : j > 1 ? 'kb' : 'none'; },
          reveal: (ctx, run) => { const i = run.log.findIndex((p) => p.t >= 1); return L(tx`طلب المتحكم $${run.log[i].uRaw.toFixed(1)}$، فقطعه الحد إلى $${run.log[i].u.toFixed(1)}$. منها التفاضلي $D = ${run.log[i].D.toFixed(1)}$، أي $K_d\,\Delta r/(T_f + h) = 2.1/0.08 = 26.3$. هذه ركلة التفاضل: جاءت من المرجع، والمستوى ساكن.`, tx`The controller requested $${run.log[i].uRaw.toFixed(1)}$, and the limit cut it to $${run.log[i].u.toFixed(1)}$. Of this, the derivative term was $D = ${run.log[i].D.toFixed(1)}$, that is $K_d\,\Delta r/(T_f + h) = 2.1/0.08 = 26.3$. This is the derivative kick: it came from the setpoint, while the level was still.`); },
        }),
        numeric({
          say: L(tx`بدّل التفاضل إلى القياس ($c = 0$)، واجعل $b = 0.5$.`, tx`Switch the derivative to the measurement ($c = 0$), and set $b = 0.5$.`),
          question: L('كم تقفز إشارة التحكم في العيّنة الأولى بعد القفزة؟', 'How much does the control signal jump in the first sample after the step?'),
          prepare: (ctx) => { ctx.store.jump = jumpAt(flyNow(weightCfg({ bw: 0.5, dSource: 'measurement' })).log, 1); },
          value: (ctx) => ctx.store.jump, tol: { rel: 0.03 }, unit: '', digits: 3,
          hints: () => [L(tx`مع $c = 0$ لا يرى التفاضلي المرجع. بقي التناسبي $K(b\,r - y)$.`, tx`With $c = 0$ the derivative term does not see the setpoint. What remains is the proportional term $K(b\,r - y)$.`)],
          solution: (ctx, v) => L(tx`$K\,b\,\Delta r = 3 \times 0.5 \times 1 = 1.5$، وقاست الطيرة ${v.toFixed(3)}.`, tx`$K\,b\,\Delta r = 3 \times 0.5 \times 1 = 1.5$, and the flight measured ${v.toFixed(3)}.`),
        }),
        fly({
          say: L(tx`اختر $b$ ومصدر التفاضل. الكسوب ثابتة، فردّ اضطراب الحمل عند 20 s لا يتغير.`, tx`Choose $b$ and the derivative source. The gains are fixed, so the response to the load disturbance at 20 s does not change.`),
          objective: L(tx`التجاوز ≤ 5 % · إشارة التحكم ≤ 5 قبل الحمل · $\mathrm{IAE}$ من 1 إلى 20 s ≤ 2.5.`, tx`Overshoot ≤ 5 % · control signal ≤ 5 before the load · $\mathrm{IAE}$ from 1 to 20 s ≤ 2.5.`),
          setup: () => ({ cfg: weightCfg(), scene: procScene(-0.2, 1.6), params: [{ id: 'Kp', unit: '', locked: true }, { id: 'Ki', unit: '1/s', locked: true }, { id: 'Kd', unit: 's', locked: true }, { id: 'bw', min: 0, max: 1, step: 0.05 }], choices: ['dSource'], panels: ['height', 'terms', 'thrust'], showMeasured: false }),
          check: (run) => weightCheck(run), record: 'control', compare: { r0: 0, r1: 1, band: 0.02 },
        }),
        predict({
          id: 'fo-load', askBefore: true,
          say: L(tx`قارِن طيرتين: $b = 0$ و$b = 1$، والتفاضل على القياس في كلتيهما. انظر إلى اضطراب الحمل عند 20 s.`, tx`Compare two flights: $b = 0$ and $b = 1$, with the derivative on the measurement in both. Look at the load disturbance at 20 s.`),
          setup: () => ({ cfg: weightCfg({ bw: 0, dSource: 'measurement' }), scene: procScene(-0.2, 1.6), panels: ['height', 'terms'], showMeasured: false }),
          question: L('أيّ الطيرتين ينخفض مستواها أكثر في اضطراب الحمل؟', 'In which flight does the level drop more in the load disturbance?'),
          options: [{ id: 'same', text: L('ينخفضان سواء', 'They drop equally') }, { id: 'b0', text: tx`$b = 0$` }, { id: 'b1', text: tx`$b = 1$` }],
          outcome: (run) => { const d0 = loadDip(run.log), d1 = loadDip(flyNow(weightCfg({ bw: 1, dSource: 'measurement' })).log); return Math.abs(d0 - d1) < 1e-4 ? 'same' : d0 > d1 ? 'b0' : 'b1'; },
          reveal: (ctx, run) => L(tx`انخفض المستوى ${loadDip(run.log).toFixed(4)} مع $b = 0$، و${loadDip(flyNow(weightCfg({ bw: 1, dSource: 'measurement' })).log).toFixed(4)} مع $b = 1$. الاضطراب يدخل من باب القياس وحده، فلا يراه $b$.`, tx`The level dropped ${loadDip(run.log).toFixed(4)} with $b = 0$, and ${loadDip(flyNow(weightCfg({ bw: 1, dSource: 'measurement' })).log).toFixed(4)} with $b = 1$. The disturbance enters only through the measurement door, so $b$ does not see it.`),
        }),
        numeric({
          record: 'transfer',
          say: (ctx) => L(tx`حالة جديدة: العوسق يحوم، و$K_p = ${ctx.vars.Kp}$، و$K_d = ${ctx.vars.Kd}$، و$b = ${ctx.vars.b}$، والتفاضل على الخطأ ($c = 1$) مع $T_f = 0.04\,\mathrm{s}$ و$h = 0.01\,\mathrm{s}$. يقفز الضوء $${ctx.vars.dr}\,\mathrm{m}$ عند 1 s.`, tx`A new case: Kestrel is hovering, with $K_p = ${ctx.vars.Kp}$, $K_d = ${ctx.vars.Kd}$, $b = ${ctx.vars.b}$, and the derivative on the error ($c = 1$) with $T_f = 0.04\,\mathrm{s}$ and $h = 0.01\,\mathrm{s}$. The light jumps $${ctx.vars.dr}\,\mathrm{m}$ at 1 s.`),
          question: L('كم يقفز الدفع المطلوب في العيّنة الأولى بعد القفزة؟', 'How much does the requested thrust jump in the first sample after the step?'),
          value: (ctx) => jumpAt(flyNow(transferKickCfg(ctx.vars)).log, 1, 'uRaw'),
          tol: { rel: 0.03 }, unit: 'N', digits: 2,
          hints: () => [L(tx`قفزة التناسبي $K_p\,b\,\Delta r$.`, tx`Proportional jump: $K_p\,b\,\Delta r$.`), L(tx`قفزة التفاضلي $K_d\,\Delta r/(T_f + h)$.`, tx`Derivative jump: $K_d\,\Delta r/(T_f + h)$.`)],
          solution: (ctx, v) => { const { Kp, Kd, b, dr } = ctx.vars; return L(tx`$${Kp} \times ${b} \times ${dr} + \frac{${Kd} \times ${dr}}{0.05} = ${(Kp * b * dr + Kd * dr / 0.05).toFixed(2)}\,\mathrm{N}$، وقاست الطيرة ${v.toFixed(2)} N.`, tx`$${Kp} \times ${b} \times ${dr} + \frac{${Kd} \times ${dr}}{0.05} = ${(Kp * b * dr + Kd * dr / 0.05).toFixed(2)}\,\mathrm{N}$, and the flight measured ${v.toFixed(2)} N.`); },
        }),
      ],
    },
  ],
};
function transferFilterCfg({ Kp, Td, N, a, f }) {
  return tanks({}, { Kp, Ki: Kp / 2, Kd: Kp * Td, Tf: Td / N, h: 0.002, hoverBias: 1 }, { target: { r0: 1 }, init: { y: 1 }, duration: 5, physicsDt: 0.001, disturbances: [{ type: 'sensorSine', t0: 0, A: a, f }] });
}
function transferKickCfg({ Kp, Kd, b, dr }) {
  return drone({ ctrl: { Kp, Kd, Ki: 0, bw: b, dSource: 'error', Tf: 0.04 }, target: { r0: 2, steps: [{ t: 1, r: 2 + dr }] }, init: { y: 2, Fmatch: true }, duration: 3 });
}

// ===================================================================================================
// Chapter «areas»: reading a step response
// ===================================================================================================

// Open-loop step of size du at t0 from rest (book §2.4: controller in manual, change u rapidly).
// With noise, t0 > 0 leaves a quiet stretch so that the starting level is an average, not one reading.
function stepCfg({ K = 1, T = 1, n = 8, L = 0, du = 1, duration = 30, noise = 0, seed = 1, h = 0.05, t0 = 0 } = {}) {
  return {
    plant: 'process', params: { K, T, n, uMin: -2, uMax: 2 }, ctrl: { Kp: 0, Ki: 0, Kd: 0, h, hoverBias: 0, ff: t0 > 0 ? 0 : du }, actuator: { delay: L },
    target: { r0: K * du }, init: { y: 0 }, duration: duration + t0, physicsDt: 0.005, sensor: { noise }, seed, meta: { du, tStep: t0 },
    schedule: t0 > 0 ? [{ t: t0, path: 'ctrl.ff', value: du, label: stepLabel(du) }] : [],
  };
}
const EIGHT = () => stepCfg({ n: 8, duration: 30 });
const statsOf = (run, key = 'y') => stepStats(run.log, { tStep: run.cfg.meta?.tStep ?? 0, du: run.cfg.meta?.du ?? 1, key });
const readAt = (run, t) => M.at(run.log, t).y;

// A small plot of the step response with shaded areas (A0 above the curve, A1 under it up to T_ar).
function areaPlot(run, { showA1 = false, key = 'y' } = {}) {
  const st = statsOf(run, key);
  const cv = h('canvas.bridge-canvas', { width: 320, height: 180, role: 'img', 'aria-label': L('استجابة الخطوة والمساحتان', 'Step response and the two areas') });
  const g = cv.getContext?.('2d');
  if (!g) return cv;
  const W = 320, H = 180, tEnd = run.log.at(-1).t;
  const X = (t) => 26 + (t / tEnd) * (W - 40), Y = (v) => H - 22 - (v / (1.15 * st.K)) * (H - 40);
  g.fillStyle = '#1f1612'; g.fillRect(0, 0, W, H);
  const pts = run.log.map((p) => [p.t, (p[key] - st.y0) / (run.cfg.meta?.du ?? 1)]);
  // A0: between the final value and the curve
  g.fillStyle = 'rgba(255,210,122,0.28)'; g.beginPath(); g.moveTo(X(0), Y(st.K));
  for (const [t, v] of pts) g.lineTo(X(t), Y(Math.min(v, st.K)));
  g.lineTo(X(tEnd), Y(st.K)); g.closePath(); g.fill();
  if (showA1) {
    g.fillStyle = 'rgba(127,209,255,0.35)'; g.beginPath(); g.moveTo(X(0), Y(0));
    for (const [t, v] of pts) if (t <= st.Tar) g.lineTo(X(t), Y(v));
    g.lineTo(X(st.Tar), Y(0)); g.closePath(); g.fill();
    g.strokeStyle = '#7fd1ff'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(st.Tar), Y(0)); g.lineTo(X(st.Tar), Y(st.K)); g.stroke(); g.setLineDash([]);
  }
  g.strokeStyle = 'rgba(255,244,224,0.35)'; g.beginPath(); g.moveTo(X(0), Y(st.K)); g.lineTo(X(tEnd), Y(st.K)); g.moveTo(X(0), Y(0)); g.lineTo(X(tEnd), Y(0)); g.stroke();
  g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); pts.forEach(([t, v], i) => (i ? g.lineTo(X(t), Y(v)) : g.moveTo(X(t), Y(v)))); g.stroke();
  g.fillStyle = '#ffd27a'; g.font = FONT; g.fillText('A0', X(st.Tar * 0.35), Y(st.K * 0.8));
  if (showA1) { g.fillStyle = '#7fd1ff'; g.fillText('A1', X(st.Tar * 0.8), Y(st.K * 0.12)); g.fillText(`T_ar = ${st.Tar.toFixed(2)} s`, X(st.Tar) + 4, Y(st.K * 0.5)); }
  g.fillStyle = 'rgba(255,244,224,0.7)'; g.fillText(`${tEnd.toFixed(0)} s`, X(tEnd) - 24, H - 6); g.fillText('0', X(0) - 4, H - 6);
  return cv;
}
function readingsTable(run, times) {
  return h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 't (s)'), ...times.map((t) => h('td', {}, String(t))))),
    h('tbody', {}, h('tr', {}, h('th', {}, 'y'), ...times.map((t) => h('td', {}, readAt(run, t).toFixed(3))))));
}
const trapSum = (run, times, f) => { let s = 0; for (let i = 1; i < times.length; i++) s += 0.5 * (f(readAt(run, times[i - 1])) + f(readAt(run, times[i]))) * (times[i] - times[i - 1]); return s; };
const range = (a, b, d) => { const o = []; for (let t = a; t <= b + 1e-9; t += d) o.push(Math.round(t * 100) / 100); return o; };

// Step size: an operating point y0 = 1 (u0 = 0.5), the step at 5 s, a ceiling at 2.2, noise σ = 0.02.
const SIZE = { K: 2, n: 3, ceiling: 2.2, tStep: 5 };
const sizeCfg = (du) => ({ plant: 'process', params: { K: SIZE.K, T: 1, n: SIZE.n, uMin: -2, uMax: 2 }, ctrl: { Kp: 0, Ki: 0, Kd: 0, h: 0.05, hoverBias: 0.5, ff: du }, target: { r0: 1 }, init: { y: 1 }, duration: 20, physicsDt: 0.005, sensor: { noise: 0.02 }, seed: 4, meta: { du, tStep: SIZE.tStep } });
const sizeMutate = (c) => { const du = c.ctrl.ff; c.ctrl = { ...c.ctrl, ff: 0 }; c.meta = { ...(c.meta || {}), du, tStep: SIZE.tStep }; c.schedule = [{ t: SIZE.tStep, path: 'ctrl.ff', value: du, label: stepLabel(du) }]; };
function sizeCheck(run) {
  const du = run.cfg.meta.du;
  const pre = run.log.filter((p) => p.t < SIZE.tStep).map((p) => p.ym);
  const sigma = M.stdIn(run.log, 'ym', 0, SIZE.tStep - 0.01);
  const dy = meanOf(run.log.filter((p) => p.t >= 15).map((p) => p.ym)) - meanOf(pre);
  const snr = dy / sigma, pk = M.peak(run.log).y;
  const ok = pk <= SIZE.ceiling && snr >= 40;
  return { ok, msg: L(`${tx`$\Delta u = ${du}$`}: تغيّر المخرج ${dy.toFixed(3)}، وانحراف الضجيج المعياري قبل الخطوة ${sigma.toFixed(4)}، فنسبة الإشارة إلى الضجيج ${snr.toFixed(0)} (والمطلوب 40 فأكثر). وأعلى المستوى ${pk.toFixed(3)} (والحافة ${SIZE.ceiling}). ${ok ? 'خطوةٌ كافية لا تفيض.' : pk > SIZE.ceiling ? 'فاض الحوض: صغّر الخطوة.' : 'الإشارة غارقة في الضجيج: كبّر الخطوة.'}`, `${tx`$\Delta u = ${du}$`}: the output changed by ${dy.toFixed(3)}, and the noise standard deviation before the step is ${sigma.toFixed(4)}, so the signal-to-noise ratio is ${snr.toFixed(0)} (40 or more required). The highest level was ${pk.toFixed(3)} (the rim is at ${SIZE.ceiling}). ${ok ? 'A large enough step that does not overflow.' : pk > SIZE.ceiling ? 'The tank overflowed: make the step smaller.' : 'The signal is drowned in noise: make the step larger.'}`) };
}

const TANGENT_LESSON = [
  L(tx`**الكسب الساكن** (static gain): في السكون الجديد $K = \frac{\Delta y}{\Delta u}$. ويقسم الكتاب المخرج على $\Delta u$ ليصير الكلام على **استجابة الخطوة الواحدية** $s(t) = \frac{y(t) - y_0}{\Delta u}$، فتنتهي إلى $K$.`, tx`**Static gain**: at the new rest, $K = \frac{\Delta y}{\Delta u}$. The book divides the output by $\Delta u$ so that it can speak of the **unit step response** $s(t) = \frac{y(t) - y_0}{\Delta u}$, which ends at $K$.`),
  L(tx`**أين أشد الميل؟** للأحواض المتتالية المتساوية ($T = 1$) مشتقة استجابة الخطوة $\dot s(t) = \frac{t^{\,n-1}}{(n-1)!}\,e^{-t}$. تحقّق منها لحوضين: الأول $y_1 = 1 - e^{-t}$، والثاني $y_2 = 1 - e^{-t}(1 + t)$. اشتقّ: $\dot y_2 = e^{-t}(1 + t) - e^{-t} = t\,e^{-t}$، فـ $\dot y_2 + y_2 = 1 - e^{-t} = y_1$، وهي معادلة الحوض الثاني.`, tx`**Where is the steepest slope?** For equal tanks in series ($T = 1$) the derivative of the step response is $\dot s(t) = \frac{t^{\,n-1}}{(n-1)!}\,e^{-t}$. Check it for two tanks: the first is $y_1 = 1 - e^{-t}$, and the second $y_2 = 1 - e^{-t}(1 + t)$. Differentiate: $\dot y_2 = e^{-t}(1 + t) - e^{-t} = t\,e^{-t}$, so $\dot y_2 + y_2 = 1 - e^{-t} = y_1$, which is the equation of the second tank.`),
  L(tx`وأكبر الميل حيث تنعدم مشتقة الميل: $\frac{d}{dt}\big(t^{\,n-1}e^{-t}\big) = \big((n-1) - t\big)\,t^{\,n-2}\,e^{-t} = 0$، أي $t = n - 1$. ولثمانية أحواض: $t = 7\,\mathrm{s}$. هذه **نقطة الانعطاف** (inflection point)، يتحول عندها المنحنى من التقعّر إلى التحدّب.`, tx`The slope is largest where the derivative of the slope vanishes: $\frac{d}{dt}\big(t^{\,n-1}e^{-t}\big) = \big((n-1) - t\big)\,t^{\,n-2}\,e^{-t} = 0$, that is $t = n - 1$. For eight tanks: $t = 7\,\mathrm{s}$. This is the **inflection point**, where the curve changes from bending upward to bending downward.`),
  L(tx`**طريقة المماس** (زيغلر ونيكولز): ارسم المماس عند نقطة الانعطاف: $y = s_i + R\,(t - t_i)$، و$R$ أشد الميل. يقطع محور الزمن عند **الزمن الميت الظاهري** $L = t_i - \frac{s_i}{R}$، ويقطع المحور الرأسي عند $-a$ حيث $a = R\,L$.`, tx`**The tangent method** (Ziegler and Nichols): draw the tangent at the inflection point: $y = s_i + R\,(t - t_i)$, where $R$ is the steepest slope. It crosses the time axis at the **apparent dead time** $L = t_i - \frac{s_i}{R}$, and crosses the vertical axis at $-a$, where $a = R\,L$.`),
  L(tx`والعددان $a$ و$L$ نموذجٌ قائم بذاته: مخرجٌ ساكن حتى $L$، ثم يصعد بالميل $R = a/L$ بلا نهاية، أي **مكامل مع زمن ميت**. وعليه تقوم قاعدة زيغلر ونيكولز للضبط من استجابة الخطوة، وستلقاها في باب التصميم.`, tx`The two numbers $a$ and $L$ are a model in themselves: an output at rest until $L$, then rising with slope $R = a/L$ without end, that is, an **integrator with dead time**. The Ziegler–Nichols tuning rule from the step response is built on it; you will meet it in the design chapter.`),
  L(tx`**نموذج الرتبة الأولى مع الزمن الميت** $y = K\big(1 - e^{-(t - L)/T}\big)$ يحتاج $T$ أيضًا، وفيه طريقتان: **من النقطة C**، حيث يبلغ المماس $K$: $T = K/R$. و**طريقة 63 %**: $T = t_{63} - L$، حيث $t_{63}$ لحظة بلوغ $0.632K$، لأن $1 - e^{-1} = 0.632$. والطريقتان تتفقان إن كانت العملية من هذا الشكل تمامًا.`, tx`**The first-order model with dead time** $y = K\big(1 - e^{-(t - L)/T}\big)$ also needs $T$, and there are two methods for it: **from point C**, where the tangent reaches $K$: $T = K/R$. And the **63 % method**: $T = t_{63} - L$, where $t_{63}$ is the moment the response reaches $0.632K$, because $1 - e^{-1} = 0.632$. The two methods agree if the process has exactly this shape.`),
];
const AREA_LESSON = [
  L(tx`**طريقة المساحات** (area method) لا تأخذ من المنحنى نقطتين، وإنما تكامله كله، فيتوسّط الضجيج. المساحة الأولى بين القيمة النهائية والمنحنى:`, tx`**The area method** does not take two points from the curve; it integrates the whole curve, so the noise averages out. The first area lies between the final value and the curve:`),
  tx`$$A_0 = \int_0^\infty \big(K - s(t)\big)\,dt,\qquad T_{ar} = \frac{A_0}{K}$$`,
  L(tx`$T_{ar}$ **متوسط زمن المكوث** (average residence time). احسب $A_0$ لنموذج الرتبة الأولى مع الزمن الميت: قبل $L$ المنحنى صفر، فالفرق $K$؛ وبعده الفرق $K e^{-(t-L)/T}$:`, tx`$T_{ar}$ is the **average residence time**. Compute $A_0$ for the first-order model with dead time: before $L$ the curve is zero, so the difference is $K$; after it the difference is $K e^{-(t-L)/T}$:`),
  tx`$$\begin{aligned} A_0 &= K L + \int_L^\infty K e^{-(t-L)/T}\,dt \\ &= K L + K\Big[-T e^{-(t-L)/T}\Big]_L^\infty \\ &= K(L + T) \end{aligned}$$`,
  L(tx`فـ $T_{ar} = L + T$: مجموع الزمنين. ولنفصلهما نحتاج مساحة ثانية **تحت** المنحنى من 0 إلى $T_{ar}$. انقل الزمن $\theta = t - L$، فالحد الأعلى $T_{ar} - L = T$:`, tx`So $T_{ar} = L + T$: the sum of the two times. To separate them we need a second area, **under** the curve from 0 to $T_{ar}$. Shift time by $\theta = t - L$, so the upper limit is $T_{ar} - L = T$:`),
  tx`$$\begin{aligned} A_1 &= \int_0^{T_{ar}} s(t)\,dt = \int_0^{T} K\big(1 - e^{-\theta/T}\big)\,d\theta \\ &= K\Big[\theta + T e^{-\theta/T}\Big]_0^T = K\,T\,e^{-1} \end{aligned}$$`,
  tx`$$T = \frac{e\,A_1}{K},\qquad L = T_{ar} - T$$`,
  L(tx`**كيف يُحسب التكامل من قراءات؟** بقاعدة شبه المنحرف (trapezoid rule): قسّم الزمن إلى خطوات $\Delta t$، وعوّض عن المنحنى في كل خطوة بخط مستقيم: $\int f\,dt \approx \Delta t\big(\tfrac{f_0}{2} + f_1 + \dots + f_{m-1} + \tfrac{f_m}{2}\big)$. وهكذا يحسبه الحاسوب، بخطوات أصغر.`, tx`**How is the integral computed from readings?** With the trapezoid rule: split time into steps $\Delta t$, and replace the curve in each step by a straight line: $\int f\,dt \approx \Delta t\big(\tfrac{f_0}{2} + f_1 + \dots + f_{m-1} + \tfrac{f_m}{2}\big)$. This is how the computer computes it, with smaller steps.`),
];
const TAU_LESSON = [
  L(tx`**الزمن الميت المعياري** (normalized dead time): $\tau = \frac{L}{L + T} = \frac{L}{T_{ar}}$، عددٌ بلا وحدة بين 0 و1.`, tx`**Normalized dead time**: $\tau = \frac{L}{L + T} = \frac{L}{T_{ar}}$, a dimensionless number between 0 and 1.`),
  L(tx`$\tau = 0$: عمليةٌ يحكمها الثابت الزمني وحده بلا زمن ميت، وهي أسهل ما يُضبط. و$\tau = 1$: زمنٌ ميت خالص، يرى المتحكم أثر فعله بعد فوات الأوان، وهي أصعبها. ويرتّب الكتاب به صعوبة العمليات، ويختار به نوع المتحكم وقاعدة ضبطه في باب التصميم.`, tx`$\tau = 0$: a process governed by its time constant alone, with no dead time; it is the easiest to control. $\tau = 1$: pure dead time; the controller sees the effect of its action too late; it is the hardest. The book ranks the difficulty of processes by it, and uses it to choose the controller type and its tuning rule in the design chapter.`),
  L(tx`في الجدول 2.1 من الكتاب، للأحواض المتساوية $1/(s+1)^n$: $\tau \approx 0.15$ و$0.25$ و$0.35$ و$0.55$ لـ $n = 2, 3, 4, 8$. وبالمماس مع $T_{ar} = n$ يخرج من المحاكي $0.14$ و$0.27$ و$0.36$ و$0.54$: أرقام الكتاب تقريبية، ولم يذكر بأي طريقة حسبها. وبطريقة المساحات يخرج $\tau$ أكبر (لثلاثة أحواض $0.39$)، لأن كل طريقة تضع $L$ في موضع. فاذكر الطريقة مع الرقم.`, tx`In Table 2.1 of the book, for equal tanks $1/(s+1)^n$: $\tau \approx 0.15$, $0.25$, $0.35$ and $0.55$ for $n = 2, 3, 4, 8$. With the tangent and $T_{ar} = n$, the simulator gives $0.14$, $0.27$, $0.36$ and $0.54$: the book’s numbers are approximate, and it does not say which method it used. The area method gives a larger $\tau$ (for three tanks, $0.39$), because each method places $L$ in a different spot. So state the method with the number.`),
  L(tx`**حجم الخطوة.** يوصي الكتاب بأكبر خطوة تحتملها العملية، لأن الإشارة تكبر مع $\Delta u$ والضجيج لا يكبر: **نسبة الإشارة إلى الضجيج** $\frac{\Delta y}{\sigma}$، و$\sigma$ الانحراف المعياري للقياس والعملية ساكنة. فقِس الضجيج قبل الخطوة، ثم اختر خطوةً لا تُخرج العملية عن حدودها.`, tx`**Step size.** The book recommends the largest step the process can tolerate, because the signal grows with $\Delta u$ and the noise does not: the **signal-to-noise ratio** $\frac{\Delta y}{\sigma}$, where $\sigma$ is the standard deviation of the measurement while the process is at rest. So measure the noise before the step, then choose a step that does not push the process outside its limits.`),
];

const AREAS = {
  id: 'areas', num: 0, title: L('قراءة استجابة الخطوة', 'Reading a step response'), place: L('محطة الضخ', 'The pumping station'),
  skill: L(tx`الكسب الساكن، وطريقة المماس للعددين $a$ و$L$، وطريقة 63 %، وطريقة المساحات $T_{ar} = A_0/K$، والزمن الميت المعياري $\tau$، وحجم الخطوة والضجيج.`, tx`Static gain, the tangent method for the numbers $a$ and $L$, the 63 % method, the area method $T_{ar} = A_0/K$, the normalized dead time $\tau$, and step size and noise.`),
  missions: [
    {
      id: 'ar-tangent', title: L('المماس وطريقة 63 %', 'The tangent and the 63 % method'),
      explain: {
        show: (c, s) => tx`$t = ${(s.t ?? 0).toFixed(2)}\,\mathrm{s}$: $s(t) = ${(s.y ?? 0).toFixed(3)}$.`,
        derive: TANGENT_LESSON,
      },
      beats: [
        lesson(L('في محطة الضخ ثمانية أحواض متتالية، كل حوض ثابته الزمني ثانية. وهي عملية الكتاب في أمثلة الفصل الثاني كلها. أجرِ عليها اختبار الخطوة كما يصفه الكتاب: اترك العملية تسكن، وضع المتحكم على اليدوي، وغيّر الصمام دفعةً واحدة، وسجّل المخرج.', 'The pumping station has eight tanks in a row, each with a time constant of one second. This is the book’s process in all the examples of chapter 2. Run the step test on it as the book describes: let the process settle, put the controller in manual, change the valve in one go, and record the output.'), TANGENT_LESSON.slice(0, 1)),
        fly({
          say: L(tx`الصمام يقفز من 0 إلى $u = 1$ عند $t = 0$. أقلِع وشاهد المستوى في الحوض الثامن.`, tx`The valve jumps from 0 to $u = 1$ at $t = 0$. Take off and watch the level in the eighth tank.`),
          objective: L('سجّل استجابة الخطوة حتى النهاية.', 'Record the step response to the end.'),
          setup: () => ({ cfg: EIGHT(), scene: procScene(-0.1, 1.2), panels: ['height', 'thrust'], showMeasured: false }),
          check: (run) => ({ ok: true, msg: L(`سُجّلت الاستجابة، وانتهت إلى ${run.log.at(-1).y.toFixed(3)}. حرّك المؤشر على الراسم لتقرأ القيم.`, `Response recorded; it ended at ${run.log.at(-1).y.toFixed(3)}. Move the cursor on the scope to read the values.`) }), deliver: false,
        }),
        lesson(L('منحنى على شكل S: يبدأ بطيئًا، ثم يشتد، ثم يهدأ. اقرأ عليه الطريقتين.', 'An S-shaped curve: it starts slowly, then steepens, then calms down. Read both methods off it.'), TANGENT_LESSON.slice(1)),
        numeric({
          say: L('ارسم المماس في ذهنك عند أشد الميل.', 'Draw the tangent in your mind at the steepest slope.'),
          question: L(tx`ما الزمن الميت الظاهري $L$ من طريقة المماس؟`, tx`What is the apparent dead time $L$ by the tangent method?`),
          value: (ctx) => statsOf(ctx.lastRun).Lt, tol: { abs: 0.15 }, unit: 's', digits: 2,
          hints: (ctx) => [L(tx`أشد الميل عند $t_i = 7\,\mathrm{s}$. اقرأ $s(7)$، والميل من قراءتين حوله: $R \approx \frac{s(7.5) - s(6.5)}{1}$.`, tx`The steepest slope is at $t_i = 7\,\mathrm{s}$. Read $s(7)$, and the slope from two readings around it: $R \approx \frac{s(7.5) - s(6.5)}{1}$.`), L(tx`$s(6.5) = ${readAt(ctx.lastRun, 6.5).toFixed(3)}$، و$s(7) = ${readAt(ctx.lastRun, 7).toFixed(3)}$، و$s(7.5) = ${readAt(ctx.lastRun, 7.5).toFixed(3)}$. ثم $L = t_i - s_i/R$.`, tx`$s(6.5) = ${readAt(ctx.lastRun, 6.5).toFixed(3)}$, $s(7) = ${readAt(ctx.lastRun, 7).toFixed(3)}$, and $s(7.5) = ${readAt(ctx.lastRun, 7.5).toFixed(3)}$. Then $L = t_i - s_i/R$.`)],
          solution: (ctx, v) => { const st = statsOf(ctx.lastRun); return L(tx`$R = ${st.R.toFixed(4)}$ و$s_i = ${st.sInfl.toFixed(3)}$، فـ $L = 7 - \frac{${st.sInfl.toFixed(3)}}{${st.R.toFixed(4)}} = ${v.toFixed(2)}\,\mathrm{s}$. والكتاب يذكر $4.3\,\mathrm{s}$.`, tx`$R = ${st.R.toFixed(4)}$ and $s_i = ${st.sInfl.toFixed(3)}$, so $L = 7 - \frac{${st.sInfl.toFixed(3)}}{${st.R.toFixed(4)}} = ${v.toFixed(2)}\,\mathrm{s}$. The book gives $4.3\,\mathrm{s}$.`); },
        }),
        numeric({
          question: L(tx`وما $a = R\,L$؟`, tx`And what is $a = R\,L$?`),
          value: (ctx) => statsOf(ctx.lastRun).a, tol: { abs: 0.03 }, unit: '', digits: 3,
          hints: () => [L(tx`اضرب أشد الميل في $L$.`, tx`Multiply the steepest slope by $L$.`)],
          solution: (ctx, v) => L(tx`$a = ${statsOf(ctx.lastRun).R.toFixed(4)} \times ${statsOf(ctx.lastRun).Lt.toFixed(2)} = ${v.toFixed(3)}$، وفي الكتاب $0.64$.`, tx`$a = ${statsOf(ctx.lastRun).R.toFixed(4)} \times ${statsOf(ctx.lastRun).Lt.toFixed(2)} = ${v.toFixed(3)}$; the book gives $0.64$.`),
        }),
        numeric({
          question: L(tx`الثابت الزمني بطريقة 63 %: $T = t_{63} - L$؟`, tx`The time constant by the 63 % method: $T = t_{63} - L$?`),
          value: (ctx) => statsOf(ctx.lastRun).T63, tol: { abs: 0.15 }, unit: 's', digits: 2,
          hints: (ctx) => [L(tx`ابحث بالمؤشر عن اللحظة التي يبلغ فيها المستوى $0.632$.`, tx`Find with the cursor the moment the level reaches $0.632$.`), tx`$t_{63} \approx ${statsOf(ctx.lastRun).t63.toFixed(2)}\,\mathrm{s}$.`],
          solution: (ctx, v) => L(tx`$T = ${statsOf(ctx.lastRun).t63.toFixed(2)} - ${statsOf(ctx.lastRun).Lt.toFixed(2)} = ${v.toFixed(2)}\,\mathrm{s}$، وفي الكتاب $4.3\,\mathrm{s}$. ومن النقطة C: $T = K/R = ${statsOf(ctx.lastRun).TAC.toFixed(2)}\,\mathrm{s}$، وفي الكتاب $6.7$.`, tx`$T = ${statsOf(ctx.lastRun).t63.toFixed(2)} - ${statsOf(ctx.lastRun).Lt.toFixed(2)} = ${v.toFixed(2)}\,\mathrm{s}$; the book gives $4.3\,\mathrm{s}$. From point C: $T = K/R = ${statsOf(ctx.lastRun).TAC.toFixed(2)}\,\mathrm{s}$; the book gives $6.7$.`),
        }),
        predict({
          id: 'ar-ac', askBefore: true,
          say: (ctx) => { const st = statsOf(ctx.lastRun ?? flyNow(EIGHT())); return L(tx`هذا نموذج الرتبة الأولى مع الزمن الميت الذي أخذ $T$ من النقطة C: $K = 1$، و$L = ${st.Lt.toFixed(2)}\,\mathrm{s}$، و$T = K/R = ${st.TAC.toFixed(2)}\,\mathrm{s}$. والأحواض الثمانية تبلغ $0.632$ عند $t = ${st.t63.toFixed(2)}\,\mathrm{s}$.`, tx`This is the first-order model with dead time that took $T$ from point C: $K = 1$, $L = ${st.Lt.toFixed(2)}\,\mathrm{s}$, and $T = K/R = ${st.TAC.toFixed(2)}\,\mathrm{s}$. The eight tanks reach $0.632$ at $t = ${st.t63.toFixed(2)}\,\mathrm{s}$.`); },
          setup: () => { const st = statsOf(flyNow(EIGHT())); return { cfg: stepCfg({ n: 1, T: Math.round(st.TAC * 100) / 100, L: Math.round(st.Lt * 100) / 100 }), scene: procScene(-0.1, 1.2), panels: ['height'], showMeasured: false }; },
          question: L(tx`عند $t = t_{63}$ للأحواض، أين يكون النموذج؟`, tx`At the tanks’ $t = t_{63}$, where is the model?`),
          options: [{ id: 'slow', text: L('تحت 0.632: النموذج أبطأ من الأحواض', 'Below 0.632: the model is slower than the tanks') }, { id: 'fit', text: L('على 0.632 تقريبًا', 'At about 0.632') }, { id: 'fast', text: L('فوق 0.632: النموذج أسرع', 'Above 0.632: the model is faster') }],
          outcome: (run) => { const t63 = statsOf(flyNow(EIGHT())).t63; const y = M.at(run.log, t63).y; return y < 0.6 ? 'slow' : y > 0.66 ? 'fast' : 'fit'; },
          reveal: (ctx, run) => { const t63 = statsOf(flyNow(EIGHT())).t63; return L(tx`كان النموذج عند ${M.at(run.log, t63).y.toFixed(3)} لما بلغت الأحواض 0.632. والكتاب يقول إن الطريقة C تبالغ في $T$ للمنحنيات التي على شكل S، وهي أكثر عمليات المصانع.`, tx`The model was at ${M.at(run.log, t63).y.toFixed(3)} when the tanks reached 0.632. The book says method C overestimates $T$ for S-shaped curves, which most plant processes have.`); },
        }),
        choice({
          question: L('أيّ الطريقتين تُجبر النموذج على أن يمر بمنحنى العملية الحقيقي مرةً بعد $L$ على الأقل؟', 'Which method forces the model to pass through the real process curve at least once after $L$?'),
          options: [{ id: 'b', text: L(tx`طريقة 63 %: يمر النموذج بالنقطة $(t_{63},\ 0.632K)$ بالبناء`, tx`The 63 % method: the model passes through the point $(t_{63},\ 0.632K)$ by construction`) }, { id: 'c', text: L('النقطة C: يطابق المماس أشد الميل', 'Point C: the tangent matches the steepest slope') }, { id: 'none', text: L('لا هذه ولا تلك', 'Neither') }],
          answer: 'b',
          feedback: (ctx, id) => (id === 'b' ? L(tx`نعم. النموذج $K\big(1 - e^{-(t-L)/T}\big)$ مع $T = t_{63} - L$ يبلغ $0.632K$ عند $t_{63}$ نفسه. والنقطة C لا تُلزمه بشيء من المنحنى إلا الميل، والميل الأشد لا يدوم في منحنى S إلا لحظة.`, tx`Yes. The model $K\big(1 - e^{-(t-L)/T}\big)$ with $T = t_{63} - L$ reaches $0.632K$ at that same $t_{63}$. Point C binds it to nothing on the curve except the slope, and in an S curve the steepest slope lasts only an instant.`) : L('انظر في الطيرة السابقة: نموذج النقطة C بقي تحت المنحنى.', 'Look at the previous flight: the point-C model stayed below the curve.')),
        }),
      ],
    },
    {
      id: 'ar-areas', title: L('طريقة المساحات', 'The area method'),
      explain: {
        show: (c, s) => tx`$t = ${(s.t ?? 0).toFixed(2)}\,\mathrm{s}$: $s(t) = ${(s.ym ?? s.y ?? 0).toFixed(3)}$.`,
        derive: [...AREA_LESSON,
          L(tx`**المحاسن والمساوئ** (الكتاب، الفقرة 2.5): التكامل يتوسّط الضجيج السريع، فطريقة المساحات أثبت من طرائق النقاط. وهو يجمع كل انحراف بطيء أيضًا: إن تغيّر الحمل في أثناء الاختبار دخل الفرق في $A_0$ وكبر مع الزمن.`, tx`**Advantages and drawbacks** (the book, section 2.5): the integral averages out fast noise, so the area method is more robust than the point methods. But it also accumulates every slow drift: if the load changes during the test, the difference enters $A_0$ and grows with time.`)],
      },
      beats: [
        lesson(L('الطريقة الثانية تزن المنحنى كله بالتكامل. تابِع الاشتقاق بقلمك.', 'The second method weighs the whole curve by integration. Follow the derivation with your pencil.'), AREA_LESSON),
        fly({
          say: L('اختبار الخطوة نفسه على الأحواض الثمانية.', 'The same step test on the eight tanks.'),
          objective: L('سجّل الاستجابة حتى النهاية.', 'Record the response to the end.'),
          setup: () => ({ cfg: EIGHT(), scene: procScene(-0.1, 1.2), panels: ['height', 'thrust'], showMeasured: false }),
          check: () => ({ ok: true, msg: L('سُجّلت الاستجابة.', 'Response recorded.') }), deliver: false,
        }),
        info({
          say: L('هذه قراءات المستوى كل ثانيتين. المساحة الصفراء $A_0$.', 'These are the level readings every two seconds. The yellow area is $A_0$.'),
          body: (ctx) => [areaPlot(ctx.lastRun), readingsTable(ctx.lastRun, range(0, 12, 2)), readingsTable(ctx.lastRun, range(14, 24, 2)), h('p.small', {}, L(tx`القيمة النهائية $K = ${statsOf(ctx.lastRun).K.toFixed(3)}$، والخطوة $\Delta u = 1$.`, tx`The final value is $K = ${statsOf(ctx.lastRun).K.toFixed(3)}$, and the step is $\Delta u = 1$.`))],
        }),
        numeric({
          question: L(tx`احسب $A_0 = \int_0^{24}(K - s)\,dt$ بقاعدة شبه المنحرف وخطوة $\Delta t = 2\,\mathrm{s}$.`, tx`Compute $A_0 = \int_0^{24}(K - s)\,dt$ by the trapezoid rule with step $\Delta t = 2\,\mathrm{s}$.`),
          value: (ctx) => statsOf(ctx.lastRun).A0, tol: { rel: 0.03 }, unit: 's', digits: 2,
          tolText: L('يُقابَل جوابك بالتكامل الدقيق من التسجيل كله، وحدّ السماح ±3 %.', 'Your answer is compared with the exact integral from the whole recording; the tolerance is ±3 %.'),
          hints: (ctx) => [tx`$A_0 \approx 2\Big(\frac{1 - s_0}{2} + (1 - s_2) + (1 - s_4) + \dots + \frac{1 - s_{24}}{2}\Big)$.`, L(tx`مجموع الحدود بين الطرفين: $${range(2, 22, 2).reduce((a, t) => a + (1 - readAt(ctx.lastRun, t)), 0).toFixed(3)}$.`, tx`Sum of the terms between the two ends: $${range(2, 22, 2).reduce((a, t) => a + (1 - readAt(ctx.lastRun, t)), 0).toFixed(3)}$.`)],
          solution: (ctx, v) => L(tx`بشبه المنحرف: $${trapSum(ctx.lastRun, range(0, 24, 2), (y) => 1 - y).toFixed(3)}$، والتكامل الدقيق ${v.toFixed(3)}. فـ $T_{ar} = A_0/K = ${statsOf(ctx.lastRun).Tar.toFixed(2)}\,\mathrm{s}$، وفي الكتاب $8.0$: الأحواض الثمانية متوسط مكوثها ثمانية ثوانٍ، ثانية لكل حوض.`, tx`By trapezoids: $${trapSum(ctx.lastRun, range(0, 24, 2), (y) => 1 - y).toFixed(3)}$, and the exact integral is ${v.toFixed(3)}. So $T_{ar} = A_0/K = ${statsOf(ctx.lastRun).Tar.toFixed(2)}\,\mathrm{s}$; the book gives $8.0$: the eight tanks have an average residence time of eight seconds, one second per tank.`),
        }),
        info({
          say: L(tx`$T_{ar} \approx 8\,\mathrm{s}$. والمساحة الزرقاء $A_1$ تحت المنحنى من 0 إلى $T_{ar}$. هذه قراءاتها كل ثانية.`, tx`$T_{ar} \approx 8\,\mathrm{s}$. The blue area $A_1$ lies under the curve from 0 to $T_{ar}$. These are its readings every second.`),
          body: (ctx) => [areaPlot(ctx.lastRun, { showA1: true }), readingsTable(ctx.lastRun, range(0, 8, 1))],
        }),
        numeric({
          question: L(tx`احسب $A_1 = \int_0^{8} s\,dt$ بشبه المنحرف وخطوة ثانية واحدة.`, tx`Compute $A_1 = \int_0^{8} s\,dt$ by trapezoids with a step of one second.`),
          value: (ctx) => statsOf(ctx.lastRun).A1, tol: { rel: 0.04 }, unit: 's', digits: 3,
          tolText: L('يُقابَل جوابك بالتكامل الدقيق إلى $T_{ar}$، وحدّ السماح ±4 %.', 'Your answer is compared with the exact integral up to $T_{ar}$; the tolerance is ±4 %.'),
          hints: (ctx) => [tx`$A_1 \approx \frac{s_0}{2} + s_1 + \dots + s_7 + \frac{s_8}{2}$.`, L(tx`$s_1 + \dots + s_7 = ${range(1, 7, 1).reduce((a, t) => a + readAt(ctx.lastRun, t), 0).toFixed(4)}$، و$s_8 = ${readAt(ctx.lastRun, 8).toFixed(3)}$.`, tx`$s_1 + \dots + s_7 = ${range(1, 7, 1).reduce((a, t) => a + readAt(ctx.lastRun, t), 0).toFixed(4)}$, and $s_8 = ${readAt(ctx.lastRun, 8).toFixed(3)}$.`)],
          solution: (ctx, v) => L(tx`بشبه المنحرف: $${trapSum(ctx.lastRun, range(0, 8, 1), (y) => y).toFixed(3)}$، والتكامل الدقيق ${v.toFixed(3)}. وفي الكتاب $A_1 = 1.1$.`, tx`By trapezoids: $${trapSum(ctx.lastRun, range(0, 8, 1), (y) => y).toFixed(3)}$, and the exact integral is ${v.toFixed(3)}. The book gives $A_1 = 1.1$.`),
        }),
        numeric({
          question: L(tx`ما $T = e\,A_1/K$؟`, tx`What is $T = e\,A_1/K$?`),
          value: (ctx) => statsOf(ctx.lastRun).T, tol: { rel: 0.04 }, unit: 's', digits: 2,
          hints: () => [tx`$e = 2.718$.`],
          solution: (ctx, v) => tx`$T = 2.718 \times ${statsOf(ctx.lastRun).A1.toFixed(3)} = ${v.toFixed(2)}\,\mathrm{s}$.`,
        }),
        numeric({
          question: L(tx`وما $L = T_{ar} - T$؟`, tx`And what is $L = T_{ar} - T$?`),
          value: (ctx) => statsOf(ctx.lastRun).L, tol: { abs: 0.15 }, unit: 's', digits: 2,
          hints: () => [L(tx`$T_{ar} = A_0/K$، ثم اطرح $T$.`, tx`$T_{ar} = A_0/K$, then subtract $T$.`)],
          solution: (ctx, v) => L(tx`$L = ${statsOf(ctx.lastRun).Tar.toFixed(2)} - ${statsOf(ctx.lastRun).T.toFixed(2)} = ${v.toFixed(2)}\,\mathrm{s}$. والكتاب يكتب $\frac{1}{1 + 3.0s}e^{-5.0s}$، أي $T = 3.0$ و$L = 5.0$، والتكامل الدقيق يعطي $3.04$ و$4.96$. والمماس أعطاك $L = ${statsOf(ctx.lastRun).Lt.toFixed(2)}$: كل طريقة تضع $L$ في موضع.`, tx`$L = ${statsOf(ctx.lastRun).Tar.toFixed(2)} - ${statsOf(ctx.lastRun).T.toFixed(2)} = ${v.toFixed(2)}\,\mathrm{s}$. The book writes $\frac{1}{1 + 3.0s}e^{-5.0s}$, that is $T = 3.0$ and $L = 5.0$; the exact integral gives $3.04$ and $4.96$. The tangent gave you $L = ${statsOf(ctx.lastRun).Lt.toFixed(2)}$: each method places $L$ in a different spot.`),
        }),
        predict({
          id: 'ar-noise', askBefore: true,
          say: L(tx`صار على مقياس المستوى ضجيجٌ انحرافه المعياري $\sigma = 0.01$. سنعيد الاختبار ست مرات بضجيجٍ مختلف، والخطوة بعد 5 s من السكون، ونحسب $L$ في كل مرة بالطريقتين. وفي المماس نقيس الميل بين قراءتين بينهما ثانية.`, tx`The level gauge now has noise with standard deviation $\sigma = 0.01$. We will repeat the test six times with different noise, with the step after 5 s at rest, and compute $L$ each time by both methods. For the tangent we measure the slope between two readings one second apart.`),
          setup: () => ({ cfg: stepCfg({ n: 8, noise: 0.01, seed: 11, t0: 5 }), scene: procScene(-0.1, 1.2), panels: ['height'], showMeasured: true }),
          question: L(tx`أيّ الطريقتين يتشتت $L$ فيها أكثر بين الاختبارات الست؟`, tx`With which method does $L$ scatter more across the six tests?`),
          options: [{ id: 'tangent', text: L('المماس', 'The tangent') }, { id: 'area', text: L('المساحات', 'The areas') }, { id: 'same', text: L('يتشتتان سواء', 'They scatter equally') }],
          outcome: () => { const s = noiseSpread(); return s.tangent > 1.5 * s.area ? 'tangent' : s.area > 1.5 * s.tangent ? 'area' : 'same'; },
          reveal: () => { const s = noiseSpread(); return L(tx`الانحراف المعياري لـ $L$ بين الاختبارات الست: ${s.tangent.toFixed(3)} s بالمماس، و${s.area.toFixed(3)} s بالمساحات. المماس يبني على فرق قراءتين، فيحمل ضجيجهما كله؛ والتكامل يجمع مئات القراءات فيتعادل ضجيجها. ولهذا سكنت العملية 5 s قبل الخطوة: المستوى الابتدائي متوسط مئة قراءة، لأن خطأً فيه يدخل $A_0$ مضروبًا في طول التسجيل كله.`, tx`The standard deviation of $L$ across the six tests: ${s.tangent.toFixed(3)} s by the tangent, and ${s.area.toFixed(3)} s by the areas. The tangent is built on the difference of two readings, so it carries all their noise; the integral sums hundreds of readings, so their noise cancels out. That is why the process rested 5 s before the step: the initial level is an average of a hundred readings, because an error in it enters $A_0$ multiplied by the length of the whole recording.`); },
        }),
        choice({
          question: L('وإن تغيّر الحمل في أثناء الاختبار (فُتح صمام جانبي فنقص الداخل قليلًا وبقي)، فأيّ الطريقتين يفسد أكثر؟', 'And if the load changes during the test (a side valve opens, so the inflow drops a little and stays so), which method is spoiled more?'),
          options: [{ id: 'area', text: L('المساحات: الفرق الثابت يتراكم في التكامل حتى آخر التسجيل', 'The areas: the constant difference accumulates in the integral until the end of the recording') }, { id: 'tangent', text: L('المماس: يتغير أشد الميل', 'The tangent: the steepest slope changes') }, { id: 'none', text: L('لا تتأثر واحدة منهما', 'Neither is affected') }],
          answer: 'area',
          feedback: (ctx, id) => { const s = loadBias(); return id === 'area' ? L(tx`نعم. حملٌ قدره $0.05$ من الصمام بعد 12 s جعل $L$ بالمساحات ${s.area.toFixed(2)} s بدل ${s.area0.toFixed(2)}، وبالمماس ${s.tangent.toFixed(2)} s بدل ${s.tangent0.toFixed(2)}. هذه مقايضة الكتاب: التكامل يُسكت الضجيج السريع ويجمع الانحراف البطيء.`, tx`Yes. A load of $0.05$ of the valve after 12 s made $L$ by the areas ${s.area.toFixed(2)} s instead of ${s.area0.toFixed(2)}, and by the tangent ${s.tangent.toFixed(2)} s instead of ${s.tangent0.toFixed(2)}. This is the book’s trade-off: the integral silences fast noise and accumulates slow drift.`) : L(tx`احسبها: حملٌ قدره $0.05$ بعد 12 s جعل $L$ بالمساحات ${s.area.toFixed(2)} s بدل ${s.area0.toFixed(2)}، وبالمماس ${s.tangent.toFixed(2)} s بدل ${s.tangent0.toFixed(2)}.`, tx`Work it out: a load of $0.05$ after 12 s made $L$ by the areas ${s.area.toFixed(2)} s instead of ${s.area0.toFixed(2)}, and by the tangent ${s.tangent.toFixed(2)} s instead of ${s.tangent0.toFixed(2)}.`); },
        }),
      ],
    },
    {
      id: 'ar-tau', title: L('الزمن الميت المعياري', 'Normalized dead time'),
      outro: L('تعرف الآن كيف تصف عملية بأعداد، وكيف تحكم على صعوبتها برقم واحد.', 'You now know how to describe a process with numbers, and how to judge its difficulty with a single number.'),
      explain: {
        show: (c, s) => L(tx`المستوى ${fmtN(s.y, 3)}، والقياس ${fmtN(s.ym, 3)}، والصمام ${fmtN(s.u, 2)}.`, tx`Level ${fmtN(s.y, 3)}, measurement ${fmtN(s.ym, 3)}, valve ${fmtN(s.u, 2)}.`),
        derive: TAU_LESSON,
      },
      vars: (rng) => ({ K: Math.round((0.5 + rng.next() * 1.5) * 10) / 10, T: rng.pick([1, 1.5, 2, 2.5, 3, 4]), L: rng.pick([0.5, 1, 1.5, 2, 2.5]) }),
      beats: [
        lesson(L('رقمٌ واحد يخبرك كم تصعب العملية على المتحكم.', 'One number tells you how hard the process is for the controller.'), TAU_LESSON),
        fly({
          say: L(tx`حوض جديد من ثلاثة أحواض متتالية، كسبه $K = 2$، يعمل عند المستوى 1 (والصمام على 0.5). يفيض عند 2.2، وعلى مقياسه ضجيج. عند 5 s تُضاف إلى الصمام خطوة $\Delta u$ من اختيارك.`, tx`A new set of three tanks in a row, with gain $K = 2$, working at level 1 (the valve at 0.5). It overflows at 2.2, and its gauge has noise. At 5 s a step $\Delta u$ of your choice is added to the valve.`),
          objective: L(tx`نسبة الإشارة إلى الضجيج $\Delta y/\sigma \ge 40$ · والمستوى لا يجاوز 2.2.`, tx`Signal-to-noise ratio $\Delta y/\sigma \ge 40$ · and the level does not exceed 2.2.`),
          setup: () => ({ cfg: sizeCfg(0.1), scene: procScene(0.6, 2.5, { arches: [{ t0: 0, t1: 20, y: SIZE.ceiling }] }), params: [{ id: 'ff', name: L('حجم الخطوة', 'Step size'), label: L('حجم الخطوة', 'Step size'), sym: 'Δu', tex: '\\Delta u', unit: '', min: 0, max: 1, step: 0.05 }], mutate: sizeMutate, panels: ['height', 'thrust'], showMeasured: true }),
          check: (run) => sizeCheck(run), record: 'control', deliver: false,
        }),
        numeric({
          say: L('اقرأ الكسب الساكن من اختبارك.', 'Read the static gain from your test.'),
          question: L(tx`ما $K = \Delta y/\Delta u$؟`, tx`What is $K = \Delta y/\Delta u$?`),
          value: (ctx) => statsOf(ctx.lastRun, 'ym').K, tol: { rel: 0.04 }, unit: '', digits: 2,
          hints: (ctx) => [L(tx`المستوى قبل الخطوة نحو 1، وفي آخر الاختبار نحو ${statsOf(ctx.lastRun, 'ym').yInf.toFixed(3)}.`, tx`The level before the step is about 1, and at the end of the test about ${statsOf(ctx.lastRun, 'ym').yInf.toFixed(3)}.`), tx`$\Delta u = ${ctx.lastRun.cfg.meta.du}$.`],
          solution: (ctx, v) => tx`$K = \frac{${(statsOf(ctx.lastRun, 'ym').yInf - statsOf(ctx.lastRun, 'ym').y0).toFixed(3)}}{${ctx.lastRun.cfg.meta.du}} = ${v.toFixed(2)}$.`,
        }),
        info({
          say: L('حسب الحاسوب المساحتين من قياسات اختبارك كلها بشبه المنحرف، بخطوة العيّنة.', 'The computer calculated both areas from all the measurements of your test by trapezoids, with the sample interval as the step.'),
          body: (ctx) => { const st = statsOf(ctx.lastRun, 'ym'); return [areaPlot(ctx.lastRun, { showA1: true, key: 'ym' }), h('p.lesson', {}, L(tx`$A_0 = ${st.A0.toFixed(3)}\,\mathrm{s}$، و$A_1 = ${st.A1.toFixed(3)}\,\mathrm{s}$ (للاستجابة الواحدية $s = \Delta y/\Delta u$).`, tx`$A_0 = ${st.A0.toFixed(3)}\,\mathrm{s}$, and $A_1 = ${st.A1.toFixed(3)}\,\mathrm{s}$ (for the unit response $s = \Delta y/\Delta u$).`))]; },
        }),
        numeric({
          question: L(tx`احسب الزمن الميت المعياري $\tau = L/T_{ar}$ بطريقة المساحات.`, tx`Compute the normalized dead time $\tau = L/T_{ar}$ by the area method.`),
          value: (ctx) => statsOf(ctx.lastRun, 'ym').tau, tol: { abs: 0.03 }, unit: '', digits: 2,
          hints: () => [L(tx`$T_{ar} = A_0/K$، و$T = e\,A_1/K$، و$L = T_{ar} - T$.`, tx`$T_{ar} = A_0/K$, $T = e\,A_1/K$, and $L = T_{ar} - T$.`)],
          solution: (ctx, v) => { const st = statsOf(ctx.lastRun, 'ym'); return L(tx`$T_{ar} = ${st.Tar.toFixed(2)}$، و$T = ${st.T.toFixed(2)}$، و$L = ${st.L.toFixed(2)}$، فـ $\tau = ${v.toFixed(2)}$. والحساب الدقيق لثلاثة أحواض بلا ضجيج يعطي $0.39$.`, tx`$T_{ar} = ${st.Tar.toFixed(2)}$, $T = ${st.T.toFixed(2)}$, and $L = ${st.L.toFixed(2)}$, so $\tau = ${v.toFixed(2)}$. The exact calculation for three tanks without noise gives $0.39$.`); },
        }),
        fly({
          say: (ctx) => L(tx`حالة جديدة: خط أنابيب يحمل الماء إلى حوضٍ واحد، فبين الصمام والحوض تأخر نقل. الخطوة $\Delta u = 1$ عند $t = 0$.`, tx`A new case: a pipeline carries the water to a single tank, so there is a transport delay between the valve and the tank. The step is $\Delta u = 1$ at $t = 0$.`),
          objective: L('سجّل استجابة الخطوة، ثم اقرأها.', 'Record the step response, then read it.'),
          setup: (ctx) => ({ cfg: stepCfg({ K: ctx.vars.K, T: ctx.vars.T, n: 1, L: ctx.vars.L, duration: Math.ceil(ctx.vars.L + 6 * ctx.vars.T) }), scene: procScene(-0.1 * ctx.vars.K, 1.2 * ctx.vars.K), panels: ['height', 'thrust'], showMeasured: false }),
          check: () => ({ ok: true, msg: L('سُجّلت الاستجابة.', 'Response recorded.') }), deliver: false,
        }),
        numeric({
          record: 'transfer',
          question: L(tx`ما الزمن الميت المعياري $\tau$ لهذه العملية؟`, tx`What is the normalized dead time $\tau$ of this process?`),
          value: (ctx) => statsOf(ctx.lastRun).tau, tol: { abs: 0.03 }, unit: '', digits: 2,
          tolText: L('يُقابَل جوابك بحساب المساحات على التسجيل، وحدّ السماح ±0.03.', 'Your answer is compared with the area calculation on the recording; the tolerance is ±0.03.'),
          hints: () => [L('ابحث عن آخر لحظة كان المستوى فيها صفرًا: هذا $L$.', 'Find the last moment the level was zero: that is $L$.'), L(tx`ثم $t_{63}$ حيث يبلغ $0.632K$، و$T = t_{63} - L$، و$\tau = \frac{L}{L + T}$.`, tx`Then $t_{63}$, where it reaches $0.632K$, $T = t_{63} - L$, and $\tau = \frac{L}{L + T}$.`)],
          solution: (ctx, v) => { const st = statsOf(ctx.lastRun); return L(tx`$L = ${st.L.toFixed(2)}\,\mathrm{s}$ و$T = ${st.T.toFixed(2)}\,\mathrm{s}$، فـ $\tau = ${v.toFixed(2)}$. ولأن العملية من الرتبة الأولى مع زمن ميت تمامًا، اتفقت الطرق كلها.`, tx`$L = ${st.L.toFixed(2)}\,\mathrm{s}$ and $T = ${st.T.toFixed(2)}\,\mathrm{s}$, so $\tau = ${v.toFixed(2)}$. Because the process is exactly first order with dead time, all the methods agree.`); },
        }),
      ],
    },
  ],
};
// Six noisy repeats of the eight-tank test: spread of L by the tangent (slope over ±0.5 s) and by areas.
let spreadCache = null;
export function noiseSpread() {
  if (spreadCache) return spreadCache;
  const t = [], a = [];
  for (let k = 0; k < 6; k++) { const st = stepStats(flyNow(stepCfg({ n: 8, noise: 0.01, seed: 11 + k, t0: 5 })).log, { tStep: 5, key: 'ym', win: 0.5 }); t.push(st.Lt); a.push(st.L); }
  const sd = (xs) => { const m = meanOf(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)); };
  spreadCache = { tangent: sd(t), area: sd(a) };
  return spreadCache;
}
let biasCache = null;
export function loadBias() {
  if (biasCache) return biasCache;
  const clean = stepStats(flyNow(EIGHT()).log);
  const c = EIGHT(); c.disturbances = [{ type: 'load', t0: 12, F: 0.05 }];
  const st = stepStats(flyNow(c).log);
  biasCache = { area: st.L, area0: clean.L, tangent: st.Lt, tangent0: clean.Lt };
  return biasCache;
}

// ===================================================================================================
// Chapter «relay»: the ultimate point by experiment
// ===================================================================================================

const TANKS = { K: 1, T: 1, n: 3 };
const ultCfg = (Kp) => tanks(TANKS, { Kp }, { target: { r0: 0.2 }, duration: 40 });
function swing(run) {
  const amp = (t0, t1) => { const w = run.log.filter((p) => p.t >= t0 && p.t <= t1).map((p) => p.y); return (Math.max(...w) - Math.min(...w)) / 2; };
  const a1 = amp(5, 12), a2 = amp(30, 40);
  return { a1, a2, grows: a2 > 1.05 * a1 };
}
const relayCfg = (d = 1, eps = 0, o = {}) => tanks({ ...TANKS, ...(o.params || {}) }, { mode: 'relay', relayD: d, relayHyst: eps }, { target: { r0: 0 }, duration: o.duration ?? 30, sensor: { noise: o.noise ?? 0 }, seed: o.seed ?? 2 });
const relayOf = (run) => relayStats(run.log, run.cfg.ctrl.relayD, 15);
// Ultimate point of K/(1 + sT)^n: phase −n·arctan(ωT) = −π ⇒ ωT = tan(π/n), |G| = K cos^n(π/n).
export const ultimateOf = ({ K = 1, T = 1, n = 3 }) => ({ Ku: 1 / (K * Math.cos(Math.PI / n) ** n), Tu: (2 * Math.PI * T) / Math.tan(Math.PI / n) });
const KU_SAMPLED = () => criticalKp('process', TANKS, { Kp: 1, Tf: 0, h: 0.01 }, { discrete: true });
function hystCheck(run) {
  const st = relayOf(run), Tu = ultimateOf(TANKS).Tu, err = Math.abs(st.P - Tu) / Tu;
  const clean = st.perPeriod <= 2.04;
  const fails = [];
  if (!clean) fails.push(L(`المرحِّل يرتجف: ${st.perPeriod.toFixed(1)} تبديلات في الدورة (والسليم 2)`, `The relay chatters: ${st.perPeriod.toFixed(1)} switches per period (a clean relay has 2)`));
  if (st.peak > 0.45) fails.push(L(`بلغ المستوى ${st.peak.toFixed(2)} (والحد 0.45)`, `The level reached ${st.peak.toFixed(2)} (limit 0.45)`));
  if (err > 0.08) fails.push(L(`الدور ${st.P.toFixed(2)} s، يبعد عن $T_u = 3.63\\,\\mathrm{s}$ ${(100 * err).toFixed(0)} % (والحد 8 %)`, `The period ${st.P.toFixed(2)} s is ${(100 * err).toFixed(0)} % away from $T_u = 3.63\\,\\mathrm{s}$ (limit 8 %)`));
  return { ok: !fails.length, msg: fails.length ? fails.join(L('؛ ', '. ')) + '.' : L(`تبديلٌ نظيف، والسعة ${st.a.toFixed(3)}، والدور ${st.P.toFixed(2)} s (يبعد ${(100 * err).toFixed(1)} % عن $T_u$)، و$\\frac{4d}{\\pi a} = ${st.Ku.toFixed(2)}$.`, `Clean switching, amplitude ${st.a.toFixed(3)}, period ${st.P.toFixed(2)} s (${(100 * err).toFixed(1)} % from $T_u$), and $\\frac{4d}{\\pi a} = ${st.Ku.toFixed(2)}$.`) };
}

const ULT_LESSON = [
  L(tx`عرفتَ في فصل «حدّ الاستقرار» **الكسب الحرج** $K_u$ و**الدور الحرج** $T_u$: الكسب التناسبي الذي تقف عنده الحلقة على الحد، فيدوم الاهتزاز. ويسمي الكتاب الموضع **النقطة الحرجة** (ultimate point)، وعليها تقوم طريقة زيغلر ونيكولز وأكثر الضبط الآلي.`, tx`In the chapter “The stability boundary” you met the **ultimate gain** $K_u$ and the **ultimate period** $T_u$: the proportional gain at which the loop sits on the boundary, so the oscillation persists. The book calls this place the **ultimate point**, and the Ziegler–Nichols method and most automatic tuning are built on it.`),
  L(tx`**جيبٌ يدور في الحلقة.** ادخل جيبًا $\sin\omega t$ حوضًا واحدًا $T\dot x + x = \sin\omega t$: بالحساب الذي صنعته في مرشّح التفاضل يخرج جيبٌ سعته $\frac{1}{\sqrt{1 + \omega^2T^2}}$، متأخرٌ طوره $\arctan\omega T$. والأحواض الثلاثة تضرب السعات وتجمع التأخرات: السعة $\big(1 + \omega^2T^2\big)^{-3/2}$، والتأخر $3\arctan\omega T$.`, tx`**A sine travelling around the loop.** Feed a sine $\sin\omega t$ into one tank, $T\dot x + x = \sin\omega t$: by the calculation you did for the derivative filter, out comes a sine with amplitude $\frac{1}{\sqrt{1 + \omega^2T^2}}$, lagging in phase by $\arctan\omega T$. Three tanks multiply the amplitudes and add the lags: amplitude $\big(1 + \omega^2T^2\big)^{-3/2}$, and lag $3\arctan\omega T$.`),
  L(tx`والمتحكم التناسبي مع التغذية الراجعة السالبة يقلب الإشارة، والقلب نصف دورة: $180^\circ$. فإن أخّرت الأحواض الجيبَ $180^\circ$ أخرى رجع بعد دورة الحلقة على طوره الأول. ويدوم إذا رجع بسعته أيضًا، أي إذا كان الكسب حول الحلقة واحدًا:`, tx`A proportional controller with negative feedback inverts the signal, and an inversion is half a cycle: $180^\circ$. If the tanks delay the sine by another $180^\circ$, it comes back around the loop in its original phase. It persists if it also comes back with its original amplitude, that is, if the gain around the loop is one:`),
  tx`$$\begin{gathered} 3\arctan\omega_uT = 180^\circ \;\Rightarrow\; \omega_uT = \tan 60^\circ = \sqrt3 \\ K_u\,\big(1 + 3\big)^{-3/2} = 1 \;\Rightarrow\; K_u = 8 \end{gathered}$$`,
  L(tx`والدور $T_u = \frac{2\pi}{\omega_u} = \frac{2\pi T}{\sqrt3} = 3.63\,\mathrm{s}$ إذا كان $T = 1\,\mathrm{s}$. وتحقّق بطريقة فصل «حدّ الاستقرار»: المعادلة المميزة $(1 + s)^3 + K = 0$، وعوِّض $s = i\omega$: الجزء الحقيقي $1 - 3\omega^2 + K = 0$ والتخيلي $3\omega - \omega^3 = 0$، فـ $\omega = \sqrt3$ و$K = 8$.`, tx`The period is $T_u = \frac{2\pi}{\omega_u} = \frac{2\pi T}{\sqrt3} = 3.63\,\mathrm{s}$ if $T = 1\,\mathrm{s}$. Check it with the method of the chapter “The stability boundary”: the characteristic equation is $(1 + s)^3 + K = 0$; substitute $s = i\omega$: the real part gives $1 - 3\omega^2 + K = 0$ and the imaginary part $3\omega - \omega^3 = 0$, so $\omega = \sqrt3$ and $K = 8$.`),
  L(tx`**لـ $n$ أحواض وكسبٍ ساكن $K$:** يتأخر كل حوض $180^\circ/n$، فـ $\omega_uT = \tan\frac{\pi}{n}$، والسعة $\frac{K}{(1 + \tan^2)^{n/2}} = K\cos^n\frac{\pi}{n}$، لأن $1 + \tan^2\theta = \frac{1}{\cos^2\theta}$:`, tx`**For $n$ tanks and static gain $K$:** each tank lags $180^\circ/n$, so $\omega_uT = \tan\frac{\pi}{n}$, and the amplitude is $\frac{K}{(1 + \tan^2)^{n/2}} = K\cos^n\frac{\pi}{n}$, because $1 + \tan^2\theta = \frac{1}{\cos^2\theta}$:`),
  tx`$$K_u = \frac{1}{K\cos^n(\pi/n)},\qquad T_u = \frac{2\pi T}{\tan(\pi/n)}$$`,
  L(tx`ولحوضين لا يبلغ التأخر $180^\circ$ أبدًا (كل حوض أقل من $90^\circ$)، فلا كسب حرج: $K_u = \infty$.`, tx`For two tanks the lag never reaches $180^\circ$ (each tank lags less than $90^\circ$), so there is no ultimate gain: $K_u = \infty$.`),
];
const RELAY_LESSON = [
  L(tx`**التغذية الراجعة بالمرحِّل** (relay feedback): ضع مكان المتحكم مرحِّلًا يرسل $+d$ إذا كان الخطأ موجبًا و$-d$ إذا كان سالبًا. أكثر العمليات تدخل حينئذ في **دورةٍ حدّية** (limit cycle): $u$ موجةٌ مربعة، و$y$ قريب من الجيب، في طورٍ معاكس.`, tx`**Relay feedback**: put a relay in place of the controller, sending $+d$ when the error is positive and $-d$ when it is negative. Most processes then enter a **limit cycle**: $u$ is a square wave, and $y$ is close to a sine, in opposite phase.`),
  L(tx`**التوافقية الأولى.** الموجة المربعة مجموع جيوب: $u = b_1\sin\omega t + b_3\sin3\omega t + \dots$. وللحصول على $b_1$ اضرب في $\sin\omega t$ وكامِل على دورة $P = 2\pi/\omega$: $\int_0^P \sin^2\omega t\,dt = P/2$، و$\int_0^P \sin\omega t\,\sin k\omega t\,dt = 0$ لكل $k \ne 1$، لأن حاصل الضرب $\frac12\big(\cos(k-1)\omega t - \cos(k+1)\omega t\big)$ وتكامل جيب التمام على دوراتٍ كاملة صفر. فـ:`, tx`**The first harmonic.** A square wave is a sum of sines: $u = b_1\sin\omega t + b_3\sin3\omega t + \dots$. To get $b_1$, multiply by $\sin\omega t$ and integrate over one period $P = 2\pi/\omega$: $\int_0^P \sin^2\omega t\,dt = P/2$, and $\int_0^P \sin\omega t\,\sin k\omega t\,dt = 0$ for every $k \ne 1$, because the product is $\frac12\big(\cos(k-1)\omega t - \cos(k+1)\omega t\big)$ and the integral of a cosine over whole periods is zero. So:`),
  tx`$$\begin{aligned} b_1 &= \frac{2}{P}\int_0^P u\,\sin\omega t\,dt \\ &= \frac{2}{P}\Big(d\int_0^{P/2}\sin\omega t\,dt - d\int_{P/2}^{P}\sin\omega t\,dt\Big) \\ &= \frac{2d}{P}\Big(\frac{2}{\omega} + \frac{2}{\omega}\Big) = \frac{4d}{\pi} \end{aligned}$$`,
  L(tx`(استعمل $\omega P = 2\pi$، و$\int_0^{P/2}\sin\omega t\,dt = \frac{1 - \cos\pi}{\omega} = \frac{2}{\omega}$.) وتوافقيات الموجة $\frac{4d}{3\pi}$ و$\frac{4d}{5\pi}$ وهكذا.`, tx`(Use $\omega P = 2\pi$, and $\int_0^{P/2}\sin\omega t\,dt = \frac{1 - \cos\pi}{\omega} = \frac{2}{\omega}$.) The harmonics of the wave are $\frac{4d}{3\pi}$, $\frac{4d}{5\pi}$ and so on.`),
  L(tx`**الأحواض ترشّح.** عند $\omega_u$ تضعف الأحواض الثلاثة الجيب إلى $\frac18$، وعند $3\omega_u$ إلى $(1 + 27)^{-3/2} = \frac{1}{148}$. فالتوافقية الثالثة تصل المخرج أضعف من الأولى نحو 55 مرة، ويكاد $y$ يكون جيبًا خالصًا سعته $a = \frac{4d}{\pi}\,|G(i\omega)|$.`, tx`**The tanks filter.** At $\omega_u$ the three tanks weaken the sine to $\frac18$, and at $3\omega_u$ to $(1 + 27)^{-3/2} = \frac{1}{148}$. So the third harmonic reaches the output about 55 times weaker than the first, and $y$ is almost a pure sine with amplitude $a = \frac{4d}{\pi}\,|G(i\omega)|$.`),
  L(tx`**لماذا $\omega_u$ بالذات؟** المرحِّل يقلب إشارته حين يعبر $y$ الصفر، فالتوافقية الأولى لـ $u$ في طورٍ معاكس لـ $y$ تمامًا: تأخر الأحواض $180^\circ$، وهذا لا يكون إلا عند $\omega_u$. ومنه:`, tx`**Why $\omega_u$ exactly?** The relay flips its sign when $y$ crosses zero, so the first harmonic of $u$ is exactly in opposite phase to $y$: the tanks lag $180^\circ$, and that happens only at $\omega_u$. From this:`),
  tx`$$a = \frac{4d}{\pi\,K_u} \quad\Longrightarrow\quad K_u \approx \frac{4d}{\pi a},\qquad T_u \approx P$$`,
  L(tx`و$P$ دور الدورة الحدّية التي يفرضها المرحِّل.`, tx`where $P$ is the period of the limit cycle that the relay imposes.`),
  L(tx`والعدد $N(a) = \frac{4d}{\pi a}$ «كسب» المرحِّل لجيبٍ سعته $a$، ويسميه الكتاب **الدالة الواصفة** (describing function). يصغر كلما كبرت السعة، فتستقر السعة حيث يصير الكسب حول الحلقة واحدًا. وهو تقريب، لأنه يُغفل التوافقيات.`, tx`The number $N(a) = \frac{4d}{\pi a}$ is the relay’s “gain” for a sine of amplitude $a$, and the book calls it the **describing function**. It shrinks as the amplitude grows, so the amplitude settles where the gain around the loop is one. It is an approximation, because it ignores the harmonics.`),
];
const HYST_LESSON = [
  L(tx`**الضجيج يرجف المرحِّل.** قرب عبور الصفر يقفز القياس فوق الصفر وتحته بضجيجه، فيقلب المرحِّل إشارته مرات في لحظة. والعلاج **هامش التبديل** (hysteresis) $\varepsilon$: لا ينقلب المرحِّل إلى $+d$ حتى يجاوز الخطأ $+\varepsilon$، ولا إلى $-d$ حتى ينزل تحت $-\varepsilon$.`, tx`**Noise makes the relay chatter.** Near the zero crossing the measurement jumps above and below zero with its noise, so the relay flips its sign several times in an instant. The cure is a **switching margin** (hysteresis) $\varepsilon$: the relay does not flip to $+d$ until the error exceeds $+\varepsilon$, nor to $-d$ until it falls below $-\varepsilon$.`),
  L(tx`**ثمنه.** صار التبديل متأخرًا عن عبور الصفر. فإن كان $y = a\sin\omega t$ لم ينقلب المرحِّل حتى $|y| = \varepsilon$، أي بعد زاوية $\arcsin(\varepsilon/a)$ من العبور. فالتوافقية الأولى لـ $u$ تتأخر بهذه الزاوية، والأحواض لا يلزمها إلا تأخرٌ قدره $180^\circ - \arcsin(\varepsilon/a)$:`, tx`**Its price.** Switching now comes later than the zero crossing. If $y = a\sin\omega t$, the relay does not flip until $|y| = \varepsilon$, that is, an angle $\arcsin(\varepsilon/a)$ after the crossing. So the first harmonic of $u$ lags by this angle, and the tanks need only a lag of $180^\circ - \arcsin(\varepsilon/a)$:`),
  tx`$$\begin{gathered} \arg G(i\omega) = -180^\circ + \arcsin\frac{\varepsilon}{a} \\ |G(i\omega)| = \frac{\pi a}{4d} \end{gathered}$$`,
  L(tx`وتأخرٌ أقل يكون عند ترددٍ أقل: الدور أطول من $T_u$، والسعة أكبر، و$\frac{4d}{\pi a}$ يقيس كسب الأحواض عند ذلك التردد، فيأتي دون $K_u$. والكتاب يجعل من هذا أداة: بتغيير $\varepsilon/d$ تقيس نقاطًا أخرى من الاستجابة الترددية.`, tx`A smaller lag occurs at a lower frequency: the period is longer than $T_u$, the amplitude larger, and $\frac{4d}{\pi a}$ measures the tanks’ gain at that frequency, so it comes out below $K_u$. The book turns this into a tool: by changing $\varepsilon/d$ you measure other points of the frequency response.`),
  L(tx`**فالتدبير:** هامشٌ يزيد على الضجيج قليلًا، وسعةُ مرحِّلٍ كبيرة ليصغر $\varepsilon/a$، في حدود ما تحتمله العملية من اهتزاز. والسعة تتناسب مع $d$، فضبطها سهل.`, tx`**So the recipe:** a margin a little larger than the noise, and a large relay amplitude so that $\varepsilon/a$ is small, within the oscillation the process can tolerate. The amplitude is proportional to $d$, so it is easy to set.`),
];

const RELAY = {
  id: 'relay', num: 0, title: L('المرحِّل يجد الحد', 'The relay finds the limit'), place: L('برج الإشارة', 'The signal tower'),
  skill: L(tx`الكسب الحرج والدور الحرج من تجربة التناسبي ومن تجربة المرحِّل، والتوافقية الأولى للموجة المربعة، والدالة الواصفة $K_u \approx \frac{4d}{\pi a}$، وأثر هامش التبديل.`, tx`The ultimate gain and ultimate period from a proportional experiment and from a relay experiment, the first harmonic of a square wave, the describing function $K_u \approx \frac{4d}{\pi a}$, and the effect of the switching margin.`),
  missions: [
    {
      id: 're-ultimate', title: L('على حدّ الاستقرار', 'On the stability boundary'),
      explain: {
        show: (c, s) => L(tx`المستوى $y = ${(s.y ?? 0).toFixed(3)}$، والصمام $u = ${(s.u ?? 0).toFixed(3)}$.`, tx`The level is $y = ${(s.y ?? 0).toFixed(3)}$, and the valve $u = ${(s.u ?? 0).toFixed(3)}$.`),
        derive: ULT_LESSON,
      },
      beats: [
        lesson(L('عدنا إلى الأحواض الثلاثة. قبل أي تجربة احسب أين تقف الحلقة على الحد.', 'Back to the three tanks. Before any experiment, calculate where the loop sits on the boundary.'), ULT_LESSON),
        fly({
          say: L(tx`متحكمٌ تناسبي وحده، والمرجع 0.2. طِر مرةً تحت الحد بقليل ومرةً فوقه بقليل.`, tx`A proportional controller alone, with setpoint 0.2. Fly once a little below the boundary and once a little above it.`),
          objective: L(tx`طيرةٌ يضمحل اهتزازها مع $K_p \ge 7.25$، وأخرى ينمو اهتزازها مع $K_p \le 8.75$.`, tx`One flight whose oscillation decays with $K_p \ge 7.25$, and another whose oscillation grows with $K_p \le 8.75$.`),
          setup: () => ({ cfg: ultCfg(7), scene: procScene(-0.2, 0.6), params: [{ id: 'Kp', unit: '', min: 6, max: 10, step: 0.25 }], panels: ['height', 'thrust'], showMeasured: false }),
          check: (run, ctx) => {
            const tr = swing(run), kp = run.cfg.ctrl.Kp;
            ctx.store.seen = ctx.store.seen || {};
            if (!tr.grows && kp >= 7.25) ctx.store.seen.below = kp;
            if (tr.grows && kp <= 8.75) ctx.store.seen.above = kp;
            const ok = ctx.store.seen.below != null && ctx.store.seen.above != null;
            return { ok, pending: !ok, msg: L(tx`$K_p = ${kp}$: نصف المدى ${tr.a1.toFixed(3)} في أول الطيرة و${tr.a2.toFixed(3)} في آخرها، فالاهتزاز ${tr.grows ? '**ينمو**' : 'يضمحل'}. ${ok ? `حصرتَ الحد بين ${ctx.store.seen.below} و${ctx.store.seen.above}.` : ctx.store.seen.below != null ? 'ابحث الآن عن كسبٍ ينمو معه.' : ctx.store.seen.above != null ? 'ابحث الآن عن كسبٍ يضمحل معه.' : ''}`, tx`$K_p = ${kp}$: half the range is ${tr.a1.toFixed(3)} at the start of the flight and ${tr.a2.toFixed(3)} at the end, so the oscillation ${tr.grows ? '**grows**' : 'decays'}. ${ok ? `You have bracketed the boundary between ${ctx.store.seen.below} and ${ctx.store.seen.above}.` : ctx.store.seen.below != null ? 'Now look for a gain at which it grows.' : ctx.store.seen.above != null ? 'Now look for a gain at which it decays.' : ''}`) };
          },
          record: 'control',
        }),
        predict({
          id: 're-eight', askBefore: true,
          say: L(tx`الآن $K_p = 8$ بالضبط، وهو الكسب الحرج المحسوب.`, tx`Now $K_p = 8$ exactly, the calculated ultimate gain.`),
          setup: () => ({ cfg: ultCfg(8), scene: procScene(-0.2, 0.6), panels: ['height', 'thrust'], showMeasured: false }),
          question: L('ماذا يفعل الاهتزاز؟', 'What does the oscillation do?'),
          options: [{ id: 'decay', text: L('يضمحل', 'It decays') }, { id: 'steady', text: L('يدوم بسعة تكاد تثبت', 'It persists with an almost constant amplitude') }, { id: 'grow', text: L('ينمو سريعًا', 'It grows quickly') }],
          outcome: (run) => { const o = M.oscillation(run.log, (0.2 * 8) / 9, { t0: 5 }); const r = o.ratio ?? 0; return r < 0.97 ? 'decay' : r > 1.03 ? 'grow' : 'steady'; },
          reveal: (ctx, run) => { const o = M.oscillation(run.log, (0.2 * 8) / 9, { t0: 5 }); return L(tx`نسبة قمّتين متتاليتين ${o.ratio.toFixed(3)}: يدوم وينمو نموًّا يسيرًا. فالمتحكم يأخذ العيّنات كل $10\,\mathrm{ms}$، وإمساك الأمر بين عيّنتين تأخرٌ يسير يُنزل الحد إلى ${KU_SAMPLED().toFixed(2)}، فـ 8 فوقه بقليل.`, tx`Ratio of two successive peaks: ${o.ratio.toFixed(3)}. It persists and grows very slightly. The controller samples every $10\,\mathrm{ms}$, and holding the command between two samples is a small delay that lowers the boundary to ${KU_SAMPLED().toFixed(2)}, so 8 is slightly above it.`); },
        }),
        numeric({
          say: L('اقرأ الدور من هذه الطيرة: الزمن بين قمّتين متتاليتين.', 'Read the period from this flight: the time between two successive peaks.'),
          question: L(tx`ما الدور الحرج $T_u$؟`, tx`What is the ultimate period $T_u$?`),
          value: (ctx) => M.oscillation(ctx.lastRun.log, (0.2 * 8) / 9, { t0: 5 }).period, tol: { rel: 0.04 }, unit: 's', digits: 2,
          hints: () => [L('حرّك المؤشر إلى قمّة، ثم إلى التي تليها، واطرح الزمنين.', 'Move the cursor to a peak, then to the next one, and subtract the two times.')],
          solution: (ctx, v) => L(tx`$T_u \approx ${v.toFixed(2)}\,\mathrm{s}$، والحساب $2\pi/\sqrt3 = 3.63\,\mathrm{s}$.`, tx`$T_u \approx ${v.toFixed(2)}\,\mathrm{s}$, and the calculation gives $2\pi/\sqrt3 = 3.63\,\mathrm{s}$.`),
        }),
        choice({
          question: L('لماذا يكره مهندسو المصانع هذه التجربة؟', 'Why do plant engineers dislike this experiment?'),
          options: [{ id: 'risk', text: L('تسوق الحلقة إلى حدّ الاستقرار، ولا تضبط سعة الاهتزاز، ويصعب أن تُدار آليًّا', 'It drives the loop to the stability boundary, does not control the oscillation amplitude, and is hard to automate') }, { id: 'slow', text: L('تحتاج إلى أيام', 'It takes days') }, { id: 'wrong', text: L('تعطي كسبًا خاطئًا', 'It gives a wrong gain') }],
          answer: 'risk',
          feedback: (ctx, id) => (id === 'risk' ? L('أصبت، وهذا ما يقوله الكتاب، ويذكر أنها قد تحتاج إذنًا من إدارة المصنع. والتجربة التالية تبلغ النقطة نفسها والسعة في يدك.', 'Correct, and this is what the book says; it notes that the experiment may even need permission from plant management. The next experiment reaches the same point with the amplitude in your hands.') : L('أعطتك الطيرات الحد الصحيح في دقائق. وإنما الخطر في الطريق إليه: كسبٌ زائد قليلًا وينمو الاهتزاز بلا ضابط.', 'The flights gave you the correct boundary in minutes. The danger is on the way to it: a slightly too high gain and the oscillation grows out of control.')),
        }),
      ],
    },
    {
      id: 're-relay', title: L('المرحِّل', 'The relay'),
      outro: L('هذه التجربة قلب الضبط الآلي في أكثر المتحكمات التجارية، وستبني عليها في باب الضبط الآلي.', 'This experiment is the heart of automatic tuning in most commercial controllers, and you will build on it in the chapter on automatic tuning.'),
      explain: {
        show: (c, s) => L(tx`المرحِّل يرسل $u = ${(s.u ?? 0).toFixed(2)}$، والمستوى $y = ${(s.y ?? 0).toFixed(3)}$.`, tx`The relay sends $u = ${(s.u ?? 0).toFixed(2)}$, and the level is $y = ${(s.y ?? 0).toFixed(3)}$.`),
        derive: RELAY_LESSON,
      },
      beats: [
        lesson(L('تجربةٌ تبلغ النقطة الحرجة وحدها، والسعة في يدك. ولا تحتاج فيها إلا إلى تكامل جيبٍ على دورة.', 'An experiment that reaches the ultimate point by itself, with the amplitude in your hands. All you need for it is to integrate a sine over one period.'), RELAY_LESSON),
        bridge({
          title: L('الموجة المربعة وتوافقياتها', 'The square wave and its harmonics'),
          say: L('جسر: اجمع توافقيات الموجة المربعة الفردية واحدةً بعد أخرى. الأولى وحدها جيبٌ سعته $4d/\\pi$، أكبر من $d$ نفسه.', 'Bridge: add the odd harmonics of the square wave one after another. The first alone is a sine of amplitude $4d/\\pi$, larger than $d$ itself.'),
          min: 1, max: 9, step: 2, value: 1, sliderLabel: L('آخر توافقية', 'Last harmonic'),
          draw: (g, W, H, v) => {
            const X = (t) => 10 + (t / (2 * Math.PI * 2)) * (W - 20), Y = (y) => H / 2 - y * (H / 2 - 24);
            g.strokeStyle = 'rgba(255,244,224,0.3)'; g.beginPath(); g.moveTo(10, H / 2); g.lineTo(W - 10, H / 2); g.stroke();
            g.strokeStyle = 'rgba(255,210,122,0.6)'; g.beginPath(); for (let i = 0; i <= 400; i++) { const t = (i / 400) * 4 * Math.PI; const y = Math.sin(t) >= 0 ? 0.75 : -0.75; i ? g.lineTo(X(t), Y(y)) : g.moveTo(X(t), Y(y)); } g.stroke();
            g.strokeStyle = '#7fd1ff'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 400; i++) { const t = (i / 400) * 4 * Math.PI; let y = 0; for (let k = 1; k <= v; k += 2) y += (4 * 0.75 / Math.PI) * Math.sin(k * t) / k; i ? g.lineTo(X(t), Y(y)) : g.moveTo(X(t), Y(y)); } g.stroke();
            g.fillStyle = '#fff4e0'; g.font = FONT; g.fillText(`d = 1 · 4d/π = ${(4 / Math.PI).toFixed(3)}`, 14, 16);
          },
          check: { question: L('مرحِّلٌ سعته $d = 2$. ما سعة التوافقية الأولى لموجته؟', 'A relay with amplitude $d = 2$. What is the amplitude of the first harmonic of its wave?'), value: () => 8 / Math.PI, tol: { rel: 0.01 }, unit: '', hints: () => ['$b_1 = 4d/\\pi$.'], solution: () => '$4 \\times 2/\\pi = 2.546$.' },
        }),
        fly({
          say: L(tx`المرحِّل مكان المتحكم: $d = 1$، والمرجع صفر. أقلِع وانتظر حتى تستقر الدورة.`, tx`The relay in place of the controller: $d = 1$, and the setpoint is zero. Take off and wait until the cycle settles.`),
          objective: L('سجّل الدورة الحدّية، ثم اقرأ سعتها ودورها.', 'Record the limit cycle, then read its amplitude and period.'),
          setup: () => ({ cfg: relayCfg(1), scene: procScene(-0.4, 0.4), panels: ['height', 'thrust'], showMeasured: false }),
          check: (run) => ({ ok: true, msg: L(tx`استقرت الدورة، والمرحِّل يقلب إشارة التحكم بين $u = -1$ و$u = +1$.`, tx`The cycle has settled, and the relay flips the control signal between $u = -1$ and $u = +1$.`) }), deliver: false,
        }),
        numeric({
          question: L(tx`ما سعة الاهتزاز $a$ (نصف المسافة بين القمة والقاع بعد 15 s)؟`, tx`What is the oscillation amplitude $a$ (half the distance between peak and trough after 15 s)?`),
          value: (ctx) => relayOf(ctx.lastRun).a, tol: { rel: 0.05 }, unit: '', digits: 3,
          hints: () => [L('اقرأ قمةً وقاعًا متتاليين، واقسم الفرق على 2.', 'Read a peak and the trough after it, and divide the difference by 2.')],
          solution: (ctx, v) => tx`$a \approx ${v.toFixed(3)}$.`,
        }),
        numeric({
          question: L(tx`وما دور الدورة؟`, tx`And what is the period of the cycle?`),
          value: (ctx) => relayOf(ctx.lastRun).P, tol: { rel: 0.04 }, unit: 's', digits: 2,
          hints: () => [L('الزمن بين قمّتين متتاليتين، أو بين انقلابين متتاليين للمرحِّل إلى الأعلى.', 'The time between two successive peaks, or between two successive upward flips of the relay.')],
          solution: (ctx, v) => L(tx`الدور ${v.toFixed(2)} s، والدور الحرج المحسوب $3.63\,\mathrm{s}$.`, tx`The period is ${v.toFixed(2)} s, and the calculated ultimate period is $3.63\,\mathrm{s}$.`),
        }),
        numeric({
          question: L(tx`قدّر الكسب الحرج $K_u \approx \frac{4d}{\pi a}$.`, tx`Estimate the ultimate gain $K_u \approx \frac{4d}{\pi a}$.`),
          value: (ctx) => relayOf(ctx.lastRun).Ku, tol: { rel: 0.04 }, unit: '', digits: 2,
          hints: (ctx) => [L(tx`$d = 1$ و$a = ${relayOf(ctx.lastRun).a.toFixed(3)}$.`, tx`$d = 1$ and $a = ${relayOf(ctx.lastRun).a.toFixed(3)}$.`)],
          solution: (ctx, v) => L(tx`$\frac{4}{\pi \times ${relayOf(ctx.lastRun).a.toFixed(3)}} = ${v.toFixed(2)}$، والكسب الحرج الحقيقي 8.`, tx`$\frac{4}{\pi \times ${relayOf(ctx.lastRun).a.toFixed(3)}} = ${v.toFixed(2)}$, and the true ultimate gain is 8.`),
        }),
        choice({
          question: (ctx) => L(tx`قدّرتَ $K_u \approx ${relayOf(ctx.lastRun ?? flyNow(relayCfg(1))).Ku.toFixed(2)}$، والحقيقي 8. لماذا جاء التقدير دونه؟`, tx`You estimated $K_u \approx ${relayOf(ctx.lastRun ?? flyNow(relayCfg(1))).Ku.toFixed(2)}$, and the true value is 8. Why did the estimate come out below it?`),
          options: [{ id: 'harm', text: L('المخرج ليس جيبًا خالصًا: التوافقيات تزيد القمة قليلًا، وتأخر أخذ العيّنات يُبطئ الانقلاب', 'The output is not a pure sine: the harmonics raise the peak slightly, and the sampling delay makes the flip late') }, { id: 'noise', text: L('ضجيج القياس', 'Measurement noise') }, { id: 'wrong', text: L('الصيغة خاطئة، والصحيحة $\\pi a/(4d)$', 'The formula is wrong; the correct one is $\\pi a/(4d)$') }],
          answer: 'harm',
          feedback: (ctx, id) => { const fine = relayStats(flyNow({ ...relayCfg(1), ctrl: { ...relayCfg(1).ctrl, h: 0.001 }, physicsDt: 0.0005 }).log, 1, 15); return id === 'harm' ? L(tx`نعم. الدالة الواصفة تُغفل التوافقيات، وهي تزيد سعة المخرج بضعة في المئة. ومتحكمٌ يأخذ العيّنات كل $1\,\mathrm{ms}$ يقدّر ${fine.Ku.toFixed(2)} (ودوره ${fine.P.toFixed(2)} s)، ومتحكم اللعبة بـ $10\,\mathrm{ms}$ يقدّر ${relayOf(flyNow(relayCfg(1))).Ku.toFixed(2)}: ينقلب المرحِّل متأخرًا نصف عيّنة في المتوسط. والخطأ نحو 3 %، وهو مقبول في الضبط.`, tx`Yes. The describing function ignores the harmonics, and they raise the output amplitude by a few per cent. A controller sampling every $1\,\mathrm{ms}$ estimates ${fine.Ku.toFixed(2)} (with period ${fine.P.toFixed(2)} s), and the game’s controller at $10\,\mathrm{ms}$ estimates ${relayOf(flyNow(relayCfg(1))).Ku.toFixed(2)}: the relay flips half a sample late on average. The error is about 3 %, which is acceptable for tuning.`) : id === 'noise' ? L('لا ضجيج في هذه الطيرة. انظر إلى شكل المخرج ومتى ينقلب المرحِّل.', 'There is no noise in this flight. Look at the shape of the output and at when the relay flips.') : L(tx`$\frac{\pi a}{4d}$ هو $|G(i\omega_u)|$، ومقلوبه الكسب الحرج.`, tx`$\frac{\pi a}{4d}$ is $|G(i\omega_u)|$, and its reciprocal is the ultimate gain.`); },
        }),
        predict({
          id: 're-d2', askBefore: true,
          say: L(tx`أعِد التجربة بمرحِّلٍ سعته $d = 2$.`, tx`Repeat the experiment with a relay of amplitude $d = 2$.`),
          setup: () => ({ cfg: relayCfg(2), scene: procScene(-0.6, 0.6), panels: ['height', 'thrust'], showMeasured: false }),
          question: L('ماذا يتغير؟', 'What changes?'),
          options: [{ id: 'amp', text: L('تتضاعف السعة ويبقى الدور', 'The amplitude doubles and the period stays') }, { id: 'per', text: L('يتضاعف الدور وتبقى السعة', 'The period doubles and the amplitude stays') }, { id: 'both', text: L('يتضاعفان معًا', 'Both double') }],
          outcome: (run) => { const a = relayOf(run), b = relayOf(flyNow(relayCfg(1))); const ra = a.a / b.a, rp = a.P / b.P; return Math.abs(ra - 2) < 0.15 && Math.abs(rp - 1) < 0.05 ? 'amp' : Math.abs(rp - 2) < 0.15 && Math.abs(ra - 1) < 0.1 ? 'per' : 'both'; },
          reveal: (ctx, run) => { const a = relayOf(run), b = relayOf(flyNow(relayCfg(1))); return L(tx`السعة ${a.a.toFixed(3)} بدل ${b.a.toFixed(3)}، والدور ${a.P.toFixed(2)} s بدل ${b.P.toFixed(2)} s. العملية خطية، فالسعة تتناسب مع $d$، والتردد تحدده الأحواض وحدها. ولهذا تُضبط السعة في المصنع بتغيير $d$.`, tx`Amplitude ${a.a.toFixed(3)} instead of ${b.a.toFixed(3)}, and period ${a.P.toFixed(2)} s instead of ${b.P.toFixed(2)} s. The process is linear, so the amplitude is proportional to $d$, and the frequency is set by the tanks alone. That is why the amplitude is set in the plant by changing $d$.`); },
        }),
      ],
    },
    {
      id: 're-hyst', title: L('هامش التبديل', 'Switching margin'),
      explain: {
        show: (c, s) => L(tx`القياس $y_m = ${(s.ym ?? 0).toFixed(3)}$، والمرحِّل $u = ${(s.u ?? 0).toFixed(2)}$.`, tx`The measurement is $y_m = ${(s.ym ?? 0).toFixed(3)}$, and the relay $u = ${(s.u ?? 0).toFixed(2)}$.`),
        derive: HYST_LESSON,
      },
      vars: (rng) => ({ K: rng.pick([0.5, 1, 1.5, 2]), T: rng.pick([1, 1.5, 2, 3]), n: rng.pick([3, 4]), d: rng.pick([0.5, 1, 2]) }),
      beats: [
        lesson(L('في المصنع لا يخلو قياسٌ من ضجيج. وهذا ما يصنعه الضجيج بالمرحِّل، وعلاجه.', 'In a plant no measurement is free of noise. This is what noise does to the relay, and how to cure it.'), HYST_LESSON),
        predict({
          id: 're-eps', askBefore: true,
          say: L(tx`بلا ضجيج، والمرحِّل $d = 1$، وهامش التبديل $\varepsilon = 0.05$.`, tx`No noise, the relay has $d = 1$, and the switching margin is $\varepsilon = 0.05$.`),
          setup: () => ({ cfg: relayCfg(1, 0.05), scene: procScene(-0.4, 0.4), panels: ['height', 'thrust'], showMeasured: false }),
          question: L(tx`كيف يكون دور الدورة موازنةً بالمرحِّل بلا هامش ($3.70\,\mathrm{s}$)؟`, tx`How does the period of the cycle compare with the relay without a margin ($3.70\,\mathrm{s}$)?`),
          options: [{ id: 'longer', text: L('أطول', 'Longer') }, { id: 'same', text: L('كما هو', 'The same') }, { id: 'shorter', text: L('أقصر', 'Shorter') }],
          outcome: (run) => { const p = relayOf(run).P, p0 = relayOf(flyNow(relayCfg(1))).P; return p > p0 * 1.03 ? 'longer' : p < p0 * 0.97 ? 'shorter' : 'same'; },
          reveal: (ctx, run) => { const s = relayOf(run), s0 = relayOf(flyNow(relayCfg(1))); return L(tx`الدور ${s.P.toFixed(2)} s بدل ${s0.P.toFixed(2)} s، والسعة ${s.a.toFixed(3)} بدل ${s0.a.toFixed(3)}، و$\frac{4d}{\pi a} = ${s.Ku.toFixed(2)}$ بدل ${s0.Ku.toFixed(2)}. التبديل المتأخر يحتاج من الأحواض تأخرًا أقل، فتهتز بترددٍ أدنى.`, tx`Period ${s.P.toFixed(2)} s instead of ${s0.P.toFixed(2)} s, amplitude ${s.a.toFixed(3)} instead of ${s0.a.toFixed(3)}, and $\frac{4d}{\pi a} = ${s.Ku.toFixed(2)}$ instead of ${s0.Ku.toFixed(2)}. The late switching needs less lag from the tanks, so they oscillate at a lower frequency.`); },
        }),
        numeric({
          question: L(tx`من هذه الطيرة: كم ينقص تأخر طور الأحواض عن $180^\circ$؟ أي $\arcsin(\varepsilon/a)$ بالدرجات.`, tx`From this flight: by how much does the tanks’ phase lag fall short of $180^\circ$? That is, $\arcsin(\varepsilon/a)$ in degrees.`),
          value: (ctx) => deg(Math.asin(0.05 / relayOf(ctx.lastRun).a)), tol: { rel: 0.05 }, unit: '°', digits: 1,
          hints: (ctx) => [L(tx`$a = ${relayOf(ctx.lastRun).a.toFixed(3)}$ و$\varepsilon = 0.05$.`, tx`$a = ${relayOf(ctx.lastRun).a.toFixed(3)}$ and $\varepsilon = 0.05$.`)],
          solution: (ctx, v) => L(tx`$\arcsin\frac{0.05}{${relayOf(ctx.lastRun).a.toFixed(3)}} = ${v.toFixed(1)}^\circ$: قاست التجربة نقطة الاستجابة الترددية التي طورها $-${(180 - v).toFixed(1)}^\circ$، لا $-180^\circ$.`, tx`$\arcsin\frac{0.05}{${relayOf(ctx.lastRun).a.toFixed(3)}} = ${v.toFixed(1)}^\circ$: the experiment measured the point of the frequency response whose phase is $-${(180 - v).toFixed(1)}^\circ$, not $-180^\circ$.`),
        }),
        fly({
          say: L(tx`عاد الضجيج ($\sigma = 0.01$). اختر سعة المرحِّل $d$ وهامش التبديل $\varepsilon$: تبديلٌ نظيف، واهتزازٌ لا يجاوز 0.45، ودورٌ قريب من $T_u$.`, tx`The noise is back ($\sigma = 0.01$). Choose the relay amplitude $d$ and the switching margin $\varepsilon$: clean switching, an oscillation no larger than 0.45, and a period close to $T_u$.`),
          objective: L(tx`انقلابان في كل دورة · المستوى في $\pm 0.45$ · الدور في حدود 8 % من $T_u = 3.63\,\mathrm{s}$.`, tx`Two flips per period · level within $\pm 0.45$ · period within 8 % of $T_u = 3.63\,\mathrm{s}$.`),
          setup: () => ({ cfg: relayCfg(1, 0, { noise: 0.01 }), scene: procScene(-0.6, 0.6, { arches: [{ t0: 0, t1: 30, y: 0.45 }], floors: [{ t0: 0, t1: 30, y: -0.45 }] }), params: [{ id: 'relayD', min: 0.2, max: 3, step: 0.2 }, { id: 'relayHyst', min: 0, max: 0.1, step: 0.01 }], panels: ['height', 'thrust'], showMeasured: true }),
          check: (run) => hystCheck(run), record: 'control', deliver: false,
        }),
        numeric({
          record: 'transfer',
          say: (ctx) => L(tx`حالة جديدة: $${ctx.vars.n}$ أحواض متتالية، كسبها الساكن $K = ${ctx.vars.K}$، وثابت كل حوض $T = ${ctx.vars.T}\,\mathrm{s}$. ستُجرى عليها تجربة المرحِّل بسعة $d = ${ctx.vars.d}$ وبلا هامش.`, tx`A new case: $${ctx.vars.n}$ tanks in a row, with static gain $K = ${ctx.vars.K}$, and each tank with time constant $T = ${ctx.vars.T}\,\mathrm{s}$. A relay experiment will be run on them with amplitude $d = ${ctx.vars.d}$ and no margin.`),
          question: L(tx`تنبّأ بسعة الاهتزاز $a$.`, tx`Predict the oscillation amplitude $a$.`),
          value: (ctx) => relayOf(flyNow(relayCfg(ctx.vars.d, 0, { params: { K: ctx.vars.K, T: ctx.vars.T, n: ctx.vars.n }, duration: Math.ceil(15 + 6 * ultimateOf(ctx.vars).Tu) }))).a,
          tol: { rel: 0.07 }, unit: '', digits: 3, tolText: L('يُقابَل جوابك بتجربةٍ في المحاكي، وحدّ السماح ±7 %، فالدالة الواصفة تقريب.', 'Your answer is compared with an experiment in the simulator; the tolerance is ±7 %, because the describing function is an approximation.'),
          hints: (ctx) => [L(tx`$K_u = \dfrac{1}{K\cos^n(\pi/n)}$، و$\cos 60^\circ = 0.5$، و$\cos 45^\circ = 0.707$.`, tx`$K_u = \dfrac{1}{K\cos^n(\pi/n)}$, $\cos 60^\circ = 0.5$, and $\cos 45^\circ = 0.707$.`), tx`$a \approx \dfrac{4d}{\pi K_u}$.`],
          solution: (ctx, v) => { const u = ultimateOf(ctx.vars); return L(tx`$K_u = ${u.Ku.toFixed(3)}$، فـ $a \approx \frac{4 \times ${ctx.vars.d}}{\pi \times ${u.Ku.toFixed(3)}} = ${((4 * ctx.vars.d) / (Math.PI * u.Ku)).toFixed(3)}$. وقاس المحاكي ${v.toFixed(3)}، بدورٍ يقارب $T_u = ${u.Tu.toFixed(2)}\,\mathrm{s}$.`, tx`$K_u = ${u.Ku.toFixed(3)}$, so $a \approx \frac{4 \times ${ctx.vars.d}}{\pi \times ${u.Ku.toFixed(3)}} = ${((4 * ctx.vars.d) / (Math.PI * u.Ku)).toFixed(3)}$. The simulator measured ${v.toFixed(3)}, with a period close to $T_u = ${u.Tu.toFixed(2)}\,\mathrm{s}$.`); },
        }),
        fly({
          say: L('شاهِد التجربة التي قابلنا بها جوابك.', 'Watch the experiment we compared your answer with.'),
          objective: L('شغّل التجربة.', 'Run the experiment.'),
          setup: (ctx) => { const u = ultimateOf(ctx.vars); const amp = (4 * ctx.vars.d) / (Math.PI * u.Ku); return { cfg: relayCfg(ctx.vars.d, 0, { params: { K: ctx.vars.K, T: ctx.vars.T, n: ctx.vars.n }, duration: Math.ceil(15 + 6 * u.Tu) }), scene: procScene(-2 * amp, 2 * amp), panels: ['height', 'thrust'], showMeasured: false }; },
          check: (run, ctx) => { const s = relayOf(run), u = ultimateOf(ctx.vars); return { ok: true, msg: L(tx`السعة ${s.a.toFixed(3)} والدور ${s.P.toFixed(2)} s. والحساب: $\frac{4d}{\pi K_u} = ${((4 * ctx.vars.d) / (Math.PI * u.Ku)).toFixed(3)}$ و$T_u = ${u.Tu.toFixed(2)}\,\mathrm{s}$.`, tx`Amplitude ${s.a.toFixed(3)} and period ${s.P.toFixed(2)} s. The calculation: $\frac{4d}{\pi K_u} = ${((4 * ctx.vars.d) / (Math.PI * u.Ku)).toFixed(3)}$ and $T_u = ${u.Tu.toFixed(2)}\,\mathrm{s}$.`) }; },
          deliver: false,
        }),
      ],
    },
  ],
};

// Flight configurations and checks, exported so that tests/book-pid.test.mjs reproduces every number.
export const BOOK_PID_LAB = {
  tanks, PAR311, MANUAL, MANUAL_STD, MANUAL_PAR, manualCfg, manualCheck, openCfg, VIB, filterCfg, rippleOf, loadIAE, filterCheck, RIP_MAX, IAE_MAX,
  weightCfg, jumpAt, loadDip, weightCheck, transferFilterCfg, transferKickCfg,
  stepCfg, EIGHT, SIZE, sizeCfg, sizeMutate, sizeCheck,
  TANKS, ultCfg, swing, relayCfg, hystCheck, KU_SAMPLED,
};

export const BOOK_PID = [FORMS, AREAS, RELAY];
