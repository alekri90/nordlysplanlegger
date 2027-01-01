import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { answerWayLine, appReasons, canAddWithoutAccount, needsAccount, shareWayLine } from '../answerWay.ts';

describe('needsAccount: «Med appen» and the shared link', () => {
  const open = { appRequired: true, signedIn: false, personal: false };
  test('somebody new needs one, also after «kan ikke»', () => {
    for (const status of [undefined, null, 'invited', 'opened', 'declined']) assert.equal(needsAccount({ ...open, status }), true, String(status));
  });
  test('not on «Enkel», not signed in, and not with a link of their own', () => {
    assert.equal(needsAccount({ ...open, appRequired: false }), false);
    assert.equal(needsAccount({ ...open, appRequired: undefined }), false, 'a server from before');
    assert.equal(needsAccount({ ...open, signedIn: true }), false);
    assert.equal(needsAccount({ ...open, personal: true }), false);
  });
  test('those who had answered when it was turned on go on as before', () => {
    for (const status of ['attending', 'waitlisted', 'responded']) assert.equal(needsAccount({ ...open, status }), false, status);
  });
});

test('only the owner adds somebody without an account when it is locked', () => {
  assert.equal(canAddWithoutAccount({ appRequired: true }, true), true);
  assert.equal(canAddWithoutAccount({ appRequired: true }, false), false);
  assert.equal(canAddWithoutAccount({ appRequired: false }, false), true);
  assert.equal(canAddWithoutAccount({}, false), true);
});

describe('the hint about the app', () => {
  const plan = { activityType: null, blocks: [], program: [], bringItems: [], price: null };
  test('nothing to hint about on a plain evening', () => assert.deepEqual(appReasons(plan), []));
  test('a program that is filled in, things to bring, and money to the organizer', () => {
    assert.deepEqual(appReasons({ ...plan, blocks: ['program'] }), [], 'an empty program');
    assert.deepEqual(appReasons({ ...plan, blocks: ['program'], program: [{}], bringItems: ['Is'], price: { mode: 'split' } }), ['program', 'oppgaver', 'penger']);
    assert.deepEqual(appReasons({ ...plan, price: { mode: 'per_person', paidTo: 'venue' } }), [], 'paid at the door');
    assert.deepEqual(appReasons({ ...plan, price: { mode: 'per_person', paidTo: 'organizer' } }), ['penger']);
  });
  test('it is said, never chosen', () => {
    assert.equal(answerWayLine(false, []), 'Enkel. De svarer rett på lenken, uten app.');
    assert.equal(answerWayLine(false, ['program']), 'Enkel, uten app. «Med appen» passer ofte bedre når det er program.');
    assert.equal(answerWayLine(false, ['program', 'oppgaver', 'penger']), 'Enkel, uten app. «Med appen» passer ofte bedre når det er program, oppgaver og penger.');
    assert.equal(answerWayLine(true, ['program']), 'Med appen. De lager bruker før de kan si ja.');
  });
});

test('where the link is shared: what the choice means for those who get it', () => {
  assert.match(shareWayLine(false), /rett på lenken/);
  // The link is the same one, so it also counts for those who have it already.
  assert.match(shareWayLine(true), /bruker i appen.*før de kan si ja.*fått lenken før/);
});
