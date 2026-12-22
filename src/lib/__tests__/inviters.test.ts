import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventMember, PlannerEvent } from '../../data/types.ts';
import { invitedLine, inviters } from '../inviters.ts';

const org = { id: 'org', name: 'Ingrid Berg' };
const m = (id: string, name: string, invitedBy: string | null, account = true): EventMember => ({
  id: `m-${id}`,
  person: { id, name },
  userId: account ? id : null,
  role: id === 'org' ? 'organizer' : 'guest',
  status: 'attending',
  unavailableOptionIds: [],
  invitedBy,
});
const plan = (...members: EventMember[]) => ({ organizer: org, members: [m('org', org.name, null), ...members] }) as unknown as PlannerEvent;
const read = (e: PlannerEvent, me?: string) => Object.fromEntries(inviters(e, me));

describe('who invited whom', () => {
  it('says nothing while the organizer has invited everyone', () => {
    assert.deepEqual(read(plan(m('a', 'Maja Lie', 'org'), m('b', 'Ola', 'org', false))), {});
  });

  it('says it for those somebody else has invited, also without an account', () => {
    const e = plan(m('a', 'Maja Lie', 'org'), m('b', 'Ola', 'a', false), m('c', 'Siri Dal', 'a'));
    assert.deepEqual(read(e), { 'm-b': 'Maja', 'm-c': 'Maja' });
    assert.deepEqual(read(e, 'a'), { 'm-b': 'deg', 'm-c': 'deg' });
    assert.deepEqual(read(e, 'org'), { 'm-b': 'Maja', 'm-c': 'Maja' });
  });

  it('leaves out what is not known: from before, or by someone who has left the plan', () => {
    const e = plan(m('a', 'Maja Lie', 'org'), m('b', 'Ola', 'a', false), m('c', 'Siri', null), m('d', 'Per', 'gone'));
    assert.deepEqual(read(e), { 'm-b': 'Maja' });
  });

  it('tells two with the same first name apart, and never puts a name on the organizer', () => {
    const e = plan(m('a', 'Maja Lie', 'org'), m('x', 'Maja Sund', 'org'), m('b', 'Ola', 'a', false), m('c', 'Siri', 'x'));
    assert.equal(read(e)['m-b'], 'Maja L.');
    assert.equal(read(e)['m-c'], 'Maja S.');
    assert.equal(read(e)['m-org'], undefined);
  });

  it('is one line', () => {
    assert.equal(invitedLine('Maja'), 'Invitert av Maja');
    assert.equal(invitedLine(undefined), null);
  });
});
