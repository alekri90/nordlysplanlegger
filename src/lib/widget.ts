import type { PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { activityType } from './activities.ts';
import { thumb } from './categories.ts';
import { addDays, daysBetween, formatLong, formatShort, formatTime, WEEKDAYS_SHORT, weekday } from './dates.ts';
import { featuredCards, GATHER_PHOTO } from './tempting.ts';

/**
 * What the iOS widget shows (src/widgets/NextEventWidget.tsx): the top of the home screen. The next
 * thing you're going to, with what comes after it; nothing ahead, «Hvem vil du samle?» and the same
 * three ideas as «Hva frister?». The widget can't fetch or compute anything, so every text is written
 * here, one entry per day: at midnight the countdown moves on and a past event gives way to the next.
 * Image fields hold remote URLs; the sync (src/widgets/useWidgetSync.ios.ts) swaps them for local files.
 */

export const APP_URL = 'nordlysplanlegger://';

export type WidgetEvent = {
  id: string;
  title: string;
  url: string;
  /** «Lørdag 13. desember · kl. 18:00» */
  whenLong: string;
  /** «Lør 13. des · 18:00» */
  whenShort: string;
  /** «I morgen kl. 18:00», «Lør kl. 18:00» — the lock screen. */
  whenNear: string;
  /** «I dag», «I morgen», «Om 3 dager»; null further ahead. */
  countdown: string | null;
  days: number;
  /** «Tema: Nordlys», else the place. */
  detail: string | null;
  coming: number;
  image: string | null;
};

export type WidgetLater = { id: string; title: string; url: string; when: string; image: string | null };
export type WidgetIdea = { title: string; url: string; image: string | null };

export type WidgetProps = {
  next: WidgetEvent | null;
  later: WidgetLater[];
  invitations: number;
  ideas: WidgetIdea[];
  gatherImage: string | null;
  homeUrl: string;
  planUrl: string;
  ideasUrl: string;
};

export type WidgetDay = { day: string; props: WidgetProps };

/** The home screen's lists (splitEvents): dated plans in order, plans still finding a date, unanswered invitations. */
export type WidgetLists = { planned: PlannerEvent[]; deciding: PlannerEvent[]; invitations: number };

/** The countdown («Om 12 dager») goes this far; further ahead the date says it. */
const COUNTDOWN_DAYS = 14;
/** How far ahead the timeline is written, for someone who doesn't open the app for a while. */
const TIMELINE_DAYS = 30;
const LATER = 2;

const eventUrl = (id: string) => `${APP_URL}event/${id}`;
const coming = (e: PlannerEvent) => e.members.filter((m) => m.status === 'attending').length;

function countdownLabel(days: number): string | null {
  if (days === 0) return 'I dag';
  if (days === 1) return 'I morgen';
  return days > 1 && days <= COUNTDOWN_DAYS ? `Om ${days} dager` : null;
}

function nearLabel(date: string, days: number, time: string | null): string {
  const day = days === 0 ? 'I dag' : days === 1 ? 'I morgen' : days < 7 ? WEEKDAYS_SHORT[weekday(date)] : formatShort(date);
  return time ? `${day} kl. ${time}` : day;
}

function nextEvent(e: PlannerEvent, day: string): WidgetEvent {
  const date = e.selectedDate as string;
  const days = daysBetween(day, date);
  const time = formatTime(e.startTime);
  const themeLabel = activityType(e.activityType)?.theme?.label ?? 'Tema';
  return {
    id: e.id,
    title: e.title,
    url: eventUrl(e.id),
    whenLong: [formatLong(date), time ? `kl. ${time}` : null].filter(Boolean).join(' · '),
    whenShort: [formatShort(date), time].filter(Boolean).join(' · '),
    whenNear: nearLabel(date, days, time),
    countdown: countdownLabel(days),
    days,
    detail: e.activityTheme ? `${themeLabel}: ${e.activityTheme}` : (e.location?.name ?? null),
    coming: coming(e),
    image: e.coverImageUrl ? thumb(e.coverImageUrl, 900) : null,
  };
}

function laterEvent(e: PlannerEvent): WidgetLater {
  const when = e.selectedDate
    ? [formatShort(e.selectedDate), formatTime(e.startTime), `${coming(e)} kommer`].filter(Boolean).join(' · ')
    : 'Dere finner dag sammen';
  return { id: e.id, title: e.title, url: eventUrl(e.id), when, image: e.coverImageUrl ? thumb(e.coverImageUrl, 200) : null };
}

export function widgetIdeas(): WidgetIdea[] {
  return featuredCards().map((c) => ({ title: c.title, url: `${APP_URL}ny?idee=${encodeURIComponent(c.title)}`, image: thumb(c.cover, 400) }));
}

/** What the widget shows on a given day. */
export function widgetProps(lists: WidgetLists, day: string): WidgetProps {
  const ahead = lists.planned.filter((e) => e.selectedDate && e.selectedDate >= day);
  const [next, ...rest] = ahead;
  return {
    next: next ? nextEvent(next, day) : null,
    later: [...rest, ...lists.deciding].slice(0, LATER).map(laterEvent),
    invitations: lists.invitations,
    ideas: widgetIdeas(),
    gatherImage: thumb(GATHER_PHOTO, 900),
    homeUrl: APP_URL,
    planUrl: `${APP_URL}ny`,
    ideasUrl: `${APP_URL}ny?ideer=1`,
  };
}

/** One entry for today and one for each midnight that changes something, a month ahead. */
export function widgetTimeline(lists: WidgetLists, today: string): WidgetDay[] {
  const out: WidgetDay[] = [];
  let last = '';
  for (let i = 0; i <= TIMELINE_DAYS; i++) {
    const day = addDays(today, i);
    const props = widgetProps(lists, day);
    const key = JSON.stringify(props);
    if (key === last) continue;
    out.push({ day, props });
    last = key;
  }
  return out;
}

/** Signed out: no one's plans, only the invitation to start something. */
export function signedOutProps(): WidgetProps {
  return widgetProps({ planned: [], deciding: [], invitations: 0 }, '0000-01-01');
}

/** Every picture a timeline uses, once. */
export function widgetImages(days: WidgetDay[]): string[] {
  const urls = days.flatMap(({ props: p }) => [p.next?.image, p.gatherImage, ...p.later.map((l) => l.image), ...p.ideas.map((i) => i.image)]);
  return [...new Set(urls.filter((u): u is string => !!u))];
}

/** The same timeline with each picture swapped (remote URL → local file); a picture that isn't there becomes null. */
export function withLocalImages(days: WidgetDay[], local: Record<string, string>): WidgetDay[] {
  const swap = (url: string | null) => (url ? (local[url] ?? null) : null);
  return days.map(({ day, props: p }) => ({
    day,
    props: {
      ...p,
      next: p.next ? { ...p.next, image: swap(p.next.image) } : null,
      later: p.later.map((l) => ({ ...l, image: swap(l.image) })),
      ideas: p.ideas.map((i) => ({ ...i, image: swap(i.image) })),
      gatherImage: swap(p.gatherImage),
    },
  }));
}
