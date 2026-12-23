import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { DayPlans } from '@/components/calendar/DayPlans';
import { CalendarLegend } from '@/components/calendar/MonthCalendar';
import { PlanMonth } from '@/components/calendar/PlanMonth';
import { SeriesDateSheet } from '@/components/calendar/SeriesDates';
import { useSeriesDates } from '@/components/calendar/usePlannedDays';
import { EventCard } from '@/components/event/EventCard';
import { DecidingSection, PastSection, splitEvents } from '@/components/event/EventSections';
import { Columns, pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Card, Chip, EmptyState, ErrorState, EventListSkeleton, Icon, PageTitle, PressableScale, Screen, SectionHeader, Sheet, Text } from '@/components/ui';
import { useEvents } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { useBusyItems } from '@/lib/calendarBusy';
import { busyOnDay, entryRef, planFromCalendar, type BusyItem } from '@/lib/calendarConflicts';
import { formatLong, monthDates, monthKey, today } from '@/lib/dates';
import { eventDays } from '@/lib/planning';
import type { SeriesDate } from '@/lib/seriesDates';
import { useCalendarSyncState } from '@/state/calendarSync';
import { useCreateDraft } from '@/state/createDraft';
import { useMe } from '@/state/session';
import { gutter, spacing, useColors } from '@/theme';

/** What shows of the lists below the month: enough to see there is more. */
const PEEK = 56;
const NOTHING: PlannerEvent[] = [];

/**
 * Kalender — the month fills the screen, with the pictures of your plans on their days. Below it: what's
 * coming, what's still finding a date, and what you've done (with «Gjør igjen»). Tap a day to see it, or
 * plan something then.
 */
export default function CalendarTab() {
  const colors = useColors();
  const me = useMe();
  const events = useEvents();
  const resetDraft = useCreateDraft((s) => s.reset);
  const setDraft = useCreateDraft((s) => s.set);
  const setTitle = useCreateDraft((s) => s.setTitle);
  const t = today();
  const [month, setMonth] = useState(monthKey(t));
  const [day, setDay] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const frame = useFrame();
  const window = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const [height, setHeight] = useState(window.height - 140);
  const [monthEnd, setMonthEnd] = useState(0);
  const [down, setDown] = useState(false);

  const { upcoming, deciding, past } = useMemo(() => splitEvents(events.data ?? [], me?.id), [events.data, me?.id]);
  // Dated plans you're part of (not ones you said no to), by day.
  const byDay = useMemo(() => {
    const map = new Map<string, PlannerEvent[]>();
    for (const e of [...upcoming, ...past]) {
      for (const d of eventDays(e)) map.set(d, [...(map.get(d) ?? []), e]);
    }
    return map;
  }, [upcoming, past]);
  // The dates ahead of a series («Hver torsdag»): a ring in the month, a lighter row on the day.
  const seriesDates = useSeriesDates();
  const seriesByDay = useMemo(() => {
    const map = new Map<string, SeriesDate[]>();
    for (const s of seriesDates) map.set(s.date, [...(map.get(s.date) ?? []), s]);
    return map;
  }, [seriesDates]);
  const repeatsThisMonth = seriesDates.some((s) => !s.skipped && s.date.startsWith(month));
  const [seriesOpen, setSeriesOpen] = useState<SeriesDate | null>(null);

  // The rest of the phone's calendar. Our own entries are already shown as plans.
  const showsBusy = useCalendarSyncState((s) => s.conflicts);
  const eveningOnly = useCalendarSyncState((s) => s.eveningOnly);
  const setEveningOnly = useCalendarSyncState((s) => s.setEveningOnly);
  const days = monthDates(month);
  const allBusy = useBusyItems(days[0], days[days.length - 1]);
  const busy = useMemo(() => {
    const ours = new Set((events.data ?? []).map((e) => e.id));
    return allBusy.filter((i) => !i.eventId || !ours.has(i.eventId));
  }, [allBusy, events.data]);

  // Beside the month there is room for the day; otherwise it comes up in a sheet.
  const beside = frame.kind === 'shell' && frame.columns;
  const [sheetOpen, setSheetOpen] = useState(false);
  // What was tapped in the sheet opens once it has closed.
  const afterSheet = useRef<(() => void) | null>(null);
  const pressDay = (d: string) => {
    if (beside) setDay((cur) => (cur === d ? null : d));
    else {
      setDay(d);
      setSheetOpen(true);
    }
  };
  const leaveDay = (then: () => void) => {
    if (beside) then();
    else {
      afterSheet.current = then;
      setSheetOpen(false);
    }
  };
  const sheetClosed = () => {
    setDay(null);
    const then = afterSheet.current;
    afterSheet.current = null;
    then?.();
  };

  const planOn = (date: string) => {
    resetDraft();
    setDraft({ dateMode: 'fixed', fixedDate: date, datePreset: true });
    router.push('/create');
  };

  // «Opprett i planleggeren»: something from the phone's calendar becomes a plan — same title, day, time and place.
  const planFrom = (item: BusyItem, date: string) => {
    const { title, startTime, placeName } = planFromCalendar(item, date);
    resetDraft();
    setTitle(title);
    setDraft({ dateMode: 'fixed', fixedDate: date, datePreset: true, placeName, fromCalendar: entryRef(item), ...(startTime ? { startTime, timeHint: 'exact' as const } : null) });
    router.push('/create');
  };

  const refresh = async () => {
    setRefreshing(true);
    await events.refetch();
    setRefreshing(false);
  };

  const dayPlans = (date: string) => {
    const shown = busyOnDay(busy, date, eveningOnly);
    return (
      <DayPlans
        date={date}
        meId={me?.id}
        plans={byDay.get(date) ?? []}
        series={seriesByDay.get(date) ?? []}
        busy={shown}
        hidden={busyOnDay(busy, date).length - shown.length}
        onOpen={(e) => leaveDay(() => router.push(`/event/${e.id}`))}
        onSeries={(s) => leaveDay(() => setSeriesOpen(s))}
        onPlan={() => leaveDay(() => planOn(date))}
        onPlanFrom={(b) => leaveDay(() => planFrom(b, date))}
      />
    );
  };

  const monthPart = (
    <>
      <PlanMonth
        month={month}
        onMonth={setMonth}
        selected={day}
        onPressDay={pressDay}
        dayInfo={(d) => ({ plans: byDay.get(d) ?? NOTHING, repeats: !!seriesByDay.get(d)?.some((s) => !s.skipped), busy: busyOnDay(busy, d, eveningOnly).length > 0 })}
        titleLevel={frame.kind === 'shell' ? 2 : 1}
      />
      {showsBusy || repeatsThisMonth ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm }}>
          <CalendarLegend
            items={[...(repeatsThisMonth ? [{ state: 'plan' as const, label: 'Gjentas' }] : []), ...(showsBusy ? [{ state: 'busy' as const, label: 'Noe i kalenderen' }] : [])]}
            style={{ marginTop: 0 }}
          />
          {showsBusy ? <Chip label="Etter kl. 16" selected={eveningOnly} onPress={() => setEveningOnly(!eveningOnly)} /> : null}
        </View>
      ) : null}
    </>
  );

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

  if (frame.kind === 'shell') {
    const month = <Card style={{ padding: spacing.xl, minHeight: Math.max(560, Math.min(frame.height - 150, 860)) }}>{monthPart}</Card>;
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
        {beside ? null : (
          <Sheet visible={sheetOpen} onClose={() => setSheetOpen(false)} onClosed={sheetClosed} title={day ? formatLong(day) : undefined} scroll>
            {day ? dayPlans(day) : null}
          </Sheet>
        )}
        <SeriesDateSheet item={seriesOpen} onClose={() => setSeriesOpen(null)} />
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
          {monthPart}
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
      <Sheet visible={sheetOpen} onClose={() => setSheetOpen(false)} onClosed={sheetClosed} title={day ? formatLong(day) : undefined} scroll>
        {day ? dayPlans(day) : null}
      </Sheet>
      <SeriesDateSheet item={seriesOpen} onClose={() => setSeriesOpen(null)} />
    </Screen>
  );
}
