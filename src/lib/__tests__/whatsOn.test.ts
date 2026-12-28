// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { CatalogConcert } from '../concertCatalog.ts';
import type { CatalogFestival } from '../festivalCatalog.ts';
import type { CatalogShow } from '../showCatalog.ts';
import { byDay, highlights, shelfThings, shortcuts, thingsOn, weekendOf } from '../whatsOn.ts';

const festival = (over: Record<string, unknown> = {}) => ({ id: 'f', name: 'Festivalen', town: 'Mandal', start: '2027-01-07', end: '2027-01-10', month: '2027-01', ...over }) as unknown as CatalogFestival;
const concert = (over: Record<string, unknown> = {}) => ({ id: 'c', title: 'Konserten', town: 'Kristiansand', date: '2027-01-08', start: '2027-01-08', end: '2027-01-08', month: '2027-01', time: '20:00', soldOut: false, ...over }) as unknown as CatalogConcert;
const show = (days: string[], over: Record<string, unknown> = {}) =>
  ({ id: 's', title: 'Stykket', town: 'Arendal', kind: 'theatre', dates: days.map((date) => ({ date, time: '19:00', soldOut: false })), start: days[0], end: days.at(-1), month: days[0].slice(0, 7), ...over }) as unknown as CatalogShow;
const TODAY = '2027-01-05'; // Tuesday
const weekend = { months: [], from: '2027-01-08', to: '2027-01-10' };

describe('what is on', () => {
  it('has a play on the evenings it is on, and not between them', () => {
    const list = thingsOn({ festivals: [], concerts: [], shows: [show(['2027-01-07', '2027-01-09', '2027-01-10', '2027-02-01'])] }, weekend, TODAY);
    assert.deepEqual(list.map((t) => t.date), ['2027-01-09', '2027-01-10']);
    assert.equal(new Set(list.map((t) => t.key)).size, 2);
  });

  it('has a festival once, the first of its days that is asked for', () => {
    const list = thingsOn({ festivals: [festival(), festival({ id: 'g', start: null, end: null })], concerts: [concert()], shows: [] }, weekend, TODAY);
    assert.deepEqual(list.map((t) => [t.id, t.date]), [['f', '2027-01-08'], ['c', '2027-01-08']]);
    // It began yesterday: today is what is left.
    assert.equal(thingsOn({ festivals: [festival()], concerts: [], shows: [] }, { months: [], from: null, to: null }, '2027-01-08')[0].date, '2027-01-08');
  });

  it('is in the order it happens, and leaves out what has been', () => {
    const all = { festivals: [], concerts: [concert({ id: 'late', time: '' }), concert(), concert({ id: 'old', date: '2027-01-02', start: '2027-01-02', end: '2027-01-02' })], shows: [show(['2027-01-08'])] };
    const list = thingsOn(all, { months: [], from: null, to: null }, TODAY);
    assert.deepEqual(list.map((t) => t.id), ['s', 'c', 'late']);
    assert.deepEqual(byDay(list).map((d) => [d.date, d.things.length]), [['2027-01-08', 3]]);
  });

  it('knows a match from a play', () => {
    const list = thingsOn({ festivals: [], concerts: [], shows: [show(['2027-01-09']), show(['2027-01-09'], { id: 'm', kind: 'match' })] }, weekend, TODAY);
    assert.deepEqual(list.map((t) => t.kind).sort(), ['match', 'stage']);
  });
});

describe('the shortcuts', () => {
  const days = (today: string) => Object.fromEntries(shortcuts(today).map((s) => [s.id, [s.label, s.from, s.to]]));
  it('has the weekend from Friday to Sunday, and what is left of it', () => {
    assert.deepEqual(days('2027-01-05').weekend, ['I helgen', '2027-01-08', '2027-01-10']);
    assert.deepEqual(days('2027-01-08').weekend, ['I helgen', '2027-01-08', '2027-01-10']);
    assert.deepEqual(days('2027-01-09').weekend, ['I helgen', '2027-01-09', '2027-01-10']);
    assert.deepEqual(days('2027-01-09').after, ['Helgen etter', '2027-01-15', '2027-01-17']);
  });
  it('looks to the next one on a Sunday', () => {
    assert.deepEqual(days('2027-01-10').weekend, ['Neste helg', '2027-01-15', '2027-01-17']);
    assert.deepEqual(days('2027-01-10').after, ['Helgen etter', '2027-01-22', '2027-01-24']);
    assert.equal(weekendOf('2026-12-27').from, '2027-01-01');
  });
});

describe('the few on Oppdag', () => {
  const list = thingsOn(
    { festivals: [festival()], concerts: [1, 2, 3, 4].map((n) => concert({ id: `c${n}`, title: `Konsert ${n}`, time: `1${n}:00` })), shows: [show(['2027-01-09', '2027-01-10']), show(['2027-01-10'], { id: 'full', title: 'Utsolgt', dates: [{ date: '2027-01-10', time: '19:00', soldOut: true }] })] },
    weekend,
    TODAY,
  );
  it('has one of each before a second one, and nothing twice or sold out', () => {
    assert.deepEqual(highlights(list, 4).map((t) => t.id), ['f', 'c1', 'c2', 's']);
  });
  it('leaves what is for children to those who ask for it', () => {
    const all = thingsOn({ festivals: [], concerts: [concert(), concert({ id: 'small', genre: 'kids' })], shows: [show(['2027-01-09'], { id: 'puppets', kind: 'kids' })] }, weekend, TODAY);
    assert.deepEqual(all.filter((t) => t.kind === 'kids').map((t) => t.id), ['small', 'puppets']);
    assert.deepEqual(highlights(all, 4).map((t) => t.id), ['c']);
    assert.equal(highlights(all, 4, (t) => t.id === 'puppets').length, 2);
  });
  it('always has the one friends are going to', () => {
    assert.ok(highlights(list, 2, (t) => t.id === 'c4').some((t) => t.id === 'c4'));
  });
});

describe('the shelf on Oppdag', () => {
  it('has the weekend, or what comes next when there is nothing then', () => {
    const lists = { festivals: [], concerts: [concert()], shows: [show(['2027-01-16'])] };
    assert.deepEqual([shelfThings(lists, TODAY).title, shelfThings(lists, TODAY).things.length], ['Hva skjer i helgen', 1]);
    assert.equal(shelfThings(lists, '2027-01-10').title, 'Hva skjer neste helg');
    const empty = shelfThings({ ...lists, concerts: [] }, TODAY);
    assert.deepEqual([empty.title, empty.weekend, empty.things.map((t) => t.date)], ['Hva skjer fremover', false, ['2027-01-16']]);
  });
});
