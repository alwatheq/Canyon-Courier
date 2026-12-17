// Chapters 1–4: Hover school, The narrow gate, The missing brake, The heavy parcel.
// Order is P → D → I: the player meets momentum before persistent load.

import { h, clear, fmt, sgn } from '../../ui/dom.js';
import { fly, predict, choice, numeric, segment, info, bridge, compareTable } from '../../ui/beats.js';
import { drone, scene, archCheck, ARCH1, M, flyNow, fmtN, sgnN } from './common.js';

// ---- custom beats -------------------------------------------------------------------------------

// Move the target and watch the signed gap grow, shrink and reverse. Kestrel hovers (manual, idle).
const targetExplore = {
  kind: 'target',
  enter(api) {
    const { fv, ctx } = api;
    api.keeper('What should the autopilot look at? Drag the light up and down. Watch the gap between where the light is and where Kestrel is.', 'point');
    api.objective('Move the target so the gap is positive, then negative.');
    fv.setup({ cfg: drone({ ctrl: { mode: 'manual' }, target: { r0: 1.2 }, duration: 40, init: { y: 1.2 } }), scene: scene({ band: { half: 0.1 } }), planFromLog: true, ghost: false, panels: ['height'], showSpeed: false, scopeOpen: false });
    fv.launch();
    const seen = { pos: false, neg: false, zero: false };
    const out = h('p.gapread', { 'aria-live': 'polite' }, 'gap = target − height = 0.00 m');
    const slider = h('input.range.target-slider', { type: 'range', min: 0.2, max: 2.8, step: 0.05, value: 1.2, 'aria-label': 'Target height (m)' });
    const fb = h('div.feedback');
    const check = () => {
      const s = fv.session.log.at(-1); if (!s) return;
      const g = Number(slider.value) - s.ym;
      out.textContent = `gap = target − height = ${fmt(Number(slider.value), 2)} − ${fmt(s.ym, 2)} = ${sgn(g, 2)} m`;
      if (g > 0.3) seen.pos = true; if (g < -0.3) seen.neg = true; if (Math.abs(g) < 0.05 && (seen.pos || seen.neg)) seen.zero = true;
      if (seen.pos && seen.neg && !ctx.store.explored) {
        ctx.store.explored = true;
        clear(fb);
        const q = choice({
          question: 'The gap grew, shrank and changed sign. What should an autopilot look at to decide how hard to push?',
          options: [{ id: 'gap', text: 'The signed gap: target minus measured height' }, { id: 'height', text: 'The height alone' }, { id: 'thrust', text: 'How much thrust it is using' }, { id: 'clock', text: 'How long it has been flying' }],
          answer: 'gap',
          feedback: (c, id) => (id === 'gap' ? 'Yes. The sign says which way to push, the size says how far off it is. That signed gap is the error, e = r − y.' : id === 'height' ? 'Height alone cannot say “too low” without knowing where the light is.' : 'That tells you what it is doing, not where it should be.'),
          record: 'explanation',
        });
        q.enter({ ...api, ui: (el) => fb.append(el) });
      }
    };
    slider.addEventListener('input', () => { fv.session.live({ type: 'target', r: Number(slider.value), silent: true }); check(); });
    const off = fv.on('change', check);
    api.ui(h('div.beat-target', {}, h('label.big-slider', {}, 'Light height ', slider), out, fb));
    api.cleanup(off); api.cleanup(() => fv.session.pause());
  },
};

// Match loop vocabulary to things in the canyon.
const matchLoop = {
  kind: 'match',
  enter(api) {
    api.keeper('Before Kestrel flies itself, name the parts of the loop. Each word belongs to one thing you can see.', 'point');
    api.objective('Match each word to what it is in the canyon.');
    api.fv.setup({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: 2 }, duration: 6, init: { y: 2 }, disturbances: [{ type: 'gust', t: 1.5, dur: 0.4, F: 6 }], sensor: { noise: 0.01 }, seed: 3 }), scene: scene(), ghost: false });
    api.fv.session.completeNow(); api.fv.session.scrub(170);
    const words = [
      ['reference', 'The light band: where Kestrel should be (r)'],
      ['measurement', 'The altimeter reading beside Kestrel (yₘ)'],
      ['error', 'The gap arrow: light minus reading (e = r − yₘ)'],
      ['command', 'The thrust the autopilot asks for (u)'],
      ['disturbance', 'The gust bending the streamers (L)'],
    ];
    const order = [3, 0, 4, 1, 2];
    const sel = {};
    const rows = words.map(([w]) => {
      const s = h('select', { 'aria-label': `${w} is…` }, h('option', { value: '' }, 'choose…'), ...order.map((i) => h('option', { value: words[i][0] }, words[i][1])));
      s.addEventListener('change', () => { sel[w] = s.value; });
      return h('label.match-row', {}, h('strong', {}, w), s);
    });
    const fb = h('div.feedback');
    let first = true;
    const btn = h('button.btn.primary', { type: 'button', onclick: () => {
      const wrong = words.filter(([w]) => sel[w] !== w).map(([w]) => w);
      api.record('explanation', wrong.length === 0, { firstTry: first }); first = false;
      clear(fb);
      if (!wrong.length) { fb.append(h('p.ok', {}, '✓ All five. The loop: reference − measurement = error → controller → command → motor, while the disturbance pushes on Kestrel.'), h('button.btn.primary.continue', { type: 'button', onclick: () => api.next() }, 'Continue →')); }
      else fb.append(h('p.bad', {}, `✗ Look again at: ${wrong.join(', ')}. The scope at 1.70 s shows the gust and the response.`));
    } }, 'Check');
    api.ui(h('div.beat-match', {}, ...rows, btn, fb));
  },
};

const pickupNote = (L) => `The keeper's downdraft gauge is broken: the force is unknown (you will estimate it).${L ? '' : ''}`;

// ---- chapters -----------------------------------------------------------------------------------
export const CH01_04 = [
  {
    id: 'ch1', num: 1, title: 'Hover school', place: 'Dawn pad', skill: 'Reference, measurement, error, command and disturbance; the sign of a correction.',
    missions: [
      {
        id: 'c1-light', title: 'Into the light',
        outro: 'The vial reached the window. The first lantern in the valley is lit.',
        explain: {
          show: (c, s) => `Releasing the control returns thrust to hover, but Kestrel keeps moving: only drag (b = 1.2 N·s/m) slows it. Speed now: ${sgnN(s.v)} m/s.`,
          derive: ['m·y″ = F − m·g − b·y′. At hover thrust F = m·g, so after you let go: m·y″ = −b·y′.', 'Speed decays as y′(t) = v₀·e^(−t·b/m): it never stops instantly. The extra height gained while coasting is v₀·m/b.', 'Example: let go at 1 m/s → it drifts another 1 × 1 / 1.2 ≈ 0.83 m. (The motor lag of 0.08 s adds a little more.)'],
          deriveCase: { question: 'You let go while climbing at 0.6 m/s. Using v₀·m/b with m = 1 kg and b = 1.2 N·s/m, how much farther will Kestrel coast?', value: () => 0.6 / 1.2, tol: { abs: 0.03 }, unit: 'm', hints: () => ['Distance = v₀ × m / b.'], solution: () => '0.6 × 1 / 1.2 = 0.50 m.' },
        },
        beats: [
          fly({
            say: 'Lift the vial into the light. Let go when you think it will stop.',
            mood: 'point',
            objective: 'Hold ▲ (or ↑ / W) to climb, ▼ to sink. Keep Kestrel in the light for 1 second.',
            setup: () => ({
              cfg: drone({ ctrl: { mode: 'manual' }, target: { r0: 2 }, duration: 20, init: { y: 0.8 }, params: { ground: 0 } }),
              scene: scene({ band: { half: 0.15 }, ground: 0, padY: 0, yMin: -1.1 }), manual: true, manualStep: 3, panels: ['height', 'thrust'], showGap: false, ghost: true,
              stopWhen: (log) => M.hold(log, 2, 0.15, 1).ok, scopeOpen: false, autoOpenScope: false,
            }),
            check: (run) => {
              const hd = M.hold(run.log, 2, 0.15, 1);
              return hd.ok ? { ok: true, msg: `In the light from ${hd.start.toFixed(2)} s. You let go early enough for drag to stop it.`, marks: [{ t: hd.start, label: 'in the light', kind: 'hold' }] }
                : { ok: false, msg: 'Kestrel did not stay in the light for a full second. Releasing returns to hover thrust, but the drone keeps moving.' };
            },
            coach: () => ({ r1: 2, band: 0.15 }),
            record: 'control',
          }),
        ],
      },
      {
        id: 'c1-look', title: 'What should the autopilot look at?',
        explain: {
          show: (c, s) => `The autopilot compares the light (r = ${fmtN(s.r)} m) with the reading (yₘ = ${fmtN(s.ym)} m). The gap e = ${sgnN(s.e)} m decides the push.`,
          derive: ['Error e = r − yₘ. Positive e: too low, push up. Negative e: too high, push down.', 'With Push (P) alone, the extra thrust above hover is P = Kp·e. Units: Kp in N/m, e in m, P in N.'],
        },
        beats: [
          targetExplore,
          matchLoop,
          fly({
            say: 'Now the autopilot flies. It has one control, Push (P): newtons of thrust per metre of gap. Fly a gentle climb (Kp ≤ 2) and a stronger one (Kp ≥ 4), in either order.',
            objective: 'Fly once with Kp ≤ 2 N/m and once with Kp ≥ 4 N/m.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 1.5 }, target: { r0: 2 }, duration: 6 }), scene: scene(), params: [{ id: 'Kp', min: 0.5, max: 8 }], panels: ['height', 'terms', 'thrust'] }),
            check: (run, ctx) => {
              const gentle = ctx.runs.find((r) => r.cfg.ctrl.Kp <= 2), strong = ctx.runs.find((r) => r.cfg.ctrl.Kp >= 4);
              if (gentle && strong) { ctx.store.gentle = gentle; ctx.store.strong = strong; return { ok: true, msg: 'Both climbs flown. Compare them below.' }; }
              return { ok: false, msg: gentle ? 'Now fly a stronger climb: Kp ≥ 4.' : 'Now fly a gentle climb: Kp ≤ 2.' };
            },
            coach: () => ({ r1: 2 }), deliver: false,
            onRun: (ctx, run, res, api, fb) => { if (res.ok) { api.fv.session.setGhost(ctx.store.gentle === run ? ctx.store.strong : ctx.store.gentle); fb.append(compareTable(ctx.store.gentle, ctx.store.strong, { labelA: `gentle Kp ${ctx.store.gentle.cfg.ctrl.Kp}`, labelB: `strong Kp ${ctx.store.strong.cfg.ctrl.Kp}` })); } },
          }),
          choice({
            question: (ctx) => `Which climb entered the light band (within 10 cm) first: Kp ${ctx.store.gentle.cfg.ctrl.Kp} or Kp ${ctx.store.strong.cfg.ctrl.Kp}?`,
            options: (ctx) => [{ id: 'gentle', text: `Gentle (Kp ${ctx.store.gentle.cfg.ctrl.Kp})` }, { id: 'strong', text: `Strong (Kp ${ctx.store.strong.cfg.ctrl.Kp})` }],
            answer: (ctx) => { const tg = M.crossing(ctx.store.gentle.log, 1.9)?.t ?? Infinity, ts = M.crossing(ctx.store.strong.log, 1.9)?.t ?? Infinity; return ts < tg ? 'strong' : 'gentle'; },
            feedback: (ctx, id, ans) => { const tg = M.crossing(ctx.store.gentle.log, 1.9)?.t, ts = M.crossing(ctx.store.strong.log, 1.9)?.t; const pg = M.peak(ctx.store.gentle.log).y, ps = M.peak(ctx.store.strong.log).y; return `Entered the band at ${tg ? tg.toFixed(2) + ' s' : 'never'} (gentle) vs ${ts ? ts.toFixed(2) + ' s' : 'never'} (strong). Peaks: ${pg.toFixed(2)} m vs ${ps.toFixed(2)} m. ${ans === 'strong' ? 'More push arrives sooner — and carries more speed into the light.' : ''}`; },
            record: 'explanation',
          }),
        ],
      },
      {
        id: 'c1-gust', title: 'The first gust',
        explain: {
          show: (c, s) => `A gust is a disturbance: it pushes Kestrel without asking the controller. Right now the load is ${sgnN(s.load, 1)} N and P is ${sgnN(s.P)} N.`,
          derive: ['A downward gust lowers y, so e = r − yₘ grows positive, so P = Kp·e is positive: push up.', 'An updraft does the opposite. The controller never sees the gust directly — only its effect on the measurement.'],
        },
        beats: [
          predict({
            id: 'gust-sign',
            say: 'Kestrel holds the light on Push alone (Kp = 4). A downward gust will hit at 1.5 s. Predict first, then launch.',
            askBefore: true,
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, init: { y: 2 }, duration: 5, disturbances: [{ type: 'gust', t: 1.5, dur: 0.4, F: 6 }] }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: 'Right after the downward gust hits, which way will P push?',
            options: [{ id: 'up', text: 'P pushes up (positive)' }, { id: 'down', text: 'P pushes down (negative)' }, { id: 'zero', text: 'P stays at zero' }],
            outcome: (run) => { const w = run.log.filter((p) => p.t > 1.5 && p.t < 2.2); const m = w.reduce((a, p) => (Math.abs(p.P) > Math.abs(a) ? p.P : a), 0); return m > 0.05 ? 'up' : m < -0.05 ? 'down' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.t > 1.5 && p.t < 2.2); const lo = Math.min(...w.map((p) => p.y)); const pMax = Math.max(...w.map((p) => p.P)); return `The gust pushed Kestrel down to ${lo.toFixed(2)} m. The gap became positive, so P rose to ${sgnN(pMax)} N — a push back up. Disturbance → measurement → error → command.`; },
          }),
          predict({
            id: 'updraft-transfer', record: 'transfer',
            say: (ctx) => `New case: an updraft of ${ctx.vars.up.toFixed(1)} N lifts Kestrel at 1.2 s. Kp is ${ctx.vars.kp}.`,
            askBefore: true,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: ctx.vars.kp }, target: { r0: 2 }, init: { y: 2 }, duration: 4, disturbances: [{ type: 'gust', t: 1.2, dur: 0.5, F: -ctx.vars.up }] }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: 'During the updraft, which way will P push?',
            options: [{ id: 'up', text: 'Up (positive)' }, { id: 'down', text: 'Down (negative)' }, { id: 'zero', text: 'Zero' }],
            outcome: (run) => { const w = run.log.filter((p) => p.t > 1.2 && p.t < 1.9); const m = w.reduce((a, p) => (Math.abs(p.P) > Math.abs(a) ? p.P : a), 0); return m > 0.05 ? 'up' : m < -0.05 ? 'down' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.t > 1.2 && p.t < 1.9); return `Kestrel rose to ${Math.max(...w.map((p) => p.y)).toFixed(2)} m, the gap went negative and P went to ${sgnN(Math.min(...w.map((p) => p.P)))} N: thrust below hover to sink back.`; },
          }),
        ],
        vars: (rng) => ({ up: 3 + rng.next() * 3, kp: [3, 4, 5, 6][rng.int(0, 3)] }),
      },
    ],
  },

  {
    id: 'ch2', num: 2, title: 'The narrow gate', place: 'Sandstone gate', skill: 'Rise time, overshoot, settling, sustained oscillation; when more P hurts.',
    missions: [
      {
        id: 'c2-next', title: 'What happens next?',
        explain: {
          show: (c, s) => `Gap ${sgnN(s.e)} m, speed ${sgnN(s.v)} m/s. P = ${sgnN(s.P)} N is about all the push there is; what keeps Kestrel rising is momentum.`,
          derive: ['With P alone: m·y″ = Kp·(r − y) − b·y′ (motor lag ignored). This is a mass on a spring with weak damping.', 'Damping ratio ζ = b / (2√(m·Kp)) = 1.2 / (2√4) = 0.30 for Kp = 4: well below 1, so it overshoots.', 'Adding motor lag makes it worse: thrust keeps pushing for ~τ after the gap closes.'],
          deriveCase: { question: 'For m = 1 kg, b = 1.2 N·s/m, what Kp would make ζ = 0.5 in the lag-free model?', value: () => (1.2 / (2 * 0.5)) ** 2, tol: { rel: 0.05 }, unit: 'N/m', hints: () => ['ζ = b / (2√(m·Kp)) → √Kp = b / (2ζ√m).'], solution: () => '√Kp = 1.2/(2·0.5) = 1.2 → Kp = 1.44 N/m.' },
        },
        beats: [
          predict({
            id: 'crossing',
            say: 'A brisk climb: Kp = 4. The flight will freeze the instant Kestrel first reaches the light.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 6 }), scene: scene(), panels: ['height', 'terms', 'thrust'], showMeasured: false }),
            freeze: (log) => log.length > 2 && log.at(-1).y >= 2 && log.at(-2).y < 2,
            question: (ctx, s) => `The gap is ${sgnN(s?.e ?? 0, 3)} m — almost zero. What happens next?`,
            options: [{ id: 'stop', text: 'Kestrel stops in the light' }, { id: 'rise', text: 'Kestrel keeps rising' }, { id: 'fall', text: 'Kestrel falls back' }],
            outcome: (run, ctx, s) => { const after = run.log.filter((p) => p.t > s.t && p.t < s.t + 1); const mx = Math.max(...after.map((p) => p.y)); return mx > 2.05 ? 'rise' : Math.min(...after.map((p) => p.y)) < 1.95 ? 'fall' : 'stop'; },
            reveal: (ctx, run, picked, truth, s) => `At ${s.t.toFixed(2)} s the gap was ${sgnN(s.e, 3)} m but Kestrel was climbing at ${sgnN(s.v)} m/s. It peaked at ${M.peak(run.log).y.toFixed(2)} m.`,
            point: {
              say: 'Point to the thing in the canyon that explains why it kept rising.',
              ids: ['gap', 'speed', 'gauge', 'keeper'],
              answer: (ctx, s) => (Math.abs(s.v) > 0.5 && Math.abs(s.e) < 0.1 ? 'speed' : 'gap'),
              explain: (ctx, s, id) => (id === 'speed' ? `The speed arrow: ${sgnN(s.v)} m/s upward with zero gap. Momentum, not push, carries it past the light.` : id === 'gap' ? 'The gap is almost zero here — it cannot be what drives Kestrel upward.' : id === 'gauge' ? `Thrust is ${fmtN(s.F, 1)} N, close to hover (${fmtN(9.81, 1)} N). It is not what keeps it rising.` : 'The keeper is only watching.'),
            },
          }),
        ],
      },
      {
        id: 'c2-peak', title: 'Measure the first peak',
        explain: {
          show: (c, s) => `Rise time, overshoot and settling are all read from the true-height trace. Cursor at ${fmtN(s.t)} s: height ${fmtN(s.y, 3)} m.`,
          derive: ['10–90 % rise time: from 10 % to 90 % of the step (0.2 m to 1.8 m here).', 'Overshoot = (peak − target) / step × 100 %.', 'Settling time (±10 cm, 1 s observation window): the last entry into the band, provided it stays there for at least 1 s before the flight ends. Otherwise: “never settled”.', 'Sustained oscillation: peaks that do not shrink (decay ratio ≥ 0.9).'],
        },
        beats: [
          bridge({
            title: 'Slope is speed',
            say: 'A quick bridge: on a height-versus-time trace, the steepness of the line is the speed. Steeper = faster.',
            min: -3, max: 3, step: 0.1, value: 1.5, sliderLabel: 'speed (m/s)',
            draw: (g, W, H, v) => { g.strokeStyle = '#ffd27a'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 10, H / 2); g.stroke(); g.setLineDash([]); g.strokeStyle = '#fff4e0'; g.lineWidth = 2; g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 10, H / 2 - v * 25); g.stroke(); g.fillStyle = '#fff4e0'; g.font = '12px system-ui'; g.fillText(`height rises ${v.toFixed(1)} m every second`, 24, 18); g.fillText('time →', W - 60, H - 8); },
            check: { question: 'On the trace, Kestrel goes from 0.5 m at 1.0 s to 1.7 m at 1.4 s. What is its average speed?', value: () => 1.2 / 0.4, tol: { abs: 0.05 }, unit: 'm/s', hints: () => ['Speed = change in height / change in time.'], solution: () => '(1.7 − 0.5)/(1.4 − 1.0) = 3.0 m/s.' },
          }),
          fly({
            say: 'Change Push only. The light must be reached (within 10 cm) by the 2-second deadline.',
            objective: 'Reach the light band by 2.0 s. Then we measure the peak.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 1 }, target: { r0: 2 }, duration: 8 }), scene: scene({ deadline: 2 }), params: [{ id: 'Kp', min: 0.5, max: 14 }] }),
            check: (run) => { const c = M.crossing(run.log, 1.9); return c && c.t <= 2 ? { ok: true, msg: `Reached the band at ${c.t.toFixed(2)} s.` } : { ok: false, msg: c ? `Reached the band at ${c.t.toFixed(2)} s — after the deadline.` : 'Never reached the band.', holdOk: false }; },
            coach: () => ({ r1: 2, deadline: 2 }), record: 'control',
          }),
          numeric({
            say: 'Read your last flight: how far past the target did the first peak go?',
            question: (ctx) => `Overshoot of your last flight (Kp = ${ctx.lastRun.cfg.ctrl.Kp}), in % of the 2 m step:`,
            value: (ctx) => M.overshoot(ctx.lastRun.log, 0, 2), tol: { abs: 2 }, unit: '%', digits: 1,
            tolText: 'Tolerance ±2 percentage points. Use the scope cursor to find the peak.',
            hints: (ctx) => [`Find the highest point of the true-height trace. Peak = ${M.peak(ctx.lastRun.log).y.toFixed(3)} m.`, 'Overshoot = (peak − 2) / 2 × 100.'],
            solution: (ctx, v) => `(${M.peak(ctx.lastRun.log).y.toFixed(3)} − 2) / 2 × 100 = ${v.toFixed(1)} %.`,
          }),
          segment({
            say: 'Rise time is a stretch of the trace, not a moment.',
            question: 'Select the 10–90 % rise of your last flight (from 0.2 m to 1.8 m).',
            truth: (run) => { const r = M.riseTime(run.log, 0, 2); return [r.t10, r.t90]; },
            okText: (ctx, tt) => `Rise from ${tt[0][0].toFixed(2)} s to ${tt[0][1].toFixed(2)} s: ${(tt[0][1] - tt[0][0]).toFixed(2)} s.`,
            hints: () => ['Start where the true height passes 0.2 m; end where it passes 1.8 m.'],
          }),
        ],
      },
      {
        id: 'c2-hurts', title: 'When more P hurts',
        explain: {
          show: (c, s) => `More Kp means a bigger push for the same gap — and a bigger speed when the gap closes. Here P = ${sgnN(s.P)} N.`,
          derive: ['In the lag-free model ζ = b/(2√(m·Kp)) falls as Kp rises: less damping, more overshoot, longer settling.', 'With the 0.08 s motor lag the loop goes unstable at Kp = 16.44 N/m (chapter 10 derives this).'],
        },
        beats: [
          fly({
            say: 'Kp = 4 settles in this canyon. Find a larger Kp that makes things worse: it settles later or never (±10 cm, 1 s window, 8 s flight).',
            objective: 'Find Kp > 4 that settles later than Kp = 4 (or never).',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 }), scene: scene(), params: [{ id: 'Kp', min: 0.5, max: 16 }] }),
            check: (run) => {
              const ref = M.settling(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 2, 0.1, { window: 1 });
              const st = M.settling(run.log, 2, 0.1, { window: 1 });
              const worse = run.cfg.ctrl.Kp > 4 && (!st.settled || st.t > ref.t + 0.05);
              return worse ? { ok: true, msg: `Kp ${run.cfg.ctrl.Kp}: ${st.settled ? `settled at ${st.t.toFixed(2)} s` : 'never settled'} vs ${ref.t.toFixed(2)} s for Kp 4.` } : { ok: false, msg: run.cfg.ctrl.Kp <= 4 ? 'Try a Kp above 4.' : `Kp ${run.cfg.ctrl.Kp} settled at ${st.t?.toFixed(2)} s — not worse than Kp 4 (${ref.t.toFixed(2)} s).` };
            },
            coach: () => ({ r1: 2 }), record: 'control', compare: { r1: 2 },
          }),
          choice({
            question: 'Why did more push make the arrival worse here?',
            options: [{ id: 'momentum', text: 'More push builds more speed before the gap closes, and the lagging motor keeps pushing after it does' }, { id: 'friction', text: 'Higher Kp adds friction, which slows the drone down' }, { id: 'target', text: 'The target moves when Kp is high' }, { id: 'sensor', text: 'The sensor gets noisier at high Kp' }],
            answer: 'momentum',
            feedback: (ctx, id) => (id === 'momentum' ? `Yes. Your last run crossed 2 m at ${sgnN(M.crossing(ctx.lastRun.log, 2)?.v ?? 0)} m/s. Nothing but drag removes that speed in a P-only loop.` : 'Look at the speed arrow when the gap reaches zero, and at the delivered thrust trace just after.'),
          }),
          predict({
            id: 'heavy-transfer', record: 'transfer', askBefore: true,
            say: (ctx) => `New courier: a heavier Kestrel (${ctx.vars.m.toFixed(2)} kg, hover bias re-trimmed). Same Kp = 4, same canyon.`,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4 }, params: { m: ctx.vars.m }, target: { r0: 2 }, duration: 8 }), scene: scene() }),
            question: 'Compared with the 1 kg drone at Kp = 4, will the heavy drone overshoot more or less?',
            options: [{ id: 'more', text: 'More overshoot' }, { id: 'less', text: 'Less overshoot' }, { id: 'same', text: 'The same' }],
            outcome: (run) => { const a = M.overshoot(run.log, 0, 2), b = M.overshoot(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 0, 2); return Math.abs(a - b) < 1 ? 'same' : a > b ? 'more' : 'less'; },
            reveal: (ctx, run) => { const a = M.overshoot(run.log, 0, 2), b = M.overshoot(flyNow(drone({ ctrl: { Kp: 4 }, target: { r0: 2 }, duration: 8 })).log, 0, 2); return `Heavy: ${a.toFixed(0)} % · 1 kg: ${b.toFixed(0)} %. The same push accelerates more mass more slowly, but drag (b·v) damps a heavier body less in proportion: ζ = b/(2√(m·Kp)) falls as m rises.`; },
          }),
        ],
        vars: (rng) => ({ m: 1.4 + rng.next() * 0.5 }),
      },
    ],
  },

  {
    id: 'ch3', num: 3, title: 'The missing brake', place: 'First arch', skill: 'Sign of D on ascent and descent; the speed versus damping tradeoff.',
    missions: [
      {
        id: 'c3-two', title: 'Two drones, one altitude',
        explain: {
          show: (c, s) => `Brake (D) looks only at speed: D = −Kd·v̂. Here v̂ = ${sgnN(s.vhat)} m/s, so D = ${sgnN(s.D)} N.`,
          derive: ['P sees position; D sees velocity. Two drones at the same height get the same P but opposite D if they move in opposite directions.', 'Derivative on measurement: D = −Kd·dyₘ/dt. Climbing → D < 0 (less thrust). Falling → D > 0 (more thrust).'],
          numbersCase: { question: 'Same altitude, but Kestrel is falling with v̂ = −1.5 m/s and Kd = 2 N·s/m. What is D?', value: () => 3, tol: { abs: 0.05 }, unit: 'N', hints: () => ['D = −Kd × v̂.'], solution: () => 'D = −2 × (−1.5) = +3.0 N: it pushes up against the fall.' },
        },
        beats: [
          predict({
            id: 'd-up', askBefore: true,
            say: 'Brake (D) is unlocked. Kestrel A is at 1.5 m, climbing at +2 m/s. Kp = 4, Kd = 2.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.02 }, target: { r0: 2 }, init: { y: 1.5, v: 2, Fmatch: true }, duration: 2 }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: 'At the first samples, what does D do?',
            options: [{ id: 'down', text: 'D is negative: it reduces thrust' }, { id: 'up', text: 'D is positive: it adds thrust' }, { id: 'zero', text: 'D is zero: the gap is small' }],
            outcome: (run) => { const s = run.log.find((p) => p.t >= 0.1); return s.D < -0.05 ? 'down' : s.D > 0.05 ? 'up' : 'zero'; },
            reveal: (ctx, run) => { const s = run.log.find((p) => p.t >= 0.1); return `At ${s.t.toFixed(2)} s: v̂ = ${sgnN(s.vhat)} m/s → D = −2 × ${fmtN(s.vhat)} = ${sgnN(s.D)} N. P = ${sgnN(s.P)} N still pushes up; D pulls the other way.`; },
          }),
          predict({
            id: 'd-down', askBefore: true, record: 'transfer',
            say: 'Kestrel B: same 1.5 m, same gains, but falling at −2 m/s.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.02 }, target: { r0: 2 }, init: { y: 1.5, v: -2, Fmatch: true }, duration: 2 }), scene: scene(), panels: ['height', 'terms', 'thrust'] }),
            question: 'At the first samples, what does D do now?',
            options: [{ id: 'down', text: 'Negative: reduces thrust' }, { id: 'up', text: 'Positive: adds thrust' }, { id: 'zero', text: 'Zero' }],
            outcome: (run) => { const s = run.log.find((p) => p.t >= 0.1); return s.D < -0.05 ? 'down' : s.D > 0.05 ? 'up' : 'zero'; },
            reveal: (ctx, run) => { const s = run.log.find((p) => p.t >= 0.1); return `Same height, same P, opposite D: ${sgnN(s.D)} N. D opposes measured motion in either direction.`; },
          }),
        ],
      },
      {
        id: 'c3-arch', title: 'The first arch',
        outro: 'Under the arch without a scratch. The village beyond lights its windows.',
        explain: {
          show: (c, s) => `Push is fixed at 4 N/m. The brake is the only change. At the cursor: v̂ = ${sgnN(s.vhat)} m/s, D = ${sgnN(s.D)} N.`,
          derive: ['Add D to the lag-free model: m·y″ = Kp·(r − y) − (b + Kd)·y′. The brake simply adds to drag.', 'ζ = (b + Kd)/(2√(m·Kp)). With Kp = 4: Kd = 2 gives ζ = 3.2/4 = 0.80.', 'Restore the motor lag and the 0.04 s derivative filter one at a time: they make the real loop a little less damped than this formula predicts. The scope shows by how much.'],
          deriveCase: { question: 'With Kp = 4 N/m, m = 1 kg, b = 1.2 N·s/m, what Kd gives ζ = 1 (critical damping) in the lag-free model?', value: () => 2 * 1 * 2 - 1.2, tol: { abs: 0.05 }, unit: 'N·s/m', hints: () => ['ζ = (b + Kd)/(2√(m·Kp)) = 1 → b + Kd = 2√(m·Kp).'], solution: () => '2√4 = 4 → Kd = 4 − 1.2 = 2.8 N·s/m.' },
        },
        beats: [
          fly({
            say: 'Climb to 2 m. Stay below 2.20 m. Hold within 10 cm of the light for one full second by 3 s. Push is fixed at 4; Memory is off. Find two different brake settings that pass.',
            objective: 'Arch contract: peak < 2.20 m · hold ±10 cm for 1 s by 3 s · two passing brakes.',
            setup: () => ({
              cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: 2 }, duration: 5 }),
              scene: scene({ arches: [{ t0: 0.6, t1: 5, y: ARCH1.ceiling, label: 'arch 2.20 m' }], deadline: 3 }),
              params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 0, max: 4, step: 0.25, strict: true }],
            }),
            check: (run) => archCheck(run),
            distinct: { keys: ['Kd'], n: 2, prompt: 'One passing tune. Find a different brake value that also passes.' },
            coach: () => ({ r1: 2, ceiling: { y: 2.2, t0: 0.6 }, deadline: 3 }), record: 'control', compare: { r1: 2 },
            onPass: (ctx, run, distinct) => { ctx.store.archTunes = distinct.map((p) => p.run); },
          }),
          choice({
            say: 'Two tunes pass. Now the next parcel is a fragile vial: the harder Kestrel brakes as it arrives, the more the glass is jolted.',
            question: 'Which of your passing tunes would you send with the fragile vial?',
            options: (ctx) => ctx.store.archTunes.map((r) => ({ id: String(r.cfg.ctrl.Kd), text: `Kd ${r.cfg.ctrl.Kd}: hardest braking ${Math.abs(M.minIn(r.log, 'a').v).toFixed(2)} m/s², hold starts ${archCheck(r).hold.start.toFixed(2)} s` })),
            answer: (ctx) => String(ctx.store.archTunes.reduce((a, r) => (Math.abs(M.minIn(r.log, 'a').v) < Math.abs(M.minIn(a.log, 'a').v) ? r : a)).cfg.ctrl.Kd),
            feedback: (ctx, id, ans) => (id === ans ? `Right: Kd ${ans} brakes most gently. The price is a later hold — damping trades speed for smoothness.` : `Kd ${ans} has the gentler braking. More brake means a softer arrival, paid for with time.`),
          }),
        ],
      },
      {
        id: 'c3-ghost', title: 'Same climb, one change',
        explain: {
          show: (c, s) => `The faint ghost is the run before. Only Kd changed, so every difference in the traces comes from the brake.`,
          derive: ['D = −Kd·v̂ is one contribution to the command. The motor force still depends on P, I, the limits and the motor lag.', 'Example from the brief: v̂ = 2.6 m/s, Kd = 2 N·s/m → D = −5.2 N, which reduces the requested upward thrust.'],
        },
        beats: [
          fly({
            say: 'Fly Push = 4 with no brake. Then fly again with only the brake changed. The first flight stays as a ghost so you can compare.',
            objective: 'Fly Kd = 0, then the same climb with a different Kd.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: 2 }, duration: 5 }), scene: scene({ arches: [{ t0: 0.6, t1: 5, y: 2.2 }], deadline: 3 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 0, max: 4, step: 0.25, strict: true }], ghost: true }),
            check: (run, ctx) => { const z = ctx.runs.find((r) => r.cfg.ctrl.Kd === 0), d = ctx.runs.find((r) => r.cfg.ctrl.Kd > 0 && r.cfg.ctrl.Kp === 4); if (z && d) { ctx.store.zero = z; ctx.store.brake = d; return { ok: true, msg: 'Two flights, one change.' }; } return { ok: false, msg: z ? 'Now change only Kd and fly again.' : 'First fly with Kd = 0.' }; },
            compare: { r1: 2 }, deliver: false,
          }),
          numeric({
            say: 'Work one sample by hand. Open “Explain → Show the numbers” if you want to check the method on another sample.',
            prepare: (ctx, api) => { const r = ctx.store.brake; ctx.store.s = r.log.find((p) => p.t >= 0.8); api.fv.session.scrub?.(ctx.store.s.k); },
            question: (ctx) => `In your Kd = ${ctx.store.brake.cfg.ctrl.Kd} flight at t = ${ctx.store.s.t.toFixed(2)} s the filtered speed was v̂ = ${ctx.store.s.vhat.toFixed(3)} m/s. What was the D contribution?`,
            value: (ctx) => ctx.store.s.D, tol: { abs: 0.02 }, unit: 'N', digits: 3,
            hints: () => ['D = −Kd · v̂ (derivative on measurement).'],
            solution: (ctx, v) => `−${ctx.store.brake.cfg.ctrl.Kd} × ${ctx.store.s.vhat.toFixed(3)} = ${v.toFixed(3)} N. It reduces the requested thrust; the delivered force also depends on P, the limit and the motor lag.`,
          }),
          choice({
            question: 'A brake of Kd = 3 clears the arch easily but misses the 3 s deadline. Why?',
            options: [{ id: 'oppose', text: 'D opposes all motion, including the climb you need, so arrival is slower' }, { id: 'weak', text: 'D makes the push weaker at the target' }, { id: 'noise', text: 'D adds sensor noise' }, { id: 'limit', text: 'The motor saturates' }],
            answer: 'oppose',
            feedback: (ctx, id) => (id === 'oppose' ? 'Right. Damping is not free: every N·s/m of brake also resists the useful speed.' : 'Fly Kd = 3 and look at D during the early climb: it subtracts thrust the whole way up.'),
          }),
        ],
      },
      {
        id: 'c3-descent', title: 'The descent',
        explain: {
          show: (c, s) => `Going down, v̂ < 0, so D = −Kd·v̂ > 0: the brake adds thrust. Now D = ${sgnN(s.D)} N.`,
          derive: ['The brake is symmetric: it opposes measured motion in either direction.', 'Descending into a target below is the same problem as climbing — only the signs flip.'],
        },
        beats: [
          predict({
            id: 'descent-sign', askBefore: true,
            say: (ctx) => `Transfer: deliver to a lower window at ${ctx.vars.r.toFixed(2)} m, starting from 2 m. Kp = 4, Kd = 2.`,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: ctx.vars.r }, init: { y: 2 }, duration: 5 }), scene: scene({ band: { half: 0.1 } }), panels: ['height', 'terms', 'thrust'] }),
            question: 'During the descent, what sign will D have?',
            options: [{ id: 'pos', text: 'Positive (adds thrust)' }, { id: 'neg', text: 'Negative (removes thrust)' }, { id: 'zero', text: 'Zero' }],
            outcome: (run) => { const w = run.log.filter((p) => p.v < -0.3); const m = w.reduce((a, p) => a + p.D, 0) / Math.max(1, w.length); return m > 0.05 ? 'pos' : m < -0.05 ? 'neg' : 'zero'; },
            reveal: (ctx, run) => { const w = run.log.filter((p) => p.v < -0.3); return `While falling faster than 0.3 m/s, D averaged ${sgnN(w.reduce((a, p) => a + p.D, 0) / w.length)} N. P was negative (too high), D positive (brake the fall).`; },
          }),
          fly({
            record: 'transfer',
            say: (ctx) => `Now land the vial in the ${ctx.vars.r.toFixed(2)} m window: hold within 10 cm for 1 s by 3 s without dropping below the ledge at ${(ctx.vars.r - 0.2).toFixed(2)} m. Push and brake are yours.`,
            objective: (ctx) => `Hold ${ctx.vars.r.toFixed(2)} ± 0.10 m for 1 s by 3 s; stay above ${(ctx.vars.r - 0.2).toFixed(2)} m.`,
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 0 }, target: { r0: ctx.vars.r }, init: { y: 2 }, duration: 5 }), scene: scene({ floors: [{ t0: 0.6, t1: 5, y: ctx.vars.r - 0.2 }], deadline: 3 }), params: [{ id: 'Kp', min: 1, max: 10 }, { id: 'Kd', min: 0, max: 5, step: 0.25 }] }),
            check: (run, ctx) => { const lo = M.trough(run.log, { t0: 0.6 }).y; const hd = M.hold(run.log, ctx.vars.r, 0.1, 1, 3); const ok = lo > ctx.vars.r - 0.2 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? `Lowest ${lo.toFixed(2)} m; held from ${hd.start.toFixed(2)} s.` : lo <= ctx.vars.r - 0.2 ? `Dropped to ${lo.toFixed(2)} m — below the ledge.` : 'No 1 s hold by the deadline.', marks: hd.ok ? [{ t: hd.start, label: 'hold', kind: 'hold' }] : [] }; },
            coach: (ctx) => ({ r1: ctx.vars.r, r0: 2, deadline: 3 }),
          }),
        ],
        vars: (rng) => ({ r: 0.7 + rng.next() * 0.4 }),
      },
    ],
  },

  {
    id: 'ch4', num: 4, title: 'The heavy parcel', place: 'Downdraft gorge', skill: 'P-only offset, integral action, residual gap, when too much I hurts.',
    missions: [
      {
        id: 'c4-short', title: 'Settles short',
        explain: {
          show: (c, s) => `With the gap steady, P = Kp·e = ${sgnN(s.P)} N is the only extra push against the ${fmtN(s.load, 2)} N downdraft.`,
          derive: ['At rest (y′ = y″ = 0, F = u): hover + Kp·e − m·g − L = 0. With hover = m·g: e = L / Kp.', 'This P-only offset depends on the plant (hover bias trimmed correctly?), the load and Kp — not a universal rule. A wrong hover bias would add to it.', 'The offset shrinks as Kp grows but never reaches zero: P needs a gap to push.'],
        },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          fly({
            say: 'A steady downdraft fills this gorge. Its force is unknown. Push = 4, Brake = 2. Fly and watch where Kestrel settles.',
            objective: 'Fly once and read where it settles.',
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene(), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }] }),
            check: () => ({ ok: true, msg: 'Flown. Look at the last seconds.' }), deliver: false,
          }),
          numeric({
            say: (ctx) => `It settled ${M.finalError(ctx.lastRun.log, 2).toFixed(2)} m short. Use that gap to estimate the hidden downdraft.`,
            question: 'Estimate the downdraft force from the residual gap.',
            value: (ctx) => ctx.vars.L, tol: { rel: 0.08 }, unit: 'N',
            tolText: 'Tolerance ±8 %. Hover bias already carries Kestrel’s own weight.',
            hints: (ctx) => ['At rest, the only extra push is P = Kp × gap.', `Gap ≈ ${M.finalError(ctx.lastRun.log, 2).toFixed(3)} m, Kp = 4 N/m.`],
            solution: (ctx) => `L ≈ Kp × gap = 4 × ${M.finalError(ctx.lastRun.log, 2).toFixed(3)} ≈ ${(4 * M.finalError(ctx.lastRun.log, 2)).toFixed(2)} N (the true value was ${ctx.vars.L} N).`,
          }),
          choice({
            question: 'If the gap became zero, what would keep pushing against the wind?',
            options: [{ id: 'p', text: 'P' }, { id: 'd', text: 'D' }, { id: 'none', text: 'Nothing yet: P and D both go to zero with no gap and no motion' }],
            answer: 'none',
            feedback: (ctx, id) => (id === 'none' ? 'Exactly. We need a term that can stay non-zero when the gap is zero. That is Memory (I).' : id === 'p' ? 'P = Kp × 0 = 0.' : 'D only reacts to motion; at rest D = 0.'),
          }),
        ],
      },
      {
        id: 'c4-memory', title: 'Memory (I)',
        explain: {
          show: (c, s) => `I accumulates the gap over time: it is ${sgnN(s.I)} N now. The shaded area on the scope is the signed gap it has added up.`,
          derive: ['I[k+1] = I[k] + h·Ki·e[k]. I is stored in newtons, so it can stay at whatever force is needed while e = 0.', 'At equilibrium e = 0 and y′ = 0: hover + I − m·g − L = 0 → I = L.', 'This needs a stable loop and an achievable equilibrium (the motor must be able to supply m·g + L).'],
          numbersCase: { question: 'e = 0.30 m, Ki = 1.5 N/(m·s), h = 0.01 s, I[k] = 0.80 N. What is I[k+1]?', value: () => 0.8 + 0.01 * 1.5 * 0.3, tol: { abs: 0.0005 }, unit: 'N', digits: 4, hints: () => ['I[k+1] = I[k] + h·Ki·e[k].'], solution: () => '0.80 + 0.01 × 1.5 × 0.30 = 0.8045 N.' },
        },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          bridge({
            title: 'Area under a curve',
            say: 'Bridge: Memory adds up the gap over time — the area between the light and the trace. A small gap held for a long time adds up as much as a big gap for a short time.',
            min: 0.05, max: 1, step: 0.05, value: 0.4, sliderLabel: 'gap (m)',
            draw: (g, W, H, v) => { const T = 3; g.fillStyle = 'rgba(232,121,208,0.35)'; g.fillRect(20, H / 2 - v * 60, (W - 40), v * 60); g.strokeStyle = '#ffd27a'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(20, H / 2 - v * 60); g.lineTo(W - 20, H / 2 - v * 60); g.stroke(); g.setLineDash([]); g.strokeStyle = '#fff4e0'; g.beginPath(); g.moveTo(20, H / 2); g.lineTo(W - 20, H / 2); g.stroke(); g.fillStyle = '#fff4e0'; g.font = '12px system-ui'; g.fillText(`area = ${v.toFixed(2)} m × ${T} s = ${(v * T).toFixed(2)} m·s`, 24, H - 12); },
            check: { question: 'A gap of 0.2 m is held for 2.5 s with Ki = 2 N/(m·s). How much does I grow?', value: () => 0.2 * 2.5 * 2, tol: { abs: 0.01 }, unit: 'N', hints: () => ['ΔI = Ki × area = Ki × gap × time.'], solution: () => '2 × 0.2 × 2.5 = 1.0 N.' },
          }),
          fly({
            say: 'Memory (I) is unlocked. Same hidden downdraft. Keep Push 4 and Brake 2; choose Ki so Kestrel holds the light.',
            objective: 'Hold 2 ± 0.05 m from 6 s to 10 s · stay under the 2.40 m arch.',
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 0 }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene({ band: { half: 0.05 }, arches: [{ t0: 0.6, t1: 10, y: 2.4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 8, step: 0.25 }], areaShade: true }),
            check: (run) => { const pk = M.peak(run.log).y; const tail = run.log.filter((p) => p.t >= 6); const ok = pk < 2.4 && tail.every((p) => Math.abs(p.y - 2) <= 0.05); return { ok, msg: ok ? `Held within 5 cm from 6 s. I ended at ${sgnN(run.log.at(-1).I)} N.` : pk >= 2.4 ? `Peak ${pk.toFixed(2)} m hit the arch.` : `Final-window error ${M.finalError(run.log, 4).toFixed(3)} m.` }; },
            coach: () => ({ r1: 2, band: 0.05, ceiling: { y: 2.4, t0: 0.6 } }), record: 'control',
          }),
          numeric({
            question: 'What is the I contribution at the end of your flight?',
            value: (ctx) => ctx.lastRun.log.at(-1).I, tol: { abs: 0.06 }, unit: 'N',
            hints: () => ['Scrub to the end and read the I bar, or the scope readout.'],
            solution: (ctx, v) => `I = ${v.toFixed(2)} N.`,
            after: (ctx) => `The hidden downdraft was ${ctx.vars.L} N. At zero gap, I supplies the force that P needed a gap for.`,
          }),
        ],
      },
      {
        id: 'c4-stops', title: 'When the wind stops',
        explain: { show: (c, s) => `Stored push: I = ${sgnN(s.I)} N. Load: ${fmtN(s.load, 2)} N.`, derive: ['When the load vanishes, I still holds L newtons. That unbalanced force lifts Kestrel above the target until negative error drains I back to zero.', 'The overshoot area (above the light) must equal what I needs to unlearn: ∫e dt = −L/Ki.'] },
        beats: [
          predict({
            id: 'wind-stops', askBefore: true,
            say: 'Kestrel holds 2 m against a 2 N downdraft with Kp 4, Ki 1, Kd 2. At 8 s the wind stops.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 1 }, target: { r0: 2 }, duration: 16, init: { y: 2, I: 2, F: 11.81 }, disturbances: [{ type: 'load', F: 2, t1: 8 }] }), scene: scene({ band: { half: 0.05 } }), areaShade: true }),
            question: 'What will the stored push do after the wind stops?',
            options: [{ id: 'hold', text: 'Nothing: Kestrel stays on the light' }, { id: 'rise', text: 'Kestrel climbs above the light, then drifts back' }, { id: 'drop', text: 'Kestrel drops below the light' }],
            outcome: (run) => { const pk = M.peak(run.log, { t0: 8 }).y; const lo = M.trough(run.log, { t0: 8 }).y; return pk > 2.05 ? 'rise' : lo < 1.95 ? 'drop' : 'hold'; },
            reveal: (ctx, run) => { const pk = M.peak(run.log, { t0: 8 }); const s8 = M.at(run.log, 8); return `At 8 s I was ${s8.I.toFixed(2)} N. With nothing to push against it lifted Kestrel to ${pk.y.toFixed(2)} m at ${pk.t.toFixed(2)} s; by the end I had drained to ${run.log.at(-1).I.toFixed(2)} N.`; },
          }),
        ],
      },
      {
        id: 'c4-toomuch', title: 'Too much memory',
        explain: { show: (c, s) => `I = ${sgnN(s.I)} N. Large Ki stores push faster than the loop can use it.`, derive: ['Integral action adds phase lag (−90° at all frequencies). Too much of it erodes the damping D added, and the loop oscillates.', 'Rule of thumb for this loop: keep Ki well below Kp²/(4·(b + Kd))-ish; chapter 10 shows the real boundary with poles.'] },
        vars: (rng) => ({ L: Math.round((1.6 + rng.next() * 0.8) * 10) / 10 }),
        beats: [
          fly({
            say: 'Find a Ki that makes the same downdraft flight worse: it strikes the 2.40 m arch or keeps oscillating.',
            objective: 'Find a Ki that hits the arch or leaves a sustained oscillation.',
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Ki: 1 }, target: { r0: 2 }, duration: 12, disturbances: [{ type: 'load', F: ctx.vars.L }] }), scene: scene({ band: { half: 0.05 }, arches: [{ t0: 0.6, t1: 12, y: 2.4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 20, step: 0.5 }] }),
            check: (run) => { const pk = M.peak(run.log).y; const osc = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); const ok = pk >= 2.4 || osc.sustained; return { ok, msg: ok ? (pk >= 2.4 ? `Ki ${run.cfg.ctrl.Ki}: peak ${pk.toFixed(2)} m struck the arch.` : `Ki ${run.cfg.ctrl.Ki}: still oscillating (period ${osc.period.toFixed(2)} s).`) : `Ki ${run.cfg.ctrl.Ki} still behaves (peak ${pk.toFixed(2)} m).` }; },
            coach: () => ({ r1: 2, band: 0.05 }), deliver: false, compare: { r1: 2, band: 0.05 },
          }),
          choice({
            question: 'Why does too much Ki make it worse?',
            options: [{ id: 'late', text: 'I responds to the accumulated past, so it keeps pushing after the gap has closed and overshoots' }, { id: 'noise', text: 'I amplifies sensor noise' }, { id: 'weight', text: 'I adds weight to the drone' }],
            answer: 'late',
            feedback: (ctx, id) => (id === 'late' ? 'Yes: memory is slow to forget. A big Ki fills it quickly, and emptying it requires error of the other sign — overshoot.' : 'Look at the I trace: it keeps growing while Kestrel is already past the light.'),
          }),
        ],
      },
      {
        id: 'c4-payload', title: 'A heavier parcel',
        explain: { show: (c, s) => `Payload weight is a load the hover bias does not know about. Now P = ${sgnN(s.P)} N.`, derive: ['A payload of mass mp adds weight mp·g. With P alone the gap settles at e = mp·g / Kp (extra mass also slows the response).'] },
        vars: (rng) => ({ mp: Math.round((0.15 + rng.next() * 0.2) * 100) / 100, kp: [3, 4, 5, 6][rng.int(0, 3)] }),
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `Transfer: no wind this time, but a ${ctx.vars.mp.toFixed(2)} kg parcel. Push only, Kp = ${ctx.vars.kp} N/m, Brake 2. Predict before flying.`,
            question: 'How far below the light will Kestrel settle?',
            value: (ctx) => (ctx.vars.mp * 9.81) / ctx.vars.kp, tol: { rel: 0.1 }, unit: 'm', digits: 3,
            hints: (ctx) => ['The parcel weighs mp × g newtons.', `At rest Kp × gap must carry it: gap = ${ctx.vars.mp} × 9.81 / ${ctx.vars.kp}.`],
            solution: (ctx, v) => `${ctx.vars.mp} × 9.81 / ${ctx.vars.kp} = ${v.toFixed(3)} m.`,
          }),
          fly({
            say: 'Now fly it and check your prediction against the flight.',
            objective: 'Fly the parcel flight and compare with your prediction.',
            setup: (ctx) => ({ cfg: drone({ ctrl: { Kp: ctx.vars.kp, Kd: 2 }, params: { payload: ctx.vars.mp }, target: { r0: 2 }, duration: 10 }), scene: scene(), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }] }),
            check: (run, ctx) => ({ ok: true, msg: `Settled ${M.finalError(run.log, 2).toFixed(3)} m short; predicted ${(ctx.vars.mp * 9.81 / ctx.vars.kp).toFixed(3)} m.` }),
            deliver: false,
          }),
        ],
      },
    ],
  },
];
void pickupNote; void info; void h;
