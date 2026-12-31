// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { alongCount, comingTotal, companyNotes } from '../headcount.ts';

const m = (id: string, status = 'attending', home: { household?: string | null; extraAdults?: number; children?: number } = {}) => ({ id, status, ...home });

describe('comingTotal', () => {
  it('counts those who said yes when nobody brings anybody', () => {
    assert.equal(comingTotal({ members: [m('a'), m('b'), m('c', 'invited'), m('d', 'declined')] }), 2);
  });

  it('counts children and adults without an invitation', () => {
    assert.equal(comingTotal({ members: [m('a', 'attending', { extraAdults: 1, children: 2 }), m('b')] }), 5);
  });

  it('counts the children of a couple once, though both have the number', () => {
    const home = { household: 'h', extraAdults: 0, children: 3 };
    assert.equal(comingTotal({ members: [m('a', 'attending', home), m('b', 'attending', home)] }), 5);
  });

  it('counts a household when one of them has said yes, and not when nobody has', () => {
    const home = { household: 'h', children: 2 };
    assert.equal(comingTotal({ members: [m('a', 'attending', home), m('b', 'invited', home)] }), 3);
    assert.equal(comingTotal({ members: [m('a', 'invited', home), m('b', 'declined', home)] }), 0);
    assert.equal(alongCount({ members: [m('a', 'declined', { children: 4 })] }), 0);
  });

  it('is 22 for a New Year’s Eve of ten answers and twelve who come along', () => {
    const couple = (h: string, children: number) => [m(`${h}1`, 'attending', { household: h, children }), m(`${h}2`, 'attending', { household: h, children })];
    const members = [...couple('a', 3), ...couple('b', 2), ...couple('c', 2), ...couple('d', 1), m('e', 'attending', { extraAdults: 1, children: 3 }), m('f')];
    assert.deepEqual([members.length, comingTotal({ members })], [10, 22]);
  });
});

describe('companyNotes', () => {
  it('says who somebody brings, once per household and on one who comes', () => {
    const home = { household: 'h', children: 2 };
    const notes = companyNotes({ members: [m('a', 'invited', home), m('b', 'attending', home), m('c', 'attending', { extraAdults: 1 }), m('d', 'attending', { extraAdults: 2, children: 1 }), m('e')] });
    assert.deepEqual([...notes], [['b', 'Med 2 barn'], ['c', 'Med 1 voksen'], ['d', 'Med 2 voksne og 1 barn']]);
  });
});
