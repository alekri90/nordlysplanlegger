import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Filters } from '@/components/discover/Filters';
import { IdeaGrid } from '@/components/discover/IdeaGrid';
import { useIdeas, useToday } from '@/components/discover/useIdeas';
import { Button, Card, Header, PageTitle, Screen, Text } from '@/components/ui';
import { findIdeas, seasonFirst, THEMES, type FilterId } from '@/lib/catalog';
import { groupIdeas, INSPIRATION_GROUPS } from '@/lib/inspiration';
import { spacing } from '@/theme';

/** A list from Oppdag: a theme («Rundt bordet»), who you're with («Med familien»), «I kveld» or everything. What fits now comes first. */
export default function IdeaList() {
  const { list = 'alle' } = useLocalSearchParams<{ list: string }>();
  const day = useToday();
  const ideas = useIdeas();
  const theme = THEMES.find((t) => t.id === list);
  const group = INSPIRATION_GROUPS.find((g) => g.id === list);
  const [filters, setFilters] = useState<FilterId[]>(list === 'i-kveld' ? ['tonight'] : []);

  const shown = useMemo(() => {
    const all = findIdeas({ filters, theme: theme?.id, today: day });
    if (!group) return all;
    const mine = new Set(groupIdeas(group).map((i) => i.title));
    // In the order the group was written, not the catalogue's.
    const passing = new Set(all.map((i) => i.title));
    return seasonFirst(groupIdeas(group).filter((i) => mine.has(i.title) && passing.has(i.title)), day);
  }, [filters, theme, group, day]);

  const title = theme?.label ?? group?.label ?? (list === 'i-kveld' ? 'Lett å få til i kveld' : 'Alle aktiviteter');
  return (
    <Screen>
      <Header />
      <IdeaGrid
        ideas={shown}
        onOpen={ideas.show}
        isFavorite={ideas.isFavorite}
        onFavorite={ideas.toggleFavorite}
        header={
          <View style={{ marginBottom: spacing.lg }}>
            <PageTitle title={title} style={{ marginBottom: spacing.lg }} />
            <Filters chosen={filters} onChange={setFilters} />
          </View>
        }
        empty={
          <Card muted style={{ gap: spacing.md }}>
            <Text variant="headline">Ingen treff med alt dette</Text>
            <Text variant="subhead" color="textSecondary">
              Ta bort ett valg, så dukker det opp mer.
            </Text>
            <Button title="Nullstill" variant="secondary" size="md" onPress={() => setFilters([])} />
          </Card>
        }
      />
      {ideas.sheets}
    </Screen>
  );
}
