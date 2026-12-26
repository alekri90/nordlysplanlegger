import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { biggestDrop, nextPlan, planStepOf, reached, resumedAt } from '../planSteps.ts';

describe('how far a plan gets', () => {
  beforeEach(nextPlan);

  it('every page on the way belongs to a step, and pages beside it to none', () => {
    assert.equal(planStepOf('/create'), 'what');
    for (const p of ['when', 'dates', 'fixed', 'spontaneous', 'trip', 'festival', 'role', 'places', 'details']) assert.equal(planStepOf(`/create/${p}`), 'when', p);
    for (const p of ['who', 'clear']) assert.equal(planStepOf(`/create/${p}`), 'who', p);
    for (const p of ['/create/sent', '/create/preview', '/create/inspiration', '/auth', '/event/1']) assert.equal(planStepOf(p), null, p);
  });

  it('counts each step once per plan, with those that were jumped over', () => {
    assert.deepEqual(reached('what'), ['what']);
    assert.deepEqual(reached('what'), []);
    assert.deepEqual(reached('who'), ['when', 'who']);
    assert.deepEqual(reached('sign_in'), ['sign_in']);
    assert.deepEqual(reached('sent'), ['sent']);
    nextPlan();
    assert.deepEqual(reached('sent'), ['what', 'when', 'who', 'sent']);
  });

  it('a plan taken up again counts only what is new', () => {
    resumedAt('when');
    assert.deepEqual(reached('when'), []);
    assert.deepEqual(reached('who'), ['who']);
  });

  it('says where most gave up, once there is something to say', () => {
    assert.equal(biggestDrop({ what: 9, when: 1, who: 1, sign_in: 0, sent: 1 }), null);
    assert.deepEqual(biggestDrop({ what: 40, when: 30, who: 12, sign_in: 9, sent: 10 }), { from: 'when', lost: 18 });
    assert.equal(biggestDrop({ what: 10, when: 10, who: 10, sign_in: 0, sent: 11 }), null);
  });
});
