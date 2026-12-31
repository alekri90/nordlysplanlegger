import { formatDayMonth } from './dates.ts';
import { comingTotal } from './headcount.ts';

/** What a finished event looked like, as far as «Sist gang» on the group page needs it. */
export interface LastTimeSource {
  title: string;
  status: string;
  selectedDate?: string | null;
  location?: { name: string } | null;
  members: Parameters<typeof comingTotal>[0]['members'];
}

/**
 * «Sist gang» on the group page: when, where, and how many were there. Null when it is not worth a card:
 * not finished, no date, or no one said they came. Suggests, never reminds: it only shows when the group
 * has nothing coming up, and nothing is sent.
 */
export function lastTimeLine(e: LastTimeSource | null | undefined): { title: string; meta: string } | null {
  if (!e || e.status !== 'completed' || !e.selectedDate) return null;
  const came = comingTotal(e);
  if (!came) return null;
  const meta = [formatDayMonth(e.selectedDate), e.location?.name || null, `${came} var med`].filter(Boolean).join(' · ');
  return { title: e.title, meta };
}
