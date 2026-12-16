// Shared builders for mission content.
import * as M from '../../sim/metrics.js';
import { fly as simFly } from '../../sim/engine.js';

export const DRONE = { m: 1, b: 1.2, tau: 0.08, uMin: 0, uMax: 20, g: 9.81 };

export function drone({ params = {}, ctrl = {}, target = { r0: 2 }, duration = 6, init = {}, ...rest } = {}) {
  return {
    plant: 'drone', params: { ...DRONE, ...params },
    ctrl: { Kp: 0, Ki: 0, Kd: 0, Tf: 0.04, h: 0.01, ...ctrl },
    target, duration, init, seed: rest.seed ?? 1, ...rest,
  };
}

export const scene = (o = {}) => ({ time: 'dawn', band: { half: 0.1 }, yMin: -0.4, yMax: 3.2, ground: null, ...o });

// The first-arch contract from the brief.
export const ARCH1 = { ceiling: 2.2, band: 0.1, hold: 1, deadline: 3 };
export function archCheck(run) {
  const pk = M.peak(run.log).y;
  const hd = M.hold(run.log, 2, ARCH1.band, ARCH1.hold, ARCH1.deadline);
  const hit = pk >= ARCH1.ceiling;
  const marks = hd.ok ? [{ t: hd.start, label: `hold starts ${hd.start.toFixed(2)} s`, kind: 'hold' }] : [];
  if (hit) { const h = run.log.find((p) => p.y >= ARCH1.ceiling); marks.push({ t: h.t, label: 'arch strike', kind: 'coach' }); }
  let msg;
  if (hit) msg = `Peak ${pk.toFixed(3)} m: Kestrel struck the 2.20 m arch.`;
  else if (!hd.ok) msg = `Cleared the arch (peak ${pk.toFixed(3)} m) but never held within 10 cm for a full second by 3 s.`;
  else msg = `Peak ${pk.toFixed(3)} m, held within 10 cm from ${hd.start.toFixed(2)} s to ${hd.end.toFixed(2)} s.`;
  return { ok: !hit && hd.ok, msg, marks, holdOk: hd.ok, peak: pk, hold: hd };
}

export const fmtN = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d).replace('-', '−'));
export const sgnN = (v, d = 2) => (v > 0 ? '+' : '') + fmtN(v, d);
export const flyNow = simFly;
export { M };
