import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { Chip, ListRow, Text, Toggle } from '@/components/ui';
import { addDays, formatShort } from '@/lib/dates';
import { formatRange, parseTime } from '@/lib/planning';
import { fonts, radius, spacing, useColors } from '@/theme';

const LENGTHS = [
  { days: 1, label: 'Én dag' },
  { days: 2, label: '2 dager' },
  { days: 3, label: 'Helg · 3 dager' },
  { days: 7, label: 'En uke' },
];

/**
 * How long each date option lasts (a weekend, a cabin trip) and, when one day differs, its own
 * time («lørdag kl. 12, de andre kl. 18»).
 */
export function OptionDetailsEditor({ dates, days, times, onChange }: { dates: string[]; days: number; times: Record<string, string>; onChange: (patch: { optionDays?: number; optionTimes?: Record<string, string> }) => void }) {
  const [perDay, setPerDay] = useState(Object.keys(times).length > 0);
  const sorted = [...dates].sort();
  return (
    <View style={{ gap: spacing.md }}>
      <Text variant="title3">Hvor lenge?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {LENGTHS.map((l) => (
          <Chip key={l.days} label={l.label} selected={days === l.days} onPress={() => onChange({ optionDays: l.days })} />
        ))}
      </View>
      {days > 1 && sorted[0] ? (
        <Text variant="footnote" color="textSecondary">
          Hver dag du velger er første dag, f.eks. {formatRange(sorted[0], addDays(sorted[0], days - 1))}.
        </Text>
      ) : null}
      {sorted.length > 1 && days === 1 ? (
        <View>
          <ListRow
            icon="clock"
            title="Egen tid per dag"
            subtitle={perDay ? 'Tomt felt: samme tid som de andre' : 'F.eks. lørdag kl. 12, ellers kl. 18'}
            trailing={
              <Toggle
                value={perDay}
                onValueChange={(v) => {
                  setPerDay(v);
                  if (!v) onChange({ optionTimes: {} });
                }}
                accessibilityLabel="Egen tid per dag"
              />
            }
          />
          {perDay ? (
            <View style={{ gap: spacing.xs, marginTop: spacing.xs }}>
              {sorted.map((d) => (
                <TimeRow key={d} date={d} value={times[d] ?? ''} onChange={(t) => onChange({ optionTimes: t ? { ...times, [d]: t } : Object.fromEntries(Object.entries(times).filter(([k]) => k !== d)) })} />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function TimeRow({ date, value, onChange }: { date: string; value: string; onChange: (time: string | null) => void }) {
  const colors = useColors();
  const [text, setText] = useState(value);
  const bad = !!text.trim() && !parseTime(text);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}>
      <Text variant="callout">{formatShort(date)}</Text>
      <TextInput
        value={text}
        onChangeText={(t) => setText(t.slice(0, 5))}
        onEndEditing={() => {
          const t = parseTime(text);
          setText(t ?? (text.trim() ? text : ''));
          onChange(t);
        }}
        onBlur={() => {
          const t = parseTime(text);
          if (t) setText(t);
          onChange(t);
        }}
        placeholder="kl."
        placeholderTextColor={colors.textTertiary}
        keyboardType="numbers-and-punctuation"
        accessibilityLabel={`Tid ${formatShort(date)}`}
        style={{
          width: 88,
          height: 40,
          borderRadius: radius.sm,
          borderWidth: 1,
          borderColor: bad ? colors.danger : colors.border,
          backgroundColor: colors.surface,
          color: colors.text,
          textAlign: 'center',
          fontFamily: fonts.semibold,
          fontSize: 15,
        }}
      />
    </View>
  );
}
