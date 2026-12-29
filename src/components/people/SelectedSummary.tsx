import { useMemo } from 'react';
import { View } from 'react-native';

import { AvatarStack, Icon, PressableScale, Text } from '@/components/ui';
import { useFriends, useGroups, useRecentPeople } from '@/data/hooks';
import type { Person } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { radius, spacing, useColors } from '@/theme';

/** «Maja, Ole og 3 til» */
export function namesLine(names: string[]) {
  const shown = names.slice(0, 2).map(firstName);
  const rest = names.length - shown.length;
  if (!rest) return shown.join(' og ');
  return `${shown.join(', ')} og ${rest} til`;
}

/** Just above the send button: who you're about to invite, so there's no need for a review step. */
export function SelectedSummary({ ids, names = [], people: also, hint, onClear }: { ids: string[]; names?: string[]; /** People who may not be in my own lists. */ people?: Person[]; /** After the name, while there is only one. */ hint?: string; /** Adds an ✕ that lets everyone go. */ onClear?: () => void }) {
  const colors = useColors();
  const friends = useFriends();
  const recent = useRecentPeople();
  const groups = useGroups();
  const known = useMemo(() => {
    const map = new Map<string, Person>();
    for (const p of [...(also ?? []), ...(friends.data ?? []), ...(recent.data ?? []), ...(groups.data ?? []).flatMap((g) => g.members)]) map.set(p.id, p);
    return map;
  }, [also, friends.data, recent.data, groups.data]);

  const people = ids.map((id) => known.get(id)).filter((p): p is Person => !!p);
  const count = ids.length + names.length;
  if (!count) return null;
  // Someone found by search isn't in the list above: they still count.
  const shown = [...people.map((p) => p.name), ...names];
  const who = shown.length === count ? namesLine(shown) : `${count} ${count === 1 ? 'person' : 'personer'}`;
  const line = hint && count === 1 ? `${who} · ${hint}` : who;

  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
    >
      {people.length ? <AvatarStack people={people} size={26} max={5} /> : null}
      <Text variant="footnote" color="textSecondary" numberOfLines={1} style={{ flex: 1 }} accessibilityLabel={`Valgt: ${line}`}>
        {line}
      </Text>
      {onClear ? (
        <PressableScale onPress={onClear} hitSlop={14} accessibilityLabel="Fjern alle markeringene">
          <Icon name="x" size={18} color="textSecondary" />
        </PressableScale>
      ) : null}
    </View>
  );
}
