import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DoneTab } from '@/components/discover/DoneTab';
import { useIdeas } from '@/components/discover/useIdeas';
import { GangTile } from '@/components/group/GangTile';
import { MoneyTab } from '@/components/money/MoneyTab';
import { MeName, MePicture, useMePicture } from '@/components/people/MeTop';
import { ShareProfileSheet } from '@/components/people/ShareProfileSheet';
import { pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Button, Card, ErrorState, PillTabs, Screen, Skeleton, Text } from '@/components/ui';
import { useFriendRequests, useFriends, useFriendsRealtime, useGangPlans, useGroups, useIsAppOwner, useMyMoney } from '@/data/hooks';
import type { Group } from '@/data/types';
import { gangsLabel } from '@/lib/meTab';
import { moneyLine, waitsForMe } from '@/lib/myMoney';
import { GANG_PHOTO } from '@/lib/tempting';
import { useCreateDraft } from '@/state/createDraft';
import { useMe, usePlan } from '@/state/session';
import { gutter, radius, spacing, useColors } from '@/theme';

/** The rest are on the gang page, behind «Se alle». */
const GANGS_LIMIT = 8;

/** Meg — the last time you did something, who you are, and then your gangs, what you have done, or the money. */
export default function Me() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const me = useMe();
  const { isPlus } = usePlan();
  const groups = useGroups();
  const gangs = useGangPlans(groups.data);
  const friends = useFriends();
  const requests = useFriendRequests();
  useFriendsRealtime();
  const owner = useIsAppOwner().data === true;
  const money = useMyMoney();
  const ideas = useIdeas();
  const { done, ready, failed, refetch: refetchDone } = ideas.done;
  const [tab, setTab] = useState<'gangs' | 'done' | 'money'>('gangs');
  /** The gangs come in one by one when Meg opens, not each time you are back on their tab. */
  const [moved, setMoved] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const frame = useFrame();
  const wide = frame.kind === 'shell';
  const picture = useMePicture();
  /** The picture has gone up behind the clock, and the page is what is there now. */
  const [past, setPast] = useState(false);

  const list = gangs ?? groups.data ?? [];

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([groups.refetch(), friends.refetch(), requests.refetch(), money.refetch(), refetchDone()]);
    setRefreshing(false);
  };

  const body = (
    <>
      <MeName me={me} plus={isPlus} friends={friends.data?.length} asking={requests.data?.length ?? 0} />
      <View style={{ marginTop: spacing.lg, marginBottom: spacing.lg, maxWidth: wide ? 460 : undefined }}>
        <PillTabs
          value={tab}
          onChange={(to) => {
            setTab(to);
            setMoved(true);
          }}
          items={[
            { id: 'gangs', label: gangsLabel(groups.data?.length) },
            { id: 'done', label: 'Gjort' },
            { id: 'money', label: 'Økonomi', dot: !!money.data && waitsForMe(money.data), says: money.data ? `Økonomi. ${moneyLine(money.data)}` : undefined },
          ]}
        />
      </View>
      {tab === 'gangs' ? <Gangs groups={groups} list={list} still={moved} /> : tab === 'done' ? <DoneTab ideas={ideas} groups={groups.data} /> : <MoneyTab money={money} />}
    </>
  );

  return (
    <Screen edges={wide ? ['top'] : []}>
      {/* Light clock and battery over the photo. The tab stays when another one is shown, and must not colour theirs. */}
      {focused && !wide && !past ? <StatusBar style="light" /> : null}
      <ScrollView
        contentContainerStyle={wide ? pageContent(frame) : { paddingBottom: spacing.huge }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(e) => setPast(e.nativeEvent.contentOffset.y > picture - insets.top)}
        refreshControl={wide ? undefined : <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="transparent" colors={[colors.primary]} progressViewOffset={insets.top} />}
      >
        <MePicture last={done.plans[0]} ready={ready || failed} refreshing={refreshing} owner={owner} onShare={() => setShareOpen(true)} />
        <View style={wide ? null : { paddingHorizontal: gutter }}>{body}</View>
      </ScrollView>
      {past && !wide && insets.top ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: colors.background }} /> : null}
      <ShareProfileSheet visible={shareOpen} onClose={() => setShareOpen(false)} />
      {ideas.sheets}
    </Screen>
  );
}

/** The gangs with room to be seen, and the way to one more. */
function Gangs({ groups, list, still }: { groups: ReturnType<typeof useGroups>; list: Group[]; still: boolean }) {
  const me = useMe();
  const prefillFromGroup = useCreateDraft((s) => s.prefillFromGroup);
  const frame = useFrame();
  const twoAcross = frame.kind === 'shell' && frame.width >= 700;
  if (groups.isError && !groups.data) return <ErrorState onRetry={() => groups.refetch()} />;
  if (groups.isLoading) {
    return (
      <View style={{ gap: spacing.lg }}>
        {[0, 1].map((i) => (
          <Skeleton key={i} height={188} rounded={radius.lg} />
        ))}
      </View>
    );
  }
  if (!list.length) return <FirstGang />;
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={twoAcross ? { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg } : { gap: spacing.lg }}>
        {list.slice(0, GANGS_LIMIT).map((g, i) => (
          <Animated.View key={g.id} entering={still ? undefined : FadeInDown.delay(Math.min(i, 5) * 50).duration(320)} style={twoAcross ? { flexBasis: '45%', flexGrow: 1, maxWidth: '50%' } : null}>
            <GangTile
              group={g}
              onPress={() => router.push(`/group/${g.id}`)}
              onFindDate={() => {
                prefillFromGroup(g, me?.id);
                router.push('/create/dates');
              }}
            />
          </Animated.View>
        ))}
      </View>
      {list.length > GANGS_LIMIT ? <Button title={`Se alle ${list.length} gjengene`} variant="secondary" onPress={() => router.push('/groups')} /> : null}
      <Button title="Ny gjeng" icon="plus" variant="secondary" onPress={() => router.push('/group/new')} />
    </View>
  );
}

/** No gang yet: what it is for, and the way to make one. */
function FirstGang() {
  const colors = useColors();
  return (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      <Image source={{ uri: GANG_PHOTO }} style={{ height: 150, backgroundColor: colors.surfaceMuted }} contentFit="cover" accessibilityIgnoresInvertColors />
      <View style={{ padding: spacing.lg, gap: spacing.xs }}>
        <Text variant="title3">Hvem møtes du med igjen og igjen?</Text>
        <Text variant="subhead" color="textSecondary">
          Samle dem i en gjeng. Neste gang inviterer du alle med ett trykk.
        </Text>
        <Button title="Opprett en gjeng" icon="plus" onPress={() => router.push('/group/new')} style={{ marginTop: spacing.md }} />
      </View>
    </Card>
  );
}
