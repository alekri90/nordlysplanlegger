import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { Fact, Heading, host, Note } from '@/components/festival/Bits';
import { ExistingPlans, invitedTo, useAskFriends } from '@/components/festival/ExistingPlans';
import { InterestCard } from '@/components/festival/Interest';
import { Bullet, PlanLinks, ProgramList, TablePrices } from '@/components/festival/PlanViews';
import { shareHappening } from '@/components/festival/shareHappening';
import { BottomBar, Button, Card, EmptyState, Header, IconButton, PageTitle, Screen, ScreenScroll, Tag, Text, useToast } from '@/components/ui';
import { festivalCover, useFestivalCatalog } from '@/data/festivals';
import { useEvents } from '@/data/hooks';
import { formatDayMonth, today } from '@/lib/dates';
import { festivalDateNote, festivalPreset, festivalWhen, festivalWhere, type CatalogFestival } from '@/lib/festivalCatalog';
import { openMaps } from '@/lib/maps';
import { formatKr } from '@/lib/price';
import { useCreateDraft } from '@/state/createDraft';
import { radius, spacing, useColors } from '@/theme';

/** One festival: when, where, who plays, what it costs, where it is from, and a plan with the gang. */
export default function FestivalPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const f = useFestivalCatalog().festivals.find((x) => x.id === id);
  if (!f)
    return (
      <Screen>
        <Header />
        <EmptyState icon="music" title="Fant ikke festivalen" body="Den kan være over, eller ha fått en ny side." action="Se alle festivaler" onAction={() => router.replace('/festivaler')} />
      </Screen>
    );
  return <FestivalPageView festival={f} />;
}

function FestivalPageView({ festival: f }: { festival: CatalogFestival }) {
  const colors = useColors();
  const toast = useToast();
  const events = useEvents();
  const preset = festivalPreset(f);
  const cover = festivalCover(f);
  const note = festivalDateNote(f);
  const withActs = preset.program.filter((d) => d.acts.length);
  // A long festival shows the days there is something on.
  const days = preset.program.length > 7 ? withActs : preset.program;
  const plan = (friends?: string[]) => {
    useCreateDraft.getState().startFromFestival(preset, cover, friends);
    router.push('/create/festival');
  };
  // There may be a plan already: no need for another.
  const plans = (events.data ?? []).filter((e) => e.activityType === 'festival' && e.activityDetails?.festival?.festivalId === f.id && e.status !== 'cancelled' && (e.endDate ?? e.selectedDate ?? '9999') >= today());
  const ask = useAskFriends(plans, plan);
  return (
    <Screen>
      <Header right={<IconButton icon="share" onPress={() => shareHappening(`/festivaler/${f.id}`, `${f.name}, ${festivalWhen(f).toLowerCase()} i ${f.town}`, toast)} accessibilityLabel={`Del ${f.name}`} />} />
      <ScreenScroll bottomInset={130}>
        <Image source={{ uri: cover }} style={{ width: '100%', aspectRatio: 1.9, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, marginBottom: spacing.lg }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <PageTitle title={`${f.name} ${f.year}`} subtitle={f.about || undefined} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          <ExistingPlans plans={plans} />
          <InterestCard item={f.id} name={f.name} planned={!!plans.length} invited={invitedTo(plans)} ask={ask} />
          <Card style={{ gap: spacing.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              <Tag label="Foreløpig" />
              {f.unsure || !f.start ? <Tag label={f.start ? 'Dato ikke bekreftet' : 'Dato kommer'} tone="warning" /> : null}
            </View>
            <Fact icon="calendar" text={`${festivalWhen(f)}${f.start ? ` ${f.year}` : ''}`} />
            {note ? <Note>{note}</Note> : null}
            <Fact icon="map-pin" text={festivalWhere(f)} action={{ label: 'Kart', onPress: () => openMaps(festivalWhere(f)) }} />
            {f.opens ? <Fact icon="clock" text={`Åpner kl. ${f.opens}`} /> : null}
            {f.age ? <Fact icon="user-check" text={`${f.age}-årsgrense`} /> : null}
          </Card>

          <Card style={{ gap: spacing.md }}>
            <Heading icon="music" title="Program og artister" />
            {withActs.length ? <ProgramList days={days} start={withActs[0].date} dated={days.length < preset.program.length} /> : null}
            {f.lineup.length ? (
              <View style={{ gap: spacing.xs }}>
                <Text variant="subhead" color="textSecondary">
                  {withActs.length ? 'Kommer også. Dagen er ikke lagt ut ennå.' : 'Disse kommer. Dagene er ikke lagt ut ennå.'}
                </Text>
                <Text variant="callout">{f.lineup.join(', ')}</Text>
              </View>
            ) : null}
            {!withActs.length && !f.lineup.length ? <Note>Programmet er ikke lagt ut ennå.</Note> : f.more ? <Note>Det kommer mer. Festivalen har ikke lagt ut alt ennå.</Note> : null}
          </Card>

          {f.tables ? (
            <Card style={{ gap: spacing.md }}>
              <Heading icon="users" title={`Bord for ${f.tables.min}${f.tables.max > f.tables.min ? ` til ${f.tables.max}` : ''}`} />
              <TablePrices plan={preset.plan} />
              {f.tables.included.length ? (
                <View style={{ gap: spacing.sm }}>
                  <Text variant="subhead" color="textSecondary">
                    Med i bordplassen
                  </Text>
                  {f.tables.included.map((x) => (
                    <Bullet key={x} text={x} icon="check" />
                  ))}
                </View>
              ) : null}
            </Card>
          ) : null}

          {f.tickets.length || preset.plan.links.length ? (
            <Card style={{ gap: spacing.md }}>
              <Heading icon="tag" title="Billetter" />
              {f.tickets.map((x) => (
                <View key={x.label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
                  <Text variant="callout" style={{ flex: 1 }}>
                    {x.label}
                  </Text>
                  <Text variant="callout">{formatKr(x.ore)}</Text>
                </View>
              ))}
              {!f.tickets.length ? <Note>Vi har ikke funnet prisene ennå.</Note> : null}
              <PlanLinks links={preset.plan.links} />
            </Card>
          ) : null}

          {f.facts.length ? (
            <Card style={{ gap: spacing.md }}>
              <Heading icon="info" title="Greit å vite" />
              {f.facts.map((x) => (
                <Bullet key={x} text={x} />
              ))}
            </Card>
          ) : null}

          <Card muted style={{ gap: spacing.xs }}>
            <Text variant="callout">Foreløpig oversikt</Text>
            <Note>
              {f.checked ? `Sjekket ${formatDayMonth(f.checked)} ${f.checked.slice(0, 4)}. ` : ''}Datoer, program og priser kan endre seg, så se på festivalens egen side før dere bestiller.
            </Note>
            {f.sources.length ? <Note>Kilde: {[...new Set(f.sources.map(host))].join(', ')}</Note> : null}
          </Card>
        </View>
      </ScreenScroll>
      <BottomBar>
        <Button variant="ink" title="Lag plan" onPress={() => plan()} accessibilityHint={`Planlegg ${f.name} med gjengen`} />
      </BottomBar>
    </Screen>
  );
}
