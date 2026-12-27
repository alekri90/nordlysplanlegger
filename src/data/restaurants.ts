import { useQuery } from '@tanstack/react-query';

import bundledFile from '../../public/data/restaurants-v1.json';
import { today } from '@/lib/dates';
import { newestPlaces } from '@/lib/placeCatalog';
import { readRestaurants, type RestaurantCatalog } from '@/lib/restaurantCatalog';

import { CATALOG_QUERY, fetchCatalogFile } from './catalogFile';

const bundled: RestaurantCatalog = readRestaurants(bundledFile) ?? { updated: '2000-01-01', restaurants: [] };

/** Where to eat, at once from the copy in the app; without a connection that is what it stays with. */
export function useRestaurantCatalog(): RestaurantCatalog {
  const q = useQuery({ queryKey: ['restaurantCatalog'], queryFn: async () => newestPlaces(bundled, readRestaurants(await fetchCatalogFile('restaurants-v1.json')), today()), ...CATALOG_QUERY });
  return q.data ?? bundled;
}
