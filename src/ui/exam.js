// Final exam screen — defend your design. Built on the mission screen (canyon + keeper card), with
// custom stages. All grading is in src/game/exam.js and uses real flights of the winch model.

import { h, clear, fmt, announce } from './dom.js';
import { MissionScreen } from './mission.js';
import { ParamPanel } from './controls.js';
import { continueBtn } from './beats.js';
import { audio } from './audio.js';
import { PAL } from './flightview.js';
import * as X from '../game/exam.js';

const CH = { id: 'exam', num: null, title: 'Final exam — defend your design' };
const DESIGN_PARAMS = [
  { id: 'Kp', unit: 'N·m/m', max: 30, step: 0.25, help: 'Torque per metre of height error.' },
  { id: 'Ki', unit: 'N·m/(m·s)', max: 30, step: 0.25, help: 'Integral gain; I is stored in N·m.' },
  { id: 'Kd', unit: 'N·m·s/m', max: 10, step: 0.1, help: 'Torque per m/s of measured crate speed.' },
  'Tf', { id: 'bw', name: 'Setpoint weight' }, { id: 'ramp', unit: 'm/s', max: 3 },
];
const DESIGN_CHOICES = ['aw', 'dSource'];
const SCENE = { time: 'day', band: { half: X.SPEC.band }, yMin: -0.4, yMax: 2.3, ground: null, arches: [{ t0: 0, t1: X.SPEC.snagT, y: X.SPEC.peakMax }], deadline: X.SPEC.settleBy };
const fmtCase = (k) => `m ${fmt(k.m, 2)} kg · J ${fmt(k.J, 3)} kg·m² · c ${fmt(k.c, 1)} N·s/m · lag ${fmt(k.tauM, 3)} s · relay ${fmt(k.delay, 3)} s${k.snagF ? ` · snag ${fmt(k.snagF, 1)} N` : ''}`;
const designText = (d) => `Kp ${fmt(d.Kp, 2)}, Ki ${fmt(d.Ki, 2)}, Kd ${fmt(d.Kd, 2)}, Tf ${fmt(d.Tf, 3)} s, b ${fmt(d.bw, 2)}, ramp ${d.ramp > 0 ? `${fmt(d.ramp, 2)} m/s` : 'off'}, windup ${d.aw}, D on ${d.dSource}`;
const designFromCfg = (cfg) => X.sanitizeDesign({ ...cfg.ctrl });

function specTable() {
  const S = X.SPEC;
  return h('table.metrics', {}, h('tbody', {},
    h('tr', {}, h('th', {}, 'Lift'), h('td', {}, `0 → ${S.r} m at t = 0, crate starts at rest`)),
    h('tr', {}, h('th', {}, 'Overshoot'), h('td', {}, `peak ≤ ${S.peakMax} m (12 %)`)),
    h('tr', {}, h('th', {}, 'Settling'), h('td', {}, `inside ±${S.band} m by ${S.settleBy} s and staying (≥ ${S.settleWindow} s, before the snag)`)),
    h('tr', {}, h('th', {}, 'Snag'), h('td', {}, `at ${S.snagT} s, up to 25 N for ${S.snagDur} s: dip ≤ ${S.dipMax} m`)),
    h('tr', {}, h('th', {}, 'Recovery'), h('td', {}, `back inside ±${S.band} m within ${S.recoverWithin} s of the snag`)),
    h('tr', {}, h('th', {}, 'Hardware'), h('td', {}, `torque 0–${X.U_MAX} N·m, drum radius ${X.R_DRUM} m, sample period ${X.H} s, holding torque ${fmt(X.TRIM, 3)} N·m (set for ${X.M_NOMINAL} kg)`))));
}
function rangeTable() {
  return h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 'quantity'), h('th', {}, 'published range'))),
    h('tbody', {}, ...Object.values(X.RANGES).map((r) => h('tr', {}, h('th', {}, r.name), h('td', {}, `${r.lo} – ${r.hi} ${r.unit}`)))));
}
function resultsTable(results) {
  return h('table.metrics.exam-results', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'case'), h('th', {}, 'peak'), h('th', {}, 'settle'), h('th', {}, 'dip'), h('th', {}, 'recover'), h('th', {}, ''))),
    h('tbody', {}, ...results.map((r) => {
      const c = r.grade.checks;
      const cell = (i, digits = 2) => h(`td.${c[i].ok ? 'better' : 'worse'}`, {}, c[i].value == null ? 'never' : fmt(c[i].value, digits));
      return h('tr', {}, h('th', { title: fmtCase(r.kase) }, r.kase.id), cell(0, 3), cell(1), cell(2, 3), cell(3), h('td', {}, r.grade.ok ? '✓ pass' : '✗ fail'));
    })));
}

// Tiny two-trace plot for the block assembly check.
function drawTraces(cv, ref, mine, firstBad) {
  const g = cv.getContext('2d'); const dpr = Math.min(2, devicePixelRatio || 1);
  const W = cv.clientWidth || 320, H = cv.clientHeight || 160;
  cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#1f1612'; g.fillRect(0, 0, W, H);
  const L = 34, R = W - 8, T = 18, B = H - 20, n = ref.u.length;
  const all = [...ref.u, ...mine.filter(Number.isFinite)];
  const lo = Math.min(0, ...all), hi = Math.max(X.U_MAX, ...all.map((v) => Math.min(v, 40)));
  const xs = (k) => L + (R - L) * k / (n - 1), ys = (v) => B - (B - T) * (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo || 1);
  g.strokeStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.moveTo(L, ys(X.U_MAX)); g.lineTo(R, ys(X.U_MAX)); g.stroke();
  g.fillStyle = '#cdbba5'; g.font = '11px system-ui'; g.fillText(`${X.U_MAX} N·m limit`, L + 4, ys(X.U_MAX) - 3); g.fillText('0', 4, ys(0) + 4);
  g.fillText(`time → ${fmt(ref.t.at(-1), 1)} s`, R - 80, H - 5);
  const line = (arr, col, dash) => { g.strokeStyle = col; g.setLineDash(dash); g.lineWidth = 2; g.beginPath(); arr.forEach((v, k) => { if (!Number.isFinite(v)) return; k ? g.lineTo(xs(k), ys(v)) : g.moveTo(xs(k), ys(v)); }); g.stroke(); g.setLineDash([]); };
  line(ref.u, PAL?.target ?? '#ffd27a', []);
  if (mine.length) line(mine, '#7fd1ff', [5, 4]);
  g.fillStyle = PAL?.target ?? '#ffd27a'; g.fillText('— reference u', L + 4, 12); g.fillStyle = '#7fd1ff'; g.fillText('- - your program', L + 110, 12);
  if (firstBad >= 0) { g.strokeStyle = '#ff7a6b'; g.beginPath(); g.moveTo(xs(firstBad), T); g.lineTo(xs(firstBad), B); g.stroke(); g.fillStyle = '#ff7a6b'; g.fillText('first mismatch', Math.min(xs(firstBad) + 4, R - 80), T + 12); }
}

export class ExamScreen extends MissionScreen {
  constructor(app) {
    const attempt = app.progress.data.missions['final-exam']?.attempts || 0;
    const seed = X.examSeed(attempt);
    const mission = { id: 'final-exam', title: 'Defend your design', beats: [] };
    super(app, CH, mission);
    const ex = {
      seed, attempt, unit: X.testUnit(seed), design: { ...X.DESIGN_DEFAULT }, frozen: null, tests: [], model: { ...X.NOMINAL_CASE },
      results: null, revisions: 0, parts: {}, log: [],
    };
    this.ex = ex;
    mission.beats = [brief(ex), blocks(ex), workbench(ex), prediction(ex), unseen(ex), failure(ex), revision(ex), infeasible(ex), teachBack(ex)];
  }

  mount(root) {
    super.mount(root);
    document.title = 'Final exam · Canyon Courier';
    this.fv.setup({ cfg: parkedCfg(), scene: { ...SCENE, arches: [], deadline: null }, ghost: false });
  }

  finish() {
    for (const f of this.cleanups.splice(0)) f();
    const ex = this.ex, v = X.examVerdict(ex.parts);
    const p = this.app.progress;
    p.completeMission('final-exam', { lastSeed: ex.seed });
    p.set('exam', { seed: ex.seed, attempt: ex.attempt, passed: v.passed, parts: ex.parts, idTests: ex.tests.map((t) => t.kind), revisions: ex.revisions, frozen: ex.frozen, at: new Date().toISOString() });
    clear(this.beatUI);
    this.api.keeper(v.passed ? 'You defended it: a design that meets the limits on cases you never saw, a diagnosis from the trace, a physical limit shown and a trainee corrected with evidence.' : 'Not passed yet. The report shows which parts held and which did not — each one is a real flight or a real computation, not a quiz score.', v.passed ? 'cheer' : 'idle');
    this.objEl.textContent = v.passed ? 'Exam passed' : 'Exam report';
    const pr = ex.parts.prediction;
    this.beatUI.append(h('div.results', {},
      h('h3', {}, v.passed ? 'Exam passed' : 'Exam not passed'),
      h('ul.mastery', {}, ...v.items.map((i) => h(`li.${i.ok ? 'yes' : 'no'}`, {}, `${i.ok ? '✓' : '✗'} ${i.label}`))),
      pr ? h('p.small', {}, `Prediction (not pass/fail): you said a peak of ${fmt(pr.said, 3)} m on ${pr.caseId}; the flight peaked at ${fmt(pr.actual, 3)} m (${pr.ok ? 'within' : 'outside'} ±${fmt(pr.tol, 2)} m). You predicted the frozen design would ${pr.passAll ? '' : 'not '}pass every case: ${pr.passAllRight ? 'right' : 'wrong'}.`) : null,
      h('p.small', {}, `Exam seed ${ex.seed} (attempt ${ex.attempt}). Identification tests used: ${ex.tests.length}/${X.ID_BUDGET}. Revisions: ${ex.revisions}. The same seed reproduces the same test unit and unseen cases.`),
      ex.frozen ? h('p.small', {}, `Frozen design: ${designText(ex.frozen)}.`) : null,
      h('div.row', {}, h('button.btn.primary', { type: 'button', onclick: () => this.app.route() }, 'Retake with a new seed'), h('button.btn', { type: 'button', onclick: () => this.app.go('map') }, 'Canyon map'))));
    announce(v.passed ? 'Exam passed' : 'Exam report ready');
  }
}

// ---- stages -----------------------------------------------------------------------------------------
function brief(ex) {
  return {
    enter(api) {
      api.keeper('A cliff winch you have never flown: a crate on a cable, a drum, a motor with lag and a relay with dead time. The quarry publishes its limits and how uncertain its numbers are. Design one controller for all of it.', 'point');
      api.objective('Read the published limits and the rules');
      api.ui(h('div.exam-brief', {},
        h('h3', {}, 'Published limits'), specTable(),
        h('h3', {}, 'Uncertainty — every case lies somewhere in these ranges'), rangeTable(),
        h('h3', {}, 'Rules'),
        h('ol', {},
          h('li', {}, 'Assemble the controller update that runs on the winch computer and match a reference trace.'),
          h('li', {}, `Up to ${X.ID_BUDGET} identification tests on the test unit, then freeze your design with a rationale.`),
          h('li', {}, 'Predict, then the frozen design flies unseen, reproducible cases.'),
          h('li', {}, `Mark a failure cause on the trace and revise (up to ${X.MAX_REVISIONS} revisions; each is checked on fresh cases too).`),
          h('li', {}, 'Answer a foreman’s request and correct a trainee using flight evidence.')),
        h('p.small', {}, `Exam seed ${ex.seed}. Nothing here was in Flight School: the model is m_eff·y″ = T/r − m·g − c·y′ − L with m_eff = m + J/r², and λ·T′ = u(t − θ) − T.`),
        continueBtn(api, 'Begin →')));
    },
  };
}

function blocks(ex) {
  return {
    enter(api) {
      const ref = X.referenceTrace(ex.seed);
      api.keeper('First, the code. Put the blocks in the order the winch computer runs them each sample. I will feed your program the measurements recorded on a bench winch and compare its torque with the reference.', 'point');
      api.objective('Assemble the controller update; match the reference torque trace');
      api.fv.setup({ cfg: X.referenceCfg(ex.seed), scene: { ...SCENE, arches: [] }, ghost: false, label: 'recorded lift on the bench winch (reference gains)' });
      api.fv.session.completeNow();
      const order = [];
      const rng = api.ctx.rng;
      const palette = X.BLOCKS.map((b) => ({ b, key: rng.next() })).sort((a, c) => a.key - c.key).map((x) => x.b);
      const prog = h('ol.program', { 'aria-label': 'Your program' });
      const pal = h('div.block-palette', { role: 'group', 'aria-label': 'Blocks' });
      const cv = h('canvas.trace-canvas', { role: 'img', 'aria-label': 'Reference torque and your program’s torque' });
      const fb = h('div.feedback', { role: 'status' });
      let first = true;
      const render = () => {
        clear(prog); clear(pal);
        order.forEach((id, i) => {
          const b = X.BLOCKS.find((x) => x.id === id);
          prog.append(h('li.prog-line', {}, h('code', {}, b.code),
            h('span.prog-tools', {},
              h('button.btn.small', { type: 'button', 'aria-label': `Move up: ${b.code}`, disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; render(); } }, '↑'),
              h('button.btn.small', { type: 'button', 'aria-label': `Move down: ${b.code}`, disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; render(); } }, '↓'),
              h('button.btn.small', { type: 'button', 'aria-label': `Remove: ${b.code}`, onclick: () => { order.splice(i, 1); render(); } }, '✕'))));
        });
        if (!order.length) prog.append(h('li.small', {}, 'Empty — add blocks from the list below.'));
        for (const b of palette) if (!order.includes(b.id)) pal.append(h('button.btn.small.block', { type: 'button', onclick: () => { order.push(b.id); render(); } }, h('code', {}, b.code)));
      };
      const runBtn = h('button.btn.primary', { type: 'button', onclick: () => {
        const g = X.gradeProgram(order, ref);
        clear(fb);
        drawTraces(cv, ref, g.u, g.firstBad);
        if (first) { ex.parts.blocksFirstTry = g.ok; api.record('explanation', g.ok, { firstTry: true }); first = false; }
        if (g.ok) {
          ex.parts.blocks = true; audio.cue('ok');
          fb.append(h('p.ok', {}, `✓ Your program reproduces all ${ref.u.length} reference samples (largest difference ${g.maxErr.toExponential(1)} N·m).`), continueBtn(api));
        } else {
          audio.cue('fail');
          const k = g.firstBad;
          fb.append(h('p.bad', {}, '✗ ', g.why ?? `First mismatch at sample ${k} (t = ${fmt(ref.t[k], 2)} s): measured ${fmt(ref.ym[k], 4)} m, reference u ${fmt(ref.u[k], 3)} N·m, yours ${fmt(g.u[k], 3)} N·m.`),
            h('p.keeper-q', {}, k === 0 ? 'The very first sample already differs. Which terms can be non-zero before anything has moved?' : 'Look at what changes near that sample: is the torque at its limit, is the crate moving fast, or is the target step still being felt?'));
        }
      } }, 'Run on the recorded trace');
      render();
      api.ui(h('div.exam-blocks', {},
        h('p.small', {}, `Gains of the reference run: Kp ${ref.gains.Kp}, Ki ${ref.gains.Ki}, Kd ${ref.gains.Kd}, Tf ${ref.gains.Tf} s, b ${ref.gains.bw}, h ${ref.gains.h} s, trim ${fmt(ref.gains.trim, 3)} N·m. Start: I = 0, v̂ = 0, ym_prev = first measurement. Some blocks are plausible mistakes.`),
        prog, h('h4', {}, 'Blocks'), pal, h('div.row', {}, runBtn), cv, fb));
      requestAnimationFrame(() => drawTraces(cv, ref, [], -1));
    },
  };
}

function designPanel(root, ex, onChange) {
  const panel = new ParamPanel(root, { onChange: () => { ex.design = designFromCfg(panel.values); onChange?.(); } });
  panel.build({ params: DESIGN_PARAMS, choices: DESIGN_CHOICES }, X.caseCfg(ex.design, X.NOMINAL_CASE));
  return panel;
}

function modelSheet(ex, onChange) {
  const keys = ['m', 'J', 'c', 'tauM', 'delay'];
  const inputs = keys.map((k) => {
    const R = X.RANGES[k];
    const inp = h('input.num', { type: 'number', step: k === 'J' ? 0.001 : k === 'm' || k === 'c' ? 0.1 : 0.005, value: ex.model[k], 'aria-label': `Model ${R.name} in ${R.unit}` });
    inp.addEventListener('change', () => { const v = Number(inp.value); if (Number.isFinite(v) && v > 0) { ex.model[k] = v; onChange(); } });
    return h('label.model-in', {}, `${R.name} `, inp, h('span.unit', {}, R.unit));
  });
  return h('div.model-sheet', {}, ...inputs);
}

function parkedCfg() {
  return { ...X.caseCfg(X.DESIGN_DEFAULT, { ...X.NOMINAL_CASE, m: X.M_NOMINAL, snagF: 0 }), ctrl: { mode: 'manual', manualDelta: 0, h: X.H, bumpless: false }, target: { r0: 0 }, duration: 1 };
}

function workbench(ex) {
  return {
    enter(api) {
      const { fv } = api;
      api.keeper(`Your bench: the test unit is one winch from the quarry, its numbers hidden. You may run ${X.ID_BUDGET} tests — choose them. Enter your model estimates to check margins on paper as often as you like. Then freeze, with reasons.`, 'point');
      api.objective(`Identify (≤ ${X.ID_BUDGET} tests), design, then freeze with a rationale`);
      // The bench view starts parked (crate hanging, no feedback): only the chosen tests fly the test unit.
      fv.setup({ cfg: parkedCfg(), scene: { ...SCENE, arches: [], deadline: null }, ghost: false, label: 'parked — choose a test' });
      const left = h('p.small.budget');
      const readings = h('div.readings', { 'aria-live': 'polite' });
      const testBtns = Object.entries(X.ID_TESTS).map(([kind, T]) => h('button.btn', { type: 'button', title: T.describe, onclick: () => runTest(kind) }, T.label));
      const marginsOut = h('p.small.margins-out', { 'aria-live': 'polite' });
      const refresh = () => {
        left.textContent = `Tests left: ${X.ID_BUDGET - ex.tests.length} of ${X.ID_BUDGET}.`;
        testBtns.forEach((b) => { b.disabled = ex.tests.length >= X.ID_BUDGET; });
        try {
          const mg = X.designMargins(ex.design, ex.model);
          marginsOut.textContent = `On your model (linear, relay as pure delay, sampled at ${X.H} s): crossover ${mg.wc ? fmt(mg.wc, 2) : '—'} rad/s, phase margin ${mg.pm != null ? `${fmt(mg.pm, 1)}°` : '—'}, gain margin ${mg.gm ? `${fmt(mg.gmDb, 1)} dB` : 'none found'}, peak |S| ${fmt(mg.Ms, 2)}. Torque limits and the trim mismatch are not in this model.`;
        } catch { marginsOut.textContent = 'Model check unavailable for these numbers.'; }
      };
      const runTest = (kind) => {
        if (ex.tests.length >= X.ID_BUDGET) return;
        const T = X.ID_TESTS[kind];
        const cfg = T.cfg(ex.unit, ex.design);
        fv.setup({ cfg, scene: kind === 'trial' ? SCENE : { ...SCENE, arches: [], deadline: null, yMin: -1, yMax: 2.3 }, ghost: true, keepGhost: true, label: T.label, panels: ['height', 'thrust'] });
        const off = fv.on('done', (run) => {
          off();
          const r = X.idReadings(kind, run.log);
          ex.tests.push({ kind, design: kind === 'trial' ? { ...ex.design } : null });
          const box = h('div.reading', {}, h('h4', {}, `Test ${ex.tests.length}: ${T.label}`));
          if (kind === 'step') box.append(h('p.small', {}, `Acceleration before the step a₁ = ${fmt(r.a1, 3)} m/s², after a₂ = ${fmt(r.a2, 3)} m/s². ${r.note}`));
          if (kind === 'pulse') box.append(h('p.small', {}, `First response ${r.respond == null ? 'not detected' : `${fmt(r.respond * 1000, 0)} ms`} after the pulse command. ${r.note}`));
          if (kind === 'trial') { const g = X.gradeCase(run.log); box.append(h('p.small', {}, `Design ${designText(ex.design)} → ${g.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}${c.value != null ? ` (${fmt(c.value, c.unit === 'm' ? 3 : 2)} ${c.unit})` : ' (never)'}`).join(' · ')}`)); }
          readings.append(box);
          refresh();
          announce(`Test ${ex.tests.length} done`);
        });
        api.cleanup(off);
        fv.launch();
        refresh();
      };
      const dp = h('div.exam-design');
      designPanel(dp, ex, refresh);
      const sheet = modelSheet(ex, refresh);
      const picks = new Set();
      const rat = h('fieldset.rationale', {}, h('legend', {}, 'Rationale — tick the statements that justify your design (at least two)'),
        ...X.RATIONALE.map((s) => { const cb = h('input', { type: 'checkbox', onchange: () => { if (cb.checked) picks.add(s.id); else picks.delete(s.id); } }); return h('label.chk-line', {}, cb, ' ', s.text); }));
      const fb = h('div.feedback', { role: 'status' });
      const freeze = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(fb);
        if (picks.size < 2) { fb.append(h('p.bad', {}, 'Tick at least two statements that justify this design.')); return; }
        ex.frozen = { ...ex.design };
        const g = X.gradeRationale([...picks], ex.frozen, ex.model);
        ex.parts.rationale = g.ok; ex.parts.rationaleDetail = g;
        api.record('explanation', g.ok, { firstTry: true });
        ex.log.push({ what: 'freeze', design: ex.frozen, rationale: [...picks], model: { ...ex.model } });
        audio.cue('ok');
        fb.append(h('p.ok', {}, `Frozen: ${designText(ex.frozen)}.`),
          h('p.small', {}, g.ok ? 'Your reasons are consistent with the design and your model.' : `Not every reason holds for this design${g.bad ? ` (${g.bad} statement${g.bad > 1 ? 's' : ''} do not apply or are false rules)` : ''}${g.good < 2 ? '; fewer than two valid reasons' : ''}. That is marked in the report; carry on.`),
          continueBtn(api));
        freeze.disabled = true;
      } }, 'Freeze design');
      api.ui(h('div.exam-bench', {},
        h('h4', {}, 'Identification tests (test unit)'), left, h('div.row.wrap', {}, ...testBtns),
        h('ul.small', {}, ...Object.values(X.ID_TESTS).map((T) => h('li', {}, h('strong', {}, `${T.label}: `), T.describe))),
        readings,
        h('details.refsheet', {}, h('summary', {}, 'Reference sheet'),
          h('p.small', {}, 'Effective mass m_eff = m + J/r². A torque change Δu changes the cable force by Δu/r, so Δa = Δu/(r·m_eff) at equal speed. With the trim torque T₀ applied, a = (T₀/r − m·g − c·v)/m_eff. A pure delay θ adds phase lag ω·θ (in radians) at frequency ω without changing gain.')),
        h('h4', {}, 'Your model (for the margin check)'), sheet, marginsOut,
        h('h4', {}, 'Your design'), dp, rat, h('div.row', {}, freeze), fb));
      refresh();
    },
  };
}

function prediction(ex) {
  return {
    enter(api) {
      const kase = X.unseenCases(ex.seed)[0];
      api.keeper(`Frozen. Before it flies, commit to a prediction. Case ${kase.id} is the light end: ${fmtCase(kase)}.`, 'point');
      api.objective('Predict the frozen design’s peak on the light crate');
      const inp = h('input.num', { type: 'number', step: 0.01, 'aria-label': 'Predicted peak height in metres' });
      let passAll = null;
      const yes = h('button.btn.option', { type: 'button', onclick: () => { passAll = true; yes.classList.add('picked'); no.classList.remove('picked'); } }, 'Yes — all five pass');
      const no = h('button.btn.option', { type: 'button', onclick: () => { passAll = false; no.classList.add('picked'); yes.classList.remove('picked'); } }, 'No — at least one fails');
      const fb = h('div.feedback', { role: 'status' });
      const go = h('button.btn.primary', { type: 'button', onclick: () => {
        const v = Number(inp.value);
        clear(fb);
        if (!(v > 0) || passAll === null) { fb.append(h('p.bad', {}, 'Give a peak in metres and choose yes or no.')); return; }
        ex.pred = { said: v, passAll, caseId: kase.id, kase };
        go.disabled = true; inp.disabled = true;
        api.next();
      } }, 'Lock in prediction');
      api.ui(h('div', {}, h('p.q', {}, `Peak height on ${kase.id}?`), h('label.answer-row', {}, inp, h('span.unit', {}, 'm')),
        h('p.q', {}, 'Will the frozen design pass all five unseen cases?'), h('div.row', {}, yes, no), go, fb));
    },
  };
}

function viewCase(fv, design, kase, label, extra = {}) {
  fv.setup({ cfg: X.caseCfg(design, kase), scene: SCENE, ghost: false, label, ...extra });
  fv.session.completeNow();
}

function unseen(ex) {
  return {
    enter(api) {
      const cases = X.unseenCases(ex.seed, 0);
      const results = X.evaluate(ex.frozen, cases);
      ex.results = results; ex.cases = cases;
      ex.firstPass = results.every((r) => r.grade.ok);
      const u1 = results[0];
      const tol = 0.08;
      ex.parts.prediction = { said: ex.pred.said, actual: u1.grade.peak, ok: Math.abs(ex.pred.said - u1.grade.peak) <= tol, tol, caseId: u1.kase.id, passAll: ex.pred.passAll, passAllRight: ex.pred.passAll === ex.firstPass };
      api.record('prediction', ex.parts.prediction.ok && ex.parts.prediction.passAllRight, { firstTry: true });
      ex.log.push({ what: 'unseen', pass: results.map((r) => r.grade.ok) });
      api.keeper(ex.firstPass ? 'Every unseen case met the limits. Next I will hand you a failure to explain anyway — engineers learn the most from the case that breaks.' : 'Not every case held. Look at the failing one closely: next you will mark exactly where and why it failed.', ex.firstPass ? 'cheer' : 'idle');
      api.objective('The frozen design on five unseen cases');
      viewCase(api.fv, ex.frozen, cases[0], cases[0].id);
      const p = ex.parts.prediction;
      api.ui(h('div', {},
        h('p.small', {}, `Prediction: ${fmt(p.said, 3)} m; flight: ${fmt(p.actual, 3)} m — ${p.ok ? 'within' : 'outside'} ±${tol} m. Pass-all prediction ${p.passAllRight ? 'right' : 'wrong'}.`),
        resultsTable(results),
        h('div.row.wrap', {}, ...results.map((r) => h('button.btn.small', { type: 'button', onclick: () => viewCase(api.fv, ex.frozen, r.kase, r.kase.id) }, `View ${r.kase.id}`))),
        h('p.small', {}, 'Hover a case name for its parameters. The scope shows each flight; the arch is the peak limit and the flag is the settle deadline.'),
        continueBtn(api)));
    },
  };
}

function failure(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const src = X.failureSource(ex.frozen, ex.results, ex.seed);
      ex.failSrc = src;
      const who = src.source === 'own' ? `your frozen design on ${src.kase.id}` : src.source === 'stress' ? `your frozen design on an out-of-range stress case (${src.kase.id}) the client asked about` : `a trainee’s design (${designText(src.design)}) on the light crate — your own design passed everything, including the stress case`;
      api.keeper(`Here is the failure to explain: ${who}. Mark the stretch of the trace where it fails and name the cause.`, 'point');
      api.objective('Mark the failure on the trace and name its cause');
      fv.setup({ cfg: src.run.cfg, scene: SCENE, ghost: false, label: src.kase.id, selectMode: true, panels: ['height', 'terms', 'thrust'] });
      fv.session.completeNow(); fv.toggleScope(true);
      let sel = null, cause = null, tries = 0;
      const t0 = h('input.num', { type: 'number', step: 0.05, 'aria-label': 'Marked stretch start in seconds' });
      const t1 = h('input.num', { type: 'number', step: 0.05, 'aria-label': 'Marked stretch end in seconds' });
      const off = fv.on('change', (c) => { if (c && c.select) { sel = c.select; t0.value = sel[0].toFixed(2); t1.value = sel[1].toFixed(2); } });
      api.cleanup(off); api.cleanup(() => fv.scope.setMode('scrub'));
      const opts = X.CAUSES.map((c) => { const b = h('button.btn.option', { type: 'button', onclick: () => { cause = c.id; for (const x of optEls) x.classList.toggle('picked', x === b); } }, c.text); return b; });
      const optEls = opts;
      const fb = h('div.feedback', { role: 'status' });
      const failed = src.grade.checks.filter((c) => !c.ok).map((c) => c.label).join('; ');
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        const a = Number(t0.value), b = Number(t1.value);
        clear(fb);
        if (!(b > a) || !cause) { fb.append(h('p.bad', {}, 'Mark a stretch (drag on the scope or type start and end) and choose a cause.')); return; }
        tries++;
        const g = X.gradeFailureMark(src.run.log, src.design, cause, [a, b]);
        if (tries === 1) api.record('explanation', g.ok, { firstTry: true });
        if (g.ok) {
          ex.parts.failure = true; audio.cue('ok');
          fv.o.answerSegments = [g.seg];
          fb.append(h('p.ok', {}, `✓ Right cause, right place (the trace shows it ${fmt(g.seg[0], 2)}–${fmt(g.seg[1], 2)} s).`), continueBtn(api));
          check.disabled = true;
        } else {
          audio.cue('fail');
          fb.append(h('p.bad', {}, '✗ ', !g.causeOk ? 'That cause is not what this trace shows.' : 'Right cause, but the marked stretch misses where it shows.'));
          if (tries >= 2) {
            ex.parts.failure = false;
            fb.append(h('p.small', {}, `Computed from the trace: ${g.causes.map((c) => `${X.CAUSES.find((x) => x.id === c.id).text} (${fmt(c.seg[0], 2)}–${fmt(c.seg[1], 2)} s)`).join(' Also: ')}`), continueBtn(api, 'Continue (marked wrong) →'));
            fv.o.answerSegments = g.causes.map((c) => c.seg);
            check.disabled = true;
          } else fb.append(h('p.keeper-q', {}, 'Look at the terms panel and the torque panel at the worst moment: what was pinned, what was growing, and was it the lift or the snag?'));
        }
        fv.dirty = true;
      } }, 'Check');
      api.ui(h('div', {}, h('p.small', {}, `Failed limits: ${failed}.`), h('p.q', {}, 'Where does it fail? Drag across the scope, or type:'),
        h('div.row', {}, h('label', {}, 'from ', t0, ' s'), h('label', {}, 'to ', t1, ' s')),
        h('p.q', {}, 'Why?'), h('div.options', {}, ...opts), check, fb));
    },
  };
}

function revision(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const src = ex.failSrc;
      const ownPath = src.source !== 'trainee';
      const startDesign = ownPath ? ex.frozen : src.design;
      ex.design = { ...startDesign };
      api.keeper(ownPath ? 'Revise your design. The revision must fix the failing case and still pass the original unseen cases — plus fresh ones, so you cannot tune to the cases you have seen.' : 'Revise the trainee’s design so it passes the light crate and every one of the unseen cases.', 'point');
      api.objective(`Revise and re-run (up to ${X.MAX_REVISIONS} revisions)`);
      viewCase(fv, startDesign, src.kase, src.kase.id);
      const dp = h('div.exam-design');
      designPanel(dp, ex);
      const out = h('div.feedback', { role: 'status' });
      let rounds = 0;
      const run = h('button.btn.primary', { type: 'button', onclick: () => {
        rounds++; ex.revisions = rounds;
        const d = { ...ex.design };
        const cases = [...ex.cases, ...(ownPath ? X.unseenCases(ex.seed, rounds) : [])];
        const mustFix = src.source === 'stress' || src.source === 'trainee' ? [src.kase] : [];
        const res = X.evaluate(d, [...mustFix, ...cases]);
        const ok = res.every((r) => r.grade.ok);
        ex.log.push({ what: 'revision', round: rounds, design: d, pass: res.map((r) => r.grade.ok) });
        clear(out);
        out.append(h('p.small', {}, `Revision ${rounds}: ${designText(d)}`), resultsTable(res),
          h('div.row.wrap', {}, ...res.map((r) => h('button.btn.small', { type: 'button', onclick: () => viewCase(fv, d, r.kase, `${r.kase.id} (revision ${rounds})`) }, `View ${r.kase.id}`))));
        const firstBad = res.find((r) => !r.grade.ok);
        viewCase(fv, d, (firstBad ?? res[0]).kase, `${(firstBad ?? res[0]).kase.id} (revision ${rounds})`);
        if (ok) {
          ex.parts.revision = true; if (ownPath) { ex.parts.designOk = true; ex.frozen = d; }
          audio.cue('ok'); out.append(h('p.ok', {}, '✓ The revision meets the limits on every case, including the fresh ones.'), continueBtn(api)); run.disabled = true;
        } else if (rounds >= X.MAX_REVISIONS) {
          ex.parts.revision = false; audio.cue('fail');
          out.append(h('p.bad', {}, `✗ Still failing after ${rounds} revisions.`), continueBtn(api, 'Continue (revision not passed) →')); run.disabled = true;
        } else { audio.cue('fail'); out.append(h('p.bad', {}, `✗ Not every case passes. ${X.MAX_REVISIONS - rounds} revision left.`)); }
      } }, 'Freeze revision and run');
      if (!ownPath || src.source === 'stress') ex.parts.designOk = ex.firstPass;
      api.ui(h('div', {}, h('p.small', {}, `Starting from: ${designText(startDesign)}.`), dp, run, out));
    },
  };
}

function infeasible(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const I = X.INFEASIBLE;
      api.keeper(`The quarry foreman: “Lift my crate to ${I.r} m and have it inside ±5 cm by ${I.deadline} s. Tune harder if you have to.” The crate: ${fmtCase(I.kase)}.`, 'point');
      api.objective('Is the request achievable? Show it, then propose a target');
      fv.setup({ cfg: X.caseCfg(ex.frozen ?? X.REFERENCE_DESIGN, I.kase, { duration: 3 }), scene: { ...SCENE, arches: [], deadline: I.deadline }, ghost: false, label: 'your design on the foreman’s crate' });
      let verdict = null, demo = false, readTries = 0, propTries = 0;
      const fb = h('div.feedback', { role: 'status' });
      const stage2 = h('div', { hidden: true });
      const feas = h('button.btn.option', { type: 'button', onclick: () => pick(true) }, 'Achievable — a better tune will do it');
      const infe = h('button.btn.option', { type: 'button', onclick: () => pick(false) }, 'Not achievable with 8 N·m, whatever the tune');
      const pick = (f) => {
        if (verdict !== null) return;
        verdict = f; (f ? feas : infe).classList.add('picked'); feas.disabled = infe.disabled = true;
        ex.parts.infeasibleVerdict = !f; api.record('prediction', !f, { firstTry: true });
        clear(fb); fb.append(h('p', {}, f ? 'Noted. Now look at what full torque can do — nothing a controller does can exceed it.' : 'Then prove it: show what the motor can do at its absolute limit.'));
        stage2.hidden = false;
      };
      const demoBtn = h('button.btn.primary', { type: 'button', onclick: () => {
        fv.setup({ cfg: X.fullTorqueCfg(), scene: { ...SCENE, arches: [], deadline: I.deadline }, ghost: false, label: 'torque pinned at 8 N·m from t = 0', panels: ['height', 'thrust'] });
        const off = fv.on('done', () => { off(); demo = true; readRow.hidden = false; announce('Full torque run finished. Scrub the scope to read when the crate reaches 1.5 m.'); });
        api.cleanup(off); fv.launch();
      } }, 'Run the physical-limit test: full torque from t = 0');
      const readIn = h('input.num', { type: 'number', step: 0.01, 'aria-label': 'Time the crate first reaches 1.5 m at full torque, seconds' });
      const propIn = h('input.num', { type: 'number', step: 0.05, 'aria-label': 'Proposed deadline in seconds' });
      const readRow = h('div', { hidden: true },
        h('p.q', {}, `Scrub the scope: when does the crate first reach ${I.r} m with the motor flat out?`), h('label.answer-row', {}, readIn, h('span.unit', {}, 's')),
        h('p.q', {}, 'Propose a deadline the quarry could actually be promised (the crate also has to stop):'), h('label.answer-row', {}, propIn, h('span.unit', {}, 's')));
      const out = h('div.feedback', { role: 'status' });
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(out);
        if (!demo) { out.append(h('p.bad', {}, 'Run the full-torque test first: that is your evidence.')); return; }
        const reach = X.fullTorqueReach();
        const rv = Number(readIn.value), pv = Number(propIn.value);
        const readOk = Math.abs(rv - reach.t) <= 0.05;
        const g = X.gradeProposal(pv);
        readTries++; propTries++;
        if (readOk && g.ok) {
          ex.parts.infeasible = !!ex.parts.infeasibleVerdict;
          audio.cue('ok');
          out.append(h('p.ok', {}, `✓ At full torque the crate only reaches ${I.r} m at ${fmt(reach.t, 2)} s, moving at ${fmt(reach.v, 2)} m/s — it cannot be there and stopped by ${I.deadline} s. Your ${fmt(pv, 2)} s leaves room to brake.`),
            ex.parts.infeasibleVerdict ? '' : h('p.small', {}, 'Your first verdict was “achievable”, so this part is marked wrong in the report even though the evidence is now right.'), continueBtn(api));
          check.disabled = true;
        } else {
          audio.cue('fail');
          out.append(h('p.bad', {}, '✗ ', !readOk ? 'Read the time again: put the cursor where the height first crosses 1.5 m.' : `${fmt(pv, 2)} s is ${pv < g.min ? 'still too tight: full torque alone needs that long just to arrive, and it must also stop.' : 'too lax to be a useful promise (keep it under 4 s).'}`));
          if (readTries >= 3) { ex.parts.infeasible = false; out.append(h('p.small', {}, `Computed: full torque reaches ${I.r} m at ${fmt(reach.t, 2)} s; a deadline of at least ${fmt(g.min, 2)} s is defensible.`), continueBtn(api, 'Continue (marked wrong) →')); check.disabled = true; }
        }
      } }, 'Check');
      stage2.append(demoBtn, readRow, check, out);
      api.ui(h('div', {}, h('p.q', {}, 'Can any controller meet this request?'), h('div.options', {}, feas, infe), fb, stage2));
    },
  };
}

function teachBack(ex) {
  return {
    enter(api) {
      const { fv } = api;
      const tb = X.teachBackRuns(ex.seed);
      const f = X.teachBackFacts(tb);
      const o = X.teachBackOptions(f);
      api.keeper('Last: a trainee’s explanation. “The crate overshoots on the light crate because the brake — D — shoves it past the target. Halve Kd and it will stop.” Fly both, then correct them with evidence.', 'point');
      api.objective('Correct the trainee using flight evidence');
      const show = (which) => {
        const run = which === 'a' ? tb.a : tb.b;
        fv.setup({ cfg: run.cfg, scene: SCENE, ghost: true, label: which === 'a' ? `trainee design (Kd ${X.TRAINEE_DESIGN.Kd})` : `Kd halved (${X.TRAINEE_DESIGN.Kd / 2})`, panels: ['height', 'terms', 'thrust'] });
        if (which === 'b') fv.session.setGhost({ ...tb.a, label: 'trainee design' });
        fv.launch();
      };
      let claim = null; const ev = new Set(); let tries = 0;
      const claimBtns = o.claims.map((c) => { const b = h('button.btn.option', { type: 'button', onclick: () => { claim = c.id; claimBtns.forEach((x) => x.classList.toggle('picked', x === b)); } }, c.text); return b; });
      const evBoxes = o.evidence.map((e) => { const cb = h('input', { type: 'checkbox', onchange: () => { if (cb.checked) ev.add(e.id); else ev.delete(e.id); } }); return h('label.chk-line', {}, cb, ' ', e.text); });
      const fb = h('div.feedback', { role: 'status' });
      const check = h('button.btn.primary', { type: 'button', onclick: () => {
        clear(fb);
        if (!claim || ev.size < 1) { fb.append(h('p.bad', {}, 'Choose a correction and tick the evidence that supports it.')); return; }
        tries++;
        const g = X.gradeTeachBack(claim, [...ev], f);
        if (tries === 1) api.record('transfer', g.ok, { firstTry: true });
        if (g.ok) { ex.parts.teach = true; audio.cue('ok'); fb.append(h('p.ok', {}, '✓ That correction is right and every piece of evidence you cited is true of these flights.'), continueBtn(api, 'See the exam report →')); check.disabled = true; }
        else {
          audio.cue('fail');
          fb.append(h('p.bad', {}, '✗ ', !g.claimOk ? 'That correction does not match what the flights show.' : g.bad ? 'At least one statement you ticked is not true of these flights — check it against the scope.' : 'Cite at least two true, relevant pieces of evidence.'));
          if (tries >= 2) { ex.parts.teach = false; fb.append(h('p.small', {}, 'Scrub the D bar while the crate climbs, and compare the two peaks.'), continueBtn(api, 'See the exam report →')); check.disabled = true; }
        }
      } }, 'Give the correction');
      api.ui(h('div', {},
        h('div.row', {}, h('button.btn', { type: 'button', onclick: () => show('a') }, 'Fly the trainee’s design'), h('button.btn', { type: 'button', onclick: () => show('b') }, 'Fly it with Kd halved (ghost = original)')),
        h('p.q', {}, 'Your correction:'), h('div.options', {}, ...claimBtns),
        h('fieldset.rationale', {}, h('legend', {}, 'Evidence (tick only what the flights show)'), ...evBoxes),
        check, fb));
      show('a');
    },
  };
}
