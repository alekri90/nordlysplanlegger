import { View } from 'react-native';

import { Chip, Icon, ListRow, PressableScale, Segmented, Text, Toggle } from '@/components/ui';
import type { DeadlineAction } from '@/data/types';
import { deadlineChoices } from '@/lib/planning';
import { spacing, useColors } from '@/theme';

/**
 * «Svarfrist»: by when everyone should answer. The day before, those who haven't get a reminder;
 * at the deadline the best date is locked by itself — or the organizer is asked to decide.
 */
export function DeadlineSetting({ days, action, firstDate, current, onChange }: { days: number | null; action: DeadlineAction; firstDate: string | null; /** The deadline set now, in words. */ current?: string | null; onChange: (days: number | null, action: DeadlineAction) => void }) {
  const choices = deadlineChoices(firstDate);
  const on = days !== null || !!current;
  const disabled = !choices.length && !on;
  return (
    <View>
      <ListRow
        icon="clock"
        title="Svarfrist"
        subtitle={disabled ? 'For kort tid til første dato' : on ? 'Påminnelse dagen før til dem som ikke har svart' : (current ?? 'Ingen frist')}
        trailing={<Toggle value={on} onValueChange={(v) => !disabled && onChange(v ? (choices.find((c) => c.days === 3)?.days ?? choices[0]?.days ?? null) : null, action)} accessibilityLabel="Svarfrist" />}
      />
      {on ? (
        <View style={{ gap: spacing.md, marginTop: spacing.xs }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {choices.map((c) => (
              <Chip key={c.days} label={c.label} selected={days === c.days} onPress={() => onChange(c.days, action)} />
            ))}
          </View>
          <Text variant="footnote" color="textSecondary">
            Når fristen er ute:
          </Text>
          <Segmented<DeadlineAction>
            value={action}
            onChange={(a) => onChange(days, a)}
            items={[
              { id: 'lock', label: 'Lås beste dato' },
              { id: 'notify', label: 'Spør meg først' },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

const DEFAULT_MIN = 4;

/** «Blir noe av hvis minst N»: everyone hears it the moment enough have said yes. */
export function MinimumSetting({ value, onChange }: { value: number | null; onChange: (min: number | null) => void }) {
  const colors = useColors();
  const on = value != null;
  const step = (d: number) => onChange(Math.min(500, Math.max(2, (value ?? DEFAULT_MIN) + d)));
  return (
    <View>
      <ListRow
        icon="target"
        title="Blir noe av hvis minst …"
        subtitle={on ? 'Alle med appen får varsel når nok har sagt ja' : 'Uansett hvor mange'}
        trailing={<Toggle value={on} onValueChange={(v) => onChange(v ? DEFAULT_MIN : null)} accessibilityLabel="Minst antall deltagere" />}
      />
      {on ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingVertical: spacing.sm }}>
          <PressableScale onPress={() => step(-1)} accessibilityLabel="Færre" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="minus" size={18} />
          </PressableScale>
          <Text variant="title2" style={{ minWidth: 96, textAlign: 'center' }} accessibilityLabel={`Minst ${value}`}>
            {value} personer
          </Text>
          <PressableScale onPress={() => step(1)} accessibilityLabel="Flere" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="plus" size={18} />
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}
