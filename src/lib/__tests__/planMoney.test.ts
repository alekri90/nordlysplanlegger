// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventExpenses, EventPayment, EventPayments } from '../../data/types.ts';
import { planMoney } from '../planMoney.ts';

const expenses = (over: Partial<EventExpenses> = {}): EventExpenses => ({ me: 'kari', organizer: false, splitBy: 'person', members: [], expenses: [], settled: [], ...over });
const payments = (over: Partial<EventPayments> = {}): EventPayments => ({ me: 'kari', organizer: false, collectedAt: null, stale: false, priceToOrganizer: false, myPhone: null, payments: [], plan: null, ...over });
const owes = (from: string, to: string, over: Partial<EventPayment> = {}): EventPayment => ({ id: `${from}-${to}`, from, fromName: from, to, toName: to, amountOre: 45000, breakdown: {} as EventPayment['breakdown'], paidAt: null, confirmedAt: null, toPhone: null, ...over });
const bought = { id: 'x', paidBy: 'per', label: 'Pizza', amountOre: 30000, currency: null, mine: false } as unknown as EventExpenses['expenses'][number];
// The app writes a space that doesn't break before «kr».
const plain = (s: string | undefined) => s?.replace(/\s/g, ' ');

describe('«Penger» on a plan', () => {
  it('is not there before there is something to show', () => {
    assert.deepEqual(planMoney(undefined, undefined), { any: false, note: null });
    assert.deepEqual(planMoney(expenses(), payments()), { any: false, note: null });
  });

  it('comes with the first thing somebody laid out for', () => {
    assert.equal(planMoney(expenses({ expenses: [bought] }), undefined).any, true);
    assert.equal(planMoney(expenses({ me: null, expenses: [bought] }), undefined).any, false, 'not for somebody who is not on the plan');
  });

  it('comes for the organizer when there is something to collect, also again after a change', () => {
    const plan = [{ from: 'per', fromName: 'Per', to: 'kari', toName: 'Kari', amountOre: 20000 }];
    assert.equal(planMoney(expenses(), payments({ organizer: true, plan })).any, true);
    assert.equal(planMoney(expenses(), payments({ organizer: true, plan: [], collectedAt: '2026-12-01', stale: true })).any, true);
    assert.equal(planMoney(expenses(), payments({ organizer: true, plan: [] })).any, false);
    assert.equal(planMoney(expenses(), payments({ plan })).any, false, 'a guest collects nothing');
  });

  it('says on the plan what I owe, until I have paid', () => {
    assert.equal(plain(planMoney(null, payments({ payments: [owes('kari', 'Emma')] })).note?.text), 'Du skylder Emma 450 kr');
    assert.equal(plain(planMoney(null, payments({ payments: [owes('kari', 'Emma'), owes('kari', 'Per')] })).note?.text), 'Du skylder 2 personer 900 kr');
    const paid = planMoney(null, payments({ payments: [owes('kari', 'Emma', { paidAt: '2026-12-01' })] }));
    assert.deepEqual([paid.any, paid.note], [true, null]);
  });

  it('asks me to confirm what others say they have paid, and nothing about those who have not', () => {
    assert.equal(planMoney(null, payments({ payments: [owes('per', 'kari')] })).note, null);
    const one = planMoney(null, payments({ payments: [owes('per', 'kari', { paidAt: '2026-12-01' })] })).note;
    assert.deepEqual([plain(one?.text), one?.button], ['per har betalt deg 450 kr', 'Bekreft']);
    assert.equal(planMoney(null, payments({ payments: [owes('per', 'kari', { paidAt: '2026-12-01', confirmedAt: '2026-12-02' })] })).note, null);
  });

  it('puts what I owe before what I should confirm', () => {
    assert.equal(planMoney(null, payments({ payments: [owes('per', 'kari', { paidAt: '2026-12-01' }), owes('kari', 'Emma')] })).note?.button, 'Se');
  });
});
