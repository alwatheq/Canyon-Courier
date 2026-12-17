// فصول المنهج المبني على كتاب أوستروم وهاغلوند (PID Controllers: Theory, Design, and Tuning، 1995).
// كل فصل هنا يفترض المشتقة والتكامل لا غير، ويعلّم كل أداة قبل أن يسأل عنها.

import { h } from '../../ui/dom.js';
import { fly, predict, choice, numeric, info, bridge } from '../../ui/beats.js';
import { scene, M, fmtN } from './common.js';
import { L } from '../../i18n.js';

const tx = String.raw;
const FONT = '12px "IBM Plex Sans Arabic", system-ui';
const lesson = (say, paras, extra = {}) => info({ say, body: () => paras.map((p) => h('p.lesson', {}, p)), ...extra });

// ---- الفصل التمهيدي: صندوق الدواء والخزان -----------------------------------------------------------
// الصندوق المسخَّن: الحرارة المستقرة T2 = Ta + u·R2a. مع Ta = −6 °C و R2a = 0.5 K/W يحتاج 15 °C إلى 42 W.
const CASE = { C1: 20, C2: 60, R12: 0.4, R2a: 0.5, Ta: -6, uMin: 0, uMax: 60 };
const R0 = 15;
const WIND = [{ type: 'load', t0: 200, F: 6 }];   // ريح الليل تسرق 6 W من الصندوق بعد 200 s
function caseCfg(ctrl = {}, extra = {}) {
  return { plant: 'thermal', params: { ...CASE }, ctrl: { Kp: 0, Ki: 0, Kd: 0, h: 0.5, hoverBias: 0, ...ctrl }, target: { r0: R0 }, init: { y: CASE.Ta, T1: CASE.Ta }, duration: 400, physicsDt: 0.05, fineDt: 0.5, sensor: { noise: 0 }, seed: 1, ...extra };
}
const caseScene = (o = {}) => scene({ time: 'night', band: { half: 0.5 }, yMin: -8, yMax: 22, ...o });
const tailOf = (run, t0) => run.log.filter((p) => p.t >= t0);
const switches = (log) => { let n = 0; for (let i = 1; i < log.length; i++) if (log[i].u !== log[i - 1].u) n++; return n; };
const POWER = [{ id: 'u0', name: L('قدرة المسخّن الثابتة', 'Constant heater power'), label: L('قدرة المسخّن الثابتة', 'Constant heater power'), unit: 'W', min: 0, max: 60, step: 0.5 }];
const HYST = [{ id: 'relayHyst', name: L('هامش التبديل', 'Switching margin'), label: L('هامش التبديل', 'Switching margin'), unit: 'K', min: 0, max: 2, step: 0.05 }];

// الخزان: منظومة رتبة أولى خالصة K/(1+sT)، والمدخل خطوة إلى u = 1 عند t = 0.
function tankCfg(K, T, extra = {}) {
  return { plant: 'process', params: { K, T, n: 1, uMin: 0, uMax: 1.5 }, ctrl: { Kp: 0, Ki: 0, Kd: 0, h: 0.05, hoverBias: 0, ff: 1 }, target: { r0: K }, init: { y: 0 }, duration: Math.max(12, Math.ceil(6 * T)), seed: 1, ...extra };
}
const tankScene = (K) => scene({ time: 'day', band: false, yMin: -0.1 * K, yMax: 1.25 * K });
const t63 = (log, K) => M.crossing(log, 0.632 * K)?.t ?? NaN;

export const F1 = {
  id: 'f1', num: 0, title: L('قبل الإقلاع: ما التحكم؟', 'Before take-off: what is control?'), place: L('ورشة صاحب القنديل', 'The lantern keeper\'s workshop'),
  skill: L('الحلقة المفتوحة والمغلقة، والتحكم بالتشغيل والإطفاء، والمعادلة التفاضلية، ومنظومة الرتبة الأولى بكسبها الساكن وثابتها الزمني.', 'Open and closed loops, on–off control, the differential equation, and the first-order system with its static gain and time constant.'),
  missions: [
    {
      id: 'f1-open', title: L('الحلقة المفتوحة', 'The open loop'),
      outro: L('عرفتَ لماذا لا يكفي أن تحسب الأمر مرة واحدة: العالم يتغير بعد أن تحسب.', 'You now know why computing the command once is not enough: the world changes after you compute it.'),
      explain: {
        show: (c, s) => L(tx`حرارة الصندوق ${fmtN(s.y, 2)} °C، والمسخّن يعطي $u = ${(s.u ?? 0).toFixed(1)}\,\mathrm{W}$ مهما كانت الحرارة.`, tx`Box temperature ${fmtN(s.y, 2)} °C, and the heater gives $u = ${(s.u ?? 0).toFixed(1)}\,\mathrm{W}$ whatever the temperature.`),
        derive: [
          L(tx`**الصندوق في السكون.** الحرارة تدخل من المسخّن بقدرة $u$ وتخرج إلى هواء الليل بقدرة تتناسب مع الفرق: $\frac{T_2 - T_a}{R}$، حيث $T_a = -6\,^{\circ}\mathrm{C}$ حرارة الهواء و$R = 0.5\,\mathrm{K/W}$ «مقاومة» الجدار للحرارة. إذا سكنت الحرارة تساوى الداخل والخارج: $$u = \frac{T_2 - T_a}{R} \quad\Longrightarrow\quad T_2 = T_a + R\,u.$$`, tx`**The box at rest.** Heat enters from the heater at power $u$ and leaves to the night air at a rate proportional to the difference: $\frac{T_2 - T_a}{R}$, where $T_a = -6\,^{\circ}\mathrm{C}$ is the air temperature and $R = 0.5\,\mathrm{K/W}$ is the wall’s “resistance” to heat. When the temperature is at rest, what comes in equals what goes out: $$u = \frac{T_2 - T_a}{R} \quad\Longrightarrow\quad T_2 = T_a + R\,u.$$`),
          L(tx`فلـ $15\,^{\circ}\mathrm{C}$: $u = \frac{15 - (-6)}{0.5} = 42\,\mathrm{W}$. هذا **تحكم بالحلقة المفتوحة** (open-loop control): أمر محسوب مسبقًا من نموذج، لا ينظر إلى القياس.`, tx`So for $15\,^{\circ}\mathrm{C}$: $u = \frac{15 - (-6)}{0.5} = 42\,\mathrm{W}$. This is **open-loop control**: a command computed in advance from a model, which does not look at the measurement.`),
          L(tx`**عيبه**: إذا سرقت الريح $6\,\mathrm{W}$ صار الداخل $42 - 6 = 36\,\mathrm{W}$، فتنزل الحرارة إلى $-6 + 0.5 \times 36 = 12\,^{\circ}\mathrm{C}$، والمسخّن لا يدري. كل خطأ في النموذج أو اضطراب غير محسوب يظهر كاملًا في المخرج.`, tx`**Its flaw**: if the wind steals $6\,\mathrm{W}$, the input becomes $42 - 6 = 36\,\mathrm{W}$, so the temperature falls to $-6 + 0.5 \times 36 = 12\,^{\circ}\mathrm{C}$, and the heater does not know. Every model error or unaccounted disturbance shows up in full at the output.`),
        ],
      },
      beats: [
        lesson(L('مرحبًا في الورشة. قبل أن يطير العوسق، تعلّم الفكرة التي بُني عليها كل ما بعدها.', 'Welcome to the workshop. Before Kestrel flies, learn the idea that everything after it is built on.'), [
          L(tx`**التحكم** (control): أن تجعل كمية تتبع قيمة تريدها، بتعديل شيء تقدر عليه. هنا: صندوق يحمل دواءً يجب أن يبقى على $15\,^{\circ}\mathrm{C}$ في ليلة حرارتها $-6\,^{\circ}\mathrm{C}$، وفي يدك مسخّن قدرته من $0$ إلى $60\,\mathrm{W}$.`, tx`**Control**: making a quantity follow a value you want, by adjusting something you can act on. Here: a box carrying medicine that must stay at $15\,^{\circ}\mathrm{C}$ on a night at $-6\,^{\circ}\mathrm{C}$, and in your hand a heater whose power goes from $0$ to $60\,\mathrm{W}$.`),
          L(tx`ثلاث كلمات تلازمك في اللعبة كلها: **المخرج** (output) $y$: ما نريد ضبطه، وهو هنا حرارة الصندوق. **المرجع** (setpoint) $r$: القيمة المطلوبة، $15\,^{\circ}\mathrm{C}$. **إشارة التحكم** (control signal) $u$: ما نغيّره، وهو قدرة المسخّن بالواط.`, tx`Three words stay with you through the whole game. The **output** $y$: what we want to regulate, here the box temperature. The **setpoint** $r$: the desired value, $15\,^{\circ}\mathrm{C}$. The **control signal** $u$: what we change, here the heater power in watts.`),
          L(tx`والمنظومة التي نتحكم فيها اسمها **العملية** (process). العملية لا تستجيب فورًا: الصندوق يحتاج دقائق ليسخن. سترى ذلك الآن.`, tx`The system we control is called the **process**. The process does not respond instantly: the box needs minutes to warm up. You will see that now.`),
        ]),
        fly({
          say: L(tx`اختر قدرة ثابتة للمسخّن تُبقي الصندوق على $15\,^{\circ}\mathrm{C}$. لا قياس ولا تصحيح: قدرة واحدة طوال الليل.`, tx`Choose a constant heater power that keeps the box at $15\,^{\circ}\mathrm{C}$. No measurement and no correction: one power all night.`),
          objective: L(tx`ابقَ في $15 \pm 0.5\,^{\circ}\mathrm{C}$ من $300\,\mathrm{s}$ إلى $400\,\mathrm{s}$.`, tx`Stay within $15 \pm 0.5\,^{\circ}\mathrm{C}$ from $300\,\mathrm{s}$ to $400\,\mathrm{s}$.`),
          setup: () => ({ cfg: caseCfg({ hoverBias: 30 }), scene: caseScene(), params: POWER, panels: ['height', 'thrust'], showMeasured: false }),
          check: (run) => { const t = tailOf(run, 300); const ok = t.every((p) => Math.abs(p.y - R0) <= 0.5); const end = run.log.at(-1).y; return { ok, msg: ok ? L(tx`استقر الصندوق على ${end.toFixed(2)} °C بقدرة $${run.cfg.ctrl.hoverBias}\,\mathrm{W}$.`, tx`The box settled at ${end.toFixed(2)} °C with a power of $${run.cfg.ctrl.hoverBias}\,\mathrm{W}$.`) : L(`انتهى الصندوق على ${end.toFixed(2)} °C. ${end < R0 ? 'القدرة أقل من اللازم.' : 'القدرة أكثر من اللازم.'} افتح «اشرح لي هذه الطيرة ← الاشتقاق» لتحسبها.`, `The box ended at ${end.toFixed(2)} °C. ${end < R0 ? 'The power is too low.' : 'The power is too high.'} Open “Explain this flight → Derivation” to compute it.`) }; },
          record: 'control', deliver: false,
        }),
        predict({
          id: 'open-wind', askBefore: true,
          say: L(tx`القدرة نفسها، $42\,\mathrm{W}$. غير أنّ ريحًا باردة تهب عند $200\,\mathrm{s}$ فتسرق $6\,\mathrm{W}$ من الصندوق.`, tx`The same power, $42\,\mathrm{W}$. But a cold wind blows at $200\,\mathrm{s}$ and steals $6\,\mathrm{W}$ from the box.`),
          setup: () => ({ cfg: caseCfg({ hoverBias: 42 }, { disturbances: WIND }), scene: caseScene(), panels: ['height', 'thrust'], showMeasured: false }),
          question: L('ماذا يفعل المسخّن حين تهب الريح؟', 'What does the heater do when the wind blows?'),
          options: [{ id: 'same', text: L('لا شيء: يبقى على 42 W، فتنزل الحرارة', 'Nothing: it stays at 42 W, so the temperature falls') }, { id: 'more', text: L('يزيد قدرته فتبقى الحرارة 15 °C', 'It raises its power, so the temperature stays at 15 °C') }, { id: 'less', text: L('يُنقص قدرته', 'It lowers its power') }],
          outcome: (run) => { const u = tailOf(run, 250).map((p) => p.u); return u.every((x) => Math.abs(x - 42) < 1e-6) ? 'same' : u.at(-1) > 42 ? 'more' : 'less'; },
          reveal: (ctx, run) => L(tx`ظل المسخّن على $42\,\mathrm{W}$، ونزل الصندوق إلى ${run.log.at(-1).y.toFixed(2)} °C. الحلقة المفتوحة لا ترى الريح.`, tx`The heater stayed at $42\,\mathrm{W}$, and the box fell to ${run.log.at(-1).y.toFixed(2)} °C. An open loop does not see the wind.`),
        }),
        choice({
          question: L('ما الذي ينقص هذا المتحكم ليصمد أمام الريح؟', 'What does this controller lack to stand up to the wind?'),
          options: [{ id: 'feedback', text: L('أن يقيس الحرارة ويقارنها بالمرجع، ثم يصحح القدرة', 'Measuring the temperature, comparing it with the setpoint, then correcting the power') }, { id: 'power', text: L('مسخّن أقوى', 'A stronger heater') }, { id: 'model', text: L('حساب أدق للقدرة الثابتة', 'A more accurate calculation of the constant power') }],
          answer: 'feedback',
          feedback: (ctx, id) => (id === 'feedback' ? L(tx`نعم. هذه **التغذية الراجعة** (feedback): يُقاس المخرج ويُرجَع إلى المتحكم. وحينئذ تصير الحلقة **مغلقة** (closed loop).`, tx`Yes. This is **feedback**: the output is measured and fed back to the controller. The loop is then **closed** (closed loop).`) : id === 'power' ? L('المسخّن الأقوى لا يعرف متى يزيد. القدرة الثابتة تبقى ثابتة.', 'A stronger heater does not know when to increase. A constant power stays constant.') : L('الحساب الأدق يصيب في ليلة بلا ريح، ويخطئ حين يتغير شيء لم تحسبه.', 'A more accurate calculation is right on a night without wind, and wrong when something changes that you did not account for.')),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'f1-onoff', title: L('التشغيل والإطفاء', 'On–off control'),
      explain: {
        show: (c, s) => L(tx`الخطأ $e = ${(s.e ?? 0).toFixed(2)}\,\mathrm{K}$، والمسخّن ${s.u > 0 ? 'يعمل بكامل قدرته' : 'مطفأ'}.`, tx`The error is $e = ${(s.e ?? 0).toFixed(2)}\,\mathrm{K}$, and the heater is ${s.u > 0 ? 'on at full power' : 'off'}.`),
        derive: [
          L(tx`**أبسط تغذية راجعة** (الكتاب، الفقرة 3.2): شغّل المسخّن كله إذا كان الصندوق باردًا، وأطفئه إذا كان حارًّا: $$u = \begin{cases} u_{\max} & e > 0 \\ u_{\min} & e < 0 \end{cases}$$ حيث $e = r - y$ **الخطأ** (control error). هذا **التحكم بالتشغيل والإطفاء** (on–off control)، كترموستات المكيّف.`, tx`**The simplest feedback** (the book, section 3.2): turn the heater fully on if the box is cold, and off if it is warm: $$u = \begin{cases} u_{\max} & e > 0 \\ u_{\min} & e < 0 \end{cases}$$ where $e = r - y$ is the **control error**. This is **on–off control**, like an air-conditioner thermostat.`),
          L(tx`**لماذا يتذبذب؟** لا يعرف إلا «كل شيء» أو «لا شيء». القدرة اللازمة $42\,\mathrm{W}$ تقع بينهما، فلا يقدر أن يقف عليها: يتجاوزها صعودًا ثم نزولًا بلا نهاية. وتأخر الصندوق (الحرارة تحتاج زمنًا لتعبر من المسخّن إلى الدواء) يكبّر التذبذب.`, tx`**Why does it oscillate?** It knows only “everything” or “nothing”. The required power, $42\,\mathrm{W}$, lies between them, so it cannot stay on it: it overshoots upward, then downward, without end. The box’s lag (heat needs time to travel from the heater to the medicine) makes the oscillation larger.`),
          L(tx`**هامش التبديل** (hysteresis) $\Delta$: لا يقلب المرحِّل حالته حتى يخرج الخطأ عن $\pm\Delta$. هامش أوسع = تبديل أقل (عمر أطول للمرحِّل) وتذبذب أكبر. هامش صفر = تبديل سريع جدًّا، يُبلي المرحِّل ويضخّم أي ضجيج.`, tx`**Switching margin** (hysteresis) $\Delta$: the relay does not change state until the error leaves $\pm\Delta$. A wider margin = fewer switches (longer relay life) and a larger oscillation. Zero margin = very fast switching, which wears out the relay and amplifies any noise.`),
          L(tx`**المخرج**: تصحيح يتناسب مع حجم الخطأ بدل «كل شيء أو لا شيء». ذلك **التحكم التناسبي**، موضوع «مدرسة التحويم».`, tx`**The way out**: a correction proportional to the size of the error instead of “everything or nothing”. That is **proportional control**, the subject of “Hover school”.`),
        ],
      },
      beats: [
        predict({
          id: 'onoff-wind', askBefore: true,
          say: L(tx`ترموستات: المسخّن $60\,\mathrm{W}$ إذا كان الصندوق تحت $15\,^{\circ}\mathrm{C}$، و$0$ إذا كان فوقها. والريح نفسها تهب عند $200\,\mathrm{s}$.`, tx`A thermostat: the heater gives $60\,\mathrm{W}$ if the box is below $15\,^{\circ}\mathrm{C}$, and $0$ if it is above. The same wind blows at $200\,\mathrm{s}$.`),
          setup: () => ({ cfg: caseCfg({ mode: 'relay', relayHi: 60, relayLo: 0, relayHyst: 0.25 }, { disturbances: WIND }), scene: caseScene(), panels: ['height', 'thrust'], showMeasured: false }),
          question: L('بعد أن تهب الريح، أين تبقى الحرارة؟', 'After the wind blows, where does the temperature stay?'),
          options: [{ id: 'holds', text: L('قريبة من 15 °C: المتحكم يرى البرد فيطيل التشغيل', 'Close to 15 °C: the controller sees the cold and stays on longer') }, { id: 'drops', text: L('تنزل إلى نحو 12 °C كالحلقة المفتوحة', 'It falls to about 12 °C, like the open loop') }, { id: 'rises', text: L('ترتفع فوق 15 °C', 'It rises above 15 °C') }],
          outcome: (run) => { const ys = tailOf(run, 250).map((p) => p.y); const m = ys.reduce((a, b) => a + b, 0) / ys.length; return Math.abs(m - R0) < 1 ? 'holds' : m < R0 ? 'drops' : 'rises'; },
          reveal: (ctx, run) => { const t = tailOf(run, 250); const ys = t.map((p) => p.y); const on = t.filter((p) => p.u > 0).length / t.length; const before = run.log.filter((p) => p.t >= 120 && p.t < 200); const onB = before.filter((p) => p.u > 0).length / before.length; return L(tx`بقيت بين ${Math.min(...ys).toFixed(2)} و${Math.max(...ys).toFixed(2)} °C. كان المسخّن يعمل ${(100 * onB).toFixed(0)} % من الزمن قبل الريح، و${(100 * on).toFixed(0)} % بعدها: متوسط قدرته ارتفع من نحو $${(60 * onB).toFixed(0)}$ إلى $${(60 * on).toFixed(0)}\,\mathrm{W}$ وحده.`, tx`It stayed between ${Math.min(...ys).toFixed(2)} and ${Math.max(...ys).toFixed(2)} °C. The heater was on ${(100 * onB).toFixed(0)} % of the time before the wind, and ${(100 * on).toFixed(0)} % after it: its average power rose from about $${(60 * onB).toFixed(0)}$ to $${(60 * on).toFixed(0)}\,\mathrm{W}$ on its own.`); },
        }),
        fly({
          say: L(tx`المرحِّل يتلف إذا كثر تبديله. اختر **هامش التبديل** $\Delta$ ليقلّ التبديل وتبقى الحرارة قريبة.`, tx`The relay wears out if it switches too often. Choose the **switching margin** $\Delta$ so that it switches less and the temperature stays close.`),
          objective: L(tx`من $250\,\mathrm{s}$ إلى $400\,\mathrm{s}$: عشر تبديلات على الأكثر، والحرارة في $15 \pm 1.75\,^{\circ}\mathrm{C}$.`, tx`From $250\,\mathrm{s}$ to $400\,\mathrm{s}$: at most ten switches, and the temperature within $15 \pm 1.75\,^{\circ}\mathrm{C}$.`),
          setup: () => ({ cfg: caseCfg({ mode: 'relay', relayHi: 60, relayLo: 0, relayHyst: 0 }, { disturbances: WIND }), scene: caseScene({ band: { half: 1.75 } }), params: HYST, panels: ['height', 'thrust'], showMeasured: false }),
          check: (run) => {
            const t = tailOf(run, 250); const n = switches(t); const ys = t.map((p) => p.y); const lo = Math.min(...ys), hi = Math.max(...ys);
            const inBand = lo >= R0 - 1.75 && hi <= R0 + 1.75;
            const ok = n <= 10 && inBand;
            return { ok, msg: L(`${n} تبديلًا، والحرارة بين ${lo.toFixed(2)} و${hi.toFixed(2)} °C. ${ok ? 'مقايضة مقبولة.' : n > 10 ? 'التبديل كثير: وسّع الهامش.' : 'التذبذب أكبر من المسموح: ضيّق الهامش.'}`, `${n} switches, and the temperature between ${lo.toFixed(2)} and ${hi.toFixed(2)} °C. ${ok ? 'An acceptable trade-off.' : n > 10 ? 'Too many switches: widen the margin.' : 'The oscillation is larger than allowed: narrow the margin.'}`) };
          },
          record: 'control', deliver: false,
        }),
        choice({
          question: L('لماذا لا يقدر الترموستات أن يُبقي الحرارة على 15 °C بالضبط؟', 'Why can the thermostat not keep the temperature at exactly 15 °C?'),
          options: [{ id: 'binary', text: L('لا يعطي إلا 0 أو 60 W، والقدرة اللازمة بينهما، فيتأرجح حولها', 'It gives only 0 or 60 W, and the required power lies between them, so it swings around it') }, { id: 'sensor', text: L('الحساس غير دقيق', 'The sensor is inaccurate') }, { id: 'wind', text: L('بسبب الريح وحدها', 'Because of the wind alone') }],
          answer: 'binary',
          feedback: (ctx, id) => (id === 'binary' ? L('أصبت. العلاج أن يتدرج الأمر مع الخطأ: خطأ صغير، تصحيح صغير. وهذا التحكم التناسبي.', 'Correct. The cure is a command that grows gradually with the error: small error, small correction. That is proportional control.') : L('الحساس هنا بلا ضجيج، وقبل الريح كان يتأرجح أيضًا. انظر إلى منحنى القدرة: لا يأخذ إلا قيمتين.', 'The sensor here has no noise, and it was swinging before the wind too. Look at the power curve: it takes only two values.')),
          record: 'explanation',
        }),
      ],
    },
    {
      id: 'f1-first', title: L('الثابت الزمني', 'The time constant'),
      outro: L('تقرأ الآن أهم رقمين في أي عملية صناعية: كم تتغير، وبأي سرعة.', 'You can now read the two most important numbers of any industrial process: how much it changes, and how fast.'),
      explain: {
        show: (c, s) => L(tx`المستوى $y = ${(s.y ?? 0).toFixed(3)}$ عند $t = ${(s.t ?? 0).toFixed(2)}\,\mathrm{s}$، والمدخل $u = 1$.`, tx`The level is $y = ${(s.y ?? 0).toFixed(3)}$ at $t = ${(s.t ?? 0).toFixed(2)}\,\mathrm{s}$, and the input is $u = 1$.`),
        derive: [
          L(tx`**خزان يمتلئ.** الماء يدخل بمعدل يتناسب مع فتحة الصمام $u$، ويخرج بمعدل يتناسب مع مستواه $y$. معدل تغيّر المستوى هو الفرق: $$T\,\dot y = K u - y \quad\Longleftrightarrow\quad T\,\dot y + y = K u.$$ هذه **معادلة تفاضلية من الرتبة الأولى** (فيها المشتقة الأولى وحدها).`, tx`**A filling tank.** Water enters at a rate proportional to the valve opening $u$, and leaves at a rate proportional to its level $y$. The rate of change of the level is the difference: $$T\,\dot y = K u - y \quad\Longleftrightarrow\quad T\,\dot y + y = K u.$$ This is a **first-order differential equation** (it contains only the first derivative).`),
          L(tx`**الكسب الساكن** $K$: في السكون $\dot y = 0$ فإن $y = Ku$. **الثابت الزمني** $T$: يحدد السرعة. وبعد خطوة $u: 0 \to 1$ يكون الحل $$y(t) = K\left(1 - e^{-t/T}\right),$$ وتحققه بالاشتقاق: $\dot y = \frac{K}{T}e^{-t/T}$ فإن $T\dot y + y = K$.`, tx`**The static gain** $K$: at rest $\dot y = 0$, so $y = Ku$. **The time constant** $T$: sets the speed. After a step $u: 0 \to 1$ the solution is $$y(t) = K\left(1 - e^{-t/T}\right),$$ and you check it by differentiating: $\dot y = \frac{K}{T}e^{-t/T}$, so $T\dot y + y = K$.`),
          L(tx`عند $t = T$: $y = K(1 - e^{-1}) \approx 0.632\,K$. فتقرأ $T$ من المنحنى: الزمن الذي يبلغ فيه 63 % من تغيّره النهائي. وعند $3T$ يبلغ 95 %.`, tx`At $t = T$: $y = K(1 - e^{-1}) \approx 0.632\,K$. So you read $T$ off the curve: the time at which the output reaches 63 % of its final change. At $3T$ it reaches 95 %.`),
          L(tx`**الحاسوب يحلها بخطوات** (طريقة أويلر): $y[k+1] = y[k] + h\,\dot y[k] = y[k] + \frac{h}{T}\big(Ku - y[k]\big)$. التمهيد الرياضي، باب «المعادلة التفاضلية»، يشرحها بالرسم.`, tx`**The computer solves it in steps** (Euler’s method): $y[k+1] = y[k] + h\,\dot y[k] = y[k] + \frac{h}{T}\big(Ku - y[k]\big)$. The math primer, section “Differential equation”, explains it with a plot.`),
        ],
      },
      vars: (rng) => ({ K: Math.round((1.5 + rng.next() * 1.5) * 10) / 10, T: Math.round((2 + rng.next() * 3) * 2) / 2 }),
      beats: [
        lesson(L('عملية جديدة: خزان ماء. افتح الصمام دفعة واحدة وراقب المستوى. هذه التجربة اسمها **استجابة الخطوة**، وهي أول ما يفعله مهندس التحكم أمام عملية لا يعرفها.', 'A new process: a water tank. Open the valve all at once and watch the level. This experiment is called a **step response**, and it is the first thing a control engineer does with a process they do not know.'), [
          L(tx`**استجابة الخطوة** (step response): نثبّت المدخل، ثم نقفز به فجأة إلى قيمة جديدة، ونسجل المخرج. من شكل المنحنى نعرف العملية.`, tx`**Step response**: we hold the input steady, then jump it suddenly to a new value, and record the output. The shape of the curve tells us about the process.`),
          L(tx`افتح «اشرح لي هذه الطيرة ← الاشتقاق» بعد الطيرة لترى المعادلة التي تحكم الخزان.`, tx`Open “Explain this flight → Derivation” after the flight to see the equation that governs the tank.`),
        ]),
        fly({
          say: L(tx`الصمام يقفز من $0$ إلى $u = 1$ عند $t = 0$. أقلِع وشاهد المستوى.`, tx`The valve jumps from $0$ to $u = 1$ at $t = 0$. Take off and watch the level.`),
          objective: L('شغّل التجربة حتى النهاية، ثم اقرأ المنحنى بالمؤشر.', 'Run the experiment to the end, then read the curve with the cursor.'),
          setup: () => ({ cfg: tankCfg(2, 3), scene: tankScene(2), panels: ['height', 'thrust'], showMeasured: false }),
          check: () => ({ ok: true, msg: L('سُجّلت استجابة الخطوة. حرّك المؤشر على الراسم لتقرأ القيم.', 'Step response recorded. Move the cursor on the scope to read the values.') }), deliver: false,
        }),
        numeric({
          say: L('اقرأ المستوى في آخر التجربة.', 'Read the level at the end of the experiment.'),
          question: L(tx`المدخل $u = 1$. ما **الكسب الساكن** $K = \frac{y_\infty}{u}$؟`, tx`The input is $u = 1$. What is the **static gain** $K = \frac{y_\infty}{u}$?`),
          value: () => 2, tol: { rel: 0.03 }, unit: '', digits: 2,
          hints: (ctx) => [L(`المستوى في النهاية ≈ ${ctx.lastRun.log.at(-1).y.toFixed(3)}.`, `Final level ≈ ${ctx.lastRun.log.at(-1).y.toFixed(3)}.`), L(tx`$K = y_\infty / u$، و$u = 1$.`, tx`$K = y_\infty / u$, and $u = 1$.`)],
          solution: (ctx) => tx`$K \approx \frac{${ctx.lastRun.log.at(-1).y.toFixed(3)}}{1} \approx 2$.`,
        }),
        numeric({
          say: L(tx`الآن السرعة. ابحث على الراسم عن اللحظة التي بلغ فيها المستوى 63 % من قيمته النهائية.`, tx`Now the speed. Find on the scope the moment when the level reached 63 % of its final value.`),
          question: L(tx`ما **الثابت الزمني** $T$ بالثانية؟`, tx`What is the **time constant** $T$ in seconds?`),
          value: (ctx) => t63(ctx.lastRun.log, 2), tol: { abs: 0.15 }, unit: 's', digits: 2,
          hints: () => [L(tx`63 % من $2$ هي $0.632 \times 2 = 1.264$.`, tx`63 % of $2$ is $0.632 \times 2 = 1.264$.`), L('حرّك المؤشر حتى يقرأ المستوى 1.264، واقرأ الزمن.', 'Move the cursor until the level reads 1.264, and read the time.')],
          solution: (ctx, v) => L(tx`بلغ المستوى $1.264$ عند $t \approx ${v.toFixed(2)}\,\mathrm{s}$، فإن $T \approx ${v.toFixed(1)}\,\mathrm{s}$.`, tx`The level reached $1.264$ at $t \approx ${v.toFixed(2)}\,\mathrm{s}$, so $T \approx ${v.toFixed(1)}\,\mathrm{s}$.`),
        }),
        numeric({
          say: L('احسب خطوة أويلر الأولى بيدك، كما يفعل الحاسوب.', 'Compute the first Euler step by hand, as the computer does.'),
          question: L(tx`$K = 2$، $T = 3\,\mathrm{s}$، $u = 1$، $y[0] = 0$، والخطوة $h = 0.05\,\mathrm{s}$. ما $y[1] = y[0] + \frac{h}{T}\big(Ku - y[0]\big)$؟`, tx`$K = 2$, $T = 3\,\mathrm{s}$, $u = 1$, $y[0] = 0$, and the step is $h = 0.05\,\mathrm{s}$. What is $y[1] = y[0] + \frac{h}{T}\big(Ku - y[0]\big)$?`),
          value: () => (0.05 / 3) * 2, tol: { abs: 0.0005 }, unit: '', digits: 4,
          hints: () => [L(tx`$\frac{h}{T} = \frac{0.05}{3}$، و$Ku - y[0] = 2$.`, tx`$\frac{h}{T} = \frac{0.05}{3}$, and $Ku - y[0] = 2$.`)],
          solution: () => L(tx`$0 + \frac{0.05}{3} \times 2 = 0.0333$. والحل الدقيق $2(1 - e^{-0.05/3}) = 0.0331$: الخطوة الصغيرة تقترب جدًّا.`, tx`$0 + \frac{0.05}{3} \times 2 = 0.0333$. The exact solution is $2(1 - e^{-0.05/3}) = 0.0331$: a small step comes very close.`),
        }),
        bridge({
          title: L('الدالة الأسية', 'The exponential function'),
          say: L(tx`جسر: حرّك $t/T$ وشاهد كم يبلغ المنحنى $1 - e^{-t/T}$ من قيمته النهائية.`, tx`Bridge: move $t/T$ and see how much of its final value the curve $1 - e^{-t/T}$ has reached.`),
          min: 0, max: 5, step: 0.1, value: 1, sliderLabel: 't/T',
          draw: (g, W, H, v) => {
            const X = (x) => 20 + (x / 5) * (W - 40), Y = (y) => H - 20 - y * (H - 40);
            g.strokeStyle = 'rgba(255,244,224,0.3)'; g.beginPath(); g.moveTo(X(0), Y(1)); g.lineTo(X(5), Y(1)); g.stroke();
            g.strokeStyle = '#ffd27a'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 200; i++) { const x = i / 40; i ? g.lineTo(X(x), Y(1 - Math.exp(-x))) : g.moveTo(X(x), Y(0)); } g.stroke();
            const yv = 1 - Math.exp(-v); g.fillStyle = '#7fd1ff'; g.beginPath(); g.arc(X(v), Y(yv), 5, 0, 7); g.fill();
            g.fillStyle = '#fff4e0'; g.font = FONT; g.fillText(`${(100 * yv).toFixed(1)} %`, X(v) + 8, Y(yv) - 6);
          },
          check: { question: L(tx`بعد $t = 2T$، كم في المئة من التغيّر النهائي بلغ المخرج؟`, tx`After $t = 2T$, what percentage of the final change has the output reached?`), value: () => 100 * (1 - Math.exp(-2)), tol: { abs: 0.5 }, unit: '%', hints: () => [L(tx`$1 - e^{-2}$، و$e^{-2} \approx 0.135$.`, tx`$1 - e^{-2}$, and $e^{-2} \approx 0.135$.`)], solution: () => L(tx`$1 - e^{-2} = 0.865$، أي $86.5\,\%$.`, tx`$1 - e^{-2} = 0.865$, that is $86.5\,\%$.`) },
        }),
        predict({
          id: 'tank-transfer', record: 'transfer', askBefore: true,
          say: (ctx) => L(tx`خزان آخر: $K = ${ctx.vars.K}$ و$T = ${ctx.vars.T}\,\mathrm{s}$. الخطوة نفسها $u: 0 \to 1$.`, tx`Another tank: $K = ${ctx.vars.K}$ and $T = ${ctx.vars.T}\,\mathrm{s}$. The same step $u: 0 \to 1$.`),
          setup: (ctx) => ({ cfg: tankCfg(ctx.vars.K, ctx.vars.T), scene: tankScene(ctx.vars.K), panels: ['height', 'thrust'], showMeasured: false }),
          question: (ctx) => L(tx`عند $t = ${ctx.vars.T}\,\mathrm{s}$، أين يكون المستوى؟`, tx`At $t = ${ctx.vars.T}\,\mathrm{s}$, where is the level?`),
          options: (ctx) => [{ id: 'a', text: L(tx`نحو $${(0.393 * ctx.vars.K).toFixed(2)}$ (39 %)`, tx`About $${(0.393 * ctx.vars.K).toFixed(2)}$ (39 %)`) }, { id: 'b', text: L(tx`نحو $${(0.632 * ctx.vars.K).toFixed(2)}$ (63 %)`, tx`About $${(0.632 * ctx.vars.K).toFixed(2)}$ (63 %)`) }, { id: 'c', text: L(tx`نحو $${(0.95 * ctx.vars.K).toFixed(2)}$ (95 %)`, tx`About $${(0.95 * ctx.vars.K).toFixed(2)}$ (95 %)`) }],
          outcome: (run, ctx) => { const y = M.at(run.log, ctx.vars.T).y / ctx.vars.K; return Math.abs(y - 0.393) < 0.08 ? 'a' : Math.abs(y - 0.632) < 0.08 ? 'b' : 'c'; },
          reveal: (ctx, run) => L(tx`عند $t = T$ كان المستوى ${M.at(run.log, ctx.vars.T).y.toFixed(3)}، أي ${(100 * M.at(run.log, ctx.vars.T).y / ctx.vars.K).toFixed(1)} % من $K = ${ctx.vars.K}$. القاعدة لا تتوقف على $K$ ولا على $T$: عند ثابت زمني واحد، 63 % دائمًا.`, tx`At $t = T$ the level was ${M.at(run.log, ctx.vars.T).y.toFixed(3)}, that is ${(100 * M.at(run.log, ctx.vars.T).y / ctx.vars.K).toFixed(1)} % of $K = ${ctx.vars.K}$. The rule depends on neither $K$ nor $T$: at one time constant, always 63 %.`),
        }),
      ],
    },
  ],
};

import { BOOK_PID } from './book-pid.js';
import { BOOK_DESIGN } from './book-design.js';
import { BOOK_AUTO } from './book-auto.js';

export const EXTRA = [F1, ...BOOK_PID, ...BOOK_DESIGN, ...BOOK_AUTO];
