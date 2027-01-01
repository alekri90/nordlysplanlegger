import { useEffect } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { repo } from '@/data';
import { queryClient } from '@/data/queryClient';
import type { Profile } from '@/data/types';
import { isNoNetwork } from '@/lib/network';
import { useChatOutbox } from './chatOutbox';
import { keepLastProfile, loadLastProfile } from './lastProfile';

type SessionState = {
  status: 'loading' | 'signedOut' | 'signedIn';
  profile: Profile | null;
  /** At the start: the server doesn't answer, and this phone doesn't remember anyone. Still `loading`. */
  unreachable: boolean;
  setProfile: (p: Profile | null) => void;
};

/** Counts sign-ins, sign-outs and changes to the profile, so an older answer doesn't undo a newer one. */
let changes = 0;

export const useSession = create<SessionState>((set) => ({
  status: 'loading',
  profile: null,
  unreachable: false,
  setProfile: (profile) => {
    changes += 1;
    keepLastProfile(profile);
    // The next one on this phone never sees what this one had loaded.
    const before = useSession.getState().profile?.id;
    if (before && before !== profile?.id) {
      queryClient.clear();
      useChatOutbox.getState().clear();
    }
    set({ profile, status: profile ? 'signedIn' : 'signedOut', unreachable: false });
  },
}));

/** Asks who is signed in. False when there was no answer: whoever is signed in, still is. */
async function askWhoItIs(): Promise<boolean> {
  const before = changes;
  try {
    const me = await repo.getMe();
    const now = useSession.getState();
    if (changes === before && (now.status === 'loading' || JSON.stringify(me) !== JSON.stringify(now.profile))) now.setProfile(me);
    return true;
  } catch {
    return false;
  }
}

/** Without an answer (no network, or a slow one): the one who used the app last, so it opens all the same. */
async function goOnWithout(final: boolean) {
  const last = await loadLastProfile();
  if (useSession.getState().status !== 'loading') return;
  if (last) useSession.setState({ profile: last, status: 'signedIn', unreachable: false });
  else if (final) useSession.setState({ unreachable: true });
}

const PATIENCE = 2500;
const AGAIN = 6000;
const AGAIN_AT_MOST = 60_000;

/** What is on screen and couldn't be loaded for want of a network. */
const failed = () => queryClient.getQueryCache().findAll({ type: 'active', predicate: (q) => q.state.status === 'error' && isNoNetwork(q.state.error) });

/** «Prøv igjen», and what happens by itself: ask, and when there is an answer, load what is missing. */
export async function tryAgain(): Promise<boolean> {
  if (!(await askWhoItIs())) return false;
  const missing = new Set(failed());
  await queryClient.refetchQueries({ predicate: (q) => missing.has(q) });
  return true;
}

/** Mount once at the root: loads the session, keeps it in sync with auth changes, and comes back when the network does. */
export function useSessionBootstrap() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const slow = setTimeout(() => void goOnWithout(false), PATIENCE);
    let pause = AGAIN;
    // The phone doesn't tell us when the network is back, so we ask now and then while something is missing: more and more
    // seldom, and never while the app is away.
    const missing = () => useSession.getState().unreachable || failed().length > 0;
    const plan = () => {
      if (timer || AppState.currentState === 'background') return;
      if (missing()) timer = setTimeout(again, pause);
      else pause = AGAIN;
    };
    const again = async () => {
      timer = null;
      pause = Math.min(AGAIN_AT_MOST, pause * 1.5);
      if (AppState.currentState !== 'background') await tryAgain();
      plan();
    };
    const back = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      pause = AGAIN;
      plan();
    });
    askWhoItIs().then(async (ok) => {
      clearTimeout(slow);
      if (!ok) await goOnWithout(true);
      plan();
    });
    const unsubscribe = repo.onAuthChange((p) => useSession.getState().setProfile(p));
    const unwatch = queryClient.getQueryCache().subscribe(plan);
    return () => {
      clearTimeout(slow);
      if (timer) clearTimeout(timer);
      back.remove();
      unsubscribe();
      unwatch();
    };
  }, []);
}

export const useMe = () => useSession((s) => s.profile);
export const useIsSignedIn = () => useSession((s) => s.status === 'signedIn');
/** Signed in, and past «Velkommen» for a new account: the name on the invitation is their own. */
export const useIsSetUp = () => useSession((s) => s.status === 'signedIn' && !!s.profile?.onboarded);
/** Premium is prepared but never gates planning features. */
export const usePlan = () => {
  const tier = useSession((s) => s.profile?.tier ?? 'free');
  return { tier, isPlus: tier === 'plus' };
};
