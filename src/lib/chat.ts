import type { ChatMessage, ChatRef, ChatSummary } from '../data/types.ts';

import { addDays, daysBetween, formatLong, formatShort, toISODate, today, weekday, WEEKDAYS_SHORT } from './dates.ts';

/** A chat is a plan's or a gang's: there is one for each, and it is there without anybody making it. */
export const chatKey = (ref: ChatRef) => (ref.eventId ? `event:${ref.eventId}` : `group:${ref.groupId}`);
export const chatPath = (ref: ChatRef) => (ref.eventId ? (`/event/${ref.eventId}/chat` as const) : (`/group/${ref.groupId}/chat` as const));
/** The plan or the gang it belongs to. */
export const chatHome = (ref: ChatRef) => (ref.eventId ? (`/event/${ref.eventId}` as const) : (`/group/${ref.groupId}` as const));

/** The message gets its id on the phone, so one that is sent twice on a bad line is still one. Not a secret. */
export const newMessageId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r % 4) + 8).toString(16);
  });

const first = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || 'Noen';

/** The line under the name: «Nora: Jeg kan ta med salat», «Du: Supert», «Beskjed: Inngang på baksiden». */
export function lastLine(last: ChatSummary['last'], meId: string | undefined): string {
  const mine = !!meId && last.authorId === meId;
  if (last.deleted) return mine ? 'Du slettet en melding' : `${first(last.author)} slettet en melding`;
  const body = last.body.replace(/\s+/g, ' ');
  if (last.kind === 'notice') return `Beskjed: ${body}`;
  return `${mine ? 'Du' : first(last.author)}: ${body}`;
}

const dayOf = (at: string) => toISODate(new Date(at));
export const clock = (at: string) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** When, short: «18:40», «I går», «man.», «12. des». */
export function chatTime(at: string, now = today()): string {
  const day = dayOf(at);
  if (day >= now) return clock(at);
  if (day === addDays(now, -1)) return 'I går';
  if (daysBetween(day, now) < 7) return `${WEEKDAYS_SHORT[weekday(day)].toLowerCase()}.`;
  return formatShort(day);
}

/** Over the first message of a day. */
export function dayLabel(day: string, now = today()): string {
  if (day >= now) return 'I dag';
  if (day === addDays(now, -1)) return 'I går';
  return formatLong(day);
}

/** One message as it stands on the page: what is over it, and whether it belongs with the ones around it. */
export type ChatRow = ChatMessage & {
  /** The first of a day: that day. */
  day: string | null;
  /** The first of several from the same person: their name is over it. */
  first: boolean;
  /** The last of them: their picture is beside it. */
  last: boolean;
};

/** Several from the same person right after each other belong together. */
const TOGETHER = 5 * 60_000;

/** Newest first in and out, as the list on the page stands on its head. */
export function chatRows(messages: ChatMessage[]): ChatRow[] {
  const belong = (older: ChatMessage | undefined, newer: ChatMessage | undefined) =>
    !!older && !!newer && older.kind === 'chat' && newer.kind === 'chat' && !!older.author && older.author.id === newer.author?.id &&
    dayOf(older.createdAt) === dayOf(newer.createdAt) && Date.parse(newer.createdAt) - Date.parse(older.createdAt) < TOGETHER;
  return messages.map((m, i) => {
    const older = messages[i + 1];
    const day = dayOf(m.createdAt);
    return { ...m, day: older && dayOf(older.createdAt) === day ? null : day, first: !belong(older, m), last: !belong(m, messages[i - 1]) };
  });
}

/** The number on «Chat»: how many chats have something new, without those that are silent. */
export const chatsWithNews = (chats: ChatSummary[] | undefined) => (chats ?? []).filter((c) => c.unread > 0 && !c.muted).length;

/** A plan that is over is talked about for some days more. Then it goes into «Ferdige arrangement», until somebody writes again. */
const QUIET_DAYS = 7;
export const isPutAway = (c: ChatSummary, now = today()) => c.over && !c.pinned && !c.unread && daysBetween(dayOf(c.last.createdAt), now) >= QUIET_DAYS;
