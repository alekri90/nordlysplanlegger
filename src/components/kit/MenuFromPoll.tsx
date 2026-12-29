import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Divider, Icon, Input, PressableScale, Text, useToast } from '@/components/ui';
import type { EventKit, PlannerEvent, Poll } from '@/data/types';
import { useKitActions, usePolls, useSetActivityDetails } from '@/data/hooks';
import { amountText, menuFor, menuQuestion, type ActivityType, type BringSuggestion, type KitActivityType } from '@/lib/activities';
import { notListed, withAmounts } from '@/lib/dishes';
import { inSentence } from '@/lib/eventTasks';
import { haptics } from '@/lib/haptics';
import { spacing, useColors } from '@/theme';

import { partyTotals } from './KitParty';
import { kitError } from './kitShared';

export interface ReadyMenu {
  poll: Poll;
  winner: string;
  items: BringSuggestion[];
}

/** Food questions that are decided, where what goes into the winner isn't on the list yet. */
export function useReadyMenus(type: ActivityType | null, event: PlannerEvent, kit: EventKit | null | undefined): ReadyMenu[] {
  const polls = usePolls({ eventId: event.id });
  if (type?.kind !== 'kit' || type.kit.trip || !kit?.organizer) return [];
  const done = new Set((event.activityDetails ?? kit.details ?? {}).menuDone ?? []);
  const onList = kit.bring.map((b) => b.label);
  return (
    (polls.data ?? [])
      .filter((p) => p.closed && p.winnerOptionId && !done.has(p.id) && menuQuestion(type, p.question))
      .map((p) => {
        const winner = p.options.find((o) => o.id === p.winnerOptionId)?.label ?? '';
        const menu = menuFor(type, p.question, winner);
        return { poll: p, winner, known: menu.length > 0, items: notListed(menu, onList) };
      })
      // A known dish that is all on the list already is done; an unknown one asks what it needs, unless it is there itself.
      .filter((x) => x.winner && (x.items.length || (!x.known && notListed([{ label: x.winner, category: 'food' }], onList).length)))
  );
}

/**
 * When a food question is decided («Taco» won, also one a guest suggested), the organizer gets what
 * usually goes into it, in a few packages with amounts, to tick off, add to, and put on the list.
 */
export function MenuFromPoll({ type, event, kit }: { type: ActivityType | null; event: PlannerEvent; kit: EventKit }) {
  const ready = useReadyMenus(type, event, kit);
  if (type?.kind !== 'kit' || !ready.length) return null;
  const done = (event.activityDetails ?? kit.details ?? {}).menuDone ?? [];
  return (
    <>
      {ready.map((r) => (
        <MenuCard key={r.poll.id} poll={r.poll} winner={r.winner} items={r.items} type={type} event={event} kit={kit} done={done} />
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
  // How much is needed, for the people coming.
  const people = headcount(event, kit);
  const items = withAmounts(plain, people);
  const sized = items.some((i) => (i.amount ?? 1) > 1 || i.note);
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
        return { label, category: s?.category ?? 'food', amount: s?.amount, unit: s?.unit, note: s?.note, dish: single ? null : winner };
      });
      if (list.length) await actions.addItems.mutateAsync(list);
      await mark();
      haptics.success();
      toast({ message: list.length ? `${list.length} ting lagt på lista` : 'Lagret', tone: 'success', icon: 'check' });
    } catch (e) {
      toast({ message: kitError(e), tone: 'error' });
    }
  };

  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Icon name="award" size={18} color="primary" />
          <Text variant="headline" style={{ flex: 1 }}>
            {winner} vant
          </Text>
        </View>
        <Text variant="footnote" color="textSecondary">
          {items.length ? `Legg det som trengs på lista${sized ? `. Regnet for ${peopleText(people)}` : ''}.` : `Hva trengs til ${inSentence(winner)}?`}
        </Text>
      </View>

      {all.length ? (
        <View>
          {all.map((l, i) => {
            const s = items.find((x) => x.label === l);
            const on = !off.includes(l);
            const under = [s?.amount ? amountText(s.amount, s.unit) : '', s?.note].filter(Boolean).join(' · ');
            return (
              <View key={l}>
                {i ? <Divider /> : null}
                <PressableScale
                  onPress={() => toggle(l)}
                  scaleTo={0.985}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={[l, under].filter(Boolean).join(', ')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingVertical: spacing.sm }}
                >
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text variant="callout">{l}</Text>
                    {under ? (
                      <Text variant="footnote" color="textSecondary">
                        {under}
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: on ? colors.primary : colors.borderStrong, backgroundColor: on ? colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                    {on ? <Icon name="check" size={15} tint={colors.textOnPrimary} /> : null}
                  </View>
                </PressableScale>
              </View>
            );
          })}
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
          accessibilityLabel={`Legg til noe til ${inSentence(winner)}`}
        />
        <PressableScale
          onPress={addOwn}
          disabled={!text.trim()}
          accessibilityRole="button"
          accessibilityLabel="Legg til"
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center', opacity: text.trim() ? 1 : 0.5 }}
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
