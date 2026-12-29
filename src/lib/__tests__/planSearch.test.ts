// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { PlannerEvent } from '../../data/types';
import type { CreateDraft } from '../../state/createDraft';
import { CATALOG } from '../catalog.ts';
import { readConcerts, upcomingConcerts, type CatalogConcert } from '../concertCatalog.ts';
import { compareISO, weekday } from '../dates.ts';
import { readCatalog, upcomingFestivals } from '../festivalCatalog.ts';
import { ACTIVITIES, readPlaces } from '../placeCatalog.ts';
import { changedBy, FIRST_HITS, isPickable, kitOf, otherEvening, PICK_FIELDS, pickPatch, planHits, unpicked, type Hit, type HitKind, type Pickable, type PlanSearch } from '../planSearch.ts';
import { KITCHENS, readRestaurants } from '../restaurantCatalog.ts';
import { readShows, upcomingShows, type CatalogShow } from '../showCatalog.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../public/data/${name}`, import.meta.url), 'utf8'));
/** A fixed day: the lists change every month, so the tests ask for kinds and rules, and use things of their own for the names. */
const TODAY = '2026-12-27';
const NOW = new Date(2026, 11, 27);
const lists = {
  places: readPlaces(read('places-v1.json'))!.places,
  restaurants: readRestaurants(read('restaurants-v1.json'))!.restaurants,
  concerts: upcomingConcerts(readConcerts(read('concerts-v1.json'))!.concerts, TODAY),
  shows: upcomingShows(readShows(read('shows-v1.json'))!.shows, TODAY),
  festivals: upcomingFestivals(readCatalog(read('festivals-v1.json'))!.festivals, TODAY),
};
const concert = (over: Partial<CatalogConcert> = {}): CatalogConcert => ({ id: 'c1', title: 'Karpe', artists: ['Karpe'], venue: 'Kilden, Konsertsalen', town: 'Kristiansand', date: '2027-02-05', time: '20:00', more: [], doors: null, genre: 'pop', ore: 45000, oreTo: null, soldOut: false, age: null, url: 'https://kilden.com/k', source: 'https://kilden.com/k', checked: TODAY, start: '2027-02-05', end: '2027-02-05', month: '2027-02', ...over }) as CatalogConcert;
const show = (over: Partial<CatalogShow> = {}): CatalogShow => ({ id: 's1', title: 'Karius og Baktus', about: '', venue: 'Teateret, Salen', town: 'Kristiansand', kind: 'theatre', sport: null, dates: [{ date: '2027-01-22', time: '19:00', soldOut: false }, { date: '2027-01-23', time: '18:00', soldOut: false }], start: '2027-01-22', end: '2027-01-23', month: '2027-01', ore: 45000, oreTo: null, age: null, ageAdvised: false, url: 'https://kilden.com/x', source: 'https://kilden.com/x', checked: TODAY, ...over });
const event = (over: Record<string, unknown> = {}) =>
  ({ id: 'e1', title: 'Quiz på Lund', status: 'completed', groupId: 'g1', category: 'quiz', coverImageUrl: 'quiz.jpg', activityType: null, selectedDate: '2026-11-20', timeHint: 'exact', startTime: '19:00', location: { name: 'Hos Per' }, members: [{ userId: 'me', person: { id: 'me' } }, { userId: 'ola', person: { id: 'ola' } }, { userId: null, person: { id: 'gjest' } }], ...over }) as unknown as PlannerEvent;

const search = (text: string, over: Partial<PlanSearch> = {}): Hit[] => planHits({ text, today: TODAY, home: 'Kristiansand', earlier: [], ...lists, ...over }, NOW);
const kinds = (text: string, over: Partial<PlanSearch> = {}) => new Set<HitKind>(search(text, over).map((h) => h.kind));
const of = <K extends HitKind>(kind: K, text: string, over: Partial<PlanSearch> = {}) => search(text, over).filter((h): h is Extract<Hit, { kind: K }> => h.kind === kind);
const only = (...allowed: HitKind[]) => (found: Set<HitKind>) => [...found].every((k) => allowed.includes(k));

describe('what fits a name', () => {
  it('waits for three letters, and says nothing when it knows nothing', () => {
    for (const t of ['', ' ', 'bo', 'Jentekveld', 'Helg i Arendal', 'Møte', 'Kristiansand', 'Mandag', 'med gutta', 'Trekning']) assert.deepEqual(search(t), [], t);
  });

  it('finds where to do it while they write the word', () => {
    for (const t of ['bow', 'bowling', 'Bowling med gutta', 'Bowlingkveld', 'Bowle med Ola', 'Bowling i romjula', 'Bowling på fredag']) {
      const places = of('place', t);
      assert.ok(places.length >= 2, t);
      assert.ok(places.every((h) => h.activity === 'bowling'), t);
    }
    assert.ok(of('place', 'Klatretur med gutta').some((h) => h.activity === 'climbing'));
    assert.ok(of('place', 'En tur i skogen').every((h) => h.activity === 'forest'));
  });

  it('finds a table, the kitchen or the meal they wrote', () => {
    const pizza = of('food', 'Pizza med Ola');
    assert.ok(pizza.length && pizza.every((h) => h.restaurant.kitchens.includes('pizza')));
    const lunch = of('food', 'Lunsj med mamma');
    assert.ok(lunch.length && lunch.every((h) => h.restaurant.meals.includes('lunch')));
    assert.ok(of('food', 'Julebord på jobben').every((h) => h.restaurant.features.includes('room')));
    assert.ok(of('food', 'Spise ute med gutta').length);
  });

  it('has no place for what is at home, or has a place already', () => {
    for (const t of ['Middag hos Ola', 'Bowling hjemme', 'Tacokveld', 'Spillkveld med gutta', 'Filmkveld', 'Lage pizza med ungene', 'Middag på Bølgen', 'Tur til Preikestolen', 'Quiz på Verkstedet']) assert.ok(only('kit', 'idea')(kinds(t)), `${t}: ${[...kinds(t)]}`);
    assert.ok(!kinds('Fisketur').has('food'));
    // In the summer house it isn't a restaurant that grills.
    assert.ok(!kinds('Grillkveld').has('food'));
  });

  it('does not take who comes along for somebody on a stage', () => {
    const own = { concerts: [concert()], shows: [show()] };
    for (const t of ['Bursdag til Kari', 'Kaffe med Karpe', 'Middag med Kari']) assert.ok(!kinds(t, own).has('concert') && !kinds(t, own).has('show'), t);
    assert.ok(kinds('karp', own).has('concert'));
    assert.ok(kinds('Karius', own).has('show'));
    // An artist we don't know: no concert is better than any concert.
    assert.ok(!kinds('Konsert med Sigrid', own).has('concert'));
    assert.ok(kinds('Konsert med jentene', own).has('concert'));
    for (const t of ['stand up', 'Stand-up med gutta', 'standup']) assert.ok(kinds(t, { shows: [show({ kind: 'comedy' })] }).has('show'), t);
    // The hall is called Konsertsalen, and this is no concert.
    assert.ok(!kinds('konsert', { concerts: [], shows: [show({ venue: 'Kilden, Konsertsalen' })] }).has('show'));
  });

  it('means the whole word: «spa» is no «Spangereid»', () => {
    assert.ok(of('place', 'spa').every((h) => h.place.activities.includes('spa')));
    assert.deepEqual(of('food', 'spa'), []);
  });

  it('knows a place by its name, and a cabin from a pizzeria', () => {
    assert.deepEqual(of('place', 'Dyreparken').map((h) => h.title), ['Dyreparken']);
    assert.ok(!kinds('Hytta med gutta').has('food'));
    assert.ok(kinds('Hytta med gutta').has('place'));
    const own = { ...lists.restaurants[0], id: 'hp', name: 'Hytta Pizzeria & Bar', town: 'Grimstad' as const };
    assert.deepEqual(search('Hytta pizzeria', { restaurants: [...lists.restaurants.filter((r) => !r.name.startsWith('Hytta')), own] }).map((h) => h.title), ['Hytta Pizzeria & Bar']);
    assert.ok(of('place', 'Stand up paddle').some((h) => h.activity === 'paddling'));
    assert.ok(of('idea', '17. mai').length);
  });

  it('takes a town and a day for what they are', () => {
    assert.ok(of('food', 'Sushi i Mandal').every((h) => h.restaurant.town === 'Mandal'));
    assert.ok(of('place', 'bowling Arendal').every((h) => h.place.town === 'Arendal'));
    const friday = of('concert', 'Konsert på fredag');
    assert.ok(friday.every((h) => weekday(h.concert.date) === 4));
    // From a day in the calendar: only what is on then.
    const day = lists.concerts.find((c) => !c.soldOut)!.date;
    const then = [...of('concert', 'konsert', { day }), ...of('show', 'teater', { day })];
    assert.ok(then.length && then.every((h) => (h.kind === 'concert' ? h.concert.date : h.at.date) === day));
    assert.ok(of('festival', 'festival', { day }).every((h) => compareISO(h.festival.start!, day) <= 0));
  });

  it('puts the nearest first, and what is sold out last', () => {
    assert.equal(of('place', 'bowling')[0].place.town, 'Kristiansand');
    assert.equal(of('place', 'bowling', { home: 'Arendal' })[0].place.town, 'Arendal');
    assert.equal(of('food', 'pizza')[0].restaurant.town, 'Kristiansand');
    const [first, last] = of('concert', 'konsert', { concerts: [concert({ id: 'full', soldOut: true, date: '2027-01-05' }), concert()] });
    assert.deepEqual([first.concert.id, last.concert.id], ['c1', 'full']);
    assert.match(last.line, /^Utsolgt/);
  });

  it('knows the festivals, and who plays there', () => {
    assert.equal(of('festival', 'Bord på Palmesus')[0].festival.name, 'Palmesus');
    // Its own row instead of the general one.
    assert.ok(!search('Palmesus').some((h) => h.kind === 'kit'));
    const f = { ...lists.festivals.find((x) => x.name === 'Palmesus')!, lineup: ['Astrid S'] };
    assert.match(of('festival', 'Astrid S', { festivals: [f] })[0].line, /^Astrid S spiller/);
    // Lund is a part of town, and Petra Marklund somebody else.
    assert.deepEqual(of('festival', 'Lund', { festivals: [{ ...f, lineup: ['Petra Marklund'] }] }), []);
  });

  it('remembers what they have done', () => {
    const [again] = of('again', 'quiz', { earlier: [event()] });
    assert.equal(again.event.id, 'e1');
    assert.match(again.line, /Gjør igjen · sist fre 20\. nov/);
    assert.deepEqual(of('again', 'quiz', { earlier: [event({ activityType: 'festival' })] }), []);
  });

  it('is a short list with something of each kind', () => {
    const own = { earlier: [event({ title: 'Kino' })] };
    const first = search('Kino', own).slice(0, FIRST_HITS);
    assert.ok(new Set(first.map((h) => h.kind)).size >= 3);
    for (const t of ['konsert', 'tur', 'middag', 'Kino']) {
      const all = search(t, own);
      assert.ok(all.length <= 15, t);
      assert.equal(new Set(all.map((h) => h.key)).size, all.length, t);
    }
  });

  it('leaves everything with a place out when the plan has one', () => {
    for (const t of ['bowling', 'pizza', 'konsert', 'Palmesus', 'teater']) assert.ok(only('kit', 'idea')(kinds(t, { placed: true })), t);
  });

  it('has something for every activity and every kitchen there is a place for', () => {
    for (const a of ACTIVITIES) {
      if (a.id === 'other' || a.id === 'theatre' || !lists.places.some((p) => (p.activities as readonly string[]).includes(a.id))) continue;
      assert.ok(of('place', a.plan).length || CATALOG.some((i) => i.title === a.plan && i.where.every((w) => w === 'home')), a.plan);
    }
    for (const k of KITCHENS) if (k.id !== 'mixed') assert.ok(of('food', k.label.split(' ')[0]).length || k.label.startsWith('Norsk'), k.label);
  });
});

describe('what the plan is called', () => {
  const name = (kind: HitKind, text: string, over: Partial<PlanSearch> = {}) => search(text, over).find((h) => h.kind === kind)!.name;
  it('is what they have written, when it is more than a search', () => {
    for (const [kind, t] of [['place', 'Bowling med gutta'], ['food', 'Pizza med Ola'], ['place', 'Kino på fredag'], ['concert', 'Konsert med jentene']] as const) assert.equal(name(kind, t), null, t);
  });
  it('is the name of it, or the whole word, when it was only a search', () => {
    assert.equal(name('place', 'bow'), 'Bowling');
    assert.equal(name('place', 'aquar'), 'Aquarama');
    // A word they have written themselves isn't changed to another.
    assert.equal(name('place', 'hyttetur'), 'Hyttetur');
    assert.equal(name('place', 'søndagstur'), 'Søndagstur');
    assert.equal(name('food', 'thai kristiansand'), 'Thai');
    assert.equal(name('food', 'restaurant'), 'Restaurantbesøk');
    assert.equal(name('concert', 'karp', { concerts: [concert()] }), 'Karpe');
    // Halfway through a name with small words in it.
    assert.equal(name('show', 'karius og b', { shows: [show()] }), 'Karius og Baktus');
  });
});

describe('into the plan', () => {
  const people = { groupId: 'g9', memberIds: ['liv'], guestIds: ['g'], guestNames: ['Tor'] };
  const blank = { title: '', titleAuto: false, category: 'hangout', spontaneous: false, clearance: false, placeName: '', details: '', activityType: null, activityDetails: {}, picked: null, groupId: null, memberIds: [], guestIds: [], guestNames: [], source: 'new', fromCalendar: null, dateMode: 'poll', fixedDate: null, datePreset: false, optionDates: ['2027-01-09'], startTime: null, durationMinutes: null, timeHint: 'evening', price: null, placeOptions: null, suggested: false, coverImageUrl: 'a.jpg', coverTouched: false } as unknown as CreateDraft;
  const all = [
    ...of('place', 'Ansteins fyr'), ...of('place', 'bowling').slice(0, 1), ...of('food', 'thai').slice(0, 1),
    ...of('concert', 'karpe', { concerts: [concert()] }), ...of('show', 'karius', { shows: [show()] }), ...of('again', 'quiz', { earlier: [event()] }),
  ];

  it('never touches who comes along, or a day from the calendar', () => {
    assert.deepEqual(new Set(all.map((h) => h.kind)), new Set(['place', 'food', 'concert', 'show', 'again']));
    for (const h of all) {
      assert.ok(isPickable(h));
      const patch = pickPatch(h, { ...blank, ...people }, 'Mitt navn', 'b.jpg', 'me');
      for (const key of ['groupId', 'memberIds', 'guestIds', 'guestNames', 'saveAsGroup', 'groupName', 'source', 'fromCalendar', 'existingEventId']) assert.ok(!(key in patch), `${h.kind}: ${key}`);
      if (h.kind === 'place' || h.kind === 'food' || h.kind === 'again') for (const key of ['fixedDate', 'datePreset', 'dateMode', 'optionDates']) assert.ok(!(key in patch), `${h.kind}: ${key}`);
      // What «Fjern» puts back is everything that is changed.
      for (const key of Object.keys(patch)) assert.ok((PICK_FIELDS as readonly string[]).includes(key), `${h.kind}: ${key}`);
    }
  });

  it('fills in where, the link, and the day and the time when it has one', () => {
    const by = (kind: HitKind) => pickPatch(all.find((h) => h.kind === kind) as Extract<Hit, { kind: 'show' }>, blank, 'skrevet', 'b.jpg', 'me');
    const c = by('concert');
    assert.deepEqual([c.title, c.fixedDate, c.startTime, c.placeName, c.datePreset, c.suggested], ['Karpe', '2027-02-05', '20:00', 'Kilden, Konsertsalen, Kristiansand', true, true]);
    assert.match(c.details!, /https:\/\/kilden\.com\/k/);
    assert.equal(by('show').fixedDate, '2027-01-22');
    assert.match(by('food').details!, /https:/);
    const walk = all.find((h) => h.kind === 'place' && h.title === 'Ansteins fyr') as Extract<Hit, { kind: 'place' }>;
    assert.equal(kitOf(walk), 'hike');
    assert.equal(pickPatch(walk, blank, 'x', 'b.jpg').activityDetails!.goal, 'Ansteins fyr');
  });

  it('brings the same people when nobody is chosen yet', () => {
    const again = all.find((h) => h.kind === 'again') as Extract<Hit, { kind: 'again' }>;
    const patch = pickPatch(again, blank, 'quiz', 'quiz.jpg', 'me');
    assert.deepEqual([patch.title, patch.groupId, patch.memberIds, patch.guestIds, patch.placeName, patch.startTime], ['Quiz på Lund', 'g1', ['ola'], ['gjest'], 'Hos Per', '19:00']);
  });

  /** As the store does it, for something without steps of its own. */
  const picking = (h: Pickable, before: CreateDraft): CreateDraft => {
    const patch = pickPatch(h, before, before.title, 'b.jpg', 'me');
    const after = { ...before, ...patch };
    return { ...after, picked: { kind: h.kind, id: 'x', name: h.title, title: after.title, place: after.placeName, ...changedBy(before, after, patch) } };
  };
  const removing = (d: CreateDraft): CreateDraft => ({ ...d, ...unpicked(d) });

  it('puts everything back with «Fjern»', () => {
    for (const h of all) {
      assert.ok(isPickable(h));
      const before = { ...blank, title: 'karp', ...(h.kind === 'again' ? {} : people) } as CreateDraft;
      assert.deepEqual(removing(picking(h, before)), before, h.kind);
      // Also when the plan has been saved and opened again.
      assert.deepEqual(removing(JSON.parse(JSON.stringify(picking(h, before)))), before, h.kind);
    }
    assert.deepEqual(unpicked(blank), {});
  });

  it('keeps what they have changed since then', () => {
    for (const h of all) {
      assert.ok(isPickable(h));
      const later = { title: 'Nytt navn', coverImageUrl: 'min.jpg', memberIds: ['ola', 'kari'], dateMode: 'poll', fixedDate: null, optionDates: ['2027-03-06', '2027-03-07'], details: 'Ta med penger' } as Partial<CreateDraft>;
      const left = removing({ ...picking(h, blank), ...later });
      for (const [k, v] of Object.entries(later)) assert.deepEqual(left[k as keyof CreateDraft], v, `${h.kind}: ${k}`);
      assert.equal(left.placeName, '', h.kind);
      assert.equal(left.picked, null);
    }
    // Another day than the concert's is theirs, and stays a whole day.
    const c = all.find((h) => h.kind === 'concert') as Pickable;
    const moved = removing({ ...picking(c, blank), fixedDate: '2027-02-06' });
    assert.deepEqual([moved.dateMode, moved.fixedDate, moved.datePreset, moved.startTime], ['fixed', '2027-02-06', true, '20:00']);
  });

  it('takes the steps of an activity away with it', () => {
    const walk = all.find((h) => h.kind === 'place' && h.title === 'Ansteins fyr') as Pickable;
    const patch = pickPatch(walk, blank, 'x', 'b.jpg');
    const after = { ...blank, activityType: 'hike', bringItems: [{ label: 'Sekk' }], ...patch } as unknown as CreateDraft;
    const picked = { kind: 'place', id: 'x', name: 'Ansteins fyr', title: after.title, place: after.placeName, ...changedBy(blank, after, patch) } as const;
    const left = removing({ ...after, picked, activityDetails: { goal: 'Et annet sted' }, bringItems: [] } as CreateDraft);
    assert.deepEqual([left.activityType, left.activityDetails, left.bringItems], [null, {}, undefined]);
  });

  it('can move to another evening, and still be removed', () => {
    const h = all.find((x) => x.kind === 'show') as Extract<Hit, { kind: 'show' }>;
    const before = { ...blank, title: 'kar', ...people } as CreateDraft;
    const [, second] = h.show.dates;
    const moved = { ...picking(h, before), ...otherEvening(picking(h, before), h.show, second) };
    assert.deepEqual([moved.fixedDate, moved.startTime, moved.placeName], ['2027-01-23', '18:00', moved.picked!.place]);
    assert.deepEqual(removing(moved), before);
    // What they have written about it isn't written over.
    const own = { ...picking(h, before), details: 'Vi møtes utenfor' };
    assert.equal({ ...own, ...otherEvening(own, h.show, second) }.details, 'Vi møtes utenfor');
  });

  it('the end goes with the time: not on to a concert, back with «Fjern», and along when they do it again', () => {
    const c = all.find((h) => h.kind === 'concert') as Pickable;
    const before = { ...blank, title: 'karp', timeHint: 'exact', startTime: '19:00', durationMinutes: 180 } as CreateDraft;
    assert.equal(picking(c, before).durationMinutes, null);
    assert.deepEqual(removing(picking(c, before)), before);
    const [again] = of('again', 'quiz', { earlier: [event({ durationMinutes: 120 })] }) as Pickable[];
    assert.deepEqual([pickPatch(again, blank, 'quiz', 'q.jpg').startTime, pickPatch(again, blank, 'quiz', 'q.jpg').durationMinutes], ['19:00', 120]);
  });

  it('keeps the time of a day from the calendar', () => {
    const again = all.find((h) => h.kind === 'again') as Pickable;
    assert.ok(!('startTime' in pickPatch(again, { ...blank, datePreset: true, startTime: '12:00' }, 'quiz', 'q.jpg')));
    assert.equal(pickPatch(again, { ...blank, datePreset: true }, 'quiz', 'q.jpg').startTime, '19:00');
  });
});
