// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { friendlyError } from '../../data/supabase/errors.ts';

describe('database errors in Norwegian', () => {
  it('an ended personal link and a cancelled event say so', () => {
    assert.equal(friendlyError('ERROR: invite_expired'), 'Invitasjonen er utløpt');
    assert.equal(friendlyError('event_cancelled'), 'Arrangementet er avlyst');
  });

  it('a link that is gone reads as before', () => {
    assert.equal(friendlyError('invite_not_found'), 'Invitasjonen finnes ikke lenger');
  });
});
