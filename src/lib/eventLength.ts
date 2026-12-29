import { formatTime, parseISODate } from './dates.ts';

/**
 * When a plan ends. What is stored is how long it lasts from the start, so a new start moves the end along and a party can
 * go on past midnight. No React Native here, so the Node tests can run it.
 */

/** A day at most, as in the database. What lasts longer has a last day instead. */
const DAY = 24 * 60;

/** The quick picks (minutes). */
export const LENGTHS = [60, 120, 180, 240, 300];
/** What «Legg til sluttid» begins with. */
export const FIRST_LENGTH = 180;

type Timed = { startTime?: string | null; durationMinutes?: number | null; selectedDate?: string | null; endDate?: string | null };

/**
 * How long a plan lasts, when that is set and means something. Always read it through here: without a start there is
 * nothing to count from (an older app can take the start away and leave the length), and over several days it says nothing.
 */
export function lengthOf(e: Timed): number | null {
  if (!e.startTime || !e.durationMinutes) return null;
  if (e.endDate && e.endDate !== e.selectedDate) return null;
  return e.durationMinutes;
}

/** What goes out from the plan being made: a weekend to vote on has no evening to end. */
export const sentLength = (d: { dateMode: string; startTime: string | null; durationMinutes: number | null; optionDays: number }): number | null =>
  d.startTime && !(d.dateMode === 'poll' && d.optionDays > 1) ? d.durationMinutes : null;

const minutesOf = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const pad = (n: number) => String(n).padStart(2, '0');

/** «19:00» and 180 → «22:00». */
export function endTime(start: string, minutes: number): string {
  const t = (minutesOf(start) + minutes) % DAY;
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

/** The length up to a time on the clock: at or before the start is the day after. */
export const lengthTo = (start: string, end: string): number => (minutesOf(end) - minutesOf(start) + DAY) % DAY || DAY;

/** Ends on another day than it starts. Midnight itself is still the same evening. */
export const endsNextDay = (start: string, minutes: number): boolean => minutesOf(start) + minutes > DAY;

/** Between the start and the end that is set, also after midnight. Without an end nobody knows, so then it is not said. */
export function isOn(e: Timed, at: Date = new Date()): boolean {
  const minutes = lengthOf(e);
  if (!minutes || !e.startTime || !e.selectedDate) return false;
  const start = parseISODate(e.selectedDate);
  start.setHours(0, minutesOf(e.startTime), 0, 0);
  return at >= start && at.getTime() < start.getTime() + minutes * 60_000;
}

/** «19:00–22:00», or «19:00» when no end is set. Null without a start. */
export function clockSpan(e: Timed): string | null {
  const minutes = lengthOf(e);
  return e.startTime && minutes ? `${formatTime(e.startTime)}–${endTime(e.startTime, minutes)}` : formatTime(e.startTime);
}

/** «1 time», «3 timer». */
export const lengthLabel = (minutes: number): string => `${minutes / 60} ${minutes === 60 ? 'time' : 'timer'}`;
