import { View } from 'react-native';

import { Text } from '@/components/ui';
import { signupCount, type FestivalSignup } from '@/lib/festivalSignup';
import { spacing, useColors } from '@/theme';

/** «9 av 14 er påmeldt»: one line with a part for each stage, and what the parts are. */
export function SignupBar({ s }: { s: FestivalSignup }) {
  const colors = useColors();
  const n = signupCount(s);
  const parts = [
    { label: 'påmeldt', n: n.in, color: colors.success },
    { label: 'sjekkes', n: n.checking, color: colors.onTileLilac },
    { label: 'betaler senere', n: n.later, color: colors.onTileSky },
    { label: 'har ikke betalt', n: n.unpaid, color: colors.warning },
    { label: 'har ikke svart', n: n.missing, color: colors.borderStrong },
  ].filter((p) => p.n);
  const invited = n.invited ? `${n.invited} til er invitert` : null;
  return (
    <View style={{ gap: spacing.md }} accessible accessibilityLabel={`${n.in} av ${n.of} er påmeldt. ${parts.slice(n.in ? 1 : 0).map((p) => `${p.n} ${p.label}`).concat(invited ?? []).join(', ')}`}>
      <Text variant="title2">{`${n.in} av ${n.of} er påmeldt`}</Text>
      <View style={{ flexDirection: 'row', gap: 2, height: 10 }}>
        {parts.map((p) => (
          <View key={p.label} style={{ flex: p.n, borderRadius: 5, backgroundColor: p.color }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs }}>
        {parts.map((p) => (
          <View key={p.label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 }}>
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: p.color }} />
            <Text variant="footnote" color="textSecondary">
              {`${p.n} ${p.label}`}
            </Text>
          </View>
        ))}
        {invited ? (
          <Text variant="footnote" color="textSecondary">
            {invited}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
