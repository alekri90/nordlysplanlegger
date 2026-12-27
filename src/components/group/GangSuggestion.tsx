import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { useDone } from '@/components/discover/useDone';
import { Link } from '@/components/festival/Bits';
import { Chips } from '@/components/festival/ChoiceFields';
import { openConcert } from '@/components/festival/ConcertViews';
import { openShow } from '@/components/festival/ShowViews';
import { activityCover } from '@/components/places/covers';
import { openPlace } from '@/components/places/PlaceViews';
import { Button, Card, Chip, Icon, PressableScale, Sheet, Skeleton, Text } from '@/components/ui';
import { concertCover, useConcertCatalog } from '@/data/concerts';
import { useEvents, useGangPlans, useGroups } from '@/data/hooks';
import { usePlaceCatalog } from '@/data/places';
import { showCover, useShowCatalog } from '@/data/shows';
import type { Group, PlannerEvent } from '@/data/types';
import { useForecast, useForecastsOn } from '@/data/weather';
import { ideaCover } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { formatLong, today } from '@/lib/dates';
import { firstName } from '@/lib/eventText';
import { gangSuggestions, homeTown, suggestedDay, suggestionPlan, walkTowns, whoArranges, withoutWetWalks, type Suggestion } from '@/lib/gangSuggestion';
import { TOWN_NAMES } from '@/lib/towns';
import { goodOutside, WEATHER_CREDIT, WEATHER_LICENCE, weatherText } from '@/lib/weather';
import { useCreateDraft } from '@/state/createDraft';
import { useMyTown } from '@/state/myTown';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';

function coverOf(s: Suggestion): string {
  switch (s.what) {
    case 'place':
      return activityCover(s.activity);
    case 'idea':
      return ideaCover(s.idea);
    case 'concert':
      return concertCover(s.concert);
    case 'show':
      return showCover(s.show);
  }
}
/** Its own page. An idea has none: what there is to say is on the card. */
const opener = (s: Suggestion): (() => void) | undefined => (s.what === 'place' ? () => openPlace(s.place, [s.activity]) : s.what === 'concert' ? () => openConcert(s.concert) : s.what === 'show' ? () => openShow(s.show, s.at) : undefined);

/** On a computer a card as wide as the page would be all picture. */
const WIDTH = { width: '100%', maxWidth: 560 } as const;

type Props = { group: Group; /** «Forslag til dere» on the gang's own page, its name elsewhere. */ title: string; style?: StyleProp<ViewStyle> };

/**
 * «Forslag til dere»: one thing, on one day, for a gang with nothing ahead. A tap fills in the whole plan, and what is left
 * is to send it. `group` is with the plans most of it is in (useGangPlan).
 */
export function GangSuggestion({ group, title, style }: Props) {
  const events = useEvents();
  const me = useMe();
  // Someone to do it with, and nothing planned: decided when the plans are read.
  if (!events.data || !me || group.nextEvent || group.members.length < 2) return null;
  return <Suggest group={group} title={title} style={style} events={events.data} meId={me.id} />;
}

function Suggest({ group, title, style, events, meId }: Props & { events: PlannerEvent[]; meId: string }) {
  const colors = useColors();
  const day = today();
  const { done, ready, failed } = useDone();
  const { places } = usePlaceCatalog();
  const { concerts } = useConcertCatalog();
  const { shows } = useShowCatalog();
  const mine = useMyTown();
  const home = mine.town ?? homeTown(group, events);
  const date = useMemo(() => suggestedDay(events, meId, day), [events, meId, day]);
  const forecast = useForecast(mine.loaded ? home : null);
  const weather = forecast.days?.find((d) => d.date === date) ?? null;
  const [n, setN] = useState(0);
  const [choosing, setChoosing] = useState(false);

  const all = useMemo(() => gangSuggestions({ group, events, done, date, home, weather, places, concerts, shows }), [group, events, done, date, home, weather, places, concerts, shows]);
  const nearby = useForecastsOn(date, mine.loaded && forecast.settled ? walkTowns(all) : []);
  const list = withoutWetWalks(all, nearby.on);
  const s = list.length ? list[n % list.length] : null;
  // Not before everything is in: a suggestion that turns into another one is no suggestion.
  if (!mine.loaded || !forecast.settled || !nearby.settled || (!ready && !failed)) return <Skeleton height={300} rounded={radius.xl} style={[WIDTH, style]} />;
  if (!s) return null;

  const use = () => {
    useCreateDraft.getState().startFromSuggestion(group, suggestionPlan(s), coverOf(s), meId);
    // Where nobody knows the hours, the time is theirs to choose.
    router.push(s.time ? '/create/who' : '/create/fixed');
  };
  const open = opener(s);
  // Only where it is a reason: for a walk, and for staying in when it is bad.
  const place = s.kind === 'walk' && s.town ? s.town : home;
  const there = s.kind === 'walk' ? nearby.on[place] : weather;
  const says = there && (s.kind === 'walk' || (s.kind === 'inside' && !goodOutside(there))) ? there : null;
  const arranges = whoArranges(group, events);
  const turn = !arranges ? null : arranges.id === meId ? 'Du har laget de tre siste planene.' : `${firstName(arranges.name)} har laget de tre siste planene. Din tur?`;
  const vote = () => router.push({ pathname: '/poll/new', params: { groupId: group.id, options: JSON.stringify([...new Set(list.map((x) => x.title))].slice(0, 4)) } });
  const when = `${formatLong(s.date)}${s.time ? ` kl. ${s.time}` : ''}`;

  return (
    <View style={[WIDTH, style]}>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <Animated.View key={s.key} entering={FadeIn.duration(220)}>
          <PressableScale onPress={open} disabled={!open} scaleTo={0.985} accessibilityRole={open ? 'button' : undefined} accessibilityLabel={`${title}: ${s.title}. ${when}. ${s.facts}`} accessibilityHint={open ? 'Åpner siden med mer om det' : undefined}>
            <Image source={{ uri: thumb(coverOf(s), 900) }} style={{ width: '100%', aspectRatio: 2.3, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
            <View style={{ padding: spacing.lg, paddingBottom: spacing.sm, gap: 3 }}>
              <Text variant="overline" color="textTertiary">
                {title}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Text variant="title2" style={{ flex: 1 }}>
                  {s.title}
                </Text>
                {open ? <Icon name="chevron-right" size={20} color="textTertiary" /> : null}
              </View>
              <Text variant="callout">{when}</Text>
              <Text variant="footnote" color="textSecondary">
                {s.facts}
              </Text>
            </View>
          </PressableScale>
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.xs }}>
            {says ? <Reason icon={goodOutside(says) ? 'sun' : 'cloud-drizzle'} text={`${weatherText(says)} i ${place}`} /> : null}
            {s.what === 'place' ? <Reason icon="compass" text="Dere har ikke hatt en plan her før" /> : null}
            {s.kind === 'inside' ? <Reason icon="clock" text="Sjekk åpningstidene før dere sender" /> : null}
            {(s.what === 'concert' && s.concert.ore !== 0) || (s.what === 'show' && s.show.ore !== 0) ? <Reason icon="tag" text="Sjekk at det er billetter før dere sender" /> : null}
            {turn ? <Reason icon="repeat" text={turn} /> : null}
          </View>
        </Animated.View>
        <View style={{ padding: spacing.lg, paddingTop: spacing.md, gap: spacing.sm }}>
          <Button title="Bruk forslaget" variant="ink" size="md" onPress={use} accessibilityHint={`Lager en plan med ${group.name}. Ingenting sendes før du har sett over den.`} />
          {list.length > 1 ? <Button title="Vis et annet" icon="shuffle" variant="secondary" size="md" onPress={() => setN((x) => x + 1)} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.lg }}>
            <Link label={`Nær ${home} · bytt`} hint={`Nær ${home}. Bytt sted`} onPress={() => setChoosing(true)} />
            {list.length > 1 ? <Link label="La gjengen stemme" onPress={vote} /> : null}
          </View>
        </View>
      </Card>
      {says ? (
        <PressableScale onPress={() => Linking.openURL(WEATHER_LICENCE)} accessibilityRole="link" style={{ paddingVertical: spacing.sm }}>
          <Text variant="caption" color="textTertiary">
            {WEATHER_CREDIT}
          </Text>
        </PressableScale>
      ) : null}
      <Sheet visible={choosing} onClose={() => setChoosing(false)} scroll title="Hvor holder dere til?" subtitle="Forslagene er herfra og i nærheten. Det lagres bare på denne enheten.">
        <Chips>
          {TOWN_NAMES.map((t) => (
            <Chip
              key={t}
              label={t}
              selected={t === home}
              onPress={() => {
                mine.choose(t);
                setN(0);
                setChoosing(false);
              }}
            />
          ))}
        </Chips>
      </Sheet>
    </View>
  );
}

function Reason({ icon, text }: { icon: React.ComponentProps<typeof Icon>['name']; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Icon name={icon} size={15} color="primary" />
      <Text variant="footnote" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

/** On Oppdag: for the gang that was last active and has nothing planned. */
export function SuggestionForMyGang({ style }: { style?: StyleProp<ViewStyle> }) {
  const events = useEvents();
  const gangs = useGangPlans(useGroups().data);
  if (!events.data) return null;
  const g = gangs?.filter((x) => !x.nextEvent && x.members.length > 1).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))[0];
  return g ? <GangSuggestion group={g} title={`Forslag til ${g.name}`} style={style} /> : null;
}
