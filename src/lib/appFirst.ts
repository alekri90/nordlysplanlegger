// «Har du appen?» before somebody answers an invitation in a phone's browser. Snapchat, Messenger and Instagram open links
// in a browser of their own, which doesn't hand them to the app, and a website can't see whether the app is there. So it
// asks: someone with the app who answers here becomes a guest next to their own account.
// Rules only, no UI (src/components/event/useAppFirst.tsx), so the Node tests can run it.
import type { Where } from './reach';
import { APP_URL } from './widget.ts';

/** Ask before the first answer: in a browser on a phone, not logged in, and not when they have said no for this invitation. */
export function asksForApp(p: { where: Where; signedIn: boolean; /** My answer so far. */ status?: string | null; saidNo: boolean }): boolean {
  if (p.where !== 'ios-web' && p.where !== 'android-web') return false;
  if (p.signedIn || p.saidNo) return false;
  return !p.status || p.status === 'invited' || p.status === 'opened';
}

/** The invitation in the app. The app's own address, as the ordinary link would only open the website again. */
export const inviteInApp = (token: string) => `${APP_URL}i/${encodeURIComponent(token)}`;

/** The browser inside another app. Safari says «Safari/» about itself, a web view on an iPhone doesn't; Android marks them «wv». */
export function isInAppBrowser(ua: string): boolean {
  if (/Snapchat|Instagram|FBAN|FBAV|FB_IAB|Messenger/i.test(ua)) return true;
  if (/Android/i.test(ua)) return /;\s*wv\)/.test(ua);
  return /iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua);
}
