import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';

import { Button, Card, Divider, Header, ListRow, Screen, ScreenScroll, Skeleton, Text, Toggle } from '@/components/ui';
import { useNotificationPreferences, useSetNotificationPreferences } from '@/data/hooks';
import type { NotificationPreferences } from '@/data/types';
import { pushPermissionStatus, registerForPush } from '@/lib/push';
import { radius, spacing } from '@/theme';

const ROWS: { key: keyof NotificationPreferences; title: string; subtitle: string }[] = [
  { key: 'invites', title: 'Invitasjoner', subtitle: 'Når noen inviterer deg, eller spør om du vil invitere flere' },
  { key: 'responses', title: 'Svar', subtitle: 'Når gjengen svarer, når alle kan samme dag, og når noen melder seg av' },
  { key: 'yesResponses', title: 'Når noen sier ja', subtitle: '«Kari er med» – når noen takker ja til noe du har laget, etter at datoen er satt' },
  { key: 'dateLocked', title: 'Datoer og endringer', subtitle: 'Når en dato er bestemt eller endret, og når noe annet i planen endrer seg' },
  { key: 'messages', title: 'Beskjeder', subtitle: 'Nye beskjeder på et arrangement, også om ledige plasser' },
  { key: 'reminders', title: 'Påminnelser', subtitle: 'Mandag: denne uken · dagen før · 2 timer før · 2 timer etter at du så en invitasjon uten å svare' },
  { key: 'groupNudges', title: 'Forslag', subtitle: '«Skal vi finne neste dato?»' },
];

export default function NotificationSettings() {
  const prefs = useNotificationPreferences();
  const setPrefs = useSetNotificationPreferences();
  const [permission, setPermission] = useState<'granted' | 'denied' | 'undetermined'>('granted');

  useEffect(() => {
    pushPermissionStatus().then(setPermission);
  }, []);

  return (
    <Screen>
      <Header title="Varsler" />
      <ScreenScroll>
        {Platform.OS === 'web' ? (
          <Card muted style={{ marginBottom: spacing.lg, gap: spacing.xs }}>
            <Text variant="callout">Nettsiden kan ikke sende varsler til telefonen.</Text>
            <Text variant="footnote" color="textSecondary">
              Alt som har skjedd, finner du under Varsler (bjella). Valgene nedenfor gjelder varsler fra appen.
            </Text>
          </Card>
        ) : permission !== 'granted' ? (
          <Card muted style={{ marginBottom: spacing.lg, gap: spacing.md }}>
            <Text variant="callout">Varsler er slått av for appen.</Text>
            <Button
              title={permission === 'denied' ? 'Åpne innstillinger' : 'Slå på varsler'}
              size="sm"
              variant="ink"
              onPress={async () => {
                if (permission === 'denied') return Linking.openSettings();
                await registerForPush();
                setPermission(await pushPermissionStatus());
              }}
            />
          </Card>
        ) : null}
        {prefs.data ? (
          <Card style={{ paddingVertical: spacing.xs }}>
            {ROWS.map((r, i) => (
              <View key={r.key}>
                {i ? <Divider /> : null}
                <ListRow
                  title={r.title}
                  subtitle={r.subtitle}
                  trailing={<Toggle value={prefs.data[r.key]} onValueChange={(v) => setPrefs.mutate({ ...prefs.data!, [r.key]: v })} accessibilityLabel={r.title} />}
                />
              </View>
            ))}
            <Divider />
            <ListRow
              title="Betaling, avlysning og ledig plass"
              subtitle="Viktig for pengene dine, for å vite at noe er avlyst, og når du har fått plass fra ventelisten"
              trailing={
                <Text variant="footnote" color="textSecondary">
                  Alltid på
                </Text>
              }
            />
          </Card>
        ) : (
          <Skeleton height={440} rounded={radius.lg} />
        )}
      </ScreenScroll>
    </Screen>
  );
}
