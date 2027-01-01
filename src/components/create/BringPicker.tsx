import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Input, Text } from '@/components/ui';
import { amountText, BRING_CATEGORIES, taskIdeas, type KitActivityType } from '@/lib/activities';
import { readyItems } from '@/lib/draftParts';
import { haptics } from '@/lib/haptics';
import { useCreateDraft } from '@/state/createDraft';
import { spacing } from '@/theme';

/** «Oppgaver» while the plan is being made: what to bring and do, tapped on and off. Who does what is for the guests to say. */
export function BringPicker({ type }: { type: KitActivityType }) {
  const draft = useCreateDraft();
  const [typed, setTyped] = useState('');
  const ideas = taskIdeas(type, readyItems(draft));
  const chosen = draft.bringItems;
  const own = chosen.filter((l) => !ideas.some((i) => i.label === l));
  const toggle = (label: string) => {
    haptics.light();
    draft.set({ bringItems: chosen.includes(label) ? chosen.filter((x) => x !== label) : [...chosen, label] });
  };
  const add = () => {
    const label = typed.trim();
    if (!label) return;
    if (!chosen.includes(label)) draft.set({ bringItems: [...chosen, label.slice(0, 80)] });
    setTyped('');
  };
  return (
    <View style={{ gap: spacing.lg }}>
      {BRING_CATEGORIES.map((c) => {
        const items = [...ideas.filter((i) => i.category === c.id).map((i) => ({ label: i.label, extra: amountText(i.amount ?? 1, i.unit) })), ...(c.id === 'other' ? own.map((label) => ({ label, extra: '' })) : [])];
        if (!items.length) return null;
        return (
          <View key={c.id} style={{ gap: spacing.sm }}>
            <Text variant="overline" color="textSecondary">
              {c.label}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {items.map((i) => (
                <Chip key={i.label} label={i.extra ? `${i.label} · ${i.extra}` : i.label} selected={chosen.includes(i.label)} onPress={() => toggle(i.label)} />
              ))}
            </View>
          </View>
        );
      })}
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <Input
          containerStyle={{ flex: 1 }}
          placeholder="Noe annet, f.eks. Isbiter"
          value={typed}
          onChangeText={(t) => setTyped(t.slice(0, 80))}
          returnKeyType="done"
          onSubmitEditing={add}
          accessibilityLabel="Legg til på lista"
        />
        <Button title="Legg til" size="sm" variant="secondary" fullWidth={false} disabled={!typed.trim()} onPress={add} />
      </View>
    </View>
  );
}
