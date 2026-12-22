// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { friendlyError } from '../../data/supabase/errors.ts';

describe('database errors in Norwegian', () => {
  it('an ended personal link and a cancelled event say so', () => {
    assert.equal(friendlyError('ERROR: invite_expired'), 'Invitasjonen er utløpt');
    assert.equal(friendlyError('event_cancelled'), 'Arrangementet er avlyst');
    assert.equal(friendlyError('announced_recently'), 'Du har sagt fra de siste to dagene. Vent litt før du gjør det igjen.');
    assert.equal(friendlyError('guests_cannot_invite'), 'Slå på «Alle som kommer kan invitere» først');
    // The waiting list answers in whole sentences, also in older versions of the app.
    assert.equal(friendlyError('Det er fullt. Last ned appen for å stå på venteliste.'), 'Det er fullt. Last ned appen for å stå på venteliste.');
  });

  it('a link that is gone reads as before', () => {
    assert.equal(friendlyError('invite_not_found'), 'Invitasjonen finnes ikke lenger');
  });
});
