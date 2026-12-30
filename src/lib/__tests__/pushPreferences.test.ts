// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { kindOf, mutedBy, preferenceFor } from '../../../supabase/functions/push-dispatch/preferences.ts';

/** What must reach people, by type. A kind added later under these types is always sent too. */
const MUST: [string, (string | null)[]][] = [
  // Somebody waits for an answer, or the organizer has to decide.
  ['invited', [null, 'series_poll', 'poll_started', 'role_request']],
  ['reminder_respond', [null, 'respond', 'seen_reminder', 'manual_reminder', 'missing_reminder', 'question_reminder', 'deadline_reminder', 'trip_deadline', 'festival_reminder', 'autolock_warning']],
  ['event_reminder', ['confirm']],
  ['all_can', [null, 'deadline_passed', 'festival_vote_open']],
  // The list, and what you are asked to take.
  ['event_updated', ['tasks_open', 'bring_given', 'bring_ask', 'bring_freed', 'bring_changed', 'bring_remind']],
  // The plan changes.
  ['date_locked', [null, 'deadline_locked', 'trip_decided', 'festival_decided']],
  ['event_updated', [null, 'poll', 'poll_closed', 'answer_set', 'waitlisted', 'role_assigned', 'min_reached', 'trip_changed', 'festival_changed', 'festival_closed']],
  ['event_cancelled', [null, 'cancelled', 'role_cancelled']],
  // Money, places, and the owner's own alarm.
  ['event_updated', ['expenses_ask', 'expenses_reminder', 'expenses_answered', 'payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected', 'tickets_booked', 'ticket_paid', 'festival_seat', 'festival_unbooked', 'festival_released', 'waitlist_promoted', 'place_without_push', 'waitlisted_without_push', 'cron_failed']],
];

/** Everything off, as an earlier app can have written it. */
const allOff = { invites: false, responses: false, yes_responses: false, date_locked: false, reminders: false, group_nudges: false, messages: false };

describe('push preferences: which setting can mute a push', () => {
  it('what waits for you, what changes, money, places and cancellations are never muted', () => {
    for (const [type, kinds] of MUST) {
      for (const kind of kinds) {
        assert.equal(preferenceFor(type, kind), null, `${type} / ${kind}`);
        assert.equal(mutedBy(allOff, type, kind), false, `${type} / ${kind}`);
      }
    }
  });

  it('a new kind of change is sent until somebody gives it a switch', () => {
    assert.equal(preferenceFor('event_updated', 'something_new'), null);
    assert.equal(preferenceFor('reminder_respond', 'something_new'), null);
  });

  it('being asked to invite follows «Beskjeder», and the answer to a task follows «Svar»', () => {
    assert.equal(preferenceFor('event_updated', 'invite_nudge'), 'messages');
    assert.equal(mutedBy({ messages: false }, 'event_updated', 'invite_nudge'), true);
    assert.equal(mutedBy({ invites: false, date_locked: false }, 'event_updated', 'invite_nudge'), false);
    assert.equal(preferenceFor('event_updated', 'bring_answer'), 'responses');
  });

  it('a kind counts only under its own type', () => {
    assert.equal(preferenceFor('event_reminder', 'invite_nudge'), 'reminders');
    assert.equal(preferenceFor('response_received', 'confirm'), 'responses');
  });

  it('chat has a setting of its own', () => {
    assert.equal(preferenceFor('event_message'), 'messages');
  });

  it('the rest follows the setting it always did', () => {
    assert.equal(preferenceFor('response_received', 'yes'), 'responses');
    for (const kind of ['weekly', 'day_before', 'soon', 'photos_prompt']) assert.equal(preferenceFor('event_reminder', kind), 'reminders', kind);
    assert.equal(preferenceFor('group_nudge'), 'group_nudges');
  });

  it('a type with no setting is always sent', () => {
    for (const type of ['friend_request', 'friend_accepted', 'group_added', 'something_new']) {
      assert.equal(preferenceFor(type), null, type);
    }
  });

  it('reads the kind from data, and only when it is text', () => {
    assert.equal(kindOf({ kind: 'payment_due', url: '/event/1' }), 'payment_due');
    assert.equal(kindOf({ kind: 7 }), null);
    assert.equal(kindOf({}), null);
    assert.equal(kindOf(null), null);
    assert.equal(kindOf(undefined), null);
  });
});

describe('push preferences: the decision index.ts makes', () => {
  it('a switch that is off mutes what it controls, and only that', () => {
    assert.equal(mutedBy({ messages: false }, 'event_message'), true);
    assert.equal(mutedBy({ messages: false }, 'event_reminder', 'soon'), false, 'chat off does not mute «Om 2 timer»');
    assert.equal(mutedBy({ reminders: false }, 'event_reminder', 'soon'), true);
    assert.equal(mutedBy({ reminders: false }, 'reminder_respond', 'missing_reminder'), false, 'nor what somebody waits for');
    assert.equal(mutedBy({ responses: false }, 'response_received', 'yes'), true);
    assert.equal(mutedBy({ group_nudges: false }, 'group_nudge'), true);
  });

  it('no row, a missing column or a value that is not false mutes nothing', () => {
    assert.equal(mutedBy(null, 'event_message'), false);
    assert.equal(mutedBy(undefined, 'event_message'), false);
    assert.equal(mutedBy({}, 'event_message'), false, 'the messages column does not exist yet');
    assert.equal(mutedBy({ messages: null }, 'event_message'), false);
    assert.equal(mutedBy({ messages: 0 }, 'event_message'), false);
  });

  it('a type with no setting is never muted', () => {
    assert.equal(mutedBy(allOff, 'friend_request'), false);
    assert.equal(mutedBy(allOff, 'something_new', 'payment_due'), false);
  });
});
