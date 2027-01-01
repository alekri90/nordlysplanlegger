import { create } from 'zustand';

import type { CategoryId, DateMode, DeadlineAction, Group, PlannerEvent, ProgramItem, TimeHint, TripLinkInput } from '@/data/types';
import { activityType, canHaveParts, defaultBlocks, defaultPolls, firstBring, kitActivity, nextHoliday, ownParts, partsOf, startFromText, type ActivityTypeId, type BlockId, type OwnPart } from '@/lib/activities';
import { defaultCover, defaultCoverFor, suggestCategory } from '@/lib/categories';
import type { CalendarEntryRef } from '@/lib/calendarConflicts';
import type { ConcertPlan } from '@/lib/concertCatalog';
import { readyCover, readyPlan, type ReadyPlan } from '@/lib/readyPlans';
import type { SuggestionPlan } from '@/lib/gangSuggestion';
import { changedBy, kitOf, otherEvening, pickPatch, unpicked, type Picked, type Pickable } from '@/lib/planSearch';
import type { CatalogShow, ShowDate, ShowPlan } from '@/lib/showCatalog';
import type { PlacePlan } from '@/lib/placeCatalog';
import type { RestaurantPlan } from '@/lib/restaurantCatalog';
import { today, weekday } from '@/lib/dates';
import { lengthOf } from '@/lib/eventLength';
import { upcomingNow } from '@/data/festivals';
import { blankPlan, type FestivalPlan, type FestivalPreset } from '@/lib/festival';
import type { FestivalPicks } from '@/lib/festivalChoices';
import type { OwnQuestion } from '@/lib/guestQuestions';
import { festivalInText, festivalPreset } from '@/lib/festivalCatalog';
import type { SharedPlan } from '@/lib/planDraft';
import type { Price } from '@/lib/price';
import { DEFAULT_REPEAT, type RepeatConfig } from '@/lib/recurrence';
import { suggestDatesForWeekdays, suggestedMonth, type Period } from '@/lib/period';
import type { SignupBefore } from '@/lib/signupUntil';
import { defaultWeeks, isTrip, tripYears, type TripKind } from '@/lib/trip';

/**
 * The event being created. Lives outside the screens so the user can sign in
 * halfway through without losing anything, and so groups can prefill it in one tap.
 * While planning it is also kept on the device (state/savedDraft.ts), so closing the app or
 * reloading the page doesn't lose it either.
 */
export type CreateDraft = {
  title: string;
  /** Optional at creation: where, and a few words for everyone. */
  placeName: string;
  details: string;
  category: CategoryId;
  /** True once the user picked a category/photo themselves — stop auto-suggesting. */
  coverTouched: boolean;
  coverImageUrl: string;
  dateMode: DateMode;
  period: Period;
  optionDates: string[];
  fixedDate: string | null;
  /** The day was chosen before starting (from the calendar): skip «Når passer det?», only the time is left. */
  datePreset: boolean;
  timeHint: TimeHint;
  startTime: string | null;
  /** How long it lasts (minutes); null: no end is said. */
  durationMinutes: number | null;
  groupId: string | null;
  /** People with accounts. */
  memberIds: string[];
  /** Guests without an account (from a group or a past event) — they get personal links. */
  guestIds: string[];
  /** New people without an account, by name. */
  guestNames: string[];
  saveAsGroup: boolean;
  groupName: string;
  /** Set when finding a date for an existing, undecided event. */
  existingEventId: string | null;
  /** «Spontant»: today or tomorrow at a set time. */
  spontaneous: boolean;
  /** «Avklar med noen først»: the days go to one person before anyone is invited. */
  clearance: boolean;
  /** Places in total; null = no limit («Begrens antall plasser»). */
  maxParticipants: number | null;
  /** Everyone taking part can invite. Off: only the organizer and co-hosts. */
  guestsCanInvite: boolean;
  /** «Med appen»: those who get the link need an account before they can say yes (lib/answerWay.ts). */
  appRequired: boolean;
  /** Shown to participants; null = no price. */
  price: Price | null;
  /** "Gjenta arrangementet": off unless the user turns it on. */
  repeat: RepeatConfig & { enabled: boolean };
  /** Where the flow started — used to keep it as short as possible. */
  source: 'new' | 'group' | 'event';
  /** A concrete activity type (Aufguss) with its own steps; null = a general activity as before. */
  activityType: ActivityTypeId | null;
  /** each: every date is its own possible event · poll: alternative dates for one event. */
  activityMode: 'each' | 'poll';
  /** The venue (sauna), saved or new; capacity counts the roles too. */
  venue: { id?: string; name: string; capacity: number | null } | null;
  /** Who is asked to take the role (sauna master): friends, or names that get a link. */
  roleCandidates: { userId: string | null; name: string }[];
  roleNote: string;
  /** Invite the participants now (the default for every date) … */
  inviteNow: boolean;
  /** … unless changed for a single date: date → now (true) / later (false). */
  inviteOverrides: Record<string, boolean>;
  /** A building-block type's own fields (variant, menu, distance …), as text. */
  activityDetails: Record<string, string>;
  /** The name comes from the type's fields («Badstu og kaldkulp») and follows them until the user writes one. */
  titleAuto: boolean;
  /** «Påmelding med frist»: the last day, in days before the party. Only with that part on. */
  signupBefore: SignupBefore;
  /** The first «hvem tar med hva» list. */
  bringItems: string[];
  /** The parts that are on. Read with draftBlocks (lib/draftParts.ts): a type that came without a list has its own until one is changed. */
  blocks: BlockId[];
  /** The organizer has added or taken away a part. */
  partsChosen: boolean;
  /** The program, while that part is on. */
  program: ProgramItem[];
  /** «Lag din egen». */
  ownParts: OwnPart[];
  /** The ready-made plan it was started from (lib/readyPlans.ts). */
  ready: string | null;
  /** The holiday questions guests vote on (middag, dessert, aktiviteter). */
  polls: string[];
  /** Made from something in the phone's calendar («Opprett»): never warn about that entry itself. */
  fromCalendar: CalendarEntryRef | null;
  /** How many days each date option lasts (3 = a weekend from Friday). */
  optionDays: number;
  /** A time for a single date that differs from the rest: date → "12:00". */
  optionTimes: Record<string, string>;
  /** «Svarfrist» in days from now; null = none. */
  deadlineDays: number | null;
  deadlineAction: DeadlineAction;
  /** «Blir noe av hvis minst N»; null = whatever happens. */
  minParticipants: number | null;
  /** «Sted bestemmes sammen»: the places to vote over; null = one place (or none). */
  placeOptions: string[] | null;
  /** «Ferie»: what is decided and what the group chooses. Null for everything else. */
  trip: TripDraft | null;
  /** «Festival»: the days, the tables and the programme. Null for everything else. */
  festival: FestivalDraft | null;
  /** «La gjengen velge» what to do: the ideas to begin with. Null when the organizer knows. */
  choose: ChooseIdea[] | null;
  /** Asked together with the invitation («Avstemninger og spørsmål»). */
  ownQuestions: OwnQuestion[];
  /** From «Forslag til dere» or an evening in Oppdag: the last step says what it is and when, as nobody has filled it in on the way. */
  suggested: boolean;
  /** A place, a table or an evening they chose while writing the name, and the plan as it was before. */
  picked: Picked | null;
  /** «Lagre og send senere»: this one is kept with us (state/planDraft.ts). Null: only on this phone. */
  shared: SharedPlan | null;
};

/** The festival's setup page (create/festival.tsx). The place is `placeName`, the time `startTime`. */
export type FestivalDraft = {
  /** The ready-made one it was filled in from. */
  presetId: string | null;
  startDate: string | null;
  endDate: string | null;
  /** Its days follow the dates above. */
  plan: FestivalPlan;
} & FestivalPicks;

export const blankFestival = (): FestivalDraft => ({ presetId: null, startDate: null, endDate: null, plan: { ...blankPlan('2000-01-01', '2000-01-01'), days: [] } });

/** The same plan once more has the same parts, and a programme to change. Not a holiday or a festival: those have next year's own. */
function sameParts(e: PlannerEvent): Partial<CreateDraft> {
  const type = kitActivity(e.activityType);
  if (!type || !canHaveParts(type) || type.kit.holiday || !(e.activityDetails?.blocks || e.activityDetails?.own?.length)) return {};
  const { fields, program } = e.activityDetails;
  return { activityType: type.id, activityDetails: fields ?? {}, blocks: partsOf(type, e.activityDetails), partsChosen: true, program: program ?? [], ownParts: ownParts(e.activityDetails) };
}

/** Everything a ready-made festival fills in. */
export function fromPreset(p: FestivalPreset): Pick<CreateDraft, 'festival' | 'placeName' | 'startTime' | 'timeHint'> {
  const days = p.plan.days.map((d) => d.date);
  return { festival: { presetId: p.id, startDate: days[0] ?? null, endDate: days[days.length - 1] ?? null, plan: p.plan }, placeName: p.place, startTime: p.startTime, timeHint: p.startTime ? 'exact' : 'any' };
}

export type ChooseIdea = { label: string; url: string | null };

/** The holiday's setup page (create/trip.tsx). The place is `placeName` above. */
export type TripDraft = {
  year: number;
  whenOpen: boolean;
  whereOpen: boolean;
  whatOpen: boolean;
  /** Mondays the group can choose between. */
  weeks: string[];
  startDate: string | null;
  endDate: string | null;
  kind: TripKind | null;
  /** Days until the vote; null = no deadline. */
  suggestDays: number | null;
  links: TripLinkInput[];
};

export function blankTrip(from: string = today()): TripDraft {
  const year = tripYears(from)[0];
  return { year, whenOpen: true, whereOpen: true, whatOpen: true, weeks: defaultWeeks(year, from), startDate: null, endDate: null, kind: null, suggestDays: 10, links: [] };
}

type Actions = {
  /** Empties the plan on screen. The copy on the device stays until the plan is sent or thrown away. */
  reset: () => void;
  /** Puts a saved plan back: its fields on top of an empty plan, so fields added since get their defaults. */
  restore: (saved: Partial<CreateDraft>) => void;
  set: (patch: Partial<CreateDraft>) => void;
  setTitle: (title: string) => void;
  /** Choose (or drop) a concrete activity type, keeping what was typed. */
  chooseActivity: (id: ActivityTypeId | null) => void;
  /** «Fullt opplegg» (or back to «Kjapp invitasjon»): only the parts come or go. Who, when and where are as they were. */
  chooseFull: (full: boolean) => void;
  /** «Ferdige opplegg»: the plan is filled in, under the name they wrote if they wrote one. */
  chooseReady: (plan: ReadyPlan) => void;
  setBlocks: (blocks: BlockId[]) => void;
  toggleDate: (date: string) => void;
  prefillFromGroup: (group: Group, me?: string) => void;
  /** «Gjenta» on a group page: the group as it is now, doing what it did last time, on the same weekday. */
  prefillFromGroupRepeat: (group: Group, last: PlannerEvent, me?: string) => void;
  prefillFromEvent: (event: PlannerEvent, me?: string) => void;
  /** A new plan based on an earlier one (same picture, place, time and people), from step 1. */
  duplicateEvent: (event: PlannerEvent, me?: string) => void;
  /** A new plan from an idea card («Hva frister?»): its name and picture, its own steps, or a repeat. */
  startFromIdea: (idea: { title: string; kit: ActivityTypeId | null; again: PlannerEvent | null }, me?: string) => void;
  /** A festival from Oppdag, or the one that was named: its days, place, programme and prices. */
  chooseFestival: (festival: FestivalPreset) => void;
  /** A new plan for a festival, from its page: straight to its own step. */
  startFromFestival: (festival: FestivalPreset, coverImageUrl: string, /** Friends who want to go. */ memberIds?: string[]) => void;
  /** A concert from Oppdag: the day, the place and the tickets are set, so only who is left (and the time, when it isn't known). */
  startFromConcert: (concert: ConcertPlan, coverImageUrl: string, memberIds?: string[]) => void;
  /** One evening of a show, or a match, from Oppdag: as with a concert. */
  startFromShow: (show: ShowPlan, coverImageUrl: string, memberIds?: string[]) => void;
  /** «Forslag til dere»: the gang, what, where and when, all in one. */
  startFromSuggestion: (group: Group, plan: SuggestionPlan, coverImageUrl: string, me?: string) => void;
  /** A place from Oppdag: what to do and where are set. The day is what is left. */
  startFromPlace: (place: PlacePlan, coverImageUrl: string) => void;
  /** A restaurant from Oppdag, or several that the guests vote over. */
  startFromRestaurants: (plan: RestaurantPlan, coverImageUrl: string) => void;
  /** Something from Oppdag, or an earlier plan, into the plan being made: who comes along, and a day from the calendar, stay. */
  pick: (hit: Pickable, written: string, coverImageUrl: string, me?: string) => void;
  /** Another evening of the show that was picked. */
  pickEvening: (show: CatalogShow, at: ShowDate) => void;
  unpick: () => void;
};

const initial = (): CreateDraft => ({
  title: '',
  placeName: '',
  details: '',
  category: 'hangout',
  coverTouched: false,
  coverImageUrl: defaultCover('hangout'),
  dateMode: 'poll',
  period: { kind: 'month', month: suggestedMonth() },
  optionDates: [],
  fixedDate: null,
  datePreset: false,
  timeHint: 'evening',
  startTime: null,
  durationMinutes: null,
  groupId: null,
  memberIds: [],
  guestIds: [],
  guestNames: [],
  saveAsGroup: false,
  groupName: '',
  existingEventId: null,
  repeat: { ...DEFAULT_REPEAT, enabled: false },
  maxParticipants: null,
  guestsCanInvite: false,
  appRequired: false,
  price: null,
  spontaneous: false,
  clearance: false,
  source: 'new',
  activityType: null,
  activityMode: 'each',
  venue: null,
  roleCandidates: [],
  roleNote: '',
  inviteNow: false,
  inviteOverrides: {},
  signupBefore: 'auto',
  activityDetails: {},
  titleAuto: false,
  bringItems: [],
  blocks: [],
  partsChosen: false,
  program: [],
  ownParts: [],
  ready: null,
  polls: [],
  fromCalendar: null,
  optionDays: 1,
  optionTimes: {},
  deadlineDays: null,
  deadlineAction: 'lock',
  minParticipants: null,
  placeOptions: null,
  trip: null,
  festival: null,
  choose: null,
  ownQuestions: [],
  suggested: false,
  picked: null,
  shared: null,
});

/** An empty plan: what «Planlegg noe» starts from. */
export const blankDraft = initial;

/** How many steps of the create flow lie under what is on screen (app/create/_layout.tsx). */
let flows = 0;
export const enterFlow = () => {
  flows += 1;
  return () => void (flows -= 1);
};

/**
 * What a plan from Oppdag starts from. Found under +, it goes into the plan being made: who it is for, and a day they came
 * with from the calendar, stay. From the page in the bar it is a new one.
 */
function begun(d: CreateDraft): CreateDraft {
  const blank = initial();
  if (!flows || d.source === 'event') return blank;
  const { groupId, memberIds, guestIds, guestNames, saveAsGroup, groupName, source, guestsCanInvite, appRequired, shared, period, optionDates } = d;
  // A day that came with a concert or with «Julaften» was never theirs.
  const own = d.datePreset && !d.suggested && !kitActivity(d.activityType)?.kit.holiday;
  const { dateMode, fixedDate, datePreset, timeHint, startTime, fromCalendar } = d;
  return { ...blank, groupId, memberIds, guestIds, guestNames, saveAsGroup, groupName, source, guestsCanInvite, appRequired, shared, period, optionDates, fromCalendar, ...(own && { dateMode, fixedDate, datePreset, timeHint, startTime }) };
}
const both = (a: string[], b: string[]) => [...new Set([...a, ...b])];

export const useCreateDraft = create<CreateDraft & Actions>((set, get) => ({
  ...initial(),
  reset: () => set(initial()),
  restore: (saved) => {
    const blank = initial();
    const known = Object.fromEntries(Object.entries(saved).filter(([k, v]) => k in blank && v !== undefined));
    set({ ...blank, ...known });
  },
  set: (patch) => set(patch),
  chooseActivity: (id) => {
    const { title: typed, coverTouched, coverImageUrl, maxParticipants, activityType: previousType, festival: previousFestival } = get();
    const type = activityType(id);
    // «bad» → Badstu: the name becomes «Badstu» (or «Badstu og kaldkulp»), not the search.
    const start = type ? startFromText(type, typed) : { title: null, fields: {} };
    // «sommerbris» → the ready-made one, under its own name unless they wrote one.
    const known = type?.kind === 'kit' && type.kit.festival ? festivalInText(upcomingNow(), typed) : null;
    const preset = known && festivalPreset(known);
    const named = preset?.title.toLowerCase().startsWith(typed.trim().toLowerCase()) ? preset.title : null;
    const title = start.title ?? named ?? typed;
    const category = type ? type.category : suggestCategory(title);
    set({
      title,
      titleAuto: start.title !== null,
      activityType: type?.id ?? null,
      category,
      coverImageUrl: coverTouched ? coverImageUrl : defaultCoverFor(title, category, type?.id),
      maxParticipants: type?.requiresPlaces ? (maxParticipants ?? type.defaultPlaces) : null,
      ...(type?.kind !== 'role' && { venue: null, roleCandidates: [], roleNote: '' }),
      price: null,
      activityDetails: start.fields,
      bringItems: firstBring(type),
      blocks: type?.kind === 'kit' ? defaultBlocks(type) : [],
      partsChosen: false,
      ownParts: [],
      ready: null,
      program: type?.kind === 'kit' ? (type.kit.program ?? []) : [],
      polls: type?.kind === 'kit' ? defaultPolls(type) : [],
      clearance: false,
      spontaneous: false,
      repeat: { ...get().repeat, enabled: false },
      trip: type?.kind === 'kit' && type.kit.trip ? (get().trip ?? blankTrip()) : null,
      festival: type?.kind === 'kit' && type.kit.festival ? (get().festival ?? blankFestival()) : null,
      // Where and when a festival was are its own.
      ...(previousFestival?.presetId && previousType === 'festival' && type?.id !== 'festival' && { placeName: '', startTime: null, durationMinutes: null, timeHint: 'evening' as const }),
      ...(preset && fromPreset(preset)),
      choose: null,
    });
    // A holiday has its day: only the time is left to choose («Når på dagen?»).
    const holiday = type?.kind === 'kit' ? type.kit.holiday : undefined;
    if (holiday) {
      set({ dateMode: 'fixed', fixedDate: nextHoliday(holiday, today()), datePreset: true, timeHint: 'exact', startTime: holiday.time, durationMinutes: null });
    } else if (get().datePreset && kitActivity(previousType)?.kit.holiday) {
      // Switched away from a holiday: its day was never chosen by the user.
      set({ dateMode: 'poll', fixedDate: null, datePreset: false, timeHint: 'evening', startTime: null, durationMinutes: null });
    }
  },
  chooseFull: (full) => {
    const { activityType: chosen } = get();
    if (full === !!chosen) return;
    // Something with steps of its own goes altogether: its day and its tickets were never theirs.
    if (!full && chosen !== 'own_plan') return get().chooseActivity(null);
    const type = full ? kitActivity('own_plan')! : null;
    set({ activityType: type?.id ?? null, blocks: type ? defaultBlocks(type) : [], partsChosen: false, program: [], bringItems: [], ownParts: [], activityDetails: {}, ready: null, clearance: false, spontaneous: false });
    get().setTitle(get().title);
  },
  chooseReady: (plan) => {
    const before = readyPlan(get().ready);
    const { title: typed, titleAuto } = get();
    const own = !!typed.trim() && !titleAuto && typed !== before?.title;
    if (!own) set({ title: '' });
    get().chooseActivity(plan.kit);
    const { title, coverTouched, category } = get();
    set({
      ready: plan.id,
      title: title.trim() ? title : plan.title,
      category: plan.category ?? category,
      ...(!coverTouched && { coverImageUrl: readyCover(plan) }),
      ...(plan.blocks && { blocks: plan.blocks }),
      ...(plan.program && { program: plan.program }),
      ...(plan.items && { bringItems: plan.items.filter((i) => i.on).map((i) => i.label) }),
      ...(plan.own && { ownParts: plan.own.map((p, i) => ({ ...p, id: `${plan.id}-${i}` })) }),
    });
  },
  setBlocks: (blocks) => set({ blocks, partsChosen: true }),
  setTitle: (title) => {
    const { coverTouched, category: previous, coverImageUrl, activityType: chosen, ready } = get();
    // A birthday is still one when it is called «Jonas 30 år».
    if (ready) return set({ title, titleAuto: false });
    if (chosen && chosen !== 'own_plan') {
      set({ title, titleAuto: false, coverImageUrl: coverTouched ? coverImageUrl : defaultCoverFor(title, previous, chosen) });
      return;
    }
    // Keep a theme or photo the user chose; otherwise follow the title ("Halloweenfest" → a pumpkin, not just "Fest").
    const category = coverTouched ? previous : suggestCategory(title);
    set({ title, category, coverImageUrl: coverTouched ? coverImageUrl : defaultCoverFor(title, category) });
  },
  toggleDate: (date) => {
    const { optionDates } = get();
    set({ optionDates: optionDates.includes(date) ? optionDates.filter((d) => d !== date) : [...optionDates, date].sort() });
  },
  prefillFromGroup: (group, me) => {
    const category = group.defaults.category ?? suggestCategory(group.defaults.title ?? group.name);
    set({
      ...initial(),
      title: group.defaults.title ?? '',
      category,
      coverImageUrl: defaultCoverFor(group.defaults.title ?? '', category),
      timeHint: group.defaults.timeHint ?? 'evening',
      startTime: group.defaults.startTime ?? null,
      period: { kind: 'next30' },
      optionDates: suggestDatesForWeekdays(group.defaults.preferredWeekdays ?? []),
      groupId: group.id,
      memberIds: group.members.filter((m) => !m.isGuest && m.id !== me).map((m) => m.id),
      guestIds: group.members.filter((m) => m.isGuest).map((m) => m.id),
      source: 'group',
    });
  },
  prefillFromGroupRepeat: (group, last, me) => {
    get().prefillFromGroup(group, me);
    set({
      title: last.title,
      category: last.category,
      coverTouched: true,
      coverImageUrl: last.coverImageUrl,
      placeName: last.location?.name ?? '',
      timeHint: last.timeHint,
      startTime: last.startTime ?? null,
      durationMinutes: lengthOf(last),
      ...sameParts(last),
      // Same rhythm as last time: the same weekday over the coming weeks.
      ...(last.selectedDate ? { optionDates: suggestDatesForWeekdays([weekday(last.selectedDate)]) } : {}),
      ...(isTrip(last) && { activityType: 'trip' as const, trip: blankTrip(), optionDates: [], source: 'new' as const }),
      ...(last.activityType === 'festival' && { activityType: 'festival' as const, festival: blankFestival(), optionDates: [], source: 'new' as const }),
    });
  },
  prefillFromEvent: (event, me) => {
    set({
      ...initial(),
      title: event.title,
      category: event.category,
      coverTouched: true,
      coverImageUrl: event.coverImageUrl,
      timeHint: event.timeHint,
      startTime: event.startTime ?? null,
      durationMinutes: lengthOf(event),
      groupId: event.groupId ?? null,
      memberIds: event.members.map((m) => m.userId).filter((id): id is string => !!id && id !== me),
      guestIds: event.members.filter((m) => !m.userId).map((m) => m.person.id),
      period: { kind: 'next30' },
      // Same rhythm as last time: suggest the same weekday over the coming weeks.
      optionDates: event.selectedDate ? suggestDatesForWeekdays([weekday(event.selectedDate)]) : [],
      existingEventId: event.status === 'draft' ? event.id : null,
      source: 'event',
    });
  },
  duplicateEvent: (event, me) => {
    set({
      ...initial(),
      title: event.title,
      category: event.category,
      coverTouched: true,
      coverImageUrl: event.coverImageUrl,
      placeName: event.location?.name ?? '',
      timeHint: event.timeHint,
      startTime: event.startTime ?? null,
      durationMinutes: lengthOf(event),
      groupId: event.groupId ?? null,
      memberIds: event.members.map((m) => m.userId).filter((id): id is string => !!id && id !== me),
      guestIds: event.members.filter((m) => !m.userId).map((m) => m.person.id),
      source: 'new',
      ...sameParts(event),
      // A holiday again is planned as one, from the beginning.
      ...(isTrip(event) && { activityType: 'trip' as const, trip: blankTrip() }),
      // Next year's festival has other days and prices.
      ...(event.activityType === 'festival' && { activityType: 'festival' as const, festival: blankFestival() }),
    });
  },
  startFromIdea: (idea, me) => {
    const { duplicateEvent, setTitle, chooseActivity } = get();
    const start = begun(get());
    if (idea.again) duplicateEvent(idea.again, me);
    else {
      set(start);
      setTitle(idea.title);
    }
    // Once more with the parts it had: they come with the plan.
    if (!idea.kit || (idea.again && get().partsChosen)) return;
    chooseActivity(idea.kit);
    // A day they came with stays, unless this is something with a day of its own.
    if (start.datePreset && !idea.again && !kitActivity(idea.kit)?.kit.holiday) set({ dateMode: start.dateMode, fixedDate: start.fixedDate, datePreset: true, timeHint: start.timeHint, startTime: start.startTime });
  },
  chooseFestival: (festival) => {
    if (get().activityType !== 'festival') get().chooseActivity('festival');
    set({ title: festival.title, ...fromPreset(festival) });
  },
  startFromFestival: (festival, coverImageUrl, memberIds = []) => {
    const start = { ...begun(get()), dateMode: 'poll' as const, fixedDate: null, datePreset: false, startTime: null };
    set(start);
    get().chooseFestival(festival);
    set({ coverImageUrl, coverTouched: true, memberIds: both(start.memberIds, memberIds) });
  },
  startFromConcert: (c, coverImageUrl, memberIds = []) =>
    set({ ...begun(get()), title: c.title, category: 'concert', coverImageUrl, coverTouched: true, dateMode: 'fixed', fixedDate: c.date, datePreset: true, timeHint: c.time ? 'exact' : 'any', startTime: c.time, placeName: c.place, details: c.details, price: c.price, memberIds: both(begun(get()).memberIds, memberIds), optionDates: [], suggested: true }),
  startFromShow: (s, coverImageUrl, memberIds = []) =>
    set({ ...begun(get()), title: s.title, category: s.category, coverImageUrl, coverTouched: true, dateMode: 'fixed', fixedDate: s.date, datePreset: true, timeHint: s.time ? 'exact' : 'any', startTime: s.time, placeName: s.place, details: s.details, price: s.price, memberIds: both(begun(get()).memberIds, memberIds), optionDates: [], suggested: true }),
  startFromSuggestion: (group, p, coverImageUrl, me) => {
    get().prefillFromGroup(group, me);
    get().setTitle(p.title);
    if (p.kit) get().chooseActivity(p.kit);
    set({
      // Not the gang's usual time and days: a walk is not at eight in the evening.
      title: p.title,
      titleAuto: false,
      ...(p.category && { category: p.category }),
      activityDetails: { ...get().activityDetails, ...p.fields },
      placeName: p.place,
      details: p.details,
      price: p.price,
      coverImageUrl,
      coverTouched: true,
      dateMode: 'fixed',
      fixedDate: p.date,
      datePreset: true,
      optionDates: [],
      timeHint: p.time ? 'exact' : 'any',
      startTime: p.time,
      durationMinutes: null,
      suggested: true,
    });
  },
  startFromPlace: (p, coverImageUrl) => {
    get().startFromIdea({ title: p.title, kit: p.kit, again: null });
    set({ activityDetails: { ...get().activityDetails, ...p.fields }, placeName: p.place, details: p.details, coverImageUrl, coverTouched: true });
  },
  startFromRestaurants: (p, coverImageUrl) => {
    get().startFromIdea({ title: p.title, kit: null, again: null });
    set({ ...(p.places.length > 1 ? { placeOptions: p.places } : { placeName: p.places[0] ?? '' }), details: p.details, coverImageUrl, coverTouched: true });
  },
  pick: (hit, written, coverImageUrl, me) => {
    get().unpick();
    const draft = get();
    const kit = kitOf(hit);
    if (kit !== draft.activityType) get().chooseActivity(kit);
    // A day they came with stays, also when it is «Julaften» they do again.
    if (draft.datePreset && !kitActivity(draft.activityType)?.kit.holiday) set({ dateMode: draft.dateMode, fixedDate: draft.fixedDate, datePreset: true, timeHint: draft.timeHint, startTime: draft.startTime, durationMinutes: draft.durationMinutes });
    const patch = pickPatch(hit, { ...draft, activityDetails: get().activityDetails }, written, coverImageUrl, me);
    const { kind } = hit;
    const id = kind === 'place' ? hit.place.id : kind === 'food' ? hit.restaurant.id : kind === 'concert' ? hit.concert.id : kind === 'show' ? hit.show.id : hit.event.id;
    set(patch);
    set({ picked: { kind, id, name: hit.title, title: patch.title ?? written, place: patch.placeName ?? '', ...changedBy(draft, get(), patch) } });
  },
  pickEvening: (show, at) => set(otherEvening(get(), show, at)),
  unpick: () => {
    const { title, picked } = get();
    set(unpicked(get()));
    // The picture follows the name they have written since then.
    if (picked && title !== picked.title) get().setTitle(title);
  },
}));

/** Everything in the plan, without what the store can do. */
export function draftData(): CreateDraft {
  const state = useCreateDraft.getState() as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.keys(blankDraft()).map((k) => [k, state[k]])) as CreateDraft;
}
