import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, RefreshControl, ScrollView, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { membersText } from '@/lib/planning';
import { AppLogo, BRAND } from '@/components/brand/AppLogo';
import { ClearanceCards } from '@/components/event/ClearanceCards';
import { splitEvents } from '@/components/event/EventSections';
import { GroupBubble } from '@/components/group/GroupBubble';
import { InvitationCard } from '@/components/home/InvitationCard';
import { QuestionsCard } from '@/components/home/QuestionsCard';
import { DateRow } from '@/components/home/DateRow';
import { HomeCalendar } from '@/components/home/HomeCalendar';
import { GatherHero } from '@/components/home/GatherHero';
import { NextEventHero } from '@/components/home/NextEventHero';
import { TemptingGrid } from '@/components/home/TemptingGrid';
import { ViewSwitch } from '@/components/home/ViewSwitch';
import { Columns, pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Button, Card, Divider, ErrorState, EventListSkeleton, Icon, IconButton, ListRow, PressableScale, Screen, SectionHeader, Skeleton, Text } from '@/components/ui';
import { useEvents, useGangPlans, useGroups, useMyQuestions, useNotifications } from '@/data/hooks';
import type { Group } from '@/data/types';
import { thumb } from '@/lib/categories';
import { daysBetween, formatLong, formatShort, today } from '@/lib/dates';
import { firstName } from '@/lib/eventText';
import { HAS_MOUSE } from '@/lib/pointer';
import { usePushPermission } from '@/lib/push';
import { waitingOnHome } from '@/lib/questions';
import { featuredCards, GANG_PHOTO, type TemptingCard } from '@/lib/tempting';
import { useCreateDraft } from '@/state/createDraft';
import { useHomeView } from '@/state/homeView';
import { useMe } from '@/state/session';
import { fonts, gutter, radius, spacing, useColors } from '@/theme';

/** Home is for what needs you and what's next, as a list or as the month; everything there is stands in Kalender. */
const LATER_LIMIT = 4;
/** «Dine gjenger» on a computer; the rest are behind «Se alle». */
const GANGS_LIMIT = 5;
/** «Hva frister?» while the calendar is quiet: nothing ahead, or one thing. */
const TEMPTING_UP_TO = 1;

export default function Home() {
  const colors = useColors();
  const me = useMe();
  const events = useEvents();
  const groups = useGroups();
  const notifications = useNotifications();
  const resetDraft = useCreateDraft((s) => s.reset);
  const prefillFromGroup = useCreateDraft((s) => s.prefillFromGroup);
  const [refreshing, setRefreshing] = useState(false);
  const permission = usePushPermission();
  const [pushHidden, setPushHidden] = useState(false);
  const { width } = useWindowDimensions();
  const frame = useFrame();
  const questions = useMyQuestions();

  const { invitations, upcoming, deciding } = useMemo(() => splitEvents(events.data ?? [], me?.id), [events.data, me?.id]);
  // What waits for my answer stands first: the invitations, then the questions on plans I am in and in my gangs.
  const toAnswer = [
    ...invitations.map((e) => ({ key: e.id, card: (style?: ViewStyle) => <InvitationCard key={e.id} event={e} style={style} /> })),
    ...waitingOnHome(questions.data, invitations.map((e) => e.id)).map((w) => {
      const place = events.data?.find((e) => e.id === w.eventId) ?? groups.data?.find((g) => g.id === w.groupId);
      const key = `svar:${w.eventId ?? w.groupId}`;
      return { key, card: (style?: ViewStyle) => <QuestionsCard key={key} waiting={w} imageUrl={place?.coverImageUrl} style={style} /> };
    }),
  ];
  // An unanswered invitation with a date is shown as an invitation here, not as «Neste».
  const planned = useMemo(() => upcoming.filter((e) => !invitations.includes(e)), [upcoming, invitations]);
  const [next, ...later] = planned;
  const gangs = useGangPlans(groups.data);
  // Only once your plans are in: a plan most of the gang is in counts as the gang's (useGangPlans).
  const nudge = useMemo(() => (events.data ? findNudge(gangs ?? []) : null), [events.data, gangs]);
  // Three pictures to get you going while there's little ahead (dated, invitations, still finding a date).
  const tempting = useMemo(() => ([...invitations, ...planned, ...deciding].length > TEMPTING_UP_TO ? [] : featuredCards()), [invitations, planned, deciding]);
  // Nothing dated: «Hvem vil du samle?» is the call to action, so «Planlegg» steps aside.
  const quiet = !events.isLoading && !!events.data && !next;
  const noGroups = !!groups.data && !groups.data.length;
  // On a phone the calendar is a view of Hjem. With nothing at all yet there is only one thing to do, and nothing to switch.
  const { view, setView } = useHomeView();
  const begun = !!events.data?.length;
  const asCalendar = begun && view === 'calendar';
  const unread = (notifications.data ?? []).filter((n) => !n.readAt).length;
  // More than one: swipe between them, with the next one peeking in.
  const cardWidth = Math.min(width, 560) - gutter * 2 - (toAnswer.length > 1 ? 28 : 0);

  const startCreate = () => {
    resetDraft();
    router.push('/create');
  };

  // A card under «Hva frister?»: its name and picture on step 1 (and its own steps, like Aufguss).
  // Something you did before comes back with the same picture, place and people.
  const tryThis = (card: TemptingCard) => {
    useCreateDraft.getState().startFromIdea(card, me?.id);
    router.push('/create');
  };

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([events.refetch(), groups.refetch(), notifications.refetch(), questions.refetch()]);
    setRefreshing(false);
  };

  const pushOff =
    permission === 'denied' && !pushHidden ? (
      <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="bell-off" size={20} color="primary" />
          <Text variant="callout" style={{ flex: 1 }}>
            Varsler er slått av. Da går du glipp av invitasjoner og endringer.
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Slå på" size="sm" variant="ink" onPress={() => Linking.openSettings()} />
          <Button title="Ikke nå" size="sm" variant="ghost" onPress={() => setPushHidden(true)} />
        </View>
      </Card>
    ) : null;

  const hero = next ? <NextEventHero event={next} onPress={() => router.push(`/event/${next.id}`)} /> : <GatherHero onStart={startCreate} />;

  const nudgeCard = nudge ? (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="refresh-cw" size={18} color="primary" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="callout">
          {nudge.group.name} har ikke møttes på {nudge.weeks} uker
        </Text>
        <Text variant="footnote" color="textSecondary">
          Skal vi finne neste dato?
        </Text>
      </View>
      <Button
        title="Finn dato"
        size="sm"
        variant="ink"
        onPress={() => {
          prefillFromGroup(nudge.group, me?.id);
          router.push('/create/dates');
        }}
      />
    </Card>
  ) : null;

  const more = later.length - LATER_LIMIT;
  const ahead = (
    <View>
      {begun ? <ViewSwitch view={view} onChange={setView} /> : null}
      {asCalendar ? <HomeCalendar next={next} /> : hero}
      {!asCalendar && later.length ? (
        <View style={{ marginTop: spacing.sm }}>
          {later.slice(0, LATER_LIMIT).map((e) => (
            <DateRow key={e.id} event={e} onPress={() => router.push(`/event/${e.id}`)} />
          ))}
        </View>
      ) : null}
      {!asCalendar && more > 0 ? <CalendarRow icon="calendar" title={`${more} til i kalenderen`} /> : null}
      {deciding.length ? <CalendarRow icon="clock" title={`Dato bestemmes (${deciding.length})`} /> : null}
    </View>
  );

  const ideas = tempting.length ? (
    <TemptingGrid
      cards={tempting}
      onPick={tryThis}
      onMore={() => {
        router.navigate('/(tabs)/discover');
      }}
    />
  ) : null;

  const newGang = (
    <PressableScale onPress={() => router.push('/group/new')} scaleTo={0.98} accessibilityRole="button" accessibilityLabel="Opprett en gjeng. For dere som møtes ofte.">
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Image source={{ uri: GANG_PHOTO }} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surfaceMuted }} contentFit="cover" accessibilityIgnoresInvertColors />
        <View style={{ flex: 1 }}>
          <Text variant="headline">Opprett en gjeng</Text>
          <Text variant="footnote" color="textSecondary">
            For dere som møtes ofte.
          </Text>
        </View>
        <Icon name="chevron-right" size={18} color="textTertiary" />
      </Card>
    </PressableScale>
  );

  const loading = (
    <View style={{ marginTop: spacing.xl, gap: spacing.md }}>
      <Skeleton height={240} rounded={radius.xl} />
      <EventListSkeleton count={2} />
    </View>
  );

  // On a computer, beside the menu: the logo, the notifications and «Planlegg» are there already.
  if (frame.kind === 'shell') {
    const aheadLists =
      later.length || deciding.length ? (
        <View style={{ gap: spacing.xxl }}>
          {later.length ? (
            <View>
              <SectionHeader title="Senere i kalenderen" action={later.length > LATER_LIMIT ? 'Se alle' : undefined} onAction={() => router.push('/(tabs)/calendar')} />
              {later.slice(0, LATER_LIMIT).map((e) => (
                <DateRow key={e.id} event={e} onPress={() => router.push(`/event/${e.id}`)} />
              ))}
            </View>
          ) : null}
          {deciding.length ? (
            <View>
              <SectionHeader title="Dato bestemmes" action={deciding.length > LATER_LIMIT ? 'Se alle' : undefined} onAction={() => router.push('/(tabs)/calendar')} />
              {deciding.slice(0, LATER_LIMIT).map((e) => (
                <DateRow key={e.id} event={e} onPress={() => router.push(`/event/${e.id}`)} />
              ))}
            </View>
          ) : null}
        </View>
      ) : null;
    const answers = toAnswer.length ? (
      <View style={{ gap: spacing.md }}>
        <SectionHeader title={toAnswer.length > 1 ? `Venter på svar fra deg (${toAnswer.length})` : 'Venter på svar fra deg'} style={{ marginBottom: 0 }} />
        {toAnswer.map((x) => x.card())}
      </View>
    ) : null;
    const gangList = noGroups ? newGang : <GangList groups={gangs ?? groups.data} loading={groups.isLoading} />;
    return (
      <Screen>
        <ScrollView contentContainerStyle={pageContent(frame)}>
          <View style={{ marginBottom: spacing.xxl }}>
            <Text variant="callout" color="textSecondary">
              {formatLong(today())}
            </Text>
            <Text variant="display" accessibilityRole="header">
              Hei{me ? `, ${firstName(me.name)}` : ''}
            </Text>
            {pushOff}
          </View>
          {events.isError && !events.data ? (
            <ErrorState onRetry={() => events.refetch()} />
          ) : events.isLoading ? (
            loading
          ) : frame.columns ? (
            <Columns
              main={
                <>
                  {hero}
                  {aheadLists}
                  {ideas}
                </>
              }
              side={
                <>
                  {answers}
                  <ClearanceCards />
                  {nudgeCard}
                  {gangList}
                </>
              }
            />
          ) : (
            <View style={{ gap: spacing.xl }}>
              {answers}
              <ClearanceCards />
              {hero}
              {nudgeCard}
              {aheadLists}
              {ideas}
              {gangList}
            </View>
          )}
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: gutter, paddingBottom: spacing.xl }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <Animated.View entering={FadeInDown.duration(380)} style={{ marginTop: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <AppLogo size={40} />
            {/* The logo already says the name to VoiceOver. */}
            <Text variant="title2" style={{ fontFamily: fonts.extrabold, letterSpacing: -0.4 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {BRAND.short}
            </Text>
          </View>
          <IconButton icon="bell" accessibilityLabel={unread ? `Varsler, ${unread} nye` : 'Varsler'} badge={unread || false} onPress={() => router.push('/notifications')} />
          {quiet && !asCalendar ? null : <Button title="Planlegg" icon="plus" size="sm" fullWidth={false} onPress={startCreate} accessibilityHint="Lag et arrangement og finn en dato" />}
        </Animated.View>

        {pushOff}

        {events.isError && !events.data ? (
          <ErrorState onRetry={() => events.refetch()} />
        ) : events.isLoading ? (
          loading
        ) : (
          <>
            {toAnswer.length ? (
              <Animated.View entering={FadeInDown.delay(60).duration(380)} style={{ marginTop: spacing.lg }}>
                {/* Only one shows at a time: say how many there are. */}
                {toAnswer.length > 1 ? <SectionHeader title={`Venter på svar fra deg (${toAnswer.length})`} /> : null}
                {toAnswer.length > 1 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={HAS_MOUSE}
                    decelerationRate="fast"
                    snapToInterval={cardWidth + spacing.md}
                    snapToAlignment="start"
                    style={{ marginHorizontal: -gutter }}
                    contentContainerStyle={{ paddingHorizontal: gutter, gap: spacing.md }}
                    accessibilityLabel={`${toAnswer.length} venter på svar fra deg`}
                  >
                    {toAnswer.map((x) => x.card({ width: cardWidth }))}
                  </ScrollView>
                ) : (
                  toAnswer[0].card()
                )}
              </Animated.View>
            ) : null}

            <ClearanceCards />

            <Animated.View entering={FadeInDown.delay(120).duration(400)} style={{ marginTop: spacing.lg }}>
              {ahead}
            </Animated.View>

            {nudgeCard ? (
              <Animated.View entering={FadeInDown.delay(180).duration(380)} style={{ marginTop: spacing.lg }}>
                {nudgeCard}
              </Animated.View>
            ) : null}

            {ideas ? (
              <Animated.View entering={FadeInDown.delay(200).duration(400)} style={{ marginTop: spacing.xxl }}>
                {ideas}
              </Animated.View>
            ) : null}
          </>
        )}

        {/* At the bottom of the screen when there's room to spare; after the events when there are many. */}
        {noGroups ? (
          <View style={{ marginTop: 'auto', paddingTop: spacing.xl }}>{newGang}</View>
        ) : (
          <View style={{ marginTop: 'auto', paddingTop: spacing.xxl }}>
            <SectionHeader title="Dine gjenger" action={groups.data?.length ? 'Se alle' : undefined} onAction={() => router.push('/groups')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} contentContainerStyle={{ gap: spacing.xs, paddingRight: gutter }} style={{ marginHorizontal: -spacing.sm }}>
              {groups.isLoading
                ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} width={76} height={76} rounded={radius.pill} style={{ marginHorizontal: spacing.sm }} />)
                : (groups.data ?? []).map((g) => <GroupBubble key={g.id} name={g.name} imageUrl={g.coverImageUrl} size={76} onPress={() => router.push(`/group/${g.id}`)} />)}
              <GroupBubble name="Ny gjeng" add size={76} onPress={() => router.push('/group/new')} />
            </ScrollView>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

/** The rest of it, in Kalender: «3 til i kalenderen», «Dato bestemmes (2)». */
function CalendarRow({ icon, title }: { icon: 'calendar' | 'clock'; title: string }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={() => router.navigate('/(tabs)/calendar')}
      accessibilityRole="button"
      accessibilityLabel={`${title}. Åpner kalenderen`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}
    >
      <View style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color="textSecondary" />
      </View>
      <Text variant="callout" style={{ flex: 1 }}>
        {title}
      </Text>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </PressableScale>
  );
}

/** Your gangs as a list, with what's next for each: on a computer there's room for it, and nothing to swipe. */
function GangList({ groups, loading }: { groups: Group[] | undefined; loading: boolean }) {
  const colors = useColors();
  const shown = (groups ?? []).slice(0, GANGS_LIMIT);
  return (
    <View>
      <SectionHeader title="Dine gjenger" action={groups?.length ? 'Se alle' : undefined} onAction={() => router.push('/groups')} />
      {loading ? (
        <EventListSkeleton count={2} />
      ) : (
        <Card style={{ paddingVertical: spacing.xs }}>
          {shown.map((g) => (
            <View key={g.id}>
              <ListRow
                titleLines={1}
                title={g.name}
                subtitle={[membersText(g.members.length), g.nextEvent?.date ? `neste: ${formatShort(g.nextEvent.date).toLowerCase()}` : null].filter(Boolean).join(' · ')}
                leading={<Image source={{ uri: thumb(g.coverImageUrl, 200) }} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted }} contentFit="cover" />}
                chevron
                onPress={() => router.push(`/group/${g.id}`)}
              />
              <Divider />
            </View>
          ))}
          <ListRow icon="plus" title="Ny gjeng" onPress={() => router.push('/group/new')} />
        </Card>
      )}
    </View>
  );
}

/** A group that used to meet but has nothing planned for 6+ weeks. One gentle suggestion at a time. */
function findNudge(groups: Group[]): { group: Group; weeks: number } | null {
  const t = today();
  const candidates = groups
    .filter((g) => !g.nextEvent && g.lastEvent?.date)
    .map((g) => ({ group: g, days: daysBetween(g.lastEvent!.date!, t) }))
    .filter((x) => x.days >= 42)
    .sort((a, b) => b.days - a.days);
  return candidates[0] ? { group: candidates[0].group, weeks: Math.floor(candidates[0].days / 7) } : null;
}
