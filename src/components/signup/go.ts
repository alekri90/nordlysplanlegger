import { router } from 'expo-router';

import type { KitRef } from '@/data/types';

/** «Svar», «Betal»: to the page for it, with an account or through a link. `tilbake`: from a question card, so many pages back. */
export function openSignup(ref: KitRef, tilbake?: string) {
  const params = tilbake ? { tilbake } : {};
  if (ref.token) router.push({ pathname: '/i/[token]/pamelding', params: { token: ref.token, ...params } });
  else router.push({ pathname: '/event/[id]/pamelding', params: { id: ref.eventId!, ...params } });
}
