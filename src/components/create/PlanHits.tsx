import { Image } from 'expo-image';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Chips } from '@/components/festival/ChoiceFields';
import { activityCover } from '@/components/places/covers';
import { restaurantCover } from '@/components/restaurants/covers';
import { Button, Card, Chip, Divider, Icon, PressableScale, Text } from '@/components/ui';
import { concertCover, useConcertCatalog } from '@/data/concerts';
import { festivalCover, useFestivalCatalog } from '@/data/festivals';
import { useEvents, useGroup } from '@/data/hooks';
import { usePlaceCatalog } from '@/data/places';
import { useRestaurantCatalog } from '@/data/restaurants';
import { showCover, useShowCatalog } from '@/data/shows';
import { ideaCover } from '@/lib/catalog';
import { roleActivity } from '@/lib/activities';
import { defaultCoverFor, thumb } from '@/lib/categories';
import { formatLong, today } from '@/lib/dates';
import { festivalPreset } from '@/lib/festivalCatalog';
import { homeTown, usualTown } from '@/lib/gangSuggestion';
import { haptics } from '@/lib/haptics';
import { FIRST_HITS, planHits, type Hit, type Picked } from '@/lib/planSearch';
import { dateChoices } from '@/lib/showCatalog';
import { earlierPlans } from '@/lib/tempting';
import { useCreateDraft } from '@/state/createDraft';
import { useMyTown } from '@/state/myTown';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

function coverOf(h: Hit): string {
  switch (h.kind) {
    case 'kit':
      return defaultCoverFor(h.type.name, h.type.category, h.type.id);
    case 'festival':
      return festivalCover(h.festival);
    case 'again':
      return h.event.coverImageUrl;
    case 'idea':
      return ideaCover(h.idea);
    case 'place':
      return activityCover(h.activity);
    case 'food':
      return restaurantCover(h.restaurant);
    case 'concert':
      return concertCover(h.concert);
    case 'show':
      return showCover(h.show);
  }
}

/** Everything in Oppdag, and what they have done before, that fits the name they are writing. */
function usePlanHits(text: string): Hit[] {
  const meId = useMe()?.id;
  const { source, groupId, datePreset, fixedDate, placeName, placeOptions } = useCreateDraft();
  const events = useEvents().data;
  const group = useGroup(groupId ?? undefined).data;
  const { town } = useMyTown();
  const { festivals } = useFestivalCatalog();
  const { concerts } = useConcertCatalog();
  const { shows } = useShowCatalog();
  const { places } = usePlaceCatalog();
  const { restaurants } = useRestaurantCatalog();
  const placed = !!placeName || !!placeOptions;
  const day = datePreset ? fixedDate : null;
  const off = source === 'event';
  // Only for a new text: the page is drawn for every letter before that.
  return useMemo(() => {
    if (off) return [];
    const all = events ?? [];
    // From a gang: what they have done, not what you have done with others.
    const earlier = earlierPlans(groupId ? all.filter((e) => e.groupId === groupId) : all, meId, today(), 50);
    const home = town ?? (group ? homeTown(group, all) : usualTown(all));
    return planHits({ text, today: today(), home, day, placed, festivals, concerts, shows, places, restaurants, earlier }, new Date());
  }, [text, off, events, group, groupId, meId, town, day, placed, festivals, concerts, shows, places, restaurants]);
}

/**
 * Under «Hva skal dere gjøre?», while they write: a few things that fit. One tap fills in the name, the picture, where, the
 * link, and the day and time when it has one. What they wrote is a plan without any of it.
 */
export function PlanHits({ text, only, onPicked, empty = null }: { text: string; /** Those the page doesn't show by itself. */ only?: (h: Hit) => boolean; onPicked?: () => void; /** When nothing fits. */ empty?: ReactNode }) {
  const colors = useColors();
  const me = useMe();
  // The letters come first, then what fits them.
  const written = useDeferredValue(text);
  const found = usePlanHits(written);
  // One that is kept with us is sent as it is: an activity where somebody is asked first goes another way.
  const kept = useCreateDraft((s) => !!s.shared);
  const all = kept ? found.filter((h) => !roleActivity(h.kind === 'kit' ? h.type.id : h.kind === 'idea' ? h.idea.kit : null)) : found;
  const [open, setOpen] = useState('');
  const hits = only ? all.filter(only) : all;
  if (!hits.length) return empty;
  const few = open === written ? hits : hits.slice(0, FIRST_HITS);

  const choose = (h: Hit) => {
    haptics.light();
    // What was chosen, and the way on, are under the keyboard.
    if (Platform.OS !== 'web') Keyboard.dismiss();
    const draft = useCreateDraft.getState();
    if (h.kind === 'kit') {
      // From the page with ideas: the name comes along.
      if (draft.title !== text) draft.setTitle(text);
      draft.chooseActivity(h.type.id);
    } else if (h.kind === 'festival') draft.chooseFestival(festivalPreset(h.festival));
    else if (h.kind === 'idea') {
      draft.setTitle(h.idea.title);
      if (h.idea.kit) draft.chooseActivity(h.idea.kit);
    } else draft.pick(h, text, coverOf(h), me?.id);
    onPicked?.();
  };
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ marginTop: spacing.md }}>
      <Text variant="footnote" color="textSecondary" style={{ marginBottom: spacing.xs }}>
        Forslag. Trykk for å fylle inn.
      </Text>
      <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: spacing.md }}>
        {few.map((h, i) => (
          <View key={h.key}>
            {i ? <Divider /> : null}
            <PressableScale onPress={() => choose(h)} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`${h.title}. ${h.line}`} accessibilityHint="Fyller inn planen" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}>
              <Image source={{ uri: thumb(coverOf(h), 160) }} style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted }} contentFit="cover" accessibilityIgnoresInvertColors />
              <View style={{ flex: 1 }}>
                <Text variant="callout" numberOfLines={1}>
                  {h.title}
                </Text>
                <Text variant="footnote" color="textSecondary" numberOfLines={2}>
                  {h.line}
                </Text>
              </View>
              <Icon name="plus" size={18} color="textTertiary" />
            </PressableScale>
          </View>
        ))}
        {few.length < hits.length ? (
          <>
            <Divider />
            <PressableScale onPress={() => setOpen(written)} accessibilityRole="button" style={{ paddingVertical: spacing.md, alignItems: 'center' }}>
              <Text variant="callout" color="primary">
                Vis flere forslag
              </Text>
            </PressableScale>
          </>
        ) : null}
      </View>
    </Animated.View>
  );
}

/** What they chose of it. A show with several evenings asks which one. */
export function PickedCard({ picked, cover }: { picked: Picked; cover: string }) {
  const colors = useColors();
  const { shows } = useShowCatalog();
  const { fixedDate, startTime, placeName, suggested, unpick, pickEvening } = useCreateDraft();
  const show = picked.kind === 'show' ? shows.find((s) => s.id === picked.id) : undefined;
  // The day they came from in the calendar is the one it is about.
  const day = picked.before.datePreset ? picked.before.fixedDate : null;
  const dates = (show?.dates ?? []).filter((d) => !day || d.date === day);
  const labels = dateChoices(dates);
  const when = suggested && fixedDate ? `${formatLong(fixedDate)}${startTime ? ` kl. ${startTime}` : ''}` : null;
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ marginTop: spacing.md }}>
      <Card muted style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Image source={{ uri: thumb(cover, 160) }} style={{ width: 52, height: 52, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted }} contentFit="cover" accessibilityIgnoresInvertColors />
          <View style={{ flex: 1 }}>
            <Text variant="headline">{picked.name}</Text>
            {[when, placeName !== picked.name && placeName].map((line) =>
              line ? (
                <Text key={line} variant="footnote" color="textSecondary">
                  {line}
                </Text>
              ) : null,
            )}
          </View>
          <Button
            size="sm"
            variant="secondary"
            title="Fjern"
            fullWidth={false}
            onPress={() => {
              haptics.tap();
              unpick();
            }}
            accessibilityLabel={`Fjern ${picked.name} fra planen`}
          />
        </View>
        {dates.length > 1 ? (
          <View style={{ gap: spacing.sm }}>
            <Text variant="footnote" color="textSecondary">
              Hvilken dag?
            </Text>
            <Evenings labels={labels} chosen={dates.findIndex((d) => d.date === fixedDate && (d.time || null) === startTime)} onChoose={(i) => pickEvening(show!, dates[i])} />
          </View>
        ) : null}
        <Text variant="footnote" color="textSecondary">
          {picked.kind === 'again' ? 'Fylt inn som sist.' : `${when ? (startTime ? 'Dag, tid, sted' : 'Dag, sted') : 'Sted'} og lenke er fylt inn.`} Du kan endre alt underveis.
        </Text>
      </Card>
    </Animated.View>
  );
}

const FEW = 6;
function Evenings({ labels, chosen, onChoose }: { labels: string[]; chosen: number; onChoose: (i: number) => void }) {
  const [all, setAll] = useState(false);
  return (
    <Chips>
      {labels.map((label, i) => (all || i < FEW || i === chosen ? <Chip key={label} label={label} selected={i === chosen} onPress={() => onChoose(i)} /> : null))}
      {!all && labels.length > FEW ? <Chip label={`Vis alle ${labels.length}`} icon="chevron-down" onPress={() => setAll(true)} /> : null}
    </Chips>
  );
}
