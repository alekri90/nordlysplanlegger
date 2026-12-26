import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Input, Sheet, Text } from '@/components/ui';
import { useFestivalCatalog } from '@/data/festivals';
import { searchFestivals, type CatalogFestival } from '@/lib/festivalCatalog';
import { spacing } from '@/theme';

import { FestivalRow } from './CatalogViews';

/** «Velg festival» while planning: the same ones as in Oppdag. */
export function FestivalPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (f: CatalogFestival) => void }) {
  const { festivals } = useFestivalCatalog();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => (query.trim() ? searchFestivals(festivals, query) : festivals), [festivals, query]);
  return (
    <Sheet visible={visible} onClose={onClose} scroll title="Velg festival" subtitle="Foreløpige datoer for festivaler på Sørlandet.">
      <View style={{ gap: spacing.sm }}>
        <Input icon="search" value={query} onChangeText={setQuery} placeholder="Søk etter festival eller sted" clearable accessibilityLabel="Søk etter festival eller sted" returnKeyType="search" />
        {shown.map((f) => (
          <FestivalRow key={f.id} festival={f} onPress={() => onPick(f)} />
        ))}
        {!shown.length ? (
          <Text variant="footnote" color="textSecondary">
            Fant ingen med det navnet. Lukk og velg «Fyll ut selv», så legger du inn dagene.
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}
