import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, usePathname, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { defaultCoverFor } from '@/lib/categories';
import { planStepOf, resumedAt } from '@/lib/planSteps';
import { isFreshStart, resumeStep, SAVED_DRAFT_VERSION, shouldSave, usableSaved, type SavedDraft } from '@/lib/savedDraft';
import { draftData, useCreateDraft, type CreateDraft } from '@/state/createDraft';
import { forgetKeptCopies, keptCopy } from '@/state/planDraft';
import { useSession } from '@/state/session';

/**
 * The plan being made, kept on the device (lib/savedDraft.ts has the rules). Saved a moment after each
 * change while the user is in the flow; gone once it is sent, thrown away, a week old, or the user signs out.
 */
const KEY = 'createDraft.saved';
const DELAY_MS = 400;

let timer: ReturnType<typeof setTimeout> | null = null;
// Writes and removals run in order, so a removal can't be undone by a save that was already on its way.
let queue: Promise<unknown> = Promise.resolve();
const inOrder = (job: () => Promise<unknown>) => {
  queue = queue.then(job, job).catch(() => {});
  return queue;
};

function saveSoon(step: string, ownerId: string | null) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const draft = draftData();
    if (!shouldSave(draft, step)) return;
    const saved: SavedDraft = { v: SAVED_DRAFT_VERSION, savedAt: new Date().toISOString(), ownerId, step, draft };
    void inOrder(() => AsyncStorage.setItem(KEY, JSON.stringify(saved)));
  }, DELAY_MS);
}

/** The saved plan, if it may be offered to this person now. One that may not is thrown away. */
export async function loadSavedDraft(ownerId: string | null): Promise<SavedDraft | null> {
  await queue;
  let text: string | null = null;
  let raw: unknown = null;
  try {
    text = await AsyncStorage.getItem(KEY);
    raw = text ? JSON.parse(text) : null;
  } catch {
    raw = null;
  }
  const saved = usableSaved(raw, ownerId, new Date());
  // Someone else's plan stays for them; an old or broken one goes, unless a new plan was saved meanwhile.
  const foreign = !!raw && typeof raw === 'object' && (raw as SavedDraft).ownerId !== null && (raw as SavedDraft).ownerId !== ownerId;
  if (text && !saved && !foreign) {
    void inOrder(async () => {
      if ((await AsyncStorage.getItem(KEY)) === text) await AsyncStorage.removeItem(KEY);
    });
  }
  if (saved && (await photoIsGone(saved.draft.coverImageUrl))) {
    const { title = '', category, activityType } = saved.draft;
    return { ...saved, draft: { ...saved.draft, coverImageUrl: defaultCoverFor(title, category ?? 'hangout', activityType), coverTouched: false } };
  }
  return saved;
}

/** In a browser your own photo lives only as long as the page: after a reload the address leads nowhere. */
async function photoIsGone(url: string | undefined) {
  if (Platform.OS !== 'web' || !url?.startsWith('blob:')) return false;
  return fetch(url).then(
    () => false,
    () => true,
  );
}

/** Sent, thrown away or signed out: the copy on the device goes, and a save on its way is stopped. */
export function forgetSavedDraft() {
  if (timer) clearTimeout(timer);
  timer = null;
  void inOrder(() => AsyncStorage.removeItem(KEY));
}

/**
 * The plan went out: its copy goes. A plan that found a date for an existing event, or is kept with us, never had one,
 * and what is kept then is another plan, which stays.
 */
export function forgetSentDraft(draft: Pick<CreateDraft, 'existingEventId' | 'shared'>) {
  if (!draft.existingEventId && !draft.shared) forgetSavedDraft();
}

/** The plan as it was. How far it had come is counted already. */
function putBack(saved: SavedDraft) {
  resumedAt(planStepOf(saved.step));
  useCreateDraft.getState().restore(saved.draft);
}

/** Mounted in the create flow: saves the plan and the step after each change. */
export function useDraftAutosave() {
  const pathname = usePathname();
  const ownerId = useSession((s) => s.profile?.id ?? null);
  useEffect(() => {
    const save = () => {
      if (shouldSave(useCreateDraft.getState(), pathname)) saveSoon(pathname, ownerId);
    };
    save();
    return useCreateDraft.subscribe(save);
  }, [pathname, ownerId]);
}

/**
 * On the web a reload lands on the step the user was on, with an empty plan: put the saved one back.
 * With nothing to put back (an old address, or a plan that is already sent) the flow starts on step 1:
 * a later step on its own could send a plan without a name.
 * (In the app a restart starts on the home screen; «Fortsett der du slapp» on step 1 is the way back.)
 */
export function useWebDraftRestore() {
  const pathname = usePathname();
  const status = useSession((s) => s.status);
  const ownerId = useSession((s) => s.profile?.id ?? null);
  const tried = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || status === 'loading') return;
    const first = !tried.current;
    tried.current = true;
    if (!resumeStep(pathname) || !isFreshStart(useCreateDraft.getState())) return;
    let here = true;
    const load = async () => {
      if (!first) return null;
      // One that is kept with us may have been open here too: the one that was changed last.
      const [kept, own] = await Promise.all([keptCopy({ step: pathname }, ownerId), loadSavedDraft(ownerId)]);
      const here = own && resumeStep(own.step) === resumeStep(pathname) ? own : null;
      return kept && here ? (kept.savedAt > here.savedAt ? kept : here) : (kept ?? here);
    };
    void load().then((saved) => {
      if (!isFreshStart(useCreateDraft.getState())) return;
      if (saved) putBack(saved);
      else if (here) router.replace('/create');
    });
    return () => {
      here = false;
    };
  }, [pathname, status, ownerId]);
}

/**
 * Signed in on a page that was loaded again on the way (nothing lies under it any more). Halfway through
 * sending a plan: on to the step it was on, with the plan put back. Otherwise home. True when there is a plan to send.
 */
export async function goOnPlanning(sending: boolean): Promise<boolean> {
  const saved = sending ? await loadSavedDraft(useSession.getState().profile?.id ?? null) : null;
  const step = saved ? resumeStep(saved.step) : null;
  if (!saved || !step) {
    router.replace('/(tabs)');
    return false;
  }
  putBack(saved);
  router.replace(step as Href);
  return true;
}

/** Step 1: offers the plan left halfway, when the user starts a new one from scratch. */
export function useSavedDraftOffer() {
  const status = useSession((s) => s.status);
  const ownerId = useSession((s) => s.profile?.id ?? null);
  const fresh = useCreateDraft(isFreshStart);
  const [saved, setSaved] = useState<SavedDraft | null>(null);
  const looked = useRef(false);

  useEffect(() => {
    if (looked.current || status === 'loading' || !fresh) return;
    looked.current = true;
    let alive = true;
    loadSavedDraft(ownerId).then((s) => alive && setSaved(s));
    return () => {
      alive = false;
    };
  }, [status, ownerId, fresh]);

  const resume = useCallback(() => {
    if (!saved) return;
    putBack(saved);
    setSaved(null);
    const step = resumeStep(saved.step);
    if (step) router.push(step as Href);
  }, [saved]);

  const discard = useCallback(() => {
    forgetSavedDraft();
    setSaved(null);
  }, []);

  // Gone as soon as the user starts on a new plan instead.
  return { saved: fresh ? saved : null, resume, discard };
}

/** Mounted once at the root: signing out (or into another account) takes the plan with it, on screen and on the device. */
export function useForgetDraftOnSignOut() {
  useEffect(
    () =>
      useSession.subscribe((s, prev) => {
        const signedOut = prev.status === 'signedIn' && s.status === 'signedOut';
        const otherAccount = !!prev.profile?.id && !!s.profile?.id && prev.profile.id !== s.profile.id;
        if (signedOut || otherAccount) {
          forgetSavedDraft();
          forgetKeptCopies();
          useCreateDraft.getState().reset();
        }
      }),
    [],
  );
}
