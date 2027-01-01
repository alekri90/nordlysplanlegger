import AsyncStorage from '@react-native-async-storage/async-storage';

import { canChangeActivity } from '@/lib/activities';
import { addDays, daysBetween, periodLabelFor, today } from '@/lib/dates';
import { expenseWeights, sharePercents, type WeightMember } from '@/lib/payments';
import { dateStatus } from '@/lib/roleRequest';
import { signupClosed } from '@/lib/signupUntil';
import { isOver } from '@/lib/trip';
import { normalizeUsername, usernameFormatProblem } from '@/lib/username';
import type { ProfilePatch, Repository } from '../repository';
import { canAddWithoutAccount, needsAccount } from '@/lib/answerWay';
import { friendlyError } from '../supabase/errors';
import { createDemoCinema } from './demoCinema';
import { createDemoChat } from './demoChat';
import { createDemoDrafts } from './demoDrafts';
import { createDemoFestival } from './demoFestival';
import { createDemoMoney } from './demoMoney';
import { createDemoPayments } from './demoPayments';
import { createDemoPlanning } from './demoPlanning';
import { bringFull, bringSetShare, bringShares, bringTaken, countsHeads, createDemoTasks, hasPart, newKit, plusOneOpen, type DemoBring, type DemoKit } from './demoTasks';
import { createDemoTrip, type DemoParty } from './demoTrip';
import { demoOwnerStats } from './demoStats';
import type {
  AppNotification,
  KitRef,
  Discoverability,
  EventMember,
  EventMessage,
  FriendshipState,
  Group,
  GroupMember,
  GuestInvite,
  NotificationPreferences,
  PartyInput,
  Person,
  PersonResult,
  PlannerEvent,
  Profile,
  UsernameCheck,
  GroupJoinRequest,
  VisibleGroup,
  CatalogInterest,
  DoneMarks,
  InterestStatus,
  QuestionNeed,
} from '../types';
import { createSeed, DEMO_DONE, DEMO_INTERESTS, ME, NEW_YEAR_ID, PEOPLE, SUMMER_ID, TACO_ID, seedFestivals, seedRoleRequests, seedTrips, STRANGERS, tripPartySeeds, type DemoFriendship, type DemoState } from './seed';

/**
 * In-memory implementation used when no backend is configured.
 * Mirrors the database rules (visibility, friendships, roles, guest claiming) so the demo
 * behaves like production.
 */

const SIGNED_IN_KEY = 'demo.signedIn';
const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));
const uid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const now = () => new Date().toISOString();

type DirectoryEntry = Person & { username: string; discoverability: Discoverability };
/** password is null for accounts created with an e-mail code. */
type Account = { email: string; password: string | null; profile: Profile };

let state: DemoState = createSeed();
let prefs: NotificationPreferences = { responses: true, yesResponses: true, messages: true, reminders: true, groupNudges: true };
/** Accounts created through sign-up in this session (Emma is always available). */
let accounts: Account[] = [];
/** «Spør om å bli med» on friends-visible groups. */
let joinRequests: { id: string; groupId: string; userId: string; createdAt: string; declined?: boolean }[] = [
  // Lars (Emma's friend) found Kortklubben on Marius's profile and asked.
  { id: 'jr-lars', groupId: 'g-poker', userId: 'u-lars', createdAt: new Date(Date.now() - 3 * 3600_000).toISOString() },
];
/** Notifications per user. */
let inbox = new Map<string, AppNotification[]>([[ME.id, state.notifications]]);
/** Guest seats that answered from this device — the demo equivalent of the device secret. */
let deviceGuestIds: string[] = [];
/** Personal invite links for guests without an account. */
let personalInvites: { token: string; eventId: string; guestId: string }[] = [];
/** Organizer updates on events (mirrors event_messages); seenBy mirrors messages_seen_at. */
const messages: (Omit<EventMessage, 'seenCount' | 'recipientCount'> & { eventId: string; seenBy: string[]; /** Only these (user ids), and the organizer side. */ to?: string[] })[] = [
  {
    id: 'msg-badstu-1',
    eventId: 'ev-badstu',
    body: 'Husk håndkle og badetøy! Vi møtes ved inngangen kl. 17:50 🧖‍♀️',
    createdAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
    author: { id: ME.id, name: ME.name, avatarUrl: ME.avatarUrl },
    seenBy: ['u-maja', 'u-sofie', 'u-ida', 'u-nora'],
  },
];
/** People Emma has blocked (demo: only hides them from search and suggestions). */
const blockedIds = new Set<string>();
const authListeners = new Set<(p: Profile | null) => void>();
const friendListeners = new Set<() => void>();
let liveDemoPlayed = false;

/** Restore the demo session before anyone asks for it, so deep links don't bounce to welcome. */
const hydrated = AsyncStorage.getItem(SIGNED_IN_KEY)
  .then((v) => {
    if (v === '1') state.signedIn = true;
  })
  .catch(() => {});

function setSignedIn(v: boolean, profile?: Profile) {
  state.signedIn = v;
  if (profile) state.me = profile;
  AsyncStorage.setItem(SIGNED_IN_KEY, v ? '1' : '0').catch(() => {});
  authListeners.forEach((l) => l(v ? clone(state.me) : null));
}

const meId = () => state.me.id;

function notify(userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) {
  const list = inbox.get(userId) ?? [];
  list.unshift({ ...n, id: uid('n'), createdAt: now() });
  inbox.set(userId, list);
}

// ---------------------------------------------------------------------------
// Directory & social graph (mirrors can_view_profile, friendship_state, …)
// ---------------------------------------------------------------------------

function directory(): Map<string, DirectoryEntry> {
  const map = new Map<string, DirectoryEntry>();
  for (const p of Object.values(PEOPLE)) map.set(p.id, { ...p, username: p.username ?? p.id, discoverability: 'everyone' });
  for (const p of STRANGERS) map.set(p.id, p);
  for (const a of accounts) map.set(a.profile.id, a.profile);
  map.set(state.me.id, state.me);
  return map;
}

/** Someone in the directory as a Person (for lists of who asks to join). */
function personById(id: string): Person {
  const p = directory().get(id);
  return p ? { id: p.id, name: p.name, avatarUrl: p.avatarUrl, username: p.username } : { id, name: 'Ukjent' };
}

function findFriendship(a: string, b: string): DemoFriendship | undefined {
  return state.friendships.find((f) => (f.requesterId === a && f.addresseeId === b) || (f.requesterId === b && f.addresseeId === a));
}

function friendIds(id: string): string[] {
  return state.friendships
    .filter((f) => f.status === 'accepted' && (f.requesterId === id || f.addresseeId === id))
    .map((f) => (f.requesterId === id ? f.addresseeId : f.requesterId));
}

/** «Interessert» and «Jeg skal» in Oppdag, by person. */
const interests = new Map<string, Record<string, InterestStatus>>(DEMO_INTERESTS);
/** «Gjort» in Oppdag, by person. */
const doneMarks = new Map<string, DoneMarks>(DEMO_DONE.map(([id, days]) => [id, Object.fromEntries(Object.entries(days).map(([item, ago]) => [item, { done: true, at: new Date(Date.now() - ago * 86_400_000).toISOString() }]))]));
const isFriend = (a: string, b: string) => findFriendship(a, b)?.status === 'accepted';
const mutualFriends = (a: string, b: string) => friendIds(a).filter((x) => friendIds(b).includes(x));
const userMemberIds = (g: Group) => g.members.filter((m) => !m.isGuest).map((m) => m.id);
const mutualGroups = (a: string, b: string) => state.groups.filter((g) => userMemberIds(g).includes(a) && userMemberIds(g).includes(b));

function sharesContext(a: string, b: string): boolean {
  if (a === b) return true;
  const inEvent = state.events.some((e) => e.members.some((m) => m.userId === a) && e.members.some((m) => m.userId === b));
  return inEvent || mutualGroups(a, b).length > 0;
}

function canView(target: string): boolean {
  const p = directory().get(target);
  if (!p) return false;
  if (!state.signedIn) return p.discoverability === 'everyone';
  const me = meId();
  if (target === me || sharesContext(me, target)) return true;
  const f = findFriendship(me, target);
  if (f && f.status !== 'declined') return true;
  if (p.discoverability === 'everyone') return true;
  if (p.discoverability === 'friends_of_friends') return mutualFriends(me, target).length > 0;
  return false;
}

function friendshipState(other: string): FriendshipState {
  if (!state.signedIn) return 'anonymous';
  const me = meId();
  if (other === me) return 'self';
  const f = findFriendship(me, other);
  if (!f) return 'none';
  if (f.status === 'accepted') return 'friends';
  if (f.requesterId === me) return 'outgoing'; // a declined request still looks pending to the sender
  return f.status === 'pending' ? 'incoming' : 'none';
}

function contextLabel(other: string): string | null {
  const me = meId();
  const event = state.events
    // A plan that has been, and that both went to (as shared_context_label in the database).
    .filter((e) => e.status === 'completed' || (e.status !== 'cancelled' && !!e.selectedDate && e.selectedDate < today()))
    .filter((e) => [me, other].every((id) => e.members.some((m) => m.userId === id && (m.role === 'organizer' || m.status === 'attending'))))
    .sort((a, b) => (b.selectedDate ?? b.createdAt).localeCompare(a.selectedDate ?? a.createdAt))[0];
  if (event) return `Dere var sammen på ${event.title}`;
  const group = mutualGroups(me, other)[0];
  return group ? `Dere er begge i ${group.name}` : null;
}

function toResult(p: DirectoryEntry): PersonResult {
  return {
    id: p.id,
    name: p.name,
    avatarUrl: p.avatarUrl,
    username: p.username,
    friendship: friendshipState(p.id),
    mutualFriends: mutualFriends(meId(), p.id).length,
    mutualGroups: mutualGroups(meId(), p.id).length,
    context: contextLabel(p.id),
  };
}

/** Whoever is "me" right now, with current name/photo, wherever they appear. */
function freshPerson<T extends Person>(p: T): T {
  if (p.id !== state.me.id) return p;
  return { ...p, name: state.me.name, avatarUrl: state.me.avatarUrl, username: state.me.username };
}

function presentEvent(e: PlannerEvent): PlannerEvent {
  const c = clone(e);
  c.organizer = freshPerson(c.organizer);
  c.members = c.members.map((m) => {
    const p = kitOf(e.id).party.get(m.id);
    return { ...m, person: freshPerson(m.person), household: p?.household ?? null, extraAdults: p?.extraAdults ?? 0, children: p?.children ?? 0, partyNames: p?.names ?? [] };
  });
  c.signupUntil = hasPart(e, 'signup') ? (e.signupUntil ?? null) : null;
  c.comingTotal = e.activityType === 'cinema' ? cinema.total(e) : e.activityType === 'festival' ? festival.total(e) : null;
  c.activityRole = e.activityType ? demoActivityRole(e, e.organizer.id === meId() || !!e.members.find((m) => m.userId === meId())?.isCohost) : null;
  // The sauna master sees the evening, not who comes.
  if (!isMemberOf(e) && demoIsRoleHolder(e)) c.members = [];
  return c;
}

// --- Activity types: venues and role requests (mirrors role_requests in the database) ---
type DemoRoleRequest = import('../types').RoleRequest & { organizerId: string };
const roleRequests: DemoRoleRequest[] = seedRoleRequests();
const venues: (import('../types').Venue & { ownerId: string })[] = [];

function demoSyncCancelled(r: DemoRoleRequest) {
  for (const d of r.dates) {
    const e = d.eventId ? state.events.find((x) => x.id === d.eventId) : undefined;
    d.eventCancelled = e?.status === 'cancelled';
    d.theme = e?.activityTheme ?? null;
  }
}

/** Someone else than the organizer is invited (then the event is not held back any more). */
const demoHasGuests = (e: PlannerEvent | undefined) => !!e && e.members.some((m) => m.role !== 'organizer');

/** Like is_role_holder(): I have the role on this event. */
function demoIsRoleHolder(e: PlannerEvent) {
  return roleRequests.some(
    (r) => r.status === 'open' && r.dates.some((d) => d.eventId === e.id && r.candidates.some((c) => c.id === d.assignedCandidateId && !!c.userId && c.userId === meId())),
  );
}

/** Like role_holder_can_edit(). Every request in the demo has one plan per date. */
const demoRoleCanEdit = (e: PlannerEvent) => demoIsRoleHolder(e) && !!e.selectedDate && e.status !== 'cancelled' && e.status !== 'completed';

/** Like role_plan_notify(): the organizer hears that something is new. */
const demoRoleNews = (e: PlannerEvent) => {
  const name = roleRequests.flatMap((r) => r.candidates).find((c) => c.userId === meId())?.name.split(' ')[0] ?? '';
  notify(e.organizer.id, { type: 'event_updated', title: `${e.title} ${e.selectedDate!.slice(8, 10)}.${e.selectedDate!.slice(5, 7)} er oppdatert`, body: `${name} har endret opplegget for kvelden.`, url: `/event/${e.id}` });
};

/** Give or take the role on a date; the title follows («Aufguss» ⇄ «Aufguss med Ola»). */
function demoSetAssigned(r: DemoRoleRequest, d: import('../types').RoleRequestDate, candidateId: string | null) {
  d.assignedCandidateId = candidateId;
  const e = r.mode === 'each' && d.eventId ? state.events.find((x) => x.id === d.eventId) : undefined;
  if (e && (e.title === r.title || e.title.startsWith(`${r.title} med `))) {
    const name = r.candidates.find((c) => c.id === candidateId)?.name.split(' ')[0];
    e.title = name ? `${r.title} med ${name}` : r.title;
  }
  if (candidateId) demoRoleAssigned(r, d);
}

/** The role on an event, like activity_role() in the database. */
function demoActivityRole(e: PlannerEvent, organizer: boolean): import('../types').EventActivityRole | null {
  const r = roleRequests.find((x) => x.status === 'open' && x.dates.some((d) => d.eventId === e.id));
  if (!r) return null;
  demoSyncCancelled(r);
  const ds = r.dates
    .filter((d) => d.eventId === e.id)
    .map((d) => ({ date: d.date, status: dateStatus(d), name: r.candidates.find((c) => c.id === d.assignedCandidateId)?.name ?? null }));
  const chosen = ds.find((d) => d.date === e.selectedDate) ?? (ds.length === 1 ? ds[0] : null);
  const mine = r.dates.filter((d) => d.eventId === e.id).map((d) => r.candidates.find((c) => c.id === d.assignedCandidateId)).find((c) => !!c?.userId && c.userId === meId());
  return {
    roleLabel: r.roleLabel,
    requestId: organizer ? r.id : null,
    status: chosen ? chosen.status : ds.some((d) => d.status === 'confirmed') ? 'partly' : 'pending',
    name: chosen?.name ?? null,
    hold: r.dates.filter((d) => d.eventId === e.id).every((d) => !d.inviteNow) && !ds.some((d) => d.status === 'confirmed') && !demoHasGuests(e),
    mine: !!mine,
    canEdit: demoRoleCanEdit(e),
    token: mine?.token ?? null,
    dates: ds,
  };
}

function demoRoleAssigned(r: DemoRoleRequest, d: import('../types').RoleRequestDate) {
  const c = r.candidates.find((x) => x.id === d.assignedCandidateId);
  if (!c) return;
  const day = d.date.slice(8, 10) + '.' + d.date.slice(5, 7);
  const e = r.mode === 'each' && d.eventId ? state.events.find((x) => x.id === d.eventId) : undefined;
  if (c.userId && c.userId !== r.organizerId) {
    notify(c.userId, { type: 'event_updated', title: `Du er ${r.roleLabel} ${day}`, body: `${e?.title ?? r.title} ligger nå i kalenderen din i appen.`, url: e ? `/event/${e.id}` : `/r/${c.token}` });
  }
  for (const m of e?.members ?? []) {
    if (m.userId && m.role !== 'organizer' && m.status !== 'declined') {
      notify(m.userId, { type: 'event_updated', title: `${e!.title} ${day} er bekreftet`, body: `${r.roleLabel[0].toUpperCase()}${r.roleLabel.slice(1)} er klar: ${c.name.split(' ')[0]}.`, url: `/event/${e!.id}` });
    }
  }
}

function demoCandidates(r: DemoRoleRequest, input: { userId?: string | null; name: string }[], dateIds: string[]) {
  const out: import('../types').CreatedRoleRequest['candidates'] = [];
  const myName = state.me.name.split(' ')[0];
  for (const p of input) {
    if (p.userId && !isFriend(meId(), p.userId)) {
      throw new Error('not_friend');
    }
    const name = (p.userId ? p.name.trim() || directory().get(p.userId)?.name : p.name.trim()) || '';
    if (!name) throw new Error('name_required');
    let c = p.userId ? r.candidates.find((x) => x.userId === p.userId) : undefined;
    if (!c) {
      c = { id: uid('cand'), userId: p.userId ?? null, name, token: uid('rolle'), reply: null, answeredAt: null };
      r.candidates.push(c);
    }
    for (const d of r.dates) if (dateIds.includes(d.id) && !d.answers.some((a) => a.candidateId === c!.id)) d.answers.push({ candidateId: c.id, answer: null });
    if (c.userId) notify(c.userId, { type: 'invited', title: `${myName} spør om du kan være ${r.roleLabel}`, body: `${r.title} · ${dateIds.length} ${dateIds.length === 1 ? 'dato' : 'datoer'} å se på`, url: `/r/${c.token}` });
    out.push({ id: c.id, userId: c.userId, name: c.name, token: c.token });
  }
  return out;
}

function presentGroup(g: Group): Group {
  const c = clone(g);
  c.members = c.members.map(freshPerson);
  c.myRole = c.members.find((m) => m.id === meId())?.role ?? null;
  return c;
}

const isMemberOf = (e: PlannerEvent) => e.organizer.id === meId() || e.members.some((m) => m.userId === meId());

// ---------------------------------------------------------------------------
// Events & groups helpers
// ---------------------------------------------------------------------------

/** Demo copy of the server's rule: people coming, plus the organizer side who always have a place. */
/** Those who come along with somebody (festival). Set when the festival below is made. */
let alongOf: (e: PlannerEvent) => number = () => 0;

function demoPlacesTaken(e: PlannerEvent): number | null {
  if (!e.maxParticipants) return null;
  return e.members.filter((m) => m.status !== 'declined' && (m.status === 'attending' || m.role === 'organizer' || m.isCohost)).length + alongOf(e) + demoCompany(e);
}

/** Everybody who comes along without an invitation, each household once (event_company). */
function demoCompany(e: PlannerEvent): number {
  if (!countsHeads(e)) return 0;
  const homes = new Map<string, number>();
  for (const m of e.members) {
    const p = kitOf(e.id).party.get(m.id);
    if (p && m.status === 'attending') homes.set(p.household ?? m.id, p.extraAdults + p.children);
  }
  return [...homes.values()].reduce((a, n) => a + n, 0);
}

/** Not coming: then nobody comes along either. Whoever they brought who has a link of their own stays. */
function demoCompanyLeft(e: PlannerEvent, m: EventMember) {
  if (!countsHeads(e) || m.status === 'attending') return;
  const { party } = kitOf(e.id);
  const home = party.get(m.id)?.household;
  if (home) for (const p of party.values()) if (p.household === home) Object.assign(p, { extraAdults: 0, children: 0, names: [] });
  party.delete(m.id);
}

/** Accounts that only use the website: «Får ikke varsler». */
const websiteOnly = new Set(['u-nora']);
/** Has the app, with notifications off. */
const pushOff = new Set(['u-andreas']);
const demoGetsPush = (m: EventMember) => !!m.userId && !websiteOnly.has(m.userId) && !pushOff.has(m.userId);
/** When each member was last asked to invite someone (member id → time). */
const askedAt = new Map<string, string>();

const demoFull = (e: PlannerEvent) => !!e.maxParticipants && (e.status === 'confirmed' || e.status === 'date_selected') && (demoPlacesTaken(e) ?? 0) >= e.maxParticipants;

/** «Kommer» on a full event is the waiting list, and only for someone who can be told (as on the server). */
function demoYes(e: PlannerEvent, m: EventMember, byOrganizer = false): 'attending' | 'waitlisted' {
  if (!byOrganizer && m.status !== 'attending' && m.role === 'guest' && !m.isCohost && hasPart(e, 'signup') && signupClosed(e)) throw new Error('Påmeldingen er stengt.');
  if (!demoFull(e) || m.status === 'attending' || m.role === 'organizer' || m.isCohost) return 'attending';
  if (m.status !== 'waitlisted' && !demoGetsPush(m)) {
    throw new Error(
      byOrganizer
        ? `Det er fullt, og ${m.person.name.split(' ')[0]} kan ikke stå på venteliste uten varsler.`
        : m.userId
          ? 'Det er fullt. Slå på varsler i appen for å stå på venteliste.'
          : 'Det er fullt. Last ned appen for å stå på venteliste.',
    );
  }
  return 'waitlisted';
}

/** A place came free: the first on the waiting list gets it. */
function demoPromote(e: PlannerEvent) {
  for (;;) {
    if (e.maxParticipants && (demoPlacesTaken(e) ?? 0) >= e.maxParticipants) break;
    const next = e.members.filter((m) => m.status === 'waitlisted').sort((a, b) => (a.waitlistedAt ?? '').localeCompare(b.waitlistedAt ?? ''))[0];
    if (!next) break;
    next.status = 'attending';
    next.waitlistedAt = null;
    const name = next.person.name.split(' ')[0];
    if (!demoGetsPush(next)) notify(e.organizer.id, { type: 'event_updated', kind: 'place_without_push', title: `${name} fikk plass på ${e.title}`, body: `${name} får ikke varsel. Si fra selv.`, url: `/event/${e.id}?folg=${next.id}` });
  }
  demoRecount(e);
}

/** Places taken, and with a price who pays a share — the server counts these as computed fields. */
function demoRecount(e: PlannerEvent) {
  e.placesTaken = demoPlacesTaken(e);
  const placed = e.members.filter((m) => m.status !== 'declined' && (m.status === 'attending' || m.role === 'organizer' || m.isCohost));
  e.payingPlaces = e.price ? placed.filter((m) => m.paysShare !== false).length : null;
  e.nonPayingPlaces = e.price ? placed.filter((m) => m.paysShare === false).length : null;
}

type DemoClearance = import('../types').DateClearance & { organizerId: string };
const clearances: DemoClearance[] = [];

const seriesPeople = new Map<string, import('../types').SeriesPeople>();
const eventReserved = new Map<string, string[]>();
let demoPhone: import('../types').MyPhone = { phone: null, discoverable: true };

function findEvent(id: string) {
  const e = state.events.find((x) => x.id === id);
  if (!e) throw new Error('Fant ikke arrangementet');
  return e;
}

function findGroup(id: string) {
  const g = state.groups.find((x) => x.id === id);
  if (!g) throw new Error('Fant ikke gjengen');
  return g;
}

/**
 * Demo group links are readable (`<groupId>~<memberId>`) so they survive a reload; the real ones
 * are random. A link works while the member who shared it is still in the group.
 */
function resolveGroupInvite(token: string): { g: Group; inviter: GroupMember } | null {
  const [groupId, createdBy] = token.split('~');
  const g = state.groups.find((x) => x.id === groupId);
  const inviter = g?.members.find((m) => m.id === createdBy && !m.isGuest);
  return g && inviter ? { g, inviter } : null;
}

/** Resolves a public or personal invite link. */
function resolveToken(token: string): { event: PlannerEvent; guestId: string | null } | null {
  const personal = personalInvites.find((i) => i.token === token);
  if (personal) {
    const event = state.events.find((e) => e.id === personal.eventId);
    return event ? { event, guestId: personal.guestId } : null;
  }
  const event = state.events.find((x) => x.inviteToken === token);
  return event ? { event, guestId: null } : null;
}

/** The person answering an invitation: me when signed in, the personal guest seat, or this device's guest. */
function viewerMember(e: PlannerEvent, personalGuestId: string | null): EventMember | undefined {
  if (state.signedIn) {
    const mine = e.members.find((m) => m.userId === meId());
    if (mine) return mine;
  }
  if (personalGuestId) return e.members.find((m) => m.person.id === personalGuestId && !m.userId);
  return e.members.find((m) => !m.userId && deviceGuestIds.includes(m.person.id));
}

// --- Activity kits: diets, bring list, rides, poker (in memory, per event) ---
const kits = new Map<string, DemoKit>();
/** Shares of «Utlegg» per member, as expense_weight() on the server. */
function weightsOf(e: PlannerEvent): Map<string, number> {
  return expenseWeights(sharersOf(e), e.activityDetails?.splitBy, planning.expensesOf(e.id));
}
function sharersOf(e: PlannerEvent): WeightMember[] {
  const k = kitOf(e.id);
  // A holiday is shared by the nights each one is there: their own days, else the whole stay.
  const stay = e.endDate && e.selectedDate ? daysBetween(e.selectedDate, e.endDate) : 1;
  return e.members.map((m) => ({
    id: m.id,
    sharing: m.status === 'attending' && m.paysShare !== false,
    household: k.party.get(m.id)?.household ?? null,
    extraAdults: k.party.get(m.id)?.extraAdults ?? 0,
    children: k.party.get(m.id)?.children ?? 0,
    nights: Math.max(1, trip.nightsOf(e.id, m.id) ?? stay),
    percent: planning.percentOf(e, m.id),
  }));
}
const kitOf = (eventId: string): DemoKit => {
  let k = kits.get(eventId);
  if (!k) kits.set(eventId, (k = { ...newKit(), party: new Map(tripPartySeeds(eventId)) }));
  if (eventId === TACO_ID && !k.bring.length) seedTacoKit(k);
  if (eventId === NEW_YEAR_ID && !k.bring.length && !k.party.size) seedNewYearKit(k);
  if (eventId === SUMMER_ID && !k.party.size) seedSummerKit(k);
  return k;
};

/** Asked yesterday, and not answered. */
const waiting = (by: string) => ({ note: null, by, declined: false, at: Date.now() - 24 * 3600_000 });

/** The demo nyttårsaften: Maja and Marius with two children, rockets several bring, a few things taken. */
function seedNewYearKit(k: DemoKit) {
  const m = (u: string) => `${NEW_YEAR_ID}-m-${u}`;
  k.party.set(m('u-maja'), { household: 'h-maja', extraAdults: 0, children: 2, set: true });
  k.party.set(m('u-marius'), { household: 'h-maja', extraAdults: 0, children: 2, set: true });
  k.party.set(m('u-sofie'), { household: null, extraAdults: 1, children: 1, set: true });
  k.bring.push(
    { id: 'bring-ny-bobler', label: 'Bobler', category: 'drink', amount: 6, unit: 'flasker', claimedBy: null, addedBy: null, claims: new Map([[m('u-sofie'), 2]]) },
    { id: 'bring-ny-alkoholfritt', label: 'Alkoholfritt', category: 'drink', claimedBy: m('u-marius'), addedBy: null },
    { id: 'bring-ny-kransekake', label: 'Kransekake', category: 'food', claimedBy: null, addedBy: null, asks: new Map([[m('u-sofie'), waiting('Emma')]]) },
    { id: 'bring-ny-dekke', label: 'Dekke bord', category: 'task', claimedBy: null, addedBy: null },
    { id: 'bring-ny-raketter', label: 'Raketter', category: 'other', claimedBy: null, addedBy: null, open: true, claims: new Map([[m('u-marius'), 1], [m('u-jonas'), 1]]) },
  );
}

/** The demo sommerfest: Maja brings Oskar, Marius somebody without a name, Jonas a guest with a link of their own, and Nora hasn't said. */
function seedSummerKit(k: DemoKit) {
  const m = (u: string) => `${SUMMER_ID}-m-${u}`;
  const along = (u: string, extraAdults: number, names: string[] = []) => k.party.set(m(u), { household: null, extraAdults, children: 0, names, set: true });
  along('u-maja', 1, ['Oskar']);
  along('u-marius', 1);
  for (const id of ['u-jonas', 'guest-fest']) k.party.set(m(id), { household: 'h-fest', extraAdults: 0, children: 0, set: true });
  k.brought.set(m('guest-fest'), m('u-jonas'));
  k.diets.set(m('u-maja'), 'Nøtter');
  k.noDiet.add(m('u-jonas'));
}

/** The demo tacokveld at Sofie's: I am a guest, a couple of things are taken, I am asked about one and the rest is free. */
function seedTacoKit(k: DemoKit) {
  const m = (u: string) => `${TACO_ID}-m-${u}`;
  k.party.set(m('u-maja'), { household: 'h-taco', extraAdults: 0, children: 2, set: true });
  k.party.set(m('u-marius'), { household: 'h-taco', extraAdults: 0, children: 2, set: true });
  k.diets.set(m('u-maja'), 'Laktose');
  k.tasks.toldAt = now();
  const food = (id: string, label: string, note: string, claimedBy: string | null, asks?: DemoBring['asks']) => ({ id: `bring-taco-${id}`, label, note, category: 'food' as const, dish: 'Taco', claimedBy, addedBy: m('u-sofie'), asks });
  k.bring.push(
    food('kjott', 'Kjøttdeig og krydder', '3 pk kjøttdeig, tacokrydder', m('u-maja')),
    food('lefser', 'Lefser, skjell og chips', '3 pk tortillalefser, 2 pk tacoskjell, 2 poser nachochips', null),
    food('gront', 'Grønnsaker', 'Avocado, mais, salat, tomat, agurk, rødløk', null, new Map([[m(ME.id), waiting('Sofie')]])),
    food('romme', 'Rømme, ost og salsa', '2 beger rømme, revet ost, salsa', null),
    { id: 'bring-taco-brus', label: 'Brus', category: 'drink', amount: 4, unit: 'flasker', claimedBy: null, addedBy: m('u-sofie'), claims: new Map([[m('u-jonas'), 2]]) },
    { id: 'bring-taco-dessert', label: 'Dessert', category: 'food', claimedBy: null, addedBy: m('u-sofie') },
    { id: 'bring-taco-rydde', label: 'Rydde kjøkkenet', category: 'task', claimedBy: null, addedBy: m('u-sofie') },
  );
}

/** Those I brought, who answer on a link of their own. */
const demoLinks = (e: PlannerEvent, k: DemoKit, me: EventMember | undefined): string[] => e.members.filter((x) => !!me && !x.userId && x.status !== 'declined' && k.brought.get(x.id) === me.id).map((x) => x.id);

/** Households among those who haven't said no, those with someone coming first (mirrors get_event_kit). */
function partyOf(e: PlannerEvent, k: DemoKit, org: boolean) {
  const live = e.members.filter((x) => x.status !== 'declined');
  const key = (id: string) => k.party.get(id)?.household ?? id;
  const groups = new Map<string, EventMember[]>();
  for (const x of live) groups.set(key(x.id), [...(groups.get(key(x.id)) ?? []), x]);
  const households = [...groups.values()]
    .filter((ms) => ms.some((x) => x.status === 'attending'))
    .map((ms) => {
      const ps = ms.map((x) => k.party.get(x.id));
      const extra = Math.max(0, ...ps.map((p) => p?.extraAdults ?? 0));
      const sorted = [...ms].sort((a, b) => Number(b.status === 'attending') - Number(a.status === 'attending'));
      return {
        id: key(ms[0].id),
        members: sorted.map((x) => ({ memberId: x.id, name: kitFirst(e, x.id), attending: x.status === 'attending' })),
        adults: ms.filter((x) => x.status === 'attending').length + extra,
        declaredAdults: ms.length + extra,
        children: Math.max(0, ...ps.map((p) => p?.children ?? 0)),
        names: ps.map((p) => p?.names ?? []).sort((a, b) => b.length - a.length)[0] ?? [],
        set: ps.some((p) => p?.set),
      };
    })
    .sort((a, b) => [...a.members.map((x) => x.name)].sort()[0].localeCompare([...b.members.map((x) => x.name)].sort()[0]));
  return {
    households,
    // Who hasn't answered only for the organizer, as on the invitation.
    people: live
      .filter((x) => org || x.status === 'attending')
      .map((x) => ({ memberId: x.id, name: kitFirst(e, x.id), attending: x.status === 'attending', household: key(x.id) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** The event and who is asking, by id (signed in) or by invite link. */
function kitResolve(ref: KitRef): { e: PlannerEvent; me: EventMember | undefined; org: boolean } {
  const found = ref.token ? resolveToken(ref.token) : null;
  const e = found?.event ?? (ref.eventId ? findEvent(ref.eventId) : undefined);
  if (!e) throw new Error('not_found');
  const me = found ? viewerMember(e, found.guestId) : e.members.find((m) => m.userId === meId());
  const org = state.signedIn && (e.organizer.id === meId() || e.members.some((m) => m.userId === meId() && m.isCohost));
  return { e, me, org };
}

/**
 * Someone answering through a link: their seat is made the first time, as submitAvailability and submitRsvp do it.
 * Without an account they are remembered on this device; with one they are the signed-in member.
 */
function seatByLink(token: string, name?: string): void {
  const resolved = resolveToken(token);
  if (!resolved) throw new Error(friendlyError('invite_not_found'));
  const { event: e, guestId } = resolved;
  if (state.signedIn && guestId) mergeGuest(guestId);
  let m = viewerMember(e, state.signedIn ? null : guestId);
  const typed = name?.trim() ?? '';
  if (!m) {
    if (!state.signedIn && !typed) throw new Error(friendlyError('name_required'));
    const me = state.me;
    m = {
      id: uid('m'),
      person: state.signedIn ? { id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username } : { id: uid('guest'), name: typed, avatarUrl: null, isGuest: true },
      userId: state.signedIn ? me.id : null,
      role: 'guest',
      status: 'invited',
      unavailableOptionIds: [],
    };
    e.members.push(m);
  }
  if (!state.signedIn) {
    if (typed) m.person.name = typed;
    state.guestName = m.person.name;
    if (!deviceGuestIds.includes(m.person.id)) deviceGuestIds.push(m.person.id);
  }
}

/** «Med appen»: no yes through the link without an account. */
function demoNeedsAccount(e: PlannerEvent, guestId: string | null, m: EventMember | undefined) {
  if (needsAccount({ appRequired: e.appRequired, signedIn: state.signedIn, personal: !!guestId, status: m?.status })) {
    throw new Error('Du må lage en bruker før du kan bli med. Det er gratis, og tar et minutt.');
  }
}

/** «Blir noe av»: once enough have said yes, everyone with the app hears it. */
function demoCheckMinimum(e: PlannerEvent) {
  if (!e.minParticipants || e.minReached || e.status === 'cancelled') return;
  const going = e.members.filter((m) => m.status === 'attending').length;
  if (going < e.minParticipants) return;
  e.minReached = true;
  for (const m of e.members) {
    if (m.userId && m.status !== 'declined') notify(m.userId, { type: 'event_updated', title: 'Det blir noe av! 🎉', body: `${going} er med på ${e.title}`, url: `/event/${e.id}` });
  }
}

const planning = createDemoPlanning({
  wait: async (ms) => {
    await wait(ms);
  },
  uid,
  now,
  meId: () => meId(),
  signedIn: () => state.signedIn,
  findEvent: (id) => findEvent(id),
  findGroup: (id) => findGroup(id),
  kitResolve: (ref) => kitResolve(ref),
  getsPush: (m) => demoGetsPush(m),
  notify: (userId, n) => notify(userId, n),
  messageEvent: (id) => messages.find((m) => m.id === id)?.eventId ?? null,
  weightsOf: (e) => weightsOf(e),
  percentsOf: (e) => sharePercents(sharersOf(e), e.activityDetails?.splitBy),
  eventOfMember: (id) => state.events.find((e) => e.members.some((m) => m.id === id))?.id ?? null,
  householdOf: (e, memberId) => kitOf(e.id).party.get(memberId)?.household ?? memberId,
});

const tasks = createDemoTasks({
  wait: async (ms) => {
    await wait(ms);
  },
  now,
  meId: () => meId(),
  signedIn: () => state.signedIn,
  findEvent: (id) => findEvent(id),
  kitOf: (id) => kitOf(id),
  first: (e, memberId) => kitFirst(e, memberId),
  notify: (userId, n) => notify(userId, n),
  getsPush: (m) => demoGetsPush(m),
  voteWaits: (eventId, members) => planning.voteWaits(eventId, members),
  signupOut: (e) => festival.signupOut(e),
  remindPending: (eventId) => demoRepository.remindPending(eventId),
  findItem: (itemId) => {
    for (const [eventId, k] of kits) {
      const b = k.bring.find((x) => x.id === itemId);
      if (b) return { e: findEvent(eventId), b };
    }
    throw new Error('not_found');
  },
  setOpen: (itemId, open) => demoRepository.kitBringSetOpen(itemId, open),
  setAmount: (itemId, amount) => demoRepository.kitBringSetAmount(itemId, amount),
});

const demoPhoneOf = (userId: string) => (userId === meId() && state.signedIn ? demoPhone.phone : `+47 9${String(Math.abs([...userId].reduce((h, c) => h * 31 + c.charCodeAt(0), 7)) % 10000000).padStart(7, '0')}`.replace(/\s/g, ''));

const payments = createDemoPayments({
  wait: async (ms) => {
    await wait(ms);
  },
  uid,
  now,
  meId: () => meId(),
  findEvent: (id) => findEvent(id),
  kitResolve: (ref) => kitResolve(ref),
  notify: (userId, n) => notify(userId, n),
  getsPush: (m) => demoGetsPush(m),
  signedIn: () => state.signedIn,
  expensesOf: (eventId) => planning.expensesOf(eventId),
  weightsOf: (e) => weightsOf(e),
  householdOf: (e, memberId) => kitOf(e.id).party.get(memberId)?.household ?? memberId,
  // Me: what I typed in. The others: a made-up number, so the demo shows the Vipps part.
  phoneOf: (userId) => demoPhoneOf(userId),
});

const cinema = createDemoCinema({
  wait: async (ms) => {
    await wait(ms);
  },
  now,
  meId: () => meId(),
  findEvent: (id) => findEvent(id),
  kitResolve: (ref) => kitResolve(ref),
  notify: (userId, n) => notify(userId, n),
});

const festival = createDemoFestival({
  eventOf: (memberId) => state.events.find((e) => e.members.some((m) => m.id === memberId)),
  wait: async (ms) => {
    await wait(ms);
  },
  now,
  today,
  meId: () => meId(),
  signedIn: () => state.signedIn,
  findEvent: (id) => findEvent(id),
  kitResolve: (ref) => kitResolve(ref),
  createEvent: (input) => demoRepository.createEvent(input),
  notify: (userId, n) => notify(userId, n),
  uid: () => uid('fest'),
  getsPush: (m) => demoGetsPush(m),
  phoneOf: (userId) => demoPhoneOf(userId),
  attend: (e, m) => {
    if (m.status === 'attending') return;
    if (demoYes(e, m, true) !== 'attending') throw new Error(friendlyError('festival_full'));
    Object.assign(m, { status: 'attending', waitlistedAt: null, respondedAt: now(), answerSetBy: null });
  },
  addGuest: (e, name) => {
    const { guestId, token } = addGuestToEvent(e, uid('guest'), name);
    return { member: e.members.find((m) => m.person.id === guestId)!, token };
  },
  linkOf: (e, m) => addGuestToEvent(e, m.person.id, m.person.name).token,
  partyChanged: (e) => demoPromote(e),
  polls: planning.festivalPolls,
});
alongOf = festival.along;

// One where I am asked, and one of my own with somebody in every step.
seedFestivals(state.events, festival.seed);

const trip = createDemoTrip({
  wait: async (ms) => {
    await wait(ms);
  },
  now,
  today,
  uid,
  meId: () => meId(),
  signedIn: () => state.signedIn,
  seeds: seedTrips(),
  findEvent: (id) => findEvent(id),
  kitResolve: (ref) => kitResolve(ref),
  party: (eventId, memberId) => kitOf(eventId).party.get(memberId),
  // The same setter as the activity kit's, so the households and the headcount agree.
  setParty: (ref: KitRef, input: PartyInput) => demoRepository.kitSetParty(ref, input),
  seatByLink: (token, name) => seatByLink(token, name),
  createEvent: (input) => demoRepository.createEvent(input),
  notify: (userId, n) => notify(userId, n),
  getsPush: (m) => demoGetsPush(m),
  refreshGroups: () => refreshGroupRefs(),
});

const drafts = createDemoDrafts({
  wait: async (ms) => {
    await wait(ms);
  },
  uid,
  now,
  meId: () => meId(),
  signedIn: () => state.signedIn,
  person: (id) => {
    const p = directory().get(id);
    return p ? { id: p.id, name: p.name, avatarUrl: p.avatarUrl, username: p.username } : knownGuest(id);
  },
  canAdd: (id) => (directory().has(id) ? canAddPerson(id) : !!knownGuest(id)),
  findEvent: (id) => findEvent(id),
  notify,
});

const chat = createDemoChat({
  wait: async (ms) => {
    await wait(ms);
  },
  now,
  meId: () => meId(),
  signedIn: () => state.signedIn,
  person: personById,
  events: () => state.events,
  groups: () => state.groups,
  isBlocked: (id) => blockedIds.has(id),
  noticesOf: (eventId) => demoRepository.listEventMessages(eventId),
  noticeReactions: (eventId) => planning.listMessageReactions(eventId),
  seenNotices: (eventId) => void demoRepository.markEventMessagesSeen(eventId),
  hasSeenNotice: (id) => !!messages.find((m) => m.id === id)?.seenBy.includes(meId()),
});

const money = createDemoMoney({
  wait: async (ms) => {
    await wait(ms);
  },
  meId: () => meId(),
  events: () => state.events.filter(isMemberOf),
  payments,
  cinema,
  expensesOf: (eventId) => planning.expensesOf(eventId),
  settledOf: (eventId) => planning.settledOf(eventId),
  weightsOf: (e) => weightsOf(e),
  festival,
});

// The two plans that have been are asked for: I owe Marius, and at home one has paid, one says so and one hasn't.
for (const [id, paid] of Object.entries({ 'ev-poker-past': { 'u-jonas': 'confirmed' }, 'ev-family-past': { 'u-mamma': 'confirmed', 'u-pappa': 'said' } } as Record<string, Record<string, 'confirmed' | 'said'>>)) {
  const e = state.events.find((x) => x.id === id);
  if (e?.selectedDate) payments.seed(e, `${addDays(e.selectedDate, 1)}T09:00:00.000Z`, paid);
}

const kitFirst = (e: PlannerEvent, memberId: string | null) => {
  const m = memberId ? e.members.find((x) => x.id === memberId) : undefined;
  return m ? m.person.name.split(' ')[0] : 'Gjest';
};

function refreshGroupRefs() {
  for (const g of state.groups) {
    const evs = state.events.filter((e) => e.groupId === g.id);
    const ref = (e: PlannerEvent) => ({ id: e.id, title: e.title, date: e.selectedDate ?? null, status: e.status });
    const upcoming = evs.filter((e) => ['draft', 'polling', 'date_selected', 'confirmed'].includes(e.status));
    const past = evs.filter((e) => e.status === 'completed').sort((a, b) => ((a.selectedDate ?? '') < (b.selectedDate ?? '') ? 1 : -1));
    g.nextEvent = upcoming[0] ? ref(upcoming[0]) : null;
    g.lastEvent = past[0] ? ref(past[0]) : null;
    g.pastEvents = past.map(ref);
  }
}

const canAddPerson = (id: string) => id === meId() || isFriend(meId(), id) || sharesContext(meId(), id);

function knownGuest(id: string): GroupMember | undefined {
  for (const g of state.groups) {
    const m = g.members.find((x) => x.id === id && x.isGuest);
    if (m && userMemberIds(g).includes(meId())) return m;
  }
  for (const e of state.events) {
    const m = e.members.find((x) => x.person.id === id && !x.userId);
    if (m && isMemberOf(e)) return { ...m.person, isGuest: true, memberId: m.id, role: 'member' };
  }
  return undefined;
}

/** Moves a guest seat's history to the signed-in user. Mirrors merge_guest_into_user. */
function mergeGuest(guestId: string): { events: number; groups: number } {
  const me = state.me;
  let events = 0;
  let groups = 0;
  for (const e of state.events) {
    const seat = e.members.find((m) => m.person.id === guestId && !m.userId);
    if (!seat) continue;
    const mine = e.members.find((m) => m.userId === me.id);
    if (mine) {
      if (e.activityType === 'festival') festival.merged(seat.id, mine.id);
      e.members = e.members.filter((m) => m !== seat);
    } else {
      seat.userId = me.id;
      seat.person = { id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username };
    }
    events++;
  }
  for (const g of state.groups) {
    const idx = g.members.findIndex((m) => m.id === guestId && m.isGuest);
    if (idx < 0) continue;
    if (g.members.some((m) => m.id === me.id)) g.members.splice(idx, 1);
    else g.members[idx] = { id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username, memberId: g.members[idx].memberId, role: g.members[idx].role };
    groups++;
  }
  // (Their own link still opens the plan, as on the server: they registered on it.)
  deviceGuestIds = deviceGuestIds.filter((x) => x !== guestId);
  return { events, groups };
}

function addGuestToEvent(e: PlannerEvent, guestId: string, name: string): GuestInvite {
  if (!e.members.some((m) => m.person.id === guestId)) {
    e.members.push({ id: uid('m'), person: { id: guestId, name, isGuest: true }, userId: null, role: 'guest', status: 'invited', unavailableOptionIds: [] });
  }
  let invite = personalInvites.find((i) => i.eventId === e.id && i.guestId === guestId);
  if (!invite) {
    invite = { token: uid('p'), eventId: e.id, guestId };
    personalInvites.push(invite);
  }
  return { guestId, name, token: invite.token };
}

function checkUsernameSync(username: string, displayName?: string): UsernameCheck {
  const normalized = normalizeUsername(username);
  const taken = (u: string) => [...directory().values()].some((p) => p.id !== meId() && normalizeUsername(p.username) === u);
  const problem = usernameFormatProblem(normalized);
  if (!problem && !taken(normalized)) return { normalized, available: true, reason: null, suggestions: [] };
  const words = (displayName ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const slug = (s: string) => s.replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9_.]/g, '');
  const first = slug(words[0] ?? normalized);
  const last = words.length > 1 ? slug(words[words.length - 1]) : '';
  const base = slug(normalized) || first;
  const candidates = [base + last.slice(0, 1), first.slice(0, 4) + last.slice(0, 1), base + (10 + Math.floor(Math.random() * 89)), `${first}.${last}`, `${base}_`, base + last.slice(0, 3)];
  const suggestions = [...new Set(candidates.map((c) => c.slice(0, 24)))].filter((c) => c !== normalized && !usernameFormatProblem(c) && !taken(c)).slice(0, 3);
  return { normalized, available: false, reason: problem ?? 'taken', suggestions };
}

// ---------------------------------------------------------------------------

export const demoRepository: Repository = {
  kind: 'demo',
  ...planning,
  ...chat,
  ...drafts,
  ...cinema.methods,

  ...festival.methods,
  ...trip.methods,
  ...tasks.methods,
  getEventPayments: payments.getEventPayments,
  paymentAction: payments.paymentAction,
  async collectPayments(eventId) {
    const n = await payments.collectPayments(eventId);
    if (n) planning.closeAsk(eventId);
    return n;
  },
  getPayPhone: payments.getPayPhone,
  getMyMoney: money.getMyMoney,

  /** Mirrors my_questions (20270118000002_festival_signup.sql). */
  async myQuestions() {
    await wait(120);
    if (!state.signedIn) return { events: [], groups: [] };
    const cards = ['rsvp', 'asked', 'party', 'diet'];
    const events = state.events
      .map((e) => ({ e, m: e.members.find((x) => x.userId === meId()) }))
      .filter(({ e, m }) => m && m.status !== 'declined' && m.status !== 'waitlisted' && e.status !== 'cancelled')
      .sort((a, b) => `${a.e.selectedDate ?? '9999'}${a.e.startTime ?? '99'}`.localeCompare(`${b.e.selectedDate ?? '9999'}${b.e.startTime ?? '99'}`))
      .map(({ e, m }) => {
        // Asked mostly after the plan, when nothing else about it is.
        const paid = planning.expensesWait(e, m!.id) ? (['expenses'] as const) : [];
        if (isOver(e)) return { eventId: e.id, title: e.title, needs: [...paid], polls: [] };
        const invited = m!.role === 'guest' && !(hasPart(e, 'signup') && signupClosed(e)) && (m!.status === 'invited' || m!.status === 'opened' || !!trip.waitingOn(e)?.some((x) => x.id === m!.id));
        const missing = tasks.waiting(e, m!.id).filter((n): n is Extract<QuestionNeed, typeof n> => n !== 'rsvp' && cards.includes(n));
        return { eventId: e.id, title: e.title, needs: [...(invited ? (['rsvp'] as const) : []), ...festival.questions(e, m!.id), ...missing, ...paid], polls: planning.waitingPolls({ eventId: e.id }), plusOne: hasPart(e, 'plus_one') };
      });
    const gangs = state.groups.filter((g) => userMemberIds(g).includes(meId())).map((g) => ({ groupId: g.id, name: g.name, polls: planning.waitingPolls({ groupId: g.id }) }));
    return { events: events.filter((x) => x.needs.length || x.polls.length), groups: gangs.filter((g) => g.polls.length) };
  },

  async getMe() {
    await hydrated;
    await wait(50);
    return state.signedIn ? clone(state.me) : null;
  },

  onAuthChange(cb) {
    authListeners.add(cb);
    return () => authListeners.delete(cb);
  },

  async sendOtp() {
    await wait(600);
  },

  async verifyOtp(target, code) {
    await wait(600);
    if (code.length < 6) throw new Error('Koden har 6–8 sifre');
    // Demo: a known e-mail signs in to that profile; any other e-mail signs in as Emma.
    const account = accounts.find((a) => a.email === target.email.trim().toLowerCase());
    setSignedIn(true, account?.profile ?? { ...ME });
  },

  async signUp(input) {
    await wait(700);
    const email = input.email.trim().toLowerCase();
    if (accounts.some((a) => a.email === email) || email === ME.email) throw new Error('Det finnes allerede en konto med denne e-posten');
    const check = checkUsernameSync(input.username, input.displayName);
    if (!check.available) throw new Error(`@${check.normalized} er opptatt`);
    const profile: Profile = {
      id: uid('u'),
      name: input.displayName.trim(),
      username: input.username.trim().replace(/^@+/, ''),
      avatarUrl: null,
      bio: null,
      discoverability: 'everyone',
      onboarded: true,
      tier: 'free',
      email,
    };
    // Signed in by verifyOtp with the e-mailed code.
    accounts.push({ email, password: null, profile });
  },

  async signInWithPassword(email, password) {
    await wait(500);
    const account = accounts.find((a) => a.email === email.trim().toLowerCase());
    if (account && account.password !== password) throw new Error('Feil e-post eller passord');
    // Demo: any other e-mail signs in as Emma.
    setSignedIn(true, account?.profile ?? { ...ME });
  },

  async signOut() {
    await wait(200);
    setSignedIn(false);
  },

  async deleteAccount() {
    await wait(600);
    state = createSeed();
    roleRequests.splice(0, roleRequests.length, ...seedRoleRequests());
    accounts = [];
    inbox = new Map([[ME.id, state.notifications]]);
    deviceGuestIds = [];
    personalInvites = [];
    setSignedIn(false);
  },

  async updateProfile(patch: ProfilePatch) {
    await wait();
    if (patch.username !== undefined) {
      const check = checkUsernameSync(patch.username, patch.name ?? state.me.name);
      if (!check.available) throw new Error(check.reason === 'taken' ? `@${check.normalized} er opptatt` : 'Ugyldig brukernavn');
      state.me.username = patch.username.trim().replace(/^@+/, '');
    }
    if (patch.name !== undefined) state.me.name = patch.name.trim();
    if (patch.avatarUri !== undefined) state.me.avatarUrl = patch.avatarUri;
    if (patch.bio !== undefined) state.me.bio = patch.bio;
    if (patch.discoverability !== undefined) state.me.discoverability = patch.discoverability;
    if (patch.onboarded) state.me.onboarded = true;
    const account = accounts.find((a) => a.profile.id === state.me.id);
    if (account) account.profile = state.me;
    return clone(state.me);
  },

  async checkUsername(username, displayName) {
    await wait(180);
    return checkUsernameSync(username, displayName);
  },

  async claimGuest(opts) {
    await wait(300);
    if (!state.signedIn) return { events: 0, groups: 0 };
    const total = { events: 0, groups: 0 };
    const ids = new Set(deviceGuestIds);
    const personal = opts?.inviteToken ? personalInvites.find((i) => i.token === opts.inviteToken) : undefined;
    if (personal) ids.add(personal.guestId);
    for (const id of ids) {
      const r = mergeGuest(id);
      total.events += r.events;
      total.groups += r.groups;
    }
    state.guestName = null;
    refreshGroupRefs();
    return total;
  },

  async listEvents() {
    await wait();
    return state.events.filter((e) => e.status !== 'cancelled' && (isMemberOf(e) || demoIsRoleHolder(e))).map(presentEvent);
  },

  async getEvent(id) {
    await wait(160);
    return presentEvent(findEvent(id));
  },

  async createEvent(input) {
    await wait(650);
    const id = uid('ev');
    const token = uid('t');
    let groupId = input.groupId ?? null;
    const dir = directory();
    const people = [...new Set(input.memberIds)]
      .filter((pid) => pid !== meId() && canAddPerson(pid))
      .map((pid) => dir.get(pid))
      .filter((p): p is DirectoryEntry => !!p);

    if (!groupId && input.saveAsGroupName) {
      const g = await this.createGroup({ name: input.saveAsGroupName, coverImageUrl: input.coverImageUrl, userIds: people.map((p) => p.id), guestIds: input.guestIds });
      const stored = findGroup(g.id);
      stored.defaults = { title: input.title, category: input.category, timeHint: input.timeHint, startTime: input.startTime ?? null };
      groupId = g.id;
    }

    const detail = (date: string) => input.optionDetails?.find((x) => x.date === date);
    const options =
      input.dateMode === 'poll'
        ? [...input.optionDates].sort().map((date) => ({ id: uid('o'), date, startTime: detail(date)?.startTime ?? null, endDate: detail(date)?.endDate ?? null }))
        : [];
    const fixed = input.dateMode === 'fixed';
    const me = state.me;
    const event: PlannerEvent = {
      id,
      title: input.title,
      category: input.category,
      coverImageUrl: input.coverImageUrl,
      status: fixed ? 'confirmed' : input.dateMode === 'poll' ? 'polling' : 'draft',
      dateMode: input.dateMode,
      spontaneous: !!input.spontaneous,
      organizer: { id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username },
      groupId,
      periodLabel: input.periodLabel ?? periodLabelFor(input.optionDates),
      timeHint: input.timeHint,
      startTime: input.startTime ?? null,
      durationMinutes: input.durationMinutes ?? null,
      selectedDate: fixed ? input.fixedDate ?? null : null,
      location: input.location ?? null,
      description: input.description ?? null,
      options,
      members: [
        { id: uid('m'), person: { id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username }, userId: me.id, role: 'organizer', status: fixed ? 'attending' : 'responded', unavailableOptionIds: [], respondedAt: now() },
        ...people.map<EventMember>((p) => ({ id: uid('m'), person: { id: p.id, name: p.name, avatarUrl: p.avatarUrl, username: p.username }, userId: p.id, role: 'guest', status: 'invited', unavailableOptionIds: [] })),
      ],
      inviteToken: token,
      photos: [],
      createdAt: now(),
      lockedAt: fixed ? now() : null,
      answerDeadline: input.answerDeadline ?? null,
      deadlineAction: input.deadlineAction ?? 'lock',
      minParticipants: input.minParticipants ?? null,
      minReached: false,
    };
    state.events.unshift(event);

    const guests: GuestInvite[] = [];
    for (const gid of input.guestIds ?? []) {
      const g = knownGuest(gid);
      if (g) guests.push(addGuestToEvent(event, g.id, g.name));
    }
    for (const name of input.guestNames ?? []) {
      if (name.trim()) guests.push(addGuestToEvent(event, uid('guest'), name.trim().slice(0, 60)));
    }
    refreshGroupRefs();
    const places = (input.placePoll ?? []).map((x) => x.trim()).filter(Boolean);
    if (places.length >= 2) {
      await planning.createPoll({ eventId: id, question: 'Hvor skal vi være?', kind: 'place', guestsCanAdd: true, closesAt: input.answerDeadline ?? null, options: places });
    }
    return { eventId: id, inviteToken: token, groupId, guests };
  },

  async updateEvent(id, patch) {
    await wait();
    const e = findEvent(id);
    Object.assign(e, {
      ...(patch.title !== undefined && { title: patch.title }),
      ...(patch.description !== undefined && { description: patch.description }),
      ...(patch.startTime !== undefined && { startTime: patch.startTime }),
      ...(patch.durationMinutes !== undefined && { durationMinutes: patch.durationMinutes }),
      ...(patch.timeHint !== undefined && { timeHint: patch.timeHint }),
      ...(patch.location !== undefined && { location: patch.location }),
      ...(patch.coverImageUrl !== undefined && { coverImageUrl: patch.coverImageUrl }),
      ...(patch.maxParticipants !== undefined && { maxParticipants: patch.maxParticipants }),
      ...(patch.guestsCanInvite !== undefined && { guestsCanInvite: patch.guestsCanInvite }),
      ...(patch.appRequired !== undefined && { appRequired: patch.appRequired }),
      ...(patch.price !== undefined && { price: patch.price }),
      ...(patch.activityType !== undefined && { activityType: patch.activityType }),
      ...(patch.rolePlaces !== undefined && { rolePlaces: patch.rolePlaces }),
      ...(patch.venueCapacity !== undefined && { venueCapacity: patch.venueCapacity }),
      ...(patch.answerDeadline !== undefined && { answerDeadline: patch.answerDeadline }),
      ...(patch.deadlineAction !== undefined && { deadlineAction: patch.deadlineAction }),
      ...(patch.signupUntil !== undefined && { signupUntil: patch.signupUntil }),
      ...(patch.minParticipants !== undefined && { minParticipants: patch.minParticipants }),
    });
    demoCheckMinimum(e);
    if (e.activityType && e.venueCapacity && e.maxParticipants && e.maxParticipants + (e.rolePlaces ?? 0) > e.venueCapacity) {
      throw new Error(`Det er bare plass til ${e.venueCapacity} totalt`);
    }
    demoPromote(e);
    demoRecount(e);
  },

  async lockDate(eventId, optionId) {
    await wait(500);
    const e = findEvent(eventId);
    const option = e.options.find((o) => o.id === optionId);
    if (!option) throw new Error('Fant ikke datoen');
    e.status = 'confirmed';
    e.selectedOptionId = optionId;
    e.selectedDate = option.date;
    e.endDate = option.endDate ?? null;
    e.lockedAt = now();
    if (option.startTime) {
      e.startTime = option.startTime;
      e.timeHint = 'exact';
    }
    if (e.timeHint === 'evening' && !e.startTime) e.startTime = '18:00';
    for (const m of e.members) {
      if (m.role === 'organizer' || m.status === 'responded') {
        m.status = m.unavailableOptionIds.includes(optionId) ? 'declined' : 'attending';
      }
    }
    demoCheckMinimum(e);
    refreshGroupRefs();
  },

  async startPoll(eventId, optionDates, setup) {
    await wait(400);
    const e = findEvent(eventId);
    const detail = (date: string) => setup?.optionDetails?.find((x) => x.date === date);
    e.options = [...optionDates].sort().map((date) => ({ id: uid('o'), date, startTime: detail(date)?.startTime ?? null, endDate: detail(date)?.endDate ?? null }));
    if (setup?.time) Object.assign(e, setup.time);
    if (setup?.answerDeadline !== undefined) e.answerDeadline = setup.answerDeadline;
    if (setup?.deadlineAction) e.deadlineAction = setup.deadlineAction;
    e.status = 'polling';
    e.dateMode = 'poll';
    e.periodLabel = periodLabelFor(optionDates);
    // «Jeg er med» still has to answer the dates; «Ikke denne gangen» stays out.
    for (const m of e.members) if (m.role === 'guest' && m.status === 'attending') m.status = 'invited';
    refreshGroupRefs();
  },

  async setOptionDetails(eventId, details) {
    await wait(200);
    const e = findEvent(eventId);
    for (const o of e.options) {
      const x = details.find((dd) => dd.date === o.date);
      if (x) {
        o.startTime = x.startTime ?? null;
        o.endDate = x.endDate ?? null;
      }
    }
  },

  async setRsvp(eventId, attending) {
    await wait();
    const e = findEvent(eventId);
    const m = e.members.find((x) => x.userId === meId());
    if (m) {
      const after = cinema.answering(e, m, attending);
      const afterFestival = festival.answering(e, m, attending);
      const wasComing = m.status === 'attending';
      m.status = attending ? demoYes(e, m) : 'declined';
      m.waitlistedAt = m.status === 'waitlisted' ? (m.waitlistedAt ?? now()) : null;
      m.respondedAt = now();
      m.answerSetBy = null;
      if (!attending) tasks.release(e, m);
      demoCompanyLeft(e, m);
      if (wasComing && !attending) demoPromote(e);
      demoRecount(e);
      demoCheckMinimum(e);
      after();
      afterFestival();
    }
  },

  async deleteEvent(eventId) {
    await wait();
    const e = findEvent(eventId);
    if (e.organizer.id !== meId()) throw new Error('Bare den som laget arrangementet kan slette det');
    state.events = state.events.filter((x) => x.id !== eventId);
    refreshGroupRefs();
  },

  async cancelEvent(eventId) {
    await wait();
    const e = findEvent(eventId);
    e.status = 'cancelled';
    festival.cancelled(e);
    refreshGroupRefs();
  },

  async createEventSeries(eventId, config) {
    await wait(200);
    const e = findEvent(eventId);
    if (e.organizer.id !== meId()) throw new Error('Bare arrangøren kan gjenta arrangementet');
    // Demo: the series is shown on the event; new rounds are made by the server job in production.
    const at = e.selectedDate ?? today();
    e.series = { ...config, id: uid('series'), status: 'active', organizerId: e.organizer.id, anchorDate: at, endDate: null, title: e.title, timeHint: e.timeHint, startTime: e.startTime ?? null, locationName: e.location?.name ?? null, skips: [] };
    e.seriesPeriodStart = at;
    return e.series.id;
  },

  async setSeriesPeople(seriesId, people) {
    await wait(200);
    seriesPeople.set(seriesId, people);
    for (const e of state.events) {
      if (e.series?.id !== seriesId) continue;
      e.maxParticipants = people.maxParticipants;
      for (const m of e.members) m.isCohost = !!m.userId && people.cohostIds.includes(m.userId);
      demoRecount(e);
    }
  },

  async getSeriesPeople(seriesId) {
    await wait(100);
    return seriesPeople.get(seriesId) ?? { cohostIds: [], reservedIds: [], maxParticipants: null };
  },

  async remindPending(eventId) {
    await wait(300);
    const e = findEvent(eventId);
    const pending = trip.waitingOn(e) ?? e.members.filter((m) => m.role === 'guest' && (m.status === 'invited' || m.status === 'opened'));
    return {
      sent: pending.filter((m) => m.userId).length,
      withoutAccount: pending.filter((m) => !m.userId).length,
      reached: pending.filter(demoGetsPush).map((m) => m.id),
      recent: [],
      unreached: pending.filter((m) => !demoGetsPush(m)).map((m) => m.id),
    };
  },

  async getEventPeopleStatus(eventId) {
    await wait(100);
    return findEvent(eventId)
      .members.filter((m) => m.role === 'guest')
      .map((m) => ({ memberId: m.id, getsPush: demoGetsPush(m), hasApp: !!m.userId && !websiteOnly.has(m.userId), askedAt: askedAt.get(m.id) ?? null }));
  },

  async askToInvite(memberId) {
    await wait(200);
    const e = state.events.find((x) => x.members.some((m) => m.id === memberId));
    const m = e?.members.find((x) => x.id === memberId);
    if (!e || !m?.userId) throw new Error('member_not_found');
    askedAt.set(memberId, now());
    notify(m.userId, { type: 'event_updated', kind: 'invite_nudge', title: `${freshPerson(e.organizer).name.split(' ')[0]} lurer på om du vil invitere noen`, url: `/event/${e.id}`, actor: e.organizer });
  },

  async announceFreePlaces(eventId, body, memberIds) {
    await wait(300);
    const e = findEvent(eventId);
    const to = e.members.filter((m) => m.status === 'attending' && m.userId && m.userId !== meId() && (!memberIds || memberIds.includes(m.id)));
    if (!to.length) throw new Error('Ingen som kommer har konto ennå');
    const me = state.me;
    messages.push({ id: uid('msg'), eventId, body: body.trim().slice(0, 1000), createdAt: now(), author: { id: me.id, name: me.name, avatarUrl: me.avatarUrl }, seenBy: [], kind: 'seats_open', to: to.map((m) => m.userId!) });
    return to.length;
  },

  async addEventMembers(eventId, userIds) {
    await wait(300);
    const e = findEvent(eventId);
    const dir = directory();
    let added = 0;
    for (const id of new Set(userIds)) {
      const p = dir.get(id);
      if (!p || id === meId() || !canAddPerson(id) || e.members.some((m) => m.userId === id)) continue;
      e.members.push({ id: uid('m'), person: { id: p.id, name: p.name, avatarUrl: p.avatarUrl, username: p.username }, userId: p.id, role: 'guest', status: 'invited', unavailableOptionIds: [], invitedBy: meId() });
      added++;
    }
    return added;
  },

  async addEventGuests(eventId, names, guests = []) {
    await wait(200);
    const e = findEvent(eventId);
    if (!canAddWithoutAccount(e, e.organizer.id === meId()) && (names.length || guests.some((g) => !e.members.some((m) => m.person.id === g.guestId)))) {
      throw new Error('Her må alle ha en bruker. Del lenken, så lager de en og svarer der.');
    }
    return [...guests.map((g) => addGuestToEvent(e, g.guestId, g.name)), ...names.map((name) => addGuestToEvent(e, uid('guest'), name.trim().slice(0, 60)))];
  },

  async getMyInviteLink(eventId) {
    return findEvent(eventId).inviteToken;
  },

  async markEventOpened(eventId) {
    const mine = findEvent(eventId).members.find((m) => m.userId === meId());
    if (mine?.status === 'invited') mine.status = 'opened';
  },

  async removeEventMember(memberId) {
    await wait(200);
    for (const e of state.events) {
      const was = e.members.find((m) => m.id === memberId);
      if (!was) continue;
      festival.removing(e, memberId);
      festival.left(e, memberId);
      e.members = e.members.filter((m) => m.id !== memberId);
      if (was.status === 'attending') demoPromote(e);
      demoRecount(e);
    }
  },

  async setMemberAnswer(memberId, status) {
    await wait(200);
    const e = state.events.find((x) => x.members.some((m) => m.id === memberId));
    const m = e?.members.find((x) => x.id === memberId);
    if (!e || !m || m.role === 'organizer') throw new Error('member_not_found');
    const wasPlaced = m.status === 'attending';
    m.status = status === 'attending' ? demoYes(e, m, true) : status;
    m.waitlistedAt = m.status === 'waitlisted' ? (m.waitlistedAt ?? now()) : null;
    m.respondedAt = status === 'invited' ? null : now();
    m.answerSetBy = status === 'invited' ? null : freshPerson(e.organizer).name.split(' ')[0];
    demoCompanyLeft(e, m);
    if (wasPlaced && m.status !== 'attending') demoPromote(e);
    if (m.status !== 'attending') festival.left(e, m.id);
    demoRecount(e);
    return m.status;
  },

  async renameGuest(memberId, name) {
    await wait(150);
    const m = state.events.flatMap((e) => e.members).find((x) => x.id === memberId);
    const next = name.trim().replace(/\s+/g, ' ').slice(0, 60).trim();
    if (!m || m.userId) throw new Error('not_a_guest');
    if (!next) throw new Error('name_required');
    m.person = { ...m.person, name: next };
  },

  async setMemberPaysShare(memberId, paysShare) {
    await wait(150);
    for (const e of state.events) {
      const m = e.members.find((x) => x.id === memberId);
      if (!m) continue;
      m.paysShare = paysShare;
      demoRecount(e);
    }
  },

  async getEventPeople(eventId) {
    await wait(100);
    const e = findEvent(eventId);
    return { cohostIds: e.members.filter((m) => m.isCohost && m.userId).map((m) => m.userId!), reservedIds: eventReserved.get(eventId) ?? [] };
  },

  async setEventPeople(eventId, people) {
    await wait(200);
    const e = findEvent(eventId);
    for (const m of e.members) m.isCohost = !!m.userId && people.cohostIds.includes(m.userId);
    eventReserved.set(eventId, people.reservedIds);
    demoRecount(e);
  },

  async setSeriesCover(seriesId, coverImageUrl, eventId) {
    await wait(200);
    // Demo: only the round you're looking at; the server also updates the coming rounds.
    findEvent(eventId).coverImageUrl = coverImageUrl;
    void seriesId;
  },

  async skipSeriesDate(seriesId, date, skip) {
    await wait(150);
    for (const e of state.events) {
      if (e.series?.id !== seriesId) continue;
      if (e.series.organizerId && e.series.organizerId !== meId()) throw new Error('not_organizer');
      const skips = new Set(e.series.skips ?? []);
      if (skip) skips.add(date);
      else skips.delete(date);
      e.series = { ...e.series, skips: [...skips].sort() };
    }
  },

  async endSeriesFrom(seriesId, date) {
    await wait(150);
    for (const e of state.events) if (e.series?.id === seriesId) e.series = { ...e.series, endDate: addDays(date, -1) };
  },

  async setSeriesBasics(seriesId, b) {
    await wait(150);
    for (const e of state.events) {
      if (e.series?.id === seriesId) e.series = { ...e.series, title: b.title, timeHint: b.timeHint, startTime: b.startTime, locationName: b.locationName };
    }
  },

  async updateEventSeries(seriesId, patch) {
    await wait(200);
    for (const e of state.events) if (e.series?.id === seriesId) e.series = { ...e.series, ...patch };
  },

  async listEventMessages(eventId) {
    await wait(150);
    const e = findEvent(eventId);
    if (!isMemberOf(e)) return [];
    const others = e.members.filter((m) => m.userId && m.userId !== e.organizer.id && m.status !== 'declined');
    const organizerSide = e.organizer.id === meId() || !!e.members.find((m) => m.userId === meId())?.isCohost;
    return clone(messages.filter((m) => m.eventId === eventId && (!m.to || organizerSide || m.to.includes(meId()))))
      .reverse()
      .map(({ eventId: _e, seenBy, to, ...m }) => {
        const got = to ? others.filter((o) => to.includes(o.userId!)) : others;
        return {
          ...m,
          author: freshPerson(m.author),
          seenCount: m.author.id === meId() ? got.filter((o) => seenBy.includes(o.userId!)).length : null,
          recipientCount: m.author.id === meId() ? got.length : null,
        };
      });
  },

  async postEventMessage(eventId, body) {
    await wait(300);
    const e = findEvent(eventId);
    if (e.organizer.id !== meId() && !e.members.find((m) => m.userId === meId())?.isCohost) throw new Error('Bare arrangøren kan sende beskjeder');
    if (!body.trim()) throw new Error('Skriv en beskjed først');
    const me = state.me;
    messages.push({ id: uid('msg'), eventId, body: body.trim().slice(0, 1000), createdAt: now(), author: { id: me.id, name: me.name, avatarUrl: me.avatarUrl }, seenBy: [] });
  },

  async markEventMessagesSeen(eventId) {
    for (const m of messages) if (m.eventId === eventId && !m.seenBy.includes(meId())) m.seenBy.push(meId());
  },

  async addEventPhotos(eventId, uris) {
    await wait(500);
    const e = findEvent(eventId);
    if (!isMemberOf(e)) throw new Error('Du er ikke med på arrangementet');
    e.photos.push(...uris);
  },


  subscribeToEvent(eventId, onChange) {
    // Simulate a live answer arriving while the organizer looks at the results.
    if (eventId !== 'ev-poker' || liveDemoPlayed) return () => {};
    const timer = setTimeout(() => {
      const e = state.events.find((x) => x.id === eventId);
      const henrik = e?.members.find((m) => m.person.id === PEOPLE.henrik.id);
      if (!e || !henrik || henrik.status === 'responded') return;
      liveDemoPlayed = true;
      henrik.status = 'responded';
      henrik.respondedAt = now();
      henrik.unavailableOptionIds = [e.options[5]?.id, e.options[0]?.id].filter(Boolean) as string[];
      notify(e.organizer.id, { type: 'response_received', title: 'Henrik har svart på Kortkveld', body: '6 av 8 har svart', url: `/event/${eventId}`, actor: PEOPLE.henrik });
      onChange();
    }, 5000);
    return () => clearTimeout(timer);
  },

  async suggestInvitees(category, title) {
    await wait(120);
    const mine = state.groups.filter((g) => userMemberIds(g).includes(meId()));
    const t = (title ?? '').toLowerCase();
    const byTitle = t.length >= 3 ? mine.find((g) => t.includes(g.name.toLowerCase()) || g.name.toLowerCase().includes(t.split(' ')[0])) : undefined;
    const byCategory = category
      ? mine.find((g) => g.defaults.category === category || state.events.some((e) => e.groupId === g.id && e.category === category))
      : undefined;
    const counts = new Map<string, { person: Person; times: number }>();
    for (const e of state.events) {
      if (e.organizer.id !== meId() || e.status === 'cancelled' || (category && e.category !== category)) continue;
      for (const m of e.members) {
        if (!m.userId || m.userId === meId()) continue;
        const c = counts.get(m.userId) ?? { person: m.person, times: 0 };
        c.times++;
        counts.set(m.userId, c);
      }
    }
    const people = [...counts.values()]
      .filter((c) => c.times >= 2)
      .sort((a, b) => b.times - a.times)
      .slice(0, 8)
      .map((c) => ({ ...c.person, times: c.times }));
    return clone({ groupId: (byTitle ?? byCategory)?.id ?? null, people });
  },

  async createDateClearance(input) {
    await wait(300);
    const id = uid('cl');
    const key = input.keyUserId ? directory().get(input.keyUserId) : undefined;
    const c: DemoClearance = {
      id,
      token: uid('avklar'),
      organizerId: meId(),
      keyUserId: input.keyUserId ?? null,
      keyName: input.keyName.trim() || key?.name || 'Gjest',
      title: input.draft.title,
      note: input.note?.trim() || null,
      status: 'pending',
      reply: null,
      answeredAt: null,
      days: [...new Set(input.dates)].sort().map((date) => ({ date, ok: null })),
      draft: clone(input.draft),
      eventIds: [],
      createdAt: now(),
    };
    clearances.unshift(c);
    if (c.keyUserId) {
      notify(c.keyUserId, { type: 'invited', title: `${state.me.name.split(' ')[0]} lurer på hvilke dager som passer`, body: c.title, url: `/a/${c.token}` });
    }
    return { id, token: c.token };
  },

  async listDateClearances() {
    await wait(120);
    return clone(clearances.filter((c) => c.organizerId === meId() && c.status !== 'cancelled'));
  },

  async getDateClearance(id) {
    await wait(120);
    const c = clearances.find((x) => x.id === id && (x.organizerId === meId() || x.keyUserId === meId()));
    return c ? clone(c) : null;
  },

  async getClearanceByToken(token) {
    await wait(200);
    const c = clearances.find((x) => x.token === token && x.status !== 'cancelled');
    if (!c) return null;
    const organizer = freshPerson(directory().get(c.organizerId) ?? state.me);
    return clone({
      token,
      title: c.title,
      category: c.draft.category,
      coverImageUrl: c.draft.coverImageUrl,
      timeHint: c.draft.timeHint,
      startTime: c.draft.startTime ?? null,
      placeName: c.draft.location?.name ?? null,
      note: c.note,
      keyName: c.keyName,
      status: c.status,
      reply: c.reply,
      organizer: { name: organizer.name.split(' ')[0], avatarUrl: organizer.avatarUrl ?? null },
      days: c.days,
    });
  },

  async answerDateClearance(token, okDates, reply) {
    await wait(300);
    const c = clearances.find((x) => x.token === token && x.status !== 'cancelled');
    if (!c) throw new Error('not_found');
    if (c.status === 'done') throw new Error('already_done');
    for (const d of c.days) d.ok = okDates.includes(d.date);
    c.status = 'answered';
    c.answeredAt = now();
    c.reply = reply?.trim() || null;
    const ok = c.days.filter((d) => d.ok).length;
    notify(c.organizerId, {
      type: 'response_received',
      title: `${c.keyName.split(' ')[0]} har svart på ${c.title}`,
      body: ok === c.days.length ? 'Alle dagene passer.' : ok ? `${ok} av ${c.days.length} dager passer.` : 'Ingen av dagene passet.',
      url: `/avklaring/${c.id}`,
    });
  },

  async finishDateClearance(id, eventIds) {
    await wait(120);
    const c = clearances.find((x) => x.id === id && x.organizerId === meId());
    if (!c || c.status === 'done' || c.status === 'cancelled') throw new Error('not_found');
    c.status = 'done';
    c.eventIds = eventIds;
  },

  async cancelDateClearance(id) {
    await wait(120);
    const c = clearances.find((x) => x.id === id && x.organizerId === meId());
    if (!c || c.status === 'done' || c.status === 'cancelled') throw new Error('not_found');
    c.status = 'cancelled';
  },

  async listVenues(activityType) {
    await wait(100);
    return clone(venues.filter((v) => v.ownerId === meId() && v.activityType === activityType).sort((a, b) => a.name.localeCompare(b.name)).map(({ ownerId: _o, ...v }) => v));
  },

  async saveVenue(venue) {
    await wait(150);
    const name = venue.name.trim();
    let v = venues.find((x) => x.ownerId === meId() && (x.id === venue.id || (x.activityType === venue.activityType && x.name.toLowerCase() === name.toLowerCase())));
    if (v) Object.assign(v, { name, capacity: venue.capacity ?? null });
    else {
      v = { id: uid('venue'), ownerId: meId(), activityType: venue.activityType, name, capacity: venue.capacity ?? null };
      venues.push(v);
    }
    const { ownerId: _o, ...out } = v;
    return clone(out);
  },

  async deleteVenue(id) {
    await wait(100);
    const i = venues.findIndex((v) => v.id === id && v.ownerId === meId());
    if (i >= 0) venues.splice(i, 1);
  },

  async createRoleRequest(input) {
    await wait(250);
    if (!input.dates.length) throw new Error('bad_dates');
    if (!input.candidates.length) throw new Error('bad_candidates');
    const r: DemoRoleRequest = {
      id: uid('rr'),
      organizerId: meId(),
      activityType: input.activityType,
      roleKey: input.roleKey,
      roleLabel: input.roleLabel,
      title: input.title,
      timeHint: input.timeHint,
      startTime: input.startTime,
      placeName: input.placeName,
      note: input.note?.trim() || null,
      mode: input.mode,
      status: 'open',
      createdAt: now(),
      dates: [...input.dates]
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .map((d) => ({ id: uid('rd'), date: d.date, eventId: d.eventId, assignedCandidateId: null, eventCancelled: false, inviteNow: d.inviteNow ?? true, theme: null, answers: [] })),
      candidates: [],
    };
    roleRequests.unshift(r);
    const candidates = demoCandidates(r, input.candidates, r.dates.map((d) => d.id));
    return { id: r.id, candidates };
  },

  async listRoleRequests() {
    await wait(120);
    const mine = roleRequests.filter((r) => r.organizerId === meId() && r.status === 'open');
    mine.forEach(demoSyncCancelled);
    return clone(mine.map(({ organizerId: _o, ...r }) => r));
  },

  async getRoleRequest(id) {
    await wait(120);
    const r = roleRequests.find((x) => x.id === id && x.organizerId === meId());
    if (!r) return null;
    demoSyncCancelled(r);
    const { organizerId: _o, ...out } = r;
    return clone(out);
  },

  async getRoleRequestByToken(token) {
    await wait(200);
    const r = roleRequests.find((x) => x.status === 'open' && x.candidates.some((c) => c.token === token));
    if (!r) return null;
    demoSyncCancelled(r);
    const c = r.candidates.find((x) => x.token === token)!;
    const organizer = freshPerson(directory().get(r.organizerId) ?? state.me);
    return clone({
      token,
      activityType: r.activityType,
      roleLabel: r.roleLabel,
      title: r.title,
      timeHint: r.timeHint,
      startTime: r.startTime,
      placeName: r.placeName,
      note: r.note,
      name: c.name,
      reply: c.reply,
      answeredAt: c.answeredAt,
      organizer: { name: organizer.name.split(' ')[0], avatarUrl: organizer.avatarUrl ?? null },
      dates: r.dates
        .filter((d) => d.answers.some((a) => a.candidateId === c.id))
        .map((d) => ({
          id: d.id,
          date: d.date,
          answer: d.answers.find((a) => a.candidateId === c.id)!.answer,
          mine: d.assignedCandidateId === c.id,
          taken: !!d.assignedCandidateId && d.assignedCandidateId !== c.id,
          cancelled: d.eventCancelled,
          theme: d.assignedCandidateId === c.id ? d.theme : null,
          eventId: d.assignedCandidateId === c.id && r.mode === 'each' && !!c.userId ? d.eventId : null,
        })),
    });
  },

  async answerRoleRequest(token, answers, reply) {
    await wait(300);
    const r = roleRequests.find((x) => x.status === 'open' && x.candidates.some((c) => c.token === token));
    if (!r) throw new Error('not_found');
    demoSyncCancelled(r);
    const c = r.candidates.find((x) => x.token === token)!;
    let dropped = 0;
    let got = 0;
    let ready = 0;
    for (const [dateId, answer] of Object.entries(answers)) {
      const d = r.dates.find((x) => x.id === dateId);
      const a = d?.answers.find((x) => x.candidateId === c.id);
      if (!d || !a || d.eventCancelled) continue;
      a.answer = answer;
      if (answer !== true && d.assignedCandidateId === c.id) {
        demoSetAssigned(r, d, null);
        dropped++;
      } else if (answer === true && !d.assignedCandidateId && d.answers.length === 1) {
        demoSetAssigned(r, d, c.id);
        got++;
        if (!d.inviteNow && !demoHasGuests(state.events.find((x) => x.id === d.eventId))) ready++;
      }
    }
    c.reply = reply?.trim() || null;
    c.answeredAt = now();
    const mine = r.dates.filter((d) => d.answers.some((a) => a.candidateId === c.id));
    const ok = mine.filter((d) => d.answers.find((a) => a.candidateId === c.id)?.answer === true).length;
    notify(r.organizerId, {
      type: 'response_received',
      title: `${c.name.split(' ')[0]} har svart på ${r.title}`,
      body: (ok === 0 ? 'Kan ingen av datoene.' : ok === mine.length ? 'Kan alle datoene.' : `Kan ${ok} av ${mine.length} datoer.`) +
        (got ? ` ${got} ${got === 1 ? 'dato er bekreftet.' : 'datoer er bekreftet.'}` : '') +
        (ready ? ' Du kan invitere deltagere nå.' : '') +
        (dropped ? ` Kan likevel ikke ${dropped} ${dropped === 1 ? 'dato' : 'datoer'} hen hadde.` : ''),
      url: `/rolle/${r.id}`,
    });
  },

  async assignRole(dateId, candidateId) {
    await wait(150);
    const r = roleRequests.find((x) => x.organizerId === meId() && x.status === 'open' && x.dates.some((d) => d.id === dateId));
    const d = r?.dates.find((x) => x.id === dateId);
    if (!r || !d) throw new Error('not_found');
    if (candidateId && !d.answers.some((a) => a.candidateId === candidateId && a.answer === true)) throw new Error('candidate_cannot');
    if (d.assignedCandidateId === candidateId) return;
    demoSetAssigned(r, d, candidateId);
  },

  async addRoleCandidates(requestId, candidates, dateIds) {
    await wait(200);
    const r = roleRequests.find((x) => x.id === requestId && x.organizerId === meId() && x.status === 'open');
    if (!r) throw new Error('not_found');
    const ids = dateIds.filter((id) => r.dates.some((d) => d.id === id));
    if (!ids.length) throw new Error('bad_dates');
    return { id: r.id, candidates: demoCandidates(r, candidates, ids) };
  },

  async cancelRoleRequest(id) {
    await wait(120);
    const r = roleRequests.find((x) => x.id === id && x.organizerId === meId() && x.status === 'open');
    if (!r) throw new Error('not_found');
    r.status = 'cancelled';
    // Events held back for it (nobody invited, never shown) go with it.
    for (const d of r.dates) {
      const e = d.eventId ? state.events.find((x) => x.id === d.eventId) : undefined;
      if (e && !d.inviteNow && !d.assignedCandidateId && !demoHasGuests(e)) e.status = 'cancelled';
    }
  },

  async setActivityTheme(eventId, theme) {
    await wait(150);
    const e = findEvent(eventId);
    if (!(e.organizer.id === meId() || e.members.some((m) => m.userId === meId() && m.isCohost) || demoIsRoleHolder(e))) throw new Error('not_allowed');
    e.activityTheme = theme?.trim() || null;
  },

  async setRoleCover(eventId, uri) {
    await wait(150);
    const e = findEvent(eventId);
    if (!demoRoleCanEdit(e)) throw new Error('not_allowed');
    e.coverImageUrl = uri;
    demoRoleNews(e);
  },

  async setActivityDetails(eventId, type, details, bring) {
    await wait(150);
    const e = findEvent(eventId);
    if (e.organizer.id !== meId()) throw new Error('not_allowed');
    if (e.activityType && e.activityType !== type) throw new Error('type_locked');
    e.activityType = type;
    e.activityDetails = details;
    const k = kitOf(eventId);
    if (bring?.length && !k.bring.length) {
      for (const label of bring.map((b) => b.trim()).filter(Boolean)) k.bring.push({ id: uid('bring'), label, claimedBy: null, addedBy: null });
    }
  },

  async saveEventDetails(eventId, patch) {
    await wait(150);
    const e = findEvent(eventId);
    const organizer = e.organizer.id === meId();
    if (!organizer && (!demoRoleCanEdit(e) || patch.blocks || patch.fields)) throw new Error('not_allowed');
    if (e.activityType === 'aufguss' && patch.blocks) throw new Error('type_locked');
    const next = { ...(e.activityDetails ?? {}), ...patch };
    e.activityDetails = e.activityType || next.blocks ? next : { ...next, blocks: ['bring', 'split'] };
    e.activityType ??= 'own_plan';
    if (!organizer) demoRoleNews(e);
  },

  async changeActivity(eventId, type, details, category, bring) {
    await wait(150);
    const e = findEvent(eventId);
    if (e.organizer.id !== meId()) throw new Error('not_allowed');
    if (!canChangeActivity(e.activityType, e.activityDetails) || !canChangeActivity(type)) throw new Error('type_locked');
    if ((e.activityType ?? null) === type) return;
    e.activityType = type;
    e.activityDetails = type ? (details ?? {}) : null;
    e.category = category;
    const k = kitOf(eventId);
    if (bring?.length && !k.bring.length) {
      for (const label of bring.map((b) => b.trim()).filter(Boolean)) k.bring.push({ id: uid('bring'), label, claimedBy: null, addedBy: null });
    }
  },

  async getEventKit(ref) {
    await wait(100);
    const { e, me, org } = kitResolve(ref);
    if (!ref.token && !me && !org) return null;
    const k = kitOf(e.id);
    return {
      me: me?.id ?? null,
      organizer: org,
      details: e.activityDetails ?? null,
      myDiet: me ? (k.diets.get(me.id) ?? null) : null,
      myDietNone: !!me && k.noDiet.has(me.id),
      household: me ? (k.party.get(me.id)?.household ?? me.id) : null,
      waiting: tasks.waiting(e, me?.id),
      tasks: org ? tasks.status(e) : null,
      diets: org ? [...k.diets].map(([memberId, diet]) => ({ memberId, name: kitFirst(e, memberId), diet })).sort((a, b) => a.name.localeCompare(b.name)) : null,
      bring: k.bring.map((b) => {
        const myCount = !me ? 0 : b.open || (b.amount ?? 1) > 1 ? (b.claims?.get(me.id) ?? 0) : b.claimedBy === me.id ? 1 : 0;
        const who = tasks.who(e, b);
        const ourHouse = me ? (k.party.get(me.id)?.household ?? me.id) : null;
        const ourShare = who.find((w) => w.household === ourHouse);
        return {
          id: b.id,
          label: b.label,
          note: b.note ?? null,
          claimedBy: b.claimedBy ? kitFirst(e, b.claimedBy) : null,
          mine: myCount > 0,
          addedByMe: !!me && b.addedBy === me.id,
          category: b.category ?? null,
          amount: b.amount ?? 1,
          unit: b.unit ?? null,
          taken: bringTaken(b),
          myCount,
          parts: [...(b.claims ?? new Map())].map(([m, count]) => ({ name: kitFirst(e, m), count, mine: m === me?.id })),
          asked: tasks.asked(e, b, org),
          askMe: me ? tasks.askMe(e, b, me) : null,
          open: !!b.open,
          dish: b.dish ?? null,
          who,
          ours: !!ourShare,
          ourCount: ourShare?.count ?? 0,
          given: !!ourShare && bringShares(b).some(([m]) => b.given?.has(m) && (k.party.get(m)?.household ?? m) === ourHouse),
        };
      }),
      people: org
        ? e.members
            .filter((m) => m.status !== 'declined' && m.userId !== meId())
            .map((m) => ({
              memberId: m.id,
              name: kitFirst(e, m.id),
              attending: m.status === 'attending',
              things: k.bring.filter((b) => b.claimedBy === m.id || b.claims?.has(m.id)).length,
            }))
            .sort((a, b) => Number(b.attending) - Number(a.attending) || a.name.localeCompare(b.name))
        : null,
      rides: k.rides.map((r) => ({
        id: r.id,
        driver: kitFirst(e, r.driverId),
        mine: !!me && r.driverId === me.id,
        seats: r.seats,
        from: r.from,
        passengers: r.passengers.map((p) => kitFirst(e, p)),
        joined: !!me && r.passengers.includes(me.id),
      })),
      poker: me || org ? [...k.poker].map(([memberId, p]) => ({ memberId, name: kitFirst(e, memberId), buyIns: p.buyIns, cashOutOre: p.cashOutOre })).sort((a, b) => a.name.localeCompare(b.name)) : [],
      party: me || org ? partyOf(e, k, org) : null,
      plusOne: hasPart(e, 'plus_one')
        ? { open: plusOneOpen(e), links: demoLinks(e, k, me) }
        : null,
    };
  },

  async kitSetParty(ref, input) {
    await wait(120);
    const { e, me, org } = kitResolve(ref);
    if (!me && !org) throw new Error('not_member');
    const targetId = input.memberId ?? me?.id;
    if (!targetId || (targetId !== me?.id && !org)) throw new Error('not_allowed');
    if (input.adults < 1 || input.adults > 30 || input.children < 0 || input.children > 30) throw new Error('bad_count');
    const k = kitOf(e.id);
    const live = e.members.filter((x) => x.status !== 'declined');
    const heads = countsHeads(e);
    const before = k.party.get(targetId);
    const old = before?.household ?? null;
    if (heads && e.members.find((x) => x.id === targetId)?.status !== 'attending') throw new Error('rsvp_first');
    // Anybody else on the plan answers for themselves: only the organizer puts them together.
    const withIds = (heads && !org ? live.filter((x) => !!old && k.party.get(x.id)?.household === old).map((x) => x.id) : input.withMemberIds).filter((id) => id !== targetId && live.some((x) => x.id === id));
    if (heads && !org) {
      const had = 1 + withIds.length + (before?.extraAdults ?? 0) + (before?.children ?? 0);
      const next = Math.max(input.adults, 1 + withIds.length) + input.children;
      if (next > had) {
        if (next > (hasPart(e, 'plus_one') ? 2 : 1) || input.children > (before?.children ?? 0)) throw new Error('only_one_along');
        if (hasPart(e, 'signup') && signupClosed(e)) throw new Error('Påmeldingen er stengt.');
        if (e.maxParticipants && (demoPlacesTaken(e) ?? 0) + next - had > e.maxParticipants) throw new Error('Det er ikke plass til flere.');
      }
    }
    if (old) for (const [id, p] of k.party) if (p.household === old && id !== targetId && !withIds.includes(id)) k.party.delete(id);
    const household = withIds.length ? (old ?? uid('h')) : null;
    const extraAdults = Math.max(0, input.adults - 1 - withIds.length);
    const names = (input.names ?? before?.names ?? []).map((n) => n.trim().slice(0, 60)).filter(Boolean).slice(0, extraAdults + input.children);
    for (const id of [targetId, ...withIds]) k.party.set(id, { household, extraAdults, children: input.children, names, set: true });
    if (heads) demoPromote(e);
  },

  async kitInviteCompany(ref, who) {
    await wait(200);
    const { e, me, org } = kitResolve(ref);
    if (!me && !org) throw new Error('not_member');
    const { party, brought } = kitOf(e.id);
    if ('invited' in who) {
      const m = e.members.find((x) => x.id === who.invited && !x.userId);
      if (!m || !(org || brought.get(m.id) === me?.id)) throw new Error('not_found');
      return addGuestToEvent(e, m.person.id, m.person.name).token;
    }
    const host = e.members.find((x) => x.id === (who.memberId ?? me?.id));
    if (!host || !(org || host === me)) throw new Error('not_allowed');
    const p = party.get(host.id);
    if (host.status !== 'attending' || !p || !(p.extraAdults + p.children)) throw new Error('nobody_along');
    const name = who.name.trim().slice(0, 60);
    if (!name) throw new Error('name_required');
    const names = p.names ?? [];
    const at = names.indexOf(name);
    const next: DemoParty = {
      household: p.household ?? uid('h'),
      extraAdults: Math.max(0, p.extraAdults - 1),
      children: p.extraAdults ? p.children : p.children - 1,
      names: (at < 0 ? names : names.filter((_, i) => i !== at)).slice(0, p.extraAdults + p.children - 1),
      set: true,
    };
    const { guestId, token } = addGuestToEvent(e, uid('guest'), name);
    const added = e.members.find((m) => m.person.id === guestId)!;
    Object.assign(added, { status: 'attending', respondedAt: now(), invitedBy: me?.userId ?? e.organizer.id, broughtBy: host.id });
    const together = p.household ? [...party].filter(([, x]) => x.household === p.household).map(([id]) => id) : [host.id];
    for (const id of [...together, added.id]) party.set(id, { ...next });
    brought.set(added.id, host.id);
    demoRecount(e);
    return token;
  },

  async kitBringSetOpen(itemId, open) {
    await wait(100);
    for (const [eventId, k] of kits) {
      const item = k.bring.find((b) => b.id === itemId);
      if (!item) continue;
      const e = findEvent(eventId);
      if (!(e.organizer.id === meId() || e.members.some((m) => m.userId === meId() && m.isCohost))) throw new Error('not_allowed');
      if (!!item.open === open) return;
      if (open) {
        const claims = new Map<string, number>([...(item.claims ?? new Map()).keys()].map((m) => [m, 1]));
        if (item.claimedBy) claims.set(item.claimedBy, 1);
        Object.assign(item, { open: true, claimedBy: null, amount: 1, unit: null, claims });
      } else {
        if ((item.claims?.size ?? 0) > 1) throw new Error('several');
        Object.assign(item, { open: false, claimedBy: [...(item.claims ?? new Map()).keys()][0] ?? null, claims: new Map() });
      }
      return;
    }
    throw new Error('not_found');
  },

  async kitBringSetAmount(itemId, amount, unit) {
    await wait(100);
    for (const [eventId, k] of kits) {
      const item = k.bring.find((b) => b.id === itemId);
      if (!item) continue;
      const e = findEvent(eventId);
      if (!(e.organizer.id === meId() || e.members.some((m) => m.userId === meId() && m.isCohost))) throw new Error('not_allowed');
      if (item.open || !Number.isInteger(amount) || amount < 1 || amount > 50) throw new Error('bad_amount');
      if (amount < bringTaken(item)) throw new Error('below_taken');
      const nextUnit = unit === undefined || unit === null ? (item.unit ?? null) : unit.trim().slice(0, 20) || null;
      const was = item.amount ?? 1;
      if (was <= 1 && amount > 1) {
        const claims = new Map<string, number>();
        if (item.claimedBy) claims.set(item.claimedBy, 1);
        Object.assign(item, { amount, unit: nextUnit, claimedBy: null, claims });
      } else if (was > 1 && amount <= 1) {
        Object.assign(item, { amount: 1, unit: nextUnit, claimedBy: [...(item.claims ?? new Map()).keys()][0] ?? null, claims: new Map() });
      } else Object.assign(item, { amount, unit: nextUnit });
      if (bringFull(item)) for (const [m, a] of [...(item.asks ?? new Map())]) if (!a.declined) item.asks!.delete(m);
      return;
    }
    throw new Error('not_found');
  },

  async kitSetDiet(ref, diet) {
    await wait(100);
    const { e, me } = kitResolve(ref);
    if (!me) throw new Error('not_member');
    const k = kitOf(e.id);
    k.diets.delete(me.id);
    k.noDiet.delete(me.id);
    const text = diet?.trim();
    if (text && /^(ingen|ingenting|nei|nope|-|ingen allergier|har ingen)[.! ]*$/i.test(text)) k.noDiet.add(me.id);
    else if (text) k.diets.set(me.id, text.slice(0, 200));
  },

  async kitBring(ref, action, input) {
    await wait(100);
    const { e, me, org } = kitResolve(ref);
    if (!me && !org) throw new Error('not_member');
    const k = kitOf(e.id);
    if (action === 'add') {
      const label = input.label?.trim();
      if (!label) throw new Error('bad_label');
      k.bring.push({ id: uid('bring'), label: label.slice(0, 80), claimedBy: org ? null : (me?.id ?? null), addedBy: me?.id ?? null });
      if (org) k.tasks.changedAt = now();
      return;
    }
    const item = k.bring.find((b) => b.id === input.itemId);
    if (!item) throw new Error('not_found');
    if (action === 'claim') {
      if (!me) throw new Error('not_member');
      if (me.status === 'declined') throw new Error('not_coming');
      bringSetShare(item, me.id, item.open || (item.amount ?? 1) <= 1 ? 1 : (item.claims?.get(me.id) ?? 0) + 1);
    } else if (action === 'unclaim') {
      tasks.giveBack(e, item, me, org);
    } else {
      if (!(org || (item.addedBy && item.addedBy === me?.id))) throw new Error('not_allowed');
      k.bring = k.bring.filter((b) => b.id !== item.id);
    }
  },

  async kitBringTake(ref, itemId, count) {
    await wait(100);
    const { e, me, org } = kitResolve(ref);
    if (!me) throw new Error('not_member');
    const item = kitOf(e.id).bring.find((b) => b.id === itemId);
    if (!item) throw new Error('not_found');
    if (count < 0 || count > (item.amount ?? 1)) throw new Error('bad_count');
    if (!count) return tasks.giveBack(e, item, me, org);
    if (me.status === 'declined') throw new Error('not_coming');
    const had = item.claims?.get(me.id) ?? 0;
    bringSetShare(item, me.id, count);
    tasks.takesLess(e, item, me, had, count);
  },

  async kitBringAddItems(ref, items) {
    await wait(120);
    const { e, me, org } = kitResolve(ref);
    if (!me && !org) throw new Error('not_member');
    const k = kitOf(e.id);
    let added = 0;
    for (const x of items) {
      const label = x.label.trim().slice(0, 80);
      if (!label || k.bring.some((b) => b.label.toLowerCase() === label.toLowerCase())) continue;
      if (k.bring.length >= 60) throw new Error('too_many');
      const open = !!x.open;
      const amount = open ? 1 : Math.min(50, Math.max(1, x.amount ?? 1));
      const mine = !org && me ? me.id : null;
      k.bring.push({
        id: uid('bring'),
        label,
        note: x.note?.trim().slice(0, 200) || null,
        category: x.category ?? null,
        amount,
        unit: open ? null : x.unit?.trim().slice(0, 20) || null,
        addedBy: me?.id ?? null,
        claimedBy: amount === 1 && !open ? mine : null,
        claims: (amount > 1 || open) && mine ? new Map([[mine, open ? 1 : amount]]) : new Map(),
        open,
        dish: x.dish?.trim().slice(0, 40) || null,
      });
      added++;
    }
    if (org && added) k.tasks.changedAt = now();
    return added;
  },

  async kitBringAsk(itemId, memberIds, note) {
    await wait(120);
    for (const [eventId, k] of kits) {
      const item = k.bring.find((b) => b.id === itemId);
      if (!item) continue;
      const e = findEvent(eventId);
      if (!(e.organizer.id === meId() || e.members.some((m) => m.userId === meId() && m.isCohost))) throw new Error('not_allowed');
      if (bringFull(item)) throw new Error('taken');
      const by = state.signedIn ? (e.members.find((m) => m.userId === meId())?.person.name.split(' ')[0] ?? e.organizer.name.split(' ')[0]) : null;
      const asked = e.members.filter((m) => memberIds.includes(m.id) && m.status !== 'declined' && m.status !== 'waitlisted' && m.userId !== meId());
      if (!asked.length) throw new Error('no_one');
      item.asks ??= new Map();
      for (const m of asked) {
        item.asks.set(m.id, { note: note?.trim() || null, by, declined: false, at: Date.now() });
        if (m.userId) notify(m.userId, { type: 'event_updated', kind: 'bring_ask', title: `Kan du ta ${item.label.toLowerCase()}?`, body: `${by ?? 'Arrangøren'} spør · ${e.title}. Svar ja eller nei.`, url: `/event/${e.id}?fane=oppgaver` });
      }
      return;
    }
    throw new Error('not_found');
  },

  async kitBringCancelAsk(itemId, memberId) {
    await wait(80);
    for (const k of kits.values()) {
      const asks = k.bring.find((b) => b.id === itemId)?.asks;
      const home = (id: string) => k.party.get(id)?.household ?? id;
      for (const m of [...(asks?.keys() ?? [])]) if (home(m) === home(memberId)) asks!.delete(m);
    }
  },

  async kitBringAnswer(ref, itemId, accept) {
    await wait(120);
    const { e, me } = kitResolve(ref);
    if (!me) throw new Error('not_member');
    const item = kitOf(e.id).bring.find((b) => b.id === itemId);
    if (!item) throw new Error('not_found');
    tasks.answer(e, item, me, accept);
  },

  async kitRide(ref, action, input) {
    await wait(100);
    const { e, me } = kitResolve(ref);
    if (!me) throw new Error('not_member');
    const k = kitOf(e.id);
    const leave = () => k.rides.forEach((r) => (r.passengers = r.passengers.filter((p) => p !== me.id)));
    if (action === 'offer') {
      if (!input.seats || input.seats < 1 || input.seats > 8) throw new Error('bad_seats');
      leave();
      const mine = k.rides.find((r) => r.driverId === me.id);
      if (mine && mine.passengers.length > input.seats) throw new Error('seats_taken');
      if (mine) Object.assign(mine, { seats: input.seats, from: input.from?.trim() || null });
      else k.rides.push({ id: uid('ride'), driverId: me.id, seats: input.seats, from: input.from?.trim() || null, passengers: [] });
    } else if (action === 'cancel') {
      k.rides = k.rides.filter((r) => r.driverId !== me.id);
    } else if (action === 'join') {
      const r = k.rides.find((x) => x.id === input.rideId);
      if (!r) throw new Error('not_found');
      if (r.driverId === me.id || k.rides.some((x) => x.driverId === me.id)) throw new Error('is_driver');
      if (r.passengers.filter((p) => p !== me.id).length >= r.seats) throw new Error('full');
      leave();
      r.passengers.push(me.id);
    } else {
      leave();
    }
  },

  async kitPokerSet(eventId, memberId, buyIns, cashOutOre) {
    await wait(100);
    const e = findEvent(eventId);
    if (e.organizer.id !== meId()) throw new Error('not_allowed');
    if (!e.members.some((m) => m.id === memberId)) throw new Error('not_found');
    const k = kitOf(eventId);
    if (buyIns === null) k.poker.delete(memberId);
    else k.poker.set(memberId, { buyIns, cashOutOre: cashOutOre ?? null });
  },

  async setRoleTheme(token, dateId, theme) {
    await wait(150);
    const r = roleRequests.find((x) => x.status === 'open' && x.candidates.some((c) => c.token === token));
    const c = r?.candidates.find((x) => x.token === token);
    const d = r?.dates.find((x) => x.id === dateId && x.assignedCandidateId === c?.id);
    const e = d?.eventId ? state.events.find((x) => x.id === d.eventId) : undefined;
    if (!e) throw new Error('not_found');
    e.activityTheme = theme?.trim() || null;
    notify(r!.organizerId, { type: 'event_updated', title: `${e.title} ${d!.date.slice(8, 10)}.${d!.date.slice(5, 7)} har fått tema`, body: e.activityTheme ?? '', url: `/event/${e.id}` });
  },

  async listMyRoleRequests() {
    await wait(120);
    const t = new Date().toISOString().slice(0, 10);
    return roleRequests
      .filter((r) => r.status === 'open')
      .flatMap((r) => {
        demoSyncCancelled(r);
        const c = r.candidates.find((x) => x.userId === meId());
        if (!c) return [];
        const organizer = directory().get(r.organizerId) ?? state.me;
        return [{
          token: c.token,
          title: r.title,
          roleLabel: r.roleLabel,
          organizerName: organizer.name.split(' ')[0],
          open: r.dates.filter((d) => !d.eventCancelled && d.date >= t && d.answers.some((a) => a.candidateId === c.id && a.answer === null)).length,
          mine: r.dates.filter((d) => d.assignedCandidateId === c.id && d.date >= t).length,
        }];
      });
  },

  async getInvite(token) {
    await wait(260);
    const resolved = resolveToken(token);
    if (!resolved) return null;
    const { event: e, guestId } = resolved;
    const me = viewerMember(e, guestId);
    return clone({
      token,
      personal: !!guestId,
      claimable: !!guestId && e.members.some((m) => m.person.id === guestId && !m.userId),
      groupId: e.groupId ?? null,
      event: {
        id: e.id,
        title: e.title,
        category: e.category,
        coverImageUrl: e.coverImageUrl,
        status: e.status,
        dateMode: e.dateMode,
        periodLabel: e.periodLabel,
        timeHint: e.timeHint,
        startTime: e.startTime,
        durationMinutes: e.durationMinutes ?? null,
        selectedDate: e.selectedDate,
        location: e.location,
        description: e.description,
        options: e.options,
        answerDeadline: e.answerDeadline ?? null,
        signupUntil: hasPart(e, 'signup') ? (e.signupUntil ?? null) : null,
        minParticipants: e.minParticipants ?? null,
        minReached: !!e.minReached,
        endDate: e.endDate ?? null,
        appRequired: !!e.appRequired,
      },
      organizer: { ...freshPerson(e.organizer), name: freshPerson(e.organizer).name.split(' ')[0] },
      invitedCount: e.members.length,
      respondents: e.members
        .filter((m) => m.role === 'organizer' || ['responded', 'attending'].includes(m.status))
        .map((m) => ({ ...freshPerson(m.person), name: freshPerson(m.person).name.split(' ')[0] })),
      attendees: e.members
        .filter((m) => m.status === 'attending')
        .sort((a, b) => Number(b.role === 'organizer') - Number(a.role === 'organizer'))
        .map((m) => ({ ...freshPerson(m.person), organizer: m.role === 'organizer' })),
      pricing: { price: e.price ?? null, maxParticipants: e.maxParticipants ?? null, placesTaken: e.placesTaken ?? null, payingPlaces: e.payingPlaces ?? null, nonPayingPlaces: e.nonPayingPlaces ?? null },
      activity: e.activityType
        ? { activityType: e.activityType, rolePlaces: e.rolePlaces ?? 0, venueCapacity: e.venueCapacity ?? null, theme: e.activityTheme ?? null, role: demoActivityRole(e, false) }
        : null,
      myResponse: me ? { memberId: me.id, name: me.person.name, status: me.status, unavailableOptionIds: me.unavailableOptionIds, maybeOptionIds: me.maybeOptionIds ?? [] } : null,
    });
  },

  async submitAvailability(token, input) {
    await wait(550);
    const resolved = resolveToken(token);
    if (!resolved) throw new Error('Invitasjonen finnes ikke lenger');
    const { event: e, guestId } = resolved;
    if (e.status !== 'polling' && e.status !== 'draft') throw new Error('Datoen er allerede bestemt');
    if (state.signedIn && guestId) mergeGuest(guestId);
    let m = viewerMember(e, state.signedIn ? null : guestId);
    demoNeedsAccount(e, guestId, m);
    if (!m) {
      const name = input.name.trim();
      if (!state.signedIn && !name) throw new Error('Skriv navnet ditt først');
      const me = state.me;
      m = {
        id: uid('m'),
        person: state.signedIn ? { id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username } : { id: uid('guest'), name, avatarUrl: null, isGuest: true },
        userId: state.signedIn ? me.id : null,
        role: 'guest',
        status: 'invited',
        unavailableOptionIds: [],
      };
      e.members.push(m);
    }
    if (!state.signedIn) {
      if (input.name.trim()) m.person.name = input.name.trim();
      state.guestName = m.person.name;
      if (!deviceGuestIds.includes(m.person.id)) deviceGuestIds.push(m.person.id);
    }
    m.unavailableOptionIds = input.unavailableOptionIds.filter((id) => e.options.some((o) => o.id === id));
    m.maybeOptionIds = (input.maybeOptionIds ?? []).filter((id) => e.options.some((o) => o.id === id) && !m!.unavailableOptionIds.includes(id));
    m.status = 'responded';
    m.respondedAt = now();
    notify(e.organizer.id, { type: 'response_received', title: `${m.person.name.split(' ')[0]} har svart på ${e.title}`, url: `/event/${e.id}`, actor: m.person });
  },

  async joinPlan(token, name) {
    await wait(300);
    const resolved = resolveToken(token);
    if (!resolved) throw new Error(friendlyError('invite_not_found'));
    if (resolved.event.status === 'cancelled') throw new Error(friendlyError('event_cancelled'));
    if (resolved.event.status === 'completed') throw new Error(friendlyError('event_closed'));
    seatByLink(token, name);
    const m = viewerMember(resolved.event, state.signedIn ? null : resolved.guestId);
    if (m?.status === 'invited') m.status = 'opened';
  },

  async recordInviteChannel() {},

  async recordPlanSteps() {},

  async submitRsvp(token, attending, name) {
    await wait(400);
    const resolved = resolveToken(token);
    if (!resolved) throw new Error('Invitasjonen finnes ikke lenger');
    const { event: e, guestId } = resolved;
    if (state.signedIn && guestId) mergeGuest(guestId);
    let m = viewerMember(e, state.signedIn ? null : guestId);
    const isNew = !m;
    if (attending) demoNeedsAccount(e, guestId, m);
    if (!m) {
      const me = state.me;
      m = {
        id: uid('m'),
        person: state.signedIn ? { id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username } : { id: uid('guest'), name: (name ?? (attending ? 'Gjest' : 'Noen')).trim() || (attending ? 'Gjest' : 'Noen'), avatarUrl: null, isGuest: true },
        userId: state.signedIn ? me.id : null,
        role: 'guest',
        status: 'invited',
        unavailableOptionIds: [],
      };
    }
    // Stops here, with nothing saved, when it is full and they can't be told about a place.
    const answer = attending ? demoYes(e, m) : 'declined';
    if (isNew) e.members.push(m);
    if (!state.signedIn) {
      if (name?.trim()) m.person.name = name.trim();
      state.guestName = m.person.name;
      if (!deviceGuestIds.includes(m.person.id)) deviceGuestIds.push(m.person.id);
    }
    const after = cinema.answering(e, m, attending);
    const afterFestival = festival.answering(e, m, attending);
    const wasComing = m.status === 'attending';
    m.status = answer;
    m.waitlistedAt = answer === 'waitlisted' ? (m.waitlistedAt ?? now()) : null;
    m.respondedAt = now();
    if (!attending) tasks.release(e, m);
    demoCompanyLeft(e, m);
    if (wasComing && !attending) demoPromote(e);
    demoRecount(e);
    demoCheckMinimum(e);
    after();
    afterFestival();
  },

  // --- People & friends ------------------------------------------------------

  async listRecentPeople() {
    await wait(120);
    const seen = new Map<string, { person: Person; at: string }>();
    const bump = (p: Person, at: string) => {
      if (p.id === meId() || p.isGuest) return;
      const prev = seen.get(p.id);
      if (!prev || prev.at < at) seen.set(p.id, { person: freshPerson(p), at });
    };
    for (const e of state.events) if (isMemberOf(e)) for (const m of e.members) if (m.userId) bump(m.person, e.createdAt);
    for (const g of state.groups) if (userMemberIds(g).includes(meId())) for (const m of g.members) if (!m.isGuest) bump(m, g.lastActivityAt);
    return clone([...seen.values()].sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.person));
  },

  async listFriends() {
    await wait(140);
    const dir = directory();
    const now = Date.now();
    return clone(
      friendIds(meId())
        .map((id) => dir.get(id))
        .filter((p): p is DirectoryEntry => !!p)
        // A plausible «venner siden»: a stable date per friend, 2 to 18 months back.
        .map(({ id, name, avatarUrl, username }, i) => ({ id, name, avatarUrl, username, since: new Date(now - (60 + ((i * 97) % 480)) * 86_400_000).toISOString() }))
        .sort((a, b) => a.name.localeCompare(b.name, 'nb')),
    );
  },

  async listInterest() {
    await wait(120);
    const friends: CatalogInterest['friends'] = {};
    for (const id of friendIds(meId())) for (const [item, status] of Object.entries(interests.get(id) ?? {})) (friends[item] ??= []).push({ person: personById(id), status });
    for (const list of Object.values(friends)) list.sort((a, b) => a.status.localeCompare(b.status) || a.person.name.localeCompare(b.person.name, 'nb'));
    return clone({ mine: interests.get(meId()) ?? {}, friends });
  },

  async setInterest(item, status) {
    await wait(120);
    const { [item]: _was, ...rest } = interests.get(meId()) ?? {};
    interests.set(meId(), status ? { ...rest, [item]: status } : rest);
  },

  async listDone() {
    await wait(120);
    return clone(doneMarks.get(meId()) ?? {});
  },

  async setDone(item, done) {
    await wait(120);
    const { [item]: _was, ...rest } = doneMarks.get(meId()) ?? {};
    doneMarks.set(meId(), done === null ? rest : { ...rest, [item]: { done, at: new Date().toISOString() } });
  },

  async listFriendRequests() {
    await wait(140);
    const dir = directory();
    return clone(
      state.friendships
        .filter((f) => f.addresseeId === meId() && f.status === 'pending')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((f) => {
          const p = dir.get(f.requesterId)!;
          return {
            id: f.id,
            person: { id: p.id, name: p.name, avatarUrl: p.avatarUrl, username: p.username },
            context: contextLabel(p.id),
            mutualFriends: mutualFriends(meId(), p.id).length,
            createdAt: f.createdAt,
          };
        }),
    );
  },

  async searchPeople(query) {
    await wait(200);
    const q = query.trim();
    const norm = normalizeUsername(q);
    if (norm.length < 2) return [];
    const usernameOnly = q.startsWith('@');
    const results = [...directory().values()]
      .filter((p) => p.id !== meId())
      .filter((p) => normalizeUsername(p.username).startsWith(norm) || (!usernameOnly && p.name.toLowerCase().includes(q.toLowerCase())))
      .filter((p) => canView(p.id))
      .map(toResult)
      .sort(
        (a, b) =>
          Number(normalizeUsername(b.username) === norm) - Number(normalizeUsername(a.username) === norm) ||
          Number(b.friendship === 'friends') - Number(a.friendship === 'friends') ||
          b.mutualFriends - a.mutualFriends ||
          a.name.localeCompare(b.name, 'nb'),
      );
    return clone(results.slice(0, 20));
  },

  async matchContacts(phones) {
    await wait(300);
    // Demo: a few people «are» in your contacts.
    if (!phones.length) return [];
    const dir = directory();
    // One number is somebody typing it: whoever has it, or nobody.
    if (phones.length === 1) return clone([...dir.values()].filter((p) => p.id !== meId() && demoPhoneOf(p.id) === phones[0]).map(toResult));
    return clone(['u-thea', ...STRANGERS.slice(0, 2).map((p) => p.id)].map((id) => dir.get(id)).filter((p): p is DirectoryEntry => !!p).map(toResult));
  },

  async getMyPhone() {
    await wait(100);
    return { ...demoPhone };
  },

  async setMyPhone(value) {
    await wait(200);
    demoPhone = { ...value };
  },

  async peopleYouMayKnow() {
    await wait(200);
    const me = meId();
    const scores = new Map<string, number>();
    const add = (id: string, s: number) => id !== me && scores.set(id, (scores.get(id) ?? 0) + s);
    for (const e of state.events) if (isMemberOf(e)) for (const m of e.members) if (m.userId) add(m.userId, 3);
    for (const g of state.groups) if (userMemberIds(g).includes(me)) for (const id of userMemberIds(g)) add(id, 2);
    for (const f of friendIds(me)) for (const fof of friendIds(f)) add(fof, 1);
    const dir = directory();
    return clone(
      [...scores.entries()]
        .filter(([id]) => !findFriendship(me, id) && canView(id) && dir.has(id))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([id]) => {
          const r = toResult(dir.get(id)!);
          return { ...r, context: r.context ?? `${r.mutualFriends} felles venner` };
        }),
    );
  },

  async getPublicProfile(by) {
    await wait(180);
    const dir = directory();
    const p =
      'userId' in by ? dir.get(by.userId) : [...dir.values()].find((x) => normalizeUsername(x.username) === normalizeUsername(by.username));
    if (!p || !canView(p.id)) return null;
    const self = state.signedIn && p.id === meId();
    const incoming = state.friendships.find((f) => f.requesterId === p.id && f.addresseeId === meId() && f.status === 'pending');
    const mutual = state.signedIn && !self ? mutualFriends(meId(), p.id) : [];
    return clone({
      person: { id: p.id, name: p.name, avatarUrl: p.avatarUrl, username: p.username },
      bio: (p as Partial<Profile>).bio ?? null,
      friendship: friendshipState(p.id),
      requestId: incoming?.id ?? null,
      context: state.signedIn && !self ? contextLabel(p.id) : null,
      friendCount: self ? friendIds(meId()).length : null,
      groupCount: self ? state.groups.filter((g) => userMemberIds(g).includes(meId())).length : null,
      mutualFriends: mutual
        .map((id) => dir.get(id))
        .filter((x): x is DirectoryEntry => !!x)
        .slice(0, 8)
        .map(({ id, name, avatarUrl, username }) => ({ id, name, avatarUrl, username })),
      mutualFriendCount: mutual.length,
      mutualGroups: state.signedIn && !self ? mutualGroups(meId(), p.id).map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, imageUrl: g.coverImageUrl })) : [],
    });
  },

  async sendFriendRequest(userId) {
    await wait(300);
    if (!state.signedIn) throw new Error('Du må logge inn først');
    if (userId === meId() || !canView(userId)) throw new Error('Fant ikke personen');
    const existing = findFriendship(meId(), userId);
    const meName = state.me.name.split(' ')[0];
    if (existing) {
      if (existing.status === 'accepted') return 'friends';
      if (existing.addresseeId === meId()) {
        existing.status = 'accepted';
        notify(userId, { type: 'friend_accepted', title: `${meName} og du er nå venner`, url: `/@${state.me.username}` });
        friendListeners.forEach((l) => l());
        return 'friends';
      }
      return 'outgoing';
    }
    const f: DemoFriendship = { id: uid('f'), requesterId: meId(), addresseeId: userId, status: 'pending', createdAt: now() };
    state.friendships.push(f);
    // Demo: people you already know say yes after a moment.
    if (sharesContext(meId(), userId) || mutualFriends(meId(), userId).length > 0) {
      setTimeout(() => {
        if (f.status !== 'pending') return;
        f.status = 'accepted';
        const other = directory().get(userId);
        notify(meId(), { type: 'friend_accepted', title: `${other?.name.split(' ')[0] ?? 'Noen'} godtok venneforespørselen din`, url: `/@${other?.username}`, actor: other });
        friendListeners.forEach((l) => l());
      }, 4000);
    }
    return 'outgoing';
  },

  async respondFriendRequest(requestId, accept) {
    await wait(250);
    const f = state.friendships.find((x) => x.id === requestId && x.addresseeId === meId() && x.status === 'pending');
    if (!f) throw new Error('Forespørselen finnes ikke lenger');
    f.status = accept ? 'accepted' : 'declined';
    if (accept) notify(f.requesterId, { type: 'friend_accepted', title: `${state.me.name.split(' ')[0]} godtok venneforespørselen din`, url: `/@${state.me.username}` });
    friendListeners.forEach((l) => l());
  },

  async removeFriend(userId) {
    await wait(250);
    state.friendships = state.friendships.filter((f) => f !== findFriendship(meId(), userId));
    friendListeners.forEach((l) => l());
  },

  subscribeToFriends(onChange) {
    friendListeners.add(onChange);
    return () => friendListeners.delete(onChange);
  },

  async blockUser(userId) {
    await wait(250);
    blockedIds.add(userId);
    state.friendships = state.friendships.filter((f) => f !== findFriendship(meId(), userId));
    friendListeners.forEach((l) => l());
  },

  async unblockUser(userId) {
    await wait(200);
    blockedIds.delete(userId);
  },

  async listBlocked() {
    await wait(150);
    const dir = directory();
    return [...blockedIds].map((id) => dir.get(id)).filter((p): p is DirectoryEntry => !!p).map((p) => ({ id: p.id, name: p.name, username: p.username, avatarUrl: p.avatarUrl }));
  },

  async report() {
    await wait(400);
  },

  async getFriendshipStates(userIds) {
    await wait(150);
    if (!state.signedIn) return [];
    const me = meId();
    return [...new Set(userIds)]
      .filter((id) => id === me || sharesContext(me, id) || friendshipState(id) !== 'none')
      .map((id) => {
        const f = findFriendship(me, id);
        return { userId: id, state: friendshipState(id), requestId: f?.status === 'pending' && f.addresseeId === me ? f.id : null };
      });
  },

  // --- Groups ------------------------------------------------------------------

  async listGroups() {
    await wait();
    refreshGroupRefs();
    return state.groups
      .filter((g) => userMemberIds(g).includes(meId()))
      .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
      .map(presentGroup);
  },

  async getGroup(id) {
    await wait(160);
    refreshGroupRefs();
    const g = findGroup(id);
    if (!userMemberIds(g).includes(meId())) throw new Error('Fant ikke gjengen');
    return presentGroup(g);
  },

  async createGroup(input) {
    await wait(450);
    const me = state.me;
    const g: Group = {
      id: uid('g'),
      name: input.name.trim(),
      emoji: input.emoji ?? null,
      description: input.description?.trim() || null,
      coverImageUrl: input.coverImageUrl,
      createdBy: me.id,
      myRole: 'owner',
      members: [{ id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username, memberId: uid('gm'), role: 'owner' }],
      defaults: {},
      pastEvents: [],
      createdAt: now(),
      lastActivityAt: now(),
    };
    state.groups.unshift(g);
    await this.addGroupMembers(g.id, { userIds: input.userIds, guestIds: input.guestIds, guestNames: input.guestNames });
    return presentGroup(g);
  },

  async updateGroup(id, patch) {
    await wait();
    const g = findGroup(id);
    if (!['owner', 'admin'].includes(g.members.find((m) => m.id === meId())?.role ?? '')) throw new Error('Bare admin kan endre gjengen');
    if (patch.name !== undefined) g.name = patch.name.trim();
    if (patch.emoji !== undefined) g.emoji = patch.emoji;
    if (patch.description !== undefined) g.description = patch.description;
    if (patch.coverImageUrl !== undefined) g.coverImageUrl = patch.coverImageUrl;
    if (patch.visibility !== undefined) g.visibility = patch.visibility;
  },

  async listVisibleGroups(userId) {
    await wait();
    const me = meId();
    if (userId === me || !isFriend(me, userId)) return [];
    return state.groups
      .filter((g) => g.visibility === 'friends' && userMemberIds(g).includes(userId) && !userMemberIds(g).includes(me))
      .map<VisibleGroup>((g) => ({
        id: g.id,
        name: g.name,
        emoji: g.emoji,
        imageUrl: g.coverImageUrl,
        description: g.description,
        memberCount: g.members.length,
        requested: joinRequests.some((r) => r.groupId === g.id && r.userId === me),
      }));
  },

  async askToJoinGroup(groupId, ask) {
    await wait(300);
    const me = meId();
    const old = joinRequests.find((r) => r.groupId === groupId && r.userId === me);
    if (old?.declined) return;
    joinRequests = joinRequests.filter((r) => r !== old);
    if (ask) joinRequests.push({ id: uid('jr'), groupId, userId: me, createdAt: new Date().toISOString() });
  },

  async listGroupJoinRequests(groupId) {
    await wait();
    const g = findGroup(groupId);
    if (!['owner', 'admin'].includes(g.members.find((m) => m.id === meId())?.role ?? '')) return [];
    return joinRequests
      .filter((r) => r.groupId === groupId && !r.declined)
      .map<GroupJoinRequest>((r) => ({ id: r.id, person: freshPerson(personById(r.userId)), createdAt: r.createdAt }));
  },

  async respondGroupJoinRequest(requestId, accept) {
    await wait(300);
    const r = joinRequests.find((x) => x.id === requestId && !x.declined);
    if (!r) throw new Error('Fant ikke forespørselen');
    if (!accept) {
      r.declined = true;
      return;
    }
    joinRequests = joinRequests.filter((x) => x.id !== requestId);
    const g = findGroup(r.groupId);
    if (!g.members.some((m) => m.id === r.userId)) g.members.push({ ...personById(r.userId), memberId: uid('gm'), role: 'member' });
  },

  async addGroupMembers(groupId, input) {
    await wait(300);
    const g = findGroup(groupId);
    if (!userMemberIds(g).includes(meId())) throw new Error('Du er ikke med i gjengen');
    const dir = directory();
    let added = 0;
    for (const id of input.userIds ?? []) {
      const p = dir.get(id);
      if (!p || g.members.some((m) => m.id === id) || !canAddPerson(id)) continue;
      g.members.push({ id: p.id, name: p.name, avatarUrl: p.avatarUrl, username: p.username, memberId: uid('gm'), role: 'member' });
      if (id !== meId()) notify(id, { type: 'group_added', title: `${state.me.name.split(' ')[0]} la deg til i ${g.name}`, url: `/group/${g.id}` });
      added++;
    }
    for (const id of input.guestIds ?? []) {
      const guestMember = knownGuest(id);
      if (!guestMember || g.members.some((m) => m.id === id)) continue;
      g.members.push({ ...guestMember, memberId: uid('gm'), role: 'member' });
      added++;
    }
    for (const name of input.guestNames ?? []) {
      if (!name.trim()) continue;
      g.members.push({ id: uid('guest'), name: name.trim().slice(0, 60), isGuest: true, memberId: uid('gm'), role: 'member' });
      added++;
    }
    g.lastActivityAt = now();
    return added;
  },

  async removeGroupMember(groupId, memberId) {
    await wait(250);
    const g = findGroup(groupId);
    const target = g.members.find((m) => m.memberId === memberId);
    if (!target) return;
    if (target.id === meId()) return this.leaveGroup(groupId);
    const myRole = g.members.find((m) => m.id === meId())?.role;
    if (!(myRole === 'owner' || myRole === 'admin') || target.role === 'owner') throw new Error('Bare admin kan fjerne medlemmer');
    g.members = g.members.filter((m) => m !== target);
  },

  async setGroupMemberRole(groupId, memberId, role) {
    await wait(200);
    const g = findGroup(groupId);
    const myRole = g.members.find((m) => m.id === meId())?.role;
    const target = g.members.find((m) => m.memberId === memberId);
    if (!target || target.isGuest || target.role === 'owner' || !(myRole === 'owner' || myRole === 'admin')) throw new Error('Kan ikke endre rollen');
    target.role = role;
  },

  async leaveGroup(groupId) {
    await wait(300);
    const g = findGroup(groupId);
    const mine = g.members.find((m) => m.id === meId());
    if (!mine) throw new Error('Du er ikke med i gjengen');
    g.members = g.members.filter((m) => m !== mine);
    const users = g.members.filter((m) => !m.isGuest);
    if (!users.length) {
      state.groups = state.groups.filter((x) => x !== g);
      return;
    }
    if (mine.role === 'owner' || g.createdBy === meId()) {
      const next = users.find((m) => m.role === 'admin') ?? users[0];
      next.role = 'owner';
      g.createdBy = next.id;
    }
  },

  async getGroupInviteToken(groupId) {
    await wait(120);
    const g = findGroup(groupId);
    if (!userMemberIds(g).includes(meId())) throw new Error('Du er ikke med i gjengen');
    return `${groupId}~${meId()}`;
  },

  async getGroupInvite(token) {
    await wait(200);
    const resolved = resolveGroupInvite(token);
    if (!resolved) return null;
    const { g, inviter } = resolved;
    const members = [...g.members].sort((a, b) => Number(b.id === inviter.id) - Number(a.id === inviter.id) || Number(!!a.isGuest) - Number(!!b.isGuest));
    return {
      token,
      group: { id: g.id, name: g.name, emoji: g.emoji, description: g.description, coverImageUrl: g.coverImageUrl },
      inviter: { id: inviter.id, name: inviter.name.split(' ')[0], avatarUrl: inviter.avatarUrl },
      memberCount: g.members.length,
      members: members.slice(0, 6).map((m) => ({ id: m.id, name: m.name.split(' ')[0], avatarUrl: m.avatarUrl })),
      isMember: state.signedIn && userMemberIds(g).includes(meId()),
    };
  },

  async joinGroup(token) {
    await wait(350);
    if (!state.signedIn) throw new Error('Du må logge inn først');
    const resolved = resolveGroupInvite(token);
    if (!resolved) throw new Error('Invitasjonen finnes ikke lenger');
    const { g, inviter } = resolved;
    if (!userMemberIds(g).includes(meId())) {
      const me = state.me;
      g.members.push({ id: me.id, name: me.name, avatarUrl: me.avatarUrl, username: me.username, memberId: uid('gm'), role: 'member' });
      g.lastActivityAt = now();
      notify(inviter.id, { type: 'group_added', title: `${me.name.split(' ')[0] || 'Noen'} ble med i ${g.name}`, url: `/group/${g.id}` });
    }
    return g.id;
  },

  // --- Notifications -----------------------------------------------------------

  async listNotifications() {
    await wait(160);
    return clone(inbox.get(meId()) ?? []);
  },

  async markNotificationsRead() {
    (inbox.get(meId()) ?? []).forEach((n) => (n.readAt = n.readAt ?? now()));
  },

  async getNotificationPreferences() {
    return { ...prefs };
  },

  async setNotificationPreferences(p) {
    prefs = { ...p };
  },

  async registerPushToken() {},
  async unregisterPushToken() {},
  // A key that fits, so the browser says yes; nothing is ever sent in the demo.
  async webPushKey() {
    return 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  },
  async registerWebPush() {},
  async unregisterWebPush() {},
  async canGetPush() {
    return !websiteOnly.has(meId());
  },

  // Off, like for everyone who isn't the owner. To see the page: localStorage.setItem('demo.owner', '1').
  async isAppOwner() {
    return (await AsyncStorage.getItem('demo.owner').catch(() => null)) === '1';
  },
  async getOwnerStats(withoutMe) {
    await wait(300);
    return (await this.isAppOwner()) ? demoOwnerStats(withoutMe) : null;
  },

  async listSponsored() {
    return [];
  },

  async exportMyData() {
    return JSON.stringify(
      {
        profile: state.me,
        friends: friendIds(meId()),
        events: state.events.filter(isMemberOf),
        groups: state.groups.filter((g) => userMemberIds(g).includes(meId())),
      },
      null,
      2,
    );
  },
};
