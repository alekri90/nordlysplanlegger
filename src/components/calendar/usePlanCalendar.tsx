import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { DayPlans } from '@/components/calendar/DayPlans';
import { CalendarLegend } from '@/components/calendar/MonthCalendar';
import { PlanMonth } from '@/components/calendar/PlanMonth';
import { SeriesDateSheet } from '@/components/calendar/SeriesDates';
import { useSeriesDates } from '@/components/calendar/usePlannedDays';
import { splitEvents } from '@/components/event/EventSections';
import { Chip, Sheet, type IconName } from '@/components/ui';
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
import { spacing } from '@/theme';

const NOTHING: PlannerEvent[] = [];

type Options = {
  /** There is room for the day beside the month. Otherwise it comes up in a sheet. */
  beside?: boolean;
  /** How high a day is, where the month doesn't fill the screen. */
  dayHeight?: number;
  /** Beside the arrows: the whole calendar, or back again. */
  corner?: { icon: IconName; label: string; onPress: () => void };
  /** On the web: 1 where the month is the page's own heading. */
  titleLevel?: 1 | 2;
};

/**
 * The month with your plans on their days, and what a tap on a day gives. Shared by Kalender, where it fills the screen, and
 * the calendar view on Hjem.
 */
export function usePlanCalendar({ beside = false, dayHeight, corner, titleLevel = 2 }: Options) {
  const me = useMe();
  const events = useEvents();
  const resetDraft = useCreateDraft((s) => s.reset);
  const setDraft = useCreateDraft((s) => s.set);
  const setTitle = useCreateDraft((s) => s.setTitle);
  const [month, setMonth] = useState(monthKey(today()));
  const [day, setDay] = useState<string | null>(null);

  const split = useMemo(() => splitEvents(events.data ?? [], me?.id), [events.data, me?.id]);
  const { upcoming, past } = split;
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

  return {
    split,
    day,
    setDay,
    dayPlans,
    month: (
      <>
        <PlanMonth
          month={month}
          onMonth={setMonth}
          selected={day}
          onPressDay={pressDay}
          dayInfo={(d) => ({ plans: byDay.get(d) ?? NOTHING, repeats: !!seriesByDay.get(d)?.some((s) => !s.skipped), busy: busyOnDay(busy, d, eveningOnly).length > 0 })}
          titleLevel={titleLevel}
          dayHeight={dayHeight}
          corner={corner}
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
    ),
    sheets: (
      <>
        {beside ? null : (
          <Sheet visible={sheetOpen} onClose={() => setSheetOpen(false)} onClosed={sheetClosed} title={day ? formatLong(day) : undefined} scroll>
            {day ? dayPlans(day) : null}
          </Sheet>
        )}
        <SeriesDateSheet item={seriesOpen} onClose={() => setSeriesOpen(null)} />
      </>
    ),
  };
}
