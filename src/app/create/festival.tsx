import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { StepHeader, TRIP_CREATE_STEPS } from '@/components/create/StepHeader';
import { CategoryFields, ProgramFields, SeatsFields } from '@/components/festival/PlanFields';
import { FestivalPicker } from '@/components/festival/FestivalPicker';
import { Chips, DayChips, KindFields, RulesFields } from '@/components/festival/ChoiceFields';
import { ProgramList } from '@/components/festival/PlanViews';
import { DaysPicker } from '@/components/trip/DaysPicker';
import { BottomBar, Button, Card, Chip, Icon, Input, PageTitle, Screen, ScreenScroll, Text } from '@/components/ui';
import { useFestivalCatalog } from '@/data/festivals';
import { formatDayMonth, today } from '@/lib/dates';
import { allDaysLabel, MAX_FESTIVAL_DAYS, planProblem, withDays, type FestivalPlan, type FestivalPreset } from '@/lib/festival';
import { festivalDaysNote, festivalPreset } from '@/lib/festivalCatalog';
import { festivalChoices, pickedKind, VOTE_CHOICES, VOTE_DAYS } from '@/lib/festivalChoices';
import { deadlineFor, formatDeadline, formatRange } from '@/lib/planning';
import { blankFestival, fromPreset, useCreateDraft, type FestivalDraft } from '@/state/createDraft';
import { spacing } from '@/theme';

/** A name that only says what it is («Festival»), so a ready-made one may put its own there. */
const plainName = (title: string, names: string[]) => {
  const t = title.trim().toLowerCase();
  return !t || 'festivalbord'.startsWith(t) || names.some((n) => n.toLowerCase().startsWith(t));
};

/**
 * «Festival», step 2: a ready-made one filled in for you, or your own with its days, tables and programme. Then what the
 * plan starts with: a vote over the days or the days themselves, the kind of table (so everyone knows the price), a vorspiel.
 */
export default function CreateFestival() {
  const t = today();
  const draft = useCreateDraft();
  const { festivals } = useFestivalCatalog();
  const names = festivals.map((x) => `${x.name} ${x.year}`);
  const saved = draft.festival ?? blankFestival();
  // A plan kept on the phone for some days may be about a festival that has been.
  const f = saved.endDate && saved.endDate < t ? blankFestival() : saved;
  const chosen = festivals.find((x) => x.id === f.presetId) ?? null;
  const preset = chosen && festivalPreset(chosen);
  const about = chosen && festivalDaysNote(chosen);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const tables = !f.plan.noTables;
  const set = (patch: Partial<FestivalDraft>) => draft.set({ festival: { ...f, ...patch } });
  const setPlan = (patch: Partial<FestivalPlan>) => set({ plan: { ...f.plan, ...patch } });
  const dated = !!f.startDate && !!f.endDate;
  const days = f.plan.days.map((d) => d.date);
  // Nothing is known about its tables: they are filled in here, as for one of your own.
  const own = !preset || editing || !preset.plan.categories.length;
  const kind = pickedKind(f);
  const choices = festivalChoices(f);
  const decided = choices.decided;
  const voteDays = f.voteDays === undefined ? VOTE_DAYS : f.voteDays;
  const voteBy = VOTE_CHOICES.map((x) => ({ ...x, at: deadlineFor(x.days, f.startDate) })).filter((x, i, all) => x.at && all.findIndex((y) => y.at === x.at) === i);
  const missing = !dated ? 'Velg hvilke dager festivalen er' : tables && planProblem(f.plan) ? 'Se over bordene' : tables && kind === undefined ? 'Velg hva slags bord' : null;

  const pick = (p: FestivalPreset | null) => {
    setEditing(false);
    if (p) return draft.set({ ...fromPreset(p), ...(plainName(draft.title, names) && { title: p.title }) });
    draft.set({ festival: blankFestival(), placeName: '', startTime: null, timeHint: 'any', ...(names.includes(draft.title.trim()) && { title: 'Festival' }) });
  };
  const setTables = (yes: boolean) => {
    const { noTables: _, ...plan } = f.plan;
    set({ plan: yes ? plan : { ...plan, noTables: true } });
  };

  return (
    <Screen>
      <StepHeader step={1} total={TRIP_CREATE_STEPS} />
      <ScreenScroll bottomInset={150}>
        <PageTitle title="Hvilken festival?" subtitle="Velg en, så er dager, program og priser fylt ut." />
        <View style={{ gap: spacing.md }}>
          {festivals.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {preset ? <Chip label={preset.title} selected /> : null}
              <Chip label={preset ? 'Velg en annen' : 'Velg festival på Sørlandet'} icon="list" onPress={() => setPicking(true)} accessibilityHint="Dager, program og priser fylles ut" />
              <Chip label="Fyll ut selv" selected={!preset} onPress={() => (preset ? pick(null) : undefined)} />
            </View>
          ) : null}
          {preset && about ? (
            <Text variant="footnote" color="textSecondary">
              {about}
            </Text>
          ) : null}

          {preset && dated && !editing ? (
            <Card style={{ gap: spacing.lg }}>
              <View style={{ gap: spacing.sm }}>
                <Fact icon="calendar" text={`${formatRange(f.startDate!, f.endDate!)}${draft.startTime ? `, fra kl. ${draft.startTime}` : ''}`} />
                {draft.placeName ? <Fact icon="map-pin" text={draft.placeName} /> : null}
                {tables && f.plan.categories.length ? <Fact icon="users" text={`Bord for ${f.plan.table.min}${f.plan.table.max > f.plan.table.min ? `, med plass til ${f.plan.table.max}` : ''}`} /> : null}
              </View>
              <ProgramList days={f.plan.days} />
              {f.plan.checked ? (
                <Text variant="footnote" color="textSecondary">
                  Foreløpig. Sjekket {formatDayMonth(f.plan.checked)} {f.plan.checked.slice(0, 4)}, så se over dato og pris når dere bestiller.
                </Text>
              ) : null}
              <Button title="Endre" icon="edit-2" variant="secondary" size="md" onPress={() => setEditing(true)} />
            </Card>
          ) : (
            <View key={f.presetId ?? 'own'} style={{ gap: spacing.md }}>
              <Card style={{ gap: spacing.md }}>
                <Text variant="headline">Når er festivalen?</Text>
                <DaysPicker
                  from={f.startDate}
                  to={f.endDate}
                  festival
                  startMonth={preset?.month}
                  maxDays={MAX_FESTIVAL_DAYS - 1}
                  onChange={(d) => set({ startDate: d.from, endDate: d.to, ...(d.from && d.to && { plan: withDays(f.plan, d.from, d.to, preset?.program) }) })}
                />
              </Card>
              <Card style={{ gap: spacing.md }}>
                <Text variant="headline">Hvor?</Text>
                <Input value={draft.placeName} onChangeText={(placeName) => draft.set({ placeName })} placeholder="F.eks. Odderøya, Kristiansand" maxLength={80} accessibilityLabel="Hvor festivalen er" />
              </Card>
              {dated ? (
                <Card style={{ gap: spacing.md }}>
                  <Text variant="headline">Hvem spiller?</Text>
                  <ProgramFields key={`${f.startDate}·${f.endDate}`} days={f.plan.days} onChange={(days) => setPlan({ days })} />
                </Card>
              ) : null}
            </View>
          )}

          {dated && days.length > 1 ? (
            <Card style={{ gap: spacing.md }}>
              <View style={{ gap: spacing.xs }}>
                <Text variant="headline">Hvilke dager skal dere?</Text>
                <Text variant="footnote" color="textSecondary">
                  {decided ? 'Alle får vite at det er disse dagene.' : `Gjengen velger dagene de vil: én, flere eller ${allDaysLabel(days).toLowerCase()}.`}
                </Text>
              </View>
              <Chips>
                <Chip icon="bar-chart-2" label="Gjengen stemmer" selected={!decided} onPress={() => set({ decided: null })} />
              </Chips>
              <DayChips days={days} picked={decided ?? []} onChange={(x) => set({ decided: x.length ? x : null })} />
              {!decided ? (
                <View style={{ gap: spacing.sm }}>
                  <Text variant="callout">Når må de ha stemt?</Text>
                  <Chips>
                    {voteBy.map((x) => (
                      <Chip key={x.days} label={x.label} selected={voteDays === x.days} onPress={() => set({ voteDays: x.days })} accessibilityHint="Frist for å stemme på dager" />
                    ))}
                    <Chip label="Ingen frist" selected={voteDays === null} onPress={() => set({ voteDays: null })} accessibilityHint="Du velger dag når du vil" />
                  </Chips>
                  <Text variant="footnote" color="textSecondary">
                    {choices.voteUntil ? `${formatDeadline(choices.voteUntil).replace(/^./, (x) => x.toUpperCase())} velges dagene de fleste vil, og alle får beskjed. Du kan også velge før.` : 'Du velger dag når du ser hva de har svart.'}
                  </Text>
                </View>
              ) : null}
            </Card>
          ) : null}

          <Card style={{ gap: spacing.lg }}>
            <View style={{ gap: spacing.md }}>
              <View style={{ gap: spacing.xs }}>
                <Text variant="headline">Bord?</Text>
                <Text variant="footnote" color="textSecondary">
                  {!tables ? 'Alle ordner vanlig billett selv. Ingen får spørsmål om bord.' : decided ? 'Velg hva slags bord, så kan de melde seg på med en gang.' : 'Velg hva slags bord, så vet alle prisen. De kan melde seg på når dagen er bestemt.'}
                </Text>
              </View>
              <Chips>
                <Chip label="Ja" selected={tables} onPress={() => (tables ? undefined : setTables(true))} accessibilityHint="Bord" />
                <Chip label="Nei, vanlig billett" selected={!tables} onPress={() => (tables ? setTables(false) : undefined)} accessibilityHint="Ikke bord" />
              </Chips>
            </View>
            {tables && own ? (
              <View key={f.presetId ?? 'own'} style={{ gap: spacing.md }}>
                <SeatsFields table={f.plan.table} onChange={(table) => setPlan({ table })} />
                <Text variant="footnote" color="textSecondary">
                  Hva koster hele bordet? Vet du det ikke ennå, kan du fylle det ut senere.
                </Text>
                <CategoryFields categories={f.plan.categories} table={f.plan.table} onChange={(categories) => setPlan({ categories })} />
              </View>
            ) : null}
            {tables && f.plan.categories.length > (own ? 1 : 0) ? (
              <View style={{ gap: spacing.sm }}>
                <Text variant="callout">{own ? 'Hvilket bord tar dere?' : 'Hva slags bord? Prisen er per person.'}</Text>
                <KindFields key={f.presetId ?? 'own'} categories={f.plan.categories} table={f.plan.table} value={kind} onChange={(x) => set({ kind: x })} later />
              </View>
            ) : null}
            {tables && kind ? <RulesFields value={choices} onChange={(patch) => set(patch)} /> : null}
          </Card>

          {dated ? (
            <Card style={{ gap: spacing.md }}>
              <View style={{ gap: spacing.xs }}>
                <Text variant="headline">Vorspiel?</Text>
                <Text variant="footnote" color="textSecondary">
                  {days.length > 1 ? 'Følger dagene dere velger. ' : ''}Sted og klokkeslett kan dere bestemme senere.
                </Text>
              </View>
              <Chips>
                <Chip icon="home" label="Ja, vi møtes først" selected={!!f.vorspiel} onPress={() => set({ vorspiel: true })} accessibilityHint="Vorspiel" />
                <Chip label="Nei" selected={!f.vorspiel} onPress={() => set({ vorspiel: false })} accessibilityHint="Ikke vorspiel" />
              </Chips>
            </Card>
          ) : null}
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title={missing ?? `Fortsett · ${formatRange(f.startDate!, f.endDate!)}`} disabled={!!missing} onPress={() => router.push('/create/who')} />
      </BottomBar>
      <FestivalPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(x) => {
          setPicking(false);
          pick(festivalPreset(x));
        }}
      />
    </Screen>
  );
}

function Fact({ icon, text }: { icon: 'calendar' | 'map-pin' | 'users'; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Icon name={icon} size={16} color="primary" />
      <Text variant="callout" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}
