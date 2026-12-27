import type { FriendInterest } from '@/data/types';
import { compareISO, dateRange, monthKey, monthName } from './dates.ts';
import { formatRange, namesText } from './planning.ts';

/**
 * What festivals and concerts in Oppdag have in common: looking by place and by time, and which friends are going.
 * Runs in the Node tests, so nothing from React Native here.
 */
export interface Happening {
  town: string;
  /** Null when only the month is known. */
  start: string | null;
  end: string | null;
  /** "2027-07" */
  month: string;
}

/** Whole months, or from one day to another. Neither: any time. */
export interface Period {
  months: string[];
  from: string | null;
  to: string | null;
}
export const ANY_TIME: Period = { months: [], from: null, to: null };
export const isAnyTime = (p: Period) => !p.months.length && !p.from;

const monthsOf = (h: Happening) => (h.start ? [...new Set(dateRange(h.start, h.end ?? h.start).map(monthKey))] : [h.month]);

/** Some of it happens then. Without a date: it is in one of those months, so it may. */
export function inPeriod(h: Happening, p: Period): boolean {
  if (p.from) {
    const to = p.to ?? p.from;
    return h.start ? compareISO(h.start, to) <= 0 && compareISO(h.end ?? h.start, p.from) >= 0 : h.month >= monthKey(p.from) && h.month <= monthKey(to);
  }
  return !p.months.length || monthsOf(h).some((m) => p.months.includes(m));
}

/** Where there is something, the most first. */
export function townsIn(list: { town: string }[]): { town: string; count: number }[] {
  const by = new Map<string, number>();
  for (const h of list) by.set(h.town, (by.get(h.town) ?? 0) + 1);
  return [...by].map(([town, count]) => ({ town, count })).sort((a, b) => b.count - a.count || a.town.localeCompare(b.town, 'nb'));
}

/** The months there is something, in order. */
export const monthsIn = (list: Happening[]) => [...new Set(list.flatMap(monthsOf))].sort();

/** «Juni», with the year when the list has two of them. */
export const monthLabel = (month: string, all: string[]) => (all.some((m) => m !== month && m.slice(5) === month.slice(5)) ? `${monthName(month)} ${month.slice(0, 4)}` : monthName(month));

/** What the filter says when it is used: «Kristiansand», «Risør og Tvedestrand», «4 steder» */
export const placesLabel = (towns: string[]) => (!towns.length ? 'Sted' : towns.length > 2 ? `${towns.length} steder` : namesText(towns));

/** «Juni», «Juni og juli», «3 måneder», «Fre 11.–lør 12. jun» */
export function periodLabel(p: Period, all: string[] = []): string {
  if (p.from) return formatRange(p.from, p.to ?? p.from);
  if (!p.months.length) return 'Når';
  if (p.months.length > 2) return `${p.months.length} måneder`;
  return namesText([...p.months].sort().map((m, i) => (i ? monthLabel(m, all).toLowerCase() : monthLabel(m, all))));
}

/** «Sofie og Jonas skal · Maja er interessert» */
export function friendsLine(friends: FriendInterest[]): string | null {
  const names = (status: FriendInterest['status']) => {
    const first = friends.filter((f) => f.status === status).map((f) => f.person.name.split(' ')[0]);
    return first.length > 3 ? `${first.slice(0, 2).join(', ')} og ${first.length - 2} til` : first.length ? namesText(first) : null;
  };
  const [going, interested] = [names('going'), names('interested')];
  return [going && `${going} skal`, interested && `${interested} er interessert`].filter(Boolean).join(' · ') || null;
}
