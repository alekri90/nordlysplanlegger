import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { openInApp } from '@/components/event/useAppFirst';
import { Button, PressableScale, Text } from '@/components/ui';
import type { InviteView } from '@/data/types';
import { PLAY_STORE_URL } from '@/lib/config';
import { firstName } from '@/lib/eventText';
import { whereAmI } from '@/lib/getApp';
import { spacing } from '@/theme';

/**
 * «Med appen»: instead of «Kommer» on the link, for somebody without an account. On an iPhone the way goes by the App Store,
 * everywhere else one makes the account right here. «Kan ikke» never asks for anything.
 */
export function AppGate({ invite, pending, onDecline }: { invite: InviteView; pending: boolean; onDecline: () => void }) {
  const where = whereAmI();
  const [tried, setTried] = useState(false);
  const host = firstName(invite.organizer.name);
  const token = invite.token;
  const declined = invite.myResponse?.status === 'declined';
  const store = where === 'ios-web';
  const android = where === 'android-web';
  const title = store ? 'Bli med i appen' : 'Lag bruker og bli med';
  const why = `${host} bruker appen til program og beskjeder.`;
  const body = store ? `${why} Den er gratis.` : android && !PLAY_STORE_URL ? 'Appen er ikke på Google Play ennå. Lag bruker her, så kan du få varsler i nettleseren i stedet.' : `${why} Det er gratis, og tar et minutt.`;

  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="title3" align="center" style={{ color: '#fff' }} accessibilityRole="header">
        {title}
      </Text>
      <Text variant="subhead" align="center" style={{ color: 'rgba(255,255,255,0.8)', marginBottom: spacing.sm }}>
        {declined ? `Du har sagt at du ikke kan. Ombestemmer du deg, ${store ? 'blir du med i appen' : 'lager du en bruker her'}.` : body}
      </Text>
      <Button
        title={store ? 'Hent appen og bli med' : 'Lag bruker og bli med'}
        icon={store ? 'download' : 'user-plus'}
        onPress={() => router.push({ pathname: store ? '/i/[token]/app' : '/i/[token]/registrer', params: { token } })}
      />
      {store || android ? (
        <Button
          title="Jeg har appen"
          variant="secondary"
          onPress={() => {
            setTried(true);
            openInApp(token);
          }}
          accessibilityHint="Åpner invitasjonen i appen"
        />
      ) : null}
      {tried ? (
        <Text variant="footnote" align="center" accessibilityLiveRegion="polite" style={{ color: 'rgba(255,255,255,0.8)' }}>
          Skjedde det ingenting? Finn menyen i hjørnet, velg å åpne siden i nettleseren, og trykk igjen der. Er ikke appen på telefonen, trykker du på knappen over.
        </Text>
      ) : null}
      {declined ? null : (
        <PressableScale onPress={onDecline} disabled={pending} accessibilityRole="button" accessibilityHint={`${host} får beskjed`} style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg }}>
          <Text variant="callout" style={{ color: 'rgba(255,255,255,0.8)' }}>
            Kan ikke komme
          </Text>
        </PressableScale>
      )}
    </View>
  );
}
