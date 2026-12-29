import { router } from 'expo-router';

import { Missing } from '@/components/Missing';
import { PageSkeleton, Screen } from '@/components/ui';
import { useSession } from '@/state/session';

/** A kept plan that can't be shown: on its way, not signed in (from a notification, or a page loaded again), or not there. */
export function NoPlanDraft({ query, back }: { query: { isLoading: boolean; error: unknown; refetch: () => unknown }; back?: 'close' }) {
  const status = useSession((s) => s.status);
  if (status === 'loading' || query.isLoading) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  if (status === 'signedOut') {
    return <Missing query={query} back={back} icon="user" title="Logg inn for å se utkastet" body="Bare de som planlegger, ser det." action="Logg inn" onAction={() => router.push('/auth')} />;
  }
  return <Missing query={query} back={back} title="Fant ikke utkastet" body="Det kan være slettet, eller du er ikke med på det lenger." />;
}
