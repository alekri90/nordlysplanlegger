// Sending to Expo, with a few more tries when the failure is the kind that goes away on its own.
// No Deno or Supabase here (fetch and sleep are passed in), so the Node tests can run it
// (src/lib/__tests__/pushRetry.test.ts).
//
// What is tried again, and nothing else:
//   - the request failed before Expo answered (network, timeout), or Expo answered 429 or 5xx: nothing was
//     sent, so the same messages go out again;
//   - a single phone's ticket says MessageRateExceeded: only that phone is tried again.
// A phone that is gone (DeviceNotRegistered), a refused request (4xx) or any other ticket error is final,
// and a phone Expo already accepted is never sent to twice.
// One real risk: a request that timed out on our side may still have been taken by Expo, and then the
// second try delivers the same push twice. The text and the notification id are the same both times, and
// a cancellation or a payment reminder that arrives twice is better than one that does not arrive.

import { readTickets, transientTicketIndexes, type TicketSummary } from './tickets.ts';

/** `null`: no answer from Expo at all. */
export type ExpoAnswer = { ok: boolean; status: number; body: unknown } | null;
export type Send = (messages: Array<{ to: string }>) => Promise<ExpoAnswer>;

export type SendSummary = TicketSummary & { attempts: number };

export const MAX_ATTEMPTS = 3;

/** Waits 1.5 s before the second try and 3 s before the third. */
export const retryDelayMs = (failedAttempts: number) => failedAttempts * 1500;

/** 429 and 5xx are Expo's way of saying «not now». Other 4xx mean the request itself is wrong. */
export const retryableStatus = (status: number) => status === 429 || status >= 500;

export async function sendWithRetry(
  messages: Array<{ to: string }>,
  send: Send,
  sleep: (ms: number) => Promise<void>,
  maxAttempts: number = MAX_ATTEMPTS,
): Promise<SendSummary> {
  let pending = messages.map((_, i) => i);
  let accepted = 0;
  const stale: string[] = [];
  const errors: string[] = [];
  let attempts = 0;

  while (pending.length && attempts < maxAttempts) {
    if (attempts > 0) await sleep(retryDelayMs(attempts));
    attempts++;
    const last = attempts >= maxAttempts;
    const batch = pending.map((i) => messages[i]);

    let answer: ExpoAnswer;
    try {
      answer = await send(batch);
    } catch {
      answer = null;
    }

    if (answer === null || retryableStatus(answer.status)) {
      if (last) errors.push(answer === null ? 'expo_unreachable' : `http_${answer.status}`);
      continue; // the same messages go again
    }

    const tickets = readTickets(answer.ok, answer.body, batch.map((m) => m.to));
    accepted += tickets.accepted;
    stale.push(...tickets.stale);
    const again = last ? [] : transientTicketIndexes(answer.ok, answer.body);
    // The failures that are about to be tried again are not reported unless the last try fails too.
    let skip = again.length;
    for (const code of tickets.errors) {
      if (skip > 0 && code === 'MessageRateExceeded') skip--;
      else errors.push(code);
    }
    pending = again.map((k) => pending[k]);
  }

  return { accepted, stale, errors, attempts };
}

/**
 * Answers with `fallback` if `work` takes longer than `ms`; `work` itself is not stopped. The Database
 * Webhook that calls push-dispatch gives up after 5 s, so the answer goes out in time while the sending
 * (and its retries) carries on in the background (EdgeRuntime.waitUntil in index.ts).
 */
export function replyWithin<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
