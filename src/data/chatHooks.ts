import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { chatKey, newMessageId } from '@/lib/chat';
import { useChatOutbox } from '@/state/chatOutbox';
import { useIsSignedIn, useSession } from '@/state/session';

import { repo } from './index';
import { keys } from './hooks';
import type { ChatMessage, ChatRef, ReactionEmoji } from './types';

const LIST = ['chats'] as const;
const info = (ref: ChatRef) => ['chat', chatKey(ref)] as const;
const lines = (ref: ChatRef) => ['chatMessages', chatKey(ref)] as const;

const refresh = (qc: QueryClient, ref: ChatRef) => Promise.all([qc.invalidateQueries({ queryKey: lines(ref) }), qc.invalidateQueries({ queryKey: LIST })]);

/** Every chat of mine where something is written, those kept first and then the newest. */
export function useChats(search = '') {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: [...LIST, search.trim()], queryFn: () => repo.listChats(search), enabled: signedIn, staleTime: 5_000, placeholderData: keepPreviousData });
}

export function useChat(ref: ChatRef) {
  const signedIn = useIsSignedIn();
  return useQuery({ queryKey: info(ref), queryFn: () => repo.getChat(ref), enabled: signedIn });
}

/** Newest first, 50 at a time. */
export function useChatMessages(ref: ChatRef) {
  const signedIn = useIsSignedIn();
  return useInfiniteQuery({
    queryKey: lines(ref),
    queryFn: ({ pageParam }) => repo.listChatMessages(ref, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page: ChatMessage[]) => (page.length < 50 ? undefined : page[page.length - 1].createdAt),
    enabled: signedIn,
    // What is written while the app is away is there when it comes back.
    staleTime: 0,
  });
}

/** Hears of everything that is written in my chats. Mount once at the root. */
export function useChatsLive() {
  const qc = useQueryClient();
  const signedIn = useIsSignedIn();
  useEffect(() => {
    if (!signedIn) return;
    return repo.subscribeToChats((ref) => {
      if (ref) void refresh(qc, ref);
      else {
        void qc.invalidateQueries({ queryKey: ['chatMessages'] });
        void qc.invalidateQueries({ queryKey: LIST });
      }
    });
  }, [qc, signedIn]);
}

/** Shown at once, and it stays with «Prøv igjen» when it doesn't go. */
export function useSendChat(ref: ChatRef) {
  const qc = useQueryClient();
  const chat = chatKey(ref);
  const { put, done } = useChatOutbox.getState();
  return useMutation({
    // The page says so itself, under the message.
    meta: { quiet: true },
    mutationFn: async ({ id, body }: { id: string; body: string }) => {
      await repo.sendChatMessage(ref, id, body);
      // Into the list at once: it is sent, also when the list can't be read again just now or the page is closed already.
      const me = useSession.getState().profile;
      const line: ChatMessage = { id, kind: 'chat', body, createdAt: new Date().toISOString(), author: me && { id: me.id, name: me.name, avatarUrl: me.avatarUrl ?? null }, deleted: false, reactions: [] };
      qc.setQueryData<InfiniteData<ChatMessage[]>>(lines(ref), (d) => (!d || d.pages.some((p) => p.some((m) => m.id === id)) ? d : { ...d, pages: [[line, ...(d.pages[0] ?? [])], ...d.pages.slice(1)] }));
      done(chat, id);
      await refresh(qc, ref);
    },
    onMutate: ({ id, body }) => {
      put(chat, { id, body, createdAt: new Date().toISOString(), problem: null });
      return { me: useSession.getState().profile?.id };
    },
    // Not when somebody else uses the phone by now: it would stand there as theirs.
    onError: (e, { id, body }, sent) => sent?.me === useSession.getState().profile?.id && put(chat, { id, body, createdAt: new Date().toISOString(), problem: e instanceof Error ? e.message.replace(/\.$/, '') : 'Ble ikke sendt' }),
  });
}
export const chatInput = (body: string) => ({ id: newMessageId(), body: body.trim() });

/**
 * Read, when the page is really looked at: the tabs under it and a phone in the pocket don't count.
 * `newest`: read once more when something comes while it is open.
 */
export function useMarkChatRead(ref: ChatRef, newest: string | undefined, looking: boolean) {
  const qc = useQueryClient();
  const key = chatKey(ref);
  useEffect(() => {
    if (!newest || !looking) return;
    const mark = () =>
      repo.markChatRead(ref).then(
        () => {
          void qc.invalidateQueries({ queryKey: LIST });
          void qc.invalidateQueries({ queryKey: keys.notifications });
        },
        () => {},
      );
    if (AppState.currentState !== 'background') void mark();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void mark());
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the ref
  }, [qc, key, newest, looking]);
}

export function useSetChat(ref: ChatRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: { muted?: boolean; pinned?: boolean }) => repo.setChat(ref, patch),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: info(ref) }), qc.invalidateQueries({ queryKey: LIST })]),
  });
}

export function useChatReaction(ref: ChatRef) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ message, emoji }: { message: ChatMessage; emoji: ReactionEmoji }) => (message.kind === 'notice' ? repo.toggleMessageReaction(message.id, emoji) : repo.toggleChatReaction(message.id, emoji)),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: lines(ref) }), qc.invalidateQueries({ queryKey: ['reactions'] })]),
  });
}

export function useDeleteChatMessage(ref: ChatRef) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => repo.deleteChatMessage(id), onSuccess: () => refresh(qc, ref) });
}
