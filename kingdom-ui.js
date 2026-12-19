// The Kingdom tab (v3.7, under More): Managing Miscellania, the reward of Throne of Miscellania. What your coffers
// and the people's approval make between collections, and what your 10 workers bring in from it, as the server
// works it out (kingdom.js), priced as the Prices tab prices things: the way to place them that brings in the
// most, each job on its own, and your own. Kept with the account.
import { ITEMS } from './gamedata.js';
import { KINGDOM as K, JOBS, simulate, yields, worthOf, best, approvalPct, approvalPoints, coffersForMax, ALL_ITEMS } from './kingdom.js';

const JOB_ICON = { wood: 'maple_logs', mine: 'coal', fish: 'raw_swordfish', herb: 'ranarr_weed' };
const JOB_WORK = { wood: 'chop maples', mine: 'mine coal', fish: 'fish', herb: 'pick herbs' };
const DEFAULTS = { coffers: coffersForMax(7), approval: 100, days: 7, daily: false, cooked: false, workers: { wood: 0, mine: 0, fish: 0, herb: 0 } };
const whole = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(String(n ?? '').replace(/[^\d.-]/g, '')) || 0)));

// P: { esc, fmt, $, itemIcon, store, safe, account, renderAccount, gpShort, prices, priceOf, redraw, goTab }
export function createKingdomUi(P) {
  const { esc, fmt, $ } = P;
  const key = () => 'kingdom.' + (P.safe() || '_');
  // (what's kept: the numbers you put in, your workers; anything odd back to what it can be)
  function load() {
    const v = P.store.get(key(), null) || {};
    const w = {};
    let left = K.workers;
    for (const j of JOBS) { w[j.key] = whole(v.workers?.[j.key], 0, left); left -= w[j.key]; }
    return {
      coffers: v.coffers == null ? DEFAULTS.coffers : whole(v.coffers, 0, K.coffersMax),
      approval: v.approval == null ? DEFAULTS.approval : whole(v.approval, 0, 100),
      days: v.days == null ? DEFAULTS.days : whole(v.days, 1, K.catchUp),
      daily: !!v.daily, cooked: !!v.cooked, workers: w,
    };
  }
  const save = st => P.store.set(key(), { ...st, updated: Date.now() });
  const update = fn => { const st = load(); fn(st); save(st); P.redraw(); };
  const placed = st => JOBS.reduce((t, j) => t + st.workers[j.key], 0);
  const gp = n => `${fmt(Math.round(n))} gp`;
  const nameOf = slug => ITEMS[slug]?.name || slug;
  const icon = slug => (ITEMS[slug] ? P.itemIcon(slug, true) : '');
  const many = (slug, n) => (Number.isInteger(n) ? fmt(n) : `≈ ${n >= 10 ? fmt(Math.round(n)) : n.toFixed(1)}`);
  const daysWord = d => (d === 1 ? 'a day' : `${d} days`);
  const jobName = (j, cooked) => `${j.name}${j.key === 'fish' ? (cooked ? ' (cooked)' : ' (raw)') : ''}`;

  function render() {
    P.renderAccount('kingdom-account', 'kingdom');
    const st = load();
    P.prices.want(ALL_ITEMS);
    const sim = simulate({ coffers: st.coffers, approval: approvalPoints(st.approval), days: st.days, daily: st.daily });
    const b = best(sim.points, P.priceOf);
    const mine = yields(sim.points, st.workers, { cooked: st.cooked });
    $('kingdom-body').innerHTML = setupHtml(st, sim) + bestHtml(st, sim, b) + mineHtml(st, sim, mine, b) + daysHtml(sim);
  }

  // ── The coffers, the approval, the days ──
  function setupHtml(st, sim) {
    const full = sim.days.every(d => d.pay === K.pay.max), need = coffersForMax(st.days);
    const first = sim.days[0], last = sim.days[sim.days.length - 1];
    const ap = st.daily ? `kept at ${st.approval}% every day` : `${approvalPct(first.approval)}% the first day, ${approvalPct(last.approval)}% the last (${approvalPct(sim.approval)}% when you're back)`;
    return `<div class="card kd-setup">
      <div class="kd-inputs">
        <label>In the coffers <input class="input small num kd-coffers" data-kd="coffers" inputmode="numeric" value="${fmt(st.coffers)}" aria-label="Coins in the coffers"> coins</label>
        <label>Approval <input class="input small num" data-kd="approval" inputmode="numeric" value="${st.approval}" aria-label="The people's approval, %"> %</label>
        <label>Collect every <input class="input small num" data-kd="days" inputmode="numeric" value="${st.days}" aria-label="Days between collections"> ${st.days === 1 ? 'day' : 'days'}</label>
        <label class="check" title="Working in Miscellania (its maples, coal, fish and herbs) raises approval a little each time; each day it falls"><input type="checkbox" data-kd="daily"${st.daily ? ' checked' : ''}> I raise approval back every day</label>
      </div>
      <p class="kd-sum">Over ${daysWord(st.days)} the coffers pay your subjects <b>${fmt(sim.spent)}</b> coins${sim.coffers ? `, leaving ${fmt(sim.coffers)}` : ''}; with approval ${ap}, they make <b>${fmt(sim.points)}</b> resource points.</p>
      <p class="note">Each day the coffers pay ${K.pay.base} coins and a tenth of what's in them, ${fmt(K.pay.max)} at most${full ? '' : `: to pay ${fmt(K.pay.max)} every day for ${daysWord(st.days)}, start with <b>${fmt(need)}</b> (up to ${fmt(K.coffersMax)} fit)`}. What they make is that pay times your approval, so both count. Approval falls each day you don't work there (never under 25%); chopping the maples, mining the coal, fishing and picking the herbs raise it, stealing from the stalls lowers it. After the quest, the coffers have ${fmt(K.start)} and approval is 25%. These are the server's sums (rev 289), whole numbers and all.</p>
    </div>`;
  }

  // ── Where 10 workers bring in the most ──
  function bestHtml(st, sim, b) {
    const top = b.best;
    const rows = b.jobs.map((r, k) => {
      const j = JOBS.find(x => x.key === r.key);
      // (herbs: how many in all; which, on average, in its tooltip)
      const items = j.herbs ? (r.count ? `<span class="kd-it" title="${esc(`On average: ${Object.entries(r.items).map(([slug, n]) => `${n.toFixed(1)} ${nameOf(slug)}`).join(', ')}`)}">${icon('ranarr_weed')}${fmt(r.count)} herbs</span> <span class="c-faint small-note">(any of ${j.herbs.length}: hover)</span>` : '')
        : Object.entries(r.items).map(([slug, n]) => `<span class="kd-it" title="${esc(nameOf(slug))}">${icon(slug)}${many(slug, n)} ${esc(nameOf(slug).toLowerCase())}</span>`).join(' ');
      const isTop = top && JOBS.every(x => top.workers[x.key] === (x.key === r.key ? K.workers : 0)) && top.cooked === r.cooked;
      return `<tr${isTop ? ' class="kd-top"' : ''}><td class="l">${icon(JOB_ICON[r.key])} ${esc(jobName(j, r.cooked))}${isTop ? ' <span class="tag-new">Most</span>' : ''}</td><td class="l kd-items">${items || '<span class="c-faint">nothing</span>'}</td>
        <td>${r.unpriced.length ? '<span class="c-faint" title="Some of its prices aren\'t in yet">…</span>' : gp(r.worth)}</td><td class="${r.worth - sim.spent < 0 ? 'c-lose' : ''}">${r.unpriced.length ? '' : gp(r.worth - sim.spent)}</td></tr>`;
    }).join('');
    const split = top && JOBS.filter(j => top.workers[j.key] > 0).length > 1;
    const say = !top ? '' : split
      ? `Most: ${JOBS.filter(j => top.workers[j.key]).map(j => `${top.workers[j.key]} on ${j.name.toLowerCase()}`).join(', ')}${top.workers.fish ? (top.cooked ? ', the fish cooked' : ', the fish raw') : ''}: ${gp(top.worth)}.`
      : `Most: all ${K.workers} on ${jobName(JOBS.find(j => top.workers[j.key]), top.cooked).toLowerCase()}: <b>${gp(top.worth)}</b> every ${daysWord(st.days)}, ${gp(top.worth - sim.spent)} after the coffers' ${fmt(sim.spent)}.`;
    return `<div class="card kd-best">
      <h4>Where your ${K.workers} workers bring in the most <span class="c-faint small-note">every ${daysWord(st.days)}, at your prices</span></h4>
      <div class="table-wrap"><table class="grid kd-t"><thead><tr><th class="l">All ${K.workers} on</th><th class="l">They bring in (noted)</th><th>Worth</th><th title="What it's worth, less what the coffers paid">After the coffers</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="bar wrap"><span>${say}</span>${top ? `<button type="button" class="btn small" data-kd-best="1">Place mine that way</button>` : ''}</div>
      <p class="note">What a job brings in grows with its workers and the points, so the most is all of them on one job${split ? ' (here, rounding makes a split a little better)' : ''}. Herbs come noted and clean, each a roll of the server's (ranarr 3 in 46); their numbers are what you'd get on average. Prices are the Prices tab's: change one there to see what that does.</p>
    </div>`;
  }

  // ── Your workers ──
  function mineHtml(st, sim, mine, b) {
    const n = placed(st), left = K.workers - n;
    const step = j => `<div class="kd-job">${icon(JOB_ICON[j.key])}<span class="kd-job-name">${esc(j.name)}</span>
      <span class="got-box"><button type="button" class="mv" data-kd-w="${j.key}" data-step="-1" aria-label="One ${esc(j.name.toLowerCase())} worker fewer"${st.workers[j.key] ? '' : ' disabled'}>−</button><input class="input small num" data-kd-n="${j.key}" inputmode="numeric" value="${st.workers[j.key]}" aria-label="${esc(j.name)} workers"><button type="button" class="mv" data-kd-w="${j.key}" data-step="1" aria-label="One ${esc(j.name.toLowerCase())} worker more"${left ? '' : ' disabled'}>+</button></span>
      <span class="c-faint small-note">${esc(JOB_WORK[j.key])}</span></div>`;
    const cooked = `<div class="seg" role="group" aria-label="The fish"><button type="button" data-kd-cooked="0" class="${st.cooked ? '' : 'on'}" aria-pressed="${!st.cooked}">Raw fish</button><button type="button" data-kd-cooked="1" class="${st.cooked ? 'on' : ''}" aria-pressed="${st.cooked}">Cooked fish</button></div>`;
    const lines = Object.entries(mine.items).sort((a, b2) => (P.priceOf(b2[0]) ?? 0) * b2[1] - (P.priceOf(a[0]) ?? 0) * a[1]);
    const v = worthOf(mine.items, P.priceOf);
    const rows = lines.map(([slug, c]) => { const p = P.priceOf(slug); return `<tr><td class="l">${icon(slug)} ${esc(nameOf(slug))}</td><td>${many(slug, c)}</td><td>${p == null ? '…' : fmt(p)}</td><td>${p == null ? '' : gp(c * p)}</td></tr>`; }).join('');
    const vsTop = b.best && v.worth < b.best.worth - 0.5 && !v.unpriced.length ? `<span class="c-faint small-note">${gp(b.best.worth - v.worth)} less than the most</span>` : '';
    return `<div class="card kd-mine">
      <h4>Your workers <span class="c-faint small-note">${n} of ${K.workers} placed${left ? `: ${left} doing nothing` : ''}</span></h4>
      <div class="kd-jobs">${JOBS.map(step).join('')}</div>
      <div class="bar wrap">${cooked}<span class="c-faint small-note">The kingdom's interface has the same switch.</span></div>
      ${lines.length ? `<div class="table-wrap"><table class="grid kd-t"><thead><tr><th class="l">Every ${daysWord(st.days)}</th><th>How many</th><th>Each</th><th>Worth</th></tr></thead><tbody>${rows}</tbody>
        <tfoot><tr><td class="l" colspan="3">Worth</td><td><b>${v.unpriced.length ? '…' : gp(v.worth)}</b></td></tr>
        <tr><td class="l" colspan="3">The coffers paid</td><td>${gp(sim.spent)}</td></tr>
        <tr><td class="l" colspan="3">After the coffers</td><td class="${v.worth - sim.spent < 0 ? 'c-lose' : 'c-win'}"><b>${v.unpriced.length ? '…' : gp(v.worth - sim.spent)}</b> ${vsTop}</td></tr></tfoot></table></div>`
        : '<p class="c-faint">Place your workers to see what they bring in.</p>'}
    </div>`;
  }

  // ── Day by day ──
  function daysHtml(sim) {
    return `<details class="card kd-days"><summary>Day by day</summary>
      <div class="table-wrap"><table class="grid kd-t"><thead><tr><th>Day</th><th>In the coffers</th><th>Paid</th><th>Approval</th><th>Points made</th></tr></thead>
      <tbody>${sim.days.map(d => `<tr><td>${d.day}</td><td>${fmt(d.coffers)}</td><td>${fmt(d.pay)}</td><td>${approvalPct(d.approval)}% <span class="c-faint">(${d.approval} of ${K.approval.full})</span></td><td>${fmt(d.points)}</td></tr>`).join('')}</tbody></table></div></details>`;
  }

  return {
    render,
    onClick(e) {
      const t = e.target.closest('button');
      if (!t || !t.closest('#view-kingdom')) return false;
      const d = t.dataset;
      if (d.kdW) { update(st => { const left = K.workers - placed(st); st.workers[d.kdW] = whole(st.workers[d.kdW] + Number(d.step), 0, st.workers[d.kdW] + left); }); return true; }
      if (d.kdCooked != null) { update(st => { st.cooked = d.kdCooked === '1'; }); return true; }
      if (d.kdBest) {
        const st = load(), sim = simulate({ coffers: st.coffers, approval: approvalPoints(st.approval), days: st.days, daily: st.daily });
        const top = best(sim.points, P.priceOf).best;
        if (top) update(s => { s.workers = { ...top.workers }; s.cooked = top.cooked; });
        return true;
      }
      return false;
    },
    onChange(e) {
      const t = e.target, d = t.dataset || {};
      if (!t.closest?.('#view-kingdom')) return false;
      if (d.kd === 'daily') { update(st => { st.daily = t.checked; }); return true; }
      if (d.kd) {
        update(st => {
          if (d.kd === 'coffers') st.coffers = whole(t.value, 0, K.coffersMax);
          if (d.kd === 'approval') st.approval = whole(t.value, 0, 100);
          if (d.kd === 'days') st.days = whole(t.value, 1, K.catchUp);
        });
        return true;
      }
      if (d.kdN) { update(st => { const left = K.workers - placed(st) + st.workers[d.kdN]; st.workers[d.kdN] = whole(t.value, 0, left); }); return true; }
      return false;
    },
  };
}
