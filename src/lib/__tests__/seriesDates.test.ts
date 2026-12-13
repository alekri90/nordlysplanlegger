// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventSeriesInfo, PlannerEvent } from '../../data/types.ts';
import { seriesDatesAfter, seriesMonthDate, seriesNextDate, upcomingSeriesDates } from '../seriesDates.ts';

const ME = 'me';
const series = (over: Partial<EventSeriesInfo> = {}): EventSeriesInfo => ({
  id: 's1', unit: 'week', count: 1, dateMode: 'fixed', weekdays: [3], requiresConfirmation: false, confirmationLeadDays: 3, autoInviteGroup: true,
  status: 'active', organizerId: 'host', anchorDate: '2030-01-03', endDate: null, title: 'Padel', timeHint: 'exact', startTime: '18:00', locationName: 'Frogner', skips: [],
  ...over,
});
const round = (over: Partial<PlannerEvent> & { myStatus?: string } = {}): PlannerEvent => {
  const { myStatus = 'attending', ...rest } = over;
  return {
    id: 'ev1', title: 'Padel', status: 'confirmed', selectedDate: '2030-01-03', seriesPeriodStart: '2030-01-03', timeHint: 'exact', startTime: '18:00', coverImageUrl: 'x',
    organizer: { id: 'host', name: 'Siri' }, members: [{ id: 'm', userId: ME, role: 'guest', status: myStatus }], series: series(),
    ...rest,
  } as unknown as PlannerEvent;
};

describe('series dates (same rule as the server)', () => {
  it('month: first friday, last friday, the 5th means the last', () => {
    assert.equal(seriesMonthDate('2026-11-01', '2026-10-02'), '2026-11-06');
    assert.equal(seriesMonthDate('2026-11-01', '2026-10-30'), '2026-11-27');
    assert.equal(seriesMonthDate('2027-02-01', '2026-10-30'), '2027-02-26');
    assert.equal(seriesNextDate({ unit: 'month', count: 1, anchorDate: '2026-10-02' }, '2026-12-04'), '2027-01-01');
  });

  it('every other week, the end date, nothing before today, the horizon', () => {
    const s = { unit: 'week' as const, count: 2, anchorDate: '2030-01-03', endDate: '2030-03-01' };
    assert.deepEqual(seriesDatesAfter(s, '2030-01-03', '2030-01-20', '2030-12-31'), ['2030-01-31', '2030-02-14', '2030-02-28']);
    assert.deepEqual(seriesDatesAfter({ ...s, endDate: null }, '2030-01-03', '2030-01-01', '2030-02-01'), ['2030-01-17', '2030-01-31']);
  });

  it('who sees them: the organizer always (with skips), others only when they said «Kommer»', () => {
    const e = round({ series: series({ skips: ['2030-01-10'] }) });
    const guest = upcomingSeriesDates([e], ME, '2030-01-01', 30);
    assert.deepEqual(guest.map((d) => d.date), ['2030-01-17', '2030-01-24', '2030-01-31'], 'a cancelled date is gone for guests');
    assert.equal(guest[0].startTime, '18:00');
    assert.equal(guest[0].place, 'Frogner');
    assert.equal(upcomingSeriesDates([round({ myStatus: 'invited' })], ME, '2030-01-01', 30).length, 0);
    const host = upcomingSeriesDates([e], 'host', '2030-01-01', 30);
    assert.deepEqual(host.map((d) => [d.date, d.skipped]).slice(0, 2), [['2030-01-10', true], ['2030-01-17', false]]);
  });

  it('from the newest round, not for paused series or «finn dato hver gang»', () => {
    const older = round({ id: 'old', selectedDate: '2029-12-27', seriesPeriodStart: '2029-12-27', status: 'completed' });
    const ds = upcomingSeriesDates([older, round()], ME, '2030-01-01', 20);
    assert.deepEqual(ds.map((d) => [d.date, d.eventId]), [['2030-01-10', 'ev1'], ['2030-01-17', 'ev1']]);
    assert.equal(upcomingSeriesDates([round({ series: series({ status: 'paused' }) })], ME, '2030-01-01').length, 0);
    assert.equal(upcomingSeriesDates([round({ series: series({ dateMode: 'poll_each' }) })], ME, '2030-01-01').length, 0);
  });
});
