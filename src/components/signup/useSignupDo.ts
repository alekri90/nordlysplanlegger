import { confirmDecline } from '@/components/event/confirmDecline';
import { useToast } from '@/components/ui';
import { useFestivalActions, useSetRsvp, useSubmitRsvp } from '@/data/hooks';
import type { KitRef } from '@/data/types';
import type { SignupAction } from '@/lib/festivalSignup';
import { useSession } from '@/state/session';

/**
 * Everything the sign-up pages can do, with one way to say that it went wrong. The data is fetched again by the hooks, and the page
 * is made from it: nothing is copied here. `onDone`: what waited for this person is done.
 */
export function useSignupDo(kitRef: KitRef, organizer: string, onDone: (message: string) => void) {
  const toast = useToast();
  const signedIn = useSession((s) => s.status === 'signedIn');
  const { signup } = useFestivalActions(kitRef);
  const rsvpEvent = useSetRsvp(kitRef.eventId ?? '');
  const rsvpLink = useSubmitRsvp(kitRef.token ?? '');
  const busy = signup.isPending || rsvpEvent.isPending || rsvpLink.isPending;

  const fail = (e: unknown) => toast({ message: e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.', tone: 'error' });
  const say = (message: string) => toast({ message, icon: 'info' });

  /** True when it went through. `done`: with that, nothing waits for them any more. */
  const run = async (input: SignupAction, done?: string): Promise<boolean> => {
    if (busy) return false;
    try {
      await signup.mutateAsync(input);
    } catch (e) {
      fail(e);
      return false;
    }
    if (done) onDone(done);
    return true;
  };

  /** «Kan ikke»: asked first, since the organizer is told at once. */
  const decline = () =>
    confirmDecline(organizer, signedIn, () => {
      const sent = kitRef.token ? rsvpLink.mutateAsync({ attending: false }) : rsvpEvent.mutateAsync(false);
      void sent.then(() => onDone(`${organizer} har fått svaret ditt`), fail);
    });

  return { run, decline, say, busy, signedIn };
}
export type SignupDo = ReturnType<typeof useSignupDo>;
