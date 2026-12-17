// Expedition rules and route viability. Seeds tested are listed in each test name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/game/expedition.js';

const route = (cost, penalty = 2, id = 'R') => ({ id, kind: 'test', cost, penalty });
const SEEDS = [0, 1, 2, 3, 4, 5];

test('fifth delivery that spends the final hour still wins (delivery resolves before the clock)', () => {
  let s = { ...E.newExpedition(1), clock: 3, delivered: 4 };
  s = E.resolveLeg(s, route(3), true);
  assert.equal(s.clock, 0);
  assert.equal(s.delivered, 5);
  assert.equal(s.won, true);
  assert.notEqual(s.status, 'lost');
});

test('a route that costs more hours than remain cannot be committed (no leg ends after expiry)', () => {
  const s = { ...E.newExpedition(1), clock: 2, delivered: 4 };
  assert.equal(E.affordable(s, route(3)), false);
  assert.throws(() => E.resolveLeg(s, route(3), true));
  assert.equal(E.checkStuck(s, [route(3), route(5)]).status, 'lost');
  assert.equal(E.checkStuck(s, [route(2), route(5)]).status, 'playing');
});

test('early success: five vials win immediately with hours to spare; optional rescues keep the win', () => {
  let s = E.newExpedition(2);
  for (let i = 0; i < 5; i++) s = E.resolveLeg(s, route(2), true);
  assert.equal(s.won, true); assert.equal(s.status, 'won'); assert.equal(s.clock, 8);
  s = E.resolveLeg(s, route(3), false);                    // failed rescue
  assert.equal(s.won, true); assert.equal(s.delivered, 5); assert.equal(s.clock, 3);
  s = E.resolveLeg(s, route(3), true);                     // rescue on the last hours
  assert.equal(s.rescues, 1); assert.equal(s.won, true); assert.equal(s.status, 'over');
  assert.equal(E.stopRescues({ ...E.newExpedition(3), won: true, status: 'won' }).status, 'over');
});

test('net cost shown before commitment equals what the clock actually loses', () => {
  for (const [c, p] of [[2, 3], [3, 2], [5, 1]]) {
    const r = route(c, p), nc = E.netCost(r), s0 = E.newExpedition(4);
    assert.equal(E.resolveLeg(s0, r, true).clock - s0.clock, nc.success);
    assert.equal(E.resolveLeg(s0, r, false).clock - s0.clock, nc.failure);
  }
});

test('genuine loss: failures run the clock out before five vials', () => {
  let s = E.newExpedition(5);
  s = E.resolveLeg(s, route(5, 1), true);
  s = E.resolveLeg(s, route(5, 1), false);
  s = E.resolveLeg(s, route(3, 2), true);
  assert.equal(s.status, 'playing'); assert.equal(s.clock, 4);
  s = E.resolveLeg(s, route(3, 2), false);
  assert.equal(s.status, 'lost'); assert.equal(s.won, false); assert.equal(s.delivered, 2);
});

test(`every offered route has a viable tune that passes in the real simulation, and its default tune fails (seeds ${SEEDS.join(', ')}, legs 1–7)`, () => {
  let n = 0;
  for (const seed of SEEDS) for (let leg = 0; leg < 7; leg++) {
    const offers = E.makeOffers(seed, leg);
    assert.equal(offers.length, 3, `seed ${seed} leg ${leg}`);
    assert.deepEqual(offers.map((o) => o.cost), [5, 3, 2]);
    for (const r of offers) {
      n++;
      assert.ok(r.viable, `${r.id} has no viable tune`);
      for (const k of Object.keys(r.viable)) assert.ok([...r.params, ...r.choices].includes(k), `viable tune uses only exposed controls (${k})`);
      assert.equal(E.gradeRoute(r, E.flyRoute(r, r.viable).log).ok, true, `${r.id} viable tune re-check`);
      assert.equal(E.gradeRoute(r, E.flyRoute(r, {}).log).ok, false, `${r.id} default tune must not pass`);
    }
  }
  assert.equal(n, SEEDS.length * 21);
});

test('early legs vary within chapters 1–4 concepts; later legs draw on chapters 5–8 (seeds 0–11)', () => {
  const early = new Set(), firstLegs = new Set();
  for (let seed = 0; seed < 12; seed++) {
    const o0 = E.makeOffers(seed, 0, { verify: false }), o1 = E.makeOffers(seed, 1, { verify: false });
    for (const r of [...o0, ...o1]) { assert.ok(['arch', 'draft', 'gusts'].includes(r.kind), r.kind); early.add(r.kind); }
    firstLegs.add(o0.map((r) => `${r.kind}:${r.contract.r}`).join('|'));
    for (const r of E.makeOffers(seed, 2, { verify: false })) assert.ok(['limit', 'noise', 'delay', 'pickup'].includes(r.kind));
  }
  assert.equal(early.size, 3, 'all three early concepts appear');
  assert.equal(firstLegs.size, 12, 'every seed opens with a different first leg');
});

test('replaying one preset does not win: fixed presets on a fixed route tier (seeds 0–7)', () => {
  const presets = [{ Kp: 4, Kd: 2, Ki: 1, Tf: 0.04, ff: 0, aw: 'conditional' }, { Kp: 6, Kd: 2.5, Ki: 1, Tf: 0.04, ff: 0, aw: 'conditional' }, { Kp: 5, Kd: 2.5, Ki: 2, Tf: 0.1, ff: 2, aw: 'backcalc' }];
  const cache = new Map(); const offersOf = (s, l) => { const k = `${s}:${l}`; if (!cache.has(k)) cache.set(k, E.makeOffers(s, l)); return cache.get(k); };
  let wins = 0, runs = 0, skilled = 0;
  for (let seed = 0; seed < 8; seed++) {
    for (const p of presets) for (const tier of ['long way', 'standard', 'short cut']) {
      let s = E.newExpedition(seed); runs++;
      while (s.status === 'playing') {
        const offers = offersOf(seed, s.leg); s = E.checkStuck(s, offers); if (s.status !== 'playing') break;
        const aff = offers.filter((r) => E.affordable(s, r));
        const r = aff.find((x) => x.tier === tier) ?? aff.sort((a, b) => a.cost - b.cost)[0];
        const t = {}; for (const k of [...r.params, ...r.choices]) t[k] = p[k];
        s = E.resolveLeg(s, r, E.gradeRoute(r, E.flyRoute(r, t).log).ok);
      }
      if (s.won) wins++;
    }
    // A player who tunes each leg (the verified tune) and takes the cheapest route wins.
    let s = E.newExpedition(seed);
    while (s.status === 'playing') { const offers = offersOf(seed, s.leg); const r = offers.filter((x) => E.affordable(s, x)).sort((a, b) => a.cost - b.cost)[0]; s = E.resolveLeg(s, r, E.gradeRoute(r, E.flyRoute(r, r.viable).log).ok); }
    if (s.won) skilled++;
  }
  assert.ok(wins <= Math.ceil(runs * 0.05), `preset wins ${wins}/${runs}`);
  assert.equal(skilled, 8);
});

test('checkContract on a pickup contract with a log shorter than floorT0 does not throw (plan screen dummy log)', () => {
  const c = { r: 1.8, band: 0.1, hold: 1.5, deadline: 7, t0: 2, floorY: 1.5, floorT0: 2 };
  const r = E.checkContract(c, [{ t: 0, y: 0, u: 0 }, { t: 1, y: 0, u: 0 }]);
  const floor = r.items.find((i) => i.id === 'floor');
  assert.equal(floor.label, 'never below 1.5 m after 2 s');
  assert.equal(floor.value, null);
});
