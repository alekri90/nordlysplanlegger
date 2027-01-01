import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { backToCards } from '@/components/questions/ask';
import { TripQuestions } from '@/components/trip/TripQuestions';
import { EmptyState, ErrorState, Header, PageSkeleton, Screen } from '@/components/ui';
import { useInvite, useTrip } from '@/data/hooks';
import { getGuestName } from '@/lib/guestIdentity';
import { givenName } from '@/lib/names';
import { useNeedsAccount } from '@/lib/useNeedsAccount';
import { useMe } from '@/state/session';

/** The questions about a holiday, from the invitation. Works without an account. */
export default function AnswerTrip() {
  // `tilbake`: from a question card (see the invitation).
  const { token, tilbake } = useLocalSearchParams<{ token: string; tilbake?: string }>();
  const me = useMe();
  const invite = useInvite(token);
  const locked = useNeedsAccount(invite.data);
  const trip = useTrip({ token });
  // Undefined until this phone has been asked who it belongs to.
  const [known, setKnown] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    getGuestName().then(setKnown);
  }, []);
  const leave = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/i/[token]', params: { token } }));

  // «Med appen»: the invitation shows the way in.
  if (locked) return <Redirect href={{ pathname: '/i/[token]', params: { token } }} />;
  if (invite.isLoading || trip.isLoading || known === undefined) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  if ((invite.isError && !invite.data) || (trip.isError && !trip.data)) {
    return (
      <Screen>
        <Header onBack={leave} />
        <ErrorState onRetry={() => void Promise.all([invite.refetch(), trip.refetch()])} />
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
  const name = givenName(invite.data.myResponse) ?? known;
  return (
    <TripQuestions
      kitRef={{ token }}
      trip={trip.data}
      knownName={me ? null : name}
      needsName={!me && !name}
      onExit={leave}
      onDone={() => backToCards(tilbake) || router.replace({ pathname: '/i/[token]', params: { token } })}
    />
  );
}
