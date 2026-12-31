import type { PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { activityType } from './activities.ts';
import { thumb } from './categories.ts';
import { addDays, daysBetween, formatLong, formatShort, formatTime, parseISODate, toISODate, WEEKDAYS_SHORT, weekday } from './dates.ts';
import { lengthOf } from './eventLength.ts';
import { dayByDay, festivalUntil, LAST_ACT, nowAndNext, showOn, startOf } from './festivalShow.ts';
import { featuredCards, GATHER_PHOTO } from './tempting.ts';

/**
 * What the iOS widget shows (src/widgets/NextEventWidget.tsx): the top of the home screen. The next
 * thing you're going to, with what comes after it; nothing ahead, «Hvem vil du samle?» and the same
 * three ideas as «Hva frister?». The widget can't fetch or compute anything, so every text is written
 * here, as a timeline: an entry at each midnight (the countdown in days moves on), and around a plan's
 * start, every hour of the countdown (every quarter in the last hour), the start («Pågår nå») and its end
 * (three hours after when none is set), when the plan gives way to the next. A festival is one plan per day here, goes on until its last act is over,
 * and changes with every act: who plays now and who is next. The countdown's length is a setting
 * (src/state/widgetCountdown.ts). Image fields hold remote URLs; the sync (src/widgets/useWidgetSync.ios.ts)
 * swaps them for local files.
 */

export const APP_URL = 'nordlysplanlegger://';

/** Ahead: the day and time. Soon: counting down (the setting's hours). Now: started, for a while. */
export type WidgetPhase = 'ahead' | 'soon' | 'now';

export type WidgetEvent = {
  id: string;
  title: string;
  url: string;
  phase: WidgetPhase;
  /** «Lørdag 13. desember · kl. 18:00» */
  whenLong: string;
  /** «Lør 13. des · 18:00» */
  whenShort: string;
  /** «I morgen kl. 18:00», «Lør kl. 18:00» — the lock screen. */
  whenNear: string;
  /** The home screen's chip: «I morgen», «Om 3 dager», «Om 5 t», «Om 45 min», «Pågår nå»; null far ahead. */
  countdown: string | null;
  /** The line above the clock: «Aufguss om 3 dager», «Aufguss om 5 t», «Aufguss pågår nå». */
  inline: string;
  /** The round one on the lock screen: «LØR» over «13», «I DAG» over «18:00», «5» over «TIMER». */
  dial: { top: string | null; big: string; bottom: string | null };
  /** Counting down: what's left of the countdown (1 → 0), the ring on the round one. */
  progress: number | null;
  /** Counting down: from the countdown's start to the plan's start, in ms; a live timer («5:42:10»). */
  timer: { from: number; to: number } | null;
  /** «Tema: Nordlys», else the place. */
  detail: string | null;
  coming: number;
  image: string | null;
  /** A festival that is on: «Nå: Ravi» and «22:45 CC Cowboys». Left out otherwise. */
  playing?: string;
  upNext?: string;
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

/** From `at` (ms) until the next entry, the widget shows `props`. */
export type WidgetEntry = { at: number; props: WidgetProps };

/**
 * The home screen's lists (splitEvents): dated plans, plans still finding a date, unanswered invitations. `festivalDays`:
 * the days I go to each festival, where that is known.
 */
export type WidgetLists = { planned: PlannerEvent[]; deciding: PlannerEvent[]; invitations: number; festivalDays?: Record<string, string[]> };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The countdown in days («Om 12 dager») goes this far; further ahead the date says it. */
const COUNTDOWN_DAYS = 14;
/** How far ahead the timeline is written, for someone who doesn't open the app for a while. */
const TIMELINE_DAYS = 30;
/** Without an end a plan shows as «Pågår nå» this long after it starts, then the next one takes over. */
const SHOWS_AFTER_START = 3 * HOUR;
/** The last hour of the countdown goes in quarters. */
const LAST_HOUR_STEPS = [45, 30, 15];
const LATER = 2;

/**
 * The widget draws nothing when its pictures together have too many pixels («image being too large»;
 * seen limits start around 700 000), so each picture is at most this wide (the app's own photos have a
 * 480 version) and the sync throws away any that still has more than MAX_PICTURE_PIXELS.
 */
export const PICTURE_WIDTH = 480;
export const MAX_PICTURE_PIXELS = 300_000;

/**
 * A picture for the widget and the Live Activity: at most `width` wide, and never taller than that. A
 * portrait photo is 480 × 720 when only the width is asked for, which is too many pixels, and the widget
 * lost its picture. Unsplash cuts the top and bottom off (max-h), which the widget would have done anyway.
 */
export function widgetPicture(url: string, width = PICTURE_WIDTH): string {
  const small = thumb(url, width);
  return small.includes('images.unsplash.com') ? `${small}${small.includes('?') ? '&' : '?'}max-h=${width}` : small;
}

/**
 * Where to fetch a picture, best first. A photo someone uploaded (Supabase Storage) is full size: first
 * ask Storage for one that fits in a square of `width`, then the original (kept only if it's small enough).
 */
export function pictureSources(url: string, width = PICTURE_WIDTH): string[] {
  const marker = '/storage/v1/object/public/';
  if (!url.includes(marker)) return [url];
  const resized = `${url.replace(marker, '/storage/v1/render/image/public/')}${url.includes('?') ? '&' : '?'}width=${width}&height=${width}&resize=contain&quality=75`;
  return [resized, url];
}

const eventUrl = (id: string) => `${APP_URL}event/${id}`;
const coming = (e: PlannerEvent) => e.members.filter((m) => m.status === 'attending').length;

function midnight(day: string): number {
  const d = parseISODate(day);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const lasts = (e: PlannerEvent) => (lengthOf(e) ?? 0) * MINUTE || SHOWS_AFTER_START;

/** Until when it's the one to show: its end, or three hours after the start (a festival: as long as it lasts), or the end of its day without a time. */
function shownUntil(e: PlannerEvent): number {
  const start = startOf(e);
  const festival = festivalUntil(e);
  if (start !== null && festival !== null) return Math.max(start + SHOWS_AFTER_START, festival);
  return start !== null ? start + lasts(e) : midnight(addDays(e.selectedDate as string, 1));
}

/** «Om 5 t» from the whole hour, then «Om 45 min», «Om 30 min», «Om 15 min». */
function left(ms: number): { value: number; unit: 't' | 'min' } {
  return ms > 45 * MINUTE ? { value: Math.ceil(ms / HOUR), unit: 't' } : { value: Math.max(15, Math.ceil(ms / (15 * MINUTE)) * 15), unit: 'min' };
}

function dayLabel(days: number): string | null {
  if (days === 0) return 'I dag';
  if (days === 1) return 'I morgen';
  return days > 1 && days <= COUNTDOWN_DAYS ? `Om ${days} dager` : null;
}

function nextEvent(e: PlannerEvent, at: number, countdownHours: number): WidgetEvent {
  const date = e.selectedDate as string;
  const days = daysBetween(toISODate(new Date(at)), date);
  const time = formatTime(e.startTime);
  const start = startOf(e);
  const span = countdownHours * HOUR;
  const phase: WidgetPhase = start === null ? 'ahead' : at >= start ? 'now' : span && at >= start - span ? 'soon' : 'ahead';
  const near = days === 0 ? 'I dag' : days === 1 ? 'I morgen' : days < 7 ? WEEKDAYS_SHORT[weekday(date)] : formatShort(date);
  const dayOfMonth = String(parseISODate(date).getDate());
  const themeLabel = activityType(e.activityType)?.theme?.label ?? 'Tema';

  let countdown = dayLabel(days);
  let inline =
    days === 0 || days === 1
      ? `${e.title} ${near.toLowerCase()}${time ? ` kl. ${time}` : ''}`
      : countdown
        ? `${e.title} ${countdown.toLowerCase()}`
        : `${e.title} · ${formatShort(date)}`;
  let dial: WidgetEvent['dial'] =
    days === 0 ? { top: 'I DAG', big: time ?? dayOfMonth, bottom: null } : { top: WEEKDAYS_SHORT[weekday(date)].toUpperCase(), big: dayOfMonth, bottom: null };
  let progress: number | null = null;
  let timer: WidgetEvent['timer'] = null;

  if (phase === 'soon' && start !== null) {
    const l = left(start - at);
    countdown = `Om ${l.value} ${l.unit}`;
    inline = `${e.title} om ${l.value} ${l.unit}`;
    dial = { top: null, big: String(l.value), bottom: l.unit === 't' ? (l.value === 1 ? 'TIME' : 'TIMER') : 'MIN' };
    progress = Math.min(1, Math.max(0, (start - at) / span));
    timer = { from: start - span, to: start };
  } else if (phase === 'now') {
    countdown = 'Pågår nå';
    inline = `${e.title} pågår nå`;
    dial = { top: null, big: 'Nå', bottom: null };
  }
  const { now: act, next: following } = phase === 'now' ? nowAndNext(showOn(e) ?? { acts: [], whole: true }, at) : { now: null, next: null };
  if (act) inline = `Nå: ${act.title}${following ? ` · ${following.time} ${following.title}` : ''}`;

  return {
    id: e.id,
    title: e.title,
    url: eventUrl(e.id),
    phase,
    whenLong: [formatLong(date), time ? `kl. ${time}` : null].filter(Boolean).join(' · '),
    whenShort: [formatShort(date), time].filter(Boolean).join(' · '),
    whenNear: time ? `${near} kl. ${time}` : near,
    countdown,
    inline,
    dial,
    progress,
    timer,
    detail: e.activityTheme ? `${themeLabel}: ${e.activityTheme}` : (e.location?.name ?? null),
    coming: coming(e),
    image: e.coverImageUrl ? widgetPicture(e.coverImageUrl) : null,
    ...(act && { playing: `Nå: ${act.title}` }),
    ...(following && { upNext: `${following.time} ${following.title}` }),
  };
}

function laterEvent(e: PlannerEvent): WidgetLater {
  const when = e.selectedDate
    ? [formatShort(e.selectedDate), formatTime(e.startTime), `${coming(e)} kommer`].filter(Boolean).join(' · ')
    : 'Dere finner dag sammen';
  return { id: e.id, title: e.title, url: eventUrl(e.id), when, image: e.coverImageUrl ? widgetPicture(e.coverImageUrl, 200) : null };
}

export function widgetIdeas(): WidgetIdea[] {
  return featuredCards().map((c) => ({ title: c.title, url: `${APP_URL}ny?idee=${encodeURIComponent(c.title)}`, image: widgetPicture(c.cover, 400) }));
}

/** The dated plans still to show at `at`, the earliest start first (without a time: as the day ends). */
function ahead(lists: WidgetLists, at: number): PlannerEvent[] {
  const key = (e: PlannerEvent) => startOf(e) ?? shownUntil(e) - 1;
  return dayByDay(lists.planned, lists.festivalDays).filter((e) => e.selectedDate && shownUntil(e) > at).sort((a, b) => key(a) - key(b));
}

/** What the widget shows at a moment (ms). */
export function widgetProps(lists: WidgetLists, at: number, countdownHours: number): WidgetProps {
  const [next, ...others] = ahead(lists, at);
  // Each plan once: the festival's other days are not something else.
  const rest = others.filter((e, i) => e.id !== next.id && others.findIndex((x) => x.id === e.id) === i);
  return {
    next: next ? nextEvent(next, at, countdownHours) : null,
    later: [...rest, ...lists.deciding].slice(0, LATER).map(laterEvent),
    invitations: lists.invitations,
    // Only shown with nothing ahead; left out otherwise, as the timeline is stored on the phone entry by entry.
    ideas: next ? [] : widgetIdeas(),
    gatherImage: next ? null : widgetPicture(GATHER_PHOTO),
    homeUrl: APP_URL,
    planUrl: `${APP_URL}ny`,
    ideasUrl: `${APP_URL}ny?ideer=1`,
  };
}

/** Every moment the widget may change, from now and a month ahead; an entry only where something does. */
export function widgetTimeline(lists: WidgetLists, now: number, countdownHours: number): WidgetEntry[] {
  const today = toISODate(new Date(now));
  const end = midnight(addDays(today, TIMELINE_DAYS + 1));
  const moments = new Set<number>([now]);
  for (let i = 1; i <= TIMELINE_DAYS; i++) moments.add(midnight(addDays(today, i)));
  for (const e of dayByDay(lists.planned, lists.festivalDays)) {
    const start = startOf(e);
    if (start === null) continue;
    for (let h = countdownHours; h >= 1; h--) moments.add(start - h * HOUR);
    if (countdownHours) for (const m of LAST_HOUR_STEPS) moments.add(start - m * MINUTE);
    moments.add(start);
    moments.add(start + SHOWS_AFTER_START);
    const show = showOn(e);
    // With times missing, one that plays isn't said to go on for long.
    for (const a of show?.acts ?? []) for (const at of show?.whole ? [a.at] : [a.at, a.at + LAST_ACT]) moments.add(at);
    moments.add(shownUntil(e));
  }
  const out: WidgetEntry[] = [];
  let last = '';
  for (const at of [...moments].filter((m) => m >= now && m < end).sort((a, b) => a - b)) {
    const props = widgetProps(lists, at, countdownHours);
    const key = JSON.stringify(props);
    if (key === last) continue;
    out.push({ at, props });
    last = key;
  }
  return out;
}

/** Signed out: no one's plans, only the invitation to start something. */
export function signedOutProps(): WidgetProps {
  return widgetProps({ planned: [], deciding: [], invitations: 0 }, 0, 0);
}

/** Every picture a timeline uses, once. */
export function widgetImages(entries: WidgetEntry[]): string[] {
  const urls = entries.flatMap(({ props: p }) => [p.next?.image, p.gatherImage, ...p.later.map((l) => l.image), ...p.ideas.map((i) => i.image)]);
  return [...new Set(urls.filter((u): u is string => !!u))];
}

/** The same timeline with each picture swapped (remote URL → local file); a picture that isn't there becomes null. */
export function withLocalImages(entries: WidgetEntry[], local: Record<string, string>): WidgetEntry[] {
  const swap = (url: string | null) => (url ? (local[url] ?? null) : null);
  return entries.map(({ at, props: p }) => ({
    at,
    props: {
      ...p,
      next: p.next ? { ...p.next, image: swap(p.next.image) } : null,
      later: p.later.map((l) => ({ ...l, image: swap(l.image) })),
      ideas: p.ideas.map((i) => ({ ...i, image: swap(i.image) })),
      gatherImage: swap(p.gatherImage),
    },
  }));
}
