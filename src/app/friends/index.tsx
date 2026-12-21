import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { SectionList, View } from 'react-native';

import { PersonRow } from '@/components/people/PersonRow';
import { ShareProfileSheet } from '@/components/people/ShareProfileSheet';
import { usePlanWith } from '@/components/people/PersonActions';
import { Button, Card, EmptyState, EventListSkeleton, Header, Icon, Input, PressableScale, Screen, Text } from '@/components/ui';
import { useEvents, useFriendRequests, useFriends, useFriendsRealtime } from '@/data/hooks';
import type { Friend } from '@/data/types';
import { friendLine, togetherByFriend } from '@/lib/friendPlans';
import { profilePath } from '@/lib/username';
import { firstName } from '@/lib/eventText';
import { useMe } from '@/state/session';
import { gutter, radius, spacing, useColors } from '@/theme';

/** Your friends. «Planlagt» first (next shared plan), then A–Å. Each row says what you share and has a «Planlegg» button. */
export default function Friends() {
  const colors = useColors();
  const me = useMe();
  const friends = useFriends();
  const requests = useFriendRequests();
  const events = useEvents({ includeHeld: true });
  useFriendsRealtime();
  const planWith = usePlanWith();
  const [query, setQuery] = useState('');
  const [shareOpen, setShareOpen] = useState(false);

  const friendList = useMemo(() => friends.data ?? [], [friends.data]);
  const loadedCount = events.data?.length ?? 0;
  // What you and each friend share, computed once for everyone on the list.
  const togetherMap = useMemo(
    () => togetherByFriend(events.data, me?.id, friendList.map((f) => f.id)),
    [events.data, me?.id, friendList],
  );

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@/, '');
    const list = friendList.filter((f) => !q || f.name.toLowerCase().includes(q) || (f.username ?? '').toLowerCase().includes(q));
    const nextDate = (f: Friend) => togetherMap.get(f.id)?.coming[0]?.selectedDate ?? '9999-12-31';
    const planned = list
      .filter((f) => togetherMap.get(f.id)?.coming[0])
      .sort((a, b) => nextDate(a).localeCompare(nextDate(b)) || a.name.localeCompare(b.name, 'nb'));
    const plannedIds = new Set(planned.map((f) => f.id));
    const byLetter = new Map<string, Friend[]>();
    for (const f of list) {
      if (plannedIds.has(f.id)) continue;
      const letter = f.name.charAt(0).toUpperCase();
      byLetter.set(letter, [...(byLetter.get(letter) ?? []), f]);
    }
    const letters = [...byLetter.entries()].sort(([a], [b]) => a.localeCompare(b, 'nb')).map(([title, data]) => ({ title, data }));
    return planned.length ? [{ title: 'Planlagt', data: planned }, ...letters] : letters;
  }, [friendList, query, togetherMap]);

  const pending = requests.data?.length ?? 0;

  return (
    <Screen>
      <Header title="Venner" />
      <SectionList
        sections={sections}
        keyExtractor={(p) => p.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: spacing.huge }}
        ListHeaderComponent={
          <View style={{ gap: spacing.md, marginBottom: spacing.lg }}>
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <Shortcut icon="user-plus" title="Finn venner" onPress={() => router.push('/friends/find')} />
              <Shortcut icon="inbox" title="Forespørsler" badge={pending} onPress={() => router.push('/friends/requests')} />
            </View>
            {friendList.length >= 5 || query ? <Input icon="search" placeholder="Søk i vennene dine" value={query} onChangeText={setQuery} clearable /> : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Text variant="overline" color="textTertiary" style={{ marginTop: spacing.md, marginBottom: spacing.xs }}>
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => (
          <PersonRow
            person={item}
            showUsername={false}
            detail={friendLine(togetherMap.get(item.id) ?? { coming: [], last: null, count: 0 }, loadedCount)}
            onPress={item.username ? () => router.push(profilePath(item.username!) as never) : undefined}
            trailing={
              <Button
                title="Planlegg"
                variant="outline"
                size="sm"
                accessibilityLabel={`Planlegg noe med ${firstName(item.name)}`}
                onPress={() => planWith(item.id)}
              />
            }
          />
        )}
        ListEmptyComponent={
          friends.isLoading ? (
            <EventListSkeleton count={2} />
          ) : query ? (
            <Card muted padded={false}>
              <EmptyState icon="users" title="Ingen treff" />
            </Card>
          ) : (
            <View style={{ gap: spacing.md }}>
              <Card muted padded={false}>
                <EmptyState icon="users" title="Ingen venner ennå" body="Del profilen din, så finner de deg." />
              </Card>
              <Button title="Del profilen din" icon="share-2" variant="ink" onPress={() => setShareOpen(true)} />
              <Button title="Finn venner" variant="outline" onPress={() => router.push('/friends/find')} />
            </View>
          )
        }
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.border, marginLeft: 60 }} />}
      />
      <ShareProfileSheet visible={shareOpen} onClose={() => setShareOpen(false)} />
    </Screen>
  );
}

function Shortcut({ icon, title, badge, onPress }: { icon: 'user-plus' | 'inbox'; title: string; badge?: number; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={badge ? `${title}, ${badge} nye` : title}
      style={{ flex: 1, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: spacing.sm }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Icon name={icon} size={20} />
        {badge ? (
          <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
            <Text variant="caption" style={{ color: colors.textOnPrimary }}>
              {badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="headline">{title}</Text>
    </PressableScale>
  );
}
