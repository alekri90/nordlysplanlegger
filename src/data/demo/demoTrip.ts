import { daysBetween, weekday } from '@/lib/dates';
import { budgetLimit, daysText, MAX_VOTES, tripPrice, TRIP_KINDS, type TripKind, type TripLength, type TripLinkKind, type TripPhase } from '@/lib/trip';
import type { Repository } from '../repository';
import { friendlyError } from '../supabase/errors';
import type { AppNotification, CreateEventInput, EventMember, InviteStatus, KitRef, PartyInput, PlannerEvent, Trip, TripDecision, TripLinkInput, TripMe, TripMoveAction, TripSetup, TripSuggestion } from '../types';

/**
 * «Ferie» in the demo: the same rules as the database (20261231000001_trips.sql), in memory. Phases, who may do what
 * and what each viewer sees are copied from there. The database also reads the clock (reminders, a vote ending by
 * itself); the demo has none of that, so nothing changes by itself.
 */

export type DemoParty = { household: string | null; extraAdults: number; children: number; /** Those of them who have a name. */ names?: string[]; set: boolean };

export type DemoTripAnswer = {
  noWeeks: string[];
  length: TripLength | null;
  kinds: TripKind[];
  budget: number | null;
  from: string | null;
  to: string | null;
  travelBooked: boolean;
  stayBooked: boolean;
  answeredAt: string | null;
};

export type DemoTripOption = {
  id: string;
  title: string;
  url: string | null;
  stayOre: number | null;
  travelOre: number | null;
  personOre: number | null;
  seenOn: string;
  memberId: string | null;
};

export type DemoTripLink = { id: string; kind: TripLinkKind; title: string; url: string | null; note: string | null; memberId: string | null };

/** One holiday: its row, suggestions in the order they came, votes, answers by member id, and links. */
export type DemoTrip = {
  eventId: string;
  phase: TripPhase;
  whenOpen: boolean;
  whereOpen: boolean;
  whatOpen: boolean;
  weeks: string[];
  startDate: string | null;
  endDate: string | null;
  place: string | null;
  kind: TripKind | null;
  suggestUntil: string | null;
  voteUntil: string | null;
  bookBy: string | null;
  chosenOption: string | null;
  /** What everybody could manage per person when the vote started (øre). */
  budgetOre: number | null;
  options: DemoTripOption[];
  votes: { optionId: string; memberId: string }[];
  answers: Map<string, DemoTripAnswer>;
  links: DemoTripLink[];
};

export type DemoTripDeps = {
  wait: (ms?: number) => Promise<void>;
  now: () => string;
  today: () => string;
  uid: (prefix: string) => string;
  meId: () => string;
  signedIn: () => boolean;
  /** The holidays to start with. */
  seeds: DemoTrip[];
  findEvent: (id: string) => PlannerEvent;
  /** Throws when the reference isn't a plan. */
  kitResolve: (ref: KitRef) => { e: PlannerEvent; me: EventMember | undefined; org: boolean };
  party: (eventId: string, memberId: string) => DemoParty | undefined;
  /** The household setter of the activity kit: households are kept in one place. */
  setParty: (ref: KitRef, input: PartyInput) => Promise<void>;
  /** A guest through a link gets their seat the first time (signs them in as the demo guest). */
  seatByLink: (token: string, name?: string) => void;
  createEvent: Repository['createEvent'];
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
  /** Whether someone with an account gets notifications: the rest are only reachable through the link. */
  getsPush: (m: EventMember) => boolean;
  refreshGroups: () => void;
};

/** The database's error codes as Norwegian texts, or the code itself where there is none (as the app shows it). */
function fail(code: string): never {
  throw new Error(friendlyError(code));
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const first = (name: string) => name.split(' ')[0] || 'Gjest';
const plusDays = (iso: string, days: number) => new Date(new Date(iso).getTime() + days * 86_400_000).toISOString();
const isKind = (k: string): k is TripKind => TRIP_KINDS.some((x) => x.id === k);
/** Coming, or said yes to the planning: the trip_is_in() of the database. */
const isIn = (status: InviteStatus, phase: TripPhase) => status === 'attending' || (phase !== 'decided' && status === 'responded');
const isActive = (status: InviteStatus) => status === 'attending' || status === 'responded';

/** A link as the database checks it: http or https, nothing that breaks the line. Null when none is given. */
function checkedUrl(raw: string | null | undefined): string | null {
  const url = raw?.trim() || null;
  if (url && (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 1000)) fail('trip_bad_link');
  return url;
}

/** Holidays in memory, with the rules of the trip tables. */
export function createDemoTrip(d: DemoTripDeps) {
  const trips = new Map<string, DemoTrip>(d.seeds.map((t) => [t.eventId, t]));
  const blank = (): DemoTripAnswer => ({ noWeeks: [], length: null, kinds: [], budget: null, from: null, to: null, travelBooked: false, stayBooked: false, answeredAt: null });

  // --- Headcount and households (trip_count, trip_budget) --------------------------------------
  const houseOf = (eventId: string, memberId: string) => d.party(eventId, memberId)?.household ?? null;
  /** Households: members with the same household, or on their own. */
  const keyOf = (eventId: string, memberId: string) => houseOf(eventId, memberId) ?? memberId;
  function groupsIn(e: PlannerEvent, t: DemoTrip): EventMember[][] {
    const groups = new Map<string, EventMember[]>();
    for (const m of e.members) {
      if (!isIn(m.status, t.phase)) continue;
      const k = keyOf(e.id, m.id);
      groups.set(k, [...(groups.get(k) ?? []), m]);
    }
    return [...groups.values()];
  }
  const extraOf = (eventId: string, ms: EventMember[]) => Math.max(0, ...ms.map((m) => d.party(eventId, m.id)?.extraAdults ?? 0));
  const childrenOf = (eventId: string, ms: EventMember[]) => Math.max(0, ...ms.map((m) => d.party(eventId, m.id)?.children ?? 0));
  function countOf(e: PlannerEvent, t: DemoTrip) {
    const groups = groupsIn(e, t);
    return {
      families: groups.length,
      adults: groups.reduce((s, ms) => s + ms.length + extraOf(e.id, ms), 0),
      children: groups.reduce((s, ms) => s + childrenOf(e.id, ms), 0),
    };
  }
  /** The lowest budget given, once three households have given one (the budget is never shown before). */
  function limitOf(e: PlannerEvent, t: DemoTrip): number | null {
    const ins = e.members.filter((m) => isIn(m.status, t.phase) && t.answers.get(m.id)?.budget != null);
    return budgetLimit(
      ins.map((m) => t.answers.get(m.id)?.budget ?? null),
      new Set(ins.map((m) => keyOf(e.id, m.id))).size,
    );
  }

  // --- Suggestions and links ------------------------------------------------------------------
  /** Puts a suggestion in (trip_add_option): the same place twice is not added again. */
  function addOption(t: DemoTrip, memberId: string, s: TripSuggestion): string {
    const url = checkedUrl(s.url);
    const title = s.title.trim().slice(0, 80);
    if (!title) fail('trip_title_required');
    if (t.options.length >= 40 || t.options.filter((o) => o.memberId === memberId).length >= 10) fail('trip_too_many');
    const same = t.options.find((o) => o.title.toLowerCase() === title.toLowerCase() && (!url || o.url === url));
    if (same) return same.id;
    const id = d.uid('opt');
    t.options.push({ id, title, url, stayOre: s.stayOre ?? null, travelOre: s.travelOre ?? null, personOre: s.personOre ?? null, seenOn: d.today(), memberId });
    return id;
  }

  /** A link as trip_link checks it: a title, then the address. */
  function linkOf(l: TripLinkInput): Omit<DemoTripLink, 'id' | 'memberId'> {
    const title = l.title.trim().slice(0, 80);
    if (!title) fail('trip_title_required');
    return { kind: l.kind, title, url: checkedUrl(l.url), note: l.note?.trim().slice(0, 120) || null };
  }

  /** The people's view of the holiday, as get_trip() gives it to this viewer. */
  function view(e: PlannerEvent, t: DemoTrip, me: EventMember | undefined, org: boolean): Trip {
    // Someone who said no is as anybody else with the link.
    const inV = org || (!!me && me.status !== 'declined');
    const count = countOf(e, t);
    const heads = count.adults + count.children;
    const votesOn = t.phase !== 'collect';
    // Worked out once, at the vote, and only for those who vote: followed live it would give people away.
    const limit = t.phase === 'vote' && (org || (!!me && isIn(me.status, t.phase))) ? t.budgetOre : null;
    const answer = (id: string) => t.answers.get(id);
    const nameOf = (id: string) => first(e.members.find((m) => m.id === id)?.person.name ?? '');
    const byOf = (id: string | null) => (id ? nameOf(id) : null);

    const myAnswer = me ? answer(me.id) : undefined;
    const myParty = me ? d.party(e.id, me.id) : undefined;
    const myHouse = me ? houseOf(e.id, me.id) : null;
    const myWith = me && myHouse ? e.members.filter((x) => x.id !== me.id && houseOf(e.id, x.id) === myHouse).map((x) => x.id) : [];

    const meOut: TripMe | null = me
      ? {
          memberId: me.id,
          status: me.status,
          answered: !!myAnswer?.answeredAt,
          adults: myParty?.set ? myWith.length + 1 + myParty.extraAdults : null,
          children: myParty?.set ? myParty.children : null,
          with: myWith,
          noWeeks: myAnswer?.noWeeks ?? [],
          length: myAnswer?.length ?? null,
          kinds: myAnswer?.kinds ?? [],
          budget: myAnswer?.budget ?? null,
          from: myAnswer?.from ?? null,
          to: myAnswer?.to ?? null,
          travelBooked: !!myAnswer?.travelBooked,
          stayBooked: !!myAnswer?.stayBooked,
          votes: t.votes.filter((v) => v.memberId === me.id).map((v) => v.optionId),
        }
      : null;

    const lengths: Partial<Record<TripLength, number>> = {};
    const kinds: Partial<Record<TripKind, number>> = {};
    for (const m of e.members) {
      if (!isIn(m.status, t.phase)) continue;
      const a = answer(m.id);
      if (a?.length) lengths[a.length] = (lengths[a.length] ?? 0) + 1;
      for (const k of a?.kinds ?? []) kinds[k] = (kinds[k] ?? 0) + 1;
    }

    const options = t.options.map((o) => {
      const price = tripPrice({ stayOre: o.stayOre, travelOre: o.travelOre, personOre: o.personOre }, heads);
      const voters = t.votes.filter((v) => v.optionId === o.id);
      return {
        id: o.id,
        title: o.title,
        url: o.url,
        by: byOf(o.memberId),
        mine: !!me && o.memberId === me.id,
        stayOre: o.stayOre,
        travelOre: o.travelOre,
        personOre: o.personOre,
        seenOn: o.seenOn,
        eachOre: price.eachOre,
        complete: price.complete,
        fits: price.eachOre != null && price.complete && limit != null ? price.eachOre <= limit : null,
        chosen: o.id === t.chosenOption,
        votes: votesOn ? voters.length : 0,
        voters: votesOn && inV ? voters.map((v) => nameOf(v.memberId)) : [],
      };
    });

    // Who is going, once it is decided. The first of a household who is going carries its extra adults and children.
    let going: Trip['going'] = null;
    if (t.phase === 'decided' && inV) {
      const seenHouse = new Set<string>();
      const firstOf = new Map<string, boolean>();
      for (const m of e.members) {
        if (m.status !== 'attending') continue;
        const h = houseOf(e.id, m.id);
        firstOf.set(m.id, h == null || !seenHouse.has(h));
        if (h) seenHouse.add(h);
      }
      going = e.members
        .filter((m) => m.status === 'attending')
        .sort((a, b) => Number(a.role !== 'organizer') - Number(b.role !== 'organizer'))
        .map((m) => {
          const a = answer(m.id);
          const p = d.party(e.id, m.id);
          const isFirst = !!firstOf.get(m.id);
          return {
            memberId: m.id,
            name: nameOf(m.id),
            mine: m.id === me?.id,
            adults: 1 + (isFirst ? (p?.extraAdults ?? 0) : 0),
            children: isFirst ? (p?.children ?? 0) : 0,
            from: a?.from ?? t.startDate ?? '',
            to: a?.to ?? t.endDate ?? '',
            travelBooked: !!a?.travelBooked,
            stayBooked: !!a?.stayBooked,
          };
        });
    }

    const byName = (a: string, b: string) => a.localeCompare(b);
    return {
      phase: t.phase,
      organizer: org,
      whenOpen: t.whenOpen,
      whereOpen: t.whereOpen,
      whatOpen: t.whatOpen,
      weeks: t.weeks,
      startDate: t.startDate,
      endDate: t.endDate,
      place: t.place,
      kind: t.kind,
      suggestUntil: t.suggestUntil,
      voteUntil: t.voteUntil,
      bookBy: t.bookBy,
      count,
      me: meOut,
      // To pick «Reiser sammen med»: the organizer sees everyone who hasn't said no, the others those who are in.
      people: e.members
        .filter((m) => m.status !== 'declined' && m.id !== me?.id && (org || isIn(m.status, t.phase)))
        .map((m) => ({ id: m.id, name: nameOf(m.id), in: isIn(m.status, t.phase) }))
        .sort((a, b) => byName(a.name, b.name) || a.id.localeCompare(b.id)),
      households: inV
        ? groupsIn(e, t).map((ms) => ({
            names: ms.map((m) => nameOf(m.id)),
            adults: ms.length + extraOf(e.id, ms),
            children: childrenOf(e.id, ms),
            set: ms.some((m) => !!d.party(e.id, m.id)?.set),
            mine: !!me && ms.some((m) => m.id === me.id),
          }))
        : null,
      weekAnswers:
        inV && t.whenOpen
          ? t.weeks.map((week) => {
              const who = e.members.filter((m) => isIn(m.status, t.phase) && !!answer(m.id)?.noWeeks.includes(week));
              return { week, cannot: who.length, names: org ? who.map((m) => nameOf(m.id)).sort(byName) : null };
            })
          : null,
      answered: e.members.filter((m) => isIn(m.status, t.phase) && !!answer(m.id)?.answeredAt).length,
      lengths: inV ? lengths : null,
      kinds: inV ? kinds : null,
      options,
      going,
      links: t.links.map((l) => ({
        id: l.id,
        kind: l.kind,
        title: l.title,
        url: l.url,
        note: l.note,
        by: byOf(l.memberId),
        mine: org || (!!me && l.memberId === me.id),
      })),
      // For the organizer: the guests the app can't tell, so the link has to be sent again.
      untold: org
        ? e.members
            .filter((m) => m.status !== 'declined' && m.role === 'guest' && !d.getsPush(m))
            .map((m) => nameOf(m.id))
            .sort(byName)
        : null,
      waiting: org ? waitingOn(e, t).map((m) => ({ id: m.id, name: nameOf(m.id), told: d.getsPush(m) })).sort((a, b) => byName(a.name, b.name)) : null,
    };
  }

  /** Who the next step waits for (event_waiting): the questions, the vote, or «Er dere med?». */
  function waitingOn(e: PlannerEvent, t: DemoTrip): EventMember[] {
    const voted = new Set(t.votes.map((v) => keyOf(e.id, v.memberId)));
    return e.members.filter((m) => {
      if (m.role !== 'guest' || m.status === 'declined') return false;
      if (t.phase === 'collect') return !t.answers.get(m.id)?.answeredAt;
      if (t.phase === 'vote') return !voted.has(keyOf(e.id, m.id));
      return m.status === 'invited' || m.status === 'opened';
    });
  }

  /** Tells everyone with an account who is not out of it, except the one who did it (trip_tell). */
  function tell(e: PlannerEvent, n: { type: AppNotification['type']; kind: string; title: string; body: string }) {
    for (const m of e.members) {
      if (m.userId && m.userId !== d.meId() && m.status !== 'declined') {
        d.notify(m.userId, { type: n.type, kind: n.kind, title: n.title, body: n.body, url: `/event/${e.id}` });
      }
    }
  }

  /** The event and who is asking; a link that doesn't lead to a plan is an error, as in the database. */
  function resolveOr(ref: KitRef, code: string) {
    try {
      return d.kitResolve(ref);
    } catch {
      return fail(code);
    }
  }

  /** Nights a member is there, from their own days (null for the whole trip). */
  function nightsOf(eventId: string, memberId: string): number | null {
    const a = trips.get(eventId)?.answers.get(memberId);
    return a?.from && a?.to ? daysBetween(a.from, a.to) : null;
  }

  const methods: Pick<Repository, 'createTrip' | 'getTrip' | 'tripAnswer' | 'tripSuggest' | 'tripVote' | 'tripMove' | 'tripDecide' | 'tripJoin' | 'tripBooked' | 'tripLink'> = {
    async createTrip(input: CreateEventInput, setup: TripSetup) {
      // Checked before the event exists, as create_trip does before create_event.
      if (!d.signedIn()) fail('not_authenticated');
      const start = setup.startDate;
      const end = setup.endDate;
      if (!setup.whenOpen && (!start || !end || end < start || daysBetween(start, end) > 90)) fail('trip_bad_days');
      if (!setup.whenOpen && start! < d.today()) fail('trip_past');
      const weeks = [...new Set(setup.weeks)].filter((w) => w > d.today()).sort();
      if (setup.whenOpen && (weeks.length < 1 || weeks.length > 60 || weeks.some((w) => weekday(w) !== 0))) fail('trip_no_weeks');
      const place = setup.place?.trim().slice(0, 80) || null;
      if (!setup.whereOpen && !place) fail('trip_no_place');
      const links = setup.links.slice(0, 10).map(linkOf);

      const decided = !setup.whenOpen && !setup.whereOpen && !setup.whatOpen;
      const out = await d.createEvent({ ...input, dateMode: decided ? 'fixed' : 'undecided', optionDates: [], fixedDate: decided ? start : null });
      const e = d.findEvent(out.eventId);
      e.activityType = 'trip';
      e.activityDetails = { splitBy: 'night' };
      e.endDate = decided ? end : null;
      e.guestsCanInvite = setup.guestsCanInvite;
      if (!setup.whereOpen && place) e.location = { name: place };

      const t: DemoTrip = {
        eventId: e.id,
        phase: decided ? 'decided' : 'collect',
        whenOpen: setup.whenOpen,
        whereOpen: setup.whereOpen,
        whatOpen: setup.whatOpen,
        weeks: setup.whenOpen ? weeks : [],
        startDate: setup.whenOpen ? null : start,
        endDate: setup.whenOpen ? null : end,
        place: setup.whereOpen ? null : place,
        kind: setup.whatOpen ? null : setup.kind,
        suggestUntil: decided ? null : setup.suggestUntil,
        voteUntil: null,
        bookBy: null,
        chosenOption: null,
        budgetOre: null,
        options: [],
        votes: [],
        answers: new Map(),
        links: [],
      };
      trips.set(e.id, t);
      const organizer = e.members.find((m) => m.userId === d.meId())?.id ?? null;
      for (const l of links) t.links.push({ id: d.uid('link'), memberId: organizer, ...l });
      return out;
    },

    async getTrip(ref) {
      await d.wait(140);
      let r: ReturnType<DemoTripDeps['kitResolve']>;
      try {
        r = d.kitResolve(ref);
      } catch {
        return null;
      }
      const t = trips.get(r.e.id);
      // Whoever has the link sees the questions; without one only someone on the plan or the organizer.
      if (!t || (!ref.token && !r.me && !r.org)) return null;
      return clone(view(r.e, t, r.me, r.org));
    },

    async tripAnswer(ref, input) {
      await d.wait(550);
      const { e } = resolveOr(ref, 'invite_not_found');
      if (e.status === 'cancelled') fail('event_cancelled');
      const t = trips.get(e.id);
      if (!t) fail('not_a_trip');
      if (t.phase === 'decided') fail('trip_decided');
      if (ref.token) d.seatByLink(ref.token, input.name);
      const me = d.kitResolve(ref).me;
      if (!me) fail('not_member');

      if (me.status !== 'attending' && me.status !== 'responded') {
        me.status = 'responded';
        me.respondedAt = d.now();
      }
      await d.setParty(ref, { adults: Math.max(1, input.adults), children: Math.max(0, input.children), withMemberIds: input.with });

      const before = t.answers.get(me.id);
      t.answers.set(me.id, {
        noWeeks: [...new Set(input.noWeeks.filter((w) => t.weeks.includes(w)))].sort(),
        length: input.length,
        kinds: [...new Set(input.kinds.filter(isKind))],
        budget: input.budget,
        from: before?.from ?? null,
        to: before?.to ?? null,
        travelBooked: before?.travelBooked ?? false,
        stayBooked: before?.stayBooked ?? false,
        answeredAt: before?.answeredAt ?? d.now(),
      });
      // Suggestions only while the list is open for them.
      if (t.whereOpen && t.phase === 'collect') for (const s of input.suggestions.slice(0, 10)) addOption(t, me.id, s);

      if (!before?.answeredAt && me.userId !== e.organizer.id) {
        const n = countOf(e, t);
        d.notify(e.organizer.id, {
          type: 'response_received',
          kind: 'trip_joined',
          title: `${first(me.person.name)} er med på planleggingen`,
          body: `${e.title} · ${n.adults + n.children} så langt`,
          url: `/event/${e.id}`,
          actor: me.person,
        });
      }
    },

    async tripSuggest(ref, input) {
      await d.wait(160);
      const r = resolveOr(ref, 'not_member');
      if (!r.me || !isActive(r.me.status)) fail('not_member');
      const t = trips.get(r.e.id);
      if (!t || !t.whereOpen) fail('not_a_trip');
      if (r.e.status === 'cancelled') fail('event_cancelled');
      // Once the vote has begun the list stands, except for what the organizer does with it.
      if (t.phase === 'decided' || (t.phase === 'vote' && !r.org)) fail('trip_suggestions_closed');

      if (input.action === 'add') {
        addOption(t, r.me.id, input.option);
        return;
      }
      const o = t.options.find((x) => x.id === input.id);
      if (!o) fail('not_found');
      if (o.memberId !== r.me.id && !r.org) fail('not_allowed');
      if (input.action === 'remove') {
        t.options = t.options.filter((x) => x.id !== o.id);
        t.votes = t.votes.filter((v) => v.optionId !== o.id);
        if (t.chosenOption === o.id) t.chosenOption = null;
        return;
      }
      const title = input.option.title.trim().slice(0, 80);
      if (!title) fail('trip_title_required');
      const url = checkedUrl(input.option.url);
      Object.assign(o, { title, url, stayOre: input.option.stayOre ?? null, travelOre: input.option.travelOre ?? null, personOre: input.option.personOre ?? null, seenOn: d.today() });
    },

    async tripVote(ref, optionIds) {
      await d.wait(160);
      const { e, me } = resolveOr(ref, 'not_member');
      if (!me || !isActive(me.status)) fail('not_member');
      const t = trips.get(e.id);
      if (!t || t.phase !== 'vote') fail('trip_vote_closed');
      const ids = [...new Set(optionIds)];
      if (ids.length > MAX_VOTES) fail('trip_three_votes');
      if (ids.some((id) => !t.options.some((o) => o.id === id))) fail('not_found');
      // The new choice replaces the old one.
      t.votes = [...t.votes.filter((v) => v.memberId !== me.id), ...ids.map((optionId) => ({ optionId, memberId: me.id }))];
    },

    async tripMove(eventId: string, input: TripMoveAction) {
      await d.wait(180);
      const { e, org } = d.kitResolve({ eventId });
      if (!org) fail('not_organizer');
      if (e.status === 'cancelled') fail('event_cancelled');
      const t = trips.get(e.id);
      if (!t) fail('not_a_trip');

      switch (input.action) {
        case 'vote': {
          if (t.phase !== 'collect' || !t.whereOpen) fail('trip_wrong_phase');
          if (t.options.length < 2) fail('trip_two_options');
          t.budgetOre ??= limitOf(e, t);
          t.phase = 'vote';
          t.voteUntil = input.until || plusDays(d.now(), 5);
          tell(e, { type: 'event_updated', kind: 'trip_vote', title: 'Stem på hvor dere skal', body: `${e.title} · velg opptil tre` });
          return;
        }
        case 'collect': {
          if (t.phase !== 'vote') fail('trip_wrong_phase');
          // The votes given are kept: each can change theirs when the vote begins again.
          t.phase = 'collect';
          t.voteUntil = null;
          t.suggestUntil = input.until || null;
          return;
        }
        case 'deadlines': {
          if (input.suggestUntil !== undefined) t.suggestUntil = input.suggestUntil || null;
          if (input.voteUntil !== undefined) t.voteUntil = input.voteUntil || null;
          if (input.bookBy !== undefined) t.bookBy = input.bookBy || null;
          return;
        }
        default:
          fail('unknown_action');
      }
    },

    async tripDecide(eventId: string, decision: TripDecision) {
      await d.wait(500);
      const { e, org } = d.kitResolve({ eventId });
      if (!org) fail('not_organizer');
      const t = trips.get(e.id);
      if (!t) fail('not_a_trip');
      if (e.status === 'cancelled') fail('event_cancelled');
      const place = decision.place.trim().slice(0, 80);
      if (!place) fail('trip_no_place');
      const start = decision.startDate;
      const end = decision.endDate;
      if (!start || !end || end < start || daysBetween(start, end) > 90) fail('trip_bad_days');
      // Days that have been can't be chosen again, unless they already were the days.
      if (start < d.today() && start !== t.startDate) fail('trip_past');

      const chosen = decision.optionId ? t.options.find((o) => o.id === decision.optionId) : undefined;
      const again = t.phase === 'decided';
      const was = { place: t.place, start: t.startDate, end: t.endDate };
      const title = decision.title?.trim().slice(0, 80);
      if (title) e.title = title;
      t.kind = decision.kind || t.kind;
      t.phase = 'decided';
      t.place = place;
      t.startDate = start;
      t.endDate = end;
      t.chosenOption = chosen?.id ?? (again ? t.chosenOption : null);
      t.bookBy = decision.bookBy ?? null;

      e.status = 'confirmed';
      e.selectedDate = start;
      e.endDate = end;
      e.lockedAt = e.lockedAt ?? d.now();
      e.location = { name: place, address: e.location?.name === place ? (e.location.address ?? null) : null };

      if (again) {
        // A yes was to the old days: asked again when none of theirs are left. Otherwise their own days are cut to fit.
        const moved = start > (was.end ?? '') || end < (was.start ?? '');
        for (const m of e.members) {
          const a = t.answers.get(m.id);
          const gone = !!a && ((a.from != null && a.from > end) || (a.to != null && a.to < start));
          if (m.role === 'guest' && m.status === 'attending' && (moved || gone)) {
            m.status = 'invited';
            m.respondedAt = null;
          }
          if (a) {
            const stays = m.status === 'attending' && !moved;
            const own = stays && a.from != null && a.to != null && a.from <= end && a.to >= start;
            a.from = own ? (a.from! < start ? start : a.from) : null;
            a.to = own ? (a.to! > end ? end : a.to) : null;
            // A booking was for the old days too.
            a.travelBooked = stays && a.travelBooked;
            a.stayBooked = stays && a.stayBooked;
          }
        }
        if (was.place !== place || was.start !== start || was.end !== end) {
          tell(e, { type: 'event_updated', kind: 'trip_changed', title: 'Ferien er endret', body: `${place} · ${daysText(start, end)}${moved ? ' · er dere fortsatt med?' : ''}` });
        }
        d.refreshGroups();
        return;
      }

      // What the group chose becomes the first link, so there is something to book from.
      if (chosen?.url) {
        t.links.push({
          id: d.uid('link'),
          kind: chosen.stayOre != null ? 'stay' : 'other',
          title: chosen.title,
          url: chosen.url,
          note: null,
          memberId: chosen.memberId,
        });
      }
      // Being on the planning isn't a yes to the trip: they are asked anew. The organizer is going.
      for (const m of e.members) if (m.userId === e.organizer.id) m.status = 'attending';
      for (const m of e.members) {
        if (m.role === 'guest' && (m.status === 'attending' || m.status === 'responded' || m.status === 'opened')) {
          m.status = 'invited';
          m.respondedAt = null;
        }
      }
      tell(e, { type: 'date_locked', kind: 'trip_decided', title: `Det blir ${place}!`, body: `${daysText(start, end)} · er dere med hele turen eller noen dager?` });
      d.refreshGroups();
    },

    async tripJoin(ref, input) {
      await d.wait(400);
      const { e } = resolveOr(ref, 'invite_not_found');
      if (input.going !== 'all' && input.going !== 'some' && input.going !== 'no') fail('unknown_action');
      const t = trips.get(e.id);
      if (!t) fail('not_a_trip');
      if (t.phase !== 'decided') fail('trip_wrong_phase');
      const from = input.going === 'some' ? (input.from ?? null) : null;
      const to = input.going === 'some' ? (input.to ?? null) : null;
      if (input.going === 'some' && (!from || !to || from < (t.startDate ?? '') || to > (t.endDate ?? '') || to < from)) fail('trip_bad_days');
      if (e.status === 'cancelled') fail('event_cancelled');

      if (ref.token) d.seatByLink(ref.token, input.name);
      const me = d.kitResolve(ref).me;
      if (!me) fail('not_member');
      me.status = input.going === 'no' ? 'declined' : 'attending';
      me.respondedAt = d.now();

      const a = t.answers.get(me.id) ?? blank();
      a.from = from;
      a.to = to;
      if (input.going === 'no') {
        a.travelBooked = false;
        a.stayBooked = false;
      }
      t.answers.set(me.id, a);
      if (input.going !== 'no' && input.party) {
        await d.setParty(ref, { adults: Math.max(1, input.party.adults), children: Math.max(0, input.party.children), withMemberIds: input.party.with });
      }
    },

    async tripBooked(ref, travel, stay) {
      await d.wait(120);
      const r = resolveOr(ref, 'not_member');
      if (!r.me || r.me.status !== 'attending') fail('not_member');
      const t = trips.get(r.e.id);
      if (!t || t.phase !== 'decided') fail('trip_wrong_phase');
      const a = t.answers.get(r.me.id) ?? blank();
      a.travelBooked = travel;
      a.stayBooked = stay;
      t.answers.set(r.me.id, a);
    },

    async tripLink(ref, input) {
      await d.wait(120);
      const r = resolveOr(ref, 'not_member');
      if (!r.org && (!r.me || r.me.status !== 'attending')) fail('not_member');
      const t = trips.get(r.e.id);
      if (!t) fail('not_a_trip');
      if (input.action === 'add') {
        const l = linkOf(input.link);
        if (t.links.length >= 30) fail('trip_too_many');
        t.links.push({ id: d.uid('link'), memberId: r.me?.id ?? null, ...l });
        return;
      }
      const i = t.links.findIndex((l) => l.id === input.id && (r.org || l.memberId === r.me?.id));
      if (i >= 0) t.links.splice(i, 1);
    },
  };

  return {
    methods,
    nightsOf,
    /** Null for a plan that isn't a holiday. */
    waitingOn: (e: PlannerEvent) => {
      const t = trips.get(e.id);
      return t ? waitingOn(e, t) : null;
    },
  };
}
