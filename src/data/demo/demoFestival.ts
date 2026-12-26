import type { FestivalWish } from '@/lib/festival';
import { companionName, dayName, fillText, MAX_COMPANIONS, MAX_FESTIVAL_DAYS, sameFirstName, seatParties, seatsFit } from '@/lib/festival';
import { namesText } from '@/lib/planning';
import { addDays, dateRange, daysBetween, formatDayMonth, toISODate } from '@/lib/dates';
import type { Repository } from '../repository';
import { friendlyError } from '../supabase/errors';
import type { AppNotification, CreateEventInput, EventMember, FestivalManage, FestivalSetup, FestivalView, GuestInvite, KitRef, PlannerEvent } from '../types';

/** What the festival needs from the demo repository (kept there to avoid a cycle). */
export type DemoFestivalDeps = {
  wait: (ms?: number) => Promise<void>;
  now: () => string;
  today: () => string;
  meId: () => string;
  signedIn: () => boolean;
  findEvent: (id: string) => PlannerEvent;
  kitResolve: (ref: KitRef) => { e: PlannerEvent; me: EventMember | undefined; org: boolean };
  createEvent: (input: CreateEventInput) => Promise<{ eventId: string; inviteToken: string; groupId?: string | null; guests: GuestInvite[] }>;
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
  hasPhone: (userId: string) => boolean;
  /** Works out who owes what again, without a message (the seat's own says it). */
  collect: (e: PlannerEvent) => void;
  /** Places were taken or came free: count again, and let the first in line in. */
  partyChanged: (e: PlannerEvent) => void;
};

type Day = { category: string | null; priceOre: number; seatsMin: number; seatsMax: number; deadline: string; bookedAt: string | null; tables: number | null; seats: number | null };
type Answer = { wish: FestivalWish | null; acceptedAt: string | null; order: number; seatOre: number | null; /** Signed up together with them. */ companions: string[] };

const first = (name: string) => name.split(' ')[0] || 'Gjest';
const kr = (ore: number) => String(Math.round(ore / 100));
const fail = (code: string): never => {
  throw new Error(friendlyError(code));
};

const heads = (a: Answer) => 1 + a.companions.length;
const tidy = (names: string[]) => {
  const out = names.map(companionName).filter(Boolean);
  return out.length > MAX_COMPANIONS ? fail('festival_too_many') : out;
};

/** Festival in the demo: the same rules as the database (20270103000001 and 20270103000002), kept in memory. */
export function createDemoFestival(d: DemoFestivalDeps) {
  /** event id → day → the tables on offer. */
  const open = new Map<string, Map<string, Day>>();
  /** member id → day → the answer. */
  const answers = new Map<string, Map<string, Answer>>();
  const table = new Map<string, boolean>();
  /** member id → who comes along with them. */
  const parties = new Map<string, string[]>();
  let order = 0;

  const tablesOf = (e: PlannerEvent) => open.get(e.id) ?? open.set(e.id, new Map()).get(e.id)!;
  const answersOf = (memberId: string) => answers.get(memberId) ?? answers.set(memberId, new Map()).get(memberId)!;
  const answer = (memberId: string, day: string): Answer => {
    const mine = answersOf(memberId);
    return mine.get(day) ?? mine.set(day, { wish: null, acceptedAt: null, order: 0, seatOre: null, companions: [] }).get(day)!;
  };
  const coming = (e: PlannerEvent) => e.members.filter((m) => m.status === 'attending');
  const signedUp = (e: PlannerEvent, day: string) =>
    coming(e)
      .map((m) => ({ m, a: answersOf(m.id).get(day) }))
      .filter((x): x is { m: EventMember; a: Answer } => !!x.a?.acceptedAt)
      .sort((x, y) => x.a.order - y.a.order);
  const headsOf = (list: { a: Answer }[]) => list.reduce((n, x) => n + heads(x.a), 0);
  const seatedOf = (e: PlannerEvent, day: string) => headsOf(signedUp(e, day).filter((x) => x.a.seatOre !== null));
  const partyOf = (memberId: string) => parties.get(memberId) ?? [];
  const along = (e: PlannerEvent) => e.members.reduce((n, m) => n + (m.status === 'attending' ? partyOf(m.id).length : 0), 0);
  /** Not past the limit of the plan (festival_places in the database). */
  const checkPlaces = (e: PlannerEvent, more: number) => {
    const taken = e.members.filter((m) => m.status !== 'declined' && (m.status === 'attending' || m.role === 'organizer' || m.isCohost)).length + along(e);
    if (more > 0 && e.maxParticipants && taken + more > e.maxParticipants) fail('festival_full');
  };
  const bound = (e: PlannerEvent, memberId: string, day?: string) =>
    [...answersOf(memberId)].some(([on, a]) => {
      const t = tablesOf(e).get(on);
      return (!day || day === on) && !!a.acceptedAt && !!t && (a.seatOre !== null || (!t.bookedAt && Date.parse(t.deadline) > Date.now() - 7 * 86_400_000));
    });
  const owner = (e: PlannerEvent) => first(e.organizer.name);
  const tell = (m: EventMember, e: PlannerEvent, title: string, body: string) => {
    if (m.userId && m.userId !== d.meId()) d.notify(m.userId, { type: 'event_updated', title, body, url: `/event/${e.id}` });
  };

  function settle(e: PlannerEvent, day: string): number {
    const t = tablesOf(e).get(day);
    let n = 0;
    if (t?.bookedAt) {
      const waiting = signedUp(e, day).filter((x) => x.a.seatOre === null);
      const got = seatParties(waiting.map((x) => heads(x.a)), (t.seats ?? 0) - seatedOf(e, day));
      waiting.forEach(({ m, a }, i) => {
        if (!got[i]) return;
        const count = heads(a);
        a.seatOre = t.priceOre * count;
        n += count;
        if (m.userId !== e.organizer.id) tell(m, e, `${count > 1 ? 'Dere' : 'Du'} har plass ved bordet ${dayName(day).toLowerCase()} 🎪`, `${e.title}. Du skylder ${owner(e)} ${kr(a.seatOre)} kr for ${count > 1 ? `${count} plasser` : 'plassen'}. Trykk for Vipps-nummeret.`);
      });
    }
    d.collect(e);
    return n;
  }

  /** No longer coming, or off the plan: the consent goes, and the seat goes to the next in line. */
  function left(e: PlannerEvent, memberId: string) {
    if (e.activityType !== 'festival') return;
    const seats = [...answersOf(memberId)].filter(([, a]) => a.seatOre !== null).map(([day]) => day);
    for (const a of answersOf(memberId).values()) Object.assign(a, { acceptedAt: null, seatOre: null });
    for (const day of seats) settle(e, day);
  }

  /** Called before someone changes their own answer: throws when they are bound. Returns what to do after. */
  function answering(e: PlannerEvent, m: EventMember, attending: boolean): () => void {
    if (e.activityType !== 'festival') return () => {};
    if (!attending && bound(e, m.id)) fail('festival_bound');
    return () => {
      if (m.status !== 'attending') left(e, m.id);
    };
  }

  /** For the payments: what each one owes for their seats, all days together. */
  const ticketsOf = (e: PlannerEvent) =>
    e.members
      .map((m) => {
        const seats = [...answersOf(m.id).values()].filter((a) => a.seatOre !== null);
        return { memberId: m.id, count: seats.reduce((s, a) => s + heads(a), 0), amountOre: seats.reduce((s, a) => s + (a.seatOre ?? 0), 0) };
      })
      .filter((t) => t.count);

  const mine = (eventId: string): PlannerEvent => {
    const e = d.findEvent(eventId);
    if (e.organizer.id !== d.meId()) fail('not_allowed');
    if (e.activityType !== 'festival') fail('festival_not_open');
    return e;
  };
  const daysOf = (e: PlannerEvent) => dateRange(e.selectedDate!, e.endDate ?? e.selectedDate!);

  const methods: Pick<Repository, 'createFestival' | 'getFestival' | 'festivalAnswer' | 'festivalJoin' | 'festivalLeave' | 'festivalManage'> = {
    async createFestival(input: CreateEventInput, f: FestivalSetup) {
      if (!d.signedIn()) fail('not_authenticated');
      if (f.endDate < f.startDate || daysBetween(f.startDate, f.endDate) >= MAX_FESTIVAL_DAYS) fail('festival_bad_days');
      if (f.endDate < d.today()) fail('festival_past');
      const out = await d.createEvent({ ...input, dateMode: 'fixed', optionDates: [], fixedDate: f.startDate });
      const e = d.findEvent(out.eventId);
      e.activityType = 'festival';
      e.activityDetails = { festival: JSON.parse(JSON.stringify(f.plan)) };
      e.endDate = f.endDate;
      e.guestsCanInvite = f.guestsCanInvite;
      if (f.place?.trim()) e.location = { name: f.place.trim().slice(0, 80) };
      return out;
    },

    async getFestival(ref) {
      await d.wait(140);
      let r: ReturnType<DemoFestivalDeps['kitResolve']>;
      try {
        r = d.kitResolve(ref);
      } catch {
        return null;
      }
      const { e, me, org } = r;
      if (e.activityType !== 'festival' || !e.selectedDate) return null;
      if (!ref.token && !me && !org) return null;
      const isOwner = d.signedIn() && e.organizer.id === d.meId();
      const people = coming(e);
      const out: FestivalView = {
        me: me?.id ?? null,
        myName: me ? first(me.person.name) : null,
        meAttending: me?.status === 'attending',
        owner: isOwner,
        organizer: org,
        organizerName: owner(e),
        payPhone: isOwner ? d.hasPhone(d.meId()) : null,
        wantsTable: me ? (table.get(me.id) ?? null) : null,
        tableYes: people.filter((m) => table.get(m.id) === true).reduce((n, m) => n + 1 + partyOf(m.id).length, 0),
        tableNo: people.filter((m) => table.get(m.id) === false).reduce((n, m) => n + 1 + partyOf(m.id).length, 0),
        attending: people.length,
        party: me ? partyOf(me.id) : [],
        along: people.reduce((n, m) => n + partyOf(m.id).length, 0),
        parties: me || org ? people.filter((m) => partyOf(m.id).length).map((m) => ({ memberId: m.id, name: first(m.person.name), names: partyOf(m.id) })) : [],
        onPlan: me || org ? e.members.filter((m) => m.id !== me?.id && m.status !== 'declined').map((m) => first(m.person.name)) : [],
        days: daysOf(e).map((day) => {
          const all = people.map((m) => ({ m, a: answersOf(m.id).get(day) })).filter((x): x is { m: EventMember; a: Answer } => !!x.a);
          const count = (w: FestivalWish) => all.filter((x) => x.a.wish === w).reduce((n, x) => n + 1 + partyOf(x.m.id).length, 0);
          const a = me ? answersOf(me.id).get(day) : undefined;
          const queue = signedUp(e, day).filter((x) => x.a.seatOre === null);
          const t = tablesOf(e).get(day);
          return {
            day,
            want: count('want'),
            can: count('can'),
            no: count('no'),
            joined: headsOf(all.filter((x) => x.a.acceptedAt)),
            seated: seatedOf(e, day),
            mine: a && me ? { wish: a.wish, acceptedAt: a.acceptedAt, seatOre: a.seatOre, companions: a.acceptedAt ? [...a.companions] : [], bound: bound(e, me.id, day), queue: a.acceptedAt && a.seatOre === null ? queue.findIndex((x) => x.m.id === me.id) + 1 : null } : null,
            tables: t ? { ...t } : null,
            people:
              me || org
                ? all
                    .sort((x, y) => (x.a.acceptedAt ? x.a.order : Infinity) - (y.a.acceptedAt ? y.a.order : Infinity) || Number(y.m.role === 'organizer') - Number(x.m.role === 'organizer') || 0)
                    .map(({ m, a: b }) => ({ memberId: m.id, name: first(m.person.name), wish: b.wish, accepted: !!b.acceptedAt, seat: b.seatOre !== null, companions: b.acceptedAt ? [...b.companions] : [], party: partyOf(m.id) }))
                : null,
          };
        }),
      };
      return out;
    },

    async festivalAnswer(ref, input) {
      await d.wait(180);
      const { e, me } = d.kitResolve(ref);
      if (!me || (me.status !== 'attending' && me.status !== 'waitlisted')) return fail('rsvp_first');
      const days = daysOf(e);
      for (const [day, wish] of Object.entries(input.days)) {
        if (!days.includes(day)) fail('festival_bad_answer');
        if (wish === 'no' && answersOf(me.id).get(day)?.acceptedAt) fail('festival_bound');
      }
      if (input.table === false && days.some((day) => answersOf(me.id).get(day)?.acceptedAt)) fail('festival_bound');
      const party = input.party ? tidy(input.party) : null;
      if (party && days.some((day) => answersOf(me.id).get(day)?.acceptedAt && answer(me.id, day).companions.some((c) => partyOf(me.id).includes(c) && !party.includes(c)))) fail('festival_party_at_table');
      if (party) checkPlaces(e, party.length - partyOf(me.id).length);
      for (const [day, wish] of Object.entries(input.days)) answer(me.id, day).wish = wish;
      if (input.table !== null) table.set(me.id, input.table);
      if (party) {
        parties.set(me.id, party);
        d.partyChanged(e);
      }
    },

    async festivalJoin(ref, day, priceOre, companions) {
      await d.wait(220);
      const { e, me } = d.kitResolve(ref);
      if (!me || me.status !== 'attending') return fail('rsvp_first');
      const t = tablesOf(e).get(day);
      if (!t) return fail('festival_not_open');
      const a = answer(me.id, day);
      const names = tidy(companions);
      const more = names.length + 1 - (a.acceptedAt ? heads(a) : 0);
      if (more || names.join('\n') !== a.companions.join('\n')) {
        if (more > 0) {
          if (!t.bookedAt && Date.parse(t.deadline) < Date.now()) fail('festival_deadline');
          if (priceOre !== t.priceOre) fail('festival_price_changed');
        } else if (more < 0 && bound(e, me.id, day)) fail('festival_bound');
        const others = e.members.filter((m) => m.id !== me.id && m.status !== 'declined').map((m) => m.person.name);
        const party = [...partyOf(me.id), ...names.filter((n) => !partyOf(me.id).includes(n) && !sameFirstName(n, others))].slice(0, MAX_COMPANIONS);
        checkPlaces(e, party.length - partyOf(me.id).length);
        if (!a.acceptedAt) Object.assign(a, { acceptedAt: d.now(), order: ++order, wish: a.wish === 'can' ? 'can' : 'want', companions: names });
        else if (a.seatOre !== null) {
          if (more > (t.seats ?? 0) - seatedOf(e, day)) fail('festival_no_room');
          Object.assign(a, { companions: names, seatOre: t.priceOre * (1 + names.length) });
        } else Object.assign(a, { companions: names }, more > 0 ? { acceptedAt: d.now(), order: ++order } : null);
        table.set(me.id, true);
        parties.set(me.id, party);
        d.partyChanged(e);
        if (t.bookedAt) settle(e, day);
        if (more > 0 && me.userId !== e.organizer.id) {
          const who = namesText([first(me.person.name), ...names]);
          const fill = fillText(headsOf(signedUp(e, day)), { min: t.seatsMin, max: t.seatsMax });
          d.notify(e.organizer.id, { type: 'response_received', title: `${who} er med på bord ${dayName(day).toLowerCase()}`, body: a.seatOre !== null ? `Fikk ${more === 1 ? 'en ledig plass' : `${more} ledige plasser`}. ${first(me.person.name)} skylder deg ${kr(a.seatOre)} kr.` : t.bookedAt ? `Det er ikke plass nå, så ${who} står på venteliste.` : `${fill.headline}.`, url: `/event/${e.id}` });
        }
      }
      return a.seatOre !== null ? 'seat' : t.bookedAt ? 'queue' : 'joined';
    },

    async festivalLeave(ref, day) {
      await d.wait(180);
      const { e, me } = d.kitResolve(ref);
      if (!me) return fail('rsvp_first');
      if (bound(e, me.id, day)) fail('festival_bound');
      answer(me.id, day).acceptedAt = null;
    },

    async festivalManage(eventId, input: FestivalManage) {
      await d.wait(260);
      const e = mine(eventId);
      const { day } = input;
      const on = dayName(day).toLowerCase();
      const t = tablesOf(e).get(day);
      const list = signedUp(e, day);
      if (input.action === 'open') {
        if (!daysOf(e).includes(day) || day < d.today()) fail('festival_bad_days');
        if (!(input.priceOre >= 100 && input.priceOre <= 10_000_000)) fail('festival_bad_price');
        if (input.seatsMin < 1 || input.seatsMax < input.seatsMin || input.seatsMax > 30) fail('festival_bad_seats');
        if (Date.parse(input.deadline) < Date.now() || toISODate(new Date(input.deadline)) > day) fail('festival_bad_deadline');
        if (t?.bookedAt) fail('festival_booked');
        const until = formatDayMonth(toISODate(new Date(input.deadline)));
        if (t && (t.priceOre !== input.priceOre || t.category !== input.category)) {
          for (const { m, a } of list) {
            a.acceptedAt = null;
            tell(m, e, `Bordet ${on} er endret: ${kr(input.priceOre)} kr per person`, `Du er ikke bindende påmeldt lenger. Meld deg på igjen innen ${until} om du vil ha plass.`);
          }
        } else if (!t) {
          for (const m of coming(e)) if (answersOf(m.id).get(day)?.wish !== 'no' && table.get(m.id) !== false) tell(m, e, `Bord ${on}: ${kr(input.priceOre)} kr per person`, `${e.title}. Meld deg på innen ${until} om du vil ha plass. Det er bindende.`);
        }
        tablesOf(e).set(day, { category: input.category, priceOre: input.priceOre, seatsMin: input.seatsMin, seatsMax: input.seatsMax, deadline: input.deadline, bookedAt: null, tables: null, seats: null });
        return 0;
      }
      if (!t) return input.action === 'close' ? 0 : fail('festival_not_open');
      if (input.action === 'close') {
        if (t.bookedAt) fail('festival_booked');
        for (const { m, a } of list) {
          a.acceptedAt = null;
          tell(m, e, `Det blir ikke bord ${on}`, `${e.title}. Du er ikke bindende påmeldt lenger, og skylder ingenting for det.`);
        }
        tablesOf(e).delete(day);
        return 0;
      }
      if (input.action === 'book') {
        if (!d.hasPhone(d.meId())) fail('phone_required');
        if (!seatsFit(input.seats, input.tables, { min: t.seatsMin, max: t.seatsMax })) fail('festival_bad_seats');
        if (input.seats < seatedOf(e, day)) fail('festival_seats_taken');
        const fresh = !t.bookedAt;
        Object.assign(t, { bookedAt: t.bookedAt ?? d.now(), tables: input.tables, seats: input.seats });
        const n = settle(e, day);
        if (fresh) for (const { m, a } of list) {
          if (a.seatOre !== null) continue;
          if (heads(a) > 1) tell(m, e, `Dere står på venteliste til bordet ${on}`, `${e.title}. Det var ikke plass til alle ${heads(a)}. Dere skylder ingenting nå. Blir det plass til dere, får du beskjed.`);
          else tell(m, e, `Du står på venteliste til bordet ${on}`, `${e.title}. Du skylder ingenting nå. Blir en plass ledig, får du den og beskjed om det.`);
        }
        return n;
      }
      if (input.action === 'unbook') {
        for (const { m, a } of list) {
          if (a.seatOre === null) continue;
          a.seatOre = null;
          tell(m, e, `Bordet ${on} er ikke bestilt likevel`, `${e.title}. Du skylder ikke noe for plassen nå, men er fortsatt påmeldt.`);
        }
        Object.assign(t, { bookedAt: null, tables: null, seats: null });
        d.collect(e);
        return 0;
      }
      if (input.action === 'release') {
        const a = answersOf(input.memberId).get(day);
        const m = e.members.find((x) => x.id === input.memberId);
        if (!a?.acceptedAt || !m) return 0;
        const had = a.seatOre !== null;
        const one = input.companion;
        const who = one ?? (a.companions.length ? 'Dere' : 'Du');
        if (one) {
          const i = a.companions.indexOf(one);
          if (i < 0) return 0;
          a.companions = a.companions.filter((_, j) => j !== i);
          if (had) a.seatOre = t.priceOre * heads(a);
        } else Object.assign(a, { acceptedAt: null, seatOre: null, companions: [] });
        tell(m, e, `${who} er meldt av bordet ${on}`, `${e.title}${had ? '. Har du betalt for plassen, ser du i planen hva du har til gode.' : one ? '. Du er fortsatt påmeldt.' : '. Du skylder ingenting.'}`);
        if (had || one) settle(e, day);
        return 0;
      }
      const free = (t.seats ?? 0) - seatedOf(e, day);
      if (day < d.today() || (t.bookedAt ? free < 1 : Date.parse(t.deadline) < Date.now())) fail('festival_not_open');
      const why = !t.bookedAt ? 'Meld deg på før fristen går ut.' : free === 1 ? 'Bordet er bestilt, og én plass er ledig.' : `Bordet er bestilt, og ${free} plasser er ledige.`;
      const missing = coming(e).filter((m) => m.userId && m.userId !== d.meId() && !answersOf(m.id).get(day)?.acceptedAt && answersOf(m.id).get(day)?.wish !== 'no' && table.get(m.id) !== false);
      for (const m of missing) tell(m, e, `Vil du ha plass ved bordet ${on}?`, `${e.title}. ${kr(t.priceOre)} kr per person. ${why}`);
      return missing.length;
    },
  };

  /** A festival already under way, for the demo: who can when, and a table on offer. */
  function seed(e: PlannerEvent, s: { wishes: Record<string, (FestivalWish | null)[]>; table: Record<string, boolean>; party?: Record<string, string[]>; open?: { day: string; category: string; priceOre: number; joined: string[] } }) {
    const days = daysOf(e);
    for (const [id, list] of Object.entries(s.wishes)) list.forEach((wish, i) => wish && days[i] && (answer(id, days[i]).wish = wish));
    for (const [id, yes] of Object.entries(s.table)) table.set(id, yes);
    for (const [id, names] of Object.entries(s.party ?? {})) parties.set(id, names);
    if (s.open) {
      const deadline = new Date(`${addDays(d.today(), 14)}T20:00:00`).toISOString();
      tablesOf(e).set(s.open.day, { category: s.open.category, priceOre: s.open.priceOre, seatsMin: 8, seatsMax: 10, deadline, bookedAt: null, tables: null, seats: null });
      for (const id of s.open.joined) Object.assign(answer(id, s.open.day), { acceptedAt: d.now(), order: ++order, companions: [...partyOf(id)] });
    }
  }

  return { methods, answering, left, ticketsOf, along, hasTables: (e: PlannerEvent) => !!open.get(e.id)?.size, seed };
}
