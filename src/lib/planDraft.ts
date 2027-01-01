import type { Person } from '../data/types';
import type { CreateDraft } from '../state/createDraft';

/**
 * «Lagre og send senere»: a plan kept with us until it is sent, and shared with those who help make it (src/app/utkast).
 * Pure rules; saving and sending are in state/planDraft.ts and components/create/useSendPlan.ts.
 */

/** The plan in the create flow is one that is kept: what it is, and how it was when it was opened. */
export interface SharedPlan {
  id: string;
  rev: number;
  /** Mine to send. The others can change it. */
  mine: boolean;
  organizer: Person;
  /** Everyone who is to be invited: a helper may not know them all. */
  people: Person[];
  /** Those who help are invited when it is sent. */
  editorIds: string[];
  base: PlanContent;
}

export type PlanContent = Partial<Omit<CreateDraft, 'shared'>>;

/** Order of the keys doesn't count: the database keeps its own. */
const key = (v: unknown) =>
  JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? 'null';
export const sameContent = (a: unknown, b: unknown) => key(a) === key(b);

/** Things one adds to and takes from, where both can have their way. */
const LISTS = ['memberIds', 'guestIds', 'guestNames', 'optionDates', 'ownQuestions', 'bringItems', 'blocks', 'ownParts'] as const;

/**
 * Two have changed the plan at the same time: what I changed since I opened it, on top of what it has become. Lists get
 * what each has added and lose what each has taken away.
 */
export function mergePlans(base: PlanContent, mine: PlanContent, theirs: PlanContent): PlanContent {
  const out: Record<string, unknown> = { ...theirs };
  for (const k of Object.keys(mine) as (keyof PlanContent)[]) {
    if (sameContent(mine[k], base[k])) continue;
    const list = (LISTS as readonly string[]).includes(k);
    if (!list) {
      out[k] = mine[k];
      continue;
    }
    const [was, now, other] = [base[k], mine[k], theirs[k]].map((v) => (Array.isArray(v) ? (v as unknown[]) : []));
    const has = (l: unknown[], x: unknown) => l.some((y) => sameContent(x, y));
    out[k] = [...other.filter((x) => has(now, x) || !has(was, x)), ...now.filter((x) => !has(was, x) && !has(other, x))];
  }
  return out as PlanContent;
}

type Days = Pick<CreateDraft, 'dateMode' | 'fixedDate' | 'optionDates' | 'trip' | 'festival'>;

/** Why it can't be sent yet: it lay so long that the day has been, or what they do was changed and no day chosen for it. */
export function dayTrouble(d: Days, today: string): 'been' | 'missing' | null {
  const days = d.trip ? (d.trip.whenOpen ? d.trip.weeks : [d.trip.startDate]) : d.festival ? [d.festival.startDate] : d.dateMode === 'fixed' ? [d.fixedDate] : d.dateMode === 'poll' ? d.optionDates : null;
  if (!days) return null;
  if (!days.length || days.some((x) => !x)) return 'missing';
  // The weeks of a holiday are checked where they are kept.
  return !d.trip?.whenOpen && days.some((x) => x! < today) ? 'been' : null;
}

/** The step where the day is chosen. */
export function dayStep(d: Days) {
  if (d.trip) return '/create/trip' as const;
  if (d.festival) return '/create/festival' as const;
  if (d.dateMode === 'poll' && d.optionDates.length) return '/create/dates' as const;
  return d.dateMode === 'fixed' && d.fixedDate ? ('/create/fixed' as const) : ('/create/when' as const);
}

type Kind = Pick<CreateDraft, 'activityType' | 'clearance' | 'existingEventId' | 'spontaneous'>;
/** What can wait: not what is for tonight, a date for a plan that exists, or what asks somebody else first. */
export const canKeep = (d: Kind, asksRole: boolean) => !asksRole && !d.clearance && !d.existingEventId && !d.spontaneous;

/** «Bare du og Kari ser det.» */
export function whoSees(mine: boolean, organizer: string, editors: string[]): string {
  if (!mine) return `${organizer} vil ha deg med på å planlegge. Ingen er invitert ennå.`;
  const names = editors.length > 1 ? `${editors.slice(0, -1).join(', ')} og ${editors.at(-1)}` : editors[0];
  return `Ikke sendt ennå. ${names ? `Bare du${editors.length > 1 ? ',' : ' og'} ${names} ser det.` : 'Bare du ser det.'}`;
}
