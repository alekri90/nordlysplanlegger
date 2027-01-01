import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { linkCardsNow } from '@/components/questions/ask';
import { QuestionDeck } from '@/components/questions/QuestionDeck';
import { ErrorState, Header, PageSkeleton, Screen } from '@/components/ui';
import { useInvite } from '@/data/hooks';
import type { Question } from '@/lib/questions';
import { useNeedsAccount } from '@/lib/useNeedsAccount';

/**
 * What the plan still asks a guest on the link, one card at a time. Right after the answer (`takk`) the thank-you page
 * comes last, also when they close the cards; from the plan they are back on the plan.
 */
export default function LinkAnswers() {
  const { token, takk, attending, name } = useLocalSearchParams<{ token: string; takk?: string; attending?: string; name?: string }>();
  const invite = useInvite(token);
  const locked = useNeedsAccount(invite.data);
  const eventId = invite.data?.event.id;
  const [start, setStart] = useState<Question[] | null>(null);
  const load = useCallback(() => linkCardsNow(token, eventId!), [token, eventId]);

  const leave = useCallback(() => {
    if (takk) router.replace({ pathname: '/i/[token]/done', params: { token, ...(attending ? { attending } : {}), ...(name ? { name } : {}) } });
    else if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/i/[token]', params: { token } });
  }, [takk, token, attending, name]);

  useEffect(() => {
    if (!eventId) return;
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
  }, [eventId, load, leave]);

  // «Med appen»: the invitation shows the way in. «Kan ikke» goes on to the thank-you page.
  if (locked && !takk) return <Redirect href={{ pathname: '/i/[token]', params: { token } }} />;
  if (invite.isError && !invite.data) {
    return (
      <Screen>
        <Header onBack={leave} />
        <ErrorState onRetry={() => void invite.refetch()} />
      </Screen>
    );
  }
  if (!start) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  return <QuestionDeck start={start} load={load} token={token} onClose={leave} onFinish={leave} />;
}
