// Who a notification can reach, and what follows from it: the marks in the guest list, the waiting list,
// «Be om å invitere» and «Si fra om ledige plasser». Pure text and rules, no UI. The server has the same
// rules and has the last word (migration 20261225000001).
import type { EventMember, EventMessage, EventPersonStatus, PlannerEvent } from '../data/types';
import { daysBetween, toISODate, WEEKDAYS, weekday } from './dates.ts';

export const NO_PUSH_LABEL = 'Får ikke varsler';
/** Has the app, but notifications are off on the phone: the one of them who can do something about it. */
export const PUSH_OFF_LABEL = 'Har appen, varsler av';
export const GUEST_LABEL = 'Gjest';

const HOUR = 3_600_000;
/** «Si fra om ledige plasser»: at most every other day per event. */
export const ANNOUNCE_EVERY_MS = 48 * HOUR;
/** «Be om å invitere»: at most every third day per person. */
export const ASK_EVERY_MS = 72 * HOUR;

const first = (name: string) => name.trim().split(/\s+/)[0] || 'Gjesten';

/**
 * The guests the organizer has to tell themselves. Someone without an account always; an account only
 * when the server says so. Before the server has answered (`status` undefined) accounts are left alone.
 */
export function withoutPush(members: EventMember[], status?: EventPersonStatus[]): Set<string> {
  const no = new Set((status ?? []).filter((s) => !s.getsPush).map((s) => s.memberId));
  return new Set(members.filter((m) => m.role === 'guest' && (!m.userId || no.has(m.id))).map((m) => m.id));
}

/** What the organizer side is told about somebody, beside the name. */
export interface Reach {
  /** On the plan without an account. */
  guest: boolean;
  /** Notifications don't reach them, in a few words. Null when they do. */
  silent: string | null;
}

export function reachOf(m: EventMember, noPush: Set<string>, status?: EventPersonStatus[]): Reach {
  const off = !!m.userId && !!status?.find((s) => s.memberId === m.id)?.hasApp;
  return { guest: m.role === 'guest' && !m.userId, silent: noPush.has(m.id) ? (off ? PUSH_OFF_LABEL : NO_PUSH_LABEL) : null };
}

/** The same for a screen reader: «gjest, får ikke varsler». */
export const reachWords = (r: Reach | undefined): string[] => [r?.guest ? GUEST_LABEL.toLowerCase() : null, r?.silent ? r.silent.charAt(0).toLowerCase() + r.silent.slice(1) : null].filter((x): x is string => !!x);

/** Under the guest list: what the marks in it mean, and what to do. Null when there are none. */
export function reachNote(marks: Reach[]): string | null {
  const guests = marks.some((r) => r.guest);
  const silent = marks.some((r) => r.silent);
  if (!guests && !silent) return null;
  return [
    guests ? '«Gjest» betyr at personen ikke har konto i appen.' : null,
    silent ? 'Når varsler ikke kommer fram, må du følge opp selv, for eksempel ved å dele lenken på nytt.' : null,
    marks.some((r) => r.silent === PUSH_OFF_LABEL) ? 'De som har appen, kan slå på varsler igjen under Innstillinger og Varsler.' : null,
  ].filter(Boolean).join(' ');
}

/** A set date that has not started. */
export function eventAhead(e: Pick<PlannerEvent, 'status' | 'selectedDate' | 'startTime'>, now: Date = new Date()): boolean {
  if ((e.status !== 'confirmed' && e.status !== 'date_selected') || !e.selectedDate) return false;
  return e.startTime ? new Date(`${e.selectedDate}T${e.startTime.slice(0, 5)}:00`) > now : e.selectedDate >= toISODate(now);
}

/** Free places, or null without a limit. */
export function freePlaces(e: Pick<PlannerEvent, 'maxParticipants' | 'placesTaken'>): number | null {
  return e.maxParticipants ? Math.max(0, e.maxParticipants - (e.placesTaken ?? 0)) : null;
}

export type AskState = { kind: 'ask' } | { kind: 'asked'; label: string };

/** «Be om å invitere» on someone's row: the button, «Spurt i dag», or nothing. */
export function askState(
  e: PlannerEvent,
  m: EventMember,
  { meId, status, now = new Date() }: { meId?: string | null; status?: EventPersonStatus[]; now?: Date },
): AskState | null {
  const s = status?.find((x) => x.memberId === m.id);
  // Not until we know the push gets there.
  if (!s?.getsPush || m.role !== 'guest' || !m.userId || m.userId === meId || m.status !== 'attending') return null;
  if (!eventAhead(e, now) || freePlaces(e) === 0) return null;
  if (!e.guestsCanInvite && !m.isCohost) return null;
  if (s.askedAt) {
    const at = new Date(s.askedAt);
    if (now.getTime() - at.getTime() < ASK_EVERY_MS) {
      const days = daysBetween(toISODate(at), toISODate(now));
      return { kind: 'asked', label: days <= 0 ? 'Spurt i dag' : days === 1 ? 'Spurt i går' : `Spurt for ${days} dager siden` };
    }
  }
  return { kind: 'ask' };
}

/** Who «Si fra om ledige plasser» can go to: coming, with an account, not yourself. */
export function announceTo(e: PlannerEvent, meId?: string | null): EventMember[] {
  return e.members.filter((m) => m.status === 'attending' && !!m.userId && m.userId !== meId);
}

export type AnnounceState = { kind: 'ready' } | { kind: 'wait'; until: Date };

/** The organizer's button under the places: ready, or when the next one can go. Null when there is nothing to tell. */
export function announceState(e: PlannerEvent, messages: EventMessage[] | undefined, { meId, now = new Date() }: { meId?: string | null; now?: Date }): AnnounceState | null {
  if (!eventAhead(e, now) || !freePlaces(e)) return null;
  const last = (messages ?? []).filter((m) => m.kind === 'seats_open').map((m) => new Date(m.createdAt).getTime()).sort((a, b) => b - a)[0];
  if (last !== undefined && now.getTime() - last < ANNOUNCE_EVERY_MS) return { kind: 'wait', until: new Date(last + ANNOUNCE_EVERY_MS) };
  return announceTo(e, meId).length ? { kind: 'ready' } : null;
}

/** «Du har sagt fra. Du kan gjøre det igjen torsdag kl. 14.» */
export function announceWaitLine(until: Date, now: Date = new Date()): string {
  // To the next whole hour, so it is never too early.
  const at = new Date(Math.ceil(until.getTime() / HOUR) * HOUR);
  const days = daysBetween(toISODate(now), toISODate(at));
  const day = days <= 0 ? 'i dag' : days === 1 ? 'i morgen' : WEEKDAYS[weekday(toISODate(at))];
  return `Du har sagt fra. Du kan gjøre det igjen ${day} kl. ${at.getHours() || '00'}.`;
}

/** The text the organizer can change before sending. */
export function announceText(e: PlannerEvent): string {
  const free = freePlaces(e) ?? 0;
  return `Det er ${free === 1 ? '1 ledig plass' : `${free} ledige plasser`} til ${e.title}. Kjenner du noen som vil være med?`;
}

/** «Jonas», «Jonas og Emil», «Jonas, Emil og 2 til» */
export function namesLine(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}`;
  return `${names.slice(0, 2).join(', ')} og ${names.length - 2} til`;
}

export const firstNames = (members: EventMember[]) => namesLine(members.map((m) => first(m.person.name)));

/** For the organizer, beside something the others get a push about. Null when it reaches everyone. */
export function tellThemLine(members: EventMember[], noPush: Set<string>): string | null {
  const them = members.filter((m) => noPush.has(m.id) && m.status !== 'declined');
  return them.length ? `${firstNames(them)} får ikke varsler, så si fra selv.` : null;
}

/** Locking the date: who hears of it by themselves, and who the organizer has to tell. `what`: «får beskjed med en gang.» */
export function toldNowLine(members: EventMember[], noPush: Set<string>, what: string): string {
  if (!members.some((m) => m.role === 'guest')) return '';
  const tell = tellThemLine(members, noPush);
  if (!tell) return `Alle ${what}`;
  const reached = members.filter((m) => m.role === 'guest' && m.status !== 'declined' && !noPush.has(m.id));
  return reached.length ? `${firstNames(reached)} ${what} ${tell}` : tell;
}

/** Where the page is open: the app, or a browser on some device. */
export type Where = 'app' | 'ios-web' | 'android-web' | 'web';

/**
 * The plan is full and this person can't be told when a place comes free. What they can do about it:
 *   turn_on  in the app, or a browser on Android: notifications are off
 *   profile  in the app without an account
 *   get_app  in a browser on an iPhone or iPad
 *   ask      any other browser (the app is not on Google Play yet): ask the organizer
 * Null when nothing stands in the way, or when we don't know yet (the server says no if it has to).
 */
export type WaitlistGate = 'turn_on' | 'profile' | 'get_app' | 'ask';

export function waitlistGate(p: {
  full: boolean;
  /** My answer. Someone who has a place or is already in line is not stopped. */
  status?: string | null;
  signedIn: boolean;
  /** What the server says about my phones; undefined while loading or after an error. */
  canGetPush?: boolean;
  where: Where;
  /** This browser can show notifications (Android). */
  browser?: boolean;
}): WaitlistGate | null {
  if (!p.full || p.status === 'attending' || p.status === 'waitlisted') return null;
  if (p.signedIn && p.canGetPush !== false) return null;
  if (p.where === 'app') return p.signedIn ? 'turn_on' : 'profile';
  if (p.browser && p.signedIn) return 'turn_on';
  return p.where === 'ios-web' ? 'get_app' : 'ask';
}

/** What the page says instead of «Sett meg på venteliste». */
export function waitlistGateText(gate: WaitlistGate, organizer: string, where: Where): string {
  const then = 'Da får du beskjed med en gang hvis det blir ledig plass.';
  if (gate === 'turn_on') return `Slå på varsler for å stå på venteliste. ${then}`;
  if (gate === 'profile') return `Lag en profil for å stå på venteliste. ${then}`;
  if (gate === 'get_app') return `Last ned appen for å stå på venteliste. ${then}`;
  return `Spør ${organizer} om det blir ledig plass.${where === 'web' ? ' Har du iPhone, kan du stå på venteliste i appen.' : ''}`;
}

/** The message that goes with the link to someone who doesn't get notifications: it fits what they have answered. */
/**
 * `signup`: «Blir du med?» is sent out at a festival. Then the words are about answering and paying, and a seat comes only when
 * it is paid; `in` when theirs is.
 */
export function followUpMessage(e: PlannerEvent, m: EventMember, url: string, when: string | null, signup: 'out' | 'in' | null = null): string | null {
  const hi = `Hei ${first(m.person.name)}!`;
  const what = `${e.title}${when ? ` ${when.charAt(0).toLowerCase()}${when.slice(1)}` : ''}`;
  if (signup === 'in') return `${hi} Du er påmeldt til ${what}. Her ser du planen: ${url}`;
  if (signup === 'out' && m.status !== 'declined') return `${hi} Svar og betal for ${what} her, så er du påmeldt. Plassen din er ikke klar før betalingen er registrert: ${url}`;
  if (e.activityType === 'trip' && m.status === 'attending') return `${hi} Her er planen for ${what}. Du ser hvem som er der når, og hva dere kan bestille: ${url}`;
  if (e.activityType === 'trip' && m.status === 'responded') return `${hi} Her er planen for ${what}. Se forslagene, og stem når avstemningen er i gang: ${url}`;
  // «Du har plass» would be about a table here.
  if (e.activityType === 'festival' && m.status === 'attending') return `${hi} Her er planen for ${what}. Si hvilke dager du kan, og se om det er lagt ut bord: ${url}`;
  if (m.status === 'attending' && e.selectedDate) return `${hi} Du har plass på ${what}. Her ser du planen: ${url}`;
  if (m.status === 'waitlisted') return `${hi} Det er fullt på ${what}, så du står på venteliste. Jeg sier fra hvis det blir plass. Her ser du planen: ${url}`;
  // Not answered, or no: the ordinary invitation fits.
  return null;
}
