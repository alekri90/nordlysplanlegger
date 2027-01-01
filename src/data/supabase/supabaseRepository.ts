import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { coverUrl, defaultCover } from '@/lib/categories';
import { addDays, periodLabelFor } from '@/lib/dates';
import { browserAddress, signOffBrowser } from '@/lib/browserPush';
import { clearGuestSecret, getGuestSecret, getPendingClaimToken, setGuestName, setGuestSecret, setPendingClaimToken } from '@/lib/guestIdentity';
import type { PriceMode } from '@/lib/price';
import type { RepeatConfig, RepeatDateMode, RepeatUnit } from '@/lib/recurrence';
import { firstCount, inviteChannelFor, openInviteToken } from '@/lib/inviteChannel';
import { NO_NETWORK } from '@/lib/network';
import { isLocalUri, readImageBytes } from '@/lib/upload';
import { pictureSources } from '@/lib/widget';
import type { Repository } from '../repository';
import { fail } from './errors';
import { chatMethods, myChatMessages } from './chatMethods';
import { cinemaMethods } from './cinemaMethods';
import { festivalMethods, festivalRow } from './festivalMethods';
import { paymentMethods } from './paymentMethods';
import { draftMethods } from './draftMethods';
import { planningMethods } from './planningMethods';
import { setupRow, tripMethods } from './tripMethods';
import type { ActivityDetailsData, BringCategory, EventKit, RemindResult, TaskNeed,
  AppNotification,
  CategoryId,
  ClaimResult,
  CreateEventInput,
  DeadlineAction,
  ClearanceDraft,
  CreatedRoleRequest,
  DateClearance,
  EventActivityRole,
  RoleDateStatus,
  RoleRequest,
  Discoverability,
  EventMember,
  EventMessage,
  EventSeriesInfo,
  TimeHint,
  FriendshipState,
  Group,
  GroupEventRef,
  GroupMember,
  GroupRole,
  GroupInviteView,
  InvitePricing,
  InviteStatus,
  InviteView,
  NotificationPreferences,
  OwnerStats,
  Person,
  PlannerEvent,
  Profile,
  PublicProfile,
  UsernameCheck,
  GroupJoinRequest,
  VisibleGroup,
  CatalogInterest,
  DoneMarks,
  InterestStatus,
} from '../types';
import { getSupabase } from './client';

/** The phone's push token as last registered, to take it out again when notifications are turned off. */
const PUSH_TOKEN_KEY = 'push.token';

// ---------------------------------------------------------------------------
// Row shapes (only the columns we select) and mappers → domain
// ---------------------------------------------------------------------------

type ProfileRow = { id: string; display_name: string; avatar_url: string | null; username?: string | null };

type EventRow = {
  id: string;
  title: string;
  category: string;
  cover_image_url: string | null;
  status: PlannerEvent['status'];
  date_mode: PlannerEvent['dateMode'];
  group_id: string | null;
  period_label: string | null;
  time_hint: PlannerEvent['timeHint'];
  start_time: string | null;
  duration_minutes: number | null;
  selected_date: string | null;
  selected_option_id: string | null;
  description: string | null;
  created_at: string;
  locked_at: string | null;
  max_participants: number | null;
  places_taken: number | null;
  coming_total: number | null;
  guests_can_invite: boolean;
  app_required: boolean;
  spontaneous: boolean;
  price_ore: number | null;
  price_mode: PriceMode | null;
  price_paid_to?: 'organizer' | 'venue' | null;
  paying_places: number | null;
  non_paying_places: number | null;
  activity_type: string | null;
  role_places: number | null;
  venue_capacity: number | null;
  activity_role: ActivityRoleRow | null;
  activity_theme: string | null;
  activity_details: ActivityDetailsData | null;
  answer_deadline: string | null;
  deadline_action: DeadlineAction | null;
  signup_until: string | null;
  min_participants: number | null;
  min_reached_at: string | null;
  end_date: string | null;
  organizer: ProfileRow | null;
  location: { name: string; address: string | null; details_pending: boolean } | null;
  options: { id: string; date: string; start_time: string | null; end_date: string | null }[];
  members: {
    id: string;
    user_id: string | null;
    guest_id: string | null;
    display_name: string;
    role: EventMember['role'];
    status: EventMember['status'];
    responded_at: string | null;
    is_cohost: boolean;
    waitlisted_at: string | null;
    pays_share: boolean;
    answer_set_by: string | null;
    invited_by: string | null;
    brought_by: string | null;
    household_id: string | null;
    party_extra_adults: number;
    party_names: string[];
    party_children: number;
    profile: ProfileRow | null;
    availability: { date_option_id: string; status: string }[];
  }[];
  invites: { token: string; revoked_at: string | null; guest_profile_id: string | null; created_by: string | null }[];
  images: { url: string; kind: string }[];
  series: {
    id: string;
    interval_unit: RepeatUnit;
    interval_count: number;
    date_mode: RepeatDateMode;
    weekdays: number[];
    requires_confirmation: boolean;
    confirmation_lead_days: number;
    auto_invite_group: boolean;
    status: EventSeriesInfo['status'];
    organizer_id: string;
    anchor_date: string;
    end_date: string | null;
    title: string;
    time_hint: TimeHint;
    start_time: string | null;
    location_name: string | null;
    skips: { date: string }[] | null;
  } | null;
  series_period_start: string | null;
};

// Embeds name their foreign key where a link table could make them ambiguous (PGRST201; see the
// relationship check in supabase/tests/db.test.mjs).
const EVENT_SELECT = `
  id, title, category, cover_image_url, status, date_mode, group_id, period_label, time_hint,
  start_time, duration_minutes, selected_date, selected_option_id, description, created_at, locked_at, max_participants, places_taken, coming_total, guests_can_invite, app_required, spontaneous,
  price_ore, price_mode, price_paid_to, paying_places, non_paying_places, activity_type, role_places, venue_capacity, activity_role, activity_theme, activity_details,
  answer_deadline, deadline_action, signup_until, min_participants, min_reached_at, end_date, series_period_start,
  organizer:profiles!events_organizer_id_fkey(id, display_name, avatar_url, username),
  location:event_locations(name, address, details_pending),
  options:event_date_options!event_date_options_event_id_fkey(id, date, start_time, end_date),
  members:event_members!event_members_event_id_fkey(id, user_id, guest_id, display_name, role, status, responded_at, is_cohost, waitlisted_at, pays_share, answer_set_by, invited_by, brought_by, household_id, party_extra_adults, party_children, party_names,
    profile:profiles(id, display_name, avatar_url, username),
    availability:event_availability(date_option_id, status)),
  invites:event_invites(token, revoked_at, guest_profile_id, created_by),
  images:event_images(url, kind),
  series:event_series(id, interval_unit, interval_count, date_mode, weekdays, requires_confirmation, confirmation_lead_days, auto_invite_group, status,
    organizer_id, anchor_date, end_date, title, time_hint, start_time, location_name, skips:event_series_skips(date))
`;

type ClearanceRow = {
  id: string;
  token: string;
  key_user_id: string | null;
  key_name: string;
  title: string;
  note: string | null;
  status: DateClearance['status'];
  reply: string | null;
  answered_at: string | null;
  draft: ClearanceDraft;
  event_ids: string[];
  created_at: string;
  days: { date: string; ok: boolean | null }[];
};

const CLEARANCE_SELECT = 'id, token, key_user_id, key_name, title, note, status, reply, answered_at, draft, event_ids, created_at, days:date_clearance_days(date, ok)';

const toClearance = (r: ClearanceRow): DateClearance => ({
  id: r.id,
  token: r.token,
  keyUserId: r.key_user_id,
  keyName: r.key_name,
  title: r.title,
  note: r.note,
  status: r.status,
  reply: r.reply,
  answeredAt: r.answered_at,
  days: [...(r.days ?? [])].sort((a, b) => (a.date < b.date ? -1 : 1)),
  draft: r.draft,
  eventIds: r.event_ids ?? [],
  createdAt: r.created_at,
});

type ActivityRoleRow = {
  role_label: string;
  request_id: string | null;
  status: EventActivityRole['status'];
  name: string | null;
  hold?: boolean | null;
  mine?: boolean | null;
  // Missing before the sauna master plan migration.
  can_edit?: boolean | null;
  token?: string | null;
  dates: { date: string; status: RoleDateStatus; name: string | null }[] | null;
};

const toActivityRole = (r: ActivityRoleRow | null | undefined): EventActivityRole | null =>
  r
    ? {
        roleLabel: r.role_label,
        requestId: r.request_id ?? null,
        status: r.status,
        name: r.name || null,
        hold: !!r.hold,
        mine: !!r.mine,
        canEdit: !!r.can_edit,
        token: r.token ?? null,
        dates: (r.dates ?? []).map((d) => ({ date: d.date, status: d.status, name: d.name || null })),
      }
    : null;

type RoleRequestRow = {
  id: string;
  activity_type: string;
  role_key: string;
  role_label: string;
  title: string;
  time_hint: PlannerEvent['timeHint'] | null;
  start_time: string | null;
  place_name: string | null;
  note: string | null;
  mode: RoleRequest['mode'];
  status: RoleRequest['status'];
  created_at: string;
  dates: { id: string; date: string; event_id: string | null; assigned_candidate_id: string | null; invite_now: boolean | null; event: { status: string; activity_theme?: string | null } | null; answers: { candidate_id: string; answer: boolean | null }[] }[];
  candidates: { id: string; user_id: string | null; name: string; token: string; reply: string | null; answered_at: string | null; created_at: string }[];
};

const ROLE_REQUEST_SELECT = `
  id, activity_type, role_key, role_label, title, time_hint, start_time, place_name, note, mode, status, created_at,
  dates:role_request_dates!role_request_dates_request_id_fkey(id, date, event_id, assigned_candidate_id, invite_now,
    event:events!role_request_dates_event_id_fkey(status, activity_theme),
    answers:role_request_answers!role_request_answers_date_id_fkey(candidate_id, answer)),
  candidates:role_request_candidates!role_request_candidates_request_id_fkey(id, user_id, name, token, reply, answered_at, created_at)
`;

const toRoleRequest = (r: RoleRequestRow): RoleRequest => ({
  id: r.id,
  activityType: r.activity_type,
  roleKey: r.role_key,
  roleLabel: r.role_label,
  title: r.title,
  timeHint: r.time_hint ?? 'evening',
  startTime: r.start_time ? r.start_time.slice(0, 5) : null,
  placeName: r.place_name,
  note: r.note,
  mode: r.mode,
  status: r.status,
  createdAt: r.created_at,
  dates: [...(r.dates ?? [])]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((d) => ({
      id: d.id,
      date: d.date,
      eventId: d.event_id,
      assignedCandidateId: d.assigned_candidate_id,
      eventCancelled: d.event?.status === 'cancelled',
      inviteNow: d.invite_now ?? true,
      theme: d.event?.activity_theme ?? null,
      answers: (d.answers ?? []).map((a) => ({ candidateId: a.candidate_id, answer: a.answer })),
    })),
  candidates: [...(r.candidates ?? [])]
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
    .map((c) => ({ id: c.id, userId: c.user_id, name: c.name, token: c.token, reply: c.reply, answeredAt: c.answered_at })),
});

const toCreatedRequest = (d: { id: string; candidates: { id: string; user_id: string | null; name: string; token: string }[] }): CreatedRoleRequest => ({
  id: d.id,
  candidates: (d.candidates ?? []).map((c) => ({ id: c.id, userId: c.user_id, name: c.name, token: c.token })),
});

const toPerson = (p: ProfileRow | null | undefined, fallbackName = 'Gjest', fallbackId = ''): Person => ({
  id: p?.id ?? fallbackId,
  name: p?.display_name || fallbackName,
  avatarUrl: p?.avatar_url ?? null,
  username: p?.username ?? null,
  isGuest: !p,
});

const toTime = (t: string | null) => (t ? t.slice(0, 5) : null);

function toEvent(r: EventRow): PlannerEvent {
  const category = (r.category as CategoryId) ?? 'hangout';
  return {
    id: r.id,
    title: r.title,
    category,
    coverImageUrl: r.cover_image_url ? coverUrl(r.cover_image_url) : defaultCover(category),
    status: r.status,
    dateMode: r.date_mode,
    organizer: toPerson(r.organizer),
    groupId: r.group_id,
    periodLabel: r.period_label,
    timeHint: r.time_hint,
    startTime: toTime(r.start_time),
    durationMinutes: r.duration_minutes ?? null,
    selectedDate: r.selected_date,
    selectedOptionId: r.selected_option_id,
    location: r.location ? { name: r.location.name, address: r.location.address, detailsPending: r.location.details_pending } : null,
    description: r.description,
    options: [...(r.options ?? [])].sort((a, b) => (a.date < b.date ? -1 : 1)).map((o) => ({ id: o.id, date: o.date, startTime: toTime(o.start_time), endDate: o.end_date })),
    members: (r.members ?? []).map((m) => ({
      id: m.id,
      person: toPerson(m.profile, m.display_name || 'Gjest', m.user_id ?? m.guest_id ?? m.id),
      userId: m.user_id,
      role: m.role,
      status: m.status,
      unavailableOptionIds: (m.availability ?? []).filter((a) => a.status === 'unavailable').map((a) => a.date_option_id),
      maybeOptionIds: (m.availability ?? []).filter((a) => a.status === 'maybe').map((a) => a.date_option_id),
      respondedAt: m.responded_at,
      isCohost: m.is_cohost,
      waitlistedAt: m.waitlisted_at,
      paysShare: m.pays_share,
      answerSetBy: m.answer_set_by,
      invitedBy: m.invited_by,
      broughtBy: m.brought_by,
      household: m.household_id,
      extraAdults: m.party_extra_adults,
      children: m.party_children,
      partyNames: m.party_names,
    })),
    maxParticipants: r.max_participants,
    placesTaken: r.places_taken,
    comingTotal: r.coming_total,
    guestsCanInvite: r.guests_can_invite,
    appRequired: r.app_required,
    price: r.price_ore !== null && r.price_mode ? { mode: r.price_mode, amountOre: r.price_ore, paidTo: r.price_paid_to ?? null } : null,
    payingPlaces: r.paying_places,
    nonPayingPlaces: r.non_paying_places,
    activityType: r.activity_type,
    rolePlaces: r.role_places ?? 0,
    venueCapacity: r.venue_capacity,
    activityRole: toActivityRole(r.activity_role),
    activityTheme: r.activity_theme ?? null,
    activityDetails: r.activity_details ?? null,
    answerDeadline: r.answer_deadline,
    deadlineAction: r.deadline_action ?? 'lock',
    signupUntil: r.activity_details?.blocks?.includes('signup') ? r.signup_until : null,
    minParticipants: r.min_participants,
    minReached: !!r.min_reached_at,
    endDate: r.end_date,
    spontaneous: r.spontaneous,
    inviteToken: openInviteToken(r.invites, r.organizer?.id),
    photos: (r.images ?? []).filter((i) => i.kind === 'memory').map((i) => i.url),
    createdAt: r.created_at,
    lockedAt: r.locked_at,
    series: r.series
      ? {
          id: r.series.id,
          unit: r.series.interval_unit,
          count: r.series.interval_count,
          dateMode: r.series.date_mode,
          weekdays: r.series.weekdays ?? [],
          requiresConfirmation: r.series.requires_confirmation,
          confirmationLeadDays: r.series.confirmation_lead_days,
          autoInviteGroup: r.series.auto_invite_group,
          status: r.series.status,
          organizerId: r.series.organizer_id,
          anchorDate: r.series.anchor_date,
          endDate: r.series.end_date,
          title: r.series.title,
          timeHint: r.series.time_hint,
          startTime: toTime(r.series.start_time),
          locationName: r.series.location_name,
          skips: (r.series.skips ?? []).map((k) => k.date),
        }
      : null,
    seriesPeriodStart: r.series_period_start ?? null,
  };
}

type GroupRow = {
  id: string;
  name: string;
  emoji: string | null;
  description: string | null;
  image_url: string | null;
  created_by: string;
  default_title: string | null;
  default_category: string | null;
  default_time_hint: PlannerEvent['timeHint'] | null;
  default_start_time: string | null;
  preferred_weekdays: number[] | null;
  created_at: string;
  last_activity_at: string;
  visibility?: Group['visibility'];
  members: { id: string; user_id: string | null; guest_id: string | null; display_name: string; role: GroupRole; joined_at: string; profile: ProfileRow | null }[];
  events: { id: string; title: string; selected_date: string | null; status: PlannerEvent['status']; created_at: string }[];
};

const GROUP_SELECT = `
  id, name, emoji, description, image_url, created_by, default_title, default_category, default_time_hint,
  default_start_time, preferred_weekdays, created_at, last_activity_at, visibility,
  members:group_members(id, user_id, guest_id, display_name, role, joined_at, profile:profiles(id, display_name, avatar_url, username)),
  events(id, title, selected_date, status, created_at)
`;

const ROLE_ORDER: Record<GroupRole, number> = { owner: 0, admin: 1, member: 2 };

function toGroup(r: GroupRow, meId: string | null): Group {
  const ref = (e: GroupRow['events'][number]): GroupEventRef => ({ id: e.id, title: e.title, date: e.selected_date, status: e.status });
  const upcoming = r.events
    .filter((e) => ['draft', 'polling', 'date_selected', 'confirmed'].includes(e.status))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const past = r.events
    .filter((e) => e.status === 'completed')
    .sort((a, b) => ((a.selected_date ?? '') < (b.selected_date ?? '') ? 1 : -1));
  return {
    id: r.id,
    name: r.name,
    emoji: r.emoji,
    description: r.description,
    coverImageUrl: r.image_url ? coverUrl(r.image_url) : defaultCover((r.default_category as CategoryId) ?? 'hangout'),
    createdBy: r.created_by,
    visibility: r.visibility ?? 'private',
    myRole: r.members.find((m) => m.user_id === meId)?.role ?? null,
    members: [...r.members]
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || Number(!!a.guest_id) - Number(!!b.guest_id) || a.joined_at.localeCompare(b.joined_at))
      .map<GroupMember>((m) => ({
        ...toPerson(m.profile, m.display_name || 'Gjest', m.user_id ?? m.guest_id ?? m.id),
        isGuest: !m.user_id,
        memberId: m.id,
        role: m.role,
      })),
    defaults: {
      title: r.default_title,
      category: r.default_category as CategoryId | null,
      timeHint: r.default_time_hint,
      startTime: toTime(r.default_start_time),
      preferredWeekdays: r.preferred_weekdays ?? [],
    },
    nextEvent: upcoming[0] ? ref(upcoming[0]) : null,
    lastEvent: past[0] ? ref(past[0]) : null,
    pastEvents: past.map(ref),
    createdAt: r.created_at,
    lastActivityAt: r.last_activity_at,
  };
}

type PersonRow = { id: string; display_name: string; username: string; avatar_url: string | null };
const fromPersonRow = (p: PersonRow): Person => ({ id: p.id, name: p.display_name, username: p.username, avatarUrl: p.avatar_url });

/**
 * supabase.channel() hands back the existing channel for a topic, and adding listeners to an
 * already subscribed channel throws. Two screens listening at once (the profile tab and the friends
 * list) would crash the second one, so every subscription gets its own topic.
 */
const uniqueTopic = (topic: string) => `${topic}:${Math.random().toString(36).slice(2, 10)}`;

function seriesPatchJson(patch: Partial<RepeatConfig> & { status?: string }) {
  const out: Record<string, unknown> = {};
  if (patch.unit !== undefined) out.unit = patch.unit;
  if (patch.count !== undefined) out.count = patch.count;
  if (patch.dateMode !== undefined) out.date_mode = patch.dateMode;
  if (patch.weekdays !== undefined) out.weekdays = patch.weekdays;
  if (patch.requiresConfirmation !== undefined) out.requires_confirmation = patch.requiresConfirmation;
  if (patch.confirmationLeadDays !== undefined) out.confirmation_lead_days = patch.confirmationLeadDays;
  if (patch.autoInviteGroup !== undefined) out.auto_invite_group = patch.autoInviteGroup;
  if (patch.status !== undefined) out.status = patch.status;
  return out;
}

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

async function loadProfile(userId: string, email?: string | null): Promise<Profile | null> {
  const sb = getSupabase();
  const [{ data: p, error }, { data: sub }] = await Promise.all([
    sb.from('profiles').select('id, display_name, avatar_url, username, bio, discoverability, onboarded_at').eq('id', userId).maybeSingle(),
    sb.from('subscriptions').select('tier').eq('user_id', userId).maybeSingle(),
  ]);
  // No answer isn't the same as no profile.
  fail(error);
  if (!p) return null;
  return {
    id: p.id,
    name: p.display_name,
    avatarUrl: p.avatar_url,
    username: p.username,
    bio: p.bio,
    discoverability: p.discoverability as Discoverability,
    onboarded: !!p.onboarded_at,
    email: email ?? null,
    tier: (sub?.tier as Profile['tier']) ?? 'free',
  };
}

/**
 * Link guest history to the signed-in account: the secret this device got when answering as a guest,
 * and a personal invite link they signed up from. Never by name.
 */
async function claimGuestHistory(inviteToken?: string): Promise<ClaimResult> {
  const sb = getSupabase();
  const total: ClaimResult = { events: 0, groups: 0 };
  const add = (r: unknown) => {
    const x = r as Partial<ClaimResult> | null;
    total.events += x?.events ?? 0;
    total.groups += x?.groups ?? 0;
  };
  const secret = await getGuestSecret();
  if (secret) {
    const { data, error } = await sb.rpc('claim_guest_identity', { p_guest_secret: secret });
    if (!error) {
      add(data);
      await clearGuestSecret();
    }
  }
  const token = inviteToken ?? (await getPendingClaimToken());
  if (token) {
    const { data, error } = await sb.rpc('claim_guest_invite', { p_token: token });
    if (!error) {
      add(data);
      await setPendingClaimToken(null);
    }
  }
  return total;
}

/** Detect the real image type from its first bytes (the web picker may return PNG/WebP). */
function imageType(bytes: ArrayBuffer): { mime: string; ext: string } {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0x89 && b[1] === 0x50) return { mime: 'image/png', ext: 'png' };
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return { mime: 'image/webp', ext: 'webp' };
  if (b[0] === 0x47 && b[1] === 0x49) return { mime: 'image/gif', ext: 'gif' };
  return { mime: 'image/jpeg', ext: 'jpg' };
}

const uploadImage = async (bucket: 'covers' | 'avatars', userId: string, uri: string) => storeImage(bucket, userId, await readImageBytes(uri));

async function storeImage(bucket: 'covers' | 'avatars', userId: string, bytes: ArrayBuffer): Promise<string> {
  const sb = getSupabase();
  const { mime, ext } = imageType(bytes);
  // A fresh, unique path per upload: plain insert only needs the INSERT storage policy
  // (upsert would additionally require SELECT + UPDATE policies).
  const path = `${userId}/${Date.now()}.${ext}`;
  const { error } = await sb.storage.from(bucket).upload(path, bytes, { contentType: mime, upsert: false });
  fail(error);
  return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

/** Bigger than this, the picture is as the camera took it. */
const BIG_COVER = 600_000;

/**
 * The picture of a plan or a gang. Straight from the camera it is several MB, and everybody who sees the plan downloads it:
 * Storage makes a smaller one, which is kept instead. The original stays when that doesn't work.
 */
async function uploadCover(userId: string, uri: string): Promise<string> {
  const bytes = await readImageBytes(uri);
  const original = await storeImage('covers', userId, bytes);
  if (bytes.byteLength <= BIG_COVER) return original;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 15_000);
  try {
    const res = await fetch(pictureSources(original, 1600)[0], { signal: stop.signal });
    if (!res.ok) return original;
    const smaller = await res.arrayBuffer();
    if (!smaller.byteLength || smaller.byteLength >= bytes.byteLength) return original;
    const kept = await storeImage('covers', userId, smaller);
    // An original left behind does no harm.
    await getSupabase().storage.from('covers').remove([`${userId}/${original.split('/').pop()}`]).catch(() => {});
    return kept;
  } catch {
    return original;
  } finally {
    clearTimeout(timer);
  }
}

async function currentUserId(): Promise<string | null> {
  const { data } = await getSupabase().auth.getSession();
  return data.session?.user.id ?? null;
}

async function requireUserId(): Promise<string> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error && isAuthRetryableFetchError(error)) throw new Error(NO_NETWORK);
  const id = data.session?.user.id;
  if (!id) throw new Error('Du må logge inn først');
  return id;
}

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------

type KitRow = {
  me: string | null;
  organizer: boolean;
  details: ActivityDetailsData | null;
  my_diet: string | null;
  diets: { member_id: string; name: string; diet: string }[] | null;
  bring: {
    id: string; label: string; claimed_by: string | null; mine: boolean; added_by_me: boolean;
    // Missing before the julaften migration.
    category?: BringCategory | null; amount?: number; unit?: string | null; taken?: number; my_count?: number;
    parts?: { name: string; count: number; mine: boolean }[];
    asked?: { member_id: string; household?: string; name: string; declined: boolean }[];
    ask_me?: { note: string | null; by: string | null } | null;
    open?: boolean;
    dish?: string | null;
    // Missing before the event tasks migration, like the fields for them below.
    note?: string | null;
    who?: { household: string; member_id: string; name: string; count: number }[];
    ours?: boolean; our_count?: number; given?: boolean;
  }[];
  plus_one?: { open: boolean; links: string[] } | null;
  household?: string | null;
  my_diet_none?: boolean;
  waiting?: TaskNeed[];
  tasks?: {
    remind: boolean; next_reminder: string | null; told_at: string | null; tells_at: string | null; news: boolean;
    missing: { member_id: string; household: string; needs: TaskNeed[] }[];
    unreached: string[];
    quiet?: string[];
  } | null;
  // Missing before the nyttårsaften migration; null for someone who only looks.
  party?: {
    households: { id?: string; members: { member_id: string; name: string; attending: boolean }[]; adults: number; declared_adults: number; children: number; names?: string[]; set: boolean }[];
    people: { member_id: string; name: string; attending: boolean; household: string }[];
  } | null;
  people?: { member_id: string; name: string; attending: boolean; things: number }[] | null;
  rides: { id: string; driver: string; mine: boolean; seats: number; from: string | null; passengers: string[]; joined: boolean }[];
  poker: { member_id: string; name: string; buy_ins: number; cash_out_ore: number | null }[];
};

const toKit = (k: KitRow): EventKit => ({
  me: k.me,
  organizer: k.organizer,
  details: k.details,
  myDiet: k.my_diet_none ? null : k.my_diet,
  diets: k.diets?.map((d) => ({ memberId: d.member_id, name: d.name, diet: d.diet })) ?? null,
  bring: (k.bring ?? []).map((b) => ({
    id: b.id,
    label: b.label,
    note: b.note ?? null,
    claimedBy: b.claimed_by,
    mine: b.mine,
    addedByMe: b.added_by_me,
    category: b.category ?? null,
    amount: b.amount ?? 1,
    unit: b.unit ?? null,
    taken: b.taken ?? (b.claimed_by ? 1 : 0),
    myCount: b.my_count ?? (b.mine ? 1 : 0),
    parts: b.parts ?? [],
    asked: (b.asked ?? []).map((a) => ({ memberId: a.member_id, household: a.household ?? null, name: a.name, declined: a.declined })),
    askMe: b.ask_me ?? null,
    open: !!b.open,
    dish: b.dish ?? null,
    who: (b.who ?? []).map((w) => ({ household: w.household, memberId: w.member_id, name: w.name, count: w.count })),
    ours: b.ours ?? b.mine,
    ourCount: b.our_count ?? b.my_count ?? (b.mine ? 1 : 0),
    given: !!b.given,
  })),
  people: k.people ? k.people.map((p) => ({ memberId: p.member_id, name: p.name, attending: p.attending, things: p.things })) : null,
  rides: (k.rides ?? []).map((r) => ({ id: r.id, driver: r.driver, mine: r.mine, seats: r.seats, from: r.from, passengers: r.passengers ?? [], joined: r.joined })),
  poker: (k.poker ?? []).map((p) => ({ memberId: p.member_id, name: p.name, buyIns: p.buy_ins, cashOutOre: p.cash_out_ore })),
  party: k.party
    ? {
        households: k.party.households.map((h) => ({
          id: h.id ?? h.members[0]?.member_id ?? '',
          members: h.members.map((m) => ({ memberId: m.member_id, name: m.name, attending: m.attending })),
          adults: h.adults,
          declaredAdults: h.declared_adults,
          children: h.children,
          names: h.names ?? [],
          set: h.set,
        })),
        people: k.party.people.map((x) => ({ memberId: x.member_id, name: x.name, attending: x.attending, household: x.household })),
      }
    : null,
  plusOne: k.plus_one ?? null,
  household: k.household ?? null,
  myDietNone: !!k.my_diet_none,
  waiting: k.waiting ?? [],
  tasks: k.tasks
    ? {
        remind: k.tasks.remind,
        nextReminder: k.tasks.next_reminder,
        toldAt: k.tasks.told_at,
        tellsAt: k.tasks.tells_at,
        news: k.tasks.news,
        missing: k.tasks.missing.map((m) => ({ memberId: m.member_id, household: m.household, needs: m.needs })),
        unreached: k.tasks.unreached,
        quiet: k.tasks.quiet ?? [],
      }
    : null,
});

type RemindRow = { sent: number; without_account: number; reached: string[] | null; recent: string[] | null; unreached: string[] | null };
const toRemindResult = (r: RemindRow): RemindResult => ({ sent: r.sent, withoutAccount: r.without_account, reached: r.reached ?? [], recent: r.recent ?? [], unreached: r.unreached ?? [] });

type CreatedRow = { event_id: string; invite_token: string; group_id: string | null; guests: { guest_id: string; name: string; token: string }[] };

/** As create_event() takes it. */
const eventPayload = (input: CreateEventInput, cover: string) => ({
  title: input.title.trim(),
  category: input.category,
  cover_image_url: cover,
  date_mode: input.dateMode,
  option_dates: input.optionDates,
  fixed_date: input.fixedDate ?? null,
  time_hint: input.timeHint,
  start_time: input.startTime ?? null,
  period_label: input.periodLabel ?? periodLabelFor(input.optionDates),
  group_id: input.groupId ?? null,
  member_user_ids: input.memberIds,
  guest_ids: input.guestIds ?? [],
  guest_names: input.guestNames ?? [],
  save_as_group_name: input.saveAsGroupName ?? null,
});

const toCreated = (r: CreatedRow) => ({
  eventId: r.event_id,
  inviteToken: r.invite_token,
  groupId: r.group_id,
  guests: (r.guests ?? []).map((g) => ({ guestId: g.guest_id, name: g.name, token: g.token })),
});

/** After createEvent: when it ends, time and days per option, deadline, minimum, and the place question. */
async function afterCreate(r: Repository, eventId: string, input: CreateEventInput) {
  if (input.optionDetails?.some((d) => d.startTime || d.endDate)) await r.setOptionDetails(eventId, input.optionDetails);
  if (input.answerDeadline || input.minParticipants || input.deadlineAction || input.durationMinutes) {
    await r.updateEvent(eventId, {
      ...(input.durationMinutes ? { durationMinutes: input.durationMinutes } : {}),
      ...(input.answerDeadline ? { answerDeadline: input.answerDeadline } : {}),
      ...(input.deadlineAction ? { deadlineAction: input.deadlineAction } : {}),
      ...(input.minParticipants ? { minParticipants: input.minParticipants } : {}),
    });
  }
  const places = (input.placePoll ?? []).map((x) => x.trim()).filter(Boolean);
  if (places.length >= 2) {
    await r.createPoll({ eventId, question: 'Hvor skal vi være?', kind: 'place', guestsCanAdd: true, closesAt: input.answerDeadline ?? null, options: places });
  }
}

export const supabaseRepository: Repository = {
  kind: 'supabase',
  ...planningMethods,
  ...draftMethods(requireUserId, uploadCover),
  ...chatMethods,
  ...cinemaMethods,

  ...festivalMethods,
  ...paymentMethods,
  ...tripMethods,

  async getMe() {
    const { data, error } = await getSupabase().auth.getSession();
    // Signed in, but the session couldn't be renewed without a network.
    if (error && isAuthRetryableFetchError(error)) throw new Error(NO_NETWORK);
    const user = data.session?.user;
    return user ? loadProfile(user.id, user.email) : null;
  },

  onAuthChange(cb) {
    const { data } = getSupabase().auth.onAuthStateChange((event, session) => {
      // Never await Supabase calls inside this callback (can deadlock the auth lock).
      setTimeout(async () => {
        if (!session?.user) {
          // At the start getMe() says who it is: here «nobody» may also mean that there was no network.
          if (event !== 'INITIAL_SESSION') cb(null);
          return;
        }
        if (event === 'SIGNED_IN') await claimGuestHistory();
        for (let wait = 2000; wait < 60_000; wait *= 1.7) {
          try {
            const profile = await loadProfile(session.user.id, session.user.email);
            // Signed out, or in as somebody else, while we waited: that is newer.
            if (wait > 2000 && (await getSupabase().auth.getSession()).data.session?.user.id !== session.user.id) return;
            return cb(profile);
          } catch {
            // No answer: whoever was signed in still is. A new sign-in is worth some tries, or they would be left outside.
            if (event !== 'SIGNED_IN') return;
            await new Promise((resolve) => setTimeout(resolve, wait));
          }
        }
      }, 0);
    });
    return () => data.subscription.unsubscribe();
  },

  async sendOtp(target) {
    const { error } = await getSupabase().auth.signInWithOtp({ email: target.email.trim().toLowerCase(), options: { shouldCreateUser: true } });
    fail(error);
  },

  async verifyOtp(target, code) {
    const sb = getSupabase();
    const { error } = await sb.auth.verifyOtp({ email: target.email.trim().toLowerCase(), token: code, type: 'email' });
    fail(error);
  },

  async signUp(input) {
    const { error } = await getSupabase().auth.signInWithOtp({
      email: input.email.trim().toLowerCase(),
      options: {
        shouldCreateUser: true,
        // handle_new_user() reads these; the database validates and reserves the username.
        // (An existing account just gets a sign-in code — metadata is ignored then.)
        data: { display_name: input.displayName.trim(), username: input.username.trim() },
        emailRedirectTo: Platform.OS === 'web' ? window.location.origin : Linking.createURL('auth-callback'),
      },
    });
    fail(error);
  },

  async signInWithPassword(email, password) {
    const { error } = await getSupabase().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    fail(error);
  },

  async signOut() {
    // This phone stops getting the account's notifications. Never in the way of signing out.
    await Promise.race([this.unregisterPushToken().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000))]);
    const { error } = await getSupabase().auth.signOut();
    // Without a network a session that has to be renewed first can't be ended: say so, rather than leave them signed in.
    if (error && (await getSupabase().auth.getSession()).error) fail(error);
  },

  async checkUsername(username, displayName) {
    const { data, error } = await getSupabase().rpc('check_username', { p_username: username, p_display_name: displayName ?? null });
    fail(error);
    return { normalized: data.normalized, available: data.available, reason: data.reason, suggestions: data.suggestions ?? [] } as UsernameCheck;
  },

  async claimGuest(opts) {
    return claimGuestHistory(opts?.inviteToken);
  },

  async deleteAccount() {
    const sb = getSupabase();
    // Pictures first, while we're still signed in: everything this user uploaded lives under
    // <bucket>/<userId>/ (profile picture, covers, event photos). The database part follows.
    const userId = await requireUserId();
    for (const bucket of ['avatars', 'covers'] as const) {
      for (;;) {
        const { data: files, error: listError } = await sb.storage.from(bucket).list(userId, { limit: 100 });
        fail(listError);
        if (!files?.length) break;
        const { error: removeError } = await sb.storage.from(bucket).remove(files.map((f) => `${userId}/${f.name}`));
        fail(removeError);
        if (files.length < 100) break;
      }
    }
    const { error } = await sb.rpc('delete_my_account');
    fail(error);
    await sb.auth.signOut();
  },

  async updateProfile(patch) {
    const sb = getSupabase();
    const userId = await requireUserId();
    const update: Record<string, unknown> = {};
    if (patch.name !== undefined) update.display_name = patch.name.trim();
    if (patch.username !== undefined) update.username = patch.username.trim().replace(/^@+/, '');
    if (patch.bio !== undefined) update.bio = patch.bio?.trim() || null;
    if (patch.discoverability !== undefined) update.discoverability = patch.discoverability;
    if (patch.onboarded) update.onboarded_at = new Date().toISOString();
    if (patch.avatarUri !== undefined) {
      update.avatar_url = patch.avatarUri && isLocalUri(patch.avatarUri) ? await uploadImage('avatars', userId, patch.avatarUri) : patch.avatarUri;
    }
    const { error } = await sb.from('profiles').update(update).eq('id', userId);
    fail(error);
    return (await loadProfile(userId))!;
  },

  async listEvents() {
    const { data, error } = await getSupabase().from('events').select(EVENT_SELECT).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(100);
    fail(error);
    return (data as unknown as EventRow[]).map(toEvent);
  },

  async getEvent(id) {
    const { data, error } = await getSupabase().from('events').select(EVENT_SELECT).eq('id', id).single();
    fail(error);
    return toEvent(data as unknown as EventRow);
  },

  async createEvent(input) {
    const userId = await requireUserId();
    const cover = isLocalUri(input.coverImageUrl) ? await uploadCover(userId, input.coverImageUrl) : input.coverImageUrl;
    const { data, error } = await getSupabase().rpc(input.spontaneous ? 'create_spontaneous_event' : 'create_event', {
      payload: eventPayload(input, cover),
    });
    fail(error);
    // The event exists and the invitations are out: an error from here would make people send it again.
    const r = data as CreatedRow;
    const lost = () => true;
    const kept = () => false;
    const details = input.location || input.description ? this.updateEvent(r.event_id, { location: input.location ?? null, description: input.description ?? null }).then(kept, lost) : false;
    const incomplete = [await details, await afterCreate(this, r.event_id, input).then(kept, lost)].some(Boolean);
    return { ...toCreated(r), incomplete };
  },

  async createTrip(input, trip) {
    const userId = await requireUserId();
    const cover = isLocalUri(input.coverImageUrl) ? await uploadCover(userId, input.coverImageUrl) : input.coverImageUrl;
    const { data, error } = await getSupabase().rpc('create_trip', { payload: eventPayload(input, cover), p_trip: { ...setupRow(trip), description: input.description ?? null } });
    fail(error);
    return toCreated(data as CreatedRow);
  },

  async createFestival(input, festival) {
    const userId = await requireUserId();
    const cover = isLocalUri(input.coverImageUrl) ? await uploadCover(userId, input.coverImageUrl) : input.coverImageUrl;
    const { data, error } = await getSupabase().rpc('create_festival', { payload: eventPayload(input, cover), p_festival: { ...festivalRow(festival), description: input.description ?? null } });
    fail(error);
    return toCreated(data as CreatedRow);
  },

  async updateEvent(id, patch) {
    const sb = getSupabase();
    const update: Record<string, unknown> = {};
    if (patch.title !== undefined) update.title = patch.title.trim();
    if (patch.description !== undefined) update.description = patch.description;
    if (patch.startTime !== undefined) update.start_time = patch.startTime;
    if (patch.durationMinutes !== undefined) update.duration_minutes = patch.durationMinutes;
    if (patch.timeHint !== undefined) update.time_hint = patch.timeHint;
    if (patch.maxParticipants !== undefined) update.max_participants = patch.maxParticipants;
    if (patch.guestsCanInvite !== undefined) update.guests_can_invite = patch.guestsCanInvite;
    if (patch.appRequired !== undefined) update.app_required = patch.appRequired;
    if (patch.activityType !== undefined) update.activity_type = patch.activityType;
    if (patch.rolePlaces !== undefined) update.role_places = patch.rolePlaces;
    if (patch.venueCapacity !== undefined) update.venue_capacity = patch.venueCapacity;
    if (patch.answerDeadline !== undefined) {
      update.answer_deadline = patch.answerDeadline;
      // A new deadline gets a new reminder and a new turn.
      update.deadline_reminded_at = null;
      update.deadline_handled_at = null;
    }
    if (patch.deadlineAction !== undefined) update.deadline_action = patch.deadlineAction;
    if (patch.signupUntil !== undefined) update.signup_until = patch.signupUntil;
    if (patch.minParticipants !== undefined) update.min_participants = patch.minParticipants;
    if (patch.price !== undefined) {
      update.price_ore = patch.price?.amountOre ?? null;
      update.price_mode = patch.price?.mode ?? null;
      update.price_paid_to = patch.price?.paidTo ?? null;
    }
    if (patch.coverImageUrl !== undefined) {
      update.cover_image_url = isLocalUri(patch.coverImageUrl) ? await uploadCover(await requireUserId(), patch.coverImageUrl) : patch.coverImageUrl;
    }
    if (Object.keys(update).length) {
      const { error } = await sb.from('events').update(update).eq('id', id);
      fail(error);
    }
    if (patch.location !== undefined) {
      if (patch.location) {
        const { error } = await sb
          .from('event_locations')
          .upsert({ event_id: id, name: patch.location.name, address: patch.location.address ?? null, details_pending: !!patch.location.detailsPending }, { onConflict: 'event_id' });
        fail(error);
      } else {
        await sb.from('event_locations').delete().eq('event_id', id);
      }
    }
  },

  async lockDate(eventId, optionId) {
    const { error } = await getSupabase().rpc('lock_event_date', { p_event_id: eventId, p_option_id: optionId });
    fail(error);
  },

  async startPoll(eventId, optionDates, setup) {
    // First, so nobody is asked if it fails.
    if (setup?.time) await this.updateEvent(eventId, setup.time);
    // Adds the dates, opens the poll and asks everyone who didn't say «Ikke denne gangen».
    const { error } = await getSupabase().rpc('start_event_poll', { p_event_id: eventId, p_dates: optionDates, p_period_label: periodLabelFor(optionDates) });
    fail(error);
    if (setup?.optionDetails?.some((d) => d.startTime || d.endDate)) await this.setOptionDetails(eventId, setup.optionDetails);
    if (setup?.answerDeadline !== undefined || setup?.deadlineAction) await this.updateEvent(eventId, { answerDeadline: setup.answerDeadline ?? null, deadlineAction: setup.deadlineAction });
  },

  async setOptionDetails(eventId, details) {
    const { error } = await getSupabase().rpc('set_option_details', {
      p_event_id: eventId,
      p_details: details.map((d) => ({ date: d.date, start_time: d.startTime ?? null, end_date: d.endDate ?? null })),
    });
    fail(error);
  },

  async setRsvp(eventId, attending) {
    const userId = await requireUserId();
    const { error } = await getSupabase()
      .from('event_members')
      .update({ status: attending ? 'attending' : 'declined', responded_at: new Date().toISOString() })
      .eq('event_id', eventId)
      .eq('user_id', userId);
    fail(error);
  },

  async deleteEvent(eventId) {
    // RLS lets only the owner delete; zero rows means not allowed. Everything on it goes too.
    const { data, error } = await getSupabase().from('events').delete().eq('id', eventId).select('id');
    fail(error);
    if (!data?.length) throw new Error('Bare den som laget arrangementet kan slette det');
  },

  async cancelEvent(eventId) {
    const { error } = await getSupabase().from('events').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', eventId);
    fail(error);
  },

  subscribeToEvent(eventId, onChange) {
    const sb = getSupabase();
    const channel = sb
      .channel(uniqueTopic(`event:${eventId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_members', filter: `event_id=eq.${eventId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_availability' }, onChange)
      .subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  },

  async createEventSeries(eventId, config) {
    const { data, error } = await getSupabase().rpc('create_event_series', { p_event_id: eventId, config: seriesPatchJson(config) });
    fail(error);
    return data as string;
  },

  async setSeriesPeople(seriesId, people) {
    const { error } = await getSupabase().rpc('set_series_people', {
      p_series_id: seriesId,
      p_cohost_ids: people.cohostIds,
      p_reserved_ids: people.reservedIds,
      p_max: people.maxParticipants,
    });
    fail(error);
  },

  async getSeriesPeople(seriesId) {
    const sb = getSupabase();
    const [series, reserved] = await Promise.all([
      sb.from('event_series').select('cohost_ids, max_participants').eq('id', seriesId).single(),
      sb.from('event_series_reserved').select('user_id').eq('series_id', seriesId),
    ]);
    fail(series.error);
    fail(reserved.error);
    return {
      cohostIds: (series.data?.cohost_ids as string[] | null) ?? [],
      reservedIds: (reserved.data ?? []).map((r) => r.user_id as string),
      maxParticipants: (series.data?.max_participants as number | null) ?? null,
    };
  },

  async remindPending(eventId) {
    const { data, error } = await getSupabase().rpc('remind_pending', { p_event_id: eventId });
    fail(error);
    return toRemindResult(data as RemindRow);
  },

  async getEventPeopleStatus(eventId) {
    const { data, error } = await getSupabase().rpc('event_people_status', { p_event_id: eventId });
    fail(error);
    return (data as { member_id: string; gets_push: boolean; asked_at: string | null; has_app?: boolean }[]).map((s) => ({ memberId: s.member_id, getsPush: s.gets_push, hasApp: s.has_app === true, askedAt: s.asked_at }));
  },

  async askToInvite(memberId) {
    const { error } = await getSupabase().rpc('ask_to_invite', { p_member_id: memberId });
    fail(error);
  },

  async announceFreePlaces(eventId, body, memberIds) {
    const { data, error } = await getSupabase().rpc('announce_free_places', { p_event_id: eventId, p_body: body, p_member_ids: memberIds });
    fail(error);
    return data as number;
  },

  async addEventMembers(eventId, userIds) {
    if (!userIds.length) return 0;
    const { data, error } = await getSupabase().rpc('add_event_members', { p_event_id: eventId, p_user_ids: userIds });
    fail(error);
    return data as number;
  },

  async addEventGuests(eventId, names, guests = []) {
    if (!names.length && !guests.length) return [];
    const { data, error } = await getSupabase().rpc('add_event_guests', { p_event_id: eventId, p_guest_ids: guests.map((g) => g.guestId), p_names: names });
    fail(error);
    return (data as { guest_id: string; name: string; token: string }[]).map((g) => ({ guestId: g.guest_id, name: g.name, token: g.token }));
  },

  async getMyInviteLink(eventId) {
    const { data, error } = await getSupabase().rpc('my_invite_link', { p_event_id: eventId });
    fail(error);
    return data as string;
  },

  async markEventOpened(eventId) {
    const { error } = await getSupabase().rpc('mark_event_opened', { p_event_id: eventId });
    fail(error);
  },

  async removeEventMember(memberId) {
    const { error } = await getSupabase().rpc('remove_event_member', { p_member_id: memberId });
    fail(error);
  },

  async setMemberAnswer(memberId, status) {
    const { data, error } = await getSupabase().rpc('set_member_answer', { p_member_id: memberId, p_status: status });
    fail(error);
    return data as InviteStatus;
  },

  async renameGuest(memberId, name) {
    const { error } = await getSupabase().rpc('rename_guest', { p_member_id: memberId, p_name: name });
    fail(error);
  },

  async setMemberPaysShare(memberId, paysShare) {
    const { error } = await getSupabase().from('event_members').update({ pays_share: paysShare }).eq('id', memberId);
    fail(error);
  },

  async getEventPeople(eventId) {
    const sb = getSupabase();
    const [members, reserved] = await Promise.all([
      sb.from('event_members').select('user_id').eq('event_id', eventId).eq('is_cohost', true),
      sb.from('event_reserved_seats').select('user_id').eq('event_id', eventId),
    ]);
    fail(members.error);
    fail(reserved.error);
    return {
      cohostIds: (members.data ?? []).map((m) => m.user_id as string).filter(Boolean),
      reservedIds: (reserved.data ?? []).map((r) => r.user_id as string),
    };
  },

  async setEventPeople(eventId, people) {
    const { error } = await getSupabase().rpc('set_event_people', { p_event_id: eventId, p_cohost_ids: people.cohostIds, p_reserved_ids: people.reservedIds });
    fail(error);
  },

  async setSeriesCover(seriesId, coverImageUrl, eventId) {
    const url = isLocalUri(coverImageUrl) ? await uploadCover(await requireUserId(), coverImageUrl) : coverImageUrl;
    const { error } = await getSupabase().rpc('set_series_cover', { p_series_id: seriesId, p_url: url, p_event_id: eventId });
    fail(error);
  },

  async skipSeriesDate(seriesId, date, skip) {
    const { error } = await getSupabase().rpc('skip_series_date', { p_series_id: seriesId, p_date: date, p_skip: skip });
    fail(error);
  },

  async endSeriesFrom(seriesId, date) {
    const { error } = await getSupabase().rpc('update_event_series', { p_series_id: seriesId, patch: { end_date: addDays(date, -1) } });
    fail(error);
  },

  async setSeriesBasics(seriesId, b) {
    const { error } = await getSupabase().rpc('set_series_basics', {
      p_series_id: seriesId,
      p: { title: b.title, time_hint: b.timeHint, start_time: b.startTime ?? '', duration_minutes: b.durationMinutes ?? '', location_name: b.locationName ?? '', location_address: b.locationAddress ?? '', description: b.description ?? '' },
    });
    fail(error);
  },

  async updateEventSeries(seriesId, patch) {
    const { error } = await getSupabase().rpc('update_event_series', { p_series_id: seriesId, patch: seriesPatchJson(patch) });
    fail(error);
  },

  async listEventMessages(eventId) {
    const { data, error } = await getSupabase().rpc('list_event_messages', { p_event_id: eventId });
    fail(error);
    type Row = { id: string; body: string; created_at: string; author_id: string | null; author_name: string | null; author_avatar: string | null; seen_count: number | null; recipient_count: number | null; kind: EventMessage['kind'] };
    return (data as Row[]).map<EventMessage>((m) => ({
      id: m.id,
      body: m.body,
      createdAt: m.created_at,
      author: { id: m.author_id ?? '', name: m.author_name || 'Arrangøren', avatarUrl: m.author_avatar },
      seenCount: m.seen_count,
      recipientCount: m.recipient_count,
      kind: m.kind ?? null,
    }));
  },

  async postEventMessage(eventId, body) {
    const { error } = await getSupabase().rpc('post_event_message', { p_event_id: eventId, p_body: body });
    fail(error);
  },

  async markEventMessagesSeen(eventId) {
    await getSupabase().rpc('mark_event_messages_seen', { p_event_id: eventId });
  },

  async addEventPhotos(eventId, uris) {
    const userId = await requireUserId();
    for (const uri of uris) {
      const url = await uploadImage('covers', userId, uri);
      const { error } = await getSupabase().from('event_images').insert({ event_id: eventId, url, kind: 'memory', uploaded_by: userId });
      fail(error);
    }
  },

  async createDateClearance(input) {
    const userId = await requireUserId();
    const d = input.draft;
    const cover = isLocalUri(d.coverImageUrl) ? await uploadCover(userId, d.coverImageUrl) : d.coverImageUrl;
    const draft: ClearanceDraft = { ...d, coverImageUrl: cover };
    const { data, error } = await getSupabase().rpc('create_date_clearance', {
      p: {
        key_user_id: input.keyUserId ?? null,
        key_name: input.keyName.trim(),
        title: d.title.trim(),
        category: d.category,
        cover_image_url: cover,
        time_hint: d.timeHint,
        start_time: d.startTime ?? null,
        place_name: d.location?.name ?? null,
        note: input.note?.trim() || null,
        dates: input.dates,
        draft,
      },
    });
    fail(error);
    return data as { id: string; token: string };
  },

  async listDateClearances() {
    const userId = await requireUserId();
    const { data, error } = await getSupabase()
      .from('date_clearances')
      .select(CLEARANCE_SELECT)
      .eq('organizer_id', userId)
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false })
      .limit(30);
    fail(error);
    return ((data ?? []) as unknown as ClearanceRow[]).map(toClearance);
  },

  async getDateClearance(id) {
    const { data, error } = await getSupabase().from('date_clearances').select(CLEARANCE_SELECT).eq('id', id).maybeSingle();
    fail(error);
    return data ? toClearance(data as unknown as ClearanceRow) : null;
  },

  async getClearanceByToken(token) {
    const { data, error } = await getSupabase().rpc('get_date_clearance', { p_token: token });
    fail(error);
    if (!data) return null;
    const category = (data.category as CategoryId) ?? 'hangout';
    return {
      token,
      title: data.title,
      category,
      coverImageUrl: data.cover_image_url ? coverUrl(data.cover_image_url) : defaultCover(category),
      timeHint: data.time_hint ?? 'evening',
      startTime: toTime(data.start_time),
      placeName: data.place_name,
      note: data.note,
      keyName: data.key_name,
      status: data.status,
      reply: data.reply,
      organizer: { name: data.organizer?.name ?? 'Arrangøren', avatarUrl: data.organizer?.avatar_url ?? null },
      days: data.days ?? [],
    };
  },

  async answerDateClearance(token, okDates, reply) {
    const { error } = await getSupabase().rpc('answer_date_clearance', { p_token: token, p_ok_dates: okDates, p_reply: reply?.trim() || null });
    fail(error);
  },

  async finishDateClearance(id, eventIds) {
    const { error } = await getSupabase().rpc('finish_date_clearance', { p_id: id, p_event_ids: eventIds });
    fail(error);
  },

  async cancelDateClearance(id) {
    const { error } = await getSupabase().rpc('cancel_date_clearance', { p_id: id });
    fail(error);
  },

  async listVenues(activityType) {
    const { data, error } = await getSupabase().from('activity_venues').select('id, activity_type, name, capacity').eq('activity_type', activityType).order('name');
    fail(error);
    return (data ?? []).map((v) => ({ id: v.id, activityType: v.activity_type, name: v.name, capacity: v.capacity }));
  },

  async saveVenue(venue) {
    const sb = getSupabase();
    const row = { activity_type: venue.activityType, name: venue.name.trim(), capacity: venue.capacity ?? null };
    let id = venue.id;
    if (!id) {
      const { data: same } = await sb.from('activity_venues').select('id, name').eq('activity_type', venue.activityType);
      id = (same ?? []).find((v) => v.name.trim().toLowerCase() === row.name.toLowerCase())?.id;
    }
    const { data, error } = id
      ? await sb.from('activity_venues').update(row).eq('id', id).select('id, activity_type, name, capacity').single()
      : await sb.from('activity_venues').insert(row).select('id, activity_type, name, capacity').single();
    fail(error);
    return { id: data!.id, activityType: data!.activity_type, name: data!.name, capacity: data!.capacity };
  },

  async deleteVenue(id) {
    const { error } = await getSupabase().from('activity_venues').delete().eq('id', id);
    fail(error);
  },

  async createRoleRequest(input) {
    const { data, error } = await getSupabase().rpc('create_role_request', {
      p: {
        activity_type: input.activityType,
        role_key: input.roleKey,
        role_label: input.roleLabel,
        title: input.title.trim(),
        time_hint: input.timeHint,
        start_time: input.startTime ?? null,
        place_name: input.placeName ?? null,
        note: input.note?.trim() || null,
        mode: input.mode,
        dates: input.dates.map((d) => ({ date: d.date, event_id: d.eventId, invite_now: d.inviteNow ?? true })),
        candidates: input.candidates.map((c) => ({ user_id: c.userId ?? null, name: c.name.trim() })),
      },
    });
    fail(error);
    return toCreatedRequest(data);
  },

  async listRoleRequests() {
    const userId = await requireUserId();
    const { data, error } = await getSupabase()
      .from('role_requests')
      .select(ROLE_REQUEST_SELECT)
      .eq('organizer_id', userId)
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(30);
    fail(error);
    return ((data ?? []) as unknown as RoleRequestRow[]).map(toRoleRequest);
  },

  async getRoleRequest(id) {
    const { data, error } = await getSupabase().from('role_requests').select(ROLE_REQUEST_SELECT).eq('id', id).maybeSingle();
    fail(error);
    return data ? toRoleRequest(data as unknown as RoleRequestRow) : null;
  },

  async getRoleRequestByToken(token) {
    const { data, error } = await getSupabase().rpc('get_role_request', { p_token: token });
    fail(error);
    if (!data) return null;
    return {
      token,
      activityType: data.activity_type,
      roleLabel: data.role_label,
      title: data.title,
      timeHint: data.time_hint ?? 'evening',
      startTime: toTime(data.start_time),
      placeName: data.place_name,
      note: data.note,
      name: data.name,
      reply: data.reply,
      answeredAt: data.answered_at,
      organizer: { name: data.organizer?.name ?? 'Arrangøren', avatarUrl: data.organizer?.avatar_url ?? null },
      dates: (data.dates ?? []).map(
        (d: { id: string; date: string; answer: boolean | null; mine: boolean; taken: boolean; cancelled: boolean; theme?: string | null; event_id?: string | null }) => ({
          id: d.id,
          date: d.date,
          answer: d.answer,
          mine: d.mine,
          taken: d.taken,
          cancelled: d.cancelled,
          theme: d.theme ?? null,
          eventId: d.event_id ?? null,
        }),
      ),
    };
  },

  async answerRoleRequest(token, answers, reply) {
    const { error } = await getSupabase().rpc('answer_role_request', { p_token: token, p_answers: answers, p_reply: reply?.trim() || null });
    fail(error);
  },

  async assignRole(dateId, candidateId) {
    const { error } = await getSupabase().rpc('assign_role', { p_date_id: dateId, p_candidate_id: candidateId });
    fail(error);
  },

  async addRoleCandidates(requestId, candidates, dateIds) {
    const { data, error } = await getSupabase().rpc('add_role_candidates', {
      p_request_id: requestId,
      p_candidates: candidates.map((c) => ({ user_id: c.userId ?? null, name: c.name.trim() })),
      p_date_ids: dateIds,
    });
    fail(error);
    return toCreatedRequest(data);
  },

  async cancelRoleRequest(id) {
    const { error } = await getSupabase().rpc('cancel_role_request', { p_id: id });
    fail(error);
  },

  async setActivityTheme(eventId, theme) {
    const { error } = await getSupabase().rpc('set_activity_theme', { p_event_id: eventId, p_theme: theme?.trim() || null });
    fail(error);
  },

  async setRoleCover(eventId, uri) {
    const url = isLocalUri(uri) ? await uploadCover(await requireUserId(), uri) : uri;
    const { error } = await getSupabase().rpc('set_role_cover', { p_event_id: eventId, p_url: url });
    fail(error);
  },

  async setActivityDetails(eventId, type, details, bring) {
    const { error } = await getSupabase().rpc('set_activity_details', { p_event_id: eventId, p_type: type, p_details: details, p_bring: bring?.length ? bring : null });
    fail(error);
  },

  async saveEventDetails(eventId, patch) {
    const { error } = await getSupabase().rpc('save_event_details', { p_event_id: eventId, p_patch: patch });
    fail(error);
  },

  async changeActivity(eventId, type, details, category, bring) {
    const { error } = await getSupabase().rpc('change_activity', { p_event_id: eventId, p_type: type, p_details: details, p_category: category, p_bring: bring?.length ? bring : null });
    fail(error);
  },

  async getEventKit(ref) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { data, error } = await getSupabase().rpc('get_event_kit', { p_event_id: ref.eventId ?? null, p_token: ref.token ?? null, p_secret: secret });
    fail(error);
    return data ? toKit(data as KitRow) : null;
  },

  async kitSetDiet(ref, diet) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { error } = await getSupabase().rpc('kit_set_diet', { p_event_id: ref.eventId ?? null, p_diet: diet?.trim() || null, p_token: ref.token ?? null, p_secret: secret });
    fail(error);
  },

  async kitBring(ref, action, input) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { error } = await getSupabase().rpc('kit_bring', {
      p_event_id: ref.eventId ?? null, p_action: action, p_item_id: input.itemId ?? null, p_label: input.label?.trim() || null, p_token: ref.token ?? null, p_secret: secret,
    });
    fail(error);
  },

  async kitBringTake(ref, itemId, count) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { error } = await getSupabase().rpc('kit_bring_take', { p_event_id: ref.eventId ?? null, p_item_id: itemId, p_count: count, p_token: ref.token ?? null, p_secret: secret });
    fail(error);
  },

  async kitBringAddItems(ref, items) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { data, error } = await getSupabase().rpc('kit_bring_add_items', {
      p_event_id: ref.eventId ?? null,
      p_items: items.map((i) => ({ label: i.label.trim(), note: i.note?.trim() || null, category: i.category ?? null, amount: i.amount ?? 1, unit: i.unit?.trim() || null, open: !!i.open, dish: i.dish?.trim() || null })),
      p_token: ref.token ?? null,
      p_secret: secret,
    });
    fail(error);
    return (data as number | null) ?? 0;
  },

  async kitBringSetOpen(itemId, open) {
    const { error } = await getSupabase().rpc('kit_bring_set_open', { p_item_id: itemId, p_open: open });
    fail(error);
  },

  async kitBringSetAmount(itemId, amount, unit) {
    const { error } = await getSupabase().rpc('kit_bring_set_amount', { p_item_id: itemId, p_amount: amount, p_unit: unit ?? null });
    fail(error);
  },

  async kitSetParty(ref, input) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { error } = await getSupabase().rpc('kit_set_party', {
      p_event_id: ref.eventId ?? null,
      p_adults: input.adults,
      p_children: input.children,
      p_with: input.withMemberIds,
      p_member_id: input.memberId ?? null,
      p_token: ref.token ?? null,
      p_secret: secret,
      p_names: input.names ?? null,
    });
    fail(error);
  },

  async kitInviteCompany(ref, who) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { data, error } = await getSupabase().rpc('kit_invite_company', {
      ...('invited' in who ? { p_invited: who.invited } : { p_name: who.name.trim(), p_member_id: who.memberId ?? null }),
      p_event_id: ref.eventId ?? null,
      p_token: ref.token ?? null,
      p_secret: secret,
    });
    fail(error);
    return data as string;
  },

  async kitBringAsk(itemId, memberIds, note) {
    const { error } = await getSupabase().rpc('kit_bring_ask', { p_item_id: itemId, p_member_ids: memberIds, p_note: note?.trim() || null });
    fail(error);
  },

  async kitBringCancelAsk(itemId, memberId) {
    const { error } = await getSupabase().rpc('kit_bring_cancel_ask', { p_item_id: itemId, p_member_id: memberId });
    fail(error);
  },

  async kitBringAnswer(ref, itemId, accept) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { error } = await getSupabase().rpc('kit_bring_answer', { p_item_id: itemId, p_accept: accept, p_token: ref.token ?? null, p_secret: secret });
    fail(error);
  },

  async kitBringGive(eventId, gifts) {
    const { data, error } = await getSupabase().rpc('kit_bring_give', { p_event_id: eventId, p_gifts: gifts.map((g) => ({ item_id: g.itemId, member_id: g.memberId, confirmed: !!g.confirmed })) });
    fail(error);
    const r = data as { given: number; skipped: string[] | null; unreached: string[] | null };
    return { given: r.given, skipped: r.skipped ?? [], unreached: r.unreached ?? [] };
  },

  async kitBringEdit(itemId, edit) {
    const { error } = await getSupabase().rpc('kit_bring_edit', {
      p_item_id: itemId,
      p_label: edit.label,
      p_note: edit.note,
      p_category: edit.category,
      p_amount: edit.open ? null : edit.amount,
      p_open: edit.open,
    });
    fail(error);
  },

  async kitBringNotify(itemId) {
    const { data, error } = await getSupabase().rpc('kit_bring_notify', { p_item_id: itemId });
    fail(error);
    return toRemindResult(data as RemindRow);
  },

  async kitTell(eventId) {
    const { data, error } = await getSupabase().rpc('kit_tell', { p_event_id: eventId });
    fail(error);
    return toRemindResult(data as RemindRow);
  },

  async askForExpenses(eventId) {
    const { data, error } = await getSupabase().rpc('ask_for_expenses', { p_event_id: eventId });
    fail(error);
    return toRemindResult(data as RemindRow);
  },

  async kitRemind(eventId) {
    const { data, error } = await getSupabase().rpc('kit_remind', { p_event_id: eventId });
    fail(error);
    return toRemindResult(data as RemindRow);
  },

  async kitSetRemind(eventId, on) {
    const { error } = await getSupabase().rpc('kit_set_remind', { p_event_id: eventId, p_on: on });
    fail(error);
  },

  async kitRide(ref, action, input) {
    const secret = ref.token ? await getGuestSecret() : null;
    const { error } = await getSupabase().rpc('kit_ride', {
      p_event_id: ref.eventId ?? null, p_action: action, p_ride_id: input.rideId ?? null, p_seats: input.seats ?? null, p_from: input.from?.trim() || null, p_token: ref.token ?? null, p_secret: secret,
    });
    fail(error);
  },

  async kitPokerSet(eventId, memberId, buyIns, cashOutOre) {
    const { error } = await getSupabase().rpc('kit_poker_set', { p_event_id: eventId, p_member_id: memberId, p_buy_ins: buyIns, p_cash_out_ore: cashOutOre ?? null });
    fail(error);
  },

  async setRoleTheme(token, dateId, theme) {
    const { error } = await getSupabase().rpc('set_role_theme', { p_token: token, p_date_id: dateId, p_theme: theme?.trim() || null });
    fail(error);
  },

  async listMyRoleRequests() {
    const { data, error } = await getSupabase().rpc('my_role_requests');
    fail(error);
    return ((data ?? []) as { token: string; title: string; role_label: string; organizer_name: string; open: number; mine: number }[]).map((r) => ({
      token: r.token,
      title: r.title,
      roleLabel: r.role_label,
      organizerName: r.organizer_name,
      open: r.open,
      mine: r.mine,
    }));
  },

  async getInvite(token) {
    const sb = getSupabase();
    const secret = await getGuestSecret();
    const { data, error } = await sb.rpc('get_invite', { p_token: token, p_guest_secret: secret });
    fail(error);
    if (!data || data.cancelled) return null;
    sb.rpc('mark_invite_opened', { p_token: token }).then(() => {}, () => {});
    const pricing = await sb.rpc('get_invite_price', { p_token: token }).then(
      ({ data: p }): InvitePricing | null =>
        p
          ? {
              price: p.price_ore !== null && p.price_mode ? { mode: p.price_mode, amountOre: p.price_ore } : null,
              maxParticipants: p.max_participants,
              placesTaken: p.places_taken,
              payingPlaces: p.paying_places,
              nonPayingPlaces: p.non_paying_places,
            }
          : null,
      () => null,
    );
    const activity = await sb.rpc('get_invite_activity', { p_token: token }).then(
      ({ data: a }): InviteView['activity'] =>
        a ? { activityType: a.activity_type, rolePlaces: a.role_places ?? 0, venueCapacity: a.venue_capacity ?? null, theme: a.theme ?? null, role: toActivityRole(a.role) } : null,
      () => null,
    );
    const attendees = await sb.rpc('get_invite_attendees', { p_token: token }).then(
      ({ data: a }): InviteView['attendees'] =>
        ((a ?? []) as { id: string; name: string; avatar_url: string | null; organizer: boolean }[]).map((p) => ({ id: p.id, name: p.name, avatarUrl: p.avatar_url, organizer: p.organizer })),
      () => [],
    );
    type PlanningRow = { answer_deadline: string | null; signup_until?: string | null; min_participants: number | null; min_reached: boolean; end_date: string | null; duration_minutes: number | null; options: { id: string; start_time: string | null; end_date: string | null }[]; maybe_option_ids: string[] };
    const planning = await sb.rpc('get_invite_planning', { p_token: token, p_guest_secret: secret }).then(
      ({ data: p }) => (p as PlanningRow | null) ?? null,
      () => null,
    );
    const e = data.event;
    const category = (e.category as CategoryId) ?? 'hangout';
    const optionExtra = new Map((planning?.options ?? []).map((o) => [o.id, o]));
    const view: InviteView = {
      token,
      event: {
        id: e.id,
        title: e.title,
        category,
        coverImageUrl: e.cover_image_url ? coverUrl(e.cover_image_url) : defaultCover(category),
        status: e.status,
        dateMode: e.date_mode,
        periodLabel: e.period_label,
        timeHint: e.time_hint,
        startTime: toTime(e.start_time),
        durationMinutes: planning?.duration_minutes ?? null,
        selectedDate: e.selected_date,
        location: e.location ? { name: e.location.name, address: e.location.address, detailsPending: e.location.details_pending } : null,
        description: e.description,
        options: ((e.options ?? []) as { id: string; date: string }[]).map((o) => ({
          id: o.id,
          date: o.date,
          startTime: toTime(optionExtra.get(o.id)?.start_time ?? null),
          endDate: optionExtra.get(o.id)?.end_date ?? null,
        })),
        answerDeadline: planning?.answer_deadline ?? null,
        signupUntil: planning?.signup_until ?? null,
        minParticipants: planning?.min_participants ?? null,
        minReached: !!planning?.min_reached,
        endDate: planning?.end_date ?? null,
        appRequired: !!e.app_required,
      },
      organizer: { id: data.organizer?.id ?? '', name: data.organizer?.name ?? 'Arrangøren', avatarUrl: data.organizer?.avatar_url ?? null, username: data.organizer?.username ?? null },
      personal: !!data.personal,
      claimable: !!data.claimable,
      groupId: e.group_id ?? null,
      invitedCount: data.invited_count ?? 0,
      respondents: (data.respondents ?? []).map((p: { id: string; name: string; avatar_url: string | null }) => ({ id: p.id, name: p.name, avatarUrl: p.avatar_url })),
      attendees,
      pricing,
      activity,
      myResponse: data.my_response
        ? {
            memberId: data.my_response.member_id,
            name: data.my_response.name,
            status: data.my_response.status,
            unavailableOptionIds: data.my_response.unavailable_option_ids ?? [],
            maybeOptionIds: planning?.maybe_option_ids ?? [],
          }
        : null,
    };
    return view;
  },

  async submitAvailability(token, input) {
    const secret = await getGuestSecret();
    const { data, error } = await getSupabase().rpc('submit_guest_response', {
      p_token: token,
      p_name: input.name,
      p_unavailable_option_ids: input.unavailableOptionIds,
      p_guest_secret: secret,
    });
    fail(error);
    if (data?.guest_secret) await setGuestSecret(data.guest_secret);
    if (input.name) await setGuestName(input.name);
    // «Helst ikke» after the answer (which starts from scratch).
    const maybe = await getSupabase().rpc('set_maybe_dates', { p_token: token, p_option_ids: input.maybeOptionIds ?? [], p_guest_secret: data?.guest_secret ?? secret });
    fail(maybe.error);
    void this.recordInviteChannel(token, 'answered');
  },

  async submitRsvp(token, attending, name) {
    const secret = await getGuestSecret();
    const { data, error } = await getSupabase().rpc('respond_rsvp', { p_token: token, p_attending: attending, p_name: name ?? null, p_guest_secret: secret });
    fail(error);
    if (data?.guest_secret) await setGuestSecret(data.guest_secret);
    if (name) await setGuestName(name);
    void this.recordInviteChannel(token, 'answered');
  },

  async joinPlan(token, name) {
    const secret = await getGuestSecret();
    const { data, error } = await getSupabase().rpc('join_plan', { p_token: token, p_name: name ?? null, p_guest_secret: secret });
    fail(error);
    if (data?.guest_secret) await setGuestSecret(data.guest_secret);
    if (name) await setGuestName(name);
  },

  async recordInviteChannel(token, kind, channel) {
    const used = kind === 'shared' ? (channel ?? null) : inviteChannelFor(token);
    if (!firstCount(token, kind, kind === 'shared' ? used : null)) return;
    await getSupabase()
      .rpc('record_invite_channel', { p_token: token, p_channel: used ?? 'unknown', p_kind: kind })
      .then(() => {}, () => {});
  },

  async recordPlanSteps(steps) {
    await getSupabase()
      .rpc('record_plan_steps', { p_steps: steps, p_place: Platform.OS === 'web' ? 'web' : 'app' })
      .then(() => {}, () => {});
  },

  async listGroups() {
    const meId = await currentUserId();
    const { data, error } = await getSupabase().from('groups').select(GROUP_SELECT).is('archived_at', null).order('last_activity_at', { ascending: false });
    fail(error);
    return (data as unknown as GroupRow[]).map((r) => toGroup(r, meId));
  },

  async getGroup(id) {
    const meId = await currentUserId();
    const { data, error } = await getSupabase().from('groups').select(GROUP_SELECT).eq('id', id).single();
    fail(error);
    return toGroup(data as unknown as GroupRow, meId);
  },

  async createGroup(input) {
    const userId = await requireUserId();
    const cover = input.coverImageUrl && isLocalUri(input.coverImageUrl) ? await uploadCover(userId, input.coverImageUrl) : input.coverImageUrl;
    const { data, error } = await getSupabase().rpc('create_group', {
      p_name: input.name.trim(),
      p_emoji: input.emoji ?? null,
      p_image_url: cover || null,
      p_description: input.description ?? null,
      p_user_ids: input.userIds,
      p_guest_ids: input.guestIds ?? [],
      p_guest_names: input.guestNames ?? [],
    });
    fail(error);
    return this.getGroup(data as string);
  },

  async updateGroup(id, patch) {
    const update: Record<string, unknown> = {};
    if (patch.name !== undefined) update.name = patch.name.trim();
    if (patch.emoji !== undefined) update.emoji = patch.emoji;
    if (patch.description !== undefined) update.description = patch.description?.trim() || null;
    if (patch.visibility !== undefined) update.visibility = patch.visibility;
    if (patch.coverImageUrl !== undefined) {
      update.image_url = isLocalUri(patch.coverImageUrl) ? await uploadCover(await requireUserId(), patch.coverImageUrl) : patch.coverImageUrl;
    }
    // RLS only lets owners/admins update; zero rows means not allowed.
    const { data, error } = await getSupabase().from('groups').update(update).eq('id', id).select('id');
    fail(error);
    if (!data?.length) throw new Error('Bare admin kan endre gjengen');
  },

  async listVisibleGroups(userId) {
    const { data, error } = await getSupabase().rpc('list_visible_groups', { p_user: userId });
    fail(error);
    type Row = { id: string; name: string; emoji: string | null; image_url: string | null; description: string | null; member_count: number; requested: boolean };
    return ((data ?? []) as Row[]).map<VisibleGroup>((g) => ({
      id: g.id,
      name: g.name,
      emoji: g.emoji,
      imageUrl: g.image_url ? coverUrl(g.image_url) : null,
      description: g.description,
      memberCount: Number(g.member_count) || 0,
      requested: !!g.requested,
    }));
  },

  async askToJoinGroup(groupId, ask) {
    const { error } = await getSupabase().rpc(ask ? 'request_join_group' : 'cancel_join_request', { p_group: groupId });
    if (error?.message.includes('group_not_found')) throw new Error('Du kan ikke spørre om å bli med i denne gjengen');
    fail(error);
  },

  async listGroupJoinRequests(groupId) {
    const { data, error } = await getSupabase().rpc('list_group_join_requests', { p_group: groupId });
    fail(error);
    type Row = { id: string; user_id: string; display_name: string; username: string | null; avatar_url: string | null; created_at: string };
    return ((data ?? []) as Row[]).map<GroupJoinRequest>((r) => ({
      id: r.id,
      person: { id: r.user_id, name: r.display_name, username: r.username, avatarUrl: r.avatar_url },
      createdAt: r.created_at,
    }));
  },

  async respondGroupJoinRequest(requestId, accept) {
    const { error } = await getSupabase().rpc('respond_join_request', { p_request: requestId, p_accept: accept });
    fail(error);
  },

  async addGroupMembers(groupId, input) {
    const { data, error } = await getSupabase().rpc('add_group_members', {
      p_group_id: groupId,
      p_user_ids: input.userIds ?? [],
      p_guest_ids: input.guestIds ?? [],
      p_guest_names: input.guestNames ?? [],
    });
    fail(error);
    return data as number;
  },

  async removeGroupMember(_groupId, memberId) {
    const { error } = await getSupabase().rpc('remove_group_member', { p_member_id: memberId });
    fail(error);
  },

  async setGroupMemberRole(_groupId, memberId, role) {
    const { error } = await getSupabase().rpc('set_group_member_role', { p_member_id: memberId, p_role: role });
    fail(error);
  },

  async leaveGroup(groupId) {
    const { error } = await getSupabase().rpc('leave_group', { p_group_id: groupId });
    fail(error);
  },

  async getGroupInviteToken(groupId) {
    const { data, error } = await getSupabase().rpc('get_group_invite_link', { p_group_id: groupId });
    fail(error);
    return data as string;
  },

  async getGroupInvite(token) {
    const { data, error } = await getSupabase().rpc('get_group_invite', { p_token: token });
    fail(error);
    if (!data) return null;
    type Mini = { id: string; name: string; avatar_url: string | null };
    const g = data.group;
    const view: GroupInviteView = {
      token,
      group: {
        id: g.id,
        name: g.name,
        emoji: g.emoji,
        description: g.description,
        coverImageUrl: g.image_url ? coverUrl(g.image_url) : defaultCover((g.default_category as CategoryId) ?? 'hangout'),
      },
      inviter: { id: data.inviter?.id ?? '', name: data.inviter?.name ?? 'Noen', avatarUrl: data.inviter?.avatar_url ?? null },
      memberCount: data.member_count ?? 0,
      members: ((data.members ?? []) as Mini[]).map((p) => ({ id: p.id, name: p.name, avatarUrl: p.avatar_url })),
      isMember: !!data.is_member,
    };
    return view;
  },

  async joinGroup(token) {
    const { data, error } = await getSupabase().rpc('join_group_via_invite', { p_token: token });
    fail(error);
    return data as string;
  },

  // --- People & friends ------------------------------------------------------

  async listRecentPeople() {
    const { data, error } = await getSupabase().rpc('list_recent_people', { p_limit: 40 });
    fail(error);
    return (data as PersonRow[]).map(fromPersonRow);
  },

  async listFriends() {
    const { data, error } = await getSupabase().rpc('list_friends');
    fail(error);
    return (data as (PersonRow & { since?: string | null })[]).map((r) => ({ ...fromPersonRow(r), since: r.since ?? null }));
  },

  async listInterest() {
    const { data, error } = await getSupabase().rpc('list_interest');
    fail(error);
    const r = data as { mine: Record<string, InterestStatus>; friends: (PersonRow & { item: string; status: InterestStatus })[] };
    const friends: CatalogInterest['friends'] = {};
    for (const f of r.friends) (friends[f.item] ??= []).push({ person: fromPersonRow(f), status: f.status });
    return { mine: r.mine, friends };
  },

  async setInterest(item, status) {
    const { error } = await getSupabase().rpc('set_interest', { p_item: item, p_status: status });
    fail(error);
  },

  async listDone() {
    const { data, error } = await getSupabase().rpc('list_done');
    fail(error);
    return data as DoneMarks;
  },

  async setDone(item, done) {
    const { error } = await getSupabase().rpc('set_done', { p_item: item, p_done: done });
    fail(error);
  },

  async listFriendRequests() {
    const { data, error } = await getSupabase().rpc('list_friend_requests');
    fail(error);
    type Row = PersonRow & { request_id: string; context: string | null; mutual_friends: number; created_at: string };
    return (data as Row[]).map((r) => ({ id: r.request_id, person: fromPersonRow(r), context: r.context, mutualFriends: r.mutual_friends, createdAt: r.created_at }));
  },

  async searchPeople(query) {
    const { data, error } = await getSupabase().rpc('search_people', { p_query: query, p_limit: 20 });
    fail(error);
    type Row = PersonRow & { friendship: FriendshipState; mutual_friends: number; mutual_groups: number };
    return (data as Row[]).map((r) => ({ ...fromPersonRow(r), username: r.username, friendship: r.friendship, mutualFriends: r.mutual_friends, mutualGroups: r.mutual_groups }));
  },

  async matchContacts(phones) {
    if (!phones.length) return [];
    const { data, error } = await getSupabase().rpc('match_contacts', { p_phones: phones.slice(0, 3000) });
    fail(error);
    type Row = PersonRow & { friendship: FriendshipState; mutual_friends: number; mutual_groups: number };
    return (data as Row[]).map((r) => ({ ...fromPersonRow(r), username: r.username, friendship: r.friendship, mutualFriends: r.mutual_friends, mutualGroups: r.mutual_groups }));
  },

  async getMyPhone() {
    const sb = getSupabase();
    const userId = (await sb.auth.getUser()).data.user?.id;
    if (!userId) return { phone: null, discoverable: true };
    const { data, error } = await sb.from('profile_phones').select('phone, discoverable').eq('user_id', userId).maybeSingle();
    fail(error);
    return { phone: data?.phone ?? null, discoverable: data?.discoverable ?? true };
  },

  async setMyPhone({ phone, discoverable }) {
    const sb = getSupabase();
    const userId = (await sb.auth.getUser()).data.user?.id;
    if (!userId) throw new Error('Du må være logget inn');
    const { error } = phone
      ? await sb.from('profile_phones').upsert({ user_id: userId, phone, discoverable, updated_at: new Date().toISOString() })
      : await sb.from('profile_phones').delete().eq('user_id', userId);
    fail(error);
  },

  async peopleYouMayKnow() {
    const { data, error } = await getSupabase().rpc('people_you_may_know', { p_limit: 10 });
    fail(error);
    type Row = PersonRow & { context: string | null; mutual_friends: number };
    return (data as Row[]).map((r) => ({ ...fromPersonRow(r), username: r.username, friendship: 'none' as const, mutualFriends: r.mutual_friends, mutualGroups: 0, context: r.context }));
  },

  async getPublicProfile(by) {
    const { data, error } = await getSupabase().rpc('get_public_profile', 'userId' in by ? { p_user: by.userId } : { p_username: by.username });
    fail(error);
    if (!data) return null;
    type Mini = { id: string; name: string; avatar_url: string | null; emoji?: string | null; image_url?: string | null };
    const profile: PublicProfile = {
      person: { id: data.id, name: data.display_name, username: data.username, avatarUrl: data.avatar_url },
      bio: data.bio,
      friendship: data.friendship,
      requestId: data.request_id,
      context: data.context,
      friendCount: data.friend_count,
      groupCount: data.group_count,
      mutualFriends: (data.mutual_friends as Mini[]).map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatar_url })),
      mutualFriendCount: data.mutual_friend_count ?? 0,
      mutualGroups: (data.mutual_groups as Mini[]).map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, imageUrl: g.image_url ? coverUrl(g.image_url) : g.image_url })),
    };
    return profile;
  },

  async sendFriendRequest(userId) {
    const { data, error } = await getSupabase().rpc('send_friend_request', { p_user: userId });
    fail(error);
    return data as FriendshipState;
  },

  async respondFriendRequest(requestId, accept) {
    const { error } = await getSupabase().rpc('respond_friend_request', { p_request_id: requestId, p_accept: accept });
    fail(error);
  },

  async removeFriend(userId) {
    const { error } = await getSupabase().rpc('remove_friend', { p_user: userId });
    fail(error);
  },

  subscribeToFriends(onChange) {
    const sb = getSupabase();
    // RLS limits realtime rows to friendships the user is part of.
    const channel = sb.channel(uniqueTopic('friendships')).on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, onChange).subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  },

  async blockUser(userId) {
    const { error } = await getSupabase().rpc('block_user', { p_user: userId });
    fail(error);
  },

  async unblockUser(userId) {
    const { error } = await getSupabase().rpc('unblock_user', { p_user: userId });
    fail(error);
  },

  async listBlocked() {
    const { data, error } = await getSupabase().rpc('list_blocked');
    fail(error);
    return (data as PersonRow[]).map(fromPersonRow);
  },

  async report(input) {
    const { error } = await getSupabase().rpc('report_content', {
      p_reason: input.reason,
      p_details: input.details ?? null,
      p_user: input.userId ?? null,
      p_event: input.eventId ?? null,
      p_group: input.groupId ?? null,
      p_message: input.chatMessageId ?? null,
    });
    fail(error);
  },

  async getFriendshipStates(userIds) {
    if (!userIds.length) return [];
    const { data, error } = await getSupabase().rpc('friendship_states', { p_user_ids: userIds });
    fail(error);
    return (data as { id: string; state: FriendshipState; request_id: string | null }[]).map((r) => ({ userId: r.id, state: r.state, requestId: r.request_id }));
  },

  async suggestInvitees(category, title) {
    const { data, error } = await getSupabase().rpc('suggest_invitees', { p_category: category ?? null, p_title: title ?? null });
    fail(error);
    type Row = { id: string; name: string; username: string; avatar_url: string | null; times: number };
    return { groupId: data.group_id ?? null, people: (data.people as Row[]).map((p) => ({ id: p.id, name: p.name, username: p.username, avatarUrl: p.avatar_url, times: p.times })) };
  },

  async listNotifications() {
    const { data, error } = await getSupabase()
      .from('notifications')
      .select('id, type, title, body, data, created_at, read_at, actor:profiles!notifications_actor_id_fkey(id, display_name, avatar_url)')
      // What is written in a chat is a push, and stands in «Chat».
      .or('data->>kind.is.null,data->>kind.neq.chat')
      .order('created_at', { ascending: false })
      .limit(50);
    fail(error);
    type Row = { id: string; type: AppNotification['type']; title: string; body: string | null; data: { url?: string; kind?: string } | null; created_at: string; read_at: string | null; actor: ProfileRow | null };
    return (data as unknown as Row[]).map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      url: n.data?.url ?? null,
      kind: n.data?.kind ?? null,
      actor: n.actor ? toPerson(n.actor) : null,
      createdAt: n.created_at,
      readAt: n.read_at,
    }));
  },

  async markNotificationsRead() {
    const userId = await requireUserId();
    await getSupabase().from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', userId).is('read_at', null);
  },

  async getNotificationPreferences() {
    const userId = await requireUserId();
    const { data } = await getSupabase().from('notification_preferences').select('*').eq('user_id', userId).maybeSingle();
    const p: NotificationPreferences = {
      responses: data?.responses ?? true,
      yesResponses: data?.yes_responses ?? true,
      messages: data?.messages ?? true,
      reminders: data?.reminders ?? true,
      groupNudges: data?.group_nudges ?? true,
    };
    return p;
  },

  async setNotificationPreferences(p) {
    const userId = await requireUserId();
    const { error } = await getSupabase()
      .from('notification_preferences')
      .update({ responses: p.responses, yes_responses: p.yesResponses, messages: p.messages, reminders: p.reminders, group_nudges: p.groupNudges, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
    fail(error);
  },

  async registerPushToken(token, platform) {
    // Through a function: a phone that was used by another account before is taken over (row security stops that here).
    const { error } = await getSupabase().rpc('register_push_token', {
      p_token: token,
      p_platform: platform,
      // This app takes the number off the icon again (useIconBadge.ios.ts), so a push may bring one.
      p_keeps_badge: platform === 'ios',
    });
    fail(error);
    await AsyncStorage.setItem(PUSH_TOKEN_KEY, token).catch(() => {});
  },

  async webPushKey() {
    const { data, error } = await getSupabase().rpc('web_push_public_key');
    fail(error);
    return (data as string | null) ?? null;
  },

  async registerWebPush({ endpoint, p256dh, auth }) {
    const { error } = await getSupabase().rpc('register_web_push', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth });
    fail(error);
  },

  async unregisterWebPush(endpoint) {
    const { error } = await getSupabase().rpc('unregister_web_push', { p_endpoint: endpoint });
    fail(error);
  },

  async unregisterPushToken() {
    if (Platform.OS === 'web') {
      const here = await browserAddress();
      // Also without a connection: then the address answers «gone», and push-dispatch takes it out.
      try {
        if (here) await this.unregisterWebPush(here.endpoint);
      } finally {
        await signOffBrowser();
      }
      return;
    }
    const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY).catch(() => null);
    if (!token) return;
    const { error } = await getSupabase().from('push_tokens').delete().eq('token', token);
    fail(error);
    await AsyncStorage.removeItem(PUSH_TOKEN_KEY).catch(() => {});
  },

  async canGetPush() {
    const { data, error } = await getSupabase().rpc('can_i_get_push');
    fail(error);
    return data as boolean;
  },

  async isAppOwner() {
    const { data, error } = await getSupabase().rpc('is_app_owner');
    fail(error);
    return data === true;
  },

  async getOwnerStats(withoutMe) {
    const [{ data, error }, more] = await Promise.all([getSupabase().rpc('owner_stats', { p_without_me: withoutMe }), getSupabase().rpc('owner_stats_more')]);
    fail(error);
    if (!data) return null;
    return { ...(data as Omit<OwnerStats, 'planSteps' | 'browsers'>), planSteps: null, browsers: 0, ...(more.data as Partial<OwnerStats> | null) };
  },

  async listSponsored(placement, category) {
    let q = getSupabase().from('sponsored_placements').select('id, placement, sponsor_name, title, body, image_url, cta_label, cta_url').eq('placement', placement);
    if (category) q = q.or(`category.is.null,category.eq.${category}`);
    const { data } = await q.limit(3);
    return (data ?? []).map((s) => ({
      id: s.id,
      placement: s.placement,
      sponsorName: s.sponsor_name,
      title: s.title,
      body: s.body,
      imageUrl: s.image_url,
      ctaLabel: s.cta_label,
      ctaUrl: s.cta_url,
    }));
  },

  async exportMyData() {
    const me = await this.getMe();
    const [events, groups, notifications, phone] = await Promise.all([this.listEvents(), this.listGroups(), this.listNotifications(), this.getMyPhone()]);
    // What I have answered on holidays: weeks, wishes and budget are mine alone.
    const holidays = await Promise.all(
      events.filter((e) => e.activityType === 'trip').map(async (e) => ({ eventId: e.id, answers: (await this.getTrip({ eventId: e.id }).catch(() => null))?.me ?? null })),
    );
    const chatMessages = me ? await myChatMessages(me.id) : [];
    return JSON.stringify({ exportedAt: new Date().toISOString(), profile: me, phone, events, groups, notifications, holidays, chatMessages }, null, 2);
  },
};
