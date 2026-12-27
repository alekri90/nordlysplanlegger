import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DonePlan } from '../done.ts';
import { friendsLabel, gangsLabel, lastTimeText } from '../meTab.ts';

test('friends, and those who want to be', () => {
  assert.equal(friendsLabel(24, 1), '24 venner · 1 ny');
  assert.equal(friendsLabel(24, 2), '24 venner · 2 nye');
  assert.equal(friendsLabel(24, 0), '24 venner');
  assert.equal(friendsLabel(1, 0), '1 venn');
  assert.equal(friendsLabel(0, 0), 'Finn venner');
  assert.equal(friendsLabel(0, 1), '1 forespørsel');
  assert.equal(friendsLabel(0, 3), '3 forespørsler');
  assert.equal(friendsLabel(undefined, 0), 'Venner');
});

test('the first tab counts the gangs when there are any', () => {
  assert.deepEqual([undefined, 0, 1, 4].map(gangsLabel), ['Gjenger', 'Gjenger', '1 gjeng', '4 gjenger']);
});

test('the last time, with the year when it is not this one', () => {
  const plan = (date: string) => ({ event: { title: 'Søndagstur ' }, date }) as unknown as DonePlan;
  const plain = (s: string) => s.replace(/\u00a0/g, ' ');
  assert.equal(plain(lastTimeText(plan('2026-12-20'), '2026-12-27')), 'Sist: Søndagstur 20. des');
  assert.equal(plain(lastTimeText(plan('2025-12-20'), '2026-12-27')), 'Sist: Søndagstur 20. des 2025');
});
