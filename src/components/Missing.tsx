import { router } from 'expo-router';

import { EmptyState, Header, Screen } from '@/components/ui';
import type { EmptyProps } from '@/components/ui/States';
import { isNoNetwork } from '@/lib/network';

/**
 * A page with nothing to show. Without an answer from the server it says so and tries again; `title` and `body` are for
 * when it really isn't there.
 */
export function Missing({ query, back = 'back', ...gone }: EmptyProps & { query: { error: unknown; refetch: () => unknown }; back?: 'back' | 'close' }) {
  const again = () => void query.refetch();
  return (
    <Screen>
      {router.canGoBack() ? <Header back={back} /> : null}
      {isNoNetwork(query.error) ? (
        <EmptyState icon="wifi-off" title="Får ikke kontakt" body="Sjekk nettet. Vi prøver igjen av oss selv." action="Prøv igjen" onAction={again} />
      ) : (
        <EmptyState icon="help-circle" {...gone} />
      )}
    </Screen>
  );
}
