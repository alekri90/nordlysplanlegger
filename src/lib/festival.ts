import { compareISO, dateRange, formatLong, WEEKDAYS, weekday } from './dates.ts';
import { formatKr } from './price.ts';

/**
 * «Festival»: the days, the tables and what they cost. Runs in the Node tests, so nothing from React Native here.
 * The same rules as the database (20270103000001_festival.sql) where both work something out.
 */

/** Per day: «vil helst», «kan», «kan ikke». Not binding. */
export type FestivalWish = 'want' | 'can' | 'no';
export const FESTIVAL_WISHES: { id: FestivalWish; label: string }[] = [
  { id: 'want', label: 'Vil helst' },
  { id: 'can', label: 'Kan' },
  { id: 'no', label: 'Kan ikke' },
];

export interface FestivalAct {
  /** "23:15", or empty until the festival has published it. */
  time: string;
  title: string;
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
}
export interface FestivalPreset {
  id: string;
  title: string;
  place: string;
  startTime: string | null;
  plan: FestivalPlan;
}

export const MAX_FESTIVAL_DAYS = 7;
export const MAX_TABLE_SEATS = 30;

/** Read from sommerbris.com and the ticket shop on 26 December 2026. Only Matoma's time was published then. */
export const SOMMERBRIS_2027: FestivalPreset = {
  id: 'sommerbris-2027',
  title: 'Sommerbris 2027',
  place: 'Odderøya, Kristiansand',
  startTime: '15:00',
  plan: {
    days: [
      { date: '2027-06-11', acts: ['CC Cowboys', 'Trang Fødsel', 'Zimmermann', 'Ravi', 'Julie Bergan', 'Kjartan Lauritzen'].map((title) => ({ time: '', title })) },
      {
        date: '2027-06-12',
        acts: [...['Return', 'Chris Holsten', 'Petra Marklund', 'Freddy Kalas', 'Vidar Villa'].map((title) => ({ time: '', title })), { time: '23:15', title: 'Matoma' }],
      },
    ],
    table: { min: 8, max: 10 },
    categories: [
      { name: 'Kategori 1', tableOre: 2_800_000 },
      { name: 'Kategori 2', tableOre: 2_600_000 },
      { name: 'Kategori 3', tableOre: 2_400_000 },
      { name: 'Kategori 4', tableOre: 2_280_000 },
      { name: 'Kategori 5', tableOre: 1_900_000 },
    ],
    included: ['Festivalbillett den dagen', 'Sitteplass under tak', 'Buffet kl. 16–19', '2 flasker vin til bordet', 'Egen bar og egne toaletter'],
    tickets: [
      { label: 'Dagsbillett', ore: 99_900 },
      { label: 'Festivalpass, begge dager', ore: 149_900 },
      { label: 'All Inclusive, begge dager', ore: 499_900 },
    ],
    facts: [
      'Bordene bestilles for én dag om gangen',
      'Portene åpner kl. 13, og det er slutt kl. 01',
      'Alle må selv bytte billetten i armbånd ved inngangen',
      'Billetter refunderes ikke, heller ikke om programmet endres',
      'Bare kort. Egen mat og drikke er ikke lov',
      'Bordene har pleid å bli utsolgt lenge før festivalen',
    ],
    links: [
      { label: 'Bestill bord fredag', url: 'https://sommerbris.ticketco.events/no/nb/events/1146913/' },
      { label: 'Bestill bord lørdag', url: 'https://sommerbris.ticketco.events/no/nb/events/1146932/' },
      { label: 'Vanlige billetter', url: 'https://sommerbris.ticketco.events/no/nb/e/sommerbris_2027' },
      { label: 'Om bordene', url: 'https://sommerbris.com/skillingsloungen/' },
      { label: 'Hotell med festivalpris', url: 'https://sommerbris.com/nyheter/festivalhotell/' },
    ],
    ageLimit: 20,
    checked: '2026-12-26',
  },
};

export const FESTIVAL_PRESETS: FestivalPreset[] = [SOMMERBRIS_2027];

const lastDate = (p: FestivalPlan) => p.days[p.days.length - 1]?.date ?? '';

/** The ready-made festivals that aren't over. */
export const upcomingPresets = (today: string) => FESTIVAL_PRESETS.filter((p) => compareISO(lastDate(p.plan), today) >= 0);

/** «sommerbris», «Sommerbris 2027», «bord på sommerbris» → the ready-made one. */
export function presetForText(text: string, today: string): FestivalPreset | null {
  const t = text.toLowerCase();
  return upcomingPresets(today).find((p) => t.includes(p.title.toLowerCase().replace(/\s+\d{4}$/, ''))) ?? null;
}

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

/** Other dates: what plays on a day that is still there stays. */
export function withDays(plan: FestivalPlan, from: string, to: string): FestivalPlan {
  return { ...plan, days: blankPlan(from, to).days.map((d) => plan.days.find((x) => x.date === d.date) ?? d) };
}

// --- The programme as text: one act per line, with the time first when it is known ----

export const actsText = (acts: FestivalAct[]) => acts.map((a) => (a.time ? `${a.time} ${a.title}` : a.title)).join('\n');

/** «23:15 Matoma», «21.30 Ravi», «CC Cowboys»: one per line, in that order. */
export function parseActs(value: string): FestivalAct[] {
  return value
    .split('\n')
    .map((line) => {
      const m = /^\s*(?:kl\.?\s*)?([01]?\d|2[0-3])[:.]([0-5]\d)\s*[-–:]?\s*(.*)$/i.exec(line);
      return m && m[3].trim() ? { time: `${m[1].padStart(2, '0')}:${m[2]}`, title: m[3].trim() } : { time: '', title: line.trim() };
    })
    .filter((a) => a.title)
    .map((a) => ({ ...a, title: a.title.slice(0, 80) }))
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
        .map((a) => ({ time: /^\d{2}:\d{2}$/.test(text(a.time)) ? text(a.time) : '', title: text(a.title) }))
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

export interface TableFill {
  /** Tables that can be booked now. */
  tables: number;
  /** How many get a seat at them, and how many are left over. */
  seated: number;
  waiting: number;
  /** How many more it takes to fill the next table (0 when everyone has a seat). */
  missing: number;
  /** Seats still free at the tables that can be booked. */
  free: number;
}

/** So many people at tables of `min` to `max`: everyone together when it adds up, else as many full tables as possible. */
export function fillTables(people: number, { min, max }: FestivalPlan['table']): TableFill {
  const n = Math.max(0, Math.floor(people));
  const most = Math.floor(n / min);
  if (n > 0 && n <= most * max) {
    const tables = Math.ceil(n / max);
    return { tables, seated: n, waiting: 0, missing: 0, free: tables * max - n };
  }
  return { tables: most, seated: most * max, waiting: n - most * max, missing: (most + 1) * min - n, free: 0 };
}

/** The people at each table, as even as possible: 17 at 2 → [9, 8]. */
export function perTable(people: number, tables: number): number[] {
  if (tables < 1) return [];
  const base = Math.floor(people / tables);
  const more = people % tables;
  return Array.from({ length: tables }, (_, i) => base + (i < more ? 1 : 0));
}

/** Can so many seats be booked at so many tables? */
export const seatsFit = (count: number, tables: number, { min, max }: FestivalPlan['table']) => tables >= 1 && count >= tables * min && count <= tables * max;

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

/**
 * Who gets the seats, in the order they signed up: those who signed up together sit together or wait together. When there
 * isn't room for all of them, the next who fit get the seats. The same rule as festival_settle in the database.
 */
export function seatParties(heads: number[], seats: number): boolean[] {
  let free = seats;
  return heads.map((n) => {
    if (n > free) return false;
    free -= n;
    return true;
  });
}
const placedOf = (heads: number[], seats: number) => {
  const got = seatParties(heads, seats);
  return heads.reduce((sum, n, i) => sum + (got[i] ? n : 0), 0);
};

/** At a table being booked: how many of those signed up get a seat. Those who have one keep it. */
export function placedAt(people: { heads: number; seat: boolean }[], seats: number): number {
  const seated = people.reduce((sum, p) => sum + (p.seat ? p.heads : 0), 0);
  return seated + placedOf(people.filter((p) => !p.seat).map((p) => p.heads), seats - seated);
}

const tablesText = (n: number) => (n === 1 ? '1 bord' : `${n} bord`);

/** Where it stands for one day, in one or two short lines. With `parties`, those who wait because they are several count too. */
export function fillText(people: number, table: FestivalPlan['table'], parties?: number[]): { headline: string; detail: string | null } {
  const f = fillTables(people, table);
  if (f.waiting && parties) f.waiting = people - placedOf(parties, f.seated);
  if (!f.tables) return { headline: `Mangler ${f.missing} til første bord`, detail: `${people} av ${table.min} er bindende påmeldt` };
  if (f.waiting) {
    return {
      headline: `${tablesText(f.tables)} kan bestilles`,
      detail: `${f.waiting} får ikke plass ennå. ${f.missing} til gir bord nummer ${f.tables + 1}`,
    };
  }
  const full = f.tables === 1 ? 'bordet er fullt' : 'bordene er fulle';
  return { headline: `${tablesText(f.tables)} kan bestilles`, detail: f.free ? `Alle ${f.seated} får plass, og det er rom til ${f.free} til` : `Alle ${f.seated} får plass, og ${full}` };
}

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

/** What is missing before a festival of your own can be made. */
export function planProblem(plan: FestivalPlan): string | null {
  if (!plan.days.length) return 'Velg hvilke dager festivalen varer.';
  if (plan.days.length > MAX_FESTIVAL_DAYS) return `En festival kan vare i høyst ${MAX_FESTIVAL_DAYS} dager.`;
  if (plan.table.max < plan.table.min) return 'Et bord må ha plass til minst så mange som du betaler for.';
  return null;
}
