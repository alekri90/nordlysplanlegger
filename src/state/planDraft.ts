import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePathname } from 'expo-router';
import { useCallback, useEffect } from 'react';

import { repo } from '@/data';
import { useSavePlanDraft } from '@/data/hooks';
import type { PlanDraft } from '@/data/types';
import { mergePlans, sameContent, type PlanContent } from '@/lib/planDraft';
import { resumeStep, usableSaved, SAVED_DRAFT_VERSION, type SavedDraft } from '@/lib/savedDraft';
import { draftData, useCreateDraft, type CreateDraft } from '@/state/createDraft';
import { useSession } from '@/state/session';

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

/** Something is changed here that isn't saved. */
export function isUnsaved(id: string): boolean {
  const { shared } = useCreateDraft.getState();
  return shared?.id === id && !sameContent(contentNow(), shared.base);
}

// --- The copy on the device ---------------------------------------------------------------------------------------------
// While it is in the flow: a reload on the web, a closed app or a net that is gone must not take the changes. One per plan.

const KEY = 'planDraft.open';
let queue: Promise<unknown> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | null = null;

function onCopies<T>(job: (copies: Record<string, SavedDraft>) => T, write = false): Promise<T> {
  const run = async () => {
    let copies: Record<string, SavedDraft> = {};
    try {
      copies = (JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Record<string, SavedDraft> | null) ?? {};
    } catch {
      // Broken: start over.
    }
    const out = job(copies);
    if (write) await AsyncStorage.setItem(KEY, JSON.stringify(copies)).catch(() => {});
    return out;
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

/** Mounted in the create flow, beside the ordinary autosave. */
export function useKeptCopy() {
  const pathname = usePathname();
  const ownerId = useSession((s) => s.profile?.id ?? null);
  useEffect(() => {
    const save = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const draft = draftData();
        const id = draft.shared?.id;
        if (!id || (pathname !== '/create' && !resumeStep(pathname))) return;
        void onCopies((copies) => {
          copies[id] = { v: SAVED_DRAFT_VERSION, savedAt: new Date().toISOString(), ownerId, step: pathname, draft };
        }, true);
      }, 400);
    };
    save();
    return useCreateDraft.subscribe(save);
  }, [pathname, ownerId]);
}

/** The copy of this plan, or (after a reload on the web) the last one that was on this step. */
export function keptCopy(at: { id: string } | { step: string }, ownerId: string | null): Promise<SavedDraft | null> {
  return onCopies((copies) => {
    const mine = Object.entries(copies).flatMap(([id, raw]) => {
      const s = usableSaved(raw, ownerId, new Date());
      return s?.draft.shared && ('id' in at ? id === at.id : resumeStep(s.step) === resumeStep(at.step)) ? [s] : [];
    });
    return mine.sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))[0] ?? null;
  });
}

/** Sent, saved or thrown away: the copy on the device goes. */
export function forgetKeptCopy(id: string) {
  if (timer) clearTimeout(timer);
  timer = null;
  void onCopies((copies) => {
    delete copies[id];
  }, true);
}

/** Signed out: names of people don't stay on the device. */
export function forgetKeptCopies() {
  if (timer) clearTimeout(timer);
  timer = null;
  queue = queue.then(() => AsyncStorage.removeItem(KEY)).catch(() => {});
}

// --- In and out of the flow ---------------------------------------------------------------------------------------------

/** Into the create flow. What is there already for this plan, and couldn't be saved, stays. */
export function openPlanDraft(d: PlanDraft) {
  if (isUnsaved(d.id)) return;
  put({ id: d.id, rev: d.rev, mine: d.mine, organizer: d.organizer, people: d.people, editorIds: d.editors.map((e) => e.id) }, d.draft as PlanContent);
}

function put(shared: Omit<NonNullable<CreateDraft['shared']>, 'base'>, content: PlanContent) {
  useCreateDraft.getState().restore(content as Partial<CreateDraft>);
  useCreateDraft.getState().set({ shared: { ...shared, base: {} } });
  useCreateDraft.getState().set({ shared: { ...shared, base: contentNow() } });
}

/** Out of the flow again, so the next «Planlegg noe» starts empty. */
export function closePlanDraft(id: string) {
  if (useCreateDraft.getState().shared?.id === id) useCreateDraft.getState().reset();
  forgetKeptCopy(id);
}

/**
 * Saves what is in the flow: a new one, or a change. Has somebody else changed it meanwhile, both changes are kept, and
 * `merged` says that what is in the flow now has something new in it.
 */
export function useKeepPlan() {
  const { mutateAsync: save } = useSavePlanDraft();
  return useCallback(async (): Promise<{ id: string; merged: boolean }> => {
    let { shared } = useCreateDraft.getState();
    const started = contentNow();
    let content = started;
    let merged = false;
    for (let tries = 0; tries < 4; tries++) {
      const r = await save({ id: shared?.id, rev: shared?.rev, title: content.title ?? '', coverImageUrl: content.coverImageUrl ?? '', draft: content as Record<string, unknown> });
      if (r) {
        if (shared) {
          const now = contentNow();
          const kept = { ...content, coverImageUrl: r.coverImageUrl };
          put({ ...shared, rev: r.rev }, kept);
          // Changed while it was being saved: that stays, and isn't saved yet.
          if (!sameContent(now, started)) useCreateDraft.getState().set(mergePlans(started, now, kept) as Partial<CreateDraft>);
        }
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

/** «Bare med appen» on a kept plan, turned where the helpers are chosen. Only the organizer's word counts (the server keeps it). */
export function useKeepAppRequired() {
  const { mutateAsync: save } = useSavePlanDraft();
  return useCallback(
    async (id: string, appRequired: boolean) => {
      for (let tries = 0; tries < 4; tries++) {
        const d = await repo.getPlanDraft(id);
        if (!d) break;
        const { title, coverImageUrl } = d.draft as Partial<CreateDraft>;
        if (await save({ id, rev: d.rev, title: title ?? '', coverImageUrl: coverImageUrl ?? '', draft: { ...d.draft, appRequired } })) return;
      }
      throw new Error('Utkastet kunne ikke lagres. Prøv igjen.');
    },
    [save],
  );
}
