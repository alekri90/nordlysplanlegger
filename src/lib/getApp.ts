import { Linking, Platform } from 'react-native';

import { APP_STORE_URL, inviteUrl } from '@/lib/config';
import type { Where } from '@/lib/reach';

/** Safari on an iPhone or iPad (where the App Store link leads somewhere). */
export function isIosWeb() {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

/** The app itself, or a browser on an iPhone/iPad, on Android, or anywhere else. */
export function whereAmI(): Where {
  if (Platform.OS !== 'web') return 'app';
  if (isIosWeb() && APP_STORE_URL) return 'ios-web';
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) ? 'android-web' : 'web';
}

/**
 * «Hent appen»: the invitation goes along on the clipboard, so the app can open it (and link this
 * answer) the first time it starts. Written straight away, while the tap still counts as the user's.
 */
function copyForApp(token: string, secret: string | null, name: string | undefined) {
  // A personal link already links the answer by itself; only an open link needs the answer key.
  const text = `${inviteUrl(token)}${secret ? `#k=${secret}${name ? `&n=${encodeURIComponent(name)}` : ''}` : ''}`;
  try {
    void navigator.clipboard?.writeText(text).catch(() => {});
  } catch {}
}

/** Copies the invitation and opens the App Store. Say that it copies next to the button. */
export function openAppStore({ token, secret = null, name }: { token: string; secret?: string | null; name?: string }) {
  copyForApp(token, secret, name);
  if (APP_STORE_URL) Linking.openURL(APP_STORE_URL).catch(() => {});
}
