// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dishItems, notListed, withAmounts } from '../dishes.ts';
import { expenseWeights, paymentPlan } from '../payments.ts';
import { settleExpenses } from '../planning.ts';
import { drawTeams, extraNames, maxTeams, suggestedTeamCount, teamNames, type TeamPerson } from '../teams.ts';

/** The same «random» each run. */
const seeded = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

const people: TeamPerson[] = [
  { id: 'kari', name: 'Kari', household: 'h1' },
  { id: 'ola', name: 'Ola', household: 'h1' },
  { id: 'per', name: 'Per' },
  { id: 'lise', name: 'Lise', household: 'h2' },
  { id: 'erik', name: 'Erik', household: 'h2' },
  { id: 'nora', name: 'Nora' },
  { id: 'jonas', name: 'Jonas' },
  { name: 'Petter' },
  { name: 'Sara' },
  { id: 'ida', name: 'Ida' },
];

describe('quiz teams', () => {
  it('everyone on one team, the teams differ by at most one, couples apart', () => {
    for (let seed = 1; seed < 60; seed++) {
      for (const count of [2, 3, 4]) {
        const teams = drawTeams(people, count, { random: seeded(seed) });
        const names = teams.flatMap((t) => t.people.map((p) => p.name)).sort();
        assert.deepEqual(names, people.map((p) => p.name).sort());
        const sizes = teams.map((t) => t.people.length);
        assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${seed}/${count}: ${sizes}`);
        for (const [a, b] of [['Kari', 'Ola'], ['Lise', 'Erik']]) {
          assert.ok(!teams.some((t) => t.people.some((p) => p.name === a) && t.people.some((p) => p.name === b)), `${a} og ${b} på samme lag`);
        }
      }
    }
  });

  it('keeps couples together when the organizer wants that', () => {
    for (let seed = 1; seed < 30; seed++) {
      const teams = drawTeams(people, 3, { together: true, random: seeded(seed) });
      const kari = teams.find((t) => t.people.some((p) => p.name === 'Kari'))!;
      assert.ok(kari.people.some((p) => p.name === 'Ola'));
    }
  });

  it('names fit the evening, and the count is sensible', () => {
    assert.deepEqual(teamNames(3, 'new_year'), ['Rakettene', 'Boblene', 'Stjerneskuddene']);
    assert.deepEqual(teamNames(2, 'dinner'), ['Lag 1', 'Lag 2']);
    assert.equal(suggestedTeamCount(10), 3);
    assert.equal(suggestedTeamCount(3), 2);
    assert.equal(maxTeams(5), 2);
    assert.equal(drawTeams(people.slice(0, 2), 5).length, 2, 'never more teams than people');
    const petter = drawTeams(people, 2).flatMap((t) => t.people).find((p) => p.name === 'Petter');
    assert.deepEqual(petter, { name: 'Petter' }, 'a typed name has no member id');
  });

  it('reads typed names: commas and «og», no repeats of someone already there', () => {
    assert.deepEqual(extraNames('Petter, Sara og  Lise\nKari', ['kari']), ['Petter', 'Sara', 'Lise']);
    assert.deepEqual(extraNames('  '), []);
  });
});

describe('amounts by headcount', () => {
  const taco = [
    { label: 'Kjøttdeig', category: 'food' as const },
    { label: 'Tacokrydder', category: 'food' as const },
    { label: 'Tortillalefser', category: 'food' as const },
    { label: 'Avocado / guacamole', category: 'food' as const },
  ];
  it('10 adults and 12 children: packs of meat and tortillas, the spice stays one thing', () => {
    const out = withAmounts(taco, { adults: 10, children: 12 });
    assert.deepEqual(out.map((x) => [x.label, x.amount ?? 1, x.unit ?? null]), [
      ['Kjøttdeig', 7, 'pk à 400 g'],
      ['Tacokrydder', 1, null],
      ['Tortillalefser', 7, 'pk à 8'],
      ['Avocado / guacamole', 8, 'avocadoer'],
    ]);
  });
  it('says how much of each when several things are one to bring', () => {
    const out = withAmounts(dishItems('Taco'), { adults: 10, children: 11 });
    assert.deepEqual(out.map((x) => [x.label, x.amount ?? 1, x.note]), [
      ['Kjøttdeig og krydder', 1, '6 pk kjøttdeig, tacokrydder'],
      ['Lefser, skjell og chips', 1, '7 pk tortillalefser, 5 pk tacoskjell, 4 poser nachochips'],
      ['Grønnsaker', 1, '8 avocado, 4 bokser mais, salat, tomat, agurk, rødløk'],
      ['Rømme, ost og salsa', 1, '3 beger rømme, 3 pk revet ost, 3 glass salsa'],
    ]);
    assert.equal(withAmounts(dishItems('Taco'), { adults: 2, children: 0 })[0].note, 'Kjøttdeig, tacokrydder');
  });
  it('does not offer again what is on the list from before, one by one', () => {
    const taco = dishItems('Taco');
    assert.deepEqual(notListed(taco, []), taco);
    assert.deepEqual(notListed(taco, ['kjøttdeig og krydder', 'Rømme', 'Revet ost', 'Salsa']).map((x) => x.label), ['Lefser, skjell og chips', 'Grønnsaker']);
    assert.deepEqual(notListed(taco, ['Kjøttdeig']).map((x) => [x.label, x.parts]).slice(0, 2), [['Tacokrydder', undefined], ['Lefser, skjell og chips', ['Tortillalefser', 'Tacoskjell', 'Nachochips']]]);
  });
  it('no one counted yet: as it was', () => {
    assert.deepEqual(withAmounts(taco, { adults: 0, children: 0 }), taco);
  });
  it('a couple: what fits in one pack stays one thing', () => {
    assert.equal(withAmounts(taco, { adults: 2, children: 0 })[0].amount, undefined);
  });
});

describe('spleis per adult or family', () => {
  const members = [
    { id: 'emma', sharing: true },
    { id: 'kari', sharing: true, household: 'h1', extraAdults: 1 },
    { id: 'ola', sharing: true, household: 'h1', extraAdults: 1 },
    { id: 'per', sharing: true },
    { id: 'ida', sharing: false },
  ];
  it('weights as on the server', () => {
    assert.deepEqual([...expenseWeights(members, 'person')], [['emma', 1], ['kari', 1], ['ola', 1], ['per', 1], ['ida', 0]]);
    assert.deepEqual([...expenseWeights(members, 'adult')], [['emma', 1], ['kari', 2], ['ola', 1], ['per', 1], ['ida', 0]]);
    assert.deepEqual([...expenseWeights(members, 'family')], [['emma', 1], ['kari', 1], ['ola', 0], ['per', 1], ['ida', 0]]);
  });
  it('without weights everything is as before', () => {
    const base = { members: [{ id: 'a', name: 'A', shares: true }, { id: 'b', name: 'B', shares: true }, { id: 'c', name: 'C', shares: false }], expenses: [{ paidBy: 'a', amountOre: 60000 }], settled: [] };
    const s = settleExpenses(base);
    assert.deepEqual([s.perPersonOre, s.sharers, s.transfers.map((t) => [t.from, t.to, t.amountOre])], [30000, 2, [['b', 'a', 30000]]]);
  });
  it('per family: Kari carries the family, Ola nothing; the app and «Krev inn» agree', () => {
    const w = expenseWeights(members, 'family');
    const named = members.map((m) => ({ id: m.id, name: m.id, shares: m.sharing, weight: w.get(m.id)! }));
    const s = settleExpenses({ members: named, expenses: [{ paidBy: 'emma', amountOre: 120000 }], settled: [] });
    assert.deepEqual([s.perPersonOre, s.sharers], [40000, 3]);
    assert.deepEqual(s.transfers.map((t) => [t.from, t.amountOre]), [['kari', 40000], ['per', 40000]]);
    const plan = paymentPlan({
      ownerId: 'emma',
      members: members.map((m) => ({ id: m.id, name: m.id, attending: true, hasPlace: true, paysShare: m.sharing, weight: w.get(m.id)! })),
      expenses: [{ paidBy: 'emma', amountOre: 120000 }],
      price: null,
    });
    assert.deepEqual(plan.map((p) => [p.from, p.amountOre]), [['kari', 40000], ['per', 40000]]);
  });
});
