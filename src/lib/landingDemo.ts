/**
 * The example plan on the front page (samlegjengen.no): made-up friends, real dates ahead, ranked by
 * the same code as a real plan. Nothing is stored or sent.
 * Self-contained so it runs in the Node test runner.
 */
import type { DateOption } from '../data/types';
import { addDays, addMonths, monthDates, monthKey, today, weekday } from './dates.ts';
import { rankDateOptions, type DateScore } from './ranking.ts';

/** How many days are proposed: the last eight Fridays and Saturdays of a month. */
export const DEMO_DAYS = 8;

export const DEMO_HOST = 'Ingrid';
export const DEMO_TITLE = 'Vennemiddag';

/** `cannot`: which of the eight days, counted from 0. Two days suit everyone (2 and 5) until the visitor says no. */
const FRIENDS: { id: string; name: string; cannot: number[] }[] = [
  { id: 'ingrid', name: DEMO_HOST, cannot: [] },
  { id: 'jonas', name: 'Jonas', cannot: [0, 3, 6] },
  { id: 'nora', name: 'Nora', cannot: [1, 4, 7] },
  { id: 'markus', name: 'Markus', cannot: [0, 4, 7] },
];
const YOU = 'you';

/** Fridays and Saturdays in the first month that has eight of them left, a few days from now. */
export function demoOptions(from = today()): DateOption[] {
  const earliest = addDays(from, 3);
  const inMonth = (month: string) => monthDates(month).filter((d) => d >= earliest && (weekday(d) === 4 || weekday(d) === 5));
  const thisMonth = monthKey(from);
  // Every month has at least four of each, so the month after next (if «a few days» eats into the next one) always will.
  const dates = [0, 1, 2].map((n) => inMonth(addMonths(thisMonth, n))).find((d) => d.length >= DEMO_DAYS) ?? [];
  return dates.slice(-DEMO_DAYS).map((date) => ({ id: date, date }));
}

export type DemoResult = DateScore & {
  /** «Alle 5 kan» or «4 av 5 kan». */
  count: string;
  /** «Nora kan ikke», «Du og Jonas kan ikke»; null when everyone can. */
  whoCannot: string | null;
};

/** The days in order, best first, with the visitor's answer among the friends'. */
export function demoResults(options: DateOption[], mine: ReadonlySet<string>): DemoResult[] {
  const members = [
    ...FRIENDS.map((f) => ({
      id: f.id,
      role: f.id === 'ingrid' ? ('organizer' as const) : ('guest' as const),
      status: 'responded' as const,
      unavailableOptionIds: f.cannot.flatMap((i) => options[i]?.id ?? []),
      maybeOptionIds: [],
    })),
    { id: YOU, role: 'guest' as const, status: 'responded' as const, unavailableOptionIds: [...mine], maybeOptionIds: [] },
  ];
  return rankDateOptions(options, members).map((score) => {
    const names = [...(score.unavailableMemberIds.includes(YOU) ? ['Du'] : []), ...FRIENDS.filter((f) => score.unavailableMemberIds.includes(f.id)).map((f) => f.name)];
    return {
      ...score,
      count: score.unavailable ? `${score.available} av ${score.responded} kan` : `Alle ${score.responded} kan`,
      whoCannot: names.length ? `${names.length > 1 ? `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}` : names[0]} kan ikke` : null,
    };
  });
}
