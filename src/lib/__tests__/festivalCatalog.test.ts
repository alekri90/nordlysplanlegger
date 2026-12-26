// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { planProblem, readPlan, withDays } from '../festival.ts';
import {
  artistsAt,
  festivalDateNote,
  festivalDaysNote,
  festivalInText,
  festivalPreset,
  festivalsInText,
  festivalWhen,
  festivalWhere,
  FESTIVAL_KINDS,
  gigWhen,
  newerPlan,
  newestCatalog,
  readCatalog,
  searchArtists,
  searchFestivals,
  upcomingFestivals,
} from '../festivalCatalog.ts';

type Raw = Record<string, unknown> & { id: string; name: string };
const file = JSON.parse(readFileSync(new URL('../../../public/data/festivals-v1.json', import.meta.url), 'utf8')) as { version: number; updated: string; festivals: Raw[] };
const catalog = readCatalog(file)!;
const all = catalog.festivals;
const one = (id: string) => all.find((f) => f.id === id)!;

/** What is in the file goes straight to phones and samlegjengen.no, so every mistake in it has to stop here. */
describe('the festival file', () => {
  it('is read as it stands: nothing in it is left out', () => {
    assert.equal(file.version, 1);
    assert.equal(all.length, file.festivals.length);
    for (const raw of file.festivals) {
      const f = one(raw.id);
      const days = (raw.days ?? []) as { date: string; acts: { title: string; time?: string }[] }[];
      const lineup = (raw.lineup ?? []) as string[];
      assert.equal(f.days.reduce((n, d) => n + d.acts.length, 0) + f.lineup.length, days.reduce((n, d) => n + d.acts.length, 0) + lineup.length, `${raw.id}: an act was left out`);
      assert.equal(f.days.flatMap((d) => d.acts).filter((a) => a.time).length, days.flatMap((d) => d.acts).filter((a) => a.time).length, `${raw.id}: a time was left out`);
      for (const key of ['tickets', 'links', 'facts', 'sources'] as const) assert.equal(f[key].length, ((raw[key] ?? []) as unknown[]).length, `${raw.id}: ${key}`);
      assert.equal(!!f.tables, !!raw.tables, raw.id);
      assert.equal(f.tables?.categories.length ?? 0, ((raw.tables as { categories?: unknown[] })?.categories ?? []).length, raw.id);
      assert.equal(f.start, raw.start ?? null, `${raw.id}: start`);
      assert.equal(f.end, raw.end ?? null, `${raw.id}: end`);
      assert.equal(f.site, raw.site ?? null, `${raw.id}: site`);
      assert.equal(f.opens, raw.opens ?? null, `${raw.id}: opens`);
    }
  });

  it('only has the keys the app knows', () => {
    const known = ['id', 'name', 'year', 'town', 'place', 'kind', 'about', 'start', 'end', 'month', 'unsure', 'dateNote', 'opens', 'age', 'days', 'lineup', 'more', 'tables', 'tickets', 'facts', 'links', 'site', 'sources', 'checked'];
    for (const f of file.festivals) assert.deepEqual(Object.keys(f).filter((k) => !known.includes(k)), [], f.id);
  });

  it('says where each one is from, and when it was read', () => {
    for (const f of all) {
      assert.ok(f.sources.length, `${f.id}: no source`);
      assert.match(f.checked, /^\d{4}-\d{2}-\d{2}$/, f.id);
      assert.ok(f.checked <= catalog.updated, `${f.id}: read after the file was updated`);
      assert.ok(f.about && f.about.length <= 90, `${f.id}: ${f.about.length}`);
      assert.ok(FESTIVAL_KINDS.some((k) => k.id === file.festivals.find((r) => r.id === f.id)!.kind), `${f.id}: kind`);
      if (f.unsure) assert.ok(f.dateNote, `${f.id}: unsure, but not why`);
    }
  });

  it('is not from a day that hasn’t been: the app would leave it alone', () => {
    const now = new Date();
    assert.equal(newestCatalog({ ...catalog, updated: '2020-01-01' }, catalog, now.toISOString().slice(0, 10)), catalog);
  });

  it('has either dates or a month, in the year it says', () => {
    for (const raw of file.festivals) {
      const f = one(raw.id);
      assert.notEqual(!!raw.start, !!raw.month, `${raw.id}: both or neither`);
      assert.equal(f.year, raw.year, raw.id);
      assert.ok(raw.id.endsWith(`-${raw.year}`), raw.id);
      if (f.start) assert.ok(f.end! <= `${raw.year}-12-31` && Date.parse(f.end!) - Date.parse(f.start) <= 14 * 86_400_000, `${raw.id}: too long`);
    }
  });

  it('gives a plan the database takes', () => {
    for (const f of all) {
      const p = festivalPreset(f);
      assert.ok(p.title.length <= 80, f.id);
      assert.ok(p.place.length <= 80, f.id);
      if (p.plan.days.length) assert.equal(planProblem(p.plan), null, f.id);
      assert.ok(Buffer.byteLength(JSON.stringify(p.plan)) < 25_000, f.id);
      if (p.plan.days.length) assert.deepEqual(readPlan(JSON.parse(JSON.stringify(p.plan))), p.plan, f.id);
      for (const d of p.program) for (const a of d.acts) assert.ok(a.title.length <= 80, a.title);
    }
  });
});

describe('festivals: what the pages say', () => {
  it('when and where', () => {
    assert.equal(festivalWhen(one('sommerbris-2027')), 'Fre 11.–lør 12. jun');
    assert.equal(festivalWhen(one('hollesanden-live-2027')), 'Lør 21. aug');
    assert.equal(festivalWhen(one('punkt-2027')), 'September, dato kommer');
    assert.equal(festivalWhere(one('sommerbris-2027')), 'Odderøya, Kristiansand');
    assert.equal(festivalWhere(one('arendalsuka-2027')), 'Arendal sentrum');
    assert.equal(festivalDateNote(one('sommerbris-2027')), null);
    assert.equal(festivalDateNote(one('punkt-2027')), 'Datoen for 2027 er ikke lagt ut ennå. Festivalen pleier å være i september.');
    assert.ok(festivalDateNote(one('canal-street-2027')));
  });

  it('tell whoever makes a plan what is uncertain about the days, before it is sent', () => {
    assert.equal(festivalDaysNote(one('sommerbris-2027')), null);
    const fixed = /kan ikke endres/;
    for (const f of all) assert.equal(fixed.test(festivalDaysNote(f) ?? ''), !f.start || f.unsure || !!f.dateNote, f.id);
    // Longer than a plan can be, and not all of it published: both are said.
    const long = { ...one('sommerbris-2027'), start: '2027-06-26', end: '2027-07-04', dateNote: 'Ikke alle dagene er ute.', days: [{ date: '2027-06-26', acts: [] }, { date: '2027-07-03', acts: [] }] };
    assert.equal(festivalDaysNote(long), 'Ikke alle dagene er ute. Så langt skjer det noe lør 26. jun og lør 3. jul. Velg dagene som er aktuelle for dere, høyst 7 på rad. Sjekk datoen før du sender planen, for dagene kan ikke endres etterpå.');
    assert.equal(festivalDaysNote({ ...long, dateNote: null, days: [] }), 'Velg dagene som er aktuelle for dere, høyst 7 på rad.');
  });

  it('are gone when they are over, or their month is', () => {
    const ids = (today: string) => upcomingFestivals(all, today).map((f) => f.id);
    assert.ok(ids('2027-06-12').includes('sommerbris-2027'));
    assert.ok(!ids('2027-06-13').includes('sommerbris-2027'));
    assert.ok(ids('2027-09-30').includes('punkt-2027'));
    assert.ok(!ids('2027-10-01').includes('punkt-2027'));
  });

  it('come in the order they happen, without a date last in the month', () => {
    const june = all.filter((f) => f.month === '2027-06');
    const firstOpen = june.findIndex((f) => !f.start);
    assert.ok(firstOpen > 0 && june.slice(firstOpen).every((f) => !f.start));
  });
});

describe('festivals: artists', () => {
  const artists = artistsAt(all);
  const who = (name: string) => artists.find((a) => a.name === name)!;
  it('say every place they play', () => {
    assert.deepEqual(who('Julie Bergan').gigs.map((g) => g.festival.id), ['sommerbris-2027', 'bygdefesten-froland-2027']);
    assert.deepEqual(who('Ravi').gigs.map((g) => g.date), ['2027-06-11', '2027-07-31']);
    assert.equal(gigWhen(who('Matoma').gigs[0]), 'Lørdag 12. juni kl. 23:15');
    assert.equal(gigWhen(who('Honningbarna').gigs[0]), 'Fre 11.–lør 12. jun, dag ikke klar');
  });
  it('are people and bands, not the names of concerts', () => {
    for (const not of ['Gratiskonsert', 'Havnefest', 'Åpningskonsert', 'Paraden']) assert.equal(who(not), undefined, not);
    assert.equal(who('Leif Ove Andsnes').gigs[0].time, '18:00');
  });
});

describe('festivals: finding one', () => {
  const ids = (q: string) => searchFestivals(all, q).map((f) => f.id);
  it('by name and place', () => {
    assert.ok(ids('jazz').includes('mandaljazz-2027'));
    assert.ok(ids('grimstad').length >= 3);
    assert.deepEqual(ids('sommerbris 2027').length, 0);
    assert.deepEqual(ids('lillesandsdaene'), ['lillesandsdaene-2027']);
    assert.equal(ids('festival').length, all.length);
  });
  it('but not for a party or a walk', () => {
    for (const q of ['fest', 'tur', 'kaffe', 'padel']) assert.deepEqual(ids(q), [], q);
    assert.deepEqual(searchArtists(artistsAt(all), 'ne-yo').map((a) => a.name), ['NE-YO']);
  });
  it('from the name of a plan', () => {
    for (const t of ['Sommerbris', 'sommerbris 2027', 'Bord på Sommerbris', 'somme']) assert.equal(festivalInText(all, t)?.id, 'sommerbris-2027', t);
    assert.equal(festivalInText(all, 'Palmesus med gjengen')?.id, 'palmesus-2027');
    assert.equal(festivalInText(all, 'Punkt')?.id, 'punkt-2027');
    for (const t of ['Møtepunkt', 'Sommerfest', 'Fest', 'Middag', '', 'sup']) assert.equal(festivalInText(all, t), null, t);
    // Several begin like that: none is chosen, but they are suggested.
    assert.equal(festivalInText(all, 'Risør'), null);
    assert.ok(festivalsInText(all, 'Risør').length > 1);
  });
});

describe('festivals: a plan from one', () => {
  it('has the days, the programme and the tables', () => {
    const p = festivalPreset(one('sommerbris-2027'));
    assert.equal(p.title, 'Sommerbris 2027');
    assert.equal(p.startTime, '13:00');
    assert.deepEqual(p.plan.table, { min: 8, max: 10 });
    assert.equal(p.plan.noTables, undefined);
  });
  it('without tables nobody is asked about one', () => {
    const p = festivalPreset(one('palmesus-2027'));
    assert.equal(p.plan.noTables, true);
    assert.deepEqual(p.plan.days.map((d) => d.acts.map((a) => a.title)), [['Swae Lee'], ['NE-YO']]);
    assert.equal(readPlan(p.plan)?.noTables, true);
  });
  it('says the stage where there are several', () => {
    assert.equal(festivalPreset(one('risor-kammermusikkfest-2027')).plan.days[0].acts[1].title, 'Åpningskonsert – Risør kirke');
  });
  it('without a date, or a long one: the days are chosen, and what plays then comes along', () => {
    assert.deepEqual(festivalPreset(one('makeskrik-2027')).plan.days, []);
    const long = festivalPreset(one('lillesandsdaene-2027'));
    assert.equal(long.program.length, 9);
    assert.deepEqual(long.plan.days, []);
    const chosen = withDays(long.plan, '2027-07-03', '2027-07-04', long.program);
    assert.deepEqual(chosen.days.map((d) => d.acts[0]?.title), ['Hellbillies – Havnetomta', 'Ingebjørg Bratland – Kalvild gård']);
  });
  it('says which names have no day yet', () => {
    assert.ok(festivalPreset(one('hove-rock-2027')).plan.facts.some((f) => f.includes('Honningbarna')));
  });
});

describe('festivals: news after a plan was made', () => {
  const now = one('sommerbris-2027');
  const old = { ...festivalPreset(now).plan, checked: '2026-12-01', categories: [{ name: 'Vårt bord', tableOre: 100 }] };
  it('takes the new programme and keeps the tables', () => {
    const before = { ...old, days: old.days.map((d) => ({ ...d, acts: d.acts.slice(0, 2) })) };
    const { plan, moved } = newerPlan(before, 'Sommerbris 2027', all);
    assert.equal(moved, null);
    assert.equal(plan?.days[0].acts.length, 6);
    assert.deepEqual(plan?.categories, old.categories);
    assert.equal(plan?.checked, now.checked);
  });
  it('knows a plan from before the list by its name, and leaves others alone', () => {
    const { festivalId: _, ...unnamed } = { ...old, days: old.days.map((d) => ({ ...d, acts: [] })) };
    assert.ok(newerPlan(unnamed, 'Sommerbris 2027', all).plan);
    assert.deepEqual(newerPlan(unnamed, 'Vår festival', all), { plan: null, moved: null });
  });
  it('says nothing when nothing is new, and says so when the festival has moved', () => {
    assert.equal(newerPlan(old, 'Sommerbris 2027', all).plan, null);
    assert.equal(newerPlan({ ...old, checked: now.checked, days: [] }, 'x', all).plan, null);
    assert.equal(newerPlan({ ...old, days: [{ date: '2027-06-18', acts: [] }] }, 'x', all).moved, 'Fre 11.–lør 12. jun');
  });
});

describe('festivals: a file that isn’t as it should be', () => {
  it('is not used when it is something else', () => {
    for (const raw of [null, 'x', [], {}, { version: 2, updated: '2027-01-01', festivals: file.festivals }, { version: 1, updated: '2027-01-01', festivals: [] }]) assert.equal(readCatalog(raw), null);
    const at = (updated: string) => ({ ...catalog, updated });
    assert.equal(newestCatalog(catalog, null, '2027-02-01'), catalog);
    assert.equal(newestCatalog(catalog, at('2020-01-01'), '2027-02-01'), catalog);
    assert.equal(newestCatalog(catalog, at('2027-02-01'), '2027-02-01').updated, '2027-02-01');
    // The wrong year: every correction after it would be left out until then.
    assert.equal(newestCatalog(catalog, at('2028-02-01'), '2027-02-01'), catalog);
  });
  it('leaves out what can’t be read, and keeps the rest', () => {
    const base = { id: 'a-2027', name: 'A', town: 'B', month: '2027-07' };
    const c = readCatalog({
      version: 1,
      updated: '2027-01-01',
      festivals: [base, base, { ...base, id: 'b-2027', month: 'juli' }, { ...base, id: 'c-2027', new: { from: 'later' }, start: '2027-07-02', end: '2027-07-01', kind: 'space', links: [{ label: 'x', url: 'javascript:alert(1)' }], days: [{ date: '2027-08-01', acts: ['x', { title: 'Y' }] }] }],
    });
    assert.deepEqual(c?.festivals.map((f) => f.id), ['c-2027', 'a-2027']);
    assert.deepEqual([c?.festivals[0].end, c?.festivals[0].kind, c?.festivals[0].links, c?.festivals[0].days], ['2027-07-02', 'culture', [], []]);
  });
});
