// One verification command: `npm run verify` (add `-- --no-ui` to skip the browser checks).
// Prints the reference-experiment numbers measured from the simulator next to the brief's expected
// values, runs the unit/content tests, then the browser checks, and exits non-zero on any failure.

import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fly, benchmarkConfig } from '../src/sim/engine.js';
import * as M from '../src/sim/metrics.js';
import { criticalKp, droneRouthKp } from '../src/sim/analysis.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const rows = [];
const row = (what, expected, measured, pass) => rows.push({ what, expected, measured, pass });
const f = (v, d = 3) => (v == null ? '—' : Number(v).toFixed(d));

{ const lg = fly(benchmarkConfig()).log; const c = M.crossing(lg, 2); const pk = M.peak(lg);
  row('P only Kp 4: first crossing of 2 m', '≈ 1.01 s at ≈ +2.63 m/s', `${f(c.t)} s at ${f(c.v)} m/s`, Math.abs(c.t - 1.01) < 0.02 && Math.abs(c.v - 2.63) < 0.03);
  row('P only Kp 4: peak', '≈ 2.99 m', `${f(pk.y)} m`, Math.abs(pk.y - 2.99) < 0.02); }
{ const pk = M.peak(fly(benchmarkConfig({ ctrl: { Kd: 2 } })).log); row('Kp 4, Kd 2: peak', '≈ 2.02 m', `${f(pk.y)} m`, Math.abs(pk.y - 2.02) < 0.02); }
for (const Kd of [1, 1.75, 2, 2.25, 3]) {
  const lg = fly(benchmarkConfig({ ctrl: { Kd } })).log; const pk = M.peak(lg, { t1: 3 }).y; const hd = M.hold(lg, 2, 0.1, 1, 3);
  const pass = pk <= 2.2 && hd.ok; const want = Kd === 1 ? 'fails (overshoots)' : Kd === 3 ? 'fails (too slow)' : 'passes';
  row(`First arch (≤ 2.20 m, ±0.1 m for 1 s by 3 s), Kd ${Kd}`, want, `${pass ? 'passes' : 'fails'} (peak ${f(pk)} m, hold ${hd.ok ? `from ${f(hd.start, 2)} s` : 'no'})`, (want === 'passes') === pass);
}
{ const lg = fly(benchmarkConfig({ disturbances: [{ type: 'load', t0: 0, F: 2 }], duration: 30 })).log; const e = M.finalError(lg, 2);
  row('L = 2 N, P only Kp 4: equilibrium error', '0.50 m', `${f(e)} m`, Math.abs(e - 0.5) < 0.01); }
{ const lg = fly(benchmarkConfig({ ctrl: { Kd: 2, Ki: 1 }, disturbances: [{ type: 'load', t0: 0, F: 2 }], duration: 40 })).log; const last = lg.at(-1);
  row('L = 2 N, Kp 4 Kd 2 Ki 1: y and I at 40 s', 'y → 2 m, I → 2 N', `y ${f(last.y)} m, I ${f(last.I)} N`, Math.abs(last.y - 2) < 0.02 && Math.abs(last.I - 2) < 0.05); }
{ const p = { m: 1, b: 1.2, tau: 0.08, g: 9.81 };
  const routh = droneRouthKp(p), cont = criticalKp('drone', p, { Kp: 1, Tf: 0.04, h: 0.01 }), samp = criticalKp('drone', p, { Kp: 1, Tf: 0.04, h: 0.01 }, { discrete: true });
  row('Continuous critical Kp (Routh)', '16.44 N/m', `${f(routh, 2)} (Routh), ${f(cont, 2)} (poles)`, Math.abs(routh - 16.44) < 0.01 && Math.abs(cont - 16.44) < 0.05);
  row('Sampled critical Kp, exact ZOH at 10 ms', '≈ 15.39 N/m', `${f(samp, 2)} N/m`, Math.abs(samp - 15.39) < 0.05);
  const amp = (Kp) => { const lg = fly(benchmarkConfig({ ctrl: { Kp }, extra: { target: { r0: 0.01 } }, duration: 20 })).log; return [M.extrema(lg.filter((q) => q.t > 2 && q.t < 6)), M.extrema(lg.filter((q) => q.t > 15))]; };
  const grow = (Kp) => { const [a, b] = amp(Kp); const A = Math.max(...a.map((e) => Math.abs(e.y - 0.01))), B = Math.max(...b.map((e) => Math.abs(e.y - 0.01))); return B / A; };
  const g15 = grow(15), g16 = grow(16);
  row('Tiny step, Kp 15 vs 16 (sampled sim)', '15 decays, 16 grows', `amplitude ratio late/early: ${f(g15, 2)} vs ${f(g16, 2)}`, g15 < 1 && g16 > 1); }

console.log('\nReference experiment — measured by the simulator vs the brief');
for (const r of rows) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.what}\n        expected ${r.expected}; measured ${r.measured}`);
const benchFail = rows.filter((r) => !r.pass).length;

console.log('\nUnit, simulation and content tests: node --test tests/*.test.mjs');
const files = readdirSync(new URL('../tests/', import.meta.url)).filter((f) => f.endsWith('.test.mjs')).map((f) => `tests/${f}`);
const t = spawnSync(process.execPath, ['--test', ...files], { cwd: root, encoding: 'utf8' });
const tail = (t.stdout || '').split('\n').filter((l) => /^# (tests|pass|fail|cancelled|skipped|todo|duration)/.test(l));
console.log(tail.join('\n'));
const failed = (t.stdout || '').split('\n').filter((l) => /^not ok/.test(l));
if (failed.length) console.log(failed.join('\n'));

let ui = { status: 0, skipped: true };
if (!process.argv.includes('--no-ui')) {
  console.log('\nBrowser checks: node tools/ui-check.mjs');
  ui = spawnSync(process.execPath, ['tools/ui-check.mjs'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  console.log((ui.stdout || '').trim()); if (ui.stderr) console.log(ui.stderr.trim());
}

const ok = benchFail === 0 && t.status === 0 && ui.status === 0;
console.log(`\nverify: benchmark ${rows.length - benchFail}/${rows.length}, tests ${t.status === 0 ? 'pass' : 'FAIL'}, browser ${ui.skipped ? 'skipped' : ui.status === 0 ? 'pass' : 'FAIL'} → ${ok ? 'OK' : 'FAILED'}`);
process.exit(ok ? 0 : 1);
