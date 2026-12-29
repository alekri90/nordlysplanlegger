import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { canKeep, dayStep, dayTrouble, mergePlans, sameContent, whoSees } from '../planDraft.ts';

describe('two change the same plan', () => {
  const base = { title: 'Hagefest', placeName: '', memberIds: ['per', 'ola'], startTime: '18:00', ownQuestions: [] };
  it('keeps what each of them did', () => {
    const mine = { ...base, title: 'Sommerfest', memberIds: ['per', 'ola', 'kari'] };
    const theirs = { ...base, placeName: 'Hos Emma', memberIds: ['ola', 'ida'] };
    assert.deepEqual(mergePlans(base, mine, theirs), { ...base, title: 'Sommerfest', placeName: 'Hos Emma', memberIds: ['ola', 'ida', 'kari'] });
  });
  it('lets go of someone I took away, also when they changed the list', () => {
    assert.deepEqual(mergePlans(base, { ...base, memberIds: ['per'] }, { ...base, memberIds: ['per', 'ola', 'ida'] }).memberIds, ['per', 'ida']);
  });
  it('adds nobody twice when both chose the same', () => {
    assert.deepEqual(mergePlans(base, { ...base, memberIds: ['per', 'ola', 'ida'] }, { ...base, memberIds: ['per', 'ola', 'ida'] }).memberIds, ['per', 'ola', 'ida']);
  });
  it('the same field: the last one to save has it', () => {
    assert.equal(mergePlans(base, { ...base, startTime: '19:00' }, { ...base, startTime: '20:00' }).startTime, '19:00');
  });
  it('does not mind the order the database keeps things in', () => {
    assert.ok(sameContent({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }));
    assert.ok(!sameContent(['a', 'b'], ['b', 'a']));
  });
});

describe('a plan that has waited', () => {
  const plan = { dateMode: 'fixed' as const, fixedDate: '2027-01-10', optionDates: [], trip: null, festival: null };
  it('is not sent with a day that has been', () => {
    assert.equal(dayTrouble(plan, '2027-01-10'), null);
    assert.equal(dayTrouble(plan, '2027-01-11'), 'been');
    const poll = { ...plan, dateMode: 'poll' as const, optionDates: ['2027-01-08', '2027-01-20'] };
    assert.equal(dayTrouble(poll, '2027-01-08'), null);
    assert.equal(dayTrouble(poll, '2027-01-09'), 'been');
    assert.equal(dayTrouble({ ...plan, dateMode: 'undecided' }, '2030-01-01'), null);
  });
  it('is not sent without a day it says it has', () => {
    assert.equal(dayTrouble({ ...plan, fixedDate: null }, '2027-01-10'), 'missing');
    assert.equal(dayTrouble({ ...plan, dateMode: 'poll' }, '2027-01-10'), 'missing');
  });
  it('knows where the day is chosen', () => {
    assert.equal(dayStep(plan), '/create/fixed');
    assert.equal(dayStep({ ...plan, dateMode: 'poll', optionDates: ['2027-01-08'] }), '/create/dates');
    assert.equal(dayStep({ ...plan, dateMode: 'undecided' }), '/create/when');
  });
  it('is not for tonight, or for a plan that exists', () => {
    const plain = { activityType: null, clearance: false, existingEventId: null, spontaneous: false };
    assert.equal(canKeep(plain, false), true);
    assert.equal(canKeep(plain, true), false);
    assert.equal(canKeep({ ...plain, spontaneous: true }, false), false);
    assert.equal(canKeep({ ...plain, existingEventId: 'e' }, false), false);
  });
  it('says who sees it', () => {
    assert.equal(whoSees(true, 'Emma', []), 'Ikke sendt ennå. Bare du ser det.');
    assert.equal(whoSees(true, 'Emma', ['Kari']), 'Ikke sendt ennå. Bare du og Kari ser det.');
    assert.equal(whoSees(true, 'Emma', ['Kari', 'Per']), 'Ikke sendt ennå. Bare du, Kari og Per ser det.');
    assert.equal(whoSees(false, 'Emma', ['Kari']), 'Emma vil ha deg med på å planlegge. Ingen er invitert ennå.');
  });
});
