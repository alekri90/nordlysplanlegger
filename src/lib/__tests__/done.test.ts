import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { DoneMarks, PlannerEvent } from '../../data/types';
import { CATALOG, FILTERS, findIdeas, ideaByTitle } from '../catalog.ts';
import { COLLECTION, doneByYear, foodKey, ideaKey, ideaOfPlan, lastPlan, lastText, placeKey, routeProgress, tried, whatIsDone, type DoneKey } from '../done.ts';
import { placePlan, placesForIdea, readPlaces, type CatalogPlace } from '../placeCatalog.ts';
import { readRestaurants, restaurantPlan } from '../restaurantCatalog.ts';
import { routeList, ROUTE_LISTS, routesOn } from '../routes.ts';

const file = (name: string) => JSON.parse(readFileSync(new URL(`../../../public/data/${name}`, import.meta.url), 'utf8'));
const { places } = readPlaces(file('places-v1.json'))!;
const { restaurants } = readRestaurants(file('restaurants-v1.json'))!;

const TODAY = '2026-12-27';
type Over = Partial<PlannerEvent> & { mine?: string; role?: 'organizer' | 'guest' };
let n = 0;
const plan = (title: string, date: string | null, { mine = 'attending', role = 'guest', ...over }: Over = {}): PlannerEvent =>
  ({ id: `e${++n}`, title, status: 'completed', selectedDate: date, organizer: { id: 'ola', name: 'Ola' }, members: [{ id: 'm', userId: 'me', role, status: mine, person: { id: 'me', name: 'Meg' } }], createdAt: '2026-01-01T10:00:00Z', ...over }) as unknown as PlannerEvent;
const see = (events: PlannerEvent[], marks: DoneMarks = {}, extra: { places?: CatalogPlace[]; today?: string } = {}) => whatIsDone({ events, meId: 'me', marks, places: extra.places ?? places, restaurants, today: extra.today ?? TODAY });
/** Noon, so that it is the same day wherever the test runs. */
const at = (day: string) => new Date(`${day}T12:00:00`).toISOString();

test('every idea has its own key, and all keys are ones the database takes', () => {
  const keys = [...CATALOG.map((i) => ideaKey(i)), ...places.map(placeKey), ...restaurants.map(foodKey)];
  assert.equal(new Set(keys).size, keys.length);
  for (const k of keys) assert.match(k, /^(idea|place|food):[a-z0-9-]{1,80}$/);
  assert.equal(ideaKey('Påskeeggjakt'), 'idea:paskeeggjakt');
  assert.equal(ideaKey('17. mai-frokost'), 'idea:17-mai-frokost');
  assert.equal(ideaKey('St. Hans'), 'idea:st-hans');
});

test('a plan is an idea by its name, however it is written, or by its steps when they are for one idea only', () => {
  const idea = (title: string, activityType: string | null = null) => ideaOfPlan({ title, activityType })?.title ?? null;
  assert.equal(idea('  pizzakveld! 🍕 '), 'Pizzakveld');
  assert.equal(idea('Badstu'), 'Badstu og kaldkulp');
  assert.equal(idea('Klatring'), 'Buldring');
  assert.equal(idea('Poker hos Ola', 'poker'), 'Pokerkveld');
  assert.equal(idea('Kreta 2027', 'trip'), 'Ferie');
  // The name says more than the steps.
  assert.equal(idea('Pizzakveld', 'dinner'), 'Pizzakveld');
});

test('something that only looks like an idea is not one', () => {
  const idea = (title: string, activityType: string | null = null) => ideaOfPlan({ title, activityType })?.title ?? null;
  for (const title of ['Tennis', 'Lasertag', 'Zipline', 'Badeland', 'VR-spill']) assert.equal(idea(title, title === 'Tennis' ? 'racket' : null), null, title);
  assert.equal(idea('Squash med Per', 'racket'), null);
  assert.equal(idea('Pizzakveld med gutta'), null);
  assert.equal(idea('🍕'), null);
});

test('done is what is over and what you were at', () => {
  const has = (e: PlannerEvent) => see([e]).has(ideaKey('Gokart'));
  assert.equal(has(plan('Gokart', '2026-12-01')), true);
  assert.equal(has(plan('Gokart', '2026-12-26', { status: 'locked' as never })), true, 'over, before the nightly job has said so');
  assert.equal(has(plan('Gokart', TODAY, { status: 'locked' as never })), false, 'today');
  assert.equal(has(plan('Gokart', null, { status: 'draft' as never })), false, 'no day');
  assert.equal(has(plan('Gokart', '2026-12-01', { status: 'cancelled' as never })), false, 'cancelled');
  for (const mine of ['declined', 'invited', 'opened', 'responded', 'waitlisted']) assert.equal(has(plan('Gokart', '2026-12-01', { mine })), false, mine);
  assert.equal(has(plan('Gokart', '2026-12-01', { mine: 'responded', role: 'organizer' })), true, 'you arranged it');
  assert.equal(has(plan('Gokart', '2026-12-01', { mine: 'declined', role: 'organizer' })), false, 'arranged it, and could not come');
  assert.equal(has(plan('Gokart', '2026-12-01', { members: [], organizer: { id: 'me', name: 'Meg' } })), true);
  assert.equal(whatIsDone({ events: [plan('Gokart', '2026-12-01')], meId: undefined, marks: {}, places, restaurants, today: TODAY }).size, 0);
});

test('a holiday is over on its last day', () => {
  const trip = plan('Kreta', '2026-12-20', { status: 'locked' as never, activityType: 'trip', endDate: '2026-12-28' } as Over);
  assert.equal(see([trip]).plans.length, 0);
  assert.equal(see([trip], {}, { today: '2026-12-29' }).last(ideaKey('Ferie')), '2026-12-28');
});

test('a festival is over on its last day, though it is marked completed after the first', () => {
  const festival = plan('Sommerbris', '2026-07-10', { activityType: 'festival', endDate: '2026-07-12' } as Over);
  for (const today of ['2026-07-11', '2026-07-12']) assert.equal(see([festival], {}, { today }).size, 0, today);
  assert.equal(see([festival], {}, { today: '2026-07-13' }).last(ideaKey('Festival')), '2026-07-12');
});

test('a plan made from a place or a restaurant ticks it, and no other with nearly the same name', () => {
  const p = places.find((x) => x.activities[0] === 'gokart')!;
  const r = restaurants[0];
  const done = see([
    plan(placePlan(p, 'gokart').title, '2026-11-01', { location: { name: placePlan(p, 'gokart').place } }),
    plan(restaurantPlan([r]).title, '2026-10-01', { location: { name: ` ${restaurantPlan([r]).places[0].toUpperCase()} ` } }),
    plan('Kaffe', '2026-09-01', { location: { name: 'Hjemme hos Ola' } }),
  ]);
  assert.ok(done.has(placeKey(p)) && done.has(ideaKey('Gokart')) && done.has(foodKey(r)));
  assert.equal([...places.filter((x) => done.has(placeKey(x))), ...restaurants.filter((x) => done.has(foodKey(x)))].length, 2);
  assert.equal(done.plans.length, 3);
});

test('two places with the same name: neither, as nobody can tell which', () => {
  const two = [{ ...places[0], id: 'a', name: 'Hallen', town: 'Mandal' }, { ...places[0], id: 'b', name: 'Hallen', town: 'Mandal' }, { ...places[0], id: 'c', name: 'Hallen', town: 'Lillesand' }];
  const at2 = (name: string) => see([plan('Noe', '2026-12-01', { location: { name } })], {}, { places: two });
  assert.equal(at2('Hallen, Mandal').size, 0);
  assert.equal(at2('Hallen, Lillesand').has('place:c'), true);
  assert.equal(at2('Hallen').size, 0);
});

test('one tap ticks, another takes it back, also what a plan has ticked', () => {
  const key = ideaKey('Gokart');
  const none = see([]);
  assert.deepEqual([none.has(key), none.tap(key)], [false, true]);
  const byHand = see([], { [key]: { done: true, at: at('2026-12-20') } });
  assert.deepEqual([byHand.has(key), byHand.tap(key), byHand.last(key)], [true, null, null]);
  const events = [plan('Gokart', '2026-12-01')];
  const byPlan = see(events);
  assert.deepEqual([byPlan.has(key), byPlan.tap(key), byPlan.last(key)], [true, false, '2026-12-01']);
  const back = see(events, { [key]: { done: false, at: at(TODAY) } });
  assert.deepEqual([back.has(key), back.tap(key), back.plans.length], [false, null, 0]);
  // Said by both: the plan is what is shown, and one tap still takes it away.
  const both = see(events, { [key]: { done: true, at: at('2026-11-01') } });
  assert.deepEqual([both.marked.length, both.tap(key)], [0, false]);
});

test('«not done after all» is about what had been then: done again, ticked again', () => {
  const key = ideaKey('Gokart');
  const marks = { [key]: { done: false, at: at('2026-12-10') } };
  const done = see([plan('Gokart', '2026-12-01'), plan('Gokart', '2026-12-20')], marks);
  assert.deepEqual([done.has(key), done.last(key), done.plans.map((p) => p.date)], [true, '2026-12-20', ['2026-12-20']]);
  // The same day: it was not over when they tapped.
  assert.equal(see([plan('Gokart', '2026-12-10')], marks).has(key), true);
});

test('a plan stays on the list while some of it was done', () => {
  const p = places.find((x) => x.activities[0] === 'gokart')!;
  const events = [plan('Gokart', '2026-12-01', { location: { name: placePlan(p, 'gokart').place } }), plan('Kaffe', '2026-12-02')];
  const no = { done: false, at: at(TODAY) };
  assert.equal(see(events, { [placeKey(p)]: no }).plans.length, 2);
  assert.deepEqual(see(events, { [placeKey(p)]: no, [ideaKey('Gokart')]: no }).plans.map((x) => x.event.title), ['Kaffe']);
});

test('what is ticked by hand: the last first, and what is gone from the lists is left out everywhere', () => {
  const marks: DoneMarks = { 'idea:bowling': { done: true, at: at('2026-12-01') }, [foodKey(restaurants[0])]: { done: true, at: at('2026-12-05') }, 'place:revet': { done: true, at: at('2026-12-06') }, 'idea:finnes-ikke': { done: true, at: at('2026-12-07') }, 'idea:padel': { done: false, at: at('2026-12-07') } };
  const done = see([], marks);
  assert.deepEqual(done.marked.map((m) => m.kind), ['food', 'idea']);
  assert.equal(done.size, 2);
  assert.equal(done.has('place:revet'), false);
});

test('by year, the last first', () => {
  const list = see([plan('A', '2025-05-01'), plan('B', '2026-03-01'), plan('C', '2026-10-01')]);
  assert.deepEqual(doneByYear(list.plans).map((y) => [y.year, y.plans.map((p) => p.event.title)]), [[2026, ['C', 'B']], [2025, ['A']]]);
  assert.equal(lastText('2026-12-12', TODAY), 'Sist 12. desember');
  assert.equal(lastText('2025-12-12', TODAY), 'Sist 12. desember 2025');
});

test('the collection: twelve ideas that exist, each with somewhere to do it in Agder', () => {
  assert.equal(COLLECTION.length, 12);
  for (const { label, ideas } of COLLECTION) {
    for (const title of ideas) assert.ok(ideaByTitle(title), title);
    assert.ok(placesForIdea(places, ideas[0], '2026-07-01').places.length, label);
  }
  const none = tried({ has: () => false });
  assert.deepEqual(none.map((x) => x.label), COLLECTION.map((x) => x.label));
  // An aufguss is a sauna as well, and then that is what opens.
  const some = tried({ has: (k: DoneKey) => k === ideaKey('Aufguss') || k === ideaKey('Padletur') });
  assert.deepEqual(some.slice(0, 3).map((x) => [x.label, x.done, x.idea.title]), [['Badstue', true, 'Aufguss'], ['Padling', true, 'Padletur'], ['Bowling', false, 'Bowling']]);
});

test('«Bare nytt for meg» leaves out what is done, together with the words and the other choices', () => {
  const today = new Date(2026, 6, 1);
  const isDone = (i: { title: string }) => i.title === 'Gokart' || i.title === 'Filmkveld';
  const all = findIdeas({ today, isDone });
  assert.equal(all.length, CATALOG.length, 'nothing is hidden before it is asked for');
  assert.equal(findIdeas({ today, filters: ['new'], isDone }).length, CATALOG.length - 2);
  assert.equal(findIdeas({ today, filters: ['new'] }).length, CATALOG.length);
  assert.ok(!findIdeas({ today, query: 'gokart', filters: ['new'], isDone }).some((i) => i.title === 'Gokart'));
  assert.ok(!findIdeas({ today, filters: ['new', 'home'], isDone }).some((i) => i.title === 'Filmkveld'));
  assert.equal(FILTERS[0].id, 'new');
});

test('the steps for a walk are for more than the mountains', () => {
  const idea = (title: string) => ideaOfPlan({ title, activityType: 'hike' })?.title ?? null;
  assert.equal(idea('Opp på Napen'), 'Fjelltur');
  assert.equal(idea('Dagsturhytte'), 'Dagsturhytte');
  for (const title of ['Kysttur', 'Skogstur', 'Fossetur', 'Via ferrata på Knaben', 'Kysttur med gutta']) assert.equal(idea(title), null, title);
});

test('one route is not the whole list: the idea is done when all of them are', () => {
  for (const list of ROUTE_LISTS.filter((l) => l.idea)) {
    const routes = routesOn(list, places);
    const tick = (some: CatalogPlace[]) => see([], Object.fromEntries(some.map((p) => [placeKey(p), { done: true, at: at('2026-12-01') }])));
    assert.equal(tick(routes.slice(1)).has(ideaKey(list.idea!)), false, list.id);
    assert.equal(tick(routes).has(ideaKey(list.idea!)), true, list.id);
    assert.equal(tick(routes.slice(1)).size, routes.length - 1, list.id);
  }
  const first = plan('Via ferrata', '2026-08-01', { activityType: 'hike' });
  assert.deepEqual([see([first]).has(ideaKey('Via ferrata')), see([first]).plans.length], [false, 1]);
});

test('how far you have come, what is next, and who you did it with', () => {
  const list = routeList('via-ferrata');
  const routes = routesOn(list, places);
  const [a, b, c, d] = routes;
  const went = (p: CatalogPlace, date: string, groupId: string | null) => {
    const { title, kit, place } = placePlan(p, 'via_ferrata');
    return plan(title, date, { activityType: kit, groupId, location: { name: place } } as unknown as Over);
  };
  const none = routeProgress(list, places, see([]), '2027-06-01');
  assert.deepEqual([none.done, none.routes.length, none.gangs], [0, routes.length, []]);
  assert.ok(none.next);

  const done = see([went(a, '2026-06-01', 'kort'), went(b, '2026-07-01', 'kort'), went(b, '2026-08-01', 'gutta'), went(c, '2026-08-02', null)], { [placeKey(d)]: { done: true, at: at('2026-12-01') } });
  const progress = routeProgress(list, places, done, '2027-06-01');
  assert.equal(progress.done, 4, 'the same route twice counts once, and a tap counts too');
  assert.deepEqual(progress.gangs, [{ groupId: 'kort', done: 2 }, { groupId: 'gutta', done: 1 }]);
  assert.ok(![a, b, c, d].includes(progress.next!));
  assert.deepEqual([lastPlan(done, placeKey(b))?.date, lastPlan(done, placeKey(d))], ['2026-08-01', undefined]);

  // «Not done after all» takes it from the gang as well.
  const back = routeProgress(list, places, see([went(a, '2026-06-01', 'kort')], { [placeKey(a)]: { done: false, at: at('2026-12-01') } }), '2027-06-01');
  assert.deepEqual([back.done, back.gangs], [0, []]);
  const all = see([], Object.fromEntries(routes.map((p) => [placeKey(p), { done: true, at: at('2026-12-01') }])));
  assert.deepEqual([routeProgress(list, places, all, '2027-06-01').done, routeProgress(list, places, all, '2027-06-01').next], [routes.length, null]);
});
