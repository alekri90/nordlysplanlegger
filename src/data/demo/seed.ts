import { defaultCoverFor, unsplash } from '@/lib/categories';
import { addDays, monthKey, monthName, today, weekday } from '@/lib/dates';
import { upcomingNow } from '@/data/festivals';
import { blankPlan, payDeadline, readPlan, seatOre, type FestivalTableChoice, type FestivalWish } from '@/lib/festival';
import type { SignupOrder, SignupOther } from '@/lib/festivalSignup';
import { festivalPreset } from '@/lib/festivalCatalog';
import { defaultWeeks, likelyDays, mondayOfWeek, suggestDeadline, tripYears } from '@/lib/trip';
import type { AppNotification, Discoverability, EventMember, Group, GroupMember, Person, PlannerEvent, Profile, RoleRequest } from '../types';
import type { createDemoFestival } from './demoFestival';
import type { DemoParty, DemoTrip, DemoTripAnswer } from './demoTrip';

/**
 * Realistic demo data, generated relative to today so the app always looks alive.
 * Used when no Supabase project is configured.
 */

const portrait = (kind: 'women' | 'men', n: number) => `https://randomuser.me/api/portraits/${kind}/${n}.jpg`;

export const ME: Profile = {
  id: 'u-emma',
  name: 'Emma Larsen',
  username: 'emmal',
  avatarUrl: portrait('women', 44),
  bio: 'Badstu, kortspill og lange middager.',
  discoverability: 'everyone',
  onboarded: true,
  tier: 'free',
  email: 'emma@example.com',
};

export const PEOPLE: Record<string, Person> = {
  emma: ME,
  maja: { id: 'u-maja', name: 'Maja Nilsen', username: 'maja', avatarUrl: portrait('women', 68) },
  sofie: { id: 'u-sofie', name: 'Sofie Berg', username: 'sofieb', avatarUrl: portrait('women', 65) },
  ida: { id: 'u-ida', name: 'Ida Hansen', username: 'ida.h', avatarUrl: portrait('women', 12) },
  nora: { id: 'u-nora', name: 'Nora Johansen', username: 'noraj', avatarUrl: portrait('women', 33) },
  thea: { id: 'u-thea', name: 'Thea Olsen', username: 'thea', avatarUrl: portrait('women', 90) },
  ingrid: { id: 'u-ingrid', name: 'Ingrid Dahl', username: 'ingrid', avatarUrl: portrait('women', 50) },
  hanna: { id: 'u-hanna', name: 'Hanna Lie', username: 'hannalie', avatarUrl: portrait('women', 21) },
  marius: { id: 'u-marius', name: 'Marius Holm', username: 'marius', avatarUrl: portrait('men', 32) },
  jonas: { id: 'u-jonas', name: 'Jonas Strand', username: 'jonas.s', avatarUrl: portrait('men', 45) },
  henrik: { id: 'u-henrik', name: 'Henrik Moen', username: 'henrikm', avatarUrl: portrait('men', 52) },
  andreas: { id: 'u-andreas', name: 'Andreas Bakke', username: 'andreasb', avatarUrl: portrait('men', 11) },
  erik: { id: 'u-erik', name: 'Erik Lund', username: 'eriklund', avatarUrl: portrait('men', 75) },
  kristian: { id: 'u-kristian', name: 'Kristian Vik', username: 'kvik', avatarUrl: null },
  mamma: { id: 'u-mamma', name: 'Mamma', username: 'anne.larsen', avatarUrl: portrait('women', 79) },
  pappa: { id: 'u-pappa', name: 'Pappa', username: 'per.larsen', avatarUrl: portrait('men', 81) },
  lars: { id: 'u-lars', name: 'Lars Larsen', username: 'larsl', avatarUrl: portrait('men', 36) },
};

const P = PEOPLE;

/** People Emma hasn't planned with yet — only reachable through search (respecting their privacy). */
export const STRANGERS: (Person & { username: string; discoverability: Discoverability })[] = [
  { id: 'u-thomas', name: 'Thomas Berg', username: 'thomas', avatarUrl: portrait('men', 22), discoverability: 'everyone' },
  { id: 'u-petter', name: 'Petter Kortsen', username: 'kortpetter', avatarUrl: portrait('men', 61), discoverability: 'everyone' },
  { id: 'u-martin', name: 'Martin Aas', username: 'martin', avatarUrl: portrait('men', 18), discoverability: 'friends_of_friends' },
  { id: 'u-alex', name: 'Alexander Kristensen', username: 'alexk', avatarUrl: portrait('men', 41), discoverability: 'everyone' },
  { id: 'u-silje', name: 'Silje Moe', username: 'siljem', avatarUrl: portrait('women', 26), discoverability: 'nobody' },
];

/** What Emma's friends have tapped in Oppdag. */
export const DEMO_INTERESTS: [string, Record<string, 'interested' | 'going'>][] = [
  [P.sofie.id, { 'sommerbris-2027': 'going', 'palmesus-2027': 'going' }],
  [P.jonas.id, { 'sommerbris-2027': 'going' }],
  [P.maja.id, { 'sommerbris-2027': 'interested', 'canal-street-2027': 'interested' }],
  [P.marius.id, { 'palmesus-2027': 'interested' }],
];

/** What people have ticked as done in Oppdag, days ago. */
export const DEMO_DONE: [string, Record<string, number>][] = [[ME.id, { 'idea:gokart': 12, 'idea:bowling': 40, 'idea:minigolf': 160 }]];

export interface DemoFriendship {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

/** Emma's friends, two incoming requests, and a few friendships between others (for "felles venner"). */
function seedFriendships(): DemoFriendship[] {
  const f = (a: Person | string, b: Person | string, status: DemoFriendship['status'] = 'accepted', minutesAgo = 60 * 24 * 60): DemoFriendship => {
    const requesterId = typeof a === 'string' ? a : a.id;
    const addresseeId = typeof b === 'string' ? b : b.id;
    return { id: `f-${requesterId}-${addresseeId}`, requesterId, addresseeId, status, createdAt: iso(minutesAgo) };
  };
  return [
    f(ME, P.maja), f(P.sofie, ME), f(ME, P.ida), f(P.nora, ME), f(ME, P.marius), f(P.jonas, ME), f(ME, P.lars), f(P.erik, ME),
    // Incoming requests with context.
    f(P.henrik, ME, 'pending', 60 * 5),
    f(P.andreas, ME, 'pending', 60 * 26),
    // Among others → mutual friends.
    f(P.marius, 'u-thomas'), f(P.jonas, 'u-thomas'), f(P.erik, 'u-thomas'),
    f(P.marius, 'u-petter'), f(P.sofie, 'u-martin'), f(P.maja, P.thea), f(P.ida, P.thea),
    f(P.marius, P.jonas), f(P.sofie, P.maja),
  ];
}

const gm = (person: Person, role: GroupMember['role'] = 'member'): GroupMember => ({ ...person, memberId: `gm-${person.id}`, role });
const guest = (id: string, name: string): GroupMember => ({ id, name, isGuest: true, memberId: `gm-${id}`, role: 'member' });

/** Next date (strictly after `from` + minGap days) that falls on weekday `wd`. */
function nextWeekday(from: string, wd: number, minGap = 1): string {
  let d = addDays(from, minGap);
  while (weekday(d) !== wd) d = addDays(d, 1);
  return d;
}

const iso = (offsetMinutes: number) => new Date(Date.now() - offsetMinutes * 60_000).toISOString();

const AUFGUSS_ID = 'ev-aufguss';
const MY_AUFGUSS_ID = 'ev-aufguss-mester';
/** The demo nyttårsaften (its bring list and households live with the kit, its polls with the planning). */
export const NEW_YEAR_ID = 'ev-nyttar';
/** The demo sommerfest, my own: a program, a last day to sign up, and everybody may bring one. */
export const SUMMER_ID = 'ev-sommerfest';
/** «Ferie 2027»: collecting answers and suggestions. Its questions and suggestions live with the trip. */
export const FERIE_ID = 'ev-ferie';
/** A taco evening at Sofie's, where I am a guest and there is something to answer. */
export const TACO_ID = 'ev-taco';
/** «Kreta»: decided, the organizer's own. */
export const KRETA_ID = 'ev-kreta';
/** A festival Marius plans: the day is chosen, and I am asked if I come. */
const FESTIVAL_ID = 'ev-festival';
/** One of my own, sent out: somebody is in every step on the way to a seat. */
const MY_FESTIVAL_ID = 'ev-festival-min';

/** What has happened in the two festivals: who can when, and what they have answered and paid. */
export function seedFestivals(events: PlannerEvent[], seed: ReturnType<typeof createDemoFestival>['seed']) {
  const w = (...list: FestivalWish[]) => list;
  const send = (e: PlannerEvent, table: FestivalTableChoice) => ({ action: 'send_out' as const, days: [e.selectedDate!], goalTables: 2, deadline: payDeadline(e.selectedDate!, 7) ?? new Date(Date.now() + 7 * 86_400_000).toISOString(), ...table });
  const people = (e: PlannerEvent) => (p: Person) => e.members.find((m) => m.userId === p.id)!;

  const theirs = events.find((e) => e.id === FESTIVAL_ID);
  if (theirs) {
    const at = people(theirs);
    const plan = readPlan(theirs.activityDetails?.festival);
    const kind = plan?.categories[plan.categories.length - 1];
    const table: FestivalTableChoice = { category: kind?.name ?? null, priceOre: seatOre(kind?.tableOre ?? 2_400_000, plan?.table.min ?? 8), seatsMin: plan?.table.min ?? 8, seatsMax: plan?.table.max ?? 10 };
    seed(theirs, {
      choices: { table, pre: true },
      wishes: Object.fromEntries([PEOPLE.marius, PEOPLE.jonas, PEOPLE.maja, PEOPLE.henrik, PEOPLE.sofie, PEOPLE.andreas, PEOPLE.thea].map((p, i) => [at(p).id, i % 3 ? w('want', 'can') : w('want', 'no')])),
      party: { [at(PEOPLE.jonas).id]: ['Silje'] },
      then: ({ sendOut, act, manage, view, decide }) => {
        sendOut(theirs, send(theirs, table), false, decide);
        for (const p of [PEOPLE.jonas, PEOPLE.maja, PEOPLE.henrik, PEOPLE.sofie]) {
          const m = at(p);
          act(theirs, m, { action: 'set', priceOre: table.priceOre, names: p === PEOPLE.jonas ? ['Silje'] : [], others: null });
          const o = view(theirs, m, true, true)!.mine!.orders[0];
          if (p !== PEOPLE.sofie) act(theirs, m, { action: 'pay', orderId: o.id, paid: true, amountOre: o.amountOre });
          if (p !== PEOPLE.sofie && p !== PEOPLE.henrik) manage(theirs, { action: 'answer', orderId: o.id, answer: 'confirm' });
        }
      },
    });
  }

  const mine = events.find((e) => e.id === MY_FESTIVAL_ID);
  if (!mine) return;
  const at = people(mine);
  const table: FestivalTableChoice = { category: 'Langbord', priceOre: 180_000, seatsMin: 8, seatsMax: 10 };
  seed(mine, {
    choices: { table, pre: false },
    wishes: Object.fromEntries(mine.members.filter((m) => m.status === 'attending').map((m) => [m.id, w('want', 'can')])),
    party: { [at(PEOPLE.emma).id]: ['Filip'], [at(PEOPLE.jonas).id]: ['Silje'], [at(PEOPLE.erik).id]: ['Julie'] },
    then: ({ sendOut, act, manage, view, decide }) => {
      sendOut(mine, send(mine, table), false, decide);
      const set = (p: Person, names: string[] = [], others: SignupOther[] | null = null) => {
        act(mine, at(p), { action: 'set', priceOre: table.priceOre, names, others });
        return view(mine, at(p), true, true)!.mine!.orders[0];
      };
      const pay = (p: Person, o: SignupOrder) => act(mine, at(p), { action: 'pay', orderId: o.id, paid: true, amountOre: o.amountOre });
      const jonas = set(PEOPLE.jonas, ['Silje']);
      const maja = set(PEOPLE.maja, [], [{ memberId: at(PEOPLE.sofie).id }]);
      for (const [p, o] of [[PEOPLE.jonas, jonas], [PEOPLE.maja, maja]] as const) {
        pay(p, o);
        manage(mine, { action: 'answer', orderId: o.id, answer: 'confirm' });
      }
      act(mine, at(PEOPLE.sofie), { action: 'yes' });
      pay(PEOPLE.henrik, set(PEOPLE.henrik));
      const later = (p: Person, days: number, note: string) => {
        const o = set(p);
        act(mine, at(p), { action: 'wait', orderId: o.id, until: addDays(today(), days), note });
        return o;
      };
      later(PEOPLE.andreas, 12, 'Får lønn den 12.');
      manage(mine, { action: 'answer', orderId: later(PEOPLE.thea, 10, '').id, answer: 'wait_yes' });
      set(PEOPLE.ida);
    },
  });
}

/** The holiday year worth planning for, the weeks to choose between, and a Saturday-to-Saturday week 28 next summer. */
function ferieDates(t: string) {
  const year = tripYears(t)[0];
  const weeks = defaultWeeks(year, t);
  let kreta = likelyDays(mondayOfWeek(year, 28), 'week');
  if (kreta.start <= t) kreta = likelyDays(mondayOfWeek(year + 1, 28), 'week');
  return { year, weeks, kreta };
}

/** Households of the two holidays, in the activity kit's party store (who comes with whom, extra adults and children). */
export function tripPartySeeds(eventId: string): [string, DemoParty][] {
  const m = (pid: string) => `${eventId}-m-${pid}`;
  const party = (household: string | null, extraAdults: number, children: number): DemoParty => ({ household, extraAdults, children, set: true });
  if (eventId === FERIE_ID) {
    return [
      // The organizer with a partner and a child who has no invitation of their own.
      [m(P.maja.id), party(null, 1, 1)],
      [m(P.jonas.id), party('h-ferie-jt', 0, 1)],
      [m(P.thea.id), party('h-ferie-jt', 0, 1)],
      [m(P.ida.id), party(null, 0, 0)],
    ];
  }
  if (eventId === KRETA_ID) {
    return [
      [m(ME.id), party(null, 0, 0)],
      [m(P.maja.id), party(null, 1, 1)],
      [m(P.jonas.id), party('h-kreta-jt', 0, 1)],
      [m(P.thea.id), party('h-kreta-jt', 0, 1)],
      [m(P.ida.id), party(null, 0, 0)],
    ];
  }
  return [];
}

/** The two holidays' questions, answers, suggestions and links (the trip itself: its rows, answers and bookings). */
export function seedTrips(): DemoTrip[] {
  const t = today();
  const { weeks, kreta } = ferieDates(t);
  const answer = (o: Partial<DemoTripAnswer>): DemoTripAnswer => ({
    noWeeks: [],
    length: null,
    kinds: [],
    budget: null,
    from: null,
    to: null,
    travelBooked: false,
    stayBooked: false,
    answeredAt: null,
    ...o,
  });
  const f = (pid: string) => `${FERIE_ID}-m-${pid}`;
  const k = (pid: string) => `${KRETA_ID}-m-${pid}`;

  // Budgets 2, 1, 2, 1: the lowest is 10 000 kr each. Three households have answered, so it counts when they vote.
  const ferie: DemoTrip = {
    eventId: FERIE_ID,
    phase: 'collect',
    whenOpen: true,
    whereOpen: true,
    whatOpen: true,
    weeks,
    startDate: null,
    endDate: null,
    place: null,
    kind: null,
    suggestUntil: suggestDeadline(10),
    voteUntil: null,
    bookBy: null,
    chosenOption: null,
    budgetOre: null,
    options: [
      { id: 'opt-ferie-kreta', title: 'Kreta', url: 'https://www.airbnb.no/rooms/10284467', stayOre: 3_600_000, travelOre: 250_000, personOre: null, seenOn: t, memberId: f(P.jonas.id) },
      { id: 'opt-ferie-lofoten', title: 'Rorbu i Lofoten', url: null, stayOre: 2_400_000, travelOre: 180_000, personOre: null, seenOn: t, memberId: f(P.ida.id) },
      { id: 'opt-ferie-rhodos', title: 'Charter til Rhodos', url: null, stayOre: null, travelOre: null, personOre: 1_150_000, seenOn: t, memberId: f(P.maja.id) },
    ],
    votes: [],
    answers: new Map<string, DemoTripAnswer>([
      [f(P.maja.id), answer({ noWeeks: [weeks[1]], length: 'week', kinds: ['house', 'cabin'], budget: 2, answeredAt: iso(60 * 24 * 3) })],
      [f(P.jonas.id), answer({ noWeeks: [weeks[0], weeks[1]], length: 'week', kinds: ['house'], budget: 1, answeredAt: iso(60 * 24 * 2) })],
      [f(P.thea.id), answer({ noWeeks: [weeks[0]], length: 'two_weeks', kinds: ['house', 'city'], budget: 2, answeredAt: iso(60 * 24 * 2) })],
      [f(P.ida.id), answer({ noWeeks: [weeks[5]], length: 'week', kinds: ['charter', 'city'], budget: 1, answeredAt: iso(60 * 24) })],
    ]),
    links: [],
  };

  // Five going: Ida the first four nights, Thea the last three. Some have booked.
  const kretaTrip: DemoTrip = {
    eventId: KRETA_ID,
    phase: 'decided',
    whenOpen: false,
    whereOpen: false,
    whatOpen: false,
    weeks: [],
    startDate: kreta.start,
    endDate: kreta.end,
    place: 'Kreta',
    kind: 'house',
    suggestUntil: null,
    voteUntil: null,
    bookBy: addDays(t, 21),
    chosenOption: null,
    budgetOre: null,
    options: [],
    votes: [],
    answers: new Map<string, DemoTripAnswer>([
      [k(ME.id), answer({ travelBooked: true, stayBooked: true, answeredAt: iso(60 * 24 * 10) })],
      [k(P.maja.id), answer({ travelBooked: true, answeredAt: iso(60 * 24 * 9) })],
      [k(P.jonas.id), answer({ stayBooked: true, answeredAt: iso(60 * 24 * 9) })],
      [k(P.thea.id), answer({ from: addDays(kreta.end, -3), to: kreta.end, answeredAt: iso(60 * 24 * 8) })],
      [k(P.ida.id), answer({ from: kreta.start, to: addDays(kreta.start, 4), answeredAt: iso(60 * 24 * 8) })],
    ]),
    links: [
      { id: 'link-kreta-fly', kind: 'travel', title: 'Flyene til Chania', url: 'https://www.skyscanner.no/', note: 'Tur–retur fra Oslo', memberId: k(ME.id) },
      { id: 'link-kreta-hus', kind: 'stay', title: 'Huset ved havet', url: 'https://www.airbnb.no/rooms/10284467', note: null, memberId: k(P.maja.id) },
    ],
  };
  return [ferie, kretaTrip];
}
/** The coming Tuesday (at least two days away). */
const aufgussDay = (t: string) => nextWeekday(t, 1, 2);
/** Maja's, where Emma is the sauna master. */
const myAufgussDay = (t: string) => addDays(aufgussDay(t), 30);

/** The sauna master's yes behind the demo Aufguss (kept apart from the events, like role_requests). */
export function seedRoleRequests(): (RoleRequest & { organizerId: string })[] {
  const date = aufgussDay(today());
  return [
    {
      id: 'rr-aufguss',
      organizerId: ME.id,
      activityType: 'aufguss',
      roleKey: 'sauna_master',
      roleLabel: 'Badstumester',
      title: 'Aufguss',
      timeHint: 'exact',
      startTime: '19:00',
      placeName: 'Sørenga badstue',
      note: null,
      mode: 'each',
      status: 'open',
      createdAt: iso(60 * 24 * 5),
      dates: [
        {
          id: 'rd-aufguss',
          date,
          eventId: AUFGUSS_ID,
          assignedCandidateId: 'rc-kari',
          eventCancelled: false,
          inviteNow: true,
          theme: 'Fullmåne',
          answers: [{ candidateId: 'rc-kari', answer: true }],
        },
      ],
      candidates: [{ id: 'rc-kari', userId: null, name: 'Kari Bakken', token: 'badstumester-demo', reply: null, answeredAt: iso(60 * 24 * 4) }],
    },
    {
      id: 'rr-aufguss-mester',
      organizerId: P.maja.id,
      activityType: 'aufguss',
      roleKey: 'sauna_master',
      roleLabel: 'Badstumester',
      title: 'Aufguss',
      timeHint: 'exact',
      startTime: '18:30',
      placeName: 'Sørenga badstue',
      note: null,
      mode: 'each',
      status: 'open',
      createdAt: iso(60 * 24 * 3),
      dates: [
        {
          id: 'rd-aufguss-mester',
          date: myAufgussDay(today()),
          eventId: MY_AUFGUSS_ID,
          assignedCandidateId: 'rc-emma',
          eventCancelled: false,
          inviteNow: true,
          theme: null,
          answers: [{ candidateId: 'rc-emma', answer: true }],
        },
      ],
      candidates: [{ id: 'rc-emma', userId: ME.id, name: ME.name, token: 'badstumester-emma-demo', reply: null, answeredAt: iso(60 * 24 * 2) }],
    },
  ];
}

function member(
  eventId: string,
  person: Person,
  status: EventMember['status'],
  opts: { organizer?: boolean; unavailable?: string[]; /** Who invited them; the organizer unless said. */ by?: Person } = {},
): EventMember {
  return {
    id: `${eventId}-m-${person.id}`,
    person,
    userId: person.id,
    role: opts.organizer ? 'organizer' : 'guest',
    status,
    unavailableOptionIds: opts.unavailable ?? [],
    respondedAt: status === 'invited' || status === 'opened' ? null : iso(60 * 20),
    invitedBy: opts.organizer ? null : (opts.by ?? ME).id,
  };
}

export interface DemoState {
  signedIn: boolean;
  me: Profile;
  friendships: DemoFriendship[];
  events: PlannerEvent[];
  groups: Group[];
  notifications: AppNotification[];
  /** Guest identity used when the invitation page is opened while signed out. */
  guestName: string | null;
}

export function createSeed(): DemoState {
  const t = today();

  // --- Badstu med jentene: confirmed, next Saturday at 18 -------------------
  const badstuDate = nextWeekday(t, 5, 4);
  const badstuOptions = [addDays(badstuDate, -1), badstuDate, addDays(badstuDate, 6), addDays(badstuDate, 7)].map((date, i) => ({
    id: `ev-badstu-o${i}`,
    date,
  }));
  const badstu: PlannerEvent = {
    id: 'ev-badstu',
    title: 'Badstu med jentene',
    category: 'sauna',
    coverImageUrl: unsplash('1579457870378-16e766c0c266'),
    status: 'confirmed',
    dateMode: 'poll',
    organizer: ME,
    groupId: 'g-jentene',
    periodLabel: monthName(monthKey(badstuDate)),
    timeHint: 'exact',
    startTime: '18:00',
    selectedDate: badstuDate,
    selectedOptionId: 'ev-badstu-o1',
    location: { name: 'Sørenga sjøbad', address: 'Oslo', detailsPending: true },
    description: 'Vi tar badstu, kaldbad og mat etterpå. Ta med håndkle og badetøy!',
    options: badstuOptions,
    members: [
      member('ev-badstu', ME, 'attending', { organizer: true }),
      member('ev-badstu', P.maja, 'attending'),
      member('ev-badstu', P.sofie, 'attending'),
      member('ev-badstu', P.ida, 'attending', { unavailable: ['ev-badstu-o0'] }),
      member('ev-badstu', P.nora, 'attending'),
      member('ev-badstu', P.thea, 'attending', { unavailable: ['ev-badstu-o3'], by: P.maja }),
      member('ev-badstu', P.ingrid, 'attending', { by: P.maja }),
      member('ev-badstu', P.hanna, 'declined', { unavailable: ['ev-badstu-o1', 'ev-badstu-o2'] }),
    ],
    inviteToken: 'badstu-demo',
    photos: [],
    // Every other week: the dates ahead show in Kalender.
    series: {
      id: 'series-badstu',
      unit: 'week',
      count: 2,
      dateMode: 'fixed',
      weekdays: [],
      requiresConfirmation: false,
      confirmationLeadDays: 3,
      autoInviteGroup: true,
      status: 'active',
      organizerId: ME.id,
      anchorDate: badstuDate,
      endDate: null,
      title: 'Badstu med jentene',
      timeHint: 'exact',
      startTime: '18:00',
      locationName: 'Sørenga sjøbad',
      skips: [],
    },
    seriesPeriodStart: badstuDate,
    createdAt: iso(60 * 24 * 9),
    lockedAt: iso(60 * 24 * 3),
  };

  // --- Aufguss: the sauna master has said yes, a theme, a shared price, one place left ---
  const aufgussDate = aufgussDay(t);
  const aufguss: PlannerEvent = {
    id: AUFGUSS_ID,
    title: 'Aufguss med Kari',
    category: 'sauna',
    coverImageUrl: defaultCoverFor('Aufguss', 'sauna', 'aufguss'),
    status: 'confirmed',
    dateMode: 'fixed',
    organizer: ME,
    groupId: 'g-jentene',
    periodLabel: monthName(monthKey(aufgussDate)),
    timeHint: 'exact',
    startTime: '19:00',
    selectedDate: aufgussDate,
    location: { name: 'Sørenga badstue', address: 'Sørengkaia, Oslo' },
    description: 'Tre runder med Kari, kaldbad mellom hver. Ta med håndkle, badetøy og vannflaske.',
    options: [],
    members: [
      member(AUFGUSS_ID, ME, 'attending', { organizer: true }),
      member(AUFGUSS_ID, P.maja, 'attending'),
      member(AUFGUSS_ID, P.nora, 'attending'),
      member(AUFGUSS_ID, P.thea, 'attending'),
      member(AUFGUSS_ID, P.ida, 'invited'),
    ],
    inviteToken: 'aufguss-demo',
    photos: [],
    createdAt: iso(60 * 24 * 4),
    lockedAt: iso(60 * 24 * 4),
    maxParticipants: 5,
    placesTaken: 4,
    price: { mode: 'split', amountOre: 100_000 },
    payingPlaces: 4,
    nonPayingPlaces: 0,
    activityType: 'aufguss',
    rolePlaces: 1,
    venueCapacity: 8,
    activityTheme: 'Fullmåne',
  };

  const myAufguss: PlannerEvent = {
    id: MY_AUFGUSS_ID,
    title: `Aufguss med ${ME.name.split(' ')[0]}`,
    category: 'sauna',
    coverImageUrl: defaultCoverFor('Aufguss', 'sauna', 'aufguss'),
    status: 'confirmed',
    dateMode: 'fixed',
    organizer: P.maja,
    groupId: null,
    periodLabel: monthName(monthKey(myAufgussDay(t))),
    timeHint: 'exact',
    startTime: '18:30',
    selectedDate: myAufgussDay(t),
    location: { name: 'Sørenga badstue', address: 'Sørengkaia, Oslo' },
    options: [],
    members: [
      member(MY_AUFGUSS_ID, P.maja, 'attending', { organizer: true }),
      member(MY_AUFGUSS_ID, P.nora, 'attending'),
      member(MY_AUFGUSS_ID, P.thea, 'attending'),
      member(MY_AUFGUSS_ID, P.ida, 'attending'),
      member(MY_AUFGUSS_ID, P.hanna, 'invited'),
    ],
    inviteToken: 'mester-demo',
    photos: [],
    createdAt: iso(60 * 24 * 3),
    lockedAt: iso(60 * 24 * 3),
    maxParticipants: 8,
    placesTaken: 4,
    activityType: 'aufguss',
    rolePlaces: 1,
    venueCapacity: 9,
  };

  // --- Nyttårsaften: two families, the dinner decided (Taco won) ----------------
  const newYearDate = `${t.slice(5) > '12-31' ? Number(t.slice(0, 4)) + 1 : t.slice(0, 4)}-12-31`;
  const nyttar: PlannerEvent = {
    id: NEW_YEAR_ID,
    title: 'Nyttårsaften',
    category: 'party',
    coverImageUrl: defaultCoverFor('Nyttårsaften', 'party', 'new_year'),
    status: 'confirmed',
    dateMode: 'fixed',
    organizer: ME,
    groupId: null,
    periodLabel: monthName(monthKey(newYearDate)),
    timeHint: 'exact',
    startTime: '18:00',
    selectedDate: newYearDate,
    location: { name: 'Hjemme hos Emma', address: 'Holteveien 4' },
    description: 'Middag, quiz og raketter. Barna er velkomne – de får sin egen nedtelling.',
    options: [],
    members: [
      member(NEW_YEAR_ID, ME, 'attending', { organizer: true }),
      member(NEW_YEAR_ID, P.maja, 'attending'),
      member(NEW_YEAR_ID, P.marius, 'attending'),
      member(NEW_YEAR_ID, P.sofie, 'attending'),
      member(NEW_YEAR_ID, P.jonas, 'attending'),
      member(NEW_YEAR_ID, P.nora, 'attending'),
      member(NEW_YEAR_ID, P.ida, 'invited'),
      member(NEW_YEAR_ID, P.erik, 'declined'),
    ],
    inviteToken: 'nyttar-demo',
    photos: [],
    createdAt: iso(60 * 24 * 10),
    activityType: 'new_year',
    activityDetails: {
      blocks: ['program', 'polls', 'bring', 'diet', 'split'],
      program: [
        { time: '18:00', title: 'Oppmøte og bobler' },
        { time: '19:00', title: 'Middag' },
        { time: '21:30', title: 'Quiz', text: 'Lagene trekkes på kvelden.' },
        { time: '23:45', title: 'Ut og se rakettene' },
        { time: '00:00', title: 'Godt nytt år!' },
      ],
    },
  };

  // --- Sommerfest: mine, and one at Sofie's where I am asked ---------------------
  const year = Number(t.slice(0, 4));
  const third = (y: number) => nextWeekday(`${y}-06-15`, 5, 0);
  const summerDate = third(year) > addDays(t, 14) ? third(year) : third(year + 1);
  const party = (id: string, title: string, organizer: Person, date: string, more: Pick<PlannerEvent, 'members' | 'inviteToken' | 'location'>): PlannerEvent => ({
    id,
    title,
    category: 'party',
    coverImageUrl: defaultCoverFor('Sommerfest', 'party', 'summer_party'),
    status: 'confirmed',
    dateMode: 'fixed',
    organizer,
    groupId: null,
    periodLabel: monthName(monthKey(date)),
    timeHint: 'exact',
    startTime: '17:00',
    durationMinutes: 420,
    selectedDate: date,
    description: 'Vi feirer sommeren i hagen. Ta med godt humør og en genser til kvelden.',
    options: [],
    photos: [],
    createdAt: iso(60 * 24 * 2),
    signupUntil: addDays(date, -7),
    activityType: 'summer_party',
    activityDetails: {
      fields: { dress: 'Lyst og ledig', rain: 'Vi setter opp partytelt' },
      blocks: ['program', 'signup', 'plus_one', 'diet'],
      program: [
        { time: '17:00', title: 'Velkommen', text: 'Hils på noen du ikke kjenner.' },
        { time: '17:30', title: 'Leker ute', text: 'Kubb, krokket og tautrekking.' },
        { time: '19:00', title: 'Maten er klar' },
        { time: '20:30', title: 'Quiz' },
        { time: '21:30', title: 'Musikk og kake' },
      ],
    },
    ...more,
  });
  const summer = party(SUMMER_ID, 'Sommerfest i hagen', ME, summerDate, {
    location: { name: 'Hjemme hos Emma', address: 'Holteveien 4' },
    members: [
      member(SUMMER_ID, ME, 'attending', { organizer: true }),
      member(SUMMER_ID, P.maja, 'attending'),
      member(SUMMER_ID, P.marius, 'attending'),
      member(SUMMER_ID, P.jonas, 'attending'),
      member(SUMMER_ID, P.nora, 'attending'),
      member(SUMMER_ID, P.hanna, 'attending', { by: P.jonas }),
      { ...member(SUMMER_ID, { id: 'guest-fest', name: 'Kona', isGuest: true }, 'attending', { by: P.jonas }), userId: null, broughtBy: `${SUMMER_ID}-m-${P.jonas.id}` },
      member(SUMMER_ID, P.sofie, 'invited'),
      member(SUMMER_ID, P.ida, 'opened'),
      member(SUMMER_ID, P.erik, 'declined'),
    ],
    inviteToken: 'sommerfest-demo',
  });
  const summerInvite = party('ev-sommerfest-sofie', 'Sommerfest på brygga', P.sofie, addDays(summerDate, 14), {
    location: { name: 'Brygga hos Sofie' },
    members: [
      member('ev-sommerfest-sofie', P.sofie, 'attending', { organizer: true }),
      member('ev-sommerfest-sofie', ME, 'invited', { by: P.sofie }),
      member('ev-sommerfest-sofie', P.maja, 'attending', { by: P.sofie }),
      member('ev-sommerfest-sofie', P.jonas, 'invited', { by: P.sofie }),
    ],
    inviteToken: 'brygga-demo',
  });
  // Everybody may invite, and those who come by the link need an account.
  Object.assign(summerInvite, { guestsCanInvite: true, appRequired: true });

  // --- Tacokveld: I am a guest, and haven't picked anything yet -----------------
  const taco: PlannerEvent = {
    id: TACO_ID,
    title: 'Tacokveld hos Sofie',
    category: 'dinner',
    coverImageUrl: defaultCoverFor('Tacokveld', 'dinner', 'dinner'),
    status: 'confirmed',
    dateMode: 'fixed',
    organizer: P.sofie,
    groupId: null,
    periodLabel: monthName(monthKey(addDays(t, 9))),
    timeHint: 'exact',
    startTime: '17:00',
    durationMinutes: 240,
    selectedDate: addDays(t, 9),
    location: { name: 'Hjemme hos Sofie' },
    description: 'Vi dekker på kjøkkenet. Barna er velkomne.',
    options: [],
    members: [
      member(TACO_ID, P.sofie, 'attending', { organizer: true }),
      member(TACO_ID, ME, 'attending', { by: P.sofie }),
      member(TACO_ID, P.maja, 'attending', { by: P.sofie }),
      member(TACO_ID, P.marius, 'attending', { by: P.sofie }),
      member(TACO_ID, P.jonas, 'attending', { by: P.sofie }),
    ],
    inviteToken: 'taco-demo',
    photos: [],
    createdAt: iso(60 * 24 * 3),
    activityType: 'dinner',
    activityDetails: {},
  };

  // --- Kortkveld: polling, 5 of 8 answered ----------------------------------
  const firstFri = nextWeekday(t, 4, 4);
  const pokerDates = [0, 1, 7, 8, 14, 15, 21, 22].map((d) => addDays(firstFri, d));
  const po = pokerDates.map((date, i) => ({ id: `ev-poker-o${i}`, date }));
  const poker: PlannerEvent = {
    id: 'ev-poker',
    title: 'Kortkveld',
    category: 'games',
    coverImageUrl: unsplash('1746635732312-0083b7f9423f'),
    status: 'polling',
    dateMode: 'poll',
    organizer: ME,
    groupId: 'g-poker',
    periodLabel: monthName(monthKey(pokerDates[0])),
    timeHint: 'evening',
    startTime: null,
    location: { name: 'Hos Marius', address: 'Grünerløkka' },
    description: 'Kaboo, Yatzy eller det noen tar med. Marius fikser snacks, resten tar med drikke.',
    options: po,
    members: [
      member('ev-poker', ME, 'responded', { organizer: true, unavailable: [po[0].id] }),
      member('ev-poker', P.marius, 'responded', { unavailable: [po[2].id, po[6].id] }),
      member('ev-poker', P.jonas, 'responded', { unavailable: [po[0].id, po[4].id] }),
      member('ev-poker', P.andreas, 'responded', { unavailable: [po[2].id, po[7].id] }),
      member('ev-poker', P.erik, 'responded', { unavailable: [po[1].id, po[6].id] }),
      member('ev-poker', P.henrik, 'opened'),
      member('ev-poker', P.kristian, 'invited'),
      member('ev-poker', P.sofie, 'invited'),
    ],
    inviteToken: 'kortkveld-demo',
    photos: [],
    createdAt: iso(60 * 26),
  };

  // --- Middag: date not decided yet ------------------------------------------
  const nextMonth = monthKey(addDays(`${monthKey(t)}-28`, 7));
  const middag: PlannerEvent = {
    id: 'ev-middag',
    title: 'Middag',
    category: 'dinner',
    coverImageUrl: unsplash('1528605248644-14dd04022da1'),
    status: 'draft',
    dateMode: 'undecided',
    organizer: ME,
    groupId: null,
    periodLabel: monthName(nextMonth),
    timeHint: 'evening',
    options: [],
    members: [
      member('ev-middag', ME, 'responded', { organizer: true }),
      member('ev-middag', P.maja, 'invited'),
      member('ev-middag', P.marius, 'invited'),
      member('ev-middag', P.ida, 'invited'),
    ],
    inviteToken: 'middag-demo',
    photos: [],
    createdAt: iso(60 * 5),
  };

  // --- Padel: Sofie invited me, I haven't answered ---------------------------
  const padelStart = nextWeekday(t, 1, 1);
  const padelDates = [1, 2, 3, 8, 9, 10].map((d) => addDays(padelStart, d));
  const pa = padelDates.map((date, i) => ({ id: `ev-padel-o${i}`, date }));
  const padel: PlannerEvent = {
    id: 'ev-padel',
    title: 'Padel',
    category: 'sport',
    coverImageUrl: unsplash('1658723826297-fe4d1b1e6600'),
    status: 'polling',
    dateMode: 'poll',
    organizer: P.sofie,
    groupId: 'g-padel',
    periodLabel: 'Neste to uker',
    timeHint: 'evening',
    location: { name: 'Padel Oslo, Økern' },
    description: 'Dobbel, 90 minutter. Jeg booker bane når vi har dato.',
    options: pa,
    members: [
      member('ev-padel', P.sofie, 'responded', { organizer: true }),
      member('ev-padel', ME, 'invited'),
      member('ev-padel', P.marius, 'responded', { unavailable: [pa[1].id] }),
      member('ev-padel', P.jonas, 'invited'),
    ],
    inviteToken: 'padel-demo',
    photos: [],
    createdAt: iso(90),
  };

  // --- Past events -----------------------------------------------------------
  const pokerPastDate = addDays(t, -20);
  const pokerPast: PlannerEvent = {
    ...poker,
    id: 'ev-poker-past',
    status: 'completed',
    selectedDate: pokerPastDate,
    selectedOptionId: 'ev-poker-past-o0',
    startTime: '19:00',
    timeHint: 'exact',
    options: [{ id: 'ev-poker-past-o0', date: pokerPastDate }],
    members: poker.members.map((m) => ({ ...m, id: m.id.replace('ev-poker', 'ev-poker-past'), status: 'attending', unavailableOptionIds: [] })),
    inviteToken: 'kortkveld-past-demo',
    photos: [unsplash('1746635732312-0083b7f9423f', 800), unsplash('1607438802263-ada36dae55c5', 800)],
    createdAt: iso(60 * 24 * 35),
    lockedAt: iso(60 * 24 * 28),
  };

  const familyPastDate = addDays(t, -49);
  const familyPast: PlannerEvent = {
    id: 'ev-family-past',
    title: 'Søndagsmiddag',
    category: 'family',
    coverImageUrl: unsplash('1533777419517-3e4017e2e15a'),
    status: 'completed',
    dateMode: 'fixed',
    organizer: ME,
    groupId: 'g-familien',
    timeHint: 'exact',
    startTime: '16:00',
    selectedDate: familyPastDate,
    location: { name: 'Hjemme hos mamma og pappa', address: 'Bærum' },
    options: [],
    members: [ME, P.mamma, P.pappa, P.lars].map((p, i) => member('ev-family-past', p, 'attending', { organizer: i === 0 })),
    inviteToken: 'family-past-demo',
    photos: [],
    createdAt: iso(60 * 24 * 60),
  };

  // --- Ferie 2027: Maja is planning, the answers are in, the place is still open -------------
  const { year: ferieYear, kreta: kretaDays } = ferieDates(t);
  const ferie: PlannerEvent = {
    id: FERIE_ID,
    title: `Ferie ${ferieYear}`,
    category: 'travel',
    coverImageUrl: defaultCoverFor('Ferie', 'travel', 'trip'),
    status: 'draft',
    dateMode: 'undecided',
    organizer: P.maja,
    groupId: null,
    periodLabel: String(ferieYear),
    timeHint: 'evening',
    options: [],
    members: [
      member(FERIE_ID, P.maja, 'responded', { organizer: true }),
      member(FERIE_ID, ME, 'invited', { by: P.maja }),
      member(FERIE_ID, P.jonas, 'responded', { by: P.maja }),
      member(FERIE_ID, P.thea, 'responded', { by: P.maja }),
      member(FERIE_ID, P.ida, 'responded', { by: P.maja }),
    ],
    inviteToken: 'ferie-demo',
    photos: [],
    createdAt: iso(60 * 24 * 2),
    activityType: 'trip',
    activityDetails: { splitBy: 'night' },
  };

  // --- Kreta: decided, the organizer's own; five are going ---------------------------------
  const kreta: PlannerEvent = {
    id: KRETA_ID,
    title: 'Kreta',
    category: 'travel',
    coverImageUrl: defaultCoverFor('Kreta', 'travel', 'trip'),
    status: 'confirmed',
    dateMode: 'fixed',
    organizer: ME,
    groupId: null,
    periodLabel: monthName(monthKey(kretaDays.start)),
    timeHint: 'evening',
    selectedDate: kretaDays.start,
    endDate: kretaDays.end,
    location: { name: 'Kreta' },
    options: [],
    members: [
      member(KRETA_ID, ME, 'attending', { organizer: true }),
      member(KRETA_ID, P.maja, 'attending', { by: ME }),
      member(KRETA_ID, P.jonas, 'attending', { by: ME }),
      member(KRETA_ID, P.thea, 'attending', { by: ME }),
      member(KRETA_ID, P.ida, 'attending', { by: ME }),
    ],
    inviteToken: 'kreta-demo',
    photos: [],
    createdAt: iso(60 * 24 * 20),
    lockedAt: iso(60 * 24 * 20),
    activityType: 'trip',
    activityDetails: { splitBy: 'night' },
  };

  // --- Sommerbris: Marius asks, as long as it hasn't been ---------------------------------
  const sommerbris = upcomingNow().find((f) => f.id === 'sommerbris-2027');
  const preset = sommerbris && festivalPreset(sommerbris);
  const festival: PlannerEvent[] = preset
    ? [
        {
          id: FESTIVAL_ID,
          title: preset.title,
          category: 'concert',
          coverImageUrl: defaultCoverFor('Festival', 'concert', 'festival'),
          status: 'confirmed',
          dateMode: 'fixed',
          organizer: P.marius,
          groupId: null,
          periodLabel: monthName(monthKey(preset.plan.days[0].date)),
          timeHint: 'exact',
          startTime: preset.startTime,
          selectedDate: preset.plan.days[0].date,
          endDate: preset.plan.days[preset.plan.days.length - 1].date,
          location: { name: preset.place },
          options: [],
          members: [
            member(FESTIVAL_ID, P.marius, 'attending', { organizer: true }),
            ...[P.jonas, P.maja, P.henrik, P.sofie, P.andreas, P.thea, P.ida, P.erik].map((p) => member(FESTIVAL_ID, p, 'attending', { by: P.marius })),
            member(FESTIVAL_ID, ME, 'invited', { by: P.marius }),
          ],
          inviteToken: 'festival-demo',
          photos: [],
          createdAt: iso(60 * 24 * 2),
          lockedAt: iso(60 * 24 * 2),
          activityType: 'festival',
          activityDetails: { festival: preset.plan },
          guestsCanInvite: true,
        },
      ]
    : [];

  // --- One of my own, made up ----------------------------------------------------------------
  const pier = nextWeekday(t, 4, 60);
  const mineToo: PlannerEvent = {
    id: MY_FESTIVAL_ID,
    title: 'Bryggefesten',
    category: 'concert',
    coverImageUrl: defaultCoverFor('Festival', 'concert', 'festival'),
    status: 'confirmed',
    dateMode: 'fixed',
    organizer: ME,
    groupId: null,
    periodLabel: monthName(monthKey(pier)),
    timeHint: 'exact',
    startTime: '15:00',
    selectedDate: pier,
    endDate: addDays(pier, 1),
    location: { name: 'Fiskebrygga, Kristiansand' },
    options: [],
    members: [
      member(MY_FESTIVAL_ID, ME, 'attending', { organizer: true }),
      ...[P.jonas, P.maja, P.sofie, P.henrik, P.andreas, P.thea, P.ida, P.erik].map((p) => member(MY_FESTIVAL_ID, p, 'attending')),
      ...[P.nora, P.marius].map((p) => member(MY_FESTIVAL_ID, p, 'invited')),
    ],
    inviteToken: 'brygge-demo',
    photos: [],
    createdAt: iso(60 * 24 * 9),
    lockedAt: iso(60 * 24 * 9),
    activityType: 'festival',
    activityDetails: {
      festival: {
        ...blankPlan(pier, addDays(pier, 1)),
        days: [
          { date: pier, acts: [{ title: 'Havnebandet', time: '18:00' }, { title: 'DJ Måke', time: '21:00' }] },
          { date: addDays(pier, 1), acts: [{ title: 'Skjærgårdskoret', time: '17:00' }] },
        ],
        categories: [{ name: 'Langbord', tableOre: 1_440_000 }],
        included: ['Skalldyrfat', 'To flasker vin per bord'],
        ageLimit: 20,
      },
    },
    guestsCanInvite: true,
  };

  const ref = (e: PlannerEvent) => ({ id: e.id, title: e.title, date: e.selectedDate ?? null, status: e.status });

  const groups: Group[] = [
    {
      id: 'g-jentene',
      name: 'Jentene',
      emoji: '🧖‍♀️',
      description: 'Badstu, vin og prat.',
      createdBy: ME.id,
      myRole: 'owner',
      lastActivityAt: iso(60 * 24 * 3),
      coverImageUrl: unsplash('1758599669742-e90b390b50bc', 600),
      members: [gm(ME, 'owner'), gm(P.maja, 'admin'), ...[P.sofie, P.ida, P.nora, P.thea, P.ingrid, P.hanna].map((p) => gm(p))],
      defaults: { title: 'Badstu med jentene', category: 'sauna', timeHint: 'evening', preferredWeekdays: [4, 5] },
      lastEvent: null,
      nextEvent: ref(badstu),
      pastEvents: [],
      createdAt: iso(60 * 24 * 200),
    },
    {
      id: 'g-poker',
      name: 'Kortklubben',
      emoji: '🃏',
      description: 'Første fredag i måneden. Kort, brettspill og god stemning.',
      createdBy: P.marius.id,
      myRole: 'admin',
      visibility: 'friends',
      lastActivityAt: iso(60 * 26),
      coverImageUrl: unsplash('1746635732312-0083b7f9423f', 600),
      members: [gm(P.marius, 'owner'), gm(ME, 'admin'), ...[P.jonas, P.henrik, P.andreas, P.erik, P.kristian, P.sofie].map((p) => gm(p)), guest('guest-ole', 'Ole'), guest('guest-sindre', 'Sindre')],
      defaults: { title: 'Kortkveld', category: 'games', timeHint: 'evening', preferredWeekdays: [4, 5] },
      lastEvent: ref(pokerPast),
      nextEvent: ref(poker),
      pastEvents: [ref(pokerPast)],
      createdAt: iso(60 * 24 * 400),
    },
    {
      id: 'g-padel',
      name: 'Padel',
      emoji: '🎾',
      description: null,
      createdBy: P.sofie.id,
      myRole: 'member',
      lastActivityAt: iso(90),
      coverImageUrl: unsplash('1612534847738-b3af9bc31f0c', 600),
      members: [gm(P.sofie, 'owner'), gm(ME), gm(P.marius), gm(P.jonas)],
      defaults: { title: 'Padel', category: 'sport', timeHint: 'evening', preferredWeekdays: [1, 2, 3] },
      lastEvent: null,
      nextEvent: ref(padel),
      pastEvents: [],
      createdAt: iso(60 * 24 * 90),
    },
    {
      // Not Emma's: Marius's wine club, visible to his friends («Spør om å bli med» on his profile).
      id: 'g-vinklubben',
      name: 'Vinklubben',
      emoji: '🍷',
      description: 'Vinsmaking hos en av oss, siste torsdag i måneden.',
      createdBy: P.marius.id,
      myRole: null,
      visibility: 'friends',
      lastActivityAt: iso(60 * 24 * 6),
      coverImageUrl: unsplash('1746635732312-0083b7f9423f', 600),
      members: [gm(P.marius, 'owner'), gm(P.jonas), gm(P.erik)],
      defaults: { title: 'Vinsmaking', category: 'dinner', timeHint: 'evening', preferredWeekdays: [3] },
      lastEvent: null,
      nextEvent: null,
      pastEvents: [],
      createdAt: iso(60 * 24 * 120),
    },
    {
      id: 'g-familien',
      name: 'Familien',
      emoji: '🏡',
      description: 'Søndagsmiddager hos mamma og pappa.',
      createdBy: ME.id,
      myRole: 'owner',
      lastActivityAt: iso(60 * 24 * 49),
      coverImageUrl: unsplash('1556025329-d40ee6fcaa94', 600),
      members: [gm(ME, 'owner'), gm(P.mamma), gm(P.pappa), gm(P.lars)],
      defaults: { title: 'Søndagsmiddag', category: 'family', timeHint: 'exact', startTime: '16:00', preferredWeekdays: [6] },
      lastEvent: ref(familyPast),
      nextEvent: null,
      pastEvents: [ref(familyPast)],
      createdAt: iso(60 * 24 * 500),
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'n0',
      type: 'friend_request',
      title: 'Henrik vil legge deg til som venn',
      body: 'Dere var sammen på Kortkveld',
      url: '/friends/requests',
      actor: P.henrik,
      createdAt: iso(60 * 5),
    },
    {
      id: 'n1',
      type: 'invited',
      title: 'Sofie inviterte deg til Padel',
      body: 'Hvilke dager kan du ikke?',
      url: '/i/padel-demo',
      actor: P.sofie,
      createdAt: iso(90),
    },
    {
      id: 'n2',
      type: 'response_received',
      title: 'Erik har svart på Kortkveld',
      body: '5 av 8 har svart',
      url: '/event/ev-poker',
      actor: P.erik,
      createdAt: iso(60 * 3),
    },
    {
      id: 'n3',
      type: 'reminder_respond',
      title: '3 personer mangler å svare',
      body: 'Kortkveld',
      url: '/event/ev-poker',
      createdAt: iso(60 * 7),
    },
    {
      id: 'n4',
      type: 'group_nudge',
      title: 'Familien har ikke møttes på 7 uker',
      body: 'Skal vi finne neste dato?',
      url: '/group/g-familien',
      createdAt: iso(60 * 24),
      readAt: iso(60 * 20),
    },
    {
      id: 'n5',
      type: 'date_locked',
      title: `Du låste ${badstuDate.slice(8, 10).replace(/^0/, '')}. ${monthName(monthKey(badstuDate), false)}`,
      body: 'Badstu med jentene · 7 kommer',
      url: '/event/ev-badstu',
      actor: ME,
      createdAt: iso(60 * 24 * 3),
      readAt: iso(60 * 24 * 3),
    },
    {
      id: 'n6',
      type: 'invited',
      title: `Maja inviterte deg til Ferie ${ferieYear}`,
      body: 'Hvilke uker kan du ikke?',
      url: '/i/ferie-demo',
      actor: P.maja,
      createdAt: iso(60 * 2),
    },
  ];

  return {
    signedIn: false,
    me: { ...ME },
    friendships: seedFriendships(),
    events: [padel, aufguss, myAufguss, nyttar, summer, summerInvite, taco, badstu, poker, middag, pokerPast, familyPast, ferie, kreta, ...festival, mineToo],
    groups,
    notifications,
    guestName: null,
  };
}
