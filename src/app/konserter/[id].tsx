import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { Fact, Heading, host, Note } from '@/components/festival/Bits';
import { ExistingPlans, invitedTo, useAskFriends } from '@/components/festival/ExistingPlans';
import { InterestCard } from '@/components/festival/Interest';
import { PlanLinks } from '@/components/festival/PlanViews';
import { shareHappening } from '@/components/festival/shareHappening';
import { BottomBar, Button, Card, EmptyState, Header, IconButton, PageTitle, Screen, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import { concertCover, useConcertCatalog } from '@/data/concerts';
import { useEvents } from '@/data/hooks';
import { alsoPlaying, concertPlan, concertPrice, concertWhenLong, concertWhere, type CatalogConcert } from '@/lib/concertCatalog';
import { formatDayMonth } from '@/lib/dates';
import { openMaps } from '@/lib/maps';
import { useCreateDraft } from '@/state/createDraft';
import { radius, spacing, useColors } from '@/theme';

/** One concert: when, where, who plays, what it costs, and a plan with the gang. */
export default function ConcertPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useConcertCatalog().concerts.find((x) => x.id === id);
  if (!c)
    return (
      <Screen>
        <Header />
        <EmptyState icon="music" title="Fant ikke konserten" body="Den kan være over, eller ha fått en ny dag." action="Se alle konserter" onAction={() => router.replace('/festivaler?vis=konserter')} />
      </Screen>
    );
  return <ConcertView concert={c} />;
}

function ConcertView({ concert: c }: { concert: CatalogConcert }) {
  const colors = useColors();
  const toast = useToast();
  const events = useEvents();
  const plan = (friends?: string[]) => {
    const p = concertPlan(c);
    useCreateDraft.getState().startFromConcert(p, concertCover(c), friends);
    // Everything else is known: only who is left.
    router.push(p.time ? '/create/who' : '/create/fixed');
  };
  // A plan made from here has its name and its day.
  const plans = (events.data ?? []).filter((e) => e.status !== 'cancelled' && e.selectedDate === c.date && e.title === concertPlan(c).title);
  const ask = useAskFriends(plans, plan);
  const others = alsoPlaying(c);
  const price = concertPrice(c);
  return (
    <Screen>
      <Header right={<IconButton icon="share" onPress={() => shareHappening(`/konserter/${c.id}`, `${c.title}, ${concertWhenLong(c).toLowerCase()}, ${concertWhere(c)}`, toast)} accessibilityLabel={`Del ${c.title}`} />} />
      <ScreenScroll bottomInset={130}>
        <Image source={{ uri: concertCover(c) }} style={{ width: '100%', aspectRatio: 1.9, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, marginBottom: spacing.lg }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <PageTitle title={c.title} subtitle={others.length ? others.join(', ') : undefined} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          <ExistingPlans plans={plans} />
          <InterestCard item={c.id} name={c.title} planned={!!plans.length} invited={invitedTo(plans)} ask={ask} />
          <Card style={{ gap: spacing.md }}>
            {c.soldOut ? <Tag label="Utsolgt" tone="warning" /> : null}
            <Fact icon="calendar" text={concertWhenLong(c)} />
            {!c.time ? <Note>Klokkeslettet er ikke klart, så sjekk det før dere drar.</Note> : null}
            {c.doors ? <Fact icon="clock" text={`Dørene åpner kl. ${c.doors}`} /> : null}
            <Fact icon="map-pin" text={concertWhere(c)} action={{ label: 'Kart', onPress: () => openMaps(concertWhere(c)) }} />
            {c.age ? <Fact icon="user-check" text={`${c.age}-årsgrense`} /> : null}
          </Card>
          <Card style={{ gap: spacing.md }}>
            <Heading icon="tag" title="Billetter" />
            {price ? <Text variant="callout">{price}</Text> : <Note>Vi har ikke funnet prisen.</Note>}
            <PlanLinks links={[{ label: c.ore === 0 ? 'Les mer' : 'Billetter og mer om konserten', url: c.url }]} />
          </Card>
          <Card muted style={{ gap: spacing.xs }}>
            <Text variant="callout">Foreløpig oversikt</Text>
            <Note>
              {c.checked ? `Sjekket ${formatDayMonth(c.checked)} ${c.checked.slice(0, 4)}. ` : ''}Tid, pris og ledige billetter kan endre seg, så se på siden til konserten før dere bestiller.
            </Note>
            <Note>Kilde: {host(c.source)}</Note>
          </Card>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title="Lag plan" onPress={() => plan()} accessibilityHint={`Planlegg ${c.title} med gjengen`} />
      </BottomBar>
    </Screen>
  );
}
