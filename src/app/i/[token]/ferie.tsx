import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { TripQuestions } from '@/components/trip/TripQuestions';
import { EmptyState, Header, PageSkeleton, Screen } from '@/components/ui';
import { useInvite, useTrip } from '@/data/hooks';
import { getGuestName } from '@/lib/guestIdentity';
import { useMe } from '@/state/session';

/** The questions about a holiday, from the invitation. Works without an account. */
export default function AnswerTrip() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const me = useMe();
  const invite = useInvite(token);
  const trip = useTrip({ token });
  // Undefined until this phone has been asked who it belongs to.
  const [known, setKnown] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    getGuestName().then(setKnown);
  }, []);
  const leave = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/i/[token]', params: { token } }));

  if (invite.isLoading || trip.isLoading || known === undefined) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  if (!invite.data || !trip.data || trip.data.phase === 'decided') {
    return (
      <Screen>
        <Header onBack={leave} />
        <EmptyState icon="map" title="Ferien har gått videre" body="Åpne invitasjonen for å se hvor dere skal." action="Åpne invitasjonen" onAction={leave} />
      </Screen>
    );
  }
  return (
    <TripQuestions
      kitRef={{ token }}
      trip={trip.data}
      knownName={me ? null : (invite.data.myResponse?.name ?? known)}
      needsName={!me && !invite.data.myResponse && !known}
      onExit={leave}
      onDone={() => router.replace({ pathname: '/i/[token]', params: { token } })}
    />
  );
}
