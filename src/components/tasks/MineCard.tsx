import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Card, Icon, PressableScale, Text } from '@/components/ui';
import type { EventKit, KitBringItem } from '@/data/types';
import { ourAmount, ourLines } from '@/lib/eventTasks';
import { spacing, useColors } from '@/theme';

type Props = {
  kit: EventKit;
  /** What my household has, or a part of. Nothing is shown when it is empty. */
  items: KitBringItem[];
  /** Several who come together: «Dere har ansvar for». */
  us: boolean;
  closed: boolean;
  /** To the right of each, for those who come: how to take less, or give it back. */
  right?: (item: KitBringItem) => ReactNode;
  /** For the one arranging: everything that can be done with it. */
  onPress?: (item: KitBringItem) => void;
};

/** «Dere har ansvar for»: what my household has said yes to, in a colour of its own above the rest of the list. */
export function MineCard({ kit, items, us, closed, right, onPress }: Props) {
  const colors = useColors();
  if (!items.length) return null;
  return (
    <Card elevated={false} style={{ backgroundColor: colors.tileMint, borderWidth: 0, paddingBottom: spacing.sm }}>
      <Text variant="title3" color="onTileMint" accessibilityRole="header" style={{ marginBottom: spacing.xs }}>
        {`${us ? 'Dere' : 'Du'} ${closed ? 'hadde' : 'har'} ansvar for`}
      </Text>
      {items.map((b, i) => {
        const amount = ourAmount(b);
        const lines = ourLines(kit, b);
        const words = (
          <View style={{ flex: 1, minWidth: 0, gap: 2, paddingVertical: spacing.md, justifyContent: 'center' }}>
            <Text variant="headline">
              {b.label}
              {amount ? <Text variant="callout" color="onTileMint">{` · ${amount}`}</Text> : null}
            </Text>
            {lines.map((l) => (
              <Text key={l} variant="footnote" color="onTileMint">
                {l}
              </Text>
            ))}
          </View>
        );
        const side = right?.(b);
        return (
          <View key={b.id}>
            {i ? <View style={{ height: 1, backgroundColor: colors.onTileMint, opacity: 0.14 }} /> : null}
            {onPress ? (
              <PressableScale
                onPress={() => onPress(b)}
                scaleTo={0.985}
                accessibilityRole="button"
                accessibilityLabel={[b.label, amount, ...lines].filter(Boolean).join(', ')}
                accessibilityHint="Gi til noen, endre eller fjerne"
                style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}
              >
                {words}
                <Icon name="chevron-right" size={18} color="onTileMint" />
              </PressableScale>
            ) : (
              <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                {words}
                {/* Its own box: a button by itself would stand at the top of the row. */}
                {side ? <View style={{ flexShrink: 0, justifyContent: 'center' }}>{side}</View> : null}
              </View>
            )}
          </View>
        );
      })}
    </Card>
  );
}
