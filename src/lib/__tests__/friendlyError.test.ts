// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { friendlyError } from '../../data/supabase/errors.ts';

describe('database errors in Norwegian', () => {
  it('an ended personal link and a cancelled event say so', () => {
    assert.equal(friendlyError('ERROR: invite_expired'), 'Invitasjonen er utløpt');
    assert.equal(friendlyError('event_cancelled'), 'Arrangementet er avlyst');
    assert.equal(friendlyError('announced_recently'), 'Du har sagt fra de siste to dagene. Vent litt før du gjør det igjen.');
    assert.equal(friendlyError('guests_cannot_invite'), 'Slå på «Alle som kommer kan invitere» først');
    assert.equal(friendlyError('guest_claimed'), 'Denne invitasjonen hører til en konto. Logg inn for å svare.');
    assert.equal(friendlyError('Det har kommet mange svar på kort tid. Prøv igjen om en stund.'), 'Det har kommet mange svar på kort tid. Prøv igjen om en stund.');
    // The waiting list answers in whole sentences, also in older versions of the app.
    assert.equal(friendlyError('Det er fullt. Last ned appen for å stå på venteliste.'), 'Det er fullt. Last ned appen for å stå på venteliste.');
  });

  it('nobody is shown a code or English', () => {
    assert.equal(friendlyError('taken'), 'Noen andre har tatt den allerede');
    assert.equal(friendlyError('seats_taken'), 'Flere sitter allerede på enn det');
    assert.equal(friendlyError('For security purposes, you can only request this after 52 seconds.'), 'Vent 52 sekunder før du ber om en ny kode');
    assert.equal(friendlyError('email rate limit exceeded'), 'Det er sendt mange koder nå. Prøv igjen om litt.');
    assert.equal(friendlyError('Token has expired or is invalid'), 'Koden stemmer ikke eller er utløpt. Prøv igjen, eller få en ny.');
    for (const m of ['some_new_code', 'locked', 'duplicate key value violates unique constraint "x"', 'permission denied for table x', 'Cannot coerce the result to a single JSON object', 'JWT expired', 'Database error saving new user', 'canceling statement due to statement timeout']) {
      assert.equal(friendlyError(m), 'Noe gikk galt. Prøv igjen.', m);
    }
  });

  it('every sentence the database answers with comes through as it is', () => {
    const dir = new URL('../../../supabase/migrations/', import.meta.url);
    const own = new Set<string>();
    for (const f of readdirSync(dir)) for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/raise exception '([A-ZÆØÅ][^']*[æøå ][^']*)'/g)) if (/[æøå]|ikke|Det /.test(m[1])) own.add(m[1].replace('%', 'Ida'));
    assert.ok(own.size >= 6);
    for (const m of own) assert.equal(friendlyError(m), m);
  });

  it('a link that is gone reads as before', () => {
    assert.equal(friendlyError('invite_not_found'), 'Invitasjonen finnes ikke lenger');
  });
});
