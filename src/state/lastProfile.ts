import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Profile } from '@/data/types';

/** Who was signed in the last time, so that the app opens without a network too. Gone when they sign out. */
const KEY = 'nordlys.lastProfile';

export async function loadLastProfile(): Promise<Profile | null> {
  try {
    const p = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Profile | null;
    return p?.id ? p : null;
  } catch {
    return null;
  }
}

export function keepLastProfile(p: Profile | null) {
  (p ? AsyncStorage.setItem(KEY, JSON.stringify(p)) : AsyncStorage.removeItem(KEY)).catch(() => {});
}
