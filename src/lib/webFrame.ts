/**
 * How the website frames the screens on a wide window. Only rules, no React, so they can be tested.
 * Below WIDE (phones, tablets, narrow windows) everything is the phone-width column it always was.
 */
export const WIDE = 1024;
/** Side by side needs this much room in the content area; between WIDE and this it is one column. */
export const TWO_COLUMNS = 820;
export const SIDEBAR = 248;
/** Room around the content beside the menu; the screens add their own gutter. */
export const SHELL_PAD = 16;

/**
 * - `phone`  the narrow column, as in the app
 * - `front`  samlegjengen.no, signed out: the whole window
 * - `shell`  the menu on the left, the screen beside it
 * - `card`   one task at a time (an invitation, signing in, planning): a card in the middle
 */
export type FrameKind = 'phone' | 'front' | 'shell' | 'card';
export type Frame = { kind: FrameKind; width: number; height: number; /** Room for two columns. */ columns: boolean; /** The screen reaches both edges (its scrollbar too) and centres its content itself, `width` wide. */ bleed?: boolean };

export type FrameInput = { width: number; height: number; segments: string[]; path: string; status: 'loading' | 'signedOut' | 'signedIn' };

/** One task at a time, also when signed in. */
const TASKS = ['i', 'g', 'r', 'a', 'create', 'auth', 'auth-otp', 'auth-password', 'signup', 'profile-setup', 'svar'];
/** Pages for anyone, with or without an account. */
const OPEN_PAGES = ['personvern', 'vilkar', 'support', 'barnesikkerhet', 'festivaler', 'konserter', 'skjer', 'steder', 'spisesteder', '[handle]', '+not-found'];

const PHONE_MAX = 520;
const CARD_MAX = 560;
const CARD_HEIGHT = 940;
const CARD_MIN = 360;
/** Above the card (the logo) and below it. */
export const CARD_TOP = 72;
export const CARD_BOTTOM = 32;

export function frameFor({ width, height, segments, path, status }: FrameInput): Frame {
  const first = segments[0] as string | undefined;
  const frontPage = status !== 'signedIn' && (path === '/' || path === '/welcome');
  if (frontPage) return { kind: 'front', width, height, columns: false };
  if (width < WIDE) return { kind: 'phone', width: Math.min(width, PHONE_MAX), height, columns: false };

  const task = !!first && TASKS.includes(first);
  // The app's own pages need an account, so they get the menu already while the session loads.
  const guest = status === 'signedOut' || (status === 'loading' && (!first || OPEN_PAGES.includes(first)));
  if (task || guest) return { kind: 'card', width: CARD_MAX, height: Math.max(CARD_MIN, Math.min(height - CARD_TOP - CARD_BOTTOM, CARD_HEIGHT)), columns: false };

  const room = width - SIDEBAR - SHELL_PAD * 2;
  const bleed = usesWidth(segments);
  const content = Math.min(room, bleed ? 1120 : 720);
  return { kind: 'shell', width: content, height, columns: content >= TWO_COLUMNS, bleed };
}

/** The tabs and a plan use the width; lists, settings and forms read better narrow. */
function usesWidth([first, second, third]: string[]): boolean {
  if (first === '(tabs)' && second === 'chat') return false;
  if (first === '(tabs)' || first === 'ideas' || first === 'statistikk' || first === 'okonomi') return true;
  return first === 'event' && (!third || third === 'index' || third === 'results');
}
