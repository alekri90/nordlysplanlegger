// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MAX_ATTEMPTS, replyWithin, retryableStatus, retryDelayMs, sendWithRetry, type ExpoAnswer } from '../../../supabase/functions/push-dispatch/retry.ts';
import { transientTicketIndexes } from '../../../supabase/functions/push-dispatch/tickets.ts';

const msgs = (n: number) => Array.from({ length: n }, (_, i) => ({ to: `ExponentPushToken[${'abc'[i]}]` }));
const ok = (n: number): ExpoAnswer => ({ ok: true, status: 200, body: { data: Array.from({ length: n }, () => ({ status: 'ok' })) } });
const tickets = (...t: Array<'ok' | string>): ExpoAnswer => ({ ok: true, status: 200, body: { data: t.map((x) => (x === 'ok' ? { status: 'ok' } : { status: 'error', details: { error: x } })) } });

/** A fake Expo: gives the answers in order, and remembers what it was asked and how long we waited. */
function fake(...answers: Array<ExpoAnswer | Error>) {
  const asked: string[][] = [];
  const waited: number[] = [];
  return {
    asked,
    waited,
    send: async (batch: Array<{ to: string }>) => {
      asked.push(batch.map((m) => m.to));
      const a = answers.shift();
      if (a === undefined) throw new Error('more calls than answers');
      if (a instanceof Error) throw a;
      return a;
    },
    sleep: async (ms: number) => {
      waited.push(ms);
    },
  };
}

describe('push retry: what is tried again', () => {
  it('only a busy Expo: 429 and 5xx', () => {
    for (const s of [429, 500, 502, 503, 504]) assert.equal(retryableStatus(s), true, String(s));
    for (const s of [200, 400, 401, 403, 404, 413]) assert.equal(retryableStatus(s), false, String(s));
  });

  it('only a rate-limited phone', () => {
    assert.deepEqual(transientTicketIndexes(true, { data: [{ status: 'ok' }, { status: 'error', details: { error: 'MessageRateExceeded' } }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] }), [1]);
    assert.deepEqual(transientTicketIndexes(false, { data: [{ status: 'error', details: { error: 'MessageRateExceeded' } }] }), []);
    assert.deepEqual(transientTicketIndexes(true, null), []);
  });

  it('waits longer each time', () => {
    assert.deepEqual([1, 2].map(retryDelayMs), [1500, 3000]);
  });
});

describe('push retry: sending', () => {
  it('works the first time: one try, no waiting', async () => {
    const f = fake(ok(2));
    assert.deepEqual(await sendWithRetry(msgs(2), f.send, f.sleep), { accepted: 2, stale: [], errors: [], attempts: 1 });
    assert.deepEqual(f.waited, []);
  });

  it('a busy Expo (503) and then fine: accepted, nothing reported, one wait', async () => {
    const f = fake({ ok: false, status: 503, body: null }, ok(2));
    assert.deepEqual(await sendWithRetry(msgs(2), f.send, f.sleep), { accepted: 2, stale: [], errors: [], attempts: 2 });
    assert.deepEqual(f.asked, [['ExponentPushToken[a]', 'ExponentPushToken[b]'], ['ExponentPushToken[a]', 'ExponentPushToken[b]']], 'the same messages go again');
    assert.deepEqual(f.waited, [1500]);
  });

  it('no answer at all (network, timeout) and then fine', async () => {
    const f = fake(new Error('network down'), ok(1));
    assert.deepEqual(await sendWithRetry(msgs(1), f.send, f.sleep), { accepted: 1, stale: [], errors: [], attempts: 2 });
  });

  it('a send that answers null counts as no answer', async () => {
    const f = fake(null, null, ok(1));
    assert.equal((await sendWithRetry(msgs(1), f.send, f.sleep)).accepted, 1);
  });

  it('keeps failing: gives up after three tries with the reason, and nothing is accepted', async () => {
    const f = fake({ ok: false, status: 503, body: null }, { ok: false, status: 502, body: null }, { ok: false, status: 503, body: null });
    assert.deepEqual(await sendWithRetry(msgs(1), f.send, f.sleep), { accepted: 0, stale: [], errors: ['http_503'], attempts: MAX_ATTEMPTS });
    assert.deepEqual(f.waited, [1500, 3000]);
  });

  it('never reaches Expo: says so', async () => {
    const f = fake(new Error('x'), new Error('x'), new Error('x'));
    assert.deepEqual(await sendWithRetry(msgs(1), f.send, f.sleep), { accepted: 0, stale: [], errors: ['expo_unreachable'], attempts: 3 });
  });

  it('a refused request (400) is final: one try', async () => {
    const f = fake({ ok: false, status: 400, body: { errors: [{ code: 'VALIDATION_ERROR' }] } });
    assert.deepEqual(await sendWithRetry(msgs(1), f.send, f.sleep), { accepted: 0, stale: [], errors: ['VALIDATION_ERROR'], attempts: 1 });
    assert.deepEqual(f.waited, []);
  });

  it('a phone that is gone is removed and not tried again; the other is accepted', async () => {
    const f = fake(tickets('DeviceNotRegistered', 'ok'));
    assert.deepEqual(await sendWithRetry(msgs(2), f.send, f.sleep), { accepted: 1, stale: ['ExponentPushToken[a]'], errors: ['DeviceNotRegistered'], attempts: 1 });
  });

  it('a rate-limited phone is tried again alone, and the accepted phone is not sent to twice', async () => {
    const f = fake(tickets('ok', 'MessageRateExceeded', 'ok'), tickets('ok'));
    assert.deepEqual(await sendWithRetry(msgs(3), f.send, f.sleep), { accepted: 3, stale: [], errors: [], attempts: 2 });
    assert.deepEqual(f.asked, [['ExponentPushToken[a]', 'ExponentPushToken[b]', 'ExponentPushToken[c]'], ['ExponentPushToken[b]']]);
  });

  it('still rate-limited on the last try: reported once, and the rest stays accepted', async () => {
    const f = fake(tickets('ok', 'MessageRateExceeded'), tickets('MessageRateExceeded'), tickets('MessageRateExceeded'));
    assert.deepEqual(await sendWithRetry(msgs(2), f.send, f.sleep), { accepted: 1, stale: [], errors: ['MessageRateExceeded'], attempts: 3 });
    assert.deepEqual(f.asked.map((a) => a.length), [2, 1, 1]);
  });

  it('a mix: one phone gone, one rate-limited and then fine', async () => {
    const f = fake(tickets('DeviceNotRegistered', 'MessageRateExceeded'), tickets('ok'));
    assert.deepEqual(await sendWithRetry(msgs(2), f.send, f.sleep), { accepted: 1, stale: ['ExponentPushToken[a]'], errors: ['DeviceNotRegistered'], attempts: 2 });
    assert.deepEqual(f.asked[1], ['ExponentPushToken[b]']);
  });

  it('a 503 after a partial success tries only what is left', async () => {
    const f = fake(tickets('ok', 'MessageRateExceeded'), { ok: false, status: 503, body: null }, tickets('ok'));
    const r = await sendWithRetry(msgs(2), f.send, f.sleep);
    assert.deepEqual(r, { accepted: 2, stale: [], errors: [], attempts: 3 });
    assert.deepEqual(f.asked.map((a) => a.length), [2, 1, 1]);
  });

  it('nothing to send is nothing sent', async () => {
    const f = fake();
    assert.deepEqual(await sendWithRetry([], f.send, f.sleep), { accepted: 0, stale: [], errors: [], attempts: 0 });
  });
});

describe('push retry: answering the webhook in time', () => {
  const later = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

  it('answers with the real result when the work is quick', async () => {
    assert.equal(await replyWithin(later(5, 'done'), 200, 'continuing'), 'done');
  });

  it('answers with the fallback when the work is slow, and the work still finishes', async () => {
    let finished = false;
    const work = later(60, 'done').then((v) => {
      finished = true;
      return v;
    });
    assert.equal(await replyWithin(work, 10, 'continuing'), 'continuing');
    assert.equal(finished, false, 'still going when we answered');
    assert.equal(await work, 'done');
    assert.equal(finished, true);
  });

  it('passes on a failure that comes before the deadline', async () => {
    await assert.rejects(replyWithin(Promise.reject(new Error('db down')), 200, 'continuing'), /db down/);
  });
});
