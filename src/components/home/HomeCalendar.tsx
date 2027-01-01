import { router } from 'expo-router';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { usePlanCalendar } from '@/components/calendar/usePlanCalendar';
import { DateRow } from '@/components/home/DateRow';
import { Card, Text } from '@/components/ui';
import type { PlannerEvent } from '@/data/types';
import { spacing } from '@/theme';

/** Low enough for the month and what is next to fit under an invitation. */
const DAY = 50;

/** «Kommende» as the month: the same as Kalender, a little smaller, and with what is next below it. */
export function HomeCalendar({ next }: { next?: PlannerEvent }) {
  const calendar = usePlanCalendar({ dayHeight: DAY, corner: { icon: 'maximize-2', label: 'Åpne hele kalenderen', onPress: () => router.navigate('/(tabs)/calendar') } });
  return (
    <Animated.View entering={FadeIn.duration(200)}>
      {calendar.month}
      {next ? (
        <Card padded={false} style={{ marginTop: spacing.md, paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
          <Text variant="footnote" color="textSecondary">
            Neste avtale
          </Text>
          <DateRow event={next} onPress={() => router.push(`/event/${next.id}`)} />
        </Card>
      ) : null}
      <View>{calendar.sheets}</View>
    </Animated.View>
  );
}
