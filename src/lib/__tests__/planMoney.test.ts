// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventExpenses, EventPayment, EventPayments } from '../../data/types.ts';
import { debtList, expenseAnswers, expenseQuestion, planMoney } from '../planMoney.ts';

const expenses = (over: Partial<EventExpenses> = {}): EventExpenses => ({ me: 'kari', organizer: false, splitBy: 'person', members: [], expenses: [], settled: [], ask: null, ...over });
const payments = (over: Partial<EventPayments> = {}): EventPayments => ({ me: 'kari', organizer: false, collectedAt: null, stale: false, priceToOrganizer: false, myPhone: null, payments: [], plan: null, ...over });
const owes = (from: string, to: string, over: Partial<EventPayment> = {}): EventPayment => ({ id: `${from}-${to}`, from, fromName: from, to, toName: to, amountOre: 45000, breakdown: {} as EventPayment['breakdown'], paidAt: null, confirmedAt: null, toPhone: null, ...over });
const bought = { id: 'x', paidBy: 'per', label: 'Pizza', amountOre: 30000, currency: null, mine: false } as unknown as EventExpenses['expenses'][number];
// The app writes a space that doesn't break before «kr».
const plain = (s: string | undefined) => s?.replace(/\s/g, ' ');

describe('who pays whom is shown once', () => {
  const members = [{ id: 'kari', name: 'Kari', shares: true, weight: 1 }, { id: 'per', name: 'Per', shares: true, weight: 1 }];
  const list = expenses({ organizer: true, members, expenses: [bought] });
  const asked = (amountOre: number) => payments({ organizer: true, plan: [{ from: 'kari', fromName: 'Kari', to: 'per', toName: 'Per', amountOre }] });
  it('under Utlegg when «Krev inn» would ask for the same', () => {
    assert.equal(debtList(list, asked(15000)), 'expenses');
    assert.equal(debtList(list, asked(15100)), 'expenses', 'a krone apart is rounding');
  });
  it('under Betaling when a price or tickets are in it too', () => {
    assert.equal(debtList(list, asked(25000)), 'payments');
    assert.equal(debtList(list, payments({ organizer: true, plan: [] })), 'payments');
  });
  it('what is marked as paid under Utlegg is no longer asked for', () => {
    assert.equal(debtList({ ...list, settled: [{ from: 'kari', to: 'per', amountOre: 15000 }] }, payments({ organizer: true, plan: [] })), 'expenses');
  });
  it('says nothing to a guest, without expenses, or when the money is collected', () => {
    assert.equal(debtList(list, payments()), null);
    assert.equal(debtList(expenses({ organizer: true, members }), asked(15000)), null);
    assert.equal(debtList(list, { ...asked(15000), collectedAt: '2026-12-01' }), null);
    assert.equal(debtList(undefined, undefined), null);
  });
});

describe('«Be alle legge inn utlegg»', () => {
  const ask = { by: 'Emma', mine: true, us: false, people: 0, missing: [], again: false, until: null };
  const own = { ...bought, id: 'y', paidBy: 'kari', mine: true };
  const members = ['kari', 'per', 'ola', 'nina', 'liv', 'jon', 'eva'].map((id) => ({ id, name: id, shares: true, weight: 1 }));

  it('is asked on the plan before anybody has laid out, and before what I owe', () => {
    assert.deepEqual(planMoney(expenses({ ask }), undefined), { any: true, note: { text: 'Har du lagt ut for noe?', button: 'Svar' } });
    assert.equal(planMoney(expenses({ ask }), payments({ payments: [owes('kari', 'Emma')] })).note?.button, 'Svar');
    assert.deepEqual(planMoney(expenses({ ask: { ...ask, mine: false } }), undefined), { any: false, note: null }, 'answered');
  });
  it('asks whether that was all when I have added something before, and for both when I answer for both', () => {
    assert.deepEqual([expenseQuestion(expenses({ ask }))?.none, expenseQuestion(expenses({ ask, expenses: [bought] }))?.none], ['Ingen utlegg', 'Ingen utlegg']);
    const q = expenseQuestion(expenses({ ask: { ...ask, us: true }, expenses: [own] }));
    assert.deepEqual([q?.title, q?.none], ['Har dere flere utlegg?', 'Nei, det er alt']);
    assert.equal(expenseQuestion(expenses({ ask: { ...ask, us: true } }))?.thanks, 'Takk! Ingen utlegg fra dere.');
    assert.equal(expenseQuestion(expenses()), null);
  });
  it('shows the organizer who is missing', () => {
    const seen = (missing: string[], until: string | null = null) => expenseAnswers(expenses({ organizer: true, members, ask: { ...ask, mine: false, people: 7, missing, until } }));
    assert.deepEqual(seen(['per', 'ola'], '2027-01-03'), { title: '5 av 7 har svart om utlegg', missing: 'per og ola', left: 2, until: '3. januar' });
    assert.equal(seen(['kari', 'per', 'ola', 'nina', 'liv', 'jon'])?.missing, 'kari, per, ola, nina og 2 til');
    assert.deepEqual(seen([]), { title: 'Alle har svart om utlegg', missing: null, left: 0, until: null });
    assert.equal(expenseAnswers(expenses({ ask })), null, 'not for a guest');
    assert.equal(planMoney(expenses({ organizer: true, ask: { ...ask, mine: false, people: 2, missing: ['per'] } }), undefined).any, true);
  });
});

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
