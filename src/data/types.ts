import type { OwnPart } from '@/lib/activities';
import type { TicketCounts, TicketRow } from '@/lib/cinema';
import type { FestivalPlan, FestivalTableChoice, FestivalWish } from '@/lib/festival';
import type { FestivalSignup, OrderAnswer } from '@/lib/festivalSignup';
import type { PaymentBreakdown, SplitBy } from '@/lib/payments';
import type { PlanStep } from '@/lib/planSteps';
import type { Price } from '@/lib/price';
import type { RepeatConfig } from '@/lib/recurrence';
import type { TripKind, TripLength, TripLinkKind, TripPhase } from '@/lib/trip';

/**
 * Domain models. Screens and components only ever see these types —
 * never raw database rows — so the backend can evolve independently.
 */

export type EventStatus = 'draft' | 'polling' | 'date_selected' | 'confirmed' | 'completed' | 'cancelled';
/** `waitlisted`: wants to come, but the event is full — moves up automatically when a place frees. */
export type InviteStatus = 'invited' | 'opened' | 'responded' | 'attending' | 'declined' | 'waitlisted';
export type DateMode = 'fixed' | 'poll' | 'undecided';
/** `evening` = "Etter kl. 18". `exact` uses `startTime`. */
export type TimeHint = 'any' | 'daytime' | 'evening' | 'exact';
export type Tier = 'free' | 'plus';
export type CategoryId =
  | 'beach' | 'sauna' | 'games' | 'quiz' | 'movie' | 'gaming' | 'brunch' | 'dinner' | 'sport' | 'ski'
  | 'travel' | 'outdoor' | 'cabin' | 'birthday' | 'christmas' | 'party' | 'concert' | 'family' | 'hangout';

/** ISO calendar date, `YYYY-MM-DD`. Dates are kept timezone-free on purpose. */
export type ISODate = string;

/** Who can find you in search and open your profile. Visible fields are always just photo, name and @username. */
export type Discoverability = 'everyone' | 'friends_of_friends' | 'nobody';

/** Friendship as seen from the current user. */
export type FriendshipState = 'self' | 'none' | 'outgoing' | 'incoming' | 'friends' | 'anonymous';

export type ReportReason = 'spam' | 'harassment' | 'inappropriate' | 'child_safety' | 'other';

/** What is being reported: a person, an event or a group (at least one). */
export interface ReportInput {
  reason: ReportReason;
  details?: string;
  userId?: string;
  eventId?: string;
  groupId?: string;
  chatMessageId?: string;
}

/** Your friendship with one person; requestId is set for an incoming request. */
export interface FriendshipInfo {
  userId: string;
  state: FriendshipState;
  requestId?: string | null;
}

export interface Person {
  /** User id for people with an account, guest id for guests. */
  id: string;
  name: string;
  avatarUrl?: string | null;
  username?: string | null;
  /** No account yet. */
  isGuest?: boolean;
}

/** «Interessert» or «Jeg skal» on a festival or a concert in Oppdag. */
export type InterestStatus = 'interested' | 'going';
export interface FriendInterest {
  person: Person;
  status: InterestStatus;
}
/** By the id in the lists in Oppdag. Only friends see each other's. */
export interface CatalogInterest {
  mine: Record<string, InterestStatus>;
  friends: Record<string, FriendInterest[]>;
}

/** What you have ticked in Oppdag yourself, by the key in lib/done.ts: done, or not done after all. Nobody else sees it. */
export type DoneMarks = Record<string, { done: boolean; at: string }>;

/** A friend. `since` is when you became friends (from list_friends). */
export type Friend = Person & { since?: string | null };

export interface Profile extends Person {
  username: string;
  /** Private — only ever shown to the owner. */
  email?: string | null;
  bio?: string | null;
  discoverability: Discoverability;
  /** False until they've confirmed name/@username once (OAuth sign-ups). */
  onboarded: boolean;
  tier: Tier;
}

/** Your own phone number. Private: only used so people who have it in their contacts can find you. */
export interface MyPhone {
  /** E.164, e.g. +4791234567. */
  phone: string | null;
  discoverable: boolean;
}

/** A person in search results or suggestions. */
export interface PersonResult extends Person {
  username: string;
  friendship: FriendshipState;
  mutualFriends: number;
  mutualGroups: number;
  /** "Dere var sammen på Kortkveld hos Thomas" */
  context?: string | null;
}

export interface FriendRequest {
  id: string;
  person: Person;
  context?: string | null;
  mutualFriends: number;
  createdAt: string;
}

export interface PublicProfile {
  person: Person & { username: string };
  bio?: string | null;
  friendship: FriendshipState;
  /** Set when they've sent you a request you can accept. */
  requestId?: string | null;
  context?: string | null;
  /** Own profile only. */
  friendCount?: number | null;
  groupCount?: number | null;
  mutualFriends: Person[];
  mutualFriendCount: number;
  /** Only groups you are in too. */
  mutualGroups: { id: string; name: string; emoji?: string | null; imageUrl?: string | null }[];
}

export interface UsernameCheck {
  normalized: string;
  available: boolean;
  reason: 'taken' | 'too_short' | 'too_long' | 'invalid_chars' | 'invalid_dots' | 'reserved' | 'blocked' | null;
  suggestions: string[];
}

export interface SignUpInput {
  displayName: string;
  username: string;
  email: string;
}

/** What moved over when a guest's history was linked to their new account. */
export interface ClaimResult {
  events: number;
  groups: number;
}

/** Based only on the organizer's own history in the app. */
export interface InviteSuggestion {
  groupId: string | null;
  people: (Person & { times: number })[];
}

export interface DateOption {
  id: string;
  date: ISODate;
  /** This option's own time («lør kl. 18»); null: the event's time. */
  startTime?: string | null;
  /** Last day when the option is several days («helgen 16.–18. jan»). */
  endDate?: ISODate | null;
}

/** Time and last day for one date option, set by the organizer. */
export interface OptionDetail {
  date: ISODate;
  startTime?: string | null;
  endDate?: ISODate | null;
}

/** lock: the best date is locked at the deadline · notify: the organizer is asked. */
export type DeadlineAction = 'lock' | 'notify';

export interface EventMember {
  id: string;
  person: Person;
  /** Set when the member has an account. */
  userId?: string | null;
  role: 'organizer' | 'guest';
  status: InviteStatus;
  /** Options this member has marked as "kan ikke". */
  unavailableOptionIds: string[];
  /** Options marked «helst ikke»: a soft no that breaks ties. */
  maybeOptionIds?: string[];
  respondedAt?: string | null;
  /** Medarrangør: can do what the organizer does. */
  isCohost?: boolean;
  /** Place in the waiting list (earliest first). */
  waitlistedAt?: string | null;
  /** False: has a place but doesn't share the cost (e.g. the sauna master). */
  paysShare?: boolean;
  /** First name of the organizer who set this answer («Satt av Pål»); cleared when they answer themselves. */
  answerSetBy?: string | null;
  /** Those who come together share this («Hvem kommer»). Null: on their own. */
  household?: string | null;
  /** Adults and children they bring, without an invitation of their own: the same on everyone in the household (lib/headcount.ts). */
  extraAdults?: number;
  children?: number;
  /** Those of them who have a name. */
  partyNames?: string[];
  /** The account that invited them, also when they answer through a link without an account. Null: not known. */
  invitedBy?: string | null;
  /** The participant (member id) who brings them along, also when the organizer wrote it down for them. */
  broughtBy?: string | null;
}

/** For the organizer side, per guest. */
export interface EventPersonStatus {
  memberId: string;
  /** A notification can reach their phone. */
  getsPush: boolean;
  /** Uses the app. When a notification doesn't reach them as well, notifications are off on their phone. */
  hasApp: boolean;
  /** When someone last asked them to invite («Be om å invitere»). */
  askedAt: string | null;
}

/** What «Minn på» did. The lists are member ids. */
export interface RemindResult {
  sent: number;
  withoutAccount: number;
  reached: string[];
  /** Reminded during the last 12 hours, so not again now. */
  recent: string[];
  /** Notifications don't reach them: the organizer sends the link. */
  unreached: string[];
}

export interface EventLocation {
  name: string;
  address?: string | null;
  detailsPending?: boolean;
}

/** The repetition an event belongs to ("Hver måned · Vi finner dato sammen"). */
export interface EventSeriesInfo extends RepeatConfig {
  id: string;
  status: 'active' | 'paused' | 'ended';
  /** For the dates ahead in the calendar (what every coming round gets). */
  organizerId?: string;
  anchorDate?: string;
  endDate?: string | null;
  title?: string;
  timeHint?: TimeHint;
  startTime?: string | null;
  locationName?: string | null;
  /** Dates the organizer cancelled ahead («Avlys denne datoen»). */
  skips?: string[];
}

export interface PlannerEvent {
  id: string;
  title: string;
  category: CategoryId;
  coverImageUrl: string;
  status: EventStatus;
  dateMode: DateMode;
  organizer: Person;
  groupId?: string | null;
  periodLabel?: string | null;
  timeHint: TimeHint;
  startTime?: string | null;
  /** How long it lasts from the start. Read it with lengthOf (lib/eventLength). */
  durationMinutes?: number | null;
  selectedDate?: ISODate | null;
  selectedOptionId?: string | null;
  location?: EventLocation | null;
  description?: string | null;
  options: DateOption[];
  members: EventMember[];
  inviteToken: string;
  photos: string[];
  createdAt: string;
  lockedAt?: string | null;
  /** «Spontant»: today or tomorrow, «hvem er gira?». */
  spontaneous?: boolean;
  /** Places in total; null = no limit. */
  maxParticipants?: number | null;
  /** Places taken (people coming + places kept for the organizer side and fixed guests). */
  placesTaken?: number | null;
  /** Everyone taking part can invite, not only the organizer and co-hosts. */
  guestsCanInvite?: boolean;
  /** «Med appen»: by the link one needs an account before a yes, and only the owner adds people without one (lib/answerWay.ts). */
  appRequired?: boolean;
  /** Shown to participants; payment happens outside the app. */
  price?: Price | null;
  /** With a price: places in use by people who pay a share / who don't. */
  payingPlaces?: number | null;
  nonPayingPlaces?: number | null;
  /** Set when this is one time of a recurring event. */
  series?: EventSeriesInfo | null;
  /** This round's place in the series pattern (its date when it was made). */
  seriesPeriodStart?: string | null;
  /** A concrete activity type ('aufguss'); null for a general activity. */
  activityType?: string | null;
  /** People in a role (the sauna master) on top of the participant places. */
  rolePlaces?: number;
  /** How many the venue holds in total, roles included; null = unknown. */
  venueCapacity?: number | null;
  /** Who has the role, and whether it is confirmed yet. */
  activityRole?: EventActivityRole | null;
  /** A theme for the evening («Eukalyptus»), set by the organizer or the one with the role. */
  activityTheme?: string | null;
  /** A building-block type's own fields (buy-in structure, menu, distance …). */
  activityDetails?: ActivityDetailsData | null;
  /** Svarfrist for the date poll (ISO time). */
  answerDeadline?: string | null;
  deadlineAction?: DeadlineAction;
  /** «Påmelding med frist»: the last day to say yes (lib/signupUntil.ts). Null without that part. */
  signupUntil?: ISODate | null;
  /** «Blir noe av hvis minst N er med». */
  minParticipants?: number | null;
  minReached?: boolean;
  /** How many are coming in all, when the kind of plan keeps count itself (cinema, festival). Read through comingTotal() in lib/headcount.ts. */
  comingTotal?: number | null;
  /** Last day of an event that lasts several days. */
  endDate?: ISODate | null;
}

/** What a building-block type stores on the event: its own fields as text. */
export interface ActivityDetailsData {
  fields?: Record<string, string>;
  /** The parts that are on; missing = those the plan came with (partsOf in lib/activities.ts). */
  blocks?: string[];
  /** «Dagsprogram»: what happens when, in order. */
  program?: ProgramItem[];
  /** «Lag din egen». Read with ownParts (lib/activities.ts). */
  own?: OwnPart[];
  /** Menus already added to the bring list from a poll (poll ids), or turned down. */
  menuDone?: string[];
  /** How «Utlegg» is shared (missing: the same for everyone). */
  splitBy?: SplitBy;
  /** Quiz teams drawn among those coming. */
  teams?: QuizTeam[];
  /** The organizer has answered «Barnas nyttår?» (added it or said not now). */
  kidsOffered?: boolean;
  /** «Festival»: the days, the tables and what they cost. Read with readPlan (lib/festival.ts). */
  festival?: FestivalPlan;
}

/** One team: «Rakettene: Kari, Per og Lise». People without an id were typed in by the organizer. */
export interface QuizTeam {
  name: string;
  people: { id?: string; name: string }[];
}

/** One point in the day's program: «14:00 Risengrynsgrøt». */
export interface ProgramItem {
  /** "14:00", or empty for a point without a set time. */
  time: string;
  title: string;
  text?: string;
  /** Who takes care of it: «Erik», «Jonas tar med raketter». */
  owner?: string;
  /** For the children («Barnas nyttår»): marked so in the program. */
  kids?: boolean;
}

// ---------------------------------------------------------------------------
// Activity kits: diets, the bring list, rides and poker results for one event
// ---------------------------------------------------------------------------

/** Which event: by id when signed in, or by invite link for guests without an account. */
export type KitRef = { eventId?: string | null; token?: string | null };

export type BringCategory = 'food' | 'drink' | 'task' | 'other';

/**
 * What somebody still has to answer (event_missing in the database): the invitation · a question about a
 * thing · take something · how many they are · a vote · allergies.
 */
export type TaskNeed = 'rsvp' | 'asked' | 'tasks' | 'party' | 'polls' | 'diet';

/** What gets a card of its own (lib/questions.ts), beside the votes. «Velg noe å ta med» is not a question. */
export type QuestionNeed = Exclude<TaskNeed, 'tasks' | 'polls'> | 'expenses' | 'signup' | 'pay' | 'check';

/** Everything that waits for my answer (my_questions in the database): per plan, and the votes in my gangs. */
export interface MyQuestions {
  events: { eventId: string; title: string; needs: QuestionNeed[]; polls: { id: string; question: string }[]; /** «Alle kan ta med én»: `party` asks about that. */ plusOne?: boolean }[];
  groups: { groupId: string; name: string; polls: { id: string; question: string }[] }[];
}

export interface KitBringItem {
  id: string;
  label: string;
  /** What it is made of: «6 pk kjøttdeig, tacokrydder». */
  note: string | null;
  /** First name of the one bringing it (a single thing). */
  claimedBy: string | null;
  mine: boolean;
  addedByMe: boolean;
  category: BringCategory | null;
  /** How many are needed (4 kasser); 1 for a single thing. */
  amount: number;
  unit: string | null;
  /** How many are taken. */
  taken: number;
  /** How many I take. */
  myCount: number;
  /** Who takes a part of a thing with an amount. */
  parts: { name: string; count: number; mine: boolean }[];
  /** Asked and waiting (and, for the organizer, those who said no): one line per household, by the names of those who come. */
  asked: { memberId: string; household: string | null; name: string; declined: boolean }[];
  /** I, or somebody I come with, have been asked about it, and nobody has answered. */
  askMe: { note: string | null; by: string | null } | null;
  /** Anyone can bring some («Raketter»): never full; `parts` are those bringing. */
  open: boolean;
  /** The dish it belongs to («Taco»): the list groups by it. */
  dish: string | null;
  /** The households that have it, or a part of it, by the names of those who come. */
  who: { household: string; memberId: string; name: string; count: number }[];
  /** Somebody in my household has it, and how many. */
  ours: boolean;
  ourCount: number;
  /** We said yes when the organizer asked: if it doesn't suit after all, they hear about it. */
  given: boolean;
}

/** Those who come together (a couple both invited, with their children). */
export interface KitHousehold {
  id: string;
  members: { memberId: string; name: string; attending: boolean }[];
  /** Counted: those who said yes, and adults without an invitation of their own. */
  adults: number;
  /** As said, also those in it who haven't answered yet. */
  declaredAdults: number;
  children: number;
  /** Those without an invitation of their own who have a name (lib/headcount.ts alongWith). */
  names: string[];
  /** Someone has said how many they are. */
  set: boolean;
}

export interface KitParty {
  /** Every household with someone who has said yes. */
  households: KitHousehold[];
  /** Everyone who hasn't said no, to pick «Kommer sammen med». */
  people: { memberId: string; name: string; attending: boolean; household: string }[];
}

/** Someone the organizer can ask (not the organizer, not those who said no to the event). */
export interface KitPerson {
  memberId: string;
  name: string;
  attending: boolean;
  /** Things they already take. */
  things: number;
}

export interface KitRide {
  id: string;
  driver: string;
  mine: boolean;
  seats: number;
  from: string | null;
  passengers: string[];
  joined: boolean;
}

export interface KitPokerRow {
  memberId: string;
  name: string;
  buyIns: number;
  cashOutOre: number | null;
}

export interface EventKit {
  /** My member id; null when only looking (link not answered yet). */
  me: string | null;
  organizer: boolean;
  details: ActivityDetailsData | null;
  myDiet: string | null;
  /** Everyone's diets — only for the organizer side. */
  diets: { memberId: string; name: string; diet: string }[] | null;
  bring: KitBringItem[];
  /** Only for the organizer. */
  people: KitPerson[] | null;
  rides: KitRide[];
  poker: KitPokerRow[];
  /** Adults and children per household; null for someone who hasn't answered (or an old server). */
  party: KitParty | null;
  /** «Alle kan ta med én». Open: they still can, as there is room and time. Null without that part. */
  plusOne: { open: boolean; /** Those I brought, who answer on a link of their own (member ids): I can send it again. */ links: string[] } | null;
  /** My household's id. */
  household: string | null;
  /** «Ingen» is an answer about allergies too. */
  myDietNone: boolean;
  /** What my household hasn't answered yet. */
  waiting: TaskNeed[];
  /** Only for the organizer. */
  tasks: KitTasks | null;
}

/** For the one arranging: who lacks what, and what the app does about it. */
export interface KitTasks {
  /** Those who lack something are reminded the day after, at most twice. */
  remind: boolean;
  /** When the next of those goes out; null when none will. */
  nextReminder: string | null;
  /** When those who come were last told about the list, and when they will be. */
  toldAt: string | null;
  tellsAt: string | null;
  /** Something is on the list that those who come haven't been told about. */
  news: boolean;
  missing: { memberId: string; household: string; needs: TaskNeed[] }[];
  /** Households that come and where a notification reaches nobody. */
  unreached: string[];
  /** Those who come and whom a notification doesn't reach, also when it reaches somebody they come with. */
  quiet: string[];
}

/** One thing to one person (or whoever they come with). They are asked, unless they have said yes already. */
export interface BringGift {
  itemId: string;
  memberId: string;
  confirmed?: boolean;
}

/** A thing on the list as the organizer wants it. */
export interface BringEdit {
  label: string;
  note: string | null;
  /** Null: as it was. */
  category: BringCategory | null;
  amount: number;
  /** Several can bring some: it has no amount. */
  open: boolean;
}

/** What giving came to: `skipped` was taken in the meantime, `unreached` are members the organizer has to tell. */
export interface GiveResult {
  given: number;
  skipped: string[];
  unreached: string[];
}

/** A thing for the list, several at once. */
export interface BringItemInput {
  label: string;
  /** What it is made of. */
  note?: string | null;
  category?: BringCategory | null;
  amount?: number;
  unit?: string | null;
  open?: boolean;
  dish?: string | null;
}

/** How many come in a household: all adults (me included), children, and those invited who come along. */
export interface PartyInput {
  adults: number;
  children: number;
  withMemberIds: string[];
  /** Those of them without an invitation of their own who have a name. Left out: as they are. */
  names?: string[];
  /** The organizer setting it for someone else. */
  memberId?: string | null;
}

/** By name, from whoever brings them (left out: me), or somebody who has been invited already. */
export type CompanyInvite = { name: string; memberId?: string | null } | { invited: string };

// ---------------------------------------------------------------------------
// Activity types: a role confirmed per date (the sauna master), saved venues
// ---------------------------------------------------------------------------

/**
 * confirmed: someone has the role · choose: someone can, the organizer picks · unavailable: everyone
 * asked said no · pending: waiting for answers · cancelled: the event is cancelled.
 */
export type RoleDateStatus = 'confirmed' | 'choose' | 'unavailable' | 'pending' | 'cancelled';

export interface EventActivityRole {
  roleLabel: string;
  /** Only on the organizer side: the request to open. */
  requestId: string | null;
  /** 'partly': alternative dates where some have the role. */
  status: RoleDateStatus | 'partly';
  /** First name of the one with the role (for the chosen date). */
  name: string | null;
  /** «Inviter senere»: held back (not shown as an event) until the role is confirmed. */
  hold: boolean;
  /** I have the role (the sauna master looking at their own event). */
  mine: boolean;
  /** The evening is mine to fill in: picture, theme, program and boxes (role_holder_can_edit). */
  canEdit: boolean;
  /** My answer page, when I have the role. */
  token: string | null;
  dates: { date: ISODate; status: RoleDateStatus; name: string | null }[];
}

export interface Venue {
  id: string;
  activityType: string;
  name: string;
  /** In total, roles included; null = unknown. */
  capacity: number | null;
}

export interface RoleCandidate {
  id: string;
  userId: string | null;
  name: string;
  /** Their personal link. */
  token: string;
  reply: string | null;
  answeredAt: string | null;
}

export interface RoleRequestDate {
  id: string;
  date: ISODate;
  eventId: string | null;
  assignedCandidateId: string | null;
  eventCancelled: boolean;
  /** Participants invited now (provisional) or later (held back until confirmed). */
  inviteNow: boolean;
  theme: string | null;
  /** Everyone asked about this date. answer: true «Kan» · false «Kan ikke» · null not answered. */
  answers: { candidateId: string; answer: boolean | null }[];
}

/** One request to one or more people (sauna masters) about a set of dates. */
export interface RoleRequest {
  id: string;
  activityType: string;
  roleKey: string;
  roleLabel: string;
  title: string;
  timeHint: TimeHint;
  startTime: string | null;
  placeName: string | null;
  note: string | null;
  /** each: every date is its own event · poll: alternative dates for one event. */
  mode: 'each' | 'poll';
  status: 'open' | 'cancelled';
  createdAt: string;
  dates: RoleRequestDate[];
  candidates: RoleCandidate[];
}

/** The page for the one asked (works without an account). */
export interface RoleRequestView {
  token: string;
  activityType: string;
  roleLabel: string;
  title: string;
  timeHint: TimeHint;
  startTime: string | null;
  placeName: string | null;
  note: string | null;
  name: string;
  reply: string | null;
  answeredAt: string | null;
  organizer: { name: string; avatarUrl: string | null };
  dates: { id: string; date: ISODate; answer: boolean | null; mine: boolean; taken: boolean; cancelled: boolean; theme: string | null; eventId: string | null }[];
}

export interface CreateRoleRequestInput {
  activityType: string;
  roleKey: string;
  roleLabel: string;
  title: string;
  timeHint: TimeHint;
  startTime: string | null;
  placeName: string | null;
  note: string | null;
  mode: 'each' | 'poll';
  dates: { date: ISODate; eventId: string | null; inviteNow?: boolean }[];
  /** Friends in the app (they get a notice), or names (the organizer shares their link). */
  candidates: { userId?: string | null; name: string }[];
}

export interface CreatedRoleRequest {
  id: string;
  candidates: { id: string; userId: string | null; name: string; token: string }[];
}

/** Requests sent to me in the app. */
export interface MyRoleRequest {
  token: string;
  title: string;
  roleLabel: string;
  organizerName: string;
  /** Dates still waiting for my answer. */
  open: number;
  /** Coming dates where I have the role. */
  mine: number;
}

export interface GroupDefaults {
  title?: string | null;
  category?: CategoryId | null;
  timeHint?: TimeHint | null;
  startTime?: string | null;
  /** 0 = monday … 6 = sunday */
  preferredWeekdays?: number[];
}

export interface GroupEventRef {
  id: string;
  title: string;
  date?: ISODate | null;
  status: EventStatus;
}

export type GroupRole = 'owner' | 'admin' | 'member';

export interface GroupMember extends Person {
  /** The membership row (used to remove someone). */
  memberId: string;
  role: GroupRole;
}

export interface Group {
  id: string;
  name: string;
  emoji?: string | null;
  description?: string | null;
  coverImageUrl: string;
  createdBy: string;
  /** The current user's role, null if not a member. */
  myRole: GroupRole | null;
  /** Registered members and guests (no account yet). */
  members: GroupMember[];
  defaults: GroupDefaults;
  lastEvent?: GroupEventRef | null;
  nextEvent?: GroupEventRef | null;
  pastEvents: GroupEventRef[];
  createdAt: string;
  lastActivityAt: string;
  /** 'private': only those invited know it exists. 'friends': members' friends can ask to join. */
  visibility?: GroupVisibility;
}

export type GroupVisibility = 'private' | 'friends';

/** A friends-visible group on a friend's profile, that you're not in yet. Never its members or plans. */
export interface VisibleGroup {
  id: string;
  name: string;
  emoji?: string | null;
  imageUrl?: string | null;
  description?: string | null;
  memberCount: number;
  /** You have asked to join. */
  requested: boolean;
}

/** Someone asking to join a group (seen by its admins). */
export interface GroupJoinRequest {
  id: string;
  person: Person & { username?: string | null };
  createdAt: string;
}

export type NotificationType =
  | 'invited'
  | 'response_received'
  | 'reminder_respond'
  | 'all_can'
  | 'date_locked'
  | 'event_updated'
  | 'event_reminder'
  | 'group_nudge'
  | 'event_cancelled'
  | 'friend_request'
  | 'friend_accepted'
  | 'group_added'
  | 'event_message';

/** «Statistikk», for the owner of the app only. Counts, never who (owner_stats in the database). */
export interface OwnerStats {
  at: string;
  users: { total: number; new30: number; active30: number; active7: number };
  organizers: { total: number; active30: number };
  plans: {
    total: number;
    new30: number;
    done: number;
    ahead: number;
    polling: number;
    undated: number;
    cancelled: number;
    priced: number;
    peoplePerDone: number | null;
    minutesToDate: number | null;
  };
  /** Twelve weeks, Monday first, this one last. */
  weeks: { week: string; plans: number; users: number; answers: number }[];
  kinds: { kind: string; n: number }[];
  answers: { invited: number; answered: number; yes: number; no: number; minutes: number | null; guests: number; guestsWithAccount: number };
  used: Record<'groups' | 'friendships' | 'series' | 'messages' | 'polls' | 'votes' | 'photos' | 'bring' | 'expenses' | 'rides', number>;
  payments: { asked: number; paid: number };
  phones: { ios: number; android: number; none: number };
  /** The rest is always for the whole app. */
  channels: { channel: string; shared: number; opened: number; answered: number }[];
  /** The last five weeks. */
  push: { sent: number; muted: number; noPhone: number; failed: number };
  health: { errors7: number; reports: number };
  /** Gets notifications in the browser on Android, and has no phone with the app. */
  browsers: number;
  /** How far those who begin on a plan get, the last 30 days. Null when it could not be read. */
  planSteps: { since: string | null; steps: { step: PlanStep; app: number; web: number }[] } | null;
}

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  /** In-app route to open, e.g. `/event/123`. */
  url?: string | null;
  /** What it is about, more closely than the type (`data.kind` in the database). */
  kind?: string | null;
  actor?: Person | null;
  createdAt: string;
  readAt?: string | null;
}

/** What can be switched off. What waits for your answer, dates, payments and cancellations are not here: they are always sent. */
export interface NotificationPreferences {
  responses: boolean;
  /** «Kari er med» to the organizer when someone says yes to a set date. */
  yesResponses: boolean;
  /** New messages in an event's chat. */
  messages: boolean;
  reminders: boolean;
  groupNudges: boolean;
}

/** What someone opening an invitation link is allowed to see. No contact data. */
export interface InvitePricing {
  price: Price | null;
  maxParticipants: number | null;
  placesTaken: number | null;
  payingPlaces: number | null;
  nonPayingPlaces: number | null;
}

export interface InviteView {
  token: string;
  event: Pick<
    PlannerEvent,
    'id' | 'title' | 'category' | 'coverImageUrl' | 'status' | 'dateMode' | 'periodLabel' | 'timeHint' | 'startTime' | 'durationMinutes' | 'selectedDate' | 'location' | 'description' | 'options'
    | 'answerDeadline' | 'signupUntil' | 'minParticipants' | 'minReached' | 'endDate' | 'appRequired'
  >;
  organizer: Person;
  /** Opened through a personal link (a guest seat made for this person). */
  personal: boolean;
  /** The personal seat can be linked to an account. */
  claimable: boolean;
  groupId?: string | null;
  invitedCount: number;
  respondents: Person[];
  /** Who is coming (full names): the organizer first, then in the order they said yes. */
  attendees: (Person & { organizer?: boolean })[];
  /** Places and price, without names. */
  pricing?: InvitePricing | null;
  /** A concrete activity type, and whether its role is confirmed yet (else the event is provisional). */
  activity?: { activityType: string; rolePlaces: number; venueCapacity: number | null; theme: string | null; role: EventActivityRole | null } | null;
  myResponse?: {
    memberId: string;
    name: string;
    status: InviteStatus;
    unavailableOptionIds: string[];
    maybeOptionIds?: string[];
  } | null;
}

export interface CreateEventInput {
  title: string;
  category: CategoryId;
  coverImageUrl: string;
  dateMode: DateMode;
  optionDates: ISODate[];
  fixedDate?: ISODate | null;
  timeHint: TimeHint;
  startTime?: string | null;
  durationMinutes?: number | null;
  periodLabel?: string | null;
  groupId?: string | null;
  /** People (with accounts) to invite directly. */
  memberIds: string[];
  /** Guests from the group (no account) — they get personal links. */
  guestIds?: string[];
  /** New people without an account, by name. */
  guestNames?: string[];
  /** Save the selected people as a new group for next time. */
  saveAsGroupName?: string | null;
  /** Optional, can also be added later. */
  location?: EventLocation | null;
  description?: string | null;
  /** «Spontant»: the invitation goes out as a time-sensitive notification. */
  spontaneous?: boolean;
  /** A time and/or last day per date option. */
  optionDetails?: OptionDetail[];
  answerDeadline?: string | null;
  deadlineAction?: DeadlineAction;
  minParticipants?: number | null;
  /** «Sted bestemmes sammen»: the places to vote over. */
  placePoll?: string[] | null;
}

/**
 * What the organizer chose in the create flow, kept with a date clearance until they invite.
 * The dates come from the key person's answer.
 */
export type ClearanceDraft = Omit<CreateEventInput, 'dateMode' | 'optionDates' | 'fixedDate' | 'periodLabel' | 'spontaneous'> & {
  maxParticipants?: number | null;
  guestsCanInvite?: boolean;
  appRequired?: boolean;
  price?: Price | null;
};

export interface ClearanceDay {
  date: ISODate;
  /** null: not answered yet. */
  ok: boolean | null;
}

/** «Lagre og send senere»: a plan that isn't sent, for the one who made it and those who help. No event exists yet. */
export interface PlanDraft {
  id: string;
  /** Counts up with every change, so two can't write over each other. */
  rev: number;
  mine: boolean;
  status: 'open' | 'sending' | 'sent';
  /** When it is sent. */
  eventId: string | null;
  /** What the create flow has filled in (state/createDraft.ts). */
  draft: Record<string, unknown>;
  updatedAt: string;
  /** Null when that was me. */
  updatedByName: string | null;
  organizer: Person;
  editors: Person[];
  /** Everyone to be invited, by name: a helper may not know them. */
  people: Person[];
}

export interface PlanDraftRow {
  id: string;
  title: string;
  coverImageUrl: string | null;
  mine: boolean;
  organizerName: string;
  updatedAt: string;
}

export interface SavePlanDraftInput {
  /** Neither for a new one. */
  id?: string;
  rev?: number;
  title: string;
  coverImageUrl: string;
  draft: Record<string, unknown>;
}

/** «Avklar med noen først»: days proposed to one person before anyone is invited. */
export interface DateClearance {
  id: string;
  token: string;
  keyUserId: string | null;
  keyName: string;
  title: string;
  note: string | null;
  status: 'pending' | 'answered' | 'done' | 'cancelled';
  reply: string | null;
  answeredAt: string | null;
  days: ClearanceDay[];
  draft: ClearanceDraft;
  eventIds: string[];
  createdAt: string;
}

/** The key person's page (works without an account): what is asked, never who is invited. */
export interface ClearanceView {
  token: string;
  title: string;
  category: CategoryId;
  coverImageUrl: string | null;
  timeHint: TimeHint;
  startTime: string | null;
  placeName: string | null;
  note: string | null;
  keyName: string;
  status: DateClearance['status'];
  reply: string | null;
  organizer: { name: string; avatarUrl: string | null };
  days: ClearanceDay[];
}

export interface CreateClearanceInput {
  /** A friend in the app; otherwise only a name, and the organizer shares the link. */
  keyUserId?: string | null;
  keyName: string;
  note?: string | null;
  dates: ISODate[];
  draft: ClearanceDraft;
}

/** An update from the organizer on an event ("Vi møtes ved inngangen"). */
export interface EventMessage {
  id: string;
  body: string;
  createdAt: string;
  author: Person;
  /** Only for the author: how many of the others have seen it. */
  seenCount?: number | null;
  recipientCount?: number | null;
  /** 'seats_open': «Si fra om ledige plasser», only for those it was sent to. */
  kind?: 'seats_open' | null;
}

/** A plan's chat or a gang's. */
export type ChatRef = { eventId: string; groupId?: undefined } | { groupId: string; eventId?: undefined };

/** Everybody in a plan or a gang with an account writes here. */
export interface ChatMessage {
  id: string;
  /** 'notice': «Beskjed» from the organizer, which stands on the plan as well. */
  kind: 'chat' | 'notice';
  body: string;
  createdAt: string;
  /** Null: the organizer who wrote it has deleted their account. */
  author: Person | null;
  /** Taken away: its place is there, not what it said. */
  deleted: boolean;
  reactions: Omit<MessageReaction, 'messageId'>[];
}

interface ChatLook {
  title: string;
  /** A plan's picture, or a gang's own. */
  imageUrl: string | null;
  /** A gang's. */
  emoji: string | null;
  /** Those with an account. */
  people: number;
  /** The plan is over. */
  over: boolean;
  /** No push, and not in the number on «Chat». */
  muted: boolean;
  /** Stands first in the list. */
  pinned: boolean;
}

export interface ChatInfo extends ChatLook {
  /** May take away what others wrote. */
  canModerate: boolean;
}

export interface ChatSummary extends ChatLook {
  ref: ChatRef;
  last: { kind: ChatMessage['kind']; body: string; createdAt: string; authorId: string | null; author: string | null; deleted: boolean };
  unread: number;
}

export interface CreateGroupInput {
  name: string;
  emoji?: string | null;
  description?: string | null;
  coverImageUrl: string;
  userIds: string[];
  guestIds?: string[];
  guestNames?: string[];
}

export interface GroupPatch {
  name?: string;
  emoji?: string | null;
  description?: string | null;
  coverImageUrl?: string;
  visibility?: GroupVisibility;
}

export interface AddMembersInput {
  userIds?: string[];
  guestIds?: string[];
  guestNames?: string[];
}

/** What someone opening a group invite link may see. First names only, no contact data. */
export interface GroupInviteView {
  token: string;
  group: Pick<Group, 'id' | 'name' | 'emoji' | 'description' | 'coverImageUrl'>;
  /** The member whose link this is. */
  inviter: Person;
  memberCount: number;
  /** A few members, the inviter first. */
  members: Person[];
  isMember: boolean;
}

/** Personal invite link for a guest without an account. */
export interface GuestInvite {
  guestId: string;
  name: string;
  token: string;
}

export interface EventPatch {
  title?: string;
  description?: string | null;
  startTime?: string | null;
  /** null removes the end. */
  durationMinutes?: number | null;
  timeHint?: TimeHint;
  location?: EventLocation | null;
  coverImageUrl?: string;
  /** null removes the limit. */
  maxParticipants?: number | null;
  guestsCanInvite?: boolean;
  appRequired?: boolean;
  /** null removes the price. */
  price?: Price | null;
  activityType?: string | null;
  rolePlaces?: number;
  venueCapacity?: number | null;
  /** null removes the deadline. */
  answerDeadline?: string | null;
  deadlineAction?: DeadlineAction;
  /** null: no last day to say yes. */
  signupUntil?: ISODate | null;
  /** null removes the minimum. */
  minParticipants?: number | null;
}

/** Co-hosts and fixed places on a single (not recurring) event. Organizer only. */
export interface EventPeople {
  cohostIds: string[];
  reservedIds: string[];
}

/** Who always has a place on a recurring event, and how many can come. */
export interface SeriesPeople {
  cohostIds: string[];
  reservedIds: string[];
  maxParticipants: number | null;
}

/** Native sponsored content — model prepared, not shown in MVP. */
export interface SponsoredSuggestion {
  id: string;
  placement: 'post_lock_venue' | 'event_details' | 'group_next';
  sponsorName: string;
  title: string;
  body?: string | null;
  imageUrl?: string | null;
  ctaLabel: string;
  ctaUrl: string;
}

// ---------------------------------------------------------------------------
// Avstemning: in an event («Hvor skal vi spise?») or a group («Hva gjør vi neste gang?»)
// ---------------------------------------------------------------------------

/** general · place: the winner becomes the event's place · idea: the winner can become an event, or on an event its name. */
export type PollKind = 'general' | 'place' | 'idea';

/** Which polls: an event by id (signed in) or invitation link (guests), or a group. */
export type PollRef = { eventId?: string | null; token?: string | null; groupId?: string | null };

export interface PollOption {
  id: string;
  label: string;
  /** Where to read about it. */
  url: string | null;
  /** First name of the guest who added it. */
  addedByName: string | null;
  votes: number;
  mine: boolean;
  /** First names, in the order they voted. */
  voters: string[];
}

export interface Poll {
  id: string;
  eventId: string | null;
  groupId: string | null;
  question: string;
  subtitle: string | null;
  kind: PollKind;
  multiple: boolean;
  guestsCanAdd: boolean;
  closesAt: string | null;
  closed: boolean;
  winnerOptionId: string | null;
  createdAt: string;
  createdByName: string | null;
  canManage: boolean;
  canVote: boolean;
  /** Open, and I haven't voted. */
  waits: boolean;
  /** People who have voted. */
  voters: number;
  options: PollOption[];
}

export interface CreatePollInput {
  eventId?: string | null;
  groupId?: string | null;
  question: string;
  subtitle?: string | null;
  kind?: PollKind;
  multiple?: boolean;
  guestsCanAdd?: boolean;
  closesAt?: string | null;
  options: (string | { label: string; url: string | null })[];
  /** Sent together with the invitation: no notification of its own. */
  quiet?: boolean;
}

// ---------------------------------------------------------------------------
// Utlegg: who paid what; the settlement is worked out in the app
// ---------------------------------------------------------------------------

export interface ExpenseMember {
  id: string;
  name: string;
  /** Shares the cost (coming, and pays a share). */
  shares: boolean;
  /** How many shares they carry: 1, or per adult / per family (children free). */
  weight: number;
  /** Who comes together: the same for everyone in it. */
  household?: string | null;
  /** What they pay of a full share: 25, 50 or 75 with a discount, else 100. */
  percent?: number;
}

export interface Expense {
  id: string;
  paidBy: string;
  label: string;
  /** In kroner, also when it was paid in something else. */
  amountOre: number;
  /** What was on the receipt, when it wasn't kroner. */
  currency?: { code: string; amount: number } | null;
  mine: boolean;
}

export interface Settlement {
  from: string;
  to: string;
  amountOre: number;
}

/** Kino: the tickets, who has paid the organizer, and where to Vipps. */
export interface CinemaView {
  me: string | null;
  /** I have said yes (or the organizer set me to «Kommer»). */
  meAttending: boolean;
  organizer: boolean;
  organizerName: string;
  /** Null until the organizer has booked; from then the answers are binding. */
  booked: { at: string; payName: string; /** Only to those who are with. */ payPhone: string | null } | null;
  /** The number the organizer used last time (the organizer side only). */
  lastPhone: string | null;
  mine: { counts: TicketCounts; acceptedAt: string | null; amountOre: number | null; paidAt: string | null; confirmedAt: string | null } | null;
  /** Everyone's tickets: the organizer side only. */
  tickets: TicketRow[] | null;
}

export type CinemaAction =
  /** How many tickets of each type: your own before the booking; the owner anyone's. */
  | { action: 'counts'; counts: TicketCounts; memberId?: string }
  /** After saying yes: ticked that it is binding, with the tickets. */
  | { action: 'accept'; counts?: TicketCounts }
  | { action: 'paid' | 'unpaid' }
  | { action: 'confirm' | 'unconfirm'; memberId: string };

export interface FestivalPerson {
  memberId: string;
  name: string;
  wish: FestivalWish | null;
  /** Those who come along to the festival with them. */
  party: string[];
  /** Comes to the vorspiel, or not. Null: hasn't said. */
  pre: boolean | null;
}

/** Festival: the vorspiel one day. The time and the place may come later. */
export interface FestivalPre {
  /** "13:00" */
  time: string | null;
  /** There is a place. Which one is only for those on the plan. */
  decided: boolean;
  place: string | null;
  address: string | null;
  /** The open poll about where. */
  pollId: string | null;
  /** Heads, as everywhere here. */
  coming: number;
  notComing: number;
  mine: boolean | null;
}

/** The numbers count heads: those who come along with somebody too. */
export interface FestivalDayView {
  day: ISODate;
  want: number;
  can: number;
  no: number;
  mine: { wish: FestivalWish | null } | null;
  /** Null: no vorspiel that day. */
  pre: FestivalPre | null;
  /** Null through a link, before you are on the plan. */
  people: FestivalPerson[] | null;
}

/** What the organizer chooses about the days and the kind of table, before the plan is sent or later. */
export interface FestivalChoices {
  /** The days the gang goes. Null: they vote. */
  decided: ISODate[] | null;
  /** When the vote is over and the days decide themselves. Null: the organizer decides. */
  voteUntil: string | null;
  /** So that everyone knows what a day costs before they vote. Null: not chosen yet. */
  table: FestivalTableChoice | null;
  /** A vorspiel on the days that are decided. */
  pre: boolean;
}

/** The same, and where the vote stands. The numbers count heads. */
export interface FestivalVote extends FestivalChoices {
  /** What the answers come to now. Null: a tie, nobody has answered, or it is decided. */
  leading: ISODate[] | null;
  /** How many have said which days. */
  voters: number;
  /** «Hele helga»: how many want every day. */
  whole: number;
}

export interface FestivalView {
  me: string | null;
  myName: string | null;
  meAttending: boolean;
  /** Mine to open, book and be paid for. */
  owner: boolean;
  organizer: boolean;
  organizerName: string;
  /** The owner only: there is a number to be paid on. */
  payPhone: boolean | null;
  attending: number;
  /** «Kommer du sammen med noen?»: those I answer for. */
  party: string[];
  /** How many come along with somebody, on top of `attending`. */
  along: number;
  /** Who they are with. Empty through a link, before you are on the plan. */
  parties: { memberId: string; name: string; names: string[] }[];
  /** First names of the others on the plan, who answer themselves. */
  onPlan: string[];
  /** The open link, when I may pass it on. My own may be personal, and must never be shared. */
  shareToken: string | null;
  setup: FestivalVote;
  /** «Blir du med?», with a price and a deadline. Null until the organizer has sent it out. */
  signup: FestivalSignup | null;
  /** All the days of the festival, whichever the gang goes. */
  days: FestivalDayView[];
}

/** What the organizer sets when making one. */
export interface FestivalSetup {
  startDate: ISODate;
  endDate: ISODate;
  place: string | null;
  plan: FestivalPlan;
  choices: FestivalChoices;
  guestsCanInvite: boolean;
}

export interface FestivalAnswerInput {
  days: Record<ISODate, FestivalWish>;
  /** «Kommer du sammen med noen?» Left out: as it is. */
  party?: string[];
}

/** The owner's side. */
export type FestivalManage =
  /** These are the days, when there is nothing to pay for (tickets only). The vorspiel follows, and everyone is told. */
  | { action: 'decide'; days: ISODate[] }
  /** Only what is named is changed. */
  | { action: 'setup'; choices: Partial<Omit<FestivalChoices, 'decided'>> }
  /** The days, and «Blir du med?» with the price of all of them for one person. Again to change it. */
  | ({ action: 'send_out'; days: ISODate[]; goalTables: number; deadline: string } & FestivalTableChoice)
  | { action: 'take_back' }
  | { action: 'unbook' }
  | { action: 'nudge' }
  /** Somebody who told the organizer themselves. */
  | { action: 'sign_up'; memberId: string; paid: boolean }
  | { action: 'answer'; orderId: string; answer: OrderAnswer }
  | { action: 'seat_off'; seatId: string }
  | { action: 'refunded'; orderId: string }
  /** `held`: how many had a seat on the screen. `out`: the payments that get no seat, and their money back. */
  | { action: 'book'; tables: number; seats: number; held: number; out: string[] };

/** After 'nudge': how many got a push, and who has to be asked with a link instead. */
export interface FestivalNudged {
  sent: number;
  without: string[];
}

/** The vorspiel, for the organizer and co-hosts. */
export type FestivalPreAction =
  /** There is one, with what is known so far. Again to change it. */
  | { action: 'set'; day: ISODate; time: string | null; place: string | null; address: string | null }
  /** Everyone suggests and votes on where. */
  | { action: 'ask'; day: ISODate; options: string[] }
  | { action: 'remove'; day: ISODate };

export interface EventExpenses {
  /** My member id; null for the organizer side looking without being a member. */
  me: string | null;
  organizer: boolean;
  splitBy: SplitBy;
  members: ExpenseMember[];
  expenses: Expense[];
  /** Transfers marked as done. */
  settled: Settlement[];
  /** «Be alle legge inn utlegg»: set while the question stands. */
  ask: ExpenseAsk | null;
}

export interface ExpenseAsk {
  /** First name of whoever asked. */
  by: string;
  /** It waits for my answer. */
  mine: boolean;
  /** I answer for somebody I come with too: they have no account. */
  us: boolean;
  /** The rest is for the organizer: how many were asked, and the member ids of those who haven't answered. */
  people: number;
  missing: string[];
  /** Asking now asks everyone once more, not only those who are missing. */
  again: boolean;
  /** The app waits with collecting until this day at the latest. Null when it doesn't wait. */
  until: ISODate | null;
}

/** One payment: locked when the money is collected («Krev inn» or the day after). */
export interface EventPayment {
  id: string;
  from: string;
  fromName: string;
  to: string;
  toName: string;
  amountOre: number;
  breakdown: PaymentBreakdown;
  paidAt: string | null;
  confirmedAt: string | null;
  /** Where to Vipps: only on my own payments, null when they have not added a number. */
  toPhone: string | null;
}

export interface EventPayments {
  me: string | null;
  organizer: boolean;
  /** Null until the money is collected. */
  collectedAt: string | null;
  /** Something changed after collecting: the organizer can collect again. */
  stale: boolean;
  priceToOrganizer: boolean;
  /** The number people Vipps me on (a guest's own, or the profile's). */
  myPhone: string | null;
  payments: EventPayment[];
  /** What «Krev inn» would ask now: the organizer side only. */
  plan: PlannedDebt[] | null;
}

export type PlannedDebt = { from: string; fromName: string; to: string; toName: string; amountOre: number };

/** The number for asking someone the app can't tell for the money. Given for one plan, seen only by whoever is owed. */
export interface PayPhone {
  /** I should leave mine before I say yes (or now, when I already owe somebody). */
  needed: boolean;
  /** I owe the organizer something already. */
  owes: boolean;
  /** How the number I gave ends. The whole of it is not sent back through a link. */
  givenEnd: string | null;
  /** My profile's number, to fill in. */
  profilePhone: string | null;
  /** I am the organizer: the only one who gets numbers. */
  getsNumbers: boolean;
  /** Those who owe me: whether the app tells them, and (for the organizer) the number of those it doesn't. */
  contacts: { memberId: string; told: boolean; phone: string | null }[];
}

export type PaymentAction =
  | { action: 'paid' | 'unpaid' | 'confirm' | 'unconfirm'; paymentId: string }
  /** A guest without a profile: the number to Vipps them on. */
  | { action: 'my_phone'; phone: string };

export type ExpenseAction =
  /** `currency` is what was on the receipt; amountOre is always kroner. */
  | { action: 'add'; label: string; amountOre: number; currency?: { code: string; amount: number } | null }
  | { action: 'remove'; expenseId: string }
  /** «Ingen utlegg», or «Det er alt». */
  | { action: 'none' }
  | { action: 'settle' | 'unsettle'; from: string; to: string; amountOre: number };

// ---------------------------------------------------------------------------
// «Ferie»: planned together, or somewhere others can join
// ---------------------------------------------------------------------------

export interface TripOption {
  id: string;
  title: string;
  url: string | null;
  /** First name of who suggested it; null when they are gone. */
  by: string | null;
  mine: boolean;
  /** For everyone together. */
  stayOre: number | null;
  /** Each. */
  travelOre: number | null;
  /** Each, with everything. */
  personOre: number | null;
  /** The day the price was seen. */
  seenOn: ISODate;
  /** What it comes to each with those who are in now, and whether the journey is in it. */
  eachOre: number | null;
  complete: boolean;
  /** Within what everybody can spend. Null: not enough have answered, or the price isn't complete. */
  fits: boolean | null;
  chosen: boolean;
  votes: number;
  voters: string[];
}

export interface TripLink {
  id: string;
  kind: TripLinkKind;
  title: string;
  url: string | null;
  note: string | null;
  by: string | null;
  /** I may take it away. */
  mine: boolean;
}

/** One who is going, with those who have no invitation of their own. */
export interface TripGoing {
  memberId: string;
  name: string;
  mine: boolean;
  adults: number;
  children: number;
  from: ISODate;
  to: ISODate;
  travelBooked: boolean;
  stayBooked: boolean;
}

export interface TripMe {
  memberId: string;
  status: InviteStatus;
  /** Has been through the questions. */
  answered: boolean;
  /** Null until they have said how many they are. */
  adults: number | null;
  children: number | null;
  with: string[];
  noWeeks: ISODate[];
  length: TripLength | null;
  kinds: TripKind[];
  budget: number | null;
  /** Some of the days; null for the whole trip. */
  from: ISODate | null;
  to: ISODate | null;
  travelBooked: boolean;
  stayBooked: boolean;
  votes: string[];
}

export interface Trip {
  phase: TripPhase;
  organizer: boolean;
  /** «Vi velger sammen» for each; otherwise decided. */
  whenOpen: boolean;
  whereOpen: boolean;
  whatOpen: boolean;
  /** Mondays to choose between. */
  weeks: ISODate[];
  startDate: ISODate | null;
  endDate: ISODate | null;
  place: string | null;
  kind: TripKind | null;
  suggestUntil: string | null;
  voteUntil: string | null;
  bookBy: ISODate | null;
  count: { families: number; adults: number; children: number };
  /** Null for someone with the link who hasn't answered. */
  me: TripMe | null;
  /** Others on the plan, to say who one travels with. */
  people: { id: string; name: string; in: boolean }[];
  /** Null for someone who isn't on the plan. */
  households: { names: string[]; adults: number; children: number; set: boolean; mine: boolean }[] | null;
  weekAnswers: { week: ISODate; cannot: number; /** The organizer side only. */ names: string[] | null }[] | null;
  answered: number;
  lengths: Partial<Record<TripLength, number>> | null;
  kinds: Partial<Record<TripKind, number>> | null;
  options: TripOption[];
  /** After the decision, for those on the plan. */
  going: TripGoing[] | null;
  links: TripLink[];
  /** The organizer side: first names of those the app can't tell. */
  untold: string[] | null;
  /** The organizer side: those the next step waits for (an answer, a vote, «Er dere med?»), and whether the app can tell them. */
  waiting: { id: string; name: string; told: boolean }[] | null;
}

export interface TripSuggestion {
  title: string;
  url?: string | null;
  stayOre?: number | null;
  travelOre?: number | null;
  personOre?: number | null;
}

export type TripLinkInput = { kind: TripLinkKind; title: string; url?: string | null; note?: string | null };

/** What the organizer sets when making one. */
export interface TripSetup {
  whenOpen: boolean;
  whereOpen: boolean;
  whatOpen: boolean;
  weeks: ISODate[];
  startDate: ISODate | null;
  endDate: ISODate | null;
  place: string | null;
  kind: TripKind | null;
  suggestUntil: string | null;
  links: TripLinkInput[];
  guestsCanInvite: boolean;
}

export type TripParty = { adults: number; children: number; with: string[] };

export type TripAnswerInput = TripParty & {
  /** Guests without an account, the first time. */
  name?: string;
  noWeeks: ISODate[];
  length: TripLength | null;
  kinds: TripKind[];
  budget: number | null;
  suggestions: TripSuggestion[];
};

export type TripJoinInput = {
  name?: string;
  going: 'all' | 'some' | 'no';
  from?: ISODate | null;
  to?: ISODate | null;
  party?: TripParty;
};

export type TripSuggestAction = { action: 'add'; option: TripSuggestion } | { action: 'edit'; id: string; option: TripSuggestion } | { action: 'remove'; id: string };

export type TripMoveAction =
  | { action: 'vote'; until?: string | null }
  | { action: 'collect'; until?: string | null }
  | { action: 'deadlines'; suggestUntil?: string | null; voteUntil?: string | null; bookBy?: ISODate | null };

export interface TripDecision {
  title?: string | null;
  place: string;
  optionId?: string | null;
  kind?: TripKind | null;
  startDate: ISODate;
  endDate: ISODate;
  bookBy: ISODate | null;
}

// ---------------------------------------------------------------------------
// Reactions on the organizer's messages
// ---------------------------------------------------------------------------

export const REACTIONS = ['👍', '❤️', '😂', '🎉', '🙌'] as const;
export type ReactionEmoji = (typeof REACTIONS)[number];

export interface MessageReaction {
  messageId: string;
  emoji: ReactionEmoji;
  count: number;
  mine: boolean;
  names: string[];
}
