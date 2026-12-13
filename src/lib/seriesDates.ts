/**
 * The dates ahead of a recurring event. Only the next round is a real event; the ones after it are
 * worked out here from the series rule, the same way the server makes them (series_next_start and
 * series_month_date in 20261015000001_event_series.sql — keep the two in step).
 */
import type { EventSeriesInfo, PlannerEvent, TimeHint } from '../data/types.ts';

import { addDays } from './dates.ts';

/** How far ahead the calendar shows a series. */
export const SERIES_HORIZON_DAYS = 92;

const utc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** 1 = monday … 7 = sunday, like Postgres isodow. */
const isodow = (date: string) => ((utc(date).getUTCDay() + 6) % 7) + 1;

/** The nth weekday of the month like the anchor's («første fredag»); a 5th means the last one. */
export function seriesMonthDate(month: string, anchor: string): string {
  const first = `${month.slice(0, 7)}-01`;
  const dow = isodow(anchor);
  const nth = Math.min(Math.floor((Number(anchor.slice(8, 10)) - 1) / 7) + 1, 5);
  const f = utc(first);
  const nextMonth = iso(new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 1)));
  let d = addDays(first, ((dow - isodow(first) + 7) % 7) + (nth - 1) * 7);
  if (nth === 5 || d >= nextMonth) {
    d = addDays(nextMonth, -1);
    d = addDays(d, -((isodow(d) - dow + 7) % 7));
  }
  return d;
}

/** The date after `from` in a fixed series. */
export function seriesNextDate(s: Pick<EventSeriesInfo, 'unit' | 'count' | 'anchorDate'>, from: string): string {
  if (s.unit === 'day') return addDays(from, s.count);
  if (s.unit === 'week') return addDays(from, 7 * s.count);
  const f = utc(from);
  const month = iso(new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + s.count, 1)));
  return seriesMonthDate(month, s.anchorDate ?? from);
}

/** The dates after `from` up to `until` (and the series' end), none before `today`. */
export function seriesDatesAfter(s: Pick<EventSeriesInfo, 'unit' | 'count' | 'anchorDate' | 'endDate'>, from: string, today: string, until: string): string[] {
  const out: string[] = [];
  let d = from;
  for (let i = 0; i < 400; i++) {
    d = seriesNextDate(s, d);
    if (d > until || (s.endDate && d > s.endDate)) break;
    if (d >= today) out.push(d);
  }
  return out;
}

/** One date ahead of a series, as the calendar shows it. */
export interface SeriesDate {
  key: string;
  seriesId: string;
  /** The round that exists now (opens from the sheet). */
  eventId: string;
  date: string;
  title: string;
  timeHint: TimeHint;
  startTime: string | null;
  place: string | null;
  coverImageUrl: string;
  /** «Hver torsdag»: from the round that exists now. */
  repeat: EventSeriesInfo;
  repeatFrom: string | null;
  /** The organizer cancelled it ahead (only shown to them). */
  skipped: boolean;
  /** I run the series: I can cancel a date or end it from there. */
  mine: boolean;
}

/**
 * The dates ahead of every series I'm part of: for the organizer always, for the others when they
 * said «Kommer» to the round that exists now. Only series with a set pattern (not «finn dato hver gang»).
 */
export function upcomingSeriesDates(events: PlannerEvent[], meId: string | undefined, today: string, horizonDays = SERIES_HORIZON_DAYS): SeriesDate[] {
  if (!meId) return [];
  const latest = new Map<string, PlannerEvent>();
  for (const e of events) {
    const s = e.series;
    if (!s || s.status !== 'active' || s.dateMode !== 'fixed') continue;
    const at = e.seriesPeriodStart ?? e.selectedDate;
    if (!at) continue;
    const cur = latest.get(s.id);
    if (!cur || at > (cur.seriesPeriodStart ?? cur.selectedDate ?? '')) latest.set(s.id, e);
  }
  const until = addDays(today, horizonDays);
  const out: SeriesDate[] = [];
  for (const e of latest.values()) {
    const s = e.series!;
    const mine = (s.organizerId ?? e.organizer.id) === meId;
    const me = e.members.find((m) => m.userId === meId);
    if (!mine && me?.status !== 'attending') continue;
    const skips = new Set(s.skips ?? []);
    for (const date of seriesDatesAfter(s, e.seriesPeriodStart ?? e.selectedDate!, today, until)) {
      const skipped = skips.has(date);
      if (skipped && !mine) continue;
      out.push({
        key: `${s.id}:${date}`,
        seriesId: s.id,
        eventId: e.id,
        date,
        title: s.title ?? e.title,
        timeHint: s.timeHint ?? e.timeHint,
        startTime: s.startTime !== undefined ? s.startTime : (e.startTime ?? null),
        place: s.locationName !== undefined ? s.locationName : (e.location?.name ?? null),
        coverImageUrl: e.coverImageUrl,
        repeat: s,
        repeatFrom: e.selectedDate ?? null,
        skipped,
        mine,
      });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
