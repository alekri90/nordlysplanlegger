import { router } from 'expo-router';
import { useState } from 'react';

import { usePayPhoneRequired } from '@/components/payments/PhonePrompt';
import { Button, Card, ScreenScroll, Text } from '@/components/ui';
import { queryClient } from '@/data/hooks';
import type { FestivalView, KitRef } from '@/data/types';
import { bound, placesText, roomLeft, type FestivalSignup, type SignupStep, type SignupWords } from '@/lib/festivalSignup';
import { krInText } from '@/lib/price';
import { spacing } from '@/theme';

import { InviteRows } from './InviteRows';
import { PlanLine, Title, type SignupPlan } from './Parts';
import { PayForSheet, PickSheet } from './SignupSheets';
import type { SignupDo } from './useSignupDo';
import type { SeatInvite } from './useSeatInvite';

/**
 * Nothing more to do now: signed up, or somebody else pays, or no. What it says, and everybody whose seat I pay for, so that the last
 * thing left is to get them into the app.
 */
export function DonePage({ v, s, at, words, plan, kitRef, d, invite, onEdit }: { v: FestivalView; s: FestivalSignup; at: SignupStep; words: SignupWords; plan: SignupPlan; kitRef: KitRef; d: SignupDo; invite: SeatInvite; /** To the answer: «Jeg betaler selv», «Bli med likevel». */ onEdit: () => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const phone = usePayPhoneRequired(kitRef);
  const orders = [...(at.order ? [at.order] : []), ...at.also];
  const seats = orders.flatMap((o) => o.seats);
  const paid = orders.filter((o) => o.state === 'confirmed').reduce((n, o) => n + o.amountOre, 0);
  const signedUp = at.state === 'in' || at.state === 'booked';
  // Whoever hasn't got an account hears nothing more unless they get one.
  const outside = !!kitRef.token && !d.signedIn && at.step > 1;
  return (
    <ScreenScroll bottomInset={spacing.huge}>
      <PlanLine plan={plan} />
      <Title title={words.title} body={words.body} tag={words.tag} />
      {signedUp && paid && !v.owner ? (
        <Text variant="callout" style={{ marginTop: spacing.md }}>
          {`Du har betalt ${krInText(paid)}${seats.length > 1 ? ` for ${placesText(seats.length)}` : ''}.`}
        </Text>
      ) : null}

      {words.back ? (
        <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
          <Text variant="callout">{words.back}</Text>
          {at.back.ore && !s.mine?.phoneKnown ? <Button title="Legg inn mobilnummer" variant="secondary" size="md" onPress={() => phone.ensure(() => void queryClient.invalidateQueries({ queryKey: ['festival'] }), 'refund')} /> : null}
        </Card>
      ) : null}

      <InviteRows v={v} s={s} seats={seats} title="Dine" invite={invite} busy={d.busy} onPick={setPick} />

      {outside ? (
        <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
          <Text variant="headline">Få beskjed når noe skjer</Text>
          <Text variant="footnote" color="textSecondary">
            Med appen får du varsel når billettene er bestilt, og ser planen, vorspielet og chatten.
          </Text>
          <Button title="Få appen" onPress={() => router.push({ pathname: '/i/[token]/done', params: { token: kitRef.token!, attending: '1' } })} />
        </Card>
      ) : null}

      {words.button ? <Button title={words.button.label} variant={words.button.quiet ? 'secondary' : 'primary'} disabled={d.busy} onPress={onEdit} style={{ marginTop: spacing.xl }} /> : null}
      {signedUp && at.order && roomLeft(s) !== 0 ? <Button title={v.owner ? 'Ta med flere' : 'Jeg betaler for flere'} variant="secondary" size="md" icon="users" disabled={d.busy} onPress={() => setMore(true)} style={{ marginTop: spacing.lg }} /> : null}
      {s.mine?.seat?.payer && !bound(v) ? <Button title="Kan ikke likevel" variant="ghost" size="md" disabled={d.busy} onPress={d.decline} style={{ marginTop: spacing.sm }} /> : null}

      <PickSheet visible={!!pick} v={v} s={s} seatId={pick} d={d} onClose={() => setPick(null)} />
      <PayForSheet visible={more} v={v} s={s} d={d} onClose={() => setMore(false)} />
      {phone.element}
    </ScreenScroll>
  );
}
