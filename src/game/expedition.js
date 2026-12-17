// Expedition — seeded routes up the storm canyon. Pure logic (no DOM): route generation, the storm
// clock, win/loss rules and the viability search that guarantees every scored route can be flown.
//
// Rules (from the brief):
//  • Deliver five vials for an immediate win. Remaining legs are optional rescues; the win is kept.
//  • A successful fifth delivery on the leg that uses the last hour of the clock still wins: the
//    delivery resolves before the clock is checked. Routes that cost more hours than remain are not
//    offered as playable, so no leg can end after the storm closes.
//  • Every route shows its exact net cost before commitment: hours on success, hours on failure
//    (cost + penalty), and the vial.
//  • Early legs vary within concepts taught in chapters 1–4; later legs draw on chapters 5–8.
//  • No limit on tuning changes (“wrenches”): retuning is free before launch; only time is scarce.
//  • A route is only offered if a viability search finds a tune, using the exposed controls only,
//    that passes its contract in the real simulation.

import { fly } from '../sim/engine.js';
import { createRng, hashSeed } from '../sim/rng.js';
import * as M from '../sim/metrics.js';
import { L } from '../i18n.js';

export const CLOCK_HOURS = 18;
export const VIALS_TO_WIN = 5;

const DRONE = { m: 1, b: 1.2, tau: 0.08, uMin: 0, uMax: 20, g: 9.81, ground: null };
const r2 = (v) => Math.round(v * 100) / 100;
// Display names of the route kinds (the kind ids themselves never change).
export const KIND_NAMES = { arch: L('صعود تحت الصخرة الناتئة', 'Overhang climb'), draft: L('شِعب التيار الهابط', 'Downdraft gully'), gusts: L('حافة الهبّات', 'Gust ledge'), limit: L('هبوط بمحرك واهن', 'Weak-motor descent'), noise: L('مضيق المطر', 'Rain gorge'), delay: L('ممرّ المرحِّل البعيد', 'Long-relay pass'), pickup: L('التقاطٌ عند الحافة', 'Ledge pickup') };
const between = (rng, lo, hi, step = 0.05) => +(Math.round((lo + (hi - lo) * rng.next()) / step) * step).toFixed(3);

function drone(over = {}) {
  return {
    plant: 'drone',
    params: { ...DRONE, ...(over.params || {}) },
    ctrl: { Kp: 4, Ki: 0, Kd: 0, Tf: 0.04, h: 0.01, aw: 'none', ...(over.ctrl || {}) },
    sensor: over.sensor || {}, actuator: over.actuator || {},
    target: over.target || { r0: 2 },
    init: over.init || { y: 0 },
    disturbances: over.disturbances || [], schedule: over.schedule || [],
    duration: over.duration ?? 6, seed: over.seed ?? 1,
  };
}

// ---- contracts ----------------------------------------------------------------------------------
// { r, band, hold, deadline, t0, ceiling:{y,t1}, floorY, uStd:{max,t0}, label }
export function checkContract(c, log) {
  const out = [];
  const hd = M.hold(log, c.r, c.band, c.hold, c.deadline, c.t0 ?? 0);
  out.push({ id: 'hold', ok: hd.ok, label: L(`الزم ±${c.band} m حول ${c.r} m مدة ${c.hold} s متصلة، قبل ${c.deadline} s`, `Hold ±${c.band} m of ${c.r} m for ${c.hold} s in a row, done by ${c.deadline} s`), value: hd.ok ? hd.end : null });
  // The planning screen lists labels from a 1 s dummy log, so a window past its end must not throw.
  if (c.ceiling) { const pk = M.peak(log, { t1: c.ceiling.t1 }); out.push({ id: 'ceiling', ok: !!pk && pk.y <= c.ceiling.y, label: L(`ابقَ تحت الصخرة الناتئة (${c.ceiling.y} m) حتى ${c.ceiling.t1} s`, `Stay under the overhang (${c.ceiling.y} m) until ${c.ceiling.t1} s`), value: pk?.y ?? null }); }
  if (c.floorY != null) { const tr = M.trough(log, { t0: c.floorT0 ?? 0 }); out.push({ id: 'floor', ok: !!tr && tr.y >= c.floorY, label: L(`لا تنزل تحت ${c.floorY} m${c.floorT0 ? ` بعد ${c.floorT0} s` : ''}`, `Never below ${c.floorY} m${c.floorT0 ? ` after ${c.floorT0} s` : ''}`), value: tr?.y ?? null }); }
  if (c.uStd) { const sd = M.stdIn(log, 'u', c.uStd.t0, Infinity); out.push({ id: 'ustd', ok: sd <= c.uStd.max, label: L(`اهتزاز الدفع (انحرافه المعياري $\\sigma_u$) لا يزيد على ${c.uStd.max} N بعد ${c.uStd.t0} s`, `Thrust jitter (its standard deviation $\\sigma_u$) at most ${c.uStd.max} N after ${c.uStd.t0} s`), value: sd }); }
  return { ok: out.every((x) => x.ok), items: out };
}

// ---- route templates ----------------------------------------------------------------------------
// Each returns a route body; `hard` in [0, 1] tightens the contract (cheaper route, more risk).
const TEMPLATES = {
  // Chapter 2–3: momentum and the brake — climb under an overhang and settle.
  arch: (rng, hard) => {
    const r = between(rng, 1.3, 2.6), m = between(rng, 0.75, 1.35);
    const ceil = r2(r + 0.25 - 0.1 * hard), dl = r2(2.9 - 0.7 * hard);
    return {
      concept: 'arch', chapters: L('الفصلان 2–3', 'Ch 2–3'), name: KIND_NAMES.arch,
      desc: L(`اصعد إلى ${r} m تحت صخرة ناتئة ارتفاعها ${ceil} m. كتلة العوسق ${m} kg، ودفع التحويم محسوب لكتلة 1 kg.`, `Climb to ${r} m under an overhang ${ceil} m high. The Kestrel's mass is ${m} kg; the hover thrust is set for a mass of 1 kg.`),
      cfg: drone({ params: { m }, ctrl: { Kp: 4, Kd: 0, Ki: 0 }, target: { r0: r }, duration: 6, init: { y: 0, Fmatch: true } }),
      params: ['Kp', 'Kd'], choices: [],
      contract: { r, band: 0.1, hold: 1, deadline: dl, ceiling: { y: ceil, t1: dl } },
    };
  },
  // Chapter 4: a steady downdraft needs memory.
  draft: (rng, hard) => {
    const r = between(rng, 1.5, 2.2), Fd = between(rng, 1.5, 3);
    const band = r2(0.1 - 0.04 * hard), dl = r2(6 - 2 * hard);
    return {
      concept: 'draft', chapters: L('الفصل 4', 'Ch 4'), name: KIND_NAMES.draft,
      desc: L(`تيار هابط ثابت قوته ${Fd} N يدفع العوسق إلى أسفل طوال الطريق. اصعد إلى ${r} m والزمه في شريط ضيق.`, `A steady ${Fd} N downdraft pushes the Kestrel down the whole way. Climb to ${r} m and hold it in a narrow band.`),
      cfg: drone({ ctrl: { Kp: 6, Kd: 2.5, Ki: 0 }, target: { r0: r }, duration: 8, disturbances: [{ type: 'load', t0: 0, F: Fd }] }),
      params: ['Kp', 'Ki', 'Kd'], choices: [],
      contract: { r, band, hold: 1.5, deadline: dl, ceiling: { y: r2(r + 0.4), t1: 8 } },
    };
  },
  // Chapter 3: gusts while hovering — the brake against real motion.
  gusts: (rng, hard) => {
    const r = between(rng, 1.4, 2), F = between(rng, 5, 8, 0.5), t1 = between(rng, 1, 1.6), t2 = r2(t1 + between(rng, 1.4, 2.2));
    const floor = r2(r - 0.3 + 0.12 * hard);
    return {
      concept: 'gusts', chapters: L('الفصلان 2–3', 'Ch 2–3'), name: KIND_NAMES.gusts,
      desc: L(`حوِّم عند ${r} m فوق حافة. تضربك هبّتان هابطتان، قوة كلٍّ منهما نحو ${F} N، عند ${t1} s ثم عند ${t2} s. لا تنزل تحت ${floor} m.`, `Hover at ${r} m above a ledge. Two downward gusts of about ${F} N each hit you, at ${t1} s and then at ${t2} s. Do not sink below ${floor} m.`),
      cfg: drone({ ctrl: { Kp: 4, Kd: 0.5 }, target: { r0: r }, init: { y: r }, duration: 6, disturbances: [{ type: 'gust', t: t1, dur: 0.4, F }, { type: 'gust', t: t2, dur: 0.4, F }] }),
      params: ['Kp', 'Kd'], choices: [],
      contract: { r, band: 0.1, hold: 1, deadline: 6, t0: t2 + 0.4, floorY: floor },
    };
  },
  // Chapter 5: a weak motor and windup on the way down.
  limit: (rng, hard) => {
    const uMax = between(rng, 12.5, 14, 0.5), r1 = between(rng, 6.5, 7.5), r2v = r2(r1 - 3);
    const over = r2(r2v + 2.5 - 0.5 * hard), dl = r2(12.5 - 1 * hard);
    return {
      concept: 'limit', chapters: L('الفصل 5', 'Ch 5'), name: KIND_NAMES.limit,
      desc: L(`محرك مُتعَب (أقصى دفعه ${uMax} N) يصعد إلى ${r1} m، ثم ينزل عند 4 s إلى ${r2v} m تحت حافة ارتفاعها ${over} m.`, `A tired motor (${uMax} N max thrust) climbs to ${r1} m, then at 4 s drops to ${r2v} m under a ledge ${over} m high.`),
      cfg: drone({ params: { uMax }, ctrl: { Kp: 5, Kd: 3, Ki: 3, aw: 'none' }, target: { r0: r1, steps: [{ t: 4, r: r2v }] }, duration: 14 }),
      params: ['Ki'], choices: ['aw'],
      contract: { r: r2v, band: 0.15, hold: 1.5, deadline: dl, t0: 4, ceiling: null, floorY: null, overhang: { y: over, t0: 4 } },
    };
  },
  // Chapter 6: a noisy altimeter — smooth thrust without losing the hold.
  noise: (rng, hard) => {
    const r = between(rng, 1.5, 2.2), sd = between(rng, 0.015, 0.03, 0.005), F = between(rng, 4, 6, 0.5);
    const uMax = r2(1.2 - 0.3 * hard), floor = r2(r - 0.3 + 0.08 * hard);
    return {
      concept: 'noise', chapters: L('الفصل 6', 'Ch 6'), name: KIND_NAMES.noise,
      desc: L(`مطر على مقياس الارتفاع ($\\sigma \\approx ${sd}\\,\\mathrm{m}$) وهبّة قوتها ${F} N عند 3.5 s. لا تدع اهتزاز الدفع يزيد على ${uMax} N لتسلم المحركات، ولا تنزل تحت ${floor} m.`, `Rain on the altimeter ($\\sigma \\approx ${sd}\\,\\mathrm{m}$) and a ${F} N gust at 3.5 s. Keep the thrust jitter at or below ${uMax} N so the motors survive, and do not sink below ${floor} m.`),
      cfg: drone({ ctrl: { Kp: 6, Kd: 3, Tf: 0.01 }, sensor: { noise: sd }, target: { r0: r }, init: { y: r }, duration: 7, seed: 11, disturbances: [{ type: 'gust', t: 3.5, dur: 0.4, F }] }),
      params: ['Kd', 'Tf'], choices: [],
      contract: { r, band: 0.15, hold: 1.5, deadline: 7, t0: 4, uStd: { max: uMax, t0: 0.5 }, floorY: floor },
    };
  },
  // Chapter 7: relay delay — the old tune rings.
  delay: (rng, hard) => {
    const r = between(rng, 1.5, 2.2), d = between(rng, 0.08, 0.14, 0.01);
    const dl = r2(3.0 - 0.6 * hard);
    return {
      concept: 'delay', chapters: L('الفصل 7', 'Ch 7'), name: KIND_NAMES.delay,
      desc: L(`يضيف المرحِّل اللاسلكي زمنًا ميتًا قدره ${d} s بين الأمر والمحرك. اصعد إلى ${r} m واستقر عنده.`, `The radio relay adds ${d} s of dead time between the command and the motor. Climb to ${r} m and settle there.`),
      cfg: drone({ ctrl: { Kp: 10, Kd: 1.5 }, actuator: { delay: d }, target: { r0: r }, duration: 7 }),
      params: ['Kp', 'Kd'], choices: [],
      contract: { r, band: 0.1, hold: 1, deadline: dl, ceiling: { y: r2(r + 0.25), t1: 7 } },
    };
  },
  // Chapter 8: a scheduled pickup — feedforward for the known weight.
  pickup: (rng, hard) => {
    const r = between(rng, 1.5, 2), mp = between(rng, 0.3, 0.6), tp = 2;
    const floor = r2(r - 0.3 + 0.1 * hard);
    return {
      concept: 'pickup', chapters: L('الفصل 8', 'Ch 8'), name: KIND_NAMES.pickup,
      desc: L(`حوِّم عند ${r} m، وعند ${tp} s تلتقط صندوق دواء كتلته ${mp} kg (معلومة سلفًا). لا تنزل تحت ${floor} m.`, `Hover at ${r} m; at ${tp} s you pick up a ${mp} kg medicine crate (known in advance). Do not sink below ${floor} m.`),
      cfg: drone({ ctrl: { Kp: 6, Kd: 2.5, Ki: 0.5 }, target: { r0: r }, init: { y: r }, duration: 7, schedule: [{ t: tp, path: 'params.payload', value: mp, label: L(`التقاط ${mp} kg`, `pickup ${mp} kg`) }] }),
      params: ['ff', 'Kp'], choices: [], ffAt: tp,
      contract: { r, band: 0.1, hold: 1.5, deadline: 7, t0: tp, floorY: floor, floorT0: tp },
    };
  },
};

// Overhang check used by the weak-motor route (a ceiling that starts at t0).
function overhangOk(c, log) { if (!c.overhang) return { ok: true }; const pk = M.peak(log, { t0: c.overhang.t0 + 0.5 }); return { ok: pk.y <= c.overhang.y, value: pk.y, label: L(`ابقَ تحت الحافة (${c.overhang.y} m) بعد النزول`, `Stay under the ledge (${c.overhang.y} m) after the drop`) }; }
export function gradeRoute(route, log) {
  const r = checkContract(route.contract, log);
  if (route.contract.overhang) { const o = overhangOk(route.contract, log); r.items.push({ id: 'overhang', ...o }); r.ok = r.ok && o.ok; }
  return r;
}

// Feedforward routes apply ff only from the pickup moment (the player sets the size).
export function routeCfg(route, tune = {}) {
  const cfg = JSON.parse(JSON.stringify(route.cfg));
  for (const [k, v] of Object.entries(tune)) {
    if (k === 'aw') cfg.ctrl.aw = v; else cfg.ctrl[k] = v;
  }
  if (route.ffAt != null) {
    const ff = cfg.ctrl.ff || 0; cfg.ctrl.ff = 0;
    cfg.schedule = [...(cfg.schedule || []), { t: route.ffAt, path: 'ctrl.ff', value: ff }];
  }
  return cfg;
}

export function flyRoute(route, tune) { const sim = fly(routeCfg(route, tune)); return { cfg: sim.cfg, log: sim.log }; }

// ---- viability search ---------------------------------------------------------------------------
const GRID = {
  Kp: [4, 6, 8, 3, 10, 12, 5, 14],
  Kd: [2, 2.5, 3, 1.5, 4, 1, 5, 0.5],
  Ki: [1, 2, 0.5, 3, 4, 6],
  Tf: [0.04, 0.08, 0.12, 0.2, 0.3],
  ff: [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6],
  aw: ['conditional', 'backcalc', 'none'],
};
export function findViable(route, maxTries = 400) {
  const keys = [...route.params, ...route.choices];
  const lists = keys.map((k) => GRID[k]);
  let tries = 0;
  const idx = keys.map(() => 0);
  // Iterate the product, most promising values first (each list is ordered by prior).
  while (tries < maxTries) {
    const tune = {}; keys.forEach((k, i) => { tune[k] = lists[i][idx[i]]; });
    tries++;
    if (gradeRoute(route, flyRoute(route, tune).log).ok) return { tune, tries };
    let i = 0; while (i < idx.length) { idx[i]++; if (idx[i] < lists[i].length) break; idx[i] = 0; i++; }
    if (i === idx.length) break;
  }
  return null;
}

// ---- legs and offers ----------------------------------------------------------------------------
const POOLS = { early: ['arch', 'draft', 'gusts'], mid: ['limit', 'noise', 'delay', 'pickup'], late: ['arch', 'draft', 'gusts', 'limit', 'noise', 'delay', 'pickup'] };
// Cost tiers for the three routes of a leg: a long safe way, a standard way, a short risky way.
const TIERS = [{ cost: 5, hard: 0, penalty: 1, label: L('الطريق الطويل', 'Long way') }, { cost: 3, hard: 0.5, penalty: 2, label: L('الطريق المعتاد', 'Standard way') }, { cost: 2, hard: 1, penalty: 3, label: L('الطريق المختصر', 'Short cut') }];

export function tierOf(legIndex) { return legIndex < 2 ? 'early' : legIndex < 4 ? 'mid' : 'late'; }

export function makeOffers(seed, legIndex, { verify = true } = {}) {
  const pool = POOLS[tierOf(legIndex)];
  const out = [];
  for (let i = 0; i < TIERS.length; i++) {
    let route = null;
    for (let attempt = 0; attempt < 6 && !route; attempt++) {
      const rng = createRng(hashSeed('exp', seed, legIndex, i, attempt));
      const kind = pool[Math.floor(rng.next() * pool.length)];
      const T = TIERS[i];
      const body = TEMPLATES[kind](rng, T.hard);
      const cand = { id: `L${legIndex + 1}-${i + 1}`, leg: legIndex, tier: T.label, cost: T.cost, penalty: T.penalty, kind, ...body };
      if (!verify) { route = cand; break; }
      const v = findViable(cand);
      if (v) route = { ...cand, viable: v.tune, viableTries: v.tries };
    }
    if (route) out.push(route);
  }
  // Early legs: vary the concepts — avoid three routes of the same kind.
  return out;
}

// ---- the expedition state machine ---------------------------------------------------------------
export function newExpedition(seed, clock = CLOCK_HOURS) {
  return { seed, clock, clock0: clock, delivered: 0, leg: 0, status: 'playing', won: false, rescues: 0, history: [] };
}

// Exact net costs shown before commitment.
export function netCost(route) {
  return { success: -route.cost, failure: -(route.cost + route.penalty), vialOnSuccess: 1 };
}

export function affordable(state, route) { return route.cost <= state.clock; }

// Apply a resolved leg. Delivery is resolved before the clock: a fifth success that spends the last
// hour wins. A failure spends cost + penalty (never below zero).
export function resolveLeg(state, route, success) {
  if (state.status === 'lost' || state.status === 'over') throw new Error('expedition finished');
  if (!affordable(state, route)) throw new Error('route not affordable');
  const s = { ...state, history: [...state.history] };
  const spent = success ? route.cost : route.cost + route.penalty;
  s.clock = Math.max(0, s.clock - spent);
  const wasWon = s.won;
  if (success) { if (wasWon) s.rescues++; else s.delivered++; }
  s.history.push({ leg: s.leg, route: route.id, kind: route.kind, cost: route.cost, penalty: route.penalty, success, clockAfter: s.clock, rescue: wasWon });
  s.leg++;
  if (!wasWon && s.delivered >= VIALS_TO_WIN) { s.won = true; s.status = 'won'; }
  if (!s.won && s.status === 'playing' && s.clock <= 0) s.status = 'lost';
  if (s.won && s.clock <= 0) s.status = 'over';
  return s;
}

// After offers are known: no affordable route left means the storm has closed.
export function checkStuck(state, offers) {
  if (state.status === 'playing' && !offers.some((r) => affordable(state, r))) return { ...state, status: 'lost' };
  if (state.status === 'won' && !offers.some((r) => affordable(state, r))) return { ...state, status: 'over' };
  return state;
}

export function stopRescues(state) { return state.won ? { ...state, status: 'over' } : state; }
