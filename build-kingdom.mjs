// The Kingdom tab's data (v3.7): node build-kingdom.mjs <Content checkout> writes kingdomdata.js.
// Managing Miscellania, as Lost City's server runs it (LostCityRS/Content, rev 289, MIT): what the coffers pay
// your subjects each day and what that buys (managing_miscellania.rs2's manage_misc_daily_update), how the
// people's approval falls each day, and what your workers bring in when you collect (its
// manage_misc_resource_generation and misc_randomherb). Every number is read from the scripts; a script that
// reads differently stops the build. RuneScape is (c) Jagex Ltd.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const need = (ok, what) => { if (!ok) throw new Error(`kingdom: ${what}`); };
const one = (text, re, what) => { const m = text.match(re); need(m, `${what} reads differently now`); return m; };

export async function buildKingdom(content) {
  const sc = p => readFile(join(content, 'scripts', p), 'utf8');
  const game = await sc('minigames/game_managing_miscellania/scripts/managing_miscellania.rs2');
  const consts = await sc('minigames/game_managing_miscellania/config/managing_miscellania.constant');
  const quest = await sc('quests/quest_misc/scripts/misc_quest.rs2');
  const daily = one(game, /\[proc,manage_misc_daily_update\]([^]*?)\n\[proc,/, 'the daily update')[1];
  const collect = one(game, /\[proc,manage_misc_resource_generation\]\(\)\(string\)([^]*?)\n\[proc,/, 'collecting')[1];
  const herbs = one(game, /\[proc,misc_randomherb\]\(\)\(namedobj, int\)([^]*?)(?:\n\[|$)/, 'the herbs')[1];
  const num = s => Number(s);

  // a day: 1440 minutes, 30 at most made up at once
  const interval = num(one(consts, /^\^MISCELLANIA_INTERVAL = (\d+)/m, 'the interval')[1]);
  const catchUp = num(one(daily, /\^MISCELLANIA_INTERVAL \* (\d+)\)\) \{/, 'the days made up')[1]);
  // the coffers: 5 coins and a tenth a day, 50,000 at most; 5,000,000 at most in them; 10,000 when it's yours
  const pay = one(daily, /\$reduction = calc\((\d+) \+ \(%misc_coffers \/ (\d+)\)\);\s*if \(\$reduction > (\d+)\) \{ \$reduction = \3; \}\s*if \(\$reduction > %misc_coffers\) \{ \$reduction = %misc_coffers; \}/, 'what the coffers pay');
  const effect = one(daily, /\$worker_effectiveness = calc\(\$reduction \* (\d+) \/ (\d+)\);\s*%misc_restotal = min\((\d+), calc\(%misc_restotal \+ \(\$worker_effectiveness \* %misc_approval \/ (\d+)\)\)\);/, 'what the pay buys');
  const decay = one(daily, /%misc_approval = max\((\d+), sub\(%misc_approval, calc\((\d+) \+ \(\((\d+) \* \((\d+) - %misc_approval\)\) \/ (\d+)\)\)\)\);/, 'the approval falling');
  const full = num(one(consts, /^\^MISC_APPROVAL_100_PERCENT = (\d+)/m, 'full approval')[1]);
  need(num(decay[4]) === full, 'approval falls from something other than full');
  const most = one(game, /def_int \$coffer_space = sub\((\d+), %misc_coffers\);/, 'the coffers\' room')[1];
  need(game.includes(`if (%misc_coffers = ${most}) {`), 'the coffers are full at another number');
  const start = num(one(quest, /%misc_coffers = (\d+); \/\/ Start with/, 'the coffers to start')[1]);
  // the workers: 10 in all, 10 at most a job
  const workers = num(one(game, /%if1 = calc\((\d+) - %misc_points_mine - %misc_points_wood - %misc_points_herb - %misc_points_fish\);/, 'the workers')[1]);
  for (const j of ['mine', 'wood', 'herb', 'fish']) need(game.includes(`%misc_points_${j} = min(add(%misc_points_${j}, 1), ${workers});`), `${j}'s workers have another limit`);

  // what they bring in: so many a point and worker, over 2048
  const qty = (v, job) => one(collect, new RegExp(`def_int \\$${v} = +calc\\((\\d+) \\* \\$resource_pts \\* %misc_points_${job} \\/ (\\d+)\\);`), `${job}'s yield`);
  const wood = qty('wood_qty', 'wood'), coal = qty('coal_qty', 'mine'), fish = qty('fish_qty', 'fish'), herb = qty('herb_qty', 'herb');
  const div = num(wood[2]);
  need([coal, fish, herb].every(m => num(m[2]) === div), 'the yields are over different numbers');
  need(/inv_add\(inv, cert_maple_logs, \$wood_qty\);/.test(collect) && /inv_add\(inv, cert_coal, \$coal_qty\);/.test(collect), 'the logs or coal come as something else');
  const tuna = one(collect, /def_int \$tuna_qty = calc\(\$fish_qty \/ (\d+)\);\s*def_int \$swordfish_qty = calc\(\$fish_qty \* (\d+) \/ (\d+)\);/, 'the fish');
  need(/if \(%misc_cooked = 1\) \{\s*inv_add\(inv, cert_tuna, \$tuna_qty\);\s*inv_add\(inv, cert_swordfish, \$swordfish_qty\);/.test(collect)
    && /\} else \{\s*inv_add\(inv, cert_raw_tuna, \$tuna_qty\);\s*inv_add\(inv, cert_raw_swordfish, \$swordfish_qty\);/.test(collect), 'the fish come another way');
  // (the extras the scripts only mention: bird's nests, gems, a casket in the fish: not given here)
  need(!/inv_add\(inv, (?:bird_nest|uncut_|casket)/.test(collect), 'a job gives extras now');

  // herbs: each one a roll of random(46), noted and cleaned (the cert of the herb, not of the unidentified one)
  const of = num(one(herbs, /def_int \$random = random\((\d+)\);/, 'the herb roll')[1]);
  const table = [];
  let below = 0;
  for (const m of herbs.matchAll(/\$random < (\d+)\) \{\s*return \(unidentified_(\w+), 1\);/g)) {
    const to = num(m[1]), unid = m[2];
    const count = one(collect, new RegExp(`case unidentified_${unid} : \\$(\\w+)_count = calc\\(\\$\\1_count \\+ \\$rolled_qty\\);`), `${unid}'s count`)[1];
    const gives = one(collect, new RegExp(`inv_add\\(inv, cert_(\\w+), \\$${count}_count\\);`), `${unid}'s herb`)[1];
    table.push({ slug: gives, weight: to - below });
    below = to;
  }
  need(below === of && table.length >= 5, 'the herb rolls don\'t add up');

  return {
    interval, catchUp, workers, coffersMax: num(most), start,
    pay: { base: num(pay[1]), div: num(pay[2]), max: num(pay[3]) },
    effect: { mul: num(effect[1]), div: num(effect[2]), pointsMax: num(effect[3]), pct: num(effect[4]) },
    approval: { full, min: num(decay[1]), base: num(decay[2]), mul: num(decay[3]), div: num(decay[5]) },
    div,
    jobs: [
      { key: 'wood', name: 'Woodcutting', mul: num(wood[1]), gives: [{ slug: 'maple_logs', num: 1, den: 1 }] },
      { key: 'mine', name: 'Mining', mul: num(coal[1]), gives: [{ slug: 'coal', num: 1, den: 1 }] },
      { key: 'fish', name: 'Fishing', mul: num(fish[1]), gives: [{ slug: 'raw_tuna', cooked: 'tuna', num: 1, den: num(tuna[1]) }, { slug: 'raw_swordfish', cooked: 'swordfish', num: num(tuna[2]), den: num(tuna[3]) }] },
      { key: 'herb', name: 'Herbs', mul: num(herb[1]), herbs: table, of },
    ],
  };
}

if (process.argv[1]?.endsWith('build-kingdom.mjs')) {
  const [content] = process.argv.slice(2);
  if (!content) throw new Error('usage: node build-kingdom.mjs <Content checkout>');
  const k = await buildKingdom(content);
  const head = `// Generated by build-kingdom.mjs. Do not edit by hand; change the script and re-run it.
// Managing Miscellania as Lost City's server runs it (LostCityRS/Content, rev 289, MIT): what the coffers pay
// each day and what that buys, how approval falls, and what the workers bring in. RuneScape is (c) Jagex Ltd.
`;
  await writeFile(new URL('./kingdomdata.js', import.meta.url), `${head}export const KINGDOM = ${JSON.stringify(k)};\n`);
  console.log(`kingdomdata.js: ${k.workers} workers; the coffers pay ${k.pay.base} + 1/${k.pay.div} a day up to ${k.pay.max}; ${k.jobs.map(j => `${j.name} ${j.mul}`).join(', ')} (over ${k.div}); herbs ${k.jobs[3].herbs.map(h => `${h.slug} ${h.weight}`).join(', ')} of ${k.jobs[3].of}`);
}
