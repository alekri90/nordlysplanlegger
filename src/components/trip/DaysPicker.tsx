import { useState } from 'react';
import { View } from 'react-native';

import { MonthCalendar, type DayState } from '@/components/calendar/MonthCalendar';
import { PressableScale, Text } from '@/components/ui';
import { addDays, addMonths, dateRange, formatLong, formatMedium, monthKey, today, weekday, WEEKDAYS_SHORT } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { nights, nightsText } from '@/lib/trip';
import { radius, spacing, useColors } from '@/theme';

export type Days = { from: string | null; to: string | null };

/** The longest a trip can be, as in the database. */
const MAX_DAYS = 90;

/** The first tap is the day out, the next one the day home (the same day too); a tap before the day out starts again. */
function tapped(d: Days, day: string): Days {
  if (!d.from || d.to || day < d.from) return { from: day, to: null };
  return { from: d.from, to: day };
}

/** «Lør 10. juli – lør 17. juli · 7 netter», or what is left to choose. */
export function DaysLine({ from, to }: Days) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm }}>
      <Text variant="headline">{from ? (to === from ? formatMedium(from) : to ? `${formatMedium(from)} – ${formatMedium(to).toLowerCase()}` : `Fra ${formatMedium(from).toLowerCase()}. Når drar du hjem?`) : 'Velg dagen dere drar'}</Text>
      {from && to ? (
        <Text variant="footnote" color="textSecondary">
          {to === from ? 'Dagstur' : nightsText(nights(from, to))}
        </Text>
      ) : null}
    </View>
  );
}

/** From and to in a calendar: for the one who decides the trip. */
export function DaysPicker({
  from,
  to,
  onChange,
  startMonth,
  maxDays = MAX_DAYS,
  festival,
  looking,
}: Days & {
  onChange: (d: Days) => void;
  startMonth?: string;
  /** How long after the first day the last one can be. */
  maxDays?: number;
  /** The days it lasts, instead of there and back. */
  festival?: boolean;
  /** In a sheet, to look for something: today is one of the days, and one day is enough. */
  looking?: boolean;
}) {
  const t = today();
  const [month, setMonth] = useState(from ? monthKey(from) : (startMonth ?? monthKey(t)));
  const state = (d: string): DayState => ((looking ? d < t : d <= t) || (from && !to && d > addDays(from, maxDays)) ? 'disabled' : d === from || d === to ? 'selected' : from && to && d > from && d < to ? 'candidate' : 'idle');
  return (
    <View style={{ gap: spacing.md }}>
      <MonthCalendar
        month={month}
        steady={looking}
        getState={state}
        onPressDay={(d) => onChange(tapped({ from, to }, d))}
        onPrev={month > monthKey(t) ? () => setMonth(addMonths(month, -1)) : undefined}
        onNext={() => setMonth(addMonths(month, 1))}
        dayHint={festival ? (from && !to ? 'Trykk for å velge siste dag' : 'Trykk for å velge første dag') : from && !to ? 'Trykk for å velge hjemreisen' : 'Trykk for å velge avreisen'}
      />
      {festival ? (
        <Text variant="headline">{!from ? 'Trykk på første og siste dag' : !to ? (looking ? `${formatMedium(from)}. Trykk på siste dag for å se flere.` : `Fra ${formatMedium(from).toLowerCase()}. Trykk på siste dag.`) : to === from ? formatMedium(from) : `${formatMedium(from)} – ${formatMedium(to).toLowerCase()}`}</Text>
      ) : (
        <DaysLine from={from} to={to} />
      )}
    </View>
  );
}

/** Some of the days of a trip that is decided: every day of it in rows, the first and the last stand out. */
export function DayStrip({ start, end, from, to, onChange }: { start: string; end: string } & Days & { onChange: (d: Days) => void }) {
  const colors = useColors();
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.xs }}>
        {dateRange(start, end).map((d) => {
          const edge = d === from || d === to;
          const inside = !!from && !!to && d > from && d < to;
          return (
            <PressableScale
              key={d}
              onPress={() => {
                haptics.light();
                onChange(tapped({ from, to }, d));
              }}
              scaleTo={0.94}
              accessibilityRole="button"
              accessibilityState={{ selected: edge || inside }}
              accessibilityLabel={`${formatLong(d)}${d === from ? ', dere kommer' : d === to ? ', dere drar' : inside ? ', dere er der' : ''}`}
              style={{ width: '12.5%', minWidth: 40, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: edge ? radius.md : 0, backgroundColor: edge ? colors.primary : inside ? colors.primarySoft : 'transparent' }}
            >
              <Text variant="caption" style={{ color: edge ? colors.textOnPrimary : inside ? colors.primaryOnSoft : colors.textSecondary }}>
                {WEEKDAYS_SHORT[weekday(d)]}
              </Text>
              <Text variant="headline" style={{ color: edge ? colors.textOnPrimary : inside ? colors.primaryOnSoft : colors.text }}>
                {Number(d.slice(8))}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      <DaysLine from={from} to={to} />
    </View>
  );
}
