import { useState } from 'react';
import { View } from 'react-native';

import { kitError } from '@/components/kit/kitShared';
import { Button, Chip, Input, ListRow, Sheet, Text, Toggle, useToast } from '@/components/ui';
import { useTaskActions } from '@/data/hooks';
import type { EventKit, KitBringItem } from '@/data/types';
import { amountText } from '@/lib/activities';
import { concerned, householdName, isTask } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { spacing } from '@/theme';

import { Stepper } from './TaskBits';

type Props = { item: KitBringItem | null; kit: EventKit; eventId: string; onClose: () => void };

/** «Endre»: everything about one thing in one form, and one «Lagre». */
export function EditSheet({ item, kit, eventId, onClose }: Props) {
  return (
    <Sheet visible={!!item} onClose={onClose} title="Endre" scroll>
      {item ? <Form key={item.id} item={item} kit={kit} eventId={eventId} onDone={onClose} /> : null}
    </Sheet>
  );
}

function Form({ item, kit, eventId, onDone }: { item: KitBringItem; kit: EventKit; eventId: string; onDone: () => void }) {
  const toast = useToast();
  const { edit } = useTaskActions(eventId);
  const [label, setLabel] = useState(item.label);
  const [note, setNote] = useState(item.note ?? '');
  const [task, setTask] = useState(isTask(item));
  const [amount, setAmount] = useState(item.amount);
  const [open, setOpen] = useState(item.open);

  // Never below what is taken: they have to take less themselves first.
  const min = item.open ? 1 : Math.max(1, item.taken);
  const stuck = item.open && item.taken > 1;
  const step = (d: number) => {
    haptics.light();
    setAmount((x) => Math.min(50, Math.max(min, x + d)));
  };
  const news = label.trim() !== item.label || note.trim() !== (item.note ?? '');
  const told = concerned(kit, item, true);
  const names = namesText(told.map((h) => householdName(h)));

  const save = async () => {
    try {
      await edit.mutateAsync({ itemId: item.id, edit: { label: label.trim(), note: note.trim() || null, category: task ? 'task' : isTask(item) ? 'other' : null, amount, open } });
      haptics.success();
      toast({ message: 'Lagret', tone: 'success', icon: 'check' });
      onDone();
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  return (
    <View style={{ gap: spacing.md }}>
      <Input label="Hva" value={label} onChangeText={(t) => setLabel(t.slice(0, 80))} returnKeyType="done" />
      <Input
        label="Detaljer (valgfritt)"
        placeholder="F.eks. 3 pk kjøttdeig og krydder"
        value={note}
        onChangeText={(t) => setNote(t.slice(0, 200))}
        multiline
        style={{ minHeight: 64, maxHeight: 140, paddingVertical: spacing.md, textAlignVertical: 'top' }}
      />
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Chip label="Ta med" selected={!task} onPress={() => setTask(false)} />
        <Chip label="Ordne" selected={task} onPress={() => setTask(true)} />
      </View>
      <View>
        {!open ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 }}>
            <View style={{ flex: 1 }}>
              <Text variant="callout">Hvor mye trengs?</Text>
              <Text variant="footnote" color="textSecondary">
                {item.taken > 1 && amount <= min ? `${item.taken} er tatt, så lavere går ikke` : amount > 1 ? `${amountText(amount, item.unit)}. Hver kan ta en del.` : 'Én tar alt'}
              </Text>
            </View>
            <Stepper icon="minus" label="Trengs mindre" disabled={amount <= min} onPress={() => step(-1)} />
            <Text variant="headline" style={{ minWidth: 28, textAlign: 'center' }}>
              {amount}
            </Text>
            <Stepper icon="plus" label="Trengs mer" disabled={amount >= 50} onPress={() => step(1)} />
          </View>
        ) : null}
        <ListRow
          title="Flere kan ta med"
          subtitle={stuck ? `${item.taken} tar med nå. De må angre før bare én kan ta den.` : 'For det alle kan ta litt av: snacks, raketter, drikke'}
          trailing={<Toggle value={open} onValueChange={(v) => (stuck && !v ? undefined : setOpen(v))} accessibilityLabel="Flere kan ta med" />}
        />
      </View>
      {news && told.length ? (
        <Text variant="footnote" color="textSecondary">
          {names} får varsel om endringen.
        </Text>
      ) : null}
      <Button title="Lagre" disabled={!label.trim()} loading={edit.isPending} onPress={() => void save()} />
    </View>
  );
}
