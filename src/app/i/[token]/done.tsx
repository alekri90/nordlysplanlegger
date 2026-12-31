import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';

import { AppleIcon } from '@/components/brand/BrandIcons';
import { AppLogo } from '@/components/brand/AppLogo';
import { AddToCalendarButton } from '@/components/event/AddToCalendarButton';
import { KitFestival } from '@/components/kit/KitFestival';
import { WaitingRow } from '@/components/questions/WaitingRow';
import { SignupCard } from '@/components/signup/SignupCard';
import { WebPushCard } from '@/components/WebPushCard';
import { BottomBar, Button, Card, Icon, PageSkeleton, PressableScale, Screen, ScreenScroll, Text, type IconName } from '@/components/ui';
import { useCanGetPush, useEventKit, useFestival, useInvite, usePolls } from '@/data/hooks';
import { kitActivity } from '@/lib/activities';
import { APP_STORE_URL, PLAY_STORE_URL } from '@/lib/config';
import { isSeveral, myHousehold } from '@/lib/eventTasks';
import { firstName } from '@/lib/eventText';
import { bound, signupStep, waitsForMe } from '@/lib/festivalSignup';
import { isIosWeb, openAppStore, whereAmI } from '@/lib/getApp';
import { getGuestSecret } from '@/lib/guestIdentity';
import { givenName } from '@/lib/names';
import { useWebPush } from '@/lib/webPush';
import { useIsSignedIn } from '@/state/session';
import { spacing, useColors } from '@/theme';

/** What the app, or a profile on the website, gives you, said about this very plan. `push`: this browser can show notifications. */
function benefits(organizer: string, app: boolean, push: boolean): { icon: IconName; text: string }[] {
  if (!app) {
    return [
      ...(push ? [{ icon: 'bell' as const, text: 'Beskjed på telefonen når noe endres, om du vil' }] : []),
      { icon: 'calendar', text: 'Alle planene dine på ett sted, uten å lete etter lenker' },
      { icon: 'users', text: 'Se hvem som kommer, og skriv til de andre' },
      { icon: 'user-plus', text: `Du og ${organizer} blir venner, så ${organizer} kan invitere deg direkte` },
      { icon: 'plus', text: 'Lag en egen plan og inviter gjengen' },
    ];
  }
  return [
    { icon: 'bell', text: 'Beskjed når noe endres, og en påminnelse dagen før' },
    { icon: 'users', text: 'Se hvem som kommer, og skriv til de andre' },
    { icon: 'calendar', text: 'Alt dere skal i kalenderen din og på hjemskjermen' },
    { icon: 'user-plus', text: `Du og ${organizer} blir venner, så ${organizer} kan invitere deg rett i appen` },
  ];
}

/** Thanks! Then the app, with what it gives you for this plan — answering without it still works. */
export default function Done() {
  const colors = useColors();
  const { token, name: sent, attending } = useLocalSearchParams<{ token: string; name?: string; attending?: string }>();
  const invite = useInvite(token);
  const name = sent ?? givenName(invite.data?.myResponse) ?? undefined;
  const signedIn = useIsSignedIn();
  const browserPush = useWebPush((s) => s.state);
  const organizer = invite.data ? firstName(invite.data.organizer.name) : 'arrangøren';
  const isWeb = Platform.OS === 'web';
  const iosWeb = isIosWeb();
  // On an iPhone the app is the main way on; elsewhere (Android, a computer, already in the app) a profile.
  const appFirst = iosWeb && !!APP_STORE_URL;
  // An App Store link is no use on an Android phone.
  const appStore = whereAmI() === 'android-web' ? null : APP_STORE_URL;
  const polls = usePolls({ token });
  // What they put off on the cards (i/[token]/svar) stands as one row.
  // A festival: which days they can, and a table or not.
  const festival = !!kitActivity(invite.data?.activity?.activityType)?.kit.festival;
  const festivalQ = useFestival({ token }, festival && attending === '1');
  // Asked with a price: they are on when it is paid, and the card says how far they have come.
  const signup = festivalQ.data?.signup ? festivalQ.data : null;
  // Still to answer or pay: then nothing here says that it is done.
  const at = signup ? signupStep(signup.signup) : null;
  const left = waitsForMe(at);
  const kit = useEventKit({ token: attending === '0' ? null : token });
  const [secret, setSecret] = useState<string | null>(null);
  useEffect(() => {
    getGuestSecret().then(setSecret);
  }, []);
  const toSignup = () => router.push({ pathname: '/signup', params: { token, ...(name ? { name } : {}) } });
  const getApp = () => openAppStore({ token, secret: invite.data?.personal ? null : secret, name });

  const scale = useSharedValue(0);
  useEffect(() => {
    scale.value = withDelay(80, withSpring(1, { damping: 11, stiffness: 200 }));
  }, [scale]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  // Said «Kommer», but it was full: on the waiting list.
  const waitlisted = attending === '1' && invite.data?.myResponse?.status === 'waitlisted';
  // «Du får beskjed» only when we know a push reaches them.
  const told = useCanGetPush() === true;
  const title = left ? 'Ett steg igjen' : waitlisted ? 'Det er fullt' : attending === '0' ? 'Takk for beskjed' : name ? `Takk, ${firstName(name)}!` : 'Takk for svaret!';
  // No date yet: «Jeg er med» / «Ikke denne gangen».
  const undecided = invite.data?.event.status === 'draft';
  const body = waitlisted
    ? told
      ? 'Du står på venteliste. Du får beskjed hvis det blir ledig plass.'
      : `Du står på venteliste. Åpne lenken igjen senere for å se om du har fått plass, eller spør ${organizer}.`
    : undecided
    ? attending === '1'
      ? told
        ? `${organizer} vet at du er med. Du får beskjed når det er foreslått datoer.`
        : `${organizer} vet at du er med. Når det er foreslått datoer, åpner du den samme lenken og svarer.`
      : `${organizer} vet at du ikke er med denne gangen.`
    : attending === '1'
      ? signup
        ? `${organizer} har fått svaret ditt.`
        : festival
        ? `${organizer} vet at du er med.${festivalQ.data && !festivalQ.data.setup.decided ? ' Dagene dine kan du endre her.' : ''}`
        : `${organizer} vet at du kommer. Vi sees!`
      : attending === '0'
        ? `${organizer} vet at du ikke kan denne gangen.`
        : told
          ? `Du får beskjed når ${organizer} har låst datoen.`
          : `${organizer} gir beskjed når datoen er satt. Du kan også åpne lenken igjen for å se den.`;

  if (attending === '1' && (invite.isLoading || festivalQ.isLoading)) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  return (
    <Screen>
      <ScreenScroll contentContainerStyle={{ paddingTop: spacing.huge }} bottomInset={140}>
        {left ? null : (
          <Animated.View style={[{ alignSelf: 'center', width: 80, height: 80, borderRadius: 40, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' }, pop]}>
            <Icon name="check" size={40} tint="#fff" />
          </Animated.View>
        )}
        <Animated.View entering={FadeInDown.delay(150).duration(380)}>
          <Text variant="title1" align="center" style={{ marginTop: spacing.xl }} accessibilityRole="header">
            {title}
          </Text>
          <Text variant="body" color="textSecondary" align="center" style={{ marginTop: spacing.sm }}>
            {left ? (at!.state === 'yes' ? 'Du er med når du har svart.' : 'Du er påmeldt når det er betalt.') : body}
          </Text>
        </Animated.View>

        {signup && !waitlisted ? <SignupCard v={signup} kitRef={{ token }} style={{ marginTop: spacing.xxl }} /> : null}

        {attending === '1' && !waitlisted && invite.data && !undecided && invite.data.event.selectedDate && !(signup && !bound(signup)) ? (
          <Animated.View entering={FadeInDown.delay(200).duration(380)} style={{ marginTop: spacing.xl }}>
            <AddToCalendarButton event={invite.data.event} token={invite.data.personal ? null : token} />
          </Animated.View>
        ) : null}

        {invite.data && attending !== '0' && !waitlisted ? (
          <WaitingRow eventId={invite.data.event.id} kit={kit.data} polls={polls.data} us={!!kit.data && isSeveral(myHousehold(kit.data))} onAnswer={() => router.push({ pathname: '/i/[token]/svar', params: { token } })} style={{ marginTop: spacing.xxl }} />
        ) : null}

        {festival && !signup && attending === '1' && !waitlisted ? (
          <Animated.View entering={FadeInDown.delay(220).duration(380)} style={{ marginTop: spacing.xxl }}>
            <KitFestival kitRef={{ token }} event={null} details={kit.data?.details ?? null} compact />
          </Animated.View>
        ) : null}

        {attending !== '0' ? <WebPushCard title="Få beskjed når noe skjer" body={`Varslene kommer på telefonen når ${organizer} bestemmer eller endrer noe.`} style={{ marginTop: spacing.xxl }} /> : null}

        {/* Said no: they are done here. */}
        {!signedIn && attending !== '0' ? (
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
                {benefits(organizer, !isWeb || appFirst, browserPush !== 'none').map((b) => (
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
            {isWeb && !appFirst && (appStore || PLAY_STORE_URL) ? (
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.lg, marginTop: spacing.lg }}>
                {appStore ? (
                  <PressableScale onPress={() => Linking.openURL(appStore)} accessibilityLabel="Last ned for iPhone" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: spacing.sm }}>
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
