import { View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { haptics } from '@/lib/haptics';
import { weekSpan } from '@/lib/stats';
import { weekGroups, weekLabel } from '@/lib/trip';
import { radius, spacing, useColors } from '@/theme';

/**
 * Weeks under the holidays they belong to. `choose`: the organizer picks which ones to ask about (the marked are in).
 * `cannot`: a guest taps away those that don't suit (the marked are out).
 */
export function WeekGrid({ weeks, marked, mode, onToggle }: { weeks: string[]; marked: string[]; mode: 'choose' | 'cannot'; onToggle: (week: string) => void }) {
  const colors = useColors();
  return (
    <View style={{ gap: spacing.lg }}>
      {weekGroups(weeks).map((g) => (
        <View key={g.label + g.weeks[0]} style={{ gap: spacing.sm }}>
          <Text variant="footnote" color="textSecondary">
            {g.label}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {g.weeks.map((w) => {
              const on = marked.includes(w) === (mode === 'choose');
              return (
                <PressableScale
                  key={w}
                  onPress={() => {
                    haptics.light();
                    onToggle(w);
                  }}
                  scaleTo={0.95}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${weekLabel(w)}, ${weekSpan(w)}, ${mode === 'cannot' ? (on ? 'passer' : 'kan ikke') : on ? 'er med' : 'er ikke med'}`}
                  style={{
                    // Three in a row on the narrowest phones too.
                    flexBasis: '30%',
                    flexGrow: 1,
                    maxWidth: '33%',
                    minHeight: 56,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingVertical: spacing.sm,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: on ? colors.successSoft : colors.border,
                    backgroundColor: on ? colors.successSoft : mode === 'cannot' ? colors.surfaceMuted : colors.surface,
                  }}
                >
                  <Text variant="callout" color={on ? 'success' : 'textTertiary'} style={mode === 'cannot' && !on ? { textDecorationLine: 'line-through' } : null}>
                    {weekLabel(w)}
                  </Text>
                  <Text variant="caption" color={on ? 'textSecondary' : 'textTertiary'} style={mode === 'cannot' && !on ? { textDecorationLine: 'line-through' } : null}>
                    {weekSpan(w)}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}
