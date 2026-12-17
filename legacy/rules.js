// The shared PID sim comes first (the headless harness loads only this file), then the rules.
// The PID law and the drone, as one pure function shared by the rules, the view and the agent.
// thrust = Kp*e + Ki*sum(e) + Kd*d(e)/dt, clamped by the motors. Hover thrust for the empty
// drone is already trimmed, so downdraft and payload are steady loads the PID terms must carry.
// shortcut: 1-D point mass with linear drag, a first-order motor lag and the derivative taken
// on the measurement; upgrade to an attitude/prop model only if tilt ever becomes part of play.
(() => {
  const DT = 0.02, T = 6.5, CLIMB_AT = 0.5, GATE_AT = 3.2;
  const GAIN = { kp: 3, ki: 2, kd: 1 };             // physical gain per dial notch
  const MAX_NOTCH = 6;
  const UMAX = 12, DRAG = 2, G = 10, PAYLOAD = 0.15;  // N, N*s/m, m/s^2, kg per pickup
  const MOTOR_LAG = 0.12;                            // s: why too much Kp shakes instead of holding
  const CLIMB = { short: 1.5, long: 3.5 };
  const WIDTH = { high: 0.25, low: 0.55 };           // half-width of the rock gate, m
  const ARCH = { high: 0.2, low: 0.45 };             // clearance above the line under an arch, m
  const HEAT_LIMIT = 20, COOLING = 42;               // D-term chatter the motors can shed per second

  // Deterministic altimeter static for rain legs: same leg, same static.
  const staticAt = (legIndex) => {
    let s = (legIndex * 2654435761 + 12345) >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 4294967296 - 0.5) * PARAM.K3.staticLevel; };
  };

  // The three physical constants the lessons rest on. The harness flips one at a time to check
  // that each lesson's outcome really follows from its rule (structureParameters on the game API).
  const STOCK = { K1: { integralGain: GAIN.ki }, K2: { thrustLimit: UMAX }, K3: { staticLevel: 0.06 } };
  let PARAM = JSON.parse(JSON.stringify(STOCK)), rev = 0;
  const memo = new Map();
  const params = () => JSON.parse(JSON.stringify(PARAM));
  const setParam = (rule, key, value) => { if (!Object.hasOwn(STOCK[rule] ?? {}, key)) throw new Error(`no parameter ${rule}.${key}`); PARAM[rule][key] = value; memo.clear(); rev++; };
  const resetParams = () => { if (JSON.stringify(PARAM) !== JSON.stringify(STOCK)) { PARAM = JSON.parse(JSON.stringify(STOCK)); memo.clear(); rev++; } };
  function fly(gains, leg, payload, line, legIndex = 0) {
    const key = [gains.kp, gains.ki, gains.kd, leg.climb, +!!leg.down, +!!leg.gust, +!!leg.arch, leg.rain ? legIndex + 1 : 0, payload, line].join();
    if (!memo.has(key)) { if (memo.size > 4000) memo.clear(); memo.set(key, flyNow(gains, leg, payload, line, legIndex)); }
    return memo.get(key);
  }
  function flyNow(gains, leg, payload, line, legIndex) {
    const kp = gains.kp * GAIN.kp, ki = gains.ki * PARAM.K1.integralGain, kd = gains.kd * GAIN.kd;
    const m = 1 + PAYLOAD * payload, W = (m - 1) * G, H = CLIMB[leg.climb];
    const noise = leg.rain ? staticAt(legIndex) : () => 0;
    // The leg starts from the hover the last tune had settled into while carrying the payload:
    // with integral the sum already holds the weight; with P alone the drone hangs W/Kp low.
    let sum = ki ? W / ki : 0;
    let y = ki || !kp ? 0 : -W / kp;
    let thrust = ki || kp ? W : 0;
    let v = 0, prevMeas = y, dFilt = 0, dPrev = 0, heat = 0, umax = PARAM.K2.thrustLimit;
    let cause = null, at = null, hot = false, worst = 0, miss = 0;
    const trace = [];
    const steps = Math.round(T / DT);
    for (let k = 0; k <= steps; k++) {
      const t = k * DT;
      const sp = t < CLIMB_AT ? 0 : H;
      const meas = y + noise();
      const e = sp - meas;
      sum += e * DT;                                   // no anti-windup: the ideal textbook form
      dFilt += ((-(meas - prevMeas) / DT) - dFilt) * 0.3;
      prevMeas = meas;
      const P = kp * e, I = ki * sum, D = kd * dFilt;
      const u = Math.max(-umax, Math.min(umax, P + I + D));
      heat = Math.max(0, heat + Math.abs(D - dPrev) - COOLING * DT); dPrev = D;
      if (!hot && heat > HEAT_LIMIT) { hot = true; umax = PARAM.K2.thrustLimit * 0.15; }   // cooked motors
      thrust += (u - thrust) * DT / MOTOR_LAG;
      const wind = (leg.down ? -4 : 0) + (leg.gust && t >= 4.2 && t < 4.5 ? -7 : 0);
      const a = (thrust + wind - (hot ? 3 : 0) - W - DRAG * v) / m;
      v += a * DT; y += v * DT;
      if (t >= CLIMB_AT) {
        const ceiling = t >= GATE_AT ? H + (leg.arch ? Math.min(ARCH[line], WIDTH[line]) : WIDTH[line])
          : leg.arch ? H + ARCH[line] : Infinity;
        const floor = t >= GATE_AT ? H - WIDTH[line] : -Infinity;
        miss += Math.max(0, y - ceiling, floor - y) * DT;      // how far outside the rock, for the search heuristic
        const hit = cause ? null : y > ceiling ? 'ceiling' : y < floor ? (hot ? 'heat' : 'floor') : null;
        if (hit) {
          cause = hit; at = t;
          const mag = [Math.abs(P), Math.abs(I), Math.abs(D)];
          worst = mag.indexOf(Math.max(...mag));
        }
      }
      if (k % 3 === 0) trace.push({ t, y, sp, P, I, D, u, sat: Math.abs(P + I + D) > umax, heat, hot });
    }
    return { ok: !cause, cause, at, miss, term: cause ? ['p', 'i', 'd'][worst] : null, hot, trace, H,
      width: WIDTH[line], arch: leg.arch ? ARCH[line] : null, end: y, gap: H - y };
  }

  globalThis.PID_SIM = { fly, DT, T, CLIMB_AT, GATE_AT, GAIN, MAX_NOTCH, CLIMB, WIDTH, ARCH, HEAT_LIMIT, UMAX, params, setParam, resetParams, rev: () => rev };
})();

// Pure rules. No DOM, no Math.random, no Date: only S, the kernel's tools and the shared PID sim.
// A run is eight legs. Per leg: up to three wrench turns on the dials, pick the high or the low
// line through the rock (low is the default), then launch (the idle action). The leg flies itself.
(() => {
  const SIM = globalThis.PID_SIM;
  const DIALS = ['kp', 'ki', 'kd'];
  const HAZARDS = ['arch', 'rain', 'down', 'gust', 'long'];   // forecast order
  // A launch costs two ticks of storm clock; the narrow high line buys one back.
  const LEGS = 8, TURNS = 3, LAUNCH_COST = 2, COST = { high: 1, low: 2 };
  const hazards = (leg) => HAZARDS.filter((h) => h === 'long' ? leg.climb === 'long' : leg[h]);
  const unlocked = (S) => DIALS.slice(0, Math.min(3, S.leg + 1));   // one new dial per opening leg
  const leg = (S) => S.legs[S.leg];
  const steadyLoad = (S) => leg(S).down || S.payload > 0;

  const PROBES = [{ climb: 'short', down: true }, { climb: 'short', gust: true }, { climb: 'long' }, { climb: 'short', arch: true }];
  const plans = new Map();
  // Best tune reachable with the turns left, judged by flying this leg in the sim.
  function plan(S, lowAffordable) {
    const g0 = S.gains, open = unlocked(S), l = leg(S);
    const key = [SIM.rev(), g0.kp, g0.ki, g0.kd, S.turns, S.leg, S.payload, lowAffordable, JSON.stringify(l)].join();
    if (plans.has(key)) return plans.get(key);
    const span = (d) => open.includes(d) ? S.turns : 0;
    let best = null;
    for (let kp = Math.max(0, g0.kp - span('kp')); kp <= Math.min(SIM.MAX_NOTCH, g0.kp + span('kp')); kp++)
      for (let ki = Math.max(0, g0.ki - span('ki')); ki <= Math.min(SIM.MAX_NOTCH, g0.ki + span('ki')); ki++)
        for (let kd = Math.max(0, g0.kd - span('kd')); kd <= Math.min(SIM.MAX_NOTCH, g0.kd + span('kd')); kd++) {
          const dist = Math.abs(kp - g0.kp) + Math.abs(ki - g0.ki) + Math.abs(kd - g0.kd);
          if (dist > S.turns) continue;
          const g = { kp, ki, kd };
          const hi = SIM.fly(g, l, S.payload, 'high', S.leg), lo = SIM.fly(g, l, S.payload, 'low', S.leg);
          const robust = PROBES.filter((p) => SIM.fly(g, p, S.payload, 'high', 0).ok).length;
          const q = (hi.ok ? 0.9 : lo.ok && lowAffordable ? 0.5 + 0.2 / (1 + 4 * hi.miss) : 0.3 / (1 + 4 * lo.miss)) + 0.01 * robust - 0.001 * dist;
          if (!best || q > best.q) best = { q, dist, g, high: hi.ok };
        }
    if (plans.size > 20000) plans.clear();
    plans.set(key, best);
    return best;
  }

  function makeLegs(t) {
    const legs = [{ climb: 'short' }, { climb: 'short', down: true }, { climb: 'long', gust: true }];
    while (legs.length < LEGS) {
      const l = { climb: t.int(0, 2) ? 'short' : 'long' };
      const pool = ['arch', 'rain', 'down', 'gust'];
      const first = pool.splice(t.int(0, pool.length - 1), 1)[0];
      l[first] = true;
      if (t.int(0, 1)) l[pool[t.int(0, pool.length - 1)]] = true;
      if ([3, 4, 6].includes(legs.length)) l.pickup = true;
      if (legs.length >= 5) l.rain = true;                  // the storm front: rain on the last three legs
      legs.push(l);
    }
    return legs;
  }

  const RULES = {
    init(seed, t) {
      return {
        leg: 0, legsTotal: LEGS, legs: makeLegs(t), gains: { kp: 0, ki: 0, kd: 0 }, turns: TURNS,
        payload: 0, line: 'low', turnsMax: TURNS, delivered: 0, broken: 0, target: 5, clock: 14, clockMax: 14, level: 2, score: 0, last: null, results: [],
        lastAction: null, events: [],
      };
    },
    actions(S) {
      const out = [];
      if (S.turns > 0) for (const d of unlocked(S)) {
        if (S.gains[d] < SIM.MAX_NOTCH) out.push({ id: `${d}-up`, type: 'dial', at: `dial-${d}` });
        if (S.gains[d] > 0) out.push({ id: `${d}-down`, type: 'dial', at: `dial-${d}` });
      }
      if (S.line === 'low') out.push({ id: 'take-high', at: 'line-high' });   // once per leg, no way back: keeps a leg finite
      out.push({ id: 'launch', idle: true, at: 'kestrel' });
      return out;
    },
    apply(S, a) {
      S.events = [];
      S.lastAction = a.id;
      const turn = /^(kp|ki|kd)-(up|down)$/.exec(a.id);
      if (turn) {
        S.gains[turn[1]] += turn[2] === 'up' ? 1 : -1;
        S.turns -= 1;
        S.events.push({ kind: 'turn', at: `dial-${turn[1]}` });
        return;
      }
      if (a.id === 'take-high') { S.line = 'high'; S.clock += 1; S.events.push({ kind: 'route', at: `line-${S.line}` }); return; }
      const line = S.line;
      const r = SIM.fly(S.gains, leg(S), S.payload, line, S.leg);
      S.last = { leg: S.leg, line, gains: { ...S.gains }, payload: S.payload, ok: r.ok, cause: r.cause, term: r.term,
        gap: Math.round(r.gap * 100) / 100 };
      if (r.ok) { S.delivered += 1; S.score += 1; } else S.broken += 1;
      S.results.push(r.ok);
      S.clock -= LAUNCH_COST + (line === 'high' && !r.ok ? 1 : 0);   // a crash on the narrow line loses the tick it bought
      S.events.push({ kind: r.ok ? 'deliver' : 'break', at: 'kestrel' });
      S.leg += 1; S.turns = TURNS; S.line = 'low';
      if (S.leg < LEGS && leg(S).pickup) S.payload += 1;
    },
    status(S) {
      if (S.broken > S.legsTotal - S.target) return 'lost';                    // too many vials gone
      if (S.leg >= S.legsTotal) return S.delivered >= S.target ? 'won' : 'lost';   // home: the clock no longer matters
      if (S.clock <= 0) return 'lost';                                          // storm caught up with legs still to fly
      return 'playing';
    },
    lossCause(S) { return S.broken > S.legsTotal - S.target ? 'broken' : 'clock'; },
    phase(S) { return S.leg < 3 ? 'bench' : S.leg < 5 ? 'canyon' : 'storm'; },
    // Search heuristic only: vials home, plus how good a tune the wrench turns left can still
    // reach for this leg, minus the turns still needed to get there.
    progress(S) {
      if (S.leg >= S.legsTotal) return S.delivered / S.legsTotal;
      const slack = S.clock - (S.line === 'high' ? 1 : 0) - (S.legsTotal - S.leg);          // spare storm clock for low lines
      const p = plan(S, slack > 1);
      const routed = S.line === (p.high ? 'high' : 'low') ? 0.03 : 0;
      return Math.max(0, (S.delivered - 0.6 * S.broken + p.q - 0.02 * p.dist + routed + 0.05 * Math.min(slack, 3)) / S.legsTotal) * (slack < 1 ? 0.3 : 1);
    },
    hazards, unlocked, COST, TURNS, HAZARDS,
    // K1 steady load wants the integral, not more P. K2 integral winds up on a long climb.
    // K3 derivative turns altimeter static into motor heat.
    tags(S, a) {
      if (S.leg >= S.legsTotal) return [];
      const l = leg(S), g = S.gains, out = [];
      if (steadyLoad(S) && unlocked(S).includes('ki')) {      // "push harder with P, the integral is optional"
        if (g.ki === 0 && /^k[pd]-/.test(a.id)) out.push('K1:violate');
        if (g.ki === 1 && a.id === 'ki-down') out.push('K1:violate');
        if (g.ki === 0 && a.id === 'ki-up') out.push('K1:follow');
      }
      if (l.climb === 'long' || l.arch) {                      // "more integral is always safer"
        if (g.ki >= 1 && a.id === 'ki-up') out.push('K2:violate');
        if (g.ki >= 2 && a.id === 'ki-down') out.push('K2:follow');
      }
      if (l.rain) {                                            // "more derivative is always calmer"
        if (a.id === 'kd-up') out.push('K3:violate');
        if (g.kd >= 3 && a.id === 'kd-down') out.push('K3:follow');
      }
      return out;
    },
    env: {
      observe(S) {
        const l = S.legs[Math.min(S.leg, S.legsTotal - 1)], next = S.legs[S.leg + 1];
        return {
          leg: S.leg, legs: S.legsTotal, target: S.target, delivered: S.delivered, broken: S.broken,
          clock: S.clock, turns: S.turns, payload: S.payload, line: S.line,
          kp: S.gains.kp, ki: S.gains.ki, kd: S.gains.kd,
          hazards: hazards(l), nextHazard: next ? hazards(next)[0] ?? 'calm' : 'none',
          lastOk: S.last ? S.last.ok : null, lastCause: S.last?.cause ?? null, lastGap: S.last?.gap ?? 0,
        };
      },
      // Three challenges: 1 calm season (one hazard a leg, long clock), 2 storm season, 3 hurricane
      // (an extra hazard on every canyon leg, short clock).
      task({ difficulty }) { return { level: difficulty, clock: [13, 14, 13][difficulty - 1] }; },
      setup(S, { spec }) {
        S.level = spec.level; S.clock = S.clockMax = spec.clock;
        S.legs = S.legs.map((l, i) => {
          if (i < 3 || spec.level === 2) return l;
          if (spec.level === 1) { const keep = l.rain ? 'rain' : hazards(l).find((h) => h !== 'long'); return { climb: l.climb, ...(keep && { [keep]: true }), ...(l.pickup && { pickup: true }) }; }
          return { ...l, ...(l.gust ? { down: true } : { gust: true }) };
        });
      },
      verify(S) {
        const outcome = RULES.status(S);
        return { success: outcome === 'won', outcome, score: S.score };
      },
      counterfactual(S) {
        const variants = [{ ...S, seed: (S.seed ^ 1) >>> 0 }, { ...S, _rng: (S._rng ^ 1) >>> 0 }];
        if (S.leg + 2 < S.legsTotal) variants.push({
          ...S, legs: S.legs.map((l, i) => i > S.leg + 1 ? { ...l, rain: !l.rain, climb: l.climb === 'long' ? 'short' : 'long' } : l),
        });
        return variants;
      },
    },
  };
  (typeof window === 'undefined' ? globalThis : window).GAME_RULES = RULES;   // node agents have no window
})();
