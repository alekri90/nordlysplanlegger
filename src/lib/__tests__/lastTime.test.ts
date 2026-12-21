// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { lastTimeLine, type LastTimeSource } from '../lastTime.ts';

const done = (over: Partial<LastTimeSource> = {}): LastTimeSource => ({
  title: 'Badstu med jentene',
  status: 'completed',
  selectedDate: '2026-12-12',
  location: { name: 'Sørenga sjøbad' },
  members: [{ status: 'attending' }, { status: 'attending' }, { status: 'declined' }, { status: 'invited' }],
  ...over,
});

describe('«Sist gang» on the group page', () => {
  it('says when, where and how many were there', () => {
    assert.deepEqual(lastTimeLine(done()), { title: 'Badstu med jentene', meta: '12. desember · Sørenga sjøbad · 2 var med' });
  });

  it('leaves out the place when there is none', () => {
    assert.equal(lastTimeLine(done({ location: null }))?.meta, '12. desember · 2 var med');
    assert.equal(lastTimeLine(done({ location: { name: '' } }))?.meta, '12. desember · 2 var med');
  });

  it('is not shown for something that is not finished, has no date, or nobody came to', () => {
    assert.equal(lastTimeLine(null), null);
    assert.equal(lastTimeLine(undefined), null);
    assert.equal(lastTimeLine(done({ status: 'confirmed' })), null);
    assert.equal(lastTimeLine(done({ status: 'cancelled' })), null);
    assert.equal(lastTimeLine(done({ selectedDate: null })), null);
    assert.equal(lastTimeLine(done({ members: [{ status: 'declined' }] })), null);
  });
});
