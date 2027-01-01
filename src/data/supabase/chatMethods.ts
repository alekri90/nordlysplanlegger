import type { Repository } from '../repository';
import type { ChatMessage, ChatRef, ChatSummary, MessageReaction } from '../types';
import { getSupabase } from './client';
import { fail } from './errors';

type ChatRow = {
  event_id: string | null; group_id: string | null; title: string; image: string | null; emoji: string | null; people: number; over: boolean;
  last_kind: ChatMessage['kind']; last_body: string; last_at: string; last_author_id: string | null; last_author: string | null; last_deleted: boolean;
  unread: number; muted: boolean; pinned: boolean;
};
type LineRow = {
  id: string; kind: ChatMessage['kind']; body: string; created_at: string; author_id: string | null; author_name: string | null; author_avatar: string | null;
  deleted: boolean; reactions: Omit<MessageReaction, 'messageId'>[];
};
type InfoRow = { title: string; image: string | null; emoji: string | null; over: boolean; people: number; moderator: boolean; muted: boolean; pinned: boolean };

const of = (ref: ChatRef) => ({ p_event_id: ref.eventId ?? null, p_group_id: ref.groupId ?? null });

/** Chat in plans and gangs: all of it through functions (20270123000001_chat.sql). */
export const chatMethods: Pick<
  Repository,
  'listChats' | 'getChat' | 'listChatMessages' | 'sendChatMessage' | 'markChatRead' | 'setChat' | 'toggleChatReaction' | 'deleteChatMessage' | 'subscribeToChats'
> = {
  async listChats(search) {
    const { data, error } = await getSupabase().rpc('list_chats', { p_search: search?.trim() || null });
    fail(error);
    return (data as ChatRow[]).map<ChatSummary>((c) => ({
      ref: c.event_id ? { eventId: c.event_id } : { groupId: c.group_id! },
      title: c.title,
      imageUrl: c.image,
      emoji: c.emoji,
      people: c.people,
      over: c.over,
      last: { kind: c.last_kind, body: c.last_body, createdAt: c.last_at, authorId: c.last_author_id, author: c.last_author, deleted: c.last_deleted },
      unread: c.unread,
      muted: c.muted,
      pinned: c.pinned,
    }));
  },

  async getChat(ref) {
    const { data, error } = await getSupabase().rpc('get_chat', of(ref));
    fail(error);
    const c = data as InfoRow | null;
    return c && { title: c.title, imageUrl: c.image, emoji: c.emoji, over: c.over, people: c.people, canModerate: c.moderator, muted: c.muted, pinned: c.pinned };
  },

  async listChatMessages(ref, before) {
    const { data, error } = await getSupabase().rpc('list_chat', { ...of(ref), p_before: before ?? null });
    fail(error);
    return (data as LineRow[]).map<ChatMessage>((m) => ({
      id: m.id,
      kind: m.kind,
      body: m.body,
      createdAt: m.created_at,
      author: m.author_id ? { id: m.author_id, name: m.author_name || 'Gjest', avatarUrl: m.author_avatar } : null,
      deleted: m.deleted,
      reactions: m.reactions,
    }));
  },

  async sendChatMessage(ref, id, body) {
    const { error } = await getSupabase().rpc('send_chat_message', { p_body: body, ...of(ref), p_id: id });
    fail(error);
  },

  async markChatRead(ref) {
    const { error } = await getSupabase().rpc('mark_chat_read', of(ref));
    fail(error);
  },

  async setChat(ref, patch) {
    const { error } = await getSupabase().rpc('set_chat', { ...of(ref), p_muted: patch.muted ?? null, p_pinned: patch.pinned ?? null });
    fail(error);
  },

  async toggleChatReaction(messageId, emoji) {
    const { error } = await getSupabase().rpc('toggle_chat_reaction', { p_message_id: messageId, p_emoji: emoji });
    fail(error);
  },

  async deleteChatMessage(messageId) {
    const { error } = await getSupabase().rpc('delete_chat_message', { p_message_id: messageId });
    fail(error);
  },

  subscribeToChats(onChange) {
    const sb = getSupabase();
    // Row level security keeps it to what I may read.
    const heard = ({ new: row }: { new: object }) => {
      const r = row as { event_id?: string | null; group_id?: string | null };
      onChange(r.event_id ? { eventId: r.event_id } : r.group_id ? { groupId: r.group_id } : null);
    };
    let joined = false;
    const channel = sb
      .channel(`chats:${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages' }, heard)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'event_messages' }, heard)
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        // The line was gone for a while: what was written then is not told again.
        if (joined) onChange(null);
        joined = true;
      });
    return () => {
      sb.removeChannel(channel);
    };
  },
};

/** «Last ned mine data»: everything I have written, also where I no longer am. 1000 at a time is what one answer holds. */
export async function myChatMessages(me: string) {
  const all: { event_id: string | null; group_id: string | null; body: string; created_at: string }[] = [];
  for (;;) {
    const { data, error } = await getSupabase()
      .from('chat_messages')
      .select('event_id, group_id, body, created_at')
      .eq('author_id', me)
      .is('deleted_at', null)
      .order('created_at')
      .order('id')
      .range(all.length, all.length + 999);
    fail(error);
    all.push(...(data ?? []));
    if (!data || data.length < 1000) return all;
  }
}
