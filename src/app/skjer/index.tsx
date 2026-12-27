import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { PlaceAndTime } from '@/components/festival/PlaceAndTime';
import { ThingRow } from '@/components/festival/ShowViews';
import { Button, Card, Chip, Divider, Header, PageTitle, Screen, ScreenScroll, Text } from '@/components/ui';
import { useConcertCatalog } from '@/data/concerts';
import { useFestivalCatalog } from '@/data/festivals';
import { useInterest } from '@/data/hooks';
import { useShowCatalog } from '@/data/shows';
import { formatDayMonth, formatLong, today } from '@/lib/dates';
import { ANY_TIME, monthsIn, townsIn, type Period } from '@/lib/happenings';
import { oneParam } from '@/lib/oneParam';
import { formatRange } from '@/lib/planning';
import { HAS_MOUSE } from '@/lib/pointer';
import { usePaged } from '@/lib/usePaged';
import { byDay, ON_KINDS, shortcuts, thingsOn, weekendOf, type OnKind } from '@/lib/whatsOn';
import { gutter, spacing } from '@/theme';

/** So many rows at a time. */
const PAGE = 40;
const isKind = (x: string | undefined): x is OnKind => ON_KINDS.some((k) => k.id === x);

/** «Hva skjer»: concerts, shows, matches and festivals in one list, by the day. Opens on the weekend. */
export default function WhatsOn() {
  const params = useLocalSearchParams<{ hva?: string }>();
  const day = today();
  const { festivals, updated: a } = useFestivalCatalog();
  const { concerts, updated: b } = useConcertCatalog();
  const { shows, updated: c } = useShowCatalog();
  const interest = useInterest().data;
  const updated = [a, b, c].sort()[0];
  const wanted = oneParam(params.hva);
  const [town, setTown] = useState<string[]>([]);
  const [kind, setKind] = useState<OnKind | null>(isKind(wanted) ? wanted : null);
  const weekend = weekendOf(day);
  const quick = shortcuts(day);

  const all = thingsOn({ festivals, concerts, shows }, ANY_TIME, day);
  // The weekend, unless there is nothing then: an empty page is no answer to «hva skjer».
  const [chosenPeriod, setPeriod] = useState<Period | null>(null);
  const period = chosenPeriod ?? (all.some((t) => t.date >= weekend.from && t.date <= weekend.to) ? { months: [], from: weekend.from, to: weekend.to } : ANY_TIME);
  const chosen = quick.find((q) => q.from === period.from && q.to === (period.to ?? period.from));
  const then = thingsOn({ festivals, concerts, shows }, period, day);
  const there = then.filter((t) => !town.length || town.includes(t.town));
  const hits = there.filter((t) => !kind || t.kind === kind);
  const rows = usePaged(hits, PAGE, [town, kind, period.months, period.from, period.to].join('|'));
  // With nothing then, the way to when there is: the next one after it, or else the first there is.
  const same = hits.length ? [] : all.filter((t) => (!kind || t.kind === kind) && (!town.length || town.includes(t.town)));
  const last = period.to ?? period.from;
  const later = same.find((t) => !!last && t.date > last) ?? same[0];

  return (
    <Screen>
      <Header />
      <ScreenScroll bottomInset={spacing.huge}>
        <PageTitle title="Hva skjer" subtitle={period.from ? formatRange(period.from, period.to ?? period.from) : 'Alt vi vet om i Agder'} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} style={{ marginHorizontal: -gutter, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: gutter, gap: spacing.sm }}>
            {quick.map((q) => (
              <Chip key={q.id} label={q.label} selected={chosen?.id === q.id} onPress={() => setPeriod(chosen?.id === q.id ? ANY_TIME : { months: [], from: q.from, to: q.to })} />
            ))}
          </ScrollView>
          <PlaceAndTime towns={townsIn(then)} town={town} onTown={setTown} months={monthsIn(all.map((t) => ({ town: t.town, start: t.date, end: t.date, month: t.date.slice(0, 7) })))} period={chosen ? ANY_TIME : period} onPeriod={setPeriod} hits={hits.length}>
            {ON_KINDS.filter((k) => all.some((t) => t.kind === k.id)).map((k) => (
              <Chip key={k.id} label={k.label} selected={kind === k.id} onPress={() => setKind(kind === k.id ? null : k.id)} />
            ))}
          </PlaceAndTime>
          {byDay(rows.shown).map((d) => (
            <View key={d.date} style={{ marginTop: spacing.md }}>
              <Text variant="title3" accessibilityRole="header" style={{ marginBottom: spacing.xs }}>
                {formatLong(d.date)}
              </Text>
              {d.things.map((t, i) => (
                <View key={t.key}>
                  {i ? <Divider /> : null}
                  <ThingRow thing={t} friends={interest?.friends[t.id]} mine={interest?.mine[t.id]} />
                </View>
              ))}
            </View>
          ))}
          {rows.more ? <Button title="Vis flere" variant="secondary" size="md" onPress={rows.more} /> : null}
          {!hits.length ? (
            <Card muted style={{ gap: spacing.sm }}>
              <Text variant="headline">Vi vet ikke om noe da</Text>
              <Text variant="subhead" color="textSecondary">
                {later ? `Det neste er ${formatLong(later.date).toLowerCase()}: ${later.title}.` : 'Prøv et annet sted eller en annen tid.'}
              </Text>
              {later ? (
                <Chip label={`Vis ${formatDayMonth(later.date)}`} onPress={() => setPeriod({ months: [], from: later.date, to: later.date })} style={{ alignSelf: 'flex-start' }} />
              ) : town.length || kind ? (
                <Chip
                  label="Vis alt"
                  onPress={() => {
                    setTown([]);
                    setKind(null);
                  }}
                  style={{ alignSelf: 'flex-start' }}
                />
              ) : null}
            </Card>
          ) : null}
          <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.md }}>
            Foreløpig oversikt, oppdatert {formatDayMonth(updated)} {updated.slice(0, 4)}. Det skjer sikkert mer, og tider kan endre seg.
          </Text>
        </View>
      </ScreenScroll>
    </Screen>
  );
}
