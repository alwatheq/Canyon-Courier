// Expedition screen: seeded routes up the storm canyon. Choose a route (its exact net cost is shown
// before you commit), tune freely, fly once. Five vials win at once; leftover hours become optional
// rescues. All rules live in src/game/expedition.js.

import { h, clear, fmt, sgn, announce } from './dom.js';
import { MissionScreen } from './mission.js';
import { audio } from './audio.js';
import { hashSeed } from '../sim/rng.js';
import * as E from '../game/expedition.js';
import { PARAMS, CHOICES } from '../game/params.js';

const CH = { id: 'expedition', num: null, title: 'الرحلة' };
const sceneFor = (route) => {
  const c = route.contract, cfg = route.cfg;
  const r = c.r, top = Math.max(r + 0.9, (c.ceiling?.y ?? 0) + 0.4, (c.overhang?.y ?? 0) + 0.4, (cfg.target.steps?.[0]?.r ?? 0), cfg.target.r0 + 0.8);
  const arches = [];
  if (c.ceiling) arches.push({ t0: 0, t1: c.ceiling.t1, y: c.ceiling.y });
  if (c.overhang) arches.push({ t0: c.overhang.t0 + 0.5, t1: cfg.duration, y: c.overhang.y });
  return { time: route.kind === 'noise' ? 'storm' : route.leg % 2 ? 'dusk' : 'day', band: { half: c.band }, yMin: Math.min(-0.4, (c.floorY ?? 0) - 0.4), yMax: Math.max(3.2, top), arches, deadline: c.deadline, floors: c.floorY != null ? [{ t0: c.floorT0 ?? 0, t1: cfg.duration, y: c.floorY }] : undefined };
};
// A control as the learner sees it: a gain as its TeX symbol, a choice by its Arabic name.
const ctrlName = (k) => (CHOICES[k] ? CHOICES[k].name : PARAMS[k] ? `$${PARAMS[k].tex}$` : k);
const tuneText = (t) => Object.entries(t).map(([k, v]) => (typeof v === 'number'
  ? `$${PARAMS[k]?.tex ?? k} = ${+v.toFixed(3)}$`
  : `${ctrlName(k)}: ${CHOICES[k]?.options.find(([val]) => val === v)?.[1] ?? v}`)).join('، ');
// Arabic counting: 1 قارورة واحدة, 2 قارورتان, 3–10 قوارير.
const vials = (n) => (n === 1 ? 'قارورة واحدة' : n === 2 ? 'قارورتان' : `${n} قوارير`);
const rescuesText = (n) => (n === 1 ? 'مهمة إنقاذ واحدة' : n === 2 ? 'مهمتا إنقاذ' : n <= 10 ? `${n} مهمات إنقاذ` : `${n} مهمة إنقاذ`);
const hours = (n) => fmt(n, 0, 'h');

export class ExpeditionScreen extends MissionScreen {
  constructor(app) {
    const mission = { id: 'expedition', title: 'رحلة وادي العاصفة', beats: [] };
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
    document.title = 'الرحلة · ساعي الوادي';
    this.save();
  }

  // Replace the step pips with the expedition status: storm clock, vials and the legs flown.
  buildPips() {
    clear(this.pips);
    const st = this.st; if (!st) return;
    this.pips.setAttribute('aria-label', 'مراحل الرحلة');
    for (const leg of st.history) this.pips.append(h(`li.${leg.success ? 'done' : 'fail'}`, { title: `${leg.route}: ${leg.success ? 'نجحت' : 'أخفقت'} (${leg.success ? leg.cost : leg.cost + leg.penalty} h)` }, leg.success ? '✓' : '✗'));
    this.pips.append(h('li.now', {}, String(st.leg + 1)));
  }

  status() {
    const st = this.st;
    return `البذرة ${st.seed} · القوارير ${st.delivered} من ${E.VIALS_TO_WIN}${st.won ? ` (فزتَ) · الإنقاذ ${st.rescues}` : ''} · ساعة العاصفة: بقي ${st.clock} h من ${st.clock0}`;
  }

  clockBar() {
    const st = this.st;
    return h('div.clockbar', { role: 'img', 'aria-label': `ساعة العاصفة: بقي ${st.clock} من ${st.clock0} ساعة` },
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
      ? `أوصلتَ خمس قوارير، فالرحلة لك ولا يُنقض فوزك. بقي قبل أن تُطبِق العاصفة ${hours(st.clock)}: طِر في مهمات إنقاذ إن شئت، أو قِف هنا.`
      : st.leg === 0
        ? `تُطبِق العاصفة على الوادي بعد ${hours(st.clock)}. أوصِل ${E.VIALS_TO_WIN} قوارير. في كل مرحلة طرقٌ تختار منها: طويل آمن، أو قصير عسير. غيّر الضبط كما تشاء، فلا يشحّ عليك إلا الوقت. والمرحلة الفاشلة تأكل ساعاتها وغرامةً فوقها.`
        : `المرحلة ${st.leg + 1}. بقي ${hours(st.clock)}، وتنقصك ${vials(E.VIALS_TO_WIN - st.delivered)} للفوز.`, 'point');
    // Keep the canyon calm while planning (no route is flown before commitment).
    this.fv.setup({ cfg: offers[0] ? { ...offers[0].cfg, ctrl: { ...offers[0].cfg.ctrl, Kp: 4, Kd: 2 }, init: { y: offers[0].contract.r }, target: { r0: offers[0].contract.r }, disturbances: [], sensor: {}, actuator: {}, schedule: [] } : this.fv.session.cfg, scene: { time: 'day', band: { half: 0.1 } }, ghost: false, allowBranch: false, showGap: false });
    const cards = offers.map((r) => {
      const nc = E.netCost(r), ok = E.affordable(this.st, r);
      return h(`article.route${ok ? '' : '.unaffordable'}`, { 'aria-label': `${r.name}، ${r.tier}` },
        h('header', {}, h('h3', {}, r.name), h('span.tag', {}, r.chapters), h('span.tag.tier', {}, r.tier)),
        h('p.small', {}, r.desc),
        h('ul.contract', {}, ...E.checkContract(r.contract, [{ t: 0, y: 0, u: 0 }, { t: 1, y: 0, u: 0 }]).items.map((i) => h('li', {}, i.label)), r.contract.overhang ? h('li', {}, `ابقَ تحت الحافة (${r.contract.overhang.y} m) بعد النزول`) : null),
        h('p.cost', {}, h('strong', {}, `إن نجحت: ${hours(nc.success)}${st.won ? `، و${sgn(1, 0)} إنقاذ` : `، و${sgn(1, 0)} قارورة`}`), ' · ', h('span', {}, `إن أخفقت: ${hours(nc.failure)} (${r.cost} h للطريق و${r.penalty} h غرامة)، ولا قارورة`)),
        h('p.small', {}, `أدوات الضبط: ${[...r.params, ...r.choices].map(ctrlName).join('، ')}`),
        h('button.btn.primary', { type: 'button', disabled: !ok, onclick: () => this.commit(api, r) }, ok ? 'اسلك هذا الطريق' : `يحتاج ${r.cost} h، وبقي ${this.st.clock} h`));
    });
    api.ui(h('div.expedition', {},
      this.clockBar(),
      h('div.routes', {}, ...cards),
      h('div.row', {},
        st.won ? h('button.btn', { type: 'button', onclick: () => { this.st = E.stopRescues(this.st); this.save(); this.end(api); } }, 'أنهِ الرحلة (يبقى فوزك)') : null,
        h('button.btn.small', { type: 'button', onclick: () => this.restart(api) }, 'اترك الرحلة وابدأ ببذرة جديدة')),
      h('p.small', {}, 'فُحص كل طريق هنا: في هذه المحاكاة ضبطٌ بأدوات الطريق المذكورة وحدها يفي بشروطه. غيّر الضبط كما تشاء قبل الإقلاع، وأول طيرة تكتمل تحسم المرحلة.')));
  }

  commit(api, route) {
    const fv = this.fv;
    api.keeper(`${route.name} (${route.tier}). اضبط أدواتك، ثم أقلِع مرة واحدة. أول طيرة تكتمل تحسم المرحلة، وإن أعدتَ البدء في أثناء الطيران حُسبت المرحلة إخفاقًا.`, 'point');
    api.objective(`${this.status()} · الطريق: ${route.name}`);
    const mutate = route.ffAt != null ? (c) => { const ff = c.ctrl.ff || 0; c.ctrl.ff = 0; c.schedule = [...(route.cfg.schedule || []), { t: route.ffAt, path: 'ctrl.ff', value: ff, label: ff ? `تغذية أمامية ${fmt(ff, 1)} N` : undefined, kind: 'switch' }]; } : null;
    fv.setup({ cfg: route.cfg, scene: sceneFor(route), params: route.params, choices: route.choices, mutate, ghost: false, allowBranch: false, label: route.name, showMeasured: route.kind === 'noise' ? true : undefined });
    let started = false, resolved = false;
    const fb = h('div.feedback', { role: 'status' });
    const offChange = fv.on('change', (why) => {
      if (why === 'launch') started = true;
      if (why === 'load' && started && !resolved) { resolved = true; this.resolve(api, route, false, null, fb, 'أعدتَ البدء في أثناء الطيران، فحُسبت المرحلة إخفاقًا.'); }
    });
    const offDone = fv.on('done', (run) => { if (resolved) return; resolved = true; const g = E.gradeRoute(route, run.log); this.resolve(api, route, g.ok, g, fb); });
    api.cleanup(offChange); api.cleanup(offDone);
    api.ui(h('div.expedition', {}, this.clockBar(), h('h3', {}, route.name), h('p.small', {}, route.desc), h('p.cost', {}, `إن نجحت: ${hours(-route.cost)} · إن أخفقت: ${hours(-(route.cost + route.penalty))}`), fb));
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
    fb.append(h(ok ? 'p.ok' : 'p.bad', {}, ok ? (wasWon ? '✓ أنجزتَ مهمة الإنقاذ.' : '✓ وصلت القارورة.') : `✗ ${note ?? 'لم تفِ الطيرة بشروط الطريق، فلا قارورة.'}`));
    if (grade) fb.append(h('ul.contract', {}, ...grade.items.map((i) => h(`li.${i.ok ? 'yes' : 'no'}`, {}, `${i.ok ? '✓' : '✗'} ${i.label}${i.value != null ? ` (${fmt(i.value, 2)})` : ''}`))));
    if (!ok && route.viable) fb.append(h('p.small', {}, `كان لهذا الطريق ضبطٌ ينجح: ${tuneText(route.viable)}. وليس هو الوحيد.`));
    if (this.st.won && !wasWon) { fb.append(h('p.ok.big', {}, `أوصلتَ خمس قوارير وبقي معك ${hours(this.st.clock)}: فزتَ بالرحلة.`)); announce('فزتَ بالرحلة'); }
    fb.append(h('p.small', {}, `ساعة العاصفة: بقي ${hours(this.st.clock)}.`));
    const next = this.st.status === 'playing' || this.st.status === 'won'
      ? h('button.btn.primary.continue', { type: 'button', onclick: () => this.show(0) }, this.st.won ? (wasWon || ok ? 'مهمات الإنقاذ (اختيارية) ←' : 'المرحلة التالية ←') : 'المرحلة التالية ←')
      : h('button.btn.primary.continue', { type: 'button', onclick: () => this.end(api) }, 'خلاصة الرحلة ←');
    fb.append(next);
    setTimeout(() => next.focus({ preventScroll: true }), 50);
  }

  end(api) {
    const st = this.st;
    this.buildPips();
    const won = st.won;
    api.keeper(won ? `فزتَ بالرحلة: ${vials(st.delivered)}${st.rescues ? ` و${rescuesText(st.rescues)}` : ''}. أضاءت القناديل في الوادي كله.` : `أطبقت العاصفة على الوادي ولم يصل من القوارير إلا ${st.delivered} من ${E.VIALS_TO_WIN}. في جدول المراحل أدناه ترى أين ذهبت الساعات.`, won ? 'cheer' : 'idle');
    api.objective(won ? 'فزتَ بالرحلة' : 'خسرتَ الرحلة');
    const p = this.app.progress;
    const record = { seed: st.seed, won, delivered: st.delivered, rescues: st.rescues, clockLeft: st.clock, legs: st.history.length };
    if (!st.logged) { p.set('expeditionLog', [record, ...(p.data.expeditionLog || [])].slice(0, 20)); this.st = { ...st, logged: true }; }
    p.set('expedition', null);
    api.ui(h('div.results', {},
      h('h3', {}, won ? 'فزتَ بالرحلة' : 'خسرتَ الرحلة'),
      h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, 'المرحلة'), h('th', {}, 'الطريق'), h('th', {}, 'النتيجة'), h('th', {}, 'الساعات'), h('th', {}, 'الباقي بعدها'))),
        h('tbody', {}, ...st.history.map((l, i) => h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, `${l.route} ${E.KIND_NAMES[l.kind] ?? l.kind}`), h('td', {}, l.success ? (l.rescue ? 'إنقاذ ✓' : 'قارورة ✓') : '✗'), h('td', {}, String(l.success ? l.cost : l.cost + l.penalty)), h('td', {}, String(l.clockAfter)))))),
      h('p.small', {}, `البذرة ${st.seed}. البذرة نفسها تعطي الطرق نفسها.`),
      h('div.row', {}, h('button.btn.primary', { type: 'button', onclick: () => this.restart(api) }, 'رحلة جديدة'), h('button.btn', { type: 'button', onclick: () => this.app.go('map') }, 'خريطة الوادي'))));
  }

  restart(api) {
    this.st = E.newExpedition(this.freshSeed());
    this.save();
    this.show(0);
  }

  finish() { /* the expedition never 'finishes' like a mission: end() shows the summary */ }
}
