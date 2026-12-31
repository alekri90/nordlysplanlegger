import * as Clipboard from 'expo-clipboard';
import { View } from 'react-native';

import { CopyRow } from '@/components/payments/CopyRow';
import { VippsButton } from '@/components/payments/VippsButton';
import { PersonRow } from '@/components/signup/PersonRow';
import { Button, Card, Divider, Text, useToast } from '@/components/ui';
import { vippsNumber } from '@/lib/cinema';
import { dateWord, placesText, type ManagedOrder, type OrderAnswer, type waitsForOwner } from '@/lib/festivalSignup';
import { openVipps } from '@/lib/openVipps';
import { formatPhone } from '@/lib/phone';
import { formatKr, krInText } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

import type { Organize } from './useOrganize';

/** What waits for the organizer, one card each with a yes and a no. */
export function WaitCards({ waits, o }: { waits: ReturnType<typeof waitsForOwner>; o: Organize }) {
  const answer = (order: ManagedOrder, a: OrderAnswer, done: string) => void o.run({ action: 'answer', orderId: order.id, answer: a }, done, `${order.id}·${a}`);
  const two = (order: ManagedOrder, no: { title: string; answer: OrderAnswer; done: string }, yes: { title: string; answer: OrderAnswer; done: string }) => (
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      <Button title={no.title} variant="secondary" size="md" style={{ flex: 1 }} loading={o.doing === `${order.id}·${no.answer}`} disabled={!!o.doing} onPress={() => answer(order, no.answer, no.done)} accessibilityLabel={`${no.title}, ${order.payerName}`} />
      <Button title={yes.title} variant="ink" size="md" style={{ flex: 2 }} loading={o.doing === `${order.id}·${yes.answer}`} disabled={!!o.doing} onPress={() => answer(order, yes.answer, yes.done)} accessibilityLabel={`${yes.title}, ${order.payerName}`} />
    </View>
  );
  return (
    <View style={{ gap: spacing.md }}>
      {waits.check.map((x) => (
        <Card key={x.id} style={{ gap: spacing.md }}>
          <Text variant="headline">{`${x.payerName} sier at ${krInText(x.amountOre)} er sendt`}</Text>
          <Who order={x} />
          <Text variant="footnote" color="textSecondary">
            Er pengene kommet? Se i Vipps.
          </Text>
          {two(x, { title: 'Nei', answer: 'missing', done: `${x.payerName} får beskjed om å sjekke` }, { title: 'Ja, kommet', answer: 'confirm', done: `${x.payerName} er påmeldt` })}
        </Card>
      ))}
      {waits.asked.map((x) => (
        <Card key={x.id} style={{ gap: spacing.md }}>
          <Text variant="headline">{`${x.payerName} vil betale ${dateWord(x.waitUntil!)}`}</Text>
          {x.waitNote ? <Text variant="callout">{`«${x.waitNote}»`}</Text> : null}
          <Who order={x} />
          <Text variant="footnote" color="textSecondary">
            {`Sier du ja, holder du av ${x.seats.length === 1 ? 'plassen' : 'plassene'} og legger ut ${krInText(x.amountOre)} til da.`}
          </Text>
          {two(x, { title: 'Nei', answer: 'wait_no', done: `${x.payerName} får beskjed` }, { title: 'Ja, det går fint', answer: 'wait_yes', done: `${x.payerName} får beskjed` })}
        </Card>
      ))}
      {waits.refunds.map((x) => (
        <Refund key={`back·${x.id}`} order={x} o={o} />
      ))}
    </View>
  );
}

/** Who it is for, when it is for more than the one who pays. */
function Who({ order }: { order: ManagedOrder }) {
  const rest = order.seats.filter((x) => x.memberId !== order.payer);
  const own = rest.length < order.seats.length;
  return (
    <View>
      <PersonRow name={order.payerName} note={own ? placesText(order.seats.length).replace(/^./, (c) => c.toUpperCase()) : `Betaler for ${rest.length === 1 ? 'en annen' : `${rest.length} andre`}`} />
      {rest.map((x) => (
        <PersonRow key={x.id} indent name={x.name ?? 'Ingen valgt ennå'} />
      ))}
    </View>
  );
}

const WHY = { no_room: 'Det ble ikke plass ved bordet.', out: 'En plass er tatt vekk.', cancelled: 'Planen er avlyst.' } as const;

function Refund({ order, o }: { order: ManagedOrder; o: Organize }) {
  const colors = useColors();
  const toast = useToast();
  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    toast({ message: `${what} er kopiert`, icon: 'copy' });
  };
  return (
    <Card style={{ gap: spacing.md }}>
      <View>
        <Text variant="headline">{`${order.payerName} skal ha ${krInText(order.refundOre)} tilbake`}</Text>
        {order.refundWhy ? (
          <Text variant="footnote" color="textSecondary">
            {WHY[order.refundWhy]}
          </Text>
        ) : null}
      </View>
      {order.phone ? (
        <View style={{ padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, gap: spacing.md }}>
          <CopyRow label={`Vipps til ${order.payerName}`} value={formatPhone(order.phone)} onCopy={() => void copy(vippsNumber(order.phone!), 'Nummeret')} />
          <Divider />
          <CopyRow label="Beløp" value={formatKr(order.refundOre)} onCopy={() => void copy(String(Math.round(order.refundOre / 100)), 'Beløpet')} />
          <VippsButton onPress={() => openVipps((message) => toast({ message, icon: 'info' }))} style={{ alignSelf: 'stretch', justifyContent: 'center' }} />
        </View>
      ) : (
        <Text variant="footnote" color="textSecondary">
          {`${order.payerName} har ikke lagt inn mobilnummer. Se i Vipps hvem pengene kom fra.`}
        </Text>
      )}
      <Button title="Pengene er sendt tilbake" variant="ink" size="md" icon="check" loading={o.doing === `back·${order.id}`} disabled={!!o.doing} onPress={() => void o.run({ action: 'refunded', orderId: order.id }, `${order.payerName} får beskjed`, `back·${order.id}`)} />
    </Card>
  );
}
