import { useRef, useState } from 'react';

import { useShareTo } from '@/components/event/ShareSheet';
import { useToast } from '@/components/ui';
import { useKitActions } from '@/data/hooks';
import type { CompanyInvite, KitRef } from '@/data/types';
import { inviteUrl } from '@/lib/config';
import { formatMedium } from '@/lib/dates';
import { companyInviteText } from '@/lib/plusOne';

import { kitError } from './kitShared';

/** What the message says about the plan. */
export type PlanWords = { title: string; date: string | null | undefined };

/**
 * «Send lenke til Thea»: somebody who comes along gets a link of their own, sees the plan, answers for themselves and gets the app.
 * From here they are a person on the plan. The link is theirs alone: it is never the one to share with everybody.
 */
export function useCompanyInvite(kitRef: KitRef, plan: PlanWords) {
  const { inviteCompany } = useKitActions(kitRef);
  const share = useShareTo();
  const toast = useToast();
  // Made, but the sharing was called off: the next tap shares the same link, and doesn't make a person of somebody else.
  const made = useRef(new Map<string, string>());
  /** The name it is being made for. */
  const [busy, setBusy] = useState<string | null>(null);
  /** True when it was shared or copied. */
  const send = async (who: CompanyInvite, name: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(name);
    try {
      const key = 'invited' in who ? who.invited : `${who.memberId ?? ''}·${name}`;
      const token = made.current.get(key) ?? (await inviteCompany.mutateAsync(who));
      made.current.set(key, token);
      const url = inviteUrl(token);
      return await share('more', { url, title: plan.title, message: companyInviteText(plan.title, plan.date ? formatMedium(plan.date).toLowerCase() : null, name, url) });
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { send, busy };
}
