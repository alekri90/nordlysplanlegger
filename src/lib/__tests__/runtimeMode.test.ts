// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { pickRuntimeMode } from '../runtimeMode.ts';

const live = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' };
const none = { supabaseUrl: '', supabaseAnonKey: '' };

describe('runtime mode: demo data only when asked for', () => {
  it('a release build with Supabase is live', () => {
    assert.equal(pickRuntimeMode({ ...live, demoFlag: undefined, dev: false }), 'live');
    assert.equal(pickRuntimeMode({ ...live, demoFlag: '', dev: true }), 'live');
  });

  it('a release build without Supabase stops instead of showing demo data', () => {
    assert.equal(pickRuntimeMode({ ...none, demoFlag: undefined, dev: false }), 'missing');
    assert.equal(pickRuntimeMode({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: '', demoFlag: undefined, dev: false }), 'missing', 'the key alone is not enough');
    assert.equal(pickRuntimeMode({ supabaseUrl: '', supabaseAnonKey: 'anon', demoFlag: '0', dev: false }), 'missing', 'only 1 asks for demo');
  });

  it('developing without Supabase uses demo data', () => {
    assert.equal(pickRuntimeMode({ ...none, demoFlag: undefined, dev: true }), 'demo');
  });

  it('the demo flag always wins, also in a release build', () => {
    assert.equal(pickRuntimeMode({ ...none, demoFlag: '1', dev: false }), 'demo');
    assert.equal(pickRuntimeMode({ ...live, demoFlag: '1', dev: false }), 'demo');
  });
});
