import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { claimPath, dayText, hasMoney, kr, moneyLine, overview, spending, spendingYears, waitsForMe, type MyMoney, type OpenMoney, type PlanCost } from '../myMoney.ts';

let n = 0;
const row = (name: string, amount: number, more: Partial<OpenMoney> = {}): OpenMoney => ({
  id: `r${++n}`,
  kind: 'payment',
  eventId: 'e1',
  title: 'Hyttetur',
  date: '2026-12-20',
  toMe: false,
  person: { id: name, name, avatarUrl: null },
  amountOre: amount * 100,
  askedAt: '2026-12-21T09:00:00Z',
  paidAt: null,
  canCollect: false,
  ...more,
});
const cost = (date: string, mine: number, more: Partial<PlanCost> = {}): PlanCost => ({ eventId: `c${++n}`, title: `Plan ${date}`, date, category: 'dinner', mineOre: mine * 100, outOre: 0, backOre: 0, ...more });
const money = (open: OpenMoney[], costs: PlanCost[] = []): MyMoney => ({ open, costs, payMinutes: null });
/** The amounts never break over two lines, so their spaces are of the other kind. */
const plain = (s: string) => s.replace(/\u00a0/g, ' ');

describe('where a claim is settled', () => {
  it('on the plan, and a festival on the page for paying or for who has signed up', () => {
    const at = (id: string, toMe: boolean) => claimPath({ id, eventId: 'e1', toMe });
    assert.equal(at('ticket-1', true), '/event/e1?fane=penger');
    assert.equal(at('order-1', false), '/event/e1/pamelding');
    assert.equal(at('order-1', true), '/event/e1/pameldte');
    // To send back is the organizer's, to get back is the other one's.
    assert.equal(at('back-1', false), '/event/e1/pameldte');
    assert.equal(at('back-1', true), '/event/e1/pamelding');
  });
});

describe('what I owe and am owed', () => {
  it('puts the same person in several plans together, the most first, and never evens the two directions out', () => {
    const o = overview([row('Kari', 100), row('Ola', 250), row('Kari', 200, { eventId: 'e2' }), row('Kari', 80, { toMe: true })]);
    assert.equal(o.owe.totalOre, 55000);
    assert.deepEqual(o.owe.people.map((p) => [p.person.name, p.amountOre, p.rows.length]), [['Kari', 30000, 2], ['Ola', 25000, 1]]);
    assert.deepEqual([o.owed.totalOre, o.owed.people.length], [8000, 1]);
  });

  it('two people with the same name are two people', () => {
    const o = overview([row('Kari', 100), row('Kari', 50, { person: { id: 'another', name: 'Kari', avatarUrl: null } })]);
    assert.equal(o.owe.people.length, 2);
  });

  it('said to be paid is no longer owed: it waits for a yes', () => {
    const paidAt = '2026-12-22T09:00:00Z';
    const o = overview([row('Kari', 100, { paidAt }), row('Ola', 70, { paidAt, toMe: true, kind: 'ticket' })]);
    assert.deepEqual([o.owe.totalOre, o.owed.totalOre, o.waiting.length, o.toConfirm.length], [0, 0, 1, 1]);
  });

  it('what isn’t asked for yet stands by itself', () => {
    const plan = { kind: 'plan' as const, askedAt: null };
    const o = overview([row('Kari', 100), row('Ola', 300, { ...plan, eventId: 'e2' }), row('Per', 40, { ...plan, toMe: true, canCollect: true }), row('Siv', 60, { ...plan, toMe: true, canCollect: true })]);
    assert.equal(o.owe.totalOre, 10000);
    assert.deepEqual(o.planned.map((p) => [p.eventId, p.oweOre, p.owedOre, p.rows.length, p.canCollect]), [['e2', 30000, 0, 1, false], ['e1', 0, 10000, 2, true]]);
  });
});

describe('the line on Meg', () => {
  it('says both ways, else what there is to do, else that all is settled', () => {
    const paidAt = '2026-12-22T09:00:00Z';
    assert.equal(plain(moneyLine(money([row('Kari', 350), row('Ola', 1200, { toMe: true })]))), 'Skylder 350 kr · Til gode 1 200 kr');
    assert.equal(plain(moneyLine(money([row('Kari', 350)]))), 'Du skylder 350 kr');
    assert.equal(plain(moneyLine(money([row('Ola', 1200, { toMe: true })]))), 'Du har til gode 1 200 kr');
    assert.equal(moneyLine(money([row('Kari Moe', 50, { toMe: true, paidAt })])), 'Bekreft at Kari har betalt deg');
    assert.equal(moneyLine(money([row('Kari', 50, { toMe: true, paidAt }), row('Ola', 50, { toMe: true, paidAt })])), '2 betalinger å bekrefte');
    assert.equal(moneyLine(money([row('Kari', 50, { kind: 'plan' })])), 'Ingenting å betale nå');
    assert.equal(moneyLine(money([], [cost('2026-12-01', 100)])), 'Alt er gjort opp');
    assert.equal(moneyLine(money([], [cost('2026-12-01', 0)])), 'Hvem som skylder hva, og hva planene koster');
  });

  it('the dot on Meg: you owe someone, or are asked whether the money has come', () => {
    const waits = (...open: OpenMoney[]) => waitsForMe(money(open));
    const paidAt = '2026-12-20T10:00:00Z';
    assert.equal(waits(row('Kari', 350)), true);
    assert.equal(waits(row('Ola', 50, { toMe: true, paidAt })), true);
    assert.equal(waits(row('Ola', 50, { toMe: true })), false, 'they owe me');
    assert.equal(waits(row('Kari', 50, { paidAt })), false, 'paid, and waiting for them');
    assert.equal(waits(row('Kari', 50, { kind: 'plan' })), false, 'not asked for yet');
    assert.equal(waits(), false);
  });

  it('something to show: a claim, or a plan that cost something', () => {
    assert.equal(hasMoney(money([])), false);
    assert.equal(hasMoney(money([], [cost('2026-12-01', 0)])), false);
    assert.equal(hasMoney(money([], [cost('2026-12-01', 100)])), true);
    assert.equal(hasMoney(money([row('Kari', 50, { kind: 'plan' })])), true);
  });
});

describe('what the plans have cost', () => {
  const costs = [
    cost('2026-12-20', 400, { title: 'Julebord', category: 'dinner', outOre: 160000, backOre: 80000 }),
    cost('2026-12-05', 100, { category: 'games' }),
    cost('2026-10-10', 700, { title: 'Hytta', category: 'travel' }),
    cost('2026-11-02', 0, { outOre: 30000 }),
    cost('2026-12-31', 500, { title: 'Nyttår' }),
    cost('2025-06-01', 50),
  ];

  it('counts my own share of what has been, by month', () => {
    const s = spending(costs, 2026, '2026-12-27');
    assert.equal(s.totalOre, 120000, 'without what is still ahead');
    assert.deepEqual(s.months.filter((m) => m.ore).map((m) => [m.month, m.ore, m.plans]), [[10, 70000, 1], [12, 50000, 2]]);
    assert.equal(s.months.length, 12);
    assert.equal(s.averageOre, 40000, 'a plan that cost me nothing doesn’t pull it down');
    assert.equal(s.dearest?.title, 'Hytta');
    assert.deepEqual(s.plans.map((p) => p.date), ['2026-12-20', '2026-12-05', '2026-10-10']);
  });

  it('what I laid out is for itself, also where my own share was nothing', () => {
    const s = spending(costs, 2026, '2026-12-27');
    assert.deepEqual([s.outOre, s.backOre], [190000, 80000]);
  });

  it('the day itself counts, and only years with something in them are offered', () => {
    assert.equal(spending(costs, 2026, '2026-12-31').totalOre, 170000);
    assert.deepEqual(spendingYears(costs, '2026-12-27'), [2026, 2025]);
    assert.deepEqual(spendingYears([cost('2026-01-01', 0)], '2026-12-27'), []);
    assert.deepEqual([spending([], 2026, '2026-12-27').averageOre, spending([], 2026, '2026-12-27').dearest], [0, null]);
  });

  it('says the year only when it is another one', () => {
    assert.deepEqual([dayText('2026-11-08', '2026-12-27'), dayText('2026-11-08', '2027-01-02'), dayText('2027-01-05', '2026-12-27'), dayText(null, '2026-12-27')].map(plain), ['8. nov', '8. nov 2026', '5. jan 2027', 'Dato ikke bestemt']);
  });

  it('shows whole kroner', () => {
    assert.equal(plain(kr(133333)), '1 333 kr');
  });
});
