// The Lab: every parameter, presets (including the brief's benchmark), live gusts, loads and
// target steps, A/B comparison with a pinned run, CSV/JSON export and the frequency-domain views
// (Bode of L, S and T, pole maps, margins, critical gain) for the same configuration.

import { h, clear, fmt, download } from './dom.js';
import { FlightView, PAL } from './flightview.js';
import { compareTable, cfgDiff } from './beats.js';
import { drawBode, drawPoles } from './plots.js';
import { benchmarkConfig, normalizeConfig } from '../sim/engine.js';
import { bode, margins, continuousPoles, discretePoles, spectralRadius, maxReal, criticalKp, droneRouthKp } from '../sim/analysis.js';
import { PLANTS } from '../sim/plants.js';

const DRONE_PARAMS = ['Kp', 'Ki', 'Kd', 'Tf', 'h', 'bw', 'ramp', 'ff', 'Kaw', 'm', 'payload', 'b', 'tau', 'uMax', 'noise', 'bias', 'res', 'sdelay', 'delay'];
const CASCADE_PARAMS = ['KpO', 'vMax', 'KpV', 'KiV', 'Tf', 'h', 'm', 'payload', 'b', 'tau', 'uMax', 'noise', 'bias', 'res', 'sdelay', 'delay'];
const DRONE_CHOICES = ['structure', 'useI', 'useD', 'dSource', 'aw', 'schedule'];
const THERMAL_PARAMS = [
  { id: 'Kp', unit: 'W/K', max: 60, step: 0.5, label: 'Heater push' }, { id: 'Ki', unit: 'W/(K·s)', max: 5, step: 0.01, fine: 0.002, label: 'Memory' },
  { id: 'Kd', unit: 'W·s/K', max: 200, step: 1, label: 'Brake' }, 'Tf', { id: 'h', max: 2, step: 0.05 }, 'Kaw',
  { id: 'noise', unit: 'K', max: 0.5, step: 0.01 }, { id: 'delay', max: 30, step: 0.5, fine: 0.1 }];
const WINCH_PARAMS = [
  { id: 'Kp', unit: 'N·m/m', max: 40, step: 0.25 }, { id: 'Ki', unit: 'N·m/(m·s)', max: 20, step: 0.1 },
  { id: 'Kd', unit: 'N·m·s/m', max: 10, step: 0.05 }, 'Tf', 'h', 'Kaw', { id: 'uMax', unit: 'N·m', max: 15 }, 'noise', 'delay'];

const PRESETS = [
  { id: 'bench', name: 'Benchmark (brief): P only, Kp 4', note: 'm 1 kg, g 9.81, b 1.2 N·s/m, τ 0.08 s, 0–20 N, Kp 4, Ki 0, Kd 0, Tf 0.04 s, h 0.01 s, 0 → 2 m. Crosses 2 m at 1.007 s at 2.63 m/s; peak 2.99 m.',
    cfg: () => benchmarkConfig(), scene: { arches: [{ t0: 0, t1: 3, y: 2.2 }] } },
  { id: 'bench-d', name: 'Benchmark + Brake 2 (first arch)', note: 'Same drone with Kd 2: the first-arch contract passes (peak 2.02 m, holds ±10 cm from 1.58 s).',
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2 } }), scene: { arches: [{ t0: 0, t1: 3, y: 2.2 }] } },
  { id: 'pid-load', name: 'PID in a steady downdraft', note: 'A 2 N downdraft from 3 s. With memory on, I rebuilds the missing push and the offset vanishes.',
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1 }, disturbances: [{ type: 'load', t0: 3, F: 2 }], duration: 12 }) },
  { id: 'windup', name: 'Long climb with windup', note: 'Thrust limit 13 N, climb 0 → 8 m, high memory. Try the windup choices.',
    cfg: () => benchmarkConfig({ params: { uMax: 13 }, ctrl: { Kp: 4, Kd: 3, Ki: 2, aw: 'none' }, duration: 16, extra: { target: { r0: 8, steps: [] } } }), scene: { yMax: 11 } },
  { id: 'rain', name: 'Rain on the sensor', note: 'σ = 2 cm altimeter noise. Compare derivative on error vs measurement and the filter Tf.',
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1, Tf: 0.02 }, extra: { sensor: { noise: 0.02 }, target: { r0: 1, steps: [{ t: 3, r: 2 }] } } }) },
  { id: 'delay', name: 'Delayed relay', note: '60 ms transport delay and h = 0.03 s. Raise Kp until it rings.',
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1, h: 0.03 }, extra: { actuator: { delay: 0.06 } } }) },
  { id: 'cascade', name: 'Cascade: altitude → speed → thrust', note: 'Outer loop asks for a climb speed, inner loop tracks it. Speed limit caps the climb.',
    cfg: () => benchmarkConfig({ ctrl: { structure: 'cascade', KpO: 2, vMax: 2.5, KpV: 4, KiV: 4 }, duration: 8 }) },
  { id: 'payload', name: 'Heavy parcel, scheduled gains', note: '0.6 kg payload. Gain schedule scales the gains with the estimated mass.',
    cfg: () => benchmarkConfig({ params: { payload: 0.6 }, ctrl: { Kd: 2, Ki: 1, schedule: false, mEstimate: 1.6, ff: 0 }, duration: 8 }) },
  { id: 'thermal', name: 'Thermal medicine case (chapter 9)', note: 'Heater 0–60 W, night air −6 °C, target 4 °C. Two lags: an FOPDT fit is an approximation.', plant: 'thermal',
    cfg: () => ({ plant: 'thermal', ctrl: { Kp: 8, Ki: 0.08, Kd: 0, Tf: 1, h: 0.5, aw: 'conditional' }, target: { r0: 4 }, init: { y: -6 }, duration: 600 }), scene: { yMin: -8, yMax: 8, band: { half: 0.5 } } },
  { id: 'winch', name: 'Cliff winch (exam plant)', note: 'Crate 4 kg on a 0.1 m drum, motor lag 0.05 s, torque 0–8 N·m.', plant: 'winch',
    cfg: () => ({ plant: 'winch', ctrl: { Kp: 6, Ki: 2, Kd: 1.5, Tf: 0.03, h: 0.01, aw: 'conditional' }, target: { r0: 1.5 }, duration: 8 }), scene: { yMin: -0.3, yMax: 2.5 } },
];

const INJECT = {
  drone: [
    { label: 'Gust ↓ (3 N, 0.4 s)', ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.4, F: 3 }, label: 'gust ↓' }) },
    { label: 'Updraft ↑ (3 N)', ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.4, F: -3 }, label: 'updraft ↑' }) },
    { label: 'Downdraft on (2 N)', ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 2 }, label: 'downdraft 2 N' }) },
    { label: 'Downdraft off', ev: () => ({ type: 'endLoad', label: 'downdraft off' }) },
  ],
  thermal: [
    { label: 'Door opens (−15 W)', ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, t1: t + 60, F: 15 }, label: 'door open 60 s' }) },
    { label: 'Cold snap (steady 8 W loss)', ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 8 }, label: 'cold snap' }) },
  ],
  winch: [
    { label: 'Snag (20 N, 0.3 s)', ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.3, F: 20 }, label: 'snag' }) },
    { label: 'Extra crate (+15 N)', ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 15 }, label: 'extra crate' }) },
  ],
};

export class LabScreen {
  constructor(app) { this.app = app; this.preset = PRESETS[0]; this.pinned = null; this.tab = 'inject'; }

  mount(root) {
    document.title = 'Lab · Canyon Courier';
    this.presetSel = h('select', { 'aria-label': 'Preset', onchange: () => this.load(PRESETS.find((p) => p.id === this.presetSel.value)) },
      PRESETS.map((p) => h('option', { value: p.id }, p.name)));
    this.noteEl = h('p.objective');
    this.head = h('header.mhead', {},
      h('button.btn.small.back', { type: 'button', onclick: () => this.app.go('map'), 'aria-label': 'Back to the canyon map' }, '← Map'),
      h('div.mtitle', {}, h('span.chap', {}, 'Open workshop'), h('h1', {}, 'The Lab')),
      h('label.preset', {}, 'Preset ', this.presetSel), this.noteEl);
    this.fvRoot = h('div.fv-root');
    this.side = h('aside.keeper-card.lab-side', { 'aria-label': 'Lab tools' });
    this.root = h('div.screen.mission.lab', {}, this.head, h('div.mbody', {}, this.fvRoot, this.side));
    root.append(this.root);
    this.headRO = new ResizeObserver(() => this.root.style.setProperty('--headH', `${this.head.offsetHeight}px`)); this.headRO.observe(this.head);
    this.fv = new FlightView(this.fvRoot, {});
    this.fv.villages = this.app.villagesLit();
    this.fv.on('done', () => { this.renderTab(); });
    this.fv.on('param', (c) => {
      // the cascade has different gains, so switching architecture rebuilds the panel
      if (c.path === 'ctrl.structure') { const now = this.fv.currentCfg(); setTimeout(() => this.load(this.preset, now)); return; }
      if (this.tab === 'analysis') this.queueAnalysis();
    });
    this.buildSide();
    const saved = this.app.progress.data.lab;
    if (saved?.cfg) { const p = PRESETS.find((x) => x.id === saved.preset) || PRESETS[0]; this.presetSel.value = p.id; this.load({ ...p, note: `Your saved Lab setup (started from “${p.name}”). The panel shows its current values; the preset description no longer applies.` }, saved.cfg); }
    else this.load(PRESETS[0]);
  }

  load(preset, cfgOverride = null) {
    this.preset = preset;
    // normalised so every parameter the panel shows has its real value
    const cfg = normalizeConfig(cfgOverride ? JSON.parse(JSON.stringify(cfgOverride)) : preset.cfg());
    const plant = cfg.plant ?? 'drone';
    this.plant = plant;
    this.noteEl.textContent = preset.note;
    const casc = cfg.ctrl?.structure === 'cascade';
    const params = plant === 'thermal' ? THERMAL_PARAMS : plant === 'winch' ? WINCH_PARAMS : casc ? CASCADE_PARAMS : DRONE_PARAMS;
    const choices = plant === 'drone' ? DRONE_CHOICES : ['useI', 'useD', 'dSource', 'aw'];
    cfg.ctrl = { useI: true, useD: true, ...(cfg.ctrl || {}) };
    const P = PLANTS[plant];
    const r0 = cfg.target?.r0 ?? 0;
    const scene = { time: 'day', band: { half: plant === 'thermal' ? 0.5 : 0.1 }, yMin: -0.4, yMax: Math.max(3.2, r0 * 1.35), ground: null, ...(preset.scene || {}) };
    this.fv.setup({ cfg, scene, params, choices, allowFresh: true, allowBranch: true, ghost: true, keepGhost: false,
      panels: ['height', 'terms', 'thrust'], showMeasured: undefined,
      compare: () => (this.pinned && this.pinned.cfg.plant === plant ? [{ log: this.pinned.log, color: '#c9a7ff', dash: [6, 4], label: `pinned A: ${this.pinned.name}` }] : null),
      targetLabel: `target ${fmt(r0, 2, P.y.unit)}`,
    });
    this.renderTab();
  }

  buildSide() {
    const tabs = [['inject', 'Live events'], ['compare', 'A/B compare'], ['analysis', 'Analysis'], ['data', 'Save & export']];
    this.tabBtns = tabs.map(([id, label]) => h('button.tab', { type: 'button', role: 'tab', 'aria-selected': String(id === this.tab), onclick: () => { this.tab = id; this.tabBtns.forEach((b, i) => b.setAttribute('aria-selected', String(tabs[i][0] === id))); this.renderTab(); } }, label));
    this.pane = h('div.pane.lab-pane');
    this.side.append(h('div.tabs', { role: 'tablist' }, this.tabBtns), this.pane);
  }

  renderTab() {
    clear(this.pane);
    ({ inject: () => this.injectTab(), compare: () => this.compareTab(), analysis: () => this.analysisTab(), data: () => this.dataTab() })[this.tab]();
  }

  injectTab() {
    const s = this.fv.session;
    const P = PLANTS[this.plant];
    const note = h('p.small', { role: 'status' }, 'Launch, then inject while it flies. Every event is recorded, so Retry replays it exactly and the run can be exported.');
    const mk = (it) => h('button.btn', { type: 'button', onclick: () => {
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = 'Launch first — events are injected into a flight in progress.'; return; }
      const t = s.sim.k * s.sim.h;
      s.live(it.ev(t)); note.textContent = `${it.label} at ${fmt(t, 2)} s (recorded).`;
    } }, it.label);
    const tgt = h('input.num', { type: 'number', step: this.plant === 'thermal' ? 0.5 : 0.1, value: fmt(s.cfg.target.r0 + (this.plant === 'thermal' ? 2 : 0.5), 2).replace('−', '-'), 'aria-label': `New target in ${P.y.unit}` });
    const stepBtn = h('button.btn', { type: 'button', onclick: () => {
      const r = Number(tgt.value); if (!Number.isFinite(r)) return;
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = 'Launch first.'; return; }
      s.live({ type: 'target', r }); note.textContent = `Target step to ${fmt(r, 2, P.y.unit)} at ${fmt(s.sim.k * s.sim.h, 2)} s.`;
    } }, 'Step target');
    const manual = this.plant === 'drone' ? h('button.btn', { type: 'button', onclick: () => {
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = 'Launch first.'; return; }
      const auto = s.sim.ctrl.mode !== 'manual';
      s.live({ type: 'param', path: 'ctrl.mode', value: auto ? 'manual' : 'auto', label: auto ? 'to manual' : 'to autopilot' });
      note.textContent = auto ? 'Manual: hold ↑/↓ (or W/S) to add thrust. Switch back to see the handover.' : 'Back on autopilot.';
      this.fv.manual = auto; this.fv.manualPad.hidden = !auto; this.fv.updateTransport();
    } }, 'Manual ⇄ autopilot') : null;
    this.put(
      h('h3', {}, 'Live events'), h('div.btn-grid', {}, ...(INJECT[this.plant] || []).map(mk)),
      h('div.row', {}, h('label', {}, 'Target ', tgt, ` ${P.y.unit}`), stepBtn), manual ? h('div.row', {}, manual) : null, note,
      h('h3', {}, 'Run summary'), this.summaryEl());
  }

  summaryEl() {
    const run = this.fv.session.lastRun;
    if (!run) return h('p.small', {}, 'No finished run yet.');
    const P = PLANTS[run.cfg.plant];
    const t = compareTable(run, run, { labelA: 'this run', labelB: '', band: run.cfg.plant === 'thermal' ? 0.5 : 0.1 });
    t.querySelectorAll('tr').forEach((tr) => { tr.lastChild?.remove(); tr.lastChild?.remove(); });
    t.querySelector('p')?.remove();
    return h('div', {}, t, h('p.small', {}, `Units: height in ${P.y.unit}; metrics defined in the scope legend help. ${run.events.length} recorded event(s).`));
  }

  compareTab() {
    const run = this.fv.session.lastRun;
    const pinBtn = h('button.btn', { type: 'button', disabled: !run, onclick: () => {
      this.pinned = { ...run, name: this.describe(run) }; this.app.toast('Pinned as A'); this.renderTab(); this.fv.dirty = true;
    } }, run ? `📌 Pin latest run as A` : 'Fly a run to pin it');
    this.pane.append(h('h3', {}, 'A/B comparison'),
      h('p.small', {}, 'Pin a run as A, change one thing, fly again: the latest run is B. Same seed and same events make it a fair test; the table says when it is not.'), pinBtn);
    if (this.pinned && run && run.id !== this.pinned.id && this.pinned.cfg.plant === run.cfg.plant) {
      const diff = cfgDiff(this.pinned.cfg, run.cfg);
      const evA = JSON.stringify(this.pinned.events.map((e) => ({ ...e, seq: 0 }))), evB = JSON.stringify(run.events.map((e) => ({ ...e, seq: 0 })));
      this.put(compareTable(this.pinned, run, { labelA: 'A (pinned)', labelB: 'B (latest)', band: run.cfg.plant === 'thermal' ? 0.5 : 0.1 }),
        h('p.small', {}, diff.length > 1 ? `${diff.length} things changed — the difference cannot be pinned on one of them.` : diff.length === 1 ? 'Exactly one change: a clean comparison.' : 'Same configuration.'),
        evA !== evB ? h('p.small.warn', {}, 'The live events differ between A and B, so the conditions were not identical.') : null,
        h('button.btn.small', { type: 'button', onclick: () => {
          this.app.progress.saveComparison({ a: this.describe(this.pinned), b: this.describe(run), diff: diff.map((d) => `${d.path} ${d.a}→${d.b}`) });
          this.app.toast('Comparison saved');
        } }, 'Save this comparison'));
    } else if (this.pinned) this.pane.append(h('p.small', {}, `A = ${this.pinned.name}. Now change something and fly.`));
    const saved = this.app.progress.data.comparisons || [];
    if (saved.length) this.pane.append(h('details', {}, h('summary', {}, `Saved comparisons (${saved.length})`), h('ul.small', {}, saved.map((c) => h('li', {}, `${c.a}  vs  ${c.b}: ${(c.diff || []).join('; ') || 'no change'}`)))));
  }

  describe(run) {
    const c = run.cfg.ctrl;
    return c.structure === 'cascade' ? `cascade Kpo ${c.KpO} Kpv ${c.KpV} Kiv ${c.KiV}` : `Kp ${c.Kp} Ki ${c.useI === false ? 'off' : c.Ki} Kd ${c.useD === false ? 'off' : c.Kd}`;
  }

  put(...els) { this.pane.append(...els.filter(Boolean)); }

  queueAnalysis() { clearTimeout(this.at); this.at = setTimeout(() => this.renderTab(), 120); }

  analysisTab() {
    const cfg = this.fv.currentCfg();
    const plant = cfg.plant ?? 'drone';
    const P = PLANTS[plant];
    const params = { ...P.defaults, ...(cfg.params || {}) };
    const ctrl = { useP: true, useI: true, useD: true, Tf: 0.04, h: 0.01, ...cfg.ctrl };
    const delay = (cfg.actuator?.delay || 0) + (cfg.sensor?.delay || 0);
    if (ctrl.structure === 'cascade') {
      this.pane.append(h('h3', {}, 'Analysis'), h('p.small', {}, 'The frequency-domain views cover the single-loop PID. For the cascade, compare in time domain (A/B tab) or switch Architecture to single PID.'));
      return;
    }
    const sampledChk = h('input', { type: 'checkbox', checked: !!this.sampled, onchange: () => { this.sampled = sampledChk.checked; this.renderTab(); } });
    const bodeCv = h('canvas.plot', { role: 'img', 'aria-label': 'Bode plot of the loop gain L, sensitivity S and complementary sensitivity T' });
    const polesCv = h('canvas.plot.square', { role: 'img', 'aria-label': 'Closed-loop pole map' });
    const opt = { sampled: !!this.sampled };
    const mg = margins(plant, params, ctrl, delay, opt);
    const pts = bode(plant, params, ctrl, { wMin: plant === 'thermal' ? 0.0005 : 0.05, wMax: plant === 'thermal' ? 5 : 300, n: 260, delay, ...opt });
    let poles, stable, polesNote;
    if (this.sampled) { poles = discretePoles(plant, params, ctrl, delay); const rho = spectralRadius(poles); stable = rho < 1; polesNote = `largest |z| = ${fmt(rho, 4)}`; }
    else { poles = continuousPoles(plant, params, ctrl, delay); const mr = maxReal(poles); stable = mr < 0; polesNote = `largest Re s = ${fmt(mr, 3)} 1/s${delay ? ' (delay as 1st-order Padé)' : ''}`; }
    const kc = criticalKp(plant, params, ctrl, { discrete: !!this.sampled, delay });
    const kcOther = criticalKp(plant, params, ctrl, { discrete: !this.sampled, delay });
    const routh = plant === 'drone' && !ctrl.Ki && !ctrl.Kd && !delay ? droneRouthKp({ m: params.m + (params.payload || 0), b: params.b, tau: params.tau }) : null;
    const row = (k, v) => h('tr', {}, h('th', {}, k), h('td', {}, v));
    this.put(
      h('h3', {}, 'Analysis of the current tune'),
      h('label.chk', {}, sampledChk, ` include sampling (h = ${fmt(ctrl.h, 3)} s, zero-order hold)`),
      h('p.small.warn', {}, `Linear model: ${P.linear(params).assumptions}`),
      bodeCv,
      h('table.metrics', {}, h('tbody', {},
        row('crossover ωc', mg.wc ? `${fmt(mg.wc, 2)} rad/s` : 'none'),
        row('phase margin', mg.pm !== null ? `${fmt(mg.pm, 1)}°` : '—'),
        row('gain margin', mg.gm ? `${fmt(mg.gm, 2)}× (${fmt(mg.gmDb, 1)} dB) at ${fmt(mg.w180, 2)} rad/s` : 'infinite (phase never reaches −180°)'),
        row('peak sensitivity Ms', `${fmt(mg.Ms, 2)} at ${fmt(mg.wMs, 2)} rad/s`),
        row('bandwidth (|T| = 0.707)', mg.wb ? `${fmt(mg.wb, 2)} rad/s` : '—'),
        row('closed loop', `${stable ? 'stable' : 'UNSTABLE'} · ${polesNote}`),
        row(`critical Kp (${this.sampled ? 'sampled' : 'continuous'})`, Number.isFinite(kc) && kc ? fmt(kc, 3) : 'none found up to 200'),
        row(`critical Kp (${this.sampled ? 'continuous' : 'sampled'})`, Number.isFinite(kcOther) && kcOther ? fmt(kcOther, 3) : 'none found up to 200'),
        routh ? row('Routh bound (P only)', fmt(routh, 3)) : null)),
      h('p.small', {}, 'Critical Kp holds the other gains fixed and raises Kp until a closed-loop pole reaches the stability boundary.'),
      polesCv);
    requestAnimationFrame(() => {
      drawBode(bodeCv, pts, { series: [{ key: 'magL', label: '|L|', color: PAL.P }, { key: 'magS', label: '|S|', color: PAL.D, dash: [5, 3] }, { key: 'magT', label: '|T|', color: PAL.I, dash: [2, 3] }],
        markers: [{ w: mg.wc, label: 'ωc', color: PAL.target }, { w: mg.w180, label: '−180°', color: '#ff6b5e', row: 1 }], title: this.sampled ? 'sampled' : 'continuous' });
      drawPoles(polesCv, [{ poles, label: `${this.sampled ? 'z' : 's'} poles, current tune`, color: stable ? PAL.ok : '#ff6b5e' }], { discrete: !!this.sampled });
    });
  }

  dataTab() {
    const s = this.fv.session;
    const file = h('input', { type: 'file', accept: 'application/json', 'aria-label': 'Load a configuration JSON file', onchange: async () => {
      const f = file.files[0]; if (!f) return;
      try { const j = JSON.parse(await f.text()); const cfg = j.cfg || j; if (!cfg.ctrl) throw new Error('no ctrl section'); this.load({ ...this.preset, note: `Loaded ${f.name}` }, cfg); this.app.toast('Configuration loaded'); }
      catch (e) { this.app.toast(`Could not load: ${e.message}`); }
    } });
    this.pane.append(h('h3', {}, 'Save & export'),
      h('div.btn-grid', {},
        h('button.btn', { type: 'button', onclick: () => { this.app.progress.set('lab', { preset: this.preset.id, cfg: this.fv.currentCfg() }); this.app.toast('Lab setup saved in this browser'); } }, '💾 Save Lab setup'),
        h('button.btn', { type: 'button', onclick: () => { this.app.progress.set('lab', null); this.load(PRESETS[0]); this.presetSel.value = PRESETS[0].id; } }, 'Forget saved setup'),
        h('button.btn', { type: 'button', disabled: !s.lastRun, onclick: () => this.fv.exportCSV() }, '⤓ Last run: CSV + config'),
        h('button.btn', { type: 'button', onclick: () => download('canyon-courier-lab-config.json', JSON.stringify({ cfg: this.fv.currentCfg() }, null, 2), 'application/json') }, '⤓ Config only (JSON)')),
      h('label.small', {}, 'Load a config JSON: ', file),
      h('p.small', {}, 'The CSV has one row per controller sample: time, target, shaped target, true and measured height, error, P, I, D, feedforward, hover bias, requested and limited command, delivered thrust, load and saturation flag. The JSON holds the full configuration and recorded events, so the run is reproducible.'));
  }

  unmount() { clearTimeout(this.at); this.headRO?.disconnect(); this.fv.destroy(); this.root.remove(); }
}
