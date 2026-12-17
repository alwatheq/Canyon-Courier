// The Lab: every parameter, presets (including the brief's benchmark), live gusts, loads and
// target steps, A/B comparison with a pinned run, CSV/JSON export and the frequency-domain views
// (Bode of L, S and T, pole maps, margins, critical gain) for the same configuration.

import { h, clear, fmt, download, setRich } from './dom.js';
import { FlightView, PAL } from './flightview.js';
import { compareTable, cfgDiff } from './beats.js';
import { drawBode, drawPoles } from './plots.js';
import { benchmarkConfig, normalizeConfig } from '../sim/engine.js';
import { bode, margins, continuousPoles, discretePoles, spectralRadius, maxReal, criticalKp, droneRouthKp } from '../sim/analysis.js';
import { PLANTS } from '../sim/plants.js';
import { L } from '../i18n.js';

const DRONE_PARAMS = ['Kp', 'Ki', 'Kd', 'Tf', 'h', 'bw', 'ramp', 'ff', 'Kaw', 'm', 'payload', 'b', 'tau', 'uMax', 'noise', 'bias', 'res', 'sdelay', 'delay'];
const CASCADE_PARAMS = ['KpO', 'vMax', 'KpV', 'KiV', 'Tf', 'h', 'm', 'payload', 'b', 'tau', 'uMax', 'noise', 'bias', 'res', 'sdelay', 'delay'];
const DRONE_CHOICES = ['structure', 'useI', 'useD', 'dSource', 'aw', 'schedule'];
const THERMAL_PARAMS = [
  { id: 'Kp', unit: 'W/K', max: 60, step: 0.5, label: L('الكسب التناسبي (المسخّن)', 'Proportional gain (heater)') }, { id: 'Ki', unit: 'W/(K·s)', max: 5, step: 0.01, fine: 0.002, label: L('الكسب التكاملي (المسخّن)', 'Integral gain (heater)') },
  { id: 'Kd', unit: 'W·s/K', max: 200, step: 1, label: L('الكسب التفاضلي (المسخّن)', 'Derivative gain (heater)') }, 'Tf', { id: 'h', max: 2, step: 0.05 }, 'Kaw',
  { id: 'noise', unit: 'K', max: 0.5, step: 0.01 }, { id: 'delay', max: 30, step: 0.5, fine: 0.1 }];
const WINCH_PARAMS = [
  { id: 'Kp', unit: 'N·m/m', max: 40, step: 0.25 }, { id: 'Ki', unit: 'N·m/(m·s)', max: 20, step: 0.1 },
  { id: 'Kd', unit: 'N·m·s/m', max: 10, step: 0.05 }, 'Tf', 'h', 'Kaw', { id: 'uMax', unit: 'N·m', max: 15 }, 'noise', 'delay'];

// Preset names go into <option> elements, which show plain text only: keep them free of $…$.
const PRESETS = [
  { id: 'bench', name: L('التجربة المرجعية: تناسبي وحده', 'Benchmark: P only'), note: L('العوسق: $m = 1\\,\\mathrm{kg}$، $g = 9.81\\,\\mathrm{m/s^2}$، $b = 1.2\\,\\mathrm{N\\,s/m}$، $\\tau = 0.08\\,\\mathrm{s}$، والدفع بين 0 و20 N. المتحكم: $K_p = 4$، $K_i = 0$، $K_d = 0$، $T_f = 0.04\\,\\mathrm{s}$، $h = 0.01\\,\\mathrm{s}$، والهدف من 0 إلى 2 m. يعبر العوسق 2 m عند 1.007 s بسرعة 2.63 m/s، وتبلغ قمته 2.99 m.', 'Kestrel: $m = 1\\,\\mathrm{kg}$, $g = 9.81\\,\\mathrm{m/s^2}$, $b = 1.2\\,\\mathrm{N\\,s/m}$, $\\tau = 0.08\\,\\mathrm{s}$, thrust between 0 and 20 N. Controller: $K_p = 4$, $K_i = 0$, $K_d = 0$, $T_f = 0.04\\,\\mathrm{s}$, $h = 0.01\\,\\mathrm{s}$, target from 0 to 2 m. The Kestrel crosses 2 m at 1.007 s at 2.63 m/s, and its peak is 2.99 m.'),
    cfg: () => benchmarkConfig(), scene: { arches: [{ t0: 0, t1: 3, y: 2.2 }] } },
  { id: 'bench-d', name: L('التجربة المرجعية مع كبحٍ تفاضلي (القوس الأول)', 'Benchmark with derivative braking (first arch)'), note: L('العوسق نفسه مع $K_d = 2$: يجتاز شرط القوس الأول (القمة 2.02 m، ويستقر ضمن ±10 cm من الهدف ابتداءً من 1.58 s).', 'The same Kestrel with $K_d = 2$: it passes the first-arch condition (peak 2.02 m, and it stays within ±10 cm of the target from 1.58 s on).'),
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2 } }), scene: { arches: [{ t0: 0, t1: 3, y: 2.2 }] } },
  { id: 'pid-load', name: L('PID في تيار هابط ثابت', 'PID in a steady downdraft'), note: L('تيار هابط قوته 2 N يبدأ عند 3 s. فإذا عمل التكامل بنى $I$ الدفعَ الناقص، وزال الخطأ الدائم.', 'A 2 N downdraft starts at 3 s. With the integral on, $I$ builds up the missing thrust and the steady-state error disappears.'),
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1 }, disturbances: [{ type: 'load', t0: 3, F: 2 }], duration: 12 }) },
  { id: 'windup', name: L('صعود طويل وتراكم التكامل', 'Long climb and integrator windup'), note: L('حد الدفع 13 N، والصعود من 0 إلى 8 m، والكسب التكاملي كبير. جرّب خيارات الحماية من تراكم التكامل.', 'Thrust limit 13 N, climb from 0 to 8 m, and a large integral gain. Try the anti-windup options.'),
    cfg: () => benchmarkConfig({ params: { uMax: 13 }, ctrl: { Kp: 4, Kd: 3, Ki: 2, aw: 'none' }, duration: 16, extra: { target: { r0: 8, steps: [] } } }), scene: { yMax: 11 } },
  { id: 'rain', name: L('مطر على الحساس', 'Rain on the sensor'), note: L('على مقياس الارتفاع ضجيجٌ انحرافه المعياري $\\sigma = 2\\,\\mathrm{cm}$. قارِن التفاضل على الخطأ بالتفاضل على القياس، وجرّب مرشّح التفاضل $T_f$.', 'The altimeter has noise with standard deviation $\\sigma = 2\\,\\mathrm{cm}$. Compare derivative on error with derivative on measurement, and try the derivative filter $T_f$.'),
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1, Tf: 0.02 }, extra: { sensor: { noise: 0.02 }, target: { r0: 1, steps: [{ t: 3, r: 2 }] } } }) },
  { id: 'delay', name: L('مرحِّل متأخر', 'Delayed relay'), note: L('زمن ميت قدره 60 ms بين الأمر والمحرك، و$h = 0.03\\,\\mathrm{s}$. ارفع $K_p$ حتى تتذبذب الاستجابة ولا تهدأ.', '60 ms of dead time between the command and the motor, and $h = 0.03\\,\\mathrm{s}$. Raise $K_p$ until the response oscillates and does not settle.'),
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1, h: 0.03 }, extra: { actuator: { delay: 0.06 } } }) },
  { id: 'cascade', name: L('تحكم متتالٍ: ارتفاع ← سرعة ← دفع', 'Cascade control: altitude → speed → thrust'), note: L('تطلب الحلقة الخارجية سرعةَ صعود، وتتبعها الحلقة الداخلية. وحدُّ السرعة يقيّد الصعود.', 'The outer loop asks for a climb speed, and the inner loop tracks it. The speed limit caps the climb.'),
    cfg: () => benchmarkConfig({ ctrl: { structure: 'cascade', KpO: 2, vMax: 2.5, KpV: 4, KiV: 4 }, duration: 8 }) },
  { id: 'payload', name: L('طرد ثقيل وجدولة الكسب', 'Heavy parcel and gain scheduling'), note: L('حمولة 0.6 kg. تغيّر جدولة الكسب الكسوبَ على قدر الكتلة المقدَّرة.', 'A 0.6 kg payload. Gain scheduling scales the gains with the estimated mass.'),
    cfg: () => benchmarkConfig({ params: { payload: 0.6 }, ctrl: { Kd: 2, Ki: 1, schedule: false, mEstimate: 1.6, ff: 0 }, duration: 8 }) },
  { id: 'thermal', name: L('حالة الدواء الحراري (الفصل 9)', 'Thermal medicine case (chapter 9)'), note: L(`المسخّن بين 0 و60 W، وهواء الليل ${fmt(-6, 0, '°C')}، والهدف 4 °C. في المنظومة تأخّران، فنموذج الرتبة الأولى مع زمن ميت (FOPDT) تقريبٌ لها لا أكثر.`, `Heater between 0 and 60 W, night air ${fmt(-6, 0, '°C')}, target 4 °C. The system has two lags, so a first-order-plus-dead-time (FOPDT) model is only an approximation of it.`), plant: 'thermal',
    cfg: () => ({ plant: 'thermal', ctrl: { Kp: 8, Ki: 0.08, Kd: 0, Tf: 1, h: 0.5, aw: 'conditional' }, target: { r0: 4 }, init: { y: -6 }, duration: 600 }), scene: { yMin: -8, yMax: 8, band: { half: 0.5 } } },
  { id: 'winch', name: L('رافعة الجرف (منظومة الامتحان)', 'Cliff winch (exam plant)'), note: L('صندوق كتلته 4 kg على أسطوانة نصف قطرها 0.1 m، وتأخر المحرك 0.05 s، والعزم بين 0 و8 N·m.', 'A 4 kg crate on a drum of radius 0.1 m, motor lag 0.05 s, torque between 0 and 8 N·m.'), plant: 'winch',
    cfg: () => ({ plant: 'winch', ctrl: { Kp: 6, Ki: 2, Kd: 1.5, Tf: 0.03, h: 0.01, aw: 'conditional' }, target: { r0: 1.5 }, duration: 8 }), scene: { yMin: -0.3, yMax: 2.5 } },
];

const INJECT = {
  drone: [
    { label: L('هبّة ↓ (3 N، 0.4 s)', 'Gust ↓ (3 N, 0.4 s)'), ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.4, F: 3 }, label: L('هبّة ↓', 'gust ↓') }) },
    { label: L('تيار صاعد ↑ (3 N)', 'Updraft ↑ (3 N)'), ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.4, F: -3 }, label: L('تيار صاعد ↑', 'updraft ↑') }) },
    { label: L('شغّل تيارًا هابطًا (2 N)', 'Downdraft on (2 N)'), ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 2 }, label: L('تيار هابط 2 N', 'downdraft 2 N') }) },
    { label: L('أوقف التيار الهابط', 'Downdraft off'), ev: () => ({ type: 'endLoad', label: L('توقّف التيار الهابط', 'downdraft stopped') }) },
  ],
  thermal: [
    { label: L(`فُتح الباب (${fmt(-15, 0, 'W')})`, `Door opens (${fmt(-15, 0, 'W')})`), ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, t1: t + 60, F: 15 }, label: L('الباب مفتوح 60 s', 'door open 60 s') }) },
    { label: L('موجة برد (فقدٌ ثابت 8 W)', 'Cold snap (steady 8 W loss)'), ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 8 }, label: L('موجة برد', 'cold snap') }) },
  ],
  winch: [
    { label: L('علِق الحبل (20 N، 0.3 s)', 'Rope snag (20 N, 0.3 s)'), ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.3, F: 20 }, label: L('علوق الحبل', 'rope snag') }) },
    { label: L(`صندوق إضافي (${'\u200E'}+15 N)`, 'Extra crate (+15 N)'), ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 15 }, label: L('صندوق إضافي', 'extra crate') }) },
  ],
};

// Arabic counting for "n recorded events" and "n things changed".
const eventsText = (n) => L((n === 0 ? 'لم يُسجَّل حدث' : n === 1 ? 'سُجِّل حدث واحد' : n === 2 ? 'سُجِّل حدثان' : n <= 10 ? `سُجِّلت ${n} أحداث` : `سُجِّل ${n} حدثًا`), (n === 0 ? 'No events recorded' : n === 1 ? 'One event recorded' : `${n} events recorded`));
const changesText = (n) => L((n === 2 ? 'تغيّر أمران' : n <= 10 ? `تغيّرت ${n} أمور` : `تغيّر ${n} أمرًا`), `${n} things changed`);

export class LabScreen {
  constructor(app) { this.app = app; this.preset = PRESETS[0]; this.pinned = null; this.tab = 'inject'; }

  mount(root) {
    document.title = L('المختبر · ساعي الوادي', 'Lab · Canyon Courier');
    this.presetSel = h('select', { 'aria-label': L('الإعداد الجاهز', 'Preset'), onchange: () => this.load(PRESETS.find((p) => p.id === this.presetSel.value)) },
      PRESETS.map((p) => h('option', { value: p.id }, p.name)));
    this.noteEl = h('p.objective');
    this.head = h('header.mhead', {},
      h('button.btn.small.back', { type: 'button', onclick: () => this.app.go('map'), 'aria-label': L('العودة إلى خريطة الوادي', 'Back to the canyon map') }, L('→ الخريطة', '← Map')),
      h('div.mtitle', {}, h('span.chap', {}, L('ورشة مفتوحة', 'Open workshop')), h('h1', {}, L('المختبر', 'The Lab'))),
      h('label.preset', {}, L('الإعداد الجاهز ', 'Preset '), this.presetSel), this.noteEl);
    this.fvRoot = h('div.fv-root');
    this.side = h('aside.keeper-card.lab-side', { 'aria-label': L('أدوات المختبر', 'Lab tools') });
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
    if (saved?.cfg) { const p = PRESETS.find((x) => x.id === saved.preset) || PRESETS[0]; this.presetSel.value = p.id; this.load({ ...p, note: L(`ضبطُك المحفوظ في المختبر (بدأ من «${p.name}»). تعرض اللوحة قيمه الحالية، ولم يعد وصف الإعداد الجاهز ينطبق عليه.`, `Your saved Lab tune (it started from “${p.name}”). The panel shows its current values; the preset description no longer applies to it.`) }, saved.cfg); }
    else this.load(PRESETS[0]);
  }

  load(preset, cfgOverride = null) {
    this.preset = preset;
    // normalised so every parameter the panel shows has its real value
    const cfg = normalizeConfig(cfgOverride ? JSON.parse(JSON.stringify(cfgOverride)) : preset.cfg());
    const plant = cfg.plant ?? 'drone';
    this.plant = plant;
    setRich(this.noteEl, preset.note);
    const casc = cfg.ctrl?.structure === 'cascade';
    const params = plant === 'thermal' ? THERMAL_PARAMS : plant === 'winch' ? WINCH_PARAMS : casc ? CASCADE_PARAMS : DRONE_PARAMS;
    const choices = plant === 'drone' ? DRONE_CHOICES : ['useI', 'useD', 'dSource', 'aw'];
    cfg.ctrl = { useI: true, useD: true, ...(cfg.ctrl || {}) };
    const P = PLANTS[plant];
    const r0 = cfg.target?.r0 ?? 0;
    const scene = { time: 'day', band: { half: plant === 'thermal' ? 0.5 : 0.1 }, yMin: -0.4, yMax: Math.max(3.2, r0 * 1.35), ground: null, ...(preset.scene || {}) };
    this.fv.setup({ cfg, scene, params, choices, allowFresh: true, allowBranch: true, ghost: true, keepGhost: false,
      panels: ['height', 'terms', 'thrust'], showMeasured: undefined,
      compare: () => (this.pinned && this.pinned.cfg.plant === plant ? [{ log: this.pinned.log, color: '#c9a7ff', dash: [6, 4], label: L(`A المثبّتة: ${this.pinned.name}`, `pinned A: ${this.pinned.name}`) }] : null),
      targetLabel: L(`الهدف ${fmt(r0, 2, P.y.unit)}`, `target ${fmt(r0, 2, P.y.unit)}`),
    });
    this.renderTab();
  }

  buildSide() {
    const tabs = [['inject', L('أحداث الطيران', 'Live events')], ['compare', L('مقارنة A/B', 'A/B compare')], ['analysis', L('التحليل', 'Analysis')], ['data', L('الحفظ والتصدير', 'Save & export')]];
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
    const note = h('p.small', { role: 'status' }, L('أقلِع، ثم أدخِل الأحداث والعوسق طائر. يُسجَّل كل حدث، فيعيده زر «أعِد» كما وقع، وتُصدَّر الطيرة بأحداثها.', 'Launch, then inject events while the Kestrel flies. Every event is recorded, so the “Retry” button replays it exactly as it happened, and the flight is exported with its events.'));
    const mk = (it) => h('button.btn', { type: 'button', onclick: () => {
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = L('أقلِع أولًا: الأحداث تدخل على طيرة جارية.', 'Launch first: events go into a flight in progress.'); return; }
      const t = s.sim.k * s.sim.h;
      s.live(it.ev(t)); note.textContent = L(`${it.label} عند ${fmt(t, 2)} s (سُجِّل).`, `${it.label} at ${fmt(t, 2)} s (recorded).`);
    } }, it.label);
    const tgt = h('input.num', { type: 'number', step: this.plant === 'thermal' ? 0.5 : 0.1, value: fmt(s.cfg.target.r0 + (this.plant === 'thermal' ? 2 : 0.5), 2).replace('−', '-'), 'aria-label': L(`الهدف الجديد بوحدة ${P.y.unit}`, `New target in ${P.y.unit}`) });
    const stepBtn = h('button.btn', { type: 'button', onclick: () => {
      const r = Number(tgt.value); if (!Number.isFinite(r)) return;
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = L('أقلِع أولًا.', 'Launch first.'); return; }
      s.live({ type: 'target', r }); note.textContent = L(`قفز الهدف إلى ${fmt(r, 2, P.y.unit)} عند ${fmt(s.sim.k * s.sim.h, 2)} s.`, `Target stepped to ${fmt(r, 2, P.y.unit)} at ${fmt(s.sim.k * s.sim.h, 2)} s.`);
    } }, L('انقل الهدف', 'Step target'));
    const manual = this.plant === 'drone' ? h('button.btn', { type: 'button', onclick: () => {
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = L('أقلِع أولًا.', 'Launch first.'); return; }
      const auto = s.sim.ctrl.mode !== 'manual';
      s.live({ type: 'param', path: 'ctrl.mode', value: auto ? 'manual' : 'auto', label: auto ? L('إلى اليدوي', 'to manual') : L('إلى الطيار الآلي', 'to autopilot') });
      note.textContent = auto ? L('يدوي: اضغط مطوّلًا ↑ أو ↓ (أو W وS) لتزيد الدفع أو تنقصه، ثم عُد إلى الآلي لترى التسليم.', 'Manual: hold ↑ or ↓ (or W and S) to raise or lower the thrust, then switch back to autopilot to see the handover.') : L('عاد الطيار الآلي.', 'Back on autopilot.');
      this.fv.manual = auto; this.fv.manualPad.hidden = !auto; this.fv.updateTransport();
    } }, L('يدوي ⇄ آلي', 'Manual ⇄ autopilot')) : null;
    this.put(
      h('h3', {}, L('أحداث في أثناء الطيران', 'Events during flight')), h('div.btn-grid', {}, ...(INJECT[this.plant] || []).map(mk)),
      h('div.row', {}, h('label', {}, L('الهدف ', 'Target '), tgt, ` ${P.y.unit}`), stepBtn), manual ? h('div.row', {}, manual) : null, note,
      h('h3', {}, L('خلاصة الطيرة', 'Flight summary')), this.summaryEl());
  }

  summaryEl() {
    const run = this.fv.session.lastRun;
    if (!run) return h('p.small', {}, L('لم تكتمل طيرة بعد.', 'No flight finished yet.'));
    const P = PLANTS[run.cfg.plant];
    const t = compareTable(run, run, { labelA: L('هذه الطيرة', 'this flight'), labelB: '', band: run.cfg.plant === 'thermal' ? 0.5 : 0.1 });
    t.querySelectorAll('tr').forEach((tr) => { tr.lastChild?.remove(); tr.lastChild?.remove(); });
    t.querySelector('p')?.remove();
    return h('div', {}, t, h('p.small', {}, L(`الوحدات: ${run.cfg.plant === 'thermal' ? 'الحرارة' : 'الارتفاع'} بـ ${P.y.unit}، وتعريف المقاييس في مساعدة مفتاح الراسم. ${eventsText(run.events.length)}.`, `Units: ${run.cfg.plant === 'thermal' ? 'temperature' : 'height'} in ${P.y.unit}; the metrics are defined in the scope legend help. ${eventsText(run.events.length)}.`)));
  }

  compareTab() {
    const run = this.fv.session.lastRun;
    const pinBtn = h('button.btn', { type: 'button', disabled: !run, onclick: () => {
      this.pinned = { ...run, name: this.describe(run) }; this.app.toast(L('ثُبِّتت الطيرة A', 'Flight pinned as A')); this.renderTab(); this.fv.dirty = true;
    } }, run ? L('📌 ثبّت آخر طيرة لتكون A', '📌 Pin the latest flight as A') : L('طِر أولًا لتثبّت طيرة', 'Fly first to pin a flight'));
    this.pane.append(h('h3', {}, L('مقارنة A/B', 'A/B comparison')),
      h('p.small', {}, L('ثبّت طيرةً لتكون A، وغيّر أمرًا واحدًا، ثم طِر ثانية: آخر طيرة هي B. والبذرة نفسها والأحداث نفسها تجعلان المقارنة عادلة، والجدول يخبرك إن لم تكن.', 'Pin a flight as A, change one thing, then fly again: the latest flight is B. The same seed and the same events make the comparison fair, and the table tells you when it is not.')), pinBtn);
    if (this.pinned && run && run.id !== this.pinned.id && this.pinned.cfg.plant === run.cfg.plant) {
      const diff = cfgDiff(this.pinned.cfg, run.cfg);
      const evA = JSON.stringify(this.pinned.events.map((e) => ({ ...e, seq: 0 }))), evB = JSON.stringify(run.events.map((e) => ({ ...e, seq: 0 })));
      this.put(compareTable(this.pinned, run, { labelA: L('A (المثبّتة)', 'A (pinned)'), labelB: L('B (الأخيرة)', 'B (latest)'), band: run.cfg.plant === 'thermal' ? 0.5 : 0.1 }),
        h('p.small', {}, diff.length > 1 ? L(`${changesText(diff.length)}، فلا يُنسب الفرق إلى واحد منها.`, `${changesText(diff.length)}, so the difference cannot be put down to one of them.`) : diff.length === 1 ? L('تغيّر أمر واحد لا غير: مقارنة نظيفة.', 'Exactly one thing changed: a clean comparison.') : L('الإعدادات نفسها.', 'Same settings.')),
        evA !== evB ? h('p.small.warn', {}, L('اختلفت أحداث الطيران بين A وB، فلم تتساوَ الظروف.', 'The flight events differ between A and B, so the conditions were not the same.')) : null,
        h('button.btn.small', { type: 'button', onclick: () => {
          this.app.progress.saveComparison({ a: this.describe(this.pinned), b: this.describe(run), diff: diff.map((d) => L(`${d.path} ${d.a} ← ${d.b}`, `${d.path} ${d.a} → ${d.b}`)) });
          this.app.toast(L('حُفظت المقارنة', 'Comparison saved'));
        } }, L('احفظ هذه المقارنة', 'Save this comparison')));
    } else if (this.pinned) this.pane.append(h('p.small', {}, L(`A هي: ${this.pinned.name}. غيّر الآن أمرًا وطِر.`, `A is: ${this.pinned.name}. Now change one thing and fly.`)));
    const saved = this.app.progress.data.comparisons || [];
    if (saved.length) this.pane.append(h('details', {}, h('summary', {}, L(`المقارنات المحفوظة (${saved.length})`, `Saved comparisons (${saved.length})`)), h('ul.small', {}, saved.map((c) => h('li', {}, L(`${c.a}  مقابل  ${c.b}: ${(c.diff || []).join('؛ ') || 'لا تغيير'}`, `${c.a}  vs  ${c.b}: ${(c.diff || []).join('; ') || 'no change'}`))))));
  }

  describe(run) {
    const c = run.cfg.ctrl;
    return c.structure === 'cascade' ? L(`تتالٍ: Kpo ${c.KpO} · Kpv ${c.KpV} · Kiv ${c.KiV}`, `cascade: Kpo ${c.KpO} · Kpv ${c.KpV} · Kiv ${c.KiV}`) : `Kp ${c.Kp} · Ki ${c.useI === false ? L('معطّل', 'off') : c.Ki} · Kd ${c.useD === false ? L('معطّل', 'off') : c.Kd}`;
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
      this.pane.append(h('h3', {}, L('التحليل', 'Analysis')), h('p.small', {}, L('مخططات المجال الترددي هنا لحلقة PID مفردة. أما التتالي فقارِن طيراته في المجال الزمني (تبويب A/B)، أو بدّل البنية إلى «PID مفرد».', 'The frequency-domain plots here are for a single PID loop. For the cascade, compare its flights in the time domain (A/B tab), or switch the structure to “single PID”.')));
      return;
    }
    const sampledChk = h('input', { type: 'checkbox', checked: !!this.sampled, onchange: () => { this.sampled = sampledChk.checked; this.renderTab(); } });
    const bodeCv = h('canvas.plot', { role: 'img', 'aria-label': L('مخطط بودي لكسب الحلقة L ودالة الحساسية S ودالة الحساسية المتمّمة T', 'Bode plot of the loop gain L, the sensitivity function S and the complementary sensitivity function T') });
    const polesCv = h('canvas.plot.square', { role: 'img', 'aria-label': L('خريطة أقطاب الحلقة المغلقة', 'Closed-loop pole map') });
    const opt = { sampled: !!this.sampled };
    const mg = margins(plant, params, ctrl, delay, opt);
    const pts = bode(plant, params, ctrl, { wMin: plant === 'thermal' ? 0.0005 : 0.05, wMax: plant === 'thermal' ? 5 : 300, n: 260, delay, ...opt });
    let poles, stable, polesNote;
    if (this.sampled) { poles = discretePoles(plant, params, ctrl, delay); const rho = spectralRadius(poles); stable = rho < 1; polesNote = L(`أكبر $|z| = ${rho.toFixed(4)}$`, `largest $|z| = ${rho.toFixed(4)}$`); }
    else { poles = continuousPoles(plant, params, ctrl, delay); const mr = maxReal(poles); stable = mr < 0; polesNote = L(`أكبر $\\operatorname{Re} s = ${mr.toFixed(3)}\\,\\mathrm{s^{-1}}$${delay ? ' (قُرِّب التأخير بتقريب Padé من الرتبة الأولى)' : ''}`, `largest $\\operatorname{Re} s = ${mr.toFixed(3)}\\,\\mathrm{s^{-1}}$${delay ? ' (delay approximated by a first-order Padé approximation)' : ''}`); }
    const kc = criticalKp(plant, params, ctrl, { discrete: !!this.sampled, delay });
    const kcOther = criticalKp(plant, params, ctrl, { discrete: !this.sampled, delay });
    const routh = plant === 'drone' && !ctrl.Ki && !ctrl.Kd && !delay ? droneRouthKp({ m: params.m + (params.payload || 0), b: params.b, tau: params.tau }) : null;
    const row = (k, v) => h('tr', {}, h('th', {}, k), h('td', {}, v));
    this.put(
      h('h3', {}, L('تحليل الضبط الحالي', 'Analysis of the current tune')),
      h('label.chk', {}, sampledChk, L(` احسب أثر أخذ العيّنات ($h = ${ctrl.h.toFixed(3)}\\,\\mathrm{s}$، مع ماسك من الرتبة الصفرية)`, ` Include the effect of sampling ($h = ${ctrl.h.toFixed(3)}\\,\\mathrm{s}$, with a zero-order hold)`)),
      h('p.small.warn', {}, L(`نموذج خطي: ${P.linear(params).assumptions}`, `Linear model: ${P.linear(params).assumptions}`)),
      bodeCv,
      h('table.metrics', {}, h('tbody', {},
        row(L('تردد العبور $\\omega_c$', 'Crossover frequency $\\omega_c$'), mg.wc ? `${fmt(mg.wc, 2)} rad/s` : L('لا عبور', 'no crossover')),
        row(L('هامش الطور $\\varphi_m$', 'Phase margin $\\varphi_m$'), mg.pm !== null ? `${fmt(mg.pm, 1)}°` : '—'),
        row(L('هامش الكسب $A_m$', 'Gain margin $A_m$'), mg.gm ? L(`${fmt(mg.gm, 2)}× (${fmt(mg.gmDb, 1)} dB) عند ${fmt(mg.w180, 2)} rad/s`, `${fmt(mg.gm, 2)}× (${fmt(mg.gmDb, 1)} dB) at ${fmt(mg.w180, 2)} rad/s`) : L(`لا نهائي (لا يبلغ الطور ${fmt(-180, 0)}°)`, `infinite (the phase never reaches ${fmt(-180, 0)}°)`)),
        row(L('الحساسية القصوى $M_s$', 'Maximum sensitivity $M_s$'), L(`${fmt(mg.Ms, 2)} عند ${fmt(mg.wMs, 2)} rad/s`, `${fmt(mg.Ms, 2)} at ${fmt(mg.wMs, 2)} rad/s`)),
        row(L('عرض النطاق ($|T| = 0.707$)', 'Bandwidth ($|T| = 0.707$)'), mg.wb ? `${fmt(mg.wb, 2)} rad/s` : '—'),
        row(L('الحلقة المغلقة', 'Closed loop'), `${stable ? L('مستقرة', 'stable') : L('**غير مستقرة**', '**unstable**')} · ${polesNote}`),
        row(L(`$K_p$ الحرج (${this.sampled ? 'مع أخذ العيّنات' : 'زمن مستمر'})`, `Critical $K_p$ (${this.sampled ? 'sampled' : 'continuous time'})`), Number.isFinite(kc) && kc ? fmt(kc, 3) : L('لا حدّ حتى 200', 'no limit up to 200')),
        row(L(`$K_p$ الحرج (${this.sampled ? 'زمن مستمر' : 'مع أخذ العيّنات'})`, `Critical $K_p$ (${this.sampled ? 'continuous time' : 'sampled'})`), Number.isFinite(kcOther) && kcOther ? fmt(kcOther, 3) : L('لا حدّ حتى 200', 'no limit up to 200')),
        routh ? row(L('حدّ راوث (تناسبي وحده)', 'Routh limit (P only)'), fmt(routh, 3)) : null)),
      h('p.small', {}, L('يُحسب $K_p$ الحرج بتثبيت الكسوب الأخرى ورفع $K_p$ حتى يبلغ قطبٌ من أقطاب الحلقة المغلقة حدَّ الاستقرار.', 'Critical $K_p$ is found by holding the other gains fixed and raising $K_p$ until a closed-loop pole reaches the stability boundary.')),
      polesCv);
    requestAnimationFrame(() => {
      drawBode(bodeCv, pts, { series: [{ key: 'magL', label: '|L|', color: PAL.P }, { key: 'magS', label: '|S|', color: PAL.D, dash: [5, 3] }, { key: 'magT', label: '|T|', color: PAL.I, dash: [2, 3] }],
        markers: [{ w: mg.wc, label: 'ωc', color: PAL.target }, { w: mg.w180, label: '−180°', color: '#ff6b5e', row: 1 }], title: this.sampled ? L('مع أخذ العيّنات', 'sampled') : L('زمن مستمر', 'continuous time') });
      drawPoles(polesCv, [{ poles, label: L(`أقطاب ${this.sampled ? 'z' : 's'}، الضبط الحالي`, `${this.sampled ? 'z' : 's'} poles, current tune`), color: stable ? PAL.ok : '#ff6b5e' }], { discrete: !!this.sampled });
    });
  }

  dataTab() {
    const s = this.fv.session;
    const file = h('input', { type: 'file', accept: 'application/json', 'aria-label': L('حمّل ملف إعدادات JSON', 'Load a JSON settings file'), onchange: async () => {
      const f = file.files[0]; if (!f) return;
      try { const j = JSON.parse(await f.text()); const cfg = j.cfg || j; if (!cfg.ctrl) throw new Error(L('ليس في الملف قسم ctrl', 'the file has no ctrl section')); this.load({ ...this.preset, note: L(`حُمِّل ${f.name}`, `Loaded ${f.name}`) }, cfg); this.app.toast(L('حُمِّلت الإعدادات', 'Settings loaded')); }
      catch (e) { this.app.toast(L(`تعذّر التحميل: ${e.message}`, `Could not load: ${e.message}`)); }
    } });
    this.pane.append(h('h3', {}, L('الحفظ والتصدير', 'Save & export')),
      h('div.btn-grid', {},
        h('button.btn', { type: 'button', onclick: () => { this.app.progress.set('lab', { preset: this.preset.id, cfg: this.fv.currentCfg() }); this.app.toast(L('حُفظ إعداد المختبر في هذا المتصفح', 'Lab setup saved in this browser')); } }, L('💾 احفظ إعداد المختبر', '💾 Save Lab setup')),
        h('button.btn', { type: 'button', onclick: () => { this.app.progress.set('lab', null); this.load(PRESETS[0]); this.presetSel.value = PRESETS[0].id; } }, L('انسَ الإعداد المحفوظ', 'Forget the saved setup')),
        h('button.btn', { type: 'button', disabled: !s.lastRun, onclick: () => this.fv.exportCSV() }, L('⤓ آخر طيرة: CSV مع الإعدادات', '⤓ Last flight: CSV with settings')),
        h('button.btn', { type: 'button', onclick: () => download('canyon-courier-lab-config.json', JSON.stringify({ cfg: this.fv.currentCfg() }, null, 2), 'application/json') }, L('⤓ الإعدادات وحدها (JSON)', '⤓ Settings only (JSON)'))),
      h('label.small', {}, L('حمّل إعدادات من ملف JSON: ', 'Load settings from a JSON file: '), file),
      h('p.small', {}, L('في ملف CSV صفٌّ لكل عيّنة من عيّنات المتحكم: الزمن، والهدف، والهدف المُشكَّل، والارتفاع الحقيقي والمقيس، والخطأ، و$P$ و$I$ و$D$، والتغذية الأمامية، ودفع التحويم، والأمر المطلوب والأمر بعد الحد، والدفع الواصل، والحِمل، وعلامة التشبع. وفي ملف JSON الإعدادات كلها والأحداث المسجَّلة، فتُعاد الطيرة كما وقعت.', 'The CSV file has one row per controller sample: time, target, shaped target, true and measured height, error, $P$, $I$ and $D$, feedforward, hover thrust, requested command and command after the limit, delivered thrust, load, and a saturation flag. The JSON file holds all the settings and the recorded events, so the flight can be replayed exactly as it happened.')));
  }

  unmount() { clearTimeout(this.at); this.headRO?.disconnect(); this.fv.destroy(); this.root.remove(); }
}
