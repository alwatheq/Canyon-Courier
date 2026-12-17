// Mission screen: the canyon flight (largest area), the keeper's card with the current beat,
// and the linked three-depth explanation (Show me · Show the numbers · Derive it).

import { h, clear, fmt } from './dom.js';
import { FlightView } from './flightview.js';
import { workedSample } from '../game/numbers.js';
import { createRng, hashSeed } from '../sim/rng.js';
import { numeric, choice } from './beats.js';
import { drone, scene } from '../game/content/common.js';

export class MissionScreen {
  constructor(app, chapter, mission) {
    this.app = app; this.chapter = chapter; this.mission = mission;
    this.cleanups = []; this.i = 0;
    const attempt = (app.progress.data.missions[mission.id]?.attempts || 0);
    app.progress.touchMission(mission.id);
    // Seeded per attempt: transfer cases are fresh each time, but reproducible from the attempt number.
    const rng = createRng(hashSeed(mission.id, attempt));
    this.ctx = { vars: mission.vars ? mission.vars(rng) : {}, runs: [], picks: {}, store: {}, rng, attempt, flags: {} };
  }

  mount(root) {
    const m = this.mission, ch = this.chapter;
    this.objEl = h('p.objective', { 'aria-live': 'polite' });
    this.pips = h('ol.pips', { 'aria-label': 'Steps in this mission' });
    this.head = h('header.mhead', {},
      h('button.btn.small.back', { type: 'button', onclick: () => this.app.go('map'), 'aria-label': 'Back to the canyon map' }, '← Map'),
      h('div.mtitle', {}, h('span.chap', {}, ch.num ? `Chapter ${ch.num} · ${ch.title}` : ch.title), h('h1', {}, m.title)),
      this.objEl, this.pips);
    this.fvRoot = h('div.fv-root');
    this.say = h('p.say');
    this.beatUI = h('div.beat-ui');
    this.explainBox = h('div.explain');
    this.card = h('aside.keeper-card', { 'aria-label': 'Lantern keeper' },
      h('div.keeper-head', {}, h('span.lantern', { 'aria-hidden': 'true' }), h('span', {}, 'Lantern keeper')), this.say, this.beatUI, this.explainBox);
    this.root = h('div.screen.mission', {}, this.head, h('div.mbody', {}, this.fvRoot, this.card));
    root.append(this.root);
    this.headRO = new ResizeObserver(() => this.root.style.setProperty('--headH', `${this.head.offsetHeight}px`));
    this.headRO.observe(this.head);
    this.fv = new FlightView(this.fvRoot, {});
    this.fv.on('change', () => this.refreshNumbers());
    this.api = {
      ctx: this.ctx, fv: this.fv,
      keeper: (text, mood = 'idle') => { this.say.textContent = text || ''; this.fv.mood = mood; },
      objective: (text) => { this.objEl.textContent = text || ''; },
      ui: (el) => { clear(this.beatUI); this.beatUI.append(el); },
      next: () => this.next(),
      record: (kind, ok, o = {}) => this.app.progress.record(ch.id, kind, ok, o),
      deliver: () => this.app.progress.deliver(),
      cleanup: (f) => this.cleanups.push(f),
      flag: (k) => { this.ctx.flags[k] = true; },
    };
    this.buildPips();
    this.explain();
    // A calm default scene so beats that start with a question still show the canyon.
    this.fv.setup({ cfg: drone({ ctrl: { Kp: 4, Kd: 2 }, target: { r0: 2 }, init: { y: 2 }, duration: 6 }), scene: scene(), ghost: false });
    this.show(0);
  }

  buildPips() {
    clear(this.pips);
    this.mission.beats.forEach((b, i) => this.pips.append(h('li', { class: i < this.i ? 'done' : i === this.i ? 'now' : '', 'aria-current': i === this.i ? 'step' : undefined }, String(i + 1))));
  }

  show(i) {
    for (const f of this.cleanups.splice(0)) f();
    this.i = i; this.buildPips();
    const beat = this.mission.beats[i];
    this.fv.o && (this.fv.o.extraMarks = null);
    beat.enter(this.api);
    this.refreshNumbers();
  }

  next() {
    if (this.i + 1 < this.mission.beats.length) this.show(this.i + 1);
    else this.finish();
  }

  finish() {
    for (const f of this.cleanups.splice(0)) f();
    const p = this.app.progress;
    p.completeMission(this.mission.id);
    const mast = p.mastery(this.chapter.id);
    const nextM = this.app.nextMission(this.mission.id);
    clear(this.beatUI);
    this.api.keeper(this.mission.outro ?? 'Delivered. A window lights up down the valley.', 'cheer');
    this.objEl.textContent = 'Mission complete';
    this.beatUI.append(h('div.results', {},
      h('h3', {}, 'Mission complete'),
      h('ul.mastery', {}, ...['prediction', 'control', 'explanation', 'transfer'].map((k) => h(`li.${mast[k] ? 'yes' : 'no'}`, {}, `${mast[k] ? '✓' : '○'} ${k}`))),
      h('p.small', {}, mast.mastered ? `Chapter ${this.chapter.num} mastered: you predicted, controlled, explained and transferred.` : 'Mastery needs all four: a first-try prediction, a successful flight, a first-try explanation and a passed transfer case. Deliveries alone do not count.'),
      h('div.row', {}, nextM ? h('button.btn.primary', { type: 'button', onclick: () => this.app.openMission(nextM.chapter, nextM.mission) }, `Next: ${nextM.mission.title} →`) : null,
        h('button.btn', { type: 'button', onclick: () => this.app.go('map') }, 'Canyon map'))));
    this.app.toast(`${this.mission.title} complete`);
  }

  // Three linked depths. “Show the numbers” always uses the sample under the cursor.
  explain() {
    const ex = this.mission.explain;
    clear(this.explainBox);
    if (!ex) return;
    const tabs = ['Show me', 'Show the numbers', 'Derive it'];
    const panes = tabs.map(() => h('div.pane'));
    const btns = tabs.map((t, i) => h('button.tab', { type: 'button', role: 'tab', 'aria-selected': String(i === 0), onclick: () => sel(i) }, t));
    const sel = (i) => { btns.forEach((b, j) => b.setAttribute('aria-selected', String(i === j))); panes.forEach((p, j) => { p.hidden = i !== j; }); this.depth = i; this.refreshNumbers(); };
    this.explainBox.append(h('details.explain-box', { open: false }, h('summary', {}, 'Explain this flight'), h('div.tabs', { role: 'tablist' }, btns), ...panes));
    this.panes = panes; panes.forEach((p, j) => { p.hidden = j !== 0; });
    // Show me
    panes[0].append(this.showText = h('p'));
    if (ex.showCase) this.caseSlot(panes[0], ex.showCase);
    // Numbers
    panes[1].append(this.numList = h('ol.numbers'), h('p.small', {}, 'Scrub the scope to work through any other sample.'));
    if (ex.numbersCase) this.caseSlot(panes[1], ex.numbersCase);
    // Derive
    for (const para of [].concat(ex.derive || [])) panes[2].append(typeof para === 'string' ? h('p', {}, para) : para);
    if (ex.deriveCase) this.caseSlot(panes[2], ex.deriveCase);
    this.depth = 0;
  }

  caseSlot(pane, spec) {
    const holder = h('div.newcase', {}, h('h4', {}, 'New case'));
    const b = h('button.btn.small', { type: 'button' }, 'Try a new case');
    b.addEventListener('click', () => {
      b.remove();
      const beat = spec.type === 'choice' ? choice({ ...spec, record: 'explanation' }) : numeric({ ...spec, record: 'explanation' });
      beat.enter({ ...this.api, ui: (el) => holder.append(el), keeper: () => {}, objective: () => {}, next: () => holder.append(h('p.small', {}, 'Checked against the simulation.')) });
    });
    holder.append(b); pane.append(holder);
  }

  refreshNumbers() {
    const ex = this.mission.explain; if (!ex || !this.numList) return;
    const s = this.fv.session; const lg = s.log; if (!lg.length) return;
    const i = s.viewIndex, smp = lg[i];
    if (this.showText) this.showText.textContent = typeof ex.show === 'function' ? ex.show(this.ctx, smp, s) : ex.show ?? '';
    if (this.depth !== 1) return;
    clear(this.numList);
    for (const ln of workedSample(s.cfg, lg, i, s.events)) this.numList.append(h(`li.n-${ln.k}`, {}, ln.text));
  }

  unmount() { for (const f of this.cleanups.splice(0)) f(); this.headRO?.disconnect(); this.fv.destroy(); this.root.remove(); }
}
