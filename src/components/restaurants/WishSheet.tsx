import { View } from 'react-native';

import { Link } from '@/components/festival/Bits';
import { Chips } from '@/components/festival/ChoiceFields';
import { Button, Chip, Sheet, Text } from '@/components/ui';
import { FEATURES, KINDS, LEVELS, MEALS, NO_WISHES, wishCount, type Wishes } from '@/lib/restaurantCatalog';
import { spacing } from '@/theme';

/** What it has to be: which meal, what it costs, what sort of place, and what it must have. */
export function WishSheet({ visible, onClose, wishes, onChange, hits }: { visible: boolean; onClose: () => void; wishes: Wishes; onChange: (w: Wishes) => void; hits: number }) {
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const some = wishCount(wishes) > 0;
  return (
    <Sheet visible={visible} onClose={onClose} title="Hva passer for dere?" scroll>
      <View style={{ gap: spacing.xl }}>
        <Part title="Måltid">
          {MEALS.map((m) => (
            <Wish key={m.id} label={m.label} selected={wishes.meals.includes(m.id)} onPress={() => onChange({ ...wishes, meals: toggle(wishes.meals, m.id) })} />
          ))}
        </Part>
        <Part title="Pris" note="Etter hva en vanlig hovedrett koster: under 200 kr, 200–330 kr eller mer. Steder vi ikke kjenner prisen på, vises ikke når du velger her.">
          {LEVELS.map((l) => (
            <Wish key={l.id} label={l.label} selected={wishes.levels.includes(l.id)} onPress={() => onChange({ ...wishes, levels: toggle(wishes.levels, l.id) })} accessibilityHint={l.says} />
          ))}
        </Part>
        <Part title="Hva slags sted">
          {KINDS.map((k) => (
            <Wish key={k.id} label={k.label} selected={wishes.kinds.includes(k.id)} onPress={() => onChange({ ...wishes, kinds: toggle(wishes.kinds, k.id) })} />
          ))}
        </Part>
        <Part title="Må ha">
          {FEATURES.map((f) => (
            <Wish key={f.id} label={f.label} selected={wishes.features.includes(f.id)} onPress={() => onChange({ ...wishes, features: toggle(wishes.features, f.id) })} />
          ))}
        </Part>
        <View style={{ gap: spacing.lg }}>
          <Button title={hits ? `Vis ${hits} treff` : 'Ingen treff'} variant="ink" onPress={onClose} />
          {/* Keeps its room when there is nothing to clear, so that the sheet doesn't grow at the first choice. */}
          <View style={{ alignSelf: 'center', opacity: some ? 1 : 0 }} pointerEvents={some ? 'auto' : 'none'} aria-hidden={!some} importantForAccessibility={some ? 'auto' : 'no-hide-descendants'}>
            <Link label="Nullstill" onPress={() => onChange({ ...NO_WISHES, where: wishes.where, kitchens: wishes.kitchens, praised: wishes.praised })} />
          </View>
        </View>
      </View>
    </Sheet>
  );
}

/** As wide with the check as without it: the others stay where they are, and the next tap hits what it was meant for. */
function Wish({ selected, ...props }: React.ComponentProps<typeof Chip>) {
  return <Chip {...props} selected={selected} style={{ paddingHorizontal: selected ? 10 : 20, gap: 5 }} />;
}

function Part({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="headline">{title}</Text>
      {note ? (
        <Text variant="footnote" color="textSecondary">
          {note}
        </Text>
      ) : null}
      <Chips>{children}</Chips>
    </View>
  );
}
