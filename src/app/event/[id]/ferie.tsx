import { router, useLocalSearchParams } from 'expo-router';

import { TripQuestions } from '@/components/trip/TripQuestions';
import { EmptyState, ErrorState, Header, PageSkeleton, Screen } from '@/components/ui';
import { useTrip } from '@/data/hooks';

/** The questions about a holiday, for someone who is on the plan with an account (the organizer too). */
export default function AnswerTrip() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const trip = useTrip({ eventId: id });
  const leave = () => (router.canGoBack() ? router.back() : router.replace(`/event/${id}`));
  if (trip.isLoading) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  if (trip.isError && !trip.data) {
    return (
      <Screen>
        <Header onBack={leave} />
        <ErrorState onRetry={() => trip.refetch()} />
      </Screen>
    );
  }
  if (!trip.data || trip.data.phase === 'decided') {
    return (
      <Screen>
        <Header onBack={leave} />
        <EmptyState icon="map" title="Ferien har gått videre" body="Åpne planen for å se hvor dere skal." action="Åpne planen" onAction={leave} />
      </Screen>
    );
  }
  return <TripQuestions kitRef={{ eventId: id }} trip={trip.data} needsName={false} onExit={leave} onDone={leave} />;
}
