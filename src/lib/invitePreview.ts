import type { CreateDraft } from '../state/createDraft';
import { formatLong } from './dates.ts';
import { optionsSummary, timeHintLabel } from './eventText.ts';

/** What the preview needs from the plan being made. */
export type PreviewDraft = Pick<
  CreateDraft,
  'title' | 'placeName' | 'details' | 'coverImageUrl' | 'dateMode' | 'optionDates' | 'fixedDate' | 'timeHint' | 'startTime' | 'maxParticipants' | 'minParticipants' | 'placeOptions' | 'memberIds' | 'guestIds' | 'guestNames'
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
  const time = d.startTime ? `kl. ${d.startTime.slice(0, 5)}` : timeHintLabel(d.timeHint).replace(/^./, (c) => c.toLowerCase());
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
    when: [day, time].join(' · '),
    place,
    details: d.details.trim() || null,
    notes,
    ask,
    buttons: ask === 'poll' ? { decline: 'Kan ikke være med denne gangen', accept: 'Hvilke dager kan du ikke?' } : ask === 'undecided' ? { decline: 'Ikke denne gangen', accept: 'Jeg er med' } : { decline: 'Kan ikke', accept: 'Kommer' },
    invited: d.memberIds.length + d.guestIds.length + d.guestNames.length,
  };
}
