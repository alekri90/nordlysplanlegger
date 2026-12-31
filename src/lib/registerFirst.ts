// «Registrer deg, så svarer du»: for a festival through a link, somebody without the app or an account registers first.
// Rules only, no UI (src/app/i/[token]/registrer.tsx and the invitation use it), so the Node tests can run it.

export type WayIn = 'register' | 'join' | 'go';

/** Answered already: the rest is on the plan, not in front of the door. */
const ANSWERED = ['attending', 'declined', 'waitlisted'];

/**
 * What happens when somebody presses «Svar» / «Jeg er med» on a festival link.
 * - register: not signed in and not answered yet; open link: not on the plan with this browser's secret; personal link:
 *   still invited or opened. Asked for the binding answer (`asked`), what they said earlier doesn't count. Unless they chose to go on as a guest for this invitation.
 * - join: signed in, not on an open plan yet: joined without asking.
 * - go: nothing to decide here.
 */
export function wayIn(p: {
  festival: boolean;
  signedIn: boolean;
  personal: boolean;
  /** My answer so far. */
  status?: string | null;
  /** Open link: I am on the plan (my answer exists). */
  onPlan: boolean;
  /** I chose «Fortsett uten profil» for this invitation. */
  wentOn: boolean;
  /** The sign-up is out, and my yes or no to it is what waits. */
  asked?: boolean;
}): WayIn {
  if (!p.festival || p.wentOn) return 'go';
  if (p.asked && !p.signedIn) return 'register';
  if (p.status && ANSWERED.includes(p.status)) return 'go';
  if (p.signedIn) return !p.personal && !p.onPlan ? 'join' : 'go';
  if (p.personal) return !p.status || p.status === 'invited' || p.status === 'opened' ? 'register' : 'go';
  return p.onPlan ? 'go' : 'register';
}

const key = (token: string) => `guestOn:${token}`;

/** Chose «Fortsett uten profil» for this invitation in this tab: kept through a reload, gone when the tab is closed. */
export function wentOnAsGuest(token: string): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage?.getItem(key(token)) === '1';
  } catch {
    return false;
  }
}

export function setWentOnAsGuest(token: string) {
  try {
    if (typeof window !== 'undefined') window.sessionStorage?.setItem(key(token), '1');
  } catch {}
}

/** A username from the name, and a number on the end when it is taken (attempt 1, 2 …). Never more than 24 characters. */
export function usernameWithSuffix(base: string, attempt: number): string {
  const clean = base.replace(/[^a-z0-9_.]/g, '').slice(0, 24) || 'gjest';
  if (attempt <= 0) return clean.length >= 3 ? clean : `${clean}gjest`.slice(0, 24);
  const tail = `${attempt + 1}${Math.floor(Math.random() * 90 + 10)}`;
  return `${clean.slice(0, 24 - tail.length)}${tail}`;
}
