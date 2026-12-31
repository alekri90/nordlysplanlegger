import { confirmDecline } from '@/components/event/confirmDecline';
import { useToast } from '@/components/ui';
import { useFestivalActions, useSetRsvp, useSubmitRsvp } from '@/data/hooks';
import type { KitRef } from '@/data/types';
import type { SignupAction } from '@/lib/festivalSignup';
import { useSession } from '@/state/session';

/**
 * Everything the sign-up pages can do: the answer, the payment and the rest, with one error message for all of them. The data is
 * refetched by the hooks, so the page is derived from it again: nothing is copied here.
 */
export function useSignupDo(kitRef: KitRef, organizer: string, { onDone }: { /** After what waited is done: the words to say. */ onDone?: (message: string) => void } = {}) {
  const toast = useToast();
  const signedIn = useSession((s) => s.status === 'signedIn');
  const { signup } = useFestivalActions(kitRef);
  const rsvpEvent = useSetRsvp(kitRef.eventId ?? '');
  const rsvpLink = useSubmitRsvp(kitRef.token ?? '');

  const fail = (e: unknown) => toast({ message: e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.', tone: 'error' });

  /** True when it went through. `done`: what waited is answered, so the words are said. */
  const run = async (input: SignupAction, done?: string): Promise<boolean> => {
    try {
      await signup.mutateAsync(input);
      if (done) onDone?.(done);
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };

  /** «Kan ikke»: asked first, since the organizer is told at once. */
  const decline = () =>
    confirmDecline(organizer, signedIn, () => {
      const send = kitRef.token ? rsvpLink.mutateAsync({ attending: false }) : rsvpEvent.mutateAsync(false);
      void send
        .then(() => onDone?.(`${organizer} har fått svaret ditt`))
        .catch(fail);
    });

  return { run, decline, busy: signup.isPending || rsvpEvent.isPending || rsvpLink.isPending, fail, toast };
}
