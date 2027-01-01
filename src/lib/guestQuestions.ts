import type { CreateDraft } from '../state/createDraft';
import { kitActivity, partsFor, type BlockId } from './activities.ts';
import { blockPatch, draftBlocks } from './draftParts.ts';
import { CHOOSE_QUESTION, OPEN_TITLE } from './planning.ts';

/**
 * What the guests are asked when they answer the invitation, gathered in one place on the last step («Avstemninger og
 * spørsmål»). Most of it follows from the plan; votes of your own are added there.
 */

/** A question of your own, sent as a vote together with the invitation. */
export interface OwnQuestion {
  question: string;
  options: string[];
  /** place: the winner becomes the place. */
  kind: 'general' | 'place';
  /** The guests can suggest more. */
  canAdd: boolean;
}

/** As it is typed: `idea` is «Hva skal vi gjøre?», which is kept as the plan's `choose` (it is on step 1 too). */
export type TypedQuestion = Omit<OwnQuestion, 'kind'> & { kind: OwnQuestion['kind'] | 'idea' };

type Asked = Pick<CreateDraft, 'title' | 'dateMode' | 'optionDates' | 'fixedDate' | 'activityType' | 'blocks' | 'polls' | 'placeOptions' | 'choose' | 'ownQuestions'> & Partial<Pick<CreateDraft, 'partsChosen'>>;

export interface AskedItem {
  key: string;
  /** For the short line: «Dato», «Middag». */
  short: string;
  title: string;
  detail: string | null;
  /** What leaving it out changes; null when it follows from the plan. */
  without: Partial<CreateDraft> | null;
}

/** A holiday away and a festival have their own questions, and for these there is nobody to ask yet. */
export const asksGuests = (d: Pick<CreateDraft, 'trip' | 'festival' | 'clearance' | 'existingEventId' | 'spontaneous'>, asksRole: boolean) =>
  !asksRole && !d.trip && !d.festival && !d.clearance && !d.existingEventId && !d.spontaneous;

export const MAX_OWN_QUESTIONS = 5;
const PLACE_QUESTION = 'Hvor skal vi være?';

const filled = (list: string[] | null | undefined) => (list ?? []).map((x) => x.trim()).filter(Boolean);

/** The holiday questions that go out: only with their part on, and a day to close them before (create/who.tsx). */
export const menuPolls = (d: Asked) => {
  const kit = kitActivity(d.activityType)?.kit;
  return kit?.blocks && d.blocks.includes('polls') && d.fixedDate ? (kit.polls ?? []).filter((p) => d.polls.includes(p.question)) : [];
};

/** Everything they are asked, in the order they meet it. */
export function guestQuestions(d: Asked): AskedItem[] {
  const type = kitActivity(d.activityType);
  const places = filled(d.placeOptions);
  const days = d.dateMode === 'poll' && d.optionDates.length > 0;
  const suggest = 'Gjestene kan foreslå selv';
  const partOn = (id: BlockId) => draftBlocks(d).includes(id);
  const off = (id: BlockId) => blockPatch(draftBlocks(d).filter((b) => b !== id));
  const items: (AskedItem | null | undefined | false)[] = [
    days
      ? { key: 'days', short: 'Dato', title: 'Hvilke dager de kan', detail: `${d.optionDates.length} ${d.optionDates.length === 1 ? 'dag' : 'dager'} å velge mellom`, without: null }
      : { key: 'coming', short: 'Om de kommer', title: 'Om de kommer', detail: null, without: null },
    type?.kit.party && { key: 'party', short: 'Hvor mange', title: 'Hvor mange de blir', detail: 'Voksne og barn', without: null },
    d.choose && { key: 'choose', short: 'Hva dere gjør', title: CHOOSE_QUESTION, detail: d.choose.map((c) => c.label).join(' · ') || suggest, without: d.title.trim() === OPEN_TITLE ? null : { choose: null } },
    partOn('plus_one') && { key: 'plus_one', short: 'Om de tar med noen', title: 'Om de tar med noen', detail: 'Alle kan ta med én', without: off('plus_one') },
    ...menuPolls(d).map((p) => ({ key: p.question, short: p.label, title: p.question, detail: p.options.join(' · '), without: { polls: d.polls.filter((q) => q !== p.question) } })),
    ...d.ownQuestions.map((q, i) => ({
      key: `own-${i}`,
      short: q.kind === 'place' ? 'Sted' : q.question,
      title: q.question,
      detail: q.options.join(' · ') || suggest,
      without: { ownQuestions: d.ownQuestions.filter((_, x) => x !== i) },
    })),
    places.length >= 2 && { key: 'place', short: 'Sted', title: PLACE_QUESTION, detail: places.join(' · '), without: { placeOptions: null } },
    partOn('diet') && { key: 'diet', short: 'Allergier', title: 'Om noen har allergier', detail: null, without: off('diet') },
  ];
  return items.filter((x): x is AskedItem => !!x);
}

/** «Dato · Middag · Allergier» */
export const guestQuestionsLine = (d: Asked): string =>
  guestQuestions(d)
    .map((q) => q.short)
    .join(' · ');

export type QuestionIdea = { label: string } & ({ own: TypedQuestion } | { patch: Partial<CreateDraft> });

type Ideas = Asked & Pick<CreateDraft, 'placeName' | 'startTime' | 'source' | 'picked' | 'suggested'>;

/** The row on the last step: what they are asked, or, with only the plan itself to answer, what they could vote on. */
export function guestQuestionsRow(d: Ideas): string {
  if (guestQuestions(d).length > 1) return guestQuestionsLine(d);
  const over = questionIdeas(d).flatMap((i) => ('own' in i ? [i.label.toLowerCase()] : [])).slice(0, 3);
  return over.length ? `La dem stemme over ${over.length > 1 ? `${over.slice(0, -1).join(', ')} eller ${over.at(-1)}` : over[0]}` : 'Legg til en avstemning';
}

/** One tap: a part of the holiday that was left out comes back, or a question to fill in is laid out. */
export function questionIdeas(d: Ideas): QuestionIdea[] {
  const type = kitActivity(d.activityType);
  const { kit } = type ?? {};
  const asked = new Set(guestQuestions(d).map((q) => q.title));
  // Off, the part has questions nobody has said yes to: only the one tapped comes with it.
  const polls = d.blocks.includes('polls') ? d.polls : [];
  const offered = partsFor(type).map((b) => b.id);
  const part = (id: BlockId, label: string) => (type && offered.includes(id) && !draftBlocks(d).includes(id) ? [{ label, patch: blockPatch([...draftBlocks(d), id]) }] : []);
  const own = (label: string, question: string, options: string[], kind: TypedQuestion['kind'] = 'general') => (asked.has(question) ? [] : [{ label, own: { question, options, kind, canAdd: true } }]);
  // As on step 1: not when what to do is chosen already.
  const open = !d.activityType && d.source !== 'event' && !d.suggested && !(d.picked && d.picked.place === d.placeName);
  const food = !!kit?.polls?.length || type?.id === 'dinner' || type?.id === 'potluck';
  return [
    ...(open ? own('Hva dere skal gjøre', CHOOSE_QUESTION, [], 'idea') : []),
    ...(kit?.blocks && d.fixedDate
      ? (kit.polls ?? []).filter((p) => !asked.has(p.question)).map((p) => ({ label: p.label, patch: { polls: [...polls.filter((q) => q !== p.question), p.question], blocks: d.blocks.includes('polls') ? d.blocks : [...d.blocks, 'polls' as const] } }))
      : []),
    ...part('plus_one', 'Om de tar med noen'),
    ...part('diet', 'Allergier'),
    ...(food ? [] : own('Mat', 'Hva skal vi spise?', ['Pizza', 'Taco'])),
    ...(d.placeName.trim() || filled(d.placeOptions).length ? [] : own('Sted', PLACE_QUESTION, [], 'place')),
    ...(d.startTime ? [] : own('Tidspunkt', 'Når skal vi møtes?', ['18:00', '19:00', '20:00'])),
  ];
}

/** What was typed, ready to send; null while there is no question, or nothing to choose between. */
export function ownQuestion(typed: TypedQuestion): TypedQuestion | null {
  const question = typed.question.trim().slice(0, 120);
  const options = [...new Map(filled(typed.options).map((o) => [o.toLowerCase(), o.slice(0, 80)])).values()].slice(0, 20);
  return question && (typed.canAdd || options.length >= 2) ? { question, options, kind: typed.kind, canAdd: typed.canAdd } : null;
}

/** What «Legg til» changes in the plan; null while there is nothing to ask. */
export function addQuestion(d: Pick<CreateDraft, 'ownQuestions'>, typed: TypedQuestion): Partial<CreateDraft> | null {
  const q = ownQuestion(typed);
  if (!q) return null;
  const { kind } = q;
  return kind === 'idea' ? { choose: q.options.map((label) => ({ label, url: null })) } : { ownQuestions: [...d.ownQuestions, { ...q, kind }] };
}
