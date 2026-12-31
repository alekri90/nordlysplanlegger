// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { countWaiting, waitsForAnswer } from '../waitingInvitations.ts';

type Plan = Parameters<typeof waitsForAnswer>[0];
const NOW = '2027-01-15';
const plan = (over: Partial<Plan> = {}, status: Plan['members'][number]['status'] = 'invited'): Plan => ({
  status: 'polling',
  activityType: null,
  selectedDate: null,
  endDate: null,
  members: [
    { userId: 'org', role: 'organizer', status: 'attending' },
    { userId: 'me', role: 'guest', status },
  ],
  ...over,
});
const waits = (p: Plan, who: string | undefined = 'me') => waitsForAnswer(p, who, NOW);

describe('invitations that wait for my answer', () => {
  it('waits until I have answered, also after I have looked at it', () => {
    assert.equal(waits(plan()), true);
    assert.equal(waits(plan({}, 'opened')), true);
    for (const answered of ['responded', 'attending', 'declined'] as const) assert.equal(waits(plan({}, answered)), false, answered);
  });

  it('too late to say yes: it still stands on Hjem, but not on the icon', () => {
    const closed = plan({ status: 'date_selected', selectedDate: '2027-01-30', signupUntil: '2027-01-14' });
    assert.deepEqual([waits(closed), countWaiting([closed, plan()], 'me', NOW)], [true, 1]);
  });

  it('is only for the one who is invited', () => {
    assert.equal(waits(plan(), 'org'), false);
    assert.equal(waits(plan(), 'someone'), false);
    assert.equal(waitsForAnswer(plan(), undefined, NOW), false);
  });

  it('stops when the plan is off or over', () => {
    assert.equal(waits(plan({ status: 'cancelled' })), false);
    assert.equal(waits(plan({ status: 'completed' })), false);
    assert.equal(waits(plan({ status: 'date_selected', selectedDate: NOW })), true, 'today is not over');
    assert.equal(waits(plan({ status: 'date_selected', selectedDate: '2027-01-14' })), false);
    assert.equal(waits(plan({ status: 'date_selected', activityType: 'festival', selectedDate: '2027-01-14', endDate: '2027-01-16' })), true, 'a festival lasts');
    assert.equal(waits(plan({ status: 'date_selected', activityType: 'quiz', selectedDate: '2027-01-14', endDate: '2027-01-16' })), false);
  });

  it('counts them', () => {
    assert.equal(countWaiting([], 'me', NOW), 0);
    assert.equal(countWaiting([plan(), plan({}, 'attending'), plan({}, 'opened')], 'me', NOW), 2);
  });
});
