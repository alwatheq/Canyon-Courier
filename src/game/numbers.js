// “Show the numbers”: the controller update worked through at the selected sample, using the
// logged values and the configuration that actually ran. Lines are returned as data so the UI can
// colour P, I and D consistently and tests can check the arithmetic.

import { PLANTS } from '../sim/plants.js';

const f = (v, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : (Math.abs(v) < 1e-9 ? '0' : v.toFixed(d)).replace('-', '−'));

export function workedSample(cfg, log, i, events = []) {
  const s = log[i]; if (!s) return [];
  const prev = log[i - 1] ?? null;
  // The configuration in force at sample i (in-flight switches change it).
  const c = effectiveCtrl(cfg, i, events);
  const P = PLANTS[cfg.plant], uy = P.y.unit, uu = P.u.unit;
  const lines = [];
  const h = c.h;
  lines.push({ k: 'head', text: `Sample k = ${s.k} at t = ${f(s.t, 2)} s (controller period h = ${f(h, 3)} s)` });
  if (c.mode === 'manual') {
    lines.push({ k: 'u', text: `Manual: u = hover bias + your input = ${f(s.hover, 2)} + ${f(s.uRaw - s.hover - (s.ff || 0), 2)} = ${f(s.uRaw, 2)} ${uu}` });
    lines.push({ k: 'u', text: `Delivered force F = ${f(s.F, 2)} ${uu} (the motor lags the command).` });
    return lines;
  }
  lines.push({ k: 'e', text: `e = r − yₘ = ${f(s.rEff)} − ${f(s.ym)} = ${f(s.e)} ${uy}` });
  if (c.structure === 'cascade') {
    lines.push({ k: 'P', text: `outer: v_ref = clamp(Kpo·e, ±vmax) = clamp(${f(c.KpO, 2)} × ${f(s.e)}, ±${f(c.vMax, 1)}) = ${f(s.vRef)} m/s` });
    lines.push({ k: 'P', text: `inner P = Kpv·(v_ref − v̂) = ${f(c.KpV, 2)} × (${f(s.vRef)} − ${f(s.vhat)}) = ${f(s.P)} ${uu}` });
    lines.push({ k: 'I', text: `inner I (stored) = ${f(s.I)} ${uu}` });
  } else {
    if ((c.bw ?? 1) !== 1) lines.push({ k: 'P', text: `P = Kp·(b·r − yₘ) = ${f(c.Kp, 2)} × (${f(c.bw, 2)} × ${f(s.rEff)} − ${f(s.ym)}) = ${f(s.P)} ${uu}` });
    else lines.push({ k: 'P', text: `P = Kp·e = ${f(c.Kp, 2)} × ${f(s.e)} = ${f(s.P)} ${uu}${c.useP === false ? ' (P switched off → 0)' : ''}` });
    if (c.useD !== false && c.Kd) {
      if (prev) {
        const vPrev = prev.vhat;
        if (c.dSource === 'error') lines.push({ k: 'D', text: `ê̇ = (Tf·ê̇[k−1] + e[k] − e[k−1]) / (Tf + h), D = Kd·ê̇ = ${f(s.D)} ${uu}` });
        else {
          lines.push({ k: 'D', text: `v̂ = (Tf·v̂[k−1] + yₘ[k] − yₘ[k−1]) / (Tf + h) = (${f(c.Tf, 3)} × ${f(vPrev)} + ${f(s.ym)} − ${f(prev.ym)}) / (${f(c.Tf, 3)} + ${f(h, 3)}) = ${f(s.vhat)} m/s` });
          lines.push({ k: 'D', text: `D = −Kd·v̂ = −${f(c.Kd, 2)} × ${f(s.vhat)} = ${f(s.D)} ${uu}` });
        }
      } else lines.push({ k: 'D', text: `D = 0 at the first sample (the previous measurement is initialised to the current one).` });
    } else lines.push({ k: 'D', text: `D = 0 (${c.useD === false ? 'Brake switched off' : 'Kd = 0'})` });
    lines.push({ k: 'I', text: `I (stored, used now) = ${f(s.I)} ${uu}${c.useI === false ? ' (Memory off → 0)' : ''}` });
  }
  const ffPart = s.ff ? ` + ${f(s.ff, 2)} (feedforward)` : '';
  lines.push({ k: 'u', text: `uRaw = hover + ${ffPart ? 'ff + ' : ''}P + I + D = ${f(s.hover, 2)}${ffPart} + ${f(s.P)} + ${f(s.I)} + ${f(s.D)} = ${f(s.uRaw)} ${uu}` });
  lines.push({ k: 'u', text: `u = clamp(uRaw, ${f(cfg.params.uMin, 1)}, ${f(cfg.params.uMax, 1)}) = ${f(s.u)} ${uu}${s.sat ? '  ← saturated: the motor cannot give what was asked' : ''}` });
  const next = log[i + 1];
  if (next && c.useI !== false && c.structure !== 'cascade') {
    const hh = c.bug === 'noH' ? 1 : h;
    if (c.aw === 'backcalc') lines.push({ k: 'I', text: `I[k+1] = I + h·(Ki·e + Kaw·(u − uRaw)) = ${f(s.I)} + ${f(hh, 3)} × (${f(c.Ki, 2)} × ${f(s.e)} + ${f(c.Kaw, 1)} × ${f(s.u - s.uRaw)}) = ${f(next.I)} ${uu}` });
    else if (c.aw === 'conditional') lines.push({ k: 'I', text: `I[k+1] = I + h·Ki·e unless that drives saturation deeper → ${f(next.I)} ${uu}${Math.abs(next.I - s.I) < 1e-12 && s.sat ? ' (increment blocked)' : ''}` });
    else lines.push({ k: 'I', text: `I[k+1] = I + ${c.bug === 'noH' ? '' : 'h·'}Ki·e = ${f(s.I)} + ${c.bug === 'noH' ? '' : `${f(hh, 3)} × `}${f(c.Ki, 2)} × ${f(s.e)} = ${f(next.I)} ${uu}` });
  }
  if (Number.isFinite(s.F)) lines.push({ k: 'note', text: `The motor delivers F = ${f(s.F, 2)} ${uu} now, not u: it follows the command with lag τ = ${f(cfg.params.tau ?? cfg.params.tauM, 3)} s${cfg.actuator?.delay ? ` and a ${f(cfg.actuator.delay, 3)} s relay delay` : ''}. ${cfg.plant === 'drone' ? `Net upward force = F − m·g − b·v − L = ${f(s.F, 2)} − ${f((cfg.params.m + (cfg.params.payload || 0)) * cfg.params.g, 2)} − ${f(cfg.params.b * s.v, 2)} − ${f(s.load, 2)} = ${f(s.a * (cfg.params.m + (cfg.params.payload || 0)), 2)} N.` : ''}` });
  return lines;
}

// Rebuild the controller settings in force at sample i by replaying the flight's switch events.
export function effectiveCtrl(cfg, i, events = []) {
  const c = { ...cfg.ctrl };
  for (const e of events) if (e.type === 'param' && e.k <= i && e.path.startsWith('ctrl.')) c[e.path.split('.')[1]] = e.value;
  return c;
}
