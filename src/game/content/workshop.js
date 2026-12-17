// The Workshop: PID built from blocks before it is named, in the style of puzzle games where the
// player assembles the machine. Each level gives a few blocks, test cases and a contract; the design
// is flown on every case. Few words: the flight and the case list carry the lesson.
//   W1 Hands    fly by hand, then watch the same hand inputs fail with one gust (why feedback)
//   W2 Wires    build the error e = r − y; discover the hover bias w
//   W3 Brake    build a speedometer from "previous value" (unlocks slope = D); brake for an arch
//   W4 Memory   a parcel leaves a steady offset; build a running sum (unlocks memory = I)

import { h, fmt } from '../../ui/dom.js';
import { fly, choice, numeric, continueBtn } from '../../ui/beats.js';
import { build, contract } from '../../ui/build.js';
import { drone, scene, M, flyNow } from './common.js';
import { L } from '../../i18n.js';

const tx = String.raw;
const pad = (o = {}) => scene({ ground: 0, padY: 0, yMin: -0.3, yMax: 3.2, ...o });
const base = (o = {}) => () => drone({ duration: 8, init: { y: 0 }, target: { r0: 2 }, params: { ground: 0 }, ...o });
const up = { label: L('صعود 0 ← 2 m', 'climb 0 → 2 m') };
const down = { label: L('نزول 2.5 ← 1 m', 'descend 2.5 → 1 m'), patch: (c) => ({ ...c, init: { y: 2.5 }, target: { r0: 1 } }) };
const parcel = (kg, label, extra = {}) => ({ label, patch: (c) => ({ ...c, params: { ...c.params, payload: kg }, ...extra }) });

// The brake design the player ends W3 with; W4 starts from it.
const E = { id: 'a', op: 'sub', in: ['r', 'y'], locked: true };
const PD = [E, { id: 'b', op: 'gain', in: ['a'], k: 6, keep: true }, { id: 'd', op: 'slope', in: ['y'], keep: true }, { id: 'f', op: 'gain', in: ['d'], k: -3, keep: true }, { id: 'c', op: 'add', in: ['w', 'b', 'f'], keep: true }];

// ---- W1: the same hands, one gust -----------------------------------------------------------------
const HAND_CFG = drone({ ctrl: { mode: 'manual' }, target: { r0: 2 }, duration: 20, init: { y: 0.8 }, params: { ground: 0 } });
const HAND_SCENE = scene({ band: { half: 0.15 }, ground: 0, padY: 0, yMin: -1.1 });
const replay = {
  kind: 'replay',
  enter(api) {
    const { fv, ctx } = api;
    api.keeper(L('يداك نفسهما، بالتوقيت نفسه. الجديد هبّة واحدة فقط.', 'The same hands, the same timing. Only one gust is new.'), 'point');
    api.objective(L('شاهِد.', 'Watch.'));
    // Fallback inputs if the hand flight was skipped: hold "up" 0.48 s, then let go (lands in the light).
    const events = ctx.store.hand ?? [{ type: 'manual', delta: 3, k: 0 }, { type: 'manual', delta: 0, k: 48 }];
    const cfg = { ...HAND_CFG, duration: 8, disturbances: [{ type: 'gust', t: 0.2, dur: 0.6, F: 3 }] };
    fv.setup({ cfg, scene: HAND_SCENE, panels: ['height', 'thrust'], ghost: true, scopeOpen: false });
    fv.session.load(cfg, { events, keepGhost: true });
    // Ghost: the same inputs without the gust, so the gap is the gust's doing alone.
    const calm = { ...cfg, disturbances: [] };
    const g = flyNow(calm, events.map((e) => ({ ...e })));
    fv.session.ghost = { cfg: calm, log: g.log, fine: g.fine, marks: g.marks, events };
    const fb = h('div.feedback', { role: 'status' });
    api.ui(h('div.beat-replay', {}, fb));
    const off = fv.on('done', (run) => {
      const y = run.log.at(-1).y;
      fb.replaceChildren(h('p.bad', {}, L(`انتهى عند ${fmt(y, 2)} m، والضوء عند 2 m. اليدان لم تريا الهبّة.`, `Ended at ${fmt(y, 2)} m; the light is at 2 m. The hands never saw the gust.`)), continueBtn(api));
    });
    api.cleanup(off);
    setTimeout(() => fv.launch(), 400);
  },
};

const W1 = {
  id: 'w1', title: L('بيدك', 'By hand'), place: L('الورشة', 'The workshop'), skill: L('لماذا يحتاج المتحكم أن يرى الارتفاع.', 'Why a controller has to see the height.'),
  missions: [{
    id: 'w1-hand', title: L('يدان بلا عينين', 'Hands without eyes'),
    outro: L('عرفتَ ما ينقص: عينٌ تقيس، ويدٌ تصحّح. ابنِها الآن.', 'You know what is missing: an eye that measures and a hand that corrects. Now build it.'),
    beats: [
      fly({
        say: L('ارفع الطائرة إلى الضوء.', 'Lift the drone into the light.'),
        objective: L('▲ ▼ (أو ↑ ↓). ثانية كاملة في الضوء.', '▲ ▼ (or ↑ ↓). One full second in the light.'),
        setup: () => ({ cfg: HAND_CFG, scene: HAND_SCENE, manual: true, manualStep: 3, panels: ['height', 'thrust'], showGap: false, ghost: true, stopWhen: (log) => M.hold(log, 2, 0.15, 1).ok, scopeOpen: false, autoOpenScope: false }),
        check: (run) => { const hd = M.hold(run.log, 2, 0.15, 1); return hd.ok ? { ok: true, msg: L('في الضوء.', 'In the light.') } : { ok: false, msg: L('ليس بعد.', 'Not yet.') }; },
        onPass: (ctx, run) => { ctx.store.hand = run.events.map(({ type, delta, k }) => ({ type, delta, k })); },
        record: 'control',
      }),
      replay,
      choice({
        question: L('ما الذي كان سينقذ الشحنة؟', 'What would have saved the delivery?'),
        options: [
          { id: 'eyes', text: L('يدٌ ترى الارتفاع وتصحّح', 'A hand that sees the height and corrects') },
          { id: 'strong', text: L('محرك أقوى', 'A stronger motor') },
          { id: 'early', text: L('إفلات أبكر', 'Letting go earlier') },
        ],
        answer: 'eyes',
        feedback: (c, id) => (id === 'eyes' ? L('هذه **التغذية الراجعة**: قِس، قارِن بالهدف، صحِّح. ستبنيها الآن قطعةً قطعة.', 'That is **feedback**: measure, compare with the target, correct. You will build it now, block by block.') : L('خطة ثابتة تفشل مع أي شيء لم تتوقعه.', 'A fixed plan fails on anything it did not expect.')),
        record: 'explanation',
      }),
    ],
  }],
};

// ---- W2: wires ----------------------------------------------------------------------------------
const W2 = {
  id: 'w2', title: L('الأسلاك', 'Wires'), place: L('الورشة', 'The workshop'), skill: L('الخطأ e = r − y، ودفع التحويم.', 'The error e = r − y, and hover thrust.'),
  missions: [
    {
      id: 'w2-error', title: L('العين', 'The eye'),
      beats: [build({
        id: 'w2-error',
        say: L('السلك a يطرح الارتفاع من نفسه، فلا يرى شيئًا. صِله صحيحًا.', 'Wire a subtracts the height from itself, so it sees nothing. Wire it right.'),
        objective: L('اختر مدخلَي a، ثم أقلِع.', 'Pick the two inputs of a, then launch.'),
        base: base(), scene: pad(),
        rows: [{ id: 'a', op: 'sub', in: ['y', 'y'], keep: true }, { id: 'b', op: 'gain', in: ['a'], k: 2, locked: true }, { id: 'c', op: 'add', in: ['w', 'b'], locked: true }],
        out: 'c', outLocked: true, palette: [],
        cases: [up, down], pass: contract({ band: 0.1, hold: 1, deadline: 8 }),
        solution: { rows: [{ id: 'a', op: 'sub', in: ['r', 'y'] }, { id: 'b', op: 'gain', in: ['a'], k: 2 }, { id: 'c', op: 'add', in: ['w', 'b'] }], out: 'c' },
      })],
    },
    {
      id: 'w2-bias', title: L('الثقل', 'Weight'),
      beats: [build({
        id: 'w2-bias',
        say: L('العين تعمل الآن، والطائرة لا تقلع.', 'The eye works now, and the drone will not lift off.'),
        objective: L('اجعلها تثبت في الحالتين.', 'Make it hold in both cases.'),
        base: base(), scene: pad(),
        rows: [E, { id: 'b', op: 'gain', in: ['a'], k: 2, keep: true }],
        out: 'b', palette: ['add'],
        cases: [up, down], pass: contract({ band: 0.1, hold: 1, deadline: 8 }),
        solution: { rows: [{ id: 'a', op: 'sub', in: ['r', 'y'] }, { id: 'b', op: 'gain', in: ['a'], k: 2 }, { id: 'c', op: 'add', in: ['w', 'b'] }], out: 'c' },
        par: 2,
      })],
      outro: L(tx`$u = w + k\,e$: دفع التحويم يحمل الوزن، و$k\,e$ يصحّح. هذا **المتحكم التناسبي** (P).`, tx`$u = w + k\,e$: hover thrust carries the weight, and $k\,e$ corrects. This is the **proportional controller** (P).`),
    },
  ],
};

// ---- W3: the brake ------------------------------------------------------------------------------
const P2 = [E, { id: 'b', op: 'gain', in: ['a'], k: 2, locked: true }, { id: 'c', op: 'add', in: ['w', 'b'], locked: true }];
const speedPass = (run) => {
  const g = run.log.filter((p) => p.t > 0.05 && p.g);
  const ids = Object.keys(g[0]?.g || {}).filter((id) => !['a', 'b', 'c', 'r', 'y', 'w'].includes(id));
  let best = null;
  for (const id of ids) {
    const rms = Math.sqrt(g.reduce((s, p) => s + (p.g[id] - p.v) ** 2, 0) / g.length);
    if (!best || rms < best.rms) best = { id, rms };
  }
  return best && best.rms < 0.05
    ? { ok: true, msg: L(`الصف ${best.id} يتبع السرعة الحقيقية (الفرق ${fmt(best.rms, 3)} m/s).`, `Row ${best.id} follows the true speed (off by ${fmt(best.rms, 3)} m/s).`) }
    : { ok: false, msg: best ? L(`أقرب صف (${best.id}) يبعد ${fmt(best.rms, 2)} m/s عن السرعة الحقيقية.`, `The closest row (${best.id}) is ${fmt(best.rms, 2)} m/s off the true speed.`) : L('لا صف جديد بعد.', 'No new row yet.') };
};
const arch = pad({ arches: [{ t0: 0.4, t1: 8, y: 2.2, label: L('القوس 2.20 m', 'arch 2.20 m') }], deadline: 3 });
const ledge = pad({ floors: [{ t0: 0.4, t1: 8, y: 0.9 }], deadline: 3 });

const W3 = {
  id: 'w3', title: L('الكابح', 'The brake'), place: L('الورشة', 'The workshop'), skill: L('السرعة من فرق قراءتين، والكبح بها (D).', 'Speed from two readings, and braking with it (D).'),
  missions: [
    {
      id: 'w3-speedo', title: L('عدّاد السرعة', 'Speedometer'),
      beats: [build({
        id: 'w3-speedo',
        say: L('ليس على الطائرة عدّاد سرعة. ابنِ واحدًا من الارتفاع وحده.', 'The drone has no speedometer. Build one from height alone.'),
        objective: L('صفٌّ يساوي السرعة الحقيقية. القراءات كل 0.01 s.', 'A row equal to the true speed. Readings come every 0.01 s.'),
        base: base(), scene: pad(), rows: P2, out: 'c', outLocked: true, palette: ['delay', 'sub', 'gain'],
        watch: { v: () => L('السرعة الحقيقية', 'true speed') },
        pass: speedPass, record: 'control', par: 3,
        solution: { rows: [...P2, { id: 'd', op: 'delay', in: ['y'] }, { id: 'e', op: 'sub', in: ['y', 'd'] }, { id: 'f', op: 'gain', in: ['e'], k: 100 }], out: 'c' },
        unlock: { name: () => L('الميل', 'slope') },
      })],
      outro: L(tx`$(y_k - y_{k-1})/h$ هو **الميل**، أي المشتقة $\dot y$ مقرّبةً.`, tx`$(y_k - y_{k-1})/h$ is the **slope**: the derivative $\dot y$, approximated.`),
    },
    {
      id: 'w3-brake', title: L('القوس', 'The arch'),
      beats: [build({
        id: 'w3-brake',
        say: L('كسبٌ أكبر يصل أسرع، ثم يصطدم.', 'More gain arrives sooner, then crashes.'),
        objective: L('اعبر الحالتين: ثبات ±0.1 m قبل 3 s.', 'Pass both cases: hold ±0.1 m by 3 s.'),
        base: base(), scene: arch,
        rows: [E, { id: 'b', op: 'gain', in: ['a'], k: 6, keep: true }, { id: 'c', op: 'add', in: ['w', 'b'], keep: true }],
        out: 'c', palette: ['slope', 'gain', 'add'],
        cases: [{ ...up, scene: arch }, { ...down, scene: ledge }],
        pass: (run, i) => contract(i === 0 ? { band: 0.1, hold: 1, deadline: 3, ceiling: 2.2 } : { band: 0.1, hold: 1, deadline: 3, floor: 0.9 })(run),
        par: 4,
        solution: { rows: PD, out: 'c' },
      })],
      outro: L(tx`$u = w + k_p e - k_d \dot y$: الكابح هو الحدّ **التفاضلي** (D).`, tx`$u = w + k_p e - k_d \dot y$: the brake is the **derivative** term (D).`),
    },
  ],
};

// ---- W4: memory ---------------------------------------------------------------------------------
const hoverBase = base({ init: { y: 2 } });
const memPass = contract({ band: 0.05, hold: 1.5, deadline: 6, t0: 1.5 });
const sagAt = (kg) => flyNow({ ...hoverBase(), params: { ...hoverBase().params, payload: kg }, ctrl: { structure: 'graph', graph: { rows: PD, out: 'c' } } }).log.at(-1).y;

const W4 = {
  id: 'w4', title: L('الذاكرة', 'Memory'), place: L('الورشة', 'The workshop'), skill: L('خطأ ثابت لا يزول إلا بجمع الماضي (I).', 'A steady error only a running sum removes (I).'),
  missions: [
    {
      id: 'w4-parcel', title: L('الطرد', 'The parcel'),
      beats: [
        numeric({
          say: L('تحوم عند 2 m بكابحك. عُلِّق طردٌ وزنه 0.3 kg.', 'Hovering at 2 m with your brake. A 0.3 kg parcel is hooked on.'),
          question: L(tx`أين تستقر؟ ($k_p = 6$، $g = 9.81$)`, tx`Where does it settle? ($k_p = 6$, $g = 9.81$)`),
          value: () => sagAt(0.3), tol: { abs: 0.05 }, unit: 'm', record: 'prediction',
          hints: () => [L(tx`عند الاستقرار لا سرعة، فيبقى $k_p e$ وحده يحمل وزن الطرد.`, tx`Once settled there is no speed, so $k_p e$ alone must carry the parcel's weight.`)],
          solution: () => tx`$2 - 0.3 \times 9.81 / 6 \approx 1.51\,\mathrm{m}$`,
        }),
        build({
          id: 'w4-parcel',
          say: L('ما دام الخطأ موجودًا، فاجمعه. المجموع يكبر حتى يحمل الطرد.', 'While the error lasts, add it up. The sum grows until it carries the parcel.'),
          objective: L(tx`ابنِ $s_k = s_{k-1} + h\,e_k$ ($h = 0.01$) وأضِفه.`, tx`Build $s_k = s_{k-1} + h\,e_k$ ($h = 0.01$) and add it in.`),
          base: hoverBase, scene: pad(), rows: PD, out: 'c', palette: ['delay', 'add', 'gain'], band: 0.05,
          cases: [parcel(0.15, L('طرد 0.15 kg', 'parcel 0.15 kg')), parcel(0.3, L('طرد 0.3 kg', 'parcel 0.3 kg'))],
          pass: memPass, par: 9, record: 'transfer',
          solution: { rows: [...PD, { id: 'm', op: 'gain', in: ['a'], k: 0.01 }, { id: 'z', op: 'delay', in: ['s'] }, { id: 's', op: 'add', in: ['m', 'z'] }, { id: 'i', op: 'gain', in: ['s'], k: 4 }, { id: 'u', op: 'add', in: ['c', 'i'] }], out: 'u' },
          unlock: { name: () => L('الذاكرة', 'memory') },
        }),
      ],
      outro: L(tx`المجموع الجاري هو **التكامل** $\int e\,dt$: الحدّ I. معًا: **PID**.`, tx`The running sum is the **integral** $\int e\,dt$: the I term. Together: **PID**.`),
    },
    {
      id: 'w4-unknown', title: L('طرود مجهولة', 'Unknown parcels'),
      beats: [build({
        id: 'w4-unknown',
        say: L('ثلاثة طرود لا تُعرف أوزانها، وهبّة.', 'Three parcels of unknown weight, and a gust.'),
        objective: L('تصميم واحد للثلاثة.', 'One design for all three.'),
        base: hoverBase, scene: pad(), rows: PD, out: 'c', palette: ['integ', 'gain', 'add'], band: 0.05,
        cases: [parcel(0.1, L('الطرد أ', 'parcel A')), parcel(0.25, L('الطرد ب', 'parcel B')), parcel(0.35, L('الطرد ج + هبّة', 'parcel C + gust'), { disturbances: [{ type: 'gust', t: 0.8, dur: 0.4, F: 2 }] })],
        pass: memPass, par: 7, record: 'transfer',
        solution: { rows: [...PD, { id: 'm', op: 'integ', in: ['a'] }, { id: 'i', op: 'gain', in: ['m'], k: 4 }, { id: 'u', op: 'add', in: ['c', 'i'] }], out: 'u' },
      })],
    },
  ],
};

export const WORKSHOP = [W1, W2, W3, W4];
