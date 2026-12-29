import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { cardsNow } from '@/components/questions/ask';
import { QuestionDeck } from '@/components/questions/QuestionDeck';
import { PageSkeleton, Screen, useToast } from '@/components/ui';
import { keys, queryClient } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import type { Question } from '@/lib/questions';
import { cardsShown, notPutOff, putOff } from '@/state/questionCards';
import { useMe, useSession } from '@/state/session';

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/**
 * What waits for my answer, one card at a time: all of it when the app is opened, or one plan's (`event`) or gang's (`group`).
 * Done with one plan's questions one lands on the plan, unless one came from it (`stay`).
 */
export default function Answers() {
  const { event, group, stay } = useLocalSearchParams<{ event?: string; group?: string; stay?: string }>();
  const toast = useToast();
  const me = useMe();
  const status = useSession((s) => s.status);
  const [start, setStart] = useState<Question[] | null>(null);
  const load = useCallback(() => cardsNow({ eventId: event, groupId: group }), [event, group]);
  // Opened by themselves: not what is put off. Asked for on a plan: everything.
  const everything = !event && !group;

  useEffect(() => {
    if (status !== 'signedIn') return;
    let here = true;
    load()
      .then((cards) => (everything ? notPutOff(cards) : cards))
      .catch(() => [])
      .then((cards) => {
        if (!here) return;
        if (cards.length) setStart(cards);
        else leave();
      });
    return () => {
      here = false;
    };
  }, [status, load, everything]);

  useEffect(() => {
    cardsShown();
    return cardsShown;
  }, []);

  if (status === 'signedOut') return <Redirect href="/" />;
  if (!start) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }

  const finish = (cards: Question[], all: boolean, declined: ReadonlySet<string | null>) => {
    // The answer to an invitation has said so itself.
    if (all && cards.some((c) => c.kind !== 'rsvp')) toast({ message: 'Takk! Da har du svart på alt.', tone: 'success' });
    const plans = [...new Set(cards.map((c) => c.eventId))];
    const plan = plans.length === 1 && plans[0] && !declined.has(plans[0]) ? queryClient.getQueryData<PlannerEvent>(keys.event(plans[0])) : null;
    // Clean and finished: that is where one wants to be. Put off: back to what one was doing.
    if (all && !stay && plan && plan.members.find((m) => m.userId === me?.id)?.status !== 'declined') router.replace(`/event/${plan.id}`);
    else leave();
  };
  return <QuestionDeck start={start} load={everything ? () => load().then(notPutOff) : load} onLater={(k) => void putOff(k)} onClose={leave} onFinish={finish} />;
}
