import assert from 'node:assert/strict';
import { test } from 'node:test';

import { breakdownText, expenseWeights, paymentPlan, priceToOrganizer } from '../payments.ts';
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
