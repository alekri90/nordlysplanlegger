import { useState } from 'react';
import { Linking } from 'react-native';

import { useToast } from '@/components/ui';
import { BLOCKED_HELP } from '@/components/WebPushCard';
import { useCanGetPush } from '@/data/hooks';
import { whereAmI } from '@/lib/getApp';
import { pushPermissionStatus, registerForPush } from '@/lib/push';
import { waitlistGate, waitlistGateText } from '@/lib/reach';
import { turnOnWebPush, useWebPush } from '@/lib/webPush';
import { useIsSignedIn } from '@/state/session';

/**
 * The waiting list is for people who can be told when a place comes free. `gate` says what stands in the
 * way on a full event (null: nothing), `text` how to say it, and `turnOn` turns notifications on.
 */
export function useWaitlistGate({ full, status, organizer }: { full: boolean; status?: string | null; organizer: string }) {
  const toast = useToast();
  const signedIn = useIsSignedIn();
  const canGetPush = useCanGetPush();
  const where = whereAmI();
  const browser = useWebPush((s) => s.state !== 'none');
  const gate = waitlistGate({ full, status, signedIn, canGetPush, where, browser });
  const [turningOn, setTurningOn] = useState(false);

  const turnOn = async () => {
    setTurningOn(true);
    try {
      if (browser) {
        if (await turnOnWebPush()) return toast({ message: 'Varsler er på', tone: 'success', icon: 'bell' });
        return toast({ message: useWebPush.getState().state === 'blocked' ? BLOCKED_HELP : 'Kunne ikke slå på varsler. Prøv igjen.', tone: 'error' });
      }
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
    /** A push reaches me: undefined until we know, and then the page promises nothing. */
    told: signedIn ? canGetPush : false,
    turnOn,
    turningOn,
  };
}
