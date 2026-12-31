import { Redirect } from 'expo-router';
import { useState } from 'react';

import { Missing } from '@/components/Missing';
import { backToCards } from '@/components/questions/ask';
import { EmptyState, Header, PageSkeleton, Screen, useToast } from '@/components/ui';
import { useEvent, useEventKit, useFestival, useInvite } from '@/data/hooks';
import type { KitRef } from '@/data/types';
import { daysText, includedText, readPlan } from '@/lib/festival';
import { roomLeft, signupStep, signupWords } from '@/lib/festivalSignup';
import { isOver } from '@/lib/trip';
import { gutter, spacing } from '@/theme';

import { AnswerPage } from './AnswerPage';
import { DonePage } from './DonePage';
import type { SignupPlan } from './Parts';
import { PayPage, YesPage } from './PayPage';
import { Steps } from './Steps';
import { useSeatInvite } from './useSeatInvite';
import { useSignupDo } from './useSignupDo';

/**
 * «Blir du med?» → the payment → signed up. A page of its own, the same from the app and through a link. Which part it shows follows
 * from the step (signupStep), so it is always the next thing to do. `tilbake`: from a question card, so many pages back when it is done.
 */
export function SignupScreen({ kitRef, tilbake }: { kitRef: KitRef; tilbake?: string }) {
  const toast = useToast();
  const q = useFestival(kitRef);
  const kit = useEventKit(kitRef);
  const event = useEvent(kitRef.token ? undefined : (kitRef.eventId ?? undefined)).data;
  const invite = useInvite(kitRef.token ?? undefined).data;
  const [editing, setEditing] = useState(false);
  const v = q.data;
  const e = event ?? invite?.event;
  const all = v?.days.map((x) => x.day) ?? [];

  const d = useSignupDo(kitRef, v?.organizerName ?? '', (message) => {
    setEditing(false);
    toast({ message, tone: 'success' });
    backToCards(tilbake);
  });
  const seatInvite = useSeatInvite(kitRef, { title: e?.title ?? '', signup: v?.signup ?? null, all });

  if (!v) {
    if (q.isError || q.isSuccess) return <Missing query={q} title="Fant ikke påmeldingen" body="Den kan være trukket tilbake." />;
    return (
      <Screen>
        <Header />
        <PageSkeleton />
      </Screen>
    );
  }
  const s = v.signup;
  // Through a link, before they are on the plan: they register first.
  if (kitRef.token && s && !s.mine) return <Redirect href={{ pathname: '/i/[token]/registrer', params: { token: kitRef.token, ...(tilbake ? { tilbake } : {}) } }} />;

  const over = !!e && (isOver({ ...e, activityType: 'festival' }) || e.status === 'cancelled');
  const at = signupStep(s, over);
  const words = signupWords(v, { closed: over });
  if (!s || !at || !words) {
    return (
      <Screen>
        <Header />
        <EmptyState icon="calendar" title={over ? 'Festivalen er over' : 'Ingenting å svare på nå'} body={over ? 'Det er ikke mer å gjøre her.' : 'Du får beskjed når dagen er bestemt.'} />
      </Screen>
    );
  }

  const plan: SignupPlan = { title: e?.title ?? '', when: daysText(s.days, all), image: e?.coverImageUrl || null, included: includedText(readPlan(kit.data?.details?.festival)) };
  // «Endre», «Bli med likevel», «Jeg betaler selv»: the answer again. Never on top of a payment that is being checked.
  const again = editing && at.state !== 'checking' && at.state !== 'over' && roomLeft(s) !== 0;
  const answering = at.state === 'answer' || again;
  const paying = at.state === 'pay' || at.state === 'asked' || at.state === 'waiting' || at.state === 'checking';
  const stop = () => setEditing(false);

  return (
    <Screen>
      <Header onBack={again ? stop : undefined} />
      <Steps step={answering ? 1 : at.step} done={!answering && (at.state === 'in' || at.state === 'booked')} style={{ paddingHorizontal: gutter, marginTop: spacing.xs }} />
      {answering ? (
        <AnswerPage v={v} s={s} plan={plan} again={at.state !== 'answer' && at.state !== 'declined'} d={d} onSaved={stop} />
      ) : at.state === 'yes' ? (
        <YesPage v={v} s={s} plan={plan} d={d} />
      ) : paying ? (
        <PayPage key={at.order!.id} v={v} s={s} at={at} words={words} plan={plan} d={d} invite={seatInvite} onEdit={() => setEditing(true)} />
      ) : (
        <DonePage v={v} s={s} at={at} words={words} plan={plan} kitRef={kitRef} d={d} invite={seatInvite} onEdit={() => setEditing(true)} />
      )}
    </Screen>
  );
}
