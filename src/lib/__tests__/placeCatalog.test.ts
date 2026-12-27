// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { ACTIVITY_TYPES } from '../activities.ts';
import { ideaByTitle } from '../catalog.ts';
import { linkParts } from '../linkParts.ts';
import {
  ACTIVITIES,
  activitiesIn,
  activitiesText,
  activityAt,
  inSeasonNow,
  newestPlaces,
  opensAgain,
  seasonNotice,
  PLACE_GROUPS,
  placePlan,
  placePrice,
  placesForIdea,
  placesInOrder,
  placeTitle,
  placeWhere,
  readPlaces,
  searchPlaces,
  seasonLabel,
  sizeText,
  isWalk,
  timeText,
  tripLine,
  wayText,
  type CatalogPlace,
  type PlaceActivity,
  factLine,
} from '../placeCatalog.ts';
import { ROUTE_LISTS } from '../routes.ts';

type Raw = Record<string, unknown> & { id: string; name: string; town: string; activities: string[]; url: string };
const file = JSON.parse(readFileSync(new URL('../../../public/data/places-v1.json', import.meta.url), 'utf8')) as { version: number; updated: string; places: Raw[] };
const all = readPlaces(file)!.places;
/** The towns and villages the filter may show: one name each, the same as for the festivals and the concerts. */
const TOWNS = ['Risør', 'Gjerstad', 'Vegårshei', 'Tvedestrand', 'Åmli', 'Arendal', 'Froland', 'Grimstad', 'Lillesand', 'Birkenes', 'Iveland', 'Evje', 'Bygland', 'Valle', 'Hovden', 'Bykle', 'Kristiansand', 'Vennesla', 'Mandal', 'Lindesnes', 'Marnardal', 'Åseral', 'Lyngdal', 'Hægebostad', 'Farsund', 'Kvinesdal', 'Flekkefjord', 'Sirdal'];
const KEYS = ['id', 'name', 'town', 'address', 'activities', 'months', 'season', 'kr', 'per', 'priceNote', 'age', 'booking', 'min', 'max', 'km', 'way', 'up', 'mins', 'grade', 'guide', 'top', 'note', 'url', 'source', 'checked'];

/** As with the festivals: what is in the file goes straight to phones, so a mistake in it has to stop here. */
describe('the file with places', () => {
  it('is read as it stands: nothing in it is left out', () => {
    assert.equal(file.version, 1);
    assert.equal(all.length, file.places.length);
    for (const raw of file.places) {
      const p = all.find((x) => x.id === raw.id)!;
      assert.deepEqual(Object.keys(raw).filter((k) => !KEYS.includes(k)), [], `${raw.id}: keys`);
      assert.deepEqual(p.activities, raw.activities, `${raw.id}: activities`);
      assert.deepEqual(p.months, raw.months ?? null, `${raw.id}: months`);
      assert.ok(raw.season === undefined || (raw.season === 'ask' && !raw.months), `${raw.id}: season`);
      assert.equal(p.ore, raw.kr === undefined ? null : (raw.kr as number) * 100, `${raw.id}: kr`);
      assert.equal(p.per, raw.per ?? 'person', `${raw.id}: per`);
      assert.equal(p.age, raw.age ?? null, `${raw.id}: age`);
      assert.equal(p.booking, raw.booking ?? null, `${raw.id}: booking`);
      assert.equal(p.min, raw.min ?? null, `${raw.id}: min`);
      assert.equal(p.max, raw.max ?? null, `${raw.id}: max`);
      const { km, way, up, mins, grade, guide } = raw as Record<string, unknown>;
      const trip = { km: km ?? null, way: way ?? null, up: up ?? null, mins: mins === undefined ? null : Array.isArray(mins) ? mins : [mins, mins], grade: grade ?? null, guide: guide ?? null };
      assert.deepEqual(p.trip ?? { km: null, way: null, up: null, mins: null, grade: null, guide: null }, trip, `${raw.id}: the walk`);
      assert.equal(p.top, raw.top ?? '', `${raw.id}: top`);
      assert.equal(p.source, raw.source, `${raw.id}: source`);
      assert.equal(p.checked, raw.checked, `${raw.id}: checked`);
    }
  });

  it('says it briefly, in a town the filter knows, and never as an advert', () => {
    const names = new Set<string>();
    for (const p of all) {
      assert.ok(TOWNS.includes(p.town), `${p.id}: ${p.town}`);
      assert.ok(p.name.length <= 60, `${p.id}: ${p.name}`);
      assert.ok(p.note.length <= 160 && p.priceNote.length <= 100, `${p.id}: ${p.note.length} and ${p.priceNote.length} characters`);
      assert.ok(!/!|&amp;|&#/.test(`${p.name}${p.note}${p.priceNote}${p.address}`), p.id);
      if (p.note) assert.match(p.note, /^[A-ZÆØÅ0-9«].*\.$/, `${p.id}: ${p.note}`);
      assert.ok(p.top.length <= 60 && !/[.!]$/.test(p.top), `${p.id}: ${p.top}`);
      // A page of its own has this address: steder/turer.tsx.
      assert.ok(!ROUTE_LISTS.some((l) => l.id === p.id), p.id);
      if (p.priceNote) assert.ok(p.ore !== null, `${p.id}: a note on a price that isn't there`);
      assert.ok(!p.address.includes(p.town) || p.address.startsWith(p.town), `${p.id}: the town is added to «${p.address}»`);
      assert.ok(p.checked <= file.updated, `${p.id}: checked`);
      const key = `${p.name.toLowerCase()}·${p.town}`;
      assert.ok(!names.has(key), key);
      names.add(key);
    }
  });

  it('has figures on the walks that can be true', () => {
    for (const p of all.filter((x) => x.trip)) {
      const { km, way, up, mins } = p.trip!;
      assert.ok(isWalk(p) || p.activities.includes('via_ferrata'), `${p.id}: figures, but nowhere to walk`);
      assert.ok(way === null || km !== null, `${p.id}: which way, but not how far`);
      // Between one and seven kilometres an hour, breaks and all, and never steeper than a wall.
      if (km && mins) assert.ok(km / (mins[1] / 60) >= 0.5 && km / (mins[0] / 60) <= 7, `${p.id}: ${km} km in ${mins} minutes`);
      if (km && up && isWalk(p)) assert.ok(up / (km * 1000) < 0.5, `${p.id}: ${up} metres up in ${km} km`);
    }
    for (const p of all.filter((x) => x.top)) assert.ok(isWalk(p) && p.trip?.grade, `${p.id}: one to do first, without a grade`);
  });

  it('gives a plan that fits in one, with a link that can be tapped', () => {
    for (const p of all)
      for (const a of p.activities) {
        const plan = placePlan(p, a);
        assert.ok(plan.title && plan.title.length <= 80 && plan.place.length <= 80 && plan.details.length <= 1000, p.id);
        assert.deepEqual(linkParts(plan.details).filter((x) => x.url).map((x) => x.url), [p.url], p.id);
      }
  });
});

describe('the activities', () => {
  it('belong to a group, and use the names Oppdag has', () => {
    assert.equal(new Set(ACTIVITIES.map((a) => a.id)).size, ACTIVITIES.length);
    for (const a of ACTIVITIES as readonly PlaceActivity[]) {
      assert.ok(PLACE_GROUPS.some((g) => g.id === a.group), a.id);
      if (a.kit) assert.ok(ACTIVITY_TYPES[a.kit], a.id);
      for (const title of a.ideas ?? []) assert.ok(ideaByTitle(title), `${a.id}: ${title}`);
    }
    // «Se alle» from an idea opens the list with one group chosen.
    for (const title of new Set((ACTIVITIES as readonly PlaceActivity[]).flatMap((a) => a.ideas ?? []))) {
      const groups = new Set((ACTIVITIES as readonly PlaceActivity[]).filter((a) => a.ideas?.includes(title)).map((a) => a.group));
      assert.equal(groups.size, 1, title);
    }
  });
});

const raw = (over: Record<string, unknown> = {}) => ({ id: 'bowlinghuset', name: 'Bowlinghuset', town: 'Mandal', address: 'Storgata 1', activities: ['bowling', 'billiards'], kr: 300, per: 'hour', url: 'https://eksempel.no/bowling', source: 'https://eksempel.no', checked: '2026-12-27', ...over });
const read = (...places: unknown[]) => readPlaces({ version: 1, updated: '2026-12-27', places })?.places ?? [];
const place = (over: Record<string, unknown> = {}): CatalogPlace => read(raw(over))[0];

describe('reading', () => {
  it('leaves out what it does not understand, and keeps the rest', () => {
    assert.equal(readPlaces('<html>'), null);
    assert.equal(readPlaces({ version: 2, updated: '2026-12-27', places: [raw()] }), null);
    assert.equal(readPlaces({ version: 1, updated: '2026-12-27', places: [] }), null);
    assert.deepEqual(read(raw({ name: '' }), raw({ url: 'http://eksempel.no' }), raw({ activities: ['romferge'] }), raw({ id: 'Med Mellomrom' }), null, 7), []);
    // An activity a newer file has: the place stays, with what this app knows.
    assert.deepEqual(place({ activities: ['romferge', 'bowling', 'bowling'] }).activities, ['bowling']);
    assert.equal(read(raw(), raw()).length, 1);
    const odd = place({ kr: '300', per: 'måned', months: [0, 13], age: -1, booking: 'kanskje', min: 2.5, source: 'x', checked: 'i går' });
    assert.deepEqual([odd.ore, odd.per, odd.months, odd.age, odd.booking, odd.min, odd.source, odd.checked], [null, 'person', null, null, null, null, odd.url, '']);
  });

  it('takes the newest file, but not one from the future', () => {
    const of = (updated: string) => ({ updated, places: [place()] });
    const bundled = of('2026-12-27');
    assert.equal(newestPlaces(bundled, null, '2026-12-28'), bundled);
    assert.equal(newestPlaces(bundled, of('2026-12-01'), '2026-12-28'), bundled);
    assert.equal(newestPlaces(bundled, of('2028-01-01'), '2027-01-02'), bundled);
    assert.equal(newestPlaces(bundled, of('2027-01-02'), '2027-01-02').updated, '2027-01-02');
  });
});

describe('what a place says', () => {
  it('knows the season, also across new year', () => {
    const summer = place({ months: [5, 9] });
    assert.deepEqual(['2027-04-30', '2027-05-01', '2027-09-30', '2027-10-01'].map((d) => inSeasonNow(summer, d)), [false, true, true, false]);
    assert.deepEqual([seasonLabel(summer), opensAgain(summer, '2026-12-27'), opensAgain(summer, '2027-06-01')], ['Mai–september', 'Åpner i mai', null]);
    const winter = place({ months: [11, 4] });
    assert.deepEqual(['2026-12-27', '2027-04-30', '2027-05-01', '2027-10-31'].map((d) => inSeasonNow(winter, d)), [true, true, false, false]);
    assert.equal(opensAgain(winter, '2027-07-01'), 'Åpner i november');
    assert.equal(seasonLabel(place({ months: [7, 7] })), 'Juli');
    assert.deepEqual([seasonLabel(place()), inSeasonNow(place(), '2026-12-27'), seasonNotice(place(), '2026-12-27')], [null, true, null]);
    // Closed for a part of the year, and nobody knows when: never called open, and never said to open in a month.
    const unsure = place({ season: 'ask' });
    assert.deepEqual([seasonLabel(unsure), inSeasonNow(unsure, '2027-07-01'), opensAgain(unsure, '2027-07-01'), seasonNotice(unsure, '2027-07-01')], [null, false, null, 'Sjekk sesongen']);
    assert.deepEqual([place({ season: 'ask', months: [5, 9] }).askSeason, place({ season: 'kanskje' }).askSeason], [false, false]);
    assert.equal(seasonNotice(summer, '2026-12-27'), 'Åpner i mai');
  });

  it('says what it costs, for whom', () => {
    const price = (kr: unknown, per?: string) => placePrice(place({ kr, per }))?.replace(/\s/g, ' ');
    assert.deepEqual([price(150), price(400, 'hour'), price(900, 'day'), price(2500, 'group'), price(0), price(undefined)], ['Fra 150 kr', 'Fra 400 kr timen', 'Fra 900 kr dagen', 'Fra 2 500 kr for gruppen', 'Gratis', undefined]);
    const size = (min?: number, max?: number) => sizeText(place({ min, max }));
    assert.deepEqual([size(6), size(undefined, 8), size(2, 6), size(4, 4), size(1), size()], ['Minst 6 stykker', 'Høyst 8 stykker', '2–6 stykker', '4 stykker', null, null]);
  });

  it('names what you can do there, and where it is', () => {
    const text = (...activities: string[]) => activitiesText(place({ activities }));
    assert.deepEqual(
      [text('bowling'), text('bowling', 'billiards'), text('bowling', 'shuffleboard', 'minigolf'), text('bowling', 'shuffleboard', 'minigolf', 'darts'), text('paddling', 'vr'), text('gokart', 'other'), text('other')],
      ['Bowling', 'Bowling og biljard', 'Bowling, shuffleboard og minigolf', 'Bowling, shuffleboard og 2 ting til', 'Kajakk, kano og SUP, VR og simulator', 'Gokart', 'Annet'],
    );
    assert.deepEqual([placeWhere(place()), placeWhere(place({ address: '' }))], ['Storgata 1, Mandal', 'Mandal']);
    assert.deepEqual([placeTitle(place()), placeTitle(place({ name: 'Mandal bowling' }))], ['Bowlinghuset, Mandal', 'Mandal bowling']);
  });
});

describe('finding one', () => {
  const [bowling, sauna, park, kart] = [
    place(),
    place({ address: '', id: 'badstua', name: 'Fjordbadstua', activities: ['sauna'], town: 'Risør' }),
    place({ address: '', id: 'toppen', name: 'Toppen', activities: ['climbing_park', 'zipline'], town: 'Evje', months: [5, 9] }),
    place({ address: '', id: 'kartbanen', name: 'Kartbanen', activities: ['gokart', 'paintball', 'lasertag'], town: 'Evje' }),
  ];
  const some = [bowling, sauna, park, kart];

  it('by name, town, activity and the other words for it', () => {
    const hits = (q: string) => searchPlaces(some, q).map((p) => p.id);
    assert.deepEqual([hits('bowling'), hits('risør'), hits('badstu'), hits('sauna'), hits('klatring'), hits('gokart evje'), hits('storgata')], [['bowlinghuset'], ['badstua'], ['badstua'], ['badstua'], ['toppen'], ['kartbanen'], ['bowlinghuset']]);
    assert.deepEqual([hits(''), hits('romferge'), hits('gokart risør')], [[], [], []]);
  });

  it('open ones first, then the town with the most', () => {
    assert.deepEqual(placesInOrder(some, '2026-12-27').map((p) => p.id), ['kartbanen', 'bowlinghuset', 'badstua', 'toppen']);
    assert.deepEqual(placesInOrder(some, '2027-06-01').map((p) => p.id), ['kartbanen', 'toppen', 'bowlinghuset', 'badstua']);
  });

  it('from an idea in Oppdag', () => {
    const ids = (title: string) => placesForIdea(some, title, '2026-12-27').places.map((p) => p.id);
    assert.deepEqual([ids('Bowling'), ids('Paintball'), ids('Klatrepark'), ids('Tacokveld'), ids('')], [['bowlinghuset'], ['kartbanen'], ['toppen'], [], []]);
    assert.deepEqual(placesForIdea(some, 'Paintball', '2026-12-27').activities, ['paintball', 'lasertag']);
    assert.deepEqual([activityAt(kart, ['lasertag']), activityAt(kart, ['bowling']), activityAt(kart)], ['lasertag', 'gokart', 'gokart']);
    assert.deepEqual(activitiesIn([bowling, kart]).map((x) => `${x.activity.id} ${x.count}`), ['gokart 1', 'paintball 1', 'lasertag 1', 'bowling 1', 'billiards 1']);
  });
});

describe('a plan from a place', () => {
  it('has the activity, the place and the link, and no sum', () => {
    const plan = placePlan(place({ priceNote: 'En bane, for alle som spiller.', booking: 'book' }), 'bowling');
    assert.deepEqual({ ...plan, details: plan.details.replace(/ /g, ' ') }, { title: 'Bowling', kit: null, fields: {}, place: 'Bowlinghuset, Mandal', details: 'Fra 300 kr timen (en bane, for alle som spiller). Må bestilles. Åpningstider og mer: https://eksempel.no/bowling' });
    assert.equal(placePlan(place({ kr: undefined }), 'billiards').details, 'Åpningstider og mer: https://eksempel.no/bowling');
    assert.deepEqual([placePlan(place({ activities: ['padel'] }), 'padel').kit, placePlan(place({ activities: ['cinema'] }), 'cinema').kit, placePlan(place({ activities: ['sauna'] }), 'sauna').kit], ['racket', 'cinema', null]);
    // Something without a word of its own is called what the place is called.
    assert.equal(placePlan(place({ activities: ['other'] }), 'other').title, 'Bowlinghuset');
  });
});

describe('a walk', () => {
  const walk = (over: Record<string, unknown> = {}) => place({ activities: ['summit'], kr: undefined, per: undefined, km: 6.3, way: 'back', up: 429, mins: 180, grade: 'hard', months: [4, 10], url: 'https://eksempel.no/tur', ...over });

  it('says how far, how long and how steep', () => {
    assert.equal(tripLine(walk()), '6,3 km · 3 timer · Krevende');
    assert.equal(tripLine(walk({ way: 'one', mins: 90, grade: 'expert' })), '6,3 km én vei · 1 time og 30 min · Ekstra krevende');
    assert.equal(tripLine(place()), '');
    assert.equal(factLine(walk({ town: 'Valle', mins: 90 })), 'Valle · 6,3\u00a0km · 1\u00a0time og 30\u00a0min · Krevende');
    assert.equal(tripLine(place({ activities: ['via_ferrata'], mins: 120, grade: 'easy' })), '2 timer · For nybegynnere');
    assert.equal(placePlan(place({ activities: ['via_ferrata'], grade: 'easy' }), 'via_ferrata').fields.level, undefined);
    assert.deepEqual([walk({ way: 'round', km: 4 }), walk(), walk({ way: 'one' }), walk({ km: undefined, way: undefined })].map((p) => wayText(p.trip!)), ['Rundtur på 4 km', '6,3 km tur og retur', '6,3 km én vei', null]);
    assert.deepEqual([40, 60, 120, [20, 30], [90, 120], [180, 300]].map((mins) => timeText(walk({ mins }).trip!)), ['40 min', '1 time', '2 timer', '20–30 min', '1,5–2 timer', '3–5 timer']);
  });

  it('leaves out figures it does not understand', () => {
    assert.deepEqual(walk({ km: '6', way: 'opp', up: -3, mins: [90, 20], grade: 'svart', guide: 'kanskje' }).trip, null);
    assert.deepEqual(walk({ km: 0, up: 1.5, mins: 'lenge' }).trip, { km: null, way: 'back', up: null, mins: null, grade: 'hard', guide: null });
  });

  it('is never closed, only better at some times of the year', () => {
    assert.deepEqual([seasonNotice(walk(), '2026-12-27'), seasonNotice(walk(), '2027-05-01')], ['Best fra april', null]);
    assert.equal(seasonNotice(place({ activities: ['via_ferrata'], months: [5, 10] }), '2026-12-27'), 'Åpner i mai');
  });

  it('fills in the steps for a walk, and names no price or opening hours', () => {
    const plan = placePlan(walk({ kr: 0 }), 'summit');
    assert.deepEqual(plan, { title: 'Fjelltur', kit: 'hike', fields: { goal: 'Bowlinghuset', distance: '6,3', climb: '429', level: 'Krevende' }, place: 'Bowlinghuset, Mandal', details: 'Kart og beskrivelse: https://eksempel.no/tur' });
    // Every field is one the steps have.
    const hike = ACTIVITY_TYPES.hike as unknown as { kit: { fields: { key: string; options?: string[] }[] } };
    const climb = placePlan(place({ activities: ['via_ferrata'], grade: 'expert' }), 'via_ferrata');
    assert.deepEqual([climb.title, climb.kit, climb.fields.level], ['Via ferrata', 'hike', 'Krevende']);
    assert.match(climb.fields.gear, /slynge, hjelm/);
    for (const [k, v] of [...Object.entries(plan.fields), ...Object.entries(climb.fields)]) {
      const field = hike.kit.fields.find((f) => f.key === k);
      assert.ok(field && (!field.options || field.options.includes(v)), k);
    }
    assert.equal(activitiesText(walk({ activities: ['summit', 'coast'] })), 'Fjelltur og kysttur');
  });
});
