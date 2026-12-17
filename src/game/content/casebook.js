// Casebook: “Kestrel is low”. Three flights, one symptom, three causes — a persistent load the
// controller cannot cancel without memory, a motor that cannot supply the force, and an altimeter
// that reads high. Experiments return real flight data; which experiment separates the causes is
// computed from the simulations, not written in.

import { h, clear } from '../../ui/dom.js';
import { choice, continueBtn } from '../../ui/beats.js';
import { diagnose } from './ch05-08.js';
import { drone, M, flyNow } from './common.js';
import { PAL } from '../../ui/world.js';

const G = 9.81;
export const DIAG_UMAX = 12;
export const DIAG_PARCEL = Math.round(((DIAG_UMAX + 0.06) / G - 1) * 1000) / 1000;   // weight just over the motor limit

export function caseCfg(id, extraLoad = 0) {
  const base = { target: { r0: 2 }, init: { y: 2, Fmatch: true }, duration: 10, params: { payload: DIAG_PARCEL } };
  const add = extraLoad ? { schedule: [{ t: 5, path: 'params.payload', value: DIAG_PARCEL + extraLoad / G, label: `+${extraLoad} N hung on` }] } : {};
  if (id === 'load') return drone({ ...base, ...add, ctrl: { Kp: 4, Kd: 2, Ki: 0 } });
  if (id === 'limit') return drone({ ...base, ...add, ctrl: { Kp: 4, Kd: 2, Ki: 1, aw: 'conditional' }, params: { ...base.params, uMax: DIAG_UMAX } });
  return drone({ ...base, ...add, ctrl: { Kp: 4, Kd: 2, Ki: 1 }, sensor: { bias: 0.3 } });
}

// Experiments: each returns { cls, text } computed from flights.
export const EXPERIMENTS = [
  {
    id: 'trusted', label: 'Trusted height reading', cost: 1,
    run(cfg, run, fv) {
      const lg = run.log, tail = lg.filter((p) => p.t >= 7);
      const off = tail.reduce((a, p) => a + (p.ym - p.y), 0) / tail.length;
      const y = tail.reduce((a, p) => a + p.y, 0) / tail.length, ym = tail.reduce((a, p) => a + p.ym, 0) / tail.length;
      if (fv) { fv.o.showMeasured = true; fv.o.alwaysMeasured = true; fv.dirty = true; }
      return Math.abs(off) > 0.05
        ? { cls: 'reads-high', text: `Rangefinder ${y.toFixed(2)} m, altimeter ${ym.toFixed(2)} m: the altimeter reads ${off.toFixed(2)} m high. The autopilot believes it is on the light.` }
        : { cls: 'agrees', text: `Rangefinder ${y.toFixed(2)} m, altimeter ${ym.toFixed(2)} m: they agree. Kestrel really is low, and the autopilot knows it.` };
    },
  },
  {
    id: 'limit', label: 'Inspect the thrust limit', cost: 1,
    run(cfg, run, fv) {
      const tail = run.log.filter((p) => p.t >= 7);
      const frac = tail.filter((p) => p.sat).length / tail.length;
      const req = tail.reduce((a, p) => a + p.uRaw, 0) / tail.length;
      if (fv) { fv.o.panels = ['height', 'thrust']; fv.o.gauge = true; fv.toggleScope(true); fv.dirty = true; }
      const lim = run.cfg.params.uMax ?? 20;
      return frac > 0.5
        ? { cls: 'pinned', text: `Requested ${req.toFixed(2)} N but the motor gives at most ${lim.toFixed(1)} N: pinned for ${(frac * 100).toFixed(0)} % of the last 3 s.` }
        : { cls: 'free', text: `Requested ${req.toFixed(2)} N, under the ${lim.toFixed(1)} N limit: the motor has authority to spare.` };
    },
  },
  {
    id: 'load', label: 'Hang on a known 1.5 N weight at 5 s', cost: 2,
    run(cfg, run, fv, id) {
      const caseId = id ?? cfg.meta?.caseId;
      const r = flyNow(caseCfg(caseId, 1.5));
      const lg = r.log;
      const before = 2 - M.at(lg, 4.9).y;
      const after = 2 - lg.at(-1).y;
      const slope = (M.at(lg, 10).y - M.at(lg, 8).y) / 2;
      if (fv) { fv.o.compare = () => [{ log: lg, color: '#c9a7ff', dash: [6, 4], label: 'with +1.5 N' }]; fv.dirty = true; }
      if (slope < -0.02) return { cls: 'sinks', text: `After the weight Kestrel kept sinking at ${(-slope * 100).toFixed(1)} cm/s and never settled (${lg.at(-1).y.toFixed(2)} m at 10 s).` };
      if (Math.abs(after - before) < 0.04) return { cls: 'unchanged', text: `It dipped and came back: ${before.toFixed(2)} m low before, ${after.toFixed(2)} m low after. The controller cancelled the new load.` };
      return { cls: 'lower', text: `It settled lower: ${before.toFixed(2)} m low before, ${after.toFixed(2)} m low after — ${(after - before).toFixed(3)} m more for 1.5 N, i.e. a stiffness of ${(1.5 / (after - before)).toFixed(1)} N/m.` };
    },
  },
];

export const CAUSES = [
  { id: 'load', text: 'A persistent load the controller cannot cancel (it needs integral action)' },
  { id: 'limit', text: 'The motor cannot supply the required force' },
  { id: 'sensor', text: 'The altimeter reads too high' },
];

// Which experiments give three different observations for the three causes?
export function separatingExperiments() {
  return EXPERIMENTS.filter((ex) => {
    const cls = CAUSES.map((c) => { const cfg = caseCfg(c.id); return ex.run(cfg, flyNow(cfg), null, c.id).cls; });
    return new Set(cls).size === CAUSES.length;
  }).map((ex) => ex.id);
}

const WHY = {
  load: (run) => `With P and D only, the extra ${(DIAG_PARCEL * G).toFixed(2)} N parcel weight must be carried by P = Kp·gap, so it settled ${(2 - run.log.at(-1).y).toFixed(2)} m low. Memory (I) would remove it.`,
  limit: (run) => `The parcel brings the weight to ${((1 + DIAG_PARCEL) * G).toFixed(2)} N, above the ${DIAG_UMAX} N motor limit. No tuning can fix that: lighten the load or get a stronger motor.`,
  sensor: (run) => `The altimeter reads 0.30 m high, so the controller holds the reading on the light and the real drone ${(2 - run.log.at(-1).y).toFixed(2)} m below it. Recalibrate the sensor; retuning cannot help.`,
};

function caseBeat(slot) {
  return diagnose({
    caseOf: (ctx) => { const id = ctx.vars.order[slot]; const cfg = caseCfg(id); cfg.meta = { caseId: id }; return { id, cfg, why: WHY[id] }; },
    say: (ctx) => `Case ${slot + 1} of 3. The villagers radio: “Kestrel is low again.” Same drone, same parcel, same light at 2 m. Is it the controller, the motor, or the sensor?`,
    experiments: EXPERIMENTS.map((ex) => ({ ...ex, run: (cfg, run, fv) => ex.run(cfg, run, fv, cfg.meta.caseId) })),
    causes: CAUSES,
  });
}

export const CASEBOOK = {
  id: 'casebook', num: null, title: 'Casebook: Kestrel is low', place: 'Ranger station', skill: 'Telling noisy measurement, real motion, persistent force and actuator authority apart with the smallest experiment.',
  missions: [
    {
      id: 'cb-low', title: 'Three low flights',
      vars: (rng) => { const o = ['load', 'limit', 'sensor']; for (let i = o.length - 1; i > 0; i--) { const j = rng.int(0, i); [o[i], o[j]] = [o[j], o[i]]; } return { order: o }; },
      explain: {
        show: () => 'Same symptom, three mechanisms. Each experiment measures something different: what the sensor says versus the truth, whether the motor is at its limit, and how the loop responds to a known change.',
        derive: ['Persistent load, no I: offset = L/Kp, and an extra known load ΔL moves it by ΔL/Kp — a finite, proportional change.', 'Actuator limit: the required force exceeds uMax; any extra load makes it sink steadily.', 'Sensor bias β: the loop drives the reading to the target, so the truth sits β below it; with I, an extra load is cancelled and the offset stays β.'],
      },
      beats: [
        caseBeat(0), caseBeat(1), caseBeat(2),
        choice({
          record: 'transfer',
          say: 'Back at the station. The ranger wants one test for next time, before anyone climbs to the relay.',
          question: 'Which single experiment would have told all three causes apart on its own?',
          options: EXPERIMENTS.map((e) => ({ id: e.id, text: e.label })).concat([{ id: 'none', text: 'None: at least two are always needed' }]),
          answer: () => { const s = separatingExperiments(); return s.length ? s : ['none']; },
          feedback: (ctx, id, ans) => (ans.includes(id) ? 'Yes. With a known extra load, the three mechanisms respond differently: a proportional extra sag (no I), steady sinking (no authority left), or full recovery (I cancels it while the sensor bias remains).' : id === 'trusted' ? 'The trusted reading separates the sensor case, but load and limit both show agreeing readings.' : id === 'limit' ? 'The limit inspection separates the motor case, but load and sensor both have authority to spare.' : 'Look at what each experiment showed in the three cases.'),
        }),
      ],
    },
  ],
};
void h; void clear; void continueBtn; void PAL;
