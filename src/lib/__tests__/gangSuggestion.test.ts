// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { Group, PlannerEvent } from '../../data/types';
import { CATALOG } from '../catalog.ts';
import { readConcerts, type CatalogConcert } from '../concertCatalog.ts';
import { addDays, weekday } from '../dates.ts';
import { ideaKey, placeKey } from '../done.ts';
import { gangSuggestions, homeTown, isWinter, suggestedDay, suggestionPlan, walkTowns, whoArranges, withoutWetWalks, type SuggestionInput } from '../gangSuggestion.ts';
import { isWalk, placeTitle, readPlaces } from '../placeCatalog.ts';
import type { CatalogShow } from '../showCatalog.ts';
import { COAST, isNear } from '../towns.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../public/data/${name}`, import.meta.url), 'utf8'));
const places = readPlaces(read('places-v1.json'))!.places;
const concerts = readConcerts(read('concerts-v1.json'))!.concerts;

const SATURDAY = '2027-01-09';
const person = (id: string) => ({ id, name: id });
const group = (n = 4) => ({ id: 'g1', name: 'Gjengen', members: ['me', 'ola', 'kari', 'per', 'liv', 'siri', 'tor', 'eva', 'jon', 'ida', 'mia', 'leo'].slice(0, n).map((id) => ({ ...person(id), isGuest: false })) }) as unknown as Group;
let made = 0;
const event = (over: Record<string, unknown> = {}) =>
  ({ id: `e${++made}`, title: 'Quiz', status: 'completed', groupId: 'g1', organizer: person('me'), selectedDate: '2026-11-20', location: null, members: ['me', 'ola', 'kari', 'per'].map((id) => ({ userId: id, person: person(id), status: 'attending' })), ...over }) as unknown as PlannerEvent;
const none = { has: () => false };
const dry = { date: SATURDAY, temp: 3, rain: 0, wind: 4 };
const input = (over: Partial<SuggestionInput> = {}): SuggestionInput => ({ group: group(), events: [], done: none, date: SATURDAY, home: 'Kristiansand', weather: dry, places, concerts, shows: [], ...over });
const show = (over: Partial<CatalogShow> = {}): CatalogShow => ({ id: 's1', title: 'Peer Gynt', about: '', venue: 'Kilden, Teatersalen', town: 'Kristiansand', kind: 'theatre', sport: null, dates: [{ date: SATURDAY, time: '19:00', soldOut: false }], start: SATURDAY, end: SATURDAY, month: '2027-01', ore: 45000, oreTo: null, age: null, ageAdvised: false, url: 'https://kilden.com/x', source: 'https://kilden.com/x', checked: '2026-12-27', ...over });

describe('the day', () => {
  it('is a Saturday with at least two days to spare', () => {
    for (let n = 0; n < 21; n++) {
      const today = addDays('2026-12-27', n);
      const day = suggestedDay([], 'me', today);
      assert.equal(weekday(day), 5, today);
      assert.ok(day >= addDays(today, 2) && day <= addDays(today, 8), `${today} → ${day}`);
    }
    assert.equal(suggestedDay([], 'me', '2027-01-07'), '2027-01-09'); // Thursday
    assert.equal(suggestedDay([], 'me', '2027-01-08'), '2027-01-16'); // Friday
  });

  it('moves on when you have something, also in the middle of a trip', () => {
    const at = (over: Record<string, unknown>) => event({ status: 'confirmed', ...over });
    assert.equal(suggestedDay([at({ selectedDate: SATURDAY })], 'me', '2027-01-05'), '2027-01-10');
    assert.equal(suggestedDay([at({ selectedDate: '2027-01-08', endDate: '2027-01-11' })], 'me', '2027-01-05'), '2027-01-16');
    // One you said no to, or that was called off, takes no day.
    assert.equal(suggestedDay([at({ selectedDate: SATURDAY, status: 'cancelled' })], 'me', '2027-01-05'), SATURDAY);
    assert.equal(suggestedDay([at({ selectedDate: SATURDAY, members: [{ userId: 'me', status: 'declined' }] })], 'me', '2027-01-05'), SATURDAY);
  });
});

describe('where', () => {
  it('is where the gang meets, then where you do, then Kristiansand', () => {
    const inTown = (town: string, over = {}) => event({ location: { name: `Et sted, ${town}` }, ...over });
    assert.equal(homeTown(group(), [inTown('Arendal'), inTown('Mandal', { groupId: null, members: [] }), inTown('Mandal', { groupId: null, members: [] })]), 'Arendal');
    assert.equal(homeTown(group(), [inTown('Mandal', { groupId: null, members: [] })]), 'Mandal');
    assert.equal(homeTown(group(), []), 'Kristiansand');
  });
});

describe('the suggestions', () => {
  it('begins with a walk on a dry day, at a time there is light', () => {
    const [first] = gangSuggestions(input());
    assert.equal(first.kind, 'walk');
    assert.equal(first.time, '11:00');
    assert.ok(first.what === 'place' && isWalk(first.place));
  });

  it('has no walk on a wet one', () => {
    const list = gangSuggestions(input({ weather: { ...dry, rain: 12 } }));
    assert.ok(list.length >= 4);
    assert.ok(list.every((s) => s.kind !== 'walk'));
  });

  it('has no walk where it rains, although it is dry at home', () => {
    const list = gangSuggestions(input());
    const away = walkTowns(list).find((t) => t !== 'Kristiansand')!;
    assert.ok(away, 'no walk in another town to try with');
    const left = withoutWetWalks(list, { Kristiansand: dry, [away]: { ...dry, rain: 8 } });
    assert.ok(left.length && left.length < list.length);
    assert.ok(left.every((s) => s.kind !== 'walk' || s.town !== away));
    // Nobody knows the weather there: no reason to take it away.
    assert.deepEqual(withoutWetWalks(list, {}), list);
  });
  it('does not begin with a walk in winter when nobody knows the weather', () => {
    const list = gangSuggestions(input({ weather: null }));
    assert.notEqual(list[0].kind, 'walk');
    assert.ok(list.some((s) => s.kind === 'walk'));
    // In summer it is what people do.
    assert.equal(gangSuggestions(input({ weather: null, date: '2027-06-19' }))[0].kind, 'walk');
  });

  it('only has easy walks by the sea in winter', () => {
    for (const home of COAST)
      for (const s of gangSuggestions(input({ home }))) {
        if (s.kind !== 'walk' || s.what !== 'place') continue;
        assert.ok(isWinter(s.date) && s.place.trip!.grade === 'easy' && s.place.trip!.mins![1] <= 180 && !s.place.activities.includes('summit'), s.title);
        assert.ok(COAST.some((t) => t === s.place.town), s.title);
      }
  });

  it('stays near, for every town and season', () => {
    for (const home of ['Kristiansand', 'Arendal', 'Mandal', 'Farsund', 'Hovden', 'Evje', 'Risør'] as const)
      for (const date of [SATURDAY, '2027-04-17', '2027-07-17', '2027-10-16']) {
        const list = gangSuggestions(input({ home, date }));
        assert.ok(list.length, `${home} ${date}`);
        for (const s of list) assert.ok(!s.town || isNear(s.town, home), `${home}: ${s.title}`);
        assert.equal(new Set(list.map((s) => s.key)).size, list.length, 'nothing twice');
      }
  });

  it('is the same for everyone in the gang all week, and another the next', () => {
    const names = (over: Partial<SuggestionInput> = {}) => gangSuggestions(input(over)).map((s) => s.key);
    assert.deepEqual(names(), names());
    assert.notDeepEqual(names(), names({ date: '2027-01-16' }));
  });

  it('leaves out what you have ticked and where the gang has had a plan', () => {
    const [first] = gangSuggestions(input());
    assert.ok(first.what === 'place');
    const without = (over: Partial<SuggestionInput>) => gangSuggestions(input(over)).every((s) => s.key !== first.key);
    assert.ok(without({ done: { has: (k: string) => k === placeKey(first.place) } }));
    assert.ok(without({ events: [event({ location: { name: placeTitle(first.place) } })] }));
    // As people write it themselves: without the town, in the name of the plan, with more around it.
    for (const over of [{ location: { name: first.place.name } }, { title: `Tur til ${first.place.name.toUpperCase()}!` }, { location: { name: `Parkeringen, ${first.place.name}` } }]) assert.ok(without({ events: [event(over)] }), JSON.stringify(over));
    // A plan that was called off is no visit.
    assert.ok(!without({ events: [event({ status: 'cancelled', location: { name: placeTitle(first.place) } })] }));
    const home = gangSuggestions(input()).find((s) => s.what === 'idea')!;
    assert.ok(gangSuggestions(input({ done: { has: (k) => k === ideaKey({ title: home.title }) } })).every((s) => s.key !== home.key));
    assert.ok(gangSuggestions(input({ events: [event({ title: home.title })] })).every((s) => s.key !== home.key));
  });

  it('knows how many they are', () => {
    for (const n of [2, 3, 6, 12])
      for (const s of gangSuggestions(input({ group: group(n), weather: null }))) {
        if (s.what === 'place') assert.ok((s.place.max ?? n) >= n && (s.place.min ?? n) <= n && s.place.booking !== 'group' && !s.place.age, `${n}: ${s.title}`);
        if (s.what === 'idea') assert.ok(s.idea.people[0] <= n && (s.idea.people[1] ?? n) >= n, `${n}: ${s.title}`);
      }
  });

  it('has what is on that evening, and not what is sold out, for children or for adults only', () => {
    const wet = { ...dry, rain: 9 };
    const has = (over: Partial<CatalogShow>) => gangSuggestions(input({ weather: wet, concerts: [], shows: [show(over)] })).some((s) => s.what === 'show');
    const [first] = gangSuggestions(input({ weather: wet, concerts: [], shows: [show()] }));
    assert.equal(first.facts, 'Teater · Kilden, Kristiansand · Fra 450\u00a0kr');
    assert.equal(first.time, '19:00');
    assert.ok(has({}));
    assert.ok(!has({ age: 18 }));
    assert.ok(!has({ kind: 'kids' }));
    assert.ok(!has({ town: 'Arendal' }));
    assert.ok(!has({ dates: [{ date: SATURDAY, time: '19:00', soldOut: true }] }));
    assert.ok(!has({ dates: [{ date: '2027-01-10', time: '19:00', soldOut: false }] }));
    // Without a time nobody can say when to meet.
    assert.ok(!has({ dates: [{ date: SATURDAY, time: '', soldOut: false }] }));
    const concert = { ...concerts[0], id: 'k1', date: SATURDAY, time: '20:00', soldOut: false, age: null, genre: 'pop', town: 'Kristiansand' } as CatalogConcert;
    assert.ok(gangSuggestions(input({ weather: wet, concerts: [concert] })).some((s) => s.key === 'k1'));
    assert.ok(!gangSuggestions(input({ weather: wet, concerts: [{ ...concert, age: 18 }] })).some((s) => s.key === 'k1'));
  });
});

describe('the plan from it', () => {
  it('has the place, the day and the time', () => {
    const [walk] = gangSuggestions(input());
    assert.ok(walk.what === 'place');
    const plan = suggestionPlan(walk);
    assert.equal(plan.date, SATURDAY);
    assert.equal(plan.time, '11:00');
    assert.equal(plan.place, placeTitle(walk.place).slice(0, 80));
    assert.ok(plan.title);
  });

  it('leaves the time open where nobody knows the hours', () => {
    const inside = gangSuggestions(input()).find((s) => s.kind === 'inside')!;
    assert.equal(suggestionPlan(inside).time, null);
  });

  it('is only a name for an idea, and an evening with a ticket for a show', () => {
    const home = gangSuggestions(input()).find((s) => s.what === 'idea')!;
    assert.ok(CATALOG.some((i) => i.title === suggestionPlan(home).title));
    assert.equal(suggestionPlan(home).place, '');
    const at = suggestionPlan(gangSuggestions(input({ weather: { ...dry, rain: 9 }, concerts: [], shows: [show()] }))[0]);
    assert.deepEqual([at.title, at.time, at.price?.amountOre, at.category], ['Peer Gynt', '19:00', 45000, 'concert']);
  });
});

describe('whose turn it is', () => {
  const by = (id: string, date: string, over = {}) => event({ organizer: person(id), selectedDate: date, ...over });
  const three = [by('ola', '2026-10-01'), by('ola', '2026-11-01'), by('ola', '2026-12-01')];
  it('is said when the last three had the same organizer', () => {
    assert.deepEqual(whoArranges(group(), three), { id: 'ola', name: 'ola' });
    assert.equal(whoArranges(group(), three.slice(1)), null);
    assert.equal(whoArranges(group(), [...three, by('kari', '2026-12-10')]), null);
    // An older one by someone else is history, and one that was called off never was.
    assert.ok(whoArranges(group(), [...three, by('kari', '2026-01-10')]));
    assert.ok(whoArranges(group(), [...three, by('kari', '2026-12-10', { status: 'cancelled' })]));
  });
  it('is nobody’s business when there are two of you', () => assert.equal(whoArranges(group(2), three), null));
});
