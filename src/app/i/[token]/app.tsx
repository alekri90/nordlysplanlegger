import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { Missing } from '@/components/Missing';
import { BottomBar, Button, Card, Header, Icon, Screen, ScreenScroll, Text } from '@/components/ui';
import { useInvite } from '@/data/hooks';
import { openAppStore, whereAmI } from '@/lib/getApp';
import { useIsSignedIn } from '@/state/session';
import { spacing, useColors } from '@/theme';

const STEPS = [
  { title: 'Last ned Samle gjengen', text: 'Vi kopierer invitasjonen for deg.' },
  { title: 'Åpne appen og trykk «Lim inn»', text: 'Da finner appen invitasjonen din.' },
  { title: 'Lag bruker og svar', text: 'Navn og e-post. Ingen passord.' },
];

/** «Med appen» on an iPhone: what is going to happen, before the App Store takes over. The steps fit the store build too. */
export default function GetApp() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const colors = useColors();
  const invite = useInvite(token);
  const signedIn = useIsSignedIn();
  if (signedIn) return <Redirect href={{ pathname: '/i/[token]', params: { token } }} />;
  // No App Store here: the account is made on this page's own way in.
  if (whereAmI() !== 'ios-web') return <Redirect href={{ pathname: '/i/[token]/registrer', params: { token } }} />;
  if (!invite.data) return <Missing query={invite} title="Invitasjonen finnes ikke lenger" body="Spør den som inviterte deg om en ny lenke." />;

  return (
    <Screen>
      <Header back="close" onBack={() => (router.canGoBack() ? router.back() : router.replace({ pathname: '/i/[token]', params: { token } }))} />
      <ScreenScroll bottomInset={130}>
        <View accessible accessibilityLabel="Steg 1 av 3" style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xl }}>
          {STEPS.map((s, i) => (
            <View key={s.title} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i ? colors.surfaceMuted : colors.primary }} />
          ))}
        </View>
        <Text variant="title1" accessibilityRole="header">
          Tre steg, så er du med
        </Text>
        <View style={{ gap: spacing.xl, marginTop: spacing.xl }}>
          {STEPS.map((s, i) => (
            <View key={s.title} accessible style={{ flexDirection: 'row', gap: spacing.md }}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="callout" color="primary">
                  {i + 1}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="headline">{s.title}</Text>
                <Text variant="subhead" color="textSecondary">
                  {s.text}
                </Text>
              </View>
            </View>
          ))}
        </View>
        <Card style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.xxl }}>
          <Icon name="message-circle" size={20} color="primary" />
          <Text variant="subhead" style={{ flex: 1 }}>
            Går du deg vill? Trykk på lenken i meldingen igjen når appen er lastet ned.
          </Text>
        </Card>
      </ScreenScroll>
      <BottomBar>
        <Button title="Åpne App Store" variant="ink" onPress={() => openAppStore({ token })} accessibilityHint="Kopierer invitasjonen og åpner App Store" />
      </BottomBar>
    </Screen>
  );
}
