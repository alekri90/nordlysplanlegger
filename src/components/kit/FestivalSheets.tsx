import { useState } from 'react';
import { View } from 'react-native';

import { CategoryFields, ProgramFields, SeatsFields } from '@/components/festival/PlanFields';
import { KindFields } from '@/components/festival/ChoiceFields';
import { Button, Chip, Text } from '@/components/ui';
import type { FestivalTableChoice, FestivalPlan } from '@/lib/festival';
import { kindOf, nextChoice, type TableKind } from '@/lib/festivalChoices';
import { spacing } from '@/theme';

/** Which kind of table it will be, so that everyone knows what it costs before they answer. Chosen again when it is sent out. */
export function TableForm({ now, plan, loading, onSave }: { now: FestivalTableChoice | null; plan: FestivalPlan; loading: boolean; onSave: (table: FestivalTableChoice | null) => void }) {
  const [kind, setKind] = useState<TableKind | null | undefined>(() => (now ? kindOf(now, plan.categories) : plan.categories.length === 1 ? plan.categories[0] : null));
  const [table, setTable] = useState(now ? { min: now.seatsMin, max: now.seatsMax } : plan.table);
  return (
    <View style={{ gap: spacing.xl }}>
      <View style={{ gap: spacing.md }}>
        <Text variant="footnote" color="textSecondary">
          Prisen er per person.
        </Text>
        <KindFields categories={plan.categories} table={table} value={kind} onChange={setKind} later />
      </View>
      {kind ? <SeatsFields table={table} onChange={setTable} /> : null}
      <Button variant="ink" title={kind === undefined ? 'Skriv hva bordet koster' : 'Lagre'} disabled={kind === undefined} loading={loading} onPress={() => onSave(nextChoice(now, plan.categories, kind, table))} />
    </View>
  );
}

/** The organizer changes who plays, and what the tables cost. */
export function PlanForm({ plan, loading, onSave }: { plan: FestivalPlan; loading: boolean; onSave: (plan: FestivalPlan) => void }) {
  const [next, setNext] = useState(plan);
  return (
    <View style={{ gap: spacing.xl }}>
      <ProgramFields days={next.days} onChange={(days) => setNext((p) => ({ ...p, days }))} />
      <View style={{ gap: spacing.md }}>
        <Text variant="headline">Bord til alle?</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Chip label="Ja" selected={!next.noTables} onPress={() => setNext(({ noTables: _, ...p }) => p)} accessibilityHint="Bord" />
          <Chip label="Nei, vanlig billett" selected={!!next.noTables} onPress={() => setNext((p) => ({ ...p, noTables: true }))} accessibilityHint="Ikke bord" />
        </View>
      </View>
      {next.noTables ? null : (
        <View style={{ gap: spacing.md }}>
          <Text variant="headline">Bordpriser</Text>
          <CategoryFields categories={next.categories} table={next.table} onChange={(categories) => setNext((p) => ({ ...p, categories }))} />
          <Text variant="footnote" color="textSecondary">
            Har du allerede sendt ut påmeldingen, gjelder prisen der.
          </Text>
        </View>
      )}
      <Button variant="ink" title="Lagre" loading={loading} onPress={() => onSave(next)} />
    </View>
  );
}
