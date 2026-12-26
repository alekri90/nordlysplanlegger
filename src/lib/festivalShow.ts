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

/** «18:30» on a day (local time), in ms. */
function momentOf(date: string, time: string): number {
  const [h, m] = time.split(':').map(Number);
  const d = parseISODate(date);
  d.setHours(h < NIGHT_ENDS ? h + 24 : h, m || 0, 0, 0);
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
export function showOf(plan: Pick<FestivalPlan, 'days'> | null | undefined, date: string): { stage: string | null; acts: ShowAct[] } {
  const timed = plan?.days.find((d) => d.date === date)?.acts.filter((a) => a.time) ?? [];
  const stage = mainStage(timed);
  const acts = timed
    .filter((a) => !stage || a.stage === stage)
    // The stage is said once, not after every name.
    .map((a) => ({ at: momentOf(date, a.time), time: a.time, title: stage && a.title.endsWith(` – ${stage}`) ? a.title.slice(0, -(stage.length + 3)) : a.title }))
    .sort((a, b) => a.at - b.at);
  return { stage, acts };
}

/** Who plays at a moment, and what comes after. */
export function nowAndNext(acts: ShowAct[], at: number): { now: ShowAct | null; next: ShowAct | null; later: ShowAct[] } {
  const later = acts.filter((a) => a.at > at);
  const begun = acts.filter((a) => a.at <= at);
  const last = begun[begun.length - 1] ?? null;
  return { now: last && (later.length || at < last.at + LAST_ACT) ? last : null, next: later[0] ?? null, later };
}

/** When the last act is over, if any time is known. */
export const showEnds = (acts: ShowAct[]): number | null => (acts.length ? acts[acts.length - 1].at + LAST_ACT : null);

const festivalOf = (e: PlannerEvent) => (e.activityType === 'festival' ? (e.activityDetails?.festival ?? null) : null);

/** The days I go: those the gang goes and I haven't said no to. Before I have answered, all of them. */
export function daysIGo(v: Pick<FestivalView, 'days' | 'setup'>): string[] {
  const on = v.setup.decided ?? v.days.map((d) => d.day);
  const mine = v.days.filter((d) => on.includes(d.day) && (d.mine?.acceptedAt || d.mine?.wish === 'want' || d.mine?.wish === 'can')).map((d) => d.day);
  return mine.length ? mine : on;
}

/**
 * A festival over several days as one plan per day, so that a countdown, «Pågår nå» and who plays are about today, not
 * about the first day. Everything else is left as it is. `go`: the days of each plan, where that is known.
 */
export function dayByDay(events: PlannerEvent[], go: Record<string, string[]> = {}): PlannerEvent[] {
  return events.flatMap((e) => {
    const plan = festivalOf(e);
    if (!plan || !e.selectedDate) return [e];
    const all = eventDays(e);
    const mine = all.filter((d) => !go[e.id] || go[e.id].includes(d));
    return (mine.length ? mine : all).map((day) => {
      const first = showOf(plan, day).acts[0]?.time;
      // Without a time of its own it begins with the first act.
      return { ...e, selectedDate: day, endDate: null, startTime: e.startTime ?? first ?? null };
    });
  });
}

/** What plays on the day of a plan (one of dayByDay). Null when it isn't a festival, or no time is known. */
export function showOn(e: PlannerEvent): { stage: string | null; acts: ShowAct[] } | null {
  const plan = festivalOf(e);
  if (!plan || !e.selectedDate) return null;
  const show = showOf(plan, e.selectedDate);
  return show.acts.length ? show : null;
}

/** Until when a festival day goes on: when the last act is over, else one o'clock at night. Null for other plans. */
export function festivalUntil(e: PlannerEvent): number | null {
  if (!festivalOf(e) || !e.selectedDate) return null;
  return showEnds(showOf(festivalOf(e), e.selectedDate).acts) ?? momentOf(e.selectedDate, '01:00');
}
