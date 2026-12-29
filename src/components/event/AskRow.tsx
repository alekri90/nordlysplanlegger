import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Text } from '@/components/ui';
import { spacing, useColors } from '@/theme';

/** Something I have to do something about, as one row above the plan with one button. */
export function AskRow({ title, button, onPress, style }: { title: string; button: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <Card style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderColor: colors.primary, paddingVertical: spacing.md }, style]}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} />
      <Text variant="headline" style={{ flex: 1 }} numberOfLines={2}>
        {title}
      </Text>
      <View>
        <Button title={button} size="sm" variant="primary" fullWidth={false} onPress={onPress} accessibilityLabel={`${button}: ${title}`} />
      </View>
    </Card>
  );
}
