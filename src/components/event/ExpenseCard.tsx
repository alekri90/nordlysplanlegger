import { useMemo, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { usePayPhoneRequired } from '@/components/payments/PhonePrompt';
import { Button, Card, Divider, Icon, Input, PressableScale, Segmented, Text, useToast } from '@/components/ui';
import { useEventExpenses, useEventPayments, useExpenseAction, useSetActivityDetails } from '@/data/hooks';
import type { KitRef, PlannerEvent } from '@/data/types';
import { haptics } from '@/lib/haptics';
import type { SplitBy } from '@/lib/payments';
import { settleExpenses } from '@/lib/planning';
import { formatKr, parseKr } from '@/lib/price';
import { radius, spacing, useColors } from '@/theme';

/**
 * «Utlegg»: who paid for what, and who owes whom so that everyone who is coming pays the same.
 * Once the money is collected, «Betaling» takes over the settling (Vipps number, reminders).
 */
const SPLITS: { id: SplitBy; label: string }[] = [
  { id: 'person', label: 'Per person' },
  { id: 'adult', label: 'Per voksen' },
  { id: 'family', label: 'Per familie' },
];

/** «450 kr per voksen · 10 voksne deler · barna er gratis». */
function shareLine(splitBy: SplitBy, perOre: number, units: number): string {
  if (splitBy === 'adult') return `${formatKr(perOre)} per voksen · ${units} ${units === 1 ? 'voksen' : 'voksne'} deler · barna er gratis`;
  if (splitBy === 'family') return `${formatKr(perOre)} per familie · ${units} ${units === 1 ? 'familie' : 'familier'} deler · barna er gratis`;
  return `${formatKr(perOre)} per person · ${units} deler`;
}

/** Mine, when it isn't simply one share: «Du betaler for 2 voksne», or the family's share is on someone else. */
function myShareLine(splitBy: SplitBy, weight: number, shares: boolean): string | null {
  if (!shares) return null;
  if (splitBy === 'adult' && weight > 1) return `Du betaler for ${weight} voksne – deg og dem som er med deg uten egen invitasjon.`;
  if (splitBy === 'family' && weight === 0) return 'Familien deres deler én andel, og den står på en av de andre i familien.';
  return null;
}

/**
 * Utlegg. On a holiday the organizer chooses how it is shared (`split`): per person, per adult or
 * per family – children are free. Everyone sees which.
 */
export function ExpenseCard({ kitRef, split, style }: { kitRef: KitRef; split?: { event: PlannerEvent; typeId: string } | null; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const toast = useToast();
  const setDetails = useSetActivityDetails();
  const q = useEventExpenses(kitRef);
  const act = useExpenseAction(kitRef);
  const payments = useEventPayments(kitRef);
  const phone = usePayPhoneRequired(kitRef);
  const collected = !!payments.data?.collectedAt;
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const data = q.data;
  const summary = useMemo(() => (data ? settleExpenses(data) : null), [data]);
  if (!data || !summary || (!data.me && !data.organizer)) return null;

  const name = (id: string) => (id === data.me ? 'Du' : data.members.find((m) => m.id === id)?.name ?? 'Noen');
  const ore = parseKr(amount);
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
    if (!label.trim() || !ore) return;
    // Those who owe you need somewhere to Vipps.
    phone.ensure(async () => {
      await run({ action: 'add', label: label.trim(), amountOre: ore });
      setLabel('');
      setAmount('');
    }, 'expense');
  };
  const mineOwed = summary.transfers.filter((t) => t.from === data.me && !t.settled);
  const mine = data.members.find((m) => m.id === data.me);
  const myLine = mine ? myShareLine(data.splitBy, mine.weight, mine.shares) : null;
  const chooseSplit = async (splitBy: SplitBy) => {
    if (!split || splitBy === data.splitBy) return;
    try {
      haptics.light();
      await setDetails.mutateAsync({ eventId: split.event.id, type: split.typeId, details: { ...(split.event.activityDetails ?? {}), splitBy } });
      toast({ message: splitBy === 'person' ? 'Delt likt på alle' : splitBy === 'adult' ? 'Delt per voksen – barna er gratis' : 'Delt per familie – barna er gratis', tone: 'success', icon: 'check' });
    } catch {
      toast({ message: 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };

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
      </View>

      {split ? (
        <View style={{ gap: spacing.xs }}>
          <Segmented items={SPLITS} value={data.splitBy} onChange={chooseSplit} />
          <Text variant="caption" color="textSecondary">
            {data.splitBy === 'person'
              ? 'Alle som kommer betaler like mye. Per voksen eller per familie gjør barna gratis.'
              : data.splitBy === 'adult'
                ? 'Hver voksen betaler like mye, også de uten egen invitasjon. Barna er gratis.'
                : 'Hver familie betaler like mye, uansett hvor mange de er. Barna er gratis.'}
          </Text>
        </View>
      ) : null}

      {!data.expenses.length ? (
        <Text variant="footnote" color="textSecondary">
          Har noen lagt ut for mat, leie eller billetter? Legg det inn, så regner appen ut hvem som skylder hvem.
        </Text>
      ) : (
        <View>
          {data.expenses.map((x, i) => (
            <View key={x.id}>
              {i ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Text variant="callout">{x.label}</Text>
                  <Text variant="footnote" color={x.mine ? 'primary' : 'textSecondary'}>
                    {x.mine ? 'Du la ut' : `${name(x.paidBy)} la ut`}
                  </Text>
                </View>
                <Text variant="headline">{formatKr(x.amountOre)}</Text>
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
          {myLine ? (
            <Text variant="footnote" color="textSecondary">
              {myLine}
            </Text>
          ) : null}
          {collected ? (
            <Text variant="callout" color="textSecondary">
              Pengene er krevd inn. Hvem som skylder hvem, står under Betaling.
            </Text>
          ) : summary.transfers.length ? (
            summary.transfers.map((t) => {
              const involved = t.from === data.me || t.to === data.me;
              const canMark = involved || data.organizer;
              return (
                <View key={`${t.from}-${t.to}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <Icon name={t.settled ? 'check-circle' : 'arrow-right-circle'} size={18} color={t.settled ? 'success' : involved ? 'primary' : 'textTertiary'} />
                  <Text variant="callout" style={{ flex: 1, textDecorationLine: t.settled ? 'line-through' : 'none' }} color={t.settled ? 'textSecondary' : 'text'}>
                    {t.from === data.me ? `Du skylder ${t.toName}` : t.to === data.me ? `${t.fromName} skylder deg` : `${t.fromName} → ${t.toName}`}
                  </Text>
                  <Text variant="headline" color={t.settled ? 'textSecondary' : 'text'}>
                    {formatKr(t.amountOre)}
                  </Text>
                  {canMark ? (
                    <PressableScale
                      onPress={() => run({ action: t.settled ? 'unsettle' : 'settle', from: t.from, to: t.to, amountOre: t.amountOre }, t.settled ? undefined : 'Markert som betalt')}
                      disabled={act.isPending}
                      accessibilityRole="button"
                      accessibilityLabel={t.settled ? 'Angre betalt' : 'Marker som betalt'}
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
          {mineOwed.length && !collected ? (
            <Text variant="caption" color="textSecondary">
              Arrangøren krever inn, eller appen gjør det dagen etter. Da får du Vipps-nummeret.
            </Text>
          ) : null}
        </View>
      ) : null}

      {data.me ? (
        <View style={{ gap: spacing.sm }}>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Input containerStyle={{ flex: 1 }} placeholder="Hva? F.eks. «Pizza»" value={label} onChangeText={(t) => setLabel(t.slice(0, 80))} accessibilityLabel="Hva du la ut for" />
            <Input containerStyle={{ width: 110 }} placeholder="kr" keyboardType="decimal-pad" value={amount} onChangeText={(t) => setAmount(t.slice(0, 10))} accessibilityLabel="Beløp i kroner" returnKeyType="done" onSubmitEditing={add} />
          </View>
          <Button title="Legg til utlegg" size="sm" variant="secondary" icon="plus" disabled={!label.trim() || !ore} loading={act.isPending} onPress={add} />
        </View>
      ) : null}
      {phone.element}
    </Card>
  );
}
