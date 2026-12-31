/**
 * The list of who brings and does what: what is free, what my household has, how many each should
 * take, and an even way to share out the rest. A household answers together (a couple both invited),
 * so everything is counted per household. What is missing is worked out in the database
 * (event_missing), so the page and the reminders always say the same.
 * Self-contained so it runs in the Node test runner.
 */
import type { EventKit, KitBringItem, KitHousehold, TaskNeed } from '../data/types';
import { amountText } from './activities.ts';
import { formatDayMonth, toISODate, WEEKDAYS, weekday } from './dates.ts';
import { namesText } from './planning.ts';

const WORDS = ['null', 'én', 'to', 'tre', 'fire', 'fem', 'seks', 'sju', 'åtte', 'ni', 'ti', 'elleve', 'tolv'];
/** «to», «sju», «14». */
export const numberWord = (n: number): string => WORDS[n] ?? `${n}`;
/** «én ting», «to ting». */
export const thingsText = (n: number): string => `${numberWord(n)} ting`;
export const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** A thing inside a sentence: «grønnsaker», but still «DJ-utstyr». */
export const inSentence = (label: string): string => (/^\p{Lu}(\p{Ll}|\s|$)/u.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);

/** Everything needed is taken. What several can bring is never full. */
export const isFull = (b: KitBringItem): boolean => !b.open && b.taken >= b.amount;
export const askedNow = (b: KitBringItem) => b.asked.filter((a) => !a.declined);
/** Needs somebody, and nobody is thinking about it: the same as bring_free() in the database. */
export const isFree = (b: KitBringItem): boolean => !b.open && !isFull(b) && !askedNow(b).length;
/** «Kari og Ola», «Per»: those who are asked and haven't answered. A pair among several is told apart by the comma. */
export const askedText = (b: KitBringItem): string => joinHomes(askedNow(b).map((a) => a.name));
const joinHomes = (names: string[]): string => (names.length > 1 && names.some((n) => n.includes(' og ')) ? names.join(', ') : namesText(names));
export const isTask = (b: Pick<KitBringItem, 'category'>): boolean => b.category === 'task';

/** A thing in the middle of a sentence: «Vi tar kransekake», but «Vi tar «Hente is»», as something to do is a verb. */
export const thingText = (b: Pick<KitBringItem, 'category' | 'label'>): string => (isTask(b) ? `«${b.label}»` : inSentence(b.label));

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
export const comingHouseholds = (kit: EventKit): KitHousehold[] => (kit.party?.households ?? []).filter((h) => h.members.some((m) => m.attending));

/** More than one person, also when only one of them has the app. */
export const isSeveral = (h: Pick<KitHousehold, 'adults' | 'children'> | null | undefined): boolean => !!h && h.adults + h.children > 1;

/** My household on this plan: «Vi tar det» for several, «Jeg tar det» for one alone. */
export const myHousehold = (kit: EventKit): KitHousehold | null => (kit.household ? (kit.party?.households.find((h) => h.id === kit.household) ?? null) : null);

/** I have said yes to this plan myself. */
export const amComing = (kit: EventKit): boolean => !!kit.me && !!kit.party?.people.find((p) => p.memberId === kit.me)?.attending;

/** «Ola og Kari», or «Per». */
export const householdName = (h: KitHousehold, me?: string | null): string => {
  const here = h.members.filter((m) => m.attending);
  const mine = (m: { memberId: string }) => Number(m.memberId === me);
  // Myself first: «Du og Filip», never «Filip og Du».
  return namesText([...(here.length ? here : h.members)].sort((a, b) => mine(b) - mine(a)).map((m) => (mine(m) ? 'Du' : m.name)));
};

/** A household has it, or is asked about it: theirs as far as the sharing goes. */
export const theirs = (b: KitBringItem, household: string): boolean => b.who.some((w) => w.household === household) || askedNow(b).some((a) => a.household === household);

/** How many of the things that need somebody each household has. `asked`: also what they are asked about, for sharing out the rest. */
export function thingsPerHousehold(items: KitBringItem[], asked = false): Map<string, number> {
  const n = new Map<string, number>();
  for (const b of items) {
    if (b.open) continue;
    for (const h of new Set([...b.who.map((w) => w.household), ...(asked ? askedNow(b).flatMap((a) => a.household ?? []) : [])])) n.set(h, (n.get(h) ?? 0) + 1);
  }
  return n;
}

/** «Har ris og er spurt om dessert»: what a household has, and what it hasn't answered yet, before it gets more. */
export function loadText(kit: EventKit, household: string): string {
  const things = kit.bring.filter((b) => !b.open);
  const has = things.filter((b) => b.who.some((w) => w.household === household));
  const asked = things.filter((b) => !has.includes(b) && theirs(b, household));
  const words = (list: KitBringItem[]) => (list.length === 1 ? thingText(list[0]) : thingsText(list.length));
  return [has.length ? `Har ${words(has)}` : null, asked.length ? `${has.length ? 'er' : 'Er'} spurt om ${words(asked)}` : null].filter(Boolean).join(' og ') || 'Har ingenting ennå';
}

/** What is worth knowing about notifications before asking a household: who doesn't get them. Null when everyone does. */
export function reachText(kit: EventKit, h: KitHousehold): string | null {
  if (!kit.tasks || h.id === kit.household) return null;
  const quiet = new Set(kit.tasks.quiet);
  const here = h.members.filter((m) => m.attending);
  const reached = here.filter((m) => !quiet.has(m.memberId));
  if (!reached.length || kit.tasks.unreached.includes(h.id)) return 'Får ikke varsler. Si fra selv.';
  // Also an adult without an invitation of their own.
  return reached.length < Math.max(h.adults, here.length) ? `Bare ${namesText(reached.map((m) => m.name))} får varsel` : null;
}

/** Those a notification about this thing is for: the ones who haven't answered, else the ones who have it (`both`: either). Never my own household. */
export function concerned(kit: EventKit, b: KitBringItem, both = false): KitHousehold[] {
  const asked = askedNow(b).flatMap((a) => a.household ?? []);
  const has = b.who.map((w) => w.household);
  const ids = new Set(both ? [...asked, ...has] : asked.length ? asked : has);
  return comingHouseholds(kit).filter((h) => ids.has(h.id) && h.id !== kit.household);
}

/** «10 ting på 5 familier. To hver, så går det opp.»; null when there is nothing to share. */
export function shareHint(kit: EventKit): string | null {
  const things = kit.bring.filter((b) => !b.open).length;
  const homes = comingHouseholds(kit);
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
  const homes = comingHouseholds(kit);
  const count = thingsPerHousehold(kit.bring, true);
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
    if (!theirs(item, pick.id)) count.set(pick.id, (count.get(pick.id) ?? 0) + 1);
    given.set(item.id, { itemId: item.id, household: pick.id });
  }
  return free.flatMap(({ item }) => given.get(item.id) ?? []);
}

/** What the sharing comes to: «Da har alle familiene to ting hver.» */
export function distributionLine(kit: EventKit, gifts: Gift[]): string {
  const homes = comingHouseholds(kit);
  const count = thingsPerHousehold(kit.bring, true);
  for (const g of gifts) if (!kit.bring.find((b) => b.id === g.itemId)?.who.some((w) => w.household === g.household)) count.set(g.household, (count.get(g.household) ?? 0) + 1);
  const each = homes.map((h) => count.get(h.id) ?? 0);
  const [min, max] = [Math.min(...each), Math.max(...each)];
  const all = homes.some(isSeveral) ? 'alle familiene' : 'alle';
  const left = kit.bring.filter(isFree).length - gifts.length;
  const rest = left > 0 ? ` ${upperFirst(thingsText(left))} er fortsatt ${left === 1 ? 'ledig' : 'ledige'}.` : '';
  if (!max) return 'Ingenting er fordelt ennå.';
  if (min === max) return `Da har ${all} ${thingsText(min)} hver.${rest}`;
  if (max - min === 1 && min > 0) return `Da har ${all} ${numberWord(min)} eller ${thingsText(max)} hver.${rest}`;
  return rest.trim() || 'Da er alt fordelt.';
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
  party: 'sagt hvor mange som kommer',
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
export function missingHouseholds(kit: EventKit, only?: TaskNeed[]): MissingHousehold[] {
  const out = new Map<string, MissingHousehold>();
  for (const m of kit.tasks?.missing ?? []) {
    const needs = only ? m.needs.filter((n) => only.includes(n)) : m.needs;
    if (!needs.length) continue;
    const h = out.get(m.household);
    if (!h) out.set(m.household, { household: m.household, memberIds: [m.memberId], needs: [...needs] });
    else {
      h.memberIds.push(m.memberId);
      for (const n of needs) if (!h.needs.includes(n)) h.needs.push(n);
    }
  }
  return [...out.values()].sort((a, b) => Number(a.needs[0] === 'rsvp') - Number(b.needs[0] === 'rsvp'));
}

/** «Lise, Ola og 2 til». */
export function shortNames(names: string[], max = 3): string {
  return names.length <= max ? namesText(names) : `${names.slice(0, max - 1).join(', ')} og ${names.length - max + 1} til`;
}

/** Who has a thing, by household: «Emma og Erik», and with amounts «Emma 2 og Per 1». */
export function whoText(kit: EventKit, item: KitBringItem): string {
  const homes = new Map<string, { name: string; count: number }>();
  for (const w of item.who) {
    const h = homes.get(w.household);
    const home = kit.party?.households.find((x) => x.id === w.household);
    if (h) h.count += w.count;
    else homes.set(w.household, { name: home ? householdName(home, kit.me) : w.name, count: w.count });
  }
  const names = [...homes].sort(([a], [b]) => Number(b === kit.household) - Number(a === kit.household)).map(([, h]) => (item.amount > 1 && !item.open ? `${h.name} ${h.count}` : h.name));
  return joinHomes(names);
}

/** «To til er ledige»: of one somebody has a part of. */
export const restText = (b: KitBringItem): string | null => {
  const left = b.open ? 0 : b.amount - b.taken;
  return left > 0 ? `${upperFirst(numberWord(left))} til er ${left === 1 ? 'ledig' : 'ledige'}` : null;
};

/** How much of it is ours: «2 av 6 flasker», or «6 flasker» when it is all of it. Null for one single thing. */
export const ourAmount = (b: KitBringItem): string | null =>
  b.open || b.amount <= 1 || !b.ourCount ? null : b.ourCount >= b.amount ? amountText(b.amount, b.unit) : `${b.ourCount} av ${amountText(b.amount, b.unit)}`;

/** Under one of ours: what it is made of, then who else has it, and what is left of it or waits for an answer. */
export function ourLines(kit: EventKit, b: KitBringItem): string[] {
  const others = whoText(kit, { ...b, amount: 1, who: b.who.filter((w) => w.household !== kit.household) });
  const asked = askedNow(b);
  const waits = askedText({ ...b, asked: asked.filter((a) => a.household !== kit.household) });
  const rest = waits ? `Venter på svar fra ${waits}` : asked.length ? null : restText(b);
  return [b.note ?? (b.dish ? `Til ${b.dish.toLowerCase()}` : null), [others ? `Sammen med ${others}` : null, rest].filter(Boolean).join(' · ')].filter((l): l is string => !!l);
}

/** What somebody is called here, by their place in the event. */
export function memberName(kit: EventKit, id: string): string {
  return kit.people?.find((p) => p.memberId === id)?.name ?? kit.party?.people.find((p) => p.memberId === id)?.name ?? 'Noen';
}

/** What the organizer reads about those who lack something, one line for each kind of lack. `rest`: how many households are left out. */
export function missingLines(kit: EventKit, only?: TaskNeed[], max = 3): { lines: string[]; rest: number } {
  const groups = new Map<string, { needs: TaskNeed[]; names: string[]; homes: number }>();
  for (const h of missingHouseholds(kit, only)) {
    const key = [...h.needs].sort().join();
    const g = groups.get(key) ?? { needs: h.needs, names: [], homes: 0 };
    g.names.push(...h.memberIds.map((id) => memberName(kit, id)));
    g.homes += 1;
    groups.set(key, g);
  }
  const all = [...groups.values()];
  return { lines: all.slice(0, max).map((g) => `${shortNames(g.names)} ${missingLine(g.needs)}`), rest: all.slice(max).reduce((n, g) => n + g.homes, 0) };
}

/** When something goes out: «i dag kl. 14:30», «i morgen kl. 10», «på torsdag kl. 10», «3. januar kl. 10». */
export function whenText(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const day = toISODate(at);
  const days = Math.round((new Date(at).setHours(12, 0, 0, 0) - new Date(now).setHours(12, 0, 0, 0)) / 86_400_000);
  const time = `kl. ${at.getHours()}${at.getMinutes() ? `:${String(at.getMinutes()).padStart(2, '0')}` : ''}`;
  return `${days <= 0 ? 'i dag' : days === 1 ? 'i morgen' : days < 7 ? `på ${WEEKDAYS[weekday(day)]}` : formatDayMonth(day)} ${time}`;
}
