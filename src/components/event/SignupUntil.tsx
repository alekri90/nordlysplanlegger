import { useState } from 'react';
import { View } from 'react-native';

import { MonthCalendar } from '@/components/calendar/MonthCalendar';
import { Chip, Text } from '@/components/ui';
import { addMonths, formatMedium, monthKey, today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { signupChoices } from '@/lib/signupUntil';
import { spacing } from '@/theme';

/** «Siste dag å melde seg på»: the usual ones, a day of one's own, or none. The same in the making of a plan and behind its gear. */
export function SignupUntil({ date, value, onChange }: { /** The day of the party. */ date: string; value: string | null; onChange: (until: string | null) => void }) {
  const [month, setMonth] = useState<string | null>(null);
  const now = today();
  const choices = signupChoices(date, now);
  const own = !!value && !choices.some((c) => c.until === value);
  const pick = (until: string | null) => {
    haptics.light();
    setMonth(null);
    onChange(until);
  };
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: 2 }}>
        <Text variant="headline">Siste dag å melde seg på</Text>
        <Text variant="footnote" color="textSecondary">
          {value ? `${formatMedium(value)}. De som ikke har svart, får en påminnelse dagen før.` : 'Ingen frist: gjestene kan svare helt til festen.'}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {choices.map((c) => (
          <Chip key={c.until} label={c.label} selected={value === c.until} onPress={() => pick(c.until)} />
        ))}
        <Chip label={own ? formatMedium(value) : 'Velg dag'} icon="calendar" selected={own} onPress={() => setMonth(month ? null : monthKey(value ?? now))} />
        <Chip label="Ingen frist" selected={!value} onPress={() => pick(null)} />
      </View>
      {month ? (
        <MonthCalendar
          month={month}
          getState={(day) => (day === value ? 'selected' : day >= now && day <= date ? 'idle' : 'disabled')}
          onPressDay={pick}
          onPrev={month > monthKey(now) ? () => setMonth(addMonths(month, -1)) : undefined}
          onNext={month < monthKey(date) ? () => setMonth(addMonths(month, 1)) : undefined}
        />
      ) : null}
    </View>
  );
}
