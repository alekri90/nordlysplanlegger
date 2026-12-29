import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Avatar, Card, Divider, Icon, PressableScale, Text } from '@/components/ui';
import type { EventKit, KitBringItem, Person } from '@/data/types';
import { amountText } from '@/lib/activities';
import { householdName, whoText } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

/** Pictures by member id; none on the web link. */
export type Faces = Map<string, Pick<Person, 'name' | 'avatarUrl'>>;

export function Section({ title, note, right, children }: { title: string; note?: string | null; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline" accessibilityRole="header">
            {title}
          </Text>
          {note ? (
            <Text variant="footnote" color="textSecondary">
              {note}
            </Text>
          ) : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** Rows in one card, with a line between them. */
export function Rows({ children }: { children: ReactNode[] }) {
  return (
    <Card style={{ paddingVertical: spacing.xs }}>
      {children.map((row, i) => (
        <View key={i}>
          {i ? <Divider /> : null}
          {row}
        </View>
      ))}
    </Card>
  );
}

type RowProps = { item: KitBringItem; /** Under the name, instead of what it is made of. */ status?: string | null; leading?: ReactNode; right?: ReactNode; onPress?: () => void; hint?: string };

/** One thing: what it is, what it is made of or belongs to, and what can be done about it. */
export function ItemRow({ item, status, leading, right, onPress, hint }: RowProps) {
  const amount = amountText(item.amount, item.unit);
  const part = item.amount > 1 && !item.open && item.taken > 0 && item.taken < item.amount ? `${item.taken} av ${amount} er tatt` : null;
  const under = [part, status ?? item.note ?? (item.dish ? `Til ${item.dish.toLowerCase()}` : null)].filter(Boolean).join(' · ');
  const words = (
    <View style={{ flex: 1, minWidth: 0, gap: 1, paddingVertical: spacing.sm, justifyContent: 'center' }}>
      <Text variant="callout">
        {item.label}
        {amount && !part && !item.open ? <Text variant="callout" color="textSecondary">{` · ${amount}`}</Text> : null}
      </Text>
      {under ? (
        <Text variant="footnote" color="textSecondary">
          {under}
        </Text>
      ) : null}
    </View>
  );
  return (
    <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      {leading}
      {onPress ? (
        <PressableScale onPress={onPress} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={[item.label, amount, under].filter(Boolean).join(', ')} accessibilityHint={hint} style={{ flex: 1, minHeight: 56, justifyContent: 'center' }}>
          {words}
        </PressableScale>
      ) : (
        words
      )}
      {/* Its own box: a button by itself would stand at the top of the row. */}
      {right ? <View style={{ flexShrink: 1, justifyContent: 'center' }}>{right}</View> : null}
    </View>
  );
}

/** Who has it, to the right: «Emma og Erik», with the picture of one of them. */
export function Who({ kit, item, faces }: { kit: EventKit; item: KitBringItem; faces?: Faces }) {
  const first = item.who[0];
  if (!first) return null;
  const home = kit.party?.households.find((h) => h.id === first.household);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1, maxWidth: 170 }}>
      <Text variant="footnote" color="textSecondary" align="right" style={{ flexShrink: 1 }} numberOfLines={2}>
        {whoText(kit, item)}
      </Text>
      <Avatar name={home && home.members.length > 1 ? householdName(home) : (faces?.get(first.memberId)?.name ?? first.name)} uri={faces?.get(first.memberId)?.avatarUrl} size={28} />
    </View>
  );
}

/** «3 er tatt», folded: what is settled takes no room until somebody wants to see it. */
export function Fold({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <Card style={{ paddingVertical: spacing.xs }}>
      <PressableScale
        onPress={() => {
          haptics.light();
          onToggle();
        }}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}
      >
        <Text variant="callout" style={{ flex: 1 }}>
          {title}
        </Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color="textSecondary" />
      </PressableScale>
      {open ? children : null}
    </Card>
  );
}

/** «7 av 10»: one piece for each thing, or one bar when they are many. `waiting`: asked, and not answered. */
export function TakenBar({ done, waiting = 0, total }: { done: number; waiting?: number; total: number }) {
  const colors = useColors();
  const label = [`${done} av ${total} er tatt`, waiting ? `${waiting} venter på svar` : null].filter(Boolean).join(', ');
  if (total > 14) {
    return (
      <View accessible accessibilityLabel={label} style={{ height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden', flexDirection: 'row' }}>
        <View style={{ height: 8, width: `${Math.round((done / total) * 100)}%`, backgroundColor: colors.success }} />
        <View style={{ height: 8, width: `${Math.round((waiting / total) * 100)}%`, backgroundColor: colors.warning }} />
      </View>
    );
  }
  return (
    <View accessible accessibilityLabel={label} style={{ flexDirection: 'row', gap: 4 }}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: i < done ? colors.success : i < done + waiting ? colors.warning : colors.border }} />
      ))}
    </View>
  );
}

export function Stepper({ icon, label, disabled, onPress }: { icon: 'plus' | 'minus'; label: string; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
    >
      <Icon name={icon} size={16} />
    </PressableScale>
  );
}
