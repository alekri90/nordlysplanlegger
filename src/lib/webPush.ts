import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { create } from 'zustand';

import { repo } from '@/data';
import { keys, queryClient } from '@/data/hooks';
import { useSession } from '@/state/session';
import { browserAddress, browserPushPossible, signOffBrowser, signUpBrowser } from './browserPush';

/**
 * Notifications in the browser on Android.
 *   none     not here: the app, an iPhone, a computer, or a browser that can't
 *   off      can be turned on
 *   blocked  the browser has been told no: only its own settings can change that
 *   on
 */
export type WebPush = 'none' | 'off' | 'blocked' | 'on';

/** Who turned them on here: kept when signing out, so they come back with that person, and nobody else gets them unasked. */
const WANTED = 'samle.webpush';

export const useWebPush = create<{ state: WebPush; busy: boolean }>(() => ({ state: 'none', busy: false }));

async function signUp(): Promise<boolean> {
  const siteKey = await repo.webPushKey();
  if (!siteKey) return false;
  await repo.registerWebPush(await signUpBrowser(siteKey));
  useWebPush.setState({ state: 'on' });
  await queryClient.invalidateQueries({ queryKey: keys.canGetPush });
  return true;
}

/** Call it straight from a tap: the browser asks only then. True when they are on. */
export async function turnOnWebPush(): Promise<boolean> {
  if (!browserPushPossible()) return false;
  useWebPush.setState({ busy: true });
  try {
    const answer = await Notification.requestPermission();
    if (answer !== 'granted') {
      useWebPush.setState({ state: answer === 'denied' ? 'blocked' : 'off' });
      return false;
    }
    if (!(await signUp())) return false;
    await AsyncStorage.setItem(WANTED, useSession.getState().profile?.id ?? '').catch(() => {});
    return true;
  } catch {
    return false;
  } finally {
    useWebPush.setState({ busy: false });
  }
}

export async function turnOffWebPush() {
  await AsyncStorage.removeItem(WANTED).catch(() => {});
  useWebPush.setState({ state: 'off' });
  const here = await browserAddress().catch(() => null);
  if (here) await repo.unregisterWebPush(here.endpoint).catch(() => {});
  await signOffBrowser().catch(() => {});
  await queryClient.invalidateQueries({ queryKey: keys.canGetPush });
}

/**
 * Follows what the browser allows, keeps this browser registered for whoever is signed in, and opens the right page when
 * a notification is tapped. Mount once at the root. Never asks: that is for a tap.
 */
export function useWebPushRegistration(userId: string | null) {
  useEffect(() => {
    if (!browserPushPossible()) return;
    const opened = (e: MessageEvent) => {
      const url: unknown = (e.data as { open?: unknown } | null)?.open;
      if (typeof url === 'string' && /^\/(?!\/)/.test(url)) router.push(url as never);
    };
    navigator.serviceWorker.addEventListener('message', opened);
    return () => navigator.serviceWorker.removeEventListener('message', opened);
  }, []);

  useEffect(() => {
    if (!browserPushPossible()) return;
    let here = true;
    (async () => {
      const wanted = !!userId && (await AsyncStorage.getItem(WANTED).catch(() => null)) === userId;
      if (!here) return;
      if (Notification.permission === 'denied') {
        useWebPush.setState({ state: 'blocked' });
        // Said no in the browser's settings since last time: organizers see that this person has to be told.
        if (wanted) await turnOffWebPush().finally(() => useWebPush.setState({ state: 'blocked' }));
      } else if (wanted && Notification.permission === 'granted') {
        // Seen again, with the address the browser has now (it may have made a new one).
        if (!(await signUp().catch(() => false)) && here) useWebPush.setState({ state: 'off' });
      } else useWebPush.setState({ state: 'off' });
    })();
    return () => {
      here = false;
    };
  }, [userId]);
}
