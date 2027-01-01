import { router } from 'expo-router';
import { View } from 'react-native';

import { Button, Icon, Text } from '@/components/ui';
import { whereAmI } from '@/lib/getApp';
import { radius, spacing, useColors } from '@/theme';

/** For somebody who has answered on the link without an account: the chat needs one, and this is the way to it. */
export function ChatInApp({ token }: { token: string }) {
  const colors = useColors();
  // Only an iPhone has somewhere to get the app; everybody else makes a profile here, and the answer goes along with it.
  const store = whereAmI() === 'ios-web';
  return (
    <View style={{ gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.tileSky }}>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Icon name="message-circle" size={22} color="onTileSky" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline" color="onTileSky" accessibilityRole="header">
            {store ? 'Chatten er i appen' : 'Bli med i chatten'}
          </Text>
          <Text variant="subhead" color="onTileSky">
            {store ? 'Logg inn der, så er du med i samtalen.' : 'Lag en profil, så er du med i samtalen. Svaret ditt følger med.'}
          </Text>
        </View>
      </View>
      <Button
        title={store ? 'Få appen' : 'Lag profil'}
        variant="secondary"
        size="md"
        onPress={() => router.push({ pathname: '/i/[token]/done', params: { token, attending: '1' } })}
      />
    </View>
  );
}
