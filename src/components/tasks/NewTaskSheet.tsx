import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Input, Sheet, Text } from '@/components/ui';
import type { EventKit } from '@/data/types';
import { taskIdeas, type ActivityType, type BringSuggestion } from '@/lib/activities';
import { notListed } from '@/lib/dishes';
import { namesText } from '@/lib/planning';
import { spacing } from '@/theme';

import type { useTasks } from './useTasks';

type Props = { visible: boolean; kit: EventKit; type: ActivityType | null; tasks: ReturnType<typeof useTasks>; onClose: () => void };

/**
 * «Ny oppgave»: one line, and it is on the list. The organizer can go on with the next one; a guest adds what they
 * bring themselves, so it is theirs at once.
 */
export function NewTaskSheet({ visible, kit, type, tasks, onClose }: Props) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={kit.organizer ? 'Hva trengs?' : tasks.us ? 'Hva tar dere med?' : 'Hva tar du med?'}
      subtitle={kit.organizer ? 'De som kommer, velger selv hva de tar. Du kan også gi det til noen.' : 'Da ser de andre at det er ordnet.'}
      scroll
    >
      {visible ? <Form kit={kit} type={type} tasks={tasks} onDone={onClose} /> : null}
    </Sheet>
  );
}

function Form({ kit, type, tasks, onDone }: { kit: EventKit; type: ActivityType | null; tasks: ReturnType<typeof useTasks>; onDone: () => void }) {
  const [label, setLabel] = useState('');
  const [task, setTask] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const ideas = kit.organizer ? notListed(taskIdeas(type), [...kit.bring.map((b) => b.label), ...added]).slice(0, 10) : [];

  const put = async (item: BringSuggestion) => {
    const { label: name, category, amount, unit, open, note } = item;
    if (!(await tasks.add([{ label: name, category, amount, unit, open, note }], kit.organizer ? undefined : 'Lagt til'))) return false;
    if (kit.organizer) setAdded((x) => [...x, name]);
    else onDone();
    return true;
  };
  const add = async () => {
    const name = label.trim();
    if (!name || tasks.adding) return;
    if (await put({ label: name, category: task ? 'task' : 'other' })) setLabel('');
  };

  return (
    <View style={{ gap: spacing.md }}>
      <Input
        placeholder={kit.organizer ? (task ? 'F.eks. hente is' : 'F.eks. kake') : 'F.eks. kake'}
        value={label}
        onChangeText={(t) => setLabel(t.slice(0, 80))}
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={() => void add()}
        accessibilityLabel={kit.organizer ? 'Hva trengs?' : 'Hva tar dere med?'}
      />
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Chip label="Ta med" selected={!task} onPress={() => setTask(false)} />
        <Chip label="Ordne" selected={task} onPress={() => setTask(true)} />
      </View>
      <Button title="Legg til" variant="ink" disabled={!label.trim()} loading={tasks.adding} onPress={() => void add()} />
      {added.length ? (
        <Text variant="footnote" color="textSecondary" accessibilityLiveRegion="polite">
          Lagt til: {namesText(added)}
        </Text>
      ) : null}
      {ideas.length ? (
        <View style={{ gap: spacing.sm, marginTop: spacing.xs }}>
          <Text variant="footnote" color="textSecondary">
            Eller trykk på et forslag
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
            {ideas.map((i) => (
              <Chip key={i.label} icon="plus" label={i.label} onPress={() => (tasks.adding ? undefined : void put(i))} />
            ))}
          </View>
        </View>
      ) : null}
      {added.length ? <Button title="Ferdig" variant="secondary" onPress={onDone} /> : null}
    </View>
  );
}
