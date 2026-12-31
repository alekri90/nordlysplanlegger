import type { FestivalWish } from '@/lib/festival';
import { companionName, dayName, daysText, MAX_COMPANIONS, MAX_FESTIVAL_DAYS, voteResult } from '@/lib/festival';
import { namesText } from '@/lib/planning';
import { dateRange, daysBetween, toISODate } from '@/lib/dates';
import type { Repository } from '../repository';
import { friendlyError } from '../supabase/errors';
import type { AppNotification, CreateEventInput, EventMember, FestivalChoices, FestivalManage, FestivalPreAction, FestivalSetup, FestivalView, GuestInvite, KitRef, PlannerEvent } from '../types';
import { createDemoSignup } from './demoSignup';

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
  uid: () => string;
  getsPush: (m: EventMember) => boolean;
  /** The number of somebody with an account. */
  phoneOf: (userId: string) => string | null;
  /** «Kommer», within the limit of the plan. */
  attend: (e: PlannerEvent, m: EventMember) => void;
  /** Somebody without an account on the plan, and the link that is theirs only. */
  addGuest: (e: PlannerEvent, name: string) => { member: EventMember; token: string };
  linkOf: (e: PlannerEvent, m: EventMember) => string;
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

const first = (name: string) => name.split(' ')[0] || 'Gjest';
const fail = (code: string): never => {
  throw new Error(friendlyError(code));
};

const tidy = (names: string[]) => {
  const out = names.map(companionName).filter(Boolean);
  return out.length > MAX_COMPANIONS ? fail('festival_too_many') : out;
};

/** What was chosen, and how long the festival lasts. `asked`: the vote is over without an answer, and the owner knows. */
type Setup = FestivalChoices & { first: string; last: string; asked?: boolean };

/** Festival in the demo: the same rules as the database (up to 20270118000002), kept in memory. What follows «Send ut» is in demoSignup. */
export function createDemoFestival(d: DemoFestivalDeps) {
  /** member id → day → the answer. */
  const answers = new Map<string, Map<string, FestivalWish>>();
  /** event id → what was chosen. */
  const setups = new Map<string, Setup>();
  /** member id → who comes along with them. */
  const parties = new Map<string, string[]>();
  /** event id → day → the vorspiel, and member id → day → coming to it. */
  const pres = new Map<string, Map<string, Pre>>();
  const preAnswers = new Map<string, Map<string, boolean>>();
  let quiet = false;

  const answersOf = (memberId: string) => answers.get(memberId) ?? answers.set(memberId, new Map()).get(memberId)!;
  const coming = (e: PlannerEvent) => e.members.filter((m) => m.status === 'attending');
  const partyOf = (memberId: string) => parties.get(memberId) ?? [];
  const along = (e: PlannerEvent) => e.members.reduce((n, m) => n + (m.status === 'attending' ? partyOf(m.id).length : 0), 0);
  const placesOf = (e: PlannerEvent) => e.members.filter((m) => m.status !== 'declined' && (m.status === 'attending' || m.role === 'organizer' || m.isCohost)).length + along(e);
  /** Not past the limit of the plan (festival_places in the database). */
  const checkPlaces = (e: PlannerEvent) => {
    if (e.maxParticipants && placesOf(e) > e.maxParticipants) fail('festival_full');
  };
  const notify: DemoFestivalDeps['notify'] = (userId, n) => {
    if (!quiet) d.notify(userId, n);
  };
  const owner = (e: PlannerEvent) => first(e.organizer.name);
  const tell = (m: EventMember, e: PlannerEvent, title: string, body: string) => {
    if (m.userId && m.userId !== d.meId()) notify(m.userId, { type: 'event_updated', title, body, url: `/event/${e.id}` });
  };

  const setupOf = (e: PlannerEvent): Setup =>
    setups.get(e.id) ??
    setups.set(e.id, { first: e.selectedDate!, last: e.endDate ?? e.selectedDate!, decided: null, voteUntil: null, table: null, pre: false }).get(e.id)!;
  const daysOf = (e: PlannerEvent) => dateRange(setupOf(e).first, setupOf(e).last);
  const noTables = (e: PlannerEvent) => !!(e.activityDetails?.festival as { noTables?: boolean } | undefined)?.noTables;

  const signup = createDemoSignup({
    now: d.now,
    today: d.today,
    uid: d.uid,
    meId: d.meId,
    notify,
    getsPush: d.getsPush,
    // (The demo's own festival is sent out before I have typed a number.)
    phoneOf: (userId) => d.phoneOf(userId) ?? (quiet ? '+4790000000' : null),
    partyOf,
    setParty: (memberId, names) => void parties.set(memberId, names),
    attend: d.attend,
    placesChanged: d.partyChanged,
    checkPlaces,
    allDays: daysOf,
    saidNo: (memberId, day) => answersOf(memberId).get(day) === 'no',
  });

  /** No longer coming, or off the plan. */
  function left(e: PlannerEvent, memberId: string) {
    if (e.activityType === 'festival') signup.left(e, memberId);
  }

  /** Called before someone changes their own answer: throws when it is paid for. Returns what to do after. */
  function answering(e: PlannerEvent, m: EventMember, attending: boolean): () => void {
    if (e.activityType !== 'festival') return () => {};
    if (!attending) signup.leaving(e, m.id);
    return () => {
      if (m.status !== 'attending') left(e, m.id);
    };
  }

  const mine = (eventId: string): PlannerEvent => {
    const e = d.findEvent(eventId);
    if (e.organizer.id !== d.meId()) fail('not_allowed');
    if (e.activityType !== 'festival') fail('not_festival');
    return e;
  };
  const presOf = (e: PlannerEvent) => pres.get(e.id) ?? pres.set(e.id, new Map()).get(e.id)!;
  const prePlace = (p: Pre) => p.place ?? (p.pollId ? (d.polls.state(p.pollId)?.winner ?? null) : null);
  const preAnswersOf = (memberId: string) => preAnswers.get(memberId) ?? preAnswers.set(memberId, new Map()).get(memberId)!;

  const addPre = (e: PlannerEvent, day: string) => {
    if (day >= d.today() && !presOf(e).has(day)) presOf(e).set(day, { time: null, place: null, address: null, pollId: null });
  };
  function dropPre(e: PlannerEvent, day: string) {
    const old = presOf(e).get(day);
    if (!old) return;
    const quiet = prePlace(old) === null && !old.time && !old.pollId;
    for (const m of coming(e)) {
      const yes = preAnswersOf(m.id).get(day);
      if (quiet ? yes : (yes ?? answersOf(m.id).get(day) !== 'no')) tell(m, e, `Det blir ikke vorspiel ${dayName(day).toLowerCase()}`, `${e.title}. Festivalen er som før.`);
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

  /** These are the days: the vorspiel follows, and everyone is told unless `tellAll` is off (festival_decide_core in the database). */
  function decide(e: PlannerEvent, picked: string[], tellAll = true) {
    const s = setupOf(e);
    const all = daysOf(e);
    const days = all.filter((day) => picked.includes(day));
    if (!days.length || picked.some((day) => !all.includes(day)) || days.some((day) => day < d.today() && !s.decided?.includes(day))) fail('festival_bad_days');
    if (days.join() === s.decided?.join()) return;
    for (const day of [...presOf(e).keys()]) if (!days.includes(day) && day >= d.today()) dropPre(e, day);
    const changed = !!s.decided;
    goOn(e, days);
    if (s.pre) for (const day of days) addPre(e, day);
    if (!tellAll) return;
    for (const m of e.members) {
      if (m.status === 'declined' || !m.userId || m.userId === d.meId()) continue;
      const cannot = days.every((day) => answersOf(m.id).get(day) === 'no');
      const more = m.status !== 'attending' ? 'Blir du med?' : cannot ? 'Du har sagt at du ikke kan da. Si fra hvis det har endret seg.' : 'Se hvem som blir med.';
      notify(m.userId, { type: 'date_locked', title: `${changed ? 'Endret: Det blir' : 'Det blir'} ${daysText(days, all)} 🎪`, body: `${e.title}. ${more}`, url: `/event/${e.id}` });
    }
  }
  const headsIn = (list: EventMember[]) => list.reduce((n, m) => n + 1 + partyOf(m.id).length, 0);
  const votersOf = (e: PlannerEvent) => coming(e).filter((m) => answersOf(m.id).size > 0);
  const resultOf = (e: PlannerEvent) => {
    const wish = (day: string, w: FestivalWish) => headsIn(coming(e).filter((m) => answersOf(m.id).get(day) === w));
    return voteResult(daysOf(e).map((date) => ({ date, counts: { want: wish(date, 'want'), can: wish(date, 'can'), no: wish(date, 'no') } })), headsIn(votersOf(e)), d.today());
  };
  /** The deadline of the vote has passed (the timer in the database). */
  function voteOver(e: PlannerEvent) {
    const s = setupOf(e);
    if (s.decided || s.asked || !s.voteUntil || Date.parse(s.voteUntil) > Date.now()) return;
    const days = resultOf(e);
    s.asked = true;
    // With tables there is something to pay for: the organizer picks the day, and sends it out.
    if (days && noTables(e)) return decide(e, days);
    notify(e.organizer.id, {
      type: 'all_can',
      title: days ? `Avstemningen er ferdig: ${daysText(days, daysOf(e))}` : `Du må velge dag: ${e.title}`,
      body: days ? `${e.title}. Velg dag i planen. De andre får ikke beskjed før du har gjort det.` : votersOf(e).length ? 'Avstemningen ble uavgjort. Se hvem som kan når, og velg dag.' : 'Ingen har stemt ennå. Minn dem på det, eller velg dag selv.',
      url: `/event/${e.id}`,
    });
  }

  const methods: Pick<Repository, 'createFestival' | 'getFestival' | 'festivalAnswer' | 'festivalCompanion' | 'festivalSignup' | 'festivalInvite' | 'festivalManage' | 'festivalPreAnswer' | 'festivalPre'> = {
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
        payPhone: isOwner ? !!d.phoneOf(d.meId()) : null,
        attending: people.length,
        party: me ? partyOf(me.id) : [],
        along: people.reduce((n, m) => n + partyOf(m.id).length, 0),
        parties: me || org ? people.filter((m) => partyOf(m.id).length).map((m) => ({ memberId: m.id, name: first(m.person.name), names: partyOf(m.id) })) : [],
        onPlan: me || org ? e.members.filter((m) => m.id !== me?.id && m.status !== 'declined').map((m) => first(m.person.name)) : [],
        setup: {
          decided: s.decided,
          voteUntil: s.voteUntil,
          table: s.table,
          pre: s.pre,
          leading: s.decided ? null : resultOf(e),
          voters: headsIn(votersOf(e)),
          whole: headsIn(people.filter((m) => daysOf(e).every((day) => answersOf(m.id).get(day) === 'want'))),
        },
        shareToken: org || (e.guestsCanInvite && me?.status === 'attending') ? (e.inviteToken ?? null) : null,
        signup: signup.view(e, me, !!me || org, isOwner),
        days: daysOf(e).map((day) => {
          const count = (w: FestivalWish) => headsIn(people.filter((m) => answersOf(m.id).get(day) === w));
          const p = presOf(e).get(day);
          // Not for those who only have the link, nor for those who said no.
          const inside = org || (!!me && me.status !== 'declined');
          const preHeads = (yes: boolean) => headsIn(people.filter((m) => preAnswersOf(m.id).get(day) === yes));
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
            mine: me ? { wish: answersOf(me.id).get(day) ?? null } : null,
            // Somebody who has only answered about the vorspiel is on the list too, as in the database.
            people: inside
              ? people
                  .filter((m) => answersOf(m.id).has(day) || preAnswersOf(m.id).has(day))
                  .sort((x, y) => Number(y.role === 'organizer') - Number(x.role === 'organizer'))
                  .map((m) => ({ memberId: m.id, name: first(m.person.name), wish: answersOf(m.id).get(day) ?? null, party: partyOf(m.id), pre: preAnswersOf(m.id).get(day) ?? null }))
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
      if (Object.keys(input.days).some((day) => !days.includes(day))) fail('festival_bad_answer');
      const party = input.party ? tidy(input.party) : null;
      if (party) keepParty(e, me.id, party);
      for (const [day, wish] of Object.entries(input.days)) answersOf(me.id).set(day, wish);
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
      if (party.length > old.length && e.maxParticipants && placesOf(e) + party.length - old.length > e.maxParticipants) fail('companion_no_room');
      keepParty(e, m.id, party);
      if (m.userId !== d.meId()) tell(m, e, party.length ? `${owner(e)} skrev at du kommer med ${namesText(party)}` : `${owner(e)} tok vekk dem du skulle komme med`, `${e.title}. Du kan endre det selv i planen.`);
    },

    async festivalSignup(ref, input) {
      await d.wait(220);
      const { e, me } = d.kitResolve(ref);
      if (!me) return fail('rsvp_first');
      signup.act(e, me, input);
    },

    async festivalInvite(ref, who) {
      await d.wait(200);
      const { e, me, org } = d.kitResolve(ref);
      if (e.status === 'cancelled' || e.status === 'completed') fail('event_closed');
      if ('memberId' in who) {
        const m = e.members.find((x) => x.id === who.memberId && !x.userId);
        if (!m || !(org || (me && signup.bringer(m.id) === me.id))) return fail('festival_person_gone');
        return d.linkOf(e, m);
      }
      const host = e.members.find((x) => x.id === who.host);
      if (!host || !(org || host === me)) return fail('not_allowed');
      let token = '';
      signup.invited(e, host, who.name, () => {
        const added = d.addGuest(e, who.name);
        token = added.token;
        for (const [day, wish] of answersOf(host.id)) answersOf(added.member.id).set(day, wish);
        for (const [day, yes] of preAnswersOf(host.id)) preAnswersOf(added.member.id).set(day, yes);
        return added.member;
      });
      return token;
    },

    async festivalManage(eventId, input: FestivalManage) {
      await d.wait(260);
      const e = mine(eventId);
      if (input.action === 'decide') {
        const out = signup.view(e, undefined, false, false);
        if (out && out.days.join() !== [...new Set(input.days)].sort().join()) fail('festival_signup_out');
        decide(e, input.days);
        return null;
      }
      if (input.action === 'setup') {
        const s = setupOf(e);
        const c = input.choices;
        if (c.voteUntil && (Date.parse(c.voteUntil) < Date.now() || toISODate(new Date(c.voteUntil)) > s.last)) fail('festival_bad_deadline');
        const next = { decided: s.decided, voteUntil: s.decided || c.voteUntil === undefined ? s.voteUntil : c.voteUntil };
        Object.assign(s, c, next, c.voteUntil !== undefined && { asked: false });
        if (c.pre && s.decided) for (const day of s.decided) addPre(e, day);
        return null;
      }
      if (input.action === 'send_out') {
        signup.sendOut(e, input, noTables(e), (days) => decide(e, days, false));
        setupOf(e).table = { category: input.category, priceOre: input.priceOre, seatsMin: input.seatsMin, seatsMax: input.seatsMax };
        return null;
      }
      return signup.manage(e, input);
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
        for (const m of coming(e)) if (preAnswersOf(m.id).get(day) ?? answersOf(m.id).get(day) !== 'no') tell(m, e, title, body);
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

  /** Who somebody brings, and the seats that follow. */
  function keepParty(e: PlannerEvent, memberId: string, party: string[]) {
    const old = partyOf(memberId);
    signup.fit(e, memberId, party);
    if (party.length > old.length && e.maxParticipants && placesOf(e) > e.maxParticipants) {
      signup.fit(e, memberId, old);
      fail('festival_full');
    }
    d.partyChanged(e);
  }

  /** A guest who gets a profile, and was on the plan already: what they brought and have paid follows. */
  function merged(from: string, to: string) {
    signup.merged(from, to);
    parties.set(to, [...new Set([...partyOf(to), ...partyOf(from)])]);
    parties.delete(from);
    for (const [day, wish] of answersOf(from)) if (!answersOf(to).has(day)) answersOf(to).set(day, wish);
    answers.delete(from);
  }

  /** A festival already under way, for the demo: what was chosen, who can when, and what they have paid. */
  function seed(e: PlannerEvent, s: { choices: Partial<FestivalChoices>; wishes: Record<string, (FestivalWish | null)[]>; party: Record<string, string[]>; then?: (steps: Pick<typeof signup, 'sendOut' | 'act' | 'manage' | 'view'> & { decide: (days: string[]) => void }) => void }) {
    const days = daysOf(e);
    Object.assign(setupOf(e), s.choices);
    for (const [id, list] of Object.entries(s.wishes)) list.forEach((wish, i) => wish && days[i] && answersOf(id).set(days[i], wish));
    for (const [id, names] of Object.entries(s.party)) parties.set(id, names);
    quiet = true;
    try {
      s.then?.({ sendOut: signup.sendOut, act: signup.act, manage: signup.manage, view: signup.view, decide: (picked) => decide(e, picked, false) });
    } finally {
      quiet = false;
    }
  }

  return { methods, answering, left, removing: signup.removing, cancelled: signup.cancelled, merged, questions: signup.questions, moneyOf: signup.moneyOf, costsOf: signup.costsOf, signupOut: signup.has, along, total: (e: PlannerEvent) => signup.signedUp(e) ?? e.members.filter((m) => m.status === 'attending').length + along(e), seed };
}
