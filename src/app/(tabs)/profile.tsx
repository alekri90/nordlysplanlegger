import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useDone } from '@/components/discover/useDone';
import { GangTile } from '@/components/group/GangTile';
import { ShareProfileSheet } from '@/components/people/ShareProfileSheet';
import { pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Avatar, Button, Card, Divider, ErrorState, Icon, IconButton, ListRow, PressableScale, Screen, SectionHeader, Skeleton, Tag, Text, type IconName } from '@/components/ui';
import { useFriendRequests, useFriends, useFriendsRealtime, useGangPlans, useGroups, useIsAppOwner, useMyMoney } from '@/data/hooks';
import { today } from '@/lib/dates';
import { doneLine } from '@/lib/done';
import { moneyLine } from '@/lib/myMoney';
import { GANG_PHOTO } from '@/lib/tempting';
import { profilePath } from '@/lib/username';
import { useCreateDraft } from '@/state/createDraft';
import { useMe, usePlan } from '@/state/session';
import { gutter, radius, shadows, spacing, useColors } from '@/theme';

/** The rest are on the gang page, behind «Se alle». */
const GANGS_LIMIT = 8;

/** Meg — who you are and how many friends and gangs you have, then the gangs with room to be seen. */
export default function Me() {
  const colors = useColors();
  const me = useMe();
  const { isPlus } = usePlan();
  const groups = useGroups();
  const gangs = useGangPlans(groups.data);
  const friends = useFriends();
  const requests = useFriendRequests();
  useFriendsRealtime();
  const prefillFromGroup = useCreateDraft((s) => s.prefillFromGroup);
  const owner = useIsAppOwner().data === true;
  const money = useMyMoney();
  // Not there when it can't be read, rather than a row that leads to an error.
  const showMoney = !!money.data || !money.isError;
  const { done, ready, refetch: refetchDone } = useDone();
  const [shareOpen, setShareOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const frame = useFrame();
  const wide = frame.kind === 'shell';
  const twoAcross = wide && frame.width >= 700;

  const pending = requests.data?.length ?? 0;
  const list = gangs ?? groups.data ?? [];

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([groups.refetch(), friends.refetch(), requests.refetch(), money.refetch(), refetchDone()]);
    setRefreshing(false);
  };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={wide ? pageContent(frame) : { paddingHorizontal: gutter, paddingTop: spacing.md, paddingBottom: spacing.huge }}
        showsVerticalScrollIndicator={false}
        refreshControl={wide ? undefined : <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <PressableScale
            onPress={() => router.push((me?.username ? profilePath(me.username) : '/settings/profile') as never)}
            scaleTo={0.985}
            accessibilityLabel={`${me?.name || 'Deg'}, @${me?.username ?? ''}`}
            accessibilityHint="Se og rediger profilen din"
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.lg }}
          >
            <Avatar name={me?.name ?? ''} uri={me?.avatarUrl} size={80} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="title2" numberOfLines={2} accessibilityRole="header">
                {me?.name || 'Deg'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Text variant="subhead" color="textSecondary" numberOfLines={1} style={{ flexShrink: 1 }}>
                  @{me?.username}
                </Text>
                {isPlus ? <Tag label="Plus" tone="primary" /> : null}
              </View>
            </View>
          </PressableScale>
          <IconButton icon="settings" variant="surface" onPress={() => router.push('/settings')} accessibilityLabel="Innstillinger" style={{ alignSelf: 'flex-start' }} />
        </View>

        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg, maxWidth: wide ? 520 : undefined }}>
          <Stat value={friends.data?.length} one="Venn" many="Venner" fresh={pending} onPress={() => router.push('/friends')} />
          <Stat value={groups.data?.length} one="Gjeng" many="Gjenger" onPress={() => router.push('/groups')} />
          <Stat icon="grid" one="Del profil" many="Del profil" label="Del profilen din med lenke eller QR-kode" onPress={() => setShareOpen(true)} />
        </View>

        {pending ? (
          <Card style={{ marginTop: spacing.md, paddingVertical: spacing.xs }}>
            <ListRow icon="user-plus" title={pending === 1 ? '1 ny venneforespørsel' : `${pending} nye venneforespørsler`} chevron onPress={() => router.push('/friends/requests')} />
          </Card>
        ) : null}

        <Card style={{ marginTop: spacing.md, paddingVertical: spacing.xs }}>
          {showMoney ? <ListRow icon="credit-card" title="Økonomi" subtitle={money.data ? moneyLine(money.data) : 'Hvem som skylder hva, og hva planene koster'} chevron onPress={() => router.push('/okonomi')} /> : null}
          {showMoney ? <Divider /> : null}
          <ListRow icon="check-circle" title="Gjort" subtitle={ready ? doneLine(done, today()) : 'Det du har gjort, og noe nytt å prøve'} chevron onPress={() => router.push('/gjort')} />
          {owner ? <Divider /> : null}
          {owner ? <ListRow icon="bar-chart-2" title="Statistikk" subtitle="Bare du ser denne" chevron onPress={() => router.push('/statistikk')} /> : null}
        </Card>

        <SectionHeader title="Mine gjenger" action={list.length ? 'Ny gjeng' : undefined} onAction={() => router.push('/group/new')} style={{ marginTop: spacing.xxl }} />
        {groups.isError && !groups.data ? (
          <ErrorState onRetry={() => groups.refetch()} />
        ) : groups.isLoading ? (
          <View style={{ gap: spacing.lg }}>
            {[0, 1].map((i) => (
              <Skeleton key={i} height={188} rounded={radius.lg} />
            ))}
          </View>
        ) : list.length ? (
          <View style={twoAcross ? { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg } : { gap: spacing.lg }}>
            {list.slice(0, GANGS_LIMIT).map((g, i) => (
              <Animated.View key={g.id} entering={FadeInDown.delay(Math.min(i, 5) * 50).duration(320)} style={twoAcross ? { flexBasis: '45%', flexGrow: 1, maxWidth: '50%' } : null}>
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
        ) : (
          <FirstGang />
        )}
        {list.length > GANGS_LIMIT ? <Button title={`Se alle ${list.length} gjengene`} variant="secondary" onPress={() => router.push('/groups')} style={{ marginTop: spacing.lg }} /> : null}
      </ScrollView>
      <ShareProfileSheet visible={shareOpen} onClose={() => setShareOpen(false)} />
    </Screen>
  );
}

/** A number with its word under it (or an icon), as a button. */
function Stat({ value, icon, one, many, label, fresh, onPress }: { value?: number; icon?: IconName; one: string; many: string; label?: string; /** New since last time, e.g. friend requests. */ fresh?: number; onPress: () => void }) {
  const colors = useColors();
  const word = value === 1 ? one : many;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label ?? [value === undefined ? word : `${value} ${word.toLowerCase()}`, fresh ? `${fresh} nye forespørsler` : null].filter(Boolean).join(', ')}
      style={[{ flex: 1, minHeight: 64, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 1, paddingVertical: spacing.sm }, shadows.sm]}
    >
      <View style={{ height: 26, justifyContent: 'center' }}>{icon ? <Icon name={icon} size={20} color="text" /> : <Text variant="title3">{value ?? '–'}</Text>}</View>
      <Text variant="caption" color="textSecondary" maxFontSizeMultiplier={1.4} numberOfLines={1}>
        {word}
      </Text>
      {fresh ? <View style={{ position: 'absolute', top: 10, right: 12, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary }} /> : null}
    </PressableScale>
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
