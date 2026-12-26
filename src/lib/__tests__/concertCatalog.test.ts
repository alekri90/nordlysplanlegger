// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  alsoPlaying,
  concertHouse,
  concertPlan,
  concertPrice,
  concertWhen,
  concertWhenLong,
  concertWhere,
  GENRES,
  newestConcerts,
  readConcerts,
  searchConcerts,
  upcomingConcerts,
} from '../concertCatalog.ts';
import { artistsAt, gigWhen, readCatalog, searchArtists } from '../festivalCatalog.ts';
import { linkParts } from '../linkParts.ts';

type Raw = Record<string, unknown> & { id: string; title: string; date: string; venue: string };
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../public/data/${name}`, import.meta.url), 'utf8'));
const file = read('concerts-v1.json') as { version: number; updated: string; concerts: Raw[] };
const all = readConcerts(file)!.concerts;
const festivals = readCatalog(read('festivals-v1.json'))!.festivals;

/** As with the festivals: what is in the file goes straight to phones, so a mistake in it has to stop here. */
describe('the concert file', () => {
  it('is read as it stands: nothing in it is left out', () => {
    assert.equal(file.version, 1);
    assert.equal(all.length, file.concerts.length);
    for (const raw of file.concerts) {
      const c = all.find((x) => x.id === raw.id)!;
      assert.equal(c.time, raw.time ?? '', `${raw.id}: time`);
      assert.equal(c.doors, raw.doors ?? null, `${raw.id}: doors`);
      assert.deepEqual(c.more, raw.more ?? [], `${raw.id}: more`);
      assert.deepEqual(c.artists, raw.artists ?? [], `${raw.id}: artists`);
      assert.equal(c.genre, raw.genre, `${raw.id}: genre`);
      assert.equal(c.ore, raw.kr === undefined ? null : (raw.kr as number) * 100, `${raw.id}: kr`);
      assert.equal(c.oreTo, raw.krTo === undefined ? null : (raw.krTo as number) * 100, `${raw.id}: krTo`);
      assert.equal(c.age, raw.age ?? null, `${raw.id}: age`);
      assert.equal(c.source, raw.source, `${raw.id}: source`);
    }
  });

  it('only has the keys the app knows', () => {
    const known = ['id', 'title', 'artists', 'venue', 'town', 'date', 'time', 'more', 'doors', 'genre', 'kr', 'krTo', 'soldOut', 'age', 'url', 'source', 'checked'];
    for (const c of file.concerts) assert.deepEqual(Object.keys(c).filter((k) => !known.includes(k)), [], c.id);
  });

  it('has an id that is its own, and says when it was read', () => {
    const taken = new Set(festivals.map((f) => f.id));
    for (const c of all) {
      assert.match(c.id, /^konsert-[a-z0-9-]+-\d{8}(-\d)?$/, c.id);
      assert.ok(c.id.length <= 80, c.id);
      assert.ok(!taken.has(c.id), c.id);
      assert.ok(c.checked && c.checked <= file.updated, `${c.id}: checked`);
    }
  });

  it('has no concert twice, and none that is part of a festival in the list', () => {
    const seen = new Set<string>();
    for (const c of all) {
      const key = [c.date, c.venue, c.time, c.title].join('|').toLowerCase();
      assert.ok(!seen.has(key), key);
      seen.add(key);
      const at = festivals.find((f) => f.start && f.town === c.town && f.start <= c.date && c.date <= (f.end ?? f.start) && f.days.some((d) => d.acts.some((a) => c.artists.includes(a.title))));
      assert.equal(at, undefined, `${c.id} is part of ${at?.id}`);
    }
  });

  it('is short and tidy: no capitals, no words in English, nothing that breaks the row', () => {
    for (const c of all) {
      assert.ok(c.title.length <= 80, c.title);
      assert.ok(c.title.length < 9 || c.title !== c.title.toUpperCase(), `${c.title}: capitals`);
      assert.doesNotMatch(c.venue, /standing|seated|only|\/\//i, c.venue);
      assert.doesNotMatch(c.title, /\/\/|™|\bpres:/, c.title);
      assert.ok(!/\s{2}|\n/.test(c.title + c.venue), c.id);
      assert.ok(c.ore === null || c.ore <= 500000, `${c.id}: ${c.ore}`);
    }
  });
});

const raw = { id: 'konsert-a-20270109', title: 'Elvis 92', artists: ['Bård Band'], venue: 'Kilden, Konsertsalen', town: 'Kristiansand', date: '2027-01-09', time: '20:00', genre: 'rock', kr: 385, url: 'https://kilden.com/a', source: 'https://kilden.com/b', checked: '2026-12-26' };
const read1 = (more: object = {}) => readConcerts({ version: 1, updated: '2026-12-26', concerts: [{ ...raw, ...more }] })?.concerts[0];
const elvis = read1()!;

describe('readConcerts', () => {
  it('leaves out what it does not understand, and keeps the rest', () => {
    assert.equal(readConcerts(null), null);
    assert.equal(readConcerts('<html>'), null);
    assert.equal(readConcerts({ version: 2, updated: '2026-12-26', concerts: [raw] }), null);
    assert.equal(read1({ url: 'http://kilden.com' }), undefined);
    assert.equal(read1({ url: 'javascript:alert(1)' }), undefined);
    assert.equal(read1({ date: '9. januar' }), undefined);
    assert.equal(read1({ id: 'Konsert A' }), undefined);
    assert.equal(read1({ genre: 'polka' })!.genre, 'other');
    assert.equal(read1({ time: 'kl. 20' })!.time, '');
    assert.equal(read1({ kr: '385' })!.ore, null);
    assert.equal(readConcerts({ version: 1, updated: '2026-12-26', concerts: [raw, raw] })!.concerts.length, 1);
  });

  it('puts them in the order they happen, those without a time last that day', () => {
    const list = readConcerts({
      version: 1,
      updated: '2026-12-26',
      concerts: [
        { ...raw, id: 'c', date: '2027-02-01' },
        { ...raw, id: 'b', time: undefined },
        { ...raw, id: 'a' },
      ],
    })!.concerts;
    assert.deepEqual(list.map((c) => c.id), ['a', 'b', 'c']);
  });

  it('uses the newest file, never one from a day that has not been', () => {
    const at = (updated: string) => ({ updated, concerts: [elvis] });
    assert.equal(newestConcerts(at('2026-12-26'), at('2027-01-01'), '2027-01-02').updated, '2027-01-01');
    assert.equal(newestConcerts(at('2026-12-26'), at('2026-11-01'), '2027-01-02').updated, '2026-12-26');
    assert.equal(newestConcerts(at('2026-12-26'), at('2028-01-01'), '2027-01-02').updated, '2026-12-26');
    assert.equal(newestConcerts(at('2026-12-26'), null, '2027-01-02').updated, '2026-12-26');
  });

  it('hides what has been, not what is today', () => {
    assert.equal(upcomingConcerts([elvis], '2027-01-09').length, 1);
    assert.equal(upcomingConcerts([elvis], '2027-01-10').length, 0);
  });
});

describe('what it says', () => {
  it('when, where and how much', () => {
    assert.equal(concertWhen(elvis), 'Lør 9. jan · kl. 20:00');
    assert.equal(concertWhenLong(elvis), 'Lørdag 9. januar kl. 20:00');
    assert.equal(concertWhen(read1({ more: ['22:00'] })!), 'Lør 9. jan · kl. 20:00 og 22:00');
    assert.equal(concertWhen(read1({ time: undefined })!), 'Lør 9. jan');
    assert.equal(concertWhere(elvis), 'Kilden, Konsertsalen, Kristiansand');
    assert.equal(concertHouse(elvis), 'Kilden, Kristiansand');
    assert.equal(concertHouse(read1({ venue: 'Kristiansand domkirke' })!), 'Kristiansand domkirke');
    assert.equal(concertPrice(elvis), 'Fra 385 kr');
    assert.equal(concertPrice(read1({ krTo: 465 })!), '385–465 kr');
    assert.equal(concertPrice(read1({ krTo: 385 })!), 'Fra 385 kr');
    assert.equal(concertPrice(read1({ kr: 0, krTo: 100 })!), '0–100 kr');
    assert.equal(concertPrice(read1({ kr: 0 })!), 'Gratis');
    assert.equal(concertPrice(read1({ kr: undefined })!), null);
    assert.equal(concertPrice(read1({ soldOut: true })!), 'Utsolgt');
    assert.deepEqual(alsoPlaying(elvis), ['Bård Band']);
    assert.deepEqual(alsoPlaying(read1({ artists: ['Elvis'] })!), []);
  });

  it('every kind has a name', () => assert.equal(new Set(GENRES.map((g) => g.label)).size, GENRES.length));

  it('finds a concert by its name, who plays, the house and the town', () => {
    for (const q of ['elvis', 'bård', 'kilden', 'kristiansand', 'elvis kilden', 'konsert elvis', 'konserter']) assert.equal(searchConcerts([elvis], q).length, 1, q);
    for (const q of ['arendal', 'konse', 'elvis arendal']) assert.equal(searchConcerts([elvis], q).length, 0, q);
  });

  it('lists the artists at concerts with those at festivals, in the order they play', () => {
    const f = festivals.find((x) => x.start && x.days.length && artistsAt([x]).length)!;
    const name = artistsAt([f])[0].name;
    const early = { ...elvis, artists: [name], date: '2020-01-01' };
    const [found] = searchArtists(artistsAt([f], [early]), name);
    assert.equal(found.gigs[0].concert?.id, elvis.id);
    assert.equal(found.gigs[0].festival, null);
    assert.ok(found.gigs.some((g) => g.festival?.id === f.id));
    assert.match(gigWhen({ festival: null, concert: elvis, date: elvis.date, time: elvis.time, stage: null }), /9\. jan.*20:00/);
  });
});

describe('a plan from a concert', () => {
  it('with a range: what it says, and no price that has to be corrected', () => {
    const p = concertPlan(read1({ kr: 160, krTo: 465 })!);
    assert.equal(p.price, null);
    assert.match(p.details!, /Billetter \(160–465 kr\): https:/);
    assert.match(concertPlan(read1({ kr: 0, krTo: 100 })!).details!, /Billetter \(0–100 kr\): https:/);
  });

  it('has the day, the time, the place, the price to the venue and where to buy', () => {
    assert.deepEqual(concertPlan(elvis), {
      title: 'Elvis 92',
      date: '2027-01-09',
      time: '20:00',
      place: 'Kilden, Konsertsalen, Kristiansand',
      details: 'Billetter: https://kilden.com/a',
      price: { mode: 'per_person', amountOre: 38500, paidTo: 'venue' },
    });
    assert.equal(concertPlan(read1({ kr: 0 })!).price, null);
    assert.match(concertPlan(read1({ kr: 0 })!).details, /^Les mer: /);
    assert.equal(concertPlan(read1({ time: undefined })!).time, null);
    assert.match(concertPlan(read1({ soldOut: true })!).details, /^Var utsolgt/);
  });
  it('fits in the fields of a plan, for every one of them', () => {
    for (const c of all) {
      const p = concertPlan(c);
      assert.ok(p.title.length <= 80 && p.place.length <= 80 && p.details.length <= 500, c.id);
    }
  });
});

describe('linkParts', () => {
  it('finds the addresses and says where they go', () => {
    assert.deepEqual(linkParts('Ta med håndkle'), [{ text: 'Ta med håndkle' }]);
    assert.deepEqual(linkParts('Billetter: https://www.kilden.com/program/1.'), [{ text: 'Billetter: ' }, { text: 'kilden.com/…', url: 'https://www.kilden.com/program/1' }, { text: '.' }]);
    assert.deepEqual(linkParts('https://kilden.com'), [{ text: 'kilden.com', url: 'https://kilden.com' }]);
    assert.deepEqual(linkParts('(https://a.no/b) og https://c.no/'), [{ text: '(' }, { text: 'a.no/…', url: 'https://a.no/b' }, { text: ') og ' }, { text: 'c.no', url: 'https://c.no/' }]);
  });
  it('leaves the odd ones as they were written', () => {
    for (const t of ['http://a.no/b', 'javascript:alert(1)', 'https://vipps.no@evil.com/x', 'https://a.no:8080/x', 'https://localhost/x', '']) assert.ok(linkParts(t).every((p) => !p.url), t);
    assert.equal(linkParts('se https://bank.no:pw@evil.com nå').map((p) => p.text).join(''), 'se https://bank.no:pw@evil.com nå');
  });
});
