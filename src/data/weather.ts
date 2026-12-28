import { useQueries, useQuery } from '@tanstack/react-query';
import { Platform } from 'react-native';

import { env } from '@/lib/config';
import type { Town } from '@/lib/towns';
import { readForecast, type ForecastDay } from '@/lib/weather';

/** Nobody should wait long for this: without a forecast there is a suggestion all the same. */
const PATIENCE = 4000;

async function fetchForecast(town: Town): Promise<ForecastDay[] | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PATIENCE);
  try {
    // Our own server asks MET Norway (api/weather.ts): they never see who is looking.
    const res = await fetch(`${Platform.OS === 'web' ? '' : env.webUrl}/api/weather?town=${encodeURIComponent(town)}`, { signal: abort.signal });
    return res.ok ? readForecast(await res.json()) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const forecast = (town: Town | null) => ({ queryKey: ['forecast', town], queryFn: () => fetchForecast(town!), enabled: !!town, staleTime: 30 * 60 * 1000, gcTime: 3 * 60 * 60 * 1000, retry: false, refetchOnWindowFocus: false });

/** The coming days in a town. `settled` when there is an answer, also when it is that nobody knows. */
export function useForecast(town: Town | null): { days: ForecastDay[] | null; settled: boolean } {
  const q = useQuery(forecast(town));
  return { days: q.data ?? null, settled: !town || !q.isPending };
}

/** One day in several towns. */
export function useForecastsOn(date: string, towns: Town[]): { on: Partial<Record<Town, ForecastDay>>; settled: boolean } {
  const all = useQueries({ queries: towns.map(forecast) });
  const on: Partial<Record<Town, ForecastDay>> = {};
  towns.forEach((t, i) => {
    const day = all[i].data?.find((d) => d.date === date);
    if (day) on[t] = day;
  });
  return { on, settled: all.every((q) => !q.isPending) };
}
