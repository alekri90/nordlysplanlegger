import type { FestivalTableChoice, FestivalWish } from '@/lib/festival';
import { companionName, dayName, daysText, fillTables, fillText, MAX_COMPANIONS, MAX_FESTIVAL_DAYS, sameFirstName, seatParties, seatsFit, SIGNUP_DAYS, tableDeadline, voteResult } from '@/lib/festival';
import { followingDays } from '@/lib/festivalChoices';
import { namesText } from '@/lib/planning';
import { dateRange, daysBetween, formatDayMonth, toISODate } from '@/lib/dates';
import type { Repository } from '../repository';
import { friendlyError } from '../supabase/errors';
import type { AppNotification, CreateEventInput, EventMember, FestivalChoices, FestivalManage, FestivalPreAction, FestivalSetup, FestivalView, GuestInvite, KitRef, PlannerEvent } from '../types';

/** What the festival needs from the demo repository (kept there to avoid a cycle). */
export type DemoFestivalDeps = {
  wait: (ms?: number) => Promise<void>;
  now: () => string;
  today: () => string;
  meId: () => string;
  signedIn: () => boolean;
  findEvent: (id: string) => PlannerEvent;
  /** The plan somebody's row is on. */
  eventOf: (memberId: string) => PlannerEvent | undefined;
  kitResolve: (ref: KitRef) => { e: PlannerEvent; me: EventMember | undefined; org: boolean };
  createEvent: (input: CreateEventInput) => Promise<{ eventId: string; inviteToken: string; groupId?: string | null; guests: GuestInvite[] }>;
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
  hasPhone: (userId: string) => boolean;
  /** Works out who owes what again, without a message (the seat's own says it). */
  collect: (e: PlannerEvent) => void;
  /** Something else is shared in the plan: then the usual message says what it all comes to. */
  shares: (e: PlannerEvent) => boolean;
  /** Places were taken or came free: count again, and let the first in line in. */
  partyChanged: (e: PlannerEvent) => void;
  /** «Hvor skal vi ha vorspiel?», an ordinary poll. */
  polls: {
    ask: (e: PlannerEvent, question: string, options: string[]) => Promise<string>;
    state: (pollId: string) => { open: boolean; winner: string | null } | null;
    /** Decided without the vote. */
    decide: (pollId: string, label: string) => void;
    remove: (pollId: string) => void;
  };
};

type Pre = { time: string | null; place: string | null; address: string | null; pollId: string | null };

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

/** What was chosen, and how long the festival lasts. `asked`: the vote is over without an answer, and the owner knows. */
type Setup = FestivalChoices & { first: string; last: string; asked?: boolean };

/** Festival in the demo: the same rules as the database (20270103000001 to 20270103000004), kept in memory. */
export function createDemoFestival(d: DemoFestivalDeps) {
  /** event id → day → the tables on offer. */
  const open = new Map<string, Map<string, Day>>();
  /** member id → day → the answer. */
  const answers = new Map<string, Map<string, Answer>>();
  const table = new Map<string, boolean>();
  /** event id → what was chosen. */
  const setups = new Map<string, Setup>();
  /** member id → who comes along with them. */
  const parties = new Map<string, string[]>();
  /** event id → day → the vorspiel, and member id → day → coming to it. */
  const pres = new Map<string, Map<string, Pre>>();
  const preAnswers = new Map<string, Map<string, boolean>>();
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
  const placesOf = (e: PlannerEvent) => e.members.filter((m) => m.status !== 'declined' && (m.status === 'attending' || m.role === 'organizer' || m.isCohost)).length + along(e);
  /** Not past the limit of the plan (festival_places in the database). */
  const checkPlaces = (e: PlannerEvent, more: number) => {
    if (more > 0 && e.maxParticipants && placesOf(e) + more > e.maxParticipants) fail('festival_full');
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

  const setupOf = (e: PlannerEvent): Setup =>
    setups.get(e.id) ??
    setups.set(e.id, { first: e.selectedDate!, last: e.endDate ?? e.selectedDate!, decided: null, voteUntil: null, table: null, signupDays: SIGNUP_DAYS, maxTables: null, collectEarly: false, pre: false }).get(e.id)!;
  /** Is money collected as soon as a table is full? Only when there is a number to pay to. */
  const collects = (e: PlannerEvent) => setupOf(e).collectEarly && d.hasPhone(e.organizer.id);

  function settle(e: PlannerEvent, day: string): number {
    const t = tablesOf(e).get(day);
    let n = 0;
    if (t && (t.bookedAt || collects(e))) {
      const list = signedUp(e, day);
      const waiting = list.filter((x) => x.a.seatOre === null);
      const seats = t.bookedAt ? (t.seats ?? 0) : fillTables(headsOf(list), { min: t.seatsMin, max: t.seatsMax }, setupOf(e).maxTables).seated;
      const got = seatParties(waiting.map((x) => heads(x.a)), seats - seatedOf(e, day));
      waiting.forEach(({ m, a }, i) => {
        if (!got[i]) return;
        const count = heads(a);
        a.seatOre = t.priceOre * count;
        n += count;
        if (m.userId !== e.organizer.id) tell(m, e, `${count > 1 ? 'Dere' : 'Du'} har plass ved bordet ${dayName(day).toLowerCase()} 🎪`, `${e.title}.${t.bookedAt ? '' : ' Bordet er fullt.'}${d.shares(e) ? '' : ` Du skylder ${owner(e)} ${kr(a.seatOre)} kr for ${count > 1 ? `${count} plasser` : 'plassen'}. Trykk for Vipps-nummeret.`}`);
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
  const presOf = (e: PlannerEvent) => pres.get(e.id) ?? pres.set(e.id, new Map()).get(e.id)!;
  const prePlace = (p: Pre) => p.place ?? (p.pollId ? (d.polls.state(p.pollId)?.winner ?? null) : null);
  const preAnswersOf = (memberId: string) => preAnswers.get(memberId) ?? preAnswers.set(memberId, new Map()).get(memberId)!;
  const daysOf = (e: PlannerEvent) => dateRange(setupOf(e).first, setupOf(e).last);

  /** The tables on the days the gang goes, of the kind that was chosen, where there are none yet. */
  function putOut(e: PlannerEvent): string[] {
    const s = setupOf(e);
    if (!s.table || !s.decided || (e.activityDetails?.festival as { noTables?: boolean } | undefined)?.noTables) return [];
    return s.decided.filter((day) => {
      const deadline = tableDeadline(day, s.signupDays);
      if (!deadline || tablesOf(e).has(day)) return false;
      tablesOf(e).set(day, { ...s.table!, deadline, bookedAt: null, tables: null, seats: null });
      return true;
    });
  }
  /** Tables for a day, new or changed. With another price or kind, those who had signed up are asked again. */
  function openDay(e: PlannerEvent, day: string, choice: FestivalTableChoice, deadline: string) {
    const on = dayName(day).toLowerCase();
    const t = tablesOf(e).get(day);
    const until = formatDayMonth(toISODate(new Date(deadline)));
    if (t && (t.priceOre !== choice.priceOre || t.category !== choice.category)) {
      for (const { m, a } of signedUp(e, day)) {
        Object.assign(a, { acceptedAt: null, seatOre: null });
        tell(m, e, `Bordet ${on} er endret: ${kr(choice.priceOre)} kr per person`, `Du er ikke bindende påmeldt lenger. Meld deg på igjen innen ${until} om du vil ha plass.`);
      }
    } else if (!t) {
      for (const m of coming(e)) if (answersOf(m.id).get(day)?.wish !== 'no' && table.get(m.id) !== false) tell(m, e, `Bord ${on}: ${kr(choice.priceOre)} kr per person`, `${e.title}. Meld deg på innen ${until} om du vil ha plass. Det er bindende.`);
    }
    tablesOf(e).set(day, { ...choice, deadline, bookedAt: null, tables: null, seats: null });
    settle(e, day);
  }
  const addPre = (e: PlannerEvent, day: string) => {
    if (day >= d.today() && !presOf(e).has(day)) presOf(e).set(day, { time: null, place: null, address: null, pollId: null });
  };
  function dropPre(e: PlannerEvent, day: string) {
    const old = presOf(e).get(day);
    if (!old) return;
    const quiet = prePlace(old) === null && !old.time && !old.pollId;
    for (const m of coming(e)) {
      const yes = preAnswersOf(m.id).get(day);
      if (quiet ? yes : (yes ?? answersOf(m.id).get(day)?.wish !== 'no')) tell(m, e, `Det blir ikke vorspiel ${dayName(day).toLowerCase()}`, `${e.title}. Festivalen er som før.`);
    }
    presOf(e).delete(day);
    for (const m of e.members) preAnswersOf(m.id).delete(day);
    if (old.pollId) d.polls.remove(old.pollId);
  }
  const goOn = (e: PlannerEvent, days: string[]) => {
    setupOf(e).decided = days;
    e.selectedDate = days[0];
    e.endDate = days[days.length - 1];
  };

  /** These are the days: tables and vorspiel follow, and everyone is told once (festival_decide_core in the database). */
  function decide(e: PlannerEvent, picked: string[]) {
    const s = setupOf(e);
    const all = daysOf(e);
    const days = all.filter((day) => picked.includes(day));
    if (!days.length || picked.some((day) => !all.includes(day)) || days.some((day) => day < d.today() && !s.decided?.includes(day))) fail('festival_bad_days');
    if (days.join() === s.decided?.join()) return;
    const gone = [...tablesOf(e).keys()].filter((day) => !days.includes(day));
    if (gone.some((day) => tablesOf(e).get(day)!.bookedAt)) fail('festival_booked');
    if (gone.some((day) => signedUp(e, day).length)) fail('festival_day_taken');
    for (const day of gone) tablesOf(e).delete(day);
    for (const day of [...presOf(e).keys()]) if (!days.includes(day) && day >= d.today()) dropPre(e, day);
    const changed = !!s.decided;
    goOn(e, days);
    const opened = putOut(e);
    if (s.pre) for (const day of days) addPre(e, day);
    for (const m of e.members) {
      if (m.status === 'declined') continue;
      const cannot = days.every((day) => answersOf(m.id).get(day)?.wish === 'no');
      const more =
        m.status !== 'attending'
          ? 'Blir du med?'
          : cannot
            ? 'Du har sagt at du ikke kan da. Si fra hvis det har endret seg.'
            : opened.length && table.get(m.id) !== false
              ? `Bord koster ${kr(s.table!.priceOre)} kr per person. Meld deg på innen ${formatDayMonth(toISODate(new Date(tablesOf(e).get(opened[0])!.deadline)))} om du vil ha plass. Det er bindende.`
              : 'Se hvem som blir med.';
      if (m.userId && m.userId !== d.meId()) d.notify(m.userId, { type: 'date_locked', title: `${changed ? 'Endret: Det blir' : 'Det blir'} ${daysText(days, all)} 🎪`, body: `${e.title}. ${more}`, url: `/event/${e.id}` });
    }
  }
  const headsIn = (list: EventMember[]) => list.reduce((n, m) => n + 1 + partyOf(m.id).length, 0);
  const votersOf = (e: PlannerEvent) => coming(e).filter((m) => [...answersOf(m.id).values()].some((a) => a.wish));
  const resultOf = (e: PlannerEvent) => {
    const wish = (day: string, w: FestivalWish) => headsIn(coming(e).filter((m) => answersOf(m.id).get(day)?.wish === w));
    return voteResult(daysOf(e).map((date) => ({ date, counts: { want: wish(date, 'want'), can: wish(date, 'can'), no: wish(date, 'no') } })), headsIn(votersOf(e)), d.today());
  };
  /** The deadline of the vote has passed (the timer in the database). */
  function voteOver(e: PlannerEvent) {
    const s = setupOf(e);
    if (s.decided || s.asked || !s.voteUntil || Date.parse(s.voteUntil) > Date.now()) return;
    const days = resultOf(e);
    if (days) return decide(e, [...new Set([...days, ...tablesOf(e).keys()])]);
    s.asked = true;
    d.notify(e.organizer.id, { type: 'all_can', title: `Du må velge dag: ${e.title}`, body: votersOf(e).length ? 'Avstemningen ble uavgjort. Se hvem som kan når, og velg dag.' : 'Ingen har stemt ennå. Minn dem på det, eller velg dag selv.', url: `/event/${e.id}` });
  }

  const methods: Pick<Repository, 'createFestival' | 'getFestival' | 'festivalAnswer' | 'festivalCompanion' | 'festivalJoin' | 'festivalLeave' | 'festivalManage' | 'festivalPreAnswer' | 'festivalPre'> = {
    async createFestival(input: CreateEventInput, f: FestivalSetup) {
      if (!d.signedIn()) fail('not_authenticated');
      if (f.endDate < f.startDate || daysBetween(f.startDate, f.endDate) >= MAX_FESTIVAL_DAYS) fail('festival_bad_days');
      if (f.endDate < d.today()) fail('festival_past');
      const decided = f.startDate === f.endDate ? [f.startDate] : f.choices.decided?.length ? [...f.choices.decided].sort() : null;
      if (decided?.some((day) => day < f.startDate || day > f.endDate || day < d.today())) fail('festival_bad_days');
      const out = await d.createEvent({ ...input, dateMode: 'fixed', optionDates: [], fixedDate: decided?.[0] ?? f.startDate });
      const e = d.findEvent(out.eventId);
      e.activityType = 'festival';
      e.activityDetails = { festival: JSON.parse(JSON.stringify(f.plan)) };
      e.endDate = decided?.[decided.length - 1] ?? f.endDate;
      e.guestsCanInvite = f.guestsCanInvite;
      setups.set(e.id, { ...f.choices, decided, voteUntil: decided ? null : f.choices.voteUntil, first: f.startDate, last: f.endDate });
      putOut(e);
      if (f.choices.pre) for (const day of decided ?? []) addPre(e, day);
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
      voteOver(e);
      const s = setupOf(e);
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
        setup: {
          decided: s.decided,
          voteUntil: s.voteUntil,
          table: s.table,
          signupDays: s.signupDays,
          maxTables: s.maxTables,
          collectEarly: isOwner ? s.collectEarly : collects(e),
          pre: s.pre,
          leading: s.decided ? null : resultOf(e),
          voters: headsIn(votersOf(e)),
          whole: headsIn(people.filter((m) => daysOf(e).every((day) => answersOf(m.id).get(day)?.wish === 'want'))),
        },
        days: daysOf(e).map((day) => {
          // Somebody who has only answered about the vorspiel is on the list too, as in the database.
          for (const m of people) if (preAnswersOf(m.id).has(day)) answer(m.id, day);
          const all = people.map((m) => ({ m, a: answersOf(m.id).get(day) })).filter((x): x is { m: EventMember; a: Answer } => !!x.a);
          const count = (w: FestivalWish) => all.filter((x) => x.a.wish === w).reduce((n, x) => n + 1 + partyOf(x.m.id).length, 0);
          const a = me ? answersOf(me.id).get(day) : undefined;
          const queue = signedUp(e, day).filter((x) => x.a.seatOre === null);
          const t = tablesOf(e).get(day);
          const p = presOf(e).get(day);
          // Not for those who only have the link, nor for those who said no.
          const inside = org || (!!me && me.status !== 'declined');
          const preHeads = (yes: boolean) => people.filter((m) => preAnswersOf(m.id).get(day) === yes).reduce((n, m) => n + 1 + partyOf(m.id).length, 0);
          return {
            day,
            pre: p
              ? {
                  time: p.time,
                  decided: prePlace(p) !== null,
                  place: inside ? prePlace(p) : null,
                  address: inside ? p.address : null,
                  pollId: inside && prePlace(p) === null && p.pollId && d.polls.state(p.pollId)?.open ? p.pollId : null,
                  coming: preHeads(true),
                  notComing: preHeads(false),
                  mine: me ? (preAnswersOf(me.id).get(day) ?? null) : null,
                }
              : null,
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
                    .map(({ m, a: b }) => ({ memberId: m.id, name: first(m.person.name), wish: b.wish, accepted: !!b.acceptedAt, seat: b.seatOre !== null, companions: b.acceptedAt ? [...b.companions] : [], party: partyOf(m.id), pre: preAnswersOf(m.id).get(day) ?? null }))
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

    async festivalCompanion(memberId, { add, remove }) {
      await d.wait(180);
      const e = d.eventOf(memberId);
      const m = e?.members.find((x) => x.id === memberId);
      if (!e || !m) return fail('member_not_found');
      if (e.organizer.id !== d.meId() && !e.members.some((x) => x.userId === d.meId() && x.isCohost)) fail('not_organizer');
      if (m.status !== 'attending') fail('companion_not_coming');
      const old = partyOf(m.id);
      const i = remove === undefined ? -1 : old.indexOf(remove);
      const party = tidy([...old.filter((_, j) => j !== i), ...(add === undefined ? [] : [add])]);
      if (party.join('|') === old.join('|')) return;
      if ([...answersOf(m.id).values()].some((a) => a.acceptedAt && a.companions.some((c) => old.includes(c) && !party.includes(c)))) fail('companion_at_table');
      if (party.length > old.length && e.maxParticipants && placesOf(e) + party.length - old.length > e.maxParticipants) fail('companion_no_room');
      parties.set(m.id, party);
      d.partyChanged(e);
      if (m.userId !== d.meId()) tell(m, e, party.length ? `${owner(e)} skrev at du kommer med ${namesText(party)}` : `${owner(e)} tok vekk dem du skulle komme med`, `${e.title}. Du kan endre det selv i planen.`);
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
          const seats = t.bookedAt ? (t.seats ?? 0) : fillTables(headsOf(signedUp(e, day)) + more, { min: t.seatsMin, max: t.seatsMax }, setupOf(e).maxTables).seated;
          if (more > seats - seatedOf(e, day)) fail('festival_no_room');
          Object.assign(a, { companions: names, seatOre: t.priceOre * (1 + names.length) });
        } else Object.assign(a, { companions: names }, more > 0 ? { acceptedAt: d.now(), order: ++order } : null);
        table.set(me.id, true);
        parties.set(me.id, party);
        d.partyChanged(e);
        if (t.bookedAt || collects(e)) settle(e, day);
        if (more > 0 && me.userId !== e.organizer.id) {
          const who = namesText([first(me.person.name), ...names]);
          const fill = fillText(headsOf(signedUp(e, day)), { min: t.seatsMin, max: t.seatsMax }, undefined, setupOf(e).maxTables);
          d.notify(e.organizer.id, { type: 'response_received', title: `${who} er med på bord ${dayName(day).toLowerCase()}`, body: t.bookedAt && a.seatOre !== null ? `Fikk ${more === 1 ? 'en ledig plass' : `${more} ledige plasser`}. ${first(me.person.name)} skylder deg ${kr(a.seatOre)} kr.` : t.bookedAt ? `Det er ikke plass nå, så ${who} står på venteliste.` : `${fill.headline}.${a.seatOre !== null ? ' Pengene kreves inn nå.' : ''}`, url: `/event/${e.id}` });
        }
      }
      return a.seatOre !== null ? 'seat' : t.bookedAt ? 'queue' : 'joined';
    },

    async festivalLeave(ref, day) {
      await d.wait(180);
      const { e, me } = d.kitResolve(ref);
      if (!me) return fail('rsvp_first');
      if (bound(e, me.id, day)) fail('festival_bound');
      const had = answer(me.id, day).seatOre !== null;
      Object.assign(answer(me.id, day), { acceptedAt: null, seatOre: null });
      if (had) settle(e, day);
    },

    async festivalManage(eventId, input: FestivalManage) {
      await d.wait(260);
      const e = mine(eventId);
      if (input.action === 'decide') {
        decide(e, input.days);
        return 0;
      }
      if (input.action === 'setup') {
        const s = setupOf(e);
        const c = input.choices;
        if (c.voteUntil && (Date.parse(c.voteUntil) < Date.now() || toISODate(new Date(c.voteUntil)) > s.last)) fail('festival_bad_deadline');
        const old = s.table;
        Object.assign(s, c, { decided: s.decided, voteUntil: s.decided ? null : c.voteUntil !== undefined ? c.voteUntil : s.voteUntil }, c.voteUntil !== undefined && { asked: false });
        // Out already: the days follow the kind of table, but for those that are booked or have got their own.
        if (c.table) {
          for (const { day } of followingDays((s.decided ?? []).map((day) => ({ day, tables: tablesOf(e).get(day) ?? null })), old, c.table)) {
            const fresh = tableDeadline(day, s.signupDays);
            const now = tablesOf(e).get(day)!.deadline;
            if (fresh) openDay(e, day, c.table, Date.parse(now) > Date.now() ? now : fresh);
          }
          putOut(e);
        }
        if (c.pre && s.decided) for (const day of s.decided) addPre(e, day);
        for (const [day, t] of tablesOf(e)) if (!t.bookedAt) settle(e, day);
        return 0;
      }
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
        const decided = setupOf(e).decided;
        if (decided && !decided.includes(day)) {
          goOn(e, [...decided, day].sort());
          if (setupOf(e).pre) addPre(e, day);
        }
        openDay(e, day, { category: input.category, priceOre: input.priceOre, seatsMin: input.seatsMin, seatsMax: input.seatsMax }, input.deadline);
        return 0;
      }
      if (!t) return input.action === 'close' ? 0 : fail('festival_not_open');
      if (input.action === 'close') {
        if (t.bookedAt) fail('festival_booked');
        for (const { m, a } of list) {
          Object.assign(a, { acceptedAt: null, seatOre: null });
          tell(m, e, `Det blir ikke bord ${on}`, `${e.title}. Du er ikke bindende påmeldt lenger, og skylder ingenting for det.`);
        }
        tablesOf(e).delete(day);
        d.collect(e);
        return 0;
      }
      if (input.action === 'book') {
        if (!d.hasPhone(d.meId())) fail('phone_required');
        if (!seatsFit(input.seats, input.tables, { min: t.seatsMin, max: t.seatsMax })) fail('festival_bad_seats');
        if (input.seats < seatedOf(e, day)) fail('festival_seats_taken');
        const fresh = !t.bookedAt;
        const had = new Set(list.filter(({ a }) => a.seatOre !== null).map(({ m }) => m.id));
        Object.assign(t, { bookedAt: t.bookedAt ?? d.now(), tables: input.tables, seats: input.seats });
        const n = settle(e, day);
        if (fresh) for (const { m, a } of list) {
          if (had.has(m.id)) tell(m, e, `Bordet ${on} er bestilt 🎪`, `${e.title}. ${heads(a) > 1 ? 'Dere' : 'Du'} har plass.`);
          if (a.seatOre !== null) continue;
          if (heads(a) > 1) tell(m, e, `Dere står på venteliste til bordet ${on}`, `${e.title}. Det var ikke plass til alle ${heads(a)}. Dere skylder ingenting nå. Blir det plass til dere, får du beskjed.`);
          else tell(m, e, `Du står på venteliste til bordet ${on}`, `${e.title}. Du skylder ingenting nå. Blir en plass ledig, får du den og beskjed om det.`);
        }
        return n;
      }
      if (input.action === 'unbook') {
        for (const { m, a } of list) {
          if (a.seatOre === null) continue;
          if (!collects(e)) a.seatOre = null;
          tell(m, e, `Bordet ${on} er ikke bestilt likevel`, `${e.title}. ${collects(e) ? 'Plassen din står. Blir det ikke noe bord, får du beskjed.' : 'Du skylder ikke noe for plassen nå, men er fortsatt påmeldt.'}`);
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

    async festivalPreAnswer(ref, day, coming) {
      await d.wait(160);
      const { e, me } = d.kitResolve(ref);
      if (!me || (me.status !== 'attending' && me.status !== 'waitlisted')) return fail('rsvp_first');
      if (!presOf(e).has(day)) return fail('festival_pre_gone');
      preAnswersOf(me.id).set(day, coming);
    },

    async festivalPre(eventId, input: FestivalPreAction) {
      await d.wait(220);
      const e = d.findEvent(eventId);
      if (e.organizer.id !== d.meId() && !e.members.some((m) => m.userId === d.meId() && m.isCohost)) fail('not_allowed');
      const { day } = input;
      if (e.activityType !== 'festival' || !daysOf(e).includes(day) || day < d.today()) fail('festival_bad_days');
      const old = presOf(e).get(day);
      const on = dayName(day).toLowerCase();
      const tellThem = (title: string, body: string) => {
        for (const m of coming(e)) if (preAnswersOf(m.id).get(day) ?? answersOf(m.id).get(day)?.wish !== 'no') tell(m, e, title, body);
      };
      if (input.action === 'remove') return dropPre(e, day);
      if (input.action === 'ask') {
        const p = old ?? { time: null, place: null, address: null, pollId: null };
        if (prePlace(p) !== null) fail('festival_pre_decided');
        presOf(e).set(day, p);
        if (!p.pollId || !d.polls.state(p.pollId)?.open) p.pollId = await d.polls.ask(e, `Hvor skal vi ha vorspiel ${on}?`, input.options);
        return;
      }
      const was = old ? prePlace(old) : null;
      const line = (s: string | null, max: number) => s?.replace(/\s+/g, ' ').trim().slice(0, max).trim() || null;
      const place = line(input.place, 80);
      const next: Pre = { time: input.time, place, address: place ? line(input.address, 120) : null, pollId: !place && was !== null ? null : (old?.pollId ?? null) };
      presOf(e).set(day, next);
      if (place && next.pollId) d.polls.decide(next.pollId, place);
      if (place && (place !== was || next.address !== (old?.address ?? null) || next.time !== (old?.time ?? null))) tellThem(`Vorspiel ${on}: ${place}`, [`${e.title}.`, next.time ? `Kl. ${next.time}.` : null, next.address ? 'Adressen står i planen.' : null].filter(Boolean).join(' '));
      else if (!place && next.time && old?.time && next.time !== old.time) tellThem(`Vorspiel ${on} starter kl. ${next.time}`, `${e.title}. Stedet er ikke bestemt ennå.`);
    },
  };

  /** A festival already under way, for the demo: what was chosen, and who can when. */
  function seed(e: PlannerEvent, s: { choices: Partial<FestivalChoices>; wishes: Record<string, (FestivalWish | null)[]>; table: Record<string, boolean>; party: Record<string, string[]> }) {
    const days = daysOf(e);
    Object.assign(setupOf(e), s.choices);
    for (const [id, list] of Object.entries(s.wishes)) list.forEach((wish, i) => wish && days[i] && (answer(id, days[i]).wish = wish));
    for (const [id, yes] of Object.entries(s.table)) table.set(id, yes);
    for (const [id, names] of Object.entries(s.party)) parties.set(id, names);
  }

  return { methods, answering, left, ticketsOf, along, hasTables: (e: PlannerEvent) => !!open.get(e.id)?.size, seed };
}
