import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { allDaysLabel, blankPlan, daysText, fillTables, fillText, tableDeadline, voteResult, type FestivalPlan } from '../festival.ts';
import { festivalChoices, followingDays, kindChoice, kindOf, nextChoice, pickedDays, pickedKind, tableRules } from '../festivalChoices.ts';

// Friday to Saturday, and Thursday to Sunday.
const FRI = '2027-06-11';
const SAT = '2027-06-12';
const TWO = [FRI, SAT];
const count = (want: number, can: number, no: number) => ({ want, can, no });
const now = new Date(2027, 0, 4, 12);
const plan = (patch: Partial<FestivalPlan> = {}): FestivalPlan => ({ ...blankPlan(FRI, SAT), table: { min: 8, max: 10 }, categories: [{ name: 'VIP', tableOre: 2_400_000 }, { name: 'Vanlig', tableOre: 1_600_000 }], ...patch });

describe('what the vote comes to', () => {
  it('every day more than half want', () => {
    assert.deepEqual(voteResult([{ date: FRI, counts: count(5, 0, 1) }, { date: SAT, counts: count(4, 2, 0) }], 7, '2027-01-04'), [FRI, SAT]);
    assert.deepEqual(voteResult([{ date: FRI, counts: count(2, 0, 4) }, { date: SAT, counts: count(5, 1, 0) }], 7, '2027-01-04'), [SAT]);
  });
  it('none that many want: the day most can', () => {
    assert.deepEqual(voteResult([{ date: FRI, counts: count(1, 3, 2) }, { date: SAT, counts: count(2, 1, 3) }], 6, '2027-01-04'), [FRI]);
  });
  it('a tie, or no answers: nobody knows', () => {
    assert.equal(voteResult([{ date: FRI, counts: count(2, 0, 2) }, { date: SAT, counts: count(2, 0, 2) }], 4, '2027-01-04'), null);
    assert.equal(voteResult([{ date: FRI, counts: count(0, 0, 0) }, { date: SAT, counts: count(0, 0, 0) }], 0, '2027-01-04'), null);
  });
  it('a day that has been does not count', () => {
    assert.deepEqual(voteResult([{ date: FRI, counts: count(6, 0, 0) }, { date: SAT, counts: count(1, 2, 3) }], 6, SAT), [SAT]);
  });
});

describe('the days in words', () => {
  it('one, several, the whole weekend, all of them', () => {
    assert.equal(daysText([SAT], TWO), 'lørdag 12. juni');
    assert.equal(daysText([SAT, FRI], TWO), 'hele helga');
    assert.equal(daysText([FRI, SAT], [FRI, SAT, '2027-06-13']), 'fredag og lørdag');
    assert.equal(daysText(['2027-06-10', FRI, SAT], ['2027-06-10', FRI, SAT]), 'alle dagene');
    assert.equal(allDaysLabel(TWO), 'Hele helga');
    assert.equal(allDaysLabel(['2027-06-09', '2027-06-10']), 'Alle dagene');
  });
});

describe('how many tables', () => {
  it('follows the people, unless there is a limit', () => {
    assert.deepEqual([8, 10, 16, 20, 24].map((n) => fillTables(n, { min: 8, max: 10 }).tables), [1, 1, 2, 2, 3]);
    assert.deepEqual(fillTables(16, { min: 8, max: 10 }, 1), { tables: 1, seated: 10, waiting: 6, missing: 0, free: 0 });
    assert.deepEqual(fillTables(9, { min: 8, max: 10 }, 1), { tables: 1, seated: 9, waiting: 0, missing: 0, free: 1 });
  });
  it('says so to those who wait, instead of counting down to a table that will not come', () => {
    assert.match(fillText(12, { min: 8, max: 10 }, undefined, 1).detail!, /2 får ikke plass\. Det blir høyst /);
    assert.match(fillText(12, { min: 8, max: 10 }).detail!, /4 til gir bord nummer 2/);
  });
});

describe('when they must have signed up', () => {
  it('so many days from now, no later than the evening before', () => {
    assert.equal(tableDeadline(SAT, 14, now), new Date(2027, 0, 18, 20).toISOString());
    assert.equal(tableDeadline(SAT, 14, new Date(2027, 5, 8, 12)), new Date(2027, 5, 11, 20).toISOString());
    // Too close to the evening before: until noon the day itself. After that, too late.
    assert.equal(tableDeadline(SAT, 14, new Date(2027, 5, 11, 19)), new Date(2027, 5, 12, 12).toISOString());
    assert.equal(tableDeadline(SAT, 14, new Date(2027, 5, 12, 13)), null);
  });
});

describe('what the organizer has chosen', () => {
  it('nothing: a vote for a week, as many tables as they fill, and money when a table is full', () => {
    const c = festivalChoices({ startDate: FRI, plan: plan() }, now);
    assert.deepEqual(c, { decided: null, voteUntil: new Date(2027, 0, 11, 20).toISOString(), table: null, signupDays: 14, maxTables: null, collectEarly: true, pre: false });
  });
  it('the days are settled: no vote, and only days the festival has', () => {
    const c = festivalChoices({ startDate: FRI, plan: plan(), decided: [SAT, '2027-06-20'], voteDays: 3 }, now);
    assert.deepEqual([c.decided, c.voteUntil], [[SAT], null]);
    assert.equal(pickedDays(['2027-06-20'], TWO), null);
    assert.deepEqual(pickedDays(null, [SAT]), [SAT]);
  });
  it('a table costs so much for each', () => {
    const c = festivalChoices({ startDate: FRI, plan: plan(), kind: { name: 'VIP', tableOre: 2_400_000 } }, now);
    assert.deepEqual(c.table, { category: 'VIP', priceOre: 300_000, seatsMin: 8, seatsMax: 10 });
  });
  it('a kind that has changed price must be chosen again; the only one there is, is chosen', () => {
    assert.equal(pickedKind({ plan: plan(), kind: { name: 'VIP', tableOre: 1 } }), undefined);
    assert.equal(pickedKind({ plan: plan() }), undefined);
    assert.equal(pickedKind({ plan: plan(), kind: null }), null);
    assert.deepEqual(pickedKind({ plan: plan({ categories: [{ name: 'Bord', tableOre: 800_000 }] }) }), { name: 'Bord', tableOre: 800_000 });
    assert.equal(pickedKind({ plan: plan({ categories: [] }) }), null);
    assert.equal(pickedKind({ plan: plan({ noTables: true }), kind: { name: 'VIP', tableOre: 2_400_000 } }), null);
  });
  it('no tables: nothing to collect', () => {
    const c = festivalChoices({ startDate: FRI, plan: plan({ noTables: true }), kind: { name: 'VIP', tableOre: 2_400_000 } }, now);
    assert.deepEqual([c.table, c.collectEarly], [null, false]);
  });
  it('there and back: the kind behind a price', () => {
    const vip = { name: 'VIP', tableOre: 2_400_000 };
    assert.deepEqual(kindOf(kindChoice(vip, { min: 8, max: 10 }), plan().categories), vip);
    assert.deepEqual(kindOf({ category: 'Gammel', priceOre: 100_000, seatsMin: 8 }, plan().categories), { name: null, tableOre: 800_000 });
  });
  it('only the number of tables is changed: the table is what it was, also when the price list is another now', () => {
    const old = { category: 'Kategori 3', priceOre: 300_000, seatsMin: 8, seatsMax: 10 };
    const seats = { min: 8, max: 10 };
    for (const categories of [[{ name: 'Kategori 3', tableOre: 2_400_000 }], [{ name: 'Kategori 3', tableOre: 2_600_000 }], [{ name: 'VIP', tableOre: 2_400_000 }], []]) {
      const kind = kindOf(old, categories);
      assert.deepEqual(nextChoice(old, categories, kind, seats), old);
      assert.deepEqual(nextChoice(old, categories, kind, { min: 8, max: 12 }), { ...old, seatsMax: 12 });
    }
    const dearer = { name: 'Kategori 3', tableOre: 2_600_000 };
    assert.deepEqual(nextChoice(old, [dearer], dearer, seats), { ...old, priceOre: 325_000 }, 'chosen again, at what it costs now');
    assert.deepEqual(nextChoice(old, [], { name: null, tableOre: 1_600_000 }, seats), { ...old, category: null, priceOre: 200_000 });
    assert.deepEqual([nextChoice(old, [], null, seats), nextChoice(null, [dearer], dearer, seats)?.priceOre], [null, 325_000]);
  });

  it('another kind of table: the days that are out follow, but not one that is booked or has its own', () => {
    const old = { category: 'Kategori 1', priceOre: 350_000, seatsMin: 8, seatsMax: 10 };
    const next = { ...old, category: 'Kategori 2', priceOre: 300_000 };
    const days = [
      { day: '2027-06-11', tables: { ...old, bookedAt: null } },
      { day: '2027-06-12', tables: { ...old, bookedAt: null } },
      { day: '2027-06-13', tables: { ...old, bookedAt: '2027-05-01T10:00:00Z' } },
      { day: '2027-06-14', tables: { ...old, priceOre: 400_000, bookedAt: null } },
      { day: '2027-06-15', tables: null },
    ];
    const follow = (from: typeof old | null, to: typeof old | null, now = new Date(2027, 5, 1, 12)) => followingDays(days, from, to, now).map((d) => d.day);
    assert.deepEqual(follow(old, next), ['2027-06-11', '2027-06-12']);
    assert.deepEqual(follow(old, { ...old, seatsMax: 12 }), ['2027-06-11', '2027-06-12']);
    assert.deepEqual(follow(old, next, new Date(2027, 5, 11, 14)), ['2027-06-12'], 'the first day has begun: too late to sign up again');
    for (const [from, to] of [[old, { ...old }], [null, next], [old, null]] as const) assert.deepEqual(follow(from, to), []);
  });

  it('the rest in a line', () => {
    assert.equal(tableRules({ maxTables: null, signupDays: 14, collectEarly: true }), 'Dere tar så mange bord dere fyller. To uker på å melde seg på. Pengene kreves inn når et bord er fullt.');
    assert.equal(tableRules({ maxTables: 1, signupDays: 7, collectEarly: false }), 'Høyst ett bord. En uke på å melde seg på. Pengene kreves inn når du har bestilt.');
  });
});
