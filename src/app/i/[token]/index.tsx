import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Missing } from '@/components/Missing';
import { useFrame } from '@/components/shell/frame';
import { AppLogo, BRAND } from '@/components/brand/AppLogo';
import { AddToCalendarButton } from '@/components/event/AddToCalendarButton';
import { AppGate } from '@/components/event/AppGate';
import { AttendeesSheet } from '@/components/event/AttendeesSheet';
import { CalendarConflict } from '@/components/event/CalendarConflict';
import { confirmDecline } from '@/components/event/confirmDecline';
import { EventMessages } from '@/components/event/EventMessages';
import { EventFacts } from '@/components/event/EventFacts';
import { UpdateAppCard } from '@/components/event/UpdateAppCard';
import { useAppFirst } from '@/components/event/useAppFirst';
import { useWaitlistGate } from '@/components/event/useWaitlistGate';
import { WaitlistGatePanel } from '@/components/event/WaitlistGatePanel';
import { ExpenseCard } from '@/components/event/ExpenseCard';
import { PaymentCard } from '@/components/payments/PaymentCard';
import { AnswerSheet, PayPhoneCard, usePayPhoneNeed } from '@/components/payments/PayPhone';
import { usePlanMoney } from '@/components/payments/usePlanMoney';
import { CinemaJoinSheet } from '@/components/kit/CinemaJoin';
import { asksDays, DayVote } from '@/components/kit/FestivalDays';
import { prePollIds } from '@/components/kit/FestivalPre';
import { openSignup } from '@/components/signup/go';
import { SignupCard } from '@/components/signup/SignupCard';
import { PollCard } from '@/components/poll/PollCard';
import { afterLinkAnswer, backToCards } from '@/components/questions/ask';
import { LinkPlan } from '@/components/tasks/LinkPlan';
import { TripInvitation } from '@/components/trip/TripInvitation';
import { Avatar, AvatarStack, Button, Icon, IconButton, LinkedText, PressableScale, Sheet, Skeleton, Tag, Text, useToast, type IconName } from '@/components/ui';
import { trackInviteOpened, useCanGetPush, useCinema, useCinemaActions, useEventKit, useFestival, useFestivalActions, useInvite, useJoinPlan, usePolls, useSubmitRsvp } from '@/data/hooks';
import type { InviteView } from '@/data/types';
import { formatLong, formatMedium } from '@/lib/dates';
import { isOn, lengthOf } from '@/lib/eventLength';
import { countdown, firstName, inviteSubtitle, optionsSummary, timePart } from '@/lib/eventText';
import { getGuestName, getGuestSecret } from '@/lib/guestIdentity';
import { givenName } from '@/lib/names';
import { useNeedsAccount } from '@/lib/useNeedsAccount';
import { activityType, blockOn, isNewerType, kitActivity, roleActivity } from '@/lib/activities';
import { ChatInApp } from '@/components/chat/ChatInApp';
import { ChatLine } from '@/components/chat/ChatLine';
import { ActivityKit } from '@/components/event/ActivityKit';
import { RoleBadge, rolePill } from '@/components/event/ActivityRoleCard';
import { RolePlan } from '@/components/event/RolePlan';
import { ONE_ADULT, ticketOptions, type TicketCounts } from '@/lib/cinema';
import { readPlan, tableChoiceText } from '@/lib/festival';
import { signupStep } from '@/lib/festivalSignup';
import { wayIn, wentOnAsGuest } from '@/lib/registerFirst';
import { priceView } from '@/lib/price';
import { deadlineText, formatRange } from '@/lib/planning';
import { SIGNUP_CLOSED, signupClosed, signupNote } from '@/lib/signupUntil';
import { comingHouseholds } from '@/lib/eventTasks';
import { isOver } from '@/lib/trip';
import { useOnce } from '@/lib/useOnce';
import { useMe } from '@/state/session';
import { gutter, spacing } from '@/theme';

const INK = '#16120F';

/**
 * The invitation. Visually strong, one question: "Hvilke dager kan du ikke?"
 * Works without an account, in the app and as a mobile web page.
 */
export default function Invitation() {
  // `tilbake`: opened from a question card, which waits for the answer this many pages back.
  const { token, c, fane, tilbake } = useLocalSearchParams<{ token: string; c?: string; fane?: string; tilbake?: string }>();
  const invite = useInvite(token);
  // Which channel the link came through (?c=whatsapp): counted once per invitation, numbers only.
  const loaded = !!invite.data;
  useEffect(() => {
    if (token && loaded) trackInviteOpened(token, c);
  }, [token, loaded, c]);

  if (invite.isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: INK }}>
        <Skeleton height={420} rounded={0} style={{ opacity: 0.15 }} />
      </View>
    );
  }
  if (!invite.data) {
    return <Missing query={invite} icon="link-2" title="Invitasjonen finnes ikke lenger" body="Den kan ha blitt avlyst. Spør den som inviterte deg om en ny lenke." />;
  }
  // «Ferie» has questions, a vote and a page of its own.
  if (kitActivity(invite.data.activity?.activityType)?.kit.trip) return <TripInvitation invite={invite.data} fromCard={tilbake} />;
  return <InvitationView invite={invite.data} toTasks={fane === 'oppgaver'} fromCard={tilbake} />;
}

function InvitationView({ invite, toTasks, fromCard }: { invite: InviteView; /** Straight to the list, further down. */ toTasks?: boolean; fromCard?: string }) {
  const insets = useSafeAreaInsets();
  const { height, kind } = useFrame();
  const toast = useToast();
  const me = useMe();
  const rsvp = useSubmitRsvp(invite.token);
  const polls = usePolls({ token: invite.token });
  // The list, who comes and what is still to answer: on every plan.
  const kitData = useEventKit({ token: invite.token });
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [whoOpen, setWhoOpen] = useState(false);
  // Answered: the two buttons come back with «Endre svaret».
  const [changing, setChanging] = useState(false);
  // What «Kommer» still needs: a name, and a number when someone lays out the money and the app can't tell them.
  const [ask, setAsk] = useState<null | { name: boolean; phone: boolean }>(null);
  const [knownName, setKnownName] = useState<string | null>(null);
  const payPhone = usePayPhoneNeed({ token: invite.token }, { guest: me ? null : (invite.myResponse?.name ?? knownName) });
  const once = useOnce();
  // Someone with the app answers there, not as a guest here.
  const app = useAppFirst(invite.token, invite.myResponse?.status);
  // Kino: a yes goes through the binding sheet; after the booking the answer is locked.
  const cinema = !!kitActivity(invite.activity?.activityType)?.kit.cinema;
  const cinemaQ = useCinema({ token: invite.token }, cinema);
  const cinemaActions = useCinemaActions({ token: invite.token });
  const [joinOpen, setJoinOpen] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const planAt = useRef<View>(null);
  const wentThere = useRef(false);
  const showTasks = () => {
    if (!toTasks || wentThere.current) return;
    wentThere.current = true;
    setTimeout(() => planAt.current?.measureInWindow((_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 40), animated: true })), 350);
  };
  const ticketCounts = useRef<TicketCounts>(ONE_ADULT);
  const joinNext = useRef(false);
  const ticketsBooked = cinema && !!cinemaQ.data?.booked;

  // A festival: coming costs nothing until «Blir du med?» is sent out, and that has a page of its own.
  const festival = !!kitActivity(invite.activity?.activityType)?.kit.festival;
  const festivalQ = useFestival({ token: invite.token }, festival);
  const festivalActions = useFestivalActions({ token: invite.token });
  const joinPlan = useJoinPlan(invite.token);
  // The days come first: chosen here, and sent along with «Kommer».
  const vote = festivalQ.data && asksDays(festivalQ.data) && invite.myResponse?.status !== 'waitlisted' ? festivalQ.data : null;
  const [wanted, setWanted] = useState<string[]>([]);
  const signupView = festivalQ.data?.signup ? festivalQ.data : null;
  // Where the vorspiel is stands with the festival.
  const inPlan = prePollIds(festivalQ.data);
  // «Med appen»: no yes here before they have an account, and nothing to vote on either.
  const locked = useNeedsAccount(invite);
  const ownPolls = locked ? [] : polls.data?.filter((p) => !inPlan.has(p.id));

  const [secret, setSecret] = useState<string | null>(null);

  useEffect(() => {
    getGuestName().then(setKnownName);
    getGuestSecret().then(setSecret);
  }, []);

  const e = invite.event;
  const isOrganizer = !!me && me.id === invite.organizer.id;
  const responded = invite.myResponse && invite.myResponse.status !== 'invited' && invite.myResponse.status !== 'opened';
  const isPoll = e.status === 'polling';
  const declined = invite.myResponse?.status === 'declined';
  // Over: it says so instead of asking. Those who said yes keep the plan below.
  const over = isOver({ ...e, activityType: invite.activity?.activityType });
  const isDated = !!e.selectedDate && (e.status === 'confirmed' || e.status === 'date_selected' || e.status === 'completed');

  const coming = invite.myResponse?.status === 'attending';
  // Too late for a yes. «Kan ikke» never is.
  const closed = isDated && !over && !coming && signupClosed(e);

  const pricing = invite.pricing;
  const full = !!pricing?.maxParticipants && (pricing.placesTaken ?? 0) >= pricing.maxParticipants;
  // Full, and a push can't reach them: the waiting list is not for them yet.
  const wait = useWaitlistGate({ full: full && isDated && !over && !isOrganizer && !closed, status: invite.myResponse?.status, organizer: firstName(invite.organizer.name) });
  const canWait = full && isDated && !wait.gate;
  const placesLabel = pricing?.maxParticipants
    ? full
      ? canWait
        ? 'Fullt · venteliste'
        : 'Fullt'
      : `${pricing.maxParticipants - (pricing.placesTaken ?? 0)} av ${pricing.maxParticipants} plasser ledige`
    : null;
  // An activity type (Aufguss): the role comes on top of the places, and the shared total is an estimate until full.
  const activity = roleActivity(invite.activity?.activityType);
  const kit = kitActivity(invite.activity?.activityType);
  const themeSpec = activityType(invite.activity?.activityType)?.theme ?? null;
  const role = invite.activity?.role ?? null;
  const provisional = !over && !!activity && !!role && role.status !== 'confirmed' && role.status !== 'cancelled';
  // «Du får beskjed» only when a push reaches them: never for a guest without an account.
  const told = useCanGetPush(provisional || (isPoll && !!responded)) === true;
  // Drawn like on the event page; a building-block type names it («Buy-in»).
  const price = pricing?.price ? priceView(pricing.price, pricing, !!(activity || kit)) : null;
  const pill = activity ? rolePill(invite.activity?.activityType, role, false) : null;
  const soon = isDated ? countdown(e.selectedDate) : null;

  // Who said yes, with whole names: tap the places to see them.
  const attendees = invite.attendees ?? [];
  const time = timePart(e, isPoll);
  const days = isDated && e.endDate && e.endDate > e.selectedDate! ? formatRange(e.selectedDate!, e.endDate) : null;
  const whenLine = [isDated ? (days ?? formatMedium(e.selectedDate!)) : e.options.length ? optionsSummary(e.options.map((o) => o.date)) : 'Dato kommer', time].filter(Boolean).join(' · ');
  const free = pricing?.maxParticipants ? Math.max(0, pricing.maxParticipants - (pricing.placesTaken ?? 0)) : null;
  const peopleLine = [invite.respondents.length > 1 ? `${invite.respondents.length} har svart` : null, full ? (canWait ? 'fullt, venteliste' : 'fullt') : free !== null ? `${free} ${free === 1 ? 'ledig plass' : 'ledige plasser'}` : null]
    .filter(Boolean)
    .join(' · ');
  const canSeeWho = attendees.length > 0 || (!!activity && role?.status === 'confirmed');
  const lastDayNote = coming || closed ? null : signupNote(e);
  // Those somebody brings count too, for those who are on the plan and see them.
  const along = kitData.data?.party ? Math.max(0, comingHouseholds(kitData.data).reduce((n, h) => n + h.adults + h.children, 0) - attendees.length) : 0;
  // Svarfrist and «blir noe av hvis minst N», under the facts.
  const notes: { icon: IconName; text: string }[] = [
    isPoll && e.answerDeadline ? { icon: 'clock', text: deadlineText(e.answerDeadline) } : null,
    lastDayNote ? { icon: 'clock', text: lastDayNote } : null,
    e.minParticipants && !over
      ? e.minReached
        ? { icon: 'check-circle', text: `Det blir noe av – ${attendees.length + along || e.minParticipants} er med` }
        : { icon: 'target', text: isPoll ? `Blir noe av hvis minst ${e.minParticipants} kan` : `Blir noe av når ${e.minParticipants} er med (${attendees.length + along} nå)` }
      : null,
    festivalQ.data?.setup.table && !vote ? { icon: 'users', text: `Bord: ${tableChoiceText(festivalQ.data.setup.table)}` } : null,
  ].filter((n): n is { icon: IconName; text: string } => !!n);
  const member = !!invite.myResponse && invite.myResponse.status !== 'declined';

  // «Penger»: what somebody laid out, and who owes whom.
  const splitOn = member && isDated && (!kit || blockOn(kit, kitData.data?.details, 'split'));
  const payOn = member && isDated && !cinema;
  const money = usePlanMoney({ token: invite.token }, { expenses: splitOn, payments: payOn });
  const expensePart = splitOn ? <ExpenseCard key="expenses" kitRef={{ token: invite.token }} startOpen /> : null;
  const paymentPart = payOn ? <PaymentCard key="payment" kitRef={{ token: invite.token }} /> : null;
  // «Har du lagt ut for noe?» stands first.
  const moneyPart = <>{money.note?.button === 'Svar' ? [expensePart, paymentPart] : [paymentPart, expensePart]}</>;
  // Said yes, and nothing more to choose here: the plan comes first.
  const settled = coming && !vote && !changing && !ticketsBooked;
  // Said which days they can: what is left is the organizer's choice.
  const cannot = invite.myResponse?.unavailableOptionIds.length ?? 0;
  const myDays = e.options.length < 2 ? null : cannot ? `Du kan ${e.options.length - cannot} av ${e.options.length} datoer.` : 'Du kan alle datoene.';

  // A festival through a link: a guest registers first, and somebody signed in who isn't on an open plan joins (lib/registerFirst.ts).
  const way = wayIn({ festival, signedIn: !!me, personal: invite.personal, status: invite.myResponse?.status, onPlan: !!invite.myResponse, wentOn: festival && wentOnAsGuest(invite.token), asked: ['answer', 'yes'].includes(signupStep(signupView?.signup)?.state ?? '') });
  const enterFestival = (go: () => void) => {
    if (way === 'register') return router.push({ pathname: '/i/[token]/registrer', params: { token: invite.token, ...(fromCard ? { tilbake: String(Number(fromCard) + 1) } : {}) } });
    if (way !== 'join') return go();
    joinPlan.mutateAsync().then(go, (err: unknown) => toast({ message: err instanceof Error ? err.message : 'Noe gikk galt', tone: 'error' }));
  };
  const sayYes = () => app.first(() => (cinema ? setJoinOpen(true) : festival ? enterFestival(() => void sendRsvp(true)) : void sendRsvp(true)));
  const toDays = () => app.first(() => router.push({ pathname: '/i/[token]/respond', params: { token: invite.token, ...(fromCard ? { tilbake: String(Number(fromCard) + 1) } : {}) } }));
  const lockedIn = ticketsBooked && invite.myResponse?.status === 'attending';

  const declineRsvp = () => {
    if (invite.myResponse?.status === 'declined') return;
    app.first(() => confirmDecline(firstName(invite.organizer.name), !!me, () => void sendRsvp(false)));
  };

  const sendRsvp = (attending: boolean, given?: { name?: string; phone?: string }) => once(() => answer(attending, given));

  const answer = async (attending: boolean, given?: { name?: string; phone?: string }) => {
    // Only «Kommer» needs a name: the organizer has to know who is coming. «Kan ikke» goes without one
    // (the organizer sees «Noen»), and without a number.
    if (attending && !given) {
      const need = { name: !me && !knownName && !givenName(invite.myResponse), phone: !festival && (await payPhone.check()) };
      if (need.name || need.phone) return setAsk(need);
    }
    try {
      // The name on the plan before the one this phone remembers: the organizer may have changed it.
      await rsvp.mutateAsync({ attending, name: given?.name ?? givenName(invite.myResponse) ?? knownName ?? undefined });
      // After the answer: from here there is a seat to keep it on. If it fails we stay here, where the page asks again.
      let kept = true;
      if (given?.phone) kept = await payPhone.save(given.phone, given.name ?? invite.myResponse?.name ?? knownName).then(() => true, () => false);
      // The box was ticked in the sheet: store that with the ticket type (the member exists from here).
      if (cinema && attending) await cinemaActions.ticket.mutateAsync({ action: 'accept', counts: ticketCounts.current });
      // The days are asked for again on the next page, so an answer that gets lost here (or a waiting list) stops nothing.
      if (vote && attending && wanted.length) await festivalActions.answer.mutateAsync({ days: Object.fromEntries(wanted.map((d) => [d, 'want' as const])) }).catch(() => null);
      setAsk(null);
      if (!kept) return toast({ message: 'Svaret er sendt, men nummeret ble ikke lagret. Legg det inn her.', tone: 'error' });
      if (backToCards(fromCard)) toast({ message: `${firstName(invite.organizer.name)} har fått svaret ditt`, tone: 'success' });
      else await afterLinkAnswer({ token: invite.token, eventId: e.id, attending });
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : 'Noe gikk galt', tone: 'error' });
    }
  };

  // What the plan holds. Signed-in members also see the organizer's updates here while the date is being found.
  const planPart = (
    <>
      {me && member && !isOrganizer && e.status !== 'cancelled' ? <ChatLine chat={{ eventId: e.id }} /> : null}
      {kit ? <ActivityKit type={kit} event={null} token={invite.token} date={e.selectedDate} priceOre={pricing?.price?.mode === 'per_person' ? pricing.price.amountOre : null} /> : null}
      {activity && e.status !== 'cancelled' ? <RolePlan activity={activity.id} details={kitData.data?.details} date={e.selectedDate} /> : null}
      {me ? <EventMessages eventId={e.id} isOrganizer={false} /> : null}
      {ownPolls?.map((p) => <PollCard key={p.id} poll={p} pollRef={{ token: invite.token }} fold />)}
      {member && responded ? <PayPhoneCard kitRef={{ token: invite.token }} onlyOwing={festival && !signupStep(signupView?.signup, over)?.back.ore} payee={firstName(invite.organizer.name)} guest={me ? null : invite.myResponse?.name} /> : null}
      {!coming && money.any ? moneyPart : null}
      {!me && member && responded && !over && e.status !== 'cancelled' ? <ChatInApp token={invite.token} /> : null}
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: INK }}>
      <StatusBar style="light" />
      <ScrollView ref={scroll} bounces={false} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never" contentContainerStyle={{ minHeight: height, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg }}>
        <View style={{ minHeight: Math.max(320, height * 0.42), justifyContent: 'flex-end', paddingTop: insets.top + 64, paddingBottom: spacing.lg, paddingHorizontal: gutter }}>
          <Image source={{ uri: e.coverImageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
          <LinearGradient colors={['rgba(22,18,15,0.45)', 'rgba(22,18,15,0)', 'rgba(22,18,15,0.6)', INK]} locations={[0, 0.25, 0.7, 1]} style={StyleSheet.absoluteFill} />
          <View style={{ position: 'absolute', top: insets.top + spacing.xs, left: gutter - 8, right: gutter - 8, flexDirection: 'row', justifyContent: 'space-between' }}>
            {router.canGoBack() ? <IconButton icon="chevron-left" variant="glass" accessibilityLabel="Tilbake" onPress={() => router.back()} /> : kind === 'card' ? null : <AppLogo size={36} />}
          </View>
          <Animated.View entering={FadeInDown.duration(500)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm }}>
              {soon ? <Tag label={soon} tone="glass" /> : null}
              <Avatar name={invite.organizer.name} uri={invite.organizer.avatarUrl} size={22} />
              <Text variant="footnote" style={{ color: 'rgba(255,255,255,0.85)', flexShrink: 1 }} numberOfLines={2}>
                Arrangert av {firstName(invite.organizer.name)}
              </Text>
            </View>
            <Text variant="display" style={{ color: '#fff' }} numberOfLines={3} accessibilityRole="header">
              {e.title}
            </Text>
            {themeSpec && invite.activity?.theme ? (
              <Text variant="title3" style={{ color: '#fff', marginTop: 2 }}>
                {themeSpec.label}: {invite.activity.theme}
              </Text>
            ) : null}
            {/* The day is in the card below; before it's set, this says when it's meant to be. */}
            {!isDated ? (
              <Text variant="title3" style={{ color: 'rgba(255,255,255,0.85)', marginTop: spacing.xs }}>
                {inviteSubtitle(invite)}
              </Text>
            ) : null}
            {pill ? <RoleBadge pill={pill} style={{ marginTop: spacing.md }} /> : null}
            {peopleLine ? (
              <PressableScale
                disabled={!canSeeWho}
                onPress={() => setWhoOpen(true)}
                scaleTo={0.97}
                accessibilityRole={canSeeWho ? 'button' : undefined}
                accessibilityLabel={`${peopleLine}${canSeeWho ? '. Se hvem som kommer' : ''}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg, alignSelf: 'flex-start' }}
              >
                {invite.respondents.length > 1 ? <AvatarStack people={invite.respondents} size={28} max={5} /> : null}
                <Text variant="subhead" style={{ color: 'rgba(255,255,255,0.92)' }}>
                  {peopleLine}
                </Text>
                {canSeeWho ? <Icon name="chevron-right" size={16} tint="rgba(255,255,255,0.6)" /> : null}
              </PressableScale>
            ) : null}
          </Animated.View>
        </View>

        <Animated.View entering={FadeInDown.delay(150).duration(450)} style={{ paddingHorizontal: gutter }}>
          <EventFacts
            onDark
            when={whenLine}
            place={e.location ? { name: e.location.name, detail: e.location.detailsPending ? 'Ikke helt bestemt – detaljer kommer' : null, address: e.location.address, people: [invite.organizer.name, ...attendees.map((p) => p.name)] } : null}
            price={price ? { view: price, title: kit?.kit.price?.label ?? 'Pris' } : null}
            notes={notes}
            style={{ marginTop: spacing.sm }}
          />

          {isNewerType(invite.activity?.activityType) ? <UpdateAppCard style={{ marginTop: spacing.lg }} /> : null}

          {provisional ? (
            <Text variant="footnote" align="center" style={{ color: 'rgba(255,255,255,0.75)', marginTop: spacing.md }}>
              {told ? `Du får beskjed når ${activity!.role.definite} har bekreftet.` : `Venter på svar fra ${activity!.role.definite}. Åpne lenken igjen for å se når det er bekreftet.`}
            </Text>
          ) : null}

          <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
            {isOrganizer ? (
              <>
                <View style={{ alignSelf: 'center', marginBottom: spacing.sm }}>
                  <Tag label="Slik ser gjestene invitasjonen" tone="glass" icon="eye" />
                </View>
                <Button title={isPoll ? 'Se resultater' : 'Til arrangementet'} onPress={() => router.replace(`/event/${e.id}`)} />
              </>
            ) : over && signupView && signupStep(signupView.signup, over)?.back.ore ? (
              <SignupCard v={signupView} kitRef={{ token: invite.token }} closed />
            ) : over ? (
              <Text variant="headline" align="center" style={{ color: '#fff' }}>
                {/* Too late to answer from midnight, but a party that ends at three is not over yet. */}
                {isOn(e) ? 'Arrangementet pågår nå' : 'Arrangementet er over'}
              </Text>
            ) : locked && !closed && !(isDated && wait.gate) ? (
              <AppGate invite={invite} pending={rsvp.isPending} onDecline={() => confirmDecline(firstName(invite.organizer.name), false, () => void sendRsvp(false))} />
            ) : signupView ? (
              <SignupCard v={signupView} kitRef={{ token: invite.token }} onOpen={() => app.first(() => enterFestival(() => openSignup({ token: invite.token }, fromCard)))} />
            ) : isPoll && responded && !declined ? (
              <>
                <Text variant="title3" align="center" style={{ color: '#fff' }} accessibilityRole="header">
                  Venter på dato
                </Text>
                <Text variant="subhead" align="center" style={{ color: 'rgba(255,255,255,0.8)', marginBottom: spacing.sm }}>
                  {[myDays, told ? `Du får beskjed når ${firstName(invite.organizer.name)} har valgt.` : `Åpne lenken igjen for å se datoen ${firstName(invite.organizer.name)} velger.`].filter(Boolean).join(' ')}
                </Text>
                <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                  <Button title="Kan ikke likevel" variant="secondary" size="md" style={{ flex: 1 }} onPress={declineRsvp} disabled={rsvp.isPending} accessibilityHint={`${firstName(invite.organizer.name)} får beskjed, og arrangementet forsvinner fra Hjem`} />
                  <Button title="Endre svaret" variant="secondary" size="md" style={{ flex: 1 }} onPress={toDays} accessibilityHint="Åpner en kalender der du trykker på dagene som ikke passer" />
                </View>
              </>
            ) : isPoll ? (
              <>
                {declined ? (
                  <View style={{ alignSelf: 'center', marginBottom: spacing.sm }}>
                    <Tag label="Du kan ikke denne gangen" tone="glass" icon="x" />
                  </View>
                ) : null}
                <Button
                  title={declined ? 'Bli med likevel' : 'Hvilke dager kan du ikke?'}
                  onPress={toDays}
                  accessibilityHint="Åpner en kalender der du trykker på dagene som ikke passer"
                />
                {!declined ? (
                  <PressableScale
                    onPress={declineRsvp}
                    disabled={rsvp.isPending}
                    style={{ alignSelf: 'center', paddingVertical: spacing.sm, paddingHorizontal: spacing.lg }}
                    accessibilityRole="button"
                    accessibilityHint={`${firstName(invite.organizer.name)} får beskjed, og arrangementet forsvinner fra Hjem`}
                  >
                    <Text variant="callout" style={{ color: 'rgba(255,255,255,0.8)', textDecorationLine: 'underline' }}>
                      Kan ikke være med denne gangen
                    </Text>
                  </PressableScale>
                ) : null}
              </>
            ) : isDated && wait.gate && !ticketsBooked ? (
              <WaitlistGatePanel
                onDark
                wait={wait}
                places={pricing?.maxParticipants}
                token={invite.token}
                secret={me || invite.personal ? null : secret}
                name={knownName}
                personal={invite.personal}
                declined={declined}
                pending={rsvp.isPending}
                onDecline={declineRsvp}
              />
            ) : closed ? (
              <>
                <Text variant="headline" align="center" style={{ color: '#fff' }}>
                  {SIGNUP_CLOSED}
                </Text>
                <Text variant="footnote" align="center" style={{ color: 'rgba(255,255,255,0.75)', marginBottom: spacing.sm }}>
                  {declined ? 'Du har sagt at du ikke kan.' : `Spør ${firstName(invite.organizer.name)} om du vil være med likevel.`}
                </Text>
                {(me || invite.personal) && !declined ? <Button title="Kan ikke" variant="secondary" onPress={declineRsvp} loading={rsvp.isPending} /> : null}
              </>
            ) : isDated ? (
              <>
                {vote ? (
                  <View style={{ marginBottom: spacing.md }}>
                    <DayVote v={vote} plan={readPlan(kitData.data?.details?.festival)} picked={wanted} onChange={setWanted} />
                  </View>
                ) : null}
                {!responded ? <CalendarConflict onDark when={{ date: e.selectedDate!, startTime: e.startTime, durationMinutes: lengthOf(e), timeHint: e.timeHint, eventId: e.id }} style={{ marginBottom: spacing.sm }} /> : null}
                <Text variant="headline" align="center" style={{ color: '#fff', marginBottom: spacing.sm }}>
                  {invite.myResponse?.status === 'attending' ? 'Du kommer 🎉' : invite.myResponse?.status === 'waitlisted' ? 'Du står på venteliste' : invite.myResponse?.status === 'declined' ? 'Du har sagt at du ikke kan' : vote ? 'Er du med?' : 'Kommer du?'}
                </Text>
                {lockedIn ? (
                  <Text variant="footnote" align="center" style={{ color: 'rgba(255,255,255,0.75)' }}>
                    Billetten din er bestilt, så påmeldingen er bindende.
                  </Text>
                ) : settled ? (
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <AddToCalendarButton event={e} token={invite.personal ? null : invite.token} size="md" style={{ flex: 1 }} />
                    <Button title="Endre svaret" variant="secondary" size="md" style={{ flex: 1 }} onPress={() => setChanging(true)} />
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <Button title="Kan ikke" variant="secondary" style={{ flex: 1 }} onPress={declineRsvp} disabled={rsvp.isPending || ticketsBooked} />
                    <Button
                      title={ticketsBooked ? 'Billettene er bestilt' : vote ? 'Jeg er med' : 'Kommer'}
                      icon={ticketsBooked ? 'lock' : 'check'}
                      style={{ flex: 1 }}
                      onPress={sayYes}
                      disabled={ticketsBooked}
                      loading={rsvp.isPending || payPhone.checking}
                    />
                  </View>
                )}
                {coming && !settled ? <AddToCalendarButton event={e} token={invite.personal ? null : invite.token} style={{ marginTop: spacing.sm }} /> : null}
              </>
            ) : (
              <>
                <Text variant="headline" align="center" style={{ color: '#fff' }}>
                  {invite.myResponse?.status === 'attending' ? 'Du er med 🎉' : invite.myResponse?.status === 'declined' ? 'Du har sagt ikke denne gangen' : 'Er du med?'}
                </Text>
                <Text variant="footnote" align="center" style={{ color: 'rgba(255,255,255,0.75)', marginBottom: spacing.sm }}>
                  {firstName(invite.organizer.name)} planlegger {e.title}. Datoen er ikke satt ennå.
                </Text>
                <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                  <Button title="Ikke denne gangen" variant="secondary" style={{ flex: 1 }} onPress={declineRsvp} disabled={rsvp.isPending} />
                  <Button title="Jeg er med" icon="check" style={{ flex: 1 }} onPress={sayYes} loading={rsvp.isPending || payPhone.checking} />
                </View>
              </>
            )}
            <PressableScale onPress={() => setDetailsOpen(true)} style={{ alignSelf: 'center', paddingVertical: spacing.md, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel="Se detaljer">
              <Text variant="callout" style={{ color: 'rgba(255,255,255,0.8)' }}>
                Se detaljer
              </Text>
              <Icon name="chevron-right" size={16} tint="rgba(255,255,255,0.6)" />
            </PressableScale>
          </View>
          {isOrganizer ? null : coming ? (
            <View ref={planAt} onLayout={showTasks} collapsable={false}>
              <LinkPlan
                eventId={e.id}
                startAtTasks={toTasks}
                kit={kitData.data}
                kitRef={{ token: invite.token }}
                type={activityType(invite.activity?.activityType)}
                plan={{ title: e.title, date: e.selectedDate }}
                by={firstName(invite.organizer.name)}
                polls={ownPolls ?? []}
                attendees={attendees}
                closed={e.status === 'completed' || e.status === 'cancelled'}
                money={{ ...money, content: moneyPart }}
              >
                {planPart}
              </LinkPlan>
            </View>
          ) : (
            <View style={{ marginTop: spacing.lg, gap: spacing.lg }}>{planPart}</View>
          )}
          {/* Someone who got a link from a friend: what this is, in one line. */}
          {!me ? (
            <Text variant="caption" align="center" style={{ color: 'rgba(255,255,255,0.65)', marginTop: spacing.xxl }}>
              Sendt med Samle gjengen. {BRAND.tagline} {locked ? 'Den er gratis å bruke.' : festival ? 'Du registrerer deg med e-post, og trenger ikke app for å svare.' : 'Du trenger ikke app eller konto for å svare.'}
            </Text>
          ) : null}
        </Animated.View>
      </ScrollView>

      <Sheet visible={detailsOpen} onClose={() => setDetailsOpen(false)} title={e.title}>
        <View style={{ gap: spacing.md }}>
          <Detail icon="calendar" text={isDated ? (days ?? formatLong(e.selectedDate!)) : e.periodLabel ?? 'Dato bestemmes'} />
          {time ? <Detail icon="clock" text={time.replace(/^./, (ch) => ch.toUpperCase())} /> : null}
          {e.location ? <Detail icon="map-pin" text={`${e.location.name}${e.location.detailsPending ? ' (detaljer kommer)' : ''}`} /> : null}
          {price ? <Detail icon="tag" text={[`${price.amount} ${price.unit}`, price.detail].filter(Boolean).join(' · ')} /> : null}
          {placesLabel ? <Detail icon="users" text={placesLabel} /> : null}
          <Detail icon="user" text={`Arrangert av ${firstName(invite.organizer.name)}`} />
          {e.description ? (
            <LinkedText variant="body" style={{ marginTop: spacing.sm }}>
              {e.description}
            </LinkedText>
          ) : null}
        </View>
      </Sheet>

      <AttendeesSheet
        visible={whoOpen}
        onClose={() => setWhoOpen(false)}
        subtitle={placesLabel ?? undefined}
        role={activity && role?.status === 'confirmed' && role.name ? { label: activity.role.label, name: role.name } : null}
        along={along}
        coming={attendees.map((p) => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl, tag: p.organizer ? 'Arrangør' : undefined }))}
      />

      {cinema ? (
        <CinemaJoinSheet
          visible={joinOpen}
          onClose={() => setJoinOpen(false)}
          options={ticketOptions(pricing?.price?.mode === 'per_person' ? pricing.price.amountOre : null, kitData.data?.details?.fields)}
          organizerName={firstName(invite.organizer.name)}
          bookBy={kitData.data?.details?.fields?.bookBy}
          waitlist={full}
          loading={rsvp.isPending || cinemaActions.ticket.isPending}
          onJoin={(t) => {
            ticketCounts.current = t;
            joinNext.current = true;
            setJoinOpen(false);
          }}
          // Sent once the sheet is gone, so the name sheet can open after it.
          onClosed={() => {
            if (!joinNext.current) return;
            joinNext.current = false;
            void sendRsvp(true);
          }}
        />
      ) : null}

      <AnswerSheet
        ask={ask}
        payee={firstName(invite.organizer.name)}
        suggestion={payPhone.suggestion}
        loading={rsvp.isPending || cinemaActions.ticket.isPending}
        onClose={() => setAsk(null)}
        onSend={(given) => void sendRsvp(true, given)}
      />
      {app.element}
    </View>
  );
}

function Detail({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Icon name={icon} size={18} color="textSecondary" />
      <Text variant="callout" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}
