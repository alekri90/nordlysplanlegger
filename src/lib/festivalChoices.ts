/**
 * What the organizer chooses for a festival before the plan is sent: the days or a vote, the kind of table, and a vorspiel. Kept
 * with the draft on the phone, so everything is optional.
 */
import type { FestivalChoices } from '../data/types';
import { seatOre, type FestivalCategory, type FestivalPlan, type FestivalTableChoice } from './festival.ts';
import { deadlineFor } from './planning.ts';

/** One of the festival's own kinds of table, or (without a name) a price somebody has typed for the whole table. */
export type TableKind = { name: string | null; tableOre: number };

export interface FestivalPicks {
  /** The days that are settled. None: the gang votes. */
  decided?: string[] | null;
  /** So many days to vote. Null: no deadline, the organizer decides. */
  voteDays?: number | null;
  /** Null: later. Missing: not chosen yet. */
  kind?: TableKind | null;
  vorspiel?: boolean;
}

export const VOTE_DAYS = 7;
export const VOTE_CHOICES = [
  { days: 3, label: '3 dager' },
  { days: 7, label: 'En uke' },
  { days: 14, label: 'To uker' },
];

/** The kind the choice stands for among the festival's own; a price of its own when there is no such kind (any more). */
export function kindOf(t: { category: string | null; priceOre: number; seatsMin: number }, categories: FestivalCategory[]): TableKind {
  const own = categories.find((c) => c.name === t.category && seatOre(c.tableOre, t.seatsMin) === t.priceOre);
  return own ? { name: own.name, tableOre: own.tableOre } : { name: null, tableOre: t.priceOre * t.seatsMin };
}

export const kindChoice = (k: TableKind, table: FestivalPlan['table']): FestivalTableChoice => ({ category: k.name, priceOre: seatOre(k.tableOre, table.min), seatsMin: table.min, seatsMax: table.max });

/**
 * What the sheet comes to. One that isn't touched is exactly what it was, also when the festival's own kinds have changed since:
 * a new name or price asks everyone who has answered again.
 */
export function nextChoice(old: FestivalTableChoice | null, categories: FestivalCategory[], kind: TableKind | null | undefined, table: FestivalPlan['table']): FestivalTableChoice | null {
  if (!kind) return null;
  const next = kindChoice(kind, table);
  const was = old && kindOf(old, categories);
  return was && was.name === kind.name && was.tableOre === kind.tableOre ? { ...next, category: old.category } : next;
}

/**
 * What stands as chosen now. The only kind there is, is chosen without asking. One that has been changed or taken away since must
 * be chosen again (undefined).
 */
export function pickedKind({ kind, plan }: Pick<FestivalPicks, 'kind'> & { plan: Pick<FestivalPlan, 'categories' | 'noTables'> }): TableKind | null | undefined {
  if (plan.noTables || kind === null) return null;
  if (kind && (kind.name === null || plan.categories.some((c) => c.name === kind.name && c.tableOre === kind.tableOre))) return kind;
  return plan.categories.length === 1 ? plan.categories[0] : plan.categories.length ? undefined : null;
}

/** The days that still are among the festival's. A festival of one day has nothing to vote over. */
export function pickedDays(decided: string[] | null | undefined, days: string[]): string[] | null {
  if (days.length === 1) return days;
  const known = days.filter((d) => decided?.includes(d));
  return known.length ? known : null;
}

export function festivalChoices(f: FestivalPicks & { startDate: string | null; plan: FestivalPlan }, now: Date = new Date()): FestivalChoices {
  const decided = pickedDays(f.decided, f.plan.days.map((d) => d.date));
  const voteDays = f.voteDays === undefined ? VOTE_DAYS : f.voteDays;
  const kind = pickedKind(f);
  return {
    decided,
    voteUntil: decided || voteDays === null ? null : deadlineFor(voteDays, f.startDate, now),
    table: kind ? kindChoice(kind, f.plan.table) : null,
    pre: !!f.vorspiel,
  };
}
