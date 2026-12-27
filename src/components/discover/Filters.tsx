import { ScrollView } from 'react-native';

import { Chip } from '@/components/ui';
import { FILTERS, type FilterId } from '@/lib/catalog';
import { HAS_MOUSE } from '@/lib/pointer';
import { gutter, spacing } from '@/theme';

/** «I kveld · Gratis · Hjemme …»: as many as you like at once. «Bare nytt for meg» only when there is something to leave out. */
export function Filters({ chosen, onChange, anyDone }: { chosen: FilterId[]; onChange: (next: FilterId[]) => void; anyDone: boolean }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={HAS_MOUSE} style={{ marginHorizontal: -gutter, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: gutter, gap: spacing.sm }} keyboardShouldPersistTaps="handled">
      {FILTERS.filter((f) => f.id !== 'new' || anyDone || chosen.includes('new')).map((f) => {
        const on = chosen.includes(f.id);
        return <Chip key={f.id} label={f.label} selected={on} accessibilityHint={f.id === 'new' ? 'Skjuler det du har gjort' : undefined} onPress={() => onChange(on ? chosen.filter((c) => c !== f.id) : [...chosen, f.id])} />;
      })}
    </ScrollView>
  );
}
