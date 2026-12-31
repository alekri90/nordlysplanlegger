import type { PlannerEvent } from '../data/types.ts';
import { today } from './dates.ts';
import { signupClosed } from './signupUntil.ts';
import { isOver } from './trip.ts';

/**
 * Invitations that wait for my answer: «Venter på svar fra deg» on Hjem, and the number on the app's icon. The database
 * counts the same for a push (waiting_invitations, 20270106000001_icon_badge.sql), and supabase/tests/db.test.mjs runs the
 * two against each other. No React Native here, so the Node tests can run it.
 */

type Plan = Pick<PlannerEvent, 'status' | 'activityType' | 'selectedDate' | 'endDate' | 'signupUntil'> & { members: Pick<PlannerEvent['members'][number], 'userId' | 'role' | 'status'>[] };

export function waitsForAnswer(e: Plan, meId: string | undefined, now = today()): boolean {
  if (!meId || e.status === 'cancelled' || isOver(e, now)) return false;
  const mine = e.members.find((m) => m.userId === meId);
  return mine?.role === 'guest' && (mine.status === 'invited' || mine.status === 'opened');
}

/** Without those it is too late to say yes to: they still stand on Hjem, but nobody waits for an answer. */
export const countWaiting = (events: Plan[], meId: string | undefined, now = today()) => events.filter((e) => waitsForAnswer(e, meId, now) && !signupClosed(e, now)).length;
