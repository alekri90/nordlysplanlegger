import type { PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { thumb } from './categories.ts';
import { formatTime, parseISODate } from './dates.ts';
import { PICTURE_WIDTH } from './widget.ts';

/**
 * The Live Activity on the day (src/widgets/EventLiveActivity.tsx): the lock screen and the Dynamic
 * Island show the plan you're going to («Starter kl. 20:30», with a bar filling up towards it), then «Nå».
 *
 * Without push from the server it can only start while the app is open, so the app starts it when it's
 * opened in the hours before (LEAD). iOS ends a Live Activity by itself after eight hours, so LEAD keeps
 * it up through the first hours of the plan. It ends when the app is opened after UNTIL, when the plan
 * changes away (cancelled, moved, you said no) or when you turn it off.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** How long before the start it comes up (iOS keeps it at most eight hours). */
export const LIVE_LEAD = 6 * HOUR;
/** No end time: as on the widget, a plan is «Pågår nå» this long after it starts. */
export const LIVE_UNTIL = 3 * HOUR;

export type LiveProps = {
  eventId: string;
  title: string;
  /** When it starts (ms). The countdown runs from `from` to here; after it, «Pågår nå». */
  start: number;
  /** When the countdown started (ms), the lower end of the timer. */
  from: number;
  /** «kl. 18:00» */
  time: string;
  /** «Hos Marius», or the theme. */
  detail: string | null;
  /** «5 kommer» */
  coming: string;
  /** The cover photo behind it, 480 wide (a remote URL here; the sync swaps it for a measured local file). */
  image: string | null;
};

/** When the plan starts (local time), if it has a date and a time. */
export function liveStart(e: Pick<PlannerEvent, 'selectedDate' | 'startTime'>): number | null {
  if (!e.selectedDate || !e.startTime) return null;
  const [h, m] = e.startTime.split(':').map(Number);
  const d = parseISODate(e.selectedDate);
  d.setHours(h, m || 0, 0, 0);
  return d.getTime();
}

/** Yours: you arrange it or you've said yes. */
function going(e: PlannerEvent, meId: string): boolean {
  const mine = e.members.find((m) => m.userId === meId);
  return !!mine && (mine.role === 'organizer' || mine.status === 'attending');
}

/** The plan to show now: dated with a time, yours, starting within LEAD or started less than UNTIL ago. The soonest. */
export function liveCandidate(events: PlannerEvent[], meId: string, now: number): PlannerEvent | null {
  let best: { e: PlannerEvent; start: number } | null = null;
  for (const e of events) {
    if (e.status !== 'confirmed' && e.status !== 'date_selected') continue;
    const start = liveStart(e);
    if (start === null || now < start - LIVE_LEAD || now >= start + LIVE_UNTIL) continue;
    if (!going(e, meId)) continue;
    if (!best || start < best.start) best = { e, start };
  }
  return best?.e ?? null;
}

export function liveProps(e: PlannerEvent, now: number): LiveProps {
  const start = liveStart(e) as number;
  const coming = e.members.filter((m) => m.status === 'attending').length;
  return {
    eventId: e.id,
    title: e.title,
    start,
    from: Math.min(now, start),
    time: `kl. ${formatTime(e.startTime)}`,
    detail: e.activityTheme ? `Tema: ${e.activityTheme}` : (e.location?.name ?? null),
    coming: coming === 1 ? '1 kommer' : `${coming} kommer`,
    image: e.coverImageUrl ? thumb(e.coverImageUrl, PICTURE_WIDTH) : null,
  };
}

/** What decides whether a running one needs an update: everything but `from` (when it started). */
export function liveKey(p: LiveProps): string {
  return JSON.stringify({ ...p, from: 0 });
}
