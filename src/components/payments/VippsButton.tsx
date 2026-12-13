import { Image } from 'expo-image';
import type { StyleProp, ViewStyle } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { haptics } from '@/lib/haptics';
import { radius, spacing } from '@/theme';

/** Vipps' own orange, the same in light and dark. */
const VIPPS_ORANGE = '#FF5B24';
// The white wordmark, cut from Vipps' logo: one sharp picture (161 × 42), drawn smaller.
const LOGO = require('../../../assets/vipps-logo.png');
const LOGO_HEIGHT = 16;
const LOGO_WIDTH = Math.round((LOGO_HEIGHT * 161) / 42);

/** «Åpne [vipps]»: an orange button that opens the Vipps app. */
export function VippsButton({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <PressableScale
      onPress={() => {
        haptics.light();
        onPress();
      }}
      scaleTo={0.97}
      accessibilityRole="button"
      accessibilityLabel="Åpne Vipps"
      style={[
        {
          alignSelf: 'flex-start',
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          height: 44,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.pill,
          backgroundColor: VIPPS_ORANGE,
        },
        style,
      ]}
    >
      <Text variant="headline" style={{ color: '#fff' }}>
        Åpne
      </Text>
      <Image source={LOGO} style={{ width: LOGO_WIDTH, height: LOGO_HEIGHT, marginTop: 3 }} contentFit="contain" accessible={false} />
    </PressableScale>
  );
}
