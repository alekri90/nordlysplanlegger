import { View } from 'react-native';

import { Icon, PressableScale, Text, ToneIcon, type IconName } from '@/components/ui';
import type { Tone } from '@/lib/activities';
import { spacing } from '@/theme';

/** A part that is with: its picture, its name and how it stands. Tapped to change it. */
export function PartRow({ icon, tone, title, line, onPress }: { icon: IconName; tone: Tone; title: string; line: string; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${line}`}
      accessibilityHint="Endre eller ta bort"
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: spacing.sm }}
    >
      <ToneIcon icon={icon} tone={tone} />
      <View style={{ flex: 1 }}>
        <Text variant="callout">{title}</Text>
        <Text variant="footnote" color="textSecondary" numberOfLines={2}>
          {line}
        </Text>
      </View>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </PressableScale>
  );
}
