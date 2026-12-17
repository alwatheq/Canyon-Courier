// Expedition screen: seeded routes up the storm canyon. Choose a route (its exact net cost is shown
// before you commit), tune freely, fly once. Five vials win at once; leftover hours become optional
// rescues. All rules live in src/game/expedition.js.

import { h, clear, fmt, sgn, announce } from './dom.js';
import { MissionScreen } from './mission.js';
import { audio } from './audio.js';
import { hashSeed } from '../sim/rng.js';
import * as E from '../game/expedition.js';
import { PARAMS, CHOICES } from '../game/params.js';
import { L } from '../i18n.js';

const CH = { id: 'expedition', num: null, title: L('الرحلة', 'Expedition') };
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
  : `${ctrlName(k)}: ${CHOICES[k]?.options.find(([val]) => val === v)?.[1] ?? v}`)).join(L('، ', ', '));
// Arabic counting: 1 قارورة واحدة, 2 قارورتان, 3–10 قوارير.
const vials = (n) => L((n === 1 ? 'قارورة واحدة' : n === 2 ? 'قارورتان' : `${n} قوارير`), (n === 1 ? 'one vial' : `${n} vials`));
const rescuesText = (n) => L((n === 1 ? 'مهمة إنقاذ واحدة' : n === 2 ? 'مهمتا إنقاذ' : n <= 10 ? `${n} مهمات إنقاذ` : `${n} مهمة إنقاذ`), (n === 1 ? 'one rescue' : `${n} rescues`));
const hours = (n) => fmt(n, 0, 'h');

export class ExpeditionScreen extends MissionScreen {
  constructor(app) {
    const mission = { id: 'expedition', title: L('رحلة وادي العاصفة', 'Storm-canyon expedition'), beats: [] };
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
    document.title = L('الرحلة · ساعي الوادي', 'Expedition · Canyon Courier');
    this.save();
  }

  // Replace the step pips with the expedition status: storm clock, vials and the legs flown.
  buildPips() {
    clear(this.pips);
    const st = this.st; if (!st) return;
    this.pips.setAttribute('aria-label', L('مراحل الرحلة', 'Expedition legs'));
    for (const leg of st.history) this.pips.append(h(`li.${leg.success ? 'done' : 'fail'}`, { title: `${leg.route}: ${leg.success ? L('نجحت', 'succeeded') : L('أخفقت', 'failed')} (${leg.success ? leg.cost : leg.cost + leg.penalty} h)` }, leg.success ? '✓' : '✗'));
    this.pips.append(h('li.now', {}, String(st.leg + 1)));
  }

  status() {
    const st = this.st;
    return L(`البذرة ${st.seed} · القوارير ${st.delivered} من ${E.VIALS_TO_WIN}${st.won ? ` (فزتَ) · الإنقاذ ${st.rescues}` : ''} · ساعة العاصفة: بقي ${st.clock} h من ${st.clock0}`, `Seed ${st.seed} · vials ${st.delivered} of ${E.VIALS_TO_WIN}${st.won ? ` (won) · rescues ${st.rescues}` : ''} · storm clock: ${st.clock} h left of ${st.clock0}`);
  }

  clockBar() {
    const st = this.st;
    return h('div.clockbar', { role: 'img', 'aria-label': L(`ساعة العاصفة: بقي ${st.clock} من ${st.clock0} ساعة`, `Storm clock: ${st.clock} of ${st.clock0} hours left`) },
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
      ? L(`أوصلتَ خمس قوارير، فالرحلة لك ولا يُنقض فوزك. بقي قبل أن تُطبِق العاصفة ${hours(st.clock)}: طِر في مهمات إنقاذ إن شئت، أو قِف هنا.`, `You delivered five vials, so the expedition is yours and the win cannot be taken back. ${hours(st.clock)} remain before the storm closes: fly rescue missions if you like, or stop here.`)
      : st.leg === 0
        ? L(`تُطبِق العاصفة على الوادي بعد ${hours(st.clock)}. أوصِل ${E.VIALS_TO_WIN} قوارير. في كل مرحلة طرقٌ تختار منها: طويل آمن، أو قصير عسير. غيّر الضبط كما تشاء، فلا يشحّ عليك إلا الوقت. والمرحلة الفاشلة تأكل ساعاتها وغرامةً فوقها.`, `The storm closes the canyon in ${hours(st.clock)}. Deliver ${E.VIALS_TO_WIN} vials. Each leg offers routes to choose from: long and safe, or short and hard. Retune as much as you like; only time is scarce. A failed leg eats its hours plus a penalty.`)
        : L(`المرحلة ${st.leg + 1}. بقي ${hours(st.clock)}، وتنقصك ${vials(E.VIALS_TO_WIN - st.delivered)} للفوز.`, `Leg ${st.leg + 1}. ${hours(st.clock)} left; you need ${vials(E.VIALS_TO_WIN - st.delivered)} more to win.`), 'point');
    // Keep the canyon calm while planning (no route is flown before commitment).
    this.fv.setup({ cfg: offers[0] ? { ...offers[0].cfg, ctrl: { ...offers[0].cfg.ctrl, Kp: 4, Kd: 2 }, init: { y: offers[0].contract.r }, target: { r0: offers[0].contract.r }, disturbances: [], sensor: {}, actuator: {}, schedule: [] } : this.fv.session.cfg, scene: { time: 'day', band: { half: 0.1 } }, ghost: false, allowBranch: false, showGap: false });
    const cards = offers.map((r) => {
      const nc = E.netCost(r), ok = E.affordable(this.st, r);
      return h(`article.route${ok ? '' : '.unaffordable'}`, { 'aria-label': L(`${r.name}، ${r.tier}`, `${r.name}, ${r.tier}`) },
        h('header', {}, h('h3', {}, r.name), h('span.tag', {}, r.chapters), h('span.tag.tier', {}, r.tier)),
        h('p.small', {}, r.desc),
        h('ul.contract', {}, ...E.checkContract(r.contract, [{ t: 0, y: 0, u: 0 }, { t: 1, y: 0, u: 0 }]).items.map((i) => h('li', {}, i.label)), r.contract.overhang ? h('li', {}, L(`ابقَ تحت الحافة (${r.contract.overhang.y} m) بعد النزول`, `Stay under the ledge (${r.contract.overhang.y} m) after the drop`)) : null),
        h('p.cost', {}, h('strong', {}, L(`إن نجحت: ${hours(nc.success)}${st.won ? `، و${sgn(1, 0)} إنقاذ` : `، و${sgn(1, 0)} قارورة`}`, `If you succeed: ${hours(nc.success)}${st.won ? `, ${sgn(1, 0)} rescue` : `, ${sgn(1, 0)} vial`}`)), ' · ', h('span', {}, L(`إن أخفقت: ${hours(nc.failure)} (${r.cost} h للطريق و${r.penalty} h غرامة)، ولا قارورة`, `If you fail: ${hours(nc.failure)} (${r.cost} h for the route + ${r.penalty} h penalty), no vial`))),
        h('p.small', {}, L(`أدوات الضبط: ${[...r.params, ...r.choices].map(ctrlName).join('، ')}`, `Controls: ${[...r.params, ...r.choices].map(ctrlName).join(', ')}`)),
        h('button.btn.primary', { type: 'button', disabled: !ok, onclick: () => this.commit(api, r) }, ok ? L('اسلك هذا الطريق', 'Take this route') : L(`يحتاج ${r.cost} h، وبقي ${this.st.clock} h`, `Needs ${r.cost} h; ${this.st.clock} h left`)));
    });
    api.ui(h('div.expedition', {},
      this.clockBar(),
      h('div.routes', {}, ...cards),
      h('div.row', {},
        st.won ? h('button.btn', { type: 'button', onclick: () => { this.st = E.stopRescues(this.st); this.save(); this.end(api); } }, L('أنهِ الرحلة (يبقى فوزك)', 'End the expedition (your win stays)')) : null,
        h('button.btn.small', { type: 'button', onclick: () => this.restart(api) }, L('اترك الرحلة وابدأ ببذرة جديدة', 'Abandon the expedition and start a new seed'))),
      h('p.small', {}, L('فُحص كل طريق هنا: في هذه المحاكاة ضبطٌ بأدوات الطريق المذكورة وحدها يفي بشروطه. غيّر الضبط كما تشاء قبل الإقلاع، وأول طيرة تكتمل تحسم المرحلة.', 'Every route here was checked: in this simulation, a tune using only the listed controls meets its conditions. Retune as you like before launch; the first completed flight decides the leg.'))));
  }

  commit(api, route) {
    const fv = this.fv;
    api.keeper(L(`${route.name} (${route.tier}). اضبط أدواتك، ثم أقلِع مرة واحدة. أول طيرة تكتمل تحسم المرحلة، وإن أعدتَ البدء في أثناء الطيران حُسبت المرحلة إخفاقًا.`, `${route.name} (${route.tier}). Set your controls, then launch once. The first completed flight decides the leg; if you restart mid-flight, the leg counts as failed.`), 'point');
    api.objective(L(`${this.status()} · الطريق: ${route.name}`, `${this.status()} · route: ${route.name}`));
    const mutate = route.ffAt != null ? (c) => { const ff = c.ctrl.ff || 0; c.ctrl.ff = 0; c.schedule = [...(route.cfg.schedule || []), { t: route.ffAt, path: 'ctrl.ff', value: ff, label: ff ? L(`تغذية أمامية ${fmt(ff, 1)} N`, `feedforward ${fmt(ff, 1)} N`) : undefined, kind: 'switch' }]; } : null;
    fv.setup({ cfg: route.cfg, scene: sceneFor(route), params: route.params, choices: route.choices, mutate, ghost: false, allowBranch: false, label: route.name, showMeasured: route.kind === 'noise' ? true : undefined });
    let started = false, resolved = false;
    const fb = h('div.feedback', { role: 'status' });
    const offChange = fv.on('change', (why) => {
      if (why === 'launch') started = true;
      if (why === 'load' && started && !resolved) { resolved = true; this.resolve(api, route, false, null, fb, L('أعدتَ البدء في أثناء الطيران، فحُسبت المرحلة إخفاقًا.', 'You restarted mid-flight, so the leg counts as failed.')); }
    });
    const offDone = fv.on('done', (run) => { if (resolved) return; resolved = true; const g = E.gradeRoute(route, run.log); this.resolve(api, route, g.ok, g, fb); });
    api.cleanup(offChange); api.cleanup(offDone);
    api.ui(h('div.expedition', {}, this.clockBar(), h('h3', {}, route.name), h('p.small', {}, route.desc), h('p.cost', {}, L(`إن نجحت: ${hours(-route.cost)} · إن أخفقت: ${hours(-(route.cost + route.penalty))}`, `If you succeed: ${hours(-route.cost)} · if you fail: ${hours(-(route.cost + route.penalty))}`)), fb));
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
    fb.append(h(ok ? 'p.ok' : 'p.bad', {}, ok ? (wasWon ? L('✓ أنجزتَ مهمة الإنقاذ.', '✓ Rescue flown.') : L('✓ وصلت القارورة.', '✓ Vial delivered.')) : `✗ ${note ?? L('لم تفِ الطيرة بشروط الطريق، فلا قارورة.', 'The flight did not meet the route conditions, so no vial.')}`));
    if (grade) fb.append(h('ul.contract', {}, ...grade.items.map((i) => h(`li.${i.ok ? 'yes' : 'no'}`, {}, `${i.ok ? '✓' : '✗'} ${i.label}${i.value != null ? ` (${fmt(i.value, 2)})` : ''}`))));
    if (!ok && route.viable) fb.append(h('p.small', {}, L(`كان لهذا الطريق ضبطٌ ينجح: ${tuneText(route.viable)}. وليس هو الوحيد.`, `This route had a tune that passes: ${tuneText(route.viable)}. It is not the only one.`)));
    if (this.st.won && !wasWon) { fb.append(h('p.ok.big', {}, L(`أوصلتَ خمس قوارير وبقي معك ${hours(this.st.clock)}: فزتَ بالرحلة.`, `Five vials delivered with ${hours(this.st.clock)} to spare: you won the expedition.`))); announce(L('فزتَ بالرحلة', 'Expedition won')); }
    fb.append(h('p.small', {}, L(`ساعة العاصفة: بقي ${hours(this.st.clock)}.`, `Storm clock: ${hours(this.st.clock)} left.`)));
    const next = this.st.status === 'playing' || this.st.status === 'won'
      ? h('button.btn.primary.continue', { type: 'button', onclick: () => this.show(0) }, this.st.won ? (wasWon || ok ? L('مهمات الإنقاذ (اختيارية) ←', 'Rescue missions (optional) →') : L('المرحلة التالية ←', 'Next leg →')) : L('المرحلة التالية ←', 'Next leg →'))
      : h('button.btn.primary.continue', { type: 'button', onclick: () => this.end(api) }, L('خلاصة الرحلة ←', 'Expedition summary →'));
    fb.append(next);
    setTimeout(() => next.focus({ preventScroll: true }), 50);
  }

  end(api) {
    const st = this.st;
    this.buildPips();
    const won = st.won;
    api.keeper(won ? L(`فزتَ بالرحلة: ${vials(st.delivered)}${st.rescues ? ` و${rescuesText(st.rescues)}` : ''}. أضاءت القناديل في الوادي كله.`, `You won the expedition: ${vials(st.delivered)}${st.rescues ? ` and ${rescuesText(st.rescues)}` : ''}. The lanterns are lit across the whole canyon.`) : L(`أطبقت العاصفة على الوادي ولم يصل من القوارير إلا ${st.delivered} من ${E.VIALS_TO_WIN}. في جدول المراحل أدناه ترى أين ذهبت الساعات.`, `The storm closed the canyon with only ${st.delivered} of ${E.VIALS_TO_WIN} vials delivered. The table of legs below shows where the hours went.`), won ? 'cheer' : 'idle');
    api.objective(won ? L('فزتَ بالرحلة', 'Expedition won') : L('خسرتَ الرحلة', 'Expedition lost'));
    const p = this.app.progress;
    const record = { seed: st.seed, won, delivered: st.delivered, rescues: st.rescues, clockLeft: st.clock, legs: st.history.length };
    if (!st.logged) { p.set('expeditionLog', [record, ...(p.data.expeditionLog || [])].slice(0, 20)); this.st = { ...st, logged: true }; }
    p.set('expedition', null);
    api.ui(h('div.results', {},
      h('h3', {}, won ? L('فزتَ بالرحلة', 'Expedition won') : L('خسرتَ الرحلة', 'Expedition lost')),
      h('table.metrics', {}, h('thead', {}, h('tr', {}, h('th', {}, L('المرحلة', 'Leg')), h('th', {}, L('الطريق', 'Route')), h('th', {}, L('النتيجة', 'Result')), h('th', {}, L('الساعات', 'Hours')), h('th', {}, L('الباقي بعدها', 'Left after')))),
        h('tbody', {}, ...st.history.map((l, i) => h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, `${l.route} ${E.KIND_NAMES[l.kind] ?? l.kind}`), h('td', {}, l.success ? (l.rescue ? L('إنقاذ ✓', 'rescue ✓') : L('قارورة ✓', 'vial ✓')) : '✗'), h('td', {}, String(l.success ? l.cost : l.cost + l.penalty)), h('td', {}, String(l.clockAfter)))))),
      h('p.small', {}, L(`البذرة ${st.seed}. البذرة نفسها تعطي الطرق نفسها.`, `Seed ${st.seed}. The same seed gives the same routes.`)),
      h('div.row', {}, h('button.btn.primary', { type: 'button', onclick: () => this.restart(api) }, L('رحلة جديدة', 'New expedition')), h('button.btn', { type: 'button', onclick: () => this.app.go('map') }, L('خريطة الوادي', 'Canyon map')))));
  }

  restart(api) {
    this.st = E.newExpedition(this.freshSeed());
    this.save();
    this.show(0);
  }

  finish() { /* the expedition never 'finishes' like a mission: end() shows the summary */ }
}
