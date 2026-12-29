// Which setting under Varsler decides whether a notification goes out as a push.
// No Deno or Supabase here, so the Node tests can run it (src/lib/__tests__/pushPreferences.test.ts).
//
// The same list lives in the database as public.notification_pref_column (migration 20261219000008),
// which the innsikt views use to tell «muted» from «not delivered». The test in supabase/tests/db.test.mjs
// runs this file against that function for every type and kind, so the two cannot drift apart.

// The rule: always sent when somebody needs an answer from you, when a plan you are in changes, and when it is about
// money, a place or a cancellation. Only the phone's own setting can stop those (migration 20270108000001). What can be
// switched off is news, chat, «i morgen» and suggestions. Earlier apps still show a switch for invitations and for dates,
// and write notification_preferences.invites and .date_locked; nothing reads them.

export type PreferenceColumn = 'responses' | 'reminders' | 'group_nudges' | 'messages';

/** The types that have a switch. A type that is not here is always sent. */
const BY_TYPE: Record<string, PreferenceColumn> = {
  response_received: 'responses',
  event_reminder: 'reminders',
  event_message: 'messages',
  group_nudge: 'group_nudges',
};

/** Kinds that go another way than their type. null: always sent. */
const BY_KIND: Record<string, Record<string, PreferenceColumn | null>> = {
  event_updated: {
    // «Be om å invitere» is no invitation: it goes with the messages, like «Si fra om ledige plasser».
    invite_nudge: 'messages',
    // The answer to something the organizer gave or asked for.
    bring_answer: 'responses',
  },
  // «Kortkveld på torsdag – kommer du?» waits for an answer.
  event_reminder: { confirm: null },
};

/** The setting that can mute this notification, or null when it is always sent. */
export function preferenceFor(type: string, kind?: string | null): PreferenceColumn | null {
  const kinds = Object.hasOwn(BY_KIND, type) ? BY_KIND[type] : null;
  if (kinds && kind && Object.hasOwn(kinds, kind)) return kinds[kind];
  return Object.hasOwn(BY_TYPE, type) ? BY_TYPE[type] : null;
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
