import { View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { AvatarStack, Icon, PressableScale, Tag, Text } from '@/components/ui';
import type { Person } from '@/data/types';
import { optionLabel } from '@/lib/planning';
import type { DateScore } from '@/lib/ranking';
import { radius, spacing, useColors } from '@/theme';

type Props = {
  score: DateScore;
  index: number;
  selected: boolean;
  onPress: () => void;
  /** Who can't, shown as small faces and names. */
  unavailable: { name: string; person: Person }[];
  /** Who would rather not («helst ikke»). */
  maybeNames?: string[];
  /** One more line, e.g. whether the sauna master has confirmed this date. */
  footer?: string;
};

/** One candidate date in the results list. Best date is green + labelled + check icon. */
export function DateResultRow({ score, index, selected, onPress, unavailable, maybeNames = [], footer }: Props) {
  const colors = useColors();
  const best = score.isBest;
  const counted = score.responded > 1;
  const ratio = score.responded ? score.available / score.responded : 0;
  const title = optionLabel(score.option);
  const names = unavailable.map((u) => u.name);
  const label = `${title}.${counted ? ` ${score.available} av ${score.responded} kan.` : ''}${best ? ' Beste dato.' : ''}${names.length ? ` Kan ikke: ${names.join(', ')}.` : ''}${
    maybeNames.length ? ` Helst ikke: ${maybeNames.join(', ')}.` : ''
  }${footer ? ` ${footer}.` : ''}`;

  return (
    <Animated.View entering={FadeInDown.delay(index * 50).springify().damping(18)} layout={LinearTransition.springify().damping(20)}>
      <PressableScale
        onPress={onPress}
        scaleTo={0.985}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={label}
        accessibilityHint="Velg denne datoen"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          padding: spacing.md,
          paddingRight: spacing.lg,
          borderRadius: radius.lg,
          backgroundColor: colors.surface,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? (best ? colors.success : colors.ink) : colors.border,
        }}
      >
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: best ? colors.successSoft : colors.surfaceMuted,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={best ? 'check' : score.unavailable === 0 ? 'circle' : 'calendar'} size={18} tint={best ? colors.success : colors.textSecondary} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          {best ? <Tag label="Beste dato" tone="success" /> : null}
          <Text variant="headline">{title}</Text>
          {/* Only the organizer has answered: nothing to count yet. */}
          {counted ? (
            <Text variant="footnote" color="textSecondary">
              {score.available} av {score.responded} kan
              {maybeNames.length ? ` · ${maybeNames.length} helst ikke` : ''}
            </Text>
          ) : null}
          {unavailable.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 }}>
              <AvatarStack people={unavailable.map((u) => u.person)} size={20} max={4} />
              <Text variant="footnote" color="textSecondary" numberOfLines={1} style={{ flex: 1 }}>
                {names.join(', ')} kan ikke
              </Text>
            </View>
          ) : null}
          {footer ? (
            <Text variant="footnote" color="textSecondary" numberOfLines={1}>
              {footer}
            </Text>
          ) : null}
          {counted ? (
            <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.surfaceMuted, marginTop: 4, overflow: 'hidden' }}>
              <View style={{ width: `${Math.round(ratio * 100)}%`, height: 4, borderRadius: 2, backgroundColor: best ? colors.success : colors.borderStrong }} />
            </View>
          ) : null}
        </View>
        {selected ? <Icon name="check-circle" size={20} tint={best ? colors.success : colors.ink} /> : null}
      </PressableScale>
    </Animated.View>
  );
}
