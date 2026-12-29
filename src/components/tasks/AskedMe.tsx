import { View } from 'react-native';

import { Button, Text } from '@/components/ui';
import type { KitBringItem } from '@/data/types';
import { amountText } from '@/lib/activities';
import { isTask, thingText } from '@/lib/eventTasks';
import { spacing } from '@/theme';

import type { useTasks } from './useTasks';

/** «Kan dere ta med rødkål?» */
export const askedText = (item: KitBringItem, us: boolean) =>
  `Kan ${us ? 'dere' : 'du'} ${isTask(item) ? 'ta' : 'ta med'} ${thingText(item)}${item.amount > 1 && !item.open ? ` (${amountText(item.amount - item.taken, item.unit) || `1 ${item.unit ?? ''}`.trim()})` : ''}?`;

/** «Emma spør: Kan dere ta med rødkål?», answered right here. Also from those who ask with an older app. */
export function AskedMe({ item, tasks }: { item: KitBringItem; tasks: ReturnType<typeof useTasks> }) {
  return (
    <View style={{ gap: spacing.sm, paddingVertical: spacing.sm }}>
      <View style={{ gap: 2 }}>
        <Text variant="callout">
          {item.askMe?.by ?? 'Arrangøren'} spør: {askedText(item, tasks.us)}
        </Text>
        {item.note ? (
          <Text variant="footnote" color="textSecondary">
            {item.note}
          </Text>
        ) : null}
        {item.askMe?.note ? (
          <Text variant="footnote" color="textSecondary">
            «{item.askMe.note}»
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button title="Kan ikke" variant="secondary" size="sm" style={{ flex: 1 }} disabled={tasks.busy} onPress={() => void tasks.answer(item, false)} />
        <Button title={tasks.us ? 'Vi tar det' : 'Jeg tar det'} variant="soft" size="sm" style={{ flex: 1 }} disabled={tasks.busy} onPress={() => void tasks.answer(item, true)} />
      </View>
    </View>
  );
}
