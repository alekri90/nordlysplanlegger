import { Image } from 'expo-image';
import { View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import type { PlannerEvent } from '@/data/types';
import { thumb } from '@/lib/categories';
import { formatShort, formatTime } from '@/lib/dates';
import { comingTotal } from '@/lib/headcount';
import { radius, spacing, useColors } from '@/theme';

/** Like «Deretter» on the widget: the picture, the name and «Ons 16. des · 19:30 · 2 kommer». */
export function DateRow({ event: e, onPress, detail: override }: { event: PlannerEvent; onPress: () => void; /** Instead of «Ons 16. des · 19:30 · 2 kommer». */ detail?: string }) {
  const colors = useColors();
  const coming = comingTotal(e);
  const detail =
    override ??
    (e.selectedDate ? [formatShort(e.selectedDate), e.startTime ? formatTime(e.startTime) : null, `${coming} kommer`].filter(Boolean).join(' · ') : 'Dere finner dag sammen');
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${e.title}. ${detail}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}>
      <Image
        source={e.coverImageUrl ? { uri: thumb(e.coverImageUrl, 200) } : undefined}
        style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }}
        contentFit="cover"
        transition={200}
        accessibilityIgnoresInvertColors
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="headline" numberOfLines={1}>
          {e.title}
        </Text>
        <Text variant="footnote" color="textSecondary" numberOfLines={1} style={{ marginTop: 2 }}>
          {detail}
        </Text>
      </View>
    </PressableScale>
  );
}
