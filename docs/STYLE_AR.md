# دليل الكتابة العربية في «ساعي الوادي»

This guide governs every Arabic string in the game. The Arabic style rules are those of the
`arabiya-engine` skill (`.claude/skills/arabiya-engine/SKILL.md`): read it before writing, and run its
mandatory checklist (قام بـ، تم + مصدر، بشكل، من خلال، هناك، يمكن، لكن، عندما، فقط بعد الفعل، بعض،
أحد بمعنى one of، وفقًا لـ، الكاف الدخيلة، شخص، الآخرين، نفس الـ، سوف لن …) over every sentence.

## 1. Who the learner is

- Knows only basic calculus: what a derivative is ($\frac{dy}{dt}$ as a rate of change, slope of a
  curve) and what an integral is (accumulated area). Nothing else is assumed: not differential
  equations, not Laplace, not complex numbers, not Bode, not control vocabulary.
- Every new idea is introduced **from the flight first, then the words, then the equation**.
- Every term is defined at its first appearance in a chapter, with the English term in parentheses
  once, e.g. «التغذية الراجعة (feedback)». After that, Arabic only.
- Every equation is explained in words: what each symbol is, its unit, and why the equation says what
  it says. No "it can be shown that". If a step needs a tool the learner lacks, either teach the tool
  in one or two sentences from derivatives/integrals, or link to the primer (`#primer/<topic>`).
- Goal: a professional. Use the real terms the profession uses (Åström & Hägglund vocabulary), not
  only nicknames. Metaphors are welcome as explanations, never as replacements for the term.

## 2. Technical conventions in strings

- Math is LaTeX inside `$…$` (inline) or `$$…$$` (display). The UI typesets it with KaTeX
  automatically (`h()` and `setRich()` in `src/ui/dom.js`). **Never write math as plain text**
  (no `m·y″ = F − m·g`, no `e^(−t/T)`, no `Kp·e`): write `$m\ddot y = F - mg - b\dot y$`.
- In JS source, backslashes must be doubled in normal strings (`'$\\frac{a}{b}$'`) or use
  `String.raw\`…\``. Template literals also need `\\`.
- `**…**` is bold. `\n` is a line break.
- Numbers: Western digits (0–9), decimal point `.`. Use `fmt()/sgn()` from `src/ui/dom.js` or
  `fmtN()/sgnN()` from `content/common.js` for computed numbers: they insert a left-to-right mark so a
  sign stays attached to its number in Arabic text. Inside `$…$` use plain numbers (`toFixed`).
- Units: Latin SI symbols (m, s, N, kg, m/s, N/m, °C, W, %). Inside math: `\,\mathrm{m/s}`.
- Quotes: «…». Arabic comma «،» and question mark «؟».
- Arrows in RTL: "continue/next" is `←`, "back" is `→`.
- Canvas labels: short Arabic text is fine; the canvas picks the text direction per label.
- Names: the drone is **العوسق**; the guide is **صاحب القنديل**; the canyon is **الوادي**; the game is
  **ساعي الوادي**. Lantern = قنديل، vial = قارورة، arch = قوس، light band = شريط الضوء.

## 3. Glossary (use these terms exactly)

| English | العربية | symbol |
|---|---|---|
| control / controller | التحكم / المتحكِّم | |
| feedback (negative) | التغذية الراجعة (السالبة) | |
| open loop / closed loop | الحلقة المفتوحة / الحلقة المغلقة | |
| process, plant | العملية، المنظومة المحكومة | $G$ |
| setpoint, reference | المرجع (القيمة المطلوبة) | $r$, $y_{sp}$ |
| process variable, output | المخرج، متغير العملية | $y$ |
| measurement | القياس | $y_m$ |
| control error | الخطأ | $e = r - y$ |
| control signal, manipulated variable | إشارة التحكم | $u$ |
| actuator | المشغِّل | |
| load disturbance | اضطراب الحِمل | $l$, $L$ |
| measurement noise | ضجيج القياس | $n$ |
| proportional / integral / derivative | التناسبي / التكاملي / التفاضلي | P, I, D |
| gain | الكسب | $K$ |
| proportional, integral, derivative gain | الكسب التناسبي/التكاملي/التفاضلي | $K_p, K_i, K_d$ |
| integral time / derivative time | زمن التكامل / زمن التفاضل | $T_i, T_d$ |
| offset, steady-state error | الخطأ الدائم (في الحالة المستقرة) | |
| step response | استجابة الخطوة | |
| rise time / settling time / overshoot | زمن الصعود / زمن الاستقرار / التجاوز | |
| decay ratio | نسبة الاضمحلال | |
| damping | التخميد | $\zeta$ |
| static gain | الكسب الساكن | $K$ |
| time constant | الثابت الزمني | $T$ |
| dead time | الزمن الميت | $L$ |
| first-order system | منظومة من الرتبة الأولى | |
| differential equation | معادلة تفاضلية | |
| saturation | التشبع | |
| integrator windup / anti-windup | تراكم التكامل / الحماية من تراكم التكامل | |
| back-calculation / tracking | الحساب الراجع / التتبع | $T_t$ |
| conditional integration | التكامل المشروط | |
| derivative filter | مرشّح التفاضل | $T_f$, $N$ |
| setpoint weighting | وزن المرجع | $b$, $c$ |
| derivative kick | ركلة التفاضل | |
| sampling, sampling period | أخذ العيّنات، دور العيّنة | $h$ |
| aliasing | التشوّه بالتداخل (aliasing) | |
| bumpless transfer | النقل بلا صدمة | |
| transfer function | دالة التحويل | $G(s)$ |
| Laplace transform | تحويل لابلاس | |
| pole / zero | قطب / صفر | |
| stable / unstable | مستقر / غير مستقر | |
| frequency response | الاستجابة الترددية | $G(i\omega)$ |
| Bode plot / Nyquist curve | مخطط بودي / منحنى نايكويست | |
| ultimate gain / period | الكسب الحرج / الدور الحرج | $K_u, T_u$ |
| gain margin / phase margin | هامش الكسب / هامش الطور | $A_m, \varphi_m$ |
| sensitivity function | دالة الحساسية | $S$ |
| maximum sensitivity | الحساسية القصوى | $M_s$ |
| integrated absolute error | تكامل الخطأ المطلق | IAE |
| relay feedback | التغذية الراجعة بالمرحِّل | |
| auto-tuning | الضبط الآلي | |
| normalized dead time / gain ratio | الزمن الميت المعياري / نسبة الكسب | $\tau$, $\kappa$ |
| method of moments / area method | طريقة العزوم / طريقة المساحات | $T_{ar}$ |
| cascade control | التحكم المتتالي | |
| feedforward | التغذية الأمامية | $u_{ff}$ |
| gain scheduling | جدولة الكسب | |
| selector / override control | التحكم بالانتقاء / التحكم بالتجاوز | |
| split-range control | التحكم بتقسيم المدى | |
| ratio control | التحكم بالنسبة | |
| relative gain array | مصفوفة الكسب النسبي | RGA, $\lambda$ |
| decoupling | فكّ الترابط | |

## 4. Tone

- The guide (صاحب القنديل) speaks briefly and directly, in the imperative: «اضغط»، «طِر»، «قارِن».
- Feedback is honest: say what went wrong with the measured number, then what to look at. No
  flattery, no "great job!".
- Prefer verbs to nominal phrases (أُصلح العطل، لا: تم إصلاح العطل).
