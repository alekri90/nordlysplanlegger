import { View } from 'react-native';

import { Card, Divider, Icon, Text, Toggle, type IconName } from '@/components/ui';
import type { BlockId, KitActivityType } from '@/lib/activities';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

const ICONS: Record<BlockId, IconName> = {
  program: 'clock',
  polls: 'bar-chart-2',
  bring: 'check-square',
  diet: 'alert-circle',
  gifts: 'gift',
  sleep: 'moon',
  games: 'award',
  split: 'dollar-sign',
  rides: 'truck',
};

type Props = {
  type: KitActivityType;
  value: BlockId[];
  onChange: (blocks: BlockId[]) => void;
  /** Parts that can't be changed here (the menu questions, once asked). */
  hide?: BlockId[];
};

/** «Hva skal være med?»: the holiday's parts with a switch each. Off means the guests don't see it. */
export function BlockToggles({ type, value, onChange, hide = [] }: Props) {
  const colors = useColors();
  const blocks = (type.kit.blocks ?? []).filter((b) => !hide.includes(b.id));
  return (
    <Card style={{ paddingVertical: spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="mail" size={17} color="textSecondary" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="callout">Invitasjon og svar</Text>
          <Text variant="footnote" color="textSecondary">
            Alltid med
          </Text>
        </View>
        <Icon name="lock" size={16} color="textTertiary" />
      </View>
      {blocks.map((b) => {
        const on = value.includes(b.id);
        return (
          <View key={b.id}>
            <Divider />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60, paddingVertical: spacing.xs }}>
              <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: on ? colors.primarySoft : colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={ICONS[b.id]} size={17} tint={on ? colors.primaryOnSoft : colors.textSecondary} />
              </View>
              <View style={{ flex: 1, opacity: on ? 1 : 0.7 }}>
                <Text variant="callout">{b.label}</Text>
                <Text variant="footnote" color="textSecondary">
                  {b.hint}
                </Text>
              </View>
              <Toggle
                value={on}
                accessibilityLabel={b.label}
                onValueChange={(v) => {
                  haptics.light();
                  onChange(v ? [...value.filter((x) => x !== b.id), b.id] : value.filter((x) => x !== b.id));
                }}
              />
            </View>
          </View>
        );
      })}
    </Card>
  );
}
