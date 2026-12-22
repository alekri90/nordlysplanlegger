import { router } from 'expo-router';
import { View } from 'react-native';

import { Button, PressableScale, Text } from '@/components/ui';
import { openAppStore } from '@/lib/getApp';
import { spacing } from '@/theme';
import type { useWaitlistGate } from './useWaitlistGate';

type Props = {
  wait: ReturnType<typeof useWaitlistGate>;
  places?: number | null;
  /** The link this event is opened with, to take along to the app. */
  token: string;
  /** The key to an answer given on this device through an open link. */
  secret?: string | null;
  name?: string | null;
  /** A personal link, or one with an answer key: only for this person. */
  personal?: boolean;
  declined?: boolean;
  pending?: boolean;
  onDecline: () => void;
  /** On the invitation (over the picture) the page is always dark. */
  onDark?: boolean;
};

/** A full plan for someone a push can't reach: what to do to get in line, and «Kan ikke komme». */
export function WaitlistGatePanel({ wait, places, token, secret, name, personal, declined, pending, onDecline, onDark }: Props) {
  if (!wait.gate) return null;
  const decline = declined ? 'Du har sagt at du ikke kan' : 'Kan ikke komme';
  // Centred on the invitation like the rest of it; in a card on the event page to the left.
  const align = onDark ? 'center' : 'left';
  const quiet = onDark ? { color: 'rgba(255,255,255,0.75)' } : undefined;
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: spacing.xs }}>
        <Text variant="headline" align={align} accessibilityRole="header" style={onDark ? { color: '#fff' } : undefined}>
          {places ? `Det er fullt · ${places} av ${places}` : 'Det er fullt'}
        </Text>
        <Text variant="subhead" align={align} color="textSecondary" style={quiet}>
          {wait.text}
        </Text>
      </View>
      {wait.gate === 'turn_on' ? <Button title="Slå på varsler" icon="bell" loading={wait.turningOn} onPress={wait.turnOn} /> : null}
      {wait.gate === 'profile' ? <Button title="Opprett profil" icon="user" onPress={() => router.push({ pathname: '/signup', params: { token } })} /> : null}
      {wait.gate === 'get_app' ? (
        <View style={{ gap: spacing.sm }}>
          <Button title="Last ned i App Store" icon="download" variant={onDark ? 'light' : 'ink'} onPress={() => openAppStore({ token, secret, name: name ?? undefined })} />
          {/* Said before the tap, because of what the copy holds. */}
          <Text variant="caption" align={align} color="textSecondary" style={quiet}>
            {personal || secret ? 'Trykket kopierer også invitasjonen din. Den er bare for deg, så ikke del den videre.' : 'Trykket kopierer også invitasjonen.'} Åpne den igjen når du har appen.
          </Text>
        </View>
      ) : null}
      {onDark && wait.gate !== 'ask' ? (
        // Over the picture every button is white: the way out is text, so the way in stands out.
        <PressableScale onPress={onDecline} disabled={declined || pending} style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg }}>
          <Text variant="callout" style={{ color: 'rgba(255,255,255,0.85)', textDecorationLine: declined ? 'none' : 'underline' }}>
            {decline}
          </Text>
        </PressableScale>
      ) : (
        <Button title={decline} variant="secondary" size="md" disabled={declined || pending} onPress={onDecline} />
      )}
    </View>
  );
}
