import type { EventMember } from '../data/types';

export type GuestGroups = Record<'coming' | 'waitlist' | 'notComing' | 'seen' | 'unseen', EventMember[]>;

/**
 * The guest list in its parts. `showSeen` (organizer side) splits those who haven't answered into seen / not seen.
 * `planning`: a holiday still being planned, where «responded» is in on it (elsewhere it is an answer to a poll).
 */
export function guestGroups(members: EventMember[], showSeen?: boolean, planning?: boolean): GuestGroups {
  const coming = members.filter((m) => m.status === 'attending' || (planning && m.status === 'responded') || (m.role === 'organizer' && m.status !== 'declined'));
  const notComing = members.filter((m) => m.status === 'declined');
  // In line for a place, first first.
  const waitlist = members.filter((m) => m.status === 'waitlisted').sort((a, b) => (a.waitlistedAt ?? '').localeCompare(b.waitlistedAt ?? ''));
  const waiting = members.filter((m) => !coming.includes(m) && !notComing.includes(m) && !waitlist.includes(m));
  const seen = showSeen ? waiting.filter((m) => m.status === 'opened') : [];
  return { coming, waitlist, notComing, seen, unseen: waiting.filter((m) => !seen.includes(m)) };
}
