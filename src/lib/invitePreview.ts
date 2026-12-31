import type { CreateDraft } from '../state/createDraft';
import { formatLong } from './dates.ts';
import { sentLength } from './eventLength.ts';
import { optionsSummary, sentTimeHint, timePart } from './eventText.ts';
import { formatDeadline, formatRange } from './planning.ts';
import { tableChoiceText } from './festival.ts';
import { festivalChoices } from './festivalChoices.ts';
import { daysText, kindLabel, tripInviteTitle } from './trip.ts';

/** What the preview needs from the plan being made. */
export type PreviewDraft = Pick<
  CreateDraft,
  'title' | 'placeName' | 'details' | 'coverImageUrl' | 'dateMode' | 'optionDates' | 'fixedDate' | 'timeHint' | 'startTime' | 'durationMinutes' | 'optionDays' | 'maxParticipants' | 'minParticipants' | 'placeOptions' | 'memberIds' | 'guestIds' | 'guestNames' | 'trip' | 'festival'
>;

export interface InvitePreviewData {
  title: string;
  /** «Arrangert av Kari», or «av deg» before the organizer has a name. */
  organizer: string;
  when: string;
  place: string | null;
  details: string | null;
  notes: string[];
  /** What the guest is asked: yes/no for a date, the days that do not fit, or just «er du med». */
  ask: 'yesno' | 'poll' | 'undecided';
  /** The buttons the guest sees. */
  buttons: { decline: string; accept: string };
  /** How many people the invitation goes to, besides the organizer. */
  invited: number;
}

/**
 * The invitation as a guest sees it on the link (src/app/i/[token]), drawn from the plan before it is sent.
 * It reads the same fields the invitation is made from (create/who.tsx), so what is shown here is what goes out.
 */
export function invitePreview(d: PreviewDraft, organizerName: string | null): InvitePreviewData {
  const title = d.title.trim() || 'Uten navn ennå';
  if (d.trip) return tripPreview(d, d.trip, title, organizerName);
  if (d.festival?.startDate && d.festival.endDate) return festivalPreview(d, d.festival, title, organizerName);
  const dates = [...d.optionDates].sort();
  const day = d.dateMode === 'fixed' && d.fixedDate ? formatLong(d.fixedDate) : d.dateMode === 'poll' && dates.length ? optionsSummary(dates) : 'Dato kommer';
  const place = d.placeOptions?.some((p) => p.trim()) ? 'Sted bestemmes sammen' : d.placeName.trim() || null;
  const notes = [
    d.maxParticipants ? `${d.maxParticipants} plasser` : null,
    d.minParticipants ? (d.dateMode === 'poll' ? `Blir noe av hvis minst ${d.minParticipants} kan` : `Blir noe av når ${d.minParticipants} er med`) : null,
  ].filter((n): n is string => !!n);
  const ask = d.dateMode === 'fixed' && d.fixedDate ? 'yesno' : d.dateMode === 'poll' && dates.length ? 'poll' : 'undecided';
  return {
    title,
    organizer: organizerName?.trim() ? `Arrangert av ${organizerName.trim().split(/\s+/)[0]}` : 'Arrangert av deg',
    when: [day, timePart({ timeHint: sentTimeHint(d), startTime: d.startTime, durationMinutes: sentLength(d) }, d.dateMode === 'poll')].filter(Boolean).join(' · '),
    place,
    details: d.details.trim() || null,
    notes,
    ask,
    buttons: ask === 'poll' ? { decline: 'Kan ikke være med denne gangen', accept: 'Hvilke dager kan du ikke?' } : ask === 'undecided' ? { decline: 'Ikke denne gangen', accept: 'Jeg er med' } : { decline: 'Kan ikke', accept: 'Kommer' },
    invited: d.memberIds.length + d.guestIds.length + d.guestNames.length,
  };
}

/** «Festival»: the days, and what a yes leads to. */
function festivalPreview(d: PreviewDraft, f: NonNullable<PreviewDraft['festival']>, title: string, organizerName: string | null): InvitePreviewData {
  const { decided, voteUntil, table, pre } = festivalChoices(f);
  const from = decided?.[0] ?? f.startDate!;
  const to = decided?.[decided.length - 1] ?? f.endDate!;
  return {
    title,
    organizer: organizerName?.trim() ? `Arrangert av ${organizerName.trim().split(/\s+/)[0]}` : 'Arrangert av deg',
    when: [formatRange(from, to), d.startTime ? `fra kl. ${d.startTime.slice(0, 5)}` : null].filter(Boolean).join(' · '),
    place: d.placeName.trim() || null,
    details: d.details.trim() || null,
    notes: [
      decided ? null : `De velger hvilke dager de vil${voteUntil ? `, innen ${formatDeadline(voteUntil)}` : ''}`,
      f.plan.noTables ? null : table ? `Bord: ${tableChoiceText(table)}` : 'Svar og betal når dagene er satt, så har de plass ved bord',
      pre ? 'Vorspiel først' : null,
      f.plan.ageLimit ? `${f.plan.ageLimit}-årsgrense` : null,
    ].filter((n): n is string => !!n),
    ask: 'yesno',
    buttons: { decline: 'Kan ikke', accept: decided ? 'Kommer' : 'Jeg er med' },
    invited: d.memberIds.length + d.guestIds.length + d.guestNames.length,
  };
}

/** «Ferie»: what is decided, and that the rest is asked about. */
function tripPreview(d: PreviewDraft, trip: NonNullable<PreviewDraft['trip']>, title: string, organizerName: string | null): InvitePreviewData {
  const decided = !trip.whenOpen && !trip.whereOpen && !trip.whatOpen;
  const open = [trip.whenOpen ? 'når' : null, trip.whereOpen ? 'hvor' : null, trip.whatOpen ? 'hva slags ferie' : null].filter((x): x is string => !!x);
  return {
    title: decided ? title : tripInviteTitle(title),
    organizer: organizerName?.trim() ? `Arrangert av ${organizerName.trim().split(/\s+/)[0]}` : 'Arrangert av deg',
    when: !trip.whenOpen && trip.startDate ? daysText(trip.startDate, trip.endDate) : `${trip.weeks.length} uker å velge mellom`,
    place: trip.whereOpen ? null : d.placeName.trim() || null,
    details: d.details.trim() || null,
    notes: [trip.whatOpen ? null : kindLabel(trip.kind), open.length ? `Dere velger ${open.length > 1 ? `${open.slice(0, -1).join(', ')} og ${open.at(-1)}` : open[0]} sammen` : null].filter((n): n is string => !!n),
    ask: decided ? 'yesno' : 'undecided',
    buttons: decided ? { decline: 'Vi kan ikke', accept: 'Vi er med' } : { decline: 'Ikke i år', accept: 'Ja, bli med' },
    invited: d.memberIds.length + d.guestIds.length + d.guestNames.length,
  };
}
