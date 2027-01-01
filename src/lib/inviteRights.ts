// Who can invite, and what the event page says about it. Pure text and rules, no UI.
import type { PlannerEvent } from '../data/types';
import { today } from './dates.ts';

/** The switch on the event page and in the menu: one set of words everywhere. */
export const GUESTS_CAN_INVITE_TITLE = 'Alle som kommer kan invitere';
export const GUESTS_CAN_INVITE_LABEL = 'Alle som kommer kan invitere';

export function guestsCanInviteSubtitle(on: boolean): string {
  return on ? 'Deltakerne kan invitere venner' : 'Bare du og medarrangørene kan invitere';
}

export type InviteRightView = {
  kind: 'cohost' | 'guest';
  title: string;
  body: string;
};

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'Arrangøren';
}

/** The date has gone by. Guests can't invite then (the server says the same); organizers still can. */
export function datePassed(e: Pick<PlannerEvent, 'selectedDate'>, now: string = today()): boolean {
  return !!e.selectedDate && e.selectedDate < now;
}

/** Who the guest list and the page count as coming: those who said yes, and the organizer unless they said no. */
function comingCount(e: PlannerEvent): number {
  return e.members.filter((m) => m.status === 'attending' || (m.role === 'organizer' && m.status !== 'declined')).length;
}

/** The seat sentence for a guest, or null when the event has no limit. */
function guestSeatsLine(e: PlannerEvent): string | null {
  if (!e.maxParticipants) return null;
  const free = Math.max(0, e.maxParticipants - (e.placesTaken ?? 0));
  if (free === 0) return 'Det er fullt nå. Nye med appen kan stå på venteliste.';
  return free === 1 ? 'Det er 1 ledig plass.' : `Det er ${free} ledige plasser.`;
}

/**
 * The card a viewer sees for inviting: co-host, or a guest who is coming and may invite.
 * Null for the owner (the owner gets the seats card), declined, not answered, waitlisted,
 * no right, and for completed or cancelled events.
 */
export function inviteRightView(e: PlannerEvent, meId?: string | null, now: string = today()): InviteRightView | null {
  if (e.status === 'completed' || e.status === 'cancelled' || datePassed(e, now)) return null;
  if (!meId || e.organizer.id === meId) return null;
  const mine = e.members.find((m) => m.userId === meId);
  if (!mine) return null;
  // «Bare med appen»: known before they ask somebody along.
  const users = e.appRequired ? 'Alle må ha bruker i appen.' : null;
  if (mine.isCohost) {
    return { kind: 'cohost', title: 'Du er medarrangør', body: ['Du kan invitere og endre planen.', users].filter(Boolean).join(' ') };
  }
  if (mine.role === 'organizer' || mine.status !== 'attending' || !e.guestsCanInvite) return null;
  const seats = guestSeatsLine(e);
  const body = [`${firstName(e.organizer.name)} har åpnet for at alle som kommer kan invitere.`, users, seats].filter(Boolean).join(' ');
  return { kind: 'guest', title: 'Du kan invitere flere', body };
}

/**
 * The organizer's seats heading on the event page. Before a date is set people answer about days, not
 * whether they come, so then it only says how many places there are (the photo above says who answered).
 * `along`: those who come with somebody, without an answer of their own (festival).
 */
export function seatsHeading(e: PlannerEvent, along = 0): string {
  if (e.status !== 'confirmed' && e.status !== 'date_selected') {
    return e.maxParticipants ? `Plass til ${e.maxParticipants}` : 'Ingen plassgrense';
  }
  const coming = e.comingTotal ?? comingCount(e) + along;
  if (e.maxParticipants) {
    const max = e.maxParticipants;
    const free = Math.max(0, max - (e.placesTaken ?? 0));
    if (free === 0) {
      const waiting = e.members.filter((m) => m.status === 'waitlisted').length;
      return waiting ? `Fullt · ${waiting} venter` : 'Fullt';
    }
    return free === 1 ? `1 ledig plass av ${max}` : `${free} ledige plasser av ${max}`;
  }
  return coming ? `Ingen plassgrense · ${coming} kommer` : 'Ingen plassgrense';
}
