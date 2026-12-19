// Run with:  node --test
// Reading a bank from a screenshot, on pretend screenshots painted the way the
// client draws the bank (bankfake.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareIcons, readBank, mergeReads, parseStack, findBank, reviewRows, pickRow, movedFrom, readInventory, sumReads, INV_LAYOUT } from './bankread.js';
import { BANK_ICONS, BANK_ICONS_PER_ROW, BANK_LAYOUT, STACK_FONT } from './bankread-data.js';
import { ITEMS, BANK_GROUPS, METHODS } from './gamedata.js';
import { fakeBank, fakeInventory, atlas, crop } from './bankfake.mjs';

const icons = prepareIcons(atlas, BANK_ICONS, BANK_ICONS_PER_ROW);
const read = img => readBank(img, icons, STACK_FONT, BANK_LAYOUT);
const bySlot = r => Object.fromEntries(r.slots.map(s => [s.slot, s]));
const item = (merged, slug) => merged.items.find(i => i.slug === slug);

const BANK = [
  { slot: 0, icon: 'lawrune', count: 3960 },
  { slot: 1, icon: 'naturerune', count: 1524 },
  { slot: 2, icon: '1doseprayerrestore', count: 3309 },        // looks like a potion of ours: up to v3.0 something else, from v3.1 an item of its own (up to v2.8 a blood rune stood here: Magic's now)
  { slot: 3, icon: 'blankrune', count: 150_420 },              // shown as 150K
  { slot: 4, icon: 'bronze_arrow_5', count: 5000 },            // the icon of a big stack of arrows
  { slot: 5, icon: 'unidentified_guam', count: 25 },
  { slot: 6, icon: 'unidentified_ardrigal', count: 10 },       // an "Unidentified herb" (a quest's): up to v3.0 counted as an unid herb, from v3.1 its own item
  { slot: 7, icon: 'unstrung_yew_longbow', count: 1 },         // one of a kind: no number
  { slot: 8, icon: 'yew_logs', count: 1044 },
  { slot: 9, icon: 'magic_logs', count: 973 },
  { slot: 10, icon: 'oak_logs', count: 12_000_000 },           // 12M
  { slot: 11, icon: 'feather', count: 1, stack: true },        // a stack of one shows "1"
  { slot: 48, icon: '3doseprayerrestore', count: 1536 },       // row 6: below the view at scroll 0
  { slot: 49, icon: 'vial_water', count: 1905 },
];

test('stack numbers: exact below 100K, rounded K and M above', () => {
  assert.deepEqual(parseStack('3960'), { text: '3960', count: 3960, min: 3960, max: 3960 });
  assert.deepEqual(parseStack('150K'), { text: '150K', count: 150000, min: 150000, max: 150999, approx: true });
  assert.deepEqual(parseStack('12M'), { text: '12M', count: 12e6, min: 12e6, max: 12999999, approx: true });
  assert.equal(parseStack('').count, null);
});

test('the font is the client\'s p11 (digits 8 high, K and M)', () => {
  assert.equal(STACK_FONT.height, 10);
  assert.deepEqual(Object.keys(STACK_FONT.glyphs), [...'0123456789KM']);
  assert.equal(STACK_FONT.glyphs['1'].mask, '010110010010010010010111');
});

test('finds the bank by its scrollbar, and how far it is scrolled', () => {
  const b = findBank(fakeBank({ items: [], scroll: 220 }), BANK_LAYOUT);
  assert.equal(b.viewX, 41);
  assert.equal(b.viewY, 59);
  assert.ok(b.scrollLo <= 220 && 220 <= b.scrollHi && b.scrollHi - b.scrollLo < 8);
  assert.equal(findBank(fakeBank({ items: [], width: 400 }), BANK_LAYOUT), null, 'no scrollbar, no bank');
});

test('reads items, counts and lookalikes from a whole screenshot', () => {
  const r = read(fakeBank({ items: BANK }));
  assert.equal(r.ok, true);
  assert.equal(r.scroll, 0);
  const s = bySlot(r);
  assert.equal(s[0].entry.slug, 'lawrune'); assert.equal(s[0].count, 3960);
  assert.equal(s[2].entry.slug, '1doseprayerrestore', 'a one-dose potion is read as itself (v3.1: every item is)');
  assert.equal(s[3].count, 150000); assert.equal(s[3].approx, true);
  assert.equal(s[4].entry.of, 'bronze_arrow'); assert.equal(s[4].count, 5000);
  assert.equal(s[7].entry.slug, 'unstrung_yew_longbow'); assert.equal(s[7].count, 1);
  assert.equal(s[8].entry.slug, 'yew_logs'); assert.equal(s[9].entry.slug, 'magic_logs');
  assert.equal(s[10].count, 12e6);
  assert.equal(s[11].count, 1);
  assert.equal(s[48], undefined, 'row 6 is below the view');
  for (const x of r.slots) assert.equal(x.dist, 0, 'painted from the same icons');
});

test('several screenshots: slots are the bank\'s own, so overlaps count once', () => {
  const top = read(fakeBank({ items: BANK, scroll: 0 }));
  const lower = read(fakeBank({ items: BANK, scroll: 100 }));
  assert.equal(lower.scroll, 100);
  const m = mergeReads([top, lower]);
  assert.equal(item(m, 'lawrune').count, 3960);
  assert.equal(item(m, 'unidentified_guam').count, 25, 'every "Herb" is one entry');
  assert.equal(item(m, 'unidentified_ardrigal').count, 10, 'an "Unidentified herb" is an item of its own (v3.1)');
  assert.deepEqual(item(m, 'unidentified_guam').also.slice(0, 1), ['lantadyme'], 'lantadyme looks just like one (and from v3.1, so do some quest herbs: items of their own)');
  assert.equal(item(m, 'bronze_arrow').count, 5000);
  assert.equal(item(m, '3doseprayerrestore').count, 1536, 'from the scrolled one');
  assert.deepEqual([item(m, 'blankrune').min, item(m, 'blankrune').max], [150000, 150999]);
  assert.equal(item(m, '1doseprayerrestore').count, 3309, 'every item is read (v3.1)');
  assert.equal(m.others, 0);
  assert.equal(m.complete, true, 'every slot up to the first empty one was seen');
  assert.equal(mergeReads([lower]).complete, false, 'the top of the bank wasn\'t');
});

test('a crop of the bank window reads the same', () => {
  const full = fakeBank({ items: BANK, scroll: 37 });
  const r = read(crop(full, 20, 30, 480, 270));
  assert.equal(r.ok, true);
  assert.equal(r.scroll, 37);
  assert.deepEqual(r.slots.map(s => [s.slot, s.entry?.slug, s.count]), read(full).slots.map(s => [s.slot, s.entry?.slug, s.count]));
});

test('a different brightness setting bends colours, and is allowed for', () => {
  const r = read(fakeBank({ items: BANK, brightness: 1.25 }));
  assert.ok(Math.abs(r.brightness - 1.25) < 0.06, `measured ${r.brightness}`);
  const s = bySlot(r);
  assert.equal(s[8].entry.slug, 'yew_logs');
  assert.equal(s[9].entry.slug, 'magic_logs');
  assert.equal(s[0].entry.slug, 'lawrune');
});

test('every item there is has an icon to be read by (v3.1); a planner item\'s comes first where two look alike', () => {
  const read = new Set(BANK_ICONS.flatMap(e => [e.of || e.slug, ...(e.also || [])]));
  // (the market's armour sets aren't items in the game, so never in a bank; nor a ring of forging's charges, nor the clue
  // a kill can give, which stands for any clue of its tier)
  const bankable = Object.keys(ITEMS).filter(k => !ITEMS[k].set && !ITEMS[k].charge && !ITEMS[k].clue && !/^coins_\d+$/.test(k));
  // (v3.7: but rev 289's new items LostHQ hasn't drawn: without a picture (nopic), or with the market's (mpic), shown but
  // not read: read once LostHQ draws them)
  assert.deepEqual(bankable.filter(k => !read.has(k) && !ITEMS[k].nopic && !ITEMS[k].mpic), []);
  assert.ok(ITEMS.dragon_platelegs.nopic || ITEMS.dragon_platelegs.mpic || read.has('dragon_platelegs'));
  assert.ok(!Object.keys(ITEMS).some(k => (ITEMS[k].nopic || ITEMS[k].mpic) && read.has(k)), 'nothing read by a picture it has not got, or only the market has');
  assert.ok(Object.keys(ITEMS).length > 1900, 'about 2,000 items: the planner\'s and every other');
  // (v2.8 to v3.0) What only Thieving and Agility name wasn't read (loot, a lockpick, an Agility Arena ticket); from v3.1 every item is
  for (const k of ['silk', 'king_worm', 'lockpick', 'agilityarena_ticket']) assert.ok(read.has(k), k);
  // tools and thread too, and things no plan uses (armour, quest items), each its own item
  for (const k of ['chisel', 'hammer', 'thread', 'rune_platebody', 'dragon_med_helm', 'dramen_staff', '4doseprayerrestore', '1doseprayerrestore']) assert.ok(read.has(k), k);
  // up to v3.0, 1,178 icons (planner items, variants and look-alikes); from v3.1 every item's
  assert.ok(BANK_ICONS.length > 1800, `${BANK_ICONS.length} icons`);
  assert.equal(BANK_ICONS.filter(e => e.other).length < 60, true, 'hardly anything left over as only a look-alike');
  for (const k of ['bones', 'big_bones', 'dragon_bones', 'wolf_bones', 'bones_burnt', 'deathrune', 'bloodrune', 'soulrune', 'rune_scimitar', 'dragon_spear', 'black_kiteshield']) assert.ok(BANK_ICONS.some(e => e.slug === k && !e.other && !e.of), k);
  // (a staff a choice has you bring is named, never counted; read as one of the battlestaff's look-alikes, which comes first)
  const ours = new Set(BANK_ICONS.filter(e => !e.other).flatMap(e => [e.of || e.slug, ...(e.also || [])]));
  for (const k of ['staff_of_air', 'staff_of_fire']) assert.ok(ITEMS[k] && ours.has(k) && !BANK_ICONS.some(e => e.slug === k), k);
  // coins, with the icon each size of stack has
  assert.deepEqual(BANK_ICONS.filter(e => (e.of || e.slug) === 'coins').map(e => e.slug), ['coins', 'coins_2', 'coins_3', 'coins_4', 'coins_5', 'coins_25', 'coins_100', 'coins_250', 'coins_1000', 'coins_10000']);
  // every "Clue scroll" (the trail clues) is one item, read by one icon; a drop that comes noted is read by its banknote's
  assert.equal(Object.values(ITEMS).filter(i => i.name === 'Clue scroll').length, 1);
  assert.equal(BANK_ICONS.find(e => e.slug === 'cert_silver_ore')?.of, 'silver_ore');
  // names: no two items have one (the other "Boots" are told apart by what the game calls them behind it)
  const names = Object.entries(ITEMS).filter(([k]) => !/^coins_\d+$/.test(k)).map(([, i]) => i.name);
  assert.equal(new Set(names).size, names.length);
});

test('an item that looks exactly like another says so (v2.5)', () => {
  const entry = slug => BANK_ICONS.find(e => e.slug === slug);
  // enchanted jewellery is the plain piece with a spell on it: read as the enchanted one (likelier in a bank), the plain one noted
  // (v3.1: the ones with fewer charges left are items too, after the plain piece)
  assert.deepEqual(entry('amulet_of_glory_4'), { slug: 'amulet_of_glory_4', also: ['amulet_of_glory', 'strung_dragonstone_amulet', 'amulet_of_glory_1', 'amulet_of_glory_2', 'amulet_of_glory_3'] });
  assert.deepEqual(entry('ring_of_dueling_8'), { slug: 'ring_of_dueling_8', also: ['emerald_ring', ...[7, 6, 5, 4, 3, 2, 1].map(n => `ring_of_dueling_${n}`)] });
  assert.deepEqual(entry('necklace_of_minigames_8'), { slug: 'necklace_of_minigames_8', also: ['sapphire_necklace', ...[7, 6, 5, 4, 3, 2, 1].map(n => `necklace_of_minigames_${n}`)] });
  assert.deepEqual(entry('ring_of_recoil'), { slug: 'ring_of_recoil', also: ['sapphire_ring'] });
  assert.equal(entry('strung_dragonstone_amulet'), undefined);
  // things the planner doesn't use that you could well have in a bank are named
  // (v3: the plain staff and the staff of air are drops now: noted under also, the battlestaff still read first)
  // (v3.1: what was only named under like is an item of its own now, a choice like the rest)
  assert.deepEqual(entry('battlestaff'), { slug: 'battlestaff', also: ['plainstaff', 'dramen_staff'] });
  assert.deepEqual(entry('air_battlestaff'), { slug: 'air_battlestaff', also: ['staff_of_air', 'mystic_air_staff'] });
  // (v2.7: a jug of wine and an unfermented one are Cooking's now: a choice, where they were only named)
  assert.deepEqual(entry('wine_of_zamorak'), { slug: 'wine_of_zamorak', also: ['jug_wine', 'jug_unfermented_wine', 'half_full_wine_jug', 'jug_bad_wine'] });
  assert.equal(entry('lawrune').like, undefined, 'not quest and minigame pieces (a board game\'s law rune)');
  // (v2.7) the very same name and picture is nothing to point out: Tutorial Island's raw shrimps and pot of flour,
  // an incomplete stew with the meat in first. "Fewer charges" is only said of things that have charges
  assert.deepEqual([entry('raw_shrimp'), entry('pot_flour'), entry('stew1')], [{ slug: 'raw_shrimp' }, { slug: 'pot_flour' }, { slug: 'stew1' }]);
  for (const e of BANK_ICONS) for (const n of e.like || []) if (/\(fewer charges\)$/.test(n)) assert.match(ITEMS[e.slug].name, /\(\d+\)$/, `${e.slug}: ${n}`);
  assert.equal(entry('unidentified_guam').like, undefined, 'unid herbs have their own note');
  const m = mergeReads([read(fakeBank({ items: [{ slot: 0, icon: 'amulet_of_glory_4', count: 3 }, { slot: 1, icon: 'ashes', count: 40 }, { slot: 2, icon: 'gold_bar', count: 500 }] }))]);
  assert.deepEqual([item(m, 'amulet_of_glory_4').also, item(m, 'amulet_of_glory_4').like], [['amulet_of_glory', 'strung_dragonstone_amulet', 'amulet_of_glory_1', 'amulet_of_glory_2', 'amulet_of_glory_3'], undefined]);
  assert.deepEqual(item(m, 'ashes').also.slice(0, 1), ['soda_ash'], 'soda ash looks just like ashes');
  assert.equal(item(m, 'gold_bar').like, undefined);
});

test('crafting: every bank item is read as itself, lookalikes told apart by colour, at any brightness (v2.5)', () => {
  // dragonhide in four colours, eight gems cut and uncut, rings, necklaces and amulets: the same shapes, different colours
  const kept = new Map(BANK_ICONS.flatMap(e => (e.also || []).map(a => [a, e.slug])));
  const all = [...new Set(BANK_GROUPS.crafting.flatMap(g => g.items))];
  assert.ok(all.length > 100);
  for (const brightness of [1, 1.25]) {
    for (let i = 0; i < all.length; i += 48) {
      const batch = all.slice(i, i + 48);
      const s = bySlot(read(fakeBank({ items: batch.map((slug, k) => ({ slot: k, icon: kept.get(slug) || slug, count: 100 + k })), brightness })));
      batch.forEach((slug, k) => {
        assert.equal(s[k]?.entry?.slug, kept.get(slug) || slug, `${slug} at brightness ${brightness}`);
        assert.equal(s[k].count, 100 + k);
      });
    }
  }
});

// ── The review: which of two look-alikes a stack is (v2.5.1) ────────────────
const merged = items => mergeReads([read(fakeBank({ items }))]);
const picked = rows => rows.map(r => [r.key, r.slug, r.count]);
const LIKELIER = { ashes: 'soda_ash' };
const UNID = 'unidentified_guam';

test('review: one line for an item; an icon two planner items share is a line a slot, with a choice (v2.5.1)', () => {
  const m = merged([{ slot: 0, icon: 'iron_bar', count: 500 }, { slot: 1, icon: 'ashes', count: 1234 }, { slot: 2, icon: 'uncut_sapphire', count: 100 }]);
  assert.deepEqual(item(m, 'ashes').parts, [{ slot: 1, count: 1234, min: 1234, max: 1234, approx: false, unsure: false, shared: true }]);
  assert.equal(item(m, 'iron_bar').parts[0].shared, false);
  const rows = reviewRows(m, { likelier: LIKELIER });
  assert.deepEqual(picked(rows), [['iron_bar', 'iron_bar', 500], ['ashes@0', 'soda_ash', 1234], ['uncut_sapphire', 'uncut_sapphire', 100]]);
  const [bar, ash] = rows;
  assert.equal(bar.choices, undefined, 'nothing to choose');
  assert.deepEqual([ash.icon, ash.choices.slice(0, 2), ash.slots, ash.min, ash.max], ['ashes', ['ashes', 'soda_ash'], [1], 1234, 1234]);
  // an item with an icon of its own reads as before
  const { parts, ...whole } = item(m, 'iron_bar');
  assert.deepEqual(bar, { key: 'iron_bar', ...whole });
});

test('review: soda ash rather than ashes, until you say otherwise; a stack an earlier read filed under Ashes moves over (v2.5.1)', () => {
  const m = merged([{ slot: 0, icon: 'ashes', count: 1234 }]);
  const first = opts => reviewRows(m, { likelier: LIKELIER, ...opts })[0].slug;
  assert.equal(first({}), 'soda_ash', 'banked for glass far more often than ashes are kept');
  assert.equal(reviewRows(m)[0].slug, 'ashes', "nothing likelier given: the icon's own name");
  // v2.5.0 filed it under Ashes without asking, so ashes in your bank say nothing
  assert.equal(first({ bank: { ashes: 1234 } }), 'soda_ash');
  assert.equal(first({ bank: { ashes: 1234, soda_ash: 900 } }), 'soda_ash');
  // what you said last time is kept, whichever it was
  assert.equal(first({ memory: { ashes: ['ashes'] } }), 'ashes');
  assert.equal(first({ memory: { ashes: ['soda_ash'] }, bank: { ashes: 50 } }), 'soda_ash');
  assert.equal(first({ memory: { ashes: ['gold_bar'] } }), 'soda_ash', 'a pick that is not one of them is ignored');
  assert.equal(first({ memory: { ashes: ['ashes', 'soda_ash'] } }), 'soda_ash', 'two stacks then, one now: the picks may not line up, so they are left');

  // the same amount under Ashes, none under Soda ash: the same stack, moved over
  const rows = reviewRows(m, { likelier: LIKELIER, bank: { ashes: 1234 } });
  assert.deepEqual(movedFrom(rows, { ashes: 1234 }), { 'ashes@0': 'ashes' });
  assert.deepEqual(movedFrom(rows, { ashes: 1200 }), {}, 'another amount: not this stack, as far as a part of the bank shows');
  assert.deepEqual(movedFrom(rows, { ashes: 1200 }, { complete: true }), { 'ashes@0': 'ashes' }, 'the whole bank was read and nothing in it is ashes');
  assert.deepEqual(movedFrom(rows, { ashes: 1234, soda_ash: 10 }), {}, 'soda ash is in your bank already');
  assert.deepEqual(movedFrom(rows, { ashes: 1234, soda_ash: 10 }, { complete: true }), {});
  assert.deepEqual(movedFrom(rows, {}), {});
  // picked as ashes after all: nothing moves
  assert.equal(pickRow(rows, 'ashes@0', 'ashes'), true);
  assert.equal(rows[0].slug, 'ashes');
  assert.deepEqual(movedFrom(rows, { ashes: 1234 }), {});
  assert.equal(pickRow(rows, 'ashes@0', 'ashes'), false, 'already that');
  assert.equal(pickRow(rows, 'ashes@0', 'gold_bar'), false, 'not one of the two');
  assert.equal(pickRow(rows, 'nothing', 'ashes'), false);
  // 100K and up the bank shows a rounded amount: yours fits if it is in the range
  const big = reviewRows(merged([{ slot: 0, icon: 'ashes', count: 150_420 }]), { likelier: LIKELIER });
  assert.deepEqual(movedFrom(big, { ashes: 150_420 }), { 'ashes@0': 'ashes' });
  assert.deepEqual(movedFrom(big, { ashes: 151_000 }), {});
});

test('review: both in the bank are a line each, and picking one swaps the other (v2.5.1)', () => {
  const m = merged([{ slot: 0, icon: 'ashes', count: 40 }, { slot: 5, icon: 'ashes', count: 1234 }]);
  assert.equal(item(m, 'ashes').count, 1274, 'mergeReads still adds the slots up');
  let rows = reviewRows(m, { likelier: LIKELIER });
  assert.deepEqual(picked(rows), [['ashes@0', 'soda_ash', 40], ['ashes@1', 'ashes', 1234]], 'one of each: a bank holds one stack of an item');
  assert.deepEqual(rows.map(r => r.slots), [[0], [5]]);
  assert.equal(pickRow(rows, 'ashes@0', 'ashes'), true);
  assert.deepEqual(picked(rows), [['ashes@0', 'ashes', 40], ['ashes@1', 'soda_ash', 1234]], 'swapped');
  // remembered in the bank's order, while it shows as many stacks
  rows = reviewRows(m, { likelier: LIKELIER, memory: { ashes: ['ashes', 'soda_ash'] } });
  assert.deepEqual(picked(rows), [['ashes@0', 'ashes', 40], ['ashes@1', 'soda_ash', 1234]]);
  // the one whose amount you typed in is that one, wherever it sits
  rows = reviewRows(m, { likelier: LIKELIER, bank: { soda_ash: 1234 } });
  assert.deepEqual(picked(rows), [['ashes@0', 'ashes', 40], ['ashes@1', 'soda_ash', 1234]]);
  assert.deepEqual(movedFrom(rows, { soda_ash: 1234 }), {});
  // Once you've said which is which, the amounts in your bank tell them apart when a picture shows
  // only one of the two: its very amount, else the nearer one
  const one = n => reviewRows(merged([{ slot: 7, icon: 'ashes', count: n }]), { likelier: LIKELIER, memory: { ashes: ['soda_ash', 'ashes'] }, bank: { soda_ash: 1234, ashes: 40 } })[0].slug;
  assert.equal(one(40), 'ashes');
  assert.equal(one(1234), 'soda_ash');
  assert.equal(one(55), 'ashes', 'nearer 40 than 1,234');
  assert.equal(one(900), 'soda_ash');
  // (before you have, ashes in your bank prove nothing: v2.5.0 filed soda ash there)
  assert.equal(reviewRows(merged([{ slot: 7, icon: 'ashes', count: 40 }]), { likelier: LIKELIER, bank: { soda_ash: 1234, ashes: 40 } })[0].slug, 'soda_ash');
  // one more stack than last time: the amounts place the ones you have
  rows = reviewRows(m, { likelier: LIKELIER, memory: { ashes: ['soda_ash'] }, bank: { soda_ash: 1234 } });
  assert.deepEqual(picked(rows), [['ashes@0', 'ashes', 40], ['ashes@1', 'soda_ash', 1234]]);
  assert.deepEqual(movedFrom(reviewRows(m, { likelier: LIKELIER }), { ashes: 40 }, { complete: true }), {}, 'a line says it is ashes');
});

test('review: enchanted jewellery by default, the plain piece once you have typed it in (v2.5.1)', () => {
  const one = merged([{ slot: 0, icon: 'ring_of_recoil', count: 500 }]);
  const first = (m, opts) => picked(reviewRows(m, { likelier: LIKELIER, ...opts })).map(r => r[1]);
  assert.deepEqual(first(one, {}), ['ring_of_recoil'], 'what a bank mostly holds');
  assert.deepEqual(first(one, { bank: { ring_of_recoil: 500 } }), ['ring_of_recoil']);
  // a read never files a stack under the plain name without asking, so that amount is yours
  assert.deepEqual(first(one, { bank: { sapphire_ring: 500 } }), ['sapphire_ring']);
  assert.deepEqual(first(one, { bank: { sapphire_ring: 480 } }), ['sapphire_ring'], 'whatever the amount');
  assert.deepEqual(movedFrom(reviewRows(one, { bank: { sapphire_ring: 480 } }), { sapphire_ring: 480 }), {});
  // both: one of each, the plain one by its amount
  const two = merged([{ slot: 3, icon: 'ring_of_recoil', count: 500 }, { slot: 9, icon: 'ring_of_recoil', count: 2 }]);
  assert.deepEqual(first(two, {}), ['ring_of_recoil', 'sapphire_ring']);
  assert.deepEqual(first(two, { bank: { sapphire_ring: 500 } }), ['sapphire_ring', 'ring_of_recoil']);
  assert.deepEqual(first(two, { bank: { sapphire_ring: 2 } }), ['ring_of_recoil', 'sapphire_ring']);
  // a third stack with that icon (a ring of recoil part used): it adds to one of the two, or you untick it
  const three = merged([{ slot: 0, icon: 'ring_of_recoil', count: 1 }, { slot: 1, icon: 'ring_of_recoil', count: 1 }, { slot: 2, icon: 'ring_of_recoil', count: 300 }]);
  assert.deepEqual(first(three, {}), ['ring_of_recoil', 'sapphire_ring', 'ring_of_recoil']);
  // (v3.1) what looks the same with fewer charges left is a choice of its own
  const glory = reviewRows(merged([{ slot: 0, icon: 'amulet_of_glory_4', count: 3 }]))[0];
  assert.deepEqual([glory.choices, glory.like], [['amulet_of_glory_4', 'amulet_of_glory', 'strung_dragonstone_amulet', 'amulet_of_glory_1', 'amulet_of_glory_2', 'amulet_of_glory_3'], undefined]);
});

test('review: any stack that looks like an unid herb can be said to be lantadyme (v2.5.1)', () => {
  const m = merged([
    { slot: 0, icon: 'unidentified_guam', count: 25 }, { slot: 1, icon: 'unidentified_guam', count: 642 },
    { slot: 2, icon: 'unidentified_ardrigal', count: 10 }, { slot: 3, icon: 'unidentified_guam', count: 7 },
  ]);
  assert.equal(item(m, UNID).count, 674, 'every "Herb" is one entry');
  // (v3.1) a quest's "Unidentified herb" is an item of its own (up to v3.0 it was counted as an unid herb)
  assert.equal(item(m, 'unidentified_ardrigal').count, 10);
  const opts = { likelier: LIKELIER, repeat: [UNID] };
  let rows = reviewRows(m, opts);
  // every stack that looks just like lantadyme has the choice (and, from v3.1, the quest herbs that look the same)
  assert.deepEqual(picked(rows), [[`${UNID}@0`, UNID, 25], [`${UNID}@1`, UNID, 642], [`${UNID}@2`, UNID, 7], ['unidentified_ardrigal@0', 'unidentified_ardrigal', 10]]);
  assert.deepEqual(rows.map(r => r.choices.slice(0, 2)), [[UNID, 'lantadyme'], [UNID, 'lantadyme'], [UNID, 'lantadyme'], ['unidentified_ardrigal', 'ardrigal']]);
  // several can be unid herbs, so saying one is lantadyme leaves the others be
  assert.equal(pickRow(rows, `${UNID}@1`, 'lantadyme', [UNID]), true);
  assert.deepEqual(picked(rows).map(r => r[1]), [UNID, 'lantadyme', UNID, 'unidentified_ardrigal']);
  // ...and saying another is, moves it (one stack of lantadyme)
  assert.equal(pickRow(rows, `${UNID}@2`, 'lantadyme', [UNID]), true);
  assert.deepEqual(picked(rows).map(r => r[1]), [UNID, UNID, 'lantadyme', 'unidentified_ardrigal']);
  assert.equal(pickRow(rows, `${UNID}@2`, UNID, [UNID]), true);
  assert.deepEqual(picked(rows).map(r => r[1]), [UNID, UNID, UNID, 'unidentified_ardrigal']);
  // lantadyme you typed in: the stack of that amount is it; with no such stack, they're all unid herbs
  assert.deepEqual(picked(reviewRows(m, { ...opts, bank: { lantadyme: 642 } })).map(r => r[1]), [UNID, 'lantadyme', UNID, 'unidentified_ardrigal']);
  assert.deepEqual(picked(reviewRows(m, { ...opts, bank: { lantadyme: 600 } })).map(r => r[1]), [UNID, UNID, UNID, 'unidentified_ardrigal']);
  // remembered while the bank shows as many of them
  assert.deepEqual(picked(reviewRows(m, { ...opts, memory: { [UNID]: [UNID, 'lantadyme', UNID] } })).map(r => r[1]), [UNID, 'lantadyme', UNID, 'unidentified_ardrigal']);
  assert.deepEqual(picked(reviewRows(m, { ...opts, memory: { [UNID]: [UNID, 'lantadyme'] } })).map(r => r[1]), [UNID, UNID, UNID, 'unidentified_ardrigal']);
  // an earlier read counted the lantadyme as unid herbs: a lone stack of that amount moves over
  const lone = reviewRows(merged([{ slot: 0, icon: 'unidentified_guam', count: 642 }]), opts);
  pickRow(lone, `${UNID}@0`, 'lantadyme', [UNID]);
  assert.deepEqual(movedFrom(lone, { [UNID]: 642 }), { [`${UNID}@0`]: UNID });
  // with other unid herbs beside it, they're simply counted again
  rows = reviewRows(m, opts);
  pickRow(rows, `${UNID}@1`, 'lantadyme', [UNID]);
  assert.deepEqual(movedFrom(rows, { [UNID]: 674 }), {});
  assert.deepEqual(movedFrom(rows, { [UNID]: 674 }, { complete: true }), {});
});


// ── The inventory: loot (v3) ─────────────────────────────────────────────
const LOOT = [
  { slot: 0, icon: 'rune_scimitar', count: 1 },
  { slot: 1, icon: 'rune_scimitar', count: 1 },               // two of them: a slot each
  { slot: 2, icon: 'firerune', count: 150 },
  { slot: 3, icon: 'big_bones', count: 1 },
  { slot: 5, icon: 'uncut_sapphire', count: 1 },
  { slot: 9, icon: 'steel_axe', count: 1 },
  { slot: 14, icon: 'lobster', count: 1 },                     // food you brought: a planner item, not a fire giant's drop
  { slot: 27, icon: 'lawrune', count: 2 },
];
const inv = img => readInventory(img, icons, STACK_FONT);
const slugsOf = r => r.slots.map(s => [s.slot, s.entry?.of || s.entry?.slug, s.count]);

test('inventory: found where the client draws it on the game canvas, and read slot by slot (v3)', () => {
  const r = inv(fakeInventory({ items: LOOT }));
  assert.equal(r.ok, true);
  assert.deepEqual([r.x, r.y], [INV_LAYOUT.x, INV_LAYOUT.y]);
  assert.deepEqual(slugsOf(r), [[0, 'rune_scimitar', 1], [1, 'rune_scimitar', 1], [2, 'firerune', 150], [3, 'big_bones', 1], [5, 'uncut_sapphire', 1], [9, 'steel_axe', 1], [14, 'lobster', 1], [27, 'lawrune', 2]]);
  assert.equal(r.empty.length, 20);
  assert.equal(r.unknown, 0);
});

test('inventory: a crop of the side panel, a picture with the canvas somewhere in it, darker colours, the bank open beside it (v3)', () => {
  const whole = fakeInventory({ items: LOOT });
  // a crop around the side panel
  const r1 = inv(crop(whole, 553, 205, 190, 261));
  assert.deepEqual([r1.x, r1.y], [16, 8]);
  assert.deepEqual(slugsOf(r1), slugsOf(inv(whole)));
  // the canvas inside a bigger picture (another tool's screenshot of the window)
  const big = fakeInventory({ items: LOOT, width: 900, height: 620, x: 600, y: 300 });
  const r2 = inv(big);
  assert.deepEqual([r2.x, r2.y], [600, 300]);
  assert.deepEqual(slugsOf(r2), slugsOf(inv(whole)));
  // the brightness setting bends every colour
  assert.deepEqual(slugsOf(inv(fakeInventory({ items: LOOT, brightness: 1.3 }))), slugsOf(inv(whole)));
  // the bank open too: the side panel is still what you carry
  const both = fakeInventory({ items: LOOT, bank: [{ slot: 0, icon: 'lawrune', count: 3960 }, { slot: 1, icon: 'yew_logs', count: 1044 }, { slot: 8, icon: 'coal', count: 500 }] });
  const r3 = inv(both);
  assert.deepEqual([r3.x, r3.y], [INV_LAYOUT.x, INV_LAYOUT.y]);
  assert.deepEqual(slugsOf(r3), slugsOf(inv(whole)));
  // nothing carried: nothing to say where the inventory is
  assert.equal(inv(fakeInventory({ items: [] })).ok, false);
});

test('inventory: screenshots add up (each is a trip), and the review is the bank\'s (v3)', () => {
  const a = inv(fakeInventory({ items: LOOT }));
  const b = inv(fakeInventory({ items: [{ slot: 0, icon: 'rune_scimitar', count: 1 }, { slot: 1, icon: 'firerune', count: 37 }, { slot: 2, icon: 'ashes', count: 1 }] }));
  const sum = sumReads([a, b]);
  assert.equal(item(sum, 'rune_scimitar').count, 3);
  assert.equal(item(sum, 'firerune').count, 187);
  assert.equal(sum.seen, 11);
  // ashes look exactly like soda ash: a line with a choice, as on the Bank tab
  const rows = reviewRows(sum, { likelier: { ashes: 'soda_ash' } });
  const ash = rows.find(r => r.icon === 'ashes');
  assert.ok(ash.choices.includes('soda_ash'));
  assert.equal(rows.filter(r => r.slug === 'rune_scimitar').reduce((n, r) => n + r.count, 0), 3);
});

// (v3.7) 2005's bank: 288 slots (rev 289's bank_main.if: 36 rows, scroll 1367), told from 2004's by its grip
test("2005's bank, 288 slots, read like 2004's: its grip says which, and its last rows are read", async () => {
  const { BANK_2004, BANK_2005, readBank: read, prepareIcons: prep } = await import('./bankread.js');
  const { fakeBank } = await import('./bankfake.mjs');
  const D = await import('./bankread-data.js');
  const { readFileSync } = await import('node:fs');
  const { decodePng } = await import('./testpng.mjs');
  const icons = prep(decodePng(readFileSync(new URL('./bankicons.png', import.meta.url))), D.BANK_ICONS, D.BANK_ICONS_PER_ROW);
  assert.deepEqual([BANK_2004, BANK_2005], [{ rows: 30, scrollHeight: 1145 }, { rows: 36, scrollHeight: 1367 }]);
  // (the layout the build read is rev 289's, 2005's)
  assert.deepEqual([D.BANK_LAYOUT.rows, D.BANK_LAYOUT.scrollHeight], [36, 1367]);
  const top = read(fakeBank({ items: [{ slot: 0, icon: 'lawrune', count: 4000 }], size: BANK_2005 }), icons, D.STACK_FONT, D.BANK_LAYOUT);
  assert.deepEqual([top.ok, top.scroll, top.slotsInBank], [true, 0, 288]);
  const deep = read(fakeBank({ items: [{ slot: 250, icon: 'coal', count: 900 }, { slot: 287, icon: 'firerune', count: 5 }], size: BANK_2005, scroll: 1367 - 229 }), icons, D.STACK_FONT, D.BANK_LAYOUT);
  assert.deepEqual(deep.slots.map(s => [s.slot, s.entry.slug, s.count]), [[250, 'coal', 900], [287, 'firerune', 5]]);
  // 2004's, as before
  const old = read(fakeBank({ items: [{ slot: 239, icon: 'lawrune', count: 3 }], size: BANK_2004, scroll: 1145 - 229 }), icons, D.STACK_FONT, D.BANK_LAYOUT);
  assert.deepEqual([old.slotsInBank, old.slots.map(s => s.slot)], [240, [239]]);
});
