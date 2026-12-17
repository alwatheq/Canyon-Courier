// Final exam screen — defend your design. Built on the mission screen (canyon + keeper card), with
// custom stages. All grading is in src/game/exam.js and uses real flights of the winch model.

import { h, clear, fmt, announce, setRich } from './dom.js';
import { MissionScreen } from './mission.js';
import { ParamPanel } from './controls.js';
import { continueBtn } from './beats.js';
import { audio } from './audio.js';
import { PAL } from './flightview.js';
import { CHOICES } from '../game/params.js';
import * as X from '../game/exam.js';
import { L } from '../i18n.js';

const CH = { id: 'exam', num: null, title: L('الامتحان النهائي: دافِع عن تصميمك', 'Final exam: defend your design') };
const DESIGN_PARAMS = [
  { id: 'Kp', unit: 'N·m/m', max: 30, step: 0.25, help: L('العزم لكل متر من خطأ الارتفاع.', 'Torque per metre of height error.') },
  { id: 'Ki', unit: 'N·m/(m·s)', max: 30, step: 0.25, help: L('الكسب التكاملي، ويُخزَّن $I$ بوحدة N·m.', 'The integral gain; $I$ is stored in N·m.') },
  { id: 'Kd', unit: 'N·m·s/m', max: 10, step: 0.1, help: L('العزم لكل m/s من سرعة الصندوق المقيسة.', 'Torque per m/s of the measured crate speed.') },
  'Tf', { id: 'bw', name: L('وزن المرجع', 'Setpoint weight') }, { id: 'ramp', unit: 'm/s', max: 3 },
];
const DESIGN_CHOICES = ['aw', 'dSource'];
const SCENE = { time: 'day', band: { half: X.SPEC.band }, yMin: -0.4, yMax: 2.3, ground: null, arches: [{ t0: 0, t1: X.SPEC.snagT, y: X.SPEC.peakMax }], deadline: X.SPEC.settleBy };
// Plain text (also used in title attributes), so no $…$ here.
const fmtCase = (k) => L(`الكتلة ${fmt(k.m, 2)} kg · القصور ${fmt(k.J, 3)} kg·m² · الاحتكاك ${fmt(k.c, 1)} N·s/m · تأخر المحرك ${fmt(k.tauM, 3)} s · المرحِّل ${fmt(k.delay, 3)} s${k.snagF ? ` · العلوق ${fmt(k.snagF, 1)} N` : ''}`, `mass ${fmt(k.m, 2)} kg · inertia ${fmt(k.J, 3)} kg·m² · friction ${fmt(k.c, 1)} N·s/m · motor lag ${fmt(k.tauM, 3)} s · relay ${fmt(k.delay, 3)} s${k.snagF ? ` · snag ${fmt(k.snagF, 1)} N` : ''}`);
const choiceName = (id, v) => CHOICES[id].options.find(([val]) => val === v)?.[1] ?? v;
const num = (v, d) => String(+(+v).toFixed(d));
const designText = (d) => L(`$K_p = ${num(d.Kp, 2)}$، $K_i = ${num(d.Ki, 2)}$، $K_d = ${num(d.Kd, 2)}$، $T_f = ${num(d.Tf, 3)}\\,\\mathrm{s}$، $b = ${num(d.bw, 2)}$، منحدر الهدف ${d.ramp > 0 ? `${fmt(d.ramp, 2)} m/s` : 'معطّل'}، الحماية من تراكم التكامل: ${choiceName('aw', d.aw)}، والتفاضل على ${choiceName('dSource', d.dSource)}`, `$K_p = ${num(d.Kp, 2)}$, $K_i = ${num(d.Ki, 2)}$, $K_d = ${num(d.Kd, 2)}$, $T_f = ${num(d.Tf, 3)}\\,\\mathrm{s}$, $b = ${num(d.bw, 2)}$, target ramp ${d.ramp > 0 ? `${fmt(d.ramp, 2)} m/s` : 'off'}, anti-windup: ${choiceName('aw', d.aw)}, derivative on ${choiceName('dSource', d.dSource)}`);
const designFromCfg = (cfg) => X.sanitizeDesign({ ...cfg.ctrl });
// Arabic counting for revisions.
const revisionsText = (n) => L((n === 1 ? 'مراجعة واحدة' : n === 2 ? 'مراجعتان' : `${n} مراجعات`), (n === 1 ? 'one revision' : `${n} revisions`));
const revisionsAcc = (n) => L((n === 1 ? 'مراجعة واحدة' : n === 2 ? 'مراجعتين' : `${n} مراجعات`), (n === 1 ? 'one revision' : `${n} revisions`));

function specTable() {
  const S = X.SPEC;
  return h('table.metrics', {}, h('tbody', {},
    h('tr', {}, h('th', {}, L('الرفع', 'Lift')), h('td', {}, L(`من 0 إلى ${S.r} m عند $t = 0$، والصندوق ساكن في البدء`, `From 0 to ${S.r} m at $t = 0$; the crate starts at rest`))),
    h('tr', {}, h('th', {}, L('التجاوز', 'Overshoot')), h('td', {}, L(`القمة لا تتجاوز ${S.peakMax} m (12 %)`, `Peak no higher than ${S.peakMax} m (12 %)`))),
    h('tr', {}, h('th', {}, L('الاستقرار', 'Settling')), h('td', {}, L(`داخل ±${S.band} m قبل ${S.settleBy} s، ويبقى فيه (${S.settleWindow} s على الأقل، قبل العلوق)`, `Inside ±${S.band} m by ${S.settleBy} s, and stays there (at least ${S.settleWindow} s, before the snag)`))),
    h('tr', {}, h('th', {}, L('العلوق', 'Snag')), h('td', {}, L(`عند ${S.snagT} s، بقوة تبلغ 25 N مدة ${S.snagDur} s: الهبوط لا يتجاوز ${S.dipMax} m`, `At ${S.snagT} s, a force of up to 25 N for ${S.snagDur} s: the dip is no more than ${S.dipMax} m`))),
    h('tr', {}, h('th', {}, L('العودة', 'Recovery')), h('td', {}, L(`العودة إلى ±${S.band} m في ${S.recoverWithin} s بعد العلوق`, `Back inside ±${S.band} m within ${S.recoverWithin} s after the snag`))),
    h('tr', {}, h('th', {}, L('العتاد', 'Hardware')), h('td', {}, L(`العزم بين 0 و${X.U_MAX} N·m، ونصف قطر الأسطوانة ${X.R_DRUM} m، ودور العيّنة ${X.H} s، وعزم الإمساك ${fmt(X.TRIM, 3)} N·m (محسوب لكتلة ${X.M_NOMINAL} kg)`, `Torque between 0 and ${X.U_MAX} N·m, drum radius ${X.R_DRUM} m, sample period ${X.H} s, holding torque ${fmt(X.TRIM, 3)} N·m (set for a mass of ${X.M_NOMINAL} kg)`)))));
}
function rangeTable() {
  return h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, L('الكمية', 'Quantity')), h('th', {}, L('المدى المعلن', 'Published range')))),
    h('tbody', {}, ...Object.values(X.RANGES).map((r) => h('tr', {}, h('th', {}, r.name), h('td', {}, L(`من ${r.lo} إلى ${r.hi} ${r.unit}`, `From ${r.lo} to ${r.hi} ${r.unit}`))))));
}
function resultsTable(results) {
  return h('table.metrics.exam-results', {},
    h('thead', {}, h('tr', {}, h('th', {}, L('الحالة', 'Case')), h('th', {}, L('القمة', 'Peak')), h('th', {}, L('الاستقرار', 'Settling')), h('th', {}, L('الهبوط', 'Dip')), h('th', {}, L('العودة', 'Recovery')), h('th', {}, ''))),
    h('tbody', {}, ...results.map((r) => {
      const c = r.grade.checks;
      const cell = (i, digits = 2) => h(`td.${c[i].ok ? 'better' : 'worse'}`, {}, c[i].value == null ? L('لم يتحقق', 'not met') : fmt(c[i].value, digits));
      return h('tr', {}, h('th', { title: fmtCase(r.kase) }, X.caseName(r.kase)), cell(0, 3), cell(1), cell(2, 3), cell(3), h('td', {}, r.grade.ok ? L('✓ نجح', '✓ passed') : L('✗ أخفق', '✗ failed')));
    })));
}

// Tiny two-trace plot for the block assembly check.
function drawTraces(cv, ref, mine, firstBad) {
  const g = cv.getContext('2d'); const dpr = Math.min(2, devicePixelRatio || 1);
  const W = cv.clientWidth || 320, H = cv.clientHeight || 160;
  cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.textAlign = 'left'; // labels start at the given x whatever their script
  g.fillStyle = '#1f1612'; g.fillRect(0, 0, W, H);
  const PL = 34, R = W - 8, T = 18, B = H - 20, n = ref.u.length;
  const all = [...ref.u, ...mine.filter(Number.isFinite)];
  const lo = Math.min(0, ...all), hi = Math.max(X.U_MAX, ...all.map((v) => Math.min(v, 40)));
  const xs = (k) => PL + (R - PL) * k / (n - 1), ys = (v) => B - (B - T) * (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo || 1);
  g.strokeStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.moveTo(PL, ys(X.U_MAX)); g.lineTo(R, ys(X.U_MAX)); g.stroke();
  g.fillStyle = '#cdbba5'; g.font = '11px system-ui'; g.fillText(L(`حدّ العزم ${X.U_MAX} N·m`, `torque limit ${X.U_MAX} N·m`), PL + 4, ys(X.U_MAX) - 3); g.fillText('0', 4, ys(0) + 4);
  g.fillText(L(`الزمن حتى ${fmt(ref.t.at(-1), 1)} s`, `time up to ${fmt(ref.t.at(-1), 1)} s`), R - 90, H - 5);
  const line = (arr, col, dash) => { g.strokeStyle = col; g.setLineDash(dash); g.lineWidth = 2; g.beginPath(); arr.forEach((v, k) => { if (!Number.isFinite(v)) return; k ? g.lineTo(xs(k), ys(v)) : g.moveTo(xs(k), ys(v)); }); g.stroke(); g.setLineDash([]); };
  line(ref.u, PAL?.target ?? '#ffd27a', []);
  if (mine.length) line(mine, '#7fd1ff', [5, 4]);
  g.fillStyle = PAL?.target ?? '#ffd27a'; const refLabel = L('— الأمر المرجعي u', '— reference command u'); g.fillText(refLabel, PL + 4, 12); g.fillStyle = '#7fd1ff'; g.fillText(L('- - برنامجك', '- - your program'), Math.max(PL + 120, PL + 16 + g.measureText(refLabel).width), 12);
  if (firstBad >= 0) { g.strokeStyle = '#ff7a6b'; g.beginPath(); g.moveTo(xs(firstBad), T); g.lineTo(xs(firstBad), B); g.stroke(); g.fillStyle = '#ff7a6b'; g.fillText(L('أول اختلاف', 'first mismatch'), Math.min(xs(firstBad) + 4, R - 80), T + 12); }
}

export class ExamScreen extends MissionScreen {
  constructor(app) {
    const attempt = app.progress.data.missions['final-exam']?.attempts || 0;
    const seed = X.examSeed(attempt);
    const mission = { id: 'final-exam', title: L('دافِع عن تصميمك', 'Defend your design'), beats: [] };
    super(app, CH, mission);
    const ex = {
      seed, attempt, unit: X.testUnit(seed), design: { ...X.DESIGN_DEFAULT }, frozen: null, tests: [], model: { ...X.NOMINAL_CASE },
      results: null, revisions: 0, parts: {}, log: [],
    };
    this.ex = ex;
    mission.beats = [brief(ex), blocks(ex), workbench(ex), prediction(ex), unseen(ex), failure(ex), revision(ex), infeasible(ex), teachBack(ex)];
  }

  mount(root) {
    super.mount(root);
    document.title = L('الامتحان النهائي · ساعي الوادي', 'Final exam · Canyon Courier');
    this.fv.setup({ cfg: parkedCfg(), scene: { ...SCENE, arches: [], deadline: null }, ghost: false });
  }

  finish() {
    for (const f of this.cleanups.splice(0)) f();
    const ex = this.ex, v = X.examVerdict(ex.parts);
    const p = this.app.progress;
    p.completeMission('final-exam', { lastSeed: ex.seed });
    p.set('exam', { seed: ex.seed, attempt: ex.attempt, passed: v.passed, parts: ex.parts, idTests: ex.tests.map((t) => t.kind), revisions: ex.revisions, frozen: ex.frozen, at: new Date().toISOString() });
    clear(this.beatUI);
    this.api.keeper(v.passed ? L('دافعتَ عن تصميمك: تصميمٌ يفي بالحدود في حالات لم ترها، وتشخيصٌ من المنحنى، وحدٌّ فيزيائي أظهرتَه، ومتدرّبٌ صحّحتَ فهمه ببيّنة.', 'You defended your design: a design that meets the limits on cases you had not seen, a diagnosis from the trace, a physical limit you showed, and a trainee whose understanding you corrected with evidence.') : L('لم تجتز الامتحان بعد. في التقرير ما ثبت من الأجزاء وما لم يثبت، وكلُّ جزء منها تجربةٌ حقيقية أو حسابٌ حقيقي، لا درجةُ اختبار قصير.', 'You have not passed the exam yet. The report shows which parts held and which did not; each part is a real flight or a real computation, not a quiz score.'), v.passed ? 'cheer' : 'idle');
    this.objEl.textContent = v.passed ? L('اجتزتَ الامتحان', 'Exam passed') : L('تقرير الامتحان', 'Exam report');
    const pr = ex.parts.prediction;
    this.beatUI.append(h('div.results', {},
      h('h3', {}, v.passed ? L('اجتزتَ الامتحان', 'Exam passed') : L('لم تجتز الامتحان', 'Exam not passed')),
      h('ul.mastery', {}, ...v.items.map((i) => h(`li.${i.ok ? 'yes' : 'no'}`, {}, `${i.ok ? '✓' : '✗'} ${i.label}`))),
      pr ? h('p.small', {}, L(`التنبؤ (لا يُحسب نجاحًا ولا إخفاقًا): قلتَ إن القمة ${fmt(pr.said, 3)} m على ${X.caseName({ id: pr.caseId })}، فبلغت في التجربة ${fmt(pr.actual, 3)} m (${pr.ok ? 'داخل' : 'خارج'} ±${fmt(pr.tol, 2)} m). وتنبأتَ أن التصميم المجمَّد ${pr.passAll ? 'سينجح' : 'لن ينجح'} في كل الحالات: ${pr.passAllRight ? 'أصبتَ' : 'أخطأتَ'}.`, `Prediction (counts as neither pass nor fail): you said the peak would be ${fmt(pr.said, 3)} m on ${X.caseName({ id: pr.caseId })}, and in the flight it reached ${fmt(pr.actual, 3)} m (${pr.ok ? 'within' : 'outside'} ±${fmt(pr.tol, 2)} m). You predicted the frozen design ${pr.passAll ? 'would' : 'would not'} pass every case: ${pr.passAllRight ? 'right' : 'wrong'}.`)) : null,
      h('p.small', {}, L(`بذرة الامتحان ${ex.seed} (المحاولة ${ex.attempt}). تجارب التعرّف المستعملة: ${ex.tests.length} من ${X.ID_BUDGET}. المراجعات: ${ex.revisions}. البذرة نفسها تعيد وحدة الاختبار نفسها والحالات نفسها.`, `Exam seed ${ex.seed} (attempt ${ex.attempt}). Identification tests used: ${ex.tests.length} of ${X.ID_BUDGET}. Revisions: ${ex.revisions}. The same seed gives back the same test unit and the same cases.`)),
      ex.frozen ? h('p.small', {}, L(`التصميم المجمَّد: ${designText(ex.frozen)}.`, `Frozen design: ${designText(ex.frozen)}.`)) : null,
      h('div.row', {}, h('button.btn.primary', { type: 'button', onclick: () => this.app.route() }, L('أعِد الامتحان ببذرة جديدة', 'Retake the exam with a new seed')), h('button.btn', { type: 'button', onclick: () => this.app.go('map') }, L('خريطة الوادي', 'Canyon map')))));
    announce(v.passed ? L('اجتزتَ الامتحان', 'Exam passed') : L('تقرير الامتحان جاهز', 'Exam report ready'));
  }
}

// ---- stages -----------------------------------------------------------------------------------------
function brief(ex) {
  return {
    enter(api) {
      api.keeper(L('رافعةُ جرفٍ لم تعمل عليها قط: صندوقٌ معلَّق بحبل ملفوف على أسطوانة، ومحركٌ فيه تأخر، ومرحِّلٌ فيه زمن ميت. ينشر المقلع حدوده، وينشر معها مقدار الشك في أرقامه. صمّم متحكمًا واحدًا يصلح لذلك كله.', 'A cliff winch you have never worked on: a crate hanging from a cable wound on a drum, a motor with lag, and a relay with dead time. The quarry publishes its limits, and with them how uncertain its numbers are. Design one controller that works for all of it.'), 'point');
      api.objective(L('اقرأ الحدود المعلنة والقواعد', 'Read the published limits and the rules'));
      api.ui(h('div.exam-brief', {},
        h('h3', {}, L('الحدود المعلنة', 'Published limits')), specTable(),
        h('h3', {}, L('مديات الشك: كل حالة تقع في موضعٍ ما منها', 'Uncertainty ranges: every case lies somewhere inside them')), rangeTable(),
        h('h3', {}, L('القواعد', 'Rules')),
        h('ol', {},
          h('li', {}, L('رتّب تحديث المتحكم الذي يجري على حاسوب الرافعة، حتى يطابق منحنًى مرجعيًا.', 'Put in order the controller update that runs on the winch computer, until it matches a reference trace.')),
          h('li', {}, L(`أجرِ على وحدة الاختبار ${X.ID_BUDGET} تجارب تعرّف على الأكثر، ثم جمّد تصميمك واذكر أسبابه.`, `Run at most ${X.ID_BUDGET} identification tests on the test unit, then freeze your design and give your reasons.`)),
          h('li', {}, L('تنبّأ، ثم يُجرَّب التصميم المجمَّد على حالات لم ترها، تتكرر كما هي بالبذرة نفسها.', 'Predict; then the frozen design is flown on cases you have not seen, which repeat exactly with the same seed.')),
          h('li', {}, L(`علِّم على المنحنى سبب إخفاق، ثم راجِع التصميم (${revisionsText(X.MAX_REVISIONS)} على الأكثر، وتُفحص كل مراجعة على حالات جديدة أيضًا).`, `Mark the cause of a failure on the trace, then revise the design (at most ${revisionsText(X.MAX_REVISIONS)}; each revision is also checked on new cases).`)),
          h('li', {}, L('أجِب طلب رئيس العمّال، وصحّح فهم متدرّب ببيّنة من التجارب.', 'Answer the foreman’s request, and correct a trainee’s understanding with evidence from the flights.'))),
        h('p.small', {}, L(`بذرة الامتحان ${ex.seed}. لم يمرّ بك شيء من هذا في مهام المدرسة. النموذج:`, `Exam seed ${ex.seed}. None of this came up in the Flight School missions. The model:`)),
        h('p.small', {}, '$$m_{\\mathrm{eff}}\\,\\ddot y = \\frac{T}{r} - m g - c\\,\\dot y - L, \\qquad m_{\\mathrm{eff}} = m + \\frac{J}{r^2}, \\qquad \\lambda\\,\\dot T = u(t - \\theta) - T$$'),
        h('p.small', {}, L('$y$ ارتفاع الصندوق، و$m$ كتلته، و$J$ عزم قصور الأسطوانة، و$r$ نصف قطرها، و$c$ احتكاك الحبل، و$L$ قوة العلوق. و$u$ العزم الذي يأمر به المتحكم، و$T$ العزم الذي يعطيه المحرك فعلًا: يلحق $T$ بالأمر بثابت زمني $\\lambda$ (تأخر المحرك)، والأمر نفسه يصل متأخرًا بالزمن الميت للمرحِّل $\\theta$. والكتلة الفعالة $m_{\\mathrm{eff}}$ تجمع كتلة الصندوق وقصور الأسطوانة محمولًا إلى الحبل.', '$y$ is the crate height, $m$ its mass, $J$ the drum moment of inertia, $r$ the drum radius, $c$ the cable friction, and $L$ the snag force. $u$ is the torque the controller commands, and $T$ the torque the motor actually delivers: $T$ follows the command with time constant $\\lambda$ (the motor lag), and the command itself arrives late by the relay dead time $\\theta$. The effective mass $m_{\\mathrm{eff}}$ combines the crate mass and the drum inertia carried over to the cable.')),
        continueBtn(api, L('ابدأ ←', 'Start →'))));
    },
  };
}

function blocks(ex) {
  return {
    enter(api) {
      const ref = X.referenceTrace(ex.seed);
      api.keeper(L('أولًا البرنامج. رتّب الكتل على الترتيب الذي يجريها به حاسوب الرافعة في كل عيّنة. سأُدخل على برنامجك القياسات المسجَّلة على رافعة منصة الاختبار، وأقارن عزمه بالعزم المرجعي.', 'First, the program. Put the blocks in the order the winch computer runs them at each sample. I will feed your program the measurements recorded on the bench winch and compare its torque with the reference torque.'), 'point');
      api.objective(L('رتّب تحديث المتحكم حتى يطابق منحنى العزم المرجعي', 'Order the controller update until it matches the reference torque trace'));
      api.fv.setup({ cfg: X.referenceCfg(ex.seed), scene: { ...SCENE, arches: [] }, ghost: false, label: L('رفعٌ مسجَّل على رافعة منصة الاختبار (الكسوب المرجعية)', 'A lift recorded on the bench winch (reference gains)') });
      api.fv.session.completeNow();
      const order = [];
      const rng = api.ctx.rng;
      const palette = X.BLOCKS.map((b) => ({ b, key: rng.next() })).sort((a, c) => a.key - c.key).map((x) => x.b);
      const prog = h('ol.program', { 'aria-label': L('برنامجك', 'Your program') });
      const pal = h('div.block-palette', { role: 'group', 'aria-label': L('الكتل', 'Blocks') });
      const cv = h('canvas.trace-canvas', { role: 'img', 'aria-label': L('العزم المرجعي وعزم برنامجك', 'The reference torque and your program’s torque') });
      const fb = h('div.feedback', { role: 'status' });
      let first = true;
      const render = () => {
        clear(prog); clear(pal);
        order.forEach((id, i) => {
          const b = X.BLOCKS.find((x) => x.id === id);
          prog.append(h('li.prog-line', { 'data-block': b.id }, h('code', {}, b.tex),
            h('span.prog-tools', {},
              h('button.btn.small', { type: 'button', 'aria-label': L(`انقل إلى أعلى: ${b.code}`, `Move up: ${b.code}`), disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; render(); } }, '↑'),
              h('button.btn.small', { type: 'button', 'aria-label': L(`انقل إلى أسفل: ${b.code}`, `Move down: ${b.code}`), disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; render(); } }, '↓'),
              h('button.btn.small', { type: 'button', 'aria-label': L(`احذف: ${b.code}`, `Remove: ${b.code}`), onclick: () => { order.splice(i, 1); render(); } }, '✕'))));
        });
        if (!order.length) prog.append(h('li.small', {}, L('البرنامج فارغ: أضف كتلًا من القائمة أدناه.', 'The program is empty: add blocks from the list below.')));
        for (const b of palette) if (!order.includes(b.id)) pal.append(h('button.btn.small.block', { type: 'button', 'data-block': b.id, 'aria-label': b.code, onclick: () => { order.push(b.id); render(); } }, h('code', {}, b.tex)));
      };
      const runBtn = h('button.btn.primary', { type: 'button', onclick: () => {
        const g = X.gradeProgram(order, ref);
        clear(fb);
        drawTraces(cv, ref, g.u, g.firstBad);
        if (first) { ex.parts.blocksFirstTry = g.ok; api.record('explanation', g.ok, { firstTry: true }); first = false; }
        if (g.ok) {
          ex.parts.blocks = true; audio.cue('ok');
          const [mant, ex10] = g.maxErr.toExponential(1).split('e');
          fb.append(h('p.ok', {}, L(`✓ أعاد برنامجك العيّنات المرجعية كلها (${ref.u.length} عيّنة)، وأكبر فرق $${mant} \\times 10^{${+ex10}}\\,\\mathrm{N{\\cdot}m}$.`, `✓ Your program reproduced all the reference samples (${ref.u.length} samples); the largest difference is $${mant} \\times 10^{${+ex10}}\\,\\mathrm{N{\\cdot}m}$.`)), continueBtn(api));
        } else {
          audio.cue('fail');
          const k = g.firstBad;
          fb.append(h('p.bad', {}, '✗ ', g.why ?? L(`أول اختلاف عند العيّنة ${k} ($t = ${ref.t[k].toFixed(2)}\\,\\mathrm{s}$): القياس ${fmt(ref.ym[k], 4)} m، والأمر المرجعي ${fmt(ref.u[k], 3)} N·m، وأمر برنامجك ${fmt(g.u[k], 3)} N·m.`, `First mismatch at sample ${k} ($t = ${ref.t[k].toFixed(2)}\\,\\mathrm{s}$): measurement ${fmt(ref.ym[k], 4)} m, reference command ${fmt(ref.u[k], 3)} N·m, your program’s command ${fmt(g.u[k], 3)} N·m.`)),
            h('p.keeper-q', {}, k === 0 ? L('أول عيّنة تختلف من البداية. أيُّ الحدود يكون غير صفر قبل أن يتحرك شيء؟', 'The very first sample already differs. Which terms are non-zero before anything moves?') : L('انظر ما يتغيّر قرب تلك العيّنة: أبلغ العزم حدَّه، أم يتحرك الصندوق سريعًا، أم ما زال أثر قفزة الهدف باقيًا؟', 'Look at what changes near that sample: has the torque reached its limit, is the crate moving fast, or is the effect of the target step still there?')));
        }
      } }, L('شغّل البرنامج على المنحنى المسجَّل', 'Run the program on the recorded trace'));
      render();
      const G = ref.gains;
      api.ui(h('div.exam-blocks', {},
        h('p.small', {}, L(`كسوب التجربة المرجعية: $K_p = ${G.Kp}$، $K_i = ${G.Ki}$، $K_d = ${G.Kd}$، $T_f = ${G.Tf}\\,\\mathrm{s}$، $b = ${G.bw}$، $h = ${G.h}\\,\\mathrm{s}$، وعزم الإمساك $u_0 = ${G.trim.toFixed(3)}\\,\\mathrm{N{\\cdot}m}$. في البدء: $I = 0$، و$\\hat v = 0$، و$y_{m,\\mathrm{prev}}$ أول قياس.`, `Gains of the reference run: $K_p = ${G.Kp}$, $K_i = ${G.Ki}$, $K_d = ${G.Kd}$, $T_f = ${G.Tf}\\,\\mathrm{s}$, $b = ${G.bw}$, $h = ${G.h}\\,\\mathrm{s}$, and holding torque $u_0 = ${G.trim.toFixed(3)}\\,\\mathrm{N{\\cdot}m}$. At the start: $I = 0$, $\\hat v = 0$, and $y_{m,\\mathrm{prev}}$ is the first measurement.`)),
        h('p.small', {}, L('السهم $\\leftarrow$ إسناد: يُحسب ما عن يمينه ويُخزَّن في ما عن يساره. و$y_m$ الارتفاع المقيس، و$\\hat v$ السرعة المقدَّرة، و$u_{\\mathrm{raw}}$ الأمر قبل الحد، و$u$ الأمر بعده. ومن الكتل أخطاءٌ تبدو معقولة.', 'The arrow $\\leftarrow$ is assignment: the right side is computed and stored in the left side. $y_m$ is the measured height, $\\hat v$ the estimated speed, $u_{\\mathrm{raw}}$ the command before the limit, and $u$ the command after it. Some blocks are mistakes that look plausible.')),
        prog, h('h4', {}, L('الكتل', 'Blocks')), pal, h('div.row', {}, runBtn), cv, fb));
      requestAnimationFrame(() => drawTraces(cv, ref, [], -1));
    },
  };
}

function designPanel(root, ex, onChange) {
  const panel = new ParamPanel(root, { onChange: () => { ex.design = designFromCfg(panel.values); onChange?.(); } });
  panel.build({ params: DESIGN_PARAMS, choices: DESIGN_CHOICES }, X.caseCfg(ex.design, X.NOMINAL_CASE));
  return panel;
}

function modelSheet(ex, onChange) {
  const keys = ['m', 'J', 'c', 'tauM', 'delay'];
  const inputs = keys.map((k) => {
    const R = X.RANGES[k];
    const inp = h('input.num', { type: 'number', step: k === 'J' ? 0.001 : k === 'm' || k === 'c' ? 0.1 : 0.005, value: ex.model[k], 'aria-label': L(`${R.name} في نموذجك بوحدة ${R.unit}`, `${R.name} in your model, in ${R.unit}`) });
    inp.addEventListener('change', () => { const v = Number(inp.value); if (Number.isFinite(v) && v > 0) { ex.model[k] = v; onChange(); } });
    return h('label.model-in', {}, `${R.name} `, inp, h('span.unit', {}, R.unit));
  });
  return h('div.model-sheet', {}, ...inputs);
}

function parkedCfg() {
  return { ...X.caseCfg(X.DESIGN_DEFAULT, { ...X.NOMINAL_CASE, m: X.M_NOMINAL, snagF: 0 }), ctrl: { mode: 'manual', manualDelta: 0, h: X.H, bumpless: false }, target: { r0: 0 }, duration: 1 };
}

function workbench(ex) {
  return {
    enter(api) {
      const { fv } = api;
      api.keeper(L(`منصتك: وحدة الاختبار رافعةٌ من رافعات المقلع، أرقامها مخفية. لك ${X.ID_BUDGET} تجارب، فاخترها. أدخِل تقديرات نموذجك لتفحص الهوامش على الورق متى شئت. ثم جمّد التصميم واذكر أسبابه.`, `Your bench: the test unit is one of the quarry’s winches, with its numbers hidden. You have ${X.ID_BUDGET} tests, so choose them. Enter your model estimates to check the margins on paper whenever you like. Then freeze the design and give your reasons.`), 'point');
      api.objective(L(`تعرّف على المنظومة (${X.ID_BUDGET} تجارب على الأكثر)، وصمّم، ثم جمّد التصميم مع أسبابه`, `Identify the system (at most ${X.ID_BUDGET} tests), design, then freeze the design with your reasons`));
      // The bench view starts parked (crate hanging, no feedback): only the chosen tests fly the test unit.
      fv.setup({ cfg: parkedCfg(), scene: { ...SCENE, arches: [], deadline: null }, ghost: false, label: L('متوقفة: اختر تجربة', 'Parked: choose a test') });
      const left = h('p.small.budget');
      const readings = h('div.readings', { 'aria-live': 'polite' });
      const testBtns = Object.entries(X.ID_TESTS).map(([kind, T]) => h('button.btn', { type: 'button', title: T.describe, 'data-test': kind, onclick: () => runTest(kind) }, T.label));
      const marginsOut = h('p.small.margins-out', { 'aria-live': 'polite' });
      const refresh = () => {
        left.textContent = L(`بقي من التجارب ${X.ID_BUDGET - ex.tests.length} من ${X.ID_BUDGET}.`, `Tests left: ${X.ID_BUDGET - ex.tests.length} of ${X.ID_BUDGET}.`);
        testBtns.forEach((b) => { b.disabled = ex.tests.length >= X.ID_BUDGET; });
        try {
          const mg = X.designMargins(ex.design, ex.model);
          setRich(marginsOut, L(`على نموذجك (خطي، والمرحِّل تأخيرٌ خالص، وأخذ العيّنات كل ${X.H} s): تردد العبور $\\omega_c$ ${mg.wc ? `${fmt(mg.wc, 2)} rad/s` : '—'}، وهامش الطور $\\varphi_m$ ${mg.pm != null ? `${fmt(mg.pm, 1)}°` : '—'}، وهامش الكسب $A_m$ ${mg.gm ? `${fmt(mg.gmDb, 1)} dB` : 'لم يوجد'}، والحساسية القصوى $M_s$ ${fmt(mg.Ms, 2)}. ولا يدخل هذا النموذجَ حدُّ العزم ولا خطأ عزم الإمساك.`, `On your model (linear, the relay as a pure delay, sampled every ${X.H} s): crossover frequency $\\omega_c$ ${mg.wc ? `${fmt(mg.wc, 2)} rad/s` : '—'}, phase margin $\\varphi_m$ ${mg.pm != null ? `${fmt(mg.pm, 1)}°` : '—'}, gain margin $A_m$ ${mg.gm ? `${fmt(mg.gmDb, 1)} dB` : 'none found'}, maximum sensitivity $M_s$ ${fmt(mg.Ms, 2)}. The torque limit and the holding-torque error are not in this model.`));
        } catch { marginsOut.textContent = L('تعذّر فحص النموذج بهذه الأرقام.', 'The model could not be checked with these numbers.'); }
      };
      const runTest = (kind) => {
        if (ex.tests.length >= X.ID_BUDGET) return;
        const T = X.ID_TESTS[kind];
        const cfg = T.cfg(ex.unit, ex.design);
        fv.setup({ cfg, scene: kind === 'trial' ? SCENE : { ...SCENE, arches: [], deadline: null, yMin: -1, yMax: 2.3 }, ghost: true, keepGhost: true, label: T.label, panels: ['height', 'thrust'] });
        const off = fv.on('done', (run) => {
          off();
          const r = X.idReadings(kind, run.log);
          ex.tests.push({ kind, design: kind === 'trial' ? { ...ex.design } : null });
          const box = h('div.reading', {}, h('h4', {}, L(`التجربة ${ex.tests.length}: ${T.label}`, `Test ${ex.tests.length}: ${T.label}`)));
          if (kind === 'step') box.append(h('p.small', {}, L(`التسارع قبل القفزة $a_1 = ${r.a1.toFixed(3)}\\,\\mathrm{m/s^2}$، وبعدها $a_2 = ${r.a2.toFixed(3)}\\,\\mathrm{m/s^2}$. ${r.note}`, `Acceleration before the step $a_1 = ${r.a1.toFixed(3)}\\,\\mathrm{m/s^2}$, and after it $a_2 = ${r.a2.toFixed(3)}\\,\\mathrm{m/s^2}$. ${r.note}`)));
          if (kind === 'pulse') box.append(h('p.small', {}, L(`${r.respond == null ? 'لم تُرصد استجابة بعد أمر النبضة.' : `أول استجابة بعد ${fmt(r.respond * 1000, 0)} ms من أمر النبضة.`} ${r.note}`, `${r.respond == null ? 'No response detected after the pulse command.' : `First response ${fmt(r.respond * 1000, 0)} ms after the pulse command.`} ${r.note}`)));
          if (kind === 'trial') { const g = X.gradeCase(run.log); box.append(h('p.small', {}, L(`التصميم ${designText(ex.design)} ← ${g.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}${c.value != null ? ` (${fmt(c.value, c.unit === 'm' ? 3 : 2)} ${c.unit})` : ' (لم يتحقق)'}`).join(' · ')}`, `Design ${designText(ex.design)} → ${g.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}${c.value != null ? ` (${fmt(c.value, c.unit === 'm' ? 3 : 2)} ${c.unit})` : ' (not met)'}`).join(' · ')}`))); }
          readings.append(box);
          refresh();
          announce(L(`انتهت التجربة ${ex.tests.length}`, `Test ${ex.tests.length} finished`));
        });
        api.cleanup(off);
        fv.launch();
        refresh();
      };
      const dp = h('div.exam-design');
      designPanel(dp, ex, refresh);
      const sheet = modelSheet(ex, refresh);
      const picks = new Set();
      const rat = h('fieldset.rationale', {}, h('legend', {}, L('الأسباب: علِّم العبارات التي تسوّغ تصميمك (اثنتين على الأقل)', 'Reasons: tick the statements that justify your design (at least two)')),
        ...X.RATIONALE.map((s) => { const cb = h('input', { type: 'checkbox', onchange: () => { if (cb.checked) picks.add(s.id); else picks.delete(s.id); } }); return h('label.chk-line', { 'data-rationale': s.id }, cb, h('span', {}, s.text)); }));
      const fb = h('div.feedback', { role: 'status' });
      const freeze = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(fb);
        if (picks.size < 2) { fb.append(h('p.bad', {}, L('علِّم عبارتين على الأقل تسوّغان هذا التصميم.', 'Tick at least two statements that justify this design.'))); return; }
        ex.frozen = { ...ex.design };
        const g = X.gradeRationale([...picks], ex.frozen, ex.model);
        ex.parts.rationale = g.ok; ex.parts.rationaleDetail = g;
        api.record('explanation', g.ok, { firstTry: true });
        ex.log.push({ what: 'freeze', design: ex.frozen, rationale: [...picks], model: { ...ex.model } });
        audio.cue('ok');
        const badText = L((g.bad === 1 ? 'عبارةٌ لا تنطبق أو قاعدةٌ خاطئة' : g.bad === 2 ? 'عبارتان لا تنطبقان أو قاعدتان خاطئتان' : `${g.bad} عبارات لا تنطبق أو قواعد خاطئة`), (g.bad === 1 ? 'one statement that does not apply or a wrong rule' : `${g.bad} statements that do not apply or wrong rules`));
        fb.append(h('p.ok', {}, L(`جمّدتَ التصميم: ${designText(ex.frozen)}.`, `Design frozen: ${designText(ex.frozen)}.`)),
          h('p.small', {}, g.ok ? L('أسبابك توافق التصميم ونموذجك.', 'Your reasons agree with the design and your model.') : L(`ليست أسبابك كلها صادقة في هذا التصميم${g.bad ? ` (فيها ${badText})` : ''}${g.good < 2 ? '، وفيها أقل من سببين صحيحين' : ''}. سيُذكر هذا في التقرير، فتابِع.`, `Not all your reasons hold for this design${g.bad ? ` (they include ${badText})` : ''}${g.good < 2 ? ', and fewer than two of them are valid' : ''}. This will be noted in the report; carry on.`)),
          continueBtn(api));
        freeze.disabled = true;
      } }, L('جمِّد التصميم', 'Freeze the design'));
      api.ui(h('div.exam-bench', {},
        h('h4', {}, L('تجارب التعرّف (على وحدة الاختبار)', 'Identification tests (on the test unit)')), left, h('div.row.wrap', {}, ...testBtns),
        h('ul.small', {}, ...Object.values(X.ID_TESTS).map((T) => h('li', {}, h('strong', {}, `${T.label}: `), T.describe))),
        readings,
        h('details.refsheet', {}, h('summary', {}, L('ورقة مرجعية', 'Reference sheet')),
          h('p.small', {}, L('الكتلة الفعالة $m_{\\mathrm{eff}} = m + J/r^2$. تغيير العزم بمقدار $\\Delta u$ يغيّر قوة الحبل بمقدار $\\Delta u / r$، فيتغيّر التسارع عند السرعة نفسها بمقدار $\\Delta a = \\dfrac{\\Delta u}{r\\,m_{\\mathrm{eff}}}$. ومع عزم الإمساك $u_0$ يكون التسارع $a = \\dfrac{u_0/r - m g - c\\,v}{m_{\\mathrm{eff}}}$. والتأخير الخالص $\\theta$ يزيد تأخر الطور بمقدار $\\omega\\theta$ (بالراديان) عند التردد $\\omega$، ولا يغيّر الكسب.', 'Effective mass $m_{\\mathrm{eff}} = m + J/r^2$. Changing the torque by $\\Delta u$ changes the cable force by $\\Delta u / r$, so at the same speed the acceleration changes by $\\Delta a = \\dfrac{\\Delta u}{r\\,m_{\\mathrm{eff}}}$. With the holding torque $u_0$ the acceleration is $a = \\dfrac{u_0/r - m g - c\\,v}{m_{\\mathrm{eff}}}$. A pure delay $\\theta$ adds a phase lag of $\\omega\\theta$ (in radians) at frequency $\\omega$, and does not change the gain.'))),
        h('h4', {}, L('نموذجك (لفحص الهوامش)', 'Your model (for the margin check)')), sheet, marginsOut,
        h('h4', {}, L('تصميمك', 'Your design')), dp, rat, h('div.row', {}, freeze), fb));
      refresh();
    },
  };
}

function prediction(ex) {
  return {
    enter(api) {
      const kase = X.unseenCases(ex.seed)[0];
      api.keeper(L(`جمّدتَ التصميم. قبل أن يُجرَّب، التزم بتنبؤ. الحالة ${X.caseName(kase)} هي الطرف الخفيف: ${fmtCase(kase)}.`, `You froze the design. Before it flies, commit to a prediction. Case ${X.caseName(kase)} is the light end: ${fmtCase(kase)}.`), 'point');
      api.objective(L('تنبّأ بقمة التصميم المجمَّد على الصندوق الخفيف', 'Predict the frozen design’s peak on the light crate'));
      const inp = h('input.num', { type: 'number', step: 0.01, 'aria-label': L('القمة المتنبَّأ بها بالمتر', 'Predicted peak in metres') });
      let passAll = null;
      const yes = h('button.btn.option', { type: 'button', onclick: () => { passAll = true; yes.classList.add('picked'); no.classList.remove('picked'); } }, L('نعم: تنجح الخمس كلها', 'Yes: all five pass'));
      const no = h('button.btn.option', { type: 'button', onclick: () => { passAll = false; no.classList.add('picked'); yes.classList.remove('picked'); } }, L('لا: تخفق واحدة على الأقل', 'No: at least one fails'));
      const fb = h('div.feedback', { role: 'status' });
      const go = h('button.btn.primary', { type: 'button', onclick: () => {
        const v = Number(inp.value);
        clear(fb);
        if (!(v > 0) || passAll === null) { fb.append(h('p.bad', {}, L('اكتب القمة بالمتر، واختر نعم أو لا.', 'Type the peak in metres, and choose yes or no.'))); return; }
        ex.pred = { said: v, passAll, caseId: kase.id, kase };
        go.disabled = true; inp.disabled = true;
        api.next();
      } }, L('ثبّت التنبؤ', 'Lock in the prediction'));
      api.ui(h('div', {}, h('p.q', {}, L(`كم تبلغ القمة على ${X.caseName(kase)}؟`, `How high is the peak on ${X.caseName(kase)}?`)), h('label.answer-row', {}, inp, h('span.unit', {}, 'm')),
        h('p.q', {}, L('أينجح التصميم المجمَّد في الحالات الخمس التي لم ترها؟', 'Will the frozen design pass the five cases you have not seen?')), h('div.row', {}, yes, no), go, fb));
    },
  };
}

function viewCase(fv, design, kase, label, extra = {}) {
  fv.setup({ cfg: X.caseCfg(design, kase), scene: SCENE, ghost: false, label, ...extra });
  fv.session.completeNow();
}

function unseen(ex) {
  return {
    enter(api) {
      const cases = X.unseenCases(ex.seed, 0);
      const results = X.evaluate(ex.frozen, cases);
      ex.results = results; ex.cases = cases;
      ex.firstPass = results.every((r) => r.grade.ok);
      const u1 = results[0];
      const tol = 0.08;
      ex.parts.prediction = { said: ex.pred.said, actual: u1.grade.peak, ok: Math.abs(ex.pred.said - u1.grade.peak) <= tol, tol, caseId: u1.kase.id, passAll: ex.pred.passAll, passAllRight: ex.pred.passAll === ex.firstPass };
      api.record('prediction', ex.parts.prediction.ok && ex.parts.prediction.passAllRight, { firstTry: true });
      ex.log.push({ what: 'unseen', pass: results.map((r) => r.grade.ok) });
      api.keeper(ex.firstPass ? L('وفت الحالات كلها بالحدود. ومع ذلك سأعطيك إخفاقًا تفسّره: أكثر ما يتعلم منه المهندس الحالةُ التي تنكسر.', 'Every case met the limits. Even so, I will give you a failure to explain: an engineer learns most from the case that breaks.') : L('لم تثبت الحالات كلها. تأمّل الحالة الفاشلة: ستعلّم بعد قليل أين أخفقت ولماذا.', 'Not every case held. Study the failing case: soon you will mark where it failed and why.'), ex.firstPass ? 'cheer' : 'idle');
      api.objective(L('التصميم المجمَّد على خمس حالات لم ترها', 'The frozen design on five cases you have not seen'));
      viewCase(api.fv, ex.frozen, cases[0], X.caseName(cases[0]));
      const p = ex.parts.prediction;
      api.ui(h('div', {},
        h('p.small', {}, L(`تنبؤك: ${fmt(p.said, 3)} m، والقمة في التجربة: ${fmt(p.actual, 3)} m، ${p.ok ? 'داخل' : 'خارج'} ±${tol} m. وتنبؤك بنجاح الحالات كلها ${p.passAllRight ? 'صائب' : 'خاطئ'}.`, `Your prediction: ${fmt(p.said, 3)} m; the peak in the flight: ${fmt(p.actual, 3)} m, ${p.ok ? 'within' : 'outside'} ±${tol} m. Your prediction about all cases passing was ${p.passAllRight ? 'right' : 'wrong'}.`)),
        resultsTable(results),
        h('div.row.wrap', {}, ...results.map((r) => h('button.btn.small', { type: 'button', 'data-case': r.kase.id, onclick: () => viewCase(api.fv, ex.frozen, r.kase, X.caseName(r.kase)) }, L(`اعرض ${X.caseName(r.kase)}`, `Show ${X.caseName(r.kase)}`)))),
        h('p.small', {}, L('مرّر المؤشر على اسم الحالة لترى معاملاتها. يعرض الراسم كل تجربة: القوس حدّ القمة، والراية موعد الاستقرار.', 'Hover over a case name to see its parameters. The scope shows each flight: the arch is the peak limit, and the flag is the settling deadline.')),
        continueBtn(api)));
    },
  };
}

function failure(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const src = X.failureSource(ex.frozen, ex.results, ex.seed);
      ex.failSrc = src;
      const who = src.source === 'own' ? L(`تصميمك المجمَّد على ${X.caseName(src.kase)}`, `your frozen design on ${X.caseName(src.kase)}`) : src.source === 'stress' ? L(`تصميمك المجمَّد على حالة قاسية خارج المديات (${X.caseName(src.kase)}) سأل عنها العميل`, `your frozen design on a stress case outside the ranges (${X.caseName(src.kase)}) that the client asked about`) : L(`تصميم متدرّب (${designText(src.design)}) على الصندوق الخفيف، فتصميمك نجح في كل شيء، حتى في الحالة القاسية`, `a trainee’s design (${designText(src.design)}) on the light crate, since your design passed everything, even the stress case`);
      api.keeper(L(`هذا هو الإخفاق الذي تفسّره: ${who}. علِّم على المنحنى المقطعَ الذي يخفق فيه، وسمِّ السبب.`, `Here is the failure to explain: ${who}. Mark the stretch of the trace where it fails, and name the cause.`), 'point');
      api.objective(L('علِّم الإخفاق على المنحنى وسمِّ سببه', 'Mark the failure on the trace and name its cause'));
      fv.setup({ cfg: src.run.cfg, scene: SCENE, ghost: false, label: X.caseName(src.kase), selectMode: true, panels: ['height', 'terms', 'thrust'] });
      fv.session.completeNow(); fv.toggleScope(true);
      let sel = null, cause = null, tries = 0;
      const t0 = h('input.num', { type: 'number', step: 0.05, 'aria-label': L('بداية المقطع المعلَّم بالثواني', 'Start of the marked stretch, in seconds') });
      const t1 = h('input.num', { type: 'number', step: 0.05, 'aria-label': L('نهاية المقطع المعلَّم بالثواني', 'End of the marked stretch, in seconds') });
      const off = fv.on('change', (c) => { if (c && c.select) { sel = c.select; t0.value = sel[0].toFixed(2); t1.value = sel[1].toFixed(2); } });
      api.cleanup(off); api.cleanup(() => fv.scope.setMode('scrub'));
      const opts = X.CAUSES.map((c) => { const b = h('button.btn.option', { type: 'button', 'data-cause': c.id, onclick: () => { cause = c.id; for (const x of optEls) x.classList.toggle('picked', x === b); } }, c.text); return b; });
      const optEls = opts;
      const fb = h('div.feedback', { role: 'status' });
      const failed = src.grade.checks.filter((c) => !c.ok).map((c) => c.label).join(L('؛ ', '; '));
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        const a = Number(t0.value), b = Number(t1.value);
        clear(fb);
        if (!(b > a) || !cause) { fb.append(h('p.bad', {}, L('علِّم مقطعًا (اسحب على الراسم، أو اكتب البداية والنهاية)، واختر سببًا.', 'Mark a stretch (drag on the scope, or type the start and end), and choose a cause.'))); return; }
        tries++;
        const g = X.gradeFailureMark(src.run.log, src.design, cause, [a, b]);
        if (tries === 1) api.record('explanation', g.ok, { firstTry: true });
        if (g.ok) {
          ex.parts.failure = true; audio.cue('ok');
          fv.o.answerSegments = [g.seg];
          fb.append(h('p.ok', {}, L(`✓ السبب صحيح والموضع صحيح (يظهر في المنحنى من ${fmt(g.seg[0], 2)} إلى ${fmt(g.seg[1], 2)} s).`, `✓ Right cause and right place (it shows in the trace from ${fmt(g.seg[0], 2)} to ${fmt(g.seg[1], 2)} s).`)), continueBtn(api));
          check.disabled = true;
        } else {
          audio.cue('fail');
          fb.append(h('p.bad', {}, '✗ ', !g.causeOk ? L('هذا السبب لا يظهر في هذا المنحنى.', 'That cause does not show in this trace.') : L('السبب صحيح، والمقطع المعلَّم لا يصيب موضع ظهوره.', 'Right cause, but the marked stretch misses where it shows.')));
          if (tries >= 2) {
            ex.parts.failure = false;
            fb.append(h('p.small', {}, L(`المحسوب من المنحنى: ${g.causes.map((c) => `${X.CAUSES.find((x) => x.id === c.id).text} (من ${fmt(c.seg[0], 2)} إلى ${fmt(c.seg[1], 2)} s)`).join(' وأيضًا: ')}`, `Computed from the trace: ${g.causes.map((c) => `${X.CAUSES.find((x) => x.id === c.id).text} (from ${fmt(c.seg[0], 2)} to ${fmt(c.seg[1], 2)} s)`).join(' and also: ')}`)), continueBtn(api, L('تابِع (حُسب خطأً) ←', 'Continue (marked wrong) →')));
            fv.o.answerSegments = g.causes.map((c) => c.seg);
            check.disabled = true;
          } else fb.append(h('p.keeper-q', {}, L('انظر إلى لوحة الحدود ولوحة العزم في أسوأ لحظة: ما الذي لزم حدَّه؟ وما الذي كان يكبر؟ وهل كان ذلك في الرفع أم عند العلوق؟', 'Look at the terms panel and the torque panel at the worst moment: what was held at its limit? What was growing? And was it during the lift or at the snag?')));
        }
        fv.dirty = true;
      } }, L('تحقّق', 'Check'));
      api.ui(h('div', {}, h('p.small', {}, L(`الحدود التي لم يفِ بها: ${failed}.`, `Limits not met: ${failed}.`)), h('p.q', {}, L('أين يخفق؟ اسحب على الراسم، أو اكتب:', 'Where does it fail? Drag on the scope, or type:')),
        h('div.row', {}, h('label', {}, L('من ', 'From '), t0, ' s'), h('label', {}, L('إلى ', 'to '), t1, ' s')),
        h('p.q', {}, L('لماذا؟', 'Why?')), h('div.options', {}, ...opts), check, fb));
    },
  };
}

function revision(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const src = ex.failSrc;
      const ownPath = src.source !== 'trainee';
      const startDesign = ownPath ? ex.frozen : src.design;
      ex.design = { ...startDesign };
      api.keeper(ownPath ? L('راجِع تصميمك. على المراجعة أن تُصلح الحالة الفاشلة وتبقى ناجحة في الحالات الأولى، وفي حالات جديدة فوقها، فلا تضبط على ما رأيت.', 'Revise your design. The revision must fix the failing case and still pass the first cases, plus new ones on top, so do not tune to what you have seen.') : L('راجِع تصميم المتدرّب حتى ينجح على الصندوق الخفيف وفي كل حالة من الحالات التي لم ترها.', 'Revise the trainee’s design until it passes on the light crate and on every one of the cases you have not seen.'), 'point');
      api.objective(L(`راجِع التصميم وأعِد التجربة (${revisionsText(X.MAX_REVISIONS)} على الأكثر)`, `Revise the design and fly it again (at most ${revisionsText(X.MAX_REVISIONS)})`));
      viewCase(fv, startDesign, src.kase, X.caseName(src.kase));
      const dp = h('div.exam-design');
      designPanel(dp, ex);
      const out = h('div.feedback', { role: 'status' });
      let rounds = 0;
      const run = h('button.btn.primary', { type: 'button', onclick: () => {
        rounds++; ex.revisions = rounds;
        const d = { ...ex.design };
        const cases = [...ex.cases, ...(ownPath ? X.unseenCases(ex.seed, rounds) : [])];
        const mustFix = src.source === 'stress' || src.source === 'trainee' ? [src.kase] : [];
        const res = X.evaluate(d, [...mustFix, ...cases]);
        const ok = res.every((r) => r.grade.ok);
        ex.log.push({ what: 'revision', round: rounds, design: d, pass: res.map((r) => r.grade.ok) });
        clear(out);
        out.append(h('p.small', {}, L(`المراجعة ${rounds}: ${designText(d)}`, `Revision ${rounds}: ${designText(d)}`)), resultsTable(res),
          h('div.row.wrap', {}, ...res.map((r) => h('button.btn.small', { type: 'button', 'data-case': r.kase.id, onclick: () => viewCase(fv, d, r.kase, L(`${X.caseName(r.kase)} (المراجعة ${rounds})`, `${X.caseName(r.kase)} (revision ${rounds})`)) }, L(`اعرض ${X.caseName(r.kase)}`, `Show ${X.caseName(r.kase)}`)))));
        const firstBad = res.find((r) => !r.grade.ok);
        viewCase(fv, d, (firstBad ?? res[0]).kase, L(`${X.caseName((firstBad ?? res[0]).kase)} (المراجعة ${rounds})`, `${X.caseName((firstBad ?? res[0]).kase)} (revision ${rounds})`));
        if (ok) {
          ex.parts.revision = true; if (ownPath) { ex.parts.designOk = true; ex.frozen = d; }
          audio.cue('ok'); out.append(h('p.ok', {}, L('✓ تفي المراجعة بالحدود في كل حالة، والجديدة منها أيضًا.', '✓ The revision meets the limits on every case, the new ones too.')), continueBtn(api)); run.disabled = true;
        } else if (rounds >= X.MAX_REVISIONS) {
          ex.parts.revision = false; audio.cue('fail');
          out.append(h('p.bad', {}, L(`✗ ما زال يخفق بعد ${revisionsAcc(rounds)}.`, `✗ Still failing after ${revisionsAcc(rounds)}.`)), continueBtn(api, L('تابِع (لم تنجح المراجعة) ←', 'Continue (revision did not pass) →'))); run.disabled = true;
        } else { audio.cue('fail'); out.append(h('p.bad', {}, L(`✗ لم تنجح الحالات كلها. بقيت لك ${revisionsText(X.MAX_REVISIONS - rounds)}.`, `✗ Not every case passed. You have ${revisionsText(X.MAX_REVISIONS - rounds)} left.`))); }
      } }, L('جمِّد المراجعة وشغّلها', 'Freeze the revision and run it'));
      if (!ownPath || src.source === 'stress') ex.parts.designOk = ex.firstPass;
      api.ui(h('div', {}, h('p.small', {}, L(`البداية من: ${designText(startDesign)}.`, `Starting from: ${designText(startDesign)}.`)), dp, run, out));
    },
  };
}

function infeasible(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const I = X.INFEASIBLE;
      api.keeper(L(`يقول رئيس العمّال في المقلع: «ارفع صندوقي إلى ${I.r} m، واجعله داخل ±5 cm قبل ${I.deadline} s. شدِّد الضبط إن لزم.» الصندوق: ${fmtCase(I.kase)}.`, `The quarry foreman says: “Lift my crate to ${I.r} m and have it inside ±5 cm by ${I.deadline} s. Tune harder if you must.” The crate: ${fmtCase(I.kase)}.`), 'point');
      api.objective(L('هل الطلب ممكن؟ أثبِت جوابك، ثم اقترح هدفًا', 'Is the request possible? Prove your answer, then propose a target'));
      fv.setup({ cfg: X.caseCfg(ex.frozen ?? X.REFERENCE_DESIGN, I.kase, { duration: 3 }), scene: { ...SCENE, arches: [], deadline: I.deadline }, ghost: false, label: L('تصميمك على صندوق رئيس العمّال', 'Your design on the foreman’s crate') });
      let verdict = null, demo = false, readTries = 0, propTries = 0;
      const fb = h('div.feedback', { role: 'status' });
      const stage2 = h('div', { hidden: true });
      const feas = h('button.btn.option', { type: 'button', onclick: () => pick(true) }, L('ممكن: ضبطٌ أحسن يبلغه', 'Possible: a better tune reaches it'));
      const infe = h('button.btn.option', { type: 'button', onclick: () => pick(false) }, L('غير ممكن بعزم 8 N·m، أيًّا كان الضبط', 'Not possible with 8 N·m of torque, whatever the tune'));
      const pick = (f) => {
        if (verdict !== null) return;
        verdict = f; (f ? feas : infe).classList.add('picked'); feas.disabled = infe.disabled = true;
        ex.parts.infeasibleVerdict = !f; api.record('prediction', !f, { firstTry: true });
        clear(fb); fb.append(h('p', {}, f ? L('سُجِّل جوابك. انظر الآن ما يقدر عليه العزم الأقصى: لا يتجاوزه متحكمٌ أبدًا.', 'Your answer is recorded. Now see what the maximum torque can do: no controller can ever beat it.') : L('فأثبِت ذلك: أرِني ما يفعله المحرك عند أقصى حدّه.', 'Then prove it: show me what the motor does at its limit.')));
        stage2.hidden = false;
      };
      const demoBtn = h('button.btn.primary', { type: 'button', onclick: () => {
        fv.setup({ cfg: X.fullTorqueCfg(), scene: { ...SCENE, arches: [], deadline: I.deadline }, ghost: false, label: L('العزم مثبَّت عند 8 N·m من البداية', 'Torque held at 8 N·m from the start'), panels: ['height', 'thrust'] });
        const off = fv.on('done', () => { off(); demo = true; readRow.hidden = false; announce(L('انتهت تجربة العزم الأقصى. حرّك مؤشر الراسم لتقرأ متى يبلغ الصندوق 1.5 m.', 'The maximum-torque test is finished. Move the scope cursor to read when the crate reaches 1.5 m.')); });
        api.cleanup(off); fv.launch();
      } }, L('شغّل تجربة الحد الفيزيائي: العزم الأقصى من $t = 0$', 'Run the physical-limit test: maximum torque from $t = 0$'));
      const readIn = h('input.num', { type: 'number', step: 0.01, 'aria-label': L('الزمن الذي يبلغ فيه الصندوق 1.5 m أول مرة بالعزم الأقصى، بالثواني', 'The time at which the crate first reaches 1.5 m at maximum torque, in seconds') });
      const propIn = h('input.num', { type: 'number', step: 0.05, 'aria-label': L('الموعد المقترح بالثواني', 'Proposed deadline in seconds') });
      const readRow = h('div', { hidden: true },
        h('p.q', {}, L(`حرّك مؤشر الراسم: متى يبلغ الصندوق ${I.r} m أول مرة والمحرك في أقصاه؟`, `Move the scope cursor: when does the crate first reach ${I.r} m with the motor at its maximum?`)), h('label.answer-row', {}, readIn, h('span.unit', {}, 's')),
        h('p.q', {}, L('اقترح موعدًا يُوعَد به المقلع صادقًا (وعلى الصندوق أن يقف أيضًا):', 'Propose a deadline the quarry can honestly be promised (the crate must also stop):')), h('label.answer-row', {}, propIn, h('span.unit', {}, 's')));
      const out = h('div.feedback', { role: 'status' });
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(out);
        if (!demo) { out.append(h('p.bad', {}, L('شغّل تجربة العزم الأقصى أولًا: فهي بيّنتك.', 'Run the maximum-torque test first: it is your evidence.'))); return; }
        const reach = X.fullTorqueReach();
        const rv = Number(readIn.value), pv = Number(propIn.value);
        const readOk = Math.abs(rv - reach.t) <= 0.05;
        const g = X.gradeProposal(pv);
        readTries++; propTries++;
        if (readOk && g.ok) {
          ex.parts.infeasible = !!ex.parts.infeasibleVerdict;
          audio.cue('ok');
          out.append(h('p.ok', {}, L(`✓ بالعزم الأقصى لا يبلغ الصندوق ${I.r} m إلا عند ${fmt(reach.t, 2)} s، وسرعته حينئذٍ ${fmt(reach.v, 2)} m/s: فلا يكون هناك ساكنًا قبل ${I.deadline} s. وموعدك ${fmt(pv, 2)} s يترك له مجالًا ليكبح.`, `✓ At maximum torque the crate does not reach ${I.r} m until ${fmt(reach.t, 2)} s, and its speed then is ${fmt(reach.v, 2)} m/s: so it cannot be there at rest before ${I.deadline} s. Your deadline of ${fmt(pv, 2)} s leaves it room to brake.`)),
            ex.parts.infeasibleVerdict ? '' : h('p.small', {}, L('كان جوابك الأول «ممكن»، فيُحسب هذا الجزء خطأً في التقرير، وإن صحّت بيّنتك الآن.', 'Your first answer was “possible”, so this part counts as wrong in the report, even though your evidence is now right.')), continueBtn(api));
          check.disabled = true;
        } else {
          audio.cue('fail');
          out.append(h('p.bad', {}, '✗ ', !readOk ? L('اقرأ الزمن ثانية: ضع المؤشر حيث يعبر الارتفاع 1.5 m أول مرة.', 'Read the time again: put the cursor where the height first crosses 1.5 m.') : `${fmt(pv, 2)} s ${pv < g.min ? L('ضيّقٌ بعد: العزم الأقصى وحده يحتاج هذه المدة ليصل، وعلى الصندوق أن يقف أيضًا.', 'is still too tight: maximum torque alone needs this long to get there, and the crate must also stop.') : L('فضفاضٌ لا يصلح وعدًا (اجعله دون 4 s).', 'is too loose to be a useful promise (make it under 4 s).')}`));
          if (readTries >= 3) { ex.parts.infeasible = false; out.append(h('p.small', {}, L(`المحسوب: يبلغ الصندوق ${I.r} m بالعزم الأقصى عند ${fmt(reach.t, 2)} s، والموعد الذي يُدافَع عنه ${fmt(g.min, 2)} s على الأقل.`, `Computed: at maximum torque the crate reaches ${I.r} m at ${fmt(reach.t, 2)} s, and a defensible deadline is at least ${fmt(g.min, 2)} s.`)), continueBtn(api, L('تابِع (حُسب خطأً) ←', 'Continue (marked wrong) →'))); check.disabled = true; }
        }
      } }, L('تحقّق', 'Check'));
      stage2.append(demoBtn, readRow, check, out);
      api.ui(h('div', {}, h('p.q', {}, L('هل يفي متحكمٌ بهذا الطلب؟', 'Can any controller meet this request?')), h('div.options', {}, feas, infe), fb, stage2));
    },
  };
}

function teachBack(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const tb = X.teachBackRuns(ex.seed);
      const f = X.teachBackFacts(tb);
      const o = X.teachBackOptions(f);
      api.keeper(L('بقي شرح متدرّب: «يتجاوز الصندوق الخفيف الهدف لأن الكبح، أي $D$، يدفعه إلى ما بعد الهدف. نصِّف $K_d$ يذهب التجاوز.» شغّل التجربتين، ثم صحّح فهمه ببيّنة.', 'One thing left: a trainee’s explanation. “The light crate overshoots because the brake, $D$, pushes it past the target. Halve $K_d$ and the overshoot goes away.” Run the two flights, then correct his understanding with evidence.'), 'point');
      api.objective(L('صحّح فهم المتدرّب ببيّنة من التجارب', 'Correct the trainee’s understanding with evidence from the flights'));
      const show = (which) => {
        const run = which === 'a' ? tb.a : tb.b;
        fv.setup({ cfg: run.cfg, scene: SCENE, ghost: true, label: which === 'a' ? L(`تصميم المتدرّب (Kd = ${X.TRAINEE_DESIGN.Kd})`, `Trainee’s design (Kd = ${X.TRAINEE_DESIGN.Kd})`) : L(`Kd منصَّف (${X.TRAINEE_DESIGN.Kd / 2})`, `Kd halved (${X.TRAINEE_DESIGN.Kd / 2})`), panels: ['height', 'terms', 'thrust'] });
        if (which === 'b') fv.session.setGhost({ ...tb.a, label: L('تصميم المتدرّب', 'Trainee’s design') });
        fv.launch();
      };
      let claim = null; const ev = new Set(); let tries = 0;
      const claimBtns = o.claims.map((c) => { const b = h('button.btn.option', { type: 'button', 'data-claim': c.id, onclick: () => { claim = c.id; claimBtns.forEach((x) => x.classList.toggle('picked', x === b)); } }, c.text); return b; });
      const evBoxes = o.evidence.map((e) => { const cb = h('input', { type: 'checkbox', onchange: () => { if (cb.checked) ev.add(e.id); else ev.delete(e.id); } }); return h('label.chk-line', { 'data-evidence': e.id }, cb, h('span', {}, e.text)); });
      const fb = h('div.feedback', { role: 'status' });
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(fb);
        if (!claim || ev.size < 1) { fb.append(h('p.bad', {}, L('اختر تصحيحًا، وعلِّم البيّنة التي تؤيده.', 'Choose a correction, and tick the evidence that supports it.'))); return; }
        tries++;
        const g = X.gradeTeachBack(claim, [...ev], f);
        if (tries === 1) api.record('transfer', g.ok, { firstTry: true });
        if (g.ok) { ex.parts.teach = true; audio.cue('ok'); fb.append(h('p.ok', {}, L('✓ تصحيحك صحيح، وكل بيّنة ذكرتَها صادقة في هاتين التجربتين.', '✓ Your correction is right, and every piece of evidence you gave holds in these two flights.')), continueBtn(api, L('تقرير الامتحان ←', 'Exam report →'))); check.disabled = true; }
        else {
          audio.cue('fail');
          fb.append(h('p.bad', {}, '✗ ', !g.claimOk ? L('هذا التصحيح لا يوافق ما تُظهره التجربتان.', 'That correction does not match what the two flights show.') : g.bad ? L('في ما علّمتَ عبارةٌ واحدة على الأقل لا تصدق في هاتين التجربتين: قابِلها بالراسم.', 'At least one statement you ticked is not true in these two flights: check it against the scope.') : L('اذكر بيّنتين صادقتين على الأقل تتصلان بالمسألة.', 'Give at least two true pieces of evidence that bear on the question.')));
          if (tries >= 2) { ex.parts.teach = false; fb.append(h('p.small', {}, L('حرّك المؤشر على شريط $D$ والصندوق يصعد، وقارِن القمتين.', 'Move the cursor along the $D$ strip while the crate climbs, and compare the two peaks.')), continueBtn(api, L('تقرير الامتحان ←', 'Exam report →'))); check.disabled = true; }
        }
      } }, L('قدِّم التصحيح', 'Submit the correction'));
      api.ui(h('div', {},
        h('div.row', {}, h('button.btn', { type: 'button', onclick: () => show('a') }, L('شغّل تصميم المتدرّب', 'Run the trainee’s design')), h('button.btn', { type: 'button', onclick: () => show('b') }, L('شغّله بـ $K_d$ منصَّفًا (الخط الباهت هو الأصل)', 'Run it with $K_d$ halved (the faint line is the original)'))),
        h('p.q', {}, L('تصحيحك:', 'Your correction:')), h('div.options', {}, ...claimBtns),
        h('fieldset.rationale', {}, h('legend', {}, L('البيّنة (لا تعلِّم إلا ما تُظهره التجربتان)', 'Evidence (tick only what the two flights show)')), ...evBoxes),
        check, fb));
      show('a');
    },
  };
}
