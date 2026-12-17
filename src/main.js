// Canyon Courier — app shell: canyon map, routing between Flight School missions, the Lab,
// Expedition and the final exam, plus settings, help and the local save.

import { h, clear, announce } from './ui/dom.js';
import { createProgress } from './game/progress.js';
import { CHAPTERS, PARTS, allMissions, findMission } from './game/content/index.js';
import { MissionScreen, MASTERY_AR } from './ui/mission.js';
import { audio } from './ui/audio.js';
import { L, LANG, setLang } from './i18n.js';

class App {
  constructor(root) {
    this.root = root;
    this.progress = createProgress();
    audio.setMuted(!!this.progress.setting('muted'));
    this.screen = null;
    window.addEventListener('hashchange', () => this.route());
    this.chrome();
    this.route();
  }

  chrome() {
    this.muteBtn = h('button.btn.small.icon', { type: 'button', 'aria-pressed': String(audio.muted), onclick: () => this.toggleMute() }, audio.muted ? L('🔇 الصوت مكتوم', '🔇 Sound off') : L('🔊 الصوت يعمل', '🔊 Sound on'));
    this.bar = h('nav.appbar', { 'aria-label': L('اللعبة', 'Game') },
      h('a.brand', { href: '#map' }, h('span.brand-mark', { 'aria-hidden': 'true' }), L('ساعي الوادي', 'Canyon Courier')),
      h('div.appbar-right', {}, h('a.btn.small', { href: '#glossary' }, L('📖 المسرد', '📖 Glossary')), h('a.btn.small', { href: '#primer' }, L('∫ تمهيد رياضي', '∫ Math primer')), h('button.btn.small', { type: 'button', onclick: () => this.help() }, L('⌨ المفاتيح', '⌨ Controls')), this.muteBtn,
        h('button.btn.small.lang', { type: 'button', lang: L('en', 'ar'), onclick: () => setLang(L('en', 'ar')) }, L('English', 'العربية'))));
    this.main = h('main#screen');
    this.toastEl = h('div.toast', { role: 'status', 'aria-live': 'polite' });
    this.root.append(this.bar, this.main, this.toastEl, h('div#live.sr-only', { 'aria-live': 'polite' }));
  }

  toggleMute() {
    const m = !audio.muted; audio.setMuted(m); this.progress.setting('muted', m);
    this.muteBtn.textContent = m ? L('🔇 الصوت مكتوم', '🔇 Sound off') : L('🔊 الصوت يعمل', '🔊 Sound on'); this.muteBtn.setAttribute('aria-pressed', String(m));
  }

  toast(text) { this.toastEl.textContent = text; this.toastEl.classList.add('show'); clearTimeout(this.tt); this.tt = setTimeout(() => this.toastEl.classList.remove('show'), 2600); }

  go(where) { location.hash = where; }

  route() {
    const hash = location.hash.replace(/^#/, '') || 'map';
    const [name, arg] = hash.split('/');
    if (this.screen?.unmount) this.screen.unmount();
    clear(this.main);
    this.screen = null;
    if (name === 'm' && arg) { const f = findMission(arg); if (f) { this.mountMission(f.chapter, f.mission); return; } }
    if (name === 'lab') { import('./ui/lab.js').then(({ LabScreen }) => { this.screen = new LabScreen(this); this.screen.mount(this.main); }); return; }
    if (name === 'expedition') { import('./ui/expedition.js').then(({ ExpeditionScreen }) => { this.screen = new ExpeditionScreen(this); this.screen.mount(this.main); }); return; }
    if (name === 'exam') { import('./ui/exam.js').then(({ ExamScreen }) => { this.screen = new ExamScreen(this); this.screen.mount(this.main); }); return; }
    if (name === 'glossary' || name === 'primer') { import('./ui/reference.js').then((R) => { this.screen = name === 'glossary' ? new R.GlossaryScreen(this, arg) : new R.PrimerScreen(this, arg); this.screen.mount(this.main); }); return; }
    this.map();
  }

  openMission(chapter, mission) {
    if (location.hash === `#m/${mission.id}`) this.route(); else location.hash = `m/${mission.id}`;
  }
  mountMission(chapter, mission) {
    this.screen = new MissionScreen(this, chapter, mission);
    this.screen.mount(this.main);
    this.screen.fv.villages = this.villagesLit();
    document.title = `${mission.title} · ${L('ساعي الوادي', 'Canyon Courier')}`;
  }

  nextMission(id) {
    const all = allMissions(); const i = all.findIndex((x) => x.mission.id === id);
    return i >= 0 && i + 1 < all.length ? all[i + 1] : null;
  }
  firstUnfinished() { return allMissions().find((x) => !this.progress.missionDone(x.mission.id)) || null; }
  villagesLit() { return Math.min(6, CHAPTERS.filter((c) => c.missions.some((m) => this.progress.missionDone(m.id))).length); }

  map() {
    document.title = L('ساعي الوادي — تعلَّم التحكم PID', 'Canyon Courier — learn PID control');
    const p = this.progress;
    const next = this.firstUnfinished();
    const hero = h('section.hero', {},
      h('div.hero-text', {},
        h('h1', {}, L('ساعي الوادي', 'Canyon Courier')),
        h('p.lede', {}, L('احمل الدواء في وادٍ تعصف به الريح، وتعلَّم التحكم بالتغذية الراجعة من أوله: تتنبأ ثم تطير ثم تقيس ثم تصلح. نبدأ بما تعرفه من المشتقة والتكامل، وننتهي إلى ما يعرفه مهندس التحكم المحترف، على ترتيب كتاب أستروم وهاغلوند «متحكمات PID».', 'Carry medicine up a storm canyon and learn feedback control from the ground up: predict, fly, measure, fix. We start from what you know (derivatives and integrals) and end where a professional control engineer works, following Åström and Hägglund\'s book PID Controllers.')),
        h('div.row', {},
          next ? h('button.btn.primary.big', { type: 'button', onclick: () => this.openMission(next.chapter, next.mission), autofocus: true }, allMissions().some((x) => p.missionDone(x.mission.id)) ? L(`تابِع: ${next.mission.title} ←`, `Continue: ${next.mission.title} →`) : L('ابدأ الطيران ←', 'Start flying →')) : h('span.done-all', {}, L('أنجزتَ مهام المدرسة كلها.', 'You have finished every Flight School mission.')),
          h('a.btn', { href: '#lab' }, L('المختبر', 'Lab')),
          h('a.btn', { href: '#expedition' }, L('الرحلة', 'Expedition')),
          h('a.btn', { href: '#exam' }, L('الامتحان النهائي', 'Final exam'))),
        h('p.small', {}, L(`الشحنات: ${p.data.deliveries} · الفصول المتقَنة: ${CHAPTERS.filter((c) => p.mastery(c.id).mastered).length} من ${CHAPTERS.length}`, `Deliveries: ${p.data.deliveries} · chapters mastered: ${CHAPTERS.filter((c) => p.mastery(c.id).mastered).length} of ${CHAPTERS.length}`))),
      h('canvas.hero-art', { 'aria-hidden': 'true' }));
    const chapterLi = (ch) => {
      const mast = p.mastery(ch.id);
      const done = ch.missions.filter((m) => p.missionDone(m.id)).length;
      return h('li.chapter', { class: mast.mastered ? 'mastered' : done ? 'started' : '' },
        h('div.ch-head', {}, h('span.ch-num', {}, ch.num ?? '•'), h('div', {}, h('h2', {}, ch.title), h('p.small', {}, ch.skill))),
        h('div.ch-mastery', { 'aria-label': L('الإتقان', 'Mastery') }, ...['prediction', 'control', 'explanation', 'transfer'].map((k) => h(`span.mk.${mast[k] ? 'yes' : 'no'}`, { title: MASTERY_AR[k] }, { prediction: L('تنبؤ', 'Predict'), control: L('تحكم', 'Control'), explanation: L('تفسير', 'Explain'), transfer: L('نقل', 'Transfer') }[k]))),
        h('ul.missions', {}, ...ch.missions.map((m) => h('li', {}, h('button.mission-btn', { type: 'button', class: p.missionDone(m.id) ? 'done' : next?.mission.id === m.id ? 'next' : '', onclick: () => this.openMission(ch, m) }, p.missionDone(m.id) ? '✓ ' : next?.mission.id === m.id ? '◀ ' : '', m.title)))));
    };
    const parts = h('div.parts');
    for (const part of PARTS) {
      const chs = CHAPTERS.filter((c) => c.part === part.id);
      if (!chs.length) continue;
      parts.append(h('section.part', {}, h('h2.section', {}, part.title), h('p.small.part-note', {}, part.note), h('ol.chapters', { 'aria-label': part.title }, chs.map(chapterLi))));
    }
    const extras = h('section.extras', {},
      h('div.extra', {}, h('h2', {}, L('المختبر', 'Lab')), h('p', {}, L('كل الإعدادات، والتجربة المرجعية، وأحداث في أثناء الطيران، والمقارنة بين طيرتين، ومخططات بودي والأقطاب، والتصدير إلى CSV.', 'Every setting, the reference experiment, live events, A/B comparison, Bode and pole plots, CSV export.')), h('a.btn', { href: '#lab' }, L('افتح المختبر', 'Open the Lab'))),
      h('div.extra', {}, h('h2', {}, L('الرحلة', 'Expedition')), h('p', {}, L('طرق متجددة في وادي العاصفة: أوصِل خمس قوارير قبل أن تُطبِق العاصفة.', 'Fresh routes through the storm valley: deliver five vials before the storm closes in.')), h('a.btn', { href: '#expedition' }, L('خطِّط طريقًا', 'Plan a route'))),
      h('div.extra', {}, h('h2', {}, L('الامتحان النهائي', 'Final exam')), h('p', {}, L('رافعة لم ترها، وتجارب معدودة، وتصميم يُجمَّد ثم يُختبر في حالات لم ترها، ومتدرّب تصحّح فهمه.', 'A winch you have never seen, a few tests, a frozen design tried on unseen cases, and a trainee to correct.')), h('a.btn', { href: '#exam' }, L('ادخل الامتحان', 'Enter the exam'))),
      h('div.extra', {}, h('h2', {}, L('المرجع', 'Reference')), h('p', {}, L('مسرد المصطلحات بالعربية والإنجليزية، وتمهيد رياضي من المشتقة والتكامل إلى تحويل لابلاس والأعداد المركبة.', 'A glossary of terms in English and Arabic, and a math primer from derivatives and integrals to the Laplace transform and complex numbers.')), h('a.btn', { href: '#glossary' }, L('المسرد', 'Glossary')), ' ', h('a.btn', { href: '#primer' }, L('التمهيد الرياضي', 'Math primer'))));
    const screen = h('div.screen.map', {}, hero, parts, extras,
      h('footer.mapfoot', {}, h('button.btn.small', { type: 'button', onclick: () => { if (confirm(L('أتمحو كل تقدّمك في «ساعي الوادي» على هذا الجهاز؟', 'Erase all your Canyon Courier progress on this device?'))) { p.reset(); this.route(); } } }, L('امحُ التقدّم', 'Erase progress')),
        h('button.btn.small', { type: 'button', onclick: () => { const blob = p.export(); navigator.clipboard?.writeText(blob); this.toast(L('نُسخ حفظك إلى الحافظة', 'Save copied to the clipboard')); } }, L('انسخ الحفظ', 'Copy save'))));
    this.main.append(screen);
    paintHero(screen.querySelector('.hero-art'), this.villagesLit());
  }

  help() {
    const d = h('dialog.help', { 'aria-label': L('المفاتيح', 'Controls') },
      h('h2', {}, L('المفاتيح', 'Controls')),
      h('table', {}, h('tbody', {},
        ...L([['المسافة', 'أقلِع / توقّف / تابِع (إذا لم يكن التركيز على زر أو حقل)'], ['R', 'أعِد الطيرة بالظروف نفسها'], ['.', 'تقدّم عيّنةً واحدة'], ['↑ / W ، ↓ / S', 'دفع يدوي فوق التحويم أو دونه (اضغط مطوّلًا)'], ['← → على منزلق الكسب', 'غيِّر الكسب (مع Shift خطوة أدق)'], ['← → على الراسم', 'حرِّك المؤشر عيّنة (مع Shift عشرًا)'], ['مفتاح الإشارات', 'نقرة تُخفي الإشارة، ونقرتان (أو Shift+Enter) تعرضها وحدها'], ['تفرَّع من هنا', 'أوقِف الطيرة أو أتمّها، وحرّك المؤشر، وغيّر كسبًا واحدًا، ثم تفرَّع: يُعاد الماضي كما كان بالضبط']],
          [['Space', 'Launch / pause / resume (when focus is not on a button or field)'], ['R', 'Retry with exactly the same conditions'], ['.', 'Advance one controller sample'], ['↑ / W, ↓ / S', 'Manual thrust above / below hover (hold)'], ['← → on a gain slider', 'Adjust the gain (Shift = finer step)'], ['← → on the scope', 'Move the cursor one sample (Shift = 10)'], ['Scope legend', 'Click hides a signal; double-click (or Shift+Enter) solos it'], ['Branch from here', 'Pause or finish, scrub, change one gain, then branch: the past is replayed exactly']]).map(([k, v]) => h('tr', {}, h('th', {}, h('kbd', {}, k)), h('td', {}, v))))),
      h('p.small', {}, L('باللمس: اضغط مطوّلًا على ▲ ▼ لتطير بيدك، واسحب على الراسم لتحرّك المؤشر، ولكل كسب زرّا − / + وخانة عدد تكتب فيها.', 'Touch: hold ▲ ▼ to fly by hand, drag on the scope to move the cursor; every gain has − / + buttons and a number field.')),
      h('form', { method: 'dialog' }, h('button.btn.primary', {}, L('أغلِق', 'Close'))));
    document.body.append(d); d.showModal(); d.addEventListener('close', () => d.remove());
  }
}

// The title illustration: layered mesas at dawn with the lit villages.
function paintHero(cv, lit) {
  if (!cv) return;
  const g = cv.getContext('2d'); const dpr = Math.min(2, devicePixelRatio || 1);
  const W = cv.clientWidth || 600, H = cv.clientHeight || 260; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sky = g.createLinearGradient(0, 0, 0, H); ['#241c45', '#7a3f62', '#e07a5f', '#f7c58b'].forEach((c, i) => sky.addColorStop(i / 3, c));
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const sun = g.createRadialGradient(W * 0.7, H * 0.75, 4, W * 0.7, H * 0.75, H); sun.addColorStop(0, 'rgba(255,220,160,0.6)'); sun.addColorStop(1, 'rgba(255,220,160,0)'); g.fillStyle = sun; g.fillRect(0, 0, W, H);
  const cols = ['#8f5a6b', '#a5604d', '#6d3528', '#3a1d17'];
  cols.forEach((c, k) => {
    g.fillStyle = c; g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) { const y = H * (0.45 + k * 0.13) + Math.sin(x * 0.013 + k * 2) * 18 + (Math.sin(x * 0.004 + k) > 0.6 ? -22 : 0); g.lineTo(x, y); }
    g.lineTo(W, H); g.closePath(); g.fill();
    if (k === 1) for (let i = 0; i < 6; i++) { const x = W * (0.12 + i * 0.14), y = H * 0.58 + Math.sin(x * 0.013 + 2) * 18 + 8; g.fillStyle = i < lit ? '#ffcf6b' : 'rgba(30,20,20,0.6)'; g.fillRect(x, y, 4, 5); if (i < lit) { const gl = g.createRadialGradient(x, y, 1, x, y, 16); gl.addColorStop(0, 'rgba(255,207,107,0.6)'); gl.addColorStop(1, 'rgba(255,207,107,0)'); g.fillStyle = gl; g.fillRect(x - 16, y - 16, 32, 32); } }
  });
  // Kestrel with its vial
  const x = W * 0.38, y = H * 0.36;
  g.fillStyle = '#20343f'; g.strokeStyle = '#f6ead8'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x - 30, y); g.quadraticCurveTo(x - 12, y - 11, x, y - 10); g.quadraticCurveTo(x + 15, y - 10, x + 25, y - 4); g.lineTo(x + 35, y - 7); g.lineTo(x + 32, y); g.quadraticCurveTo(x + 12, y + 7, x - 8, y + 6); g.closePath(); g.fill(); g.stroke();
  for (const dx of [-20, 12]) { g.beginPath(); g.ellipse(x + dx, y - 13, 14, 4, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
  g.beginPath(); g.moveTo(x, y + 6); g.lineTo(x, y + 22); g.stroke(); g.fillStyle = '#5fd8ff'; g.fillRect(x - 4, y + 22, 8, 12);
  const beam = g.createLinearGradient(W, 0, W * 0.2, 0); beam.addColorStop(0, 'rgba(255,214,120,0.5)'); beam.addColorStop(1, 'rgba(255,214,120,0)'); g.fillStyle = beam; g.fillRect(W * 0.2, y - 6, W * 0.8, 12);
}

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.lang = LANG; document.documentElement.dir = L('rtl', 'ltr');
  window.app = new App(document.getElementById('app')); announce(L('حُمِّلت «ساعي الوادي»', 'Canyon Courier loaded'));
});
