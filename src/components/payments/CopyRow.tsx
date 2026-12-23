import { View } from 'react-native';

import { Icon, PressableScale, Text } from '@/components/ui';
import { spacing } from '@/theme';

/** Something to put into Vipps: what it is, the value, and a tap to copy it. */
export function CopyRow({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return (
    <PressableScale onPress={onCopy} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={`${label}: ${value}. Kopier`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 40 }}>
      <View style={{ flex: 1 }}>
        <Text variant="footnote" color="textSecondary">
          {label}
        </Text>
        <Text variant="headline">{value}</Text>
      </View>
      <Icon name="copy" size={18} color="primary" />
    </PressableScale>
  );
}
