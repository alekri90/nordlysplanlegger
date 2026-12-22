// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';

import { coverOptionsFor, coverUrl, defaultCover, defaultCoverFor, PHOTO_SETS, photoSetFor, photoUrl, suggestCategory, thumb } from '../categories.ts';
import { easterSunday, seasonalIdeas, suggestIdeas } from '../ideas.ts';
import { activitiesFor, activity, ALL_ACTIVITIES, INSPIRATION_GROUPS, searchActivities } from '../inspiration.ts';
import { addDays, countWeekends, dateRange, formatDayMonth, formatLong, periodLabelFor, weekday, monthWeeks } from '../dates.ts';
import { rankDateOptions, responseProgress } from '../ranking.ts';

type M = Parameters<typeof rankDateOptions>[1][number];
const member = (id: string, status: M['status'], unavailable: string[] = [], role: M['role'] = 'guest'): M => ({ id, status, role, unavailableOptionIds: unavailable });

describe('rankDateOptions', () => {
  const options = [
    { id: 'a', date: '2026-10-09' },
    { id: 'b', date: '2026-10-10' },
    { id: 'c', date: '2026-10-17' },
  ];

  it('ranks by most available, then earliest date', () => {
    const scores = rankDateOptions(options, [
      member('org', 'responded', [], 'organizer'),
      member('m1', 'responded', ['a']),
      member('m2', 'responded', ['a', 'b']),
      member('m3', 'invited'),
    ]);
    assert.deepEqual(scores.map((s) => s.option.id), ['c', 'b', 'a']);
    assert.equal(scores[0].isBest, true);
    assert.equal(scores[0].available, 3);
    assert.equal(scores[0].responded, 3);
    assert.equal(scores[0].invited, 4);
    assert.equal(scores[1].isBest, false);
  });

  it('breaks ties by the earliest date', () => {
    const scores = rankDateOptions(options, [member('org', 'responded', [], 'organizer'), member('m1', 'responded')]);
    assert.equal(scores[0].option.id, 'a');
  });

  it('ignores marks from people who have not answered', () => {
    const scores = rankDateOptions(options, [member('org', 'responded', [], 'organizer'), member('m1', 'opened', ['c'])]);
    assert.equal(scores.find((s) => s.option.id === 'c')!.unavailable, 0);
  });

  it('flags everyoneCan only when everyone answered', () => {
    const partial = rankDateOptions(options, [member('org', 'responded', [], 'organizer'), member('m1', 'invited')]);
    assert.equal(partial[0].everyoneCan, false);
    const all = rankDateOptions(options, [member('org', 'responded', [], 'organizer'), member('m1', 'responded', ['a'])]);
    assert.equal(all[0].option.id, 'b');
    assert.equal(all[0].everyoneCan, true);
    assert.equal(all.find((s) => s.option.id === 'a')!.everyoneCan, false);
  });

  it('has no best date when nobody can', () => {
    const scores = rankDateOptions([{ id: 'a', date: '2026-10-09' }], [member('m1', 'responded', ['a'])]);
    assert.equal(scores[0].isBest, false);
  });

  it('reports progress', () => {
    assert.deepEqual(responseProgress([member('o', 'invited', [], 'organizer'), member('a', 'responded'), member('b', 'declined'), member('c', 'opened')]), {
      responded: 3,
      invited: 4,
      pending: 1,
    });
  });
});

describe('dates', () => {
  it('handles weekdays monday-first', () => {
    assert.equal(weekday('2026-10-05'), 0); // Monday
    assert.equal(weekday('2026-10-10'), 5); // Saturday
    assert.equal(weekday('2026-10-04'), 6); // Sunday
  });

  it('adds days across months and years', () => {
    assert.equal(addDays('2026-10-31', 1), '2026-11-01');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2026-03-29', -1), '2026-03-28'); // DST weekend in Norway
  });

  it('formats Norwegian dates', () => {
    assert.equal(formatDayMonth('2026-10-11'), '11. oktober');
    assert.equal(formatLong('2026-10-10'), 'Lørdag 10. oktober');
  });

  it('builds ranges and period labels', () => {
    assert.equal(dateRange('2026-10-30', '2026-11-02').length, 4);
    assert.equal(periodLabelFor(['2026-10-09', '2026-10-24']), 'Oktober');
    assert.equal(periodLabelFor(['2026-10-30', '2026-11-06']), 'Oktober–november');
    assert.equal(periodLabelFor([]), null);
  });

  it('counts weekends (fri–sun of one week = one weekend)', () => {
    assert.equal(countWeekends(['2026-10-09', '2026-10-10', '2026-10-16', '2026-10-17', '2026-10-24']), 3);
  });
});

describe('suggestIdeas', () => {
  const on = (y: number, m: number, d: number) => new Date(y, m - 1, d);

  it('easter dates', () => {
    assert.equal(easterSunday(2026).toDateString(), on(2026, 4, 5).toDateString());
    assert.equal(easterSunday(2027).toDateString(), on(2027, 3, 28).toDateString());
  });

  it('follows the Norwegian year, a few weeks ahead', () => {
    const october = seasonalIdeas(on(2026, 10, 10));
    assert.ok(october.includes('Julebord'), 'julebord season is coming');
    assert.ok(october.includes('Halloweenfest'));
    assert.ok(october.includes('Sopptur'));
    assert.ok(!october.includes('Bading'));
    const january = seasonalIdeas(on(2027, 1, 15));
    assert.deepEqual(january.slice(0, 3), ['Skitur', 'Aking', 'Skøyter']);
    const july = seasonalIdeas(on(2027, 7, 1));
    assert.ok(july.includes('Båttur') && july.includes('Bading'));
    assert.ok(!july.includes('Skitur'));
    assert.equal(seasonalIdeas(on(2027, 5, 5))[0], '17. mai-frokost');
    assert.ok(seasonalIdeas(on(2027, 3, 10)).includes('Påskefjellet'), 'easter 2027 is 28 March');
    assert.ok(seasonalIdeas(on(2027, 12, 22)).includes('Nyttårsaften'));
  });

  it('the gjeng first: its own history, then its name, then the season', () => {
    const ideas = suggestIdeas({ history: ['Badstu', 'Isbading', 'Badstu'], nameTheme: suggestCategory('Saunagjengen'), today: on(2026, 12, 1) });
    assert.deepEqual(ideas.slice(0, 2), ['Badstu', 'Isbading']);
    assert.ok(ideas.indexOf('Julebord') > 1, 'the season comes after');
    assert.deepEqual(suggestIdeas({ nameTheme: suggestCategory('Saunagjengen'), today: on(2026, 12, 1) }).slice(0, 2), ['Badstu', 'Isbading']);
    // A name that says nothing: the season leads.
    assert.equal(suggestIdeas({ nameTheme: suggestCategory('Jentene'), today: on(2027, 1, 15) })[0], 'Skitur');
    assert.equal(new Set(ideas.map((i) => i.toLowerCase())).size, ideas.length, 'no duplicates');
    assert.ok(ideas.length <= 10);
  });

  it('every idea lands on a fitting theme', () => {
    const cases: [string, string][] = [
      ['Julebord', 'christmas'], ['Juleverksted', 'christmas'], ['Romjulstreff', 'christmas'], ['Pepperkakebaking', 'christmas'],
      ['Nyttårsaften', 'party'], ['Halloweenfest', 'party'], ['Skøyter', 'ski'], ['Aking', 'ski'], ['Afterski', 'ski'],
      ['Båttur', 'beach'], ['St. Hans', 'beach'], ['Strandtur', 'beach'], ['Isbading', 'sauna'], ['Sopptur', 'outdoor'],
      ['Høsttur', 'outdoor'], ['Påskefjellet', 'cabin'], ['17. mai-frokost', 'brunch'], ['Grilling', 'dinner'],
      ['Badmintongjengen', 'sport'], ['Saunagjengen', 'sauna'], ['Kortklubben', 'games'],
    ];
    for (const [title, id] of cases) assert.equal(suggestCategory(title), id, title);
  });
});

describe('photos for ideas', () => {
  // Ideas whose theme's own photos show exactly that activity. Anything else needs a photo set.
  const THEME_PHOTOS_FIT: Record<string, string> = {
    Julebord: 'christmas', Romjulstreff: 'christmas', Skitur: 'ski', Hyttetur: 'cabin', Tur: 'outdoor',
    Bading: 'beach', Strandtur: 'beach', Quiz: 'quiz', Spillkveld: 'games',
  };

  it('every seasonal idea has pictures that show it', () => {
    const all = new Set<string>();
    for (let d = 0; d < 366 * 2; d++) for (const idea of seasonalIdeas(new Date(2027, 0, 1 + d))) all.add(idea);
    for (const idea of all) {
      const ok = photoSetFor(idea) !== null || THEME_PHOTOS_FIT[idea] === suggestCategory(idea);
      assert.ok(ok, `${idea} needs a photo set in PHOTO_SETS (or theme photos that fit)`);
    }
  });

  it('the occasion picks its own photos and leads the grid', () => {
    assert.equal(photoSetFor('Halloweenfest')?.id, 'halloween');
    assert.equal(photoSetFor('Båttur i skjærgården')?.id, 'boatTrip');
    assert.equal(photoSetFor('17. mai-frokost')?.id, 'constitutionDay');
    assert.equal(photoSetFor('Middag'), null);
    const grid = coverOptionsFor('Halloweenfest', 'party');
    assert.ok(grid[0].includes('1509558567730'), 'halloween first');
    assert.ok(grid.length > 4, 'theme photos follow');
    assert.ok(defaultCoverFor('Halloweenfest', 'party').includes('1509558567730'));
    assert.ok(defaultCoverFor('Middag', 'dinner').includes(defaultCover('dinner').split('photo-')[1].split('?')[0]));
  });

  it('photo ids look like Unsplash ids and are not repeated', () => {
    const ids = PHOTO_SETS.flatMap((s) => s.photos);
    for (const id of ids) assert.match(id, /^(\d{10,13}-[0-9a-f]{12}|own:[a-z0-9-]+)$/);
    assert.equal(new Set(ids).size, ids.length);
  });

  it('our own photos are in public/covers, full size and small', () => {
    for (const id of PHOTO_SETS.flatMap((s) => s.photos).filter((p) => p.startsWith('own:'))) {
      const name = id.slice(4);
      assert.ok(existsSync(`public/covers/${name}.jpg`), `public/covers/${name}.jpg`);
      assert.ok(existsSync(`public/covers/${name}-480.jpg`), `public/covers/${name}-480.jpg`);
    }
    const full = photoUrl('own:aufguss');
    assert.equal(full, 'https://samlegjengen.no/covers/aufguss.jpg');
    assert.equal(thumb(full, 200), 'https://samlegjengen.no/covers/aufguss-480.jpg');
    // Events made before the move store the old address, which no longer answers.
    assert.equal(thumb('https://nordlysplanlegger.vercel.app/covers/aufguss.jpg', 200), 'https://samlegjengen.no/covers/aufguss-480.jpg');
    assert.equal(coverUrl('https://nordlysplanlegger.vercel.app/covers/aufguss.jpg'), 'https://samlegjengen.no/covers/aufguss.jpg');
    assert.equal(coverUrl('https://images.unsplash.com/photo-1?w=1200'), 'https://images.unsplash.com/photo-1?w=1200');
    assert.equal(thumb(thumb(full, 200), 900), full);
  });

  it('Aufguss starts with its own picture, whatever the title says', () => {
    const aufguss = photoUrl('own:aufguss');
    assert.equal(defaultCoverFor('Aufguss', 'sauna'), aufguss);
    assert.equal(defaultCoverFor('Badstu med jentene', 'sauna', 'aufguss'), aufguss);
    assert.equal(coverOptionsFor('Badstu med jentene', 'sauna', 'aufguss')[0], aufguss);
    assert.notEqual(defaultCoverFor('Badstu med jentene', 'sauna'), aufguss, 'plain sauna keeps its own');
    assert.notEqual(defaultCoverFor('Pokerkveld', 'games', 'poker'), aufguss);
  });
});

describe('rankDateOptions with someone who can\'t come', () => {
  it('leaves people who declined out of the ranking', () => {
    const options = [{ id: 'a', date: '2027-04-01' }, { id: 'b', date: '2027-04-08' }];
    const scores = rankDateOptions(options, [
      member('org', 'responded', [], 'organizer'),
      member('x', 'responded', ['a']),
      member('gone', 'declined', ['b']),
    ]);
    assert.equal(scores[0].option.id, 'b', 'the decliner\'s marks don\'t count');
    assert.equal(scores[0].invited, 2);
    assert.equal(scores[0].everyoneCan, true, 'everyone who is coming can');
  });
});

describe('the month as weeks', () => {
  it('starts on Monday and fills the first and last week with nothing', () => {
    // 1 December 2026 is a Tuesday; the month has five weeks here.
    const weeks = monthWeeks('2026-12');
    assert.deepEqual(weeks[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    assert.equal(weeks.length, 5);
    assert.deepEqual(weeks[4], ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
    assert.equal(monthWeeks('2027-02').length, 4, 'a February that starts on a Monday');
    for (let m = 1; m <= 12; m++) assert.ok(monthWeeks(`2027-${String(m).padStart(2, '0')}`).every((w) => w.length === 7));
  });
});

describe('inspiration', () => {
  // Activities whose theme photos show exactly that; everything else needs its own photo set.
  const THEME_FITS: Record<string, string> = {
    Spillkveld: 'games', Kortkveld: 'games', Hyttetur: 'cabin', 'Badstu og bading': 'sauna', 'Badstu med jentene': 'sauna',
    Quizkveld: 'quiz', Sommerfest: 'beach', 'Middag hjemme': 'dinner', 'Felles middag': 'dinner', Konsert: 'concert',
    Stranddag: 'beach', Strandtur: 'beach', Padelturnering: 'sport', Gamingkveld: 'gaming', Skitur: 'ski', Brunsj: 'brunch',
    Julebord: 'christmas', Filmkveld: 'movie', Kino: 'movie', Bursdagsfeiring: 'birthday', Bursdagsfest: 'birthday', Weekendtur: 'cabin', Middagsselskap: 'dinner', Søndagstur: 'outdoor', Padel: 'sport', 'Badstu og kaldkulp': 'sauna',
  };

  it('every activity has pictures that show it', () => {
    for (const title of ALL_ACTIVITIES) {
      const ok = photoSetFor(title) !== null || THEME_FITS[title] === suggestCategory(title);
      assert.ok(ok, `${title} needs a photo set (or a theme whose photos fit)`);
    }
  });

  it('no alcohol or gambling, no duplicates within a group', () => {
    for (const g of INSPIRATION_GROUPS) {
      assert.equal(new Set(g.activities).size, g.activities.length, g.label);
      assert.ok(g.activities.length >= 8, g.label);
    }
    for (const t of ALL_ACTIVITIES) assert.doesNotMatch(t.toLowerCase(), /øl|vin(?!ter)|cocktail|poker|vors|pils|casino/, t);
  });

  it('the season comes first; search works across groups', () => {
    const october = new Date(2026, 9, 17);
    const holidays = activitiesFor(INSPIRATION_GROUPS.find((g) => g.id === 'holidays')!.activities, october);
    assert.equal(holidays[0].inSeason, true);
    assert.ok(holidays.slice(0, 3).some((a) => a.title === 'Halloweenfest'));
    assert.deepEqual(searchActivities('bowl', october).map((a) => a.title), ['Bowling']);
    assert.deepEqual(searchActivities('aufguss', october).map((a) => a.title), ['Aufguss']);
    assert.equal(activity('Aufguss').category, 'sauna');
    assert.ok(activity('Aufguss').cover.endsWith('/covers/aufguss.jpg'));
    assert.ok(activity('Gokart').cover.includes('1779128773287'));
  });
});

describe('suggestCategory', () => {
  it('maps titles to categories', () => {
    assert.equal(suggestCategory('Badstu med jentene'), 'sauna');
    assert.equal(suggestCategory('Kortkveld hos Marius'), 'games');
    assert.equal(suggestCategory('Middag'), 'dinner');
    assert.equal(suggestCategory('Padel'), 'sport');
    assert.equal(suggestCategory('Middag og kortspill'), 'dinner');
    assert.equal(suggestCategory('Noe helt annet'), 'hangout');
  });

  it('knows the newer themes, and resolves ties by category order', () => {
    const cases: [string, string][] = [
      ['Filmkveld', 'movie'],
      ['Quiz på puben', 'quiz'],
      ['Bursdag til Ida', 'birthday'],
      ['Julebord', 'christmas'],
      ['Julemiddag med familien', 'family'],
      ['FIFA-kveld', 'gaming'],
      ['Badetur', 'beach'],
      ['Badstu', 'sauna'],
      ['Skitur til Hemsedal', 'ski'],
      ['Fjelltur', 'outdoor'],
      ['Tur til Berlin', 'travel'],
      ['Konsert i Spektrum', 'concert'],
      ['Brunsj', 'brunch'],
      ['Brettspill', 'games'],
    ];
    for (const [title, id] of cases) assert.equal(suggestCategory(title), id, title);
  });
});

describe('recurrence in plain words', async () => {
  const { repeatLabel, repeatSummary, weekdaysLabel, confirmLabel } = await import('../recurrence.ts');
  it('labels how often', () => {
    assert.equal(repeatLabel('week', 1), 'Hver uke');
    assert.equal(repeatLabel('week', 2), 'Annenhver uke');
    assert.equal(repeatLabel('week', 3), 'Hver 3. uke');
    assert.equal(repeatLabel('month', 1), 'Hver måned');
    assert.equal(repeatLabel('month', 2), 'Annenhver måned');
    assert.equal(repeatLabel('day', 5), 'Hver 5. dag');
  });
  it('summarises a series like a person would', () => {
    assert.equal(repeatSummary({ unit: 'week', count: 1, dateMode: 'fixed' }, '2026-10-22'), 'Hver torsdag');
    assert.equal(repeatSummary({ unit: 'week', count: 2, dateMode: 'fixed' }, '2026-10-21'), 'Annenhver onsdag');
    assert.equal(repeatSummary({ unit: 'month', count: 1, dateMode: 'fixed' }, '2026-10-02'), 'Første fredag hver måned');
    assert.equal(repeatSummary({ unit: 'month', count: 1, dateMode: 'fixed' }, '2026-10-30'), 'Siste fredag hver måned');
    assert.equal(repeatSummary({ unit: 'month', count: 1, dateMode: 'poll_each' }), 'Én gang hver måned · Vi finner dato sammen');
    assert.equal(repeatSummary({ unit: 'week', count: 3, dateMode: 'poll_each' }), 'Én gang hver 3. uke · Vi finner dato sammen');
  });
  it('names weekdays and confirmation timing', () => {
    assert.equal(weekdaysLabel([3]), 'Torsdager');
    assert.equal(weekdaysLabel([5, 4]), 'Fredager og lørdager');
    assert.equal(weekdaysLabel([]), 'Alle dager');
    assert.equal(confirmLabel(3), 'Spør gjengen 3 dager før');
    assert.equal(confirmLabel(1), 'Spør gjengen 1 dag før');
    assert.equal(confirmLabel(7), 'Spør gjengen 1 uke før');
  });
});
