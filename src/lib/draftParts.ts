import type { CreateDraft } from '../state/createDraft';
import { kitActivity, ownPart, partSpec, partsOf, sortProgram, fitProgram, type BlockId, type BringSuggestion } from './activities.ts';
import { formatMedium } from './dates.ts';
import { clockSpan } from './eventLength.ts';
import { readyPlan } from './readyPlans.ts';
import { signupUntilFor } from './signupUntil.ts';

/**
 * The parts of a plan that is being made (create/details.tsx), as it is kept in the create draft.
 */
type Parts = Pick<CreateDraft, 'activityType' | 'blocks'> & Partial<Pick<CreateDraft, 'partsChosen'>>;

/** Those that are on. A type that came without a list has its own ones until somebody changes them (also in a draft from before that could be done). */
export function draftBlocks(d: Parts): BlockId[] {
  const type = kitActivity(d.activityType);
  if (!type) return [];
  return type.kit.blocks || d.partsChosen ? d.blocks : partsOf(type, null);
}

export const blockPatch = (blocks: BlockId[]): Partial<CreateDraft> => ({ blocks, partsChosen: true });

/** The list to pick things to bring and do from, when the ready-made plan has one of its own. */
export const readyItems = (d: Pick<CreateDraft, 'ready'>): BringSuggestion[] | undefined => readyPlan(d.ready)?.items;

/** The program as it goes out: the one it started with follows the time chosen, until somebody has changed it. */
export function draftProgram(d: Pick<CreateDraft, 'activityType' | 'program' | 'startTime' | 'ready'>) {
  const type = kitActivity(d.activityType);
  return type ? sortProgram(fitProgram(type, d.program, d.startTime, readyPlan(d.ready)?.program)) : [];
}

/** What is saved with the plan, and only that. */
export const draftOwnParts = (d: Pick<CreateDraft, 'ownParts'>) => d.ownParts.flatMap((p) => ownPart(p) ?? []);

/** «Lør 6. juni kl. 18–23», or how the day is found. */
export function draftWhen(d: Pick<CreateDraft, 'dateMode' | 'fixedDate' | 'optionDates' | 'timeHint' | 'startTime' | 'durationMinutes'>): string {
  const clock = d.timeHint === 'exact' && d.startTime ? clockSpan(d) : null;
  if (d.dateMode === 'fixed' && d.fixedDate) return `${formatMedium(d.fixedDate)}${clock ? ` kl. ${clock}` : ''}`;
  if (d.dateMode === 'poll' && d.optionDates.length) return d.optionDates.length === 1 ? 'Én dag å svare på' : `${d.optionDates.length} dager å velge mellom`;
  return 'Datoen bestemmes senere';
}

type Told = Pick<CreateDraft, 'activityType' | 'blocks' | 'program' | 'startTime' | 'ready' | 'bringItems' | 'activityDetails' | 'dateMode' | 'fixedDate' | 'signupBefore'>;

/** How a part stands, in a line under its name while the plan is being made. */
export function draftPartLine(d: Told, id: BlockId): string {
  const type = kitActivity(d.activityType);
  const typed = (key: string) => d.activityDetails[key]?.trim();
  const count = (n: number, one: string, many: string, none: string) => (n ? `${n} ${n === 1 ? one : many}` : none);
  switch (id) {
    case 'program': {
      const points = draftProgram(d);
      return points.length && points[0].time ? `${count(points.length, 'punkt', 'punkter', '')} · fra ${points[0].time}` : count(points.length, 'punkt', 'punkter', 'Ingen punkter ennå');
    }
    case 'bring':
      return count(d.bringItems.length, 'ting på lista', 'ting på lista', 'Tom liste. Alle kan legge til.');
    case 'signup': {
      const date = d.dateMode === 'fixed' ? d.fixedDate : null;
      const until = signupUntilFor(d.signupBefore, date);
      return until ? `Svar innen ${formatMedium(until).toLowerCase()}` : date ? 'Ingen frist' : 'Fristen velger du når datoen er klar';
    }
    case 'gifts': {
      const limit = typed('giftLimit');
      return [typed('gifts'), limit && `opptil ${limit} kr`].filter(Boolean).join(' · ') || partSpec(type, id).hint;
    }
    case 'sleep':
    case 'games':
      return typed(id)?.replace(/\s+/g, ' ') || partSpec(type, id).hint;
    default:
      return partSpec(type, id).hint;
  }
}
