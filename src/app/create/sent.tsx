import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Platform, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';

import { ShareGrid } from '@/components/event/ShareSheet';
import { PersonalLinks } from '@/components/event/PersonalLinks';
import { namesLine } from '@/components/people/SelectedSummary';
import { WebPushCard } from '@/components/WebPushCard';
import { BottomBar, Button, Card, Confetti, Icon, Screen, ScreenScroll, Text, useToast } from '@/components/ui';
import type { GuestInvite } from '@/data/types';
import { useEvent, useFestival, useUpdateEvent } from '@/data/hooks';
import { thumb } from '@/lib/categories';
import { inviteUrl } from '@/lib/config';
import { repeatSummary } from '@/lib/recurrence';
import { eventInviteMessage, inviteMessage } from '@/lib/share';
import { eventDateLine, firstName } from '@/lib/eventText';
import { useCreateDraft } from '@/state/createDraft';
import { useLeaveCreate } from '@/state/leaveCreate';
import { useRestaurantPicks } from '@/state/restaurantPicks';
import { motion, radius, spacing, useColors } from '@/theme';

/** Sent! Says who has been told; the link is for whoever is left. */
export default function CreateSent() {
  const colors = useColors();
  const { id, token, guests: guestsParam, unlocked } = useLocalSearchParams<{ id: string; token: string; guests?: string; unlocked?: string }>();
  const guests = parseGuests(guestsParam);
  const event = useEvent(id);
  const resetDraft = useCreateDraft((s) => s.reset);
  const [linkOpen, setLinkOpen] = useState(false);
  const leave = useLeaveCreate();

  const scale = useSharedValue(0);
  useEffect(() => {
    scale.value = withDelay(100, withSpring(1, { ...motion.spring, damping: 11 }));
  }, [scale]);
  const check = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const e = event.data;
  const festivalQ = useFestival({ eventId: id }, e?.activityType === 'festival');
  const isPoll = e?.status === 'polling';
  // «Bare med appen» was chosen, but didn't get through: no sharing until it has.
  const toast = useToast();
  const update = useUpdateEvent(id);
  const open = !!unlocked && !e?.appRequired;
  const lock = async () => {
    try {
      await update.mutateAsync({ appRequired: true });
    } catch {
      toast({ message: 'Fikk det ikke til nå. Sjekk nettet, og prøv igjen.', tone: 'error' });
    }
  };
  const notified = (e?.members ?? []).filter((m) => m.role === 'guest' && m.userId).map((m) => m.person.name);

  const finish = useCallback(() => {
    resetDraft();
    void leave(`/event/${id}`);
  }, [resetDraft, leave, id]);

  // The plan is out: empty it now, so going back can neither keep it as a draft nor send it twice.
  useEffect(() => {
    resetDraft();
    useRestaurantPicks.getState().clear();
  }, [resetDraft]);

  // Android's back button does what the swipe can't here: on to the event, not back into the flow.
  // (In a browser the steps are out of the history already: useDropSteps.)
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      finish();
      return true;
    });
    return () => sub.remove();
  }, [finish]);

  return (
    <Screen>
      <Confetti count={28} />
      <ScreenScroll contentContainerStyle={{ paddingTop: spacing.xxxl }} bottomInset={130}>
        <Animated.View style={[{ alignSelf: 'center', width: 76, height: 76, borderRadius: 38, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' }, check]}>
          <Icon name="check" size={38} tint="#fff" />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(200).duration(380)}>
          <Text variant="title1" align="center" style={{ marginTop: spacing.xl }} accessibilityRole="header">
            {notified.length ? 'Invitasjonen er sendt!' : isPoll || e?.status === 'draft' ? 'Invitasjonen er klar!' : 'Arrangementet er klart!'}
          </Text>
          <Text variant="body" color="textSecondary" align="center" style={{ marginTop: spacing.sm, paddingHorizontal: spacing.lg }}>
            {notified.length
              ? `${namesLine(notified)} har fått beskjed.`
              : e?.appRequired || open
                ? 'Del lenken med gjengen. De lager bruker i appen, og så svarer de.'
              : isPoll
                ? 'Del lenken med gjengen. De trykker på dagene de ikke kan – uten app eller konto.'
                : e?.activityType === 'trip' && e.status === 'draft'
                  ? 'Del lenken med gjengen. De sier hvem de er, når de kan og hva de har lyst på, uten app eller konto.'
                : e?.activityType === 'festival'
                  ? `Del lenken med gjengen. De registrerer seg og svarer ${festivalQ.data?.setup.decided ? 'om de blir med' : 'hvilke dager de vil'}, også uten appen.`
                : 'Del lenken, så kan alle svare om de kommer.'}
          </Text>
        </Animated.View>

        {e ? (
          <Animated.View entering={FadeInDown.delay(300).duration(380)}>
            <Card style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center', marginTop: spacing.xxl }}>
              <Image source={{ uri: thumb(e.coverImageUrl, 240) }} style={{ width: 56, height: 56, borderRadius: radius.md }} contentFit="cover" />
              <View style={{ flex: 1 }}>
                <Text variant="headline" numberOfLines={1}>
                  {e.title}
                </Text>
                <Text variant="footnote" color="textSecondary">
                  {eventDateLine(e)} · fra {firstName(e.organizer.name)}
                </Text>
                {e.series ? (
                  <Text variant="footnote" color="primary" style={{ marginTop: 2 }}>
                    {repeatSummary(e.series, e.selectedDate)}
                  </Text>
                ) : null}
              </View>
            </Card>
          </Animated.View>
        ) : null}

        <Animated.View entering={FadeIn.delay(450)} style={{ marginTop: spacing.xxl }}>
          {open ? (
            <Card style={{ gap: spacing.md }}>
              <View>
                <Text variant="headline">Vent med å dele lenken</Text>
                <Text variant="footnote" color="textSecondary" style={{ marginTop: 2 }}>
                  «Bare med appen» ble ikke slått på, så alle kan svare uten bruker.
                </Text>
              </View>
              <Button title="Slå det på nå" variant="secondary" size="md" loading={update.isPending} onPress={lock} />
            </Card>
          ) : notified.length && !linkOpen ? (
            <Button title={e?.appRequired ? 'Flere som skal med? Del lenken' : 'Noen uten appen? Del lenken'} variant="ghost" icon="link" onPress={() => setLinkOpen(true)} />
          ) : (
            <ShareGrid
              url={inviteUrl(token ?? '')}
              title={e?.title ?? ''}
              message={e ? eventInviteMessage(e, inviteUrl(token ?? '')) : inviteMessage('', inviteUrl(token ?? ''))}
            />
          )}
        </Animated.View>

        <WebPushCard title="Få beskjed når noen svarer" body="Varslene kommer på telefonen, også når du ikke har siden oppe." style={{ marginTop: spacing.xxl }} />

        {guests.length && e ? (
          <Animated.View entering={FadeInDown.delay(520).duration(380)} style={{ marginTop: spacing.xxl }}>
            <PersonalLinks guests={guests} event={e} />
          </Animated.View>
        ) : null}
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title="Se arrangementet" onPress={finish} />
      </BottomBar>
    </Screen>
  );
}

function parseGuests(raw?: string): GuestInvite[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as GuestInvite[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
