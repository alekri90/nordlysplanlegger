import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { StepHeader, TRIP_CREATE_STEPS } from '@/components/create/StepHeader';
import { CategoryFields, ProgramFields, SeatsFields } from '@/components/festival/PlanFields';
import { FestivalPicker } from '@/components/festival/FestivalPicker';
import { ProgramList, TablePrices } from '@/components/festival/PlanViews';
import { DaysPicker } from '@/components/trip/DaysPicker';
import { BottomBar, Button, Card, Chip, Icon, Input, PageTitle, Screen, ScreenScroll, Text } from '@/components/ui';
import { useFestivalCatalog } from '@/data/festivals';
import { formatDayMonth, formatShort, today } from '@/lib/dates';
import { dayName, dayTitle, MAX_FESTIVAL_DAYS, planProblem, withDays, type FestivalDay, type FestivalPlan, type FestivalPreset } from '@/lib/festival';
import { festivalDateNote, festivalPreset, festivalWhen } from '@/lib/festivalCatalog';
import { formatRange, namesText } from '@/lib/planning';
import { blankFestival, fromPreset, useCreateDraft, type FestivalDraft } from '@/state/createDraft';
import { spacing } from '@/theme';

/** A name that only says what it is («Festival»), so a ready-made one may put its own there. */
const plainName = (title: string, names: string[]) => {
  const t = title.trim().toLowerCase();
  return !t || 'festivalbord'.startsWith(t) || names.some((n) => n.toLowerCase().startsWith(t));
};

/** «Det skjer noe lør 26. jun, lør 3. jul og søn 4. jul. » */
const playing = (program: FestivalDay[]) => {
  const on = program.filter((d) => d.acts.length).map((d) => formatShort(d.date).toLowerCase());
  return on.length ? `Det skjer noe ${namesText(on)}. ` : '';
};

/**
 * «Festival», step 2: a ready-made one filled in for you, or your own with its days, tables and programme.
 * Nobody signs up for anything here: the tables are put out, day by day, once the friends have said when they can.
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
  const long = !!preset?.program.length && !preset.plan.days.length;
  const about = chosen && (long ? `${chosen.name} varer ${festivalWhen(chosen).toLowerCase()}. ${playing(preset.program)}Velg dagene som er aktuelle for dere, høyst ${MAX_FESTIVAL_DAYS} på rad.` : [festivalDateNote(chosen), !chosen.start ? 'Dagene kan ikke endres når planen er sendt, så vent gjerne til datoen er ute.' : chosen.unsure ? 'Sjekk datoen før du sender planen, for dagene kan ikke endres etterpå.' : null].filter(Boolean).join(' '));
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const tables = !f.plan.noTables;
  const set = (patch: Partial<FestivalDraft>) => draft.set({ festival: { ...f, ...patch } });
  const setPlan = (patch: Partial<FestivalPlan>) => set({ plan: { ...f.plan, ...patch } });
  const pre = f.pre ?? [];
  const dated = !!f.startDate && !!f.endDate;
  const missing = !dated ? 'Velg hvilke dager' : tables && planProblem(f.plan) ? 'Se over bordene' : null;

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
        <PageTitle title="Hvilken festival?" subtitle="Vennene sier hvilke dager de kan, og hvilken de helst vil." />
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
              {tables ? <TablePrices plan={f.plan} /> : null}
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
                <Text variant="headline">Hvilke dager?</Text>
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
              {tables ? (
                <Card style={{ gap: spacing.md }}>
                  <Text variant="headline">Bordene</Text>
                  <SeatsFields table={f.plan.table} onChange={(table) => setPlan({ table })} />
                  <Text variant="footnote" color="textSecondary">
                    Hva koster hele bordet? Du kan også fylle ut prisen når du legger ut bord.
                  </Text>
                  <CategoryFields categories={f.plan.categories} table={f.plan.table} onChange={(categories) => setPlan({ categories })} />
                </Card>
              ) : null}
              {dated ? (
                <Card style={{ gap: spacing.md }}>
                  <Text variant="headline">Hvem spiller?</Text>
                  <ProgramFields key={`${f.startDate}·${f.endDate}`} days={f.plan.days} onChange={(days) => setPlan({ days })} />
                </Card>
              ) : null}
            </View>
          )}

          <Card style={{ gap: spacing.md }}>
            <View style={{ gap: spacing.xs }}>
              <Text variant="headline">Bord?</Text>
              <Text variant="footnote" color="textSecondary">
                {tables ? 'De svarer om de vil ha plass ved et bord. Så legger du ut bord med pris og frist.' : 'Alle ordner vanlig billett selv. Ingen får spørsmål om bord.'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              <Chip label="Ja" selected={tables} onPress={() => (tables ? undefined : setTables(true))} accessibilityHint="Bord" />
              <Chip label="Nei, vanlig billett" selected={!tables} onPress={() => (tables ? setTables(false) : undefined)} accessibilityHint="Ikke bord" />
            </View>
            {tables && preset && !editing && !f.plan.categories.length ? <SeatsFields table={f.plan.table} onChange={(table) => setPlan({ table })} /> : null}
          </Card>

          {dated ? (
            <Card style={{ gap: spacing.md }}>
              <View style={{ gap: spacing.xs }}>
                <Text variant="headline">Vorspiel?</Text>
                <Text variant="footnote" color="textSecondary">
                  {f.plan.days.length > 1 ? 'Velg dagene dere møtes først. ' : ''}Sted og klokkeslett kan dere bestemme senere.
                </Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {f.plan.days.map((d) => (
                  <Chip key={d.date} icon="home" label={f.plan.days.length > 1 ? dayName(d.date) : 'Ja, vi møtes først'} selected={pre.includes(d.date)} onPress={() => set({ pre: pre.includes(d.date) ? pre.filter((x) => x !== d.date) : [...pre, d.date] })} accessibilityHint={`Vorspiel ${dayTitle(d.date)}`} />
                ))}
              </View>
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
