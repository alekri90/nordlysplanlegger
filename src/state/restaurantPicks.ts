import { create } from 'zustand';

import { MAX_VOTE } from '@/lib/restaurantCatalog';

/** The restaurants picked out for a vote, from the list and from their own pages. Gone when the app closes: it is about tonight's plan. */
export const useRestaurantPicks = create<{ ids: string[]; toggle: (id: string) => void; clear: () => void }>((set) => ({
  ids: [],
  toggle: (id) => set(({ ids }) => ({ ids: ids.includes(id) ? ids.filter((x) => x !== id) : ids.length < MAX_VOTE ? [...ids, id] : ids })),
  clear: () => set({ ids: [] }),
}));
