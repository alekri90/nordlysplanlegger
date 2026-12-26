import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Platform } from 'react-native';

import bundledFile from '../../public/data/festivals-v1.json';
import { photoUrl, CATEGORIES, photoSetFor } from '@/lib/categories';
import { env } from '@/lib/config';
import { today } from '@/lib/dates';
import { newestCatalog, readCatalog, upcomingFestivals, type CatalogFestival, type FestivalCatalog } from '@/lib/festivalCatalog';

const bundled: FestivalCatalog = readCatalog(bundledFile) ?? { updated: '2000-01-01', festivals: [] };
/** The newest seen in this session, for what isn't a component (naming a plan). */
let newest = bundled;

/** The same file as on the website, so new dates and programmes reach phones without a new version of the app. */
async function fetchCatalog(): Promise<FestivalCatalog> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10_000);
  try {
    const res = await fetch(`${Platform.OS === 'web' ? '' : env.webUrl}/data/festivals-v1.json`, { signal: abort.signal });
    if (!res.ok) throw new Error(`festivals ${res.status}`);
    newest = newestCatalog(newest, readCatalog(await res.json()), today());
    return newest;
  } finally {
    clearTimeout(timer);
  }
}

/** The festivals that aren't over, at once from the copy in the app; without a connection that is what it stays with. */
export function useFestivalCatalog(): FestivalCatalog {
  const q = useQuery({ queryKey: ['festivalCatalog'], queryFn: fetchCatalog, staleTime: 6 * 60 * 60 * 1000, gcTime: Infinity, retry: 1 });
  const catalog = q.data ?? newest;
  const t = today();
  return useMemo(() => ({ ...catalog, festivals: upcomingFestivals(catalog.festivals, t) }), [catalog, t]);
}

/** The same, outside a component. */
export const upcomingNow = (): CatalogFestival[] => upcomingFestivals(newest.festivals, today());

/** Our own pictures, never the festival's: boats by the coast, a cinema for films, a stage or a crowd for the rest. The same one every time. */
export function festivalCover(f: Pick<CatalogFestival, 'id' | 'kind'>): string {
  const photos = (f.kind === 'coast' ? photoSetFor('', 'boatTrip')?.photos : f.kind === 'film' ? CATEGORIES.movie.photos : null) ?? CATEGORIES.concert.photos;
  const n = [...f.id].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return photoUrl(photos[n % photos.length]);
}
