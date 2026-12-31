import type { DateMode, InviteView, PlannerEvent, TimeHint } from '@/data/types';
import { addDays, countWeekends, daysBetween, formatDayMonth, formatLong, formatShort, formatTime, today, weekday } from './dates.ts';
import { clockSpan } from './eventLength.ts';
import { comingTotal } from './headcount.ts';
import { formatRange } from './planning.ts';
import { responseProgress } from './ranking.ts';
import { isTrip } from './trip.ts';

/** Human copy for an event's time preference. */
export function timeHintLabel(hint: TimeHint, startTime?: string | null): string {
  if (hint === 'exact' && startTime) return `Kl. ${formatTime(startTime)}`;
  if (hint === 'evening') return 'Etter kl. 18';
  if (hint === 'daytime') return 'På dagtid';
  return 'Når som helst';
}

/**
 * What goes out about the time. Only a vote over days asks «etter kl. 18» or «på dagtid». A set day offers a time or
 * «Hele dagen», and without a day nothing is asked, so whatever the plan began with is not something anyone chose.
 */
export const sentTimeHint = (d: { dateMode: DateMode; timeHint: TimeHint }): TimeHint => (d.dateMode === 'poll' || d.timeHint === 'exact' ? d.timeHint : 'any');

/** «kl. 19:00» / «kl. 19:00–22:00» / «etter kl. 18», after a day. Null when nothing is said about the time: «når som helst» only makes sense while the days are voted on. */
export function timePart(e: { timeHint: TimeHint } & Parameters<typeof clockSpan>[0], polling: boolean): string | null {
  if (e.startTime) return `kl. ${clockSpan(e)}`;
  if (e.timeHint === 'any' && !polling) return null;
  return timeHintLabel(e.timeHint).replace(/^./, (c) => c.toLowerCase());
}

/** "3 mulige helger" / "6 mulige dager" */
export function optionsSummary(dates: string[]): string {
  const weekends = countWeekends(dates);
  const allWeekend = weekends > 0 && dates.every((d) => weekday(d) >= 4);
  if (allWeekend && weekends > 1) return `${weekends} mulige helger`;
  return dates.length === 1 ? '1 mulig dag' : `${dates.length} mulige dager`;
}

/** The single most useful status line for an event card. */
export function eventStatusLine(e: PlannerEvent, meId?: string): { text: string; tone: 'neutral' | 'primary' | 'success' } {
  const me = e.members.find((m) => m.userId === meId);
  if (e.status === 'polling') {
    if (me && me.role === 'guest' && (me.status === 'invited' || me.status === 'opened')) return { text: 'Venter på svaret ditt', tone: 'primary' };
    const p = responseProgress(e.members);
    return { text: `${p.responded} av ${p.invited} har svart`, tone: p.pending === 0 ? 'success' : 'neutral' };
  }
  if (e.status === 'draft' && isTrip(e)) {
    if (me && me.role === 'guest') return me.status === 'declined' ? { text: 'Ikke i år', tone: 'neutral' } : me.status === 'responded' || me.status === 'attending' ? { text: 'Dere er med på planleggingen', tone: 'success' } : { text: 'Bli med på planleggingen', tone: 'primary' };
    const n = e.members.filter((m) => m.role === 'guest' && (m.status === 'responded' || m.status === 'attending')).length;
    return { text: n ? `${n} er med på planleggingen` : 'Ingen har svart ennå', tone: 'neutral' };
  }
  if (e.status === 'draft') {
    // No date yet: guests say whether they're in; the organizer sees how many are.
    if (me && me.role === 'guest') {
      if (me.status === 'attending') return { text: 'Du er med', tone: 'success' };
      if (me.status === 'declined') return { text: 'Ikke denne gangen', tone: 'neutral' };
      return { text: 'Er du med?', tone: 'primary' };
    }
    const inCount = e.members.filter((m) => m.role === 'guest' && m.status === 'attending').length;
    return { text: inCount ? `${inCount} er med · Finn dato` : 'Finn dato', tone: 'primary' };
  }
  if (me?.status === 'waitlisted') return { text: 'Du står på venteliste', tone: 'neutral' };
  if (e.maxParticipants && (e.placesTaken ?? 0) >= e.maxParticipants && me?.status !== 'attending' && me?.role === 'guest') return { text: 'Fullt', tone: 'neutral' };
  const coming = comingTotal(e);
  return { text: `${coming} ${coming === 1 ? 'person' : 'personer'}`, tone: 'neutral' };
}

/** Spontaneous plans: «I dag kl. 14:00» / «I morgen kl. 10:00». */
export function spontaneousWhen(e: Pick<PlannerEvent, 'selectedDate' | 'startTime'>): string | null {
  if (!e.selectedDate) return null;
  const t = today();
  const day = e.selectedDate === t ? 'I dag' : e.selectedDate === addDays(t, 1) ? 'I morgen' : null;
  if (!day) return null;
  return e.startTime ? `${day} kl. ${formatTime(e.startTime)}` : day;
}

/** "12. oktober" / "Dato bestemmes" / "November" */
export function eventDateLine(e: Pick<PlannerEvent, 'status' | 'selectedDate' | 'periodLabel'> & { endDate?: string | null }): string {
  if (e.selectedDate) return e.endDate && e.endDate > e.selectedDate ? formatRange(e.selectedDate, e.endDate) : formatDayMonth(e.selectedDate);
  if (e.status === 'polling') return 'Dato bestemmes';
  return e.periodLabel ?? 'Dato ikke bestemt';
}

export function eventWhenLong(e: Pick<PlannerEvent, 'selectedDate' | 'startTime' | 'timeHint' | 'durationMinutes'> & { endDate?: string | null }): string | null {
  if (!e.selectedDate) return null;
  const time = e.startTime ? ` · ${clockSpan(e)}` : e.timeHint === 'evening' ? ' · Etter kl. 18' : '';
  return `${e.endDate && e.endDate > e.selectedDate ? formatRange(e.selectedDate, e.endDate) : formatLong(e.selectedDate)}${time}`;
}

export function inviteSubtitle(invite: InviteView): string {
  if (invite.event.selectedDate) return formatLong(invite.event.selectedDate);
  return invite.event.periodLabel ?? (invite.event.options[0] ? formatShort(invite.event.options[0].date) : '');
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** «I dag», «I morgen», «Om 5 dager» — only when it's close. */
export function countdown(date: string | null | undefined): string | null {
  if (!date) return null;
  const d = daysBetween(today(), date);
  if (d === 0) return 'I dag';
  if (d === 1) return 'I morgen';
  return d > 1 && d <= 14 ? `Om ${d} dager` : null;
}
