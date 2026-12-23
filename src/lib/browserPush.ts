import { Platform } from 'react-native';

import { whereAmI } from './getApp';

/** What the browser hands out for one device: an address at its maker's push service, and keys to lock messages with. */
export type BrowserAddress = { endpoint: string; p256dh: string; auth: string };

/**
 * Notifications in the browser are for Android, where there is no app on Google Play yet. Not on iPhone (the app does
 * it), not on a computer, and not inside Messenger, Snapchat and the like, whose browsers can't.
 */
export function browserPushPossible(): boolean {
  return Platform.OS === 'web' && whereAmI() === 'android-web' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

const worker = () => navigator.serviceWorker.getRegistration('/');

const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (key: ArrayBuffer | null) =>
  btoa(String.fromCharCode(...new Uint8Array(key ?? new ArrayBuffer(0))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const address = (s: PushSubscription): BrowserAddress => ({ endpoint: s.endpoint, p256dh: text(s.getKey('p256dh')), auth: text(s.getKey('auth')) });

/** The address this browser has already, if any. */
export async function browserAddress(): Promise<BrowserAddress | null> {
  if (!browserPushPossible()) return null;
  const s = await (await worker())?.pushManager.getSubscription();
  return s ? address(s) : null;
}

/** Signs the browser up with the site's key. Permission has been given. */
export async function signUpBrowser(siteKey: string): Promise<BrowserAddress> {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: bytes(siteKey) };
  try {
    return address(await pushManager.subscribe(options));
  } catch (e) {
    // Signed up with another key before: only a new start helps.
    const old = await pushManager.getSubscription();
    if (!old) throw e;
    await old.unsubscribe();
    return address(await pushManager.subscribe(options));
  }
}

/** Nothing more comes to this browser. */
export async function signOffBrowser() {
  const s = await (await worker())?.pushManager.getSubscription();
  await s?.unsubscribe();
}
