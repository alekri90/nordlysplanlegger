import { isLocalUri } from '@/lib/upload';
import type { Repository } from '../repository';
import type { PlanDraft, PlanDraftRow } from '../types';
import { getSupabase } from './client';
import { fail } from './errors';

type PersonRow = { id: string; name: string; username: string | null; avatar_url: string | null; guest?: boolean };
type DraftRow = {
  id: string; rev: number; mine: boolean; status: PlanDraft['status']; event_id: string | null; draft: Record<string, unknown>;
  updated_at: string; updated_by_name: string | null; organizer: PersonRow; editors: PersonRow[]; people: PersonRow[];
};

const toPerson = (p: PersonRow) => ({ id: p.id, name: p.name || 'Gjest', username: p.username, avatarUrl: p.avatar_url, isGuest: !!p.guest });

type Upload = (bucket: 'covers', userId: string, uri: string) => Promise<string>;

/** «Lagre og send senere»: all of it through functions (20270112000001_plan_drafts.sql). */
export const draftMethods = (
  me: () => Promise<string>,
  upload: Upload,
): Pick<Repository, 'savePlanDraft' | 'getPlanDraft' | 'listPlanDrafts' | 'setPlanEditors' | 'claimPlanDraft' | 'releasePlanDraft' | 'finishPlanDraft' | 'leavePlanDraft'> => ({
  async savePlanDraft(input) {
    // Your own photo is a file on this phone: the others can't see that.
    const cover = isLocalUri(input.coverImageUrl) ? await upload('covers', await me(), input.coverImageUrl) : input.coverImageUrl;
    const { data, error } = await getSupabase().rpc('save_plan_draft', {
      p: { id: input.id ?? null, rev: input.rev ?? null, title: input.title.trim(), cover_image_url: cover, draft: { ...input.draft, coverImageUrl: cover } },
    });
    if (error?.message.includes('plan_changed')) return null;
    fail(error);
    const r = data as { id: string; rev: number };
    return { id: r.id, rev: r.rev, coverImageUrl: cover };
  },

  async getPlanDraft(id) {
    const { data, error } = await getSupabase().rpc('get_plan_draft', { p_id: id });
    fail(error);
    const d = data as DraftRow | null;
    if (!d) return null;
    return {
      id: d.id,
      rev: d.rev,
      mine: d.mine,
      status: d.status,
      eventId: d.event_id,
      draft: d.draft,
      updatedAt: d.updated_at,
      updatedByName: d.updated_by_name,
      organizer: toPerson(d.organizer),
      editors: d.editors.map(toPerson),
      people: d.people.map(toPerson),
    };
  },

  async listPlanDrafts() {
    const { data, error } = await getSupabase().rpc('list_plan_drafts');
    fail(error);
    type Row = { id: string; title: string; cover_image_url: string | null; mine: boolean; updated_at: string; organizer_name: string };
    return ((data ?? []) as Row[]).map((d): PlanDraftRow => ({ id: d.id, title: d.title, coverImageUrl: d.cover_image_url, mine: d.mine, updatedAt: d.updated_at, organizerName: d.organizer_name }));
  },

  async setPlanEditors(id, userIds) {
    const { error } = await getSupabase().rpc('set_plan_editors', { p_id: id, p_user_ids: userIds });
    fail(error);
  },

  async claimPlanDraft(id, rev) {
    const { data, error } = await getSupabase().rpc('claim_plan_draft', { p_id: id, p_rev: rev });
    if (error?.message.includes('plan_changed')) return 'changed';
    fail(error);
    return { eventId: (data as { event_id: string | null }).event_id };
  },

  async releasePlanDraft(id) {
    const { data, error } = await getSupabase().rpc('release_plan_draft', { p_id: id });
    fail(error);
    return (data as string | null) ?? null;
  },

  async finishPlanDraft(id, eventId) {
    const { data, error } = await getSupabase().rpc('finish_plan_draft', { p_id: id, p_event_id: eventId });
    fail(error);
    return ((data ?? []) as { guest_id: string; name: string; token: string }[]).map((g) => ({ guestId: g.guest_id, name: g.name, token: g.token }));
  },

  async leavePlanDraft(id) {
    const { error } = await getSupabase().rpc('leave_plan_draft', { p_id: id });
    fail(error);
  },
});
