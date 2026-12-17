// المرجع: مسرد المصطلحات، والتمهيد الرياضي من المشتقة والتكامل إلى الاستجابة الترددية.
// كل باب في التمهيد يفترض ما قبله لا غير. الرابط #primer/<id> يفتح الباب مباشرةً.

import { h, clear, plain } from './dom.js';
import { L } from '../i18n.js';

const tx = String.raw;
const FONT = '12px "IBM Plex Sans Arabic", system-ui';

// ---- المسرد --------------------------------------------------------------------------------------
// [العربية، English، الرمز (TeX أو فارغ)، تعريف قصير، باب التمهيد إن وُجد]
export const GLOSSARY = [
  ['التحكم / المتحكِّم', 'control / controller', '', L('جعل مخرج منظومة يتبع قيمة مطلوبة بتعديل مدخلها آليًّا. والمتحكم هو الخوارزمية التي تحسب ذلك المدخل.', 'Making a system’s output follow a desired value by adjusting its input automatically. The controller is the algorithm that computes that input.')],
  ['التغذية الراجعة (السالبة)', 'feedback (negative)', '', L('يُقاس المخرج ويُقارَن بالمرجع، ويعاكس التصحيحُ الانحرافَ: الزيادة تُنقص الأمر والنقص يزيده.', 'The output is measured and compared with the reference, and the correction opposes the deviation: an increase lowers the command, and a decrease raises it.')],
  ['الحلقة المفتوحة / المغلقة', 'open loop / closed loop', '', L('المفتوحة تحسب الأمر دون النظر إلى القياس. المغلقة تنظر إلى القياس في كل عيّنة.', 'Open loop computes the command without looking at the measurement. Closed loop looks at the measurement at every sample.')],
  ['العملية، المنظومة المحكومة', 'process, plant', 'G', L('الشيء الذي نتحكم فيه: الطائرة، الصندوق المسخَّن، الرافعة.', 'The thing we control: the aircraft, the heated box, the winch.'), 'tf'],
  ['المرجع (القيمة المطلوبة)', 'setpoint, reference', 'r,\\ y_{sp}', L('القيمة التي نريد أن يبلغها المخرج.', 'The value we want the output to reach.')],
  ['المخرج، متغير العملية', 'process variable, output', 'y', L('الكمية التي نتحكم فيها: الارتفاع، الحرارة، الموضع.', 'The quantity we control: height, temperature, position.')],
  ['القياس', 'measurement', 'y_m', L('ما يقرؤه الحساس من المخرج، بضجيجه وتأخره وانحيازه.', 'What the sensor reads of the output, with its noise, delay and bias.')],
  ['الخطأ', 'control error', 'e = r - y', L('الفرق الموقَّع بين المرجع والمخرج المقيس.', 'The signed difference between the reference and the measured output.')],
  ['إشارة التحكم', 'control signal, manipulated variable', 'u', L('ما يرسله المتحكم إلى المشغِّل: دفع، قدرة، عزم.', 'What the controller sends to the actuator: thrust, power, torque.')],
  ['المشغِّل', 'actuator', '', L('الجهاز الذي ينفذ إشارة التحكم: المحرك، المسخّن، الصمام. له حدود وتأخر.', 'The device that carries out the control signal: the motor, the heater, the valve. It has limits and lag.')],
  ['اضطراب الحِمل', 'load disturbance', 'l,\\ L', L('قوة خارجية تدفع العملية عن مرادها: ريح، حمولة، برد.', 'An outside force that pushes the process away from where it should be: wind, a load, cold.')],
  ['ضجيج القياس', 'measurement noise', 'n', L('تذبذب عشوائي في قراءة الحساس لا يقابله تغيّر حقيقي.', 'Random jitter in the sensor reading with no real change behind it.')],
  ['الحد التناسبي', 'proportional term', 'P = K_p e', L('مساهمة تتناسب مع الخطأ الحالي.', 'A contribution proportional to the current error.')],
  ['الحد التكاملي', 'integral term', 'I = K_i\\int e\\,dt', L('مساهمة تتناسب مع مجموع الخطأ الماضي، فتزيل الخطأ الدائم.', 'A contribution proportional to the sum of the past error, so it removes the steady-state error.'), 'calc'],
  ['الحد التفاضلي', 'derivative term', 'D = -K_d\\,\\dot y_m', L('مساهمة تتناسب مع سرعة تغيّر القياس، فتخمِّد الحركة.', 'A contribution proportional to how fast the measurement changes, so it damps the motion.'), 'calc'],
  ['الكسب', 'gain', 'K', L('معامل ضرب: كم يتغير المخرج لكل وحدة من المدخل.', 'A multiplying factor: how much the output changes per unit of input.')],
  ['زمن التكامل', 'integral time', 'T_i = K_p / K_i', L('الزمن الذي يحتاجه الحد التكاملي ليساوي الحد التناسبي إذا ثبت الخطأ.', 'The time the integral term needs to equal the proportional term if the error stays constant.')],
  ['زمن التفاضل', 'derivative time', 'T_d = K_d / K_p', L('كم ثانيةً «يتنبأ» الحد التفاضلي بالخطأ إلى الأمام.', 'How many seconds ahead the derivative term “predicts” the error.')],
  ['الخطأ الدائم', 'steady-state error, offset', 'e_\\infty', L('الخطأ الباقي بعد أن يسكن كل شيء. التناسبي وحده يتركه، والتكاملي يزيله.', 'The error left after everything has settled. P alone leaves it; the integral term removes it.')],
  ['استجابة الخطوة', 'step response', '', L('كيف يتغير المخرج إذا قفز المدخل أو المرجع فجأة وثبت.', 'How the output changes when the input or the reference jumps suddenly and then stays.'), 'exp'],
  ['زمن الصعود', 'rise time', 't_r', L('الزمن من 10 % إلى 90 % من التغيّر.', 'The time from 10 % to 90 % of the change.')],
  ['زمن الاستقرار', 'settling time', 't_s', L('الزمن الذي يدخل بعده المخرج نطاقًا حول الهدف ولا يخرج منه.', 'The time after which the output enters a band around the target and does not leave it.')],
  ['التجاوز', 'overshoot', 'M_p', L('كم تتخطى القمةُ الهدفَ، نسبةً من الخطوة.', 'How far the peak goes past the target, as a fraction of the step.'), 'second'],
  ['نسبة الاضمحلال', 'decay ratio', 'd', L('القمة الثانية فوق الهدف مقسومة على الأولى.', 'The second peak above the target divided by the first.')],
  ['نسبة التخميد', 'damping ratio', '\\zeta', L('مقياس التذبذب في منظومة الرتبة الثانية: أقل من 1 يتذبذب، و1 فأكثر لا يتجاوز.', 'A measure of oscillation in a second-order system: below 1 it oscillates; at 1 or more it does not overshoot.'), 'second'],
  ['الكسب الساكن', 'static gain', 'K', L('نسبة تغيّر المخرج إلى تغيّر المدخل بعد أن يسكن كل شيء.', 'The ratio of the change in output to the change in input after everything has settled.'), 'exp'],
  ['الثابت الزمني', 'time constant', 'T', L('الزمن الذي تبلغ فيه منظومة الرتبة الأولى 63 % من تغيّرها النهائي.', 'The time at which a first-order system reaches 63 % of its final change.'), 'exp'],
  ['الزمن الميت', 'dead time', 'L', L('تأخر خالص: لا يظهر للمدخل أثر في المخرج قبل مضيّه.', 'A pure delay: the input has no effect on the output until it has passed.'), 'tf'],
  ['منظومة الرتبة الأولى', 'first-order system', 'T\\dot y + y = Ku', L('أبسط منظومة ذات ذاكرة: تقترب من قيمتها النهائية أُسّيًّا.', 'The simplest system with memory: it approaches its final value exponentially.'), 'exp'],
  ['المعادلة التفاضلية', 'differential equation', '', L('معادلة تربط دالة بمشتقاتها.', 'An equation that links a function to its derivatives.'), 'ode'],
  ['التشبع', 'saturation', '\\operatorname{sat}(u)', L('قصّ الأمر عند حدود المشغِّل.', 'Clipping the command at the actuator’s limits.')],
  ['تراكم التكامل', 'integrator windup', '', L('يظل التكامل ينمو والمشغِّل مشبع، فيتجاوز المخرج كثيرًا حين يعود.', 'The integral keeps growing while the actuator is saturated, so the output overshoots a lot when it comes back.')],
  ['الحماية من تراكم التكامل', 'anti-windup', '', L('طرق تمنع التكامل من النمو ما دام المشغِّل مشبعًا: التكامل المشروط والحساب الراجع.', 'Methods that stop the integral from growing while the actuator is saturated: conditional integration and back-calculation.')],
  ['الحساب الراجع / التتبع', 'back-calculation / tracking', 'T_t', L('يُرجَع الفرق بين الأمر المطلوب والمنفَّذ إلى التكامل فيفرّغه.', 'The difference between the requested and the applied command is fed back into the integral, which empties it.')],
  ['مرشّح التفاضل', 'derivative filter', 'T_f = T_d/N', L('مرشّح من الرتبة الأولى يليّن ضجيج المشتقة.', 'A first-order filter that smooths the noise in the derivative.')],
  ['وزن المرجع', 'setpoint weighting', 'b,\\ c', L('جزء المرجع الذي يدخل الحد التناسبي (b) أو التفاضلي (c).', 'The part of the reference that enters the proportional term (b) or the derivative term (c).')],
  ['ركلة التفاضل', 'derivative kick', '', L('قفزة هائلة في الأمر إذا اشتُق الخطأ والمرجع يقفز.', 'A huge jump in the command when the error is differentiated while the reference jumps.')],
  ['أخذ العيّنات، دور العيّنة', 'sampling, sampling period', 'h', L('المتحكم الرقمي يقرأ ويحسب كل h ثانية، ويثبت الأمر بينهما.', 'A digital controller reads and computes every h seconds, and holds the command in between.'), 'discrete'],
  ['التشوّه بالتداخل', 'aliasing', '', L('إشارة سريعة تبدو بطيئة إذا قلّت العيّنات عن اثنتين في كل دور.', 'A fast signal looks slow if there are fewer than two samples per period.'), 'discrete'],
  ['النقل بلا صدمة', 'bumpless transfer', '', L('الانتقال بين اليدوي والآلي دون قفزة في الأمر.', 'Switching between manual and automatic without a jump in the command.')],
  ['دالة التحويل', 'transfer function', 'G(s)', L('نسبة تحويل لابلاس للمخرج إلى تحويل المدخل.', 'The ratio of the Laplace transform of the output to the transform of the input.'), 'tf'],
  ['تحويل لابلاس', 'Laplace transform', 'Y(s)=\\int_0^\\infty y\\,e^{-st}dt', L('يحوّل المعادلات التفاضلية إلى جبرية.', 'It turns differential equations into algebraic ones.'), 'laplace'],
  ['قطب / صفر', 'pole / zero', 'p,\\ z', L('جذور مقام دالة التحويل / بسطها. كل قطب يعطي حدًّا e^{pt}.', 'The roots of the denominator / numerator of the transfer function. Each pole gives a term e^{pt}.'), 'poles'],
  ['مستقر / غير مستقر', 'stable / unstable', '', L('المستقر يعود إلى السكون بعد الاضطراب، وغير المستقر يبتعد بلا حد.', 'A stable system returns to rest after a disturbance; an unstable one moves away without limit.'), 'poles'],
  ['الاستجابة الترددية', 'frequency response', 'G(i\\omega)', L('كيف تكبّر المنظومة جيبًا وتؤخّره عند كل تردد.', 'How the system amplifies and delays a sine at each frequency.'), 'freq'],
  ['مخطط بودي / منحنى نايكويست', 'Bode plot / Nyquist curve', '', L('رسم الكسب والطور مقابل التردد / رسم G(iω) في المستوى المركّب.', 'Gain and phase plotted against frequency / G(iω) plotted in the complex plane.'), 'freq'],
  ['الكسب الحرج / الدور الحرج', 'ultimate gain / period', 'K_u,\\ T_u', L('الكسب التناسبي الذي تتذبذب عنده الحلقة تذبذبًا دائمًا، ودور ذلك التذبذب.', 'The proportional gain at which the loop oscillates steadily, and the period of that oscillation.'), 'freq'],
  ['هامش الكسب / هامش الطور', 'gain margin / phase margin', 'A_m,\\ \\varphi_m', L('كم يزيد الكسب / التأخر قبل أن تفقد الحلقة استقرارها.', 'How much the gain / the lag can grow before the loop loses stability.'), 'freq'],
  ['دالة الحساسية', 'sensitivity function', 'S = \\frac{1}{1+GC}', L('كم تُضعف الحلقة الاضطرابات عند كل تردد.', 'How much the loop weakens disturbances at each frequency.'), 'freq'],
  ['الحساسية القصوى', 'maximum sensitivity', 'M_s', L('أكبر قيمة لـ |S|، ومقلوبها أقرب مسافة من منحنى نايكويست إلى −1.', 'The largest value of |S|; its inverse is the shortest distance from the Nyquist curve to −1.'), 'freq'],
  ['تكامل الخطأ المطلق', 'integrated absolute error', '\\mathrm{IAE}=\\int|e|\\,dt', L('مقياس لجودة رفض الاضطراب.', 'A measure of how well disturbances are rejected.')],
  ['التغذية الراجعة بالمرحِّل', 'relay feedback', 'K_u \\approx \\frac{4d}{\\pi a}', L('مرحِّل مكان المتحكم يجعل الحلقة تتذبذب عند الدور الحرج.', 'A relay in place of the controller makes the loop oscillate at the ultimate period.')],
  ['الضبط الآلي', 'auto-tuning', '', L('المتحكم يجري تجربة ويقدّر النموذج ويحسب كسوبه بنفسه.', 'The controller runs a test, estimates the model and computes its own gains.')],
  ['الزمن الميت المعياري / نسبة الكسب', 'normalized dead time / gain ratio', '\\tau,\\ \\kappa', L('أرقام بلا وحدات تصف صعوبة ضبط العملية.', 'Numbers without units that describe how hard a process is to tune.')],
  ['طريقة المساحات', 'area method', 'T_{ar}=A_0/K', L('تقدير الزمن المتوسط من المساحة فوق استجابة الخطوة.', 'Estimating the average residence time from the area above the step response.')],
  ['التحكم المتتالي', 'cascade control', '', L('حلقة خارجية تعطي المرجع لحلقة داخلية أسرع.', 'An outer loop gives the reference to a faster inner loop.')],
  ['التغذية الأمامية', 'feedforward', 'u_{ff}', L('أمر محسوب من اضطراب مقيس أو معلوم قبل أن يظهر أثره.', 'A command computed from a measured or known disturbance before its effect shows.')],
  ['جدولة الكسب', 'gain scheduling', '', L('تغيير الكسوب بحسب نقطة التشغيل.', 'Changing the gains according to the operating point.')],
  ['التحكم بالانتقاء / بالتجاوز', 'selector / override control', '', L('عدة متحكمات، ويُنتقى الأصغر أو الأكبر من أوامرها لحماية قيد.', 'Several controllers, with the smallest or largest of their commands selected to protect a constraint.')],
  ['التحكم بتقسيم المدى', 'split-range control', '', L('متحكم واحد يقود مشغِّلين، كلٌّ في جزء من مدى الأمر.', 'One controller drives two actuators, each over part of the command range.')],
  ['التحكم بالنسبة', 'ratio control', '', L('إبقاء كميتين على نسبة ثابتة.', 'Keeping two quantities at a fixed ratio.')],
  ['مصفوفة الكسب النسبي', 'relative gain array', '\\lambda', L('مقياس الترابط بين الحلقات في منظومة متعددة المداخل.', 'A measure of the coupling between loops in a system with several inputs.')],
  ['فكّ الترابط', 'decoupling', '', L('إضافة مسارات تُلغي أثر كل حلقة في الأخرى.', 'Adding paths that cancel the effect of each loop on the other.')],
];

const head = (app, chap, title, extra) => h('header.mhead', {},
  h('button.btn.small.back', { type: 'button', onclick: () => app.go('map'), 'aria-label': L('العودة إلى خريطة الوادي', 'Back to the canyon map') }, L('→ الخريطة', '← Map')),
  h('div.mtitle', {}, h('span.chap', {}, chap), h('h1', {}, title)), extra);

export class GlossaryScreen {
  constructor(app) { this.app = app; }
  mount(root) {
    document.title = L('المسرد · ساعي الوادي', 'Glossary · Canyon Courier');
    const q = h('input.ref-search', { type: 'search', placeholder: L('ابحث بالعربية أو الإنجليزية…', 'Search in English or Arabic…'), 'aria-label': L('ابحث في المسرد', 'Search the glossary') });
    const body = h('tbody');
    const render = () => {
      const s = q.value.trim().toLowerCase();
      clear(body);
      const rows = GLOSSARY.filter(([ar, en, , def]) => !s || ar.includes(s) || en.toLowerCase().includes(s) || def.includes(s));
      for (const [ar, en, sym, def, topic] of rows) {
        body.append(h('tr', {},
          h('th', { scope: 'row', lang: 'ar', dir: 'rtl' }, ar),
          h('td.term-en', { dir: 'ltr', lang: 'en' }, en),
          h('td', {}, sym ? `$${sym}$` : ''),
          h('td', {}, def, topic ? [' ', h('a', { href: `#primer/${topic}` }, L('التمهيد ←', 'Primer →'))] : [])));
      }
      if (!rows.length) body.append(h('tr', {}, h('td', { colspan: 4 }, L('لا مصطلح يطابق البحث.', 'No term matches the search.'))));
    };
    q.addEventListener('input', render);
    this.root = h('div.screen.ref', {}, head(this.app, L('المرجع', 'Reference'), L('مسرد المصطلحات', 'Glossary of terms')),
      h('div.ref-body', {}, h('p', {}, L('المصطلحات بالعربية كما تُستعمل في اللعبة، ومقابلها الإنجليزي كما في كتاب أوستروم وهاغلوند. اضغط «التمهيد» لتقرأ الشرح من المشتقة والتكامل.', 'The terms in Arabic as the game uses them, with their English equivalents as in Åström and Hägglund’s book. Press “Primer” to read the explanation, starting from derivatives and integrals.')), q,
        h('table.glossary', {}, h('thead', {}, h('tr', {}, h('th', {}, L('العربية', 'Arabic')), h('th', {}, 'English'), h('th', {}, L('الرمز', 'Symbol')), h('th', {}, L('المعنى', 'Meaning')))), body)));
    root.append(this.root);
    render();
    q.focus();
  }
}

// ---- رسوم صغيرة للتمهيد ----------------------------------------------------------------------------
// plot(spec): canvas يُعاد رسمه من منزلقة واحدة. spec.curves(v) → [{ f(t), color, label, dash }]
function plotWidget({ label, min, max, step, value, unit = '', tMax = 5, yMin = -0.2, yMax = 1.4, curves, note }) {
  const cv = h('canvas.bridge-canvas', { width: 420, height: 220, role: 'img', 'aria-label': plain(label) });
  const out = h('output', { dir: 'ltr' });
  const noteEl = h('p.ref-note');
  const slider = h('input.range', { type: 'range', min, max, step, value, 'aria-label': plain(label) });
  const draw = () => {
    const g = cv.getContext('2d'); const dpr = Math.min(2, devicePixelRatio || 1);
    const W = cv.clientWidth || 420, H = cv.clientHeight || 220;
    cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#1f1612'; g.fillRect(0, 0, W, H);
    const v = Number(slider.value); out.textContent = `${plain(label)} = ${v}${unit ? ' ' + unit : ''}`;
    const X = (t) => 30 + (t / tMax) * (W - 40), Y = (y) => H - 20 - ((y - yMin) / (yMax - yMin)) * (H - 30);
    g.strokeStyle = 'rgba(255,244,224,0.25)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(tMax), Y(0)); g.moveTo(X(0), Y(yMin)); g.lineTo(X(0), Y(yMax)); g.stroke();
    g.fillStyle = '#fff4e0'; g.font = FONT; g.textAlign = 'left'; g.fillText('t', X(tMax) - 8, Y(0) - 4);
    let ly = 16;
    for (const c of curves(v)) {
      g.strokeStyle = c.color; g.lineWidth = 2; g.setLineDash(c.dash || []);
      g.beginPath();
      if (c.points) c.points.forEach(([t, y], i) => (i ? g.lineTo(X(t), Y(y)) : g.moveTo(X(t), Y(y))));
      else for (let i = 0; i <= 300; i++) { const t = (i / 300) * tMax; const y = c.f(t); i ? g.lineTo(X(t), Y(y)) : g.moveTo(X(t), Y(y)); }
      g.stroke(); g.setLineDash([]);
      if (c.dots) { g.fillStyle = c.color; for (const [t, y] of c.points) { g.beginPath(); g.arc(X(t), Y(y), 2.5, 0, 7); g.fill(); } }
      if (c.label) { g.textAlign = 'right'; const w = g.measureText(c.label).width; g.fillStyle = 'rgba(31,22,18,0.85)'; g.fillRect(W - 14 - w, ly - 12, w + 8, 16); g.fillStyle = c.color; g.fillText(c.label, W - 10, ly); ly += 17; }
    }
    if (note) { noteEl.textContent = ''; noteEl.append(...[].concat(h('span', {}, note(v)))); }
  };
  slider.addEventListener('input', draw);
  requestAnimationFrame(draw);
  return h('figure.ref-plot', {}, cv, h('label.bridge-slider', {}, slider, out), noteEl);
}

// ---- التمهيد الرياضي --------------------------------------------------------------------------------
// كل باب: { id, title, paras: [نص غني…], widget?: () => عنصر }
export const PRIMER = [
  {
    id: 'calc', title: L('المشتقة والتكامل: تذكير بما تعرفه', 'Derivatives and integrals: a reminder of what you know'),
    paras: L([
      tx`**المشتقة** معدل التغيّر: $\dot y = \frac{dy}{dt}$ هي ميل منحنى $y(t)$ عند كل لحظة. إذا كان $y$ الارتفاع بالمتر و$t$ الزمن بالثانية فإن $\dot y$ السرعة بوحدة $\mathrm{m/s}$، ومشتقتها $\ddot y$ التسارع بوحدة $\mathrm{m/s^2}$. النقطة فوق الرمز اختصار لـ «مشتقة بالنسبة إلى الزمن».`,
      tx`**التكامل** المساحة الموقَّعة تحت المنحنى: $\int_0^t e(\tau)\,d\tau$. ما فوق المحور يُجمع، وما تحته يُطرح. والنظرية الأساسية تربطهما: مشتقة التكامل هي الدالة نفسها، $\frac{d}{dt}\int_0^t e\,d\tau = e(t)$.`,
      tx`**الحاسوب لا يعرف إلا الخطوات.** المتحكم الرقمي يقرأ كل $h$ ثانية (في اللعبة $h = 0.01\,\mathrm{s}$)، فيقرّب المشتقة بفرق: $$\dot y[k] \approx \frac{y[k] - y[k-1]}{h},$$ ويقرّب التكامل بمجموع مستطيلات (مجموع ريمان): $$\int_0^{t_k} e\,dt \approx \sum_{j=0}^{k-1} h\,e[j], \qquad \text{أي} \qquad S[k+1] = S[k] + h\,e[k].$$ هاتان المعادلتان هما قلب كل متحكم PID رقمي.`,
      tx`**لماذا يهم هذا في التحكم؟** الحد التناسبي ينظر إلى $e$ الآن، والتكاملي إلى $\int e\,dt$ (الماضي)، والتفاضلي إلى $\dot e$ (الاتجاه، أي المستقبل القريب). ثلاثة أزمنة: حاضر وماضٍ ومستقبل.`,
    ], [
      tx`**The derivative** is the rate of change: $\dot y = \frac{dy}{dt}$ is the slope of the curve $y(t)$ at each instant. If $y$ is the height in metres and $t$ is the time in seconds, then $\dot y$ is the speed in $\mathrm{m/s}$, and its derivative $\ddot y$ is the acceleration in $\mathrm{m/s^2}$. The dot over a symbol is short for “derivative with respect to time”.`,
      tx`**The integral** is the signed area under the curve: $\int_0^t e(\tau)\,d\tau$. Area above the axis is added, and area below it is subtracted. The fundamental theorem links the two: the derivative of the integral is the function itself, $\frac{d}{dt}\int_0^t e\,d\tau = e(t)$.`,
      tx`**A computer only knows steps.** A digital controller reads every $h$ seconds (in the game $h = 0.01\,\mathrm{s}$), so it approximates the derivative by a difference: $$\dot y[k] \approx \frac{y[k] - y[k-1]}{h},$$ and approximates the integral by a sum of rectangles (a Riemann sum): $$\int_0^{t_k} e\,dt \approx \sum_{j=0}^{k-1} h\,e[j], \qquad \text{i.e.} \qquad S[k+1] = S[k] + h\,e[k].$$ These two equations are the heart of every digital PID controller.`,
      tx`**Why does this matter in control?** The proportional term looks at $e$ now, the integral term at $\int e\,dt$ (the past), and the derivative term at $\dot e$ (the trend, that is, the near future). Three times: present, past and future.`,
    ]),
  },
  {
    id: 'ode', title: L('المعادلة التفاضلية، وحلّها بخطوات صغيرة', 'Differential equations, and solving them in small steps'),
    paras: L([
      tx`**المعادلة التفاضلية** تربط دالة بمشتقاتها. مثال: قانون نيوتن للعوسق $m\ddot y = F - mg - b\dot y$. لا تعطينا $y(t)$ مباشرةً، وإنما تقول كيف يتغير $y$ إذا عرفنا حاله الآن.`,
      tx`**الفكرة الكبرى**: إذا عرفت الحال الآن وعرفت المشتقة، فاخطُ خطوة صغيرة: $$y(t + h) \approx y(t) + h\,\dot y(t).$$ هذه **طريقة أويلر** (Euler method). كررها آلاف المرات تحصل على المنحنى كله. وهكذا تحسب اللعبة طيران العوسق (بطريقة أدق من أويلر، رونغه–كوتا، وبخطوة أصغر من خطوة المتحكم).`,
      tx`**مثال تحسبه بيدك**: $\dot y = -y$ و$y(0) = 1$، بخطوة $h = 0.5$: $y(0.5) \approx 1 + 0.5(-1) = 0.5$، ثم $y(1) \approx 0.5 + 0.5(-0.5) = 0.25$. الحل الدقيق $e^{-1} = 0.368$. الخطوة الكبيرة تخطئ، والصغيرة تقترب. حرّك المنزلقة:`,
      tx`**المعادلة من الرتبة الثانية** (فيها $\ddot y$) تُكتب معادلتين من الرتبة الأولى: $\dot y = v$ و$\dot v = \frac{1}{m}(F - mg - bv)$. الحال هنا زوج $(y, v)$، وأويلر يخطو بالاثنين معًا.`,
    ], [
      tx`**A differential equation** links a function to its derivatives. Example: Newton’s law for the Kestrel, $m\ddot y = F - mg - b\dot y$. It does not give us $y(t)$ directly; it tells us how $y$ changes if we know its state now.`,
      tx`**The big idea**: if you know the state now and you know the derivative, take a small step: $$y(t + h) \approx y(t) + h\,\dot y(t).$$ This is the **Euler method**. Repeat it thousands of times and you get the whole curve. This is how the game computes the Kestrel’s flight (with a more accurate method than Euler, Runge–Kutta, and with a step smaller than the controller’s step).`,
      tx`**An example to work by hand**: $\dot y = -y$ and $y(0) = 1$, with step $h = 0.5$: $y(0.5) \approx 1 + 0.5(-1) = 0.5$, then $y(1) \approx 0.5 + 0.5(-0.5) = 0.25$. The exact solution is $e^{-1} = 0.368$. A large step is wrong, and a small one gets close. Move the slider:`,
      tx`**A second-order equation** (one with $\ddot y$) is written as two first-order equations: $\dot y = v$ and $\dot v = \frac{1}{m}(F - mg - bv)$. The state here is the pair $(y, v)$, and Euler steps both together.`,
    ]),
    widget: () => plotWidget({
      label: 'h', min: 0.05, max: 1, step: 0.05, value: 0.5, unit: 's', tMax: 4, yMin: -0.1, yMax: 1.1,
      curves: (hh) => { const pts = [[0, 1]]; let y = 1; for (let t = 0; t < 4 - 1e-9; t += hh) { y += hh * -y; pts.push([Math.min(4, t + hh), y]); } return [{ f: (t) => Math.exp(-t), color: '#ffd27a', label: L('الحل الدقيق e^(−t)', 'exact solution e^(−t)') }, { points: pts, dots: true, color: '#7fd1ff', label: L('أويلر', 'Euler') }]; },
      note: (hh) => { let y = 1, t = 0; while (t < 1 - 1e-9) { y += hh * -y; t += hh; } return L(`أويلر عند t ≈ 1: ${y.toFixed(3)}، والدقيق 0.368.`, `Euler at t ≈ 1: ${y.toFixed(3)}; exact 0.368.`); },
    }),
  },
  {
    id: 'exp', title: L('الدالة الأسية والثابت الزمني: منظومة الرتبة الأولى', 'The exponential and the time constant: the first-order system'),
    paras: L([
      tx`أكثر المنظومات شيوعًا في الصناعة تشبه هذا: صندوق يسخن، خزان يمتلئ، محرك تتسارع سرعته. معادلتها $$T\,\dot y + y = K\,u.$$ $u$ المدخل، و$y$ المخرج، و$K$ **الكسب الساكن**، و$T$ **الثابت الزمني** بالثانية.`,
      tx`**الكسب الساكن**: إذا سكن كل شيء فإن $\dot y = 0$، فيبقى $y = Ku$. فإذا ثبت $u = 1$ انتهى المخرج إلى $K$.`,
      tx`**الحل بعد خطوة** ($u$ يقفز من 0 إلى 1، و$y(0) = 0$): $$y(t) = K\left(1 - e^{-t/T}\right).$$ تحقق بالاشتقاق: $\dot y = \frac{K}{T}e^{-t/T}$، فإن $T\dot y + y = Ke^{-t/T} + K - Ke^{-t/T} = K$. صحّ.`,
      tx`**ثلاث علامات تقرؤها بالعين**: (1) عند $t = T$: $y = K(1 - e^{-1}) = 0.632\,K$، أي 63 %. (2) عند $t = 3T$: 95 %، وعند $5T$: 99 %. (3) المماس عند البداية ميله $\frac{K}{T}$، فيبلغ $K$ عند $t = T$ بالضبط. لهذا تُقدّر $T$ من منحنى مقيس: اقرأ زمن 63 %.`,
      tx`**الزمن الميت** $L$: في الأنابيب والسيور يتأخر الأثر كله. المخرج يبقى صفرًا حتى $t = L$ ثم يبدأ المنحنى نفسه. النموذج الشائع في الكتاب: $K$ و$T$ و$L$، أي «رتبة أولى مع زمن ميت» (FOTD).`,
    ], [
      tx`Many of the most common systems in industry look like this: a box heating up, a tank filling, a motor speeding up. The equation is $$T\,\dot y + y = K\,u.$$ $u$ is the input, $y$ the output, $K$ the **static gain**, and $T$ the **time constant** in seconds.`,
      tx`**Static gain**: when everything has settled, $\dot y = 0$, so $y = Ku$ is left. So if $u = 1$ is held, the output ends at $K$.`,
      tx`**The solution after a step** ($u$ jumps from 0 to 1, and $y(0) = 0$): $$y(t) = K\left(1 - e^{-t/T}\right).$$ Check by differentiating: $\dot y = \frac{K}{T}e^{-t/T}$, so $T\dot y + y = Ke^{-t/T} + K - Ke^{-t/T} = K$. Correct.`,
      tx`**Three marks you can read by eye**: (1) At $t = T$: $y = K(1 - e^{-1}) = 0.632\,K$, that is, 63 %. (2) At $t = 3T$: 95 %, and at $5T$: 99 %. (3) The tangent at the start has slope $\frac{K}{T}$, so it reaches $K$ at exactly $t = T$. This is why you estimate $T$ from a measured curve: read the 63 % time.`,
      tx`**Dead time** $L$: in pipes and conveyor belts the whole effect is delayed. The output stays at zero until $t = L$, and then the same curve starts. The common model in the book: $K$, $T$ and $L$, that is, “first order with time delay” (FOTD).`,
    ]),
    widget: () => plotWidget({
      label: 'T', min: 0.2, max: 3, step: 0.1, value: 1, unit: 's', tMax: 6, yMin: -0.05, yMax: 1.45,
      curves: (T) => [{ f: (t) => 1 - Math.exp(-t / T), color: '#ffd27a', label: 'y = 1 − e^(−t/T)' }, { f: (t) => Math.min(1, t / T), color: '#7fd1ff', dash: [5, 4], label: L('المماس عند البداية', 'tangent at the start') }, { f: () => 0.632, color: 'rgba(255,244,224,0.5)', dash: [2, 4], label: '63 %' }],
      note: (T) => L(`عند t = ${T.toFixed(1)} s يبلغ المخرج 63 %، وعند ${(3 * T).toFixed(1)} s يبلغ 95 %.`, `At t = ${T.toFixed(1)} s the output reaches 63 %, and at ${(3 * T).toFixed(1)} s it reaches 95 %.`),
    }),
  },
  {
    id: 'second', title: L('الرتبة الثانية: التذبذب ونسبة التخميد', 'Second order: oscillation and the damping ratio'),
    paras: L([
      tx`كتلة ونابض ومخمِّد: $m\ddot x + b\dot x + kx = 0$. العوسق مع متحكم تناسبي هو هذا تمامًا ($k = K_p$). نجرّب $x = e^{\lambda t}$ لأن مشتقتها $\lambda e^{\lambda t}$: نضرب ونقسم على $e^{\lambda t}$ فتبقى **المعادلة المميِّزة** (characteristic equation): $$m\lambda^2 + b\lambda + k = 0.$$`,
      tx`نقسم على $m$ ونكتبها بالصيغة المعيارية $\lambda^2 + 2\zeta\omega_0\lambda + \omega_0^2 = 0$، حيث $$\omega_0 = \sqrt{\frac{k}{m}}, \qquad \zeta = \frac{b}{2\sqrt{mk}}.$$ $\omega_0$ **التردد الطبيعي** بوحدة $\mathrm{rad/s}$، و$\zeta$ **نسبة التخميد** بلا وحدة.`,
      tx`الجذران $\lambda = -\zeta\omega_0 \pm \omega_0\sqrt{\zeta^2 - 1}$. إذا $\zeta \ge 1$ فهما حقيقيان سالبان: اضمحلال بلا تذبذب. وإذا $\zeta < 1$ فتحت الجذر سالب، والجذران مركّبان $-\zeta\omega_0 \pm i\,\omega_d$ مع $\omega_d = \omega_0\sqrt{1-\zeta^2}$: الحل جيب يضمحل، $x(t) \propto e^{-\zeta\omega_0 t}\cos(\omega_d t)$ (انظر باب الأعداد المركّبة).`,
      tx`**التجاوز بعد خطوة** لمنظومة رتبة ثانية خالصة: $$M_p = e^{-\pi\zeta/\sqrt{1-\zeta^2}}.$$ $\zeta = 0.3$ يعطي 37 %، و$\zeta = 0.7$ يعطي 5 %، و$\zeta = 1$ لا تجاوز. الحلقات الحقيقية ليست رتبة ثانية خالصة، فخذ هذا تقديرًا.`,
    ], [
      tx`A mass, a spring and a damper: $m\ddot x + b\dot x + kx = 0$. The Kestrel with a proportional controller is exactly this ($k = K_p$). We try $x = e^{\lambda t}$ because its derivative is $\lambda e^{\lambda t}$: we substitute and divide by $e^{\lambda t}$, and what is left is the **characteristic equation**: $$m\lambda^2 + b\lambda + k = 0.$$`,
      tx`We divide by $m$ and write it in the standard form $\lambda^2 + 2\zeta\omega_0\lambda + \omega_0^2 = 0$, where $$\omega_0 = \sqrt{\frac{k}{m}}, \qquad \zeta = \frac{b}{2\sqrt{mk}}.$$ $\omega_0$ is the **natural frequency** in $\mathrm{rad/s}$, and $\zeta$ is the **damping ratio**, which has no unit.`,
      tx`The two roots are $\lambda = -\zeta\omega_0 \pm \omega_0\sqrt{\zeta^2 - 1}$. If $\zeta \ge 1$ they are real and negative: decay with no oscillation. If $\zeta < 1$ the number under the root is negative, and the roots are complex, $-\zeta\omega_0 \pm i\,\omega_d$ with $\omega_d = \omega_0\sqrt{1-\zeta^2}$: the solution is a decaying sine, $x(t) \propto e^{-\zeta\omega_0 t}\cos(\omega_d t)$ (see the section on complex numbers).`,
      tx`**Overshoot after a step** for a pure second-order system: $$M_p = e^{-\pi\zeta/\sqrt{1-\zeta^2}}.$$ $\zeta = 0.3$ gives 37 %, $\zeta = 0.7$ gives 5 %, and $\zeta = 1$ gives no overshoot. Real loops are not pure second order, so take this as an estimate.`,
    ]),
    widget: () => plotWidget({
      label: 'ζ', min: 0.05, max: 1.5, step: 0.05, value: 0.3, tMax: 12, yMin: -0.1, yMax: 1.9,
      curves: (z) => [{ f: (t) => stepResp2(z, 1, t), color: '#ffd27a', label: L('استجابة الخطوة، ω₀ = 1 rad/s', 'step response, ω₀ = 1 rad/s') }, { f: () => 1, color: 'rgba(255,244,224,0.5)', dash: [2, 4] }],
      note: (z) => (z < 1 ? L(`التجاوز المتوقع ${(100 * Math.exp(-Math.PI * z / Math.sqrt(1 - z * z))).toFixed(1)} %.`, `Expected overshoot ${(100 * Math.exp(-Math.PI * z / Math.sqrt(1 - z * z))).toFixed(1)} %.`) : L('ζ ≥ 1: لا تجاوز.', 'ζ ≥ 1: no overshoot.')),
    }),
  },
  {
    id: 'sine', title: L('الجيب: السعة والتردد والطور', 'The sine: amplitude, frequency and phase'),
    paras: L([
      tx`الإشارة الجيبية $u(t) = A\sin(\omega t + \varphi)$. $A$ **السعة**، و$\omega$ **التردد الزاوي** بوحدة $\mathrm{rad/s}$، و$\varphi$ **الطور** بالراديان. الدور $T_p = \frac{2\pi}{\omega}$، والتردد بالهرتز $f = \frac{1}{T_p} = \frac{\omega}{2\pi}$.`,
      tx`**تأخر الطور**: إذا تأخر جيب عن آخر زمنًا $\Delta t$ فإن فرق الطور $\varphi = -\omega\,\Delta t$، أي بالدرجات $-360° \times \frac{\Delta t}{T_p}$. تأخر ربع دور = $-90°$، ونصف دور = $-180°$.`,
      tx`**لماذا يهمنا $-180°$؟** التغذية الراجعة السالبة تطرح القياس. فإذا تأخر الجيب في الحلقة نصف دور انقلبت إشارته، فصار الطرح جمعًا: التصحيح يدفع مع الخطأ لا ضده. فإن كان الكسب حول الحلقة 1 أو أكثر عند هذا التردد تذبذبت الحلقة بلا توقف. هذه فكرة الاستقرار كلها في جملة.`,
    ], [
      tx`The sinusoidal signal $u(t) = A\sin(\omega t + \varphi)$. $A$ is the **amplitude**, $\omega$ the **angular frequency** in $\mathrm{rad/s}$, and $\varphi$ the **phase** in radians. The period is $T_p = \frac{2\pi}{\omega}$, and the frequency in hertz is $f = \frac{1}{T_p} = \frac{\omega}{2\pi}$.`,
      tx`**Phase lag**: if one sine lags another by a time $\Delta t$, the phase difference is $\varphi = -\omega\,\Delta t$, or in degrees $-360° \times \frac{\Delta t}{T_p}$. A lag of a quarter period is $-90°$, and of half a period $-180°$.`,
      tx`**Why do we care about $-180°$?** Negative feedback subtracts the measurement. If the sine is delayed by half a period around the loop, its sign flips, so the subtraction becomes an addition: the correction pushes with the error, not against it. If the gain around the loop is 1 or more at that frequency, the loop oscillates without stopping. That is the whole idea of stability in one sentence.`,
    ]),
    widget: () => plotWidget({
      label: 'φ (°)', min: -180, max: 0, step: 5, value: -45, tMax: 12.6, yMin: -1.3, yMax: 1.3,
      curves: (ph) => [{ f: (t) => Math.sin(t), color: '#ffd27a', label: 'sin(t)' }, { f: (t) => Math.sin(t + (ph * Math.PI) / 180), color: '#7fd1ff', label: 'sin(t + φ)' }],
      note: (ph) => L(`تأخر ${(-ph / 360 * 2 * Math.PI).toFixed(2)} s عند ω = 1 rad/s.${ph === -180 ? ' نصف دور: الجيب مقلوب.' : ''}`, `A lag of ${(-ph / 360 * 2 * Math.PI).toFixed(2)} s at ω = 1 rad/s.${ph === -180 ? ' Half a period: the sine is flipped.' : ''}`),
    }),
  },
  {
    id: 'complex', title: L('الأعداد المركّبة و$e^{i\\omega t}$', 'Complex numbers and $e^{i\\omega t}$'),
    paras: L([
      tx`نعرّف $i$ بأنه عدد مربعه $-1$: $i^2 = -1$. **العدد المركّب** $z = a + ib$ له جزء حقيقي $a$ وجزء تخيلي $b$، ونرسمه نقطةً في المستوى: $a$ أفقيًّا و$b$ رأسيًّا.`,
      tx`**المقدار والزاوية**: بُعد النقطة عن الأصل $|z| = \sqrt{a^2 + b^2}$، وزاويتها عن المحور الحقيقي $\arg z = \operatorname{atan2}(b, a)$. **الضرب** يضرب المقادير ويجمع الزوايا: $|z_1 z_2| = |z_1||z_2|$ و$\arg(z_1 z_2) = \arg z_1 + \arg z_2$. والقسمة تقسم المقادير وتطرح الزوايا.`,
      tx`**صيغة أويلر**: $$e^{i\theta} = \cos\theta + i\sin\theta.$$ برهان قصير بالمشتقة: الدالة $f(\theta) = e^{-i\theta}(\cos\theta + i\sin\theta)$ مشتقتها $-ie^{-i\theta}(\cos\theta + i\sin\theta) + e^{-i\theta}(-\sin\theta + i\cos\theta) = 0$، فهي ثابتة، و$f(0) = 1$. فإن $e^{i\theta}$ نقطة على دائرة نصف قطرها 1 بزاوية $\theta$.`,
      tx`**لماذا نحتاجها؟** (1) الجذر المركّب $\lambda = \sigma + i\omega$ يعطي $e^{\lambda t} = e^{\sigma t}(\cos\omega t + i\sin\omega t)$: جيب ضرب في أسّية. $\sigma < 0$ يضمحل، و$\sigma > 0$ ينفجر. فالجزء الحقيقي للجذر يقرر الاستقرار، والتخيلي يقرر تردد التذبذب. (2) الجيب $\cos\omega t$ هو الجزء الحقيقي من $e^{i\omega t}$، ومشتقة $e^{i\omega t}$ هي $i\omega\,e^{i\omega t}$: الاشتقاق صار ضربًا في $i\omega$. هذه بذرة الاستجابة الترددية.`,
    ], [
      tx`We define $i$ as a number whose square is $-1$: $i^2 = -1$. A **complex number** $z = a + ib$ has a real part $a$ and an imaginary part $b$, and we draw it as a point in the plane: $a$ horizontally and $b$ vertically.`,
      tx`**Magnitude and angle**: the distance of the point from the origin is $|z| = \sqrt{a^2 + b^2}$, and its angle from the real axis is $\arg z = \operatorname{atan2}(b, a)$. **Multiplication** multiplies the magnitudes and adds the angles: $|z_1 z_2| = |z_1||z_2|$ and $\arg(z_1 z_2) = \arg z_1 + \arg z_2$. Division divides the magnitudes and subtracts the angles.`,
      tx`**Euler’s formula**: $$e^{i\theta} = \cos\theta + i\sin\theta.$$ A short proof with the derivative: the function $f(\theta) = e^{-i\theta}(\cos\theta + i\sin\theta)$ has derivative $-ie^{-i\theta}(\cos\theta + i\sin\theta) + e^{-i\theta}(-\sin\theta + i\cos\theta) = 0$, so it is constant, and $f(0) = 1$. So $e^{i\theta}$ is a point on a circle of radius 1 at angle $\theta$.`,
      tx`**Why do we need it?** (1) The complex root $\lambda = \sigma + i\omega$ gives $e^{\lambda t} = e^{\sigma t}(\cos\omega t + i\sin\omega t)$: a sine multiplied by an exponential. $\sigma < 0$ decays, and $\sigma > 0$ blows up. So the real part of the root decides stability, and the imaginary part decides the frequency of oscillation. (2) The sine $\cos\omega t$ is the real part of $e^{i\omega t}$, and the derivative of $e^{i\omega t}$ is $i\omega\,e^{i\omega t}$: differentiation has become multiplication by $i\omega$. This is the seed of the frequency response.`,
    ]),
  },
  {
    id: 'laplace', title: L('تحويل لابلاس: المشتقة تصير ضربًا', 'The Laplace transform: the derivative becomes multiplication'),
    paras: L([
      tx`**التعريف**: $$Y(s) = \mathcal{L}\{y\} = \int_0^\infty y(t)\,e^{-st}\,dt.$$ نضرب الدالة في $e^{-st}$ ونكامل. الناتج دالة في $s$ لا في $t$. لا يحتاج إلا إلى التكامل.`,
      tx`**تحويلات تحسبها بنفسك**: الثابت 1: $\int_0^\infty e^{-st}dt = \frac{1}{s}$. والأسّية $e^{-at}$: $\int_0^\infty e^{-(s+a)t}dt = \frac{1}{s+a}$.`,
      tx`**الخاصية الذهبية** (بالتكامل بالأجزاء): $$\mathcal{L}\{\dot y\} = \int_0^\infty \dot y\,e^{-st}dt = \big[y\,e^{-st}\big]_0^\infty + s\int_0^\infty y\,e^{-st}dt = sY(s) - y(0).$$ إذا بدأنا من السكون ($y(0) = 0$) فالاشتقاق ضرب في $s$، والتكامل قسمة على $s$. فالمعادلة التفاضلية تصير جبرية.`,
      tx`**مثال**: $T\dot y + y = Ku$ تصير $TsY + Y = KU$، فإن $Y = \frac{K}{1 + sT}U$. **والزمن الميت**: تأخير الإشارة $L$ ثانية يضرب تحويلها في $e^{-sL}$ (غيّر المتغير $t \to t + L$ في التكامل).`,
      tx`**نظرية القيمة النهائية**: إذا استقرت المنظومة فإن $\lim_{t\to\infty} y(t) = \lim_{s\to 0} sY(s)$. لخطوة $U = \frac{1}{s}$ في $\frac{K}{1+sT}$: $s \cdot \frac{K}{1+sT}\cdot\frac{1}{s} \to K$. هو الكسب الساكن.`,
    ], [
      tx`**Definition**: $$Y(s) = \mathcal{L}\{y\} = \int_0^\infty y(t)\,e^{-st}\,dt.$$ We multiply the function by $e^{-st}$ and integrate. The result is a function of $s$, not of $t$. It needs nothing but integration.`,
      tx`**Transforms you can compute yourself**: the constant 1: $\int_0^\infty e^{-st}dt = \frac{1}{s}$. The exponential $e^{-at}$: $\int_0^\infty e^{-(s+a)t}dt = \frac{1}{s+a}$.`,
      tx`**The golden property** (by integration by parts): $$\mathcal{L}\{\dot y\} = \int_0^\infty \dot y\,e^{-st}dt = \big[y\,e^{-st}\big]_0^\infty + s\int_0^\infty y\,e^{-st}dt = sY(s) - y(0).$$ If we start from rest ($y(0) = 0$), differentiation is multiplication by $s$, and integration is division by $s$. So the differential equation becomes algebraic.`,
      tx`**Example**: $T\dot y + y = Ku$ becomes $TsY + Y = KU$, so $Y = \frac{K}{1 + sT}U$. **Dead time**: delaying a signal by $L$ seconds multiplies its transform by $e^{-sL}$ (change the variable $t \to t + L$ in the integral).`,
      tx`**The final value theorem**: if the system is stable, then $\lim_{t\to\infty} y(t) = \lim_{s\to 0} sY(s)$. For a step $U = \frac{1}{s}$ into $\frac{K}{1+sT}$: $s \cdot \frac{K}{1+sT}\cdot\frac{1}{s} \to K$. That is the static gain.`,
    ]),
  },
  {
    id: 'tf', title: L('دالة التحويل والحلقة المغلقة', 'The transfer function and the closed loop'),
    paras: L([
      tx`**دالة التحويل** $G(s) = \frac{Y(s)}{U(s)}$ (بدءًا من السكون): تلخص المنظومة كلها في كسر. أمثلة من اللعبة: العوسق (بلا تأخر محرك) $G(s) = \frac{1}{ms^2 + bs}$، والرتبة الأولى مع زمن ميت $G(s) = \frac{K}{1 + sT}e^{-sL}$، والعملية العامة في الكتاب $\frac{K}{(1+sT)^n}e^{-sL}$.`,
      tx`**متحكم PID**: $u = K_p e + K_i\int e\,dt + K_d\dot e$، فبالتحويل $$C(s) = K_p + \frac{K_i}{s} + K_d s = K_p\left(1 + \frac{1}{sT_i} + sT_d\right).$$`,
      tx`**الحلقة المغلقة**: $Y = GU$ و$U = C(R - Y)$. عوّض: $Y = GC(R - Y)$، فإن $$\frac{Y}{R} = \frac{GC}{1 + GC}.$$ و$L = GC$ اسمه **كسب الحلقة** (loop transfer function). والاضطراب $l$ الداخل عند مدخل العملية: $\frac{Y}{L_d} = \frac{G}{1 + GC}$. والمقام $1 + GC$ مشترك: هو الذي يقرر الاستقرار.`,
      tx`**لماذا يزيل التكامل الخطأ الدائم؟** $\frac{E}{R} = \frac{1}{1 + GC}$. إذا كان في $C$ حد $\frac{K_i}{s}$ فإن $C \to \infty$ حين $s \to 0$، فإن $\frac{E}{R} \to 0$: لا خطأ بعد الخطوة (بنظرية القيمة النهائية، والحلقة مستقرة).`,
    ], [
      tx`**The transfer function** $G(s) = \frac{Y(s)}{U(s)}$ (starting from rest) sums up the whole system in one fraction. Examples from the game: the Kestrel (without motor lag) $G(s) = \frac{1}{ms^2 + bs}$, first order with dead time $G(s) = \frac{K}{1 + sT}e^{-sL}$, and the general process in the book $\frac{K}{(1+sT)^n}e^{-sL}$.`,
      tx`**The PID controller**: $u = K_p e + K_i\int e\,dt + K_d\dot e$, so after the transform $$C(s) = K_p + \frac{K_i}{s} + K_d s = K_p\left(1 + \frac{1}{sT_i} + sT_d\right).$$`,
      tx`**The closed loop**: $Y = GU$ and $U = C(R - Y)$. Substitute: $Y = GC(R - Y)$, so $$\frac{Y}{R} = \frac{GC}{1 + GC}.$$ $L = GC$ is called the **loop transfer function**. For the disturbance $l$ entering at the process input: $\frac{Y}{L_d} = \frac{G}{1 + GC}$. The denominator $1 + GC$ is shared: it is what decides stability.`,
      tx`**Why does the integral remove the steady-state error?** $\frac{E}{R} = \frac{1}{1 + GC}$. If $C$ has a term $\frac{K_i}{s}$, then $C \to \infty$ as $s \to 0$, so $\frac{E}{R} \to 0$: no error after the step (by the final value theorem, with the loop stable).`,
    ]),
  },
  {
    id: 'poles', title: L('الأقطاب والاستقرار', 'Poles and stability'),
    paras: L([
      tx`**الأقطاب** (poles) جذور مقام دالة التحويل. للحلقة المغلقة: جذور $1 + G(s)C(s) = 0$ بعد ضرب الكسور، أي **كثيرة الحدود المميِّزة**. هي القيم $\lambda$ نفسها التي وجدناها بتجربة $e^{\lambda t}$.`,
      tx`**القاعدة**: كل قطب $p$ يُسهم في الاستجابة بحد $e^{pt}$. إذا كانت كل الأقطاب في **نصف المستوى الأيسر** ($\operatorname{Re}\,p < 0$) اضمحلت الحدود كلها: الحلقة **مستقرة**. قطب واحد في الأيمن يكفي لتنفجر. والقطب الأقرب إلى المحور التخيلي هو الأبطأ، ويسمى **المسيطر** (dominant).`,
      tx`**شرط سريع بلا حساب جذور** (روث–هورفيتز): للدرجة الثانية $a_2\lambda^2 + a_1\lambda + a_0$: مستقرة إذا كانت المعاملات كلها موجبة. للثالثة $a_3\lambda^3 + a_2\lambda^2 + a_1\lambda + a_0$: معاملات موجبة **و** $a_2a_1 > a_3a_0$.`,
      tx`**مثال**: العوسق مع تأخر محرك $\tau$ ومتحكم تناسبي: $(ms^2 + bs)(\tau s + 1) + K_p = 0$، أي $m\tau s^3 + (m + b\tau)s^2 + bs + K_p = 0$. الشرط: $(m + b\tau)\,b > m\tau K_p$، فإن $K_p < \frac{(m + b\tau)b}{m\tau} = \frac{1.096 \times 1.2}{0.08} = 16.44\,\mathrm{N/m}$. هذا رقم الفصل الثاني.`,
    ], [
      tx`**Poles** are the roots of the denominator of the transfer function. For the closed loop: the roots of $1 + G(s)C(s) = 0$ after clearing the fractions, that is, of the **characteristic polynomial**. They are the same values $\lambda$ we found by trying $e^{\lambda t}$.`,
      tx`**The rule**: each pole $p$ contributes a term $e^{pt}$ to the response. If all the poles are in the **left half-plane** ($\operatorname{Re}\,p < 0$), all the terms decay: the loop is **stable**. One pole in the right half-plane is enough to make it blow up. The pole closest to the imaginary axis is the slowest one, and is called **dominant**.`,
      tx`**A quick test without computing roots** (Routh–Hurwitz): for degree two, $a_2\lambda^2 + a_1\lambda + a_0$: stable if all the coefficients are positive. For degree three, $a_3\lambda^3 + a_2\lambda^2 + a_1\lambda + a_0$: positive coefficients **and** $a_2a_1 > a_3a_0$.`,
      tx`**Example**: the Kestrel with motor lag $\tau$ and a proportional controller: $(ms^2 + bs)(\tau s + 1) + K_p = 0$, that is, $m\tau s^3 + (m + b\tau)s^2 + bs + K_p = 0$. The condition: $(m + b\tau)\,b > m\tau K_p$, so $K_p < \frac{(m + b\tau)b}{m\tau} = \frac{1.096 \times 1.2}{0.08} = 16.44\,\mathrm{N/m}$. This is the number from chapter 2.`,
    ]),
  },
  {
    id: 'freq', title: L('الاستجابة الترددية: بودي ونايكويست والهوامش', 'Frequency response: Bode, Nyquist and the margins'),
    paras: L([
      tx`أدخِل جيبًا $u = \sin\omega t$ في منظومة مستقرة وانتظر: يخرج جيب **بالتردد نفسه**، مكبَّرًا بـ $|G(i\omega)|$ ومتأخرًا بـ $\arg G(i\omega)$. السبب: $e^{i\omega t}$ تمر في المعادلة فلا يتغير إلا معاملها، لأن الاشتقاق ضرب في $i\omega$. فضع $s = i\omega$ في دالة التحويل.`,
      tx`**مثال**: $G = \frac{K}{1 + i\omega T}$: $|G| = \frac{K}{\sqrt{1 + \omega^2T^2}}$ و$\arg G = -\arctan(\omega T)$. الترددات البطيئة تمر بكسب $K$، والسريعة تُضعَف وتتأخر حتى $-90°$. **الزمن الميت** $e^{-i\omega L}$: مقداره 1 وطوره $-\omega L$، يزداد تأخرًا بلا حد. لهذا يصعب ضبط العمليات ذات الزمن الميت.`,
      tx`**مخطط بودي** (Bode): $|G(i\omega)|$ وطوره مقابل $\omega$ على محاور لوغاريتمية. **منحنى نايكويست** (Nyquist): النقاط $G(i\omega)$ نفسها مرسومة في المستوى المركّب حين يجري $\omega$ من 0 إلى ما لا نهاية.`,
      tx`**النقطة $-1$**: الحلقة على حافة التذبذب إذا وُجد تردد يكون عنده $L(i\omega) = G C = -1$، أي كسب 1 وتأخر $-180°$ (باب الجيب). **الكسب الحرج** $K_u$: الكسب التناسبي الذي يجعل منحنى $K_uG$ يمر بـ $-1$، والدور الحرج $T_u = 2\pi/\omega_u$.`,
      tx`**الهوامش**: **هامش الكسب** $A_m$: كم نضرب الكسب قبل أن يبلغ المنحنى $-1$. **هامش الطور** $\varphi_m$: كم تأخرًا إضافيًّا يُحتمل عند التردد الذي $|L| = 1$. **الحساسية القصوى** $M_s = \max_\omega \left|\frac{1}{1 + L(i\omega)}\right|$، ومقلوبها أقرب مسافة من المنحنى إلى $-1$. الكتاب يوصي بـ $M_s$ بين 1.2 و2 تقريبًا: الأصغر أحذر وأبطأ.`,
    ], [
      tx`Feed a sine $u = \sin\omega t$ into a stable system and wait: a sine comes out **at the same frequency**, amplified by $|G(i\omega)|$ and delayed by $\arg G(i\omega)$. The reason: $e^{i\omega t}$ passes through the equation and only its coefficient changes, because differentiation is multiplication by $i\omega$. So put $s = i\omega$ into the transfer function.`,
      tx`**Example**: $G = \frac{K}{1 + i\omega T}$: $|G| = \frac{K}{\sqrt{1 + \omega^2T^2}}$ and $\arg G = -\arctan(\omega T)$. Slow frequencies pass with gain $K$; fast ones are weakened and delayed, up to $-90°$. **Dead time** $e^{-i\omega L}$: its magnitude is 1 and its phase is $-\omega L$, a lag that grows without limit. This is why processes with dead time are hard to tune.`,
      tx`**The Bode plot**: $|G(i\omega)|$ and its phase against $\omega$ on logarithmic axes. **The Nyquist curve**: the same points $G(i\omega)$ drawn in the complex plane as $\omega$ runs from 0 to infinity.`,
      tx`**The point $-1$**: the loop is on the edge of oscillation if there is a frequency at which $L(i\omega) = G C = -1$, that is, gain 1 and a lag of $-180°$ (see the section on the sine). **The ultimate gain** $K_u$: the proportional gain that makes the curve $K_uG$ pass through $-1$; the ultimate period is $T_u = 2\pi/\omega_u$.`,
      tx`**The margins**: the **gain margin** $A_m$: how much we can multiply the gain before the curve reaches $-1$. The **phase margin** $\varphi_m$: how much extra lag can be tolerated at the frequency where $|L| = 1$. The **maximum sensitivity** $M_s = \max_\omega \left|\frac{1}{1 + L(i\omega)}\right|$, and its inverse is the shortest distance from the curve to $-1$. The book recommends $M_s$ roughly between 1.2 and 2: smaller is more cautious and slower.`,
    ]),
  },
  {
    id: 'discrete', title: L('العيّنات: المتحكم الرقمي', 'Sampling: the digital controller'),
    paras: L([
      tx`المتحكم الرقمي يقرأ القياس كل $h$ ثانية، ويحسب الأمر، ثم **يثبته** حتى العيّنة التالية (تثبيت من الرتبة الصفرية، ZOH). الأمر سلّم لا منحنى ناعم.`,
      tx`**التثبيت يؤخّر**: السلّم يتأخر في المتوسط نصف خطوة عن المنحنى الذي يقرّبه، أي زمن ميت إضافي نحو $\frac{h}{2}$. عند التردد $\omega$ يضيف تأخر طور $-\omega h/2$. لهذا يُختار $h$ صغيرًا مقارنةً بأزمنة الحلقة.`,
      tx`**التشوّه بالتداخل** (aliasing): جيب تردده فوق نصف تردد العيّنات ($\omega > \pi/h$) يبدو في العيّنات جيبًا أبطأ لا وجود له. العلاج مرشّح تمرير منخفض قبل أخذ العيّنات (anti-aliasing filter).`,
      tx`**PID رقمي** (كما في اللعبة): $$\begin{aligned} e[k] &= r[k] - y_m[k] \\ P &= K_p\,e[k] \\ \hat v[k] &= \text{مرشّح}\big((y_m[k] - y_m[k-1])/h\big) \\ D &= -K_d\,\hat v[k] \\ u[k] &= \operatorname{sat}(u_0 + P + I[k] + D) \\ I[k+1] &= I[k] + h\,K_i\,e[k] \end{aligned}$$ يُرسَل $u[k]$ أولًا ثم يُحدَّث $I$: هكذا يوصي الكتاب ليقصر التأخر بين القراءة والأمر.`,
    ], [
      tx`A digital controller reads the measurement every $h$ seconds, computes the command, then **holds** it until the next sample (a zero-order hold, ZOH). The command is a staircase, not a smooth curve.`,
      tx`**Holding adds delay**: on average the staircase lags half a step behind the curve it approximates, which is extra dead time of about $\frac{h}{2}$. At frequency $\omega$ it adds a phase lag of $-\omega h/2$. This is why $h$ is chosen small compared with the times of the loop.`,
      tx`**Aliasing**: a sine with a frequency above half the sampling frequency ($\omega > \pi/h$) looks, in the samples, like a slower sine that does not exist. The cure is a low-pass filter before sampling (an anti-aliasing filter).`,
      tx`**Digital PID** (as in the game): $$\begin{aligned} e[k] &= r[k] - y_m[k] \\ P &= K_p\,e[k] \\ \hat v[k] &= \text{filter}\big((y_m[k] - y_m[k-1])/h\big) \\ D &= -K_d\,\hat v[k] \\ u[k] &= \operatorname{sat}(u_0 + P + I[k] + D) \\ I[k+1] &= I[k] + h\,K_i\,e[k] \end{aligned}$$ $u[k]$ is sent first, then $I$ is updated: the book recommends this so that the delay between reading and command stays short.`,
    ]),
  },
];

// استجابة الخطوة لـ ω0²/(s² + 2ζω0 s + ω0²)
function stepResp2(z, w, t) {
  if (z < 1) { const wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t)); }
  if (Math.abs(z - 1) < 1e-6) return 1 - Math.exp(-w * t) * (1 + w * t);
  const r = w * Math.sqrt(z * z - 1), p1 = -z * w + r, p2 = -z * w - r;
  return 1 + (p2 * Math.exp(p1 * t) - p1 * Math.exp(p2 * t)) / (p1 - p2);
}

export class PrimerScreen {
  constructor(app, arg) { this.app = app; this.arg = arg; }
  mount(root) {
    document.title = L('التمهيد الرياضي · ساعي الوادي', 'Math primer · Canyon Courier');
    const nav = h('nav.ref-nav', { 'aria-label': L('أبواب التمهيد', 'Primer sections') }, h('ol', {}, PRIMER.map((p, i) => h('li', {}, h('a', { href: `#primer/${p.id}`, 'aria-current': p.id === this.arg ? 'true' : null }, `${i + 1}. `, p.title)))));
    const sections = PRIMER.map((p, i) => h('section.ref-topic', { id: `primer-${p.id}` },
      h('h2', {}, `${i + 1}. `, p.title),
      ...p.paras.map((t) => h('p', {}, t)),
      p.widget ? p.widget() : null,
      h('p.ref-links', {}, i > 0 ? h('a', { href: `#primer/${PRIMER[i - 1].id}` }, L(`→ ${plain(PRIMER[i - 1].title)}`, `← ${plain(PRIMER[i - 1].title)}`)) : null, i < PRIMER.length - 1 ? h('a', { href: `#primer/${PRIMER[i + 1].id}` }, L(`${plain(PRIMER[i + 1].title)} ←`, `${plain(PRIMER[i + 1].title)} →`)) : null)));
    this.root = h('div.screen.ref', {}, head(this.app, L('المرجع', 'Reference'), L('التمهيد الرياضي', 'Math primer')),
      h('div.ref-body.primer', {},
        h('p', {}, L(tx`لا يفترض هذا التمهيد إلا المشتقة والتكامل. كل باب يبني على ما قبله، وكل معادلة مشروحة رمزًا رمزًا. ارجع إليه كلما ذكرت مهمةٌ أداةً لا تعرفها.`, tx`This primer assumes only derivatives and integrals. Each section builds on the ones before it, and every equation is explained symbol by symbol. Come back to it whenever a mission mentions a tool you do not know.`)),
        nav, ...sections));
    root.append(this.root);
    if (this.arg) requestAnimationFrame(() => document.getElementById(`primer-${this.arg}`)?.scrollIntoView({ block: 'start' }));
  }
}
