// Managing Miscellania (v3.7), worked out as Lost City's server does it (kingdomdata.js, from rev 289's
// managing_miscellania.rs2). Each day the coffers pay your subjects 5 coins and a tenth of what's in them, 50,000
// at most; that pay times 100, over 8333, is their "effectiveness", and that times your approval (out of 127),
// over 100, is the resource points they make. Then the people's approval falls a little (3 points, and 2 more for
// every 29 it's below full, never under 32). When you collect, each job brings in its multiplier times the points
// times its workers, over 2048, and the points start again from nothing. Every sum is whole numbers, as the
// server's are.
import { KINGDOM as K } from './kingdomdata.js';

export { K as KINGDOM };
export const JOBS = K.jobs;
const whole = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(n) || 0)));

// Approval as the game says it (a whole percent of 127) and back: the least points that show that percent
export const approvalPct = pts => Math.floor((pts * 100) / K.approval.full);
export const approvalPoints = pct => whole(Math.ceil((whole(pct, 0, 100) * K.approval.full) / 100), 0, K.approval.full);
// What the coffers pay in a day, with so much in them
export const payOf = coffers => (coffers > 0 ? Math.min(K.pay.base + Math.floor(coffers / K.pay.div), K.pay.max, coffers) : 0);
// The coffers that pay the most (50,000) every day for so many days
export const coffersForMax = days => (K.pay.max - K.pay.base) * K.pay.div + K.pay.max * (Math.max(1, days) - 1);

// The days to the next collection. approval: the people's (points out of 127) when you leave; daily: you raise
// it back to that every day. -> { days: [{ day, coffers, pay, approval, points }], spent, points, coffers, approval }
export function simulate({ coffers = 0, approval = K.approval.full, days = 7, daily = false } = {}) {
  let c = whole(coffers, 0, K.coffersMax), a = whole(approval, 0, K.approval.full), points = 0, spent = 0;
  const n = whole(days, 1, K.catchUp), keep = a, log = [];
  for (let day = 1; day <= n; day++) {
    if (daily) a = keep;
    const before = c, used = a;
    let pay = 0, got = 0;
    if (c > 0) {
      pay = payOf(c);
      c -= pay;
      const effect = Math.floor((pay * K.effect.mul) / K.effect.div);
      const next = Math.min(K.effect.pointsMax, points + Math.floor((effect * a) / K.effect.pct));
      got = next - points;
      points = next;
    }
    a = Math.max(K.approval.min, a - (K.approval.base + Math.floor((K.approval.mul * (K.approval.full - a)) / K.approval.div)));
    spent += pay;
    log.push({ day, coffers: before, pay, approval: used, points: got });
  }
  return { days: log, spent, points, coffers: c, approval: daily ? keep : a };
}

// What the workers bring in for so many points: { items: { slug: how many } (herbs: on average, each one a roll),
// counts: { job: what the job's sum gives } }. workers: { wood, mine, fish, herb }; cooked: the fish come cooked.
export function yields(points, workers, { cooked = false } = {}) {
  const items = {}, counts = {};
  const add = (slug, n) => { if (n > 0) items[slug] = (items[slug] || 0) + n; };
  for (const j of K.jobs) {
    const w = whole(workers?.[j.key], 0, K.workers);
    const q = Math.floor((j.mul * points * w) / K.div);
    counts[j.key] = q;
    if (j.herbs) for (const h of j.herbs) add(h.slug, (q * h.weight) / j.of);
    else for (const g of j.gives) add(cooked && g.cooked ? g.cooked : g.slug, Math.floor((q * g.num) / g.den));
  }
  return { items, counts };
}
// All the items a job can bring in (raw and cooked fish both)
export const jobItems = j => (j.herbs ? j.herbs.map(h => h.slug) : j.gives.flatMap(g => [g.slug, ...(g.cooked ? [g.cooked] : [])]));
export const ALL_ITEMS = [...new Set(K.jobs.flatMap(jobItems))];

// What items come to at these prices (priceOf: slug -> gp or null): { worth, unpriced: [slugs] }
export function worthOf(items, priceOf) {
  let worth = 0;
  const unpriced = [];
  for (const [slug, n] of Object.entries(items)) {
    const p = priceOf(slug);
    if (p == null) unpriced.push(slug); else worth += n * p;
  }
  return { worth, unpriced };
}

// The most the workers can bring in, at these prices: every way to place them (all of them: more never brings
// in less), the fish raw and cooked. -> { workers, cooked, worth, items, unpriced }; and each job's on its own,
// all of them on it (fishing both ways): [{ key, cooked, items, worth, unpriced }], the most first
export function best(points, priceOf) {
  let top = null;
  const keys = K.jobs.map(j => j.key);
  const place = (i, left, w) => {
    if (i === keys.length - 1) {
      w[keys[i]] = left;
      for (const cooked of [false, true]) {
        const y = yields(points, w, { cooked }), v = worthOf(y.items, priceOf);
        if (!top || v.worth > top.worth + 1e-9) top = { workers: { ...w }, cooked, items: y.items, worth: v.worth, unpriced: v.unpriced };
      }
      return;
    }
    for (let n = left; n >= 0; n--) { w[keys[i]] = n; place(i + 1, left - n, w); }
  };
  place(0, K.workers, {});
  const jobs = [];
  for (const j of K.jobs) {
    for (const cooked of j.gives?.some(g => g.cooked) ? [false, true] : [false]) {
      const y = yields(points, { [j.key]: K.workers }, { cooked }), v = worthOf(y.items, priceOf);
      jobs.push({ key: j.key, cooked, items: y.items, count: y.counts[j.key], worth: v.worth, unpriced: v.unpriced });
    }
  }
  jobs.sort((a, b) => b.worth - a.worth);
  return { best: top, jobs };
}
