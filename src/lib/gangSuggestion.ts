import type { CategoryId, Group, PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { CATALOG, fitsNow, shortLine, type Idea } from './catalog.ts';
import { concertHouse, concertPlan, concertPrice, type CatalogConcert } from './concertCatalog.ts';
import { addDays, compareISO, parseISODate, weekday } from './dates.ts';
import { ideaKey, placeKey, type Done } from './done.ts';
import { includesGang } from './gangPlans.ts';
import { factLine, inSeasonNow, isWalk, placePlan, type CatalogPlace, type PlaceActivityId } from './placeCatalog.ts';
import { eventDays } from './planning.ts';
import { showHouse, showKind, showPlan, showPrice, type CatalogShow, type ShowDate } from './showCatalog.ts';
import { COAST, isNear, townOf, type Town } from './towns.ts';
import { goodOutside, type ForecastDay } from './weather.ts';

/**
 * «Forslag til dere»: one thing to do, on one day, ready to send. For a gang with nothing ahead, so that the first plan is a
 * tap and not a blank page. Worked out here from the lists in Oppdag, the plans you can see and the forecast. Pure, no UI.
 *
 * It only says what is known. What the others have ticked is theirs alone (done.ts), so it never says that nobody has been
 * somewhere, only that this gang has had no plan there.
 */

/** Two days' warning at least: Thursday for this Saturday, Friday for the next. The first of these days you have free. */
export function suggestedDay(events: PlannerEvent[], meId: string | undefined, today: string): string {
  const taken = new Set(events.filter((e) => e.status !== 'cancelled' && e.members.find((m) => m.userId === meId)?.status !== 'declined').flatMap(eventDays));
  const ahead = (5 - weekday(today) + 7) % 7;
  const saturday = addDays(today, ahead < 2 ? ahead + 7 : ahead);
  const days = [0, 1, 7, 8].map((n) => addDays(saturday, n));
  return days.find((d) => !taken.has(d)) ?? saturday;
}

/** The plans of the gang: made from it, or with most of it in. */
export const plansOf = (group: Group, events: PlannerEvent[]) => events.filter((e) => e.status !== 'cancelled' && (e.groupId === group.id || includesGang(e, group)));

const placesOf = (events: PlannerEvent[]) => events.map((e) => [e.location?.name, e.location?.address].filter(Boolean).join(', '));
/** Where your own plans usually are. Kristiansand when nothing says. */
export const usualTown = (events: PlannerEvent[]): Town => townOf(placesOf(events)) ?? 'Kristiansand';
/** Where they usually meet, going by their plans, then by your own. Kristiansand when nothing says. */
export const homeTown = (group: Group, events: PlannerEvent[]): Town => {
  return townOf(placesOf(plansOf(group, events))) ?? usualTown(events);
};

export type SuggestionKind = 'walk' | 'dated' | 'home' | 'inside';
export type Suggestion = { key: string; kind: SuggestionKind; title: string; date: string; /** Null: they choose it on the way. */ time: string | null; /** Where, how far, what it costs. */ facts: string; town: Town | null } & (
  | { what: 'place'; place: CatalogPlace; activity: PlaceActivityId }
  | { what: 'idea'; idea: Idea }
  | { what: 'concert'; concert: CatalogConcert }
  | { what: 'show'; show: CatalogShow; at: ShowDate }
);

/** Somewhere to be inside that is usually open on a weekend, or is booked. Not museums and cinemas: their days vary. */
const INSIDE: readonly PlaceActivityId[] = ['bowling', 'gokart', 'climbing', 'escape_room', 'minigolf', 'trampoline', 'lasertag', 'skating', 'sauna', 'padel', 'waterpark'];

/** The same for the whole gang all week, another the next. */
function score(text: string, seed: string): number {
  let h = 2166136261;
  for (const c of `${seed}|${text}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

/** Its words with a space around each, to look for a name in. */
const plain = (s: string) => ` ${s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

const month = (date: string) => Number(date.slice(5, 7));
/** November to March: short days, and snow away from the coast. */
export const isWinter = (date: string) => month(date) >= 11 || month(date) <= 3;

/** A walk everybody can join that day. In winter only the easy ones by the sea, home before dark, and none to a summit. */
function goodWalk(p: CatalogPlace, date: string): boolean {
  if (!isWalk(p) || !inSeasonNow(p, date) || !p.trip?.mins) return false;
  const { grade, up, mins } = p.trip;
  if (isWinter(date)) return grade === 'easy' && mins[1] <= 180 && (up ?? 0) <= 200 && !p.activities.includes('summit') && !p.activities.includes('waterfall') && COAST.some((t) => t === p.town);
  return (grade === 'easy' || grade === 'medium') && mins[1] <= 300;
}
const fitsGang = (p: Pick<CatalogPlace, 'min' | 'max' | 'booking' | 'age'>, size: number) => p.booking !== 'group' && !p.age && (p.max === null || size <= p.max) && (p.min === null || size >= p.min);

export interface SuggestionInput {
  group: Group;
  events: PlannerEvent[];
  done: Pick<Done, 'has'>;
  date: string;
  home: Town;
  /** The day where they are. Null: there is no forecast for it. */
  weather: ForecastDay | null;
  places: CatalogPlace[];
  concerts: CatalogConcert[];
  shows: CatalogShow[];
}

/** A handful to go through with «Vis et annet», the best first and never two of the same kind after each other when it can be helped. */
export function gangSuggestions({ group, events, done, date, home, weather, places, concerts, shows }: SuggestionInput): Suggestion[] {
  const size = group.members.length;
  const seed = `${group.id}|${date}`;
  const plans = plansOf(group, events);
  const been = plans.map((e) => plain([e.title, e.location?.name, e.location?.address].filter(Boolean).join(' ')));
  const called = new Set(plans.map((e) => e.title.trim().toLowerCase()));
  // The card says that they have had no plan there, so the name anywhere in one is enough: «Aquarama», «Tur til Ansteins fyr».
  const newHere = (p: CatalogPlace) => !done.has(placeKey(p)) && !been.some((b) => b.includes(plain(p.name)));
  /** At home first, then what is near. */
  const nearest = <T extends { town: string }>(list: T[], name: (x: T) => string) =>
    list.filter((x) => isNear(x.town, home)).sort((a, b) => Number(b.town === home) - Number(a.town === home) || score(name(a), seed) - score(name(b), seed));
  const near = nearest(places.filter((p) => fitsGang(p, size) && newHere(p)), (p) => p.id);
  const at = (p: CatalogPlace, activity: PlaceActivityId, kind: 'walk' | 'inside'): Suggestion => ({ key: `place:${p.id}`, kind, what: 'place', place: p, activity, title: p.name, date, time: kind === 'walk' ? '11:00' : null, facts: factLine(p), town: p.town as Town });

  const walks = near.filter((p) => goodWalk(p, date)).map((p) => at(p, p.activities[0], 'walk'));
  // One of each: three bowling alleys are not three suggestions.
  const usedFor = new Set<PlaceActivityId>();
  const inside: Suggestion[] = [];
  for (const p of near) {
    const activity = INSIDE.find((a) => a === p.activities[0]);
    if (!activity || usedFor.has(activity) || !inSeasonNow(p, date)) continue;
    usedFor.add(activity);
    inside.push(at(p, activity, 'inside'));
  }
  const line = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ').replace(/(\d) (?=kr)/g, '$1\u00a0');
  const dated: Suggestion[] = [
    // Not what is for children, and nothing with an age limit: nobody knows how old everyone is.
    ...nearest(concerts.filter((c) => c.date === date && c.time && !c.soldOut && !c.age && c.genre !== 'kids'), (c) => c.id).map((c): Suggestion => ({ key: c.id, kind: 'dated', what: 'concert', concert: c, title: c.title, date, time: c.time, facts: line('Konsert', concertHouse(c), concertPrice(c)), town: c.town as Town })),
    ...nearest(shows.filter((s) => !s.age && s.kind !== 'kids' && s.kind !== 'talk'), (s) => s.id).flatMap((s): Suggestion[] => {
      const evening = s.dates.filter((d) => d.date === date && d.time && !d.soldOut).at(-1);
      return evening ? [{ key: s.id, kind: 'dated', what: 'show', show: s, at: evening, title: s.title, date, time: evening.time, facts: line(showKind(s), showHouse(s), showPrice(s)), town: s.town as Town }] : [];
    }),
  ].sort((a, b) => Number(b.town === home) - Number(a.town === home) || score(a.key, seed) - score(b.key, seed));
  const ideas: Suggestion[] = CATALOG.filter((i) => i.tonight && i.where[0] === 'home' && !i.kit && !i.quiet && i.theme !== 'work' && size >= i.people[0] && (!i.people[1] || size <= i.people[1]) && fitsNow(i, parseISODate(date)))
    .filter((i) => !done.has(ideaKey(i)) && !called.has(i.title.toLowerCase()))
    .sort((a, b) => score(a.title, seed) - score(b.title, seed))
    .map((i) => ({ key: ideaKey(i), kind: 'home', what: 'idea', idea: i, title: i.title, date, time: '18:00', facts: shortLine(i), town: null }));

  const outside = weather ? goodOutside(weather) : !isWinter(date);
  // Without a forecast in winter a walk is a guess, but not a bad one: it waits its turn. With a bad one it isn't there.
  const order = outside ? [walks, dated, ideas, inside] : [dated, inside, ideas, weather ? [] : walks];
  const out: Suggestion[] = [];
  for (let n = 0; n < 3; n++) for (const list of order) if (list[n]) out.push(list[n]);
  return out;
}

/** A walk can be a town away, where it rains although it doesn't at home. */
export const walkTowns = (list: Suggestion[]): Town[] => [...new Set(list.flatMap((s) => (s.kind === 'walk' && s.town ? [s.town] : [])))];
export const withoutWetWalks = (list: Suggestion[], on: Partial<Record<Town, ForecastDay>>) =>
  list.filter((s) => {
    const there = s.kind === 'walk' && s.town ? on[s.town] : undefined;
    return !there || goodOutside(there);
  });

/** What a plan from it starts with. */
export interface SuggestionPlan {
  title: string;
  kit: ReturnType<typeof placePlan>['kit'];
  fields: Record<string, string>;
  date: string;
  time: string | null;
  place: string;
  details: string;
  price: ReturnType<typeof concertPlan>['price'];
  /** Null: the name says it. */
  category: CategoryId | null;
}
export function suggestionPlan(s: Suggestion): SuggestionPlan {
  const base = { kit: null, fields: {}, date: s.date, time: s.time, place: '', details: '', price: null, category: null };
  switch (s.what) {
    case 'place': {
      const p = placePlan(s.place, s.activity);
      return { ...base, title: p.title, kit: p.kit, fields: p.fields, place: p.place, details: p.details };
    }
    case 'idea':
      return { ...base, title: s.idea.title };
    case 'concert':
      return { ...base, ...concertPlan(s.concert), time: s.time, category: 'concert' };
    case 'show':
      return { ...base, ...showPlan(s.show, s.at), time: s.time };
  }
}

/** Who has arranged the last three, when it was the same person every time. Two people take turns well enough by themselves. */
export function whoArranges(group: Group, events: PlannerEvent[]): { id: string; name: string } | null {
  if (group.members.length < 3) return null;
  const last = plansOf(group, events)
    .filter((e) => e.status === 'completed' && e.selectedDate)
    .sort((a, b) => compareISO(b.selectedDate!, a.selectedDate!))
    .slice(0, 3);
  const one = last[0]?.organizer;
  return last.length === 3 && last.every((e) => e.organizer.id === one.id) ? { id: one.id, name: one.name } : null;
}
