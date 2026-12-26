import { useState } from 'react';
import { View } from 'react-native';

import { Chip, Input, Text } from '@/components/ui';
import type { FestivalChoices } from '@/data/types';
import { formatDayMonth } from '@/lib/dates';
import { allDaysLabel, categoryText, dayName, SIGNUP_CHOICES, seatOre, type FestivalCategory, type FestivalPlan } from '@/lib/festival';
import { tableRules, type TableKind } from '@/lib/festivalChoices';
import { krInText, parseKr } from '@/lib/price';
import { spacing } from '@/theme';

import { Link, Note } from './Bits';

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

type Rules = Pick<FestivalChoices, 'maxTables' | 'signupDays' | 'collectEarly'>;

/** How many tables, how long people have, and when the money is collected: said in a line, and changed only by those who want to. */
export function RulesFields({ value, onChange, open: start = false }: { value: Rules; onChange: (patch: Partial<Rules>) => void; open?: boolean }) {
  const [open, setOpen] = useState(start);
  if (!open)
    return (
      <View style={{ gap: spacing.xs }}>
        <Note>{tableRules(value)}</Note>
        <View style={{ alignSelf: 'flex-start' }}>
          <Link label="Endre" hint="Endre antall bord, frist og når pengene kreves inn" onPress={() => setOpen(true)} />
        </View>
      </View>
    );
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.sm }}>
        <Text variant="callout">Hvor mange bord?</Text>
        <Chips>
          <Chip label="Så mange vi fyller" selected={value.maxTables === null} onPress={() => onChange({ maxTables: null })} accessibilityHint="Antall bord følger påmeldingen" />
          {[1, 2, 3, 4].map((n) => (
            <Chip key={n} label={`Høyst ${n}`} selected={value.maxTables === n} onPress={() => onChange({ maxTables: n })} accessibilityHint="Antall bord" />
          ))}
        </Chips>
        <Note>{value.maxTables ? 'Blir dere flere, kommer resten på venteliste.' : 'Jo flere som melder seg på, jo flere bord blir det.'}</Note>
      </View>
      <View style={{ gap: spacing.sm }}>
        <Text variant="callout">Hvor lenge kan de melde seg på?</Text>
        <Chips>
          {SIGNUP_CHOICES.map((c) => (
            <Chip key={c.days} label={c.label} selected={value.signupDays === c.days} onPress={() => onChange({ signupDays: c.days })} accessibilityHint="Frist for å melde seg på bord" />
          ))}
        </Chips>
        <Note>Regnes fra bordene legges ut. Bord kan bli utsolgt, så ikke vent for lenge.</Note>
      </View>
      <View style={{ gap: spacing.sm }}>
        <Text variant="callout">Når kreves pengene inn?</Text>
        <Chips>
          <Chip label="Når et bord er fullt" selected={value.collectEarly} onPress={() => onChange({ collectEarly: true })} accessibilityHint="Pengene kreves inn tidlig" />
          <Chip label="Når jeg har bestilt" selected={!value.collectEarly} onPress={() => onChange({ collectEarly: false })} accessibilityHint="Pengene kreves inn etter bestillingen" />
        </Chips>
        <Note>{value.collectEarly ? 'Da har du pengene før du betaler for bordet. Appen sender krav og minner dem på det.' : 'Da legger du ut for bordet først. Appen sender krav og minner dem på det.'}</Note>
      </View>
    </View>
  );
}
