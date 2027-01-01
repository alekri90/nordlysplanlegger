import type { EventMember, PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { shortNames } from './names.ts';

type Plan = Pick<PlannerEvent, 'members' | 'organizer'>;

/** Who somebody came in with. `brought`: they come along with them; otherwise they were invited by them. */
export type Host = { member: EventMember; brought: boolean };

/**
 * Who each participant came in with, by member id: whoever brings them along, else whoever invited them. Not
 * the organizer's own invitations: that is the usual case, and the same on every row would only be noise.
 * Someone who came in before this was kept, or with somebody who has left the plan, isn't here.
 */
export function hosts(e: Plan): Map<string, Host> {
  const byId = new Map(e.members.map((m) => [m.id, m]));
  const byUser = new Map(e.members.flatMap((m) => (m.userId ? [[m.userId, m] as const] : [])));
  const out = new Map<string, Host>();
  for (const m of e.members) {
    if (m.role !== 'guest') continue;
    const brought = m.broughtBy ? byId.get(m.broughtBy) : undefined;
    const invited = m.invitedBy && m.invitedBy !== e.organizer.id ? byUser.get(m.invitedBy) : undefined;
    const member = brought ?? invited;
    if (member && member !== m) out.set(m.id, { member, brought: !!brought });
  }
  return out;
}

/** A festival keeps who brings whom with the sign-up (`host`), not on the guest list. */
export function withBringers<E extends Plan>(e: E, people: { memberId: string | null; host: string }[] | null | undefined): E {
  const host = new Map((people ?? []).flatMap((p) => (p.memberId && p.memberId !== p.host ? [[p.memberId, p.host] as const] : [])));
  return host.size ? { ...e, members: e.members.map((m) => (host.has(m.id) ? { ...m, broughtBy: host.get(m.id) } : m)) } : e;
}

/** The same with the name to show: «Maja», or «deg». */
export type Inviter = { name: string; brought: boolean };

export function inviters(e: Plan, meId?: string | null): Map<string, Inviter> {
  const from = hosts(e);
  // «Maja S.» only when two of those who invited are called Maja.
  const names = shortNames([...new Set([...from.values()].map((h) => h.member))].map((m) => ({ id: m.id, name: m.person.name })));
  return new Map([...from].map(([id, h]) => [id, { name: h.member.userId && h.member.userId === meId ? 'deg' : names.get(h.member.id)!, brought: h.brought }]));
}

/** «Invitert av Maja», «Sammen med Maja», or null. */
export const invitedLine = (by: Inviter | undefined): string | null => (by ? `${by.brought ? 'Sammen med' : 'Invitert av'} ${by.name}` : null);
