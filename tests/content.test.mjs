// Seeded solvability of Flight School content, played headlessly through the same beat specs the
// UI uses. Every scored flight must have a passing tune among the controls the mission exposes,
// every prediction outcome must come from the flight, and every computed answer must exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS } from '../src/game/content/index.js';
import { createSim } from '../src/sim/engine.js';
import { createRng, hashSeed } from '../src/sim/rng.js';
import { PARAMS, CHOICES, getPath, setPath } from '../src/game/params.js';
import { cfgDiff } from '../src/ui/beats.js';

const resolve = (v, ctx, ...a) => (typeof v === 'function' ? v(ctx, ...a) : v);

export function runCfg(cfg, { freeze, stopWhen } = {}) {
  const sim = createSim(cfg, []);
  let frozen = null;
  while (!sim.done) {
    sim.step();
    if (freeze && frozen === null && freeze(sim.log, sim)) frozen = sim.log.length - 1;
    if (stopWhen && stopWhen(sim.log, sim)) break;
  }
  return { run: { cfg: JSON.parse(JSON.stringify(cfg)), log: sim.log, fine: sim.fine, events: [], marks: sim.marks }, frozen };
}

function grid(setup) {
  const axes = [];
  for (const p of setup.params || []) {
    const o = typeof p === 'string' ? { id: p } : p;
    if (o.locked) continue;
    const P = { ...PARAMS[o.id], ...o };
    const n = Math.round((P.max - P.min) / P.step);
    const stride = Math.max(1, Math.ceil(n / 24));
    const vals = [];
    for (let i = 0; i <= n; i += stride) vals.push(Math.round((P.min + i * P.step) * 1e6) / 1e6);
    axes.push({ path: P.path, vals });
  }
  // Choices (windup protection, derivative source, …) are searched too.
  for (const c of setup.choices || []) {
    const o = typeof c === 'string' ? { id: c } : c;
    const C = { ...CHOICES[o.id], ...o };
    axes.unshift({ path: C.path, vals: (C.options || []).map((x) => x[0]) });
  }
  const combos = [[]];
  for (const ax of axes) { const next = []; for (const c of combos) for (const v of ax.vals) next.push([...c, [ax.path, v]]); combos.splice(0, combos.length, ...next); }
  return combos;
}

function playFly(spec, ctx) {
  const setup = resolve(spec.setup, ctx);
  const base = JSON.parse(JSON.stringify(setup.cfg));
  const prep = (cfg) => { const c = JSON.parse(JSON.stringify(cfg)); if (setup.mutate) setup.mutate(c); return c; };   // what FlightView flies
  // The untouched starting tune
  const first = runCfg(prep(base), { stopWhen: setup.stopWhen }).run;
  ctx.runs.push(first); ctx.lastRun = first;
  const firstRes = spec.check(first, ctx);
  const passes = firstRes.ok ? [first] : [];
  const need = spec.distinct?.n ?? 1;
  const keyOf = (cfg) => JSON.stringify((spec.distinct?.keys || []).map((k) => getPath(cfg, `ctrl.${k}`)));
  const distinct = new Set(passes.map((r) => keyOf(r.cfg)));
  for (const combo of grid(setup)) {
    if (distinct.size >= need && passes.length) break;
    const cfg = JSON.parse(JSON.stringify(base));
    for (const [path, v] of combo) setPath(cfg, path, v);
    if (setup.stopWhen) continue;   // manual flights are checked separately
    const { run } = runCfg(prep(cfg));
    ctx.runs.push(run); ctx.lastRun = run;
    const res = spec.check(run, ctx);
    if (res.ok && (!spec.distinct || !distinct.has(keyOf(cfg)))) { passes.push(run); distinct.add(keyOf(cfg)); }
  }
  if (passes.length) { ctx.lastRun = passes.at(-1); spec.onPass?.(ctx, passes.at(-1), passes.map((run) => ({ run }))); }
  return { firstOk: firstRes.ok, passes, distinct: distinct.size, need, manual: !!setup.stopWhen };
}

// A scripted manual pilot for chapter 1: hold “up” until near the light, release, then trim.
function manualPilot(setup, check) {
  const cfg = JSON.parse(JSON.stringify(setup.cfg));
  for (const tUp of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
    const sim = createSim(cfg, [{ type: 'manual', delta: 3, k: 0 }, { type: 'manual', delta: 0, k: Math.round(tUp / 0.01) }]);
    while (!sim.done) { sim.step(); if (setup.stopWhen(sim.log)) break; }
    const run = { cfg, log: sim.log };
    if (check(run).ok) return { ok: true, tUp };
  }
  return { ok: false };
}

for (const ch of CHAPTERS) {
  for (const m of ch.missions) for (const attempt of m.vars ? [0, 1, 2, 3] : [0]) {
    test(`content ${ch.num ?? ch.id}.${m.id}${m.vars ? ` attempt ${attempt}` : ''}: every beat is solvable and graded from data`, () => {
      const rng = createRng(hashSeed(m.id, attempt));
      const ctx = { vars: m.vars ? m.vars(rng) : {}, runs: [], picks: {}, store: {}, rng, attempt, flags: {} };
      for (const [i, beat] of m.beats.entries()) {
        const spec = beat.spec;
        if (!spec) { ctx.store.explored = true; continue; }   // UI-only beats (dragging, matching)
        const where = `${m.id} beat ${i + 1} (${beat.kind})`;
        if (beat.kind === 'fly') {
          const setup = resolve(spec.setup, ctx);
          if (spec.tryGraph) {   // Workshop: the starting blocks fail some case, the reference design passes every case
            assert.ok(!spec.tryGraph(spec.start(), ctx).ok, `${where}: the starting blocks already pass`);
            const res = spec.tryGraph(spec.solution, ctx);
            assert.ok(res.ok, `${where}: the reference design fails: ${res.cases.filter((c) => !c.ok).map((c) => `${c.label}: ${c.msg}`).join('; ')}`);
            continue;
          }
          if (setup.stopWhen) { const r = manualPilot(setup, (run) => spec.check(run, ctx)); assert.ok(r.ok, `${where}: scripted manual pilot could not pass`); ctx.lastRun = null; continue; }
          const r = playFly(spec, ctx);
          assert.ok(r.passes.length > 0, `${where}: no passing tune found in the exposed controls`);
          assert.ok(r.distinct >= r.need, `${where}: needs ${r.need} distinct passing tunes, found ${r.distinct}`);
          if ((spec.record === 'control' || spec.record === 'transfer') && !spec.startMayPass) assert.ok(!r.firstOk, `${where}: the untouched starting tune already passes`);
        } else if (beat.kind === 'predict') {
          const setup = resolve(spec.setup, ctx);
          const { run, frozen } = runCfg(setup.cfg, { freeze: spec.freeze });
          if (spec.freeze) assert.ok(frozen !== null, `${where}: the freeze moment never happens`);
          ctx.runs.push(run); ctx.lastRun = run;
          const truth = spec.outcome(run, ctx, frozen !== null ? run.log[frozen] : null);
          const ids = resolve(spec.options, ctx).map((o) => o.id);
          assert.ok(ids.includes(truth), `${where}: outcome ${truth} is not an option`);
          const text = resolve(spec.reveal, ctx, run, truth, truth, frozen !== null ? run.log[frozen] : null);
          assert.equal(typeof text, 'string');
          assert.ok(!/NaN|undefined/.test(text), `${where}: reveal text has NaN/undefined: ${text}`);
          if (spec.point) assert.ok(spec.point.ids.includes(spec.point.answer(ctx, run.log[frozen ?? 0])));
        } else if (beat.kind === 'choice') {
          if (spec.prepare) spec.prepare(ctx, { fv: { session: { scrub() {} } } });
          const opts = resolve(spec.options, ctx), ans = resolve(spec.answer, ctx);
          const ids = opts.map((o) => o.id);
          for (const a of [].concat(ans)) assert.ok(ids.includes(a), `${where}: answer ${a} not among options ${ids}`);
          const q = resolve(spec.question, ctx); assert.ok(!/NaN|undefined/.test(q), `${where}: ${q}`);
        } else if (beat.kind === 'numeric') {
          if (spec.prepare) spec.prepare(ctx, { fv: { session: { scrub() {} } } });
          const v = resolve(spec.value, ctx);
          assert.ok(Number.isFinite(v), `${where}: computed answer is not finite (${v})`);
          const q = resolve(spec.question, ctx); assert.ok(!/NaN|undefined/.test(q), `${where}: ${q}`);
        } else if (beat.kind === 'segment') {
          const run = ctx.lastRun ?? (spec.setup ? runCfg(resolve(spec.setup, ctx).cfg).run : null);
          const t = spec.truth(run, ctx);
          const segs = Array.isArray(t[0]) ? t : [t];
          for (const s of segs) assert.ok(Number.isFinite(s[0]) && s[1] > s[0], `${where}: bad truth interval ${s}`);
        } else if (beat.kind === 'explore') {
          // every knob, changed alone to its test value, must be detected as a single change and produce a measured effect
          const base = spec.base(); const baseRun = runCfg(base).run;
          for (const k of spec.knobs) {
            const cfg = JSON.parse(JSON.stringify(base)); setPath(cfg, k.path, k.test);
            const d = cfgDiff(base, cfg); assert.equal(d.length, 1, `${where}: ${k.name} should be one change`);
            const r = spec.classify(runCfg(cfg).run, baseRun);
            assert.ok(Number.isFinite(r.peak) && r.text && !/NaN|undefined/.test(r.text), `${where}: ${k.name} → ${r.text}`);
            assert.notEqual(r.text, spec.classify(baseRun, baseRun).text, `${where}: ${k.name} at ${k.test} shows no different behaviour`);
          }
        } else if (beat.kind === 'diagnose') {
          const cs = spec.caseOf(ctx);
          const run = runCfg(cs.cfg).run;
          const obs = spec.experiments.map((ex) => ex.run(cs.cfg, run, null));
          for (const o of obs) assert.ok(o.cls && !/NaN|undefined/.test(o.text), `${where}: ${o.text}`);
          assert.ok(spec.causes.some((c) => c.id === cs.id));
          assert.ok(!/NaN|undefined/.test(cs.why(run)));
          ctx.store.diagObs = ctx.store.diagObs || {}; ctx.store.diagObs[cs.id] = obs.map((o) => o.cls).join('/');
        } else if (beat.kind === 'bridge') {
          if (spec.check) assert.ok(Number.isFinite(resolve(spec.check.value, ctx)));
        }
      }
    });
  }
}
