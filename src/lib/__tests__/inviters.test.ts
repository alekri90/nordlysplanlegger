import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventMember, PlannerEvent } from '../../data/types.ts';
import { hosts, invitedLine, inviters, withBringers } from '../inviters.ts';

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
const read = (e: PlannerEvent, me?: string) => Object.fromEntries([...inviters(e, me)].map(([id, x]) => [id, x.name]));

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

  it('whoever brings somebody along comes before whoever wrote it down, also without an account and when it is the organizer', () => {
    const ola = { ...m('o', 'Ola', 'org', false), broughtBy: 'm-a' };
    const siri = { ...m('s', 'Siri', 'org', false), broughtBy: 'm-u' };
    const per = { ...m('p', 'Per', 'org', false), broughtBy: 'm-org' };
    const e = plan(m('a', 'Maja Lie', 'org'), m('u', 'Ulrik', 'org', false), ola, siri, per);
    assert.deepEqual(read(e, 'org'), { 'm-o': 'Maja', 'm-s': 'Ulrik', 'm-p': 'deg' });
    assert.ok([...inviters(e).values()].every((x) => x.brought));
  });

  it('goes back to the inviter when the one who brought them is gone, and nobody came in with themselves', () => {
    const e = plan(m('a', 'Maja Lie', 'a'), { ...m('b', 'Ola', 'a', false), broughtBy: 'gone' });
    assert.deepEqual([...hosts(e)].map(([id, h]) => [id, h.member.id, h.brought]), [['m-b', 'm-a', false]]);
  });

  it('a festival says it with the sign-up', () => {
    const e = plan(m('a', 'Maja Lie', 'org'), m('b', 'Ola', 'org', false));
    const people = [{ memberId: 'm-a', host: 'm-a' }, { memberId: 'm-b', host: 'm-a' }, { memberId: null, host: 'm-a' }];
    assert.deepEqual(read(withBringers(e, people)), { 'm-b': 'Maja' });
    assert.equal(withBringers(e, null), e);
  });

  it('is one line', () => {
    assert.equal(invitedLine({ name: 'Maja', brought: false }), 'Invitert av Maja');
    assert.equal(invitedLine({ name: 'deg', brought: true }), 'Sammen med deg');
    assert.equal(invitedLine(undefined), null);
  });
});
