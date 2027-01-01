import type { CreateDraft } from '../state/createDraft';
import { kitActivity, ownPart, partsOf, sortProgram, fitProgram, type BlockId, type BringSuggestion } from './activities.ts';
import { readyPlan } from './readyPlans.ts';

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
