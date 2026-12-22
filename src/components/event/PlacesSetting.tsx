import { View } from 'react-native';

import { Icon, ListRow, PressableScale, Text, Toggle } from '@/components/ui';
import { spacing, useColors } from '@/theme';

const DEFAULT_PLACES = 10;

/**
 * «Begrens antall plasser» — off means no limit. When it's full, «Kommer» puts people on the
 * waiting list, and the first in line moves up when someone can't come.
 */
export function PlacesSetting({
  value,
  onChange,
  defaultPlaces = DEFAULT_PLACES,
  max,
  maxNote,
}: {
  value: number | null;
  onChange: (max: number | null) => void;
  defaultPlaces?: number;
  /** The most the place holds (a sauna for 6, one of them the sauna master → 5). */
  max?: number | null;
  /** Why it stops there, shown when you reach it. */
  maxNote?: string;
}) {
  const colors = useColors();
  const on = value != null;
  const top = max ?? 500;
  const step = (d: number) => onChange(Math.min(top, Math.max(Math.min(2, top), (value ?? defaultPlaces) + d)));
  const atMax = on && max != null && value >= max;
  return (
    <View>
      <ListRow
        icon="users"
        title="Begrens antall plasser"
        subtitle={atMax && maxNote ? maxNote : on ? 'Blir det fullt, kan de med appen stå på venteliste' : 'Ubegrenset'}
        trailing={<Toggle value={on} onValueChange={(v) => onChange(v ? Math.min(defaultPlaces, top) : null)} accessibilityLabel="Begrens antall plasser" />}
      />
      {on ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingVertical: spacing.sm }}>
          <PressableScale onPress={() => step(-1)} accessibilityLabel="Færre plasser" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="minus" size={18} />
          </PressableScale>
          <Text variant="title2" style={{ minWidth: 96, textAlign: 'center' }} accessibilityLabel={`${value} plasser`}>
            {value} plasser
          </Text>
          <PressableScale
            onPress={() => step(1)}
            disabled={atMax}
            accessibilityLabel="Flere plasser"
            accessibilityState={{ disabled: atMax }}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center', opacity: atMax ? 0.35 : 1 }}
          >
            <Icon name="plus" size={18} />
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}
