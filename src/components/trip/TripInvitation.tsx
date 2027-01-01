import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppLogo, BRAND } from '@/components/brand/AppLogo';
import { AddToCalendarButton } from '@/components/event/AddToCalendarButton';
import { AppGate } from '@/components/event/AppGate';
import { confirmDecline } from '@/components/event/confirmDecline';
import { ChatInApp } from '@/components/chat/ChatInApp';
import { ChatLine } from '@/components/chat/ChatLine';
import { EventMessages } from '@/components/event/EventMessages';
import { ExpenseCard } from '@/components/event/ExpenseCard';
import { useAppFirst } from '@/components/event/useAppFirst';
import { PaymentCard } from '@/components/payments/PaymentCard';
import { PollCard } from '@/components/poll/PollCard';
import { useFrame } from '@/components/shell/frame';
import { LinkPanel } from '@/components/tasks/LinkPlan';
import { TaskTab } from '@/components/tasks/TaskTab';
import { useTasks } from '@/components/tasks/useTasks';
import { TripPlan } from '@/components/trip/TripPlan';
import { Avatar, AvatarStack, Button, Icon, IconButton, Tag, Text, useToast } from '@/components/ui';
import { useEventKit, usePolls, useSubmitRsvp, useTrip } from '@/data/hooks';
import type { InviteView } from '@/data/types';
import { activityType } from '@/lib/activities';
import { useNeedsAccount } from '@/lib/useNeedsAccount';
import { firstName } from '@/lib/eventText';
import { getGuestName } from '@/lib/guestIdentity';
import { givenName } from '@/lib/names';
import { countLine, daysText, kindLabel, tripInviteTitle } from '@/lib/trip';
import { useMe } from '@/state/session';
import { gutter, spacing } from '@/theme';

const INK = '#16120F';
const SOFT = 'rgba(255,255,255,0.8)';

/**
 * The invitation to a holiday, and the page the link opens for as long as it lasts: first whether they want to be in on
 * the planning, then the vote, then «Er dere med?», and at last the trip itself. No account needed for any of it.
 */
export function TripInvitation({ invite, fromCard }: { invite: InviteView; /** Opened from a question card, this many pages on. */ fromCard?: string }) {
  const insets = useSafeAreaInsets();
  const { height, kind: frame } = useFrame();
  const me = useMe();
  const toast = useToast();
  const kitRef = { token: invite.token };
  const trip = useTrip(kitRef).data;
  const rsvp = useSubmitRsvp(invite.token);
  const polls = usePolls(kitRef);
  const kit = useEventKit(kitRef).data;
  const tasks = useTasks(kit, kitRef, firstName(invite.organizer.name));
  const [adding, setAdding] = useState(false);
  // Someone with the app answers there, not as a guest here.
  const app = useAppFirst(invite.token, invite.myResponse?.status);
  const [knownName, setKnownName] = useState<string | null>(null);
  useEffect(() => {
    getGuestName().then(setKnownName);
  }, []);

  const e = invite.event;
  const host = firstName(invite.organizer.name);
  const isOrganizer = !!me && me.id === invite.organizer.id;
  const status = invite.myResponse?.status;
  const name = givenName(invite.myResponse) ?? knownName;
  const decided = trip?.phase === 'decided';
  const going = status === 'attending';
  const declined = status === 'declined';
  // In on the planning: the page is theirs from here, not an invitation any more.
  const planning = !!trip?.me?.answered && !declined;
  const closed = e.status === 'completed' || e.status === 'cancelled';
  // «Med appen»: an account comes first.
  const needsUser = useNeedsAccount(invite);
  const locked = needsUser && !closed;
  const asking = !!trip && !decided && !planning && !isOrganizer && !closed && !locked;

  const questions = () => app.first(() => router.push({ pathname: '/i/[token]/ferie', params: { token: invite.token, ...(fromCard ? { tilbake: String(Number(fromCard) + 1) } : {}) } }));
  const sayNo = () =>
    confirmDecline(host, !!me, () => {
      rsvp.mutate({ attending: false, name: knownName ?? undefined }, {
        onSuccess: () => toast(`${host} har fått svaret`),
        onError: (err) => toast({ message: err instanceof Error ? err.message : 'Kunne ikke sende svaret', tone: 'error' }),
      });
    });
  const no = () => app.first(sayNo);

  const title = trip && !decided ? (planning || isOrganizer ? e.title : tripInviteTitle(e.title)) : e.title;
  const facts = trip ? [kindLabel(trip.kind), trip.place && !e.title.includes(trip.place) ? trip.place : null, trip.startDate ? daysText(trip.startDate, trip.endDate) : null].filter(Boolean).join(' · ') : '';

  return (
    <View style={{ flex: 1, backgroundColor: INK }}>
      <StatusBar style="light" />
      <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never" contentContainerStyle={{ minHeight: height, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg }}>
        <View style={{ minHeight: Math.max(280, height * (asking || locked ? 0.5 : 0.32)), justifyContent: 'flex-end', paddingTop: insets.top + 64, paddingBottom: spacing.lg, paddingHorizontal: gutter }}>
          <Image source={{ uri: e.coverImageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
          <LinearGradient colors={['rgba(22,18,15,0.45)', 'rgba(22,18,15,0)', 'rgba(22,18,15,0.55)', INK]} locations={[0, 0.25, 0.65, 1]} style={StyleSheet.absoluteFill} />
          <View style={{ position: 'absolute', top: insets.top + spacing.sm, left: gutter - 6 }}>
            {router.canGoBack() ? <IconButton icon="chevron-left" variant="glass" accessibilityLabel="Tilbake" onPress={() => router.back()} /> : frame === 'card' ? null : <AppLogo size={36} />}
          </View>
          <Animated.View entering={FadeInDown.duration(500)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm }}>
              <Avatar name={invite.organizer.name} uri={invite.organizer.avatarUrl} size={22} />
              <Text variant="footnote" style={{ color: SOFT, flexShrink: 1 }} numberOfLines={1}>
                {planning || going ? `Arrangert av ${host}` : `${host} inviterer deg`}
              </Text>
            </View>
            <Text variant="display" style={{ color: '#fff' }} numberOfLines={4} accessibilityRole="header">
              {title}
            </Text>
            {facts ? (
              <Text variant="title3" style={{ color: SOFT, marginTop: spacing.xs }}>
                {facts}
              </Text>
            ) : null}
            {invite.respondents.length > 1 || (trip && trip.count.families > 1) ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md }}>
                {invite.respondents.length > 1 ? <AvatarStack people={invite.respondents} size={28} max={5} /> : null}
                {trip ? (
                  <Text variant="subhead" style={{ color: SOFT, flexShrink: 1 }}>
                    {countLine(trip.count)}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </Animated.View>
        </View>

        <Animated.View entering={FadeInDown.delay(150).duration(450)} style={{ paddingHorizontal: gutter, gap: spacing.md }}>
          {isOrganizer ? (
            <View style={{ gap: spacing.md, marginTop: spacing.sm }}>
              <View style={{ alignSelf: 'center' }}>
                <Tag label="Dette er lenken gjestene får" tone="glass" icon="eye" />
              </View>
              <Button title="Til ferien" onPress={() => router.replace(`/event/${e.id}`)} />
            </View>
          ) : null}

          {locked ? (
            <View style={{ gap: spacing.xl, marginTop: spacing.sm }}>
              {e.description ? (
                <Text variant="subhead" style={{ color: SOFT }}>
                  {e.description}
                </Text>
              ) : null}
              <AppGate invite={invite} pending={rsvp.isPending} onDecline={sayNo} />
            </View>
          ) : null}

          {asking ? (
            <View style={{ gap: spacing.md, marginTop: spacing.sm }}>
              <Text variant="body" style={{ color: 'rgba(255,255,255,0.92)' }}>
                {declined ? 'Dere har sagt at dere ikke blir med. Det går an å ombestemme seg.' : `Si hvem dere er${trip.whenOpen ? ', når dere kan' : ''}${trip.whatOpen ? ' og hva dere har lyst på' : ''}. Så finner vi ut resten sammen.`}
              </Text>
              {e.description ? (
                <Text variant="subhead" style={{ color: SOFT }}>
                  {e.description}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Icon name="clock" size={15} tint={SOFT} />
                <Text variant="footnote" style={{ color: SOFT, flex: 1 }}>
                  Det er ikke bindende, og du trenger ingen konto.
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                {declined ? null : <Button title="Ikke i år" variant="secondary" style={{ flex: 1 }} onPress={no} loading={rsvp.isPending} />}
                <Button title={declined ? 'Bli med likevel' : 'Ja, bli med'} style={{ flex: 1.4 }} onPress={questions} />
              </View>
            </View>
          ) : null}

          {/* What has been suggested so far is a reason to join; the rest is for those who are in. */}
          {!isOrganizer && !asking && !locked ? <TripPlan kitRef={kitRef} eventId={e.id} organizerName={host} onQuestions={questions} first={app.first} needsName={!me && !name} knownName={me ? null : name} closed={closed} /> : null}

          {!me && planning && !decided ? (
            <Text variant="footnote" align="center" style={{ color: SOFT }}>
              Uten appen får du ikke varsler. {host} sender deg lenken på nytt når dere skal stemme.
            </Text>
          ) : null}
          {going && e.selectedDate ? <AddToCalendarButton event={e} token={invite.personal ? null : invite.token} /> : null}
          {!asking && !locked && e.description && !isOrganizer ? (
            <Text variant="subhead" style={{ color: SOFT }}>
              {e.description}
            </Text>
          ) : null}
          {me && !isOrganizer && (planning || going) ? <ChatLine chat={{ eventId: e.id }} /> : null}
          {me && !isOrganizer ? <EventMessages eventId={e.id} isOrganizer={false} /> : null}
          {!isOrganizer && (planning || going) ? (polls.data ?? []).map((p) => <PollCard key={p.id} poll={p} pollRef={kitRef} fold />) : null}
          {going && kit?.bring.length ? (
            <LinkPanel>
              <TaskTab kit={kit} event={null} type={activityType('trip')} tasks={tasks} closed={closed} adding={adding} onAdding={setAdding} />
            </LinkPanel>
          ) : null}
          {going ? <PaymentCard kitRef={kitRef} /> : null}
          {going ? <ExpenseCard kitRef={kitRef} /> : null}
          {!me && (planning || going) && !closed ? <ChatInApp token={invite.token} /> : null}
          {!me ? (
            <Text variant="caption" align="center" style={{ color: 'rgba(255,255,255,0.65)', marginTop: spacing.xl }}>
              Sendt med Samle gjengen. {BRAND.tagline} {locked ? 'Den er gratis å bruke.' : 'Du trenger ikke app eller konto for å svare.'}
            </Text>
          ) : null}
        </Animated.View>
      </ScrollView>
      {app.element}
    </View>
  );
}
