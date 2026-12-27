import type { ActivityTypeId } from './activities.ts';
import { addDays, compareISO, MONTHS } from './dates.ts';
import { finds, wordsIn } from './festivalCatalog.ts';
import { townsIn } from './happenings.ts';
import { formatKr } from './price.ts';

/**
 * The places in Oppdag: where to drive a kart, climb, bowl or swim in Agder. public/data/places-v1.json, read from
 * samlegjengen.no with a copy in the app. As with the festivals and the concerts, installed apps read new versions of the
 * file: no key changes meaning, and what this doesn't understand is left out. Runs in the Node tests, so nothing from React
 * Native here.
 *
 * catalog.ts has the activities, and no names or prices. The two meet in ACTIVITIES below.
 */

export type PlaceGroupId = 'speed' | 'games' | 'active' | 'water' | 'nature' | 'culture';
export const PLACE_GROUPS: { id: PlaceGroupId; label: string }[] = [
  { id: 'speed', label: 'Fart og spenning' },
  { id: 'games', label: 'Spill og moro' },
  { id: 'water', label: 'Bad og båt' },
  { id: 'active', label: 'Ball og trening' },
  { id: 'nature', label: 'Dyr og uteliv' },
  { id: 'culture', label: 'Kino og kultur' },
];

interface Activity {
  id: string;
  label: string;
  group: PlaceGroupId;
  /** What a plan for it is called: a name from catalog.ts when there is one, so that the picture and the words are the same. */
  plan: string;
  /** Opens the activity's own steps, where they fit a place you pay to use. */
  kit?: ActivityTypeId;
  /** The activities in catalog.ts that can be done here. */
  ideas?: string[];
  /** Other words people search for. */
  also?: string;
}

/** The ids are the ones in the file. New ones go in here first: an app that doesn't know an activity leaves it out. */
export const ACTIVITIES = [
  { id: 'gokart', label: 'Gokart', group: 'speed', plan: 'Gokart', ideas: ['Gokart'], also: 'go-kart karting motorsport' },
  { id: 'paintball', label: 'Paintball', group: 'speed', plan: 'Paintball', ideas: ['Paintball'], also: 'airsoft' },
  { id: 'lasertag', label: 'Lasertag', group: 'speed', plan: 'Lasertag', ideas: ['Paintball'], also: 'laser tag' },
  { id: 'climbing_park', label: 'Klatrepark', group: 'speed', plan: 'Klatrepark', ideas: ['Klatrepark'], also: 'høyt og lavt klatring' },
  { id: 'zipline', label: 'Zipline', group: 'speed', plan: 'Zipline', ideas: ['Klatrepark'], also: 'taubane' },
  { id: 'rafting', label: 'Rafting', group: 'speed', plan: 'Rafting', also: 'elv elvesport juving' },
  { id: 'atv', label: 'ATV og snøscooter', group: 'speed', plan: 'ATV-tur', also: 'firhjuling safari' },
  { id: 'archery', label: 'Bueskyting', group: 'speed', plan: 'Bueskyting', also: 'pil og bue' },
  { id: 'amusement', label: 'Fornøyelsespark', group: 'speed', plan: 'Fornøyelsespark', also: 'tivoli karuseller' },
  { id: 'trampoline', label: 'Trampolinepark', group: 'speed', plan: 'Trampolinepark', ideas: ['Trampolinepark'], also: 'hoppe hopping' },

  { id: 'bowling', label: 'Bowling', group: 'games', plan: 'Bowling', ideas: ['Bowling'] },
  { id: 'shuffleboard', label: 'Shuffleboard', group: 'games', plan: 'Shuffleboard', ideas: ['Shuffleboard'] },
  { id: 'minigolf', label: 'Minigolf', group: 'games', plan: 'Minigolf', ideas: ['Minigolf'], also: 'eventyrgolf' },
  { id: 'escape_room', label: 'Escape room', group: 'games', plan: 'Escape room', ideas: ['Escape room'], also: 'rømningsrom' },
  { id: 'billiards', label: 'Biljard', group: 'games', plan: 'Biljard', ideas: ['Biljard'], also: 'pool snooker' },
  { id: 'darts', label: 'Dart', group: 'games', plan: 'Dartkveld', ideas: ['Dartkveld'] },
  { id: 'vr', label: 'VR og simulator', group: 'games', plan: 'VR-spill', ideas: ['Gamingkveld'], also: 'gaming arkade racing' },
  { id: 'karaoke', label: 'Karaoke', group: 'games', plan: 'Karaokekveld', ideas: ['Karaokekveld'], also: 'synge' },
  { id: 'curling', label: 'Curling', group: 'games', plan: 'Curling', ideas: ['Curling'] },
  { id: 'playland', label: 'Lekeland', group: 'games', plan: 'Lekeland', also: 'innendørs lekepark barn' },

  { id: 'swimming', label: 'Svømmehall', group: 'water', plan: 'Svømmehall', ideas: ['Svømmehall'], also: 'svømming basseng bading bade' },
  { id: 'waterpark', label: 'Badeland', group: 'water', plan: 'Badeland', ideas: ['Svømmehall'], also: 'vannsklie bading bade basseng' },
  // Not the sauna steps: they are for one of your own, free for the guests.
  { id: 'sauna', label: 'Badstue', group: 'water', plan: 'Badstu', ideas: ['Badstu og kaldkulp', 'Aufguss', 'Isbading'], also: 'badstu sauna badstuflåte' },
  { id: 'spa', label: 'Spa', group: 'water', plan: 'Spa og velvære', ideas: ['Spa og velvære'], also: 'velvære massasje' },
  { id: 'paddling', label: 'Kajakk, kano og SUP', group: 'water', plan: 'Padletur', ideas: ['Padletur'], also: 'padling padle padletur' },
  { id: 'boat', label: 'Båttur og båtutleie', group: 'water', plan: 'Båttur', ideas: ['Båttur'], also: 'rib leie båt' },
  { id: 'fishing', label: 'Fisketur', group: 'water', plan: 'Fisketur', ideas: ['Fisketur'], also: 'fiske havfiske laks' },
  { id: 'watersport', label: 'Surfing og vannsport', group: 'water', plan: 'Vannsport', also: 'surf wakeboard vannski dykking kite jetski' },

  { id: 'climbing', label: 'Klatring og buldring', group: 'active', plan: 'Klatring', ideas: ['Buldring'], also: 'klatrehall klatrevegg buldre' },
  { id: 'padel', label: 'Padel', group: 'active', plan: 'Padel', kit: 'racket', ideas: ['Padel'] },
  { id: 'tennis', label: 'Tennis', group: 'active', plan: 'Tennis', kit: 'racket', ideas: ['Padel'] },
  { id: 'badminton_squash', label: 'Badminton og squash', group: 'active', plan: 'Badminton', ideas: ['Badminton'], also: 'pickleball bordtennis' },
  { id: 'disc_golf', label: 'Frisbeegolf', group: 'active', plan: 'Frisbeegolf', ideas: ['Frisbeegolf'], also: 'diskgolf discgolf' },
  { id: 'golf', label: 'Golf', group: 'active', plan: 'Golftur', ideas: ['Golftur'], also: 'golfbane golfsimulator' },
  { id: 'skating', label: 'Skøyter', group: 'active', plan: 'Skøyter', ideas: ['Skøyter'], also: 'ishall isbane skøytebane' },
  { id: 'roller', label: 'Skate og rulleskøyter', group: 'active', plan: 'Rulleskøyter', ideas: ['Rulleskøyter'], also: 'skatepark skateboard' },

  { id: 'ski', label: 'Ski og alpint', group: 'nature', plan: 'Skidag', ideas: ['Skihelg', 'Skitur'], also: 'slalåm snowboard skisenter alpinsenter langrenn' },
  { id: 'dogsled', label: 'Hundekjøring', group: 'nature', plan: 'Hundekjøring', also: 'hundespann slede' },
  { id: 'animals', label: 'Dyr og gård', group: 'nature', plan: 'Dyrepark', ideas: ['Dyrepark'], also: 'dyrepark dyrehage besøksgård elgpark' },
  { id: 'riding', label: 'Ridning', group: 'nature', plan: 'Ridetur', also: 'hest hester ridetur ridesenter' },
  { id: 'bike', label: 'Sykkel', group: 'nature', plan: 'Sykkeltur', ideas: ['Sykkeltur'], also: 'sykkelpark stisykling pumptrack sykkelutleie terrengsykkel' },

  { id: 'cinema', label: 'Kino', group: 'culture', plan: 'Kinotur', kit: 'cinema', ideas: ['Kinotur'], also: 'film' },
  { id: 'museum', label: 'Museum', group: 'culture', plan: 'Museumsdag', ideas: ['Museumsdag'], also: 'galleri kunst utstilling fyr' },
  { id: 'science', label: 'Vitensenter', group: 'culture', plan: 'Vitensenter', ideas: ['Museumsdag'], also: 'vitenskap' },
  { id: 'workshop', label: 'Kurs og verksted', group: 'culture', plan: 'Kurs', ideas: ['Keramikkurs', 'Dansekurs'], also: 'keramikk male matkurs' },

  { id: 'other', label: 'Annet', group: 'games', plan: 'Utflukt' },
] as const satisfies readonly Activity[];

export type PlaceActivityId = (typeof ACTIVITIES)[number]['id'];
export type PlaceActivity = Activity & { id: PlaceActivityId };
const BY_ID = new Map<string, PlaceActivity>(ACTIVITIES.map((a) => [a.id, a]));
/** One of ours, or undefined: what stands in an address isn't always. */
export const placeActivity = (id: string | undefined | null): PlaceActivity | undefined => (id ? BY_ID.get(id) : undefined);

/** What the price pays for: one person, a lane or a court for an hour, a whole day, or everybody together. */
export type PricePer = 'person' | 'hour' | 'day' | 'group';
/** Just turn up, book first, or only for a group that has booked. */
export type Booking = 'drop_in' | 'book' | 'group';

export interface CatalogPlace {
  id: string;
  name: string;
  town: string;
  /** «Skibåsen 42», or empty. */
  address: string;
  /** What it is known for first. */
  activities: PlaceActivityId[];
  /** The first and the last month it is open: [5, 9]. Null: all year, unless `askSeason`. */
  months: [number, number] | null;
  /** Not something for the whole year, and its page doesn't say when it is open. */
  askSeason: boolean;
  /** The cheapest ordinary price for an adult. 0: free. Null: not known. */
  ore: number | null;
  per: PricePer;
  /** What the price is for, when «per person» doesn't say it: «En omgang på ti minutter». */
  priceNote: string;
  age: number | null;
  booking: Booking | null;
  min: number | null;
  max: number | null;
  note: string;
  /** Where to read more, see when it is open and book. */
  url: string;
  source: string;
  checked: string;
}
export interface PlaceCatalog {
  updated: string;
  places: CatalogPlace[];
}

// What comes out of a file from the net is whatever it is. The restaurants (restaurantCatalog.ts) are read with these as well.
export const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
export const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
export const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
export const isDate = (x: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x);
export const isWeb = (x: string) => /^https:\/\/\S+$/i.test(x);
const isMonth = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= 12;
export const count = (x: unknown) => (Number.isInteger(x) && (x as number) > 0 ? (x as number) : null);

/** The first and the last month it is open: [5, 9]. Null when it isn't said. */
export function monthsOpen(x: unknown): [number, number] | null {
  const [from, to] = list(x);
  return isMonth(from) && isMonth(to) ? [from, to] : null;
}

function readPlace(raw: unknown): CatalogPlace | null {
  if (!isObject(raw)) return null;
  const [id, name, town, url] = [raw.id, raw.name, raw.town, raw.url].map(text);
  const activities = [...new Set(list(raw.activities).map((a) => placeActivity(text(a))?.id).filter((a) => a !== undefined))];
  if (!/^[a-z0-9-]{1,80}$/.test(id) || !name || !town || !isWeb(url) || !activities.length) return null;
  const months = monthsOpen(raw.months);
  return {
    id,
    name,
    town,
    address: text(raw.address),
    activities,
    months,
    askSeason: raw.season === 'ask' && !months,
    ore: typeof raw.kr === 'number' && Number.isFinite(raw.kr) && raw.kr >= 0 ? Math.round(raw.kr * 100) : null,
    per: (['hour', 'day', 'group'] as const).find((p) => p === raw.per) ?? 'person',
    priceNote: text(raw.priceNote),
    age: count(raw.age),
    booking: (['drop_in', 'book', 'group'] as const).find((b) => b === raw.booking) ?? null,
    min: count(raw.min),
    max: count(raw.max),
    note: text(raw.note),
    url,
    source: isWeb(text(raw.source)) ? text(raw.source) : url,
    checked: isDate(text(raw.checked)) ? text(raw.checked) : '',
  };
}

/** The file, by name. Null when it isn't one (an error page, or a version made for a newer app). */
export function readPlaces(raw: unknown): PlaceCatalog | null {
  if (!isObject(raw) || raw.version !== 1 || !isDate(text(raw.updated)) || !Array.isArray(raw.places)) return null;
  const seen = new Set<string>();
  const places = raw.places
    .map(readPlace)
    .filter((p): p is CatalogPlace => !!p && !seen.has(p.id) && !!seen.add(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  return places.length ? { updated: text(raw.updated), places } : null;
}

/** As for the festivals: the newest one, and never one from a day that hasn't been. */
export const newestPlaces = <T extends { updated: string }>(bundled: T, live: T | null, today: string): T =>
  live && compareISO(live.updated, bundled.updated) >= 0 && compareISO(live.updated, addDays(today, 1)) <= 0 ? live : bundled;

// --- The time of year ----------------------------------------------------------

type Season = Pick<CatalogPlace, 'months' | 'askSeason'>;
/** Known to be open at this time of the year. The hours are on the place's own page. */
export function inSeasonNow(p: Season, today: string): boolean {
  if (!p.months) return !p.askSeason;
  const [from, to] = p.months;
  const m = Number(today.slice(5, 7));
  return from <= to ? m >= from && m <= to : m >= from || m <= to;
}
const month = (m: number) => MONTHS[m - 1].toLowerCase();
/** «Mai–september», «Juli». Null when it is open all year, or nobody knows. */
export function seasonLabel(p: Season): string | null {
  if (!p.months) return null;
  const [from, to] = p.months;
  const said = from === to ? month(from) : `${month(from)}–${month(to)}`;
  return said.charAt(0).toUpperCase() + said.slice(1);
}
/** «Åpner i mai», when it is closed for the season. */
export const opensAgain = (p: Season, today: string) => (p.months && !inSeasonNow(p, today) ? `Åpner i ${month(p.months[0])}` : null);
/** What a list says about the time of year: «Åpner i mai», or that they have to look. */
export const seasonNotice = (p: Season, today: string) => opensAgain(p, today) ?? (p.askSeason ? 'Sjekk sesongen' : null);

// --- What it says --------------------------------------------------------------

/** «Bowling, shuffleboard og minigolf» */
export function activitiesText(p: Pick<CatalogPlace, 'activities'>, max = 3): string {
  const said = p.activities.filter((a) => a !== 'other' || p.activities.length === 1).map((a, i) => (i ? lower(BY_ID.get(a)!.label) : BY_ID.get(a)!.label));
  if (said.length > max) return `${said.slice(0, max - 1).join(', ')} og ${said.length - max + 1} ting til`;
  // «Kajakk, kano og SUP» has an «og» of its own: only commas then.
  const and = said.some((s) => s.includes(' og ')) ? ', ' : ' og ';
  return said.length > 1 ? `${said.slice(0, -1).join(', ')}${and}${said.at(-1)}` : (said[0] ?? '');
}
/** «Biljard» → «biljard», but not «VR» or «ATV». */
export const lower = (s: string) => (/^[A-ZÆØÅ]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

const PER: Record<PricePer, string> = { person: '', hour: ' timen', day: ' dagen', group: ' for gruppen' };
/** «Gratis», «Fra 150 kr», «Fra 400 kr timen». Null when the price isn't known. */
export const placePrice = (p: Pick<CatalogPlace, 'ore' | 'per'>): string | null => (p.ore === null ? null : p.ore === 0 ? 'Gratis' : `Fra ${formatKr(p.ore)}${PER[p.per]}`);

export const BOOKING_TEXT: Record<Booking, string> = { drop_in: 'Bare å møte opp', book: 'Må bestilles på forhånd', group: 'Bare for grupper som har bestilt' };
/** «Minst 6», «Høyst 8», «2–6 stykker» */
export const sizeText = (p: Pick<CatalogPlace, 'min' | 'max'>): string | null =>
  p.min && p.max ? (p.min === p.max ? `${p.min} stykker` : `${p.min}–${p.max} stykker`) : p.min && p.min > 1 ? `Minst ${p.min} stykker` : p.max ? `Høyst ${p.max} stykker` : null;

/** «Skibåsen 42, Kristiansand» */
export const placeWhere = (p: Pick<CatalogPlace, 'address' | 'town'>) => (!p.address ? p.town : p.address.includes(p.town) ? p.address : `${p.address}, ${p.town}`);
/** «Bowling1, Kristiansand», and «Mandal kino» as it is. */
export const placeTitle = (p: Pick<CatalogPlace, 'name' | 'town'>) => (wordsIn(p.name).includes(p.town.toLowerCase()) ? p.name : `${p.name}, ${p.town}`);

// --- Finding one ---------------------------------------------------------------

/** Those that are open at this time of the year first, then the towns with the most to do, so that the nearest for most people is on top. */
export function placesInOrder(places: CatalogPlace[], today: string): CatalogPlace[] {
  const towns = new Map(townsIn(places).map((t, i) => [t.town, i]));
  return [...places].sort((a, b) => Number(inSeasonNow(b, today)) - Number(inSeasonNow(a, today)) || towns.get(a.town)! - towns.get(b.town)! || a.name.localeCompare(b.name, 'nb'));
}

export const placesWith = (places: CatalogPlace[], activities: readonly string[]) => places.filter((p) => p.activities.some((a) => activities.includes(a)));

/** Where to do an activity from catalog.ts: «Paintball» is paintball and lasertag, those with the first of them on top. */
export function placesForIdea(places: CatalogPlace[], title: string, today: string): { places: CatalogPlace[]; activities: PlaceActivityId[] } {
  const activities = ACTIVITIES.filter((a: PlaceActivity) => a.ideas?.includes(title)).map((a) => a.id);
  const main = (p: CatalogPlace) => Number(p.activities.includes(activities[0]));
  return { places: placesInOrder(placesWith(places, activities), today).sort((a, b) => main(b) - main(a)), activities };
}

/** What of it can be done here: the first of what they are looking for, or what the place is known for. */
export const activityAt = (p: CatalogPlace, wanted: readonly PlaceActivityId[] = []): PlaceActivityId => wanted.find((a) => p.activities.includes(a)) ?? p.activities[0];

/** The activities there is somewhere to do, in the order above, with how many places each has. */
export const activitiesIn = (places: CatalogPlace[]): { activity: PlaceActivity; count: number }[] =>
  ACTIVITIES.map((a: PlaceActivity) => ({ activity: a, count: places.filter((p) => p.activities.includes(a.id)).length })).filter((x) => x.count > 0);

export function searchPlaces(places: CatalogPlace[], query: string): CatalogPlace[] {
  const typed = wordsIn(query);
  return places.filter((p) => finds(typed, p.name, p.town, p.address, ...p.activities.flatMap((a) => [BY_ID.get(a)!.label, BY_ID.get(a)!.also ?? '', BY_ID.get(a)!.plan])));
}

// --- A plan --------------------------------------------------------------------

/** What a plan for a place starts with: the activity, where, and the link. The price differs by age and time, so it isn't in the sum. */
export const placePlan = (p: CatalogPlace, activity: PlaceActivityId) => {
  const a = BY_ID.get(p.activities.includes(activity) ? activity : p.activities[0])!;
  const price = placePrice(p);
  return {
    title: a.id === 'other' ? p.name.slice(0, 80) : a.plan,
    kit: a.kit ?? null,
    place: placeTitle(p).slice(0, 80),
    details: `${[price && `${price}${p.priceNote ? ` (${lower(p.priceNote).replace(/\.$/, '')})` : ''}.`, p.booking && p.booking !== 'drop_in' ? 'Må bestilles.' : null, 'Åpningstider og mer:'].filter(Boolean).join(' ')} ${p.url}`,
  };
};
export type PlacePlan = ReturnType<typeof placePlan>;
