// Instruction consistency: one input change moves the simulation, the plots, the worked numbers and
// the coach together; mastery needs all four kinds of evidence; the save survives a reload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fly, benchmarkConfig } from '../src/sim/engine.js';
import * as M from '../src/sim/metrics.js';
import { bode, margins } from '../src/sim/analysis.js';
import { workedSample } from '../src/game/numbers.js';
import { coach } from '../src/game/coach.js';
import { createProgress } from '../src/game/progress.js';

const nums = (text) => (text.replace(/−/g, '-').match(/-?\d+(\.\d+)?/g) || []).map(Number);

test('changing one input (Kd 0 → 2) changes the flight, the Bode/margin numbers, the worked sample and the coach consistently', () => {
  const A = benchmarkConfig(), B = benchmarkConfig({ ctrl: { Kd: 2 } });
  const la = fly(A).log, lb = fly(B).log;
  assert.ok(Math.abs(M.peak(la).y - 2.992) < 0.01 && Math.abs(M.peak(lb).y - 2.019) < 0.01);
  const p = A.params;
  const ta = Math.max(...bode('drone', p, A.ctrl).map((q) => q.magT)), tb = Math.max(...bode('drone', p, B.ctrl).map((q) => q.magT));
  assert.ok(ta > tb * 1.5, `resonant peak of T falls with damping (${ta.toFixed(2)} → ${tb.toFixed(2)})`);
  assert.ok(margins('drone', p, B.ctrl).pm > margins('drone', p, A.ctrl).pm + 20, 'phase margin rises');
  const i = 50;   // t = 0.5 s, climbing
  const wa = workedSample(A, la, i), wb = workedSample(B, lb, i);
  assert.ok(wa.some((l) => l.k === 'D' && /K_d = 0/.test(l.tex)));
  const dLine = wb.find((l) => l.k === 'D' && /^D = -K_d/.test(l.tex));
  assert.ok(dLine, 'worked sample shows the D arithmetic');
  const n = nums(dLine.tex.replace(/K_d/g, ''));
  assert.ok(Math.abs(Math.abs(n[0]) - 2) < 1e-9 && Math.abs(n.at(-1) - lb[i].D) < 1e-3, `D line ${dLine.tex} vs log D ${lb[i].D}`);
  // Sum line equals the logged uRaw, and hover + P + I + D = uRaw in the log at every sample.
  for (const s of lb) assert.ok(Math.abs(s.hover + s.ff + s.P + s.I + s.D - s.uRaw) < 1e-9);
  const sum = wb.find((l) => l.k === 'u' && /^u_\{raw\}/.test(l.tex));
  assert.ok(Math.abs(nums(sum.tex.replace(/\\mathrm\{[^}]*\}/g, '')).at(-1) - lb[i].uRaw) < 1e-3);
  // The coach's top finding is about the overshoot for Kd 0 and not for Kd 2.
  const ca = coach({ log: la, cfg: fly(A).cfg }, { r1: 2, ceiling: 2.2 }).top, cb = coach({ log: lb, cfg: fly(B).cfg }, { r1: 2, ceiling: 2.2 }).top;
  assert.ok(ca && /2\.99|القمة|القوس/.test(ca.text), `Kd 0 finding: ${ca?.text}`);
  assert.ok(!cb || cb.id !== ca.id, `Kd 2 finding differs: ${cb?.id}`);
});

function memStorage() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }

test('deliveries alone never award mastery; it needs first-try prediction and explanation, a control pass and a transfer', () => {
  const st = memStorage(); const p = createProgress(st);
  for (let i = 0; i < 10; i++) p.deliver();
  p.record('ch3', 'control', true);
  assert.equal(p.mastery('ch3').mastered, false);
  p.record('ch3', 'prediction', true, { firstTry: false });       // right only after a revision
  p.record('ch3', 'explanation', true, { firstTry: false });
  p.record('ch3', 'transfer', true);
  assert.equal(p.mastery('ch3').mastered, false, 'revised answers do not count');
  p.record('ch3', 'prediction', true, { firstTry: true });
  p.record('ch3', 'explanation', true, { firstTry: true });
  assert.equal(p.mastery('ch3').mastered, true);
});

test('save and reload: progress, settings and Lab setup survive a new session', () => {
  const st = memStorage(); const p = createProgress(st);
  p.completeMission('c1-light'); p.setting('muted', true); p.set('lab', { preset: 'bench', cfg: benchmarkConfig({ ctrl: { Kd: 2 } }) });
  p.saveComparison({ a: 'Kd 0', b: 'Kd 2', diff: ['ctrl.Kd 0→2'] });
  const q = createProgress(st);
  assert.equal(q.missionDone('c1-light'), true);
  assert.equal(q.setting('muted'), true);
  assert.equal(q.data.lab.cfg.ctrl.Kd, 2);
  assert.equal(q.data.comparisons.length, 1);
  // A corrupt save does not crash the game; it starts fresh.
  st.setItem('canyon-courier-v2', '{not json');
  assert.equal(createProgress(st).missionDone('c1-light'), false);
});
