// Chapters 9–12: The field engineer, The stability boundary, The storm spectrum, The chief engineer.
// Model identification and a documented tuning rule, transfer functions and poles, frequency
// response and margins, cascade / gain scheduling / bumpless transfer. Every answer is computed from
// the simulation or from the same linear model the Lab plots.
// Each new tool (Laplace, transfer function, poles, frequency response, S and T, margins) is built
// up in a short lesson beat from derivatives and integrals before a question uses it.

import { h, clear, fmt, setRich } from '../../ui/dom.js';
import { fly, predict, choice, numeric, bridge, info, continueBtn } from '../../ui/beats.js';
import { drone, scene, M, flyNow, fmtN, sgnN } from './common.js';
import { fitFOPDT, simcPI, continuousPoles, criticalKp, droneRouthKp, bode, margins } from '../../sim/analysis.js';
import { drawBode, drawPoles } from '../../ui/plots.js';
import { PAL } from '../../ui/world.js';
import { L } from '../../i18n.js';

const G = 9.81;
const DRONE_P = { m: 1, b: 1.2, tau: 0.08, g: G };
const R = String.raw;
// A lesson: the keeper's line plus paragraphs of rich text ($…$, $$…$$, **…**).
const lesson = (say, paras) => info({ say, body: () => paras.map((p) => h('p.lesson', { rich: p })) });

// ---- chapter 9: the heated medicine case -------------------------------------------------------
// Equilibrium with heater power u: T2 = Ta + u·R2a, T1 = T2 + u·R12.
const CASE = { C1: 20, C2: 60, R12: 0.4, R2a: 0.5, Ta: -6, uMin: 0, uMax: 60 };
function eqT(p, u) { const T2 = p.Ta + u * p.R2a; return { T2, T1: T2 + u * p.R12 }; }
function stepTestCfg(p = CASE, { u0 = 30, du = 10, noise = 0.05, seed = 3 } = {}) {
  const e = eqT(p, u0);
  return { plant: 'thermal', params: { ...p }, ctrl: { mode: 'manual', hoverBias: u0, manualDelta: 0, h: 0.5, Kp: 0, Ki: 0, Kd: 0 }, target: { r0: e.T2 }, init: { y: e.T2, T1: e.T1 }, duration: 480, physicsDt: 0.05, fineDt: 0.5, sensor: { noise }, seed, schedule: [{ t: 60, path: 'ctrl.manualDelta', value: du, label: L(`المدفأة من ${u0} إلى ${u0 + du} W`, `heater ${u0} → ${u0 + du} W`) }], meta: { du } };
}
const fitOf = (run) => fitFOPDT(run.log, { tStep: 60, du: run.cfg.meta?.du ?? 10, key: 'ym', window: 40 });
const thermalScene = (o = {}) => scene({ time: 'night', band: { half: 0.3 }, yMin: 2, yMax: 18, ...o });
const THERMAL_PARAMS = [{ id: 'Kp', unit: 'W/K', min: 0, max: 30, step: 0.1, label: L('الكسب التناسبي للمدفأة', 'Heater proportional gain') }, { id: 'Ki', unit: 'W/(K·s)', min: 0, max: 0.6, step: 0.005, fine: 0.001, label: L('الكسب التكاملي للمدفأة', 'Heater integral gain') }];
function freshNight(p = CASE, { Ta = -14, Kp = 2, Ki = 0.01 } = {}) {
  const pp = { ...p, Ta }; const r0 = 4; const u = (r0 - Ta) / pp.R2a; const T1 = r0 + u * pp.R12;
  return { plant: 'thermal', params: pp, ctrl: { Kp, Ki, Kd: 0, h: 0.5, aw: 'conditional', hoverBias: 0 }, target: { r0, steps: [{ t: 30, r: 7 }] }, init: { y: r0, T1, I: u }, duration: 600, physicsDt: 0.05, fineDt: 0.5, sensor: { noise: 0.05 }, seed: 8, disturbances: [{ type: 'load', t0: 400, t1: 520, F: 10 }] };
}
function nightCheck(run) {
  const os = M.overshoot(run.log, 4, 7, 30);
  const pre = run.log.filter((p) => p.t < 400);
  const st = M.settling(pre, 7, 0.3, { t0: 30, window: 40 });
  const dip = 7 - M.trough(run.log, { t0: 400 }).y;
  const fails = [];
  if (os > 15) fails.push(L(`التجاوز ${fmtN(os, 1)} % (والحد 15 %)`, `Overshoot ${fmtN(os, 1)} % (limit 15 %)`));
  if (!st.settled || st.t - 30 > 250) fails.push(st.settled ? L(`استقر بعد ${(st.t - 30).toFixed(0)} s من الخطوة (والحد 250 s)`, `Settled ${(st.t - 30).toFixed(0)} s after the step (limit 250 s)`) : L('لم يستقر داخل ±0.3 K قبل أن يُفتح الباب', 'Did not settle within ±0.3 K before the door opened'));
  if (dip > 1.2) fails.push(L(`برّد فتحُ الباب الصندوقَ ${fmtN(dip, 2)} K (والحد 1.2 K)`, `Opening the door cooled the case by ${fmtN(dip, 2)} K (limit 1.2 K)`));
  return { ok: !fails.length, msg: fails.length ? fails.join(L('؛ ', '. ')) + '.' : L(`التجاوز ${fmtN(os, 1)} %، واستقر بعد ${(st.t - 30).toFixed(0)} s من الخطوة، وهبط عند فتح الباب ${fmtN(dip, 2)} K.`, `Overshoot ${fmtN(os, 1)} %, settled ${(st.t - 30).toFixed(0)} s after the step, and dropped ${fmtN(dip, 2)} K when the door opened.`) };
}

// ---- chapter 10 helpers -------------------------------------------------------------------------
function poleStats(cfg) {
  const ps = continuousPoles('drone', { ...DRONE_P, ...cfg.params }, cfg.ctrl, cfg.actuator?.delay || 0);
  const slow = Math.max(...ps.map((p) => p[0]));
  const cx = ps.filter((p) => Math.abs(p[1]) > 1e-6);
  const zeta = cx.length ? Math.min(...cx.map((p) => -p[0] / Math.hypot(p[0], p[1]))) : 1;
  return { ps, slow, zeta };
}
// A small nudge from hover keeps the motor inside its limits, so growth or decay is the linear loop's.
const nudgeCfg = (Kp, h = 0.01, o = {}) => drone({ ctrl: { Kp, Ki: 0, Kd: 0, h }, target: { r0: 2.1 }, init: { y: 2, Fmatch: true }, duration: 20, params: o.params || {} });
function swingTrend(run) {
  const amp = (t0, t1) => { const w = run.log.filter((p) => p.t >= t0 && p.t <= t1); return (Math.max(...w.map((p) => p.y)) - Math.min(...w.map((p) => p.y))) / 2; };
  const a1 = amp(2, 6), a2 = amp(16, 20);
  return { a1, a2, grows: a2 > a1 * 1.05 };
}
const poleTex = (p) => `${p[0].toFixed(2)}${Math.abs(p[1]) > 1e-6 ? ` ${p[1] > 0 ? '+' : '-'} ${Math.abs(p[1]).toFixed(2)}i` : ''}`;

// Live analysis panel under a flight: redraws when a parameter changes.
function livePoles(api) {
  const cv = h('canvas.plot.square', { role: 'img', 'aria-label': L('أقطاب الحلقة المغلقة للكسوب الحالية', 'Closed-loop poles for the current gains') });
  const txt = h('p.small');
  const draw = () => {
    const cfg = api.fv.currentCfg(); const st = poleStats(cfg);
    drawPoles(cv, [{ poles: st.ps, label: '1 + C(s)G(s) = 0', color: st.slow < 0 ? PAL.ok : PAL.danger }]);
    setRich(txt, L(`الجزء الحقيقي لأبطأ قطب $${st.slow.toFixed(2)}\\,\\mathrm{s^{-1}}$ · أصغر نسبة تخميد $\\zeta = ${st.zeta.toFixed(2)}$. الأقطاب: $${st.ps.map(poleTex).join(',\\;\\; ')}$.`, `Real part of the slowest pole $${st.slow.toFixed(2)}\\,\\mathrm{s^{-1}}$ · smallest damping ratio $\\zeta = ${st.zeta.toFixed(2)}$. Poles: $${st.ps.map(poleTex).join(',\\;\\; ')}$.`));
  };
  const off = api.fv.on('param', () => requestAnimationFrame(draw));
  api.cleanup(off);
  requestAnimationFrame(draw);
  return h('div.live-analysis', {}, cv, txt);
}
function liveBode(api, { key = 'magYd', label = '|G_F S|', f = null } = {}) {
  const cv = h('canvas.plot', { role: 'img', 'aria-label': L('الاستجابة الترددية للكسوب الحالية', 'Frequency response for the current gains') });
  const txt = h('p.small');
  const draw = () => {
    const cfg = api.fv.currentCfg();
    const pts = bode('drone', { ...DRONE_P, ...cfg.params }, cfg.ctrl, { wMin: 0.1, wMax: 100, n: 240 });
    const mg = margins('drone', { ...DRONE_P, ...cfg.params }, cfg.ctrl);
    const fg = typeof f === 'function' ? f() : f;
    drawBode(cv, pts, { series: [{ key, label, color: PAL.D }, { key: 'magL', label: '|L|', color: PAL.P, dash: [5, 3] }], markers: [...(fg ? [{ w: 2 * Math.PI * fg, label: `f = ${fg} Hz`, color: PAL.target }] : []), { w: mg.wc, label: 'ωc', color: PAL.ok, row: 1 }] });
    const pm = mg.pm != null ? `$\\varphi_m = ${mg.pm.toFixed(1)}^\\circ$` : L('غير معرَّف', 'not defined');
    setRich(txt, L(`هامش الطور ${pm} عند $\\omega_c = ${mg.wc ? mg.wc.toFixed(2) : '\\text{—}'}\\,\\mathrm{rad/s}$ · هامش الكسب $A_m = ${mg.gm ? mg.gm.toFixed(2) : '\\infty'}$ · الحساسية القصوى $M_s = ${mg.Ms.toFixed(2)}$.`, `Phase margin ${pm} at $\\omega_c = ${mg.wc ? mg.wc.toFixed(2) : '\\text{—}'}\\,\\mathrm{rad/s}$ · gain margin $A_m = ${mg.gm ? mg.gm.toFixed(2) : '\\infty'}$ · maximum sensitivity $M_s = ${mg.Ms.toFixed(2)}$.`));
  };
  const off = api.fv.on('param', () => requestAnimationFrame(draw));
  const off2 = api.fv.on('done', () => requestAnimationFrame(draw));
  api.cleanup(off); api.cleanup(off2);
  requestAnimationFrame(draw);
  return h('div.live-analysis', {}, cv, txt);
}

// ---- chapter 11 helpers -------------------------------------------------------------------------
const sineMutate = (c) => { const f = c.meta?.f ?? 0.3; c.disturbances = [{ type: 'sine', A: c.meta?.A ?? 2, f, label: L(`عاصفة ${f} Hz`, `${f} Hz storm`) }]; c.duration = Math.max(20, Math.ceil(8 / f + 6)); };
const stormCfg = (f = 0.3, ctrl = { Kp: 8, Ki: 2, Kd: 3 }, o = {}) => { const c = drone({ ctrl, target: { r0: 2 }, init: { y: 2, Fmatch: true }, duration: 24, sensor: o.noise ? { noise: o.noise } : {}, seed: o.seed ?? 4, meta: { f, A: 2 } }); sineMutate(c); return c; };
const ampOf = (run) => { const f = run.cfg.meta.f; return M.sineAmplitude(run.log, f, Math.max(8, 3 / f)); };

// ---- chapter 12 helpers -------------------------------------------------------------------------
const climbCfg = (o = {}) => drone({ ctrl: { Kp: 4, Kd: 2.5, Ki: 0.5, structure: 'pid', KpO: 2, vMax: 2.5, KpV: 6, KiV: 6, ...(o.ctrl || {}) }, params: { payload: 0.3 }, target: { r0: 6 }, duration: 10 });
const scheduleRuns = (cfg) => [0, 0.4, 0.8].map((mp) => { const c = JSON.parse(JSON.stringify(cfg)); c.params = { ...c.params, payload: mp }; c.ctrl = { ...c.ctrl, mEstimate: 1 + mp, mNominal: 1, ff: mp * G }; return { mp, run: flyNow(c) }; });
const handoverCfg = (o = {}) => drone({ ctrl: { Kp: 6, Kd: 3, Ki: 2, mode: 'manual', manualDelta: 0.3 * G, bumpless: false, ...(o.ctrl || {}) }, params: { payload: 0.3 }, target: { r0: 1.5 }, init: { y: 1.5, Fmatch: true }, duration: 8, schedule: [{ t: 3, path: 'ctrl.mode', value: 'auto', label: L('يتسلّم الطيار الآلي', 'autopilot takes over') }] });
// The four architectures compared on a spec; returns which pass (computed).
const ARCHS = [
  { id: 'p', text: L('P وحده: $K_p = 6$', 'P only: $K_p = 6$'), ctrl: { Kp: 6, Kd: 0, Ki: 0 } },
  { id: 'pd', text: 'PD: $K_p = 6,\\ K_d = 3$', ctrl: { Kp: 6, Kd: 3, Ki: 0 } },
  { id: 'pid', text: 'PID: $K_p = 6,\\ K_i = 2,\\ K_d = 3$', ctrl: { Kp: 6, Kd: 3, Ki: 2 } },
  { id: 'casc', text: L('تتالٍ: $K_{po} = 2,\\ K_{pv} = 6,\\ K_{iv} = 6$', 'Cascade: $K_{po} = 2,\\ K_{pv} = 6,\\ K_{iv} = 6$'), ctrl: { structure: 'cascade', KpO: 2, vMax: 2.5, KpV: 6, KiV: 6 } },
];
function archSpec(kind) {
  const load = kind === 'windy' ? [{ type: 'load', t0: 4, F: 1.5 }] : [];
  return { cfg: (ctrl) => drone({ ctrl, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 10, disturbances: load }), test: (run) => M.overshoot(run.log, 2, 2.5) <= 10 && Math.abs(M.finalError(run.log, 1)) <= 0.03 && M.hold(run.log, 2.5, 0.05, 1, 4).ok };
}
const simplestPassing = (kind) => { const sp = archSpec(kind); return ARCHS.find((a) => sp.test(flyNow(sp.cfg(a.ctrl))))?.id ?? 'none'; };

// ---- shared lesson text -------------------------------------------------------------------------
const FOPDT_LESSON = [
  L(R`**نموذج الرتبة الأولى مع زمن ميت** (first-order plus dead time, FOPDT) يصف العملية بثلاثة أعداد: **الكسب الساكن** $K$، و**الثابت الزمني** $T$، و**الزمن الميت** $L$:`, R`The **first-order plus dead time** (FOPDT) model describes the process with three numbers: the **static gain** $K$, the **time constant** $T$, and the **dead time** $L$:`),
  R`$$T\,\dot y(t) + y(t) = K\,u(t - L)$$`,
  L(R`و$y$ و$u$ هنا انحرافان عن قيمتيهما قبل الخطوة. فالمخرج يتبع الدخل تبعيةَ منظومة من الرتبة الأولى، إلا أنه لا يرى الدخل إلا بعد $L$ ثانية. فإذا قفز الدخل $\Delta u$ عند $t = 0$:`, R`Here $y$ and $u$ are deviations from their values before the step. The output follows the input like a first-order system, except that it sees the input only $L$ seconds later. So if the input jumps by $\Delta u$ at $t = 0$:`),
  R`$$y(t) = K\,\Delta u\left(1 - e^{-(t - L)/T}\right),\qquad t \ge L$$`,
  L(R`تحقّق منه بالاشتقاق: $\dot y = \frac{K\,\Delta u}{T}\,e^{-(t-L)/T}$، فيكون $T\dot y + y = K\,\Delta u$.`, R`Check it by differentiating: $\dot y = \frac{K\,\Delta u}{T}\,e^{-(t-L)/T}$, so $T\dot y + y = K\,\Delta u$.`),
  L(R`عند $t = L + T/3$ يبلغ الصعود $1 - e^{-1/3} = 0.283$ من تغيّره الكلي، وعند $t = L + T$ يبلغ $1 - e^{-1} = 0.632$. وبين اللحظتين ثلثا ثابت زمني، فإذا قرأتَ $t_{28}$ و$t_{63}$ من التسجيل (والزمن يُعدّ من لحظة الخطوة):`, R`At $t = L + T/3$ the rise reaches $1 - e^{-1/3} = 0.283$ of its total change, and at $t = L + T$ it reaches $1 - e^{-1} = 0.632$. The two moments are two thirds of a time constant apart, so if you read $t_{28}$ and $t_{63}$ from the recording (with time counted from the moment of the step):`),
  R`$$T = \tfrac{3}{2}\,(t_{63} - t_{28}),\qquad L = t_{63} - T$$`,
  L(R`هذه **طريقة النقطتين**، وتُنسب إلى Smith. ويعرض كتاب أستروم وهاغلوند طريقة المماس وطريقة 63 %، وكلها تتفق إن كانت العملية من هذا الشكل تمامًا، وتختلف إن لم تكن.`, R`This is the **two-point method**, credited to Smith. Åström and Hägglund’s book presents the tangent method and the 63 % method. They all agree if the process has exactly this form, and differ if it does not.`),
];

const SIMC_LESSON = [
  L(R`**قاعدة SIMC** وضعها Skogestad سنة 2003، وليست من كتاب أستروم وهاغلوند. تأخذ النموذج ($K$، $T$، $L$) وعددًا واحدًا تختاره أنت: الثابت الزمني الذي تريده للحلقة المغلقة $T_{cl}$ (ويكتبه Skogestad $\tau_c$):`, R`The **SIMC rule** was published by Skogestad in 2003; it is not from Åström and Hägglund’s book. It takes the model ($K$, $T$, $L$) and one number you choose: the time constant you want for the closed loop, $T_{cl}$ (Skogestad writes it $\tau_c$):`),
  R`$$K_c = \frac{T}{K\,(T_{cl} + L)},\quad T_i = \min\big(T,\ 4\,(T_{cl} + L)\big)$$`,
  L(R`$K_c$ كسب المتحكم و$T_i$ **زمن التكامل** في الصيغة القياسية $u = K_c\big(e + \frac{1}{T_i}\int e\,dt\big)$. انظر في الوحدات: $\frac{T}{T_{cl} + L}$ بلا وحدة، فوحدة $K_c$ مقلوب وحدة $K$، أي W/K. والمعنى: كلما كبر كسب العملية صغُر كسب المتحكم، وكلما طال الزمن الميت وجب الترفّق.`, R`$K_c$ is the controller gain and $T_i$ is the **integral time** in the standard form $u = K_c\big(e + \frac{1}{T_i}\int e\,dt\big)$. Look at the units: $\frac{T}{T_{cl} + L}$ has no unit, so the unit of $K_c$ is the inverse of the unit of $K$, that is W/K. The meaning: the larger the process gain, the smaller the controller gain, and the longer the dead time, the gentler you must be.`),
  L(R`ويوصي Skogestad بـ $T_{cl} = L$: ضبطٌ مشدود يبقى متينًا، فحساسيته القصوى $M_s$ قرب 1.6 إلى 1.7 (وستعرف $M_s$ في فصل «طيف العاصفة»).`, R`Skogestad recommends $T_{cl} = L$: a tight tune that stays robust, with maximum sensitivity $M_s$ around 1.6 to 1.7 (you will meet $M_s$ in the chapter “The storm spectrum”).`),
  L(R`**صلتها بالكتاب:** يعرض الكتاب «ضبط لامدا» (λ-tuning)، وفيه تُطلب حلقة مغلقة تتبع المرجع بعد الزمن الميت تبعيةَ منظومة من الرتبة الأولى ثابتها $\lambda T$. وإذا قُرِّب الزمن الميت في تلك الصيغة خرج متحكم PI كسبه $\frac{T}{K(\lambda T + L)}$ وزمن تكامله $T$، وهو كسب SIMC نفسه مع $T_{cl} = \lambda T$. وإنما زاد Skogestad حدًّا أعلى لزمن التكامل، لأن $T_i = T$ يُبطئ زوال اضطراب الحمل إذا طال $T$.`, R`**Its link to the book:** the book presents “lambda tuning” (λ-tuning), which asks for a closed loop that, after the dead time, follows the setpoint like a first-order system with time constant $\lambda T$. If the dead time in that formula is approximated, the result is a PI controller with gain $\frac{T}{K(\lambda T + L)}$ and integral time $T$, which is exactly the SIMC gain with $T_{cl} = \lambda T$. Skogestad only added an upper limit on the integral time, because $T_i = T$ makes a load disturbance die out slowly when $T$ is long.`),
  L(R`**صيغتان للمتحكم:** متحكم هذه اللعبة متوازٍ: $u = K_p\,e + K_i\int e\,dt$. فطابِق الحدّين: $K_p = K_c$ و$K_i = K_c/T_i$. ومن أخطاء الميدان الشائعة المكلفة أن يُكتب $T_i$ في خانة $K_i$.`, R`**Two controller forms:** this game’s controller is parallel: $u = K_p\,e + K_i\int e\,dt$. Match the two terms: $K_p = K_c$ and $K_i = K_c/T_i$. A common and costly field mistake is to type $T_i$ into the $K_i$ box.`),
];

const TF_LESSON = [
  L(R`معادلتا العوسق بعد أن يلغي دفعُ التحويم الجاذبيةَ: $y$ الارتفاع فوق نقطة التحويم، و$F$ الدفع الزائد على دفع التحويم، و$u$ الأمر:`, R`Kestrel’s two equations once the hover thrust cancels gravity: $y$ is the height above the hover point, $F$ the thrust above the hover thrust, and $u$ the command:`),
  R`$$m\ddot y + b\dot y = F,\qquad \tau\dot F + F = u$$`,
  L(R`**الخطوة الأولى: دخل أسّي.** جرّب $u = e^{st}$ و$s$ عدد ثابت. مشتقته $\dot u = s\,e^{st}$: صار الاشتقاق ضربًا في $s$. فابحث عن حلٍّ من الشكل نفسه: $F = A\,e^{st}$ و$y = G\,e^{st}$. عوِّض فتخرج معادلتان جبريتان:`, R`**Step one: an exponential input.** Try $u = e^{st}$ with $s$ a constant. Its derivative is $\dot u = s\,e^{st}$: differentiation has become multiplication by $s$. So look for a solution of the same form: $F = A\,e^{st}$ and $y = G\,e^{st}$. Substitute, and two algebraic equations come out:`),
  R`$$(\tau s + 1)\,A = 1,\qquad (ms^2 + bs)\,G = A$$`,
  L(R`ومنهما $G(s) = \dfrac{1}{(ms^2 + bs)(\tau s + 1)}$. هذه **دالة التحويل** (transfer function): العدد الذي تضرب به المنظومةُ الدخلَ الأسّي $e^{st}$.`, R`From them, $G(s) = \dfrac{1}{(ms^2 + bs)(\tau s + 1)}$. This is the **transfer function**: the number by which the system multiplies the exponential input $e^{st}$.`),
  L(R`**الخطوة الثانية: كل إشارة.** الإشارات الحقيقية ليست أسّية، و**تحويل لابلاس** (Laplace transform) يزنها بأسّيٍّ مضمحل ثم يجمعها بالتكامل: $Y(s) = \int_0^\infty e^{-st}\,y(t)\,dt$. وخاصيته التي نحتاجها تأتي من التكامل بالتجزئة:`, R`**Step two: any signal.** Real signals are not exponentials. The **Laplace transform** weights a signal by a decaying exponential and adds it up with an integral: $Y(s) = \int_0^\infty e^{-st}\,y(t)\,dt$. The property we need comes from integration by parts:`),
  R`$$\begin{aligned}\int_0^\infty e^{-st}\,\dot y\,dt &= \Big[e^{-st}\,y\Big]_0^\infty + s\int_0^\infty e^{-st}\,y\,dt\\ &= s\,Y(s) - y(0)\end{aligned}$$`,
  L(R`فإذا بدأت المنظومة من السكون صار الاشتقاق ضربًا في $s$ لكل إشارة، وصار $Y(s) = G(s)\,U(s)$. والتكامل قسمةٌ على $s$، والتأخر $L$ ضربٌ في $e^{-sL}$. وهذا كل ما في الأمر: **ضع $s$ مكان $\frac{d}{dt}$**.`, R`So if the system starts at rest, differentiation becomes multiplication by $s$ for every signal, and $Y(s) = G(s)\,U(s)$. Integration is division by $s$, and a delay $L$ is multiplication by $e^{-sL}$. That is all there is to it: **put $s$ in place of $\frac{d}{dt}$**.`),
];

const POLE_LESSON = [
  L(R`**الأقطاب** (poles) قيم $s$ التي يصير عندها مقام $G(s)$ صفرًا فتنفجر. وعندها تقبل المعادلة بلا دخل حلًّا $e^{pt}$، فالأقطاب أنماط المنظومة الذاتية، ويظهر كل نمط منها في كل استجابة. للعوسق: $s = 0$ (مكامل: الارتفاع يجمع السرعة)، و$s = -b/m = -1.2$، و$s = -1/\tau = -12.5$. والقطب السالب نمط يضمحل بثابت زمني $-1/p$، والموجب نمط ينمو بلا حد.`, R`The **poles** are the values of $s$ at which the denominator of $G(s)$ becomes zero, so it blows up. At those values the equation with no input has a solution $e^{pt}$, so the poles are the system’s own modes, and each mode appears in every response. For Kestrel: $s = 0$ (an integrator: height accumulates speed), $s = -b/m = -1.2$, and $s = -1/\tau = -12.5$. A negative pole is a mode that decays with time constant $-1/p$; a positive one is a mode that grows without bound.`),
  L(R`**الحلقة المغلقة.** مع متحكم $C(s)$ (هو $K_p$ للتناسبي، و$K_p + K_d s$ للتناسبي التفاضلي): $U = C\,(R - Y)$ و$Y = G\,U$، فـ $\dfrac{Y}{R} = \dfrac{CG}{1 + CG}$. وأقطاب الحلقة المغلقة جذور $1 + C(s)G(s) = 0$، أي جذور **كثيرة الحدود المميِّزة** (characteristic polynomial). ومع PD:`, R`**The closed loop.** With a controller $C(s)$ ($K_p$ for proportional, $K_p + K_d s$ for proportional-derivative): $U = C\,(R - Y)$ and $Y = G\,U$, so $\dfrac{Y}{R} = \dfrac{CG}{1 + CG}$. The closed-loop poles are the roots of $1 + C(s)G(s) = 0$, that is, the roots of the **characteristic polynomial**. With PD:`),
  R`$$m\tau s^3 + (m + b\tau)\,s^2 + (b + K_d)\,s + K_p = 0$$`,
  L(R`**جذور مركّبة.** قد تكون الجذور أعدادًا مركّبة $a + ib$، و$i^2 = -1$. وصيغة أويلر $e^{i\omega t} = \cos\omega t + i\sin\omega t$ (اشتقّ الطرفين تجد كليهما $i\omega$ مضروبًا في نفسه، وكلاهما 1 عند $t = 0$) تعطي لقطب $p = -\sigma + i\omega$:`, R`**Complex roots.** The roots can be complex numbers $a + ib$, with $i^2 = -1$. Euler’s formula $e^{i\omega t} = \cos\omega t + i\sin\omega t$ (differentiate both sides: each becomes $i\omega$ times itself, and both are 1 at $t = 0$) gives, for a pole $p = -\sigma + i\omega$:`),
  R`$$e^{pt} = e^{-\sigma t}\big(\cos\omega t + i\sin\omega t\big)$$`,
  L(R`والأقطاب المركّبة تأتي أزواجًا $-\sigma \pm i\omega$، ومجموع نمطيها حقيقي: $e^{-\sigma t}\cos(\omega t + \phi)$، أي اهتزاز بتردد $\omega$ داخل غلاف يضمحل. و**نسبة التخميد** $\zeta = \frac{\sigma}{\sqrt{\sigma^2 + \omega^2}}$ جيب تمام الزاوية بين القطب والمحور الحقيقي السالب. والمحور التخيلي حدّ الاستقرار: يساره اضمحلال، ويمينه نمو.`, R`Complex poles come in pairs $-\sigma \pm i\omega$, and the sum of their two modes is real: $e^{-\sigma t}\cos(\omega t + \phi)$, an oscillation at frequency $\omega$ inside a decaying envelope. The **damping ratio** $\zeta = \frac{\sigma}{\sqrt{\sigma^2 + \omega^2}}$ is the cosine of the angle between the pole and the negative real axis. The imaginary axis is the stability boundary: to its left, decay; to its right, growth.`),
];

const ROUTH_LESSON = [
  L(R`مع المتحكم التناسبي وحده تصير المعادلة المميزة $1 + K_p\,G(s) = 0$، أي $a_3 s^3 + a_2 s^2 + a_1 s + a_0 = 0$ مع:`, R`With a proportional controller alone, the characteristic equation becomes $1 + K_p\,G(s) = 0$, that is $a_3 s^3 + a_2 s^2 + a_1 s + a_0 = 0$ with:`),
  R`$$a_3 = m\tau,\quad a_2 = m + b\tau,\quad a_1 = b,\quad a_0 = K_p$$`,
  L(R`حدّ الاستقرار حين يقع قطبان على المحور التخيلي، $s = \pm i\omega$. عوِّض $s = i\omega$ واستعمل $i^2 = -1$:`, R`The stability boundary is where two poles lie on the imaginary axis, $s = \pm i\omega$. Substitute $s = i\omega$ and use $i^2 = -1$:`),
  R`$$(a_0 - a_2\,\omega^2) + i\,\omega\,(a_1 - a_3\,\omega^2) = 0$$`,
  L(R`والعدد المركّب لا يكون صفرًا إلا إذا انعدم جزآه، فـ $\omega^2 = a_1/a_3$ و$a_0 = a_1 a_2/a_3$. فإذا كانت المعاملات كلها موجبة بقيت الحلقة مستقرة ما دام $a_2\,a_1 > a_3\,a_0$، وهذا **شرط Routh–Hurwitz** للمعادلة التكعيبية. وبكسب صغير تكون الأقطاب كلها يسار المحور، فإذا جاوز $K_p$ الحدَّ عبر قطبان إلى اليمين.`, R`A complex number is zero only if both its parts are zero, so $\omega^2 = a_1/a_3$ and $a_0 = a_1 a_2/a_3$. If all coefficients are positive, the loop stays stable as long as $a_2\,a_1 > a_3\,a_0$. This is the **Routh–Hurwitz condition** for a cubic. With a small gain all the poles are left of the axis; once $K_p$ passes the limit, two poles cross to the right.`),
  L(R`الكسب الذي تقع عنده الحلقة على الحد هو **الكسب الحرج** $K_u$ (ultimate gain)، ودور الاهتزاز عنده $T_u = 2\pi/\omega$ هو **الدور الحرج**. وعليهما تقوم طريقة زيغلر ونيكولز التي ستلقاها.`, R`The gain at which the loop sits on the boundary is the **ultimate gain** $K_u$, and the oscillation period there, $T_u = 2\pi/\omega$, is the **ultimate period**. The Ziegler–Nichols method, which you will meet, is built on these two.`),
];

const FREQ_LESSON = [
  L(R`**جيبٌ يدخل، جيبٌ يخرج.** إذا دخل جيبٌ منظومةً خطية مستقرة خرج، بعد أن تزول العابرات، جيبًا بالتردد نفسه، تغيّرت سعته وتأخر طوره. والسبب أن $\sin\omega t$ الجزء التخيلي من $e^{i\omega t} = \cos\omega t + i\sin\omega t$، و$e^{i\omega t}$ أسّيٌّ $e^{st}$ مع $s = i\omega$، فالمنظومة تضربه في العدد المركّب $G(i\omega)$.`, R`**Sine in, sine out.** When a sine enters a stable linear system, what comes out, once the transients die away, is a sine at the same frequency, with a changed amplitude and a delayed phase. The reason: $\sin\omega t$ is the imaginary part of $e^{i\omega t} = \cos\omega t + i\sin\omega t$, and $e^{i\omega t}$ is an exponential $e^{st}$ with $s = i\omega$, so the system multiplies it by the complex number $G(i\omega)$.`),
  L(R`اكتب $G(i\omega) = |G|\,e^{i\varphi}$: طوله $|G| = \sqrt{\mathrm{Re}^2 + \mathrm{Im}^2}$، وزاويته $\varphi$. وضرب العددين المركّبين يضرب الطولين ويجمع الزاويتين، فالخرج:`, R`Write $G(i\omega) = |G|\,e^{i\varphi}$: its length is $|G| = \sqrt{\mathrm{Re}^2 + \mathrm{Im}^2}$ and its angle is $\varphi$. Multiplying two complex numbers multiplies the lengths and adds the angles, so the output is:`),
  R`$$\mathrm{Im}\big(|G|\,e^{i\varphi}\,e^{i\omega t}\big) = |G(i\omega)|\,\sin\big(\omega t + \varphi(\omega)\big)$$`,
  L(R`فـ $|G(i\omega)|$ نسبة سعة الخرج إلى سعة الدخل، و$\varphi$ الطور (سالبٌ إذا تأخر الخرج). هذه **الاستجابة الترددية** (frequency response). مثال: $G = \frac{1}{Ts + 1}$ يعطي $|G| = \frac{1}{\sqrt{1 + \omega^2T^2}}$ و$\varphi = -\arctan\omega T$: الجيب البطيء يمر كاملًا، والسريع يضعف ويتأخر حتى 90°.`, R`So $|G(i\omega)|$ is the ratio of output amplitude to input amplitude, and $\varphi$ is the phase (negative when the output lags). This is the **frequency response**. Example: $G = \frac{1}{Ts + 1}$ gives $|G| = \frac{1}{\sqrt{1 + \omega^2T^2}}$ and $\varphi = -\arctan\omega T$: a slow sine passes in full; a fast one is weakened and delayed by up to 90°.`),
  L(R`**مخطط بودي** (Bode plot) يرسم $|G(i\omega)|$ و$\varphi$ على محور تردد لوغاريتمي، والسعة على مقياس لوغاريتمي أيضًا (أو بالديسيبل $20\log_{10}|G|$)، لأن اللوغاريتم يحوّل ضرب المراحل المتتالية جمعًا. والتردد بالهرتز $f$ يقابله $\omega = 2\pi f$ بالراديان في الثانية.`, R`A **Bode plot** draws $|G(i\omega)|$ and $\varphi$ against a logarithmic frequency axis, with the amplitude on a logarithmic scale too (or in decibels, $20\log_{10}|G|$), because the logarithm turns the product of stages in series into a sum. A frequency $f$ in hertz corresponds to $\omega = 2\pi f$ in radians per second.`),
  L(R`**الهبّة في الحلقة.** الحمل $l$ يدخل حيث يدخل الدفع، ومن الدفع إلى الارتفاع $G_F(s) = \frac{1}{s\,(ms + b)}$. ومع المتحكم $C$ تكون **دالة تحويل الحلقة** $L = C\,G$ (يكتبها الكتاب $G_\ell$)، ويخرج من حساب الحلقة:`, R`**A gust in the loop.** The load $l$ enters where the thrust enters, and from thrust to height $G_F(s) = \frac{1}{s\,(ms + b)}$. With the controller $C$, the **loop transfer function** is $L = C\,G$ (the book writes $G_\ell$), and working through the loop gives:`),
  R`$$Y = -\frac{G_F}{1 + L}\,l = -G_F\,S\,l,\qquad S = \frac{1}{1 + L}$$`,
  L(R`و$S$ **دالة الحساسية** (sensitivity function). فهبّة $A\sin\omega t$ تهز العوسق بسعة $A\,|G_F(i\omega)\,S(i\omega)|$. وهي ما يرسمه المنحنى البرتقالي تحت الطيرة.`, R`$S$ is the **sensitivity function**. So a gust $A\sin\omega t$ shakes Kestrel with amplitude $A\,|G_F(i\omega)\,S(i\omega)|$. This is what the orange curve under the flight shows.`),
];

const MARGIN_LESSON = [
  L(R`**الضجيج.** ضجيج القياس $n$ يدخل مع القياس، $y_m = y + n$. وبالحساب نفسه: $Y = -T\,N$ مع $T = \frac{L}{1 + L}$، وهي **دالة الحساسية المتمّمة**، والأمر $U = -C\,S\,N$: فإذا كبر كسب المتحكم عند الترددات العالية ارتجف المحرك.`, R`**Noise.** Measurement noise $n$ enters with the measurement, $y_m = y + n$. The same algebra gives $Y = -T\,N$ with $T = \frac{L}{1 + L}$, the **complementary sensitivity function**, and the command $U = -C\,S\,N$: if the controller gain is large at high frequencies, the motor trembles.`),
  L(R`**لا شيء بلا ثمن.** $S + T = \frac{1}{1+L} + \frac{L}{1+L} = 1$، فلا يصغران معًا عند تردد واحد. وتصغير $|S|$ في نطاق يرفعه في نطاق آخر، وهو أثر «سرير الماء». ويبيّن الكتاب أن التغذية الراجعة تُضعف الاضطراب عند كل ترددٍ فيه $|S| < 1$، وتضخّمه حيث $|S| > 1$.`, R`**Nothing is free.** $S + T = \frac{1}{1+L} + \frac{L}{1+L} = 1$, so they cannot both be small at the same frequency. Pushing $|S|$ down in one band raises it in another: the “waterbed” effect. The book shows that feedback reduces a disturbance at every frequency where $|S| < 1$, and amplifies it where $|S| > 1$.`),
  L(R`**لماذا $-1$؟** لو صار $L(i\omega) = -1$ عند تردد ما لرجع الجيب بعد دورة في الحلقة بسعته نفسها، وإشارة التغذية الراجعة السالبة تقلبه فيوافق نفسه، فيدوم الاهتزاز بلا دخل: حدّ الاستقرار. و**منحنى نايكويست** (Nyquist curve) يرسم $L(i\omega)$ في المستوى المركّب، والمسافة منه إلى $-1$ هي $|1 + L| = 1/|S|$.`, R`**Why $-1$?** If $L(i\omega) = -1$ at some frequency, a sine would come back after one trip around the loop with the same amplitude, and the negative feedback sign would flip it so it matches itself, so the oscillation would last with no input: the stability boundary. The **Nyquist curve** draws $L(i\omega)$ in the complex plane, and the distance from it to $-1$ is $|1 + L| = 1/|S|$.`),
  L(R`**الهامشان.** عند **تردد العبور** $\omega_c$ يكون $|L| = 1$، و**هامش الطور** $\varphi_m = 180^\circ + \arg L(i\omega_c)$: كم تأخرًا في الطور تحتمله الحلقة. وعند التردد $\omega_{180}$ الذي فيه $\arg L = -180^\circ$ يكون **هامش الكسب** $A_m = 1/|L(i\omega_{180})|$: بكم يُضرب الكسب قبل الحد.`, R`**The two margins.** At the **crossover frequency** $\omega_c$, $|L| = 1$, and the **phase margin** is $\varphi_m = 180^\circ + \arg L(i\omega_c)$: how much phase lag the loop can tolerate. At the frequency $\omega_{180}$ where $\arg L = -180^\circ$, the **gain margin** is $A_m = 1/|L(i\omega_{180})|$: how much the gain can be multiplied before the boundary.`),
  L(R`**الحساسية القصوى** $M_s = \max_\omega |S(i\omega)|$ مقلوب أقرب مسافة بين منحنى نايكويست و$-1$. فإذا بقي المنحنى خارج دائرة نصف قطرها $1/M_s$ حول $-1$ كانت المسافة عند $\omega_{180}$ هي $1 - 1/A_m \ge 1/M_s$، وعند $\omega_c$ هي $2\sin(\varphi_m/2) \ge 1/M_s$:`, R`The **maximum sensitivity** $M_s = \max_\omega |S(i\omega)|$ is the inverse of the shortest distance between the Nyquist curve and $-1$. If the curve stays outside a circle of radius $1/M_s$ around $-1$, the distance at $\omega_{180}$ is $1 - 1/A_m \ge 1/M_s$, and at $\omega_c$ it is $2\sin(\varphi_m/2) \ge 1/M_s$:`),
  R`$$A_m \ge \frac{M_s}{M_s - 1},\qquad \varphi_m \ge 2\arcsin\frac{1}{2M_s}$$`,
  L(R`فـ $M_s \le 1.7$ يضمن $A_m \ge 2.4$ و$\varphi_m \ge 34^\circ$. ويرى الكتاب أن القيم المعقولة لـ $M_s$ بين 1.3 و2.`, R`So $M_s \le 1.7$ guarantees $A_m \ge 2.4$ and $\varphi_m \ge 34^\circ$. The book considers reasonable values of $M_s$ to lie between 1.3 and 2.`),
];

export const CH09_12 = [
  {
    id: 'ch9', num: 9, title: L('مهندس الميدان', 'The field engineer'), place: L('مستوصف الليل', 'Night clinic'), skill: L('تعرُّف العملية من اختبار الخطوة (الكسب الساكن والثابت الزمني والزمن الميت)، وضبط SIMC، وتحويل صيغ الكسب، والتحقق على بيانات جديدة.', 'Process identification from a step test (static gain, time constant, dead time), SIMC tuning, converting gain conventions, and validation on fresh data.'),
    missions: [
      {
        id: 'c9-step', title: L('اختبار الخطوة على صندوق الدواء', 'A step test on the medicine case'),
        outro: L('صار للصندوق نموذجٌ بثلاثة أعداد. وفي الليلة القادمة تضبط به المتحكم.', 'The case now has a three-number model. Next night you tune the controller with it.'),
        explain: {
          show: (c, s) => L(`الصندوق ${fmtN(s.y, 2)} °C (والقراءة ${fmtN(s.ym, 2)} °C)، والمدفأة ${fmtN(s.u, 1)} W.`, `Case ${fmtN(s.y, 2)} °C (reading ${fmtN(s.ym, 2)} °C), heater ${fmtN(s.u, 1)} W.`),
          derive: [
            ...FOPDT_LESSON,
            L(R`والكسب الساكن من الحالتين المستقرتين: $K = \Delta y/\Delta u$، بوحدة K/W.`, R`The static gain comes from the two steady states: $K = \Delta y/\Delta u$, in K/W.`),
            L(R`في الصندوق مخزنا حرارة متتاليان: كتلة المدفأة ثم الصندوق. والنموذج الذي فيه تأخر واحد وزمن ميت إنما يقارب ذلك، فالزمن الميت المقيس يقوم مقام التأخر الأسرع. ولهذا يسمّي الكتاب $T$ و$L$ هنا «الثابت الزمني الظاهري» و«الزمن الميت الظاهري».`, R`The case has two heat stores in series: the heater block, then the case. A model with one lag and a dead time only approximates this: the measured dead time stands in for the faster lag. That is why the book calls $T$ and $L$ here the “apparent time constant” and the “apparent dead time”.`),
          ],
        },
        beats: [
          fly({
            say: L('يجب أن يبقى الدواء بين 4 و8 °C طوال ليلةٍ متجمدة. وقبل أن تضبط المتحكم اعرف الصندوق. المدفأة تعمل على 30 W ثابتة، وعند 60 s أرفعها إلى 40 W، ثم لا يلمس أحدٌ شيئًا. هذا **اختبار الخطوة** في **الحلقة المفتوحة** (open loop): لا متحكم، وإنما دخلٌ يقفز ومخرجٌ نسجّله.', 'The medicine must stay between 4 and 8 °C through a freezing night. Before you tune the controller, get to know the case. The heater runs at a steady 30 W; at 60 s I turn it up to 40 W, and then nobody touches anything. This is a **step test** in **open loop**: no controller, just an input that jumps and an output we record.'),
            objective: L('أجرِ اختبار الخطوة في الحلقة المفتوحة، وراقب حرارة الصندوق.', 'Run the open-loop step test and watch the case temperature.'),
            setup: () => ({ cfg: stepTestCfg(), scene: thermalScene({ band: false }), panels: ['height', 'thrust'], showMeasured: true }),
            check: (run) => ({ ok: true, msg: L(`سُجّل الاختبار. قبل الخطوة ${fmtN(fitOf(run).y0, 2)} °C، وفي آخره ${fmtN(fitOf(run).yInf, 2)} °C.`, `Test recorded. Before the step: ${fmtN(fitOf(run).y0, 2)} °C; at the end: ${fmtN(fitOf(run).yInf, 2)} °C.`) }), deliver: false,
          }),
          numeric({
            question: L('الكسب الساكن $K$: كم كلفنًا يرتفع الصندوق في استقراره الجديد لكل واط أضفناه؟', 'Static gain $K$: by how many kelvin does the case rise at its new steady state for each watt we added?'),
            value: (ctx) => fitOf(ctx.lastRun).K, tol: { rel: 0.08 }, unit: 'K/W', digits: 3,
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return [L('الفرق بين درجتين مئويتين يساوي الفرق بالكلفن. اقسم تغيّر الحرارة على تغيّر القدرة.', 'A difference between two Celsius temperatures equals the difference in kelvin. Divide the temperature change by the power change.'), L(`$\\Delta y = ${f.yInf.toFixed(2)} - ${f.y0.toFixed(2)}\\,^{\\circ}\\mathrm{C}$، و$\\Delta u = 10\\,\\mathrm{W}$.`, `$\\Delta y = ${f.yInf.toFixed(2)} - ${f.y0.toFixed(2)}\\,^{\\circ}\\mathrm{C}$, and $\\Delta u = 10\\,\\mathrm{W}$.`)]; },
            solution: (ctx, v) => `$K = \\dfrac{\\Delta y}{\\Delta u} = ${v.toFixed(3)}\\,\\mathrm{K/W}$.`,
          }),
          bridge({
            title: L('الصعود الأسّي', 'Exponential rise'),
            say: L('جسر: منظومة الرتبة الأولى $T\\dot y + y = K\\,\\Delta u$ تقطع 63 % من تغيّرها الكلي بعد ثابت زمني واحد، و86 % بعد اثنين، و95 % بعد ثلاثة، لأن $1 - e^{-1} = 0.632$ و$1 - e^{-2} = 0.865$ و$1 - e^{-3} = 0.950$. حرّك $T$ وانظر.', 'Bridge: the first-order system $T\\dot y + y = K\\,\\Delta u$ covers 63 % of its total change after one time constant, 86 % after two, and 95 % after three, because $1 - e^{-1} = 0.632$, $1 - e^{-2} = 0.865$ and $1 - e^{-3} = 0.950$. Move $T$ and watch.'),
            min: 10, max: 80, step: 5, value: 40, sliderLabel: 'T (s)',
            draw: (g, W, H, v) => { g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 200; i++) { const t = i * 1.2; const y = 1 - Math.exp(-t / v); const x = 20 + (W - 40) * i / 200; const yy = H - 20 - y * (H - 50); i ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); const xT = 20 + (W - 40) * (v / 240); g.strokeStyle = '#ffd27a'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(xT, H - 20); g.lineTo(xT, H - 20 - 0.632 * (H - 50)); g.lineTo(20, H - 20 - 0.632 * (H - 50)); g.stroke(); g.setLineDash([]); g.fillStyle = '#ffd27a'; g.font = '12px system-ui'; g.fillText(`63 %: t = T = ${v} s`, xT + 4, H - 26 - 0.632 * (H - 50)); },
            check: { question: L('منظومة من الرتبة الأولى ثابتها الزمني $T = 30\\,\\mathrm{s}$: كم في المئة من تغيّرها الكلي قطعت بعد 60 s؟', 'A first-order system with time constant $T = 30\\,\\mathrm{s}$: what percentage of its total change has it covered after 60 s?'), value: () => 100 * (1 - Math.exp(-2)), tol: { abs: 1.5 }, unit: '%', hints: () => [L('$1 - e^{-t/T}$ مع $t/T = 2$.', '$1 - e^{-t/T}$ with $t/T = 2$.')], solution: () => L('$1 - e^{-2} = 0.865$، أي 86.5 %.', '$1 - e^{-2} = 0.865$, that is 86.5 %.') },
          }),
          lesson(L('قبل أن تقرأ الثابت الزمني من التسجيل اعرف النموذج الذي تطابقه عليه. اقرأ، ثم تابِع.', 'Before you read the time constant from the recording, learn the model you are fitting it to. Read, then continue.'), FOPDT_LESSON),
          numeric({
            question: L('الثابت الزمني $T$ من نقطتي 28 % و63 % (طريقة النقطتين).', 'The time constant $T$ from the 28 % and 63 % points (the two-point method).'),
            value: (ctx) => fitOf(ctx.lastRun).tau, tol: { rel: 0.15 }, unit: 's', digits: 1,
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return [L('ابحث عن اللحظتين اللتين يبلغ فيهما الصعود 28.3 % و63.2 % من تغيّره الكلي. وبينهما ثلثا ثابت زمني: $(L + T) - (L + T/3) = \\tfrac{2}{3}T$.', 'Find the two moments when the rise reaches 28.3 % and 63.2 % of its total change. They are two thirds of a time constant apart: $(L + T) - (L + T/3) = \\tfrac{2}{3}T$.'), L(`في هذا التسجيل: $t_{28} \\approx ${f.t28.toFixed(1)}\\,\\mathrm{s}$ و$t_{63} \\approx ${f.t63.toFixed(1)}\\,\\mathrm{s}$، و$T = 1.5\\,(t_{63} - t_{28})$.`, `In this recording: $t_{28} \\approx ${f.t28.toFixed(1)}\\,\\mathrm{s}$ and $t_{63} \\approx ${f.t63.toFixed(1)}\\,\\mathrm{s}$, and $T = 1.5\\,(t_{63} - t_{28})$.`)]; },
            solution: (ctx, v) => `$T = 1.5 \\times (${fitOf(ctx.lastRun).t63.toFixed(1)} - ${fitOf(ctx.lastRun).t28.toFixed(1)}) = ${v.toFixed(1)}\\,\\mathrm{s}$.`,
          }),
          numeric({
            question: L('الزمن الميت $L$ (يُعدّ من الخطوة عند 60 s).', 'The dead time $L$ (counted from the step at 60 s).'),
            value: (ctx) => fitOf(ctx.lastRun).theta, tol: { abs: 3 }, unit: 's', digits: 1,
            hints: () => [L('يبلغ الصعود 63 % بعد ثابت زمني واحد من نهاية الزمن الميت، فـ $L = (t_{63} - 60\\,\\mathrm{s}) - T$.', 'The rise reaches 63 % one time constant after the end of the dead time, so $L = (t_{63} - 60\\,\\mathrm{s}) - T$.')],
            solution: (ctx, v) => `$L = (${fitOf(ctx.lastRun).t63.toFixed(1)} - 60) - ${fitOf(ctx.lastRun).tau.toFixed(1)} = ${v.toFixed(1)}\\,\\mathrm{s}$.`,
          }),
          choice({
            question: (ctx) => { const f = fitOf(ctx.lastRun); return L(`نموذجك: $K = ${f.K.toFixed(3)}\\,\\mathrm{K/W}$، و$T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$، و$L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$. وليس في الصندوق تأخرُ نقلٍ البتة، فالحرارة تسري من كتلة المدفأة إلى الصندوق رأسًا. فمن أين جاء $L$؟`, `Your model: $K = ${f.K.toFixed(3)}\\,\\mathrm{K/W}$, $T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$, $L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$. But the case has no transport delay at all: heat flows from the heater block straight into the case. So where did $L$ come from?`); },
            options: [{ id: 'lag', text: L('كتلة المدفأة تأخرٌ ثانٍ أسرع، والمطابقة جمعته في زمن ميت ظاهري', 'The heater block is a second, faster lag, and the fit lumped it into an apparent dead time') }, { id: 'sensor', text: L('الحساس بطيء', 'The sensor is slow') }, { id: 'wrong', text: L('المطابقة خاطئة فلْتُطرح', 'The fit is wrong and should be discarded') }],
            answer: 'lag',
            feedback: (ctx, id) => (id === 'lag' ? L('أصبتَ. نموذج الرتبة الأولى مع زمن ميت تقريبٌ يكفي للضبط، على أن تذكر أنه تقريب، وتمتحن الضبط على بيانات جديدة.', 'Right. The first-order plus dead time model is an approximation good enough for tuning, as long as you remember it is an approximation and test the tune on fresh data.') : id === 'sensor' ? L('ليس للحساس في هذا النموذج تأخر، وإنما يأتي البدء الشبيه بالتأخر من أن كتلة المدفأة تسخن أولًا.', 'The sensor has no lag in this model. The delay-like start comes from the heater block warming up first.') : L('النموذج التقريبي نافعٌ على تقريبه: يُضبط به المتحكم، ثم يُمتحن الضبط على بيانات حقيقية.', 'An approximate model is useful despite being approximate: you tune the controller with it, then test the tune on real data.')),
          }),
        ],
      },
      {
        id: 'c9-simc', title: L('قاعدة موثَّقة', 'A documented rule'),
        explain: {
          show: (c, s) => L(`المدفأة ${fmtN(s.u, 1)} W، والحد التناسبي ${sgnN(s.P, 2)} W، والحد التكاملي ${sgnN(s.I, 2)} W.`, `Heater ${fmtN(s.u, 1)} W, proportional term ${sgnN(s.P, 2)} W, integral term ${sgnN(s.I, 2)} W.`),
          derive: [
            ...SIMC_LESSON,
            L(R`**لماذا يهم $T_i$ في الحمل؟** إذا دخل حملٌ ثابت $l$ وجب أن يزيد الأمر بقدره في الحالة المستقرة الجديدة. والخطأ يعود صفرًا، فيعود الحد التناسبي صفرًا، ولا يحمل الزيادة إلا التكامل:`, R`**Why does $T_i$ matter for a load?** If a constant load $l$ enters, the command must grow by the same amount in the new steady state. The error returns to zero, so the proportional term returns to zero, and only the integral carries the increase:`),
            R`$$\frac{K_c}{T_i}\int_0^\infty e\,dt = l\quad\Longrightarrow\quad \int_0^\infty e\,dt = \frac{T_i}{K_c}\,l$$`,
            L(R`وهذا «الخطأ المتكامل» الذي يستعمله الكتاب مقياسًا لصدّ الحمل: يقل كلما قصر $T_i$ أو كبر $K_c$.`, R`This is the “integrated error” the book uses as a measure of load rejection: it gets smaller as $T_i$ gets shorter or $K_c$ gets larger.`),
            L(R`**صيغ المصنّعين:** الكسب بلا وحدة (نسبة مئوية من مدى المخرج لكل نسبة مئوية من مدى القياس) يساوي $K_c$ مضروبًا في مدى القياس ومقسومًا على مدى المخرج. وقد يُعطى التكامل «تكرارات في الدقيقة» تساوي $60/T_i$ إذا كان $T_i$ بالثواني.`, R`**Manufacturers’ conventions:** the dimensionless gain (percent of output range per percent of measurement range) equals $K_c$ times the measurement range divided by the output range. The integral may be given in “repeats per minute”, equal to $60/T_i$ with $T_i$ in seconds.`),
          ],
        },
        beats: [
          lesson(L('عدتَ إلى المستوصف بنموذجك. هذه قاعدة ضبطٍ موثَّقة تحوّل النموذج إلى كسوب، فاقرأها قبل أن تحسب.', 'You are back at the clinic with your model. Here is a documented tuning rule that turns the model into gains; read it before you calculate.'), SIMC_LESSON),
          numeric({
            say: L('طبّق قاعدة SIMC مع $T_{cl} = L$.', 'Apply the SIMC rule with $T_{cl} = L$.'),
            prepare: (ctx) => { const run = flyNow(stepTestCfg()); ctx.store.fit = fitOf(run); ctx.store.simc = simcPI(ctx.store.fit); },
            question: (ctx) => { const f = ctx.store.fit; return L(`النموذج: $K = ${f.K.toFixed(3)}\\,\\mathrm{K/W}$، و$T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$، و$L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$. مع $T_{cl} = L$، ما كسب المتحكم $K_c$؟`, `The model: $K = ${f.K.toFixed(3)}\\,\\mathrm{K/W}$, $T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$, $L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$. With $T_{cl} = L$, what is the controller gain $K_c$?`); },
            value: (ctx) => ctx.store.simc.Kc, tol: { rel: 0.05 }, unit: 'W/K', digits: 2,
            hints: (ctx) => [L('$K_c = \\dfrac{T}{K\\,(T_{cl} + L)}$ و$T_{cl} = L$، فالمقام $2KL$.', '$K_c = \\dfrac{T}{K\\,(T_{cl} + L)}$ and $T_{cl} = L$, so the denominator is $2KL$.'), `$K_c = \\dfrac{${ctx.store.fit.tau.toFixed(1)}}{${ctx.store.fit.K.toFixed(3)} \\times ${(2 * ctx.store.fit.theta).toFixed(1)}}$`],
            solution: (ctx, v) => `$K_c = ${v.toFixed(2)}\\,\\mathrm{W/K}$.`,
          }),
          numeric({
            question: L('زمن التكامل $T_i = \\min\\big(T,\\ 4(T_{cl} + L)\\big)$؟', 'The integral time $T_i = \\min\\big(T,\\ 4(T_{cl} + L)\\big)$?'),
            value: (ctx) => ctx.store.simc.tauI, tol: { rel: 0.05 }, unit: 's', digits: 1,
            hints: (ctx) => [L(`$T = ${ctx.store.fit.tau.toFixed(1)}\\,\\mathrm{s}$، و$4(T_{cl} + L) = 8L = ${(8 * ctx.store.fit.theta).toFixed(1)}\\,\\mathrm{s}$. خذ الأصغر.`, `$T = ${ctx.store.fit.tau.toFixed(1)}\\,\\mathrm{s}$, and $4(T_{cl} + L) = 8L = ${(8 * ctx.store.fit.theta).toFixed(1)}\\,\\mathrm{s}$. Take the smaller.`)],
            solution: (ctx, v) => `$T_i = ${v.toFixed(1)}\\,\\mathrm{s}$.`,
          }),
          numeric({
            question: L('حوِّل إلى متحكم اللعبة المتوازي. ما $K_i$؟', 'Convert to this game’s parallel controller. What is $K_i$?'),
            value: (ctx) => ctx.store.simc.Ki, tol: { rel: 0.05 }, unit: 'W/(K·s)', digits: 4,
            hints: () => [L('المتوازي: $u = K_p e + K_i\\int e\\,dt$. والقياسي: $u = K_c\\big(e + \\frac{1}{T_i}\\int e\\,dt\\big)$. طابِق معاملَي $\\int e\\,dt$.', 'Parallel: $u = K_p e + K_i\\int e\\,dt$. Standard: $u = K_c\\big(e + \\frac{1}{T_i}\\int e\\,dt\\big)$. Match the coefficients of $\\int e\\,dt$.')],
            solution: (ctx, v) => L(`$K_i = K_c/T_i = ${ctx.store.simc.Kc.toFixed(2)} / ${ctx.store.simc.tauI.toFixed(1)} = ${v.toFixed(4)}\\,\\mathrm{W/(K\\cdot s)}$، و$K_p = K_c = ${ctx.store.simc.Kc.toFixed(2)}\\,\\mathrm{W/K}$.`, `$K_i = K_c/T_i = ${ctx.store.simc.Kc.toFixed(2)} / ${ctx.store.simc.tauI.toFixed(1)} = ${v.toFixed(4)}\\,\\mathrm{W/(K\\cdot s)}$, and $K_p = K_c = ${ctx.store.simc.Kc.toFixed(2)}\\,\\mathrm{W/K}$.`),
          }),
          numeric({
            question: () => L(`متحكم اللوحة القديم في المستوصف يطلب كسبًا بلا وحدة: نسبة مئوية من مدى المخرج لكل نسبة مئوية من مدى القياس. مدى المدفأة من 0 إلى 60 W، ومدى الحساس من ${fmtN(-10, 0)} إلى 30 °C. ما الكسب الذي تكتبه؟`, `The clinic’s old panel controller wants a dimensionless gain: percent of output range per percent of measurement range. The heater range is 0 to 60 W, and the sensor range is ${fmtN(-10, 0)} to 30 °C. What gain do you enter?`),
            value: (ctx) => ctx.store.simc.Kc * (40 / 60), tol: { rel: 0.05 }, unit: '%/%', digits: 2,
            hints: () => [L('الكلفن الواحد $\\frac{100}{40}$ % من مدى الحساس، والواط الواحد $\\frac{100}{60}$ % من مدى المدفأة.', 'One kelvin is $\\frac{100}{40}$ % of the sensor range, and one watt is $\\frac{100}{60}$ % of the heater range.'), '$K_c[\\%/\\%] = K_c[\\mathrm{W/K}] \\times \\dfrac{40\\,\\mathrm{K}}{60\\,\\mathrm{W}}$.'],
            solution: (ctx, v) => `$${ctx.store.simc.Kc.toFixed(2)} \\times \\frac{40}{60} = ${v.toFixed(2)}$ %/%.`,
          }),
          fly({
            say: L('امتحِن الضبط على بيانات جديدة: ليلةٌ أبرد ($-14\\,^{\\circ}\\mathrm{C}$)، وتغيير المرجع من 4 إلى 7 °C عند 30 s، وبابٌ يُترك مفتوحًا دقيقتين عند 400 s. ضع أعداد SIMC ($K_p = K_c$ و$K_i = K_c/T_i$)، أو اضبط بيدك، وقارِن.', 'Test the tune on fresh data: a colder night ($-14\\,^{\\circ}\\mathrm{C}$), a setpoint change from 4 to 7 °C at 30 s, and a door left open for two minutes at 400 s. Enter the SIMC numbers ($K_p = K_c$ and $K_i = K_c/T_i$), or tune by hand, and compare.'),
            objective: L('التجاوز ≤ 15 % · الاستقرار داخل ±0.3 K في 250 s · الهبوط عند فتح الباب ≤ 1.2 K.', 'Overshoot ≤ 15 % · settle within ±0.3 K in 250 s · drop when the door opens ≤ 1.2 K.'),
            setup: () => ({ cfg: freshNight(), scene: thermalScene({ yMin: 1, yMax: 10 }), params: THERMAL_PARAMS, panels: ['height', 'terms', 'thrust'], showMeasured: true }),
            check: (run) => nightCheck(run), record: 'control', compare: { r0: 4, r1: 7, band: 0.3, window: 40 },
            afterPass: (ctx, run) => h('p.small', {}, L(`ضبط SIMC في هذه الليلة: ${nightCheck(flyNow(freshNight(CASE, { Kp: simcPI(fitOf(flyNow(stepTestCfg()))).Kp, Ki: simcPI(fitOf(flyNow(stepTestCfg()))).Ki }))).msg}`, `The SIMC tune on this night: ${nightCheck(flyNow(freshNight(CASE, { Kp: simcPI(fitOf(flyNow(stepTestCfg()))).Kp, Ki: simcPI(fitOf(flyNow(stepTestCfg()))).Ki }))).msg}`)),
          }),
        ],
      },
      {
        id: 'c9-transfer', title: L('مستوصف آخر', 'Another clinic'),
        vars: (rng) => ({ C2: Math.round(40 + rng.next() * 50), R2a: Math.round((0.4 + rng.next() * 0.2) * 100) / 100 }),
        explain: { show: (c, s) => L(`الصندوق ${fmtN(s.y, 2)} °C.`, `Case ${fmtN(s.y, 2)} °C.`), derive: [L(R`القاعدة نفسها على بيانات جديدة: اعرف النموذج من الاختبار، ثم طبّق $K_c = \dfrac{T}{2KL}$ و$T_i = \min(T,\ 8L)$ و$K_i = K_c/T_i$.`, R`The same rule on new data: identify the model from the test, then apply $K_c = \dfrac{T}{2KL}$, $T_i = \min(T,\ 8L)$ and $K_i = K_c/T_i$.`)] },
        beats: [
          fly({
            say: () => L('حالة جديدة: صندوقٌ أكبر في مستوصف آخر. أجرِ اختبار الخطوة عليه (من 30 إلى 40 W عند 60 s).', 'New case: a bigger case in another clinic. Run its step test (from 30 to 40 W at 60 s).'),
            objective: L('أجرِ اختبار الخطوة.', 'Run the step test.'),
            setup: (ctx) => ({ cfg: stepTestCfg({ ...CASE, C2: ctx.vars.C2, R2a: ctx.vars.R2a }, { seed: 6 }), scene: thermalScene({ band: false, yMax: 22 }), panels: ['height', 'thrust'], showMeasured: true }),
            check: () => ({ ok: true, msg: L('سُجّل الاختبار.', 'Test recorded.') }), deliver: false,
          }),
          numeric({
            record: 'transfer',
            question: L('اعرف النموذج من هذا التسجيل، ثم أعطِ كسب SIMC التناسبي $K_p$ ($= K_c$ مع $T_{cl} = L$) للمتحكم المتوازي.', 'Identify the model from this recording, then give the SIMC proportional gain $K_p$ ($= K_c$ with $T_{cl} = L$) for the parallel controller.'),
            value: (ctx) => simcPI(fitOf(ctx.lastRun)).Kp, tol: { rel: 0.2 }, unit: 'W/K', digits: 2,
            tolText: L('حدّ السماح ±20 %، لأن قراءة نقطتي 28 % و63 % من تسجيلٍ فيه ضجيج تقريبية.', 'Tolerance ±20 %, because reading the 28 % and 63 % points off a noisy recording is approximate.'),
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return [`$\\Delta y/\\Delta u \\approx ${f.K.toFixed(3)}\\,\\mathrm{K/W}$.`, L(`$t_{28} \\approx ${f.t28.toFixed(0)}\\,\\mathrm{s}$ و$t_{63} \\approx ${f.t63.toFixed(0)}\\,\\mathrm{s}$ (والخطوة عند 60 s).`, `$t_{28} \\approx ${f.t28.toFixed(0)}\\,\\mathrm{s}$ and $t_{63} \\approx ${f.t63.toFixed(0)}\\,\\mathrm{s}$ (the step is at 60 s).`)]; },
            solution: (ctx, v) => { const f = fitOf(ctx.lastRun); return L(`$K = ${f.K.toFixed(3)}$، و$T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$، و$L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$، فـ $K_c = \\dfrac{T}{2KL} = ${v.toFixed(2)}\\,\\mathrm{W/K}$.`, `$K = ${f.K.toFixed(3)}$, $T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$, $L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$, so $K_c = \\dfrac{T}{2KL} = ${v.toFixed(2)}\\,\\mathrm{W/K}$.`); },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch10', num: 10, title: L('حدّ الاستقرار', 'The stability boundary'), place: L('حافة السكين', 'Knife ridge'), skill: L('دالة التحويل، وأقطاب الحلقة المغلقة، والكسب الحرج، والفرق بين استقرار الحلقة المستمرة واستقرارها مع أخذ العيّنات.', 'Transfer functions, closed-loop poles, the ultimate gain, and the difference between continuous and sampled stability.'),
    missions: [
      {
        id: 'c10-tf', title: L('العوسق معادلةً', 'Kestrel as an equation'),
        explain: {
          show: () => L('يحوّل تحويل لابلاس المعادلات التفاضلية جبرًا: كل اشتقاقٍ يصير ضربًا في $s$.', 'The Laplace transform turns differential equations into algebra: every derivative becomes multiplication by $s$.'),
          derive: [
            ...TF_LESSON,
            L(R`ومع الحمل $l$: $m\ddot y + b\dot y = F - l$، فبالتحويل من السكون: $(ms^2 + bs)\,Y = F - l$ و$(\tau s + 1)\,F = U$. فأقطاب العوسق: $0$ و$-b/m$ و$-1/\tau$.`, R`With the load $l$: $m\ddot y + b\dot y = F - l$, so transforming from rest: $(ms^2 + bs)\,Y = F - l$ and $(\tau s + 1)\,F = U$. So Kestrel’s poles are $0$, $-b/m$ and $-1/\tau$.`),
            ...POLE_LESSON.slice(1, 3),
            L(R`وفي خريطة الأقطاب قطبٌ زائد يأتي من مرشّح التفاضل $T_f$.`, R`The pole map has one extra pole, which comes from the derivative filter $T_f$.`),
          ],
        },
        beats: [
          lesson(L('قبل أن تكتب العوسق معادلةً واحدة تعلّم أداةً جديدة: دالة التحويل. ولا تحتاج فيها إلا إلى المشتقة والتكامل.', 'Before you write Kestrel as a single equation, learn a new tool: the transfer function. It needs nothing but derivatives and integrals.'), TF_LESSON),
          choice({
            say: L('ارجع إلى العوسق الأصلي ($m = 1\\,\\mathrm{kg}$، $b = 1.2\\,\\mathrm{N\\cdot s/m}$، $\\tau = 0.08\\,\\mathrm{s}$). اكتبه دالة تحويل من الأمر $u$ إلى الارتفاع $y$.', 'Back to the original Kestrel ($m = 1\\,\\mathrm{kg}$, $b = 1.2\\,\\mathrm{N\\cdot s/m}$, $\\tau = 0.08\\,\\mathrm{s}$). Write it as a transfer function from the command $u$ to the height $y$.'),
            question: L('أيّ هذه دالة تحويل العوسق $Y(s)/U(s)$؟', 'Which of these is Kestrel’s transfer function $Y(s)/U(s)$?'),
            options: [{ id: 'right', text: '$\\dfrac{1}{(ms^2 + bs)(\\tau s + 1)}$' }, { id: 'nolag', text: '$\\dfrac{1}{ms^2 + bs}$' }, { id: 'zero', text: '$\\dfrac{\\tau s + 1}{ms^2 + bs}$' }, { id: 'first', text: '$\\dfrac{1}{ms + b}$' }],
            answer: 'right',
            feedback: (ctx, id) => (id === 'right' ? L('نعم: مكاملٌ حر (الارتفاع يجمع السرعة)، وقطب مقاومة الهواء عند $-b/m = -1.2$، وقطب المحرك عند $-1/\\tau = -12.5$.', 'Yes: a free integrator (height accumulates speed), the air-drag pole at $-b/m = -1.2$, and the motor pole at $-1/\\tau = -12.5$.') : id === 'nolag' ? L('نسيتَ تأخر المحرك $\\tau\\dot F + F = u$.', 'You forgot the motor lag $\\tau\\dot F + F = u$.') : id === 'zero' ? L('تأخر المحرك يقسم ولا يضرب: $F = \\dfrac{U}{\\tau s + 1}$.', 'The motor lag divides, it does not multiply: $F = \\dfrac{U}{\\tau s + 1}$.') : L('هذه السرعة لا الارتفاع: ينقصها مكامل، أي قسمةٌ على $s$.', 'That is the speed, not the height: it is missing an integrator, that is, a division by $s$.')),
          }),
          lesson(L('دالة التحويل كسرٌ، ومقامه يخبرك بكل ما تفعله المنظومة من تلقاء نفسها. هذه أقطابها.', 'A transfer function is a fraction, and its denominator tells you everything the system does on its own. These are its poles.'), POLE_LESSON),
          bridge({
            title: L('الأقطاب المركّبة', 'Complex poles'),
            say: L('جسر: زوج أقطاب عند $-\\sigma \\pm i\\omega$ يعطي اهتزازًا بتردد $\\omega\\,\\mathrm{rad/s}$ داخل غلاف $e^{-\\sigma t}$. كلما ابتعد القطبان يسارًا اضمحل الاهتزاز أسرع، وكلما ابتعدا عن المحور الحقيقي اهتز أسرع.', 'Bridge: a pair of poles at $-\\sigma \\pm i\\omega$ gives an oscillation at $\\omega\\,\\mathrm{rad/s}$ inside an envelope $e^{-\\sigma t}$. The further left the poles, the faster the oscillation decays; the further from the real axis, the faster it oscillates.'),
            min: 0.1, max: 3, step: 0.1, value: 0.6, sliderLabel: 'σ (1/s), ω = 3 rad/s',
            draw: (g, W, H, v) => { const w = 3; g.strokeStyle = 'rgba(246,234,216,0.3)'; g.beginPath(); g.moveTo(10, H / 2); g.lineTo(W - 10, H / 2); g.stroke(); g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 300; i++) { const t = i / 300 * 8; const y = Math.exp(-v * t) * Math.cos(w * t); const x = 10 + (W - 20) * i / 300; i ? g.lineTo(x, H / 2 - y * (H / 2 - 20)) : g.moveTo(x, H / 2 - y * (H / 2 - 20)); } g.stroke(); g.fillStyle = '#ffd27a'; g.font = '12px system-ui'; g.fillText(`p = −${v.toFixed(1)} ± 3i,  ζ = ${(v / Math.hypot(v, w)).toFixed(2)}`, 14, 16); },
            check: { question: L('أقطابٌ عند $-0.5 \\pm 2i$. ما دور الاهتزاز؟', 'Poles at $-0.5 \\pm 2i$. What is the oscillation period?'), value: () => 2 * Math.PI / 2, tol: { rel: 0.03 }, unit: 's', hints: () => [L('الدور $= 2\\pi/\\omega$، و$\\omega$ الجزء التخيلي من القطب.', 'The period $= 2\\pi/\\omega$, where $\\omega$ is the imaginary part of the pole.')], solution: () => '$2\\pi/2 = 3.14\\,\\mathrm{s}$.' },
          }),
          fly({
            say: L('أغلِق الحلقة بالكسب التناسبي $K_p$ والكسب التفاضلي $K_d$، وحرّك الأقطاب. تتحدّث خريطة الأقطاب كلما غيّرتَ الكسبين، وتُريك الطيرة الاستجابة الموافقة.', 'Close the loop with the proportional gain $K_p$ and the derivative gain $K_d$, and move the poles. The pole map updates whenever you change the gains, and the flight shows you the matching response.'),
            objective: L('الجزء الحقيقي لأبطأ قطب ≤ $-1.5\\,\\mathrm{s^{-1}}$ · التخميد $\\zeta \\ge 0.6$ · ثم طِر لتتأكد أن التجاوز ≤ 8 % في خطوة 0.5 m.', 'Real part of the slowest pole ≤ $-1.5\\,\\mathrm{s^{-1}}$ · damping $\\zeta \\ge 0.6$ · then fly to confirm overshoot ≤ 8 % on a 0.5 m step.'),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0, Ki: 0, Tf: 0.04 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }), scene: scene({ yMin: 1.6, yMax: 3.4 }), params: [{ id: 'Kp', min: 1, max: 30, step: 1 }, { id: 'Kd', min: 0, max: 8, step: 0.5 }] }),
            extraUI: (api) => livePoles(api),
            check: (run) => { const st = poleStats(run.cfg); const os = M.overshoot(run.log, 2, 2.5); const ok = st.slow <= -1.5 && st.zeta >= 0.6 && os <= 8; return { ok, msg: L(`أبطأ قطب $${st.slow.toFixed(2)}\\,\\mathrm{s^{-1}}$، و$\\zeta = ${st.zeta.toFixed(2)}$، وتجاوزت الطيرة ${fmtN(os, 1)} %.${ok ? ' الأقطاب والطيرة متفقتان.' : st.zeta < 0.6 ? ' زاوية الأقطاب عن المحور الحقيقي السالب كبيرة، فالتخميد قليل: زِد $K_d$.' : st.slow > -1.5 ? ' قطبٌ قريب من الصفر، فالاستجابة بطيئة.' : ''}`, `Slowest pole $${st.slow.toFixed(2)}\\,\\mathrm{s^{-1}}$, $\\zeta = ${st.zeta.toFixed(2)}$, and the flight overshot ${fmtN(os, 1)} %.${ok ? ' The poles and the flight agree.' : st.zeta < 0.6 ? ' The poles make a large angle with the negative real axis, so damping is low: increase $K_d$.' : st.slow > -1.5 ? ' A pole is close to zero, so the response is slow.' : ''}`) }; },
            record: 'control',
          }),
        ],
      },
      {
        id: 'c10-critical', title: L('تحت الحد بقليل وفوقه بقليل', 'Just below the boundary, and just above'),
        explain: {
          show: (c, s) => L(`الارتفاع ${fmtN(s.y, 3)} m.`, `Height ${fmtN(s.y, 3)} m.`),
          derive: [
            ...ROUTH_LESSON.slice(0, 5),
            L(R`للعوسق: $K_u = \frac{b\,(m + b\tau)}{m\tau} = \frac{1.2 \times (1 + 0.096)}{0.08} = 16.44\,\mathrm{N/m}$، ويهتز عند الحد بالتردد $\omega = \sqrt{b/(m\tau)} = 3.87\,\mathrm{rad/s}$، فدوره الحرج $T_u = 1.62\,\mathrm{s}$.`, R`For Kestrel: $K_u = \frac{b\,(m + b\tau)}{m\tau} = \frac{1.2 \times (1 + 0.096)}{0.08} = 16.44\,\mathrm{N/m}$, and at the boundary it oscillates at frequency $\omega = \sqrt{b/(m\tau)} = 3.87\,\mathrm{rad/s}$, so its ultimate period is $T_u = 1.62\,\mathrm{s}$.`),
            L(R`**أخذ العيّنات.** المتحكم الرقمي يُبقي أمره ثابتًا $h$ ثانية بين عيّنتين، ومتوسط تأخر هذا الإمساك نحو $h/2$. والتأخر $\theta$ يزيح الجيب $\sin\omega t$ إلى $\sin(\omega t - \omega\theta)$: يؤخر طوره $\omega\theta$ راديانًا ولا يغيّر سعته. فتبلغ الحلقة نصف الدورة من التأخر (180°) عند تردد أدنى، وعنده تكون استجابة العوسق أكبر، فيكفي كسبٌ أصغر ليدوم الاهتزاز: يهبط الكسب الحرج.`, R`**Sampling.** A digital controller holds its command constant for $h$ seconds between two samples, and the average delay of this hold is about $h/2$. A delay $\theta$ shifts the sine $\sin\omega t$ to $\sin(\omega t - \omega\theta)$: it delays its phase by $\omega\theta$ radians without changing its amplitude. So the loop reaches half a cycle of lag (180°) at a lower frequency, where Kestrel’s response is larger, so a smaller gain is enough to sustain the oscillation: the ultimate gain drops.`),
          ],
        },
        beats: [
          lesson(L('أين يفقد المتحكم التناسبي الاستقرار؟ لا تحتاج إلى تجربة لتعرف: يكفيك الجذر حين يقع على المحور التخيلي.', 'Where does the proportional controller lose stability? You do not need an experiment to find out: it is enough to find the root when it lies on the imaginary axis.'), ROUTH_LESSON),
          numeric({
            record: 'prediction',
            say: L('العوسق بمتحكم تناسبي وحده. تنبّأ قبل الطيران أين يفقد استقراره.', 'Kestrel with a proportional controller alone. Before flying, predict where it loses stability.'),
            question: L('بشرط Routh، تنبّأ بالكسب الحرج $K_u$ (للنموذج المستمر).', 'Using the Routh condition, predict the ultimate gain $K_u$ (for the continuous model).'),
            value: () => droneRouthKp(DRONE_P), tol: { rel: 0.03 }, unit: 'N/m',
            hints: () => [L('كثيرة الحدود المميزة: $m\\tau s^3 + (m + b\\tau)s^2 + bs + K_p$.', 'The characteristic polynomial: $m\\tau s^3 + (m + b\\tau)s^2 + bs + K_p$.'), L('مستقرة ما دام $(m + b\\tau)\\,b > m\\tau\\,K_p$.', 'Stable as long as $(m + b\\tau)\\,b > m\\tau\\,K_p$.')],
            solution: (ctx, v) => `$K_u = \\dfrac{b(m + b\\tau)}{m\\tau} = \\dfrac{1.2 \\times 1.096}{0.08} = ${v.toFixed(2)}\\,\\mathrm{N/m}$.`,
          }),
          fly({
            say: L('امتحِن تنبؤك. يحوم العوسق ثم يُدفع 10 cm، وهي دفعةٌ يسيرة لا يبلغ بها المحرك حدّيه. طِر مرةً تحت تنبؤك بقليل، ومرةً فوقه بقليل.', 'Test your prediction. Kestrel hovers and then gets a 10 cm nudge, small enough that the motor never reaches its limits. Fly once just below your prediction, and once just above.'),
            objective: L('طيرةٌ يضمحل اهتزازها مع $K_p \\ge 14$، وأخرى ينمو اهتزازها مع $K_p \\le 18$.', 'One flight whose oscillation decays with $K_p \\ge 14$, and another whose oscillation grows with $K_p \\le 18$.'),
            setup: () => ({ cfg: nudgeCfg(15), scene: scene({ yMin: 1.4, yMax: 2.8 }), params: [{ id: 'Kp', min: 10, max: 20, step: 0.5 }], panels: ['height', 'thrust'] }),
            check: (run, ctx) => {
              const tr = swingTrend(run); const kp = run.cfg.ctrl.Kp;
              ctx.store.seen = ctx.store.seen || {};
              if (!tr.grows && kp >= 14) ctx.store.seen.below = kp;
              if (tr.grows && kp <= 18) ctx.store.seen.above = kp;
              const ok = ctx.store.seen.below != null && ctx.store.seen.above != null;
              return { ok, pending: !ok, msg: L(`$K_p = ${kp}$: سعة الاهتزاز ${(tr.a1 * 100).toFixed(1)} cm في أوله و${(tr.a2 * 100).toFixed(1)} cm في آخره، فهو ${tr.grows ? '**ينمو**' : 'يضمحل'}. ${ok ? `حصرتَ الحد بين ${ctx.store.seen.below} و${ctx.store.seen.above}.` : ctx.store.seen.below != null ? 'ابحث الآن عن كسبٍ ينمو معه.' : ctx.store.seen.above != null ? 'ابحث الآن عن كسبٍ يضمحل معه.' : ''}`, `$K_p = ${kp}$: oscillation amplitude ${(tr.a1 * 100).toFixed(1)} cm at the start and ${(tr.a2 * 100).toFixed(1)} cm at the end, so it ${tr.grows ? '**grows**' : 'decays'}. ${ok ? `You have bracketed the boundary between ${ctx.store.seen.below} and ${ctx.store.seen.above}.` : ctx.store.seen.below != null ? 'Now find a gain at which it grows.' : ctx.store.seen.above != null ? 'Now find a gain at which it decays.' : ''}`) };
            },
            record: 'control',
          }),
          predict({
            id: 'sampled', askBefore: true,
            say: L('صار المتحكم لا يحدّث أمره إلا كل $h = 0.05\\,\\mathrm{s}$. الدفعة نفسها، و$K_p = 13$، وهو دون 16.44 التي تنبأ بها شرط Routh بفسحة.', 'Now the controller updates its command only every $h = 0.05\\,\\mathrm{s}$. Same nudge, and $K_p = 13$, comfortably below the 16.44 that the Routh condition predicted.'),
            setup: () => ({ cfg: nudgeCfg(13, 0.05), scene: scene({ yMin: 1.2, yMax: 3 }), panels: ['height', 'thrust'] }),
            question: L('ماذا يفعل الاهتزاز؟', 'What will the oscillation do?'),
            options: [{ id: 'decay', text: L('يضمحل: 13 دون الكسب الحرج', 'Decay: 13 is below the ultimate gain') }, { id: 'grow', text: L('ينمو', 'Grow') }],
            outcome: (run) => (swingTrend(run).grows ? 'grow' : 'decay'),
            reveal: (ctx, run) => { const tr = swingTrend(run); return L(`سعة الاهتزاز ${(tr.a1 * 100).toFixed(1)} cm في أوله و${(tr.a2 * 100).toFixed(1)} cm في آخره. وتحليل الحلقة المأخوذة عيّناتها يضع الحد عند ${criticalKp('drone', DRONE_P, { Kp: 1, h: 0.05 }, { discrete: true }).toFixed(2)} N/m مع $h = 0.05\\,\\mathrm{s}$ (وعند ${criticalKp('drone', DRONE_P, { Kp: 1, h: 0.01 }, { discrete: true }).toFixed(2)} مع $h = 0.01\\,\\mathrm{s}$)، لا عند 16.44.`, `Oscillation amplitude ${(tr.a1 * 100).toFixed(1)} cm at the start and ${(tr.a2 * 100).toFixed(1)} cm at the end. Analysis of the sampled loop puts the boundary at ${criticalKp('drone', DRONE_P, { Kp: 1, h: 0.05 }, { discrete: true }).toFixed(2)} N/m with $h = 0.05\\,\\mathrm{s}$ (and at ${criticalKp('drone', DRONE_P, { Kp: 1, h: 0.01 }, { discrete: true }).toFixed(2)} with $h = 0.01\\,\\mathrm{s}$), not at 16.44.`); },
          }),
          choice({
            question: L('لماذا ينخفض حدّ الاستقرار مع أخذ العيّنات؟', 'Why does sampling lower the stability boundary?'),
            options: [{ id: 'hold', text: L('إمساك الأمر بين العيّنات يعمل عمل تأخرٍ قدره $h/2$ تقريبًا، فيزيد تأخر الطور عند تردد الاهتزاز', 'Holding the command between samples acts like a delay of about $h/2$, which adds phase lag at the oscillation frequency') }, { id: 'noise', text: L('أخذ العيّنات يضيف ضجيجًا', 'Sampling adds noise') }, { id: 'gain', text: L('أخذ العيّنات يرفع كسب المنظومة', 'Sampling raises the plant gain') }],
            answer: 'hold',
            feedback: (ctx, id) => {
              if (id !== 'hold') return L('انظر في الكسب: لم يتغير. الفرق في التوقيت.', 'Look at the gain: it did not change. The difference is in the timing.');
              const kd = criticalKp('drone', DRONE_P, { Kp: 1, h: 0.05 }, { discrete: true });
              const kdel = criticalKp('drone', DRONE_P, { Kp: 1, Ki: 0, Kd: 0, h: 0.01 }, { delay: 0.025 });
              return L(`نعم. عند $\\omega \\approx 3.9\\,\\mathrm{rad/s}$ يكلّف تأخرُ $h/2 = 0.025\\,\\mathrm{s}$ نحو ${(3.87 * 0.025 * 180 / Math.PI).toFixed(1)}° من الطور، فيهبط الكسب الحرج من 16.44 إلى ${kd.toFixed(2)} N/m، أي بنحو ${((1 - kd / 16.44) * 100).toFixed(0)} %. والحلقة المستمرة مع تأخرٍ خالص قدره 0.025 s تعطي ${kdel.toFixed(2)} N/m: تكاد تطابقه.`, `Yes. At $\\omega \\approx 3.9\\,\\mathrm{rad/s}$ a delay of $h/2 = 0.025\\,\\mathrm{s}$ costs about ${(3.87 * 0.025 * 180 / Math.PI).toFixed(1)}° of phase, so the ultimate gain drops from 16.44 to ${kd.toFixed(2)} N/m, about ${((1 - kd / 16.44) * 100).toFixed(0)} % lower. The continuous loop with a pure 0.025 s delay gives ${kdel.toFixed(2)} N/m: almost the same.`);
            },
          }),
        ],
      },
      {
        id: 'c10-transfer', title: L('هيكلٌ آخر', 'Another airframe'),
        vars: (rng) => ({ m: Math.round((0.8 + rng.next() * 0.8) * 100) / 100, b: Math.round((0.8 + rng.next() * 1.0) * 100) / 100, tau: Math.round((0.05 + rng.next() * 0.1) * 1000) / 1000 }),
        explain: { show: () => L('$K_u = \\dfrac{b(m + b\\tau)}{m\\tau}$ لكل هيكلٍ من هذا الشكل.', '$K_u = \\dfrac{b(m + b\\tau)}{m\\tau}$ for every airframe of this form.'), derive: [L('شرط Routh نفسه، وإنما تتغير الأعداد.', 'The same Routh condition; only the numbers change.')] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => L(`حالة جديدة: هيكل شحنٍ فيه $m = ${ctx.vars.m}\\,\\mathrm{kg}$ و$b = ${ctx.vars.b}\\,\\mathrm{N\\cdot s/m}$، وتأخر محركه $\\tau = ${ctx.vars.tau}\\,\\mathrm{s}$.`, `New case: a cargo airframe with $m = ${ctx.vars.m}\\,\\mathrm{kg}$ and $b = ${ctx.vars.b}\\,\\mathrm{N\\cdot s/m}$, and motor lag $\\tau = ${ctx.vars.tau}\\,\\mathrm{s}$.`),
            question: L('تنبّأ بكسبه الحرج تحت التحكم التناسبي في النموذج المستمر.', 'Predict its ultimate gain under proportional control, in the continuous model.'),
            value: (ctx) => criticalKp('drone', { m: ctx.vars.m, b: ctx.vars.b, tau: ctx.vars.tau, g: G }, { Kp: 1, Ki: 0, Kd: 0, h: 0.01 }), tol: { rel: 0.04 }, unit: 'N/m',
            hints: () => ['$K_u = \\dfrac{b(m + b\\tau)}{m\\tau}$.'],
            solution: (ctx, v) => L(`$\\dfrac{${ctx.vars.b} \\times (${ctx.vars.m} + ${ctx.vars.b} \\times ${ctx.vars.tau})}{${ctx.vars.m} \\times ${ctx.vars.tau}} = ${v.toFixed(2)}\\,\\mathrm{N/m}$، ويوافقه تحليل الأقطاب.`, `$\\dfrac{${ctx.vars.b} \\times (${ctx.vars.m} + ${ctx.vars.b} \\times ${ctx.vars.tau})}{${ctx.vars.m} \\times ${ctx.vars.tau}} = ${v.toFixed(2)}\\,\\mathrm{N/m}$, and the pole analysis agrees.`),
          }),
        ],
      },
    ],
  },

  {
    id: 'ch11', num: 11, title: L('طيف العاصفة', 'The storm spectrum'), place: L('فجّ العاصفة', 'Storm gap'), skill: L('الاستجابة الترددية، ومخطط بودي، وعرض النطاق، وهامشا الكسب والطور، ودالة الحساسية $S$ والدالة المتمّمة $T$.', 'Frequency response, Bode plots, bandwidth, gain and phase margins, the sensitivity function $S$ and the complementary function $T$.'),
    missions: [
      {
        id: 'c11-spectrum', title: L('أيُّ الهبّات تنفذ؟', 'Which gusts get through?'),
        explain: {
          show: (c, s) => L(`الحمل الآن ${sgnN(s.load, 2)} N.`, `Load now ${sgnN(s.load, 2)} N.`),
          derive: [
            ...FREQ_LESSON,
            L(R`والتكامل يصغّر $|S|$ عند الترددات المنخفضة (لأن $|L|$ فيها كبير جدًا)، وقصور العوسق يصغّر $|G_F|$ عند الترددات العالية، وبينهما تنفذ الهبّات. وانتبه: $G_F$ نفسه فيه مكامل يكبّر الترددات المنخفضة، فلا يغلبه التكامل إلا تحت تردد يحدده $K_i$.`, R`The integral makes $|S|$ small at low frequencies (because $|L|$ is very large there), and Kestrel’s inertia makes $|G_F|$ small at high frequencies; between them, gusts get through. Note: $G_F$ itself contains an integrator that amplifies low frequencies, so the controller’s integral wins only below a frequency set by $K_i$.`),
          ],
        },
        beats: [
          predict({
            id: 'storm', askBefore: true,
            say: L('فجّ العاصفة يدفع موجاتٍ. الضبط: $K_p = 8$، $K_i = 2$، $K_d = 3$. وقد تأتي هبّةٌ جيبية سعتها ±2 N بطيئةً (0.05 Hz)، أو بتردد 0.3 Hz، أو سريعة (3 Hz).', 'The storm gap pushes in waves. The tune: $K_p = 8$, $K_i = 2$, $K_d = 3$. A sinusoidal gust of ±2 N can come slowly (0.05 Hz), at 0.3 Hz, or fast (3 Hz).'),
            setup: () => ({ cfg: stormCfg(0.3), scene: scene({ time: 'storm', yMin: 1.4, yMax: 2.6 }), panels: ['height', 'thrust'] }),
            question: L('أيّ تردد يهزّ العوسق أشد؟', 'Which frequency shakes Kestrel the most?'),
            options: [{ id: '0.05', text: L('موجاتٌ بطيئة، 0.05 Hz', 'Slow waves, 0.05 Hz') }, { id: '0.3', text: L('متوسطة، 0.3 Hz', 'Medium, 0.3 Hz') }, { id: '3', text: L('سريعة، 3 Hz', 'Fast, 3 Hz') }],
            outcome: () => { const a = ['0.05', '0.3', '3'].map((f) => [f, ampOf(flyNow(stormCfg(Number(f))))]); return a.sort((x, y) => y[1] - x[1])[0][0]; },
            reveal: () => { const a = [0.05, 0.3, 3].map((f) => `${f} Hz: ±${(ampOf(flyNow(stormCfg(f))) * 100).toFixed(1)} cm`); return L(`الاهتزاز المقيس: ${a.join('، ')}. التكامل يصدّ الموجات البطيئة، وصدّ هنا عند 0.05 Hz شيئًا يسيرًا. والسريعة يرشّحها قصور العوسق فلا يكاد يتحرك. وأشدّها نفاذًا ما بينهما.`, `Measured oscillation: ${a.join(', ')}. The integral rejects slow waves, and here at 0.05 Hz it rejected a little. Fast ones are filtered out by Kestrel’s inertia, so it barely moves. What gets through most is in between.`); },
          }),
          lesson(L('رأيتَ أن التردد يحكم ما ينفذ. هذه الأداة التي تحسبه قبل الطيران: الاستجابة الترددية.', 'You saw that frequency decides what gets through. Here is the tool that computes it before you fly: the frequency response.'), FREQ_LESSON),
          fly({
            say: L('ارسم الطيف بنفسك. غيّر تردد الهبّة، وطِر، وانظر كيف تقع نقاطك المقيسة على منحنى بودي للمقدار $|G_F S|$، أي من الحمل إلى الارتفاع.', 'Map the spectrum yourself. Change the gust frequency, fly, and watch how your measured points land on the Bode curve of $|G_F S|$, from load to height.'),
            objective: L('طِر بثلاثة ترددات في الأقل، أعلاها عشرة أضعاف أدناها في الأقل.', 'Fly at least three frequencies, the highest at least ten times the lowest.'),
            setup: () => ({ cfg: stormCfg(0.1), scene: scene({ time: 'storm', yMin: 1.4, yMax: 2.6 }), params: ['fdist'], panels: ['height', 'thrust'], mutate: sineMutate }),
            extraUI: (api) => liveBode(api, { f: () => api.fv.currentCfg().meta?.f ?? 0.3 }),
            check: (run, ctx) => {
              const f = run.cfg.meta.f, amp = ampOf(run);
              const pts = ctx.store.points = (ctx.store.points || []).filter((p) => p.f !== f).concat([{ f, amp }]);
              const bd = bode('drone', DRONE_P, run.cfg.ctrl, { wMin: 2 * Math.PI * f, wMax: 2 * Math.PI * f * 1.0001, n: 2 })[0];
              const fs = pts.map((p) => p.f); const span = Math.max(...fs) / Math.min(...fs);
              const ok = pts.length >= 3 && span >= 10;
              return { ok, pending: !ok, msg: L(`${f} Hz: المقيس ±${(amp * 100).toFixed(2)} cm، ومنحنى بودي يتنبأ بـ ±${(2 * bd.magYd * 100).toFixed(2)} cm. الترددات التي طرتَ بها: ${fs.sort((a, b) => a - b).join('، ')} Hz${ok ? '.' : '، فواصِل.'}`, `${f} Hz: measured ±${(amp * 100).toFixed(2)} cm, and the Bode curve predicts ±${(2 * bd.magYd * 100).toFixed(2)} cm. Frequencies flown: ${fs.sort((a, b) => a - b).join(', ')} Hz${ok ? '.' : '; keep going.'}`) };
            },
          }),
          numeric({
            question: L('من منحنى بودي للمقدار $|G_F S|$ في هذا الضبط: عند أي تردد (بالهرتز) تهزّ الهبّاتُ العوسقَ أشد؟', 'From the Bode curve of $|G_F S|$ for this tune: at what frequency (in hertz) do gusts shake Kestrel the most?'),
            value: () => { const pts = bode('drone', DRONE_P, { Kp: 8, Ki: 2, Kd: 3, Tf: 0.04, h: 0.01 }, { wMin: 0.1, wMax: 100, n: 600 }); const best = pts.reduce((a, p) => (p.magYd > a.magYd ? p : a)); return best.w / (2 * Math.PI); },
            tol: { rel: 0.3 }, unit: 'Hz', digits: 2,
            hints: () => { const pts = bode('drone', DRONE_P, { Kp: 8, Ki: 2, Kd: 3, Tf: 0.04, h: 0.01 }, { wMin: 0.1, wMax: 100, n: 600 }); const at = (f) => pts.reduce((a, p) => (Math.abs(p.w - 2 * Math.PI * f) < Math.abs(a.w - 2 * Math.PI * f) ? p : a)).magYd; return [L('ابحث عن قمة المنحنى البرتقالي الذي رسمتَه في الطيرة السابقة، واقرأ $\\omega$ بالراديان في الثانية، ثم اقسمه على $2\\pi$.', 'Find the peak of the orange curve you drew in the previous flight, read $\\omega$ in radians per second, then divide by $2\\pi$.'), L(`قيم $|G_F S|$ من المنحنى نفسه، بالسنتيمتر لكل نيوتن: ${[0.05, 0.1, 0.15, 0.2, 0.3, 0.6, 1.2, 3].map((f) => `${f} Hz: ${(at(f) * 100).toFixed(2)}`).join('، ')}.`, `Values of $|G_F S|$ from the same curve, in centimetres per newton: ${[0.05, 0.1, 0.15, 0.2, 0.3, 0.6, 1.2, 3].map((f) => `${f} Hz: ${(at(f) * 100).toFixed(2)}`).join(', ')}.`)]; },
            solution: (ctx, v) => L(`القمة قرب ${v.toFixed(2)} Hz، أي $\\omega = ${(v * 2 * Math.PI).toFixed(2)}\\,\\mathrm{rad/s}$.`, `The peak is near ${v.toFixed(2)} Hz, that is $\\omega = ${(v * 2 * Math.PI).toFixed(2)}\\,\\mathrm{rad/s}$.`),
          }),
        ],
      },
      {
        id: 'c11-tradeoff', title: L('الصدّ والضجيج والمتانة', 'Rejection, noise and robustness'),
        explain: {
          show: (c, s) => L(`الأمر ${fmtN(s.u, 2)} N.`, `Command ${fmtN(s.u, 2)} N.`),
          derive: MARGIN_LESSON,
        },
        beats: [
          lesson(L('ولا يكفي أن تصدّ الهبّات. هذه المقاييس الثلاثة التي يحكم بها كبير المهندسين على الضبط: الحساسية، والضجيج، والهامشان.', 'Rejecting gusts is not enough. Here are the three measures the chief engineer uses to judge a tune: sensitivity, noise, and the two margins.'), MARGIN_LESSON),
          fly({
            say: L('دافِع عن الموازنة: عاصفة ±2 N بتردد 0.3 Hz، ومقياس ارتفاعٍ ضجيجه 1 cm، وقاعدة المتانة عند كبير المهندسين.', 'Defend the trade-off: a ±2 N storm at 0.3 Hz, an altimeter with 1 cm of noise, and the chief engineer’s robustness rule.'),
            objective: L('الاهتزاز عند 0.3 Hz ≤ ±20 cm · ضجيج الأمر (انحرافه المعياري) ≤ 2.1 N · الحساسية القصوى $M_s \\le 1.7$.', 'Oscillation at 0.3 Hz ≤ ±20 cm · command noise (standard deviation) ≤ 2.1 N · maximum sensitivity $M_s \\le 1.7$.'),
            setup: () => ({ cfg: stormCfg(0.3, { Kp: 4, Ki: 0.5, Kd: 2 }, { noise: 0.01 }), scene: scene({ time: 'storm', yMin: 1.2, yMax: 2.8 }), params: [{ id: 'Kp', min: 4, max: 16, step: 1 }, { id: 'Ki', min: 0, max: 8, step: 1 }, { id: 'Kd', min: 1, max: 6, step: 0.5 }], panels: ['height', 'terms', 'thrust'], mutate: sineMutate }),
            extraUI: (api) => liveBode(api, { key: 'magS', label: '|S|', f: 0.3 }),
            check: (run) => {
              const amp = ampOf(run); const sd = M.stdIn(run.log, 'u', 4, run.cfg.duration); const mg = margins('drone', DRONE_P, run.cfg.ctrl);
              const fails = [];
              if (amp > 0.2) fails.push(L(`الاهتزاز ±${(amp * 100).toFixed(1)} cm`, `oscillation ±${(amp * 100).toFixed(1)} cm`));
              if (sd > 2.1) fails.push(L(`ضجيج الأمر ${sd.toFixed(2)} N`, `command noise ${sd.toFixed(2)} N`));
              if (mg.Ms > 1.7) fails.push(L(`$M_s = ${mg.Ms.toFixed(2)}$ (هشّ)`, `$M_s = ${mg.Ms.toFixed(2)}$ (fragile)`));
              return { ok: !fails.length, msg: L(`الاهتزاز ±${(amp * 100).toFixed(1)} cm، وضجيج الأمر ${sd.toFixed(2)} N، و$M_s = ${mg.Ms.toFixed(2)}$، وهامش الطور ${mg.pm.toFixed(0)}°.${fails.length ? ` تجاوز الحد: ${fails.join('، ')}.` : ''}`, `Oscillation ±${(amp * 100).toFixed(1)} cm, command noise ${sd.toFixed(2)} N, $M_s = ${mg.Ms.toFixed(2)}$, phase margin ${mg.pm.toFixed(0)}°.${fails.length ? ` Over the limit: ${fails.join(', ')}.` : ''}`) };
            },
            record: 'control', compare: { r1: 2 },
          }),
          choice({
            question: (ctx) => { const r = ctx.lastRun; const c = r?.cfg?.ctrl ?? { Kp: 12, Ki: 4, Kd: 4 }; const hot = { ...c, Kp: c.Kp + 4, Ki: c.Ki + 2 }; const mg = margins('drone', DRONE_P, hot); return L(`يقترح أحدهم أن ترفع $K_p$ بمقدار 4 و$K_i$ بمقدار 2 فوق ضبطك ليصغر الاهتزاز أكثر. فيعطي التحليل لذلك $M_s = ${mg.Ms.toFixed(2)}$ وهامش طورٍ ${mg.pm.toFixed(0)}°. فبمَ تجيبه؟`, `Someone suggests raising $K_p$ by 4 and $K_i$ by 2 above your tune to shrink the oscillation further. The analysis gives that $M_s = ${mg.Ms.toFixed(2)}$ and a phase margin of ${mg.pm.toFixed(0)}°. What do you answer?`); },
            options: [{ id: 'trade', text: L('يصغر الاهتزاز وتضعف المتانة: خطأٌ يسير في النموذج أو تأخرٌ زائد قد يجعل الحلقة ترنّ أو تفقد استقرارها', 'The oscillation shrinks but robustness drops: a small model error or extra delay could make the loop ring or lose stability') }, { id: 'free', text: L('افعل: الكسب الأكبر خيرٌ دائمًا', 'Do it: more gain is always better') }, { id: 'noeffect', text: L('لن يتغير الاهتزاز', 'The oscillation will not change') }],
            answer: 'trade',
            feedback: (ctx, id) => (id === 'trade' ? L('هذه هي الموازنة: صدّ الهبّة عند 0.3 Hz يُشترى بحساسيةٍ أعلى قرب تردد العبور. والهامش تأمينك من خطأ النموذج.', 'That is the trade-off: rejecting the gust at 0.3 Hz is bought with higher sensitivity near the crossover frequency. The margin is your insurance against model error.') : L('انظر في الهامشين: سرير الماء يرفع $|S|$ قرب تردد العبور.', 'Look at the margins: the waterbed raises $|S|$ near the crossover frequency.')),
          }),
        ],
      },
      {
        id: 'c11-margin', title: L('كم تأخرًا يحتمل؟', 'How much delay can it take?'),
        vars: (rng) => ({ Kp: [6, 8, 10][rng.int(0, 2)], Kd: [2.5, 3, 3.5][rng.int(0, 2)] }),
        explain: {
          show: () => L('التأخر الذي تحتمله الحلقة: $\\theta_{\\max} = \\varphi_m/\\omega_c$.', 'The delay the loop can take: $\\theta_{\\max} = \\varphi_m/\\omega_c$.'),
          derive: [
            L(R`التأخر الخالص $\theta$ يضرب $L$ في $e^{-i\omega\theta}$: طوله 1 فلا يغيّر $|L|$، وزاويته $-\omega\theta$ فيؤخر الطور. وعند تردد العبور تحتمل الحلقة تأخرًا في الطور يساوي هامش الطور:`, R`A pure delay $\theta$ multiplies $L$ by $e^{-i\omega\theta}$: its length is 1, so it does not change $|L|$, and its angle is $-\omega\theta$, so it delays the phase. At the crossover frequency, the loop can take a phase lag equal to the phase margin:`),
            R`$$\theta_{\max} = \frac{\varphi_m\ (\mathrm{rad})}{\omega_c}$$`,
            L(R`وهذا الحد دقيقٌ للحلقة المستمرة إذا عبر $|L|$ الواحدَ مرةً واحدة، لأن التأخر لا يغيّر $|L|$ فلا يتحرك $\omega_c$. وفي الطيران يختلف قليلًا: المتحكم رقمي يضيف نحو $h/2$، والتأخر يُقرَّب إلى عدد صحيح من العيّنات.`, R`This limit is exact for the continuous loop if $|L|$ crosses one only once, because the delay does not change $|L|$, so $\omega_c$ does not move. In flight it differs a little: the controller is digital and adds about $h/2$, and the delay is rounded to a whole number of samples.`),
          ],
        },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => L(`حالة جديدة: ضبط PD فيه $K_p = ${ctx.vars.Kp}$ و$K_d = ${ctx.vars.Kd}$. وتذكّر: التأخر $\\theta$ لا يغيّر سعة الجيب، ويؤخر طوره $\\omega\\theta$ راديانًا.`, `New case: a PD tune with $K_p = ${ctx.vars.Kp}$ and $K_d = ${ctx.vars.Kd}$. Remember: a delay $\\theta$ does not change a sine’s amplitude; it delays its phase by $\\omega\\theta$ radians.`),
            question: (ctx) => { const mg = margins('drone', DRONE_P, { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Tf: 0.04, h: 0.01 }); return L(`يعطي تحليل المختبر هامش طورٍ ${mg.pm.toFixed(1)}° عند $\\omega_c = ${mg.wc.toFixed(2)}\\,\\mathrm{rad/s}$. قدّر أكبر تأخرٍ للمرحِّل (بالثواني) قبل أن تفقد الحلقة استقرارها.`, `The Lab’s analysis gives a phase margin of ${mg.pm.toFixed(1)}° at $\\omega_c = ${mg.wc.toFixed(2)}\\,\\mathrm{rad/s}$. Estimate the largest relay delay (in seconds) before the loop loses stability.`); },
            value: (ctx) => { const mg = margins('drone', DRONE_P, { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Tf: 0.04, h: 0.01 }); return (mg.pm * Math.PI / 180) / mg.wc; },
            tol: { rel: 0.05 }, unit: 's', digits: 3,
            hints: () => [L('حوِّل الدرجات إلى راديان (اضرب في $\\pi/180$)، ثم اقسم على $\\omega_c$.', 'Convert degrees to radians (multiply by $\\pi/180$), then divide by $\\omega_c$.')],
            solution: (ctx, v) => `$\\theta_{\\max} \\approx ${v.toFixed(3)}\\,\\mathrm{s}$.`,
            after: (ctx, v) => { const c = (d) => drone({ ctrl: { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Ki: 0 }, target: { r0: 2.1 }, init: { y: 2, Fmatch: true }, duration: 20, actuator: { delay: Math.round(d * 100) / 100 } }); const lo = swingTrend(flyNow(c(v * 0.8))), hi = swingTrend(flyNow(c(v * 1.25))); return L(`امتُحن في الطيران: مع تأخر ${(Math.round(v * 0.8 * 100) / 100).toFixed(2)} s ${lo.grows ? 'ينمو' : 'يضمحل'} الاهتزاز، ومع ${(Math.round(v * 1.25 * 100) / 100).toFixed(2)} s ${hi.grows ? 'ينمو' : 'يضمحل'}.`, `Tested in flight: with a ${(Math.round(v * 0.8 * 100) / 100).toFixed(2)} s delay the oscillation ${lo.grows ? 'grows' : 'decays'}, and with ${(Math.round(v * 1.25 * 100) / 100).toFixed(2)} s it ${hi.grows ? 'grows' : 'decays'}.`); },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch12', num: 12, title: L('كبير المهندسين', 'The chief engineer'), place: L('مستشفى القمة', 'Summit hospital'), skill: L('التحكم المتتالي، وجدولة الكسب، والنقل بلا صدمة من اليدوي إلى الآلي، ومعرفة متى يكفي متحكمٌ أبسط.', 'Cascade control, gain scheduling, bumpless transfer from manual to automatic, and knowing when a simpler controller is enough.'),
    missions: [
      {
        id: 'c12-cascade', title: L('حلقتان', 'Two loops'),
        explain: {
          show: (c, s) => s.vRef != null ? L(`الحلقة الخارجية تطلب ${sgnN(s.vRef, 2)} m/s، والعوسق يتحرك بـ ${sgnN(s.v, 2)} m/s.`, `The outer loop asks for ${sgnN(s.vRef, 2)} m/s, and Kestrel moves at ${sgnN(s.v, 2)} m/s.`) : L(`حلقة واحدة: الحد التناسبي ${sgnN(s.P, 2)} N، والتفاضلي ${sgnN(s.D, 2)} N.`, `Single loop: proportional term ${sgnN(s.P, 2)} N, derivative term ${sgnN(s.D, 2)} N.`),
          derive: [
            L(R`**التحكم المتتالي** (cascade control): الحلقة الخارجية تحوّل خطأ الارتفاع إلى سرعة صعودٍ مطلوبة، مقصوصةً إلى $\pm v_{\max}$، والحلقة الداخلية تحوّل خطأ السرعة إلى دفع بمتحكم PI:`, R`**Cascade control:** the outer loop turns the height error into a requested climb speed, clipped to $\pm v_{\max}$, and the inner loop turns the speed error into thrust with a PI controller:`),
            R`$$\begin{aligned}v_{ref} &= \operatorname{sat}_{\pm v_{\max}}\big(K_{po}\,e\big)\\ u &= u_0 + K_{pv}\,(v_{ref} - \hat v) + K_{iv}\int (v_{ref} - \hat v)\,dt\end{aligned}$$`,
            L(R`فالقيد حدُّ سرعةٍ تقوله بلغة الفيزياء، والتكامل الداخلي يحمل وزن الطرد، فلا تحتاج الحلقة الخارجية إلى ذاكرة.`, R`So the constraint is a speed limit stated in physical terms, and the inner integral carries the parcel’s weight, so the outer loop needs no memory.`),
            L(R`**قواعد الكتاب للمتغير الثانوي:** صلةٌ واضحة بينه وبين المتغير الأساسي، وأن تقع الاضطرابات المهمة داخل الحلقة الداخلية، وأن تكون الداخلية أسرع من الخارجية بوضوح (يقترح الكتاب أن يكون متوسط زمن المكوث في الخارجية خمسة أضعافه في الداخلية في الأقل)، وأن تحتمل الداخلية كسبًا عاليًا. وتُضبط الداخلية أولًا والخارجية في اليدوي، ثم تُضبط الخارجية.`, R`**The book’s rules for the secondary variable:** a clear relation between it and the primary variable; the important disturbances should enter inside the inner loop; the inner loop should be clearly faster than the outer one (the book suggests the average residence time of the outer loop be at least five times that of the inner loop); and the inner loop should tolerate a high gain. Tune the inner loop first, with the outer loop in manual, then tune the outer loop.`),
            L(R`وينبّه الكتاب: إذا كانت المرحلة الخارجية مكاملًا، والارتفاع تكامل السرعة، فالتكامل في الحلقة الداخلية فيه حدٌّ تناسبي على الارتفاع، لأن $\int \hat v\,dt = y$. فيلزم عندئذ خفض $K_{po}$. وهو هنا مقبول لأنه يحمل الوزن.`, R`The book warns: if the outer stage is an integrator (height is the integral of speed), the integral in the inner loop contains a proportional term on height, because $\int \hat v\,dt = y$. Then $K_{po}$ must be lowered. Here it is acceptable, because it carries the weight.`),
          ],
        },
        beats: [
          fly({
            say: L('يريد مستشفى القمة صعودًا 6 m بطردٍ وزنه 0.3 kg، ولقاحُه لا يحتمل سرعةً فوق 2 m/s. قارِن PID المفرد بالتحكم المتتالي (cascade control)، وفيه حلقةٌ خارجية تطلب سرعةً وحلقةٌ داخلية تمسكها.', 'The summit hospital wants a 6 m climb with a 0.3 kg parcel, and its vaccine cannot take a speed above 2 m/s. Compare the single PID with cascade control, where an outer loop requests a speed and an inner loop holds it.'),
            objective: L('سرعة الصعود ≤ 2.0 m/s · التجاوز ≤ 0.1 m · الثبات عند 6 ± 0.1 m ثانيةً كاملة قبل 7 s.', 'Climb speed ≤ 2.0 m/s · overshoot ≤ 0.1 m · hold 6 ± 0.1 m for a full second before 7 s.'),
            setup: () => ({ cfg: climbCfg(), scene: scene({ time: 'day', yMin: -0.4, yMax: 7.5, band: { half: 0.1 }, deadline: 7 }), choices: ['structure'], params: [{ id: 'vMax', min: 0.5, max: 4, step: 0.25 }, { id: 'KpO', min: 0.5, max: 4, step: 0.5 }], panels: ['height', 'terms', 'thrust'] }),
            check: (run) => { const vmax = Math.max(...run.log.map((p) => p.v)); const os = M.peak(run.log).y - 6; const hd = M.hold(run.log, 6, 0.1, 1, 7); const ok = vmax <= 2 && os <= 0.1 && hd.ok; return { ok, holdOk: hd.ok, msg: L(`${run.cfg.ctrl.structure === 'cascade' ? 'التتالي' : 'PID المفرد'}: أعلى سرعة ${vmax.toFixed(2)} m/s، والتجاوز ${Math.max(0, os).toFixed(2)} m، و${hd.ok ? `الثبات من ${hd.start.toFixed(2)} s` : 'لا ثبات قبل 7 s'}.`, `${run.cfg.ctrl.structure === 'cascade' ? 'Cascade' : 'Single PID'}: top speed ${vmax.toFixed(2)} m/s, overshoot ${Math.max(0, os).toFixed(2)} m, ${hd.ok ? `hold from ${hd.start.toFixed(2)} s` : 'no hold before 7 s'}.`), marks: hd.ok ? [{ t: hd.start, label: L('الثبات', 'hold'), kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 6, band: 0.1 }), record: 'control', compare: { r1: 6 },
          }),
          choice({
            question: L('لماذا يفي التتالي بحدّ السرعة ولا يفي به PID المفرد؟', 'Why does the cascade meet the speed limit when the single PID does not?'),
            options: [{ id: 'clamp', text: L('حلقته الخارجية تطلب سرعة، والطلب مقصوص إلى $v_{\\max}$، ثم تمسك الحلقة الداخلية تلك السرعة', 'Its outer loop requests a speed, the request is clipped to $v_{\\max}$, and the inner loop then holds that speed') }, { id: 'gain', text: L('لأن كسوبه أصغر، لا غير', 'It simply has smaller gains') }, { id: 'ff', text: L('لأنه يستعمل التغذية الأمامية', 'It uses feedforward') }],
            answer: 'clamp',
            feedback: (ctx, id) => (id === 'clamp' ? L('نعم: القيد يسكن إشارةً أنت تتحكم فيها. وPID المفرد لا يرى إلا خطأ الارتفاع، فسرعته ما تنتجه الحركة.', 'Yes: the constraint lives on a signal you control. The single PID sees only the height error, so its speed is whatever the motion produces.') : L('قارِن الطيرتين: لا يحدّ PID المفرد سرعته إلا إذا أبطأ في كل شيء.', 'Compare the two flights: the single PID can limit its speed only by being slow at everything.')),
          }),
        ],
      },
      {
        id: 'c12-schedule', title: L('جدوِل الكسوب', 'Schedule the gains'),
        explain: {
          show: (c, s, ses) => { const k = ses?.cfg?.ctrl; const sc = s.sc ?? (k?.schedule && k.mNominal ? k.mEstimate / k.mNominal : 1); return L(`معامل الجدولة $m_{est}/m_{nom} = ${sc.toFixed(2)}$ (الكتلة المقدَّرة على الكتلة الاسمية)${k?.schedule ? '' : '، والجدولة معطّلة'}.`, `Scheduling factor $m_{est}/m_{nom} = ${sc.toFixed(2)}$ (estimated mass over nominal mass)${k?.schedule ? '' : ', and scheduling is off'}.`); },
          derive: [
            L(R`الطائرة الأثقل تتسارع بالقوة نفسها أقل: $\ddot y = F/m$. فالكسوب نفسها تعطي حلقةً أبطأ وأقل تخميدًا، ففي نموذج الكتلة والنابض من الفصول الأولى $\zeta = \frac{b + K_d}{2\sqrt{m\,K_p}}$، فإذا زادت $m$ نقص $\zeta$.`, R`A heavier aircraft accelerates less with the same force: $\ddot y = F/m$. So the same gains give a slower, less damped loop. In the mass-spring model from the early chapters, $\zeta = \frac{b + K_d}{2\sqrt{m\,K_p}}$, so when $m$ grows, $\zeta$ shrinks.`),
            L(R`**جدولة الكسب** (gain scheduling) تضرب $K_p$ و$K_i$ و$K_d$ في $m_{est}/m_{nom}$، فتسلك الحلقة مع كل حمولة السلوكَ الذي صُممت له، إن صدق التقدير. والتغذية الأمامية تحمل الوزن الزائد: $u_{ff} = m_p\,g$.`, R`**Gain scheduling** multiplies $K_p$, $K_i$ and $K_d$ by $m_{est}/m_{nom}$, so with every payload the loop behaves as it was designed to, if the estimate is right. Feedforward carries the extra weight: $u_{ff} = m_p\,g$.`),
            L(R`وفي الكتاب: متغيّرٌ مقيس يسمى **متغير الجدولة** يختار معاملات المتحكم من جدول. وهي أولى من التكيّف المستمر إذا تغيرت ديناميكا العملية تغيرًا يُتنبأ به من إشارات مقيسة: أبسط وأسرع وأمتن.`, R`In the book: a measured variable called the **scheduling variable** selects the controller parameters from a table. It is preferable to continuous adaptation when the process dynamics change in a way that can be predicted from measured signals: simpler, faster and more robust.`),
          ],
        },
        beats: [
          fly({
            say: L('تتراوح الطرود بين لا شيء و0.8 kg، والمستشفى يريد كل طردٍ على الرف سريعًا. والموزِّع يعرف كتلة كل طرد. والضبط ($K_p = 8$، $K_d = 3$، $K_i = 0$، مع تغذية أمامية للحمولة) يُحكم عليه بالطرود الثلاثة.', 'Parcels range from nothing to 0.8 kg, and the hospital wants each parcel on the ledge fast. The dispatcher knows each parcel’s mass. The tune ($K_p = 8$, $K_d = 3$, $K_i = 0$, with payload feedforward) is judged on all three parcels.'),
            objective: L('لكلٍّ من 0 و0.4 و0.8 kg: التجاوز ≤ 8 %، ويبدأ الثبات داخل 5 cm قبل 1.2 s ويدوم ثانية، في خطوة 0.5 m.', 'For each of 0, 0.4 and 0.8 kg: overshoot ≤ 8 %, and a hold within 5 cm that starts before 1.2 s and lasts a second, on a 0.5 m step.'),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 0, schedule: false }, params: { payload: 0.8 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }), scene: scene({ yMin: 1.6, yMax: 3.1 }), choices: ['schedule'], params: [{ id: 'Kd', min: 1, max: 6, step: 0.5 }], mutate: (c) => { const mp = c.params.payload; c.ctrl = { ...c.ctrl, mNominal: 1, mEstimate: 1 + mp, ff: mp * G }; } }),
            check: (run) => {
              const rs = scheduleRuns(run.cfg);
              const rows = rs.map(({ mp, run: r }) => ({ mp, os: M.overshoot(r.log, 2, 2.5), hd: M.hold(r.log, 2.5, 0.05, 1, 2.2) }));
              const ok = rows.every((r) => r.os <= 8 && r.hd.ok);
              return { ok, msg: rows.map((r) => L(`${r.mp} kg: التجاوز ${fmtN(r.os, 1)} %، و${r.hd.ok ? `الثبات من ${r.hd.start.toFixed(2)} s` : 'لم يثبت قبل 1.2 s'}`, `${r.mp} kg: overshoot ${fmtN(r.os, 1)} %, ${r.hd.ok ? `hold from ${r.hd.start.toFixed(2)} s` : 'no hold before 1.2 s'}`)).join(' · ') + (run.cfg.ctrl.schedule ? L(' (كسوب مجدولة)', ' (scheduled gains)') : L(' (كسوب ثابتة)', ' (fixed gains)')) };
            },
            record: 'control',
          }),
          choice({
            question: L('كتب الموزِّع 0.4 kg، والطرد في الحقيقة 0.8 kg. ماذا يفعل المتحكم المجدول؟', 'The dispatcher wrote 0.4 kg, but the parcel is really 0.8 kg. What does the scheduled controller do?'),
            options: [{ id: 'detuned', text: L('يسلك سلوك متحكمٍ غير مجدول ضُبط لكتلة خاطئة: تخميدٌ أقل، والتغذية الراجعة تحمل الوزن الناقص', 'It behaves like an unscheduled controller tuned for the wrong mass: less damping, and feedback carries the missing weight') }, { id: 'perfect', text: L('لا يتغير شيء: الجدولة تحصّنه', 'Nothing changes: scheduling protects it') }, { id: 'crash', text: L('يفقد استقراره في الحال', 'It loses stability at once') }],
            answer: 'detuned',
            feedback: (ctx, id) => { const c = drone({ ctrl: { Kp: 8, Kd: 3, Ki: 0, schedule: true, mNominal: 1, mEstimate: 1.4, ff: 0.4 * G }, params: { payload: 0.8 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }); const r = flyNow(c); return id === 'detuned' ? L(`أصبتَ، والمحاكاة تقول: تجاوز ${fmtN(M.overshoot(r.log, 2, 2.5), 1)} %، ويستقر دون الهدف بـ ${fmtN(M.finalError(r.log, 1), 3)} m لأنه بلا تكامل. ولا تصلح الجدولة إلا بصلاح متغير الجدولة.`, `Right, and the simulation says: overshoot ${fmtN(M.overshoot(r.log, 2, 2.5), 1)} %, and it settles ${fmtN(M.finalError(r.log, 1), 3)} m below the target because it has no integral. Scheduling is only as good as its scheduling variable.`) : L(`المحاكاة: تجاوز ${fmtN(M.overshoot(r.log, 2, 2.5), 1)} %، وخطأ نهائي ${fmtN(M.finalError(r.log, 1), 3)} m.`, `The simulation: overshoot ${fmtN(M.overshoot(r.log, 2, 2.5), 1)} %, final error ${fmtN(M.finalError(r.log, 1), 3)} m.`); },
          }),
        ],
      },
      {
        id: 'c12-handover', title: L('سلِّمه بلا صدمة', 'Hand it over without a bump'),
        explain: {
          show: (c, s) => L(`النمط ${s.mode === 'manual' ? 'يدوي' : s.mode === 'auto' ? 'آلي' : s.mode}. الأمر ${fmtN(s.u, 2)} N، والحد التكاملي ${sgnN(s.I, 2)} N.`, `Mode: ${s.mode === 'manual' ? 'manual' : s.mode === 'auto' ? 'auto' : s.mode}. Command ${fmtN(s.u, 2)} N, integral term ${sgnN(s.I, 2)} N.`),
          derive: [
            L(R`**النقل بلا صدمة** (bumpless transfer): في النمط اليدوي يتتبّع التكامل الأمرَ اليدوي: $I = u_{man} - (u_0 + u_{ff} + P + D)$. فإذا حانت لحظة التحويل ساوى الخرجُ الآليُّ الخرجَ اليدوي، فلا صدمة.`, R`**Bumpless transfer:** in manual mode the integral tracks the manual command: $I = u_{man} - (u_0 + u_{ff} + P + D)$. So at the moment of switching, the automatic output equals the manual output, and there is no bump.`),
            L(R`وبلا تتبّع يبدأ $I$ بما كان فيه (هنا صفر)، فيقفز الأمر بالفرق، وهو هنا قريبٌ من وزن الطرد $0.3 \times 9.81 = 2.94\,\mathrm{N}$.`, R`Without tracking, $I$ starts with whatever it held (here zero), so the command jumps by the difference, which here is close to the parcel weight $0.3 \times 9.81 = 2.94\,\mathrm{N}$.`),
            L(R`ويعرض الكتاب طرقًا أخرى: الصيغة التزايدية بمكاملٍ واحد للخرج تنقل بلا صدمة من نفسها. وكذلك تغيير المعاملات في أثناء العمل: يجب أن يكون المخزون هو الحد التكاملي نفسه $\int \frac{K}{T_i}\,e\,dt$، لا $\int e\,dt$ مضروبًا بعدُ في $K/T_i$، وإلا قفز الأمر كلما غُيّر الكسب. وهكذا تخزّن هذه اللعبة $I$ بالنيوتن.`, R`The book presents other methods: the incremental form, with a single integrator on the output, is bumpless by itself. The same goes for changing parameters during operation: what is stored must be the integral term itself, $\int \frac{K}{T_i}\,e\,dt$, not $\int e\,dt$ multiplied afterwards by $K/T_i$; otherwise the command jumps whenever the gain is changed. That is why this game stores $I$ in newtons.`),
          ],
        },
        beats: [
          fly({
            say: L('منقذٌ يطير العوسق بيده على ارتفاع 1.5 m حاملًا 0.3 kg، ثم يسلّمه إلى الطيار الآلي عند 3 s.', 'A rescuer flies Kestrel by hand at a height of 1.5 m, carrying 0.3 kg, then hands it over to the autopilot at 3 s.'),
            objective: L('عند التسليم: لا يقفز الدفع أكثر من 0.5 N، ويبقى العوسق داخل 5 cm.', 'At the handover: the thrust does not jump by more than 0.5 N, and Kestrel stays within 5 cm.'),
            setup: () => ({ cfg: handoverCfg(), scene: scene({ yMin: 0.8, yMax: 2.2, band: { half: 0.05 } }), choices: ['bumpless'], panels: ['height', 'terms', 'thrust'] }),
            check: (run) => { const i = run.log.findIndex((p) => p.t >= 3); const jump = Math.abs(run.log[i].u - run.log[i - 1].u); const lo = M.trough(run.log, { t0: 3 }).y, hi = M.peak(run.log, { t0: 3 }).y; const ok = jump <= 0.5 && lo >= 1.45 && hi <= 1.55; return { ok, msg: L(`قفزة الدفع عند التحويل ${jump.toFixed(2)} N، والارتفاع بعده بين ${lo.toFixed(3)} و${hi.toFixed(3)} m.`, `Thrust jump at the switch ${jump.toFixed(2)} N; height afterwards between ${lo.toFixed(3)} and ${hi.toFixed(3)} m.`), marks: [{ t: 3, label: L('التسليم', 'handover'), kind: 'switch' }] }; },
            record: 'control',
          }),
        ],
      },
      {
        id: 'c12-simplest', title: L('متحكمٌ بقدر الحاجة', 'Just enough controller'),
        vars: (rng) => ({ kind: rng.next() < 0.5 ? 'calm' : 'windy' }),
        explain: { show: () => L('لكل قطعةٍ تزيدها في المتحكم ثمن: جهد الضبط، وأبوابٌ جديدة للعطل، وأمورٌ تشرحها لمن يأتي بعدك من المهندسين.', 'Every piece you add to a controller has a price: tuning effort, new ways to fail, and more to explain to the engineers who come after you.'), derive: [L('لا يلزم التكامل إلا إذا كانت قوةٌ دائمة لا يعرفها دفع التحويم. ويستحق التتالي مكانه إذا كان في الداخل متغيرٌ يستحق أن يُقيَّد (السرعة)، أو اضطرابٌ سريع يدخل الحلقة الداخلية.', 'The integral is needed only if there is a constant force that the hover thrust does not know about. A cascade earns its place if there is an inner variable worth constraining (the speed), or a fast disturbance that enters the inner loop.')] },
        beats: [
          info({
            say: (ctx) => L(`حالة جديدة: يطلب كبير المهندسين أبسط متحكمٍ يفي بمواصفة ${ctx.vars.kind === 'calm' ? 'يومٍ هادئ' : 'يومٍ عاصف (تيارٌ هابط ثابت 1.5 N من 4 s)'}: خطوة 0.5 m، والتجاوز ≤ 10 %، والخطأ النهائي ≤ 3 cm، والثبات داخل 5 cm ثانيةً كاملة قبل 4 s.`, `New case: the chief engineer asks for the simplest controller that meets the spec for ${ctx.vars.kind === 'calm' ? 'a calm day' : 'a windy day (a constant 1.5 N downdraft from 4 s)'}: a 0.5 m step, overshoot ≤ 10 %, final error ≤ 3 cm, and a hold within 5 cm for a full second before 4 s.`),
            body: (ctx) => { const sp = archSpec(ctx.vars.kind); return [h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, L('المتحكم', 'Controller')), h('th', {}, L('التجاوز', 'Overshoot')), h('th', {}, L('الخطأ النهائي', 'Final error')), h('th', {}, L('الثبات قبل 4 s', 'Hold before 4 s')))), h('tbody', {}, ...ARCHS.map((a) => { const r = flyNow(sp.cfg(a.ctrl)); const hd = M.hold(r.log, 2.5, 0.05, 1, 4); return h('tr', {}, h('th', {}, a.text), h('td', {}, `${fmtN(M.overshoot(r.log, 2, 2.5), 1)} %`), h('td', {}, `${fmtN(M.finalError(r.log, 1) * 100, 1)} cm`), h('td', {}, hd.ok ? L(`من ${hd.start.toFixed(2)} s`, `from ${hd.start.toFixed(2)} s`) : L('لا', 'no'))); }))), h('p.small', {}, L('كل صفٍّ طيرةٌ محاكاة للمواصفة.', 'Each row is a simulated flight against the spec.'))]; },
          }),
          choice({
            record: 'transfer',
            question: L('ما أبسط متحكمٍ يفي بالمواصفة؟', 'What is the simplest controller that meets the spec?'),
            options: ARCHS.map((a) => ({ id: a.id, text: a.text })),
            answer: (ctx) => simplestPassing(ctx.vars.kind),
            feedback: (ctx, id, ans) => (id === ans ? L(`نعم. ${ans === 'pd' ? 'لا حمل دائم، فدفع التحويم مضبوط، والتكامل لا يزيد إلا خطر التجاوز.' : ans === 'pid' ? 'التيار الهابط الثابت يحتاج إلى تكامل، والتتالي لا يضيف شيئًا تطلبه هذه المواصفة.' : 'انظر في الجدول مرة أخرى.'}`, `Yes. ${ans === 'pd' ? 'There is no constant load, so the hover thrust is right, and an integral would only add overshoot risk.' : ans === 'pid' ? 'The constant downdraft needs an integral, and the cascade adds nothing this spec asks for.' : 'Look at the table again.'}`) : L('اقرأ الجدول: أيُّ الصفوف أقلها تعقيدًا وهو يفي بكل حد؟', 'Read the table: which row is the least complex and still meets every limit?')),
          }),
        ],
      },
    ],
  },
];
void clear; void fmt; void continueBtn;
