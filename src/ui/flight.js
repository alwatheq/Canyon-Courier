// A flight on screen: launch, pause, single-step, slow motion, live inputs, freeze-at-event,
// scrubbing, retry with the same conditions, fresh weather, and branching from any instant.
// Physics advances only in whole controller samples, so the frame rate never changes a result.

import { createSim } from '../sim/engine.js';

let runCounter = 0;

export class FlightSession {
  constructor({ onChange = () => {}, onDone = () => {}, onFreeze = () => {} } = {}) {
    this.onChange = onChange; this.onDone = onDone; this.onFreeze = onFreeze;
    this.status = 'empty';          // empty | ready | flying | paused | frozen | done
    this.speed = 1; this.acc = 0;
    this.runs = [];                 // finished runs, newest last
    this.ghost = null;              // a finished run drawn faintly
    this.scrubK = null;
    this.freeze = null;             // (log, sim) => truthy to auto-pause (prediction moments)
    this.manualDelta = 0;
  }

  load(cfg, { freeze = null, label = null, keepGhost = true, stopWhen = undefined, events = [] } = {}) {
    this.cfg = JSON.parse(JSON.stringify(cfg));
    this.freeze = freeze; this.label = label; this.originalFreeze = freeze;
    if (stopWhen !== undefined) this.stopWhen = stopWhen;
    // events: recorded inputs to replay (the Workshop replays the player's own hand flying).
    this.replay = events; this.events = events.map((e) => ({ ...e }));
    this.sim = createSim(this.cfg, this.events.map((e) => ({ ...e })));
    this.sim.step();                // sample 0: the pad state is visible before launch
    this.status = 'ready'; this.acc = 0; this.scrubK = null; this.frozenAt = null;
    this.branchInfo = null;
    if (!keepGhost) this.ghost = null;
    this.manualDelta = 0;
    this.onChange('load');
  }

  get log() { return this.sim ? this.sim.log : []; }
  get fine() { return this.sim ? this.sim.fine : []; }
  get k() { return this.sim ? this.sim.k : 0; }
  get viewIndex() { const n = this.log.length - 1; return this.scrubK === null ? n : Math.max(0, Math.min(n, this.scrubK)); }
  get viewSample() { return this.log[this.viewIndex]; }
  get flying() { return this.status === 'flying'; }
  get canScrub() { return ['paused', 'frozen', 'done'].includes(this.status); }

  launch() {
    if (this.status === 'done') { this.retry(); }
    if (this.status === 'ready' || this.status === 'paused' || this.status === 'frozen') {
      if (this.status === 'frozen') this.freeze = null;   // resume past the prediction moment
      this.scrubK = null; this.status = 'flying'; this.onChange('launch');
    }
  }
  pause() { if (this.status === 'flying') { this.status = 'paused'; this.onChange('pause'); } }
  toggle() { if (this.status === 'flying') this.pause(); else this.launch(); }

  retry() { this.load(this.cfg, { freeze: this.originalFreeze, label: this.label, events: this.replay }); }
  freshWeather() {
    const cfg = { ...this.cfg, seed: (this.cfg.seed ?? 1) + 101 };
    if (cfg.weather) cfg.weather = { ...cfg.weather, seed: (cfg.weather.seed ?? 7) + 101, gustRate: this.cfg.weather?.gustRateOriginal ?? cfg.weather.gustRate };
    this.load(cfg, { freeze: this.freeze, label: this.label });
  }

  setSpeed(s) { this.speed = s; this.onChange('speed'); }

  // One controller sample, for “single step” while paused.
  stepOnce() {
    if (!this.sim || this.sim.done) return;
    if (this.status === 'ready' || this.status === 'flying') this.status = 'paused';
    this.scrubK = null;
    this.sim.step();
    if (this.sim.done) this.finish(); else this.onChange('step');
  }

  // Live input at the next sample (manual thrust, gusts, gain switches). Recorded for replay.
  live(ev) {
    if (!this.sim || this.sim.done) return;
    const e = this.sim.schedule({ ...ev });
    this.events.push(e);
    return e;
  }
  setManual(delta) {
    if (delta === this.manualDelta) return;
    this.manualDelta = delta;
    if (this.status === 'flying' || this.status === 'ready') this.live({ type: 'manual', delta });
  }

  tick(dtReal) {
    if (this.status !== 'flying' || !this.sim) return;
    this.acc += Math.min(dtReal, 0.1) * this.speed;
    const h = this.sim.h;
    let n = Math.floor(this.acc / h + 1e-9);
    this.acc -= n * h;
    while (n-- > 0) {
      if (!this.sim.step()) break;
      if (this.freeze && this.freeze(this.sim.log, this.sim)) {
        this.status = 'frozen'; this.frozenAt = this.sim.log.length - 1; this.originalFreeze = this.freeze;
        this.onFreeze(this.frozenAt); this.onChange('freeze');
        return;
      }
      if (this.sim.done || (this.stopWhen && this.stopWhen(this.sim.log, this.sim))) { this.finish(); return; }
    }
    this.onChange('tick');
  }

  // Run to completion without animation (used by Skip, tests and reduced motion).
  completeNow() {
    if (!this.sim) return;
    while (!this.sim.done) {
      this.sim.step();
      if (this.stopWhen && this.stopWhen(this.sim.log, this.sim)) break;
      if (this.freeze && this.status !== 'frozen' && this.freeze(this.sim.log, this.sim)) {
        this.status = 'frozen'; this.frozenAt = this.sim.log.length - 1; this.originalFreeze = this.freeze;
        this.onFreeze(this.frozenAt); this.onChange('freeze'); return;
      }
    }
    this.finish();
  }

  finish() {
    this.status = 'done';
    const run = {
      id: ++runCounter, cfg: this.cfg, events: this.events.slice(), log: this.sim.log, fine: this.sim.fine,
      marks: this.sim.marks.slice(), label: this.label, branch: this.branchInfo,
    };
    this.runs.push(run);
    if (this.runs.length > 12) this.runs.shift();
    this.lastRun = run;
    this.onDone(run);
    this.onChange('done');
  }

  // Ghost = the previous finished run (A/B comparisons keep the same initial state and weather).
  setGhost(run) { this.ghost = run; this.onChange('ghost'); }

  scrub(k) { if (!this.canScrub) return; this.scrubK = k; this.onChange('scrub'); }

  // Branch from sample k of the run on screen with one or more changes. The past is replayed
  // exactly (physics, controller memory, filter, delays, noise and gusts); the change is marked.
  branchFrom(k, changes, label = 'in-flight switch') {
    const keep = this.events.filter((e) => e.k < k);
    const base = this.lastRun && this.status === 'done' ? this.lastRun : null;
    if (base) this.ghost = base;
    this.events = [...keep, ...changes.map((c) => ({ ...c, k, kind: 'branch', label: c.label }))];
    this.sim = createSim(this.cfg, this.events);
    while (this.sim.k <= k) this.sim.step();
    this.branchInfo = { k, t: k * this.sim.h, label, changes };
    this.freeze = null;
    this.status = 'paused'; this.scrubK = null;
    this.onChange('branch');
  }
}
