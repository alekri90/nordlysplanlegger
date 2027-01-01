import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { Appearance, AppState, Image, Linking, Platform } from 'react-native';

import { APP_STORE_URL, PLAY_STORE_URL } from '@/lib/config';
import { firstStart } from '@/lib/firstStart';

/** Updates come without the store to an app that takes them. Not in development, in Expo Go or on the web. */
const canFetch = () => Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;

/** Downloads the newest version for this app, if there is one it isn't running. */
async function fetchNewest(): Promise<boolean> {
  const found = await Updates.checkForUpdateAsync();
  if (!found.isAvailable) return false;
  await Updates.fetchUpdateAsync();
  return true;
}

/**
 * «Oppdater»: the newest version at once (the app starts again), otherwise the store.
 * False when there is nowhere to go: say where to look.
 */
export async function updateApp(): Promise<boolean> {
  if (Platform.OS === 'web') {
    window.location.reload();
    return true;
  }
  if (canFetch()) {
    try {
      if (await fetchNewest()) {
        await Updates.reloadAsync();
        return true;
      }
    } catch {
      // No network, or nothing for this version: the store has the rest.
    }
  }
  const store = Platform.OS === 'ios' ? APP_STORE_URL : PLAY_STORE_URL;
  if (!store) return false;
  return Linking.openURL(store).then(
    () => true,
    () => false,
  );
}

const FIRST_START_DONE = 'updates.firstStart';

/** While it starts again: the same as the splash screen (app.config.ts), so it looks like one start. */
function splashLook(): Updates.ReloadScreenOptions {
  const backgroundColor = Appearance.getColorScheme() === 'dark' ? '#101116' : '#FBF8F6';
  // Android can't show a picture from inside the app here.
  if (Platform.OS !== 'ios') return { backgroundColor, spinner: { enabled: true, color: '#FF5F6D' } };
  const { uri } = Image.resolveAssetSource(require('../../assets/splash-icon.png'));
  return { backgroundColor, image: { url: uri, width: 160, height: 160, scale: 1 }, fade: true, spinner: { enabled: false } };
}

/**
 * False while the first start of a store build fetches what is newer (lib/firstStart.ts); the splash screen stays until then.
 * True at once on every other start.
 */
export function useNewestFirst(): boolean {
  const [ready, setReady] = useState(() => !canFetch() || !Updates.isEmbeddedLaunch || !Updates.updateId);
  useEffect(() => {
    if (ready) return;
    void firstStart({
      build: Updates.updateId!,
      done: () => AsyncStorage.getItem(FIRST_START_DONE),
      setDone: (build) => AsyncStorage.setItem(FIRST_START_DONE, build),
      fetchNewest,
      fromNotification: () => !!Notifications.getLastNotificationResponse(),
      restart: () => Updates.reloadAsync({ reloadScreenOptions: splashLook() }),
      wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    }).then(() => setReady(true));
  }, [ready]);
  return ready;
}

const EVERY = 2 * 60 * 60_000;

/**
 * The app looks for a new version when it starts, and uses it the time after. A phone can keep an app open for days, so it
 * also looks when the app is opened again after a while. Nothing restarts while it is in use.
 */
export function useNewestVersion() {
  useEffect(() => {
    if (!canFetch()) return;
    let last = Date.now();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || Date.now() - last < EVERY) return;
      last = Date.now();
      fetchNewest().catch(() => {});
    });
    return () => sub.remove();
  }, []);
}
