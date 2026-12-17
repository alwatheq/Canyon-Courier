// «بالأرقام»: the controller update worked through at the selected sample, using the logged values
// and the configuration that actually ran. Each line has an Arabic gloss (`text`, rich: $…$ is TeX)
// and the bare equation (`tex`) so tests can check the arithmetic.

import { PLANTS } from '../sim/plants.js';
import { L } from '../i18n.js';

// Number for TeX: plain minus, wrapped in parentheses when negative so products read correctly.
const n = (v, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? '\\text{—}' : (Math.abs(v) < 1e-9 ? '0' : v.toFixed(d)));
const p = (v, d = 3) => { const s = n(v, d); return s.startsWith('-') ? `(${s})` : s; };
const U = (u) => (u ? `\\,\\mathrm{${u.replace(/·/g, '\\cdot ').replace(/%/g, '\\%')}}` : '');

const line = (k, gloss, tex) => ({ k, tex, text: gloss ? `${gloss} $${tex}$` : `$${tex}$` });

export function workedSample(cfg, log, i, events = []) {
  const s = log[i]; if (!s) return [];
  const prev = log[i - 1] ?? null;
  // The configuration in force at sample i (in-flight switches change it).
  const c = effectiveCtrl(cfg, i, events);
  const P = PLANTS[cfg.plant], uy = U(P.y.unit), uu = U(P.u.unit);
  const out = [];
  const h = c.h;
  out.push(line('head', L(`العيّنة رقم ${s.k}، دور المتحكم:`, `Sample number ${s.k}, controller period:`), `t = ${n(s.t, 2)}\\,\\mathrm{s},\\quad h = ${n(h, 3)}\\,\\mathrm{s}`));
  if (c.mode === 'manual') {
    out.push(line('u', L('يدوي: الأمر = دفع التحويم + ما تضيفه بيدك', 'Manual: command = hover thrust + what you add by hand'), `u = ${n(s.hover, 2)} + ${p(s.uRaw - s.hover - (s.ff || 0), 2)} = ${n(s.uRaw, 2)}${uu}`));
    out.push(line('u', L('القوة الواصلة (المحرك يتأخر عن الأمر):', 'Delivered force (the motor lags the command):'), `F = ${n(s.F, 2)}${uu}`));
    return out;
  }
  if (c.mode === 'relay') {
    out.push(line('e', L('الخطأ = المرجع − القياس:', 'Error = setpoint − measurement:'), `e = r - y_m = ${n(s.rEff)} - ${p(s.ym)} = ${n(s.e)}${uy}`));
    const hy = c.relayHyst || 0;
    out.push(line('u', hy ? L(`المرحِّل: يقلب حالته إذا خرج الخطأ عن ±${n(hy, 3)}، ويبقى على حاله داخل النطاق.`, `Relay: it flips when the error leaves ±${n(hy, 3)} and stays as it is inside the band.`) : L('المرحِّل: تشغيل إذا كان الخطأ موجبًا، وإطفاء إذا كان سالبًا.', 'Relay: on when the error is positive, off when it is negative.'), `u = ${s.relay > 0 ? 'u_{\\text{on}}' : 'u_{\\text{off}}'} = ${n(s.uRaw, 2)}${uu}`));
    return out;
  }
  out.push(line('e', L('الخطأ = المرجع − القياس:', 'Error = setpoint − measurement:'), `e = r - y_m = ${n(s.rEff)} - ${p(s.ym)} = ${n(s.e)}${uy}`));
  if (c.structure === 'cascade') {
    out.push(line('P', L('الحلقة الخارجية تطلب سرعة:', 'The outer loop requests a speed:'), `v_{ref} = \\operatorname{sat}_{\\pm ${n(c.vMax, 1)}}\\big(K_{po}\\, e\\big) = \\operatorname{sat}(${n(c.KpO, 2)} \\times ${p(s.e)}) = ${n(s.vRef)}\\,\\mathrm{m/s}`));
    out.push(line('P', L('الحلقة الداخلية:', 'The inner loop:'), `P = K_{pv}(v_{ref} - \\hat v) = ${n(c.KpV, 2)} \\times (${n(s.vRef)} - ${p(s.vhat)}) = ${n(s.P)}${uu}`));
    out.push(line('I', L('تكامل الحلقة الداخلية المخزون:', 'Stored inner-loop integral:'), `I = ${n(s.I)}${uu}`));
  } else {
    if ((c.bw ?? 1) !== 1) out.push(line('P', L('الحد التناسبي بوزن المرجع:', 'Proportional term with setpoint weight:'), `P = K_p(b\\,r - y_m) = ${n(c.Kp, 2)} \\times (${n(c.bw, 2)} \\times ${p(s.rEff)} - ${p(s.ym)}) = ${n(s.P)}${uu}`));
    else out.push(line('P', c.useP === false ? L('الحد التناسبي معطّل:', 'Proportional term switched off:') : L('الحد التناسبي:', 'Proportional term:'), `P = K_p\\, e = ${n(c.Kp, 2)} \\times ${p(s.e)} = ${n(s.P)}${uu}`));
    if (c.useD !== false && c.Kd) {
      if (prev) {
        if (c.dSource === 'error') out.push(line('D', L('التفاضل على الخطأ بعد الترشيح:', 'Derivative on the filtered error:'), `D = K_d\\, \\hat{\\dot e} = ${n(s.D)}${uu}`));
        else {
          out.push(line('D', L('السرعة المقدَّرة من فرق قياسين متتاليين مع مرشّح:', 'Speed estimated from the difference of two successive measurements, with a filter:'), `\\hat v[k] = \\frac{T_f\\,\\hat v[k-1] + y_m[k] - y_m[k-1]}{T_f + h} = \\frac{${n(c.Tf, 3)} \\times ${p(prev.vhat)} + ${n(s.ym)} - ${p(prev.ym)}}{${n(c.Tf, 3)} + ${n(h, 3)}} = ${n(s.vhat)}\\,\\mathrm{m/s}`));
          out.push(line('D', L('الحد التفاضلي يكبح السرعة:', 'The derivative term brakes the speed:'), `D = -K_d\\, \\hat v = -${n(c.Kd, 2)} \\times ${p(s.vhat)} = ${n(s.D)}${uu}`));
        }
      } else out.push(line('D', L('في العيّنة الأولى لا قياس قبلها، فيبدأ التفاضل صفرًا:', 'At the first sample there is no earlier measurement, so the derivative starts at zero:'), 'D = 0'));
    } else out.push(line('D', c.useD === false ? L('التفاضل معطّل:', 'Derivative switched off:') : L('الكسب التفاضلي صفر:', 'The derivative gain is zero:'), `D = 0 \\quad (K_d = ${n(c.Kd || 0, 2)})`));
    out.push(line('I', c.useI === false ? L('التكامل معطّل:', 'Integral switched off:') : L('التكامل المخزون المستعمَل الآن:', 'Stored integral used now:'), `I = ${n(s.I)}${uu}`));
  }
  const ff = s.ff ? ` + ${n(s.ff, 2)}` : '';
  out.push(line('u', L('الأمر قبل الحد = التحويم + P + I + D:', 'Command before the limit = hover + P + I + D:'), `u_{raw} = u_0 ${ff ? '+ u_{ff} ' : ''}+ P + I + D = ${n(s.hover, 2)}${ff} + ${p(s.P)} + ${p(s.I)} + ${p(s.D)} = ${n(s.uRaw)}${uu}`));
  out.push(line('u', s.sat ? L('بعد الحد (تشبُّع: المحرك لا يعطي ما طُلب):', 'After the limit (saturated: the motor cannot give what was asked):') : L('بعد حد المحرك:', 'After the motor limit:'), `u = \\operatorname{sat}(u_{raw}) = \\min\\big(${n(cfg.params.uMax, 1)},\\ \\max(${n(cfg.params.uMin, 1)},\\ ${n(s.uRaw)})\\big) = ${n(s.u)}${uu}`));
  const next = log[i + 1];
  if (next && c.useI !== false && c.structure !== 'cascade') {
    const hh = c.bug === 'noH' ? 1 : h;
    if (c.aw === 'backcalc') out.push(line('I', L('تحديث التكامل بالحساب الراجع:', 'Integral update with back-calculation:'), `I[k+1] = I + h\\big(K_i e + K_{aw}(u - u_{raw})\\big) = ${n(s.I)} + ${n(hh, 3)} \\times \\big(${n(c.Ki, 2)} \\times ${p(s.e)} + ${n(c.Kaw, 1)} \\times ${p(s.u - s.uRaw)}\\big) = ${n(next.I)}${uu}`));
    else if (c.aw === 'conditional') out.push(line('I', Math.abs(next.I - s.I) < 1e-12 && s.sat ? L('تكامل مشروط: الزيادة محجوبة لأنها تزيد التشبع عمقًا:', 'Conditional integration: the increment is blocked because it would drive saturation deeper:') : L('تكامل مشروط:', 'Conditional integration:'), `I[k+1] = ${n(next.I)}${uu}`));
    else out.push(line('I', c.bug === 'noH' ? L('تحديث التكامل (نسي المبرمج h):', 'Integral update (the programmer forgot h):') : L('تحديث التكامل:', 'Integral update:'), `I[k+1] = I + ${c.bug === 'noH' ? '' : 'h\\,'}K_i\\, e = ${n(s.I)} + ${c.bug === 'noH' ? '' : `${n(hh, 3)} \\times `}${n(c.Ki, 2)} \\times ${p(s.e)} = ${n(next.I)}${uu}`));
  }
  if (Number.isFinite(s.F)) {
    out.push(line('note', L(`المحرك يعطي الآن القوة F لا الأمر u، لأنه يتبعه بتأخر $\\tau = ${n(cfg.params.tau ?? cfg.params.tauM, 3)}\\,\\mathrm{s}$${cfg.actuator?.delay ? ` وتأخر مرحِّل $${n(cfg.actuator.delay, 3)}\\,\\mathrm{s}$` : ''}:`, `The motor now delivers the force F, not the command u, because it follows the command with lag $\\tau = ${n(cfg.params.tau ?? cfg.params.tauM, 3)}\\,\\mathrm{s}$${cfg.actuator?.delay ? ` and a relay delay of $${n(cfg.actuator.delay, 3)}\\,\\mathrm{s}$` : ''}:`), `F = ${n(s.F, 2)}${uu}`));
    if (cfg.plant === 'drone') {
      const mt = cfg.params.m + (cfg.params.payload || 0);
      out.push(line('note', L('محصّلة القوى إلى أعلى (قانون نيوتن الثاني):', 'Net upward force (Newton’s second law):'), `m\\,a = F - m g - b v - L = ${n(s.F, 2)} - ${n(mt * cfg.params.g, 2)} - ${p(cfg.params.b * s.v, 2)} - ${p(s.load, 2)} = ${n(s.a * mt, 2)}\\,\\mathrm{N}`));
    }
  }
  return out;
}

// Rebuild the controller settings in force at sample i by replaying the flight's switch events.
export function effectiveCtrl(cfg, i, events = []) {
  const c = { ...cfg.ctrl };
  for (const e of events) if (e.type === 'param' && e.k <= i && e.path.startsWith('ctrl.')) c[e.path.split('.')[1]] = e.value;
  return c;
}
