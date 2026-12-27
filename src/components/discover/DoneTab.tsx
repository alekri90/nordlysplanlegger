import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Note } from '@/components/festival/Bits';
import { activityCover } from '@/components/places/covers';
import { openPlace } from '@/components/places/PlaceViews';
import { RouteLinks } from '@/components/places/RouteList';
import { restaurantCover } from '@/components/restaurants/covers';
import { openRestaurant } from '@/components/restaurants/RestaurantViews';
import { Rows } from '@/components/stats/parts';
import { Button, Card, ErrorState, Icon, PressableScale, SectionHeader, Skeleton, Text } from '@/components/ui';
import type { Group, PlannerEvent } from '@/data/types';
import { ideaCover, THEMES } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { formatDayMonth } from '@/lib/dates';
import { doneByYear, tried, type DonePlan, type MarkedThing, type Tried } from '@/lib/done';
import { activitiesText } from '@/lib/placeCatalog';
import { kitchensText } from '@/lib/restaurantCatalog';
import { useCreateDraft } from '@/state/createDraft';
import { useMe } from '@/state/session';
import { radius, spacing, useColors } from '@/theme';
import type { useIdeas } from './useIdeas';

type Ideas = ReturnType<typeof useIdeas>;

/** So many plans are shown of each year at first. */
const SHOWN = 10;

/** «Gjort» on Meg: what you have done, a year at a time, and something new to try. Only you see it. */
export function DoneTab({ ideas, groups }: { ideas: Ideas; groups: Group[] | undefined }) {
  const me = useMe();
  const { done, ready, failed, refetch } = ideas.done;
  if (!ready) {
    return failed ? (
      <ErrorState onRetry={refetch} />
    ) : (
      <View style={{ gap: spacing.lg }}>
        <Skeleton height={220} rounded={radius.lg} />
        <Skeleton height={64} rounded={radius.lg} />
        <Skeleton height={64} rounded={radius.lg} />
      </View>
    );
  }
  const again = (e: PlannerEvent) => {
    useCreateDraft.getState().duplicateEvent(e, me?.id);
    router.push('/create');
  };
  const collection = tried(done);
  const count = collection.filter((x) => x.done).length;

  return (
    <View style={{ gap: spacing.xxl }}>
      <Card style={{ gap: spacing.md }}>
        <View>
          <Text variant="headline">{count === collection.length ? `Du har prøvd alle ${count}` : `Prøvd ${count} av ${collection.length}`}</Text>
          <Note>Alt dette kan dere gjøre i Agder. Trykk for å se hvor.</Note>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {collection.map((x) => (
            <Thing key={x.label} thing={x} onPress={() => ideas.show(x.idea)} />
          ))}
        </View>
        <Button title="Finn noe nytt" variant="secondary" size="md" icon="compass" onPress={() => router.push({ pathname: '/ideas/[list]', params: { list: 'alle', nytt: '1' } })} accessibilityHint="Alle ideene du ikke har gjort" />
      </Card>

      <Card style={{ gap: spacing.xs }}>
        <Text variant="headline">Ut på tur</Text>
        <RouteLinks state={ideas.done} />
      </Card>

      {doneByYear(done.plans).map(({ year, plans }) => (
        <View key={year}>
          <SectionHeader title={String(year)} style={{ marginBottom: spacing.xs }} />
          <Rows items={plans} shown={SHOWN} render={(p) => <PlanRow plan={p} gang={groups?.find((g) => g.id === p.event.groupId)?.name} onAgain={() => again(p.event)} />} />
        </View>
      ))}

      {done.marked.length ? (
        <View>
          <SectionHeader title="Huket av selv" style={{ marginBottom: spacing.xs }} />
          <Rows items={done.marked} shown={SHOWN} render={(m) => <MarkedRow thing={m} onIdea={ideas.show} />} />
        </View>
      ) : null}

      <Card muted style={{ gap: spacing.xs }}>
        <Text variant="callout">{done.plans.length ? 'Ferdige planer kommer hit av seg selv' : 'Ingen ferdige planer ennå'}</Text>
        <Note>{done.plans.length ? 'Har du gjort noe uten appen? Åpne det i Oppdag og trykk «Gjort». Bare du ser det.' : 'Når en plan du er med på er over, kommer den hit av seg selv. Har du gjort noe uten appen, åpner du det i Oppdag og trykker «Gjort». Bare du ser det.'}</Note>
      </Card>
    </View>
  );
}

/** One of the twelve: green with a tick when it is done. */
function Thing({ thing: { label, done }, onPress }: { thing: Tried; onPress: () => void }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={done ? `${label}, gjort` : label}
      accessibilityHint="Viser hva det er og hvor"
      style={{ minHeight: 36, paddingHorizontal: spacing.md, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: done ? colors.successSoft : colors.surfaceMuted }}
    >
      {done ? <Icon name="check" size={14} color="successOnSoft" /> : null}
      <Text variant="footnote" color={done ? 'successOnSoft' : 'textSecondary'}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** A picture, a name and a line. The button, if any, stands beside it (never a button inside a button). */
function Row({ cover, title, line, label, hint, onPress, children }: { cover: string; title: string; line: string; label: string; hint: string; onPress: () => void; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <PressableScale onPress={onPress} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, paddingVertical: spacing.sm }}>
        <Image source={{ uri: thumb(cover, 160) }} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={150} accessibilityIgnoresInvertColors />
        <View style={{ flex: 1, gap: 1 }}>
          <Text variant="callout" numberOfLines={2}>
            {title}
          </Text>
          <Text variant="footnote" color="textSecondary">
            {line}
          </Text>
        </View>
      </PressableScale>
      {children}
    </View>
  );
}

function PlanRow({ plan: { event: e, date }, gang, onAgain }: { plan: DonePlan; gang?: string; onAgain: () => void }) {
  const place = e.location?.name;
  const line = `${formatDayMonth(date)}${gang ? ` med ${gang}` : place ? ` · ${place}` : ''}`;
  return (
    <Row cover={e.coverImageUrl} title={e.title} line={line} label={`${e.title}. ${line}`} hint="Åpner planen" onPress={() => router.push({ pathname: '/event/[id]', params: { id: e.id } })}>
      <Button title="Gjør igjen" icon="rotate-cw" size="sm" variant="secondary" fullWidth={false} style={{ alignSelf: 'center' }} onPress={onAgain} accessibilityLabel={`Gjør ${e.title} igjen`} />
    </Row>
  );
}

function MarkedRow({ thing: m, onIdea }: { thing: MarkedThing; onIdea: Ideas['show'] }) {
  const it =
    m.kind === 'idea'
      ? { cover: ideaCover(m.idea), title: m.idea.title, line: THEMES.find((t) => t.id === m.idea.theme)!.label, open: () => onIdea(m.idea) }
      : m.kind === 'place'
        ? { cover: activityCover(m.place.activities[0]), title: m.place.name, line: `${activitiesText(m.place)} · ${m.place.town}`, open: () => openPlace(m.place) }
        : { cover: restaurantCover(m.restaurant), title: m.restaurant.name, line: `${kitchensText(m.restaurant)} · ${m.restaurant.town}`, open: () => openRestaurant(m.restaurant) };
  return (
    <Row cover={it.cover} title={it.title} line={it.line} label={`${it.title}. ${it.line}`} hint={m.kind === 'idea' ? 'Åpner ideen' : 'Åpner stedet'} onPress={it.open}>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </Row>
  );
}
