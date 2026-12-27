import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Shelf } from '@/components/discover/Shelf';
import { useDone } from '@/components/discover/useDone';
import { PlaceAndTime } from '@/components/festival/PlaceAndTime';
import { ActivityCard, openPlace, PlaceRow } from '@/components/places/PlaceViews';
import { openRoutes, RouteCard, RouteLinks } from '@/components/places/RouteList';
import { Button, Card, Chip, Divider, Header, Input, PageTitle, Screen, ScreenScroll, SectionHeader, Text } from '@/components/ui';
import { usePlaceCatalog } from '@/data/places';
import { formatDayMonth, today } from '@/lib/dates';
import { placeKey } from '@/lib/done';
import { townsIn } from '@/lib/happenings';
import { activitiesIn, inSeasonNow, PLACE_GROUPS, placeActivity, placesInOrder, placesWith, searchPlaces, type PlaceActivityId, type PlaceGroupId } from '@/lib/placeCatalog';
import { oneParam } from '@/lib/oneParam';
import { listOfActivity, routeList } from '@/lib/routes';
import { usePaged } from '@/lib/usePaged';
import { spacing } from '@/theme';

/** So many rows at a time. */
const PAGE = 40;

/** Where to do it in Agder: by activity first, then everything that fits what is chosen. */
export default function Places() {
  const params = useLocalSearchParams<{ q?: string; hva?: string; gruppe?: string; nytt?: string }>();
  const { places: all, updated } = usePlaceCatalog();
  const day = today();
  const asked = (oneParam(params.hva) ?? '').split(',').map((id) => placeActivity(id)).filter((a) => a !== undefined);
  const [query, setQuery] = useState(oneParam(params.q) ?? '');
  const [town, setTown] = useState<string[]>([]);
  const [group, setGroup] = useState<PlaceGroupId | null>(asked[0]?.group ?? PLACE_GROUPS.find((g) => g.id === oneParam(params.gruppe))?.id ?? null);
  /** One of them or several, all in that group. */
  const [activities, setActivities] = useState<PlaceActivityId[]>(asked.map((a) => a.id));
  /** Without those that are closed for the season. */
  const [open, setOpen] = useState(false);
  /** Without those you have been to. */
  const [fresh, setFresh] = useState(oneParam(params.nytt) === '1');
  const state = useDone();
  const { done } = state;
  const anyBeen = useMemo(() => all.some((p) => done.has(placeKey(p))), [all, done]);

  const typed = query.trim();
  const near = useMemo(() => {
    const fits = all.filter((p) => (!town.length || town.includes(p.town)) && (!open || inSeasonNow(p, day)) && (!fresh || !done.has(placeKey(p))));
    return typed ? searchPlaces(fits, typed) : fits;
  }, [all, town, open, fresh, done, typed, day]);
  const list = useMemo(() => {
    const ids = activities.length ? activities : group ? activitiesIn(all).filter((x) => x.activity.group === group).map((x) => x.activity.id) : null;
    return placesInOrder(ids ? placesWith(near, ids) : near, day);
  }, [near, activities, group, all, day]);
  const rows = usePaged(list, PAGE, [typed, town, group, activities, open, fresh].join('|'));

  /** What there is of each activity where they are looking. */
  const counts = activitiesIn(near);
  const narrowed = !!typed || !!town.length || !!group || open || fresh;
  const choose = (id: PlaceActivityId) => {
    const own = listOfActivity(id);
    if (own) return openRoutes(own.id);
    setGroup(placeActivity(id)!.group);
    setActivities([id]);
  };
  const showAll = () => {
    setQuery('');
    setTown([]);
    setGroup(null);
    setActivities([]);
    setOpen(false);
    setFresh(false);
  };
  return (
    <Screen>
      <Header />
      <ScreenScroll bottomInset={spacing.huge}>
        <PageTitle title="Steder i Agder" subtitle={`Gokart, badstue, turer og mye mer. Foreløpig oversikt, oppdatert ${formatDayMonth(updated)} ${updated.slice(0, 4)}.`} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          <Input icon="search" value={query} onChangeText={setQuery} placeholder="Søk etter sted eller aktivitet" clearable accessibilityLabel="Søk etter sted eller aktivitet" returnKeyType="search" />
          <PlaceAndTime towns={townsIn(all)} town={town} onTown={setTown} hits={list.length}>
            <Chip label="Åpent denne måneden" selected={open} onPress={() => setOpen(!open)} accessibilityHint="Skjuler det som er stengt for sesongen" />
            {anyBeen || fresh ? <Chip label="Bare nytt for meg" selected={fresh} onPress={() => setFresh(!fresh)} accessibilityHint="Skjuler stedene du har vært på" /> : null}
            {PLACE_GROUPS.map((g) => (
              <Chip
                key={g.id}
                label={g.label}
                selected={group === g.id}
                onPress={() => {
                  setGroup(group === g.id ? null : g.id);
                  setActivities([]);
                }}
              />
            ))}
          </PlaceAndTime>
          {group ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {/* Those chosen stay, also when there is none of them where they are looking. */}
              {[...counts.filter((x) => x.activity.group === group), ...activities.filter((id) => !counts.some((x) => x.activity.id === id)).map((id) => ({ activity: placeActivity(id)!, count: 0 }))].map((x) => (
                <Chip key={x.activity.id} label={`${x.activity.label} ${x.count}`} selected={activities.includes(x.activity.id)} onPress={() => setActivities(activities.includes(x.activity.id) ? activities.filter((a) => a !== x.activity.id) : [...activities, x.activity.id])} />
              ))}
            </View>
          ) : null}
          {group === 'tour' && !activities.length && !typed ? (
            <Card style={{ paddingVertical: spacing.sm }}>
              <RouteLinks state={state} />
            </Card>
          ) : null}
        </View>

        {narrowed
          ? null
          : PLACE_GROUPS.map((g) => (
              <Shelf key={g.id} title={g.label} action="Se alle" onAction={() => setGroup(g.id)} style={{ marginTop: spacing.xl }}>
                {g.id === 'tour' ? <RouteCard list={routeList('turer')} state={state} /> : null}
                {counts
                  .filter((x) => x.activity.group === g.id && x.activity.id !== 'other')
                  .map((x) => {
                    const own = listOfActivity(x.activity.id);
                    return own ? <RouteCard key={x.activity.id} list={own} state={state} /> : <ActivityCard key={x.activity.id} activity={x.activity} count={x.count} onPress={() => choose(x.activity.id)} />;
                  })}
              </Shelf>
            ))}

        <View style={{ marginTop: narrowed ? spacing.lg : spacing.xxxl }}>
          {list.length ? <SectionHeader title={narrowed ? (list.length === 1 ? '1 sted' : `${list.length} steder`) : `Alle ${list.length} stedene`} action={narrowed ? 'Nullstill' : undefined} onAction={narrowed ? showAll : undefined} /> : null}
          {rows.shown.map((p, i) => (
            <View key={p.id}>
              {i ? <Divider /> : null}
              <PlaceRow place={p} been={done.has(placeKey(p))} wanted={activities} onPress={() => openPlace(p, activities)} />
            </View>
          ))}
          {rows.more ? <Button title="Vis flere" variant="secondary" size="md" onPress={rows.more} style={{ marginTop: spacing.md }} /> : null}
          {!list.length ? (
            <Card muted style={{ gap: spacing.sm }}>
              <Text variant="headline">Ingen treff her</Text>
              <Text variant="subhead" color="textSecondary">
                {group ? 'Prøv et annet sted eller en annen aktivitet.' : 'Prøv et annet navn eller sted.'}
              </Text>
              <Chip label="Vis alle" onPress={showAll} style={{ alignSelf: 'flex-start' }} />
            </Card>
          ) : null}
        </View>
      </ScreenScroll>
    </Screen>
  );
}
