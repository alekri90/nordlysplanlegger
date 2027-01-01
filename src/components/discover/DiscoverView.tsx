import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { ImageCard } from '@/components/create/ImageCard';
import { Filters } from '@/components/discover/Filters';
import { IdeaCard } from '@/components/discover/IdeaCard';
import { IdeaGrid } from '@/components/discover/IdeaGrid';
import { IdeaOfTheDay } from '@/components/discover/IdeaOfTheDay';
import { Shelf } from '@/components/discover/Shelf';
import { useIdeas, useToday } from '@/components/discover/useIdeas';
import { ArtistRow, FestivalCard, FestivalRow, openFestival } from '@/components/festival/CatalogViews';
import { ConcertRow, openConcert } from '@/components/festival/ConcertViews';
import { ThingRow } from '@/components/festival/ShowViews';
import { SuggestionForMyGang } from '@/components/group/GangSuggestion';
import { ActivityCard, openPlace, PlaceRow } from '@/components/places/PlaceViews';
import { RouteCard, RouteLink } from '@/components/places/RouteList';
import { KitchenCard, openRestaurant, RestaurantRow } from '@/components/restaurants/RestaurantViews';
import { useFrame } from '@/components/shell/frame';
import { Button, Card, Divider, Icon, Input, PressableScale, SectionHeader, Text, TileGrid, ToneTile } from '@/components/ui';
import { useConcertCatalog } from '@/data/concerts';
import { useFestivalCatalog } from '@/data/festivals';
import { useEvents, useInterest } from '@/data/hooks';
import { usePlaceCatalog } from '@/data/places';
import { useRestaurantCatalog } from '@/data/restaurants';
import { useShowCatalog } from '@/data/shows';
import type { PlannerEvent } from '@/data/types';
import { CATALOG, findIdeas, ideaByTitle, ideaCover, ideasOfTheDay, rightNow, THEMES, tonight, type FilterId, type Idea } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { formatDayMonth, today } from '@/lib/dates';
import { foodKey, ideaKey, placeKey } from '@/lib/done';
import { searchConcerts } from '@/lib/concertCatalog';
import { artistsAt, festivalArtists, searchArtists, searchFestivals } from '@/lib/festivalCatalog';
import { groupPhoto, INSPIRATION_GROUPS } from '@/lib/inspiration';
import { activitiesIn, opensAgain, placesInOrder, searchPlaces, type PlaceActivityId } from '@/lib/placeCatalog';
import { inOrder, kitchensAsked, kitchensIn, searchRestaurants } from '@/lib/restaurantCatalog';
import { ROUTE_LISTS, searchLists } from '@/lib/routes';
import { searchShows } from '@/lib/showCatalog';
import { earlierPlans } from '@/lib/tempting';
import { highlights, shelfThings, showOnKind } from '@/lib/whatsOn';
import { useCreateDraft } from '@/state/createDraft';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

/** So many festivals and artists are shown among the ideas. */
const HITS = 4;

/** What there are places for that comes first on the shelf, unless all of it is closed for the season. */
const OUT: PlaceActivityId[] = ['gokart', 'bowling', 'sauna', 'climbing', 'escape_room', 'waterpark', 'paintball', 'ski', 'climbing_park', 'paddling', 'padel', 'minigolf', 'trampoline', 'skating'];

/** After the lists of routes on the shelf for walks, all year: a path is never closed. */
const WALKS: PlaceActivityId[] = ['waffles', 'coast', 'waterfall', 'summit', 'forest', 'trail_cafe', 'coast_stay'];

/** Colleagues and the holidays are among the themes above already. */
const COMPANY = INSPIRATION_GROUPS.filter((g) => g.id !== 'colleagues' && g.id !== 'holidays');

/**
 * Oppdag — something to say yes to: where to look, the idea of the day, what fits now and what can happen tonight, then
 * everything by mood. A tap opens the activity, and from there it is one step to finding a day. Put a heart
 * on two or more, and a gang can vote. Everything is local: it changes with the date, not with a server.
 *
 * It stands beside «Lag selv» under + (create/index.tsx), where it goes into the plan being made, and as a page of its own on
 * a computer.
 */
export function DiscoverView({ planning, onAgain }: { /** Under +: for these people, and without a heading of its own. */ planning?: boolean; /** Under +: the plan is filled in there. */ onAgain?: () => void }) {
  const colors = useColors();
  const me = useMe();
  const day = useToday();
  const ideas = useIdeas();
  const events = useEvents();
  const wide = useFrame().kind === 'shell';
  const groupId = useCreateDraft((d) => (planning ? d.groupId : null));
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<FilterId[]>([]);
  const searching = !!query.trim() || filters.length > 0;
  const { done } = ideas.done;
  /** «Bare nytt for meg» goes for the places as well; the other choices are about the ideas. */
  const fresh = filters.includes('new');
  const ideasOnly = filters.some((f) => f !== 'new');

  const daily = useMemo(() => ideasOfTheDay(day), [day]);
  // The idea of the day is not on the shelves below it as well.
  const now = useMemo(() => rightNow(day, 11).filter((i) => i !== daily[0]), [day, daily]);
  const evening = useMemo(() => tonight(day, 9).filter((i) => i !== daily[0]), [day, daily]);
  // For a gang: what they have done, not what you have done with others.
  const again = useMemo(() => earlierPlans((events.data ?? []).filter((e) => !groupId || e.groupId === groupId), me?.id, today(), 8), [events.data, me?.id, groupId]);
  const found = useMemo(() => (searching ? findIdeas({ query, filters, today: day, isDone: (i) => done.has(ideaKey(i)) }) : []), [searching, query, filters, day, done]);

  // Festivals, concerts and who plays there answer to a name or a place, not to «I kveld» or «Gratis».
  const { festivals } = useFestivalCatalog();
  const { concerts } = useConcertCatalog();
  const { shows } = useShowCatalog();
  const interest = useInterest().data;
  const festivalHits = useMemo(() => {
    const q = query.trim();
    if (q.length < 3 || ideasOnly) return null;
    const hits = { festivals: searchFestivals(festivals, q), concerts: searchConcerts(concerts, q) };
    // A concert is found by who plays there: only those at the festivals are left.
    const artists = searchArtists(artistsAt(festivals), q);
    return hits.festivals.length || hits.concerts.length || artists.length ? { ...hits, artists } : null;
  }, [query, ideasOnly, festivals, concerts]);

  // Places answer to a name, a town or what you can do there.
  const { places } = usePlaceCatalog();
  const placeHits = useMemo(() => {
    const q = query.trim();
    return q.length < 3 || ideasOnly ? [] : placesInOrder(searchPlaces(places, q).filter((p) => !fresh || !done.has(placeKey(p))), today());
  }, [query, ideasOnly, fresh, done, places]);
  const outings = useMemo(() => {
    const open = new Set(activitiesIn(places.filter((p) => !opensAgain(p, today()))).map((x) => x.activity.id));
    const all = activitiesIn(places);
    return OUT.filter((id) => open.has(id)).map((id) => all.find((x) => x.activity.id === id)!).slice(0, 10);
  }, [places]);

  const walks = useMemo(() => {
    const all = activitiesIn(places);
    return WALKS.map((id) => all.find((x) => x.activity.id === id)).filter((x) => x !== undefined);
  }, [places]);
  const listHits = useMemo(() => (query.trim().length < 3 || ideasOnly ? [] : searchLists(query)), [query, ideasOnly]);

  // So do the restaurants, and to a kitchen: «thai», «pizza».
  const { restaurants } = useRestaurantCatalog();
  const restaurantHits = useMemo(() => {
    const q = query.trim();
    return q.length < 3 || ideasOnly ? [] : inOrder(searchRestaurants(restaurants, q).filter((r) => !fresh || !done.has(foodKey(r))), { kitchens: kitchensAsked(q), meals: [] }, today());
  }, [query, ideasOnly, fresh, done, restaurants]);
  const kitchens = useMemo(() => kitchensIn(restaurants).slice(0, 10), [restaurants]);

  // Where friends are going comes first, then what is next.
  const shelf = useMemo(() => {
    const withFriends = festivals.filter((f) => interest?.friends[f.id]?.length);
    return [...withFriends, ...festivals.filter((f) => f.start && festivalArtists(f).length && !withFriends.includes(f))].slice(0, 10);
  }, [festivals, interest]);

  // The weekend, or the next one on a Sunday. Where friends are going is always among the few that are shown.
  const on = useMemo(() => shelfThings({ festivals, concerts, shows }, today()), [festivals, concerts, shows]);
  const onFew = useMemo(() => highlights(on.things, HITS, (t) => !!interest?.friends[t.id]?.length), [on, interest]);
  const showHits = useMemo(() => (query.trim().length < 3 || ideasOnly ? [] : searchShows(shows, query)), [query, ideasOnly, shows]);

  const card = (i: Idea) => <IdeaCard key={i.title} idea={i} onOpen={ideas.show} done={ideas.isDone(i)} favorite={ideas.isFavorite(i)} onFavorite={ideas.toggleFavorite} />;
  const planOwn = () => {
    const title = query.trim().replace(/^./, (c) => c.toUpperCase());
    useCreateDraft.getState().startFromIdea({ title, kit: null, again: null }, me?.id);
    router.push('/create/when');
  };
  const repeat = (e: PlannerEvent) => {
    useCreateDraft.getState().duplicateEvent(e, me?.id);
    if (onAgain) onAgain();
    else router.push('/create');
  };

  const top = (
    <View style={{ paddingTop: wide ? 0 : spacing.lg, gap: spacing.md, marginBottom: spacing.xl }}>
      {planning ? null : (
        <View>
          <Text variant="title1" accessibilityRole="header">
            Oppdag
          </Text>
          <Text variant="body" color="textSecondary" style={{ marginTop: 2 }}>
            Finn noe dere har lyst på, og samle gjengen.
          </Text>
        </View>
      )}
      <Input icon="search" placeholder="Søk etter aktivitet, mat eller artist" value={query} onChangeText={setQuery} clearable accessibilityLabel="Søk etter aktivitet, sted, restaurant, festival, konsert eller artist" returnKeyType="search" />
      <Filters chosen={filters} onChange={setFilters} anyDone={done.size > 0} />
    </View>
  );

  if (searching) {
    return (
      <>
        <IdeaGrid
          ideas={found}
          onOpen={ideas.show}
          isDone={ideas.isDone}
          isFavorite={ideas.isFavorite}
          onFavorite={ideas.toggleFavorite}
          header={
            <>
              {top}
              {festivalHits ? (
                <View style={{ marginBottom: spacing.xl }}>
                  <SectionHeader title="Festivaler og konserter" action="Se alle" onAction={() => router.push({ pathname: '/festivaler', params: { q: query.trim(), ...(!festivalHits.festivals.length && { vis: festivalHits.concerts.length ? 'konserter' : 'artister' }) } })} />
                  {festivalHits.festivals.slice(0, HITS).map((f, i) => (
                    <View key={f.id}>
                      {i ? <Divider /> : null}
                      <FestivalRow festival={f} onPress={() => openFestival(f)} friends={interest?.friends[f.id]} mine={interest?.mine[f.id]} />
                    </View>
                  ))}
                  {festivalHits.concerts.slice(0, HITS).map((c, i) => (
                    <View key={c.id}>
                      {i || festivalHits.festivals.length ? <Divider /> : null}
                      <ConcertRow concert={c} onPress={() => openConcert(c)} friends={interest?.friends[c.id]} mine={interest?.mine[c.id]} />
                    </View>
                  ))}
                  {festivalHits.artists.slice(0, HITS).map((a, i) => (
                    <View key={a.name}>
                      {i || festivalHits.festivals.length || festivalHits.concerts.length ? <Divider /> : null}
                      <ArtistRow artist={a} />
                    </View>
                  ))}
                </View>
              ) : null}
              {showHits.length ? (
                <View style={{ marginBottom: spacing.xl }}>
                  <SectionHeader title="Teater, show og kamper" action="Hva skjer" onAction={() => router.push('/skjer')} />
                  {showHits.slice(0, HITS).map((s, i) => (
                    <View key={s.id}>
                      {i ? <Divider /> : null}
                      <ThingRow thing={{ key: s.id, id: s.id, kind: showOnKind(s.kind), what: 'show', show: s, at: s.dates[0], date: s.dates[0].date, time: s.dates[0].time, town: s.town, title: s.title }} withDay friends={interest?.friends[s.id]} mine={interest?.mine[s.id]} />
                    </View>
                  ))}
                </View>
              ) : null}
              {placeHits.length ? (
                <View style={{ marginBottom: spacing.xl }}>
                  <SectionHeader title="Steder i Agder" action={placeHits.length > HITS ? `Se alle ${placeHits.length}` : undefined} onAction={placeHits.length > HITS ? () => router.push({ pathname: '/steder', params: { q: query.trim(), ...(fresh && { nytt: '1' }) } }) : undefined} />
                  {listHits.map((l) => (
                    <View key={l.id}>
                      <RouteLink list={l} state={ideas.done} />
                      <Divider />
                    </View>
                  ))}
                  {placeHits.slice(0, HITS).map((p, i) => (
                    <View key={p.id}>
                      {i ? <Divider /> : null}
                      <PlaceRow place={p} been={done.has(placeKey(p))} onPress={() => openPlace(p)} />
                    </View>
                  ))}
                </View>
              ) : null}
              {restaurantHits.length ? (
                <View style={{ marginBottom: spacing.xl }}>
                  <SectionHeader title="Spisesteder" action={restaurantHits.length > HITS ? `Se alle ${restaurantHits.length}` : undefined} onAction={restaurantHits.length > HITS ? () => router.push({ pathname: '/spisesteder', params: { q: query.trim(), ...(fresh && { nytt: '1' }) } }) : undefined} />
                  {restaurantHits.slice(0, HITS).map((r, i) => (
                    <View key={r.id}>
                      {i ? <Divider /> : null}
                      <RestaurantRow restaurant={r} been={done.has(foodKey(r))} onPress={() => openRestaurant(r)} />
                    </View>
                  ))}
                </View>
              ) : null}
              {found.length ? (
                <SectionHeader
                  title={found.length === 1 ? '1 idé' : `${found.length} ideer`}
                  action="Nullstill"
                  onAction={() => {
                    setQuery('');
                    setFilters([]);
                  }}
                />
              ) : null}
            </>
          }
          empty={festivalHits || showHits.length || placeHits.length || restaurantHits.length ? null : (
            <Card muted style={{ gap: spacing.md }}>
              <Text variant="headline">{fresh && query.trim() ? `Ikke noe nytt på «${query.trim()}»` : query.trim() ? `Vi har ikke «${query.trim()}» ennå` : 'Ingen treff med alt dette'}</Text>
              <Text variant="subhead" color="textSecondary">
                {fresh && query.trim() ? 'Det du har gjort, er skjult.' : query.trim() ? 'Det betyr ikke at dere ikke kan gjøre det.' : 'Ta bort ett valg, så dukker det opp mer.'}
              </Text>
              {fresh && query.trim() ? <Button title="Vis det også" variant="secondary" size="md" onPress={() => setFilters(filters.filter((f) => f !== 'new'))} /> : query.trim() ? <Button title={`Planlegg «${query.trim()}»`} variant="ink" size="md" onPress={planOwn} /> : <Button title="Nullstill" variant="secondary" size="md" onPress={() => setFilters([])} />}
            </Card>
          )}
        />
        {ideas.sheets}
      </>
    );
  }

  return (
    <>
      <IdeaGrid
        ideas={[]}
        onOpen={ideas.show}
        isDone={ideas.isDone}
        isFavorite={ideas.isFavorite}
        onFavorite={ideas.toggleFavorite}
        header={
          <>
            {top}
            <Ways style={{ marginBottom: spacing.xl }} />
            <IdeaOfTheDay ideas={daily} onOpen={ideas.show} onStart={(i) => ideas.start(i)} isFavorite={ideas.isFavorite} onFavorite={ideas.toggleFavorite} />

            {groupId ? null : <SuggestionForMyGang style={{ marginTop: spacing.xxxl }} />}

            <View style={{ marginTop: spacing.xxxl }}>
              <SectionHeader title={on.title} action={on.weekend && on.things.length > onFew.length ? `Se alle ${on.things.length}` : 'Se mer'} onAction={() => router.push('/skjer')} />
              {onFew.map((t, i) => (
                <View key={t.key}>
                  {i ? <Divider /> : null}
                  <ThingRow thing={t} withDay friends={interest?.friends[t.id]} mine={interest?.mine[t.id]} />
                </View>
              ))}
            </View>

            <Shelf title="Festivaler på Sørlandet" subtitle="Datoer, program og artister. Foreløpig oversikt." action="Se alle" onAction={() => router.push('/festivaler')}>
              {shelf.map((f) => (
                <FestivalCard key={f.id} festival={f} onPress={() => openFestival(f)} friends={interest?.friends[f.id]} />
              ))}
            </Shelf>

            <Shelf title="Steder i Agder" subtitle="Hvor dere kan gjøre det, med pris og lenke." action={`Se alle ${places.length}`} onAction={() => router.push('/steder')}>
              {outings.map((x) => (
                <ActivityCard key={x.activity.id} activity={x.activity} count={x.count} onPress={() => router.push({ pathname: '/steder', params: { hva: x.activity.id } })} />
              ))}
            </Shelf>

            <Shelf title="Ut på tur i Agder" subtitle="Turer, hytter og vafler. Huk av etter hvert." action="Se alle" onAction={() => router.push({ pathname: '/steder', params: { gruppe: 'tour' } })}>
              {ROUTE_LISTS.map((l) => (
                <RouteCard key={l.id} list={l} state={ideas.done} />
              ))}
              {walks.map((x) => (
                <ActivityCard key={x.activity.id} activity={x.activity} count={x.count} onPress={() => router.push({ pathname: '/steder', params: { hva: x.activity.id } })} />
              ))}
            </Shelf>

            <Shelf title="Spisesteder" subtitle="Fra Mandal til Arendal, etter hva dere har lyst på." action={`Se alle ${restaurants.length}`} onAction={() => router.push('/spisesteder')}>
              {kitchens.map((x) => (
                <KitchenCard key={x.id} id={x.id} count={x.count} onPress={() => router.push({ pathname: '/spisesteder', params: { kjokken: x.id } })} />
              ))}
            </Shelf>

            <Shelf title="Passer nå" subtitle="Ting som hører til akkurat denne tiden av året.">
              {now.map(card)}
            </Shelf>

            <Vote ideas={ideas.favorites} onVote={ideas.vote} render={card} wide={wide} />

            <Shelf title="Lett å få til i kveld" subtitle="Lite å ordne. En tur på butikken holder." action="Se alle" onAction={() => router.push('/ideas/i-kveld')}>
              {evening.map(card)}
            </Shelf>

            <View style={{ marginTop: spacing.xxxl }}>
              <SectionHeader title="Hva har dere lyst på?" action={`Se alle ${CATALOG.length}`} onAction={() => router.push('/ideas/alle')} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
                {THEMES.map((t) => (
                  <View key={t.id} style={{ flexBasis: wide ? '18%' : '47%', flexGrow: 1 }}>
                    <ImageCard uri={ideaCover(ideaByTitle(t.cover)!)} label={t.label} onPress={() => router.push(`/ideas/${t.id}`)} aspectRatio={1.45} width="100%" />
                  </View>
                ))}
              </View>
            </View>

            {again.length ? (
              <Shelf title="Gjør det igjen" subtitle="Samme bilde, sted og folk som sist.">
                {again.map((e) => (
                  <PressableScale key={e.id} onPress={() => repeat(e)} scaleTo={0.97} accessibilityRole="button" accessibilityLabel={`Gjør ${e.title} igjen`} style={{ gap: spacing.sm }}>
                    <Image source={{ uri: thumb(e.coverImageUrl, 500) }} style={{ aspectRatio: 1.2, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
                    <View>
                      <Text variant="callout" numberOfLines={1}>
                        {e.title}
                      </Text>
                      <Text variant="caption" color="textSecondary" numberOfLines={1}>
                        {e.selectedDate ? `Sist ${formatDayMonth(e.selectedDate)}` : 'Gjort før'}
                      </Text>
                    </View>
                  </PressableScale>
                ))}
              </Shelf>
            ) : null}

            <Shelf title="Hvem skal være med?">
              {COMPANY.map((g) => (
                <ImageCard key={g.id} uri={groupPhoto(g)} label={g.label} onPress={() => router.push(`/ideas/${g.id}`)} width="100%" />
              ))}
            </Shelf>
          </>
        }
      />
      {ideas.sheets}
    </>
  );
}

/** Straight to what they are looking for. */
function Ways({ style }: { style?: StyleProp<ViewStyle> }) {
  const wide = useFrame().kind === 'shell';
  const tiles = [
    <ToneTile key="music" ion="musical-notes-outline" tone="Rose" label="Festivaler og konserter" onPress={() => router.push('/festivaler')} />,
    <ToneTile key="food" ion="restaurant-outline" tone="Mint" label="Spisesteder" onPress={() => router.push('/spisesteder')} />,
    <ToneTile key="places" icon="map-pin" tone="Sky" label="Steder" onPress={() => router.push('/steder')} />,
    <ToneTile key="walks" ion="walk-outline" tone="Peach" label="Ut på tur" onPress={() => router.push({ pathname: '/steder', params: { gruppe: 'tour' } })} />,
    <ToneTile key="tonight" icon="moon" tone="Lilac" label="Lett i kveld" onPress={() => router.push('/ideas/i-kveld')} />,
    <ToneTile key="favorites" icon="heart" tone="Rose" label="Favoritter" onPress={() => router.push('/ideas/favoritter')} />,
  ];
  if (wide) return <View style={[{ flexDirection: 'row', gap: spacing.md }, style]}>{tiles}</View>;
  return (
    <View style={style}>
      <TileGrid>{tiles}</TileGrid>
    </View>
  );
}

/** The favourites, and letting a gang choose between them. Before there are any: what the heart is for. */
function Vote({ ideas, onVote, render, wide }: { ideas: Idea[]; onVote: () => void; render: (i: Idea) => React.ReactElement; wide: boolean }) {
  const colors = useColors();
  if (!ideas.length) {
    return (
      <Card muted style={{ marginTop: spacing.xxxl, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="heart" size={19} color="primaryOnSoft" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="headline">Vanskelig å bli enige?</Text>
          <Text variant="footnote" color="textSecondary">
            Sett hjerte på to eller flere, og la gjengen stemme.
          </Text>
        </View>
      </Card>
    );
  }
  return (
    <View>
      <Shelf title="Favorittene dine">{ideas.map(render)}</Shelf>
      {ideas.length > 1 ? (
        <Button title="La gjengen stemme" icon="bar-chart-2" variant="ink" size="md" fullWidth={!wide} onPress={onVote} style={{ marginTop: spacing.md, alignSelf: wide ? 'flex-start' : undefined }} />
      ) : (
        <Text variant="footnote" color="textSecondary" style={{ marginTop: spacing.md }}>
          Sett hjerte på én til, så kan gjengen stemme.
        </Text>
      )}
    </View>
  );
}
