import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { BottomBar, Button, Card, Chip, Divider, Header, Icon, Input, PressableScale, Screen, ScreenScroll, SectionHeader, Text, Toggle } from '@/components/ui';
import { guestQuestions, MAX_OWN_QUESTIONS, ownQuestion, questionIdeas, type OwnQuestion } from '@/lib/guestQuestions';
import { haptics } from '@/lib/haptics';
import { useCreateDraft } from '@/state/createDraft';
import { spacing } from '@/theme';

const empty = (): OwnQuestion => ({ question: '', options: ['', ''], kind: 'general', canAdd: true });

/**
 * «Hva skal gjestene svare på?»: everything they are asked, in the order they meet it, and room for a question of your
 * own. A side step from the last one: nothing here has to be opened to send an invitation.
 */
export default function CreateAsk() {
  const draft = useCreateDraft();
  const [form, setForm] = useState<OwnQuestion | null>(null);
  const items = guestQuestions(draft);
  const ideas = questionIdeas(draft);
  const ready = form ? ownQuestion(form) : null;
  const room = draft.ownQuestions.length < MAX_OWN_QUESTIONS;

  const add = () => {
    if (!ready) return;
    haptics.light();
    draft.set({ ownQuestions: [...draft.ownQuestions, ready] });
    setForm(null);
  };
  const pick = (idea: (typeof ideas)[number]) => {
    haptics.light();
    if ('patch' in idea) draft.set(idea.patch);
    else setForm({ ...idea.own, options: [...idea.own.options, ''] });
  };
  const setOption = (i: number, text: string) => form && setForm({ ...form, options: form.options.map((o, x) => (x === i ? text.slice(0, 80) : o)) });

  return (
    <Screen>
      <Header title="Spørsmål til gjestene" />
      <ScreenScroll bottomInset={140}>
        <Text variant="callout" color="textSecondary" style={{ marginTop: spacing.sm, marginBottom: spacing.lg }}>
          Gjestene får ett spørsmål om gangen når de svarer på invitasjonen.
        </Text>
        <Card style={{ paddingVertical: spacing.xs }}>
          {items.map((q, i) => (
            <View key={q.key}>
              {i ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm }}>
                <Text variant="callout" color="textTertiary" style={{ width: 18 }}>
                  {i + 1}
                </Text>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text variant="callout">{q.title}</Text>
                  {q.detail ? (
                    <Text variant="footnote" color="textSecondary">
                      {q.detail}
                    </Text>
                  ) : null}
                </View>
                {q.without ? (
                  <PressableScale onPress={() => draft.set(q.without!)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Ikke spør: ${q.title}`} style={{ padding: spacing.xs }}>
                    <Icon name="x" size={18} color="textTertiary" />
                  </PressableScale>
                ) : null}
              </View>
            </View>
          ))}
        </Card>

        {form ? (
          <View style={{ marginTop: spacing.xl }}>
            <SectionHeader title="Nytt spørsmål" />
            <Card style={{ gap: spacing.md }}>
              <Input placeholder="F.eks. Hva skal vi spise?" value={form.question} onChangeText={(t) => setForm({ ...form, question: t.slice(0, 120) })} autoFocus={!form.question} accessibilityLabel="Spørsmål" />
              <View style={{ gap: spacing.sm }}>
                {form.options.map((o, i) => (
                  <Input key={i} placeholder={form.kind === 'place' ? `Sted ${i + 1}` : `Svar ${i + 1}`} value={o} onChangeText={(t) => setOption(i, t)} accessibilityLabel={form.kind === 'place' ? `Sted ${i + 1}` : `Svar ${i + 1}`} />
                ))}
                {form.options.length < 10 ? (
                  <PressableScale onPress={() => setForm({ ...form, options: [...form.options, ''] })} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start', paddingVertical: spacing.xs }}>
                    <Icon name="plus" size={16} color="primary" />
                    <Text variant="footnote" color="primary">
                      Flere svar
                    </Text>
                  </PressableScale>
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Text variant="callout" style={{ flex: 1 }}>
                  Gjestene kan foreslå mer
                </Text>
                <Toggle value={form.canAdd} onValueChange={(canAdd) => setForm({ ...form, canAdd })} accessibilityLabel="Gjestene kan foreslå mer" />
              </View>
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button title="Legg til" size="sm" variant="ink" fullWidth={false} disabled={!ready} onPress={add} accessibilityLabel="Legg til spørsmålet" />
                <Button title="Avbryt" size="sm" variant="secondary" fullWidth={false} onPress={() => setForm(null)} />
              </View>
            </Card>
          </View>
        ) : room ? (
          <View style={{ marginTop: spacing.xl }}>
            <SectionHeader title="Spør om mer" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {ideas.map((idea) => (
                <Chip key={idea.label} label={idea.label} icon="plus" onPress={() => pick(idea)} />
              ))}
              <Chip label="Eget spørsmål" icon="plus" onPress={() => setForm(empty())} />
            </View>
          </View>
        ) : null}
      </ScreenScroll>
      <BottomBar>
        <Button
          variant="ink"
          title="Ferdig"
          onPress={() => {
            // Typed, but not tapped «Legg til»: it was meant to be asked.
            add();
            router.back();
          }}
        />
      </BottomBar>
    </Screen>
  );
}
