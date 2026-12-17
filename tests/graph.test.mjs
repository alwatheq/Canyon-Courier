// The block controller (structure 'graph') must fly exactly like the built-in PID when built the same way,
// and the hand-built pieces (slope from a delay, memory from a delay feeding back) must equal the components.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fly } from '../src/sim/engine.js';
import { drone } from '../src/game/content/common.js';

const maxDiff = (a, b, key = 'y') => Math.max(...a.log.map((p, i) => Math.abs(p[key] - b.log[i][key])));

test('P + D built from blocks flies like the built-in PD (Tf = 0)', () => {
  const pid = fly(drone({ ctrl: { Kp: 6, Kd: 3, Tf: 0 }, duration: 4 }));
  const graph = fly(drone({ ctrl: { structure: 'graph', graph: { rows: [
    { id: 'e', op: 'sub', in: ['r', 'y'] },
    { id: 'p', op: 'gain', in: ['e'], k: 6 },
    { id: 'y1', op: 'delay', in: ['y'] },
    { id: 'dy', op: 'sub', in: ['y', 'y1'] },
    { id: 'v', op: 'gain', in: ['dy'], k: 100 },          // ÷h: the slope between samples is the speed
    { id: 'd', op: 'gain', in: ['v'], k: -3 },
    { id: 'u', op: 'add', in: ['w', 'p', 'd'] },
  ], out: 'u' } }, duration: 4 }));
  assert.ok(maxDiff(pid, graph) < 1e-9, `max height difference ${maxDiff(pid, graph)}`);
});

test('slope and integ components equal their hand-built versions', () => {
  const rows = [
    { id: 'e', op: 'sub', in: ['r', 'y'] },
    { id: 's0', op: 'delay', in: ['s'] },
    { id: 'eh', op: 'gain', in: ['e'], k: 0.01 },
    { id: 's', op: 'add', in: ['eh', 's0'] },              // memory: the sum feeds back on itself
    { id: 'si', op: 'integ', in: ['e'] },
    { id: 'y1', op: 'delay', in: ['y'] },
    { id: 'dy', op: 'sub', in: ['y', 'y1'] },
    { id: 'v', op: 'gain', in: ['dy'], k: 100 },
    { id: 'vs', op: 'slope', in: ['y'] },
    { id: 'u', op: 'add', in: ['w', 'e'] },
  ];
  const run = fly(drone({ ctrl: { structure: 'graph', graph: { rows, out: 'u' } }, duration: 3 }));
  const g = run.log.filter((p) => p.g).map((p) => p.g);
  assert.ok(g.length > 100);
  for (const x of g) {
    assert.ok(Math.abs(x.s - x.si) < 1e-9, `sum ${x.s} vs integ ${x.si}`);
    assert.ok(Math.abs(x.v - x.vs) < 1e-6, `slope ${x.v} vs component ${x.vs}`);
  }
});

test('without the hover-thrust source the drone cannot hold height (P alone sags under its weight)', () => {
  const run = fly(drone({ ctrl: { structure: 'graph', graph: { rows: [
    { id: 'e', op: 'sub', in: ['r', 'y'] }, { id: 'u', op: 'gain', in: ['e'], k: 8 }], out: 'u' } }, duration: 6 }));
  assert.ok(run.log.at(-1).y < 1, `final height ${run.log.at(-1).y}`);
});
