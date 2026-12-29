import type { PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { thumb } from './categories.ts';
import { formatTime } from './dates.ts';
import { lengthOf } from './eventLength.ts';
import { dayByDay, festivalUntil, LAST_ACT, nowAndNext, showOn, startOf } from './festivalShow.ts';
import { PICTURE_WIDTH } from './widget.ts';

/**
 * The Live Activity on the day (src/widgets/EventLiveActivity.tsx): the lock screen and the Dynamic
 * Island show the plan you're going to («Starter kl. 20:30», with a bar filling up towards it), then «Nå».
 *
 * Without push from the server it can only start while the app is open, so the app starts it when it's
 * opened in the hours before (LEAD). iOS ends a Live Activity by itself after eight hours, so LEAD keeps
 * it up through the first hours of the plan. It ends when the app is opened after UNTIL, when the plan
 * changes away (cancelled, moved, you said no) or when you turn it off.
 *
 * At a festival it says who plays now and who is next. iOS draws it again by itself only once, at `changes`: that is when
 * the next one goes on. If nobody opens the app until then, it shows the times that are left instead of «nå», so it is right
 * however long it takes. A festival also lasts longer than iOS keeps one, so it is put up again along the way (liveWorn).
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** How long before the start it comes up (iOS keeps it at most eight hours). */
export const LIVE_LEAD = 6 * HOUR;
/** Without an end: as on the widget, a plan is «Pågår nå» this long after it starts. */
export const LIVE_UNTIL = 3 * HOUR;
/** iOS takes it away by itself after this. */
export const LIVE_LASTS = 8 * HOUR;
/** At a festival a new one takes over when the app is opened and this one has been up so long. */
const LIVE_RENEW = 4 * HOUR;

/** What plays at a festival. */
export type LiveShow = {
  /** The gates are open. */
  on: boolean;
  /** The main stage, where there are several. */
  stage: string | null;
  /** Every time is known, so that «neste» and «først ute» are true. */
  whole: boolean;
  now: string | null;
  /** Since when (ms): the bar towards the next one runs from here. */
  nowAt: number;
  next: { at: number; time: string; title: string } | null;
  /** The times from `changes` on. */
  then: { time: string; title: string }[];
};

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
  /** When it changes by itself (ms): the start, or at a festival when the next one goes on. */
  changes: number;
  show: LiveShow | null;
  /** The cover photo behind it, 480 wide (a remote URL here; the sync swaps it for a measured local file). */
  image: string | null;
};

/** Yours: you arrange it or you've said yes. */
function going(e: PlannerEvent, meId: string): boolean {
  const mine = e.members.find((m) => m.userId === meId);
  return !!mine && (mine.role === 'organizer' || mine.status === 'attending');
}

const liveUntil = (e: PlannerEvent, start: number) => Math.max(start + ((lengthOf(e) ?? 0) * MINUTE || LIVE_UNTIL), festivalUntil(e) ?? 0);

/**
 * The plan to show now: dated with a time, yours, starting within LEAD or started less than UNTIL ago (a festival: until the
 * last act is over). The soonest. `festivalDays`: the days I go to each festival, where that is known.
 */
export function liveCandidate(events: PlannerEvent[], meId: string, now: number, festivalDays?: Record<string, string[]>): PlannerEvent | null {
  let best: { e: PlannerEvent; start: number } | null = null;
  for (const e of dayByDay(events, festivalDays)) {
    if (e.status !== 'confirmed' && e.status !== 'date_selected') continue;
    const start = startOf(e);
    if (start === null || now < start - LIVE_LEAD || now >= liveUntil(e, start)) continue;
    if (!going(e, meId)) continue;
    if (!best || start < best.start) best = { e, start };
  }
  return best?.e ?? null;
}

const THEN = 3;

function liveShow(e: PlannerEvent, start: number, at: number): { show: LiveShow; changes: number } | null {
  const show = showOn(e);
  if (!show) return null;
  const on = at >= start;
  const p = nowAndNext(show, at);
  // Before the gates open, the first change is that they do. From then on, each new act is one, and with times missing also that
  // nobody knows any more who plays.
  // Nobody left: until the day is over.
  const next = p.next?.at ?? (p.now && show.whole ? p.now.at + LAST_ACT : liveUntil(e, start));
  const changes = !on ? start : p.now && !show.whole ? Math.min(next, p.now.at + LAST_ACT) : next;
  const left = nowAndNext(show, changes);
  return {
    show: {
      on,
      stage: show.stage,
      whole: show.whole,
      now: on ? (p.now?.title ?? null) : null,
      nowAt: p.now?.at ?? start,
      next: p.next,
      then: [...(left.now ? [left.now] : []), ...left.later].slice(0, THEN).map((a) => ({ time: a.time, title: a.title })),
    },
    changes,
  };
}

/** `e`: the one from liveCandidate. */
export function liveProps(e: PlannerEvent, now: number): LiveProps {
  const start = startOf(e) as number;
  const festival = liveShow(e, start, now);
  const first = festival && !festival.show.on ? festival.show.next : null;
  const coming = e.members.filter((m) => m.status === 'attending').length;
  return {
    eventId: e.id,
    title: e.title,
    start,
    from: Math.min(now, start),
    time: `kl. ${formatTime(e.startTime)}`,
    detail: first ? `${festival?.show.whole ? 'Først ute kl.' : 'Kl.'} ${first.time}: ${first.title}` : e.activityTheme ? `Tema: ${e.activityTheme}` : (e.location?.name ?? null),
    coming: coming === 1 ? '1 kommer' : `${coming} kommer`,
    changes: festival?.changes ?? start,
    show: festival?.show ?? null,
    image: e.coverImageUrl ? thumb(e.coverImageUrl, PICTURE_WIDTH) : null,
  };
}

/** What decides whether a running one needs an update: everything but `from` (when it started). */
export function liveKey(p: LiveProps): string {
  return JSON.stringify({ ...p, from: 0 });
}

/** Gone before iOS takes it away because of its age: somebody swiped it away. Later than that, nobody knows. */
export const liveSwiped = (upSince: number | undefined, up: boolean, now: number): boolean => !up && upSince !== undefined && now - upSince < LIVE_LASTS;

/**
 * Is it time for a new one? One that is still up: when it has been for a while, so that it lasts the evening. One that is
 * gone: when iOS took it away because of its age. Gone before that, somebody swiped it away, and it stays away (`away`: the app
 * has seen that). Not opened until it is that old, the app can't tell: then it comes up once more.
 */
export function liveWorn(p: LiveProps, upSince: number | undefined, up: boolean, now: number, away = false): boolean {
  if (!p.show || upSince === undefined || (away && !up)) return false;
  return now - upSince >= (up ? LIVE_RENEW : LIVE_LASTS);
}
