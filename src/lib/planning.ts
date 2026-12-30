/**
 * Flexible planning: a time and several days per date option, the answer deadline, polls and
 * the expense settlement. Self-contained so it runs in the Node test runner.
 */
import type { DateOption, OptionDetail, Poll } from '../data/types';
import { addDays, formatShort, formatTime, MONTHS_SHORT, parseISODate, WEEKDAYS_SHORT, weekday } from './dates.ts';
import { familiesAsOne, fewestPayments, whole, type SplitBy } from './payments.ts';

// ---------------------------------------------------------------------------
// Date options
// ---------------------------------------------------------------------------

/** «Fre 16.–søn 18. jan» · «Fre 30. jan–søn 1. feb» */
export function formatRange(from: string, to: string): string {
  if (to <= from) return formatShort(from);
  const a = parseISODate(from);
  const b = parseISODate(to);
  const end = `${WEEKDAYS_SHORT[weekday(to)].toLowerCase()} ${b.getDate()}. ${MONTHS_SHORT[b.getMonth()]}`;
  if (a.getMonth() === b.getMonth()) return `${WEEKDAYS_SHORT[weekday(from)]} ${a.getDate()}.–${end}`;
  return `${formatShort(from)}–${end}`;
}

/** One option as shown everywhere: «Lør 26. des · kl. 18:00» · «Fre 16.–søn 18. jan». */
export function optionLabel(o: Pick<DateOption, 'date' | 'startTime' | 'endDate'>): string {
  const day = o.endDate && o.endDate > o.date ? formatRange(o.date, o.endDate) : formatShort(o.date);
  return o.startTime ? `${day} · kl. ${formatTime(o.startTime)}` : day;
}

/** The details to save: the length in days and times per day (only what differs from plain). */
export function optionDetailsFor(dates: string[], days: number, times: Record<string, string>): OptionDetail[] {
  return [...dates]
    .sort()
    .map((date) => ({ date, startTime: times[date] || null, endDate: days > 1 ? addDays(date, days - 1) : null }))
    .filter((d) => d.startTime || d.endDate);
}

/** What someone typed as a time («18», «1830», «18.30», «9:5») as "HH:MM"; null when it isn't one. */
export function parseTime(text: string): string | null {
  const t = text.trim().replace(/[.,]/g, ':');
  if (!t) return null;
  const m = /^(\d{1,2})(?::?(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2].length === 1 && !t.includes(':') ? `${m[2]}0` : m[2]) : 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Svarfrist
// ---------------------------------------------------------------------------

export const DEADLINE_CHOICES = [
  { days: 2, label: 'Om 2 dager' },
  { days: 3, label: 'Om 3 dager' },
  { days: 7, label: 'Om en uke' },
] as const;

/**
 * The deadline: in N days at 20:00, but at the latest 12:00 the day before the first date
 * (so there is time to tell everyone). Null when even that has passed.
 */
export function deadlineFor(days: number, firstDate: string | null, now: Date = new Date()): string | null {
  const at = new Date(now);
  at.setDate(at.getDate() + days);
  at.setHours(20, 0, 0, 0);
  if (firstDate) {
    const latest = parseISODate(addDays(firstDate, -1));
    latest.setHours(12, 0, 0, 0);
    if (latest < at) {
      if (latest <= now) return null;
      return latest.toISOString();
    }
  }
  return at.toISOString();
}

/** Which choices make sense before the first date (at least a few hours to answer). */
export function deadlineChoices(firstDate: string | null, now: Date = new Date()) {
  const seen = new Set<string>();
  return DEADLINE_CHOICES.filter((c) => {
    const at = deadlineFor(c.days, firstDate, now);
    // Two choices that end up at the same time (the day before the first date): only the first.
    if (!at || new Date(at).getTime() - now.getTime() <= 6 * 3600_000 || seen.has(at)) return false;
    seen.add(at);
    return true;
  });
}

/** «fre 12. des kl. 20:00» */
export function formatDeadline(iso: string): string {
  const d = new Date(iso);
  const wd = (d.getDay() + 6) % 7;
  return `${WEEKDAYS_SHORT[wd].toLowerCase()} ${d.getDate()}. ${MONTHS_SHORT[d.getMonth()]} kl. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** «Svarfrist i morgen kl. 20:00» · «Svarfrist om 3 dager» · «Svarfristen er ute» */
export function deadlineText(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return 'Svarfristen er ute';
  const time = `kl. ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const dayDiff = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  if (dayDiff === 0) return `Svarfrist i dag ${time}`;
  if (dayDiff === 1) return `Svarfrist i morgen ${time}`;
  if (dayDiff < 7) return `Svarfrist om ${dayDiff} dager`;
  return `Svarfrist ${formatDeadline(iso)}`;
}

// ---------------------------------------------------------------------------
// Avstemning
// ---------------------------------------------------------------------------

/** The option(s) with most votes; empty when nobody has voted. */
export function pollLeaders(poll: Pick<Poll, 'options'>): string[] {
  const top = Math.max(0, ...poll.options.map((o) => o.votes));
  return top ? poll.options.filter((o) => o.votes === top).map((o) => o.id) : [];
}

/** «Pizza leder» · «Pizza og Taco står likt» · «Ingen har stemt ennå» · «Pizza vant» */
export function pollSummary(poll: Pick<Poll, 'options' | 'closed' | 'winnerOptionId'>): string {
  const label = (id: string) => poll.options.find((o) => o.id === id)?.label ?? '';
  if (poll.closed && poll.winnerOptionId) return `${label(poll.winnerOptionId)} vant`;
  const leaders = pollLeaders(poll);
  if (!leaders.length) return poll.closed ? 'Ingen stemte' : 'Ingen har stemt ennå';
  if (leaders.length === 1) return poll.closed ? `${label(leaders[0])} fikk flest stemmer` : `${label(leaders[0])} leder`;
  const names = leaders.map(label);
  return `${names.slice(0, -1).join(', ')} og ${names.at(-1)} står likt`;
}

// ---------------------------------------------------------------------------
// Utlegg
// ---------------------------------------------------------------------------

export interface ExpenseInput {
  /** weight: shares each carries (per adult, per family); missing = 1 for those who share. */
  members: { id: string; name: string; shares: boolean; weight?: number; /** Members who come together. */ household?: string | null; /** What they pay of a full share: 25, 50 or 75 with a discount. */ percent?: number }[];
  expenses: { paidBy: string; amountOre: number }[];
  settled: { from: string; to: string; amountOre: number }[];
  /** «Per familie»: a family settles as one. */
  splitBy?: SplitBy | null;
}

export interface ExpenseTransfer {
  from: string;
  /** Per family: everyone in it, «Kari og Ola». */
  fromName: string;
  /** Everyone the payment is for: the one who pays, and per family the others in it. */
  fromAll: string[];
  to: string;
  toName: string;
  toAll: string[];
  amountOre: number;
  settled: boolean;
}

export interface ExpenseSummary {
  totalOre: number;
  /** What one share is (a person, an adult or a family), to the nearest krone as the payments. */
  perPersonOre: number;
  /** Shares in all: people, adults or families. */
  sharers: number;
  /** Paid − share: positive gets money back. */
  balances: { id: string; name: string; paidOre: number; balanceOre: number }[];
  transfers: ExpenseTransfer[];
}

/**
 * Everyone who shares pays the same; those who paid more get it back, with as few transfers as
 * possible (fewestPayments), and per family a family settles as one. A transfer already marked as
 * done stays done while the sum is the same.
 */
export function settleExpenses({ members, expenses, settled, splitBy }: ExpenseInput): ExpenseSummary {
  const totalOre = expenses.reduce((s, x) => s + x.amountOre, 0);
  const weight = (m: ExpenseInput['members'][number]) => m.weight ?? (m.shares ? 1 : 0);
  const n = members.reduce((s, m) => s + weight(m), 0);
  const shareOf = (id: string) => {
    const m = members.find((x) => x.id === id);
    return n && m ? (totalOre * weight(m)) / n : 0;
  };
  const balances = members.map((m) => {
    const paidOre = expenses.filter((x) => x.paidBy === m.id).reduce((s, x) => s + x.amountOre, 0);
    return { id: m.id, name: m.name, paidOre, balanceOre: whole(paidOre - shareOf(m.id)) };
  });

  const families = splitBy === 'family';
  const homeOf = (id: string) => members.find((m) => m.id === id)?.household ?? id;
  // The family: those in it who pay a share or have laid out, not a child with an invitation of its own.
  const all = (id: string) => members.filter((m) => m.id === id || (families && homeOf(m.id) === homeOf(id) && (m.shares || expenses.some((x) => x.paidBy === m.id))));
  const each = balances.map((b) => ({ id: b.id, ore: b.balanceOre }));
  const transfers = fewestPayments(families ? familiesAsOne(each, homeOf) : each).map((t): ExpenseTransfer => ({
    from: t.from,
    fromName: namesText(all(t.from).map((m) => m.name)),
    fromAll: all(t.from).map((m) => m.id),
    to: t.to,
    toName: namesText(all(t.to).map((m) => m.name)),
    toAll: all(t.to).map((m) => m.id),
    amountOre: t.amountOre,
    settled: settled.some((s) => s.from === t.from && s.to === t.to && s.amountOre === t.amountOre),
  }));
  return { totalOre, perPersonOre: n ? toKroner(totalOre / n) : 0, sharers: fullShares(members, splitBy) ?? n, balances, transfers };
}

/** The nearest krone, as the payments: a share says the same as what is owed for it. */
const toKroner = (ore: number) => Math.round(whole(ore) / 100) * 100;

/** How many share, for «6 familier deler»: with a discount the weights add up to 5.5. Null when nobody has one. */
function fullShares(members: ExpenseInput['members'], splitBy: ExpenseInput['splitBy']): number | null {
  const sharing = members.filter((m) => m.shares);
  if (!sharing.some((m) => (m.percent ?? 100) < 100)) return null;
  if (splitBy === 'family') return new Set(sharing.map((m) => m.household ?? m.id)).size;
  return Math.round(sharing.reduce((s, m) => s + ((m.weight ?? 1) * 100) / (m.percent ?? 100), 0));
}

/** One who pays a share of the expenses, or per family everyone in it. */
export interface ExpenseSharer {
  /** The first one's member id: a discount is set on that. */
  id: string;
  ids: string[];
  names: string[];
  /** 0, 25, 50 or 75. */
  discount: number;
  /** Their share of what has been laid out so far, in whole kroner. */
  shareOre: number;
}

export function expenseSharers({ members, expenses, splitBy }: Pick<ExpenseInput, 'members' | 'expenses' | 'splitBy'>): ExpenseSharer[] {
  const totalOre = expenses.reduce((s, x) => s + x.amountOre, 0);
  const weight = (m: ExpenseInput['members'][number]) => m.weight ?? (m.shares ? 1 : 0);
  const n = members.reduce((s, m) => s + weight(m), 0);
  const homeOf = (m: ExpenseInput['members'][number]) => (splitBy === 'family' ? (m.household ?? m.id) : m.id);
  const sharing = members.filter((m) => m.shares);
  return [...new Set(sharing.map(homeOf))].map((home) => {
    const all = sharing.filter((m) => homeOf(m) === home);
    // Also what somebody in the family who isn't coming after all carries of it.
    const units = members.filter((m) => homeOf(m) === home).reduce((s, m) => s + weight(m), 0);
    return { id: all[0].id, ids: all.map((m) => m.id), names: all.map((m) => m.name), discount: 100 - (all[0].percent ?? 100), shareOre: n ? toKroner((totalOre * units) / n) : 0 };
  });
}

// ---------------------------------------------------------------------------
// «Blir noe av hvis minst N»
// ---------------------------------------------------------------------------

/** «Blir noe av når 6 er med (4 nå)» · «Det blir noe av – 6 er med». Null without a minimum. */
export function minimumNote(e: { minParticipants?: number | null; minReached?: boolean; members: { status: string }[] }): { text: string; reached: boolean } | null {
  if (!e.minParticipants) return null;
  const going = e.members.filter((m) => m.status === 'attending').length;
  if (e.minReached || going >= e.minParticipants) return { text: `Det blir noe av – ${going} er med`, reached: true };
  return { text: `Blir noe av når ${e.minParticipants} er med (${going} nå)`, reached: false };
}

/** What a plan is called while the gang chooses what to do. The winner takes its place (poll_names_plan in the database). */
export const OPEN_TITLE = 'Noe gøy sammen';
export const CHOOSE_QUESTION = 'Hva skal vi gjøre?';
/** As many as the database takes in one poll. */
export const MAX_POLL_OPTIONS = 20;

/** Every day an event covers: one, or each day of a weekend or a trip. */
export function eventDays(e: { selectedDate?: string | null; endDate?: string | null }): string[] {
  if (!e.selectedDate) return [];
  if (!e.endDate || e.endDate <= e.selectedDate) return [e.selectedDate];
  const out: string[] = [];
  for (let d = e.selectedDate; d <= e.endDate && out.length < 31; d = addDays(d, 1)) out.push(d);
  return out;
}

/** «Kari og Ola», «Kari, Ola og Per». */
export const membersText = (n: number) => (n === 1 ? '1 medlem' : `${n} medlemmer`);

export function namesText(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}`;
}
