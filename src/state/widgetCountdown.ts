import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

/** How many hours before a plan starts the iOS widget counts down; 0 = never (only the day and time). */
export const COUNTDOWN_CHOICES = [0, 1, 3, 6, 12, 24] as const;
/** Long enough to show up during the day before an evening plan; short enough to feel like «it's today». */
export const DEFAULT_COUNTDOWN_HOURS = 6;

const KEY = 'nordlys.widgetCountdown';
const LIVE_KEY = 'nordlys.liveActivity.on';

type State = {
  hours: number;
  /** False until the saved choice is read, so the widget isn't written twice at start. */
  ready: boolean;
  setHours: (hours: number) => void;
  /** The Live Activity on the day (lock screen and Dynamic Island). On unless turned off. */
  live: boolean;
  setLive: (live: boolean) => void;
  /** What happened the last time the widget was written («37 av 37 lagret», or the error). For finding faults. */
  status: string | null;
};

/** Profil → Nedtelling i widgeten. Remembered on this phone, like the widget itself. */
export const useWidgetCountdown = create<State>((set) => ({
  hours: DEFAULT_COUNTDOWN_HOURS,
  ready: false,
  status: null,
  setHours: (hours) => {
    set({ hours });
    AsyncStorage.setItem(KEY, String(hours)).catch(() => {});
  },
  live: true,
  setLive: (live) => {
    set({ live });
    AsyncStorage.setItem(LIVE_KEY, live ? '1' : '0').catch(() => {});
  },
}));

Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem(LIVE_KEY)])
  .then(([saved, live]) => {
    const hours = Number(saved);
    const known = saved !== null && (COUNTDOWN_CHOICES as readonly number[]).includes(hours);
    useWidgetCountdown.setState({ hours: known ? hours : DEFAULT_COUNTDOWN_HOURS, live: live !== '0', ready: true });
  })
  .catch(() => useWidgetCountdown.setState({ ready: true }));
