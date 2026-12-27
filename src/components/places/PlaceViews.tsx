import { Image } from 'expo-image';
import { router } from 'expo-router';
import { View } from 'react-native';

import { ImageCard } from '@/components/create/ImageCard';
import { Icon, PressableScale, Tag, Text } from '@/components/ui';
import { thumb } from '@/lib/categories';
import { today } from '@/lib/dates';
import { activitiesText, activityAt, isWalk, placePlan, placePrice, seasonNotice, tripLine, type CatalogPlace, type PlaceActivity, type PlaceActivityId } from '@/lib/placeCatalog';
import { useCreateDraft } from '@/state/createDraft';
import { radius, spacing, useColors } from '@/theme';

import { activityCover } from './covers';

/** The page of a place. `wanted` is what they were looking for, so that a plan starts with that. */
export const openPlace = (p: CatalogPlace, wanted?: PlaceActivityId[]) => router.push({ pathname: '/steder/[id]', params: { id: p.id, ...(wanted?.length && { hva: activityAt(p, wanted) }) } });

/** A plan for a place, straight to «Når passer det?». */
export function planPlace(p: CatalogPlace, activity: PlaceActivityId = p.activities[0]) {
  useCreateDraft.getState().startFromPlace(placePlan(p, activity), activityCover(activity));
  router.push('/create/when');
}

/** A place in a list: what it is called, what you can do there, where, what it costs, and when it opens if it is closed for the season. */
export function PlaceRow({ place: p, been, wanted, onPress }: { place: CatalogPlace; /** You have been there. */ been: boolean; /** What they are looking for: the picture is of that. */ wanted?: PlaceActivityId[]; onPress: () => void }) {
  const colors = useColors();
  const notice = seasonNotice(p, today());
  const facts = [p.town, tripLine(p), !isWalk(p) && placePrice(p)].filter(Boolean).join(' · ');
  return (
    <PressableScale onPress={onPress} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={[p.name, been && 'Du har vært her', activitiesText(p), facts, notice].filter(Boolean).join('. ')} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 64 }}>
      <Image source={{ uri: thumb(activityCover(activityAt(p, wanted)), 160) }} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={150} accessibilityIgnoresInvertColors />
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="callout">{p.name}</Text>
        <Text variant="footnote" color="textSecondary">
          {activitiesText(p)}
        </Text>
        <Text variant="footnote" color="textSecondary">
          {facts}
        </Text>
        {been ? <Tag label="Vært her" icon="check" /> : null}
        {notice ? <Tag label={notice} tone="warning" /> : null}
      </View>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </PressableScale>
  );
}

/** «Gokart», with how many places there are. */
export function ActivityCard({ activity, count, onPress }: { activity: PlaceActivity; count: number; onPress: () => void }) {
  return <ImageCard uri={activityCover(activity.id)} label={activity.label} tag={count === 1 ? '1 sted' : `${count} steder`} onPress={onPress} width="100%" aspectRatio={1.2} />;
}
