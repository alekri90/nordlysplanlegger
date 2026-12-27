// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { ideaByTitle } from '../catalog.ts';
import { linkParts } from '../linkParts.ts';
import { oneParam } from '../oneParam.ts';
import {
  chooseWhere,
  FEATURES,
  fits,
  IDEA_WISHES,
  ideaParams,
  inOrder,
  KINDS,
  KITCHENS,
  kitchensAsked,
  kitchensIn,
  kitchensText,
  LEVELS,
  MAX_VOTE,
  MEALS,
  mealsText,
  mentionShort,
  mentionsNow,
  mentionText,
  NO_WISHES,
  partOfTown,
  praise,
  readKind,
  readKitchens,
  readMeal,
  readRestaurants,
  restaurantPlan,
  restaurantsForIdea,
  searchRestaurants,
  similar,
  whereIn,
  type Restaurant,
  type Wishes,
} from '../restaurantCatalog.ts';

type Raw = Record<string, unknown> & { id: string; name: string; town: string; kitchens: string[]; url: string; mentions?: { kind: string; by: string; url: string; dice?: number }[] };
const file = JSON.parse(readFileSync(new URL('../../../public/data/restaurants-v1.json', import.meta.url), 'utf8')) as { version: number; updated: string; restaurants: Raw[] };
const all = readRestaurants(file)!.restaurants;
const TOWNS = ['Kristiansand', 'Vennesla', 'Birkenes', 'Lillesand', 'Grimstad', 'Arendal', 'Mandal', 'Lindesnes'];
const AREAS = ['Kvadraturen', 'Fiskebrygga og Kanalbyen', 'Lund', 'Vågsbygd', 'Søgne', 'Sørlandsparken', 'Randesund', 'Grim', 'Tveit og Hamresanden'];
const KEYS = ['id', 'name', 'town', 'area', 'address', 'kind', 'kitchens', 'meals', 'features', 'level', 'max', 'age', 'months', 'season', 'note', 'mentions', 'url', 'book', 'source', 'checked'];

/** What is in the file goes straight to phones, so a mistake in it has to stop here. */
describe('the file with restaurants', () => {
  it('is read as it stands: nothing in it is left out', () => {
    assert.equal(file.version, 1);
    assert.equal(all.length, file.restaurants.length);
    for (const raw of file.restaurants) {
      const r = all.find((x) => x.id === raw.id)!;
      assert.deepEqual(Object.keys(raw).filter((k) => !KEYS.includes(k)), [], `${raw.id}: keys`);
      assert.deepEqual(r.kitchens, raw.kitchens, `${raw.id}: kitchens`);
      assert.deepEqual([...r.meals].sort(), [...((raw.meals as string[]) ?? [])].sort(), `${raw.id}: meals`);
      assert.deepEqual([...r.features].sort(), [...((raw.features as string[]) ?? [])].sort(), `${raw.id}: features`);
      assert.equal(r.level, raw.level ?? null, `${raw.id}: level`);
      assert.equal(r.max, raw.max ?? null, `${raw.id}: max`);
      assert.equal(r.age, raw.age ?? null, `${raw.id}: age`);
      assert.deepEqual(r.months, raw.months ?? null, `${raw.id}: months`);
      assert.equal(r.book, raw.book ?? null, `${raw.id}: book`);
      assert.equal(r.source, raw.source, `${raw.id}: source`);
      assert.equal(r.checked, raw.checked, `${raw.id}: checked`);
      assert.equal(r.mentions.length, raw.mentions?.length ?? 0, `${raw.id}: mentions`);
    }
  });

  it('says it briefly, in a place the filter knows, and never as an advert', () => {
    const names = new Set<string>();
    for (const r of all) {
      assert.ok(TOWNS.includes(r.town), `${r.id}: ${r.town}`);
      assert.ok(r.town === 'Kristiansand' ? AREAS.includes(r.area) : !r.area, `${r.id}: ${r.area}`);
      assert.ok(r.name.length <= 50, `${r.id}: ${r.name}`);
      assert.ok(r.note.length > 0 && r.note.length <= 140, `${r.id}: ${r.note.length} characters`);
      assert.ok(!/!|&amp;|&#|\b\d{4} [A-ZÆØÅ]/.test(`${r.name}${r.note}${r.address}`), `${r.id}: ${r.address}`);
      assert.match(r.note, /^[A-ZÆØÅ0-9«].*\.$/, `${r.id}: ${r.note}`);
      assert.ok(r.kitchens.length <= 4, r.id);
      assert.ok(!r.address.split(/[ ,]+/).includes(r.town), `${r.id}: the town is added to «${r.address}»`);
      assert.ok(r.checked && r.checked <= file.updated, `${r.id}: checked`);
      const key = `${r.name.toLowerCase()}·${r.address.toLowerCase()}·${r.town}`;
      assert.ok(!names.has(key), key);
      names.add(key);
    }
  });

  it('has a source for each recommendation, and none of what the newspapers wrote', () => {
    for (const r of all)
      for (const m of r.mentions) {
        assert.ok(mentionText(m).length <= 90, `${r.id}: ${mentionText(m)}`);
        assert.ok(m.year >= 2023 && m.year <= 2027, `${r.id}: ${m.year}`);
      }
    // A review without its score is no recommendation.
    for (const r of all.filter((x) => praise(x, file.updated).length)) assert.ok(praise(r, file.updated).every((m) => m.kind !== 'review' || m.dice! >= 5), r.id);
  });

  it('gives a plan that fits in one, with a link that can be tapped', () => {
    for (const r of all) {
      const plan = restaurantPlan([r]);
      assert.ok(plan.title && plan.places[0].length <= 80 && plan.details.length <= 1000, r.id);
      assert.deepEqual(linkParts(plan.details).filter((x) => x.url).map((x) => x.url), [r.url], r.id);
    }
    const six = restaurantPlan([...all].sort((a, b) => b.url.length - a.url.length).slice(0, MAX_VOTE));
    assert.ok(six.details.length <= 1000, `${six.details.length}`);
  });
});

const raw = (over: Record<string, unknown> = {}) => ({ id: 'sjoen', name: 'Sjøen', town: 'Kristiansand', area: 'Kvadraturen', address: 'Storgata 1', kind: 'restaurant', kitchens: ['seafood', 'nordic'], meals: ['dinner', 'lunch'], features: ['sea', 'outdoor'], level: 3, note: 'Fisk ved brygga.', url: 'https://eksempel.no', source: 'https://eksempel.no', checked: '2026-12-27', ...over });
const read = (...restaurants: unknown[]) => readRestaurants({ version: 1, updated: '2026-12-27', restaurants })?.restaurants ?? [];
const spot = (over: Record<string, unknown> = {}): Restaurant => read(raw(over))[0];
const guide = (over: Record<string, unknown> = {}) => ({ kind: 'guide', by: 'Guiden', what: 'Én stjerne', year: 2026, url: 'https://eksempel.no/guide', ...over });
const review = (dice?: number, year = 2026) => ({ kind: 'review', by: 'Avisen', dice, year, url: 'https://eksempel.no/test' });
const TODAY = '2026-12-27';

describe('reading', () => {
  it('leaves out what it does not understand, and keeps the rest', () => {
    assert.equal(readRestaurants('<html>'), null);
    assert.equal(readRestaurants({ version: 2, updated: TODAY, restaurants: [raw()] }), null);
    assert.equal(readRestaurants({ version: 1, updated: TODAY, restaurants: [] }), null);
    assert.deepEqual(read(raw({ name: '' }), raw({ url: 'http://eksempel.no' }), raw({ kitchens: ['romfergemat'] }), raw({ kind: 'romstasjon' }), raw({ id: 'Med Mellomrom' }), null, 7), []);
    assert.equal(read(raw(), raw()).length, 1);
    // A kitchen a newer file has: the restaurant stays, with what this app knows.
    assert.deepEqual(spot({ kitchens: ['romfergemat', 'pizza', 'pizza'] }).kitchens, ['pizza']);
    const odd = spot({ meals: ['nattmat', 'dinner'], features: ['måneskinn', 'sea'], level: 7, max: '12', age: -1, months: [0, 13], book: 'ring oss', source: 'x', checked: 'i går', mentions: [guide({ what: '' }), review(9), { kind: 'rykte', by: 'Noen', year: 2026, url: 'https://eksempel.no' }, null] });
    assert.deepEqual([odd.meals, odd.features, odd.level, odd.max, odd.age, odd.months, odd.book, odd.source, odd.checked], [['dinner'], ['sea'], null, null, null, null, null, odd.url, '']);
    assert.deepEqual(odd.mentions.map((m) => [m.kind, m.dice]), [['review', null]]);
  });

  it('knows the choices in an address, and nothing else', () => {
    assert.deepEqual([readKitchens('pizza,sushi,romfergemat'), readKitchens(undefined), readMeal('brunch'), readMeal('nattmat'), readKind('cafe'), readKind(undefined)], [['pizza', 'sushi'], [], 'brunch', null, 'cafe', null]);
    for (const list of [KITCHENS, MEALS, KINDS, FEATURES, LEVELS] as { id: string | number }[][]) assert.equal(new Set(list.map((x) => x.id)).size, list.length);
  });
});

describe('recommended', () => {
  it('a guide, a five or a six, or a tip: not only that a newspaper has been there', () => {
    const who = (...mentions: unknown[]) => praise(spot({ mentions }), TODAY).map(mentionText);
    assert.deepEqual(who(guide()), ['Én stjerne i Guiden 2026']);
    assert.deepEqual([who(review(5)), who(review(4)), who(review())], [['Terningkast 5 i Avisen 2026'], [], []]);
    assert.deepEqual(who({ kind: 'tip', by: 'Bybladet', what: 'Den beste kaffen', year: 2025, url: 'https://eksempel.no/tips' }), ['Tips fra Bybladet: den beste kaffen']);
    assert.deepEqual(mentionsNow(spot({ mentions: [review(4), review()] }), TODAY).map(mentionText), ['Terningkast 4 i Avisen 2026', 'Anmeldt i Avisen 2026']);
    // The weightiest first, whatever the order in the file.
    assert.deepEqual(who(review(5), guide(), review(6, 2025)), ['Én stjerne i Guiden 2026', 'Terningkast 6 i Avisen 2025', 'Terningkast 5 i Avisen 2026']);
    assert.deepEqual([guide(), review(5), review()].map((m) => mentionShort(spot({ mentions: [m] }).mentions[0])), ['Én stjerne, Guiden', 'Terningkast 5', 'Anmeldt']);
  });

  it('grows old by itself: a guide after a year, a review after three', () => {
    const r = spot({ mentions: [guide({ year: 2026 }), review(6, 2024)] });
    assert.deepEqual(['2027-12-31', '2028-01-01'].map((d) => praise(r, d).map((m) => m.kind)), [['guide', 'review'], []]);
    assert.deepEqual(praise(r, '2027-01-01').length, 2);
  });
});

describe('what it says', () => {
  it('names the kitchens, the meals and where it is', () => {
    const text = (...kitchens: string[]) => kitchensText(spot({ kitchens }));
    assert.deepEqual([text('pizza'), text('pizza', 'burger'), text('seafood', 'nordic'), text('pizza', 'italian', 'burger', 'sushi')], ['Pizza', 'Pizza og burger', 'Sjømat, norsk og nordisk', 'Pizza, italiensk og burger']);
    assert.deepEqual([mealsText(spot()), mealsText(spot({ meals: ['brunch'] })), mealsText(spot({ meals: [] }))], ['Lunsj og middag', 'Brunsj', '']);
    assert.deepEqual([partOfTown(spot()), partOfTown(spot({ area: undefined, town: 'Mandal' }))], ['Kvadraturen, Kristiansand', 'Mandal']);
  });
});

describe('finding one', () => {
  const sea = spot({ mentions: [guide()] });
  const pizza = spot({ id: 'ovnen', name: 'Ovnen', kitchens: ['pizza', 'italian'], features: ['room', 'kids'], level: 2, area: 'Lund', address: 'Elvegata 2' });
  const cafe = spot({ id: 'koppen', name: 'Koppen', town: 'Arendal', area: undefined, address: 'Torvet 3', kind: 'cafe', kitchens: ['cafe', 'bakery'], meals: ['breakfast', 'lunch'], features: ['outdoor'], level: 1 });
  const pub = spot({ id: 'ankeret', name: 'Ankeret', town: 'Mandal', area: undefined, address: 'Brygga 4', kind: 'bar', kitchens: ['burger', 'pizza'], meals: ['dinner'], features: ['games', 'sea'], level: null });
  const summer = spot({ id: 'holmen', name: 'Holmen', town: 'Arendal', area: undefined, address: '', kitchens: ['seafood'], months: [6, 8] });
  const some = [sea, pizza, cafe, pub, summer];
  const ids = (list: Restaurant[]) => list.map((r) => r.id);
  const wish = (w: Partial<Wishes>) => ids(some.filter((r) => fits(r, { ...NO_WISHES, ...w }, TODAY)));

  it('by any of the kitchens, prices and towns, but with everything it must have', () => {
    assert.deepEqual(wish({}), ids(some));
    assert.deepEqual(wish({ kitchens: ['pizza', 'cafe'] }), ['ovnen', 'koppen', 'ankeret']);
    assert.deepEqual(wish({ where: ['Kvadraturen', 'Arendal'] }), ['sjoen', 'koppen', 'holmen']);
    assert.deepEqual(wish({ where: ['Kristiansand'] }), ['sjoen', 'ovnen']);
    assert.deepEqual(wish({ levels: [1, 2] }), ['ovnen', 'koppen']);
    assert.deepEqual([wish({ features: ['sea'] }), wish({ features: ['sea', 'games'] }), wish({ features: ['sea', 'kids'] })], [['sjoen', 'ankeret', 'holmen'], ['ankeret'], []]);
    assert.deepEqual([wish({ meals: ['breakfast'] }), wish({ kinds: ['bar'] }), wish({ praised: true })], [['koppen'], ['ankeret'], ['sjoen']]);
  });

  it('by name, town, address and what people call the food', () => {
    const hits = (q: string) => ids(searchRestaurants(some, q));
    assert.deepEqual([hits('sjøen'), hits('elvegata'), hits('arendal'), hits('fisk'), hits('pizza mandal'), hits('skalldyr arendal')], [['sjoen', 'ankeret', 'holmen'], ['ovnen'], ['koppen', 'holmen'], ['sjoen', 'holmen'], ['ankeret'], ['holmen']]);
    // «Bar» is a pub, not everything with a children's menu; «restaurant» is all of them.
    assert.deepEqual([hits('bar'), hits('restaurant'), hits('spise i arendal'), hits('romfergemat'), hits('')], [['ankeret'], ids(some), ['koppen', 'holmen'], [], []]);
    assert.deepEqual([kitchensAsked('thai'), kitchensAsked('kebab i Arendal'), kitchensAsked('Sjøen')], [['asian'], ['middle_east'], []]);
  });

  it('what it is known for first, then the recommended, and the closed ones last', () => {
    assert.deepEqual(ids(inOrder(some, NO_WISHES, TODAY)), ['sjoen', 'ovnen', 'ankeret', 'koppen', 'holmen']);
    assert.deepEqual(ids(inOrder([pub, pizza], { kitchens: ['pizza'], meals: [] }, TODAY)), ['ovnen', 'ankeret']);
    assert.deepEqual(ids(inOrder([pub, pizza], { kitchens: ['burger'], meals: [] }, TODAY)), ['ankeret', 'ovnen']);
    assert.deepEqual(ids(inOrder(some, { kitchens: [], meals: ['breakfast'] }, TODAY)).slice(0, 2), ['sjoen', 'koppen']);
    assert.deepEqual(ids(inOrder(some, NO_WISHES, '2027-07-01')), ['sjoen', 'holmen', 'ovnen', 'ankeret', 'koppen']);
  });

  it('counts the towns, the parts of town and the kitchens', () => {
    const { towns, areas } = whereIn(some);
    assert.deepEqual(towns.map((x) => `${x.town} ${x.count}`).sort(), ['Arendal 2', 'Kristiansand 2', 'Mandal 1']);
    assert.deepEqual(areas.map((x) => `${x.area} ${x.count}`).sort(), ['Kvadraturen 1', 'Lund 1']);
    assert.deepEqual(kitchensIn(some).slice(0, 2), [{ id: 'seafood', count: 2 }, { id: 'pizza', count: 2 }]);
    // All of the town, or a part of it.
    assert.deepEqual(chooseWhere(['Kristiansand', 'Arendal'], ['Kristiansand', 'Arendal', 'Lund'], areas), ['Arendal', 'Lund']);
    assert.deepEqual(chooseWhere(['Lund', 'Arendal'], ['Lund', 'Arendal', 'Kristiansand'], areas), ['Arendal', 'Kristiansand']);
    assert.deepEqual(chooseWhere(['Lund', 'Arendal'], ['Lund'], areas), ['Lund']);
  });

  it('others like it, in the same town', () => {
    const near = spot({ id: 'kaia', name: 'Kaia' });
    const far = spot({ id: 'fjorden', name: 'Fjorden', area: 'Lund' });
    assert.deepEqual(ids(similar([...some, far, near], sea, TODAY)), ['kaia', 'fjorden']);
    assert.deepEqual(similar(some, cafe, TODAY), []);
  });

  it('from an idea in Oppdag, and the same ones behind «Se alle»', () => {
    for (const title of Object.keys(IDEA_WISHES)) {
      assert.ok(ideaByTitle(title), title);
      const p = ideaParams(title);
      const meal = readMeal(p.maltid);
      const kind = readKind(p.slag);
      const w: Wishes = { ...NO_WISHES, kitchens: readKitchens(p.kjokken), meals: meal ? [meal] : [], kinds: kind ? [kind] : [] };
      assert.deepEqual(w, { ...NO_WISHES, ...IDEA_WISHES[title] }, title);
      assert.ok(restaurantsForIdea(all, title, file.updated).length >= 3, title);
    }
    assert.deepEqual(ids(restaurantsForIdea(some, 'Morgenkaffe', TODAY)), ['koppen']);
    assert.deepEqual(restaurantsForIdea(some, 'Tacokveld', TODAY), []);
  });
});

describe('a plan', () => {
  it('for one, with a word about the table when it can be booked', () => {
    assert.deepEqual(restaurantPlan([spot()]), { title: 'Restaurantbesøk', places: ['Sjøen, Kristiansand'], details: 'Meny og åpningstider: https://eksempel.no' });
    assert.equal(restaurantPlan([spot({ book: 'https://eksempel.no/bord' })]).details, 'Husk å bestille bord. Meny og åpningstider: https://eksempel.no');
    assert.equal(restaurantPlan([spot({ kind: 'cafe', meals: ['lunch'] })]).title, 'Kafébesøk');
  });

  it('for a gang that votes: each with its link, and not too many', () => {
    const many = Array.from({ length: 8 }, (_, i) => spot({ id: `sted-${i}`, name: `Sted ${i}`, url: `https://eksempel.no/${i}` }));
    const plan = restaurantPlan(many);
    assert.equal(plan.places.length, MAX_VOTE);
    assert.deepEqual(linkParts(plan.details).filter((x) => x.url).length, MAX_VOTE);
    assert.equal(restaurantPlan([spot(), spot({ id: 'b', kind: 'cafe', meals: [] })]).title, 'Restaurantbesøk');
  });
});

describe('an address with the same word twice', () => {
  it('counts the first one', () => {
    assert.equal(oneParam(['pizza', 'sushi']), 'pizza');
    assert.equal(oneParam('pizza'), 'pizza');
    assert.equal(oneParam(undefined), undefined);
  });
});
