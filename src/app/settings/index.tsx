import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, View } from 'react-native';

import { AppearanceSetting } from '@/components/settings/AppearanceSetting';
import { WidgetCountdownSetting } from '@/components/settings/WidgetCountdownSetting';
import { Card, Divider, Header, ListRow, Screen, ScreenScroll, Text, useToast } from '@/components/ui';
import { repo } from '@/data';
import { queryClient, useCanGetPush } from '@/data/hooks';
import { calendarSyncSupported } from '@/lib/calendarSync';
import { isDemoMode } from '@/lib/config';
import { useCalendarSyncState } from '@/state/calendarSync';
import { spacing } from '@/theme';

export default function Settings() {
  const calendarTitle = useCalendarSyncState((s) => s.calendarTitle);
  const [signingOut, setSigningOut] = useState(false);
  const toast = useToast();
  // The website can't notify anyone: only someone who also has the app has anything to choose.
  const noPush = useCanGetPush(Platform.OS === 'web') === false && Platform.OS === 'web';

  const signOut = async () => {
    const run = async () => {
      setSigningOut(true);
      try {
        await repo.signOut();
      } catch (e) {
        setSigningOut(false);
        toast({ message: e instanceof Error ? e.message : 'Kunne ikke logge ut. Prøv igjen.', tone: 'error' });
        return;
      }
      queryClient.clear();
      router.replace('/welcome');
    };
    if (Platform.OS === 'web') return run();
    Alert.alert('Logge ut?', undefined, [
      { text: 'Avbryt', style: 'cancel' },
      { text: 'Logg ut', style: 'destructive', onPress: run },
    ]);
  };

  return (
    <Screen>
      <Header title="Innstillinger" />
      <ScreenScroll>
        <Card style={{ paddingVertical: spacing.xs }}>
          <ListRow icon="bell" title="Varsler" subtitle={noPush ? 'Du får ikke varsler på nettsiden' : 'Velg hva du vil få beskjed om'} chevron onPress={() => router.push('/settings/notifications')} />
          <Divider />
          {calendarSyncSupported ? (
            <>
              <ListRow icon="calendar" title="Kalendersynk" subtitle={calendarTitle ?? 'Av'} chevron onPress={() => router.push('/settings/calendar')} />
              <Divider />
            </>
          ) : null}
          <AppearanceSetting />
          <Divider />
          {/* The home screen and lock screen widget is iPhone only. */}
          {Platform.OS === 'ios' ? (
            <>
              <WidgetCountdownSetting />
              <Divider />
            </>
          ) : null}
          <ListRow icon="shield" title="Personvern" subtitle="Hvem kan finne meg, blokkerte, eksport og sletting" chevron onPress={() => router.push('/settings/privacy')} />
          <Divider />
          <ListRow icon="help-circle" title="Hjelp og kontakt" subtitle="Spørsmål, vilkår og personvernerklæring" chevron onPress={() => router.push('/support')} />
        </Card>

        <Divider style={{ marginVertical: spacing.lg }} />

        <Card style={{ paddingVertical: spacing.xs }}>
          <ListRow icon="log-out" title={signingOut ? 'Logger ut …' : 'Logg ut'} destructive onPress={signOut} />
        </Card>

        <View style={{ marginTop: spacing.xl }}>
          <Text variant="caption" color="textTertiary" align="center">
            Samle gjengen {Constants.expoConfig?.version ?? ''}
            {isDemoMode ? ' · Demomodus' : ''}
          </Text>
        </View>
      </ScreenScroll>
    </Screen>
  );
}
