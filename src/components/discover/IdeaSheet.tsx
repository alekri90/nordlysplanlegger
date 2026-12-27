import { Image } from 'expo-image';
import { useMemo } from 'react';
import { ScrollView, View } from 'react-native';

import { GroupBubble } from '@/components/group/GroupBubble';
import { PlaceRow } from '@/components/places/PlaceViews';
import { RouteLink } from '@/components/places/RouteList';
import { RestaurantRow } from '@/components/restaurants/RestaurantViews';
import { Button, Divider, Icon, SectionHeader, Sheet, Text, type IconName } from '@/components/ui';
import { useGroups } from '@/data/hooks';
import { usePlaceCatalog } from '@/data/places';
import { useRestaurantCatalog } from '@/data/restaurants';
import type { Group } from '@/data/types';
import { ACTIVITY_TYPES } from '@/lib/activities';
import { costLabel, ideaCover, peopleLabel, placeLabel, whenLabel, type Idea } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { today } from '@/lib/dates';
import { foodKey, ideaKey, placeKey } from '@/lib/done';
import { placesForIdea, type CatalogPlace, type PlaceActivityId } from '@/lib/placeCatalog';
import { HAS_MOUSE } from '@/lib/pointer';
import { restaurantsForIdea, type Restaurant } from '@/lib/restaurantCatalog';
import { listOfIdea, type RouteListId } from '@/lib/routes';
import { gutter, radius, spacing, useColors } from '@/theme';
import { DoneRow } from './DoneMark';
import { Heart } from './IdeaCard';
import type { UseDone } from './useDone';

/** So many places are named here; the rest are one tap away. */
const PLACES = 3;

/**
 * One activity: what it is, what it takes, and the way to a plan — with a gang (everyone in it is
 * invited) or with whoever you choose later. When there are places to do it, some of them.
 */
export function IdeaSheet({ idea, visible, onClose, onClosed, onStart, onPlace, onPlaces, onRoutes, onRestaurant, onRestaurants, done, favorite, onFavorite }: { idea: Idea | null; visible: boolean; onClose: () => void; onClosed?: () => void; onStart: (idea: Idea, group: Group | null) => void; onPlace: (place: CatalogPlace, wanted: PlaceActivityId[]) => void; /** All of them. */ onPlaces: (wanted: PlaceActivityId[]) => void; /** The page of an activity that is a list of its own. */ onRoutes: (id: RouteListId) => void; onRestaurant: (restaurant: Restaurant) => void; onRestaurants: (title: string) => void; done: UseDone; favorite: boolean; onFavorite: (idea: Idea) => void }) {
  const colors = useColors();
  const groups = useGroups();
  const gangs = groups.data ?? [];
  const { places: allPlaces } = usePlaceCatalog();
  const day = today();
  const { places, activities } = useMemo(() => placesForIdea(allPlaces, idea?.title ?? '', day), [allPlaces, idea, day]);
  const { restaurants: allRestaurants } = useRestaurantCatalog();
  const restaurants = useMemo(() => restaurantsForIdea(allRestaurants, idea?.title ?? '', day), [allRestaurants, idea, day]);
  const list = idea ? listOfIdea(idea.title) : undefined;
  const facts: { icon: IconName; text: string }[] = idea
    ? [
        { icon: 'map-pin', text: placeLabel(idea) },
        { icon: 'tag', text: costLabel(idea) },
        { icon: 'users', text: peopleLabel(idea) },
        ...(whenLabel(idea) ? [{ icon: 'calendar' as const, text: whenLabel(idea)! }] : []),
      ]
    : [];
  return (
    <Sheet visible={visible} onClose={onClose} onClosed={onClosed} title={idea?.title} subtitle={idea?.hook} scroll>
      {idea ? (
        <View>
          <View>
            <Image source={{ uri: thumb(ideaCover(idea), 1000) }} style={{ height: 200, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
            <Heart on={favorite} title={idea.title} onPress={() => onFavorite(idea)} style={{ position: 'absolute', top: 4, right: 4 }} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg }}>
            {facts.map((f) => (
              <View key={f.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, minHeight: 34, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted }}>
                <Icon name={f.icon} size={14} color="textSecondary" />
                <Text variant="footnote">{f.text}</Text>
              </View>
            ))}
          </View>
          {idea.kit ? (
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
              <View style={{ marginTop: 1 }}>
                <Icon name="check-circle" size={16} color="primary" />
              </View>
              <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
                {ACTIVITY_TYPES[idea.kit].description}
              </Text>
            </View>
          ) : null}
          {list ? (
            <View style={{ marginTop: spacing.md }}>
              <RouteLink list={list} state={done} onPress={() => onRoutes(list.id)} />
            </View>
          ) : (
            <DoneRow item={ideaKey(idea)} name={idea.title} state={done} style={{ marginTop: spacing.lg }} />
          )}
          {gangs.length ? (
            <View style={{ marginTop: spacing.xl }}>
              <Text variant="headline" style={{ marginBottom: spacing.sm }}>
                Hvem vil du samle?
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} style={{ marginHorizontal: -gutter }} contentContainerStyle={{ paddingHorizontal: gutter - 8, gap: spacing.xs }}>
                {gangs.map((g) => (
                  <GroupBubble key={g.id} name={g.name} imageUrl={g.coverImageUrl} size={60} onPress={() => onStart(idea, g)} />
                ))}
              </ScrollView>
            </View>
          ) : null}
          <Button title={gangs.length ? 'Velg folk senere' : 'Finn en dag'} variant={gangs.length ? 'secondary' : 'primary'} icon="calendar" onPress={() => onStart(idea, null)} style={{ marginTop: spacing.xl }} />
          {places.length ? (
            <View style={{ marginTop: spacing.xl }}>
              <SectionHeader title="Steder i Agder" action={places.length > PLACES ? `Se alle ${places.length}` : undefined} onAction={places.length > PLACES ? () => (list ? onRoutes(list.id) : onPlaces(activities)) : undefined} />
              {places.slice(0, PLACES).map((p, i) => (
                <View key={p.id}>
                  {i ? <Divider /> : null}
                  <PlaceRow place={p} been={done.done.has(placeKey(p))} wanted={activities} onPress={() => onPlace(p, activities)} />
                </View>
              ))}
            </View>
          ) : null}
          {restaurants.length ? (
            <View style={{ marginTop: spacing.xl }}>
              <SectionHeader title="Spisesteder" action={restaurants.length > PLACES ? `Se alle ${restaurants.length}` : undefined} onAction={restaurants.length > PLACES ? () => onRestaurants(idea.title) : undefined} />
              {restaurants.slice(0, PLACES).map((r, i) => (
                <View key={r.id}>
                  {i ? <Divider /> : null}
                  <RestaurantRow restaurant={r} been={done.done.has(foodKey(r))} onPress={() => onRestaurant(r)} />
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}
