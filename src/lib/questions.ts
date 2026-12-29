import type { EventKit, MyQuestions, Poll, QuestionNeed } from '../data/types.ts';

/**
 * «Spørsmålskort»: everything that waits for my answer, one card at a time (src/components/questions). What waits is the
 * server's word (my_questions, and on a link the kit and the polls); this is the order they come in, and what «Senere»
 * means. No React Native here, so the Node tests can run it.
 */
export type Question = { key: string; kind: QuestionNeed | 'poll'; eventId: string | null; groupId: string | null; pollId: string | null };

/** The invitation first, then how many we are, the votes, allergies, and last what we are asked to bring. */
const BEFORE_POLLS: QuestionNeed[] = ['rsvp', 'party'];
const AFTER_POLLS: QuestionNeed[] = ['diet', 'asked'];

export const pollKeyOf = (pollId: string) => `poll:${pollId}`;
const pollCard = (pollId: string, eventId: string | null, groupId: string | null): Question => ({ key: pollKeyOf(pollId), kind: 'poll', eventId, groupId, pollId });

function onPlan(eventId: string, needs: string[], polls: string[]): Question[] {
  const has = (kinds: QuestionNeed[]) => kinds.filter((k) => needs.includes(k)).map((kind): Question => ({ key: `${kind}:${eventId}`, kind, eventId, groupId: null, pollId: null }));
  return [...has(BEFORE_POLLS), ...polls.map((id) => pollCard(id, eventId, null)), ...has(AFTER_POLLS)];
}

/** Only one plan's or one gang's, or all of them. */
export type Scope = { eventId?: string | null; groupId?: string | null };

export function myCards(mine: MyQuestions, scope: Scope = {}): Question[] {
  return [
    ...mine.events.filter((e) => !scope.groupId && (!scope.eventId || e.eventId === scope.eventId)).flatMap((e) => onPlan(e.eventId, e.needs, e.polls)),
    ...mine.groups.filter((g) => !scope.eventId && (!scope.groupId || g.groupId === scope.groupId)).flatMap((g) => g.polls.map((id) => pollCard(id, null, g.groupId))),
  ];
}

/** On a link there is no account to ask about: the plan's own answers. The invitation is the page itself. */
export function linkCards(eventId: string, kit: Pick<EventKit, 'waiting'> | null | undefined, polls: Pick<Poll, 'id' | 'waits' | 'createdAt'>[] | undefined): Question[] {
  const waiting = (polls ?? []).filter((p) => p.waits).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return onPlan(eventId, (kit?.waiting ?? []).filter((w) => w !== 'rsvp'), waiting.map((p) => p.id));
}

/** Where the question is asked: a plan, or a gang. */
const placeOf = (q: Question) => q.eventId ?? q.groupId;

/**
 * The cards after an answer. Those behind us and the one just answered stay, so that one can go back; what comes is what
 * the server says now: a yes brings the plan's own questions, a no takes them away, and somebody I come with may have
 * answered some. The plan we are on is finished before the next one.
 */
export function cardsAfter(cards: Question[], at: number, fresh: Question[], skipped: ReadonlySet<string>): Question[] {
  const behind = cards.slice(0, at + 1);
  const known = new Set(behind.map((q) => q.key));
  const ahead = fresh.filter((q) => !known.has(q.key) && !skipped.has(q.key));
  const here = placeOf(cards[at]);
  return [...behind, ...ahead.filter((q) => placeOf(q) === here), ...ahead.filter((q) => placeOf(q) !== here)];
}

/** Which dot, among this plan's cards. None on the invitation: how many there are is not known before the answer. */
export function stepOf(cards: Question[], at: number): { index: number; count: number } | null {
  const q = cards[at];
  if (!q || q.kind === 'rsvp') return null;
  const same = cards.filter((c) => c.kind !== 'rsvp' && placeOf(c) === placeOf(q));
  return same.length > 1 ? { index: same.indexOf(q), count: same.length } : null;
}

// «Senere» -------------------------------------------------------------------------------------------------------------

/** What was put off, and on which day. The next day it is asked again; something new is asked at once. */
export type PutOff = { day: string; keys: string[] };

/** All of a plan's questions: whoever has just made it isn't asked about it the same day. */
export const planKey = (eventId: string) => `event:${eventId}`;

export const putOffOn = (old: PutOff | null, day: string, keys: string[]): PutOff => ({ day, keys: [...new Set([...(old?.day === day ? old.keys : []), ...keys])] });

export function dueCards(cards: Question[], later: PutOff | null, day: string): Question[] {
  if (later?.day !== day) return cards;
  return cards.filter((q) => !later.keys.includes(q.key) && !(q.eventId && later.keys.includes(planKey(q.eventId))));
}

// Words ----------------------------------------------------------------------------------------------------------------

/** One question by its own name, several by how many: the row on the plan. */
export function waitingTitle(cards: Question[], us: boolean, pollQuestion: (id: string) => string | undefined): string {
  if (cards.length !== 1) return `${cards.length} spørsmål venter på ${us ? 'dere' : 'deg'}`;
  const [q] = cards;
  const you = us ? 'dere' : 'du';
  switch (q.kind) {
    case 'poll':
      return pollQuestion(q.pollId!) ?? 'En avstemning venter på deg';
    case 'party':
      return 'Hvor mange blir dere?';
    case 'diet':
      return `Har ${you} allergier?`;
    case 'asked':
      return `Kan ${you} ta med noe?`;
    default:
      return `Kommer ${you}?`;
  }
}

/**
 * Opened from a push that asks for an answer: the cards come at once, also when they were put off. What is asked about a
 * task goes to «Oppgaver», where the question stands on top.
 */
const ASKING = ['poll', 'missing_reminder', 'manual_reminder'];

export function notificationPath(url: string, kind: unknown): string {
  if (typeof kind !== 'string' || !ASKING.includes(kind) || !/^\/(event|group)\/[^/?]+$/.test(url)) return url;
  return `${url}?svar=1`;
}
