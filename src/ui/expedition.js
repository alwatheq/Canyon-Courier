// Expedition screen: seeded routes up the storm canyon. Choose a route (its exact net cost is shown
// before you commit), tune freely, fly once. Five vials win at once; leftover hours become optional
// rescues. All rules live in src/game/expedition.js.

import { h, clear, fmt, announce } from './dom.js';
import { MissionScreen } from './mission.js';
import { audio } from './audio.js';
import { hashSeed } from '../sim/rng.js';
import * as E from '../game/expedition.js';

const CH = { id: 'expedition', num: null, title: 'Expedition' };
const sceneFor = (route) => {
  const c = route.contract, cfg = route.cfg;
  const r = c.r, top = Math.max(r + 0.9, (c.ceiling?.y ?? 0) + 0.4, (c.overhang?.y ?? 0) + 0.4, (cfg.target.steps?.[0]?.r ?? 0), cfg.target.r0 + 0.8);
  const arches = [];
  if (c.ceiling) arches.push({ t0: 0, t1: c.ceiling.t1, y: c.ceiling.y });
  if (c.overhang) arches.push({ t0: c.overhang.t0 + 0.5, t1: cfg.duration, y: c.overhang.y });
  return { time: route.kind === 'noise' ? 'storm' : route.leg % 2 ? 'dusk' : 'day', band: { half: c.band }, yMin: Math.min(-0.4, (c.floorY ?? 0) - 0.4), yMax: Math.max(3.2, top), arches, deadline: c.deadline, floors: c.floorY != null ? [{ t0: c.floorT0 ?? 0, t1: cfg.duration, y: c.floorY }] : undefined };
};
const tuneText = (t) => Object.entries(t).map(([k, v]) => `${k} ${typeof v === 'number' ? fmt(v, 2) : v}`).join(', ');

export class ExpeditionScreen extends MissionScreen {
  constructor(app) {
    const mission = { id: 'expedition', title: 'Storm-canyon expedition', beats: [] };
    super(app, CH, mission);
    mission.beats = [{ enter: (api) => this.plan(api) }];
    const saved = app.progress.data.expedition;
    if (saved && saved.state && (saved.state.status === 'playing' || saved.state.status === 'won')) this.st = saved.state;
    else this.st = E.newExpedition(this.freshSeed());
    this.offerCache = new Map();
  }

  freshSeed() {
    const n = (this.app.progress.data.expeditionsStarted || 0);
    this.app.progress.set('expeditionsStarted', n + 1);
    return hashSeed('expedition', n) % 100000;
  }

  save() { this.app.progress.set('expedition', { state: this.st }); }

  offers() {
    const key = `${this.st.seed}:${this.st.leg}`;
    if (!this.offerCache.has(key)) this.offerCache.set(key, E.makeOffers(this.st.seed, this.st.leg));
    return this.offerCache.get(key);
  }

  mount(root) {
    super.mount(root);
    document.title = 'Expedition · Canyon Courier';
    this.save();
  }

  // Replace the step pips with the expedition status: storm clock, vials and the legs flown.
  buildPips() {
    clear(this.pips);
    const st = this.st; if (!st) return;
    this.pips.setAttribute('aria-label', 'Expedition progress');
    for (const leg of st.history) this.pips.append(h(`li.${leg.success ? 'done' : 'fail'}`, { title: `${leg.route}: ${leg.success ? 'delivered' : 'failed'} (${leg.success ? leg.cost : leg.cost + leg.penalty} h)` }, leg.success ? '✓' : '✗'));
    this.pips.append(h('li.now', {}, String(st.leg + 1)));
  }

  status() {
    const st = this.st;
    return `Seed ${st.seed} · Vials ${st.delivered}/${E.VIALS_TO_WIN}${st.won ? ` (won) · rescues ${st.rescues}` : ''} · Storm clock ${st.clock} h of ${st.clock0}`;
  }

  clockBar() {
    const st = this.st;
    return h('div.clockbar', { role: 'img', 'aria-label': `Storm clock: ${st.clock} of ${st.clock0} hours left` },
      ...Array.from({ length: st.clock0 }, (_, i) => h(`span.hour${i < st.clock ? '.left' : ''}`)));
  }

  plan(api) {
    this.buildPips();
    if (this.st.status === 'over' || this.st.status === 'lost') return this.end(api);
    const offers = this.offers();
    const before = this.st.status;
    this.st = E.checkStuck(this.st, offers);
    if (this.st.status !== before) { this.save(); return this.end(api); }
    const st = this.st;
    api.objective(this.status());
    api.keeper(st.won
      ? `Five vials delivered — the expedition is won and stays won. ${st.clock} storm hours remain: fly optional rescues, or stop here.`
      : st.leg === 0
        ? `The storm closes the canyon in ${st.clock} hours. Deliver ${E.VIALS_TO_WIN} vials. Each leg offers routes: long and safe, or short and demanding. You may retune freely — only time is scarce. A failed leg costs its hours plus a penalty.`
        : `Leg ${st.leg + 1}. ${st.clock} hours left, ${E.VIALS_TO_WIN - st.delivered} vial${E.VIALS_TO_WIN - st.delivered === 1 ? '' : 's'} to go.`, 'point');
    // Keep the canyon calm while planning (no route is flown before commitment).
    this.fv.setup({ cfg: offers[0] ? { ...offers[0].cfg, ctrl: { ...offers[0].cfg.ctrl, Kp: 4, Kd: 2 }, init: { y: offers[0].contract.r }, target: { r0: offers[0].contract.r }, disturbances: [], sensor: {}, actuator: {}, schedule: [] } : this.fv.session.cfg, scene: { time: 'day', band: { half: 0.1 } }, ghost: false, allowBranch: false, showGap: false });
    const cards = offers.map((r) => {
      const nc = E.netCost(r), ok = E.affordable(this.st, r);
      return h(`article.route${ok ? '' : '.unaffordable'}`, { 'aria-label': `${r.name}, ${r.tier}` },
        h('header', {}, h('h3', {}, r.name), h('span.tag', {}, r.chapters), h('span.tag.tier', {}, r.tier)),
        h('p.small', {}, r.desc),
        h('ul.contract', {}, ...E.checkContract(r.contract, [{ t: 0, y: 0, u: 0 }, { t: 1, y: 0, u: 0 }]).items.map((i) => h('li', {}, i.label)), r.contract.overhang ? h('li', {}, `stay under the ${r.contract.overhang.y} m ledge after the drop`) : null),
        h('p.cost', {}, h('strong', {}, `Success: −${-nc.success} h${st.won ? ', +1 rescue' : ', +1 vial'}`), ' · ', h('span', {}, `Failure: −${-nc.failure} h (${r.cost} + ${r.penalty} penalty), no vial`)),
        h('p.small', {}, `Controls: ${[...r.params, ...r.choices].join(', ')}`),
        h('button.btn.primary', { type: 'button', disabled: !ok, onclick: () => this.commit(api, r) }, ok ? `Commit to this route` : `Needs ${r.cost} h — ${this.st.clock} h left`));
    });
    api.ui(h('div.expedition', {},
      this.clockBar(),
      h('div.routes', {}, ...cards),
      h('div.row', {},
        st.won ? h('button.btn', { type: 'button', onclick: () => { this.st = E.stopRescues(this.st); this.save(); this.end(api); } }, 'End expedition (keep the win)') : null,
        h('button.btn.small', { type: 'button', onclick: () => this.restart(api) }, 'Abandon and start a new seed')),
      h('p.small', {}, 'Every route listed was checked: a tune using only its listed controls passes its contract in this simulation. Free retuning before launch; the first completed flight decides the leg.')));
  }

  commit(api, route) {
    const fv = this.fv;
    api.keeper(`${route.name} (${route.tier}). Set your controls, then launch once. The first completed flight decides; restarting mid-flight counts as a failed leg.`, 'point');
    api.objective(`${this.status()} · committed: ${route.name}`);
    const mutate = route.ffAt != null ? (c) => { const ff = c.ctrl.ff || 0; c.ctrl.ff = 0; c.schedule = [...(route.cfg.schedule || []), { t: route.ffAt, path: 'ctrl.ff', value: ff, label: ff ? `feedforward ${fmt(ff, 1)} N` : undefined, kind: 'switch' }]; } : null;
    fv.setup({ cfg: route.cfg, scene: sceneFor(route), params: route.params, choices: route.choices, mutate, ghost: false, allowBranch: false, label: route.name, showMeasured: route.kind === 'noise' ? true : undefined });
    let started = false, resolved = false;
    const fb = h('div.feedback', { role: 'status' });
    const offChange = fv.on('change', (why) => {
      if (why === 'launch') started = true;
      if (why === 'load' && started && !resolved) { resolved = true; this.resolve(api, route, false, null, fb, 'Restarted mid-flight: the leg counts as failed.'); }
    });
    const offDone = fv.on('done', (run) => { if (resolved) return; resolved = true; const g = E.gradeRoute(route, run.log); this.resolve(api, route, g.ok, g, fb); });
    api.cleanup(offChange); api.cleanup(offDone);
    api.ui(h('div.expedition', {}, this.clockBar(), h('h3', {}, route.name), h('p.small', {}, route.desc), h('p.cost', {}, `Success −${route.cost} h · Failure −${route.cost + route.penalty} h`), fb));
  }

  resolve(api, route, ok, grade, fb, note) {
    const wasWon = this.st.won;
    this.st = E.resolveLeg(this.st, route, ok);
    this.save();
    this.buildPips();
    api.objective(this.status());
    audio.cue(ok ? 'ok' : 'fail'); this.fv.mood = ok ? 'cheer' : 'wince';
    if (ok && !wasWon) api.deliver();
    clear(fb);
    fb.append(h(ok ? 'p.ok' : 'p.bad', {}, ok ? (wasWon ? '✓ Rescue flown.' : '✓ Vial delivered.') : `✗ ${note ?? 'Contract not met — no vial.'}`));
    if (grade) fb.append(h('ul.contract', {}, ...grade.items.map((i) => h(`li.${i.ok ? 'yes' : 'no'}`, {}, `${i.ok ? '✓' : '✗'} ${i.label}${i.value != null ? ` (${fmt(i.value, 2)})` : ''}`))));
    if (!ok && route.viable) fb.append(h('p.small', {}, `A tune that passes this route existed: ${tuneText(route.viable)}. (Other tunes pass too.)`));
    if (this.st.won && !wasWon) { fb.append(h('p.ok.big', {}, `Five vials delivered with ${this.st.clock} h to spare — expedition won.`)); announce('Expedition won'); }
    fb.append(h('p.small', {}, `Clock: ${this.st.clock} h left.`));
    const next = this.st.status === 'playing' || this.st.status === 'won'
      ? h('button.btn.primary.continue', { type: 'button', onclick: () => this.show(0) }, this.st.won ? (wasWon || ok ? 'Optional rescues →' : 'Next leg →') : 'Next leg →')
      : h('button.btn.primary.continue', { type: 'button', onclick: () => this.end(api) }, 'Expedition summary →');
    fb.append(next);
    setTimeout(() => next.focus({ preventScroll: true }), 50);
  }

  end(api) {
    const st = this.st;
    this.buildPips();
    const won = st.won;
    api.keeper(won ? `Expedition won: ${st.delivered} vials${st.rescues ? ` and ${st.rescues} rescue${st.rescues > 1 ? 's' : ''}` : ''}. Lights burn up and down the canyon.` : `The storm closed the canyon with ${st.delivered} of ${E.VIALS_TO_WIN} vials delivered. The legs below show where the hours went.`, won ? 'cheer' : 'idle');
    api.objective(won ? 'Expedition won' : 'Expedition lost');
    const p = this.app.progress;
    const record = { seed: st.seed, won, delivered: st.delivered, rescues: st.rescues, clockLeft: st.clock, legs: st.history.length };
    if (!st.logged) { p.set('expeditionLog', [record, ...(p.data.expeditionLog || [])].slice(0, 20)); this.st = { ...st, logged: true }; }
    p.set('expedition', null);
    api.ui(h('div.results', {},
      h('h3', {}, won ? 'Expedition won' : 'Expedition lost'),
      h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 'leg'), h('th', {}, 'route'), h('th', {}, 'result'), h('th', {}, 'hours'), h('th', {}, 'clock after'))),
        h('tbody', {}, ...st.history.map((l, i) => h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, `${l.route} ${l.kind}`), h('td', {}, l.success ? (l.rescue ? 'rescue ✓' : 'vial ✓') : '✗'), h('td', {}, String(l.success ? l.cost : l.cost + l.penalty)), h('td', {}, String(l.clockAfter)))))),
      h('p.small', {}, `Seed ${st.seed}. The same seed gives the same routes.`),
      h('div.row', {}, h('button.btn.primary', { type: 'button', onclick: () => this.restart(api) }, 'New expedition'), h('button.btn', { type: 'button', onclick: () => this.app.go('map') }, 'Canyon map'))));
  }

  restart(api) {
    this.st = E.newExpedition(this.freshSeed());
    this.save();
    this.show(0);
  }

  finish() { /* the expedition never 'finishes' like a mission: end() shows the summary */ }
}
