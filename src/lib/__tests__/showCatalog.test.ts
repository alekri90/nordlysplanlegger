// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { linkParts } from '../linkParts.ts';
import { dateChoices, dateWhen, dateWhenLong, eveningOf, newestShows, readShows, searchShows, SHOW_KINDS, showAge, showHouse, showKind, showPlan, showPrice, SPORTS, showWhere, upcomingShows } from '../showCatalog.ts';
import { isTown } from '../towns.ts';

type RawDate = { date: string; time?: string; soldOut?: boolean };
type Raw = Record<string, unknown> & { id: string; title: string; venue: string; town: string; dates: RawDate[] };
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../public/data/${name}`, import.meta.url), 'utf8'));
const file = read('shows-v1.json') as { version: number; updated: string; shows: Raw[] };
const all = readShows(file)!.shows;

/** What is in the file goes straight to phones, so a mistake in it has to stop here. */
describe('the show file', () => {
  it('is read as it stands: nothing in it is left out', () => {
    assert.equal(file.version, 1);
    assert.equal(all.length, file.shows.length);
    for (const raw of file.shows) {
      const s = all.find((x) => x.id === raw.id)!;
      assert.equal(s.dates.length, raw.dates.length, `${raw.id}: dates`);
      assert.deepEqual(s.dates.map((d) => d.time).sort(), raw.dates.map((d) => d.time ?? '').sort(), `${raw.id}: times`);
      assert.equal(s.kind, raw.kind, `${raw.id}: kind`);
      assert.equal(s.sport, raw.sport ?? null, `${raw.id}: sport`);
      assert.equal(s.ore, raw.kr === undefined ? null : (raw.kr as number) * 100, `${raw.id}: kr`);
      assert.equal(s.oreTo, raw.krTo === undefined ? null : (raw.krTo as number) * 100, `${raw.id}: krTo`);
      assert.equal(s.age, raw.age ?? null, `${raw.id}: age`);
      assert.equal(s.ageAdvised, raw.ageAdvised ?? false, `${raw.id}: ageAdvised`);
      assert.ok(!s.ageAdvised || s.age, `${raw.id}: advice without an age`);
      assert.equal(!!s.sport, s.kind === 'match', `${raw.id}: a match has a sport`);
      assert.equal(s.source, raw.source, `${raw.id}: source`);
    }
  });

  it('only has the keys the app knows', () => {
    const known = ['id', 'title', 'about', 'venue', 'town', 'kind', 'sport', 'dates', 'kr', 'krTo', 'age', 'ageAdvised', 'url', 'source', 'checked'];
    for (const s of file.shows) {
      assert.deepEqual(Object.keys(s).filter((k) => !known.includes(k)), [], s.id);
      for (const d of s.dates) assert.deepEqual(Object.keys(d).filter((k) => !['date', 'time', 'soldOut'].includes(k)), [], s.id);
    }
  });

  it('has a town the app knows, so that it is near someone', () => {
    for (const s of all) assert.ok(isTown(s.town), `${s.id}: ${s.town}`);
  });

  it('never has the same evening twice, and no evening years ahead', () => {
    for (const s of all) {
      const evenings = s.dates.map((d) => `${d.date} ${d.time}`);
      assert.equal(new Set(evenings).size, evenings.length, s.id);
      assert.ok(s.end! < `${Number(file.updated.slice(0, 4)) + 3}`, s.id);
    }
  });

  it('shares no id with the other lists: what friends say about one is not about another', () => {
    const others = new Set([...read('concerts-v1.json').concerts, ...read('festivals-v1.json').festivals, ...read('places-v1.json').places].map((x: { id: string }) => x.id));
    for (const s of all) assert.ok(!others.has(s.id), s.id);
  });

  it('has texts that fit: short, one line, no dash as punctuation at the end', () => {
    for (const s of all) {
      assert.ok(s.title.length <= 80, s.id);
      assert.ok(s.about.length <= 90, `${s.id}: ${s.about.length}`);
      assert.ok(!/[.\n]$/.test(s.about) && !/undefined|null/.test(s.about), s.id);
    }
  });

  it('has a link in the plan that can be opened', () => {
    for (const s of all) assert.ok(linkParts(showPlan(s, s.dates[0]).details).some((p) => 'url' in p && p.url === s.url), s.id);
  });
});

const one = (over: Record<string, unknown> = {}) => ({ id: 'x-2027', title: 'Peer Gynt', venue: 'Kilden, Teatersalen', town: 'Kristiansand', kind: 'theatre', dates: [{ date: '2027-01-09', time: '19:00' }], url: 'https://kilden.com/x', source: 'https://kilden.com/x', checked: '2026-12-27', ...over });
const reading = (...shows: unknown[]) => readShows({ version: 1, updated: '2026-12-27', shows })?.shows ?? [];

describe('reading it', () => {
  it('is null when it is something else', () => {
    for (const x of [null, '<!doctype html>', {}, { version: 2, updated: '2026-12-27', shows: [one()] }, { version: 1, updated: 'x', shows: [one()] }, { version: 1, updated: '2026-12-27', shows: [] }]) assert.equal(readShows(x), null);
  });

  it('leaves out what it does not understand, and keeps the rest', () => {
    assert.deepEqual(reading(one(), one({ id: 'NO' }), one({ id: 'b', dates: [] }), one({ id: 'c', url: 'http://x' }), one({ id: 'x-2027' }), 7).map((s) => s.id), ['x-2027']);
    const [s] = reading(one({ kind: 'juggling', sport: 'chess', kr: -4, dates: [{ date: '2027-01-10', time: '25:00' }, { date: 'x' }, { date: '2027-01-09', time: '19:00', soldOut: 'yes' }] }));
    assert.deepEqual([s.kind, s.sport, s.ore], ['other', null, null]);
    assert.deepEqual(s.dates, [{ date: '2027-01-09', time: '19:00', soldOut: false }, { date: '2027-01-10', time: '', soldOut: false }]);
    assert.deepEqual([s.start, s.end, s.month], ['2027-01-09', '2027-01-10', '2027-01']);
  });

  it('takes away the evenings that have been, and the show after the last', () => {
    const shows = reading(one({ dates: [{ date: '2027-01-09' }, { date: '2027-01-16' }] }), one({ id: 'b', dates: [{ date: '2027-01-10' }] }));
    assert.deepEqual(upcomingShows(shows, '2027-01-10').map((s) => [s.id, s.start, s.dates.length]), [['b', '2027-01-10', 1], ['x-2027', '2027-01-16', 1]]);
    assert.deepEqual(upcomingShows(shows, '2027-01-17'), []);
  });

  it('uses the newest file, but not one from the future', () => {
    const at = (updated: string) => ({ updated, shows: reading(one()) });
    assert.equal(newestShows(at('2026-12-27'), at('2027-01-01'), '2027-01-02').updated, '2027-01-01');
    assert.equal(newestShows(at('2026-12-27'), at('2026-12-01'), '2027-01-02').updated, '2026-12-27');
    assert.equal(newestShows(at('2026-12-27'), at('2027-05-01'), '2027-01-02').updated, '2026-12-27');
    assert.equal(newestShows(at('2026-12-27'), null, '2027-01-02').updated, '2026-12-27');
  });
});

describe('what it says', () => {
  const [s] = reading(one({ kr: 200, krTo: 350 }));
  it('is in plain words', () => {
    assert.equal(dateWhen(s.dates[0]), 'Lør 9. jan · kl. 19:00');
    assert.equal(dateWhenLong(s.dates[0]), 'Lørdag 9. januar kl. 19:00');
    assert.equal(showWhere(s), 'Kilden, Teatersalen, Kristiansand');
    assert.equal(showHouse(s), 'Kilden, Kristiansand');
    assert.equal(showHouse({ venue: 'Arendal kulturhus, Store Torungen', town: 'Arendal' }), 'Arendal kulturhus');
    assert.equal(showPrice(s), '200–350 kr');
    assert.equal(showPrice({ ore: 0, oreTo: null }), 'Gratis');
    assert.equal(showPrice({ ore: 45000, oreTo: null }), 'Fra 450 kr');
    assert.equal(showPrice({ ore: null, oreTo: null }), null);
    assert.equal(showKind({ kind: 'match', sport: 'handball' }), SPORTS.handball);
    assert.equal(showKind({ kind: 'match', sport: null }), 'Kamp');
    for (const k of SHOW_KINDS) assert.ok(k.one && k.label);
  });

  it('has the time in a choice only where it matters', () => {
    const at = (date: string, time: string, soldOut = false) => ({ date, time, soldOut });
    assert.deepEqual(dateChoices([at('2027-01-08', '19:00', true), at('2027-01-09', '19:00'), at('2027-01-12', '12:00'), at('2027-01-16', '15:00'), at('2027-01-16', '19:00')]), ['Fre 8. jan (utsolgt)', 'Lør 9. jan', 'Tir 12. jan · kl. 12:00', 'Lør 16. jan · kl. 15:00', 'Lør 16. jan · kl. 19:00']);
    // A list of choices that look the same is no choice.
    for (const s of all) assert.equal(new Set(dateChoices(s.dates)).size, s.dates.length, s.id);
  });

  it('opens on the evening that was tapped, also when there are two that day', () => {
    const at = (date: string, time: string, soldOut = false) => ({ date, time, soldOut });
    const dates = [at('2027-01-22', '19:00', true), at('2027-01-23', '16:00'), at('2027-01-23', '20:00'), at('2027-01-30', '16:00', true), at('2027-01-30', '20:00')];
    assert.equal(eveningOf({ dates }, '2027-01-23', '20:00'), dates[2]);
    assert.equal(eveningOf({ dates }, '2027-01-22', '19:00'), dates[0]);
    assert.equal(eveningOf({ dates }, '2027-01-30'), dates[4]);
    // Nothing asked for, or a day that has been moved: the first with tickets.
    assert.equal(eveningOf({ dates }), dates[1]);
    assert.equal(eveningOf({ dates }, '2027-02-01', '20:00'), dates[1]);
    for (const s of all) for (const d of s.dates) assert.equal(eveningOf(s, d.date, d.time), d, s.id);
  });

  it('says whether the age is a limit or advice', () => {
    assert.deepEqual([showAge({ age: 18, ageAdvised: false }), showAge({ age: 14, ageAdvised: true }), showAge({ age: null, ageAdvised: false })], ['18-årsgrense', 'Anbefalt fra 14 år', null]);
  });

  it('is found by what people type', () => {
    const match = reading(one({ id: 'm', title: 'Start – Jerv', kind: 'match', sport: 'football', venue: 'Sparebanken Norge Arena' }))[0];
    for (const q of ['peer', 'teater', 'kilden', 'peer kristiansand']) assert.deepEqual(searchShows([s, match], q).map((x) => x.id), ['x-2027'], q);
    for (const q of ['kamp', 'fotball', 'start jerv']) assert.deepEqual(searchShows([s, match], q).map((x) => x.id), ['m'], q);
  });

  it('makes a plan: a price only when it is one, and sold out is said', () => {
    assert.equal(showPlan(s, s.dates[0]).price, null);
    assert.match(showPlan(s, s.dates[0]).details, /^Billetter \(200–350 kr\): https/);
    assert.deepEqual(showPlan({ ...s, oreTo: null }, s.dates[0]).price, { mode: 'per_person', amountOre: 20000, paidTo: 'venue' });
    assert.match(showPlan(s, { ...s.dates[0], soldOut: true }).details, /^Var utsolgt/);
    assert.match(showPlan({ ...s, ore: 0, oreTo: null }, s.dates[0]).details, /^Les mer: /);
    assert.equal(showPlan({ ...s, kind: 'match' }, s.dates[0]).category, 'sport');
  });
});
