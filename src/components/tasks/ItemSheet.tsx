import { useRef } from 'react';
import { View } from 'react-native';

import { confirmDestructive } from '@/components/people/PersonSheet';
import { ListRow, Sheet } from '@/components/ui';
import type { EventKit, KitBringItem } from '@/data/types';
import { askedNow, askedText, concerned, isFull, reachText, thingText, whoText } from '@/lib/eventTasks';
import { namesText } from '@/lib/planning';

import type { useTasks } from './useTasks';

type Props = {
  item: KitBringItem | null;
  kit: EventKit;
  tasks: ReturnType<typeof useTasks>;
  onClose: () => void;
  /** After this sheet has closed. */
  onGive: (item: KitBringItem) => void;
  onAsk: (item: KitBringItem) => void;
  onEdit: (item: KitBringItem) => void;
  onNotify: (item: KitBringItem) => void;
  /** They have said yes some other way: theirs, without asking. */
  onConfirm: (item: KitBringItem, memberId: string, name: string) => void;
};

/** What the organizer can do with one thing on the list. */
export function ItemSheet({ item, kit, tasks, onClose, onGive, onAsk, onEdit, onNotify, onConfirm }: Props) {
  const next = useRef<(() => void) | null>(null);
  const then = (go: () => void) => {
    next.current = go;
    onClose();
  };
  const { actions, run, busy } = tasks;
  const who = item?.who.length ? whoText(kit, item) : null;
  const asked = item && !isFull(item) ? askedNow(item) : [];
  const said = item?.asked.filter((a) => a.declined) ?? [];
  const told = item ? concerned(kit, item) : [];
  const reach = told.length === 1 ? reachText(kit, told[0]) : null;
  const lines = item
    ? [
        item.note,
        who ? `${who} tar ${item.open ? 'med' : 'den'}.` : null,
        asked.length ? `${askedText(item)} er spurt og har ikke svart.` : null,
        said.length ? `${namesText(said.map((a) => a.name))} kunne ikke.` : null,
      ].filter(Boolean)
    : [];

  /** Nobody is asked about it, and nobody has it. */
  const free = (b: KitBringItem) =>
    run(async () => {
      for (const a of askedNow(b)) await actions.cancelAsk.mutateAsync({ itemId: b.id, memberId: a.memberId });
      if (b.who.length && !b.open) await actions.bring.mutateAsync({ action: 'unclaim', itemId: b.id });
    }, `${b.label} er ledig igjen`);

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
          {told.length || asked.length ? <ListRow icon="bell" title="Send varsel" subtitle={reach ?? (asked.length ? 'Spør dem en gang til' : 'Minner dem på det')} onPress={() => then(() => onNotify(item))} /> : null}
          {asked.map((a) => (
            <ListRow key={a.memberId} icon="check" title={`${a.name} har sagt ja`} subtitle="Hvis du har fått svaret på en annen måte" onPress={() => then(() => onConfirm(item, a.memberId, a.name))} />
          ))}
          {!isFull(item) ? <ListRow icon="gift" title={asked.length ? 'Gi til noen andre' : 'Gi til noen'} subtitle={asked.length ? undefined : 'De får varsel og svarer ja eller nei'} chevron onPress={() => then(() => onGive(item))} /> : null}
          {!isFull(item) && !asked.length && (kit.people?.length ?? 0) > 1 ? <ListRow icon="users" title="Spør flere" subtitle={item.open ? 'De som svarer ja, tar med' : 'Den som svarer ja først, får den'} chevron onPress={() => then(() => onAsk(item))} /> : null}
          {asked.length || (who && !item.open) ? (
            <ListRow
              icon="rotate-ccw"
              title="Gjør ledig igjen"
              subtitle={who && !item.open && !item.ours ? `${who} får beskjed` : undefined}
              onPress={
                busy
                  ? undefined
                  : () => {
                      onClose();
                      void free(item);
                    }
              }
            />
          ) : null}
          {item.open && item.ours ? (
            <ListRow
              icon="rotate-ccw"
              title={tasks.us ? 'Vi tar ikke med likevel' : 'Jeg tar ikke med likevel'}
              onPress={
                busy
                  ? undefined
                  : () => {
                      onClose();
                      void run(() => actions.bring.mutateAsync({ action: 'unclaim', itemId: item.id }), `${tasks.you} tar ikke med ${thingText(item)} lenger`);
                    }
              }
            />
          ) : null}
          <ListRow icon="edit-2" title="Endre" subtitle="Navn, detaljer og hvor mye som trengs" chevron onPress={() => then(() => onEdit(item))} />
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
                    if (item.taken) confirmDestructive(`Fjerne ${thingText(item)}?`, `${who ?? 'Noen'} har tatt den. Den forsvinner fra lista for alle.`, 'Fjern', remove);
                    else remove();
                  }
            }
          />
        </View>
      ) : null}
    </Sheet>
  );
}
