/** No answer from the server: no network, or the server is down. Runs in the Node tests, so nothing from React Native here. */
export const NO_NETWORK = 'Får ikke kontakt. Sjekk nettet og prøv igjen.';

/**
 * What fetch and supabase-js say when nothing came back: «Network request failed» (the app), «Failed to fetch» (Chrome),
 * «Load failed» (Safari), «NetworkError …» (Firefox), a time-out, or a server that answers with a web page or an error of its own.
 */
export function isNetworkMessage(message: string): boolean {
  // The database gave up on one question: it did answer.
  if (/canceling statement/i.test(message)) return false;
  return /network|failed to fetch|load failed|fetch failed|timed? ?out|timeout|aborted|connection (was )?(lost|closed|reset)|service unavailable|bad gateway|gateway time|internet|offline/i.test(message) || /^\s*</.test(message) || /^(HTTP 5\d\d|\{\})/.test(message);
}

export const isNoNetwork = (e: unknown): boolean => e instanceof Error && e.message === NO_NETWORK;
