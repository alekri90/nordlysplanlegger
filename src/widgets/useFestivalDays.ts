import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';

import type { PlannerEvent } from '@/data/types';
import { festivalQuery } from '@/data/hooks';
import { addDays, today } from '@/lib/dates';
import { daysIGo } from '@/lib/festivalShow';

/** A month, as far ahead as the widget is written. */
const AHEAD = 30;

/**
 * The days I go to each festival that lasts several days and is near, for the lock screen and the widget: Saturday's
 * programme is no use on Friday to one who only goes on Saturday. A plan that isn't here yet (or couldn't be read) is left
 * out, and then all its days count.
 */
export function useFestivalDays(events: PlannerEvent[] | undefined): Record<string, string[]> {
  const t = today();
  const near = (events ?? []).filter((e) => e.activityType === 'festival' && e.status !== 'cancelled' && !!e.selectedDate && !!e.endDate && e.endDate > e.selectedDate && e.endDate >= t && e.selectedDate <= addDays(t, AHEAD));
  const views = useQueries({ queries: near.map((e) => festivalQuery({ eventId: e.id })) });
  const key = JSON.stringify(near.flatMap((e, i) => (views[i]?.data ? [[e.id, daysIGo(views[i].data)]] : [])));
  return useMemo(() => Object.fromEntries(JSON.parse(key) as [string, string[]][]), [key]);
}
