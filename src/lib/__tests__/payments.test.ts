import assert from 'node:assert/strict';
import { test } from 'node:test';

import { breakdownText, paymentPlan, priceToOrganizer } from '../payments.ts';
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
