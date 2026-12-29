import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventKit, KitBringItem, KitHousehold, TaskNeed } from '../../data/types';
import { distributionLine, isFree, missingHouseholds, missingLine, receiverOf, shareHint, shortNames, suggestDistribution, taskGroups, thingsPerHousehold } from '../eventTasks.ts';

const home = (id: string, names: string[], over: Partial<KitHousehold> = {}): KitHousehold => ({
  id,
  members: names.map((name) => ({ memberId: `m-${name}`, name, attending: true })),
  adults: names.length,
  declaredAdults: names.length,
  children: 0,
  set: true,
  ...over,
});
const thing = (label: string, over: Partial<KitBringItem> = {}): KitBringItem => ({
  id: label, label, note: null, claimedBy: null, mine: false, addedByMe: false, category: 'food', amount: 1, unit: null, taken: 0, myCount: 0,
  parts: [], asked: [], askMe: null, open: false, dish: null, who: [], ours: false, ourCount: 0, given: false, ...over,
});
const has = (household: string, count = 1): Partial<KitBringItem> => ({ taken: count, who: [{ household, memberId: `m-${household}`, name: household, count }] });
const kit = (homes: KitHousehold[], bring: KitBringItem[], over: Partial<EventKit> = {}): EventKit => ({
  me: null, organizer: true, details: null, myDiet: null, myDietNone: false, diets: [], bring, people: [], rides: [], poker: [],
  party: { households: homes, people: [] }, household: null, waiting: [], tasks: null, ...over,
});
const five = [home('a', ['Emma', 'Erik']), home('b', ['Kari', 'Ola'], { children: 2 }), home('c', ['Per']), home('d', ['Lise', 'Jon']), home('e', ['Siv'])];
const things = (n: number) => Array.from({ length: n }, (_, i) => thing(`Ting ${i + 1}`));

describe('the list', () => {
  it('puts each thing in one place; the rest of one we have a part of is still free', () => {
    const items = [
      thing('Snacks', { ...has('b'), ours: true }),
      thing('Is', has('c')),
      thing('Kake'),
      thing('Quiz', { asked: [{ memberId: 'm-Per', name: 'Per', declined: false }] }),
      thing('Salat', { asked: [{ memberId: 'm-Per', name: 'Per', declined: true }] }),
      thing('Brus', { amount: 4, ...has('b', 2), ours: true }),
      thing('Raketter', { open: true, ...has('c') }),
    ];
    const g = taskGroups(items);
    const names = (x: KitBringItem[]) => x.map((b) => b.label);
    assert.deepEqual(names(g.ours), ['Snacks', 'Brus']);
    assert.deepEqual(names(g.free), ['Kake', 'Salat', 'Brus']);
    assert.deepEqual(names(g.asked), ['Quiz']);
    assert.deepEqual(names(g.taken), ['Is']);
    assert.deepEqual(names(g.open), ['Raketter']);
    assert.deepEqual([g.done, g.total], [2, 6]);
  });

  it('says how many each should take', () => {
    assert.equal(shareHint(kit(five, things(10))), '10 ting på 5 familier. To hver, så går det opp.');
    assert.equal(shareHint(kit(five, things(12))), '12 ting på 5 familier. To eller tre hver, så går det opp.');
    assert.equal(shareHint(kit(five, things(3))), '3 ting på 5 familier. Det holder om noen tar én.');
    assert.equal(shareHint(kit([home('c', ['Per']), home('e', ['Siv'])], things(2))), '2 ting på 2 stykker. Én hver, så går det opp.');
    assert.equal(shareHint(kit(five, [thing('Raketter', { open: true })])), null);
    assert.equal(shareHint(kit([home('c', ['Per'])], things(2))), null);
  });
});

describe('sharing out the rest', () => {
  const count = (k: EventKit) => {
    const n = thingsPerHousehold(k.bring);
    for (const g of suggestDistribution(k)) n.set(g.household, (n.get(g.household) ?? 0) + 1);
    return Object.fromEntries(n);
  };

  it('gives everyone as many, counting what they have', () => {
    const k = kit(five, [thing('Is', has('b')), thing('Kake', has('b')), thing('Øl', has('c')), ...things(7)]);
    assert.deepEqual(count(k), { a: 2, b: 2, c: 2, d: 2, e: 2 });
    assert.equal(distributionLine(k, suggestDistribution(k)), 'Da har alle familiene to ting hver.');
  });

  it('never gives somebody what they, or whoever they come with, said no to', () => {
    const no = (name: string) => ({ memberId: `m-${name}`, name, declined: true });
    const k = kit(five.slice(1, 3), [thing('Quiz', { asked: [no('Ola')] }), thing('Kake'), thing('Tale', { asked: [no('Kari'), no('Per')] })]);
    assert.deepEqual(suggestDistribution(k), [
      { itemId: 'Quiz', household: 'c' },
      { itemId: 'Kake', household: 'b' },
    ]);
    assert.equal(distributionLine(k, suggestDistribution(k)), 'Da har alle familiene én ting hver. Én ting er fortsatt ledig.');
  });

  it('leaves out what somebody is asked about, what several can bring, and those who are not coming', () => {
    const away = home('x', ['Bo'], { members: [{ memberId: 'm-Bo', name: 'Bo', attending: false }] });
    const k = kit([away, five[2]], [thing('A', { asked: [{ memberId: 'm-Per', name: 'Per', declined: false }] }), thing('B', { open: true }), thing('C'), thing('D', { amount: 3, ...has('c') })]);
    assert.deepEqual(suggestDistribution(k), [
      { itemId: 'C', household: 'c' },
      { itemId: 'D', household: 'c' },
    ]);
    assert.deepEqual(suggestDistribution(kit([], things(3))), []);
  });

  it('says what it comes to when it does not go up, and who gets it', () => {
    const k = kit(five, things(7));
    assert.equal(distributionLine(k, suggestDistribution(k)), 'Da har alle familiene én eller to ting hver.');
    const few = kit(five, things(2));
    assert.equal(distributionLine(few, suggestDistribution(few)), 'Da er alt fordelt.');
    assert.equal(receiverOf(k, 'b'), 'm-Kari');
    const half = kit([home('b', ['Kari', 'Ola'], { members: [{ memberId: 'm-Kari', name: 'Kari', attending: false }, { memberId: 'm-Ola', name: 'Ola', attending: true }] })], []);
    assert.equal(receiverOf(half, 'b'), 'm-Ola');
  });

  it('counts as free just what the database does', () => {
    assert.equal(isFree(thing('A')), true);
    assert.equal(isFree(thing('A', { amount: 3, taken: 2 })), true);
    assert.equal(isFree(thing('A', { amount: 3, taken: 3 })), false);
    assert.equal(isFree(thing('A', { open: true })), false);
  });
});

describe('who lacks what', () => {
  it('is one line per household, the unanswered invitations last', () => {
    const missing = (memberId: string, household: string, needs: TaskNeed[]) => ({ memberId, household, needs });
    const k = kit(five, [], {
      tasks: { remind: true, nextReminder: null, toldAt: null, tellsAt: null, news: false, unreached: [], missing: [missing('m1', 'x', ['rsvp']), missing('m2', 'd', ['tasks', 'diet']), missing('m3', 'd', ['tasks', 'polls'])] },
    });
    assert.deepEqual(missingHouseholds(k), [
      { household: 'd', memberIds: ['m2', 'm3'], needs: ['tasks', 'diet', 'polls'] },
      { household: 'x', memberIds: ['m1'], needs: ['rsvp'] },
    ]);
    assert.equal(missingLine(['tasks']), 'har ikke valgt noe');
    assert.equal(missingLine(['tasks', 'polls', 'diet']), 'har ikke valgt noe, stemt og svart på allergier');
  });

  it('keeps a long row of names short', () => {
    assert.equal(shortNames(['Lise', 'Ola']), 'Lise og Ola');
    assert.equal(shortNames(['Lise', 'Ola', 'Per', 'Siv']), 'Lise, Ola og 2 til');
  });
});
