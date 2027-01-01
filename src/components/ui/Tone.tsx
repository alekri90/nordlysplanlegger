import Ionicons from '@expo/vector-icons/Ionicons';
import { Children, type ComponentProps, type ReactNode } from 'react';
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Tone } from '@/lib/activities';
import { fonts, radius, spacing, useColors } from '@/theme';
import { Icon, type IconName } from './Icon';
import { PressableScale } from './Pressable';
import { Text } from './Text';

type Ion = ComponentProps<typeof Ionicons>['name'];
/** The thin icon of a part, or the fuller one of a ready-made plan. */
type Drawn = { icon: IconName; ion?: undefined } | { ion: string; icon?: undefined };

function Glyph({ icon, ion, size, tone }: Drawn & { size: number; tone: Tone }) {
  const colors = useColors();
  return icon ? <Icon name={icon} size={size} color={`onTile${tone}`} /> : <Ionicons name={ion as Ion} size={size + 2} color={colors[`onTile${tone}`]} accessible={false} />;
}

/** A part's picture: its icon on its own colour, the same wherever the part is. */
export function ToneIcon({ tone, size = 44, style, ...drawn }: Drawn & { tone: Tone; size?: number; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <View style={[{ width: size, height: size, borderRadius: size >= 44 ? radius.md : 10, backgroundColor: colors[`tile${tone}`], alignItems: 'center', justifyContent: 'center' }, style]}>
      <Glyph {...drawn} tone={tone} size={Math.round(size * 0.45)} />
    </View>
  );
}

/** «Samkjøring +»: a whole tile in the part's colour, to add it or to go there. */
export function ToneTile({ tone, label, plus, onPress, hint, ...drawn }: Drawn & { tone: Tone; label: string; /** It adds something. */ plus?: boolean; onPress: () => void; hint?: string }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={plus ? `Legg til ${label.toLowerCase()}` : label}
      accessibilityHint={hint}
      style={{ flex: 1, minHeight: 78, borderRadius: radius.lg, backgroundColor: colors[`tile${tone}`], padding: spacing.md, justifyContent: 'space-between', gap: spacing.sm }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Glyph {...drawn} tone={tone} size={20} />
        {plus ? <Icon name="plus" size={17} color={`onTile${tone}`} /> : null}
      </View>
      <Text variant="footnote" style={{ color: colors[`onTile${tone}`], fontFamily: fonts.semibold }} maxFontSizeMultiplier={1.5}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** Three beside each other, two when the letters are large. The last row isn't stretched. */
export function TileGrid({ children, columns = 3 }: { children: ReactNode; columns?: 2 | 3 }) {
  const { fontScale } = useWindowDimensions();
  const across = fontScale > 1.3 ? columns - 1 : columns;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, rowGap: 10 }}>
      {Children.toArray(children).map((child, i) => (
        <View key={i} style={{ width: `${100 / across}%`, paddingHorizontal: 5 }}>
          {child}
        </View>
      ))}
    </View>
  );
}
