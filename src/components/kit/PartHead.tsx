import { type ReactNode } from 'react';
import { View } from 'react-native';

import { PressableScale, Text, ToneIcon, type IconName } from '@/components/ui';
import type { Tone } from '@/lib/activities';
import { spacing } from '@/theme';

/** The colour that goes with a picture where the box isn't one of the parts: a festival, a holiday, a place in Oppdag. */
const TONE_OF: Partial<Record<IconName, Tone>> = {
  music: 'Sky', calendar: 'Sky', map: 'Sky', 'map-pin': 'Sky', 'external-link': 'Sky',
  users: 'Mint', 'check-square': 'Mint',
  'bar-chart-2': 'Lilac', star: 'Lilac',
  tag: 'Rose', heart: 'Rose',
};

type Props = {
  icon: IconName;
  /** Left out: the one that goes with the picture. */
  tone?: Tone;
  title: string;
  /** For the organizer, to the right: «Endre». */
  action?: { label: string; says: string; onPress: () => void };
  /** To the right instead: «2 ledige seter». */
  children?: ReactNode;
};

/** The top of a part's box on the plan: its picture in its own colour, and its name. */
export function PartHead({ icon, tone = TONE_OF[icon] ?? 'Peach', title, action, children }: Props) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <ToneIcon icon={icon} tone={tone} size={36} />
      <Text variant="headline" style={{ flex: 1 }} accessibilityRole="header">
        {title}
      </Text>
      {children}
      {action ? (
        <PressableScale onPress={action.onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={action.says} style={{ minHeight: 36, justifyContent: 'center', paddingLeft: spacing.sm }}>
          <Text variant="callout" color="primaryOnSoft">
            {action.label}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}
