import type { PlannerEvent } from '../data/types';
import { addDays, daysBetween, formatMedium, today } from './dates.ts';

/**
 * «Påmelding med frist»: the last day to say yes. The database has the same rule (signup_closed), so a yes that comes too late is
 * turned down there too. «Kan ikke» is never too late, and the organizer can always add somebody.
 * No React Native here, so the Node tests can run it.
 */
type Plan = Pick<PlannerEvent, 'selectedDate' | 'signupUntil'>;

export const SIGNUP_CLOSED = 'Påmeldingen er stengt';

/** The last day itself counts. Moved to before that day, the party is the limit. */
export function lastDay(e: Plan): string | null {
  if (!e.signupUntil) return null;
  return e.selectedDate && e.selectedDate < e.signupUntil ? e.selectedDate : e.signupUntil;
}

export function signupClosed(e: Plan, now: string = today()): boolean {
  const last = lastDay(e);
  return !!last && now > last;
}

/** «Svar innen fre 5. juni», for the facts of a plan. Null without a last day, and when the party has been. */
export function signupNote(e: Plan, now: string = today()): string | null {
  const last = lastDay(e);
  if (!last || (e.selectedDate && e.selectedDate < now)) return null;
  if (now > last) return SIGNUP_CLOSED;
  return last === now ? 'Siste dag å melde seg på er i dag' : `Svar innen ${formatMedium(last).toLowerCase()}`;
}

/** Days before the party, so that it follows when the party is moved. Auto: what fits how long there is left. Null: no last day. */
export type SignupBefore = number | 'auto' | null;

function autoBefore(date: string, now: string): number | null {
  const left = daysBetween(now, date);
  return left >= 14 ? 7 : left >= 5 ? 3 : left >= 2 ? 1 : null;
}

export function signupUntilFor(before: SignupBefore, date: string | null | undefined, now: string = today()): string | null {
  if (!date || before === null) return null;
  const days = before === 'auto' ? autoBefore(date, now) : before;
  if (days === null) return null;
  const until = addDays(date, -days);
  // Chosen for another day than this one, and it has been.
  return until >= now ? until : signupUntilFor('auto', date, now);
}

/** The usual ones, as far as there is time for them. */
export function signupChoices(date: string, now: string = today()): { label: string; until: string }[] {
  return [
    { label: 'En uke før', days: 7 },
    { label: '3 dager før', days: 3 },
    { label: 'Dagen før', days: 1 },
  ]
    .map(({ label, days }) => ({ label, until: addDays(date, -days) }))
    .filter((c) => c.until >= now);
}
