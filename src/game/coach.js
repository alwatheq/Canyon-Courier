// Coaching by the lantern keeper (صاحب القنديل): points at one moment in the log and asks one useful question.
// Every number in the text is computed from the flight. Hints come in stages, then a worked answer.
// When more than one explanation fits, the keeper proposes the experiment that separates them.

import * as M from '../sim/metrics.js';
import { fmt, sgn } from '../ui/dom.js';

export function coach(run, o = {}) {
  const { log, cfg } = run;
  const c = cfg.ctrl, p = cfg.params;
  const r1 = o.r1 ?? log.at(-1).r, r0 = o.r0 ?? cfg.init?.y ?? log[0].y;
  const band = o.band ?? 0.1;
  const out = [];
  const unitY = cfg.plant === 'thermal' ? '°C' : cfg.plant === 'process' ? '%' : 'm', unitU = cfg.plant === 'thermal' ? 'W' : cfg.plant === 'winch' ? 'N·m' : cfg.plant === 'process' ? '%' : 'N';
  const who = cfg.plant === 'drone' ? 'العوسق' : cfg.plant === 'winch' ? 'الصندوق' : cfg.plant === 'thermal' ? 'حرارة الصندوق' : 'المخرج';

  // 1. Saturation (and windup if I is active)
  const sats = M.satIntervals(log).filter(([a, b]) => b - a > 0.05);
  const satDur = sats.reduce((s, [a, b]) => s + b - a, 0);
  if (satDur > 0.2) {
    const [a, b] = sats.reduce((best, s) => (s[1] - s[0] > best[1] - best[0] ? s : best));
    const Ia = M.at(log, a).I, Ib = M.at(log, b).I;
    const reqMax = M.maxIn(log, 'uRaw', a, b).v;
    const iOn = c.useI !== false && (c.Ki > 0 || c.structure === 'cascade');
    out.push({
      id: 'saturation', t: a, t1: b, weight: 3 + satDur,
      text: iOn
        ? `بقي المشغّل عند حدّه ${fmt(satDur, 1)} s (أطول مدة من ${fmt(a, 2)} إلى ${fmt(b, 2)} s). ماذا جرى للتكامل $I$ في تلك المدة؟`
        : `بقي المشغّل عند حدّه ${fmt(satDur, 1)} s: طلب المتحكم إلى ${fmt(reqMax, 1)} ${unitU}، والمحرك لا يعطي فوق ${fmt(p.uMax, 1)} ${unitU}. ما أثر هذا الحد في سرعة تغيّر ${who}؟`,
      hints: iOn ? [
        `اعرض منحنى $I$ وحده في الراسم، وانظر بين ${fmt(a, 2)} و${fmt(b, 2)} s.`,
        `ارتفع $I$ من ${fmt(Ia, 2)} إلى ${fmt(Ib, 2)} ${unitU}، والأمر الزائد لا يصل إلى المحرك.`,
      ] : [`قارن «المطلوب» و«بعد الحد» في لوحة الدفع بين ${fmt(a, 2)} و${fmt(b, 2)} s.`, `زيادة الكسب ترفع الطلب ولا ترفع القوة الواصلة.`],
      solution: iOn
        ? `ظلّ التكامل يجمع خطأً لا يقدر المحرك على سدّه (زاد ${fmt(Ib - Ia, 2)} ${unitU}). وهذا المخزون لا يُفرَّغ إلا بخطأ معاكس الإشارة، فيتجاوز ${who} الهدف بعد أن يخرج المشغّل من حدّه. الكسوب نفسها مع التكامل المشروط أو الحساب الراجع توقف هذا النمو في أثناء التشبع.`
        : `في التشبع تنفتح الحلقة في حكم الواقع: يتحرك ${who} بأقصى ما تسمح به القوة. ولا يسرّعه رفع الكسب، وإنما تسرّعه قدرة أكبر (حدٌّ أعلى) أو حمل أخف أو هدف أيسر.`,
    });
  }

  // 2. Arch strike / ceiling
  if (o.ceiling) {
    const hit = log.find((q) => q.t >= (o.ceiling.t0 ?? 0) && q.t <= (o.ceiling.t1 ?? Infinity) && q.y > o.ceiling.y);
    if (hit) out.push({
      id: 'ceiling', t: hit.t, weight: 5,
      text: `اصطدم العوسق بالقوس عند ${fmt(hit.t, 2)} s وهو صاعد بسرعة ${sgn(hit.v, 2)} m/s. أيُّ حدٍّ كان يحاول إبطاءه في تلك اللحظة، وبأي قوة؟`,
      hints: [`حرّك المؤشر إلى ${fmt(hit.t, 2)} s واقرأ شريط $D$.`, `كان $D = ${fmt(hit.D, 2)}\,\mathrm{N}$ و$P = ${fmt(hit.P, 2)}\,\mathrm{N}$.`],
      solution: `قرب الهدف يصغر $P$، فلا يبطئ العوسق إلا حدّ الكبح $D = -K_d\,\hat v$ مع مقاومة الهواء. وبـ $K_d = ${fmt(c.Kd, 2)}$ لم يعطِ إلا ${sgn(hit.D, 2)} N. فإذا زدتَ $K_d$ بدأ الكبح أبكر، ويبطؤ الصعود ثمنًا لذلك.`,
    });
  }

  // 3. First peak / overshoot
  const os = M.overshoot(log, r0, r1);
  const cross = M.crossing(log, r1, { dir: r1 >= r0 ? 1 : -1 });
  if (os > 8 && cross && !out.some((x) => x.id === 'ceiling')) {
    const pk = M.peak(log);
    out.push({
      id: 'overshoot', t: cross.t, weight: 2 + os / 20,
      text: `بلغت القمة الأولى ${fmt(pk.y, 2)} ${unitY}، أي تجاوزت الهدف ${fmt(os, 0)} %. حين صارت الفجوة صفرًا أول مرة عند ${fmt(cross.t, 2)} s، كم كانت سرعة ${who}؟`,
      hints: [`حرّك المؤشر إلى ${fmt(cross.t, 2)} s وانظر إلى سهم السرعة.`, `كانت سرعته ${sgn(cross.v, 2)} m/s والفجوة صفر: فـ $P \approx 0$، والزخم ليس صفرًا.`],
      solution: `إذا صارت الفجوة صفرًا كفّ $P$ عن الدفع، غير أنّ ${who} يحمل زخمًا سرعته ${sgn(cross.v, 2)} m/s، وتأخر المحرك يُبقي الدفع مرتفعًا قليلًا. ولا يذهب بهذه السرعة قبل القمة إلا مقاومة الهواء وحد الكبح.`,
    });
  }

  // 4. Persistent offset
  const fe = M.finalError(log, Math.min(1.5, log.at(-1).t / 3));
  const tail = log.filter((q) => q.t > log.at(-1).t - 1.5);
  const still = tail.length > 2 && Math.max(...tail.map((q) => Math.abs(q.v))) < 0.05;
  if (Math.abs(fe) > band && still) {
    const s = log.at(-1);
    const satNow = s.sat;
    const biasHint = (cfg.sensor?.bias || 0) !== 0;
    out.push({
      id: 'offset', t: s.t - 1, weight: 4,
      text: `في آخر الطيرة استقر ${who} ${fe > 0 ? 'دون' : 'فوق'} الهدف بـ ${fmt(Math.abs(fe), 2)} ${unitY} لا يكاد يتحرك. والفجوة ثابتة، فما الذي يُبقيه هناك؟`,
      hints: [
        `اقرأ الأشرطة في النهاية: $P = ${fmt(s.P, 2)}$، $I = ${fmt(s.I, 2)}$، $D = ${fmt(s.D, 2)}$ ${unitU}.`,
        satNow ? `مقياس الدفع ملتصق بحدّه ${fmt(p.uMax, 1)} ${unitU}.` : c.Ki > 0 && c.useI !== false ? `ما زال $I$ يتغير ببطء: أمهِله أو زِد $K_i$.` : `والتكامل معطّل، فلا يقدّم القوة الزائدة إلا $P$، و$P$ لا يدفع إلا بفجوة.`,
      ],
      experiment: `للانخفاض أسباب عدّة: حملٌ لا يحمله التناسبي إلا بفجوة، أو مشغّل عند حدّه، أو حساس يقرأ أعلى من الحقيقة. وأصغر تجربة: انظر في مقياس الدفع (هل بلغ الحد؟) وقارن الارتفاع المقيس بالحقيقي (هل الحساس منحاز؟).`,
      solution: satNow ? `المشغّل عند حدّه، فلا يزيد القوةَ تغييرٌ في المتحكم. خفّف الحمل أو أنزِل الهدف.`
        : biasHint ? `يمسك المتحكم الارتفاعَ المقيس على الهدف، والحساس يقرأ أعلى بـ ${fmt(cfg.sensor.bias, 2)} m، فيستقر الارتفاع الحقيقي دونه بهذا القدر.`
        : `توازن التناسبي وحده: الدفع الزائد $P = K_p\,e$ يساوي الحمل غير المعادَل، فالفجوة $e = L/K_p = ${fmt(Math.abs(s.P), 2)}/${fmt(c.Kp, 2)} \approx ${fmt(Math.abs(fe), 2)}$ ${unitY}. والتكامل يقدّم هذه القوة والفجوة صفر.`,
    });
  }

  // 5. Sustained oscillation
  const osc = M.oscillation(log, r1, { t0: Math.min(1, log.at(-1).t / 4), minAmp: band / 2 });
  // A periodic disturbance forces a steady swing even in a stable loop: that is not instability.
  const forced = (cfg.disturbances || []).some((d) => d.type === 'sine' || d.type === 'sensorSine');
  if (forced && osc.sustained) out.push({
    id: 'forced', t: log.at(-1).t - osc.period, weight: 3,
    text: `يتأرجح ${who} كل ${fmt(osc.period, 2)} s لأن العاصفة تدفعه كل ${fmt(osc.period, 2)} s: هذه استجابة قسرية لحلقة مستقرة، لا عدم استقرار. وما ينفذ من الدفع يتعلّق بـ $|Y/L|$ عند هذا التردد.`,
    hints: ['قارن دور التأرجح بتردد الهبّة.', 'ابحث عن تردد الهبّة في مخطط بودي لاستجابة الحمل.'],
    solution: 'زيادة كسب الحلقة عند تردد الهبّة ($K_p$، $K_i$) تُصغِّر $|S|$ هناك فيصغر التأرجح، والثمن ضجيج أكثر وهامش أقل.',
  });
  else if (osc.sustained) out.push({
    id: 'oscillation', t: log.at(-1).t - osc.period, weight: 4.5,
    text: `ما زال يتأرجح في النهاية كل ${fmt(osc.period, 2)} s، والتأرجحات ${osc.growing ? 'تكبر' : 'لا تصغر'} (النسبة ${fmt(osc.ratio, 2)}). ما الذي يصل في الحلقة متأخرًا فلا يوقف كل تأرجح؟`,
    hints: [`قارن توقيت منحنى $P$ بالارتفاع الحقيقي قرب القمم الأخيرة.`, `تأخر المحرك والتأخر الميت وبطء أخذ العيّنات كلها تزيد تأخر الطور، والكسب العالي يجعل الحلقة تستجيب لمعلومة قديمة.`],
    solution: `كسب الحلقة عالٍ حتى صار كل تصحيح، مع تأخر المحرك${cfg.actuator?.delay ? ' وتأخر المرحِّل' : ''}${c.h > 0.03 ? ' وبطء أخذ العيّنات' : ''}، يصل موافقًا للتأرجح التالي. أنقِص $K_p$ أو زِد التخميد أو أزِل التأخر.`,
  });

  // 6. Noise chatter
  const roughU = M.roughness(log, 'u');
  const roughY = M.roughness(log, 'y');
  if ((cfg.sensor?.noise || 0) > 0 && roughU > 0.3) out.push({
    id: 'chatter', t: log[Math.floor(log.length * 0.6)].t, weight: 2 + roughU,
    text: `قفز أمر المحرك بين العيّنات نحو ${fmt(roughU, 2)} ${unitU} (جذر متوسط المربعات)، والارتفاع الحقيقي لم يتحرك إلا ${fmt(roughY * 1000, 2)} mm في العيّنة. أيُّ حدٍّ يحوّل رجفة الحساس إلى ارتجاج المحرك؟`,
    hints: [`قارن منحنى $D$ بمنحنى $P$ في لوحة الحدود.`, `يقسم $D$ تغيّرَ القياس على زمن قصير: رجفة صغيرة على $h$ صغير تساوي عددًا كبيرًا.`],
    solution: `لأن $D \propto \Delta y_m / h$ فهو يكبّر ضجيج القياس بنحو $K_d\,\sigma\sqrt{2}/(T_f + h)$. ويقلّله مرشّح أطول أو $K_d$ أصغر، والثمن كبح متأخر.`,
  });

  // 7. Derivative kick
  const steps = log.filter((q, i) => i > 0 && q.r !== log[i - 1].r);
  for (const st of steps) {
    const w = log.filter((q) => q.t >= st.t && q.t < st.t + 3 * c.h + 1e-9);
    const big = Math.max(...w.map((q) => Math.abs(q.D)));
    if (big > 5) { out.push({ id: 'kick', t: st.t, weight: 3, text: `عند ${fmt(st.t, 2)} s قفز الهدف فقفز $D$ إلى ${fmt(big, 1)} ${unitU} قبل أن يتحرك ${who}. لأي شيء استجاب $D$؟`, hints: ['أيعمل التفاضل على الخطأ أم على القياس؟', 'تغيّر الخطأ في الحال لمّا قفز الهدف، والارتفاع لم يتغير.'], solution: 'التفاضل على الخطأ يشتق قفزة الهدف نفسها، وهذه «ركلة التفاضل» (derivative kick). والتفاضل على القياس لا يرى قفزات الهدف، ولا يكبح إلا حركة حقيقية.' }); break; }
  }

  // 8. Too slow for a deadline
  if (o.deadline != null && o.holdOk === false && !out.some((x) => ['ceiling', 'oscillation', 'offset'].includes(x.id))) {
    const s = M.at(log, o.deadline);
    out.push({ id: 'slow', t: o.deadline, weight: 2.5,
      text: `عند انقضاء المهلة (${fmt(o.deadline, 1)} s) كان ${who} على ${fmt(Math.abs(s.r - s.y), 2)} ${unitY} من الهدف، وسرعته ${sgn(s.v, 2)} m/s. ما الذي أخّره؟`,
      hints: ['انظر كم كان $D$ في أثناء الصعود موازنةً بـ $P$.', 'الكبح القوي يعارض كل سرعة، حتى السرعة التي تحتاجها لتصل.'],
      solution: 'التخميد يُبطئ الاقتراب. فكبحٌ أقل (أو دفع أكثر مع كبح كافٍ) يُوصلك أسرع، والقوس هو الذي يحدّ كم تذهب في ذلك.' });
  }

  out.sort((a, b) => b.weight - a.weight);
  if (!out.length) out.push({ id: 'clean', t: log.at(-1).t, weight: 0, text: o.clean ?? 'طيرة نظيفة. أتقدر أن تتنبأ بأثر تغيير واحد قبل أن تجربه؟', hints: [], solution: '' });
  return { top: out[0], all: out };
}
