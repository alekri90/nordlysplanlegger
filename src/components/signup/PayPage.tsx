import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { View } from 'react-native';

import { CopyRow } from '@/components/payments/CopyRow';
import { VippsButton } from '@/components/payments/VippsButton';
import { Avatar, Button, Card, Divider, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import type { FestivalView } from '@/data/types';
import { vippsNumber } from '@/lib/cinema';
import { bound, heldOrder, placesText, whoseSeats, type FestivalSignup, type SignupStep, type SignupWords } from '@/lib/festivalSignup';
import { openVipps } from '@/lib/openVipps';
import { formatPhone } from '@/lib/phone';
import { formatDeadline } from '@/lib/planning';
import { formatKr, krInText } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

import { InviteRows } from './InviteRows';
import { Hint, PlanLine, Title, type SignupPlan } from './Parts';
import { PayForSheet, WaitSheet } from './SignupSheets';
import type { SignupDo } from './useSignupDo';
import type { SeatInvite } from './useSeatInvite';

type Page = { v: FestivalView; s: FestivalSignup; at: SignupStep; words: SignupWords; plan: SignupPlan; d: SignupDo };

/** «Betal»: the sum, the number to Vipps to, and «Jeg har betalt». Also while they wait for a yes to pay later, and while it is checked. */
export function PayPage({ v, s, at, words, plan, d, invite, onEdit }: Page & { invite: SeatInvite; /** Change who I answer for. */ onEdit: () => void }) {
  const colors = useColors();
  const toast = useToast();
  const [sheet, setSheet] = useState<'for' | 'wait' | null>(null);
  const o = at.order!;
  const who = v.organizerName;
  const many = o.seats.length > 1;
  const checking = at.state === 'checking';
  // Nothing but paying is left: then the heading says that, and the rest is in the box.
  const plain = at.state === 'pay' && !o.missing && !o.waitNo && !s.bookedAt && !at.also.length;
  const later = new Date(s.deadline) > new Date();
  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    toast({ message: `${what} er kopiert`, icon: 'copy' });
  };
  const pay = (paid: boolean) => void d.run({ action: 'pay', orderId: o.id, paid, amountOre: o.amountOre }, paid ? `Takk! ${who} sjekker at pengene er kommet` : undefined);

  return (
    <ScreenScroll bottomInset={spacing.huge}>
      <PlanLine plan={plan} />
      <Title title={plain ? (many ? 'Betal, så er dere med' : 'Betal, så er du med') : words.title} body={plain ? null : words.body} />

      <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
          {words.tag ? <Tag label={words.tag.label} tone={words.tag.tone} icon={checking ? 'eye' : 'clock'} /> : null}
          {!checking && later && !s.bookedAt && at.state !== 'waiting' ? (
            <Text variant="footnote" color="textSecondary">
              {`Frist ${formatDeadline(s.deadline)}`}
            </Text>
          ) : null}
        </View>
        <View>
          <Text variant="footnote" color="textSecondary">
            {`${placesText(o.seats.length).replace(/^./, (c) => c.toUpperCase())}: ${whoseSeats(o.seats, v.me)}`}
          </Text>
          <Text variant="title1">{krInText(o.amountOre)}</Text>
        </View>

        {checking ? null : (
          <>
            <Button title="Jeg betaler for flere" variant="secondary" size="md" icon="users" disabled={d.busy} onPress={() => setSheet('for')} />
            {s.mine?.payTo ? (
              <View style={{ padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, gap: spacing.md }}>
                <CopyRow label={`Vipps til ${who}`} value={formatPhone(s.mine.payTo)} onCopy={() => void copy(vippsNumber(s.mine!.payTo!), 'Nummeret')} />
                <Divider />
                <CopyRow label="Beløp" value={formatKr(o.amountOre)} onCopy={() => void copy(String(Math.round(o.amountOre / 100)), 'Beløpet')} />
                <VippsButton onPress={() => openVipps((message) => toast({ message, icon: 'info' }))} style={{ alignSelf: 'stretch', justifyContent: 'center' }} />
              </View>
            ) : (
              <Text variant="callout">{`${who} har ikke lagt inn mobilnummeret sitt. Spør ${who} hvor pengene skal.`}</Text>
            )}
            <Button title="Jeg har betalt" icon="check" variant={words.button?.quiet ? 'secondary' : 'primary'} loading={d.busy} onPress={() => pay(true)} accessibilityHint={`${who} sjekker at pengene er kommet`} />
          </>
        )}
        {checking ? s.bookedAt ? null : <Button title="Jeg har ikke betalt likevel" variant="ghost" size="md" disabled={d.busy} onPress={() => pay(false)} /> : null}
        {at.state === 'asked' ? <Button title="Trekk tilbake spørsmålet" variant="ghost" size="md" disabled={d.busy} onPress={() => void d.run({ action: 'wait', orderId: o.id, until: null, note: null })} /> : null}
        {at.state === 'pay' && !heldOrder(o) && !s.bookedAt ? <Button title="Be om å betale senere" variant="ghost" size="md" icon="clock" disabled={d.busy} onPress={() => setSheet('wait')} /> : null}
      </Card>

      <View style={{ marginTop: spacing.lg, gap: spacing.md }}>
        <Hint icon="check">{`${who} sier fra når pengene er kommet. Da er ${many ? 'dere' : 'du'} påmeldt.`}</Hint>
        {s.bookedAt ? null : <Hint icon="rotate-ccw">{`Blir det ikke plass til ${many ? 'dere' : 'deg'} ved et bord, får ${many ? 'dere' : 'du'} pengene tilbake av ${who}.`}</Hint>}
      </View>

      <InviteRows v={v} s={s} seats={o.seats} title={many ? 'Få dem inn i appen' : null} invite={invite} busy={d.busy} onlyWithout />

      <View style={{ marginTop: spacing.lg }}>
        {heldOrder(o) ? null : <Button title="Endre hvem du svarer for" variant="ghost" size="md" disabled={d.busy} onPress={onEdit} />}
        {bound(v) ? null : <Button title="Kan ikke likevel" variant="ghost" size="md" disabled={d.busy} onPress={d.decline} />}
      </View>

      <PayForSheet visible={sheet === 'for'} v={v} s={s} d={d} onClose={() => setSheet(null)} />
      <WaitSheet visible={sheet === 'wait'} v={v} s={s} order={o} d={d} onClose={() => setSheet(null)} />
    </ScreenScroll>
  );
}

/** Somebody else pays: all it takes is a yes. */
export function YesPage({ v, s, plan, d }: Pick<Page, 'v' | 's' | 'plan' | 'd'>) {
  const seat = s.mine!.seat!;
  return (
    <ScreenScroll bottomInset={spacing.huge}>
      <PlanLine plan={plan} />
      <Title title="Blir du med?" />
      <Card style={{ marginTop: spacing.lg, gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Avatar name={seat.payer!} size={44} />
          <View style={{ flex: 1 }}>
            <Text variant="headline">{`${seat.payer} ${seat.confirmed ? 'har betalt' : 'betaler'} for deg`}</Text>
            <Text variant="footnote" color="textSecondary">
              Du skal ikke betale noe.
            </Text>
          </View>
        </View>
        {plan.included ? (
          <>
            <Divider />
            <Text variant="footnote" color="textSecondary">
              {plan.included}
            </Text>
          </>
        ) : null}
      </Card>
      <Button title="Jeg blir med" icon="check" loading={d.busy} onPress={() => void d.run({ action: 'yes' }, `Supert! ${v.organizerName} ser at du blir med`)} style={{ marginTop: spacing.lg }} />
      <Button title="Kan ikke" variant="ghost" disabled={d.busy} onPress={d.decline} accessibilityHint={`${v.organizerName} får beskjed`} style={{ marginTop: spacing.sm }} />
    </ScreenScroll>
  );
}
