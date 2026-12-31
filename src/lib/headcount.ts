import type { KitHousehold } from '../data/types';
import { namesText } from './planning.ts';

// How many are coming in all: everyone who said yes, and the adults and children they bring without an invitation of
// their own. Rules only, no UI, so the Node tests can run it. The same count as «Hvem kommer» on the plan (get_event_kit).

type Member = {
  id?: string;
  status: string;
  /** Shared by those who come together. Null: on their own. */
  household?: string | null;
  /** The same numbers on everyone in the household, so each household counts once. */
  extraAdults?: number;
  children?: number;
  /** Those of them who have a name. */
  partyNames?: string[];
};

type Company = { adults: number; children: number; names: string[] };

/** What each household brings, on the first of them who said yes. A household where nobody has said yes brings nobody. */
function households<M extends Member>(members: M[]): { first: M; brings: Company }[] {
  const homes = new Map<unknown, { first: M | null; brings: Company }>();
  for (const m of members) {
    if (m.status === 'declined') continue;
    const key = m.household ?? m.id ?? m;
    const h = homes.get(key) ?? { first: null, brings: { adults: 0, children: 0, names: [] } };
    const names = m.partyNames ?? [];
    h.brings = {
      adults: Math.max(h.brings.adults, m.extraAdults ?? 0),
      children: Math.max(h.brings.children, m.children ?? 0),
      names: names.length > h.brings.names.length ? names : h.brings.names,
    };
    if (!h.first && m.status === 'attending') h.first = m;
    homes.set(key, h);
  }
  return [...homes.values()].flatMap((h) => (h.first ? [{ first: h.first, brings: h.brings }] : []));
}

/** Those who come along with somebody, without an answer of their own. */
export const alongCount = (e: { members: Member[] }): number => households(e.members).reduce((n, h) => n + h.brings.adults + h.brings.children, 0);

/** Everybody who is coming. What «N kommer» says, everywhere. Cinema and festival are counted by the database (coming_total): tickets, and signed up. */
export const comingTotal = (e: { members: Member[]; comingTotal?: number | null }): number => e.comingTotal ?? e.members.filter((m) => m.status === 'attending').length + alongCount(e);

/** For the list of who is coming: «Med Thea», else «Med 1 voksen og 2 barn», by member. */
export function companyNotes(e: { members: (Member & { id: string })[] }): Map<string, string> {
  const words = ({ adults, children, names }: Company) =>
    names.length && names.length >= adults + children
      ? namesText(names)
      : [adults ? `${adults} ${adults === 1 ? 'voksen' : 'voksne'}` : null, children ? `${children} barn` : null].filter(Boolean).join(' og ');
  return new Map(households(e.members).flatMap((h) => (words(h.brings) ? [[h.first.id, `Med ${words(h.brings)}`] as const] : [])));
}

/** Somebody who comes along, and we don't know who. */
export const UNNAMED = 'én til';

/** By name, one for each: «Thea», «én til». For the guest lists, where each of them counts. */
export function companyNames(e: { members: (Member & { id: string })[] }): Map<string, string[]> {
  return new Map(
    households(e.members).flatMap(({ first, brings }) => {
      const n = brings.adults + brings.children;
      return n ? [[first.id, Array.from({ length: n }, (_, i) => brings.names[i] ?? UNNAMED)] as const] : [];
    }),
  );
}

/** Those one household brings who have no invitation of their own, by name. Null: no name yet. */
export function alongWith(h: Pick<KitHousehold, 'members' | 'declaredAdults' | 'children' | 'names'>): (string | null)[] {
  return Array.from({ length: Math.max(0, h.declaredAdults - h.members.length) + h.children }, (_, i) => h.names[i] ?? null);
}
