// Which setting under Varsler decides whether a notification goes out as a push.
// No Deno or Supabase here, so the Node tests can run it (src/lib/__tests__/pushPreferences.test.ts).
//
// The same list lives in the database as public.notification_pref_column (migration 20261219000008),
// which the innsikt views use to tell «muted» from «not delivered». The test in supabase/tests/db.test.mjs
// runs this file against that function for every type and kind, so the two cannot drift apart.

export type PreferenceColumn = 'responses' | 'date_locked' | 'reminders' | 'group_nudges' | 'messages';

// An invitation (`invited`) is not here, so it is always sent: only the phone's own setting can stop it (migration
// 20270107000001). Earlier apps still show a switch for it and write notification_preferences.invites; nothing reads it.
const BY_TYPE: Record<string, PreferenceColumn> = {
  response_received: 'responses',
  all_can: 'responses',
  reminder_respond: 'reminders',
  event_reminder: 'reminders',
  date_locked: 'date_locked',
  event_updated: 'date_locked',
  event_message: 'messages',
  group_nudge: 'group_nudges',
};

// Money is never switched off: these say that someone owes, has paid, or must confirm a payment, and the
// person who misses one is out of pocket. «Du har fått plass» (waitlist_promoted) is
// never switched off either: a place that is not answered passes to the next on the list.
// Cancellations (type event_cancelled) are always sent too.
export const ALWAYS_SENT_KINDS: readonly string[] = [
  'payment_due',
  'payment_reminder',
  'payment_paid',
  'payment_confirm_reminder',
  'payments_collected',
  'tickets_booked',
  'ticket_paid',
  // A seat at the festival table: they owe for it from now on, or no longer do (migration 20270103000001).
  'festival_seat',
  'festival_unbooked',
  'festival_released',
  'waitlist_promoted',
  // The organizer is asked to tell someone a push can't reach (migration 20261225000001).
  'place_without_push',
  'waitlisted_without_push',
  // Something to bring or do: they have it unless they say no, so not hearing would be a yes (migration 20270108000001).
  'bring_given',
  // A step in the 15-minute job failed: only ever sent to the owner (migration 20261222000002).
  'cron_failed',
];

/** Kinds of event_updated that belong under another setting than «Datoer og endringer». */
const BY_KIND: Record<string, PreferenceColumn> = {
  // «Be om å invitere» is no invitation: it goes with the messages, like «Si fra om ledige plasser».
  invite_nudge: 'messages',
  // The list of who brings what: being asked and told about it, and the answers (migration 20270108000001).
  bring_ask: 'reminders',
  bring_freed: 'reminders',
  tasks_open: 'reminders',
  bring_answer: 'responses',
};

/** The setting that can mute this notification, or null when it is always sent (or has no setting). */
export function preferenceFor(type: string, kind?: string | null): PreferenceColumn | null {
  if (type === 'event_cancelled') return null;
  if (type === 'event_updated' && kind && ALWAYS_SENT_KINDS.includes(kind)) return null;
  if (type === 'event_updated' && kind && Object.hasOwn(BY_KIND, kind)) return BY_KIND[kind];
  return BY_TYPE[type] ?? null;
}

/**
 * Is this push switched off by the person's settings? `prefs` is their row in notification_preferences,
 * or null when they have none (nobody is muted then). Only an explicit false mutes.
 */
export function mutedBy(prefs: Record<string, unknown> | null | undefined, type: string, kind?: string | null): boolean {
  const column = preferenceFor(type, kind);
  return column !== null && prefs?.[column] === false;
}

/** `data.kind` of a notification, if it has one. */
export function kindOf(data: unknown): string | null {
  const kind = (data as { kind?: unknown } | null | undefined)?.kind;
  return typeof kind === 'string' ? kind : null;
}
