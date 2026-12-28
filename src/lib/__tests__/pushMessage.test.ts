// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { appMessage, takesBadge } from '../../../supabase/functions/push-dispatch/message.ts';

const n = { id: 'n1', title: 'Du er invitert', body: 'Bowling fredag', data: { url: '/i/abc' } };
const phone = (over = {}) => ({ token: 'ExponentPushToken[a]', platform: 'ios', keeps_badge: true, ...over });

describe('the push one phone gets', () => {
  it('brings the number to an iPhone whose app takes it away again', () => {
    assert.equal(appMessage(n, phone(), 2).badge, 2);
  });

  it('never brings a number to an older app or to Android', () => {
    for (const p of [phone({ keeps_badge: false }), phone({ platform: 'android' }), phone({ platform: 'android', keeps_badge: false })]) {
      assert.equal(takesBadge(p), false);
      assert.ok(!('badge' in appMessage(n, p, 2)));
    }
  });

  it('leaves the icon alone when none wait, and when it could not be counted', () => {
    for (const waiting of [0, null]) assert.ok(!('badge' in appMessage(n, phone(), waiting)), String(waiting));
  });

  it('is otherwise as before', () => {
    assert.deepEqual(appMessage(n, phone({ keeps_badge: false }), null), {
      to: 'ExponentPushToken[a]',
      title: 'Du er invitert',
      body: 'Bowling fredag',
      sound: 'default',
      data: { url: '/i/abc', notificationId: 'n1' },
      channelId: 'default',
    });
    const now = appMessage({ ...n, body: null, data: { spontaneous: true } }, phone(), 1);
    assert.deepEqual([now.body, now.channelId, now.priority, now.interruptionLevel, now.badge], [undefined, 'spontant', 'high', 'time-sensitive', 1]);
  });
});
