// Regression tests against numbers in Åström & Hägglund, "PID Controllers" (1995), and against
// closed-form results the Arabic lessons quote. Each test names where its expected value comes from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fly } from '../src/sim/engine.js';
import * as A from '../src/sim/analysis.js';
import * as M from '../src/sim/metrics.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);
const proc = (params, ctrl, extra = {}) => ({ plant: 'process', params: { K: 1, T: 1, n: 1, ...params }, ctrl: { Kp: 0, Ki: 0, Kd: 0, h: 0.01, hoverBias: 0, ...ctrl }, target: { r0: 1 }, init: { y: 0 }, duration: 40, seed: 1, ...extra });

test('process plant: first-order step response is K(1 − e^{−t/T}) (primer §exp)', () => {
  const run = fly(proc({ K: 2, T: 3 }, { ff: 1, h: 0.05 }, { target: { r0: 2 }, duration: 20 }));
  for (const t of [1, 3, 6, 12]) near(M.at(run.log, t).y, 2 * (1 - Math.exp(-t / 3)), 2e-3, `y(${t})`);
  near(M.crossing(run.log, 2 * 0.632).t, 3, 0.06, '63 % time equals T');
});

test('process plant: P control on 1/(s+1)^3 leaves offset 1/(1+K) (book ch. 3)', () => {
  for (const kp of [1, 2, 5]) {
    const run = fly(proc({ n: 3 }, { Kp: kp }));
    near(run.log.at(-1).y, kp / (1 + kp), 2e-3, `final y for Kp ${kp}`);
  }
});

test('process plant: ultimate gain of 1/(s+1)^3 is 8 (book §2.7, §4.3)', () => {
  near(A.criticalKp('process', { K: 1, T: 1, n: 3 }, { Kp: 1, Tf: 0 }), 8, 0.01, 'K_u');
});

test('relay feedback on 1/(s+1)^3 estimates K_u ≈ 4d/(πa) within 5 % of 8 (book eq. 2.36, describing-function estimate)', () => {
  const run = fly(proc({ n: 3 }, { mode: 'relay', relayD: 1 }, { target: { r0: 0 }, duration: 60 }));
  const tail = run.log.filter((p) => p.t > 30).map((p) => p.y);
  const a = (Math.max(...tail) - Math.min(...tail)) / 2;
  const ku = 4 / (Math.PI * a);
  assert.ok(Math.abs(ku - 8) / 8 < 0.05, `relay K_u estimate ${ku}`);
  // The estimate is low because the relay output is a square wave, not a sine. (The book prints only the
  // formula; 7.80 is a fine-step simulation value, h = 0.001, not a number from the book.)
  assert.ok(ku < 8, 'describing-function estimate is below the true value');
});

test('relay mode: on/off thermostat holds the heated case near its setpoint against a load (foundations f1-onoff)', () => {
  const CASE = { C1: 20, C2: 60, R12: 0.4, R2a: 0.5, Ta: -6, uMin: 0, uMax: 60 };
  const cfg = (ctrl, dist = []) => ({ plant: 'thermal', params: CASE, ctrl: { Kp: 0, Ki: 0, Kd: 0, h: 0.5, hoverBias: 0, ...ctrl }, target: { r0: 15 }, init: { y: -6, T1: -6 }, duration: 400, physicsDt: 0.05, fineDt: 0.5, seed: 1, disturbances: dist });
  const wind = [{ type: 'load', t0: 200, F: 6 }];
  // open loop: T2 = Ta + R2a·u → 42 W holds 15 °C, and the 6 W load drops it to 12 °C
  near(fly(cfg({ hoverBias: 42 })).log.at(-1).y, 15, 0.02, 'open loop 42 W');
  near(fly(cfg({ hoverBias: 42 }, wind)).log.at(-1).y, 12, 0.05, 'open loop with 6 W load');
  const run = fly(cfg({ mode: 'relay', relayHi: 60, relayLo: 0, relayHyst: 0.5 }, wind));
  const tail = run.log.filter((p) => p.t >= 250);
  assert.deepEqual([...new Set(tail.map((p) => p.u))].sort((a, b) => a - b), [0, 60], 'only two levels');
  const ys = tail.map((p) => p.y);
  assert.ok(Math.min(...ys) > 13.25 && Math.max(...ys) < 16.75, `stays near 15 °C: ${Math.min(...ys)}–${Math.max(...ys)}`);
});

test('drone with PID: lag-free Routh bound on Ki is (b + Kd)·Kp/m = 12.8 (chapter 4 lesson)', () => {
  const p = { m: 1, b: 1.2, tau: 0, uMin: 0, uMax: 20, g: 9.81 };
  const stable = (ki) => Math.max(...A.continuousPoles('drone', p, { Kp: 4, Kd: 2, Ki: ki, Tf: 0, h: 0.01 }).map((z) => z.re ?? z[0])) < 0;
  assert.ok(stable(12.5) && !stable(13.1), 'boundary between 12.5 and 13.1');
  // with the 0.08 s motor lag and the 0.04 s derivative filter the boundary drops to about 11.1–11.3
  const pl = { ...p, tau: 0.08 };
  const stableL = (ki) => Math.max(...A.continuousPoles('drone', pl, { Kp: 4, Kd: 2, Ki: ki, Tf: 0.04, h: 0.01 }).map((z) => z.re ?? z[0])) < 0;
  assert.ok(stableL(11.0) && !stableL(11.6), 'lagged boundary between 11.0 and 11.6');
});
