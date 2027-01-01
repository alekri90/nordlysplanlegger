import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RepeatEditor } from '@/components/create/RepeatEditor';
import { ChatLine, openChat, useChatNews } from '@/components/chat/ChatLine';
import { chatPeople } from '@/components/chat/NewChatSheet';
import { ActivityKit } from '@/components/event/ActivityKit';
import { AskRow } from '@/components/event/AskRow';
import { CinemaJoinSheet } from '@/components/kit/CinemaJoin';
import { ActivityRoleCard, RoleBadge, rolePill } from '@/components/event/ActivityRoleCard';
import { AttendeesSheet } from '@/components/event/AttendeesSheet';
import { CalendarConflict } from '@/components/event/CalendarConflict';
import { confirmDecline } from '@/components/event/confirmDecline';
import { EventMenu } from '@/components/event/EventMenu';
import { Missing } from '@/components/Missing';
import { EventMessages } from '@/components/event/EventMessages';
import { ExpenseCard } from '@/components/event/ExpenseCard';
import { PaymentCard } from '@/components/payments/PaymentCard';
import { TripPlan } from '@/components/trip/TripPlan';
import { PayPhoneCard, usePayPhoneFirst } from '@/components/payments/PayPhone';
import { usePlanMoney } from '@/components/payments/usePlanMoney';
import { PhotoViewer } from '@/components/event/PhotoViewer';
import { usePlanParts } from '@/components/event/PlanParts';
import { useActivityChange } from '@/components/event/ChangeActivity';
import { prePollIds } from '@/components/kit/FestivalPre';
import { OrganizeCard } from '@/components/organize/OrganizeCard';
import { SignupCard } from '@/components/signup/SignupCard';
import { PollList, type PollActivity } from '@/components/poll/PollCard';
import { GuestList } from '@/components/event/GuestList';
import type { Company } from '@/components/event/CompanyRow';
import { NoPushSheet } from '@/components/event/NoPushSheet';
import { OrganizerGuestList } from '@/components/event/OrganizerGuestList';
import { RemindSheet, type RemindAbout } from '@/components/event/RemindSheet';
import { UpdateAppCard } from '@/components/event/UpdateAppCard';
import { useWaitlistGate } from '@/components/event/useWaitlistGate';
import { WaitlistGatePanel } from '@/components/event/WaitlistGatePanel';
import { reachOf, tellThemLine, withoutPush } from '@/lib/reach';
import { profilePath } from '@/lib/username';
import { AppRequiredSetting } from '@/components/event/AnswerWay';
import { EventFacts } from '@/components/event/EventFacts';
import { InviteRightsCard, WithoutAppCard } from '@/components/event/InviteRightsCard';
import { datePassed, inviteRightView } from '@/lib/inviteRights';
import { householdLine, PartySheet } from '@/components/kit/KitParty';
import { useReadyMenus } from '@/components/kit/MenuFromPoll';
import { FollowUpCard } from '@/components/tasks/FollowUp';
import { People } from '@/components/tasks/People';
import { TaskTab } from '@/components/tasks/TaskTab';
import { useTasks } from '@/components/tasks/useTasks';
import { askAbout, useAskOnArrival } from '@/components/questions/ask';
import { WaitingRow } from '@/components/questions/WaitingRow';
import { useMemberActions } from '@/components/event/MemberMenu';
import { CompanionsSheet, type CompanyOf } from '@/components/festival/CompanionsSheet';
import { CompanySheet } from '@/components/kit/CompanySheet';
import { PlusOneSheet } from '@/components/kit/PlusOne';
import { isDated, RemindButton, useSendReminder } from '@/components/event/RemindButton';
import { ResultsView } from '@/components/event/ResultsView';
import { RoleCoverSheet, RolePlan } from '@/components/event/RolePlan';
import { SeriesPeopleEditor } from '@/components/event/SeriesPeopleEditor';
import { ShareSheet } from '@/components/event/ShareSheet';
import { ThemeSheet } from '@/components/event/ThemeSheet';
import { Columns, pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Avatar, AvatarStack, BottomBar, Button, Card, Icon, IconButton, InlineActions, LinkedText, ListRow, PageSkeleton, PillTabs, PressableScale, Screen, Sheet, Tag, Text, useToast } from '@/components/ui';
import { repo } from '@/data';
import { queryClient, useAddEventPhotos, useCancelEvent, useDeleteEvent, useEventPeopleStatus, useFestival, useCinema, useCinemaActions, useEvent, useEventKit, useEventMessages, usePolls, useSetActivityTheme, useSetRsvp, useTaskActions, useUpdateEvent, useUpdateEventSeries } from '@/data/hooks';
import type { EventMember, EventSeriesInfo, PlannerEvent, RemindResult, SeriesPeople } from '@/data/types';
import { confirmDestructive } from '@/components/people/PersonSheet';
import { ReportForm } from '@/components/people/ReportSheet';
import { thumb } from '@/lib/categories';
import { formatLong, formatMedium, today } from '@/lib/dates';
import { addEventToCalendar } from '@/lib/eventActions';
import { guestRows } from '@/lib/guestOrder';
import { comingTotal, companyNames, companyNotes } from '@/lib/headcount';
import { partyOf, withWords } from '@/lib/plusOne';
import { SIGNUP_CLOSED, signupClosed, signupNote } from '@/lib/signupUntil';
import { hosts, invitedLine, inviters, withBringers } from '@/lib/inviters';
import { countdown, firstName, timePart } from '@/lib/eventText';
import { isNoNetwork } from '@/lib/network';
import { activityType, blockOn, countsHeads, dietOn, isNewerType, kitActivity, roleActivity, tasksOn } from '@/lib/activities';
import { myHousehold } from '@/lib/eventTasks';
import { ticketOptions, type TicketCounts } from '@/lib/cinema';
import { signupStep } from '@/lib/festivalSignup';
import { priceView } from '@/lib/price';
import { repeatSummary } from '@/lib/recurrence';
import { formatRange, minimumNote, namesText } from '@/lib/planning';
import { lengthOf } from '@/lib/eventLength';
import { isOver, lastsDays } from '@/lib/trip';
import { useIsInCalendar } from '@/state/calendarSync';
import { useCreateDraft } from '@/state/createDraft';
import { useMe } from '@/state/session';
import { gutter, radius, spacing, useColors, useTheme } from '@/theme';

/**
 * One route, one goal per state:
 * polling + organizer → results · polling + guest → the invitation · otherwise the event page.
 */
export default function EventScreen() {
  // `folg`: from a notification about someone it can't reach («Del lenken»): opens their link.
  // `svar`: from one that asks for an answer: what waits comes at once.
  // `chat`: from a push in the browser about something written in the chat.
  const { id, fane, folg, svar, chat } = useLocalSearchParams<{ id: string; fane?: string; folg?: string; svar?: string; chat?: string }>();
  const me = useMe();
  const event = useEvent(id);
  useAskOnArrival(svar === '1' && !!me, { eventId: id });
  if (chat === '1') return <Redirect href={{ pathname: '/event/[id]/chat', params: { id } }} />;

  if (event.isLoading) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  // Loaded before, and only the network is gone: what we have is still right.
  if (!event.data || (event.isError && !isNoNetwork(event.error))) {
    return <Missing query={event} icon="cloud-off" title="Fant ikke arrangementet" body="Det kan ha blitt avlyst eller slettet." action="Prøv igjen" onAction={() => void event.refetch()} />;
  }

  const e = event.data;
  const isOwner = e.organizer.id === me?.id;
  // Medarrangører see and do what the organizer does.
  const isOrganizer = isOwner || !!e.members.find((m) => m.userId === me?.id)?.isCohost;
  if (e.status === 'polling' && isOrganizer) return <ResultsView event={e} />;
  if (e.status === 'polling' && e.inviteToken) return <Redirect href={`/i/${e.inviteToken}`} />;
  return <EventDetail event={e} isOrganizer={isOrganizer} isOwner={isOwner} meId={me?.id} initialTab={fane ? (LINKED[fane] ?? 'plan') : undefined} toPhotos={fane === 'bilder'} followUp={folg} />;
}

type Tab = 'plan' | 'tasks' | 'people' | 'money';
/** From a notification. The photos and the details stand on the plan. */
const LINKED: Record<string, Tab> = { oppgaver: 'tasks', folk: 'people', penger: 'money' };

const NOBODY: Set<string> = new Set();

function EventDetail({ event: e, isOrganizer, isOwner, meId, initialTab, toPhotos, followUp }: { event: PlannerEvent; isOrganizer: boolean; isOwner: boolean; meId?: string; /** From a push. */ initialTab?: Tab; /** «Del bildene»: down to the photos. */ toPhotos?: boolean; /** A member id: opens the sheet to tell them. */ followUp?: string }) {
  const colors = useColors();
  const { scheme } = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>(initialTab ?? 'plan');
  const frame = useFrame();
  const scroll = useRef<ScrollView>(null);
  const openTab = (next: Tab) => {
    setTab(next);
    // On a phone the photo gives way to a small header, so the page starts at the top again.
    if (!frame.columns) scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const photosAt = useRef<View>(null);
  const [photosShown, setPhotosShown] = useState(false);
  const showPhotos = () => {
    if (!toPhotos || photosShown) return;
    setPhotosShown(true);
    setTimeout(() => photosAt.current?.measureInWindow((_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 120), animated: true })), 350);
  };
  // A new link to the same page switches the tab.
  const [linkedTab, setLinkedTab] = useState(initialTab);
  if (linkedTab !== initialTab) {
    setLinkedTab(initialTab);
    if (initialTab) setTab(initialTab);
  }
  const [viewing, setViewing] = useState<number | null>(null);
  const polls = usePolls({ eventId: e.id });
  // «Badstu» won the poll: the organizer can turn the event into Badstu right there.
  const activityChange = useActivityChange(e);
  const pollActivity: PollActivity = { current: e.activityType ?? null, change: activityChange.run, pending: activityChange.pending };
  const [whoOpen, setWhoOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The menu (⚙ for the organizer, ⋯ for guests). iOS can't present one modal while another is
  // still closing (the screen freezes), or navigate under it: the next step waits until it's gone.
  const afterMore = useRef<(() => void) | null>(null);
  const openAfterMore = (open: () => void) => {
    afterMore.current = open;
    setMoreOpen(false);
  };
  const [reporting, setReporting] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [repeatDraft, setRepeatDraft] = useState<EventSeriesInfo | null>(null);
  const updateSeries = useUpdateEventSeries();
  // A festival: coming costs nothing until «Blir du med?» is sent out, and that has a page of its own.
  const festival = !!kitActivity(e.activityType)?.kit.festival;
  const festivalQ = useFestival({ eventId: e.id }, festival);
  // «Sommerfest»: everybody counts, also those somebody brings.
  const heads = countsHeads(activityType(e.activityType), e.activityDetails);
  const withThem = heads ? companyNames(e) : new Map(festivalQ.data?.parties.map((p) => [p.memberId, p.names]));
  // «Legg til følge»: the organizer can write who anybody comes with.
  const [companyOf, setCompanyOf] = useState<CompanyOf | null>(null);
  const company: Company | undefined = (festival || heads) && isOrganizer && e.status !== 'cancelled' && e.status !== 'completed' ? { names: withThem, open: (m) => setCompanyOf({ memberId: m.id }) } : undefined;
  // Who notifications don't reach: the organizer side tells them.
  const peopleStatus = useEventPeopleStatus(e.id, isOrganizer && e.status !== 'completed');
  const noPush = isOrganizer && e.status !== 'completed' ? withoutPush(e.members, peopleStatus.data) : NOBODY;
  const tellThem = tellThemLine(e.members, noPush);
  // A tap on someone opens their profile; organizers hold for a small menu (answer, co-organizer, remove).
  const people = useMemberActions(e, { meId, isOwner, canManage: isOrganizer && e.status !== 'cancelled', noPush, company });
  const [telling, setTelling] = useState<string | null>(followUp ?? null);
  const tellMember = telling && noPush.has(telling) ? (e.members.find((m) => m.id === telling) ?? null) : null;
  const [reminded, setReminded] = useState<RemindResult | null>(null);
  const [remindedAbout, setRemindedAbout] = useState<RemindAbout>('reminder');
  const showUnreached = (result: RemindResult, about: RemindAbout = 'reminder') => {
    setRemindedAbout(about);
    setReminded(result);
  };
  const reminder = useSendReminder(e, showUnreached);
  const remind = { send: () => void reminder.send(), pending: reminder.pending };
  // From «N kommer»: the list closes first, then the profile or the menu opens (same iOS rule as above).
  const afterWho = useRef<(() => void) | null>(null);
  const fromWho = (id: string, ev: GestureResponderEvent, act: (m: EventMember, ev?: GestureResponderEvent) => void) => {
    const m = e.members.find((x) => x.id === id);
    if (!m || (m.userId && m.userId === meId)) return;
    const at = { nativeEvent: { pageX: ev.nativeEvent?.pageX, pageY: ev.nativeEvent?.pageY } } as GestureResponderEvent;
    afterWho.current = () => (act === people.onPress && noPush.has(m.id) ? setTelling(m.id) : act(m, at));
    setWhoOpen(false);
  };
  const holdPerson = people.onLongPress;
  const updateEvent = useUpdateEvent(e.id);
  // «Medarrangører og plasser»: for this event, or every round when it repeats.
  const seriesId = e.series?.id;
  const [rolesOpen, setRolesOpen] = useState(false);
  const [roles, setRoles] = useState<SeriesPeople | null>(null);
  // «Bare med appen», turned in the same sheet and saved with it. Null: as it is.
  const [appOnly, setAppOnly] = useState<boolean | null>(null);
  const [savingRoles, setSavingRoles] = useState(false);
  useEffect(() => {
    if (!rolesOpen || !isOwner) return;
    let alive = true;
    const load = seriesId ? repo.getSeriesPeople(seriesId) : repo.getEventPeople(e.id).then((p) => ({ ...p, maxParticipants: e.maxParticipants ?? null }));
    load.then((p) => alive && setRoles(p)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [rolesOpen, isOwner, e.id, e.maxParticipants, seriesId]);
  const rsvp = useSetRsvp(e.id);
  // Kino: a yes is binding (ticked in a sheet first), and after the booking nobody leaves by themselves.
  const cinemaType = kitActivity(e.activityType)?.kit.cinema ? kitActivity(e.activityType) : null;
  const cinemaQ = useCinema({ eventId: e.id }, !!cinemaType);
  const cinemaActions = useCinemaActions({ eventId: e.id });
  const ticketsBooked = !!cinemaType && !!cinemaQ.data?.booked;
  const [joinOpen, setJoinOpen] = useState(false);
  // Without notifications, and someone lays out the money: a number first, so they can be asked for it.
  const payPhone = usePayPhoneFirst({ eventId: e.id }, firstName(e.organizer.name), !isOrganizer);
  // «Blir du med?» with a price and a time limit: that is where one answers, and nowhere else.
  const over = isOver(e) || e.status === 'cancelled' || e.status === 'completed';
  const signupView = festivalQ.data?.signup ? festivalQ.data : null;
  /** «Kommer»: straight away, or for a cinema trip through the binding sheet. */
  const sayYes = (send: () => void) => (festival ? send() : void payPhone.first(() => (cinemaType ? setJoinOpen(true) : send())));
  // A yes brings the plan's own questions, one card at a time.
  const saidYes = (message: Parameters<typeof toast>[0]) => {
    toast(message);
    void askAbout({ eventId: e.id }, true);
  };
  const cancel = useCancelEvent(e.id);
  const remove = useDeleteEvent(e.id);
  const [themeOpen, setThemeOpen] = useState(false);
  const setTheme = useSetActivityTheme(e.id);
  const addPhotosMutation = useAddEventPhotos(e.id);
  const prefillFromEvent = useCreateDraft((s) => s.prefillFromEvent);
  const duplicateEvent = useCreateDraft((s) => s.duplicateEvent);

  const mine = e.members.find((m) => m.userId === meId);
  const inCalendar = useIsInCalendar(e.id);
  const unseen = mine?.status === 'invited';
  useEffect(() => {
    if (unseen) repo.markEventOpened(e.id).catch(() => {});
  }, [unseen, e.id]);
  const when = e.selectedDate ? (e.endDate && e.endDate > e.selectedDate ? formatRange(e.selectedDate, e.endDate) : formatLong(e.selectedDate)) : e.periodLabel ?? 'Dato ikke bestemt';
  const time = e.startTime || e.selectedDate ? timePart(e, false) : null;

  const findDate = () => {
    // A holiday or a festival again is planned as one, not as a poll about days.
    if (lastsDays(e)) {
      duplicateEvent(e, meId);
      return router.push('/create');
    }
    prefillFromEvent(e, meId);
    router.push('/create/dates');
  };

  const calendar = async () => {
    try {
      const msg = await addEventToCalendar(e);
      if (msg) toast({ message: msg, tone: 'success', icon: 'calendar' });
    } catch {
      toast({ message: 'Fikk ikke tilgang til kalenderen', tone: 'error' });
    }
  };

  const confirmCancel = () => {
    const run = async () => {
      setMoreOpen(false);
      await cancel.mutateAsync();
      toast(tellThem ? { message: `Arrangementet er avlyst. ${tellThem}`, icon: 'bell-off' } : 'Arrangementet er avlyst');
      router.back();
    };
    const body = ['Alle som er invitert får beskjed, og det kan ikke angres.', tellThem].filter(Boolean).join(' ');
    if (Platform.OS === 'web') return confirmDestructive('Avlyse arrangementet?', body, 'Avlys', run);
    Alert.alert('Avlyse arrangementet?', body, [
      { text: 'Nei', style: 'cancel' },
      { text: 'Avlys', style: 'destructive', onPress: run },
    ]);
  };

  // Over or called off: the owner can remove it altogether. Said plainly when others were in it.
  const confirmDelete = () => {
    const others = e.members.filter((m) => m.userId !== meId && (m.status === 'attending' || m.status === 'responded')).length;
    confirmDestructive(
      'Slette arrangementet?',
      others
        ? `Det forsvinner også for de ${others} andre, med beskjeder, bilder og betalinger. Det kan ikke angres.`
        : 'Det forsvinner helt, med beskjeder og bilder. Det kan ikke angres.',
      'Slett',
      async () => {
        setMoreOpen(false);
        try {
          await remove.mutateAsync();
          toast('Arrangementet er slettet');
          router.replace('/(tabs)');
        } catch (err) {
          toast({ message: err instanceof Error ? err.message : 'Kunne ikke slette', tone: 'error' });
        }
      },
    );
  };

  const isPast = e.status === 'completed';
  const canAddToCalendar = !!e.selectedDate && !isPast && !inCalendar;
  // Same rule as the server: organizers any time before it's over, guests only until the date has passed.
  const canInvite = (isOrganizer || (!!e.guestsCanInvite && !!mine && mine.status !== 'declined' && !datePassed(e))) && !isPast && e.status !== 'cancelled';
  // «Inviter flere» in the list: organizers, and the guests who also get the card (coming, may invite).
  const inviteMore = canInvite && (isOrganizer || !!inviteRightView(e, meId));
  // Photos can be shared from the day it happens.
  const canAddPhotos = isPast || (!!e.selectedDate && e.selectedDate <= today() && e.status !== 'cancelled');

  const addPhotos = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 10, quality: 0.7 });
      if (result.canceled || !result.assets.length) return;
      await addPhotosMutation.mutateAsync(result.assets.map((a) => a.uri));
      toast({ message: result.assets.length === 1 ? 'Bildet er delt' : `${result.assets.length} bilder er delt`, tone: 'success', icon: 'image' });
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : 'Kunne ikke dele bildene', tone: 'error' });
    }
  };

  const showRsvp = !isOrganizer && !!mine && e.activityType !== 'trip' && (e.status === 'confirmed' || e.status === 'date_selected') && !isOver(e) && !signupView;
  const waitlist = e.members.filter((m) => m.status === 'waitlisted').sort((a, b) => (a.waitlistedAt ?? '').localeCompare(b.waitlistedAt ?? ''));
  const full = !!e.maxParticipants && (e.placesTaken ?? 0) >= e.maxParticipants;
  // Full, and a push can't reach me: what to do first instead of «Sett meg på venteliste».
  const closed = showRsvp && signupClosed(e);
  const wait = useWaitlistGate({ full: full && showRsvp && !closed, status: mine?.status, organizer: firstName(e.organizer.name) });
  // Then the answer is a card on the page instead of the buttons at the bottom.
  const gated = showRsvp && !!wait.gate && !ticketsBooked;
  // «Du får beskjed» only when a push reaches me (undefined until we know).
  const told = wait.told;
  // Aufguss (a key person confirms), or a type made of building blocks (poker, dinner …).
  const activity = roleActivity(e.activityType);
  const kit = kitActivity(e.activityType);
  // «Ferie»: the questions, the vote and the trip stand on the page, instead of a date and a yes at the bottom.
  const trip = !!kit?.kit.trip;
  const themeSpec = activityType(e.activityType)?.theme ?? null;
  // The sauna master looking at their own evening: not a participant, sees time, place and theme.
  const roleHolder = !!e.activityRole?.mine && !mine && !isOrganizer;
  // The list, who is with whom, and what everybody still has to answer: on every plan.
  const kitRef = { eventId: e.id };
  const by = firstName(e.organizer.name);
  const kitQ = useEventKit(e.status === 'cancelled' || roleHolder ? {} : kitRef);
  const kitData = kitQ.data ?? null;
  const tasks = useTasks(kitData, kitRef, by);
  const taskActions = useTaskActions(e.id);
  const menus = useReadyMenus(kit, e, kitData);
  const [adding, setAdding] = useState(false);
  // «Endre» at the bottom: how many we are, or that we can't come after all.
  const [answerOpen, setAnswerOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const afterAnswer = useRef<(() => void) | null>(null);
  const families = !!kit?.kit.party && !!kitData?.party;
  // «Alle kan ta med én»: who comes with me, and whether I can still change it.
  const myParty = heads && kitData?.plusOne ? partyOf(kitData, kitData.me) : null;
  const myPeople = myParty ? withWords(myParty) : null;
  const canBring = !!myParty && (!!myPeople || !!kitData?.plusOne?.open);
  const canList = e.status !== 'cancelled' && !roleHolder && tasksOn(activityType(e.activityType), e.activityDetails);
  // Guests have nothing to see before there is something on it.
  const showTasks = canList && (kitData ? kitData.bring.length > 0 || (isOrganizer && !isPast && !(trip && e.status === 'draft')) : tab === 'tasks' && kitQ.isPending);
  const waitsAtTasks = menus.length > 0 || !!kitData?.waiting.some((w) => w === 'tasks' || w === 'asked');
  // «Penger» is there when there is something in it, or while somebody writes down the first thing they paid for.
  const moneyOn = e.status !== 'cancelled' && e.status !== 'draft' && !roleHolder;
  const splitOn = moneyOn && (!kit || trip || blockOn(kit, e.activityDetails, 'split'));
  const payOn = moneyOn && !kit?.kit.cinema;
  const money = usePlanMoney(kitRef, { expenses: splitOn, payments: payOn });
  const showMoney = (splitOn || payOn) && (money.any || tab === 'money');
  const at: Tab = (tab === 'tasks' && !showTasks) || (tab === 'money' && !showMoney) ? 'plan' : tab;
  // What the plan doesn't have yet is one row at the bottom instead of an empty box each.
  const messages = useEventMessages(isOrganizer && e.status !== 'cancelled' ? e.id : undefined).data;
  const [writing, setWriting] = useState(false);
  const canTheme = !!themeSpec && (isOrganizer || !!e.activityRole?.mine) && e.status !== 'cancelled' && !isPast;
  // The sauna master fills in their own evening, also when they have a place on it themselves.
  const roleEdits = !isOrganizer && !!e.activityRole?.canEdit && !isPast;
  const [coverOpen, setCoverOpen] = useState(false);
  const saveTheme = async (theme: string | null) => {
    try {
      await setTheme.mutateAsync(theme);
      setThemeOpen(false);
      toast({ message: theme ? `${themeSpec!.label} er lagret` : `${themeSpec!.label} er fjernet`, tone: 'success' });
    } catch {
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };
  // Who is coming: the organizer first, then the rest. Whole names in the list.
  const withHosts = withBringers(e, signupView?.signup?.people);
  const invitedBy = inviters(withHosts, meId);
  const coming = e.members.filter((m) => m.status === 'attending').sort((a, b) => Number(b.role === 'organizer') - Number(a.role === 'organizer'));
  // A festival: those who come with somebody, without an answer of their own, count too.
  const along = festival ? (festivalQ.data?.along ?? 0) : comingTotal(e) - coming.length;
  // Said yes is not enough once a price is sent out: signed up is who the money has come for.
  const seats = signupView ? (signupView.signup!.signedUp ? `${signupView.signup!.signedUp} påmeldt` : 'Påmeldingen er åpen') : null;
  const brings = companyNotes(e);
  const placesLabel = e.maxParticipants
    ? full
      ? `Fullt${waitlist.length ? ` · ${waitlist.length} venter` : ''}`
      : `${Math.max(0, e.maxParticipants - (e.placesTaken ?? 0))} av ${e.maxParticipants} plasser ledige`
    : `${coming.length + along} kommer`;
  const seated = signupView ? new Set((signupView.signup!.people ?? []).filter((p) => p.signedUp && p.memberId).map((p) => p.memberId)) : null;
  // In the list by name, next to whoever invited them. A festival: those who are signed up first.
  const attendees = (seated ? [coming.filter((m) => seated.has(m.id)), coming.filter((m) => !seated.has(m.id))] : [coming]).flatMap((part) => guestRows(part, hosts(withHosts)).map((r) => r.member));
  // «Tir 24. november · kl. 19:00»
  const whenLine = [e.selectedDate ? (e.endDate && e.endDate > e.selectedDate ? formatRange(e.selectedDate, e.endDate) : formatMedium(e.selectedDate)) : (e.periodLabel ?? 'Dato kommer'), time].filter(Boolean).join(' · ');
  // Said yes: then the last day is nothing to think about.
  const lastDayNote = isPast || e.status === 'cancelled' || (!isOrganizer && mine?.status === 'attending') ? null : signupNote(e);
  const minNote = isPast || e.status === 'cancelled' ? null : minimumNote(e);
  // A shared total (Aufguss): total, how many share it, and per person — an estimate until full.
  // A building-block type names its price (the card's heading): «Buy-in», «Banepris».
  const price = e.price ? priceView(e.price, e, !!(activity || kit)) : null;
  // On the photo, like the card on Hjem: the countdown, who has the role, and who's coming.
  const soon = e.status === 'cancelled' || isPast ? null : countdown(e.selectedDate);
  const pill = activity ? rolePill(e.activityType, e.activityRole, isOrganizer) : null;
  const roleRequestId = isOrganizer ? e.activityRole?.requestId : null;
  const rolePress = roleRequestId ? () => router.push({ pathname: '/rolle/[id]', params: { id: roleRequestId } }) : undefined;
  const going = e.status === 'draft' ? e.members.filter((m) => m.status === 'attending' || (trip && m.status === 'responded')) : seated ? coming.filter((m) => seated.has(m.id)) : coming;
  const free = e.maxParticipants ? Math.max(0, e.maxParticipants - (e.placesTaken ?? 0)) : null;
  // The sauna master doesn't see who, only how many.
  const comingCount = roleHolder ? (e.placesTaken ?? null) : going.length ? going.length + along : 0;
  const peopleLine =
    e.status === 'draft'
      ? going.length
        ? `${going.length} er med${trip ? ' på planleggingen' : ''}`
        : 'Ingen har svart'
      : [
          seats && !isPast ? seats : comingCount ? `${comingCount} ${isPast ? 'var med' : 'kommer'}` : comingCount === null ? null : 'Ingen ja ennå',
          isPast || e.status === 'cancelled' ? null : full ? `fullt${waitlist.length ? `, ${waitlist.length} venter` : ''}` : free !== null ? `${free} ${free === 1 ? 'ledig plass' : 'ledige plasser'}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
  const myQueue = mine?.status === 'waitlisted' ? waitlist.findIndex((m) => m.id === mine.id) + 1 : 0;
  const showInterest = !isOrganizer && !!mine && mine.role === 'guest' && e.status === 'draft';
  // Beside the menu on a computer the photo is a card, and what you do stands to the right instead of at the bottom.
  const beside = frame.kind === 'shell';
  const heroHeight = beside ? 340 : Math.round(Math.min(340, Math.max(260, screenHeight * 0.34)));
  const faces = new Map(e.members.map((m) => [m.id, m.person]));
  const invite = inviteMore ? () => router.push(`/event/${e.id}/invite`) : undefined;
  const interested = e.members.filter((m) => m.role === 'guest' && m.status === 'attending').length;
  const notInterested = e.members.filter((m) => m.role === 'guest' && m.status === 'declined').length;

  // «Legg til»: what the plan doesn't have yet, and the sheet where a part is filled in, changed or taken away.
  // (Where the vorspiel is stands with the festival.)
  const inPlan = prePollIds(festivalQ.data);
  const ownPolls = polls.data?.filter((p) => !inPlan.has(p.id)) ?? [];
  const parts = usePlanParts({
    event: e,
    canChange: (isOrganizer || roleEdits) && e.status !== 'cancelled',
    others: [
      roleEdits && { key: 'cover', icon: 'image', tone: 'Mint', label: 'Bilde', hint: 'Velg ditt eget bilde', onPress: () => setCoverOpen(true) },
      roleEdits && canTheme && !e.activityTheme && { key: 'theme', icon: 'star', tone: 'Lilac', label: themeSpec!.label, hint: 'Skriv temaet for kvelden', onPress: () => setThemeOpen(true) },
      isOrganizer && !isPast && !!polls.data && !ownPolls.length && { key: 'vote', icon: 'bar-chart-2', tone: 'Lilac', label: 'Avstemning', hint: 'Lag en avstemning', onPress: () => router.push({ pathname: '/poll/new', params: { eventId: e.id } }) },
      money.canLayOut && !money.any && { key: 'split', icon: 'credit-card', tone: 'Rose', label: 'Utlegg', hint: 'Legg til utlegg', onPress: () => openTab('money') },
      isOrganizer && messages?.length === 0 && !writing && e.members.length > 1 && { key: 'message', icon: 'volume-2', tone: 'Peach', label: 'Beskjed', hint: 'Send en beskjed til alle', onPress: () => setWriting(true) },
    ],
    onAdded: (id) => openTab(id === 'split' ? 'money' : 'tasks'),
    kept: money.any ? { split: 'Kan ikke tas bort når noen har lagt inn utlegg.' } : undefined,
  });
  // Everybody on the plan with an account, and somebody to write to.
  const chatRef = { eventId: e.id };
  const chatOn = e.status !== 'cancelled' && !roleHolder && mine?.status !== 'declined' && chatPeople(e) > 1;
  const news = useChatNews(chatRef);

  const heroPart = (
    <View
      style={{
        minHeight: heroHeight,
        justifyContent: 'flex-end',
        paddingTop: insets.top + 64,
        paddingBottom: spacing.xl,
        paddingHorizontal: gutter,
        borderTopLeftRadius: beside ? radius.xl : 0,
        borderTopRightRadius: beside ? radius.xl : 0,
        borderBottomLeftRadius: radius.xl,
        borderBottomRightRadius: radius.xl,
        overflow: 'hidden',
        backgroundColor: '#201A17',
      }}
    >
      <StatusBar style="light" />
      <Image source={{ uri: e.coverImageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} accessibilityIgnoresInvertColors />
      <LinearGradient
        colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(12,10,9,0.55)', 'rgba(12,10,9,0.92)']}
        locations={[0, 0.2, 0.48, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={{ position: 'absolute', top: insets.top + spacing.xs, left: gutter - 8, right: gutter - 8, flexDirection: 'row', justifyContent: 'space-between' }}>
        <IconButton icon="chevron-left" variant="glass" accessibilityLabel="Tilbake" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {chatOn ? <IconButton icon="message-circle" variant="glass" badge={news} accessibilityLabel="Chat" onPress={() => openChat(chatRef)} /> : null}
          {canInvite ? <IconButton icon="user-plus" variant="glass" accessibilityLabel="Inviter" onPress={() => router.push(`/event/${e.id}/invite`)} /> : null}
          <IconButton icon={isOrganizer ? 'settings' : 'more-horizontal'} variant="glass" accessibilityLabel={isOrganizer ? 'Innstillinger' : 'Mer'} onPress={() => setMoreOpen(true)} />
        </View>
      </View>
      <Animated.View entering={FadeInDown.duration(450)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm }}>
          {soon || e.status === 'cancelled' ? <Tag label={e.status === 'cancelled' ? 'Avlyst' : soon!} tone="glass" /> : null}
          <Avatar name={e.organizer.name} uri={e.organizer.avatarUrl} size={22} />
          <Text variant="footnote" style={{ color: 'rgba(255,255,255,0.85)', flexShrink: 1 }} numberOfLines={1}>
            {isOwner ? 'Du arrangerer' : `Arrangert av ${firstName(e.organizer.name)}`}
          </Text>
        </View>
        <Text variant="display" style={{ color: '#fff' }} numberOfLines={3} accessibilityRole="header">
          {e.title}
        </Text>
        {themeSpec && (e.activityTheme || canTheme) ? (
          <PressableScale
            disabled={!canTheme}
            onPress={() => setThemeOpen(true)}
            accessibilityRole={canTheme ? 'button' : undefined}
            accessibilityLabel={e.activityTheme ? `${themeSpec.label}: ${e.activityTheme}${canTheme ? '. Trykk for å endre' : ''}` : `Legg til ${themeSpec.label.toLowerCase()}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2, alignSelf: 'flex-start' }}
          >
            <Text variant="title3" style={{ color: e.activityTheme ? '#fff' : '#FF9A8B' }}>
              {e.activityTheme ? `${themeSpec.label}: ${e.activityTheme}` : `+ Legg til ${themeSpec.label.toLowerCase()}`}
            </Text>
            {e.activityTheme && canTheme ? <Icon name="edit-2" size={14} tint="rgba(255,255,255,0.6)" /> : null}
          </PressableScale>
        ) : null}
        {pill ? <RoleBadge pill={pill} onPress={rolePress} style={{ marginTop: spacing.md }} /> : null}
        <PressableScale
          onPress={() => setWhoOpen(true)}
          disabled={roleHolder}
          scaleTo={0.97}
          accessibilityRole={roleHolder ? 'text' : 'button'}
          accessibilityLabel={roleHolder ? peopleLine : `${peopleLine}. Se hvem`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg, alignSelf: 'flex-start' }}
        >
          {going.length ? <AvatarStack people={going.map((m) => m.person)} size={28} max={5} /> : null}
          <Text variant="subhead" style={{ color: 'rgba(255,255,255,0.92)' }}>
            {peopleLine}
          </Text>
          {roleHolder ? null : <Icon name="chevron-right" size={16} tint="rgba(255,255,255,0.6)" />}
        </PressableScale>
      </Animated.View>
    </View>
  );
  const smallHeader = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingTop: insets.top + spacing.xs, paddingHorizontal: gutter - 10 }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <IconButton icon="chevron-left" accessibilityLabel="Tilbake" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="headline" numberOfLines={1} accessibilityRole="header">
          {e.title}
        </Text>
        <Text variant="footnote" color="textSecondary" numberOfLines={1}>
          {whenLine}
        </Text>
      </View>
      {chatOn ? <IconButton icon="message-circle" badge={news} accessibilityLabel="Chat" onPress={() => openChat(chatRef)} /> : null}
      <IconButton icon={isOrganizer ? 'settings' : 'more-horizontal'} accessibilityLabel={isOrganizer ? 'Innstillinger' : 'Mer'} onPress={() => setMoreOpen(true)} />
    </View>
  );
  // Before a holiday is decided there is nothing here that its own cards don't say.
  const factsPart = trip && e.status === 'draft' ? null : (
    <EventFacts
      when={whenLine}
      onAddToCalendar={canAddToCalendar ? calendar : undefined}
      inCalendar={inCalendar}
      whenAction={isOrganizer && !trip && !e.startTime && e.selectedDate && !isPast && e.status !== 'cancelled' ? { label: 'Sett tid', onPress: () => router.push(`/event/${e.id}/edit`) } : undefined}
      place={e.location ? { name: e.location.name, detail: e.location.detailsPending ? 'Ikke helt bestemt – detaljer kommer' : null, address: e.location.address, people: e.members.map((m) => m.person.name) } : null}
      price={price ? { view: price, title: kit?.kit.price?.label ?? 'Pris', exempt: mine?.paysShare === false } : null}
      notes={[
        ...(lastDayNote ? [{ icon: 'clock' as const, text: lastDayNote }] : []),
        ...(minNote ? [{ icon: minNote.reached ? ('check-circle' as const) : ('users' as const), text: minNote.text }] : []),
        ...(e.series && e.series.status !== 'ended' ? [{ icon: 'repeat' as const, text: `${repeatSummary(e.series, e.selectedDate)}${e.series.status === 'paused' ? ' · på pause' : ''}` }] : []),
      ]}
    />
  );
  const gatedPart = gated ? (
    <Card style={{ marginTop: spacing.md }}>
      <WaitlistGatePanel
        wait={wait}
        places={e.maxParticipants}
        token={e.inviteToken}
        declined={mine!.status === 'declined'}
        pending={rsvp.isPending}
        onDecline={() => confirmDecline(firstName(e.organizer.name), true, () => rsvp.mutate(false, { onSuccess: () => toast('Svaret ditt er sendt') }))}
      />
    </Card>
  ) : null;
  const rightsPart = roleHolder ? null : (
    <InviteRightsCard
      along={along}
      event={e}
      meId={meId}
      isOwner={isOwner}
      noPush={noPush}
      onInvite={() => router.push(`/event/${e.id}/invite`)}
      onShareLink={() => setShareOpen(true)}
      style={{ marginTop: spacing.md }}
    />
  );
  const rolePart = activity && e.status !== 'cancelled' && e.activityRole && e.activityRole.status !== 'confirmed' && !e.activityRole.mine ? (
    <ActivityRoleCard activity={e.activityType} role={e.activityRole} isOrganizer={isOrganizer} style={{ marginTop: spacing.xl }} />
  ) : null;
  const kitPart = trip && e.status !== 'cancelled' ? (
    <TripPlan
      kitRef={{ eventId: e.id }}
      eventId={e.id}
      organizerName={firstName(e.organizer.name)}
      onQuestions={() => router.push({ pathname: '/event/[id]/ferie', params: { id: e.id } })}
      onShare={() => setShareOpen(true)}
      onRemind={() => void reminder.send()}
      reminding={reminder.pending}
      closed={isPast}
      style={{ marginTop: e.status === 'draft' ? spacing.sm : spacing.xl }}
    />
  ) : kit && e.status !== 'cancelled' ? (
    <ActivityKit event={e} type={kit} isOrganizer={isOrganizer} onPart={parts.open} style={{ marginTop: spacing.xl }} />
  ) : activity && e.status !== 'cancelled' ? (
    <RolePlan activity={activity.id} details={e.activityDetails} date={e.selectedDate} onPart={parts.open} style={{ marginTop: spacing.xl }} />
  ) : isNewerType(e.activityType) && e.status !== 'cancelled' ? (
    <UpdateAppCard style={{ marginTop: spacing.xl }} />
  ) : null;
  const readyPart = activity && isOrganizer && canInvite && e.activityRole?.status === 'confirmed' && !e.members.some((m) => m.role !== 'organizer') ? (
    <Card style={{ marginTop: spacing.md, gap: spacing.md }}>
      <Text variant="headline">Klar for invitasjon</Text>
      <Text variant="footnote" color="textSecondary">
        {activity.role.definite.charAt(0).toUpperCase() + activity.role.definite.slice(1)} har sagt ja. Inviter deltagerne når du vil – de ser at det er bekreftet.
      </Text>
      <Button variant="ink" icon="user-plus" title="Inviter deltagere" onPress={() => router.push(`/event/${e.id}/invite`)} />
    </Card>
  ) : null;
  const againPart = isPast && e.series?.status === 'active' ? (
    <Card muted style={{ marginTop: spacing.xl, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Icon name="repeat" size={18} color="textSecondary" />
      <Text variant="subhead" color="textSecondary" style={{ flex: 1 }}>
        Neste gang lages automatisk – du finner den på Hjem.
      </Text>
    </Card>
  ) : isPast && e.groupId ? (
    <Card style={{ marginTop: spacing.xl, backgroundColor: colors.feature, borderWidth: 0 }}>
      <Text variant="title3" style={{ color: colors.textOnFeature }}>
        Skal vi finne neste dato?
      </Text>
      <Text variant="subhead" style={{ color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>
        Samme gjeng, samme greie. Ett trykk, så er planleggingen i gang.
      </Text>
      <Button title="Finn neste dato" icon="refresh-cw" size="md" onPress={findDate} style={{ marginTop: spacing.lg }} />
    </Card>
  ) : isPast ? (
    <Card style={{ marginTop: spacing.xl, backgroundColor: colors.feature, borderWidth: 0 }}>
      <Text variant="title3" style={{ color: colors.textOnFeature }}>
        Skal dere gjøre dette igjen?
      </Text>
      <Text variant="subhead" style={{ color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>
        Lag en gjeng av de {e.members.length} som var med, så er neste gang ett trykk.
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
        <Button title="Lag gruppe av gjengen" icon="users" size="md" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/group/new', params: { fromEvent: e.id } })} />
        {isPast ? <Button title="Finn dato" variant="light" size="md" fullWidth={false} onPress={findDate} /> : null}
      </View>
    </Card>
  ) : null;
  const payPhonePart = !isOrganizer && (mine?.status === 'attending' || mine?.status === 'responded') ? <PayPhoneCard kitRef={{ eventId: e.id }} onlyOwing={festival && !signupStep(signupView?.signup, over)?.back.ore} payee={firstName(e.organizer.name)} style={{ marginTop: spacing.xl }} /> : null;
  const listed = money.list === 'expenses';
  const paymentPart = payOn ? <PaymentCard key="payment" kitRef={kitRef} eventId={e.id} listed={listed} answers={money.answers} style={{ marginTop: spacing.xl }} /> : null;
  const expensePart = splitOn ? <ExpenseCard key="expenses" kitRef={kitRef} startOpen hasPrice={!!e.price} listed={money.list === 'payments'} onUnreached={isDated(e) || isPast ? (r) => showUnreached(r, 'expenses') : undefined} pictures={Object.fromEntries(e.members.map((m) => [m.id, m.person.avatarUrl]))} split={isOrganizer && (trip || kit?.kit.party) ? { event: e, typeId: kit!.id } : null} style={{ marginTop: spacing.xl }} /> : null;
  // Before it is collected: what was laid out and who pays whom, and then «Krev inn». What I am asked stands first.
  const moneyPart = <>{listed || money.note?.button === 'Svar' ? [expensePart, paymentPart] : [paymentPart, expensePart]}</>;
  const messagesPart = e.status !== 'cancelled' && !roleHolder ? <EventMessages eventId={e.id} isOrganizer={isOrganizer} writing={writing} onWriting={setWriting} tellThem={tellThem} style={{ marginTop: spacing.xl }} /> : null;
  const pollsPart = e.status !== 'cancelled' && !roleHolder && ownPolls.length ? (
    <View style={{ marginTop: spacing.xl }}>
      <PollList polls={ownPolls} pollRef={{ eventId: e.id }} canCreate={isOrganizer && !isPast} activity={isOrganizer && !isPast && !e.activityDetails?.blocks ? pollActivity : undefined} fold />
    </View>
  ) : null;
  const holderPart = roleHolder ? (
    <View>
      {e.description ? (
        <Card style={{ marginTop: spacing.md }}>
          <LinkedText variant="body">{e.description}</LinkedText>
        </Card>
      ) : null}
      {kitPart}
      {roleEdits ? parts.tiles({ marginTop: spacing.xl }, { title: 'Gjør kvelden til din', text: 'Alle som er med eller blir invitert, ser det du legger inn.' }) : null}
      <Card style={{ marginTop: spacing.xl, paddingVertical: spacing.xs }}>
        <ListRow icon="user" title={`Arrangert av ${firstName(e.organizer.name)}`} subtitle="Styrer dato, tid, sted, pris og gjester" />
        {e.activityRole?.token ? (
          <ListRow
            icon="edit-3"
            title="Endre svaret ditt"
            subtitle="Kan du likevel ikke? Si fra, så finner arrangøren en annen."
            chevron
            onPress={() => router.push({ pathname: '/r/[token]', params: { token: e.activityRole!.token! } })}
          />
        ) : null}
      </Card>
    </View>
  ) : null;
  const aboutPart = e.description ? (
    <Card style={{ marginTop: spacing.md }}>
      <LinkedText variant="body">{e.description}</LinkedText>
    </Card>
  ) : null;
  const addPart = e.status === 'cancelled' || roleHolder ? null : parts.tiles({ marginTop: spacing.xxl });
  const photosPart = e.photos.length || canAddPhotos ? (
    <View ref={photosAt} onLayout={showPhotos} collapsable={false} style={{ marginTop: spacing.xl, gap: spacing.md }}>
      <Text variant="title3" accessibilityRole="header">
        Bilder
      </Text>
      {canAddPhotos ? <Button title="Del bilder" icon="image" variant="secondary" size="md" loading={addPhotosMutation.isPending} onPress={addPhotos} /> : null}
      {e.photos.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {e.photos.map((p, i) => (
            <PressableScale key={p} onPress={() => setViewing(i)} scaleTo={0.97} accessibilityRole="imagebutton" accessibilityLabel={`Bilde ${i + 1} av ${e.photos.length}`} style={{ width: beside ? '32%' : '48.6%', aspectRatio: 1 }}>
              <Image source={{ uri: thumb(p, 500) }} style={{ width: '100%', height: '100%', borderRadius: radius.md }} contentFit="cover" />
            </PressableScale>
          ))}
        </View>
      ) : null}
    </View>
  ) : null;

  // Above the tabs, on the plan: what somebody has to do something about.
  const moneyRow = money.note && at !== 'money' ? <AskRow title={money.note.text} button={money.note.button} onPress={() => openTab('money')} style={{ marginBottom: spacing.md }} /> : null;
  const signupPart = signupView && !roleHolder ? (
    <>
      {isOwner ? <OrganizeCard v={signupView} event={e} closed={over} style={{ marginBottom: spacing.md }} /> : <SignupCard v={signupView} kitRef={{ eventId: e.id }} closed={over} style={{ marginBottom: spacing.md }} />}
    </>
  ) : null;
  const waitingPart = kitData && !isPast ? (
    <>
      <WaitingRow eventId={e.id} kit={kitData} polls={ownPolls} us={tasks.us} onAnswer={() => router.push({ pathname: '/svar', params: { event: e.id, stay: '1' } })} style={{ marginBottom: spacing.md }} />
      {isOrganizer && isDated(e) ? (
        <View style={{ marginBottom: kitData.tasks?.missing.length ? spacing.md : 0 }}>
          <FollowUpCard kit={kitData} remind={remind} />
        </View>
      ) : null}
    </>
  ) : null;
  const tabsPart = roleHolder ? null : (
    <PillTabs<Tab>
      value={at}
      onChange={openTab}
      items={[
        { id: 'plan', label: 'Plan' },
        ...(showTasks ? [{ id: 'tasks' as const, label: 'Oppgaver', ...(waitsAtTasks ? { dot: true, says: 'Oppgaver, venter på deg' } : {}) }] : []),
        { id: 'people', label: 'Folk' },
        ...(showMoney ? [{ id: 'money' as const, label: 'Penger', ...(money.note ? { dot: true, says: 'Penger, venter på deg' } : {}) }] : []),
      ]}
    />
  );
  const tasksPart = (
    <TaskTab
      kit={kitData}
      event={e}
      type={activityType(e.activityType)}
      tasks={tasks}
      faces={faces}
      closed={isPast}
      adding={adding}
      onAdding={setAdding}
      addHere={beside}
      remind={remind}
      onUnreached={showUnreached}
      style={{ marginTop: spacing.xl }}
    />
  );
  // On a phone «Inviter flere» stands at the bottom for the organizer.
  const inviteHere = beside || !isOrganizer ? invite : undefined;
  const guestList = isOrganizer ? (
    <OrganizerGuestList
      event={withHosts}
      meId={meId}
      status={peopleStatus.data}
      noPush={noPush}
      pendingAction={signupView ? (isOwner ? <Button title="Se påmeldte" size="sm" variant="secondary" onPress={() => router.push({ pathname: '/event/[id]/pameldte', params: { id: e.id } })} /> : null) : <RemindButton event={e} onUnreached={showUnreached} />}
      onPressMember={people.onPress}
      onPressNoPush={(m) => setTelling(m.id)}
      onLongPressMember={people.onLongPress}
      canHold={people.canHold}
      along={withThem}
      saidYes={!!signupView}
      onInvite={families ? undefined : inviteHere}
      foldComing={families}
    />
  ) : (
    <GuestList event={withHosts} meId={meId} interest={e.status === 'draft'} saidYes={!!signupView} along={withThem} onPressMember={people.onPress} onInvite={families ? undefined : inviteHere} hideComing={families} />
  );
  const peoplePart = (
    <>
      {rightsPart}
      {kitData ? (
        <People
          kit={kitData}
          kitRef={kitRef}
          plan={{ title: e.title, date: e.selectedDate }}
          by={by}
          us={tasks.us}
          families={families}
          diet={dietOn(activityType(e.activityType), e.activityDetails)}
          closed={isPast || e.status === 'cancelled'}
          declined={e.members.filter((m) => m.status === 'declined').length}
          faces={faces}
          onInvite={inviteHere}
          onMyCompany={company && heads && kitData.me ? () => setCompanyOf({ memberId: kitData.me! }) : undefined}
          style={{ marginTop: spacing.xl }}
        >
          {guestList}
        </People>
      ) : (
        <View style={{ marginTop: spacing.xl }}>{guestList}</View>
      )}
      {isOwner ? <WithoutAppCard event={e} onPress={() => router.push({ pathname: '/event/[id]/invite', params: { id: e.id, names: '1' } })} style={{ marginTop: spacing.xl }} /> : null}
    </>
  );
  // The answer, or the organizer's next step: at the bottom of the screen, or first in the right column on a computer.
  const mineHome = kitData ? myHousehold(kitData) : null;
  const cantAfterAll = () =>
    confirmDestructive(
      tasks.us ? 'Kan dere ikke likevel?' : 'Kan du ikke likevel?',
      `${by} får beskjed om at du ikke kommer.${kitData?.bring.some((b) => b.mine) ? ' Det du har tatt på lista, blir ledig igjen.' : ''}`,
      'Meld meg av',
      () => rsvp.mutate(false, { onSuccess: () => toast(`${by} har fått beskjed`) }),
    );
  const organizerBar = !isOrganizer || isPast || beside ? null : at === 'tasks' ? (
    kitData?.bring.length ? <Button title="Ny oppgave" icon="plus" onPress={() => setAdding(true)} /> : null
  ) : at === 'people' && invite ? (
    <Button title="Inviter flere" icon="user-plus" onPress={invite} />
  ) : null;
  const actionsPart = organizerBar ? <BottomBar>{organizerBar}</BottomBar> : trip || (isOrganizer && at !== 'plan' && !beside) ? null : e.status === 'draft' && isOrganizer ? (
    <BottomBar>
      {interested || notInterested ? (
        <Text variant="callout" align="center" color="textSecondary">
          {[interested ? `${interested} er med` : null, notInterested ? `${notInterested} ikke denne gangen` : null].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      <Button title="Finn dato" icon="calendar" onPress={findDate} accessibilityHint="Velg mulige dager. Alle som ikke har sagt nei, får spørsmål om datoene." />
    </BottomBar>
  ) : showInterest ? (
    <BottomBar>
      <Text variant="callout" align="center" color="textSecondary">
        {mine!.status === 'attending'
          ? told === false
            ? `Du er med. ${firstName(e.organizer.name)} foreslår datoer her.`
            : `Du er med. Du får beskjed når ${firstName(e.organizer.name)} foreslår datoer.`
          : mine!.status === 'declined'
            ? 'Du har sagt ikke denne gangen'
            : 'Datoen er ikke satt ennå – er du med?'}
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button
          title="Ikke denne gangen"
          variant={mine!.status === 'declined' ? 'ink' : 'secondary'}
          style={{ flex: 1 }}
          disabled={rsvp.isPending}
          onPress={() =>
            mine!.status === 'declined' || confirmDecline(firstName(e.organizer.name), true, () => rsvp.mutate(false, { onSuccess: () => toast(`${firstName(e.organizer.name)} har fått svaret ditt`) }))
          }
        />
        <Button
          title="Jeg er med"
          icon="check"
          variant={mine!.status === 'attending' ? 'ink' : 'primary'}
          style={{ flex: 1 }}
          loading={rsvp.isPending || payPhone.checking}
          onPress={() => sayYes(() => rsvp.mutate(true, { onSuccess: () => saidYes({ message: `Supert! ${firstName(e.organizer.name)} vet at du er med.`, tone: 'success' }) }))}
        />
      </View>
    </BottomBar>
  ) : showRsvp && mine!.status === 'waitlisted' ? (
    <BottomBar>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Icon name="clock" size={22} color="textSecondary" />
        <View style={{ flex: 1 }}>
          <Text variant="headline">Du står på venteliste{myQueue ? ` (nr. ${myQueue})` : ''}</Text>
          <Text variant="footnote" color="textSecondary">
            {told === undefined ? 'Den første i køen får plassen når noen melder seg av.' : told ? 'Du får beskjed hvis det blir ledig plass.' : `Du får ikke varsler, så ${firstName(e.organizer.name)} må si fra hvis det blir plass.`}
          </Text>
        </View>
        <Button
          title="Meld av"
          variant="secondary"
          size="sm"
          loading={rsvp.isPending}
          onPress={() => confirmDecline(firstName(e.organizer.name), true, () => rsvp.mutate(false, { onSuccess: () => toast('Du er meldt av ventelisten') }))}
        />
      </View>
    </BottomBar>
  ) : showRsvp && mine!.status === 'attending' ? (
    // Answered yes: a quiet confirmation, and a way out that tells the organizer.
    <BottomBar>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Icon name="check-circle" size={22} color="success" />
        <View style={{ flex: 1 }}>
          <Text variant="headline">{ticketsBooked ? 'Billetten din er bestilt' : families && tasks.us ? 'Dere kommer' : myPeople ? `Du kommer med ${myPeople}` : 'Du kommer'}</Text>
          {families && mineHome?.set ? (
            <Text variant="footnote" color="textSecondary">
              {householdLine(mineHome)}
            </Text>
          ) : null}
        </View>
        {ticketsBooked ? null : families || canBring ? (
          <Button title="Endre" accessibilityLabel="Endre svaret" variant="secondary" size="sm" loading={rsvp.isPending} onPress={() => setAnswerOpen(true)} />
        ) : (
          <Button title="Kan ikke likevel" variant="secondary" size="sm" loading={rsvp.isPending} onPress={cantAfterAll} />
        )}
      </View>
    </BottomBar>
  ) : gated ? null : closed ? (
    // Too late for a yes. «Kan ikke» never is, and the organizer can always add somebody.
    <BottomBar>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Icon name="lock" size={22} color="textSecondary" />
        <View style={{ flex: 1 }}>
          <Text variant="headline">{SIGNUP_CLOSED}</Text>
          <Text variant="footnote" color="textSecondary">
            {mine!.status === 'declined' ? 'Du har sagt at du ikke kan.' : `Spør ${by} om du vil være med likevel.`}
          </Text>
        </View>
        {mine!.status === 'declined' ? null : <Button title="Kan ikke" variant="secondary" size="sm" loading={rsvp.isPending} onPress={() => confirmDecline(by, true, () => rsvp.mutate(false, { onSuccess: () => toast('Svaret ditt er sendt') }))} />}
      </View>
    </BottomBar>
  ) : showRsvp ? (
    <BottomBar>
      {mine!.status !== 'declined' ? <CalendarConflict when={{ date: e.selectedDate!, startTime: e.startTime, durationMinutes: lengthOf(e), timeHint: e.timeHint, eventId: e.id }} /> : null}
      <Text variant="callout" align="center" color="textSecondary">
        {mine!.status === 'declined' ? 'Du har sagt at du ikke kan' : e.spontaneous ? 'Er du gira?' : 'Kommer du?'}
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button
          title="Kan ikke"
          variant={mine!.status === 'declined' ? 'ink' : 'secondary'}
          style={{ flex: 1 }}
          disabled={rsvp.isPending}
          onPress={() => mine!.status === 'declined' || confirmDecline(firstName(e.organizer.name), true, () => rsvp.mutate(false, { onSuccess: () => toast('Svaret ditt er sendt') }))}
        />
        <Button
          title={ticketsBooked ? 'Billettene er bestilt' : full ? 'Sett meg på venteliste' : e.spontaneous ? 'Jeg blir med' : 'Kommer'}
          icon={ticketsBooked ? 'lock' : full ? 'clock' : 'check'}
          variant={mine!.status === 'attending' ? 'ink' : 'primary'}
          style={{ flex: 1 }}
          disabled={ticketsBooked}
          loading={rsvp.isPending || payPhone.checking}
          onPress={() =>
            sayYes(() =>
              rsvp.mutate(true, {
                onSuccess: () => saidYes(full ? { message: 'Du står på ventelisten – du får beskjed om det blir plass', icon: 'clock' } : { message: 'Så gøy! Vi sees.', tone: 'success' }),
                onError: (err) => toast({ message: err instanceof Error ? err.message : 'Kunne ikke sende svaret', tone: 'error' }),
              }),
            )
          }
        />
      </View>
    </BottomBar>
  ) : null;

  /** What stands to the right on a computer is left out of the plan there. */
  const planPart = (side: boolean) => (
    <>
      {chatOn ? <ChatLine chat={chatRef} style={{ marginTop: spacing.lg }} /> : null}
      {side ? null : <View style={{ marginTop: spacing.lg }}>{factsPart}</View>}
      {aboutPart}
      {isOrganizer ? null : messagesPart}
      {kitPart}
      {isOrganizer ? messagesPart : null}
      {pollsPart}
      {side ? null : payPhonePart}
      {photosPart}
      {side ? null : againPart}
      {addPart}
    </>
  );
  const tabContent = (side: boolean) => (at === 'tasks' ? tasksPart : at === 'people' ? peoplePart : at === 'money' ? moneyPart : planPart(side));
  const above = (
    <>
      {gatedPart}
      {rolePart}
      {readyPart}
      {gatedPart || rolePart || readyPart ? <View style={{ height: spacing.md }} /> : null}
      {at === 'plan' && !frame.columns ? <>{signupPart}{moneyRow}{waitingPart}</> : null}
    </>
  );

  return (
    <Screen edges={[]}>
      {beside ? (
        <ScrollView ref={scroll} contentContainerStyle={pageContent(frame)}>
          {frame.columns ? (
            <Columns
              gap={0}
              main={
                <>
                  {heroPart}
                  <View style={{ height: spacing.lg }} />
                  {roleHolder ? <>{rolePart}{holderPart}</> : <>{above}{tabsPart}{tabContent(true)}</>}
                </>
              }
              side={
                <>
                  {actionsPart ? <View style={{ marginBottom: spacing.md }}><InlineActions>{actionsPart}</InlineActions></View> : null}
                  {roleHolder ? null : <>{signupPart}{moneyRow}{waitingPart}</>}
                  {factsPart}
                  {againPart}
                  {payPhonePart}
                </>
              }
            />
          ) : (
            <>
              {heroPart}
              {actionsPart ? <View style={{ marginTop: spacing.lg }}><InlineActions>{actionsPart}</InlineActions></View> : null}
              <View style={{ height: spacing.lg }} />
              {roleHolder ? <>{factsPart}{rolePart}{holderPart}</> : <>{above}{tabsPart}{tabContent(false)}</>}
            </>
          )}
        </ScrollView>
      ) : (
        <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: 140 }}>
          {at === 'plan' ? heroPart : smallHeader}
          <View style={{ paddingHorizontal: gutter, paddingTop: at === 'plan' ? spacing.lg : spacing.md }}>
            {roleHolder ? <>{factsPart}{rolePart}{holderPart}</> : <>{at === 'plan' ? above : null}{tabsPart}{tabContent(false)}</>}
          </View>
        </ScrollView>
      )}

      <PhotoViewer photos={e.photos} index={viewing} onClose={() => setViewing(null)} />
      {roleEdits ? <RoleCoverSheet event={e} visible={coverOpen} onClose={() => setCoverOpen(false)} /> : null}

      {themeSpec ? (
        <ThemeSheet
          visible={themeOpen}
          onClose={() => setThemeOpen(false)}
          activity={e.activityType}
          value={e.activityTheme ?? null}
          subtitle={`${e.title} · ${when}`}
          loading={setTheme.isPending}
          onSave={saveTheme}
        />
      ) : null}

      {beside ? null : actionsPart}

      {cinemaType ? (
        <CinemaJoinSheet
          visible={joinOpen}
          onClose={() => setJoinOpen(false)}
          options={ticketOptions(e.price?.mode === 'per_person' ? e.price.amountOre : null, e.activityDetails?.fields)}
          organizerName={firstName(e.organizer.name)}
          bookBy={e.activityDetails?.fields?.bookBy}
          waitlist={full}
          loading={rsvp.isPending || cinemaActions.ticket.isPending}
          onJoin={async (counts: TicketCounts) => {
            try {
              await rsvp.mutateAsync(true);
              // The box was ticked: stored with the ticket type, after the yes.
              await cinemaActions.ticket.mutateAsync({ action: 'accept', counts });
              setJoinOpen(false);
              toast(full ? { message: 'Du står på ventelisten – du får beskjed om det blir plass', icon: 'clock' } : { message: `Du er med! ${firstName(e.organizer.name)} bestiller billettene.`, tone: 'success' });
            } catch (err) {
              toast({ message: err instanceof Error ? err.message : 'Noe gikk galt', tone: 'error' });
            }
          }}
        />
      ) : null}
      {payPhone.element}
      <ShareSheet visible={shareOpen} onClose={() => setShareOpen(false)} event={e} />
      {people.element}
      <NoPushSheet
        event={e}
        member={tellMember}
        status={peopleStatus.data}
        company={company}
        onClose={() => setTelling(null)}
        onProfile={(m) => m.person.username && router.push(profilePath(m.person.username) as never)}
        onManage={(m) => people.openMenu(m)}
        canManage={people.canHold}
        onRename={people.rename}
        canRename={people.canRename}
      />
      {!company ? null : !heads ? (
        <CompanionsSheet event={e} open={companyOf} onClose={() => setCompanyOf(null)} />
      ) : kitData ? (
        <CompanySheet event={e} kit={kitData} memberId={companyOf?.memberId ?? null} onClose={() => setCompanyOf(null)} />
      ) : null}
      <RemindSheet event={e} result={reminded} about={remindedAbout} onClose={() => setReminded(null)} />
      {families || canBring ? (
        <>
          <Sheet
            visible={answerOpen}
            onClose={() => setAnswerOpen(false)}
            title="Endre svaret"
            onClosed={() => {
              const open = afterAnswer.current;
              afterAnswer.current = null;
              open?.();
            }}
          >
            <Card style={{ paddingVertical: spacing.xs }}>
              <ListRow
                icon={families ? 'users' : 'user-plus'}
                title={families ? 'Hvor mange dere er' : 'Hvem du tar med'}
                subtitle={!mineHome?.set ? 'Ikke svart' : families ? householdLine(mineHome) : (myPeople?.replace(/^./, (c) => c.toUpperCase()) ?? 'Ingen')}
                chevron
                onPress={() => {
                  afterAnswer.current = () => setPartyOpen(true);
                  setAnswerOpen(false);
                }}
              />
              <ListRow
                icon="x-circle"
                title="Kan ikke likevel"
                destructive
                onPress={() => {
                  afterAnswer.current = cantAfterAll;
                  setAnswerOpen(false);
                }}
              />
            </Card>
          </Sheet>
          {families ? (
            <PartySheet kit={kitData!} kitRef={kitRef} memberId={partyOpen ? kitData!.me : null} onClose={() => setPartyOpen(false)} />
          ) : (
            <PlusOneSheet kit={kitData!} kitRef={kitRef} plan={{ title: e.title, date: e.selectedDate }} by={by} visible={partyOpen} onClose={() => setPartyOpen(false)} />
          )}
        </>
      ) : null}
      {parts.sheet}
      {isOwner ? (
        <Sheet visible={rolesOpen} onClose={() => { setRolesOpen(false); setAppOnly(null); }} title="Medarrangører og plasser" scroll>
          {roles ? <SeriesPeopleEditor members={e.members} value={roles} onChange={setRoles} recurring={!!e.series} lock={<AppRequiredSetting value={appOnly ?? !!e.appRequired} onChange={setAppOnly} />} /> : null}
          <Button
            title="Lagre"
            variant="ink"
            loading={savingRoles}
            style={{ marginTop: spacing.lg }}
            onPress={async () => {
              if (roles) {
                setSavingRoles(true);
                try {
                  if (seriesId) {
                    await repo.setSeriesPeople(seriesId, roles);
                  } else {
                    await repo.setEventPeople(e.id, { cohostIds: roles.cohostIds, reservedIds: roles.reservedIds });
                    if (roles.maxParticipants !== (e.maxParticipants ?? null)) await updateEvent.mutateAsync({ maxParticipants: roles.maxParticipants });
                  }
                  if (appOnly !== null && appOnly !== !!e.appRequired) await updateEvent.mutateAsync({ appRequired: appOnly });
                  await queryClient.invalidateQueries();
                  toast({ message: 'Lagret', tone: 'success' });
                  setRolesOpen(false);
                  setAppOnly(null);
                } catch {
                  toast({ message: 'Kunne ikke lagre', tone: 'error' });
                } finally {
                  setSavingRoles(false);
                }
              }
            }}
          />
        </Sheet>
      ) : null}
      {e.series ? (
        <Sheet visible={repeatOpen} onClose={() => setRepeatOpen(false)} title="Endre gjentakelse">
          <RepeatEditor value={repeatDraft ?? e.series} poll={e.series.dateMode === 'poll_each'} firstDate={e.selectedDate} onChange={(patch) => setRepeatDraft({ ...(repeatDraft ?? e.series!), ...patch })} />
          <Button
            title="Lagre"
            variant="ink"
            loading={updateSeries.isPending}
            style={{ marginTop: spacing.lg }}
            onPress={async () => {
              if (repeatDraft) {
                const { id: _id, status: _status, ...patch } = repeatDraft;
                await updateSeries.mutateAsync({ seriesId: e.series!.id, patch });
              }
              setRepeatOpen(false);
              setRepeatDraft(null);
              toast({ message: 'Gjelder fra neste gang', tone: 'success' });
            }}
          />
        </Sheet>
      ) : null}
      <AttendeesSheet
        visible={whoOpen}
        onClose={() => setWhoOpen(false)}
        title={seats ?? undefined}
        subtitle={e.maxParticipants ? placesLabel : signupView ? 'Du er påmeldt når plassen er betalt.' : along && !brings.size && !withThem.size ? 'Regnet med dem noen har med seg.' : undefined}
        role={activity && e.activityRole?.status === 'confirmed' && e.activityRole.name ? { label: activity.role.label, name: e.activityRole.name } : null}
        coming={attendees.map((m) => ({ id: m.id, name: m.person.name, avatarUrl: m.person.avatarUrl, tag: m.role === 'organizer' ? 'Arrangør' : m.isCohost ? 'Medarrangør' : seated?.has(m.id) ? 'Påmeldt' : undefined, note: withThem.has(m.id) ? `Kommer med ${namesText(withThem.get(m.id)!)}` : (brings.get(m.id) ?? invitedLine(invitedBy.get(m.id))), reach: isOrganizer ? reachOf(m, noPush, peopleStatus.data) : undefined }))}
        along={along}
        waitlist={waitlist.map((m) => ({ id: m.id, name: m.person.name, avatarUrl: m.person.avatarUrl, note: invitedLine(invitedBy.get(m.id)), reach: isOrganizer ? reachOf(m, noPush, peopleStatus.data) : undefined }))}
        onPressPerson={(id, ev) => fromWho(id, ev, people.onPress)}
        onLongPressPerson={holdPerson ? (id, ev) => fromWho(id, ev, holdPerson) : undefined}
        canHold={(id) => {
          const m = e.members.find((x) => x.id === id);
          return !!m && people.canHold(m);
        }}
        onClosed={() => {
          const open = afterWho.current;
          afterWho.current = null;
          open?.();
        }}
      />
      <Sheet
        visible={moreOpen}
        onClose={() => {
          setMoreOpen(false);
          setReporting(false);
        }}
        title={reporting ? 'Rapporter arrangementet' : isOrganizer ? 'Innstillinger' : e.title}
        subtitle={!reporting && isOrganizer ? e.title : undefined}
        scroll
        onClosed={() => {
          const open = afterMore.current;
          afterMore.current = null;
          open?.();
        }}
      >
        {reporting ? (
          <ReportForm
            target={{ eventId: e.id }}
            onDone={() => {
              setMoreOpen(false);
              setReporting(false);
            }}
          />
        ) : (
          <EventMenu
            event={e}
            isOwner={isOwner}
            isOrganizer={isOrganizer}
            canInvite={canInvite}
            canAddToCalendar={canAddToCalendar}
            theme={canTheme ? { label: themeSpec!.label } : null}
            onShare={() => openAfterMore(() => setShareOpen(true))}
            onRemind={() => openAfterMore(() => void reminder.send())}
            tellThem={tellThem}
            autoRemind={kitData?.tasks && !trip && !festival ? { on: kitData.tasks.remind, onChange: (on) => taskActions.setRemind.mutateAsync(on) } : undefined}
            onParts={parts.canAdd ? () => openAfterMore(() => parts.open?.('all')) : undefined}
            onCalendar={() => {
              setMoreOpen(false);
              void calendar();
            }}
            onEdit={() => openAfterMore(() => router.push(`/event/${e.id}/edit`))}
            onTheme={() => openAfterMore(() => setThemeOpen(true))}
            onRoles={() => openAfterMore(() => setRolesOpen(true))}
            onRepeat={() => openAfterMore(() => setRepeatOpen(true))}
            onPauseSeries={async () => {
              setMoreOpen(false);
              const status = e.series!.status === 'paused' ? 'active' : 'paused';
              await updateSeries.mutateAsync({ seriesId: e.series!.id, patch: { status } });
              toast(status === 'paused' ? 'Satt på pause – ingen nye runder før du fortsetter' : 'Gjentakelsen fortsetter');
            }}
            onEndSeries={() =>
              confirmDestructive('Avslutte gjentakelsen?', 'Dette arrangementet blir som det er, men det lages ingen nye.', 'Avslutt', async () => {
                setMoreOpen(false);
                await updateSeries.mutateAsync({ seriesId: e.series!.id, patch: { status: 'ended' } });
                toast('Gjentakelsen er avsluttet');
              })
            }
            onGroup={() => openAfterMore(() => router.push(`/group/${e.groupId}`))}
            onReport={() => setReporting(true)}
            onCancel={confirmCancel}
            onDelete={confirmDelete}
          />
        )}
      </Sheet>
    </Screen>
  );
}
