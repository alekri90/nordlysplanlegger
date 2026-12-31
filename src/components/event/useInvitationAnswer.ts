import { router } from 'expo-router';

import { confirmDecline } from '@/components/event/confirmDecline';
import { useToast, type IconName } from '@/components/ui';
import { openSignup } from '@/components/signup/go';
import { useCanGetPush, useFestival, useSubmitRsvp } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { formatShort, formatTime } from '@/lib/dates';
import { firstName, optionsSummary, spontaneousWhen } from '@/lib/eventText';
import { priceToOrganizer } from '@/lib/payments';
import { krInText } from '@/lib/price';
import { SIGNUP_CLOSED, signupClosed } from '@/lib/signupUntil';
import { daysText, isTrip, lastsDays } from '@/lib/trip';

type Options = {
  /** After an answer given right here. */
  onAnswered?: (attending: boolean) => void;
  /** From a question card: the page that takes the answer comes back to it. */
  fromCard?: boolean;
};

/**
 * Answering an invitation without opening it: on Hjem, and on a question card. With a date a yes is one tap. Finding a date
 * needs the days, a holiday who is coming, a festival which day, and a full plan or one somebody lays out money for may need
 * a word first: those have pages of their own.
 */
export function useInvitationAnswer(e: PlannerEvent, { onAnswered, fromCard }: Options = {}) {
  const toast = useToast();
  const token = e.inviteToken ?? '';
  const rsvp = useSubmitRsvp(token);
  const host = firstName(e.organizer.name);
  const poll = e.status === 'polling';
  const interest = e.status === 'draft';
  const trip = isTrip(e);
  const festival = e.activityType === 'festival';
  // Asked with a price and a time limit: the answer has a page of its own, and the payment follows.
  const signup = useFestival({ eventId: e.id }, festival && !poll && !interest).data?.signup ?? null;
  // Places are given out once there is a date (as on the server).
  const full = !poll && !interest && !!e.maxParticipants && (e.placesTaken ?? 0) >= e.maxParticipants;
  // The waiting list needs notifications: without them the invitation says what to do. And when somebody lays out
  // the money, the invitation asks for a number.
  const laidOut = !poll && (e.activityType === 'cinema' || priceToOrganizer(e.price ?? null));
  const push = useCanGetPush(full || laidOut);
  const canWait = push !== false;
  // Until we know that the app can tell them, the invitation decides.
  const mayAsk = laidOut && push !== true;

  // Too late to say yes: the invitation says so, and who to ask.
  const closed = !poll && !interest && signupClosed(e);

  const time = e.startTime ? `kl. ${formatTime(e.startTime)}` : null;
  const when = closed
    ? SIGNUP_CLOSED
    : trip
    ? (e.selectedDate ? daysText(e.selectedDate, e.endDate) : 'Bli med å planlegge')
    : poll
    ? `Velg dager · ${optionsSummary(e.options.map((o) => o.date))}`
    : interest
      ? 'Dato ikke satt ennå'
      : signup
      ? [formatShort(signup.days[0]), `${krInText(signup.priceOre)} per person`].join(' · ')
      : (e.spontaneous && spontaneousWhen(e)) || [e.selectedDate ? (lastsDays(e) ? daysText(e.selectedDate, e.endDate) : formatShort(e.selectedDate)) : null, time].filter(Boolean).join(' · ');
  const yes = closed ? 'Se invitasjonen' : poll || festival || (trip && !interest) ? 'Svar' : trip ? 'Bli med' : interest ? 'Jeg er med' : full ? (canWait ? 'Venteliste' : 'Se invitasjonen') : e.spontaneous ? 'Jeg blir med' : 'Bli med';
  const icon: IconName | undefined = signup || closed ? undefined : poll || festival ? 'calendar' : full ? (canWait ? 'clock' : undefined) : 'check';

  const params = { token, ...(fromCard ? { tilbake: '1' } : {}) };
  const open = () => router.push({ pathname: '/i/[token]', params });
  const answer = async (attending: boolean) => {
    try {
      await rsvp.mutateAsync({ attending });
      toast(
        attending
          ? full
            ? { message: 'Du står på ventelisten – du får beskjed om det blir plass', icon: 'clock' }
            : { message: interest ? `${host} vet at du er med` : `Du kommer! ${host} får beskjed.`, tone: 'success' }
          : `${host} har fått svaret ditt`,
      );
      onAnswered?.(attending);
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : 'Kunne ikke sende svaret', tone: 'error' });
    }
  };
  // A holiday asks for more than a yes: who is coming, and when.
  const accept = () => {
    if (signup) return openSignup({ eventId: e.id }, fromCard ? '1' : undefined);
    if (trip) return interest ? router.push({ pathname: '/i/[token]/ferie', params }) : open();
    if (poll) return router.push({ pathname: '/i/[token]/respond', params });
    if (closed || (full && !canWait) || mayAsk || festival) return open();
    void answer(true);
  };
  const decline = () => confirmDecline(host, true, () => void answer(false));

  return { host, when, yes, icon, pending: rsvp.isPending, poll, interest, open, accept, decline };
}
