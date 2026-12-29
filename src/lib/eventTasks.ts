/**
 * The list of who brings and does what: what is free, what my household has, how many each should
 * take, and an even way to share out the rest. A household answers together (a couple both invited),
 * so everything is counted per household. What is missing is worked out in the database
 * (event_missing), so the page and the reminders always say the same.
 * Self-contained so it runs in the Node test runner.
 */
import type { EventKit, KitBringItem, KitHousehold, TaskNeed } from '../data/types';
import { namesText } from './planning.ts';

const WORDS = ['null', 'én', 'to', 'tre', 'fire', 'fem', 'seks', 'sju', 'åtte', 'ni', 'ti', 'elleve', 'tolv'];
/** «to», «sju», «14». */
export const numberWord = (n: number): string => WORDS[n] ?? `${n}`;
/** «én ting», «to ting». */
export const thingsText = (n: number): string => `${numberWord(n)} ting`;
export const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Everything needed is taken. What several can bring is never full. */
export const isFull = (b: KitBringItem): boolean => !b.open && b.taken >= b.amount;
export const askedNow = (b: KitBringItem) => b.asked.filter((a) => !a.declined);
/** Needs somebody, and nobody is thinking about it: the same as bring_free() in the database. */
export const isFree = (b: KitBringItem): boolean => !b.open && !isFull(b) && !askedNow(b).length;
export const isTask = (b: Pick<KitBringItem, 'category'>): boolean => b.category === 'task';

export interface TaskGroups {
  /** What my household has, or a part of. */
  ours: KitBringItem[];
  free: KitBringItem[];
  /** Somebody has been asked, and hasn't answered. */
  asked: KitBringItem[];
  /** Taken by others. */
  taken: KitBringItem[];
  /** Several can bring some (raketter): never taken, and never missing. */
  open: KitBringItem[];
  /** Of what somebody has to take: how many, and how many are taken. */
  total: number;
  done: number;
}

/** Each thing in one place, except one we have a part of: the rest of it is still free. */
export function taskGroups(items: KitBringItem[]): TaskGroups {
  const needed = items.filter((b) => !b.open);
  return {
    ours: items.filter((b) => b.ours),
    free: needed.filter(isFree),
    asked: needed.filter((b) => !isFull(b) && askedNow(b).length > 0),
    taken: needed.filter((b) => isFull(b) && !b.ours),
    open: items.filter((b) => b.open && !b.ours),
    total: needed.length,
    done: needed.filter(isFull).length,
  };
}

/** Those who come, my household among them. */
const coming = (kit: EventKit): KitHousehold[] => (kit.party?.households ?? []).filter((h) => h.members.some((m) => m.attending));

/** More than one person, also when only one of them has the app. */
export const isSeveral = (h: Pick<KitHousehold, 'adults' | 'children'> | null | undefined): boolean => !!h && h.adults + h.children > 1;

/** My household on this plan: «Vi tar det» for several, «Jeg tar det» for one alone. */
export const myHousehold = (kit: EventKit): KitHousehold | null => (kit.household ? (kit.party?.households.find((h) => h.id === kit.household) ?? null) : null);

/** «Ola og Kari», or «Per». */
export const householdName = (h: KitHousehold, me?: string | null): string => {
  const here = h.members.filter((m) => m.attending);
  return namesText((here.length ? here : h.members).map((m) => (m.memberId === me ? 'Du' : m.name)));
};

/** How many of the things that need somebody each household has. */
export function thingsPerHousehold(items: KitBringItem[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const b of items) if (!b.open) for (const w of b.who) n.set(w.household, (n.get(w.household) ?? 0) + 1);
  return n;
}

/** «10 ting på 5 familier. To hver, så går det opp.»; null when there is nothing to share. */
export function shareHint(kit: EventKit): string | null {
  const things = kit.bring.filter((b) => !b.open).length;
  const homes = coming(kit);
  if (!things || homes.length < 2) return null;
  const who = homes.some(isSeveral) ? `${homes.length} familier` : `${homes.length} stykker`;
  const each = Math.floor(things / homes.length);
  const over = things % homes.length;
  const share = !each ? 'Det holder om noen tar én.' : !over ? `${upperFirst(numberWord(each))} hver, så går det opp.` : `${upperFirst(numberWord(each))} eller ${numberWord(each + 1)} hver, så går det opp.`;
  return `${things} ting på ${who}. ${share}`;
}

export interface Gift {
  itemId: string;
  household: string;
}

/**
 * The rest of the list, shared out so everyone ends up with as many: each free thing goes to the
 * household with the fewest. Whoever has said they can't bring a thing is not given it again; what
 * nobody can take stays free. Things with the fewest left to choose from go first.
 */
export function suggestDistribution(kit: EventKit): Gift[] {
  const homes = coming(kit);
  const count = thingsPerHousehold(kit.bring);
  const homeOf = new Map(kit.party?.households.flatMap((h) => h.members.map((m) => [m.memberId, h.id] as const)));
  const can = (b: KitBringItem) => {
    const no = new Set(b.asked.filter((a) => a.declined).map((a) => homeOf.get(a.memberId)));
    return homes.filter((h) => !no.has(h.id));
  };
  const free = kit.bring.filter(isFree).map((item, at) => ({ item, at, can: can(item) }));
  const given = new Map<string, Gift>();
  for (const { item, can: able } of [...free].sort((a, b) => a.can.length - b.can.length || a.at - b.at)) {
    // Somebody who has a part of it already is not given the rest as one more thing, if others can.
    const others = able.filter((h) => !item.who.some((w) => w.household === h.id));
    const pick = (others.length ? others : able).reduce<KitHousehold | null>((best, h) => (!best || (count.get(h.id) ?? 0) < (count.get(best.id) ?? 0) ? h : best), null);
    if (!pick) continue;
    if (!item.who.some((w) => w.household === pick.id)) count.set(pick.id, (count.get(pick.id) ?? 0) + 1);
    given.set(item.id, { itemId: item.id, household: pick.id });
  }
  return free.flatMap(({ item }) => given.get(item.id) ?? []);
}

/** What the sharing comes to: «Da har alle familiene to ting hver.» */
export function distributionLine(kit: EventKit, gifts: Gift[]): string {
  const homes = coming(kit);
  const count = thingsPerHousehold(kit.bring);
  for (const g of gifts) if (!kit.bring.find((b) => b.id === g.itemId)?.who.some((w) => w.household === g.household)) count.set(g.household, (count.get(g.household) ?? 0) + 1);
  const each = homes.map((h) => count.get(h.id) ?? 0);
  const [min, max] = [Math.min(...each), Math.max(...each)];
  const all = homes.some(isSeveral) ? 'alle familiene' : 'alle';
  const left = kit.bring.filter(isFree).length - gifts.length;
  const rest = left > 0 ? ` ${upperFirst(thingsText(left))} er fortsatt ledig.` : '';
  if (min === max) return `Da har ${all} ${thingsText(min)} hver.${rest}`;
  if (max - min === 1 && min > 0) return `Da har ${all} ${numberWord(min)} eller ${thingsText(max)} hver.${rest}`;
  return left > 0 ? `Da er resten fordelt.${rest}` : 'Da er alt fordelt.';
}

/** The one in a household something is given to: somebody who comes. */
export const receiverOf = (kit: EventKit, household: string): string | null => {
  const h = kit.party?.households.find((x) => x.id === household);
  return (h?.members.find((m) => m.attending) ?? h?.members[0])?.memberId ?? null;
};

/** What the organizer reads about somebody: «har ikke valgt og ikke svart på allergier». */
const MISSING: Record<TaskNeed, string> = {
  rsvp: 'svart',
  asked: 'svart på spørsmålet ditt',
  tasks: 'valgt noe',
  party: 'sagt hvor mange de er',
  polls: 'stemt',
  diet: 'svart på allergier',
};
export const missingLine = (needs: TaskNeed[]): string => `har ikke ${namesText(needs.map((n) => MISSING[n]))}`;

export interface MissingHousehold {
  household: string;
  memberIds: string[];
  needs: TaskNeed[];
}

/** One line per household: what one of them lacks, they lack together. Those who have only not answered the invitation come last. */
export function missingHouseholds(kit: EventKit): MissingHousehold[] {
  const out = new Map<string, MissingHousehold>();
  for (const m of kit.tasks?.missing ?? []) {
    const h = out.get(m.household);
    if (!h) out.set(m.household, { household: m.household, memberIds: [m.memberId], needs: [...m.needs] });
    else {
      h.memberIds.push(m.memberId);
      for (const n of m.needs) if (!h.needs.includes(n)) h.needs.push(n);
    }
  }
  return [...out.values()].sort((a, b) => Number(a.needs[0] === 'rsvp') - Number(b.needs[0] === 'rsvp'));
}

/** «Lise, Ola og 2 til». */
export function shortNames(names: string[], max = 3): string {
  return names.length <= max ? namesText(names) : `${names.slice(0, max - 1).join(', ')} og ${names.length - max + 1} til`;
}
