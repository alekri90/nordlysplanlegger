import { View } from 'react-native';

import { radius, shadows, useColors, useTheme } from '@/theme';
import { PressableScale } from './Pressable';
import { Text } from './Text';

export interface PillTab<T extends string> {
  id: T;
  label: string;
  /** Something in there is waiting for you. */
  dot?: boolean;
  /** For a screen reader, when there is more to say than the label. */
  says?: string;
}

/** «4 gjenger · Gjort · Økonomi»: what the rest of the page shows, with the chosen one raised in its track. */
export function PillTabs<T extends string>({ items, value, onChange }: { items: PillTab<T>[]; value: T; onChange: (id: T) => void }) {
  const colors = useColors();
  const dark = useTheme().scheme === 'dark';
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 4, padding: 4, borderRadius: radius.pill, backgroundColor: dark ? colors.surface : colors.border }}>
      {items.map((i) => {
        const on = i.id === value;
        return (
          <PressableScale
            key={i.id}
            onPress={() => onChange(i.id)}
            scaleTo={0.97}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={i.says ?? i.label}
            // The long ones get more of the room: on a narrow phone with large text they need it.
            style={[{ flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minHeight: 44, paddingHorizontal: 6, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, on ? [{ backgroundColor: dark ? colors.borderStrong : colors.surface }, shadows.sm] : null]}
          >
            <Text variant="callout" color={on ? 'text' : 'textSecondary'} numberOfLines={1} maxFontSizeMultiplier={1.25} style={{ flexShrink: 1 }}>
              {i.label}
            </Text>
            {i.dot ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} /> : null}
          </PressableScale>
        );
      })}
    </View>
  );
}
