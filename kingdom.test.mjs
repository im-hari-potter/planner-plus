// v3.7: Managing Miscellania, as the server works it out (managing_miscellania.rs2, rev 289: kingdomdata.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINGDOM, JOBS, simulate, yields, worthOf, best, approvalPct, approvalPoints, payOf, coffersForMax, ALL_ITEMS } from './kingdom.js';
import { ITEMS } from './gamedata.js';

test("the server's numbers: 10 workers; the coffers pay 5 and a tenth a day, 50,000 at most; four jobs; herbs a roll of 46", () => {
  assert.equal(KINGDOM.workers, 10);
  assert.deepEqual(KINGDOM.pay, { base: 5, div: 10, max: 50000 });
  assert.deepEqual(KINGDOM.effect, { mul: 100, div: 8333, pointsMax: 262143, pct: 100 });
  assert.deepEqual(KINGDOM.approval, { full: 127, min: 32, base: 3, mul: 2, div: 29 });
  assert.deepEqual([KINGDOM.coffersMax, KINGDOM.start, KINGDOM.div, KINGDOM.catchUp], [5000000, 10000, 2048, 30]);
  assert.deepEqual(JOBS.map(j => [j.key, j.mul]), [['wood', 102], ['mine', 60], ['fish', 100], ['herb', 5]]);
  const herbs = JOBS.find(j => j.key === 'herb');
  assert.equal(herbs.herbs.reduce((t, h) => t + h.weight, 0), herbs.of);
  assert.equal(herbs.herbs.find(h => h.slug === 'ranarr_weed').weight, 3);
  // every item they bring in is one the planner knows (and prices)
  for (const slug of ALL_ITEMS) assert.ok(ITEMS[slug], slug);
});

test('a day: the pay, what it buys, and approval falling (to 32 at the least, and up to it from below)', () => {
  assert.deepEqual([payOf(0), payOf(3), payOf(9), payOf(10000), payOf(499940), payOf(499950), payOf(5000000)], [0, 3, 5, 1005, 49999, 50000, 50000]);
  assert.equal(coffersForMax(1), 499950);
  assert.equal(coffersForMax(7), 799950);
  // 50,000 a day at full approval: 600 effectiveness, 762 points
  const s = simulate({ coffers: coffersForMax(7), approval: 127, days: 7, daily: true });
  assert.deepEqual([s.points, s.spent, s.coffers], [762 * 7, 350000, 449950]);
  assert.ok(s.days.every(d => d.pay === 50000 && d.points === 762 && d.approval === 127));
  // left alone, approval falls 3 a day near full, 4 lower down
  const f = simulate({ coffers: coffersForMax(7), approval: 127, days: 7 });
  assert.deepEqual(f.days.map(d => d.approval), [127, 124, 121, 118, 115, 112, 108]);
  assert.equal(f.approval, 104);
  assert.equal(f.points, f.days.reduce((t, d) => t + Math.floor(600 * d.approval / 100), 0));
  // under 32 is raised to it the next day; the coffers run down by a tenth a day
  const low = simulate({ coffers: 10000, approval: 10, days: 3 });
  assert.deepEqual(low.days.map(d => [d.coffers, d.pay, d.approval]), [[10000, 1005, 10], [8995, 904, 32], [8091, 814, 32]]);
  // (30 days are made up at most)
  assert.equal(simulate({ coffers: 1e6, days: 90 }).days.length, 30);
});

test('collecting: so many a point and worker over 2048, the fish a half tuna and 3/20 swordfish, raw or cooked; herbs on average', () => {
  const pts = 5334;
  assert.deepEqual(yields(pts, { wood: 10 }).items, { maple_logs: 2656 });
  assert.deepEqual(yields(pts, { mine: 10 }).items, { coal: 1562 });
  assert.deepEqual(yields(pts, { fish: 10 }).items, { raw_tuna: 1302, raw_swordfish: 390 });
  assert.deepEqual(yields(pts, { fish: 10 }, { cooked: true }).items, { tuna: 1302, swordfish: 390 });
  const h = yields(pts, { herb: 10 });
  assert.equal(h.counts.herb, 130);
  assert.ok(Math.abs(h.items.ranarr_weed - 130 * 3 / 46) < 1e-9);
  // a split: each job its own share, rounded down
  assert.deepEqual(yields(pts, { wood: 5, mine: 5 }).items, { maple_logs: Math.floor(102 * pts * 5 / 2048), coal: Math.floor(60 * pts * 5 / 2048) });
  // what they come to, and what has no price yet
  assert.deepEqual(worthOf({ coal: 10, maple_logs: 2 }, s => ({ coal: 150 })[s] ?? null), { worth: 1500, unpriced: ['maple_logs'] });
});

test('the most: every way to place 10 workers, the fish raw and cooked, at the prices given', () => {
  const pts = 5334;
  const prices = { maple_logs: 40, coal: 150, raw_tuna: 100, tuna: 110, raw_swordfish: 300, swordfish: 320, ranarr_weed: 2500 };
  const r = best(pts, s => prices[s] ?? 0);
  assert.deepEqual([r.best.workers, r.best.cooked], [{ wood: 0, mine: 0, fish: 10, herb: 0 }, true]);
  assert.equal(r.best.worth, 1302 * 110 + 390 * 320);
  assert.deepEqual(r.jobs.map(j => `${j.key}${j.cooked ? ' cooked' : ''}`), ['fish cooked', 'fish', 'mine', 'wood', 'herb']);
  // coal dear: all on mining
  assert.deepEqual(best(pts, s => ({ coal: 1000 })[s] ?? 0).best.workers, { wood: 0, mine: 10, fish: 0, herb: 0 });
});

test('approval as the game shows it: a whole percent of 127', () => {
  assert.deepEqual([approvalPoints(100), approvalPoints(75), approvalPoints(25), approvalPoints(0)], [127, 96, 32, 0]);
  assert.deepEqual([approvalPct(127), approvalPct(96), approvalPct(32), approvalPct(104)], [100, 75, 25, 81]);
});
