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

const CH = { id: 'exam', num: null, title: 'الامتحان النهائي: دافِع عن تصميمك' };
const DESIGN_PARAMS = [
  { id: 'Kp', unit: 'N·m/m', max: 30, step: 0.25, help: 'العزم لكل متر من خطأ الارتفاع.' },
  { id: 'Ki', unit: 'N·m/(m·s)', max: 30, step: 0.25, help: 'الكسب التكاملي، ويُخزَّن $I$ بوحدة N·m.' },
  { id: 'Kd', unit: 'N·m·s/m', max: 10, step: 0.1, help: 'العزم لكل m/s من سرعة الصندوق المقيسة.' },
  'Tf', { id: 'bw', name: 'وزن المرجع' }, { id: 'ramp', unit: 'm/s', max: 3 },
];
const DESIGN_CHOICES = ['aw', 'dSource'];
const SCENE = { time: 'day', band: { half: X.SPEC.band }, yMin: -0.4, yMax: 2.3, ground: null, arches: [{ t0: 0, t1: X.SPEC.snagT, y: X.SPEC.peakMax }], deadline: X.SPEC.settleBy };
// Plain text (also used in title attributes), so no $…$ here.
const fmtCase = (k) => `الكتلة ${fmt(k.m, 2)} kg · القصور ${fmt(k.J, 3)} kg·m² · الاحتكاك ${fmt(k.c, 1)} N·s/m · تأخر المحرك ${fmt(k.tauM, 3)} s · المرحِّل ${fmt(k.delay, 3)} s${k.snagF ? ` · العلوق ${fmt(k.snagF, 1)} N` : ''}`;
const choiceName = (id, v) => CHOICES[id].options.find(([val]) => val === v)?.[1] ?? v;
const num = (v, d) => String(+(+v).toFixed(d));
const designText = (d) => `$K_p = ${num(d.Kp, 2)}$، $K_i = ${num(d.Ki, 2)}$، $K_d = ${num(d.Kd, 2)}$، $T_f = ${num(d.Tf, 3)}\\,\\mathrm{s}$، $b = ${num(d.bw, 2)}$، منحدر الهدف ${d.ramp > 0 ? `${fmt(d.ramp, 2)} m/s` : 'معطّل'}، الحماية من تراكم التكامل: ${choiceName('aw', d.aw)}، والتفاضل على ${choiceName('dSource', d.dSource)}`;
const designFromCfg = (cfg) => X.sanitizeDesign({ ...cfg.ctrl });
// Arabic counting for revisions.
const revisionsText = (n) => (n === 1 ? 'مراجعة واحدة' : n === 2 ? 'مراجعتان' : `${n} مراجعات`);
const revisionsAcc = (n) => (n === 1 ? 'مراجعة واحدة' : n === 2 ? 'مراجعتين' : `${n} مراجعات`);

function specTable() {
  const S = X.SPEC;
  return h('table.metrics', {}, h('tbody', {},
    h('tr', {}, h('th', {}, 'الرفع'), h('td', {}, `من 0 إلى ${S.r} m عند $t = 0$، والصندوق ساكن في البدء`)),
    h('tr', {}, h('th', {}, 'التجاوز'), h('td', {}, `القمة لا تتجاوز ${S.peakMax} m (12 %)`)),
    h('tr', {}, h('th', {}, 'الاستقرار'), h('td', {}, `داخل ±${S.band} m قبل ${S.settleBy} s، ويبقى فيه (${S.settleWindow} s على الأقل، قبل العلوق)`)),
    h('tr', {}, h('th', {}, 'العلوق'), h('td', {}, `عند ${S.snagT} s، بقوة تبلغ 25 N مدة ${S.snagDur} s: الهبوط لا يتجاوز ${S.dipMax} m`)),
    h('tr', {}, h('th', {}, 'العودة'), h('td', {}, `العودة إلى ±${S.band} m في ${S.recoverWithin} s بعد العلوق`)),
    h('tr', {}, h('th', {}, 'العتاد'), h('td', {}, `العزم بين 0 و${X.U_MAX} N·m، ونصف قطر الأسطوانة ${X.R_DRUM} m، ودور العيّنة ${X.H} s، وعزم الإمساك ${fmt(X.TRIM, 3)} N·m (محسوب لكتلة ${X.M_NOMINAL} kg)`))));
}
function rangeTable() {
  return h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 'الكمية'), h('th', {}, 'المدى المعلن'))),
    h('tbody', {}, ...Object.values(X.RANGES).map((r) => h('tr', {}, h('th', {}, r.name), h('td', {}, `من ${r.lo} إلى ${r.hi} ${r.unit}`)))));
}
function resultsTable(results) {
  return h('table.metrics.exam-results', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'الحالة'), h('th', {}, 'القمة'), h('th', {}, 'الاستقرار'), h('th', {}, 'الهبوط'), h('th', {}, 'العودة'), h('th', {}, ''))),
    h('tbody', {}, ...results.map((r) => {
      const c = r.grade.checks;
      const cell = (i, digits = 2) => h(`td.${c[i].ok ? 'better' : 'worse'}`, {}, c[i].value == null ? 'لم يتحقق' : fmt(c[i].value, digits));
      return h('tr', {}, h('th', { title: fmtCase(r.kase) }, X.caseName(r.kase)), cell(0, 3), cell(1), cell(2, 3), cell(3), h('td', {}, r.grade.ok ? '✓ نجح' : '✗ أخفق'));
    })));
}

// Tiny two-trace plot for the block assembly check.
function drawTraces(cv, ref, mine, firstBad) {
  const g = cv.getContext('2d'); const dpr = Math.min(2, devicePixelRatio || 1);
  const W = cv.clientWidth || 320, H = cv.clientHeight || 160;
  cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.textAlign = 'left'; // labels start at the given x whatever their script
  g.fillStyle = '#1f1612'; g.fillRect(0, 0, W, H);
  const L = 34, R = W - 8, T = 18, B = H - 20, n = ref.u.length;
  const all = [...ref.u, ...mine.filter(Number.isFinite)];
  const lo = Math.min(0, ...all), hi = Math.max(X.U_MAX, ...all.map((v) => Math.min(v, 40)));
  const xs = (k) => L + (R - L) * k / (n - 1), ys = (v) => B - (B - T) * (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo || 1);
  g.strokeStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.moveTo(L, ys(X.U_MAX)); g.lineTo(R, ys(X.U_MAX)); g.stroke();
  g.fillStyle = '#cdbba5'; g.font = '11px system-ui'; g.fillText(`حدّ العزم ${X.U_MAX} N·m`, L + 4, ys(X.U_MAX) - 3); g.fillText('0', 4, ys(0) + 4);
  g.fillText(`الزمن حتى ${fmt(ref.t.at(-1), 1)} s`, R - 90, H - 5);
  const line = (arr, col, dash) => { g.strokeStyle = col; g.setLineDash(dash); g.lineWidth = 2; g.beginPath(); arr.forEach((v, k) => { if (!Number.isFinite(v)) return; k ? g.lineTo(xs(k), ys(v)) : g.moveTo(xs(k), ys(v)); }); g.stroke(); g.setLineDash([]); };
  line(ref.u, PAL?.target ?? '#ffd27a', []);
  if (mine.length) line(mine, '#7fd1ff', [5, 4]);
  g.fillStyle = PAL?.target ?? '#ffd27a'; g.fillText('— الأمر المرجعي u', L + 4, 12); g.fillStyle = '#7fd1ff'; g.fillText('- - برنامجك', L + 120, 12);
  if (firstBad >= 0) { g.strokeStyle = '#ff7a6b'; g.beginPath(); g.moveTo(xs(firstBad), T); g.lineTo(xs(firstBad), B); g.stroke(); g.fillStyle = '#ff7a6b'; g.fillText('أول اختلاف', Math.min(xs(firstBad) + 4, R - 80), T + 12); }
}

export class ExamScreen extends MissionScreen {
  constructor(app) {
    const attempt = app.progress.data.missions['final-exam']?.attempts || 0;
    const seed = X.examSeed(attempt);
    const mission = { id: 'final-exam', title: 'دافِع عن تصميمك', beats: [] };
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
    document.title = 'الامتحان النهائي · ساعي الوادي';
    this.fv.setup({ cfg: parkedCfg(), scene: { ...SCENE, arches: [], deadline: null }, ghost: false });
  }

  finish() {
    for (const f of this.cleanups.splice(0)) f();
    const ex = this.ex, v = X.examVerdict(ex.parts);
    const p = this.app.progress;
    p.completeMission('final-exam', { lastSeed: ex.seed });
    p.set('exam', { seed: ex.seed, attempt: ex.attempt, passed: v.passed, parts: ex.parts, idTests: ex.tests.map((t) => t.kind), revisions: ex.revisions, frozen: ex.frozen, at: new Date().toISOString() });
    clear(this.beatUI);
    this.api.keeper(v.passed ? 'دافعتَ عن تصميمك: تصميمٌ يفي بالحدود في حالات لم ترها، وتشخيصٌ من المنحنى، وحدٌّ فيزيائي أظهرتَه، ومتدرّبٌ صحّحتَ فهمه ببيّنة.' : 'لم تجتز الامتحان بعد. في التقرير ما ثبت من الأجزاء وما لم يثبت، وكلُّ جزء منها تجربةٌ حقيقية أو حسابٌ حقيقي، لا درجةُ اختبار قصير.', v.passed ? 'cheer' : 'idle');
    this.objEl.textContent = v.passed ? 'اجتزتَ الامتحان' : 'تقرير الامتحان';
    const pr = ex.parts.prediction;
    this.beatUI.append(h('div.results', {},
      h('h3', {}, v.passed ? 'اجتزتَ الامتحان' : 'لم تجتز الامتحان'),
      h('ul.mastery', {}, ...v.items.map((i) => h(`li.${i.ok ? 'yes' : 'no'}`, {}, `${i.ok ? '✓' : '✗'} ${i.label}`))),
      pr ? h('p.small', {}, `التنبؤ (لا يُحسب نجاحًا ولا إخفاقًا): قلتَ إن القمة ${fmt(pr.said, 3)} m على ${X.caseName({ id: pr.caseId })}، فبلغت في التجربة ${fmt(pr.actual, 3)} m (${pr.ok ? 'داخل' : 'خارج'} ±${fmt(pr.tol, 2)} m). وتنبأتَ أن التصميم المجمَّد ${pr.passAll ? 'سينجح' : 'لن ينجح'} في كل الحالات: ${pr.passAllRight ? 'أصبتَ' : 'أخطأتَ'}.`) : null,
      h('p.small', {}, `بذرة الامتحان ${ex.seed} (المحاولة ${ex.attempt}). تجارب التعرّف المستعملة: ${ex.tests.length} من ${X.ID_BUDGET}. المراجعات: ${ex.revisions}. البذرة نفسها تعيد وحدة الاختبار نفسها والحالات نفسها.`),
      ex.frozen ? h('p.small', {}, `التصميم المجمَّد: ${designText(ex.frozen)}.`) : null,
      h('div.row', {}, h('button.btn.primary', { type: 'button', onclick: () => this.app.route() }, 'أعِد الامتحان ببذرة جديدة'), h('button.btn', { type: 'button', onclick: () => this.app.go('map') }, 'خريطة الوادي'))));
    announce(v.passed ? 'اجتزتَ الامتحان' : 'تقرير الامتحان جاهز');
  }
}

// ---- stages -----------------------------------------------------------------------------------------
function brief(ex) {
  return {
    enter(api) {
      api.keeper('رافعةُ جرفٍ لم تعمل عليها قط: صندوقٌ معلَّق بحبل ملفوف على أسطوانة، ومحركٌ فيه تأخر، ومرحِّلٌ فيه زمن ميت. ينشر المقلع حدوده، وينشر معها مقدار الشك في أرقامه. صمّم متحكمًا واحدًا يصلح لذلك كله.', 'point');
      api.objective('اقرأ الحدود المعلنة والقواعد');
      api.ui(h('div.exam-brief', {},
        h('h3', {}, 'الحدود المعلنة'), specTable(),
        h('h3', {}, 'مديات الشك: كل حالة تقع في موضعٍ ما منها'), rangeTable(),
        h('h3', {}, 'القواعد'),
        h('ol', {},
          h('li', {}, 'رتّب تحديث المتحكم الذي يجري على حاسوب الرافعة، حتى يطابق منحنًى مرجعيًا.'),
          h('li', {}, `أجرِ على وحدة الاختبار ${X.ID_BUDGET} تجارب تعرّف على الأكثر، ثم جمّد تصميمك واذكر أسبابه.`),
          h('li', {}, 'تنبّأ، ثم يُجرَّب التصميم المجمَّد على حالات لم ترها، تتكرر كما هي بالبذرة نفسها.'),
          h('li', {}, `علِّم على المنحنى سبب إخفاق، ثم راجِع التصميم (${revisionsText(X.MAX_REVISIONS)} على الأكثر، وتُفحص كل مراجعة على حالات جديدة أيضًا).`),
          h('li', {}, 'أجِب طلب رئيس العمّال، وصحّح فهم متدرّب ببيّنة من التجارب.')),
        h('p.small', {}, `بذرة الامتحان ${ex.seed}. لم يمرّ بك شيء من هذا في مهام المدرسة. النموذج:`),
        h('p.small', {}, '$$m_{\\mathrm{eff}}\\,\\ddot y = \\frac{T}{r} - m g - c\\,\\dot y - L, \\qquad m_{\\mathrm{eff}} = m + \\frac{J}{r^2}, \\qquad \\lambda\\,\\dot T = u(t - \\theta) - T$$'),
        h('p.small', {}, '$y$ ارتفاع الصندوق، و$m$ كتلته، و$J$ عزم قصور الأسطوانة، و$r$ نصف قطرها، و$c$ احتكاك الحبل، و$L$ قوة العلوق. و$u$ العزم الذي يأمر به المتحكم، و$T$ العزم الذي يعطيه المحرك فعلًا: يلحق $T$ بالأمر بثابت زمني $\\lambda$ (تأخر المحرك)، والأمر نفسه يصل متأخرًا بالزمن الميت للمرحِّل $\\theta$. والكتلة الفعالة $m_{\\mathrm{eff}}$ تجمع كتلة الصندوق وقصور الأسطوانة محمولًا إلى الحبل.'),
        continueBtn(api, 'ابدأ ←')));
    },
  };
}

function blocks(ex) {
  return {
    enter(api) {
      const ref = X.referenceTrace(ex.seed);
      api.keeper('أولًا البرنامج. رتّب الكتل على الترتيب الذي يجريها به حاسوب الرافعة في كل عيّنة. سأُدخل على برنامجك القياسات المسجَّلة على رافعة منصة الاختبار، وأقارن عزمه بالعزم المرجعي.', 'point');
      api.objective('رتّب تحديث المتحكم حتى يطابق منحنى العزم المرجعي');
      api.fv.setup({ cfg: X.referenceCfg(ex.seed), scene: { ...SCENE, arches: [] }, ghost: false, label: 'رفعٌ مسجَّل على رافعة منصة الاختبار (الكسوب المرجعية)' });
      api.fv.session.completeNow();
      const order = [];
      const rng = api.ctx.rng;
      const palette = X.BLOCKS.map((b) => ({ b, key: rng.next() })).sort((a, c) => a.key - c.key).map((x) => x.b);
      const prog = h('ol.program', { 'aria-label': 'برنامجك' });
      const pal = h('div.block-palette', { role: 'group', 'aria-label': 'الكتل' });
      const cv = h('canvas.trace-canvas', { role: 'img', 'aria-label': 'العزم المرجعي وعزم برنامجك' });
      const fb = h('div.feedback', { role: 'status' });
      let first = true;
      const render = () => {
        clear(prog); clear(pal);
        order.forEach((id, i) => {
          const b = X.BLOCKS.find((x) => x.id === id);
          prog.append(h('li.prog-line', { 'data-block': b.id }, h('code', {}, b.tex),
            h('span.prog-tools', {},
              h('button.btn.small', { type: 'button', 'aria-label': `انقل إلى أعلى: ${b.code}`, disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; render(); } }, '↑'),
              h('button.btn.small', { type: 'button', 'aria-label': `انقل إلى أسفل: ${b.code}`, disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; render(); } }, '↓'),
              h('button.btn.small', { type: 'button', 'aria-label': `احذف: ${b.code}`, onclick: () => { order.splice(i, 1); render(); } }, '✕'))));
        });
        if (!order.length) prog.append(h('li.small', {}, 'البرنامج فارغ: أضف كتلًا من القائمة أدناه.'));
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
          fb.append(h('p.ok', {}, `✓ أعاد برنامجك العيّنات المرجعية كلها (${ref.u.length} عيّنة)، وأكبر فرق $${mant} \\times 10^{${+ex10}}\\,\\mathrm{N{\\cdot}m}$.`), continueBtn(api));
        } else {
          audio.cue('fail');
          const k = g.firstBad;
          fb.append(h('p.bad', {}, '✗ ', g.why ?? `أول اختلاف عند العيّنة ${k} ($t = ${ref.t[k].toFixed(2)}\\,\\mathrm{s}$): القياس ${fmt(ref.ym[k], 4)} m، والأمر المرجعي ${fmt(ref.u[k], 3)} N·m، وأمر برنامجك ${fmt(g.u[k], 3)} N·m.`),
            h('p.keeper-q', {}, k === 0 ? 'أول عيّنة تختلف من البداية. أيُّ الحدود يكون غير صفر قبل أن يتحرك شيء؟' : 'انظر ما يتغيّر قرب تلك العيّنة: أبلغ العزم حدَّه، أم يتحرك الصندوق سريعًا، أم ما زال أثر قفزة الهدف باقيًا؟'));
        }
      } }, 'شغّل البرنامج على المنحنى المسجَّل');
      render();
      const G = ref.gains;
      api.ui(h('div.exam-blocks', {},
        h('p.small', {}, `كسوب التجربة المرجعية: $K_p = ${G.Kp}$، $K_i = ${G.Ki}$، $K_d = ${G.Kd}$، $T_f = ${G.Tf}\\,\\mathrm{s}$، $b = ${G.bw}$، $h = ${G.h}\\,\\mathrm{s}$، وعزم الإمساك $u_0 = ${G.trim.toFixed(3)}\\,\\mathrm{N{\\cdot}m}$. في البدء: $I = 0$، و$\\hat v = 0$، و$y_{m,\\mathrm{prev}}$ أول قياس.`),
        h('p.small', {}, 'السهم $\\leftarrow$ إسناد: يُحسب ما عن يمينه ويُخزَّن في ما عن يساره. و$y_m$ الارتفاع المقيس، و$\\hat v$ السرعة المقدَّرة، و$u_{\\mathrm{raw}}$ الأمر قبل الحد، و$u$ الأمر بعده. ومن الكتل أخطاءٌ تبدو معقولة.'),
        prog, h('h4', {}, 'الكتل'), pal, h('div.row', {}, runBtn), cv, fb));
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
    const inp = h('input.num', { type: 'number', step: k === 'J' ? 0.001 : k === 'm' || k === 'c' ? 0.1 : 0.005, value: ex.model[k], 'aria-label': `${R.name} في نموذجك بوحدة ${R.unit}` });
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
      api.keeper(`منصتك: وحدة الاختبار رافعةٌ من رافعات المقلع، أرقامها مخفية. لك ${X.ID_BUDGET} تجارب، فاخترها. أدخِل تقديرات نموذجك لتفحص الهوامش على الورق متى شئت. ثم جمّد التصميم واذكر أسبابه.`, 'point');
      api.objective(`تعرّف على المنظومة (${X.ID_BUDGET} تجارب على الأكثر)، وصمّم، ثم جمّد التصميم مع أسبابه`);
      // The bench view starts parked (crate hanging, no feedback): only the chosen tests fly the test unit.
      fv.setup({ cfg: parkedCfg(), scene: { ...SCENE, arches: [], deadline: null }, ghost: false, label: 'متوقفة: اختر تجربة' });
      const left = h('p.small.budget');
      const readings = h('div.readings', { 'aria-live': 'polite' });
      const testBtns = Object.entries(X.ID_TESTS).map(([kind, T]) => h('button.btn', { type: 'button', title: T.describe, 'data-test': kind, onclick: () => runTest(kind) }, T.label));
      const marginsOut = h('p.small.margins-out', { 'aria-live': 'polite' });
      const refresh = () => {
        left.textContent = `بقي من التجارب ${X.ID_BUDGET - ex.tests.length} من ${X.ID_BUDGET}.`;
        testBtns.forEach((b) => { b.disabled = ex.tests.length >= X.ID_BUDGET; });
        try {
          const mg = X.designMargins(ex.design, ex.model);
          setRich(marginsOut, `على نموذجك (خطي، والمرحِّل تأخيرٌ خالص، وأخذ العيّنات كل ${X.H} s): تردد العبور $\\omega_c$ ${mg.wc ? `${fmt(mg.wc, 2)} rad/s` : '—'}، وهامش الطور $\\varphi_m$ ${mg.pm != null ? `${fmt(mg.pm, 1)}°` : '—'}، وهامش الكسب $A_m$ ${mg.gm ? `${fmt(mg.gmDb, 1)} dB` : 'لم يوجد'}، والحساسية القصوى $M_s$ ${fmt(mg.Ms, 2)}. ولا يدخل هذا النموذجَ حدُّ العزم ولا خطأ عزم الإمساك.`);
        } catch { marginsOut.textContent = 'تعذّر فحص النموذج بهذه الأرقام.'; }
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
          const box = h('div.reading', {}, h('h4', {}, `التجربة ${ex.tests.length}: ${T.label}`));
          if (kind === 'step') box.append(h('p.small', {}, `التسارع قبل القفزة $a_1 = ${r.a1.toFixed(3)}\\,\\mathrm{m/s^2}$، وبعدها $a_2 = ${r.a2.toFixed(3)}\\,\\mathrm{m/s^2}$. ${r.note}`));
          if (kind === 'pulse') box.append(h('p.small', {}, `${r.respond == null ? 'لم تُرصد استجابة بعد أمر النبضة.' : `أول استجابة بعد ${fmt(r.respond * 1000, 0)} ms من أمر النبضة.`} ${r.note}`));
          if (kind === 'trial') { const g = X.gradeCase(run.log); box.append(h('p.small', {}, `التصميم ${designText(ex.design)} ← ${g.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}${c.value != null ? ` (${fmt(c.value, c.unit === 'm' ? 3 : 2)} ${c.unit})` : ' (لم يتحقق)'}`).join(' · ')}`)); }
          readings.append(box);
          refresh();
          announce(`انتهت التجربة ${ex.tests.length}`);
        });
        api.cleanup(off);
        fv.launch();
        refresh();
      };
      const dp = h('div.exam-design');
      designPanel(dp, ex, refresh);
      const sheet = modelSheet(ex, refresh);
      const picks = new Set();
      const rat = h('fieldset.rationale', {}, h('legend', {}, 'الأسباب: علِّم العبارات التي تسوّغ تصميمك (اثنتين على الأقل)'),
        ...X.RATIONALE.map((s) => { const cb = h('input', { type: 'checkbox', onchange: () => { if (cb.checked) picks.add(s.id); else picks.delete(s.id); } }); return h('label.chk-line', { 'data-rationale': s.id }, cb, h('span', {}, s.text)); }));
      const fb = h('div.feedback', { role: 'status' });
      const freeze = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(fb);
        if (picks.size < 2) { fb.append(h('p.bad', {}, 'علِّم عبارتين على الأقل تسوّغان هذا التصميم.')); return; }
        ex.frozen = { ...ex.design };
        const g = X.gradeRationale([...picks], ex.frozen, ex.model);
        ex.parts.rationale = g.ok; ex.parts.rationaleDetail = g;
        api.record('explanation', g.ok, { firstTry: true });
        ex.log.push({ what: 'freeze', design: ex.frozen, rationale: [...picks], model: { ...ex.model } });
        audio.cue('ok');
        const badText = g.bad === 1 ? 'عبارةٌ لا تنطبق أو قاعدةٌ خاطئة' : g.bad === 2 ? 'عبارتان لا تنطبقان أو قاعدتان خاطئتان' : `${g.bad} عبارات لا تنطبق أو قواعد خاطئة`;
        fb.append(h('p.ok', {}, `جمّدتَ التصميم: ${designText(ex.frozen)}.`),
          h('p.small', {}, g.ok ? 'أسبابك توافق التصميم ونموذجك.' : `ليست أسبابك كلها صادقة في هذا التصميم${g.bad ? ` (فيها ${badText})` : ''}${g.good < 2 ? '، وفيها أقل من سببين صحيحين' : ''}. سيُذكر هذا في التقرير، فتابِع.`),
          continueBtn(api));
        freeze.disabled = true;
      } }, 'جمِّد التصميم');
      api.ui(h('div.exam-bench', {},
        h('h4', {}, 'تجارب التعرّف (على وحدة الاختبار)'), left, h('div.row.wrap', {}, ...testBtns),
        h('ul.small', {}, ...Object.values(X.ID_TESTS).map((T) => h('li', {}, h('strong', {}, `${T.label}: `), T.describe))),
        readings,
        h('details.refsheet', {}, h('summary', {}, 'ورقة مرجعية'),
          h('p.small', {}, 'الكتلة الفعالة $m_{\\mathrm{eff}} = m + J/r^2$. تغيير العزم بمقدار $\\Delta u$ يغيّر قوة الحبل بمقدار $\\Delta u / r$، فيتغيّر التسارع عند السرعة نفسها بمقدار $\\Delta a = \\dfrac{\\Delta u}{r\\,m_{\\mathrm{eff}}}$. ومع عزم الإمساك $u_0$ يكون التسارع $a = \\dfrac{u_0/r - m g - c\\,v}{m_{\\mathrm{eff}}}$. والتأخير الخالص $\\theta$ يزيد تأخر الطور بمقدار $\\omega\\theta$ (بالراديان) عند التردد $\\omega$، ولا يغيّر الكسب.')),
        h('h4', {}, 'نموذجك (لفحص الهوامش)'), sheet, marginsOut,
        h('h4', {}, 'تصميمك'), dp, rat, h('div.row', {}, freeze), fb));
      refresh();
    },
  };
}

function prediction(ex) {
  return {
    enter(api) {
      const kase = X.unseenCases(ex.seed)[0];
      api.keeper(`جمّدتَ التصميم. قبل أن يُجرَّب، التزم بتنبؤ. الحالة ${X.caseName(kase)} هي الطرف الخفيف: ${fmtCase(kase)}.`, 'point');
      api.objective('تنبّأ بقمة التصميم المجمَّد على الصندوق الخفيف');
      const inp = h('input.num', { type: 'number', step: 0.01, 'aria-label': 'القمة المتنبَّأ بها بالمتر' });
      let passAll = null;
      const yes = h('button.btn.option', { type: 'button', onclick: () => { passAll = true; yes.classList.add('picked'); no.classList.remove('picked'); } }, 'نعم: تنجح الخمس كلها');
      const no = h('button.btn.option', { type: 'button', onclick: () => { passAll = false; no.classList.add('picked'); yes.classList.remove('picked'); } }, 'لا: تخفق واحدة على الأقل');
      const fb = h('div.feedback', { role: 'status' });
      const go = h('button.btn.primary', { type: 'button', onclick: () => {
        const v = Number(inp.value);
        clear(fb);
        if (!(v > 0) || passAll === null) { fb.append(h('p.bad', {}, 'اكتب القمة بالمتر، واختر نعم أو لا.')); return; }
        ex.pred = { said: v, passAll, caseId: kase.id, kase };
        go.disabled = true; inp.disabled = true;
        api.next();
      } }, 'ثبّت التنبؤ');
      api.ui(h('div', {}, h('p.q', {}, `كم تبلغ القمة على ${X.caseName(kase)}؟`), h('label.answer-row', {}, inp, h('span.unit', {}, 'm')),
        h('p.q', {}, 'أينجح التصميم المجمَّد في الحالات الخمس التي لم ترها؟'), h('div.row', {}, yes, no), go, fb));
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
      api.keeper(ex.firstPass ? 'وفت الحالات كلها بالحدود. ومع ذلك سأعطيك إخفاقًا تفسّره: أكثر ما يتعلم منه المهندس الحالةُ التي تنكسر.' : 'لم تثبت الحالات كلها. تأمّل الحالة الفاشلة: ستعلّم بعد قليل أين أخفقت ولماذا.', ex.firstPass ? 'cheer' : 'idle');
      api.objective('التصميم المجمَّد على خمس حالات لم ترها');
      viewCase(api.fv, ex.frozen, cases[0], X.caseName(cases[0]));
      const p = ex.parts.prediction;
      api.ui(h('div', {},
        h('p.small', {}, `تنبؤك: ${fmt(p.said, 3)} m، والقمة في التجربة: ${fmt(p.actual, 3)} m، ${p.ok ? 'داخل' : 'خارج'} ±${tol} m. وتنبؤك بنجاح الحالات كلها ${p.passAllRight ? 'صائب' : 'خاطئ'}.`),
        resultsTable(results),
        h('div.row.wrap', {}, ...results.map((r) => h('button.btn.small', { type: 'button', 'data-case': r.kase.id, onclick: () => viewCase(api.fv, ex.frozen, r.kase, X.caseName(r.kase)) }, `اعرض ${X.caseName(r.kase)}`))),
        h('p.small', {}, 'مرّر المؤشر على اسم الحالة لترى معاملاتها. يعرض الراسم كل تجربة: القوس حدّ القمة، والراية موعد الاستقرار.'),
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
      const who = src.source === 'own' ? `تصميمك المجمَّد على ${X.caseName(src.kase)}` : src.source === 'stress' ? `تصميمك المجمَّد على حالة قاسية خارج المديات (${X.caseName(src.kase)}) سأل عنها العميل` : `تصميم متدرّب (${designText(src.design)}) على الصندوق الخفيف، فتصميمك نجح في كل شيء، حتى في الحالة القاسية`;
      api.keeper(`هذا هو الإخفاق الذي تفسّره: ${who}. علِّم على المنحنى المقطعَ الذي يخفق فيه، وسمِّ السبب.`, 'point');
      api.objective('علِّم الإخفاق على المنحنى وسمِّ سببه');
      fv.setup({ cfg: src.run.cfg, scene: SCENE, ghost: false, label: X.caseName(src.kase), selectMode: true, panels: ['height', 'terms', 'thrust'] });
      fv.session.completeNow(); fv.toggleScope(true);
      let sel = null, cause = null, tries = 0;
      const t0 = h('input.num', { type: 'number', step: 0.05, 'aria-label': 'بداية المقطع المعلَّم بالثواني' });
      const t1 = h('input.num', { type: 'number', step: 0.05, 'aria-label': 'نهاية المقطع المعلَّم بالثواني' });
      const off = fv.on('change', (c) => { if (c && c.select) { sel = c.select; t0.value = sel[0].toFixed(2); t1.value = sel[1].toFixed(2); } });
      api.cleanup(off); api.cleanup(() => fv.scope.setMode('scrub'));
      const opts = X.CAUSES.map((c) => { const b = h('button.btn.option', { type: 'button', 'data-cause': c.id, onclick: () => { cause = c.id; for (const x of optEls) x.classList.toggle('picked', x === b); } }, c.text); return b; });
      const optEls = opts;
      const fb = h('div.feedback', { role: 'status' });
      const failed = src.grade.checks.filter((c) => !c.ok).map((c) => c.label).join('؛ ');
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        const a = Number(t0.value), b = Number(t1.value);
        clear(fb);
        if (!(b > a) || !cause) { fb.append(h('p.bad', {}, 'علِّم مقطعًا (اسحب على الراسم، أو اكتب البداية والنهاية)، واختر سببًا.')); return; }
        tries++;
        const g = X.gradeFailureMark(src.run.log, src.design, cause, [a, b]);
        if (tries === 1) api.record('explanation', g.ok, { firstTry: true });
        if (g.ok) {
          ex.parts.failure = true; audio.cue('ok');
          fv.o.answerSegments = [g.seg];
          fb.append(h('p.ok', {}, `✓ السبب صحيح والموضع صحيح (يظهر في المنحنى من ${fmt(g.seg[0], 2)} إلى ${fmt(g.seg[1], 2)} s).`), continueBtn(api));
          check.disabled = true;
        } else {
          audio.cue('fail');
          fb.append(h('p.bad', {}, '✗ ', !g.causeOk ? 'هذا السبب لا يظهر في هذا المنحنى.' : 'السبب صحيح، والمقطع المعلَّم لا يصيب موضع ظهوره.'));
          if (tries >= 2) {
            ex.parts.failure = false;
            fb.append(h('p.small', {}, `المحسوب من المنحنى: ${g.causes.map((c) => `${X.CAUSES.find((x) => x.id === c.id).text} (من ${fmt(c.seg[0], 2)} إلى ${fmt(c.seg[1], 2)} s)`).join(' وأيضًا: ')}`), continueBtn(api, 'تابِع (حُسب خطأً) ←'));
            fv.o.answerSegments = g.causes.map((c) => c.seg);
            check.disabled = true;
          } else fb.append(h('p.keeper-q', {}, 'انظر إلى لوحة الحدود ولوحة العزم في أسوأ لحظة: ما الذي لزم حدَّه؟ وما الذي كان يكبر؟ وهل كان ذلك في الرفع أم عند العلوق؟'));
        }
        fv.dirty = true;
      } }, 'تحقّق');
      api.ui(h('div', {}, h('p.small', {}, `الحدود التي لم يفِ بها: ${failed}.`), h('p.q', {}, 'أين يخفق؟ اسحب على الراسم، أو اكتب:'),
        h('div.row', {}, h('label', {}, 'من ', t0, ' s'), h('label', {}, 'إلى ', t1, ' s')),
        h('p.q', {}, 'لماذا؟'), h('div.options', {}, ...opts), check, fb));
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
      api.keeper(ownPath ? 'راجِع تصميمك. على المراجعة أن تُصلح الحالة الفاشلة وتبقى ناجحة في الحالات الأولى، وفي حالات جديدة فوقها، فلا تضبط على ما رأيت.' : 'راجِع تصميم المتدرّب حتى ينجح على الصندوق الخفيف وفي كل حالة من الحالات التي لم ترها.', 'point');
      api.objective(`راجِع التصميم وأعِد التجربة (${revisionsText(X.MAX_REVISIONS)} على الأكثر)`);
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
        out.append(h('p.small', {}, `المراجعة ${rounds}: ${designText(d)}`), resultsTable(res),
          h('div.row.wrap', {}, ...res.map((r) => h('button.btn.small', { type: 'button', 'data-case': r.kase.id, onclick: () => viewCase(fv, d, r.kase, `${X.caseName(r.kase)} (المراجعة ${rounds})`) }, `اعرض ${X.caseName(r.kase)}`))));
        const firstBad = res.find((r) => !r.grade.ok);
        viewCase(fv, d, (firstBad ?? res[0]).kase, `${X.caseName((firstBad ?? res[0]).kase)} (المراجعة ${rounds})`);
        if (ok) {
          ex.parts.revision = true; if (ownPath) { ex.parts.designOk = true; ex.frozen = d; }
          audio.cue('ok'); out.append(h('p.ok', {}, '✓ تفي المراجعة بالحدود في كل حالة، والجديدة منها أيضًا.'), continueBtn(api)); run.disabled = true;
        } else if (rounds >= X.MAX_REVISIONS) {
          ex.parts.revision = false; audio.cue('fail');
          out.append(h('p.bad', {}, `✗ ما زال يخفق بعد ${revisionsAcc(rounds)}.`), continueBtn(api, 'تابِع (لم تنجح المراجعة) ←')); run.disabled = true;
        } else { audio.cue('fail'); out.append(h('p.bad', {}, `✗ لم تنجح الحالات كلها. بقيت لك ${revisionsText(X.MAX_REVISIONS - rounds)}.`)); }
      } }, 'جمِّد المراجعة وشغّلها');
      if (!ownPath || src.source === 'stress') ex.parts.designOk = ex.firstPass;
      api.ui(h('div', {}, h('p.small', {}, `البداية من: ${designText(startDesign)}.`), dp, run, out));
    },
  };
}

function infeasible(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const I = X.INFEASIBLE;
      api.keeper(`يقول رئيس العمّال في المقلع: «ارفع صندوقي إلى ${I.r} m، واجعله داخل ±5 cm قبل ${I.deadline} s. شدِّد الضبط إن لزم.» الصندوق: ${fmtCase(I.kase)}.`, 'point');
      api.objective('هل الطلب ممكن؟ أثبِت جوابك، ثم اقترح هدفًا');
      fv.setup({ cfg: X.caseCfg(ex.frozen ?? X.REFERENCE_DESIGN, I.kase, { duration: 3 }), scene: { ...SCENE, arches: [], deadline: I.deadline }, ghost: false, label: 'تصميمك على صندوق رئيس العمّال' });
      let verdict = null, demo = false, readTries = 0, propTries = 0;
      const fb = h('div.feedback', { role: 'status' });
      const stage2 = h('div', { hidden: true });
      const feas = h('button.btn.option', { type: 'button', onclick: () => pick(true) }, 'ممكن: ضبطٌ أحسن يبلغه');
      const infe = h('button.btn.option', { type: 'button', onclick: () => pick(false) }, 'غير ممكن بعزم 8 N·m، أيًّا كان الضبط');
      const pick = (f) => {
        if (verdict !== null) return;
        verdict = f; (f ? feas : infe).classList.add('picked'); feas.disabled = infe.disabled = true;
        ex.parts.infeasibleVerdict = !f; api.record('prediction', !f, { firstTry: true });
        clear(fb); fb.append(h('p', {}, f ? 'سُجِّل جوابك. انظر الآن ما يقدر عليه العزم الأقصى: لا يتجاوزه متحكمٌ أبدًا.' : 'فأثبِت ذلك: أرِني ما يفعله المحرك عند أقصى حدّه.'));
        stage2.hidden = false;
      };
      const demoBtn = h('button.btn.primary', { type: 'button', onclick: () => {
        fv.setup({ cfg: X.fullTorqueCfg(), scene: { ...SCENE, arches: [], deadline: I.deadline }, ghost: false, label: 'العزم مثبَّت عند 8 N·m من البداية', panels: ['height', 'thrust'] });
        const off = fv.on('done', () => { off(); demo = true; readRow.hidden = false; announce('انتهت تجربة العزم الأقصى. حرّك مؤشر الراسم لتقرأ متى يبلغ الصندوق 1.5 m.'); });
        api.cleanup(off); fv.launch();
      } }, 'شغّل تجربة الحد الفيزيائي: العزم الأقصى من $t = 0$');
      const readIn = h('input.num', { type: 'number', step: 0.01, 'aria-label': 'الزمن الذي يبلغ فيه الصندوق 1.5 m أول مرة بالعزم الأقصى، بالثواني' });
      const propIn = h('input.num', { type: 'number', step: 0.05, 'aria-label': 'الموعد المقترح بالثواني' });
      const readRow = h('div', { hidden: true },
        h('p.q', {}, `حرّك مؤشر الراسم: متى يبلغ الصندوق ${I.r} m أول مرة والمحرك في أقصاه؟`), h('label.answer-row', {}, readIn, h('span.unit', {}, 's')),
        h('p.q', {}, 'اقترح موعدًا يُوعَد به المقلع صادقًا (وعلى الصندوق أن يقف أيضًا):'), h('label.answer-row', {}, propIn, h('span.unit', {}, 's')));
      const out = h('div.feedback', { role: 'status' });
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(out);
        if (!demo) { out.append(h('p.bad', {}, 'شغّل تجربة العزم الأقصى أولًا: فهي بيّنتك.')); return; }
        const reach = X.fullTorqueReach();
        const rv = Number(readIn.value), pv = Number(propIn.value);
        const readOk = Math.abs(rv - reach.t) <= 0.05;
        const g = X.gradeProposal(pv);
        readTries++; propTries++;
        if (readOk && g.ok) {
          ex.parts.infeasible = !!ex.parts.infeasibleVerdict;
          audio.cue('ok');
          out.append(h('p.ok', {}, `✓ بالعزم الأقصى لا يبلغ الصندوق ${I.r} m إلا عند ${fmt(reach.t, 2)} s، وسرعته حينئذٍ ${fmt(reach.v, 2)} m/s: فلا يكون هناك ساكنًا قبل ${I.deadline} s. وموعدك ${fmt(pv, 2)} s يترك له مجالًا ليكبح.`),
            ex.parts.infeasibleVerdict ? '' : h('p.small', {}, 'كان جوابك الأول «ممكن»، فيُحسب هذا الجزء خطأً في التقرير، وإن صحّت بيّنتك الآن.'), continueBtn(api));
          check.disabled = true;
        } else {
          audio.cue('fail');
          out.append(h('p.bad', {}, '✗ ', !readOk ? 'اقرأ الزمن ثانية: ضع المؤشر حيث يعبر الارتفاع 1.5 m أول مرة.' : `${fmt(pv, 2)} s ${pv < g.min ? 'ضيّقٌ بعد: العزم الأقصى وحده يحتاج هذه المدة ليصل، وعلى الصندوق أن يقف أيضًا.' : 'فضفاضٌ لا يصلح وعدًا (اجعله دون 4 s).'}`));
          if (readTries >= 3) { ex.parts.infeasible = false; out.append(h('p.small', {}, `المحسوب: يبلغ الصندوق ${I.r} m بالعزم الأقصى عند ${fmt(reach.t, 2)} s، والموعد الذي يُدافَع عنه ${fmt(g.min, 2)} s على الأقل.`), continueBtn(api, 'تابِع (حُسب خطأً) ←')); check.disabled = true; }
        }
      } }, 'تحقّق');
      stage2.append(demoBtn, readRow, check, out);
      api.ui(h('div', {}, h('p.q', {}, 'هل يفي متحكمٌ بهذا الطلب؟'), h('div.options', {}, feas, infe), fb, stage2));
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
      api.keeper('بقي شرح متدرّب: «يتجاوز الصندوق الخفيف الهدف لأن الكبح، أي $D$، يدفعه إلى ما بعد الهدف. نصِّف $K_d$ يذهب التجاوز.» شغّل التجربتين، ثم صحّح فهمه ببيّنة.', 'point');
      api.objective('صحّح فهم المتدرّب ببيّنة من التجارب');
      const show = (which) => {
        const run = which === 'a' ? tb.a : tb.b;
        fv.setup({ cfg: run.cfg, scene: SCENE, ghost: true, label: which === 'a' ? `تصميم المتدرّب (Kd = ${X.TRAINEE_DESIGN.Kd})` : `Kd منصَّف (${X.TRAINEE_DESIGN.Kd / 2})`, panels: ['height', 'terms', 'thrust'] });
        if (which === 'b') fv.session.setGhost({ ...tb.a, label: 'تصميم المتدرّب' });
        fv.launch();
      };
      let claim = null; const ev = new Set(); let tries = 0;
      const claimBtns = o.claims.map((c) => { const b = h('button.btn.option', { type: 'button', 'data-claim': c.id, onclick: () => { claim = c.id; claimBtns.forEach((x) => x.classList.toggle('picked', x === b)); } }, c.text); return b; });
      const evBoxes = o.evidence.map((e) => { const cb = h('input', { type: 'checkbox', onchange: () => { if (cb.checked) ev.add(e.id); else ev.delete(e.id); } }); return h('label.chk-line', { 'data-evidence': e.id }, cb, h('span', {}, e.text)); });
      const fb = h('div.feedback', { role: 'status' });
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(fb);
        if (!claim || ev.size < 1) { fb.append(h('p.bad', {}, 'اختر تصحيحًا، وعلِّم البيّنة التي تؤيده.')); return; }
        tries++;
        const g = X.gradeTeachBack(claim, [...ev], f);
        if (tries === 1) api.record('transfer', g.ok, { firstTry: true });
        if (g.ok) { ex.parts.teach = true; audio.cue('ok'); fb.append(h('p.ok', {}, '✓ تصحيحك صحيح، وكل بيّنة ذكرتَها صادقة في هاتين التجربتين.'), continueBtn(api, 'تقرير الامتحان ←')); check.disabled = true; }
        else {
          audio.cue('fail');
          fb.append(h('p.bad', {}, '✗ ', !g.claimOk ? 'هذا التصحيح لا يوافق ما تُظهره التجربتان.' : g.bad ? 'في ما علّمتَ عبارةٌ واحدة على الأقل لا تصدق في هاتين التجربتين: قابِلها بالراسم.' : 'اذكر بيّنتين صادقتين على الأقل تتصلان بالمسألة.'));
          if (tries >= 2) { ex.parts.teach = false; fb.append(h('p.small', {}, 'حرّك المؤشر على شريط $D$ والصندوق يصعد، وقارِن القمتين.'), continueBtn(api, 'تقرير الامتحان ←')); check.disabled = true; }
        }
      } }, 'قدِّم التصحيح');
      api.ui(h('div', {},
        h('div.row', {}, h('button.btn', { type: 'button', onclick: () => show('a') }, 'شغّل تصميم المتدرّب'), h('button.btn', { type: 'button', onclick: () => show('b') }, 'شغّله بـ $K_d$ منصَّفًا (الخط الباهت هو الأصل)')),
        h('p.q', {}, 'تصحيحك:'), h('div.options', {}, ...claimBtns),
        h('fieldset.rationale', {}, h('legend', {}, 'البيّنة (لا تعلِّم إلا ما تُظهره التجربتان)'), ...evBoxes),
        check, fb));
      show('a');
    },
  };
}
