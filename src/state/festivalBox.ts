import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const KEY = 'samle.festival.box';

/** What the box with the days shows, on this phone. `names` null: not chosen, so the organizer sees them and others don't. */
type Shown = { names: boolean | null; everyDay: boolean };

/** Chosen before the remembered one was read: the choice stands. */
let chosen = false;

export const useFestivalBox = create<Shown & { set: (patch: Partial<Shown>) => void }>((set, get) => ({
  names: null,
  everyDay: false,
  set: (patch) => {
    chosen = true;
    set(patch);
    const { names, everyDay } = get();
    AsyncStorage.setItem(KEY, JSON.stringify({ names, everyDay })).catch(() => {});
  },
}));

AsyncStorage.getItem(KEY)
  .then((saved) => {
    if (!saved || chosen) return;
    const s = JSON.parse(saved) as Partial<Shown>;
    useFestivalBox.setState({ names: typeof s.names === 'boolean' ? s.names : null, everyDay: s.everyDay === true });
  })
  .catch(() => {});
