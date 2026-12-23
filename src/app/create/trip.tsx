import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { StepHeader, TRIP_CREATE_STEPS } from '@/components/create/StepHeader';
import { DaysPicker } from '@/components/trip/DaysPicker';
import { LinkSheet } from '@/components/trip/LinkSheet';
import { WeekGrid } from '@/components/trip/WeekGrid';
import { BottomBar, Button, Card, Chip, Icon, Input, PageTitle, PressableScale, Screen, ScreenScroll, Text } from '@/components/ui';
import { today } from '@/lib/dates';
import { daysText, defaultWeeks, hostOf, seasons, TRIP_KINDS, tripYears, yearWeeks } from '@/lib/trip';
import { blankTrip, useCreateDraft, type TripDraft } from '@/state/createDraft';
import { spacing } from '@/theme';

const DEADLINES = [
  { days: 5, label: '5 dager' },
  { days: 10, label: '10 dager' },
  { days: 21, label: '3 uker' },
];

/**
 * «Ferie», step 2: for when, where and what kind, either it is decided or the group chooses. The guests are only asked
 * about what isn't decided. With all three decided it is «Jeg skal hit, bli med».
 */
export default function CreateTrip() {
  const t = today();
  const draft = useCreateDraft();
  const saved = draft.trip ?? blankTrip();
  // A plan kept on the phone for some days may hold weeks that have begun, or days that have been.
  const been = !!saved.startDate && saved.startDate < t;
  const trip = { ...saved, weeks: saved.weeks.filter((w) => w > t), ...(been && { startDate: null, endDate: null }) };
  const [adding, setAdding] = useState(false);
  const set = (patch: Partial<TripDraft>) => draft.set({ trip: { ...trip, ...patch } });

  // A year with no holidays left isn't worth asking about.
  const years = tripYears(t).filter((y) => defaultWeeks(y, t).length);
  const known = seasons(trip.year, t).flatMap((s) => s.weeks);
  // The whole year only when asked for, or when a week outside the holidays is already picked.
  const [wholeYear, setWholeYear] = useState(trip.weeks.some((w) => !known.includes(w)));
  const decided = !trip.whenOpen && !trip.whereOpen && !trip.whatOpen;
  const missing =
    trip.whenOpen && !trip.weeks.length
      ? 'Velg minst én uke'
      : !trip.whenOpen && !(trip.startDate && trip.endDate)
        ? 'Velg når dere drar'
        : !trip.whereOpen && !draft.placeName.trim()
          ? 'Skriv hvor dere skal'
          : !trip.whatOpen && !trip.kind
            ? 'Velg hva slags ferie'
            : null;

  return (
    <Screen>
      <StepHeader step={1} total={TRIP_CREATE_STEPS} />
      <ScreenScroll bottomInset={150}>
        <PageTitle title="Hva vet du allerede?" subtitle="Resten finner dere ut sammen. Vennene får bare spørsmål om det som ikke er bestemt." />
        <View style={{ gap: spacing.md }}>
          <Question title="Når" open={trip.whenOpen} onOpen={(whenOpen) => set({ whenOpen })}>
            {trip.whenOpen ? (
              <View style={{ gap: spacing.lg }}>
                {years.length > 1 ? (
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    {years.map((y) => (
                      <Chip key={y} label={String(y)} selected={trip.year === y} onPress={() => set({ year: y, weeks: defaultWeeks(y, t) })} />
                    ))}
                  </View>
                ) : null}
                <Text variant="footnote" color="textSecondary">
                  Dette er ukene de kan velge mellom. Trykk for å ta med eller ta bort.
                </Text>
                <WeekGrid weeks={wholeYear ? yearWeeks(trip.year, t) : known} marked={trip.weeks} mode="choose" onToggle={(w) => set({ weeks: trip.weeks.includes(w) ? trip.weeks.filter((x) => x !== w) : [...trip.weeks, w].sort() })} />
                <PressableScale onPress={() => setWholeYear(!wholeYear)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start', paddingVertical: spacing.xs }}>
                  <Text variant="footnote" color="primary">
                    {wholeYear ? 'Vis bare feriene' : 'Vis alle ukene i året'}
                  </Text>
                </PressableScale>
              </View>
            ) : (
              <DaysPicker from={trip.startDate} to={trip.endDate} onChange={(d) => set({ startDate: d.from, endDate: d.to })} />
            )}
          </Question>

          <Question title="Hvor" open={trip.whereOpen} onOpen={(whereOpen) => set({ whereOpen })}>
            {trip.whereOpen ? (
              <Text variant="footnote" color="textSecondary">
                Alle kan komme med forslag, med lenke og pris. Så stemmer dere.
              </Text>
            ) : (
              <View style={{ gap: spacing.sm }}>
                <Input value={draft.placeName} onChangeText={(placeName) => draft.set({ placeName })} placeholder="F.eks. Kreta" maxLength={80} accessibilityLabel="Hvor dere skal" />
                <Text variant="caption" color="textSecondary">
                  Skriv byen eller stedet, ikke adressen.
                </Text>
              </View>
            )}
          </Question>

          <Question title="Hva slags ferie" open={trip.whatOpen} onOpen={(whatOpen) => set({ whatOpen })}>
            {trip.whatOpen ? (
              <Text variant="footnote" color="textSecondary">
                Leie hus, charter, storby eller hytte? Vennene sier hva de har lyst på, og hva det kan koste.
              </Text>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {TRIP_KINDS.filter((k) => k.id !== 'other').map((k) => (
                  <Chip key={k.id} label={k.label} selected={trip.kind === k.id} onPress={() => set({ kind: k.id })} />
                ))}
                <Chip label="Annet" selected={trip.kind === 'other'} onPress={() => set({ kind: 'other' })} />
              </View>
            )}
          </Question>

          {!trip.whereOpen ? (
            <Card style={{ gap: spacing.md }}>
              <Text variant="headline">Har du bestilt noe?</Text>
              {trip.links.map((l, i) => (
                <View key={`${l.title}·${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                  <Icon name={l.kind === 'travel' ? 'send' : l.kind === 'stay' ? 'home' : 'link'} size={18} color="primary" />
                  <View style={{ flex: 1 }}>
                    <Text variant="callout">{l.title}</Text>
                    <Text variant="footnote" color="textSecondary">
                      {[l.note, l.url ? hostOf(l.url) : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <PressableScale onPress={() => set({ links: trip.links.filter((_, n) => n !== i) })} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Fjern ${l.title}`} style={{ padding: spacing.xs }}>
                    <Icon name="x" size={16} color="textTertiary" />
                  </PressableScale>
                </View>
              ))}
              <Text variant="footnote" color="textSecondary">
                Legg inn flyet eller stedet, så kan de andre bestille det samme.
              </Text>
              <Button title="Legg til en lenke" icon="plus" variant="secondary" size="md" onPress={() => setAdding(true)} />
            </Card>
          ) : null}

          {!decided ? (
            <Card style={{ gap: spacing.md }}>
              <Text variant="headline">Når må de ha svart?</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {DEADLINES.map((d) => (
                  <Chip key={d.days} label={d.label} selected={trip.suggestDays === d.days} onPress={() => set({ suggestDays: d.days })} />
                ))}
                <Chip label="Ingen frist" selected={trip.suggestDays === null} onPress={() => set({ suggestDays: null })} />
              </View>
              <Text variant="footnote" color="textSecondary">
                {trip.whereOpen
                  ? trip.suggestDays
                    ? 'Så starter avstemningen av seg selv. Du kan også starte den før.'
                    : 'Du starter avstemningen når forslagene er inne.'
                  : trip.suggestDays
                    ? 'Da får du beskjed om at du kan bestemme.'
                    : 'Du bestemmer når du er klar.'}
              </Text>
            </Card>
          ) : null}
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title={missing ?? (decided && trip.startDate ? `Fortsett · ${daysText(trip.startDate, trip.endDate)}` : 'Fortsett')} disabled={!!missing} onPress={() => router.push('/create/who')} />
      </BottomBar>
      <LinkSheet
        visible={adding}
        onClose={() => setAdding(false)}
        onSave={(l) => {
          set({ links: [...trip.links, l] });
          setAdding(false);
        }}
      />
    </Screen>
  );
}

/** One question, with who answers it: the group, or it is already decided. */
function Question({ title, open, onOpen, children }: { title: string; open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  return (
    <Card style={{ gap: spacing.md }}>
      <Text variant="headline">{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Chip label="Vi velger sammen" selected={open} onPress={() => onOpen(true)} accessibilityHint={title} />
        <Chip label="Det er bestemt" selected={!open} onPress={() => onOpen(false)} accessibilityHint={title} />
      </View>
      {children}
    </Card>
  );
}
