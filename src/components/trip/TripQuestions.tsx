import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, View } from 'react-native';

import { PartyFields, partyOf } from '@/components/trip/PartyFields';
import { readSuggestion, SuggestionSheet } from '@/components/trip/SuggestionSheet';
import { WeekGrid } from '@/components/trip/WeekGrid';
import { BottomBar, Button, Card, Chip, Header, Icon, IconButton, Input, PageTitle, PressableScale, ProgressDots, Screen, ScreenScroll, Text, useToast, type IconName } from '@/components/ui';
import { useTripActions } from '@/data/hooks';
import type { KitRef, Trip, TripSuggestion } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { onEnter } from '@/lib/onEnter';
import { costLine, countLine, deadlineDay, hostOf, TRIP_BUDGETS, TRIP_KINDS, TRIP_LENGTHS, type TripKind, type TripLength } from '@/lib/trip';
import { useBackCloses } from '@/lib/useBackCloses';
import { useOnce } from '@/lib/useOnce';
import { radius, spacing, useColors } from '@/theme';

type Step = 'who' | 'when' | 'what' | 'ideas';
const KIND_ICON: Record<TripKind, IconName> = { house: 'home', charter: 'sun', city: 'map', cabin: 'triangle', camping: 'truck', other: 'heart' };

/**
 * The questions about a holiday, one at a time: who you are, when, what, and suggestions. Only about what the group is to
 * choose. Everything goes out at the end, in one answer, and it is not binding.
 */
export function TripQuestions({ kitRef, trip, needsName, knownName, onDone, onExit }: { kitRef: KitRef; trip: Trip; /** A guest we don't know the name of. */ needsName: boolean; /** … or one this phone remembers. */ knownName?: string | null; onDone: () => void; onExit: () => void }) {
  const toast = useToast();
  const actions = useTripActions(kitRef);
  const once = useOnce();
  const me = trip.me;
  const steps: Step[] = ['who', ...(trip.whenOpen ? (['when'] as const) : []), ...(trip.whatOpen ? (['what'] as const) : []), ...(trip.whereOpen && trip.phase === 'collect' ? (['ideas'] as const) : [])];
  const [asked, setAt] = useState(0);
  // There may be fewer questions than when we began: the vote has started in the meantime.
  const at = Math.min(asked, steps.length - 1);
  const [name, setName] = useState('');
  const [party, setParty] = useState(() => partyOf(trip));
  const [noWeeks, setNoWeeks] = useState<string[]>(me?.noWeeks ?? []);
  const [length, setLength] = useState<TripLength | null>(me?.length ?? 'week');
  const [kinds, setKinds] = useState<TripKind[]>(me?.kinds ?? []);
  const [budget, setBudget] = useState<number | null>(me?.budget ?? null);
  const [ideas, setIdeas] = useState<TripSuggestion[]>([]);
  const [typed, setTyped] = useState('');
  const step = steps[at];
  const last = at === steps.length - 1;
  // Already in the numbers the others see.
  const counted = me?.status === 'responded' || me?.status === 'attending';

  // Back goes to the question before; from the first one it leaves.
  const back = () => (at ? setAt(at - 1) : onExit());
  useBackCloses(at > 0, back);
  useEffect(() => {
    if (Platform.OS !== 'android' || !at) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setAt((x) => x - 1);
      return true;
    });
    return () => sub.remove();
  }, [at]);

  const send = () =>
    once(async () => {
      // Written but not added with the plus: it was meant to go along.
      const pending = readSuggestion(typed);
      try {
        await actions.answer.mutateAsync({
          name: needsName ? name.trim() : (knownName ?? undefined),
          ...party,
          noWeeks: trip.whenOpen ? noWeeks : [],
          length: trip.whenOpen ? length : null,
          kinds: trip.whatOpen ? kinds : [],
          budget,
          suggestions: pending ? [...ideas, pending] : ideas,
        });
        haptics.success();
        onDone();
      } catch (e) {
        toast({ message: e instanceof Error ? e.message : 'Kunne ikke sende svaret', tone: 'error' });
      }
    });

  const free = trip.weeks.length - noWeeks.length;
  const ready = step !== 'who' || !needsName || !!name.trim();
  const nextLabel = `${last ? 'Send svar' : 'Neste'}${step === 'when' ? ` · ${free} av ${trip.weeks.length} uker passer` : ''}`;
  const next = () => (last ? void send() : setAt(at + 1));

  return (
    <Screen>
      {/* Swiping back would leave the questions, not go to the one before. */}
      <Stack.Screen options={{ gestureEnabled: at === 0 }} />
      <Header back={at ? 'back' : 'close'} onBack={back} center={<ProgressDots count={steps.length} index={at} />} />
      <ScreenScroll key={step} bottomInset={140}>
        {step === 'who' ? (
          <>
            <PageTitle title="Hvem blir dere?" subtitle="Da vet alle hvor mange det skal være plass til. Det er ikke bindende." />
            <View style={{ gap: spacing.xl }}>
              {needsName ? (
                <Input size="lg" value={name} onChangeText={setName} placeholder="Hva heter du?" autoCapitalize="words" maxLength={60} textContentType="givenName" autoComplete="given-name" accessibilityLabel="Navnet ditt" />
              ) : null}
              <PartyFields trip={trip} value={party} onChange={setParty} />
              {trip.count.families && !counted ? (
                <Text variant="footnote" color="textSecondary">
                  Med fra før: {countLine(trip.count)}
                </Text>
              ) : null}
            </View>
          </>
        ) : null}

        {step === 'when' ? (
          <>
            <PageTitle title="Når passer det?" subtitle="Trykk på ukene dere ikke kan." />
            <WeekGrid weeks={trip.weeks} marked={noWeeks} mode="cannot" onToggle={(w) => setNoWeeks((cur) => (cur.includes(w) ? cur.filter((x) => x !== w) : [...cur, w]))} />
            <Text variant="headline" style={{ marginTop: spacing.xxl, marginBottom: spacing.sm }}>
              Hvor lenge?
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {TRIP_LENGTHS.map((l) => (
                <Chip key={l.id} label={l.label} selected={length === l.id} onPress={() => setLength(l.id)} />
              ))}
            </View>
          </>
        ) : null}

        {step === 'what' ? (
          <>
            <PageTitle title="Hva har dere lyst på?" subtitle="Velg så mange dere vil." />
            <Kinds value={kinds} onChange={setKinds} />
            <Budget value={budget} onChange={setBudget} />
          </>
        ) : null}

        {step === 'ideas' ? (
          <>
            <PageTitle title="Kom med forslag" subtitle="Et sted eller en idé holder. Har du en lenke, kan du lime den inn." />
            {/* The budget belongs with «what»; when that is decided, it is asked for here. */}
            {!trip.whatOpen ? <Budget value={budget} onChange={setBudget} first /> : null}
            <Ideas trip={trip} heads={Math.max(1, trip.count.adults + trip.count.children + (counted ? 0 : party.adults - party.with.length + party.children))} ideas={ideas} onChange={setIdeas} text={typed} setText={setTyped} />
          </>
        ) : null}
      </ScreenScroll>
      <BottomBar>
        <Button variant={last ? 'primary' : 'ink'} title={nextLabel} disabled={!ready} loading={actions.answer.isPending} onPress={next} />
      </BottomBar>
    </Screen>
  );
}

function Kinds({ value, onChange }: { value: TripKind[]; onChange: (k: TripKind[]) => void }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {TRIP_KINDS.map((k) => {
        const on = value.includes(k.id);
        return (
          <PressableScale
            key={k.id}
            onPress={() => {
              haptics.light();
              onChange(on ? value.filter((x) => x !== k.id) : [...value, k.id]);
            }}
            scaleTo={0.97}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityLabel={k.label}
            style={{ flexBasis: '46%', flexGrow: 1, minHeight: 92, padding: spacing.lg, gap: spacing.md, borderRadius: radius.lg, borderWidth: 1.5, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }}
          >
            <Icon name={KIND_ICON[k.id]} size={22} tint={on ? colors.primaryOnSoft : colors.textSecondary} />
            <Text variant="callout" style={{ color: on ? colors.primaryOnSoft : colors.text }}>
              {k.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

function Budget({ value, onChange, first }: { value: number | null; onChange: (b: number | null) => void; first?: boolean }) {
  return (
    <View style={{ gap: spacing.sm, marginTop: first ? 0 : spacing.xxl, marginBottom: first ? spacing.xxl : 0 }}>
      <Text variant="headline">Hva kan dere bruke, per person?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {TRIP_BUDGETS.map((b) => (
          <Chip key={b.id} label={b.limitOre ? `${b.label} kr` : 'Mer enn 15 000 kr'} selected={value === b.id} onPress={() => onChange(value === b.id ? null : b.id)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs }}>
        <Icon name="lock" size={14} color="textSecondary" />
        <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
          Ingen ser hva du svarer. Når dere stemmer, sier appen bare om et forslag er innenfor det alle kan bruke.
        </Text>
      </View>
    </View>
  );
}

/** Mine, not sent yet, and what the others have suggested already. */
function Ideas({ trip, heads, ideas, onChange, text, setText }: { trip: Trip; heads: number; ideas: TripSuggestion[]; onChange: (i: TripSuggestion[]) => void; text: string; setText: (t: string) => void }) {
  const colors = useColors();
  const [editing, setEditing] = useState<number | null>(null);
  const add = () => {
    const idea = readSuggestion(text);
    if (!idea) return;
    haptics.light();
    onChange([...ideas, idea]);
    setText('');
  };
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <Input containerStyle={{ flex: 1 }} value={text} onChangeText={setText} placeholder="F.eks. Toscana" maxLength={400} accessibilityLabel="Forslaget ditt" {...onEnter(add, !!text.trim())} />
        <IconButton icon="plus" accessibilityLabel="Legg til forslaget" onPress={add} />
      </View>
      {ideas.map((i, n) => (
        <Card key={`${i.title}·${n}`} onPress={() => setEditing(n)} accessibilityLabel={`${i.title}. Endre`} style={{ borderColor: colors.primary, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text variant="headline" style={{ flex: 1 }}>
              {i.title}
            </Text>
            <Icon name="edit-2" size={16} color="textTertiary" />
          </View>
          <Text variant="footnote" color="textSecondary">
            {[costLine({ stayOre: i.stayOre ?? null, travelOre: i.travelOre ?? null, personOre: i.personOre ?? null }), i.url ? hostOf(i.url) : null].filter(Boolean).join(' · ') || 'Fra deg. Trykk for å legge til lenke og pris.'}
          </Text>
        </Card>
      ))}
      {trip.options.length ? (
        <Card style={{ gap: spacing.sm }}>
          <Text variant="footnote" color="textSecondary">
            Foreslått av de andre
          </Text>
          {trip.options.map((o) => (
            <View key={o.id}>
              <Text variant="callout">{o.title}</Text>
              <Text variant="caption" color="textSecondary">
                {[o.by ? `Fra ${o.by}` : null, costLine(o)].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}
      <Text variant="footnote" color="textSecondary">
        {trip.suggestUntil ? `Alle kan legge til flere fram til ${deadlineDay(trip.suggestUntil)}. Så stemmer dere.` : 'Alle kan legge til flere fram til dere stemmer.'} Du kan hoppe over dette.
      </Text>
      <SuggestionSheet
        value={editing != null ? (ideas[editing] ?? null) : null}
        heads={heads}
        onClose={() => setEditing(null)}
        onSave={(s) => {
          onChange(ideas.map((x, n) => (n === editing ? s : x)));
          setEditing(null);
        }}
        onRemove={() => {
          onChange(ideas.filter((_, n) => n !== editing));
          setEditing(null);
        }}
      />
    </View>
  );
}
