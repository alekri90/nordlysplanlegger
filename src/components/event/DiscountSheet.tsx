import { useState } from 'react';
import { View } from 'react-native';

import { Avatar, Button, Chip, Divider, Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import { useSetExpenseShare } from '@/data/hooks';
import type { EventExpenses } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { expenseSharers, namesText } from '@/lib/planning';
import { formatKr } from '@/lib/price';
import { spacing } from '@/theme';

const DISCOUNTS = [0, 25, 50, 75];
const HOW: Record<EventExpenses['splitBy'], string> = { person: 'per person', adult: 'per voksen', family: 'per familie', night: 'per natt' };

/** Behind the gear on «Utlegg»: somebody, or per family all of them, pays less than the others. */
export function DiscountSheet({ visible, data, pictures, collected, hasPrice, onClose }: { visible: boolean; data: EventExpenses; pictures?: Record<string, string | null | undefined>; /** «Krev inn» has been sent. */ collected: boolean; /** The plan has a price of its own, which this doesn't change. */ hasPrice: boolean; onClose: () => void }) {
  const toast = useToast();
  const save = useSetExpenseShare();
  // One at a time, so the list of families stays short.
  const [open, setOpen] = useState<string | null>(null);
  const total = data.expenses.some((x) => x.amountOre > 0);

  const pick = async (id: string, discount: number) => {
    try {
      haptics.light();
      await save.mutateAsync({ memberId: id, percent: 100 - discount });
      if (collected) toast('Lagret. Trykk «Krev inn på nytt» under Betaling, så får alle riktig beløp.');
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre. Prøv igjen.', tone: 'error' });
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Rabatt på utlegg" subtitle="Skal noen betale mindre enn de andre? Resten deles likt på dem uten rabatt." scroll>
      <View style={{ gap: spacing.md }}>
        <View>
          {expenseSharers(data).map((s, i) => {
            const name = s.ids.length === 1 && s.id === data.me ? 'Du' : namesText(s.names);
            const discount = save.isPending && save.variables.memberId === s.id ? 100 - save.variables.percent : s.discount;
            const shown = open === s.id;
            return (
              <View key={s.id}>
                {i ? <Divider /> : null}
                <PressableScale
                  onPress={() => setOpen(shown ? null : s.id)}
                  scaleTo={0.985}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: shown }}
                  accessibilityLabel={`${name}, ${discount ? `${discount} % rabatt` : 'full andel'}${total ? `, ${formatKr(s.shareOre)}` : ''}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60, paddingVertical: spacing.sm }}
                >
                  <Avatar name={s.names[0]} uri={pictures?.[s.id]} size={36} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text variant="headline">{name}</Text>
                    <Text variant="footnote" color={discount ? 'primary' : 'textSecondary'}>
                      {discount ? `${discount} % rabatt` : 'Full andel'}
                    </Text>
                  </View>
                  {total ? <Text variant="headline">{formatKr(s.shareOre)}</Text> : null}
                  <Icon name={shown ? 'chevron-up' : 'chevron-down'} size={18} color="textTertiary" />
                </PressableScale>
                {shown ? (
                  <View style={{ flexDirection: 'row', gap: spacing.xs, paddingBottom: spacing.md }}>
                    {DISCOUNTS.map((d) => (
                      <Chip
                        key={d}
                        label={d ? `${d} %` : 'Ingen'}
                        accessibilityHint={d ? `${name} får ${d} % rabatt` : `${name} betaler full andel`}
                        selected={discount === d}
                        onPress={() => (d === discount || save.isPending ? undefined : void pick(s.id, d))}
                        style={{ flex: 1, justifyContent: 'center', paddingHorizontal: spacing.xs }}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
        <Text variant="caption" color="textSecondary">
          {`Gjelder når dere deler ${HOW[data.splitBy]}. Alle ser hvem som har rabatt.${hasPrice ? ' Prisen på planen endres ikke.' : ''}`}
        </Text>
        <Button title="Ferdig" variant="ink" onPress={onClose} />
      </View>
    </Sheet>
  );
}
