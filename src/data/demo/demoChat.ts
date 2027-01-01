import { today } from '@/lib/dates';
import { chatKey } from '@/lib/chat';
import { isTrip } from '@/lib/trip';

import type { Repository } from '../repository';
import type { ChatMessage, ChatRef, EventMessage, Group, MessageReaction, Person, PlannerEvent, ReactionEmoji } from '../types';

export type DemoChatDeps = {
  wait: (ms?: number) => Promise<void>;
  now: () => string;
  meId: () => string;
  signedIn: () => boolean;
  person: (id: string) => Person;
  events: () => PlannerEvent[];
  groups: () => Group[];
  isBlocked: (userId: string) => boolean;
  /** «Beskjed» from the organizer, as it stands on the plan. */
  noticesOf: (eventId: string) => Promise<EventMessage[]>;
  noticeReactions: (eventId: string) => Promise<MessageReaction[]>;
  seenNotices: (eventId: string) => void;
  hasSeenNotice: (id: string) => boolean;
};

type Line = { id: string; chat: string; authorId: string; body: string; at: string; deleted: boolean; reactions: { userId: string; emoji: ReactionEmoji }[] };

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const line = (id: string, chat: string, authorId: string, minutes: number, body: string, reactions: Line['reactions'] = []): Line => ({ id, chat, authorId, body, at: ago(minutes), deleted: false, reactions });

/** Chat in the demo: the same rules as 20270123000001_chat.sql. */
export function createDemoChat(
  d: DemoChatDeps,
): Pick<Repository, 'listChats' | 'getChat' | 'listChatMessages' | 'sendChatMessage' | 'markChatRead' | 'setChat' | 'toggleChatReaction' | 'deleteChatMessage' | 'subscribeToChats'> {
  const lines: Line[] = [
    line('c-b1', 'event:ev-badstu', 'u-sofie', 1500, 'Har noen en ekstra badehette?'),
    line('c-b2', 'event:ev-badstu', 'u-maja', 1490, 'Ja, jeg tar med to'),
    line('c-b3', 'event:ev-badstu', 'u-emma', 1480, 'Supert!'),
    line('c-b4', 'event:ev-badstu', 'u-ida', 52, 'Jeg kjører fra sentrum kl. 17.15, to ledige plasser'),
    line('c-b5', 'event:ev-badstu', 'u-nora', 47, 'Kan jeg sitte på med deg, Ida?'),
    line('c-b6', 'event:ev-badstu', 'u-nora', 46, 'Og jeg kan ta med noe varmt å drikke etterpå ☕', [{ userId: 'u-sofie', emoji: '❤️' }, { userId: 'u-maja', emoji: '❤️' }, { userId: 'u-ida', emoji: '👍' }]),
    line('c-p1', 'group:g-poker', 'u-marius', 30, 'Hva sier dere til brettspill neste gang?'),
    line('c-p2', 'group:g-poker', 'u-jonas', 24, 'Ja! Fredag passer best for meg'),
    line('c-j1', 'group:g-jentene', 'u-maja', 60 * 27, 'Takk for sist 🥰', [{ userId: 'u-emma', emoji: '❤️' }]),
    line('c-j2', 'group:g-jentene', 'u-emma', 60 * 26, 'Dette må vi gjøre igjen'),
    line('c-d1', 'group:g-padel', 'u-sofie', 60 * 75, 'Banen er booket kl. 19'),
  ];
  const states = new Map<string, { readAt?: string; muted: boolean; pinned: boolean }>([
    ['u-emma|event:ev-badstu', { readAt: ago(300), muted: false, pinned: false }],
    ['u-emma|group:g-padel', { readAt: ago(0), muted: false, pinned: false }],
    ['u-emma|group:g-jentene', { readAt: ago(0), muted: false, pinned: false }],
  ]);
  const listeners = new Set<(ref: ChatRef | null) => void>();
  const tell = (ref: ChatRef) => listeners.forEach((l) => l(ref));

  const stateOf = (key: string) => states.get(`${d.meId()}|${key}`);
  const change = (key: string, patch: Partial<{ readAt: string; muted: boolean; pinned: boolean }>) => states.set(`${d.meId()}|${key}`, { muted: false, pinned: false, ...stateOf(key), ...patch });
  const first = (id: string) => d.person(id).name.split(' ')[0];

  /** Who is in it, and what it is called. Null when it isn't mine. */
  const open = (ref: ChatRef) => {
    if (!d.signedIn()) return null;
    const me = d.meId();
    if (ref.eventId) {
      const e = d.events().find((x) => x.id === ref.eventId);
      if (!e) return null;
      const people = [...new Set([e.organizer.id, ...e.members.filter((m) => m.userId && m.status !== 'declined').map((m) => m.userId!)])];
      if (!people.includes(me)) return null;
      const last = isTrip(e) || e.activityType === 'festival' ? (e.endDate ?? e.selectedDate) : e.selectedDate;
      const over = e.status === 'cancelled' || e.status === 'completed' || (!!last && last < today());
      return { key: chatKey(ref), title: e.title, imageUrl: e.coverImageUrl, emoji: null, over, people, canModerate: e.organizer.id === me || !!e.members.find((m) => m.userId === me)?.isCohost };
    }
    const g = d.groups().find((x) => x.id === ref.groupId);
    const people = g?.members.filter((m) => !m.isGuest).map((m) => m.id) ?? [];
    if (!g || !people.includes(me)) return null;
    return { key: chatKey(ref), title: g.name, imageUrl: null, emoji: g.emoji ?? null, over: false, people, canModerate: g.myRole === 'owner' || g.myRole === 'admin' };
  };
  const mustOpen = (ref: ChatRef) => {
    const c = open(ref);
    if (!c) throw new Error('Du er ikke med i denne chatten');
    return c;
  };

  const reactionsOf = (l: Line): ChatMessage['reactions'] => {
    const emojis = [...new Set(l.reactions.map((r) => r.emoji))];
    return emojis.map((emoji) => {
      const who = l.reactions.filter((r) => r.emoji === emoji);
      return { emoji, count: who.length, mine: who.some((r) => r.userId === d.meId()), names: who.map((r) => first(r.userId)) };
    });
  };
  /** Newest first. */
  const read = async (ref: ChatRef): Promise<ChatMessage[]> => {
    const key = chatKey(ref);
    const said = lines
      .filter((l) => l.chat === key && !d.isBlocked(l.authorId))
      .map<ChatMessage>((l) => ({ id: l.id, kind: 'chat', body: l.body, createdAt: l.at, author: d.person(l.authorId), deleted: l.deleted, reactions: reactionsOf(l) }));
    const told = ref.eventId ? await d.noticesOf(ref.eventId) : [];
    const reactions = told.length ? await d.noticeReactions(ref.eventId!) : [];
    const notices = told.map<ChatMessage>((m) => ({ id: m.id, kind: 'notice', body: m.body, createdAt: m.createdAt, author: m.author, deleted: false, reactions: reactions.filter((r) => r.messageId === m.id) }));
    return [...said, ...notices].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  };

  return {
    async listChats(search) {
      await d.wait(160);
      const word = search?.trim().toLowerCase();
      const refs: ChatRef[] = [...d.events().map((e) => ({ eventId: e.id })), ...d.groups().map((g) => ({ groupId: g.id }))];
      const all = await Promise.all(
        refs.map(async (ref) => {
          const c = open(ref);
          if (!c) return null;
          const messages = await read(ref);
          const last = messages.find((m) => !word || c.title.toLowerCase().includes(word) || m.body.toLowerCase().includes(word));
          if (!last) return null;
          const s = stateOf(c.key);
          const isNew = (m: ChatMessage) => m.author?.id !== d.meId() && !m.deleted && (!s?.readAt || m.createdAt > s.readAt) && !(m.kind === 'notice' && d.hasSeenNotice(m.id));
          return {
            ref,
            title: c.title,
            imageUrl: c.imageUrl,
            emoji: c.emoji,
            people: c.people.length,
            over: c.over,
            last: { kind: last.kind, body: last.body, createdAt: last.createdAt, authorId: last.author?.id ?? null, author: last.author?.name ?? null, deleted: last.deleted },
            unread: messages.filter(isNew).length,
            muted: !!s?.muted,
            pinned: !!s?.pinned,
          };
        }),
      );
      return all.filter((c) => c !== null).sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.last.createdAt) - Date.parse(a.last.createdAt));
    },

    async getChat(ref) {
      await d.wait(100);
      const c = open(ref);
      const s = c && stateOf(c.key);
      return c && { title: c.title, imageUrl: c.imageUrl, emoji: c.emoji, over: c.over, people: c.people.length, canModerate: c.canModerate, muted: !!s?.muted, pinned: !!s?.pinned };
    },

    async listChatMessages(ref, before) {
      await d.wait(140);
      if (!open(ref)) return [];
      return (await read(ref)).filter((m) => !before || m.createdAt < before).slice(0, 50);
    },

    async sendChatMessage(ref, id, body) {
      await d.wait(250);
      const c = mustOpen(ref);
      const text = body.trim();
      if (!text || lines.some((l) => l.id === id)) return;
      lines.push({ id, chat: c.key, authorId: d.meId(), body: text, at: d.now(), deleted: false, reactions: [] });
      change(c.key, { readAt: d.now() });
      tell(ref);
    },

    async markChatRead(ref) {
      const c = open(ref);
      if (!c) return;
      change(c.key, { readAt: d.now() });
      if (ref.eventId) d.seenNotices(ref.eventId);
    },

    async setChat(ref, patch) {
      await d.wait(100);
      change(mustOpen(ref).key, { ...(patch.muted === undefined ? null : { muted: patch.muted }), ...(patch.pinned === undefined ? null : { pinned: patch.pinned }) });
    },

    async toggleChatReaction(messageId, emoji) {
      await d.wait(100);
      const l = lines.find((x) => x.id === messageId && !x.deleted);
      if (!l) throw new Error('Meldingen er borte');
      const mine = l.reactions.findIndex((r) => r.userId === d.meId() && r.emoji === emoji);
      if (mine >= 0) l.reactions.splice(mine, 1);
      else l.reactions.push({ userId: d.meId(), emoji });
    },

    async deleteChatMessage(messageId) {
      await d.wait(150);
      const l = lines.find((x) => x.id === messageId);
      if (!l) return;
      Object.assign(l, { body: '', deleted: true, reactions: [] });
    },

    subscribeToChats(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}
