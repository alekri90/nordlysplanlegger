// What Expo said about one send: which pushes it accepted, which tokens are gone, and why others failed.
// No Deno or Supabase here, so the Node tests can run it (src/lib/__tests__/pushTickets.test.ts).

export type PushTicket = { status?: string; id?: string; message?: string; details?: { error?: string } };

export type TicketSummary = {
  /** Pushes Expo took on. Only then is the notification marked as pushed. */
  accepted: number;
  /** Tokens Expo says are no longer registered: delete them. */
  stale: string[];
  /** Why the rest failed: Expo's error codes, never the tokens. */
  errors: string[];
};

/**
 * Reads Expo's answer to a list of messages. Tickets come back in the order the messages went out, so
 * ticket i belongs to tokens[i]. A refused request (HTTP error, `errors`, no `data`) counts as nothing
 * accepted, so the notification stays unmarked and shows up as not delivered.
 */
export function readTickets(httpOk: boolean, body: unknown, tokens: string[]): TicketSummary {
  const data = (body as { data?: unknown } | null)?.data;
  const tickets: PushTicket[] = httpOk && Array.isArray(data) ? data : [];
  const stale: string[] = [];
  const errors: string[] = [];
  let accepted = 0;
  tickets.forEach((t, i) => {
    if (t?.status === 'ok') {
      accepted++;
      return;
    }
    const code = t?.details?.error ?? 'unknown';
    errors.push(code);
    if (code === 'DeviceNotRegistered' && tokens[i]) stale.push(tokens[i]);
  });
  if (!tickets.length) {
    const reqErrors = (body as { errors?: Array<{ code?: string }> } | null)?.errors;
    errors.push(...(Array.isArray(reqErrors) && reqErrors.length ? reqErrors.map((e) => e?.code ?? 'request_error') : [httpOk ? 'no_tickets' : 'http_error']));
  }
  return { accepted, stale, errors };
}

/** Expo's own advice for these codes is to try again a little later. Every other ticket error is final. */
export const TRANSIENT_TICKET_ERRORS: readonly string[] = ['MessageRateExceeded'];

/** Which tickets (by position, same as the messages) failed in a way that is worth another try. */
export function transientTicketIndexes(httpOk: boolean, body: unknown): number[] {
  const data = (body as { data?: unknown } | null)?.data;
  if (!httpOk || !Array.isArray(data)) return [];
  const out: number[] = [];
  (data as PushTicket[]).forEach((t, i) => {
    if (t?.status !== 'ok' && TRANSIENT_TICKET_ERRORS.includes(t?.details?.error ?? '')) out.push(i);
  });
  return out;
}
