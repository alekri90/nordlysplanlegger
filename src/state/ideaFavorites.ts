import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import { create } from 'zustand';

import { ideaByTitle, type Idea } from '@/lib/catalog';
import { useMe, useSession } from '@/state/session';

/**
 * The ideas someone has put a heart on, kept on this device and per person. Only titles: an activity that
 * is renamed or taken out of the catalogue is simply no longer a favourite.
 */
const keyFor = (userId: string) => `ideaFavorites.${userId}`;

type State = {
  userId: string | null;
  titles: string[];
  load: (userId: string | null) => Promise<void>;
  toggle: (title: string) => void;
};

const useStore = create<State>((set, get) => ({
  userId: null,
  titles: [],
  load: async (userId) => {
    const { userId: before, titles: early } = get();
    if (before === userId) return;
    // Another person on the same phone starts with their own. Hearts given before the profile was in are theirs to keep.
    const kept = before === null && userId ? early : [];
    set({ userId, titles: kept });
    if (!userId) return;
    try {
      const saved: unknown = JSON.parse((await AsyncStorage.getItem(keyFor(userId))) ?? '[]');
      // Hearts given while it was loading stay.
      if (get().userId === userId && Array.isArray(saved)) set((s) => ({ titles: [...new Set([...s.titles, ...saved.filter((t): t is string => typeof t === 'string')])] }));
      if (kept.length && get().userId === userId) AsyncStorage.setItem(keyFor(userId), JSON.stringify(get().titles)).catch(() => {});
    } catch {
      // Nothing saved, or not readable: start empty.
    }
  },
  toggle: (title) => {
    const { userId, titles } = get();
    const next = titles.includes(title) ? titles.filter((t) => t !== title) : [title, ...titles];
    set({ titles: next });
    if (userId) AsyncStorage.setItem(keyFor(userId), JSON.stringify(next)).catch(() => {});
  },
}));

/** My favourites, the newest first. */
export function useFavorites(): { titles: string[]; ideas: Idea[]; toggle: (title: string) => void } {
  const id = useMe()?.id ?? null;
  const signedOut = useSession((s) => s.status === 'signedOut');
  const { titles, load, toggle } = useStore();
  useEffect(() => {
    if (id || signedOut) load(id);
  }, [id, signedOut, load]);
  return { titles, ideas: titles.map(ideaByTitle).filter((i): i is Idea => !!i), toggle };
}
