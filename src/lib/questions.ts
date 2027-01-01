import type { EventKit, MyQuestions, Poll, QuestionNeed } from '../data/types.ts';

/**
 * «Spørsmålskort»: everything that waits for my answer, one card at a time (src/components/questions). What waits is the
 * server's word (my_questions, and on a link the kit and the polls); this is the order they come in, and their names on
 * Hjem. No React Native here, so the Node tests can run it.
 */
export type Question = { key: string; kind: QuestionNeed | 'poll'; eventId: string | null; groupId: string | null; pollId: string | null; /** What the vote is about, where it is known. */ question?: string; /** «Tar du med noen?» instead of how many a family is. */ plusOne?: boolean };

/** A festival's sign-up, payment and the organizer's check come first: they replace the invitation and the head count. */
const FIRST: QuestionNeed[] = ['signup', 'pay', 'check'];
/** The invitation first, then how many we are, the votes, allergies, what we are asked to bring, and last what we have paid for. */
const BEFORE_POLLS: QuestionNeed[] = ['rsvp', 'party'];
const AFTER_POLLS: QuestionNeed[] = ['diet', 'asked', 'expenses'];

type Asked = { id: string; question: string };
const pollCard = ({ id, question }: Asked, eventId: string | null, groupId: string | null): Question => ({ key: `poll:${id}`, kind: 'poll', eventId, groupId, pollId: id, question });

function onPlan(eventId: string, needs: string[], polls: Asked[], plusOne = false): Question[] {
  const has = (kinds: QuestionNeed[]) => kinds.filter((k) => needs.includes(k)).map((kind): Question => ({ key: `${kind}:${eventId}`, kind, eventId, groupId: null, pollId: null, ...(kind === 'party' && plusOne && { plusOne }) }));
  // One question instead of three: «Blir du med?» already asks who is coming and whether it is a yes.
  const signup = needs.includes('signup') || needs.includes('pay');
  return [...has(FIRST), ...(signup ? [] : has(BEFORE_POLLS)), ...polls.map((p) => pollCard(p, eventId, null)), ...has(AFTER_POLLS)];
}

/** Only one plan's or one gang's, or all of them. */
export type Scope = { eventId?: string | null; groupId?: string | null };

export function myCards(mine: MyQuestions, scope: Scope = {}): Question[] {
  return [
    ...mine.events.filter((e) => !scope.groupId && (!scope.eventId || e.eventId === scope.eventId)).flatMap((e) => onPlan(e.eventId, e.needs, e.polls, e.plusOne)),
    ...mine.groups.filter((g) => !scope.eventId && (!scope.groupId || g.groupId === scope.groupId)).flatMap((g) => g.polls.map((p) => pollCard(p, null, g.groupId))),
  ];
}

/** One card on Hjem: a plan, or a gang, and what it asks me. */
export type Waiting = { eventId: string | null; groupId: string | null; title: string; cards: Question[] };

/** `invitations`: plans whose invitation stands on Hjem already. Their other questions come with the yes. */
export function waitingOnHome(mine: MyQuestions | undefined, invitations: string[]): Waiting[] {
  if (!mine) return [];
  const places = [...mine.events.map((e) => ({ eventId: e.eventId, groupId: null, title: e.title })), ...mine.groups.map((g) => ({ eventId: null, groupId: g.groupId, title: g.name }))];
  return places
    .filter((p) => !p.eventId || !invitations.includes(p.eventId))
    .map((p) => ({ ...p, cards: myCards(mine, p) }))
    .filter((w) => w.cards.length);
}

/** On a link there is no account to ask about: the plan's own answers. The invitation is the page itself. */
export function linkCards(eventId: string, kit: (Pick<EventKit, 'waiting'> & Partial<Pick<EventKit, 'plusOne'>>) | null | undefined, polls: Pick<Poll, 'id' | 'question' | 'waits' | 'createdAt'>[] | undefined): Question[] {
  const waiting = (polls ?? []).filter((p) => p.waits).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return onPlan(eventId, (kit?.waiting ?? []).filter((w) => w !== 'rsvp'), waiting, !!kit?.plusOne);
}

/** Only one thing waits, and it has a page of its own: a festival's sign-up, its payment, or what the organizer has to check. */
export const ownPage = (cards: Question[]): 'signup' | 'pay' | 'check' | null => (cards.length === 1 && (cards[0].kind === 'signup' || cards[0].kind === 'pay' || cards[0].kind === 'check') ? cards[0].kind : null);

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

// Words ----------------------------------------------------------------------------------------------------------------

/** One question by its own name. `us`: several who come together. */
export function questionTitle(q: Question, us: boolean): string {
  const you = us ? 'dere' : 'du';
  switch (q.kind) {
    case 'poll':
      return q.question ?? 'En avstemning venter på deg';
    case 'signup':
      return `Blir ${you} med på festivalen?`;
    case 'pay':
      return us ? 'Betal for plassene deres' : 'Betal for plassen din';
    case 'check':
      return 'Påmeldingen venter på deg';
    case 'party':
      return q.plusOne ? 'Tar du med noen?' : 'Hvor mange blir dere?';
    case 'diet':
      return `Har ${you} allergier?`;
    case 'asked':
      return `Kan ${you} ta med noe?`;
    case 'expenses':
      return `Har ${you} lagt ut for noe?`;
    default:
      return `Kommer ${you}?`;
  }
}

/** The row on the plan: one question by its name, several by how many. */
export const waitingTitle = (cards: Question[], us: boolean): string => (cards.length === 1 ? questionTitle(cards[0], us) : `${cards.length} spørsmål venter på ${us ? 'dere' : 'deg'}`);

/**
 * The card on Hjem: all of them by name, as far as there is room. An invitation has a card of its own there, so what is left
 * under that name is the next step of a holiday one is in on.
 */
export const questionsLine = (cards: Question[]): string => cards.map((q) => (q.kind === 'rsvp' ? 'Ferien venter på svar fra deg' : questionTitle(q, false))).join(' · ');

/**
 * Opened from a push that asks for an answer: the cards come at once. What is asked about a
 * task goes to «Oppgaver», where the question stands on top.
 */
const ASKING = ['poll', 'missing_reminder', 'question_reminder', 'manual_reminder'];
/** A festival's pushes to the one who is to answer or pay: they open «Blir du med?» straight away. */
const SIGNUP_PUSHES = ['festival_signup', 'festival_reminder', 'festival_nudge', 'festival_paid_for', 'festival_missing', 'festival_wait_answer', 'festival_wait_due', 'festival_seat_free'];
/** And to the organizer, about money: who has signed up, with what waits on top. */
const SIGNED_UP_PUSHES = ['festival_paid', 'festival_wait', 'festival_deadline', 'festival_owner_waits', 'festival_wait_late', 'festival_refund_due'];

export function notificationPath(url: string, kind: unknown): string {
  // Sent as the plan or the gang, for the apps that were made before the chat.
  if (kind === 'chat') return `${url.split('?')[0]}/chat`;
  if (typeof kind === 'string' && /^\/event\/[^/?]+$/.test(url)) {
    if (SIGNUP_PUSHES.includes(kind)) return `${url}/pamelding`;
    if (SIGNED_UP_PUSHES.includes(kind)) return `${url}/pameldte`;
  }
  if (typeof kind !== 'string' || !ASKING.includes(kind) || !/^\/(event|group)\/[^/?]+$/.test(url)) return url;
  return `${url}?svar=1`;
}
