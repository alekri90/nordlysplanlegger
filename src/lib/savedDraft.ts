import type { CreateDraft } from '../state/createDraft';

/**
 * A plan that isn't sent yet, kept on the device so it survives closing the app, a reload on the web
 * or signing in halfway («Fortsett der du slapp»). Pure rules; the storage is in state/savedDraft.ts.
 * It holds names of people who are invited, so it's kept for a week at most and only for whoever made it.
 */
export const SAVED_DRAFT_VERSION = 1;
export const SAVED_DRAFT_DAYS = 7;

export type SavedDraft = {
  v: number;
  savedAt: string;
  /** Who made it; null = before signing in (it goes to whoever signs in on this device). */
  ownerId: string | null;
  /** The step the user was on, as a path: «/create/who». */
  step: string;
  draft: Partial<CreateDraft>;
};

type Content = Pick<CreateDraft, 'title' | 'memberIds' | 'guestIds' | 'guestNames'>;

/** Something the user chose: a name or people. An empty start isn't worth keeping. */
export function hasContent(d: Content): boolean {
  return d.title.trim().length > 0 || d.memberIds.length > 0 || d.guestIds.length > 0 || d.guestNames.length > 0;
}

/**
 * Kept while planning. Not on «Sendt», not outside the flow, and not when finding a date for an event
 * that already exists (that event moves on without the draft, so offering it later would be wrong), nor when it is kept with us
 * («Lagre og send senere»: others may have changed it since).
 */
export function shouldSave(d: Content & Pick<CreateDraft, 'existingEventId'> & Partial<Pick<CreateDraft, 'shared'>>, step: string): boolean {
  return hasContent(d) && !d.existingEventId && !d.shared && (step === '/create' || step.startsWith('/create/')) && step !== '/create/sent';
}

type Start = Content & Pick<CreateDraft, 'source' | 'groupId' | 'existingEventId' | 'activityType' | 'fixedDate' | 'fromCalendar' | 'spontaneous'> & Partial<Pick<CreateDraft, 'shared'>>;

/** A fresh start from «Planlegg noe»: nothing chosen yet, not from a group, an event, an idea or a day in the calendar. */
export function isFreshStart(d: Start): boolean {
  return d.source === 'new' && !d.groupId && !d.existingEventId && !d.activityType && !d.fixedDate && !d.fromCalendar && !d.spontaneous && !d.shared && !hasContent(d);
}

/**
 * The saved plan if it may be offered to this person now: this version, at most a week old, with
 * something in it, made by them or before anyone signed in. Anything else is thrown away.
 */
export function usableSaved(raw: unknown, ownerId: string | null, now: Date): SavedDraft | null {
  const s = raw as SavedDraft | null;
  if (!s || typeof s !== 'object' || s.v !== SAVED_DRAFT_VERSION || typeof s.step !== 'string' || !s.draft || typeof s.draft !== 'object') return null;
  const savedAt = Date.parse(s.savedAt);
  if (!Number.isFinite(savedAt) || now.getTime() - savedAt > SAVED_DRAFT_DAYS * 86_400_000 || savedAt - now.getTime() > 86_400_000) return null;
  if (s.ownerId !== null && s.ownerId !== ownerId) return null;
  const d = s.draft;
  const content = {
    title: typeof d.title === 'string' ? d.title : '',
    memberIds: Array.isArray(d.memberIds) ? d.memberIds : [],
    guestIds: Array.isArray(d.guestIds) ? d.guestIds : [],
    guestNames: Array.isArray(d.guestNames) ? d.guestNames : [],
  };
  if (!hasContent(content) || d.existingEventId) return null;
  return s;
}

/** Where «Fortsett» goes: the step the user was on. Null: stay on the first step. */
export function resumeStep(step: string): string | null {
  // The preview of the invitation and the questions belong to the last step.
  if (step === '/create/preview' || step === '/create/ask') return '/create/who';
  if (!step.startsWith('/create/') || ['/create/sent', '/create/inspiration', '/create/ready', '/create/discover'].includes(step)) return null;
  return /^\/create\/[a-z]+$/.test(step) ? step : null;
}

/** «Badstu · 3 personer · lagret i går» for the card. */
export function savedDraftLine(s: SavedDraft, now: Date): { title: string; meta: string } {
  const d = s.draft;
  const people = (d.memberIds?.length ?? 0) + (d.guestIds?.length ?? 0) + (d.guestNames?.length ?? 0);
  const days = Math.floor((startOfDay(now) - startOfDay(new Date(s.savedAt))) / 86_400_000);
  const when = days <= 0 ? 'lagret i dag' : days === 1 ? 'lagret i går' : `lagret for ${days} dager siden`;
  const title = d.title?.trim() || 'Uten navn';
  return { title, meta: [people ? `${people} ${people === 1 ? 'person' : 'personer'}` : null, when].filter(Boolean).join(' · ') };
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
