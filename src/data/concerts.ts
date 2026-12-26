import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import bundledFile from '../../public/data/concerts-v1.json';
import { CATEGORIES, photoUrl } from '@/lib/categories';
import { newestConcerts, readConcerts, upcomingConcerts, type CatalogConcert, type ConcertCatalog } from '@/lib/concertCatalog';
import { today } from '@/lib/dates';

import { CATALOG_QUERY, fetchCatalogFile } from './catalogFile';

const bundled: ConcertCatalog = readConcerts(bundledFile) ?? { updated: '2000-01-01', concerts: [] };

/** The concerts that haven't been, at once from the copy in the app; without a connection that is what it stays with. */
export function useConcertCatalog(): ConcertCatalog {
  const q = useQuery({ queryKey: ['concertCatalog'], queryFn: async () => newestConcerts(bundled, readConcerts(await fetchCatalogFile('concerts-v1.json')), today()), ...CATALOG_QUERY });
  const catalog = q.data ?? bundled;
  const t = today();
  return useMemo(() => ({ ...catalog, concerts: upcomingConcerts(catalog.concerts, t) }), [catalog, t]);
}

/** Our own pictures, never the artist's. The same one every time. */
export function concertCover(c: Pick<CatalogConcert, 'id'>): string {
  const { photos } = CATEGORIES.concert;
  return photoUrl(photos[[...c.id].reduce((sum, x) => sum + x.charCodeAt(0), 0) % photos.length]);
}
