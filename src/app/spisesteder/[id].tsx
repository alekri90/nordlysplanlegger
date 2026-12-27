import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { DoneRow } from '@/components/discover/DoneMark';
import { useDone } from '@/components/discover/useDone';
import { Fact, Heading, host, Note } from '@/components/festival/Bits';
import { PlanLinks } from '@/components/festival/PlanViews';
import { shareHappening } from '@/components/festival/shareHappening';
import { restaurantCover } from '@/components/restaurants/covers';
import { openRestaurant, RestaurantRow, usePick, useVote } from '@/components/restaurants/RestaurantViews';
import { BottomBar, Button, Card, Divider, EmptyState, Header, IconButton, PageTitle, Screen, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import { useRestaurantCatalog } from '@/data/restaurants';
import { formatDayMonth, today } from '@/lib/dates';
import { foodKey } from '@/lib/done';
import { openMaps } from '@/lib/maps';
import { lower, opensAgain, placeTitle, placeWhere, seasonLabel } from '@/lib/placeCatalog';
import { featureLabels, kindLabel, kitchensText, levelOf, mealsText, mentionsNow, mentionText, praise, restaurantPlan, similar, type Restaurant } from '@/lib/restaurantCatalog';
import { useCreateDraft } from '@/state/createDraft';
import { radius, spacing, useColors } from '@/theme';

/** One restaurant: what it is, what it costs, who recommends it, where a table is booked, and a plan with the gang. */
export default function RestaurantPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { restaurants } = useRestaurantCatalog();
  const r = restaurants.find((x) => x.id === id);
  if (!r)
    return (
      <Screen>
        <Header />
        <EmptyState icon="map-pin" title="Fant ikke spisestedet" body="Det kan ha stengt eller byttet navn." action="Se alle spisesteder" onAction={() => router.replace('/spisesteder')} />
      </Screen>
    );
  return <RestaurantView key={r.id} restaurant={r} all={restaurants} />;
}

function RestaurantView({ restaurant: r, all }: { restaurant: Restaurant; all: Restaurant[] }) {
  const colors = useColors();
  const toast = useToast();
  const done = useDone();
  const day = today();
  const { picked, toggle } = usePick(r);
  const { chosen, vote } = useVote(all);
  const closed = opensAgain(r, day);
  const season = seasonLabel(r);
  const level = levelOf(r);
  const written = mentionsNow(r, day);
  const features = featureLabels(r);
  const others = similar(all, r, day);
  const plan = () => {
    useCreateDraft.getState().startFromRestaurants(restaurantPlan([r]), restaurantCover(r));
    router.push('/create/when');
  };
  return (
    <Screen>
      <Header right={<IconButton icon="share" onPress={() => shareHappening(`/spisesteder/${r.id}`, `${placeTitle(r)}: ${lower(kitchensText(r))}`, toast)} accessibilityLabel={`Del ${r.name}`} />} />
      <ScreenScroll bottomInset={190}>
        <Image source={{ uri: restaurantCover(r) }} style={{ width: '100%', aspectRatio: 1.9, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, marginBottom: spacing.lg }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <PageTitle title={r.name} subtitle={r.note || kitchensText(r)} style={{ marginBottom: spacing.lg }} />
        <DoneRow place item={foodKey(r)} name={r.name} state={done} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          {written.length ? (
            <Card style={{ gap: spacing.md }}>
              <Heading icon="star" title={praise(r, day).length ? 'Anbefalt' : 'Omtale'} />
              <PlanLinks links={written.map((m) => ({ label: mentionText(m), url: m.url }))} />
            </Card>
          ) : null}
          <Card style={{ gap: spacing.md }}>
            {closed ? <Tag label={`Stengt for sesongen. ${closed}.`} tone="warning" /> : null}
            <Fact icon="map-pin" text={placeWhere(r)} action={{ label: 'Kart', onPress: () => openMaps(r.name, placeWhere(r)) }} />
            <Fact icon="info" text={`${kindLabel(r)}. ${kitchensText(r, 4)}.`} />
            {level ? <Fact icon="tag" text={`${level.label}. ${level.says}.`} /> : null}
            {r.meals.length ? <Fact icon="clock" text={mealsText(r)} /> : null}
            {season || r.askSeason ? <Fact icon="calendar" text={season ? `Åpent ${season.toLowerCase()}` : 'Ikke åpent hele året. Sjekk datoene før dere drar.'} /> : null}
            {r.max ? <Fact icon="users" text={`Tar imot følger på opptil ${r.max}`} /> : null}
            {r.age ? <Fact icon="user-check" text={`Aldersgrense ${r.age} år`} /> : null}
            {features.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {features.map((f) => (
                  <Tag key={f} label={f} />
                ))}
              </View>
            ) : null}
          </Card>
          <Card style={{ gap: spacing.md }}>
            <Heading icon="external-link" title={r.book ? 'Bord, meny og åpningstider' : 'Meny og åpningstider'} />
            <PlanLinks links={[...(r.book && r.book !== r.url ? [{ label: 'Bestill bord', url: r.book }] : []), { label: r.book === r.url ? 'Bestill bord og se menyen' : 'Se siden til stedet', url: r.url }]} />
          </Card>
          {others.length ? (
            <Card style={{ gap: spacing.xs }}>
              <Text variant="headline">Ligner på dette</Text>
              {others.map((x, i) => (
                <View key={x.id}>
                  {i ? <Divider /> : null}
                  <RestaurantRow restaurant={x} been={done.done.has(foodKey(x))} onPress={() => openRestaurant(x)} />
                </View>
              ))}
            </Card>
          ) : null}
          <Card muted style={{ gap: spacing.xs }}>
            <Text variant="callout">Foreløpig oversikt</Text>
            <Note>
              {r.checked ? `Sjekket ${formatDayMonth(r.checked)} ${r.checked.slice(0, 4)}. ` : ''}Pris og åpningstider kan endre seg, så se på siden til stedet før dere drar. Bildet er ikke fra stedet.
            </Note>
            <Note>Kilde: {host(r.source)}</Note>
          </Card>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="secondary" size="md" icon={picked ? 'check' : 'plus'} title={picked ? 'Med i avstemningen' : 'Ta med i avstemning'} onPress={toggle} accessibilityHint="Velg to eller flere, så kan gjengen stemme" />
        {!picked ? (
          <Button variant="ink" title="Lag plan" onPress={plan} accessibilityHint={`Planlegg et besøk på ${r.name} med gjengen`} />
        ) : chosen.length > 1 ? (
          <Button variant="ink" title={`La gjengen stemme over ${chosen.length}`} onPress={vote} accessibilityHint="Lager en plan der gjestene stemmer over hvor dere skal spise" />
        ) : (
          <Button variant="ink" title="Finn én til å stemme over" onPress={() => router.dismissTo('/spisesteder')} accessibilityHint="Åpner lista over spisesteder" />
        )}
      </BottomBar>
    </Screen>
  );
}
