import { useState } from 'react';

import { useToast } from '@/components/ui';
import { useEvent, useEventKit, useFestival, useFestivalActions } from '@/data/hooks';
import type { FestivalManage } from '@/data/types';
import { readPlan } from '@/lib/festival';
import { haptics } from '@/lib/haptics';

/** What the organizer's own pages are made from: the plan, the sign-up, and one way to change it and to say that it went wrong. */
export function useOrganize(eventId: string) {
  const toast = useToast();
  const q = useFestival({ eventId });
  const event = useEvent(eventId).data ?? null;
  const kit = useEventKit({ eventId });
  const { manage } = useFestivalActions({ eventId });
  /** Which button is working: there are several on a page. */
  const [doing, setDoing] = useState<string | null>(null);

  /** What the database answers, or null when it didn't go through. */
  const run = async (input: FestivalManage, done?: string, key: string = input.action): Promise<{ ok: true; result: unknown } | null> => {
    if (doing) return null;
    setDoing(key);
    haptics.light();
    try {
      const result = await manage.mutateAsync({ eventId, input });
      if (done) toast({ message: done, tone: 'success', icon: 'check' });
      return { ok: true, result };
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.', tone: 'error' });
      return null;
    } finally {
      setDoing(null);
    }
  };
  return { q, v: q.data ?? null, event, plan: readPlan(kit.data?.details?.festival), planReady: kit.isSuccess, run, doing };
}
export type Organize = ReturnType<typeof useOrganize>;
