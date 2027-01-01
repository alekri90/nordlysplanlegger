import { View } from 'react-native';

import { Icon, PressableScale, Text, type IconName } from '@/components/ui';
import type { HomeView } from '@/state/homeView';
import { radius, shadows, spacing, useColors, useTheme } from '@/theme';

const VIEWS: { id: HomeView; label: string; icon: IconName }[] = [
  { id: 'list', label: 'Liste', icon: 'list' },
  { id: 'calendar', label: 'Kalender', icon: 'calendar' },
];

/** «Kommende», as a list or as the month. The choice is remembered on the phone (state/homeView.ts). */
export function ViewSwitch({ view, onChange }: { view: HomeView; onChange: (view: HomeView) => void }) {
  const colors = useColors();
  const dark = useTheme().scheme === 'dark';
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.md, rowGap: spacing.xs, marginBottom: spacing.md }}>
      <Text variant="title3" accessibilityRole="header">
        Kommende
      </Text>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 2, padding: 3, borderRadius: radius.pill, backgroundColor: dark ? colors.surface : colors.border }}>
        {VIEWS.map((v) => {
          const on = v.id === view;
          return (
            <PressableScale
              key={v.id}
              onPress={() => onChange(v.id)}
              scaleTo={0.97}
              hitSlop={{ top: 6, bottom: 6 }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Vis som ${v.label.toLowerCase()}`}
              style={[
                { minHeight: 36, paddingHorizontal: spacing.md, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6 },
                on ? [{ backgroundColor: dark ? colors.borderStrong : colors.surface }, shadows.sm] : null,
              ]}
            >
              <Icon name={v.icon} size={15} color={on ? 'primary' : 'textSecondary'} />
              <Text variant="footnote" color={on ? 'text' : 'textSecondary'} maxFontSizeMultiplier={1.25}>
                {v.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}
