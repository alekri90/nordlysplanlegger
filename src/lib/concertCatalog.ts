import { addDays, compareISO, formatLong, formatShort, monthKey } from './dates.ts';
import { finds, wordsIn } from './festivalCatalog.ts';
import type { Happening } from './happenings.ts';
import { formatKr } from './price.ts';

/**
 * The concerts in Oppdag that aren't part of a festival: public/data/concerts-v1.json, read from samlegjengen.no with a copy
 * in the app. As with the festivals, installed apps read new versions of the file: no key changes meaning, and what this
 * doesn't understand is left out. Runs in the Node tests, so nothing from React Native here.
 */

export type Genre = 'pop' | 'rock' | 'jazz' | 'classical' | 'folk' | 'kids' | 'other';
export const GENRES: { id: Genre; label: string }[] = [
  { id: 'pop', label: 'Pop og soul' },
  { id: 'rock', label: 'Rock og blues' },
  { id: 'jazz', label: 'Jazz' },
  { id: 'classical', label: 'Klassisk og kor' },
  { id: 'folk', label: 'Viser og country' },
  { id: 'kids', label: 'For barn' },
  { id: 'other', label: 'Annet' },
];

export interface CatalogConcert extends Happening {
  id: string;
  title: string;
  /** Who plays, the headliner first. Empty when nobody is named. */
  artists: string[];
  /** «Kilden, Konsertsalen» */
  venue: string;
  date: string;
  /** "20:00", or empty until it is known. */
  time: string;
  /** Other times the same day. */
  more: string[];
  doors: string | null;
  genre: Genre;
  /** The cheapest ordinary ticket, or the lower end of the range the venue gives. 0: free. Null: not known. */
  ore: number | null;
  /** The upper end, when the venue only says «160–465 kr»: the lower one may be for children. */
  oreTo: number | null;
  soldOut: boolean;
  age: number | null;
  /** Where to read more and buy. */
  url: string;
  source: string;
  checked: string;
}
export interface ConcertCatalog {
  updated: string;
  concerts: CatalogConcert[];
}

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const isDate = (x: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x);
const isTime = (x: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const isWeb = (x: string) => /^https:\/\/\S+$/i.test(x);

const kroner = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.round(x * 100) : null);

function readConcert(raw: unknown): CatalogConcert | null {
  if (!isObject(raw)) return null;
  const [id, title, venue, town, date, url] = [raw.id, raw.title, raw.venue, raw.town, raw.date, raw.url].map(text);
  if (!/^[a-z0-9-]{1,80}$/.test(id) || !title || !venue || !town || !isDate(date) || !isWeb(url)) return null;
  const [ore, oreTo] = [raw.kr, raw.krTo].map(kroner);
  return {
    id,
    title,
    artists: list(raw.artists).map(text).filter(Boolean),
    venue,
    town,
    date,
    start: date,
    end: date,
    month: monthKey(date),
    time: isTime(text(raw.time)) ? text(raw.time) : '',
    more: list(raw.more).map(text).filter(isTime),
    doors: isTime(text(raw.doors)) ? text(raw.doors) : null,
    genre: GENRES.find((g) => g.id === raw.genre)?.id ?? 'other',
    ore,
    oreTo: ore !== null && oreTo !== null && oreTo > ore ? oreTo : null,
    soldOut: raw.soldOut === true,
    age: typeof raw.age === 'number' && raw.age > 0 ? raw.age : null,
    url,
    source: isWeb(text(raw.source)) ? text(raw.source) : url,
    checked: isDate(text(raw.checked)) ? text(raw.checked) : '',
  };
}

/** The file, in the order they happen. Null when it isn't one (an error page, or a version made for a newer app). */
export function readConcerts(raw: unknown): ConcertCatalog | null {
  if (!isObject(raw) || raw.version !== 1 || !isDate(text(raw.updated)) || !Array.isArray(raw.concerts)) return null;
  const seen = new Set<string>();
  const concerts = raw.concerts
    .map(readConcert)
    .filter((c): c is CatalogConcert => !!c && !seen.has(c.id) && !!seen.add(c.id))
    .sort((a, b) => compareISO(a.date, b.date) || (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title, 'nb'));
  return concerts.length ? { updated: text(raw.updated), concerts } : null;
}

/** As for the festivals: the newest one, and never one from a day that hasn't been. */
export const newestConcerts = (bundled: ConcertCatalog, live: ConcertCatalog | null, today: string) =>
  live && compareISO(live.updated, bundled.updated) >= 0 && compareISO(live.updated, addDays(today, 1)) <= 0 ? live : bundled;

export const upcomingConcerts = (concerts: CatalogConcert[], today: string) => concerts.filter((c) => compareISO(c.date, today) >= 0);

/** «20:00», «15:00 og 18:00» */
const times = (c: CatalogConcert) => [c.time, ...c.more].filter(Boolean).join(' og ');

/** «Lør 9. jan · kl. 20:00» */
export const concertWhen = (c: CatalogConcert) => [formatShort(c.date), times(c) && `kl. ${times(c)}`].filter(Boolean).join(' · ');
/** «Lørdag 9. januar kl. 20:00» */
export const concertWhenLong = (c: CatalogConcert) => [formatLong(c.date), times(c) && `kl. ${times(c)}`].filter(Boolean).join(' ');

/** «Kilden, Konsertsalen, Kristiansand» */
export const concertWhere = (c: CatalogConcert) => (c.venue.includes(c.town) ? c.venue : `${c.venue}, ${c.town}`);

/** The same without the hall, for a list: «Kilden, Kristiansand» */
export const concertHouse = (c: CatalogConcert) => {
  const house = c.venue.split(',')[0].trim();
  return house.includes(c.town) ? house : `${house}, ${c.town}`;
};

/** «160–465 kr» */
const priceRange = (c: CatalogConcert) => (c.ore !== null && c.oreTo !== null ? `${formatKr(c.ore).replace(/\s*kr$/, '')}–${formatKr(c.oreTo)}` : null);

/** «Utsolgt», «Gratis», «Fra 450 kr», «160–465 kr». Null when the price isn't known. */
export const concertPrice = (c: CatalogConcert): string | null =>
  c.soldOut ? 'Utsolgt' : c.ore === null ? null : c.ore === 0 && !c.oreTo ? 'Gratis' : (priceRange(c) ?? `Fra ${formatKr(c.ore)}`);

/** Those who play and aren't named in the title already. */
export const alsoPlaying = (c: CatalogConcert) => c.artists.filter((a) => !c.title.toLowerCase().includes(a.toLowerCase()));

export function searchConcerts(concerts: CatalogConcert[], query: string): CatalogConcert[] {
  const typed = wordsIn(query);
  // «konsert» is all of them.
  const rest = typed.filter((w) => !['konsert', 'konserter', 'konserten'].includes(w));
  if (typed.length && !rest.length) return concerts;
  // On the way to «konsert», or something at home: not a search for one of them.
  if (rest.some((w) => w.length >= 3 && w.length < 7 && 'konsert'.startsWith(w))) return [];
  return concerts.filter((c) => finds(rest, c.title, c.venue, c.town, ...c.artists));
}

/** What a plan for a concert starts with. */
export const concertPlan = (c: CatalogConcert) => ({
  title: c.title.slice(0, 80),
  date: c.date,
  time: c.time || null,
  place: concertWhere(c).slice(0, 80),
  details: `${c.soldOut ? 'Var utsolgt da vi sjekket. ' : ''}${c.ore === 0 && !c.oreTo ? 'Les mer' : `Billetter${priceRange(c) ? ` (${priceRange(c)})` : ''}`}: ${c.url}`,
  /** Everyone buys their own. With a range nobody knows what it comes to: it is in the text instead. */
  price: c.ore && !c.oreTo ? { mode: 'per_person' as const, amountOre: c.ore, paidTo: 'venue' as const } : null,
});
export type ConcertPlan = ReturnType<typeof concertPlan>;
