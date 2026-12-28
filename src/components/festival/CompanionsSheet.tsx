import { useState } from 'react';
import { View } from 'react-native';

import { Chip, Sheet, Text, useToast } from '@/components/ui';
import { useFestival, useFestivalActions } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { firstName } from '@/lib/eventText';
import { MAX_COMPANIONS } from '@/lib/festival';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { spacing } from '@/theme';

import { Note } from './Bits';
import { AddName } from './PartyFields';

/** Whose company: one on the plan, or null to choose who first. */
export type CompanyOf = { memberId: string | null };

/** The organizer writes who somebody comes with: the same names as «Kommer du sammen med noen?» on that person's own page. */
export function CompanionsSheet({ event, open, onClose }: { event: PlannerEvent; /** Open while set. */ open: CompanyOf | null; onClose: () => void }) {
  // The content stays while the sheet slides away.
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);
  const [picked, setPicked] = useState<string | null>(null);
  const id = last?.memberId ?? picked;
  const member = event.members.find((m) => m.id === id && m.status === 'attending');
  const title = member ? `Hvem kommer ${firstName(member.person.name)} med?` : 'Hvem kommer med noen?';
  return (
    <Sheet visible={!!open} onClose={onClose} title={title} scroll onClosed={() => setPicked(null)}>
      {member ? <Names key={member.id} event={event} memberId={member.id} /> : <Pick event={event} onPick={setPicked} />}
    </Sheet>
  );
}

const others = (event: PlannerEvent) => event.members.filter((m) => m.status === 'attending' && m.role === 'guest');

/** Is there anybody to write it for? */
export const canAddCompany = (event: PlannerEvent) => event.status !== 'cancelled' && event.status !== 'completed' && others(event).length > 0;

function Pick({ event, onPick }: { event: PlannerEvent; onPick: (id: string) => void }) {
  return (
    <View style={{ gap: spacing.md }}>
      <Note>Trykk på den som har noen med seg.</Note>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {others(event).map((m) => (
          <Chip key={m.id} label={m.person.name} onPress={() => onPick(m.id)} />
        ))}
      </View>
    </View>
  );
}

function Names({ event, memberId }: { event: PlannerEvent; memberId: string }) {
  const ref = { eventId: event.id };
  const toast = useToast();
  const v = useFestival(ref).data;
  const { companion } = useFestivalActions(ref);
  const member = event.members.find((m) => m.id === memberId)!;
  const name = firstName(member.person.name);
  const names = v?.parties.find((p) => p.memberId === memberId)?.names ?? [];
  // A seat is their own binding yes, so a name written here doesn't get one.
  const atTable = !!v?.days.some((d) => d.people?.some((p) => p.memberId === memberId && p.accepted));
  const save = async (change: { add?: string; remove?: string }, done: string) => {
    haptics.light();
    try {
      await companion.mutateAsync({ memberId, ...change });
      toast({ message: done, tone: 'success', icon: 'check' });
      return true;
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lagre', tone: 'error' });
      return false;
    }
  };
  return (
    <View style={{ gap: spacing.md }}>
      <Note>
        {names.length ? `${name} svarer for seg selv og ${namesText(names)}. Trykk på et navn for å ta det vekk.` : 'Legg til kjæresten eller andre som ikke svarer selv. De telles med i planen.'}
        {member.userId ? ` ${name} får beskjed, og kan endre det selv.` : ''}
      </Note>
      {atTable ? <Note>{`${name} er allerede meldt på bord. De du legger til her, får ikke plass der før ${name} melder dem på selv.`}</Note> : null}
      {names.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {names.map((n, i) => (
            <Chip key={`${n}·${i}`} label={n} icon="x" onPress={() => (companion.isPending ? undefined : void save({ remove: n }, `${n} er tatt vekk`))} accessibilityHint="Trykk for å ta vekk" />
          ))}
        </View>
      ) : null}
      {names.length < MAX_COMPANIONS ? (
        <AddName
          more={names.length > 0}
          label={`Navn på en som kommer med ${name}`}
          taken={event.members.filter((m) => m.id !== memberId && m.status !== 'declined').map((m) => firstName(m.person.name))}
          warning={(n) => `Det er en ${n} på planen allerede. Er det samme person, trenger du ikke legge til ${n} her, for da telles ${n} to ganger.`}
          loading={companion.isPending}
          onAdd={(n) => save({ add: n }, `${n} er med`)}
        />
      ) : (
        <Text variant="footnote" color="textSecondary">
          Én person kan ha med seg opptil {MAX_COMPANIONS}.
        </Text>
      )}
    </View>
  );
}
