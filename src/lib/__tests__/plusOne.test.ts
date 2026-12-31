// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { KitHousehold } from '../../data/types.ts';
import { companyInviteText, partyInput, partyOf, withWords } from '../plusOne.ts';

const home = (ids: string[], declaredAdults: number, names: string[] = [], children = 0): KitHousehold => ({
  id: 'h',
  members: ids.map((memberId) => ({ memberId, name: memberId, attending: true })),
  adults: declaredAdults,
  declaredAdults,
  children,
  names,
  set: true,
});
const of = (h: KitHousehold, id = 'Maja') => partyOf({ party: { households: [h], people: [] } }, id)!;

describe('who comes with somebody', () => {
  it('alone, with a name, without one, and with somebody who answers for themselves', () => {
    assert.equal(withWords(of(home(['Maja'], 1))), null);
    assert.equal(withWords(of(home(['Maja'], 2, ['Oskar']))), 'Oskar');
    assert.equal(withWords(of(home(['Maja'], 2))), 'én til');
    assert.equal(withWords(of(home(['Maja', 'Thea'], 2))), 'Thea');
    assert.equal(withWords(of(home(['Maja', 'Thea'], 5, ['Oskar']))), 'Thea, Oskar og 2 til');
    assert.equal(partyOf({ party: null }, 'Maja'), null);
    assert.equal(partyOf({ party: { households: [home(['Maja'], 1)], people: [] } }, 'Nora'), null);
  });

  it('what is saved counts everybody once, and keeps those with an answer of their own', () => {
    assert.deepEqual(partyInput(of(home(['Maja'], 1)), ['Oskar'], null), { adults: 2, children: 0, withMemberIds: [], names: ['Oskar'], memberId: null });
    assert.deepEqual(partyInput(of(home(['Maja'], 2, ['Oskar'])), [], null), { adults: 1, children: 0, withMemberIds: [], names: [], memberId: null });
    assert.deepEqual(partyInput(of(home(['Maja', 'Thea'], 2)), [null, 'Oskar'], 'Maja'), { adults: 4, children: 0, withMemberIds: ['Thea'], names: ['Oskar'], memberId: 'Maja' });
  });

  it('children stay children until there are fewer left than that', () => {
    const p = of(home(['Maja'], 2, ['Oskar'], 2));
    assert.equal(p.along.length, 3);
    assert.deepEqual([partyInput(p, p.along, null), partyInput(p, p.along.slice(0, 1), null)].map((x) => [x.adults, x.children]), [[2, 2], [1, 1]]);
  });

  it('the message says who, what and when', () => {
    assert.equal(companyInviteText('Sommerfest i hagen', 'lør 19. juni', 'Thea', 'https://x/i/1').split('\n')[0], 'Hei Thea! Du står på lista til Sommerfest i hagen lør 19. juni ☀️');
    assert.ok(!companyInviteText('Sommerfest', null, 'Thea', 'https://x/i/1').includes('null'));
  });
});
