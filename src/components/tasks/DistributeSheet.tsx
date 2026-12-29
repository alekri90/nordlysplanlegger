import { useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chip, Divider, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import { kitError } from '@/components/kit/kitShared';
import { useTaskActions } from '@/data/hooks';
import type { EventKit, KitBringItem } from '@/data/types';
import { amountText } from '@/lib/activities';
import { comingHouseholds, distributionLine, householdName, isFree, numberWord, reachText, receiverOf, suggestDistribution, theirs, thingsText, thingText, upperFirst, type Gift } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { spacing } from '@/theme';

import { HouseholdLine } from './GiveSheet';
import type { Faces } from './TaskBits';

type Props = { visible: boolean; kit: EventKit; eventId: string; faces?: Faces; onClose: () => void; /** After the sheet has closed. */ onUnreached: (memberIds: string[]) => void };

/** «Fordel resten»: what is free, shared out so everyone ends up with as many. The organizer looks it over, changes what doesn't fit, and it goes out. */
export function DistributeSheet({ visible, kit, eventId, faces, onClose, onUnreached }: Props) {
  const after = useRef<string[]>([]);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={() => {
        const ids = after.current;
        after.current = [];
        if (ids.length) onUnreached(ids);
      }}
      title="Fordel resten"
      scroll
    >
      {visible ? (
        <Form
          kit={kit}
          eventId={eventId}
          faces={faces}
          onDone={(unreached) => {
            after.current = unreached;
            onClose();
          }}
        />
      ) : null}
    </Sheet>
  );
}

function Form({ kit, eventId, faces, onDone }: { kit: EventKit; eventId: string; faces?: Faces; onDone: (unreached: string[]) => void }) {
  const toast = useToast();
  const { give } = useTaskActions(eventId);
  const [gifts, setGifts] = useState<Gift[]>(() => suggestDistribution(kit));
  const [changing, setChanging] = useState<string | null>(null);
  const homes = comingHouseholds(kit);
  const free = kit.bring.filter(isFree);
  // Somebody can take a thing while this is open.
  const now = gifts.filter((g) => free.some((b) => b.id === g.itemId));
  const left = free.filter((b) => !now.some((g) => g.itemId === b.id));

  const move = (itemId: string, household: string | null) => {
    haptics.light();
    setGifts((x) => [...x.filter((g) => g.itemId !== itemId), ...(household ? [{ itemId, household }] : [])]);
    setChanging(null);
  };

  const send = async () => {
    const list = now.flatMap((g) => {
      const memberId = receiverOf(kit, g.household);
      return memberId ? [{ itemId: g.itemId, memberId }] : [];
    });
    try {
      const r = await give.mutateAsync(list);
      if (!r.given) toast('Ingenting ble fordelt. Alt ble tatt i mellomtiden.');
      else {
        haptics.success();
        // What the organizer took themselves needs no answer.
        const asked = now.some((g) => g.household !== kit.household && !r.skipped.includes(g.itemId));
        const done = `${upperFirst(thingsText(r.given))} er fordelt${asked ? '. De svarer ja eller nei' : ''}`;
        toast({ message: r.skipped.length ? `${done}. ${upperFirst(numberWord(r.skipped.length))} ble tatt i mellomtiden.` : done, tone: 'success', icon: 'check' });
      }
      onDone(r.unreached);
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  const row = (b: KitBringItem, household: string | null) => (
    <View key={b.id}>
      <Divider />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 }}>
        <Text variant="callout" style={{ flex: 1 }}>
          {b.label}
          {b.amount > 1 ? <Text variant="callout" color="textSecondary">{` · ${amountText(b.amount - b.taken, b.unit)}`}</Text> : null}
        </Text>
        <PressableScale
          onPress={() => setChanging(changing === b.id ? null : b.id)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ expanded: changing === b.id }}
          accessibilityLabel={household ? `Bytt hvem som tar ${thingText(b)}` : `Gi ${thingText(b)} til noen`}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs }}
        >
          <Text variant="footnote" color="primaryOnSoft">
            {household ? 'Bytt' : 'Gi til …'}
          </Text>
        </PressableScale>
      </View>
      {changing === b.id ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, paddingBottom: spacing.md }}>
          {homes.map((h) => (
            <Chip key={h.id} label={householdName(h, kit.me)} selected={h.id === household} onPress={() => move(b.id, h.id)} />
          ))}
          {household ? <Chip label="La den være ledig" onPress={() => move(b.id, null)} /> : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ gap: spacing.md }}>
      <Text variant="subhead" color="textSecondary">
        {distributionLine(kit, now)}
      </Text>
      {homes
        .filter((h) => now.some((g) => g.household === h.id))
        .map((h) => {
          const before = kit.bring.filter((b) => !b.open && theirs(b, h.id));
          return (
            <Card key={h.id} style={{ paddingVertical: spacing.sm }}>
              <View style={{ minHeight: 52, justifyContent: 'center', paddingBottom: spacing.sm }}>
                <HouseholdLine
                  home={h}
                  me={kit.me}
                  faces={faces}
                  note={!before.length ? 'Har ingenting fra før' : before.length === 1 ? `Har ${thingText(before[0])} fra før` : `Har ${thingsText(before.length)} fra før`}
                  reach={reachText(kit, h)}
                />
              </View>
              {free.filter((b) => now.some((g) => g.itemId === b.id && g.household === h.id)).map((b) => row(b, h.id))}
            </Card>
          );
        })}
      {left.length ? (
        <Card style={{ paddingVertical: spacing.sm }}>
          <Text variant="headline" style={{ paddingVertical: spacing.sm }}>
            Fortsatt ledig
          </Text>
          {left.map((b) => row(b, null))}
        </Card>
      ) : null}
      <Text variant="footnote" color="textSecondary">
        De får ett varsel hver, og svarer ja eller nei på det de har fått. Du får vite hva de svarer.
      </Text>
      <Button title="Fordel og spør dem" disabled={!now.length} loading={give.isPending} onPress={() => void send()} />
    </View>
  );
}
