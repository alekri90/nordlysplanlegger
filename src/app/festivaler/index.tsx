import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { ArtistRow, FestivalRow, openFestival } from '@/components/festival/CatalogViews';
import { ConcertRow, openConcert } from '@/components/festival/ConcertViews';
import { PlaceAndTime } from '@/components/festival/PlaceAndTime';
import { Button, Card, Chip, Divider, Header, Input, PageTitle, Screen, ScreenScroll, Segmented, Text } from '@/components/ui';
import { useConcertCatalog } from '@/data/concerts';
import { useFestivalCatalog } from '@/data/festivals';
import { useInterest } from '@/data/hooks';
import { GENRES, searchConcerts, type Genre } from '@/lib/concertCatalog';
import { formatDayMonth, monthTitle } from '@/lib/dates';
import { artistsAt, FESTIVAL_KINDS, searchArtists, searchFestivals, type FestivalKind } from '@/lib/festivalCatalog';
import { ANY_TIME, inPeriod, isAnyTime, monthsIn, townsIn, type Happening, type Period } from '@/lib/happenings';
import { oneParam } from '@/lib/oneParam';
import { usePaged } from '@/lib/usePaged';
import { spacing } from '@/theme';

type Tab = 'festivals' | 'concerts' | 'artists';
const TAB_OF: Record<string, Tab> = { konserter: 'concerts', artister: 'artists' };
const TAB_NAME: Record<Tab, string> = { festivals: 'Festivaler', concerts: 'Konserter', artists: 'Artister' };
/** So many rows at a time. */
const PAGE = 40;

/** What happens on Sørlandet: the festivals and the concerts by month, and everybody who plays. */
export default function Happenings() {
  const params = useLocalSearchParams<{ q?: string; vis?: string }>();
  const { festivals: allFestivals, updated: festivalsRead } = useFestivalCatalog();
  const { concerts: allConcerts, updated: concertsRead } = useConcertCatalog();
  const updated = festivalsRead < concertsRead ? festivalsRead : concertsRead;
  const interest = useInterest().data;
  const [town, setTown] = useState<string[]>([]);
  const [period, setPeriod] = useState<Period>(ANY_TIME);
  /** Only those I or my friends have tapped. */
  const [ours, setOurs] = useState(false);
  const [tab, setTab] = useState<Tab>(TAB_OF[oneParam(params.vis) ?? ''] ?? 'festivals');
  const [query, setQuery] = useState(oneParam(params.q) ?? '');
  const [kind, setKind] = useState<FestivalKind | null>(null);
  const [genre, setGenre] = useState<Genre | null>(null);

  const marked = useMemo(() => new Set([...Object.keys(interest?.mine ?? {}), ...Object.keys(interest?.friends ?? {})]), [interest]);
  const someMarked = [...allFestivals, ...allConcerts].some((x) => marked.has(x.id));
  const narrow = useMemo(() => {
    const fits = (h: Happening & { id: string }) => (!town.length || town.includes(h.town)) && inPeriod(h, period) && (!ours || marked.has(h.id));
    return { festivals: allFestivals.filter(fits), concerts: allConcerts.filter(fits) };
  }, [allFestivals, allConcerts, town, period, ours, marked]);
  const typed = query.trim();
  const found = useMemo(() => {
    const artists = artistsAt(narrow.festivals, narrow.concerts);
    return typed ? { festivals: searchFestivals(narrow.festivals, typed), concerts: searchConcerts(narrow.concerts, typed), artists: searchArtists(artists, typed) } : { ...narrow, artists };
  }, [narrow, typed]);

  const festivals = kind ? found.festivals.filter((f) => f.kind === kind) : found.festivals;
  const concerts = genre ? found.concerts.filter((c) => c.genre === genre) : found.concerts;
  const list: { id: string; month: string }[] = tab === 'festivals' ? festivals : tab === 'concerts' ? concerts : [];
  const key = [tab, typed, town, period.months, period.from, period.to, ours, kind, genre].join('|');
  const rows = usePaged(list, PAGE, key);
  const names = usePaged(tab === 'artists' ? found.artists : [], PAGE, key);
  const hits = tab === 'artists' ? found.artists.length : list.length;
  const more = tab === 'artists' ? names.more : rows.more;
  const months = [...new Set(rows.shown.map((x) => x.month))];

  const where = tab === 'festivals' ? allFestivals : tab === 'concerts' ? allConcerts : [...allFestivals, ...allConcerts];
  const elsewhere = (['festivals', 'concerts', 'artists'] as const).filter((t) => t !== tab && found[t].length);
  const narrowed = !!town.length || !isAnyTime(period) || ours || (tab === 'festivals' && !!kind) || (tab === 'concerts' && !!genre);
  const showAll = () => {
    setTown([]);
    setPeriod(ANY_TIME);
    setOurs(false);
    setKind(null);
    setGenre(null);
  };
  return (
    <Screen>
      <Header />
      <ScreenScroll bottomInset={spacing.huge}>
        <PageTitle title="Festivaler og konserter på Sørlandet" subtitle={`Foreløpig oversikt, oppdatert ${formatDayMonth(updated)} ${updated.slice(0, 4)}. Det kan ha kommet mer, og datoer kan endre seg.`} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          <Input icon="search" value={query} onChangeText={setQuery} placeholder="Søk etter navn, sted eller artist" clearable accessibilityLabel="Søk etter festival, konsert, sted eller artist" returnKeyType="search" />
          <Segmented<Tab> items={(['festivals', 'concerts', 'artists'] as const).map((id) => ({ id, label: `${TAB_NAME[id]} ${found[id].length}` }))} value={tab} onChange={setTab} />
          <PlaceAndTime towns={townsIn(where)} town={town} onTown={setTown} months={monthsIn(where)} period={period} onPeriod={setPeriod} hits={hits}>
            {someMarked ? <Chip label="Venner og meg" icon="users" selected={ours} onPress={() => setOurs(!ours)} accessibilityHint="Bare dem du eller vennene dine har merket" /> : null}
            {tab === 'festivals' ? FESTIVAL_KINDS.map((k) => <Chip key={k.id} label={k.label} selected={kind === k.id} onPress={() => setKind(kind === k.id ? null : k.id)} />) : null}
            {tab === 'concerts'
              ? GENRES.filter((g) => g.id !== 'other' && allConcerts.some((c) => c.genre === g.id)).map((g) => <Chip key={g.id} label={g.label} selected={genre === g.id} onPress={() => setGenre(genre === g.id ? null : g.id)} />)
              : null}
          </PlaceAndTime>
          {months.map((month) => (
            <View key={month} style={{ marginTop: spacing.md }}>
              <Text variant="title3" accessibilityRole="header" style={{ marginBottom: spacing.xs }}>
                {monthTitle(month)}
              </Text>
              {rows.shown
                .filter((x) => x.month === month)
                .map((x, i) => {
                  const f = tab === 'festivals' ? festivals.find((y) => y.id === x.id) : undefined;
                  const c = tab === 'concerts' ? concerts.find((y) => y.id === x.id) : undefined;
                  return (
                    <View key={x.id}>
                      {i ? <Divider /> : null}
                      {f ? <FestivalRow festival={f} onPress={() => openFestival(f)} friends={interest?.friends[f.id]} mine={interest?.mine[f.id]} /> : null}
                      {c ? <ConcertRow concert={c} onPress={() => openConcert(c)} friends={interest?.friends[c.id]} mine={interest?.mine[c.id]} /> : null}
                    </View>
                  );
                })}
            </View>
          ))}
          {tab === 'artists' ? (
            <View>
              {names.shown.map((a, i) => (
                <View key={a.name}>
                  {i ? <Divider /> : null}
                  <ArtistRow artist={a} />
                </View>
              ))}
            </View>
          ) : null}
          {more ? <Button title="Vis flere" variant="secondary" size="md" onPress={more} /> : null}
          {!hits ? (
            <Card muted style={{ gap: spacing.sm }}>
              <Text variant="headline">Ingen treff her</Text>
              <Text variant="subhead" color="textSecondary">
                {typed && elsewhere.length ? `Det er treff under ${elsewhere.map((t) => TAB_NAME[t]).join(' og ')}.` : narrowed ? 'Prøv et annet sted eller en annen tid.' : 'Prøv et annet navn eller sted.'}
              </Text>
              {typed && elsewhere.length ? (
                <Chip label={`Se ${TAB_NAME[elsewhere[0]].toLowerCase()}`} onPress={() => setTab(elsewhere[0])} style={{ alignSelf: 'flex-start' }} />
              ) : narrowed ? (
                <Chip label="Vis alle" onPress={showAll} style={{ alignSelf: 'flex-start' }} />
              ) : null}
            </Card>
          ) : null}
        </View>
      </ScreenScroll>
    </Screen>
  );
}
