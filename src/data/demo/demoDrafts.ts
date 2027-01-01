import { addDays, today } from '@/lib/dates';
import { defaultCover } from '@/lib/categories';
import type { Repository } from '../repository';
import type { AppNotification, Person, PlanDraft, PlannerEvent } from '../types';

export type DemoDraftsDeps = {
  wait: (ms?: number) => Promise<void>;
  uid: (prefix: string) => string;
  now: () => string;
  meId: () => string;
  signedIn: () => boolean;
  /** Someone with an account, or a guest I know. */
  person: (id: string) => Person | undefined;
  canAdd: (id: string) => boolean;
  findEvent: (id: string) => PlannerEvent;
  notify: (userId: string, n: Omit<AppNotification, 'id' | 'createdAt'>) => void;
};

type DemoDraft = Pick<PlanDraft, 'id' | 'rev' | 'status' | 'eventId' | 'draft' | 'updatedAt'> & {
  organizerId: string;
  editorIds: string[];
  added: string[];
  updatedBy: string;
  title: string;
  coverImageUrl: string;
};

const first = (name: string | undefined) => name?.split(' ')[0] || 'Noen';
const ids = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

/** «Lagre og send senere» in the demo: the same rules as 20270112000001_plan_drafts.sql. Maja has asked Emma for help with one. */
export function createDemoDrafts(d: DemoDraftsDeps): Pick<Repository, 'savePlanDraft' | 'getPlanDraft' | 'listPlanDrafts' | 'setPlanEditors' | 'claimPlanDraft' | 'releasePlanDraft' | 'finishPlanDraft' | 'leavePlanDraft'> {
  const cover = defaultCover('dinner');
  const drafts: DemoDraft[] = [
    {
      id: 'dr-vin',
      rev: 1,
      status: 'open',
      eventId: null,
      organizerId: 'u-maja',
      editorIds: ['u-emma'],
      added: ['u-sofie', 'u-ida', 'u-nora'],
      updatedBy: 'u-maja',
      updatedAt: d.now(),
      title: 'Vinkveld hos Maja',
      coverImageUrl: cover,
      draft: {
        title: 'Vinkveld hos Maja',
        category: 'dinner',
        coverImageUrl: cover,
        dateMode: 'poll',
        optionDates: [addDays(today(), 23), addDays(today(), 24), addDays(today(), 30)],
        timeHint: 'exact',
        startTime: '19:00',
        placeName: 'Hos Maja',
        memberIds: ['u-sofie', 'u-ida', 'u-nora'],
        // «Med appen»: what a helper can and can't do with it.
        appRequired: true,
      },
    },
  ];
  const role = (x: DemoDraft) => (x.organizerId === d.meId() ? 'owner' : x.editorIds.includes(d.meId()) ? 'editor' : null);
  const mine = (id: string) => {
    const x = drafts.find((y) => y.id === id);
    if (!x || x.organizerId !== d.meId()) throw new Error('not_found');
    return x;
  };
  const people = (list: string[]) => list.map(d.person).filter((p): p is Person => !!p);
  const addedNow = (draft: Record<string, unknown>, before: string[]) => [...new Set([...ids(draft.memberIds), ...ids(draft.guestIds)])].filter((id) => before.includes(id) || d.canAdd(id));

  return {
    async savePlanDraft(input) {
      await d.wait(300);
      const draft = structuredClone(input.draft);
      const title = input.title.trim() || 'Uten navn';
      if (!input.id) {
        const id = d.uid('dr');
        drafts.unshift({ id, rev: 1, status: 'open', eventId: null, organizerId: d.meId(), editorIds: [], added: addedNow(draft, []), updatedBy: d.meId(), updatedAt: d.now(), title, coverImageUrl: input.coverImageUrl, draft });
        return { id, rev: 1, coverImageUrl: input.coverImageUrl };
      }
      const x = drafts.find((y) => y.id === input.id);
      if (!x || !role(x)) throw new Error('not_found');
      if (x.status !== 'open') throw new Error(x.status === 'sending' ? 'plan_sending' : 'plan_sent');
      if (x.rev !== input.rev) return null;
      draft.appRequired = role(x) === 'editor' ? !!x.draft.appRequired : (draft.appRequired ?? !!x.draft.appRequired);
      if (role(x) === 'editor') Object.assign(draft, { groupId: x.draft.groupId ?? null, saveAsGroup: x.draft.saveAsGroup ?? false, groupName: x.draft.groupName ?? '' });
      Object.assign(x, { rev: x.rev + 1, title, coverImageUrl: input.coverImageUrl, added: addedNow(draft, x.added), draft, updatedBy: d.meId(), updatedAt: d.now() });
      return { id: x.id, rev: x.rev, coverImageUrl: input.coverImageUrl };
    },
    async getPlanDraft(id) {
      await d.wait(150);
      const x = drafts.find((y) => y.id === id);
      if (!x || !role(x)) return null;
      return {
        id,
        rev: x.rev,
        mine: role(x) === 'owner',
        status: x.status,
        eventId: x.eventId,
        draft: structuredClone(x.draft),
        updatedAt: x.updatedAt,
        updatedByName: x.updatedBy === d.meId() ? null : first(d.person(x.updatedBy)?.name),
        organizer: people([x.organizerId])[0],
        editors: people(x.editorIds),
        people: people(x.added),
      };
    },
    async listPlanDrafts() {
      await d.wait(120);
      if (!d.signedIn()) return [];
      return drafts
        .filter((x) => role(x) && x.status !== 'sent')
        .map((x) => ({ id: x.id, title: x.title, coverImageUrl: x.coverImageUrl, mine: role(x) === 'owner', updatedAt: x.updatedAt, organizerName: first(d.person(x.organizerId)?.name) }));
    },
    async setPlanEditors(id, userIds) {
      await d.wait(200);
      const x = mine(id);
      const next = [...new Set(userIds)].filter((u) => u !== d.meId() && (x.editorIds.includes(u) || d.canAdd(u)));
      for (const u of next.filter((y) => !x.editorIds.includes(y)))
        d.notify(u, { type: 'invited', title: `${first(d.person(d.meId())?.name)} vil ha deg med på å planlegge ${x.title}`, body: 'Den er ikke sendt til gjestene ennå. Se over og legg til det du vil.', url: `/utkast/${id}` });
      x.editorIds = next;
    },
    async claimPlanDraft(id, rev) {
      await d.wait(100);
      const x = mine(id);
      if (x.status === 'sent') return { eventId: x.eventId };
      if (x.status === 'sending') throw new Error('plan_sending');
      if (x.rev !== rev) return 'changed';
      x.status = 'sending';
      return { eventId: null };
    },
    async releasePlanDraft(id) {
      const x = mine(id);
      if (x.status === 'sending') x.status = 'open';
      return x.eventId;
    },
    async finishPlanDraft(id, eventId) {
      await d.wait(100);
      const x = mine(id);
      const e = d.findEvent(eventId);
      for (const p of people([...new Set([...x.added, ...x.editorIds])]).filter((y) => !y.isGuest)) {
        if (!e.members.some((m) => m.userId === p.id)) e.members.push({ id: d.uid('m'), person: p, userId: p.id, role: 'guest', status: 'invited', unavailableOptionIds: [], invitedBy: d.meId() });
      }
      for (const m of e.members) if (m.userId && x.editorIds.includes(m.userId)) m.isCohost = true;
      Object.assign(x, { status: 'sent', eventId, draft: {}, added: [] });
      return [];
    },
    async leavePlanDraft(id) {
      await d.wait(150);
      const i = drafts.findIndex((y) => y.id === id);
      if (i < 0) return;
      if (role(drafts[i]) === 'owner') drafts.splice(i, 1);
      else drafts[i].editorIds = drafts[i].editorIds.filter((u) => u !== d.meId());
    },
  };
}
