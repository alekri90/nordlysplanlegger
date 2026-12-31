import { useState } from 'react';
import { View } from 'react-native';

import { Chip, Input, Text } from '@/components/ui';
import { formatDayMonth } from '@/lib/dates';
import { allDaysLabel, categoryText, dayName, seatOre, type FestivalCategory, type FestivalPlan } from '@/lib/festival';
import type { TableKind } from '@/lib/festivalChoices';
import { krInText, parseKr } from '@/lib/price';
import { spacing } from '@/theme';

import { Note } from './Bits';

export const Chips = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{children}</View>;

/** One day, several, or one tap for all of them. */
export function DayChips({ days, picked, onChange }: { days: string[]; picked: string[]; onChange: (days: string[]) => void }) {
  const all = days.length > 1 && days.every((d) => picked.includes(d));
  return (
    <Chips>
      {days.map((d) => (
        <Chip key={d} label={`${dayName(d)} ${formatDayMonth(d)}`} selected={picked.includes(d)} onPress={() => onChange(days.filter((x) => (x === d) !== picked.includes(x)))} />
      ))}
      {days.length > 1 ? <Chip label={allDaysLabel(days)} selected={all} onPress={() => onChange(all ? [] : days)} /> : null}
    </Chips>
  );
}

/** Which kind of table, with what a seat costs. A price of one's own is for the whole table. */
export function KindFields({ categories, table, value, onChange, later }: { categories: FestivalCategory[]; table: FestivalPlan['table']; value: TableKind | null | undefined; onChange: (k: TableKind | null | undefined) => void; /** «Bestem senere» is an answer too. */ later?: boolean }) {
  const [own, setOwn] = useState(value ? value.name === null : !categories.length && !later);
  const [price, setPrice] = useState(value && value.name === null ? String(value.tableOre / 100) : '');
  const words = value ? categoryText({ name: '', tableOre: value.tableOre }, table) : null;
  const type = (text: string) => {
    setPrice(text);
    const tableOre = parseKr(text);
    onChange(tableOre ? { name: null, tableOre } : undefined);
  };
  return (
    <View style={{ gap: spacing.md }}>
      <Chips>
        {categories.map((c) => (
          <Chip
            key={c.name}
            label={`${c.name} · ${krInText(seatOre(c.tableOre, table.min))}`}
            selected={!own && value?.name === c.name}
            onPress={() => {
              setOwn(false);
              onChange({ name: c.name, tableOre: c.tableOre });
            }}
            accessibilityHint="Pris per person"
          />
        ))}
        {categories.length || later ? (
          <Chip
            label="Annen pris"
            selected={own}
            onPress={() => {
              setOwn(true);
              type(price);
            }}
          />
        ) : null}
        {later ? (
          <Chip
            label="Bestem senere"
            selected={!own && value === null}
            onPress={() => {
              setOwn(false);
              onChange(null);
            }}
          />
        ) : null}
      </Chips>
      {own ? <Input label="Pris for hele bordet" value={price} onChangeText={type} placeholder="F.eks. 24 000" keyboardType="number-pad" maxLength={9} accessibilityLabel="Pris for hele bordet i kroner" error={price.trim() && !value ? 'Skriv et tall' : undefined} /> : null}
      {words ? (
        <View>
          <Text variant="callout">{words.headline}</Text>
          <Note>{words.detail}</Note>
        </View>
      ) : null}
    </View>
  );
}
