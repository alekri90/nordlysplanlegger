// Run with `npm test` (Node's built-in runner, TypeScript via type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlannerEvent } from '../../data/types';
import { friendLine, friendSections, together, togetherByFriend } from '../friendPlans.ts';

const NOW = '2026-12-21';
const ME = 'u-me';
const SIV = 'u-siv';

type M = { userId?: string | null; status?: string; role?: 'organizer' | 'guest'; personId?: string };
const plan = (id: string, people: M[], over: Partial<PlannerEvent> = {}): PlannerEvent =>
  ({
    id,
    title: id,
    status: 'confirmed',
    selectedDate: '2027-01-09',
    createdAt: '2026-12-01T10:00:00Z',
    members: people.map((p, i) => ({
      id: `m-${id}-${i}`,
      userId: p.userId ?? null,
      role: p.role ?? 'guest',
      status: p.status ?? 'attending',
      person: { id: p.personId ?? p.userId ?? `g-${i}`, name: 'x' },
    })),
    ...over,
  }) as unknown as PlannerEvent;

const both = (over: Partial<PlannerEvent> = {}, mine: M = {}, theirs: M = {}) =>
  plan(over.id ?? 'p', [{ userId: ME, role: 'organizer', ...mine }, { userId: SIV, ...theirs }], over);

describe('what you and a friend share', () => {
  it('finds coming plans, soonest first, then those still finding a date', () => {
    const t = together(
      [both({ id: 'later', selectedDate: '2027-02-01' }), both({ id: 'undated', status: 'polling', selectedDate: null }), both({ id: 'soon', selectedDate: '2026-12-28' })],
      ME,
      SIV,
      NOW,
    );
    assert.deepEqual(t.coming.map((e) => e.id), ['soon', 'later', 'undated']);
  });

  it('leaves out cancelled plans and plans either of you said no to', () => {
    const t = together([both({ id: 'c', status: 'cancelled' }), both({ id: 'mine' }, { status: 'declined', role: 'guest' }), both({ id: 'theirs' }, {}, { status: 'declined' })], ME, SIV, NOW);
    assert.equal(t.coming.length, 0);
  });

  it('never counts a guest row, only the friend by account', () => {
    const guestWithSameName = plan('g', [{ userId: ME, role: 'organizer' }, { userId: null, personId: SIV }]);
    assert.equal(together([guestWithSameName], ME, SIV, NOW).coming.length, 0);
  });

  it('leaves out plans you are not in, and plans held back for a role', () => {
    const notMine = plan('n', [{ userId: 'u-other', role: 'organizer' }, { userId: SIV }]);
    const held = both({ id: 'h', activityRole: { hold: true } as PlannerEvent['activityRole'] });
    assert.equal(together([notMine, held], ME, SIV, NOW).coming.length, 0);
  });

  it('counts «Sist» only for plans you were both at', () => {
    const past = { status: 'completed' as const, selectedDate: '2026-12-12' };
    const t = together(
      [
        both({ id: 'both-there', ...past }),
        both({ id: 'she-never-answered', ...past, selectedDate: '2026-12-15' }, {}, { status: 'invited' }),
        both({ id: 'older', ...past, selectedDate: '2026-11-01' }),
      ],
      ME,
      SIV,
      NOW,
    );
    assert.equal(t.last?.id, 'both-there');
    assert.equal(t.count, 2);
  });

  it('treats a plan whose day has passed as done, even before it is marked finished', () => {
    const t = together([both({ id: 'yesterday', selectedDate: '2026-12-20' })], ME, SIV, NOW);
    assert.equal(t.coming.length, 0);
    assert.equal(t.last?.id, 'yesterday');
  });

  it('works for every friend at once', () => {
    const m = togetherByFriend([both({ id: 'x' })], ME, [SIV, 'u-nobody'], NOW);
    assert.equal(m.get(SIV)?.coming.length, 1);
    assert.equal(m.get('u-nobody')?.coming.length, 0);
  });

  it('knows nothing without you or without plans', () => {
    assert.deepEqual(together([both()], null, SIV, NOW), { coming: [], last: null, count: 0 });
    assert.deepEqual(together(undefined, ME, SIV, NOW), { coming: [], last: null, count: 0 });
  });
});

describe('the line under a friend', () => {
  it('says what is next, then what was last', () => {
    assert.equal(friendLine(together([both({ title: 'Padel', selectedDate: '2027-01-09' })], ME, SIV, NOW)), 'Neste: Padel, lør 9. jan');
    assert.equal(friendLine(together([both({ title: 'Padel', status: 'polling', selectedDate: null })], ME, SIV, NOW)), 'Neste: Padel, finner dato');
    assert.equal(friendLine(together([both({ title: 'Quiz', status: 'completed', selectedDate: '2026-12-12' })], ME, SIV, NOW)), 'Sist: Quiz, 12. desember');
  });

  it('says nothing when there is nothing to say', () => {
    assert.equal(friendLine(together([], ME, SIV, NOW)), null);
    assert.equal(friendLine(undefined), null);
  });
});

describe('the order of the friends list', () => {
  const f = (name: string) => ({ id: name, name });
  const plan = (day: string | null) => ({ selectedDate: day }) as unknown as ReturnType<typeof together>['last'];
  const shared = new Map<string, ReturnType<typeof together>>([
    ['Åse', { coming: [plan('2027-01-02')!], last: null, count: 0 }],
    ['Berit', { coming: [plan(null)!], last: plan('2026-01-01'), count: 1 }],
    ['Ola', { coming: [], last: plan('2026-11-01'), count: 1 }],
    ['Dina', { coming: [], last: plan('2026-05-01'), count: 1 }],
    ['Carl', { coming: [], last: null, count: 0 }],
  ]);
  const few = ['Åse', 'Ola', 'Dina', 'Carl', 'Berit'].map(f);
  const names = (sort: Parameters<typeof friendSections>[1]) => friendSections(few, sort, shared).flatMap((s) => s.data.map((x) => x.name));

  it('by name, Å last', () => assert.deepEqual(names('name'), ['Berit', 'Carl', 'Dina', 'Ola', 'Åse']));
  it('next plan first, those still finding a date after the dated, then the others by name', () => assert.deepEqual(names('next'), ['Åse', 'Berit', 'Carl', 'Dina', 'Ola']));
  it('longest since last first; never planned with after them, and those you have a plan with last', () => assert.deepEqual(names('longest'), ['Dina', 'Ola', 'Carl', 'Berit', 'Åse']));
  it('letters only in a long list by name', () => {
    const many = [...few, ...Array.from({ length: 45 }, (_, i) => f(`Dag ${i}`))];
    assert.deepEqual(friendSections(few, 'name', shared).map((s) => s.title), ['']);
    assert.deepEqual(friendSections(many, 'name', shared).map((s) => s.title), ['B', 'C', 'D', 'O', 'Å']);
    assert.deepEqual(friendSections([...many, f('😀 Kari'), f('4H'), f('øyvind')], 'name', shared).map((s) => s.title), ['B', 'C', 'D', 'O', 'Ø', 'Å', '#']);
    assert.deepEqual(friendSections(many, 'next', shared).length, 1);
    assert.deepEqual(friendSections([], 'name', shared), []);
  });
});
