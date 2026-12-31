import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { View } from 'react-native';

import { CopyRow } from '@/components/payments/CopyRow';
import { VippsButton } from '@/components/payments/VippsButton';
import { openVipps } from '@/lib/openVipps';
import { vippsNumber } from '@/lib/cinema';
import { BottomBar, Button, Card, PageTitle, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import { bound, heldOrder, placesText, whoseSeats, type SignupStep, type SignupWords } from '@/lib/festivalSignup';
import { formatKr, krInText } from '@/lib/price';
import { formatPhone } from '@/lib/phone';
import { spacing, useColors } from '@/theme';

import { PayForSheet, WaitSheet } from './SignupSheets';
import type { useSignupDo } from './useSignupDo';
import { guestKey, type useSeatInvite } from './useSeatInvite';

type Do = ReturnType<typeof useSignupDo>;
type Invite = ReturnType<typeof useSeatInvite>;

/** The step's title, tag and what it says, the same on every page of the sign-up. */
export function WordsHead({ words, festival }: { words: SignupWords; /** The festival, small, above the step. */ festival?: string }) {
  return (
    <>
      {festival ? (
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.sm }}>
          {festival}
        </Text>
      ) : null}
      {words.tag ? (
        <View style={{ alignSelf: 'flex-start', marginTop: spacing.sm }}>
          <Tag label={words.tag.label} tone={words.tag.tone} />
        </View>
      ) : null}
      <PageTitle title={words.title} subtitle={words.body} />
    </>
  );
}

/**
 * «Betal»: the amount, the Vipps number and «Jeg har betalt». Pending, asked for a later day, waiting for the organizer's yes, and
 * «sjekkes». Quiet: pay for others, ask to pay later, change who I answer for (while nothing is held), and «Kan ikke likevel».
 */
export function PayPage({ v, s, at, words, title, d, invite, onEdit }: { v: FestivalView; s: NonNullable<FestivalView['signup']>; at: SignupStep; words: SignupWords; title: string; d: Do; invite: Invite; /** Change who I answer for. */ onEdit: () => void }) {
  const colors = useColors();
  const toast = useToast();
  const [sheet, setSheet] = useState<'for' | 'wait' | null>(null);
  const o = at.order!;
  const who = v.organizerName;
  const mine = s.mine!;
  const held = heldOrder(o);
  const checking = at.state === 'checking';
  const asked = at.state === 'asked';
  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    toast({ message: `${what} er kopiert`, icon: 'copy' });
  };
  const pay = () => d.run({ action: 'pay', orderId: o.id, paid: true, amountOre: o.amountOre }, `Takk! ${who} sjekker at pengene er kommet.`);
  const withdraw = () => void d.run({ action: 'wait', orderId: o.id, until: null, note: null });
  const shown = o.seats.filter((x) => x.name && !x.app && x.memberId !== v.me);
  const seatsText = `${placesText(o.seats.length)}: ${whoseSeats(o.seats, v.me)}`;

  return (
    <>
      <ScreenScroll bottomInset={190}>
        <WordsHead words={words} festival={title} />

        {/* The seats this payment is for, and how much. */}
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.md }}>
          {`${seatsText.charAt(0).toUpperCase()}${seatsText.slice(1)}`}
        </Text>
        <Text variant="title2" style={{ marginTop: spacing.xs }}>
          {krInText(o.amountOre)}
        </Text>

        {asked ? (
          <View style={{ marginTop: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' }}>
            <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
              {`Plassen er ikke holdt av før ${who} har sagt ja.`}
            </Text>
            <Button title="Trekk tilbake spørsmålet" variant="ghost" size="sm" fullWidth={false} disabled={d.busy} onPress={withdraw} />
          </View>
        ) : null}

        {checking ? null : (
          <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
            {mine.payTo ? (
              <>
                <CopyRow label={`Vipps til ${who}`} value={formatPhone(mine.payTo)} onCopy={() => void copy(vippsNumber(mine.payTo!), 'Nummeret')} />
                <View style={{ height: 1, backgroundColor: colors.border }} />
                <CopyRow label="Beløp" value={formatKr(o.amountOre)} onCopy={() => void copy(String(Math.round(o.amountOre / 100)), 'Beløpet')} />
                <VippsButton onPress={() => openVipps((message) => toast({ message, icon: 'info' }))} style={{ marginTop: spacing.xs }} />
              </>
            ) : (
              <Text variant="footnote" color="textSecondary">
                {`${who} må legge inn et nummer før dere kan betale. Si fra til ${who}, så får dere beskjed når det er klart.`}
              </Text>
            )}
          </Card>
        )}

        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.lg }}>
          {checking || v.signup?.bookedAt ? `${who} sier fra når pengene er kommet. Da er dere påmeldt.` : `${who} sier fra når pengene er kommet. Da er dere påmeldt. Blir det ikke plass ved et bord, får dere pengene tilbake av ${who}.`}
        </Text>

        {/* Inviting is one tap: the one who gets the seat sees the plan and is told by themselves. */}
        {shown.map((x) => (
          <View key={x.id} style={{ marginTop: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' }}>
            <Text variant="callout" style={{ flex: 1, minWidth: 140 }}>
              {x.name!}
            </Text>
            <Button title={`Inviter ${x.name}`} variant="secondary" size="sm" fullWidth={false} loading={invite.busy === guestKey({ memberId: x.memberId, host: x.host, name: x.name! })} disabled={d.busy} onPress={() => void invite.send({ memberId: x.memberId, host: x.host, name: x.name! }, v.myName)} accessibilityHint={`Da ser ${x.name} planen og får beskjed selv`} />
          </View>
        ))}
        {shown.length ? (
          <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.xs }}>
            Da ser de planen og får beskjed selv.
          </Text>
        ) : null}

        <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
          <Button title="Jeg betaler for flere" variant="ghost" size="md" disabled={d.busy} onPress={() => setSheet('for')} />
          {held ? null : <Button title="Be om å betale senere" variant="ghost" size="md" disabled={d.busy} onPress={() => setSheet('wait')} />}
          {held ? null : <Button title="Endre hvem du svarer for" variant="ghost" size="md" disabled={d.busy} onPress={onEdit} />}
          {bound(v) ? null : <Button title="Kan ikke likevel" variant="ghost" size="md" disabled={d.busy} onPress={d.decline} />}
        </View>
      </ScreenScroll>

      <BottomBar>
        {checking ? (
          <Button title="Jeg har ikke betalt likevel" variant="secondary" disabled={d.busy || !!v.signup?.bookedAt} loading={d.busy} onPress={() => void d.run({ action: 'pay', orderId: o.id, paid: false, amountOre: o.amountOre })} />
        ) : (
          <Button title="Jeg har betalt" loading={d.busy} onPress={() => void pay()} accessibilityHint={`${who} sjekker at pengene er kommet`} />
        )}
      </BottomBar>

      <PayForSheet visible={sheet === 'for'} v={v} s={s} d={d} onClose={() => setSheet(null)} onDone={() => setSheet(null)} />
      <WaitSheet visible={sheet === 'wait'} v={v} s={s} order={o} d={d} onClose={() => setSheet(null)} onDone={() => setSheet(null)} />
    </>
  );
}

/** «Hvem er med?»: a yes to a seat somebody else pays for. */
export function YesPage({ words, title, d }: { words: SignupWords; title: string; d: Do }) {
  return (
    <>
      <ScreenScroll bottomInset={150}>
        <WordsHead words={words} festival={title} />
      </ScreenScroll>
      <BottomBar>
        <Button title="Jeg blir med" loading={d.busy} onPress={() => void d.run({ action: 'yes' }, 'Supert! Da er du med.')} />
        <Button title="Kan ikke" variant="ghost" size="md" disabled={d.busy} onPress={d.decline} />
      </BottomBar>
    </>
  );
}
