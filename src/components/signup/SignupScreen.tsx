import { Redirect } from 'expo-router';
import { useState } from 'react';

import { backToCards } from '@/components/questions/ask';
import { Missing } from '@/components/Missing';
import { EmptyState, Header, PageSkeleton, Screen, useToast } from '@/components/ui';
import { useEvent, useEventKit, useFestival, useInvite } from '@/data/hooks';
import type { KitRef } from '@/data/types';
import { readPlan } from '@/lib/festival';
import { heldOrder, signupStep, signupWords } from '@/lib/festivalSignup';
import { useSession } from '@/state/session';
import { spacing } from '@/theme';

import { AnswerPage } from './AnswerPage';
import { DonePage, PickSheet } from './DonePage';
import { YesPage, PayPage } from './PayPage';
import { Steps } from './Steps';
import { useSeatInvite } from './useSeatInvite';
import { useSignupDo } from './useSignupDo';

/**
 * «Blir du med?», the payment, and that one is in: a page of its own. Which page it is comes from the step (signupStep), so the
 * page is the same whether one came from a plan, a link or a question card. `tilbake`: from a question card, so many pages back
 * when what waited is done.
 */
export function SignupScreen({ kitRef, tilbake }: { kitRef: KitRef; /** From a question card: so many pages back when it is answered. */ tilbake?: string }) {
  const toast = useToast();
  const q = useFestival(kitRef);
  const kit = useEventKit(kitRef);
  const event = useEvent(kitRef.token ? undefined : (kitRef.eventId ?? undefined)).data;
  const invite = useInvite(kitRef.token ?? undefined).data;
  const signedIn = useSession((s) => s.status === 'signedIn');
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const v = q.data;
  const title = event?.title ?? invite?.event.title ?? '';
  const organizer = v?.organizerName ?? '';
  const plan = readPlan(kit.data?.details?.festival);

  // What waited is done: a toast, and back to the cards when we came from there.
  const finish = (message: string) => {
    toast({ message, tone: 'success' });
    if (tilbake) backToCards(tilbake);
  };
  const d = useSignupDo(kitRef, organizer, { onDone: finish });
  const seatInvite = useSeatInvite(kitRef, { title, signup: v?.signup ?? null, all: v?.days.map((x) => x.day) ?? [] });

  if (q.isLoading || (q.isPending && !q.isError)) {
    return (
      <Screen>
        <Header />
        <PageSkeleton />
      </Screen>
    );
  }
  if (!v) return <Missing query={q} title="Fant ikke påmeldingen" body="Den kan være trukket tilbake." />;
  // Through a link, before the plan has us: the page where we register comes first.
  if (kitRef.token && v.signup && !v.signup.mine) return <Redirect href={{ pathname: '/i/[token]/registrer', params: { token: kitRef.token } }} />;

  const s = v.signup;
  const at = signupStep(s);
  const words = signupWords(v);
  if (!s || !at || !words) {
    return (
      <Screen>
        <Header />
        <EmptyState icon="calendar" title="Ingenting å svare på nå" body="Påmeldingen er ikke sendt ut, eller den er over." />
      </Screen>
    );
  }

  // The page for the step, and «Endre» while nothing is held: then the answer comes again.
  const held = !!at.order && heldOrder(at.order);
  const answering = at.state === 'answer' || at.state === 'declined' || (editing && (at.state === 'theirs' || at.state === 'pay' || at.state === 'asked') && !held);
  const done = at.state === 'in' || at.state === 'booked';
  const token = kitRef.token ?? null;

  return (
    <Screen>
      <Header />
      <Steps step={at.step} done={done} style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xs }} />
      {answering ? (
        <AnswerPage
          v={v}
          s={s}
          plan={plan}
          title={title}
          heading={at.state === 'answer' ? words.title : 'Blir du med likevel?'}
          d={d}
          onSaved={() => setEditing(false)}
        />
      ) : at.state === 'yes' ? (
        <YesPage words={words} title={title} d={d} />
      ) : at.state === 'pay' || at.state === 'asked' || at.state === 'waiting' || at.state === 'checking' ? (
        <PayPage v={v} s={s} at={at} words={words} title={title} d={d} invite={seatInvite} onEdit={() => setEditing(true)} />
      ) : (
        <DonePage v={v} at={at} words={words} title={title} d={d} invite={seatInvite} signedIn={signedIn} token={token} onEdit={() => setEditing(true)} onPick={setPick} />
      )}
      <PickSheet visible={!!pick} v={v} seatId={pick} d={d} onClose={() => setPick(null)} onDone={() => setPick(null)} />
    </Screen>
  );
}
