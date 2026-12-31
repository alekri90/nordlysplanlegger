import { addDays, compareISO, dateRange, formatDayMonth, formatLong, parseISODate, WEEKDAYS, weekday } from './dates.ts';
import { formatKr } from './price.ts';

/**
 * «Festival»: the days, the tables and what they cost. Runs in the Node tests, so nothing from React Native here.
 * The same rules as the database (20270103000001 to 20270103000004) where both work something out.
 */

/** Per day: «vil», «kan», «kan ikke». Not binding. «Vil» on every day is the whole weekend. */
export type FestivalWish = 'want' | 'can' | 'no';
export const FESTIVAL_WISHES: { id: FestivalWish; label: string }[] = [
  { id: 'want', label: 'Vil' },
  { id: 'can', label: 'Kan' },
  { id: 'no', label: 'Kan ikke' },
];

export interface FestivalAct {
  /** "23:15", or empty until the festival has published it. */
  time: string;
  title: string;
  /** Where there are several. The title says it too, after « – ». */
  stage?: string;
}
export interface FestivalDay {
  date: string;
  /** In the order they play, as far as it is known. */
  acts: FestivalAct[];
}
/** What one table costs with the fewest seats; each seat more costs the same as the others. */
export interface FestivalCategory {
  name: string;
  tableOre: number;
}
export interface FestivalPlan {
  days: FestivalDay[];
  /** Seats at a table: from (you pay for these) and up to. */
  table: { min: number; max: number };
  categories: FestivalCategory[];
  /** What comes with a seat at the table. */
  included: string[];
  /** Tickets without a table. */
  tickets: { label: string; ore: number }[];
  facts: string[];
  links: { label: string; url: string }[];
  ageLimit: number | null;
  /** The day the prices and the programme were read, for a ready-made festival. */
  checked: string | null;
  /** Tickets only: everybody buys their own, and there is nothing to sign up for. */
  noTables?: true;
  /** The one in Oppdag it was made from (lib/festivalCatalog.ts). */
  festivalId?: string;
}
/** A festival from Oppdag, ready to plan. */
export interface FestivalPreset {
  id: string;
  title: string;
  place: string;
  startTime: string | null;
  /** "2027-07": where the calendar opens when the days aren't chosen yet. */
  month: string;
  /** What plays on every day it lasts. */
  program: FestivalDay[];
  /** Without days when the festival has no date yet, or lasts longer than a plan can. */
  plan: FestivalPlan;
}

/** The kind of table the organizer has chosen, so that everyone knows what a day costs before they answer. */
export interface FestivalTableChoice {
  category: string | null;
  /** One seat. */
  priceOre: number;
  seatsMin: number;
  seatsMax: number;
}

/** What a seat costs for, in one line: «Festivalbillett, buffet kl. 16–19 og egen bar. 20-årsgrense.» */
export function includedText(plan: Pick<FestivalPlan, 'included' | 'ageLimit'> | null): string | null {
  const list = (plan?.included ?? []).map((x, i) => (i ? x.replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase()) : x));
  const last = list.pop();
  const things = last ? `${list.length ? `${list.join(', ')}${/ og /.test(last) ? ',' : ' og'} ` : ''}${last}.` : '';
  return [things, plan?.ageLimit ? `${plan.ageLimit}-årsgrense.` : ''].filter(Boolean).join(' ') || null;
}

export const MAX_FESTIVAL_DAYS = 7;
export const MAX_TABLE_SEATS = 30;

/** «Egen festival»: the days between two dates, nothing filled in. */
export function blankPlan(from: string, to: string): FestivalPlan {
  return {
    days: dateRange(from, to)
      .slice(0, MAX_FESTIVAL_DAYS)
      .map((date) => ({ date, acts: [] })),
    table: { min: 8, max: 10 },
    categories: [],
    included: [],
    tickets: [],
    facts: [],
    links: [],
    ageLimit: null,
    checked: null,
  };
}

/** Other dates: what plays on a day that is still there stays, and `program` says what plays on a new one. */
export function withDays(plan: FestivalPlan, from: string, to: string, program: FestivalDay[] = []): FestivalPlan {
  return { ...plan, days: blankPlan(from, to).days.map((d) => plan.days.find((x) => x.date === d.date) ?? program.find((x) => x.date === d.date) ?? d) };
}

// --- The programme as text: one act per line, with the time first when it is known ----

export const actsText = (acts: FestivalAct[]) => acts.map((a) => (a.time ? `${a.time} ${a.title}` : a.title)).join('\n');

/** «23:15 Matoma», «21.30 Ravi», «CC Cowboys»: one per line, in that order. `stages`: those a line may end with. */
export function parseActs(value: string, stages: string[] = []): FestivalAct[] {
  return value
    .split('\n')
    .map((line) => {
      const m = /^\s*(?:kl\.?\s*)?([01]?\d|2[0-3])[:.]([0-5]\d)\s*[-–:]?\s*(.*)$/i.exec(line);
      return m && m[3].trim() ? { time: `${m[1].padStart(2, '0')}:${m[2]}`, title: m[3].trim() } : { time: '', title: line.trim() };
    })
    .filter((a) => a.title)
    .map((a) => {
      const stage = stages.find((s) => a.title.endsWith(` – ${s}`));
      return { ...a, title: a.title.slice(0, 80), ...(stage && { stage }) };
    })
    .slice(0, 40);
}

// --- Reading what is stored --------------------------------------------------

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const texts = (x: unknown) => list(x).map(text).filter(Boolean);
const ore = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : null);
const seats = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= MAX_TABLE_SEATS ? x : null);

/** The plan as stored with the event. Anything odd is left out, so an older or newer app never breaks the page. */
export function readPlan(raw: unknown): FestivalPlan | null {
  if (!isObject(raw)) return null;
  const days = list(raw.days)
    .filter(isObject)
    .map((d) => ({
      date: text(d.date),
      acts: list(d.acts)
        .filter(isObject)
        .map((a) => ({ time: /^\d{2}:\d{2}$/.test(text(a.time)) ? text(a.time) : '', title: text(a.title), ...(text(a.stage) && { stage: text(a.stage) }) }))
        .filter((a) => a.title),
    }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .sort((a, b) => compareISO(a.date, b.date));
  if (!days.length) return null;
  const table = isObject(raw.table) ? raw.table : {};
  const min = seats(table.min) ?? 8;
  return {
    days,
    table: { min, max: Math.max(min, seats(table.max) ?? min) },
    categories: list(raw.categories)
      .filter(isObject)
      .map((c) => ({ name: text(c.name), tableOre: ore(c.tableOre) ?? 0 }))
      .filter((c) => c.name && c.tableOre > 0),
    included: texts(raw.included),
    tickets: list(raw.tickets)
      .filter(isObject)
      .map((t) => ({ label: text(t.label), ore: ore(t.ore) ?? -1 }))
      .filter((t) => t.label && t.ore >= 0),
    facts: texts(raw.facts),
    // Only the web: a link here is opened for everyone who is invited.
    links: list(raw.links)
      .filter(isObject)
      .map((l) => ({ label: text(l.label), url: text(l.url) }))
      .filter((l) => l.label && /^https:\/\//i.test(l.url)),
    ageLimit: typeof raw.ageLimit === 'number' && raw.ageLimit > 0 ? raw.ageLimit : null,
    checked: /^\d{4}-\d{2}-\d{2}$/.test(text(raw.checked)) ? text(raw.checked) : null,
    ...(raw.noTables === true && { noTables: true as const }),
    ...(text(raw.festivalId) && { festivalId: text(raw.festivalId) }),
  };
}

// --- Money -------------------------------------------------------------------

/** One seat: the table shared by the fewest it is sold to, up to whole kroner. */
export const seatOre = (tableOre: number, min: number) => Math.ceil(tableOre / min / 100) * 100;

/** «Kategori 5: 19 000 kr for 8. 2 plasser til koster 4 750 kr.» */
export function categoryText(c: FestivalCategory, table: FestivalPlan['table']): { headline: string; detail: string | null } {
  const each = seatOre(c.tableOre, table.min);
  const extra = table.max - table.min;
  return {
    headline: `${formatKr(each)} per person`,
    detail: `${formatKr(c.tableOre)} for ${table.min}${extra > 0 ? ` · ${extra} til koster ${formatKr(extra * each)}` : ''}`,
  };
}

// --- Tables ------------------------------------------------------------------

// --- Those who come along ------------------------------------------------------

/** So many can one person answer, sign up and pay for, besides themselves. */
export const MAX_COMPANIONS = 9;

/** A name as it is stored: tidied, and never empty. */
export const companionName = (raw: string) => raw.replace(/\s+/g, ' ').trim().slice(0, 40).trim();

/** «Alex», «Alex + Kari», «Alex + Kari + Ida» */
export const withCompanions = (name: string, companions: string[]) => [name, ...companions].join(' + ');

/** Is somebody with this first name among them? «Kari Nordmann» and «kari» are taken for the same. */
export const sameFirstName = (name: string, among: string[]) => {
  const first = (n: string) => companionName(n).toLowerCase().split(' ')[0];
  return !!first(name) && among.some((n) => first(n) === first(name));
};

// --- Vorspiel ----------------------------------------------------------------

/** «Hos meg» as the others should read it: «Hos Kari». Anything else stays as it was typed. */
export function placeFrom(typed: string, me: string | null): string {
  const place = typed.replace(/\s+/g, ' ').trim().slice(0, 80).trim();
  const own = /^(?:hjemme\s+)?hos\s+(?:meg|oss)(?=$|[\s,.])/i;
  return me && own.test(place) ? place.replace(own, `Hos ${me}`) : place;
}

// --- Days --------------------------------------------------------------------

/** «Fredag» for a festival within a week, where each weekday is there once. */
export const dayName = (iso: string) => {
  const w = WEEKDAYS[weekday(iso)];
  return w[0].toUpperCase() + w.slice(1);
};
export const dayTitle = (iso: string) => formatLong(iso);

export interface WishCount {
  want: number;
  can: number;
  no: number;
}
/** Those who can come that day at all. */
export const ableCount = (c: WishCount) => c.want + c.can;

/** The day most can, then the one most want. Null when nobody has answered or two are the same. */
export function leadingDay(days: { date: string; counts: WishCount }[]): string | null {
  const sorted = [...days].sort((a, b) => ableCount(b.counts) - ableCount(a.counts) || b.counts.want - a.counts.want);
  const [first, second] = sorted;
  if (!first || !ableCount(first.counts)) return null;
  if (second && ableCount(second.counts) === ableCount(first.counts) && second.counts.want === first.counts.want) return null;
  return first.date;
}

/**
 * What the vote comes to: every day more than half of those who have answered want. Is there none, the day most can. Null when
 * nobody has answered or two days are the same. The same rule as festival_vote_result in the database.
 */
export function voteResult(days: { date: string; counts: WishCount }[], voters: number, today: string): string[] | null {
  const open = days.filter((d) => d.date >= today);
  const most = open.filter((d) => d.counts.want * 2 > voters).map((d) => d.date);
  if (most.length) return most.sort(compareISO);
  const lead = leadingDay(open);
  return lead ? [lead] : null;
}

/** «Hele helga» when that is what the days are, otherwise «Alle dagene». */
export const allDaysLabel = (days: string[]) => (days.length > 1 && days.length <= 3 && days.every((d) => weekday(d) >= 4) ? 'Hele helga' : 'Alle dagene');

/** «lørdag 12. juni», «fredag og lørdag», «hele helga»: festival_days_text in the database says the same. */
export function daysText(days: string[], all: string[]): string {
  const sorted = [...days].sort(compareISO);
  if (sorted.length === 1) return `${dayName(sorted[0]).toLowerCase()} ${formatDayMonth(sorted[0])}`;
  if (sorted.length === all.length) return allDaysLabel(all).toLowerCase();
  const names = sorted.map((d) => dayName(d).toLowerCase());
  return names.length ? `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}` : '';
}

/** How long people get to answer and pay, once the days are decided. */
export const PAY_CHOICES = [
  { days: 3, label: '3 dager' },
  { days: 7, label: 'En uke' },
  { days: 14, label: 'To uker' },
];

/**
 * When people must have paid: at 20:00 so many days from now, but no later than the evening before the first day, or (when that
 * is too soon) noon the same day. Null when it is too late. festival_send_out in the database takes nothing later.
 */
export function payDeadline(day: string, days: number, now: Date = new Date()): string | null {
  const at = new Date(now);
  at.setDate(at.getDate() + days);
  return payEvening(day, at, now);
}
/** The same for a day the organizer picks. */
export const payDeadlineOn = (day: string, date: string, now: Date = new Date()): string | null => payEvening(day, parseISODate(date), now);

function payEvening(day: string, on: Date, now: Date): string | null {
  const last = parseISODate(addDays(day, -1));
  last.setHours(20, 0, 0, 0);
  if (last.getTime() < now.getTime() + 2 * 3_600_000) {
    last.setDate(last.getDate() + 1);
    last.setHours(12, 0, 0, 0);
  }
  const at = new Date(on);
  at.setHours(20, 0, 0, 0);
  if (at.getTime() < now.getTime() + 3_600_000) return null;
  return last.getTime() > now.getTime() + 3_600_000 ? (at < last ? at : last).toISOString() : null;
}

/** When those who are missing are reminded by themselves (run_festival_signup): «tre dager før, dagen før og samme dag». Null when it is today. */
export function payReminders(deadline: string, now: Date = new Date()): string | null {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const left = Math.round((midnight(new Date(deadline)) - midnight(now)) / 86_400_000);
  // Never on the day it is sent out.
  const at = ([[3, 'tre dager før'], [1, 'dagen før'], [0, 'samme dag']] as const).filter(([before]) => left > before).map(([, words]) => words);
  return at.length > 1 ? `${at.slice(0, -1).join(', ')} og ${at[at.length - 1]}` : (at[0] ?? null);
}

/** «Kategori 3 · 3 000 kr per person» */
export const tableChoiceText = (t: Pick<FestivalTableChoice, 'category' | 'priceOre'>) => [t.category, `${formatKr(t.priceOre)} per person`].filter(Boolean).join(' · ');

/** What is missing before a festival of your own can be made. */
export function planProblem(plan: FestivalPlan): string | null {
  if (!plan.days.length) return 'Velg hvilke dager festivalen varer.';
  if (plan.days.length > MAX_FESTIVAL_DAYS) return `En festival kan vare i høyst ${MAX_FESTIVAL_DAYS} dager.`;
  if (plan.table.max < plan.table.min) return 'Et bord må ha plass til minst så mange som du betaler for.';
  return null;
}
