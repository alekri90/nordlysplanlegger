// The push one phone gets. No Deno or Supabase here, so the Node tests can run it (src/lib/__tests__/pushMessage.test.ts).

export type Phone = {
  token: string;
  platform: string;
  /** Its app takes the number off the icon when the invitation is answered. Older ones don't, and would be stuck with it. */
  keeps_badge: boolean;
};

type Content = { id: string; title: string; body: string | null; data: Record<string, unknown> | null };

/** Only iPhones take a number along with a push, and only an app that takes it away again should get one. */
export const takesBadge = (phone: Phone) => phone.platform === 'ios' && phone.keeps_badge === true;

/** `waiting`: how many invitations wait for this person's answer, or null when that isn't known. */
export function appMessage(n: Content, phone: Phone, waiting: number | null) {
  const spontaneous = (n.data as { spontaneous?: boolean } | null)?.spontaneous === true;
  return {
    to: phone.token,
    title: n.title,
    body: n.body ?? undefined,
    sound: 'default',
    data: { ...(n.data ?? {}), notificationId: n.id },
    channelId: spontaneous ? 'spontant' : 'default',
    // «Hvem er gira?» can't wait: through Focus on iPhone, heads-up on Android.
    ...(spontaneous && { priority: 'high', interruptionLevel: 'time-sensitive' }),
    // Never 0: people have reported that iOS then takes the notification itself away from the lock screen. With none
    // waiting the icon is left as it is, and the app takes an old number away the next time it is opened.
    ...(takesBadge(phone) && waiting !== null && waiting > 0 && { badge: waiting }),
  };
}
