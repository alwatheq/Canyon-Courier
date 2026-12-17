// The curriculum, ordered after Åström & Hägglund, "PID Controllers: Theory, Design, and Tuning"
// (2nd ed.), preceded by a foundations part for a learner who knows only derivatives and integrals.
// Hands-on PID comes before process modelling so the learner flies before fitting models.

import { L } from '../../i18n.js';
import { CH01_04 } from './ch01-04.js';
import { CH05_08 } from './ch05-08.js';
import { CASEBOOK } from './casebook.js';
import { CH09_12 } from './ch09-12.js';
import { EXTRA } from './extra.js';
import { WORKSHOP } from './workshop.js';

export const PARTS = [
  { id: 'workshop', title: L('الورشة: ابنِ المتحكم بيدك', 'The Workshop: build the controller yourself'), note: L('قطعٌ قليلة وحالات اختبار: تبني P ثم D ثم I قبل أن تُسمّى.', 'A few blocks and test cases: you build P, then D, then I, before they get their names.') },
  { id: 'base', title: L('الباب الأول: الأساس', 'Part I: Foundations'), note: L('من المشتقة والتكامل إلى أول حلقة مغلقة: الحركة معادلةً تفاضلية، والثابت الزمني، والخطأ، والتغذية الراجعة.', 'From the derivative and the integral to the first closed loop: motion as a differential equation, the time constant, the error, and feedback.') },
  { id: 'pid', title: L('الباب الثاني: المتحكم PID', 'Part II: The PID controller'), note: L('على الفصل الثالث من الكتاب: التناسبي والتفاضلي والتكاملي، وصيغ المتحكم، وتراكم التكامل، والضجيج، والتنفيذ الرقمي.', 'After chapter 3 of the book: proportional, derivative and integral action, controller forms, integrator windup, noise, and digital implementation.') },
  { id: 'models', title: L('الباب الثالث: نمذجة العمليات', 'Part III: Process modelling'), note: L('على الفصل الثاني: استجابة الخطوة، وطريقة المساحات، ودالة التحويل والأقطاب، والكسب الحرج، والمرحِّل.', 'After chapter 2: the step response, the method of areas, the transfer function and poles, the ultimate gain, and the relay.') },
  { id: 'design', title: L('الباب الرابع: التصميم والضبط', 'Part IV: Design and tuning'), note: L('على الفصلين الرابع والخامس: المواصفات والحساسية القصوى، وطريقة زيغلر ونيكولز، وضبط لامدا، ووضع الأقطاب، وطريقة كابا-تاو.', 'After chapters 4 and 5: specifications and maximum sensitivity, the Ziegler–Nichols method, lambda tuning, pole placement, and the kappa-tau method.') },
  { id: 'auto', title: L('الباب الخامس: الضبط الآلي والتشخيص', 'Part V: Automatic tuning and diagnosis'), note: L('على الفصل السادس: الضبط الآلي بالمرحِّل، وتشخيص الحلقة من بياناتها.', 'After chapter 6: relay auto-tuning, and diagnosing a loop from its data.') },
  { id: 'paradigms', title: L('الباب السادس: أنماط التحكم', 'Part VI: Control paradigms'), note: L('على الفصل السابع: التغذية الأمامية، والتحكم المتتالي، وجدولة الكسب، والانتقاء والتجاوز، وتقسيم المدى، والحلقات المترابطة.', 'After chapter 7: feedforward, cascade control, gain scheduling, selector and override control, split range, and interacting loops.') },
];

const byId = Object.fromEntries([...WORKSHOP, ...CH01_04, ...CH05_08, CASEBOOK, ...CH09_12, ...EXTRA].map((c) => [c.id, c]));

// [chapter id, part id] in curriculum order. Chapters not yet written are skipped.
const ORDER = [
  ['w1', 'workshop'], ['w2', 'workshop'], ['w3', 'workshop'], ['w4', 'workshop'],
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
