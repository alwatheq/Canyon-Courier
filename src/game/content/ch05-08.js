// Chapters 5–8: The long climb, Rain on the sensor, The delayed relay, The scheduled pickup.
// Practical engineering: saturation and windup, noise and derivative kick, delay and digital
// implementation, feedforward / ramps / setpoint weighting. Every check reads the flight log.

import { h, clear, fmt } from '../../ui/dom.js';
import { fly, predict, choice, numeric, segment, bridge, continueBtn } from '../../ui/beats.js';
import { drone, scene, M, flyNow, fmtN, sgnN } from './common.js';
import { cfgDiff } from '../../ui/beats.js';
import { getPath } from '../params.js';

const G = 9.81;
// Arabic names of the choice options, for the live explanation text.
const AW_AR = { none: 'بلا حماية', conditional: 'تكامل مشروط', backcalc: 'حساب راجع' };
const DSRC_AR = { error: 'الخطأ', measurement: 'القياس' };
// Number for TeX: parentheses around negatives so sums read correctly.
const tx = (v, d = 3) => (Number.isFinite(v) ? (v < 0 ? `(${v.toFixed(d)})` : v.toFixed(d)) : '\\text{—}');

// ---- custom beat: vary one thing at a time -------------------------------------------------------
// The player changes exactly one of several knobs per flight; each single-change flight is logged
// with its measured effect. Done when every knob has been tried on its own.
export function explore(spec) {
  return {
    kind: 'explore', spec,
    enter(api) {
      const { ctx, fv } = api;
      api.keeper(spec.say, 'point');
      api.objective(spec.objective);
      const base = spec.base();
      fv.setup({ cfg: base, scene: spec.scene, params: spec.knobs.map((k) => k.param), panels: ['height', 'terms', 'thrust'] });
      const tried = new Map();
      const table = h('tbody');
      const fb = h('div.feedback', { role: 'status' });
      const ui = h('div.beat-explore', {}, h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 'التغيير'), h('th', {}, 'القمة'), h('th', {}, 'السلوك'))), table), fb);
      api.ui(ui);
      const baseRun = flyNow(base);
      const off = fv.on('done', (run) => {
        clear(fb);
        const changed = spec.knobs.filter((k) => Math.abs((getPath(run.cfg, k.path) ?? 0) - (getPath(base, k.path) ?? 0)) > 1e-9);
        if (changed.length !== 1) {
          fb.append(h('p.bad', {}, changed.length ? `غيّرتَ عن الضبط الأصلي ${changed.length} إعدادات (${changed.map((k) => k.name).join('، ')}). أرجِعها كلها إلا واحدًا، ليكون للأثر سببٌ واحد.` : 'لم تغيّر شيئًا عن الضبط الأصلي. حرّك إعدادًا واحدًا لا غير.'));
          return;
        }
        const k = changed[0];
        const res = spec.classify(run, baseRun);
        tried.set(k.name, res);
        clear(table);
        table.append(h('tr', {}, h('th', {}, 'الضبط الأصلي'), h('td', {}, fmt(M.peak(baseRun.log).y, 3)), h('td', {}, spec.classify(baseRun, baseRun).text)));
        for (const [name, r] of tried) table.append(h('tr', {}, h('th', {}, name), h('td', {}, fmt(r.peak, 3)), h('td', {}, r.text)));
        const left = spec.knobs.filter((kk) => !tried.has(kk.name)).map((kk) => kk.name);
        if (left.length) fb.append(h('p', {}, `سجّلتُ أثر «${k.name}» عند ${fmt(getPath(run.cfg, k.path), 3)}. أرجِعه إلى أصله، ثم جرّب وحده واحدًا مما بقي: ${left.join('، ')}.`));
        else { fb.append(h('p.ok', {}, '✓ جرّبتَ كل تغيير وحده.'), h('p', {}, spec.after), continueBtn(api)); api.record('control', true); }
      });
      api.cleanup(off);
    },
  };
}

// ---- custom beat: diagnosis with experiments -------------------------------------------------------
// One flight with a symptom; the player may run experiments (each reveals real data) before choosing
// a cause. Feedback quotes what the experiments showed. Experiments used are counted.
export function diagnose(spec) {
  return {
    kind: 'diagnose', spec,
    enter(api) {
      const { ctx, fv } = api;
      const cs = spec.caseOf(ctx);
      api.keeper(spec.say(ctx, cs), 'wince');
      api.objective('اعرف السبب، ولا تُجرِ من التجارب إلا ما تحتاج إليه.');
      const cfg = cs.cfg;
      fv.setup({ cfg, scene: scene({ time: 'dusk', band: { half: 0.05 } }), panels: ['height'], showMeasured: false, showGap: false, gauge: false, ghost: false });
      fv.session.completeNow();
      const run = fv.session.lastRun;
      const used = [];
      const notes = h('ul.evidence');
      const fb = h('div.feedback', { role: 'status' });
      const exps = spec.experiments.map((ex) => h('button.btn', { type: 'button', onclick: (e) => {
        if (used.includes(ex.id)) return;
        used.push(ex.id); e.currentTarget.disabled = true;
        const obs = ex.run(cfg, run, fv);
        notes.append(h('li', {}, h('strong', {}, `${ex.label}: `), obs.text));
        ctx.store.diag = ctx.store.diag || {};
        (ctx.store.diag[cs.id] = ctx.store.diag[cs.id] || {})[ex.id] = obs.cls;
      } }, `${ex.label} (الكلفة ${ex.cost})`));
      let first = true, done = false;
      const causes = spec.causes.map((c) => h('button.btn.option', { type: 'button', onclick: () => {
        if (done) return;
        const ok = c.id === cs.id;
        api.record('explanation', ok, { firstTry: first }); first = false;
        clear(fb);
        if (ok) {
          done = true;
          const cost = used.reduce((a, id) => a + spec.experiments.find((x) => x.id === id).cost, 0);
          ctx.store.diagCost = (ctx.store.diagCost || 0) + cost;
          (ctx.store.diagUsed = ctx.store.diagUsed || []).push({ id: cs.id, used: used.slice(), cost });
          fb.append(h('p.ok', {}, `✓ ${c.text}. ${cs.why(run)}`), h('p.small', {}, used.length <= 1 ? `التجارب: ${used.length ? used.length : 'لا شيء، قرأتَ السبب من المنحنى'} (الكلفة ${cost}). اقتصدتَ.` : `التجارب: ${used.length} (الكلفة ${cost}). أما كانت تكفيك واحدةٌ منها؟`), continueBtn(api));
        } else fb.append(h('p.bad', {}, `✗ الشواهد لا تؤيد «${c.text}». ${used.length ? 'انظر فيما أظهرته تجاربك.' : 'أجرِ تجربةً تختلف نتيجتها باختلاف السبب.'}`));
      } }, c.text));
      api.ui(h('div.beat-diagnose', {}, h('p.q', {}, 'التجارب'), h('div.btn-grid', {}, exps), notes, h('p.q', {}, 'تشخيصك'), h('div.options', {}, causes), fb));
    },
  };
}

// ---- chapter 5 data ----------------------------------------------------------------------------------
const climbCfg = (o = {}) => drone({ params: { uMax: o.uMax ?? 13 }, ctrl: { Kp: 4, Kd: 3, Ki: 2, aw: 'none', Kaw: 10, ...(o.ctrl || {}) }, target: o.target ?? { r0: 8 }, duration: o.duration ?? 16 });
const climbScene = (o = {}) => scene({ time: 'day', yMin: -0.5, yMax: o.yMax ?? 12, band: { half: 0.15 }, ...o });
function lowerCheck(run, r2, ceil, tDrop, deadline) {
  const pk = M.peak(run.log, { t0: tDrop }).y;
  const hd = M.hold(run.log, r2, 0.15, 2, deadline, tDrop);
  const ok = pk < ceil && hd.ok;
  const marks = hd.ok ? [{ t: hd.start, label: 'الثبات', kind: 'hold' }] : [];
  return { ok, holdOk: hd.ok, marks, msg: ok ? `القمة بعد نزول الهدف ${pk.toFixed(2)} m، وثبت العوسق عند ${r2.toFixed(1)} m من ${hd.start.toFixed(2)} s. وبلغ التكامل $I$ أقصاه ${Math.max(...run.log.map((p) => p.I)).toFixed(1)} N.` : pk >= ceil ? `بعد نزول الهدف ظل العوسق يصعد حتى ${pk.toFixed(2)} m، فاصطدم بالنتوء الصخري عند ${ceil.toFixed(1)} m. وكان التكامل $I$ قد خزن ${M.at(run.log, tDrop).I.toFixed(1)} N.` : `لم يثبت ثانيتين في حدود 15 cm من ${r2.toFixed(1)} m قبل ${deadline} s.` };
}

// ---- chapter 6 data ----------------------------------------------------------------------------------
const rainCfg = (o = {}) => drone({ ctrl: { Kp: 4, Kd: 2, Ki: 0, Tf: 0, dSource: 'error', ...(o.ctrl || {}) }, target: { r0: 1, steps: [{ t: 3, r: o.r2 ?? 2 }] }, init: { y: 1 }, duration: 7, sensor: { noise: o.noise ?? 0.02 }, seed: o.seed ?? 5 });
function quietCheck(run, r2 = 2) {
  const sd = M.stdIn(run.log, 'u', 1, 2.9);
  const kick = Math.max(...run.log.filter((p) => p.t >= 3 && p.t < 3.15).map((p) => p.uRaw));
  const pk = M.peak(run.log, { t0: 3 }).y;
  const hd = M.hold(run.log, r2, 0.1, 1, 6, 3);
  const fails = [];
  if (sd > 1) fails.push(`ارتعش المحرك: الانحراف المعياري للأمر ${sd.toFixed(2)} N بين 1 و2.9 s، والحد 1.0 N`);
  if (kick > 20) fails.push(`طلبت الركلة عند القفزة ${kick.toFixed(0)} N، وحد المحرك 20 N`);
  if (pk >= r2 + 0.2) fails.push(`بلغت القمة ${pk.toFixed(2)} m فاصطدم بالقوس`);
  if (!hd.ok) fails.push('لم يثبت ثانيةً في حدود 10 cm قبل 6 s');
  return { ok: !fails.length, holdOk: hd.ok, msg: fails.length ? fails.join('؛ ') + '.' : `المحرك هادئ (الانحراف المعياري ${sd.toFixed(2)} N)، وأكبر طلب عند القفزة ${kick.toFixed(1)} N، والقمة ${pk.toFixed(3)} m، والثبات من ${hd.start.toFixed(2)} s.`, marks: hd.ok ? [{ t: hd.start, label: 'الثبات', kind: 'hold' }] : [] };
}

// ---- chapter 7 data ----------------------------------------------------------------------------------
const relayBase = () => drone({ ctrl: { Kp: 12, Kd: 3, Ki: 0, h: 0.01 }, target: { r0: 2 }, duration: 8 });
const bugCfg = (h, o = {}) => drone({ ctrl: { Kp: 6, Kd: 2.5, Ki: o.Ki ?? 0.02, h, bug: o.bug === undefined ? 'noH' : o.bug }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: 2 }] });
const hold2 = (run, band = 0.05, dur = 2, by = 8) => M.hold(run.log, 2, band, dur, by);

// ---- chapter 8 data ----------------------------------------------------------------------------------
const pickupCfg = ({ mp = 0.4, ff = 0, Kp = 4, Kd = 2, Ki = 1, duration = 10 } = {}) => drone({ ctrl: { Kp, Kd, Ki, ff }, target: { r0: 2 }, init: { y: 2 }, duration, schedule: [{ t: 2, path: 'params.payload', value: mp, label: `التقاط ${mp.toFixed(2)} kg` }] });
// The ff slider is the feedforward the autopilot adds at the moment of pickup (scheduled with it).
const pickupMutate = (c) => { const ff = c.ctrl.ff; c.ctrl = { ...c.ctrl, ffPlan: ff, ff: 0 }; c.schedule = [...(c.schedule || []).filter((s) => s.path !== 'ctrl.ff'), { t: 2, path: 'ctrl.ff', value: ff }]; };
function withMutate(cfg, mutate) { const c = JSON.parse(JSON.stringify(cfg)); mutate(c); return c; }

export const CH05_08 = [
  {
    id: 'ch5', num: 5, title: 'الصعود الطويل', place: 'جدار المدخنة', skill: 'تشبُّع المشغِّل، وتراكم التكامل، والتكامل المشروط، والحساب الراجع.',
    missions: [
      {
        id: 'c5-limit', title: 'سقف الدفع',
        explain: {
          show: (c, s) => `طلب المتحكم ${fmtN(s.uRaw, 1)} N ($u_{raw}$)، ووصل إلى المحرك ${fmtN(s.u, 1)} N ($u$)${s.sat ? '، فالمشغِّل مشبَع' : ''}. وفي الحد التكاملي $I$ مخزونٌ قدره ${sgnN(s.I, 1)} N.`,
          derive: [
            '**التشبع (saturation):** لكل مشغِّل (actuator)، وهو هنا المحرك الذي ينفّذ أمر المتحكم، حدٌّ لا يتعداه. فإذا طلب المتحكم $u_{raw}$ فوق الحد $u_{\\max}$ لم يصل إلى المحرك إلا $u = u_{\\max}$. والوحدة فيهما النيوتن (N).',
            'وما دام $u$ ملتصقًا بالحد فالحلقة مفتوحة في حكم الواقع: إن كبر الخطأ $e$ لم يزد الدفع شيئًا، فلا عمل للتغذية الراجعة حتى يخرج المشغِّل من حدّه.',
            'والحد التكاملي لا يدري بالحد. فهو يضيف في كل عيّنة $\\Delta I = h\\,K_i\\,e$: دور العيّنة $h$ (s) في الكسب التكاملي $K_i$ (N/(m·s)) في الخطأ $e$ (m)، فالحاصل بالنيوتن. فيظل $I$ يكبر طوال الصعود المشبَع، وهذا هو **تراكم التكامل (integrator windup)**.',
            'فإذا بلغ العوسق الضوء وجد في $I$ دفعًا زائدًا لا حاجة إليه، ولا ينقص $I$ إلا بخطأ سالب، أي بأن يعلو العوسق فوق الهدف مدةً. فالتجاوز ثمن ذلك المخزون، ومقداره عند بلوغ الهدف قريبٌ من:',
            '$$\\Delta I \\approx K_i \\int_{t_1}^{t_2} e\\,dt$$',
            'حيث $t_1$ أول التشبع و$t_2$ آخره (s)، و$\\int e\\,dt$ مساحة الخطأ تحت منحناه في تلك المدة (m·s).',
          ],
          numbersCase: { question: 'بقي المشغِّل مشبعًا 4 s، ومتوسط الخطأ فيها 3.5 m، و$K_i = 2\\,\\mathrm{N/(m\\cdot s)}$. كم يخزن $I$ تقريبًا؟', value: () => 2 * 3.5 * 4, tol: { rel: 0.05 }, unit: 'N', hints: () => ['المساحة تحت الخطأ قريبةٌ من متوسطه في المدة: $\\Delta I \\approx K_i\\,\\bar e\\,\\Delta t$.'], solution: () => '$\\Delta I \\approx 2 \\times 3.5 \\times 4 = 28\\,\\mathrm{N}$.' },
        },
        beats: [
          predict({
            id: 'climb-over', askBefore: true,
            say: 'صعود المدخنة 8 m. أقصى ما يعطيه المحرك 13 N، ووزن العوسق 9.81 N، فلا يبقى للتسارع إلا نحو 3.2 N. والضبط الذي أحسن الثبات قرب الأرض: $K_p = 4$، $K_i = 2$، $K_d = 3$.',
            setup: () => ({ cfg: climbCfg(), scene: climbScene() }),
            question: 'ماذا يجري في أعلى الصعود؟',
            options: [{ id: 'clean', text: 'يستقر عند 8 m كما يستقر في الصعود القصير' }, { id: 'over', text: 'يتجاوز 8 m كثيرًا ثم يرجع' }, { id: 'short', text: 'يقف دون 8 m' }],
            outcome: (run) => { const pk = M.peak(run.log).y; return pk > 8.5 ? 'over' : pk < 7.8 ? 'short' : 'clean'; },
            reveal: (ctx, run) => { const cr = M.crossing(run.log, 8); const pk = M.peak(run.log); const s = cr ? M.at(run.log, cr.t) : null; return `بقي الدفع ملتصقًا بحدّه ${M.satDuration(run.log).toFixed(2)} s. ولما بلغ العوسق 8 m${s ? ` عند ${cr.t.toFixed(2)} s كان في التكامل $I$ ${s.I.toFixed(1)} N` : ''}، ودفع التحويم يحمل الوزن، فلا يحتاج التحويم من $I$ إلى شيء (0 N). القمة ${pk.y.toFixed(2)} m عند ${pk.t.toFixed(2)} s.`; },
          }),
          segment({
            question: 'حدّد المدة التي لم يعطِ فيها المحرك ما طلبه المتحكم.',
            say: 'انظر في لوحة الدفع: إذا علا الخطُّ المتقطع (المطلوب $u_{raw}$) الخطَّ المتصل (الواصل $u$) فذلك تشبع.',
            truth: (run) => M.satIntervals(run.log)[0],
            hints: () => ['افتح لوحة الدفع. التشبع: المطلوب فوق خط 13 N.'],
            okText: 'هذا هو الصعود المشبَع، والحلقة فيه مفتوحة.',
          }),
          numeric({
            question: 'كم كان المخزون في التكامل $I$ حين بلغ العوسق 8 m أول مرة؟',
            value: (ctx) => { const cr = M.crossing(ctx.lastRun.log, 8); return M.at(ctx.lastRun.log, cr.t).I; }, tol: { rel: 0.06 }, unit: 'N', digits: 1,
            hints: () => ['حرّك المؤشر إلى أول عبور لـ 8 m، واقرأ $I$.'],
            solution: (ctx, v) => `$I \\approx ${v.toFixed(1)}\\,\\mathrm{N}$ عند أول عبور.`,
            after: () => 'هذا المخزون هو تراكم التكامل: جمعه المتحكم والخطأ الزائد لا يغيّر الدفع، ولا بد أن يُردّ تجاوزًا فوق الهدف.',
          }),
        ],
      },
      {
        id: 'c5-lower', title: 'أنزِل الهدف',
        explain: {
          show: (c, s) => `الحماية من تراكم التكامل: ${AW_AR[c.lastRun?.cfg?.ctrl?.aw] ?? '—'}. في التكامل ${sgnN(s.I, 1)} N، والأمر ${s.sat ? 'مشبَع' : 'في حدوده'}.`,
          derive: [
            'علاج التراكم أن يكفّ $I$ عن النمو ما دام المشغِّل مشبعًا، ويسمى **الحماية من تراكم التكامل (anti-windup)**. وفي هذه الطيرة طريقتان منها.',
            '**التكامل المشروط (conditional integration):** تُترك زيادة العيّنة إذا كان $u_{raw}$ وراء حدٍّ من الحدّين وكانت الزيادة تدفعه أبعد، وتُقبل الزيادة التي ترجع به دائمًا. فعند الحد الأعلى يُحجب التكامل إذا كان $e > 0$ ويُقبل إذا كان $e < 0$. وهذه الصيغة يوصي بها الكتاب، لأن الحجب المطلق في التشبع قد يعلّق $I$ عند قيمة خاطئة.',
            '**الحساب الراجع (back-calculation):** يُضاف إلى مدخل التكامل ما قطعه الحد من الأمر:',
            '$$\\begin{aligned} I[k+1] = I[k] + h\\big(&K_i\\,e[k] \\\\ &+ K_{aw}\\,(u[k] - u_{raw}[k])\\big) \\end{aligned}$$',
            'حيث $I[k]$ قيمة التكامل في العيّنة رقم $k$ (N)، و$h$ دور العيّنة (s)، و$e$ الخطأ (m)، و$u - u_{raw}$ ما قطعه الحد (N، وهو سالب عند الحد الأعلى)، و$K_{aw}$ كسب الحساب الراجع (1/s). فما دام المشغِّل مشبعًا ينزف $I$ نزفًا يتناسب مع $K_{aw}$، فإذا خرج منه صار $u - u_{raw} = 0$ ورجع التكامل إلى عادته.',
            'ويُكتب هذا الكسب في الكتاب مقلوبًا: $K_{aw} = 1/T_t$، و$T_t$ **زمن التتبع (tracking time constant)**: المدة التي يلحق فيها $I$ بالقيمة التي تُبقي الأمر عند الحد. والقاعدة عندهم $T_d < T_t < T_i$، وتقريبها $T_t = \\sqrt{T_i T_d}$، حيث $T_i = K_p/K_i$ زمن التكامل و$T_d = K_d/K_p$ زمن التفاضل. ففي هذا الضبط $T_i = 2\\,\\mathrm{s}$ و$T_d = 0.75\\,\\mathrm{s}$، فـ $T_t \\approx 1.2\\,\\mathrm{s}$، أي $K_{aw} \\approx 0.8\\,\\mathrm{s^{-1}}$.',
            'والقاعدة نقطة بدء لا حكمٌ لازم. يحذّر الكتاب من $T_t$ الصغير جدًّا إذا كان في القياس ضجيج، لأن نتوءات الضجيج قد تُشبع الأمر لحظةً فتعبث بالتكامل. وهذه الطيرة خالية من الضجيج، فجرّب $K_{aw}$ أكبر وقارن.',
            'والطريقتان تُبقيان $I$ قريبًا مما ينفع إذا انغلقت الحلقة من جديد، ولا تغيّر أيٌّ منهما الاستجابة إذا لم يشبع المشغِّل.',
          ],
        },
        beats: [
          fly({
            say: 'في منتصف الصعود يخبر المرحِّل أن موضع التسليم نزل إلى 5 m، وفوقه نتوءٌ صخري عند 7.5 m. الكسوب نفسها. اختر حمايةً من تراكم التكامل تُرجع العوسق في الوقت.',
            objective: 'ينزل الهدف من 8 m إلى 5 m عند 3.5 s. ابقَ تحت 7.5 m، واثبت عند $5 \\pm 0.15\\,\\mathrm{m}$ ثانيتين قبل 11 s.',
            setup: () => ({ cfg: climbCfg({ target: { r0: 8, steps: [{ t: 3.5, r: 5 }] }, duration: 14 }), scene: climbScene({ arches: [{ t0: 3.5, t1: 14, y: 7.5 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, 'Kaw'], choices: ['aw'] }),
            check: (run) => lowerCheck(run, 5, 7.5, 3.5, 11),
            coach: () => ({ r1: 5, band: 0.15, ceiling: { y: 7.5, t0: 3.5 } }), record: 'control', compare: { r0: 8, r1: 5, band: 0.15 },
          }),
          choice({
            question: (ctx) => `الكسوب نفسها والصعود نفسه. لماذا ظلت الطيرة غير المحمية تصعد بعد نزول الهدف؟`,
            options: [{ id: 'stored', text: 'خزن $I$ عشرات النيوتنات في التشبع، فاحتاج إلى خطأ سالب ثوانيَ حتى يُفرَّغ' }, { id: 'momentum', text: 'الزخم وحده: كان العوسق أسرع من أن ينعطف' }, { id: 'p', text: 'الحد التناسبي $P$ أقوى مما ينبغي' }],
            answer: 'stored',
            feedback: (ctx, id) => { const r = flyNow(climbCfg({ target: { r0: 8, steps: [{ t: 3.5, r: 5 }] }, duration: 14 })); const I = M.at(r.log, 3.5).I; return id === 'stored' ? `أصبت. كان في $I$ عند نزول الهدف ${I.toFixed(1)} N، والطيرات المحمية لم تخزن إلا نيوتنات قليلة.` : id === 'momentum' ? `كانت السرعة عند 3.5 s ${M.at(r.log, 3.5).v.toFixed(2)} m/s، وللطيرات المحمية السرعة نفسها، وقد انعطفت في الوقت.` : 'انقلبت إشارة $P$ حين نزل الهدف تحت العوسق، فصار يدفع إلى أسفل.'; },
          }),
        ],
      },
      {
        id: 'c5-transfer', title: 'جدارٌ آخر',
        vars: (rng) => { const r1 = 7 + rng.int(0, 1); return { uMax: Math.round((12.5 + rng.next() * 1.5) * 10) / 10, r1, r2: r1 - 3 }; },
        explain: { show: (c, s) => `حد المحرك ${fmtN(c.vars.uMax, 1)} N. في التكامل ${sgnN(s.I, 1)} N.`, derive: ['يتوقف تراكم التكامل على طول مدة التشبع وعلى كبر الخطأ فيها، لا على الكسوب وحدها: $\\Delta I \\approx K_i \\int e\\,dt$. فالمحرك الأضعف أو الصعود الأطول يراكم أكثر.', 'والآفة لا تخص الطائرات: لكل مشغِّل حد، ويعدّ الكتاب من أسبابها قفزات المرجع الكبيرة، والاضطرابات الكبيرة، وأعطال المعدات.'] },
        beats: [
          fly({
            record: 'transfer',
            say: (ctx) => `حالة جديدة: جدارٌ آخر. حد المحرك ${ctx.vars.uMax} N، والصعود إلى ${ctx.vars.r1} m، ثم ينزل موضع التسليم إلى ${ctx.vars.r2} m عند 3.5 s، وفوقه نتوءٌ عند ${ctx.vars.r2 + 4} m.`,
            objective: (ctx) => `ابقَ تحت ${ctx.vars.r2 + 4} m بعد نزول الهدف، واثبت عند $${ctx.vars.r2} \\pm 0.15\\,\\mathrm{m}$ ثانيتين قبل 13 s.`,
            setup: (ctx) => ({ cfg: climbCfg({ uMax: ctx.vars.uMax, target: { r0: ctx.vars.r1, steps: [{ t: 3.5, r: ctx.vars.r2 }] }, duration: 16 }), scene: climbScene({ yMax: ctx.vars.r2 + 6, arches: [{ t0: 3.5, t1: 16, y: ctx.vars.r2 + 4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, 'Kaw'], choices: ['aw'] }),
            check: (run, ctx) => lowerCheck(run, ctx.vars.r2, ctx.vars.r2 + 4, 3.5, 13),
            coach: (ctx) => ({ r1: ctx.vars.r2, band: 0.15 }),
          }),
        ],
      },
    ],
  },

  {
    id: 'ch6', num: 6, title: 'مطرٌ على الحساس', place: 'رفّ المطر', skill: 'الحركة الحقيقية والقياس المشوَّش، وركلة التفاضل، ومصدر التفاضل، ومرشِّح التفاضل.',
    missions: [
      {
        id: 'c6-real', title: 'هبّةٌ أم مطر؟',
        explain: {
          show: (c, s) => `الارتفاع الحقيقي ${fmtN(s.y, 3)} m، والقراءة ${fmtN(s.ym, 3)} m: تبعد القراءة الآن عن الحقيقة ${sgnN(s.ym - s.y, 3)} m.`,
          derive: [
            '**ضجيج القياس (measurement noise)** $n$: خطأٌ عشوائي يدخل القراءة، فالقراءة $y_m = y + n$، حيث $y$ الارتفاع الحقيقي (m). والضجيج يحرّك القراءة ولا يحرّك العوسق، أما الهبّة فتحرّك العوسق وتتبعه القراءة.',
            'ويُقاس حجم الضجيج **بالانحراف المعياري (standard deviation)** $\\sigma$: الجذر التربيعي لمتوسط مربع بُعد القراءة عن متوسطها، ومربعه $\\sigma^2$ يسمى **التباين (variance)**. فـ $\\sigma = 2\\,\\mathrm{cm}$ معناه أن القراءة تبعد عن الحقيقة نحو 2 cm في العادة.',
            'والحد التفاضلي الخام يقدّر السرعة بفرق قراءتين متتاليتين مقسومًا على دور العيّنة: $\\hat v = (y_m[k] - y_m[k-1])/h$. وضجيج القراءتين مستقل، والتباينات المستقلة تُجمع: $\\sigma^2 + \\sigma^2 = 2\\sigma^2$، فانحراف الفرق $\\sigma\\sqrt2$.',
            'فيبدو الضجيج سرعةً انحرافها نحو $\\sigma\\sqrt2/h$: أي $0.02 \\times 1.414 / 0.01 \\approx 2.8\\,\\mathrm{m/s}$ إذا كان $\\sigma = 2\\,\\mathrm{cm}$ و$h = 10\\,\\mathrm{ms}$، والعوسق ساكن!',
          ],
        },
        beats: [
          fly({
            say: 'مطرٌ على مقياس الارتفاع، وفي هذه الطيرة هبّةٌ حقيقية لا أخبرك بموعدها. طِر وانظر في المنحنيين.',
            objective: 'طِر مرةً، وقارن الارتفاع الحقيقي بالقراءة.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.05 }, target: { r0: 2 }, init: { y: 2 }, duration: 6, sensor: { noise: 0.02 }, disturbances: [{ type: 'gust', t: 3.1, dur: 0.5, F: 5 }], seed: 9 }), scene: scene({ time: 'storm' }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }], panels: ['height', 'thrust'], showMeasured: true }),
            check: () => ({ ok: true, msg: 'طرتَ. المنحنى المنقّط المرتعش هو القراءة، والمتصل هو موضع العوسق الحقيقي.' }), deliver: false,
          }),
          segment({
            question: 'حدّد المدة التي تحرّك فيها العوسق حقًّا، لا القراءة وحدها.',
            truth: (run) => { const iv = M.intervals(run.log, (p) => Math.abs(p.y - 2) > 0.03); return iv.length ? [iv[0][0], iv.at(-1)[1]] : [3.1, 4]; },
            hints: () => ['أخفِ منحنى القياس (انقر شارته في المفتاح)، وانظر في خط الارتفاع الحقيقي المتصل.'],
            okText: 'هذه الهبّة: خرج الارتفاع الحقيقي من الشريط، وتبعته القراءة.',
          }),
          choice({
            question: (ctx) => { const lg = ctx.lastRun.log; return `قبل الهبّة ارتعشت القراءة بانحراف معياري ${(M.stdIn(lg, 'ym', 0.5, 3) * 100).toFixed(1)} cm، ولم يتحرك الارتفاع الحقيقي إلا ${(M.stdIn(lg, 'y', 0.5, 3) * 100).toFixed(2)} cm. لأيّ شيء ينبغي أن يستجيب الحد التفاضلي؟`; },
            options: [{ id: 'motion', text: 'للحركة الحقيقية، والارتعاش ليس حركةً فيُرشَّح' }, { id: 'all', text: 'لكل تغيّر في القراءة، بأسرع ما يكون' }, { id: 'none', text: 'لا شيء، فالتفاضل لا ينفع في المطر' }],
            answer: 'motion',
            feedback: (ctx, id) => (id === 'motion' ? 'أصبت. **مرشِّح التفاضل (derivative filter)** مرشِّحٌ منخفض التمرير (low-pass) ثابته الزمني $T_f$: يُبقي التغيّر البطيء الحقيقي، ويُسقط أكثر الارتعاش السريع.' : id === 'all' ? 'إذن يرتعش المحرك مع الضجيج. انظر في منحنى الدفع.' : 'التفاضل هو الذي منع الهبّة من التجاوز، وإنما نريده أن يُغفل الارتعاش.'),
          }),
        ],
      },
      {
        id: 'c6-kick', title: 'ركلة التفاضل',
        explain: {
          show: (c, s) => `$D$ في هذه العيّنة ${sgnN(s.D, 1)} N. يعمل التفاضل على ${DSRC_AR[c.lastRun?.cfg?.ctrl?.dSource ?? 'error'] ?? '—'}.`,
          derive: [
            '**التفاضل على الخطأ:** $D = K_d\\,\\hat{\\dot e}$، حيث $\\hat{\\dot e}$ معدل تغيّر الخطأ بعد الترشيح (m/s) و$K_d$ الكسب التفاضلي (N·s/m). فإذا قفز المرجع $\\Delta r$ قفز الخطأ $e = r - y_m$ بقدره في عيّنة واحدة، فيقدّر المرشِّح في تلك العيّنة معدلًا قدره $\\Delta r/(T_f + h)$: نتوءٌ حاد يسمى **ركلة التفاضل (derivative kick)**.',
            '**التفاضل على القياس:** $D = -K_d\\,\\hat{\\dot y}_m$. ليس للمرجع فيه ذكر، فلا تُحدث قفزته نتوءًا، ويبقى $D$ يقاوم الحركة الحقيقية.',
            'وفي الاضطرابات يثبت المرجع فيتساوى الاثنان: $\\dot e = \\dot r - \\dot y_m = -\\dot y_m$ لأن $\\dot r = 0$. ولهذا يجعل الكتاب التفاضل على القياس في العادة، ويسمي ذلك وزن المرجع في الحد التفاضلي $c = 0$.',
          ],
          numbersCase: { question: 'تفاضل على الخطأ، و$K_d = 2\\,\\mathrm{N\\cdot s/m}$، و$T_f = 0.02\\,\\mathrm{s}$، و$h = 0.01\\,\\mathrm{s}$. قفز المرجع 1 m. كم تبلغ أول عيّنة من $D$؟', value: () => 2 * 1 / 0.03, tol: { rel: 0.03 }, unit: 'N', hints: () => ['المرشِّح: $\\hat{\\dot e}[k] = \\dfrac{T_f\\,\\hat{\\dot e}[k-1] + \\Delta e}{T_f + h}$، و$\\hat{\\dot e}[k-1] \\approx 0$ قبل القفزة.'], solution: () => '$D = 2 \\times \\dfrac{1}{0.03} \\approx 66.7\\,\\mathrm{N}$.' },
        },
        beats: [
          predict({
            id: 'kick',
            say: 'الجو صحوٌ الآن. يثبت العوسق عند 1 m، وبعد قليل يقفز الضوء إلى 2 m. والحد التفاضلي يعمل على الخطأ، مرشَّحًا بـ $T_f = 0.02\\,\\mathrm{s}$.',
            setup: () => ({ cfg: rainCfg({ noise: 0, ctrl: { Tf: 0.02 } }), scene: scene({ yMin: 0, yMax: 2.6 }), panels: ['height', 'terms', 'thrust'] }),
            freeze: (log) => log.length > 1 && log.at(-1).r > log.at(-2).r,
            question: 'قفز الضوء الآن إلى أعلى. ماذا يفعل $D$ في العيّنة التالية؟',
            options: [{ id: 'kick', text: 'نتوءٌ كبير إلى أعلى' }, { id: 'down', text: 'دفعٌ إلى أسفل' }, { id: 'none', text: 'لا يكاد يفعل شيئًا، فالعوسق لم يتحرك بعد' }],
            outcome: (run) => { const i = run.log.findIndex((p) => p.t >= 3); return run.log[i].D > 5 ? 'kick' : run.log[i].D < -5 ? 'down' : 'none'; },
            reveal: (ctx, run) => { const i = run.log.findIndex((p) => p.t >= 3); return `قفز $D$ إلى ${run.log[i].D.toFixed(1)} N، وطلب المتحكم من المحرك ${run.log[i].uRaw.toFixed(1)} N، وحدّه 20 N. ولم يتحرك العوسق: جاء هذا النتوء من المرجع لا من الحركة.`; },
          }),
          predict({
            id: 'kick-meas', askBefore: true,
            say: 'القفزة نفسها، والحد التفاضلي الآن على القياس: $D = -K_d\\,\\hat{\\dot y}_m$، أي سالب الكسب التفاضلي في معدل تغيّر القراءة.',
            setup: () => ({ cfg: rainCfg({ noise: 0, ctrl: { Tf: 0.02, dSource: 'measurement' } }), scene: scene({ yMin: 0, yMax: 2.6 }), panels: ['height', 'terms', 'thrust'] }),
            question: 'ماذا يفعل $D$ لحظة قفزة الضوء؟',
            options: [{ id: 'kick', text: 'النتوء نفسه' }, { id: 'none', text: 'لا شيء حتى يتحرك العوسق، ثم يكبح الصعود' }, { id: 'down', text: 'نتوءٌ كبير إلى أسفل' }],
            outcome: (run) => { const i = run.log.findIndex((p) => p.t >= 3); return run.log[i].D > 5 ? 'kick' : run.log[i].D < -5 ? 'down' : 'none'; },
            reveal: (ctx, run) => { const i = run.log.findIndex((p) => p.t >= 3); const mn = Math.min(...run.log.filter((p) => p.t > 3).map((p) => p.D)); return `كان $D$ عند القفزة ${run.log[i].D.toFixed(2)} N. ولما صعد العوسق نزل $D$ إلى ${mn.toFixed(1)} N يكبح الحركة الحقيقية. ولو كانت هبّةً لعمل المصدران عملًا واحدًا.`; },
          }),
        ],
      },
      {
        id: 'c6-quiet', title: 'محرّكٌ هادئ',
        explain: {
          show: (c, s) => `$D$ الآن ${sgnN(s.D, 2)} N. ثابت المرشِّح $T_f$ ${fmtN(c.lastRun?.cfg?.ctrl?.Tf ?? 0, 2)} s، فيمرّر من الحركة ما كان أبطأ من نحو ${c.lastRun?.cfg?.ctrl?.Tf ? fmtN(1 / (2 * Math.PI * c.lastRun.cfg.ctrl.Tf), 1) : '∞'} Hz.`,
          derive: [
            'هذا المرشِّح يجري في كل عيّنة:',
            '$$\\hat v[k] = \\frac{T_f\\,\\hat v[k-1] + y_m[k] - y_m[k-1]}{T_f + h}$$',
            'حيث $\\hat v$ السرعة المقدَّرة (m/s)، و$T_f$ الثابت الزمني للمرشِّح (s)، و$h$ دور العيّنة (s). فإذا كان $T_f = 0$ صار فرقًا خامًا مقسومًا على $h$. وإذا كبر $T_f$ أخذ المرشِّح من تقديره السابق أكثر ومن الفرق الجديد أقل، فيتوسّط الضجيجَ.',
            'ومن أين جاء؟ هو المعادلة التفاضلية $T_f\\,\\dfrac{d\\hat v}{dt} + \\hat v = \\dfrac{dy_m}{dt}$ مكتوبةً بفروق العيّنات: ضع $\\dfrac{d\\hat v}{dt} \\approx \\dfrac{\\hat v[k] - \\hat v[k-1]}{h}$ و$\\dfrac{dy_m}{dt} \\approx \\dfrac{y_m[k] - y_m[k-1]}{h}$، ثم احسب $\\hat v[k]$. وهي طريقة الفرق الخلفي (backward difference) التي يذكر الكتاب أنها أشيع الطرق. والمرشِّح من الرتبة الأولى، وتردد قطعه $1/(2\\pi T_f)$ Hz، وهو التردد الذي يأخذ المرشِّح عنده في إضعاف ما يمرّ به: ما كان أبطأ منه مرّ، وما كان أسرع منه ضعف.',
            'ويربط الكتاب المرشِّح بزمن التفاضل: $T_f = T_d/N$، حيث $T_d = K_d/K_p$ و$N$ بين 8 و20 في العادة. ومعناه أن كسب الحد التفاضلي للضجيج السريع لا يزيد على $K_p N$. ففي هذه الطيرة مع $K_d = 2$: $T_d = 2/4 = 0.5\\,\\mathrm{s}$، و$N$ من 8 إلى 20 يعطي $T_f$ من $0.025$ إلى $0.0625\\,\\mathrm{s}$.',
            'وكلما طال $T_f$ ذهب من الضجيج أكثر، وتأخر تقدير السرعة، فيكبح $D$ متأخرًا. فإن أفرطتَ فيه رجع التجاوز.',
          ],
        },
        beats: [
          fly({
            say: 'عاد المطر ($\\sigma = 2\\,\\mathrm{cm}$)، ويقفز الضوء من 1 m إلى 2 m عند 3 s. يريد فنيّ المحرك محركًا هادئًا، والقارورة لا تحتمل ركلة، والقوس عند 2.2 m والموعد باقيان.',
            objective: 'قبل القفزة: الانحراف المعياري للأمر $\\le 1\\,\\mathrm{N}$ · عند القفزة: لا طلب فوق 20 N · القمة دون 2.2 m · الثبات في حدود ±10 cm ثانيةً قبل 6 s.',
            setup: () => ({ cfg: rainCfg(), scene: scene({ time: 'storm', yMin: 0, yMax: 2.6, arches: [{ t0: 3, t1: 7, y: 2.2 }], deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 1, max: 3, step: 0.25 }, { id: 'Tf', min: 0, max: 0.2, step: 0.01 }], choices: ['dSource'], showMeasured: true }),
            check: (run) => quietCheck(run), coach: () => ({ r0: 1, r1: 2, band: 0.1 }), record: 'control', compare: { r0: 1, r1: 2 },
          }),
        ],
      },
      {
        id: 'c6-transfer', title: 'مطرٌ أغزر',
        vars: (rng) => ({ sigma: Math.round((0.01 + rng.next() * 0.02) * 1000) / 1000, kd: [1.5, 2, 2.5][rng.int(0, 2)] }),
        explain: { show: (c, s) => `انحراف الضجيج المعياري $\\sigma$: ${fmtN(c.vars.sigma * 100, 1)} cm.`, derive: ['بلا مرشِّح $\\hat v = \\Delta y_m/h$. وعيّنات الضجيج مستقلة، فانحراف $\\Delta y_m$ المعياري $\\sigma\\sqrt2$، وانحراف $D$:', '$$\\sigma_D \\approx \\frac{K_d\\,\\sigma\\sqrt2}{h}$$', 'حيث $K_d$ بـ N·s/m، و$\\sigma$ بالمتر، و$h$ بالثانية، فالحاصل بالنيوتن. ويضيف الحد التناسبي قليلًا (نحو $K_p\\sigma$).'] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `حالة جديدة: مطرٌ آخر، $\\sigma = ${(ctx.vars.sigma * 100).toFixed(1)}\\,\\mathrm{cm}$. بلا مرشِّح ($T_f = 0$)، والتفاضل على القياس، و$K_d = ${ctx.vars.kd}\\,\\mathrm{N\\cdot s/m}$، و$K_p = 4$، و$h = 0.01\\,\\mathrm{s}$، والعوسق يحوم.`,
            question: 'تنبّأ بالانحراف المعياري لأمر المحرك في أثناء التحويم.',
            value: (ctx) => M.stdIn(flyNow(drone({ ctrl: { Kp: 4, Kd: ctx.vars.kd, Tf: 0, dSource: 'measurement' }, target: { r0: 2 }, init: { y: 2 }, duration: 4, sensor: { noise: ctx.vars.sigma }, seed: 11 })).log, 'u', 0.5, 4),
            tol: { rel: 0.15 }, unit: 'N', tolText: 'يُقابَل جوابك بطيرةٍ طولها 3.5 s، وحدّ السماح ±15 %.',
            hints: (ctx) => ['في كل قراءة ضجيجٌ انحرافه $\\sigma$، وفرق قراءتين انحرافه $\\sigma\\sqrt2$.', `$\\sigma_D \\approx K_d\\,\\sigma\\sqrt2/h = ${ctx.vars.kd} \\times ${ctx.vars.sigma} \\times 1.414 / 0.01$`],
            solution: (ctx, v) => `$K_d\\,\\sigma\\sqrt2/h = ${(ctx.vars.kd * ctx.vars.sigma * Math.SQRT2 / 0.01).toFixed(2)}\\,\\mathrm{N}$، وقاست الطيرة ${v.toFixed(2)} N (يضيف الحد التناسبي وحركة العوسق قليلًا).`,
          }),
        ],
      },
    ],
  },

  {
    id: 'ch7', num: 7, title: 'المرحِّل المتأخر', place: 'برج المرحِّل', skill: 'تأخر المحرك، وتأخر النقل، ودور العيّنة، ودقة الحساس؛ وتحديثٌ رقمي واحد للمتحكم PID بيدك؛ وإصلاح $h$ المنسي.',
    missions: [
      {
        id: 'c7-four', title: 'أربعة أسباب للإبطاء',
        explain: {
          show: (c, s) => `الدفع الواصل ${fmtN(s.F, 2)} N، والأمر ${fmtN(s.u, 2)} N: يتأخر المحرك عن الأمر ${fmtN(s.u - s.F, 2)} N.`,
          derive: [
            'لوصف التأخر نحتاج إلى **الطور (phase)**: إذا تأرجحت إشارةٌ تأرجحًا جيبيًّا دوره $T$ (s)، أي $\\sin(\\omega t)$ بالتردد الزاوي $\\omega = 2\\pi/T$ (rad/s)، فتأخيرها $\\theta$ ثانيةً يزيحها جزءًا $\\theta/T$ من الدورة، أي $360^\\circ\\,\\theta/T$، أو $\\omega\\theta$ راديانًا. وهذا **تأخر الطور (phase lag)**.',
            '**تأخر المحرك** $\\tau$: يقترب الدفع من الأمر اقترابًا أُسّيًّا، $\\tau\\,\\dfrac{dF}{dt} + F = u$، حيث $F$ الدفع الواصل (N) و$\\tau$ الثابت الزمني (s). فيزيد تأخر طوره كلما سرع التأرجح، ولا يتعدى $90^\\circ$ مهما سرع.',
            '**تأخر النقل** $\\theta$ (transport delay)، وهو الزمن الميت في الكتاب: يصل الأمر بعد $\\theta$ ثانيةً لا يتغير منه شيء، $F(t) = u(t - \\theta)$. فتأخر طوره $\\omega\\theta$ يكبر بلا حد كلما سرع التأرجح.',
            '**دور العيّنة** $h$ (sampling period): يحسب المتحكم أمره كل $h$ ثانية ويُمسكه ثابتًا بين الحسابين، فيصير الأمر درجاتٍ. وهذا الإمساك يعمل في المتوسط عمل تأخرٍ قدره $h/2$.',
            'وللعيّنات آفةٌ أخرى يذكرها الكتاب ولا تظهر في هذه الطيرة: الإشارة التي تتذبذب أسرع من نصف تردد العيّنات $1/(2h)$ تبدو في العيّنات تذبذبًا بطيئًا كاذبًا، ويسمى ذلك **التشوّه بالتداخل (aliasing)**. ولذلك يوضع قبل أخذ العيّنات مرشِّحٌ يزيل ما فوق ذلك التردد.',
            '**دقة الحساس** $q$ (resolution): تتحرك القراءة درجاتٍ قدر كل منها $q$ (m)، فلا يرى المتحكم حركةً أصغر منها، فيظل يحوم حول الهدف ولا يستقر.',
          ],
        },
        beats: [
          explore({
            say: 'هذا الضبط ($K_p = 12$، $K_d = 3$) يثبت عند 2 m ثباتًا حازمًا. ويعرض عليك مهندس المرحِّل أربعة أسباب تجعل المنظومة الحقيقية أبطأ من المثالية. جرّب كل واحد منها وحده.',
            objective: 'غيّر إعدادًا واحدًا في كل طيرة: تأخر المحرك، أو تأخر المرحِّل، أو دور العيّنة، أو دقة الحساس.',
            base: relayBase, scene: scene({ time: 'day', yMax: 3.4 }),
            knobs: [
              { name: 'تأخر المحرك', path: 'params.tau', param: { id: 'tau', min: 0.08, max: 0.4, step: 0.02 }, test: 0.3 },
              { name: 'تأخر المرحِّل', path: 'actuator.delay', param: { id: 'delay', min: 0, max: 0.2, step: 0.01 }, test: 0.12 },
              { name: 'دور العيّنة', path: 'ctrl.h', param: { id: 'h', min: 0.01, max: 0.15, step: 0.01 }, test: 0.12 },
              { name: 'دقة الحساس', path: 'sensor.res', param: { id: 'res', min: 0, max: 0.2, step: 0.01 }, test: 0.15 },
            ],
            classify: (run) => {
              const o = M.oscillation(run.log, 2, { t0: 1, minAmp: 0.02 }); const tail = M.stdIn(run.log, 'y', 6, 8); const os = M.overshoot(run.log, 0, 2); const fe = M.finalError(run.log, 1);
              const amp = (M.peak(run.log, { t0: 5 }).y - M.trough(run.log, { t0: 5 }).y) / 2;
              const text = o.sustained ? `يتأرجح بلا انقطاع ±${(amp * 100).toFixed(0)} cm، ودوره ${o.period.toFixed(2)} s`
                : o.ratio !== null ? `يرنّ: كل تأرجح نحو ${(o.ratio * 100).toFixed(0)} % مما قبله، والدور ${o.period.toFixed(2)} s`
                : tail > 0.004 ? `لا يسكن: يحوم ±${(tail * 100).toFixed(1)} cm حول الضوء`
                : Math.abs(fe) > 0.01 ? `يتجاوز ${os.toFixed(0)} %، ثم يستقر ${(Math.abs(fe) * 100).toFixed(1)} cm ${fe > 0 ? 'تحت' : 'فوق'} الضوء`
                : `يتجاوز ${os.toFixed(0)} %، ثم يستقر`;
              return { peak: M.peak(run.log).y, text };
            },
            after: 'كلٌّ منها يؤخر استجابة الحلقة. وأخطرها تأخر النقل، لأن تأخر طوره يكبر بلا حد كلما سرع التأرجح. ودقة الحساس من بابٍ آخر: تخفي الأخطاء الصغيرة، فتظل الحلقة تحوم حول الهدف.',
          }),
        ],
      },
      {
        id: 'c7-hand', title: 'تحديثٌ واحد بيدك',
        explain: {
          show: (c, s) => `الأمر قبل الحد: $u_{raw} = u_0 + P + I + D = ${tx(s.hover, 2)} + ${tx(s.P)} + ${tx(s.I)} + ${tx(s.D)} = ${tx(s.uRaw)}\\,\\mathrm{N}$`,
          derive: [
            'هذا البرنامج يجري في كل عيّنة، سطرًا بعد سطر:',
            '$$\\begin{aligned} e &= r - y_m \\\\ P &= K_p\\,e \\\\ \\hat v &= \\frac{T_f\\,\\hat v_{prev} + y_m - y_{m,prev}}{T_f + h} \\\\ D &= -K_d\\,\\hat v \\\\ u_{raw} &= u_0 + P + I + D \\\\ u &= \\min\\big(u_{\\max},\\ \\max(u_{\\min},\\ u_{raw})\\big) \\\\ I &\\leftarrow I + h\\,K_i\\,e \\end{aligned}$$',
            'الرموز: $r$ المرجع (m)، و$y_m$ القياس و$y_{m,prev}$ القياس في العيّنة السابقة (m)، و$e$ الخطأ (m)، و$\\hat v$ السرعة المقدَّرة و$\\hat v_{prev}$ سابقتها (m/s)، و$u_0$ دفع التحويم الذي يحمل وزن العوسق (N)، و$P$ و$I$ و$D$ الحدود الثلاثة (N)، و$u_{raw}$ الأمر قبل الحد و$u$ بعده (N)، و$u_{\\min}$ و$u_{\\max}$ حدّا المحرك. والسهم $\\leftarrow$ معناه: ضع في $I$ قيمته القديمة مضافًا إليها الزيادة.',
            'وانتبه إلى الترتيب: $I$ المستعمل الآن هو المخزون في العيّنة السابقة، وتحديثه للعيّنة التالية يجري بعد حساب $u$. وهكذا يوصي الكتاب: أخرِج الأمر أولًا ثم حدّث الحالة، ليقصر الزمن بين قراءة القياس وإخراج الأمر.',
          ],
        },
        vars: (rng) => ({ t: Math.round((0.3 + rng.next() * 0.6) * 100) / 100 }),
        beats: [
          numeric({
            say: (ctx) => 'يسجّل المرحِّل كل عيّنة. احسب بيدك تحديثًا واحدًا للمتحكم من القيم المسجلة، ثم تقابله المحاكاة بما طار حقًّا.',
            prepare: (ctx, api) => {
              const cfg = drone({ ctrl: { Kp: 6, Ki: 1.5, Kd: 2.5, Tf: 0.05, h: 0.02 }, target: { r0: 2 }, duration: 3 });
              const run = flyNow(cfg); const i = Math.round(ctx.vars.t / 0.02); ctx.store.hand = { s: run.log[i], p: run.log[i - 1], cfg };
              if (api.fv?.setup) { api.fv.setup({ cfg, scene: scene(), panels: ['height', 'terms', 'thrust'] }); api.fv.session.completeNow?.(); api.fv.session.scrub(i); }
            },
            question: (ctx) => { const { s, p } = ctx.store.hand; return `عند $t = ${s.t.toFixed(2)}\\,\\mathrm{s}$: المرجع $r = 2.000\\,\\mathrm{m}$، والقياس $y_m = ${s.ym.toFixed(4)}\\,\\mathrm{m}$، والقياس السابق $y_{m,prev} = ${p.ym.toFixed(4)}\\,\\mathrm{m}$، والسرعة المقدَّرة السابقة $\\hat v_{prev} = ${p.vhat.toFixed(4)}\\,\\mathrm{m/s}$، والتكامل المخزون $I = ${s.I.toFixed(4)}\\,\\mathrm{N}$. والإعدادات: $K_p = 6$، $K_i = 1.5$، $K_d = 2.5$، $T_f = 0.05\\,\\mathrm{s}$، $h = 0.02\\,\\mathrm{s}$، ودفع التحويم $u_0 = 9.81\\,\\mathrm{N}$، وحدّا المحرك 0 و20 N. ما الدفع $u$ الذي يأمر به المتحكم؟`; },
            value: (ctx) => ctx.store.hand.s.u, tol: { abs: 0.05 }, unit: 'N', digits: 3,
            hints: (ctx) => { const { s, p } = ctx.store.hand; return [`$e = 2 - ${tx(s.ym, 4)} = ${s.e.toFixed(4)}\\,\\mathrm{m}$، و$P = 6 \\times e = ${s.P.toFixed(3)}\\,\\mathrm{N}$.`, `$\\hat v = \\dfrac{0.05 \\times ${tx(p.vhat, 4)} + ${tx(s.ym, 4)} - ${tx(p.ym, 4)}}{0.07} = ${s.vhat.toFixed(4)}\\,\\mathrm{m/s}$، و$D = -2.5\\,\\hat v = ${s.D.toFixed(3)}\\,\\mathrm{N}$.`]; },
            solution: (ctx) => { const { s } = ctx.store.hand; return `$u_{raw} = 9.81 + ${tx(s.P)} + ${tx(s.I)} + ${tx(s.D)} = ${s.uRaw.toFixed(3)}\\,\\mathrm{N}$، ثم $u = ${s.u.toFixed(3)}\\,\\mathrm{N}$${s.sat ? ' (قصّه حد المحرك)' : ''}.`; },
            after: (ctx) => `سجل الطيرة يقول $u = ${ctx.store.hand.s.u.toFixed(4)}\\,\\mathrm{N}$. وفي العيّنة التالية يصير $I = ${(ctx.store.hand.s.I + 0.02 * 1.5 * ctx.store.hand.s.e).toFixed(4)}\\,\\mathrm{N}$.`,
          }),
        ],
      },
      {
        id: 'c7-delay', title: 'ضبطٌ مستقر يأخذ في التأرجح',
        explain: {
          show: (c, s) => `تأخر المرحِّل ${fmtN(c.lastRun?.cfg?.actuator?.delay ?? 0, 2)} s.`,
          derive: [
            'التأخر $\\theta$ يزيد تأخر الطور بمقدار $\\omega\\theta$ عند التردد $\\omega$، ولا يغيّر حجم الإشارة. والحلقة المغلقة تتأرجح بلا انقطاع إذا رجع إليها التصحيح عند ترددٍ ما متأخرًا نصف دورة ($180^\\circ$) بكسبٍ لا يقل عن واحد، فيدفع مع الحركة لا ضدها.',
            '**هامش الطور (phase margin)** $\\varphi_m$: ما ينقص الحلقةَ من تأخر الطور لتبلغ تلك الحال، مقيسًا عند التردد الذي يكون فيه كسب الحلقة واحدًا، ويسمى تردد العبور $\\omega_c$ (rad/s). فإذا زاد التأخر على $\\varphi_m/\\omega_c$ ($\\varphi_m$ بالراديان) فقدت الحلقة استقرارها.',
            'وخفض الكسوب يخفض $\\omega_c$، فيقل تأخر الطور الذي يضيفه $\\theta$ عنده، فيرجع إلى الحلقة هامشٌ. ولذلك يشفي تليينُ الضبط التأرجحَ الذي سببه التأخر. وستقيس هامش الطور بنفسك في الباب الرابع.',
          ],
        },
        beats: [
          predict({
            id: 'delay-swing', askBefore: true,
            say: 'الضبط الحازم ($K_p = 12$، $K_d = 3$) مرةً أخرى، والمرحِّل الجديد يضيف تأخرًا قدره 0.15 s بين الطيار الآلي والمحركات.',
            setup: () => ({ cfg: { ...relayBase(), actuator: { delay: 0.15 } }, scene: scene({ yMax: 3.6 }) }),
            question: 'ماذا يفعل التأخر؟',
            options: [{ id: 'same', text: 'لا أثر يُرى، فما هو إلا 0.15 s' }, { id: 'ring', text: 'تجاوزٌ أكبر، ثم يستقر' }, { id: 'osc', text: 'يتأرجح ولا يكفّ' }],
            outcome: (run) => { const o = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); return o.sustained ? 'osc' : M.peak(run.log).y > 2.35 ? 'ring' : 'same'; },
            reveal: (ctx, run) => { const o = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); return `القمة ${M.peak(run.log).y.toFixed(2)} m${o.period ? `، ويتأرجح بدورٍ قدره ${o.period.toFixed(2)} s (نسبة كل قمة إلى سابقتها ${o.ratio.toFixed(2)})` : ''}. وبلا تأخر بلغت قمة الضبط نفسه ${M.peak(flyNow(relayBase()).log).y.toFixed(2)} m.`; },
          }),
          choice({
            question: 'لماذا يقلب التأخرُ الضبطَ المستقرَّ متأرجحًا؟',
            options: [{ id: 'late', text: 'يصل التصحيح متأخرًا، فيدفع مع الحركة لا ضدها عند تردد التأرجح' }, { id: 'weaker', text: 'التأخر يُضعف المحرك' }, { id: 'noise', text: 'التأخر يضيف ضجيجًا' }],
            answer: 'late',
            feedback: (ctx, id) => { if (id !== 'late') return 'انظر في منحنى الدفع: الدفع الواصل بالحجم نفسه، وإنما يصل متأخرًا.'; const o = ctx.lastRun ? M.oscillation(ctx.lastRun.log, 2, { t0: 2, minAmp: 0.03 }) : null; const T = o?.period || 1.5; return `أصبت. دور التأرجح نحو ${T.toFixed(2)} s، والتأخر 0.15 s جزءٌ منه قدره $0.15/${T.toFixed(2)}$، أي $360^\\circ \\times 0.15/${T.toFixed(2)} \\approx ${(360 * 0.15 / T).toFixed(0)}^\\circ$ من تأخر الطور الزائد، عند التردد نفسه الذي كان الهامش فيه ضيقًا.`; },
          }),
          fly({
            say: 'أعِد الضبط للمرحِّل المتأخر. يبقى تأخرٌ قدره 0.10 s. ابحث عن كسوب تستقر بها الحلقة من جديد.',
            objective: 'تأخر المرحِّل 0.10 s · القمة دون 2.35 m · الثبات عند $2 \\pm 0.1\\,\\mathrm{m}$ ثانيةً قبل 4 s.',
            setup: () => ({ cfg: { ...relayBase(), actuator: { delay: 0.1 } }, scene: scene({ yMax: 3.4, arches: [{ t0: 0.5, t1: 8, y: 2.35 }], deadline: 4 }), params: [{ id: 'Kp', min: 2, max: 16, step: 1 }, { id: 'Kd', min: 0, max: 6, step: 0.5 }] }),
            check: (run) => { const pk = M.peak(run.log).y; const hd = M.hold(run.log, 2, 0.1, 1, 4); const ok = pk < 2.35 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? `القمة ${pk.toFixed(3)} m، والثبات من ${hd.start.toFixed(2)} s، والتأخر باقٍ.` : pk >= 2.35 ? `بلغت القمة ${pk.toFixed(2)} m فاصطدم بالقوس.` : 'لم يثبت ثانيةً قبل 4 s.', marks: hd.ok ? [{ t: hd.start, label: 'الثبات', kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 2, band: 0.1, ceiling: { y: 2.35, t0: 0.5 } }), record: 'control', compare: { r1: 2 },
          }),
        ],
      },
      {
        id: 'c7-repair', title: 'أصلِح برنامج المرحِّل',
        explain: {
          show: (c, s) => `في التكامل ${sgnN(s.I, 2)} N.`,
          derive: [
            'التحديث الصحيح للتكامل: $I \\leftarrow I + h\\,K_i\\,e$. فالتكامل $\\int K_i\\,e\\,dt$ مساحةٌ تحت منحنى $K_i e$، وكل عيّنة تضيف شريطًا عرضه $h$ (s) وارتفاعه $K_i e$ (N/s)، فمساحته $h\\,K_i\\,e$ (N). وهذه طريقة الفرق الأمامي (forward difference) في الكتاب.',
            'فإذا سقط $h$ زاد $I$ في كل عيّنة $K_i e$، أي أسرع من الصواب $1/h$ مرة، وصار $K_i$ الفعلي مرهونًا بسرعة التحديث. ويختفي هذا الخطأ ما دامت الكسوب مضبوطةً على $h$ واحد، ويظهر إذا تغيّر $h$.',
            'وهذا الفحص يصلح لكل متحكم رقمي: غيّر $h$، فإن كان التنفيذ صحيحًا لم يكد سلوكه يتغير.',
          ],
        },
        vars: (rng) => ({ hT: [0.005, 0.02, 0.04][rng.int(0, 2)] }),
        beats: [
          predict({
            id: 'noh', askBefore: true,
            say: 'برنامج المرحِّل يثبّت العوسق عند 2 m في وجه تيارٍ هابط قدره 2 N. ضُبط على منضدة الاختبار بـ $h = 0.01\\,\\mathrm{s}$ (وأُدخل فيه $K_i = 0.02$). والمعالج الجديد أسرع أربع مرات: $h = 0.0025\\,\\mathrm{s}$. البرنامج نفسه والأرقام نفسها.',
            setup: () => ({ cfg: bugCfg(0.0025), scene: scene({ yMax: 3.6 }) }),
            question: 'ماذا يتغير إذا أسرع المتحكم؟',
            options: [{ id: 'same', text: 'لا شيء: الكسوب نفسها والطيرة نفسها' }, { id: 'better', text: 'يتحسن قليلًا، فالعيّنات الأسرع خيرٌ دائمًا' }, { id: 'worse', text: 'يسوء كثيرًا: تجاوزٌ كبير' }],
            outcome: (run) => { const pk = M.peak(run.log).y; const base = M.peak(flyNow(bugCfg(0.01)).log).y; return pk > base + 0.3 ? 'worse' : pk < base - 0.05 ? 'better' : 'same'; },
            reveal: (ctx, run) => `القمة ${M.peak(run.log).y.toFixed(2)} m عند $h = 0.0025\\,\\mathrm{s}$، و${M.peak(flyNow(bugCfg(0.01)).log).y.toFixed(2)} m عند $h = 0.01\\,\\mathrm{s}$. والمتحكم الصحيح لا يكاد يحس بالتغيير (${M.peak(flyNow(bugCfg(0.01, { bug: null, Ki: 2 })).log).y.toFixed(2)} m و${M.peak(flyNow(bugCfg(0.0025, { bug: null, Ki: 2 })).log).y.toFixed(2)} m). ففي البرنامج شيءٌ مرهون بـ $h$.`,
          }),
          choice({
            question: 'هذا التحديث كما شُحن. أيُّ سطرٍ فيه الخطأ؟',
            options: [
              { id: 'e', text: '$e = r - y_m$' }, { id: 'p', text: '$P = K_p\\,e$' },
              { id: 'd', text: '$\\hat v = \\dfrac{T_f\\,\\hat v + y_m - y_{m,prev}}{T_f + h},\\quad D = -K_d\\,\\hat v$' },
              { id: 'i', text: '$I = I + K_i\\,e$' },
            ],
            answer: 'i',
            feedback: (ctx, id) => (id === 'i' ? 'أصبت: على التكامل أن يضيف مساحة شريط عيّنة واحدة، $h\\,K_i\\,e$. وبلا $h$ يكبر $I$ أسرع من الصواب $1/h$ مرة: 400 مرة عند $h = 0.0025\\,\\mathrm{s}$، و100 مرة على المنضدة.' : id === 'd' ? 'التفاضل يقسم على $(T_f + h)$، فقد حسب حساب دور العيّنة.' : 'ليس في هذا السطر زمن، ولا يحتاج إليه.'),
          }),
          numeric({
            question: 'مع هذا الخطأ، وعند $h = 0.0025\\,\\mathrm{s}$، يعمل $K_i = 0.02$ المكتوب في البرنامج عملَ أيِّ $K_i$ فيزيائي؟',
            value: () => 0.02 / 0.0025, tol: { rel: 0.02 }, unit: 'N/(m·s)',
            hints: () => ['في البرنامج المعيب: $\\Delta I = K_i^{code}\\,e$ في كل عيّنة. وفي الصحيح: $\\Delta I = h\\,K_i^{phys}\\,e$. ساوِ بينهما.'],
            solution: () => '$K_i^{phys} = K_i^{code}/h = 0.02/0.0025 = 8\\,\\mathrm{N/(m\\cdot s)}$. وكان على المنضدة ($h = 0.01\\,\\mathrm{s}$) يساوي 2.',
          }),
          fly({
            say: 'أُصلح السطر: $I \\leftarrow I + h\\,K_i\\,e$. فصار لـ $K_i$ وحدةٌ فيزيائية، N/(m·s). اختره للمعالج السريع.',
            objective: 'البرنامج المصلَح، $h = 0.0025\\,\\mathrm{s}$ · القمة دون 2.3 m · الثبات عند $2 \\pm 0.05\\,\\mathrm{m}$ ثانيتين قبل 8 s.',
            setup: () => ({ cfg: bugCfg(0.0025, { bug: null, Ki: 0.02 }), scene: scene({ band: { half: 0.05 }, yMax: 3, arches: [{ t0: 0.5, t1: 10, y: 2.3 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 10, step: 0.25 }], areaShade: true }),
            check: (run) => { const pk = M.peak(run.log).y; const hd = hold2(run); const ok = pk < 2.3 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? `ثبت من ${hd.start.toFixed(2)} s، واستقر $I$ عند ${run.log.at(-1).I.toFixed(2)} N، وهو ما يقابل التيار الهابط (2 N).` : pk >= 2.3 ? `القمة ${pk.toFixed(2)} m.` : `الخطأ في النافذة الأخيرة ${M.finalError(run.log, 1).toFixed(3)} m: ذاكرة التكامل أضعف من أن تُلغي التيار الهابط في الوقت.`, marks: hd.ok ? [{ t: hd.start, label: 'الثبات', kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 2, band: 0.05 }), record: 'control',
          }),
          numeric({
            record: 'transfer',
            say: (ctx) => `حالة جديدة: مرحِّلٌ آخر ما زال يشغّل البرنامج المعيب، و$K_i$ فيه 0.02، وهو يعمل عند $h = ${ctx.vars.hT}\\,\\mathrm{s}$.`,
            question: (ctx) => `ما $K_i$ الفيزيائي الذي يطبّقه ذلك المرحِّل عند $h = ${ctx.vars.hT}\\,\\mathrm{s}$؟`,
            value: (ctx) => 0.02 / ctx.vars.hT, tol: { rel: 0.03 }, unit: 'N/(m·s)',
            hints: () => ['$K_i^{phys} = K_i^{code}/h$.'],
            solution: (ctx, v) => `$0.02 / ${ctx.vars.hT} = ${v.toFixed(2)}\\,\\mathrm{N/(m\\cdot s)}$.`,
            after: (ctx) => { const r = flyNow(bugCfg(ctx.vars.hT)); return `طيرته: القمة ${M.peak(r.log).y.toFixed(2)} m، والخطأ في النافذة الأخيرة ${M.finalError(r.log, 1).toFixed(3)} m، فذاكرة التكامل فيه ${0.02 / ctx.vars.hT > 2 ? 'أكثر' : 'أقل'} مما كانت على المنضدة.`; },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch8', num: 8, title: 'حمولةٌ في موعدها', place: 'شرفة السوق', skill: 'التغذية الأمامية من حمولة معلومة وحدودها، ومنحدر المرجع، ووزن المرجع في الحد التناسبي.',
    missions: [
      {
        id: 'c8-pickup', title: 'طردٌ في موعده',
        explain: {
          show: (c, s) => `التغذية الأمامية ${fmtN(s.ff, 2)} N، والتكامل ${sgnN(s.I, 2)} N، والحمولة ${fmtN(s.payload, 2)} kg.`,
          derive: [
            '**التغذية الأمامية (feedforward)** $u_{ff}$: تضيف إلى الأمر القوة التي تعرفها مقدّمًا، في اللحظة التي تعرفها. وهي هنا وزن الطرد $u_{ff} = m_p\\,g$، حيث $m_p$ كتلة الطرد (kg) و$g = 9.81\\,\\mathrm{m/s^2}$، تُضاف عند الالتقاط.',
            'ثم لا يبقى على التغذية الراجعة ($P$ و$I$ و$D$) إلا تصحيح ما أخطأ فيه التقدير. فإن صح التقدير بقي $I$ قريبًا من الصفر.',
            'والفرق بينهما في الكتاب: التغذية الراجعة لا تعمل حتى يظهر خطأ، وتقلّل أثر الاضطراب **بالقسمة على عددٍ كبير** (كسب الحلقة)، فلا تبالي كثيرًا بخطأ النموذج. والتغذية الأمامية تعمل قبل ظهور الخطأ، وتقلّله **بطرح مقدارين متساويين**، فإن أخطأ التقدير 20 % بقي 20 % من الاضطراب. وهي خارج الحلقة، فلا تُفقدها استقرارها. ولذلك يُجمع بينهما.',
            'ويُفصل دفع التحويم $u_0$ (وزن العوسق فارغًا) عن تغذية الحمولة الأمامية، فلا يُفسد تقديرٌ خاطئ للحمولة ضبطَ التحويم.',
          ],
        },
        beats: [
          fly({
            say: 'عند 2 s يلتقط العوسق طردًا كتلته 0.40 kg من شرفة السوق، وموعده معلوم. التغذية الراجعة وحدها تتركه يهبط، فأضِف عند الالتقاط خطوةً من التغذية الأمامية.',
            objective: 'ابقَ في حدود $2 \\pm 0.1\\,\\mathrm{m}$ طوال الالتقاط (كسوب التغذية الراجعة ثابتة).',
            setup: () => ({ cfg: pickupCfg(), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 10, y: 1.9 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'ff', min: 0, max: 6, step: 0.1, label: 'التغذية الأمامية عند الالتقاط' }], panels: ['height', 'terms', 'thrust'], mutate: pickupMutate }),
            check: (run) => { const lo = M.trough(run.log, { t0: 2 }).y, hi = M.peak(run.log, { t0: 2 }).y; const ok = lo > 1.9 && hi < 2.1; return { ok, msg: ok ? `بقي بعد الالتقاط بين ${lo.toFixed(3)} و${hi.toFixed(3)} m. وانتهى $I$ عند ${run.log.at(-1).I.toFixed(2)} N، فلم يبقَ على التغذية الراجعة إلا قليل.` : lo <= 1.9 ? `هبط إلى ${lo.toFixed(3)} m، واضطر $I$ أن يبني ${run.log.at(-1).I.toFixed(2)} N بعد وقوع الأمر.` : `ارتفع إلى ${hi.toFixed(3)} m: التغذية الأمامية أكبر من وزن الطرد.` }; },
            coach: () => ({ r1: 2, band: 0.1 }), record: 'control',
          }),
          predict({
            id: 'ff-wrong', askBefore: true,
            say: (ctx) => 'في اليوم التالي كتب كاتب السوق 0.40 kg مرةً أخرى، والطرد أثقل. والتغذية الأمامية ما زالت تضيف عند الالتقاط $0.40 \\times 9.81 = 3.92\\,\\mathrm{N}$.',
            setup: (ctx) => ({ cfg: withMutate(pickupCfg({ mp: ctx.vars.mpTrue, ff: 3.92, duration: 12 }), pickupMutate), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 12, y: 1.9 }] }), panels: ['height', 'terms'] }),
            question: 'ماذا يجري بعد الالتقاط؟',
            options: [{ id: 'fine', text: 'لا شيء، فالتغذية الأمامية تكفيه' }, { id: 'recover', text: 'يهبط، ثم يرجعه التكامل $I$ ببطء' }, { id: 'stay', text: 'يهبط ويبقى منخفضًا أبدًا' }],
            outcome: (run) => { const lo = M.trough(run.log, { t0: 2 }).y; return lo > 1.95 ? 'fine' : Math.abs(M.finalError(run.log, 1)) < 0.06 ? 'recover' : 'stay'; },
            reveal: (ctx, run) => `كان الطرد الحقيقي ${ctx.vars.mpTrue.toFixed(2)} kg. هبط العوسق إلى ${M.trough(run.log, { t0: 2 }).y.toFixed(3)} m، ثم كبر $I$ حتى ${run.log.at(-1).I.toFixed(2)} N، وهو قريبٌ من القوة التي لم تُحسب: ${((ctx.vars.mpTrue - 0.4) * G).toFixed(2)} N. فالتغذية الأمامية لا تضيف إلا ما أخبرتَها به.`,
          }),
          choice({
            question: 'ما الذي لا تصححه التغذية الأمامية أبدًا؟',
            options: [{ id: 'unknown', text: 'كل ما لم تُخبَر به: أخطاء التقدير والأحمال غير المتوقعة' }, { id: 'known', text: 'وزن الطرد المعلوم' }, { id: 'fast', text: 'التغيرات السريعة' }],
            answer: 'unknown',
            feedback: (ctx, id) => (id === 'unknown' ? 'أصبت. هي تعمل على الخطة لا على القياس، ولا يرى ما جرى حقًّا إلا التغذية الراجعة، فلا بد منهما معًا.' : id === 'known' ? 'الوزن المعلوم هو أحسن ما تعالجه.' : 'بل هي تسبق الخطأ، فأنفع ما تكون في التغيّر السريع المعلوم، كالالتقاط هنا.'),
          }),
        ],
        vars: (rng) => ({ mpTrue: Math.round((0.5 + rng.next() * 0.1) * 100) / 100 }),
      },
      {
        id: 'c8-ramp', title: 'ترفَّق بالقارورة',
        explain: {
          show: (c, s) => `المرجع المُشكَّل ${fmtN(s.rEff, 3)} m، والمرجع الخام ${fmtN(s.r, 2)} m. التسارع ${sgnN(s.a, 2)} m/s².`,
          derive: [
            '**المنحدر (ramp)**، ويسميه الكتاب **محدِّد المعدل (rate limiter)**: لا يرى المتحكم المرجع الخام $r$، وإنما يرى مرجعًا مُشكَّلًا $r_{eff}$ يسير نحو $r$ بسرعةٍ لا تزيد على $\\dot r_{\\max}$ (m/s). وفي كل عيّنة:',
            '$$\\begin{aligned} r_{eff}[k] = r_{eff}[k-1] + \\operatorname{clamp}\\big(&r - r_{eff}[k-1], \\\\ &-\\dot r_{\\max} h,\\ \\dot r_{\\max} h\\big) \\end{aligned}$$',
            'والدالة $\\operatorname{clamp}(x, a, b)$ تقصر $x$ على المجال من $a$ إلى $b$. أي يقترب $r_{eff}$ من $r$ خطوةً لا تزيد على $\\dot r_{\\max} h$ (m)، و$h$ دور العيّنة (s). و$\\dot r_{\\max} = 0$ في هذه اللعبة معناه قفزةٌ بلا منحدر.',
            'واتّباع المنحدر لا يحتاج إلا إلى تسارعٍ يسير في أوله وآخره، والقفزة تطلب كل شيء دفعةً واحدة، فيتبعها التشبع أو التجاوز.',
            'والمنحدر لا يغيّر إلا مسار المرجع، فتُرَدّ الهبّة كما كانت تُرَدّ. وهذا مذهب الكتاب في **الدرجتين من الحرية (two degrees of freedom)**: اضبط التغذية الراجعة لردّ الاضطراب، ثم شكّل استجابة المرجع وحدها.',
          ],
        },
        beats: [
          fly({
            say: 'لقاحٌ رقيق يصعد من الأرض إلى 3 m، ولا يحتمل تسارعًا فوق $1.6\\,\\mathrm{m/s^2}$. الضبط صالحٌ للاضطرابات فلا تغيّره، وشكّل المرجع.',
            objective: 'أقصى تسارع $\\le 1.6\\,\\mathrm{m/s^2}$ · القمة دون 3.3 m · الثبات عند $3 \\pm 0.1\\,\\mathrm{m}$ ثانيةً قبل 6 s.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 6, Kd: 3, Ki: 0, ramp: 0 }, target: { r0: 3 }, duration: 8 }), scene: scene({ yMax: 3.8, arches: [{ t0: 0.5, t1: 8, y: 3.3 }], deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'ramp', min: 0, max: 3, step: 0.1 }], panels: ['height', 'thrust'] }),
            check: (run) => { const a = M.peakAccel(run.log); const pk = M.peak(run.log).y; const hd = M.hold(run.log, 3, 0.1, 1, 6); const ok = a <= 1.6 && pk < 3.3 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? `أقصى تسارع ${a.toFixed(2)} m/s²، والثبات من ${hd.start.toFixed(2)} s.` : a > 1.6 ? `أقصى تسارع ${a.toFixed(2)} m/s²، فانكسرت القارورة.` : pk >= 3.3 ? `القمة ${pk.toFixed(2)} m.` : 'بطيء: لم يثبت ثانيةً قبل 6 s.', marks: hd.ok ? [{ t: hd.start, label: 'الثبات', kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 3, band: 0.1 }), record: 'control', compare: { r1: 3 },
          }),
        ],
      },
      {
        id: 'c8-weight', title: 'وزن المرجع',
        explain: {
          show: (c, s) => `الحد التناسبي $P = K_p(b\\,r - y_m)$: ${sgnN(s.P, 2)} N.`,
          derive: [
            '**وزن المرجع (setpoint weighting)** $b$: عددٌ بين 0 و1 يحدد كم يرى الحد التناسبي من المرجع: $P = K_p(b\\,r - y_m)$، و$b = 1$ هو الخطأ الصريح $K_p\\,e$. أما التكامل فيبقى على الخطأ الحقيقي $e = r - y_m$، وإلا بقي خطأ دائم.',
            'في الهبّة يبقى $r$ ثابتًا، فيتغير $P$ بمقدار $-K_p\\,\\Delta y_m$ أيًّا كان $b$: ردّ الاضطراب لا يتأثر.',
            'وفي قفزة المرجع لا يقفز $P$ إلا $K_p\\,b\\,\\Delta r$، فتلين الدفعة الأولى ويصغر التجاوز الذي يسوقه $I$. وفي الكتاب: أصغر التجاوز عند $b = 0$، ويكبر بكبر $b$.',
            'و$b < 1$ يترك في السكون إزاحةً ثابتة في $P$ قدرها $-K_p(1 - b)\\,r$ يحملها $I$، فيبطؤ الاقتراب الأخير.',
          ],
        },
        beats: [
          predict({
            id: 'b-gust', askBefore: true,
            say: 'هذا الضبط ($K_p = 8$، $K_i = 3$، $K_d = 3$) يردّ الهبّات ردًّا حسنًا، ويتجاوز 20 % في قفزة المرجع. سنخفض وزن المرجع $b$ من 1.0 إلى 0.5. وتأتي هبّةٌ قدرها 4 N عند 12 s.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 3, bw: 0.5 }, target: { r0: 1, steps: [{ t: 1, r: 2 }] }, init: { y: 1 }, duration: 16, disturbances: [{ type: 'gust', t: 12, dur: 0.4, F: 4 }] }), scene: scene({ yMin: 0.4, yMax: 2.6 }), panels: ['height', 'terms'] }),
            question: 'كيف يغيّر الوزن الأخفض استجابة الهبّة؟',
            options: [{ id: 'same', text: 'لا يغيّرها' }, { id: 'worse', text: 'انخفاضٌ أكبر' }, { id: 'better', text: 'انخفاضٌ أصغر' }],
            outcome: (run) => {
              const base = run.cfg; const ng = JSON.parse(JSON.stringify(base)); ng.disturbances = [];
              const dip = (cfgB) => { const a = flyNow(cfgB).log, b = flyNow({ ...JSON.parse(JSON.stringify(cfgB)), disturbances: [] }).log; return Math.max(...a.map((p, i) => Math.abs(p.y - b[i].y))); };
              const d05 = dip(base), d1 = dip({ ...JSON.parse(JSON.stringify(base)), ctrl: { ...base.ctrl, bw: 1 } });
              return Math.abs(d05 - d1) < 0.002 ? 'same' : d05 > d1 ? 'worse' : 'better';
            },
            reveal: (ctx, run) => { const base = run.cfg; const dip = (c) => { const a = flyNow(c).log, b = flyNow({ ...c, disturbances: [] }).log; return Math.max(...a.map((p, i) => Math.abs(p.y - b[i].y))); }; return `أزاحت الهبّة العوسق عن مساره ${(dip(base) * 100).toFixed(2)} cm مع $b = 0.5$، و${(dip({ ...base, ctrl: { ...base.ctrl, bw: 1 } }) * 100).toFixed(2)} cm مع $b = 1$ (كلٌّ مقيسٌ على الطيرة نفسها بلا هبّة). والتجاوز في القفزة ${M.overshoot(run.log, 1, 2, 1).toFixed(1)} % مقابل ${M.overshoot(flyNow({ ...base, ctrl: { ...base.ctrl, bw: 1 } }).log, 1, 2, 1).toFixed(1)} %.`; },
          }),
          fly({
            say: 'دورك: ليّن استجابة المرجع بـ $b$. الكسوب باقية، فلا يتغير ردّ الهبّة.',
            objective: 'قفزة من 1 m إلى 2 m عند 1 s · التجاوز $\\le 8\\,\\%$ · الاستقرار في حدود ±10 cm قبل 6 s.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 3, bw: 1 }, target: { r0: 1, steps: [{ t: 1, r: 2 }] }, init: { y: 1 }, duration: 12 }), scene: scene({ yMin: 0.4, yMax: 2.6, deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'bw', min: 0, max: 1, step: 0.05 }] }),
            check: (run) => { const os = M.overshoot(run.log, 1, 2, 1); const st = M.settling(run.log, 2, 0.1, { t0: 1, window: 1 }); const ok = os <= 8 && st.settled && st.t <= 6; return { ok, msg: ok ? `التجاوز ${os.toFixed(1)} %، واستقر عند ${st.t.toFixed(2)} s.` : os > 8 ? `التجاوز ${os.toFixed(1)} %.` : `${st.settled ? `يستقر عند ${st.t.toFixed(2)} s` : 'لا يستقر'}، وهذا بطيء: $b$ الصغير جدًّا يُلقي العمل على $I$.` }; },
            coach: () => ({ r0: 1, r1: 2, band: 0.1 }), record: 'control', compare: { r0: 1, r1: 2 },
          }),
        ],
      },
      {
        id: 'c8-transfer', title: 'طردٌ آخر',
        vars: (rng) => ({ mp: Math.round((0.25 + rng.next() * 0.35) * 100) / 100 }),
        explain: { show: (c, s) => `الحمولة ${fmtN(s.payload, 2)} kg.`, derive: ['التغذية الأمامية لحمولة معلومة: $u_{ff} = m_p\\,g$، تُضاف في موعد الالتقاط. و$m_p$ بالكيلوغرام و$g = 9.81\\,\\mathrm{m/s^2}$، فالحاصل بالنيوتن.'] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `حالة جديدة: الطرد التالي ${ctx.vars.mp.toFixed(2)} kg، يُلتقط عند 2 s.`,
            question: 'ما التغذية الأمامية التي تضيفها عند الالتقاط؟',
            value: (ctx) => ctx.vars.mp * G, tol: { rel: 0.04 }, unit: 'N',
            hints: () => ['وزن الطرد $m_p\\,g$.'],
            solution: (ctx, v) => `$${ctx.vars.mp} \\times 9.81 = ${v.toFixed(2)}\\,\\mathrm{N}$.`,
          }),
          fly({
            say: 'طِر برقمك.',
            objective: 'ابقَ في حدود $2 \\pm 0.1\\,\\mathrm{m}$ طوال الالتقاط.',
            setup: (ctx) => ({ cfg: pickupCfg({ mp: ctx.vars.mp }), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 10, y: 1.9 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'ff', min: 0, max: 8, step: 0.1, label: 'التغذية الأمامية عند الالتقاط' }], mutate: pickupMutate }),
            check: (run) => { const lo = M.trough(run.log, { t0: 2 }).y, hi = M.peak(run.log, { t0: 2 }).y; const ok = lo > 1.9 && hi < 2.1; return { ok, msg: ok ? `بقي بعد الالتقاط بين ${lo.toFixed(3)} و${hi.toFixed(3)} m.` : lo <= 1.9 ? `هبط بعد الالتقاط إلى ${lo.toFixed(3)} m: التغذية الأمامية أقل من وزن الطرد.` : `ارتفع بعد الالتقاط إلى ${hi.toFixed(3)} m: التغذية الأمامية أكبر من وزن الطرد.` }; },
            coach: () => ({ r1: 2, band: 0.1 }),
          }),
        ],
      },
    ],
  },
];
void bridge; void cfgDiff;
