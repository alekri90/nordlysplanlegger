import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';

import { Button, Card, Divider, Header, ListRow, Screen, ScreenScroll, Skeleton, Text, Toggle, useToast } from '@/components/ui';
import { BLOCKED_HELP } from '@/components/WebPushCard';
import { useCanGetPushQuery, useNotificationPreferences, useSetNotificationPreferences } from '@/data/hooks';
import type { NotificationPreferences } from '@/data/types';
import { APP_STORE_URL } from '@/lib/config';
import { whereAmI } from '@/lib/getApp';
import { pushPermissionStatus, registerForPush } from '@/lib/push';
import { turnOffWebPush, turnOnWebPush, useWebPush } from '@/lib/webPush';
import { radius, spacing } from '@/theme';

const ROWS: { key: keyof NotificationPreferences; title: string; subtitle: string }[] = [
  { key: 'responses', title: 'Svar', subtitle: 'Når gjengen svarer, og når noen melder seg av' },
  { key: 'yesResponses', title: 'Når noen sier ja', subtitle: '«Kari er med» – når noen takker ja til noe du har laget, etter at datoen er satt' },
  { key: 'messages', title: 'Chat og beskjeder', subtitle: 'Nye meldinger i chatten, beskjeder på et arrangement, og når noen spør om du vil invitere flere' },
  { key: 'reminders', title: 'Påminnelser', subtitle: 'Mandag: denne uken · dagen før · 2 timer før · å dele bilder etterpå' },
  { key: 'groupNudges', title: 'Forslag', subtitle: '«Skal vi finne neste dato?»' },
];

/** Never switched off here. The phone's own setting still stops everything. */
const ALWAYS: { title: string; subtitle: string }[] = [
  { title: 'Invitasjoner', subtitle: 'Når noen inviterer deg til noe' },
  { title: 'Det du må svare på', subtitle: 'Når noen venter på svaret ditt, når det trengs noe til en plan, og når du har fått en oppgave' },
  { title: 'Dato og avlysning', subtitle: 'Når datoen er bestemt, når alle kan samme dag, og når noe er avlyst' },
  { title: 'Betaling og plass', subtitle: 'Når du skylder noen eller får penger, og når du har fått plass fra ventelisten' },
];

export default function NotificationSettings() {
  const prefs = useNotificationPreferences();
  const setPrefs = useSetNotificationPreferences();
  const toast = useToast();
  const [permission, setPermission] = useState<'granted' | 'denied' | 'undetermined'>('granted');

  // On the website the switches only mean something to someone who also has the app on a phone.
  const web = Platform.OS === 'web';
  const push = useCanGetPushQuery(web);
  const checking = web && push.isLoading;

  useEffect(() => {
    pushPermissionStatus().then(setPermission);
  }, []);

  // On Android the browser can show them itself.
  const { state: browser, busy } = useWebPush();
  if (web && push.data === false && browser === 'none') return <NoPushOnWeb />;

  const toggleBrowser = async (on: boolean) => {
    if (busy) return;
    if (!on) return turnOffWebPush();
    if (!(await turnOnWebPush())) toast({ message: useWebPush.getState().state === 'blocked' ? BLOCKED_HELP : 'Kunne ikke slå på varsler. Prøv igjen.', tone: 'error' });
  };

  return (
    <Screen>
      <Header title="Varsler" />
      <ScreenScroll>
        {checking ? null : browser !== 'none' ? (
          <Card style={{ marginBottom: spacing.lg, paddingVertical: spacing.xs }}>
            <ListRow
              title="Varsler på denne telefonen"
              subtitle={browser === 'blocked' ? BLOCKED_HELP : 'De kommer også når du ikke har nettsiden oppe'}
              trailing={browser === 'blocked' ? undefined : <Toggle value={browser === 'on'} onValueChange={toggleBrowser} accessibilityLabel="Varsler på denne telefonen" />}
            />
          </Card>
        ) : web ? (
          <Card muted style={{ marginBottom: spacing.lg, gap: spacing.xs }}>
            <Text variant="callout">Valgene gjelder appen på telefonen din.</Text>
            <Text variant="footnote" color="textSecondary">
              Varslene kommer der, ikke på nettsiden.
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
        {browser !== 'none' && push.data === false ? null : prefs.data && !checking ? (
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
            {ALWAYS.map((r) => (
              <View key={r.title}>
                <Divider />
                <ListRow
                  title={r.title}
                  subtitle={r.subtitle}
                  trailing={
                    <Text variant="footnote" color="textSecondary">
                      Alltid på
                    </Text>
                  }
                />
              </View>
            ))}
          </Card>
        ) : (
          <Skeleton height={440} rounded={radius.lg} />
        )}
      </ScreenScroll>
    </Screen>
  );
}

/** Someone who only uses the website: no switches that look turned on, but what to do instead. */
function NoPushOnWeb() {
  const where = whereAmI();
  return (
    <Screen>
      <Header title="Varsler" />
      <ScreenScroll>
        <Card style={{ gap: spacing.md }}>
          <Text variant="headline">{where === 'android-web' ? 'Denne nettleseren kan ikke vise varsler' : 'Du får ikke varsler på nettsiden'}</Text>
          <Text variant="body" color="textSecondary">
            {where === 'android-web'
              ? 'Åpne samlegjengen.no i Chrome, så kan du slå på varsler her.'
              : where === 'ios-web'
                ? 'Med iPhone-appen får du beskjed når noen inviterer deg eller svarer, og en påminnelse dagen før.'
                : 'Har du iPhone, får du varsler med appen. Android-appen er ikke ute ennå.'}
          </Text>
          <Text variant="body" color="textSecondary">
            Alt som har skjedd, finner du under bjella.
          </Text>
          {where === 'ios-web' && APP_STORE_URL ? <Button title="Hent iPhone-appen" variant="ink" onPress={() => Linking.openURL(APP_STORE_URL!).catch(() => {})} /> : null}
          <Button title="Se hva som har skjedd" icon="bell" variant={where === 'ios-web' ? 'secondary' : 'ink'} onPress={() => router.push('/notifications')} />
        </Card>
      </ScreenScroll>
    </Screen>
  );
}
