import type { InviteView } from '@/data/types';
import { needsAccount } from '@/lib/answerWay';
import { useSession } from '@/state/session';

/** «Med appen»: this visitor needs an account before anything but «kan ikke». False until we know who they are. */
export function useNeedsAccount(invite: InviteView | null | undefined): boolean {
  const signedIn = useSession((s) => s.status !== 'signedOut');
  return !!invite && needsAccount({ appRequired: invite.event.appRequired, signedIn, personal: invite.personal, status: invite.myResponse?.status });
}
