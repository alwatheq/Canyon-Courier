// Chapters 5–8: The long climb, Rain on the sensor, The delayed relay, The scheduled pickup.
// Practical engineering: saturation and windup, noise and derivative kick, delay and digital
// implementation, feedforward / ramps / setpoint weighting. Every check reads the flight log.

import { h, clear, fmt } from '../../ui/dom.js';
import { fly, predict, choice, numeric, segment, bridge, continueBtn } from '../../ui/beats.js';
import { drone, scene, M, flyNow, fmtN, sgnN } from './common.js';
import { cfgDiff } from '../../ui/beats.js';
import { getPath } from '../params.js';
import { L } from '../../i18n.js';

const G = 9.81;
// Arabic names of the choice options, for the live explanation text.
const AW_AR = { none: L('بلا حماية', 'no protection'), conditional: L('تكامل مشروط', 'conditional integration'), backcalc: L('حساب راجع', 'back-calculation') };
const DSRC_AR = { error: L('الخطأ', 'the error'), measurement: L('القياس', 'the measurement') };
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
      const ui = h('div.beat-explore', {}, h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, L('التغيير', 'change')), h('th', {}, L('القمة', 'peak')), h('th', {}, L('السلوك', 'behaviour')))), table), fb);
      api.ui(ui);
      const baseRun = flyNow(base);
      const off = fv.on('done', (run) => {
        clear(fb);
        const changed = spec.knobs.filter((k) => Math.abs((getPath(run.cfg, k.path) ?? 0) - (getPath(base, k.path) ?? 0)) > 1e-9);
        if (changed.length !== 1) {
          fb.append(h('p.bad', {}, changed.length ? L(`غيّرتَ عن الضبط الأصلي ${changed.length} إعدادات (${changed.map((k) => k.name).join('، ')}). أرجِعها كلها إلا واحدًا، ليكون للأثر سببٌ واحد.`, `You changed ${changed.length} settings from the baseline (${changed.map((k) => k.name).join(', ')}). Reset all but one, so the effect has a single cause.`) : L('لم تغيّر شيئًا عن الضبط الأصلي. حرّك إعدادًا واحدًا لا غير.', 'You changed nothing from the baseline. Move exactly one setting.')));
          return;
        }
        const k = changed[0];
        const res = spec.classify(run, baseRun);
        tried.set(k.name, res);
        clear(table);
        table.append(h('tr', {}, h('th', {}, L('الضبط الأصلي', 'baseline')), h('td', {}, fmt(M.peak(baseRun.log).y, 3)), h('td', {}, spec.classify(baseRun, baseRun).text)));
        for (const [name, r] of tried) table.append(h('tr', {}, h('th', {}, name), h('td', {}, fmt(r.peak, 3)), h('td', {}, r.text)));
        const left = spec.knobs.filter((kk) => !tried.has(kk.name)).map((kk) => kk.name);
        if (left.length) fb.append(h('p', {}, L(`سجّلتُ أثر «${k.name}» عند ${fmt(getPath(run.cfg, k.path), 3)}. أرجِعه إلى أصله، ثم جرّب وحده واحدًا مما بقي: ${left.join('، ')}.`, `Logged the effect of “${k.name}” at ${fmt(getPath(run.cfg, k.path), 3)}. Reset it, then try one of the rest on its own: ${left.join(', ')}.`)));
        else { fb.append(h('p.ok', {}, L('✓ جرّبتَ كل تغيير وحده.', '✓ You tried each change on its own.')), h('p', {}, spec.after), continueBtn(api)); api.record('control', true); }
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
      api.objective(L('اعرف السبب، ولا تُجرِ من التجارب إلا ما تحتاج إليه.', 'Find the cause, and run only the experiments you need.'));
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
      } }, L(`${ex.label} (الكلفة ${ex.cost})`, `${ex.label} (cost ${ex.cost})`)));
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
          fb.append(h('p.ok', {}, `✓ ${c.text}. ${cs.why(run)}`), h('p.small', {}, used.length <= 1 ? L(`التجارب: ${used.length ? used.length : 'لا شيء، قرأتَ السبب من المنحنى'} (الكلفة ${cost}). اقتصدتَ.`, `Experiments: ${used.length ? used.length : 'none, you read the cause from the trace'} (cost ${cost}). Efficient.`) : L(`التجارب: ${used.length} (الكلفة ${cost}). أما كانت تكفيك واحدةٌ منها؟`, `Experiments: ${used.length} (cost ${cost}). Would one of them alone not have been enough?`)), continueBtn(api));
        } else fb.append(h('p.bad', {}, L(`✗ الشواهد لا تؤيد «${c.text}». ${used.length ? 'انظر فيما أظهرته تجاربك.' : 'أجرِ تجربةً تختلف نتيجتها باختلاف السبب.'}`, `✗ The evidence does not support “${c.text}”. ${used.length ? 'Look at what your experiments showed.' : 'Run an experiment whose result differs with the cause.'}`)));
      } }, c.text));
      api.ui(h('div.beat-diagnose', {}, h('p.q', {}, L('التجارب', 'Experiments')), h('div.btn-grid', {}, exps), notes, h('p.q', {}, L('تشخيصك', 'Your diagnosis')), h('div.options', {}, causes), fb));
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
  const marks = hd.ok ? [{ t: hd.start, label: L('الثبات', 'hold'), kind: 'hold' }] : [];
  return { ok, holdOk: hd.ok, marks, msg: ok ? L(`القمة بعد نزول الهدف ${pk.toFixed(2)} m، وثبت العوسق عند ${r2.toFixed(1)} m من ${hd.start.toFixed(2)} s. وبلغ التكامل $I$ أقصاه ${Math.max(...run.log.map((p) => p.I)).toFixed(1)} N.`, `Peak after the target dropped: ${pk.toFixed(2)} m. Kestrel held ${r2.toFixed(1)} m from ${hd.start.toFixed(2)} s. The integral $I$ reached at most ${Math.max(...run.log.map((p) => p.I)).toFixed(1)} N.`) : pk >= ceil ? L(`بعد نزول الهدف ظل العوسق يصعد حتى ${pk.toFixed(2)} m، فاصطدم بالنتوء الصخري عند ${ceil.toFixed(1)} m. وكان التكامل $I$ قد خزن ${M.at(run.log, tDrop).I.toFixed(1)} N.`, `After the target dropped, Kestrel kept climbing to ${pk.toFixed(2)} m and struck the rock overhang at ${ceil.toFixed(1)} m. The integral $I$ had stored ${M.at(run.log, tDrop).I.toFixed(1)} N.`) : L(`لم يثبت ثانيتين في حدود 15 cm من ${r2.toFixed(1)} m قبل ${deadline} s.`, `It did not hold for 2 s within 15 cm of ${r2.toFixed(1)} m before ${deadline} s.`) };
}

// ---- chapter 6 data ----------------------------------------------------------------------------------
const rainCfg = (o = {}) => drone({ ctrl: { Kp: 4, Kd: 2, Ki: 0, Tf: 0, dSource: 'error', ...(o.ctrl || {}) }, target: { r0: 1, steps: [{ t: 3, r: o.r2 ?? 2 }] }, init: { y: 1 }, duration: 7, sensor: { noise: o.noise ?? 0.02 }, seed: o.seed ?? 5 });
function quietCheck(run, r2 = 2) {
  const sd = M.stdIn(run.log, 'u', 1, 2.9);
  const kick = Math.max(...run.log.filter((p) => p.t >= 3 && p.t < 3.15).map((p) => p.uRaw));
  const pk = M.peak(run.log, { t0: 3 }).y;
  const hd = M.hold(run.log, r2, 0.1, 1, 6, 3);
  const fails = [];
  if (sd > 1) fails.push(L(`ارتعش المحرك: الانحراف المعياري للأمر ${sd.toFixed(2)} N بين 1 و2.9 s، والحد 1.0 N`, `The motor chattered: the command’s standard deviation was ${sd.toFixed(2)} N between 1 and 2.9 s, and the limit is 1.0 N`));
  if (kick > 20) fails.push(L(`طلبت الركلة عند القفزة ${kick.toFixed(0)} N، وحد المحرك 20 N`, `The kick at the step asked for ${kick.toFixed(0)} N, and the motor limit is 20 N`));
  if (pk >= r2 + 0.2) fails.push(L(`بلغت القمة ${pk.toFixed(2)} m فاصطدم بالقوس`, `The peak reached ${pk.toFixed(2)} m and struck the arch`));
  if (!hd.ok) fails.push(L('لم يثبت ثانيةً في حدود 10 cm قبل 6 s', 'It did not hold for 1 s within 10 cm before 6 s'));
  return { ok: !fails.length, holdOk: hd.ok, msg: fails.length ? fails.join(L('؛ ', '. ')) + '.' : L(`المحرك هادئ (الانحراف المعياري ${sd.toFixed(2)} N)، وأكبر طلب عند القفزة ${kick.toFixed(1)} N، والقمة ${pk.toFixed(3)} m، والثبات من ${hd.start.toFixed(2)} s.`, `Quiet motor (standard deviation ${sd.toFixed(2)} N), largest request at the step ${kick.toFixed(1)} N, peak ${pk.toFixed(3)} m, hold from ${hd.start.toFixed(2)} s.`), marks: hd.ok ? [{ t: hd.start, label: L('الثبات', 'hold'), kind: 'hold' }] : [] };
}

// ---- chapter 7 data ----------------------------------------------------------------------------------
const relayBase = () => drone({ ctrl: { Kp: 12, Kd: 3, Ki: 0, h: 0.01 }, target: { r0: 2 }, duration: 8 });
const bugCfg = (h, o = {}) => drone({ ctrl: { Kp: 6, Kd: 2.5, Ki: o.Ki ?? 0.02, h, bug: o.bug === undefined ? 'noH' : o.bug }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: 2 }] });
const hold2 = (run, band = 0.05, dur = 2, by = 8) => M.hold(run.log, 2, band, dur, by);

// ---- chapter 8 data ----------------------------------------------------------------------------------
const pickupCfg = ({ mp = 0.4, ff = 0, Kp = 4, Kd = 2, Ki = 1, duration = 10 } = {}) => drone({ ctrl: { Kp, Kd, Ki, ff }, target: { r0: 2 }, init: { y: 2 }, duration, schedule: [{ t: 2, path: 'params.payload', value: mp, label: L(`التقاط ${mp.toFixed(2)} kg`, `pickup ${mp.toFixed(2)} kg`) }] });
// The ff slider is the feedforward the autopilot adds at the moment of pickup (scheduled with it).
const pickupMutate = (c) => { const ff = c.ctrl.ff; c.ctrl = { ...c.ctrl, ffPlan: ff, ff: 0 }; c.schedule = [...(c.schedule || []).filter((s) => s.path !== 'ctrl.ff'), { t: 2, path: 'ctrl.ff', value: ff }]; };
function withMutate(cfg, mutate) { const c = JSON.parse(JSON.stringify(cfg)); mutate(c); return c; }

export const CH05_08 = [
  {
    id: 'ch5', num: 5, title: L('الصعود الطويل', 'The long climb'), place: L('جدار المدخنة', 'Chimney wall'), skill: L('تشبُّع المشغِّل، وتراكم التكامل، والتكامل المشروط، والحساب الراجع.', 'Actuator saturation, integrator windup, conditional integration and back-calculation.'),
    missions: [
      {
        id: 'c5-limit', title: L('سقف الدفع', 'The thrust ceiling'),
        explain: {
          show: (c, s) => L(`طلب المتحكم ${fmtN(s.uRaw, 1)} N ($u_{raw}$)، ووصل إلى المحرك ${fmtN(s.u, 1)} N ($u$)${s.sat ? '، فالمشغِّل مشبَع' : ''}. وفي الحد التكاملي $I$ مخزونٌ قدره ${sgnN(s.I, 1)} N.`, `The controller asked for ${fmtN(s.uRaw, 1)} N ($u_{raw}$), and ${fmtN(s.u, 1)} N ($u$) reached the motor${s.sat ? ', so the actuator is saturated' : ''}. The integral term $I$ holds ${sgnN(s.I, 1)} N.`),
          derive: [
            L('**التشبع (saturation):** لكل مشغِّل (actuator)، وهو هنا المحرك الذي ينفّذ أمر المتحكم، حدٌّ لا يتعداه. فإذا طلب المتحكم $u_{raw}$ فوق الحد $u_{\\max}$ لم يصل إلى المحرك إلا $u = u_{\\max}$. والوحدة فيهما النيوتن (N).', '**Saturation:** every actuator (here, the motor that carries out the controller’s command) has a limit it cannot exceed. If the controller asks for $u_{raw}$ above the limit $u_{\\max}$, only $u = u_{\\max}$ reaches the motor. Both are in newtons (N).'),
            L('وما دام $u$ ملتصقًا بالحد فالحلقة مفتوحة في حكم الواقع: إن كبر الخطأ $e$ لم يزد الدفع شيئًا، فلا عمل للتغذية الراجعة حتى يخرج المشغِّل من حدّه.', 'While $u$ is pinned at the limit, the loop is in effect open: if the error $e$ grows, the thrust does not grow at all, so feedback does nothing until the actuator leaves its limit.'),
            L('والحد التكاملي لا يدري بالحد. فهو يضيف في كل عيّنة $\\Delta I = h\\,K_i\\,e$: دور العيّنة $h$ (s) في الكسب التكاملي $K_i$ (N/(m·s)) في الخطأ $e$ (m)، فالحاصل بالنيوتن. فيظل $I$ يكبر طوال الصعود المشبَع، وهذا هو **تراكم التكامل (integrator windup)**.', 'The integral term does not know about the limit. Each sample it adds $\\Delta I = h\\,K_i\\,e$: the sample period $h$ (s) times the integral gain $K_i$ (N/(m·s)) times the error $e$ (m), so the result is in newtons. So $I$ keeps growing through the whole saturated climb. This is **integrator windup**.'),
            L('فإذا بلغ العوسق الضوء وجد في $I$ دفعًا زائدًا لا حاجة إليه، ولا ينقص $I$ إلا بخطأ سالب، أي بأن يعلو العوسق فوق الهدف مدةً. فالتجاوز ثمن ذلك المخزون، ومقداره عند بلوغ الهدف قريبٌ من:', 'When Kestrel reaches the light, $I$ holds extra push that is not needed. $I$ only shrinks with negative error, that is, with Kestrel above the target for a while. Overshoot is the price of that store. When the target is reached, its size is roughly:'),
            '$$\\Delta I \\approx K_i \\int_{t_1}^{t_2} e\\,dt$$',
            L('حيث $t_1$ أول التشبع و$t_2$ آخره (s)، و$\\int e\\,dt$ مساحة الخطأ تحت منحناه في تلك المدة (m·s).', 'where $t_1$ is the start of saturation and $t_2$ its end (s), and $\\int e\\,dt$ is the area under the error curve over that time (m·s).'),
          ],
          numbersCase: { question: L('بقي المشغِّل مشبعًا 4 s، ومتوسط الخطأ فيها 3.5 m، و$K_i = 2\\,\\mathrm{N/(m\\cdot s)}$. كم يخزن $I$ تقريبًا؟', 'The actuator stayed saturated for 4 s, the average error during it was 3.5 m, and $K_i = 2\\,\\mathrm{N/(m\\cdot s)}$. Roughly how much does $I$ store?'), value: () => 2 * 3.5 * 4, tol: { rel: 0.05 }, unit: 'N', hints: () => [L('المساحة تحت الخطأ قريبةٌ من متوسطه في المدة: $\\Delta I \\approx K_i\\,\\bar e\\,\\Delta t$.', 'The area under the error is close to its average times the duration: $\\Delta I \\approx K_i\\,\\bar e\\,\\Delta t$.')], solution: () => '$\\Delta I \\approx 2 \\times 3.5 \\times 4 = 28\\,\\mathrm{N}$.' },
        },
        beats: [
          predict({
            id: 'climb-over', askBefore: true,
            say: L('صعود المدخنة 8 m. أقصى ما يعطيه المحرك 13 N، ووزن العوسق 9.81 N، فلا يبقى للتسارع إلا نحو 3.2 N. والضبط الذي أحسن الثبات قرب الأرض: $K_p = 4$، $K_i = 2$، $K_d = 3$.', 'The chimney climb is 8 m. The motor gives at most 13 N and Kestrel weighs 9.81 N, so only about 3.2 N is left for acceleration. The tune that held best near the ground: $K_p = 4$, $K_i = 2$, $K_d = 3$.'),
            setup: () => ({ cfg: climbCfg(), scene: climbScene() }),
            question: L('ماذا يجري في أعلى الصعود؟', 'What happens at the top of the climb?'),
            options: [{ id: 'clean', text: L('يستقر عند 8 m كما يستقر في الصعود القصير', 'It settles at 8 m, as it does on a short climb') }, { id: 'over', text: L('يتجاوز 8 m كثيرًا ثم يرجع', 'It overshoots 8 m by a lot, then comes back') }, { id: 'short', text: L('يقف دون 8 m', 'It stops short of 8 m') }],
            outcome: (run) => { const pk = M.peak(run.log).y; return pk > 8.5 ? 'over' : pk < 7.8 ? 'short' : 'clean'; },
            reveal: (ctx, run) => { const cr = M.crossing(run.log, 8); const pk = M.peak(run.log); const s = cr ? M.at(run.log, cr.t) : null; return L(`بقي الدفع ملتصقًا بحدّه ${M.satDuration(run.log).toFixed(2)} s. ولما بلغ العوسق 8 m${s ? ` عند ${cr.t.toFixed(2)} s كان في التكامل $I$ ${s.I.toFixed(1)} N` : ''}، ودفع التحويم يحمل الوزن، فلا يحتاج التحويم من $I$ إلى شيء (0 N). القمة ${pk.y.toFixed(2)} m عند ${pk.t.toFixed(2)} s.`, `The thrust stayed pinned at its limit for ${M.satDuration(run.log).toFixed(2)} s. When Kestrel reached 8 m${s ? ` at ${cr.t.toFixed(2)} s, the integral $I$ held ${s.I.toFixed(1)} N` : ''}. The hover thrust carries the weight, so hovering needs nothing from $I$ (0 N). Peak ${pk.y.toFixed(2)} m at ${pk.t.toFixed(2)} s.`); },
          }),
          segment({
            question: L('حدّد المدة التي لم يعطِ فيها المحرك ما طلبه المتحكم.', 'Mark the stretch where the motor did not give what the controller asked for.'),
            say: L('انظر في لوحة الدفع: إذا علا الخطُّ المتقطع (المطلوب $u_{raw}$) الخطَّ المتصل (الواصل $u$) فذلك تشبع.', 'Look at the thrust panel: where the dashed line (requested, $u_{raw}$) is above the solid line (delivered, $u$), that is saturation.'),
            truth: (run) => M.satIntervals(run.log)[0],
            hints: () => [L('افتح لوحة الدفع. التشبع: المطلوب فوق خط 13 N.', 'Open the thrust panel. Saturation: the request is above the 13 N line.')],
            okText: L('هذا هو الصعود المشبَع، والحلقة فيه مفتوحة.', 'This is the saturated climb, and the loop was open during it.'),
          }),
          numeric({
            question: L('كم كان المخزون في التكامل $I$ حين بلغ العوسق 8 m أول مرة؟', 'How much was stored in the integral $I$ when Kestrel first reached 8 m?'),
            value: (ctx) => { const cr = M.crossing(ctx.lastRun.log, 8); return M.at(ctx.lastRun.log, cr.t).I; }, tol: { rel: 0.06 }, unit: 'N', digits: 1,
            hints: () => [L('حرّك المؤشر إلى أول عبور لـ 8 m، واقرأ $I$.', 'Move the cursor to the first crossing of 8 m and read $I$.')],
            solution: (ctx, v) => L(`$I \\approx ${v.toFixed(1)}\\,\\mathrm{N}$ عند أول عبور.`, `$I \\approx ${v.toFixed(1)}\\,\\mathrm{N}$ at the first crossing.`),
            after: () => L('هذا المخزون هو تراكم التكامل: جمعه المتحكم والخطأ الزائد لا يغيّر الدفع، ولا بد أن يُردّ تجاوزًا فوق الهدف.', 'This store is integrator windup: the controller built it up while extra error could not change the thrust, and it must be paid back as overshoot above the target.'),
          }),
        ],
      },
      {
        id: 'c5-lower', title: L('أنزِل الهدف', 'Lower the target'),
        explain: {
          show: (c, s) => L(`الحماية من تراكم التكامل: ${AW_AR[c.lastRun?.cfg?.ctrl?.aw] ?? '—'}. في التكامل ${sgnN(s.I, 1)} N، والأمر ${s.sat ? 'مشبَع' : 'في حدوده'}.`, `Windup protection: ${AW_AR[c.lastRun?.cfg?.ctrl?.aw] ?? '—'}. The integral holds ${sgnN(s.I, 1)} N, and the command is ${s.sat ? 'saturated' : 'within its limits'}.`),
          derive: [
            L('علاج التراكم أن يكفّ $I$ عن النمو ما دام المشغِّل مشبعًا، ويسمى **الحماية من تراكم التكامل (anti-windup)**. وفي هذه الطيرة طريقتان منها.', 'The cure for windup is to stop $I$ from growing while the actuator is saturated. This is called **anti-windup**. This flight offers two ways to do it.'),
            L('**التكامل المشروط (conditional integration):** تُترك زيادة العيّنة إذا كان $u_{raw}$ وراء حدٍّ من الحدّين وكانت الزيادة تدفعه أبعد، وتُقبل الزيادة التي ترجع به دائمًا. فعند الحد الأعلى يُحجب التكامل إذا كان $e > 0$ ويُقبل إذا كان $e < 0$. وهذه الصيغة يوصي بها الكتاب، لأن الحجب المطلق في التشبع قد يعلّق $I$ عند قيمة خاطئة.', '**Conditional integration:** skip the sample’s increment when $u_{raw}$ is beyond one of the two limits and the increment would push it further. An increment that brings it back is always accepted. So at the upper limit, integration is blocked when $e > 0$ and allowed when $e < 0$. The book recommends this form, because blocking integration completely during saturation can leave $I$ stuck at a wrong value.'),
            L('**الحساب الراجع (back-calculation):** يُضاف إلى مدخل التكامل ما قطعه الحد من الأمر:', '**Back-calculation:** the part of the command cut off by the limit is added to the integrator input:'),
            '$$\\begin{aligned} I[k+1] = I[k] + h\\big(&K_i\\,e[k] \\\\ &+ K_{aw}\\,(u[k] - u_{raw}[k])\\big) \\end{aligned}$$',
            L('حيث $I[k]$ قيمة التكامل في العيّنة رقم $k$ (N)، و$h$ دور العيّنة (s)، و$e$ الخطأ (m)، و$u - u_{raw}$ ما قطعه الحد (N، وهو سالب عند الحد الأعلى)، و$K_{aw}$ كسب الحساب الراجع (1/s). فما دام المشغِّل مشبعًا ينزف $I$ نزفًا يتناسب مع $K_{aw}$، فإذا خرج منه صار $u - u_{raw} = 0$ ورجع التكامل إلى عادته.', 'where $I[k]$ is the integral at sample number $k$ (N), $h$ is the sample period (s), $e$ is the error (m), $u - u_{raw}$ is the part cut off by the limit (N; negative at the upper limit), and $K_{aw}$ is the back-calculation gain (1/s). While the actuator is saturated, $I$ bleeds away at a rate proportional to $K_{aw}$. Once it leaves saturation, $u - u_{raw} = 0$ and the integral works as usual again.'),
            L('ويُكتب هذا الكسب في الكتاب مقلوبًا: $K_{aw} = 1/T_t$، و$T_t$ **زمن التتبع (tracking time constant)**: المدة التي يلحق فيها $I$ بالقيمة التي تُبقي الأمر عند الحد. والقاعدة عندهم $T_d < T_t < T_i$، وتقريبها $T_t = \\sqrt{T_i T_d}$، حيث $T_i = K_p/K_i$ زمن التكامل و$T_d = K_d/K_p$ زمن التفاضل. ففي هذا الضبط $T_i = 2\\,\\mathrm{s}$ و$T_d = 0.75\\,\\mathrm{s}$، فـ $T_t \\approx 1.2\\,\\mathrm{s}$، أي $K_{aw} \\approx 0.8\\,\\mathrm{s^{-1}}$.', 'The book writes this gain inverted: $K_{aw} = 1/T_t$, where $T_t$ is the **tracking time constant**: the time it takes $I$ to catch up with the value that keeps the command at the limit. Their rule is $T_d < T_t < T_i$, approximated by $T_t = \\sqrt{T_i T_d}$, where $T_i = K_p/K_i$ is the integral time and $T_d = K_d/K_p$ the derivative time. In this tune $T_i = 2\\,\\mathrm{s}$ and $T_d = 0.75\\,\\mathrm{s}$, so $T_t \\approx 1.2\\,\\mathrm{s}$, that is $K_{aw} \\approx 0.8\\,\\mathrm{s^{-1}}$.'),
            L('والقاعدة نقطة بدء لا حكمٌ لازم. يحذّر الكتاب من $T_t$ الصغير جدًّا إذا كان في القياس ضجيج، لأن نتوءات الضجيج قد تُشبع الأمر لحظةً فتعبث بالتكامل. وهذه الطيرة خالية من الضجيج، فجرّب $K_{aw}$ أكبر وقارن.', 'The rule is a starting point, not a law. The book warns against a very small $T_t$ when the measurement is noisy, because noise spikes can saturate the command for an instant and disturb the integral. This flight has no noise, so try a larger $K_{aw}$ and compare.'),
            L('والطريقتان تُبقيان $I$ قريبًا مما ينفع إذا انغلقت الحلقة من جديد، ولا تغيّر أيٌّ منهما الاستجابة إذا لم يشبع المشغِّل.', 'Both methods keep $I$ close to a useful value for when the loop closes again, and neither changes the response if the actuator does not saturate.'),
          ],
        },
        beats: [
          fly({
            say: L('في منتصف الصعود يخبر المرحِّل أن موضع التسليم نزل إلى 5 m، وفوقه نتوءٌ صخري عند 7.5 m. الكسوب نفسها. اختر حمايةً من تراكم التكامل تُرجع العوسق في الوقت.', 'Halfway up, the relay reports that the drop point has moved down to 5 m, with a rock overhang above it at 7.5 m. Same gains. Choose windup protection that brings Kestrel back in time.'),
            objective: L('ينزل الهدف من 8 m إلى 5 m عند 3.5 s. ابقَ تحت 7.5 m، واثبت عند $5 \\pm 0.15\\,\\mathrm{m}$ ثانيتين قبل 11 s.', 'The target drops from 8 m to 5 m at 3.5 s. Stay under 7.5 m, and hold $5 \\pm 0.15\\,\\mathrm{m}$ for 2 s before 11 s.'),
            setup: () => ({ cfg: climbCfg({ target: { r0: 8, steps: [{ t: 3.5, r: 5 }] }, duration: 14 }), scene: climbScene({ arches: [{ t0: 3.5, t1: 14, y: 7.5 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, 'Kaw'], choices: ['aw'] }),
            check: (run) => lowerCheck(run, 5, 7.5, 3.5, 11),
            coach: () => ({ r1: 5, band: 0.15, ceiling: { y: 7.5, t0: 3.5 } }), record: 'control', compare: { r0: 8, r1: 5, band: 0.15 },
          }),
          choice({
            question: (ctx) => L(`الكسوب نفسها والصعود نفسه. لماذا ظلت الطيرة غير المحمية تصعد بعد نزول الهدف؟`, `Same gains, same climb. Why did the unprotected flight keep climbing after the target dropped?`),
            options: [{ id: 'stored', text: L('خزن $I$ عشرات النيوتنات في التشبع، فاحتاج إلى خطأ سالب ثوانيَ حتى يُفرَّغ', '$I$ stored tens of newtons during saturation, so it needed seconds of negative error to empty') }, { id: 'momentum', text: L('الزخم وحده: كان العوسق أسرع من أن ينعطف', 'Momentum alone: Kestrel was moving too fast to turn') }, { id: 'p', text: L('الحد التناسبي $P$ أقوى مما ينبغي', 'The proportional term $P$ was too strong') }],
            answer: 'stored',
            feedback: (ctx, id) => { const r = flyNow(climbCfg({ target: { r0: 8, steps: [{ t: 3.5, r: 5 }] }, duration: 14 })); const I = M.at(r.log, 3.5).I; return id === 'stored' ? L(`أصبت. كان في $I$ عند نزول الهدف ${I.toFixed(1)} N، والطيرات المحمية لم تخزن إلا نيوتنات قليلة.`, `Right. When the target dropped, $I$ held ${I.toFixed(1)} N; the protected flights stored only a few newtons.`) : id === 'momentum' ? L(`كانت السرعة عند 3.5 s ${M.at(r.log, 3.5).v.toFixed(2)} m/s، وللطيرات المحمية السرعة نفسها، وقد انعطفت في الوقت.`, `The speed at 3.5 s was ${M.at(r.log, 3.5).v.toFixed(2)} m/s. The protected flights had the same speed, and they turned in time.`) : L('انقلبت إشارة $P$ حين نزل الهدف تحت العوسق، فصار يدفع إلى أسفل.', 'The sign of $P$ flipped as soon as the target dropped below Kestrel, so it was pushing down.'); },
          }),
        ],
      },
      {
        id: 'c5-transfer', title: L('جدارٌ آخر', 'Another wall'),
        vars: (rng) => { const r1 = 7 + rng.int(0, 1); return { uMax: Math.round((12.5 + rng.next() * 1.5) * 10) / 10, r1, r2: r1 - 3 }; },
        explain: { show: (c, s) => L(`حد المحرك ${fmtN(c.vars.uMax, 1)} N. في التكامل ${sgnN(s.I, 1)} N.`, `Motor limit ${fmtN(c.vars.uMax, 1)} N. The integral holds ${sgnN(s.I, 1)} N.`), derive: [L('يتوقف تراكم التكامل على طول مدة التشبع وعلى كبر الخطأ فيها، لا على الكسوب وحدها: $\\Delta I \\approx K_i \\int e\\,dt$. فالمحرك الأضعف أو الصعود الأطول يراكم أكثر.', 'Windup depends on how long the saturation lasts and how large the error is during it, not on the gains alone: $\\Delta I \\approx K_i \\int e\\,dt$. A weaker motor or a longer climb winds up more.'), L('والآفة لا تخص الطائرات: لكل مشغِّل حد، ويعدّ الكتاب من أسبابها قفزات المرجع الكبيرة، والاضطرابات الكبيرة، وأعطال المعدات.', 'The problem is not special to aircraft: every actuator has a limit. The book lists among its causes large setpoint steps, large disturbances, and equipment faults.')] },
        beats: [
          fly({
            record: 'transfer',
            say: (ctx) => L(`حالة جديدة: جدارٌ آخر. حد المحرك ${ctx.vars.uMax} N، والصعود إلى ${ctx.vars.r1} m، ثم ينزل موضع التسليم إلى ${ctx.vars.r2} m عند 3.5 s، وفوقه نتوءٌ عند ${ctx.vars.r2 + 4} m.`, `New case: another wall. Motor limit ${ctx.vars.uMax} N, climb to ${ctx.vars.r1} m, then the drop point moves down to ${ctx.vars.r2} m at 3.5 s, with an overhang above it at ${ctx.vars.r2 + 4} m.`),
            objective: (ctx) => L(`ابقَ تحت ${ctx.vars.r2 + 4} m بعد نزول الهدف، واثبت عند $${ctx.vars.r2} \\pm 0.15\\,\\mathrm{m}$ ثانيتين قبل 13 s.`, `Stay under ${ctx.vars.r2 + 4} m after the target drops, and hold $${ctx.vars.r2} \\pm 0.15\\,\\mathrm{m}$ for 2 s before 13 s.`),
            setup: (ctx) => ({ cfg: climbCfg({ uMax: ctx.vars.uMax, target: { r0: ctx.vars.r1, steps: [{ t: 3.5, r: ctx.vars.r2 }] }, duration: 16 }), scene: climbScene({ yMax: ctx.vars.r2 + 6, arches: [{ t0: 3.5, t1: 16, y: ctx.vars.r2 + 4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, 'Kaw'], choices: ['aw'] }),
            check: (run, ctx) => lowerCheck(run, ctx.vars.r2, ctx.vars.r2 + 4, 3.5, 13),
            coach: (ctx) => ({ r1: ctx.vars.r2, band: 0.15 }),
          }),
        ],
      },
    ],
  },

  {
    id: 'ch6', num: 6, title: L('مطرٌ على الحساس', 'Rain on the sensor'), place: L('رفّ المطر', 'Rain shelf'), skill: L('الحركة الحقيقية والقياس المشوَّش، وركلة التفاضل، ومصدر التفاضل، ومرشِّح التفاضل.', 'Real motion and noisy measurement, derivative kick, derivative source, and the derivative filter.'),
    missions: [
      {
        id: 'c6-real', title: L('هبّةٌ أم مطر؟', 'Gust or rain?'),
        explain: {
          show: (c, s) => L(`الارتفاع الحقيقي ${fmtN(s.y, 3)} m، والقراءة ${fmtN(s.ym, 3)} m: تبعد القراءة الآن عن الحقيقة ${sgnN(s.ym - s.y, 3)} m.`, `True height ${fmtN(s.y, 3)} m, reading ${fmtN(s.ym, 3)} m: the reading is off from the truth by ${sgnN(s.ym - s.y, 3)} m right now.`),
          derive: [
            L('**ضجيج القياس (measurement noise)** $n$: خطأٌ عشوائي يدخل القراءة، فالقراءة $y_m = y + n$، حيث $y$ الارتفاع الحقيقي (m). والضجيج يحرّك القراءة ولا يحرّك العوسق، أما الهبّة فتحرّك العوسق وتتبعه القراءة.', '**Measurement noise** $n$: a random error that enters the reading, so the reading is $y_m = y + n$, where $y$ is the true height (m). Noise moves the reading, not Kestrel. A gust moves Kestrel, and the reading follows.'),
            L('ويُقاس حجم الضجيج **بالانحراف المعياري (standard deviation)** $\\sigma$: الجذر التربيعي لمتوسط مربع بُعد القراءة عن متوسطها، ومربعه $\\sigma^2$ يسمى **التباين (variance)**. فـ $\\sigma = 2\\,\\mathrm{cm}$ معناه أن القراءة تبعد عن الحقيقة نحو 2 cm في العادة.', 'The size of the noise is measured by the **standard deviation** $\\sigma$: the square root of the mean of the squared distance of the reading from its mean. Its square $\\sigma^2$ is called the **variance**. So $\\sigma = 2\\,\\mathrm{cm}$ means the reading is typically about 2 cm away from the truth.'),
            L('والحد التفاضلي الخام يقدّر السرعة بفرق قراءتين متتاليتين مقسومًا على دور العيّنة: $\\hat v = (y_m[k] - y_m[k-1])/h$. وضجيج القراءتين مستقل، والتباينات المستقلة تُجمع: $\\sigma^2 + \\sigma^2 = 2\\sigma^2$، فانحراف الفرق $\\sigma\\sqrt2$.', 'The raw derivative term estimates speed by the difference of two consecutive readings divided by the sample period: $\\hat v = (y_m[k] - y_m[k-1])/h$. The noise in the two readings is independent, and independent variances add: $\\sigma^2 + \\sigma^2 = 2\\sigma^2$, so the standard deviation of the difference is $\\sigma\\sqrt2$.'),
            L('فيبدو الضجيج سرعةً انحرافها نحو $\\sigma\\sqrt2/h$: أي $0.02 \\times 1.414 / 0.01 \\approx 2.8\\,\\mathrm{m/s}$ إذا كان $\\sigma = 2\\,\\mathrm{cm}$ و$h = 10\\,\\mathrm{ms}$، والعوسق ساكن!', 'So the noise looks like a speed with a standard deviation of about $\\sigma\\sqrt2/h$: that is $0.02 \\times 1.414 / 0.01 \\approx 2.8\\,\\mathrm{m/s}$ for $\\sigma = 2\\,\\mathrm{cm}$ and $h = 10\\,\\mathrm{ms}$, while Kestrel sits still!'),
          ],
        },
        beats: [
          fly({
            say: L('مطرٌ على مقياس الارتفاع، وفي هذه الطيرة هبّةٌ حقيقية لا أخبرك بموعدها. طِر وانظر في المنحنيين.', 'Rain on the altimeter, and in this flight a real gust at a time I will not tell you. Fly and look at both traces.'),
            objective: L('طِر مرةً، وقارن الارتفاع الحقيقي بالقراءة.', 'Fly once, and compare the true height with the reading.'),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.05 }, target: { r0: 2 }, init: { y: 2 }, duration: 6, sensor: { noise: 0.02 }, disturbances: [{ type: 'gust', t: 3.1, dur: 0.5, F: 5 }], seed: 9 }), scene: scene({ time: 'storm' }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }], panels: ['height', 'thrust'], showMeasured: true }),
            check: () => ({ ok: true, msg: L('طرتَ. المنحنى المنقّط المرتعش هو القراءة، والمتصل هو موضع العوسق الحقيقي.', 'Flown. The jittering dotted trace is the reading; the solid one is where Kestrel really was.') }), deliver: false,
          }),
          segment({
            question: L('حدّد المدة التي تحرّك فيها العوسق حقًّا، لا القراءة وحدها.', 'Mark the stretch where Kestrel really moved, not just the reading.'),
            truth: (run) => { const iv = M.intervals(run.log, (p) => Math.abs(p.y - 2) > 0.03); return iv.length ? [iv[0][0], iv.at(-1)[1]] : [3.1, 4]; },
            hints: () => [L('أخفِ منحنى القياس (انقر شارته في المفتاح)، وانظر في خط الارتفاع الحقيقي المتصل.', 'Hide the measured trace (click its chip in the legend) and look at the solid true-height line.')],
            okText: L('هذه الهبّة: خرج الارتفاع الحقيقي من الشريط، وتبعته القراءة.', 'That is the gust: the true height left the band, and the reading followed it.'),
          }),
          choice({
            question: (ctx) => { const lg = ctx.lastRun.log; return L(`قبل الهبّة ارتعشت القراءة بانحراف معياري ${(M.stdIn(lg, 'ym', 0.5, 3) * 100).toFixed(1)} cm، ولم يتحرك الارتفاع الحقيقي إلا ${(M.stdIn(lg, 'y', 0.5, 3) * 100).toFixed(2)} cm. لأيّ شيء ينبغي أن يستجيب الحد التفاضلي؟`, `Before the gust the reading jittered with a standard deviation of ${(M.stdIn(lg, 'ym', 0.5, 3) * 100).toFixed(1)} cm, while the true height moved only ${(M.stdIn(lg, 'y', 0.5, 3) * 100).toFixed(2)} cm. What should the derivative term respond to?`); },
            options: [{ id: 'motion', text: L('للحركة الحقيقية، والارتعاش ليس حركةً فيُرشَّح', 'Real motion; the jitter is not motion, so it is filtered out') }, { id: 'all', text: L('لكل تغيّر في القراءة، بأسرع ما يكون', 'Every change in the reading, as fast as possible') }, { id: 'none', text: L('لا شيء، فالتفاضل لا ينفع في المطر', 'Nothing; the derivative is useless in rain') }],
            answer: 'motion',
            feedback: (ctx, id) => (id === 'motion' ? L('أصبت. **مرشِّح التفاضل (derivative filter)** مرشِّحٌ منخفض التمرير (low-pass) ثابته الزمني $T_f$: يُبقي التغيّر البطيء الحقيقي، ويُسقط أكثر الارتعاش السريع.', 'Right. The **derivative filter** is a low-pass filter with time constant $T_f$: it keeps the slow, real change and drops most of the fast jitter.') : id === 'all' ? L('إذن يرتعش المحرك مع الضجيج. انظر في منحنى الدفع.', 'Then the motor chatters with the noise. Look at the thrust trace.') : L('التفاضل هو الذي منع الهبّة من التجاوز، وإنما نريده أن يُغفل الارتعاش.', 'The derivative is what kept the gust from overshooting. We only want it to ignore the jitter.')),
          }),
        ],
      },
      {
        id: 'c6-kick', title: L('ركلة التفاضل', 'The derivative kick'),
        explain: {
          show: (c, s) => L(`$D$ في هذه العيّنة ${sgnN(s.D, 1)} N. يعمل التفاضل على ${DSRC_AR[c.lastRun?.cfg?.ctrl?.dSource ?? 'error'] ?? '—'}.`, `$D$ at this sample: ${sgnN(s.D, 1)} N. The derivative acts on ${DSRC_AR[c.lastRun?.cfg?.ctrl?.dSource ?? 'error'] ?? '—'}.`),
          derive: [
            L('**التفاضل على الخطأ:** $D = K_d\\,\\hat{\\dot e}$، حيث $\\hat{\\dot e}$ معدل تغيّر الخطأ بعد الترشيح (m/s) و$K_d$ الكسب التفاضلي (N·s/m). فإذا قفز المرجع $\\Delta r$ قفز الخطأ $e = r - y_m$ بقدره في عيّنة واحدة، فيقدّر المرشِّح في تلك العيّنة معدلًا قدره $\\Delta r/(T_f + h)$: نتوءٌ حاد يسمى **ركلة التفاضل (derivative kick)**.', '**Derivative on error:** $D = K_d\\,\\hat{\\dot e}$, where $\\hat{\\dot e}$ is the filtered rate of change of the error (m/s) and $K_d$ is the derivative gain (N·s/m). If the setpoint jumps by $\\Delta r$, the error $e = r - y_m$ jumps by the same amount in one sample, so in that sample the filter estimates a rate of $\\Delta r/(T_f + h)$: a sharp spike called the **derivative kick**.'),
            L('**التفاضل على القياس:** $D = -K_d\\,\\hat{\\dot y}_m$. ليس للمرجع فيه ذكر، فلا تُحدث قفزته نتوءًا، ويبقى $D$ يقاوم الحركة الحقيقية.', '**Derivative on measurement:** $D = -K_d\\,\\hat{\\dot y}_m$. The setpoint does not appear in it, so a setpoint step causes no spike, and $D$ still opposes real motion.'),
            L('وفي الاضطرابات يثبت المرجع فيتساوى الاثنان: $\\dot e = \\dot r - \\dot y_m = -\\dot y_m$ لأن $\\dot r = 0$. ولهذا يجعل الكتاب التفاضل على القياس في العادة، ويسمي ذلك وزن المرجع في الحد التفاضلي $c = 0$.', 'For disturbances the setpoint is constant, so the two are equal: $\\dot e = \\dot r - \\dot y_m = -\\dot y_m$ because $\\dot r = 0$. This is why the book usually puts the derivative on the measurement, and calls this a derivative setpoint weight of $c = 0$.'),
          ],
          numbersCase: { question: L('تفاضل على الخطأ، و$K_d = 2\\,\\mathrm{N\\cdot s/m}$، و$T_f = 0.02\\,\\mathrm{s}$، و$h = 0.01\\,\\mathrm{s}$. قفز المرجع 1 m. كم تبلغ أول عيّنة من $D$؟', 'Derivative on error, $K_d = 2\\,\\mathrm{N\\cdot s/m}$, $T_f = 0.02\\,\\mathrm{s}$, $h = 0.01\\,\\mathrm{s}$. The setpoint jumps 1 m. How large is the first sample of $D$?'), value: () => 2 * 1 / 0.03, tol: { rel: 0.03 }, unit: 'N', hints: () => [L('المرشِّح: $\\hat{\\dot e}[k] = \\dfrac{T_f\\,\\hat{\\dot e}[k-1] + \\Delta e}{T_f + h}$، و$\\hat{\\dot e}[k-1] \\approx 0$ قبل القفزة.', 'The filter: $\\hat{\\dot e}[k] = \\dfrac{T_f\\,\\hat{\\dot e}[k-1] + \\Delta e}{T_f + h}$, and $\\hat{\\dot e}[k-1] \\approx 0$ before the step.')], solution: () => '$D = 2 \\times \\dfrac{1}{0.03} \\approx 66.7\\,\\mathrm{N}$.' },
        },
        beats: [
          predict({
            id: 'kick',
            say: L('الجو صحوٌ الآن. يثبت العوسق عند 1 m، وبعد قليل يقفز الضوء إلى 2 m. والحد التفاضلي يعمل على الخطأ، مرشَّحًا بـ $T_f = 0.02\\,\\mathrm{s}$.', 'Clear weather now. Kestrel holds 1 m, and in a moment the light jumps to 2 m. The derivative term acts on the error, filtered with $T_f = 0.02\\,\\mathrm{s}$.'),
            setup: () => ({ cfg: rainCfg({ noise: 0, ctrl: { Tf: 0.02 } }), scene: scene({ yMin: 0, yMax: 2.6 }), panels: ['height', 'terms', 'thrust'] }),
            freeze: (log) => log.length > 1 && log.at(-1).r > log.at(-2).r,
            question: L('قفز الضوء الآن إلى أعلى. ماذا يفعل $D$ في العيّنة التالية؟', 'The light just jumped up. What does $D$ do in the next sample?'),
            options: [{ id: 'kick', text: L('نتوءٌ كبير إلى أعلى', 'A big upward spike') }, { id: 'down', text: L('دفعٌ إلى أسفل', 'A downward push') }, { id: 'none', text: L('لا يكاد يفعل شيئًا، فالعوسق لم يتحرك بعد', 'Almost nothing, since Kestrel has not moved yet') }],
            outcome: (run) => { const i = run.log.findIndex((p) => p.t >= 3); return run.log[i].D > 5 ? 'kick' : run.log[i].D < -5 ? 'down' : 'none'; },
            reveal: (ctx, run) => { const i = run.log.findIndex((p) => p.t >= 3); return L(`قفز $D$ إلى ${run.log[i].D.toFixed(1)} N، وطلب المتحكم من المحرك ${run.log[i].uRaw.toFixed(1)} N، وحدّه 20 N. ولم يتحرك العوسق: جاء هذا النتوء من المرجع لا من الحركة.`, `$D$ jumped to ${run.log[i].D.toFixed(1)} N, and the controller asked the motor for ${run.log[i].uRaw.toFixed(1)} N against its 20 N limit. Kestrel had not moved: this spike came from the setpoint, not from motion.`); },
          }),
          predict({
            id: 'kick-meas', askBefore: true,
            say: L('القفزة نفسها، والحد التفاضلي الآن على القياس: $D = -K_d\\,\\hat{\\dot y}_m$، أي سالب الكسب التفاضلي في معدل تغيّر القراءة.', 'Same step, but now the derivative term acts on the measurement: $D = -K_d\\,\\hat{\\dot y}_m$, that is, minus the derivative gain times the rate of change of the reading.'),
            setup: () => ({ cfg: rainCfg({ noise: 0, ctrl: { Tf: 0.02, dSource: 'measurement' } }), scene: scene({ yMin: 0, yMax: 2.6 }), panels: ['height', 'terms', 'thrust'] }),
            question: L('ماذا يفعل $D$ لحظة قفزة الضوء؟', 'What does $D$ do the instant the light jumps?'),
            options: [{ id: 'kick', text: L('النتوء نفسه', 'The same spike') }, { id: 'none', text: L('لا شيء حتى يتحرك العوسق، ثم يكبح الصعود', 'Nothing until Kestrel moves; then it brakes the climb') }, { id: 'down', text: L('نتوءٌ كبير إلى أسفل', 'A big downward spike') }],
            outcome: (run) => { const i = run.log.findIndex((p) => p.t >= 3); return run.log[i].D > 5 ? 'kick' : run.log[i].D < -5 ? 'down' : 'none'; },
            reveal: (ctx, run) => { const i = run.log.findIndex((p) => p.t >= 3); const mn = Math.min(...run.log.filter((p) => p.t > 3).map((p) => p.D)); return L(`كان $D$ عند القفزة ${run.log[i].D.toFixed(2)} N. ولما صعد العوسق نزل $D$ إلى ${mn.toFixed(1)} N يكبح الحركة الحقيقية. ولو كانت هبّةً لعمل المصدران عملًا واحدًا.`, `At the step $D$ was ${run.log[i].D.toFixed(2)} N. As Kestrel climbed, $D$ went down to ${mn.toFixed(1)} N, braking the real motion. For a gust, the two sources would act the same.`); },
          }),
        ],
      },
      {
        id: 'c6-quiet', title: L('محرّكٌ هادئ', 'A quiet motor'),
        explain: {
          show: (c, s) => L(`$D$ الآن ${sgnN(s.D, 2)} N. ثابت المرشِّح $T_f$ ${fmtN(c.lastRun?.cfg?.ctrl?.Tf ?? 0, 2)} s، فيمرّر من الحركة ما كان أبطأ من نحو ${c.lastRun?.cfg?.ctrl?.Tf ? fmtN(1 / (2 * Math.PI * c.lastRun.cfg.ctrl.Tf), 1) : '∞'} Hz.`, `$D$ now: ${sgnN(s.D, 2)} N. The filter constant $T_f$ is ${fmtN(c.lastRun?.cfg?.ctrl?.Tf ?? 0, 2)} s, so it passes motion slower than about ${c.lastRun?.cfg?.ctrl?.Tf ? fmtN(1 / (2 * Math.PI * c.lastRun.cfg.ctrl.Tf), 1) : '∞'} Hz.`),
          derive: [
            L('هذا المرشِّح يجري في كل عيّنة:', 'This filter runs every sample:'),
            '$$\\hat v[k] = \\frac{T_f\\,\\hat v[k-1] + y_m[k] - y_m[k-1]}{T_f + h}$$',
            L('حيث $\\hat v$ السرعة المقدَّرة (m/s)، و$T_f$ الثابت الزمني للمرشِّح (s)، و$h$ دور العيّنة (s). فإذا كان $T_f = 0$ صار فرقًا خامًا مقسومًا على $h$. وإذا كبر $T_f$ أخذ المرشِّح من تقديره السابق أكثر ومن الفرق الجديد أقل، فيتوسّط الضجيجَ.', 'where $\\hat v$ is the estimated speed (m/s), $T_f$ is the filter time constant (s), and $h$ is the sample period (s). With $T_f = 0$ it becomes a raw difference divided by $h$. As $T_f$ grows, the filter takes more from its previous estimate and less from the new difference, so it averages out the noise.'),
            L('ومن أين جاء؟ هو المعادلة التفاضلية $T_f\\,\\dfrac{d\\hat v}{dt} + \\hat v = \\dfrac{dy_m}{dt}$ مكتوبةً بفروق العيّنات: ضع $\\dfrac{d\\hat v}{dt} \\approx \\dfrac{\\hat v[k] - \\hat v[k-1]}{h}$ و$\\dfrac{dy_m}{dt} \\approx \\dfrac{y_m[k] - y_m[k-1]}{h}$، ثم احسب $\\hat v[k]$. وهي طريقة الفرق الخلفي (backward difference) التي يذكر الكتاب أنها أشيع الطرق. والمرشِّح من الرتبة الأولى، وتردد قطعه $1/(2\\pi T_f)$ Hz، وهو التردد الذي يأخذ المرشِّح عنده في إضعاف ما يمرّ به: ما كان أبطأ منه مرّ، وما كان أسرع منه ضعف.', 'Where does it come from? It is the differential equation $T_f\\,\\dfrac{d\\hat v}{dt} + \\hat v = \\dfrac{dy_m}{dt}$ written with sample differences: put $\\dfrac{d\\hat v}{dt} \\approx \\dfrac{\\hat v[k] - \\hat v[k-1]}{h}$ and $\\dfrac{dy_m}{dt} \\approx \\dfrac{y_m[k] - y_m[k-1]}{h}$, then solve for $\\hat v[k]$. This is the backward-difference method, which the book says is the most common. The filter is first order, and its cutoff frequency is $1/(2\\pi T_f)$ Hz: the frequency at which the filter starts to weaken what passes through it. Slower signals pass; faster ones are weakened.'),
            L('ويربط الكتاب المرشِّح بزمن التفاضل: $T_f = T_d/N$، حيث $T_d = K_d/K_p$ و$N$ بين 8 و20 في العادة. ومعناه أن كسب الحد التفاضلي للضجيج السريع لا يزيد على $K_p N$. ففي هذه الطيرة مع $K_d = 2$: $T_d = 2/4 = 0.5\\,\\mathrm{s}$، و$N$ من 8 إلى 20 يعطي $T_f$ من $0.025$ إلى $0.0625\\,\\mathrm{s}$.', 'The book ties the filter to the derivative time: $T_f = T_d/N$, where $T_d = K_d/K_p$ and $N$ is usually between 8 and 20. This means the derivative term’s gain for fast noise is at most $K_p N$. In this flight, with $K_d = 2$: $T_d = 2/4 = 0.5\\,\\mathrm{s}$, and $N$ from 8 to 20 gives $T_f$ from $0.025$ to $0.0625\\,\\mathrm{s}$.'),
            L('وكلما طال $T_f$ ذهب من الضجيج أكثر، وتأخر تقدير السرعة، فيكبح $D$ متأخرًا. فإن أفرطتَ فيه رجع التجاوز.', 'The longer $T_f$, the more noise is removed, but the speed estimate lags, so $D$ brakes late. Overdo it and the overshoot returns.'),
          ],
        },
        beats: [
          fly({
            say: L('عاد المطر ($\\sigma = 2\\,\\mathrm{cm}$)، ويقفز الضوء من 1 m إلى 2 m عند 3 s. يريد فنيّ المحرك محركًا هادئًا، والقارورة لا تحتمل ركلة، والقوس عند 2.2 m والموعد باقيان.', 'The rain is back ($\\sigma = 2\\,\\mathrm{cm}$), and the light jumps from 1 m to 2 m at 3 s. The motor technician wants a quiet motor, and the vial cannot take a kick. The arch at 2.2 m and the deadline still apply.'),
            objective: L('قبل القفزة: الانحراف المعياري للأمر $\\le 1\\,\\mathrm{N}$ · عند القفزة: لا طلب فوق 20 N · القمة دون 2.2 m · الثبات في حدود ±10 cm ثانيةً قبل 6 s.', 'Before the step: command standard deviation $\\le 1\\,\\mathrm{N}$ · at the step: no request above 20 N · peak below 2.2 m · hold within ±10 cm for 1 s before 6 s.'),
            setup: () => ({ cfg: rainCfg(), scene: scene({ time: 'storm', yMin: 0, yMax: 2.6, arches: [{ t0: 3, t1: 7, y: 2.2 }], deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 1, max: 3, step: 0.25 }, { id: 'Tf', min: 0, max: 0.2, step: 0.01 }], choices: ['dSource'], showMeasured: true }),
            check: (run) => quietCheck(run), coach: () => ({ r0: 1, r1: 2, band: 0.1 }), record: 'control', compare: { r0: 1, r1: 2 },
          }),
        ],
      },
      {
        id: 'c6-transfer', title: L('مطرٌ أغزر', 'Heavier rain'),
        vars: (rng) => ({ sigma: Math.round((0.01 + rng.next() * 0.02) * 1000) / 1000, kd: [1.5, 2, 2.5][rng.int(0, 2)] }),
        explain: { show: (c, s) => L(`انحراف الضجيج المعياري $\\sigma$: ${fmtN(c.vars.sigma * 100, 1)} cm.`, `Noise standard deviation $\\sigma$: ${fmtN(c.vars.sigma * 100, 1)} cm.`), derive: [L('بلا مرشِّح $\\hat v = \\Delta y_m/h$. وعيّنات الضجيج مستقلة، فانحراف $\\Delta y_m$ المعياري $\\sigma\\sqrt2$، وانحراف $D$:', 'With no filter, $\\hat v = \\Delta y_m/h$. The noise samples are independent, so the standard deviation of $\\Delta y_m$ is $\\sigma\\sqrt2$, and that of $D$ is:'), '$$\\sigma_D \\approx \\frac{K_d\\,\\sigma\\sqrt2}{h}$$', L('حيث $K_d$ بـ N·s/m، و$\\sigma$ بالمتر، و$h$ بالثانية، فالحاصل بالنيوتن. ويضيف الحد التناسبي قليلًا (نحو $K_p\\sigma$).', 'with $K_d$ in N·s/m, $\\sigma$ in metres, and $h$ in seconds, so the result is in newtons. The proportional term adds a little (about $K_p\\sigma$).')] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => L(`حالة جديدة: مطرٌ آخر، $\\sigma = ${(ctx.vars.sigma * 100).toFixed(1)}\\,\\mathrm{cm}$. بلا مرشِّح ($T_f = 0$)، والتفاضل على القياس، و$K_d = ${ctx.vars.kd}\\,\\mathrm{N\\cdot s/m}$، و$K_p = 4$، و$h = 0.01\\,\\mathrm{s}$، والعوسق يحوم.`, `New case: different rain, $\\sigma = ${(ctx.vars.sigma * 100).toFixed(1)}\\,\\mathrm{cm}$. No filter ($T_f = 0$), derivative on the measurement, $K_d = ${ctx.vars.kd}\\,\\mathrm{N\\cdot s/m}$, $K_p = 4$, $h = 0.01\\,\\mathrm{s}$, and Kestrel is hovering.`),
            question: L('تنبّأ بالانحراف المعياري لأمر المحرك في أثناء التحويم.', 'Predict the standard deviation of the motor command while hovering.'),
            value: (ctx) => M.stdIn(flyNow(drone({ ctrl: { Kp: 4, Kd: ctx.vars.kd, Tf: 0, dSource: 'measurement' }, target: { r0: 2 }, init: { y: 2 }, duration: 4, sensor: { noise: ctx.vars.sigma }, seed: 11 })).log, 'u', 0.5, 4),
            tol: { rel: 0.15 }, unit: 'N', tolText: L('يُقابَل جوابك بطيرةٍ طولها 3.5 s، وحدّ السماح ±15 %.', 'Your answer is checked against a 3.5 s flight; tolerance ±15 %.'),
            hints: (ctx) => [L('في كل قراءة ضجيجٌ انحرافه $\\sigma$، وفرق قراءتين انحرافه $\\sigma\\sqrt2$.', 'Each reading has noise with standard deviation $\\sigma$; the difference of two readings has standard deviation $\\sigma\\sqrt2$.'), `$\\sigma_D \\approx K_d\\,\\sigma\\sqrt2/h = ${ctx.vars.kd} \\times ${ctx.vars.sigma} \\times 1.414 / 0.01$`],
            solution: (ctx, v) => L(`$K_d\\,\\sigma\\sqrt2/h = ${(ctx.vars.kd * ctx.vars.sigma * Math.SQRT2 / 0.01).toFixed(2)}\\,\\mathrm{N}$، وقاست الطيرة ${v.toFixed(2)} N (يضيف الحد التناسبي وحركة العوسق قليلًا).`, `$K_d\\,\\sigma\\sqrt2/h = ${(ctx.vars.kd * ctx.vars.sigma * Math.SQRT2 / 0.01).toFixed(2)}\\,\\mathrm{N}$, and the flight measured ${v.toFixed(2)} N (the proportional term and Kestrel’s motion add a little).`),
          }),
        ],
      },
    ],
  },

  {
    id: 'ch7', num: 7, title: L('المرحِّل المتأخر', 'The delayed relay'), place: L('برج المرحِّل', 'Relay tower'), skill: L('تأخر المحرك، وتأخر النقل، ودور العيّنة، ودقة الحساس؛ وتحديثٌ رقمي واحد للمتحكم PID بيدك؛ وإصلاح $h$ المنسي.', 'Motor lag, transport delay, sample period and sensor resolution; one digital PID update by hand; repairing the missing $h$.'),
    missions: [
      {
        id: 'c7-four', title: L('أربعة أسباب للإبطاء', 'Four kinds of slow'),
        explain: {
          show: (c, s) => L(`الدفع الواصل ${fmtN(s.F, 2)} N، والأمر ${fmtN(s.u, 2)} N: يتأخر المحرك عن الأمر ${fmtN(s.u - s.F, 2)} N.`, `Delivered ${fmtN(s.F, 2)} N vs commanded ${fmtN(s.u, 2)} N: the motor is ${fmtN(s.u - s.F, 2)} N behind the command.`),
          derive: [
            L('لوصف التأخر نحتاج إلى **الطور (phase)**: إذا تأرجحت إشارةٌ تأرجحًا جيبيًّا دوره $T$ (s)، أي $\\sin(\\omega t)$ بالتردد الزاوي $\\omega = 2\\pi/T$ (rad/s)، فتأخيرها $\\theta$ ثانيةً يزيحها جزءًا $\\theta/T$ من الدورة، أي $360^\\circ\\,\\theta/T$، أو $\\omega\\theta$ راديانًا. وهذا **تأخر الطور (phase lag)**.', 'To describe delay we need **phase**: if a signal swings like a sine wave with period $T$ (s), that is $\\sin(\\omega t)$ with angular frequency $\\omega = 2\\pi/T$ (rad/s), then delaying it by $\\theta$ seconds shifts it by a fraction $\\theta/T$ of a cycle, that is $360^\\circ\\,\\theta/T$, or $\\omega\\theta$ radians. This is **phase lag**.'),
            L('**تأخر المحرك** $\\tau$: يقترب الدفع من الأمر اقترابًا أُسّيًّا، $\\tau\\,\\dfrac{dF}{dt} + F = u$، حيث $F$ الدفع الواصل (N) و$\\tau$ الثابت الزمني (s). فيزيد تأخر طوره كلما سرع التأرجح، ولا يتعدى $90^\\circ$ مهما سرع.', '**Motor lag** $\\tau$: the thrust approaches the command exponentially, $\\tau\\,\\dfrac{dF}{dt} + F = u$, where $F$ is the delivered thrust (N) and $\\tau$ is the time constant (s). Its phase lag grows as the swing gets faster, but never exceeds $90^\\circ$ however fast it gets.'),
            L('**تأخر النقل** $\\theta$ (transport delay)، وهو الزمن الميت في الكتاب: يصل الأمر بعد $\\theta$ ثانيةً لا يتغير منه شيء، $F(t) = u(t - \\theta)$. فتأخر طوره $\\omega\\theta$ يكبر بلا حد كلما سرع التأرجح.', '**Transport delay** $\\theta$, the dead time in the book: the command arrives $\\theta$ seconds later, unchanged, $F(t) = u(t - \\theta)$. Its phase lag $\\omega\\theta$ grows without bound as the swing gets faster.'),
            L('**دور العيّنة** $h$ (sampling period): يحسب المتحكم أمره كل $h$ ثانية ويُمسكه ثابتًا بين الحسابين، فيصير الأمر درجاتٍ. وهذا الإمساك يعمل في المتوسط عمل تأخرٍ قدره $h/2$.', '**Sample period** $h$: the controller computes its command every $h$ seconds and holds it constant in between, so the command becomes a staircase. On average this hold acts like a delay of $h/2$.'),
            L('وللعيّنات آفةٌ أخرى يذكرها الكتاب ولا تظهر في هذه الطيرة: الإشارة التي تتذبذب أسرع من نصف تردد العيّنات $1/(2h)$ تبدو في العيّنات تذبذبًا بطيئًا كاذبًا، ويسمى ذلك **التشوّه بالتداخل (aliasing)**. ولذلك يوضع قبل أخذ العيّنات مرشِّحٌ يزيل ما فوق ذلك التردد.', 'Sampling has another hazard that the book mentions and that does not show in this flight: a signal oscillating faster than half the sampling rate, $1/(2h)$, looks in the samples like a false slow oscillation. This is called **aliasing**. That is why a filter that removes everything above that frequency is placed before sampling.'),
            L('**دقة الحساس** $q$ (resolution): تتحرك القراءة درجاتٍ قدر كل منها $q$ (m)، فلا يرى المتحكم حركةً أصغر منها، فيظل يحوم حول الهدف ولا يستقر.', '**Sensor resolution** $q$: the reading moves in steps of size $q$ (m), so the controller cannot see motion smaller than that, and it keeps hunting around the target without settling.'),
          ],
        },
        beats: [
          explore({
            say: L('هذا الضبط ($K_p = 12$، $K_d = 3$) يثبت عند 2 m ثباتًا حازمًا. ويعرض عليك مهندس المرحِّل أربعة أسباب تجعل المنظومة الحقيقية أبطأ من المثالية. جرّب كل واحد منها وحده.', 'This tune ($K_p = 12$, $K_d = 3$) holds 2 m crisply. The relay engineer offers you four reasons a real system is slower than the ideal one. Try each one on its own.'),
            objective: L('غيّر إعدادًا واحدًا في كل طيرة: تأخر المحرك، أو تأخر المرحِّل، أو دور العيّنة، أو دقة الحساس.', 'Change one setting per flight: motor lag, relay delay, sample period, or sensor resolution.'),
            base: relayBase, scene: scene({ time: 'day', yMax: 3.4 }),
            knobs: [
              { name: L('تأخر المحرك', 'motor lag'), path: 'params.tau', param: { id: 'tau', min: 0.08, max: 0.4, step: 0.02 }, test: 0.3 },
              { name: L('تأخر المرحِّل', 'relay delay'), path: 'actuator.delay', param: { id: 'delay', min: 0, max: 0.2, step: 0.01 }, test: 0.12 },
              { name: L('دور العيّنة', 'sample period'), path: 'ctrl.h', param: { id: 'h', min: 0.01, max: 0.15, step: 0.01 }, test: 0.12 },
              { name: L('دقة الحساس', 'sensor resolution'), path: 'sensor.res', param: { id: 'res', min: 0, max: 0.2, step: 0.01 }, test: 0.15 },
            ],
            classify: (run) => {
              const o = M.oscillation(run.log, 2, { t0: 1, minAmp: 0.02 }); const tail = M.stdIn(run.log, 'y', 6, 8); const os = M.overshoot(run.log, 0, 2); const fe = M.finalError(run.log, 1);
              const amp = (M.peak(run.log, { t0: 5 }).y - M.trough(run.log, { t0: 5 }).y) / 2;
              const text = o.sustained ? L(`يتأرجح بلا انقطاع ±${(amp * 100).toFixed(0)} cm، ودوره ${o.period.toFixed(2)} s`, `keeps oscillating ±${(amp * 100).toFixed(0)} cm, period ${o.period.toFixed(2)} s`)
                : o.ratio !== null ? L(`يرنّ: كل تأرجح نحو ${(o.ratio * 100).toFixed(0)} % مما قبله، والدور ${o.period.toFixed(2)} s`, `rings: each swing about ${(o.ratio * 100).toFixed(0)} % of the last, period ${o.period.toFixed(2)} s`)
                : tail > 0.004 ? L(`لا يسكن: يحوم ±${(tail * 100).toFixed(1)} cm حول الضوء`, `never still: wanders ±${(tail * 100).toFixed(1)} cm around the light`)
                : Math.abs(fe) > 0.01 ? L(`يتجاوز ${os.toFixed(0)} %، ثم يستقر ${(Math.abs(fe) * 100).toFixed(1)} cm ${fe > 0 ? 'تحت' : 'فوق'} الضوء`, `overshoots ${os.toFixed(0)} %, then rests ${(Math.abs(fe) * 100).toFixed(1)} cm ${fe > 0 ? 'below' : 'above'} the light`)
                : L(`يتجاوز ${os.toFixed(0)} %، ثم يستقر`, `overshoots ${os.toFixed(0)} %, then settles`);
              return { peak: M.peak(run.log).y, text };
            },
            after: L('كلٌّ منها يؤخر استجابة الحلقة. وأخطرها تأخر النقل، لأن تأخر طوره يكبر بلا حد كلما سرع التأرجح. ودقة الحساس من بابٍ آخر: تخفي الأخطاء الصغيرة، فتظل الحلقة تحوم حول الهدف.', 'Each one delays the loop’s reaction. Transport delay is the most dangerous, because its phase lag grows without bound as the swing gets faster. Sensor resolution is a different matter: it hides small errors, so the loop keeps hunting around the target.'),
          }),
        ],
      },
      {
        id: 'c7-hand', title: L('تحديثٌ واحد بيدك', 'One update by hand'),
        explain: {
          show: (c, s) => L(`الأمر قبل الحد: $u_{raw} = u_0 + P + I + D = ${tx(s.hover, 2)} + ${tx(s.P)} + ${tx(s.I)} + ${tx(s.D)} = ${tx(s.uRaw)}\\,\\mathrm{N}$`, `Command before the limit: $u_{raw} = u_0 + P + I + D = ${tx(s.hover, 2)} + ${tx(s.P)} + ${tx(s.I)} + ${tx(s.D)} = ${tx(s.uRaw)}\\,\\mathrm{N}$`),
          derive: [
            L('هذا البرنامج يجري في كل عيّنة، سطرًا بعد سطر:', 'This code runs every sample, line by line:'),
            '$$\\begin{aligned} e &= r - y_m \\\\ P &= K_p\\,e \\\\ \\hat v &= \\frac{T_f\\,\\hat v_{prev} + y_m - y_{m,prev}}{T_f + h} \\\\ D &= -K_d\\,\\hat v \\\\ u_{raw} &= u_0 + P + I + D \\\\ u &= \\min\\big(u_{\\max},\\ \\max(u_{\\min},\\ u_{raw})\\big) \\\\ I &\\leftarrow I + h\\,K_i\\,e \\end{aligned}$$',
            L('الرموز: $r$ المرجع (m)، و$y_m$ القياس و$y_{m,prev}$ القياس في العيّنة السابقة (m)، و$e$ الخطأ (m)، و$\\hat v$ السرعة المقدَّرة و$\\hat v_{prev}$ سابقتها (m/s)، و$u_0$ دفع التحويم الذي يحمل وزن العوسق (N)، و$P$ و$I$ و$D$ الحدود الثلاثة (N)، و$u_{raw}$ الأمر قبل الحد و$u$ بعده (N)، و$u_{\\min}$ و$u_{\\max}$ حدّا المحرك. والسهم $\\leftarrow$ معناه: ضع في $I$ قيمته القديمة مضافًا إليها الزيادة.', 'Symbols: $r$ is the setpoint (m); $y_m$ the measurement and $y_{m,prev}$ the measurement at the previous sample (m); $e$ the error (m); $\\hat v$ the estimated speed and $\\hat v_{prev}$ its previous value (m/s); $u_0$ the hover thrust that carries Kestrel’s weight (N); $P$, $I$ and $D$ the three terms (N); $u_{raw}$ the command before the limit and $u$ after it (N); $u_{\\min}$ and $u_{\\max}$ the motor limits. The arrow $\\leftarrow$ means: store in $I$ its old value plus the increment.'),
            L('وانتبه إلى الترتيب: $I$ المستعمل الآن هو المخزون في العيّنة السابقة، وتحديثه للعيّنة التالية يجري بعد حساب $u$. وهكذا يوصي الكتاب: أخرِج الأمر أولًا ثم حدّث الحالة، ليقصر الزمن بين قراءة القياس وإخراج الأمر.', 'Note the order: the $I$ used now is the one stored at the previous sample, and its update for the next sample happens after $u$ is computed. This is what the book recommends: output the command first, then update the state, to keep the time between reading the measurement and sending the command short.'),
          ],
        },
        vars: (rng) => ({ t: Math.round((0.3 + rng.next() * 0.6) * 100) / 100 }),
        beats: [
          numeric({
            say: (ctx) => L('يسجّل المرحِّل كل عيّنة. احسب بيدك تحديثًا واحدًا للمتحكم من القيم المسجلة، ثم تقابله المحاكاة بما طار حقًّا.', 'The relay logs every sample. Work out one controller update by hand from the logged values; then the simulation checks it against what actually flew.'),
            prepare: (ctx, api) => {
              const cfg = drone({ ctrl: { Kp: 6, Ki: 1.5, Kd: 2.5, Tf: 0.05, h: 0.02 }, target: { r0: 2 }, duration: 3 });
              const run = flyNow(cfg); const i = Math.round(ctx.vars.t / 0.02); ctx.store.hand = { s: run.log[i], p: run.log[i - 1], cfg };
              if (api.fv?.setup) { api.fv.setup({ cfg, scene: scene(), panels: ['height', 'terms', 'thrust'] }); api.fv.session.completeNow?.(); api.fv.session.scrub(i); }
            },
            question: (ctx) => { const { s, p } = ctx.store.hand; return L(`عند $t = ${s.t.toFixed(2)}\\,\\mathrm{s}$: المرجع $r = 2.000\\,\\mathrm{m}$، والقياس $y_m = ${s.ym.toFixed(4)}\\,\\mathrm{m}$، والقياس السابق $y_{m,prev} = ${p.ym.toFixed(4)}\\,\\mathrm{m}$، والسرعة المقدَّرة السابقة $\\hat v_{prev} = ${p.vhat.toFixed(4)}\\,\\mathrm{m/s}$، والتكامل المخزون $I = ${s.I.toFixed(4)}\\,\\mathrm{N}$. والإعدادات: $K_p = 6$، $K_i = 1.5$، $K_d = 2.5$، $T_f = 0.05\\,\\mathrm{s}$، $h = 0.02\\,\\mathrm{s}$، ودفع التحويم $u_0 = 9.81\\,\\mathrm{N}$، وحدّا المحرك 0 و20 N. ما الدفع $u$ الذي يأمر به المتحكم؟`, `At $t = ${s.t.toFixed(2)}\\,\\mathrm{s}$: setpoint $r = 2.000\\,\\mathrm{m}$, measurement $y_m = ${s.ym.toFixed(4)}\\,\\mathrm{m}$, previous measurement $y_{m,prev} = ${p.ym.toFixed(4)}\\,\\mathrm{m}$, previous estimated speed $\\hat v_{prev} = ${p.vhat.toFixed(4)}\\,\\mathrm{m/s}$, stored integral $I = ${s.I.toFixed(4)}\\,\\mathrm{N}$. Settings: $K_p = 6$, $K_i = 1.5$, $K_d = 2.5$, $T_f = 0.05\\,\\mathrm{s}$, $h = 0.02\\,\\mathrm{s}$, hover thrust $u_0 = 9.81\\,\\mathrm{N}$, motor limits 0 and 20 N. What thrust $u$ does the controller command?`); },
            value: (ctx) => ctx.store.hand.s.u, tol: { abs: 0.05 }, unit: 'N', digits: 3,
            hints: (ctx) => { const { s, p } = ctx.store.hand; return [L(`$e = 2 - ${tx(s.ym, 4)} = ${s.e.toFixed(4)}\\,\\mathrm{m}$، و$P = 6 \\times e = ${s.P.toFixed(3)}\\,\\mathrm{N}$.`, `$e = 2 - ${tx(s.ym, 4)} = ${s.e.toFixed(4)}\\,\\mathrm{m}$, and $P = 6 \\times e = ${s.P.toFixed(3)}\\,\\mathrm{N}$.`), L(`$\\hat v = \\dfrac{0.05 \\times ${tx(p.vhat, 4)} + ${tx(s.ym, 4)} - ${tx(p.ym, 4)}}{0.07} = ${s.vhat.toFixed(4)}\\,\\mathrm{m/s}$، و$D = -2.5\\,\\hat v = ${s.D.toFixed(3)}\\,\\mathrm{N}$.`, `$\\hat v = \\dfrac{0.05 \\times ${tx(p.vhat, 4)} + ${tx(s.ym, 4)} - ${tx(p.ym, 4)}}{0.07} = ${s.vhat.toFixed(4)}\\,\\mathrm{m/s}$, and $D = -2.5\\,\\hat v = ${s.D.toFixed(3)}\\,\\mathrm{N}$.`)]; },
            solution: (ctx) => { const { s } = ctx.store.hand; return L(`$u_{raw} = 9.81 + ${tx(s.P)} + ${tx(s.I)} + ${tx(s.D)} = ${s.uRaw.toFixed(3)}\\,\\mathrm{N}$، ثم $u = ${s.u.toFixed(3)}\\,\\mathrm{N}$${s.sat ? ' (قصّه حد المحرك)' : ''}.`, `$u_{raw} = 9.81 + ${tx(s.P)} + ${tx(s.I)} + ${tx(s.D)} = ${s.uRaw.toFixed(3)}\\,\\mathrm{N}$, then $u = ${s.u.toFixed(3)}\\,\\mathrm{N}$${s.sat ? ' (clipped by the motor limit)' : ''}.`); },
            after: (ctx) => L(`سجل الطيرة يقول $u = ${ctx.store.hand.s.u.toFixed(4)}\\,\\mathrm{N}$. وفي العيّنة التالية يصير $I = ${(ctx.store.hand.s.I + 0.02 * 1.5 * ctx.store.hand.s.e).toFixed(4)}\\,\\mathrm{N}$.`, `The flight log says $u = ${ctx.store.hand.s.u.toFixed(4)}\\,\\mathrm{N}$. At the next sample, $I = ${(ctx.store.hand.s.I + 0.02 * 1.5 * ctx.store.hand.s.e).toFixed(4)}\\,\\mathrm{N}$.`),
          }),
        ],
      },
      {
        id: 'c7-delay', title: L('ضبطٌ مستقر يأخذ في التأرجح', 'A stable tune starts to swing'),
        explain: {
          show: (c, s) => L(`تأخر المرحِّل ${fmtN(c.lastRun?.cfg?.actuator?.delay ?? 0, 2)} s.`, `Relay delay ${fmtN(c.lastRun?.cfg?.actuator?.delay ?? 0, 2)} s.`),
          derive: [
            L('التأخر $\\theta$ يزيد تأخر الطور بمقدار $\\omega\\theta$ عند التردد $\\omega$، ولا يغيّر حجم الإشارة. والحلقة المغلقة تتأرجح بلا انقطاع إذا رجع إليها التصحيح عند ترددٍ ما متأخرًا نصف دورة ($180^\\circ$) بكسبٍ لا يقل عن واحد، فيدفع مع الحركة لا ضدها.', 'A delay $\\theta$ adds phase lag $\\omega\\theta$ at frequency $\\omega$ and does not change the size of the signal. A closed loop swings without end if, at some frequency, the correction comes back half a cycle late ($180^\\circ$) with a gain of at least one, so it pushes with the motion instead of against it.'),
            L('**هامش الطور (phase margin)** $\\varphi_m$: ما ينقص الحلقةَ من تأخر الطور لتبلغ تلك الحال، مقيسًا عند التردد الذي يكون فيه كسب الحلقة واحدًا، ويسمى تردد العبور $\\omega_c$ (rad/s). فإذا زاد التأخر على $\\varphi_m/\\omega_c$ ($\\varphi_m$ بالراديان) فقدت الحلقة استقرارها.', '**Phase margin** $\\varphi_m$: how much more phase lag the loop would need to reach that state, measured at the frequency where the loop gain is one, called the crossover frequency $\\omega_c$ (rad/s). If the delay exceeds $\\varphi_m/\\omega_c$ ($\\varphi_m$ in radians), the loop loses stability.'),
            L('وخفض الكسوب يخفض $\\omega_c$، فيقل تأخر الطور الذي يضيفه $\\theta$ عنده، فيرجع إلى الحلقة هامشٌ. ولذلك يشفي تليينُ الضبط التأرجحَ الذي سببه التأخر. وستقيس هامش الطور بنفسك في الباب الرابع.', 'Lowering the gains lowers $\\omega_c$, so $\\theta$ adds less phase lag there, and the loop gets margin back. That is why softening the tune cures oscillation caused by delay. You will measure phase margin yourself in Part 4.'),
          ],
        },
        beats: [
          predict({
            id: 'delay-swing', askBefore: true,
            say: L('الضبط الحازم ($K_p = 12$، $K_d = 3$) مرةً أخرى، والمرحِّل الجديد يضيف تأخرًا قدره 0.15 s بين الطيار الآلي والمحركات.', 'The crisp tune ($K_p = 12$, $K_d = 3$) again, but the new relay adds a 0.15 s delay between the autopilot and the motors.'),
            setup: () => ({ cfg: { ...relayBase(), actuator: { delay: 0.15 } }, scene: scene({ yMax: 3.6 }) }),
            question: L('ماذا يفعل التأخر؟', 'What will the delay do?'),
            options: [{ id: 'same', text: L('لا أثر يُرى، فما هو إلا 0.15 s', 'No visible effect; it is only 0.15 s') }, { id: 'ring', text: L('تجاوزٌ أكبر، ثم يستقر', 'More overshoot, then it settles') }, { id: 'osc', text: L('يتأرجح ولا يكفّ', 'It swings and does not stop') }],
            outcome: (run) => { const o = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); return o.sustained ? 'osc' : M.peak(run.log).y > 2.35 ? 'ring' : 'same'; },
            reveal: (ctx, run) => { const o = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); return L(`القمة ${M.peak(run.log).y.toFixed(2)} m${o.period ? `، ويتأرجح بدورٍ قدره ${o.period.toFixed(2)} s (نسبة كل قمة إلى سابقتها ${o.ratio.toFixed(2)})` : ''}. وبلا تأخر بلغت قمة الضبط نفسه ${M.peak(flyNow(relayBase()).log).y.toFixed(2)} m.`, `Peak ${M.peak(run.log).y.toFixed(2)} m${o.period ? `, swinging with period ${o.period.toFixed(2)} s (ratio of each peak to the one before ${o.ratio.toFixed(2)})` : ''}. Without the delay, the same tune peaked at ${M.peak(flyNow(relayBase()).log).y.toFixed(2)} m.`); },
          }),
          choice({
            question: L('لماذا يقلب التأخرُ الضبطَ المستقرَّ متأرجحًا؟', 'Why does a delay turn a stable tune into a swinging one?'),
            options: [{ id: 'late', text: L('يصل التصحيح متأخرًا، فيدفع مع الحركة لا ضدها عند تردد التأرجح', 'Corrections arrive late, so at the swing frequency they push with the motion instead of against it') }, { id: 'weaker', text: L('التأخر يُضعف المحرك', 'The delay weakens the motor') }, { id: 'noise', text: L('التأخر يضيف ضجيجًا', 'The delay adds noise') }],
            answer: 'late',
            feedback: (ctx, id) => { if (id !== 'late') return L('انظر في منحنى الدفع: الدفع الواصل بالحجم نفسه، وإنما يصل متأخرًا.', 'Look at the thrust trace: the delivered thrust has the same size; it just arrives late.'); const o = ctx.lastRun ? M.oscillation(ctx.lastRun.log, 2, { t0: 2, minAmp: 0.03 }) : null; const T = o?.period || 1.5; return L(`أصبت. دور التأرجح نحو ${T.toFixed(2)} s، والتأخر 0.15 s جزءٌ منه قدره $0.15/${T.toFixed(2)}$، أي $360^\\circ \\times 0.15/${T.toFixed(2)} \\approx ${(360 * 0.15 / T).toFixed(0)}^\\circ$ من تأخر الطور الزائد، عند التردد نفسه الذي كان الهامش فيه ضيقًا.`, `Right. The swing period is about ${T.toFixed(2)} s, and the 0.15 s delay is a fraction $0.15/${T.toFixed(2)}$ of it, that is $360^\\circ \\times 0.15/${T.toFixed(2)} \\approx ${(360 * 0.15 / T).toFixed(0)}^\\circ$ of extra phase lag, at exactly the frequency where the margin was thin.`); },
          }),
          fly({
            say: L('أعِد الضبط للمرحِّل المتأخر. يبقى تأخرٌ قدره 0.10 s. ابحث عن كسوب تستقر بها الحلقة من جديد.', 'Retune for the delayed relay. A 0.10 s delay remains. Find gains that make the loop settle again.'),
            objective: L('تأخر المرحِّل 0.10 s · القمة دون 2.35 m · الثبات عند $2 \\pm 0.1\\,\\mathrm{m}$ ثانيةً قبل 4 s.', 'Relay delay 0.10 s · peak below 2.35 m · hold $2 \\pm 0.1\\,\\mathrm{m}$ for 1 s before 4 s.'),
            setup: () => ({ cfg: { ...relayBase(), actuator: { delay: 0.1 } }, scene: scene({ yMax: 3.4, arches: [{ t0: 0.5, t1: 8, y: 2.35 }], deadline: 4 }), params: [{ id: 'Kp', min: 2, max: 16, step: 1 }, { id: 'Kd', min: 0, max: 6, step: 0.5 }] }),
            check: (run) => { const pk = M.peak(run.log).y; const hd = M.hold(run.log, 2, 0.1, 1, 4); const ok = pk < 2.35 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? L(`القمة ${pk.toFixed(3)} m، والثبات من ${hd.start.toFixed(2)} s، والتأخر باقٍ.`, `Peak ${pk.toFixed(3)} m, hold from ${hd.start.toFixed(2)} s, with the delay still there.`) : pk >= 2.35 ? L(`بلغت القمة ${pk.toFixed(2)} m فاصطدم بالقوس.`, `The peak reached ${pk.toFixed(2)} m and struck the arch.`) : L('لم يثبت ثانيةً قبل 4 s.', 'It did not hold for 1 s before 4 s.'), marks: hd.ok ? [{ t: hd.start, label: L('الثبات', 'hold'), kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 2, band: 0.1, ceiling: { y: 2.35, t0: 0.5 } }), record: 'control', compare: { r1: 2 },
          }),
        ],
      },
      {
        id: 'c7-repair', title: L('أصلِح برنامج المرحِّل', 'Repair the relay code'),
        explain: {
          show: (c, s) => L(`في التكامل ${sgnN(s.I, 2)} N.`, `The integral holds ${sgnN(s.I, 2)} N.`),
          derive: [
            L('التحديث الصحيح للتكامل: $I \\leftarrow I + h\\,K_i\\,e$. فالتكامل $\\int K_i\\,e\\,dt$ مساحةٌ تحت منحنى $K_i e$، وكل عيّنة تضيف شريطًا عرضه $h$ (s) وارتفاعه $K_i e$ (N/s)، فمساحته $h\\,K_i\\,e$ (N). وهذه طريقة الفرق الأمامي (forward difference) في الكتاب.', 'The correct integral update: $I \\leftarrow I + h\\,K_i\\,e$. The integral $\\int K_i\\,e\\,dt$ is an area under the curve of $K_i e$, and each sample adds a strip of width $h$ (s) and height $K_i e$ (N/s), so its area is $h\\,K_i\\,e$ (N). This is the forward-difference method in the book.'),
            L('فإذا سقط $h$ زاد $I$ في كل عيّنة $K_i e$، أي أسرع من الصواب $1/h$ مرة، وصار $K_i$ الفعلي مرهونًا بسرعة التحديث. ويختفي هذا الخطأ ما دامت الكسوب مضبوطةً على $h$ واحد، ويظهر إذا تغيّر $h$.', 'If $h$ is dropped, $I$ grows by $K_i e$ each sample, $1/h$ times faster than it should, and the effective $K_i$ depends on the update rate. The bug stays hidden as long as the gains are tuned at a single $h$, and it shows when $h$ changes.'),
            L('وهذا الفحص يصلح لكل متحكم رقمي: غيّر $h$، فإن كان التنفيذ صحيحًا لم يكد سلوكه يتغير.', 'This check works for any digital controller: change $h$; if the implementation is correct, its behaviour barely changes.'),
          ],
        },
        vars: (rng) => ({ hT: [0.005, 0.02, 0.04][rng.int(0, 2)] }),
        beats: [
          predict({
            id: 'noh', askBefore: true,
            say: L('برنامج المرحِّل يثبّت العوسق عند 2 m في وجه تيارٍ هابط قدره 2 N. ضُبط على منضدة الاختبار بـ $h = 0.01\\,\\mathrm{s}$ (وأُدخل فيه $K_i = 0.02$). والمعالج الجديد أسرع أربع مرات: $h = 0.0025\\,\\mathrm{s}$. البرنامج نفسه والأرقام نفسها.', 'The relay code holds Kestrel at 2 m against a 2 N downdraft. It was tuned on the test bench with $h = 0.01\\,\\mathrm{s}$ (with $K_i = 0.02$ entered). The new processor is four times faster: $h = 0.0025\\,\\mathrm{s}$. Same code, same numbers.'),
            setup: () => ({ cfg: bugCfg(0.0025), scene: scene({ yMax: 3.6 }) }),
            question: L('ماذا يتغير إذا أسرع المتحكم؟', 'What changes when the controller runs faster?'),
            options: [{ id: 'same', text: L('لا شيء: الكسوب نفسها والطيرة نفسها', 'Nothing: same gains, same flight') }, { id: 'better', text: L('يتحسن قليلًا، فالعيّنات الأسرع خيرٌ دائمًا', 'A little better, since faster sampling is always better') }, { id: 'worse', text: L('يسوء كثيرًا: تجاوزٌ كبير', 'Much worse: a big overshoot') }],
            outcome: (run) => { const pk = M.peak(run.log).y; const base = M.peak(flyNow(bugCfg(0.01)).log).y; return pk > base + 0.3 ? 'worse' : pk < base - 0.05 ? 'better' : 'same'; },
            reveal: (ctx, run) => L(`القمة ${M.peak(run.log).y.toFixed(2)} m عند $h = 0.0025\\,\\mathrm{s}$، و${M.peak(flyNow(bugCfg(0.01)).log).y.toFixed(2)} m عند $h = 0.01\\,\\mathrm{s}$. والمتحكم الصحيح لا يكاد يحس بالتغيير (${M.peak(flyNow(bugCfg(0.01, { bug: null, Ki: 2 })).log).y.toFixed(2)} m و${M.peak(flyNow(bugCfg(0.0025, { bug: null, Ki: 2 })).log).y.toFixed(2)} m). ففي البرنامج شيءٌ مرهون بـ $h$.`, `Peak ${M.peak(run.log).y.toFixed(2)} m at $h = 0.0025\\,\\mathrm{s}$, and ${M.peak(flyNow(bugCfg(0.01)).log).y.toFixed(2)} m at $h = 0.01\\,\\mathrm{s}$. A correct controller barely notices the change (${M.peak(flyNow(bugCfg(0.01, { bug: null, Ki: 2 })).log).y.toFixed(2)} m and ${M.peak(flyNow(bugCfg(0.0025, { bug: null, Ki: 2 })).log).y.toFixed(2)} m). So something in the code depends on $h$.`),
          }),
          choice({
            question: L('هذا التحديث كما شُحن. أيُّ سطرٍ فيه الخطأ؟', 'This is the update as shipped. Which line has the bug?'),
            options: [
              { id: 'e', text: '$e = r - y_m$' }, { id: 'p', text: '$P = K_p\\,e$' },
              { id: 'd', text: '$\\hat v = \\dfrac{T_f\\,\\hat v + y_m - y_{m,prev}}{T_f + h},\\quad D = -K_d\\,\\hat v$' },
              { id: 'i', text: '$I = I + K_i\\,e$' },
            ],
            answer: 'i',
            feedback: (ctx, id) => (id === 'i' ? L('أصبت: على التكامل أن يضيف مساحة شريط عيّنة واحدة، $h\\,K_i\\,e$. وبلا $h$ يكبر $I$ أسرع من الصواب $1/h$ مرة: 400 مرة عند $h = 0.0025\\,\\mathrm{s}$، و100 مرة على المنضدة.', 'Right: the integral must add the area of one sample strip, $h\\,K_i\\,e$. Without $h$, $I$ grows $1/h$ times too fast: 400 times at $h = 0.0025\\,\\mathrm{s}$, and 100 times on the bench.') : id === 'd' ? L('التفاضل يقسم على $(T_f + h)$، فقد حسب حساب دور العيّنة.', 'The derivative divides by $(T_f + h)$, so it already accounts for the sample period.') : L('ليس في هذا السطر زمن، ولا يحتاج إليه.', 'That line has no time in it, and needs none.')),
          }),
          numeric({
            question: L('مع هذا الخطأ، وعند $h = 0.0025\\,\\mathrm{s}$، يعمل $K_i = 0.02$ المكتوب في البرنامج عملَ أيِّ $K_i$ فيزيائي؟', 'With this bug, at $h = 0.0025\\,\\mathrm{s}$, the $K_i = 0.02$ written in the code acts like what physical $K_i$?'),
            value: () => 0.02 / 0.0025, tol: { rel: 0.02 }, unit: 'N/(m·s)',
            hints: () => [L('في البرنامج المعيب: $\\Delta I = K_i^{code}\\,e$ في كل عيّنة. وفي الصحيح: $\\Delta I = h\\,K_i^{phys}\\,e$. ساوِ بينهما.', 'In the buggy code: $\\Delta I = K_i^{code}\\,e$ each sample. In the correct code: $\\Delta I = h\\,K_i^{phys}\\,e$. Set them equal.')],
            solution: () => L('$K_i^{phys} = K_i^{code}/h = 0.02/0.0025 = 8\\,\\mathrm{N/(m\\cdot s)}$. وكان على المنضدة ($h = 0.01\\,\\mathrm{s}$) يساوي 2.', '$K_i^{phys} = K_i^{code}/h = 0.02/0.0025 = 8\\,\\mathrm{N/(m\\cdot s)}$. On the bench ($h = 0.01\\,\\mathrm{s}$) it was 2.'),
          }),
          fly({
            say: L('أُصلح السطر: $I \\leftarrow I + h\\,K_i\\,e$. فصار لـ $K_i$ وحدةٌ فيزيائية، N/(m·s). اختره للمعالج السريع.', 'The line is repaired: $I \\leftarrow I + h\\,K_i\\,e$. Now $K_i$ has a physical unit, N/(m·s). Choose it for the fast processor.'),
            objective: L('البرنامج المصلَح، $h = 0.0025\\,\\mathrm{s}$ · القمة دون 2.3 m · الثبات عند $2 \\pm 0.05\\,\\mathrm{m}$ ثانيتين قبل 8 s.', 'Repaired code, $h = 0.0025\\,\\mathrm{s}$ · peak below 2.3 m · hold $2 \\pm 0.05\\,\\mathrm{m}$ for 2 s before 8 s.'),
            setup: () => ({ cfg: bugCfg(0.0025, { bug: null, Ki: 0.02 }), scene: scene({ band: { half: 0.05 }, yMax: 3, arches: [{ t0: 0.5, t1: 10, y: 2.3 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 10, step: 0.25 }], areaShade: true }),
            check: (run) => { const pk = M.peak(run.log).y; const hd = hold2(run); const ok = pk < 2.3 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? L(`ثبت من ${hd.start.toFixed(2)} s، واستقر $I$ عند ${run.log.at(-1).I.toFixed(2)} N، وهو ما يقابل التيار الهابط (2 N).`, `Held from ${hd.start.toFixed(2)} s, and $I$ settled at ${run.log.at(-1).I.toFixed(2)} N, which matches the downdraft (2 N).`) : pk >= 2.3 ? L(`القمة ${pk.toFixed(2)} m.`, `Peak ${pk.toFixed(2)} m.`) : L(`الخطأ في النافذة الأخيرة ${M.finalError(run.log, 1).toFixed(3)} m: ذاكرة التكامل أضعف من أن تُلغي التيار الهابط في الوقت.`, `Error in the final window ${M.finalError(run.log, 1).toFixed(3)} m: the integral’s memory is too weak to cancel the downdraft in time.`), marks: hd.ok ? [{ t: hd.start, label: L('الثبات', 'hold'), kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 2, band: 0.05 }), record: 'control',
          }),
          numeric({
            record: 'transfer',
            say: (ctx) => L(`حالة جديدة: مرحِّلٌ آخر ما زال يشغّل البرنامج المعيب، و$K_i$ فيه 0.02، وهو يعمل عند $h = ${ctx.vars.hT}\\,\\mathrm{s}$.`, `New case: another relay still runs the buggy code with $K_i$ entered as 0.02, and it runs at $h = ${ctx.vars.hT}\\,\\mathrm{s}$.`),
            question: (ctx) => L(`ما $K_i$ الفيزيائي الذي يطبّقه ذلك المرحِّل عند $h = ${ctx.vars.hT}\\,\\mathrm{s}$؟`, `What physical $K_i$ does that relay apply at $h = ${ctx.vars.hT}\\,\\mathrm{s}$?`),
            value: (ctx) => 0.02 / ctx.vars.hT, tol: { rel: 0.03 }, unit: 'N/(m·s)',
            hints: () => ['$K_i^{phys} = K_i^{code}/h$.'],
            solution: (ctx, v) => `$0.02 / ${ctx.vars.hT} = ${v.toFixed(2)}\\,\\mathrm{N/(m\\cdot s)}$.`,
            after: (ctx) => { const r = flyNow(bugCfg(ctx.vars.hT)); return L(`طيرته: القمة ${M.peak(r.log).y.toFixed(2)} m، والخطأ في النافذة الأخيرة ${M.finalError(r.log, 1).toFixed(3)} m، فذاكرة التكامل فيه ${0.02 / ctx.vars.hT > 2 ? 'أكثر' : 'أقل'} مما كانت على المنضدة.`, `Its flight: peak ${M.peak(r.log).y.toFixed(2)} m, error in the final window ${M.finalError(r.log, 1).toFixed(3)} m, so its integral memory is ${0.02 / ctx.vars.hT > 2 ? 'more' : 'less'} than it was on the bench.`); },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch8', num: 8, title: L('حمولةٌ في موعدها', 'The scheduled pickup'), place: L('شرفة السوق', 'Market ledge'), skill: L('التغذية الأمامية من حمولة معلومة وحدودها، ومنحدر المرجع، ووزن المرجع في الحد التناسبي.', 'Feedforward from a known payload and its limits, setpoint ramps, and setpoint weighting in the proportional term.'),
    missions: [
      {
        id: 'c8-pickup', title: L('طردٌ في موعده', 'A parcel on schedule'),
        explain: {
          show: (c, s) => L(`التغذية الأمامية ${fmtN(s.ff, 2)} N، والتكامل ${sgnN(s.I, 2)} N، والحمولة ${fmtN(s.payload, 2)} kg.`, `Feedforward ${fmtN(s.ff, 2)} N, integral ${sgnN(s.I, 2)} N, payload ${fmtN(s.payload, 2)} kg.`),
          derive: [
            L('**التغذية الأمامية (feedforward)** $u_{ff}$: تضيف إلى الأمر القوة التي تعرفها مقدّمًا، في اللحظة التي تعرفها. وهي هنا وزن الطرد $u_{ff} = m_p\\,g$، حيث $m_p$ كتلة الطرد (kg) و$g = 9.81\\,\\mathrm{m/s^2}$، تُضاف عند الالتقاط.', '**Feedforward** $u_{ff}$: adds to the command the force you know in advance, at the moment you know it. Here it is the parcel weight $u_{ff} = m_p\\,g$, where $m_p$ is the parcel mass (kg) and $g = 9.81\\,\\mathrm{m/s^2}$, added at pickup.'),
            L('ثم لا يبقى على التغذية الراجعة ($P$ و$I$ و$D$) إلا تصحيح ما أخطأ فيه التقدير. فإن صح التقدير بقي $I$ قريبًا من الصفر.', 'Feedback ($P$, $I$ and $D$) then only has to correct what the estimate got wrong. If the estimate is right, $I$ stays near zero.'),
            L('والفرق بينهما في الكتاب: التغذية الراجعة لا تعمل حتى يظهر خطأ، وتقلّل أثر الاضطراب **بالقسمة على عددٍ كبير** (كسب الحلقة)، فلا تبالي كثيرًا بخطأ النموذج. والتغذية الأمامية تعمل قبل ظهور الخطأ، وتقلّله **بطرح مقدارين متساويين**، فإن أخطأ التقدير 20 % بقي 20 % من الاضطراب. وهي خارج الحلقة، فلا تُفقدها استقرارها. ولذلك يُجمع بينهما.', 'The difference between them, in the book: feedback does nothing until an error appears, and it reduces the effect of a disturbance **by dividing by a large number** (the loop gain), so it does not care much about model error. Feedforward acts before the error appears, and reduces it **by subtracting two equal amounts**, so if the estimate is 20 % off, 20 % of the disturbance remains. It is outside the loop, so it cannot make the loop unstable. That is why the two are combined.'),
            L('ويُفصل دفع التحويم $u_0$ (وزن العوسق فارغًا) عن تغذية الحمولة الأمامية، فلا يُفسد تقديرٌ خاطئ للحمولة ضبطَ التحويم.', 'The hover thrust $u_0$ (the weight of the empty Kestrel) is kept separate from the payload feedforward, so a wrong payload estimate never spoils the hover trim.'),
          ],
        },
        beats: [
          fly({
            say: L('عند 2 s يلتقط العوسق طردًا كتلته 0.40 kg من شرفة السوق، وموعده معلوم. التغذية الراجعة وحدها تتركه يهبط، فأضِف عند الالتقاط خطوةً من التغذية الأمامية.', 'At 2 s Kestrel picks up a 0.40 kg parcel from the market ledge, at a known time. Feedback alone lets it sag, so add a feedforward step at the pickup.'),
            objective: L('ابقَ في حدود $2 \\pm 0.1\\,\\mathrm{m}$ طوال الالتقاط (كسوب التغذية الراجعة ثابتة).', 'Stay within $2 \\pm 0.1\\,\\mathrm{m}$ through the pickup (feedback gains fixed).'),
            setup: () => ({ cfg: pickupCfg(), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 10, y: 1.9 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'ff', min: 0, max: 6, step: 0.1, label: L('التغذية الأمامية عند الالتقاط', 'Feedforward at pickup') }], panels: ['height', 'terms', 'thrust'], mutate: pickupMutate }),
            check: (run) => { const lo = M.trough(run.log, { t0: 2 }).y, hi = M.peak(run.log, { t0: 2 }).y; const ok = lo > 1.9 && hi < 2.1; return { ok, msg: ok ? L(`بقي بعد الالتقاط بين ${lo.toFixed(3)} و${hi.toFixed(3)} m. وانتهى $I$ عند ${run.log.at(-1).I.toFixed(2)} N، فلم يبقَ على التغذية الراجعة إلا قليل.`, `After the pickup it stayed between ${lo.toFixed(3)} and ${hi.toFixed(3)} m. $I$ ended at ${run.log.at(-1).I.toFixed(2)} N, so feedback had little left to do.`) : lo <= 1.9 ? L(`هبط إلى ${lo.toFixed(3)} m، واضطر $I$ أن يبني ${run.log.at(-1).I.toFixed(2)} N بعد وقوع الأمر.`, `It sagged to ${lo.toFixed(3)} m, and $I$ had to build ${run.log.at(-1).I.toFixed(2)} N after the fact.`) : L(`ارتفع إلى ${hi.toFixed(3)} m: التغذية الأمامية أكبر من وزن الطرد.`, `It rose to ${hi.toFixed(3)} m: the feedforward is larger than the parcel weight.`) }; },
            coach: () => ({ r1: 2, band: 0.1 }), record: 'control',
          }),
          predict({
            id: 'ff-wrong', askBefore: true,
            say: (ctx) => L('في اليوم التالي كتب كاتب السوق 0.40 kg مرةً أخرى، والطرد أثقل. والتغذية الأمامية ما زالت تضيف عند الالتقاط $0.40 \\times 9.81 = 3.92\\,\\mathrm{N}$.', 'The next day the market clerk writes 0.40 kg again, but the parcel is heavier. The feedforward still adds $0.40 \\times 9.81 = 3.92\\,\\mathrm{N}$ at pickup.'),
            setup: (ctx) => ({ cfg: withMutate(pickupCfg({ mp: ctx.vars.mpTrue, ff: 3.92, duration: 12 }), pickupMutate), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 12, y: 1.9 }] }), panels: ['height', 'terms'] }),
            question: L('ماذا يجري بعد الالتقاط؟', 'What happens after the pickup?'),
            options: [{ id: 'fine', text: L('لا شيء، فالتغذية الأمامية تكفيه', 'Nothing; the feedforward is enough') }, { id: 'recover', text: L('يهبط، ثم يرجعه التكامل $I$ ببطء', 'It sags, then the integral $I$ slowly brings it back') }, { id: 'stay', text: L('يهبط ويبقى منخفضًا أبدًا', 'It sags and stays low for good') }],
            outcome: (run) => { const lo = M.trough(run.log, { t0: 2 }).y; return lo > 1.95 ? 'fine' : Math.abs(M.finalError(run.log, 1)) < 0.06 ? 'recover' : 'stay'; },
            reveal: (ctx, run) => L(`كان الطرد الحقيقي ${ctx.vars.mpTrue.toFixed(2)} kg. هبط العوسق إلى ${M.trough(run.log, { t0: 2 }).y.toFixed(3)} m، ثم كبر $I$ حتى ${run.log.at(-1).I.toFixed(2)} N، وهو قريبٌ من القوة التي لم تُحسب: ${((ctx.vars.mpTrue - 0.4) * G).toFixed(2)} N. فالتغذية الأمامية لا تضيف إلا ما أخبرتَها به.`, `The real parcel was ${ctx.vars.mpTrue.toFixed(2)} kg. Kestrel sagged to ${M.trough(run.log, { t0: 2 }).y.toFixed(3)} m, then $I$ grew to ${run.log.at(-1).I.toFixed(2)} N, close to the force that was not accounted for: ${((ctx.vars.mpTrue - 0.4) * G).toFixed(2)} N. Feedforward only adds what you told it.`),
          }),
          choice({
            question: L('ما الذي لا تصححه التغذية الأمامية أبدًا؟', 'What can feedforward never correct?'),
            options: [{ id: 'unknown', text: L('كل ما لم تُخبَر به: أخطاء التقدير والأحمال غير المتوقعة', 'Anything it was not told about: estimate errors and unexpected loads') }, { id: 'known', text: L('وزن الطرد المعلوم', 'The known parcel weight') }, { id: 'fast', text: L('التغيرات السريعة', 'Fast changes') }],
            answer: 'unknown',
            feedback: (ctx, id) => (id === 'unknown' ? L('أصبت. هي تعمل على الخطة لا على القياس، ولا يرى ما جرى حقًّا إلا التغذية الراجعة، فلا بد منهما معًا.', 'Right. It acts on the plan, not on the measurement. Only feedback sees what actually happened, so you need both.') : id === 'known' ? L('الوزن المعلوم هو أحسن ما تعالجه.', 'The known weight is exactly what it handles best.') : L('بل هي تسبق الخطأ، فأنفع ما تكون في التغيّر السريع المعلوم، كالالتقاط هنا.', 'No: it gets ahead of the error, so it is most useful for a fast, known change, like the pickup here.')),
          }),
        ],
        vars: (rng) => ({ mpTrue: Math.round((0.5 + rng.next() * 0.1) * 100) / 100 }),
      },
      {
        id: 'c8-ramp', title: L('ترفَّق بالقارورة', 'Gentle with the vial'),
        explain: {
          show: (c, s) => L(`المرجع المُشكَّل ${fmtN(s.rEff, 3)} m، والمرجع الخام ${fmtN(s.r, 2)} m. التسارع ${sgnN(s.a, 2)} m/s².`, `Shaped setpoint ${fmtN(s.rEff, 3)} m, raw setpoint ${fmtN(s.r, 2)} m. Acceleration ${sgnN(s.a, 2)} m/s².`),
          derive: [
            L('**المنحدر (ramp)**، ويسميه الكتاب **محدِّد المعدل (rate limiter)**: لا يرى المتحكم المرجع الخام $r$، وإنما يرى مرجعًا مُشكَّلًا $r_{eff}$ يسير نحو $r$ بسرعةٍ لا تزيد على $\\dot r_{\\max}$ (m/s). وفي كل عيّنة:', '**The ramp**, which the book calls a **rate limiter**: the controller does not see the raw setpoint $r$, but a shaped setpoint $r_{eff}$ that moves toward $r$ at a speed no greater than $\\dot r_{\\max}$ (m/s). Each sample:'),
            '$$\\begin{aligned} r_{eff}[k] = r_{eff}[k-1] + \\operatorname{clamp}\\big(&r - r_{eff}[k-1], \\\\ &-\\dot r_{\\max} h,\\ \\dot r_{\\max} h\\big) \\end{aligned}$$',
            L('والدالة $\\operatorname{clamp}(x, a, b)$ تقصر $x$ على المجال من $a$ إلى $b$. أي يقترب $r_{eff}$ من $r$ خطوةً لا تزيد على $\\dot r_{\\max} h$ (m)، و$h$ دور العيّنة (s). و$\\dot r_{\\max} = 0$ في هذه اللعبة معناه قفزةٌ بلا منحدر.', 'The function $\\operatorname{clamp}(x, a, b)$ limits $x$ to the range from $a$ to $b$. So $r_{eff}$ moves toward $r$ by a step no larger than $\\dot r_{\\max} h$ (m), where $h$ is the sample period (s). In this game, $\\dot r_{\\max} = 0$ means a step with no ramp.'),
            L('واتّباع المنحدر لا يحتاج إلا إلى تسارعٍ يسير في أوله وآخره، والقفزة تطلب كل شيء دفعةً واحدة، فيتبعها التشبع أو التجاوز.', 'Following a ramp needs only a gentle acceleration at its start and end. A step asks for everything at once, and saturation or overshoot follows.'),
            L('والمنحدر لا يغيّر إلا مسار المرجع، فتُرَدّ الهبّة كما كانت تُرَدّ. وهذا مذهب الكتاب في **الدرجتين من الحرية (two degrees of freedom)**: اضبط التغذية الراجعة لردّ الاضطراب، ثم شكّل استجابة المرجع وحدها.', 'The ramp changes only the setpoint path, so a gust is rejected exactly as before. This is the book’s **two degrees of freedom** approach: tune the feedback to reject disturbances, then shape the setpoint response on its own.'),
          ],
        },
        beats: [
          fly({
            say: L('لقاحٌ رقيق يصعد من الأرض إلى 3 m، ولا يحتمل تسارعًا فوق $1.6\\,\\mathrm{m/s^2}$. الضبط صالحٌ للاضطرابات فلا تغيّره، وشكّل المرجع.', 'A fragile vaccine climbs from the ground to 3 m and cannot take acceleration above $1.6\\,\\mathrm{m/s^2}$. The tune is fine for disturbances, so do not change it; shape the setpoint instead.'),
            objective: L('أقصى تسارع $\\le 1.6\\,\\mathrm{m/s^2}$ · القمة دون 3.3 m · الثبات عند $3 \\pm 0.1\\,\\mathrm{m}$ ثانيةً قبل 6 s.', 'Peak acceleration $\\le 1.6\\,\\mathrm{m/s^2}$ · peak below 3.3 m · hold $3 \\pm 0.1\\,\\mathrm{m}$ for 1 s before 6 s.'),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 6, Kd: 3, Ki: 0, ramp: 0 }, target: { r0: 3 }, duration: 8 }), scene: scene({ yMax: 3.8, arches: [{ t0: 0.5, t1: 8, y: 3.3 }], deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'ramp', min: 0, max: 3, step: 0.1 }], panels: ['height', 'thrust'] }),
            check: (run) => { const a = M.peakAccel(run.log); const pk = M.peak(run.log).y; const hd = M.hold(run.log, 3, 0.1, 1, 6); const ok = a <= 1.6 && pk < 3.3 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? L(`أقصى تسارع ${a.toFixed(2)} m/s²، والثبات من ${hd.start.toFixed(2)} s.`, `Peak acceleration ${a.toFixed(2)} m/s², hold from ${hd.start.toFixed(2)} s.`) : a > 1.6 ? L(`أقصى تسارع ${a.toFixed(2)} m/s²، فانكسرت القارورة.`, `Peak acceleration ${a.toFixed(2)} m/s², so the vial broke.`) : pk >= 3.3 ? L(`القمة ${pk.toFixed(2)} m.`, `Peak ${pk.toFixed(2)} m.`) : L('بطيء: لم يثبت ثانيةً قبل 6 s.', 'Too slow: it did not hold for 1 s before 6 s.'), marks: hd.ok ? [{ t: hd.start, label: L('الثبات', 'hold'), kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 3, band: 0.1 }), record: 'control', compare: { r1: 3 },
          }),
        ],
      },
      {
        id: 'c8-weight', title: L('وزن المرجع', 'Setpoint weight'),
        explain: {
          show: (c, s) => L(`الحد التناسبي $P = K_p(b\\,r - y_m)$: ${sgnN(s.P, 2)} N.`, `The proportional term $P = K_p(b\\,r - y_m)$: ${sgnN(s.P, 2)} N.`),
          derive: [
            L('**وزن المرجع (setpoint weighting)** $b$: عددٌ بين 0 و1 يحدد كم يرى الحد التناسبي من المرجع: $P = K_p(b\\,r - y_m)$، و$b = 1$ هو الخطأ الصريح $K_p\\,e$. أما التكامل فيبقى على الخطأ الحقيقي $e = r - y_m$، وإلا بقي خطأ دائم.', '**Setpoint weighting** $b$: a number between 0 and 1 that sets how much of the setpoint the proportional term sees: $P = K_p(b\\,r - y_m)$, and $b = 1$ is the plain error $K_p\\,e$. The integral stays on the true error $e = r - y_m$; otherwise a permanent error would remain.'),
            L('في الهبّة يبقى $r$ ثابتًا، فيتغير $P$ بمقدار $-K_p\\,\\Delta y_m$ أيًّا كان $b$: ردّ الاضطراب لا يتأثر.', 'In a gust $r$ stays constant, so $P$ changes by $-K_p\\,\\Delta y_m$ whatever $b$ is: disturbance rejection is not affected.'),
            L('وفي قفزة المرجع لا يقفز $P$ إلا $K_p\\,b\\,\\Delta r$، فتلين الدفعة الأولى ويصغر التجاوز الذي يسوقه $I$. وفي الكتاب: أصغر التجاوز عند $b = 0$، ويكبر بكبر $b$.', 'In a setpoint step, $P$ jumps only by $K_p\\,b\\,\\Delta r$, so the first push is softer and the overshoot driven by $I$ is smaller. In the book: overshoot is smallest at $b = 0$ and grows as $b$ grows.'),
            L('و$b < 1$ يترك في السكون إزاحةً ثابتة في $P$ قدرها $-K_p(1 - b)\\,r$ يحملها $I$، فيبطؤ الاقتراب الأخير.', 'With $b < 1$, at rest there is a constant offset in $P$ of $-K_p(1 - b)\\,r$, which $I$ carries, so the final approach is slower.'),
          ],
        },
        beats: [
          predict({
            id: 'b-gust', askBefore: true,
            say: L('هذا الضبط ($K_p = 8$، $K_i = 3$، $K_d = 3$) يردّ الهبّات ردًّا حسنًا، ويتجاوز 20 % في قفزة المرجع. سنخفض وزن المرجع $b$ من 1.0 إلى 0.5. وتأتي هبّةٌ قدرها 4 N عند 12 s.', 'This tune ($K_p = 8$, $K_i = 3$, $K_d = 3$) rejects gusts well, but overshoots 20 % on a setpoint step. We will lower the setpoint weight $b$ from 1.0 to 0.5. A 4 N gust arrives at 12 s.'),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 3, bw: 0.5 }, target: { r0: 1, steps: [{ t: 1, r: 2 }] }, init: { y: 1 }, duration: 16, disturbances: [{ type: 'gust', t: 12, dur: 0.4, F: 4 }] }), scene: scene({ yMin: 0.4, yMax: 2.6 }), panels: ['height', 'terms'] }),
            question: L('كيف يغيّر الوزن الأخفض استجابة الهبّة؟', 'How does the lower weight change the gust response?'),
            options: [{ id: 'same', text: L('لا يغيّرها', 'It does not change it') }, { id: 'worse', text: L('انخفاضٌ أكبر', 'A bigger dip') }, { id: 'better', text: L('انخفاضٌ أصغر', 'A smaller dip') }],
            outcome: (run) => {
              const base = run.cfg; const ng = JSON.parse(JSON.stringify(base)); ng.disturbances = [];
              const dip = (cfgB) => { const a = flyNow(cfgB).log, b = flyNow({ ...JSON.parse(JSON.stringify(cfgB)), disturbances: [] }).log; return Math.max(...a.map((p, i) => Math.abs(p.y - b[i].y))); };
              const d05 = dip(base), d1 = dip({ ...JSON.parse(JSON.stringify(base)), ctrl: { ...base.ctrl, bw: 1 } });
              return Math.abs(d05 - d1) < 0.002 ? 'same' : d05 > d1 ? 'worse' : 'better';
            },
            reveal: (ctx, run) => { const base = run.cfg; const dip = (c) => { const a = flyNow(c).log, b = flyNow({ ...c, disturbances: [] }).log; return Math.max(...a.map((p, i) => Math.abs(p.y - b[i].y))); }; return L(`أزاحت الهبّة العوسق عن مساره ${(dip(base) * 100).toFixed(2)} cm مع $b = 0.5$، و${(dip({ ...base, ctrl: { ...base.ctrl, bw: 1 } }) * 100).toFixed(2)} cm مع $b = 1$ (كلٌّ مقيسٌ على الطيرة نفسها بلا هبّة). والتجاوز في القفزة ${M.overshoot(run.log, 1, 2, 1).toFixed(1)} % مقابل ${M.overshoot(flyNow({ ...base, ctrl: { ...base.ctrl, bw: 1 } }).log, 1, 2, 1).toFixed(1)} %.`, `The gust pushed Kestrel ${(dip(base) * 100).toFixed(2)} cm off its path with $b = 0.5$, and ${(dip({ ...base, ctrl: { ...base.ctrl, bw: 1 } }) * 100).toFixed(2)} cm with $b = 1$ (each measured against the same flight without the gust). Overshoot on the step: ${M.overshoot(run.log, 1, 2, 1).toFixed(1)} % vs ${M.overshoot(flyNow({ ...base, ctrl: { ...base.ctrl, bw: 1 } }).log, 1, 2, 1).toFixed(1)} %.`); },
          }),
          fly({
            say: L('دورك: ليّن استجابة المرجع بـ $b$. الكسوب باقية، فلا يتغير ردّ الهبّة.', 'Your turn: soften the setpoint response with $b$. The gains stay, so the gust response does not change.'),
            objective: L('قفزة من 1 m إلى 2 m عند 1 s · التجاوز $\\le 8\\,\\%$ · الاستقرار في حدود ±10 cm قبل 6 s.', 'Step from 1 m to 2 m at 1 s · overshoot $\\le 8\\,\\%$ · settle within ±10 cm before 6 s.'),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 3, bw: 1 }, target: { r0: 1, steps: [{ t: 1, r: 2 }] }, init: { y: 1 }, duration: 12 }), scene: scene({ yMin: 0.4, yMax: 2.6, deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'bw', min: 0, max: 1, step: 0.05 }] }),
            check: (run) => { const os = M.overshoot(run.log, 1, 2, 1); const st = M.settling(run.log, 2, 0.1, { t0: 1, window: 1 }); const ok = os <= 8 && st.settled && st.t <= 6; return { ok, msg: ok ? L(`التجاوز ${os.toFixed(1)} %، واستقر عند ${st.t.toFixed(2)} s.`, `Overshoot ${os.toFixed(1)} %, settled at ${st.t.toFixed(2)} s.`) : os > 8 ? L(`التجاوز ${os.toFixed(1)} %.`, `Overshoot ${os.toFixed(1)} %.`) : L(`${st.settled ? `يستقر عند ${st.t.toFixed(2)} s` : 'لا يستقر'}، وهذا بطيء: $b$ الصغير جدًّا يُلقي العمل على $I$.`, `${st.settled ? `It settles at ${st.t.toFixed(2)} s` : 'It does not settle'}, which is too slow: a very small $b$ leaves the work to $I$.`) }; },
            coach: () => ({ r0: 1, r1: 2, band: 0.1 }), record: 'control', compare: { r0: 1, r1: 2 },
          }),
        ],
      },
      {
        id: 'c8-transfer', title: L('طردٌ آخر', 'Another parcel'),
        vars: (rng) => ({ mp: Math.round((0.25 + rng.next() * 0.35) * 100) / 100 }),
        explain: { show: (c, s) => L(`الحمولة ${fmtN(s.payload, 2)} kg.`, `Payload ${fmtN(s.payload, 2)} kg.`), derive: [L('التغذية الأمامية لحمولة معلومة: $u_{ff} = m_p\\,g$، تُضاف في موعد الالتقاط. و$m_p$ بالكيلوغرام و$g = 9.81\\,\\mathrm{m/s^2}$، فالحاصل بالنيوتن.', 'Feedforward for a known payload: $u_{ff} = m_p\\,g$, added at the pickup time. $m_p$ is in kilograms and $g = 9.81\\,\\mathrm{m/s^2}$, so the result is in newtons.')] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => L(`حالة جديدة: الطرد التالي ${ctx.vars.mp.toFixed(2)} kg، يُلتقط عند 2 s.`, `New case: the next parcel is ${ctx.vars.mp.toFixed(2)} kg, picked up at 2 s.`),
            question: L('ما التغذية الأمامية التي تضيفها عند الالتقاط؟', 'What feedforward do you add at the pickup?'),
            value: (ctx) => ctx.vars.mp * G, tol: { rel: 0.04 }, unit: 'N',
            hints: () => [L('وزن الطرد $m_p\\,g$.', 'The parcel weight $m_p\\,g$.')],
            solution: (ctx, v) => `$${ctx.vars.mp} \\times 9.81 = ${v.toFixed(2)}\\,\\mathrm{N}$.`,
          }),
          fly({
            say: L('طِر برقمك.', 'Fly it with your number.'),
            objective: L('ابقَ في حدود $2 \\pm 0.1\\,\\mathrm{m}$ طوال الالتقاط.', 'Stay within $2 \\pm 0.1\\,\\mathrm{m}$ through the pickup.'),
            setup: (ctx) => ({ cfg: pickupCfg({ mp: ctx.vars.mp }), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 10, y: 1.9 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'ff', min: 0, max: 8, step: 0.1, label: L('التغذية الأمامية عند الالتقاط', 'Feedforward at pickup') }], mutate: pickupMutate }),
            check: (run) => { const lo = M.trough(run.log, { t0: 2 }).y, hi = M.peak(run.log, { t0: 2 }).y; const ok = lo > 1.9 && hi < 2.1; return { ok, msg: ok ? L(`بقي بعد الالتقاط بين ${lo.toFixed(3)} و${hi.toFixed(3)} m.`, `After the pickup it stayed between ${lo.toFixed(3)} and ${hi.toFixed(3)} m.`) : lo <= 1.9 ? L(`هبط بعد الالتقاط إلى ${lo.toFixed(3)} m: التغذية الأمامية أقل من وزن الطرد.`, `After the pickup it sagged to ${lo.toFixed(3)} m: the feedforward is less than the parcel weight.`) : L(`ارتفع بعد الالتقاط إلى ${hi.toFixed(3)} m: التغذية الأمامية أكبر من وزن الطرد.`, `After the pickup it rose to ${hi.toFixed(3)} m: the feedforward is larger than the parcel weight.`) }; },
            coach: () => ({ r1: 2, band: 0.1 }),
          }),
        ],
      },
    ],
  },
];
void bridge; void cfgDiff;
