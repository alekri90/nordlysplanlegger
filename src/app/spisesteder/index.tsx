import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Shelf } from '@/components/discover/Shelf';
import { useDone } from '@/components/discover/useDone';
import { Link, Note } from '@/components/festival/Bits';
import { PlaceAndTime } from '@/components/festival/PlaceAndTime';
import { KitchenCard, openRestaurant, PraisedCard, RestaurantRow, useVote } from '@/components/restaurants/RestaurantViews';
import { WishSheet } from '@/components/restaurants/WishSheet';
import { BottomBar, Button, Card, Chip, Divider, Header, Input, PageTitle, Screen, ScreenScroll, SectionHeader, Text } from '@/components/ui';
import { useRestaurantCatalog } from '@/data/restaurants';
import { formatDayMonth, today } from '@/lib/dates';
import { foodKey } from '@/lib/done';
import { HAS_MOUSE } from '@/lib/pointer';
import { chooseWhere, fits, inOrder, kitchen, kitchensAsked, kitchensIn, NO_WISHES, praise, readKind, readKitchens, readMeal, searchRestaurants, whereIn, wishCount, type KitchenId, type Restaurant, type Wishes } from '@/lib/restaurantCatalog';
import { oneParam } from '@/lib/oneParam';
import { usePaged } from '@/lib/usePaged';
import { gutter, spacing } from '@/theme';

/** So many rows at a time. */
const PAGE = 40;

/** Where to eat, from Mandal to Arendal: by kitchen, place, price and what matters to the group, and a vote between those they pick out. */
export default function Restaurants() {
  const params = useLocalSearchParams<{ q?: string; kjokken?: string; maltid?: string; slag?: string; anbefalt?: string; nytt?: string }>();
  const { restaurants: all, updated } = useRestaurantCatalog();
  const day = today();
  const [query, setQuery] = useState(oneParam(params.q) ?? '');
  const [wishes, setWishes] = useState<Wishes>(() => {
    const [meal, kind] = [readMeal(oneParam(params.maltid)), readKind(oneParam(params.slag))];
    return { ...NO_WISHES, kitchens: readKitchens(oneParam(params.kjokken)), meals: meal ? [meal] : [], kinds: kind ? [kind] : [], praised: oneParam(params.anbefalt) === '1' };
  });
  const [choosing, setChoosing] = useState(false);
  /** Without those you have been to. */
  const [fresh, setFresh] = useState(oneParam(params.nytt) === '1');
  const { done } = useDone();
  const anyBeen = useMemo(() => all.some((r) => done.has(foodKey(r))), [all, done]);

  const typed = query.trim();
  /** Everything that fits but for the kitchen: that is what the kitchens are counted in. */
  const near = useMemo(() => {
    const open = all.filter((r) => fits(r, { ...wishes, kitchens: [] }, day) && (!fresh || !done.has(foodKey(r))));
    return typed ? searchRestaurants(open, typed) : open;
  }, [all, wishes, fresh, done, typed, day]);
  const list = useMemo(() => {
    const kitchens = [...wishes.kitchens, ...kitchensAsked(typed)];
    return inOrder(near.filter((r) => fits(r, wishes, day)), { kitchens, meals: wishes.meals }, day);
  }, [near, wishes, typed, day]);
  const rows = usePaged(list, PAGE, typed + fresh + JSON.stringify(wishes));

  const { towns, areas } = useMemo(() => whereIn(all), [all]);
  const praised = useMemo(() => inOrder(all.filter((r) => praise(r, day).length), NO_WISHES, day), [all, day]);
  const narrowed = !!typed || !!wishes.where.length || !!wishes.kitchens.length || wishes.praised || fresh || wishCount(wishes) > 0;
  const more = wishCount(wishes);
  const chooseKitchen = (id: KitchenId) => setWishes((w) => ({ ...w, kitchens: w.kitchens.includes(id) ? w.kitchens.filter((k) => k !== id) : [...w.kitchens, id] }));
  const showAll = () => {
    setQuery('');
    setWishes(NO_WISHES);
    setFresh(false);
  };
  return (
    <Screen>
      <Header />
      <ScreenScroll bottomInset={130}>
        <PageTitle title="Spisesteder" subtitle={`Fra Mandal til Arendal. Foreløpig oversikt, oppdatert ${formatDayMonth(updated)} ${updated.slice(0, 4)}.`} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          <Input icon="search" value={query} onChangeText={setQuery} placeholder="Navn, kjøkken eller sted" clearable accessibilityLabel="Søk etter navn, kjøkken eller sted" returnKeyType="search" />
          <PlaceAndTime towns={towns} areas={areas} town={wishes.where} onTown={(next) => setWishes((w) => ({ ...w, where: chooseWhere(w.where, next, areas) }))} hits={list.length}>
            {praised.length ? <Chip label="Anbefalt" icon="star" selected={wishes.praised} onPress={() => setWishes((w) => ({ ...w, praised: !w.praised }))} accessibilityHint="Bare steder som er anbefalt av andre" /> : null}
            {anyBeen || fresh ? <Chip label="Bare nytt for meg" selected={fresh} onPress={() => setFresh(!fresh)} accessibilityHint="Skjuler stedene du har vært på" /> : null}
            <Chip label={more ? `Filter (${more})` : 'Filter'} icon="sliders" selected={more > 0} onPress={() => setChoosing(true)} accessibilityHint="Måltid, pris, hva slags sted og hva det må ha" />
          </PlaceAndTime>
          {narrowed ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} style={{ marginHorizontal: -gutter, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: gutter, gap: spacing.sm }} keyboardShouldPersistTaps="handled">
              {/* Those chosen stay, also when nothing is left of them where they are looking. */}
              {[...wishes.kitchens.map((id) => ({ id, count: near.filter((r) => r.kitchens.includes(id)).length })), ...kitchensIn(near).filter((x) => !wishes.kitchens.includes(x.id))].map((x) => (
                <Chip key={x.id} label={`${kitchen(x.id)!.label} ${x.count}`} selected={wishes.kitchens.includes(x.id)} onPress={() => chooseKitchen(x.id)} />
              ))}
            </ScrollView>
          ) : null}
        </View>

        {narrowed ? null : (
          <>
            <Shelf title="Hva har dere lyst på?" style={{ marginTop: spacing.xl }}>
              {kitchensIn(all).map((x) => (
                <KitchenCard key={x.id} id={x.id} count={x.count} onPress={() => chooseKitchen(x.id)} />
              ))}
            </Shelf>
            <Shelf title="Anbefalt" subtitle="Med i guider, gode anmeldelser og lokale tips." action={praised.length > 5 ? `Se alle ${praised.length}` : undefined} onAction={() => setWishes((w) => ({ ...w, praised: true }))} style={{ marginTop: spacing.xl }}>
              {praised.slice(0, 10).map((r) => (
                <PraisedCard key={r.id} restaurant={r} onPress={() => openRestaurant(r)} />
              ))}
            </Shelf>
          </>
        )}

        <View style={{ marginTop: narrowed ? spacing.lg : spacing.xxxl }}>
          {list.length ? (
            <>
              <SectionHeader title={narrowed ? (list.length === 1 ? '1 spisested' : `${list.length} spisesteder`) : `Alle ${list.length} spisestedene`} action={narrowed ? 'Nullstill' : undefined} onAction={narrowed ? showAll : undefined} style={{ marginBottom: 2 }} />
              {list.length > 1 ? <Note>Trykk + på to eller flere, så kan gjengen stemme.</Note> : null}
            </>
          ) : null}
          {rows.shown.map((r, i) => (
            <View key={r.id}>
              {i ? <Divider /> : null}
              <RestaurantRow restaurant={r} been={done.has(foodKey(r))} onPress={() => openRestaurant(r)} pick />
            </View>
          ))}
          {rows.more ? <Button title="Vis flere" variant="secondary" size="md" onPress={rows.more} style={{ marginTop: spacing.md }} /> : null}
          {!list.length ? (
            <Card muted style={{ gap: spacing.sm }}>
              <Text variant="headline">Ingen treff her</Text>
              <Text variant="subhead" color="textSecondary">
                {typed ? 'Prøv et annet navn, eller ta bort et valg.' : 'Ta bort ett valg, så dukker det opp flere.'}
              </Text>
              <Chip label="Vis alle" onPress={showAll} style={{ alignSelf: 'flex-start' }} />
            </Card>
          ) : null}
        </View>
      </ScreenScroll>
      <Picked all={all} />
      <WishSheet visible={choosing} onClose={() => setChoosing(false)} wishes={wishes} onChange={setWishes} hits={list.length} />
    </Screen>
  );
}

/** Those they have picked out, and the way to a plan where the guests vote. */
function Picked({ all }: { all: Restaurant[] }) {
  const { chosen, vote, clear } = useVote(all);
  if (!chosen.length) return null;
  return (
    <BottomBar>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Text variant="footnote" color="textSecondary" numberOfLines={1} style={{ flex: 1 }}>
          {chosen.map((r) => r.name).join(', ')}
        </Text>
        <Link label="Tøm" hint="Ta bort alle fra avstemningen" onPress={clear} />
      </View>
      <Button variant="ink" title={chosen.length > 1 ? `La gjengen stemme over ${chosen.length}` : 'Velg én til for avstemning'} disabled={chosen.length < 2} onPress={vote} accessibilityHint="Lager en plan der gjestene stemmer over hvor dere skal spise" />
    </BottomBar>
  );
}
