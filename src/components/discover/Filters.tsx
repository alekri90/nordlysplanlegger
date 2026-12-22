import { ScrollView } from 'react-native';

import { Chip } from '@/components/ui';
import { FILTERS, type FilterId } from '@/lib/catalog';
import { HAS_MOUSE } from '@/lib/pointer';
import { gutter, spacing } from '@/theme';

/** «I kveld · Gratis · Hjemme …»: as many as you like at once. */
export function Filters({ chosen, onChange }: { chosen: FilterId[]; onChange: (next: FilterId[]) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} style={{ marginHorizontal: -gutter, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: gutter, gap: spacing.sm }} keyboardShouldPersistTaps="handled">
      {FILTERS.map((f) => {
        const on = chosen.includes(f.id);
        return <Chip key={f.id} label={f.label} selected={on} onPress={() => onChange(on ? chosen.filter((c) => c !== f.id) : [...chosen, f.id])} />;
      })}
    </ScrollView>
  );
}
