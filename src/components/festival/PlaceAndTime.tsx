import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { DaysPicker, type Days } from '@/components/trip/DaysPicker';
import { Button, Chip, Sheet, Text } from '@/components/ui';
import { ANY_TIME, isAnyTime, monthLabel, periodLabel, placesLabel, type Period } from '@/lib/happenings';
import { HAS_MOUSE } from '@/lib/pointer';
import { gutter, spacing } from '@/theme';

import { Link } from './Bits';
import { Chips } from './ChoiceFields';

/** Where and when to look, then what the page itself can be narrowed by. */
export function PlaceAndTime({
  towns,
  areas = [],
  town,
  onTown,
  months = [],
  period = ANY_TIME,
  onPeriod,
  hits,
  children,
}: {
  /** Everywhere there is something. */
  towns: { town: string; count: number }[];
  /** Parts of a town, to choose instead of all of it. */
  areas?: { area: string; count: number }[];
  town: string[];
  onTown: (towns: string[]) => void;
  months?: string[];
  period?: Period;
  /** Without it there is nothing to choose a time for: only where. */
  onPeriod?: (p: Period) => void;
  /** How many there are with what is chosen. */
  hits: number;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState<'place' | 'time' | null>(null);
  // Keeps what it shows while it closes.
  const [last, setLast] = useState<'place' | 'time'>('place');
  const show = (what: 'place' | 'time') => {
    setLast(what);
    setOpen(what);
  };
  const [byDay, setByDay] = useState(!!period.from);
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} style={{ marginHorizontal: -gutter, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: gutter, gap: spacing.sm }} keyboardShouldPersistTaps="handled">
        <Chip label={placesLabel(town)} icon="map-pin" selected={!!town.length} onPress={() => show('place')} accessibilityHint="Velg hvilke steder du vil se" />
        {onPeriod ? <Chip label={periodLabel(period, months)} icon="calendar" selected={!isAnyTime(period)} onPress={() => show('time')} accessibilityHint="Velg når" /> : null}
        {children}
      </ScrollView>
      <Sheet visible={!!open} onClose={() => setOpen(null)} scroll title={last === 'place' ? 'Hvor?' : 'Når?'} subtitle={last === 'place' ? 'Velg ett sted eller flere.' : byDay ? undefined : 'Velg én måned eller flere.'}>
        <View style={{ gap: spacing.lg }}>
          {last === 'place' ? (
            <>
              <Chips>
                {towns.map((x) => (
                  <Chip key={x.town} label={`${x.town} (${x.count})`} selected={town.includes(x.town)} onPress={() => onTown(toggle(town, x.town))} />
                ))}
              </Chips>
              {areas.length ? (
                <View style={{ gap: spacing.sm }}>
                  <Text variant="headline">Bare en del av byen</Text>
                  <Chips>
                    {areas.map((x) => (
                      <Chip key={x.area} label={`${x.area} (${x.count})`} selected={town.includes(x.area)} onPress={() => onTown(toggle(town, x.area))} />
                    ))}
                  </Chips>
                </View>
              ) : null}
            </>
          ) : byDay ? (
            <>
              <DaysPicker from={period.from} to={period.to} onChange={(d: Days) => onPeriod?.({ months: [], from: d.from, to: d.to })} startMonth={months[0]} maxDays={366} festival looking />
              <View style={{ alignSelf: 'flex-start' }}>
                <Link
                  label="Velg måneder i stedet"
                  onPress={() => {
                    setByDay(false);
                    onPeriod?.(ANY_TIME);
                  }}
                />
              </View>
            </>
          ) : (
            <>
              <Chips>
                {months.map((m) => (
                  <Chip key={m} label={monthLabel(m, months)} selected={period.months.includes(m)} onPress={() => onPeriod?.({ ...ANY_TIME, months: toggle(period.months, m) })} />
                ))}
              </Chips>
              <View style={{ alignSelf: 'flex-start' }}>
                <Link label="Velg bestemte dager" onPress={() => setByDay(true)} />
              </View>
            </>
          )}
          <Button title={hits ? `Vis ${hits} treff` : 'Ingen treff'} variant="ink" onPress={() => setOpen(null)} />
          {(last === 'place' ? town.length : !isAnyTime(period)) ? (
            <View style={{ alignSelf: 'center' }}>
              <Link label={last === 'place' ? 'Vis alle steder' : 'Når som helst'} onPress={() => (last === 'place' ? onTown([]) : onPeriod?.(ANY_TIME))} />
            </View>
          ) : (
            <Text variant="footnote" color="textSecondary" align="center">
              {last === 'place' ? 'Nå ser du alle stedene.' : 'Nå ser du alt som kommer.'}
            </Text>
          )}
        </View>
      </Sheet>
    </>
  );
}
