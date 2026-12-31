import type { FestivalView, PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { parseISODate } from './dates.ts';
import type { FestivalAct, FestivalPlan } from './festival.ts';
import { eventDays } from './planning.ts';

/**
 * Who plays now and who is next at a festival: for the lock screen, the widget and the programme on the plan.
 * Festivals only say when each act starts, so one plays until the next begins, and the last for a while.
 */

const MINUTE = 60_000;
/** The last act of the day plays this long. */
export const LAST_ACT = 90 * MINUTE;
/** Before this hour it is still the night of the day before: «00:30» on Friday's programme is Saturday morning. */
const NIGHT_ENDS = 6;

export interface ShowAct {
  /** When it starts (ms, local time). */
  at: number;
  time: string;
  title: string;
}

export interface Show {
  /** The main stage, where there are several. */
  stage: string | null;
  acts: ShowAct[];
  /** Every time is known. Without that nobody can say who is first or next: there may be somebody in between. */
  whole: boolean;
}

/** «18:30» on a day (local time), in ms. At a festival the hours after midnight belong to the night before. */
function momentOf(date: string, time: string, festival = true): number {
  const [h, m] = time.split(':').map(Number);
  const d = parseISODate(date);
  d.setHours(festival && h < NIGHT_ENDS ? h + 24 : h, m || 0, 0, 0);
  return d.getTime();
}

const MAIN = /hoved|main|store?\s?scen/i;

/**
 * With several stages, the main one: the one that is called so, else the one with most of what happens that day. Null when
 * there is only one, or no single one stands out (chamber music in seven churches): then everything counts.
 */
export function mainStage(acts: FestivalAct[]): string | null {
  const count = new Map<string, number>();
  for (const a of acts) if (a.stage) count.set(a.stage, (count.get(a.stage) ?? 0) + 1);
  if (count.size < 2) return null;
  const named = [...count.keys()].find((s) => MAIN.test(s));
  if (named) return named;
  const [first, second] = [...count.entries()].sort((a, b) => b[1] - a[1]);
  return first[1] > second[1] && first[1] * 2 >= acts.length ? first[0] : null;
}

/** What plays that day, as far as the times are known, by time. On the main stage when there are several. */
export function showOf(plan: Pick<FestivalPlan, 'days'> | null | undefined, date: string): Show {
  const all = plan?.days.find((d) => d.date === date)?.acts ?? [];
  const timed = all.filter((a) => a.time);
  const stage = mainStage(timed);
  const acts = timed
    .filter((a) => !stage || a.stage === stage)
    // The stage is said once, not after every name.
    .map((a) => ({ at: momentOf(date, a.time), time: a.time, title: stage && a.title.endsWith(` – ${stage}`) ? a.title.slice(0, -(stage.length + 3)) : a.title }))
    .sort((a, b) => a.at - b.at);
  return { stage, acts, whole: !all.some((a) => !a.time && (!stage || !a.stage || a.stage === stage)) };
}

/** Who plays at a moment, and what comes after. One plays until the next begins, but when times are missing only for a while. */
export function nowAndNext({ acts, whole }: Pick<Show, 'acts' | 'whole'>, at: number): { now: ShowAct | null; next: ShowAct | null; later: ShowAct[] } {
  const later = acts.filter((a) => a.at > at);
  const begun = acts.filter((a) => a.at <= at);
  const last = begun[begun.length - 1] ?? null;
  return { now: last && ((whole && later.length) || at < last.at + LAST_ACT) ? last : null, next: later[0] ?? null, later };
}

/** When the last act is over, if any time is known. */
export const showEnds = (acts: ShowAct[]): number | null => (acts.length ? acts[acts.length - 1].at + LAST_ACT : null);

const festivalOf = (e: PlannerEvent) => (e.activityType === 'festival' ? (e.activityDetails?.festival ?? null) : null);

/** When a plan starts (ms, local time), if it has a date and a time. */
export const startOf = (e: PlannerEvent): number | null => (e.selectedDate && e.startTime ? momentOf(e.selectedDate, e.startTime, !!festivalOf(e)) : null);

/** The days I go: those the gang goes and I haven't said no to. Before I have answered, all of them. */
export function daysIGo(v: Pick<FestivalView, 'days' | 'setup' | 'signup'>): string[] {
  // «Blir du med?» is answered with yes.
  if (v.signup?.mine?.seat) return v.signup.days;
  const on = v.setup.decided ?? v.days.map((d) => d.day);
  const said = v.days.filter((d) => on.includes(d.day));
  const mine = said.filter((d) => d.mine?.wish === 'want' || d.mine?.wish === 'can');
  return (mine.length ? mine : said.filter((d) => d.mine?.wish !== 'no')).map((d) => d.day);
}

/**
 * A festival over several days as one plan per day, so that a countdown, «Pågår nå» and who plays are about today, not
 * about the first day. Everything else is left as it is. `go`: the days of each plan, where that is known (none: it is left out).
 */
export function dayByDay(events: PlannerEvent[], go: Record<string, string[]> = {}): PlannerEvent[] {
  return events.flatMap((e) => {
    const plan = festivalOf(e);
    if (!plan || !e.selectedDate) return [e];
    const all = eventDays(e);
    if (go[e.id]?.length === 0) return [];
    const mine = all.filter((d) => !go[e.id] || go[e.id].includes(d));
    return (mine.length ? mine : all).map((day) => {
      const show = showOf(plan, day);
      // Without a time of its own it begins with the first act, when that is known.
      return { ...e, selectedDate: day, endDate: null, startTime: e.startTime ?? (show.whole ? show.acts[0]?.time : null) ?? null };
    });
  });
}

/** What plays on the day of a plan (one of dayByDay). Null when it isn't a festival, or no time is known. */
export function showOn(e: PlannerEvent): Show | null {
  const plan = festivalOf(e);
  if (!plan || !e.selectedDate) return null;
  const show = showOf(plan, e.selectedDate);
  return show.acts.length ? show : null;
}

/** Until when a festival day goes on: when the last act is over. With times missing at least until one at night. Null for other plans. */
export function festivalUntil(e: PlannerEvent): number | null {
  if (!festivalOf(e) || !e.selectedDate) return null;
  const { acts, whole } = showOf(festivalOf(e), e.selectedDate);
  const ends = showEnds(acts);
  const late = momentOf(e.selectedDate, '01:00');
  return ends === null ? late : whole ? ends : Math.max(ends, late);
}
