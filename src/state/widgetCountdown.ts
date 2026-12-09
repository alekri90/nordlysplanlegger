import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

/** How many hours before a plan starts the iOS widget counts down; 0 = never (only the day and time). */
export const COUNTDOWN_CHOICES = [0, 1, 3, 6, 12, 24] as const;
/** Long enough to show up during the day before an evening plan; short enough to feel like «it's today». */
export const DEFAULT_COUNTDOWN_HOURS = 6;

const KEY = 'nordlys.widgetCountdown';

type State = {
  hours: number;
  /** False until the saved choice is read, so the widget isn't written twice at start. */
  ready: boolean;
  setHours: (hours: number) => void;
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
}));

AsyncStorage.getItem(KEY)
  .then((saved) => {
    const hours = Number(saved);
    const known = saved !== null && (COUNTDOWN_CHOICES as readonly number[]).includes(hours);
    useWidgetCountdown.setState({ hours: known ? hours : DEFAULT_COUNTDOWN_HOURS, ready: true });
  })
  .catch(() => useWidgetCountdown.setState({ ready: true }));
