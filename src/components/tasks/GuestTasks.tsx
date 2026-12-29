import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Divider, Icon, PressableScale, Text } from '@/components/ui';
import type { EventKit, KitBringItem } from '@/data/types';
import { amountText } from '@/lib/activities';
import { askedNow, inSentence, shareHint, taskGroups, whoText } from '@/lib/eventTasks';
import { namesText } from '@/lib/planning';
import { spacing } from '@/theme';

import { AskedMe } from './AskedMe';
import { Fold, ItemRow, Rows, Section, Stepper, Who, type Faces } from './TaskBits';
import type { useTasks } from './useTasks';

type Props = {
  kit: EventKit;
  tasks: ReturnType<typeof useTasks>;
  faces?: Faces;
  /** Said yes, and it isn't over: can take things. */
  canTake: boolean;
  /** Over or called off: only to look at. */
  closed: boolean;
  onAdd: () => void;
  style?: StyleProp<ViewStyle>;
};

/** «Oppgaver» for those who come: what is ours, what is free with one button on each, and the rest folded away. */
export function GuestTasks({ kit, tasks, faces, canTake, closed, onAdd, style }: Props) {
  const [shown, setShown] = useState(false);
  const { us } = tasks;
  const g = taskGroups(kit.bring);
  const settled = [...g.taken, ...g.asked];
  const ours = g.ours.filter((b) => b.ourCount > 0);
  const asked = kit.bring.filter((b) => b.askMe);
  // Somebody else is thinking about these; the ones I am asked about stand at the top.
  const rest = settled.filter((b) => !b.askMe);
  const foldTitle = [g.taken.length ? `${g.taken.length} er tatt` : null, rest.length > g.taken.length ? `${rest.length - g.taken.length} ${g.taken.length ? 'er' : 'ting er'} noen spurt om` : null].filter(Boolean).join(', ');

  const mineRight = (b: KitBringItem) => {
    if (!canTake) return null;
    if (b.amount > 1 && !b.open && b.myCount > 0) {
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <Stepper icon="minus" label={`Ta én ${b.unit ?? ''} mindre`.replace(/\s+/g, ' ')} disabled={tasks.busy} onPress={() => void (b.myCount > 1 ? tasks.change(b, b.myCount - 1) : tasks.giveBack(b))} />
          <Text variant="headline" style={{ minWidth: 22, textAlign: 'center' }}>
            {b.myCount}
          </Text>
          <Stepper icon="plus" label={`Ta én ${b.unit ?? ''} til`.replace(/\s+/g, ' ')} disabled={tasks.busy || b.taken >= b.amount} onPress={() => void tasks.change(b, b.myCount + 1)} />
        </View>
      );
    }
    return (
      <PressableScale onPress={() => tasks.giveBack(b)} disabled={tasks.busy} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${b.given ? 'Kan ikke ta' : 'Angre'} ${inSentence(b.label)}`} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs }}>
        <Text variant="footnote" color="textSecondary">
          {b.given ? 'Kan ikke' : 'Angre'}
        </Text>
      </PressableScale>
    );
  };

  return (
    <View style={[{ gap: spacing.xl }, style]}>
      {asked.length && canTake ? (
        <Card style={{ paddingVertical: spacing.sm }}>
          {asked.map((b, i) => (
            <View key={b.id}>
              {i ? <Divider /> : null}
              <AskedMe item={b} tasks={tasks} />
            </View>
          ))}
        </Card>
      ) : null}

      {ours.length ? (
        <Section title={us ? 'Dere tar' : 'Du tar'}>
          <Rows>
            {ours.map((b) => (
              <ItemRow
                key={b.id}
                item={b.amount > 1 && !b.open ? { ...b, amount: b.ourCount } : b}
                leading={<Icon name="check-circle" size={20} color="success" />}
                right={mineRight(b)}
              />
            ))}
          </Rows>
        </Section>
      ) : null}

      {g.free.length || g.open.length ? (
        <Section title={ours.length || !canTake ? 'Ledig' : us ? 'Velg noe dere tar' : 'Velg noe du tar'} note={canTake ? shareHint(kit) : closed ? null : 'Svar at du kommer, så kan du velge.'}>
          <Rows>
            {[...g.free, ...g.open].map((b) => {
              const who = b.open && b.who.length ? `${whoText(kit, b)} tar med` : null;
              const unit = b.amount > 1 && !b.open;
              return (
                <ItemRow
                  key={b.id}
                  item={b}
                  status={b.open ? (who ?? 'Flere kan ta med') : undefined}
                  right={
                    canTake && !(unit && b.myCount > 0) ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                        <Button
                          title={`${us ? 'Vi' : 'Jeg'} tar ${b.open ? 'med' : unit ? '1' : 'det'}`}
                          size="sm"
                          variant="soft"
                          disabled={tasks.busy}
                          accessibilityLabel={`${us ? 'Vi' : 'Jeg'} tar ${unit ? `${amountText(2, b.unit).replace('2', '1')} av ` : ''}${inSentence(b.label)}`}
                          onPress={() => void tasks.take(b)}
                        />
                        {b.addedByMe && !b.taken ? (
                          <PressableScale onPress={() => void tasks.remove(b)} disabled={tasks.busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Fjern ${inSentence(b.label)} fra lista`} style={{ padding: 6 }}>
                            <Icon name="x" size={16} color="textTertiary" />
                          </PressableScale>
                        ) : null}
                      </View>
                    ) : null
                  }
                />
              );
            })}
          </Rows>
        </Section>
      ) : null}

      {rest.length ? (
        <Fold title={foldTitle} open={shown} onToggle={() => setShown(!shown)}>
          {rest.map((b) => (
            <View key={b.id}>
              <Divider />
              <ItemRow item={b} status={askedNow(b).length ? `${namesText(askedNow(b).map((a) => a.name))} er spurt` : undefined} right={<Who kit={kit} item={b} faces={faces} />} />
            </View>
          ))}
        </Fold>
      ) : null}

      {canTake ? <Button title={us ? 'Vi tar med noe annet' : 'Jeg tar med noe annet'} icon="plus" variant="secondary" size="md" onPress={onAdd} /> : null}
    </View>
  );
}
