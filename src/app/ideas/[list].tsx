import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Filters } from '@/components/discover/Filters';
import { IdeaGrid } from '@/components/discover/IdeaGrid';
import { useIdeas, useToday } from '@/components/discover/useIdeas';
import { Button, Card, Header, PageTitle, Screen, Text } from '@/components/ui';
import { findIdeas, seasonFirst, THEMES, type FilterId, type Idea } from '@/lib/catalog';
import { ideaKey } from '@/lib/done';
import { groupIdeas, INSPIRATION_GROUPS } from '@/lib/inspiration';
import { oneParam } from '@/lib/oneParam';
import { spacing } from '@/theme';

/** A list from Oppdag: a theme («Rundt bordet»), who you're with («Med familien»), «I kveld» or everything. What fits now comes first. */
export default function IdeaList() {
  const { list = 'alle', nytt } = useLocalSearchParams<{ list: string; /** From «Finn noe nytt». */ nytt?: string }>();
  const day = useToday();
  const ideas = useIdeas();
  const theme = THEMES.find((t) => t.id === list);
  const group = INSPIRATION_GROUPS.find((g) => g.id === list);
  const [filters, setFilters] = useState<FilterId[]>([...(oneParam(nytt) === '1' ? ['new' as const] : []), ...(list === 'i-kveld' ? ['tonight' as const] : [])]);
  const { done } = ideas.done;

  const favorites = list === 'favoritter';
  const shown = useMemo(() => {
    if (favorites) return ideas.favorites;
    const all = findIdeas({ filters, theme: theme?.id, today: day, isDone: (i: Idea) => done.has(ideaKey(i)) });
    if (!group) return all;
    const mine = new Set(groupIdeas(group).map((i) => i.title));
    // In the order the group was written, not the catalogue's.
    const passing = new Set(all.map((i) => i.title));
    return seasonFirst(groupIdeas(group).filter((i) => mine.has(i.title) && passing.has(i.title)), day);
  }, [filters, theme, group, day, done, favorites, ideas.favorites]);

  const title = theme?.label ?? group?.label ?? (favorites ? 'Favorittene dine' : list === 'i-kveld' ? 'Lett å få til i kveld' : 'Alle aktiviteter');
  return (
    <Screen>
      <Header />
      <IdeaGrid
        ideas={shown}
        onOpen={ideas.show}
        isDone={ideas.isDone}
        isFavorite={ideas.isFavorite}
        onFavorite={ideas.toggleFavorite}
        header={
          <View style={{ marginBottom: spacing.lg }}>
            <PageTitle title={title} style={{ marginBottom: spacing.lg }} />
            {!favorites ? <Filters chosen={filters} onChange={setFilters} anyDone={done.size > 0} /> : shown.length > 1 ? <Button title="La gjengen stemme" icon="bar-chart-2" variant="ink" size="md" onPress={ideas.vote} /> : null}
          </View>
        }
        empty={favorites ? (
          <Card muted style={{ gap: spacing.xs }}>
            <Text variant="headline">Ingen favoritter ennå</Text>
            <Text variant="subhead" color="textSecondary">
              Sett hjerte på det dere har lyst på. Med to eller flere kan gjengen stemme.
            </Text>
          </Card>
        ) : (
          <Card muted style={{ gap: spacing.md }}>
            <Text variant="headline">Ingen treff med alt dette</Text>
            <Text variant="subhead" color="textSecondary">
              Ta bort ett valg, så dukker det opp mer.
            </Text>
            <Button title="Nullstill" variant="secondary" size="md" onPress={() => setFilters([])} />
          </Card>
        )}
      />
      {ideas.sheets}
    </Screen>
  );
}
