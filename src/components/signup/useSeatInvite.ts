import { useState } from 'react';

import { useShareTo } from '@/components/event/ShareSheet';
import { useToast } from '@/components/ui';
import { useFestivalActions } from '@/data/hooks';
import type { KitRef } from '@/data/types';
import { inviteUrl } from '@/lib/config';
import { seatInviteText, type FestivalSignup } from '@/lib/festivalSignup';

/** Somebody who comes along: a name only (`memberId` null), or on the plan without the app. */
export type SeatGuest = { memberId: string | null; host: string; name: string };
export const guestKey = (g: SeatGuest) => g.memberId ?? `${g.host}·${g.name}`;

/**
 * «Inviter»: a link of their own to somebody I bring, so that they register, answer for themselves and get the app. A name becomes a
 * person on the plan here, still paid for by the same one. The link is theirs alone: it is never the one to share with everybody.
 */
export function useSeatInvite(kitRef: KitRef, { title, signup, all }: { /** The festival. */ title: string; signup: FestivalSignup | null; /** Every day of the festival. */ all: string[] }) {
  const { invite } = useFestivalActions(kitRef);
  const share = useShareTo();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  /** `payer`: by name, when somebody else pays for them. True when it was shared or copied. */
  const send = async (g: SeatGuest, payer: string | null): Promise<boolean> => {
    if (busy) return false;
    setBusy(guestKey(g));
    try {
      const token = await invite.mutateAsync(g.memberId ? { memberId: g.memberId } : { host: g.host, name: g.name });
      const url = inviteUrl(token);
      return await share('more', { url, title, message: seatInviteText(title, signup?.days ?? null, all, g.name, payer, url) });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lage lenken', tone: 'error' });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { send, busy };
}
export type SeatInvite = ReturnType<typeof useSeatInvite>;
