import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';

import { TEMPTING } from '@/lib/tempting';
import { useCreateDraft } from '@/state/createDraft';
import { useSession } from '@/state/session';

/**
 * Where the home screen widget's buttons lead (nordlysplanlegger://ny): a new plan, from scratch
 * («Inviter venner»), from an idea under «Hva frister?» (?idee=Pizzakveld), or Oppdag (?ideer=1).
 * The home screen goes underneath, so closing the plan lands there.
 */
export default function NewFromWidget() {
  const { idee, ideer } = useLocalSearchParams<{ idee?: string; ideer?: string }>();
  const status = useSession((s) => s.status);
  const me = useSession((s) => s.profile?.id);
  const done = useRef(false);

  useEffect(() => {
    if (status === 'loading' || done.current) return;
    done.current = true;
    if (status !== 'signedIn') {
      router.replace('/');
      return;
    }
    const draft = useCreateDraft.getState();
    const idea = idee ? TEMPTING.find((t) => t.title === idee) : undefined;
    if (idea) draft.startFromIdea({ title: idea.title, kit: idea.kit ?? null, again: null }, me);
    else draft.reset();
    router.dismissTo('/(tabs)');
    if (ideer) router.navigate('/(tabs)/discover');
    else router.push('/create');
  }, [status, idee, ideer, me]);

  return null;
}
