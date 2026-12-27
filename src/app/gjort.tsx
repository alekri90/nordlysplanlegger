import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { useIdeas } from '@/components/discover/useIdeas';
import { Note } from '@/components/festival/Bits';
import { Chips } from '@/components/festival/ChoiceFields';
import { activityCover } from '@/components/places/covers';
import { openPlace } from '@/components/places/PlaceViews';
import { restaurantCover } from '@/components/restaurants/covers';
import { openRestaurant } from '@/components/restaurants/RestaurantViews';
import { pageContent } from '@/components/shell/Columns';
import { useFrame } from '@/components/shell/frame';
import { Rows } from '@/components/stats/parts';
import { Button, Card, Chip, Header, Icon, PressableScale, Screen, SectionHeader, Skeleton, Text } from '@/components/ui';
import { useGroups } from '@/data/hooks';
import type { PlannerEvent } from '@/data/types';
import { ideaCover, THEMES } from '@/lib/catalog';
import { thumb } from '@/lib/categories';
import { formatDayMonth } from '@/lib/dates';
import { doneByYear, tried, type DonePlan, type MarkedThing } from '@/lib/done';
import { activitiesText } from '@/lib/placeCatalog';
import { kitchensText } from '@/lib/restaurantCatalog';
import { useCreateDraft } from '@/state/createDraft';
import { useMe, useSession } from '@/state/session';
import { gutter, radius, spacing, useColors } from '@/theme';

/** So many plans are shown of each year at first. */
const SHOWN = 10;

/** «Gjort»: what you have done, a year at a time, and something new to try. Only you see it. */
export default function DonePage() {
  const colors = useColors();
  const frame = useFrame();
  const status = useSession((s) => s.status);
  const me = useMe();
  const groups = useGroups();
  const ideas = useIdeas();
  const { done, ready, refetch } = ideas.done;
  const [refreshing, setRefreshing] = useState(false);
  if (status === 'signedOut') return <Redirect href="/welcome" />;

  const wide = frame.kind === 'shell';
  const refresh = async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  };
  const again = (e: PlannerEvent) => {
    useCreateDraft.getState().duplicateEvent(e, me?.id);
    router.push('/create');
  };
  const collection = tried(done);
  const count = collection.filter((x) => x.done).length;

  return (
    <Screen>
      <Header title="Gjort" />
      <ScrollView
        contentContainerStyle={[wide ? pageContent(frame) : { paddingHorizontal: gutter, paddingBottom: spacing.huge }, { paddingTop: spacing.sm, gap: spacing.xxl }]}
        showsVerticalScrollIndicator={false}
        refreshControl={wide ? undefined : <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        {ready ? (
          <>
            <Card style={{ gap: spacing.md }}>
              <View>
                <Text variant="headline">{count === collection.length ? `Du har prøvd alle ${count}` : `Prøvd ${count} av ${collection.length}`}</Text>
                <Note>Alt dette kan dere gjøre i Agder. Trykk for å se hvor.</Note>
              </View>
              <Chips>
                {collection.map((x) => (
                  <Chip key={x.label} label={x.label} selected={x.done} onPress={() => ideas.show(x.idea)} accessibilityHint="Åpner aktiviteten" />
                ))}
              </Chips>
              <Button title="Finn noe nytt" variant="secondary" size="md" icon="compass" onPress={() => router.push({ pathname: '/ideas/[list]', params: { list: 'alle', nytt: '1' } })} accessibilityHint="Alle ideene du ikke har gjort" />
            </Card>

            {doneByYear(done.plans).map(({ year, plans }) => (
              <View key={year}>
                <SectionHeader title={String(year)} style={{ marginBottom: spacing.xs }} />
                <Rows items={plans} shown={SHOWN} render={(p) => <PlanRow plan={p} gang={groups.data?.find((g) => g.id === p.event.groupId)?.name} onAgain={() => again(p.event)} />} />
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
          </>
        ) : (
          <View style={{ gap: spacing.lg }}>
            <Skeleton height={220} rounded={radius.lg} />
            <Skeleton height={64} rounded={radius.lg} />
            <Skeleton height={64} rounded={radius.lg} />
          </View>
        )}
      </ScrollView>
      {ideas.sheets}
    </Screen>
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
  const line = [formatDayMonth(date), gang ?? e.location?.name].filter(Boolean).join(' · ');
  return (
    <Row cover={e.coverImageUrl} title={e.title} line={line} label={`${e.title}. ${line}`} hint="Åpner planen" onPress={() => router.push({ pathname: '/event/[id]', params: { id: e.id } })}>
      <Button title="Gjør igjen" size="sm" variant="secondary" fullWidth={false} style={{ alignSelf: 'center' }} onPress={onAgain} accessibilityLabel={`Gjør ${e.title} igjen`} />
    </Row>
  );
}

function MarkedRow({ thing: m, onIdea }: { thing: MarkedThing; onIdea: ReturnType<typeof useIdeas>['show'] }) {
  const it =
    m.kind === 'idea'
      ? { cover: ideaCover(m.idea), title: m.idea.title, line: THEMES.find((t) => t.id === m.idea.theme)!.label, open: () => onIdea(m.idea) }
      : m.kind === 'place'
        ? { cover: activityCover(m.place.activities[0]), title: m.place.name, line: `${activitiesText(m.place)} · ${m.place.town}`, open: () => openPlace(m.place) }
        : { cover: restaurantCover(m.restaurant), title: m.restaurant.name, line: `${kitchensText(m.restaurant)} · ${m.restaurant.town}`, open: () => openRestaurant(m.restaurant) };
  return (
    <Row cover={it.cover} title={it.title} line={it.line} label={`${it.title}. ${it.line}`} hint="Her kan du planlegge det igjen eller ta bort haken" onPress={it.open}>
      <Icon name="chevron-right" size={18} color="textTertiary" />
    </Row>
  );
}
