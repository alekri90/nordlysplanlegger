// Relative imports so it runs in the Node test runner.
import type { Group, GroupEventRef, PlannerEvent } from '../data/types';
import { today } from './dates.ts';
import { lastDay } from './trip.ts';

const UPCOMING = new Set<PlannerEvent['status']>(['draft', 'polling', 'date_selected', 'confirmed']);

/**
 * Most of the gang is in the plan: a strict majority of its people, and at least two of them.
 * Someone who said no is not in it. Matches on person id, which is the account id or the guest id
 * on both sides.
 */
export function includesGang(event: { members: readonly { status?: string; person: { id: string } }[] }, group: Pick<Group, 'members'>): boolean {
  const gang = new Set(group.members.map((m) => m.id));
  if (gang.size < 2) return false;
  const inPlan = new Set(event.members.filter((m) => m.status !== 'declined' && gang.has(m.person.id)).map((m) => m.person.id)).size;
  return inPlan >= Math.max(2, Math.floor(gang.size / 2) + 1);
}

const ref = (e: PlannerEvent): GroupEventRef => ({ id: e.id, title: e.title, date: e.selectedDate ?? null, status: e.status });

/**
 * The gang's next and last plan, also counting plans most of the gang is in that were not made from
 * the gang (people picked one by one, or the gang added after someone else). Without this, a gang that
 * is all invited to something still reads «Ikke planlagt» and gets the «har ikke møttes» nudge.
 *
 * A plan made from the gang still comes first for «Neste». «Sist» is the latest of the two, and
 * «Tidligere» gets the finished ones too.
 *
 * It only sees the plans the app has loaded (the newest 100 you are in, held ones left out).
 */
export function withGangPlans(group: Group, events: readonly PlannerEvent[] | undefined, now: string = today()): Group {
  if (!events?.length) return group;
  const theirs = events.filter((e) => e.groupId !== group.id && includesGang(e, group));
  if (!theirs.length) return group;

  // Soonest first; a plan still finding its date comes after the dated ones.
  const coming = theirs
    .filter((e) => UPCOMING.has(e.status) && (!e.selectedDate || lastDay(e)! >= now))
    .sort((a, b) => (a.selectedDate ?? '9999-12-31').localeCompare(b.selectedDate ?? '9999-12-31'));
  const met = theirs
    .filter((e) => e.status === 'completed' && !!e.selectedDate)
    .sort((a, b) => b.selectedDate!.localeCompare(a.selectedDate!));

  const nextEvent = group.nextEvent ?? (coming[0] ? ref(coming[0]) : null);
  const lastEvent = met[0] && (!group.lastEvent?.date || met[0].selectedDate! > group.lastEvent.date) ? ref(met[0]) : group.lastEvent;
  const pastEvents = met.length
    ? [...group.pastEvents, ...met.map(ref)].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    : group.pastEvents;
  if (nextEvent === group.nextEvent && lastEvent === group.lastEvent && pastEvents === group.pastEvents) return group;
  return { ...group, nextEvent, lastEvent, pastEvents };
}
