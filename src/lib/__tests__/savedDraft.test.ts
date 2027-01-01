// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { hasContent, isFreshStart, resumeStep, SAVED_DRAFT_VERSION, savedDraftLine, shouldSave, usableSaved, type SavedDraft } from '../savedDraft.ts';

const empty = { title: '', memberIds: [] as string[], guestIds: [] as string[], guestNames: [] as string[] };
const fresh = { ...empty, source: 'new' as const, groupId: null, existingEventId: null, activityType: null, fixedDate: null, fromCalendar: null, spontaneous: false };
const now = new Date('2026-12-19T12:00:00');
const saved = (over: Partial<SavedDraft> = {}, draft: SavedDraft['draft'] = { title: 'Badstu', memberIds: ['u1'], guestNames: ['Kari'] }): SavedDraft => ({
  v: SAVED_DRAFT_VERSION,
  savedAt: '2026-12-18T20:00:00',
  ownerId: 'me',
  step: '/create/who',
  draft,
  ...over,
});

describe('saved plan: what is kept', () => {
  it('a name or people is worth keeping; an empty start is not', () => {
    assert.equal(hasContent(empty), false);
    assert.equal(hasContent({ ...empty, title: '  ' }), false);
    assert.equal(hasContent({ ...empty, title: 'Badstu' }), true);
    assert.equal(hasContent({ ...empty, guestNames: ['Kari'] }), true);
  });

  it('kept on every step of the flow, but not on «Sendt», outside it, or for an existing event', () => {
    const d = { ...empty, title: 'Badstu', existingEventId: null };
    assert.equal(shouldSave(d, '/create'), true);
    assert.equal(shouldSave(d, '/create/who'), true);
    assert.equal(shouldSave(d, '/create/sent'), false);
    assert.equal(shouldSave(d, '/auth'), false);
    assert.equal(shouldSave(d, '/createx'), false);
    assert.equal(shouldSave({ ...d, existingEventId: 'e1' }, '/create/dates'), false);
    assert.equal(shouldSave({ ...empty, existingEventId: null }, '/create/who'), false);
  });

  it('a fresh start is only «Planlegg noe» with nothing chosen', () => {
    assert.equal(isFreshStart(fresh), true);
    assert.equal(isFreshStart({ ...fresh, title: 'Pizza' }), false);
    assert.equal(isFreshStart({ ...fresh, source: 'group' }), false);
    assert.equal(isFreshStart({ ...fresh, groupId: 'g1' }), false);
    assert.equal(isFreshStart({ ...fresh, fixedDate: '2027-01-08' }), false, 'a day chosen in the calendar');
    assert.equal(isFreshStart({ ...fresh, spontaneous: true }), false);
    assert.equal(isFreshStart({ ...fresh, activityType: 'aufguss' }), false);
  });
});

describe('saved plan: what may be offered', () => {
  it('the owner gets it back, within a week', () => {
    assert.ok(usableSaved(saved(), 'me', now));
    assert.equal(usableSaved(saved({ savedAt: '2026-12-11T11:00:00' }), 'me', now), null, 'more than 7 days');
    assert.ok(usableSaved(saved({ savedAt: '2026-12-12T13:00:00' }), 'me', now));
  });

  it('never to someone else; one made before signing in goes to whoever signs in', () => {
    assert.equal(usableSaved(saved(), 'someone-else', now), null);
    assert.equal(usableSaved(saved(), null, now), null);
    assert.ok(usableSaved(saved({ ownerId: null }), 'me', now));
    assert.ok(usableSaved(saved({ ownerId: null }), null, now));
  });

  it('broken, old-version, empty or existing-event plans are not offered', () => {
    for (const raw of [null, 'x', 42, {}, { ...saved(), v: 0 }, { ...saved(), draft: null }, { ...saved(), savedAt: 'nonsense' }, { ...saved(), step: 3 }]) {
      assert.equal(usableSaved(raw, 'me', now), null, JSON.stringify(raw));
    }
    assert.equal(usableSaved(saved({}, { title: ' ' }), 'me', now), null);
    assert.equal(usableSaved(saved({}, { title: 'Badstu', existingEventId: 'e1' }), 'me', now), null);
    assert.equal(usableSaved(saved({ savedAt: '2026-12-25T12:00:00' }), 'me', now), null, 'a clock far in the future');
  });

  it('«Fortsett» goes back to the step, never to «Sendt» or the ideas', () => {
    assert.equal(resumeStep('/create/who'), '/create/who');
    assert.equal(resumeStep('/create/when'), '/create/when');
    assert.equal(resumeStep('/create'), null);
    assert.equal(resumeStep('/create/sent'), null);
    assert.equal(resumeStep('/create/inspiration'), null);
    assert.equal(resumeStep('/create/ready'), null);
    assert.equal(resumeStep('/create/discover'), null);
    assert.equal(resumeStep('/create/preview'), '/create/who', 'a look at the invitation resumes on the last step');
    assert.equal(resumeStep('/create/ask'), '/create/who', 'the questions belong to the last step');
    assert.equal(resumeStep('/event/123'), null);
    assert.equal(resumeStep('/create/who/../../event'), null);
  });

  it('the card says what it is and when it was left', () => {
    assert.deepEqual(savedDraftLine(saved(), now), { title: 'Badstu', meta: '2 personer · lagret i går' });
    assert.deepEqual(savedDraftLine(saved({ savedAt: '2026-12-19T08:00:00' }, { title: 'Quiz', guestNames: ['Ola'] }), now), { title: 'Quiz', meta: '1 person · lagret i dag' });
    assert.deepEqual(savedDraftLine(saved({ savedAt: '2026-12-15T08:00:00' }, { title: '', memberIds: ['a'] }), now), { title: 'Uten navn', meta: '1 person · lagret for 4 dager siden' });
    assert.deepEqual(savedDraftLine(saved({}, { title: 'Middag' }), now), { title: 'Middag', meta: 'lagret i går' });
  });
});
