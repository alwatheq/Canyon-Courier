// Coaching by the lantern keeper (صاحب القنديل): points at one moment in the log and asks one useful question.
// Every number in the text is computed from the flight. Hints come in stages, then a worked answer.
// When more than one explanation fits, the keeper proposes the experiment that separates them.

import * as M from '../sim/metrics.js';
import { fmt, sgn } from '../ui/dom.js';
import { L } from '../i18n.js';

export function coach(run, o = {}) {
  const { log, cfg } = run;
  const c = cfg.ctrl, p = cfg.params;
  const r1 = o.r1 ?? log.at(-1).r, r0 = o.r0 ?? cfg.init?.y ?? log[0].y;
  const band = o.band ?? 0.1;
  const out = [];
  const unitY = cfg.plant === 'thermal' ? '°C' : cfg.plant === 'process' ? '%' : 'm', unitU = cfg.plant === 'thermal' ? 'W' : cfg.plant === 'winch' ? 'N·m' : cfg.plant === 'process' ? '%' : 'N';
  const who = cfg.plant === 'drone' ? L('العوسق', 'Kestrel') : cfg.plant === 'winch' ? L('الصندوق', 'the crate') : cfg.plant === 'thermal' ? L('حرارة الصندوق', 'the case temperature') : L('المخرج', 'the output');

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
        ? L(`بقي المشغّل عند حدّه ${fmt(satDur, 1)} s (أطول مدة من ${fmt(a, 2)} إلى ${fmt(b, 2)} s). ماذا جرى للتكامل $I$ في تلك المدة؟`, `The actuator stayed at its limit for ${fmt(satDur, 1)} s (longest stretch from ${fmt(a, 2)} to ${fmt(b, 2)} s). What happened to the integral $I$ during that time?`)
        : L(`بقي المشغّل عند حدّه ${fmt(satDur, 1)} s: طلب المتحكم إلى ${fmt(reqMax, 1)} ${unitU}، والمحرك لا يعطي فوق ${fmt(p.uMax, 1)} ${unitU}. ما أثر هذا الحد في سرعة تغيّر ${who}؟`, `The actuator stayed at its limit for ${fmt(satDur, 1)} s: the controller asked for up to ${fmt(reqMax, 1)} ${unitU}, but the motor gives no more than ${fmt(p.uMax, 1)} ${unitU}. What does this limit do to how fast ${who} can change?`),
      hints: iOn ? [
        L(`اعرض منحنى $I$ وحده في الراسم، وانظر بين ${fmt(a, 2)} و${fmt(b, 2)} s.`, `Show the $I$ trace alone in the scope and look between ${fmt(a, 2)} and ${fmt(b, 2)} s.`),
        L(`ارتفع $I$ من ${fmt(Ia, 2)} إلى ${fmt(Ib, 2)} ${unitU}، والأمر الزائد لا يصل إلى المحرك.`, `$I$ rose from ${fmt(Ia, 2)} to ${fmt(Ib, 2)} ${unitU}, and the extra command does not reach the motor.`),
      ] : [L(`قارن «المطلوب» و«بعد الحد» في لوحة الدفع بين ${fmt(a, 2)} و${fmt(b, 2)} s.`, `Compare “requested” and “after the limit” in the thrust panel between ${fmt(a, 2)} and ${fmt(b, 2)} s.`), L(`زيادة الكسب ترفع الطلب ولا ترفع القوة الواصلة.`, `More gain raises the request, not the delivered force.`)],
      solution: iOn
        ? L(`ظلّ التكامل يجمع خطأً لا يقدر المحرك على سدّه (زاد ${fmt(Ib - Ia, 2)} ${unitU}). وهذا المخزون لا يُفرَّغ إلا بخطأ معاكس الإشارة، فيتجاوز ${who} الهدف بعد أن يخرج المشغّل من حدّه. الكسوب نفسها مع التكامل المشروط أو الحساب الراجع توقف هذا النمو في أثناء التشبع.`, `The integral kept adding up an error the motor could not close (it rose by ${fmt(Ib - Ia, 2)} ${unitU}). This store is emptied only by an error of the opposite sign, so ${who} overshoots the target after the actuator leaves its limit. The same gains with conditional integration or back-calculation stop this growth during saturation.`)
        : L(`في التشبع تنفتح الحلقة في حكم الواقع: يتحرك ${who} بأقصى ما تسمح به القوة. ولا يسرّعه رفع الكسب، وإنما تسرّعه قدرة أكبر (حدٌّ أعلى) أو حمل أخف أو هدف أيسر.`, `In saturation the loop is effectively open: ${who} moves as fast as the maximum force allows. Raising the gain does not speed it up; only more authority (a higher limit), a lighter load or an easier target does.`),
    });
  }

  // 2. Arch strike / ceiling
  if (o.ceiling) {
    const hit = log.find((q) => q.t >= (o.ceiling.t0 ?? 0) && q.t <= (o.ceiling.t1 ?? Infinity) && q.y > o.ceiling.y);
    if (hit) out.push({
      id: 'ceiling', t: hit.t, weight: 5,
      text: L(`اصطدم العوسق بالقوس عند ${fmt(hit.t, 2)} s وهو صاعد بسرعة ${sgn(hit.v, 2)} m/s. أيُّ حدٍّ كان يحاول إبطاءه في تلك اللحظة، وبأي قوة؟`, `Kestrel struck the arch at ${fmt(hit.t, 2)} s, still climbing at ${sgn(hit.v, 2)} m/s. Which term was trying to slow it at that moment, and how hard?`),
      hints: [L(`حرّك المؤشر إلى ${fmt(hit.t, 2)} s واقرأ شريط $D$.`, `Move the cursor to ${fmt(hit.t, 2)} s and read the $D$ bar.`), L(`كان $D = ${fmt(hit.D, 2)}\\,\\mathrm{N}$ و$P = ${fmt(hit.P, 2)}\\,\\mathrm{N}$.`, `$D$ was $${fmt(hit.D, 2)}\\,\\mathrm{N}$ and $P$ was $${fmt(hit.P, 2)}\\,\\mathrm{N}$.`)],
      solution: L(`قرب الهدف يصغر $P$، فلا يبطئ العوسق إلا حدّ الكبح $D = -K_d\\,\\hat v$ مع مقاومة الهواء. وبـ $K_d = ${fmt(c.Kd, 2)}$ لم يعطِ إلا ${sgn(hit.D, 2)} N. فإذا زدتَ $K_d$ بدأ الكبح أبكر، ويبطؤ الصعود ثمنًا لذلك.`, `Near the target $P$ is small, so only the braking term $D = -K_d\\,\\hat v$, together with air drag, slows Kestrel down. With $K_d = ${fmt(c.Kd, 2)}$ it gave only ${sgn(hit.D, 2)} N. More $K_d$ brakes earlier, and the climb is slower as the price.`),
    });
  }

  // 3. First peak / overshoot
  const os = M.overshoot(log, r0, r1);
  const cross = M.crossing(log, r1, { dir: r1 >= r0 ? 1 : -1 });
  if (os > 8 && cross && !out.some((x) => x.id === 'ceiling')) {
    const pk = M.peak(log);
    out.push({
      id: 'overshoot', t: cross.t, weight: 2 + os / 20,
      text: L(`بلغت القمة الأولى ${fmt(pk.y, 2)} ${unitY}، أي تجاوزت الهدف ${fmt(os, 0)} %. حين صارت الفجوة صفرًا أول مرة عند ${fmt(cross.t, 2)} s، كم كانت سرعة ${who}؟`, `The first peak reached ${fmt(pk.y, 2)} ${unitY}, that is ${fmt(os, 0)} % past the target. When the gap first reached zero at ${fmt(cross.t, 2)} s, how fast was ${who} moving?`),
      hints: [L(`حرّك المؤشر إلى ${fmt(cross.t, 2)} s وانظر إلى سهم السرعة.`, `Move the cursor to ${fmt(cross.t, 2)} s and look at the speed arrow.`), L(`كانت سرعته ${sgn(cross.v, 2)} m/s والفجوة صفر: فـ $P \\approx 0$، والزخم ليس صفرًا.`, `It was moving at ${sgn(cross.v, 2)} m/s with zero gap: so $P \\approx 0$, but the momentum is not zero.`)],
      solution: L(`إذا صارت الفجوة صفرًا كفّ $P$ عن الدفع، غير أنّ ${who} يحمل زخمًا سرعته ${sgn(cross.v, 2)} m/s، وتأخر المحرك يُبقي الدفع مرتفعًا قليلًا. ولا يذهب بهذه السرعة قبل القمة إلا مقاومة الهواء وحد الكبح.`, `At zero gap $P$ stops pushing, but ${who} carries momentum at ${sgn(cross.v, 2)} m/s, and the motor lag keeps the thrust a little high. Only air drag and the braking term can remove that speed before the peak.`),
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
      text: L(`في آخر الطيرة استقر ${who} ${fe > 0 ? 'دون' : 'فوق'} الهدف بـ ${fmt(Math.abs(fe), 2)} ${unitY} لا يكاد يتحرك. والفجوة ثابتة، فما الذي يُبقيه هناك؟`, `At the end of the flight ${who} settled ${fmt(Math.abs(fe), 2)} ${unitY} ${fe > 0 ? 'below' : 'above'} the target, barely moving. The gap is steady, so what is holding it there?`),
      hints: [
        L(`اقرأ الأشرطة في النهاية: $P = ${fmt(s.P, 2)}$، $I = ${fmt(s.I, 2)}$، $D = ${fmt(s.D, 2)}$ ${unitU}.`, `Read the bars at the end: $P = ${fmt(s.P, 2)}$, $I = ${fmt(s.I, 2)}$, $D = ${fmt(s.D, 2)}$ ${unitU}.`),
        satNow ? L(`مقياس الدفع ملتصق بحدّه ${fmt(p.uMax, 1)} ${unitU}.`, `The thrust gauge is pinned at its limit, ${fmt(p.uMax, 1)} ${unitU}.`) : c.Ki > 0 && c.useI !== false ? L(`ما زال $I$ يتغير ببطء: أمهِله أو زِد $K_i$.`, `$I$ is still changing slowly: give it time or raise $K_i$.`) : L(`والتكامل معطّل، فلا يقدّم القوة الزائدة إلا $P$، و$P$ لا يدفع إلا بفجوة.`, `The integral is off, so only $P$ can supply the extra force, and $P$ pushes only when there is a gap.`),
      ],
      experiment: L(`للانخفاض أسباب عدّة: حملٌ لا يحمله التناسبي إلا بفجوة، أو مشغّل عند حدّه، أو حساس يقرأ أعلى من الحقيقة. وأصغر تجربة: انظر في مقياس الدفع (هل بلغ الحد؟) وقارن الارتفاع المقيس بالحقيقي (هل الحساس منحاز؟).`, `Several causes fit “too low”: a load that proportional action carries only with a gap, an actuator at its limit, or a sensor that reads high. The smallest test: look at the thrust gauge (at the limit?) and compare the measured height with the true one (is the sensor biased?).`),
      solution: satNow ? L(`المشغّل عند حدّه، فلا يزيد القوةَ تغييرٌ في المتحكم. خفّف الحمل أو أنزِل الهدف.`, `The actuator is at its limit, so no controller change can add force. Lighten the load or lower the target.`)
        : biasHint ? L(`يمسك المتحكم الارتفاعَ المقيس على الهدف، والحساس يقرأ أعلى بـ ${fmt(cfg.sensor.bias, 2)} m، فيستقر الارتفاع الحقيقي دونه بهذا القدر.`, `The controller holds the measured height on the target, and the sensor reads ${fmt(cfg.sensor.bias, 2)} m high, so the true height settles that far below.`)
        : L(`توازن التناسبي وحده: الدفع الزائد $P = K_p\\,e$ يساوي الحمل غير المعادَل، فالفجوة $e = L/K_p = ${fmt(Math.abs(s.P), 2)}/${fmt(c.Kp, 2)} \\approx ${fmt(Math.abs(fe), 2)}$ ${unitY}. والتكامل يقدّم هذه القوة والفجوة صفر.`, `Proportional-only balance: the extra push $P = K_p\\,e$ equals the unbalanced load, so the gap is $e = L/K_p = ${fmt(Math.abs(s.P), 2)}/${fmt(c.Kp, 2)} \\approx ${fmt(Math.abs(fe), 2)}$ ${unitY}. Integral action supplies this force with zero gap.`),
    });
  }

  // 5. Sustained oscillation
  const osc = M.oscillation(log, r1, { t0: Math.min(1, log.at(-1).t / 4), minAmp: band / 2 });
  // A periodic disturbance forces a steady swing even in a stable loop: that is not instability.
  const forced = (cfg.disturbances || []).some((d) => d.type === 'sine' || d.type === 'sensorSine');
  if (forced && osc.sustained) out.push({
    id: 'forced', t: log.at(-1).t - osc.period, weight: 3,
    text: L(`يتأرجح ${who} كل ${fmt(osc.period, 2)} s لأن العاصفة تدفعه كل ${fmt(osc.period, 2)} s: هذه استجابة قسرية لحلقة مستقرة، لا عدم استقرار. وما ينفذ من الدفع يتعلّق بـ $|Y/L|$ عند هذا التردد.`, `The storm pushes every ${fmt(osc.period, 2)} s, so ${who} swings every ${fmt(osc.period, 2)} s: this is the forced response of a stable loop, not instability. How much of the push gets through depends on $|Y/L|$ at this frequency.`),
    hints: [L('قارن دور التأرجح بتردد الهبّة.', 'Compare the swing period with the gust frequency.'), L('ابحث عن تردد الهبّة في مخطط بودي لاستجابة الحمل.', 'Find the gust frequency on the Bode plot of the load response.')],
    solution: L('زيادة كسب الحلقة عند تردد الهبّة ($K_p$، $K_i$) تُصغِّر $|S|$ هناك فيصغر التأرجح، والثمن ضجيج أكثر وهامش أقل.', 'More loop gain at the gust frequency ($K_p$, $K_i$) shrinks $|S|$ there, and the swing shrinks with it; the price is more noise and less margin.'),
  });
  else if (osc.sustained) out.push({
    id: 'oscillation', t: log.at(-1).t - osc.period, weight: 4.5,
    text: L(`ما زال يتأرجح في النهاية كل ${fmt(osc.period, 2)} s، والتأرجحات ${osc.growing ? 'تكبر' : 'لا تصغر'} (النسبة ${fmt(osc.ratio, 2)}). ما الذي يصل في الحلقة متأخرًا فلا يوقف كل تأرجح؟`, `At the end it is still swinging every ${fmt(osc.period, 2)} s, and the swings are ${osc.growing ? 'growing' : 'not shrinking'} (ratio ${fmt(osc.ratio, 2)}). What in the loop arrives too late to stop each swing?`),
    hints: [L(`قارن توقيت منحنى $P$ بالارتفاع الحقيقي قرب القمم الأخيرة.`, `Compare the timing of the $P$ trace with the true height near the last peaks.`), L(`تأخر المحرك والتأخر الميت وبطء أخذ العيّنات كلها تزيد تأخر الطور، والكسب العالي يجعل الحلقة تستجيب لمعلومة قديمة.`, `Motor lag, dead time and slow sampling all add phase lag, and high gain makes the loop respond to stale information.`)],
    solution: L(`كسب الحلقة عالٍ حتى صار كل تصحيح، مع تأخر المحرك${cfg.actuator?.delay ? ' وتأخر المرحِّل' : ''}${c.h > 0.03 ? ' وبطء أخذ العيّنات' : ''}، يصل موافقًا للتأرجح التالي. أنقِص $K_p$ أو زِد التخميد أو أزِل التأخر.`, `The loop gain is so high that, with the motor lag${cfg.actuator?.delay ? ', the relay delay' : ''}${c.h > 0.03 ? ' and the slow sampling' : ''}, each correction arrives in step with the next swing. Lower $K_p$, add damping, or remove lag.`),
  });

  // 6. Noise chatter
  const roughU = M.roughness(log, 'u');
  const roughY = M.roughness(log, 'y');
  if ((cfg.sensor?.noise || 0) > 0 && roughU > 0.3) out.push({
    id: 'chatter', t: log[Math.floor(log.length * 0.6)].t, weight: 2 + roughU,
    text: L(`قفز أمر المحرك بين العيّنات نحو ${fmt(roughU, 2)} ${unitU} (جذر متوسط المربعات)، والارتفاع الحقيقي لم يتحرك إلا ${fmt(roughY * 1000, 2)} mm في العيّنة. أيُّ حدٍّ يحوّل رجفة الحساس إلى ارتجاج المحرك؟`, `Between samples the motor command jumped by about ${fmt(roughU, 2)} ${unitU} (root mean square), while the true height moved only ${fmt(roughY * 1000, 2)} mm per sample. Which term turns sensor jitter into motor chatter?`),
    hints: [L(`قارن منحنى $D$ بمنحنى $P$ في لوحة الحدود.`, `Compare the $D$ trace with the $P$ trace in the terms panel.`), L(`يقسم $D$ تغيّرَ القياس على زمن قصير: رجفة صغيرة على $h$ صغير تساوي عددًا كبيرًا.`, `$D$ divides the change in the measurement by a short time: a small jitter over a small $h$ is a big number.`)],
    solution: L(`لأن $D \\propto \\Delta y_m / h$ فهو يكبّر ضجيج القياس بنحو $K_d\\,\\sigma\\sqrt{2}/(T_f + h)$. ويقلّله مرشّح أطول أو $K_d$ أصغر، والثمن كبح متأخر.`, `Because $D \\propto \\Delta y_m / h$, it amplifies measurement noise by about $K_d\\,\\sigma\\sqrt{2}/(T_f + h)$. A longer filter or a smaller $K_d$ reduces it, at the price of later braking.`),
  });

  // 7. Derivative kick
  const steps = log.filter((q, i) => i > 0 && q.r !== log[i - 1].r);
  for (const st of steps) {
    const w = log.filter((q) => q.t >= st.t && q.t < st.t + 3 * c.h + 1e-9);
    const big = Math.max(...w.map((q) => Math.abs(q.D)));
    if (big > 5) { out.push({ id: 'kick', t: st.t, weight: 3, text: L(`عند ${fmt(st.t, 2)} s قفز الهدف فقفز $D$ إلى ${fmt(big, 1)} ${unitU} قبل أن يتحرك ${who}. لأي شيء استجاب $D$؟`, `At ${fmt(st.t, 2)} s the target jumped, and $D$ jumped to ${fmt(big, 1)} ${unitU} before ${who} had moved. What did $D$ react to?`), hints: [L('أيعمل التفاضل على الخطأ أم على القياس؟', 'Does the derivative act on the error or on the measurement?'), L('تغيّر الخطأ في الحال لمّا قفز الهدف، والارتفاع لم يتغير.', 'The error changed at once when the target jumped; the height did not.')], solution: L('التفاضل على الخطأ يشتق قفزة الهدف نفسها، وهذه «ركلة التفاضل» (derivative kick). والتفاضل على القياس لا يرى قفزات الهدف، ولا يكبح إلا حركة حقيقية.', 'Derivative on the error differentiates the target step itself: this is the “derivative kick”. Derivative on the measurement does not see target steps and brakes only real motion.') }); break; }
  }

  // 8. Too slow for a deadline
  if (o.deadline != null && o.holdOk === false && !out.some((x) => ['ceiling', 'oscillation', 'offset'].includes(x.id))) {
    const s = M.at(log, o.deadline);
    out.push({ id: 'slow', t: o.deadline, weight: 2.5,
      text: L(`عند انقضاء المهلة (${fmt(o.deadline, 1)} s) كان ${who} على ${fmt(Math.abs(s.r - s.y), 2)} ${unitY} من الهدف، وسرعته ${sgn(s.v, 2)} m/s. ما الذي أخّره؟`, `At the deadline (${fmt(o.deadline, 1)} s) ${who} was ${fmt(Math.abs(s.r - s.y), 2)} ${unitY} from the target, moving at ${sgn(s.v, 2)} m/s. What made it late?`),
      hints: [L('انظر كم كان $D$ في أثناء الصعود موازنةً بـ $P$.', 'Look at how big $D$ was during the climb compared with $P$.'), L('الكبح القوي يعارض كل سرعة، حتى السرعة التي تحتاجها لتصل.', 'A strong brake opposes every speed, even the speed you need to get there.')],
      solution: L('التخميد يُبطئ الاقتراب. فكبحٌ أقل (أو دفع أكثر مع كبح كافٍ) يُوصلك أسرع، والقوس هو الذي يحدّ كم تذهب في ذلك.', 'Damping slows the approach. Less brake (or more push with enough brake) gets you there sooner; the arch limits how far you can go.') });
  }

  out.sort((a, b) => b.weight - a.weight);
  if (!out.length) out.push({ id: 'clean', t: log.at(-1).t, weight: 0, text: o.clean ?? L('طيرة نظيفة. أتقدر أن تتنبأ بأثر تغيير واحد قبل أن تجربه؟', 'A clean flight. Can you predict the effect of one change before you try it?'), hints: [], solution: '' });
  return { top: out[0], all: out };
}
