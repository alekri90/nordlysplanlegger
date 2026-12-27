import { useMemo } from 'react';

import { useToast } from '@/components/ui';
import { useDoneMarks, useEvents, useSetDone } from '@/data/hooks';
import { usePlaceCatalog } from '@/data/places';
import { useRestaurantCatalog } from '@/data/restaurants';
import { today } from '@/lib/dates';
import { whatIsDone, type Done, type DoneKey } from '@/lib/done';
import { haptics } from '@/lib/haptics';
import { useMe } from '@/state/session';

export interface UseDone {
  done: Done;
  /** Signed in, and what was ticked before is read: a tap can be saved. */
  canMark: boolean;
  toggle: (key: DoneKey) => void;
  /** The plans and the ticks are read. Until then the plans tick nothing. */
  ready: boolean;
  /** They couldn't be read. */
  failed: boolean;
  refetch: () => Promise<unknown>;
}

/** «Gjort»: what your finished plans and your own ticks say you have done. Once per page, and handed down to the cards. */
export function useDone(): UseDone {
  const me = useMe();
  const events = useEvents();
  const marks = useDoneMarks();
  const { places } = usePlaceCatalog();
  const { restaurants } = useRestaurantCatalog();
  const set = useSetDone();
  const toast = useToast();
  const day = today();
  // Without the ticks a «not done after all» would be forgotten, and what it took away shown as done.
  const ready = !!events.data && !!marks.data;
  const done = useMemo(() => whatIsDone({ events: ready ? events.data! : [], meId: me?.id, marks: marks.data ?? {}, places, restaurants, today: day }), [ready, events.data, me?.id, marks.data, places, restaurants, day]);
  return {
    done,
    canMark: !!me && ready,
    toggle: (key) => {
      haptics.light();
      set.mutate({ item: key, done: done.tap(key) }, { onError: (e) => toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre', tone: 'error' }) });
    },
    ready,
    failed: !ready && (events.isError || marks.isError),
    refetch: () => Promise.all([events.refetch(), marks.refetch()]),
  };
}
