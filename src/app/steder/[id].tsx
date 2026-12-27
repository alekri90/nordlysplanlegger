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
import { planPlace } from '@/components/places/PlaceViews';
import { RouteLink } from '@/components/places/RouteList';
import { BottomBar, Button, Card, Chip, EmptyState, Header, IconButton, PageTitle, Screen, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import { usePlaceCatalog } from '@/data/places';
import { formatDayMonth, today } from '@/lib/dates';
import { placeKey } from '@/lib/done';
import { openMaps } from '@/lib/maps';
import { activitiesText, activityAt, BOOKING_TEXT, gradeText, isWalk, opensAgain, placeActivity, placePrice, placeTitle, placeWhere, seasonLabel, sizeText, timeText, wayText, type CatalogPlace, type PlaceActivityId } from '@/lib/placeCatalog';
import { listOfPlace } from '@/lib/routes';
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
  // A path has no opening hours, and nearly always no price.
  const walk = isWalk(p);
  const trip = p.trip;
  const far = trip ? [wayText(trip), trip.up ? `${trip.up} meter opp` : null].filter(Boolean).join(', ') : '';
  const list = listOfPlace(p);
  return (
    <Screen>
      <Header right={<IconButton icon="share" onPress={() => shareHappening(`/steder/${p.id}`, `${placeTitle(p)}: ${activitiesText(p).toLowerCase()}`, toast)} accessibilityLabel={`Del ${p.name}`} />} />
      <ScreenScroll bottomInset={130}>
        <Image source={{ uri: activityCover(activity) }} style={{ width: '100%', aspectRatio: 1.9, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, marginBottom: spacing.lg }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <PageTitle title={p.name} subtitle={p.note || activitiesText(p, 6)} style={{ marginBottom: spacing.lg }} />
        <DoneRow place item={placeKey(p)} name={p.name} state={done} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          {p.activities.length > 1 && !walk ? (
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
            {closed ? <Tag label={walk ? closed : `Stengt for sesongen. ${closed}.`} tone="warning" /> : null}
            {p.top ? <Tag label={p.top} tone="primary" icon="star" /> : null}
            <Fact icon="map-pin" text={placeWhere(p)} action={{ label: 'Kart', onPress: () => openMaps(p.name, placeWhere(p)) }} />
            {far ? <Fact icon="navigation" text={far} /> : null}
            {trip?.mins ? <Fact icon="clock" text={`Tar ${timeText(trip)}`} /> : null}
            {trip?.grade ? <Fact icon="trending-up" text={gradeText(p)!} /> : null}
            {trip?.guide ? <Fact icon="info" text={trip.guide === 'must' ? 'Dere går med guide' : 'Kan gås uten guide når dere har utstyr og erfaring'} /> : null}
            {season || p.askSeason ? <Fact icon="calendar" text={season ? `${walk ? 'Best' : 'Åpent'} ${season.toLowerCase()}` : 'Sesongen er ikke oppgitt. Sjekk datoene før dere drar.'} /> : null}
            {p.booking && !walk ? <Fact icon="check-circle" text={BOOKING_TEXT[p.booking]} /> : null}
            {size ? <Fact icon="users" text={size} /> : null}
            {p.age ? <Fact icon="user-check" text={`Fra ${p.age} år`} /> : null}
          </Card>
          <Card style={{ gap: spacing.md }}>
            <Heading icon={walk ? 'map' : 'tag'} title={walk ? 'Kart og beskrivelse' : 'Pris og åpningstider'} />
            {walk ? (
              <Note>{p.ore === 0 ? 'Gratis, og åpen for alle.' : 'Se ruta og hvor dere kan parkere, på siden om turen.'}</Note>
            ) : price ? (
              <View style={{ gap: 2 }}>
                <Text variant="callout">{price}</Text>
                {p.priceNote ? <Note>{p.priceNote}</Note> : null}
              </View>
            ) : (
              <Note>Vi har ikke funnet prisen.</Note>
            )}
            <PlanLinks links={[{ label: walk ? 'Kart og mer om turen' : p.booking === 'book' || p.booking === 'group' ? 'Åpningstider og bestilling' : 'Åpningstider og mer om stedet', url: p.url }]} />
          </Card>
          {list ? (
            <Card style={{ paddingVertical: spacing.sm }}>
              <RouteLink list={list} state={done} />
            </Card>
          ) : null}
          <Card muted style={{ gap: spacing.xs }}>
            <Text variant="callout">Foreløpig oversikt</Text>
            <Note>
              {p.checked ? `Sjekket ${formatDayMonth(p.checked)} ${p.checked.slice(0, 4)}. ` : ''}{walk ? 'Sjekk vær og føre før dere går, og følg merkingen.' : 'Pris og åpningstider kan endre seg, så se på siden til stedet før dere drar.'}
            </Note>
            <Note>Kilde: {host(p.source)}</Note>
          </Card>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title="Lag plan" onPress={() => planPlace(p, activity)} accessibilityHint={`Planlegg ${walk ? 'tur til' : `${placeActivity(activity)!.label.toLowerCase()} på`} ${p.name} med gjengen`} />
      </BottomBar>
    </Screen>
  );
}
