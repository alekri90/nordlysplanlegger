import assert from 'node:assert/strict';
import { test } from 'node:test';

import { breakdownText, expenseWeights, paymentPlan, priceToOrganizer } from '../payments.ts';
import { settleExpenses } from '../planning.ts';
import { formatKr } from '../price.ts';

const m = (id: string, name: string, extra: Partial<{ attending: boolean; hasPlace: boolean; paysShare: boolean }> = {}) => ({ id, name, attending: true, hasPlace: true, paysShare: true, ...extra });

test('price and expenses net to one sum per person (same as the server)', () => {
  const plan = paymentPlan({
    ownerId: 'h',
    members: [m('h', 'Alexander'), m('n', 'Naboen'), m('mo', 'Mona')],
    expenses: [{ paidBy: 'h', amountOre: 60000 }],
    price: { mode: 'split', amountOre: 30000 },
  });
  assert.deepEqual(plan.map((p) => [p.fromName, p.toName, p.amountOre]).sort(), [['Mona', 'Alexander', 30000], ['Naboen', 'Alexander', 30000]]);
  assert.deepEqual(plan[0].breakdown, { priceOre: 10000, expensesOre: 20000 });
});

test('someone who laid out more than their share is owed, not the organizer', () => {
  const plan = paymentPlan({
    ownerId: 'h',
    members: [m('h', 'Alexander'), m('mo', 'Mona'), m('n', 'Naboen')],
    expenses: [{ paidBy: 'mo', amountOre: 90000 }],
    price: { mode: 'per_person', amountOre: 10000, paidTo: 'organizer' },
  });
  // Mona: +90000 - 30000 - 10000 = +50000; Alexander: -30000 + 20000 = -10000; Naboen: -40000.
  assert.deepEqual(plan.map((p) => [p.fromName, p.toName, p.amountOre]), [['Naboen', 'Mona', 40000], ['Alexander', 'Mona', 10000]]);
});

test('a price per person is paid at the venue unless the organizer says otherwise', () => {
  assert.equal(priceToOrganizer({ mode: 'per_person', amountOre: 15000 }), false);
  assert.equal(priceToOrganizer({ mode: 'split', amountOre: 15000 }), true);
  assert.equal(priceToOrganizer({ mode: 'split', amountOre: 15000, paidTo: 'venue' }), false);
  assert.deepEqual(paymentPlan({ ownerId: 'h', members: [m('h', 'A'), m('b', 'B')], expenses: [], price: { mode: 'per_person', amountOre: 15000 } }), []);
});

test('payments already made count as done, and those without a share pay nothing', () => {
  const members = [m('h', 'A'), m('b', 'B'), m('c', 'C', { paysShare: false })];
  const plan = paymentPlan({ ownerId: 'h', members, expenses: [], price: { mode: 'split', amountOre: 20000 }, paid: [{ from: 'b', to: 'h', amountOre: 10000 }] });
  assert.deepEqual(plan, []);
});

test('tickets are owed to the owner', () => {
  const plan = paymentPlan({ ownerId: 'h', members: [m('h', 'A'), m('b', 'B')], expenses: [], price: null, tickets: [{ memberId: 'b', amountOre: 70000, count: 5 }] });
  assert.equal(plan[0].amountOre, 70000);
  assert.equal(breakdownText(plan[0].breakdown, formatKr), '700 kr for billettene');
});

test('night: a share for every head and night they are there, children too', () => {
  const w = expenseWeights(
    [
      { id: 'a', sharing: true, household: 'h1', extraAdults: 1, children: 2, nights: 7 },
      { id: 'b', sharing: true, household: 'h1', nights: 5 },
      { id: 'c', sharing: true, household: null, nights: 3 },
    ],
    'night',
  );
  // The first of the household carries the adult and the two children without an invitation of their own: 7 x (1 + 1 + 2).
  assert.equal(w.get('a'), 28);
  assert.equal(w.get('b'), 5);
  assert.equal(w.get('c'), 3);
});

test('night: at least one night, and those not sharing carry nothing', () => {
  const w = expenseWeights([{ id: 'a', sharing: true }, { id: 'b', sharing: true, nights: 0 }, { id: 'c', sharing: false, nights: 4, children: 2 }], 'night');
  assert.deepEqual([...w], [['a', 1], ['b', 1], ['c', 0]]);
});

test('night: the extra adults and children go to the first one in the household who is sharing', () => {
  const w = expenseWeights(
    [
      { id: 'x', sharing: false, household: 'h', nights: 4 },
      { id: 'y', sharing: true, household: 'h', nights: 2, extraAdults: 1 },
    ],
    'night',
  );
  assert.equal(w.get('x'), 0);
  assert.equal(w.get('y'), 4);
});

// Two couples (a1 + a2, b1 + b2) and c, d and e on their own: five families.
const families = [
  { id: 'a1', sharing: true, household: 'a' },
  { id: 'a2', sharing: true, household: 'a' },
  { id: 'b1', sharing: true, household: 'b' },
  { id: 'b2', sharing: true, household: 'b' },
  { id: 'c', sharing: true },
  { id: 'd', sharing: true },
  { id: 'e', sharing: true },
];
type Paid = { paidBy: string; amountOre: number }[];
/** Who pays whom, from «Utlegg» and from «Krev inn». */
const familyPlans = (members: typeof families, expenses: Paid, paid: { from: string; to: string; amountOre: number }[] = []) => {
  const w = expenseWeights(members, 'family', expenses);
  const summary = settleExpenses({ members: members.map((x) => ({ id: x.id, name: x.id, shares: x.sharing, weight: w.get(x.id)! })), expenses, settled: [] });
  const collected = paymentPlan({
    ownerId: null,
    members: members.map((x) => ({ id: x.id, name: x.id, attending: x.sharing, hasPlace: x.sharing, paysShare: true, weight: w.get(x.id)! })),
    expenses,
    price: null,
    paid,
  });
  const text = (l: { from: string; to: string; amountOre: number }[]) => l.map((t) => `${t.from}→${t.to} ${t.amountOre / 100}`);
  return { w, summary, shown: text(summary.transfers), collected: text(collected) };
};

test('per family: when the other one of a couple has paid, the couple do not owe each other', () => {
  const p = familyPlans(families, [{ paidBy: 'a2', amountOre: 100000 }]);
  assert.deepEqual([p.w.get('a1'), p.w.get('a2')], [0, 1]);
  assert.deepEqual(p.shown, ['b1→a2 200', 'c→a2 200', 'd→a2 200', 'e→a2 200']);
  assert.deepEqual(p.collected, p.shown);
});

test('per family: both have paid, but less than their share: only the rest is owed, by the first', () => {
  const p = familyPlans(families, [{ paidBy: 'a1', amountOre: 50000 }, { paidBy: 'a2', amountOre: 40000 }, { paidBy: 'b1', amountOre: 410000 }]);
  assert.deepEqual(p.shown, ['c→b1 1000', 'd→b1 1000', 'e→b1 1000', 'a1→b1 100']);
  assert.deepEqual(p.collected, p.shown);
  assert.deepEqual([p.summary.sharers, p.summary.perPersonOre], [5, 100000], 'whole families, though a share is split');
});

test('per family: both have paid more than their share: each gets back according to what they paid', () => {
  const p = familyPlans(families, [{ paidBy: 'a1', amountOre: 75000 }, { paidBy: 'a2', amountOre: 225000 }]);
  const back = Object.fromEntries(p.summary.balances.map((b) => [b.id, Math.round(b.balanceOre / 100)]));
  assert.deepEqual([back.a1, back.a2], [600, 1800], '3 000 kr laid out, 600 kr is their share');
  assert.ok(p.shown.every((t) => !/^a/.test(t)), p.shown.join(', '));
});

test('per family: one has paid what was collected, then the other lays out for something', () => {
  for (const late of [10000, 40000, 500000]) {
    const p = familyPlans(families, [{ paidBy: 'c', amountOre: 100000 }, { paidBy: 'a2', amountOre: late }], [{ from: 'a1', to: 'c', amountOre: 20000 }]);
    assert.ok(p.collected.every((t) => !/^a\d→a\d/.test(t)), `${late}: ${p.collected.join(', ')}`);
  }
});

test('per family: somebody who paid and is not coming after all is still in the family; nobody left to share gets it all back', () => {
  const one = families.map((x) => (x.id === 'a2' ? { ...x, sharing: false } : x));
  assert.deepEqual(familyPlans(one, [{ paidBy: 'a2', amountOre: 100000 }]).shown, ['b1→a2 200', 'c→a2 200', 'd→a2 200', 'e→a2 200']);
  const none = families.map((x) => (x.household === 'a' ? { ...x, sharing: false } : x));
  const p = familyPlans(none, [{ paidBy: 'a2', amountOre: 100000 }]);
  assert.deepEqual([p.summary.sharers, p.shown], [4, ['b1→a2 250', 'c→a2 250', 'd→a2 250', 'e→a2 250']]);
});

test('per family, whatever has been paid: no debt inside a family, every family pays one share, and the two calculations agree', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 2000; round++) {
    const members = Array.from({ length: 2 + rnd(11) }, (_, i) => ({ id: `m${i}`, sharing: rnd(6) > 0, household: rnd(3) ? `h${rnd(4)}` : undefined })) as typeof families;
    const expenses: Paid = Array.from({ length: 1 + rnd(6) }, () => ({ paidBy: `m${rnd(members.length)}`, amountOre: 1 + rnd(rnd(2) ? 900000 : 9000) }));
    const home = (id: string) => members.find((x) => x.id === id)!.household ?? id;
    const homes = new Set(members.filter((x) => x.sharing).map((x) => home(x.id)));
    const p = familyPlans(members, expenses);
    const about = JSON.stringify({ members, expenses, shown: p.shown });
    assert.equal(p.summary.sharers, homes.size, about);
    assert.deepEqual(p.collected, p.shown, about);
    // Without anyone to share it, there is nothing to settle.
    if (!homes.size) continue;
    for (const t of p.summary.transfers) assert.notEqual(home(t.from), home(t.to), about);
    for (const h of new Set(members.map((x) => home(x.id)))) {
      const inHome = members.filter((x) => home(x.id) === h).map((x) => x.id);
      const paid = expenses.filter((x) => inHome.includes(x.paidBy)).reduce((s, x) => s + x.amountOre, 0);
      const balance = p.summary.balances.filter((b) => inHome.includes(b.id)).reduce((s, b) => s + b.balanceOre, 0);
      const share = homes.has(h) ? p.summary.totalOre / homes.size : 0;
      assert.ok(Math.abs(balance - (paid - share)) <= inHome.length, `${h}: ${balance} ${about}`);
    }
  }
});

test('seats at a festival table: everyone settles with the organizer, also when somebody is owed theirs back', () => {
  const members = [m('h', 'Alexander'), m('b', 'Bo'), m('c', 'Cato'), m('d', 'Dina')];
  const seat = (memberId: string) => ({ memberId, amountOre: 300000, count: 1 });
  // Bo paid, and was taken off the table. Cato and Dina still owe: the organizer, not Bo.
  const input = { ownerId: 'h', members, expenses: [], price: null, tickets: [seat('c'), seat('d')], paid: [{ from: 'b', to: 'h', amountOre: 300000 }] };
  assert.deepEqual(paymentPlan({ ...input, throughOwner: true }).map((p) => [p.fromName, p.toName, p.amountOre]), [['Alexander', 'Bo', 300000], ['Cato', 'Alexander', 300000], ['Dina', 'Alexander', 300000]]);
  assert.deepEqual(paymentPlan({ ...input, throughOwner: true })[1].breakdown, { ticketsOre: 300000, tickets: 1 });
});

test('seats at a festival table: half a krone from rounding is not a claim back', () => {
  // Cato owes 3 033,50, was asked for 3 034 and paid it.
  const plan = paymentPlan({
    ownerId: 'h',
    members: [m('h', 'Alexander'), m('c', 'Cato')],
    expenses: [{ paidBy: 'h', amountOre: 6700 }],
    price: null,
    tickets: [{ memberId: 'c', amountOre: 300000, count: 1 }],
    paid: [{ from: 'c', to: 'h', amountOre: 303400 }],
    throughOwner: true,
  });
  assert.deepEqual(plan, []);
});
