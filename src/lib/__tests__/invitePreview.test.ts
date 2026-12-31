// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { festivalPreset, readCatalog } from '../festivalCatalog.ts';
import { invitePreview, type PreviewDraft } from '../invitePreview.ts';

const SOMMERBRIS_2027 = festivalPreset(readCatalog(JSON.parse(readFileSync(new URL('../../../public/data/festivals-v1.json', import.meta.url), 'utf8')))!.festivals.find((f) => f.id === 'sommerbris-2027')!);

const base: PreviewDraft = {
  title: 'Badstu med jentene',
  placeName: 'Sørenga sjøbad',
  details: '',
  coverImageUrl: 'https://example.com/a.jpg',
  dateMode: 'fixed',
  optionDates: [],
  fixedDate: '2026-12-26',
  timeHint: 'exact',
  startTime: '18:00',
  maxParticipants: null,
  minParticipants: null,
  placeOptions: null,
  memberIds: ['u1', 'u2'],
  guestIds: ['g1'],
  guestNames: ['Kari'],
};

describe('the invitation preview, before sending', () => {
  it('a fixed date reads like the invitation: day, time, place, who from, and two buttons', () => {
    const p = invitePreview(base, 'Kari Nordmann');
    assert.deepEqual(
      { title: p.title, organizer: p.organizer, when: p.when, place: p.place, ask: p.ask, buttons: p.buttons, invited: p.invited },
      { title: 'Badstu med jentene', organizer: 'Arrangert av Kari', when: 'Lørdag 26. desember · kl. 18:00', place: 'Sørenga sjøbad', ask: 'yesno', buttons: { decline: 'Kan ikke', accept: 'Kommer' }, invited: 4 },
    );
  });

  it('a set day without a time says only the day: the plan began with «etter kl. 18», but nobody chose it', () => {
    for (const timeHint of ['evening', 'daytime', 'any'] as const) assert.equal(invitePreview({ ...base, timeHint, startTime: null }, 'Kari').when, 'Lørdag 26. desember');
  });

  it('without an account yet, the organizer is «deg»', () => {
    assert.equal(invitePreview(base, null).organizer, 'Arrangert av deg');
    assert.equal(invitePreview(base, '  ').organizer, 'Arrangert av deg');
  });

  it('a date poll says how many days there are, and asks which do not fit', () => {
    const poll = { ...base, dateMode: 'poll' as const, fixedDate: null, timeHint: 'evening' as const, startTime: null };
    const p = invitePreview({ ...poll, optionDates: ['2027-01-06', '2027-01-04', '2027-01-05'] }, 'Kari');
    assert.equal(p.when, '3 mulige dager · etter kl. 18');
    assert.equal(invitePreview({ ...poll, optionDates: ['2027-01-09', '2027-01-02', '2027-01-16'] }, 'Kari').when, '3 mulige helger · etter kl. 18', 'Saturdays count as weekends, as on the invitation');
    assert.equal(p.ask, 'poll');
    assert.equal(p.buttons.accept, 'Hvilke dager kan du ikke?');
  });

  it('no date yet: «Dato kommer», and the guest says whether they are in', () => {
    const p = invitePreview({ ...base, dateMode: 'undecided', fixedDate: null, timeHint: 'any', startTime: null }, 'Kari');
    assert.equal(p.when, 'Dato kommer', '«når som helst» says nothing without a day');
    assert.equal(invitePreview({ ...base, dateMode: 'undecided', fixedDate: null, timeHint: 'evening', startTime: null }, 'Kari').when, 'Dato kommer', 'nobody chose «etter kl. 18»');
    assert.equal(p.ask, 'undecided');
    assert.deepEqual(p.buttons, { decline: 'Ikke denne gangen', accept: 'Jeg er med' });
  });

  it('places, a minimum, and a place the group votes on', () => {
    const p = invitePreview({ ...base, maxParticipants: 8, minParticipants: 4, placeName: '', placeOptions: ['Sørenga', 'Frognerbadet'] }, 'Kari');
    assert.deepEqual(p.notes, ['8 plasser', 'Blir noe av når 4 er med']);
    assert.equal(p.place, 'Sted bestemmes sammen');
    assert.equal(invitePreview({ ...base, dateMode: 'poll', optionDates: ['2027-01-02'], minParticipants: 4 }, 'Kari').notes[0], 'Blir noe av hvis minst 4 kan');
  });

  it('an unnamed plan, no place and no words', () => {
    const p = invitePreview({ ...base, title: '   ', placeName: '  ', details: '  ' }, 'Kari');
    assert.equal(p.title, 'Uten navn ennå');
    assert.equal(p.place, null);
    assert.equal(p.details, null);
  });

  it('a festival says how long it lasts, and what a yes leads to', () => {
    const [from, to] = SOMMERBRIS_2027.plan.days.map((d) => d.date);
    const p = invitePreview({ ...base, title: 'Sommerbris 2027', placeName: SOMMERBRIS_2027.place, startTime: '15:00', festival: { presetId: SOMMERBRIS_2027.id, startDate: from, endDate: to, plan: SOMMERBRIS_2027.plan } }, 'Kari');
    assert.equal(p.when, 'Fre 11.–lør 12. jun · fra kl. 15:00');
    assert.equal(p.place, 'Odderøya, Kristiansand');
    assert.match(p.notes[0], /^De velger hvilke dager de vil, innen .* kl\. \d\d:00$/);
    assert.deepEqual(p.notes.slice(1), ['Svar og betal når dagene er satt, så har de plass ved bord', '20-årsgrense']);
    assert.equal(p.ask, 'yesno');
    const without = invitePreview({ ...base, festival: { presetId: null, startDate: from, endDate: to, plan: { ...SOMMERBRIS_2027.plan, noTables: true, ageLimit: null } } }, 'Kari');
    assert.match(without.notes.join('|'), /^De velger hvilke dager de vil[^|]*$/);
    // The day and the table are chosen before it is sent: that is what they see.
    const kind = SOMMERBRIS_2027.plan.categories[0];
    const set = invitePreview({ ...base, festival: { presetId: null, startDate: from, endDate: to, plan: SOMMERBRIS_2027.plan, decided: [to], kind, vorspiel: true } }, 'Kari');
    assert.match(set.when, /^Lør 12\. jun · /);
    assert.match(set.notes[0], new RegExp(`^Bord: ${kind.name} · .* per person$`));
    assert.equal(set.notes[1], 'Vorspiel først');
  });
});
