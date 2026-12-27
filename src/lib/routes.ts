import { finds, wordsIn } from './festivalCatalog.ts';
import { inSeasonNow, placeActivity, type CatalogPlace, type Grade, type PlaceActivityId } from './placeCatalog.ts';

/**
 * The lists in Oppdag you can go through one by one and see how far you have come: the via ferrata routes, the day huts, and
 * the walks to do first. The places are the ones in places-v1.json, so a new route in the file is one more to do. What is
 * done is in done.ts (routeProgress). Pure, no UI.
 */

export type RouteListId = 'via-ferrata' | 'dagsturhytter' | 'turer';

export interface RouteList {
  id: RouteListId;
  /** On the page. */
  title: string;
  /** On a card, and in a sentence before «i Agder». */
  name: string;
  /** «1 rute», «11 ruter» */
  one: string;
  many: string;
  /** «3 av 11 ruter klatret» */
  did: string;
  intro: string;
  /** What has to be said before they go. */
  care?: string;
  /** Everything with this activity. Null: the walks with a reason to go, `top` in the file. */
  activity: PlaceActivityId | null;
  /** The activity in catalog.ts that is this whole list: done when all of it is. */
  idea: string | null;
  /** What the parts are called. Null: one long list, by town. */
  levels: { grades: Grade[]; label: string }[] | null;
}

export const ROUTE_LISTS: RouteList[] = [
  {
    id: 'via-ferrata',
    title: 'Via ferrata i Agder',
    name: 'Via ferrata',
    one: 'rute',
    many: 'ruter',
    did: 'klatret',
    intro: 'Klatrestier med stålvaier og jerntrinn. Huk av dem du har klatret, og finn den neste.',
    care: 'Bruk sele, hjelm og slynge som er laget for via ferrata. Gå aldri alene, og ikke i regn eller torden. Er det første gang, tar dere med guide.',
    activity: 'via_ferrata',
    idea: 'Via ferrata',
    levels: [
      { grades: ['easy'], label: 'Fine å begynne med' },
      { grades: ['medium'], label: 'Litt mer krevende' },
      { grades: ['hard', 'expert'], label: 'De tøffeste' },
    ],
  },
  {
    id: 'dagsturhytter',
    title: 'Dagsturhyttene i Agder',
    name: 'Dagsturhytter',
    one: 'hytte',
    many: 'hytter',
    did: 'besøkt',
    intro: 'Én hytte i hver kommune, med vedovn, bøker og utsikt. Gratis og åpne hele året, men ikke for overnatting. Ta med ved.',
    activity: 'day_hut',
    idea: 'Dagsturhytte',
    levels: null,
  },
  {
    id: 'turer',
    title: 'Turer dere bør gå',
    name: 'Turer dere bør gå',
    one: 'tur',
    many: 'turer',
    did: 'gått',
    intro: 'Vårt utvalg fra hele Agder: turer med noe helt eget, fra under en time til en hel dag.',
    activity: null,
    idea: null,
    levels: [
      { grades: ['easy'], label: 'Lette' },
      { grades: ['medium'], label: 'Middels' },
      { grades: ['hard', 'expert'], label: 'Krevende' },
    ],
  },
];

export const routeList = (id: RouteListId): RouteList => ROUTE_LISTS.find((l) => l.id === id)!;
/** The list an activity is, or an idea: «Via ferrata» is one, «Fjelltur» is not. */
export const listOfActivity = (id: PlaceActivityId): RouteList | undefined => ROUTE_LISTS.find((l) => l.activity === id);
export const listOfIdea = (title: string): RouteList | undefined => ROUTE_LISTS.find((l) => l.idea === title);
/** The list a place is on: what it is there for, or being one of the walks to do first. */
export const listOfPlace = (p: Pick<CatalogPlace, 'activities' | 'top'>): RouteList | undefined => ROUTE_LISTS.find((l) => (l.activity ? p.activities.includes(l.activity) : !!p.top));
/** «klatresti», «dagsturhytte», «turer» */
export const searchLists = (query: string): RouteList[] => {
  const typed = wordsIn(query);
  return ROUTE_LISTS.filter((l) => finds(typed, l.name, l.idea, (l.activity && placeActivity(l.activity)?.also) ?? null));
};

const byName = (a: CatalogPlace, b: CatalogPlace) => a.name.localeCompare(b.name, 'nb');
const byTown = (a: CatalogPlace, b: CatalogPlace) => a.town.localeCompare(b.town, 'nb') || byName(a, b);

export interface RoutePart {
  label: string | null;
  routes: CatalogPlace[];
}
/** The list in its parts, the easiest first. What nobody has graded comes last, so that nothing is left out. */
export function routeParts(list: RouteList, places: CatalogPlace[]): RoutePart[] {
  const mine = places.filter((p) => (list.activity ? p.activities.includes(list.activity) : !!p.top));
  if (!list.levels) return mine.length ? [{ label: null, routes: mine.sort(byTown) }] : [];
  const parts: RoutePart[] = list.levels.map(({ grades, label }) => ({ label, routes: mine.filter((p) => p.trip?.grade && grades.includes(p.trip.grade)).sort(byName) }));
  parts.push({ label: 'Uten gradering', routes: mine.filter((p) => !p.trip?.grade).sort(byName) });
  return parts.filter((p) => p.routes.length);
}

/** All of it, in the order it is shown. */
export const routesOn = (list: RouteList, places: CatalogPlace[]): CatalogPlace[] => routeParts(list, places).flatMap((p) => p.routes);

/** The first one left, and rather one that can be done at this time of the year. The very first is always among the easiest, also when only harder ones are open. */
export const nextRoute = (parts: RoutePart[], isDone: (p: CatalogPlace) => boolean, today: string): CatalogPlace | null => {
  const routes = parts.flatMap((p) => p.routes);
  const left = routes.some(isDone) ? routes.filter((p) => !isDone(p)) : (parts[0]?.routes ?? []);
  return left.find((p) => inSeasonNow(p, today)) ?? left[0] ?? null;
};

/** «Søgne via ferrata, kort rute» → «Søgne, kort rute», where everything on the page is one. */
export const routeName = (p: Pick<CatalogPlace, 'name'>, list: RouteList) => (list.id === 'via-ferrata' ? p.name.replace(/\s+via ferrata\b/i, '') : p.name);

/** «3 av 11 ruter» */
export const ofText = (done: number, total: number, { one, many }: Pick<RouteList, 'one' | 'many'>) => `${done} av ${total} ${total === 1 ? one : many}`;
