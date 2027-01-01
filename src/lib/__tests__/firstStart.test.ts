import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { FIRST_START_MS, firstStart, type FirstStart } from '../firstStart.ts';

/** A phone: what happened, in order. Time only passes when something waits for it. */
function phone(o: Partial<FirstStart> & { saved?: string | null; download?: 'newer' | 'none' | 'offline' | 'never' } = {}) {
  const log: string[] = [];
  let saved = o.saved ?? null;
  let finish: (newer: boolean) => void = () => {};
  const p: FirstStart = {
    build: 'build-37',
    done: async () => saved,
    setDone: async (b) => {
      saved = b;
      log.push('saved');
    },
    fetchNewest: () => {
      log.push('looked');
      if (o.download === 'offline') return Promise.reject(new Error('offline'));
      if (o.download === 'never') return new Promise((done) => (finish = done));
      return Promise.resolve(o.download === 'newer');
    },
    fromNotification: () => false,
    restart: async () => {
      log.push('restart');
    },
    wait: (ms) => (o.download === 'never' || ms !== FIRST_START_MS ? Promise.resolve() : new Promise(() => {})),
    ...o,
  };
  return { p, log, saved: () => saved, arrive: () => finish(true) };
}

describe('the first start of a store build', () => {
  test('something newer: saved first, then it starts again, once', async () => {
    const a = phone({ download: 'newer' });
    assert.equal(await firstStart(a.p), 'restarted');
    assert.deepEqual(a.log, ['looked', 'saved', 'restart']);
    // Back on the same build, because the newer one failed.
    assert.equal(await firstStart(a.p), 'known');
    assert.deepEqual(a.log, ['looked', 'saved', 'restart']);
  });
  test('nothing newer: straight in, and not asked again', async () => {
    const a = phone({ download: 'none' });
    assert.equal(await firstStart(a.p), 'newest');
    assert.deepEqual(a.log, ['looked', 'saved']);
    assert.equal(await firstStart(a.p), 'known');
  });
  test('a new build from the store looks again', async () => {
    assert.equal(await firstStart(phone({ saved: 'build-36', download: 'newer' }).p), 'restarted');
  });
  test('no network: straight in, and it looks the next time', async () => {
    const a = phone({ download: 'offline' });
    assert.equal(await firstStart(a.p), 'failed');
    assert.equal(a.saved(), null);
  });
  test('a slow one is let go, and never restarts somebody who has begun', async () => {
    const a = phone({ download: 'never' });
    assert.equal(await firstStart(a.p), 'later');
    a.arrive();
    await new Promise((done) => setTimeout(done, 5));
    assert.deepEqual(a.log, ['looked', 'saved']);
  });
  test('opened from a notification: no restart, it would be lost', async () => {
    const a = phone({ download: 'newer', fromNotification: () => true });
    await firstStart(a.p);
    assert.ok(!a.log.includes('restart'));
  });
  test('when it can\'t be saved it doesn\'t restart either, and a failed restart still lets them in', async () => {
    const full = phone({ download: 'newer', setDone: () => Promise.reject(new Error('full')) });
    assert.equal(await firstStart(full.p), 'failed');
    assert.ok(!full.log.includes('restart'));
    assert.equal(await firstStart(phone({ download: 'newer', restart: () => Promise.reject(new Error('no')) }).p), 'failed');
  });
});
