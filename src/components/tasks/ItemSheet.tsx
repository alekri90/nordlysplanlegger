import { useRef, useState } from 'react';
import { View } from 'react-native';

import { confirmDestructive } from '@/components/people/PersonSheet';
import { Button, Icon, ListRow, Sheet, Text, Toggle } from '@/components/ui';
import type { EventKit, KitBringItem } from '@/data/types';
import { amountText } from '@/lib/activities';
import { askedNow, inSentence, isFull, whoText } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { spacing, useColors } from '@/theme';

import { Stepper } from './TaskBits';
import type { useTasks } from './useTasks';

type Props = {
  item: KitBringItem | null;
  kit: EventKit;
  tasks: ReturnType<typeof useTasks>;
  onClose: () => void;
  /** After this sheet has closed. */
  onGive: (item: KitBringItem) => void;
  onAsk: (item: KitBringItem) => void;
};

/** What the organizer can do with one thing on the list. */
export function ItemSheet({ item, kit, tasks, onClose, onGive, onAsk }: Props) {
  const next = useRef<(() => void) | null>(null);
  const then = (go: () => void) => {
    next.current = go;
    onClose();
  };
  const { actions, run } = tasks;
  const busy = tasks.busy || actions.setOpen.isPending || actions.setAmount.isPending;
  const several = !!item?.open && item.taken > 1;
  const who = item?.who.length ? whoText(kit, item) : null;
  const asked = item ? askedNow(item) : [];
  const said = item?.asked.filter((a) => a.declined) ?? [];
  const lines = item
    ? [
        item.note,
        who ? `${who} tar ${item.open ? 'med' : 'den'}.` : null,
        asked.length ? `${namesText(asked.map((a) => a.name))} er spurt og har ikke svart.` : null,
        said.length ? `${namesText(said.map((a) => a.name))} kunne ikke.` : null,
      ].filter(Boolean)
    : [];

  return (
    <Sheet
      visible={!!item}
      onClose={onClose}
      onClosed={() => {
        const go = next.current;
        next.current = null;
        go?.();
      }}
      title={item?.label ?? ''}
      subtitle={lines.join('\n') || undefined}
      scroll
    >
      {item ? (
        <View>
          {!item.open && !isFull(item) ? <ListRow icon="gift" title="Gi til noen" subtitle="De har den, med mindre de svarer «Kan ikke»" chevron onPress={() => then(() => onGive(item))} /> : null}
          {!isFull(item) && kit.people?.length ? <ListRow icon="help-circle" title="Spør noen" subtitle="De svarer ja eller nei først" chevron onPress={() => then(() => onAsk(item))} /> : null}
          {who && !item.open ? (
            <ListRow
              icon="rotate-ccw"
              title="Gjør ledig igjen"
              subtitle={item.ours ? undefined : `${who} får beskjed`}
              onPress={
                busy
                  ? undefined
                  : () => {
                      onClose();
                      void run(() => actions.bring.mutateAsync({ action: 'unclaim', itemId: item.id }), `${item.label} er ledig igjen`);
                    }
              }
            />
          ) : null}
          {!item.open ? <Amount key={`${item.id}-${item.amount}`} item={item} busy={busy} onSave={(n) => run(() => actions.setAmount.mutateAsync({ itemId: item.id, amount: n }), 'Lagret')} /> : null}
          <ListRow
            icon="users"
            title="Flere kan ta med"
            subtitle={several ? `${item.taken} tar med nå. De må angre før bare én kan ta den.` : 'For det alle kan ta litt av: snacks, raketter, drikke'}
            trailing={<Toggle value={item.open} onValueChange={(v) => (several && !v ? null : void run(() => actions.setOpen.mutateAsync({ itemId: item.id, open: v })))} accessibilityLabel="Flere kan ta med" />}
          />
          <ListRow
            icon="trash-2"
            title="Fjern fra lista"
            destructive
            onPress={
              busy
                ? undefined
                : () => {
                    const remove = () => {
                      onClose();
                      void tasks.remove(item);
                    };
                    if (item.taken) confirmDestructive(`Fjerne ${inSentence(item.label)}?`, `${who ?? 'Noen'} har tatt den. Den forsvinner fra lista for alle.`, 'Fjern', remove);
                    else remove();
                  }
            }
          />
        </View>
      ) : null}
    </Sheet>
  );
}

/** «Hvor mye trengs?»: more than one can be shared, never below what is taken. */
function Amount({ item, busy, onSave }: { item: KitBringItem; busy: boolean; onSave: (amount: number) => Promise<unknown> }) {
  const colors = useColors();
  const [n, setN] = useState(item.amount);
  const min = Math.max(1, item.taken);
  const step = (d: number) => {
    haptics.light();
    setN((x) => Math.min(50, Math.max(min, x + d)));
  };
  return (
    <View style={{ gap: spacing.sm, paddingVertical: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="package" size={18} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="callout">Hvor mye trengs?</Text>
          <Text variant="footnote" color="textSecondary">
            {item.taken > 1 && n <= min ? `${item.taken} er tatt, så lavere går ikke` : n > 1 ? `${amountText(n, item.unit)}. Hver kan ta en del.` : 'Én tar alt'}
          </Text>
        </View>
        <Stepper icon="minus" label="Trengs mindre" disabled={busy || n <= min} onPress={() => step(-1)} />
        <Text variant="headline" style={{ minWidth: 28, textAlign: 'center' }}>
          {n}
        </Text>
        <Stepper icon="plus" label="Trengs mer" disabled={busy || n >= 50} onPress={() => step(1)} />
      </View>
      {n !== item.amount ? <Button title="Lagre mengden" size="sm" variant="ink" loading={busy} onPress={() => void onSave(n)} /> : null}
    </View>
  );
}
