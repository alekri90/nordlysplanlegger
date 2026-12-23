import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';

import { friendlyError } from '../../data/supabase/errors.ts';
import { isNetworkMessage, isNoNetwork, NO_NETWORK } from '../network.ts';

describe('no answer from the server', () => {
  it('whatever the app, a browser or a broken gateway calls it, it reads the same', () => {
    for (const m of [
      'TypeError: Network request failed', 'Network request failed', 'TypeError: Failed to fetch', 'TypeError: Load failed', 'Load failed',
      'NetworkError when attempting to fetch resource.', 'The Internet connection appears to be offline.', 'The request timed out.', 'AbortError: Aborted',
      '<html><head><title>502 Bad Gateway</title></head></html>', 'Service Unavailable', 'HTTP 503', '{}', 'The network connection was lost.',
    ]) {
      assert.equal(friendlyError(m), NO_NETWORK, m);
    }
    assert.ok(isNoNetwork(new Error(NO_NETWORK)));
    assert.ok(!isNoNetwork(new Error('Fant ikke ferien')));
  });

  it('is never taken for an error of our own', () => {
    const own = new Set<string>();
    const dir = new URL('../../../supabase/migrations/', import.meta.url);
    for (const f of readdirSync(dir)) for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/raise exception '([^']+)'/g)) own.add(m[1]);
    assert.ok(own.size > 40);
    for (const m of own) assert.ok(!isNetworkMessage(m), m);
  });
});
