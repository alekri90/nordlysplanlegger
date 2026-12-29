import { useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { DietSheet, NO_DIET } from '@/components/kit/DietSheet';
import { PartySheet } from '@/components/kit/KitParty';
import { PollCard } from '@/components/poll/PollCard';
import { Button, Card, Divider, Sheet, Text } from '@/components/ui';
import type { EventKit, KitRef, Poll } from '@/data/types';
import { inSentence, numberWord, taskGroups, upperFirst } from '@/lib/eventTasks';
import { deadlineText } from '@/lib/planning';
import { spacing, useColors } from '@/theme';

import { AskedMe } from './AskedMe';
import type { useTasks } from './useTasks';

type Props = {
  kit: EventKit;
  kitRef: KitRef;
  tasks: ReturnType<typeof useTasks>;
  /** First name of the one arranging. */
  by: string;
  polls: Poll[];
  /** What won a vote about food, and isn't on the list yet (the organizer). */
  winners?: string[];
  /** To «Oppgaver». */
  onTasks: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * «Venter på dere»: only what this household hasn't answered, each with its answer right there. It goes away
 * when everything is done. Whether they come is asked at the bottom of the screen, not here.
 */
export function WaitingCard({ kit, kitRef, tasks, by, polls, winners = [], onTasks, style }: Props) {
  const colors = useColors();
  const [party, setParty] = useState(false);
  const [diet, setDiet] = useState(false);
  // Kept while the sheet is open, so a poll doesn't go away under the finger once it has a vote.
  const [voting, setVoting] = useState<string[] | null>(null);
  const { us, actions } = tasks;
  const waits = new Set(kit.waiting);
  const free = taskGroups(kit.bring).free.length;
  const open = polls.filter((p) => !p.closed && p.canVote && p.options.length > 1 && !p.options.some((o) => o.mine));

  const rows: { key: string; node: ReactNode }[] = [];
  for (const b of waits.has('asked') ? kit.bring.filter((x) => x.askMe) : []) rows.push({ key: b.id, node: <AskedMe item={b} tasks={tasks} /> });
  for (const w of winners) {
    rows.push({ key: `w-${w}`, node: <Row title={`${w} vant`} note={`Velg hva som trengs til ${inSentence(w)}`} action={<Button title="Velg" size="sm" variant="soft" accessibilityLabel={`Velg hva som trengs til ${inSentence(w)}`} onPress={onTasks} />} /> });
  }
  if (waits.has('tasks') && free) {
    rows.push({
      key: 'tasks',
      node: <Row title="Velg noe å ta med" note={`${upperFirst(numberWord(free))} ting er ${free === 1 ? 'ledig' : 'ledige'}`} action={<Button title="Velg" size="sm" variant="soft" accessibilityLabel="Velg noe å ta med" onPress={onTasks} />} />,
    });
  }
  if (waits.has('party')) {
    rows.push({ key: 'party', node: <Row title="Hvor mange blir dere?" note="Voksne og barn" action={<Button title="Svar" size="sm" variant="soft" accessibilityLabel="Svar på hvor mange dere blir" onPress={() => setParty(true)} />} /> });
  }
  if (waits.has('polls') && open.length) {
    const first = open[0];
    rows.push({
      key: 'polls',
      node: (
        <Row
          title={open.length === 1 ? first.question : `Stem i ${numberWord(open.length)} avstemninger`}
          note={first.closesAt ? deadlineText(first.closesAt) : open.length === 1 ? 'Avstemning' : null}
          action={<Button title="Stem" size="sm" variant="soft" onPress={() => setVoting(open.map((p) => p.id))} />}
        />
      ),
    });
  }
  if (waits.has('diet')) {
    rows.push({
      key: 'diet',
      node: (
        <Row
          title="Allergier?"
          action={
            <>
              <Button title="Ingen" size="sm" variant="secondary" accessibilityLabel="Ingen allergier" disabled={actions.diet.isPending} onPress={() => void tasks.run(() => actions.diet.mutateAsync(NO_DIET), 'Lagret')} />
              <Button title="Skriv" size="sm" variant="secondary" accessibilityLabel="Skriv inn allergier" disabled={actions.diet.isPending} onPress={() => setDiet(true)} />
            </>
          }
        />
      ),
    });
  }

  return (
    <>
      {rows.length ? (
        <Card style={[{ borderColor: colors.primary, paddingVertical: spacing.md }, style]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.xs }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} />
            <Text variant="headline" accessibilityRole="header">
              Venter på {us ? 'dere' : 'deg'}
            </Text>
          </View>
          {rows.map((r, i) => (
            <View key={r.key}>
              {i ? <Divider /> : null}
              {r.node}
            </View>
          ))}
        </Card>
      ) : null}
      <PartySheet kit={kit} kitRef={kitRef} memberId={party ? kit.me : null} onClose={() => setParty(false)} />
      <DietSheet visible={diet} kit={kit} kitRef={kitRef} by={by} us={us} onClose={() => setDiet(false)} />
      <Sheet visible={!!voting} onClose={() => setVoting(null)} title="Avstemning" scroll>
        <View style={{ gap: spacing.md }}>
          {polls
            .filter((p) => voting?.includes(p.id))
            .map((p) => (
              <PollCard key={p.id} poll={p} pollRef={kitRef} />
            ))}
          <Button title="Ferdig" variant="ink" onPress={() => setVoting(null)} />
        </View>
      </Sheet>
    </>
  );
}

function Row({ title, note, action }: { title: string; note?: string | null; action: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 56, paddingVertical: spacing.sm }}>
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text variant="callout">{title}</Text>
        {note ? (
          <Text variant="footnote" color="textSecondary">
            {note}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>{action}</View>
    </View>
  );
}
