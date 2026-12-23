import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { readSuggestion } from '@/components/trip/SuggestionSheet';
import { Button, Card, Chip, Icon, IconButton, Input, PressableScale, Tag, Text } from '@/components/ui';
import { haptics } from '@/lib/haptics';
import { onEnter } from '@/lib/onEnter';
import { MAX_POLL_OPTIONS } from '@/lib/planning';
import { quickIdeas } from '@/lib/tempting';
import { hostOf } from '@/lib/trip';
import type { ChooseIdea } from '@/state/createDraft';
import { radius, spacing, useColors } from '@/theme';

/**
 * «La gjengen velge»: the plan is made without knowing what to do. A few ideas to begin with (or none), and everyone
 * suggests and votes while the day is being found.
 */
export function ChooseTogether({ ideas, onChange, onRemove }: { ideas: ChooseIdea[]; onChange: (ideas: ChooseIdea[]) => void; onRemove: () => void }) {
  const colors = useColors();
  const [text, setText] = useState('');
  const full = ideas.length >= MAX_POLL_OPTIONS;
  const add = (typed: string) => {
    const idea = readSuggestion(typed);
    if (!idea || full) return;
    haptics.light();
    if (!ideas.some((i) => i.label.toLowerCase() === idea.title.toLowerCase())) onChange([...ideas, { label: idea.title, url: idea.url ?? null }]);
    setText('');
  };
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ marginTop: spacing.md, gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.primarySoft }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="users" size={18} tint="#fff" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text variant="headline">Gjengen velger</Text>
            <Tag label="Valgt" tone="primary" icon="check" />
          </View>
          <Text variant="footnote" color="textSecondary">
            Alle foreslår og stemmer mens dere finner en dag. Vinneren blir navnet på planen.
          </Text>
        </View>
        <Button size="sm" variant="secondary" title="Fjern" fullWidth={false} onPress={onRemove} accessibilityLabel="Fjern avstemningen, jeg vet hva vi skal gjøre" />
      </View>

      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <Input containerStyle={{ flex: 1 }} value={text} onChangeText={setText} placeholder="Et forslag, gjerne med lenke" maxLength={400} accessibilityLabel="Et forslag" {...onEnter(() => add(text), !!text.trim())} />
        <IconButton icon="plus" accessibilityLabel="Legg til forslaget" onPress={() => add(text)} />
      </View>
      {ideas.length ? (
        <Card style={{ paddingVertical: spacing.xs }}>
          {ideas.map((i, n) => (
            <View key={i.label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 }}>
              <View style={{ flex: 1 }}>
                <Text variant="callout">{i.label}</Text>
                {i.url && hostOf(i.url) !== i.label ? (
                  <Text variant="caption" color="textSecondary">
                    {hostOf(i.url)}
                  </Text>
                ) : null}
              </View>
              <PressableScale onPress={() => onChange(ideas.filter((_, x) => x !== n))} hitSlop={12} accessibilityLabel={`Fjern ${i.label}`} style={{ padding: spacing.xs }}>
                <Icon name="x" size={16} color="textTertiary" />
              </PressableScale>
            </View>
          ))}
        </Card>
      ) : null}
      {full ? null : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {quickIdeas(ideas.map((i) => i.label)).map((t) => (
            <Chip key={t} label={t} icon="plus" onPress={() => add(t)} />
          ))}
        </View>
      )}
      <Text variant="footnote" color="textSecondary">
        Du kan hoppe over forslagene. Da begynner de andre.
      </Text>
    </Animated.View>
  );
}
