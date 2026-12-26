import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { FriendInterest } from '../../data/types.ts';
import { ANY_TIME, friendsLine, inPeriod, monthLabel, monthsIn, periodLabel, placesLabel, townsIn, type Happening } from '../happenings.ts';

const on = (town: string, start: string | null, end = start, month = start?.slice(0, 7) ?? '2027-07'): Happening => ({ town, start, end, month });
const list = [on('Kristiansand', '2027-06-11', '2027-06-12'), on('Risør', '2027-07-30', '2027-08-01'), on('Kristiansand', null), on('Arendal', '2027-08-13')];

test('any time is all of them, a month is what touches it, and without a date the month counts', () => {
  const hits = (p: Partial<typeof ANY_TIME>) => list.map((h, i) => (inPeriod(h, { ...ANY_TIME, ...p }) ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(hits({}), [0, 1, 2, 3]);
  assert.deepEqual(hits({ months: ['2027-08'] }), [1, 3]);
  assert.deepEqual(hits({ months: ['2027-06', '2027-07'] }), [0, 1, 2]);
  // From one day to another: some of it is enough.
  assert.deepEqual(hits({ from: '2027-06-12', to: '2027-06-20' }), [0]);
  assert.deepEqual(hits({ from: '2027-06-13', to: '2027-06-20' }), []);
  assert.deepEqual(hits({ from: '2027-08-01', to: '2027-08-13' }), [1, 3]);
  // Only the first day chosen yet: that day.
  assert.deepEqual(hits({ from: '2027-08-13' }), [3]);
});

test('the places and the months there is something', () => {
  assert.deepEqual(townsIn(list), [{ town: 'Kristiansand', count: 2 }, { town: 'Arendal', count: 1 }, { town: 'Risør', count: 1 }]);
  assert.deepEqual(monthsIn(list), ['2027-06', '2027-07', '2027-08']);
});

test('what the filters say', () => {
  assert.deepEqual([placesLabel([]), placesLabel(['Risør']), placesLabel(['Risør', 'Lillesand']), placesLabel(['a', 'b', 'c'])], ['Sted', 'Risør', 'Risør og Lillesand', '3 steder']);
  assert.deepEqual([periodLabel(ANY_TIME), periodLabel({ ...ANY_TIME, months: ['2027-07', '2027-06'] }), periodLabel({ ...ANY_TIME, months: ['1', '2', '3'] })], ['Når', 'Juni og juli', '3 måneder']);
  assert.equal(periodLabel({ months: [], from: '2027-06-11', to: '2027-06-12' }), 'Fre 11.–lør 12. jun');
  assert.deepEqual([monthLabel('2027-01', ['2027-01', '2028-01']), monthLabel('2027-01', ['2027-01', '2027-02'])], ['Januar 2027', 'Januar']);
});

test('friends who are going, and those who might', () => {
  const f = (name: string, status: FriendInterest['status']): FriendInterest => ({ person: { id: name, name }, status });
  assert.equal(friendsLine([]), null);
  assert.equal(friendsLine([f('Sofie Berg', 'going')]), 'Sofie skal');
  assert.equal(friendsLine([f('Sofie Berg', 'going'), f('Jonas S', 'going'), f('Maja N', 'interested')]), 'Sofie og Jonas skal · Maja er interessert');
  assert.equal(friendsLine(['A', 'B', 'C', 'D', 'E'].map((n) => f(n, 'interested'))), 'A, B og 3 til er interessert');
});
