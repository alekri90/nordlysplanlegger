import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { useIsSignedIn, useMe } from '@/state/session';
import { repo } from './index';
import { queryClient } from './queryClient';
import type { GuestResponseInput, PollSetup, ProfilePatch, SeriesBasics } from './repository';
import { roleActivity, type ActivityTypeId } from '@/lib/activities';
import { firstEventInput, nextEventInput, okDates, type ClearanceInviteMode } from '@/lib/clearance';
import { periodLabelFor } from '@/lib/dates';
import { withGangPlans } from '@/lib/gangPlans';
import { parseInviteChannel, rememberInviteChannel } from '@/lib/inviteChannel';
import type { SignupAction } from '@/lib/festivalSignup';
import type { Price } from '@/lib/price';
import type { BringEdit, BringGift, CatalogInterest, DoneMarks, InterestStatus, FestivalAnswerInput, FestivalManage, FestivalPreAction, FestivalSetup, BringItemInput, CompanyInvite, PartyInput, TripAnswerInput, TripDecision, TripJoinInput, TripLinkInput, TripMoveAction, TripSetup, TripSuggestAction, CategoryId, CinemaAction, PaymentAction, CreatePollInput, ExpenseAction, OptionDetail, PollRef, ReactionEmoji, ActivityDetailsData, KitRef, AddMembersInput, CreateClearanceInput, CreateEventInput, CreateGroupInput, DateClearance, Group, SavePlanDraftInput, EventPatch, GuestInvite, GroupPatch, GroupRole, MyPhone, NotificationPreferences, PlannerEvent, ReportInput, Venue } from './types';

export { queryClient };

export const keys = {
  events: ['events'] as const,
  event: (id: string) => ['event', id] as const,
  invite: (token: string) => ['invite', token] as const,
  groups: ['groups'] as const,
  group: (id: string) => ['group', id] as const,
  people: ['people'] as const,
  friends: ['friends'] as const,
  friendRequests: ['friendRequests'] as const,
  notifications: ['notifications'] as const,
  prefs: ['prefs'] as const,
  questions: ['questions'] as const,
  eventPeople: (id: string) => ['eventPeople', id] as const,
  canGetPush: ['canGetPush'] as const,
  appOwner: (userId: string) => ['appOwner', userId] as const,
  ownerStats: (withoutMe: boolean) => ['ownerStats', withoutMe] as const,
};

/** Everything that depends on events/groups. Called after any write. (Who owns the app doesn't.) */
export function invalidateAll(qc: QueryClient) {
  return qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'appOwner' });
}

// --- Queries ---------------------------------------------------------------

/** Held back for «inviter senere» (an Aufguss waiting for its sauna master): not an event yet. */
const notHeld = (events: PlannerEvent[]) => events.filter((e) => !e.activityRole?.hold);

/**
 * My events. Events held back until a role is confirmed are left out – they show up by themselves
 * when the sauna master says yes. `includeHeld` for the request overview, which shows them all.
 */
export function useEvents({ includeHeld = false }: { includeHeld?: boolean } = {}) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.events, queryFn: () => repo.listEvents(), enabled: signedIn, select: includeHeld ? undefined : notHeld });
}

export function useEvent(id: string | undefined) {
  return useQuery({ queryKey: keys.event(id ?? ''), queryFn: () => repo.getEvent(id!), enabled: !!id });
}

/** Keeps an event fresh while it's on screen (new answers arrive live). */
export function useEventRealtime(id: string | undefined, onChange?: () => void) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!id) return;
    return repo.subscribeToEvent(id, () => {
      qc.invalidateQueries({ queryKey: keys.event(id) });
      qc.invalidateQueries({ queryKey: keys.eventPeople(id) });
      qc.invalidateQueries({ queryKey: keys.events });
      qc.invalidateQueries({ queryKey: keys.notifications });
      onChange?.();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, qc]);
}

export function useInvite(token: string | undefined) {
  return useQuery({ queryKey: keys.invite(token ?? ''), queryFn: () => repo.getInvite(token!), enabled: !!token });
}

export function useGroups() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.groups, queryFn: () => repo.listGroups(), enabled: signedIn });
}

export function useGroup(id: string | undefined) {
  return useQuery({ queryKey: keys.group(id ?? ''), queryFn: () => repo.getGroup(id!), enabled: !!id });
}

/** Gangs, with plans most of the gang is in counted as theirs (see withGangPlans). */
/**
 * The open link I share: my own, so an answer through it says who invited. The organizer's is the plan's link.
 * Null while I or my link is being fetched; if that fails, the plan's link still works.
 */
export function useInviteLink(event: Pick<PlannerEvent, 'id' | 'organizer' | 'inviteToken'>, enabled: boolean): string | null {
  const me = useMe();
  const own = me?.id !== event.organizer.id;
  const mine = useQuery({ queryKey: ['inviteLink', event.id, me?.id], queryFn: () => repo.getMyInviteLink(event.id), enabled: enabled && own && !!me, staleTime: Infinity, retry: 1 });
  if (!own) return event.inviteToken;
  return mine.data ?? (mine.isError ? event.inviteToken : null);
}

export function useGangPlans(groups: Group[] | undefined): Group[] | undefined {
  const events = useEvents();
  return useMemo(() => groups?.map((g) => withGangPlans(g, events.data)), [groups, events.data]);
}

/** One gang, the same way as useGangPlans. */
export function useGangPlan(group: Group | undefined): Group | undefined {
  const events = useEvents();
  return useMemo(() => (group ? withGangPlans(group, events.data) : undefined), [group, events.data]);
}

/** People you've planned with, most recent first. */
export function useRecentPeople() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.people, queryFn: () => repo.listRecentPeople(), enabled: signedIn });
}

// --- Friends -----------------------------------------------------------------

export function useFriends() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.friends, queryFn: () => repo.listFriends(), enabled: signedIn });
}

/** What friends are going to in Oppdag, and what you have tapped yourself. */
export function useInterest() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['interest'], queryFn: () => repo.listInterest(), enabled: signedIn });
}

/** Shown at once; put back if it wasn't saved. */
export function useSetInterest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ item, status }: { item: string; status: InterestStatus | null }) => repo.setInterest(item, status),
    onMutate: async ({ item, status }) => {
      await qc.cancelQueries({ queryKey: ['interest'] });
      const before = qc.getQueryData<CatalogInterest>(['interest']);
      if (before) {
        const { [item]: _was, ...mine } = before.mine;
        qc.setQueryData<CatalogInterest>(['interest'], { ...before, mine: status ? { ...mine, [item]: status } : mine });
      }
      return { before };
    },
    onError: (_e, _input, context) => context?.before && qc.setQueryData(['interest'], context.before),
    onSettled: () => qc.invalidateQueries({ queryKey: ['interest'] }),
  });
}

/** What you have ticked as done in Oppdag yourself. With your plans as well: useDone in components/discover. */
export function useDoneMarks() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['done'], queryFn: () => repo.listDone(), enabled: signedIn });
}

/** Shown at once; put back if it wasn't saved. */
export function useSetDone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ item, done }: { item: string; done: boolean | null }) => repo.setDone(item, done),
    onMutate: async ({ item, done }) => {
      await qc.cancelQueries({ queryKey: ['done'] });
      const before = qc.getQueryData<DoneMarks>(['done']);
      if (before) {
        const { [item]: _was, ...rest } = before;
        qc.setQueryData<DoneMarks>(['done'], done === null ? rest : { ...rest, [item]: { done, at: new Date().toISOString() } });
      }
      return { before };
    },
    onError: (_e, _input, context) => context?.before && qc.setQueryData(['done'], context.before),
    onSettled: () => qc.invalidateQueries({ queryKey: ['done'] }),
  });
}

export function useFriendRequests() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.friendRequests, queryFn: () => repo.listFriendRequests(), enabled: signedIn });
}

/** Keeps friend lists and requests live while mounted. */
export function useFriendsRealtime() {
  const qc = useQueryClient();
  const signedIn = useIsSignedIn();
  useEffect(() => {
    if (!signedIn) return;
    return repo.subscribeToFriends(() => {
      qc.invalidateQueries({ queryKey: keys.friends });
      qc.invalidateQueries({ queryKey: keys.friendRequests });
      qc.invalidateQueries({ queryKey: ['profile'] });
      qc.invalidateQueries({ queryKey: ['search'] });
      qc.invalidateQueries({ queryKey: keys.notifications });
    });
  }, [qc, signedIn]);
}

/** The one with this mobile number (E.164), when they let themselves be found by it. */
export function usePersonByPhone(phone: string | null) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['searchPhone', phone], queryFn: () => repo.matchContacts([phone!]), enabled: signedIn && !!phone, staleTime: 60_000 });
}

export function useSearchPeople(query: string) {
  const signedIn = useIsSignedIn();
  const q = query.trim();
  return useQuery({
    queryKey: ['search', q],
    queryFn: () => repo.searchPeople(q),
    enabled: signedIn && q.replace(/^@/, '').length >= 2,
    placeholderData: (prev) => prev,
    staleTime: 10_000,
  });
}

export function usePeopleYouMayKnow() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['pymk'], queryFn: () => repo.peopleYouMayKnow(), enabled: signedIn });
}

export function usePublicProfile(by: { username: string } | { userId: string } | null) {
  const key = by ? ('username' in by ? `@${by.username.toLowerCase()}` : by.userId) : '';
  return useQuery({ queryKey: ['profile', key], queryFn: () => repo.getPublicProfile(by!), enabled: !!by });
}

/** Invalidate everything that shows friendship state. */
function invalidateSocial(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: keys.friends });
  qc.invalidateQueries({ queryKey: keys.friendRequests });
  qc.invalidateQueries({ queryKey: ['profile'] });
  qc.invalidateQueries({ queryKey: ['search'] });
  qc.invalidateQueries({ queryKey: ['pymk'] });
  qc.invalidateQueries({ queryKey: ['friendshipStates'] });
  qc.invalidateQueries({ queryKey: ['interest'] });
}

export function useSendFriendRequest() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (userId: string) => repo.sendFriendRequest(userId), onSuccess: () => invalidateSocial(qc) });
}

export function useRespondFriendRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ requestId, accept }: { requestId: string; accept: boolean }) => repo.respondFriendRequest(requestId, accept),
    onSuccess: () => invalidateSocial(qc),
  });
}

export function useRemoveFriend() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (userId: string) => repo.removeFriend(userId), onSuccess: () => invalidateSocial(qc) });
}

export function useBlocked() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['blocked'], queryFn: () => repo.listBlocked(), enabled: signedIn });
}

/** Blocking changes what you see almost everywhere, so everything is refreshed. */
export function useBlockUser() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (userId: string) => repo.blockUser(userId), onSuccess: () => invalidateAll(qc) });
}

export function useUnblockUser() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (userId: string) => repo.unblockUser(userId), onSuccess: () => invalidateAll(qc) });
}

export function useReport() {
  return useMutation({ mutationFn: (input: ReportInput) => repo.report(input) });
}

/** Friendship with each of these people (e.g. the members of a group). */
export function useFriendshipStates(userIds: string[]) {
  const signedIn = useIsSignedIn();
  const ids = [...new Set(userIds)].sort();
  return useQuery({ queryKey: ['friendshipStates', ids.join(',')], queryFn: () => repo.getFriendshipStates(ids), enabled: signedIn && ids.length > 0 });
}

export function useInviteSuggestions(category: string | undefined, title: string | undefined) {
  const signedIn = useIsSignedIn();
  return useQuery({
    queryKey: ['suggest', category ?? '', (title ?? '').trim().toLowerCase()],
    queryFn: () => repo.suggestInvitees(category, title),
    enabled: signedIn,
    staleTime: 60_000,
  });
}

export function useNotifications() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.notifications, queryFn: () => repo.listNotifications(), enabled: signedIn });
}

export function useNotificationPreferences() {
  return useQuery({ queryKey: keys.prefs, queryFn: () => repo.getNotificationPreferences() });
}

// --- Mutations ---------------------------------------------------------------

export function useCreateEvent() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (input: CreateEventInput) => repo.createEvent(input), onSuccess: () => invalidateAll(qc) });
}

export function useUpdateEvent(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (patch: EventPatch) => repo.updateEvent(id, patch), onSuccess: () => invalidateAll(qc) });
}

export function useLockDate(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (optionId: string) => repo.lockDate(eventId, optionId), onSuccess: () => invalidateAll(qc) });
}

export function useStartPoll(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ dates, setup }: { dates: string[]; setup?: PollSetup }) => repo.startPoll(eventId, dates, setup), onSuccess: () => invalidateAll(qc) });
}

export function useCreateEventSeries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, config }: { eventId: string; config: Parameters<typeof repo.createEventSeries>[1] }) => repo.createEventSeries(eventId, config),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useSetSeriesCover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ seriesId, coverImageUrl, eventId }: { seriesId: string; coverImageUrl: string; eventId: string }) => repo.setSeriesCover(seriesId, coverImageUrl, eventId),
    onSuccess: () => invalidateAll(qc),
  });
}

/** «Minn på» / «Purr nå». With a date set (`dated`), everyone who lacks something; else those who haven't answered. */
export function useRemindPending(eventId: string, dated: boolean) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => (dated ? repo.kitRemind(eventId) : repo.remindPending(eventId)),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: keys.event(eventId) }), qc.invalidateQueries({ queryKey: ['kit'] })]),
  });
}

/** The organizer's side of the list: give things away, tell about it, and whether the app reminds by itself. */
export function useTaskActions(eventId: string) {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ['kit'] });
  return {
    give: useMutation({ mutationFn: (gifts: BringGift[]) => repo.kitBringGive(eventId, gifts), onSettled: done }),
    edit: useMutation({ mutationFn: ({ itemId, edit }: { itemId: string; edit: BringEdit }) => repo.kitBringEdit(itemId, edit), onSettled: done }),
    notify: useMutation({ mutationFn: (itemId: string) => repo.kitBringNotify(itemId) }),
    tell: useMutation({ mutationFn: () => repo.kitTell(eventId), onSuccess: done }),
    setRemind: useMutation({ mutationFn: (on: boolean) => repo.kitSetRemind(eventId, on), onSuccess: done }),
  };
}

/** Organizer side: who gets notifications, and when each was last asked to invite. */
export function useEventPeopleStatus(eventId: string, enabled: boolean) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.eventPeople(eventId), queryFn: () => repo.getEventPeopleStatus(eventId), enabled: enabled && signedIn });
}

export function useAskToInvite(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (memberId: string) => repo.askToInvite(memberId), onSettled: () => qc.invalidateQueries({ queryKey: keys.eventPeople(eventId) }) });
}

export function useAnnounceFreePlaces(eventId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, memberIds }: { body: string; memberIds: string[] | null }) => repo.announceFreePlaces(eventId, body, memberIds),
    onSettled: () => qc.invalidateQueries({ queryKey: ['eventMessages', eventId] }),
  });
}

export function useCanGetPushQuery(enabled = true) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.canGetPush, queryFn: () => repo.canGetPush(), enabled: enabled && signedIn });
}

/** Can a notification reach me on some phone? Undefined until we know. */
export function useCanGetPush(enabled = true) {
  return useCanGetPushQuery(enabled).data;
}

/** Am I the owner of the app? Asked once; false until we know, and when it can't be asked. */
export function useIsAppOwner() {
  const signedIn = useIsSignedIn();
  const me = useMe();
  return useQuery({ queryKey: keys.appOwner(me?.id ?? ''), queryFn: () => repo.isAppOwner(), enabled: signedIn, staleTime: Infinity, retry: false });
}

/** The numbers on «Statistikk». Keeps the old ones on screen while the other view is fetched. */
export function useOwnerStats(withoutMe: boolean, enabled: boolean) {
  return useQuery({ queryKey: keys.ownerStats(withoutMe), queryFn: () => repo.getOwnerStats(withoutMe), enabled, placeholderData: (previous) => previous });
}

export function useAddEventMembers(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (userIds: string[]) => repo.addEventMembers(eventId, userIds), onSuccess: () => invalidateAll(qc) });
}

export function useMyPhone() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['myPhone'], queryFn: () => repo.getMyPhone(), enabled: signedIn });
}

export function useSetMyPhone() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (value: MyPhone) => repo.setMyPhone(value), onSuccess: (_d, value) => qc.setQueryData(['myPhone'], value) });
}

export function useRemoveEventMember() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (memberId: string) => repo.removeEventMember(memberId), onSuccess: () => invalidateAll(qc) });
}

export function useSetMemberAnswer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, status }: { memberId: string; status: 'attending' | 'declined' | 'invited' }) => repo.setMemberAnswer(memberId, status),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useRenameGuest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, name }: { memberId: string; name: string }) => repo.renameGuest(memberId, name),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useSetMemberPaysShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, paysShare }: { memberId: string; paysShare: boolean }) => repo.setMemberPaysShare(memberId, paysShare),
    onSuccess: () => invalidateAll(qc),
  });
}

/** A date ahead in a series: cancel it (or take it back), or end the series from it. */
export function useSeriesDateActions() {
  const qc = useQueryClient();
  const skip = useMutation({
    mutationFn: ({ seriesId, date, skip }: { seriesId: string; date: string; skip: boolean }) => repo.skipSeriesDate(seriesId, date, skip),
    onSuccess: () => invalidateAll(qc),
  });
  const endFrom = useMutation({
    mutationFn: ({ seriesId, date }: { seriesId: string; date: string }) => repo.endSeriesFrom(seriesId, date),
    onSuccess: () => invalidateAll(qc),
  });
  return { skip, endFrom };
}

export function useSetSeriesBasics() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ seriesId, basics }: { seriesId: string; basics: SeriesBasics }) => repo.setSeriesBasics(seriesId, basics),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useUpdateEventSeries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ seriesId, patch }: { seriesId: string; patch: Parameters<typeof repo.updateEventSeries>[1] }) => repo.updateEventSeries(seriesId, patch),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useEventMessages(eventId: string | undefined) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['eventMessages', eventId ?? ''], queryFn: () => repo.listEventMessages(eventId!), enabled: signedIn && !!eventId });
}

export function usePostEventMessage(eventId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => repo.postEventMessage(eventId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['eventMessages', eventId] }),
  });
}

/** Marks messages as seen when they've been shown (for the organizer's "sett av"). */
export function useMarkMessagesSeen(eventId: string | undefined, newestAt: string | undefined) {
  useEffect(() => {
    if (eventId && newestAt) repo.markEventMessagesSeen(eventId).catch(() => {});
  }, [eventId, newestAt]);
}

export function useAddEventPhotos(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (uris: string[]) => repo.addEventPhotos(eventId, uris), onSuccess: () => invalidateAll(qc) });
}

export function useSetRsvp(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (attending: boolean) => repo.setRsvp(eventId, attending), onSuccess: () => invalidateAll(qc) });
}

export function useCancelEvent(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => repo.cancelEvent(eventId), onSuccess: () => invalidateAll(qc) });
}

export function useDeleteEvent(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => repo.deleteEvent(eventId), onSuccess: () => invalidateAll(qc) });
}

export function useSubmitAvailability(token: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (input: GuestResponseInput) => repo.submitAvailability(token, input), onSuccess: () => invalidateAll(qc) });
}

/** The invitation was opened through this channel (the link's ?c=…): remembered for the answer, and counted once. */
export function trackInviteOpened(token: string, rawChannel: unknown) {
  rememberInviteChannel(token, parseInviteChannel(rawChannel));
  void repo.recordInviteChannel(token, 'opened');
}

export function useSubmitRsvp(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ attending, name }: { attending: boolean; name?: string }) => repo.submitRsvp(token, attending, name),
    onSuccess: () => invalidateAll(qc),
  });
}

/** «Registrer deg» through a link: on the plan, and asked afterwards. */
export function useJoinPlan(token: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (name?: string) => repo.joinPlan(token, name), onSuccess: () => invalidateAll(qc) });
}

export function useCreateGroup() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (input: CreateGroupInput) => repo.createGroup(input), onSuccess: () => invalidateAll(qc) });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (patch: ProfilePatch) => repo.updateProfile(patch), onSuccess: () => invalidateAll(qc) });
}

export function useUpdateGroup(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (patch: GroupPatch) => repo.updateGroup(id, patch), onSuccess: () => invalidateAll(qc) });
}

/** A friend's friends-visible groups you can ask to join. */
export function useVisibleGroups(userId: string | undefined) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['visibleGroups', userId ?? ''], queryFn: () => repo.listVisibleGroups(userId!), enabled: signedIn && !!userId });
}

export function useAskToJoinGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ groupId, ask }: { groupId: string; ask: boolean }) => repo.askToJoinGroup(groupId, ask),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['visibleGroups'] }),
  });
}

/** Admins: who is asking to join (empty for everyone else). */
export function useGroupJoinRequests(groupId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ['groupJoinRequests', groupId ?? ''], queryFn: () => repo.listGroupJoinRequests(groupId!), enabled: enabled && !!groupId });
}

export function useRespondGroupJoinRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ requestId, accept }: { requestId: string; accept: boolean }) => repo.respondGroupJoinRequest(requestId, accept),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['groupJoinRequests'] });
      invalidateAll(qc);
    },
  });
}

export function useAddGroupMembers(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (input: AddMembersInput) => repo.addGroupMembers(id, input), onSuccess: () => invalidateAll(qc) });
}

export function useRemoveGroupMember(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (memberId: string) => repo.removeGroupMember(id, memberId), onSuccess: () => invalidateAll(qc) });
}

export function useSetGroupMemberRole(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: Exclude<GroupRole, 'owner'> }) => repo.setGroupMemberRole(id, memberId, role),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useLeaveGroup(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => repo.leaveGroup(id), onSuccess: () => invalidateAll(qc) });
}

/** My own invite link token for a group (stable, created on first use). */
export function useGroupInviteToken(groupId: string | undefined) {
  return useQuery({ queryKey: ['groupInviteToken', groupId ?? ''], queryFn: () => repo.getGroupInviteToken(groupId!), enabled: !!groupId, staleTime: Infinity });
}

export function useGroupInvite(token: string | undefined) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['groupInvite', token ?? '', signedIn], queryFn: () => repo.getGroupInvite(token!), enabled: !!token });
}

export function useJoinGroup() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (token: string) => repo.joinGroup(token), onSuccess: () => invalidateAll(qc) });
}

export function useSetNotificationPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: NotificationPreferences) => repo.setNotificationPreferences(p),
    // The switch moves at once; if saving fails it goes back, so the screen never shows what is not saved.
    onMutate: (p) => {
      const previous = qc.getQueryData<NotificationPreferences>(keys.prefs);
      qc.setQueryData(keys.prefs, p);
      return { previous };
    },
    onError: (_e, _p, ctx) => {
      if (ctx?.previous) qc.setQueryData(keys.prefs, ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys.prefs }),
  });
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({ meta: { quiet: true }, mutationFn: () => repo.markNotificationsRead(), onSuccess: () => qc.invalidateQueries({ queryKey: keys.notifications }) });
}

// --- «Lagre og send senere» --------------------------------------------------

export function usePlanDrafts() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['planDrafts'], queryFn: () => repo.listPlanDrafts(), enabled: signedIn });
}

export function usePlanDraft(id: string | undefined) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['planDraft', id], queryFn: () => repo.getPlanDraft(id!), enabled: !!id && signedIn });
}

function usePlanDraftAction<T, R>(run: (input: T) => Promise<R>) {
  const qc = useQueryClient();
  // Also when it failed: someone else may have changed it or sent it.
  // Without a net it says so at once: the page waits for it before it opens the next step.
  return useMutation({
    mutationFn: run,
    networkMode: 'always',
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ['planDrafts'] }), qc.invalidateQueries({ queryKey: ['planDraft'] })]),
  });
}
export const useSavePlanDraft = () => usePlanDraftAction((input: SavePlanDraftInput) => repo.savePlanDraft(input));
export const useSetPlanEditors = () => usePlanDraftAction(({ id, userIds }: { id: string; userIds: string[] }) => repo.setPlanEditors(id, userIds));
export const useLeavePlanDraft = () => usePlanDraftAction((id: string) => repo.leavePlanDraft(id));

// --- «Avklar med noen først» ------------------------------------------------

export function useDateClearances() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['dateClearances'], queryFn: () => repo.listDateClearances(), enabled: signedIn });
}

export function useDateClearance(id: string | undefined) {
  return useQuery({ queryKey: ['dateClearance', id], queryFn: () => repo.getDateClearance(id!), enabled: !!id });
}

export function useClearanceByToken(token: string | undefined) {
  return useQuery({ queryKey: ['clearanceView', token], queryFn: () => repo.getClearanceByToken(token!), enabled: !!token });
}

export function useCreateDateClearance() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (input: CreateClearanceInput) => repo.createDateClearance(input), onSuccess: () => invalidateAll(qc) });
}

export function useAnswerDateClearance(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ okDates: ok, reply }: { okDates: string[]; reply?: string | null }) => repo.answerDateClearance(token, ok, reply),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useCancelDateClearance() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => repo.cancelDateClearance(id), onSuccess: () => invalidateAll(qc) });
}

/**
 * The key person has answered: make the event(s) from what the organizer chose in the create flow.
 * `inviteNow: false` makes them without inviting anyone yet (the organizer invites later).
 * The key person is on every event: with an account as co-host, otherwise as a guest who said yes.
 * Either way they don't share the cost when there is a price.
 */
export async function inviteFromClearance(c: DateClearance, mode: ClearanceInviteMode, inviteNow = true) {
  const dates = okDates(c.days);
  if (!dates.length) throw new Error('Ingen av dagene passet');
  const key = c.keyUserId;
  const keyGuestName = key ? null : c.keyName.trim().slice(0, 60);
  const people = inviteNow ? c.draft : { ...c.draft, groupId: null, memberIds: [], guestIds: [], guestNames: [], saveAsGroupName: null };
  const draft = {
    ...people,
    memberIds: key && !people.memberIds.includes(key) ? [...people.memberIds, key] : people.memberIds,
    guestNames: keyGuestName ? [...(people.guestNames ?? []), keyGuestName] : people.guestNames,
  };
  const first = await repo.createEvent(firstEventInput(draft, dates, mode));
  const made = [first];
  if (mode === 'each') for (const date of dates.slice(1)) made.push(await repo.createEvent(nextEventInput(draft, date, first)));
  const keyGuestId = keyGuestName ? first.guests.find((g) => g.name === keyGuestName)?.guestId : undefined;
  const fixed = mode === 'each' || dates.length === 1;
  // The events are made and people are invited. What fails from here is told (`incomplete`), so nobody makes them all once more.
  let incomplete = made.some((r) => r.incomplete);
  for (const r of made) {
    try {
      if (draft.maxParticipants || draft.guestsCanInvite || draft.appRequired || draft.price) {
        await repo.updateEvent(r.eventId, {
          ...(draft.maxParticipants && { maxParticipants: draft.maxParticipants }),
          ...(draft.guestsCanInvite && { guestsCanInvite: true }),
          ...(draft.appRequired && { appRequired: true }),
          ...(draft.price && { price: draft.price }),
        });
      }
      if (key) await repo.setEventPeople(r.eventId, { cohostIds: [key], reservedIds: [] });
      if (draft.price || (keyGuestId && fixed)) {
        const m = (await repo.getEvent(r.eventId)).members.find((x) => (key ? x.userId === key : x.person.id === keyGuestId));
        if (m && draft.price) await repo.setMemberPaysShare(m.id, false);
        // A key person without the app already said these days work.
        if (m && keyGuestId && fixed) await repo.setMemberAnswer(m.id, 'attending');
      }
    } catch {
      incomplete = true;
    }
  }
  await repo.finishDateClearance(c.id, made.map((r) => r.eventId));
  return { first, count: made.length, incomplete };
}

export function useInviteFromClearance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clearance, mode, inviteNow = true }: { clearance: DateClearance; mode: ClearanceInviteMode; inviteNow?: boolean }) => inviteFromClearance(clearance, mode, inviteNow),
    onSuccess: () => invalidateAll(qc),
  });
}

/**
 * Invite the same people to several events at once (all the days from a clearance). Guests without
 * an account are made once and get a personal link for each event.
 */
export async function inviteToEvents(eventIds: string[], userIds: string[], guestNames: string[]) {
  let added = 0;
  const links: { eventId: string; guests: GuestInvite[] }[] = [];
  let guests: { guestId: string; name: string }[] = [];
  for (const [i, eventId] of eventIds.entries()) {
    if (userIds.length) {
      const n = await repo.addEventMembers(eventId, userIds);
      if (i === 0) added = n;
    }
    const g = i === 0 ? await repo.addEventGuests(eventId, guestNames) : await repo.addEventGuests(eventId, [], guests);
    if (i === 0) guests = g.map(({ guestId, name }) => ({ guestId, name }));
    if (g.length) links.push({ eventId, guests: g });
  }
  return { added, links };
}

// --- Activity types: venues and a role confirmed per date (Aufguss: the sauna master) ---------

export function useVenues(activityType: string | null | undefined) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['venues', activityType], queryFn: () => repo.listVenues(activityType!), enabled: signedIn && !!activityType });
}

export function useSaveVenue() {
  const qc = useQueryClient();
  return useMutation({ meta: { quiet: true }, mutationFn: (v: Omit<Venue, 'id'> & { id?: string }) => repo.saveVenue(v), onSuccess: () => qc.invalidateQueries({ queryKey: ['venues'] }) });
}

export function useDeleteVenue() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => repo.deleteVenue(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['venues'] }) });
}

export function useRoleRequests() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['roleRequests'], queryFn: () => repo.listRoleRequests(), enabled: signedIn });
}

export function useRoleRequest(id: string | undefined) {
  return useQuery({ queryKey: ['roleRequest', id], queryFn: () => repo.getRoleRequest(id!), enabled: !!id });
}

export function useRoleRequestByToken(token: string | undefined) {
  return useQuery({ queryKey: ['roleRequestView', token], queryFn: () => repo.getRoleRequestByToken(token!), enabled: !!token });
}

export function useMyRoleRequests() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['myRoleRequests'], queryFn: () => repo.listMyRoleRequests(), enabled: signedIn });
}

export function useAnswerRoleRequest(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ answers, reply }: { answers: Record<string, boolean | null>; reply?: string | null }) => repo.answerRoleRequest(token, answers, reply),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useAssignRole() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ dateId, candidateId }: { dateId: string; candidateId: string | null }) => repo.assignRole(dateId, candidateId), onSuccess: () => invalidateAll(qc) });
}

export function useAddRoleCandidates() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ requestId, candidates, dateIds }: { requestId: string; candidates: { userId?: string | null; name: string }[]; dateIds: string[] }) =>
      repo.addRoleCandidates(requestId, candidates, dateIds),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useSetActivityTheme(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (theme: string | null) => repo.setActivityTheme(eventId, theme), onSuccess: () => invalidateAll(qc) });
}

export function useSetRoleCover(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (uri: string) => repo.setRoleCover(eventId, uri), onSuccess: () => invalidateAll(qc) });
}

export function useSetActivityDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ eventId, type, details, bring }: { eventId: string; type: string; details: ActivityDetailsData | ((now: ActivityDetailsData) => ActivityDetailsData); bring?: string[] | null }) =>
      repo.setActivityDetails(eventId, type, typeof details === 'function' ? details((await repo.getEvent(eventId)).activityDetails ?? {}) : details, bring),
    onSuccess: () => invalidateAll(qc),
  });
}

/**
 * The parts of a plan that exists (see save_event_details). Changed from what is there now, not from what this phone last saw:
 * a co-organizer may have added something since.
 */
export function useSaveEventDetails(eventId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (change: (now: PlannerEvent) => Pick<ActivityDetailsData, 'fields' | 'blocks' | 'program' | 'own'>) => repo.saveEventDetails(eventId, change(await repo.getEvent(eventId))),
    onSuccess: () => invalidateAll(qc),
  });
}

/** «Endre aktivitet» on an event (see change_activity). */
export function useChangeActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ eventId, type, category, bring }: { eventId: string; type: string | null; category: CategoryId; bring?: string[] | null }) => {
      // The boxes of their own are not the activity's: they stay.
      const own = (await repo.getEvent(eventId)).activityDetails?.own;
      const keep = own?.length ? { own } : null;
      await repo.changeActivity(eventId, type, type ? (keep ?? {}) : null, category, bring);
      if (!type && keep) await repo.saveEventDetails(eventId, keep);
    },
    onSuccess: () => invalidateAll(qc),
  });
}

const kitKey = (ref: KitRef) => ['kit', ref.eventId ?? null, ref.token ?? null] as const;

/** Diets, the bring list, rides and poker results — by event id, or by invite link for guests. */
export function useEventKit(ref: KitRef) {
  return useQuery({ queryKey: kitKey(ref), queryFn: () => repo.getEventKit(ref), enabled: !!(ref.eventId || ref.token) });
}

/** useMyQuestions, asked for right now: after an answer, and when the app is opened. */
export const fetchMyQuestions = () => queryClient.fetchQuery({ queryKey: keys.questions, queryFn: () => repo.myQuestions(), staleTime: 0 });

/** What a guest on a link has left to answer: the plan's own questions, and its votes. */
export async function fetchLinkAnswers(token: string) {
  const [kit, polls] = await Promise.all([
    queryClient.fetchQuery({ queryKey: kitKey({ token }), queryFn: () => repo.getEventKit({ token }), staleTime: 0 }),
    queryClient.fetchQuery({ queryKey: pollKey({ token }), queryFn: () => repo.listPolls({ token }), staleTime: 0 }),
  ]);
  return { kit, polls };
}

export function useKitActions(ref: KitRef) {
  const qc = useQueryClient();
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ['kit'] }), qc.invalidateQueries({ queryKey: keys.questions })]);
  // «N kommer» counts everybody, and so do the places and what each one pays.
  const headsChanged = () => Promise.all([done(), ...['events', 'event', 'invite', 'expenses', 'payments'].map((key) => qc.invalidateQueries({ queryKey: [key] }))]);
  return {
    diet: useMutation({ mutationFn: (diet: string | null) => repo.kitSetDiet(ref, diet), onSuccess: done }),
    bring: useMutation({ mutationFn: ({ action, itemId, label }: { action: 'claim' | 'unclaim' | 'add' | 'remove'; itemId?: string; label?: string }) => repo.kitBring(ref, action, { itemId, label }), onSettled: done }),
    take: useMutation({ mutationFn: ({ itemId, count }: { itemId: string; count: number }) => repo.kitBringTake(ref, itemId, count), onSettled: done }),
    setOpen: useMutation({ mutationFn: ({ itemId, open }: { itemId: string; open: boolean }) => repo.kitBringSetOpen(itemId, open), onSuccess: done }),
    setAmount: useMutation({ mutationFn: ({ itemId, amount, unit }: { itemId: string; amount: number; unit?: string | null }) => repo.kitBringSetAmount(itemId, amount, unit), onSuccess: done }),
    // A household can change what each one pays when the expenses are shared per adult or family.
    party: useMutation({
      mutationFn: (input: PartyInput) => repo.kitSetParty(ref, input),
      onSuccess: headsChanged,
    }),
    // Somebody who comes along becomes a person on the plan, with a link of their own.
    inviteCompany: useMutation({ mutationFn: (who: CompanyInvite) => repo.kitInviteCompany(ref, who), onSettled: headsChanged }),
    addItems: useMutation({ mutationFn: (items: BringItemInput[]) => repo.kitBringAddItems(ref, items), onSuccess: done }),
    ask: useMutation({ mutationFn: ({ itemId, memberIds, note }: { itemId: string; memberIds: string[]; note?: string | null }) => repo.kitBringAsk(itemId, memberIds, note), onSettled: done }),
    cancelAsk: useMutation({ mutationFn: ({ itemId, memberId }: { itemId: string; memberId: string }) => repo.kitBringCancelAsk(itemId, memberId), onSuccess: done }),
    // Also when it fails: somebody else has it now, and the question goes away.
    answer: useMutation({ mutationFn: ({ itemId, accept }: { itemId: string; accept: boolean }) => repo.kitBringAnswer(ref, itemId, accept), onSettled: done }),
    ride: useMutation({ mutationFn: ({ action, rideId, seats, from }: { action: 'offer' | 'cancel' | 'join' | 'leave'; rideId?: string; seats?: number; from?: string | null }) => repo.kitRide(ref, action, { rideId, seats, from }), onSuccess: done }),
    poker: useMutation({
      mutationFn: ({ eventId, memberId, buyIns, cashOutOre }: { eventId: string; memberId: string; buyIns: number | null; cashOutOre?: number | null }) => repo.kitPokerSet(eventId, memberId, buyIns, cashOutOre),
      onSuccess: done,
    }),
  };
}

export function useSetRoleTheme(token: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ dateId, theme }: { dateId: string; theme: string | null }) => repo.setRoleTheme(token, dateId, theme), onSuccess: () => invalidateAll(qc) });
}

export function useCancelRoleRequest() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => repo.cancelRoleRequest(id), onSuccess: () => invalidateAll(qc) });
}

/** Everything the create flow collected for an activity type such as Aufguss. */
export interface ActivityPlanInput {
  activityType: ActivityTypeId;
  /** each: every date is its own possible event · poll: alternative dates for one event. */
  mode: 'each' | 'poll';
  dates: string[];
  /** Title, picture, time, place and the participants chosen (used only where they are invited now). */
  event: Omit<CreateEventInput, 'dateMode' | 'optionDates' | 'fixedDate' | 'periodLabel' | 'spontaneous'>;
  /** The dates where the participants are invited now; the others are made without invitations. */
  inviteDates: string[];
  maxParticipants: number | null;
  price: Price | null;
  guestsCanInvite: boolean;
  appRequired: boolean;
  venueCapacity: number | null;
  candidates: { userId?: string | null; name: string }[];
  note: string | null;
}

/**
 * Makes the events (provisional until the role is confirmed), with places, price and the venue,
 * invites the participants only where asked to, and sends one request about every date.
 */
export async function createActivityPlan(input: ActivityPlanInput) {
  const type = roleActivity(input.activityType);
  if (!type) throw new Error('Ukjent aktivitet');
  const dates = [...new Set(input.dates)].sort();
  if (!dates.length) throw new Error('Velg minst én dato');
  if (!input.candidates.length) throw new Error(`Velg hvem som skal spørres som ${type.role.lower}`);
  const nobody = { groupId: null, memberIds: [], guestIds: [], guestNames: [], saveAsGroupName: null };
  const made: { date: string | null; eventId: string; inviteToken: string; guests: GuestInvite[]; invited: boolean }[] = [];
  let firstInvited: { groupId?: string | null; guests: { guestId: string }[] } | null = null;
  // The event is named after the activity – «Aufguss» – and becomes «Aufguss med Ola» once confirmed.
  const title = type.name;
  input = { ...input, event: { ...input.event, title } };
  try {
    if (input.mode === 'poll') {
      const invited = input.inviteDates.length > 0;
      const r = await repo.createEvent({ ...input.event, ...(invited ? {} : nobody), dateMode: 'poll', optionDates: dates, fixedDate: null, periodLabel: periodLabelFor(dates) });
      made.push({ date: null, ...r, invited });
      if (r.incomplete) throw new Error('Alt ble ikke lagret. Prøv igjen.');
    } else {
      for (const date of dates) {
        const invited = input.inviteDates.includes(date);
        // The guests and group made for the first invited date are reused, not made again.
        const people = !invited
          ? nobody
          : firstInvited
            ? { groupId: firstInvited.groupId ?? input.event.groupId ?? null, guestIds: [...new Set([...(input.event.guestIds ?? []), ...firstInvited.guests.map((g) => g.guestId)])], guestNames: [], saveAsGroupName: null }
            : {};
        const r = await repo.createEvent({ ...input.event, ...people, dateMode: 'fixed', fixedDate: date, optionDates: [] });
        if (invited && !firstInvited) firstInvited = r;
        made.push({ date, ...r, invited });
        if (r.incomplete) throw new Error('Alt ble ikke lagret. Prøv igjen.');
      }
    }
    for (const m of made) {
      await repo.updateEvent(m.eventId, {
        activityType: type.id,
        rolePlaces: 1,
        venueCapacity: input.venueCapacity,
        ...(input.maxParticipants && { maxParticipants: input.maxParticipants }),
        ...(input.price && { price: input.price }),
        ...(input.guestsCanInvite && { guestsCanInvite: true }),
        ...(input.appRequired && { appRequired: true }),
      });
    }
    const request = await repo.createRoleRequest({
      activityType: type.id,
      roleKey: type.role.key,
      roleLabel: type.role.lower,
      title,
      timeHint: input.event.timeHint,
      startTime: input.event.startTime ?? null,
      placeName: input.event.location?.name ?? null,
      note: input.note,
      mode: input.mode,
      dates: dates.map((date) => {
        const m = made.find((x) => x.date === date) ?? made[0];
        return { date, eventId: m.eventId, inviteNow: m.invited };
      }),
      candidates: input.candidates,
    });
    return { requestId: request.id, candidates: request.candidates, events: made };
  } catch (e) {
    // Nothing half-made: events without a request are taken away again.
    await Promise.all(made.map((m) => repo.cancelEvent(m.eventId).catch(() => {})));
    throw e;
  }
}

export function useCreateActivityPlan() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (input: ActivityPlanInput) => createActivityPlan(input), onSuccess: () => invalidateAll(qc) });
}

// --- Avstemning ------------------------------------------------------------

const pollKey = (ref: PollRef) => ['polls', ref.eventId ?? null, ref.token ?? null, ref.groupId ?? null] as const;

/** Everything that waits for my answer (lib/questions.ts makes the cards of it). */
export function useMyQuestions(enabled = true) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: keys.questions, queryFn: () => repo.myQuestions(), enabled: enabled && signedIn });
}

export function usePolls(ref: PollRef) {
  return useQuery({ queryKey: pollKey(ref), queryFn: () => repo.listPolls(ref), enabled: !!(ref.eventId || ref.token || ref.groupId) });
}

export function usePollActions(ref: PollRef) {
  const qc = useQueryClient();
  const done = () => {
    qc.invalidateQueries({ queryKey: ['polls'] });
    // A vote is one thing less to wait for.
    qc.invalidateQueries({ queryKey: ['kit'] });
    qc.invalidateQueries({ queryKey: keys.questions });
    // «Hvor skal vi ha vorspiel?» decides that place.
    qc.invalidateQueries({ queryKey: ['festival'] });
    // A place question sets the place, and «Hva skal vi gjøre?» the name, so the event changes too.
    if (ref.eventId) qc.invalidateQueries({ queryKey: keys.event(ref.eventId) });
    if (ref.token) qc.invalidateQueries({ queryKey: keys.invite(ref.token) });
  };
  return {
    create: useMutation({
      mutationFn: (input: CreatePollInput) => repo.createPoll(input),
      onSuccess: done,
    }),
    vote: useMutation({ mutationFn: ({ pollId, optionIds }: { pollId: string; optionIds: string[] }) => repo.votePoll(pollId, optionIds, ref), onSuccess: done }),
    add: useMutation({ mutationFn: ({ pollId, label, url }: { pollId: string; label: string; url?: string | null }) => repo.addPollOption(pollId, label, ref, url), onSuccess: done }),
    close: useMutation({ mutationFn: ({ pollId, winnerOptionId }: { pollId: string; winnerOptionId: string | null }) => repo.closePoll(pollId, winnerOptionId), onSuccess: done }),
    reopen: useMutation({ mutationFn: (pollId: string) => repo.reopenPoll(pollId), onSuccess: done }),
    remove: useMutation({ mutationFn: (pollId: string) => repo.deletePoll(pollId), onSuccess: done }),
    removeOption: useMutation({ mutationFn: (optionId: string) => repo.removePollOption(optionId), onSuccess: done }),
  };
}

// --- Utlegg ----------------------------------------------------------------

export function useEventExpenses(ref: KitRef) {
  return useQuery({ queryKey: ['expenses', ref.eventId ?? null, ref.token ?? null], queryFn: () => repo.getEventExpenses(ref), enabled: !!(ref.eventId || ref.token) });
}

export function useExpenseAction(ref: KitRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ExpenseAction) => repo.expenseAction(ref, input),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['expenses'] }), qc.invalidateQueries({ queryKey: ['payments'] }), qc.invalidateQueries({ queryKey: keys.questions })]),
  });
}

/** Organizer side: a discount on somebody's share of the expenses. */
export function useSetExpenseShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, percent }: { memberId: string; percent: number }) => repo.setExpenseShare(memberId, percent),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['expenses'] }), qc.invalidateQueries({ queryKey: ['payments'] })]),
  });
}

/** Organizer side: «Be alle legge inn utlegg», and «Purr nå» on those who haven't answered. */
export function useAskForExpenses(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => repo.askForExpenses(eventId), onSuccess: () => qc.invalidateQueries({ queryKey: ['expenses'] }) });
}

// --- Betaling ----------------------------------------------------------------

export function useEventPayments(ref: KitRef, enabled = true) {
  return useQuery({ queryKey: ['payments', ref.eventId ?? null, ref.token ?? null], queryFn: () => repo.getEventPayments(ref), enabled: enabled && !!(ref.eventId || ref.token) });
}

/** Must I leave a number on this plan, and the numbers of those who owe me and hear nothing from the app. */
export function usePayPhone(ref: KitRef, enabled = true) {
  return useQuery({ queryKey: ['payments', 'phone', ref.eventId ?? null, ref.token ?? null], queryFn: () => repo.getPayPhone(ref), enabled: enabled && !!(ref.eventId || ref.token), retry: false });
}

/** «Økonomi». Its key is under the payments', so whatever is paid, laid out or asked for shows here too. */
export function useMyMoney() {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['payments', 'mine'], queryFn: () => repo.getMyMoney(), enabled: signedIn });
}

export function usePaymentActions(ref: KitRef) {
  const qc = useQueryClient();
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ['payments'] }), qc.invalidateQueries({ queryKey: ['expenses'] })]);
  return {
    act: useMutation({ mutationFn: (input: PaymentAction) => repo.paymentAction(ref, input), onSuccess: done }),
    collect: useMutation({ mutationFn: (eventId: string) => repo.collectPayments(eventId), onSuccess: done }),
  };
}

// --- Kino --------------------------------------------------------------------

/** Tickets, the booking and who has paid — by event id, or by invite link for guests. */
export function useCinema(ref: KitRef, enabled = true) {
  return useQuery({ queryKey: ['cinema', ref.eventId ?? null, ref.token ?? null], queryFn: () => repo.getCinema(ref), enabled: enabled && !!(ref.eventId || ref.token) });
}

export function useCinemaActions(ref: KitRef) {
  const qc = useQueryClient();
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ['cinema'] }), qc.invalidateQueries({ queryKey: ['payments', 'mine'] })]);
  return {
    ticket: useMutation({ mutationFn: (input: CinemaAction) => repo.cinemaTicket(ref, input), onSuccess: done }),
    book: useMutation({ mutationFn: ({ eventId, payPhone }: { eventId: string; payPhone: string }) => repo.cinemaBook(eventId, payPhone), onSuccess: () => invalidateAll(qc) }),
    unbook: useMutation({ mutationFn: (eventId: string) => repo.cinemaUnbook(eventId), onSuccess: () => invalidateAll(qc) }),
  };
}

// --- Festival ----------------------------------------------------------------

export const festivalQuery = (ref: KitRef) => ({ queryKey: ['festival', ref.eventId ?? null, ref.token ?? null], queryFn: () => repo.getFestival(ref) });

export function useFestival(ref: KitRef, enabled = true) {
  return useQuery({ ...festivalQuery(ref), enabled: enabled && !!(ref.eventId || ref.token) });
}

export function useCreateFestival() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ event, festival }: { event: CreateEventInput; festival: FestivalSetup }) => repo.createFestival(event, festival), onSuccess: () => invalidateAll(qc) });
}

export function useFestivalActions(ref: KitRef) {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ['festival'] });
  // A seat is money owed as well, and those who come along count on the plan. Also when it failed: what is on the screen may be old (a new price, the last seat).
  const all = () => invalidateAll(qc);
  return {
    answer: useMutation({ mutationFn: (input: FestivalAnswerInput) => repo.festivalAnswer(ref, input), onSettled: (_r, _e, input) => (input.party ? all() : done()) }),
    companion: useMutation({ mutationFn: ({ memberId, ...change }: { memberId: string; add?: string; remove?: string }) => repo.festivalCompanion(memberId, change), onSettled: all }),
    signup: useMutation({ mutationFn: (input: SignupAction) => repo.festivalSignup(ref, input), onSettled: all }),
    invite: useMutation({ mutationFn: (who: { host: string; name: string } | { memberId: string }) => repo.festivalInvite(ref, who), onSettled: all }),
    manage: useMutation({ mutationFn: ({ eventId, input }: { eventId: string; input: FestivalManage }) => repo.festivalManage(eventId, input), onSettled: all }),
    preAnswer: useMutation({ mutationFn: ({ day, coming }: { day: string; coming: boolean }) => repo.festivalPreAnswer(ref, day, coming), onSettled: done }),
    pre: useMutation({ mutationFn: ({ eventId, input }: { eventId: string; input: FestivalPreAction }) => repo.festivalPre(eventId, input), onSettled: () => Promise.all([done(), qc.invalidateQueries({ queryKey: ['polls'] })]) }),
  };
}

// --- Ferie -------------------------------------------------------------------

export function useTrip(ref: KitRef, enabled = true) {
  return useQuery({ queryKey: ['trip', ref.eventId ?? null, ref.token ?? null], queryFn: () => repo.getTrip(ref), enabled: enabled && !!(ref.eventId || ref.token) });
}

export function useCreateTrip() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ event, trip }: { event: CreateEventInput; trip: TripSetup }) => repo.createTrip(event, trip), onSuccess: () => invalidateAll(qc) });
}

export function useTripActions(ref: KitRef) {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ['trip'] });
  // Answers, the decision and who is going change the plan itself (cards, calendar, money) as well.
  const all = () => {
    if (ref.token) void repo.recordInviteChannel(ref.token, 'answered');
    return invalidateAll(qc);
  };
  return {
    answer: useMutation({ mutationFn: (input: TripAnswerInput) => repo.tripAnswer(ref, input), onSuccess: all }),
    suggest: useMutation({ mutationFn: (input: TripSuggestAction) => repo.tripSuggest(ref, input), onSuccess: done }),
    vote: useMutation({ mutationFn: (optionIds: string[]) => repo.tripVote(ref, optionIds), onSuccess: done }),
    move: useMutation({ mutationFn: ({ eventId, input }: { eventId: string; input: TripMoveAction }) => repo.tripMove(eventId, input), onSuccess: done }),
    decide: useMutation({ mutationFn: ({ eventId, decision }: { eventId: string; decision: TripDecision }) => repo.tripDecide(eventId, decision), onSuccess: () => invalidateAll(qc) }),
    join: useMutation({ mutationFn: (input: TripJoinInput) => repo.tripJoin(ref, input), onSuccess: all }),
    booked: useMutation({ mutationFn: ({ travel, stay }: { travel: boolean; stay: boolean }) => repo.tripBooked(ref, travel, stay), onSuccess: done }),
    link: useMutation({ mutationFn: (input: { action: 'add'; link: TripLinkInput } | { action: 'remove'; id: string }) => repo.tripLink(ref, input), onSuccess: done }),
  };
}

// --- Reaksjoner --------------------------------------------------------------

export function useMessageReactions(eventId: string | undefined) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: ['reactions', eventId ?? ''], queryFn: () => repo.listMessageReactions(eventId!), enabled: signedIn && !!eventId });
}

export function useToggleReaction(eventId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ messageId, emoji }: { messageId: string; emoji: ReactionEmoji }) => repo.toggleMessageReaction(messageId, emoji),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reactions', eventId] }),
  });
}

// --- Tid og dager per dato -----------------------------------------------------

export function useSetOptionDetails(eventId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (details: OptionDetail[]) => repo.setOptionDetails(eventId, details), onSuccess: () => qc.invalidateQueries({ queryKey: keys.event(eventId) }) });
}
