import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Avatar, Icon, PressableScale, Text } from '@/components/ui';
import { spacing, useColors } from '@/theme';

/**
 * One person in a list of who belongs together. `indent`: comes with the one above, with a line down from them. With `onChange` it is
 * a tick. The same row for whoever answers, whoever pays, and the organizer.
 */
export function PersonRow({ name, note, indent, faded, checked, onChange, onPress, hint, trailing }: { name: string; note?: string | null; indent?: boolean; /** Can't be chosen, or isn't settled. */ faded?: boolean; checked?: boolean; onChange?: () => void; onPress?: () => void; hint?: string; trailing?: ReactNode }) {
  const colors = useColors();
  const label = note ? `${name}, ${note}` : name;
  const inner = (
    <>
      {indent ? <View style={{ width: 2, alignSelf: 'stretch', marginLeft: 19, marginVertical: 2, borderRadius: 1, backgroundColor: colors.border }} /> : null}
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ opacity: faded ? 0.5 : 1 }}>
        <Avatar name={name} size={indent ? 32 : 40} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="callout" color={faded ? 'textSecondary' : 'text'}>
          {name}
        </Text>
        {note ? (
          <Text variant="footnote" color="textSecondary">
            {note}
          </Text>
        ) : null}
      </View>
      {checked === undefined ? null : <Icon name={checked ? 'check-circle' : 'circle'} size={24} color={faded ? 'success' : checked ? 'primary' : 'textTertiary'} />}
    </>
  );
  const box = { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: indent ? 48 : 56 } as const;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      {onChange || onPress ? (
        <PressableScale
          onPress={onChange ?? onPress}
          scaleTo={0.985}
          accessibilityRole={onChange ? 'checkbox' : 'button'}
          accessibilityState={onChange ? { checked: !!checked } : undefined}
          aria-checked={onChange ? !!checked : undefined}
          accessibilityLabel={label}
          accessibilityHint={hint}
          style={[box, { flex: 1 }]}
        >
          {inner}
        </PressableScale>
      ) : (
        <View accessible accessibilityLabel={label} style={[box, { flex: 1 }]}>
          {inner}
        </View>
      )}
      {trailing}
    </View>
  );
}
