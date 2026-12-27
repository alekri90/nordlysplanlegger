import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Chip, Icon, Text } from '@/components/ui';
import { today } from '@/lib/dates';
import { lastText, type DoneKey } from '@/lib/done';
import { radius, spacing } from '@/theme';
import type { UseDone } from './useDone';

/** On a picture: you have done this. The words are in the card's own label for a screen reader. */
export function DoneBadge({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 9, borderRadius: radius.pill, backgroundColor: '#FFFFFF' }, style]}>
      <Icon name="check" size={13} tint="#16120F" />
      <Text variant="caption" maxFontSizeMultiplier={1.2} style={{ color: '#16120F' }}>
        Gjort
      </Text>
    </View>
  );
}

/** «Har du gjort dette?» with the tick beside it: one tap, and one more takes it back. Not there for a visitor. */
export function DoneRow({ item, name, place, state, style }: { item: DoneKey; name: string; /** Somewhere you have been, not something you have done. */ place?: boolean; state: UseDone; style?: StyleProp<ViewStyle> }) {
  if (!state.canMark) return null;
  const on = state.done.has(item);
  const last = state.done.last(item);
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }, style]}>
      <View style={{ flex: 1 }}>
        <Text variant="callout">{on ? (place ? 'Du har vært her' : 'Du har gjort dette') : place ? 'Har du vært her?' : 'Har du gjort dette?'}</Text>
        <Text variant="footnote" color="textSecondary">
          {on && last ? lastText(last, today()) : 'Bare du ser det'}
        </Text>
      </View>
      <Chip label={place ? 'Vært her' : 'Gjort'} icon="check" selected={on} onPress={() => state.toggle(item)} accessibilityHint={on ? `Tar bort haken på ${name}` : `Huker av ${name}`} />
    </View>
  );
}
