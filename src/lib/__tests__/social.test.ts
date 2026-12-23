// Client-side mirrors of the social rules. The database is the authority (see supabase/tests).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { suggestGroupName } from '../groupName.ts';
import { givenName, shortNames } from '../names.ts';
import { normalizeUsername, sanitizeUsernameInput, usernameFormatProblem, usernameFromName } from '../username.ts';

describe('usernames', () => {
  it('normalizes case, @ and whitespace', () => {
    assert.equal(normalizeUsername(' @Alexander '), 'alexander');
    assert.equal(normalizeUsername('@ALEXANDER'), normalizeUsername('alexander'));
  });

  it('accepts letters, digits, underscore and dots', () => {
    for (const ok of ['alexander', 'alex.k', 'alex90', 'kortpetter', 'a_b']) assert.equal(usernameFormatProblem(ok), null, ok);
  });

  it('rejects bad formats and reserved names', () => {
    assert.equal(usernameFormatProblem('ab'), 'too_short');
    assert.equal(usernameFormatProblem('x'.repeat(25)), 'too_long');
    assert.equal(usernameFormatProblem('alex k'), 'invalid_chars');
    assert.equal(usernameFormatProblem('.alex'), 'invalid_dots');
    assert.equal(usernameFormatProblem('al..ex'), 'invalid_dots');
    assert.equal(usernameFormatProblem('admin'), 'reserved');
    assert.equal(usernameFormatProblem('support_team'), 'reserved');
    assert.equal(usernameFormatProblem('help'), 'reserved');
  });

  it('sanitizes typing without losing case', () => {
    assert.equal(sanitizeUsernameInput('@Alex K!'), 'AlexK');
    assert.equal(sanitizeUsernameInput('bjørn'), 'bjorn');
    assert.equal(usernameFromName('Alexander Kristensen'), 'alexander');
  });
});

describe('suggestGroupName', () => {
  it('derives a short group name from the event title', () => {
    assert.equal(suggestGroupName('Quiz hos Alexander'), 'Quiz');
    assert.equal(suggestGroupName('Badstu med jentene'), 'Jentene');
    assert.equal(suggestGroupName('Spillkveld'), 'Spill');
    assert.equal(suggestGroupName('Middag'), 'Middag');
  });
});

describe('shortNames', () => {
  it('uses first names, adding the initial of the next name only when first names collide', () => {
    const names = shortNames([
      { id: 'a', name: 'Alexander Sandvand Kristensen' },
      { id: 'b', name: 'alexander berg' },
      { id: 'c', name: 'Marius Holm' },
      { id: 'd', name: 'Alexander' },
    ]);
    assert.equal(names.get('a'), 'Alexander S.');
    assert.equal(names.get('b'), 'alexander B.');
    assert.equal(names.get('c'), 'Marius');
    assert.equal(names.get('d'), 'Alexander');
  });
  it('uses the whole next name when the initials collide too', () => {
    const names = shortNames([{ id: 'a', name: 'Ida Hansen' }, { id: 'b', name: 'Ida Holm' }]);
    assert.equal(names.get('a'), 'Ida Hansen');
    assert.equal(names.get('b'), 'Ida Holm');
  });
  it('counts the same person once', () => {
    const names = shortNames([{ id: 'a', name: 'Ida Hansen' }, { id: 'a', name: 'Ida Hansen' }]);
    assert.equal(names.get('a'), 'Ida');
  });
});

test('givenName: a «Kan ikke» without a name is not a name', () => {
  assert.equal(givenName({ name: 'Noen' }), null);
  assert.equal(givenName({ name: 'Kari' }), 'Kari');
  assert.equal(givenName(null), null);
});
