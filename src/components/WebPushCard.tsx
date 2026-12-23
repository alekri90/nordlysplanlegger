import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Icon, Text, useToast } from '@/components/ui';
import { turnOnWebPush, useWebPush } from '@/lib/webPush';
import { useIsSignedIn } from '@/state/session';
import { spacing } from '@/theme';

export const BLOCKED_HELP = 'Nettleseren har fått beskjed om å ikke vise varsler herfra. Trykk på ikonet til venstre for adressen øverst, og tillat varsler.';

/** «Slå på varsler» for someone on Android who uses the website. Nothing anywhere else, or when they are on. */
export function WebPushCard({ title, body, style }: { title: string; body: string; style?: StyleProp<ViewStyle> }) {
  const { state, busy } = useWebPush();
  const signedIn = useIsSignedIn();
  const toast = useToast();
  if (state !== 'off' || !signedIn) return null;
  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Icon name="bell" size={20} color="primary" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline">{title}</Text>
          <Text variant="footnote" color="textSecondary">
            {body}
          </Text>
        </View>
      </View>
      <Button
        title="Slå på varsler"
        variant="secondary"
        size="md"
        loading={busy}
        onPress={async () => {
          if (await turnOnWebPush()) toast({ message: 'Varsler er på', tone: 'success', icon: 'bell' });
          else toast({ message: useWebPush.getState().state === 'blocked' ? BLOCKED_HELP : 'Kunne ikke slå på varsler. Prøv igjen.', tone: 'error' });
        }}
      />
    </Card>
  );
}
