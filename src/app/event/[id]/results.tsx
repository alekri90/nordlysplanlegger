import { Redirect, useLocalSearchParams } from 'expo-router';

import { Missing } from '@/components/Missing';
import { ResultsView } from '@/components/event/ResultsView';
import { PageSkeleton, Screen } from '@/components/ui';
import { useEvent } from '@/data/hooks';
import { useMe } from '@/state/session';

/** Direct link to the results (e.g. from a notification). */
export default function Results() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const me = useMe();
  if (event.isLoading) return <Screen><PageSkeleton /></Screen>;
  if (!event.data) return <Missing query={event} title="Fant ikke arrangementet" />;
  // Everyone else answers on the event's own page.
  const organizes = !!me && (event.data.organizer.id === me.id || event.data.members.some((m) => m.userId === me.id && m.isCohost));
  if (event.data.status !== 'polling' || !organizes) return <Redirect href={`/event/${id}`} />;
  return <ResultsView event={event.data} />;
}
