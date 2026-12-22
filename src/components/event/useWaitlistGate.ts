import { useState } from 'react';
import { Linking } from 'react-native';

import { useToast } from '@/components/ui';
import { useCanGetPush } from '@/data/hooks';
import { whereAmI } from '@/lib/getApp';
import { pushPermissionStatus, registerForPush } from '@/lib/push';
import { waitlistGate, waitlistGateText } from '@/lib/reach';
import { useIsSignedIn } from '@/state/session';

/**
 * The waiting list is for people who can be told when a place comes free. `gate` says what stands in the
 * way on a full event (null: nothing), `text` how to say it, and `turnOn` turns notifications on.
 */
export function useWaitlistGate({ full, status, organizer }: { full: boolean; status?: string | null; organizer: string }) {
  const toast = useToast();
  const signedIn = useIsSignedIn();
  const canGetPush = useCanGetPush(full || status === 'waitlisted');
  const where = whereAmI();
  const gate = waitlistGate({ full, status, signedIn, canGetPush, where });
  const [turningOn, setTurningOn] = useState(false);

  const turnOn = async () => {
    setTurningOn(true);
    try {
      if (await registerForPush()) return toast({ message: 'Varsler er på', tone: 'success', icon: 'bell' });
      // Said no before: only the phone's settings can turn them on (the app notices when you come back).
      if ((await pushPermissionStatus()) === 'denied') return await Linking.openSettings();
      toast({ message: 'Kunne ikke slå på varsler. Prøv igjen.', tone: 'error' });
    } catch {
      toast({ message: 'Kunne ikke slå på varsler. Prøv igjen.', tone: 'error' });
    } finally {
      setTurningOn(false);
    }
  };

  return {
    gate,
    text: gate ? waitlistGateText(gate, organizer, where) : null,
    /** Already in line, but a push can't get here: the page must not promise one. */
    waitingUnreached: status === 'waitlisted' && (!signedIn || canGetPush === false),
    inApp: where === 'app',
    turnOn,
    turningOn,
  };
}
