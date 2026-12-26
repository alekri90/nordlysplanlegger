import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { StepHeader, TRIP_CREATE_STEPS } from '@/components/create/StepHeader';
import { CategoryFields, ProgramFields, SeatsFields } from '@/components/festival/PlanFields';
import { ProgramList, TablePrices } from '@/components/festival/PlanViews';
import { DaysPicker } from '@/components/trip/DaysPicker';
import { BottomBar, Button, Card, Chip, Icon, Input, PageTitle, Screen, ScreenScroll, Text } from '@/components/ui';
import { formatDayMonth, today } from '@/lib/dates';
import { dayName, dayTitle, MAX_FESTIVAL_DAYS, planProblem, upcomingPresets, withDays, type FestivalPlan, type FestivalPreset } from '@/lib/festival';
import { formatRange } from '@/lib/planning';
import { blankFestival, fromPreset, useCreateDraft, type FestivalDraft } from '@/state/createDraft';
import { spacing } from '@/theme';

/** A name that only says what it is («Festival»), so a ready-made one may put its own there. */
const plainName = (title: string, presets: FestivalPreset[]) => {
  const t = title.trim().toLowerCase();
  return !t || 'festivalbord'.startsWith(t) || presets.some((p) => p.title.toLowerCase().startsWith(t));
};

/**
 * «Festival», step 2: a ready-made one filled in for you, or your own with its days, tables and programme.
 * Nobody signs up for anything here: the tables are put out, day by day, once the friends have said when they can.
 */
export default function CreateFestival() {
  const t = today();
  const draft = useCreateDraft();
  const presets = upcomingPresets(t);
  const saved = draft.festival ?? blankFestival();
  // A plan kept on the phone for some days may be about a festival that has been.
  const f = saved.endDate && saved.endDate < t ? blankFestival() : saved;
  const preset = presets.find((p) => p.id === f.presetId) ?? null;
  const [editing, setEditing] = useState(false);
  const own = !preset;
  const set = (patch: Partial<FestivalDraft>) => draft.set({ festival: { ...f, ...patch } });
  const setPlan = (patch: Partial<FestivalPlan>) => set({ plan: { ...f.plan, ...patch } });
  const pre = f.pre ?? [];
  const dated = !!f.startDate && !!f.endDate;
  const missing = !dated ? 'Velg hvilke dager' : planProblem(f.plan) ? 'Se over bordene' : null;

  const pick = (p: FestivalPreset | null) => {
    setEditing(false);
    if (p) return draft.set({ ...fromPreset(p), ...(plainName(draft.title, presets) && { title: p.title }) });
    draft.set({ festival: blankFestival(), placeName: '', startTime: null, timeHint: 'any', ...(presets.some((x) => x.title === draft.title.trim()) && { title: 'Festival' }) });
  };

  return (
    <Screen>
      <StepHeader step={1} total={TRIP_CREATE_STEPS} />
      <ScreenScroll bottomInset={150}>
        <PageTitle title="Hvilken festival?" subtitle="Vennene sier hvilke dager de kan, og hvilken de helst vil. Så legger du ut bord." />
        <View style={{ gap: spacing.md }}>
          {presets.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {presets.map((p) => (
                <Chip key={p.id} label={p.title} selected={f.presetId === p.id} onPress={() => pick(p)} accessibilityHint="Dager, bord og program er fylt ut" />
              ))}
              <Chip label="En annen festival" selected={own} onPress={() => pick(null)} />
            </View>
          ) : null}

          {preset && !editing ? (
            <Card style={{ gap: spacing.lg }}>
              <View style={{ gap: spacing.sm }}>
                <Fact icon="calendar" text={`${formatRange(f.startDate!, f.endDate!)}${draft.startTime ? `, fra kl. ${draft.startTime}` : ''}`} />
                {draft.placeName ? <Fact icon="map-pin" text={draft.placeName} /> : null}
                <Fact icon="users" text={`Bord for ${f.plan.table.min}, med plass til ${f.plan.table.max}`} />
              </View>
              <TablePrices plan={f.plan} />
              <ProgramList days={f.plan.days} />
              {f.plan.checked ? (
                <Text variant="footnote" color="textSecondary">
                  Hentet {formatDayMonth(f.plan.checked)} {f.plan.checked.slice(0, 4)}. Sjekk prisen når du bestiller.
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
                  maxDays={MAX_FESTIVAL_DAYS - 1}
                  onChange={(d) => set({ startDate: d.from, endDate: d.to, ...(d.from && d.to && { plan: withDays(f.plan, d.from, d.to) }) })}
                />
              </Card>
              <Card style={{ gap: spacing.md }}>
                <Text variant="headline">Hvor?</Text>
                <Input value={draft.placeName} onChangeText={(placeName) => draft.set({ placeName })} placeholder="F.eks. Odderøya, Kristiansand" maxLength={80} accessibilityLabel="Hvor festivalen er" />
              </Card>
              <Card style={{ gap: spacing.md }}>
                <Text variant="headline">Bord</Text>
                <SeatsFields table={f.plan.table} onChange={(table) => setPlan({ table })} />
                <Text variant="footnote" color="textSecondary">
                  Hva koster hele bordet? Du kan også fylle ut prisen når du legger ut bord.
                </Text>
                <CategoryFields categories={f.plan.categories} table={f.plan.table} onChange={(categories) => setPlan({ categories })} />
              </Card>
              {dated ? (
                <Card style={{ gap: spacing.md }}>
                  <Text variant="headline">Hvem spiller?</Text>
                  <ProgramFields key={`${f.startDate}·${f.endDate}`} days={f.plan.days} onChange={(days) => setPlan({ days })} />
                </Card>
              ) : null}
            </View>
          )}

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
