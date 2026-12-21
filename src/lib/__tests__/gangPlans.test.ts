// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Group, PlannerEvent } from '../../data/types';
import { includesGang, withGangPlans } from '../gangPlans.ts';

const NOW = '2026-12-21';

// A gang of five: four with an account and one guest without.
const gang = (over: Partial<Group> = {}): Group =>
  ({
    id: 'gang-1',
    name: 'Fredagsgjengen',
    members: ['me', 'u-ola', 'u-kari', 'u-per', 'guest-liv'].map((id) => ({ id, name: id, isGuest: id.startsWith('guest-'), memberId: `m-${id}`, role: 'member' })),
    nextEvent: null,
    lastEvent: { id: 'old', title: 'Quiz', date: '2026-10-30', status: 'completed' },
    pastEvents: [],
    ...over,
  }) as unknown as Group;

const plan = (people: string[], over: Partial<PlannerEvent> = {}): PlannerEvent =>
  ({
    id: 'plan-1',
    title: 'Nyttårsfest',
    status: 'confirmed',
    groupId: null,
    selectedDate: '2026-12-31',
    members: [...people, 'u-someone-else', 'u-another'].map((id) => ({ id: `em-${id}`, person: { id, name: id }, status: 'attending' })),
    ...over,
  }) as unknown as PlannerEvent;

const everyone = ['me', 'u-ola', 'u-kari', 'u-per', 'guest-liv'];

describe('a plan most of the gang is in counts as the gang’s plan', () => {
  it('counts a plan with the whole gang that was not made from the gang', () => {
    const g = withGangPlans(gang(), [plan(everyone)], NOW);
    assert.deepEqual(g.nextEvent, { id: 'plan-1', title: 'Nyttårsfest', date: '2026-12-31', status: 'confirmed' });
  });

  it('needs a strict majority of the gang, at least two people', () => {
    assert.equal(includesGang(plan(['me', 'u-ola', 'u-kari']), gang()), true); // 3 of 5
    assert.equal(includesGang(plan(['me', 'u-ola']), gang()), false); // 2 of 5
    assert.equal(includesGang(plan(['u-ola']), gang()), false);
    const pair = gang({ members: gang().members.slice(0, 2) });
    assert.equal(includesGang(plan(['me', 'u-ola']), pair), true);
    assert.equal(includesGang(plan(['me']), pair), false);
    const alone = gang({ members: gang().members.slice(0, 1) });
    assert.equal(includesGang(plan(['me']), alone), false);
  });

  it('does not count people who said no', () => {
    const p = plan(everyone);
    for (const id of ['u-ola', 'u-kari', 'u-per']) p.members.find((m) => m.person.id === id)!.status = 'declined';
    assert.equal(includesGang(p, gang()), false); // 2 of 5 still in it
    assert.equal(withGangPlans(gang(), [p], NOW).nextEvent, null);
  });

  it('matches a guest without an account by the guest id', () => {
    assert.equal(includesGang(plan(['me', 'u-ola', 'guest-liv']), gang()), true);
  });

  it('leaves the gang unplanned for a plan with only one or two of them', () => {
    const g = withGangPlans(gang(), [plan(['me', 'u-ola'])], NOW);
    assert.equal(g.nextEvent, null);
  });

  it('does not count cancelled, finished or past plans as coming up', () => {
    for (const over of [{ status: 'cancelled' as const }, { status: 'completed' as const }, { selectedDate: '2026-12-20' }]) {
      assert.equal(withGangPlans(gang(), [plan(everyone, over)], NOW).nextEvent, null, JSON.stringify(over));
    }
  });

  it('counts a plan still finding its date', () => {
    const g = withGangPlans(gang(), [plan(everyone, { status: 'polling', selectedDate: null })], NOW);
    assert.equal(g.nextEvent?.status, 'polling');
  });

  it('picks the soonest plan, with undated plans last', () => {
    const plans = [
      plan(everyone, { id: 'later', selectedDate: '2027-02-01' }),
      plan(everyone, { id: 'undated', status: 'polling', selectedDate: null }),
      plan(everyone, { id: 'soon', selectedDate: '2026-12-31' }),
    ];
    assert.equal(withGangPlans(gang(), plans, NOW).nextEvent?.id, 'soon');
  });

  it('keeps a plan made from the gang as the next one', () => {
    const own = { id: 'own', title: 'Bowling', date: '2027-01-15', status: 'confirmed' as const };
    const g = withGangPlans(gang({ nextEvent: own }), [plan(everyone)], NOW);
    assert.equal(g.nextEvent, own);
  });

  it('moves «Sist» to a later finished plan the gang was in', () => {
    const g = withGangPlans(gang(), [plan(everyone, { id: 'met', status: 'completed', selectedDate: '2026-12-12' })], NOW);
    assert.equal(g.lastEvent?.id, 'met');
    assert.deepEqual(g.pastEvents.map((e) => e.id), ['met']);
    const withOwn = withGangPlans(gang({ pastEvents: [{ id: 'old', title: 'Quiz', date: '2026-10-30', status: 'completed' }] }), [plan(everyone, { id: 'met', status: 'completed', selectedDate: '2026-12-12' })], NOW);
    assert.deepEqual(withOwn.pastEvents.map((e) => e.id), ['met', 'old']);
    const older = withGangPlans(gang(), [plan(everyone, { id: 'met', status: 'completed', selectedDate: '2026-09-01' })], NOW);
    assert.equal(older.lastEvent?.id, 'old');
  });

  it('gives back the same gang when nothing changes', () => {
    const g = gang();
    assert.equal(withGangPlans(g, [plan(['me'])], NOW), g);
    assert.equal(withGangPlans(g, undefined, NOW), g);
    assert.equal(withGangPlans(g, [], NOW), g);
  });

  it('does not count a plan made from the gang twice', () => {
    const g = withGangPlans(gang(), [plan(everyone, { groupId: 'gang-1' })], NOW);
    assert.equal(g.nextEvent, null);
  });
});
