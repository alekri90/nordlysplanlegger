import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { activityType, defaultBlocks, defaultPolls, type KitActivityType } from '../activities.ts';
import { addQuestion, guestQuestions, guestQuestionsLine, guestQuestionsRow, ownQuestion, questionIdeas } from '../guestQuestions.ts';
import { CHOOSE_QUESTION, OPEN_TITLE } from '../planning.ts';

type Asked = Parameters<typeof questionIdeas>[0];
const plan = (patch: Partial<Asked> = {}): Asked => ({ title: 'Kveld med gjengen', source: 'new', picked: null, suggested: false, dateMode: 'fixed', optionDates: [], fixedDate: '2027-02-12', activityType: null, blocks: [], polls: [], placeOptions: null, choose: null, ownQuestions: [], placeName: '', startTime: null, ...patch });
const newYear = activityType('new_year') as KitActivityType;
const eve = (patch: Partial<Asked> = {}) => plan({ activityType: 'new_year', blocks: defaultBlocks(newYear), polls: defaultPolls(newYear), fixedDate: '2026-12-31', startTime: '18:00', ...patch });
const titles = (d: Asked) => guestQuestions(d).map((q) => q.title);
const labels = (d: Asked) => questionIdeas(d).map((i) => i.label);

describe('what the guests are asked', () => {
  it('a plain plan asks only whether they come, or which days they can', () => {
    assert.deepEqual(titles(plan()), ['Om de kommer']);
    assert.deepEqual(titles(plan({ dateMode: 'poll', fixedDate: null, optionDates: ['2027-02-12', '2027-02-13'] })), ['Hvilke dager de kan']);
    assert.equal(guestQuestions(plan())[0].without, null, 'cannot be taken away');
  });

  it('a holiday: how many, the menu, then allergies, in the order the cards come', () => {
    const d = eve();
    const t = titles(d);
    assert.equal(t[0], 'Om de kommer');
    assert.ok(t.indexOf(d.polls[0]) > 0);
    assert.equal(t.at(-1), 'Om noen har allergier');
  });

  it('no day, or the part turned off: the menu is not asked, as nothing is sent', () => {
    assert.ok(!titles(eve({ fixedDate: null })).some((t) => defaultPolls(newYear).includes(t)));
    assert.ok(!titles(eve({ blocks: ['diet'] })).some((t) => defaultPolls(newYear).includes(t)));
  });

  it('leaving one out, and getting it back with one tap', () => {
    const d = eve();
    const menu = guestQuestions(d).find((q) => q.key === d.polls[0])!;
    const less = { ...d, ...menu.without } as Asked;
    assert.ok(!titles(less).includes(menu.title));
    const back = questionIdeas(less).find((i) => i.label === menu.short)!;
    assert.ok('patch' in back);
    assert.ok(titles({ ...less, ...back.patch } as Asked).includes(menu.title));
  });

  it('a menu question comes back also when the whole part was off', () => {
    const d = eve({ blocks: [], polls: [] });
    const idea = questionIdeas(d).find((i) => 'patch' in i && i.patch.polls)!;
    assert.ok('patch' in idea);
    assert.equal(titles({ ...d, ...idea.patch } as Asked).length, titles(d).length + 1);
  });

  it('a sommerfest: whether they bring somebody, and allergies; a vote comes one by one', () => {
    const summer = activityType('summer_party') as KitActivityType;
    const d = plan({ activityType: 'summer_party', blocks: defaultBlocks(summer), polls: defaultPolls(summer), startTime: '17:00', placeName: 'Hagen' });
    assert.deepEqual(titles(d), ['Om de kommer', 'Om de tar med noen', 'Om noen har allergier']);
    const alone = { ...d, ...guestQuestions(d)[1].without } as Asked;
    assert.deepEqual(titles(alone), ['Om de kommer', 'Om noen har allergier']);
    assert.deepEqual(labels(alone), ['Mat', 'Aktiviteter', 'Om de tar med noen']);
    // The vote on food is on by default the day that part is turned on: tapping the other does not bring it.
    const games = questionIdeas(d).find((i) => i.label === 'Aktiviteter')!;
    assert.ok('patch' in games);
    assert.deepEqual(titles({ ...d, ...games.patch } as Asked), ['Om de kommer', 'Om de tar med noen', 'Hva skal vi finne på?', 'Om noen har allergier']);
  });

  it('own questions are named in the line and can be taken away one by one', () => {
    const q = (question: string) => ({ question, options: ['A', 'B'], kind: 'general' as const, canAdd: true });
    const d = plan({ ownQuestions: [q('Hva skal vi spise?'), q('Når skal vi møtes?')] });
    assert.equal(guestQuestionsLine(d), 'Om de kommer · Hva skal vi spise? · Når skal vi møtes?');
    const without = guestQuestions(d)[1].without!;
    assert.deepEqual(without.ownQuestions?.map((x) => x.question), ['Når skal vi møtes?']);
  });

  it('suggests only what is still open', () => {
    assert.deepEqual(labels(plan()), ['Hva dere skal gjøre', 'Mat', 'Sted', 'Tidspunkt']);
    assert.deepEqual(labels(plan({ placeName: 'Hjemme', startTime: '18:00' })), ['Hva dere skal gjøre', 'Mat']);
    assert.deepEqual(labels(plan({ placeOptions: ['A', 'B'], startTime: '18:00' })), ['Hva dere skal gjøre', 'Mat']);
    assert.ok(!labels(eve()).includes('Mat'), 'the holiday has its own menu');
  });

  it('what to do can be voted on, as on step 1, and is taken away again', () => {
    const idea = questionIdeas(plan()).find((i) => 'own' in i && i.own.question === CHOOSE_QUESTION)!;
    assert.ok('own' in idea);
    const patch = addQuestion(plan(), { ...idea.own, options: ['Bowling', ' ', 'Badstu'] })!;
    assert.deepEqual(patch, { choose: [{ label: 'Bowling', url: null }, { label: 'Badstu', url: null }] }, 'kept as the plan has it, so it is asked once');
    const d = plan(patch as Partial<Asked>);
    assert.deepEqual(titles(d), ['Om de kommer', CHOOSE_QUESTION]);
    assert.ok(!labels(d).includes('Hva dere skal gjøre'));
    assert.deepEqual(guestQuestions(d)[1].without, { choose: null });
    assert.equal(guestQuestions({ ...d, title: OPEN_TITLE })[1].without, null, 'without it the plan has no name');
    assert.deepEqual(addQuestion(plan(), idea.own), { choose: [] }, 'the guests may begin');
  });

  it('what to do is not asked when it is chosen', () => {
    for (const chosen of [{ activityType: 'dinner' }, { source: 'event' }, { suggested: true }, { picked: { place: '' } }] as Partial<Asked>[]) assert.ok(!labels(plan(chosen)).includes('Hva dere skal gjøre'), JSON.stringify(chosen));
  });

  it('a vote of your own is added to those there are', () => {
    const q = { question: 'Hva skal vi spise?', options: ['Pizza', 'Taco'], kind: 'general' as const, canAdd: false };
    assert.equal(addQuestion(plan({ ownQuestions: [q] }), { ...q, question: 'Når?' })?.ownQuestions?.length, 2);
    assert.equal(addQuestion(plan(), { ...q, options: ['Pizza'] }), null);
  });

  it('the row says what they are asked, or what they could vote on', () => {
    assert.equal(guestQuestionsRow(plan()), 'La dem stemme over hva dere skal gjøre, mat eller sted');
    assert.equal(guestQuestionsRow(plan({ placeName: 'Hjemme', startTime: '18:00' })), 'La dem stemme over hva dere skal gjøre eller mat');
    assert.equal(guestQuestionsRow(plan({ choose: [] })), 'Om de kommer · Hva dere gjør');
  });

  it('a typed question needs something to choose between, or guests who can suggest', () => {
    const q = { question: ' Hva? ', options: ['Taco', ' taco ', ''], kind: 'general' as const, canAdd: false };
    assert.equal(ownQuestion(q), null, 'the same answer twice is one');
    assert.deepEqual(ownQuestion({ ...q, canAdd: true }), { question: 'Hva?', options: ['taco'], kind: 'general', canAdd: true });
    assert.equal(ownQuestion({ ...q, question: '  ', canAdd: true }), null);
  });
});
