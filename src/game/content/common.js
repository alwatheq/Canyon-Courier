// Shared builders for mission content.
import * as M from '../../sim/metrics.js';
import { fly as simFly } from '../../sim/engine.js';
import { L } from '../../i18n.js';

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
  const marks = hd.ok ? [{ t: hd.start, label: L(`يبدأ الثبات ${hd.start.toFixed(2)} s`, `hold starts ${hd.start.toFixed(2)} s`), kind: 'hold' }] : [];
  if (hit) { const h = run.log.find((p) => p.y >= ARCH1.ceiling); marks.push({ t: h.t, label: L('اصطدام بالقوس', 'arch strike'), kind: 'coach' }); }
  let msg;
  if (hit) msg = L(`القمة ${pk.toFixed(3)} m: اصطدم العوسق بالقوس عند 2.20 m.`, `Peak ${pk.toFixed(3)} m: Kestrel hit the arch at 2.20 m.`);
  else if (!hd.ok) msg = L(`نجا من القوس (القمة ${pk.toFixed(3)} m)، ولم يثبت في حدود 10 cm ثانيةً كاملة قبل 3 s.`, `Cleared the arch (peak ${pk.toFixed(3)} m), but did not hold within 10 cm for a full second by 3 s.`);
  else msg = L(`القمة ${pk.toFixed(3)} m، وثبت في حدود 10 cm من ${hd.start.toFixed(2)} s إلى ${hd.end.toFixed(2)} s.`, `Peak ${pk.toFixed(3)} m, and held within 10 cm from ${hd.start.toFixed(2)} s to ${hd.end.toFixed(2)} s.`);
  return { ok: !hit && hd.ok, msg, marks, holdOk: hd.ok, peak: pk, hold: hd };
}

export const fmtN = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d).replace('-', '\u200E−'));
export const sgnN = (v, d = 2) => (v > 0 ? '\u200E+' : '') + fmtN(v, d);
export const flyNow = simFly;
export { M };
