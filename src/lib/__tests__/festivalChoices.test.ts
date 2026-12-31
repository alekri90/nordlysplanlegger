import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { allDaysLabel, blankPlan, daysText, payDeadline, payDeadlineOn, payReminders, voteResult, type FestivalPlan } from '../festival.ts';
import { festivalChoices, kindChoice, kindOf, nextChoice, pickedDays, pickedKind } from '../festivalChoices.ts';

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

describe('when they must have paid', () => {
  it('so many days from now, no later than the evening before', () => {
    assert.equal(payDeadline(SAT, 14, now), new Date(2027, 0, 18, 20).toISOString());
    assert.equal(payDeadline(SAT, 14, new Date(2027, 5, 8, 12)), new Date(2027, 5, 11, 20).toISOString());
    // Too close to the evening before: until noon the day itself. After that, too late.
    assert.equal(payDeadline(SAT, 14, new Date(2027, 5, 11, 19)), new Date(2027, 5, 12, 12).toISOString());
    assert.equal(payDeadline(SAT, 14, new Date(2027, 5, 12, 13)), null);
    // A day the organizer picks: the evening, never later than before the festival, and not one that is over.
    assert.equal(payDeadlineOn(SAT, '2027-02-01', now), new Date(2027, 1, 1, 20).toISOString());
    assert.equal(payDeadlineOn(SAT, '2027-06-12', now), new Date(2027, 5, 11, 20).toISOString());
    assert.equal(payDeadlineOn(SAT, '2027-01-04', new Date(2027, 0, 4, 19, 30)), null);
  });

  it('those who are missing are reminded before the time is out, never the day it is sent', () => {
    const at = (day: number) => payReminders(new Date(2027, 0, day, 20).toISOString(), new Date(2027, 0, 4, 12));
    assert.equal(at(11), 'tre dager før, dagen før og samme dag');
    assert.equal(at(7), 'dagen før og samme dag');
    assert.equal(at(6), 'dagen før og samme dag');
    assert.equal(at(5), 'samme dag');
    assert.equal(at(4), null);
  });
});

describe('what the organizer has chosen', () => {
  it('nothing: a vote for a week', () => {
    const c = festivalChoices({ startDate: FRI, plan: plan() }, now);
    assert.deepEqual(c, { decided: null, voteUntil: new Date(2027, 0, 11, 20).toISOString(), table: null, pre: false });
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
  it('no tables: nothing to pay for', () => {
    const c = festivalChoices({ startDate: FRI, plan: plan({ noTables: true }), kind: { name: 'VIP', tableOre: 2_400_000 } }, now);
    assert.equal(c.table, null);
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
});
