// Mission metrics, all computed from the flight log. Every metric states its definition, because
// the game shows these definitions to the player next to the number.

import { L } from '../i18n.js';

export const METRIC_DEFS = {
  rise: L('زمن الصعود 10–90 %: الزمن من بلوغ 10 % من تغيّر الهدف إلى بلوغ 90 % منه، مقيسًا على الارتفاع الحقيقي.', '10–90 % rise time: the time from reaching 10 % of the target change to reaching 90 % of it, measured on true height.'),
  overshoot: L('التجاوز: كم تتخطى القمة الهدفَ الجديد، نسبةً مئوية من تغيّر الهدف.', 'Overshoot: how far the peak passes the new target, as a percentage of the target change.'),
  peak: L('القمة: أعلى ارتفاع حقيقي بعد الإقلاع.', 'Peak: the highest true height after launch.'),
  settle: L('زمن الاستقرار: آخر دخول للمنحنى إلى النطاق المذكور ثم بقاؤه فيه. يجب أن يبقى فيه نافذة المراقبة كلها، وإلا قيل «لم يستقر».', 'Settling time: the last time the trace enters the stated band and then stays inside it. It must stay inside for the whole observation window, or it is reported as “never settled”.'),
  finalError: L('الخطأ في النافذة الأخيرة: متوسط (الهدف − الارتفاع الحقيقي) في النافذة الأخيرة. الموجب يعني تحت الهدف.', 'Final-window error: the mean of (target − true height) over the last window. Positive means below the target.'),
  iae: L('تكامل الخطأ المطلق IAE: ∫|الهدف − الارتفاع الحقيقي| dt على المدة المذكورة.', 'Integrated absolute error IAE: ∫|target − true height| dt over the stated interval.'),
  sat: L('زمن التشبع: مجموع الزمن الذي خرج فيه الأمر المطلوب عن حدود المشغّل.', 'Saturation time: the total time the requested command lay outside the actuator limits.'),
  tv: L('التغيّر الكلي للأمر: Σ|u[k] − u[k−1]|، مقياس لمقدار ما يُجهَد المحرك.', 'Total command variation: Σ|u[k] − u[k−1]|, a measure of how hard the motor is worked.'),
  hold: L('الإمساك: يبقى الارتفاع الحقيقي في نطاق الهدف المدة المذكورة، وينتهي قبل المهلة.', 'Hold: true height stays within the band of the target for the stated duration, finishing before the deadline.'),
  peakAccel: L('أقصى تسارع: أكبر |ÿ| تحسّه القارورة.', 'Peak acceleration: the largest |ÿ| felt by the vial.'),
};

const lerp = (a, b, f) => a + (b - a) * f;

// First time y crosses level going in direction dir (+1 upward, −1 downward) at or after t0.
export function crossing(log, level, { t0 = 0, dir = 1, key = 'y' } = {}) {
  for (let i = 1; i < log.length; i++) {
    const a = log[i - 1], b = log[i];
    if (b.t < t0) continue;
    const da = (a[key] - level) * dir, db = (b[key] - level) * dir;
    if (da < 0 && db >= 0) {
      const f = (level - a[key]) / (b[key] - a[key]);
      return { t: lerp(a.t, b.t, f), v: lerp(a.v, b.v, f), i: f < 0.5 ? i - 1 : i };
    }
  }
  return null;
}

export function peak(log, { t0 = 0, t1 = Infinity, key = 'y' } = {}) {
  let best = null;
  for (const p of log) if (p.t >= t0 && p.t <= t1 && (!best || p[key] > best[key])) best = p;
  return best ? { y: best[key], t: best.t, i: best.k } : null;
}
export function trough(log, { t0 = 0, t1 = Infinity, key = 'y' } = {}) {
  let best = null;
  for (const p of log) if (p.t >= t0 && p.t <= t1 && (!best || p[key] < best[key])) best = p;
  return best ? { y: best[key], t: best.t } : null;
}

export function overshoot(log, r0, r1, t0 = 0) {
  const pk = r1 >= r0 ? peak(log, { t0 }) : trough(log, { t0 });
  const span = r1 - r0;
  if (!pk || Math.abs(span) < 1e-9) return 0;
  return Math.max(0, ((pk.y - r1) / span) * 100);
}

export function riseTime(log, r0, r1, t0 = 0) {
  const dir = r1 >= r0 ? 1 : -1;
  const a = crossing(log, r0 + 0.1 * (r1 - r0), { t0, dir });
  const b = crossing(log, r0 + 0.9 * (r1 - r0), { t0, dir });
  return a && b ? { t: b.t - a.t, t10: a.t, t90: b.t } : null;
}

// Settling within ±band of target r, needing at least `window` seconds inside before the end.
export function settling(log, r, band, { t0 = 0, window = 1 } = {}) {
  const end = log.at(-1).t;
  let enter = null;
  for (const p of log) {
    if (p.t < t0) continue;
    const inside = Math.abs(p.y - r) <= band;
    if (inside && enter === null) enter = p.t;
    if (!inside) enter = null;
  }
  if (enter === null || end - enter < window) return { settled: false, t: null, enteredAt: enter };
  return { settled: true, t: enter - t0, at: enter };
}

// Earliest continuous hold of `dur` seconds within ±band of r that finishes by `deadline`.
export function hold(log, r, band, dur, deadline = Infinity, t0 = 0) {
  let start = null;
  for (const p of log) {
    if (p.t < t0) continue;
    if (p.t > deadline + 1e-9) break;
    const rr = typeof r === 'function' ? r(p) : r;
    if (Math.abs(p.y - rr) <= band + 1e-12) {
      if (start === null) start = p.t;
      if (p.t - start >= dur - 1e-9) return { ok: true, start, end: p.t };
    } else start = null;
  }
  return { ok: false, start: null };
}

export function finalError(log, window = 1, key = 'y') {
  const end = log.at(-1).t;
  let s = 0, n = 0;
  for (const p of log) if (p.t >= end - window) { s += (p.r - p[key]); n++; }
  return n ? s / n : 0;
}

export function iae(log, t0 = 0, t1 = Infinity) {
  let s = 0;
  for (let i = 1; i < log.length; i++) {
    const p = log[i];
    if (p.t <= t0 || p.t > t1) continue;
    s += Math.abs(p.r - p.y) * (p.t - log[i - 1].t);
  }
  return s;
}

// Signed error area split into positive (below target) and negative parts.
export function signedArea(log, t0 = 0, t1 = Infinity) {
  let pos = 0, neg = 0;
  for (let i = 1; i < log.length; i++) {
    const p = log[i]; if (p.t <= t0 || p.t > t1) continue;
    const a = (p.r - p.y) * (p.t - log[i - 1].t);
    if (a > 0) pos += a; else neg += a;
  }
  return { pos, neg, net: pos + neg };
}

export function intervals(log, pred) {
  const out = []; let s = null;
  for (let i = 0; i < log.length; i++) {
    const on = pred(log[i], i);
    if (on && s === null) s = log[i].t;
    if (!on && s !== null) { out.push([s, log[i].t]); s = null; }
  }
  if (s !== null) out.push([s, log.at(-1).t]);
  return out;
}

export function satIntervals(log) { return intervals(log, (p) => p.sat && p.mode !== 'manual'); }
export function satDuration(log) { return satIntervals(log).reduce((a, [s, e]) => a + (e - s), 0); }

export function totalVariation(log, t0 = 0) {
  let s = 0;
  for (let i = 1; i < log.length; i++) if (log[i].t > t0) s += Math.abs(log[i].u - log[i - 1].u);
  return s;
}

export function peakAccel(log, t0 = 0, t1 = Infinity) {
  let m = 0; for (const p of log) if (p.t >= t0 && p.t <= t1) m = Math.max(m, Math.abs(p.a)); return m;
}

export function maxIn(log, key, t0 = 0, t1 = Infinity) { let m = -Infinity, at = null; for (const p of log) if (p.t >= t0 && p.t <= t1 && p[key] > m) { m = p[key]; at = p.t; } return { v: m, t: at }; }
export function minIn(log, key, t0 = 0, t1 = Infinity) { let m = Infinity, at = null; for (const p of log) if (p.t >= t0 && p.t <= t1 && p[key] < m) { m = p[key]; at = p.t; } return { v: m, t: at }; }

// Standard deviation of a key over a window — used for “chatter” in the command and D term.
export function stdIn(log, key, t0 = 0, t1 = Infinity) {
  const xs = log.filter((p) => p.t >= t0 && p.t <= t1).map((p) => p[key]);
  if (xs.length < 2) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}
// RMS of sample-to-sample differences: high for noise, low for smooth motion.
export function roughness(log, key, t0 = 0, t1 = Infinity) {
  let s = 0, n = 0;
  for (let i = 1; i < log.length; i++) if (log[i].t >= t0 && log[i].t <= t1) { s += (log[i][key] - log[i - 1][key]) ** 2; n++; }
  return n ? Math.sqrt(s / n) : 0;
}

// Local extrema of the error after t0, for oscillation diagnosis.
export function extrema(log, t0 = 0, key = 'y') {
  const out = [];
  for (let i = 1; i < log.length - 1; i++) {
    const a = log[i - 1][key], b = log[i][key], c = log[i + 1][key];
    if (log[i].t < t0) continue;
    if ((b > a && b >= c) || (b < a && b <= c)) out.push({ t: log[i].t, y: b, max: b > a });
  }
  return out;
}

// Is the oscillation about r sustained (decay ratio near or above 1) by the end of the flight?
export function oscillation(log, r, { t0 = 0, minAmp = 0.02 } = {}) {
  const ex = extrema(log, t0).filter((e) => Math.abs(e.y - r) > minAmp);
  const peaks = ex.filter((e) => e.max && e.y > r);
  if (peaks.length < 3) return { sustained: false, peaks: peaks.length, ratio: null, period: null };
  const a = peaks.at(-2).y - r, b = peaks.at(-1).y - r;
  const ratio = b / a;
  return { sustained: ratio > 0.9, growing: ratio > 1.02, ratio, peaks: peaks.length, period: peaks.at(-1).t - peaks.at(-2).t };
}

// Steady sinusoid amplitude over the last whole periods (for the storm-spectrum chapter).
export function sineAmplitude(log, f, t0, key = 'y') {
  const T = 1 / f, end = log.at(-1).t;
  const nPer = Math.max(1, Math.floor((end - t0) / T));
  const tStart = end - nPer * T;
  let s = 0, c = 0, n = 0, mean = 0, m = 0;
  for (const p of log) if (p.t >= tStart) { mean += p[key]; m++; }
  mean /= m || 1;
  for (const p of log) if (p.t >= tStart) { s += (p[key] - mean) * Math.sin(2 * Math.PI * f * p.t); c += (p[key] - mean) * Math.cos(2 * Math.PI * f * p.t); n++; }
  return 2 * Math.hypot(s, c) / (n || 1);
}

export function at(log, t) {
  if (!log.length) return null;
  const h = log.length > 1 ? log[1].t - log[0].t : 1;
  const i = Math.max(0, Math.min(log.length - 1, Math.round((t - log[0].t) / h)));
  return log[i];
}

// A compact summary the coach, the comparison table and the results screen all share.
export function summarize(log, { r0 = 0, r1, band = 0.1, window = 1, t0 = 0, ceiling = null } = {}) {
  r1 = r1 ?? log.at(-1).r;
  const st = settling(log, r1, band, { t0, window });
  const rt = riseTime(log, r0, r1, t0);
  const pk = peak(log, { t0 });
  return {
    rise: rt ? rt.t : null,
    overshoot: overshoot(log, r0, r1, t0),
    peak: pk ? pk.y : null, peakT: pk ? pk.t : null,
    settled: st.settled, settle: st.t,
    finalError: finalError(log, Math.min(window, log.at(-1).t)),
    iae: iae(log, t0),
    sat: satDuration(log),
    tv: totalVariation(log, t0),
    peakAccel: peakAccel(log, t0),
    ceilingHit: ceiling != null && pk ? pk.y > ceiling : false,
  };
}
