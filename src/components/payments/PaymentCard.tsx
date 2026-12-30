import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Divider, Icon, PressableScale, Text, useToast } from '@/components/ui';
import { useEventPayments, usePaymentActions, usePayPhone } from '@/data/hooks';
import type { EventPayment, EventPayments, KitRef, PaymentAction, PayPhone } from '@/data/types';
import { collectedLine, notToldLine, toAsk } from '@/lib/askForMoney';
import { vippsNumber } from '@/lib/cinema';
import { haptics } from '@/lib/haptics';
import { openVipps } from '@/lib/openVipps';
import { breakdownText } from '@/lib/payments';
import type { expenseAnswers } from '@/lib/planMoney';
import { formatPhone } from '@/lib/phone';
import { formatKr } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

import { AskForMoneySheet, type Debtor } from './AskForMoney';
import { CopyRow } from './CopyRow';
import { usePayPhoneRequired } from './PhonePrompt';
import { VippsButton } from './VippsButton';

const canOpenVipps = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent));

type Run = (input: PaymentAction, done?: string) => Promise<void>;

/**
 * «Betaling»: what you owe (with the Vipps number, «Åpne Vipps» and «Jeg har betalt»), what
 * others owe you (confirm when it has come), and for the organizer «Krev inn». Price, «Utlegg»
 * and tickets are one sum per person. The app reminds those who have not paid.
 */
export function PaymentCard({ kitRef, eventId, listed = false, answers, style }: { kitRef: KitRef; eventId?: string; /** Who hasn't said what they have laid out (organizer). */ answers?: ReturnType<typeof expenseAnswers>; /** Who pays whom stands under «Utlegg» already. */ listed?: boolean; style?: StyleProp<ViewStyle> }) {
  const toast = useToast();
  const q = useEventPayments(kitRef);
  const { act, collect } = usePaymentActions(kitRef);
  const phone = usePayPhoneRequired(kitRef);
  const data = q.data;
  // Those who owe me and hear nothing from the app: I ask them myself.
  const reach = usePayPhone(kitRef, !!eventId && !!data?.me).data;
  const contacts = reach?.contacts ?? [];
  const [asking, setAsking] = useState<Debtor | null>(null);
  if (!data || (!data.me && !data.organizer)) return null;

  const mine = data.payments.filter((p) => p.from === data.me);
  const toMe = data.payments.filter((p) => p.to === data.me);
  const others = data.organizer ? data.payments.filter((p) => p.from !== data.me && p.to !== data.me) : [];
  const plan = data.plan ?? [];
  const canCollect = data.organizer && !!eventId && (!data.collectedAt ? plan.length > 0 : data.stale);
  if (!mine.length && !toMe.length && !others.length && !canCollect) return null;

  const missed = toAsk(plan, contacts, data.me);
  const notTold = data.collectedAt ? null : notToldLine(missed);

  const run: Run = async (input, done) => {
    try {
      haptics.light();
      await act.mutateAsync(input);
      if (done) toast({ message: done, tone: 'success', icon: 'check' });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.', tone: 'error' });
    }
  };
  const doCollect = () => {
    // The organizer gets the money for the price: they need a number first.
    const receiving = plan.some((p) => data.me && p.to === data.me);
    const go = async () => {
      try {
        const n = await collect.mutateAsync(eventId!);
        haptics.success();
        // How many heard of it, only when we know it for all of them.
        const sure = !!reach && plan.every((p) => p.to === data.me);
        toast({ message: collectedLine(n, missed, sure), tone: 'success', icon: 'check' });
      } catch (e) {
        toast({ message: e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.', tone: 'error' });
      }
    };
    if (receiving) phone.ensure(go, 'collect');
    else go();
  };

  const open = data.payments.filter((p) => !p.confirmedAt).length;

  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="credit-card" size={16} color="primary" />
        <Text variant="headline" style={{ flex: 1 }}>
          Betaling
        </Text>
        {data.collectedAt && data.payments.length ? (
          <Text variant="footnote" color={open ? 'textSecondary' : 'success'}>
            {open ? `${data.payments.length - open} av ${data.payments.length} gjort opp` : 'Alt er gjort opp'}
          </Text>
        ) : null}
      </View>

      {mine.map((p) => (
        <MyDebt key={p.id} p={p} run={run} busy={act.isPending} />
      ))}

      {toMe.length ? <Owed title={mine.length ? 'Skylder deg' : null} rows={toMe} data={data} run={run} busy={act.isPending} contacts={contacts} numbers={!!reach?.getsNumbers} onAsk={setAsking} /> : null}
      {others.length ? <Owed title="De andre" rows={others} data={data} run={run} busy={act.isPending} /> : null}

      {data.organizer && !data.collectedAt && plan.length ? (
        <View style={{ gap: spacing.xs }}>
          <Text variant="footnote" color="textSecondary">
            {listed ? `${plan.length === 1 ? '1 betaling' : `${plan.length} betalinger`} kreves inn, ${formatKr(plan.reduce((s, p) => s + p.amountOre, 0))} til sammen. Hvem som betaler hvem, står under Utlegg.` : 'Dette kreves inn:'}
          </Text>
          {(listed ? [] : plan).map((p) => (
            <View key={`${p.from}-${p.to}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Icon name="arrow-right-circle" size={16} color="textTertiary" />
              <Text variant="callout" style={{ flex: 1 }}>
                {p.fromName} → {p.to === data.me ? 'deg' : p.toName}
              </Text>
              <Text variant="callout">{formatKr(p.amountOre)}</Text>
            </View>
          ))}
          {notTold ? (
            <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.xs }}>
              {notTold}
            </Text>
          ) : null}
        </View>
      ) : null}

      {canCollect ? (
        <View style={{ gap: spacing.xs }}>
          {data.collectedAt ? (
            <Text variant="footnote" color="textSecondary">
              Noe er endret siden du krevde inn. Krev inn på nytt, så stemmer beløpene. Det som er betalt, blir stående.
            </Text>
          ) : null}
          {answers?.left ? (
            <Text variant="footnote" color="textSecondary" style={{ marginBottom: spacing.xs }}>
              {answers.left} har ikke svart om utlegg ennå.
            </Text>
          ) : null}
          <Button title={data.collectedAt ? 'Krev inn på nytt' : 'Krev inn'} icon="send" variant={data.collectedAt ? 'secondary' : 'primary'} loading={collect.isPending} onPress={doCollect} />
          {!data.collectedAt ? (
            <Text variant="caption" color="textSecondary" align="center">
              Ellers gjør appen det {answers?.until ? `når planen er over og alle har svart om utlegg, senest ${answers.until}` : 'dagen etter'}. De som får varsler og ikke har betalt, blir minnet på etter 2 og 5 dager, så hver uke.
            </Text>
          ) : null}
        </View>
      ) : null}
      {phone.element}
      {eventId ? <AskForMoneySheet eventId={eventId} debtor={asking} payTo={data.myPhone} onClose={() => setAsking(null)} /> : null}
    </Card>
  );
}

function MyDebt({ p, run, busy }: { p: EventPayment; run: Run; busy: boolean }) {
  const toast = useToast();
  const colors = useColors();
  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    haptics.light();
    toast({ message: `${what} er kopiert`, icon: 'copy' });
  };
  const detail = breakdownText(p.breakdown, formatKr);

  if (p.confirmedAt) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="check-circle" size={22} color="success" />
        <Text variant="callout" style={{ flex: 1 }}>
          Betalt. {p.toName} har bekreftet at {formatKr(p.amountOre)} har kommet.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      <View>
        <Text variant="footnote" color="textSecondary">
          {p.paidAt ? `Du har betalt – venter på at ${p.toName} bekrefter` : `Du skylder ${p.toName}`}
        </Text>
        <Text variant="title2">{formatKr(p.amountOre)}</Text>
        {detail ? (
          <Text variant="footnote" color="textSecondary">
            {detail}
          </Text>
        ) : null}
      </View>

      {!p.paidAt ? (
        p.toPhone ? (
          <View style={{ gap: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: spacing.md }}>
            <CopyRow label={`Vipps til ${p.toName}`} value={formatPhone(p.toPhone)} onCopy={() => copy(vippsNumber(p.toPhone!), 'Nummeret')} />
            <Divider />
            <CopyRow label="Beløp" value={formatKr(p.amountOre)} onCopy={() => copy(String(Math.round(p.amountOre / 100)), 'Beløpet')} />
            {canOpenVipps ? <VippsButton onPress={() => openVipps((message) => toast({ message, icon: 'info' }))} style={{ marginTop: spacing.xs }} /> : null}
          </View>
        ) : (
          <Text variant="footnote" color="textSecondary">
            {p.toName} har ikke lagt inn mobilnummer. Spør om Vipps-nummeret, eller betal kontant.
          </Text>
        )
      ) : null}

      {p.paidAt ? (
        <Button title="Angre – jeg har ikke betalt" variant="ghost" size="sm" loading={busy} onPress={() => run({ action: 'unpaid', paymentId: p.id })} />
      ) : (
        <>
          <Button title="Jeg har betalt" icon="check" loading={busy} onPress={() => run({ action: 'paid', paymentId: p.id }, `${p.toName} får beskjed`)} />
          <Text variant="caption" color="textSecondary" align="center">
            Appen flytter ikke penger. Betal i Vipps eller kontant, og trykk «Jeg har betalt» etterpå. Til da minner appen deg på det.
          </Text>
        </>
      )}
    </View>
  );
}

/** Payments to me (or, for the organizer, between the others): who has paid, and «Bekreft». */
function Owed({ title, rows, data, run, busy, contacts = [], numbers = false, onAsk }: { title: string | null; rows: EventPayment[]; data: EventPayments; run: Run; busy: boolean; contacts?: PayPhone['contacts']; /** I am the one who gets numbers. */ numbers?: boolean; onAsk?: (d: Debtor) => void }) {
  return (
    <View>
      {title ? (
        <Text variant="footnote" color="textSecondary" style={{ marginBottom: spacing.xs }}>
          {title}
        </Text>
      ) : null}
      {rows.map((p, i) => {
        const toMe = p.to === data.me;
        const state = p.confirmedAt ? 'Bekreftet' : p.paidAt ? 'Sier betalt' : 'Ikke betalt';
        const contact = toMe && !p.paidAt && !p.confirmedAt ? contacts.find((c) => c.memberId === p.from && !c.told) : undefined;
        return (
          <View key={p.id}>
            {i ? <Divider /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm }}>
              <Icon name={p.confirmedAt ? 'check-circle' : p.paidAt ? 'clock' : 'circle'} size={18} color={p.confirmedAt ? 'success' : p.paidAt ? 'primary' : 'textTertiary'} />
              <View style={{ flex: 1 }}>
                <Text variant="callout">{toMe ? `${p.fromName} skylder deg` : `${p.fromName} → ${p.toName}`}</Text>
                <Text variant="footnote" color={p.paidAt && !p.confirmedAt ? 'primary' : 'textSecondary'}>
                  {formatKr(p.amountOre)} · {state}
                </Text>
              </View>
              {p.confirmedAt ? (
                <PressableScale onPress={() => run({ action: 'unconfirm', paymentId: p.id })} disabled={busy} accessibilityRole="button" accessibilityLabel={`Angre bekreftet for ${p.fromName}`} hitSlop={6}>
                  <Text variant="footnote" color="textSecondary">
                    Angre
                  </Text>
                </PressableScale>
              ) : (
                <Button
                  title={p.paidAt ? 'Bekreft' : 'Har fått det'}
                  size="sm"
                  variant={p.paidAt ? 'primary' : 'secondary'}
                  disabled={busy}
                  onPress={() => run({ action: 'confirm', paymentId: p.id }, 'Bekreftet')}
                  accessibilityLabel={`Bekreft at ${p.fromName} har betalt ${formatKr(p.amountOre)}`}
                />
              )}
            </View>
            {contact && onAsk ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: 26, paddingBottom: spacing.md }}>
                <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
                  {contact.phone || !numbers ? 'Får ikke varsler' : 'Får ikke varsler, og nummeret mangler'}
                </Text>
                <Button
                  title="Be om penger"
                  size="sm"
                  variant="ink"
                  fullWidth={false}
                  onPress={() => onAsk({ memberId: p.from, name: p.fromName, phone: contact.phone, amountOre: p.amountOre, canGive: numbers })}
                  accessibilityLabel={`Be ${p.fromName} om ${formatKr(p.amountOre)}`}
                />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
