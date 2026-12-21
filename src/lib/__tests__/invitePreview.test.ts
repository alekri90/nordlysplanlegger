// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { invitePreview, type PreviewDraft } from '../invitePreview.ts';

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
    const p = invitePreview(base, 'Alexander Kristensen');
    assert.deepEqual(
      { title: p.title, organizer: p.organizer, when: p.when, place: p.place, ask: p.ask, buttons: p.buttons, invited: p.invited },
      { title: 'Badstu med jentene', organizer: 'Arrangert av Alexander', when: 'Lørdag 26. desember · kl. 18:00', place: 'Sørenga sjøbad', ask: 'yesno', buttons: { decline: 'Kan ikke', accept: 'Kommer' }, invited: 4 },
    );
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
    assert.equal(p.when, 'Dato kommer · når som helst');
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
});
