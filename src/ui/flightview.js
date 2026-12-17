// FlightView: the canyon, the scope, the transport bar and the parameter strip, wired to one
// FlightSession. Missions, the Lab, Expedition and the exam all fly through this.

import { h, fmt, clear, announce, reducedMotion, download } from './dom.js';
import { World, PAL } from './world.js';
import { Scope } from './scope.js';
import { ParamPanel } from './controls.js';
import { FlightSession } from './flight.js';
import { getPath } from '../game/params.js';
import { PLANTS } from '../sim/plants.js';
import { audio } from './audio.js';
import { load3d } from './drone3d.js';
import { L } from '../i18n.js';

const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 4, 10, 30, 60];

export class FlightView {
  constructor(root, opts = {}) {
    this.root = root; this.opts = opts;
    this.handlers = { done: [], freeze: [], change: [], param: [] };
    this.session = new FlightSession({
      onChange: (why) => { this.dirty = true; this.emit('change', why); if (why === 'launch' || why === 'pause' || why === 'done' || why === 'freeze' || why === 'load' || why === 'branch') this.updateTransport(); },
      onDone: (run) => { this.emit('done', run); this.scopeShow(); },
      onFreeze: (k) => { this.emit('freeze', k); announce(L('توقّفت الطيرة عند اللحظة المسؤول عنها.', 'The flight paused at the moment in question.')); },
    });
    this.build();
    this.pending = [];       // parameter changes made while paused (for branching)
    this.lastFrame = performance.now();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
    this.keys = this.keys.bind(this); this.keyup = this.keyup.bind(this);
    window.addEventListener('keydown', this.keys); window.addEventListener('keyup', this.keyup);
    this.ro = new ResizeObserver(() => { this.dirty = true; }); this.ro.observe(this.stage); this.ro.observe(this.scopeBox);
    load3d().then(() => { this.dirty = true; });   // three.js loads only once a flight screen opens
  }

  on(ev, f) { this.handlers[ev].push(f); return () => { this.handlers[ev] = this.handlers[ev].filter((x) => x !== f); }; }
  emit(ev, a) { for (const f of this.handlers[ev]) f(a); }

  destroy() {
    cancelAnimationFrame(this.raf); this.ro.disconnect();
    window.removeEventListener('keydown', this.keys); window.removeEventListener('keyup', this.keyup);
    audio.thrust(null);
  }

  build() {
    const r = this.root; clear(r); r.classList.add('fv');
    this.canvas = h('canvas.world', { role: 'img', 'aria-label': L('مشهد الطيران في الوادي', 'Canyon flight view') });
    this.badge = h('div.mode-badge', { 'aria-live': 'polite' });
    this.statusEl = h('div.stage-status', { 'aria-live': 'polite' });
    this.hotLayer = h('div.hot-layer');
    this.manualPad = h('div.manual-pad', { hidden: true },
      this.upBtn = h('button.btn.manual-btn', { type: 'button', 'aria-label': L('زد الدفع (اضغط مطوّلًا)', 'More thrust (hold)') }, '▲', h('small', {}, L('دفع أكثر', 'more thrust'))),
      this.downBtn = h('button.btn.manual-btn', { type: 'button', 'aria-label': L('أنقص الدفع (اضغط مطوّلًا)', 'Less thrust (hold)') }, '▼', h('small', {}, L('دفع أقل', 'less thrust'))));
    for (const [b, d] of [[this.upBtn, 1], [this.downBtn, -1]]) {
      const press = (e) => { e.preventDefault(); this.manualDir = d; this.applyManual(); if (this.session.status === 'ready') this.launch(); };
      const release = () => { this.manualDir = 0; this.applyManual(); };
      b.addEventListener('pointerdown', press); b.addEventListener('pointerup', release); b.addEventListener('pointerleave', release); b.addEventListener('pointercancel', release);
      b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.manualDir = d; this.applyManual(); if (this.session.status === 'ready') this.launch(); } });
      b.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.stopPropagation(); this.manualDir = 0; this.applyManual(); } });
    }
    this.stage = h('div.stage', {}, this.canvas, this.badge, this.statusEl, this.hotLayer, this.manualPad);

    // transport
    this.launchBtn = h('button.btn.launch', { type: 'button', onclick: () => this.launch() }, L('أقلِع', 'Launch'));
    this.retryBtn = h('button.btn', { type: 'button', onclick: () => this.retry(), title: L('أعِد الطيرة بالظروف نفسها (R)', 'Retry with the same conditions (R)') }, L('↺ أعِد', '↺ Retry'));
    this.stepBtn = h('button.btn', { type: 'button', onclick: () => this.session.stepOnce(), title: L('تقدّم عيّنةً واحدة من عيّنات المتحكم (.)', 'Advance one controller sample (.)') }, L('⏭ خطوة', '⏭ Step'));
    this.skipBtn = h('button.btn', { type: 'button', onclick: () => this.session.completeNow(), title: L('أتمَّ الطيرة في الحال', 'Finish the flight at once') }, L('إلى النهاية ⏪', 'Skip ⏩'));
    this.speedSel = h('select.speed', { 'aria-label': L('سرعة العرض', 'Playback speed'), onchange: () => this.session.setSpeed(Number(this.speedSel.value)) },
      SPEEDS.map((s) => h('option', { value: s, selected: s === 1 }, `${s}×`)));
    this.transport = h('div.transport', {}, this.launchBtn, this.retryBtn, this.stepBtn, this.skipBtn, h('label.speedlab', {}, L('السرعة ', 'Speed '), this.speedSel));

    // scope
    this.scopeBox = h('div.scope');
    this.scope = new Scope(this.scopeBox, {
      onScrub: (t) => { if (!this.session.canScrub) return; const lg = this.session.log; const i = Math.max(0, Math.min(lg.length - 1, Math.round(t / this.session.sim.h))); this.session.scrub(i); },
      onSelect: (sel) => this.emit('change', { select: sel }),
    });
    this.branchBtn = h('button.btn.small', { type: 'button', onclick: () => this.branch(), disabled: true, title: L('ارجع إلى حال المنظومة عند المؤشر وتابع بالتغيير الذي اخترتَه', 'Restore the system state at the cursor and continue with the change you chose') }, L('⑂ تفرَّع من هنا', '⑂ Branch from here'));
    this.restartBtn = h('button.btn.small', { type: 'button', onclick: () => this.retry(), title: L('طيرة جديدة من الإقلاع بالضبط الحالي', 'A fresh flight from launch with the current tune') }, L('⟲ من الإقلاع', '⟲ From launch'));
    this.freshBtn = h('button.btn.small', { type: 'button', onclick: () => { this.session.freshWeather(); this.weatherNote(L('طقس جديد: هبّات وضجيج غير ما سبق، فالمقارنة بالطيرة السابقة لم تعد عادلة.', 'Fresh weather: new gusts and noise, so the comparison with the previous flight is no longer fair.')); } }, L('☁ طقس جديد', '☁ Fresh weather'));
    this.ghostChk = h('input', { type: 'checkbox', checked: true, onchange: () => { this.dirty = true; } });
    this.exportBtn = h('button.btn.small', { type: 'button', onclick: () => this.exportCSV() }, '⤓ CSV');
    this.scopeToggle = h('button.btn.small.scope-toggle', { type: 'button', 'aria-expanded': 'true', onclick: () => this.toggleScope() }, L('الراسم ▾', 'Scope ▾'));
    this.scopeTools = h('div.scope-tools', {}, this.scopeToggle, this.branchBtn, this.restartBtn, this.freshBtn, h('label.chk', {}, this.ghostChk, L(' الطيرة السابقة', ' previous flight')), this.exportBtn);
    this.scopeWrap = h('div.scope-wrap', {}, this.scopeTools, this.scopeBox);

    this.paramBox = h('div.params');
    this.panel = new ParamPanel(this.paramBox, { onChange: (c) => this.paramChanged(c) });
    this.strip = h('div.strip', {}, this.transport, this.paramBox);
    r.append(this.stage, this.scopeWrap, this.strip);
  }

  // ---- setup ---------------------------------------------------------------------------------
  // o: { cfg, scene, params, choices, manual, freeze, panels, showMeasured, ghost, label, objective,
  //      allowBranch, allowFresh, keepGhost, analysis }
  setup(o) {
    this.o = { ghost: true, allowBranch: true, allowFresh: false, panels: ['height', 'terms', 'thrust'], ...o };
    this.pending = [];
    this.panel.build({ params: o.params || [], choices: o.choices || [] }, o.cfg);
    this.manual = !!o.manual;
    this.manualPad.hidden = !this.manual;
    this.session.load(this.currentCfg(), { freeze: o.freeze || null, label: o.label, keepGhost: !!o.keepGhost, stopWhen: o.stopWhen || null });
    // Slow plants (the heated case evolves over minutes) default to a faster playback.
    const sp = o.speed ?? (this.session.cfg.plant === 'thermal' ? 30 : 1);
    this.session.setSpeed(sp); this.speedSel.value = String(sp);
    if (!o.keepGhost) this.session.ghost = null;
    this.freshBtn.hidden = !this.o.allowFresh;
    this.branchBtn.hidden = !this.o.allowBranch;
    this.scope.selection = null; this.scope.setMode(o.selectMode ? 'select' : 'scrub');
    this.hot = null;
    this.mood = 'idle';
    this.updateTransport();
    this.dirty = true;
    if (o.scopeOpen === false) this.toggleScope(false); else if (o.scopeOpen === true) this.toggleScope(true);
  }

  currentCfg() { const c = this.panel.values; if (this.o?.mutate) this.o.mutate(c); return c; }

  // Changing a parameter: before launch it reconfigures; in flight it is a live switch; when
  // paused or done it is held as a pending change for “Branch from here” or the next launch.
  paramChanged(c) {
    const st = this.session.status;
    this.emit('param', c);
    if (c.reset || c.undo && st !== 'flying') { if (st === 'ready') this.session.load(this.currentCfg(), { freeze: this.o.freeze, label: this.o.label }); this.pending = []; this.updateTransport(); return; }
    if (st === 'flying' && c.path) {
      this.session.live({ type: 'param', path: c.path, value: c.value, label: L(`${c.label} (تبديل أثناء الطيران)`, `${c.label} (in-flight switch)`), kind: 'switch' });
      announce(L(`بُدِّل ${c.label} أثناء الطيران`, `${c.label} switched in flight`));
    } else if (st === 'ready') {
      this.session.load(this.currentCfg(), { freeze: this.o.freeze, label: this.o.label });
    } else if (c.path) {
      this.pending = this.pending.filter((p) => p.path !== c.path);
      if (c.value !== getPath(this.session.cfg, c.path)) this.pending.push({ type: 'param', path: c.path, value: c.value, label: c.label });
    }
    this.updateTransport();
  }

  launch() {
    const st = this.session.status;
    if (st === 'flying') { this.session.pause(); return; }
    if (st === 'done' || (st !== 'ready' && this.pending.length && this.session.scrubK === null && st !== 'frozen')) { this.freshRun(); }
    else if (st === 'ready') { this.panel.remember(); }
    audio.unlock();
    if (reducedMotion() && this.o.instantInReducedMotion) { this.session.launch(); this.session.completeNow(); return; }
    this.session.launch();
  }

  freshRun() {
    const prev = this.session.lastRun;
    this.session.load(this.currentCfg(), { freeze: this.o.freeze, label: this.o.label, keepGhost: true });
    if (this.o.ghost && prev) this.session.ghost = prev;
    this.pending = [];
    this.panel.remember();
  }

  retry() { this.freshRun(); this.updateTransport(); }

  branch() {
    if (!this.pending.length) return;
    const k = this.session.viewIndex;
    const changes = this.pending.map((p) => ({ ...p, label: L(`${p.label} (تفرّع)`, `${p.label} (branch)`) }));
    this.session.cfg = this.session.cfg;   // past replays with the original config
    this.session.branchFrom(k, changes, 'branch');
    this.pending = [];
    this.weatherNote(L(`تفرّعتَ عند ${fmt(k * this.session.sim.h, 2)} s: الحال نفسها والطقس نفسه، وتغيير واحد.`, `Branched at ${fmt(k * this.session.sim.h, 2)} s: the same state, the same weather, one change.`));
    this.updateTransport();
  }

  weatherNote(text) { this.statusEl.textContent = text; clearTimeout(this.noteT); this.noteT = setTimeout(() => { this.statusEl.textContent = ''; }, 4000); }

  updateTransport() {
    const st = this.session.status;
    const label = { ready: L('أقلِع', 'Launch'), flying: L('توقّف', 'Pause'), paused: L('تابِع', 'Resume'), frozen: L('تابِع', 'Resume'), done: this.pending.length ? L('أقلِع بالضبط الجديد', 'Launch the new tune') : L('طِر مرة أخرى', 'Fly again'), empty: L('أقلِع', 'Launch') }[st] || L('أقلِع', 'Launch');
    this.launchBtn.textContent = `${st === 'flying' ? '❚❚' : '▶'} ${label}`;
    this.launchBtn.setAttribute('aria-label', L(`${label} (مفتاح المسافة)`, `${label} (Space)`));
    this.branchBtn.disabled = !(this.session.canScrub && this.pending.length);
    this.branchBtn.textContent = this.pending.length ? L(`⑂ تفرَّع هنا مع: ${this.pending.map((p) => p.label).join('، ')}`, `⑂ Branch here with: ${this.pending.map((p) => p.label).join(', ')}`) : L('⑂ تفرَّع من هنا', '⑂ Branch from here');
    const cfg = this.session.cfg;
    const c = cfg?.ctrl || {}, auto = c.mode !== 'manual', st0 = c.structure ?? 'pid';
    this.badge.textContent = !auto ? L('يدوي', 'MANUAL') : c.mode === 'relay' ? L('تشغيل/إطفاء', 'ON/OFF')
      : st0 === 'graph' ? L('متحكّمك', 'YOUR CONTROLLER')
      : st0 === 'pid' && !c.Kp && !c.Ki && !c.Kd ? L('حلقة مفتوحة', 'OPEN LOOP') : L('الطيار الآلي', 'AUTOPILOT');
    this.badge.className = `mode-badge ${auto ? 'auto' : 'manual'}`;
    this.stepBtn.disabled = st === 'done' || st === 'flying';
  }

  toggleScope(force) {
    const open = force ?? this.scopeWrap.classList.contains('collapsed');
    this.scopeWrap.classList.toggle('collapsed', !open);
    this.scopeToggle.setAttribute('aria-expanded', String(open));
    this.scopeToggle.textContent = open ? L('الراسم ▾', 'Scope ▾') : L('الراسم ◂', 'Scope ▸');
    this.dirty = true;
  }
  scopeShow() { if (this.o?.autoOpenScope !== false) this.toggleScope(true); }

  applyManual() {
    const d = (this.manualDir || 0) * (this.o.manualStep ?? 3);
    this.session.setManual(d);
  }

  keys(e) {
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' && !['range', 'checkbox', 'radio'].includes(e.target.type) || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!this.root.isConnected || this.root.closest('[hidden]')) return;
    if (document.querySelector('dialog[open]')) return;
    const onControl = tag === 'button' || (tag === 'input');
    if (e.key === ' ' && !onControl) { e.preventDefault(); this.launch(); }
    else if (e.code === 'KeyR' && !e.repeat) { this.retry(); }
    else if (e.key === '.') { this.session.stepOnce(); }
    else if (this.manual && (e.key === 'ArrowUp' || e.code === 'KeyW') && !(tag === 'input')) { e.preventDefault(); if (this.manualDir !== 1) { this.manualDir = 1; this.applyManual(); if (this.session.status === 'ready') this.launch(); } }
    else if (this.manual && (e.key === 'ArrowDown' || e.code === 'KeyS') && !(tag === 'input')) { e.preventDefault(); if (this.manualDir !== -1) { this.manualDir = -1; this.applyManual(); if (this.session.status === 'ready') this.launch(); } }
  }
  keyup(e) {
    if (!this.manual) return;
    if (['ArrowUp', 'ArrowDown'].includes(e.key) || ['KeyW', 'KeyS'].includes(e.code)) { this.manualDir = 0; this.applyManual(); }
  }

  // ---- render loop --------------------------------------------------------------------------
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000); this.lastFrame = now;
    if (this.session.status === 'flying') this.session.tick(dt);
    const animate = !reducedMotion();
    if (!this.dirty && !animate && this.session.status !== 'flying') return;
    this.draw(now);
    this.dirty = false;
  }

  worldView() {
    const s = this.session, cfg = s.cfg, P = PLANTS[cfg.plant];
    const scene = typeof this.o.scene === 'function' ? this.o.scene(s) : this.o.scene || {};
    const marks = [...(s.sim?.marks || []).map((m) => ({ ...m })), ...((this.o.extraMarks && this.o.extraMarks(s)) || [])];
    marks.forEach((m, i) => { m.row = i % 2; });
    return {
      plant: cfg.plant, cfg, log: s.log, idx: s.viewIndex, duration: cfg.duration,
      ghost: this.o.ghost && this.ghostChk.checked && s.ghost ? s.ghost.log : null,
      compare: this.o.compare ? this.o.compare(s) : null,
      scene: { villages: this.villages, ...scene }, marks, units: { y: P.y.unit, u: P.u.unit },
      showMeasured: this.o.showMeasured ?? ((cfg.sensor?.noise || 0) > 0 || (cfg.sensor?.bias || 0) !== 0 || (cfg.sensor?.res || 0) > 0),
      showGap: this.o.showGap, showSpeed: this.o.showSpeed, gauge: this.o.gauge,
      uMax: cfg.params.uMax, uMin: cfg.params.uMin,
      hoverLine: cfg.plant === 'drone' ? (cfg.params.m + (cfg.params.payload || 0)) * (cfg.params.g ?? 9.81) : cfg.plant === 'winch' ? cfg.params.m * 9.81 * cfg.params.r : null,
      rain: (cfg.sensor?.noise || 0) > 0.004,
      mood: this.mood, frozen: s.status === 'frozen', still: reducedMotion(),
      targetLabel: this.o.targetLabel,
      planTarget: this.o.planFromLog ? null : this.o.planTarget ? this.o.planTarget(cfg) : planFromCfg(cfg),
    };
  }

  draw(now) {
    const view = this.worldView();
    this.world.render(view, now);
    const s = this.session, sample = s.viewSample;
    if (sample) {
      const P = PLANTS[s.cfg.plant];
      this.panel.live(sample, Math.max(2, (s.cfg.params.uMax ?? 20) / 2), P.u.unit);
      if (s.status === 'flying') audio.thrust(Number.isFinite(sample.F) ? sample.F / (s.cfg.params.uMax || 20) : sample.u / (s.cfg.params.uMax || 1));
      else audio.thrust(null);
    }
    this.drawHot();
    if (!this.scopeWrap.classList.contains('collapsed')) {
      const P = PLANTS[s.cfg.plant];
      const scene = view.scene;
      this.scope.render({
        log: s.log, idx: s.viewIndex, duration: s.cfg.duration, plant: s.cfg.plant,
        ghost: view.ghost, compare: view.compare, marks: view.marks,
        panels: this.o.panels, units: { y: P.y.unit, u: P.u.unit },
        uMax: s.cfg.params.uMax, uMin: s.cfg.params.uMin,
        band: scene.band ? scene.band.half : null,
        ceilings: (scene.arches || []).map((a) => ({ t0: a.t0, t1: a.t1, y: a.y })),
        areaShade: this.o.areaShade, shade: this.o.shade ? this.o.shade(s) : null,
        answerSegments: this.o.answerSegments || null,
        hideMeasured: !view.showMeasured && !this.o.alwaysMeasured,
        fixedY: scene.scopeY || null,
      });
    }
  }

  // Clickable world elements for “point to” questions.
  setHot(ids, onPick) { this.hot = ids ? { ids, onPick } : null; this.dirty = true; }
  drawHot() {
    clear(this.hotLayer);
    if (!this.hot) return;
    for (const z of this.world.hot) {
      if (!this.hot.ids.includes(z.id)) continue;
      const b = h('button.hot', { type: 'button', style: { left: `${z.x}px`, top: `${z.y}px`, width: `${Math.max(36, z.w)}px`, height: `${Math.max(36, z.h)}px` }, 'aria-label': L(`أشِر إلى ${z.label}`, `Point to the ${z.label}`) }, h('span', {}, z.label));
      b.addEventListener('click', () => this.hot.onPick(z.id));
      this.hotLayer.append(b);
    }
  }

  exportCSV() {
    const lg = this.session.log; if (!lg.length) return;
    const keys = ['t', 'r', 'rEff', 'y', 'v', 'ym', 'e', 'P', 'I', 'D', 'ff', 'hover', 'uRaw', 'u', 'F', 'load', 'sat'];
    const csv = [keys.join(','), ...lg.map((p) => keys.map((k) => (typeof p[k] === 'number' ? +p[k].toFixed(6) : p[k])).join(','))].join('\n');
    download('canyon-courier-flight.csv', csv, 'text/csv');
    download('canyon-courier-flight-config.json', JSON.stringify({ cfg: this.session.cfg, events: this.session.events }, null, 2), 'application/json');
  }

  get world() { if (!this._world) this._world = new World(this.canvas); return this._world; }
}

export function planFromCfg(cfg) {
  const segs = []; let r = cfg.target?.r0 ?? 0, t0 = 0;
  for (const st of (cfg.target?.steps || []).slice().sort((a, b) => a.t - b.t)) { segs.push({ t0, t1: st.t, r }); t0 = st.t; r = st.r; }
  segs.push({ t0, t1: cfg.duration, r });
  return segs;
}
export { PAL };
