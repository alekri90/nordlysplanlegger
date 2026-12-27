import { finds, wordsIn } from './festivalCatalog.ts';
import { townsIn } from './happenings.ts';
import { count, inSeasonNow, isDate, isObject, isWeb, list, lower, monthsOpen, placeTitle, text } from './placeCatalog.ts';

/**
 * Where to eat, from Mandal to Arendal: public/data/restaurants-v1.json, read from samlegjengen.no with a copy in the app.
 * As with the places: no key changes meaning, and what this doesn't understand is left out. No menus and no opening hours, only
 * what it takes to choose one; the rest is on the restaurant's own page. Runs in the Node tests, so nothing from React Native here.
 */

interface Choice {
  id: string;
  label: string;
  /** Other words people search for. */
  also?: string;
}

export const KINDS = [
  { id: 'restaurant', label: 'Restaurant', also: 'spisested' },
  { id: 'cafe', label: 'Kafé og bakeri', also: 'cafe kaffe konditori' },
  { id: 'bar', label: 'Pub og vinbar', also: 'bar gastropub' },
  { id: 'casual', label: 'Enkelt og raskt', also: 'gatekjøkken' },
] as const satisfies readonly Choice[];

/** What it is known for. */
export const KITCHENS = [
  { id: 'nordic', label: 'Norsk og nordisk', also: 'norsk nordisk husmannskost' },
  { id: 'seafood', label: 'Sjømat', also: 'fisk skalldyr reker fiskerestaurant' },
  { id: 'grill', label: 'Biff og grill', also: 'steak steakhouse kjøtt bbq' },
  { id: 'pizza', label: 'Pizza', also: 'pizzeria' },
  { id: 'italian', label: 'Italiensk', also: 'italia pasta' },
  { id: 'burger', label: 'Burger', also: 'hamburger burgere' },
  { id: 'tapas', label: 'Tapas og småretter', also: 'spansk pinchos' },
  { id: 'sushi', label: 'Sushi', also: 'japansk maki' },
  { id: 'asian', label: 'Asiatisk', also: 'thai thailandsk vietnamesisk kinesisk japansk wok ramen nudler' },
  { id: 'indian', label: 'Indisk', also: 'india curry tandoori' },
  { id: 'middle_east', label: 'Midtøsten og kebab', also: 'kebab falafel meze syrisk tyrkisk libanesisk' },
  { id: 'mexican', label: 'Meksikansk', also: 'taco tacos burrito texmex' },
  { id: 'european', label: 'Europeisk', also: 'fransk gresk georgisk spansk' },
  { id: 'cafe', label: 'Kafémat', also: 'smørbrød salat suppe sandwich vafler' },
  { id: 'bakery', label: 'Bakst og kaker', also: 'bakeri boller kake is' },
  { id: 'mixed', label: 'Litt av alt', also: 'familierestaurant' },
] as const satisfies readonly Choice[];

export const MEALS = [
  { id: 'breakfast', label: 'Frokost' },
  { id: 'brunch', label: 'Brunsj', also: 'brunch' },
  { id: 'lunch', label: 'Lunsj' },
  { id: 'dinner', label: 'Middag' },
] as const satisfies readonly Choice[];

export const FEATURES = [
  { id: 'outdoor', label: 'Uteservering', also: 'ute takterrasse bakgård' },
  { id: 'sea', label: 'Ved vannet', also: 'sjøen brygge elva' },
  { id: 'view', label: 'Utsikt' },
  { id: 'room', label: 'Eget rom til selskap', also: 'selskapslokale chambre bursdag julebord' },
  { id: 'kids', label: 'Barnemeny', also: 'barn familie' },
  { id: 'veg', label: 'Godt med vegetar', also: 'vegetar vegan vegetarisk vegansk' },
  { id: 'games', label: 'Spill og moro', also: 'shuffleboard dart quiz' },
  { id: 'music', label: 'Konserter og musikk', also: 'livemusikk' },
  { id: 'sunday', label: 'Åpent søndag' },
  { id: 'takeaway', label: 'Ta med', also: 'takeaway' },
] as const satisfies readonly Choice[];

/** By what an ordinary main course costs: under 200 kr, 200–329 kr, and more. */
export const LEVELS = [
  { id: 1, label: 'Rimelig', says: 'Hovedretter stort sett under 200 kr' },
  { id: 2, label: 'Middels', says: 'Hovedretter stort sett 200–330 kr' },
  { id: 3, label: 'Dyrere', says: 'Hovedretter stort sett over 330 kr, eller fast meny' },
] as const;

export type KindId = (typeof KINDS)[number]['id'];
export type KitchenId = (typeof KITCHENS)[number]['id'];
export type MealId = (typeof MEALS)[number]['id'];
export type FeatureId = (typeof FEATURES)[number]['id'];
export type Level = (typeof LEVELS)[number]['id'];

/** The one with that id, or undefined: what stands in an address or a file isn't always one of ours. */
const pick = <T extends { id: string | number }>(all: readonly T[], id: unknown) => all.find((x) => x.id === id);
const picks = <T extends { id: string }>(all: readonly T[], ids: unknown): T['id'][] => [...new Set(list(ids).map((id) => pick(all, id)?.id).filter((id) => id !== undefined))];
export const kitchen = (id: unknown) => pick(KITCHENS, id);
export const readKitchens = (ids: string | undefined): KitchenId[] => picks(KITCHENS, ids?.split(','));
export const readMeal = (id: string | undefined): MealId | null => pick(MEALS, id)?.id ?? null;
export const readKind = (id: string | undefined): KindId | null => pick(KINDS, id)?.id ?? null;

/**
 * Somebody else than the restaurant who has written about it. `guide`: chosen for a guide, or given a prize. `review`: tried by a
 * newspaper, with the number of eyes on the die when it is known. `tip`: named by somebody who knows the town.
 */
export interface Mention {
  kind: 'guide' | 'review' | 'tip';
  /** «Michelin-guiden», «Fædrelandsvennen» */
  by: string;
  /** «Én stjerne». Empty for a review. */
  what: string;
  dice: number | null;
  year: number;
  url: string;
}

export interface Restaurant {
  id: string;
  name: string;
  town: string;
  /** The part of Kristiansand: «Kvadraturen». Empty elsewhere. */
  area: string;
  address: string;
  kind: KindId;
  kitchens: KitchenId[];
  meals: MealId[];
  features: FeatureId[];
  level: Level | null;
  /** The largest party they say they take. */
  max: number | null;
  age: number | null;
  months: [number, number] | null;
  askSeason: boolean;
  note: string;
  mentions: Mention[];
  url: string;
  /** Where a table is booked, when it has a page of its own. */
  book: string | null;
  source: string;
  checked: string;
}
export interface RestaurantCatalog {
  updated: string;
  restaurants: Restaurant[];
}

function readMention(raw: unknown): Mention | null {
  if (!isObject(raw)) return null;
  const [by, what, url] = [raw.by, raw.what, raw.url].map(text);
  const kind = (['guide', 'review', 'tip'] as const).find((k) => k === raw.kind);
  const dice = Number.isInteger(raw.dice) && (raw.dice as number) >= 1 && (raw.dice as number) <= 6 ? (raw.dice as number) : null;
  if (!kind || !by || !isWeb(url) || !Number.isInteger(raw.year) || (kind === 'guide' && !what)) return null;
  return { kind, by, what, dice: kind === 'review' ? dice : null, year: raw.year as number, url };
}

function readRestaurant(raw: unknown): Restaurant | null {
  if (!isObject(raw)) return null;
  const [id, name, town, url] = [raw.id, raw.name, raw.town, raw.url].map(text);
  const kind = pick(KINDS, raw.kind)?.id;
  const kitchens = picks(KITCHENS, raw.kitchens);
  if (!/^[a-z0-9-]{1,80}$/.test(id) || !name || !town || !isWeb(url) || !kind || !kitchens.length) return null;
  const months = monthsOpen(raw.months);
  return {
    id,
    name,
    town,
    area: text(raw.area),
    address: text(raw.address),
    kind,
    kitchens,
    meals: MEALS.map((m) => m.id).filter((m) => list(raw.meals).includes(m)),
    features: FEATURES.map((f) => f.id).filter((f) => list(raw.features).includes(f)),
    level: pick(LEVELS, raw.level)?.id ?? null,
    max: count(raw.max),
    age: count(raw.age),
    months,
    askSeason: raw.season === 'ask' && !months,
    note: text(raw.note),
    mentions: list(raw.mentions).map(readMention).filter((m) => m !== null),
    url,
    book: isWeb(text(raw.book)) ? text(raw.book) : null,
    source: isWeb(text(raw.source)) ? text(raw.source) : url,
    checked: isDate(text(raw.checked)) ? text(raw.checked) : '',
  };
}

/** The file, by name. Null when it isn't one (an error page, or a version made for a newer app). */
export function readRestaurants(raw: unknown): RestaurantCatalog | null {
  if (!isObject(raw) || raw.version !== 1 || !isDate(text(raw.updated)) || !Array.isArray(raw.restaurants)) return null;
  const seen = new Set<string>();
  const restaurants = raw.restaurants
    .map(readRestaurant)
    .filter((r): r is Restaurant => !!r && !seen.has(r.id) && !!seen.add(r.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  return restaurants.length ? { updated: text(raw.updated), restaurants } : null;
}

// --- Recommended ---------------------------------------------------------------

/** A guide comes every year. A review and a tip are about a place as it was then. */
const LASTS = { guide: 1, review: 3, tip: 3 } as const;
/** What has been written about it that still counts, the weightiest first. */
export function mentionsNow(r: Pick<Restaurant, 'mentions'>, today: string): Mention[] {
  const year = Number(today.slice(0, 4));
  const weight = (m: Mention) => (m.kind === 'guide' ? 0 : m.kind === 'review' ? 1 : 2);
  return r.mentions.filter((m) => m.year >= year - LASTS[m.kind]).sort((a, b) => weight(a) - weight(b) || (b.dice ?? 0) - (a.dice ?? 0) || b.year - a.year);
}
/** Being tried by a newspaper is no praise: that takes a five or a six. */
const isPraise = (m: Mention) => m.kind !== 'review' || (m.dice ?? 0) >= 5;
export const praise = (r: Pick<Restaurant, 'mentions'>, today: string): Mention[] => mentionsNow(r, today).filter(isPraise);
/** «Én stjerne i Michelin-guiden 2026», «Terningkast 5 i Fædrelandsvennen 2026», «Tips fra Kvadraturen» */
export function mentionText(m: Mention): string {
  if (m.kind === 'guide') return `${m.what} i ${m.by} ${m.year}`;
  if (m.kind === 'review') return m.dice ? `Terningkast ${m.dice} i ${m.by} ${m.year}` : `Anmeldt i ${m.by} ${m.year}`;
  return `Tips fra ${m.by}${m.what ? `: ${lower(m.what)}` : ''}`;
}
/** The same, for a list: «Én stjerne, Michelin-guiden», «Terningkast 5», «Lokalt tips» */
export const mentionShort = (m: Mention) => (m.kind === 'guide' ? `${m.what}, ${m.by}` : m.kind === 'review' ? (m.dice ? `Terningkast ${m.dice}` : 'Anmeldt') : 'Lokalt tips');
/** Two or more who say the same count for more than one. */
const rank = (r: Restaurant, today: string) => {
  const said = praise(r, today);
  return said.length ? (said[0].kind === 'guide' ? 100 : said[0].kind === 'review' ? 50 : 10) + said.length : 0;
};

// --- What it says --------------------------------------------------------------

/** «Italiensk og pizza», «Norsk og nordisk, sjømat» */
export function kitchensText(r: Pick<Restaurant, 'kitchens'>, max = 3): string {
  const said = r.kitchens.slice(0, max).map((k, i) => (i ? lower(kitchen(k)!.label) : kitchen(k)!.label));
  return said.length > 1 ? `${said.slice(0, -1).join(', ')}${said.some((s) => s.includes(' og ')) ? ', ' : ' og '}${said.at(-1)}` : (said[0] ?? '');
}
export const kindLabel = (r: Pick<Restaurant, 'kind'>) => pick(KINDS, r.kind)!.label;
export const levelOf = (r: Pick<Restaurant, 'level'>) => (r.level ? pick(LEVELS, r.level)! : null);
/** «Lunsj og middag» */
export function mealsText(r: Pick<Restaurant, 'meals'>): string {
  const said = r.meals.map((m, i) => (i ? lower(pick(MEALS, m)!.label) : pick(MEALS, m)!.label));
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} og ${said.at(-1)}` : (said[0] ?? '');
}
export const featureLabels = (r: Pick<Restaurant, 'features'>) => r.features.map((f) => pick(FEATURES, f)!.label);
/** «Kvadraturen, Kristiansand» */
export const partOfTown = (r: Pick<Restaurant, 'area' | 'town'>) => (r.area ? `${r.area}, ${r.town}` : r.town);

// --- Finding one ---------------------------------------------------------------

export interface Wishes {
  /** Towns, and parts of Kristiansand. */
  where: string[];
  kitchens: KitchenId[];
  kinds: KindId[];
  meals: MealId[];
  features: FeatureId[];
  levels: Level[];
  /** Only those somebody recommends. */
  praised: boolean;
}
export const NO_WISHES: Wishes = { where: [], kitchens: [], kinds: [], meals: [], features: [], levels: [], praised: false };
/** How many choices are made in the sheet: where, the kitchen and the recommended have buttons of their own. */
export const wishCount = (w: Wishes) => w.kinds.length + w.meals.length + w.features.length + w.levels.length;

/**
 * One of the kitchens, one of the kinds, one of the price levels and one of the meals, but everything they want it to have:
 * «sushi or pizza, by the water, with a room of our own».
 */
export function fits(r: Restaurant, w: Wishes, today: string): boolean {
  const any = <T,>(wanted: T[], has: (x: T) => boolean) => !wanted.length || wanted.some(has);
  return (
    any(w.where, (x) => x === r.town || x === r.area) &&
    any(w.kitchens, (x) => r.kitchens.includes(x)) &&
    any(w.kinds, (x) => x === r.kind) &&
    any(w.levels, (x) => x === r.level) &&
    any(w.meals, (x) => r.meals.includes(x)) &&
    w.features.every((x) => r.features.includes(x)) &&
    (!w.praised || praise(r, today).length > 0)
  );
}

/** Towns or parts of one: Kristiansand and Kvadraturen together would only be Kristiansand, so the last one chosen decides. */
export function chooseWhere(before: string[], next: string[], areas: { area: string; town: string }[]): string[] {
  const added = next.find((x) => !before.includes(x));
  if (!added) return next;
  const town = areas.find((a) => a.area === added)?.town;
  return next.filter((x) => (town ? x !== town : !areas.some((a) => a.area === x && a.town === added)));
}

/** What a word stands for: «thai» is the Asian kitchen, «brunch» the meal. */
interface Meaning {
  kitchens: KitchenId[];
  kinds: KindId[];
  meals: MealId[];
  features: FeatureId[];
}
const meant = <T extends Choice>(all: readonly T[], word: string): T['id'][] => all.filter((c) => wordsIn(`${c.label} ${c.also ?? ''}`).includes(word)).map((c) => c.id);
const meaning = (word: string): Meaning => ({ kitchens: meant(KITCHENS, word), kinds: meant(KINDS, word), meals: meant(MEALS, word), features: meant(FEATURES, word) });
/** All of them, whatever they are. «Og» and «i» are only on the way to the next word. */
const ANY_WORD = ['restaurant', 'restauranter', 'spisested', 'spisesteder', 'spise', 'mat', 'og', 'i', 'på', 'med'];

/** The kitchens somebody typed the name of. */
export const kitchensAsked = (query: string): KitchenId[] => [...new Set(wordsIn(query).flatMap((w) => meaning(w).kitchens))];

/** Every word typed says something about it: its name, where it is, or what it has. */
export function searchRestaurants(all: Restaurant[], query: string): Restaurant[] {
  const typed = wordsIn(query);
  const words = typed.filter((w) => !ANY_WORD.includes(w)).map((word) => ({ word, says: meaning(word) }));
  if (typed.length && !words.length) return all;
  const has = (r: Restaurant, m: Meaning) => m.kitchens.some((k) => r.kitchens.includes(k)) || m.kinds.includes(r.kind) || m.meals.some((x) => r.meals.includes(x)) || m.features.some((f) => r.features.includes(f));
  return all.filter((r) => words.length > 0 && words.every(({ word, says }) => has(r, says) || finds([word], r.name, r.town, r.area, r.address)));
}

/**
 * Those that are open at this time of the year, then what they are known for before what they also have, then the recommended,
 * then where you sit down for a meal before the quick ones.
 */
export function inOrder(all: Restaurant[], w: Pick<Wishes, 'kitchens' | 'meals'>, today: string): Restaurant[] {
  const kinds: KindId[] = w.meals.length && !w.meals.includes('dinner') ? ['cafe', 'restaurant', 'bar', 'casual'] : ['restaurant', 'bar', 'casual', 'cafe'];
  const main = (r: Restaurant) => Number(w.kitchens.includes(r.kitchens[0]));
  const open = (r: Restaurant) => Number(inSeasonNow(r, today));
  return [...all].sort((a, b) => open(b) - open(a) || main(b) - main(a) || rank(b, today) - rank(a, today) || kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.name.localeCompare(b.name, 'nb'));
}

/** The towns with the most first, and the parts of Kristiansand by themselves. */
export function whereIn(all: Restaurant[]): { towns: { town: string; count: number }[]; areas: { area: string; town: string; count: number }[] } {
  const parts = townsIn(all.filter((r) => r.area).map((r) => ({ town: r.area })));
  return { towns: townsIn(all), areas: parts.map((x) => ({ area: x.town, town: all.find((r) => r.area === x.town)!.town, count: x.count })) };
}

/** The kitchens there are, those with the most places first, and «Litt av alt» after all that say what they are. */
export const kitchensIn = (all: Restaurant[]): { id: KitchenId; count: number }[] =>
  KITCHENS.map(({ id }) => ({ id, count: all.filter((r) => r.kitchens.includes(id)).length })).filter((x) => x.count > 0).sort((a, b) => Number(a.id === 'mixed') - Number(b.id === 'mixed') || b.count - a.count);

/** Others of the same kind, near by: the same kitchen in the same town, the same part of it first. */
export function similar(all: Restaurant[], r: Restaurant, today: string, max = 3): Restaurant[] {
  const others = all.filter((x) => x.id !== r.id && x.town === r.town && inSeasonNow(x, today) && x.kitchens.some((k) => r.kitchens.includes(k)));
  const near = (x: Restaurant) => Number(x.kitchens[0] === r.kitchens[0]) * 2 + Number(x.area === r.area) + Number(x.kind === r.kind);
  return inOrder(others, NO_WISHES, today).sort((a, b) => near(b) - near(a)).slice(0, max);
}

/** The activities in catalog.ts that happen at a restaurant, and what to look for then. */
export const IDEA_WISHES: Record<string, Partial<Wishes>> = {
  Restaurantbesøk: { meals: ['dinner'] },
  'Felles lunsj': { meals: ['lunch'] },
  Brunsj: { meals: ['brunch'] },
  Morgenkaffe: { kinds: ['cafe'] },
  Bollejakt: { kitchens: ['bakery'] },
};
/** The same wishes in the address of the page, so that «Se alle» opens on what was shown. */
export function ideaParams(title: string): Record<string, string> {
  const w = IDEA_WISHES[title];
  return { ...(w?.kitchens && { kjokken: w.kitchens.join(',') }), ...(w?.meals && { maltid: w.meals[0] }), ...(w?.kinds && { slag: w.kinds[0] }) };
}
export function restaurantsForIdea(all: Restaurant[], title: string, today: string): Restaurant[] {
  const wishes = IDEA_WISHES[title];
  if (!wishes) return [];
  const w = { ...NO_WISHES, ...wishes };
  return inOrder(all.filter((r) => fits(r, w, today)), w, today);
}

// --- A plan --------------------------------------------------------------------

/** So many a gang can choose between: more is no help. */
export const MAX_VOTE = 6;
const planTitle = (r: Pick<Restaurant, 'kind' | 'meals'>) => (r.kind === 'cafe' && !r.meals.includes('dinner') ? 'Kafébesøk' : 'Restaurantbesøk');

/** A plan for one of them, or for a gang that votes over two or more. Each with its link, so that everybody can have a look. */
export function restaurantPlan(chosen: Restaurant[]): { title: string; places: string[]; details: string } {
  const some = chosen.slice(0, MAX_VOTE);
  const titles = new Set(some.map(planTitle));
  const places = some.map((r) => placeTitle(r).slice(0, 80));
  const details = some.length === 1 ? `${some[0].book ? 'Husk å bestille bord. ' : ''}Meny og åpningstider: ${some[0].url}` : `Se på dem før dere stemmer:\n${some.map((r) => `${r.name}: ${r.url}`).join('\n')}`;
  return { title: titles.size === 1 ? [...titles][0] : 'Restaurantbesøk', places, details };
}
export type RestaurantPlan = ReturnType<typeof restaurantPlan>;

