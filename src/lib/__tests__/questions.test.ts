// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { MyQuestions } from '../../data/types.ts';
import { cardsAfter, linkCards, myCards, notificationPath, ownPage, questionsLine, questionTitle, stepOf, waitingOnHome, waitingTitle, type Question } from '../questions.ts';

const keys = (cards: Question[]) => cards.map((c) => c.key);
const none = new Set<string>();
const mine: MyQuestions = {
  events: [
    { eventId: 'nyttar', title: 'nyttar', needs: ['asked', 'party', 'diet'], polls: [{ id: 'dessert', question: 'Hva skal vi ha til dessert?' }, { id: 'film', question: 'Film?' }] },
    { eventId: 'padel', title: 'padel', needs: ['rsvp'], polls: [] },
  ],
  groups: [{ groupId: 'gjengen', name: 'Gjengen', polls: [{ id: 'neste', question: 'Hva gjør vi neste gang?' }] }],
};

describe('what waits for my answer, one card at a time', () => {
  it('asks how many we are, the votes, allergies and last what we are asked to bring, one plan after the other, then the gangs', () => {
    assert.deepEqual(keys(myCards(mine)), ['party:nyttar', 'poll:dessert', 'poll:film', 'diet:nyttar', 'asked:nyttar', 'rsvp:padel', 'poll:neste']);
  });

  it('asks last what we have laid out, also on a plan that is over', () => {
    const over: MyQuestions = { events: [{ eventId: 'i-gar', title: 'I går', needs: ['expenses'], polls: [] }, { eventId: 'nyttar', title: 'nyttar', needs: ['expenses', 'asked'], polls: [] }], groups: [] };
    assert.deepEqual(keys(myCards(over)), ['expenses:i-gar', 'asked:nyttar', 'expenses:nyttar']);
    assert.equal(questionsLine(waitingOnHome(over, [])[0].cards), 'Har du lagt ut for noe?');
  });

  it('can be about one plan, or one gang', () => {
    assert.deepEqual(keys(myCards(mine, { eventId: 'padel' })), ['rsvp:padel']);
    assert.deepEqual(keys(myCards(mine, { groupId: 'gjengen' })), ['poll:neste']);
    assert.deepEqual(myCards(mine, { eventId: 'ukjent' }), []);
  });

  it('on a link: what the plan says itself, the newest vote first, and the invitation is the page', () => {
    const polls = [
      { id: 'ny', question: '?', waits: true, createdAt: '2027-01-02' },
      { id: 'stemt', question: '?', waits: false, createdAt: '2027-01-01' },
      { id: 'gammel', question: '?', waits: true, createdAt: '2026-12-30' },
    ];
    assert.deepEqual(keys(linkCards('e', { waiting: ['rsvp', 'polls', 'tasks', 'party'] }, polls)), ['party:e', 'poll:ny', 'poll:gammel']);
    assert.deepEqual(linkCards('e', null, undefined), []);
  });
});

describe('the cards after an answer', () => {
  const start = myCards({ events: [{ eventId: 'a', title: 'a', needs: ['rsvp'], polls: [] }, { eventId: 'b', title: 'b', needs: ['party'], polls: [] }], groups: [] });

  it('a yes brings the plan’s own questions before the next plan', () => {
    const fresh = myCards({ events: [{ eventId: 'b', title: 'b', needs: ['party'], polls: [] }, { eventId: 'a', title: 'a', needs: ['party'], polls: [{ id: 'film', question: 'Film?' }] }], groups: [] });
    assert.deepEqual(keys(cardsAfter(start, 0, fresh, none)), ['rsvp:a', 'party:a', 'poll:film', 'party:b']);
  });

  it('a no goes on to the next plan, and with nothing left it is over', () => {
    const fresh = myCards({ events: [{ eventId: 'b', title: 'b', needs: ['party'], polls: [] }], groups: [] });
    assert.deepEqual(keys(cardsAfter(start, 0, fresh, none)), ['rsvp:a', 'party:b']);
    assert.deepEqual(keys(cardsAfter(start.slice(0, 1), 0, [], none)), ['rsvp:a']);
  });

  it('never asks again what is behind us, or skipped, and leaves out what somebody else has answered', () => {
    const cards = myCards(mine);
    const next = cardsAfter(cards, 1, myCards({ ...mine, events: [{ eventId: 'nyttar', title: 'nyttar', needs: ['party'], polls: mine.events[0].polls }] }), new Set(['poll:neste']));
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

describe('the cards on Hjem', () => {
  it('one for each plan and each gang that asks me something', () => {
    assert.deepEqual(waitingOnHome(mine, []).map((w) => [w.title, w.cards.length]), [['nyttar', 5], ['padel', 1], ['Gjengen', 1]]);
  });

  it('not a plan whose invitation stands there already', () => {
    assert.deepEqual(waitingOnHome(mine, ['padel']).map((w) => w.eventId ?? w.groupId), ['nyttar', 'gjengen']);
  });

  it('none before we know, and none when all is answered', () => {
    assert.deepEqual(waitingOnHome(undefined, []), []);
    assert.deepEqual(waitingOnHome({ events: [], groups: [] }, []), []);
  });

  it('says what it is about', () => {
    const [nyttar, padel, gjengen] = waitingOnHome(mine, []);
    assert.equal(questionsLine(nyttar.cards), 'Hvor mange blir dere? · Hva skal vi ha til dessert? · Film? · Har du allergier? · Kan du ta med noe?');
    assert.equal(questionsLine(padel.cards), 'Ferien venter på svar fra deg');
    assert.equal(questionsLine(gjengen.cards), 'Hva gjør vi neste gang?');
  });
});

describe('a festival: one question instead of three', () => {
  const fest: MyQuestions = {
    events: [
      { eventId: 'fest', title: 'Sommerbris', needs: ['rsvp', 'party', 'signup', 'diet'], polls: [{ id: 'dag', question: 'Hvilken dag?' }] },
      { eventId: 'betal', title: 'Betal', needs: ['pay', 'rsvp'], polls: [] },
      { eventId: 'sjekk', title: 'Sjekk', needs: ['check'], polls: [] },
    ],
    groups: [],
  };

  it('signup and pay come first, and drop the invitation and the head count', () => {
    assert.deepEqual(keys(myCards(fest, { eventId: 'fest' })), ['signup:fest', 'poll:dag', 'diet:fest']);
    assert.deepEqual(keys(myCards(fest, { eventId: 'betal' })), ['pay:betal']);
  });

  it('the organizer is asked to check the money, first on the plan', () => {
    assert.deepEqual(keys(myCards(fest, { eventId: 'sjekk' })), ['check:sjekk']);
  });

  it('titles say what to do, for one or for several', () => {
    const [signup, , diet] = myCards(fest, { eventId: 'fest' });
    assert.equal(waitingTitle([signup], false), 'Blir du med på festivalen?');
    assert.equal(waitingTitle([signup], true), 'Blir dere med på festivalen?');
    assert.equal(questionTitle(myCards(fest, { eventId: 'betal' })[0], false), 'Betal for plassen din');
    assert.equal(questionTitle(myCards(fest, { eventId: 'betal' })[0], true), 'Betal for plassene deres');
    assert.equal(questionTitle(myCards(fest, { eventId: 'sjekk' })[0], false), 'Påmeldingen venter på deg');
    assert.equal(questionTitle(diet, false), 'Har du allergier?');
  });

  it('the Hjem card for a festival asks for the sign-up, and the question stays until it is answered', () => {
    assert.deepEqual(waitingOnHome(fest, []).map((w) => [w.title, w.cards.map((c) => c.kind)]), [
      ['Sommerbris', ['signup', 'poll', 'diet']],
      ['Betal', ['pay']],
      ['Sjekk', ['check']],
    ]);
    assert.equal(questionsLine(waitingOnHome(fest, [])[0].cards), 'Blir du med på festivalen? · Hvilken dag? · Har du allergier?');
  });

  it('a sign-up push opens the sign-up page of the plan', () => {
    assert.equal(notificationPath('/event/1', 'festival_signup'), '/event/1/pamelding');
    assert.equal(notificationPath('/event/1', 'festival_reminder'), '/event/1/pamelding');
    assert.equal(notificationPath('/event/1', 'festival_wait_due'), '/event/1/pamelding');
    // The time limit is out, somebody has paid: to the organizer.
    assert.equal(notificationPath('/event/1', 'festival_deadline'), '/event/1/pameldte');
    assert.equal(notificationPath('/event/1', 'festival_paid'), '/event/1/pameldte');
    assert.equal(notificationPath('/event/1', 'festival_taken_back'), '/event/1');
    assert.equal(notificationPath('/event/1', 'festival_booked'), '/event/1');
    assert.equal(notificationPath('/event/1', 'festival_owner_waits'), '/event/1/pameldte');
  });
});

describe('one thing, with a page of its own', () => {
  const of = (needs: string[], polls: { id: string; question: string }[] = []) => ownPage(myCards({ events: [{ eventId: 'fest', title: 'Fest', needs, polls }], groups: [] } as MyQuestions));
  it('goes straight there; with more to answer, one card at a time', () => {
    assert.equal(of(['rsvp', 'signup']), 'signup');
    assert.equal(of(['pay']), 'pay');
    assert.equal(of(['check']), 'check');
    assert.equal(of(['rsvp']), null);
    assert.equal(of(['pay'], [{ id: 'mat', question: 'Hva spiser vi?' }]), null);
    assert.equal(of(['pay', 'expenses']), null);
  });
});

describe('words', () => {
  it('one question by its own name, several by how many', () => {
    const [party, dessert, , diet, asked] = myCards(mine);
    assert.equal(waitingTitle([dessert], false), 'Hva skal vi ha til dessert?');
    assert.equal(waitingTitle([party], false), 'Hvor mange blir dere?');
    assert.equal(waitingTitle(linkCards('fest', { waiting: ['party'], plusOne: { open: true, links: [] } }, []), false), 'Tar du med noen?');
    assert.equal(waitingTitle(myCards({ events: [{ eventId: 'fest', title: 'Sommerfest', needs: ['party'], polls: [], plusOne: true }], groups: [] }), false), 'Tar du med noen?');
    assert.equal(waitingTitle([diet], true), 'Har dere allergier?');
    assert.equal(waitingTitle([asked], false), 'Kan du ta med noe?');
    assert.equal(waitingTitle([party, dessert], true), '2 spørsmål venter på dere');
  });

  it('a push that asks for an answer opens the cards; others open their page as before', () => {
    assert.equal(notificationPath('/event/1', 'poll'), '/event/1?svar=1');
    assert.equal(notificationPath('/group/1', 'poll'), '/group/1?svar=1');
    for (const kind of ['manual_reminder', 'question_reminder']) assert.equal(notificationPath('/event/1', kind), '/event/1?svar=1');
    assert.equal(notificationPath('/event/1?fane=oppgaver', 'missing_reminder'), '/event/1?fane=oppgaver');
    assert.equal(notificationPath('/event/1', 'day_before'), '/event/1');
    assert.equal(notificationPath('/event/1', undefined), '/event/1');
  });
});
