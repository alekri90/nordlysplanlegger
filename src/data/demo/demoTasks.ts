import type { Repository } from '../repository';
import type { AppNotification, BringCategory, EventMember, KitTasks, PlannerEvent, RemindResult, TaskNeed } from '../types';

import type { DemoParty } from './demoTrip';

/** Activity kits: diets, the list, rides, poker (in memory, per event). */
export type DemoKit = {
  diets: Map<string, string>;
  /** Those who answered «Ingen». */
  noDiet: Set<string>;
  bring: DemoBring[];
  rides: { id: string; driverId: string; seats: number; from: string | null; passengers: string[] }[];
  poker: Map<string, { buyIns: number; cashOutOre: number | null }>;
  /** Households: member → who they come with (a shared id), adults without an invitation, children. */
  party: Map<string, DemoParty>;
  /** event_task_settings. */
  tasks: { remind: boolean; changedAt: string | null; toldAt: string | null };
};
export type DemoBring = {
  id: string;
  label: string;
  note?: string | null;
  claimedBy: string | null;
  addedBy: string | null;
  category?: BringCategory | null;
  amount?: number;
  unit?: string | null;
  /** Parts of a thing with an amount: member → count. */
  claims?: Map<string, number>;
  /** Questions: member → waiting or said no. */
  asks?: Map<string, { note: string | null; by: string | null; declined: boolean }>;
  /** Given to these by the organizer, not picked. */
  given?: Set<string>;
  /** Anyone can bring some: each one who brings is a claim of 1. */
  open?: boolean;
  dish?: string | null;
};

export const newKit = (): DemoKit => ({ diets: new Map(), noDiet: new Set(), bring: [], rides: [], poker: new Map(), party: new Map(), tasks: { remind: true, changedAt: null, toldAt: null } });

/** Everyone who has it, or a part of it. */
export const bringShares = (b: DemoBring): [string, number][] => (b.open || (b.amount ?? 1) > 1 ? [...(b.claims ?? new Map())] : b.claimedBy ? [[b.claimedBy, 1]] : []);
export const bringTaken = (b: DemoBring) => bringShares(b).reduce((a, [, c]) => a + c, 0);
export const bringFull = (b: DemoBring) => !b.open && bringTaken(b) >= (b.amount ?? 1);
const bringFree = (b: DemoBring) => !b.open && !bringFull(b) && ![...(b.asks ?? new Map()).values()].some((a) => !a.declined);
const bringText = (b: DemoBring, count: number) => (!b.open && (b.amount ?? 1) > 1 ? `${count}${b.unit ? ` ${b.unit}` : ''} ${b.label.toLowerCase()}` : b.label.toLowerCase());

/** Take a share (0 takes it back); asks for it are done once it is full (mirrors bring_set_share). */
export function bringSetShare(b: DemoBring, member: string, count: number) {
  if (b.open) {
    const claims = (b.claims ??= new Map());
    if (count > 0) claims.set(member, 1);
    else claims.delete(member);
  } else if ((b.amount ?? 1) <= 1) {
    if (count > 0) {
      if (b.claimedBy && b.claimedBy !== member) throw new Error('taken');
      b.claimedBy = member;
    } else if (b.claimedBy === member) b.claimedBy = null;
  } else {
    const claims = (b.claims ??= new Map());
    const others = [...claims].filter(([m]) => m !== member).reduce((a, [, c]) => a + c, 0);
    if (count > 0 && others + count > (b.amount ?? 1)) throw new Error('taken');
    if (count <= 0) claims.delete(member);
    else claims.set(member, count);
  }
  if (count <= 0) b.given?.delete(member);
  if (count > 0) {
    b.asks?.delete(member);
    if (bringFull(b)) for (const [m, a] of [...(b.asks ?? new Map())]) if (!a.declined) b.asks!.delete(m);
  }
}

export type DemoTasksDeps = {
  wait: (ms?: number) => Promise<void>;
  now: () => string;
  meId: () => string;
  signedIn: () => boolean;
  findEvent: (id: string) => PlannerEvent;
  kitOf: (eventId: string) => DemoKit;
  first: (e: PlannerEvent, memberId: string | null) => string;
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
  getsPush: (m: EventMember) => boolean;
  /** An open vote on the plan that none of these has answered. */
  voteWaits: (eventId: string, members: string[]) => boolean;
  /** «Minn på» as it was: before a date, and on a holiday trip. */
  remindPending: (eventId: string) => Promise<RemindResult>;
};

const HOLIDAYS = ['christmas_eve', 'new_year'];
const TWELVE_HOURS = 12 * 3600_000;

/** Giving things away, telling about the list and following up (mirrors 20270108000001_event_tasks.sql; no jobs here). */
export function createDemoTasks(d: DemoTasksDeps) {
  /** When each member was last told about a list, and reminded by hand: «event/kind/member» → time. */
  const last = new Map<string, number>();

  const houseOf = (k: DemoKit, id: string) => k.party.get(id)?.household ?? id;
  const isGuest = (m: EventMember) => m.role === 'guest' && !m.isCohost;
  const partOn = (e: PlannerEvent, part: 'bring' | 'diet') =>
    HOLIDAYS.includes(e.activityType ?? '') ? (e.activityDetails?.blocks?.includes(part) ?? true) : part === 'bring' || ['dinner', 'potluck'].includes(e.activityType ?? '');
  const organizes = (e: PlannerEvent) => d.signedIn() && (e.organizer.id === d.meId() || e.members.some((m) => m.userId === d.meId() && m.isCohost));
  const mustBeAhead = (e: PlannerEvent) => {
    if (e.status === 'cancelled') throw new Error('event_cancelled');
    if (e.status === 'completed') throw new Error('event_closed');
  };
  const freeOn = (e: PlannerEvent, k: DemoKit) => (partOn(e, 'bring') ? k.bring.filter(bringFree) : []);

  /** What each person still has to answer (event_missing). */
  function missingOf(e: PlannerEvent): { m: EventMember; household: string; needs: TaskNeed[] }[] {
    if (e.status !== 'date_selected' && e.status !== 'confirmed') return [];
    const k = d.kitOf(e.id);
    const holiday = HOLIDAYS.includes(e.activityType ?? '');
    const own = ['trip', 'festival'].includes(e.activityType ?? '');
    const live = e.members.filter((m) => m.status !== 'declined' && m.status !== 'waitlisted');
    const host = e.members.find((m) => m.userId === e.organizer.id);
    const hostHouse = host ? houseOf(k, host.id) : null;
    const free = freeOn(e, k).length;
    return live.flatMap((m) => {
      const household = houseOf(k, m.id);
      const together = live.filter((x) => houseOf(k, x.id) === household).map((x) => x.id);
      const coming = m.status === 'attending';
      const needs: TaskNeed[] = [];
      if (isGuest(m) && (m.status === 'invited' || m.status === 'opened') && e.activityType !== 'trip') needs.push('rsvp');
      if (partOn(e, 'bring') && k.bring.some((b) => b.asks?.has(m.id) && !b.asks.get(m.id)!.declined)) needs.push('asked');
      if (coming && free && household !== hostHouse && !k.bring.some((b) => bringShares(b).some(([x]) => together.includes(x)))) needs.push('tasks');
      if (coming && holiday && !together.some((x) => k.party.get(x)?.set)) needs.push('party');
      if (coming && !own && d.voteWaits(e.id, together)) needs.push('polls');
      if (coming && partOn(e, 'diet') && household !== hostHouse && !together.some((x) => k.diets.has(x) || k.noDiet.has(x))) needs.push('diet');
      return needs.length ? [{ m, household, needs }] : [];
    });
  }

  const people = (sent: EventMember[], all: EventMember[]): RemindResult => ({
    sent: sent.filter((m) => m.userId).length,
    withoutAccount: all.filter((m) => !m.userId).length,
    reached: sent.filter(d.getsPush).map((m) => m.id),
    recent: all.filter((m) => d.getsPush(m) && !sent.includes(m)).map((m) => m.id),
    unreached: all.filter((m) => !d.getsPush(m)).map((m) => m.id),
  });
  const notLately = (e: PlannerEvent, kind: string, ms: EventMember[]) => ms.filter((m) => m.userId && Date.now() - (last.get(`${e.id}/${kind}/${m.id}`) ?? 0) > TWELVE_HOURS);
  const remember = (e: PlannerEvent, kind: string, ms: EventMember[]) => ms.forEach((m) => last.set(`${e.id}/${kind}/${m.id}`, Date.now()));

  const methods: Pick<Repository, 'kitBringGive' | 'kitTell' | 'kitRemind' | 'kitSetRemind'> = {
    async kitBringGive(eventId, gifts) {
      await d.wait(200);
      const e = d.findEvent(eventId);
      if (!organizes(e)) throw new Error('not_organizer');
      mustBeAhead(e);
      const k = d.kitOf(eventId);
      const skipped: string[] = [];
      const given: { household: string; member: EventMember; text: string }[] = [];
      for (const g of gifts) {
        const b = k.bring.find((x) => x.id === g.itemId);
        if (!b) continue;
        const m = e.members.find((x) => x.id === g.memberId && x.status === 'attending');
        const mine = m ? (bringShares(b).find(([x]) => x === m.id)?.[1] ?? 0) : 0;
        const left = b.open ? 1 - mine : (b.amount ?? 1) - bringTaken(b);
        if (!m || (left <= 0 && !mine)) skipped.push(b.id);
        if (!m || left <= 0) continue;
        bringSetShare(b, m.id, mine + left);
        (b.given ??= new Set()).add(m.id);
        given.push({ household: houseOf(k, m.id), member: m, text: bringText(b, left) });
      }
      const homes = [...new Set(given.map((g) => g.household))];
      const mine = e.members.find((m) => m.userId === d.meId());
      const inHome = (h: string) => e.members.filter((m) => m.status === 'attending' && houseOf(k, m.id) === h);
      const others = homes.filter((h) => !mine || h !== houseOf(k, mine.id));
      for (const h of others)
        for (const m of inHome(h)) {
          const texts = given.filter((g) => g.household === h).map((g) => g.text);
          if (m.userId) d.notify(m.userId, { type: 'event_updated', kind: 'bring_given', title: `Du har fått ${texts.length === 1 ? 'én' : texts.length} ting`, body: `${e.title}: ${texts.join(', ')}. Si fra hvis det ikke passer.`, url: `/event/${e.id}?fane=oppgaver` });
        }
      return { given: given.length, skipped, unreached: others.filter((h) => !inHome(h).some(d.getsPush)).map((h) => given.find((g) => g.household === h)!.member.id) };
    },

    async kitTell(eventId) {
      await d.wait(200);
      const e = d.findEvent(eventId);
      if (!organizes(e)) throw new Error('not_organizer');
      mustBeAhead(e);
      const k = d.kitOf(eventId);
      const free = freeOn(e, k).length;
      if (!free) throw new Error('nothing_free');
      const all = e.members.filter((m) => isGuest(m) && m.status === 'attending');
      if (!all.length) throw new Error('no_one');
      const sent = notLately(e, 'list', all);
      for (const m of sent) d.notify(m.userId!, { type: 'event_updated', kind: 'tasks_open', title: `${e.organizer.name.split(' ')[0]} har lagt ut lista`, body: `${e.title}: velg noe du tar. ${free} ting er ${free === 1 ? 'ledig' : 'ledige'}.`, url: `/event/${e.id}?fane=oppgaver` });
      remember(e, 'list', sent);
      if (sent.length) k.tasks.toldAt = d.now();
      return people(sent, all);
    },

    async kitRemind(eventId) {
      const e = d.findEvent(eventId);
      if (!organizes(e)) throw new Error('not_organizer');
      if ((e.status !== 'date_selected' && e.status !== 'confirmed') || e.activityType === 'trip') return d.remindPending(eventId);
      await d.wait(200);
      const all = missingOf(e).map((x) => x.m).filter(isGuest);
      const sent = notLately(e, 'remind', all);
      for (const m of sent) d.notify(m.userId!, { type: 'reminder_respond', kind: 'manual_reminder', title: `${e.organizer.name.split(' ')[0]} venter på svaret ditt`, body: e.title, url: `/event/${e.id}` });
      remember(e, 'remind', sent);
      return people(sent, all);
    },

    async kitSetRemind(eventId, on) {
      await d.wait(120);
      if (!organizes(d.findEvent(eventId))) throw new Error('not_organizer');
      d.kitOf(eventId).tasks.remind = on;
    },
  };

  return {
    methods,

    waiting: (e: PlannerEvent, member: string | undefined): TaskNeed[] => missingOf(e).find((x) => x.m.id === member)?.needs ?? [],

    /** The organizer's part of the kit. */
    status(e: PlannerEvent): KitTasks {
      const k = d.kitOf(e.id);
      const missing = missingOf(e).filter((x) => isGuest(x.m));
      const { remind, changedAt, toldAt } = k.tasks;
      const coming = e.members.filter((m) => m.status === 'attending');
      const news = !!freeOn(e, k).length && !!changedAt && changedAt > (toldAt ?? '') && coming.some((m) => isGuest(m) && (m.respondedAt ?? e.createdAt) < changedAt);
      const next = new Date();
      next.setDate(next.getDate() + 1);
      next.setHours(10, 0, 0, 0);
      const lastDay = e.selectedDate ? new Date(`${e.selectedDate}T00:00:00`) : null;
      lastDay?.setDate(lastDay.getDate() - 1);
      const goesOut = remind && !['trip', 'festival'].includes(e.activityType ?? '') && !!lastDay && next < lastDay && missing.some((x) => x.m.userId);
      return {
        remind,
        nextReminder: goesOut ? next.toISOString() : null,
        toldAt,
        // The first time by itself, half an hour after the last addition.
        tellsAt: news && !toldAt && changedAt ? new Date(new Date(changedAt).getTime() + 30 * 60_000).toISOString() : null,
        news,
        missing: missing.map((x) => ({ memberId: x.m.id, household: x.household, needs: x.needs })),
        unreached: [...new Set(coming.map((m) => houseOf(k, m.id)))].filter((h) => !coming.some((m) => houseOf(k, m.id) === h && d.getsPush(m))),
      };
    },

    /** The households that have a thing. */
    who(e: PlannerEvent, b: DemoBring) {
      const k = d.kitOf(e.id);
      const homes = new Map<string, { member: string; count: number }>();
      for (const [m, count] of bringShares(b)) {
        const h = houseOf(k, m);
        homes.set(h, { member: homes.get(h)?.member ?? m, count: (homes.get(h)?.count ?? 0) + count });
      }
      return [...homes].map(([household, x]) => {
        const names = e.members.filter((m) => m.status === 'attending' && houseOf(k, m.id) === household).map((m) => d.first(e, m.id));
        return { household, memberId: x.member, name: names.length ? names.join(' og ') : d.first(e, x.member), count: x.count };
      });
    },

    /** «Kan ikke» and «Vi kan ikke likevel»: mine, else what those I come with have; the organizer can take back anything. */
    giveBack(e: PlannerEvent, b: DemoBring, me: EventMember | undefined, org: boolean) {
      const k = d.kitOf(e.id);
      const has = bringShares(b).map(([m]) => m);
      const ours = me ? has.filter((m) => houseOf(k, m) === houseOf(k, me.id)) : [];
      const whose = me && has.includes(me.id) ? [me.id] : ours.length ? ours : org ? has : [];
      if (!whose.length && has.length) throw new Error('not_allowed');
      for (const m of whose) {
        if (b.given?.has(m) && ours.includes(m) && !org) {
          (b.asks ??= new Map()).set(m, { note: null, by: d.first(e, null), declined: true });
          d.notify(e.organizer.id, { type: 'event_updated', kind: 'bring_answer', title: `${d.first(e, me!.id)} kan ikke: ${b.label.toLowerCase()}`, body: `${e.title} · Den er ledig igjen.`, url: `/event/${e.id}?fane=oppgaver` });
        }
        bringSetShare(b, m, 0);
      }
    },

    /** Less than they were given: remembered, and the organizer hears. */
    takesLess(e: PlannerEvent, b: DemoBring, me: EventMember, had: number, count: number) {
      if (!b.given?.has(me.id) || count >= had || organizes(e)) return;
      (b.asks ??= new Map()).set(me.id, { note: null, by: d.first(e, null), declined: true });
      d.notify(e.organizer.id, { type: 'event_updated', kind: 'bring_answer', title: `${d.first(e, me.id)} tar ikke alt: ${b.label.toLowerCase()}`, body: `${e.title} · Resten er ledig igjen.`, url: `/event/${e.id}?fane=oppgaver` });
    },

    /** Somebody isn't coming after all: their things go to those they were to come with, or are free again. */
    release(e: PlannerEvent, m: EventMember) {
      const k = d.kitOf(e.id);
      const home = k.party.get(m.id)?.household;
      const other = home ? e.members.find((x) => x.id !== m.id && x.status === 'attending' && k.party.get(x.id)?.household === home) : undefined;
      for (const b of k.bring) {
        const mine = bringShares(b).find(([x]) => x === m.id)?.[1];
        if (b.asks?.get(m.id)?.declined === false) b.asks.delete(m.id);
        if (!mine) continue;
        const theirs = other ? (bringShares(b).find(([x]) => x === other.id)?.[1] ?? 0) : 0;
        const given = b.given?.has(m.id);
        bringSetShare(b, m.id, 0);
        if (other) bringSetShare(b, other.id, b.open ? 1 : theirs + mine);
        if (other && given) (b.given ??= new Set()).add(other.id);
      }
    },
  };
}
