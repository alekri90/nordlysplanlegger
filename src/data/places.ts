import { useQuery } from '@tanstack/react-query';

import bundledFile from '../../public/data/places-v1.json';
import { today } from '@/lib/dates';
import { newestPlaces, readPlaces, type PlaceCatalog } from '@/lib/placeCatalog';

import { CATALOG_QUERY, fetchCatalogFile } from './catalogFile';

const bundled: PlaceCatalog = readPlaces(bundledFile) ?? { updated: '2000-01-01', places: [] };

/** The places in Oppdag, at once from the copy in the app; without a connection that is what it stays with. */
export function usePlaceCatalog(): PlaceCatalog {
  const q = useQuery({ queryKey: ['placeCatalog'], queryFn: async () => newestPlaces(bundled, readPlaces(await fetchCatalogFile('places-v1.json')), today()), ...CATALOG_QUERY });
  return q.data ?? bundled;
}
