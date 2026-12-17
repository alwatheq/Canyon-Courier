// Canyon Courier — app shell: canyon map, routing between Flight School missions, the Lab,
// Expedition and the final exam, plus settings, help and the local save.

import { h, clear, announce } from './ui/dom.js';
import { createProgress } from './game/progress.js';
import { CHAPTERS, PARTS, allMissions, findMission } from './game/content/index.js';
import { MissionScreen, MASTERY_AR } from './ui/mission.js';
import { audio } from './ui/audio.js';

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
    this.muteBtn = h('button.btn.small.icon', { type: 'button', 'aria-pressed': String(audio.muted), onclick: () => this.toggleMute() }, audio.muted ? '🔇 الصوت مكتوم' : '🔊 الصوت يعمل');
    this.bar = h('nav.appbar', { 'aria-label': 'اللعبة' },
      h('a.brand', { href: '#map' }, h('span.brand-mark', { 'aria-hidden': 'true' }), 'ساعي الوادي'),
      h('div.appbar-right', {}, h('a.btn.small', { href: '#glossary' }, '📖 المسرد'), h('a.btn.small', { href: '#primer' }, '∫ تمهيد رياضي'), h('button.btn.small', { type: 'button', onclick: () => this.help() }, '⌨ المفاتيح'), this.muteBtn));
    this.main = h('main#screen');
    this.toastEl = h('div.toast', { role: 'status', 'aria-live': 'polite' });
    this.root.append(this.bar, this.main, this.toastEl, h('div#live.sr-only', { 'aria-live': 'polite' }));
  }

  toggleMute() {
    const m = !audio.muted; audio.setMuted(m); this.progress.setting('muted', m);
    this.muteBtn.textContent = m ? '🔇 الصوت مكتوم' : '🔊 الصوت يعمل'; this.muteBtn.setAttribute('aria-pressed', String(m));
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
    document.title = `${mission.title} · ساعي الوادي`;
  }

  nextMission(id) {
    const all = allMissions(); const i = all.findIndex((x) => x.mission.id === id);
    return i >= 0 && i + 1 < all.length ? all[i + 1] : null;
  }
  firstUnfinished() { return allMissions().find((x) => !this.progress.missionDone(x.mission.id)) || null; }
  villagesLit() { return Math.min(6, CHAPTERS.filter((c) => c.missions.some((m) => this.progress.missionDone(m.id))).length); }

  map() {
    document.title = 'ساعي الوادي — تعلَّم التحكم PID';
    const p = this.progress;
    const next = this.firstUnfinished();
    const hero = h('section.hero', {},
      h('div.hero-text', {},
        h('h1', {}, 'ساعي الوادي'),
        h('p.lede', {}, 'احمل الدواء في وادٍ تعصف به الريح، وتعلَّم التحكم بالتغذية الراجعة من أوله: تتنبأ ثم تطير ثم تقيس ثم تصلح. نبدأ بما تعرفه من المشتقة والتكامل، وننتهي إلى ما يعرفه مهندس التحكم المحترف، على ترتيب كتاب أستروم وهاغلوند «متحكمات PID».'),
        h('div.row', {},
          next ? h('button.btn.primary.big', { type: 'button', onclick: () => this.openMission(next.chapter, next.mission), autofocus: true }, allMissions().some((x) => p.missionDone(x.mission.id)) ? `تابِع: ${next.mission.title} ←` : 'ابدأ الطيران ←') : h('span.done-all', {}, 'أنجزتَ مهام المدرسة كلها.'),
          h('a.btn', { href: '#lab' }, 'المختبر'),
          h('a.btn', { href: '#expedition' }, 'الرحلة'),
          h('a.btn', { href: '#exam' }, 'الامتحان النهائي')),
        h('p.small', {}, `الشحنات: ${p.data.deliveries} · الفصول المتقَنة: ${CHAPTERS.filter((c) => p.mastery(c.id).mastered).length} من ${CHAPTERS.length}`)),
      h('canvas.hero-art', { 'aria-hidden': 'true' }));
    const chapterLi = (ch) => {
      const mast = p.mastery(ch.id);
      const done = ch.missions.filter((m) => p.missionDone(m.id)).length;
      return h('li.chapter', { class: mast.mastered ? 'mastered' : done ? 'started' : '' },
        h('div.ch-head', {}, h('span.ch-num', {}, ch.num ?? '•'), h('div', {}, h('h2', {}, ch.title), h('p.small', {}, ch.skill))),
        h('div.ch-mastery', { 'aria-label': 'الإتقان' }, ...['prediction', 'control', 'explanation', 'transfer'].map((k) => h(`span.mk.${mast[k] ? 'yes' : 'no'}`, { title: MASTERY_AR[k] }, { prediction: 'تنبؤ', control: 'تحكم', explanation: 'تفسير', transfer: 'نقل' }[k]))),
        h('ul.missions', {}, ...ch.missions.map((m) => h('li', {}, h('button.mission-btn', { type: 'button', class: p.missionDone(m.id) ? 'done' : next?.mission.id === m.id ? 'next' : '', onclick: () => this.openMission(ch, m) }, p.missionDone(m.id) ? '✓ ' : next?.mission.id === m.id ? '◀ ' : '', m.title)))));
    };
    const parts = h('div.parts');
    for (const part of PARTS) {
      const chs = CHAPTERS.filter((c) => c.part === part.id);
      if (!chs.length) continue;
      parts.append(h('section.part', {}, h('h2.section', {}, part.title), h('p.small.part-note', {}, part.note), h('ol.chapters', { 'aria-label': part.title }, chs.map(chapterLi))));
    }
    const extras = h('section.extras', {},
      h('div.extra', {}, h('h2', {}, 'المختبر'), h('p', {}, 'كل الإعدادات، والتجربة المرجعية، وأحداث في أثناء الطيران، والمقارنة بين طيرتين، ومخططات بودي والأقطاب، والتصدير إلى CSV.'), h('a.btn', { href: '#lab' }, 'افتح المختبر')),
      h('div.extra', {}, h('h2', {}, 'الرحلة'), h('p', {}, 'طرق متجددة في وادي العاصفة: أوصِل خمس قوارير قبل أن تُطبِق العاصفة.'), h('a.btn', { href: '#expedition' }, 'خطِّط طريقًا')),
      h('div.extra', {}, h('h2', {}, 'الامتحان النهائي'), h('p', {}, 'رافعة لم ترها، وتجارب معدودة، وتصميم يُجمَّد ثم يُختبر في حالات لم ترها، ومتدرّب تصحّح فهمه.'), h('a.btn', { href: '#exam' }, 'ادخل الامتحان')),
      h('div.extra', {}, h('h2', {}, 'المرجع'), h('p', {}, 'مسرد المصطلحات بالعربية والإنجليزية، وتمهيد رياضي من المشتقة والتكامل إلى تحويل لابلاس والأعداد المركبة.'), h('a.btn', { href: '#glossary' }, 'المسرد'), ' ', h('a.btn', { href: '#primer' }, 'التمهيد الرياضي')));
    const screen = h('div.screen.map', {}, hero, parts, extras,
      h('footer.mapfoot', {}, h('button.btn.small', { type: 'button', onclick: () => { if (confirm('أتمحو كل تقدّمك في «ساعي الوادي» على هذا الجهاز؟')) { p.reset(); this.route(); } } }, 'امحُ التقدّم'),
        h('button.btn.small', { type: 'button', onclick: () => { const blob = p.export(); navigator.clipboard?.writeText(blob); this.toast('نُسخ حفظك إلى الحافظة'); } }, 'انسخ الحفظ')));
    this.main.append(screen);
    paintHero(screen.querySelector('.hero-art'), this.villagesLit());
  }

  help() {
    const d = h('dialog.help', { 'aria-label': 'المفاتيح' },
      h('h2', {}, 'المفاتيح'),
      h('table', {}, h('tbody', {},
        ...[['المسافة', 'أقلِع / توقّف / تابِع (إذا لم يكن التركيز على زر أو حقل)'], ['R', 'أعِد الطيرة بالظروف نفسها'], ['.', 'تقدّم عيّنةً واحدة'], ['↑ / W ، ↓ / S', 'دفع يدوي فوق التحويم أو دونه (اضغط مطوّلًا)'], ['← → على منزلق الكسب', 'غيِّر الكسب (مع Shift خطوة أدق)'], ['← → على الراسم', 'حرِّك المؤشر عيّنة (مع Shift عشرًا)'], ['مفتاح الإشارات', 'نقرة تُخفي الإشارة، ونقرتان (أو Shift+Enter) تعرضها وحدها'], ['تفرَّع من هنا', 'أوقِف الطيرة أو أتمّها، وحرّك المؤشر، وغيّر كسبًا واحدًا، ثم تفرَّع: يُعاد الماضي كما كان بالضبط']].map(([k, v]) => h('tr', {}, h('th', {}, h('kbd', {}, k)), h('td', {}, v))))),
      h('p.small', {}, 'باللمس: اضغط مطوّلًا على ▲ ▼ لتطير بيدك، واسحب على الراسم لتحرّك المؤشر، ولكل كسب زرّا − / + وخانة عدد تكتب فيها.'),
      h('form', { method: 'dialog' }, h('button.btn.primary', {}, 'أغلِق')));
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

window.addEventListener('DOMContentLoaded', () => { window.app = new App(document.getElementById('app')); announce('حُمِّلت «ساعي الوادي»'); });
