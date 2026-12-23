import { View } from 'react-native';

import { CountRow } from '@/components/kit/KitParty';
import { Card, Chip, Divider, Text } from '@/components/ui';
import type { Trip, TripParty } from '@/data/types';
import { haptics } from '@/lib/haptics';
import { spacing } from '@/theme';

/** What was said before, or just me. */
export function partyOf(trip: Trip): TripParty {
  const me = trip.me;
  return me?.adults != null ? { adults: me.adults, children: me.children ?? 0, with: me.with } : { adults: 1, children: 0, with: [] };
}

/** «Hvem blir dere?»: adults, children, and who else on the plan one travels with, as on Christmas Eve. */
export function PartyFields({ trip, value, onChange }: { trip: Trip; value: TripParty; onChange: (p: TripParty) => void }) {
  const toggle = (id: string) => {
    haptics.light();
    const picked = !value.with.includes(id);
    const next = picked ? [...value.with, id] : value.with.filter((x) => x !== id);
    // Picking someone counts them (unless they already were); taking them away counts them out again.
    onChange({ ...value, with: next, adults: picked ? Math.max(value.adults, 1 + next.length) : Math.max(1 + next.length, value.adults - 1) });
  };
  return (
    <View style={{ gap: spacing.xl }}>
      <Card style={{ gap: spacing.md }}>
        <CountRow title="Voksne" note="Medregnet deg" value={value.adults} min={1 + value.with.length} max={30} onChange={(adults) => onChange({ ...value, adults })} />
        <Divider />
        <CountRow title="Barn" note="Under 18 år" value={value.children} min={0} max={30} onChange={(children) => onChange({ ...value, children })} />
      </Card>
      {trip.people.length ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="headline">Reiser du sammen med noen av disse?</Text>
          <Text variant="footnote" color="textSecondary">
            Velg kjæresten eller familien, så telles dere én gang.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {trip.people.map((p) => (
              <Chip key={p.id} label={p.name} selected={value.with.includes(p.id)} onPress={() => toggle(p.id)} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
