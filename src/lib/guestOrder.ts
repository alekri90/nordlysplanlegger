import type { EventMember } from '../data/types';
import type { Host } from './inviters';

/** One line in a guest list. `under`: stands below the one they came in with. */
export type GuestRow = { member: EventMember; under: boolean };

const byName = (a: EventMember, b: EventMember) =>
  Number(b.role === 'organizer') - Number(a.role === 'organizer') || a.person.name.localeCompare(b.person.name, 'nb') || a.id.localeCompare(b.id);

/**
 * One part of the guest list («Kommer», «Kan ikke»): the organizer first, then by name, with those a participant
 * invited or brought right below them. Somebody whose host stands in another part is sorted by their own name.
 * Everybody comes out once, also when two have invited each other.
 */
export function guestRows(members: EventMember[], from: Map<string, Host>): GuestRow[] {
  const here = new Set(members.map((m) => m.id));
  const below = new Map<string, EventMember[]>();
  const tops: EventMember[] = [];
  for (const m of [...members].sort(byName)) {
    const host = from.get(m.id)?.member.id;
    if (host && here.has(host)) below.set(host, [...(below.get(host) ?? []), m]);
    else tops.push(m);
  }
  const rows: GuestRow[] = [];
  const done = new Set<string>();
  const add = (m: EventMember, under: boolean) => {
    if (done.has(m.id)) return;
    done.add(m.id);
    rows.push({ member: m, under });
    for (const x of below.get(m.id) ?? []) add(x, true);
  };
  for (const m of tops) add(m, false);
  // Only those in a ring are left: nobody in it stands on top.
  for (const m of [...members].sort(byName)) add(m, false);
  return rows;
}

/** How many rows a long list shows before «Vis alle»: about `to`, and never part of a group. All of them when that hides one or none. */
export function foldAt(rows: GuestRow[], over: number, to: number): number {
  if (rows.length <= over) return rows.length;
  let n = to;
  while (n < rows.length && rows[n].under) n++;
  return rows.length - n < 2 ? rows.length : n;
}

/** A guest without an account has the name somebody typed, and the organizer can change it. Everybody else has chosen theirs. */
export const canRename = (m: EventMember): boolean => m.role === 'guest' && !m.userId && m.person.id !== m.id;
