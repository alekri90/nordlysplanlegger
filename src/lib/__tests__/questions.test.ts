// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { MyQuestions } from '../../data/types.ts';
import { cardsAfter, dueCards, linkCards, myCards, notificationPath, planKey, putOffOn, stepOf, waitingTitle, type Question } from '../questions.ts';

const keys = (cards: Question[]) => cards.map((c) => c.key);
const none = new Set<string>();
const mine: MyQuestions = {
  events: [
    { eventId: 'nyttar', needs: ['asked', 'party', 'diet'], polls: ['dessert', 'film'] },
    { eventId: 'padel', needs: ['rsvp'], polls: [] },
  ],
  groups: [{ groupId: 'gjengen', name: 'Gjengen', polls: ['neste'] }],
};

describe('what waits for my answer, one card at a time', () => {
  it('asks how many we are, the votes, allergies and last what we are asked to bring, one plan after the other, then the gangs', () => {
    assert.deepEqual(keys(myCards(mine)), ['party:nyttar', 'poll:dessert', 'poll:film', 'diet:nyttar', 'asked:nyttar', 'rsvp:padel', 'poll:neste']);
  });

  it('can be about one plan, or one gang', () => {
    assert.deepEqual(keys(myCards(mine, { eventId: 'padel' })), ['rsvp:padel']);
    assert.deepEqual(keys(myCards(mine, { groupId: 'gjengen' })), ['poll:neste']);
    assert.deepEqual(myCards(mine, { eventId: 'ukjent' }), []);
  });

  it('on a link: what the plan says itself, the oldest vote first, and the invitation is the page', () => {
    const polls = [
      { id: 'ny', waits: true, createdAt: '2027-01-02' },
      { id: 'stemt', waits: false, createdAt: '2027-01-01' },
      { id: 'gammel', waits: true, createdAt: '2026-12-30' },
    ];
    assert.deepEqual(keys(linkCards('e', { waiting: ['rsvp', 'polls', 'tasks', 'party'] }, polls)), ['party:e', 'poll:gammel', 'poll:ny']);
    assert.deepEqual(linkCards('e', null, undefined), []);
  });
});

describe('the cards after an answer', () => {
  const start = myCards({ events: [{ eventId: 'a', needs: ['rsvp'], polls: [] }, { eventId: 'b', needs: ['party'], polls: [] }], groups: [] });

  it('a yes brings the plan’s own questions before the next plan', () => {
    const fresh = myCards({ events: [{ eventId: 'b', needs: ['party'], polls: [] }, { eventId: 'a', needs: ['party'], polls: ['film'] }], groups: [] });
    assert.deepEqual(keys(cardsAfter(start, 0, fresh, none)), ['rsvp:a', 'party:a', 'poll:film', 'party:b']);
  });

  it('a no goes on to the next plan, and with nothing left it is over', () => {
    const fresh = myCards({ events: [{ eventId: 'b', needs: ['party'], polls: [] }], groups: [] });
    assert.deepEqual(keys(cardsAfter(start, 0, fresh, none)), ['rsvp:a', 'party:b']);
    assert.deepEqual(keys(cardsAfter(start.slice(0, 1), 0, [], none)), ['rsvp:a']);
  });

  it('never asks again what is behind us, or put off, and leaves out what somebody else has answered', () => {
    const cards = myCards(mine);
    const next = cardsAfter(cards, 1, myCards({ ...mine, events: [{ eventId: 'nyttar', needs: ['party'], polls: ['dessert', 'film'] }] }), new Set(['poll:neste']));
    assert.deepEqual(keys(next), ['party:nyttar', 'poll:dessert', 'poll:film']);
  });

  it('counts the cards of one plan, and says nothing before the invitation is answered', () => {
    const cards = myCards(mine);
    assert.deepEqual(stepOf(cards, 0), { index: 0, count: 5 });
    assert.deepEqual(stepOf(cards, 4), { index: 4, count: 5 });
    assert.equal(stepOf(cards, 5), null);
    assert.equal(stepOf(cards, 6), null, 'one alone needs no count');
  });
});

describe('«Senere»', () => {
  const cards = myCards(mine);

  it('is quiet the same day, and asks again the next', () => {
    const later = putOffOn(null, '2027-01-01', ['party:nyttar']);
    assert.ok(!keys(dueCards(cards, later, '2027-01-01')).includes('party:nyttar'));
    assert.deepEqual(dueCards(cards, later, '2027-01-02'), cards);
  });

  it('adds to what was put off today, and forgets yesterday', () => {
    const later = putOffOn(putOffOn(null, '2027-01-01', ['a']), '2027-01-01', ['b', 'a']);
    assert.deepEqual(later, { day: '2027-01-01', keys: ['a', 'b'] });
    assert.deepEqual(putOffOn(later, '2027-01-02', ['c']), { day: '2027-01-02', keys: ['c'] });
  });

  it('a whole plan can wait: whoever has just made it', () => {
    assert.deepEqual(keys(dueCards(cards, putOffOn(null, 'x', [planKey('nyttar')]), 'x')), ['rsvp:padel', 'poll:neste']);
  });
});

describe('words', () => {
  const question = () => 'Hva skal vi ha til dessert?';
  it('one question by its own name, several by how many', () => {
    const [party, dessert, , diet, asked] = myCards(mine);
    assert.equal(waitingTitle([dessert], false, question), 'Hva skal vi ha til dessert?');
    assert.equal(waitingTitle([party], false, question), 'Hvor mange blir dere?');
    assert.equal(waitingTitle([diet], true, question), 'Har dere allergier?');
    assert.equal(waitingTitle([asked], false, question), 'Kan du ta med noe?');
    assert.equal(waitingTitle([party, dessert], true, question), '2 spørsmål venter på dere');
  });

  it('a push that asks for an answer opens the cards; others open their page as before', () => {
    assert.equal(notificationPath('/event/1', 'poll'), '/event/1?svar=1');
    assert.equal(notificationPath('/group/1', 'poll'), '/group/1?svar=1');
    assert.equal(notificationPath('/event/1', 'manual_reminder'), '/event/1?svar=1');
    assert.equal(notificationPath('/event/1?fane=oppgaver', 'missing_reminder'), '/event/1?fane=oppgaver');
    assert.equal(notificationPath('/event/1', 'day_before'), '/event/1');
    assert.equal(notificationPath('/event/1', undefined), '/event/1');
  });
});
