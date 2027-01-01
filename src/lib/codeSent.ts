import { Platform } from 'react-native';

/**
 * A sign-in code is on its way by e-mail. Chrome on Android may drop the page while the mail app is open and
 * load it again afterwards: then we still know which e-mail the code went to. Kept in this tab only, for half
 * an hour, and gone when the screen is left. The app keeps running in the background and doesn't need it.
 */
const KEY = 'auth.codeSent';
const MINUTES = 30;
type Screen = 'login' | 'signup' | 'link';

const store = () => {
  try {
    return Platform.OS === 'web' ? window.sessionStorage : null;
  } catch {
    // Storage is turned off in the browser.
    return null;
  }
};

/** `token`: the invitation a link sign-up came from, so a code for one invitation doesn't open another one. `phone`: saved once they are in. */
export function rememberCodeSent(screen: Screen, email: string, token?: string, phone?: string) {
  try {
    store()?.setItem(KEY, JSON.stringify({ screen, email, token: token ?? null, phone: phone?.trim() || null, at: Date.now() }));
  } catch {}
}

export function forgetCodeSent() {
  try {
    store()?.removeItem(KEY);
  } catch {}
}

// The page was opened somewhere else than on these screens: signing in starts from the beginning.
if (Platform.OS === 'web' && typeof window !== 'undefined' && !/^\/(auth-otp|signup|i\/[^/]+\/registrer)\b/.test(window.location?.pathname ?? '')) forgetCodeSent();

function sent(screen: Screen, token?: string) {
  try {
    const saved = JSON.parse(store()?.getItem(KEY) ?? 'null') as { screen: Screen; email: string; token?: string | null; phone?: string | null; at: number } | null;
    return saved?.screen === screen && (saved.token ?? null) === (token ?? null) && typeof saved.email === 'string' && Date.now() - saved.at < MINUTES * 60_000 ? saved : null;
  } catch {
    return null;
  }
}

/** The e-mail a code was sent to from this screen, just now. */
export const codeSentTo = (screen: Screen, token?: string): string | null => sent(screen, token)?.email ?? null;

/** The mobile number that was typed along with it. */
export const codeSentPhone = (screen: Screen, token?: string): string => sent(screen, token)?.phone ?? '';
