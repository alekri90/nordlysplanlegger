// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { eventDays, deadlineChoices, deadlineFor, deadlineText, formatRange, minimumNote, OPEN_TITLE, optionDetailsFor, optionLabel, parseTime, pollLeaders, pollSummary, settleExpenses } from '../planning.ts';
import { rankDateOptions } from '../ranking.ts';
import { quickIdeas } from '../tempting.ts';

describe('date options', () => {
  it('a weekend and a time read naturally', () => {
    assert.equal(formatRange('2027-01-15', '2027-01-17'), 'Fre 15.–søn 17. jan');
    assert.equal(formatRange('2027-01-29', '2027-01-31'), 'Fre 29.–søn 31. jan');
    assert.equal(formatRange('2027-01-29', '2027-02-01'), 'Fre 29. jan–man 1. feb');
    assert.equal(optionLabel({ date: '2026-12-26', startTime: '18:00:00' }), 'Lør 26. des · kl. 18:00');
    assert.equal(optionLabel({ date: '2027-01-15', endDate: '2027-01-17' }), 'Fre 15.–søn 17. jan');
    assert.equal(optionLabel({ date: '2027-01-15', endDate: '2027-01-15' }), 'Fre 15. jan');
  });
  it('reads a typed time', () => {
    assert.deepEqual(['18', '1830', '18.30', '9:05', '7', '24', 'kl', ''].map(parseTime), ['18:00', '18:30', '18:30', '09:05', '07:00', null, null, null]);
  });
  it('only options that differ from plain are saved', () => {
    assert.deepEqual(optionDetailsFor(['2027-01-16', '2027-01-15'], 1, { '2027-01-16': '12:00' }), [{ date: '2027-01-16', startTime: '12:00', endDate: null }]);
    assert.deepEqual(optionDetailsFor(['2027-01-15'], 3, {}), [{ date: '2027-01-15', startTime: null, endDate: '2027-01-17' }]);
  });
});

describe('svarfrist', () => {
  const now = new Date(2026, 11, 9, 10, 0); // wed 9 Dec 10:00
  it('in N days at 20:00, but at the latest noon the day before the first date', () => {
    assert.equal(new Date(deadlineFor(3, '2026-12-30', now)!).getTime(), new Date(2026, 11, 12, 20, 0).getTime());
    assert.equal(new Date(deadlineFor(7, '2026-12-13', now)!).getTime(), new Date(2026, 11, 12, 12, 0).getTime());
    assert.equal(deadlineFor(2, '2026-12-09', now), null);
  });
  it('only choices that leave time to answer', () => {
    assert.deepEqual(deadlineChoices('2026-12-30', now).map((c) => c.days), [2, 3, 7]);
    assert.deepEqual(deadlineChoices('2026-12-10', now).map((c) => c.days), []);
    assert.deepEqual(deadlineChoices('2026-12-13', now).map((c) => c.days), [2, 3]);
  });
  it('says when in words', () => {
    assert.equal(deadlineText(new Date(2026, 11, 10, 20, 0).toISOString(), now), 'Svarfrist i morgen kl. 20:00');
    assert.equal(deadlineText(new Date(2026, 11, 9, 20, 0).toISOString(), now), 'Svarfrist i dag kl. 20:00');
    assert.equal(deadlineText(new Date(2026, 11, 12, 20, 0).toISOString(), now), 'Svarfrist om 3 dager');
    assert.equal(deadlineText(new Date(2026, 11, 8, 20, 0).toISOString(), now), 'Svarfristen er ute');
  });
});

describe('«helst ikke» in the ranking', () => {
  it('breaks a tie between dates where everyone can', () => {
    const options = [{ id: 'a', date: '2027-01-01' }, { id: 'b', date: '2027-01-02' }];
    const members = [
      { id: 'o', role: 'organizer' as const, status: 'responded' as const, unavailableOptionIds: [], maybeOptionIds: [] },
      { id: 'g', role: 'guest' as const, status: 'responded' as const, unavailableOptionIds: [], maybeOptionIds: ['a'] },
    ];
    const scores = rankDateOptions(options, members);
    assert.deepEqual(scores.map((s) => [s.option.id, s.maybe]), [['b', 0], ['a', 1]]);
    assert.equal(scores[0].isBest, true);
  });
  it('a «kan ikke» still weighs more than any number of «helst ikke»', () => {
    const options = [{ id: 'a', date: '2027-01-01' }, { id: 'b', date: '2027-01-02' }];
    const members = [
      { id: 'g1', role: 'guest' as const, status: 'responded' as const, unavailableOptionIds: ['a'], maybeOptionIds: [] },
      { id: 'g2', role: 'guest' as const, status: 'responded' as const, unavailableOptionIds: [], maybeOptionIds: ['b'] },
      { id: 'g3', role: 'guest' as const, status: 'responded' as const, unavailableOptionIds: [], maybeOptionIds: ['b'] },
    ];
    assert.equal(rankDateOptions(options, members)[0].option.id, 'b');
  });
});

describe('polls', () => {
  const poll = (votes: number[], extra = {}) => ({ closed: false, winnerOptionId: null, options: votes.map((v, i) => ({ id: `o${i}`, label: ['Pizza', 'Taco', 'Sushi'][i], votes: v, mine: false, voters: [], addedByName: null })), ...extra });
  it('leader, tie and nothing yet', () => {
    assert.deepEqual(pollLeaders(poll([2, 1, 0])), ['o0']);
    assert.equal(pollSummary(poll([2, 1, 0])), 'Pizza leder');
    assert.equal(pollSummary(poll([2, 2, 2])), 'Pizza, Taco og Sushi står likt');
    assert.equal(pollSummary(poll([0, 0, 0])), 'Ingen har stemt ennå');
    assert.equal(pollSummary(poll([1, 3, 0], { closed: true, winnerOptionId: 'o0' })), 'Pizza vant');
  });
});

describe('expenses', () => {
  const kr = (n: number) => n * 100;
  const members = [
    { id: 'a', name: 'Ane', shares: true },
    { id: 'b', name: 'Bo', shares: true },
    { id: 'c', name: 'Cia', shares: true },
    { id: 's', name: 'Saunamester', shares: false },
  ];
  it('everyone who shares pays the same; the one who paid gets it back', () => {
    const s = settleExpenses({ members, expenses: [{ paidBy: 'a', amountOre: kr(600) }, { paidBy: 'b', amountOre: kr(300) }], settled: [] });
    assert.deepEqual([s.totalOre, s.perPersonOre, s.sharers], [kr(900), kr(300), 3]);
    assert.deepEqual(s.transfers.map((t) => [t.fromName, t.toName, t.amountOre]), [['Cia', 'Ane', kr(300)]]);
  });
  it('someone who does not share but paid gets everything back', () => {
    const s = settleExpenses({ members, expenses: [{ paidBy: 's', amountOre: kr(300) }], settled: [{ from: 'a', to: 's', amountOre: kr(100) }] });
    assert.deepEqual(s.transfers.map((t) => [t.fromName, t.toName, t.amountOre, t.settled]), [['Ane', 'Saunamester', kr(100), true], ['Bo', 'Saunamester', kr(100), false], ['Cia', 'Saunamester', kr(100), false]]);
  });
  it('rounds to whole kroner and skips crumbs', () => {
    const s = settleExpenses({ members: members.slice(0, 3), expenses: [{ paidBy: 'a', amountOre: kr(100) }], settled: [] });
    assert.deepEqual(s.transfers.map((t) => t.amountOre), [kr(33), kr(33)]);
    assert.equal(s.perPersonOre, kr(33), 'the share says what they owe');
  });
});

describe('minimum', () => {
  const members = (n: number) => Array.from({ length: n }, () => ({ status: 'attending' }));
  it('says how far there is to go, and when it is reached', () => {
    assert.equal(minimumNote({ members: members(3) }), null);
    assert.deepEqual(minimumNote({ minParticipants: 6, members: members(4) }), { text: 'Blir noe av når 6 er med (4 nå)', reached: false });
    assert.deepEqual(minimumNote({ minParticipants: 4, members: members(4) }), { text: 'Det blir noe av – 4 er med', reached: true });
  });
});

describe('days of an event', () => {
  it('one day, or every day of a weekend', () => {
    assert.deepEqual(eventDays({ selectedDate: '2027-01-15' }), ['2027-01-15']);
    assert.deepEqual(eventDays({ selectedDate: '2027-01-15', endDate: '2027-01-17' }), ['2027-01-15', '2027-01-16', '2027-01-17']);
    assert.deepEqual(eventDays({ selectedDate: null }), []);
  });
});

describe('«La gjengen velge»', () => {
  it('the name of an open plan is the same in the app and in the database', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/20270101000003_choose_together.sql', import.meta.url), 'utf8');
    assert.ok(sql.includes(`e.title = '${OPEN_TITLE}'`));
  });
  it('ideas for someone without one, and never the same twice', () => {
    const first = quickIdeas([]);
    assert.equal(first.length, 5);
    assert.ok(!quickIdeas([first[0].toUpperCase()]).includes(first[0]));
    assert.ok(!quickIdeas([], 50).includes('Ferie'));
  });
});
