import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { usePlanCalendar } from '@/components/calendar/usePlanCalendar';
import { EventCard } from '@/components/event/EventCard';
import { DecidingSection, PastSection } from '@/components/event/EventSections';
import { Columns, pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Card, EmptyState, ErrorState, EventListSkeleton, Icon, PageTitle, PressableScale, Screen, SectionHeader, Text } from '@/components/ui';
import { useEvents } from '@/data/hooks';
import { formatLong } from '@/lib/dates';
import { useMe } from '@/state/session';
import { gutter, spacing, useColors } from '@/theme';

/** What shows of the lists below the month: enough to see there is more. */
const PEEK = 56;

/**
 * Kalender — the month fills the screen, with the pictures of your plans on their days. Below it: what's
 * coming, what's still finding a date, and what you've done (with «Gjør igjen»). Tap a day to see it, or
 * plan something then. On a phone it is opened from the calendar on Hjem; on a computer it is in the menu.
 */
export default function CalendarTab() {
  const colors = useColors();
  const me = useMe();
  const events = useEvents();
  const [refreshing, setRefreshing] = useState(false);
  const frame = useFrame();
  const window = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const [height, setHeight] = useState(window.height - 140);
  const [monthEnd, setMonthEnd] = useState(0);
  const [down, setDown] = useState(false);

  const shell = frame.kind === 'shell';
  const beside = shell && frame.columns;
  const calendar = usePlanCalendar({
    beside,
    titleLevel: shell ? 2 : 1,
    // On a phone this is the calendar on Hjem made larger.
    corner: shell ? undefined : { icon: 'minimize-2', label: 'Tilbake til Hjem', onPress: () => router.navigate('/(tabs)') },
  });
  const { day, setDay, dayPlans } = calendar;
  const { upcoming, deciding, past } = calendar.split;

  const refresh = async () => {
    setRefreshing(true);
    await events.refetch();
    setRefreshing(false);
  };

  const coming = upcoming.length ? (
    <View style={{ gap: spacing.md }}>
      {upcoming.map((e, i) => (
        <Animated.View key={e.id} entering={FadeInDown.delay(Math.min(i, 6) * 40).duration(300)}>
          <EventCard event={e} meId={me?.id} onPress={() => router.push(`/event/${e.id}`)} />
        </Animated.View>
      ))}
    </View>
  ) : (
    <Card muted padded={false}>
      <EmptyState
        icon="calendar"
        title="Ingen datoer satt ennå"
        body="Når en dato er låst, kommer arrangementet her og i kalenderen."
        action="Finn på noe"
        onAction={() => router.push('/(tabs)/discover')}
      />
    </Card>
  );
  const comingTitle = upcoming.length ? `Kommende (${upcoming.length})` : 'Kommende';
  const lists = (heading: React.ReactNode) =>
    events.isError && !events.data ? (
      <ErrorState onRetry={() => events.refetch()} />
    ) : events.isLoading ? (
      <View style={{ marginTop: spacing.md }}>
        <EventListSkeleton count={2} />
      </View>
    ) : (
      <>
        {heading}
        {coming}
        <DecidingSection events={deciding} meId={me?.id} />
        <PastSection events={past} meId={me?.id} initiallyOpen />
      </>
    );

  if (shell) {
    const month = <Card style={{ padding: spacing.xl, minHeight: Math.max(560, Math.min(frame.height - 150, 860)) }}>{calendar.month}</Card>;
    return (
      <Screen>
        <ScrollView contentContainerStyle={pageContent(frame)}>
          <PageTitle title="Kalender" style={{ marginTop: 0 }} />
          {beside ? (
            <Columns
              gap={0}
              sideWidth={420}
              main={month}
              side={
                day ? (
                  <Animated.View key={day} entering={FadeIn.duration(200)}>
                    <SectionHeader title={formatLong(day)} action="Lukk" onAction={() => setDay(null)} />
                    {dayPlans(day)}
                  </Animated.View>
                ) : (
                  <View>{lists(<SectionHeader title={comingTitle} />)}</View>
                )
              }
            />
          ) : (
            <View style={{ gap: spacing.xxl }}>
              {month}
              <View>{lists(<SectionHeader title={comingTitle} />)}</View>
            </View>
          )}
        </ScrollView>
        {calendar.sheets}
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView
        ref={scroll}
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        onScroll={(e) => setDown(e.nativeEvent.contentOffset.y > 120)}
        scrollEventThrottle={64}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: spacing.huge }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View onLayout={(e) => setMonthEnd(e.nativeEvent.layout.height)} style={{ minHeight: height - PEEK, paddingTop: spacing.sm, paddingBottom: spacing.sm }}>
          {calendar.month}
        </View>
        {lists(
          // Peeks in under the month: tap or scroll to get there, and tap again to go back up.
          <PressableScale
            onPress={() => scroll.current?.scrollTo({ y: down ? 0 : monthEnd, animated: true })}
            scaleTo={0.99}
            accessibilityRole="button"
            accessibilityLabel={`${comingTitle}${deciding.length ? `, ${deciding.length} finner dato` : ''}`}
            accessibilityHint={down ? 'Tilbake til måneden' : 'Går til listen under måneden'}
            style={{ height: PEEK, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
          >
            <Text variant="title3" style={{ flex: 1 }}>
              {comingTitle}
            </Text>
            {deciding.length && !down ? (
              <Text variant="footnote" color="textSecondary">
                {deciding.length} finner dato
              </Text>
            ) : null}
            <Icon name={down ? 'chevron-up' : 'chevron-down'} size={20} color="textSecondary" />
          </PressableScale>,
        )}
      </ScrollView>
      {calendar.sheets}
    </Screen>
  );
}
