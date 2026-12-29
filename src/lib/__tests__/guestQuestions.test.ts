import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { activityType, defaultBlocks, defaultPolls, type KitActivityType } from '../activities.ts';
import { guestQuestions, guestQuestionsLine, ownQuestion, questionIdeas } from '../guestQuestions.ts';

type Asked = Parameters<typeof questionIdeas>[0];
const plan = (patch: Partial<Asked> = {}): Asked => ({ dateMode: 'fixed', optionDates: [], fixedDate: '2027-02-12', activityType: null, blocks: [], polls: [], placeOptions: null, choose: null, ownQuestions: [], placeName: '', startTime: null, ...patch });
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

  it('own questions are named in the line and can be taken away one by one', () => {
    const q = (question: string) => ({ question, options: ['A', 'B'], kind: 'general' as const, canAdd: true });
    const d = plan({ ownQuestions: [q('Hva skal vi spise?'), q('Når skal vi møtes?')] });
    assert.equal(guestQuestionsLine(d), 'Om de kommer · Hva skal vi spise? · Når skal vi møtes?');
    const without = guestQuestions(d)[1].without!;
    assert.deepEqual(without.ownQuestions?.map((x) => x.question), ['Når skal vi møtes?']);
  });

  it('suggests only what is still open', () => {
    assert.deepEqual(labels(plan()), ['Mat', 'Sted', 'Tidspunkt']);
    assert.deepEqual(labels(plan({ placeName: 'Hjemme', startTime: '18:00' })), ['Mat']);
    assert.deepEqual(labels(plan({ placeOptions: ['A', 'B'], startTime: '18:00' })), ['Mat']);
    assert.ok(!labels(eve()).includes('Mat'), 'the holiday has its own menu');
  });

  it('a typed question needs something to choose between, or guests who can suggest', () => {
    const q = { question: ' Hva? ', options: ['Taco', ' taco ', ''], kind: 'general' as const, canAdd: false };
    assert.equal(ownQuestion(q), null, 'the same answer twice is one');
    assert.deepEqual(ownQuestion({ ...q, canAdd: true }), { question: 'Hva?', options: ['taco'], kind: 'general', canAdd: true });
    assert.equal(ownQuestion({ ...q, question: '  ', canAdd: true }), null);
  });
});
