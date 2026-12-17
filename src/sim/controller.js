// The digital controller that actually runs. One call = one sample. The displayed equations in the
// game are generated from the same terms this function logs, so what you read is what flew.
//
//   e[k]   = r[k] − yₘ[k]
//   P[k]   = Kp · (b·r[k] − yₘ[k])                 (b = setpoint weight, 1 = plain error)
//   v̂[k]   = (Tf·v̂[k−1] + yₘ[k] − yₘ[k−1]) / (Tf + h)
//   D[k]   = −Kd · v̂[k]                            (derivative on measurement)
//        or  Kd · ê̇[k], ê̇ filtered the same way    (derivative on error)
//   uRaw   = hoverBias + feedforward + P + I + D
//   u      = clamp(uRaw, uMin, uMax)
//   I[k+1] = I[k] + h·Ki·e[k]                      (none)
//          = I[k] + h·(Ki·e[k] + Kaw·(u − uRaw))   (back-calculation)
//          = I[k] unless the increment would drive saturation deeper (conditional)
//
// Selector (override) structure, book §7.5 (structure: 'override'): a second PI controller acts on
// an auxiliary measurement zₘ (the plant's `aux` output, passed in by the engine) with setpoint zSp:
//   v[k]  = hoverBias + feedforward + P + I + D           (the main controller, as above)
//   vz[k] = hoverBias + KpZ·(zSp − zₘ) + Iz                 (the limit controller)
//   uRaw  = min(v, vz)   (selector 'min': zSp is a high limit)   or   max(v, vz)   ('max': low limit)
// With track = true every integrator is driven toward the applied u (back-calculation with gain
// Kaw), so the controller that is not selected cannot wind up:
//   I  += h·(Ki·e  + Kaw·(u − v)),   Iz += h·(KiZ·(zSp − zₘ) + Kaw·(u − vz))
// With track = false each controller only knows its own output (anti-windup per `aw` against its
// own saturation), which is the naive wiring the book warns about.
//
// Block controller (structure: 'graph'): the player's own program, evaluated top to bottom each sample.
//   graph = { rows: [{ id, op, in: [ids], k }], out: id }; sources r (target), y (measured), w (hover thrust).
//   sub a−b · add a+b(+c) · gain k·a · delay: the previous sample of any row or source (a source starts at
//   its first value, a row at 0), so a row can feed back on itself through a delay ·
//   slope (a − previous a)/h and integ h·Σa: the D and I components, unlocked after the player builds them.
export function evalGraph(graph, st, src, h) {
  const prev = (st.gPrev ||= {}), mem = (st.gMem ||= {});
  const v = { ...src };
  for (const row of graph.rows) {
    const a = row.in.map((id) => v[id] ?? 0);
    switch (row.op) {
      case 'sub': v[row.id] = a[0] - a[1]; break;
      case 'add': v[row.id] = a.reduce((x, y) => x + y, 0); break;
      case 'gain': v[row.id] = (row.k ?? 1) * a[0]; break;
      case 'delay': { const id = row.in[0]; v[row.id] = id in prev ? prev[id] : (id in src ? src[id] : 0); break; }
      case 'slope': { const last = mem[row.id] ?? a[0]; v[row.id] = (a[0] - last) / h; mem[row.id] = a[0]; break; }
      case 'integ': v[row.id] = (mem[row.id] = (mem[row.id] ?? 0) + h * a[0]); break;
      default: v[row.id] = 0;
    }
  }
  for (const id of Object.keys(v)) prev[id] = v[id];
  return v;
}

// I is stored in output units (newtons for Kestrel), so changing Ki mid-flight does not bump u.
// A disabled term contributes exactly zero and, for I, stops integrating (its stored value is held).

export const CTRL_DEFAULTS = Object.freeze({
  mode: 'auto',            // 'auto' | 'manual' | 'relay' (on/off, with optional hysteresis)
  structure: 'pid',        // 'pid' | 'cascade' | 'override' | 'graph'
  Kp: 0, Ki: 0, Kd: 0,
  useP: true, useI: true, useD: true,
  Tf: 0.04,                // derivative filter time constant, s
  h: 0.01,                 // controller sample period, s
  dSource: 'measurement',  // 'measurement' | 'error'
  aw: 'none',              // 'none' | 'conditional' | 'backcalc'
  Kaw: 10,                 // back-calculation gain, 1/s
  bw: 1,                   // proportional setpoint weight
  ramp: 0,                 // target slew limit in y-units per second; 0 = step
  hoverBias: null,         // null = the plant's trim (empty-drone weight)
  ff: 0,                   // extra feedforward (e.g. estimated payload weight), output units
  schedule: false,         // scale gains by estimated mass / nominal mass
  mNominal: 1, mEstimate: 1,
  // cascade: outer altitude P(+I) → velocity request; inner velocity PI → thrust
  KpO: 2, KiO: 0, vMax: 2.5, KpV: 4, KiV: 4,
  manualDelta: 0,          // manual mode: command above/below hover bias
  // relay mode (book §3.2 on/off control, §6.5 relay auto-tuning): u = hover ± relayD, switching
  // when e leaves the band ±relayHyst. relayHi/relayLo, when set, give the two levels directly.
  relayD: 1, relayHyst: 0, relayHi: null, relayLo: null,
  bumpless: true,          // manual→auto: preload I so the command does not jump
  bug: null,               // chapter 7 repair puzzle: 'noH' = integral update missing its h factor
  // override (selector) structure; read with ?? so configs without these keys behave as before:
  // KpZ, KiZ (limit controller gains), zSp (limit), selector 'min' | 'max', track (true | false)
});

export function createCtrlState() {
  return { started: false, I: 0, vhat: 0, prevYm: 0, ehat: 0, prevE: 0, rEff: 0, Io: 0, lastU: null, Iz: 0 };
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function integrate(c, st, key, gain, e, uRaw, u, uMin, uMax) {
  const h = c.bug === 'noH' ? 1 : c.h;   // the bug: I += Ki·e, as if every sample were one second
  if (c.aw === 'backcalc') st[key] += h * (gain * e + c.Kaw * (u - uRaw));
  else if (c.aw === 'conditional') {
    const inc = h * gain * e;
    const deeper = (uRaw > uMax && inc > 0) || (uRaw < uMin && inc < 0);
    if (!deeper) st[key] += inc;
  } else st[key] += h * gain * e;
}

// r: raw target, ym: measurement, bias: trim to use when c.hoverBias is null, lim: {uMin,uMax},
// zm: auxiliary measurement (only used by the override structure)
export function ctrlStep(c, st, r, ym, bias, lim, zm) {
  const h = c.h, { uMin, uMax } = lim;
  const hover = c.hoverBias ?? bias;
  if (!st.started) { st.started = true; st.prevYm = ym; st.rEff = c.ramp > 0 ? ym : r; st.prevE = st.rEff - ym; st.vhat = 0; st.ehat = 0; }
  // Setpoint ramp: rEff slews toward r at c.ramp per second.
  st.rEff = c.ramp > 0 ? st.rEff + clamp(r - st.rEff, -c.ramp * h, c.ramp * h) : r;
  const rr = st.rEff;
  const e = rr - ym;
  st.vhat = (c.Tf * st.vhat + ym - st.prevYm) / (c.Tf + h);
  st.ehat = (c.Tf * st.ehat + e - st.prevE) / (c.Tf + h);
  st.prevYm = ym; st.prevE = e;
  const sc = c.schedule ? c.mEstimate / c.mNominal : 1;
  const ff = c.ff;
  let P = 0, D = 0, I = 0, uRaw, vRef = null;

  if (c.structure === 'cascade') {
    vRef = clamp((c.useP ? sc * c.KpO * e : 0) + st.Io, -c.vMax, c.vMax);
    const ev = vRef - st.vhat;
    P = c.useP ? sc * c.KpV * ev : 0;
    I = c.useI ? st.I : 0;
    uRaw = hover + ff + P + I;
  } else {
    P = c.useP ? sc * c.Kp * (c.bw * rr - ym) : 0;
    D = c.useD ? (c.dSource === 'error' ? sc * c.Kd * st.ehat : -sc * c.Kd * st.vhat) : 0;
    I = c.useI ? st.I : 0;
    uRaw = hover + ff + P + I + D;
  }
  let gv;
  if (c.structure === 'graph') { gv = evalGraph(c.graph, st, { r: rr, y: ym, w: hover }, h); P = D = I = 0; uRaw = gv[c.graph.out] ?? 0; }
  let ov;
  if (c.structure === 'override') {
    const ez = (c.zSp ?? 0) - zm;
    const vz = hover + (c.KpZ ?? 0) * ez + (st.Iz ?? 0);
    const v = uRaw;
    uRaw = c.selector === 'max' ? Math.max(v, vz) : Math.min(v, vz);
    ov = { z: zm, ez, uMain: v, uLim: vz, Iz: st.Iz ?? 0, active: uRaw === v ? 'main' : 'limit' };
  }

  let u;
  if (c.mode === 'relay') {
    if (st.relaySign === undefined) st.relaySign = e >= 0 ? 1 : -1;
    if (e > c.relayHyst) st.relaySign = 1; else if (e < -c.relayHyst) st.relaySign = -1;
    const on = st.relaySign > 0;
    uRaw = on ? (c.relayHi ?? hover + ff + c.relayD) : (c.relayLo ?? hover + ff - c.relayD);
    u = clamp(uRaw, uMin, uMax);
    st.lastU = u;
    return { e, P: uRaw - hover - ff, I: 0, D: 0, ff, hover, uRaw, u, rEff: rr, vhat: st.vhat, vRef, sat: u !== uRaw, sc, relay: st.relaySign };
  }
  if (c.mode === 'manual') {
    uRaw = hover + ff + c.manualDelta;
    u = clamp(uRaw, uMin, uMax);
    // Tracking for bumpless transfer: the integral holds whatever makes auto output equal u now.
    if (c.bumpless) st.I = u - (hover + ff + P + D);
    st.lastU = u;
    return { e, P, I: c.bumpless ? st.I : I, D, ff, hover, uRaw, u, rEff: rr, vhat: st.vhat, vRef, sat: u !== uRaw, sc };
  }
  u = clamp(uRaw, uMin, uMax);

  if (c.structure === 'cascade') {
    if (c.useI && c.KiV) integrate(c, st, 'I', sc * c.KiV, vRef - st.vhat, uRaw, u, uMin, uMax);
    if (c.KiO) st.Io = clamp(st.Io + h * sc * c.KiO * e, -c.vMax, c.vMax);
  } else if (ov) {
    const kiz = c.KiZ ?? 0;
    if (c.track) {
      if (c.useI) st.I += h * (sc * c.Ki * e + c.Kaw * (u - ov.uMain));
      st.Iz += h * (kiz * ov.ez + c.Kaw * (u - ov.uLim));
    } else {
      if (c.useI && c.Ki) integrate(c, st, 'I', sc * c.Ki, e, ov.uMain, clamp(ov.uMain, uMin, uMax), uMin, uMax);
      if (kiz) integrate(c, st, 'Iz', kiz, ov.ez, ov.uLim, clamp(ov.uLim, uMin, uMax), uMin, uMax);
    }
  } else if (c.useI && (c.Ki || c.aw === 'backcalc' && st.I !== 0)) {
    integrate(c, st, 'I', sc * c.Ki, e, uRaw, u, uMin, uMax);
  }
  st.lastU = u;
  const res = { e, P, I, D, ff, hover, uRaw, u, rEff: rr, vhat: st.vhat, vRef, sat: u !== uRaw, sc };
  if (ov) res.ov = ov;
  if (gv) res.g = gv;
  return res;
}
