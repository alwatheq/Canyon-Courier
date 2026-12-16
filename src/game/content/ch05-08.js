// Chapters 5–8: The long climb, Rain on the sensor, The delayed relay, The scheduled pickup.
// Practical engineering: saturation and windup, noise and derivative kick, delay and digital
// implementation, feedforward / ramps / setpoint weighting. Every check reads the flight log.

import { h, clear, fmt } from '../../ui/dom.js';
import { fly, predict, choice, numeric, segment, bridge, continueBtn } from '../../ui/beats.js';
import { drone, scene, M, flyNow, fmtN, sgnN } from './common.js';
import { cfgDiff } from '../../ui/beats.js';
import { getPath } from '../params.js';

const G = 9.81;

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
      const ui = h('div.beat-explore', {}, h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 'change'), h('th', {}, 'peak'), h('th', {}, 'behaviour'))), table), fb);
      api.ui(ui);
      const baseRun = flyNow(base);
      const off = fv.on('done', (run) => {
        clear(fb);
        const changed = spec.knobs.filter((k) => Math.abs((getPath(run.cfg, k.path) ?? 0) - (getPath(base, k.path) ?? 0)) > 1e-9);
        if (changed.length !== 1) {
          fb.append(h('p.bad', {}, changed.length ? `${changed.length} knobs differ from the baseline (${changed.map((k) => k.name).join(', ')}). Reset all but one, so the effect has a single cause.` : 'Nothing changed from the baseline. Move exactly one knob.'));
          return;
        }
        const k = changed[0];
        const res = spec.classify(run, baseRun);
        tried.set(k.name, res);
        clear(table);
        table.append(h('tr', {}, h('th', {}, 'baseline'), h('td', {}, fmt(M.peak(baseRun.log).y, 3)), h('td', {}, spec.classify(baseRun, baseRun).text)));
        for (const [name, r] of tried) table.append(h('tr', {}, h('th', {}, name), h('td', {}, fmt(r.peak, 3)), h('td', {}, r.text)));
        const left = spec.knobs.filter((kk) => !tried.has(kk.name)).map((kk) => kk.name);
        if (left.length) fb.append(h('p', {}, `Logged ${k.name} = ${fmt(getPath(run.cfg, k.path), 3)}. Reset it, then try ${left.join(', ')} on its own.`));
        else { fb.append(h('p.ok', {}, '✓ Each change tested on its own.'), h('p', {}, spec.after), continueBtn(api)); api.record('control', true); }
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
      api.objective('Find the cause. Run as few experiments as you need.');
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
      } }, `${ex.label} (${ex.cost})`));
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
          fb.append(h('p.ok', {}, `✓ ${c.text}. ${cs.why(run)}`), h('p.small', {}, used.length <= 1 ? `Experiments used: ${used.length ? used.length : 'none — you read it from the trace'} (cost ${cost}). Efficient.` : `Experiments used: ${used.length} (cost ${cost}). Could one of them alone have told you?`), continueBtn(api));
        } else fb.append(h('p.bad', {}, `✗ The evidence does not support “${c.text}”. ${used.length ? 'Look at what your experiments showed.' : 'Run an experiment that would look different for each cause.'}`));
      } }, c.text));
      api.ui(h('div.beat-diagnose', {}, h('p.q', {}, 'Experiments'), h('div.btn-grid', {}, exps), notes, h('p.q', {}, 'Your diagnosis'), h('div.options', {}, causes), fb));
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
  const marks = hd.ok ? [{ t: hd.start, label: 'hold', kind: 'hold' }] : [];
  return { ok, holdOk: hd.ok, marks, msg: ok ? `Peak after the drop ${pk.toFixed(2)} m; holding ${r2.toFixed(1)} m from ${hd.start.toFixed(2)} s. I peaked at ${Math.max(...run.log.map((p) => p.I)).toFixed(1)} N.` : pk >= ceil ? `After the target dropped, Kestrel kept climbing to ${pk.toFixed(2)} m and struck the ${ceil.toFixed(1)} m overhang. I had stored ${M.at(run.log, tDrop).I.toFixed(1)} N.` : `No 2 s hold within 15 cm of ${r2.toFixed(1)} m by ${deadline} s.` };
}

// ---- chapter 6 data ----------------------------------------------------------------------------------
const rainCfg = (o = {}) => drone({ ctrl: { Kp: 4, Kd: 2, Ki: 0, Tf: 0, dSource: 'error', ...(o.ctrl || {}) }, target: { r0: 1, steps: [{ t: 3, r: o.r2 ?? 2 }] }, init: { y: 1 }, duration: 7, sensor: { noise: o.noise ?? 0.02 }, seed: o.seed ?? 5 });
function quietCheck(run, r2 = 2) {
  const sd = M.stdIn(run.log, 'u', 1, 2.9);
  const kick = Math.max(...run.log.filter((p) => p.t >= 3 && p.t < 3.15).map((p) => p.uRaw));
  const pk = M.peak(run.log, { t0: 3 }).y;
  const hd = M.hold(run.log, r2, 0.1, 1, 6, 3);
  const fails = [];
  if (sd > 1) fails.push(`motor chatter ${sd.toFixed(2)} N (std of command 1–2.9 s, limit 1.0 N)`);
  if (kick > 20) fails.push(`a ${kick.toFixed(0)} N kick requested at the step (motor limit 20 N)`);
  if (pk >= r2 + 0.2) fails.push(`peak ${pk.toFixed(2)} m struck the arch`);
  if (!hd.ok) fails.push('no 1 s hold within 10 cm by 6 s');
  return { ok: !fails.length, holdOk: hd.ok, msg: fails.length ? fails.join('; ') + '.' : `Quiet motor (std ${sd.toFixed(2)} N), largest request at the step ${kick.toFixed(1)} N, peak ${pk.toFixed(3)} m, hold from ${hd.start.toFixed(2)} s.`, marks: hd.ok ? [{ t: hd.start, label: 'hold', kind: 'hold' }] : [] };
}

// ---- chapter 7 data ----------------------------------------------------------------------------------
const relayBase = () => drone({ ctrl: { Kp: 12, Kd: 3, Ki: 0, h: 0.01 }, target: { r0: 2 }, duration: 8 });
const bugCfg = (h, o = {}) => drone({ ctrl: { Kp: 6, Kd: 2.5, Ki: o.Ki ?? 0.02, h, bug: o.bug === undefined ? 'noH' : o.bug }, target: { r0: 2 }, duration: 10, disturbances: [{ type: 'load', F: 2 }] });
const hold2 = (run, band = 0.05, dur = 2, by = 8) => M.hold(run.log, 2, band, dur, by);

// ---- chapter 8 data ----------------------------------------------------------------------------------
const pickupCfg = ({ mp = 0.4, ff = 0, Kp = 4, Kd = 2, Ki = 1, duration = 10 } = {}) => drone({ ctrl: { Kp, Kd, Ki, ff }, target: { r0: 2 }, init: { y: 2 }, duration, schedule: [{ t: 2, path: 'params.payload', value: mp, label: `pickup ${mp.toFixed(2)} kg` }] });
// The ff slider is the feedforward the autopilot adds at the moment of pickup (scheduled with it).
const pickupMutate = (c) => { const ff = c.ctrl.ff; c.ctrl = { ...c.ctrl, ffPlan: ff, ff: 0 }; c.schedule = [...(c.schedule || []).filter((s) => s.path !== 'ctrl.ff'), { t: 2, path: 'ctrl.ff', value: ff }]; };
function withMutate(cfg, mutate) { const c = JSON.parse(JSON.stringify(cfg)); mutate(c); return c; }

export const CH05_08 = [
  {
    id: 'ch5', num: 5, title: 'The long climb', place: 'Chimney wall', skill: 'Actuator saturation, integrator windup, conditional integration and back-calculation.',
    missions: [
      {
        id: 'c5-limit', title: 'The thrust ceiling',
        explain: {
          show: (c, s) => `Requested ${fmtN(s.uRaw, 1)} N, limited to ${fmtN(s.u, 1)} N${s.sat ? ' — saturated' : ''}. Stored push I = ${sgnN(s.I, 1)} N.`,
          derive: ['While u is pinned at uMax, the loop is open: more error cannot produce more thrust.', 'Unprotected, I keeps growing at h·Ki·e per sample the whole time. Once Kestrel reaches the light, that stored push must be unwound by negative error — overshoot.', 'The stored excess when the target is reached is roughly Ki·∫e dt over the saturated climb.'],
          numbersCase: { question: 'Saturated for 4 s with an average gap of 3.5 m and Ki = 2 N/(m·s). Roughly how much does I store?', value: () => 2 * 3.5 * 4, tol: { rel: 0.05 }, unit: 'N', hints: () => ['ΔI = Ki × gap × time.'], solution: () => '2 × 3.5 × 4 = 28 N.' },
        },
        beats: [
          predict({
            id: 'climb-over', askBefore: true,
            say: 'The chimney climb is 8 m. The motors give at most 13 N; Kestrel weighs 9.81 N. The tune that holds well at low altitude: Kp 4, Ki 2, Kd 3.',
            setup: () => ({ cfg: climbCfg(), scene: climbScene() }),
            question: 'What happens at the top?',
            options: [{ id: 'clean', text: 'It settles at 8 m like a short climb' }, { id: 'over', text: 'It shoots well past 8 m before coming back' }, { id: 'short', text: 'It stops short of 8 m' }],
            outcome: (run) => { const pk = M.peak(run.log).y; return pk > 8.5 ? 'over' : pk < 7.8 ? 'short' : 'clean'; },
            reveal: (ctx, run) => { const cr = M.crossing(run.log, 8); const pk = M.peak(run.log); const s = cr ? M.at(run.log, cr.t) : null; return `Thrust was pinned for ${M.satDuration(run.log).toFixed(2)} s. When Kestrel reached 8 m${s ? ` at ${cr.t.toFixed(2)} s, I held ${s.I.toFixed(1)} N` : ''} — far more than the 0 N needed to hover. Peak ${pk.y.toFixed(2)} m at ${pk.t.toFixed(2)} s.`; },
          }),
          segment({
            question: 'Mark the stretch where the motor could not give what the autopilot asked for.',
            say: 'Look at the thrust panel: requested (dashed) above limited (solid) means saturation.',
            truth: (run) => M.satIntervals(run.log)[0],
            hints: () => ['Open the thrust panel. Saturation = requested above the 13 N line.'],
            okText: 'That is the saturated climb: the loop was open there.',
          }),
          numeric({
            question: 'How much push had I stored when Kestrel first reached 8 m?',
            value: (ctx) => { const cr = M.crossing(ctx.lastRun.log, 8); return M.at(ctx.lastRun.log, cr.t).I; }, tol: { rel: 0.06 }, unit: 'N', digits: 1,
            hints: () => ['Scrub to the first 8 m crossing and read I.'],
            solution: (ctx, v) => `I ≈ ${v.toFixed(1)} N at the first crossing.`,
            after: () => 'That stored push is windup: it was accumulated while extra error could not change the thrust, and it must be paid back as overshoot.',
          }),
        ],
      },
      {
        id: 'c5-lower', title: 'Lower the target',
        explain: {
          show: (c, s) => `Windup protection: ${c.lastRun?.cfg?.ctrl?.aw ?? '—'}. I = ${sgnN(s.I, 1)} N, command ${s.sat ? 'saturated' : 'within limits'}.`,
          derive: ['Conditional integration: skip the increment when uRaw is beyond a limit and the increment would push further beyond it. Unwinding increments are always allowed.', 'Back-calculation: I[k+1] = I[k] + h·(Ki·e + Kaw·(u − uRaw)). While saturated, u − uRaw is negative and bleeds I at rate Kaw.', 'Both keep I near the value that is useful when the loop closes again; neither changes the response when nothing saturates.'],
        },
        beats: [
          fly({
            say: 'Halfway up, the relay says the drop point moved down to 5 m. An overhang sits at 7.5 m. Same gains. Choose windup protection so Kestrel turns back in time.',
            objective: 'Target drops 8 → 5 m at 3.5 s. Stay under 7.5 m and hold 5 ± 0.15 m for 2 s by 11 s.',
            setup: () => ({ cfg: climbCfg({ target: { r0: 8, steps: [{ t: 3.5, r: 5 }] }, duration: 14 }), scene: climbScene({ arches: [{ t0: 3.5, t1: 14, y: 7.5 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, 'Kaw'], choices: ['aw'] }),
            check: (run) => lowerCheck(run, 5, 7.5, 3.5, 11),
            coach: () => ({ r1: 5, band: 0.15, ceiling: { y: 7.5, t0: 3.5 } }), record: 'control', compare: { r0: 8, r1: 5, band: 0.15 },
          }),
          choice({
            question: (ctx) => `Same gains, same climb. Why did the unprotected flight keep climbing after the target dropped?`,
            options: [{ id: 'stored', text: 'I had stored tens of newtons while saturated; it needed negative error for seconds to unwind' }, { id: 'momentum', text: 'Momentum alone: the drone was moving too fast to turn' }, { id: 'p', text: 'P was too strong' }],
            answer: 'stored',
            feedback: (ctx, id) => { const r = flyNow(climbCfg({ target: { r0: 8, steps: [{ t: 3.5, r: 5 }] }, duration: 14 })); const I = M.at(r.log, 3.5).I; return id === 'stored' ? `Yes. At the drop I was ${I.toFixed(1)} N; protected flights held only a few newtons.` : id === 'momentum' ? `Speed at 3.5 s was ${M.at(r.log, 3.5).v.toFixed(2)} m/s — the protected flights had the same speed and turned in time.` : 'P changed sign as soon as the target dropped below Kestrel.'; },
          }),
        ],
      },
      {
        id: 'c5-transfer', title: 'A different wall',
        vars: (rng) => { const r1 = 7 + rng.int(0, 1); return { uMax: Math.round((12.5 + rng.next() * 1.5) * 10) / 10, r1, r2: r1 - 3 }; },
        explain: { show: (c, s) => `Limit ${fmtN(c.vars.uMax, 1)} N. I = ${sgnN(s.I, 1)} N.`, derive: ['Windup depends on how long and how far the loop is saturated — not on the gains alone. A weaker motor or a longer climb winds up more.'] },
        beats: [
          fly({
            record: 'transfer',
            say: (ctx) => `Transfer: a new wall. Motor limit ${ctx.vars.uMax} N, climb to ${ctx.vars.r1} m, then the drop point moves to ${ctx.vars.r2} m at 3.5 s; an overhang hangs at ${ctx.vars.r2 + 4} m.`,
            objective: (ctx) => `Stay under ${ctx.vars.r2 + 4} m after the drop; hold ${ctx.vars.r2} ± 0.15 m for 2 s by 13 s.`,
            setup: (ctx) => ({ cfg: climbCfg({ uMax: ctx.vars.uMax, target: { r0: ctx.vars.r1, steps: [{ t: 3.5, r: ctx.vars.r2 }] }, duration: 16 }), scene: climbScene({ yMax: ctx.vars.r2 + 6, arches: [{ t0: 3.5, t1: 16, y: ctx.vars.r2 + 4 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, 'Kaw'], choices: ['aw'] }),
            check: (run, ctx) => lowerCheck(run, ctx.vars.r2, ctx.vars.r2 + 4, 3.5, 13),
            coach: (ctx) => ({ r1: ctx.vars.r2, band: 0.15 }),
          }),
        ],
      },
    ],
  },

  {
    id: 'ch6', num: 6, title: 'Rain on the sensor', place: 'Rain shelf', skill: 'Real motion vs noisy measurement, derivative kick, derivative source and filtering.',
    missions: [
      {
        id: 'c6-real', title: 'Gust or rain?',
        explain: {
          show: (c, s) => `True height ${fmtN(s.y, 3)} m, reading ${fmtN(s.ym, 3)} m: the reading is off by ${sgnN(s.ym - s.y, 3)} m right now.`,
          derive: ['Noise moves the reading, not the drone. A gust moves the drone, and the reading follows.', 'Raw D differentiates the reading: noise of σ metres sampled every h seconds looks like speeds of about σ·√2/h — 2.8 m/s for σ = 2 cm at h = 10 ms.'],
        },
        beats: [
          fly({
            say: 'Rain on the altimeter, and a real gust somewhere in this flight. Fly it and look at both traces.',
            objective: 'Fly once; compare the true height with the reading.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 4, Kd: 2, Tf: 0.05 }, target: { r0: 2 }, init: { y: 2 }, duration: 6, sensor: { noise: 0.02 }, disturbances: [{ type: 'gust', t: 3.1, dur: 0.5, F: 5 }], seed: 9 }), scene: scene({ time: 'storm' }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }], panels: ['height', 'thrust'], showMeasured: true }),
            check: () => ({ ok: true, msg: 'Flown. The jittering dotted trace is the reading; the solid one is where Kestrel really was.' }), deliver: false,
          }),
          segment({
            question: 'Select the stretch where Kestrel really moved — not just the reading.',
            truth: (run) => { const iv = M.intervals(run.log, (p) => Math.abs(p.y - 2) > 0.03); return iv.length ? [iv[0][0], iv.at(-1)[1]] : [3.1, 4]; },
            hints: () => ['Hide the measured trace (click its legend chip) and look at the solid true-height line.'],
            okText: 'That is the gust: the true height left the band, and the reading followed it.',
          }),
          choice({
            question: (ctx) => { const lg = ctx.lastRun.log; return `Before the gust the reading wobbled with std ${(M.stdIn(lg, 'ym', 0.5, 3) * 100).toFixed(1)} cm while the true height moved only ${(M.stdIn(lg, 'y', 0.5, 3) * 100).toFixed(2)} cm. What should the brake respond to?`; },
            options: [{ id: 'motion', text: 'Real motion — the jitter is not motion and should be filtered out' }, { id: 'all', text: 'Every change in the reading, as fast as possible' }, { id: 'none', text: 'Nothing; D is useless in rain' }],
            answer: 'motion',
            feedback: (ctx, id) => (id === 'motion' ? 'Yes. A low-pass filter on the derivative (Tf) keeps the slow, real motion and drops most of the jitter.' : id === 'all' ? 'Then the motor chatters at the noise. Look at the thrust trace.' : 'D is what kept the gust from overshooting. We only need it to ignore the jitter.'),
          }),
        ],
      },
      {
        id: 'c6-kick', title: 'The derivative kick',
        explain: {
          show: (c, s) => `D = ${sgnN(s.D, 1)} N at this sample. Source: ${c.lastRun?.cfg?.ctrl?.dSource ?? 'error'}.`,
          derive: ['D on error: Kd·de/dt. A step in the target makes e jump by Δr in one sample, so de/dt ≈ Δr/(Tf + h) for one sample: a spike, the derivative kick.', 'D on measurement: −Kd·dyₘ/dt. The target does not appear, so a target step causes no spike; D still opposes real motion.', 'For disturbances (target constant) the two are identical: de/dt = −dyₘ/dt.'],
          numbersCase: { question: 'D on error, Kd = 2 N·s/m, Tf = 0.02 s, h = 0.01 s. The target jumps 1 m. Size of the first D sample?', value: () => 2 * 1 / 0.03, tol: { rel: 0.03 }, unit: 'N', hints: () => ['ê̇ = (Tf·ê̇[k−1] + Δe)/(Tf + h) with ê̇[k−1] ≈ 0.'], solution: () => '2 × 1 / 0.03 ≈ 66.7 N.' },
        },
        beats: [
          predict({
            id: 'kick',
            say: 'Dry air now. Kestrel holds 1 m. In a moment the light jumps to 2 m. The brake acts on the error, filtered with Tf = 0.02 s.',
            setup: () => ({ cfg: rainCfg({ noise: 0, ctrl: { Tf: 0.02 } }), scene: scene({ yMin: 0, yMax: 2.6 }), panels: ['height', 'terms', 'thrust'] }),
            freeze: (log) => log.length > 1 && log.at(-1).r > log.at(-2).r,
            question: 'The light just jumped up. What does D do in the next sample?',
            options: [{ id: 'kick', text: 'A big upward spike' }, { id: 'down', text: 'A downward push' }, { id: 'none', text: 'Almost nothing — Kestrel has not moved yet' }],
            outcome: (run) => { const i = run.log.findIndex((p) => p.t >= 3); return run.log[i].D > 5 ? 'kick' : run.log[i].D < -5 ? 'down' : 'none'; },
            reveal: (ctx, run) => { const i = run.log.findIndex((p) => p.t >= 3); return `D jumped to ${run.log[i].D.toFixed(1)} N; the requested thrust was ${run.log[i].uRaw.toFixed(1)} N against a 20 N motor limit. Kestrel had not moved: this spike came from the target, not from motion.`; },
          }),
          predict({
            id: 'kick-meas', askBefore: true,
            say: 'Same step, but now the brake acts on the measurement: D = −Kd·(rate of change of the reading).',
            setup: () => ({ cfg: rainCfg({ noise: 0, ctrl: { Tf: 0.02, dSource: 'measurement' } }), scene: scene({ yMin: 0, yMax: 2.6 }), panels: ['height', 'terms', 'thrust'] }),
            question: 'What does D do the instant the light jumps?',
            options: [{ id: 'kick', text: 'The same spike' }, { id: 'none', text: 'Nothing until Kestrel starts to move; then it brakes the climb' }, { id: 'down', text: 'A big downward spike' }],
            outcome: (run) => { const i = run.log.findIndex((p) => p.t >= 3); return run.log[i].D > 5 ? 'kick' : run.log[i].D < -5 ? 'down' : 'none'; },
            reveal: (ctx, run) => { const i = run.log.findIndex((p) => p.t >= 3); const mn = Math.min(...run.log.filter((p) => p.t > 3).map((p) => p.D)); return `At the step D = ${run.log[i].D.toFixed(2)} N. As Kestrel climbed, D went down to ${mn.toFixed(1)} N, braking real motion. For a gust the two sources would act identically.`; },
          }),
        ],
      },
      {
        id: 'c6-quiet', title: 'A quiet motor',
        explain: {
          show: (c, s) => `D = ${sgnN(s.D, 2)} N. Filter Tf = ${fmtN(c.lastRun?.cfg?.ctrl?.Tf ?? 0, 2)} s passes motion slower than about ${c.lastRun?.cfg?.ctrl?.Tf ? fmtN(1 / (2 * Math.PI * c.lastRun.cfg.ctrl.Tf), 1) : '∞'} Hz.`,
          derive: ['The filtered derivative v̂[k] = (Tf·v̂[k−1] + yₘ[k] − yₘ[k−1])/(Tf + h) is a first-order low-pass with corner 1/(2π·Tf) Hz on the speed estimate.', 'A longer Tf removes more noise but delays the speed estimate, so D brakes later — too long and the overshoot returns.'],
        },
        beats: [
          fly({
            say: 'Rain again (σ = 2 cm) and the light jumps from 1 m to 2 m at 3 s. The motor technician wants it quiet and the vial wants no kick — but the arch at 2.2 m and the deadline still apply.',
            objective: 'Command std ≤ 1 N before the step · no request above 20 N at the step · peak < 2.2 m · hold ±10 cm for 1 s by 6 s.',
            setup: () => ({ cfg: rainCfg(), scene: scene({ time: 'storm', yMin: 0, yMax: 2.6, arches: [{ t0: 3, t1: 7, y: 2.2 }], deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', min: 1, max: 3, step: 0.25 }, { id: 'Tf', min: 0, max: 0.2, step: 0.01 }], choices: ['dSource'], showMeasured: true }),
            check: (run) => quietCheck(run), coach: () => ({ r0: 1, r1: 2, band: 0.1 }), record: 'control', compare: { r0: 1, r1: 2 },
          }),
        ],
      },
      {
        id: 'c6-transfer', title: 'Heavier rain',
        vars: (rng) => ({ sigma: Math.round((0.01 + rng.next() * 0.02) * 1000) / 1000, kd: [1.5, 2, 2.5][rng.int(0, 2)] }),
        explain: { show: (c, s) => `σ = ${fmtN(c.vars.sigma * 100, 1)} cm.`, derive: ['With no filter, v̂ = Δyₘ/h. For independent noise samples Δyₘ has std σ·√2, so D has std ≈ Kd·σ·√2/h. P adds a little more (Kp·σ).'] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `Transfer: new rain, σ = ${(ctx.vars.sigma * 100).toFixed(1)} cm. No filter (Tf = 0), D on measurement, Kd = ${ctx.vars.kd} N·s/m, Kp = 4, h = 0.01 s, Kestrel hovering.`,
            question: 'Predict the standard deviation of the motor command while hovering.',
            value: (ctx) => M.stdIn(flyNow(drone({ ctrl: { Kp: 4, Kd: ctx.vars.kd, Tf: 0, dSource: 'measurement' }, target: { r0: 2 }, init: { y: 2 }, duration: 4, sensor: { noise: ctx.vars.sigma }, seed: 11 })).log, 'u', 0.5, 4),
            tol: { rel: 0.15 }, unit: 'N', tolText: 'Checked against a 3.5 s flight; tolerance ±15 %.',
            hints: (ctx) => ['Noise σ in each reading; the difference of two readings has std σ√2.', `D std ≈ Kd·σ·√2/h = ${ctx.vars.kd} × ${ctx.vars.sigma} × 1.414 / 0.01.`],
            solution: (ctx, v) => `Kd·σ·√2/h = ${(ctx.vars.kd * ctx.vars.sigma * Math.SQRT2 / 0.01).toFixed(2)} N; the flight measured ${v.toFixed(2)} N (P and the motor add a little).`,
          }),
        ],
      },
    ],
  },

  {
    id: 'ch7', num: 7, title: 'The delayed relay', place: 'Relay tower', skill: 'Motor lag, transport delay, sample period, resolution; one digital PID update by hand; the missing-h repair.',
    missions: [
      {
        id: 'c7-four', title: 'Four kinds of slow',
        explain: {
          show: (c, s) => `Delivered ${fmtN(s.F, 2)} N vs commanded ${fmtN(s.u, 2)} N: the motor is ${fmtN(s.u - s.F, 2)} N behind.`,
          derive: ['Motor lag τ: thrust approaches the command exponentially — a phase lag that grows with frequency but never exceeds 90°.', 'Transport delay θ: the command arrives θ seconds late, unchanged — a phase lag of ω·θ radians that grows without bound.', 'Sample period h: the command is held for h seconds; on average that acts like a delay of h/2.', 'Resolution q: the reading moves in steps of q; small motions are invisible, so the loop hunts around the target.'],
        },
        beats: [
          explore({
            say: 'This tune (Kp 12, Kd 3) holds 2 m crisply. The relay engineer offers four ways a real system is slower than the ideal. Try each on its own.',
            objective: 'Change one knob at a time: motor lag, relay delay, sample period, sensor resolution.',
            base: relayBase, scene: scene({ time: 'day', yMax: 3.4 }),
            knobs: [
              { name: 'motor lag', path: 'params.tau', param: { id: 'tau', min: 0.08, max: 0.4, step: 0.02 }, test: 0.3 },
              { name: 'relay delay', path: 'actuator.delay', param: { id: 'delay', min: 0, max: 0.2, step: 0.01 }, test: 0.12 },
              { name: 'sample period', path: 'ctrl.h', param: { id: 'h', min: 0.01, max: 0.15, step: 0.01 }, test: 0.12 },
              { name: 'sensor resolution', path: 'sensor.res', param: { id: 'res', min: 0, max: 0.2, step: 0.01 }, test: 0.15 },
            ],
            classify: (run) => {
              const o = M.oscillation(run.log, 2, { t0: 1, minAmp: 0.02 }); const tail = M.stdIn(run.log, 'y', 6, 8); const os = M.overshoot(run.log, 0, 2); const fe = M.finalError(run.log, 1);
              const amp = (M.peak(run.log, { t0: 5 }).y - M.trough(run.log, { t0: 5 }).y) / 2;
              const text = o.sustained ? `keeps oscillating ±${(amp * 100).toFixed(0)} cm, period ${o.period.toFixed(2)} s`
                : o.ratio !== null ? `rings: each swing ≈ ${(o.ratio * 100).toFixed(0)} % of the last, period ${o.period.toFixed(2)} s`
                : tail > 0.004 ? `never still: wanders ±${(tail * 100).toFixed(1)} cm around the light`
                : Math.abs(fe) > 0.01 ? `overshoot ${os.toFixed(0)} %, then rests ${(Math.abs(fe) * 100).toFixed(1)} cm ${fe > 0 ? 'below' : 'above'} the light`
                : `overshoot ${os.toFixed(0)} %, settles`;
              return { peak: M.peak(run.log).y, text };
            },
            after: 'Each one delays the loop’s reaction. Delay is the most dangerous: its phase lag keeps growing with frequency. Resolution is different: it hides small errors, so the loop hunts.',
          }),
        ],
      },
      {
        id: 'c7-hand', title: 'One update by hand',
        explain: {
          show: (c, s) => `uRaw = hover + P + I + D = ${fmtN(s.hover, 2)} + ${fmtN(s.P, 3)} + ${fmtN(s.I, 3)} + ${fmtN(s.D, 3)} = ${fmtN(s.uRaw, 3)} N.`,
          derive: ['The code that runs each sample:', 'e = r − yₘ;  P = Kp·e;  v̂ = (Tf·v̂_prev + yₘ − yₘ_prev)/(Tf + h);  D = −Kd·v̂;  uRaw = hover + P + I + D;  u = clamp(uRaw, uMin, uMax);  I = I + h·Ki·e.', 'Note the order: the I used now is the one stored last sample; the update for next time happens after u is computed.'],
        },
        vars: (rng) => ({ t: Math.round((0.3 + rng.next() * 0.6) * 100) / 100 }),
        beats: [
          numeric({
            say: (ctx) => 'The relay logs every sample. Work out one controller update yourself from the logged values — then the sim checks it against what actually flew.',
            prepare: (ctx, api) => {
              const cfg = drone({ ctrl: { Kp: 6, Ki: 1.5, Kd: 2.5, Tf: 0.05, h: 0.02 }, target: { r0: 2 }, duration: 3 });
              const run = flyNow(cfg); const i = Math.round(ctx.vars.t / 0.02); ctx.store.hand = { s: run.log[i], p: run.log[i - 1], cfg };
              if (api.fv?.setup) { api.fv.setup({ cfg, scene: scene(), panels: ['height', 'terms', 'thrust'] }); api.fv.session.completeNow?.(); api.fv.session.scrub(i); }
            },
            question: (ctx) => { const { s, p } = ctx.store.hand; return `At t = ${s.t.toFixed(2)} s: r = 2.000 m, yₘ = ${s.ym.toFixed(4)} m, previous yₘ = ${p.ym.toFixed(4)} m, previous v̂ = ${p.vhat.toFixed(4)} m/s, stored I = ${s.I.toFixed(4)} N. Kp = 6, Ki = 1.5, Kd = 2.5, Tf = 0.05 s, h = 0.02 s, hover bias 9.81 N, limits 0–20 N. What thrust u does the controller command?`; },
            value: (ctx) => ctx.store.hand.s.u, tol: { abs: 0.05 }, unit: 'N', digits: 3,
            hints: (ctx) => { const { s, p } = ctx.store.hand; return [`e = 2 − ${s.ym.toFixed(4)} = ${s.e.toFixed(4)} m, P = 6 × e = ${s.P.toFixed(3)} N.`, `v̂ = (0.05 × ${p.vhat.toFixed(4)} + ${s.ym.toFixed(4)} − ${p.ym.toFixed(4)}) / 0.07 = ${s.vhat.toFixed(4)} m/s, D = −2.5 × v̂ = ${s.D.toFixed(3)} N.`]; },
            solution: (ctx) => { const { s } = ctx.store.hand; return `uRaw = 9.81 + ${s.P.toFixed(3)} + ${s.I.toFixed(3)} + (${s.D.toFixed(3)}) = ${s.uRaw.toFixed(3)} N → u = ${s.u.toFixed(3)} N${s.sat ? ' (clamped)' : ''}.`; },
            after: (ctx) => `The flight log says u = ${ctx.store.hand.s.u.toFixed(4)} N. Next sample I becomes ${(ctx.store.hand.s.I + 0.02 * 1.5 * ctx.store.hand.s.e).toFixed(4)} N.`,
          }),
        ],
      },
      {
        id: 'c7-delay', title: 'A stable tune starts to swing',
        explain: {
          show: (c, s) => `Relay delay ${fmtN(c.lastRun?.cfg?.actuator?.delay ?? 0, 2)} s.`,
          derive: ['A delay θ adds phase lag ω·θ at frequency ω without changing gain. If the loop had a phase margin φ at crossover ωc, a delay larger than φ/ωc (φ in radians) makes it unstable.', 'Lower gains lower ωc, which buys back phase: that is why detuning cures delay-induced oscillation (chapter 11 measures this).'],
        },
        beats: [
          predict({
            id: 'delay-swing', askBefore: true,
            say: 'The crisp tune (Kp 12, Kd 3) again — but the new relay adds 0.15 s of delay between the autopilot and the motors.',
            setup: () => ({ cfg: { ...relayBase(), actuator: { delay: 0.15 } }, scene: scene({ yMax: 3.6 }) }),
            question: 'What will the delay do?',
            options: [{ id: 'same', text: 'Nothing visible: it is only 0.15 s' }, { id: 'ring', text: 'More overshoot, but it still settles' }, { id: 'osc', text: 'It swings and keeps swinging' }],
            outcome: (run) => { const o = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); return o.sustained ? 'osc' : M.peak(run.log).y > 2.35 ? 'ring' : 'same'; },
            reveal: (ctx, run) => { const o = M.oscillation(run.log, 2, { t0: 2, minAmp: 0.03 }); return `Peak ${M.peak(run.log).y.toFixed(2)} m${o.period ? `, swinging with period ${o.period.toFixed(2)} s (successive peaks ratio ${o.ratio.toFixed(2)})` : ''}. Without the delay the same tune peaked at ${M.peak(flyNow(relayBase()).log).y.toFixed(2)} m.`; },
          }),
          choice({
            question: 'Why does a delay turn a stable tune into a swinging one?',
            options: [{ id: 'late', text: 'Corrections arrive late, so they push in phase with the motion instead of against it at the swing frequency' }, { id: 'weaker', text: 'The delay makes the motor weaker' }, { id: 'noise', text: 'The delay adds noise' }],
            answer: 'late',
            feedback: (ctx, id) => (id === 'late' ? 'Yes. The swing period is about 1.5 s; 0.15 s is a tenth of it — 36° of extra lag at exactly the frequency where the margin was thin.' : 'Look at the thrust trace: delivered thrust has the same size, just later.'),
          }),
          fly({
            say: 'Retune for the delayed relay. 0.10 s delay stays. Find gains that settle again.',
            objective: 'Relay delay 0.10 s · peak < 2.35 m · hold 2 ± 0.1 m for 1 s by 4 s.',
            setup: () => ({ cfg: { ...relayBase(), actuator: { delay: 0.1 } }, scene: scene({ yMax: 3.4, arches: [{ t0: 0.5, t1: 8, y: 2.35 }], deadline: 4 }), params: [{ id: 'Kp', min: 2, max: 16, step: 1 }, { id: 'Kd', min: 0, max: 6, step: 0.5 }] }),
            check: (run) => { const pk = M.peak(run.log).y; const hd = M.hold(run.log, 2, 0.1, 1, 4); const ok = pk < 2.35 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? `Peak ${pk.toFixed(3)} m, hold from ${hd.start.toFixed(2)} s — with the delay still there.` : pk >= 2.35 ? `Peak ${pk.toFixed(2)} m struck the arch.` : 'No 1 s hold by 4 s.', marks: hd.ok ? [{ t: hd.start, label: 'hold', kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 2, band: 0.1, ceiling: { y: 2.35, t0: 0.5 } }), record: 'control', compare: { r1: 2 },
          }),
        ],
      },
      {
        id: 'c7-repair', title: 'Repair the relay code',
        explain: {
          show: (c, s) => `I = ${sgnN(s.I, 2)} N.`,
          derive: ['A correct integral update is I += h·Ki·e: the area of one sample strip is (gap) × (h seconds).', 'Without h, I grows Ki·e per sample — 1/h times too fast, and the effective Ki depends on the update rate. The bug hides when the gains were tuned at one h; it appears when h changes.', 'The same check works for any digital controller: change h; a correct implementation behaves (nearly) the same.'],
        },
        vars: (rng) => ({ hT: [0.005, 0.02, 0.04][rng.int(0, 2)] }),
        beats: [
          predict({
            id: 'noh', askBefore: true,
            say: 'The relay software holds 2 m against a 2 N downdraft. It was tuned on the bench at h = 0.01 s (Ki entered as 0.02). The new processor runs 4× faster: h = 0.0025 s. Same code, same numbers.',
            setup: () => ({ cfg: bugCfg(0.0025), scene: scene({ yMax: 3.6 }) }),
            question: 'What changes when the controller runs faster?',
            options: [{ id: 'same', text: 'Nothing — same gains, same flight' }, { id: 'better', text: 'A little better: faster sampling is always better' }, { id: 'worse', text: 'Much worse: big overshoot' }],
            outcome: (run) => { const pk = M.peak(run.log).y; const base = M.peak(flyNow(bugCfg(0.01)).log).y; return pk > base + 0.3 ? 'worse' : pk < base - 0.05 ? 'better' : 'same'; },
            reveal: (ctx, run) => `Peak ${M.peak(run.log).y.toFixed(2)} m at h = 0.0025 s versus ${M.peak(flyNow(bugCfg(0.01)).log).y.toFixed(2)} m at h = 0.01 s. A correct PID barely notices the change (${M.peak(flyNow(bugCfg(0.01, { bug: null, Ki: 2 })).log).y.toFixed(2)} m vs ${M.peak(flyNow(bugCfg(0.0025, { bug: null, Ki: 2 })).log).y.toFixed(2)} m). Something in the code depends on h.`,
          }),
          choice({
            question: 'Here is the shipped update. Which line is wrong?',
            options: [
              { id: 'e', text: 'e = r − ym' }, { id: 'p', text: 'P = Kp * e' },
              { id: 'd', text: 'vhat = (Tf*vhat + ym − ymPrev) / (Tf + h);  D = −Kd * vhat' },
              { id: 'i', text: 'I = I + Ki * e' },
            ],
            answer: 'i',
            feedback: (ctx, id) => (id === 'i' ? 'Yes: the integral must add the area of one sample strip, h·Ki·e. Without h, I grows 1/h times too fast — 400× at h = 0.0025 s, 100× on the bench.' : id === 'd' ? 'The derivative divides by (Tf + h): it already accounts for the sample period.' : 'That line has no time in it, and needs none.'),
          }),
          numeric({
            question: 'With the bug, at h = 0.0025 s, the code’s Ki = 0.02 acts like what physical Ki?',
            value: () => 0.02 / 0.0025, tol: { rel: 0.02 }, unit: 'N/(m·s)',
            hints: () => ['Buggy: ΔI = Ki·e per sample. Correct: ΔI = h·Ki_phys·e. Set them equal.'],
            solution: () => 'Ki_phys = Ki / h = 0.02 / 0.0025 = 8 N/(m·s). On the bench (h = 0.01) it was 2.',
          }),
          fly({
            say: 'The line is repaired: I += h·Ki·e. Now Ki has physical units, N/(m·s). Choose it for the fast processor.',
            objective: 'Repaired code, h = 0.0025 s · peak < 2.3 m · hold 2 ± 0.05 m for 2 s by 8 s.',
            setup: () => ({ cfg: bugCfg(0.0025, { bug: null, Ki: 0.02 }), scene: scene({ band: { half: 0.05 }, yMax: 3, arches: [{ t0: 0.5, t1: 10, y: 2.3 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'Ki', min: 0, max: 10, step: 0.25 }], areaShade: true }),
            check: (run) => { const pk = M.peak(run.log).y; const hd = hold2(run); const ok = pk < 2.3 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? `Held from ${hd.start.toFixed(2)} s; I settled at ${run.log.at(-1).I.toFixed(2)} N (the 2 N downdraft).` : pk >= 2.3 ? `Peak ${pk.toFixed(2)} m.` : `Final-window error ${M.finalError(run.log, 1).toFixed(3)} m: not enough memory to cancel the downdraft in time.`, marks: hd.ok ? [{ t: hd.start, label: 'hold', kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 2, band: 0.05 }), record: 'control',
          }),
          numeric({
            record: 'transfer',
            say: (ctx) => `Transfer: another relay still runs the unrepaired code with Ki entered as 0.02, but at h = ${ctx.vars.hT} s.`,
            question: (ctx) => `What physical Ki does that relay actually apply at h = ${ctx.vars.hT} s?`,
            value: (ctx) => 0.02 / ctx.vars.hT, tol: { rel: 0.03 }, unit: 'N/(m·s)',
            hints: () => ['Ki_phys = Ki_code / h.'],
            solution: (ctx, v) => `0.02 / ${ctx.vars.hT} = ${v.toFixed(2)} N/(m·s).`,
            after: (ctx) => { const r = flyNow(bugCfg(ctx.vars.hT)); return `Its flight: peak ${M.peak(r.log).y.toFixed(2)} m, final-window error ${M.finalError(r.log, 1).toFixed(3)} m — ${0.02 / ctx.vars.hT > 2 ? 'too much memory' : 'too little memory'} compared with the bench.`; },
          }),
        ],
      },
    ],
  },

  {
    id: 'ch8', num: 8, title: 'The scheduled pickup', place: 'Market ledge', skill: 'Feedforward from a known payload, its limits, setpoint ramps and proportional setpoint weighting.',
    missions: [
      {
        id: 'c8-pickup', title: 'A parcel on schedule',
        explain: {
          show: (c, s) => `Feedforward ${fmtN(s.ff, 2)} N, I ${sgnN(s.I, 2)} N, payload ${fmtN(s.payload, 2)} kg.`,
          derive: ['Feedforward adds the force you can predict, at the moment you can predict it: here the parcel weight mp·g, added at pickup.', 'Feedback (P, I, D) then only has to correct what the prediction got wrong. With a perfect estimate, I stays near zero.', 'Hover bias (empty-drone weight) and payload feedforward are kept separate, so a wrong payload estimate never corrupts the hover trim.'],
        },
        beats: [
          fly({
            say: 'At 2 s Kestrel hooks a 0.40 kg parcel at the market ledge. The schedule is known. Feedback alone sags; add a feedforward step at the pickup.',
            objective: 'Stay within 2 ± 0.1 m through the pickup (feedback gains fixed).',
            setup: () => ({ cfg: pickupCfg(), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 10, y: 1.9 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'ff', min: 0, max: 6, step: 0.1, label: 'Feedforward at pickup' }], panels: ['height', 'terms', 'thrust'], mutate: pickupMutate }),
            check: (run) => { const lo = M.trough(run.log, { t0: 2 }).y, hi = M.peak(run.log, { t0: 2 }).y; const ok = lo > 1.9 && hi < 2.1; return { ok, msg: ok ? `Range after pickup ${lo.toFixed(3)}–${hi.toFixed(3)} m. I ended at ${run.log.at(-1).I.toFixed(2)} N: feedback had little left to do.` : lo <= 1.9 ? `Sagged to ${lo.toFixed(3)} m. I had to build ${run.log.at(-1).I.toFixed(2)} N after the fact.` : `Rose to ${hi.toFixed(3)} m: the feedforward is larger than the parcel weight.` }; },
            coach: () => ({ r1: 2, band: 0.1 }), record: 'control',
          }),
          predict({
            id: 'ff-wrong', askBefore: true,
            say: (ctx) => 'Next day the clerk writes 0.40 kg again, but the parcel is heavier. The feedforward still adds 0.40 kg × 9.81 = 3.92 N at pickup.',
            setup: (ctx) => ({ cfg: withMutate(pickupCfg({ mp: ctx.vars.mpTrue, ff: 3.92, duration: 12 }), pickupMutate), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 12, y: 1.9 }] }), panels: ['height', 'terms'] }),
            question: 'What happens after the pickup?',
            options: [{ id: 'fine', text: 'Nothing — feedforward handles it' }, { id: 'recover', text: 'It sags, then feedback (I) slowly brings it back' }, { id: 'stay', text: 'It sags and stays low for good' }],
            outcome: (run) => { const lo = M.trough(run.log, { t0: 2 }).y; return lo > 1.95 ? 'fine' : Math.abs(M.finalError(run.log, 1)) < 0.06 ? 'recover' : 'stay'; },
            reveal: (ctx, run) => `The real parcel was ${ctx.vars.mpTrue.toFixed(2)} kg. Kestrel sagged to ${M.trough(run.log, { t0: 2 }).y.toFixed(3)} m; I then grew to ${run.log.at(-1).I.toFixed(2)} N ≈ the unpredicted ${((ctx.vars.mpTrue - 0.4) * G).toFixed(2)} N. Feedforward only ever adds what you told it.`,
          }),
          choice({
            question: 'What can feedforward never correct?',
            options: [{ id: 'unknown', text: 'Anything it was not told about: estimate errors and unexpected loads' }, { id: 'known', text: 'The known parcel weight' }, { id: 'fast', text: 'Fast changes' }],
            answer: 'unknown',
            feedback: (ctx, id) => (id === 'unknown' ? 'Right. It acts on the plan, not on the measurement. Only feedback sees what actually happened — so you need both.' : 'The known weight is exactly what it handles best.'),
          }),
        ],
        vars: (rng) => ({ mpTrue: Math.round((0.5 + rng.next() * 0.1) * 100) / 100 }),
      },
      {
        id: 'c8-ramp', title: 'Gentle with the vial',
        explain: {
          show: (c, s) => `Shaped target ${fmtN(s.rEff, 3)} m, raw target ${fmtN(s.r, 2)} m. Acceleration ${sgnN(s.a, 2)} m/s².`,
          derive: ['A ramp limits how fast the target the controller sees can move: rEff slews toward r at ṙmax.', 'Following a ramp needs only a gentle acceleration at its start and end. A step asks for everything at once — and saturation or overshoot follows.', 'The ramp changes only the reference path: a gust is rejected exactly as before.'],
        },
        beats: [
          fly({
            say: 'A fragile vaccine must climb from the floor to 3 m. Its limit: 1.6 m/s² of acceleration. The tune is fine for disturbances; shape the target instead.',
            objective: 'Peak acceleration ≤ 1.6 m/s² · peak < 3.3 m · hold 3 ± 0.1 m for 1 s by 6 s.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 6, Kd: 3, Ki: 0, ramp: 0 }, target: { r0: 3 }, duration: 8 }), scene: scene({ yMax: 3.8, arches: [{ t0: 0.5, t1: 8, y: 3.3 }], deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Kd', locked: true }, { id: 'ramp', min: 0, max: 3, step: 0.1 }], panels: ['height', 'thrust'] }),
            check: (run) => { const a = M.peakAccel(run.log); const pk = M.peak(run.log).y; const hd = M.hold(run.log, 3, 0.1, 1, 6); const ok = a <= 1.6 && pk < 3.3 && hd.ok; return { ok, holdOk: hd.ok, msg: ok ? `Peak acceleration ${a.toFixed(2)} m/s², hold from ${hd.start.toFixed(2)} s.` : a > 1.6 ? `Peak acceleration ${a.toFixed(2)} m/s² — the vial cracked.` : pk >= 3.3 ? `Peak ${pk.toFixed(2)} m.` : 'Too slow: no 1 s hold by 6 s.', marks: hd.ok ? [{ t: hd.start, label: 'hold', kind: 'hold' }] : [] }; },
            coach: () => ({ r1: 3, band: 0.1 }), record: 'control', compare: { r1: 3 },
          }),
        ],
      },
      {
        id: 'c8-weight', title: 'Setpoint weight',
        explain: {
          show: (c, s) => `P = Kp·(b·r − yₘ) = ${sgnN(s.P, 2)} N.`,
          derive: ['With setpoint weight b, P = Kp·(b·r − yₘ). For a gust (r constant), the P term changes by −Kp·Δyₘ whatever b is: disturbance rejection is untouched.', 'For a target step, P jumps only by Kp·b·Δr, so the initial push is softer and the overshoot driven by I is smaller.', 'b < 1 leaves a constant P offset at rest, which I absorbs; that makes the final approach slower.'],
        },
        beats: [
          predict({
            id: 'b-gust', askBefore: true,
            say: 'This tune (Kp 8, Ki 3, Kd 3) rejects gusts well but overshoots 20 % on a target step. We will lower the setpoint weight b from 1.0 to 0.5. A 4 N gust arrives at 12 s.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 3, bw: 0.5 }, target: { r0: 1, steps: [{ t: 1, r: 2 }] }, init: { y: 1 }, duration: 16, disturbances: [{ type: 'gust', t: 12, dur: 0.4, F: 4 }] }), scene: scene({ yMin: 0.4, yMax: 2.6 }), panels: ['height', 'terms'] }),
            question: 'How does the lower weight change the gust response?',
            options: [{ id: 'same', text: 'Not at all' }, { id: 'worse', text: 'Bigger dip' }, { id: 'better', text: 'Smaller dip' }],
            outcome: (run) => {
              const base = run.cfg; const ng = JSON.parse(JSON.stringify(base)); ng.disturbances = [];
              const dip = (cfgB) => { const a = flyNow(cfgB).log, b = flyNow({ ...JSON.parse(JSON.stringify(cfgB)), disturbances: [] }).log; return Math.max(...a.map((p, i) => Math.abs(p.y - b[i].y))); };
              const d05 = dip(base), d1 = dip({ ...JSON.parse(JSON.stringify(base)), ctrl: { ...base.ctrl, bw: 1 } });
              return Math.abs(d05 - d1) < 0.002 ? 'same' : d05 > d1 ? 'worse' : 'better';
            },
            reveal: (ctx, run) => { const base = run.cfg; const dip = (c) => { const a = flyNow(c).log, b = flyNow({ ...c, disturbances: [] }).log; return Math.max(...a.map((p, i) => Math.abs(p.y - b[i].y))); }; return `The gust pushed Kestrel ${(dip(base) * 100).toFixed(2)} cm off its path with b = 0.5 and ${(dip({ ...base, ctrl: { ...base.ctrl, bw: 1 } }) * 100).toFixed(2)} cm with b = 1 (each compared with the same flight without the gust). Overshoot on the step: ${M.overshoot(run.log, 1, 2, 1).toFixed(1)} % vs ${M.overshoot(flyNow({ ...base, ctrl: { ...base.ctrl, bw: 1 } }).log, 1, 2, 1).toFixed(1)} %.`; },
          }),
          fly({
            say: 'Your turn: soften the target response with b. The gains stay, so the gust recovery stays too.',
            objective: 'Step 1 → 2 m at 1 s · overshoot ≤ 8 % · settle within ±10 cm by 6 s.',
            setup: () => ({ cfg: drone({ ctrl: { Kp: 8, Kd: 3, Ki: 3, bw: 1 }, target: { r0: 1, steps: [{ t: 1, r: 2 }] }, init: { y: 1 }, duration: 12 }), scene: scene({ yMin: 0.4, yMax: 2.6, deadline: 6 }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'bw', min: 0, max: 1, step: 0.05 }] }),
            check: (run) => { const os = M.overshoot(run.log, 1, 2, 1); const st = M.settling(run.log, 2, 0.1, { t0: 1, window: 1 }); const ok = os <= 8 && st.settled && st.t <= 6; return { ok, msg: ok ? `Overshoot ${os.toFixed(1)} %, settled by ${st.t.toFixed(2)} s.` : os > 8 ? `Overshoot ${os.toFixed(1)} %.` : `Settles ${st.settled ? `at ${st.t.toFixed(2)} s` : 'never'} — too slow (b too low leaves I to do the work).` }; },
            coach: () => ({ r0: 1, r1: 2, band: 0.1 }), record: 'control', compare: { r0: 1, r1: 2 },
          }),
        ],
      },
      {
        id: 'c8-transfer', title: 'Another parcel',
        vars: (rng) => ({ mp: Math.round((0.25 + rng.next() * 0.35) * 100) / 100 }),
        explain: { show: (c, s) => `Payload ${fmtN(s.payload, 2)} kg.`, derive: ['Feedforward for a known payload: uff = mp·g, scheduled at pickup.'] },
        beats: [
          numeric({
            record: 'transfer',
            say: (ctx) => `Transfer: the next parcel is ${ctx.vars.mp.toFixed(2)} kg, picked up at 2 s.`,
            question: 'What feedforward should be scheduled at the pickup?',
            value: (ctx) => ctx.vars.mp * G, tol: { rel: 0.04 }, unit: 'N',
            hints: () => ['The parcel’s weight is mp × g.'],
            solution: (ctx, v) => `${ctx.vars.mp} × 9.81 = ${v.toFixed(2)} N.`,
          }),
          fly({
            say: 'Fly it with your number.',
            objective: 'Stay within 2 ± 0.1 m through the pickup.',
            setup: (ctx) => ({ cfg: pickupCfg({ mp: ctx.vars.mp }), scene: scene({ band: { half: 0.1 }, floors: [{ t0: 2, t1: 10, y: 1.9 }] }), params: [{ id: 'Kp', locked: true }, { id: 'Ki', locked: true }, { id: 'Kd', locked: true }, { id: 'ff', min: 0, max: 8, step: 0.1, label: 'Feedforward at pickup' }], mutate: pickupMutate }),
            check: (run) => { const lo = M.trough(run.log, { t0: 2 }).y, hi = M.peak(run.log, { t0: 2 }).y; const ok = lo > 1.9 && hi < 2.1; return { ok, msg: `Range after pickup ${lo.toFixed(3)}–${hi.toFixed(3)} m.` }; },
            coach: () => ({ r1: 2, band: 0.1 }),
          }),
        ],
      },
    ],
  },
];
void bridge; void cfgDiff;
