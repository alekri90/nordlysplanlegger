import { View } from 'react-native';

import { Chip, ListRow, Text } from '@/components/ui';
import { COUNTDOWN_CHOICES, useWidgetCountdown } from '@/state/widgetCountdown';
import { spacing } from '@/theme';

const hoursText = (h: number) => `${h} ${h === 1 ? 'time' : 'timer'}`;

/**
 * Profil → Nedtelling i widgeten (iPhone): how long before a plan starts the widget on the lock screen
 * and home screen counts down («Starter om 5:42:10»). Before that it shows the day and time.
 */
export function WidgetCountdownSetting() {
  const hours = useWidgetCountdown((s) => s.hours);
  const setHours = useWidgetCountdown((s) => s.setHours);
  const status = useWidgetCountdown((s) => s.status);
  return (
    <View style={{ paddingBottom: spacing.md }}>
      <ListRow
        icon="clock"
        title="Nedtelling i widgeten"
        subtitle={hours ? `Teller ned de siste ${hoursText(hours)} før start` : 'Av – viser bare dag og klokkeslett'}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs }} accessibilityRole="radiogroup">
        {COUNTDOWN_CHOICES.map((h) => (
          <Chip key={h} label={h ? `${h} t` : 'Av'} selected={hours === h} onPress={() => setHours(h)} />
        ))}
      </View>
      {/* While the widget is new: whether the phone took what the app wrote. */}
      {status ? (
        <Text variant="caption" color="textSecondary" style={{ marginTop: spacing.sm }}>
          {`Widget: ${status}`}
        </Text>
      ) : null}
    </View>
  );
}
