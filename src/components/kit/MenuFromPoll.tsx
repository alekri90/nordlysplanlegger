import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chip, Icon, Input, PressableScale, Text, useToast } from '@/components/ui';
import type { EventKit, PlannerEvent, Poll } from '@/data/types';
import { useKitActions, usePolls, useSetActivityDetails } from '@/data/hooks';
import { amountText, menuFor, menuQuestion, type BringSuggestion, type KitActivityType } from '@/lib/activities';
import { withAmounts } from '@/lib/dishes';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

import { partyTotals } from './KitParty';
import { kitError } from './kitShared';

/**
 * When a food question is decided («Taco» won, also one a guest suggested), the organizer gets what
 * usually goes into it — kjøttdeig, avocado, rømme … — to tick off, add to, and put on the list
 * under «Til taco», so everyone can take a part (or be asked).
 */
export function MenuFromPoll({ type, event, kit }: { type: KitActivityType; event: PlannerEvent; kit: EventKit }) {
  const polls = usePolls({ eventId: event.id });
  const details = event.activityDetails ?? kit.details ?? {};
  const done = new Set(details.menuDone ?? []);
  const onList = new Set(kit.bring.map((b) => b.label.toLowerCase()));

  const ready = (polls.data ?? [])
    .filter((p) => p.closed && p.winnerOptionId && !done.has(p.id) && menuQuestion(type, p.question))
    .map((p) => {
      const winner = p.options.find((o) => o.id === p.winnerOptionId)?.label ?? '';
      const menu = menuFor(type, p.question, winner);
      return { poll: p, winner, known: menu.length > 0, items: menu.filter((i) => !onList.has(i.label.toLowerCase())) };
    })
    // A known dish that is all on the list already is done; an unknown one asks what it needs.
    .filter((x) => x.winner && (x.items.length || !x.known));
  if (!ready.length) return null;

  return (
    <>
      {ready.map((r) => (
        <MenuCard key={r.poll.id} poll={r.poll} winner={r.winner} items={r.items} type={type} event={event} kit={kit} done={[...done]} />
      ))}
    </>
  );
}

type CardProps = { poll: Poll; winner: string; items: BringSuggestion[]; type: KitActivityType; event: PlannerEvent; kit: EventKit; done: string[] };

/** «10 voksne og 12 barn»: from «Hvem kommer», or those who said yes while no one has said. */
function headcount(event: PlannerEvent, kit: EventKit) {
  const t = kit.party ? partyTotals(kit.party.households) : null;
  if (t && t.adults > 0) return { adults: t.adults, children: t.children };
  return { adults: event.members.filter((m) => m.status === 'attending').length, children: 0 };
}

const peopleText = (p: { adults: number; children: number }) =>
  `${p.adults} ${p.adults === 1 ? 'voksen' : 'voksne'}${p.children ? ` og ${p.children} barn` : ''}`;

function MenuCard({ poll, winner, items: plain, type, event, kit, done }: CardProps) {
  const colors = useColors();
  // How much is needed, for the people coming: «Kjøttdeig · 7 pk à 400 g».
  const people = headcount(event, kit);
  const items = withAmounts(plain, people);
  const sized = items.some((i) => (i.amount ?? 1) > 1);
  const toast = useToast();
  const actions = useKitActions({ eventId: event.id });
  const save = useSetActivityDetails();
  const [off, setOff] = useState<string[]>([]);
  const [own, setOwn] = useState<string[]>([]);
  const [text, setText] = useState('');
  const onList = new Set(kit.bring.map((b) => b.label.toLowerCase()));
  const all = [...items.map((i) => i.label), ...own];
  const picked = all.filter((l) => !off.includes(l));
  // The dish is its own thing («Pavlova»): no heading «Til pavlova» over one line.
  const single = items.length <= 1 && !own.length;

  const mark = () => save.mutateAsync({ eventId: event.id, type: type.id, details: { ...(event.activityDetails ?? kit.details ?? {}), menuDone: [...done, poll.id] } });

  const toggle = (label: string) => {
    haptics.light();
    setOff((x) => (x.includes(label) ? x.filter((y) => y !== label) : [...x, label]));
  };
  const addOwn = () => {
    const label = text.trim().slice(0, 80);
    if (!label) return;
    setText('');
    if (all.some((l) => l.toLowerCase() === label.toLowerCase()) || onList.has(label.toLowerCase())) return;
    haptics.light();
    setOwn((x) => [...x, label]);
  };
  const put = async () => {
    try {
      const list = picked.map((label) => {
        const s = items.find((i) => i.label === label);
        return { label, category: s?.category ?? 'food', amount: s?.amount, unit: s?.unit, dish: single ? null : winner };
      });
      if (list.length) await actions.addItems.mutateAsync(list);
      await mark();
      haptics.success();
      toast({ message: list.length ? `${list.length} ting lagt på lista – nå kan gjestene ta hver sin del` : 'Lagret', tone: 'success', icon: 'check' });
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  return (
    <Card style={{ gap: spacing.md, backgroundColor: colors.successSoft, borderColor: colors.successSoft }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="award" size={18} tint={colors.success} />
        <Text variant="headline" style={{ flex: 1 }}>
          {winner} vant! Hvem lager hva?
        </Text>
      </View>
      <Text variant="callout">
        {items.length
          ? `Velg det som trengs til ${winner.toLowerCase()}. Det havner på lista, så kan gjestene ta hver sin del – eller du spør noen.`
          : `Hva trengs til ${winner.toLowerCase()}? Skriv det inn, så kan gjestene ta hver sin del.`}
      </Text>

      {all.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          {all.map((l) => {
            const s = items.find((i) => i.label === l);
            const amount = s?.amount ? amountText(s.amount, s.unit) : '';
            return <Chip key={l} label={amount ? `${l} · ${amount}` : l} selected={!off.includes(l)} onPress={() => toggle(l)} />;
          })}
        </View>
      ) : null}
      {sized ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
          <View style={{ marginTop: 3 }}>
            <Icon name="users" size={14} color="textSecondary" />
          </View>
          <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
            {`Mengdene er regnet for ${peopleText(people)}. Det som trengs mye av, kan deles – og du kan endre mengden i lista etterpå.`}
          </Text>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <Input
          containerStyle={{ flex: 1 }}
          placeholder={items.length ? 'Noe mer? F.eks. jalapeños' : 'F.eks. kjøtt, saus, salat'}
          value={text}
          onChangeText={(t) => setText(t.slice(0, 80))}
          returnKeyType="done"
          onSubmitEditing={addOwn}
          accessibilityLabel={`Legg til noe til ${winner.toLowerCase()}`}
        />
        <PressableScale
          onPress={addOwn}
          disabled={!text.trim()}
          accessibilityRole="button"
          accessibilityLabel="Legg til"
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', opacity: text.trim() ? 1 : 0.5 }}
        >
          <Icon name="plus" size={18} />
        </PressableScale>
      </View>

      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button
          title="Ikke nå"
          variant="ghost"
          size="sm"
          fullWidth={false}
          disabled={save.isPending || actions.addItems.isPending}
          onPress={async () => {
            try {
              await mark();
            } catch (e) {
              toast({ message: kitError(e), tone: 'error' });
            }
          }}
        />
        <View style={{ flex: 1 }} />
        <Button
          title={picked.length ? `Legg ${picked.length} på lista` : 'Velg noe først'}
          size="sm"
          variant="ink"
          fullWidth={false}
          disabled={!picked.length}
          loading={actions.addItems.isPending || save.isPending}
          onPress={put}
        />
      </View>
    </Card>
  );
}
