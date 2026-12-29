import { useCallback } from 'react';

import { repo } from '@/data';
import { useSavePlanDraft } from '@/data/hooks';
import type { PlanDraft } from '@/data/types';
import { mergePlans, sameContent, type PlanContent } from '@/lib/planDraft';
import { useCreateDraft, type CreateDraft } from '@/state/createDraft';
import { draftData } from '@/state/savedDraft';

/**
 * A plan that is kept with us («Lagre og send senere») while it lies in the create flow: opened, saved, and put together
 * with what others have changed meanwhile. The rules are in lib/planDraft.ts, the page is src/app/utkast/[id].
 */

function contentNow(): PlanContent {
  const { shared, memberIds, ...rest } = draftData();
  // A helper may have picked the organizer among their own friends.
  const content: PlanContent = { ...rest, memberIds: memberIds.filter((id) => id !== shared?.organizer.id) };
  return JSON.parse(JSON.stringify(content)) as PlanContent;
}

const inFlow = (id: string) => useCreateDraft.getState().shared?.id === id;

/** Something is changed here that isn't saved. */
export function isUnsaved(id: string): boolean {
  const { shared } = useCreateDraft.getState();
  return shared?.id === id && !sameContent(contentNow(), shared.base);
}

/** Into the create flow. What is there already for this plan, and couldn't be saved, stays. */
export function openPlanDraft(d: PlanDraft) {
  if (isUnsaved(d.id)) return;
  put(d, d.draft as PlanContent);
}

function put(d: Pick<PlanDraft, 'id' | 'rev' | 'mine' | 'organizer' | 'people'>, content: PlanContent) {
  useCreateDraft.getState().restore(content as Partial<CreateDraft>);
  useCreateDraft.getState().set({ shared: { id: d.id, rev: d.rev, mine: d.mine, organizer: d.organizer, people: d.people, base: contentNow() } });
}

/** Out of the flow again, so the next «Planlegg noe» starts empty. */
export function closePlanDraft(id: string) {
  if (inFlow(id)) useCreateDraft.getState().reset();
}

/**
 * Saves what is in the flow: a new one, or a change. Has somebody else changed it meanwhile, both changes are kept, and
 * `merged` says that what is in the flow now has something new in it.
 */
export function useKeepPlan() {
  const { mutateAsync: save } = useSavePlanDraft();
  return useCallback(async (): Promise<{ id: string; merged: boolean }> => {
    let { shared } = useCreateDraft.getState();
    let content = contentNow();
    let merged = false;
    for (let tries = 0; tries < 4; tries++) {
      const r = await save({ id: shared?.id, rev: shared?.rev, title: content.title ?? '', coverImageUrl: content.coverImageUrl ?? '', draft: content as Record<string, unknown> });
      if (r) {
        if (shared) put({ ...shared, rev: r.rev }, { ...content, coverImageUrl: r.coverImageUrl });
        return { id: r.id, merged };
      }
      const newest = shared && (await repo.getPlanDraft(shared.id));
      if (!shared || !newest) break;
      content = mergePlans(shared.base, content, newest.draft as PlanContent);
      merged = true;
      shared = { ...shared, rev: newest.rev, people: newest.people, base: newest.draft as PlanContent };
    }
    throw new Error('Utkastet kunne ikke lagres. Prøv igjen.');
  }, [save]);
}
