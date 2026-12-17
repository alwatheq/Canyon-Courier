// Beat kit: the building blocks of every mission. Each beat runs one step of the cycle
// predict → fly → evidence → one change → compare → transfer. Grading always uses the flight.

import { h, fmt, sgn, clear, announce, plain } from './dom.js';
import { coach } from '../game/coach.js';
import { numericOk, parseNumber, segmentOk } from '../game/grading.js';
import * as M from '../sim/metrics.js';
import { audio } from './audio.js';
import { getPath } from '../game/params.js';
import { L } from '../i18n.js';

const resolve = (v, ctx, ...rest) => (typeof v === 'function' ? v(ctx, ...rest) : v);

export function continueBtn(api, label = L('تابِع ←', 'Continue →')) {
  const b = h('button.btn.primary.continue', { type: 'button', onclick: () => api.next() }, label);
  setTimeout(() => b.focus({ preventScroll: true }), 50);
  return b;
}

// Staged hints: question → pointer → worked answer.
export function hintBox(finding, api) {
  if (!finding) return null;
  const box = h('div.hints');
  let stage = 0;
  const list = h('ol.hint-list');
  const more = h('button.btn.small', { type: 'button' }, L('تلميح', 'Hint'));
  const steps = [...(finding.hints || [])];
  const sol = finding.solution;
  more.addEventListener('click', () => {
    if (stage < steps.length) { list.append(h('li', {}, steps[stage])); stage++; more.textContent = stage < steps.length ? L('تلميح آخر', 'Another hint') : sol ? L('أرِني الحل', 'Show me the answer') : L('لا تلميحات بعد هذا', 'No more hints'); if (!sol && stage >= steps.length) more.disabled = true; }
    else if (sol) { list.append(h('li.solution', {}, h('strong', {}, L('الحل: ', 'Answer: ')), sol)); more.disabled = true; api?.flag?.('usedSolution'); }
  });
  if (finding.t != null && api?.fv) box.append(h('button.btn.small.link', { type: 'button', onclick: () => { const fv = api.fv; if (fv.session.canScrub) fv.session.scrub(Math.round(finding.t / fv.session.sim.h)); } }, L(`أرِني اللحظة ${fmt(finding.t, 2)} s`, `Show me the moment ${fmt(finding.t, 2)} s`)));
  if (finding.experiment) box.append(h('p.experiment', {}, h('strong', {}, L('التجربة التي تفرّق بينها: ', 'The test that separates them: ')), finding.experiment));
  box.append(list);
  if (steps.length || sol) box.append(more);
  return box;
}

export function metricRow(label, a, b, unit = '', digits = 2, better = 'lower') {
  const d = Number.isFinite(a) && Number.isFinite(b) ? b - a : null;
  // 'closer0': a signed quantity (error) where smaller magnitude is better, whatever its sign.
  const g = d === null ? null : better === 'closer0' ? Math.abs(a) - Math.abs(b) : better === 'lower' ? -d : d;
  const good = g === null || Math.abs(g) < 1e-9 ? '' : g > 0 ? 'better' : 'worse';
  return h('tr', {}, h('th', {}, label), h('td', {}, Number.isFinite(a) ? fmt(a, digits, unit) : a ?? '—'), h('td', {}, Number.isFinite(b) ? fmt(b, digits, unit) : b ?? '—'), h(`td.${good}`, {}, d === null ? '—' : sgn(d, digits)));
}

// Parameters that differ between two runs (what changed in the A/B test).
export function cfgDiff(a, b) {
  const out = [];
  for (const sec of ['ctrl', 'params', 'sensor', 'actuator']) for (const k of new Set([...Object.keys(a[sec] || {}), ...Object.keys(b[sec] || {})])) {
    const va = a[sec]?.[k], vb = b[sec]?.[k];
    if (JSON.stringify(va) !== JSON.stringify(vb)) out.push({ path: `${sec}.${k}`, a: va, b: vb });
  }
  if (a.seed !== b.seed) out.push({ path: 'seed (weather)', a: a.seed, b: b.seed });
  return out;
}

export function compareTable(A, B, o = {}) {
  const r0 = o.r0 ?? A.log[0].r * 0 + (A.cfg.init?.y ?? 0), r1 = o.r1 ?? A.log.at(-1).r, band = o.band ?? 0.1;
  const sa = M.summarize(A.log, { r0, r1, band, window: o.window ?? 1 }), sb = M.summarize(B.log, { r0, r1, band, window: o.window ?? 1 });
  const diff = cfgDiff(A.cfg, B.cfg);
  const fair = !diff.some((d) => d.path.startsWith('seed') || d.path === 'params.payload' && !o.allowPlant);
  return h('div.compare', {},
    h('p.small', {}, diff.length ? L(`ما تغيّر: ${diff.map((d) => `${d.path.split('.').pop()} ${fmt(d.a, 2)} ← ${fmt(d.b, 2)}`).join('، ')}`, `Changed: ${diff.map((d) => `${d.path.split('.').pop()} ${fmt(d.a, 2)} → ${fmt(d.b, 2)}`).join(', ')}`) : L('لم يتغيّر شيء من الإعدادات (الضبط نفسه).', 'No setting changed (same tune).'), fair ? '' : L(' · الظروف مختلفة، فالمقارنة غير عادلة', ' · different conditions, so the comparison is not fair')),
    h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, o.labelA ?? L('السابقة', 'previous')), h('th', {}, o.labelB ?? L('الأخيرة', 'latest')), h('th', {}, 'Δ'))),
      h('tbody', {},
        metricRow(L('القمة', 'peak'), sa.peak, sb.peak, '', 3),
        metricRow(L('التجاوز', 'overshoot'), sa.overshoot, sb.overshoot, '%', 1),
        metricRow(L('زمن الصعود 10–90 %', '10–90 % rise time'), sa.rise, sb.rise, 's', 2),
        metricRow(L(`زمن الاستقرار ±${fmt(band, 2)}`, `settling time ±${fmt(band, 2)}`), sa.settled ? sa.settle : L('لم يستقر', 'never settled'), sb.settled ? sb.settle : L('لم يستقر', 'never settled'), 's', 2),
        metricRow(L('الخطأ في النافذة الأخيرة', 'final-window error'), sa.finalError, sb.finalError, '', 3, 'closer0'),
        metricRow('IAE = ∫|e| dt', sa.iae, sb.iae, '', 3),
        metricRow(L('زمن التشبع', 'saturation time'), sa.sat, sb.sat, 's', 2),
        metricRow(L('أقصى تسارع', 'peak acceleration'), sa.peakAccel, sb.peakAccel, 'm/s²', 2))));
}

// ---- fly ----------------------------------------------------------------------------------------
// spec: { say, objective, setup(ctx) → FlightView.setup options, check(run, ctx) → {ok, msg, marks},
//         record, distinct: {keys, n}, coach(ctx, run, res) → opts, onPass(ctx, run), allowContinue }
export function fly(spec) {
  return {
    kind: 'fly', spec,
    enter(api) {
      const { ctx, fv } = api;
      api.keeper(resolve(spec.say, ctx), spec.mood ?? 'point');
      api.objective(resolve(spec.objective, ctx));
      const setup = resolve(spec.setup, ctx);
      fv.setup({ ...setup, keepGhost: setup.keepGhost ?? false });
      const ui = h('div.beat-fly');
      const feedback = h('div.feedback', { role: 'status' });
      const passes = [];
      let passedOnce = false, attempts = 0;
      ui.append(feedback);
      if (spec.extraUI) ui.append(spec.extraUI(api));
      api.ui(ui);
      const off = fv.on('done', (run) => {
        attempts++;
        ctx.runs.push(run); ctx.lastRun = run;
        const res = spec.check(run, ctx);
        clear(feedback);
        if (res.marks) fv.o.extraMarks = () => res.marks;
        if (res.ok) {
          audio.cue('ok'); fv.mood = 'cheer';
          passes.push({ run, tune: tuneOf(run.cfg, spec.distinct?.keys) });
          const distinct = spec.distinct ? uniqueTunes(passes, spec.distinct.keys) : passes;
          const need = spec.distinct?.n ?? 1;
          feedback.append(h('p.ok', {}, '✓ ', res.msg ?? L('وصلت الشحنة.', 'Delivered.')));
          if (spec.distinct) feedback.append(h('p.small', {}, L(`ضبطات ناجحة مختلفة: ${distinct.map((p) => spec.distinct.keys.map((k) => `${k} ${fmt(p.tune[k], 2)}`).join(' ')).join(' · ')} (${distinct.length}/${need})`, `Distinct passing tunes: ${distinct.map((p) => spec.distinct.keys.map((k) => `${k} ${fmt(p.tune[k], 2)}`).join(' ')).join(' · ')} (${distinct.length}/${need})`)));
          if (distinct.length >= need && !passedOnce) {
            passedOnce = true;
            if (spec.record) api.record(spec.record, true);
            if (spec.deliver !== false) api.deliver();
            spec.onPass?.(ctx, run, distinct);
            feedback.append(spec.afterPass ? spec.afterPass(ctx, run, api) : '', continueBtn(api));
          } else if (passedOnce) feedback.append(continueBtn(api));
          else if (spec.distinct) feedback.append(h('p', {}, spec.distinct.prompt ?? L('ابحث الآن عن ضبط آخر ينجح أيضًا.', 'Now find another tune that also passes.')));
          announce(res.msg ?? L('وصلت الشحنة', 'Delivered'));
        } else if (res.pending) {
          // Part of a multi-flight task (e.g. bracketing a boundary): progress, not failure.
          feedback.append(h('p', {}, res.msg));
          if (passedOnce) feedback.append(continueBtn(api));
        } else {
          audio.cue('fail'); fv.mood = 'wince';
          if (spec.record === 'transfer' && attempts === 1) api.record('transfer', false);
          feedback.append(h('p.bad', {}, '✗ ', res.msg ?? L('ليس بعد.', 'Not yet.')));
          const co = coach(run, { ...(resolve(spec.coach, ctx, run, res) || {}), holdOk: res.holdOk });
          const f = co.top;
          if (f) { feedback.append(h('p.keeper-q', {}, f.text)); feedback.append(hintBox(f, api)); fv.o.extraMarks = () => [...(res.marks || []), { t: f.t, label: L('هنا يشير صاحب القنديل', 'the lantern keeper points here'), kind: 'coach' }]; }
          if (passedOnce) feedback.append(continueBtn(api));
          announce(res.msg ?? L('ليس بعد', 'Not yet'));
        }
        if (spec.compare && ctx.runs.length >= 2) feedback.append(h('details.cmp', { open: true }, h('summary', {}, L('قارِن بطيرتك السابقة', 'Compare with your previous flight')), compareTable(ctx.runs.at(-2), run, resolve(spec.compare, ctx) || {})));
        spec.onRun?.(ctx, run, res, api, feedback);
      });
      api.cleanup(off);
      if (spec.autoLaunch) setTimeout(() => fv.launch(), 400);
    },
  };
}

function tuneOf(cfg, keys = []) { const t = {}; for (const k of keys) t[k] = getPath(cfg, k.includes('.') ? k : `ctrl.${k}`); return t; }
function uniqueTunes(passes, keys) { const out = []; for (const p of passes) if (!out.some((o) => keys.every((k) => Math.abs((o.tune[k] ?? 0) - (p.tune[k] ?? 0)) < 1e-9))) out.push(p); return out; }

// ---- predict ------------------------------------------------------------------------------------
// spec: { say, setup(ctx), freeze(log, sim), question, options, outcome(run, ctx, frozenSample) → id,
//         reveal(ctx, run, pickedId, correctId) → text, point: {say, ids, answer(ctx, s) → id, explain} }
export function predict(spec) {
  return {
    kind: 'predict', spec,
    enter(api) {
      const { ctx, fv } = api;
      api.keeper(resolve(spec.say, ctx), 'point');
      api.objective(resolve(spec.objective, ctx) ?? L('تنبّأ ثم شاهِد.', 'Predict, then watch.'));
      const setup = resolve(spec.setup, ctx);
      fv.setup({ ...setup, freeze: spec.freeze, ghost: false });
      const ui = h('div.beat-predict');
      const qbox = h('div.question', { hidden: !spec.askBefore });
      const fb = h('div.feedback', { role: 'status' });
      ui.append(h('p.small', {}, spec.askBefore ? L('اختر تنبؤك ثم أقلِع.', 'Make your prediction, then launch.') : L('أقلِع، وستتوقف الطيرة عند اللحظة المسؤول عنها.', 'Launch. The flight will pause at the moment in question.')), qbox, fb);
      api.ui(ui);
      let picked = null, frozenSample = null, first = true;
      const options = resolve(spec.options, ctx);
      const ask = () => {
        qbox.hidden = false; clear(qbox);
        qbox.append(h('p.q', {}, resolve(spec.question, ctx, frozenSample)));
        const btns = options.map((o) => h('button.btn.option', { type: 'button', onclick: () => {
          picked = o.id; btns.forEach((b) => { b.disabled = true; b.classList.toggle('picked', b === btns[options.indexOf(o)]); });
          fb.append(h('p.small', {}, L('ثُبِّت تنبؤك، وتُستأنف الطيرة…', 'Prediction locked in. Resuming the flight…')));
          setTimeout(() => { if (spec.askBefore && fv.session.status === 'ready') fv.launch(); else fv.session.launch(); }, spec.askBefore ? 100 : 350);
        } }, o.text));
        qbox.append(h('div.options', {}, btns));
        audio.cue('ask');
        setTimeout(() => btns[0]?.focus({ preventScroll: true }), 30);
      };
      if (spec.askBefore) ask();
      const offF = fv.on('freeze', (k) => { frozenSample = fv.session.log[k]; fv.mood = 'point'; if (!spec.askBefore) ask(); if (spec.onFreeze) spec.onFreeze(ctx, frozenSample, api); });
      const offD = fv.on('done', (run) => {
        if (!picked) { fb.append(h('p.small', {}, L('تنبّأ أولًا، ثم أعِد الطيرة (R).', 'Make a prediction first, then fly again (R).'))); return; }
        ctx.runs.push(run); ctx.lastRun = run;
        const truth = spec.outcome(run, ctx, frozenSample);
        const ok = picked === truth;
        const counted = api.record(spec.record ?? 'prediction', ok, { firstTry: first });
        first = false;
        clear(fb);
        fb.append(h(ok ? 'p.ok' : 'p.bad', {}, ok ? L('✓ وافق تنبؤك الطيرة.', '✓ Your prediction matched the flight.') : L(`✗ جرت الطيرة على غير ما تنبأتَ: ${options.find((o) => o.id === truth)?.text ?? truth}.`, `✗ The flight did something other than you predicted: ${options.find((o) => o.id === truth)?.text ?? truth}.`)));
        fb.append(h('p', {}, resolve(spec.reveal, ctx, run, picked, truth, frozenSample)));
        if (!counted && ok) fb.append(h('p.small', {}, L('التنبؤ بعد المراجعة يُسجَّل ولا يُحسب في الإتقان.', 'A prediction made after a review is recorded but does not count toward mastery.')));
        ctx.picks[spec.id ?? 'predict'] = { picked, truth, ok };
        if (spec.point) {
          const pt = spec.point;
          const s = frozenSample ?? run.log[0];
          fv.session.scrub(s.k);
          const pq = h('div.question', {}, h('p.q', {}, resolve(pt.say, ctx, s)));
          const pfb = h('div.feedback');
          fb.append(pq, pfb);
          let pfirst = true;
          fv.setHot(pt.ids, (id) => {
            const ans = pt.answer(ctx, s);
            const good = id === ans;
            api.record('explanation', good, { firstTry: pfirst }); pfirst = false;
            clear(pfb);
            pfb.append(h(good ? 'p.ok' : 'p.bad', {}, good ? '✓ ' : '✗ ', resolve(pt.explain, ctx, s, id, ans)));
            if (good) { fv.setHot(null); pfb.append(continueBtn(api)); }
          });
          pq.append(h('p.small', {}, L('انقر العنصر في مشهد الوادي أو المسه.', 'Click or tap the element in the canyon view.')));
        } else fb.append(continueBtn(api));
      });
      api.cleanup(offF); api.cleanup(offD); api.cleanup(() => fv.setHot(null));
    },
  };
}

// ---- choice -------------------------------------------------------------------------------------
export function choice(spec) {
  return {
    kind: 'choice', spec,
    enter(api) {
      const { ctx } = api;
      if (spec.say) api.keeper(resolve(spec.say, ctx), spec.mood ?? 'point');
      if (spec.objective) api.objective(resolve(spec.objective, ctx));
      if (spec.setup) api.fv.setup({ ...resolve(spec.setup, ctx), keepGhost: true });
      if (spec.prepare) spec.prepare(ctx, api);
      const ui = h('div.beat-choice');
      const fb = h('div.feedback', { role: 'status' });
      const opts = resolve(spec.options, ctx);
      const answer = resolve(spec.answer, ctx);
      let first = true, done = false;
      const btns = opts.map((o) => h('button.btn.option', { type: 'button', onclick: () => {
        if (done) return;
        const ok = Array.isArray(answer) ? answer.includes(o.id) : o.id === answer;
        api.record(spec.record ?? 'explanation', ok, { firstTry: first }); first = false;
        clear(fb);
        fb.append(h(ok ? 'p.ok' : 'p.bad', {}, ok ? '✓ ' : '✗ ', resolve(spec.feedback, ctx, o.id, answer) ?? (ok ? L('أصبتَ.', 'Right.') : L('لم تُصِب، فانظر في الشواهد مرة أخرى.', 'Not right. Look at the evidence again.'))));
        if (ok) { done = true; btns.forEach((b) => { b.disabled = true; }); fb.append(continueBtn(api)); audio.cue('ok'); }
        else { o.tried = true; btns[opts.indexOf(o)].classList.add('tried'); audio.cue('fail'); if (spec.hint) fb.append(h('p.small', {}, resolve(spec.hint, ctx))); }
      } }, o.text));
      ui.append(h('p.q', {}, resolve(spec.question, ctx)), h('div.options', {}, btns), fb);
      api.ui(ui);
    },
  };
}

// ---- numeric ------------------------------------------------------------------------------------
export function numeric(spec) {
  return {
    kind: 'numeric', spec,
    enter(api) {
      const { ctx } = api;
      if (spec.say) api.keeper(resolve(spec.say, ctx), 'point');
      if (spec.objective) api.objective(resolve(spec.objective, ctx));
      if (spec.setup) api.fv.setup({ ...resolve(spec.setup, ctx), keepGhost: true });
      if (spec.prepare) spec.prepare(ctx, api);
      const ui = h('div.beat-numeric');
      const fb = h('div.feedback', { role: 'status' });
      const input = h('input.answer', { type: 'text', inputmode: 'decimal', 'aria-label': L('جوابك', 'Your answer'), placeholder: L('عدد', 'number') });
      let first = true, done = false;
      const submit = () => {
        if (done) return;
        const truth = resolve(spec.value, ctx);
        const v = parseNumber(input.value);
        if (!Number.isFinite(v)) { clear(fb); fb.append(h('p.small', {}, L('اكتب عددًا.', 'Enter a number.'))); return; }
        const ok = numericOk(v, truth, resolve(spec.tol, ctx) || { rel: 0.05 });
        api.record(spec.record ?? 'explanation', ok, { firstTry: first }); first = false;
        clear(fb);
        if (ok) { done = true; fb.append(h('p.ok', {}, L(`✓ ${fmt(v, spec.digits ?? 2)} ${spec.unit ?? ''} — والقيمة من الطيرة ${fmt(truth, spec.digits ?? 3)} ${spec.unit ?? ''}.`, `✓ ${fmt(v, spec.digits ?? 2)} ${spec.unit ?? ''} — the flight gives ${fmt(truth, spec.digits ?? 3)} ${spec.unit ?? ''}.`))); if (spec.after) fb.append(h('p', {}, resolve(spec.after, ctx, truth))); fb.append(continueBtn(api)); audio.cue('ok'); }
        else {
          fb.append(h('p.bad', {}, L(`✗ القيمة ${fmt(v, spec.digits ?? 2)} ${spec.unit ?? ''} خارج حدّ السماح.`, `✗ The value ${fmt(v, spec.digits ?? 2)} ${spec.unit ?? ''} is outside the tolerance.`)));
          fb.append(hintBox({ hints: resolve(spec.hints, ctx, truth) || [], solution: resolve(spec.solution, ctx, truth) }, api));
          audio.cue('fail');
        }
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      ui.append(h('p.q', {}, resolve(spec.question, ctx)), h('div.answer-row', {}, input, h('span.unit', {}, spec.unit ?? ''), h('button.btn.primary', { type: 'button', onclick: submit }, L('تحقَّق', 'Check'))), h('p.small', {}, resolve(spec.tolText, ctx) ?? ''), fb);
      api.ui(ui);
      setTimeout(() => input.focus({ preventScroll: true }), 50);
    },
  };
}

// ---- segment ------------------------------------------------------------------------------------
// Select a stretch of the trace that shows something; graded by overlap with the computed interval.
export function segment(spec) {
  return {
    kind: 'segment', spec,
    enter(api) {
      const { ctx, fv } = api;
      if (spec.say) api.keeper(resolve(spec.say, ctx), 'point');
      if (spec.objective) api.objective(resolve(spec.objective, ctx));
      if (spec.setup) { fv.setup({ ...resolve(spec.setup, ctx), selectMode: true, keepGhost: true }); fv.session.completeNow(); }
      else fv.scope.setMode('select');
      fv.toggleScope(true);
      const ui = h('div.beat-segment');
      const fb = h('div.feedback', { role: 'status' });
      let sel = null, first = true;
      const selText = h('p.small', {}, L('اسحب على الراسم لتحدد مدة من الزمن.', 'Drag across the scope to select a stretch of time.'));
      const check = h('button.btn.primary', { type: 'button', disabled: true }, L('تحقَّق من التحديد', 'Check the selection'));
      const off = fv.on('change', (c) => { if (c && c.select) { sel = c.select; selText.textContent = L(`حدّدتَ ${fmt(sel[0], 2)}–${fmt(sel[1], 2)} s`, `You selected ${fmt(sel[0], 2)}–${fmt(sel[1], 2)} s`); check.disabled = sel[1] - sel[0] < 0.01; } });
      check.addEventListener('click', () => {
        const run = fv.session.lastRun ?? { log: fv.session.log, cfg: fv.session.cfg };
        const truth = spec.truth(run, ctx);
        const ok = segmentOk(sel, truth, spec.minIoU ?? 0.5);
        api.record(spec.record ?? 'explanation', ok, { firstTry: first }); first = false;
        clear(fb);
        const tt = Array.isArray(truth[0]) ? truth : [truth];
        if (ok) {
          fv.o.answerSegments = tt;
          fb.append(h('p.ok', {}, `✓ ${resolve(spec.okText, ctx, tt) ?? L('هذه هي المدة.', 'That is the stretch.')}`), continueBtn(api));
          fv.scope.setMode('scrub'); audio.cue('ok');
        } else {
          fb.append(h('p.bad', {}, '✗ ', resolve(spec.badText, ctx, sel, tt) ?? L('لا يوافق تحديدُك المدةَ التي تظهر في الطيرة.', 'Your selection does not match the stretch the flight shows.')));
          fb.append(hintBox({ hints: resolve(spec.hints, ctx, tt) || [], solution: L(`المدة المحسوبة: ${tt.map((s) => `${fmt(s[0], 2)}–${fmt(s[1], 2)} s`).join(' و')}.`, `The computed stretch is ${tt.map((s) => `${fmt(s[0], 2)}–${fmt(s[1], 2)} s`).join(' and ')}.`) }, api));
          audio.cue('fail');
        }
        fv.dirty = true;
      });
      ui.append(h('p.q', {}, resolve(spec.question, ctx)), selText, check, fb);
      api.ui(ui);
      api.cleanup(off); api.cleanup(() => { fv.scope.setMode('scrub'); fv.o.answerSegments = null; });
    },
  };
}

// ---- info and bridge ----------------------------------------------------------------------------
export function info(spec) {
  return {
    kind: 'info', spec,
    enter(api) {
      const { ctx } = api;
      api.keeper(resolve(spec.say, ctx), spec.mood ?? 'idle');
      if (spec.objective) api.objective(resolve(spec.objective, ctx));
      if (spec.setup) api.fv.setup({ ...resolve(spec.setup, ctx), keepGhost: true });
      if (spec.prepare) spec.prepare(ctx, api);
      const ui = h('div.beat-info');
      if (spec.body) ui.append(...[].concat(resolve(spec.body, ctx, api)));
      ui.append(continueBtn(api, spec.cta ?? L('تابِع ←', 'Continue →')));
      api.ui(ui);
    },
  };
}

// A quick visual bridge (slope, area, exponentials, complex poles, log scales): a small canvas
// redrawn from one slider, plus a one-line check question with a computed answer.
export function bridge(spec) {
  return {
    kind: 'bridge', spec,
    enter(api) {
      const { ctx } = api;
      api.keeper(resolve(spec.say, ctx), 'idle');
      if (spec.objective) api.objective(resolve(spec.objective, ctx));
      const cv = h('canvas.bridge-canvas', { width: 320, height: 180, role: 'img', 'aria-label': plain(spec.title) });
      const val = h('output');
      const slider = h('input.range', { type: 'range', min: spec.min, max: spec.max, step: spec.step, value: spec.value, 'aria-label': spec.sliderLabel });
      const draw = () => {
        const g = cv.getContext('2d'); const dpr = Math.min(2, devicePixelRatio || 1);
        const W = cv.clientWidth || 320, H = cv.clientHeight || 180;
        cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = '#1f1612'; g.fillRect(0, 0, W, H);
        const v = Number(slider.value); val.textContent = `${spec.sliderLabel} = ${fmt(v, 2)}`;
        spec.draw(g, W, H, v);
      };
      slider.addEventListener('input', draw);
      const ui = h('div.beat-bridge', {}, h('h3', {}, spec.title), cv, h('label.bridge-slider', {}, slider, val));
      api.ui(ui);
      requestAnimationFrame(draw);
      if (spec.check) {
        const sub = numeric({ question: spec.check.question, value: spec.check.value, tol: spec.check.tol, unit: spec.check.unit, record: 'explanation', hints: spec.check.hints, solution: spec.check.solution });
        const holder = h('div.bridge-check');
        ui.append(holder);
        sub.enter({ ...api, ui: (el) => holder.append(el), keeper: () => {}, objective: () => {} });
      } else ui.append(continueBtn(api));
    },
  };
}
