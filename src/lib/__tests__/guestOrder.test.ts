import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EventMember, PlannerEvent } from '../../data/types.ts';
import { canRename, foldAt, guestRows, type GuestRow } from '../guestOrder.ts';
import { hosts } from '../inviters.ts';

const m = (id: string, name: string, invitedBy: string | null = 'org', account = true): EventMember => ({
  id: `m-${id}`,
  person: { id, name },
  userId: account ? id : null,
  role: id === 'org' ? 'organizer' : 'guest',
  status: 'attending',
  unavailableOptionIds: [],
  invitedBy,
});
const org = m('org', 'Vilde Ås', null);
const rows = (members: EventMember[], part = members): GuestRow[] => guestRows(part, hosts({ organizer: org.person, members } as unknown as PlannerEvent));
const read = (r: GuestRow[]) => r.map((x) => `${x.under ? '- ' : ''}${x.member.person.name}`);

describe('the guest list in order', () => {
  it('the organizer first, then by name as in Norwegian', () => {
    assert.deepEqual(read(rows([m('1', 'Åse'), m('2', 'Øystein'), m('3', 'bjørn'), org, m('4', 'Ærlend'), m('5', 'Anna')])), ['Vilde Ås', 'Anna', 'bjørn', 'Ærlend', 'Øystein', 'Åse']);
  });

  it('a guest stands right below the participant who invited them, by name among themselves', () => {
    const all = [m('k', 'Kona', 't', false), m('a', 'Anna', 't'), m('t', 'Thea'), m('z', 'Oskar'), org, { ...m('f', 'Filip', 'org', false), broughtBy: 'm-z' }];
    assert.deepEqual(read(rows(all)), ['Vilde Ås', 'Oskar', '- Filip', 'Thea', '- Anna', '- Kona']);
  });

  it('whoever comes with the organizer stands below them', () => {
    assert.deepEqual(read(rows([m('a', 'Anna'), { ...m('p', 'Per', 'org', false), broughtBy: 'm-org' }, org])), ['Vilde Ås', '- Per', 'Anna']);
  });

  it('on their own by name when the one who invited them stands in another part', () => {
    const thea = m('t', 'Thea'), kona = m('k', 'Kona', 't', false), all = [org, thea, kona, m('o', 'Oskar')];
    assert.deepEqual(read(rows(all, all.filter((x) => x !== thea))), ['Vilde Ås', 'Kona', 'Oskar']);
  });

  it('invited by somebody who was invited: the whole chain below the first', () => {
    assert.deepEqual(read(rows([org, m('c', 'Anna', 'b'), m('b', 'Per', 'a'), m('a', 'Siri'), m('d', 'Tor', 'a')])), ['Vilde Ås', 'Siri', '- Per', '- Anna', '- Tor']);
  });

  it('everybody is there once, also when they have invited each other', () => {
    const all = [org, m('a', 'Anna', 'b'), m('b', 'Bo', 'a'), m('c', 'Cato', 'c'), m('d', 'Dina', 'a')];
    const r = rows(all);
    assert.deepEqual(read(r), ['Vilde Ås', 'Cato', 'Anna', '- Bo', '- Dina']);
    assert.equal(new Set(r.map((x) => x.member.id)).size, all.length);
  });

  it('two with the same name keep their order', () => {
    const all = [m('2', 'Anna'), m('1', 'Anna')];
    assert.deepEqual(rows(all).map((r) => r.member.id), rows([...all].reverse()).map((r) => r.member.id));
  });
});

describe('a long list is folded', () => {
  const list = (marks: string): GuestRow[] => [...marks].map((c, i) => ({ member: m(String(i), String(i)), under: c === '-' }));
  it('not before it is long, and not to hide just one', () => {
    assert.equal(foldAt(list('oooooo'), 6, 5), 6);
    assert.equal(foldAt(list('oooooooo'), 6, 5), 5);
  });
  it('never between somebody and those below them', () => {
    assert.equal(foldAt(list('oooo--ooo'), 6, 5), 6);
    assert.equal(foldAt(list('ooooo--ooo'), 6, 5), 7);
    assert.equal(foldAt(list('ooooo--o'), 6, 5), 8);
  });
});

it('only a guest without an account can be given another name', () => {
  assert.equal(canRename(m('a', 'Kona', 'org', false)), true);
  assert.equal(canRename(m('a', 'Anna')), false);
  // What is left after a deleted account: no guest behind it.
  assert.equal(canRename({ ...m('a', 'En gjest', 'org', false), person: { id: 'm-a', name: 'En gjest' } }), false);
});
