// الفصول 1–4: مدرسة التحويم، البوابة الضيقة، الكابح المفقود، الطرد الثقيل.
// الترتيب P ← D ← I: يلقى اللاعب القصور الذاتي قبل الحِمل الدائم.
// كل معادلة TeX داخل $…$، وكل شرح يبدأ من المشتقة والتكامل وحدهما (انظر docs/STYLE_AR.md).

import { h, clear, fmt, sgn } from '../../ui/dom.js';
import { fly, predict, choice, numeric, segment, info, bridge, compareTable } from '../../ui/beats.js';
import { drone, scene, archCheck, ARCH1, M, flyNow, fmtN, sgnN } from './common.js';
import { L } from '../../i18n.js';

const tx = String.raw;
const FONT = '12px "IBM Plex Sans Arabic", system-ui';

// ---- مراحل خاصة -------------------------------------------------------------------------------------

// حرّك الهدف وشاهد الفجوة الموقَّعة تكبر وتصغر وتنقلب. العوسق معلّق يدويًا بلا تحكم.
const targetExplore = {
  kind: 'target',
  enter(api) {
    const { fv, ctx } = api;
    api.keeper(L('إلامَ ينظر الطيار الآلي؟ اسحب الضوء صعودًا ونزولًا، وراقب المسافة بين موضع الضوء وموضع العوسق.', 'What should the autopilot look at? Drag the light up and down, and watch the distance between where the light is and where Kestrel is.'), 'point');
    api.objective(L('حرّك الهدف حتى تصير الفجوة موجبة، ثم سالبة.', 'Move the target until the gap is positive, then negative.'));
    fv.setup({ cfg: drone({ ctrl: { mode: 'manual' }, target: { r0: 1.2 }, duration: 40, init: { y: 1.2 } }), scene: scene({ band: { half: 0.1 } }), planFromLog: true, ghost: false, panels: ['height'], showSpeed: false, scopeOpen: false });
    fv.launch();
    const seen = { pos: false, neg: false, zero: false };
    const out = h('p.gapread', { 'aria-live': 'polite', dir: 'ltr' }, 'e = r − y = 0.00 m');
    const slider = h('input.range.target-slider', { type: 'range', min: 0.2, max: 2.8, step: 0.05, value: 1.2, 'aria-label': L('ارتفاع الضوء بالمتر', 'Light height in metres') });
    const fb = h('div.feedback');
    const check = () => {
      const s = fv.session.log.at(-1); if (!s) return;
      const g = Number(slider.value) - s.ym;
      out.textContent = `e = r − y = ${fmt(Number(slider.value), 2)} − ${fmt(s.ym, 2)} = ${sgn(g, 2)} m`;
      if (g > 0.3) seen.pos = true; if (g < -0.3) seen.neg = true; if (Math.abs(g) < 0.05 && (seen.pos || seen.neg)) seen.zero = true;
      if (seen.pos && seen.neg && !ctx.store.explored) {
        ctx.store.explored = true;
        clear(fb);
        const q = choice({
          question: L('كبرت الفجوة وصغرت وانقلبت إشارتها. إلامَ ينبغي أن ينظر الطيار الآلي ليقرر شدة الدفع؟', 'The gap grew, shrank and changed sign. What should the autopilot look at to decide how hard to push?'),
          options: [{ id: 'gap', text: L('إلى الفجوة الموقَّعة: الهدف ناقص الارتفاع المقيس', 'The signed gap: the target minus the measured height') }, { id: 'height', text: L('إلى الارتفاع وحده', 'The height alone') }, { id: 'thrust', text: L('إلى مقدار الدفع الذي يبذله', 'How much thrust it is using') }, { id: 'clock', text: L('إلى مدة طيرانه', 'How long it has been flying') }],
          answer: 'gap',
          feedback: (c, id) => (id === 'gap' ? L(tx`أصبت. إشارتها تقول في أي اتجاه يدفع، ومقدارها يقول كم هو بعيد. هذه الفجوة الموقَّعة اسمها **الخطأ** (error): $e = r - y_m$.`, tx`Right. Its sign says which way to push, and its size says how far off it is. This signed gap is called the **error**: $e = r - y_m$.`) : id === 'height' ? L('الارتفاع وحده لا يقول «منخفض جدًّا» ما لم تعرف موضع الضوء.', 'Height alone cannot say “too low” unless you know where the light is.') : L('هذا يخبرك بما يفعله الآن، لا بالموضع الذي ينبغي أن يكون فيه.', 'That tells you what it is doing now, not where it should be.')),
          record: 'explanation',
        });
        q.enter({ ...api, ui: (el) => fb.append(el) });
      }
    };
    slider.addEventListener('input', () => { fv.session.live({ type: 'target', r: Number(slider.value), silent: true }); check(); });
    const off = fv.on('change', check);
    api.ui(h('div.beat-target', {}, h('label.big-slider', {}, L('ارتفاع الضوء ', 'Light height '), slider), out, fb));
    api.cleanup(off); api.cleanup(() => fv.session.pause());
  },
};

// اربط مصطلحات الحلقة بما تراه في الوادي.
const matchLoop = {
  kind: 'match',
  enter(api) {
    api.keeper(L('قبل أن يطير العوسق وحده، سمِّ أجزاء الحلقة. لكل مصطلح شيء واحد تراه أمامك.', 'Before Kestrel flies itself, name the parts of the loop. Each term belongs to one thing you can see.'), 'point');
    api.objective(L('اربط كل مصطلح بما يقابله في الوادي.', 'Match each term to what it is in the canyon.'));
    api.fv.setup({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: 2 }, duration: 6, init: { y: 2 }, disturbances: [{ type: 'gust', t: 1.5, dur: 0.4, F: 6 }], sensor: { noise: 0.01 }, seed: 3 }), scene: scene(), ghost: false });
    api.fv.session.completeNow(); api.fv.session.scrub(170);
    const words = [
      ['reference', L('المرجع (reference)', 'Reference'), L('شريط الضوء: حيث ينبغي أن يكون العوسق (r)', 'The light band: where Kestrel should be (r)')],
      ['measurement', L('القياس (measurement)', 'Measurement'), L('قراءة مقياس الارتفاع بجانب العوسق (yₘ)', 'The altimeter reading beside Kestrel (yₘ)')],
      ['error', L('الخطأ (error)', 'Error'), L('سهم الفجوة: الضوء ناقص القراءة (e = r − yₘ)', 'The gap arrow: light minus reading (e = r − yₘ)')],
      ['command', L('إشارة التحكم (control signal)', 'Control signal'), L('الدفع الذي يطلبه الطيار الآلي (u)', 'The thrust the autopilot asks for (u)')],
      ['disturbance', L('الاضطراب (disturbance)', 'Disturbance'), L('الهبّة التي تثني الأعلام (L)', 'The gust bending the streamers (L)')],
    ];
    const order = [3, 0, 4, 1, 2];
    const sel = {};
    const rows = words.map(([w, name]) => {
      const s = h('select', { 'aria-label': L(`${name} هو…`, `${name} is…`) }, h('option', { value: '' }, L('اختر…', 'Choose…')), ...order.map((i) => h('option', { value: words[i][0] }, words[i][2])));
      s.addEventListener('change', () => { sel[w] = s.value; });
      return h('label.match-row', {}, h('strong', {}, name), s);
    });
    const fb = h('div.feedback');
    let first = true;
    const btn = h('button.btn.primary', { type: 'button', onclick: () => {
      const wrong = words.filter(([w]) => sel[w] !== w).map(([, name]) => name);
      api.record('explanation', wrong.length === 0, { firstTry: first }); first = false;
      clear(fb);
      if (!wrong.length) { fb.append(h('p.ok', {}, L('✓ الخمسة كلها. الحلقة: المرجع ناقص القياس يساوي الخطأ ← المتحكم ← إشارة التحكم ← المحرك، والاضطراب يدفع العوسق في أثناء ذلك.', '✓ All five. The loop: reference minus measurement equals error → controller → control signal → motor, while the disturbance pushes on Kestrel.')), h('button.btn.primary.continue', { type: 'button', onclick: () => api.next() }, L('تابِع ←', 'Continue →'))); }
      else fb.append(h('p.bad', {}, L(`✗ أعد النظر في: ${wrong.join('، ')}. الراسم عند 1.70 s يُظهر الهبّة والاستجابة لها.`, `✗ Look again at: ${wrong.join(', ')}. The scope at 1.70 s shows the gust and the response to it.`)));
    } }, L('تحقَّق', 'Check'));
    api.ui(h('div.beat-match', {}, ...rows, btn, fb));
  },
};

// ---- الفصول -----------------------------------------------------------------------------------------
export const CH01_04 = [
  {
    id: 'ch1', num: 1, title: L('مدرسة التحويم', 'Hover school'), place: L('مهبط الفجر', 'Dawn pad'), skill: L('المرجع والقياس والخطأ وإشارة التحكم والاضطراب، وإشارة التصحيح.', 'Reference, measurement, error, control signal and disturbance; the sign of a correction.'),
    missions: [
      {
        id: 'c1-light', title: L('إلى الضوء', 'Into the light'),
        outro: L('بلغت القارورة النافذة، وأُوقد أول قنديل في الوادي.', 'The vial reached the window. The first lantern in the valley is lit.'),
        explain: {
          show: (c, s) => L(tx`إذا أفلتَّ التحكم عاد الدفع إلى دفع التحويم، غير أنّ العوسق يظل متحركًا: لا يبطئه إلا احتكاك الهواء ($b = 1.2\,\mathrm{N\,s/m}$). سرعته الآن ${sgnN(s.v)} m/s.`, tx`Releasing the control returns thrust to hover thrust, but Kestrel keeps moving: only air drag slows it ($b = 1.2\,\mathrm{N\,s/m}$). Its speed now: ${sgnN(s.v)} m/s.`),
          derive: [
            L(tx`**قانون نيوتن الثاني.** التسارع مشتقة السرعة: $a = \dot v = \frac{dv}{dt}$، والسرعة مشتقة الارتفاع: $v = \dot y$. والقانون يقول: الكتلة في التسارع تساوي مجموع القوى. على العوسق ثلاث قوى: دفع المحرك $F$ إلى أعلى، ووزنه $mg$ إلى أسفل، واحتكاك الهواء $b\dot y$ يعاكس الحركة:`, tx`**Newton’s second law.** Acceleration is the derivative of speed: $a = \dot v = \frac{dv}{dt}$, and speed is the derivative of height: $v = \dot y$. The law says: mass times acceleration equals the sum of the forces. Three forces act on Kestrel: motor thrust $F$ upward, its weight $mg$ downward, and air drag $b\dot y$ against the motion:`),
            tx`$$m\ddot y = F - mg - b\dot y$$`,
            L(tx`$\ddot y$ هي المشتقة الثانية للارتفاع (أي التسارع). الوحدات: $m$ بالكيلوغرام، والقوى بالنيوتن، و$b$ بوحدة $\mathrm{N\,s/m}$ لأن $b\dot y$ قوة.`, tx`$\ddot y$ is the second derivative of height (the acceleration). Units: $m$ in kilograms, forces in newtons, and $b$ in $\mathrm{N\,s/m}$, because $b\dot y$ is a force.`),
            L(tx`**بعد الإفلات.** دفع التحويم يساوي الوزن: $F = mg$، فيبقى $m\dot v = -bv$. نبحث عن دالة مشتقتها تساوي ثابتًا مضروبًا فيها: إنها الدالة الأسية. جرّب $v(t) = v_0 e^{-bt/m}$ واشتقها: $\dot v = -\frac{b}{m} v_0 e^{-bt/m} = -\frac{b}{m}v$. تحققت المعادلة، ومعناها أن السرعة تضمحل ولا تنعدم فجأة.`, tx`**After you let go.** Hover thrust equals the weight: $F = mg$, which leaves $m\dot v = -bv$. We need a function whose derivative is a constant times itself: the exponential. Try $v(t) = v_0 e^{-bt/m}$ and differentiate: $\dot v = -\frac{b}{m} v_0 e^{-bt/m} = -\frac{b}{m}v$. The equation holds. It means the speed decays; it does not drop to zero at once.`),
            L(tx`**المسافة التي ينزلقها.** المسافة تكامل السرعة: $$\Delta y = \int_0^{\infty} v_0 e^{-bt/m}\,dt = v_0\frac{m}{b}.$$ مثال: أفلتَّ وهو يصعد بسرعة $1\,\mathrm{m/s}$ فيصعد بعدها $1 \times \frac{1}{1.2} \approx 0.83\,\mathrm{m}$. (تأخر المحرك $0.08\,\mathrm{s}$ يزيدها قليلًا.)`, tx`**How far it coasts.** Distance is the integral of speed: $$\Delta y = \int_0^{\infty} v_0 e^{-bt/m}\,dt = v_0\frac{m}{b}.$$ Example: you let go while it climbs at $1\,\mathrm{m/s}$, so it rises another $1 \times \frac{1}{1.2} \approx 0.83\,\mathrm{m}$. (The motor lag of $0.08\,\mathrm{s}$ adds a little more.)`),
          ],
          deriveCase: { question: L(tx`أفلتَّ التحكم والعوسق يصعد بسرعة $0.6\,\mathrm{m/s}$. احسب بالعلاقة $\Delta y = v_0 m / b$ مع $m = 1\,\mathrm{kg}$ و$b = 1.2\,\mathrm{N\,s/m}$: كم ينزلق بعد ذلك؟`, tx`You let go while Kestrel climbs at $0.6\,\mathrm{m/s}$. Use $\Delta y = v_0 m / b$ with $m = 1\,\mathrm{kg}$ and $b = 1.2\,\mathrm{N\,s/m}$: how much farther does it coast?`), value: () => 0.6 / 1.2, tol: { abs: 0.03 }, unit: 'm', hints: () => [L(tx`المسافة $= v_0 \times m / b$.`, tx`Distance $= v_0 \times m / b$.`)], solution: () => tx`$0.6 \times 1 / 1.2 = 0.50\,\mathrm{m}$.` },
        },
        beats: [
          fly({
            say: L('ارفع القارورة إلى الضوء، وأفلت التحكم حين تظن أنه سيقف.', 'Lift the vial into the light, and let go of the control when you think it will stop.'),
            mood: 'point',
            objective: L('اضغط ▲ (أو ↑ أو W) للصعود، و▼ للنزول. أبقِ العوسق في الضوء ثانية كاملة.', 'Press ▲ (or ↑ or W) to climb and ▼ to sink. Keep Kestrel in the light for one full second.'),
            setup: () => ({
              cfg: drone({ ctrl: { mode: 'manual' }, target: { r0: 2 }, duration: 20, init: { y: 0.8 }, params: { ground: 0 } }),
              scene: scene({ band: { half: 0.15 }, ground: 0, padY: 0, yMin: -1.1 }), manual: true, manualStep: 3, panels: ['height', 'thrust'], showGap: false, ghost: true,
              stopWhen: (log) => M.hold(log, 2, 0.15, 1).ok, scopeOpen: false, autoOpenScope: false,
            }),
            check: (run) => {
              const hd = M.hold(run.log, 2, 0.15, 1);
              return hd.ok ? { ok: true, msg: L(`دخل الضوء عند ${hd.start.toFixed(2)} s. أفلتَّ مبكرًا بما يكفي ليوقفه الاحتكاك.`, `In the light from ${hd.start.toFixed(2)} s. You let go early enough for drag to stop it.`), marks: [{ t: hd.start, label: L('في الضوء', 'in the light'), kind: 'hold' }] }
                : { ok: false, msg: L('لم يبقَ العوسق في الضوء ثانية كاملة. الإفلات يعيد الدفع إلى دفع التحويم، والطائرة تظل متحركة.', 'Kestrel did not stay in the light for a full second. Letting go returns thrust to hover thrust, and the drone keeps moving.') };
            },
            coach: () => ({ r1: 2, band: 0.15 }),
            record: 'control',
          }),
        ],
      },
      {
        id: 'c1-look', title: L('إلامَ ينظر الطيار الآلي؟', 'What should the autopilot look at?'),
        explain: {
          show: (c, s) => L(tx`يقارن الطيار الآلي الضوء ($r = ${fmtN(s.r)}\,\mathrm{m}$) بالقراءة ($y_m = ${fmtN(s.ym)}\,\mathrm{m}$). الفجوة $e = ${(s.e).toFixed(2)}\,\mathrm{m}$ هي التي تقرر الدفع.`, tx`The autopilot compares the light ($r = ${fmtN(s.r)}\,\mathrm{m}$) with the reading ($y_m = ${fmtN(s.ym)}\,\mathrm{m}$). The gap $e = ${(s.e).toFixed(2)}\,\mathrm{m}$ decides the push.`),
          derive: [
            L(tx`**الخطأ** $e = r - y_m$. إذا كان $e > 0$ فالعوسق أخفض من الهدف، فادفع إلى أعلى. وإذا كان $e < 0$ فهو أعلى منه، فادفع إلى أسفل.`, tx`**Error** $e = r - y_m$. If $e > 0$, Kestrel is below the target, so push up. If $e < 0$, it is above it, so push down.`),
            L(tx`هذه هي **التغذية الراجعة** (feedback): يُقاس المخرج ويُرجَع إلى المتحكم فيقارنه بالمرجع. وتُسمّى **سالبة** لأن التصحيح يعاكس الانحراف: الارتفاع الزائد يُنقص الدفع.`, tx`This is **feedback**: the output is measured and fed back to the controller, which compares it with the reference. It is called **negative** feedback because the correction opposes the deviation: too much height reduces the thrust.`),
            L(tx`**المتحكم التناسبي** (P): الدفع الإضافي فوق دفع التحويم يتناسب مع الخطأ: $$P = K_p\, e.$$ الوحدات: $K_p$ بوحدة $\mathrm{N/m}$، و$e$ بالمتر، فيكون $P$ بالنيوتن. $K_p$ اسمه **الكسب التناسبي** (proportional gain): كم نيوتنًا يضيف لكل متر من الخطأ.`, tx`**The proportional controller** (P): the extra thrust above hover thrust is proportional to the error: $$P = K_p\, e.$$ Units: $K_p$ in $\mathrm{N/m}$ and $e$ in metres, so $P$ is in newtons. $K_p$ is the **proportional gain**: how many newtons it adds for each metre of error.`),
            L(tx`فإشارة التحكم كلها $u = u_0 + K_p e$، و$u_0 = mg$ دفع التحويم الذي يحمل الوزن.`, tx`So the whole control signal is $u = u_0 + K_p e$, where $u_0 = mg$ is the hover thrust that carries the weight.`),
          ],
        },
        beats: [
          targetExplore,
          matchLoop,
          info({
            say: L(tx`هذه هي الحلقة المغلقة (closed loop). كل $0.01\,\mathrm{s}$ يفعل المتحكم أربعة أشياء بالترتيب: يقرأ $y_m$، ويحسب $e = r - y_m$، ويحسب $u = u_0 + K_p e$، ويرسل $u$ إلى المحرك. ثم يتحرك العوسق فتتغير القراءة، وتعود الحلقة.`, tx`This is the closed loop. Every $0.01\,\mathrm{s}$ the controller does four things in order: it reads $y_m$, computes $e = r - y_m$, computes $u = u_0 + K_p e$, and sends $u$ to the motor. Then Kestrel moves, the reading changes, and the loop goes round again.`),
            body: () => [
              h('p', {}, L(tx`$$r \;\longrightarrow\; e = r - y_m \;\longrightarrow\; u = u_0 + K_p e \;\longrightarrow\; \text{المحرك} \;\longrightarrow\; y \;\longrightarrow\; y_m$$`, tx`$$r \;\longrightarrow\; e = r - y_m \;\longrightarrow\; u = u_0 + K_p e \;\longrightarrow\; \text{motor} \;\longrightarrow\; y \;\longrightarrow\; y_m$$`)),
              h('p', {}, L(tx`لو حسب المتحكم الدفع من خطة مسبقة ولم ينظر إلى القياس لكانت الحلقة **مفتوحة** (open loop): لا ترى الهبّات ولا خطأ دفع التحويم. الحلقة المغلقة ترى أثر كل ذلك في $y_m$ فتصححه.`, tx`If the controller computed the thrust from a plan made in advance and never looked at the measurement, the loop would be **open** (open loop): it would not see the gusts, nor an error in the hover thrust. The closed loop sees the effect of all of these in $y_m$ and corrects it.`)),
            ],
          }),
          fly({
            say: L(tx`الآن يطير الطيار الآلي. له مقبض واحد: الكسب التناسبي $K_p$، نيوتنات من الدفع لكل متر من الفجوة. طِر صعودًا هادئًا ($K_p \le 2$) وصعودًا أقوى ($K_p \ge 4$)، بأي ترتيب شئت.`, tx`Now the autopilot flies. It has one knob: the proportional gain $K_p$, newtons of thrust per metre of gap. Fly a gentle climb ($K_p \le 2$) and a stronger climb ($K_p \ge 4$), in either order.`),
            objective: L(tx`طِر مرة بـ $K_p \le 2\,\mathrm{N/m}$ ومرة بـ $K_p \ge 4\,\mathrm{N/m}$.`, tx`Fly once with $K_p \le 2\,\mathrm{N/m}$ and once with $K_p \ge 4\,\mathrm{N/m}$.`),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 1.5 }, target: { r0: 2 }, duration: 6 }), scene: scene(), params: [{ id: 'Kp', min: 0.5, max: 8 }], panels: ['height', 'terms', 'thrust'] }),
            check: (run, ctx) => {
              const gentle = ctx.runs.find((r) => r.cfg.ctrl.Kp <= 2), strong = ctx.runs.find((r) => r.cfg.ctrl.Kp >= 4);
              if (gentle && strong) { ctx.store.gentle = gentle; ctx.store.strong = strong; return { ok: true, msg: L('طِرتَ الصعودين. قارن بينهما أدناه.', 'Both climbs flown. Compare them below.') }; }
              return { ok: false, msg: gentle ? L(tx`طِر الآن صعودًا أقوى: $K_p \ge 4$.`, tx`Now fly a stronger climb: $K_p \ge 4$.`) : L(tx`طِر الآن صعودًا هادئًا: $K_p \le 2$.`, tx`Now fly a gentle climb: $K_p \le 2$.`) };
            },
            coach: () => ({ r1: 2 }), deliver: false,
            onRun: (ctx, run, res, api, fb) => { if (res.ok) { api.fv.session.setGhost(ctx.store.gentle === run ? ctx.store.strong : ctx.store.gentle); fb.append(compareTable(ctx.store.gentle, ctx.store.strong, { labelA: L(`الهادئ Kp ${ctx.store.gentle.cfg.ctrl.Kp}`, `gentle Kp ${ctx.store.gentle.cfg.ctrl.Kp}`), labelB: L(`القوي Kp ${ctx.store.strong.cfg.ctrl.Kp}`, `strong Kp ${ctx.store.strong.cfg.ctrl.Kp}`) })); } },
          }),
          choice({
            question: (ctx) => L(tx`أي الصعودين دخل شريط الضوء (في حدود $10\,\mathrm{cm}$) أولًا: $K_p = ${ctx.store.gentle.cfg.ctrl.Kp}$ أم $K_p = ${ctx.store.strong.cfg.ctrl.Kp}$؟`, tx`Which climb entered the light band (within $10\,\mathrm{cm}$) first: $K_p = ${ctx.store.gentle.cfg.ctrl.Kp}$ or $K_p = ${ctx.store.strong.cfg.ctrl.Kp}$?`),
            options: (ctx) => [{ id: 'gentle', text: L(tx`الهادئ ($K_p = ${ctx.store.gentle.cfg.ctrl.Kp}$)`, tx`Gentle ($K_p = ${ctx.store.gentle.cfg.ctrl.Kp}$)`) }, { id: 'strong', text: L(tx`القوي ($K_p = ${ctx.store.strong.cfg.ctrl.Kp}$)`, tx`Strong ($K_p = ${ctx.store.strong.cfg.ctrl.Kp}$)`) }],
            answer: (ctx) => { const tg = M.crossing(ctx.store.gentle.log, 1.9)?.t ?? Infinity, ts = M.crossing(ctx.store.strong.log, 1.9)?.t ?? Infinity; return ts < tg ? 'strong' : 'gentle'; },
            feedback: (ctx, id, ans) => { const tg = M.crossing(ctx.store.gentle.log, 1.9)?.t, ts = M.crossing(ctx.store.strong.log, 1.9)?.t; const pg = M.peak(ctx.store.gentle.log).y, ps = M.peak(ctx.store.strong.log).y; return L(`دخل الهادئ الشريط ${tg ? 'عند ' + tg.toFixed(2) + ' s' : 'قطّ لم يدخله'}، والقوي ${ts ? 'عند ' + ts.toFixed(2) + ' s' : 'قطّ لم يدخله'}. القمتان: ${pg.toFixed(2)} m و${ps.toFixed(2)} m. ${ans === 'strong' ? 'الدفع الأكبر يصل أبكر، ويحمل معه سرعة أكبر إلى الضوء.' : ''}`, `The gentle climb entered the band ${tg ? 'at ' + tg.toFixed(2) + ' s' : 'never'}, the strong one ${ts ? 'at ' + ts.toFixed(2) + ' s' : 'never'}. Peaks: ${pg.toFixed(2)} m and ${ps.toFixed(2)} m. ${ans === 'strong' ? 'More push arrives sooner, and carries more speed into the light.' : ''}`); },
            record: 'explanation',
          }),
        ],
      },
      {
        id: 'c1-gust', title: L('الهبّة الأولى', 'The first gust'),
        explain: {
          show: (c, s) => L(tx`الهبّة **اضطراب** (disturbance): تدفع العوسق دون استئذان المتحكم. الحِمل الآن ${sgnN(s.load, 1)} N، و$P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`, tx`A gust is a **disturbance**: it pushes Kestrel without asking the controller. The load now is ${sgnN(s.load, 1)} N, and $P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`),
          derive: [
            L(tx`هبّة هابطة تُنزل $y$، فيكبر $e = r - y_m$ موجبًا، فيصير $P = K_p e$ موجبًا: دفع إلى أعلى.`, tx`A downward gust lowers $y$, so $e = r - y_m$ grows positive, so $P = K_p e$ becomes positive: a push up.`),
            L('الهبّة الصاعدة تفعل العكس. والمتحكم لا يرى الهبّة نفسها، وإنما يرى أثرها في القياس. لهذا تصحح التغذية الراجعة اضطرابات لم يتوقعها أحد.', 'An updraft does the opposite. The controller never sees the gust itself, only its effect on the measurement. That is why feedback corrects disturbances nobody predicted.'),
          ],
        },
        beats: [
          predict({
            id: 'gust-sign',
            say: L(tx`يمسك العوسق الضوء بالتناسبي وحده ($K_p = 4$). عند $1.5\,\mathrm{s}$ تضربه هبّة هابطة. تنبّأ أولًا، ثم أقلِع.`, tx`Kestrel holds the light on proportional control alone ($K_p = 4$). At $1.5\,\mathrm{s}$ a downward gust hits it. Predict first, then launch.`),
            askBefore: true,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, init: { y: 2 }, duration: 5, disturbances: [{ type: 'gust', t: 1.5, dur: 0.4, F: 6 }] }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: L(tx`بعد أن تضربه الهبّة الهابطة مباشرةً، في أي اتجاه يدفع $P$؟`, tx`Right after the downward gust hits, which way does $P$ push?`),
            options: [{ id: 'up', text: L(tx`إلى أعلى ($P$ موجب)`, tx`Up ($P$ positive)`) }, { id: 'down', text: L(tx`إلى أسفل ($P$ سالب)`, tx`Down ($P$ negative)`) }, { id: 'zero', text: L(tx`يبقى $P$ صفرًا`, tx`$P$ stays at zero`) }],
            outcome: (run) => { const w = run.log.filter((p) => p.t > 1.5 && p.t < 2.2); const m = w.reduce((a, p) => (Math.abs(p.P) > Math.abs(a) ? p.P : a), 0); return m > 0.05 ? 'up' : m < -0.05 ? 'down' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.t > 1.5 && p.t < 2.2); const lo = Math.min(...w.map((p) => p.y)); const pMax = Math.max(...w.map((p) => p.P)); return L(tx`أنزلت الهبّة العوسق إلى ${lo.toFixed(2)} m، فصار الخطأ موجبًا وارتفع $P$ إلى $${pMax.toFixed(2)}\,\mathrm{N}$: دفع إلى أعلى. الاضطراب ← القياس ← الخطأ ← إشارة التحكم.`, tx`The gust pushed Kestrel down to ${lo.toFixed(2)} m, so the error became positive and $P$ rose to $${pMax.toFixed(2)}\,\mathrm{N}$: a push back up. Disturbance → measurement → error → control signal.`); },
          }),
          predict({
            id: 'updraft-transfer', record: 'transfer',
            say: (ctx) => L(tx`حالة جديدة: تيار صاعد قوته ${ctx.vars.up.toFixed(1)} N يرفع العوسق عند $1.2\,\mathrm{s}$، و$K_p = ${ctx.vars.kp}$.`, tx`New case: an updraft of ${ctx.vars.up.toFixed(1)} N lifts Kestrel at $1.2\,\mathrm{s}$, and $K_p = ${ctx.vars.kp}$.`),
            askBefore: true,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: ctx.vars.kp }, target: { r0: 2 }, init: { y: 2 }, duration: 4, disturbances: [{ type: 'gust', t: 1.2, dur: 0.5, F: -ctx.vars.up }] }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: L(tx`في أثناء التيار الصاعد، في أي اتجاه يدفع $P$؟`, tx`During the updraft, which way does $P$ push?`),
            options: [{ id: 'up', text: L('إلى أعلى (موجب)', 'Up (positive)') }, { id: 'down', text: L('إلى أسفل (سالب)', 'Down (negative)') }, { id: 'zero', text: L('صفر', 'Zero') }],
            outcome: (run) => { const w = run.log.filter((p) => p.t > 1.2 && p.t < 1.9); const m = w.reduce((a, p) => (Math.abs(p.P) > Math.abs(a) ? p.P : a), 0); return m > 0.05 ? 'up' : m < -0.05 ? 'down' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.t > 1.2 && p.t < 1.9); return L(tx`ارتفع العوسق إلى ${Math.max(...w.map((p) => p.y)).toFixed(2)} m، فصار الخطأ سالبًا ونزل $P$ إلى $${Math.min(...w.map((p) => p.P)).toFixed(2)}\,\mathrm{N}$: دفع دون دفع التحويم ليهبط ثانيةً.`, tx`Kestrel rose to ${Math.max(...w.map((p) => p.y)).toFixed(2)} m, so the error went negative and $P$ fell to $${Math.min(...w.map((p) => p.P)).toFixed(2)}\,\mathrm{N}$: thrust below hover thrust, to sink back.`); },
          }),
        ],
        vars: (rng) => ({ up: 3 + rng.next() * 3, kp: [3, 4, 5, 6][rng.int(0, 3)] }),
      },
    ],
  },

  {
    id: 'ch2', num: 2, title: L('البوابة الضيقة', 'The narrow gate'), place: L('بوابة الحجر الرملي', 'Sandstone gate'), skill: L('زمن الصعود والتجاوز وزمن الاستقرار والتذبذب الدائم، ومتى يضر الكسب التناسبي الكبير.', 'Rise time, overshoot, settling time and sustained oscillation; when a large proportional gain hurts.'),
    missions: [
      {
        id: 'c2-next', title: L('ماذا يحدث بعد ذلك؟', 'What happens next?'),
        explain: {
          show: (c, s) => L(tx`الفجوة ${sgnN(s.e)} m والسرعة ${sgnN(s.v)} m/s. $P = ${(s.P).toFixed(2)}\,\mathrm{N}$ يكاد يكون كل الدفع الإضافي، وما يُبقي العوسق صاعدًا هو **القصور الذاتي**: الجسم المتحرك يظل متحركًا حتى تُبطئه قوة.`, tx`Gap ${sgnN(s.e)} m, speed ${sgnN(s.v)} m/s. $P = ${(s.P).toFixed(2)}\,\mathrm{N}$ is nearly all the extra push there is; what keeps Kestrel rising is **inertia**: a moving body keeps moving until a force slows it.`),
          derive: [
            L(tx`**المعادلة مع التناسبي وحده.** ضع $F = mg + K_p(r - y)$ في قانون نيوتن (ونهمل تأخر المحرك الآن): $$m\ddot y + b\dot y + K_p\,y = K_p\,r.$$ هذه **معادلة تفاضلية** (differential equation): تربط الدالة $y(t)$ بمشتقاتها. وهي معادلة كتلة معلّقة بنابض: $K_p$ صلابة النابض، و$b$ المخمِّد.`, tx`**The equation with proportional control alone.** Put $F = mg + K_p(r - y)$ into Newton’s law (ignoring the motor lag for now): $$m\ddot y + b\dot y + K_p\,y = K_p\,r.$$ This is a **differential equation**: it links the function $y(t)$ to its derivatives. It is the equation of a mass hanging on a spring: $K_p$ is the spring stiffness and $b$ the damper.`),
            L(tx`**كيف نحلها؟** نقيس الانحراف $x = y - r$ فتصير $m\ddot x + b\dot x + K_p x = 0$. جرّب $x = e^{\lambda t}$: كل مشتقة تضرب في $\lambda$، فتصير المعادلة $$m\lambda^2 + b\lambda + K_p = 0.$$ معادلة تربيعية عادية جذراها $\lambda = \frac{-b \pm \sqrt{b^2 - 4mK_p}}{2m}$.`, tx`**How do we solve it?** Measure the deviation $x = y - r$, so the equation becomes $m\ddot x + b\dot x + K_p x = 0$. Try $x = e^{\lambda t}$: each derivative multiplies by $\lambda$, so the equation becomes $$m\lambda^2 + b\lambda + K_p = 0.$$ An ordinary quadratic, with roots $\lambda = \frac{-b \pm \sqrt{b^2 - 4mK_p}}{2m}$.`),
            L(tx`إذا كان $b^2 \ge 4mK_p$ فالجذران حقيقيان سالبان: الانحراف يضمحل دون أن يعبر الهدف. وإذا كان $b^2 < 4mK_p$ فتحت الجذر عدد سالب، فالجذران **مركّبان** (complex)، والحل يتذبذب حول الهدف وهو يضمحل. (العدد المركّب والدالة $e^{i\omega t}$ في التمهيد الرياضي، باب «الأعداد المركّبة».)`, tx`If $b^2 \ge 4mK_p$, both roots are real and negative: the deviation decays without crossing the target. If $b^2 < 4mK_p$, the number under the square root is negative, so the roots are **complex**, and the solution oscillates about the target as it decays. (Complex numbers and the function $e^{i\omega t}$ are in the math primer, section “Complex numbers”.)`),
            L(tx`**نسبة التخميد** (damping ratio) تقيس موقعنا من هذا الحد: $$\zeta = \frac{b}{2\sqrt{mK_p}}.$$ $\zeta \ge 1$: لا تجاوز. $\zeta < 1$: تجاوز، وكلما صغرت $\zeta$ كبر التجاوز. مع $K_p = 4$: $\zeta = \frac{1.2}{2\sqrt{4}} = 0.30$، أي أقل كثيرًا من 1، فيتجاوز.`, tx`The **damping ratio** measures where we are relative to this boundary: $$\zeta = \frac{b}{2\sqrt{mK_p}}.$$ $\zeta \ge 1$: no overshoot. $\zeta < 1$: overshoot, and the smaller $\zeta$, the larger the overshoot. With $K_p = 4$: $\zeta = \frac{1.2}{2\sqrt{4}} = 0.30$, well below 1, so it overshoots.`),
            L(tx`وتأخر المحرك يزيد الأمر سوءًا: يظل الدفع يدفع نحو $\tau$ ثانية بعد أن تنغلق الفجوة.`, tx`The motor lag makes it worse: the thrust keeps pushing for about $\tau$ seconds after the gap closes.`),
          ],
          deriveCase: { question: L(tx`مع $m = 1\,\mathrm{kg}$ و$b = 1.2\,\mathrm{N\,s/m}$، أي $K_p$ يجعل $\zeta = 0.5$ في النموذج الخالي من التأخر؟`, tx`With $m = 1\,\mathrm{kg}$ and $b = 1.2\,\mathrm{N\,s/m}$, what $K_p$ makes $\zeta = 0.5$ in the lag-free model?`), value: () => (1.2 / (2 * 0.5)) ** 2, tol: { rel: 0.05 }, unit: 'N/m', hints: () => [L(tx`$\zeta = \frac{b}{2\sqrt{mK_p}}$، فإن $\sqrt{K_p} = \frac{b}{2\zeta\sqrt m}$.`, tx`$\zeta = \frac{b}{2\sqrt{mK_p}}$, so $\sqrt{K_p} = \frac{b}{2\zeta\sqrt m}$.`)], solution: () => L(tx`$\sqrt{K_p} = \frac{1.2}{2 \times 0.5} = 1.2$، فإن $K_p = 1.44\,\mathrm{N/m}$.`, tx`$\sqrt{K_p} = \frac{1.2}{2 \times 0.5} = 1.2$, so $K_p = 1.44\,\mathrm{N/m}$.`) },
        },
        beats: [
          predict({
            id: 'crossing',
            say: L(tx`صعود نشيط: $K_p = 4$. تتجمد الطيرة لحظة يبلغ العوسق الضوء أول مرة.`, tx`A brisk climb: $K_p = 4$. The flight freezes the instant Kestrel first reaches the light.`),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 6 }), scene: scene(), panels: ['height', 'terms', 'thrust'], showMeasured: false }),
            freeze: (log) => log.length > 2 && log.at(-1).y >= 2 && log.at(-2).y < 2,
            question: (ctx, s) => L(`الفجوة ${sgnN(s?.e ?? 0, 3)} m، أي صفر تقريبًا. ماذا يحدث بعد ذلك؟`, `The gap is ${sgnN(s?.e ?? 0, 3)} m, almost zero. What happens next?`),
            options: [{ id: 'stop', text: L('يقف العوسق في الضوء', 'Kestrel stops in the light') }, { id: 'rise', text: L('يظل العوسق صاعدًا', 'Kestrel keeps rising') }, { id: 'fall', text: L('يسقط العوسق راجعًا', 'Kestrel falls back') }],
            outcome: (run, ctx, s) => { const after = run.log.filter((p) => p.t > s.t && p.t < s.t + 1); const mx = Math.max(...after.map((p) => p.y)); return mx > 2.05 ? 'rise' : Math.min(...after.map((p) => p.y)) < 1.95 ? 'fall' : 'stop'; },
            reveal: (ctx, run, picked, truth, s) => L(`عند ${s.t.toFixed(2)} s كانت الفجوة ${sgnN(s.e, 3)} m، والعوسق يصعد بسرعة ${sgnN(s.v)} m/s. بلغت قمته ${M.peak(run.log).y.toFixed(2)} m.`, `At ${s.t.toFixed(2)} s the gap was ${sgnN(s.e, 3)} m, and Kestrel was climbing at ${sgnN(s.v)} m/s. It peaked at ${M.peak(run.log).y.toFixed(2)} m.`),
            point: {
              say: L('أشر إلى الشيء الذي يفسر استمرار صعوده.', 'Point to the thing that explains why it kept rising.'),
              ids: ['gap', 'speed', 'gauge', 'keeper'],
              answer: (ctx, s) => (Math.abs(s.v) > 0.5 && Math.abs(s.e) < 0.1 ? 'speed' : 'gap'),
              explain: (ctx, s, id) => (id === 'speed' ? L(`سهم السرعة: ${sgnN(s.v)} m/s إلى أعلى والفجوة صفر. القصور الذاتي، لا الدفع، هو ما يحمله إلى ما بعد الضوء.`, `The speed arrow: ${sgnN(s.v)} m/s upward with zero gap. Inertia, not push, carries it past the light.`) : id === 'gap' ? L('الفجوة هنا صفر تقريبًا، فلا تقدر أن تدفع العوسق إلى أعلى.', 'The gap is almost zero here, so it cannot push Kestrel upward.') : id === 'gauge' ? L(`الدفع ${fmtN(s.F, 1)} N، قريب من دفع التحويم (${fmtN(9.81, 1)} N). ليس هو ما يُبقيه صاعدًا.`, `Thrust is ${fmtN(s.F, 1)} N, close to hover thrust (${fmtN(9.81, 1)} N). It is not what keeps it rising.`) : L('صاحب القنديل يتفرج لا غير.', 'The lantern keeper is only watching.')),
            },
          }),
        ],
      },
      {
        id: 'c2-peak', title: L('قِس القمة الأولى', 'Measure the first peak'),
        explain: {
          show: (c, s) => L(tx`زمن الصعود والتجاوز وزمن الاستقرار كلها تُقرأ من منحنى الارتفاع الحقيقي. المؤشر عند ${fmtN(s.t)} s: الارتفاع ${fmtN(s.y, 3)} m.`, tx`Rise time, overshoot and settling time are all read from the true-height trace. Cursor at ${fmtN(s.t)} s: height ${fmtN(s.y, 3)} m.`),
          derive: [
            L(tx`هذه مقاييس **استجابة الخطوة** (step response): يقفز المرجع فجأة من $0$ إلى $2\,\mathrm{m}$، ونرى كيف يلحقه المخرج.`, tx`These are measures of the **step response**: the reference jumps suddenly from $0$ to $2\,\mathrm{m}$, and we watch how the output follows it.`),
            L(tx`**زمن الصعود** (rise time) من 10 % إلى 90 %: الزمن بين بلوغ 10 % من الخطوة و90 % منها (من $0.2\,\mathrm{m}$ إلى $1.8\,\mathrm{m}$ هنا).`, tx`**Rise time** from 10 % to 90 %: the time between reaching 10 % of the step and reaching 90 % of it (from $0.2\,\mathrm{m}$ to $1.8\,\mathrm{m}$ here).`),
            L(tx`**التجاوز** (overshoot): $$M_p = \frac{y_{\max} - r}{\Delta r}\times 100\,\%$$ حيث $y_{\max}$ القمة و$\Delta r$ مقدار الخطوة.`, tx`**Overshoot**: $$M_p = \frac{y_{\max} - r}{\Delta r}\times 100\,\%$$ where $y_{\max}$ is the peak and $\Delta r$ the size of the step.`),
            L(tx`**زمن الاستقرار** (settling time) بنطاق $\pm 10\,\mathrm{cm}$ ونافذة مراقبة $1\,\mathrm{s}$: آخر دخول إلى النطاق، بشرط أن يبقى فيه ثانية على الأقل قبل نهاية الطيرة. وإلا: «لم يستقر».`, tx`**Settling time** with a band of $\pm 10\,\mathrm{cm}$ and an observation window of $1\,\mathrm{s}$: the last entry into the band, provided it stays there for at least one second before the flight ends. Otherwise: “never settled”.`),
            L(tx`**التذبذب الدائم**: قمم لا تصغر. نقيسه بـ**نسبة الاضمحلال** (decay ratio): القمة الثانية فوق الهدف مقسومة على الأولى، فإن بلغت $0.9$ أو زادت عددناه دائمًا.`, tx`**Sustained oscillation**: peaks that do not shrink. We measure it with the **decay ratio**: the second peak above the target divided by the first. If it reaches $0.9$ or more, we count it as sustained.`),
          ],
        },
        beats: [
          bridge({
            title: L('الميل هو السرعة', 'Slope is speed'),
            say: L(tx`جسر سريع: على منحنى الارتفاع مقابل الزمن، الميل هو المشتقة $\dot y = \frac{dy}{dt}$، أي السرعة. كلما اشتد الانحدار زادت السرعة.`, tx`A quick bridge: on a height-versus-time trace, the slope is the derivative $\dot y = \frac{dy}{dt}$, that is, the speed. The steeper the line, the higher the speed.`),
            min: -3, max: 3, step: 0.1, value: 1.5, sliderLabel: L('السرعة (m/s)', 'speed (m/s)'),
            draw: (g, W, H, v) => { g.strokeStyle = '#ffd27a'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 10, H / 2); g.stroke(); g.setLineDash([]); g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 10, H / 2 - v * 25); g.stroke(); g.fillStyle = '#fff4e0'; g.font = FONT; g.fillText(L(`يرتفع ${v.toFixed(1)} m في كل ثانية`, `rises ${v.toFixed(1)} m every second`), L(W - 24, 24), 18); g.fillText(L('الزمن ←', 'time →'), W - 60, H - 8); },
            check: { question: L(tx`على المنحنى، ينتقل العوسق من $0.5\,\mathrm{m}$ عند $1.0\,\mathrm{s}$ إلى $1.7\,\mathrm{m}$ عند $1.4\,\mathrm{s}$. ما متوسط سرعته؟`, tx`On the trace, Kestrel goes from $0.5\,\mathrm{m}$ at $1.0\,\mathrm{s}$ to $1.7\,\mathrm{m}$ at $1.4\,\mathrm{s}$. What is its average speed?`), value: () => 1.2 / 0.4, tol: { abs: 0.05 }, unit: 'm/s', hints: () => [L(tx`السرعة المتوسطة $= \frac{\Delta y}{\Delta t}$.`, tx`Average speed $= \frac{\Delta y}{\Delta t}$.`)], solution: () => tx`$\frac{1.7 - 0.5}{1.4 - 1.0} = 3.0\,\mathrm{m/s}$.` },
          }),
          fly({
            say: L(tx`غيِّر $K_p$ وحده. يجب أن يبلغ العوسق الضوء (في حدود $10\,\mathrm{cm}$) قبل المهلة: $2\,\mathrm{s}$.`, tx`Change $K_p$ only. Kestrel must reach the light (within $10\,\mathrm{cm}$) before the deadline: $2\,\mathrm{s}$.`),
            objective: L('ابلغ شريط الضوء قبل 2.0 s، ثم نقيس القمة.', 'Reach the light band by 2.0 s. Then we measure the peak.'),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 1 }, target: { r0: 2 }, duration: 8 }), scene: scene({ deadline: 2 }), params: [{ id: 'Kp', min: 0.5, max: 14 }] }),
            check: (run) => { const c = M.crossing(run.log, 1.9); return c && c.t <= 2 ? { ok: true, msg: L(`بلغ الشريط عند ${c.t.toFixed(2)} s.`, `Reached the band at ${c.t.toFixed(2)} s.`) } : { ok: false, msg: c ? L(`بلغ الشريط عند ${c.t.toFixed(2)} s، أي بعد المهلة.`, `Reached the band at ${c.t.toFixed(2)} s, after the deadline.`) : L('لم يبلغ الشريط قطّ.', 'Never reached the band.'), holdOk: false }; },
            coach: () => ({ r1: 2, deadline: 2 }), record: 'control',
          }),
          numeric({
            say: L('اقرأ طيرتك الأخيرة: كم تجاوزت القمة الأولى الهدف؟', 'Read your last flight: how far past the target did the first peak go?'),
            question: (ctx) => L(tx`تجاوز طيرتك الأخيرة ($K_p = ${ctx.lastRun.cfg.ctrl.Kp}$)، نسبةً مئوية من خطوة $2\,\mathrm{m}$:`, tx`Overshoot of your last flight ($K_p = ${ctx.lastRun.cfg.ctrl.Kp}$), as a percentage of the $2\,\mathrm{m}$ step:`),
            value: (ctx) => M.overshoot(ctx.lastRun.log, 0, 2), tol: { abs: 2 }, unit: '%', digits: 1,
            tolText: L('المسموح ±2 نقطة مئوية. استعمل مؤشر الراسم لتجد القمة.', 'Tolerance ±2 percentage points. Use the scope cursor to find the peak.'),
            hints: (ctx) => [L(`ابحث عن أعلى نقطة في منحنى الارتفاع الحقيقي. القمة = ${M.peak(ctx.lastRun.log).y.toFixed(3)} m.`, `Find the highest point of the true-height trace. Peak = ${M.peak(ctx.lastRun.log).y.toFixed(3)} m.`), L(tx`التجاوز $= \frac{y_{\max} - 2}{2} \times 100$.`, tx`Overshoot $= \frac{y_{\max} - 2}{2} \times 100$.`)],
            solution: (ctx, v) => tx`$\frac{${M.peak(ctx.lastRun.log).y.toFixed(3)} - 2}{2} \times 100 = ${v.toFixed(1)}\,\%$.`,
          }),
          segment({
            say: L('زمن الصعود قطعة من المنحنى، لا لحظة.', 'Rise time is a stretch of the trace, not a moment.'),
            question: L(tx`حدِّد صعود طيرتك الأخيرة من 10 % إلى 90 % (من $0.2\,\mathrm{m}$ إلى $1.8\,\mathrm{m}$).`, tx`Select the 10 % to 90 % rise of your last flight (from $0.2\,\mathrm{m}$ to $1.8\,\mathrm{m}$).`),
            truth: (run) => { const r = M.riseTime(run.log, 0, 2); return [r.t10, r.t90]; },
            okText: (ctx, tt) => L(`الصعود من ${tt[0][0].toFixed(2)} s إلى ${tt[0][1].toFixed(2)} s: ${(tt[0][1] - tt[0][0]).toFixed(2)} s.`, `Rise from ${tt[0][0].toFixed(2)} s to ${tt[0][1].toFixed(2)} s: ${(tt[0][1] - tt[0][0]).toFixed(2)} s.`),
            hints: () => [L('ابدأ حيث يعبر الارتفاع الحقيقي 0.2 m، وانتهِ حيث يعبر 1.8 m.', 'Start where the true height passes 0.2 m, and end where it passes 1.8 m.')],
          }),
        ],
      },
      {
        id: 'c2-hurts', title: L('حين يضر الكسب الكبير', 'When a large gain hurts'),
        explain: {
          show: (c, s) => L(tx`$K_p$ أكبر يعني دفعًا أكبر للفجوة ذاتها، وسرعة أكبر حين تنغلق الفجوة. هنا $P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`, tx`A larger $K_p$ means a bigger push for the same gap, and a bigger speed when the gap closes. Here $P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`),
          derive: [
            L(tx`في النموذج الخالي من التأخر $\zeta = \frac{b}{2\sqrt{mK_p}}$ تصغر كلما كبر $K_p$: تخميد أقل، فتجاوز أكبر، فاستقرار أبطأ.`, tx`In the lag-free model, $\zeta = \frac{b}{2\sqrt{mK_p}}$ falls as $K_p$ rises: less damping, so more overshoot, so slower settling.`),
            L(tx`ومع تأخر المحرك $0.08\,\mathrm{s}$ تفقد الحلقة استقرارها كليًّا عند $K_p = 16.44\,\mathrm{N/m}$: تأخر المحرك يضيف جذرًا ثالثًا إلى المعادلة، فيصير أحد الجذور ذا جزء حقيقي موجب. (باب النماذج يشتق هذا الرقم، وكذلك التمهيد الرياضي، باب «الأقطاب والاستقرار».)`, tx`With the $0.08\,\mathrm{s}$ motor lag, the loop loses stability entirely at $K_p = 16.44\,\mathrm{N/m}$: the motor lag adds a third root to the equation, and one of the roots gets a positive real part. (The modelling part derives this number, and so does the math primer, section “Poles and stability”.)`),
          ],
        },
        beats: [
          fly({
            say: L(tx`$K_p = 4$ يستقر في هذا الوادي. ابحث عن $K_p$ أكبر يجعل الأمر أسوأ: يستقر أبطأ أو لا يستقر قطّ (نطاق $\pm 10\,\mathrm{cm}$، نافذة $1\,\mathrm{s}$، طيرة $8\,\mathrm{s}$).`, tx`$K_p = 4$ settles in this canyon. Find a larger $K_p$ that makes things worse: it settles later or never settles (band $\pm 10\,\mathrm{cm}$, window $1\,\mathrm{s}$, flight $8\,\mathrm{s}$).`),
            objective: L(tx`ابحث عن $K_p > 4$ يستقر بعد $K_p = 4$ (أو لا يستقر).`, tx`Find $K_p > 4$ that settles later than $K_p = 4$ (or never settles).`),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 }), scene: scene(), params: [{ id: 'Kp', min: 0.5, max: 16 }] }),
            check: (run) => {
              const ref = M.settling(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 2, 0.1, { window: 1 });
              const st = M.settling(run.log, 2, 0.1, { window: 1 });
              const worse = run.cfg.ctrl.Kp > 4 && (!st.settled || st.t > ref.t + 0.05);
              return worse ? { ok: true, msg: L(tx`$K_p = ${run.cfg.ctrl.Kp}$: ${st.settled ? `استقر عند ${st.t.toFixed(2)} s` : 'لم يستقر قطّ'}، مقابل ${ref.t.toFixed(2)} s لـ $K_p = 4$.`, tx`$K_p = ${run.cfg.ctrl.Kp}$: ${st.settled ? `settled at ${st.t.toFixed(2)} s` : 'never settled'}, against ${ref.t.toFixed(2)} s for $K_p = 4$.`) } : { ok: false, msg: run.cfg.ctrl.Kp <= 4 ? L(tx`جرّب $K_p$ أكبر من 4.`, tx`Try a $K_p$ above 4.`) : L(tx`$K_p = ${run.cfg.ctrl.Kp}$ استقر عند ${st.t?.toFixed(2)} s، وليس أسوأ من $K_p = 4$ (${ref.t.toFixed(2)} s).`, tx`$K_p = ${run.cfg.ctrl.Kp}$ settled at ${st.t?.toFixed(2)} s, which is not worse than $K_p = 4$ (${ref.t.toFixed(2)} s).`) };
            },
            coach: () => ({ r1: 2 }), record: 'control', compare: { r1: 2 },
          }),
          choice({
            question: L('لماذا أفسد الدفعُ الأكبر الوصولَ هنا؟', 'Why did more push make the arrival worse here?'),
            options: [{ id: 'momentum', text: L('الدفع الأكبر يبني سرعة أكبر قبل أن تنغلق الفجوة، والمحرك المتأخر يظل يدفع بعد انغلاقها', 'More push builds more speed before the gap closes, and the lagging motor keeps pushing after it has closed') }, { id: 'friction', text: L(tx`$K_p$ الكبير يزيد الاحتكاك فيبطئ الطائرة`, tx`A large $K_p$ adds friction, which slows the drone down`) }, { id: 'target', text: L(tx`الهدف يتحرك إذا كبر $K_p$`, tx`The target moves when $K_p$ is large`) }, { id: 'sensor', text: L(tx`الحساس يزداد ضجيجًا مع $K_p$ الكبير`, tx`The sensor gets noisier with a large $K_p$`) }],
            answer: 'momentum',
            feedback: (ctx, id) => (id === 'momentum' ? L(`نعم. عبرت طيرتك الأخيرة 2 m بسرعة ${sgnN(M.crossing(ctx.lastRun.log, 2)?.v ?? 0)} m/s. في حلقة تناسبية خالصة لا يزيل هذه السرعة إلا الاحتكاك.`, `Yes. Your last flight crossed 2 m at ${sgnN(M.crossing(ctx.lastRun.log, 2)?.v ?? 0)} m/s. In a purely proportional loop, nothing but drag removes that speed.`) : L('انظر إلى سهم السرعة حين تبلغ الفجوة صفرًا، وإلى منحنى الدفع الواصل بعدها مباشرةً.', 'Look at the speed arrow when the gap reaches zero, and at the delivered-thrust trace just after.')),
          }),
          predict({
            id: 'heavy-transfer', record: 'transfer', askBefore: true,
            say: (ctx) => L(tx`ساعٍ جديد: عوسق أثقل (${ctx.vars.m.toFixed(2)} kg، ودفع تحويمه مضبوط على وزنه). $K_p = 4$ نفسه، والوادي نفسه.`, tx`A new courier: a heavier Kestrel (${ctx.vars.m.toFixed(2)} kg, with its hover thrust trimmed to its weight). The same $K_p = 4$, the same canyon.`),
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4 }, params: { m: ctx.vars.m }, target: { r0: 2 }, duration: 8 }), scene: scene() }),
            question: L(tx`مقارنةً بالطائرة ذات $1\,\mathrm{kg}$ عند $K_p = 4$، هل يتجاوز الثقيل أكثر أم أقل؟`, tx`Compared with the $1\,\mathrm{kg}$ drone at $K_p = 4$, does the heavy one overshoot more or less?`),
            options: [{ id: 'more', text: L('تجاوز أكبر', 'More overshoot') }, { id: 'less', text: L('تجاوز أصغر', 'Less overshoot') }, { id: 'same', text: L('التجاوز ذاته', 'The same overshoot') }],
            outcome: (run) => { const a = M.overshoot(run.log, 0, 2), b = M.overshoot(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 0, 2); return Math.abs(a - b) < 1 ? 'same' : a > b ? 'more' : 'less'; },
            reveal: (ctx, run) => { const a = M.overshoot(run.log, 0, 2), b = M.overshoot(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 0, 2); return L(tx`الثقيل: ${a.toFixed(0)} % · ذو الكيلوغرام: ${b.toFixed(0)} %. الدفع ذاته يُسرِّع الكتلة الأكبر أبطأ، والاحتكاك $b\dot y$ يخمِّد الجسم الأثقل أقل نسبيًّا: $\zeta = \frac{b}{2\sqrt{mK_p}}$ تصغر كلما كبرت $m$.`, tx`Heavy: ${a.toFixed(0)} % · one kilogram: ${b.toFixed(0)} %. The same push accelerates the larger mass more slowly, and the drag $b\dot y$ damps the heavier body less in proportion: $\zeta = \frac{b}{2\sqrt{mK_p}}$ falls as $m$ rises.`); },
          }),
        ],
        vars: (rng) => ({ m: 1.4 + rng.next() * 0.5 }),
      },
    ],
  },

  {
    id: 'ch3', num: 3, title: L('الكابح المفقود', 'The missing brake'), place: L('القوس الأول', 'First arch'), skill: L('إشارة الحد التفاضلي في الصعود والهبوط، والمقايضة بين السرعة والتخميد.', 'The sign of the derivative term on the way up and down; the trade-off between speed and damping.'),
    missions: [
      {
        id: 'c3-two', title: L('طائرتان على ارتفاع واحد', 'Two drones, one altitude'),
        explain: {
          show: (c, s) => L(tx`الحد **التفاضلي** (derivative, D) لا ينظر إلا إلى السرعة: $D = -K_d\,\hat v$. هنا $\hat v = ${(s.vhat).toFixed(2)}\,\mathrm{m/s}$، فإن $D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`, tx`The **derivative** term (D) looks only at speed: $D = -K_d\,\hat v$. Here $\hat v = ${(s.vhat).toFixed(2)}\,\mathrm{m/s}$, so $D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`),
          derive: [
            L(tx`$P$ يرى الموضع، و$D$ يرى السرعة. طائرتان على الارتفاع نفسه لهما $P$ واحد، فإن تحركتا في اتجاهين متعاكسين كان لهما $D$ متعاكسان.`, tx`$P$ sees position, and $D$ sees velocity. Two drones at the same height get the same $P$; if they move in opposite directions, they get opposite $D$.`),
            L(tx`**التفاضل على القياس**: $$D = -K_d\,\frac{dy_m}{dt}.$$ السرعة $\frac{dy_m}{dt}$ مشتقة القياس، و$K_d$ هو **الكسب التفاضلي** بوحدة $\mathrm{N\,s/m}$. صعود: $\dot y_m > 0$ فإن $D < 0$ (دفع أقل). سقوط: $\dot y_m < 0$ فإن $D > 0$ (دفع أكثر).`, tx`**Derivative on measurement**: $$D = -K_d\,\frac{dy_m}{dt}.$$ The speed $\frac{dy_m}{dt}$ is the derivative of the measurement, and $K_d$ is the **derivative gain**, in $\mathrm{N\,s/m}$. Climbing: $\dot y_m > 0$, so $D < 0$ (less thrust). Falling: $\dot y_m < 0$, so $D > 0$ (more thrust).`),
            L(tx`لماذا القياس لا الخطأ؟ لأن $\dot e = \dot r - \dot y_m$، والمرجع إذا قفز كانت مشتقته هائلة فيركل المحرك ركلة. وما دام المرجع ثابتًا فالصيغتان متساويتان: $-K_d\dot y_m = K_d\dot e$.`, tx`Why the measurement and not the error? Because $\dot e = \dot r - \dot y_m$, and when the reference jumps its derivative is huge, so the motor gets a kick. As long as the reference is constant, the two forms are equal: $-K_d\dot y_m = K_d\dot e$.`),
            L(tx`المتحكم لا يملك المشتقة الحقيقية، فيقدّرها من عيّنتين: $\hat v[k] \approx \frac{y_m[k] - y_m[k-1]}{h}$، ثم يمرّرها على مرشِّح يليّن الضجيج (الثابت الزمني $T_f$). لهذا نكتب $\hat v$ بقبعة: إنها **تقدير** السرعة.`, tx`The controller does not have the true derivative, so it estimates it from two samples: $\hat v[k] \approx \frac{y_m[k] - y_m[k-1]}{h}$, then passes it through a filter that smooths the noise (time constant $T_f$). That is why we write $\hat v$ with a hat: it is an **estimate** of the speed.`),
          ],
          numbersCase: { question: L(tx`الارتفاع نفسه، غير أنّ العوسق يسقط بسرعة $\hat v = -1.5\,\mathrm{m/s}$، و$K_d = 2\,\mathrm{N\,s/m}$. ما $D$؟`, tx`Same height, but Kestrel is falling at $\hat v = -1.5\,\mathrm{m/s}$, and $K_d = 2\,\mathrm{N\,s/m}$. What is $D$?`), value: () => 3, tol: { abs: 0.05 }, unit: 'N', hints: () => [tx`$D = -K_d \times \hat v$.`], solution: () => L(tx`$D = -2 \times (-1.5) = +3.0\,\mathrm{N}$: يدفع إلى أعلى معاكسًا السقوط.`, tx`$D = -2 \times (-1.5) = +3.0\,\mathrm{N}$: it pushes up, against the fall.`) },
        },
        beats: [
          predict({
            id: 'd-up', askBefore: true,
            say: L(tx`فُتح الحد التفاضلي. العوسق «أ» على $1.5\,\mathrm{m}$ يصعد بسرعة $+2\,\mathrm{m/s}$. $K_p = 4$، $K_d = 2$.`, tx`The derivative term is unlocked. Kestrel “A” is at $1.5\,\mathrm{m}$, climbing at $+2\,\mathrm{m/s}$. $K_p = 4$, $K_d = 2$.`),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.02 }, target: { r0: 2 }, init: { y: 1.5, v: 2, Fmatch: true }, duration: 2 }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: L(tx`في العيّنات الأولى، ماذا يفعل $D$؟`, tx`In the first samples, what does $D$ do?`),
            options: [{ id: 'down', text: L(tx`$D$ سالب: يُنقص الدفع`, tx`$D$ is negative: it reduces thrust`) }, { id: 'up', text: L(tx`$D$ موجب: يزيد الدفع`, tx`$D$ is positive: it adds thrust`) }, { id: 'zero', text: L(tx`$D$ صفر: الفجوة صغيرة`, tx`$D$ is zero: the gap is small`) }],
            outcome: (run) => { const s = run.log.find((p) => p.t >= 0.1); return s.D < -0.05 ? 'down' : s.D > 0.05 ? 'up' : 'zero'; },
            reveal: (ctx, run) => { const s = run.log.find((p) => p.t >= 0.1); return L(tx`عند ${s.t.toFixed(2)} s: $\hat v = ${s.vhat.toFixed(2)}\,\mathrm{m/s}$، فإن $D = -2 \times ${s.vhat.toFixed(2)} = ${s.D.toFixed(2)}\,\mathrm{N}$. ما زال $P = ${s.P.toFixed(2)}\,\mathrm{N}$ يدفع إلى أعلى، و$D$ يشد في الاتجاه المعاكس.`, tx`At ${s.t.toFixed(2)} s: $\hat v = ${s.vhat.toFixed(2)}\,\mathrm{m/s}$, so $D = -2 \times ${s.vhat.toFixed(2)} = ${s.D.toFixed(2)}\,\mathrm{N}$. $P = ${s.P.toFixed(2)}\,\mathrm{N}$ still pushes up, and $D$ pulls the other way.`); },
          }),
          predict({
            id: 'd-down', askBefore: true, record: 'transfer',
            say: L(tx`العوسق «ب»: على $1.5\,\mathrm{m}$ نفسها وبالكسوب نفسها، غير أنه يسقط بسرعة $-2\,\mathrm{m/s}$.`, tx`Kestrel “B”: the same $1.5\,\mathrm{m}$ and the same gains, but falling at $-2\,\mathrm{m/s}$.`),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.02 }, target: { r0: 2 }, init: { y: 1.5, v: -2, Fmatch: true }, duration: 2 }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: L(tx`في العيّنات الأولى، ماذا يفعل $D$ الآن؟`, tx`In the first samples, what does $D$ do now?`),
            options: [{ id: 'down', text: L('سالب: يُنقص الدفع', 'Negative: reduces thrust') }, { id: 'up', text: L('موجب: يزيد الدفع', 'Positive: adds thrust') }, { id: 'zero', text: L('صفر', 'Zero') }],
            outcome: (run) => { const s = run.log.find((p) => p.t >= 0.1); return s.D < -0.05 ? 'down' : s.D > 0.05 ? 'up' : 'zero'; },
            reveal: (ctx, run) => { const s = run.log.find((p) => p.t >= 0.1); return L(tx`الارتفاع نفسه و$P$ نفسه، و$D$ معاكس: $${s.D.toFixed(2)}\,\mathrm{N}$. $D$ يعاكس الحركة المقيسة في الاتجاهين.`, tx`Same height and same $P$, but opposite $D$: $${s.D.toFixed(2)}\,\mathrm{N}$. $D$ opposes the measured motion in either direction.`); },
          }),
        ],
      },
      {
        id: 'c3-arch', title: L('القوس الأول', 'The first arch'),
        outro: L('عبر تحت القوس دون خدش. والقرية خلفه توقد نوافذها.', 'Under the arch without a scratch. The village beyond lights its windows.'),
        explain: {
          show: (c, s) => L(tx`$K_p$ مثبّت على $4\,\mathrm{N/m}$، والكابح هو الشيء الوحيد الذي يتغير. عند المؤشر: $\hat v = ${(s.vhat).toFixed(2)}\,\mathrm{m/s}$، و$D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`, tx`$K_p$ is fixed at $4\,\mathrm{N/m}$, and the brake is the only thing that changes. At the cursor: $\hat v = ${(s.vhat).toFixed(2)}\,\mathrm{m/s}$, and $D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`),
          derive: [
            L(tx`أضف $D$ إلى النموذج الخالي من التأخر: $$m\ddot y + (b + K_d)\,\dot y + K_p\,y = K_p\,r.$$ الكابح يُضاف إلى احتكاك الهواء: كأن الهواء صار أثقل.`, tx`Add $D$ to the lag-free model: $$m\ddot y + (b + K_d)\,\dot y + K_p\,y = K_p\,r.$$ The brake adds to air drag: as if the air had become thicker.`),
            L(tx`فتصير نسبة التخميد $$\zeta = \frac{b + K_d}{2\sqrt{mK_p}}.$$ مع $K_p = 4$: $K_d = 2$ يعطي $\zeta = \frac{3.2}{4} = 0.80$.`, tx`So the damping ratio becomes $$\zeta = \frac{b + K_d}{2\sqrt{mK_p}}.$$ With $K_p = 4$: $K_d = 2$ gives $\zeta = \frac{3.2}{4} = 0.80$.`),
            L(tx`أعد تأخر المحرك ومرشِّح التفاضل ($0.04\,\mathrm{s}$) واحدًا بعد الآخر: يجعلان الحلقة الحقيقية أقل تخميدًا قليلًا مما تتنبأ به الصيغة. والراسم يُظهر بكم.`, tx`Restore the motor lag and the derivative filter ($0.04\,\mathrm{s}$) one at a time: they make the real loop a little less damped than the formula predicts. The scope shows by how much.`),
          ],
          deriveCase: { question: L(tx`مع $K_p = 4\,\mathrm{N/m}$ و$m = 1\,\mathrm{kg}$ و$b = 1.2\,\mathrm{N\,s/m}$، أي $K_d$ يعطي $\zeta = 1$ (التخميد الحرج) في النموذج الخالي من التأخر؟`, tx`With $K_p = 4\,\mathrm{N/m}$, $m = 1\,\mathrm{kg}$ and $b = 1.2\,\mathrm{N\,s/m}$, what $K_d$ gives $\zeta = 1$ (critical damping) in the lag-free model?`), value: () => 2 * 1 * 2 - 1.2, tol: { abs: 0.05 }, unit: 'N·s/m', hints: () => [L(tx`$\zeta = \frac{b + K_d}{2\sqrt{mK_p}} = 1$، فإن $b + K_d = 2\sqrt{mK_p}$.`, tx`$\zeta = \frac{b + K_d}{2\sqrt{mK_p}} = 1$, so $b + K_d = 2\sqrt{mK_p}$.`)], solution: () => L(tx`$2\sqrt 4 = 4$، فإن $K_d = 4 - 1.2 = 2.8\,\mathrm{N\,s/m}$.`, tx`$2\sqrt 4 = 4$, so $K_d = 4 - 1.2 = 2.8\,\mathrm{N\,s/m}$.`) },
        },
        beats: [
          fly({
            say: L(tx`اصعد إلى $2\,\mathrm{m}$. ابقَ تحت $2.20\,\mathrm{m}$. أمسك الضوء في حدود $10\,\mathrm{cm}$ ثانية كاملة قبل $3\,\mathrm{s}$. $K_p$ مثبّت على 4، والتكامل معطّل. ابحث عن قيمتين مختلفتين للكابح تنجحان كلتاهما.`, tx`Climb to $2\,\mathrm{m}$. Stay below $2.20\,\mathrm{m}$. Hold the light within $10\,\mathrm{cm}$ for one full second by $3\,\mathrm{s}$. $K_p$ is fixed at 4, and the integral term is off. Find two different brake values that both pass.`),
            objective: L('عقد القوس: القمة < 2.20 m · إمساك ±10 cm ثانية قبل 3 s · كابحان ناجحان.', 'Arch contract: peak < 2.20 m · hold ±10 cm for 1 s by 3 s · two passing brakes.'),
            setup: () => ({
              cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: 2 }, duration: 5 }),
              scene: scene({ arches: [{ t0: 0.6, t1: 5, y: ARCH1.ceiling, label: L('القوس 2.20 m', 'arch 2.20 m') }], deadline: 3 }),
              params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 0, max: 4, step: 0.25, strict: true }],
            }),
            check: (run) => archCheck(run),
            distinct: { keys: ['Kd'], n: 2, prompt: L('ضبط واحد ناجح. ابحث عن قيمة أخرى للكابح تنجح أيضًا.', 'One passing tune. Find another brake value that also passes.') },
            coach: () => ({ r1: 2, ceiling: { y: 2.2, t0: 0.6 }, deadline: 3 }), record: 'control', compare: { r1: 2 },
            onPass: (ctx, run, distinct) => { ctx.store.archTunes = distinct.map((p) => p.run); },
          }),
          choice({
            say: L('ضبطان ينجحان. والطرد التالي قارورة هشّة: كلما اشتد كبح العوسق عند الوصول اهتز الزجاج أكثر.', 'Two tunes pass. The next parcel is a fragile vial: the harder Kestrel brakes as it arrives, the more the glass is jolted.'),
            question: L('أي ضبطيك الناجحين ترسل به القارورة الهشّة؟', 'Which of your passing tunes would you send with the fragile vial?'),
            options: (ctx) => ctx.store.archTunes.map((r) => ({ id: String(r.cfg.ctrl.Kd), text: L(tx`$K_d = ${r.cfg.ctrl.Kd}$: أشد كبح ${Math.abs(M.minIn(r.log, 'a').v).toFixed(2)} m/s²، ويبدأ الإمساك عند ${archCheck(r).hold.start.toFixed(2)} s`, tx`$K_d = ${r.cfg.ctrl.Kd}$: hardest braking ${Math.abs(M.minIn(r.log, 'a').v).toFixed(2)} m/s², hold starts at ${archCheck(r).hold.start.toFixed(2)} s`) })),
            answer: (ctx) => String(ctx.store.archTunes.reduce((a, r) => (Math.abs(M.minIn(r.log, 'a').v) < Math.abs(M.minIn(a.log, 'a').v) ? r : a)).cfg.ctrl.Kd),
            feedback: (ctx, id, ans) => (id === ans ? L(tx`أصبت: $K_d = ${ans}$ يكبح ألطف كبح. وثمنه إمساك متأخر: التخميد يقايض السرعة بالنعومة.`, tx`Right: $K_d = ${ans}$ brakes most gently. The price is a later hold: damping trades speed for smoothness.`) : L(tx`$K_d = ${ans}$ هو الألطف كبحًا. الكابح الأكبر يعطي وصولًا أنعم، ويُدفع ثمنه من الزمن.`, tx`$K_d = ${ans}$ is the gentlest braking. More brake gives a softer arrival, paid for with time.`)),
          }),
        ],
      },
      {
        id: 'c3-ghost', title: L('الصعود نفسه بتغيير واحد', 'Same climb, one change'),
        explain: {
          show: () => L(tx`الطيف الباهت هو الطيرة السابقة. لم يتغير إلا $K_d$، فكل فرق بين المنحنيين سببه الكابح.`, tx`The faint ghost is the previous flight. Only $K_d$ changed, so every difference between the two traces comes from the brake.`),
          derive: [
            L(tx`$D = -K_d\,\hat v$ مساهمة واحدة في الأمر. وقوة المحرك تتوقف أيضًا على $P$ و$I$ والحدود وتأخر المحرك: $$u = \operatorname{sat}\big(u_0 + P + I + D\big).$$ و$\operatorname{sat}$ (التشبع) تقصّ الأمر بين أدنى دفع وأقصاه.`, tx`$D = -K_d\,\hat v$ is one contribution to the command. The motor force also depends on $P$, $I$, the limits and the motor lag: $$u = \operatorname{sat}\big(u_0 + P + I + D\big).$$ $\operatorname{sat}$ (saturation) clips the command between the minimum and maximum thrust.`),
            L(tx`مثال: $\hat v = 2.6\,\mathrm{m/s}$ و$K_d = 2\,\mathrm{N\,s/m}$، فإن $D = -5.2\,\mathrm{N}$، يُنقص الدفع المطلوب إلى أعلى.`, tx`Example: $\hat v = 2.6\,\mathrm{m/s}$ and $K_d = 2\,\mathrm{N\,s/m}$, so $D = -5.2\,\mathrm{N}$, which reduces the requested upward thrust.`),
          ],
        },
        beats: [
          fly({
            say: L(tx`طِر بـ $K_p = 4$ بلا كابح. ثم طِر ثانيةً ولا تغيّر إلا الكابح. تبقى الطيرة الأولى طيفًا لتقارن.`, tx`Fly with $K_p = 4$ and no brake. Then fly again, changing only the brake. The first flight stays as a ghost so you can compare.`),
            objective: L(tx`طِر بـ $K_d = 0$، ثم الصعود نفسه بـ $K_d$ آخر.`, tx`Fly with $K_d = 0$, then the same climb with a different $K_d$.`),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: 2 }, duration: 5 }), scene: scene({ arches: [{ t0: 0.6, t1: 5, y: 2.2 }], deadline: 3 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 0, max: 4, step: 0.25, strict: true }], ghost: true }),
            check: (run, ctx) => { const z = ctx.runs.find((r) => r.cfg.ctrl.Kd === 0), d = ctx.runs.find((r) => r.cfg.ctrl.Kd > 0 && r.cfg.ctrl.Kp === 4); if (z && d) { ctx.store.zero = z; ctx.store.brake = d; return { ok: true, msg: L('طيرتان وتغيير واحد.', 'Two flights, one change.') }; } return { ok: false, msg: z ? L(tx`غيّر $K_d$ وحده وطِر ثانيةً.`, tx`Change only $K_d$ and fly again.`) : L(tx`طِر أولًا بـ $K_d = 0$.`, tx`First fly with $K_d = 0$.`) }; },
            compare: { r1: 2 }, deliver: false,
          }),
          numeric({
            say: L('احسب عيّنة واحدة بيدك. افتح «اشرح لي هذه الطيرة ← بالأرقام» إن أردت أن تتحقق من الطريقة على عيّنة أخرى.', 'Work out one sample by hand. Open “Explain this flight → The numbers” if you want to check the method on another sample.'),
            prepare: (ctx, api) => { const r = ctx.store.brake; ctx.store.s = r.log.find((p) => p.t >= 0.8); api.fv.session.scrub?.(ctx.store.s.k); },
            question: (ctx) => L(tx`في طيرتك بـ $K_d = ${ctx.store.brake.cfg.ctrl.Kd}$، عند $t = ${ctx.store.s.t.toFixed(2)}\,\mathrm{s}$ كانت السرعة المرشَّحة $\hat v = ${ctx.store.s.vhat.toFixed(3)}\,\mathrm{m/s}$. ما مساهمة $D$؟`, tx`In your flight with $K_d = ${ctx.store.brake.cfg.ctrl.Kd}$, at $t = ${ctx.store.s.t.toFixed(2)}\,\mathrm{s}$ the filtered speed was $\hat v = ${ctx.store.s.vhat.toFixed(3)}\,\mathrm{m/s}$. What was the $D$ contribution?`),
            value: (ctx) => ctx.store.s.D, tol: { abs: 0.02 }, unit: 'N', digits: 3,
            hints: () => [L(tx`$D = -K_d\,\hat v$ (التفاضل على القياس).`, tx`$D = -K_d\,\hat v$ (derivative on measurement).`)],
            solution: (ctx, v) => L(tx`$-${ctx.store.brake.cfg.ctrl.Kd} \times ${ctx.store.s.vhat.toFixed(3)} = ${v.toFixed(3)}\,\mathrm{N}$. يُنقص الدفع المطلوب، والقوة الواصلة تتوقف أيضًا على $P$ والحد وتأخر المحرك.`, tx`$-${ctx.store.brake.cfg.ctrl.Kd} \times ${ctx.store.s.vhat.toFixed(3)} = ${v.toFixed(3)}\,\mathrm{N}$. It reduces the requested thrust; the delivered force also depends on $P$, the limit and the motor lag.`),
          }),
          choice({
            question: L(tx`كابح $K_d = 3$ يعبر القوس بسهولة، ويفوته موعد $3\,\mathrm{s}$. لماذا؟`, tx`A brake of $K_d = 3$ clears the arch easily but misses the $3\,\mathrm{s}$ deadline. Why?`),
            options: [{ id: 'oppose', text: L(tx`$D$ يعاكس كل حركة، ومنها الصعود الذي تحتاجه، فيتأخر الوصول`, tx`$D$ opposes all motion, including the climb you need, so the arrival is later`) }, { id: 'weak', text: L(tx`$D$ يُضعف الدفع عند الهدف`, tx`$D$ weakens the push at the target`) }, { id: 'noise', text: L(tx`$D$ يضيف ضجيجًا إلى الحساس`, tx`$D$ adds noise to the sensor`) }, { id: 'limit', text: L('المحرك يتشبع', 'The motor saturates') }],
            answer: 'oppose',
            feedback: (ctx, id) => (id === 'oppose' ? L(tx`أصبت. التخميد ليس مجانًا: كل $\mathrm{N\,s/m}$ من الكابح يقاوم السرعة النافعة أيضًا.`, tx`Right. Damping is not free: every $\mathrm{N\,s/m}$ of brake also resists the useful speed.`) : L(tx`طِر بـ $K_d = 3$ وانظر إلى $D$ في أول الصعود: يطرح من الدفع طوال الطريق إلى أعلى.`, tx`Fly with $K_d = 3$ and look at $D$ early in the climb: it subtracts thrust the whole way up.`)),
          }),
        ],
      },
      {
        id: 'c3-descent', title: L('الهبوط', 'The descent'),
        explain: {
          show: (c, s) => L(tx`في النزول $\hat v < 0$، فإن $D = -K_d\hat v > 0$: الكابح يزيد الدفع. الآن $D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`, tx`Going down, $\hat v < 0$, so $D = -K_d\hat v > 0$: the brake adds thrust. Now $D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`),
          derive: [L('الكابح متناظر: يعاكس الحركة المقيسة في الاتجاهين.', 'The brake is symmetric: it opposes the measured motion in either direction.'), L('الهبوط إلى هدف أدنى هو مسألة الصعود ذاتها، ولا يتغير إلا الإشارات.', 'Descending to a lower target is the same problem as climbing; only the signs change.')],
        },
        beats: [
          predict({
            id: 'descent-sign', askBefore: true,
            say: (ctx) => L(tx`نقل إلى حالة جديدة: سلِّم إلى نافذة أدنى على ${ctx.vars.r.toFixed(2)} m، بدءًا من $2\,\mathrm{m}$. $K_p = 4$، $K_d = 2$.`, tx`Transfer to a new case: deliver to a lower window at ${ctx.vars.r.toFixed(2)} m, starting from $2\,\mathrm{m}$. $K_p = 4$, $K_d = 2$.`),
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: ctx.vars.r }, init: { y: 2 }, duration: 5 }), scene: scene({ band: { half: 0.1 } }), panels: ['height', 'terms', 'thrust'] }),
            question: L(tx`في أثناء الهبوط، ما إشارة $D$؟`, tx`During the descent, what is the sign of $D$?`),
            options: [{ id: 'pos', text: L('موجبة (تزيد الدفع)', 'Positive (adds thrust)') }, { id: 'neg', text: L('سالبة (تُنقص الدفع)', 'Negative (reduces thrust)') }, { id: 'zero', text: L('صفر', 'Zero') }],
            outcome: (run) => { const w = run.log.filter((p) => p.v < -0.3); const m = w.reduce((a, p) => a + p.D, 0) / Math.max(1, w.length); return m > 0.05 ? 'pos' : m < -0.05 ? 'neg' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.v < -0.3); return L(tx`ما دام يسقط أسرع من $0.3\,\mathrm{m/s}$ كان متوسط $D$ هو $${(w.reduce((a, p) => a + p.D, 0) / w.length).toFixed(2)}\,\mathrm{N}$. كان $P$ سالبًا (العوسق أعلى من الهدف)، و$D$ موجبًا (يكبح السقوط).`, tx`While it was falling faster than $0.3\,\mathrm{m/s}$, the average $D$ was $${(w.reduce((a, p) => a + p.D, 0) / w.length).toFixed(2)}\,\mathrm{N}$. $P$ was negative (Kestrel above the target), and $D$ positive (braking the fall).`); },
          }),
          fly({
            record: 'transfer',
            say: (ctx) => L(tx`أنزل القارورة الآن في نافذة ${ctx.vars.r.toFixed(2)} m: أمسك في حدود $10\,\mathrm{cm}$ ثانية قبل $3\,\mathrm{s}$، دون أن تنزل تحت الحافة على ${(ctx.vars.r - 0.2).toFixed(2)} m. $K_p$ و$K_d$ لك.`, tx`Now lower the vial into the ${ctx.vars.r.toFixed(2)} m window: hold within $10\,\mathrm{cm}$ for one second by $3\,\mathrm{s}$, without dropping below the ledge at ${(ctx.vars.r - 0.2).toFixed(2)} m. $K_p$ and $K_d$ are yours.`),
            objective: (ctx) => L(`أمسك ${ctx.vars.r.toFixed(2)} ± 0.10 m ثانية قبل 3 s، وابقَ فوق ${(ctx.vars.r - 0.2).toFixed(2)} m.`, `Hold ${ctx.vars.r.toFixed(2)} ± 0.10 m for 1 s by 3 s, and stay above ${(ctx.vars.r - 0.2).toFixed(2)} m.`),
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: ctx.vars.r }, init: { y: 2 }, duration: 5 }), scene: scene({ floors: [{ t0: 0.6, t1: 5, y: ctx.vars.r - 0.2 }], deadline: 3 }), params: [{ id: 'Kp', min: 1, max: 10 }, { id: 'Kd', min: 0, max: 5, step: 0.25 }] }),
            check: (run, ctx) => { const lo = M.trough(run.log, { t0: 0.6 }).y; const hd = M.hold(run.log, ctx.vars.r, 0.1, 1, 3); const ok = lo > ctx.vars.r - 0.2 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? L(`أدنى نقطة ${lo.toFixed(2)} m، وبدأ الإمساك عند ${hd.start.toFixed(2)} s.`, `Lowest point ${lo.toFixed(2)} m, and the hold started at ${hd.start.toFixed(2)} s.`) : lo <= ctx.vars.r - 0.2 ? L(`نزل إلى ${lo.toFixed(2)} m، أي تحت الحافة.`, `It dropped to ${lo.toFixed(2)} m, below the ledge.`) : L('لا إمساك ثانيةً كاملة قبل المهلة.', 'No full-second hold before the deadline.'), marks: hd.ok ? [{ t: hd.start, label: L('إمساك', 'hold'), kind: 'hold' }] : [] }; },
            coach: (ctx) => ({ r1: ctx.vars.r, r0: 2, deadline: 3 }),
          }),
        ],
        vars: (rng) => ({ r: 0.7 + rng.next() * 0.4 }),
      },
    ],
  },

  {
    id: 'ch4', num: 4, title: L('الطرد الثقيل', 'The heavy parcel'), place: L('خانق الريح الهابطة', 'Downdraft gorge'), skill: L('الخطأ الدائم للتناسبي وحده، والحد التكاملي، والفجوة الباقية، ومتى يضر التكامل الكبير.', 'The steady-state error of proportional control alone, the integral term, the residual gap, and when a large integral gain hurts.'),
    missions: [
      {
        id: 'c4-short', title: L('يستقر قبل الهدف', 'Settles short'),
        explain: {
          show: (c, s) => L(tx`والفجوة ثابتة، $P = K_p e = ${(s.P).toFixed(2)}\,\mathrm{N}$ هو الدفع الإضافي الوحيد في وجه الريح الهابطة ($${(s.load).toFixed(2)}\,\mathrm{N}$).`, tx`With the gap steady, $P = K_p e = ${(s.P).toFixed(2)}\,\mathrm{N}$ is the only extra push against the downdraft ($${(s.load).toFixed(2)}\,\mathrm{N}$).`),
          derive: [
            L(tx`**الحالة المستقرة** (steady state): حين يسكن كل شيء لا تتغير الأشياء، فكل مشتقة صفر: $\dot y = \ddot y = 0$، والمحرك قد لحق الأمر ($F = u$). ضع ذلك في قانون نيوتن مع حِمل هابط $L$: $$0 = u_0 + K_p e - mg - L.$$`, tx`**Steady state**: when everything is at rest, nothing changes, so every derivative is zero: $\dot y = \ddot y = 0$, and the motor has caught up with the command ($F = u$). Put this into Newton’s law with a downward load $L$: $$0 = u_0 + K_p e - mg - L.$$`),
            L(tx`ودفع التحويم $u_0 = mg$، فيبقى $K_p e = L$، أي $$e_{\infty} = \frac{L}{K_p}.$$ هذا هو **الخطأ الدائم** (steady-state error, offset) للمتحكم التناسبي وحده.`, tx`Hover thrust is $u_0 = mg$, which leaves $K_p e = L$, that is $$e_{\infty} = \frac{L}{K_p}.$$ This is the **steady-state error** (offset) of proportional control alone.`),
            L(tx`هذا الخطأ يتوقف على المنظومة (أضُبط دفع التحويم صحيحًا؟) وعلى الحِمل وعلى $K_p$، وليس قاعدة عامة. ولو كان دفع التحويم خاطئًا لزاد عليه.`, tx`This error depends on the plant (is the hover thrust trimmed correctly?), on the load and on $K_p$; it is not a general rule. A wrong hover thrust would add to it.`),
            L(tx`يصغر الخطأ كلما كبر $K_p$، ولا يبلغ الصفر قطّ: $P$ لا يدفع إلا إذا وُجدت فجوة.`, tx`The error shrinks as $K_p$ grows, but never reaches zero: $P$ pushes only when there is a gap.`),
          ],
        },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          fly({
            say: L(tx`ريح هابطة ثابتة تملأ هذا الخانق، وقوتها مجهولة. $K_p = 4$، $K_d = 2$. طِر وانظر أين يستقر العوسق.`, tx`A steady downdraft fills this gorge, and its force is unknown. $K_p = 4$, $K_d = 2$. Fly and watch where Kestrel settles.`),
            objective: L('طِر مرة واقرأ موضع استقراره.', 'Fly once and read where it settles.'),
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene(), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }] }),
            check: () => ({ ok: true, msg: L('تمّت الطيرة. انظر إلى ثوانيها الأخيرة.', 'Flight done. Look at its last few seconds.') }), deliver: false,
          }),
          numeric({
            say: (ctx) => L(`استقر قبل الهدف بـ ${M.finalError(ctx.lastRun.log, 2).toFixed(2)} m. استعمل هذه الفجوة لتقدّر الريح الخفية.`, `It settled ${M.finalError(ctx.lastRun.log, 2).toFixed(2)} m short of the target. Use this gap to estimate the hidden downdraft.`),
            question: L('قدِّر قوة الريح الهابطة من الفجوة الباقية.', 'Estimate the downdraft force from the residual gap.'),
            value: (ctx) => ctx.vars.L, tol: { rel: 0.08 }, unit: 'N',
            tolText: L('المسموح ±8 %. دفع التحويم يحمل وزن العوسق نفسه.', 'Tolerance ±8 %. The hover thrust already carries Kestrel’s own weight.'),
            hints: (ctx) => [L(tx`في السكون، الدفع الإضافي الوحيد $P = K_p \times e$.`, tx`At rest, the only extra push is $P = K_p \times e$.`), L(tx`$e \approx ${M.finalError(ctx.lastRun.log, 2).toFixed(3)}\,\mathrm{m}$، و$K_p = 4\,\mathrm{N/m}$.`, tx`$e \approx ${M.finalError(ctx.lastRun.log, 2).toFixed(3)}\,\mathrm{m}$, and $K_p = 4\,\mathrm{N/m}$.`)],
            solution: (ctx) => L(tx`$L \approx K_p\,e = 4 \times ${M.finalError(ctx.lastRun.log, 2).toFixed(3)} \approx ${(4 * M.finalError(ctx.lastRun.log, 2)).toFixed(2)}\,\mathrm{N}$ (القيمة الحقيقية ${ctx.vars.L} N).`, tx`$L \approx K_p\,e = 4 \times ${M.finalError(ctx.lastRun.log, 2).toFixed(3)} \approx ${(4 * M.finalError(ctx.lastRun.log, 2)).toFixed(2)}\,\mathrm{N}$ (the true value was ${ctx.vars.L} N).`),
          }),
          choice({
            question: L('لو صارت الفجوة صفرًا، فما الذي يظل يدفع في وجه الريح؟', 'If the gap became zero, what would keep pushing against the wind?'),
            options: [{ id: 'p', text: 'P' }, { id: 'd', text: 'D' }, { id: 'none', text: L(tx`لا شيء بعد: $P$ و$D$ كلاهما صفر إذا انعدمت الفجوة وسكنت الحركة`, tx`Nothing yet: $P$ and $D$ are both zero when there is no gap and no motion`) }],
            answer: 'none',
            feedback: (ctx, id) => (id === 'none' ? L(tx`بالضبط. نحتاج حدًّا يبقى غير صفري والفجوة صفر. ذلك هو الحد **التكاملي** (I).`, tx`Exactly. We need a term that stays non-zero when the gap is zero. That is the **integral** term (I).`) : id === 'p' ? tx`$P = K_p \times 0 = 0$.` : L(tx`$D$ لا يستجيب إلا للحركة، وفي السكون $D = 0$.`, tx`$D$ responds only to motion; at rest $D = 0$.`)),
          }),
        ],
      },
      {
        id: 'c4-memory', title: L('الذاكرة: الحد التكاملي (I)', 'Memory: the integral term (I)'),
        explain: {
          show: (c, s) => L(tx`$I$ يراكم الفجوة عبر الزمن، وهو الآن $${(s.I).toFixed(2)}\,\mathrm{N}$. المساحة المظللة على الراسم هي الفجوة الموقَّعة التي جمعها.`, tx`$I$ accumulates the gap over time, and it is now $${(s.I).toFixed(2)}\,\mathrm{N}$. The shaded area on the scope is the signed gap it has added up.`),
          derive: [
            L(tx`**الحد التكاملي**: $$I(t) = K_i \int_0^t e(\tau)\,d\tau.$$ التكامل هو المساحة الموقَّعة تحت منحنى الخطأ: فوق الهدف تُطرح، وتحته تُجمع. $K_i$ هو **الكسب التكاملي** بوحدة $\mathrm{N/(m\,s)}$.`, tx`**The integral term**: $$I(t) = K_i \int_0^t e(\tau)\,d\tau.$$ The integral is the signed area under the error curve: area above the target is subtracted, area below it is added. $K_i$ is the **integral gain**, in $\mathrm{N/(m\,s)}$.`),
            L(tx`والحاسوب لا يحسب التكامل إلا مستطيلات: كل عيّنة يضيف مستطيلًا عرضه $h$ وارتفاعه $e[k]$: $$I[k+1] = I[k] + h\,K_i\,e[k].$$ هذا مجموع ريمان الذي عرّفت به التكامل، بخطوة $h = 0.01\,\mathrm{s}$.`, tx`A computer computes an integral only as rectangles: each sample adds a rectangle of width $h$ and height $e[k]$: $$I[k+1] = I[k] + h\,K_i\,e[k].$$ This is the Riemann sum you used to define the integral, with step $h = 0.01\,\mathrm{s}$.`),
            L(tx`$I$ مخزّن بالنيوتن، فيقدر أن يبقى على أي قوة يحتاجها والخطأ صفر. **ولماذا يزيل الخطأ الدائم؟** في الحالة المستقرة يسكن $I$، فمشتقته صفر: $\dot I = K_i\,e = 0$، فإن $e = 0$ لا محالة. ومن قانون نيوتن: $u_0 + I - mg - L = 0$، فإن $I = L$.`, tx`$I$ is stored in newtons, so it can stay at whatever force is needed while the error is zero. **Why does it remove the steady-state error?** At steady state $I$ is at rest, so its derivative is zero: $\dot I = K_i\,e = 0$, which forces $e = 0$. And from Newton’s law: $u_0 + I - mg - L = 0$, so $I = L$.`),
            L('وهذا يشترط حلقة مستقرة، وتوازنًا ممكنًا (أن يقدر المحرك على $mg + L$).', 'This requires a stable loop and an achievable equilibrium (the motor must be able to supply $mg + L$).'),
          ],
          numbersCase: { question: L(tx`$e = 0.30\,\mathrm{m}$، $K_i = 1.5\,\mathrm{N/(m\,s)}$، $h = 0.01\,\mathrm{s}$، $I[k] = 0.80\,\mathrm{N}$. ما $I[k+1]$؟`, tx`$e = 0.30\,\mathrm{m}$, $K_i = 1.5\,\mathrm{N/(m\,s)}$, $h = 0.01\,\mathrm{s}$, $I[k] = 0.80\,\mathrm{N}$. What is $I[k+1]$?`), value: () => 0.8 + 0.01 * 1.5 * 0.3, tol: { abs: 0.0005 }, unit: 'N', digits: 4, hints: () => [tx`$I[k+1] = I[k] + h\,K_i\,e[k]$.`], solution: () => tx`$0.80 + 0.01 \times 1.5 \times 0.30 = 0.8045\,\mathrm{N}$.` },
        },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          bridge({
            title: L('المساحة تحت المنحنى', 'Area under a curve'),
            say: L(tx`جسر: الحد التكاملي يجمع الفجوة عبر الزمن، أي المساحة بين الضوء والمنحنى: $\int e\,dt$. فجوة صغيرة زمنًا طويلًا تتراكم كما تتراكم فجوة كبيرة زمنًا قصيرًا.`, tx`Bridge: the integral term adds up the gap over time, that is, the area between the light and the trace: $\int e\,dt$. A small gap held for a long time adds up as much as a big gap for a short time.`),
            min: 0.05, max: 1, step: 0.05, value: 0.4, sliderLabel: L('الفجوة (m)', 'gap (m)'),
            draw: (g, W, H, v) => { const T = 3; g.fillStyle = 'rgba(232,121,208,0.35)'; g.fillRect(20, H / 2 - v * 60, (W - 40), v * 60); g.strokeStyle = '#ffd27a'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(20, H / 2 - v * 60); g.lineTo(W - 20, H / 2 - v * 60); g.stroke(); g.setLineDash([]); g.strokeStyle = '#fff4e0'; g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 20, H / 2); g.stroke(); g.fillStyle = '#fff4e0'; g.font = FONT; g.fillText(`area = ${v.toFixed(2)} m × ${T} s = ${(v * T).toFixed(2)} m·s`, 24, H - 12); },
            check: { question: L(tx`فجوة $0.2\,\mathrm{m}$ تدوم $2.5\,\mathrm{s}$ و$K_i = 2\,\mathrm{N/(m\,s)}$. كم يزيد $I$؟`, tx`A gap of $0.2\,\mathrm{m}$ lasts $2.5\,\mathrm{s}$, and $K_i = 2\,\mathrm{N/(m\,s)}$. How much does $I$ grow?`), value: () => 0.2 * 2.5 * 2, tol: { abs: 0.01 }, unit: 'N', hints: () => [L(tx`$\Delta I = K_i \int e\,dt = K_i \times e \times \Delta t$ لأن الفجوة ثابتة.`, tx`$\Delta I = K_i \int e\,dt = K_i \times e \times \Delta t$, because the gap is constant.`)], solution: () => tx`$2 \times 0.2 \times 2.5 = 1.0\,\mathrm{N}$.` },
          }),
          fly({
            say: L(tx`فُتح الحد التكاملي. الريح الخفية نفسها. أبقِ $K_p = 4$ و$K_d = 2$، واختر $K_i$ يجعل العوسق يمسك الضوء.`, tx`The integral term is unlocked. The same hidden downdraft. Keep $K_p = 4$ and $K_d = 2$, and choose a $K_i$ that makes Kestrel hold the light.`),
            objective: L('أمسك 2 ± 0.05 m من 6 s إلى 10 s · ابقَ تحت القوس على 2.40 m.', 'Hold 2 ± 0.05 m from 6 s to 10 s · stay under the arch at 2.40 m.'),
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 0 }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene({ band: { half: 0.05 }, arches: [{ t0: 0.6, t1: 10, y: 2.4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 8, step: 0.25 }], areaShade: true }),
            check: (run) => { const pk = M.peak(run.log).y; const tail = run.log.filter((p) => p.t >= 6); const ok = pk < 2.4 && tail.every((p) => Math.abs(p.y - 2) <= 0.05); return { ok, msg: ok ? L(tx`أمسك في حدود $5\,\mathrm{cm}$ من $6\,\mathrm{s}$. انتهى $I$ عند $${run.log.at(-1).I.toFixed(2)}\,\mathrm{N}$.`, tx`Held within $5\,\mathrm{cm}$ from $6\,\mathrm{s}$. $I$ ended at $${run.log.at(-1).I.toFixed(2)}\,\mathrm{N}$.`) : pk >= 2.4 ? L(`القمة ${pk.toFixed(2)} m اصطدمت بالقوس.`, `The peak of ${pk.toFixed(2)} m hit the arch.`) : L(`الخطأ في النافذة الأخيرة ${M.finalError(run.log, 4).toFixed(3)} m.`, `Error in the last window: ${M.finalError(run.log, 4).toFixed(3)} m.`) }; },
            coach: () => ({ r1: 2, band: 0.05, ceiling: { y: 2.4, t0: 0.6 } }), record: 'control',
          }),
          numeric({
            question: L(tx`ما مساهمة $I$ في نهاية طيرتك؟`, tx`What is the $I$ contribution at the end of your flight?`),
            value: (ctx) => ctx.lastRun.log.at(-1).I, tol: { abs: 0.06 }, unit: 'N',
            hints: () => [L(tx`اسحب المؤشر إلى النهاية واقرأ عمود $I$، أو قراءة الراسم.`, tx`Drag the cursor to the end and read the $I$ bar, or the scope readout.`)],
            solution: (ctx, v) => tx`$I = ${v.toFixed(2)}\,\mathrm{N}$.`,
            after: (ctx) => L(tx`كانت الريح الخفية ${ctx.vars.L} N. والفجوة صفر، $I$ يقدّم القوة التي احتاج $P$ إلى فجوة ليقدّمها.`, tx`The hidden downdraft was ${ctx.vars.L} N. With the gap at zero, $I$ supplies the force that $P$ needed a gap to supply.`),
          }),
        ],
      },
      {
        id: 'c4-stops', title: L('حين تسكن الريح', 'When the wind stops'),
        explain: {
          show: (c, s) => L(tx`الدفع المخزون $I = ${(s.I).toFixed(2)}\,\mathrm{N}$، والحِمل ${fmtN(s.load, 2)} N.`, tx`Stored push $I = ${(s.I).toFixed(2)}\,\mathrm{N}$, and the load is ${fmtN(s.load, 2)} N.`),
          derive: [
            L(tx`إذا زال الحِمل ظل $I$ ممسكًا بـ $L$ نيوتنًا. هذه القوة غير المتوازنة ترفع العوسق فوق الهدف، حتى يفرّغ الخطأ السالب $I$ إلى الصفر.`, tx`When the load vanishes, $I$ still holds $L$ newtons. That unbalanced force lifts Kestrel above the target, until the negative error drains $I$ back to zero.`),
            L(tx`**كم مساحة التجاوز؟** $I$ لا يتغير إلا بالتكامل: $\Delta I = K_i\int e\,dt$. وعليه أن ينزل من $L$ إلى $0$، أي $\Delta I = -L$، فإن $$\int e\,dt = -\frac{L}{K_i}.$$ المساحة فوق الضوء يحددها الحِمل و$K_i$ وحدهما.`, tx`**How large is the overshoot area?** $I$ changes only through integration: $\Delta I = K_i\int e\,dt$. It has to go from $L$ down to $0$, that is $\Delta I = -L$, so $$\int e\,dt = -\frac{L}{K_i}.$$ The area above the light is set by the load and $K_i$ alone.`),
          ],
        },
        beats: [
          predict({
            id: 'wind-stops', askBefore: true,
            say: L(tx`يمسك العوسق $2\,\mathrm{m}$ في وجه ريح هابطة $2\,\mathrm{N}$، بـ $K_p = 4$ و$K_i = 1$ و$K_d = 2$. عند $8\,\mathrm{s}$ تسكن الريح.`, tx`Kestrel holds $2\,\mathrm{m}$ against a $2\,\mathrm{N}$ downdraft, with $K_p = 4$, $K_i = 1$ and $K_d = 2$. At $8\,\mathrm{s}$ the wind stops.`),
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 1 }, target: { r0: 2 }, duration: 16, init: { y: 2, I: 2, F: 11.81 }, disturbances: [{ type: 'load', F: 2, t1: 8 }] }), scene: scene({ band: { half: 0.05 } }), areaShade: true }),
            question: L('ماذا يفعل الدفع المخزون بعد أن تسكن الريح؟', 'What will the stored push do after the wind stops?'),
            options: [{ id: 'hold', text: L('لا شيء: يبقى العوسق على الضوء', 'Nothing: Kestrel stays on the light') }, { id: 'rise', text: L('يصعد العوسق فوق الضوء، ثم ينجرف عائدًا', 'Kestrel climbs above the light, then drifts back') }, { id: 'drop', text: L('يهبط العوسق تحت الضوء', 'Kestrel drops below the light') }],
            outcome: (run) => { const pk = M.peak(run.log, { t0: 8 }).y; const lo = M.trough(run.log, { t0: 8 }).y; return pk > 2.05 ? 'rise' : lo < 1.95 ? 'drop' : 'hold'; },
            reveal: (ctx, run) => { const pk = M.peak(run.log, { t0: 8 }); const s8 = M.at(run.log, 8); return L(tx`عند $8\,\mathrm{s}$ كان $I = ${s8.I.toFixed(2)}\,\mathrm{N}$. ولم يبقَ شيء يدفع في وجهه، فرفع العوسق إلى ${pk.y.toFixed(2)} m عند ${pk.t.toFixed(2)} s، وفي النهاية فرغ $I$ إلى $${run.log.at(-1).I.toFixed(2)}\,\mathrm{N}$.`, tx`At $8\,\mathrm{s}$, $I = ${s8.I.toFixed(2)}\,\mathrm{N}$. With nothing left to push against it, it lifted Kestrel to ${pk.y.toFixed(2)} m at ${pk.t.toFixed(2)} s, and by the end $I$ had drained to $${run.log.at(-1).I.toFixed(2)}\,\mathrm{N}$.`); },
          }),
        ],
      },
      {
        id: 'c4-toomuch', title: L('ذاكرة زائدة', 'Too much memory'),
        explain: {
          show: (c, s) => L(tx`$I = ${(s.I).toFixed(2)}\,\mathrm{N}$. $K_i$ الكبير يخزّن الدفع أسرع مما تقدر الحلقة على استعماله.`, tx`$I = ${(s.I).toFixed(2)}\,\mathrm{N}$. A large $K_i$ stores push faster than the loop can use it.`),
          derive: [
            L(tx`**المعادلة مع PID كاملًا** (بلا تأخر محرك): $m\ddot y + (b + K_d)\dot y + K_p y + K_i\!\int y\,dt = \ldots$ اشتقّها مرة لتزيل التكامل، ثم جرّب $e^{\lambda t}$ كما في «البوابة الضيقة»: $$m\lambda^3 + (b + K_d)\lambda^2 + K_p\lambda + K_i = 0.$$`, tx`**The equation with full PID** (no motor lag): $m\ddot y + (b + K_d)\dot y + K_p y + K_i\!\int y\,dt = \ldots$ Differentiate it once to remove the integral, then try $e^{\lambda t}$ as in “The narrow gate”: $$m\lambda^3 + (b + K_d)\lambda^2 + K_p\lambda + K_i = 0.$$`),
            L(tx`لمعادلة الدرجة الثالثة $a_3\lambda^3 + a_2\lambda^2 + a_1\lambda + a_0 = 0$ ذات المعاملات الموجبة، تكون الجذور كلها ذات جزء حقيقي سالب (أي الحلقة مستقرة) إذا كان $a_2 a_1 > a_3 a_0$، ولا تستقر إن لم يتحقق (شرط روث–هورفيتز، ويأتي برهانه في باب النماذج). هنا: $$K_i < \frac{(b + K_d)\,K_p}{m} = \frac{3.2 \times 4}{1} = 12.8\,\mathrm{N/(m\,s)}.$$`, tx`For a cubic $a_3\lambda^3 + a_2\lambda^2 + a_1\lambda + a_0 = 0$ with positive coefficients, all roots have negative real parts (the loop is stable) if $a_2 a_1 > a_3 a_0$, and the loop is unstable if this fails (the Routh–Hurwitz condition; its proof comes in the modelling part). Here: $$K_i < \frac{(b + K_d)\,K_p}{m} = \frac{3.2 \times 4}{1} = 12.8\,\mathrm{N/(m\,s)}.$$`),
            L(tx`تأخر المحرك ($0.08\,\mathrm{s}$) ومرشِّح التفاضل يُنزلان هذا الحد في الحلقة الحقيقية إلى نحو $11.1$. وقبل بلوغه بكثير تصغر نسبة التخميد فيكبر التجاوز ويطول التذبذب.`, tx`The motor lag ($0.08\,\mathrm{s}$) and the derivative filter lower this limit in the real loop to about $11.1$. Well before that limit, the damping ratio shrinks, so the overshoot grows and the oscillation lasts longer.`),
          ],
        },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          fly({
            say: L(tx`ابحث عن $K_i$ يجعل طيرة الريح ذاتها أسوأ: يصطدم بالقوس على $2.40\,\mathrm{m}$ أو يظل يتذبذب.`, tx`Find a $K_i$ that makes the same wind flight worse: it hits the arch at $2.40\,\mathrm{m}$ or keeps oscillating.`),
            objective: L(tx`ابحث عن $K_i$ يصطدم بالقوس أو يترك تذبذبًا دائمًا.`, tx`Find a $K_i$ that hits the arch or leaves a sustained oscillation.`),
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 1 }, target: { r0: 2 }, duration: 12, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene({ band: { half: 0.05 }, arches: [{ t0: 0.6, t1: 12, y: 2.4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 20, step: 0.5 }] }),
            check: (run) => { const pk = M.peak(run.log).y; const osc = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); const ok = pk >= 2.4 || osc.sustained; return { ok, msg: ok ? (pk >= 2.4 ? L(tx`$K_i = ${run.cfg.ctrl.Ki}$: القمة ${pk.toFixed(2)} m اصطدمت بالقوس.`, tx`$K_i = ${run.cfg.ctrl.Ki}$: the peak of ${pk.toFixed(2)} m hit the arch.`) : L(tx`$K_i = ${run.cfg.ctrl.Ki}$: ما زال يتذبذب (الدور ${osc.period.toFixed(2)} s).`, tx`$K_i = ${run.cfg.ctrl.Ki}$: still oscillating (period ${osc.period.toFixed(2)} s).`)) : L(tx`$K_i = ${run.cfg.ctrl.Ki}$ ما زال منضبطًا (القمة ${pk.toFixed(2)} m).`, tx`$K_i = ${run.cfg.ctrl.Ki}$ is still well behaved (peak ${pk.toFixed(2)} m).`) }; },
            coach: () => ({ r1: 2, band: 0.05 }), deliver: false, compare: { r1: 2, band: 0.05 },
          }),
          choice({
            question: L(tx`لماذا يُفسد $K_i$ الزائد الطيرة؟`, tx`Why does too much $K_i$ spoil the flight?`),
            options: [{ id: 'late', text: L(tx`$I$ يستجيب للماضي المتراكم، فيظل يدفع بعد انغلاق الفجوة فيتجاوز`, tx`$I$ responds to the accumulated past, so it keeps pushing after the gap has closed, and overshoots`) }, { id: 'noise', text: L(tx`$I$ يضخّم ضجيج الحساس`, tx`$I$ amplifies sensor noise`) }, { id: 'weight', text: L(tx`$I$ يزيد وزن الطائرة`, tx`$I$ adds weight to the drone`) }],
            answer: 'late',
            feedback: (ctx, id) => (id === 'late' ? L(tx`نعم: الذاكرة بطيئة النسيان. $K_i$ الكبير يملؤها سريعًا، وتفريغها يحتاج خطأً معاكس الإشارة: أي تجاوزًا.`, tx`Yes: memory is slow to forget. A large $K_i$ fills it quickly, and emptying it needs error of the opposite sign: that is, overshoot.`) : L(tx`انظر إلى منحنى $I$: يظل يكبر والعوسق قد تخطى الضوء.`, tx`Look at the $I$ trace: it keeps growing while Kestrel is already past the light.`)),
          }),
        ],
      },
      {
        id: 'c4-payload', title: L('طرد أثقل', 'A heavier parcel'),
        explain: {
          show: (c, s) => L(tx`وزن الطرد حِمل لا يعرفه دفع التحويم. الآن $P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`, tx`The parcel’s weight is a load the hover thrust does not know about. Now $P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`),
          derive: [L(tx`طرد كتلته $m_p$ يضيف وزنًا $m_p g$. فهو حِمل $L = m_p g$، ومع التناسبي وحده تستقر الفجوة على $$e_{\infty} = \frac{m_p\,g}{K_p}.$$ (والكتلة الزائدة تبطئ الاستجابة أيضًا.)`, tx`A parcel of mass $m_p$ adds weight $m_p g$. So it is a load $L = m_p g$, and with proportional control alone the gap settles at $$e_{\infty} = \frac{m_p\,g}{K_p}.$$ (The extra mass also slows the response.)`)],
        },
        vars: (rng) => ({ mp: Math.round((0.15 + rng.next() * 0.2) * 100) / 100, kp: [3, 4, 5, 6][rng.int(0, 3)] }),
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => L(tx`نقل إلى حالة جديدة: لا ريح هذه المرة، بل طرد ${ctx.vars.mp.toFixed(2)} kg. بلا حد تكاملي: $K_p = ${ctx.vars.kp}\,\mathrm{N/m}$، و$K_d = 2$. تنبّأ قبل أن تطير.`, tx`Transfer to a new case: no wind this time, but a ${ctx.vars.mp.toFixed(2)} kg parcel. No integral term: $K_p = ${ctx.vars.kp}\,\mathrm{N/m}$ and $K_d = 2$. Predict before you fly.`),
            question: L('كم تحت الضوء يستقر العوسق؟', 'How far below the light will Kestrel settle?'),
            value: (ctx) => (ctx.vars.mp * 9.81) / ctx.vars.kp, tol: { rel: 0.1 }, unit: 'm', digits: 3,
            hints: (ctx) => [L(tx`وزن الطرد $m_p\,g$ نيوتنًا.`, tx`The parcel weighs $m_p\,g$ newtons.`), L(tx`في السكون يجب أن يحمله $K_p\,e$: $e = \frac{${ctx.vars.mp} \times 9.81}{${ctx.vars.kp}}$.`, tx`At rest $K_p\,e$ must carry it: $e = \frac{${ctx.vars.mp} \times 9.81}{${ctx.vars.kp}}$.`)],
            solution: (ctx, v) => tx`$\frac{${ctx.vars.mp} \times 9.81}{${ctx.vars.kp}} = ${v.toFixed(3)}\,\mathrm{m}$.`,
          }),
          fly({
            say: L('طِر الآن وقارن تنبؤك بالطيرة.', 'Now fly it and compare your prediction with the flight.'),
            objective: L('طِر بالطرد وقارن بتنبؤك.', 'Fly with the parcel and compare with your prediction.'),
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: ctx.vars.kp, Kd: 2 }, params: { payload: ctx.vars.mp }, target: { r0: 2 }, duration: 10 }), scene: scene(), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }] }),
            check: (run, ctx) => ({ ok: true, msg: L(`استقر قبل الهدف بـ ${M.finalError(run.log, 2).toFixed(3)} m، وتنبّأتَ بـ ${(ctx.vars.mp * 9.81 / ctx.vars.kp).toFixed(3)} m.`, `It settled ${M.finalError(run.log, 2).toFixed(3)} m short of the target; you predicted ${(ctx.vars.mp * 9.81 / ctx.vars.kp).toFixed(3)} m.`) }),
            deliver: false,
          }),
        ],
      },
    ],
  },
];
