import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { ArtistRow, FestivalRow, openFestival } from '@/components/festival/CatalogViews';
import { PlaceAndTime } from '@/components/festival/PlaceAndTime';
import { Card, Chip, Divider, Header, Input, PageTitle, Screen, ScreenScroll, Segmented, Text } from '@/components/ui';
import { useFestivalCatalog } from '@/data/festivals';
import { useInterest } from '@/data/hooks';
import { formatDayMonth, monthTitle } from '@/lib/dates';
import { artistsAt, FESTIVAL_KINDS, searchArtists, searchFestivals, type CatalogFestival, type FestivalKind } from '@/lib/festivalCatalog';
import { ANY_TIME, inPeriod, isAnyTime, monthsIn, townsIn, type Period } from '@/lib/happenings';
import { spacing } from '@/theme';

type View_ = 'festivals' | 'artists';

/** The festivals on Sørlandet by month, and everybody who plays at them. */
export default function Festivals() {
  const params = useLocalSearchParams<{ q?: string; vis?: string }>();
  const { festivals: all, updated } = useFestivalCatalog();
  const interest = useInterest().data;
  const [town, setTown] = useState<string[]>([]);
  const [period, setPeriod] = useState<Period>(ANY_TIME);
  /** Only those I or my friends have tapped. */
  const [ours, setOurs] = useState(false);
  const [view, setView] = useState<View_>(params.vis === 'artister' ? 'artists' : 'festivals');
  const [query, setQuery] = useState(params.q ?? '');
  const [kind, setKind] = useState<FestivalKind | null>(null);

  const marked = useMemo(() => new Set([...Object.keys(interest?.mine ?? {}), ...Object.keys(interest?.friends ?? {})]), [interest]);
  const someMarked = all.some((f) => marked.has(f.id));
  const festivals = useMemo(() => all.filter((f) => (!town.length || town.includes(f.town)) && inPeriod(f, period) && (!ours || marked.has(f.id))), [all, town, period, ours, marked]);
  const narrowed = !!town.length || !isAnyTime(period) || ours || !!kind;
  const showAll = () => {
    setTown([]);
    setPeriod(ANY_TIME);
    setOurs(false);
    setKind(null);
  };

  const artists = useMemo(() => artistsAt(festivals), [festivals]);
  const typed = !!query.trim();
  const shownArtists = typed ? searchArtists(artists, query) : artists;
  const named = typed ? searchFestivals(festivals, query) : festivals;
  const shown = kind ? named.filter((f) => f.kind === kind) : named;
  const months = useMemo(() => {
    const by = new Map<string, CatalogFestival[]>();
    for (const f of shown) by.set(f.month, [...(by.get(f.month) ?? []), f]);
    return [...by];
  }, [shown]);

  const other = view === 'festivals' ? shownArtists.length : named.length;
  return (
    <Screen>
      <Header />
      <ScreenScroll bottomInset={spacing.huge}>
        <PageTitle title="Festivaler på Sørlandet" subtitle={`Foreløpig oversikt, oppdatert ${formatDayMonth(updated)} ${updated.slice(0, 4)}. Datoer og program kan endre seg.`} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          <Input icon="search" value={query} onChangeText={setQuery} placeholder="Søk etter festival, sted eller artist" clearable accessibilityLabel="Søk etter festival, sted eller artist" returnKeyType="search" />
          <Segmented<View_>
            items={[
              { id: 'festivals', label: `Festivaler (${named.length})` },
              { id: 'artists', label: `Artister (${shownArtists.length})` },
            ]}
            value={view}
            onChange={setView}
          />
          <PlaceAndTime towns={townsIn(all)} town={town} onTown={setTown} months={monthsIn(all)} period={period} onPeriod={setPeriod} hits={view === 'festivals' ? shown.length : shownArtists.length}>
            {someMarked ? <Chip label="Venner og meg" icon="users" selected={ours} onPress={() => setOurs(!ours)} accessibilityHint="Bare dem du eller vennene dine har merket" /> : null}
            {view === 'festivals' ? FESTIVAL_KINDS.map((k) => <Chip key={k.id} label={k.label} selected={kind === k.id} onPress={() => setKind(kind === k.id ? null : k.id)} />) : null}
          </PlaceAndTime>
          {view === 'festivals' ? (
            <>
              {months.map(([month, those]) => (
                <View key={month} style={{ marginTop: spacing.md }}>
                  <Text variant="title3" accessibilityRole="header" style={{ marginBottom: spacing.xs }}>
                    {monthTitle(month)}
                  </Text>
                  {those.map((f, i) => (
                    <View key={f.id}>
                      {i ? <Divider /> : null}
                      <FestivalRow festival={f} onPress={() => openFestival(f)} friends={interest?.friends[f.id]} mine={interest?.mine[f.id]} />
                    </View>
                  ))}
                </View>
              ))}
            </>
          ) : (
            <View>
              {shownArtists.map((a, i) => (
                <View key={a.name}>
                  {i ? <Divider /> : null}
                  <ArtistRow artist={a} onOpen={openFestival} />
                </View>
              ))}
            </View>
          )}
          {!(view === 'festivals' ? shown.length : shownArtists.length) ? (
            <Card muted style={{ gap: spacing.sm }}>
              <Text variant="headline">Ingen treff her</Text>
              <Text variant="subhead" color="textSecondary">
                {typed && other
                  ? view === 'festivals'
                    ? `Det er ${other} treff under Artister.`
                    : `Det er ${other} treff under Festivaler.`
                  : narrowed
                    ? 'Prøv et annet sted eller en annen tid.'
                    : view === 'artists'
                    ? 'Mange festivaler har ikke lagt ut alle artistene ennå.'
                    : 'Prøv et annet navn eller sted.'}
              </Text>
              {typed && other ? <Chip label={view === 'festivals' ? 'Se artister' : 'Se festivaler'} onPress={() => setView(view === 'festivals' ? 'artists' : 'festivals')} style={{ alignSelf: 'flex-start' }} /> : narrowed ? <Chip label="Vis alle" onPress={showAll} style={{ alignSelf: 'flex-start' }} /> : null}
            </Card>
          ) : null}
        </View>
      </ScreenScroll>
    </Screen>
  );
}
