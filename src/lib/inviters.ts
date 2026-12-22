import type { EventMember, PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { shortNames } from './names.ts';

/**
 * Who invited a participant, by member id: «Maja», or «deg». Only where it was someone else than the
 * organizer: that is the usual case, and the same name on every row would only be noise. Someone who came
 * in before this was kept has no name here.
 */
export function inviters(e: Pick<PlannerEvent, 'members' | 'organizer'>, meId?: string | null): Map<string, string> {
  const guests = e.members.filter((m): m is EventMember & { invitedBy: string } => m.role === 'guest' && !!m.invitedBy && m.invitedBy !== e.organizer.id);
  const people = new Map(e.members.flatMap((m) => (m.userId ? [[m.userId, m.person.name] as const] : [])));
  // «Maja S.» only when two of those who invited are called Maja.
  const names = shortNames([...new Set(guests.map((m) => m.invitedBy))].flatMap((id) => (people.has(id) ? [{ id, name: people.get(id)! }] : [])));
  const out = new Map<string, string>();
  for (const m of guests) {
    const name = m.invitedBy === meId ? 'deg' : names.get(m.invitedBy);
    if (name) out.set(m.id, name);
  }
  return out;
}

/** «Invitert av Maja», or null. */
export const invitedLine = (name: string | undefined): string | null => (name ? `Invitert av ${name}` : null);
