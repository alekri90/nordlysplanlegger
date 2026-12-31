import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlannerEvent } from '../../data/types.ts';
import { startOf } from '../festivalShow.ts';
import { LIVE_LEAD, liveCandidate, liveKey, liveProps } from '../liveActivity.ts';

/** A moment in local time, like on the phone. */
const at = (iso: string, h = 12, m = 0) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setHours(h, m, 0, 0);
  return d.getTime();
};

const event = (id: string, date: string | null, over: Partial<PlannerEvent> = {}): PlannerEvent =>
  ({
    id,
    title: `Plan ${id}`,
    status: date ? 'confirmed' : 'polling',
    selectedDate: date,
    startTime: '18:00:00',
    createdAt: '2026-12-01T10:00:00Z',
    coverImageUrl: `https://images.unsplash.com/photo-${id}?w=1200&q=80`,
    location: { name: 'Hos Marius' },
    members: [
      { userId: 'org', role: 'organizer', status: 'attending' },
      { userId: 'me', role: 'guest', status: 'attending' },
      { userId: 'b', role: 'guest', status: 'invited' },
    ],
    ...over,
  }) as unknown as PlannerEvent;

describe('Live Activity on the day', () => {
  const day = '2026-12-12';

  it('comes up six hours before and stays three hours after the start', () => {
    const e = event('a', day);
    assert.equal(startOf(e), at(day, 18));
    assert.equal(liveCandidate([e], 'me', at(day, 11, 59)), null);
    assert.equal(liveCandidate([e], 'me', at(day, 12)), e);
    assert.equal(liveCandidate([e], 'me', at(day, 20, 59)), e);
    assert.equal(liveCandidate([e], 'me', at(day, 21)), null);
    assert.equal(LIVE_LEAD, 6 * 3600_000);
  });

  it('only plans that are yours, dated, with a time', () => {
    const now = at(day, 15);
    assert.equal(liveCandidate([event('a', day)], 'b', now), null, 'not answered');
    assert.equal(liveCandidate([event('a', day)], 'org', now)?.id, 'a', 'the organizer');
    assert.equal(liveCandidate([event('a', day, { startTime: null })], 'me', now), null, 'no time');
    assert.equal(liveCandidate([event('a', day, { status: 'cancelled' })], 'me', now), null, 'cancelled');
    assert.equal(liveCandidate([event('a', null)], 'me', now), null, 'no date');
  });

  it('the soonest of two', () => {
    const later = event('later', day, { startTime: '20:00:00' });
    const sooner = event('sooner', day, { startTime: '17:00:00' });
    assert.equal(liveCandidate([later, sooner], 'me', at(day, 15))?.id, 'sooner');
  });

  it('what it shows', () => {
    const p = liveProps(event('a', day), at(day, 15));
    assert.equal(p.title, 'Plan a');
    assert.equal(p.time, 'kl. 18:00');
    assert.equal(p.detail, 'Hos Marius');
    assert.equal(p.coming, '2 kommer');
    assert.equal(p.from, at(day, 15));
    assert.equal(p.start, at(day, 18));
    assert.match(p.image ?? '', /w=480&.*max-h=480/);
    assert.equal(liveProps(event('a', day, { activityTheme: 'Nordlys' }), at(day, 15)).detail, 'Tema: Nordlys');
    // Started after the start: the timer has nothing left.
    assert.equal(liveProps(event('a', day), at(day, 19)).from, at(day, 18));
  });

  it('opening the app again changes nothing; a new time does', () => {
    const e = event('a', day);
    assert.equal(liveKey(liveProps(e, at(day, 13))), liveKey(liveProps(e, at(day, 16))));
    assert.notEqual(liveKey(liveProps(e, at(day, 13))), liveKey(liveProps(event('a', day, { startTime: '19:00:00' }), at(day, 13))));
  });
});
