import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';

import { useEvents } from '@/data/hooks';

import { usePushPermission } from './push';
import { countWaiting } from './waitingInvitations';

/**
 * The number on the app's icon: how many invitations wait for my answer, the same as on Hjem. A push brings it while the
 * app is closed (push-dispatch), and this takes it away when I have answered. Signed out there is none.
 * `userId` is undefined while that isn't known yet; the icon keeps its number until then.
 */
export function useIconBadge(userId: string | null | undefined) {
  const events = useEvents();
  const permission = usePushPermission();
  const ready = userId !== undefined && (!userId || events.isSuccess);
  const waiting = userId ? countWaiting(events.data ?? [], userId) : 0;

  // Also when the count is the same as last time: a push may have changed the icon in between (`dataUpdatedAt`), and iOS takes
  // no number before notifications are allowed (`permission`), which a new person does with the invitation already waiting.
  useEffect(() => {
    if (!ready) return;
    queue = queue.then(() => Notifications.setBadgeCountAsync(waiting)).catch(() => {});
  }, [ready, waiting, permission, events.dataUpdatedAt]);
}

/** One at a time, so the newest number is the one that stays. */
let queue: Promise<unknown> = Promise.resolve();
