import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DaysPicker, type Days } from '@/components/trip/DaysPicker';
import { useRun } from '@/components/trip/tripParts';
import { BottomBar, Button, Card, Chip, ErrorState, Header, Input, ListRow, PageSkeleton, PageTitle, PressableScale, Screen, ScreenScroll, SectionHeader, Text } from '@/components/ui';
import { useEvent, useTrip, useTripActions } from '@/data/hooks';
import type { PlannerEvent, Trip } from '@/data/types';
import { addDays, monthKey, today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { namesText } from '@/lib/planning';
import { daysText, likelyDays, priceLine, rankWeeks, topLength, weekLabel } from '@/lib/trip';
import { spacing } from '@/theme';

/** «Bestem ferien»: the organizer sets the place, the days and when to have booked by. Again to change it. */
export default function DecideTrip() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const trip = useTrip({ eventId: id });
  if (event.isLoading || trip.isLoading) {
    return (
      <Screen>
        <PageSkeleton />
      </Screen>
    );
  }
  if (!event.data || !trip.data?.organizer) {
    return (
      <Screen>
        <Header />
        <ErrorState title="Fant ikke ferien" body="Bare den som arrangerer, kan bestemme sted og dager." onRetry={() => void trip.refetch()} />
      </Screen>
    );
  }
  return <Decide event={event.data} trip={trip.data} />;
}

const BOOK_CHOICES = [
  { days: 7, label: 'Om en uke' },
  { days: 14, label: 'Om to uker' },
  { days: 30, label: 'Om en måned' },
];

function Decide({ event, trip }: { event: PlannerEvent; trip: Trip }) {
  const { decide } = useTripActions({ eventId: event.id });
  const run = useRun();
  const again = trip.phase === 'decided';
  const ranked = trip.options.map((o, i) => ({ o, i })).sort((a, b) => b.o.votes - a.o.votes || a.i - b.i).map((x) => x.o);
  const leader = ranked[0] && (ranked[0].votes > 0 || ranked.length === 1) ? ranked[0] : null;
  const weeks = rankWeeks(trip.weekAnswers ?? []);
  const length = topLength(trip.lengths ?? {});

  const [optionId, setOptionId] = useState<string | null>(again ? (trip.options.find((o) => o.chosen)?.id ?? null) : (leader?.id ?? null));
  const [place, setPlace] = useState(trip.place ?? leader?.title ?? '');
  const [days, setDays] = useState<Days>({ from: trip.startDate, to: trip.endDate });
  const [allWeeks, setAllWeeks] = useState(false);
  const [bookBy, setBookBy] = useState<string | null>(again ? trip.bookBy : addDays(today(), 14));
  // The name follows the place until somebody writes one: «Ferie 2027» → «Kreta 2027».
  const [typedTitle, setTypedTitle] = useState<string | null>(again ? event.title : null);
  const year = days.from?.slice(0, 4) ?? '';
  const generic = /^\S*ferie\s+20\d\d$/i.test(event.title);
  const title = typedTitle ?? (generic && place.trim() ? `${place.trim()} ${year}`.trim() : event.title);

  const pickOption = (o: Trip['options'][number]) => {
    haptics.light();
    setOptionId(o.id);
    setPlace(o.title);
  };
  const save = async () => {
    if (!days.from || !days.to || !place.trim()) return;
    const ok = await run(
      () => decide.mutateAsync({ eventId: event.id, decision: { title: title.trim(), place, optionId, kind: trip.kind, startDate: days.from!, endDate: days.to!, bookBy } }),
      again ? 'Endringen er lagret' : `Det blir ${place.trim()}!`,
    );
    if (!ok) return;
    haptics.success();
    if (router.canGoBack()) router.back();
    else router.replace(`/event/${event.id}`);
  };

  const ready = !!place.trim() && !!days.from && !!days.to && !!title.trim();
  return (
    <Screen>
      <Header back="close" />
      <ScreenScroll bottomInset={150}>
        <PageTitle title={again ? 'Endre ferien' : 'Bestem ferien'} subtitle={again ? 'De som er med, får beskjed. Flytter du til helt andre dager, spør vi dem på nytt.' : 'Da får alle spørsmål om de blir med hele turen eller noen dager.'} />

        <SectionHeader title="Hvor" />
        {ranked.length > 1 || (ranked.length && !leader) ? (
          <Card style={{ paddingVertical: spacing.xs, marginBottom: spacing.md }} accessibilityLabel="Forslagene">
            {ranked.map((o) => (
              <ListRow
                key={o.id}
                title={o.title}
                subtitle={[trip.phase === 'collect' ? null : `${o.votes} ${o.votes === 1 ? 'stemme' : 'stemmer'}`, priceLine(o)].filter(Boolean).join(' · ') || undefined}
                radio
                selected={optionId === o.id}
                onPress={() => pickOption(o)}
              />
            ))}
          </Card>
        ) : null}
        <Input
          label="Stedet"
          value={place}
          onChangeText={(t) => {
            setPlace(t);
            // Another place than the suggestion: its link doesn't belong to this one.
            const o = trip.options.find((x) => x.id === optionId);
            if (o && !t.toLowerCase().includes(o.title.toLowerCase()) && !o.title.toLowerCase().includes(t.trim().toLowerCase())) setOptionId(null);
          }}
          placeholder="F.eks. Kreta"
          maxLength={80}
        />

        <View style={{ height: spacing.xl }} />
        <SectionHeader title="Når" />
        {weeks.length && !again ? (
          <Card style={{ paddingVertical: spacing.xs, marginBottom: spacing.md }}>
            {(allWeeks ? weeks : weeks.slice(0, 4)).map((w) => {
              const likely = likelyDays(w.week, length);
              return (
                <ListRow
                  key={w.week}
                  title={weekLabel(w.week)}
                  subtitle={`${daysText(w.week, addDays(w.week, 6))} · ${w.cannot ? `${w.names?.length ? namesText(w.names) : w.cannot} kan ikke` : trip.answered ? 'alle kan' : 'ingen har svart ennå'}`}
                  radio
                  selected={days.from === likely.start && days.to === likely.end}
                  onPress={() => {
                    haptics.light();
                    setDays({ from: likely.start, to: likely.end });
                  }}
                />
              );
            })}
            {weeks.length > 4 ? (
              <PressableScale onPress={() => setAllWeeks(!allWeeks)} hitSlop={8} accessibilityRole="button" style={{ paddingVertical: spacing.md, alignSelf: 'flex-start' }}>
                <Text variant="footnote" color="primary">
                  {allWeeks ? 'Vis færre' : `Vis alle ${weeks.length} ukene`}
                </Text>
              </PressableScale>
            ) : null}
          </Card>
        ) : null}
        <Text variant="footnote" color="textSecondary" style={{ marginBottom: spacing.sm }}>
          {weeks.length && !again ? 'Velg en uke, og juster dagen dere drar og dagen dere kommer hjem.' : 'Trykk på dagen dere drar, og så på dagen dere kommer hjem.'}
        </Text>
        <Card>
          {/* A week chosen above opens its month. */}
          <DaysPicker key={days.from ? monthKey(days.from) : 'none'} from={days.from} to={days.to} onChange={setDays} startMonth={trip.weeks[0] ? monthKey(trip.weeks[0]) : undefined} />
        </Card>

        <View style={{ height: spacing.xl }} />
        <SectionHeader title="Når må alle ha bestilt?" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {BOOK_CHOICES.map((c) => {
            const day = addDays(today(), c.days);
            return <Chip key={c.days} label={`${c.label}, ${daysText(day)}`} selected={bookBy === day} onPress={() => setBookBy(day)} />;
          })}
          {again && trip.bookBy && !BOOK_CHOICES.some((c) => addDays(today(), c.days) === trip.bookBy) ? <Chip label={daysText(trip.bookBy)} selected={bookBy === trip.bookBy} onPress={() => setBookBy(trip.bookBy)} /> : null}
          <Chip label="Ingen frist" selected={bookBy === null} onPress={() => setBookBy(null)} />
        </View>
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.sm }}>
          Appen minner dem som ikke har bestilt, to dager før. Det gjelder bare dem som får varsler.
        </Text>

        <View style={{ height: spacing.xl }} />
        <Input label="Navn på planen" value={title} onChangeText={setTypedTitle} maxLength={80} />
      </ScreenScroll>
      <BottomBar>
        <Button title={!place.trim() ? 'Velg et sted' : !days.from || !days.to ? 'Velg når dere drar' : again ? 'Lagre endringen' : `Det blir ${place.trim()}!`} disabled={!ready} loading={decide.isPending} onPress={() => void save()} />
      </BottomBar>
    </Screen>
  );
}
