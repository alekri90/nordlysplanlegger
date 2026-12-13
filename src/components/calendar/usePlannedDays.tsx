import { useMemo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { useEvents } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import type { BusyItem } from '@/lib/calendarConflicts';
import { formatDayMonth, formatTime, today } from '@/lib/dates';
import { eventDays } from '@/lib/planning';
import { timeHintLabel } from '@/lib/eventText';
import { upcomingSeriesDates, type SeriesDate } from '@/lib/seriesDates';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

/**
 * What I already have planned in the app, by day — the same as Kalender shows (not cancelled, not
 * ones I said no to). Empty when not signed in. `skip`: events that are part of what is being chosen.
 */
export function usePlannedDays(skip: (string | null | undefined)[] = []) {
  const me = useMe();
  const events = useEvents();
  const series = useSeriesDates();
  const skipKey = skip.filter(Boolean).join(',');
  return useMemo(() => {
    const skipped = new Set(skipKey.split(','));
    const map = new Map<string, Plan[]>();
    for (const e of events.data ?? []) {
      if (!e.selectedDate || e.status === 'cancelled' || skipped.has(e.id)) continue;
      const mine = e.members.find((m) => m.userId === me?.id);
      if (mine?.role === 'guest' && mine.status === 'declined') continue;
      for (const d of eventDays(e)) map.set(d, [...(map.get(d) ?? []), e]);
    }
    // The dates ahead of a series count too («Hver torsdag» makes you busy every Thursday).
    for (const s of series) {
      if (s.skipped || skipped.has(s.eventId)) continue;
      map.set(s.date, [...(map.get(s.date) ?? []), { id: s.eventId, title: s.title, startTime: s.startTime, timeHint: s.timeHint }]);
    }
    return map;
  }, [events.data, me?.id, skipKey, series]);
}

/** Something planned on a day: an event, or a date ahead of a series. */
export type Plan = Pick<PlannerEvent, 'id' | 'title' | 'startTime' | 'timeHint'>;

/** The dates ahead of my series (see seriesDates). */
export function useSeriesDates(): SeriesDate[] {
  const me = useMe();
  const events = useEvents();
  const t = today();
  return useMemo(() => upcomingSeriesDates(events.data ?? [], me?.id, t), [events.data, me?.id, t]);
}

/** The phone's calendar without our own entries (they are shown as plans already). */
export function withoutOurs(busy: BusyItem[], planned: Map<string, Plan[]>) {
  const ours = new Set([...planned.values()].flat().map((e) => e.id));
  return busy.filter((i) => !i.eventId || !ours.has(i.eventId));
}

/** «Du har allerede: Padel kl. 18» for one day. Nothing when the day is free. */
export function PlansNote({ plans, date, showDay, style }: { plans: Plan[] | undefined; date: string | null; showDay?: boolean; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  if (!date || !plans?.length) return null;
  const what = plans
    .map((e) => (e.startTime ? `${e.title} kl. ${formatTime(e.startTime)}` : e.timeHint === 'any' ? e.title : `${e.title} ${timeHintLabel(e.timeHint).toLowerCase()}`))
    .join(' · ');
  const line = `${showDay ? `${formatDayMonth(date)}: d` : 'D'}u har allerede ${what}`;
  return (
    <View
      accessible
      accessibilityLabel={line}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primarySoft, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minHeight: 40 }, style]}
    >
      <Icon name="star" size={16} color="primaryOnSoft" />
      <Text variant="footnote" style={{ flex: 1, color: colors.primaryOnSoft }} numberOfLines={2}>
        {line}
      </Text>
    </View>
  );
}
