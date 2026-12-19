// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { readTickets } from '../../../supabase/functions/push-dispatch/tickets.ts';

const tokens = ['ExponentPushToken[a]', 'ExponentPushToken[b]'];

describe('push tickets: a notification counts as pushed only when Expo took it', () => {
  it('both phones accepted', () => {
    assert.deepEqual(readTickets(true, { data: [{ status: 'ok', id: '1' }, { status: 'ok', id: '2' }] }, tokens), { accepted: 2, stale: [], errors: [] });
  });

  it('one phone gone: its token is removed, the push still counts for the other', () => {
    const r = readTickets(true, { data: [{ status: 'error', message: 'ExponentPushToken[a] is not registered', details: { error: 'DeviceNotRegistered' } }, { status: 'ok' }] }, tokens);
    assert.deepEqual(r, { accepted: 1, stale: ['ExponentPushToken[a]'], errors: ['DeviceNotRegistered'] });
  });

  it('every ticket an error: nothing accepted, and the reason is the code, never the token', () => {
    const r = readTickets(true, { data: [{ status: 'error', details: { error: 'MessageRateExceeded' } }, { status: 'error', details: { error: 'InvalidCredentials' } }] }, tokens);
    assert.equal(r.accepted, 0);
    assert.deepEqual(r.stale, []);
    assert.deepEqual(r.errors, ['MessageRateExceeded', 'InvalidCredentials']);
    assert.ok(!r.errors.join().includes('ExponentPushToken'));
  });

  it('a refused request (HTTP error with errors) accepts nothing', () => {
    assert.deepEqual(readTickets(false, { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', message: '…' }] }, tokens), { accepted: 0, stale: [], errors: ['PUSH_TOO_MANY_EXPERIENCE_IDS'] });
    assert.deepEqual(readTickets(false, null, tokens), { accepted: 0, stale: [], errors: ['http_error'] });
  });

  it('a 200 without tickets, or with data that is not a list, accepts nothing', () => {
    assert.deepEqual(readTickets(true, {}, tokens), { accepted: 0, stale: [], errors: ['no_tickets'] });
    assert.deepEqual(readTickets(true, { data: { status: 'ok' } }, tokens), { accepted: 0, stale: [], errors: ['no_tickets'] });
  });

  it('an error ticket without details still counts as an error', () => {
    assert.deepEqual(readTickets(true, { data: [{ status: 'error' }] }, tokens.slice(0, 1)), { accepted: 0, stale: [], errors: ['unknown'] });
  });
});
