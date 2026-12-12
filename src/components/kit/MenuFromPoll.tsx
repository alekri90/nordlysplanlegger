import { View } from 'react-native';

import { Button, Card, Icon, Text, useToast } from '@/components/ui';
import type { EventKit, PlannerEvent } from '@/data/types';
import { useKitActions, usePolls, useSetActivityDetails } from '@/data/hooks';
import { menuFor, type KitActivityType } from '@/lib/activities';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

import { kitError } from './kitShared';

/**
 * When a menu question is decided («Ribbe» won), the organizer gets one tap to put what belongs to
 * it on the bring list — or to leave it.
 */
export function MenuFromPoll({ type, event, kit }: { type: KitActivityType; event: PlannerEvent; kit: EventKit }) {
  const colors = useColors();
  const toast = useToast();
  const polls = usePolls({ eventId: event.id });
  const actions = useKitActions({ eventId: event.id });
  const save = useSetActivityDetails();
  const details = event.activityDetails ?? kit.details ?? {};
  const done = new Set(details.menuDone ?? []);
  const onList = new Set(kit.bring.map((b) => b.label.toLowerCase()));

  const ready = (polls.data ?? [])
    .filter((p) => p.closed && p.winnerOptionId && !done.has(p.id))
    .map((p) => {
      const winner = p.options.find((o) => o.id === p.winnerOptionId)?.label ?? '';
      return { poll: p, winner, items: menuFor(type, p.question, winner).filter((i) => !onList.has(i.label.toLowerCase())) };
    })
    .filter((x) => x.items.length);
  if (!ready.length) return null;

  const mark = (pollId: string) => save.mutateAsync({ eventId: event.id, type: type.id, details: { ...details, menuDone: [...done, pollId] } });

  return (
    <>
      {ready.map(({ poll, winner, items }) => (
        <Card key={poll.id} style={{ gap: spacing.md, backgroundColor: colors.successSoft, borderColor: colors.successSoft }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name="award" size={18} tint={colors.success} />
            <Text variant="headline" style={{ flex: 1 }}>
              {winner} vant!
            </Text>
          </View>
          <Text variant="callout">Legg det som hører til på lista, så kan gjestene ta på seg hver sin del: {items.map((i) => i.label.toLowerCase()).join(', ')}.</Text>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button
              title="Ikke nå"
              variant="ghost"
              size="sm"
              fullWidth={false}
              disabled={save.isPending || actions.addItems.isPending}
              onPress={async () => {
                try {
                  await mark(poll.id);
                } catch (e) {
                  toast({ message: kitError(e), tone: 'error' });
                }
              }}
            />
            <View style={{ flex: 1 }} />
            <Button
              title={`Legg til ${items.length} ting`}
              size="sm"
              variant="ink"
              fullWidth={false}
              loading={actions.addItems.isPending || save.isPending}
              onPress={async () => {
                try {
                  await actions.addItems.mutateAsync(items.map((i) => ({ label: i.label, category: i.category, amount: i.amount, unit: i.unit })));
                  await mark(poll.id);
                  haptics.success();
                  toast({ message: `${items.length} ting lagt til på lista`, tone: 'success', icon: 'check' });
                } catch (e) {
                  toast({ message: kitError(e), tone: 'error' });
                }
              }}
            />
          </View>
        </Card>
      ))}
    </>
  );
}
