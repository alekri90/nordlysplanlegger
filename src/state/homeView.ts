import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const KEY = 'samle.home.view';

export type HomeView = 'list' | 'calendar';

/** Chosen before the remembered one was read: the choice stands. */
let chosen = false;

/** How this phone shows what is ahead on Hjem. The list until something else is chosen. */
export const useHomeView = create<{ view: HomeView; setView: (view: HomeView) => void }>((set) => ({
  view: 'list',
  setView: (view) => {
    chosen = true;
    set({ view });
    AsyncStorage.setItem(KEY, view).catch(() => {});
  },
}));

AsyncStorage.getItem(KEY)
  .then((saved) => {
    if (saved === 'calendar' && !chosen) useHomeView.setState({ view: saved });
  })
  .catch(() => {});
