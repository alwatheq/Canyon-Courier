// الفصول 1–4: مدرسة التحويم، البوابة الضيقة، الكابح المفقود، الطرد الثقيل.
// الترتيب P ← D ← I: يلقى اللاعب القصور الذاتي قبل الحِمل الدائم.
// كل معادلة TeX داخل $…$، وكل شرح يبدأ من المشتقة والتكامل وحدهما (انظر docs/STYLE_AR.md).

import { h, clear, fmt, sgn } from '../../ui/dom.js';
import { fly, predict, choice, numeric, segment, info, bridge, compareTable } from '../../ui/beats.js';
import { drone, scene, archCheck, ARCH1, M, flyNow, fmtN, sgnN } from './common.js';

const tx = String.raw;
const FONT = '12px "IBM Plex Sans Arabic", system-ui';

// ---- مراحل خاصة -------------------------------------------------------------------------------------

// حرّك الهدف وشاهد الفجوة الموقَّعة تكبر وتصغر وتنقلب. العوسق معلّق يدويًا بلا تحكم.
const targetExplore = {
  kind: 'target',
  enter(api) {
    const { fv, ctx } = api;
    api.keeper('إلامَ ينظر الطيار الآلي؟ اسحب الضوء صعودًا ونزولًا، وراقب المسافة بين موضع الضوء وموضع العوسق.', 'point');
    api.objective('حرّك الهدف حتى تصير الفجوة موجبة، ثم سالبة.');
    fv.setup({ cfg: drone({ ctrl: { mode: 'manual' }, target: { r0: 1.2 }, duration: 40, init: { y: 1.2 } }), scene: scene({ band: { half: 0.1 } }), planFromLog: true, ghost: false, panels: ['height'], showSpeed: false, scopeOpen: false });
    fv.launch();
    const seen = { pos: false, neg: false, zero: false };
    const out = h('p.gapread', { 'aria-live': 'polite', dir: 'ltr' }, 'e = r − y = 0.00 m');
    const slider = h('input.range.target-slider', { type: 'range', min: 0.2, max: 2.8, step: 0.05, value: 1.2, 'aria-label': 'ارتفاع الضوء بالمتر' });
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
          question: 'كبرت الفجوة وصغرت وانقلبت إشارتها. إلامَ ينبغي أن ينظر الطيار الآلي ليقرر شدة الدفع؟',
          options: [{ id: 'gap', text: 'إلى الفجوة الموقَّعة: الهدف ناقص الارتفاع المقيس' }, { id: 'height', text: 'إلى الارتفاع وحده' }, { id: 'thrust', text: 'إلى مقدار الدفع الذي يبذله' }, { id: 'clock', text: 'إلى مدة طيرانه' }],
          answer: 'gap',
          feedback: (c, id) => (id === 'gap' ? tx`أصبت. إشارتها تقول في أي اتجاه يدفع، ومقدارها يقول كم هو بعيد. هذه الفجوة الموقَّعة اسمها **الخطأ** (error): $e = r - y_m$.` : id === 'height' ? 'الارتفاع وحده لا يقول «منخفض جدًّا» ما لم تعرف موضع الضوء.' : 'هذا يخبرك بما يفعله الآن، لا بالموضع الذي ينبغي أن يكون فيه.'),
          record: 'explanation',
        });
        q.enter({ ...api, ui: (el) => fb.append(el) });
      }
    };
    slider.addEventListener('input', () => { fv.session.live({ type: 'target', r: Number(slider.value), silent: true }); check(); });
    const off = fv.on('change', check);
    api.ui(h('div.beat-target', {}, h('label.big-slider', {}, 'ارتفاع الضوء ', slider), out, fb));
    api.cleanup(off); api.cleanup(() => fv.session.pause());
  },
};

// اربط مصطلحات الحلقة بما تراه في الوادي.
const matchLoop = {
  kind: 'match',
  enter(api) {
    api.keeper('قبل أن يطير العوسق وحده، سمِّ أجزاء الحلقة. لكل مصطلح شيء واحد تراه أمامك.', 'point');
    api.objective('اربط كل مصطلح بما يقابله في الوادي.');
    api.fv.setup({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: 2 }, duration: 6, init: { y: 2 }, disturbances: [{ type: 'gust', t: 1.5, dur: 0.4, F: 6 }], sensor: { noise: 0.01 }, seed: 3 }), scene: scene(), ghost: false });
    api.fv.session.completeNow(); api.fv.session.scrub(170);
    const words = [
      ['reference', 'المرجع (reference)', 'شريط الضوء: حيث ينبغي أن يكون العوسق (r)'],
      ['measurement', 'القياس (measurement)', 'قراءة مقياس الارتفاع بجانب العوسق (yₘ)'],
      ['error', 'الخطأ (error)', 'سهم الفجوة: الضوء ناقص القراءة (e = r − yₘ)'],
      ['command', 'إشارة التحكم (control signal)', 'الدفع الذي يطلبه الطيار الآلي (u)'],
      ['disturbance', 'الاضطراب (disturbance)', 'الهبّة التي تثني الأعلام (L)'],
    ];
    const order = [3, 0, 4, 1, 2];
    const sel = {};
    const rows = words.map(([w, name]) => {
      const s = h('select', { 'aria-label': `${name} هو…` }, h('option', { value: '' }, 'اختر…'), ...order.map((i) => h('option', { value: words[i][0] }, words[i][2])));
      s.addEventListener('change', () => { sel[w] = s.value; });
      return h('label.match-row', {}, h('strong', {}, name), s);
    });
    const fb = h('div.feedback');
    let first = true;
    const btn = h('button.btn.primary', { type: 'button', onclick: () => {
      const wrong = words.filter(([w]) => sel[w] !== w).map(([, name]) => name);
      api.record('explanation', wrong.length === 0, { firstTry: first }); first = false;
      clear(fb);
      if (!wrong.length) { fb.append(h('p.ok', {}, '✓ الخمسة كلها. الحلقة: المرجع ناقص القياس يساوي الخطأ ← المتحكم ← إشارة التحكم ← المحرك، والاضطراب يدفع العوسق في أثناء ذلك.'), h('button.btn.primary.continue', { type: 'button', onclick: () => api.next() }, 'تابِع ←')); }
      else fb.append(h('p.bad', {}, `✗ أعد النظر في: ${wrong.join('، ')}. الراسم عند 1.70 s يُظهر الهبّة والاستجابة لها.`));
    } }, 'تحقَّق');
    api.ui(h('div.beat-match', {}, ...rows, btn, fb));
  },
};

// ---- الفصول -----------------------------------------------------------------------------------------
export const CH01_04 = [
  {
    id: 'ch1', num: 1, title: 'مدرسة التحويم', place: 'مهبط الفجر', skill: 'المرجع والقياس والخطأ وإشارة التحكم والاضطراب، وإشارة التصحيح.',
    missions: [
      {
        id: 'c1-light', title: 'إلى الضوء',
        outro: 'بلغت القارورة النافذة، وأُوقد أول قنديل في الوادي.',
        explain: {
          show: (c, s) => tx`إذا أفلتَّ التحكم عاد الدفع إلى دفع التحويم، غير أنّ العوسق يظل متحركًا: لا يبطئه إلا احتكاك الهواء ($b = 1.2\,\mathrm{N\,s/m}$). سرعته الآن ${sgnN(s.v)} m/s.`,
          derive: [
            tx`**قانون نيوتن الثاني.** التسارع مشتقة السرعة: $a = \dot v = \frac{dv}{dt}$، والسرعة مشتقة الارتفاع: $v = \dot y$. والقانون يقول: الكتلة في التسارع تساوي مجموع القوى. على العوسق ثلاث قوى: دفع المحرك $F$ إلى أعلى، ووزنه $mg$ إلى أسفل، واحتكاك الهواء $b\dot y$ يعاكس الحركة:`,
            tx`$$m\ddot y = F - mg - b\dot y$$`,
            tx`$\ddot y$ هي المشتقة الثانية للارتفاع (أي التسارع). الوحدات: $m$ بالكيلوغرام، والقوى بالنيوتن، و$b$ بوحدة $\mathrm{N\,s/m}$ لأن $b\dot y$ قوة.`,
            tx`**بعد الإفلات.** دفع التحويم يساوي الوزن: $F = mg$، فيبقى $m\dot v = -bv$. نبحث عن دالة مشتقتها تساوي ثابتًا مضروبًا فيها: إنها الدالة الأسية. جرّب $v(t) = v_0 e^{-bt/m}$ واشتقها: $\dot v = -\frac{b}{m} v_0 e^{-bt/m} = -\frac{b}{m}v$. تحققت المعادلة، ومعناها أن السرعة تضمحل ولا تنعدم فجأة.`,
            tx`**المسافة التي ينزلقها.** المسافة تكامل السرعة: $$\Delta y = \int_0^{\infty} v_0 e^{-bt/m}\,dt = v_0\frac{m}{b}.$$ مثال: أفلتَّ وهو يصعد بسرعة $1\,\mathrm{m/s}$ فيصعد بعدها $1 \times \frac{1}{1.2} \approx 0.83\,\mathrm{m}$. (تأخر المحرك $0.08\,\mathrm{s}$ يزيدها قليلًا.)`,
          ],
          deriveCase: { question: tx`أفلتَّ التحكم والعوسق يصعد بسرعة $0.6\,\mathrm{m/s}$. احسب بالعلاقة $\Delta y = v_0 m / b$ مع $m = 1\,\mathrm{kg}$ و$b = 1.2\,\mathrm{N\,s/m}$: كم ينزلق بعد ذلك؟`, value: () => 0.6 / 1.2, tol: { abs: 0.03 }, unit: 'm', hints: () => [tx`المسافة $= v_0 \times m / b$.`], solution: () => tx`$0.6 \times 1 / 1.2 = 0.50\,\mathrm{m}$.` },
        },
        beats: [
          fly({
            say: 'ارفع القارورة إلى الضوء، وأفلت التحكم حين تظن أنه سيقف.',
            mood: 'point',
            objective: 'اضغط ▲ (أو ↑ أو W) للصعود، و▼ للنزول. أبقِ العوسق في الضوء ثانية كاملة.',
            setup: () => ({
              cfg: drone({ ctrl: { mode: 'manual' }, target: { r0: 2 }, duration: 20, init: { y: 0.8 }, params: { ground: 0 } }),
              scene: scene({ band: { half: 0.15 }, ground: 0, padY: 0, yMin: -1.1 }), manual: true, manualStep: 3, panels: ['height', 'thrust'], showGap: false, ghost: true,
              stopWhen: (log) => M.hold(log, 2, 0.15, 1).ok, scopeOpen: false, autoOpenScope: false,
            }),
            check: (run) => {
              const hd = M.hold(run.log, 2, 0.15, 1);
              return hd.ok ? { ok: true, msg: `دخل الضوء عند ${hd.start.toFixed(2)} s. أفلتَّ مبكرًا بما يكفي ليوقفه الاحتكاك.`, marks: [{ t: hd.start, label: 'في الضوء', kind: 'hold' }] }
                : { ok: false, msg: 'لم يبقَ العوسق في الضوء ثانية كاملة. الإفلات يعيد الدفع إلى دفع التحويم، والطائرة تظل متحركة.' };
            },
            coach: () => ({ r1: 2, band: 0.15 }),
            record: 'control',
          }),
        ],
      },
      {
        id: 'c1-look', title: 'إلامَ ينظر الطيار الآلي؟',
        explain: {
          show: (c, s) => tx`يقارن الطيار الآلي الضوء ($r = ${fmtN(s.r)}\,\mathrm{m}$) بالقراءة ($y_m = ${fmtN(s.ym)}\,\mathrm{m}$). الفجوة $e = ${(s.e).toFixed(2)}\,\mathrm{m}$ هي التي تقرر الدفع.`,
          derive: [
            tx`**الخطأ** $e = r - y_m$. إذا كان $e > 0$ فالعوسق أخفض من الهدف، فادفع إلى أعلى. وإذا كان $e < 0$ فهو أعلى منه، فادفع إلى أسفل.`,
            tx`هذه هي **التغذية الراجعة** (feedback): يُقاس المخرج ويُرجَع إلى المتحكم فيقارنه بالمرجع. وتُسمّى **سالبة** لأن التصحيح يعاكس الانحراف: الارتفاع الزائد يُنقص الدفع.`,
            tx`**المتحكم التناسبي** (P): الدفع الإضافي فوق دفع التحويم يتناسب مع الخطأ: $$P = K_p\, e.$$ الوحدات: $K_p$ بوحدة $\mathrm{N/m}$، و$e$ بالمتر، فيكون $P$ بالنيوتن. $K_p$ اسمه **الكسب التناسبي** (proportional gain): كم نيوتنًا يضيف لكل متر من الخطأ.`,
            tx`فإشارة التحكم كلها $u = u_0 + K_p e$، و$u_0 = mg$ دفع التحويم الذي يحمل الوزن.`,
          ],
        },
        beats: [
          targetExplore,
          matchLoop,
          info({
            say: tx`هذه هي الحلقة المغلقة (closed loop). كل $0.01\,\mathrm{s}$ يفعل المتحكم أربعة أشياء بالترتيب: يقرأ $y_m$، ويحسب $e = r - y_m$، ويحسب $u = u_0 + K_p e$، ويرسل $u$ إلى المحرك. ثم يتحرك العوسق فتتغير القراءة، وتعود الحلقة.`,
            body: () => [
              h('p', {}, tx`$$r \;\longrightarrow\; e = r - y_m \;\longrightarrow\; u = u_0 + K_p e \;\longrightarrow\; \text{المحرك} \;\longrightarrow\; y \;\longrightarrow\; y_m$$`),
              h('p', {}, tx`لو حسب المتحكم الدفع من خطة مسبقة ولم ينظر إلى القياس لكانت الحلقة **مفتوحة** (open loop): لا ترى الهبّات ولا خطأ دفع التحويم. الحلقة المغلقة ترى أثر كل ذلك في $y_m$ فتصححه.`),
            ],
          }),
          fly({
            say: tx`الآن يطير الطيار الآلي. له مقبض واحد: الكسب التناسبي $K_p$، نيوتنات من الدفع لكل متر من الفجوة. طِر صعودًا هادئًا ($K_p \le 2$) وصعودًا أقوى ($K_p \ge 4$)، بأي ترتيب شئت.`,
            objective: tx`طِر مرة بـ $K_p \le 2\,\mathrm{N/m}$ ومرة بـ $K_p \ge 4\,\mathrm{N/m}$.`,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 1.5 }, target: { r0: 2 }, duration: 6 }), scene: scene(), params: [{ id: 'Kp', min: 0.5, max: 8 }], panels: ['height', 'terms', 'thrust'] }),
            check: (run, ctx) => {
              const gentle = ctx.runs.find((r) => r.cfg.ctrl.Kp <= 2), strong = ctx.runs.find((r) => r.cfg.ctrl.Kp >= 4);
              if (gentle && strong) { ctx.store.gentle = gentle; ctx.store.strong = strong; return { ok: true, msg: 'طِرتَ الصعودين. قارن بينهما أدناه.' }; }
              return { ok: false, msg: gentle ? tx`طِر الآن صعودًا أقوى: $K_p \ge 4$.` : tx`طِر الآن صعودًا هادئًا: $K_p \le 2$.` };
            },
            coach: () => ({ r1: 2 }), deliver: false,
            onRun: (ctx, run, res, api, fb) => { if (res.ok) { api.fv.session.setGhost(ctx.store.gentle === run ? ctx.store.strong : ctx.store.gentle); fb.append(compareTable(ctx.store.gentle, ctx.store.strong, { labelA: `الهادئ Kp ${ctx.store.gentle.cfg.ctrl.Kp}`, labelB: `القوي Kp ${ctx.store.strong.cfg.ctrl.Kp}` })); } },
          }),
          choice({
            question: (ctx) => tx`أي الصعودين دخل شريط الضوء (في حدود $10\,\mathrm{cm}$) أولًا: $K_p = ${ctx.store.gentle.cfg.ctrl.Kp}$ أم $K_p = ${ctx.store.strong.cfg.ctrl.Kp}$؟`,
            options: (ctx) => [{ id: 'gentle', text: tx`الهادئ ($K_p = ${ctx.store.gentle.cfg.ctrl.Kp}$)` }, { id: 'strong', text: tx`القوي ($K_p = ${ctx.store.strong.cfg.ctrl.Kp}$)` }],
            answer: (ctx) => { const tg = M.crossing(ctx.store.gentle.log, 1.9)?.t ?? Infinity, ts = M.crossing(ctx.store.strong.log, 1.9)?.t ?? Infinity; return ts < tg ? 'strong' : 'gentle'; },
            feedback: (ctx, id, ans) => { const tg = M.crossing(ctx.store.gentle.log, 1.9)?.t, ts = M.crossing(ctx.store.strong.log, 1.9)?.t; const pg = M.peak(ctx.store.gentle.log).y, ps = M.peak(ctx.store.strong.log).y; return `دخل الهادئ الشريط ${tg ? 'عند ' + tg.toFixed(2) + ' s' : 'قطّ لم يدخله'}، والقوي ${ts ? 'عند ' + ts.toFixed(2) + ' s' : 'قطّ لم يدخله'}. القمتان: ${pg.toFixed(2)} m و${ps.toFixed(2)} m. ${ans === 'strong' ? 'الدفع الأكبر يصل أبكر، ويحمل معه سرعة أكبر إلى الضوء.' : ''}`; },
            record: 'explanation',
          }),
        ],
      },
      {
        id: 'c1-gust', title: 'الهبّة الأولى',
        explain: {
          show: (c, s) => tx`الهبّة **اضطراب** (disturbance): تدفع العوسق دون استئذان المتحكم. الحِمل الآن ${sgnN(s.load, 1)} N، و$P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`,
          derive: [
            tx`هبّة هابطة تُنزل $y$، فيكبر $e = r - y_m$ موجبًا، فيصير $P = K_p e$ موجبًا: دفع إلى أعلى.`,
            'الهبّة الصاعدة تفعل العكس. والمتحكم لا يرى الهبّة نفسها، وإنما يرى أثرها في القياس. لهذا تصحح التغذية الراجعة اضطرابات لم يتوقعها أحد.',
          ],
        },
        beats: [
          predict({
            id: 'gust-sign',
            say: tx`يمسك العوسق الضوء بالتناسبي وحده ($K_p = 4$). عند $1.5\,\mathrm{s}$ تضربه هبّة هابطة. تنبّأ أولًا، ثم أقلِع.`,
            askBefore: true,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, init: { y: 2 }, duration: 5, disturbances: [{ type: 'gust', t: 1.5, dur: 0.4, F: 6 }] }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: tx`بعد أن تضربه الهبّة الهابطة مباشرةً، في أي اتجاه يدفع $P$؟`,
            options: [{ id: 'up', text: tx`إلى أعلى ($P$ موجب)` }, { id: 'down', text: tx`إلى أسفل ($P$ سالب)` }, { id: 'zero', text: tx`يبقى $P$ صفرًا` }],
            outcome: (run) => { const w = run.log.filter((p) => p.t > 1.5 && p.t < 2.2); const m = w.reduce((a, p) => (Math.abs(p.P) > Math.abs(a) ? p.P : a), 0); return m > 0.05 ? 'up' : m < -0.05 ? 'down' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.t > 1.5 && p.t < 2.2); const lo = Math.min(...w.map((p) => p.y)); const pMax = Math.max(...w.map((p) => p.P)); return tx`أنزلت الهبّة العوسق إلى ${lo.toFixed(2)} m، فصار الخطأ موجبًا وارتفع $P$ إلى $${pMax.toFixed(2)}\,\mathrm{N}$: دفع إلى أعلى. الاضطراب ← القياس ← الخطأ ← إشارة التحكم.`; },
          }),
          predict({
            id: 'updraft-transfer', record: 'transfer',
            say: (ctx) => tx`حالة جديدة: تيار صاعد قوته ${ctx.vars.up.toFixed(1)} N يرفع العوسق عند $1.2\,\mathrm{s}$، و$K_p = ${ctx.vars.kp}$.`,
            askBefore: true,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: ctx.vars.kp }, target: { r0: 2 }, init: { y: 2 }, duration: 4, disturbances: [{ type: 'gust', t: 1.2, dur: 0.5, F: -ctx.vars.up }] }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: tx`في أثناء التيار الصاعد، في أي اتجاه يدفع $P$؟`,
            options: [{ id: 'up', text: 'إلى أعلى (موجب)' }, { id: 'down', text: 'إلى أسفل (سالب)' }, { id: 'zero', text: 'صفر' }],
            outcome: (run) => { const w = run.log.filter((p) => p.t > 1.2 && p.t < 1.9); const m = w.reduce((a, p) => (Math.abs(p.P) > Math.abs(a) ? p.P : a), 0); return m > 0.05 ? 'up' : m < -0.05 ? 'down' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.t > 1.2 && p.t < 1.9); return tx`ارتفع العوسق إلى ${Math.max(...w.map((p) => p.y)).toFixed(2)} m، فصار الخطأ سالبًا ونزل $P$ إلى $${Math.min(...w.map((p) => p.P)).toFixed(2)}\,\mathrm{N}$: دفع دون دفع التحويم ليهبط ثانيةً.`; },
          }),
        ],
        vars: (rng) => ({ up: 3 + rng.next() * 3, kp: [3, 4, 5, 6][rng.int(0, 3)] }),
      },
    ],
  },

  {
    id: 'ch2', num: 2, title: 'البوابة الضيقة', place: 'بوابة الحجر الرملي', skill: 'زمن الصعود والتجاوز وزمن الاستقرار والتذبذب الدائم، ومتى يضر الكسب التناسبي الكبير.',
    missions: [
      {
        id: 'c2-next', title: 'ماذا يحدث بعد ذلك؟',
        explain: {
          show: (c, s) => tx`الفجوة ${sgnN(s.e)} m والسرعة ${sgnN(s.v)} m/s. $P = ${(s.P).toFixed(2)}\,\mathrm{N}$ يكاد يكون كل الدفع الإضافي، وما يُبقي العوسق صاعدًا هو **القصور الذاتي**: الجسم المتحرك يظل متحركًا حتى تُبطئه قوة.`,
          derive: [
            tx`**المعادلة مع التناسبي وحده.** ضع $F = mg + K_p(r - y)$ في قانون نيوتن (ونهمل تأخر المحرك الآن): $$m\ddot y + b\dot y + K_p\,y = K_p\,r.$$ هذه **معادلة تفاضلية** (differential equation): تربط الدالة $y(t)$ بمشتقاتها. وهي معادلة كتلة معلّقة بنابض: $K_p$ صلابة النابض، و$b$ المخمِّد.`,
            tx`**كيف نحلها؟** نقيس الانحراف $x = y - r$ فتصير $m\ddot x + b\dot x + K_p x = 0$. جرّب $x = e^{\lambda t}$: كل مشتقة تضرب في $\lambda$، فتصير المعادلة $$m\lambda^2 + b\lambda + K_p = 0.$$ معادلة تربيعية عادية جذراها $\lambda = \frac{-b \pm \sqrt{b^2 - 4mK_p}}{2m}$.`,
            tx`إذا كان $b^2 \ge 4mK_p$ فالجذران حقيقيان سالبان: الانحراف يضمحل دون أن يعبر الهدف. وإذا كان $b^2 < 4mK_p$ فتحت الجذر عدد سالب، فالجذران **مركّبان** (complex)، والحل يتذبذب حول الهدف وهو يضمحل. (العدد المركّب والدالة $e^{i\omega t}$ في التمهيد الرياضي، باب «الأعداد المركّبة».)`,
            tx`**نسبة التخميد** (damping ratio) تقيس موقعنا من هذا الحد: $$\zeta = \frac{b}{2\sqrt{mK_p}}.$$ $\zeta \ge 1$: لا تجاوز. $\zeta < 1$: تجاوز، وكلما صغرت $\zeta$ كبر التجاوز. مع $K_p = 4$: $\zeta = \frac{1.2}{2\sqrt{4}} = 0.30$، أي أقل كثيرًا من 1، فيتجاوز.`,
            tx`وتأخر المحرك يزيد الأمر سوءًا: يظل الدفع يدفع نحو $\tau$ ثانية بعد أن تنغلق الفجوة.`,
          ],
          deriveCase: { question: tx`مع $m = 1\,\mathrm{kg}$ و$b = 1.2\,\mathrm{N\,s/m}$، أي $K_p$ يجعل $\zeta = 0.5$ في النموذج الخالي من التأخر؟`, value: () => (1.2 / (2 * 0.5)) ** 2, tol: { rel: 0.05 }, unit: 'N/m', hints: () => [tx`$\zeta = \frac{b}{2\sqrt{mK_p}}$، فإن $\sqrt{K_p} = \frac{b}{2\zeta\sqrt m}$.`], solution: () => tx`$\sqrt{K_p} = \frac{1.2}{2 \times 0.5} = 1.2$، فإن $K_p = 1.44\,\mathrm{N/m}$.` },
        },
        beats: [
          predict({
            id: 'crossing',
            say: tx`صعود نشيط: $K_p = 4$. تتجمد الطيرة لحظة يبلغ العوسق الضوء أول مرة.`,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 6 }), scene: scene(), panels: ['height', 'terms', 'thrust'], showMeasured: false }),
            freeze: (log) => log.length > 2 && log.at(-1).y >= 2 && log.at(-2).y < 2,
            question: (ctx, s) => `الفجوة ${sgnN(s?.e ?? 0, 3)} m، أي صفر تقريبًا. ماذا يحدث بعد ذلك؟`,
            options: [{ id: 'stop', text: 'يقف العوسق في الضوء' }, { id: 'rise', text: 'يظل العوسق صاعدًا' }, { id: 'fall', text: 'يسقط العوسق راجعًا' }],
            outcome: (run, ctx, s) => { const after = run.log.filter((p) => p.t > s.t && p.t < s.t + 1); const mx = Math.max(...after.map((p) => p.y)); return mx > 2.05 ? 'rise' : Math.min(...after.map((p) => p.y)) < 1.95 ? 'fall' : 'stop'; },
            reveal: (ctx, run, picked, truth, s) => `عند ${s.t.toFixed(2)} s كانت الفجوة ${sgnN(s.e, 3)} m، والعوسق يصعد بسرعة ${sgnN(s.v)} m/s. بلغت قمته ${M.peak(run.log).y.toFixed(2)} m.`,
            point: {
              say: 'أشر إلى الشيء الذي يفسر استمرار صعوده.',
              ids: ['gap', 'speed', 'gauge', 'keeper'],
              answer: (ctx, s) => (Math.abs(s.v) > 0.5 && Math.abs(s.e) < 0.1 ? 'speed' : 'gap'),
              explain: (ctx, s, id) => (id === 'speed' ? `سهم السرعة: ${sgnN(s.v)} m/s إلى أعلى والفجوة صفر. القصور الذاتي، لا الدفع، هو ما يحمله إلى ما بعد الضوء.` : id === 'gap' ? 'الفجوة هنا صفر تقريبًا، فلا تقدر أن تدفع العوسق إلى أعلى.' : id === 'gauge' ? `الدفع ${fmtN(s.F, 1)} N، قريب من دفع التحويم (${fmtN(9.81, 1)} N). ليس هو ما يُبقيه صاعدًا.` : 'صاحب القنديل يتفرج لا غير.'),
            },
          }),
        ],
      },
      {
        id: 'c2-peak', title: 'قِس القمة الأولى',
        explain: {
          show: (c, s) => tx`زمن الصعود والتجاوز وزمن الاستقرار كلها تُقرأ من منحنى الارتفاع الحقيقي. المؤشر عند ${fmtN(s.t)} s: الارتفاع ${fmtN(s.y, 3)} m.`,
          derive: [
            tx`هذه مقاييس **استجابة الخطوة** (step response): يقفز المرجع فجأة من $0$ إلى $2\,\mathrm{m}$، ونرى كيف يلحقه المخرج.`,
            tx`**زمن الصعود** (rise time) من 10 % إلى 90 %: الزمن بين بلوغ 10 % من الخطوة و90 % منها (من $0.2\,\mathrm{m}$ إلى $1.8\,\mathrm{m}$ هنا).`,
            tx`**التجاوز** (overshoot): $$M_p = \frac{y_{\max} - r}{\Delta r}\times 100\,\%$$ حيث $y_{\max}$ القمة و$\Delta r$ مقدار الخطوة.`,
            tx`**زمن الاستقرار** (settling time) بنطاق $\pm 10\,\mathrm{cm}$ ونافذة مراقبة $1\,\mathrm{s}$: آخر دخول إلى النطاق، بشرط أن يبقى فيه ثانية على الأقل قبل نهاية الطيرة. وإلا: «لم يستقر».`,
            tx`**التذبذب الدائم**: قمم لا تصغر. نقيسه بـ**نسبة الاضمحلال** (decay ratio): القمة الثانية فوق الهدف مقسومة على الأولى، فإن بلغت $0.9$ أو زادت عددناه دائمًا.`,
          ],
        },
        beats: [
          bridge({
            title: 'الميل هو السرعة',
            say: tx`جسر سريع: على منحنى الارتفاع مقابل الزمن، الميل هو المشتقة $\dot y = \frac{dy}{dt}$، أي السرعة. كلما اشتد الانحدار زادت السرعة.`,
            min: -3, max: 3, step: 0.1, value: 1.5, sliderLabel: 'السرعة (m/s)',
            draw: (g, W, H, v) => { g.strokeStyle = '#ffd27a'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 10, H / 2); g.stroke(); g.setLineDash([]); g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 10, H / 2 - v * 25); g.stroke(); g.fillStyle = '#fff4e0'; g.font = FONT; g.fillText(`يرتفع ${v.toFixed(1)} m في كل ثانية`, W - 24, 18); g.fillText('الزمن ←', W - 60, H - 8); },
            check: { question: tx`على المنحنى، ينتقل العوسق من $0.5\,\mathrm{m}$ عند $1.0\,\mathrm{s}$ إلى $1.7\,\mathrm{m}$ عند $1.4\,\mathrm{s}$. ما متوسط سرعته؟`, value: () => 1.2 / 0.4, tol: { abs: 0.05 }, unit: 'm/s', hints: () => [tx`السرعة المتوسطة $= \frac{\Delta y}{\Delta t}$.`], solution: () => tx`$\frac{1.7 - 0.5}{1.4 - 1.0} = 3.0\,\mathrm{m/s}$.` },
          }),
          fly({
            say: tx`غيِّر $K_p$ وحده. يجب أن يبلغ العوسق الضوء (في حدود $10\,\mathrm{cm}$) قبل المهلة: $2\,\mathrm{s}$.`,
            objective: 'ابلغ شريط الضوء قبل 2.0 s، ثم نقيس القمة.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 1 }, target: { r0: 2 }, duration: 8 }), scene: scene({ deadline: 2 }), params: [{ id: 'Kp', min: 0.5, max: 14 }] }),
            check: (run) => { const c = M.crossing(run.log, 1.9); return c && c.t <= 2 ? { ok: true, msg: `بلغ الشريط عند ${c.t.toFixed(2)} s.` } : { ok: false, msg: c ? `بلغ الشريط عند ${c.t.toFixed(2)} s، أي بعد المهلة.` : 'لم يبلغ الشريط قطّ.', holdOk: false }; },
            coach: () => ({ r1: 2, deadline: 2 }), record: 'control',
          }),
          numeric({
            say: 'اقرأ طيرتك الأخيرة: كم تجاوزت القمة الأولى الهدف؟',
            question: (ctx) => tx`تجاوز طيرتك الأخيرة ($K_p = ${ctx.lastRun.cfg.ctrl.Kp}$)، نسبةً مئوية من خطوة $2\,\mathrm{m}$:`,
            value: (ctx) => M.overshoot(ctx.lastRun.log, 0, 2), tol: { abs: 2 }, unit: '%', digits: 1,
            tolText: 'المسموح ±2 نقطة مئوية. استعمل مؤشر الراسم لتجد القمة.',
            hints: (ctx) => [`ابحث عن أعلى نقطة في منحنى الارتفاع الحقيقي. القمة = ${M.peak(ctx.lastRun.log).y.toFixed(3)} m.`, tx`التجاوز $= \frac{y_{\max} - 2}{2} \times 100$.`],
            solution: (ctx, v) => tx`$\frac{${M.peak(ctx.lastRun.log).y.toFixed(3)} - 2}{2} \times 100 = ${v.toFixed(1)}\,\%$.`,
          }),
          segment({
            say: 'زمن الصعود قطعة من المنحنى، لا لحظة.',
            question: tx`حدِّد صعود طيرتك الأخيرة من 10 % إلى 90 % (من $0.2\,\mathrm{m}$ إلى $1.8\,\mathrm{m}$).`,
            truth: (run) => { const r = M.riseTime(run.log, 0, 2); return [r.t10, r.t90]; },
            okText: (ctx, tt) => `الصعود من ${tt[0][0].toFixed(2)} s إلى ${tt[0][1].toFixed(2)} s: ${(tt[0][1] - tt[0][0]).toFixed(2)} s.`,
            hints: () => ['ابدأ حيث يعبر الارتفاع الحقيقي 0.2 m، وانتهِ حيث يعبر 1.8 m.'],
          }),
        ],
      },
      {
        id: 'c2-hurts', title: 'حين يضر الكسب الكبير',
        explain: {
          show: (c, s) => tx`$K_p$ أكبر يعني دفعًا أكبر للفجوة ذاتها، وسرعة أكبر حين تنغلق الفجوة. هنا $P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`,
          derive: [
            tx`في النموذج الخالي من التأخر $\zeta = \frac{b}{2\sqrt{mK_p}}$ تصغر كلما كبر $K_p$: تخميد أقل، فتجاوز أكبر، فاستقرار أبطأ.`,
            tx`ومع تأخر المحرك $0.08\,\mathrm{s}$ تفقد الحلقة استقرارها كليًّا عند $K_p = 16.44\,\mathrm{N/m}$: تأخر المحرك يضيف جذرًا ثالثًا إلى المعادلة، فيصير أحد الجذور ذا جزء حقيقي موجب. (باب النماذج يشتق هذا الرقم، وكذلك التمهيد الرياضي، باب «الأقطاب والاستقرار».)`,
          ],
        },
        beats: [
          fly({
            say: tx`$K_p = 4$ يستقر في هذا الوادي. ابحث عن $K_p$ أكبر يجعل الأمر أسوأ: يستقر أبطأ أو لا يستقر قطّ (نطاق $\pm 10\,\mathrm{cm}$، نافذة $1\,\mathrm{s}$، طيرة $8\,\mathrm{s}$).`,
            objective: tx`ابحث عن $K_p > 4$ يستقر بعد $K_p = 4$ (أو لا يستقر).`,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 }), scene: scene(), params: [{ id: 'Kp', min: 0.5, max: 16 }] }),
            check: (run) => {
              const ref = M.settling(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 2, 0.1, { window: 1 });
              const st = M.settling(run.log, 2, 0.1, { window: 1 });
              const worse = run.cfg.ctrl.Kp > 4 && (!st.settled || st.t > ref.t + 0.05);
              return worse ? { ok: true, msg: tx`$K_p = ${run.cfg.ctrl.Kp}$: ${st.settled ? `استقر عند ${st.t.toFixed(2)} s` : 'لم يستقر قطّ'}، مقابل ${ref.t.toFixed(2)} s لـ $K_p = 4$.` } : { ok: false, msg: run.cfg.ctrl.Kp <= 4 ? tx`جرّب $K_p$ أكبر من 4.` : tx`$K_p = ${run.cfg.ctrl.Kp}$ استقر عند ${st.t?.toFixed(2)} s، وليس أسوأ من $K_p = 4$ (${ref.t.toFixed(2)} s).` };
            },
            coach: () => ({ r1: 2 }), record: 'control', compare: { r1: 2 },
          }),
          choice({
            question: 'لماذا أفسد الدفعُ الأكبر الوصولَ هنا؟',
            options: [{ id: 'momentum', text: 'الدفع الأكبر يبني سرعة أكبر قبل أن تنغلق الفجوة، والمحرك المتأخر يظل يدفع بعد انغلاقها' }, { id: 'friction', text: tx`$K_p$ الكبير يزيد الاحتكاك فيبطئ الطائرة` }, { id: 'target', text: tx`الهدف يتحرك إذا كبر $K_p$` }, { id: 'sensor', text: tx`الحساس يزداد ضجيجًا مع $K_p$ الكبير` }],
            answer: 'momentum',
            feedback: (ctx, id) => (id === 'momentum' ? `نعم. عبرت طيرتك الأخيرة 2 m بسرعة ${sgnN(M.crossing(ctx.lastRun.log, 2)?.v ?? 0)} m/s. في حلقة تناسبية خالصة لا يزيل هذه السرعة إلا الاحتكاك.` : 'انظر إلى سهم السرعة حين تبلغ الفجوة صفرًا، وإلى منحنى الدفع الواصل بعدها مباشرةً.'),
          }),
          predict({
            id: 'heavy-transfer', record: 'transfer', askBefore: true,
            say: (ctx) => tx`ساعٍ جديد: عوسق أثقل (${ctx.vars.m.toFixed(2)} kg، ودفع تحويمه مضبوط على وزنه). $K_p = 4$ نفسه، والوادي نفسه.`,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4 }, params: { m: ctx.vars.m }, target: { r0: 2 }, duration: 8 }), scene: scene() }),
            question: tx`مقارنةً بالطائرة ذات $1\,\mathrm{kg}$ عند $K_p = 4$، هل يتجاوز الثقيل أكثر أم أقل؟`,
            options: [{ id: 'more', text: 'تجاوز أكبر' }, { id: 'less', text: 'تجاوز أصغر' }, { id: 'same', text: 'التجاوز ذاته' }],
            outcome: (run) => { const a = M.overshoot(run.log, 0, 2), b = M.overshoot(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 0, 2); return Math.abs(a - b) < 1 ? 'same' : a > b ? 'more' : 'less'; },
            reveal: (ctx, run) => { const a = M.overshoot(run.log, 0, 2), b = M.overshoot(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 0, 2); return tx`الثقيل: ${a.toFixed(0)} % · ذو الكيلوغرام: ${b.toFixed(0)} %. الدفع ذاته يُسرِّع الكتلة الأكبر أبطأ، والاحتكاك $b\dot y$ يخمِّد الجسم الأثقل أقل نسبيًّا: $\zeta = \frac{b}{2\sqrt{mK_p}}$ تصغر كلما كبرت $m$.`; },
          }),
        ],
        vars: (rng) => ({ m: 1.4 + rng.next() * 0.5 }),
      },
    ],
  },

  {
    id: 'ch3', num: 3, title: 'الكابح المفقود', place: 'القوس الأول', skill: 'إشارة الحد التفاضلي في الصعود والهبوط، والمقايضة بين السرعة والتخميد.',
    missions: [
      {
        id: 'c3-two', title: 'طائرتان على ارتفاع واحد',
        explain: {
          show: (c, s) => tx`الحد **التفاضلي** (derivative, D) لا ينظر إلا إلى السرعة: $D = -K_d\,\hat v$. هنا $\hat v = ${(s.vhat).toFixed(2)}\,\mathrm{m/s}$، فإن $D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`,
          derive: [
            tx`$P$ يرى الموضع، و$D$ يرى السرعة. طائرتان على الارتفاع نفسه لهما $P$ واحد، فإن تحركتا في اتجاهين متعاكسين كان لهما $D$ متعاكسان.`,
            tx`**التفاضل على القياس**: $$D = -K_d\,\frac{dy_m}{dt}.$$ السرعة $\frac{dy_m}{dt}$ مشتقة القياس، و$K_d$ هو **الكسب التفاضلي** بوحدة $\mathrm{N\,s/m}$. صعود: $\dot y_m > 0$ فإن $D < 0$ (دفع أقل). سقوط: $\dot y_m < 0$ فإن $D > 0$ (دفع أكثر).`,
            tx`لماذا القياس لا الخطأ؟ لأن $\dot e = \dot r - \dot y_m$، والمرجع إذا قفز كانت مشتقته هائلة فيركل المحرك ركلة. وما دام المرجع ثابتًا فالصيغتان متساويتان: $-K_d\dot y_m = K_d\dot e$.`,
            tx`المتحكم لا يملك المشتقة الحقيقية، فيقدّرها من عيّنتين: $\hat v[k] \approx \frac{y_m[k] - y_m[k-1]}{h}$، ثم يمرّرها على مرشِّح يليّن الضجيج (الثابت الزمني $T_f$). لهذا نكتب $\hat v$ بقبعة: إنها **تقدير** السرعة.`,
          ],
          numbersCase: { question: tx`الارتفاع نفسه، غير أنّ العوسق يسقط بسرعة $\hat v = -1.5\,\mathrm{m/s}$، و$K_d = 2\,\mathrm{N\,s/m}$. ما $D$؟`, value: () => 3, tol: { abs: 0.05 }, unit: 'N', hints: () => [tx`$D = -K_d \times \hat v$.`], solution: () => tx`$D = -2 \times (-1.5) = +3.0\,\mathrm{N}$: يدفع إلى أعلى معاكسًا السقوط.` },
        },
        beats: [
          predict({
            id: 'd-up', askBefore: true,
            say: tx`فُتح الحد التفاضلي. العوسق «أ» على $1.5\,\mathrm{m}$ يصعد بسرعة $+2\,\mathrm{m/s}$. $K_p = 4$، $K_d = 2$.`,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.02 }, target: { r0: 2 }, init: { y: 1.5, v: 2, Fmatch: true }, duration: 2 }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: tx`في العيّنات الأولى، ماذا يفعل $D$؟`,
            options: [{ id: 'down', text: tx`$D$ سالب: يُنقص الدفع` }, { id: 'up', text: tx`$D$ موجب: يزيد الدفع` }, { id: 'zero', text: tx`$D$ صفر: الفجوة صغيرة` }],
            outcome: (run) => { const s = run.log.find((p) => p.t >= 0.1); return s.D < -0.05 ? 'down' : s.D > 0.05 ? 'up' : 'zero'; },
            reveal: (ctx, run) => { const s = run.log.find((p) => p.t >= 0.1); return tx`عند ${s.t.toFixed(2)} s: $\hat v = ${s.vhat.toFixed(2)}\,\mathrm{m/s}$، فإن $D = -2 \times ${s.vhat.toFixed(2)} = ${s.D.toFixed(2)}\,\mathrm{N}$. ما زال $P = ${s.P.toFixed(2)}\,\mathrm{N}$ يدفع إلى أعلى، و$D$ يشد في الاتجاه المعاكس.`; },
          }),
          predict({
            id: 'd-down', askBefore: true, record: 'transfer',
            say: tx`العوسق «ب»: على $1.5\,\mathrm{m}$ نفسها وبالكسوب نفسها، غير أنه يسقط بسرعة $-2\,\mathrm{m/s}$.`,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.02 }, target: { r0: 2 }, init: { y: 1.5, v: -2, Fmatch: true }, duration: 2 }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: tx`في العيّنات الأولى، ماذا يفعل $D$ الآن؟`,
            options: [{ id: 'down', text: 'سالب: يُنقص الدفع' }, { id: 'up', text: 'موجب: يزيد الدفع' }, { id: 'zero', text: 'صفر' }],
            outcome: (run) => { const s = run.log.find((p) => p.t >= 0.1); return s.D < -0.05 ? 'down' : s.D > 0.05 ? 'up' : 'zero'; },
            reveal: (ctx, run) => { const s = run.log.find((p) => p.t >= 0.1); return tx`الارتفاع نفسه و$P$ نفسه، و$D$ معاكس: $${s.D.toFixed(2)}\,\mathrm{N}$. $D$ يعاكس الحركة المقيسة في الاتجاهين.`; },
          }),
        ],
      },
      {
        id: 'c3-arch', title: 'القوس الأول',
        outro: 'عبر تحت القوس دون خدش. والقرية خلفه توقد نوافذها.',
        explain: {
          show: (c, s) => tx`$K_p$ مثبّت على $4\,\mathrm{N/m}$، والكابح هو الشيء الوحيد الذي يتغير. عند المؤشر: $\hat v = ${(s.vhat).toFixed(2)}\,\mathrm{m/s}$، و$D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`,
          derive: [
            tx`أضف $D$ إلى النموذج الخالي من التأخر: $$m\ddot y + (b + K_d)\,\dot y + K_p\,y = K_p\,r.$$ الكابح يُضاف إلى احتكاك الهواء: كأن الهواء صار أثقل.`,
            tx`فتصير نسبة التخميد $$\zeta = \frac{b + K_d}{2\sqrt{mK_p}}.$$ مع $K_p = 4$: $K_d = 2$ يعطي $\zeta = \frac{3.2}{4} = 0.80$.`,
            tx`أعد تأخر المحرك ومرشِّح التفاضل ($0.04\,\mathrm{s}$) واحدًا بعد الآخر: يجعلان الحلقة الحقيقية أقل تخميدًا قليلًا مما تتنبأ به الصيغة. والراسم يُظهر بكم.`,
          ],
          deriveCase: { question: tx`مع $K_p = 4\,\mathrm{N/m}$ و$m = 1\,\mathrm{kg}$ و$b = 1.2\,\mathrm{N\,s/m}$، أي $K_d$ يعطي $\zeta = 1$ (التخميد الحرج) في النموذج الخالي من التأخر؟`, value: () => 2 * 1 * 2 - 1.2, tol: { abs: 0.05 }, unit: 'N·s/m', hints: () => [tx`$\zeta = \frac{b + K_d}{2\sqrt{mK_p}} = 1$، فإن $b + K_d = 2\sqrt{mK_p}$.`], solution: () => tx`$2\sqrt 4 = 4$، فإن $K_d = 4 - 1.2 = 2.8\,\mathrm{N\,s/m}$.` },
        },
        beats: [
          fly({
            say: tx`اصعد إلى $2\,\mathrm{m}$. ابقَ تحت $2.20\,\mathrm{m}$. أمسك الضوء في حدود $10\,\mathrm{cm}$ ثانية كاملة قبل $3\,\mathrm{s}$. $K_p$ مثبّت على 4، والتكامل معطّل. ابحث عن قيمتين مختلفتين للكابح تنجحان كلتاهما.`,
            objective: 'عقد القوس: القمة < 2.20 m · إمساك ±10 cm ثانية قبل 3 s · كابحان ناجحان.',
            setup: () => ({
              cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: 2 }, duration: 5 }),
              scene: scene({ arches: [{ t0: 0.6, t1: 5, y: ARCH1.ceiling, label: 'القوس 2.20 m' }], deadline: 3 }),
              params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 0, max: 4, step: 0.25, strict: true }],
            }),
            check: (run) => archCheck(run),
            distinct: { keys: ['Kd'], n: 2, prompt: 'ضبط واحد ناجح. ابحث عن قيمة أخرى للكابح تنجح أيضًا.' },
            coach: () => ({ r1: 2, ceiling: { y: 2.2, t0: 0.6 }, deadline: 3 }), record: 'control', compare: { r1: 2 },
            onPass: (ctx, run, distinct) => { ctx.store.archTunes = distinct.map((p) => p.run); },
          }),
          choice({
            say: 'ضبطان ينجحان. والطرد التالي قارورة هشّة: كلما اشتد كبح العوسق عند الوصول اهتز الزجاج أكثر.',
            question: 'أي ضبطيك الناجحين ترسل به القارورة الهشّة؟',
            options: (ctx) => ctx.store.archTunes.map((r) => ({ id: String(r.cfg.ctrl.Kd), text: tx`$K_d = ${r.cfg.ctrl.Kd}$: أشد كبح ${Math.abs(M.minIn(r.log, 'a').v).toFixed(2)} m/s²، ويبدأ الإمساك عند ${archCheck(r).hold.start.toFixed(2)} s` })),
            answer: (ctx) => String(ctx.store.archTunes.reduce((a, r) => (Math.abs(M.minIn(r.log, 'a').v) < Math.abs(M.minIn(a.log, 'a').v) ? r : a)).cfg.ctrl.Kd),
            feedback: (ctx, id, ans) => (id === ans ? tx`أصبت: $K_d = ${ans}$ يكبح ألطف كبح. وثمنه إمساك متأخر: التخميد يقايض السرعة بالنعومة.` : tx`$K_d = ${ans}$ هو الألطف كبحًا. الكابح الأكبر يعطي وصولًا أنعم، ويُدفع ثمنه من الزمن.`),
          }),
        ],
      },
      {
        id: 'c3-ghost', title: 'الصعود نفسه بتغيير واحد',
        explain: {
          show: () => tx`الطيف الباهت هو الطيرة السابقة. لم يتغير إلا $K_d$، فكل فرق بين المنحنيين سببه الكابح.`,
          derive: [
            tx`$D = -K_d\,\hat v$ مساهمة واحدة في الأمر. وقوة المحرك تتوقف أيضًا على $P$ و$I$ والحدود وتأخر المحرك: $$u = \operatorname{sat}\big(u_0 + P + I + D\big).$$ و$\operatorname{sat}$ (التشبع) تقصّ الأمر بين أدنى دفع وأقصاه.`,
            tx`مثال: $\hat v = 2.6\,\mathrm{m/s}$ و$K_d = 2\,\mathrm{N\,s/m}$، فإن $D = -5.2\,\mathrm{N}$، يُنقص الدفع المطلوب إلى أعلى.`,
          ],
        },
        beats: [
          fly({
            say: tx`طِر بـ $K_p = 4$ بلا كابح. ثم طِر ثانيةً ولا تغيّر إلا الكابح. تبقى الطيرة الأولى طيفًا لتقارن.`,
            objective: tx`طِر بـ $K_d = 0$، ثم الصعود نفسه بـ $K_d$ آخر.`,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: 2 }, duration: 5 }), scene: scene({ arches: [{ t0: 0.6, t1: 5, y: 2.2 }], deadline: 3 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 0, max: 4, step: 0.25, strict: true }], ghost: true }),
            check: (run, ctx) => { const z = ctx.runs.find((r) => r.cfg.ctrl.Kd === 0), d = ctx.runs.find((r) => r.cfg.ctrl.Kd > 0 && r.cfg.ctrl.Kp === 4); if (z && d) { ctx.store.zero = z; ctx.store.brake = d; return { ok: true, msg: 'طيرتان وتغيير واحد.' }; } return { ok: false, msg: z ? tx`غيّر $K_d$ وحده وطِر ثانيةً.` : tx`طِر أولًا بـ $K_d = 0$.` }; },
            compare: { r1: 2 }, deliver: false,
          }),
          numeric({
            say: 'احسب عيّنة واحدة بيدك. افتح «اشرح لي هذه الطيرة ← بالأرقام» إن أردت أن تتحقق من الطريقة على عيّنة أخرى.',
            prepare: (ctx, api) => { const r = ctx.store.brake; ctx.store.s = r.log.find((p) => p.t >= 0.8); api.fv.session.scrub?.(ctx.store.s.k); },
            question: (ctx) => tx`في طيرتك بـ $K_d = ${ctx.store.brake.cfg.ctrl.Kd}$، عند $t = ${ctx.store.s.t.toFixed(2)}\,\mathrm{s}$ كانت السرعة المرشَّحة $\hat v = ${ctx.store.s.vhat.toFixed(3)}\,\mathrm{m/s}$. ما مساهمة $D$؟`,
            value: (ctx) => ctx.store.s.D, tol: { abs: 0.02 }, unit: 'N', digits: 3,
            hints: () => [tx`$D = -K_d\,\hat v$ (التفاضل على القياس).`],
            solution: (ctx, v) => tx`$-${ctx.store.brake.cfg.ctrl.Kd} \times ${ctx.store.s.vhat.toFixed(3)} = ${v.toFixed(3)}\,\mathrm{N}$. يُنقص الدفع المطلوب، والقوة الواصلة تتوقف أيضًا على $P$ والحد وتأخر المحرك.`,
          }),
          choice({
            question: tx`كابح $K_d = 3$ يعبر القوس بسهولة، ويفوته موعد $3\,\mathrm{s}$. لماذا؟`,
            options: [{ id: 'oppose', text: tx`$D$ يعاكس كل حركة، ومنها الصعود الذي تحتاجه، فيتأخر الوصول` }, { id: 'weak', text: tx`$D$ يُضعف الدفع عند الهدف` }, { id: 'noise', text: tx`$D$ يضيف ضجيجًا إلى الحساس` }, { id: 'limit', text: 'المحرك يتشبع' }],
            answer: 'oppose',
            feedback: (ctx, id) => (id === 'oppose' ? tx`أصبت. التخميد ليس مجانًا: كل $\mathrm{N\,s/m}$ من الكابح يقاوم السرعة النافعة أيضًا.` : tx`طِر بـ $K_d = 3$ وانظر إلى $D$ في أول الصعود: يطرح من الدفع طوال الطريق إلى أعلى.`),
          }),
        ],
      },
      {
        id: 'c3-descent', title: 'الهبوط',
        explain: {
          show: (c, s) => tx`في النزول $\hat v < 0$، فإن $D = -K_d\hat v > 0$: الكابح يزيد الدفع. الآن $D = ${(s.D).toFixed(2)}\,\mathrm{N}$.`,
          derive: ['الكابح متناظر: يعاكس الحركة المقيسة في الاتجاهين.', 'الهبوط إلى هدف أدنى هو مسألة الصعود ذاتها، ولا يتغير إلا الإشارات.'],
        },
        beats: [
          predict({
            id: 'descent-sign', askBefore: true,
            say: (ctx) => tx`نقل إلى حالة جديدة: سلِّم إلى نافذة أدنى على ${ctx.vars.r.toFixed(2)} m، بدءًا من $2\,\mathrm{m}$. $K_p = 4$، $K_d = 2$.`,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: ctx.vars.r }, init: { y: 2 }, duration: 5 }), scene: scene({ band: { half: 0.1 } }), panels: ['height', 'terms', 'thrust'] }),
            question: tx`في أثناء الهبوط، ما إشارة $D$؟`,
            options: [{ id: 'pos', text: 'موجبة (تزيد الدفع)' }, { id: 'neg', text: 'سالبة (تُنقص الدفع)' }, { id: 'zero', text: 'صفر' }],
            outcome: (run) => { const w = run.log.filter((p) => p.v < -0.3); const m = w.reduce((a, p) => a + p.D, 0) / Math.max(1, w.length); return m > 0.05 ? 'pos' : m < -0.05 ? 'neg' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.v < -0.3); return tx`ما دام يسقط أسرع من $0.3\,\mathrm{m/s}$ كان متوسط $D$ هو $${(w.reduce((a, p) => a + p.D, 0) / w.length).toFixed(2)}\,\mathrm{N}$. كان $P$ سالبًا (العوسق أعلى من الهدف)، و$D$ موجبًا (يكبح السقوط).`; },
          }),
          fly({
            record: 'transfer',
            say: (ctx) => tx`أنزل القارورة الآن في نافذة ${ctx.vars.r.toFixed(2)} m: أمسك في حدود $10\,\mathrm{cm}$ ثانية قبل $3\,\mathrm{s}$، دون أن تنزل تحت الحافة على ${(ctx.vars.r - 0.2).toFixed(2)} m. $K_p$ و$K_d$ لك.`,
            objective: (ctx) => `أمسك ${ctx.vars.r.toFixed(2)} ± 0.10 m ثانية قبل 3 s، وابقَ فوق ${(ctx.vars.r - 0.2).toFixed(2)} m.`,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: ctx.vars.r }, init: { y: 2 }, duration: 5 }), scene: scene({ floors: [{ t0: 0.6, t1: 5, y: ctx.vars.r - 0.2 }], deadline: 3 }), params: [{ id: 'Kp', min: 1, max: 10 }, { id: 'Kd', min: 0, max: 5, step: 0.25 }] }),
            check: (run, ctx) => { const lo = M.trough(run.log, { t0: 0.6 }).y; const hd = M.hold(run.log, ctx.vars.r, 0.1, 1, 3); const ok = lo > ctx.vars.r - 0.2 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? `أدنى نقطة ${lo.toFixed(2)} m، وبدأ الإمساك عند ${hd.start.toFixed(2)} s.` : lo <= ctx.vars.r - 0.2 ? `نزل إلى ${lo.toFixed(2)} m، أي تحت الحافة.` : 'لا إمساك ثانيةً كاملة قبل المهلة.', marks: hd.ok ? [{ t: hd.start, label: 'إمساك', kind: 'hold' }] : [] }; },
            coach: (ctx) => ({ r1: ctx.vars.r, r0: 2, deadline: 3 }),
          }),
        ],
        vars: (rng) => ({ r: 0.7 + rng.next() * 0.4 }),
      },
    ],
  },

  {
    id: 'ch4', num: 4, title: 'الطرد الثقيل', place: 'خانق الريح الهابطة', skill: 'الخطأ الدائم للتناسبي وحده، والحد التكاملي، والفجوة الباقية، ومتى يضر التكامل الكبير.',
    missions: [
      {
        id: 'c4-short', title: 'يستقر قبل الهدف',
        explain: {
          show: (c, s) => tx`والفجوة ثابتة، $P = K_p e = ${(s.P).toFixed(2)}\,\mathrm{N}$ هو الدفع الإضافي الوحيد في وجه الريح الهابطة ($${(s.load).toFixed(2)}\,\mathrm{N}$).`,
          derive: [
            tx`**الحالة المستقرة** (steady state): حين يسكن كل شيء لا تتغير الأشياء، فكل مشتقة صفر: $\dot y = \ddot y = 0$، والمحرك قد لحق الأمر ($F = u$). ضع ذلك في قانون نيوتن مع حِمل هابط $L$: $$0 = u_0 + K_p e - mg - L.$$`,
            tx`ودفع التحويم $u_0 = mg$، فيبقى $K_p e = L$، أي $$e_{\infty} = \frac{L}{K_p}.$$ هذا هو **الخطأ الدائم** (steady-state error, offset) للمتحكم التناسبي وحده.`,
            tx`هذا الخطأ يتوقف على المنظومة (أضُبط دفع التحويم صحيحًا؟) وعلى الحِمل وعلى $K_p$، وليس قاعدة عامة. ولو كان دفع التحويم خاطئًا لزاد عليه.`,
            tx`يصغر الخطأ كلما كبر $K_p$، ولا يبلغ الصفر قطّ: $P$ لا يدفع إلا إذا وُجدت فجوة.`,
          ],
        },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          fly({
            say: tx`ريح هابطة ثابتة تملأ هذا الخانق، وقوتها مجهولة. $K_p = 4$، $K_d = 2$. طِر وانظر أين يستقر العوسق.`,
            objective: 'طِر مرة واقرأ موضع استقراره.',
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene(), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }] }),
            check: () => ({ ok: true, msg: 'تمّت الطيرة. انظر إلى ثوانيها الأخيرة.' }), deliver: false,
          }),
          numeric({
            say: (ctx) => `استقر قبل الهدف بـ ${M.finalError(ctx.lastRun.log, 2).toFixed(2)} m. استعمل هذه الفجوة لتقدّر الريح الخفية.`,
            question: 'قدِّر قوة الريح الهابطة من الفجوة الباقية.',
            value: (ctx) => ctx.vars.L, tol: { rel: 0.08 }, unit: 'N',
            tolText: 'المسموح ±8 %. دفع التحويم يحمل وزن العوسق نفسه.',
            hints: (ctx) => [tx`في السكون، الدفع الإضافي الوحيد $P = K_p \times e$.`, tx`$e \approx ${M.finalError(ctx.lastRun.log, 2).toFixed(3)}\,\mathrm{m}$، و$K_p = 4\,\mathrm{N/m}$.`],
            solution: (ctx) => tx`$L \approx K_p\,e = 4 \times ${M.finalError(ctx.lastRun.log, 2).toFixed(3)} \approx ${(4 * M.finalError(ctx.lastRun.log, 2)).toFixed(2)}\,\mathrm{N}$ (القيمة الحقيقية ${ctx.vars.L} N).`,
          }),
          choice({
            question: 'لو صارت الفجوة صفرًا، فما الذي يظل يدفع في وجه الريح؟',
            options: [{ id: 'p', text: 'P' }, { id: 'd', text: 'D' }, { id: 'none', text: tx`لا شيء بعد: $P$ و$D$ كلاهما صفر إذا انعدمت الفجوة وسكنت الحركة` }],
            answer: 'none',
            feedback: (ctx, id) => (id === 'none' ? tx`بالضبط. نحتاج حدًّا يبقى غير صفري والفجوة صفر. ذلك هو الحد **التكاملي** (I).` : id === 'p' ? tx`$P = K_p \times 0 = 0$.` : tx`$D$ لا يستجيب إلا للحركة، وفي السكون $D = 0$.`),
          }),
        ],
      },
      {
        id: 'c4-memory', title: 'الذاكرة: الحد التكاملي (I)',
        explain: {
          show: (c, s) => tx`$I$ يراكم الفجوة عبر الزمن، وهو الآن $${(s.I).toFixed(2)}\,\mathrm{N}$. المساحة المظللة على الراسم هي الفجوة الموقَّعة التي جمعها.`,
          derive: [
            tx`**الحد التكاملي**: $$I(t) = K_i \int_0^t e(\tau)\,d\tau.$$ التكامل هو المساحة الموقَّعة تحت منحنى الخطأ: فوق الهدف تُطرح، وتحته تُجمع. $K_i$ هو **الكسب التكاملي** بوحدة $\mathrm{N/(m\,s)}$.`,
            tx`والحاسوب لا يحسب التكامل إلا مستطيلات: كل عيّنة يضيف مستطيلًا عرضه $h$ وارتفاعه $e[k]$: $$I[k+1] = I[k] + h\,K_i\,e[k].$$ هذا مجموع ريمان الذي عرّفت به التكامل، بخطوة $h = 0.01\,\mathrm{s}$.`,
            tx`$I$ مخزّن بالنيوتن، فيقدر أن يبقى على أي قوة يحتاجها والخطأ صفر. **ولماذا يزيل الخطأ الدائم؟** في الحالة المستقرة يسكن $I$، فمشتقته صفر: $\dot I = K_i\,e = 0$، فإن $e = 0$ لا محالة. ومن قانون نيوتن: $u_0 + I - mg - L = 0$، فإن $I = L$.`,
            'وهذا يشترط حلقة مستقرة، وتوازنًا ممكنًا (أن يقدر المحرك على $mg + L$).',
          ],
          numbersCase: { question: tx`$e = 0.30\,\mathrm{m}$، $K_i = 1.5\,\mathrm{N/(m\,s)}$، $h = 0.01\,\mathrm{s}$، $I[k] = 0.80\,\mathrm{N}$. ما $I[k+1]$؟`, value: () => 0.8 + 0.01 * 1.5 * 0.3, tol: { abs: 0.0005 }, unit: 'N', digits: 4, hints: () => [tx`$I[k+1] = I[k] + h\,K_i\,e[k]$.`], solution: () => tx`$0.80 + 0.01 \times 1.5 \times 0.30 = 0.8045\,\mathrm{N}$.` },
        },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          bridge({
            title: 'المساحة تحت المنحنى',
            say: tx`جسر: الحد التكاملي يجمع الفجوة عبر الزمن، أي المساحة بين الضوء والمنحنى: $\int e\,dt$. فجوة صغيرة زمنًا طويلًا تتراكم كما تتراكم فجوة كبيرة زمنًا قصيرًا.`,
            min: 0.05, max: 1, step: 0.05, value: 0.4, sliderLabel: 'الفجوة (m)',
            draw: (g, W, H, v) => { const T = 3; g.fillStyle = 'rgba(232,121,208,0.35)'; g.fillRect(20, H / 2 - v * 60, (W - 40), v * 60); g.strokeStyle = '#ffd27a'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(20, H / 2 - v * 60); g.lineTo(W - 20, H / 2 - v * 60); g.stroke(); g.setLineDash([]); g.strokeStyle = '#fff4e0'; g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 20, H / 2); g.stroke(); g.fillStyle = '#fff4e0'; g.font = FONT; g.fillText(`area = ${v.toFixed(2)} m × ${T} s = ${(v * T).toFixed(2)} m·s`, 24, H - 12); },
            check: { question: tx`فجوة $0.2\,\mathrm{m}$ تدوم $2.5\,\mathrm{s}$ و$K_i = 2\,\mathrm{N/(m\,s)}$. كم يزيد $I$؟`, value: () => 0.2 * 2.5 * 2, tol: { abs: 0.01 }, unit: 'N', hints: () => [tx`$\Delta I = K_i \int e\,dt = K_i \times e \times \Delta t$ لأن الفجوة ثابتة.`], solution: () => tx`$2 \times 0.2 \times 2.5 = 1.0\,\mathrm{N}$.` },
          }),
          fly({
            say: tx`فُتح الحد التكاملي. الريح الخفية نفسها. أبقِ $K_p = 4$ و$K_d = 2$، واختر $K_i$ يجعل العوسق يمسك الضوء.`,
            objective: 'أمسك 2 ± 0.05 m من 6 s إلى 10 s · ابقَ تحت القوس على 2.40 m.',
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 0 }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene({ band: { half: 0.05 }, arches: [{ t0: 0.6, t1: 10, y: 2.4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 8, step: 0.25 }], areaShade: true }),
            check: (run) => { const pk = M.peak(run.log).y; const tail = run.log.filter((p) => p.t >= 6); const ok = pk < 2.4 && tail.every((p) => Math.abs(p.y - 2) <= 0.05); return { ok, msg: ok ? tx`أمسك في حدود $5\,\mathrm{cm}$ من $6\,\mathrm{s}$. انتهى $I$ عند $${run.log.at(-1).I.toFixed(2)}\,\mathrm{N}$.` : pk >= 2.4 ? `القمة ${pk.toFixed(2)} m اصطدمت بالقوس.` : `الخطأ في النافذة الأخيرة ${M.finalError(run.log, 4).toFixed(3)} m.` }; },
            coach: () => ({ r1: 2, band: 0.05, ceiling: { y: 2.4, t0: 0.6 } }), record: 'control',
          }),
          numeric({
            question: tx`ما مساهمة $I$ في نهاية طيرتك؟`,
            value: (ctx) => ctx.lastRun.log.at(-1).I, tol: { abs: 0.06 }, unit: 'N',
            hints: () => [tx`اسحب المؤشر إلى النهاية واقرأ عمود $I$، أو قراءة الراسم.`],
            solution: (ctx, v) => tx`$I = ${v.toFixed(2)}\,\mathrm{N}$.`,
            after: (ctx) => tx`كانت الريح الخفية ${ctx.vars.L} N. والفجوة صفر، $I$ يقدّم القوة التي احتاج $P$ إلى فجوة ليقدّمها.`,
          }),
        ],
      },
      {
        id: 'c4-stops', title: 'حين تسكن الريح',
        explain: {
          show: (c, s) => tx`الدفع المخزون $I = ${(s.I).toFixed(2)}\,\mathrm{N}$، والحِمل ${fmtN(s.load, 2)} N.`,
          derive: [
            tx`إذا زال الحِمل ظل $I$ ممسكًا بـ $L$ نيوتنًا. هذه القوة غير المتوازنة ترفع العوسق فوق الهدف، حتى يفرّغ الخطأ السالب $I$ إلى الصفر.`,
            tx`**كم مساحة التجاوز؟** $I$ لا يتغير إلا بالتكامل: $\Delta I = K_i\int e\,dt$. وعليه أن ينزل من $L$ إلى $0$، أي $\Delta I = -L$، فإن $$\int e\,dt = -\frac{L}{K_i}.$$ المساحة فوق الضوء يحددها الحِمل و$K_i$ وحدهما.`,
          ],
        },
        beats: [
          predict({
            id: 'wind-stops', askBefore: true,
            say: tx`يمسك العوسق $2\,\mathrm{m}$ في وجه ريح هابطة $2\,\mathrm{N}$، بـ $K_p = 4$ و$K_i = 1$ و$K_d = 2$. عند $8\,\mathrm{s}$ تسكن الريح.`,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 1 }, target: { r0: 2 }, duration: 16, init: { y: 2, I: 2, F: 11.81 }, disturbances: [{ type: 'load', F: 2, t1: 8 }] }), scene: scene({ band: { half: 0.05 } }), areaShade: true }),
            question: 'ماذا يفعل الدفع المخزون بعد أن تسكن الريح؟',
            options: [{ id: 'hold', text: 'لا شيء: يبقى العوسق على الضوء' }, { id: 'rise', text: 'يصعد العوسق فوق الضوء، ثم ينجرف عائدًا' }, { id: 'drop', text: 'يهبط العوسق تحت الضوء' }],
            outcome: (run) => { const pk = M.peak(run.log, { t0: 8 }).y; const lo = M.trough(run.log, { t0: 8 }).y; return pk > 2.05 ? 'rise' : lo < 1.95 ? 'drop' : 'hold'; },
            reveal: (ctx, run) => { const pk = M.peak(run.log, { t0: 8 }); const s8 = M.at(run.log, 8); return tx`عند $8\,\mathrm{s}$ كان $I = ${s8.I.toFixed(2)}\,\mathrm{N}$. ولم يبقَ شيء يدفع في وجهه، فرفع العوسق إلى ${pk.y.toFixed(2)} m عند ${pk.t.toFixed(2)} s، وفي النهاية فرغ $I$ إلى $${run.log.at(-1).I.toFixed(2)}\,\mathrm{N}$.`; },
          }),
        ],
      },
      {
        id: 'c4-toomuch', title: 'ذاكرة زائدة',
        explain: {
          show: (c, s) => tx`$I = ${(s.I).toFixed(2)}\,\mathrm{N}$. $K_i$ الكبير يخزّن الدفع أسرع مما تقدر الحلقة على استعماله.`,
          derive: [
            tx`**المعادلة مع PID كاملًا** (بلا تأخر محرك): $m\ddot y + (b + K_d)\dot y + K_p y + K_i\!\int y\,dt = \ldots$ اشتقّها مرة لتزيل التكامل، ثم جرّب $e^{\lambda t}$ كما في «البوابة الضيقة»: $$m\lambda^3 + (b + K_d)\lambda^2 + K_p\lambda + K_i = 0.$$`,
            tx`لمعادلة الدرجة الثالثة $a_3\lambda^3 + a_2\lambda^2 + a_1\lambda + a_0 = 0$ ذات المعاملات الموجبة، تكون الجذور كلها ذات جزء حقيقي سالب (أي الحلقة مستقرة) إذا كان $a_2 a_1 > a_3 a_0$، ولا تستقر إن لم يتحقق (شرط روث–هورفيتز، ويأتي برهانه في باب النماذج). هنا: $$K_i < \frac{(b + K_d)\,K_p}{m} = \frac{3.2 \times 4}{1} = 12.8\,\mathrm{N/(m\,s)}.$$`,
            tx`تأخر المحرك ($0.08\,\mathrm{s}$) ومرشِّح التفاضل يُنزلان هذا الحد في الحلقة الحقيقية إلى نحو $11.1$. وقبل بلوغه بكثير تصغر نسبة التخميد فيكبر التجاوز ويطول التذبذب.`,
          ],
        },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          fly({
            say: tx`ابحث عن $K_i$ يجعل طيرة الريح ذاتها أسوأ: يصطدم بالقوس على $2.40\,\mathrm{m}$ أو يظل يتذبذب.`,
            objective: tx`ابحث عن $K_i$ يصطدم بالقوس أو يترك تذبذبًا دائمًا.`,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 1 }, target: { r0: 2 }, duration: 12, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene({ band: { half: 0.05 }, arches: [{ t0: 0.6, t1: 12, y: 2.4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 20, step: 0.5 }] }),
            check: (run) => { const pk = M.peak(run.log).y; const osc = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); const ok = pk >= 2.4 || osc.sustained; return { ok, msg: ok ? (pk >= 2.4 ? tx`$K_i = ${run.cfg.ctrl.Ki}$: القمة ${pk.toFixed(2)} m اصطدمت بالقوس.` : tx`$K_i = ${run.cfg.ctrl.Ki}$: ما زال يتذبذب (الدور ${osc.period.toFixed(2)} s).`) : tx`$K_i = ${run.cfg.ctrl.Ki}$ ما زال منضبطًا (القمة ${pk.toFixed(2)} m).` }; },
            coach: () => ({ r1: 2, band: 0.05 }), deliver: false, compare: { r1: 2, band: 0.05 },
          }),
          choice({
            question: tx`لماذا يُفسد $K_i$ الزائد الطيرة؟`,
            options: [{ id: 'late', text: tx`$I$ يستجيب للماضي المتراكم، فيظل يدفع بعد انغلاق الفجوة فيتجاوز` }, { id: 'noise', text: tx`$I$ يضخّم ضجيج الحساس` }, { id: 'weight', text: tx`$I$ يزيد وزن الطائرة` }],
            answer: 'late',
            feedback: (ctx, id) => (id === 'late' ? tx`نعم: الذاكرة بطيئة النسيان. $K_i$ الكبير يملؤها سريعًا، وتفريغها يحتاج خطأً معاكس الإشارة: أي تجاوزًا.` : tx`انظر إلى منحنى $I$: يظل يكبر والعوسق قد تخطى الضوء.`),
          }),
        ],
      },
      {
        id: 'c4-payload', title: 'طرد أثقل',
        explain: {
          show: (c, s) => tx`وزن الطرد حِمل لا يعرفه دفع التحويم. الآن $P = ${(s.P).toFixed(2)}\,\mathrm{N}$.`,
          derive: [tx`طرد كتلته $m_p$ يضيف وزنًا $m_p g$. فهو حِمل $L = m_p g$، ومع التناسبي وحده تستقر الفجوة على $$e_{\infty} = \frac{m_p\,g}{K_p}.$$ (والكتلة الزائدة تبطئ الاستجابة أيضًا.)`],
        },
        vars: (rng) => ({ mp: Math.round((0.15 + rng.next() * 0.2) * 100) / 100, kp: [3, 4, 5, 6][rng.int(0, 3)] }),
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => tx`نقل إلى حالة جديدة: لا ريح هذه المرة، بل طرد ${ctx.vars.mp.toFixed(2)} kg. تناسبي وحده $K_p = ${ctx.vars.kp}\,\mathrm{N/m}$، و$K_d = 2$. تنبّأ قبل أن تطير.`,
            question: 'كم تحت الضوء يستقر العوسق؟',
            value: (ctx) => (ctx.vars.mp * 9.81) / ctx.vars.kp, tol: { rel: 0.1 }, unit: 'm', digits: 3,
            hints: (ctx) => [tx`وزن الطرد $m_p\,g$ نيوتنًا.`, tx`في السكون يجب أن يحمله $K_p\,e$: $e = \frac{${ctx.vars.mp} \times 9.81}{${ctx.vars.kp}}$.`],
            solution: (ctx, v) => tx`$\frac{${ctx.vars.mp} \times 9.81}{${ctx.vars.kp}} = ${v.toFixed(3)}\,\mathrm{m}$.`,
          }),
          fly({
            say: 'طِر الآن وقارن تنبؤك بالطيرة.',
            objective: 'طِر بالطرد وقارن بتنبؤك.',
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: ctx.vars.kp, Kd: 2 }, params: { payload: ctx.vars.mp }, target: { r0: 2 }, duration: 10 }), scene: scene(), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }] }),
            check: (run, ctx) => ({ ok: true, msg: `استقر قبل الهدف بـ ${M.finalError(run.log, 2).toFixed(3)} m، وتنبّأتَ بـ ${(ctx.vars.mp * 9.81 / ctx.vars.kp).toFixed(3)} m.` }),
            deliver: false,
          }),
        ],
      },
    ],
  },
];
