// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { lastDay, signupChoices, signupClosed, signupNote, signupUntilFor } from '../signupUntil.ts';

const party = { selectedDate: '2027-06-19', signupUntil: '2027-06-12' };

describe('«Påmelding med frist»', () => {
  it('the last day itself counts, and the day after is too late', () => {
    assert.deepEqual(['2027-06-11', '2027-06-12', '2027-06-13'].map((d) => signupClosed(party, d)), [false, false, true]);
    assert.equal(signupClosed({ ...party, signupUntil: null }, '2027-06-13'), false);
  });

  it('a party moved to before the last day is the limit itself', () => {
    const moved = { selectedDate: '2027-06-10', signupUntil: '2027-06-12' };
    assert.equal(lastDay(moved), '2027-06-10');
    assert.equal(signupClosed(moved, '2027-06-11'), true);
    // No date yet: the last day stands by itself.
    assert.equal(lastDay({ selectedDate: null, signupUntil: '2027-06-12' }), '2027-06-12');
  });

  it('says when, that it is today, that it is closed, and nothing once the party has been', () => {
    assert.equal(signupNote(party, '2027-06-01'), 'Svar innen lør 12. juni');
    assert.equal(signupNote(party, '2027-06-12'), 'Siste dag å melde seg på er i dag');
    assert.equal(signupNote(party, '2027-06-19'), 'Påmeldingen er stengt');
    assert.equal(signupNote(party, '2027-06-20'), null);
    assert.equal(signupNote({ selectedDate: '2027-06-19', signupUntil: null }, '2027-06-01'), null);
  });
});

describe('the last day, before anybody has chosen one', () => {
  const at = (now: string) => signupUntilFor('auto', '2027-06-19', now);

  it('leaves more time the longer there is left', () => {
    assert.equal(at('2027-05-01'), '2027-06-12');
    assert.equal(at('2027-06-05'), '2027-06-12');
    assert.equal(at('2027-06-06'), '2027-06-16');
    assert.equal(at('2027-06-14'), '2027-06-16');
    assert.equal(at('2027-06-17'), '2027-06-18');
    assert.equal(at('2027-06-18'), null, 'tomorrow: no time for one');
  });

  it('is never a day that has been, and follows the party', () => {
    for (let d = 1; d <= 19; d++) {
      const now = `2027-06-${String(d).padStart(2, '0')}`;
      for (const before of ['auto', 7, 3, 1] as const) {
        const until = signupUntilFor(before, '2027-06-19', now);
        assert.ok(!until || (until >= now && until < '2027-06-19'), `${before} ${now} ${until}`);
      }
    }
    assert.equal(signupUntilFor(3, '2027-06-26', '2027-05-01'), '2027-06-23');
    // A week before has been, so what fits is used.
    assert.equal(signupUntilFor(7, '2027-06-19', '2027-06-15'), '2027-06-18');
  });

  it('none is none, also without a day for the party', () => {
    assert.equal(signupUntilFor(null, '2027-06-19', '2027-05-01'), null);
    assert.equal(signupUntilFor('auto', null, '2027-05-01'), null);
  });

  it('offers only what there is time for', () => {
    const labels = (now: string) => signupChoices('2027-06-19', now).map((c) => c.label);
    assert.deepEqual(labels('2027-06-12'), ['En uke før', '3 dager før', 'Dagen før']);
    assert.deepEqual(labels('2027-06-13'), ['3 dager før', 'Dagen før']);
    assert.deepEqual(labels('2027-06-19'), []);
  });
});
