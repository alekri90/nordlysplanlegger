import type { PlannerEvent } from '@/data/types';
import { addToCalendar } from './calendar';
import { inviteUrl } from './config';
import { lengthOf } from './eventLength';

/** What a calendar entry is made from: an event, or what a guest sees of one on the invitation. */
export type CalendarEventSource = Pick<PlannerEvent, 'title' | 'selectedDate' | 'endDate' | 'startTime' | 'durationMinutes' | 'timeHint' | 'location' | 'description'> & { inviteToken?: string | null };

/** Add a dated event to the phone's calendar. Returns a short message for a toast, or null. */
export async function addEventToCalendar(e: CalendarEventSource): Promise<string | null> {
  if (!e.selectedDate) return null;
  const location = e.location ? [e.location.name, e.location.address].filter(Boolean).join(', ') : null;
  const result = await addToCalendar({
    title: e.title,
    date: e.selectedDate,
    endDate: e.endDate ?? null,
    startTime: e.startTime ?? (e.timeHint === 'evening' ? '18:00' : null),
    durationMinutes: lengthOf(e),
    location,
    notes: e.description,
    url: e.inviteToken ? inviteUrl(e.inviteToken) : null,
  });
  if (result === 'saved') return 'Lagt i kalenderen';
  if (result === 'downloaded') return 'Lastet ned. Åpne filen, så legges planen i kalenderen.';
  return null;
}
