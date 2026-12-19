// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ALWAYS_SENT_KINDS, kindOf, preferenceFor } from '../../../supabase/functions/push-dispatch/preferences.ts';

describe('push preferences: which setting can mute a push', () => {
  it('a cancellation is never muted, whatever it is about', () => {
    assert.equal(preferenceFor('event_cancelled'), null);
    assert.equal(preferenceFor('event_cancelled', 'cancelled'), null);
    assert.equal(preferenceFor('event_cancelled', 'role_cancelled'), null);
  });

  it('money is never muted: someone owes, has paid, or has to confirm', () => {
    for (const kind of ['payment_due', 'payment_reminder', 'payment_paid', 'payment_confirm_reminder', 'payments_collected', 'tickets_booked', 'ticket_paid']) {
      assert.equal(preferenceFor('event_updated', kind), null, kind);
    }
    assert.deepEqual([...ALWAYS_SENT_KINDS].sort(), ['payment_confirm_reminder', 'payment_due', 'payment_paid', 'payment_reminder', 'payments_collected', 'ticket_paid', 'tickets_booked']);
  });

  it('other changes to an event stay under «Datoer og endringer»', () => {
    for (const kind of [undefined, null, 'waitlist_promoted', 'waitlisted', 'poll_started', 'bring_ask', 'role_assigned', 'min_reached']) {
      assert.equal(preferenceFor('event_updated', kind), 'date_locked', String(kind));
    }
    assert.equal(preferenceFor('date_locked'), 'date_locked');
  });

  it('a payment kind on another type does not switch the setting off', () => {
    assert.equal(preferenceFor('date_locked', 'payment_due'), 'date_locked');
    assert.equal(preferenceFor('invited', 'payment_due'), 'invites');
  });

  it('chat has a setting of its own', () => {
    assert.equal(preferenceFor('event_message'), 'messages');
  });

  it('the rest follows the setting it always did', () => {
    assert.equal(preferenceFor('invited'), 'invites');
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
