import { Image } from 'expo-image';
import { router } from 'expo-router';
import { View } from 'react-native';

import { ImageCard } from '@/components/create/ImageCard';
import { Icon, PressableScale, Tag, Text, useToast } from '@/components/ui';
import { thumb } from '@/lib/categories';
import { today } from '@/lib/dates';
import { seasonNotice } from '@/lib/placeCatalog';
import { kitchen, kitchensText, levelOf, MAX_VOTE, mentionShort, praise, restaurantPlan, type KitchenId, type Restaurant } from '@/lib/restaurantCatalog';
import { useCreateDraft } from '@/state/createDraft';
import { useRestaurantPicks } from '@/state/restaurantPicks';
import { radius, spacing, useColors } from '@/theme';

import { kitchenCover, restaurantCover } from './covers';

export const openRestaurant = (r: Pick<Restaurant, 'id'>) => router.push({ pathname: '/spisesteder/[id]', params: { id: r.id } });

/** Picked out for a vote or not, and what a tap does. */
export function usePick(r: Pick<Restaurant, 'id'>) {
  const toast = useToast();
  const { ids, toggle } = useRestaurantPicks();
  const picked = ids.includes(r.id);
  return {
    picked,
    toggle: () => {
      if (!picked && ids.length >= MAX_VOTE) toast({ message: `Høyst ${MAX_VOTE} om gangen, så det blir lett å velge` });
      else toggle(r.id);
    },
  };
}

/** Those picked out, and the way to a plan where the guests vote. They stay picked until that plan is sent, for whoever goes back. */
export function useVote(all: Restaurant[]) {
  const { ids, clear } = useRestaurantPicks();
  const chosen = ids.map((id) => all.find((r) => r.id === id)).filter((r) => r !== undefined);
  const vote = () => {
    useCreateDraft.getState().startFromRestaurants(restaurantPlan(chosen), kitchenCover(chosen[0].kitchens[0]));
    router.push('/create/when');
  };
  return { chosen, vote, clear };
}

/** A restaurant in a list: what it is known for, what it costs, where it is, and who recommends it. `pick`: with a + for the vote. */
export function RestaurantRow({ restaurant: r, been, onPress, pick }: { restaurant: Restaurant; /** You have been there. */ been: boolean; onPress: () => void; pick?: boolean }) {
  const colors = useColors();
  const day = today();
  const notice = seasonNotice(r, day);
  const best = praise(r, day)[0];
  const facts = [levelOf(r)?.label, r.area || r.town].filter(Boolean).join(' · ');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
      <PressableScale
        onPress={onPress}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={[r.name, been && 'Du har vært her', kitchensText(r), facts, best && mentionShort(best), notice].filter(Boolean).join('. ')}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 64 }}
      >
        <Image source={{ uri: thumb(restaurantCover(r), 160) }} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={150} accessibilityIgnoresInvertColors />
        <View style={{ flex: 1, gap: 1 }}>
          <Text variant="callout">{r.name}</Text>
          <Text variant="footnote" color="textSecondary">
            {kitchensText(r)}
          </Text>
          <Text variant="footnote" color="textSecondary">
            {facts}
          </Text>
          {been ? <Tag label="Vært her" icon="check" /> : null}
          {best ? <Tag label={mentionShort(best)} tone="primary" icon="star" /> : null}
          {notice ? <Tag label={notice} tone="warning" /> : null}
        </View>
        {pick ? null : <Icon name="chevron-right" size={18} color="textTertiary" />}
      </PressableScale>
      {pick ? <PickButton restaurant={r} /> : null}
    </View>
  );
}

function PickButton({ restaurant: r }: { restaurant: Restaurant }) {
  const colors = useColors();
  const { picked, toggle } = usePick(r);
  return (
    <PressableScale onPress={toggle} accessibilityRole="checkbox" accessibilityState={{ checked: picked }} accessibilityLabel={`Ta med ${r.name} i avstemningen`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -spacing.xs }}>
      <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: picked ? colors.primary : colors.border, backgroundColor: picked ? colors.primary : colors.surface }}>
        <Icon name={picked ? 'check' : 'plus'} size={16} tint={picked ? colors.textOnPrimary : colors.textSecondary} />
      </View>
    </PressableScale>
  );
}

const places = (count: number) => (count === 1 ? '1 sted' : `${count} steder`);

/** «Pizza», with how many there are. */
export function KitchenCard({ id, count, onPress }: { id: KitchenId; count: number; onPress: () => void }) {
  return <ImageCard uri={kitchenCover(id)} label={kitchen(id)!.label} tag={places(count)} onPress={onPress} width="100%" aspectRatio={1.2} />;
}

/** One that somebody recommends, with the reason. */
export function PraisedCard({ restaurant: r, onPress }: { restaurant: Restaurant; onPress: () => void }) {
  const best = praise(r, today())[0];
  return (
    <View style={{ gap: spacing.xs }}>
      <ImageCard uri={restaurantCover(r)} label={r.name} onPress={onPress} width="100%" aspectRatio={1.2} />
      <Text variant="footnote" color="textSecondary" numberOfLines={2}>
        {[best && mentionShort(best), r.area || r.town].filter(Boolean).join(' · ')}
      </Text>
    </View>
  );
}
