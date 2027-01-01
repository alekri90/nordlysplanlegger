import { create } from 'zustand';

/** Written here and not yet in the chat: on its way, or it didn't go. */
export type Waiting = { id: string; body: string; createdAt: string; /** Why it didn't go. Null while it is on its way. */ problem: string | null };

type Outbox = {
  /** What is written and not sent, by chat: still there after a look at the plan. */
  drafts: Record<string, string>;
  waiting: Record<string, Waiting[]>;
  setDraft: (chat: string, text: string) => void;
  put: (chat: string, message: Waiting) => void;
  done: (chat: string, id: string) => void;
  clear: () => void;
};

/** Until the app is closed. Emptied when somebody else signs in (state/session.ts). */
export const useChatOutbox = create<Outbox>((set) => ({
  drafts: {},
  waiting: {},
  setDraft: (chat, text) => set((s) => ({ drafts: { ...s.drafts, [chat]: text } })),
  put: (chat, message) => set((s) => ({ waiting: { ...s.waiting, [chat]: [...(s.waiting[chat] ?? []).filter((m) => m.id !== message.id), message] } })),
  done: (chat, id) => set((s) => ({ waiting: { ...s.waiting, [chat]: (s.waiting[chat] ?? []).filter((m) => m.id !== id) } })),
  clear: () => set({ drafts: {}, waiting: {} }),
}));
