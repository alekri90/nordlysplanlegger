import { toISODate } from '@/lib/dates';
import { OPEN_TITLE } from '@/lib/planning';
import type { Repository } from '../repository';
import type { AppNotification, EventExpenses, EventMember, ExpenseAsk, Group, KitRef, MessageReaction, PlannerEvent, Poll, PollKind, PollRef, ReactionEmoji, RemindResult } from '../types';

/** What the planning features need from the demo repository (kept there to avoid a cycle). */
export type DemoPlanningDeps = {
  wait: (ms?: number) => Promise<void>;
  uid: (prefix: string) => string;
  now: () => string;
  meId: () => string;
  signedIn: () => boolean;
  findEvent: (id: string) => PlannerEvent;
  findGroup: (id: string) => Group;
  kitResolve: (ref: KitRef) => { e: PlannerEvent; me: EventMember | undefined; org: boolean };
  getsPush: (m: EventMember) => boolean;
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
  messageEvent: (messageId: string) => string | null;
  /** Shares of the expenses per member (per person, adult or family). */
  weightsOf: (e: PlannerEvent) => Map<string, number>;
  /** What each one pays of a full share. */
  percentsOf: (e: PlannerEvent) => Map<string, number>;
  eventOfMember: (memberId: string) => string | null;
  /** Who comes together. */
  householdOf: (e: PlannerEvent, memberId: string) => string;
};

type DemoPoll = {
  id: string;
  eventId: string | null;
  groupId: string | null;
  createdBy: string;
  createdByName: string;
  question: string;
  subtitle: string | null;
  kind: PollKind;
  multiple: boolean;
  guestsCanAdd: boolean;
  closesAt: string | null;
  closedAt: string | null;
  winnerOptionId: string | null;
  createdAt: string;
  /** Where the vorspiel is: only for those on the plan, as in list_polls. */
  festivalPre?: boolean;
  /** Its winner gave the plan its name. */
  namedPlan?: boolean;
  options: { id: string; label: string; url?: string | null; addedByName: string | null }[];
  votes: { optionId: string; voter: string; name: string; at: number }[];
};

const first = (name: string) => name.split(' ')[0] || 'Gjest';

export function createDemoPlanning(d: DemoPlanningDeps) {
  const polls: DemoPoll[] = [];
  const expenses = new Map<string, { id: string; paidBy: string; label: string; amountOre: number; currency?: { code: string; amount: number } | null; at?: number }[]>();
  // «Be alle legge inn utlegg», as event_expense_asks and event_expense_answers.
  const asks = new Map<string, { at: number; by: string; told: Map<string, number> }>();
  const noneAt = new Map<string, number>();
  // As event_expense_shares: member and how it is shared.
  const shares = new Map<string, number>();
  const shareKey = (e: PlannerEvent, memberId: string) => `${e.activityDetails?.splitBy ?? 'person'}:${memberId}`;
  const settled = new Map<string, { from: string; to: string; amountOre: number }[]>();
  const reactions: { messageId: string; userId: string; name: string; emoji: ReactionEmoji; at: number }[] = [];
  let seeded = false;

  /** Mirrors expense_ask_people. */
  const askedPeople = (e: PlannerEvent) => {
    const ask = asks.get(e.id);
    if (!ask || e.status === 'cancelled') return [];
    const list = expenses.get(e.id) ?? [];
    const said = (m: EventMember) => (noneAt.get(m.id) ?? 0) >= ask.at || list.some((x) => x.paidBy === m.id && (x.at ?? 0) >= ask.at);
    const all = e.members.filter((m) => m.status === 'attending' && (m.paysShare !== false || m.userId === ask.by || list.some((x) => x.paidBy === m.id)));
    return all
      .filter((m) => m.userId !== ask.by)
      .map((m) => ({ m, answered: said(m) || (!m.userId && all.some((o) => d.householdOf(e, o.id) === d.householdOf(e, m.id) && (o.userId === ask.by || said(o)))) }));
  };
  const lastDay = (e: PlannerEvent) => e.endDate ?? e.selectedDate ?? '9999';
  const dayOf = (at: number, plus = 0) => {
    const day = new Date(at);
    day.setDate(day.getDate() + plus);
    return toISODate(day);
  };
  const askOver = (e: PlannerEvent) => {
    const ask = asks.get(e.id);
    return !askedPeople(e).some((p) => !p.answered) || (!!ask && dayOf(ask.at) < lastDay(e) && dayOf(Date.now()) > lastDay(e));
  };
  const askOf = (e: PlannerEvent, me: string | undefined, org: boolean): ExpenseAsk | null => {
    const people = askedPeople(e);
    if (!people.length) return null;
    const ask = asks.get(e.id)!;
    const missing = people.filter((p) => !p.answered).map((p) => p.m.id);
    // As expense_ask_until: from the plan, or from the question when that came later.
    const until = dayOf(e.selectedDate && lastDay(e) > dayOf(ask.at) ? Date.parse(`${lastDay(e)}T12:00:00`) : ask.at, 2);
    return {
      by: first(e.members.find((m) => m.userId === ask.by)?.person.name ?? e.organizer.name),
      mine: !!me && missing.includes(me),
      us: !!me && e.members.some((m) => m.id !== me && !m.userId && m.status === 'attending' && d.householdOf(e, m.id) === d.householdOf(e, me)),
      people: org ? people.length : 0,
      missing: org ? missing : [],
      again: org && askOver(e),
      until: org && missing.length && until > dayOf(Date.now()) ? until : null,
    };
  };

  const isClosed = (p: DemoPoll) => !!p.closedAt || (!!p.closesAt && p.closesAt <= d.now());

  /** Who is voting: the event member, or me in the group. */
  function voterOf(p: DemoPoll, ref: PollRef): { key: string; name: string } | null {
    if (p.eventId) {
      try {
        const { me } = d.kitResolve({ eventId: p.eventId, token: ref.token ?? null });
        return me ? { key: me.id, name: first(me.person.name) } : null;
      } catch {
        return null;
      }
    }
    if (!d.signedIn() || !p.groupId) return null;
    const g = d.findGroup(p.groupId);
    const m = g.members.find((x) => x.id === d.meId());
    return m ? { key: d.meId(), name: first(m.name) } : null;
  }

  function canManage(p: DemoPoll): boolean {
    if (!d.signedIn()) return false;
    if (p.eventId) {
      const e = d.findEvent(p.eventId);
      return e.organizer.id === d.meId() || e.members.some((m) => m.userId === d.meId() && m.isCohost);
    }
    const g = d.findGroup(p.groupId!);
    return p.createdBy === d.meId() || g.members.some((m) => m.id === d.meId() && m.role !== 'member');
  }

  function present(p: DemoPoll, ref: PollRef): Poll {
    const voter = voterOf(p, ref);
    return {
      id: p.id,
      eventId: p.eventId,
      groupId: p.groupId,
      question: p.question,
      subtitle: p.subtitle,
      kind: p.kind,
      multiple: p.multiple,
      guestsCanAdd: p.guestsCanAdd,
      closesAt: p.closesAt,
      closed: isClosed(p),
      winnerOptionId: p.winnerOptionId,
      createdAt: p.createdAt,
      createdByName: p.createdByName,
      canManage: canManage(p),
      canVote: !!voter,
      waits: waitsFor(p, voter?.key),
      voters: new Set(p.votes.map((v) => v.voter)).size,
      options: p.options.map((o) => {
        const votes = p.votes.filter((v) => v.optionId === o.id).sort((a, b) => a.at - b.at);
        return { id: o.id, label: o.label, url: o.url ?? null, addedByName: o.addedByName, votes: votes.length, mine: !!voter && votes.some((v) => v.voter === voter.key), voters: votes.map((v) => v.name) };
      }),
    };
  }

  /** A poll on the card evening, so the demo shows one with answers. */
  function seed() {
    if (seeded) return;
    seeded = true;
    try {
      const e = d.findEvent('ev-poker');
      const guests = e.members.filter((m) => m.role === 'guest');
      const p: DemoPoll = {
        id: 'poll-snacks',
        eventId: e.id,
        groupId: null,
        createdBy: e.organizer.id,
        createdByName: first(e.organizer.name),
        question: 'Hva skal vi spise?',
        subtitle: 'Jeg bestiller når datoen er klar',
        kind: 'general',
        multiple: false,
        guestsCanAdd: true,
        closesAt: null,
        closedAt: null,
        winnerOptionId: null,
        createdAt: d.now(),
        options: [
          { id: 'po-pizza', label: 'Pizza', addedByName: null },
          { id: 'po-taco', label: 'Taco', addedByName: null },
          { id: 'po-sushi', label: 'Sushi', addedByName: guests[1] ? first(guests[1].person.name) : null },
        ],
        votes: [],
      };
      guests.slice(0, 5).forEach((m, i) => p.votes.push({ optionId: i % 3 === 2 ? 'po-sushi' : i % 2 ? 'po-taco' : 'po-pizza', voter: m.id, name: first(m.person.name), at: i }));
      polls.push(p);
    } catch {
      // No card evening in this demo state.
    }
    try {
      // Nyttårsaften: Maja suggested taco and it won; dessert is still open.
      const e = d.findEvent('ev-nyttar');
      const voters = e.members.filter((m) => m.status === 'attending');
      const base = { eventId: e.id, groupId: null, createdBy: e.organizer.id, createdByName: first(e.organizer.name), subtitle: null, kind: 'general' as const, multiple: false, guestsCanAdd: true, closesAt: null, createdAt: d.now() };
      const dinner: DemoPoll = {
        ...base,
        id: 'poll-ny-middag',
        question: 'Hva skal vi ha til middag?',
        closedAt: d.now(),
        winnerOptionId: 'po-ny-taco',
        options: [
          { id: 'po-ny-kalkun', label: 'Kalkun', addedByName: null },
          { id: 'po-ny-indrefilet', label: 'Indrefilet', addedByName: null },
          { id: 'po-ny-skalldyr', label: 'Skalldyr', addedByName: null },
          { id: 'po-ny-lam', label: 'Lam', addedByName: null },
          { id: 'po-ny-taco', label: 'Taco', addedByName: 'Maja' },
        ],
        votes: [],
      };
      voters.forEach((m, i) => dinner.votes.push({ optionId: i % 3 === 2 ? 'po-ny-indrefilet' : 'po-ny-taco', voter: m.id, name: first(m.person.name), at: i }));
      const dessert: DemoPoll = {
        ...base,
        id: 'poll-ny-dessert',
        question: 'Hva skal vi ha til dessert?',
        closedAt: null,
        winnerOptionId: null,
        options: [
          { id: 'po-ny-pavlova', label: 'Pavlova', addedByName: null },
          { id: 'po-ny-mousse', label: 'Sjokolademousse', addedByName: null },
          { id: 'po-ny-is', label: 'Is og bær', addedByName: null },
        ],
        votes: [],
      };
      voters.slice(1, 4).forEach((m, i) => dessert.votes.push({ optionId: i ? 'po-ny-pavlova' : 'po-ny-is', voter: m.id, name: first(m.person.name), at: i }));
      polls.push(dinner, dessert);
      // Spleis: Emma bought the taco, Sofie the rockets.
      const org = e.members.find((m) => m.role === 'organizer');
      const sofie = e.members.find((m) => m.person.name.startsWith('Sofie'));
      expenses.set(e.id, [
        ...(org ? [{ id: 'x-ny-mat', paidBy: org.id, label: 'Taco til alle', amountOre: 240000 }] : []),
        ...(sofie ? [{ id: 'x-ny-rak', paidBy: sofie.id, label: 'Raketter', amountOre: 90000 }] : []),
      ]);
    } catch {
      // No nyttårsaften in this demo state.
    }
    // What has been: Marius bought the food for the card evening, and I the Sunday roast.
    for (const [id, bought] of Object.entries({
      'ev-poker-past': [['Marius', 'Pizza og snacks', 120000]],
      'ev-family-past': [['', 'Lammestek', 96000]],
    } as Record<string, [string, string, number][]>)) {
      try {
        const e = d.findEvent(id);
        expenses.set(
          id,
          bought.map(([who, label, amountOre], i) => ({ id: `x-${id}-${i}`, paidBy: e.members.find((m) => (who ? m.person.name.startsWith(who) : m.userId === d.meId()))!.id, label, amountOre })),
        );
      } catch {
        // Not in this demo state.
      }
    }
  }

  const findPoll = (id: string) => {
    const p = polls.find((x) => x.id === id);
    if (!p) throw new Error('Fant ikke avstemningen');
    return p;
  };

  /** Open, and this voter hasn't voted (poll_waits). Not before they have said they are coming, or which days suit them. */
  const waitsFor = (p: DemoPoll, voter: string | undefined) => {
    if (!voter || isClosed(p) || p.festivalPre || p.votes.some((v) => v.voter === voter)) return false;
    if (p.options.length < 2 && !p.guestsCanAdd) return false;
    if (!p.eventId) return !!p.closesAt || Date.parse(p.createdAt) > Date.now() - 30 * 86_400_000;
    const e = d.findEvent(p.eventId);
    const status = e.members.find((m) => m.id === voter)?.status;
    return e.status !== 'cancelled' && e.status !== 'completed' && (status === 'attending' || status === 'responded');
  };
  /** The votes that wait for me, newest first, as on the page: on a plan, or in a gang. */
  const waitingPolls = (ref: PollRef) => {
    seed();
    return polls
      .filter((p) => (ref.eventId ? p.eventId === ref.eventId : p.groupId === ref.groupId) && waitsFor(p, voterOf(p, ref)?.key))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({ id: p.id, question: p.question }));
  };

  /** An open vote on the plan that none of these members has answered. */
  const voteWaits = (eventId: string, members: string[]) => {
    seed();
    return polls.some((p) => p.eventId === eventId && !isClosed(p) && p.options.length >= 2 && !p.votes.some((v) => members.includes(v.voter)));
  };

  /** Poll id → the place it came to, for polls deleted afterwards: the place stays (polls_festival_pre_keep in the database). */
  const placesKept = new Map<string, string>();

  /** The poll about where the vorspiel is, for the festival (demoFestival.ts). */
  const festivalPolls = {
    ask: async (e: PlannerEvent, question: string, options: string[]) => {
      const id = await methods.createPoll({ eventId: e.id, question, subtitle: 'Foreslå et sted, eller si at dere kan være hos deg.', kind: 'general', multiple: true, guestsCanAdd: true, options });
      findPoll(id).festivalPre = true;
      return id;
    },
    state: (pollId: string) => {
      const p = polls.find((x) => x.id === pollId);
      if (!p) return placesKept.has(pollId) ? { open: false, winner: placesKept.get(pollId)! } : null;
      return { open: !isClosed(p), winner: p.options.find((o) => o.id === p.winnerOptionId)?.label ?? null };
    },
    decide: (pollId: string, label: string) => {
      const p = polls.find((x) => x.id === pollId);
      if (!p || isClosed(p)) return;
      p.closedAt = d.now();
      p.winnerOptionId = p.options.find((o) => o.label.toLowerCase() === label.toLowerCase())?.id ?? null;
    },
    remove: (pollId: string) => {
      const i = polls.findIndex((x) => x.id === pollId);
      if (i >= 0) polls.splice(i, 1);
    },
  };

  const methods: Pick<
    Repository,
    | 'listPolls'
    | 'createPoll'
    | 'votePoll'
    | 'addPollOption'
    | 'closePoll'
    | 'reopenPoll'
    | 'deletePoll'
    | 'removePollOption'
    | 'getEventExpenses'
    | 'expenseAction'
    | 'setExpenseShare'
    | 'askForExpenses'
    | 'listMessageReactions'
    | 'toggleMessageReaction'
  > = {
    async listPolls(ref) {
      await d.wait(160);
      seed();
      let eventId: string | null = null;
      let declined = false;
      if (ref.groupId) {
        const g = d.findGroup(ref.groupId);
        if (!d.signedIn() || !g.members.some((m) => m.id === d.meId())) return [];
      } else {
        try {
          const { e, me, org } = d.kitResolve({ eventId: ref.eventId ?? null, token: ref.token ?? null });
          if (!ref.token && !me && !org) return [];
          eventId = e.id;
          declined = me?.status === 'declined';
        } catch {
          return [];
        }
      }
      return polls
        .filter((p) => (ref.groupId ? p.groupId === ref.groupId : p.eventId === eventId))
        .filter((p) => !p.festivalPre || (voterOf(p, ref) && !declined) || canManage(p))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .map((p) => present(p, ref));
    },

    async createPoll(input) {
      await d.wait(300);
      if (!d.signedIn()) throw new Error('Du må logge inn først');
      const question = input.question.trim();
      if (!question) throw new Error('Skriv et spørsmål først');
      const labels = [...new Map(input.options.map((o) => (typeof o === 'string' ? { label: o.trim(), url: null } : { label: o.label.trim(), url: o.url })).filter((o) => o.label).map((o) => [o.label.toLowerCase(), o])).values()];
      if (labels.length < 2 && !input.guestsCanAdd) throw new Error('Legg til minst to alternativer');
      let myName = 'Du';
      if (input.eventId) {
        const e = d.findEvent(input.eventId);
        if (e.organizer.id !== d.meId() && !e.members.some((m) => m.userId === d.meId() && m.isCohost)) throw new Error('Bare arrangøren kan lage avstemninger');
        myName = first(e.members.find((m) => m.userId === d.meId())?.person.name ?? e.organizer.name);
        for (const m of input.quiet ? [] : e.members) {
          if (m.userId && m.userId !== d.meId() && m.status !== 'declined') d.notify(m.userId, { type: 'event_updated', title: `${myName} vil ha svar: ${question}`, body: e.title, url: `/event/${e.id}` });
        }
      } else if (input.groupId) {
        const g = d.findGroup(input.groupId);
        const mine = g.members.find((m) => m.id === d.meId());
        if (!mine) throw new Error('Du er ikke med i gjengen');
        myName = first(mine.name);
      }
      const id = d.uid('poll');
      polls.push({
        id,
        eventId: input.eventId ?? null,
        groupId: input.groupId ?? null,
        createdBy: d.meId(),
        createdByName: myName,
        question: question.slice(0, 120),
        subtitle: input.subtitle?.trim() || null,
        kind: input.kind ?? (input.groupId ? 'idea' : 'general'),
        multiple: !!input.multiple,
        guestsCanAdd: !!input.guestsCanAdd,
        closesAt: input.closesAt ?? null,
        closedAt: null,
        winnerOptionId: null,
        createdAt: d.now(),
        options: labels.map((o) => ({ id: d.uid('po'), label: o.label.slice(0, 80), url: o.url, addedByName: null })),
        votes: [],
      });
      return id;
    },

    async votePoll(pollId, optionIds, ref) {
      await d.wait(180);
      const p = findPoll(pollId);
      if (isClosed(p)) throw new Error('Avstemningen er avsluttet');
      const voter = voterOf(p, ref);
      if (!voter) throw new Error('Du er ikke med på dette');
      if (!p.multiple && optionIds.length > 1) throw new Error('Du kan bare velge ett svar');
      p.votes = p.votes.filter((v) => v.voter !== voter.key);
      for (const id of optionIds) if (p.options.some((o) => o.id === id)) p.votes.push({ optionId: id, voter: voter.key, name: voter.name, at: Date.now() });
    },

    async addPollOption(pollId, label, ref, url) {
      await d.wait(200);
      const p = findPoll(pollId);
      if (isClosed(p)) throw new Error('Avstemningen er avsluttet');
      const voter = voterOf(p, ref);
      if (!canManage(p) && (!voter || !p.guestsCanAdd)) throw new Error('Det har du ikke lov til');
      const text = label.trim();
      if (!text) throw new Error('Skriv et alternativ først');
      let option = p.options.find((o) => o.label.toLowerCase() === text.toLowerCase());
      if (!option) {
        option = { id: d.uid('po'), label: text.slice(0, 80), url: url ?? null, addedByName: voter?.name ?? null };
        p.options.push(option);
      }
      if (voter) {
        if (!p.multiple) p.votes = p.votes.filter((v) => v.voter !== voter.key);
        if (!p.votes.some((v) => v.voter === voter.key && v.optionId === option!.id)) p.votes.push({ optionId: option.id, voter: voter.key, name: voter.name, at: Date.now() });
      }
    },

    async closePoll(pollId, winnerOptionId) {
      await d.wait(250);
      const p = findPoll(pollId);
      if (!canManage(p)) throw new Error('Det har du ikke lov til');
      p.closedAt = p.closedAt ?? d.now();
      p.winnerOptionId = winnerOptionId;
      const winner = p.options.find((o) => o.id === winnerOptionId);
      if (winner && p.kind === 'place' && p.eventId) d.findEvent(p.eventId).location = { name: winner.label, address: null, detailsPending: false };
      // As poll_names_plan: only a plan without a name of its own.
      if (winner && p.kind === 'idea' && p.eventId) {
        const e = d.findEvent(p.eventId);
        if (e.title === OPEN_TITLE || (p.namedPlan && p.options.some((o) => o.label === e.title))) {
          e.title = winner.label;
          p.namedPlan = true;
        }
      }
    },

    async reopenPoll(pollId) {
      await d.wait(200);
      const p = findPoll(pollId);
      if (!canManage(p)) throw new Error('Det har du ikke lov til');
      p.closedAt = null;
      p.closesAt = null;
      p.winnerOptionId = null;
    },

    async deletePoll(pollId) {
      await d.wait(200);
      const p = findPoll(pollId);
      if (!canManage(p)) throw new Error('Det har du ikke lov til');
      const winner = p.options.find((o) => o.id === p.winnerOptionId);
      if (p.festivalPre && winner) placesKept.set(p.id, winner.label);
      polls.splice(polls.indexOf(p), 1);
    },

    async removePollOption(optionId) {
      await d.wait(200);
      const p = polls.find((x) => x.options.some((o) => o.id === optionId));
      if (!p) return;
      if (!canManage(p)) throw new Error('Det har du ikke lov til');
      if (p.closedAt) throw new Error('Avstemningen er avsluttet');
      p.options = p.options.filter((o) => o.id !== optionId);
      p.votes = p.votes.filter((v) => v.optionId !== optionId);
    },

    async getEventExpenses(ref) {
      await d.wait(160);
      seed();
      let r: ReturnType<DemoPlanningDeps['kitResolve']>;
      try {
        r = d.kitResolve(ref);
      } catch {
        return null;
      }
      const { e, me, org } = r;
      if (!me && !org) return null;
      const list = expenses.get(e.id) ?? [];
      const weights = d.weightsOf(e);
      const out: EventExpenses = {
        me: me?.id ?? null,
        organizer: org,
        splitBy: e.activityDetails?.splitBy ?? 'person',
        members: e.members
          .filter((m) => m.status === 'attending' || list.some((x) => x.paidBy === m.id))
          .sort((a, b) => Number(b.role === 'organizer') - Number(a.role === 'organizer'))
          .map((m) => ({ id: m.id, name: first(m.person.name), shares: m.status === 'attending' && m.paysShare !== false, weight: weights.get(m.id) ?? 0, household: d.householdOf(e, m.id), percent: d.percentsOf(e).get(m.id) ?? 100 })),
        expenses: list.map((x) => ({ ...x, currency: x.currency ?? null, mine: x.paidBy === me?.id })),
        settled: [...(settled.get(e.id) ?? [])],
        ask: askOf(e, me?.id, org),
      };
      return out;
    },

    /** Mirrors set_expense_share. */
    async setExpenseShare(memberId, percent) {
      await d.wait(200);
      const eventId = d.eventOfMember(memberId);
      if (!eventId) throw new Error('not_organizer');
      const { e, org } = d.kitResolve({ eventId });
      if (!org) throw new Error('not_organizer');
      const family = e.activityDetails?.splitBy === 'family';
      for (const m of e.members.filter((x) => x.id === memberId || (family && d.householdOf(e, x.id) === d.householdOf(e, memberId)))) {
        if (percent < 100) shares.set(shareKey(e, m.id), percent);
        else shares.delete(shareKey(e, m.id));
      }
    },

    async expenseAction(ref, input) {
      await d.wait(220);
      const { e, me, org } = d.kitResolve(ref);
      if (!me && !org) throw new Error('Du er ikke med på dette');
      const list = expenses.get(e.id) ?? [];
      expenses.set(e.id, list);
      if (input.action === 'add') {
        if (!me) throw new Error('Du er ikke med på dette');
        if (!input.label.trim() || input.amountOre < 1) throw new Error('Skriv hva og hvor mye');
        if (input.currency && !(input.currency.amount > 0)) throw new Error('Skriv hva og hvor mye');
        list.push({ id: d.uid('x'), paidBy: me.id, label: input.label.trim().slice(0, 80), amountOre: input.amountOre, currency: input.currency ?? null, at: Date.now() });
      } else if (input.action === 'none') {
        if (!me) throw new Error('Du er ikke med på dette');
        noneAt.set(me.id, Date.now());
      } else if (input.action === 'remove') {
        const i = list.findIndex((x) => x.id === input.expenseId && (x.paidBy === me?.id || org));
        if (i >= 0) list.splice(i, 1);
      } else {
        if (!org && me?.id !== input.from && me?.id !== input.to) throw new Error('Det har du ikke lov til');
        const done = (settled.get(e.id) ?? []).filter((s) => !(s.from === input.from && s.to === input.to));
        if (input.action === 'settle') done.push({ from: input.from, to: input.to, amountOre: input.amountOre });
        settled.set(e.id, done);
      }
    },

    /** Mirrors ask_for_expenses. */
    async askForExpenses(eventId) {
      await d.wait(200);
      const { e, org } = d.kitResolve({ eventId });
      if (!org) throw new Error('not_organizer');
      const fresh = askOver(e);
      if (fresh) asks.set(e.id, { at: Date.now(), by: d.meId(), told: asks.get(e.id)?.told ?? new Map() });
      const { told } = asks.get(e.id)!;
      const all = askedPeople(e).filter((p) => !p.answered).map((p) => p.m);
      if (!all.length) {
        asks.delete(e.id);
        throw new Error('Det er ingen andre å spørre ennå');
      }
      const sent = all.filter((m) => m.userId && (fresh || Date.now() - (told.get(m.id) ?? 0) > 12 * 3600_000));
      const by = first(e.members.find((m) => m.userId === d.meId())?.person.name ?? e.organizer.name);
      for (const m of sent) {
        told.set(m.id, Date.now());
        d.notify(m.userId!, { type: 'event_updated', kind: 'expenses_ask', title: `${by} spør: Har du lagt ut for noe?`, body: `${e.title} – legg det inn, eller svar at du ikke har noe.`, url: `/event/${e.id}?fane=penger` });
      }
      const ids = (ms: EventMember[]) => ms.map((m) => m.id);
      const out: RemindResult = { sent: sent.length, withoutAccount: all.filter((m) => !m.userId).length, reached: ids(sent.filter(d.getsPush)), recent: ids(all.filter((m) => d.getsPush(m) && !sent.includes(m))), unreached: ids(all.filter((m) => !d.getsPush(m))) };
      return out;
    },

    async listMessageReactions(eventId) {
      await d.wait(100);
      const out = new Map<string, MessageReaction>();
      for (const r of [...reactions].sort((a, b) => a.at - b.at)) {
        if (d.messageEvent(r.messageId) !== eventId) continue;
        const key = `${r.messageId}|${r.emoji}`;
        const cur = out.get(key) ?? { messageId: r.messageId, emoji: r.emoji, count: 0, mine: false, names: [] };
        cur.count += 1;
        cur.mine = cur.mine || r.userId === d.meId();
        cur.names.push(r.name);
        out.set(key, cur);
      }
      return [...out.values()];
    },

    async toggleMessageReaction(messageId, emoji) {
      await d.wait(120);
      const eventId = d.messageEvent(messageId);
      if (!eventId || !d.signedIn()) throw new Error('Du er ikke med på dette');
      const e = d.findEvent(eventId);
      const me = e.members.find((m) => m.userId === d.meId());
      if (!me && e.organizer.id !== d.meId()) throw new Error('Du er ikke med på dette');
      const i = reactions.findIndex((r) => r.messageId === messageId && r.userId === d.meId() && r.emoji === emoji);
      if (i >= 0) reactions.splice(i, 1);
      else reactions.push({ messageId, userId: d.meId(), name: first(me?.person.name ?? e.organizer.name), emoji, at: Date.now() });
    },
  };

  return Object.assign(methods, {
    festivalPolls,
    voteWaits,
    waitingPolls,
    expensesOf: (eventId: string) => {
      seed();
      return (expenses.get(eventId) ?? []).map((x) => ({ paidBy: x.paidBy, amountOre: x.amountOre }));
    },
    settledOf: (eventId: string) => settled.get(eventId) ?? [],
    percentOf: (e: PlannerEvent, memberId: string) => shares.get(shareKey(e, memberId)) ?? 100,
    /** «Har du lagt ut for noe?» waits for this member. */
    expensesWait: (e: PlannerEvent, memberId: string) => askedPeople(e).some((p) => p.m.id === memberId && !p.answered),
    /** The money is collected: nobody is asked any more. */
    closeAsk: (eventId: string) => void asks.delete(eventId),
  });
}
