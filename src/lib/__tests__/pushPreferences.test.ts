// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ALWAYS_SENT_KINDS, kindOf, mutedBy, preferenceFor } from '../../../supabase/functions/push-dispatch/preferences.ts';

describe('push preferences: which setting can mute a push', () => {
  it('a cancellation is never muted, whatever it is about', () => {
    assert.equal(preferenceFor('event_cancelled'), null);
    assert.equal(preferenceFor('event_cancelled', 'cancelled'), null);
    assert.equal(preferenceFor('event_cancelled', 'role_cancelled'), null);
  });

  it('money is never muted: someone owes, has paid, or has to confirm', () => {
    for (const kind of ['payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected', 'tickets_booked', 'ticket_paid', 'festival_seat', 'festival_unbooked', 'festival_released', 'cron_failed']) {
      assert.equal(preferenceFor('event_updated', kind), null, kind);
    }
    assert.deepEqual([...ALWAYS_SENT_KINDS].sort(), ['bring_given', 'cron_failed', 'festival_released', 'festival_seat', 'festival_unbooked', 'payment_confirm_reminder', 'payment_due', 'payment_paid', 'payment_reminder', 'payments_collected', 'place_without_push', 'ticket_paid', 'tickets_booked', 'waitlist_promoted', 'waitlisted_without_push']);
  });

  it('an invitation is never muted, also for those who switched it off in an earlier app', () => {
    for (const kind of [undefined, null, 'series_poll', 'poll_started', 'role_request', 'something_new']) {
      assert.equal(preferenceFor('invited', kind), null, String(kind));
      assert.equal(mutedBy({ invites: false }, 'invited', kind), false, String(kind));
    }
  });

  it('the organizer always hears about someone a push can\'t reach; being asked to invite follows «Beskjeder»', () => {
    assert.equal(preferenceFor('event_updated', 'place_without_push'), null);
    assert.equal(preferenceFor('event_updated', 'waitlisted_without_push'), null);
    assert.equal(preferenceFor('event_updated', 'invite_nudge'), 'messages');
    assert.equal(mutedBy({ messages: false }, 'event_updated', 'invite_nudge'), true);
    assert.equal(mutedBy({ invites: false }, 'event_updated', 'invite_nudge'), false);
    assert.equal(mutedBy({ date_locked: false }, 'event_updated', 'invite_nudge'), false);
  });

  it('the list: being given something is always told, the rest is a reminder or an answer', () => {
    assert.equal(preferenceFor('event_updated', 'bring_given'), null);
    for (const kind of ['bring_ask', 'bring_freed', 'tasks_open']) assert.equal(preferenceFor('event_updated', kind), 'reminders', kind);
    assert.equal(preferenceFor('event_updated', 'bring_answer'), 'responses');
    assert.equal(mutedBy({ reminders: false, date_locked: false, responses: false }, 'event_updated', 'bring_given'), false);
  });

  it('other changes to an event stay under «Datoer og endringer»', () => {
    for (const kind of [undefined, null, 'waitlisted', 'poll_started', 'role_assigned', 'min_reached']) {
      assert.equal(preferenceFor('event_updated', kind), 'date_locked', String(kind));
    }
    assert.equal(preferenceFor('date_locked'), 'date_locked');
  });

  it('a payment kind on another type does not switch the setting off', () => {
    assert.equal(preferenceFor('date_locked', 'payment_due'), 'date_locked');
    assert.equal(preferenceFor('reminder_respond', 'payment_due'), 'reminders');
  });

  it('chat has a setting of its own', () => {
    assert.equal(preferenceFor('event_message'), 'messages');
  });

  it('the rest follows the setting it always did', () => {
    assert.equal(preferenceFor('response_received', 'yes'), 'responses');
    assert.equal(preferenceFor('all_can'), 'responses');
    assert.equal(preferenceFor('reminder_respond'), 'reminders');
    assert.equal(preferenceFor('event_reminder', 'soon'), 'reminders');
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
  const allOff = { invites: false, responses: false, date_locked: false, reminders: false, group_nudges: false, messages: false };

  it('someone who switched everything off still gets invitations, cancellations and money', () => {
    assert.equal(mutedBy(allOff, 'invited'), false);
    assert.equal(mutedBy(allOff, 'event_cancelled', 'cancelled'), false);
    assert.equal(mutedBy(allOff, 'event_cancelled', 'role_cancelled'), false);
    for (const kind of ALWAYS_SENT_KINDS) assert.equal(mutedBy(allOff, 'event_updated', kind), false, kind);
  });

  it('a switch that is off mutes what it controls, and only that', () => {
    assert.equal(mutedBy({ date_locked: false }, 'event_updated', 'poll_started'), true);
    assert.equal(mutedBy({ date_locked: false }, 'date_locked'), true);
    assert.equal(mutedBy({ date_locked: false, messages: true }, 'event_message'), false, 'dates off does not mute chat');
    assert.equal(mutedBy({ messages: false }, 'event_message'), true);
    assert.equal(mutedBy({ messages: false }, 'event_updated', 'poll_started'), false, 'chat off does not mute dates');
    assert.equal(mutedBy({ reminders: false }, 'event_reminder', 'soon'), true);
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
