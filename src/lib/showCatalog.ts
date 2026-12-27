import { addDays, compareISO, formatLong, formatShort, monthKey } from './dates.ts';
import { finds, wordsIn } from './festivalCatalog.ts';
import type { Happening } from './happenings.ts';
import { isDate, isObject, isWeb, list, text } from './placeCatalog.ts';
import { formatKr } from './price.ts';

/**
 * Theatre, stand-up, shows and home matches in Oppdag: public/data/shows-v1.json, read from samlegjengen.no with a copy in
 * the app. As with the concerts, installed apps read new versions of the file: no key changes meaning, and what this doesn't
 * understand is left out. A play runs for weeks, so one entry has all its evenings. Runs in the Node tests, so nothing from
 * React Native here.
 */

export type ShowKind = 'theatre' | 'musical' | 'comedy' | 'opera_dance' | 'kids' | 'talk' | 'match' | 'other';
/** `one` is what a line in a list calls it. */
export const SHOW_KINDS: { id: ShowKind; label: string; one: string }[] = [
  { id: 'theatre', label: 'Teater', one: 'Teater' },
  { id: 'musical', label: 'Musikal og revy', one: 'Musikal og revy' },
  { id: 'comedy', label: 'Standup og humor', one: 'Humor' },
  { id: 'opera_dance', label: 'Opera og dans', one: 'Opera og dans' },
  { id: 'kids', label: 'For barn', one: 'For barn' },
  { id: 'talk', label: 'Foredrag', one: 'Foredrag' },
  { id: 'match', label: 'Kamper', one: 'Kamp' },
  { id: 'other', label: 'Annet', one: 'Arrangement' },
];

export const SPORTS = { football: 'Fotball', handball: 'Håndball', basketball: 'Basketball', ice_hockey: 'Ishockey', volleyball: 'Volleyball' } as const;
export type Sport = keyof typeof SPORTS;

export interface ShowDate {
  date: string;
  /** "20:00", or empty until it is known. */
  time: string;
  soldOut: boolean;
}

export interface CatalogShow extends Happening {
  id: string;
  title: string;
  /** One short sentence. May be empty. */
  about: string;
  /** «Kilden, Teatersalen» */
  venue: string;
  kind: ShowKind;
  sport: Sport | null;
  /** In order, at least one. */
  dates: ShowDate[];
  /** The cheapest ordinary ticket, or the lower end of the range the venue gives. 0: free. Null: not known. */
  ore: number | null;
  oreTo: number | null;
  age: number | null;
  /** The age is a piece of advice, not a limit at the door. */
  ageAdvised: boolean;
  /** Where to read more and buy. */
  url: string;
  source: string;
  checked: string;
}
export interface ShowCatalog {
  updated: string;
  shows: CatalogShow[];
}

const isTime = (x: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const kroner = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.round(x * 100) : null);

/** With the days it goes on: what is over is taken out as they pass. Null when there are none. */
function withDates(show: Omit<CatalogShow, 'start' | 'end' | 'month'>, dates: ShowDate[]): CatalogShow | null {
  if (!dates.length) return null;
  const start = dates[0].date;
  return { ...show, dates, start, end: dates[dates.length - 1].date, month: monthKey(start) };
}

function readShow(raw: unknown): CatalogShow | null {
  if (!isObject(raw)) return null;
  const [id, title, venue, town, url] = [raw.id, raw.title, raw.venue, raw.town, raw.url].map(text);
  if (!/^[a-z0-9-]{1,80}$/.test(id) || !title || !venue || !town || !isWeb(url)) return null;
  const dates = list(raw.dates)
    .filter(isObject)
    .map((d) => ({ date: text(d.date), time: isTime(text(d.time)) ? text(d.time) : '', soldOut: d.soldOut === true }))
    .filter((d) => isDate(d.date))
    .sort((a, b) => compareISO(a.date, b.date) || (a.time || '99').localeCompare(b.time || '99'));
  const [ore, oreTo] = [raw.kr, raw.krTo].map(kroner);
  return withDates(
    {
      id,
      title,
      about: text(raw.about),
      venue,
      town,
      kind: SHOW_KINDS.find((k) => k.id === raw.kind)?.id ?? 'other',
      sport: (Object.keys(SPORTS) as Sport[]).find((s) => s === raw.sport) ?? null,
      dates,
      ore,
      oreTo: ore !== null && oreTo !== null && oreTo > ore ? oreTo : null,
      age: typeof raw.age === 'number' && raw.age > 0 ? raw.age : null,
      ageAdvised: raw.ageAdvised === true,
      url,
      source: isWeb(text(raw.source)) ? text(raw.source) : url,
      checked: isDate(text(raw.checked)) ? text(raw.checked) : '',
    },
    dates,
  );
}

const inOrder = (a: CatalogShow, b: CatalogShow) => compareISO(a.start!, b.start!) || (a.dates[0].time || '99').localeCompare(b.dates[0].time || '99') || a.title.localeCompare(b.title, 'nb');

/** The file, in the order they begin. Null when it isn't one (an error page, or a version made for a newer app). */
export function readShows(raw: unknown): ShowCatalog | null {
  if (!isObject(raw) || raw.version !== 1 || !isDate(text(raw.updated)) || !Array.isArray(raw.shows)) return null;
  const seen = new Set<string>();
  const shows = raw.shows
    .map(readShow)
    .filter((s): s is CatalogShow => !!s && !seen.has(s.id) && !!seen.add(s.id))
    .sort(inOrder);
  return shows.length ? { updated: text(raw.updated), shows } : null;
}

/** Those with evenings left, and only those evenings. */
export const upcomingShows = (shows: CatalogShow[], today: string): CatalogShow[] =>
  shows
    .map((s) => withDates(s, s.dates.filter((d) => compareISO(d.date, today) >= 0)))
    .filter((s): s is CatalogShow => !!s)
    .sort(inOrder);

/** As for the festivals: the newest one, and never one from a day that hasn't been. */
export const newestShows = (bundled: ShowCatalog, live: ShowCatalog | null, today: string) =>
  live && compareISO(live.updated, bundled.updated) >= 0 && compareISO(live.updated, addDays(today, 1)) <= 0 ? live : bundled;

/** «Håndball», «Humor» */
export const showKind = (s: Pick<CatalogShow, 'kind' | 'sport'>) => (s.kind === 'match' && s.sport ? SPORTS[s.sport] : SHOW_KINDS.find((k) => k.id === s.kind)!.one);

/**
 * The evening somebody means: the very one, also when there are two that day. Without a time the first that day that isn't
 * sold out, and without a day the first of them all. The list can change while they look at it, so this is asked every time.
 */
export function eveningOf(s: Pick<CatalogShow, 'dates'>, date?: string, time?: string): ShowDate {
  const free = (list: ShowDate[]) => list.find((d) => !d.soldOut) ?? list[0];
  const that = s.dates.filter((d) => d.date === date);
  return that.find((d) => d.time === time) ?? free(that) ?? free(s.dates);
}

/** «Lør 9. jan · kl. 20:00» */
export const dateWhen = (d: ShowDate) => [formatShort(d.date), d.time && `kl. ${d.time}`].filter(Boolean).join(' · ');
/** The evenings as choices: with the time only where it isn't the usual one, or there are two that day. */
export function dateChoices(dates: ShowDate[]): string[] {
  const count = new Map<string, number>();
  for (const d of dates) count.set(d.time, (count.get(d.time) ?? 0) + 1);
  const usual = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  return dates.map((d) => `${d.time === usual && dates.filter((x) => x.date === d.date).length === 1 ? formatShort(d.date) : dateWhen(d)}${d.soldOut ? ' (utsolgt)' : ''}`);
}
/** «Lørdag 9. januar kl. 20:00» */
export const dateWhenLong = (d: ShowDate) => [formatLong(d.date), d.time && `kl. ${d.time}`].filter(Boolean).join(' ');

/** «18-årsgrense», «Anbefalt fra 14 år» */
export const showAge = (s: Pick<CatalogShow, 'age' | 'ageAdvised'>) => (s.age === null ? null : s.ageAdvised ? `Anbefalt fra ${s.age} år` : `${s.age}-årsgrense`);

/** «Kilden, Teatersalen, Kristiansand» */
export const showWhere = (s: Pick<CatalogShow, 'venue' | 'town'>) => (s.venue.includes(s.town) ? s.venue : `${s.venue}, ${s.town}`);
/** The same without the hall, for a list: «Kilden, Kristiansand» */
export const showHouse = (s: Pick<CatalogShow, 'venue' | 'town'>) => showWhere({ venue: s.venue.split(',')[0].trim(), town: s.town });

const priceRange = (s: Pick<CatalogShow, 'ore' | 'oreTo'>) => (s.ore !== null && s.oreTo !== null ? `${formatKr(s.ore).replace(/\s*kr$/, '')}–${formatKr(s.oreTo)}` : null);
/** «Gratis», «Fra 450 kr», «160–465 kr». Null when the price isn't known. Whether it is sold out goes for one evening: `soldOut`. */
export const showPrice = (s: Pick<CatalogShow, 'ore' | 'oreTo'>): string | null => (s.ore === null ? null : s.ore === 0 && !s.oreTo ? 'Gratis' : (priceRange(s) ?? `Fra ${formatKr(s.ore)}`));

/** What people type, besides the name and the place. */
export const SHOW_WORDS: Record<ShowKind, string> = {
  theatre: 'teater forestilling skuespill',
  musical: 'musikal revy forestilling show',
  comedy: 'standup stand-up humor komiker show',
  opera_dance: 'opera dans ballett forestilling',
  kids: 'barn familie barneforestilling forestilling teater',
  talk: 'foredrag samtale',
  match: 'kamp hjemmekamp sport',
  other: 'show forestilling',
};
export function searchShows(shows: CatalogShow[], query: string): CatalogShow[] {
  const typed = wordsIn(query);
  return typed.length ? shows.filter((s) => finds(typed, s.title, s.venue, s.town, SHOW_WORDS[s.kind], s.sport && SPORTS[s.sport])) : shows;
}

/** What a plan for one evening of it starts with. */
export const showPlan = (s: CatalogShow, d: ShowDate) => ({
  title: s.title.slice(0, 80),
  category: s.kind === 'match' ? ('sport' as const) : ('concert' as const),
  date: d.date,
  time: d.time || null,
  place: showWhere(s).slice(0, 80),
  details: `${d.soldOut ? 'Var utsolgt da vi sjekket. ' : ''}${s.ore === 0 && !s.oreTo ? 'Les mer' : `Billetter${priceRange(s) ? ` (${priceRange(s)})` : ''}`}: ${s.url}`,
  /** Everyone buys their own. With a range nobody knows what it comes to: it is in the text instead. */
  price: s.ore && !s.oreTo ? { mode: 'per_person' as const, amountOre: s.ore, paidTo: 'venue' as const } : null,
});
export type ShowPlan = ReturnType<typeof showPlan>;
