import { addDays, compareISO, daysBetween, MONTHS, MONTHS_SHORT, parseISODate, today, toISODate, weekday } from './dates.ts';
import { formatKr } from './price.ts';
import { weekNumber } from './stats.ts';

/**
 * «Ferie»: weeks, prices and texts. Runs in the Node tests, so nothing from React Native here. The same rules as the
 * database (20261231000001_trips.sql) where both work something out.
 */

export type TripPhase = 'collect' | 'vote' | 'decided';
export type TripKind = 'house' | 'charter' | 'city' | 'cabin' | 'camping' | 'other';
export type TripLength = 'weekend' | 'week' | 'two_weeks';
export type TripLinkKind = 'travel' | 'stay' | 'other';

/** A plan of the type «Ferie». */
export const isTrip = (e: { activityType?: string | null }) => e.activityType === 'trip';

/** Lasts from the first day to the last: a holiday, a festival. */
export const lastsDays = (e: { activityType?: string | null }) => isTrip(e) || e.activityType === 'festival';

/** The day a plan is over: a holiday and a festival last until their last day, other plans count from the first, as they always have. */
export const lastDay = (e: { activityType?: string | null; selectedDate?: string | null; endDate?: string | null }): string | null => (lastsDays(e) ? e.endDate : null) ?? e.selectedDate ?? null;

/**
 * Over: nobody says whether they're coming any more. The server closes a plan some time the day after, so the day counts
 * too. Only for the answer: the plan itself is there for those who came (a party goes on past midnight).
 */
export function isOver(e: Parameters<typeof lastDay>[0] & { status: string }, now: string = today()): boolean {
  const last = lastDay(e);
  return e.status === 'completed' || (!!last && last < now);
}

export const TRIP_KINDS: { id: TripKind; label: string }[] = [
  { id: 'house', label: 'Leie hus' },
  { id: 'charter', label: 'Charter' },
  { id: 'city', label: 'Storby' },
  { id: 'cabin', label: 'Hytte i Norge' },
  { id: 'camping', label: 'Bobil eller telt' },
  { id: 'other', label: 'Alt er greit' },
];
export const kindLabel = (kind: TripKind | null | undefined) => (kind === 'other' ? null : (TRIP_KINDS.find((k) => k.id === kind)?.label ?? null));

export const TRIP_LENGTHS: { id: TripLength; label: string }[] = [
  { id: 'weekend', label: 'Langhelg' },
  { id: 'week', label: 'En uke' },
  { id: 'two_weeks', label: 'To uker' },
];

/** What each one can spend. The number is stored; the last has no limit. */
export const TRIP_BUDGETS: { id: number; label: string; limitOre: number | null }[] = [
  { id: 0, label: 'Under 5 000', limitOre: 500_000 },
  { id: 1, label: 'Til 10 000', limitOre: 1_000_000 },
  { id: 2, label: 'Til 15 000', limitOre: 1_500_000 },
  { id: 3, label: 'Mer', limitOre: null },
];
export const MAX_VOTES = 3;
/** So many households must have given a budget before anything about it is shown. */
export const BUDGET_FROM = 3;

// --- Weeks -------------------------------------------------------------------

export const mondayOf = (iso: string) => addDays(iso, -weekday(iso));

/** Monday of a week in a year, as Norwegian calendars count. */
export function mondayOfWeek(year: number, week: number): string {
  return addDays(mondayOf(`${year}-01-04`), (week - 1) * 7);
}

export function weeksInYear(year: number): number {
  return weekNumber(addDays(mondayOfWeek(year + 1, 1), -7));
}

/** Easter Sunday (Meeus). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export type SeasonId = 'winter' | 'easter' | 'summer' | 'autumn' | 'christmas';
export interface Season {
  id: SeasonId;
  label: string;
  weeks: string[];
}

/** The holidays most people have. The winter and autumn breaks differ by county, so all their weeks are here. */
export function seasons(year: number, from: string): Season[] {
  const list: Season[] = [
    { id: 'winter', label: 'Vinterferie', weeks: [8, 9, 10].map((w) => mondayOfWeek(year, w)) },
    { id: 'easter', label: 'Påske', weeks: [mondayOf(easterSunday(year))] },
    { id: 'summer', label: 'Sommer', weeks: [26, 27, 28, 29, 30, 31].map((w) => mondayOfWeek(year, w)) },
    { id: 'autumn', label: 'Høstferie', weeks: [40, 41].map((w) => mondayOfWeek(year, w)) },
    { id: 'christmas', label: 'Jul og nyttår', weeks: [mondayOf(`${year}-12-24`), mondayOf(`${year}-12-31`)] },
  ];
  return list.map((s) => ({ ...s, weeks: s.weeks.filter((w) => w > from) })).filter((s) => s.weeks.length);
}

/** On from the start: everything but Christmas, which most have plans for. */
export const defaultWeeks = (year: number, from: string) =>
  seasons(year, from)
    .filter((s) => s.id !== 'christmas')
    .flatMap((s) => s.weeks)
    .sort(compareISO);

/** Every week of the year that has not begun. */
export function yearWeeks(year: number, from: string): string[] {
  return Array.from({ length: weeksInYear(year) }, (_, i) => mondayOfWeek(year, i + 1)).filter((w) => w > from);
}

/** The weeks under the holidays they belong to, and the rest by month: how both sides show them. */
export function weekGroups(weeks: string[]): { label: string; weeks: string[] }[] {
  const left = new Set(weeks);
  const out: { label: string; weeks: string[]; first: string }[] = [];
  for (const year of new Set(weeks.map((w) => Number(addDays(w, 3).slice(0, 4))))) {
    for (const s of seasons(year, '0000-00-00')) {
      const mine = s.weeks.filter((w) => left.has(w));
      if (mine.length) out.push({ label: s.label, weeks: mine, first: mine[0] });
      mine.forEach((w) => left.delete(w));
    }
  }
  for (const w of [...left].sort(compareISO)) {
    const month = MONTHS[Number(addDays(w, 3).slice(5, 7)) - 1];
    const label = month.charAt(0).toUpperCase() + month.slice(1);
    const group = out.find((g) => g.label === label && g.first.slice(0, 4) === w.slice(0, 4));
    if (group) group.weeks.push(w);
    else out.push({ label, weeks: [w], first: w });
  }
  return out.sort((a, b) => compareISO(a.first, b.first)).map(({ label, weeks: w }) => ({ label, weeks: w }));
}

export const weekLabel = (monday: string) => `Uke ${weekNumber(monday)}`;

/** The two years worth planning for, the likely one first: next year from October. */
export function tripYears(from: string): number[] {
  const y = Number(from.slice(0, 4));
  return Number(from.slice(5, 7)) >= 10 ? [y + 1, y] : [y, y + 1];
}

// --- Days --------------------------------------------------------------------

/** «12.–19. juli», «28. juni – 5. juli»: as trip_days_text() in the database. */
export function daysText(from: string, to?: string | null): string {
  const a = parseISODate(from);
  if (!to || to === from) return `${a.getDate()}. ${MONTHS[a.getMonth()]}`;
  const b = parseISODate(to);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${a.getDate()}.–${b.getDate()}. ${MONTHS[b.getMonth()]}`;
  return `${a.getDate()}. ${MONTHS[a.getMonth()]} – ${b.getDate()}. ${MONTHS[b.getMonth()]}`;
}

/** «12.–19. jul» for narrow places. */
export function daysShort(from: string, to: string): string {
  const a = parseISODate(from);
  const b = parseISODate(to);
  const end = `${b.getDate()}. ${MONTHS_SHORT[b.getMonth()]}`;
  return from.slice(0, 7) === to.slice(0, 7) ? `${a.getDate()}.–${end}` : `${a.getDate()}. ${MONTHS_SHORT[a.getMonth()]}–${end}`;
}

export const nights = (from: string, to: string) => Math.max(0, daysBetween(from, to));
export const nightsText = (n: number) => `${n} ${n === 1 ? 'natt' : 'netter'}`;

/** What the days are likely to be for a week: most rentals and charters change on a Saturday. */
export function likelyDays(monday: string, length: TripLength | null): { start: string; end: string } {
  if (length === 'weekend') return { start: addDays(monday, 3), end: addDays(monday, 6) };
  return { start: addDays(monday, -2), end: addDays(monday, length === 'two_weeks' ? 12 : 5) };
}

/** The weeks from best to worst: fewest who can't, then earliest. */
export function rankWeeks<T extends { week: string; cannot: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.cannot - b.cannot || compareISO(a.week, b.week));
}

/** The length most people want (the shorter one when it's a tie). */
export function topLength(lengths: Partial<Record<TripLength, number>>): TripLength | null {
  let best: TripLength | null = null;
  for (const { id } of TRIP_LENGTHS) if ((lengths[id] ?? 0) > (best ? (lengths[best] ?? 0) : 0)) best = id;
  return best;
}

// --- Prices ------------------------------------------------------------------

export interface TripCost {
  /** For everyone together: the house. */
  stayOre: number | null;
  /** Each: the flight. */
  travelOre: number | null;
  /** Each, with everything: a charter. */
  personOre: number | null;
}

/** What it costs each, and whether that is all of it: as trip_price() in the database. */
export function tripPrice(o: TripCost, heads: number): { eachOre: number | null; complete: boolean } {
  if (o.personOre != null) return { eachOre: o.personOre, complete: true };
  if (o.stayOre != null) return { eachOre: Math.round(o.stayOre / Math.max(heads, 1)) + (o.travelOre ?? 0), complete: o.travelOre != null };
  return { eachOre: null, complete: false };
}

/** The lowest budget anyone gave, in øre: null until enough households have answered. */
export function budgetLimit(budgets: (number | null)[], households: number): number | null {
  const given = budgets.filter((b): b is number => b != null);
  if (households < BUDGET_FROM || !given.length) return null;
  return TRIP_BUDGETS[Math.min(...given)].limitOre ?? Number.MAX_SAFE_INTEGER;
}

/** Whole kroner: nobody plans a holiday in øre. */
export const roundKr = (ore: number) => formatKr(Math.round(ore / 100) * 100);

/** «6 100 kr per person med reise», «3 600 kr per person, reisen kommer i tillegg», «Reisen: 2 500 kr». */
export function priceLine(o: TripCost & { eachOre: number | null; complete: boolean }): string | null {
  if (o.eachOre == null) return o.travelOre != null ? `Reisen koster ca. ${roundKr(o.travelOre)} per person` : null;
  if (o.personOre != null) return `${roundKr(o.eachOre)} per person, alt inkludert`;
  return `${roundKr(o.eachOre)} per person${o.complete ? ' med reise' : ', reisen kommer i tillegg'}`;
}

/** How the price was given: «Hus 36 000 kr · reise 2 500 kr». */
export function costLine(o: TripCost): string | null {
  if (o.personOre != null) return `${roundKr(o.personOre)} per person, alt inkludert`;
  const parts = [o.stayOre != null ? `${roundKr(o.stayOre)} for alle` : null, o.travelOre != null ? `reise ca. ${roundKr(o.travelOre)}` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

// --- Links -------------------------------------------------------------------

/** The address in what was pasted, and the words around it («Hus på Kreta https://…» from a share button). */
export function splitPasted(text: string): { url: string | null; words: string } {
  const m = text.match(/\bhttps?:\/\/[^\s<>"']+|\bwww\.[^\s<>"']+/i);
  if (!m) return { url: null, words: text.trim() };
  const raw = m[0].replace(/[).,;!?]+$/, '');
  const words = (text.slice(0, m.index) + ' ' + text.slice((m.index ?? 0) + m[0].length)).replace(/\s+/g, ' ').replace(/[\s:–-]+$/, '').trim();
  return { url: /^https?:/i.test(raw) ? raw : `https://${raw}`, words };
}

/** «airbnb.no/rooms/1» → «https://airbnb.no/rooms/1». Null when it can't be a web address. */
export function normalizeUrl(text: string): string | null {
  const t = text.trim();
  // As long as the database takes.
  if (!t || t.length > 990) return null;
  const found = splitPasted(t).url;
  if (found) return found;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t) ? `https://${t}` : null;
}

export function hostOf(url: string): string {
  const m = url.match(/^https?:\/\/(?:www\.)?([^/?#:]+)/i);
  return m ? m[1].toLowerCase() : url;
}

// --- Texts -------------------------------------------------------------------

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** «4 familier · 7 voksne · 3 barn», never broken between a number and its word. */
export function countLine(c: { families: number; adults: number; children: number }): string {
  const parts = [n(c.families, 'familie', 'familier'), n(c.adults, 'voksen', 'voksne'), c.children ? `${c.children} barn` : null];
  return parts.filter((p) => p !== null).map((p) => p.replace(' ', '\u00a0')).join(' · ');
}

/** «2 voksne og 1 barn» */
export function headsText(adults: number, children: number): string {
  return children ? `${n(adults, 'voksen', 'voksne')} og ${children} barn` : n(adults, 'voksen', 'voksne');
}

/**
 * The name from what was typed: «ferie» → «Ferie 2027», «sommerferie» → «Sommerferie 2027». Null for a name of one's own
 * («Ferie med gjengen»), which is left alone.
 */
export function tripTitle(text: string, keywords: string[], from: string = toISODate(new Date())): string | null {
  const words = text.trim().toLowerCase().split(/[^a-zæøåäöü0-9]+/).filter(Boolean);
  const year = words.find((w) => /^20\d\d$/.test(w)) ?? String(tripYears(from)[0]);
  const rest = words.filter((w) => !/^20\d\d$/.test(w));
  if (rest.length > 1 || (rest.length && !keywords.some((k) => k.startsWith(rest[0])))) return null;
  const name = rest.length && /ferie$/.test(rest[0]) ? rest[0] : 'ferie';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}

/** The question in the invitation, before anything is decided. */
export function tripInviteTitle(title: string): string {
  return /^(.*\S)?\s*20\d\d$/.test(title) && /ferie/i.test(title) ? `Bli med å planlegge ${title.charAt(0).toLowerCase()}${title.slice(1).replace(/\s+(20\d\d)$/, ' i $1')}` : `Bli med å planlegge ${title}`;
}

/** Default time for suggestions: ten days, at eight in the evening. */
export function suggestDeadline(days: number, now: Date = new Date()): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(20, 0, 0, 0);
  return d.toISOString();
}

export const deadlineDay = (iso: string) => {
  const d = new Date(iso);
  return daysText(toISODate(d));
};

/**
 * For the organizer: who the next step waits for. `others` is how many there are besides them: with nobody else on the
 * plan there is nothing to say (null).
 */
export function waitingLine(phase: TripPhase, names: string[], others: number): string | null {
  if (!names.length) return others ? (phase === 'vote' ? 'Alle har stemt.' : 'Alle har svart.') : null;
  const short = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} til`] : names;
  const who = short.length === 1 ? short[0] : `${short.slice(0, -1).join(', ')} og ${short[short.length - 1]}`;
  return `${who} har ikke ${phase === 'collect' ? 'svart ennå' : phase === 'vote' ? 'stemt ennå' : 'svart på om de blir med'}.`;
}
