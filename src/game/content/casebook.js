// Casebook: “Kestrel is low”. Three flights, one symptom, three causes — a persistent load the
// controller cannot cancel without memory, a motor that cannot supply the force, and an altimeter
// that reads high. Experiments return real flight data; which experiment separates the causes is
// computed from the simulations, not written in.

import { h, clear } from '../../ui/dom.js';
import { choice, continueBtn } from '../../ui/beats.js';
import { diagnose } from './ch05-08.js';
import { drone, M, flyNow, fmtN } from './common.js';
import { PAL } from '../../ui/world.js';
import { L } from '../../i18n.js';

const G = 9.81;
export const DIAG_UMAX = 12;
export const DIAG_PARCEL = Math.round(((DIAG_UMAX + 0.06) / G - 1) * 1000) / 1000;   // weight just over the motor limit

export function caseCfg(id, extraLoad = 0) {
  const base = { target: { r0: 2 }, init: { y: 2, Fmatch: true }, duration: 10, params: { payload: DIAG_PARCEL } };
  const add = extraLoad ? { schedule: [{ t: 5, path: 'params.payload', value: DIAG_PARCEL + extraLoad / G, label: L(`عُلِّق ثقل ${extraLoad} N`, `+${extraLoad} N hung on`) }] } : {};
  if (id === 'load') return drone({ ...base, ...add, ctrl: { Kp: 4, Kd: 2, Ki: 0 } });
  if (id === 'limit') return drone({ ...base, ...add, ctrl: { Kp: 4, Kd: 2, Ki: 1, aw: 'conditional' }, params: { ...base.params, uMax: DIAG_UMAX } });
  return drone({ ...base, ...add, ctrl: { Kp: 4, Kd: 2, Ki: 1 }, sensor: { bias: 0.3 } });
}

// Experiments: each returns { cls, text } computed from flights.
export const EXPERIMENTS = [
  {
    id: 'trusted', label: L('قراءة ارتفاعٍ موثوقة', 'Trusted height reading'), cost: 1,
    run(cfg, run, fv) {
      const lg = run.log, tail = lg.filter((p) => p.t >= 7);
      const off = tail.reduce((a, p) => a + (p.ym - p.y), 0) / tail.length;
      const y = tail.reduce((a, p) => a + p.y, 0) / tail.length, ym = tail.reduce((a, p) => a + p.ym, 0) / tail.length;
      if (fv) { fv.o.showMeasured = true; fv.o.alwaysMeasured = true; fv.dirty = true; }
      return Math.abs(off) > 0.05
        ? { cls: 'reads-high', text: L(`مقياس المدى الموثوق ${fmtN(y, 2)} m، ومقياس الارتفاع ${fmtN(ym, 2)} m: يقرأ مقياس الارتفاع أعلى من الحقيقة بـ ${fmtN(off, 2)} m، فيظن الطيار الآلي أن العوسق على الضوء.`, `Trusted rangefinder ${fmtN(y, 2)} m, altimeter ${fmtN(ym, 2)} m: the altimeter reads ${fmtN(off, 2)} m higher than the truth, so the autopilot believes Kestrel is on the light.`) }
        : { cls: 'agrees', text: L(`مقياس المدى الموثوق ${fmtN(y, 2)} m، ومقياس الارتفاع ${fmtN(ym, 2)} m: يتفقان. فالعوسق منخفضٌ حقًّا، والطيار الآلي يعلم ذلك.`, `Trusted rangefinder ${fmtN(y, 2)} m, altimeter ${fmtN(ym, 2)} m: they agree. Kestrel really is low, and the autopilot knows it.`) };
    },
  },
  {
    id: 'limit', label: L('افحص حدّ الدفع', 'Inspect the thrust limit'), cost: 1,
    run(cfg, run, fv) {
      const tail = run.log.filter((p) => p.t >= 7);
      const frac = tail.filter((p) => p.sat).length / tail.length;
      const req = tail.reduce((a, p) => a + p.uRaw, 0) / tail.length;
      if (fv) { fv.o.panels = ['height', 'thrust']; fv.o.gauge = true; fv.toggleScope(true); fv.dirty = true; }
      const lim = run.cfg.params.uMax ?? 20;
      return frac > 0.5
        ? { cls: 'pinned', text: L(`طلب المتحكم ${fmtN(req, 2)} N، والمحرك لا يعطي فوق ${fmtN(lim, 1)} N: بقي عند حدّه ${(frac * 100).toFixed(0)} % من آخر 3 s.`, `The controller requested ${fmtN(req, 2)} N, but the motor gives at most ${fmtN(lim, 1)} N: it stayed at its limit for ${(frac * 100).toFixed(0)} % of the last 3 s.`) }
        : { cls: 'free', text: L(`طلب المتحكم ${fmtN(req, 2)} N، وهو دون حدّ ${fmtN(lim, 1)} N: في المحرك فضلُ قوة.`, `The controller requested ${fmtN(req, 2)} N, under the ${fmtN(lim, 1)} N limit: the motor has force to spare.`) };
    },
  },
  {
    id: 'load', label: L('علِّق ثقلًا معلومًا 1.5 N عند 5 s', 'Hang on a known 1.5 N weight at 5 s'), cost: 2,
    run(cfg, run, fv, id) {
      const caseId = id ?? cfg.meta?.caseId;
      const r = flyNow(caseCfg(caseId, 1.5));
      const lg = r.log;
      const before = 2 - M.at(lg, 4.9).y;
      const after = 2 - lg.at(-1).y;
      const slope = (M.at(lg, 10).y - M.at(lg, 8).y) / 2;
      if (fv) { fv.o.compare = () => [{ log: lg, color: '#c9a7ff', dash: [6, 4], label: L('مع ثقل 1.5 N', 'with +1.5 N') }]; fv.dirty = true; }
      if (slope < -0.02) return { cls: 'sinks', text: L(`بعد الثقل ظل العوسق يهبط بسرعة ${(-slope * 100).toFixed(1)} cm/s ولم يستقر (${fmtN(lg.at(-1).y, 2)} m عند 10 s).`, `After the weight, Kestrel kept sinking at ${(-slope * 100).toFixed(1)} cm/s and never settled (${fmtN(lg.at(-1).y, 2)} m at 10 s).`) };
      if (Math.abs(after - before) < 0.04) return { cls: 'unchanged', text: L(`انخفض ثم عاد: كان دون الهدف بـ ${fmtN(before, 2)} m قبل الثقل، و${fmtN(after, 2)} m بعده. فقد ألغى المتحكم الحمل الجديد.`, `It dipped and came back: ${fmtN(before, 2)} m below the target before the weight, ${fmtN(after, 2)} m after. The controller cancelled the new load.`) };
      return { cls: 'lower', text: L(`استقر أدنى: كان دون الهدف بـ ${fmtN(before, 2)} m قبل الثقل، و${fmtN(after, 2)} m بعده، أي ${fmtN(after - before, 3)} m زيادةً لـ 1.5 N، فصلابة الحلقة ${fmtN(1.5 / (after - before), 1)} N/m.`, `It settled lower: ${fmtN(before, 2)} m below the target before the weight, ${fmtN(after, 2)} m after. That is ${fmtN(after - before, 3)} m more for 1.5 N, so the loop stiffness is ${fmtN(1.5 / (after - before), 1)} N/m.`) };
    },
  },
];

export const CAUSES = [
  { id: 'load', text: L('حملٌ دائم لا يقدر المتحكم على إلغائه (يحتاج إلى الفعل التكاملي)', 'A persistent load the controller cannot cancel (it needs integral action)') },
  { id: 'limit', text: L('المحرك لا يقدر على القوة المطلوبة', 'The motor cannot supply the required force') },
  { id: 'sensor', text: L('مقياس الارتفاع يقرأ أعلى من الحقيقة', 'The altimeter reads higher than the truth') },
];

// Which experiments give three different observations for the three causes?
export function separatingExperiments() {
  return EXPERIMENTS.filter((ex) => {
    const cls = CAUSES.map((c) => { const cfg = caseCfg(c.id); return ex.run(cfg, flyNow(cfg), null, c.id).cls; });
    return new Set(cls).size === CAUSES.length;
  }).map((ex) => ex.id);
}

const WHY = {
  load: (run) => L(`بالتناسبي والتفاضلي وحدهما لا يحمل وزنَ الطرد الزائد (${fmtN(DIAG_PARCEL * G, 2)} N) إلا الحدُّ التناسبي $P = K_p\\,e$، ولا يكون $P$ إلا مع خطأ، فاستقر العوسق دون الهدف بـ ${fmtN(2 - run.log.at(-1).y, 2)} m. والتكامل يزيل هذا الخطأ.`, `With proportional and derivative only, the extra parcel weight (${fmtN(DIAG_PARCEL * G, 2)} N) can be carried only by the proportional term $P = K_p\\,e$, and $P$ exists only with an error, so Kestrel settled ${fmtN(2 - run.log.at(-1).y, 2)} m below the target. The integral removes this error.`),
  limit: (run) => L(`الطرد يرفع الوزن إلى ${fmtN((1 + DIAG_PARCEL) * G, 2)} N، فوق حدّ المحرك ${DIAG_UMAX} N. ولا يُصلح ذلك ضبطٌ: خفِّف الحمل أو ركّب محركًا أقوى.`, `The parcel brings the weight to ${fmtN((1 + DIAG_PARCEL) * G, 2)} N, above the ${DIAG_UMAX} N motor limit. No tuning can fix that: lighten the load or fit a stronger motor.`),
  sensor: (run) => L(`مقياس الارتفاع يقرأ أعلى من الحقيقة بـ 0.30 m، فيمسك المتحكم القراءةَ على الضوء، والطائرة الحقيقية دونها بـ ${fmtN(2 - run.log.at(-1).y, 2)} m. أعِد معايرة الحساس، فإعادة الضبط لا تنفع.`, `The altimeter reads 0.30 m higher than the truth, so the controller holds the reading on the light, and the real drone sits ${fmtN(2 - run.log.at(-1).y, 2)} m below it. Recalibrate the sensor; retuning cannot help.`),
};

function caseBeat(slot) {
  return diagnose({
    caseOf: (ctx) => { const id = ctx.vars.order[slot]; const cfg = caseCfg(id); cfg.meta = { caseId: id }; return { id, cfg, why: WHY[id] }; },
    say: (ctx) => L(`الحالة ${slot + 1} من 3. يقول أهل القرية باللاسلكي: «العوسق منخفضٌ مرة أخرى». والطائرة والطرد والضوء على 2 m كما كانت. أهو المتحكم، أم المحرك، أم الحساس؟`, `Case ${slot + 1} of 3. The villagers radio: “Kestrel is low again.” Same drone, same parcel, same light at 2 m. Is it the controller, the motor, or the sensor?`),
    experiments: EXPERIMENTS.map((ex) => ({ ...ex, run: (cfg, run, fv) => ex.run(cfg, run, fv, cfg.meta.caseId) })),
    causes: CAUSES,
  });
}

export const CASEBOOK = {
  id: 'casebook', num: null, title: L('دفتر الحالات: العوسق منخفض', 'Casebook: Kestrel is low'), place: L('مركز الحرّاس', 'Ranger station'), skill: L('التفريق بين قياسٍ خاطئ وحركةٍ حقيقية، وبين قوةٍ دائمة وحدود المشغِّل، بأصغر تجربةٍ تفصل بينها.', 'Telling a wrong measurement from real motion, and a persistent force from actuator limits, with the smallest experiment that separates them.'),
  missions: [
    {
      id: 'cb-low', title: L('ثلاث طيرات منخفضة', 'Three low flights'),
      vars: (rng) => { const o = ['load', 'limit', 'sensor']; for (let i = o.length - 1; i > 0; i--) { const j = rng.int(0, i); [o[i], o[j]] = [o[j], o[i]]; } return { order: o }; },
      explain: {
        show: () => L('عَرَضٌ واحد وثلاث آليات. وكل تجربة تقيس شيئًا غير ما تقيسه أختاها: ما يقوله الحساس قياسًا إلى الحقيقة، وهل المحرك عند حدّه، وكيف تجيب الحلقة عن تغيّرٍ معلوم.', 'One symptom, three mechanisms. Each experiment measures something the other two do not: what the sensor says compared with the truth, whether the motor is at its limit, and how the loop responds to a known change.'),
        derive: [
          L('حملٌ دائم $l$ بلا تكامل: في الحالة المستقرة يزول الحد التفاضلي، فلا يحمل الحملَ إلا $K_p\\,e = l$، فالخطأ الدائم $e = l/K_p$. وحملٌ معلوم زائد $\\Delta l$ يزيده $\\Delta l/K_p$: تغيّرٌ محدود متناسب، ومنه تقرأ صلابة الحلقة $K_p = \\Delta l/\\Delta e$.', 'Persistent load $l$ with no integral: at steady state the derivative term vanishes, so only $K_p\\,e = l$ carries the load, and the steady error is $e = l/K_p$. An extra known load $\\Delta l$ increases it by $\\Delta l/K_p$: a finite, proportional change, from which you read the loop stiffness $K_p = \\Delta l/\\Delta e$.'),
          L('حدّ المشغِّل: القوة المطلوبة فوق $u_{\\max}$، فلا يبقى للمتحكم فضلُ قوة، وكل حملٍ زائد يُهبط الطائرة هبوطًا مطّردًا.', 'Actuator limit: the required force is above $u_{\\max}$, so the controller has no force to spare, and any extra load makes the drone sink steadily.'),
          L('انحياز الحساس $\\beta$: تسوق الحلقة القراءةَ $y_m = y + \\beta$ إلى الهدف، فتقع الحقيقة دونه بـ $\\beta$. ومع التكامل يُلغى الحمل الزائد ويبقى الخطأ $\\beta$ كما كان.', 'Sensor bias $\\beta$: the loop drives the reading $y_m = y + \\beta$ to the target, so the truth sits $\\beta$ below it. With the integral, an extra load is cancelled and the error stays $\\beta$ as before.'),
        ],
      },
      beats: [
        caseBeat(0), caseBeat(1), caseBeat(2),
        choice({
          record: 'transfer',
          say: L('عدنا إلى المركز. يريد الحارس تجربةً واحدة للمرة القادمة، قبل أن يصعد أحدٌ إلى المرحِّل.', 'Back at the station. The ranger wants one test for next time, before anyone climbs to the relay.'),
          question: L('أيُّ تجربةٍ واحدة كانت تفرّق بين الأسباب الثلاثة وحدها؟', 'Which single experiment would have told all three causes apart on its own?'),
          options: EXPERIMENTS.map((e) => ({ id: e.id, text: e.label })).concat([{ id: 'none', text: L('لا شيء منها: لا بد من تجربتين في الأقل', 'None of them: at least two experiments are needed') }]),
          answer: () => { const s = separatingExperiments(); return s.length ? s : ['none']; },
          feedback: (ctx, id, ans) => (ans.includes(id) ? L('نعم. أمام حملٍ زائد معلوم تجيب الآليات الثلاث أجوبةً مختلفة: هبوطٌ زائد متناسب (لا تكامل)، أو هبوطٌ مطّرد (لا فضل في المحرك)، أو عودةٌ كاملة (التكامل يلغي الحمل ويبقى انحياز الحساس).', 'Yes. Faced with a known extra load, the three mechanisms respond differently: a proportional extra sag (no integral), steady sinking (no force to spare in the motor), or full recovery (the integral cancels the load while the sensor bias remains).') : id === 'trusted' ? L('القراءة الموثوقة تفرز حالة الحساس، وحالتا الحمل والحد قراءتاهما متفقتان.', 'The trusted reading picks out the sensor case, but the load and limit cases both show agreeing readings.') : id === 'limit' ? L('فحص الحد يفرز حالة المحرك، وحالتا الحمل والحساس في محركيهما فضلُ قوة.', 'The limit check picks out the motor case, but in the load and sensor cases the motor has force to spare.') : L('انظر فيما أظهرته كل تجربة في الحالات الثلاث.', 'Look at what each experiment showed in the three cases.')),
        }),
      ],
    },
  ],
};
void h; void clear; void continueBtn; void PAL;
