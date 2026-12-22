import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { BottomBar, Button, Chip, Header, Icon, Input, ListRow, PressableScale, Screen, ScreenScroll, Text, Toggle, useToast } from '@/components/ui';
import { usePollActions } from '@/data/hooks';
import type { PollKind } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { deadlineFor } from '@/lib/planning';
import { spacing } from '@/theme';

const CLOSE_CHOICES = [
  { days: 1, label: 'I morgen' },
  { days: 2, label: 'Om 2 dager' },
  { days: 3, label: 'Om 3 dager' },
  { days: 7, label: 'Om en uke' },
];

/** The options a link brings along, or null when there are none (or it isn't a list). */
function filledIn(json: string | undefined): string[] | null {
  try {
    const list: unknown = JSON.parse(json ?? '');
    const texts = Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string').map((t) => t.slice(0, 80)) : [];
    return texts.length > 1 ? texts.slice(0, 20) : null;
  } catch {
    return null;
  }
}

/** «Lag en avstemning»: a question, the options, and how it should work. For an event or a group. */
export default function NewPoll() {
  const params = useLocalSearchParams<{ eventId?: string; groupId?: string; kind?: PollKind; /** From Oppdag: the favourites to vote over, as a JSON list. */ options?: string }>();
  const toast = useToast();
  const group = !!params.groupId;
  const kind: PollKind = params.kind ?? (group ? 'idea' : 'general');
  const actions = usePollActions({ eventId: params.eventId ?? null, groupId: params.groupId ?? null });
  const [question, setQuestion] = useState(kind === 'idea' ? 'Hva gjør vi neste gang?' : kind === 'place' ? 'Hvor skal vi være?' : '');
  const [subtitle, setSubtitle] = useState('');
  const [options, setOptions] = useState<string[]>(() => filledIn(params.options) ?? ['', '']);
  const [multiple, setMultiple] = useState(kind === 'idea');
  const [guestsCanAdd, setGuestsCanAdd] = useState(kind !== 'general');
  const [closeDays, setCloseDays] = useState<number | null>(null);

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const unique = new Set(filled.map((o) => o.toLowerCase())).size;
  const ready = !!question.trim() && (unique >= 2 || guestsCanAdd);

  const setOption = (i: number, text: string) => setOptions((cur) => cur.map((o, j) => (j === i ? text.slice(0, 80) : o)));

  const create = async () => {
    try {
      await actions.create.mutateAsync({
        eventId: params.eventId ?? null,
        groupId: params.groupId ?? null,
        question: question.trim(),
        subtitle: subtitle.trim() || null,
        kind,
        multiple,
        guestsCanAdd,
        closesAt: closeDays ? deadlineFor(closeDays, null) : null,
        options: filled,
      });
      haptics.success();
      toast({ message: group ? 'Gjengen kan stemme nå' : 'Alle kan stemme nå', tone: 'success' });
      // From Oppdag: to the gang, where the poll is. Otherwise you came from there.
      if (params.options && params.groupId) router.replace(`/group/${params.groupId}`);
      else router.back();
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke lage avstemningen', tone: 'error' });
    }
  };

  return (
    <Screen>
      <Header back="close" title="Ny avstemning" />
      <ScreenScroll bottomInset={140}>
        <View style={{ gap: spacing.lg, marginTop: spacing.md }}>
          <Input label="Spørsmål" placeholder={group ? 'Hva gjør vi neste gang?' : 'Hva skal vi spise?'} value={question} onChangeText={(t) => setQuestion(t.slice(0, 120))} autoFocus={!question} />
          <Input label="Undertittel (valgfritt)" placeholder="F.eks. «Jeg bestiller på fredag»" value={subtitle} onChangeText={(t) => setSubtitle(t.slice(0, 200))} />

          <View style={{ gap: spacing.sm }}>
            <Text variant="title3">Alternativer</Text>
            {options.map((o, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Input containerStyle={{ flex: 1 }} placeholder={`Alternativ ${i + 1}`} value={o} onChangeText={(t) => setOption(i, t)} returnKeyType="next" accessibilityLabel={`Alternativ ${i + 1}`} />
                {options.length > 2 ? (
                  <PressableScale onPress={() => setOptions((cur) => cur.filter((_, j) => j !== i))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Fjern alternativ ${i + 1}`} style={{ padding: 4 }}>
                    <Icon name="x" size={18} color="textTertiary" />
                  </PressableScale>
                ) : null}
              </View>
            ))}
            {options.length < 20 ? (
              <PressableScale onPress={() => setOptions((cur) => [...cur, ''])} accessibilityRole="button" accessibilityLabel="Legg til alternativ" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm }}>
                <Icon name="plus-circle" size={18} color="primary" />
                <Text variant="callout" color="primary">
                  Legg til alternativ
                </Text>
              </PressableScale>
            ) : null}
          </View>

          <View>
            <ListRow icon="check-square" title="Tillat flere svar" subtitle="Hver kan velge mer enn ett" trailing={<Toggle value={multiple} onValueChange={setMultiple} accessibilityLabel="Tillat flere svar" />} />
            <ListRow
              icon="edit-3"
              title={group ? 'Alle kan legge til' : 'Gjester kan legge til alternativer'}
              subtitle="Kom med egne forslag"
              trailing={<Toggle value={guestsCanAdd} onValueChange={setGuestsCanAdd} accessibilityLabel="Andre kan legge til alternativer" />}
            />
            <ListRow icon="clock" title="Svarfrist" subtitle={closeDays ? 'Avsluttes automatisk, flest stemmer vinner' : 'Du avslutter selv'} trailing={<Toggle value={closeDays !== null} onValueChange={(v) => setCloseDays(v ? 2 : null)} accessibilityLabel="Svarfrist" />} />
            {closeDays !== null ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm }}>
                {CLOSE_CHOICES.map((c) => (
                  <Chip key={c.days} label={c.label} selected={closeDays === c.days} onPress={() => setCloseDays(c.days)} />
                ))}
              </View>
            ) : null}
          </View>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title={ready ? 'Lag avstemning' : 'Skriv spørsmål og minst to alternativer'} disabled={!ready} loading={actions.create.isPending} onPress={create} />
      </BottomBar>
    </Screen>
  );
}
