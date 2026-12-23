// Relative imports so it runs in the Node test runner.
import type { PlannerEvent } from '../data/types';
import { formatDayMonth, formatShort, today } from './dates.ts';
import { lastDay } from './trip.ts';

/** listEvents loads at most this many of your plans (newest first). */
export const EVENTS_LOAD_LIMIT = 100;

type Plan = Pick<PlannerEvent, 'id' | 'title' | 'status' | 'selectedDate' | 'createdAt' | 'members' | 'activityRole' | 'activityType' | 'endDate'>;

export interface Together<E extends Plan = PlannerEvent> {
  /** Coming up with both of you in it: dated soonest first, then those still finding a date. */
  coming: E[];
  /** The latest plan you were both at (said yes to, or organised). */
  last: E | null;
  /** How many plans you were both at. */
  count: number;
}

const tookPart = (m: PlannerEvent['members'][number]) => m.status === 'attending' || m.role === 'organizer';

/**
 * What you and a friend share, from the plans the app has loaded. Only plans with both of you on
 * them by account (never a guest row), never a cancelled plan, and never one either of you said no
 * to. «Sist» counts only plans you were both at. Plans held back for a role are left out.
 */
export function together<E extends Plan>(events: readonly E[] | undefined, meId: string | null | undefined, friendId: string, now: string = today()): Together<E> {
  const coming: E[] = [];
  const met: E[] = [];
  if (!meId || !events) return { coming, last: null, count: 0 };
  for (const e of events) {
    if (e.status === 'cancelled' || e.activityRole?.hold) continue;
    const mine = e.members.find((m) => m.userId === meId);
    const theirs = e.members.find((m) => m.userId === friendId);
    if (!mine || !theirs || mine.status === 'declined' || theirs.status === 'declined') continue;
    const past = e.status === 'completed' || (!!e.selectedDate && lastDay(e)! < now);
    if (past) {
      if (tookPart(mine) && tookPart(theirs)) met.push(e);
    } else {
      coming.push(e);
    }
  }
  coming.sort((a, b) => (a.selectedDate ?? '9999-12-31').localeCompare(b.selectedDate ?? '9999-12-31') || b.createdAt.localeCompare(a.createdAt));
  met.sort((a, b) => (b.selectedDate ?? b.createdAt).localeCompare(a.selectedDate ?? a.createdAt));
  return { coming, last: met[0] ?? null, count: met.length };
}

/** The same for every friend at once. */
export function togetherByFriend<E extends Plan>(events: readonly E[] | undefined, meId: string | null | undefined, friendIds: readonly string[], now: string = today()): Map<string, Together<E>> {
  return new Map(friendIds.map((id) => [id, together(events, meId, id, now)]));
}

/** The line under a friend on the friends list: «Neste: Padel, lør 9. jan», «Sist: Quiz, 12. des», or nothing. */
export function friendLine(t: Together<Plan> | undefined): string | null {
  if (!t) return null;
  const next = t.coming[0];
  if (next) return `Neste: ${next.title}, ${next.selectedDate ? formatShort(next.selectedDate).toLowerCase() : 'finner dato'}`;
  if (t.last) return `Sist: ${t.last.title}${t.last.selectedDate ? `, ${formatDayMonth(t.last.selectedDate)}` : ''}`;
  return null;
}

export type FriendSort = 'name' | 'next' | 'longest';
export const FRIEND_SORTS: { id: FriendSort; label: string; note: string }[] = [
  { id: 'name', label: 'Navn A–Å', note: 'Som en kontaktliste' },
  { id: 'next', label: 'Neste plan', note: 'De du skal møte først, øverst' },
  { id: 'longest', label: 'Lengst siden sist', note: 'De du ikke har planer med, og ikke har møtt på lenge' },
];

/** With fewer friends than this nearly everyone would have a heading of their own. */
const LETTERS_FROM = 50;

/**
 * The friends list in the chosen order. By name, a long list gets a heading per letter; the others are one run,
 * where those the order says nothing about come last, by name.
 */
export function friendSections<F extends { id: string; name: string }>(friends: readonly F[], sort: FriendSort, shared: ReadonlyMap<string, Together<Plan>>): { title: string; data: F[] }[] {
  if (!friends.length) return [];
  const byName = [...friends].sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  if (sort === 'name') {
    if (friends.length < LETTERS_FROM) return [{ title: '', data: byName }];
    const letters = new Map<string, F[]>();
    for (const f of byName) {
      // A name that starts with an emoji or a number has no letter: they go together at the end.
      const first = [...f.name.trim()][0] ?? '';
      const letter = first.toLocaleUpperCase('nb') !== first.toLocaleLowerCase('nb') ? first.toLocaleUpperCase('nb') : '#';
      letters.set(letter, [...(letters.get(letter) ?? []), f]);
    }
    return [...letters].sort(([a], [b]) => Number(a === '#') - Number(b === '#') || a.localeCompare(b, 'nb')).map(([title, data]) => ({ title, data }));
  }
  const key = (f: F): string => {
    const t = shared.get(f.id);
    const next = t?.coming[0];
    if (sort === 'next') return next ? `0${next.selectedDate ?? '9999-12-31'}` : '1';
    return next ? '2' : t?.last?.selectedDate ? `0${t.last.selectedDate}` : '1';
  };
  // Sorting is stable: equal ones stay by name.
  return [{ title: '', data: byName.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)) }];
}
