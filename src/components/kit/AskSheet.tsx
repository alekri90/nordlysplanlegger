import { useState } from 'react';
import { View } from 'react-native';

import { Button, Divider, Icon, Input, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import type { EventKit, KitBringItem, KitRef } from '@/data/types';
import { useKitActions } from '@/data/hooks';
import { thingText } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

import { kitError } from './kitShared';

type Props = {
  item: KitBringItem | null;
  kit: EventKit;
  kitRef: KitRef;
  onClose: () => void;
};

/**
 * «Hvem vil du spørre om rødkål?»: the organizer picks one (or more), adds a line, and they get a
 * notification. Yes takes it; no makes it free again.
 */
export function AskSheet({ item, kit, kitRef, onClose }: Props) {
  return (
    <Sheet visible={!!item} onClose={onClose} title={item ? `Hvem vil du spørre om ${thingText(item)}?` : ''} subtitle={`De får varsel og svarer ja eller nei.${item?.open ? '' : ' Den som svarer ja først, får den.'}`} scroll>
      {item ? <AskForm key={item.id} item={item} kit={kit} kitRef={kitRef} onDone={onClose} /> : null}
    </Sheet>
  );
}

function AskForm({ item, kit, kitRef, onDone }: { item: KitBringItem; kit: EventKit; kitRef: KitRef; onDone: () => void }) {
  const colors = useColors();
  const toast = useToast();
  const actions = useKitActions(kitRef);
  // One answers for everyone they come with.
  const homeOf = (id: string) => kit.party?.people.find((p) => p.memberId === id)?.household ?? id;
  const homes = (no: boolean) => new Set(item.asked.filter((a) => a.declined === no).map((a) => a.household ?? homeOf(a.memberId)));
  const [waiting, refused] = [homes(false), homes(true)];
  const people = (kit.people ?? []).filter((p) => !waiting.has(homeOf(p.memberId)));
  const declined = new Set(people.filter((p) => refused.has(homeOf(p.memberId))).map((p) => p.memberId));
  const idle = people.filter((p) => p.things === 0 && !declined.has(p.memberId));
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');

  const toggle = (id: string) => {
    haptics.light();
    setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  };
  const allIdle = idle.length > 1 && idle.every((p) => picked.includes(p.memberId)) && picked.length === idle.length;

  const send = async () => {
    try {
      await actions.ask.mutateAsync({ itemId: item.id, memberIds: picked, note });
      haptics.success();
      const names = people.filter((p) => picked.includes(p.memberId)).map((p) => p.name);
      toast({ message: names.length === 1 ? `${names[0]} er spurt` : item.open ? `${names.length} er spurt` : `${names.length} er spurt – første ja får den`, tone: 'success', icon: 'send' });
      onDone();
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  if (!people.length) {
    return (
      <Text variant="callout" color="textSecondary">
        Det er ingen å spørre ennå. Når flere har svart på invitasjonen, kan du spørre dem her.
      </Text>
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      <View>
        {people.map((p, i) => {
          const on = picked.includes(p.memberId);
          return (
            <View key={p.memberId}>
              {i ? <Divider /> : null}
              <PressableScale
                onPress={() => toggle(p.memberId)}
                scaleTo={0.985}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={p.name}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 }}
              >
                <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Text variant="headline" color="primaryOnSoft">
                    {p.name.slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="callout">{p.name}</Text>
                  <Text variant="footnote" color="textSecondary">
                    {declined.has(p.memberId)
                      ? 'Sa nei til denne'
                      : p.things
                        ? `Tar allerede ${p.things} ting`
                        : p.attending
                          ? 'Har ikke tatt noe ennå'
                          : 'Har ikke svart på invitasjonen'}
                  </Text>
                </View>
                <View
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 7,
                    borderWidth: 2,
                    borderColor: on ? colors.primary : colors.borderStrong,
                    backgroundColor: on ? colors.primary : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {on ? <Icon name="check" size={14} tint="#fff" /> : null}
                </View>
              </PressableScale>
            </View>
          );
        })}
      </View>

      {idle.length > 1 ? (
        <PressableScale
          onPress={() => {
            haptics.light();
            setPicked(allIdle ? [] : idle.map((p) => p.memberId));
          }}
          accessibilityRole="button"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            minHeight: 48,
            paddingHorizontal: spacing.md,
            borderRadius: 14,
            backgroundColor: allIdle ? colors.primarySoft : colors.surfaceMuted,
          }}
        >
          <Icon name="users" size={17} color={allIdle ? 'primaryOnSoft' : 'text'} />
          <Text variant="callout" color={allIdle ? 'primaryOnSoft' : 'text'} style={{ flex: 1 }}>
            Spør alle som ikke har tatt noe ({idle.length}){item.open ? '' : ' – første ja får den'}
          </Text>
        </PressableScale>
      ) : null}

      <Input label="Hilsen (valgfritt)" placeholder="F.eks. Du lager jo den beste!" value={note} onChangeText={(t) => setNote(t.slice(0, 200))} />

      <Button
        title={picked.length === 0 ? 'Velg hvem du vil spørre' : picked.length === 1 ? `Spør ${people.find((p) => p.memberId === picked[0])?.name ?? ''}` : `Spør de ${picked.length}`}
        disabled={!picked.length}
        loading={actions.ask.isPending}
        onPress={send}
      />
    </View>
  );
}
