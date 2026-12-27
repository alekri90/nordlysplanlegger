import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import bundledFile from '../../public/data/shows-v1.json';
import { ideaByTitle, ideaCover } from '@/lib/catalog';
import { today } from '@/lib/dates';
import { newestShows, readShows, upcomingShows, type CatalogShow, type ShowCatalog } from '@/lib/showCatalog';

import { CATALOG_QUERY, fetchCatalogFile } from './catalogFile';

const bundled: ShowCatalog = readShows(bundledFile) ?? { updated: '2000-01-01', shows: [] };

/** Theatre, stand-up and matches with evenings left, at once from the copy in the app; without a connection that is what it stays with. */
export function useShowCatalog(): ShowCatalog {
  const q = useQuery({ queryKey: ['showCatalog'], queryFn: async () => newestShows(bundled, readShows(await fetchCatalogFile('shows-v1.json')), today()), ...CATALOG_QUERY });
  const catalog = q.data ?? bundled;
  const t = today();
  return useMemo(() => ({ ...catalog, shows: upcomingShows(catalog.shows, t) }), [catalog, t]);
}

/** Our own pictures, never the show's. */
export const showCover = (s: Pick<CatalogShow, 'kind'>): string => ideaCover(ideaByTitle(s.kind === 'match' ? 'Kamp på stadion' : s.kind === 'comedy' ? 'Standup' : 'Teaterkveld')!);
