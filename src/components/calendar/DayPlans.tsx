import { View } from 'react-native';

import { SeriesDateRow } from '@/components/calendar/SeriesDates';
import { EventCard } from '@/components/event/EventCard';
import { Button, Card, Divider, ListRow, Text } from '@/components/ui';
import type { PlannerEvent } from '@/data/types';
import { conflictTime, type BusyItem } from '@/lib/calendarConflicts';
import { today } from '@/lib/dates';
import type { SeriesDate } from '@/lib/seriesDates';
import { spacing } from '@/theme';

type Props = {
  date: string;
  meId?: string;
  plans: PlannerEvent[];
  series: SeriesDate[];
  /** The rest of the phone's calendar that day, and how much of it «Etter kl. 16» hides. */
  busy: BusyItem[];
  hidden: number;
  onOpen: (event: PlannerEvent) => void;
  onSeries: (item: SeriesDate) => void;
  onPlan: () => void;
  onPlanFrom: (item: BusyItem) => void;
};

/** What's on a day, and «Planlegg noe denne dagen». In a sheet on a phone, beside the month on a computer. */
export function DayPlans({ date, meId, plans, series, busy, hidden, onOpen, onSeries, onPlan, onPlanFrom }: Props) {
  const ahead = date >= today();
  return (
    <View>
      {plans.length || series.length ? (
        <View style={{ gap: spacing.md }}>
          {plans.map((e) => (
            <EventCard key={e.id} event={e} meId={meId} onPress={() => onOpen(e)} />
          ))}
          {series.map((s) => (
            <SeriesDateRow key={s.key} item={s} onPress={() => onSeries(s)} />
          ))}
        </View>
      ) : !busy.length ? (
        <Card muted>
          <Text variant="body" color="textSecondary">
            Ingenting planlagt denne dagen.
          </Text>
        </Card>
      ) : null}
      {busy.length ? (
        <View style={{ marginTop: plans.length || series.length ? spacing.lg : 0 }}>
          <Text variant="subhead" color="textSecondary" style={{ marginBottom: spacing.sm }}>
            I kalenderen
          </Text>
          <Card style={{ paddingVertical: spacing.xs }}>
            {busy.map((b, i) => (
              <View key={`${b.title}${b.start.getTime()}${b.calendar}`}>
                {i ? <Divider /> : null}
                <ListRow
                  title={b.title}
                  subtitle={[conflictTime(b, date), b.location, b.calendar].filter(Boolean).join(' · ')}
                  trailing={
                    ahead ? (
                      <Button
                        title="Opprett"
                        icon="plus"
                        size="sm"
                        variant="secondary"
                        fullWidth={false}
                        onPress={() => onPlanFrom(b)}
                        accessibilityLabel={`Opprett «${b.title}» i planleggeren`}
                        accessibilityHint="Lager et arrangement med samme navn, dag, tid og sted, så du kan invitere folk"
                      />
                    ) : undefined
                  }
                />
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      {hidden ? (
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.sm }}>
          {hidden === 1 ? '1 ting' : `${hidden} ting`} tidligere på dagen er skjult
        </Text>
      ) : null}
      {ahead ? <Button title="Planlegg noe denne dagen" icon="plus" variant="secondary" onPress={onPlan} style={{ marginTop: spacing.md }} /> : null}
    </View>
  );
}
