import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { repo } from '@/data';
import { keys, queryClient } from '@/data/hooks';
import { isOpenChat } from './chatPush';
import { env } from './config';
import { notificationPath } from './questions';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => ({
      shouldShowBanner: !isOpenChat(n.request.content.data),
      shouldShowList: !isOpenChat(n.request.content.data),
      shouldPlaySound: false,
      shouldSetBadge: true,
    }),
  });
}

/** When this phone was last registered since the app started. */
let registeredAt = 0;

/**
 * Ask for permission (the phone only ever asks once) and register this device.
 * Notifications are on unless you turn them off, so this runs as soon as you're signed in.
 * Returns false when the user declined or push isn't available.
 */
export async function registerForPush(): Promise<boolean> {
  if (Platform.OS === 'web' || !Device.isDevice) return false;

  await ensureChannels();

  const existing = await Notifications.getPermissionsAsync();
  let granted = existing.granted;
  if (!granted && existing.canAskAgain) {
    granted = (await Notifications.requestPermissionsAsync()).granted;
  }
  if (!granted) return false;

  if (!env.easProjectId) return true; // Demo / local dev without EAS: permission only.
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId: env.easProjectId });
    await repo.registerPushToken(data, Platform.OS as 'ios' | 'android');
    registeredAt = Date.now();
    // The waiting list opens up («Slå på varsler»).
    await queryClient.invalidateQueries({ queryKey: keys.canGetPush });
    return true;
  } catch {
    return false;
  }
}

export async function pushPermissionStatus(): Promise<'granted' | 'denied' | 'undetermined'> {
  if (Platform.OS === 'web') return 'denied';
  const { status } = await Notifications.getPermissionsAsync();
  return status as 'granted' | 'denied' | 'undetermined';
}

/** Follows the phone's setting, also when it's changed in Settings and you come back. */
export function usePushPermission() {
  const [permission, setPermission] = useState<'granted' | 'denied' | 'undetermined' | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const read = () => pushPermissionStatus().then(setPermission, () => {});
    read();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => sub.remove();
  }, []);
  return permission;
}

/**
 * Keeps this phone registered for whoever is signed in, and takes it out when notifications are turned
 * off in the phone's settings, so organizers see that they have to tell this person themselves.
 * Mount once at the root.
 */
export function usePushRegistration(userId: string | null) {
  const permission = usePushPermission();
  // Seen again when the app comes back, at most once a day: some people never close it, and a phone that
  // has not been seen for 60 days counts as one notifications don't reach.
  useEffect(() => {
    if (!userId || permission !== 'granted') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - registeredAt > 24 * 3_600_000) registerForPush().catch(() => {});
    });
    return () => sub.remove();
  }, [userId, permission]);
  useEffect(() => {
    if (!userId || !permission) return;
    if (permission === 'denied') {
      repo
        .unregisterPushToken()
        .then(() => queryClient.invalidateQueries({ queryKey: keys.canGetPush }))
        .catch(() => {});
      return;
    }
    registerForPush().catch(() => {});
  }, [userId, permission]);
}

function openFromNotification(response: Notifications.NotificationResponse | null) {
  const data = response?.notification.request.content.data;
  const url = data?.url;
  if (typeof url === 'string' && url.startsWith('/')) router.push(notificationPath(url, data?.kind) as never);
}

/** Opens the right screen when a push notification is tapped (also on cold start). Mount once at the root. */
/** Android channels: everyday notices, and «Spontant» that pops up (a push to a missing channel isn't shown). */
export async function ensureChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Arrangementer',
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: '#FF5F6D',
  });
  await Notifications.setNotificationChannelAsync('spontant', {
    name: 'Spontant – hvem er gira?',
    description: 'Når noen vil finne på noe i dag eller i morgen',
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: '#FF5F6D',
  });
}

export function useNotificationRouting() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    ensureChannels().catch(() => {});
    Notifications.getLastNotificationResponseAsync()
      .then((r) => {
        openFromNotification(r);
        return Notifications.clearLastNotificationResponseAsync();
      })
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(openFromNotification);
    return () => sub.remove();
  }, []);
}
