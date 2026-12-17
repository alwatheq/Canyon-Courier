// The curriculum, ordered after Åström & Hägglund, "PID Controllers: Theory, Design, and Tuning"
// (2nd ed.), preceded by a foundations part for a learner who knows only derivatives and integrals.
// Hands-on PID comes before process modelling so the learner flies before fitting models.

import { CH01_04 } from './ch01-04.js';
import { CH05_08 } from './ch05-08.js';
import { CASEBOOK } from './casebook.js';
import { CH09_12 } from './ch09-12.js';
import { EXTRA } from './extra.js';

export const PARTS = [
  { id: 'base', title: 'الباب الأول: الأساس', note: 'من المشتقة والتكامل إلى أول حلقة مغلقة: الحركة معادلةً تفاضلية، والثابت الزمني، والخطأ، والتغذية الراجعة.' },
  { id: 'pid', title: 'الباب الثاني: المتحكم PID', note: 'على الفصل الثالث من الكتاب: التناسبي والتفاضلي والتكاملي، وصيغ المتحكم، وتراكم التكامل، والضجيج، والتنفيذ الرقمي.' },
  { id: 'models', title: 'الباب الثالث: نمذجة العمليات', note: 'على الفصل الثاني: استجابة الخطوة، وطريقة المساحات، ودالة التحويل والأقطاب، والكسب الحرج، والمرحِّل.' },
  { id: 'design', title: 'الباب الرابع: التصميم والضبط', note: 'على الفصلين الرابع والخامس: المواصفات والحساسية القصوى، وطريقة زيغلر ونيكولز، وضبط لامدا، ووضع الأقطاب، وطريقة كابا-تاو.' },
  { id: 'auto', title: 'الباب الخامس: الضبط الآلي والتشخيص', note: 'على الفصل السادس: الضبط الآلي بالمرحِّل، وتشخيص الحلقة من بياناتها.' },
  { id: 'paradigms', title: 'الباب السادس: أنماط التحكم', note: 'على الفصل السابع: التغذية الأمامية، والتحكم المتتالي، وجدولة الكسب، والانتقاء والتجاوز، وتقسيم المدى، والحلقات المترابطة.' },
];

const byId = Object.fromEntries([...CH01_04, ...CH05_08, CASEBOOK, ...CH09_12, ...EXTRA].map((c) => [c.id, c]));

// [chapter id, part id] in curriculum order. Chapters not yet written are skipped.
const ORDER = [
  ['f1', 'base'], ['ch1', 'base'],
  ['ch2', 'pid'], ['ch3', 'pid'], ['ch4', 'pid'], ['forms', 'pid'], ['ch5', 'pid'], ['ch6', 'pid'], ['ch7', 'pid'],
  ['ch9', 'models'], ['areas', 'models'], ['ch10', 'models'], ['relay', 'models'],
  ['ch11', 'design'], ['zn', 'design'], ['lambda', 'design'], ['kappa', 'design'],
  ['autotune', 'auto'], ['casebook', 'auto'],
  ['ch8', 'paradigms'], ['ch12', 'paradigms'], ['override', 'paradigms'], ['rga', 'paradigms'],
];

export const CHAPTERS = ORDER.filter(([id]) => byId[id]).map(([id, part], i) => {
  const ch = byId[id];
  ch.part = part; ch.num = i + 1;
  ch.partLabel = PARTS.find((p) => p.id === part).title.split(':')[0];
  return ch;
});

export function allMissions() {
  const out = [];
  for (const ch of CHAPTERS) for (const m of ch.missions) out.push({ chapter: ch, mission: m });
  return out;
}
export function findMission(id) { return allMissions().find((x) => x.mission.id === id) || null; }
