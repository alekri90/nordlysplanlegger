import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Chip, Icon, PressableScale, Text, type IconName } from '@/components/ui';
import { spacing } from '@/theme';

export type AddItem = {
  icon: IconName;
  /** «Utlegg». */
  label: string;
  /** When it is the only one: «Legg til utlegg». */
  alone: string;
  onPress: () => void;
};

/** What the plan can have but doesn't yet, last on the page: one row instead of an empty box for each. */
export function AddRow({ items, style }: { items: (AddItem | null | false | undefined)[]; style?: StyleProp<ViewStyle> }) {
  const shown = items.filter((i): i is AddItem => !!i);
  if (!shown.length) return null;
  if (shown.length === 1) {
    return (
      <PressableScale onPress={shown[0].onPress} accessibilityRole="button" accessibilityLabel={shown[0].alone} style={[{ alignSelf: 'center', minHeight: 44, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, style]}>
        <Icon name="plus" size={16} color="textSecondary" />
        <Text variant="callout" color="textSecondary">
          {shown[0].alone}
        </Text>
      </PressableScale>
    );
  }
  return (
    <View style={[{ gap: spacing.md }, style]}>
      <Text variant="subhead" color="textSecondary" accessibilityRole="header">
        Legg til
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {shown.map((i) => (
          <Chip key={i.label} label={i.label} icon={i.icon} onPress={i.onPress} accessibilityHint={i.alone} />
        ))}
      </View>
    </View>
  );
}
