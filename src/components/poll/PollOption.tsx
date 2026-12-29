import { View } from 'react-native';

import { Icon, PressableScale, Tag, Text } from '@/components/ui';
import type { PollOption } from '@/data/types';
import { radius, spacing, useColors } from '@/theme';

type Props = {
  option: PollOption;
  /** The most votes an option has: how far the bar behind it goes. */
  most: number;
  multiple: boolean;
  /** Ticked: my vote, or what I am about to vote. */
  checked: boolean;
  /** Open, and I may vote. */
  votable: boolean;
  winner?: boolean;
  lead?: boolean;
  onPress: () => void;
  /** The organizer takes options away: no voting meanwhile. */
  editing?: boolean;
  onRemove?: () => void;
  removing?: boolean;
  /** One question on the whole screen: easier to hit. */
  large?: boolean;
};

/** One thing to vote for, with who has: on a poll's card, and on a question card. */
export function PollOptionRow({ option: o, most, multiple, checked, votable, winner, lead, onPress, editing, onRemove, removing, large }: Props) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={!votable || editing}
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityState={{ checked, disabled: !votable }}
      accessibilityLabel={`${o.label}, ${o.votes} ${o.votes === 1 ? 'stemme' : 'stemmer'}${winner ? ', vinner' : ''}`}
      style={{ borderRadius: radius.md, borderWidth: 1, borderColor: checked ? colors.primary : winner ? colors.success : colors.border, backgroundColor: large ? colors.surface : undefined, overflow: 'hidden' }}
    >
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.round((o.votes / most) * 100)}%`, backgroundColor: winner ? colors.successSoft : checked ? colors.primarySoft : colors.surfaceMuted }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: large ? spacing.md : spacing.sm, minHeight: large ? 60 : undefined, paddingHorizontal: large ? spacing.lg : spacing.md, paddingVertical: spacing.sm + 2 }}>
        {editing ? null : votable ? (
          <View
            style={{
              width: large ? 24 : 20,
              height: large ? 24 : 20,
              borderRadius: multiple ? 6 : 12,
              borderWidth: checked ? 0 : 1.5,
              borderColor: colors.borderStrong,
              backgroundColor: checked ? colors.primary : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {checked ? <Icon name="check" size={large ? 15 : 13} tint={colors.textOnPrimary} /> : null}
          </View>
        ) : winner ? (
          <Icon name="award" size={18} color="success" />
        ) : null}
        <View style={{ flex: 1 }}>
          <Text variant={large ? 'headline' : 'callout'} numberOfLines={2}>
            {o.label}
          </Text>
          {o.voters.length || o.addedByName ? (
            <Text variant="caption" color="textSecondary" numberOfLines={1}>
              {o.voters.length ? o.voters.join(', ') : `Foreslått av ${o.addedByName}`}
            </Text>
          ) : null}
        </View>
        {lead && !editing ? <Tag label="Leder" tone="primary" /> : null}
        <Text variant="headline" color={o.votes ? 'text' : 'textTertiary'} style={{ minWidth: 20, textAlign: 'right' }}>
          {o.votes}
        </Text>
        {editing ? (
          <PressableScale
            onPress={onRemove}
            disabled={removing}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Fjern ${o.label}`}
            style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="minus" size={16} tint="#fff" />
          </PressableScale>
        ) : null}
      </View>
    </PressableScale>
  );
}
