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
  return { plant: 'thermal', params: { ...p }, ctrl: { mode: 'manual', hoverBias: u0, manualDelta: 0, h: 0.5, Kp: 0, Ki: 0, Kd: 0 }, target: { r0: e.T2 }, init: { y: e.T2, T1: e.T1 }, duration: 480, physicsDt: 0.05, fineDt: 0.5, sensor: { noise }, seed, schedule: [{ t: 60, path: 'ctrl.manualDelta', value: du, label: `المدفأة من ${u0} إلى ${u0 + du} W` }], meta: { du } };
}
const fitOf = (run) => fitFOPDT(run.log, { tStep: 60, du: run.cfg.meta?.du ?? 10, key: 'ym', window: 40 });
const thermalScene = (o = {}) => scene({ time: 'night', band: { half: 0.3 }, yMin: 2, yMax: 18, ...o });
const THERMAL_PARAMS = [{ id: 'Kp', unit: 'W/K', min: 0, max: 30, step: 0.1, label: 'الكسب التناسبي للمدفأة' }, { id: 'Ki', unit: 'W/(K·s)', min: 0, max: 0.6, step: 0.005, fine: 0.001, label: 'الكسب التكاملي للمدفأة' }];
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
  if (os > 15) fails.push(`التجاوز ${fmtN(os, 1)} % (والحد 15 %)`);
  if (!st.settled || st.t - 30 > 250) fails.push(st.settled ? `استقر بعد ${(st.t - 30).toFixed(0)} s من الخطوة (والحد 250 s)` : 'لم يستقر داخل ±0.3 K قبل أن يُفتح الباب');
  if (dip > 1.2) fails.push(`برّد فتحُ الباب الصندوقَ ${fmtN(dip, 2)} K (والحد 1.2 K)`);
  return { ok: !fails.length, msg: fails.length ? fails.join('؛ ') + '.' : `التجاوز ${fmtN(os, 1)} %، واستقر بعد ${(st.t - 30).toFixed(0)} s من الخطوة، وهبط عند فتح الباب ${fmtN(dip, 2)} K.` };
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
  const cv = h('canvas.plot.square', { role: 'img', 'aria-label': 'أقطاب الحلقة المغلقة للكسوب الحالية' });
  const txt = h('p.small');
  const draw = () => {
    const cfg = api.fv.currentCfg(); const st = poleStats(cfg);
    drawPoles(cv, [{ poles: st.ps, label: '1 + C(s)G(s) = 0', color: st.slow < 0 ? PAL.ok : PAL.danger }]);
    setRich(txt, `الجزء الحقيقي لأبطأ قطب $${st.slow.toFixed(2)}\\,\\mathrm{s^{-1}}$ · أصغر نسبة تخميد $\\zeta = ${st.zeta.toFixed(2)}$. الأقطاب: $${st.ps.map(poleTex).join(',\\;\\; ')}$.`);
  };
  const off = api.fv.on('param', () => requestAnimationFrame(draw));
  api.cleanup(off);
  requestAnimationFrame(draw);
  return h('div.live-analysis', {}, cv, txt);
}
function liveBode(api, { key = 'magYd', label = '|G_F S|', f = null } = {}) {
  const cv = h('canvas.plot', { role: 'img', 'aria-label': 'الاستجابة الترددية للكسوب الحالية' });
  const txt = h('p.small');
  const draw = () => {
    const cfg = api.fv.currentCfg();
    const pts = bode('drone', { ...DRONE_P, ...cfg.params }, cfg.ctrl, { wMin: 0.1, wMax: 100, n: 240 });
    const mg = margins('drone', { ...DRONE_P, ...cfg.params }, cfg.ctrl);
    const fg = typeof f === 'function' ? f() : f;
    drawBode(cv, pts, { series: [{ key, label, color: PAL.D }, { key: 'magL', label: '|L|', color: PAL.P, dash: [5, 3] }], markers: [...(fg ? [{ w: 2 * Math.PI * fg, label: `f = ${fg} Hz`, color: PAL.target }] : []), { w: mg.wc, label: 'ωc', color: PAL.ok, row: 1 }] });
    const pm = mg.pm != null ? `$\\varphi_m = ${mg.pm.toFixed(1)}^\\circ$` : 'غير معرَّف';
    setRich(txt, `هامش الطور ${pm} عند $\\omega_c = ${mg.wc ? mg.wc.toFixed(2) : '\\text{—}'}\\,\\mathrm{rad/s}$ · هامش الكسب $A_m = ${mg.gm ? mg.gm.toFixed(2) : '\\infty'}$ · الحساسية القصوى $M_s = ${mg.Ms.toFixed(2)}$.`);
  };
  const off = api.fv.on('param', () => requestAnimationFrame(draw));
  const off2 = api.fv.on('done', () => requestAnimationFrame(draw));
  api.cleanup(off); api.cleanup(off2);
  requestAnimationFrame(draw);
  return h('div.live-analysis', {}, cv, txt);
}

// ---- chapter 11 helpers -------------------------------------------------------------------------
const sineMutate = (c) => { const f = c.meta?.f ?? 0.3; c.disturbances = [{ type: 'sine', A: c.meta?.A ?? 2, f, label: `عاصفة ${f} Hz` }]; c.duration = Math.max(20, Math.ceil(8 / f + 6)); };
const stormCfg = (f = 0.3, ctrl = { Kp: 8, Ki: 2, Kd: 3 }, o = {}) => { const c = drone({ ctrl, target: { r0: 2 }, init: { y: 2, Fmatch: true }, duration: 24, sensor: o.noise ? { noise: o.noise } : {}, seed: o.seed ?? 4, meta: { f, A: 2 } }); sineMutate(c); return c; };
const ampOf = (run) => { const f = run.cfg.meta.f; return M.sineAmplitude(run.log, f, Math.max(8, 3 / f)); };

// ---- chapter 12 helpers -------------------------------------------------------------------------
const climbCfg = (o = {}) => drone({ ctrl: { Kp: 4, Kd: 2.5, Ki: 0.5, structure: 'pid', KpO: 2, vMax: 2.5, KpV: 6, KiV: 6, ...(o.ctrl || {}) }, params: { payload: 0.3 }, target: { r0: 6 }, duration: 10 });
const scheduleRuns = (cfg) => [0, 0.4, 0.8].map((mp) => { const c = JSON.parse(JSON.stringify(cfg)); c.params = { ...c.params, payload: mp }; c.ctrl = { ...c.ctrl, mEstimate: 1 + mp, mNominal: 1, ff: mp * G }; return { mp, run: flyNow(c) }; });
const handoverCfg = (o = {}) => drone({ ctrl: { Kp: 6, Kd: 3, Ki: 2, mode: 'manual', manualDelta: 0.3 * G, bumpless: false, ...(o.ctrl || {}) }, params: { payload: 0.3 }, target: { r0: 1.5 }, init: { y: 1.5, Fmatch: true }, duration: 8, schedule: [{ t: 3, path: 'ctrl.mode', value: 'auto', label: 'يتسلّم الطيار الآلي' }] });
// The four architectures compared on a spec; returns which pass (computed).
const ARCHS = [
  { id: 'p', text: 'P وحده: $K_p = 6$', ctrl: { Kp: 6, Kd: 0, Ki: 0 } },
  { id: 'pd', text: 'PD: $K_p = 6,\\ K_d = 3$', ctrl: { Kp: 6, Kd: 3, Ki: 0 } },
  { id: 'pid', text: 'PID: $K_p = 6,\\ K_i = 2,\\ K_d = 3$', ctrl: { Kp: 6, Kd: 3, Ki: 2 } },
  { id: 'casc', text: 'تتالٍ: $K_{po} = 2,\\ K_{pv} = 6,\\ K_{iv} = 6$', ctrl: { structure: 'cascade', KpO: 2, vMax: 2.5, KpV: 6, KiV: 6 } },
];
function archSpec(kind) {
  const load = kind === 'windy' ? [{ type: 'load', t0: 4, F: 1.5 }] : [];
  return { cfg: (ctrl) => drone({ ctrl, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 10, disturbances: load }), test: (run) => M.overshoot(run.log, 2, 2.5) <= 10 && Math.abs(M.finalError(run.log, 1)) <= 0.03 && M.hold(run.log, 2.5, 0.05, 1, 4).ok };
}
const simplestPassing = (kind) => { const sp = archSpec(kind); return ARCHS.find((a) => sp.test(flyNow(sp.cfg(a.ctrl))))?.id ?? 'none'; };

// ---- shared lesson text -------------------------------------------------------------------------
const FOPDT_LESSON = [
  R`**نموذج الرتبة الأولى مع زمن ميت** (first-order plus dead time, FOPDT) يصف العملية بثلاثة أعداد: **الكسب الساكن** $K$، و**الثابت الزمني** $T$، و**الزمن الميت** $L$:`,
  R`$$T\,\dot y(t) + y(t) = K\,u(t - L)$$`,
  R`و$y$ و$u$ هنا انحرافان عن قيمتيهما قبل الخطوة. فالمخرج يتبع الدخل تبعيةَ منظومة من الرتبة الأولى، إلا أنه لا يرى الدخل إلا بعد $L$ ثانية. فإذا قفز الدخل $\Delta u$ عند $t = 0$:`,
  R`$$y(t) = K\,\Delta u\left(1 - e^{-(t - L)/T}\right),\qquad t \ge L$$`,
  R`تحقّق منه بالاشتقاق: $\dot y = \frac{K\,\Delta u}{T}\,e^{-(t-L)/T}$، فيكون $T\dot y + y = K\,\Delta u$.`,
  R`عند $t = L + T/3$ يبلغ الصعود $1 - e^{-1/3} = 0.283$ من تغيّره الكلي، وعند $t = L + T$ يبلغ $1 - e^{-1} = 0.632$. وبين اللحظتين ثلثا ثابت زمني، فإذا قرأتَ $t_{28}$ و$t_{63}$ من التسجيل (والزمن يُعدّ من لحظة الخطوة):`,
  R`$$T = \tfrac{3}{2}\,(t_{63} - t_{28}),\qquad L = t_{63} - T$$`,
  R`هذه **طريقة النقطتين**، وتُنسب إلى Smith. ويعرض كتاب Åström وHägglund طريقة المماس وطريقة 63 %، وكلها تتفق إن كانت العملية من هذا الشكل تمامًا، وتختلف إن لم تكن.`,
];

const SIMC_LESSON = [
  R`**قاعدة SIMC** وضعها Skogestad سنة 2003، وليست من كتاب Åström وHägglund. تأخذ النموذج ($K$، $T$، $L$) وعددًا واحدًا تختاره أنت: الثابت الزمني الذي تريده للحلقة المغلقة $T_{cl}$ (ويكتبه Skogestad $\tau_c$):`,
  R`$$K_c = \frac{T}{K\,(T_{cl} + L)},\qquad T_i = \min\big(T,\ 4\,(T_{cl} + L)\big)$$`,
  R`$K_c$ كسب المتحكم و$T_i$ **زمن التكامل** في الصيغة القياسية $u = K_c\big(e + \frac{1}{T_i}\int e\,dt\big)$. انظر في الوحدات: $\frac{T}{T_{cl} + L}$ بلا وحدة، فوحدة $K_c$ مقلوب وحدة $K$، أي W/K. والمعنى: كلما كبر كسب العملية صغُر كسب المتحكم، وكلما طال الزمن الميت وجب الترفّق.`,
  R`ويوصي Skogestad بـ $T_{cl} = L$: ضبطٌ مشدود يبقى متينًا، فحساسيته القصوى $M_s$ قرب 1.6 إلى 1.7 (وستعرف $M_s$ في فصل «طيف العاصفة»).`,
  R`**صلتها بالكتاب:** يعرض الكتاب «ضبط لامدا» (λ-tuning)، وفيه تُطلب حلقة مغلقة تتبع المرجع بعد الزمن الميت تبعيةَ منظومة من الرتبة الأولى ثابتها $\lambda T$. وإذا قُرِّب الزمن الميت في تلك الصيغة خرج متحكم PI كسبه $\frac{T}{K(\lambda T + L)}$ وزمن تكامله $T$، وهو كسب SIMC نفسه مع $T_{cl} = \lambda T$. وإنما زاد Skogestad حدًّا أعلى لزمن التكامل، لأن $T_i = T$ يُبطئ زوال اضطراب الحمل إذا طال $T$.`,
  R`**صيغتان للمتحكم:** متحكم هذه اللعبة متوازٍ: $u = K_p\,e + K_i\int e\,dt$. فطابِق الحدّين: $K_p = K_c$ و$K_i = K_c/T_i$. ومن أخطاء الميدان الشائعة المكلفة أن يُكتب $T_i$ في خانة $K_i$.`,
];

const TF_LESSON = [
  R`معادلتا العوسق بعد أن يلغي دفعُ التحويم الجاذبيةَ: $y$ الارتفاع فوق نقطة التحويم، و$F$ الدفع الزائد على دفع التحويم، و$u$ الأمر:`,
  R`$$m\ddot y + b\dot y = F,\qquad \tau\dot F + F = u$$`,
  R`**الخطوة الأولى: دخل أسّي.** جرّب $u = e^{st}$ و$s$ عدد ثابت. مشتقته $\dot u = s\,e^{st}$: صار الاشتقاق ضربًا في $s$. فابحث عن حلٍّ من الشكل نفسه: $F = A\,e^{st}$ و$y = G\,e^{st}$. عوِّض فتخرج معادلتان جبريتان:`,
  R`$$(\tau s + 1)\,A = 1,\qquad (ms^2 + bs)\,G = A$$`,
  R`ومنهما $G(s) = \dfrac{1}{(ms^2 + bs)(\tau s + 1)}$. هذه **دالة التحويل** (transfer function): العدد الذي تضرب به المنظومةُ الدخلَ الأسّي $e^{st}$.`,
  R`**الخطوة الثانية: كل إشارة.** الإشارات الحقيقية ليست أسّية، و**تحويل لابلاس** (Laplace transform) يزنها بأسّيٍّ مضمحل ثم يجمعها بالتكامل: $Y(s) = \int_0^\infty e^{-st}\,y(t)\,dt$. وخاصيته التي نحتاجها تأتي من التكامل بالتجزئة:`,
  R`$$\begin{aligned}\int_0^\infty e^{-st}\,\dot y\,dt &= \Big[e^{-st}\,y\Big]_0^\infty + s\int_0^\infty e^{-st}\,y\,dt\\ &= s\,Y(s) - y(0)\end{aligned}$$`,
  R`فإذا بدأت المنظومة من السكون صار الاشتقاق ضربًا في $s$ لكل إشارة، وصار $Y(s) = G(s)\,U(s)$. والتكامل قسمةٌ على $s$، والتأخر $L$ ضربٌ في $e^{-sL}$. وهذا كل ما في الأمر: **ضع $s$ مكان $\frac{d}{dt}$**.`,
];

const POLE_LESSON = [
  R`**الأقطاب** (poles) قيم $s$ التي يصير عندها مقام $G(s)$ صفرًا فتنفجر. وعندها تقبل المعادلة بلا دخل حلًّا $e^{pt}$، فالأقطاب أنماط المنظومة الذاتية، ويظهر كل نمط منها في كل استجابة. للعوسق: $s = 0$ (مكامل: الارتفاع يجمع السرعة)، و$s = -b/m = -1.2$، و$s = -1/\tau = -12.5$. والقطب السالب نمط يضمحل بثابت زمني $-1/p$، والموجب نمط ينمو بلا حد.`,
  R`**الحلقة المغلقة.** مع متحكم $C(s)$ (هو $K_p$ للتناسبي، و$K_p + K_d s$ للتناسبي التفاضلي): $U = C\,(R - Y)$ و$Y = G\,U$، فـ $\dfrac{Y}{R} = \dfrac{CG}{1 + CG}$. وأقطاب الحلقة المغلقة جذور $1 + C(s)G(s) = 0$، أي جذور **كثيرة الحدود المميِّزة** (characteristic polynomial). ومع PD:`,
  R`$$m\tau s^3 + (m + b\tau)\,s^2 + (b + K_d)\,s + K_p = 0$$`,
  R`**جذور مركّبة.** قد تكون الجذور أعدادًا مركّبة $a + ib$، و$i^2 = -1$. وصيغة أويلر $e^{i\omega t} = \cos\omega t + i\sin\omega t$ (اشتقّ الطرفين تجد كليهما $i\omega$ مضروبًا في نفسه، وكلاهما 1 عند $t = 0$) تعطي لقطب $p = -\sigma + i\omega$:`,
  R`$$e^{pt} = e^{-\sigma t}\big(\cos\omega t + i\sin\omega t\big)$$`,
  R`والأقطاب المركّبة تأتي أزواجًا $-\sigma \pm i\omega$، ومجموع نمطيها حقيقي: $e^{-\sigma t}\cos(\omega t + \phi)$، أي اهتزاز بتردد $\omega$ داخل غلاف يضمحل. و**نسبة التخميد** $\zeta = \frac{\sigma}{\sqrt{\sigma^2 + \omega^2}}$ جيب تمام الزاوية بين القطب والمحور الحقيقي السالب. والمحور التخيلي حدّ الاستقرار: يساره اضمحلال، ويمينه نمو.`,
];

const ROUTH_LESSON = [
  R`مع المتحكم التناسبي وحده تصير المعادلة المميزة $1 + K_p\,G(s) = 0$، أي $a_3 s^3 + a_2 s^2 + a_1 s + a_0 = 0$ مع:`,
  R`$$a_3 = m\tau,\quad a_2 = m + b\tau,\quad a_1 = b,\quad a_0 = K_p$$`,
  R`حدّ الاستقرار حين يقع قطبان على المحور التخيلي، $s = \pm i\omega$. عوِّض $s = i\omega$ واستعمل $i^2 = -1$:`,
  R`$$(a_0 - a_2\,\omega^2) + i\,\omega\,(a_1 - a_3\,\omega^2) = 0$$`,
  R`والعدد المركّب لا يكون صفرًا إلا إذا انعدم جزآه، فـ $\omega^2 = a_1/a_3$ و$a_0 = a_1 a_2/a_3$. فإذا كانت المعاملات كلها موجبة بقيت الحلقة مستقرة ما دام $a_2\,a_1 > a_3\,a_0$، وهذا **شرط Routh–Hurwitz** للمعادلة التكعيبية. وبكسب صغير تكون الأقطاب كلها يسار المحور، فإذا جاوز $K_p$ الحدَّ عبر قطبان إلى اليمين.`,
  R`الكسب الذي تقع عنده الحلقة على الحد هو **الكسب الحرج** $K_u$ (ultimate gain)، ودور الاهتزاز عنده $T_u = 2\pi/\omega$ هو **الدور الحرج**. وعليهما تقوم طريقة زيغلر ونيكولز التي ستلقاها.`,
];

const FREQ_LESSON = [
  R`**جيبٌ يدخل، جيبٌ يخرج.** إذا دخل جيبٌ منظومةً خطية مستقرة خرج، بعد أن تزول العابرات، جيبًا بالتردد نفسه، تغيّرت سعته وتأخر طوره. والسبب أن $\sin\omega t$ الجزء التخيلي من $e^{i\omega t} = \cos\omega t + i\sin\omega t$، و$e^{i\omega t}$ أسّيٌّ $e^{st}$ مع $s = i\omega$، فالمنظومة تضربه في العدد المركّب $G(i\omega)$.`,
  R`اكتب $G(i\omega) = |G|\,e^{i\varphi}$: طوله $|G| = \sqrt{\mathrm{Re}^2 + \mathrm{Im}^2}$، وزاويته $\varphi$. وضرب العددين المركّبين يضرب الطولين ويجمع الزاويتين، فالخرج:`,
  R`$$\mathrm{Im}\big(|G|\,e^{i\varphi}\,e^{i\omega t}\big) = |G(i\omega)|\,\sin\big(\omega t + \varphi(\omega)\big)$$`,
  R`فـ $|G(i\omega)|$ نسبة سعة الخرج إلى سعة الدخل، و$\varphi$ الطور (سالبٌ إذا تأخر الخرج). هذه **الاستجابة الترددية** (frequency response). مثال: $G = \frac{1}{Ts + 1}$ يعطي $|G| = \frac{1}{\sqrt{1 + \omega^2T^2}}$ و$\varphi = -\arctan\omega T$: الجيب البطيء يمر كاملًا، والسريع يضعف ويتأخر حتى 90°.`,
  R`**مخطط بودي** (Bode plot) يرسم $|G(i\omega)|$ و$\varphi$ على محور تردد لوغاريتمي، والسعة على مقياس لوغاريتمي أيضًا (أو بالديسيبل $20\log_{10}|G|$)، لأن اللوغاريتم يحوّل ضرب المراحل المتتالية جمعًا. والتردد بالهرتز $f$ يقابله $\omega = 2\pi f$ بالراديان في الثانية.`,
  R`**الهبّة في الحلقة.** الحمل $l$ يدخل حيث يدخل الدفع، ومن الدفع إلى الارتفاع $G_F(s) = \frac{1}{s\,(ms + b)}$. ومع المتحكم $C$ تكون **دالة تحويل الحلقة** $L = C\,G$ (يكتبها الكتاب $G_\ell$)، ويخرج من حساب الحلقة:`,
  R`$$Y = -\frac{G_F}{1 + L}\,l = -G_F\,S\,l,\qquad S = \frac{1}{1 + L}$$`,
  R`و$S$ **دالة الحساسية** (sensitivity function). فهبّة $A\sin\omega t$ تهز العوسق بسعة $A\,|G_F(i\omega)\,S(i\omega)|$. وهي ما يرسمه المنحنى البرتقالي تحت الطيرة.`,
];

const MARGIN_LESSON = [
  R`**الضجيج.** ضجيج القياس $n$ يدخل مع القياس، $y_m = y + n$. وبالحساب نفسه: $Y = -T\,N$ مع $T = \frac{L}{1 + L}$، وهي **دالة الحساسية المتمّمة**، والأمر $U = -C\,S\,N$: فإذا كبر كسب المتحكم عند الترددات العالية ارتجف المحرك.`,
  R`**لا شيء بلا ثمن.** $S + T = \frac{1}{1+L} + \frac{L}{1+L} = 1$، فلا يصغران معًا عند تردد واحد. وتصغير $|S|$ في نطاق يرفعه في نطاق آخر، وهو أثر «سرير الماء». ويبيّن الكتاب أن التغذية الراجعة تُضعف الاضطراب عند كل ترددٍ فيه $|S| < 1$، وتضخّمه حيث $|S| > 1$.`,
  R`**لماذا $-1$؟** لو صار $L(i\omega) = -1$ عند تردد ما لرجع الجيب بعد دورة في الحلقة بسعته نفسها، وإشارة التغذية الراجعة السالبة تقلبه فيوافق نفسه، فيدوم الاهتزاز بلا دخل: حدّ الاستقرار. و**منحنى نايكويست** (Nyquist curve) يرسم $L(i\omega)$ في المستوى المركّب، والمسافة منه إلى $-1$ هي $|1 + L| = 1/|S|$.`,
  R`**الهامشان.** عند **تردد العبور** $\omega_c$ يكون $|L| = 1$، و**هامش الطور** $\varphi_m = 180^\circ + \arg L(i\omega_c)$: كم تأخرًا في الطور تحتمله الحلقة. وعند التردد $\omega_{180}$ الذي فيه $\arg L = -180^\circ$ يكون **هامش الكسب** $A_m = 1/|L(i\omega_{180})|$: بكم يُضرب الكسب قبل الحد.`,
  R`**الحساسية القصوى** $M_s = \max_\omega |S(i\omega)|$ مقلوب أقرب مسافة بين منحنى نايكويست و$-1$. فإذا بقي المنحنى خارج دائرة نصف قطرها $1/M_s$ حول $-1$ كانت المسافة عند $\omega_{180}$ هي $1 - 1/A_m \ge 1/M_s$، وعند $\omega_c$ هي $2\sin(\varphi_m/2) \ge 1/M_s$:`,
  R`$$A_m \ge \frac{M_s}{M_s - 1},\qquad \varphi_m \ge 2\arcsin\frac{1}{2M_s}$$`,
  R`فـ $M_s \le 1.7$ يضمن $A_m \ge 2.4$ و$\varphi_m \ge 34^\circ$. ويرى الكتاب أن القيم المعقولة لـ $M_s$ بين 1.3 و2.`,
];

export const CH09_12 = [
  {
    id: 'ch9', num: 9, title: 'مهندس الميدان', place: 'مستوصف الليل', skill: 'تعرُّف العملية من اختبار الخطوة (الكسب الساكن والثابت الزمني والزمن الميت)، وضبط SIMC، وتحويل صيغ الكسب، والتحقق على بيانات جديدة.',
    missions: [
      {
        id: 'c9-step', title: 'اختبار الخطوة على صندوق الدواء',
        outro: 'صار للصندوق نموذجٌ بثلاثة أعداد. وفي الليلة القادمة تضبط به المتحكم.',
        explain: {
          show: (c, s) => `الصندوق ${fmtN(s.y, 2)} °C (والقراءة ${fmtN(s.ym, 2)} °C)، والمدفأة ${fmtN(s.u, 1)} W.`,
          derive: [
            ...FOPDT_LESSON,
            R`والكسب الساكن من الحالتين المستقرتين: $K = \Delta y/\Delta u$، بوحدة K/W.`,
            R`في الصندوق مخزنا حرارة متتاليان: كتلة المدفأة ثم الصندوق. والنموذج الذي فيه تأخر واحد وزمن ميت إنما يقارب ذلك، فالزمن الميت المقيس يقوم مقام التأخر الأسرع. ولهذا يسمّي الكتاب $T$ و$L$ هنا «الثابت الزمني الظاهري» و«الزمن الميت الظاهري».`,
          ],
        },
        beats: [
          fly({
            say: 'يجب أن يبقى الدواء بين 4 و8 °C طوال ليلةٍ متجمدة. وقبل أن تضبط المتحكم اعرف الصندوق. المدفأة تعمل على 30 W ثابتة، وعند 60 s أرفعها إلى 40 W، ثم لا يلمس أحدٌ شيئًا. هذا **اختبار الخطوة** في **الحلقة المفتوحة** (open loop): لا متحكم، وإنما دخلٌ يقفز ومخرجٌ نسجّله.',
            objective: 'أجرِ اختبار الخطوة في الحلقة المفتوحة، وراقب حرارة الصندوق.',
            setup: () => ({ cfg: stepTestCfg(), scene: thermalScene({ band: false }), panels: ['height', 'thrust'], showMeasured: true }),
            check: (run) => ({ ok: true, msg: `سُجّل الاختبار. قبل الخطوة ${fmtN(fitOf(run).y0, 2)} °C، وفي آخره ${fmtN(fitOf(run).yInf, 2)} °C.` }), deliver: false,
          }),
          numeric({
            question: 'الكسب الساكن $K$: كم كلفنًا يرتفع الصندوق في استقراره الجديد لكل واط أضفناه؟',
            value: (ctx) => fitOf(ctx.lastRun).K, tol: { rel: 0.08 }, unit: 'K/W', digits: 3,
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return ['الفرق بين درجتين مئويتين يساوي الفرق بالكلفن. اقسم تغيّر الحرارة على تغيّر القدرة.', `$\\Delta y = ${f.yInf.toFixed(2)} - ${f.y0.toFixed(2)}\\,^{\\circ}\\mathrm{C}$، و$\\Delta u = 10\\,\\mathrm{W}$.`]; },
            solution: (ctx, v) => `$K = \\dfrac{\\Delta y}{\\Delta u} = ${v.toFixed(3)}\\,\\mathrm{K/W}$.`,
          }),
          bridge({
            title: 'الصعود الأسّي',
            say: 'جسر: منظومة الرتبة الأولى $T\\dot y + y = K\\,\\Delta u$ تقطع 63 % من تغيّرها الكلي بعد ثابت زمني واحد، و86 % بعد اثنين، و95 % بعد ثلاثة، لأن $1 - e^{-1} = 0.632$ و$1 - e^{-2} = 0.865$ و$1 - e^{-3} = 0.950$. حرّك $T$ وانظر.',
            min: 10, max: 80, step: 5, value: 40, sliderLabel: 'T (s)',
            draw: (g, W, H, v) => { g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 200; i++) { const t = i * 1.2; const y = 1 - Math.exp(-t / v); const x = 20 + (W - 40) * i / 200; const yy = H - 20 - y * (H - 50); i ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); const xT = 20 + (W - 40) * (v / 240); g.strokeStyle = '#ffd27a'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(xT, H - 20); g.lineTo(xT, H - 20 - 0.632 * (H - 50)); g.lineTo(20, H - 20 - 0.632 * (H - 50)); g.stroke(); g.setLineDash([]); g.fillStyle = '#ffd27a'; g.font = '12px system-ui'; g.fillText(`63 %: t = T = ${v} s`, xT + 4, H - 26 - 0.632 * (H - 50)); },
            check: { question: 'منظومة من الرتبة الأولى ثابتها الزمني $T = 30\\,\\mathrm{s}$: كم في المئة من تغيّرها الكلي قطعت بعد 60 s؟', value: () => 100 * (1 - Math.exp(-2)), tol: { abs: 1.5 }, unit: '%', hints: () => ['$1 - e^{-t/T}$ مع $t/T = 2$.'], solution: () => '$1 - e^{-2} = 0.865$، أي 86.5 %.' },
          }),
          lesson('قبل أن تقرأ الثابت الزمني من التسجيل اعرف النموذج الذي تطابقه عليه. اقرأ، ثم تابِع.', FOPDT_LESSON),
          numeric({
            question: 'الثابت الزمني $T$ من نقطتي 28 % و63 % (طريقة النقطتين).',
            value: (ctx) => fitOf(ctx.lastRun).tau, tol: { rel: 0.15 }, unit: 's', digits: 1,
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return ['ابحث عن اللحظتين اللتين يبلغ فيهما الصعود 28.3 % و63.2 % من تغيّره الكلي. وبينهما ثلثا ثابت زمني: $(L + T) - (L + T/3) = \\tfrac{2}{3}T$.', `في هذا التسجيل: $t_{28} \\approx ${f.t28.toFixed(1)}\\,\\mathrm{s}$ و$t_{63} \\approx ${f.t63.toFixed(1)}\\,\\mathrm{s}$، و$T = 1.5\\,(t_{63} - t_{28})$.`]; },
            solution: (ctx, v) => `$T = 1.5 \\times (${fitOf(ctx.lastRun).t63.toFixed(1)} - ${fitOf(ctx.lastRun).t28.toFixed(1)}) = ${v.toFixed(1)}\\,\\mathrm{s}$.`,
          }),
          numeric({
            question: 'الزمن الميت $L$ (يُعدّ من الخطوة عند 60 s).',
            value: (ctx) => fitOf(ctx.lastRun).theta, tol: { abs: 3 }, unit: 's', digits: 1,
            hints: () => ['يبلغ الصعود 63 % بعد ثابت زمني واحد من نهاية الزمن الميت، فـ $L = (t_{63} - 60\\,\\mathrm{s}) - T$.'],
            solution: (ctx, v) => `$L = (${fitOf(ctx.lastRun).t63.toFixed(1)} - 60) - ${fitOf(ctx.lastRun).tau.toFixed(1)} = ${v.toFixed(1)}\\,\\mathrm{s}$.`,
          }),
          choice({
            question: (ctx) => { const f = fitOf(ctx.lastRun); return `نموذجك: $K = ${f.K.toFixed(3)}\\,\\mathrm{K/W}$، و$T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$، و$L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$. وليس في الصندوق تأخرُ نقلٍ البتة، فالحرارة تسري من كتلة المدفأة إلى الصندوق رأسًا. فمن أين جاء $L$؟`; },
            options: [{ id: 'lag', text: 'كتلة المدفأة تأخرٌ ثانٍ أسرع، والمطابقة جمعته في زمن ميت ظاهري' }, { id: 'sensor', text: 'الحساس بطيء' }, { id: 'wrong', text: 'المطابقة خاطئة فلْتُطرح' }],
            answer: 'lag',
            feedback: (ctx, id) => (id === 'lag' ? 'أصبتَ. نموذج الرتبة الأولى مع زمن ميت تقريبٌ يكفي للضبط، على أن تذكر أنه تقريب، وتمتحن الضبط على بيانات جديدة.' : id === 'sensor' ? 'ليس للحساس في هذا النموذج تأخر، وإنما يأتي البدء الشبيه بالتأخر من أن كتلة المدفأة تسخن أولًا.' : 'النموذج التقريبي نافعٌ على تقريبه: يُضبط به المتحكم، ثم يُمتحن الضبط على بيانات حقيقية.'),
          }),
        ],
      },
      {
        id: 'c9-simc', title: 'قاعدة موثَّقة',
        explain: {
          show: (c, s) => `المدفأة ${fmtN(s.u, 1)} W، والحد التناسبي ${sgnN(s.P, 2)} W، والحد التكاملي ${sgnN(s.I, 2)} W.`,
          derive: [
            ...SIMC_LESSON,
            R`**لماذا يهم $T_i$ في الحمل؟** إذا دخل حملٌ ثابت $l$ وجب أن يزيد الأمر بقدره في الحالة المستقرة الجديدة. والخطأ يعود صفرًا، فيعود الحد التناسبي صفرًا، ولا يحمل الزيادة إلا التكامل:`,
            R`$$\frac{K_c}{T_i}\int_0^\infty e\,dt = l\quad\Longrightarrow\quad \int_0^\infty e\,dt = \frac{T_i}{K_c}\,l$$`,
            R`وهذا «الخطأ المتكامل» الذي يستعمله الكتاب مقياسًا لصدّ الحمل: يقل كلما قصر $T_i$ أو كبر $K_c$.`,
            R`**صيغ المصنّعين:** الكسب بلا وحدة (نسبة مئوية من مدى المخرج لكل نسبة مئوية من مدى القياس) يساوي $K_c$ مضروبًا في مدى القياس ومقسومًا على مدى المخرج. وقد يُعطى التكامل «تكرارات في الدقيقة» تساوي $60/T_i$ إذا كان $T_i$ بالثواني.`,
          ],
        },
        beats: [
          lesson('عدتَ إلى المستوصف بنموذجك. هذه قاعدة ضبطٍ موثَّقة تحوّل النموذج إلى كسوب، فاقرأها قبل أن تحسب.', SIMC_LESSON),
          numeric({
            say: 'طبّق قاعدة SIMC مع $T_{cl} = L$.',
            prepare: (ctx) => { const run = flyNow(stepTestCfg()); ctx.store.fit = fitOf(run); ctx.store.simc = simcPI(ctx.store.fit); },
            question: (ctx) => { const f = ctx.store.fit; return `النموذج: $K = ${f.K.toFixed(3)}\\,\\mathrm{K/W}$، و$T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$، و$L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$. مع $T_{cl} = L$، ما كسب المتحكم $K_c$؟`; },
            value: (ctx) => ctx.store.simc.Kc, tol: { rel: 0.05 }, unit: 'W/K', digits: 2,
            hints: (ctx) => ['$K_c = \\dfrac{T}{K\\,(T_{cl} + L)}$ و$T_{cl} = L$، فالمقام $2KL$.', `$K_c = \\dfrac{${ctx.store.fit.tau.toFixed(1)}}{${ctx.store.fit.K.toFixed(3)} \\times ${(2 * ctx.store.fit.theta).toFixed(1)}}$`],
            solution: (ctx, v) => `$K_c = ${v.toFixed(2)}\\,\\mathrm{W/K}$.`,
          }),
          numeric({
            question: 'زمن التكامل $T_i = \\min\\big(T,\\ 4(T_{cl} + L)\\big)$؟',
            value: (ctx) => ctx.store.simc.tauI, tol: { rel: 0.05 }, unit: 's', digits: 1,
            hints: (ctx) => [`$T = ${ctx.store.fit.tau.toFixed(1)}\\,\\mathrm{s}$، و$4(T_{cl} + L) = 8L = ${(8 * ctx.store.fit.theta).toFixed(1)}\\,\\mathrm{s}$. خذ الأصغر.`],
            solution: (ctx, v) => `$T_i = ${v.toFixed(1)}\\,\\mathrm{s}$.`,
          }),
          numeric({
            question: 'حوِّل إلى متحكم اللعبة المتوازي. ما $K_i$؟',
            value: (ctx) => ctx.store.simc.Ki, tol: { rel: 0.05 }, unit: 'W/(K·s)', digits: 4,
            hints: () => ['المتوازي: $u = K_p e + K_i\\int e\\,dt$. والقياسي: $u = K_c\\big(e + \\frac{1}{T_i}\\int e\\,dt\\big)$. طابِق معاملَي $\\int e\\,dt$.'],
            solution: (ctx, v) => `$K_i = K_c/T_i = ${ctx.store.simc.Kc.toFixed(2)} / ${ctx.store.simc.tauI.toFixed(1)} = ${v.toFixed(4)}\\,\\mathrm{W/(K\\cdot s)}$، و$K_p = K_c = ${ctx.store.simc.Kc.toFixed(2)}\\,\\mathrm{W/K}$.`,
          }),
          numeric({
            question: () => `متحكم اللوحة القديم في المستوصف يطلب كسبًا بلا وحدة: نسبة مئوية من مدى المخرج لكل نسبة مئوية من مدى القياس. مدى المدفأة من 0 إلى 60 W، ومدى الحساس من ${fmtN(-10, 0)} إلى 30 °C. ما الكسب الذي تكتبه؟`,
            value: (ctx) => ctx.store.simc.Kc * (40 / 60), tol: { rel: 0.05 }, unit: '%/%', digits: 2,
            hints: () => ['الكلفن الواحد $\\frac{100}{40}$ % من مدى الحساس، والواط الواحد $\\frac{100}{60}$ % من مدى المدفأة.', '$K_c[\\%/\\%] = K_c[\\mathrm{W/K}] \\times \\dfrac{40\\,\\mathrm{K}}{60\\,\\mathrm{W}}$.'],
            solution: (ctx, v) => `$${ctx.store.simc.Kc.toFixed(2)} \\times \\frac{40}{60} = ${v.toFixed(2)}$ %/%.`,
          }),
          fly({
            say: 'امتحِن الضبط على بيانات جديدة: ليلةٌ أبرد ($-14\\,^{\\circ}\\mathrm{C}$)، وتغيير المرجع من 4 إلى 7 °C عند 30 s، وبابٌ يُترك مفتوحًا دقيقتين عند 400 s. ضع أعداد SIMC ($K_p = K_c$ و$K_i = K_c/T_i$)، أو اضبط بيدك، وقارِن.',
            objective: 'التجاوز ≤ 15 % · الاستقرار داخل ±0.3 K في 250 s · الهبوط عند فتح الباب ≤ 1.2 K.',
            setup: () => ({ cfg: freshNight(), scene: thermalScene({ yMin: 1, yMax: 10 }), params: THERMAL_PARAMS, panels: ['height', 'terms', 'thrust'], showMeasured: true }),
            check: (run) => nightCheck(run), record: 'control', compare: { r0: 4, r1: 7, band: 0.3, window: 40 },
            afterPass: (ctx, run) => h('p.small', {}, `ضبط SIMC في هذه الليلة: ${nightCheck(flyNow(freshNight(CASE, { Kp: simcPI(fitOf(flyNow(stepTestCfg()))).Kp, Ki: simcPI(fitOf(flyNow(stepTestCfg()))).Ki }))).msg}`),
          }),
        ],
      },
      {
        id: 'c9-transfer', title: 'مستوصف آخر',
        vars: (rng) => ({ C2: Math.round(40 + rng.next() * 50), R2a: Math.round((0.4 + rng.next() * 0.2) * 100) / 100 }),
        explain: { show: (c, s) => `الصندوق ${fmtN(s.y, 2)} °C.`, derive: [R`القاعدة نفسها على بيانات جديدة: اعرف النموذج من الاختبار، ثم طبّق $K_c = \dfrac{T}{2KL}$ و$T_i = \min(T,\ 8L)$ و$K_i = K_c/T_i$.`] },
        beats: [
          fly({
            say: () => 'حالة جديدة: صندوقٌ أكبر في مستوصف آخر. أجرِ اختبار الخطوة عليه (من 30 إلى 40 W عند 60 s).',
            objective: 'أجرِ اختبار الخطوة.',
            setup: (ctx) => ({ cfg: stepTestCfg({ ...CASE, C2: ctx.vars.C2, R2a: ctx.vars.R2a }, { seed: 6 }), scene: thermalScene({ band: false, yMax: 22 }), panels: ['height', 'thrust'], showMeasured: true }),
            check: () => ({ ok: true, msg: 'سُجّل الاختبار.' }), deliver: false,
          }),
          numeric({
            record: 'transfer',
            question: 'اعرف النموذج من هذا التسجيل، ثم أعطِ كسب SIMC التناسبي $K_p$ ($= K_c$ مع $T_{cl} = L$) للمتحكم المتوازي.',
            value: (ctx) => simcPI(fitOf(ctx.lastRun)).Kp, tol: { rel: 0.2 }, unit: 'W/K', digits: 2,
            tolText: 'حدّ السماح ±20 %، لأن قراءة نقطتي 28 % و63 % من تسجيلٍ فيه ضجيج تقريبية.',
            hints: (ctx) => { const f = fitOf(ctx.lastRun); return [`$\\Delta y/\\Delta u \\approx ${f.K.toFixed(3)}\\,\\mathrm{K/W}$.`, `$t_{28} \\approx ${f.t28.toFixed(0)}\\,\\mathrm{s}$ و$t_{63} \\approx ${f.t63.toFixed(0)}\\,\\mathrm{s}$ (والخطوة عند 60 s).`]; },
            solution: (ctx, v) => { const f = fitOf(ctx.lastRun); return `$K = ${f.K.toFixed(3)}$، و$T = ${f.tau.toFixed(1)}\\,\\mathrm{s}$، و$L = ${f.theta.toFixed(1)}\\,\\mathrm{s}$، فـ $K_c = \\dfrac{T}{2KL} = ${v.toFixed(2)}\\,\\mathrm{W/K}$.`; },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch10', num: 10, title: 'حدّ الاستقرار', place: 'حافة السكين', skill: 'دالة التحويل، وأقطاب الحلقة المغلقة، والكسب الحرج، والفرق بين استقرار الحلقة المستمرة واستقرارها مع أخذ العيّنات.',
    missions: [
      {
        id: 'c10-tf', title: 'العوسق معادلةً',
        explain: {
          show: () => 'يحوّل تحويل لابلاس المعادلات التفاضلية جبرًا: كل اشتقاقٍ يصير ضربًا في $s$.',
          derive: [
            ...TF_LESSON,
            R`ومع الحمل $l$: $m\ddot y + b\dot y = F - l$، فبالتحويل من السكون: $(ms^2 + bs)\,Y = F - l$ و$(\tau s + 1)\,F = U$. فأقطاب العوسق: $0$ و$-b/m$ و$-1/\tau$.`,
            ...POLE_LESSON.slice(1, 3),
            R`وفي خريطة الأقطاب قطبٌ زائد يأتي من مرشّح التفاضل $T_f$.`,
          ],
        },
        beats: [
          lesson('قبل أن تكتب العوسق معادلةً واحدة تعلّم أداةً جديدة: دالة التحويل. ولا تحتاج فيها إلا إلى المشتقة والتكامل.', TF_LESSON),
          choice({
            say: 'ارجع إلى العوسق الأصلي ($m = 1\\,\\mathrm{kg}$، $b = 1.2\\,\\mathrm{N\\cdot s/m}$، $\\tau = 0.08\\,\\mathrm{s}$). اكتبه دالة تحويل من الأمر $u$ إلى الارتفاع $y$.',
            question: 'أيّ هذه دالة تحويل العوسق $Y(s)/U(s)$؟',
            options: [{ id: 'right', text: '$\\dfrac{1}{(ms^2 + bs)(\\tau s + 1)}$' }, { id: 'nolag', text: '$\\dfrac{1}{ms^2 + bs}$' }, { id: 'zero', text: '$\\dfrac{\\tau s + 1}{ms^2 + bs}$' }, { id: 'first', text: '$\\dfrac{1}{ms + b}$' }],
            answer: 'right',
            feedback: (ctx, id) => (id === 'right' ? 'نعم: مكاملٌ حر (الارتفاع يجمع السرعة)، وقطب مقاومة الهواء عند $-b/m = -1.2$، وقطب المحرك عند $-1/\\tau = -12.5$.' : id === 'nolag' ? 'نسيتَ تأخر المحرك $\\tau\\dot F + F = u$.' : id === 'zero' ? 'تأخر المحرك يقسم ولا يضرب: $F = \\dfrac{U}{\\tau s + 1}$.' : 'هذه السرعة لا الارتفاع: ينقصها مكامل، أي قسمةٌ على $s$.'),
          }),
          lesson('دالة التحويل كسرٌ، ومقامه يخبرك بكل ما تفعله المنظومة من تلقاء نفسها. هذه أقطابها.', POLE_LESSON),
          bridge({
            title: 'الأقطاب المركّبة',
            say: 'جسر: زوج أقطاب عند $-\\sigma \\pm i\\omega$ يعطي اهتزازًا بتردد $\\omega\\,\\mathrm{rad/s}$ داخل غلاف $e^{-\\sigma t}$. كلما ابتعد القطبان يسارًا اضمحل الاهتزاز أسرع، وكلما ابتعدا عن المحور الحقيقي اهتز أسرع.',
            min: 0.1, max: 3, step: 0.1, value: 0.6, sliderLabel: 'σ (1/s), ω = 3 rad/s',
            draw: (g, W, H, v) => { const w = 3; g.strokeStyle = 'rgba(246,234,216,0.3)'; g.beginPath(); g.moveTo(10, H / 2); g.lineTo(W - 10, H / 2); g.stroke(); g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 300; i++) { const t = i / 300 * 8; const y = Math.exp(-v * t) * Math.cos(w * t); const x = 10 + (W - 20) * i / 300; i ? g.lineTo(x, H / 2 - y * (H / 2 - 20)) : g.moveTo(x, H / 2 - y * (H / 2 - 20)); } g.stroke(); g.fillStyle = '#ffd27a'; g.font = '12px system-ui'; g.fillText(`p = −${v.toFixed(1)} ± 3i,  ζ = ${(v / Math.hypot(v, w)).toFixed(2)}`, 14, 16); },
            check: { question: 'أقطابٌ عند $-0.5 \\pm 2i$. ما دور الاهتزاز؟', value: () => 2 * Math.PI / 2, tol: { rel: 0.03 }, unit: 's', hints: () => ['الدور $= 2\\pi/\\omega$، و$\\omega$ الجزء التخيلي من القطب.'], solution: () => '$2\\pi/2 = 3.14\\,\\mathrm{s}$.' },
          }),
          fly({
            say: 'أغلِق الحلقة بالكسب التناسبي $K_p$ والكسب التفاضلي $K_d$، وحرّك الأقطاب. تتحدّث خريطة الأقطاب كلما غيّرتَ الكسبين، وتُريك الطيرة الاستجابة الموافقة.',
            objective: 'الجزء الحقيقي لأبطأ قطب ≤ $-1.5\\,\\mathrm{s^{-1}}$ · التخميد $\\zeta \\ge 0.6$ · ثم طِر لتتأكد أن التجاوز ≤ 8 % في خطوة 0.5 m.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0, Ki: 0, Tf: 0.04 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }), scene: scene({ yMin: 1.6, yMax: 3.4 }), params: [{ id: 'Kp', min: 1, max: 30, step: 1 }, { id: 'Kd', min: 0, max: 8, step: 0.5 }] }),
            extraUI: (api) => livePoles(api),
            check: (run) => { const st = poleStats(run.cfg); const os = M.overshoot(run.log, 2, 2.5); const ok = st.slow <= -1.5 && st.zeta >= 0.6 && os <= 8; return { ok, msg: `أبطأ قطب $${st.slow.toFixed(2)}\\,\\mathrm{s^{-1}}$، و$\\zeta = ${st.zeta.toFixed(2)}$، وتجاوزت الطيرة ${fmtN(os, 1)} %.${ok ? ' الأقطاب والطيرة متفقتان.' : st.zeta < 0.6 ? ' زاوية الأقطاب عن المحور الحقيقي السالب كبيرة، فالتخميد قليل: زِد $K_d$.' : st.slow > -1.5 ? ' قطبٌ قريب من الصفر، فالاستجابة بطيئة.' : ''}` }; },
            record: 'control',
          }),
        ],
      },
      {
        id: 'c10-critical', title: 'تحت الحد بقليل وفوقه بقليل',
        explain: {
          show: (c, s) => `الارتفاع ${fmtN(s.y, 3)} m.`,
          derive: [
            ...ROUTH_LESSON.slice(0, 5),
            R`للعوسق: $K_u = \frac{b\,(m + b\tau)}{m\tau} = \frac{1.2 \times (1 + 0.096)}{0.08} = 16.44\,\mathrm{N/m}$، ويهتز عند الحد بالتردد $\omega = \sqrt{b/(m\tau)} = 3.87\,\mathrm{rad/s}$، فدوره الحرج $T_u = 1.62\,\mathrm{s}$.`,
            R`**أخذ العيّنات.** المتحكم الرقمي يُبقي أمره ثابتًا $h$ ثانية بين عيّنتين، ومتوسط تأخر هذا الإمساك نحو $h/2$. والتأخر $\theta$ يزيح الجيب $\sin\omega t$ إلى $\sin(\omega t - \omega\theta)$: يؤخر طوره $\omega\theta$ راديانًا ولا يغيّر سعته. فتبلغ الحلقة نصف الدورة من التأخر (180°) عند تردد أدنى، وعنده تكون استجابة العوسق أكبر، فيكفي كسبٌ أصغر ليدوم الاهتزاز: يهبط الكسب الحرج.`,
          ],
        },
        beats: [
          lesson('أين يفقد المتحكم التناسبي الاستقرار؟ لا تحتاج إلى تجربة لتعرف: يكفيك الجذر حين يقع على المحور التخيلي.', ROUTH_LESSON),
          numeric({
            record: 'prediction',
            say: 'العوسق بمتحكم تناسبي وحده. تنبّأ قبل الطيران أين يفقد استقراره.',
            question: 'بشرط Routh، تنبّأ بالكسب الحرج $K_u$ (للنموذج المستمر).',
            value: () => droneRouthKp(DRONE_P), tol: { rel: 0.03 }, unit: 'N/m',
            hints: () => ['كثيرة الحدود المميزة: $m\\tau s^3 + (m + b\\tau)s^2 + bs + K_p$.', 'مستقرة ما دام $(m + b\\tau)\\,b > m\\tau\\,K_p$.'],
            solution: (ctx, v) => `$K_u = \\dfrac{b(m + b\\tau)}{m\\tau} = \\dfrac{1.2 \\times 1.096}{0.08} = ${v.toFixed(2)}\\,\\mathrm{N/m}$.`,
          }),
          fly({
            say: 'امتحِن تنبؤك. يحوم العوسق ثم يُدفع 10 cm، وهي دفعةٌ يسيرة لا يبلغ بها المحرك حدّيه. طِر مرةً تحت تنبؤك بقليل، ومرةً فوقه بقليل.',
            objective: 'طيرةٌ يضمحل اهتزازها مع $K_p \\ge 14$، وأخرى ينمو اهتزازها مع $K_p \\le 18$.',
            setup: () => ({ cfg: nudgeCfg(15), scene: scene({ yMin: 1.4, yMax: 2.8 }), params: [{ id: 'Kp', min: 10, max: 20, step: 0.5 }], panels: ['height', 'thrust'] }),
            check: (run, ctx) => {
              const tr = swingTrend(run); const kp = run.cfg.ctrl.Kp;
              ctx.store.seen = ctx.store.seen || {};
              if (!tr.grows && kp >= 14) ctx.store.seen.below = kp;
              if (tr.grows && kp <= 18) ctx.store.seen.above = kp;
              const ok = ctx.store.seen.below != null && ctx.store.seen.above != null;
              return { ok, pending: !ok, msg: `$K_p = ${kp}$: سعة الاهتزاز ${(tr.a1 * 100).toFixed(1)} cm في أوله و${(tr.a2 * 100).toFixed(1)} cm في آخره، فهو ${tr.grows ? '**ينمو**' : 'يضمحل'}. ${ok ? `حصرتَ الحد بين ${ctx.store.seen.below} و${ctx.store.seen.above}.` : ctx.store.seen.below != null ? 'ابحث الآن عن كسبٍ ينمو معه.' : ctx.store.seen.above != null ? 'ابحث الآن عن كسبٍ يضمحل معه.' : ''}` };
            },
            record: 'control',
          }),
          predict({
            id: 'sampled', askBefore: true,
            say: 'صار المتحكم لا يحدّث أمره إلا كل $h = 0.05\\,\\mathrm{s}$. الدفعة نفسها، و$K_p = 13$، وهو دون 16.44 التي تنبأ بها شرط Routh بفسحة.',
            setup: () => ({ cfg: nudgeCfg(13, 0.05), scene: scene({ yMin: 1.2, yMax: 3 }), panels: ['height', 'thrust'] }),
            question: 'ماذا يفعل الاهتزاز؟',
            options: [{ id: 'decay', text: 'يضمحل: 13 دون الكسب الحرج' }, { id: 'grow', text: 'ينمو' }],
            outcome: (run) => (swingTrend(run).grows ? 'grow' : 'decay'),
            reveal: (ctx, run) => { const tr = swingTrend(run); return `سعة الاهتزاز ${(tr.a1 * 100).toFixed(1)} cm في أوله و${(tr.a2 * 100).toFixed(1)} cm في آخره. وتحليل الحلقة المأخوذة عيّناتها يضع الحد عند ${criticalKp('drone', DRONE_P, { Kp: 1, h: 0.05 }, { discrete: true }).toFixed(2)} N/m مع $h = 0.05\\,\\mathrm{s}$ (وعند ${criticalKp('drone', DRONE_P, { Kp: 1, h: 0.01 }, { discrete: true }).toFixed(2)} مع $h = 0.01\\,\\mathrm{s}$)، لا عند 16.44.`; },
          }),
          choice({
            question: 'لماذا ينخفض حدّ الاستقرار مع أخذ العيّنات؟',
            options: [{ id: 'hold', text: 'إمساك الأمر بين العيّنات يعمل عمل تأخرٍ قدره $h/2$ تقريبًا، فيزيد تأخر الطور عند تردد الاهتزاز' }, { id: 'noise', text: 'أخذ العيّنات يضيف ضجيجًا' }, { id: 'gain', text: 'أخذ العيّنات يرفع كسب المنظومة' }],
            answer: 'hold',
            feedback: (ctx, id) => {
              if (id !== 'hold') return 'انظر في الكسب: لم يتغير. الفرق في التوقيت.';
              const kd = criticalKp('drone', DRONE_P, { Kp: 1, h: 0.05 }, { discrete: true });
              const kdel = criticalKp('drone', DRONE_P, { Kp: 1, Ki: 0, Kd: 0, h: 0.01 }, { delay: 0.025 });
              return `نعم. عند $\\omega \\approx 3.9\\,\\mathrm{rad/s}$ يكلّف تأخرُ $h/2 = 0.025\\,\\mathrm{s}$ نحو ${(3.87 * 0.025 * 180 / Math.PI).toFixed(1)}° من الطور، فيهبط الكسب الحرج من 16.44 إلى ${kd.toFixed(2)} N/m، أي بنحو ${((1 - kd / 16.44) * 100).toFixed(0)} %. والحلقة المستمرة مع تأخرٍ خالص قدره 0.025 s تعطي ${kdel.toFixed(2)} N/m: تكاد تطابقه.`;
            },
          }),
        ],
      },
      {
        id: 'c10-transfer', title: 'هيكلٌ آخر',
        vars: (rng) => ({ m: Math.round((0.8 + rng.next() * 0.8) * 100) / 100, b: Math.round((0.8 + rng.next() * 1.0) * 100) / 100, tau: Math.round((0.05 + rng.next() * 0.1) * 1000) / 1000 }),
        explain: { show: () => '$K_u = \\dfrac{b(m + b\\tau)}{m\\tau}$ لكل هيكلٍ من هذا الشكل.', derive: ['شرط Routh نفسه، وإنما تتغير الأعداد.'] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `حالة جديدة: هيكل شحنٍ فيه $m = ${ctx.vars.m}\\,\\mathrm{kg}$ و$b = ${ctx.vars.b}\\,\\mathrm{N\\cdot s/m}$، وتأخر محركه $\\tau = ${ctx.vars.tau}\\,\\mathrm{s}$.`,
            question: 'تنبّأ بكسبه الحرج تحت التحكم التناسبي في النموذج المستمر.',
            value: (ctx) => criticalKp('drone', { m: ctx.vars.m, b: ctx.vars.b, tau: ctx.vars.tau, g: G }, { Kp: 1, Ki: 0, Kd: 0, h: 0.01 }), tol: { rel: 0.04 }, unit: 'N/m',
            hints: () => ['$K_u = \\dfrac{b(m + b\\tau)}{m\\tau}$.'],
            solution: (ctx, v) => `$\\dfrac{${ctx.vars.b} \\times (${ctx.vars.m} + ${ctx.vars.b} \\times ${ctx.vars.tau})}{${ctx.vars.m} \\times ${ctx.vars.tau}} = ${v.toFixed(2)}\\,\\mathrm{N/m}$، ويوافقه تحليل الأقطاب.`,
          }),
        ],
      },
    ],
  },

  {
    id: 'ch11', num: 11, title: 'طيف العاصفة', place: 'فجّ العاصفة', skill: 'الاستجابة الترددية، ومخطط بودي، وعرض النطاق، وهامشا الكسب والطور، ودالة الحساسية $S$ والدالة المتمّمة $T$.',
    missions: [
      {
        id: 'c11-spectrum', title: 'أيُّ الهبّات تنفذ؟',
        explain: {
          show: (c, s) => `الحمل الآن ${sgnN(s.load, 2)} N.`,
          derive: [
            ...FREQ_LESSON,
            R`والتكامل يصغّر $|S|$ عند الترددات المنخفضة (لأن $|L|$ فيها كبير جدًا)، وقصور العوسق يصغّر $|G_F|$ عند الترددات العالية، وبينهما تنفذ الهبّات. وانتبه: $G_F$ نفسه فيه مكامل يكبّر الترددات المنخفضة، فلا يغلبه التكامل إلا تحت تردد يحدده $K_i$.`,
          ],
        },
        beats: [
          predict({
            id: 'storm', askBefore: true,
            say: 'فجّ العاصفة يدفع موجاتٍ. الضبط: $K_p = 8$، $K_i = 2$، $K_d = 3$. وقد تأتي هبّةٌ جيبية سعتها ±2 N بطيئةً (0.05 Hz)، أو بتردد 0.3 Hz، أو سريعة (3 Hz).',
            setup: () => ({ cfg: stormCfg(0.3), scene: scene({ time: 'storm', yMin: 1.4, yMax: 2.6 }), panels: ['height', 'thrust'] }),
            question: 'أيّ تردد يهزّ العوسق أشد؟',
            options: [{ id: '0.05', text: 'موجاتٌ بطيئة، 0.05 Hz' }, { id: '0.3', text: 'متوسطة، 0.3 Hz' }, { id: '3', text: 'سريعة، 3 Hz' }],
            outcome: () => { const a = ['0.05', '0.3', '3'].map((f) => [f, ampOf(flyNow(stormCfg(Number(f))))]); return a.sort((x, y) => y[1] - x[1])[0][0]; },
            reveal: () => { const a = [0.05, 0.3, 3].map((f) => `${f} Hz: ±${(ampOf(flyNow(stormCfg(f))) * 100).toFixed(1)} cm`); return `الاهتزاز المقيس: ${a.join('، ')}. التكامل يصدّ الموجات البطيئة، وصدّ هنا عند 0.05 Hz شيئًا يسيرًا. والسريعة يرشّحها قصور العوسق فلا يكاد يتحرك. وأشدّها نفاذًا ما بينهما.`; },
          }),
          lesson('رأيتَ أن التردد يحكم ما ينفذ. هذه الأداة التي تحسبه قبل الطيران: الاستجابة الترددية.', FREQ_LESSON),
          fly({
            say: 'ارسم الطيف بنفسك. غيّر تردد الهبّة، وطِر، وانظر كيف تقع نقاطك المقيسة على منحنى بودي للمقدار $|G_F S|$، أي من الحمل إلى الارتفاع.',
            objective: 'طِر بثلاثة ترددات في الأقل، أعلاها عشرة أضعاف أدناها في الأقل.',
            setup: () => ({ cfg: stormCfg(0.1), scene: scene({ time: 'storm', yMin: 1.4, yMax: 2.6 }), params: ['fdist'], panels: ['height', 'thrust'], mutate: sineMutate }),
            extraUI: (api) => liveBode(api, { f: () => api.fv.currentCfg().meta?.f ?? 0.3 }),
            check: (run, ctx) => {
              const f = run.cfg.meta.f, amp = ampOf(run);
              const pts = ctx.store.points = (ctx.store.points || []).filter((p) => p.f !== f).concat([{ f, amp }]);
              const bd = bode('drone', DRONE_P, run.cfg.ctrl, { wMin: 2 * Math.PI * f, wMax: 2 * Math.PI * f * 1.0001, n: 2 })[0];
              const fs = pts.map((p) => p.f); const span = Math.max(...fs) / Math.min(...fs);
              const ok = pts.length >= 3 && span >= 10;
              return { ok, pending: !ok, msg: `${f} Hz: المقيس ±${(amp * 100).toFixed(2)} cm، ومنحنى بودي يتنبأ بـ ±${(2 * bd.magYd * 100).toFixed(2)} cm. الترددات التي طرتَ بها: ${fs.sort((a, b) => a - b).join('، ')} Hz${ok ? '.' : '، فواصِل.'}` };
            },
          }),
          numeric({
            question: 'من منحنى بودي للمقدار $|G_F S|$ في هذا الضبط: عند أي تردد (بالهرتز) تهزّ الهبّاتُ العوسقَ أشد؟',
            value: () => { const pts = bode('drone', DRONE_P, { Kp: 8, Ki: 2, Kd: 3, Tf: 0.04, h: 0.01 }, { wMin: 0.1, wMax: 100, n: 600 }); const best = pts.reduce((a, p) => (p.magYd > a.magYd ? p : a)); return best.w / (2 * Math.PI); },
            tol: { rel: 0.3 }, unit: 'Hz', digits: 2,
            hints: () => { const pts = bode('drone', DRONE_P, { Kp: 8, Ki: 2, Kd: 3, Tf: 0.04, h: 0.01 }, { wMin: 0.1, wMax: 100, n: 600 }); const at = (f) => pts.reduce((a, p) => (Math.abs(p.w - 2 * Math.PI * f) < Math.abs(a.w - 2 * Math.PI * f) ? p : a)).magYd; return ['ابحث عن قمة المنحنى البرتقالي الذي رسمتَه في الطيرة السابقة، واقرأ $\\omega$ بالراديان في الثانية، ثم اقسمه على $2\\pi$.', `قيم $|G_F S|$ من المنحنى نفسه، بالسنتيمتر لكل نيوتن: ${[0.05, 0.1, 0.15, 0.2, 0.3, 0.6, 1.2, 3].map((f) => `${f} Hz: ${(at(f) * 100).toFixed(2)}`).join('، ')}.`]; },
            solution: (ctx, v) => `القمة قرب ${v.toFixed(2)} Hz، أي $\\omega = ${(v * 2 * Math.PI).toFixed(2)}\\,\\mathrm{rad/s}$.`,
          }),
        ],
      },
      {
        id: 'c11-tradeoff', title: 'الصدّ والضجيج والمتانة',
        explain: {
          show: (c, s) => `الأمر ${fmtN(s.u, 2)} N.`,
          derive: MARGIN_LESSON,
        },
        beats: [
          lesson('ولا يكفي أن تصدّ الهبّات. هذه المقاييس الثلاثة التي يحكم بها كبير المهندسين على الضبط: الحساسية، والضجيج، والهامشان.', MARGIN_LESSON),
          fly({
            say: 'دافِع عن الموازنة: عاصفة ±2 N بتردد 0.3 Hz، ومقياس ارتفاعٍ ضجيجه 1 cm، وقاعدة المتانة عند كبير المهندسين.',
            objective: 'الاهتزاز عند 0.3 Hz ≤ ±20 cm · ضجيج الأمر (انحرافه المعياري) ≤ 2.1 N · الحساسية القصوى $M_s \\le 1.7$.',
            setup: () => ({ cfg: stormCfg(0.3, { Kp: 4, Ki: 0.5, Kd: 2 }, { noise: 0.01 }), scene: scene({ time: 'storm', yMin: 1.2, yMax: 2.8 }), params: [{ id: 'Kp', min: 4, max: 16, step: 1 }, { id: 'Ki', min: 0, max: 8, step: 1 }, { id: 'Kd', min: 1, max: 6, step: 0.5 }], panels: ['height', 'terms', 'thrust'], mutate: sineMutate }),
            extraUI: (api) => liveBode(api, { key: 'magS', label: '|S|', f: 0.3 }),
            check: (run) => {
              const amp = ampOf(run); const sd = M.stdIn(run.log, 'u', 4, run.cfg.duration); const mg = margins('drone', DRONE_P, run.cfg.ctrl);
              const fails = [];
              if (amp > 0.2) fails.push(`الاهتزاز ±${(amp * 100).toFixed(1)} cm`);
              if (sd > 2.1) fails.push(`ضجيج الأمر ${sd.toFixed(2)} N`);
              if (mg.Ms > 1.7) fails.push(`$M_s = ${mg.Ms.toFixed(2)}$ (هشّ)`);
              return { ok: !fails.length, msg: `الاهتزاز ±${(amp * 100).toFixed(1)} cm، وضجيج الأمر ${sd.toFixed(2)} N، و$M_s = ${mg.Ms.toFixed(2)}$، وهامش الطور ${mg.pm.toFixed(0)}°.${fails.length ? ` تجاوز الحد: ${fails.join('، ')}.` : ''}` };
            },
            record: 'control', compare: { r1: 2 },
          }),
          choice({
            question: (ctx) => { const r = ctx.lastRun; const c = r?.cfg?.ctrl ?? { Kp: 12, Ki: 4, Kd: 4 }; const hot = { ...c, Kp: c.Kp + 4, Ki: c.Ki + 2 }; const mg = margins('drone', DRONE_P, hot); return `يقترح أحدهم أن ترفع $K_p$ بمقدار 4 و$K_i$ بمقدار 2 فوق ضبطك ليصغر الاهتزاز أكثر. فيعطي التحليل لذلك $M_s = ${mg.Ms.toFixed(2)}$ وهامش طورٍ ${mg.pm.toFixed(0)}°. فبمَ تجيبه؟`; },
            options: [{ id: 'trade', text: 'يصغر الاهتزاز وتضعف المتانة: خطأٌ يسير في النموذج أو تأخرٌ زائد قد يجعل الحلقة ترنّ أو تفقد استقرارها' }, { id: 'free', text: 'افعل: الكسب الأكبر خيرٌ دائمًا' }, { id: 'noeffect', text: 'لن يتغير الاهتزاز' }],
            answer: 'trade',
            feedback: (ctx, id) => (id === 'trade' ? 'هذه هي الموازنة: صدّ الهبّة عند 0.3 Hz يُشترى بحساسيةٍ أعلى قرب تردد العبور. والهامش تأمينك من خطأ النموذج.' : 'انظر في الهامشين: سرير الماء يرفع $|S|$ قرب تردد العبور.'),
          }),
        ],
      },
      {
        id: 'c11-margin', title: 'كم تأخرًا يحتمل؟',
        vars: (rng) => ({ Kp: [6, 8, 10][rng.int(0, 2)], Kd: [2.5, 3, 3.5][rng.int(0, 2)] }),
        explain: {
          show: () => 'التأخر الذي تحتمله الحلقة: $\\theta_{\\max} = \\varphi_m/\\omega_c$.',
          derive: [
            R`التأخر الخالص $\theta$ يضرب $L$ في $e^{-i\omega\theta}$: طوله 1 فلا يغيّر $|L|$، وزاويته $-\omega\theta$ فيؤخر الطور. وعند تردد العبور تحتمل الحلقة تأخرًا في الطور يساوي هامش الطور:`,
            R`$$\theta_{\max} = \frac{\varphi_m\ (\mathrm{rad})}{\omega_c}$$`,
            R`وهذا الحد دقيقٌ للحلقة المستمرة إذا عبر $|L|$ الواحدَ مرةً واحدة، لأن التأخر لا يغيّر $|L|$ فلا يتحرك $\omega_c$. وفي الطيران يختلف قليلًا: المتحكم رقمي يضيف نحو $h/2$، والتأخر يُقرَّب إلى عدد صحيح من العيّنات.`,
          ],
        },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `حالة جديدة: ضبط PD فيه $K_p = ${ctx.vars.Kp}$ و$K_d = ${ctx.vars.Kd}$. وتذكّر: التأخر $\\theta$ لا يغيّر سعة الجيب، ويؤخر طوره $\\omega\\theta$ راديانًا.`,
            question: (ctx) => { const mg = margins('drone', DRONE_P, { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Tf: 0.04, h: 0.01 }); return `يعطي تحليل المختبر هامش طورٍ ${mg.pm.toFixed(1)}° عند $\\omega_c = ${mg.wc.toFixed(2)}\\,\\mathrm{rad/s}$. قدّر أكبر تأخرٍ للمرحِّل (بالثواني) قبل أن تفقد الحلقة استقرارها.`; },
            value: (ctx) => { const mg = margins('drone', DRONE_P, { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Tf: 0.04, h: 0.01 }); return (mg.pm * Math.PI / 180) / mg.wc; },
            tol: { rel: 0.05 }, unit: 's', digits: 3,
            hints: () => ['حوِّل الدرجات إلى راديان (اضرب في $\\pi/180$)، ثم اقسم على $\\omega_c$.'],
            solution: (ctx, v) => `$\\theta_{\\max} \\approx ${v.toFixed(3)}\\,\\mathrm{s}$.`,
            after: (ctx, v) => { const c = (d) => drone({ ctrl: { Kp: ctx.vars.Kp, Kd: ctx.vars.Kd, Ki: 0 }, target: { r0: 2.1 }, init: { y: 2, Fmatch: true }, duration: 20, actuator: { delay: Math.round(d * 100) / 100 } }); const lo = swingTrend(flyNow(c(v * 0.8))), hi = swingTrend(flyNow(c(v * 1.25))); return `امتُحن في الطيران: مع تأخر ${(Math.round(v * 0.8 * 100) / 100).toFixed(2)} s ${lo.grows ? 'ينمو' : 'يضمحل'} الاهتزاز، ومع ${(Math.round(v * 1.25 * 100) / 100).toFixed(2)} s ${hi.grows ? 'ينمو' : 'يضمحل'}.`; },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch12', num: 12, title: 'كبير المهندسين', place: 'مستشفى القمة', skill: 'التحكم المتتالي، وجدولة الكسب، والنقل بلا صدمة من اليدوي إلى الآلي، ومعرفة متى يكفي متحكمٌ أبسط.',
    missions: [
      {
        id: 'c12-cascade', title: 'حلقتان',
        explain: {
          show: (c, s) => s.vRef != null ? `الحلقة الخارجية تطلب ${sgnN(s.vRef, 2)} m/s، والعوسق يتحرك بـ ${sgnN(s.v, 2)} m/s.` : `حلقة واحدة: الحد التناسبي ${sgnN(s.P, 2)} N، والتفاضلي ${sgnN(s.D, 2)} N.`,
          derive: [
            R`**التحكم المتتالي** (cascade control): الحلقة الخارجية تحوّل خطأ الارتفاع إلى سرعة صعودٍ مطلوبة، مقصوصةً إلى $\pm v_{\max}$، والحلقة الداخلية تحوّل خطأ السرعة إلى دفع بمتحكم PI:`,
            R`$$\begin{aligned}v_{ref} &= \operatorname{sat}_{\pm v_{\max}}\big(K_{po}\,e\big)\\ u &= u_0 + K_{pv}\,(v_{ref} - \hat v) + K_{iv}\int (v_{ref} - \hat v)\,dt\end{aligned}$$`,
            R`فالقيد حدُّ سرعةٍ تقوله بلغة الفيزياء، والتكامل الداخلي يحمل وزن الطرد، فلا تحتاج الحلقة الخارجية إلى ذاكرة.`,
            R`**قواعد الكتاب للمتغير الثانوي:** صلةٌ واضحة بينه وبين المتغير الأساسي، وأن تقع الاضطرابات المهمة داخل الحلقة الداخلية، وأن تكون الداخلية أسرع من الخارجية بوضوح (يقترح الكتاب أن يكون متوسط زمن المكوث في الخارجية خمسة أضعافه في الداخلية في الأقل)، وأن تحتمل الداخلية كسبًا عاليًا. وتُضبط الداخلية أولًا والخارجية في اليدوي، ثم تُضبط الخارجية.`,
            R`وينبّه الكتاب: إذا كانت المرحلة الخارجية مكاملًا، والارتفاع تكامل السرعة، فالتكامل في الحلقة الداخلية فيه حدٌّ تناسبي على الارتفاع، لأن $\int \hat v\,dt = y$. فيلزم عندئذ خفض $K_{po}$. وهو هنا مقبول لأنه يحمل الوزن.`,
          ],
        },
        beats: [
          fly({
            say: 'يريد مستشفى القمة صعودًا 6 m بطردٍ وزنه 0.3 kg، ولقاحُه لا يحتمل سرعةً فوق 2 m/s. قارِن PID المفرد بالتحكم المتتالي (cascade control)، وفيه حلقةٌ خارجية تطلب سرعةً وحلقةٌ داخلية تمسكها.',
            objective: 'سرعة الصعود ≤ 2.0 m/s · التجاوز ≤ 0.1 m · الثبات عند 6 ± 0.1 m ثانيةً كاملة قبل 7 s.',
            setup: () => ({ cfg: climbCfg(), scene: scene({ time: 'day', yMin: -0.4, yMax: 7.5, band: { half: 0.1 }, deadline: 7 }), choices: ['structure'], params: [{ id: 'vMax', min: 0.5, max: 4, step: 0.25 }, { id: 'KpO', min: 0.5, max: 4, step: 0.5 }], panels: ['height', 'terms', 'thrust'] }),
            check: (run) => { const vmax = Math.max(...run.log.map((p) => p.v)); const os = M.peak(run.log).y - 6; const hd = M.hold(run.log, 6, 0.1, 1, 7); const ok = vmax <= 2 && os <= 0.1 && hd.ok; return { ok, holdOk: hd.ok, msg: `${run.cfg.ctrl.structure === 'cascade' ? 'التتالي' : 'PID المفرد'}: أعلى سرعة ${vmax.toFixed(2)} m/s، والتجاوز ${Math.max(0, os).toFixed(2)} m، و${hd.ok ? `الثبات من ${hd.start.toFixed(2)} s` : 'لا ثبات قبل 7 s'}.`, marks: hd.ok ? [{ t: hd.start, label: 'الثبات', kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 6, band: 0.1 }), record: 'control', compare: { r1: 6 },
          }),
          choice({
            question: 'لماذا يفي التتالي بحدّ السرعة ولا يفي به PID المفرد؟',
            options: [{ id: 'clamp', text: 'حلقته الخارجية تطلب سرعة، والطلب مقصوص إلى $v_{\\max}$، ثم تمسك الحلقة الداخلية تلك السرعة' }, { id: 'gain', text: 'لأن كسوبه أصغر، لا غير' }, { id: 'ff', text: 'لأنه يستعمل التغذية الأمامية' }],
            answer: 'clamp',
            feedback: (ctx, id) => (id === 'clamp' ? 'نعم: القيد يسكن إشارةً أنت تتحكم فيها. وPID المفرد لا يرى إلا خطأ الارتفاع، فسرعته ما تنتجه الحركة.' : 'قارِن الطيرتين: لا يحدّ PID المفرد سرعته إلا إذا أبطأ في كل شيء.'),
          }),
        ],
      },
      {
        id: 'c12-schedule', title: 'جدوِل الكسوب',
        explain: {
          show: (c, s, ses) => { const k = ses?.cfg?.ctrl; const sc = s.sc ?? (k?.schedule && k.mNominal ? k.mEstimate / k.mNominal : 1); return `معامل الجدولة $m_{est}/m_{nom} = ${sc.toFixed(2)}$ (الكتلة المقدَّرة على الكتلة الاسمية)${k?.schedule ? '' : '، والجدولة معطّلة'}.`; },
          derive: [
            R`الطائرة الأثقل تتسارع بالقوة نفسها أقل: $\ddot y = F/m$. فالكسوب نفسها تعطي حلقةً أبطأ وأقل تخميدًا، ففي نموذج الكتلة والنابض من الفصول الأولى $\zeta = \frac{b + K_d}{2\sqrt{m\,K_p}}$، فإذا زادت $m$ نقص $\zeta$.`,
            R`**جدولة الكسب** (gain scheduling) تضرب $K_p$ و$K_i$ و$K_d$ في $m_{est}/m_{nom}$، فتسلك الحلقة مع كل حمولة السلوكَ الذي صُممت له، إن صدق التقدير. والتغذية الأمامية تحمل الوزن الزائد: $u_{ff} = m_p\,g$.`,
            R`وفي الكتاب: متغيّرٌ مقيس يسمى **متغير الجدولة** يختار معاملات المتحكم من جدول. وهي أولى من التكيّف المستمر إذا تغيرت ديناميكا العملية تغيرًا يُتنبأ به من إشارات مقيسة: أبسط وأسرع وأمتن.`,
          ],
        },
        beats: [
          fly({
            say: 'تتراوح الطرود بين لا شيء و0.8 kg، والمستشفى يريد كل طردٍ على الرف سريعًا. والموزِّع يعرف كتلة كل طرد. والضبط ($K_p = 8$، $K_d = 3$، $K_i = 0$، مع تغذية أمامية للحمولة) يُحكم عليه بالطرود الثلاثة.',
            objective: 'لكلٍّ من 0 و0.4 و0.8 kg: التجاوز ≤ 8 %، ويبدأ الثبات داخل 5 cm قبل 1.2 s ويدوم ثانية، في خطوة 0.5 m.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 0, schedule: false }, params: { payload: 0.8 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }), scene: scene({ yMin: 1.6, yMax: 3.1 }), choices: ['schedule'], params: [{ id: 'Kd', min: 1, max: 6, step: 0.5 }], mutate: (c) => { const mp = c.params.payload; c.ctrl = { ...c.ctrl, mNominal: 1, mEstimate: 1 + mp, ff: mp * G }; } }),
            check: (run) => {
              const rs = scheduleRuns(run.cfg);
              const rows = rs.map(({ mp, run: r }) => ({ mp, os: M.overshoot(r.log, 2, 2.5), hd: M.hold(r.log, 2.5, 0.05, 1, 2.2) }));
              const ok = rows.every((r) => r.os <= 8 && r.hd.ok);
              return { ok, msg: rows.map((r) => `${r.mp} kg: التجاوز ${fmtN(r.os, 1)} %، و${r.hd.ok ? `الثبات من ${r.hd.start.toFixed(2)} s` : 'لم يثبت قبل 1.2 s'}`).join(' · ') + (run.cfg.ctrl.schedule ? ' (كسوب مجدولة)' : ' (كسوب ثابتة)') };
            },
            record: 'control',
          }),
          choice({
            question: 'كتب الموزِّع 0.4 kg، والطرد في الحقيقة 0.8 kg. ماذا يفعل المتحكم المجدول؟',
            options: [{ id: 'detuned', text: 'يسلك سلوك متحكمٍ غير مجدول ضُبط لكتلة خاطئة: تخميدٌ أقل، والتغذية الراجعة تحمل الوزن الناقص' }, { id: 'perfect', text: 'لا يتغير شيء: الجدولة تحصّنه' }, { id: 'crash', text: 'يفقد استقراره في الحال' }],
            answer: 'detuned',
            feedback: (ctx, id) => { const c = drone({ ctrl: { Kp: 8, Kd: 3, Ki: 0, schedule: true, mNominal: 1, mEstimate: 1.4, ff: 0.4 * G }, params: { payload: 0.8 }, target: { r0: 2.5 }, init: { y: 2, Fmatch: true }, duration: 6 }); const r = flyNow(c); return id === 'detuned' ? `أصبتَ، والمحاكاة تقول: تجاوز ${fmtN(M.overshoot(r.log, 2, 2.5), 1)} %، ويستقر دون الهدف بـ ${fmtN(M.finalError(r.log, 1), 3)} m لأنه بلا تكامل. ولا تصلح الجدولة إلا بصلاح متغير الجدولة.` : `المحاكاة: تجاوز ${fmtN(M.overshoot(r.log, 2, 2.5), 1)} %، وخطأ نهائي ${fmtN(M.finalError(r.log, 1), 3)} m.`; },
          }),
        ],
      },
      {
        id: 'c12-handover', title: 'سلِّمه بلا صدمة',
        explain: {
          show: (c, s) => `النمط ${s.mode === 'manual' ? 'يدوي' : s.mode === 'auto' ? 'آلي' : s.mode}. الأمر ${fmtN(s.u, 2)} N، والحد التكاملي ${sgnN(s.I, 2)} N.`,
          derive: [
            R`**النقل بلا صدمة** (bumpless transfer): في النمط اليدوي يتتبّع التكامل الأمرَ اليدوي: $I = u_{man} - (u_0 + u_{ff} + P + D)$. فإذا حانت لحظة التحويل ساوى الخرجُ الآليُّ الخرجَ اليدوي، فلا صدمة.`,
            R`وبلا تتبّع يبدأ $I$ بما كان فيه (هنا صفر)، فيقفز الأمر بالفرق، وهو هنا قريبٌ من وزن الطرد $0.3 \times 9.81 = 2.94\,\mathrm{N}$.`,
            R`ويعرض الكتاب طرقًا أخرى: الصيغة التزايدية بمكاملٍ واحد للخرج تنقل بلا صدمة من نفسها. وكذلك تغيير المعاملات في أثناء العمل: يجب أن يكون المخزون هو الحد التكاملي نفسه $\int \frac{K}{T_i}\,e\,dt$، لا $\int e\,dt$ مضروبًا بعدُ في $K/T_i$، وإلا قفز الأمر كلما غُيّر الكسب. وهكذا تخزّن هذه اللعبة $I$ بالنيوتن.`,
          ],
        },
        beats: [
          fly({
            say: 'منقذٌ يطير العوسق بيده على ارتفاع 1.5 m حاملًا 0.3 kg، ثم يسلّمه إلى الطيار الآلي عند 3 s.',
            objective: 'عند التسليم: لا يقفز الدفع أكثر من 0.5 N، ويبقى العوسق داخل 5 cm.',
            setup: () => ({ cfg: handoverCfg(), scene: scene({ yMin: 0.8, yMax: 2.2, band: { half: 0.05 } }), choices: ['bumpless'], panels: ['height', 'terms', 'thrust'] }),
            check: (run) => { const i = run.log.findIndex((p) => p.t >= 3); const jump = Math.abs(run.log[i].u - run.log[i - 1].u); const lo = M.trough(run.log, { t0: 3 }).y, hi = M.peak(run.log, { t0: 3 }).y; const ok = jump <= 0.5 && lo >= 1.45 && hi <= 1.55; return { ok, msg: `قفزة الدفع عند التحويل ${jump.toFixed(2)} N، والارتفاع بعده بين ${lo.toFixed(3)} و${hi.toFixed(3)} m.`, marks: [{ t: 3, label: 'التسليم', kind: 'switch' }] }; },
            record: 'control',
          }),
        ],
      },
      {
        id: 'c12-simplest', title: 'متحكمٌ بقدر الحاجة',
        vars: (rng) => ({ kind: rng.next() < 0.5 ? 'calm' : 'windy' }),
        explain: { show: () => 'لكل قطعةٍ تزيدها في المتحكم ثمن: جهد الضبط، وأبوابٌ جديدة للعطل، وأمورٌ تشرحها لمن يأتي بعدك من المهندسين.', derive: ['لا يلزم التكامل إلا إذا كانت قوةٌ دائمة لا يعرفها دفع التحويم. ويستحق التتالي مكانه إذا كان في الداخل متغيرٌ يستحق أن يُقيَّد (السرعة)، أو اضطرابٌ سريع يدخل الحلقة الداخلية.'] },
        beats: [
          info({
            say: (ctx) => `حالة جديدة: يطلب كبير المهندسين أبسط متحكمٍ يفي بمواصفة ${ctx.vars.kind === 'calm' ? 'يومٍ هادئ' : 'يومٍ عاصف (تيارٌ هابط ثابت 1.5 N من 4 s)'}: خطوة 0.5 m، والتجاوز ≤ 10 %، والخطأ النهائي ≤ 3 cm، والثبات داخل 5 cm ثانيةً كاملة قبل 4 s.`,
            body: (ctx) => { const sp = archSpec(ctx.vars.kind); return [h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 'المتحكم'), h('th', {}, 'التجاوز'), h('th', {}, 'الخطأ النهائي'), h('th', {}, 'الثبات قبل 4 s'))), h('tbody', {}, ...ARCHS.map((a) => { const r = flyNow(sp.cfg(a.ctrl)); const hd = M.hold(r.log, 2.5, 0.05, 1, 4); return h('tr', {}, h('th', {}, a.text), h('td', {}, `${fmtN(M.overshoot(r.log, 2, 2.5), 1)} %`), h('td', {}, `${fmtN(M.finalError(r.log, 1) * 100, 1)} cm`), h('td', {}, hd.ok ? `من ${hd.start.toFixed(2)} s` : 'لا')); }))), h('p.small', {}, 'كل صفٍّ طيرةٌ محاكاة للمواصفة.')]; },
          }),
          choice({
            record: 'transfer',
            question: 'ما أبسط متحكمٍ يفي بالمواصفة؟',
            options: ARCHS.map((a) => ({ id: a.id, text: a.text })),
            answer: (ctx) => simplestPassing(ctx.vars.kind),
            feedback: (ctx, id, ans) => (id === ans ? `نعم. ${ans === 'pd' ? 'لا حمل دائم، فدفع التحويم مضبوط، والتكامل لا يزيد إلا خطر التجاوز.' : ans === 'pid' ? 'التيار الهابط الثابت يحتاج إلى تكامل، والتتالي لا يضيف شيئًا تطلبه هذه المواصفة.' : 'انظر في الجدول مرة أخرى.'}` : 'اقرأ الجدول: أيُّ الصفوف أقلها تعقيدًا وهو يفي بكل حد؟'),
          }),
        ],
      },
    ],
  },
];
void clear; void fmt; void continueBtn;
