import { useState } from 'react';

import { EmptyState, Screen } from '@/components/ui';
import { tryAgain } from '@/state/session';

/** The first thing on the screen when the app is opened without a network and doesn't remember who uses it. */
export function NoContact() {
  const [busy, setBusy] = useState(false);
  const again = async () => {
    setBusy(true);
    await tryAgain();
    setBusy(false);
  };
  return (
    <Screen style={{ justifyContent: 'center' }}>
      <EmptyState icon="wifi-off" title="Får ikke kontakt" body="Sjekk nettet. Vi prøver igjen av oss selv." action={busy ? 'Prøver …' : 'Prøv igjen'} onAction={busy ? undefined : again} />
    </Screen>
  );
}
