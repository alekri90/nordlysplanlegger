import { useState } from 'react';
import { View } from 'react-native';

import { Avatar, Button, Divider, Icon, Sheet, Text } from '@/components/ui';
import { useEventPeopleStatus } from '@/data/hooks';
import type { EventMember, PlannerEvent, RemindResult } from '@/data/types';
import { firstNames, reachOf } from '@/lib/reach';
import { spacing, useColors } from '@/theme';
import { ReachTags } from './NoPushSheet';
import { useMemberLink } from './useMemberLink';

/** What went out: a reminder, word about the list, something somebody has been given, or a notification about one thing. */
export type RemindAbout = 'reminder' | 'list' | 'gift' | 'notice' | 'expenses';
const SENT: Record<RemindAbout, { title: string; what: string }> = {
  reminder: { title: 'Påminnelse sendt', what: 'påminnelsen' },
  list: { title: 'Beskjed sendt', what: 'beskjeden' },
  gift: { title: 'Fordelt', what: 'beskjeden' },
  notice: { title: 'Varsel sendt', what: 'varselet' },
  expenses: { title: 'Spørsmål sendt', what: 'spørsmålet' },
};

/** After «Minn på», when some of them can't be reached: who got it, and a link for each of the rest. */
export function RemindSheet({ event, result, about = 'reminder', onClose }: { event: PlannerEvent; /** Open while set. */ result: RemindResult | null; about?: RemindAbout; onClose: () => void }) {
  const colors = useColors();
  const news = about === 'notice' || about === 'expenses';
  const [shown, setShown] = useState(result);
  if (result && result !== shown) setShown(result);
  const { send, busy } = useMemberLink(event);
  const pick = (ids: string[] | undefined) => (ids ?? []).map((id) => event.members.find((m) => m.id === id)).filter((m): m is EventMember => !!m);
  const reached = pick(shown?.reached);
  const recent = pick(shown?.recent);
  const unreached = pick(shown?.unreached);
  const noPush = new Set(shown?.unreached ?? []);
  const status = useEventPeopleStatus(event.id, !!result);

  return (
    <Sheet visible={!!result} onClose={onClose} title={reached.length ? SENT[about].title : unreached.length === 1 ? 'Si fra selv' : 'Si fra til dem selv'} scroll>
      <View style={{ gap: spacing.md }}>
        {reached.length || recent.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="check" size={16} color="success" />
            </View>
            <Text variant="body" style={{ flex: 1 }}>
              {[reached.length ? `${firstNames(reached)} fikk ${SENT[about].what} i appen.` : null, recent.length ? `${firstNames(recent)} fikk ${news ? 'varsel' : 'en påminnelse'} nylig, så det går ikke ut ${news ? 'et nytt' : 'en ny'} nå.` : null].filter(Boolean).join(' ')}
            </Text>
          </View>
        ) : null}
        {reached.length || recent.length ? <Divider /> : null}
        <Text variant="overline" color="textSecondary">
          Får ikke varsler ({unreached.length})
        </Text>
        {unreached.map((m) => (
          <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Avatar name={m.person.name} uri={m.person.avatarUrl} size={40} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text variant="headline" numberOfLines={1}>
                {m.person.name}
              </Text>
              <ReachTags reach={reachOf(m, noPush, status.data)} />
            </View>
            <View>
              <Button title="Del lenken" size="sm" variant="outline" accessibilityLabel={`Del lenken med ${m.person.name}`} loading={busy?.id === m.id} disabled={!!busy} onPress={() => send(m, 'more')} />
            </View>
          </View>
        ))}
        <Text variant="footnote" color="textSecondary">
          {unreached.length === 1 ? `${firstNames(unreached)} får ikke ${SENT[about].what} fra appen. Send lenken selv.` : `De får ikke ${SENT[about].what} fra appen. Send dem lenken selv.`}
        </Text>
        <Button title="Ferdig" variant="ink" onPress={onClose} />
      </View>
    </Sheet>
  );
}
