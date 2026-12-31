import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { cardsNow } from '@/components/questions/ask';
import { QuestionDeck } from '@/components/questions/QuestionDeck';
import { PageSkeleton, Screen, useToast } from '@/components/ui';
import { keys, queryClient } from '@/data/hooks';
import type { MyQuestions, PlannerEvent } from '@/data/types';
import { myCards, type Question } from '@/lib/questions';
import { useQuestionCards } from '@/state/questionCards';
import { useMe, useSession } from '@/state/session';

/** Also on the other plans, as far as we know. */
const nothingLeft = () => !myCards(queryClient.getQueryData<MyQuestions>(keys.questions) ?? { events: [], groups: [] }).length;

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/**
 * What waits for my answer, one card at a time: one plan's (`event`), one gang's (`group`), or all of it. «Senere» and ✕ leave
 * the rest on Hjem and on the plan.
 * Done with one plan's questions one lands on the plan, unless one came from it (`stay`).
 */
export default function Answers() {
  const { event, group, stay } = useLocalSearchParams<{ event?: string; group?: string; stay?: string }>();
  const toast = useToast();
  const me = useMe();
  const status = useSession((s) => s.status);
  const [start, setStart] = useState<Question[] | null>(null);
  const load = useCallback(() => cardsNow({ eventId: event, groupId: group }), [event, group]);

  useEffect(() => {
    if (status !== 'signedIn') return;
    let here = true;
    load()
      .catch(() => [])
      .then((cards) => {
        if (!here) return;
        if (cards.length) setStart(cards);
        else leave();
      });
    return () => {
      here = false;
    };
  }, [status, load]);

  useEffect(() => {
    useQuestionCards.setState({ open: true, shown: true });
    return () => useQuestionCards.setState({ open: false });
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
    // The sign-up page says its own words: a card that opens it is not answered here.
    if (all && cards.some((c) => c.kind !== 'rsvp' && c.kind !== 'signup' && c.kind !== 'pay' && c.kind !== 'check')) toast({ message: nothingLeft() ? 'Takk! Da har du svart på alt.' : 'Takk for svaret!', tone: 'success' });
    const plans = [...new Set(cards.map((c) => c.eventId))];
    const plan = plans.length === 1 && plans[0] && !declined.has(plans[0]) ? queryClient.getQueryData<PlannerEvent>(keys.event(plans[0])) : null;
    // Clean and finished: that is where one wants to be. Put off: back to what one was doing.
    if (all && !stay && plan && plan.members.find((m) => m.userId === me?.id)?.status !== 'declined') router.replace(`/event/${plan.id}`);
    else leave();
  };
  return <QuestionDeck start={start} load={load} onClose={leave} onFinish={finish} />;
}
