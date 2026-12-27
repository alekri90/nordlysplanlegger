import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DoneRow } from '@/components/discover/DoneMark';
import { useDone } from '@/components/discover/useDone';
import { Fact, Heading, host, Note } from '@/components/festival/Bits';
import { Chips } from '@/components/festival/ChoiceFields';
import { PlanLinks } from '@/components/festival/PlanViews';
import { shareHappening } from '@/components/festival/shareHappening';
import { activityCover } from '@/components/places/covers';
import { BottomBar, Button, Card, Chip, EmptyState, Header, IconButton, PageTitle, Screen, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import { usePlaceCatalog } from '@/data/places';
import { formatDayMonth, today } from '@/lib/dates';
import { placeKey } from '@/lib/done';
import { openMaps } from '@/lib/maps';
import { activitiesText, activityAt, BOOKING_TEXT, opensAgain, placeActivity, placePlan, placePrice, placeTitle, placeWhere, seasonLabel, sizeText, type CatalogPlace, type PlaceActivityId } from '@/lib/placeCatalog';
import { useCreateDraft } from '@/state/createDraft';
import { radius, spacing, useColors } from '@/theme';

/** One place: what you can do there, where it is, what it costs, and a plan with the gang. */
export default function PlacePage() {
  const { id, hva } = useLocalSearchParams<{ id: string; hva?: string }>();
  const p = usePlaceCatalog().places.find((x) => x.id === id);
  if (!p)
    return (
      <Screen>
        <Header />
        <EmptyState icon="map-pin" title="Fant ikke stedet" body="Det kan ha stengt eller byttet navn." action="Se alle steder" onAction={() => router.replace('/steder')} />
      </Screen>
    );
  return <PlaceView place={p} asked={placeActivity(hva)?.id} />;
}

function PlaceView({ place: p, asked }: { place: CatalogPlace; asked?: PlaceActivityId }) {
  const colors = useColors();
  const toast = useToast();
  const done = useDone();
  const [activity, setActivity] = useState<PlaceActivityId>(activityAt(p, asked ? [asked] : []));
  const closed = opensAgain(p, today());
  const season = seasonLabel(p);
  const price = placePrice(p);
  const size = sizeText(p);
  const plan = () => {
    useCreateDraft.getState().startFromPlace(placePlan(p, activity), activityCover(activity));
    router.push('/create/when');
  };
  return (
    <Screen>
      <Header right={<IconButton icon="share" onPress={() => shareHappening(`/steder/${p.id}`, `${placeTitle(p)}: ${activitiesText(p).toLowerCase()}`, toast)} accessibilityLabel={`Del ${p.name}`} />} />
      <ScreenScroll bottomInset={130}>
        <Image source={{ uri: activityCover(activity) }} style={{ width: '100%', aspectRatio: 1.9, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, marginBottom: spacing.lg }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <PageTitle title={p.name} subtitle={p.note || activitiesText(p, 6)} style={{ marginBottom: spacing.lg }} />
        <DoneRow place item={placeKey(p)} name={p.name} state={done} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          {p.activities.length > 1 ? (
            <Card style={{ gap: spacing.md }}>
              <Text variant="headline">Hva vil dere gjøre?</Text>
              <Chips>
                {p.activities.map((a) => (
                  <Chip key={a} label={placeActivity(a)!.label} selected={activity === a} onPress={() => setActivity(a)} />
                ))}
              </Chips>
            </Card>
          ) : null}
          <Card style={{ gap: spacing.md }}>
            {closed ? <Tag label={`Stengt for sesongen. ${closed}.`} tone="warning" /> : null}
            <Fact icon="map-pin" text={placeWhere(p)} action={{ label: 'Kart', onPress: () => openMaps(p.name, placeWhere(p)) }} />
            {season || p.askSeason ? <Fact icon="calendar" text={season ? `Åpent ${season.toLowerCase()}` : 'Sesongen er ikke oppgitt. Sjekk datoene før dere drar.'} /> : null}
            {p.booking ? <Fact icon="clock" text={BOOKING_TEXT[p.booking]} /> : null}
            {size ? <Fact icon="users" text={size} /> : null}
            {p.age ? <Fact icon="user-check" text={`Fra ${p.age} år`} /> : null}
          </Card>
          <Card style={{ gap: spacing.md }}>
            <Heading icon="tag" title="Pris og åpningstider" />
            {price ? (
              <View style={{ gap: 2 }}>
                <Text variant="callout">{price}</Text>
                {p.priceNote ? <Note>{p.priceNote}</Note> : null}
              </View>
            ) : (
              <Note>Vi har ikke funnet prisen.</Note>
            )}
            <PlanLinks links={[{ label: p.booking === 'book' || p.booking === 'group' ? 'Åpningstider og bestilling' : 'Åpningstider og mer om stedet', url: p.url }]} />
          </Card>
          <Card muted style={{ gap: spacing.xs }}>
            <Text variant="callout">Foreløpig oversikt</Text>
            <Note>
              {p.checked ? `Sjekket ${formatDayMonth(p.checked)} ${p.checked.slice(0, 4)}. ` : ''}Pris og åpningstider kan endre seg, så se på siden til stedet før dere drar.
            </Note>
            <Note>Kilde: {host(p.source)}</Note>
          </Card>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title="Lag plan" onPress={plan} accessibilityHint={`Planlegg ${placeActivity(activity)!.label.toLowerCase()} på ${p.name} med gjengen`} />
      </BottomBar>
    </Screen>
  );
}
