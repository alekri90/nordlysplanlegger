import { View } from 'react-native';

import { radius, spacing, useColors } from '@/theme';
import { Radio } from './ListRow';
import { PressableScale } from './Pressable';
import { Text } from './Text';

/** One of a few answers, a row each: what it means below, and the one chosen marked. */
export function Choice({ title, note, selected, disabled, onPress }: { title: string; note?: string | null; selected: boolean; disabled?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.985}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      aria-checked={selected}
      accessibilityLabel={note ? `${title}, ${note}` : title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: selected ? 2 : 1, margin: selected ? 0 : 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: colors.surface, opacity: disabled ? 0.5 : 1 }}
    >
      <View style={{ flex: 1 }}>
        <Text variant="callout">{title}</Text>
        {note ? (
          <Text variant="footnote" color="textSecondary">
            {note}
          </Text>
        ) : null}
      </View>
      <Radio selected={selected} />
    </PressableScale>
  );
}
