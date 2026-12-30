import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventKit, KitBringItem, KitHousehold, TaskNeed } from '../../data/types';
import { amComing, askedText, comingHouseholds, concerned, distributionLine, inSentence, isFree, loadText, missingHouseholds, missingLine, missingLines, ourAmount, ourLines, reachText, receiverOf, shareHint, shortNames, suggestDistribution, taskGroups, thingsPerHousehold, thingText, whenText, whoText } from '../eventTasks.ts';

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
      thing('Quiz', { asked: [{ memberId: 'm-Per', household: 'c', name: 'Per', declined: false }] }),
      thing('Salat', { asked: [{ memberId: 'm-Per', household: 'c', name: 'Per', declined: true }] }),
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
    const no = (name: string) => ({ memberId: `m-${name}`, household: null, name, declined: true });
    const k = kit(five.slice(1, 3), [thing('Quiz', { asked: [no('Ola')] }), thing('Kake'), thing('Tale', { asked: [no('Kari'), no('Per')] })]);
    assert.deepEqual(suggestDistribution(k), [
      { itemId: 'Quiz', household: 'c' },
      { itemId: 'Kake', household: 'b' },
    ]);
    assert.equal(distributionLine(k, suggestDistribution(k)), 'Da har alle familiene én ting hver. Én ting er fortsatt ledig.');
  });

  it('leaves out what somebody is asked about, what several can bring, and those who are not coming', () => {
    const away = home('x', ['Bo'], { members: [{ memberId: 'm-Bo', name: 'Bo', attending: false }] });
    const k = kit([away, five[2]], [thing('A', { asked: [{ memberId: 'm-Per', household: 'c', name: 'Per', declined: false }] }), thing('B', { open: true }), thing('C'), thing('D', { amount: 3, ...has('c') })]);
    assert.deepEqual(suggestDistribution(k), [
      { itemId: 'C', household: 'c' },
      { itemId: 'D', household: 'c' },
    ]);
    assert.deepEqual(suggestDistribution(kit([], things(3))), []);
  });

  it('counts what they are asked about as theirs, so nobody is asked about one more than the others', () => {
    const asked = (household: string, name: string) => ({ asked: [{ memberId: `m-${household}`, household, name, declined: false }] });
    const k = kit(five.slice(1, 3), [thing('Is', asked('b', 'Kari og Ola')), thing('Kake'), thing('Brus', { amount: 4, ...has('b', 1), ...asked('b', 'Kari og Ola') })]);
    assert.deepEqual(Object.fromEntries(thingsPerHousehold(k.bring, true)), { b: 2 });
    assert.deepEqual(Object.fromEntries(thingsPerHousehold(k.bring)), { b: 1 }, 'has is only what somebody took or said yes to');
    assert.equal(loadText(k, 'b'), 'Har brus og er spurt om is');
    assert.equal(loadText(k, 'c'), 'Har ingenting ennå');
    assert.equal(loadText(kit(five, [thing('Is', asked('b', 'Kari')), thing('Kake', asked('b', 'Kari'))]), 'b'), 'Er spurt om to ting');
    assert.deepEqual(suggestDistribution(k), [{ itemId: 'Kake', household: 'c' }]);
  });

  it('says what it comes to when it does not go up, and who gets it', () => {
    const k = kit(five, things(7));
    assert.equal(distributionLine(k, suggestDistribution(k)), 'Da har alle familiene én eller to ting hver.');
    assert.equal(distributionLine(k, []), 'Ingenting er fordelt ennå.');
    assert.equal(distributionLine(k, suggestDistribution(k).slice(0, 3)), 'Fire ting er fortsatt ledige.');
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

describe('who hears about a thing', () => {
  const tasks = (quiet: string[], unreached: string[] = []) => ({ remind: true, nextReminder: null, toldAt: null, tellsAt: null, news: false, missing: [], unreached, quiet });
  const asked = (household: string, name: string) => ({ memberId: `m-${name}`, household, name, declined: false });

  it('those who have not answered, else those who have it, never my own household', () => {
    const k = kit(five, [], { household: 'a', me: 'm-Emma' });
    const ids = (b: KitBringItem) => concerned(k, b).map((h) => h.id);
    assert.deepEqual(ids(thing('Is', has('b'))), ['b']);
    assert.deepEqual(ids(thing('Brus', { amount: 4, ...has('c'), asked: [asked('b', 'Kari')] })), ['b']);
    assert.deepEqual(concerned(k, thing('Brus', { amount: 4, ...has('c'), asked: [asked('b', 'Kari')] }), true).map((h) => h.id), ['b', 'c'], 'a change is for both');
    assert.deepEqual(ids(thing('Kake', has('a'))), []);
    assert.deepEqual(ids(thing('Kake', { asked: [{ ...asked('b', 'Kari'), declined: true }] })), []);
  });

  it('says who of them does not get notifications', () => {
    const k = kit(five, [], { household: 'a', tasks: tasks(['m-Ola', 'm-Per', 'm-Erik'], ['c']) });
    assert.deepEqual(five.map((h) => reachText(k, h)), [null, 'Bare Kari får varsel', 'Får ikke varsler. Si fra selv.', null, null]);
    assert.equal(reachText(k, { ...five[4], adults: 2 }), 'Bare Siv får varsel', 'an adult without an invitation of their own');
  });

  it('names a household as one, told apart by the comma', () => {
    assert.equal(askedText(thing('Is', { asked: [asked('b', 'Kari og Ola')] })), 'Kari og Ola');
    assert.equal(askedText(thing('Is', { asked: [asked('b', 'Kari og Ola'), asked('c', 'Per')] })), 'Kari og Ola, Per');
    assert.equal(askedText(thing('Is', { asked: [asked('d', 'Lise'), asked('c', 'Per')] })), 'Lise og Per');
  });
});

describe('who lacks what', () => {
  it('is one line per household, the unanswered invitations last', () => {
    const missing = (memberId: string, household: string, needs: TaskNeed[]) => ({ memberId, household, needs });
    const k = kit(five, [], {
      tasks: { remind: true, nextReminder: null, toldAt: null, tellsAt: null, news: false, unreached: [], quiet: [], missing: [missing('m1', 'x', ['rsvp']), missing('m2', 'd', ['tasks', 'diet']), missing('m3', 'd', ['tasks', 'polls'])] },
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

describe('what the pages say', () => {
  it('puts a thing in the middle of a sentence, and quotes something to do', () => {
    assert.equal(inSentence('Kransekake'), 'kransekake');
    assert.equal(inSentence('BBQ-saus'), 'BBQ-saus');
    assert.equal(thingText(thing('Kransekake')), 'kransekake');
    assert.equal(thingText(thing('Hente is', { category: 'task' })), '«Hente is»');
  });

  it('says who has it: us first, how many each when it is counted, and a pair told apart', () => {
    const who = (household: string, name: string, count = 1) => ({ household, memberId: `m-${name}`, name, count });
    const k = kit(five, [], { me: 'm-Per', household: 'c' });
    assert.equal(whoText(k, thing('Is', { taken: 1, who: [who('e', 'Siv')] })), 'Siv');
    assert.equal(whoText(k, thing('Brus', { amount: 6, unit: 'flasker', taken: 6, who: [who('e', 'Siv', 2), who('c', 'Per', 4)] })), 'Du 4 og Siv 2');
    assert.equal(whoText(k, thing('Raketter', { open: true, who: [who('d', 'Lise'), who('e', 'Siv')] })), 'Lise og Jon, Siv');
    // Both in the same household have put their name on it.
    assert.equal(whoText(k, thing('Brus', { amount: 4, taken: 3, who: [who('d', 'Lise', 1), who('d', 'Jon', 2)] })), 'Lise og Jon 3');
  });

  it('says what of it is ours, with whom, and what is left of it', () => {
    const who = (household: string, name: string, count = 1) => ({ household, memberId: `m-${name}`, name, count });
    const ask = (household: string, name: string, declined = false) => ({ memberId: `m-${name}`, household, name, declined });
    const k = kit(five, [], { me: 'm-Per', household: 'c' });
    const mine = (label: string, over: Partial<KitBringItem>) => thing(label, { ours: true, ourCount: 1, taken: 1, who: [who('c', 'Per')], ...over });
    const says = (b: KitBringItem) => [ourAmount(b), ...ourLines(k, b)];

    assert.deepEqual(says(mine('Kake', {})), [null]);
    assert.deepEqual(says(mine('Kake', { note: 'Uten nøtter', dish: 'Dessert' })), [null, 'Uten nøtter']);
    assert.deepEqual(says(mine('Rømme', { dish: 'Taco' })), [null, 'Til taco']);
    assert.deepEqual(says(mine('Raketter', { open: true, taken: 2, who: [who('c', 'Per'), who('d', 'Lise')] })), [null, 'Sammen med Lise og Jon']);
    assert.deepEqual(says(mine('Drikke', { open: true, asked: [ask('b', 'Kari og Ola'), ask('e', 'Siv', true)] })), [null, 'Venter på svar fra Kari og Ola']);
    const brus = { amount: 6, unit: 'flasker' };
    assert.deepEqual(says(mine('Brus', { ...brus, ourCount: 6, taken: 6, who: [who('c', 'Per', 6)] })), ['6 flasker']);
    assert.deepEqual(says(mine('Brus', { ...brus, ourCount: 2, taken: 5, who: [who('c', 'Per', 2), who('e', 'Siv', 3)] })), ['2 av 6 flasker', 'Sammen med Siv · Én til er ledig']);
    assert.deepEqual(says(mine('Brus', { ...brus, asked: [ask('e', 'Siv')] })), ['1 av 6 flasker', 'Venter på svar fra Siv']);
    // Asked about the rest of it ourselves: that question stands above, with its own buttons.
    assert.deepEqual(says(mine('Brus', { ...brus, asked: [ask('c', 'Per')] })), ['1 av 6 flasker']);
  });

  it('gathers those who lack the same in one line, and counts the rest', () => {
    const missing = (household: string, name: string, needs: TaskNeed[]) => ({ household, memberId: `m-${name}`, needs });
    const people = ['Emma', 'Kari', 'Per', 'Lise', 'Siv'].map((name) => ({ memberId: `m-${name}`, name, household: name, attending: true }));
    const k = kit(five, [], {
      people: people as unknown as EventKit['people'],
      tasks: { remind: true, nextReminder: null, toldAt: null, tellsAt: null, news: false, unreached: [], quiet: [], missing: [missing('b', 'Kari', ['diet']), missing('c', 'Per', ['diet']), missing('d', 'Lise', ['tasks']), missing('e', 'Siv', ['tasks', 'diet'])] },
    });
    assert.deepEqual(missingLines(k), { lines: ['Kari og Per har ikke svart på allergier', 'Lise har ikke valgt noe', 'Siv har ikke valgt noe og svart på allergier'], rest: 0 });
    assert.deepEqual(missingLines(k, undefined, 1).rest, 2);
    assert.deepEqual(missingLines(k, ['tasks']), { lines: ['Lise og Siv har ikke valgt noe'], rest: 0 });
  });

  it('knows who is coming', () => {
    const away = home('f', ['Tor']);
    away.members[0].attending = false;
    const k = kit([...five, away], [], { me: 'm-Tor', party: { households: [...five, away], people: [{ memberId: 'm-Tor', name: 'Tor', attending: false }] as unknown as NonNullable<EventKit['party']>['people'] } });
    assert.equal(comingHouseholds(k).length, 5);
    assert.equal(amComing(k), false);
    assert.equal(amComing({ ...k, party: { ...k.party!, people: [{ ...k.party!.people[0], attending: true }] } }), true);
    assert.equal(amComing({ ...k, me: null }), false);
  });

  it('says when the app reminds them', () => {
    const now = new Date(2026, 11, 29, 14, 0);
    assert.equal(whenText(new Date(2026, 11, 29, 18, 0).toISOString(), now), 'i dag kl. 18');
    assert.equal(whenText(new Date(2026, 11, 30, 10, 15).toISOString(), now), 'i morgen kl. 10:15');
    assert.equal(whenText(new Date(2027, 0, 2, 10, 0).toISOString(), now), 'på lørdag kl. 10');
    assert.match(whenText(new Date(2027, 0, 12, 10, 0).toISOString(), now), /^12\. jan\S* kl\. 10$/);
  });
});
