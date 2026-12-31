import { useState } from 'react';
import { View } from 'react-native';

import { AddName } from '@/components/festival/PartyFields';
import { Button, Divider, Icon, IconButton, Sheet, Text, useToast } from '@/components/ui';
import { useKitActions } from '@/data/hooks';
import type { EventKit, PlannerEvent } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { haptics } from '@/lib/haptics';
import { partyInput, partyOf } from '@/lib/plusOne';
import { spacing } from '@/theme';

import { kitError } from './kitShared';
import { useCompanyInvite } from './useCompanyInvite';

/** The organizer writes who somebody brings: as many as they like, also after the last day. Open while `memberId` is set. */
export function CompanySheet({ event, kit, memberId, onClose }: { event: PlannerEvent; kit: EventKit; memberId: string | null; onClose: () => void }) {
  // The content stays while the sheet slides away.
  const [last, setLast] = useState(memberId);
  if (memberId && memberId !== last) setLast(memberId);
  const member = event.members.find((m) => m.id === last && m.status === 'attending');
  return (
    <Sheet visible={!!memberId} onClose={onClose} title={!member ? 'Følge' : member.id === kit.me ? 'Hvem tar du med?' : `Hvem kommer ${firstName(member.person.name)} med?`} scroll>
      {member ? <People key={member.id} event={event} kit={kit} memberId={member.id} name={member.id === kit.me ? 'deg' : firstName(member.person.name)} hasApp={!!member.userId && member.id !== kit.me} /> : null}
    </Sheet>
  );
}

function People({ event, kit, memberId, name, hasApp }: { event: PlannerEvent; kit: EventKit; memberId: string; name: string; hasApp: boolean }) {
  const ref = { eventId: event.id };
  const toast = useToast();
  const { party } = useKitActions(ref);
  const invite = useCompanyInvite(ref, { title: event.title, date: event.selectedDate });
  const p = partyOf(kit, memberId);
  if (!p) return null;
  const unnamed = p.along.filter((n) => !n).length;
  const save = async (along: (string | null)[], done: string) => {
    haptics.light();
    try {
      // Those with a name first, as the server keeps them.
      await party.mutateAsync(partyInput(p, [...along.filter((n) => n), ...along.filter((n) => !n)], memberId));
      toast({ message: done, tone: 'success', icon: 'check' });
      return true;
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
      return false;
    }
  };
  const drop = (i: number) => void save(p.along.filter((_, x) => x !== i), 'Tatt vekk');
  const rows = [
    ...p.mates.map((m) => ({ key: m.memberId, name: m.name, note: 'Svarer selv', at: null, link: event.members.some((x) => x.id === m.memberId && !x.userId) ? { invited: m.memberId } : null })),
    ...p.along.map((n, i) => ({ key: `${i}-${n ?? ''}`, name: n, note: n ? null : 'Ikke noe navn ennå', at: i, link: n ? { name: n, memberId } : null })),
  ];
  return (
    <View style={{ gap: spacing.lg }}>
      <Text variant="footnote" color="textSecondary">
        {`De telles med i planen.${hasApp ? ` ${name} ser det du skriver, og kan endre det selv.` : ''}`}
      </Text>
      {rows.length ? (
        <View>
          {rows.map((r, i) => (
            <View key={r.key}>
              {i ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 56 }}>
                <View style={{ flex: 1 }}>
                  <Text variant="callout">{r.name ?? 'Én til'}</Text>
                  {r.note ? (
                    <Text variant="footnote" color="textSecondary">
                      {r.note}
                    </Text>
                  ) : null}
                </View>
                {r.link ? (
                  <View>
                    <Button title={r.at === null ? 'Send igjen' : 'Send lenke'} accessibilityLabel={`${r.at === null ? 'Send lenken igjen' : 'Send lenke'} til ${r.name}`} size="sm" variant="secondary" fullWidth={false} loading={invite.busy === r.name} onPress={() => void invite.send(r.link!, r.name!)} />
                  </View>
                ) : null}
                {r.at !== null ? <IconButton icon="x" accessibilityLabel={`Ta vekk ${r.name ?? 'én til'}`} onPress={() => (party.isPending ? undefined : drop(r.at!))} /> : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ gap: spacing.sm }}>
        <AddName
          more={rows.length > 0 && !unnamed}
          label={unnamed ? `Navn på den som kommer med ${name}` : `Navn på en som kommer med ${name}`}
          taken={event.members.filter((m) => m.id !== memberId && m.status !== 'declined').map((m) => firstName(m.person.name))}
          warning={(n) => `Det er en ${n} på planen allerede. Er det samme person, trenger du ikke legge til ${n} her, for da telles ${n} to ganger.`}
          loading={party.isPending}
          // The one without a name gets it, before there is one more.
          onAdd={(n) => save([...p.along.filter((x) => x), n, ...Array<null>(Math.max(0, unnamed - 1)).fill(null)], `${n} er med`)}
        />
        <Button title="Legg til en uten navn" icon="plus" variant="ghost" size="md" disabled={party.isPending} onPress={() => void save([...p.along, null], 'Lagt til')} />
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Icon name="info" size={16} color="textSecondary" />
        <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
          Med en egen lenke ser de planen, svarer selv og kan hente appen.
        </Text>
      </View>
    </View>
  );
}
