import { Children, type ReactNode } from 'react';
import { ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';

import { useFrame } from '@/components/shell/frame';
import { SectionHeader, Text } from '@/components/ui';
import { HAS_MOUSE } from '@/lib/pointer';
import { gutter, spacing } from '@/theme';

/** How wide a card on a shelf is on a phone: two and a bit fit, so it shows there is more. */
export const SHELF_CARD = 152;
/** Cards side by side on a computer, where nothing has to be swiped. */
const ACROSS = 5;

/** A heading and a row of cards: swiped on a phone, side by side on a computer. */
export function Shelf({ title, subtitle, action, onAction, children, style }: { title: string; subtitle?: string; action?: string; onAction?: () => void; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const wide = useFrame().kind === 'shell';
  const cards = Children.toArray(children);
  if (!cards.length) return null;
  return (
    <View style={[{ marginTop: spacing.xxxl }, style]}>
      <SectionHeader title={title} action={action} onAction={onAction} style={subtitle ? { marginBottom: 2 } : undefined} />
      {subtitle ? (
        <Text variant="footnote" color="textSecondary" style={{ marginBottom: spacing.md }}>
          {subtitle}
        </Text>
      ) : null}
      {wide ? (
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          {cards.slice(0, ACROSS).map((c, i) => (
            <View key={i} style={{ flex: 1 }}>
              {c}
            </View>
          ))}
          {/* Fewer than a full row keep their size. */}
          {Array.from({ length: Math.max(0, ACROSS - cards.length) }, (_, i) => (
            <View key={`e${i}`} style={{ flex: 1 }} />
          ))}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} style={{ marginHorizontal: -gutter }} contentContainerStyle={{ paddingHorizontal: gutter, gap: spacing.md }}>
          {cards.map((c, i) => (
            <View key={i} style={{ width: SHELF_CARD }}>
              {c}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
