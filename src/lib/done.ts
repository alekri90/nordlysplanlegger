import type { DoneMarks, PlannerEvent } from '../data/types';
// Relative with .ts so the unit tests (plain Node) can load this file too.
import { CATALOG, ideaByTitle, type Idea } from './catalog.ts';
import { formatDayMonth, toISODate } from './dates.ts';
import { ACTIVITIES, placeTitle, type CatalogPlace } from './placeCatalog.ts';
import type { Restaurant } from './restaurantCatalog.ts';
import { lastDay } from './trip.ts';

/**
 * «Gjort»: what you have done of what is in Oppdag, seen by you alone. A finished plan ticks what it was by itself, worked
 * out here from the plans you have; the database only keeps what you tap: done, or not done after all. Pure, no UI.
 *
 * A tick that is wrong is worse than one that is missing (that is one tap away), so a plan counts only when its name or its
 * place is the very same as in the lists. «Tennis» is not «Padel», and a lasertag evening is not paintball.
 */

export type DoneKind = 'idea' | 'place' | 'food';
/** «idea:pizzakveld», «place:…», «food:…»: the lists have ids of their own, that could be alike. */
export type DoneKey = `${DoneKind}:${string}`;

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'a')
    .replace(/[éèê]/g, 'e')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** An idea has no id, only its name: rename one, and what people have ticked on it is lost. */
export const ideaKey = (idea: Pick<Idea, 'title'> | string): DoneKey => `idea:${slug(typeof idea === 'string' ? idea : idea.title)}`;
export const placeKey = (p: Pick<CatalogPlace, 'id'>): DoneKey => `place:${p.id}`;
export const foodKey = (r: Pick<Restaurant, 'id'>): DoneKey => `food:${r.id}`;

const IDEAS = new Map(CATALOG.map((i) => [slug(i.title), i]));
/** What a plan from a place is called, or what people write, where it is the same thing as an idea. */
const SAME: Record<string, string> = { badstu: 'badstu-og-kaldkulp', badstue: 'badstu-og-kaldkulp', klatring: 'buldring' };
/** What else can be done at the places: something by itself, also when it has the steps of an idea. */
const OTHER = new Set(ACTIVITIES.map((a) => slug(a.plan)));

/** Which idea a plan was: by its name, or by its steps when only one idea has them («Poker hos Ola»). */
export function ideaOfPlan(e: Pick<PlannerEvent, 'title' | 'activityType'>): Idea | null {
  const name = slug(e.title);
  const idea = IDEAS.get(SAME[name] ?? name);
  if (idea) return idea;
  // The steps for a racket are for tennis, badminton and squash as well.
  if (OTHER.has(name) || !e.activityType || e.activityType === 'racket') return null;
  const same = CATALOG.filter((i) => i.kit === e.activityType);
  return same.length === 1 ? same[0] : null;
}

/** By the name a plan for it gets as its place. Two with the same name: neither, as nobody can tell which it was. */
function byName<T extends Pick<CatalogPlace, 'name' | 'town'>>(list: T[], key: (x: T) => DoneKey): Map<string, DoneKey | null> {
  const out = new Map<string, DoneKey | null>();
  for (const x of list) {
    const name = slug(placeTitle(x).slice(0, 80));
    out.set(name, out.has(name) ? null : key(x));
  }
  return out;
}

export interface DonePlan {
  event: PlannerEvent;
  /** Its last day. */
  date: string;
}
/** Ticked by you, without a plan here. */
export type MarkedThing = { key: DoneKey } & ({ kind: 'idea'; idea: Idea } | { kind: 'place'; place: CatalogPlace } | { kind: 'food'; restaurant: Restaurant });

export interface Done {
  has: (key: DoneKey) => boolean;
  /** How many things in the lists are ticked. */
  size: number;
  /** The last time, when a plan says so. */
  last: (key: DoneKey) => string | null;
  /** What a tap saves: done, not done, or null for nothing (then the plans decide). */
  tap: (key: DoneKey) => boolean | null;
  /** Finished plans you were part of, the last one first. */
  plans: DonePlan[];
  /** The rest of what is ticked, the last tap first. What is no longer in the lists is left out. */
  marked: MarkedThing[];
}

/** Over, and you were there: you arranged it or said you were coming. An invitation without an answer is not something you did. */
function wasThere(e: PlannerEvent, meId: string | undefined, today: string): string | null {
  const day = lastDay(e);
  if (!meId || !day || e.status === 'cancelled' || (e.status !== 'completed' && day >= today)) return null;
  const me = e.members.find((m) => m.userId === meId);
  const there = me ? me.status !== 'declined' && (me.role === 'organizer' || me.status === 'attending') : e.organizer.id === meId;
  return there ? day : null;
}

export function whatIsDone({ events, meId, marks, places, restaurants, today }: { events: PlannerEvent[]; meId: string | undefined; marks: DoneMarks; places: CatalogPlace[]; restaurants: Restaurant[]; today: string }): Done {
  const placeNamed = byName(places, placeKey);
  const foodNamed = byName(restaurants, foodKey);
  /** «Not done after all» is about what had been when it was tapped. Done again later: ticked again. */
  const takenBack = (key: DoneKey, day: string) => {
    const mark = marks[key];
    return !!mark && !mark.done && day < toISODate(new Date(mark.at));
  };

  const last = new Map<DoneKey, string>();
  const hidden = new Set<DoneKey>();
  const plans: DonePlan[] = [];
  for (const event of events) {
    const date = wasThere(event, meId, today);
    if (!date) continue;
    const idea = ideaOfPlan(event);
    const where = event.location?.name ? slug(event.location.name) : '';
    const keys = [idea && ideaKey(idea), placeNamed.get(where), foodNamed.get(where)].filter((k): k is DoneKey => !!k);
    const real = keys.filter((k) => !takenBack(k, date));
    for (const k of keys) if (!real.includes(k)) hidden.add(k);
    // Everything it was is taken back: then the plan isn't something they did either.
    if (keys.length && !real.length) continue;
    plans.push({ event, date });
    for (const k of real) if ((last.get(k) ?? '') < date) last.set(k, date);
  }
  plans.sort((a, b) => b.date.localeCompare(a.date) || b.event.createdAt.localeCompare(a.event.createdAt));

  const placeById = new Map(places.map((p) => [placeKey(p), p]));
  const foodById = new Map(restaurants.map((r) => [foodKey(r), r]));
  const marked: MarkedThing[] = [];
  const byHand = Object.entries(marks) as [DoneKey, DoneMarks[string]][];
  for (const [key, mark] of byHand.sort((a, b) => b[1].at.localeCompare(a[1].at))) {
    if (!mark.done || last.has(key)) continue;
    const [idea, place, restaurant] = [key.startsWith('idea:') ? IDEAS.get(key.slice(5)) : undefined, placeById.get(key), foodById.get(key)];
    if (idea) marked.push({ key, kind: 'idea', idea });
    else if (place) marked.push({ key, kind: 'place', place });
    else if (restaurant) marked.push({ key, kind: 'food', restaurant });
  }
  const all = new Set<DoneKey>([...last.keys(), ...marked.map((m) => m.key)]);
  return {
    has: (key) => all.has(key),
    size: all.size,
    last: (key) => last.get(key) ?? null,
    tap: (key) => (all.has(key) ? (last.has(key) ? false : null) : hidden.has(key) ? null : true),
    plans,
    marked,
  };
}

/** The plans, a year at a time. */
export function doneByYear(plans: DonePlan[]): { year: number; plans: DonePlan[] }[] {
  const years = new Map<number, DonePlan[]>();
  for (const p of plans) {
    const year = Number(p.date.slice(0, 4));
    years.set(year, [...(years.get(year) ?? []), p]);
  }
  return [...years].sort((a, b) => b[0] - a[0]).map(([year, list]) => ({ year, plans: list }));
}

/** «12 ganger i år»: the row on Meg. */
export function doneLine(done: Pick<Done, 'plans' | 'marked'>, today: string): string {
  const latest = doneByYear(done.plans)[0];
  if (latest) {
    const ago = Number(today.slice(0, 4)) - latest.year;
    const n = latest.plans.length;
    return `${n === 1 ? '1 gang' : `${n} ganger`} i ${ago === 0 ? 'år' : ago === 1 ? 'fjor' : latest.year}`;
  }
  return done.marked.length ? `${done.marked.length} huket av` : 'Det du har gjort, og noe nytt å prøve';
}

/** «Sist 12. des.», with the year when it isn't this one. */
export const lastText = (date: string, today: string) => `Sist ${formatDayMonth(date)}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`;

/**
 * The small collection: twelve things to do out of the house, all with somewhere to do them in Agder. Each is an idea in
 * Oppdag, so a tap shows what it is, where, and how to plan it. The first is the one that opens.
 */
export const COLLECTION: { label: string; ideas: string[] }[] = [
  { label: 'Bowling', ideas: ['Bowling'] },
  { label: 'Badstue', ideas: ['Badstu og kaldkulp', 'Aufguss'] },
  { label: 'Gokart', ideas: ['Gokart'] },
  { label: 'Klatring', ideas: ['Buldring'] },
  { label: 'Klatrepark', ideas: ['Klatrepark'] },
  { label: 'Escape room', ideas: ['Escape room'] },
  { label: 'Minigolf', ideas: ['Minigolf'] },
  { label: 'Padel', ideas: ['Padel'] },
  { label: 'Padling', ideas: ['Padletur'] },
  { label: 'Skøyter', ideas: ['Skøyter'] },
  { label: 'Trampolinepark', ideas: ['Trampolinepark'] },
  { label: 'Paintball', ideas: ['Paintball'] },
];

export interface Tried {
  label: string;
  done: boolean;
  /** What a tap opens: the one that is done, or the first. */
  idea: Idea;
}
/** What is tried comes first, otherwise in the order above. */
export function tried(done: Pick<Done, 'has'>): Tried[] {
  const all = COLLECTION.map(({ label, ideas }) => {
    const hit = ideas.find((t) => done.has(ideaKey(t)));
    return { label, done: !!hit, idea: ideaByTitle(hit ?? ideas[0])! };
  });
  return [...all.filter((x) => x.done), ...all.filter((x) => !x.done)];
}
