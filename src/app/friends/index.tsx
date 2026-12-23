import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { BackHandler, Platform, SectionList, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { usePlanWith } from '@/components/people/PersonActions';
import { CheckBox, PersonRow } from '@/components/people/PersonRow';
import { namesLine, SelectedSummary } from '@/components/people/SelectedSummary';
import { ShareProfileSheet } from '@/components/people/ShareProfileSheet';
import { BottomBar, Button, Card, EmptyState, ErrorState, EventListSkeleton, Header, Icon, Input, ListRow, PressableScale, Screen, Sheet, Text } from '@/components/ui';
import { useEvents, useFriendRequests, useFriends, useFriendsRealtime } from '@/data/hooks';
import { FRIEND_SORTS, friendLine, friendSections, togetherByFriend } from '@/lib/friendPlans';
import { useBackCloses } from '@/lib/useBackCloses';
import { profilePath } from '@/lib/username';
import { useFriendSort } from '@/state/friendSort';
import { useMe } from '@/state/session';
import { gutter, radius, spacing, useColors } from '@/theme';

/** From this many friends there is something to search in and sort. */
const TOOLS_FROM = 5;

/**
 * Your friends, A–Å unless another order is chosen. A row opens the profile, and its box marks the friend. With one
 * marked, «Planlegg med …» stands at the bottom and the whole row marks, so it is quick to take more along.
 */
export default function Friends() {
  const colors = useColors();
  const me = useMe();
  const friends = useFriends();
  const requests = useFriendRequests();
  const events = useEvents({ includeHeld: true });
  useFriendsRealtime();
  const planWith = usePlanWith();
  const { sort, setSort } = useFriendSort();
  const [query, setQuery] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [marked, setMarked] = useState<string[]>([]);

  const list = useMemo(() => friends.data ?? [], [friends.data]);
  const tools = list.length >= TOOLS_FROM;
  // A handful of friends has no choice of order, so it is by name also when another one is remembered.
  const order = tools ? sort : 'name';
  // What you and each friend share, computed once for everyone on the list.
  const shared = useMemo(() => togetherByFriend(events.data, me?.id, list.map((f) => f.id)), [events.data, me?.id, list]);
  const sections = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@/, '');
    return friendSections(q ? list.filter((f) => f.name.toLowerCase().includes(q) || (f.username ?? '').toLowerCase().includes(q)) : list, order, shared);
  }, [list, query, order, shared]);

  // Someone who is no longer a friend is no longer marked either.
  const chosen = marked.filter((id) => list.some((f) => f.id === id));
  const choosing = chosen.length > 0;
  const mark = (id: string) => setMarked(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const clear = () => setMarked([]);

  // The phone's back button takes the marks away first.
  useBackCloses(choosing, clear);
  useEffect(() => {
    if (Platform.OS !== 'android' || !choosing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setMarked([]);
      return true;
    });
    return () => sub.remove();
  }, [choosing]);

  const pending = requests.data?.length ?? 0;

  return (
    <Screen>
      <Header title="Venner" />
      <SectionList
        sections={sections}
        extraData={marked}
        keyExtractor={(p) => p.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: choosing ? 190 : spacing.huge }}
        ListHeaderComponent={
          <View style={{ gap: spacing.md, marginBottom: spacing.sm }}>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Shortcut icon="user-plus" title="Finn venner" onPress={() => router.push('/friends/find')} />
              <Shortcut icon="inbox" title="Forespørsler" badge={pending} onPress={() => router.push('/friends/requests')} />
            </View>
            {tools || query ? <Input icon="search" placeholder="Søk i vennene dine" value={query} onChangeText={setQuery} clearable /> : null}
            {list.length ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 }}>
                <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
                  Marker for å planlegge
                </Text>
                {tools ? (
                  <PressableScale
                    onPress={() => setSortOpen(true)}
                    accessibilityLabel={`Sortering: ${FRIEND_SORTS.find((s) => s.id === sort)!.label}`}
                    accessibilityHint="Trykk for å endre"
                    style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
                  >
                    <Text variant="footnote">{FRIEND_SORTS.find((s) => s.id === sort)!.label}</Text>
                    <Icon name="chevron-down" size={16} />
                  </PressableScale>
                ) : null}
              </View>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) =>
          section.title ? (
            <Text variant="overline" color="textTertiary" style={{ marginTop: spacing.md, marginBottom: spacing.xs }}>
              {section.title}
            </Text>
          ) : null
        }
        renderItem={({ item }) => {
          const on = chosen.includes(item.id);
          const open = item.username ? () => router.push(profilePath(item.username!) as never) : () => mark(item.id);
          return (
            <PersonRow
              person={item}
              showUsername={false}
              detail={friendLine(shared.get(item.id))}
              detailLines={2}
              onPress={choosing ? () => mark(item.id) : open}
              onLongPress={() => mark(item.id)}
              marks={choosing ? on : undefined}
              trailing={
                <PressableScale
                  onPress={() => mark(item.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`Marker ${item.name}`}
                  // The row itself does it then: one thing to land on, not two.
                  aria-hidden={choosing}
                  tabIndex={choosing ? -1 : 0}
                  style={{ width: 52, height: 52, marginLeft: -spacing.md, alignItems: 'flex-end', justifyContent: 'center' }}
                >
                  <CheckBox checked={on} />
                </PressableScale>
              }
            />
          );
        }}
        ListEmptyComponent={
          friends.isLoading ? (
            <EventListSkeleton count={2} />
          ) : friends.isError ? (
            <ErrorState onRetry={() => friends.refetch()} />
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

      {choosing ? (
        <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOutDown.duration(150)} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <BottomBar>
            <SelectedSummary ids={chosen} hint="Ta gjerne med flere" onClear={clear} />
            <Button title="Planlegg" accessibilityLabel={`Planlegg med ${namesLine(chosen.map((id) => list.find((f) => f.id === id)!.name))}`} onPress={() => planWith(chosen)} />
          </BottomBar>
        </Animated.View>
      ) : null}

      <Sheet visible={sortOpen} onClose={() => setSortOpen(false)} title="Sortering">
        {FRIEND_SORTS.map((s) => (
          <ListRow
            key={s.id}
            title={s.label}
            subtitle={s.note}
            radio
            selected={s.id === sort}
            onPress={() => {
              setSort(s.id);
              setSortOpen(false);
            }}
          />
        ))}
      </Sheet>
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
      style={{ flexGrow: 1, flexBasis: 'auto', minHeight: 48, paddingHorizontal: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}
    >
      {badge ? (
        <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}>
          <Text variant="caption" style={{ color: colors.textOnPrimary }}>
            {badge}
          </Text>
        </View>
      ) : (
        <Icon name={icon} size={18} />
      )}
      <Text variant="callout">{title}</Text>
    </PressableScale>
  );
}
