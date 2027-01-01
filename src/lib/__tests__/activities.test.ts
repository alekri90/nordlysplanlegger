// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ACTIVITY_TYPES, blockOn, canChangeActivity, CHANGEABLE_TYPES, changeableFromText, defaultBlocks, firstBring, defaultPolls, fitProgram, withPoint, holidayItems, isNewerType, kitActivity, kitFields, maxParticipantsFor, matchActivities, menuFor, nextHoliday, normalizeTime, pollClosesAt, sortProgram, startFromText, venueIn, weekdaysIn } from '../activities.ts';
import { describeSharedPrice, sharedPrice } from '../price.ts';
import { candidateAnswer, dateStatus, dateStatusLabel, requestCounts, requestSummary, setAll, whoCan, whoCannot } from '../roleRequest.ts';
import type { RoleRequestDate } from '../../data/types';

describe('activity types', () => {
  it('a kind of plan this version has never heard of, and only that', () => {
    assert.deepEqual(['trip', 'aufguss', 'christmas_eve', null, undefined, '', 'noe_nytt'].map(isNewerType), [false, false, false, false, false, false, true]);
  });

  it('suggests Aufguss while typing', () => {
    for (const t of ['auf', 'Aufguss', 'aufguss med jentene', 'løyly']) {
      assert.deepEqual(matchActivities(t).map((a) => a.id), ['aufguss'], t);
    }
  });

  it('«festival» and «Sommerbris» suggest Festival; a party does not', () => {
    for (const t of ['festival', 'Sommerbris', 'Bord på Sommerbris 2027', 'musikkfestival festival']) assert.deepEqual(matchActivities(t).map((a) => a.id), ['festival'], t);
    for (const t of ['Fest', 'Sommerfest', 'fest hos meg']) assert.ok(!matchActivities(t).some((a) => a.id === 'festival'), t);
  });

  it('Sommerfest is a kind of plan of its own', () => {
    for (const t of ['Sommerfest', 'Sommerfest på jobben', 'sommerfes', 'Sommeravslutning']) assert.deepEqual(matchActivities(t).map((a) => a.id), ['summer_party'], t);
    for (const t of ['Fest', 'Hagefest', 'Sommerbris', 'Sommerferie']) assert.ok(!matchActivities(t).some((a) => a.id === 'summer_party'), t);
    const summer = kitActivity('summer_party')!;
    assert.deepEqual(defaultBlocks(summer), ['program', 'signup', 'plus_one', 'diet']);
    assert.ok(!summer.kit.price && !summer.kit.party, 'everybody may bring one: nobody is asked about families');
  });

  it('every part a type is made of can be shown, and only once', () => {
    for (const t of Object.values(ACTIVITY_TYPES)) {
      const blocks = t.kind === 'kit' ? (t.kit.blocks ?? []) : [];
      assert.equal(new Set(blocks.map((b) => b.id)).size, blocks.length, t.id);
      for (const b of blocks) assert.ok(b.label && b.hint && b.icon, `${t.id} ${b.id}`);
    }
  });

  it('the program a party starts with follows the time chosen, until it is changed', () => {
    const summer = kitActivity('summer_party')!;
    const program = summer.kit.program!;
    const times = (start: string | null, from = program) => fitProgram(summer, from, start).map((p) => p.time);
    assert.deepEqual(times('17:00'), program.map((p) => p.time));
    assert.deepEqual(times('14:30').slice(0, 3), ['14:30', '15:00', '16:30']);
    assert.deepEqual(times('21:00').slice(-2), ['00:30', '01:30'], 'past midnight');
    assert.deepEqual(times(null), program.map((p) => p.time));
    const own = [{ time: '12:00', title: 'Lunsj' }];
    assert.deepEqual(times('14:30', own), ['12:00']);
    // A holiday has its own times.
    const eve = kitActivity('new_year')!;
    assert.deepEqual(fitProgram(eve, eve.kit.program!, '12:00'), eve.kit.program);
  });

  it('«badstu» and «sauna» suggest Badstu first, then Aufguss', () => {
    for (const t of ['badstue', 'Badstu tirsdag', 'sauna', 'Saunakveld på hytta', 'bads']) {
      assert.deepEqual(matchActivities(t).map((a) => a.id), ['sauna', 'aufguss'], t);
    }
    const sauna = kitActivity('sauna')!;
    assert.equal(sauna.kit.price, undefined);
    assert.ok(sauna.kit.free && sauna.kit.optionalPlaces && !sauna.requiresPlaces);
    assert.ok(blockOn(sauna, null, 'split'), 'Utlegg is there');
    assert.ok(!blockOn(sauna, null, 'bring') && !blockOn(sauna, null, 'rides') && !blockOn(sauna, null, 'diet'));
  });

  it('«Endre aktivitet»: only the simple types, and a poll winner that points to one', () => {
    const ids = CHANGEABLE_TYPES.map((t) => t.id);
    assert.ok(ids.includes('sauna') && ids.includes('dinner') && ids.includes('poker'));
    for (const no of ['aufguss', 'cinema', 'christmas_eve', 'new_year', 'summer_party', 'festival', 'trip']) {
      assert.ok(!ids.includes(no as never), no);
      assert.equal(canChangeActivity(no), false, no);
    }
    assert.ok(canChangeActivity(null) && canChangeActivity('sauna'));
    assert.equal(changeableFromText('Badstu')?.id, 'sauna', 'Badstu, not Aufguss');
    assert.equal(changeableFromText('Middag hos oss')?.id, 'dinner');
    assert.equal(changeableFromText('Kino'), null, 'Kino is made from the start');
    assert.equal(changeableFromText('Bowling'), null);
    assert.deepEqual(firstBring(kitActivity('potluck')), kitActivity('potluck')!.kit.bring!.suggestions.slice(0, 4));
    assert.deepEqual(firstBring(null), []);
  });

  it('Badstu is named after the cold water, not after the search', () => {
    const sauna = kitActivity('sauna')!;
    assert.deepEqual(matchActivities('kaldkulp').map((a) => a.id), ['sauna']);
    // Only a search («bad», «Sauna»): the name becomes Badstu.
    for (const t of ['', 'Ba', 'bad', 'Sauna', 'badstukveld']) assert.deepEqual(startFromText(sauna, t), { title: 'Badstu', fields: {} }, t);
    assert.deepEqual(startFromText(sauna, 'Badstu og kaldkulp'), { title: 'Badstu og kaldkulp', fields: { bathing: 'Kaldkulp' } });
    // A name of their own stays; the bathing it names is still filled in.
    assert.deepEqual(startFromText(sauna, 'Badstu på hytta'), { title: null, fields: {} });
    assert.deepEqual(startFromText(sauna, 'Badstu og isbading'), { title: null, fields: { bathing: 'Isbad' } });
    const titleFor = sauna.kit.titleFor!;
    assert.deepEqual(['Kaldkulp', 'Isbad', 'Sjøbad', 'Dusj', 'Ingen', ''].map((b) => titleFor({ bathing: b })), [
      'Badstu og kaldkulp', 'Badstu og isbad', 'Badstu og sjøbad', 'Badstu', 'Badstu', 'Badstu',
    ]);
    // Other types keep what was typed.
    assert.deepEqual(startFromText(kitActivity('poker')!, 'pok'), { title: null, fields: {} });
  });

  it('suggests nothing for what is not a type', () => {
    for (const t of ['', 'au', 'badetur', 'Fotball', 'Kortkveld', 'Pokemon-kveld']) assert.deepEqual(matchActivities(t), [], t);
  });

  it('suggests the other types while typing', () => {
    const cases: [string, string][] = [['Pokerkveld', 'poker'], ['Middag hos oss', 'dinner'], ['Løpetur fredag', 'run'], ['Knytteknute', 'potluck'], ['Padel', 'racket'], ['Tennis med Ola', 'racket'], ['Fjelltur til Kolsås', 'hike']];
    for (const [t, id] of cases) assert.deepEqual(matchActivities(t).map((a) => a.id), [id], t);
  });

  it('reads weekdays and a saved venue from the text', () => {
    assert.deepEqual(weekdaysIn('Aufguss tirsdager og torsdager'), [1, 3]);
    assert.deepEqual(weekdaysIn('Aufguss'), []);
    const venues = [{ name: 'Sørenga badstue' }, { name: 'KOK Oslo' }];
    assert.equal(venueIn('Aufguss på Sørenga', venues)?.name, 'Sørenga badstue');
    assert.equal(venueIn('Aufguss', venues), null);
  });

  it('the sauna master needs room in the sauna, but no participant place', () => {
    assert.equal(maxParticipantsFor(12, 1), 11);
    assert.equal(maxParticipantsFor(null, 1), null);
  });
});

describe('shared price', () => {
  it('is split on the participant places, as an estimate until full', () => {
    const s = sharedPrice(250000, { maxParticipants: 10, payingPlaces: 4 });
    assert.deepEqual([s.sharers, s.perPersonOre, s.estimate], [10, 25000, true]);
    assert.deepEqual(s.now, { sharers: 4, perPersonOre: 62500 });
    const full = sharedPrice(250000, { maxParticipants: 10, payingPlaces: 10 });
    assert.deepEqual([full.perPersonOre, full.estimate, full.now], [25000, false, null]);
    assert.equal(sharedPrice(100000, { maxParticipants: 3, payingPlaces: 0 }).perPersonOre, 33400, 'rounded up to whole kroner');
  });

  it('says clearly that it is an estimate', () => {
    const d = describeSharedPrice(250000, { maxParticipants: 10, payingPlaces: 1 });
    assert.equal(d.headline, 'Ca. 250 kr per person');
    assert.equal(d.detail, '2 500 kr totalt · delt på 10 deltagere · estimat ved fulle plasser');
    assert.equal(d.now, 'Med 1 påmeldt nå: 2 500 kr per person');
  });
});

describe('role requests', () => {
  const day = (over: Partial<RoleRequestDate> = {}): RoleRequestDate => ({ id: 'd', date: '2030-02-05', eventId: 'e', assignedCandidateId: null, eventCancelled: false, answers: [{ candidateId: 'ola', answer: null }], ...over });
  const people = [
    { id: 'ola', userId: null, name: 'Ola Mester', token: 't1', reply: null, answeredAt: null },
    { id: 'kari', userId: null, name: 'Kari', token: 't2', reply: null, answeredAt: null },
  ];

  it('gives each date a status like the database', () => {
    assert.equal(dateStatus(day()), 'pending');
    assert.equal(dateStatus(day({ answers: [{ candidateId: 'ola', answer: false }] })), 'unavailable');
    assert.equal(dateStatus(day({ answers: [{ candidateId: 'ola', answer: false }, { candidateId: 'kari', answer: null }] })), 'pending');
    assert.equal(dateStatus(day({ answers: [{ candidateId: 'ola', answer: true }, { candidateId: 'kari', answer: true }] })), 'choose');
    assert.equal(dateStatus(day({ assignedCandidateId: 'ola' })), 'confirmed');
    assert.equal(dateStatus(day({ assignedCandidateId: 'ola', eventCancelled: true })), 'cancelled');
  });

  it('says what each person answered, so a no is plain to see', () => {
    const at = '2030-01-01T10:00:00Z';
    const ola = { id: 'ola', answeredAt: at };
    assert.equal(candidateAnswer({ id: 'ola', answeredAt: null }, [day()]), 'Har ikke svart');
    // Sent with nothing marked (before blanks were sent as «Kan ikke»): still not an answer.
    assert.equal(candidateAnswer(ola, [day()]), 'Har ikke svart');
    assert.equal(candidateAnswer(ola, [day({ answers: [{ candidateId: 'ola', answer: false }] })]), 'Kan ikke');
    assert.equal(candidateAnswer(ola, [day({ answers: [{ candidateId: 'ola', answer: true }] })]), 'Kan');
    const two = (a: boolean, b: boolean) => [day({ id: 'a', answers: [{ candidateId: 'ola', answer: a }] }), day({ id: 'b', answers: [{ candidateId: 'ola', answer: b }] })];
    assert.equal(candidateAnswer(ola, two(false, false)), 'Kan ingen av datoene');
    assert.equal(candidateAnswer(ola, two(true, false)), 'Kan 1 av 2 datoer');
    assert.equal(candidateAnswer(ola, two(true, true)), 'Kan alle datoene');
    assert.deepEqual(whoCannot(day({ answers: [{ candidateId: 'ola', answer: false }, { candidateId: 'kari', answer: true }] }), people).map((p) => p.id), ['ola']);
  });

  it('shows who can, and sums up the request', () => {
    const both = day({ answers: [{ candidateId: 'ola', answer: true }, { candidateId: 'kari', answer: true }] });
    assert.deepEqual(whoCan(both, people).map((p) => p.id), ['ola', 'kari']);
    assert.equal(dateStatusLabel('choose', { roleLabel: 'Badstumester', canCount: 2 }), '2 kan – velg');
    assert.equal(dateStatusLabel('confirmed', { roleLabel: 'Badstumester', name: 'Ola Mester' }), 'Badstumester: Ola');
    // One asked who said no: by name, so it reads as an answer.
    assert.equal(dateStatusLabel('unavailable', { roleLabel: 'Badstumester', declined: ['Amin Hansen'] }), 'Amin kan ikke');
    assert.equal(dateStatusLabel('unavailable', { roleLabel: 'Badstumester', declined: ['Amin', 'Ola'] }), 'Ingen kan');
    const r = { status: 'open' as const, dates: [day({ assignedCandidateId: 'ola' }), both, day(), day({ eventCancelled: true })] };
    assert.deepEqual(requestCounts(r), { confirmed: 1, choose: 1, unavailable: 0, pending: 1, cancelled: 1, total: 4 });
    assert.equal(requestSummary(r), '1 av 3 bekreftet · 1 å velge · 1 venter');
  });

  it('marks many dates at once, never taken or cancelled ones', () => {
    const dates = [
      { id: 'a', taken: false, cancelled: false },
      { id: 'b', taken: true, cancelled: false },
      { id: 'c', taken: false, cancelled: true },
      { id: 'd', taken: false, cancelled: false },
    ];
    assert.deepEqual(setAll(dates, true), { a: true, d: true });
    assert.deepEqual(setAll(dates, false, ['d']), { d: false });
  });
});

describe('julaften og nyttårsaften', () => {
  const jul = kitActivity('christmas_eve')!;
  const nyttar = kitActivity('new_year')!;

  it('are two separate types, each on its own day', () => {
    assert.ok(jul && nyttar);
    assert.notEqual(jul.id, nyttar.id);
    assert.equal(nextHoliday(jul.kit.holiday!, '2026-12-12'), '2026-12-24');
    assert.equal(nextHoliday(nyttar.kit.holiday!, '2026-12-12'), '2026-12-31');
    assert.equal(nextHoliday(jul.kit.holiday!, '2026-12-25'), '2027-12-24');
    assert.equal(nextHoliday(jul.kit.holiday!, '2026-12-24'), '2026-12-24');
  });

  it('shows the parts the organizer turned on, or the defaults', () => {
    assert.equal(blockOn(jul, null, 'program'), true);
    assert.equal(blockOn(jul, null, 'split'), false);
    assert.equal(blockOn(jul, { blocks: ['split'] }, 'program'), false);
    assert.equal(blockOn(jul, { blocks: ['split'] }, 'split'), true);
    assert.ok(defaultBlocks(jul).includes('bring'));
    // A type without parts keeps its expenses.
    const other = kitActivity('poker');
    if (other) assert.equal(blockOn(other, null, 'split'), true);
  });

  it('adds the fields of the parts that are on', () => {
    const off = kitFields(jul, { blocks: [] }).length;
    const on = kitFields(jul, { blocks: defaultBlocks(jul).concat((jul.kit.blocks ?? []).map((b) => b.id)) }).length;
    assert.ok(on >= off);
  });

  it('asks about dinner and dessert; activities only if the organizer turns it on', () => {
    for (const t of [jul, nyttar]) {
      assert.deepEqual(defaultPolls(t), ['Hva skal vi ha til middag?', 'Hva skal vi ha til dessert?']);
      assert.ok(t.kit.polls!.some((p) => p.optional && p.label === 'Aktiviteter'));
    }
  });

  it('turns the winning dish into things on the list', () => {
    const q = jul.kit.polls![0].question;
    const ribbe = menuFor(jul, q, 'Ribbe');
    assert.ok(ribbe.length > 0);
    assert.deepEqual(menuFor(jul, q, ' ribbe '), ribbe);
  });

  it('knows what goes into a dish someone suggested, but not for an activity', () => {
    const ny = kitActivity('new_year')!;
    const middag = ny.kit.polls![0].question;
    const taco = menuFor(ny, middag, 'Taco');
    assert.deepEqual(taco.map((i) => i.label), ['Kjøttdeig og krydder', 'Lefser, skjell og chips', 'Grønnsaker', 'Rømme, ost og salsa'], 'few enough to choose from');
    assert.equal(taco[0].note, 'Kjøttdeig, tacokrydder');
    assert.deepEqual(menuFor(ny, middag, 'Tacos'), taco);
    assert.deepEqual(menuFor(ny, middag, ' TACO '), taco);
    assert.deepEqual(menuFor(ny, middag, 'Mormors suppe'), []);
    assert.equal(menuFor(ny, middag, 'Kalkun')[0].label, 'Kalkun', 'the template menu first');
    assert.deepEqual(menuFor(ny, 'Hva skal vi finne på?', 'Pizza'), [], 'an activity question gets no menu');
    assert.ok(menuFor(null, 'Hva skal vi spise?', 'Pizza').length > 0, 'a question of your own about food');
  });

  it('lets everyone bring rockets', () => {
    const ny = kitActivity('new_year')!;
    const [rak, bobler] = holidayItems(ny, ['Raketter', 'Bobler']);
    assert.equal(rak.open, true);
    assert.equal(bobler.open, undefined);
  });

  it('keeps the program in time order, after midnight last', () => {
    const sorted = sortProgram([
      { time: '00:15', title: 'Rakettene' },
      { time: '', title: 'Uten tid' },
      { time: '18:00', title: 'Middag' },
      { time: '23:45', title: 'Nedtelling' },
    ]);
    assert.deepEqual(sorted.map((p) => p.title), ['Middag', 'Nedtelling', 'Rakettene', 'Uten tid']);
  });

  it('reads times the way people type them', () => {
    assert.equal(normalizeTime('14'), '14:00');
    assert.equal(normalizeTime('1430'), '14:30');
    assert.equal(normalizeTime('9.5'), '09:05');
    assert.equal(normalizeTime('25:00'), '');
    assert.equal(normalizeTime('snart'), '');
  });

  it('closes the menu question in time to shop', () => {
    const close = pollClosesAt('2026-12-24', new Date(2026, 11, 12, 12));
    assert.equal(new Date(close!).getDate(), 21);
    const late = pollClosesAt('2026-12-24', new Date(2026, 11, 22, 12));
    assert.equal(new Date(late!).getDate(), 23);
    assert.equal(pollClosesAt('2026-12-24', new Date(2026, 11, 23, 12)), null);
  });

  it('keeps category and amount for the suggested things', () => {
    const first = jul.kit.items![0];
    const [a, b] = holidayItems(jul, [first.label.toUpperCase(), 'Isbiter']);
    assert.equal(a.category, first.category);
    assert.equal(a.amount, first.amount ?? 1);
    assert.deepEqual(b, { label: 'Isbiter', category: null, amount: 1, unit: null });
  });
});

it('a point is added to the program, changed and taken away, in time order', () => {
  const one = withPoint([], 0, { time: '19:00', title: 'Runde 1' });
  assert.deepEqual(one, [{ time: '19:00', title: 'Runde 1' }]);
  const two = withPoint(one, 1, { time: '18:30', title: 'Velkommen' });
  assert.deepEqual(two.map((p) => p.title), ['Velkommen', 'Runde 1']);
  assert.deepEqual(withPoint(two, 0, { time: '20:00', title: 'Kaffe' }).map((p) => p.title), ['Runde 1', 'Kaffe']);
  assert.deepEqual(withPoint(two, 0, null).map((p) => p.title), ['Runde 1']);
});
