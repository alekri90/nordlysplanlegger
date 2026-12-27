import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { ImageCard } from '@/components/create/ImageCard';
import { useDone, type UseDone } from '@/components/discover/useDone';
import { Heading, Note } from '@/components/festival/Bits';
import { shareHappening } from '@/components/festival/shareHappening';
import { Button, Card, Confetti, Divider, Header, Icon, IconButton, PageTitle, PressableScale, Screen, ScreenScroll, SectionHeader, Tag, Text, useToast } from '@/components/ui';
import { useGroups } from '@/data/hooks';
import { usePlaceCatalog } from '@/data/places';
import { photoUrl, thumb } from '@/lib/categories';
import { formatDayMonth, today } from '@/lib/dates';
import { lastPlan, placeKey, routeProgress } from '@/lib/done';
import { isWalk, placePrice, seasonNotice, tripLine, type CatalogPlace } from '@/lib/placeCatalog';
import { ofText, routeList, routeName, routeParts, ROUTE_LISTS, type RouteList, type RouteListId } from '@/lib/routes';
import { radius, spacing, useColors } from '@/theme';

import { activityCover } from './covers';
import { openPlace, planPlace } from './PlaceViews';

export const openRoutes = (id: RouteListId) => router.push(`/steder/${id}`);

/** The picture of a list: the same one as its activity in Oppdag. The walks to do first are of all kinds. */
const listCover = (list: RouteList) => (list.activity ? activityCover(list.activity) : photoUrl('1629129469744-627b98682434'));

/** So many gangs are named. */
const GANGS = 3;

/** One of the lists in routes.ts: how far you have come, what is next, and a tick for each. */
export function RouteListPage({ id }: { id: RouteListId }) {
  const colors = useColors();
  const toast = useToast();
  const list = routeList(id);
  const { places, updated } = usePlaceCatalog();
  const state = useDone();
  const groups = useGroups().data;
  const { done, canMark, toggle } = state;
  const parts = routeParts(list, places);
  const progress = routeProgress(list, places, done, today());
  /** Counts the times a part was finished by a tap: each gets its own small party. */
  const [party, setParty] = useState(0);
  const total = progress.routes.length;
  const all = total > 0 && progress.done === total;
  const gangs = progress.gangs.map((g) => ({ ...g, name: groups?.find((x) => x.id === g.groupId)?.name })).filter((g) => g.name);
  const tick = (p: CatalogPlace) => {
    const part = parts.find((x) => x.routes.includes(p))!;
    if (!done.has(placeKey(p)) && part.routes.every((x) => x === p || done.has(placeKey(x)))) setParty(party + 1);
    toggle(placeKey(p));
  };
  return (
    <Screen>
      <Header right={<IconButton icon="share" onPress={() => shareHappening(`/steder/${id}`, `${list.title}: ${total} ${list.many}`, toast)} accessibilityLabel={`Del ${list.title}`} />} />
      <ScreenScroll bottomInset={spacing.huge}>
        <Image source={{ uri: listCover(list) }} style={{ width: '100%', aspectRatio: 1.9, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted, marginBottom: spacing.lg }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors />
        <PageTitle title={list.title} subtitle={list.intro} style={{ marginBottom: spacing.lg }} />
        <View style={{ gap: spacing.md }}>
          {canMark ? (
            <Card style={{ gap: spacing.md }}>
              <View accessible accessibilityLabel={`${ofText(progress.done, total, list)} ${list.did}`}>
                <Text variant="title1">{all ? `Alle ${total}` : `${progress.done} av ${total}`}</Text>
                <Text variant="callout" color="textSecondary">
                  {`${list.many} ${list.did}`}
                </Text>
              </View>
              <Steps done={progress.done} total={total} />
              {gangs.slice(0, GANGS).map((g) => (
                <View key={g.groupId} style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.md }}>
                  <Text variant="callout" style={{ flex: 1 }}>
                    Med {g.name}
                  </Text>
                  <Text variant="callout" color="textSecondary">
                    {g.done} av {total}
                  </Text>
                </View>
              ))}
              <Note>{progress.done ? 'Ferdige planer huker av seg selv. Bare du ser hakene dine.' : `Har du vært på noen før? Trykk på sirkelen ved hver ${list.one}. Ferdige planer huker av seg selv, og bare du ser det.`}</Note>
            </Card>
          ) : null}
          {progress.next ? <Next list={list} place={progress.next} first={!progress.done} /> : null}
          {list.care ? (
            <Card muted style={{ gap: spacing.xs }}>
              <Heading icon="shield" title="Før dere drar" />
              <Note>{list.care}</Note>
            </Card>
          ) : null}
        </View>

        {parts.map((part) => (
          <View key={part.label ?? 'alle'} style={{ marginTop: spacing.xxl }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.md }}>
              <SectionHeader title={part.label ?? `Alle ${total}`} style={{ flex: 1, marginBottom: spacing.xs }} />
              {canMark && part.label ? (
                <Text variant="footnote" color="textSecondary">
                  {part.routes.filter((p) => done.has(placeKey(p))).length} av {part.routes.length}
                </Text>
              ) : null}
            </View>
            {part.routes.map((p, i) => (
              <View key={p.id}>
                {i ? <Divider /> : null}
                <RouteRow list={list} place={p} state={state} gang={(groupId) => groups?.find((g) => g.id === groupId)?.name} onTick={() => tick(p)} />
              </View>
            ))}
          </View>
        ))}

        <Card muted style={{ gap: spacing.xs, marginTop: spacing.xxl }}>
          <Text variant="callout">Foreløpig oversikt</Text>
          <Note>
            {list.activity ? 'Dette er dem vi har funnet.' : 'Dette er vårt eget utvalg, ikke en offisiell liste.'} Oppdatert {formatDayMonth(updated)} {updated.slice(0, 4)}. Sjekk vær, føre og siden til stedet før dere drar.
          </Note>
        </Card>
        {list.activity ? null : <Button title="Se alle turene i Agder" variant="secondary" size="md" style={{ marginTop: spacing.md }} onPress={() => router.push({ pathname: '/steder', params: { gruppe: 'tour' } })} />}
      </ScreenScroll>
      {party ? <Confetti key={party} count={28} /> : null}
    </Screen>
  );
}

/** One piece for each, filled for those that are done. */
function Steps({ done, total }: { done: number; total: number }) {
  const colors = useColors();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: total > 15 ? 2 : 4 }}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 10, borderRadius: 3, backgroundColor: i < done ? colors.success : colors.border }} />
      ))}
    </View>
  );
}

function Next({ list, place: p, first }: { list: RouteList; place: CatalogPlace; first: boolean }) {
  const notice = seasonNotice(p, today());
  return (
    <Card style={{ gap: spacing.md }}>
      <PressableScale onPress={() => openPlace(p)} scaleTo={0.985} accessibilityRole="button" accessibilityHint={`Åpner ${p.name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="footnote" color="textSecondary">
            {first ? 'Begynn med' : 'Neste'}
          </Text>
          <Text variant="headline">{routeName(p, list)}</Text>
          <Text variant="footnote" color="textSecondary">
            {[p.town, tripLine(p)].filter(Boolean).join(' · ')}
          </Text>
          {notice ? <Tag label={notice} tone="warning" /> : null}
        </View>
        <Icon name="chevron-right" size={18} color="textTertiary" />
      </PressableScale>
      <Button title="Lag plan" variant="ink" size="md" onPress={() => planPlace(p)} accessibilityHint={`Planlegg ${p.name} med gjengen`} />
    </Card>
  );
}

/** What it is on the left, and the tick on the right: two buttons side by side, never one inside the other. */
function RouteRow({ list, place: p, state: { done, canMark }, gang, onTick }: { list: RouteList; place: CatalogPlace; state: UseDone; gang: (groupId: string) => string | undefined; onTick: () => void }) {
  const colors = useColors();
  const key = placeKey(p);
  const on = done.has(key);
  const plan = on ? lastPlan(done, key) : undefined;
  const notice = seasonNotice(p, today());
  const name = routeName(p, list);
  const facts = [p.town, tripLine(p), !isWalk(p) && placePrice(p)].filter(Boolean).join(' · ');
  const withGang = plan?.event.groupId ? gang(plan.event.groupId) : undefined;
  const when = plan ? `${formatDayMonth(plan.date)} ${plan.date.slice(0, 4)}${withGang ? ` med ${withGang}` : ''}` : null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <PressableScale onPress={() => openPlace(p)} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={[name, p.top, facts, when, notice].filter(Boolean).join('. ')} style={{ flex: 1, gap: 1, minHeight: 64, justifyContent: 'center', paddingVertical: spacing.sm }}>
        <Text variant="callout">{name}</Text>
        {p.top && !list.activity ? <Text variant="footnote">{p.top}</Text> : null}
        <Text variant="footnote" color="textSecondary">
          {facts}
        </Text>
        {when ? (
          <Text variant="footnote" color="successOnSoft">
            {when}
          </Text>
        ) : null}
        {notice && !on ? (
          <View style={{ marginTop: 3 }}>
            <Tag label={notice} tone="warning" />
          </View>
        ) : null}
      </PressableScale>
      {canMark ? (
        <PressableScale onPress={onTick} hitSlop={4} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={`${name} ${list.did}`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 32, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: on ? 0 : 2, borderColor: colors.textTertiary, backgroundColor: on ? colors.successSoft : 'transparent' }}>{on ? <Icon name="check" size={18} color="successOnSoft" /> : null}</View>
        </PressableScale>
      ) : (
        <Icon name="chevron-right" size={18} color="textTertiary" />
      )}
    </View>
  );
}

/** On a shelf: «Via ferrata», with how far you have come, or how many there are. */
export function RouteCard({ list, state: { done, canMark } }: { list: RouteList; state: UseDone }) {
  const { places } = usePlaceCatalog();
  const { done: count, routes } = routeProgress(list, places, done, today());
  return <ImageCard uri={listCover(list)} label={list.name} tag={canMark && count ? `${count} av ${routes.length}` : `${routes.length} ${list.many}`} onPress={() => openRoutes(list.id)} width="100%" aspectRatio={1.2} />;
}

/** A line to a list, with how far you have come. */
export function RouteLink({ list, state: { done, canMark }, onPress }: { list: RouteList; state: UseDone; onPress?: () => void }) {
  const colors = useColors();
  const { places } = usePlaceCatalog();
  const { done: count, routes } = routeProgress(list, places, done, today());
  if (!routes.length) return null;
  const said = canMark ? `${ofText(count, routes.length, list)} ${list.did}` : `${routes.length} ${list.many}`;
  return (
    <PressableScale onPress={onPress ?? (() => openRoutes(list.id))} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={`${list.name}. ${said}`} accessibilityHint="Viser hele listen" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 64 }}>
      <Image source={{ uri: thumb(listCover(list), 160) }} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={150} accessibilityIgnoresInvertColors />
      <View style={{ flex: 1, gap: 4 }}>
        <Text variant="callout">{list.name}</Text>
        {canMark ? <Steps done={count} total={routes.length} /> : null}
        <Text variant="footnote" color="textSecondary">
          {said}
        </Text>
      </View>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </PressableScale>
  );
}

/** All of the lists, one under the other. */
export function RouteLinks({ state }: { state: UseDone }) {
  return (
    <View>
      {ROUTE_LISTS.map((l, i) => (
        <View key={l.id}>
          {i ? <Divider /> : null}
          <RouteLink list={l} state={state} />
        </View>
      ))}
    </View>
  );
}
