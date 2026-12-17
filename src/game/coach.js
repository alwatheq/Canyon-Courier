// The lantern keeper's coaching: points at one moment in the log and asks one useful question.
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
  const unitY = cfg.plant === 'thermal' ? '°C' : 'm', unitU = cfg.plant === 'thermal' ? 'W' : cfg.plant === 'winch' ? 'N·m' : 'N';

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
        ? `The motor was at its limit for ${fmt(satDur, 1)} s (longest stretch ${fmt(a, 2)}–${fmt(b, 2)} s). During that time, what happened to I?`
        : `The motor was at its limit for ${fmt(satDur, 1)} s. The controller asked for up to ${fmt(reqMax, 1)} ${unitU} but the motor gives at most ${fmt(p.uMax, 1)} ${unitU}. What does that limit do to how fast Kestrel can change height?`,
      hints: iOn ? [
        `Solo the I trace in the scope and look between ${fmt(a, 2)} s and ${fmt(b, 2)} s.`,
        `I went from ${fmt(Ia, 2)} ${unitU} to ${fmt(Ib, 2)} ${unitU} while extra command could not reach the motor.`,
      ] : [`Compare “requested” and “limited” in the thrust panel between ${fmt(a, 2)} and ${fmt(b, 2)} s.`, `Extra gain only raises the request, not the delivered force.`],
      solution: iOn
        ? `I kept integrating a gap the motor could not close (it rose by ${fmt(Ib - Ia, 2)} ${unitU}). That stored push must be unwound by error of the opposite sign, so Kestrel overshoots after the limit releases. Same gains with conditional integration or back-calculation stop the growth while saturated.`
        : `While saturated the loop is effectively open: Kestrel climbs at whatever the maximum force allows. Raising gains cannot speed that up; only more authority (a higher limit), a lighter load, or a less demanding target can.`,
    });
  }

  // 2. Arch strike / ceiling
  if (o.ceiling) {
    const hit = log.find((q) => q.t >= (o.ceiling.t0 ?? 0) && q.t <= (o.ceiling.t1 ?? Infinity) && q.y > o.ceiling.y);
    if (hit) out.push({
      id: 'ceiling', t: hit.t, weight: 5,
      text: `Kestrel struck the arch at ${fmt(hit.t, 2)} s, still climbing at ${sgn(hit.v, 2)} m/s. At that moment, which term was trying to slow it, and how hard?`,
      hints: [`Scrub to ${fmt(hit.t, 2)} s and read the D bar.`, `D was ${sgn(hit.D, 2)} N; P was ${sgn(hit.P, 2)} N.`],
      solution: `Near the target P is small, so what slows Kestrel down is the brake term D = −Kd·v̂ (plus drag). With Kd = ${fmt(c.Kd, 2)} it gave only ${sgn(hit.D, 2)} N. More Kd brakes earlier — at the cost of a slower climb.`,
    });
  }

  // 3. First peak / overshoot
  const os = M.overshoot(log, r0, r1);
  const cross = M.crossing(log, r1, { dir: r1 >= r0 ? 1 : -1 });
  if (os > 8 && cross && !out.some((x) => x.id === 'ceiling')) {
    const pk = M.peak(log);
    out.push({
      id: 'overshoot', t: cross.t, weight: 2 + os / 20,
      text: `The first peak reached ${fmt(pk.y, 2)} ${unitY}, ${fmt(os, 0)} % past the target. When the gap first reached zero at ${fmt(cross.t, 2)} s, how fast was Kestrel moving?`,
      hints: [`Scrub to ${fmt(cross.t, 2)} s and look at the speed arrow.`, `It was moving at ${sgn(cross.v, 2)} m/s with zero gap — so P was ~0 but momentum was not.`],
      solution: `At zero gap P stops pushing, but Kestrel carries ${sgn(cross.v, 2)} m/s of momentum, and the motor lag keeps thrust high a little longer. Only drag and the brake term can remove that speed before the peak.`,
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
      text: `In the final stretch Kestrel sat ${fmt(Math.abs(fe), 2)} ${unitY} ${fe > 0 ? 'below' : 'above'} the target, barely moving. With the gap steady, what is holding it there?`,
      hints: [
        `Read the bars at the end: P = ${sgn(s.P, 2)}, I = ${sgn(s.I, 2)}, D = ${sgn(s.D, 2)} ${unitU}.`,
        satNow ? `The thrust gauge is pinned at ${fmt(p.uMax, 1)} ${unitU}.` : c.Ki > 0 && c.useI !== false ? `I is still changing slowly; give it longer or more Ki.` : `With Memory off, only P can supply the extra force, and P needs a gap to push.`,
      ],
      experiment: `Several causes fit “low”: a load that P-only needs a gap to carry, a motor at its limit, or a sensor that reads high. Smallest test: check the thrust gauge (limit?) and compare the measured and true height (sensor?).`,
      solution: satNow ? `The motor is at its limit: no controller change can add force. Lighten the load or lower the target.`
        : biasHint ? `The controller holds the measured height on target; the sensor reads ${fmt(cfg.sensor.bias, 2)} m high, so the true height sits that far low.`
        : `P-only balance: the extra push P = Kp·gap must equal the unbalanced load, so gap = load / Kp = ${fmt(Math.abs(s.P), 2)} / ${fmt(c.Kp, 2)} ≈ ${fmt(Math.abs(fe), 2)} ${unitY}. Integral action can supply that force at zero gap.`,
    });
  }

  // 5. Sustained oscillation
  const osc = M.oscillation(log, r1, { t0: Math.min(1, log.at(-1).t / 4), minAmp: band / 2 });
  // A periodic disturbance forces a steady swing even in a stable loop: that is not instability.
  const forced = (cfg.disturbances || []).some((d) => d.type === 'sine' || d.type === 'sensorSine');
  if (forced && osc.sustained) out.push({
    id: 'forced', t: log.at(-1).t - osc.period, weight: 3,
    text: `Kestrel swings every ${fmt(osc.period, 2)} s because the storm pushes every ${fmt(osc.period, 2)} s: this is the forced response of a stable loop, not instability. How much of the push gets through depends on |Y/L| at that frequency.`,
    hints: ['Compare the swing period with the gust frequency.', 'Look up the gust frequency on the Bode plot of the load response.'],
    solution: 'More loop gain at the gust frequency (Kp, Ki) shrinks |S| there and the swing with it — at a cost in noise and margin.',
  });
  else if (osc.sustained) out.push({
    id: 'oscillation', t: log.at(-1).t - osc.period, weight: 4.5,
    text: `At the end it is still swinging every ${fmt(osc.period, 2)} s and the swings are ${osc.growing ? 'growing' : 'not shrinking'} (ratio ${fmt(osc.ratio, 2)}). What in the loop arrives too late to stop each swing?`,
    hints: [`Compare the timing of the P trace with the true height near the last peaks.`, `Motor lag, delay and slow sampling all add phase lag; high gain makes the loop respond to stale information.`],
    solution: `The loop gain is high enough that, with the lag in the motor${cfg.actuator?.delay ? ', the relay delay' : ''}${c.h > 0.03 ? ' and the slow sampling' : ''}, each correction arrives in phase with the next swing. Lower Kp, add damping, or remove lag.`,
  });

  // 6. Noise chatter
  const roughU = M.roughness(log, 'u');
  const roughY = M.roughness(log, 'y');
  if ((cfg.sensor?.noise || 0) > 0 && roughU > 0.3) out.push({
    id: 'chatter', t: log[Math.floor(log.length * 0.6)].t, weight: 2 + roughU,
    text: `Between samples the motor command jumped by about ${fmt(roughU, 2)} ${unitU} (rms) while the true height moved only ${fmt(roughY * 1000, 2)} mm per sample. Which term turns altimeter jitter into motor chatter?`,
    hints: [`Compare the D trace with the P trace in the terms panel.`, `D uses the change in measured height divided by a short time: tiny jitter / small h = big numbers.`],
    solution: `D ∝ Δyₘ/h amplifies measurement noise by roughly Kd·σ·√2/(Tf + h). A longer derivative filter or a smaller Kd cuts it, at the cost of braking later.`,
  });

  // 7. Derivative kick
  const steps = log.filter((q, i) => i > 0 && q.r !== log[i - 1].r);
  for (const st of steps) {
    const w = log.filter((q) => q.t >= st.t && q.t < st.t + 3 * c.h + 1e-9);
    const big = Math.max(...w.map((q) => Math.abs(q.D)));
    if (big > 5) { out.push({ id: 'kick', t: st.t, weight: 3, text: `At ${fmt(st.t, 2)} s the target jumped and D spiked to ${fmt(big, 1)} ${unitU} before Kestrel had moved. What did D react to?`, hints: ['Is the derivative acting on the error or on the measurement?', 'The error changed instantly when the target stepped; the height did not.'], solution: 'Derivative on error differentiates the target step itself — a “derivative kick”. Derivative on measurement ignores target steps and only brakes real motion.' }); break; }
  }

  // 8. Too slow for a deadline
  if (o.deadline != null && o.holdOk === false && !out.some((x) => ['ceiling', 'oscillation', 'offset'].includes(x.id))) {
    const s = M.at(log, o.deadline);
    out.push({ id: 'slow', t: o.deadline, weight: 2.5,
      text: `At the ${fmt(o.deadline, 1)} s deadline Kestrel was ${fmt(Math.abs(s.r - s.y), 2)} ${unitY} from the target, moving at ${sgn(s.v, 2)} m/s. What made it arrive late?`,
      hints: ['Look at how big D was during the climb compared with P.', 'A strong brake opposes every bit of speed — including the speed you need to get there.'],
      solution: 'Damping slows the approach. Less brake (or more push with enough brake) arrives sooner; the arch decides how far you can go.' });
  }

  out.sort((a, b) => b.weight - a.weight);
  if (!out.length) out.push({ id: 'clean', t: log.at(-1).t, weight: 0, text: o.clean ?? 'Clean flight. Could you predict what one change would do before you try it?', hints: [], solution: '' });
  return { top: out[0], all: out };
}
