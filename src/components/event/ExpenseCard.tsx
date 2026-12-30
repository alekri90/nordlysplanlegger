import { useMemo, useState } from 'react';
import { ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';

import { usePayPhoneRequired } from '@/components/payments/PhonePrompt';
import { Avatar, Button, Card, Chip, Divider, Icon, IconButton, Input, PressableScale, Segmented, Text, useToast } from '@/components/ui';
import { useEventExpenses, useEventPayments, useExpenseAction, useSetActivityDetails } from '@/data/hooks';
import type { KitRef, PlannerEvent, RemindResult } from '@/data/types';
import { CURRENCIES, currencyInfo, formatMoney, parseAmount, rateDayText, toKr } from '@/lib/currency';
import { haptics } from '@/lib/haptics';
import type { SplitBy } from '@/lib/payments';
import { expenseQuestion } from '@/lib/planMoney';
import { expenseSharers, namesText, settleExpenses } from '@/lib/planning';
import { formatKr, parseKr } from '@/lib/price';
import { useRates } from '@/lib/useRates';
import { radius, spacing, useColors } from '@/theme';

import { AskForExpenses } from './AskForExpenses';
import { DiscountSheet } from './DiscountSheet';

/**
 * «Utlegg»: who paid for what, and who owes whom so that everyone who is coming pays the same.
 * Once the money is collected, «Betaling» takes over the settling (Vipps number, reminders).
 */
const SPLITS: { id: SplitBy; label: string }[] = [
  { id: 'person', label: 'Per person' },
  { id: 'adult', label: 'Per voksen' },
  { id: 'family', label: 'Per familie' },
];

/** On a holiday the nights decide: every head pays for each night they are there. */
const TRIP_SPLITS: { id: SplitBy; label: string }[] = [
  { id: 'night', label: 'Per natt' },
  { id: 'person', label: 'Per person' },
  { id: 'family', label: 'Per familie' },
];

const SPLIT_HELP: Record<SplitBy, string> = {
  person: 'Alle som kommer betaler like mye. Per voksen eller per familie gjør barna gratis.',
  adult: 'Hver voksen betaler like mye, også de uten egen invitasjon. Barna er gratis.',
  family: 'Hver familie betaler like mye, uansett hvor mange de er. Barna er gratis.',
  night: 'Alle betaler for hver natt de er der, også barna. Den som er der færre netter, betaler mindre.',
};

/** On a holiday the same choices read differently: everyone pays for their nights, children included. */
const TRIP_HELP: Partial<Record<SplitBy, string>> = {
  night: 'Alle betaler for hver natt de er der, også barna. Den som er der færre netter, betaler mindre.',
  person: 'Alle som kommer betaler like mye, også barna.',
};

const SPLIT_TOAST: Record<SplitBy, string> = {
  person: 'Delt likt på alle',
  adult: 'Delt per voksen – barna er gratis',
  family: 'Delt per familie – barna er gratis',
  night: 'Delt per natt – alle betaler for hver natt',
};

/** Kroner first («kr» is the default), then the currencies we offer. */
const CURRENCY_CHOICES = [{ code: 'NOK', label: 'kr', hint: 'norske kroner' }, ...CURRENCIES.map((c) => ({ code: c.code, label: c.code, hint: c.name }))];

/** «450 kr per voksen · 10 voksne deler · barna er gratis». */
function shareLine(splitBy: SplitBy, perOre: number, units: number): string {
  if (splitBy === 'night') return `${formatKr(perOre)} per natt · ${units} netter til sammen`;
  if (splitBy === 'adult') return `${formatKr(perOre)} per voksen · ${units} ${units === 1 ? 'voksen' : 'voksne'} deler · barna er gratis`;
  if (splitBy === 'family') return `${formatKr(perOre)} per familie · ${units} ${units === 1 ? 'familie' : 'familier'} deler · barna er gratis`;
  return `${formatKr(perOre)} per person · ${units} deler`;
}

/** Mine, when it isn't simply one share: «Du betaler for 2 voksne», «Du betaler for 21 netter», or the family's share is on someone else. */
function myShareLine(splitBy: SplitBy, weight: number, shares: boolean): string | null {
  if (!shares) return null;
  if (splitBy === 'night') return `Du betaler for ${weight} ${weight === 1 ? 'natt' : 'netter'}.`;
  if (splitBy === 'adult' && weight > 1) return `Du betaler for ${weight} voksne – deg og dem som er med deg uten egen invitasjon.`;
  return null;
}

/**
 * Utlegg: who has laid out for what, and under it how it is settled with as few payments as possible. On a holiday the organizer chooses how it is shared (`split`): per night, per person or per family. Otherwise
 * per person, per adult or per family – children are free. Everyone sees which. On a holiday, and when a list already has
 * something paid in another currency, the amount can be given in that currency with the kroner from Norges Bank's rate.
 */
export function ExpenseCard({ kitRef, split, startOpen = false, listed = false, pictures, onUnreached, hasPrice = false, style }: { kitRef: KitRef; /** The plan has a price of its own, beside what is laid out. */ hasPrice?: boolean; /** The organizer can ask everyone to add theirs. Gets who the app can't tell. */ onUnreached?: (result: RemindResult) => void; /** Member id to picture, where the page knows them. Initials otherwise. */ pictures?: Record<string, string | null | undefined>; /** Who pays whom stands under «Betaling» already. */ listed?: boolean; /** Ready to write in, also before there is anything on it. */ startOpen?: boolean; split?: { event: PlannerEvent; typeId: string } | null; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const toast = useToast();
  const setDetails = useSetActivityDetails();
  const q = useEventExpenses(kitRef);
  const act = useExpenseAction(kitRef);
  const payments = useEventPayments(kitRef);
  const phone = usePayPhoneRequired(kitRef);
  const collected = !!payments.data?.collectedAt;
  const [label, setLabel] = useState('');
  // The amount is typed in the chosen currency: kroner unless another one is picked.
  const [currency, setCurrency] = useState('NOK');
  const [amount, setAmount] = useState('');
  // The kroner typed by hand, when the rate is not what the bank took. Null: the kroner from the rate.
  const [kroner, setKroner] = useState<string | null>(null);
  // One line until somebody has paid for something.
  const [open, setOpen] = useState(startOpen);
  const [discounts, setDiscounts] = useState(false);
  const isForeign = currency !== 'NOK';
  // Only fetched once a foreign currency is picked.
  const rates = useRates(isForeign);
  const data = q.data;
  const summary = useMemo(() => (data ? settleExpenses(data) : null), [data]);
  if (!data || !summary || (!data.me && !data.organizer)) return null;

  // A holiday is also known by its nights: guests get no `split`, but the list says «per natt».
  const holiday = split?.typeId === 'trip' || data.splitBy === 'night';
  const help = holiday ? { ...SPLIT_HELP, ...TRIP_HELP } : SPLIT_HELP;
  const showCurrency = holiday || data.expenses.some((x) => !!x.currency);
  const foreignAmount = isForeign ? parseAmount(amount) : null;
  const suggestedOre = foreignAmount ? toKr(foreignAmount, currency, rates.data) : null;
  const krText = kroner ?? (suggestedOre != null ? String(suggestedOre / 100) : '');
  const foreignIn = isForeign && foreignAmount ? { code: currency, amount: foreignAmount } : null;
  // What is saved is always kroner: the typed amount, or the kroner for a foreign one.
  const ore = isForeign ? parseKr(krText) : parseKr(amount);
  const canAdd = !!label.trim() && !!ore && (!isForeign || !!foreignIn);
  const currencyName = currencyInfo(currency)?.name ?? currency;
  const rateLine =
    rates.data && rates.data.perUnit[currency] != null
      ? `Kurs fra Norges Bank ${rateDayText(rates.data.date)}. Rett beløpet hvis banken trakk noe annet.`
      : rates.isPending
        ? 'Henter kursen …'
        : 'Fant ikke kursen. Skriv beløpet i kroner selv.';

  const name = (id: string) => (id === data.me ? 'Du' : data.members.find((m) => m.id === id)?.name ?? 'Noen');
  const run = async (input: Parameters<typeof act.mutateAsync>[0], done?: string) => {
    try {
      haptics.light();
      await act.mutateAsync(input);
      if (done) toast({ message: done, tone: 'success', icon: 'check' });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.', tone: 'error' });
    }
  };
  const add = () => {
    if (!label.trim() || !ore || (isForeign && !foreignIn)) return;
    // Those who owe you need somewhere to Vipps.
    phone.ensure(async () => {
      await run({ action: 'add', label: label.trim(), amountOre: ore, currency: foreignIn }, question ? 'Takk! Har du flere, legg dem inn også.' : undefined);
      setLabel('');
      setAmount('');
      setKroner(null);
    }, 'expense');
  };
  const changeCurrency = (code: string) => {
    setCurrency(code);
    setKroner(null);
  };
  const changeAmount = (text: string) => {
    setAmount(text.slice(0, 10));
    // A new amount gets the kroner from the rate again.
    setKroner(null);
  };
  // «Be alle legge inn utlegg»: it waits for my answer.
  const question = expenseQuestion(data);
  const mineOwed = summary.transfers.filter((t) => t.from === data.me && !t.settled);
  const mine = data.members.find((m) => m.id === data.me);
  // Per family we settle as one: whose family is mine, and which of us does it.
  const ours = data.splitBy === 'family' && mine ? data.members.filter((m) => m.id !== mine.id && !!m.household && m.household === mine.household && (m.shares || data.expenses.some((x) => x.paidBy === m.id))) : [];
  const has = (ids: string[]) => !!data.me && ids.includes(data.me);
  // What concerns me first.
  const transfers = [...summary.transfers].sort((a, b) => Number(has([...b.fromAll, ...b.toAll])) - Number(has([...a.fromAll, ...a.toAll])));
  const ourLead = transfers.find((t) => has([...t.fromAll, ...t.toAll]));
  const who = (id: string) => (id === data.me ? 'du' : name(id));
  const ourWay = !ourLead || listed || collected ? '' : has(ourLead.fromAll) ? `, og ${who(ourLead.from)} betaler` : `, og pengene går til ${ourLead.to === data.me ? 'deg' : name(ourLead.to)}`;
  const myLine = mine ? myShareLine(data.splitBy, Math.round((mine.weight * 100) / (mine.percent ?? 100)), mine.shares) : null;
  const sharers = expenseSharers(data);
  const canDiscount = data.organizer && !!kitRef.eventId && sharers.length > 1;
  const chooseSplit = async (splitBy: SplitBy) => {
    if (!split || splitBy === data.splitBy) return;
    try {
      haptics.light();
      await setDetails.mutateAsync({ eventId: split.event.id, type: split.typeId, details: { ...(split.event.activityDetails ?? {}), splitBy } });
      toast({ message: SPLIT_TOAST[splitBy], tone: 'success', icon: 'check' });
    } catch {
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };

  if (!data.expenses.length && data.me && !open && !question) {
    return (
      <Card style={[{ paddingVertical: spacing.sm }, style]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 }}>
          <Icon name="credit-card" size={16} color="primary" />
          <View style={{ flex: 1, gap: 1 }}>
            <Text variant="headline">Utlegg</Text>
            <Text variant="footnote" color="textSecondary">
              Har noen lagt ut for noe?
            </Text>
          </View>
          <PressableScale onPress={() => setOpen(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Legg til utlegg" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text variant="footnote" color="primary">
              Legg til
            </Text>
          </PressableScale>
        </View>
      </Card>
    );
  }

  // Where it is asked for, it stands with the question.
  const form = data.me ? (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Input containerStyle={{ flex: 1 }} placeholder="Hva? F.eks. «Pizza»" value={label} onChangeText={(t) => setLabel(t.slice(0, 80))} accessibilityLabel="Hva du la ut for" />
        <Input
          containerStyle={{ width: 110 }}
          placeholder={isForeign ? (currencyInfo(currency)?.symbol ?? currency) : 'kr'}
          keyboardType="decimal-pad"
          value={amount}
          onChangeText={changeAmount}
          accessibilityLabel={isForeign ? `Beløp i ${currencyName}` : 'Beløp i kroner'}
          returnKeyType="done"
          onSubmitEditing={add}
        />
      </View>
      {showCurrency ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          {CURRENCY_CHOICES.map((c) => (
            <Chip key={c.code} label={c.label} accessibilityHint={c.hint} selected={currency === c.code} onPress={() => changeCurrency(c.code)} />
          ))}
        </ScrollView>
      ) : null}
      {isForeign ? (
        <View style={{ gap: spacing.xs }}>
          <Input label="I kroner" placeholder="kr" keyboardType="decimal-pad" value={krText} onChangeText={(t) => setKroner(t.slice(0, 10))} accessibilityLabel="I kroner" returnKeyType="done" onSubmitEditing={add} />
          <Text variant="caption" color="textSecondary">
            {rateLine}
          </Text>
        </View>
      ) : null}
      <Button title="Legg til utlegg" size="sm" variant="secondary" icon="plus" disabled={!canAdd} loading={act.isPending} onPress={add} />
    </View>
  ) : null;

  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="credit-card" size={16} color="primary" />
        <Text variant="headline" style={{ flex: 1 }}>
          Utlegg
        </Text>
        {summary.totalOre ? (
          <Text variant="footnote" color="textSecondary">
            {formatKr(summary.totalOre)} totalt
          </Text>
        ) : null}
        {/* A full-size button that doesn't make the line any taller. */}
        {canDiscount ? <IconButton icon="settings" accessibilityLabel="Rabatt på utlegg" onPress={() => setDiscounts(true)} style={{ margin: -spacing.md }} /> : null}
      </View>

      {question ? (
        <View style={{ gap: spacing.md, borderWidth: 1, borderColor: colors.primary, borderRadius: radius.lg, padding: spacing.md }}>
          <View style={{ gap: 2 }}>
            <Text variant="headline" accessibilityRole="header">
              {question.title}
            </Text>
            <Text variant="footnote" color="textSecondary">
              {question.help}
            </Text>
          </View>
          {form}
          <Button title={question.none} size="sm" variant="ink" fullWidth disabled={act.isPending || !!label.trim() || !!amount.trim()} onPress={() => run({ action: 'none' }, question.thanks)} />
        </View>
      ) : null}

      {split ? (
        <View style={{ gap: spacing.xs }}>
          <Segmented items={holiday ? TRIP_SPLITS : SPLITS} value={data.splitBy} onChange={chooseSplit} />
          <Text variant="caption" color="textSecondary">
            {help[data.splitBy]}
          </Text>
        </View>
      ) : data.splitBy === 'night' ? (
        <Text variant="caption" color="textSecondary">
          {TRIP_HELP.night}
        </Text>
      ) : null}

      {!data.expenses.length ? question ? null : (
        <Text variant="footnote" color="textSecondary">
          Har noen lagt ut for mat, leie eller billetter? Legg det inn, så regner appen ut hvem som skylder hvem.
        </Text>
      ) : (
        <View>
          <Text variant="footnote" color="textSecondary">
            Lagt ut
          </Text>
          {data.expenses.map((x, i) => (
            <View key={x.id}>
              {i ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}>
                <Avatar name={data.members.find((m) => m.id === x.paidBy)?.name ?? 'Noen'} uri={pictures?.[x.paidBy]} size={36} />
                <View style={{ flex: 1 }}>
                  <Text variant="headline">{x.mine ? 'Du la ut' : `${name(x.paidBy)} la ut`}</Text>
                  <Text variant="footnote" color="textSecondary">
                    {x.label}
                  </Text>
                </View>
                <Text variant="headline" style={{ flexShrink: 1, textAlign: 'right' }}>
                  {x.currency ? `${formatMoney(x.currency.amount, x.currency.code)} · ${formatKr(x.amountOre)}` : formatKr(x.amountOre)}
                </Text>
                {x.mine || data.organizer ? (
                  <PressableScale onPress={() => run({ action: 'remove', expenseId: x.id })} disabled={act.isPending} accessibilityRole="button" accessibilityLabel={`Fjern ${x.label}`} style={{ padding: 4 }}>
                    <Icon name="x" size={16} color="textTertiary" />
                  </PressableScale>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      )}

      {summary.totalOre && summary.sharers ? (
        <View style={{ gap: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: spacing.md }}>
          <Text variant="footnote" color="textSecondary">
            {shareLine(data.splitBy, summary.perPersonOre, summary.sharers)}
          </Text>
          {sharers
            .filter((s) => s.discount)
            .map((s) => (
              <Text key={s.id} variant="footnote" color="textSecondary">
                {`${has(s.ids) ? (s.ids.length > 1 ? 'Dere' : 'Du') : namesText(s.names)} har ${s.discount} % rabatt, så andelen er ${formatKr(s.shareOre)}.`}
              </Text>
            ))}
          {ours.length ? (
            <Text variant="footnote" color="textSecondary">
              {`Du og ${namesText(ours.map((m) => m.name))} gjør opp samlet${ourWay}.`}
            </Text>
          ) : null}
          {myLine ? (
            <Text variant="footnote" color="textSecondary">
              {myLine}
            </Text>
          ) : null}
          {collected ? (
            <Text variant="callout" color="textSecondary">
              Pengene er krevd inn. Hvem som skylder hvem, står under Betaling.
            </Text>
          ) : listed ? (
            <Text variant="footnote" color="textSecondary">
              {payments.data?.plan?.length ? 'Hvem som betaler hvem, står under Betaling.' : 'Med prisen regnet inn går alt opp – ingen skylder noe.'}
            </Text>
          ) : transfers.length ? (
            transfers.map((t) => {
              const involved = has([...t.fromAll, ...t.toAll]);
              const canMark = t.from === data.me || t.to === data.me || data.organizer;
              return (
                <View key={`${t.from}-${t.to}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <Icon name={t.settled ? 'check-circle' : 'arrow-right-circle'} size={18} color={t.settled ? 'success' : involved ? 'primary' : 'textTertiary'} />
                  <Text variant="callout" style={{ flex: 1, textDecorationLine: t.settled ? 'line-through' : 'none' }} color={t.settled ? 'textSecondary' : 'text'}>
                    {has(t.fromAll) ? `${t.fromAll.length > 1 ? 'Dere' : 'Du'} skylder ${t.toName}` : has(t.toAll) ? `${t.fromName} skylder ${t.toAll.length > 1 ? 'dere' : 'deg'}` : `${t.fromName} → ${t.toName}`}
                  </Text>
                  <Text variant="headline" color={t.settled ? 'textSecondary' : 'text'}>
                    {formatKr(t.amountOre)}
                  </Text>
                  {canMark ? (
                    <PressableScale
                      onPress={() => run({ action: t.settled ? 'unsettle' : 'settle', from: t.from, to: t.to, amountOre: t.amountOre }, t.settled ? undefined : 'Markert som betalt')}
                      disabled={act.isPending}
                      accessibilityRole="button"
                      accessibilityLabel={`${t.settled ? 'Angre betalt' : 'Marker som betalt'}: ${t.fromName} til ${t.toName}, ${formatKr(t.amountOre)}`}
                      hitSlop={6}
                    >
                      <Text variant="footnote" color={t.settled ? 'textSecondary' : 'primary'}>
                        {t.settled ? 'Angre' : 'Betalt'}
                      </Text>
                    </PressableScale>
                  ) : null}
                </View>
              );
            })
          ) : (
            <Text variant="callout" color="success">
              Alt går opp – ingen skylder noe
            </Text>
          )}
          {!collected && !listed && transfers.length > 1 ? (
            <Text variant="caption" color="textSecondary">
              Beløpene er slått sammen, så det blir få betalinger.
            </Text>
          ) : null}
          {mineOwed.length && !collected && !listed ? (
            <Text variant="caption" color="textSecondary">
              Arrangøren krever inn, eller appen gjør det dagen etter. Da får du Vipps-nummeret.
            </Text>
          ) : null}
        </View>
      ) : null}

      {question ? null : form}
      {data.organizer && onUnreached && kitRef.eventId ? <AskForExpenses eventId={kitRef.eventId} data={data} onUnreached={onUnreached} /> : null}
      {phone.element}
      {canDiscount ? <DiscountSheet visible={discounts} data={data} pictures={pictures} collected={collected} hasPrice={hasPrice} onClose={() => setDiscounts(false)} /> : null}
    </Card>
  );
}
