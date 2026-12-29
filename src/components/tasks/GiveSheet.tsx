import { useRef } from 'react';
import { View } from 'react-native';

import { Avatar, Divider, Icon, PressableScale, Sheet, Text, useToast } from '@/components/ui';
import { kitError } from '@/components/kit/kitShared';
import { useTaskActions } from '@/data/hooks';
import type { EventKit, KitBringItem, KitHousehold } from '@/data/types';
import { amountText } from '@/lib/activities';
import { comingHouseholds, householdName, reachText, receiverOf, thingsPerHousehold, thingsText, thingText } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { spacing } from '@/theme';

import type { Faces } from './TaskBits';

/** A household in a list: the picture and the name of those who come, and what is worth knowing before giving them something. */
export function HouseholdLine({ home, me, faces, note, reach }: { home: KitHousehold; me: string | null; faces?: Faces; note: string; /** What to know about notifications there (reachText). */ reach?: string | null }) {
  const first = home.members.find((m) => m.attending) ?? home.members[0];
  const name = householdName(home, me);
  return (
    <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Avatar name={home.members.length > 1 ? householdName(home) : (faces?.get(first.memberId)?.name ?? first.name)} uri={faces?.get(first.memberId)?.avatarUrl} size={40} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text variant="callout">{name}</Text>
        <Text variant="footnote" color="textSecondary">
          {note}
        </Text>
        {reach ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="bell-off" size={12} color="textSecondary" />
            <Text variant="footnote" color="textSecondary" style={{ flexShrink: 1 }}>
              {reach}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

type Props = { item: KitBringItem | null; kit: EventKit; eventId: string; faces?: Faces; onClose: () => void; /** Asked, but a notification doesn't reach these: after the sheet has closed. */ onUnreached: (memberIds: string[]) => void };

/** «Gi til …»: one tap on a household, and they are asked. It is theirs when one of them says yes. */
export function GiveSheet({ item, kit, eventId, faces, onClose, onUnreached }: Props) {
  const toast = useToast();
  const { give } = useTaskActions(eventId);
  const after = useRef<string[]>([]);
  const homes = comingHouseholds(kit);
  const has = thingsPerHousehold(kit.bring);
  const said = new Set(item?.asked.filter((a) => a.declined).map((a) => a.memberId));
  const left = item && item.amount > 1 && !item.open ? item.amount - item.taken : 0;

  const giveTo = async (h: KitHousehold) => {
    const memberId = receiverOf(kit, h.id);
    if (!item || !memberId || give.isPending) return;
    haptics.light();
    try {
      const r = await give.mutateAsync([{ itemId: item.id, memberId }]);
      if (!r.given) toast(r.skipped.length ? 'Noen tok den i mellomtiden' : `${householdName(h)} er spurt fra før`);
      else {
        const mine = h.id === kit.household;
        toast({ message: mine ? `${householdName(h, kit.me)} tar ${thingText(item)}` : `${householdName(h)} er spurt om ${thingText(item)}`, tone: 'success', icon: mine ? 'check' : 'send' });
        after.current = r.unreached;
      }
      onClose();
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  return (
    <Sheet
      visible={!!item}
      onClose={onClose}
      onClosed={() => {
        const ids = after.current;
        after.current = [];
        if (ids.length) onUnreached(ids);
      }}
      title={item ? `Hvem skal ta ${thingText(item)}?` : ''}
      subtitle={left > 1 ? `De får resten: ${amountText(left, item!.unit)}.` : undefined}
      scroll
    >
      <View style={{ gap: spacing.md }}>
        <View>
          {homes.map((h, i) => {
            const n = has.get(h.id) ?? 0;
            const no = h.members.some((m) => said.has(m.memberId));
            return (
              <View key={h.id}>
                {i ? <Divider /> : null}
                <PressableScale onPress={() => void giveTo(h)} disabled={give.isPending} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`Gi til ${householdName(h, kit.me)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60, paddingVertical: spacing.sm }}>
                  <HouseholdLine home={h} me={kit.me} faces={faces} note={no ? 'Kunne ikke ta denne' : n ? `Har ${thingsText(n)}` : 'Har ingenting ennå'} reach={reachText(kit, h)} />
                  <Icon name="chevron-right" size={18} color="textTertiary" />
                </PressableScale>
              </View>
            );
          })}
        </View>
        <Text variant="footnote" color="textSecondary">
          {homes.some((h) => h.id !== kit.household) ? 'De får varsel med en gang, og svarer ja eller nei. Du får vite hva de svarer.' : 'Ingen andre har sagt ja ennå. Når noen kommer, kan du gi dem ting her.'}
        </Text>
      </View>
    </Sheet>
  );
}
