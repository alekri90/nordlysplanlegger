import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';

import { AppleIcon } from '@/components/brand/BrandIcons';
import { AppLogo } from '@/components/brand/AppLogo';
import { AddToCalendarButton } from '@/components/event/AddToCalendarButton';
import { KitParty } from '@/components/kit/KitParty';
import { PollCard } from '@/components/poll/PollCard';
import { BottomBar, Button, Card, Icon, PressableScale, Screen, ScreenScroll, Text, type IconName } from '@/components/ui';
import { useEventKit, useInvite, usePolls } from '@/data/hooks';
import { kitActivity } from '@/lib/activities';
import { APP_STORE_URL, inviteUrl, PLAY_STORE_URL } from '@/lib/config';
import { firstName } from '@/lib/eventText';
import { getGuestSecret } from '@/lib/guestIdentity';
import { useIsSignedIn } from '@/state/session';
import { spacing, useColors } from '@/theme';

/** What the app gives you, said about this very plan. */
function benefits(organizer: string): { icon: IconName; text: string }[] {
  return [
    { icon: 'bell', text: 'Beskjed når noe endres, og en påminnelse dagen før' },
    { icon: 'users', text: 'Se hvem som kommer, og skriv til de andre' },
    { icon: 'calendar', text: 'Alt dere skal i kalenderen din og på hjemskjermen' },
    { icon: 'user-plus', text: `Du og ${organizer} blir venner, så ${organizer} kan invitere deg rett i appen` },
  ];
}

/** Safari on an iPhone or iPad (where the App Store link leads somewhere). */
function isIosWeb() {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

/**
 * «Hent appen»: the invitation goes along on the clipboard, so the app can open it (and link this
 * answer) the first time it starts. Written straight away, while the tap still counts as the user's.
 */
function copyForApp(token: string, secret: string | null, name: string | undefined) {
  // A personal link already links the answer by itself; only an open link needs the answer key.
  const text = `${inviteUrl(token)}${secret ? `#k=${secret}${name ? `&n=${encodeURIComponent(name)}` : ''}` : ''}`;
  try {
    void navigator.clipboard?.writeText(text).catch(() => {});
  } catch {}
}

/** Thanks! Then the app, with what it gives you for this plan — answering without it still works. */
export default function Done() {
  const colors = useColors();
  const { token, name, attending } = useLocalSearchParams<{ token: string; name?: string; attending?: string }>();
  const invite = useInvite(token);
  const signedIn = useIsSignedIn();
  const organizer = invite.data ? firstName(invite.data.organizer.name) : 'arrangøren';
  const isWeb = Platform.OS === 'web';
  const iosWeb = isIosWeb();
  // On an iPhone the app is the main way on; elsewhere (Android, a computer, already in the app) a profile.
  const appFirst = iosWeb && !!APP_STORE_URL;
  const polls = usePolls({ token });
  // Julaften, nyttårsaften: how many adults and children they bring, asked while they're here.
  const partyKit = !!kitActivity(invite.data?.activity?.activityType)?.kit.party;
  const kit = useEventKit({ token: partyKit && attending === '1' ? token : null });
  const [secret, setSecret] = useState<string | null>(null);
  useEffect(() => {
    getGuestSecret().then(setSecret);
  }, []);
  const toSignup = () => router.push({ pathname: '/signup', params: { token, ...(name ? { name } : {}) } });
  const getApp = () => {
    copyForApp(token, invite.data?.personal ? null : secret, name);
    Linking.openURL(APP_STORE_URL!);
  };

  const scale = useSharedValue(0);
  useEffect(() => {
    scale.value = withDelay(80, withSpring(1, { damping: 11, stiffness: 200 }));
  }, [scale]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  // Said «Kommer», but it was full: on the waiting list.
  const waitlisted = attending === '1' && invite.data?.myResponse?.status === 'waitlisted';
  const title = waitlisted ? 'Det er fullt' : attending === '0' ? 'Takk for beskjed' : name ? `Takk, ${firstName(name)}!` : 'Takk for svaret!';
  // No date yet: «Jeg er med» / «Ikke denne gangen».
  const undecided = invite.data?.event.status === 'draft';
  // Said yes: what's still open to vote on (middag, aktiviteter) comes right here, while they're at it.
  const openPolls = attending === '1' && !waitlisted ? (polls.data ?? []).filter((p) => !p.closed && p.options.length) : [];
  const body = waitlisted
    ? signedIn
      ? 'Du står på venteliste. Du får beskjed i appen hvis det blir ledig plass.'
      : 'Du står på venteliste. Åpne lenken igjen senere for å se om du har fått plass.'
    : undecided
    ? attending === '1'
      ? signedIn
        ? `${organizer} vet at du er med. Du får beskjed i appen når det er foreslått datoer.`
        : `${organizer} vet at du er med. Når det er foreslått datoer, åpner du den samme lenken og svarer.`
      : `${organizer} vet at du ikke er med denne gangen.`
    : attending === '1'
      ? `${organizer} vet at du kommer. Vi sees!`
      : attending === '0'
        ? `${organizer} vet at du ikke kan denne gangen.`
        : signedIn
          ? `Du får beskjed i appen når ${organizer} har låst datoen.`
          : `${organizer} gir beskjed når datoen er satt. Du kan også åpne lenken igjen for å se den.`;

  return (
    <Screen>
      <ScreenScroll contentContainerStyle={{ paddingTop: spacing.huge }} bottomInset={140}>
        <Animated.View style={[{ alignSelf: 'center', width: 80, height: 80, borderRadius: 40, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' }, pop]}>
          <Icon name="check" size={40} tint="#fff" />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(150).duration(380)}>
          <Text variant="title1" align="center" style={{ marginTop: spacing.xl }} accessibilityRole="header">
            {title}
          </Text>
          <Text variant="body" color="textSecondary" align="center" style={{ marginTop: spacing.sm }}>
            {body}
          </Text>
        </Animated.View>

        {attending === '1' && !waitlisted && invite.data && !undecided && invite.data.event.selectedDate ? (
          <Animated.View entering={FadeInDown.delay(200).duration(380)} style={{ marginTop: spacing.xl }}>
            <AddToCalendarButton event={invite.data.event} token={invite.data.personal ? null : token} />
          </Animated.View>
        ) : null}

        {partyKit && kit.data && attending === '1' && !waitlisted ? (
          <Animated.View entering={FadeInDown.delay(220).duration(380)} style={{ marginTop: spacing.xxxl }}>
            <KitParty kit={kit.data} kitRef={{ token }} compact />
          </Animated.View>
        ) : null}

        {openPolls.length ? (
          <Animated.View entering={FadeInDown.delay(250).duration(380)} style={{ marginTop: spacing.xxxl, gap: spacing.md }}>
            <View style={{ gap: spacing.xs }}>
              <Text variant="title3">Hva har du lyst på?</Text>
              <Text variant="subhead" color="textSecondary">
                Stem, eller foreslå noe annet. Det som får flest stemmer, blir det.
              </Text>
            </View>
            {openPolls.map((p) => (
              <PollCard key={p.id} poll={p} pollRef={{ token }} />
            ))}
          </Animated.View>
        ) : null}

        {!signedIn ? (
          <Animated.View entering={FadeInDown.delay(300).duration(380)}>
            <Card style={{ marginTop: spacing.xxxl, gap: spacing.md, paddingVertical: spacing.xl }}>
              <View style={{ alignItems: 'center', gap: spacing.sm }}>
                <AppLogo size={52} />
                <Text variant="title3" align="center">
                  {appFirst ? 'Få med deg resten i appen' : 'Lag en profil, så slipper du lenker'}
                </Text>
                {/* A profile on the web takes the answer along; the app from the store does not yet (see below). */}
                <Text variant="subhead" color="textSecondary" align="center">
                  {appFirst ? 'Gratis å bruke.' : 'Gratis, og svaret ditt følger med.'}
                </Text>
              </View>
              <View style={{ gap: spacing.sm, marginTop: spacing.xs }}>
                {benefits(organizer).map((b) => (
                  <View key={b.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    <Icon name={b.icon} size={16} color="primary" />
                    <Text variant="subhead" color="textSecondary" style={{ flex: 1 }}>
                      {b.text}
                    </Text>
                  </View>
                ))}
              </View>
              {appFirst ? (
                <>
                  <Button
                    title="Hent Samle gjengen"
                    icon="download"
                    variant="ink"
                    style={{ marginTop: spacing.sm }}
                    onPress={getApp}
                    accessibilityHint="Kopierer invitasjonen og åpner App Store"
                  />
                  {/*
                    What the tap does, said before it is done: the copy holds what lets you change the answer.
                    It says nothing about the app picking it up: the paste prompt (ClipboardInvite) is not in the
                    store build 1.5.4, and a fresh install runs that build's own code first.
                  */}
                  <Text variant="caption" color="textSecondary" align="center">
                    Trykket kopierer også invitasjonen din. Den er bare for deg, så ikke del den videre.
                  </Text>
                  <PressableScale onPress={toSignup} accessibilityLabel="Opprett profil på nett i stedet" style={{ alignSelf: 'center', padding: spacing.sm }}>
                    <Text variant="footnote" color="textSecondary" style={{ textDecorationLine: 'underline' }}>
                      Eller opprett profil på nett
                    </Text>
                  </PressableScale>
                </>
              ) : (
                <Button title="Opprett profil" variant="ink" style={{ marginTop: spacing.sm }} onPress={toSignup} />
              )}
              <Text variant="caption" color="textTertiary" align="center">
                Svaret ditt er lagret uansett.
              </Text>
            </Card>
            {isWeb && !appFirst && (APP_STORE_URL || PLAY_STORE_URL) ? (
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.lg, marginTop: spacing.lg }}>
                {APP_STORE_URL ? (
                  <PressableScale onPress={() => Linking.openURL(APP_STORE_URL!)} accessibilityLabel="Last ned for iPhone" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: spacing.sm }}>
                    <AppleIcon size={14} />
                    <Text variant="footnote" color="textSecondary">
                      App Store
                    </Text>
                  </PressableScale>
                ) : null}
                {PLAY_STORE_URL ? (
                  <PressableScale onPress={() => Linking.openURL(PLAY_STORE_URL!)} accessibilityLabel="Last ned for Android" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: spacing.sm }}>
                    <Icon name="smartphone" size={14} color="textSecondary" />
                    <Text variant="footnote" color="textSecondary">
                      Google Play
                    </Text>
                  </PressableScale>
                ) : null}
              </View>
            ) : null}
          </Animated.View>
        ) : null}
      </ScreenScroll>
      <BottomBar>
        <Button
          variant={signedIn ? 'ink' : 'ghost'}
          title={signedIn ? 'Til forsiden' : 'Ferdig, tilbake til invitasjonen'}
          onPress={() => (signedIn ? router.replace('/(tabs)') : router.replace({ pathname: '/i/[token]', params: { token } }))}
        />
      </BottomBar>
    </Screen>
  );
}
