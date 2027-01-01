// The first time a store build is opened it runs the app as it was when the build was made. Somebody new signs up right then,
// so it looks for what has come since before it shows anything. Rules only: what it needs from the phone is passed in.

/** The longest the first start waits. An update is about 3 MB. */
export const FIRST_START_MS = 6_000;
/** After asking for a restart: if the app is still here by then, it goes on as it is. */
export const RESTART_MS = 4_000;

export type FirstStart = {
  /** The build that is running. */
  build: string;
  /** The build that last did this. */
  done: () => Promise<string | null>;
  setDone: (build: string) => Promise<void>;
  /** Downloads what is newer. True when there is something to start again with. */
  fetchNewest: () => Promise<boolean>;
  /** Opened from a notification: what was tapped doesn't survive a restart (a link does). */
  fromNotification: () => boolean;
  restart: () => Promise<void>;
  wait: (ms: number) => Promise<void>;
};

/** Resolves when the app can be shown. Never rejects, restarts at most once per build, and never once the wait is over. */
export async function firstStart(p: FirstStart): Promise<'known' | 'newest' | 'later' | 'failed' | 'restarted'> {
  try {
    if ((await p.done()) === p.build) return 'known';
    const found = await Promise.race([p.fetchNewest().then((newer) => (newer ? 'newer' : 'newest')), p.wait(FIRST_START_MS).then(() => 'later' as const)]);
    // Saved before the restart: should the newer one fail and the phone fall back to this build, it doesn't try again and again.
    await p.setDone(p.build);
    if (found !== 'newer') return found as 'newest' | 'later';
    if (p.fromNotification()) return 'later';
    await p.restart();
    await p.wait(RESTART_MS);
    return 'restarted';
  } catch {
    // No network: as it was built, and it looks again next time.
    return 'failed';
  }
}
