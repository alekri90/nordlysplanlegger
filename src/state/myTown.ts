import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import { create } from 'zustand';

import { isTown, type Town } from '@/lib/towns';

/** The town suggestions are for, when someone has chosen one. Only on this device: nobody else needs to know where you live. */
const KEY = 'myTown';

type State = { town: Town | null; loaded: boolean; load: () => Promise<void>; choose: (town: Town) => void };

const useStore = create<State>((set, get) => ({
  town: null,
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    const saved = await AsyncStorage.getItem(KEY).catch(() => null);
    // One chosen while it was loading stays.
    set((s) => ({ loaded: true, town: s.town ?? (isTown(saved) ? saved : null) }));
  },
  choose: (town) => {
    set({ town, loaded: true });
    AsyncStorage.setItem(KEY, town).catch(() => {});
  },
}));

export function useMyTown(): { town: Town | null; loaded: boolean; choose: (town: Town) => void } {
  const { town, loaded, load, choose } = useStore();
  useEffect(() => {
    void load();
  }, [load]);
  return { town, loaded, choose };
}
