import type { BrowserAddress } from '@/lib/browserPush';
import type { InviteChannel } from '@/lib/inviteChannel';
import type { MyMoney } from '@/lib/myMoney';
import type { PlanStep } from '@/lib/planSteps';
import type { RepeatConfig } from '@/lib/recurrence';

import type { ISODate, ActivityDetailsData, BringEdit, BringGift, BringItemInput, CompanyInvite, GiveResult, CategoryId, EventKit, KitRef, PartyInput,
  CreatePollInput,
  CinemaAction,
  CinemaView,
  FestivalAnswerInput,
  FestivalManage,
  FestivalNudged,
  FestivalPreAction,
  FestivalSetup,
  FestivalView,
  EventExpenses,
  ExpenseAction,
  EventPayments,
  PaymentAction,
  MessageReaction,
  ChatInfo,
  ChatMessage,
  ChatRef,
  ChatSummary,
  OptionDetail,
  DeadlineAction,
  Poll,
  PollRef,
  ReactionEmoji,
  AddMembersInput,
  AppNotification,
  ClaimResult,
  ClearanceView,
  GroupJoinRequest,
  VisibleGroup,
  CreateClearanceInput,
  CreatedRoleRequest,
  CreateRoleRequestInput,
  DateClearance,
  PlanDraft,
  PlanDraftRow,
  SavePlanDraftInput,
  MyRoleRequest,
  RoleRequest,
  RoleRequestView,
  Venue,
  CreateEventInput,
  CreateGroupInput,
  Discoverability,
  EventMessage,
  EventSeriesInfo,
  EventPatch,
  SeriesPeople,
  EventPeople,
  EventPersonStatus,
  RemindResult,
  MyPhone,
  MyQuestions,
  FriendRequest,
  FriendshipInfo,
  FriendshipState,
  Group,
  GroupInviteView,
  GroupPatch,
  GroupRole,
  GuestInvite,
  InviteStatus,
  InviteSuggestion,
  InviteView,
  NotificationPreferences,
  OwnerStats,
  PayPhone,
  Friend,
  Person,
  PersonResult,
  PlannerEvent,
  Profile,
  PublicProfile,
  ReportInput,
  SignUpInput,
  SponsoredSuggestion,
  UsernameCheck,
  Trip,
  TripAnswerInput,
  TripDecision,
  TripJoinInput,
  TripLinkInput,
  TripMoveAction,
  TripSetup,
  TripSuggestAction,
  CatalogInterest,
  DoneMarks,
  InterestStatus,
} from './types';
import type { SignupAction } from '@/lib/festivalSignup';

/** What «Alle gangene fremover» on Endre changes for the coming rounds. */
export interface SeriesBasics {
  title: string;
  timeHint: import('./types').TimeHint;
  startTime: string | null;
  durationMinutes: number | null;
  locationName: string | null;
  locationAddress: string | null;
  description: string | null;
}

export interface GuestResponseInput {
  name: string;
  unavailableOptionIds: string[];
  /** «Helst ikke». */
  maybeOptionIds?: string[];
}

/** Extra setup when the dates go out: time and days per option, and the deadline. */
export interface PollSetup {
  optionDetails?: OptionDetail[];
  answerDeadline?: string | null;
  deadlineAction?: DeadlineAction;
  /** The time chosen along with the days. */
  time?: Pick<EventPatch, 'timeHint' | 'startTime' | 'durationMinutes'>;
}

export interface ProfilePatch {
  name?: string;
  username?: string;
  bio?: string | null;
  avatarUri?: string | null;
  discoverability?: Discoverability;
  onboarded?: boolean;
}

export interface Repository {
  readonly kind: 'demo' | 'supabase';

  // --- Session -------------------------------------------------------------
  /** Null when signed out. Rejects when the server doesn't answer, so there is no knowing. */
  getMe(): Promise<Profile | null>;
  /** Subscribe to sign-in / sign-out. Returns an unsubscribe function. */
  onAuthChange(cb: (profile: Profile | null) => void): () => void;
  /** E-mail is the only sign-in method: a one-time code (also creates the account), or a password. */
  sendOtp(target: { email: string }): Promise<void>;
  verifyOtp(target: { email: string }, code: string): Promise<void>;
  /** One-screen sign-up without a password: e-mails a code; finish with `verifyOtp` (same e-mail). */
  signUp(input: SignUpInput): Promise<void>;
  signInWithPassword(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  updateProfile(patch: ProfilePatch): Promise<Profile>;
  /** Live availability + suggestions. Works before sign-up. */
  checkUsername(username: string, displayName?: string): Promise<UsernameCheck>;
  /**
   * Link answers given as a guest to the signed-in account — via the secret stored on this device,
   * and/or a personal invite link. Never by name.
   */
  claimGuest(opts?: { inviteToken?: string }): Promise<ClaimResult>;

  // --- Events --------------------------------------------------------------
  /** Everything the user organizes or is invited to, newest first. */
  listEvents(): Promise<PlannerEvent[]>;
  getEvent(id: string): Promise<PlannerEvent>;
  /** `incomplete`: the event is made and people are invited, but something set right after it (place, details, deadline …) was not saved. */
  createEvent(input: CreateEventInput): Promise<{ eventId: string; inviteToken: string; groupId?: string | null; guests: GuestInvite[]; incomplete?: boolean }>;
  updateEvent(id: string, patch: EventPatch): Promise<void>;
  lockDate(eventId: string, optionId: string): Promise<void>;
  /** Start finding a date for an undecided event. */
  startPoll(eventId: string, optionDates: string[], setup?: PollSetup): Promise<void>;
  /** Organizer: a time and/or a last day per date option. */
  setOptionDetails(eventId: string, details: OptionDetail[]): Promise<void>;
  setRsvp(eventId: string, attending: boolean): Promise<void>;
  cancelEvent(eventId: string): Promise<void>;
  /** Owner only: the event is gone for everyone (members, messages, pictures, payments). */
  deleteEvent(eventId: string): Promise<void>;
  /** Makes a just-created event the first time of a recurring series. */
  createEventSeries(eventId: string, config: RepeatConfig): Promise<string>;
  /** Change how often, date mode, confirmation; pause (paused), resume (active) or end (ended). */
  updateEventSeries(seriesId: string, patch: Partial<RepeatConfig> & { status?: EventSeriesInfo['status'] }): Promise<void>;
  /** New main picture for the series: this round and the coming ones that don't have their own. */
  setSeriesCover(seriesId: string, coverImageUrl: string, eventId: string): Promise<void>;
  /** «Avlys denne datoen» on a date ahead (skip), or take it back. */
  skipSeriesDate(seriesId: string, date: string, skip: boolean): Promise<void>;
  /** «Avslutt serien herfra»: no rounds from this date on. */
  endSeriesFrom(seriesId: string, date: string): Promise<void>;
  /** Name, time, place and details for every round from now on. */
  setSeriesBasics(seriesId: string, basics: SeriesBasics): Promise<void>;
  /** Organizer only: co-hosts, fixed guests (always a place, private) and the limit for every round. */
  setSeriesPeople(seriesId: string, people: SeriesPeople): Promise<void>;
  /** Organizer only. */
  getSeriesPeople(seriesId: string): Promise<SeriesPeople>;
  /** «Minn på» before there is a date, and on a holiday trip: everyone with an account who hasn't answered (not more than every 12 h). */
  remindPending(eventId: string): Promise<RemindResult>;
  /** Organizer side: who gets notifications, and when each was last asked to invite someone. */
  getEventPeopleStatus(eventId: string): Promise<EventPersonStatus[]>;
  /** «Be om å invitere»: one push to someone who is coming (at most every third day). */
  askToInvite(memberId: string): Promise<void>;
  /**
   * «Si fra om ledige plasser», to those who are coming (or some of them), at most every other day.
   * Returns how many it went to.
   */
  announceFreePlaces(eventId: string, body: string, memberIds: string[] | null): Promise<number>;
  /** Organizer side: take someone off the guest list, quietly. */
  removeEventMember(memberId: string): Promise<void>;
  /** Organizer side: set someone's answer (they said so on SMS). Returns the result — 'waitlisted' when full. */
  setMemberAnswer(memberId: string, status: 'attending' | 'declined' | 'invited'): Promise<InviteStatus>;
  /** Organizer side: another name for a guest without an account. */
  renameGuest(memberId: string, name: string): Promise<void>;
  /** Organizer side: whether someone shares the cost. */
  setMemberPaysShare(memberId: string, paysShare: boolean): Promise<void>;
  /** Organizer side: invite friends to an event that already exists. Returns how many were added. */
  addEventMembers(eventId: string, userIds: string[]): Promise<number>;
  /** Organizer side: people without an account get personal links. */
  addEventGuests(eventId: string, names: string[], guests?: { guestId: string; name: string }[]): Promise<GuestInvite[]>;
  /** My own open link to a plan I may invite to, so an answer through it says who invited. */
  getMyInviteLink(eventId: string): Promise<string>;
  /** The invitation has been seen in the app (the organizer sees it, and a reminder follows if nobody answers). */
  markEventOpened(eventId: string): Promise<void>;
  /** Organizer only, single events (recurring ones use the series). */
  getEventPeople(eventId: string): Promise<EventPeople>;
  setEventPeople(eventId: string, people: EventPeople): Promise<void>;
  /** Newest first. */
  listEventMessages(eventId: string): Promise<EventMessage[]>;
  /** Organizer only; everyone else with an account is notified. */
  postEventMessage(eventId: string, body: string): Promise<void>;
  markEventMessagesSeen(eventId: string): Promise<void>;

  // --- Chat --------------------------------------------------------------------
  /** Mine, where something is written. `search`: those with that name, or where it was written. */
  listChats(search?: string): Promise<ChatSummary[]>;
  /** Null when I'm not in it. */
  getChat(ref: ChatRef): Promise<ChatInfo | null>;
  /** Newest first, 50 at a time. */
  listChatMessages(ref: ChatRef, before?: string): Promise<ChatMessage[]>;
  /** The same id again is the same message. */
  sendChatMessage(ref: ChatRef, id: string, body: string): Promise<void>;
  markChatRead(ref: ChatRef): Promise<void>;
  setChat(ref: ChatRef, patch: { muted?: boolean; pinned?: boolean }): Promise<void>;
  toggleChatReaction(messageId: string, emoji: ReactionEmoji): Promise<void>;
  /** One's own, and others' for those who run the plan or the gang. */
  deleteChatMessage(messageId: string): Promise<void>;
  /** Null: anything may be new. */
  subscribeToChats(onChange: (ref: ChatRef | null) => void): () => void;

  /** Share photos from the event with everyone in it (local image URIs). */
  addEventPhotos(eventId: string, uris: string[]): Promise<void>;
  /** Realtime updates for one event (new answers etc.). */
  subscribeToEvent(eventId: string, onChange: () => void): () => void;
  /** Who you usually invite — only your own history in the app. */
  suggestInvitees(category?: string, title?: string): Promise<InviteSuggestion>;

  // --- «Avklar med noen først» ----------------------------------------------
  /** Sends the proposed days to the key person. Nothing is created yet. */
  createDateClearance(input: CreateClearanceInput): Promise<{ id: string; token: string }>;
  /** The organizer's own, newest first (not stopped ones). */
  listDateClearances(): Promise<DateClearance[]>;
  getDateClearance(id: string): Promise<DateClearance | null>;
  /** The key person's page, through the link. */
  getClearanceByToken(token: string): Promise<ClearanceView | null>;
  answerDateClearance(token: string, okDates: string[], reply?: string | null): Promise<void>;
  /** The events are made; the answer is locked. */
  finishDateClearance(id: string, eventIds: string[]): Promise<void>;
  cancelDateClearance(id: string): Promise<void>;

  // --- «Lagre og send senere» -----------------------------------------------
  /** A new one without `id`. Null: somebody else has changed it since `rev`. */
  savePlanDraft(input: SavePlanDraftInput): Promise<{ id: string; rev: number; coverImageUrl: string } | null>;
  getPlanDraft(id: string): Promise<PlanDraft | null>;
  /** Mine and those I help with, that aren't sent. */
  listPlanDrafts(): Promise<PlanDraftRow[]>;
  /** Who helps; new ones are told. The organizer only. */
  setPlanEditors(id: string, userIds: string[]): Promise<void>;
  /** Right before sending: nobody else can change or send it. An event when it is sent already. */
  claimPlanDraft(id: string, rev: number): Promise<{ eventId: string | null } | 'changed'>;
  /** It couldn't be sent after all. An event when it turns out that it was: only the answer got lost. */
  releasePlanDraft(id: string): Promise<string | null>;
  /** Right after the event is made: those a helper added, and the helpers as co-hosts. Returns guests who got a link here. */
  finishPlanDraft(id: string, eventId: string): Promise<GuestInvite[]>;
  /** Deletes mine; takes me off somebody else's. */
  leavePlanDraft(id: string): Promise<void>;

  // --- Activity types: venues and a role confirmed per date (the sauna master) ---
  listVenues(activityType: string): Promise<Venue[]>;
  /** New when there's no id. A name already saved is updated. */
  saveVenue(venue: Omit<Venue, 'id'> & { id?: string }): Promise<Venue>;
  deleteVenue(id: string): Promise<void>;
  /** One request about all the dates; the events already exist. */
  createRoleRequest(input: CreateRoleRequestInput): Promise<CreatedRoleRequest>;
  /** The organizer's own open requests, newest first. */
  listRoleRequests(): Promise<RoleRequest[]>;
  getRoleRequest(id: string): Promise<RoleRequest | null>;
  /** The page for the one asked, through their link. */
  getRoleRequestByToken(token: string): Promise<RoleRequestView | null>;
  /** Per date id: true «Kan» · false «Kan ikke» · null not answered. Dates left out stay as they are. */
  answerRoleRequest(token: string, answers: Record<string, boolean | null>, reply?: string | null): Promise<void>;
  /** The organizer gives the role for a date to one who can (null: nobody). */
  assignRole(dateId: string, candidateId: string | null): Promise<void>;
  /** Ask someone else about some of the dates. */
  addRoleCandidates(requestId: string, candidates: { userId?: string | null; name: string }[], dateIds: string[]): Promise<CreatedRoleRequest>;
  cancelRoleRequest(id: string): Promise<void>;
  /** The theme for an Aufguss evening: the organizer or the one with the role. */
  setActivityTheme(eventId: string, theme: string | null): Promise<void>;
  /** The sauna master's own picture on their evening. */
  setRoleCover(eventId: string, uri: string): Promise<void>;
  /** The theme from the answer page (no account), on a date that is theirs. */
  setRoleTheme(token: string, dateId: string, theme: string | null): Promise<void>;
  /** Requests sent to me in the app. */
  listMyRoleRequests(): Promise<MyRoleRequest[]>;

  // --- Activity kits (poker, dinner, run, potluck, racket, hike) -----------
  /** The organizer sets the type and its fields; the first bring list comes along. */
  setActivityDetails(eventId: string, type: string, details: ActivityDetailsData, bring?: string[] | null): Promise<void>;
  /** Parts added, changed or taken away on a plan that exists: only what is in the patch is changed. A plan without a type becomes an own_plan. */
  saveEventDetails(eventId: string, patch: Pick<ActivityDetailsData, 'fields' | 'blocks' | 'program' | 'own'>): Promise<void>;
  /** «Endre aktivitet»: another simple type (or none), with its own details, theme and first bring list. */
  changeActivity(eventId: string, type: string | null, details: ActivityDetailsData | null, category: CategoryId, bring?: string[] | null): Promise<void>;
  getEventKit(ref: KitRef): Promise<EventKit | null>;
  /** My diet and allergies for this event (blank removes it). */
  kitSetDiet(ref: KitRef, diet: string | null): Promise<void>;
  kitBring(ref: KitRef, action: 'claim' | 'unclaim' | 'add' | 'remove', input: { itemId?: string; label?: string }): Promise<void>;
  /** How many parts of a thing I take (0 takes them back). */
  kitBringTake(ref: KitRef, itemId: string, count: number): Promise<void>;
  /** The organizer: anyone can bring some of it («Raketter»), or back to one person. */
  kitBringSetOpen(itemId: string, open: boolean): Promise<void>;
  /** How much is needed (organizer): never below what is taken. */
  kitBringSetAmount(itemId: string, amount: number, unit?: string | null): Promise<void>;
  /** Adults and children in my household (or, for the organizer, anyone's). */
  kitSetParty(ref: KitRef, input: PartyInput): Promise<void>;
  /** «Inviter Thea»: somebody who comes along gets a link of their own, and answers for themselves from then on. `invited`: the same link again. */
  kitInviteCompany(ref: KitRef, who: CompanyInvite): Promise<string>;
  /** Several things at once; from a guest they are theirs. Same name twice is skipped. Returns how many were added. */
  kitBringAddItems(ref: KitRef, items: BringItemInput[]): Promise<number>;
  /** The organizer asks someone (or several) to bring a thing. */
  kitBringAsk(itemId: string, memberIds: string[], note?: string | null): Promise<void>;
  kitBringCancelAsk(itemId: string, memberId: string): Promise<void>;
  /** The one asked answers: yes takes it, no makes it free again. */
  kitBringAnswer(ref: KitRef, itemId: string, accept: boolean): Promise<void>;
  /** The organizer gives things away: each household is asked, once about all of it, and has them when one of them says yes. */
  kitBringGive(eventId: string, gifts: BringGift[]): Promise<GiveResult>;
  /** The organizer changes a thing. Those who have it, or are asked about it, hear if its name or details are new. */
  kitBringEdit(itemId: string, edit: BringEdit): Promise<void>;
  /** «Send varsel» about one thing: to answer, or to remember it (not more than once an hour). */
  kitBringNotify(itemId: string): Promise<RemindResult>;
  /** «Si fra»: tells everyone who comes about the list (not more than every 12 h). */
  kitTell(eventId: string): Promise<RemindResult>;
  /** «Purr nå» on a plan with a date: everyone who lacks something, with what they lack (not more than every 12 h). */
  kitRemind(eventId: string): Promise<RemindResult>;
  /** Whether the app reminds those who lack something by itself. */
  kitSetRemind(eventId: string, on: boolean): Promise<void>;
  kitRide(ref: KitRef, action: 'offer' | 'cancel' | 'join' | 'leave', input: { rideId?: string; seats?: number; from?: string | null }): Promise<void>;
  /** The organizer keeps the score: buy-ins and what the player ended with (null buy-ins removes them). */
  kitPokerSet(eventId: string, memberId: string, buyIns: number | null, cashOutOre?: number | null): Promise<void>;

  // --- Avstemning -------------------------------------------------------------
  /** Everything that waits for my answer, for the question cards. */
  myQuestions(): Promise<MyQuestions>;
  /** Newest first. */
  listPolls(ref: PollRef): Promise<Poll[]>;
  createPoll(input: CreatePollInput): Promise<string>;
  /** All my votes at once; an empty list takes them back. */
  votePoll(pollId: string, optionIds: string[], ref: PollRef): Promise<void>;
  /** Also votes for it. */
  addPollOption(pollId: string, label: string, ref: PollRef, url?: string | null): Promise<void>;
  /** Closes it; with a winner a place question sets the event's place. */
  closePoll(pollId: string, winnerOptionId: string | null): Promise<void>;
  reopenPoll(pollId: string): Promise<void>;
  deletePoll(pollId: string): Promise<void>;
  /** The organizer removes an option from an open poll (its votes go with it). */
  removePollOption(optionId: string): Promise<void>;

  // --- Utlegg and reactions ----------------------------------------------------
  getEventExpenses(ref: KitRef): Promise<EventExpenses | null>;
  expenseAction(ref: KitRef & { eventId?: string | null }, input: ExpenseAction): Promise<void>;
  /** «Be alle legge inn utlegg»: everyone coming is asked; again, those who haven't answered. */
  askForExpenses(eventId: string): Promise<RemindResult>;
  /** What somebody pays of a full share of the expenses, or per family all of them: 25, 50, 75, or 100 for a full one. */
  setExpenseShare(memberId: string, percent: number): Promise<void>;
  listMessageReactions(eventId: string): Promise<MessageReaction[]>;

  // --- Betaling ----------------------------------------------------------------
  getEventPayments(ref: KitRef): Promise<EventPayments | null>;
  paymentAction(ref: KitRef, input: PaymentAction): Promise<void>;
  /** Must I leave a number here, and the numbers of those who owe me and hear nothing from the app. */
  getPayPhone(ref: KitRef): Promise<PayPhone | null>;
  /** «Krev inn»: how many payments were asked for. */
  collectPayments(eventId: string): Promise<number>;
  /** «Økonomi»: what I owe and am owed across my plans, and what they have cost me. Only my own. */
  getMyMoney(): Promise<MyMoney>;

  // --- Kino ------------------------------------------------------------------
  getCinema(ref: KitRef): Promise<CinemaView | null>;
  cinemaTicket(ref: KitRef, input: CinemaAction): Promise<void>;
  /** «Jeg har bestilt billettene»: how many new tickets. */
  cinemaBook(eventId: string, payPhone: string): Promise<number>;
  cinemaUnbook(eventId: string): Promise<void>;

  // --- Festival --------------------------------------------------------------
  createFestival(input: CreateEventInput, festival: FestivalSetup): Promise<{ eventId: string; inviteToken: string; groupId?: string | null; guests: GuestInvite[] }>;
  /** Null when the plan isn't a festival, or isn't yours to see. */
  getFestival(ref: KitRef): Promise<FestivalView | null>;
  /** Which days, and who comes along. After «Kommer», and not binding. */
  festivalAnswer(ref: KitRef, input: FestivalAnswerInput): Promise<void>;
  /** «Blir du med?»: the answer, the payment, and who the seats are for (lib/festivalSignup.ts). */
  festivalSignup(ref: KitRef, input: SignupAction): Promise<void>;
  /** «Inviter»: a link of their own for a name somebody brings, who is on the plan from then on. `memberId`: the same link again. */
  festivalInvite(ref: KitRef, who: { host: string; name: string } | { memberId: string }): Promise<string>;
  /** The organizer writes who somebody comes with, one name at a time. For themselves people use festivalAnswer. */
  festivalCompanion(memberId: string, change: { add?: string; remove?: string }): Promise<void>;
  /** The owner: the days, sending out, checking the money, booking. After 'nudge' who was told, else null. */
  festivalManage(eventId: string, input: FestivalManage): Promise<FestivalNudged | null>;
  /** «Blir du med på vorspiel?» For me and those who come along. Not binding. */
  festivalPreAnswer(ref: KitRef, day: ISODate, coming: boolean): Promise<void>;
  /** The vorspiel itself, for those who organize. */
  festivalPre(eventId: string, input: FestivalPreAction): Promise<void>;

  // --- Ferie -----------------------------------------------------------------
  /** A plan and its holiday in one go. The date mode follows from what is decided. */
  createTrip(input: CreateEventInput, trip: TripSetup): Promise<{ eventId: string; inviteToken: string; groupId?: string | null; guests: GuestInvite[] }>;
  /** Null when the plan isn't a holiday, or isn't yours to see. */
  getTrip(ref: KitRef): Promise<Trip | null>;
  /** The questions, all at once. Makes the guest's seat the first time. */
  tripAnswer(ref: KitRef, input: TripAnswerInput): Promise<void>;
  tripSuggest(ref: KitRef, input: TripSuggestAction): Promise<void>;
  /** Up to three; replaces the ones given before. */
  tripVote(ref: KitRef, optionIds: string[]): Promise<void>;
  /** The organizer: start the vote, open for suggestions again, or move the deadlines. */
  tripMove(eventId: string, input: TripMoveAction): Promise<void>;
  /** The organizer: «Det blir Kreta». Again to change it. */
  tripDecide(eventId: string, decision: TripDecision): Promise<void>;
  /** «Er dere med?» */
  tripJoin(ref: KitRef, input: TripJoinInput): Promise<void>;
  tripBooked(ref: KitRef, travel: boolean, stay: boolean): Promise<void>;
  tripLink(ref: KitRef, input: { action: 'add'; link: TripLinkInput } | { action: 'remove'; id: string }): Promise<void>;
  toggleMessageReaction(messageId: string, emoji: ReactionEmoji): Promise<void>;

  // --- Invitations (work without an account) -------------------------------
  getInvite(token: string): Promise<InviteView | null>;
  submitAvailability(token: string, input: GuestResponseInput): Promise<void>;
  submitRsvp(token: string, attending: boolean, name?: string): Promise<void>;
  /** «Registrer deg»: on the plan with a name (or the account), without an answer yet. */
  joinPlan(token: string, name?: string): Promise<void>;
  /**
   * Counts an invitation as shared, opened or answered under a channel. Opened and answered use the channel
   * the link came through; shared names the app the organizer used. Numbers only, nothing about who.
   */
  recordInviteChannel(token: string, kind: 'shared' | 'opened' | 'answered', channel?: InviteChannel): Promise<void>;
  /** How far a plan has come on its way to being sent. Numbers only, nothing about who or which plan. */
  recordPlanSteps(steps: PlanStep[]): Promise<void>;

  // --- People & friends ----------------------------------------------------
  /** People you have planned something with, most recent first ("Nylig"). */
  listRecentPeople(): Promise<Person[]>;
  listFriends(): Promise<Friend[]>;
  listFriendRequests(): Promise<FriendRequest[]>;
  searchPeople(query: string): Promise<PersonResult[]>;
  peopleYouMayKnow(): Promise<PersonResult[]>;
  /** Which of these numbers (E.164) belong to someone in the app. The numbers are not stored. */
  matchContacts(phones: string[]): Promise<PersonResult[]>;
  getMyPhone(): Promise<MyPhone>;
  /** `phone: null` removes it. */
  setMyPhone(value: MyPhone): Promise<void>;
  getPublicProfile(by: { username: string } | { userId: string }): Promise<PublicProfile | null>;
  sendFriendRequest(userId: string): Promise<FriendshipState>;
  respondFriendRequest(requestId: string, accept: boolean): Promise<void>;
  removeFriend(userId: string): Promise<void>;
  /** Blocked people disappear for each other and can't send requests or add each other. */
  blockUser(userId: string): Promise<void>;
  unblockUser(userId: string): Promise<void>;
  listBlocked(): Promise<Person[]>;
  /** Report a person, event or group to the owner of the app. */
  report(input: ReportInput): Promise<void>;
  /** For people you share a group or event with (others are left out). */
  getFriendshipStates(userIds: string[]): Promise<FriendshipInfo[]>;
  /** What you and your friends are interested in, or are going to, of what is in Oppdag. */
  listInterest(): Promise<CatalogInterest>;
  /** «Interessert», «Jeg skal», or neither. */
  setInterest(item: string, status: InterestStatus | null): Promise<void>;
  /** What you have ticked as done in Oppdag. Only you see it. */
  listDone(): Promise<DoneMarks>;
  /** Done, not done, or null: nothing said, and your finished plans decide. */
  setDone(item: string, done: boolean | null): Promise<void>;
  /** Realtime: incoming requests and accepted friendships. */
  subscribeToFriends(onChange: () => void): () => void;

  // --- Groups --------------------------------------------------------------
  listGroups(): Promise<Group[]>;
  getGroup(id: string): Promise<Group>;
  createGroup(input: CreateGroupInput): Promise<Group>;
  updateGroup(id: string, patch: GroupPatch): Promise<void>;
  addGroupMembers(groupId: string, input: AddMembersInput): Promise<number>;
  removeGroupMember(groupId: string, memberId: string): Promise<void>;
  setGroupMemberRole(groupId: string, memberId: string, role: Exclude<GroupRole, 'owner'>): Promise<void>;
  leaveGroup(groupId: string): Promise<void>;
  /** The current member's own invite link token for the group. */
  getGroupInviteToken(groupId: string): Promise<string>;
  /** Works without an account (to show who's in it). Null when the link is no longer valid. */
  getGroupInvite(token: string): Promise<GroupInviteView | null>;
  /** Join through an invite link (needs an account). Returns the group id. */
  joinGroup(token: string): Promise<string>;
  /** A friend's friends-visible groups that you're not in. */
  listVisibleGroups(userId: string): Promise<VisibleGroup[]>;
  /** «Spør om å bli med» (true) or take it back (false). */
  askToJoinGroup(groupId: string, ask: boolean): Promise<void>;
  /** Admins: who is asking to join. */
  listGroupJoinRequests(groupId: string): Promise<GroupJoinRequest[]>;
  respondGroupJoinRequest(requestId: string, accept: boolean): Promise<void>;

  // --- Notifications -------------------------------------------------------
  listNotifications(): Promise<AppNotification[]>;
  markNotificationsRead(): Promise<void>;
  getNotificationPreferences(): Promise<NotificationPreferences>;
  setNotificationPreferences(prefs: NotificationPreferences): Promise<void>;
  registerPushToken(token: string, platform: 'ios' | 'android'): Promise<void>;
  /** This phone no longer shows notifications (turned off, or signed out). */
  unregisterPushToken(): Promise<void>;
  /** The site's public key, which the browser needs to say yes to our notifications. Null: not set up. */
  webPushKey(): Promise<string | null>;
  registerWebPush(address: BrowserAddress): Promise<void>;
  unregisterWebPush(endpoint: string): Promise<void>;
  /** Can a notification reach me on some phone? The waiting list is only for those who can be told. */
  canGetPush(): Promise<boolean>;

  // --- For the owner of the app --------------------------------------------
  /** The database knows who that is. False for everyone else. */
  isAppOwner(): Promise<boolean>;
  /** Null for everyone but the owner. `withoutMe`: leave out what the owner made and did. */
  getOwnerStats(withoutMe: boolean): Promise<OwnerStats | null>;

  // --- Later ---------------------------------------------------------------
  listSponsored(placement: SponsoredSuggestion['placement'], category?: string): Promise<SponsoredSuggestion[]>;
  exportMyData(): Promise<string>;
}
