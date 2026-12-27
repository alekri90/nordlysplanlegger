// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { ideaByTitle } from '../catalog.ts';
import { readPlaces, type CatalogPlace } from '../placeCatalog.ts';
import { listOfActivity, listOfIdea, listOfPlace, nextRoute, ofText, routeList, routeName, routeParts, ROUTE_LISTS, routesOn, searchLists } from '../routes.ts';

const all = readPlaces(JSON.parse(readFileSync(new URL('../../../public/data/places-v1.json', import.meta.url), 'utf8')))!.places;
const read = (...places: Record<string, unknown>[]): CatalogPlace[] =>
  readPlaces({ version: 1, updated: '2026-12-27', places: places.map((p, i) => ({ id: `rute-${i}`, name: `Rute ${i}`, town: 'Valle', activities: ['via_ferrata'], url: 'https://eksempel.no', ...p })) })!.places;
const ids = (places: CatalogPlace[]) => places.map((p) => p.id);

describe('the lists in the file', () => {
  it('have something in them, each place once, and all of it in a part', () => {
    for (const list of ROUTE_LISTS) {
      const routes = routesOn(list, all);
      assert.ok(routes.length >= 10, list.id);
      assert.equal(new Set(ids(routes)).size, routes.length, list.id);
      assert.equal(routes.length, all.filter((p) => (list.activity ? p.activities.includes(list.activity) : p.top)).length, list.id);
    }
  });

  it('has a grade on every via ferrata, and one day hut in each municipality', () => {
    assert.ok(!routeParts(routeList('via-ferrata'), all).some((p) => p.label === 'Uten gradering'));
    const huts = routesOn(routeList('dagsturhytter'), all);
    assert.equal(huts.length, 25);
    assert.equal(new Set(huts.map((p) => p.town)).size, 25);
  });

  it('has something for everyone among the walks to do first, from all over Agder', () => {
    const walks = routeParts(routeList('turer'), all);
    assert.deepEqual(walks.map((p) => p.label), ['Lette', 'Middels', 'Krevende']);
    assert.ok(new Set(walks.flatMap((p) => p.routes).map((p) => p.town)).size >= 10);
  });

  it('never has a place on two lists, so that it says one thing about itself', () => {
    for (const p of all) assert.ok(ROUTE_LISTS.filter((l) => (l.activity ? p.activities.includes(l.activity) : p.top)).length <= 1, p.id);
  });

  it('are ideas in Oppdag, where they say so', () => {
    for (const l of ROUTE_LISTS) if (l.idea) assert.ok(ideaByTitle(l.idea), l.id);
    assert.equal(listOfIdea('Via ferrata')?.id, 'via-ferrata');
    assert.equal(listOfIdea('Fjelltur'), undefined);
    assert.deepEqual([listOfActivity('day_hut')?.id, listOfActivity('summit')], ['dagsturhytter', undefined]);
  });
});

describe('a list', () => {
  const list = routeList('via-ferrata');
  const places = read({ id: 'hard', name: 'B', grade: 'hard', months: [5, 10] }, { id: 'ekstra', name: 'A', grade: 'expert' }, { id: 'lett', name: 'C', grade: 'easy', months: [5, 10] }, { id: 'ukjent', name: 'D' }, { id: 'hytta', activities: ['day_hut'], town: 'Evje' }, { id: 'toppen', activities: ['summit'], top: 'Høyest', grade: 'easy' });

  it('goes from easy to hard, and leaves nothing out', () => {
    assert.deepEqual(routeParts(list, places).map((p) => [p.label, ...ids(p.routes)]), [['Fine å begynne med', 'lett'], ['De tøffeste', 'ekstra', 'hard'], ['Uten gradering', 'ukjent']]);
    assert.deepEqual(routeParts(routeList('dagsturhytter'), places).map((p) => [p.label, ...ids(p.routes)]), [[null, 'hytta']]);
    assert.deepEqual(ids(routesOn(routeList('turer'), places)), ['toppen']);
    assert.deepEqual(routeParts(routeList('dagsturhytter'), []), []);
    assert.deepEqual(['lett', 'hytta', 'toppen'].map((id) => listOfPlace(places.find((p) => p.id === id)!)?.id), ['via-ferrata', 'dagsturhytter', 'turer']);
  });

  it('proposes the easiest one left that can be done now, or else the easiest one left, and never a hard one to begin with', () => {
    const next = (today: string, ...done: string[]) => nextRoute(routeParts(list, places), (p) => done.includes(p.id), today)?.id ?? null;
    assert.deepEqual([next('2027-06-01'), next('2027-06-01', 'lett'), next('2026-12-27'), next('2026-12-27', 'hard'), next('2026-12-27', 'ekstra', 'ukjent'), next('2026-12-27', 'lett', 'hard', 'ekstra', 'ukjent')], ['lett', 'ekstra', 'lett', 'ekstra', 'lett', null]);
    assert.equal(nextRoute([], () => false, '2026-12-27'), null);
  });

  it('is found by the other words for it', () => {
    const hits = (q: string) => searchLists(q).map((l) => l.id);
    assert.deepEqual([hits('via ferrata'), hits('klatresti'), hits('dagsturhytte'), hits('turer dere bør gå'), hits('pizza'), hits('')], [['via-ferrata'], ['via-ferrata'], ['dagsturhytter'], ['turer'], [], []]);
  });

  it('says it in words', () => {
    assert.deepEqual([ofText(3, 11, list), ofText(0, 1, list)], ['3 av 11 ruter', '0 av 1 rute']);
    assert.equal(routeName({ name: 'Søgne via ferrata, kort rute' }, list), 'Søgne, kort rute');
    assert.equal(routeName({ name: 'Napen' }, routeList('turer')), 'Napen');
  });
});
