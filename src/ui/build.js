// Workshop levels: the player builds the controller from blocks, a short program of rows evaluated
// top to bottom every controller sample (src/sim/controller.js evalGraph), and the same design is
// flown on every test case. Built on the ordinary fly beat, so feedback, ghost and records reuse it.
//
// spec: { id, say, objective, base(ctx) → cfg, scene, sources, palette, rows, out, outLocked,
//         cases: [{ label, patch(cfg) → cfg, scene }], pass(run, caseIndex, ctx) → { ok, msg, marks },
//         solution: { rows, out } (for the solvability test), par, unlock: { name() }, band,
//         watch: { logKey: name() } extra live readouts }
// Row flags: locked (fixed, shown greyed), keep (editable but not deletable), kLocked (fixed factor).

import { h, clear, fmt } from './dom.js';
import { fly } from './beats.js';
import { fly as simFly } from '../sim/engine.js';
import * as M from '../sim/metrics.js';
import { L } from '../i18n.js';

export const OPS = {
  sub: { n: 2, sym: '−', label: () => L('اطرح', 'subtract') },
  add: { n: 3, sym: '+', label: () => L('اجمع', 'add') },
  gain: { n: 1, sym: '×', label: () => L('اضرب', 'multiply') },
  delay: { n: 1, sym: 'z⁻¹', label: () => L('القيمة السابقة', 'previous value') },
  slope: { n: 1, sym: 'd/dt', label: () => L('الميل', 'slope') },
  integ: { n: 1, sym: '∫', label: () => L('الذاكرة', 'memory') },
};
const SOURCES = { r: () => L('الهدف', 'target'), y: () => L('الارتفاع', 'height'), w: () => L('دفع التحويم', 'hover thrust') };

const clone = (x) => JSON.parse(JSON.stringify(x));
const blockCount = (rows) => rows.filter((r) => !r.locked).length;

export function build(spec) {
  const rows = clone(spec.rows || []);
  let out = spec.out ?? rows.at(-1)?.id ?? 'w';
  let api0 = null;
  const cases = spec.cases?.length ? spec.cases : [{ label: L('الطيرة', 'the flight') }];
  const cfgFor = (g, i, ctx) => {
    const c = spec.base(ctx);
    c.ctrl = { ...c.ctrl, structure: 'graph', graph: clone(g) };
    return cases[i].patch ? cases[i].patch(c) : c;
  };
  // Every case is flown with the same design; the case on screen is graded from the run watched.
  const judge = (g, ctx, run) => {
    const res = cases.map((cs, i) => {
      const r = run && i === (ctx.store.case ?? 0) ? run : simFly(cfgFor(g, i, ctx));
      return { ...spec.pass(r, i, ctx), label: cs.label, i };
    });
    const ok = res.every((x) => x.ok), bad = res.filter((x) => !x.ok).length;
    const one = res[ctx.store.case ?? 0];
    const msg = cases.length < 2 ? one.msg : ok ? L(`نجح في الحالات كلها (${res.length}).`, `Passed every case (${res.length}).`) : L(`فشل في ${bad} من ${res.length} حالات.`, `Failed ${bad} of ${res.length} cases.`);
    return { ok, cases: res, marks: one.marks, msg };
  };

  return fly({
    ...spec,
    record: spec.record ?? 'control',
    coach: spec.coach ?? (() => ({ band: spec.band ?? 0.1 })),
    // For tests: grade any design headlessly, exactly as the screen does.
    tryGraph: (g, ctx) => judge(g, ctx, null),
    start: () => ({ rows: clone(spec.rows || []), out: spec.out }),
    setup: (ctx) => {
      ctx.store.case ??= 0;
      return {
        cfg: cfgFor({ rows, out }, ctx.store.case, ctx), scene: cases[ctx.store.case].scene ?? spec.scene,
        panels: spec.panels ?? ['height', 'thrust'], ghost: true, params: [], freeze: spec.freeze,
        mutate: (c) => { const n = cfgFor({ rows, out }, ctx.store.case, ctx); for (const k of Object.keys(c)) delete c[k]; Object.assign(c, n); },
      };
    },
    extraUI: (api) => editor(api),
    check: (run, ctx) => judge({ rows, out }, ctx, run),
    onRun: (ctx, run, res, api, feedback) => feedback.append(caseList(res, ctx)),
    afterPass: (ctx, run) => records(ctx, run),
  });

  function watch(i, ctx) {
    ctx.store.case = i;
    const fv = api0.fv;
    if (fv.session.status === 'flying') fv.session.pause();
    fv.o.scene = cases[i].scene ?? spec.scene;
    fv.freshRun(); fv.launch();
  }

  function caseList(res, ctx) {
    if (cases.length < 2) return '';
    return h('ul.cases', { 'aria-label': L('حالات الاختبار', 'Test cases') }, ...res.cases.map((x) => h('li', { class: x.ok ? 'ok' : 'bad' },
      h('span.mark', { 'aria-hidden': 'true' }, x.ok ? '✓' : '✗'), ' ', h('strong', {}, x.label), ' ', h('span.small', {}, x.msg ?? ''), ' ',
      x.i !== ctx.store.case ? h('button.btn.small', { type: 'button', onclick: () => watch(x.i, ctx) }, L('شاهِدها', 'Watch')) : h('span.small', {}, L('(على الشاشة)', '(on screen)')))));
  }

  // ---- the editor -------------------------------------------------------------------------------
  function editor(api) {
    api0 = api;
    const box = h('div.build', { 'data-test': 'build' });
    const srcIds = spec.sources ?? ['r', 'y', 'w'];
    const vals = new Map();
    const valEl = (id) => { const e = h('output.val', {}, ''); vals.set(id, e); return e; };
    const changed = () => { render(); if (api.fv.session.status !== 'flying') { api.fv.freshRun(); api.fv.updateTransport(); } };
    const label = (id) => (SOURCES[id] ? `${id} · ${SOURCES[id]()}` : id);
    // Rows run top to bottom, so a block reads sources and rows above it; only "previous value" may
    // read a row below (it returns that row's value from the last sample, which already exists).
    const inputsFor = (i, op) => [...srcIds, ...(op === 'delay' ? rows : rows.slice(0, i)).map((r) => r.id)];
    const sel = (opts, value, onchange, aria) => {
      const s = h('select', { 'aria-label': aria }, ...opts.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
      s.addEventListener('change', () => onchange(s.value));
      return s;
    };

    function render() {
      clear(box); vals.clear();
      box.append(h('div.srcs', {}, ...srcIds.map((id) => h('span.chip.src', {}, label(id), ' ', valEl(id))),
        ...Object.entries(spec.watch || {}).map(([k, name]) => h('span.chip.watch', {}, name(), ' ', valEl(`log:${k}`)))));
      const list = h('ol.rows');
      rows.forEach((row, i) => {
        const op = OPS[row.op];
        const ins = [];
        for (let k = 0; k < op.n; k++) {
          if (row.locked) { if (row.in[k]) ins.push(h('code.in', {}, row.in[k])); continue; }
          const opts = inputsFor(i, row.op).map((v) => [v, v]);
          if (row.op === 'add' && k === 2) opts.unshift(['', '—']);
          ins.push(sel(opts, row.in[k] ?? '', (v) => { if (v) row.in[k] = v; else row.in.length = 2; changed(); }, L(`المدخل ${k + 1} للصف ${row.id}`, `input ${k + 1} of row ${row.id}`)));
        }
        let kEl = null;
        if (row.op === 'gain') {
          if (row.locked || row.kLocked) kEl = h('code.k', {}, fmt(row.k, 2));
          else {
            kEl = h('input.k', { type: 'number', step: 'any', value: String(row.k ?? 1), 'aria-label': L(`المعامل في الصف ${row.id}`, `factor in row ${row.id}`) });
            kEl.addEventListener('change', () => { const x = Number(kEl.value); if (Number.isFinite(x)) { row.k = x; changed(); } });
          }
        }
        list.append(h('li.row', { class: row.locked ? 'locked' : '', 'data-row': row.id },
          h('span.id', {}, row.id, ' ='), h('span.op', { title: op.label() }, op.sym), ...ins, kEl, valEl(row.id),
          row.keep ? null : row.locked ? h('span.lock', { title: L('قطعة مثبّتة', 'fixed block'), 'aria-label': L('قطعة مثبّتة', 'fixed block') }, '🔒')
            : h('button.btn.small.del', { type: 'button', 'aria-label': L(`احذف الصف ${row.id}`, `delete row ${row.id}`), onclick: () => { rows.splice(i, 1); if (out === row.id) out = 'w'; changed(); } }, '×')));
      });
      box.append(list);
      box.append(h('div.palette', { role: 'group', 'aria-label': L('أضِف قطعة', 'Add a block') }, spec.palette?.length ? h('span.small', {}, L('أضِف:', 'Add:')) : null, ...(spec.palette ?? []).map((op) => h('button.btn.small', { type: 'button', 'data-op': op, onclick: () => {
        const id = 'abcdefghijkmnpqstuvxz'.split('').find((c) => !rows.some((r) => r.id === c) && !srcIds.includes(c));
        const first = op === 'delay' ? 'y' : rows.at(-1)?.id ?? 'y';
        rows.push({ id, op, in: Array(Math.min(OPS[op].n, 2)).fill(first), ...(op === 'gain' ? { k: 1 } : {}) });
        changed();
      } }, OPS[op].sym, ' ', OPS[op].label()))));
      const motorOpts = [...srcIds, ...rows.map((r) => r.id)].map((v) => [v, v]);
      box.append(h('div.motor', {}, h('span', {}, L('المحرك ←', 'motor ←'), ' '),
        spec.outLocked ? h('code', {}, out) : sel(motorOpts, out, (v) => { out = v; changed(); }, L('ما يُرسل إلى المحرك', 'what drives the motor')),
        h('span.small', {}, ' · ', L(`القطع: ${blockCount(rows)}`, `blocks: ${blockCount(rows)}`), spec.par ? L(` (المرجع ${spec.par})`, ` (par ${spec.par})`) : '')));
      update();
    }
    // Live values at the scope cursor: each block shows the number it held at that sample.
    function update() {
      const s = api.fv.session.viewSample;
      if (!s) return;
      const v = { r: s.r, y: s.ym, w: s.hover, ...(s.g || {}) };
      for (const [id, e] of vals) { const x = id.startsWith('log:') ? s[id.slice(4)] : v[id]; e.textContent = Number.isFinite(x) ? fmt(x, 2) : ''; }
    }
    api.cleanup(api.fv.on('change', update));
    render();
    return box;
  }

  // ---- records: the best per level, on separate axes (fewest blocks, fastest, least overshoot) ----
  function records(ctx, run) {
    const r1 = run.log.at(-1).r, r0 = run.log[0].y;
    const s = M.summarize(run.log, { r0, r1, band: spec.band ?? 0.1, window: 1 });
    const now = { blocks: blockCount(rows), settle: s.settled ? s.settle : null, overshoot: Math.max(0, s.overshoot ?? 0) };
    let best = now;
    if (ctx.progress) {
      const all = (ctx.progress.data.records ||= {}), old = all[spec.id] || {};
      best = {};
      for (const k of Object.keys(now)) best[k] = old[k] == null ? now[k] : now[k] == null ? old[k] : Math.min(old[k], now[k]);
      all[spec.id] = best; ctx.progress.save();
    }
    const cell = (k, unit, d) => h('td', {}, now[k] == null ? '—' : fmt(now[k], d, unit), h('span.small', {}, ` (${L('الأفضل', 'best')} ${best[k] == null ? '—' : fmt(best[k], d, unit)})`));
    return h('div.records', {},
      spec.unlock ? h('p.unlock', {}, '🔓 ', L(`قطعة جديدة: «${spec.unlock.name()}». بنيتَها بيدك، وستجدها جاهزة من الآن.`, `New block: “${spec.unlock.name()}”. You built it by hand; from now on it comes ready-made.`)) : null,
      h('table.metrics', {}, h('tbody', {},
        h('tr', {}, h('th', {}, L('القطع', 'blocks')), cell('blocks', '', 0)),
        h('tr', {}, h('th', {}, L('زمن الاستقرار', 'settling time')), cell('settle', 's', 2)),
        h('tr', {}, h('th', {}, L('التجاوز', 'overshoot')), cell('overshoot', '%', 1)))),
      h('p.small', {}, L('تحدٍّ: أقل قطعًا، أو أسرع، أو بلا تجاوز. لكلٍّ منها رقم قياسي مستقل.', 'Challenge: fewer blocks, faster, or no overshoot. Each is its own record.')));
  }
}

// One contract per case: hold within ±band for `hold` s, starting after t0 and finishing by
// `deadline`; optional ceiling and floor.
export function contract({ r, band = 0.1, hold = 1, deadline, ceiling, floor, t0 = 0 }) {
  return (run) => {
    const rr = r ?? run.log.at(-1).r;
    const hd = M.hold(run.log, rr, band, hold, deadline, t0);
    const pk = M.peak(run.log, { t0: 0.05 }).y, tr = M.trough(run.log, { t0: 0.05 }).y;
    const marks = hd.ok ? [{ t: hd.start, label: L('الثبات', 'hold'), kind: 'hold' }] : [];
    if (ceiling != null && pk >= ceiling) return { ok: false, msg: L(`اصطدم بالقوس (القمة ${fmt(pk, 2)} m)`, `hit the arch (peak ${fmt(pk, 2)} m)`), marks: [...marks, { t: run.log.find((p) => p.y >= ceiling).t, label: L('اصطدام', 'strike'), kind: 'coach' }] };
    if (floor != null && tr <= floor) return { ok: false, msg: L(`نزل إلى ${fmt(tr, 2)} m، تحت الحدّ ${fmt(floor, 2)} m`, `dropped to ${fmt(tr, 2)} m, below the ${fmt(floor, 2)} m floor`), marks: [...marks, { t: run.log.find((p) => p.y <= floor).t, label: L('تحت الحدّ', 'below the floor'), kind: 'coach' }] };
    if (!hd.ok) return { ok: false, msg: L(`لم يثبت ±${fmt(band, 2)} m مدة ${fmt(hold, 1)} s قبل ${fmt(deadline, 0)} s (انتهى عند ${fmt(run.log.at(-1).y, 2)} m)`, `did not hold ±${fmt(band, 2)} m for ${fmt(hold, 1)} s by ${fmt(deadline, 0)} s (ended at ${fmt(run.log.at(-1).y, 2)} m)`), marks };
    return { ok: true, msg: L(`ثبت من ${fmt(hd.start, 2)} s`, `held from ${fmt(hd.start, 2)} s`), marks };
  };
}
