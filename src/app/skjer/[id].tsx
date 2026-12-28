import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Fact, Heading, host, Note } from '@/components/festival/Bits';
import { Chips } from '@/components/festival/ChoiceFields';
import { ExistingPlans, invitedTo, useAskFriends } from '@/components/festival/ExistingPlans';
import { InterestCard } from '@/components/festival/Interest';
import { PlanLinks } from '@/components/festival/PlanViews';
import { shareHappening } from '@/components/festival/shareHappening';
import { BottomBar, Button, Card, Chip, EmptyState, Header, IconButton, PageTitle, Screen, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import { useEvents } from '@/data/hooks';
import { showCover, useShowCatalog } from '@/data/shows';
import { formatDayMonth } from '@/lib/dates';
import { openMaps } from '@/lib/maps';
import { oneParam } from '@/lib/oneParam';
import { dateChoices, dateWhen, dateWhenLong, eveningOf, showAge, showKind, showPlan, showPrice, showWhere, type CatalogShow } from '@/lib/showCatalog';
import { useCreateDraft } from '@/state/createDraft';
import { radius, spacing, useColors } from '@/theme';

/** So many evenings before «Vis alle»: a play can run for two months. */
const FEW = 8;

/** A show or a match: which evenings, where, what it costs, and a plan with the gang. */
export default function ShowPage() {
  const params = useLocalSearchParams<{ id: string; dag?: string; kl?: string }>();
  const s = useShowCatalog().shows.find((x) => x.id === params.id);
  if (!s)
    return (
      <Screen>
        <Header />
        <EmptyState icon="calendar" title="Fant den ikke" body="Den kan være over, eller ha fått en ny dag." action="Se hva som skjer" onAction={() => router.replace('/skjer')} />
      </Screen>
    );
  return <ShowView key={s.id} show={s} day={oneParam(params.dag)} time={oneParam(params.kl)} />;
}

function ShowView({ show: s, day, time }: { show: CatalogShow; day: string | undefined; time: string | undefined }) {
  const colors = useColors();
  const toast = useToast();
  const events = useEvents();
  const [picked, setPicked] = useState<{ date?: string; time?: string }>({ date: day, time });
  const [all, setAll] = useState(false);
  const choices = dateChoices(s.dates);
  const at = eveningOf(s, picked.date, picked.time);
  const chosen = s.dates.indexOf(at);
  const match = s.kind === 'match';
  const plan = (friends?: string[]) => {
    const p = showPlan(s, at);
    useCreateDraft.getState().startFromShow(p, showCover(s), friends);
    // Everything else is known: only who is left.
    router.push(p.time ? '/create/who' : '/create/fixed');
  };
  // A plan made from here has its name and one of its days.
  const days = new Set(s.dates.map((d) => d.date));
  const plans = (events.data ?? []).filter((e) => e.status !== 'cancelled' && !!e.selectedDate && days.has(e.selectedDate) && e.title === showPlan(s, at).title);
  const ask = useAskFriends(plans, plan);
  const price = showPrice(s);
  const age = showAge(s);
  return (
    <Screen>
      <Header right={<IconButton icon="share" onPress={() => shareHappening(`/skjer/${s.id}${s.dates.length > 1 ? `?dag=${at.date}${at.time && `&kl=${at.time}`}` : ''}`, `${s.title}, ${dateWhenLong(at).toLowerCase()}, ${showWhere(s)}`, toast)} accessibilityLabel={`Del ${s.title}`} />} />
      <ScreenScroll bottomInset={130}>
        <Image source={{ uri: showCover(s) }} style={{ width: '100%', aspectRatio: 1.9, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, marginBottom: spacing.lg }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <PageTitle title={s.title} subtitle={[showKind(s), s.about].filter(Boolean).join('. ')} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          <ExistingPlans plans={plans} />
          <InterestCard item={s.id} name={s.title} planned={!!plans.length} invited={invitedTo(plans)} ask={ask} />
          <Card style={{ gap: spacing.md }}>
            {at.soldOut ? <Tag label="Utsolgt" tone="warning" /> : null}
            <Fact icon="calendar" text={dateWhenLong(at)} />
            {s.dates.length > 1 ? (
              <View style={{ gap: spacing.sm }}>
                <Note>Velg hvilken dag det gjelder:</Note>
                <Chips>
                  {/* The one they came for is there, also when it is far down the list. */}
                  {choices.map((label, i) => (all || i < FEW || i === chosen ? <Chip key={label} label={label} selected={i === chosen} onPress={() => setPicked(s.dates[i])} /> : null))}
                  {!all && s.dates.length > FEW ? <Chip label={`Vis alle ${s.dates.length}`} icon="chevron-down" onPress={() => setAll(true)} /> : null}
                </Chips>
              </View>
            ) : null}
            {!at.time ? <Note>Klokkeslettet er ikke klart, så sjekk det før dere drar.</Note> : match ? <Note>Kampstart kan bli flyttet. Sjekk tidspunktet før dere drar.</Note> : null}
            <Fact icon="map-pin" text={showWhere(s)} action={{ label: 'Kart', onPress: () => openMaps(showWhere(s)) }} />
            {age ? <Fact icon="user-check" text={age} /> : null}
          </Card>
          <Card style={{ gap: spacing.md }}>
            <Heading icon="tag" title="Billetter" />
            {price ? <Text variant="callout">{price}</Text> : <Note>Vi har ikke funnet prisen.</Note>}
            <PlanLinks links={[{ label: s.ore === 0 ? 'Les mer' : match ? 'Billetter og mer om kampen' : 'Billetter og mer om forestillingen', url: s.url }]} />
          </Card>
          <Card muted style={{ gap: spacing.xs }}>
            <Text variant="callout">Foreløpig oversikt</Text>
            <Note>
              {s.checked ? `Sjekket ${formatDayMonth(s.checked)} ${s.checked.slice(0, 4)}. ` : ''}Tid, pris og ledige billetter kan endre seg, så se på siden {match ? 'til klubben' : 'til forestillingen'} før dere bestiller.
            </Note>
            <Note>Kilde: {host(s.source)}</Note>
          </Card>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title={s.dates.length > 1 ? `Lag plan · ${dateWhen(at)}` : 'Lag plan'} onPress={() => plan()} accessibilityHint={`Planlegg ${s.title} med gjengen`} />
      </BottomBar>
    </Screen>
  );
}
