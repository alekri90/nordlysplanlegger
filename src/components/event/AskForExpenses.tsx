import { View } from 'react-native';

import { Button, Divider, Icon, Text, useToast } from '@/components/ui';
import { useAskForExpenses } from '@/data/hooks';
import type { EventExpenses, RemindResult } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { expenseAnswers } from '@/lib/planMoney';
import { spacing } from '@/theme';

/**
 * The organizer's side of «Utlegg»: ask everyone at once, see who hasn't answered, and ask them again. Everyone gets a
 * notification, and a question that stands until they have added something or said «Ingen utlegg».
 */
export function AskForExpenses({ eventId, data, onUnreached }: { eventId: string; data: EventExpenses; /** Some of them get no notifications: the page shows who. */ onUnreached: (result: RemindResult) => void }) {
  const toast = useToast();
  const ask = useAskForExpenses(eventId);
  const answers = expenseAnswers(data);
  // Nobody else to ask yet.
  if (!answers && !data.members.some((m) => m.id !== data.me)) return null;

  const send = async () => {
    try {
      haptics.light();
      const r = await ask.mutateAsync();
      if (r.unreached.length) onUnreached(r);
      else if (r.sent) toast({ message: r.sent === 1 ? 'Varsel sendt' : `Varsel sendt til ${r.sent}`, tone: 'success', icon: 'bell' });
      else toast('De har fått varsel nylig. Prøv igjen senere.');
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke spørre. Prøv igjen.', tone: 'error' });
    }
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <Divider />
      {answers ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs }}>
          {answers.missing ? null : <Icon name="check-circle" size={18} color="success" />}
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="callout">{answers.title}</Text>
            {answers.missing ? (
              <Text variant="footnote" color="textSecondary">
                Mangler: {answers.missing}
              </Text>
            ) : null}
          </View>
          <View>
            <Button title={data.ask?.again ? 'Spør på nytt' : 'Purr nå'} size="sm" variant="secondary" icon="bell" fullWidth={false} loading={ask.isPending} onPress={send} />
          </View>
        </View>
      ) : (
        <>
          <Button title="Be alle legge inn utlegg" size="sm" variant="secondary" icon="bell" fullWidth loading={ask.isPending} onPress={send} style={{ marginTop: spacing.xs }} />
          <Text variant="caption" color="textSecondary" align="center">
            Alle som kommer, får varsel. De legger inn det de har betalt, eller svarer «Ingen utlegg».
          </Text>
        </>
      )}
    </View>
  );
}
