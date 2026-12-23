/** Tells the toast about something the user asked for that failed, for screens that don't say so themselves. */
type Listener = (message: string) => void;

let listener: Listener | null = null;

export function onSilentFailure(l: Listener) {
  listener = l;
  return () => {
    if (listener === l) listener = null;
  };
}

export const reportFailure = (e: unknown) => listener?.(e instanceof Error && e.message ? e.message : 'Noe gikk galt. Prøv igjen.');
