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

const DRONE_PARAMS = ['Kp', 'Ki', 'Kd', 'Tf', 'h', 'bw', 'ramp', 'ff', 'Kaw', 'm', 'payload', 'b', 'tau', 'uMax', 'noise', 'bias', 'res', 'sdelay', 'delay'];
const CASCADE_PARAMS = ['KpO', 'vMax', 'KpV', 'KiV', 'Tf', 'h', 'm', 'payload', 'b', 'tau', 'uMax', 'noise', 'bias', 'res', 'sdelay', 'delay'];
const DRONE_CHOICES = ['structure', 'useI', 'useD', 'dSource', 'aw', 'schedule'];
const THERMAL_PARAMS = [
  { id: 'Kp', unit: 'W/K', max: 60, step: 0.5, label: 'الكسب التناسبي (المسخّن)' }, { id: 'Ki', unit: 'W/(K·s)', max: 5, step: 0.01, fine: 0.002, label: 'الكسب التكاملي (المسخّن)' },
  { id: 'Kd', unit: 'W·s/K', max: 200, step: 1, label: 'الكسب التفاضلي (المسخّن)' }, 'Tf', { id: 'h', max: 2, step: 0.05 }, 'Kaw',
  { id: 'noise', unit: 'K', max: 0.5, step: 0.01 }, { id: 'delay', max: 30, step: 0.5, fine: 0.1 }];
const WINCH_PARAMS = [
  { id: 'Kp', unit: 'N·m/m', max: 40, step: 0.25 }, { id: 'Ki', unit: 'N·m/(m·s)', max: 20, step: 0.1 },
  { id: 'Kd', unit: 'N·m·s/m', max: 10, step: 0.05 }, 'Tf', 'h', 'Kaw', { id: 'uMax', unit: 'N·m', max: 15 }, 'noise', 'delay'];

// Preset names go into <option> elements, which show plain text only: keep them free of $…$.
const PRESETS = [
  { id: 'bench', name: 'التجربة المرجعية: تناسبي وحده', note: 'العوسق: $m = 1\\,\\mathrm{kg}$، $g = 9.81\\,\\mathrm{m/s^2}$، $b = 1.2\\,\\mathrm{N\\,s/m}$، $\\tau = 0.08\\,\\mathrm{s}$، والدفع بين 0 و20 N. المتحكم: $K_p = 4$، $K_i = 0$، $K_d = 0$، $T_f = 0.04\\,\\mathrm{s}$، $h = 0.01\\,\\mathrm{s}$، والهدف من 0 إلى 2 m. يعبر العوسق 2 m عند 1.007 s بسرعة 2.63 m/s، وتبلغ قمته 2.99 m.',
    cfg: () => benchmarkConfig(), scene: { arches: [{ t0: 0, t1: 3, y: 2.2 }] } },
  { id: 'bench-d', name: 'التجربة المرجعية مع كبحٍ تفاضلي (القوس الأول)', note: 'العوسق نفسه مع $K_d = 2$: يجتاز شرط القوس الأول (القمة 2.02 m، ويستقر ضمن ±10 cm من الهدف ابتداءً من 1.58 s).',
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2 } }), scene: { arches: [{ t0: 0, t1: 3, y: 2.2 }] } },
  { id: 'pid-load', name: 'PID في تيار هابط ثابت', note: 'تيار هابط قوته 2 N يبدأ عند 3 s. فإذا عمل التكامل بنى $I$ الدفعَ الناقص، وزال الخطأ الدائم.',
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1 }, disturbances: [{ type: 'load', t0: 3, F: 2 }], duration: 12 }) },
  { id: 'windup', name: 'صعود طويل وتراكم التكامل', note: 'حد الدفع 13 N، والصعود من 0 إلى 8 m، والكسب التكاملي كبير. جرّب خيارات الحماية من تراكم التكامل.',
    cfg: () => benchmarkConfig({ params: { uMax: 13 }, ctrl: { Kp: 4, Kd: 3, Ki: 2, aw: 'none' }, duration: 16, extra: { target: { r0: 8, steps: [] } } }), scene: { yMax: 11 } },
  { id: 'rain', name: 'مطر على الحساس', note: 'على مقياس الارتفاع ضجيجٌ انحرافه المعياري $\\sigma = 2\\,\\mathrm{cm}$. قارِن التفاضل على الخطأ بالتفاضل على القياس، وجرّب مرشّح التفاضل $T_f$.',
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1, Tf: 0.02 }, extra: { sensor: { noise: 0.02 }, target: { r0: 1, steps: [{ t: 3, r: 2 }] } } }) },
  { id: 'delay', name: 'مرحِّل متأخر', note: 'زمن ميت قدره 60 ms بين الأمر والمحرك، و$h = 0.03\\,\\mathrm{s}$. ارفع $K_p$ حتى تتذبذب الاستجابة ولا تهدأ.',
    cfg: () => benchmarkConfig({ ctrl: { Kd: 2, Ki: 1, h: 0.03 }, extra: { actuator: { delay: 0.06 } } }) },
  { id: 'cascade', name: 'تحكم متتالٍ: ارتفاع ← سرعة ← دفع', note: 'تطلب الحلقة الخارجية سرعةَ صعود، وتتبعها الحلقة الداخلية. وحدُّ السرعة يقيّد الصعود.',
    cfg: () => benchmarkConfig({ ctrl: { structure: 'cascade', KpO: 2, vMax: 2.5, KpV: 4, KiV: 4 }, duration: 8 }) },
  { id: 'payload', name: 'طرد ثقيل وجدولة الكسب', note: 'حمولة 0.6 kg. تغيّر جدولة الكسب الكسوبَ على قدر الكتلة المقدَّرة.',
    cfg: () => benchmarkConfig({ params: { payload: 0.6 }, ctrl: { Kd: 2, Ki: 1, schedule: false, mEstimate: 1.6, ff: 0 }, duration: 8 }) },
  { id: 'thermal', name: 'حالة الدواء الحراري (الفصل 9)', note: `المسخّن بين 0 و60 W، وهواء الليل ${fmt(-6, 0, '°C')}، والهدف 4 °C. في المنظومة تأخّران، فنموذج الرتبة الأولى مع زمن ميت (FOPDT) تقريبٌ لها لا أكثر.`, plant: 'thermal',
    cfg: () => ({ plant: 'thermal', ctrl: { Kp: 8, Ki: 0.08, Kd: 0, Tf: 1, h: 0.5, aw: 'conditional' }, target: { r0: 4 }, init: { y: -6 }, duration: 600 }), scene: { yMin: -8, yMax: 8, band: { half: 0.5 } } },
  { id: 'winch', name: 'رافعة الجرف (منظومة الامتحان)', note: 'صندوق كتلته 4 kg على أسطوانة نصف قطرها 0.1 m، وتأخر المحرك 0.05 s، والعزم بين 0 و8 N·m.', plant: 'winch',
    cfg: () => ({ plant: 'winch', ctrl: { Kp: 6, Ki: 2, Kd: 1.5, Tf: 0.03, h: 0.01, aw: 'conditional' }, target: { r0: 1.5 }, duration: 8 }), scene: { yMin: -0.3, yMax: 2.5 } },
];

const INJECT = {
  drone: [
    { label: 'هبّة ↓ (3 N، 0.4 s)', ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.4, F: 3 }, label: 'هبّة ↓' }) },
    { label: 'تيار صاعد ↑ (3 N)', ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.4, F: -3 }, label: 'تيار صاعد ↑' }) },
    { label: 'شغّل تيارًا هابطًا (2 N)', ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 2 }, label: 'تيار هابط 2 N' }) },
    { label: 'أوقف التيار الهابط', ev: () => ({ type: 'endLoad', label: 'توقّف التيار الهابط' }) },
  ],
  thermal: [
    { label: `فُتح الباب (${fmt(-15, 0, 'W')})`, ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, t1: t + 60, F: 15 }, label: 'الباب مفتوح 60 s' }) },
    { label: 'موجة برد (فقدٌ ثابت 8 W)', ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 8 }, label: 'موجة برد' }) },
  ],
  winch: [
    { label: 'علِق الحبل (20 N، 0.3 s)', ev: (t) => ({ type: 'disturb', d: { type: 'gust', t, dur: 0.3, F: 20 }, label: 'علوق الحبل' }) },
    { label: `صندوق إضافي (${'\u200E'}+15 N)`, ev: (t) => ({ type: 'disturb', d: { type: 'load', t0: t, F: 15 }, label: 'صندوق إضافي' }) },
  ],
};

// Arabic counting for "n recorded events" and "n things changed".
const eventsText = (n) => (n === 0 ? 'لم يُسجَّل حدث' : n === 1 ? 'سُجِّل حدث واحد' : n === 2 ? 'سُجِّل حدثان' : n <= 10 ? `سُجِّلت ${n} أحداث` : `سُجِّل ${n} حدثًا`);
const changesText = (n) => (n === 2 ? 'تغيّر أمران' : n <= 10 ? `تغيّرت ${n} أمور` : `تغيّر ${n} أمرًا`);

export class LabScreen {
  constructor(app) { this.app = app; this.preset = PRESETS[0]; this.pinned = null; this.tab = 'inject'; }

  mount(root) {
    document.title = 'المختبر · ساعي الوادي';
    this.presetSel = h('select', { 'aria-label': 'الإعداد الجاهز', onchange: () => this.load(PRESETS.find((p) => p.id === this.presetSel.value)) },
      PRESETS.map((p) => h('option', { value: p.id }, p.name)));
    this.noteEl = h('p.objective');
    this.head = h('header.mhead', {},
      h('button.btn.small.back', { type: 'button', onclick: () => this.app.go('map'), 'aria-label': 'العودة إلى خريطة الوادي' }, '→ الخريطة'),
      h('div.mtitle', {}, h('span.chap', {}, 'ورشة مفتوحة'), h('h1', {}, 'المختبر')),
      h('label.preset', {}, 'الإعداد الجاهز ', this.presetSel), this.noteEl);
    this.fvRoot = h('div.fv-root');
    this.side = h('aside.keeper-card.lab-side', { 'aria-label': 'أدوات المختبر' });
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
    if (saved?.cfg) { const p = PRESETS.find((x) => x.id === saved.preset) || PRESETS[0]; this.presetSel.value = p.id; this.load({ ...p, note: `ضبطُك المحفوظ في المختبر (بدأ من «${p.name}»). تعرض اللوحة قيمه الحالية، ولم يعد وصف الإعداد الجاهز ينطبق عليه.` }, saved.cfg); }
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
      compare: () => (this.pinned && this.pinned.cfg.plant === plant ? [{ log: this.pinned.log, color: '#c9a7ff', dash: [6, 4], label: `A المثبّتة: ${this.pinned.name}` }] : null),
      targetLabel: `الهدف ${fmt(r0, 2, P.y.unit)}`,
    });
    this.renderTab();
  }

  buildSide() {
    const tabs = [['inject', 'أحداث الطيران'], ['compare', 'مقارنة A/B'], ['analysis', 'التحليل'], ['data', 'الحفظ والتصدير']];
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
    const note = h('p.small', { role: 'status' }, 'أقلِع، ثم أدخِل الأحداث والعوسق طائر. يُسجَّل كل حدث، فيعيده زر «أعِد» كما وقع، وتُصدَّر الطيرة بأحداثها.');
    const mk = (it) => h('button.btn', { type: 'button', onclick: () => {
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = 'أقلِع أولًا: الأحداث تدخل على طيرة جارية.'; return; }
      const t = s.sim.k * s.sim.h;
      s.live(it.ev(t)); note.textContent = `${it.label} عند ${fmt(t, 2)} s (سُجِّل).`;
    } }, it.label);
    const tgt = h('input.num', { type: 'number', step: this.plant === 'thermal' ? 0.5 : 0.1, value: fmt(s.cfg.target.r0 + (this.plant === 'thermal' ? 2 : 0.5), 2).replace('−', '-'), 'aria-label': `الهدف الجديد بوحدة ${P.y.unit}` });
    const stepBtn = h('button.btn', { type: 'button', onclick: () => {
      const r = Number(tgt.value); if (!Number.isFinite(r)) return;
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = 'أقلِع أولًا.'; return; }
      s.live({ type: 'target', r }); note.textContent = `قفز الهدف إلى ${fmt(r, 2, P.y.unit)} عند ${fmt(s.sim.k * s.sim.h, 2)} s.`;
    } }, 'انقل الهدف');
    const manual = this.plant === 'drone' ? h('button.btn', { type: 'button', onclick: () => {
      if (s.status !== 'flying' && s.status !== 'paused') { note.textContent = 'أقلِع أولًا.'; return; }
      const auto = s.sim.ctrl.mode !== 'manual';
      s.live({ type: 'param', path: 'ctrl.mode', value: auto ? 'manual' : 'auto', label: auto ? 'إلى اليدوي' : 'إلى الطيار الآلي' });
      note.textContent = auto ? 'يدوي: اضغط مطوّلًا ↑ أو ↓ (أو W وS) لتزيد الدفع أو تنقصه، ثم عُد إلى الآلي لترى التسليم.' : 'عاد الطيار الآلي.';
      this.fv.manual = auto; this.fv.manualPad.hidden = !auto; this.fv.updateTransport();
    } }, 'يدوي ⇄ آلي') : null;
    this.put(
      h('h3', {}, 'أحداث في أثناء الطيران'), h('div.btn-grid', {}, ...(INJECT[this.plant] || []).map(mk)),
      h('div.row', {}, h('label', {}, 'الهدف ', tgt, ` ${P.y.unit}`), stepBtn), manual ? h('div.row', {}, manual) : null, note,
      h('h3', {}, 'خلاصة الطيرة'), this.summaryEl());
  }

  summaryEl() {
    const run = this.fv.session.lastRun;
    if (!run) return h('p.small', {}, 'لم تكتمل طيرة بعد.');
    const P = PLANTS[run.cfg.plant];
    const t = compareTable(run, run, { labelA: 'هذه الطيرة', labelB: '', band: run.cfg.plant === 'thermal' ? 0.5 : 0.1 });
    t.querySelectorAll('tr').forEach((tr) => { tr.lastChild?.remove(); tr.lastChild?.remove(); });
    t.querySelector('p')?.remove();
    return h('div', {}, t, h('p.small', {}, `الوحدات: ${run.cfg.plant === 'thermal' ? 'الحرارة' : 'الارتفاع'} بـ ${P.y.unit}، وتعريف المقاييس في مساعدة مفتاح الراسم. ${eventsText(run.events.length)}.`));
  }

  compareTab() {
    const run = this.fv.session.lastRun;
    const pinBtn = h('button.btn', { type: 'button', disabled: !run, onclick: () => {
      this.pinned = { ...run, name: this.describe(run) }; this.app.toast('ثُبِّتت الطيرة A'); this.renderTab(); this.fv.dirty = true;
    } }, run ? '📌 ثبّت آخر طيرة لتكون A' : 'طِر أولًا لتثبّت طيرة');
    this.pane.append(h('h3', {}, 'مقارنة A/B'),
      h('p.small', {}, 'ثبّت طيرةً لتكون A، وغيّر أمرًا واحدًا، ثم طِر ثانية: آخر طيرة هي B. والبذرة نفسها والأحداث نفسها تجعلان المقارنة عادلة، والجدول يخبرك إن لم تكن.'), pinBtn);
    if (this.pinned && run && run.id !== this.pinned.id && this.pinned.cfg.plant === run.cfg.plant) {
      const diff = cfgDiff(this.pinned.cfg, run.cfg);
      const evA = JSON.stringify(this.pinned.events.map((e) => ({ ...e, seq: 0 }))), evB = JSON.stringify(run.events.map((e) => ({ ...e, seq: 0 })));
      this.put(compareTable(this.pinned, run, { labelA: 'A (المثبّتة)', labelB: 'B (الأخيرة)', band: run.cfg.plant === 'thermal' ? 0.5 : 0.1 }),
        h('p.small', {}, diff.length > 1 ? `${changesText(diff.length)}، فلا يُنسب الفرق إلى واحد منها.` : diff.length === 1 ? 'تغيّر أمر واحد لا غير: مقارنة نظيفة.' : 'الإعدادات نفسها.'),
        evA !== evB ? h('p.small.warn', {}, 'اختلفت أحداث الطيران بين A وB، فلم تتساوَ الظروف.') : null,
        h('button.btn.small', { type: 'button', onclick: () => {
          this.app.progress.saveComparison({ a: this.describe(this.pinned), b: this.describe(run), diff: diff.map((d) => `${d.path} ${d.a} ← ${d.b}`) });
          this.app.toast('حُفظت المقارنة');
        } }, 'احفظ هذه المقارنة'));
    } else if (this.pinned) this.pane.append(h('p.small', {}, `A هي: ${this.pinned.name}. غيّر الآن أمرًا وطِر.`));
    const saved = this.app.progress.data.comparisons || [];
    if (saved.length) this.pane.append(h('details', {}, h('summary', {}, `المقارنات المحفوظة (${saved.length})`), h('ul.small', {}, saved.map((c) => h('li', {}, `${c.a}  مقابل  ${c.b}: ${(c.diff || []).join('؛ ') || 'لا تغيير'}`)))));
  }

  describe(run) {
    const c = run.cfg.ctrl;
    return c.structure === 'cascade' ? `تتالٍ: Kpo ${c.KpO} · Kpv ${c.KpV} · Kiv ${c.KiV}` : `Kp ${c.Kp} · Ki ${c.useI === false ? 'معطّل' : c.Ki} · Kd ${c.useD === false ? 'معطّل' : c.Kd}`;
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
      this.pane.append(h('h3', {}, 'التحليل'), h('p.small', {}, 'مخططات المجال الترددي هنا لحلقة PID مفردة. أما التتالي فقارِن طيراته في المجال الزمني (تبويب A/B)، أو بدّل البنية إلى «PID مفرد».'));
      return;
    }
    const sampledChk = h('input', { type: 'checkbox', checked: !!this.sampled, onchange: () => { this.sampled = sampledChk.checked; this.renderTab(); } });
    const bodeCv = h('canvas.plot', { role: 'img', 'aria-label': 'مخطط بودي لكسب الحلقة L ودالة الحساسية S ودالة الحساسية المتمّمة T' });
    const polesCv = h('canvas.plot.square', { role: 'img', 'aria-label': 'خريطة أقطاب الحلقة المغلقة' });
    const opt = { sampled: !!this.sampled };
    const mg = margins(plant, params, ctrl, delay, opt);
    const pts = bode(plant, params, ctrl, { wMin: plant === 'thermal' ? 0.0005 : 0.05, wMax: plant === 'thermal' ? 5 : 300, n: 260, delay, ...opt });
    let poles, stable, polesNote;
    if (this.sampled) { poles = discretePoles(plant, params, ctrl, delay); const rho = spectralRadius(poles); stable = rho < 1; polesNote = `أكبر $|z| = ${rho.toFixed(4)}$`; }
    else { poles = continuousPoles(plant, params, ctrl, delay); const mr = maxReal(poles); stable = mr < 0; polesNote = `أكبر $\\operatorname{Re} s = ${mr.toFixed(3)}\\,\\mathrm{s^{-1}}$${delay ? ' (قُرِّب التأخير بتقريب Padé من الرتبة الأولى)' : ''}`; }
    const kc = criticalKp(plant, params, ctrl, { discrete: !!this.sampled, delay });
    const kcOther = criticalKp(plant, params, ctrl, { discrete: !this.sampled, delay });
    const routh = plant === 'drone' && !ctrl.Ki && !ctrl.Kd && !delay ? droneRouthKp({ m: params.m + (params.payload || 0), b: params.b, tau: params.tau }) : null;
    const row = (k, v) => h('tr', {}, h('th', {}, k), h('td', {}, v));
    this.put(
      h('h3', {}, 'تحليل الضبط الحالي'),
      h('label.chk', {}, sampledChk, ` احسب أثر أخذ العيّنات ($h = ${ctrl.h.toFixed(3)}\\,\\mathrm{s}$، مع ماسك من الرتبة الصفرية)`),
      h('p.small.warn', {}, `نموذج خطي: ${P.linear(params).assumptions}`),
      bodeCv,
      h('table.metrics', {}, h('tbody', {},
        row('تردد العبور $\\omega_c$', mg.wc ? `${fmt(mg.wc, 2)} rad/s` : 'لا عبور'),
        row('هامش الطور $\\varphi_m$', mg.pm !== null ? `${fmt(mg.pm, 1)}°` : '—'),
        row('هامش الكسب $A_m$', mg.gm ? `${fmt(mg.gm, 2)}× (${fmt(mg.gmDb, 1)} dB) عند ${fmt(mg.w180, 2)} rad/s` : `لا نهائي (لا يبلغ الطور ${fmt(-180, 0)}°)`),
        row('الحساسية القصوى $M_s$', `${fmt(mg.Ms, 2)} عند ${fmt(mg.wMs, 2)} rad/s`),
        row('عرض النطاق ($|T| = 0.707$)', mg.wb ? `${fmt(mg.wb, 2)} rad/s` : '—'),
        row('الحلقة المغلقة', `${stable ? 'مستقرة' : '**غير مستقرة**'} · ${polesNote}`),
        row(`$K_p$ الحرج (${this.sampled ? 'مع أخذ العيّنات' : 'زمن مستمر'})`, Number.isFinite(kc) && kc ? fmt(kc, 3) : 'لا حدّ حتى 200'),
        row(`$K_p$ الحرج (${this.sampled ? 'زمن مستمر' : 'مع أخذ العيّنات'})`, Number.isFinite(kcOther) && kcOther ? fmt(kcOther, 3) : 'لا حدّ حتى 200'),
        routh ? row('حدّ راوث (تناسبي وحده)', fmt(routh, 3)) : null)),
      h('p.small', {}, 'يُحسب $K_p$ الحرج بتثبيت الكسوب الأخرى ورفع $K_p$ حتى يبلغ قطبٌ من أقطاب الحلقة المغلقة حدَّ الاستقرار.'),
      polesCv);
    requestAnimationFrame(() => {
      drawBode(bodeCv, pts, { series: [{ key: 'magL', label: '|L|', color: PAL.P }, { key: 'magS', label: '|S|', color: PAL.D, dash: [5, 3] }, { key: 'magT', label: '|T|', color: PAL.I, dash: [2, 3] }],
        markers: [{ w: mg.wc, label: 'ωc', color: PAL.target }, { w: mg.w180, label: '−180°', color: '#ff6b5e', row: 1 }], title: this.sampled ? 'مع أخذ العيّنات' : 'زمن مستمر' });
      drawPoles(polesCv, [{ poles, label: `أقطاب ${this.sampled ? 'z' : 's'}، الضبط الحالي`, color: stable ? PAL.ok : '#ff6b5e' }], { discrete: !!this.sampled });
    });
  }

  dataTab() {
    const s = this.fv.session;
    const file = h('input', { type: 'file', accept: 'application/json', 'aria-label': 'حمّل ملف إعدادات JSON', onchange: async () => {
      const f = file.files[0]; if (!f) return;
      try { const j = JSON.parse(await f.text()); const cfg = j.cfg || j; if (!cfg.ctrl) throw new Error('ليس في الملف قسم ctrl'); this.load({ ...this.preset, note: `حُمِّل ${f.name}` }, cfg); this.app.toast('حُمِّلت الإعدادات'); }
      catch (e) { this.app.toast(`تعذّر التحميل: ${e.message}`); }
    } });
    this.pane.append(h('h3', {}, 'الحفظ والتصدير'),
      h('div.btn-grid', {},
        h('button.btn', { type: 'button', onclick: () => { this.app.progress.set('lab', { preset: this.preset.id, cfg: this.fv.currentCfg() }); this.app.toast('حُفظ إعداد المختبر في هذا المتصفح'); } }, '💾 احفظ إعداد المختبر'),
        h('button.btn', { type: 'button', onclick: () => { this.app.progress.set('lab', null); this.load(PRESETS[0]); this.presetSel.value = PRESETS[0].id; } }, 'انسَ الإعداد المحفوظ'),
        h('button.btn', { type: 'button', disabled: !s.lastRun, onclick: () => this.fv.exportCSV() }, '⤓ آخر طيرة: CSV مع الإعدادات'),
        h('button.btn', { type: 'button', onclick: () => download('canyon-courier-lab-config.json', JSON.stringify({ cfg: this.fv.currentCfg() }, null, 2), 'application/json') }, '⤓ الإعدادات وحدها (JSON)')),
      h('label.small', {}, 'حمّل إعدادات من ملف JSON: ', file),
      h('p.small', {}, 'في ملف CSV صفٌّ لكل عيّنة من عيّنات المتحكم: الزمن، والهدف، والهدف المُشكَّل، والارتفاع الحقيقي والمقيس، والخطأ، و$P$ و$I$ و$D$، والتغذية الأمامية، ودفع التحويم، والأمر المطلوب والأمر بعد الحد، والدفع الواصل، والحِمل، وعلامة التشبع. وفي ملف JSON الإعدادات كلها والأحداث المسجَّلة، فتُعاد الطيرة كما وقعت.'));
  }

  unmount() { clearTimeout(this.at); this.headRO?.disconnect(); this.fv.destroy(); this.root.remove(); }
}
