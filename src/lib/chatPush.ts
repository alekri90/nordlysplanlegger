import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import type { ChatRef } from '@/data/types';

import { chatHome } from './chat';

/** The chat on the screen now. What is written there is read as it comes, so the phone doesn't show it on top. */
let open: string | null = null;

const isFrom = (data: Record<string, unknown> | null | undefined, home: string | null) => data?.kind === 'chat' && !!home && typeof data.url === 'string' && data.url.split('?')[0] === home;

export const isOpenChat = (data: Record<string, unknown> | null | undefined) => isFrom(data, open);

/** While the chat is looked at: no notices about it, and those that wait on the phone are taken away. */
export function useLookingAtChat(chat: ChatRef, looking: boolean) {
  const home = chatHome(chat);
  useEffect(() => {
    if (!looking) return;
    open = home;
    if (Platform.OS !== 'web') {
      Notifications.getPresentedNotificationsAsync()
        .then((all) => Promise.all(all.filter((n) => isFrom(n.request.content.data, home)).map((n) => Notifications.dismissNotificationAsync(n.request.identifier))))
        .catch(() => {});
    }
    return () => {
      if (open === home) open = null;
    };
  }, [home, looking]);
}
