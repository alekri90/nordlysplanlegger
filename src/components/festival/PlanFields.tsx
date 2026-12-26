import { useState } from 'react';
import { View } from 'react-native';

import { StepButton } from '@/components/kit/CinemaJoin';
import { Button, Icon, Input, PressableScale, Text } from '@/components/ui';
import { actsText, categoryText, dayTitle, MAX_TABLE_SEATS, parseActs, type FestivalCategory, type FestivalDay, type FestivalPlan } from '@/lib/festival';
import { parseKr } from '@/lib/price';
import { spacing } from '@/theme';

/** A number with − and +: seats, tables. */
export function Stepper({ label, detail, value, min, max, onChange }: { label: string; detail?: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <View style={{ flex: 1 }}>
        <Text variant="callout">{label}</Text>
        {detail ? (
          <Text variant="footnote" color="textSecondary">
            {detail}
          </Text>
        ) : null}
      </View>
      <StepButton icon="minus" label={`${label}: én mindre`} disabled={value <= min} onPress={() => onChange(value - 1)} />
      <Text variant="headline" style={{ minWidth: 28, textAlign: 'center' }} accessibilityLabel={`${label}: ${value}`}>
        {value}
      </Text>
      <StepButton icon="plus" label={`${label}: én til`} disabled={value >= max} onPress={() => onChange(value + 1)} />
    </View>
  );
}

/** «Betaler for 8, plass til 10». */
export function SeatsFields({ table, onChange }: { table: FestivalPlan['table']; onChange: (t: FestivalPlan['table']) => void }) {
  return (
    <View style={{ gap: spacing.md }}>
      <Stepper label="Plasser i bordprisen" detail="Så mange betaler dere for uansett" value={table.min} min={1} max={MAX_TABLE_SEATS} onChange={(min) => onChange({ min, max: Math.max(min, table.max) })} />
      <Stepper label="Flest ved ett bord" detail={table.max > table.min ? `Dere kan fylle på med ${table.max - table.min} til` : 'Ingen ekstra plasser'} value={table.max} min={table.min} max={MAX_TABLE_SEATS} onChange={(max) => onChange({ ...table, max })} />
    </View>
  );
}

type Row = { id: number; name: string; price: string };

/** What a table costs, one line per kind. Lines without a price are left out. */
export function CategoryFields({ categories, table, onChange }: { categories: FestivalCategory[]; table: FestivalPlan['table']; onChange: (c: FestivalCategory[]) => void }) {
  const [rows, setRows] = useState<Row[]>(() => (categories.length ? categories : [{ name: '', tableOre: 0 }]).map((c, id) => ({ id, name: c.name, price: c.tableOre ? String(c.tableOre / 100) : '' })));
  const read = (r: Row): FestivalCategory | null => {
    const tableOre = parseKr(r.price);
    return tableOre ? { name: r.name.trim() || 'Bord', tableOre } : null;
  };
  const change = (next: Row[]) => {
    setRows(next);
    onChange(next.map(read).filter((c): c is FestivalCategory => !!c));
  };
  const set = (id: number, patch: Partial<Row>) => change(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  return (
    <View style={{ gap: spacing.md }}>
      {rows.map((r) => {
        const c = read(r);
        const words = c ? categoryText(c, table) : null;
        return (
          <View key={r.id} style={{ gap: spacing.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Input value={r.name} onChangeText={(name) => set(r.id, { name })} placeholder="Navn, f.eks. VIP" maxLength={40} containerStyle={{ flex: 1 }} accessibilityLabel="Navn på bordet" />
              <Input value={r.price} onChangeText={(price) => set(r.id, { price })} placeholder="Pris i kr" keyboardType="number-pad" maxLength={9} containerStyle={{ width: 116 }} accessibilityLabel="Pris for hele bordet i kroner" error={r.price.trim() && !c ? 'Skriv et tall' : undefined} />
              {rows.length > 1 ? (
                <PressableScale onPress={() => change(rows.filter((x) => x.id !== r.id))} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Fjern ${r.name.trim() || 'bordet'}`} style={{ padding: spacing.xs }}>
                  <Icon name="x" size={16} color="textTertiary" />
                </PressableScale>
              ) : null}
            </View>
            {words ? (
              <Text variant="footnote" color="textSecondary">
                {words.headline} · {words.detail}
              </Text>
            ) : null}
          </View>
        );
      })}
      {rows.length < 8 ? <Button title="Legg til en bordpris" icon="plus" variant="secondary" size="sm" onPress={() => setRows([...rows, { id: Math.max(...rows.map((r) => r.id)) + 1, name: '', price: '' }])} /> : null}
    </View>
  );
}

/** The programme, one act per line. What is typed stays as typed; it is read on every change. */
export function ProgramFields({ days, onChange }: { days: FestivalDay[]; onChange: (days: FestivalDay[]) => void }) {
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(days.map((d) => [d.date, actsText(d.acts)])));
  const [stages] = useState(() => [...new Set(days.flatMap((d) => d.acts.flatMap((a) => a.stage ?? [])))]);
  return (
    <View style={{ gap: spacing.md }}>
      {days.map((d) => (
        <Input
          key={d.date}
          label={dayTitle(d.date)}
          value={text[d.date] ?? ''}
          onChangeText={(value) => {
            setText({ ...text, [d.date]: value });
            onChange(days.map((x) => (x.date === d.date ? { ...x, acts: parseActs(value, stages) } : x)));
          }}
          placeholder={'21:30 Første artist\n23:15 Andre artist'}
          multiline
          style={{ minHeight: 120, paddingTop: spacing.md, paddingBottom: spacing.md, textAlignVertical: 'top' }}
          maxLength={3000}
        />
      ))}
      <Text variant="footnote" color="textSecondary">
        Én per linje. Skriv klokkeslettet først når du vet det.
      </Text>
    </View>
  );
}
