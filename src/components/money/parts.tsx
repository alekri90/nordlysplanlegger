import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { Avatar, Icon, PressableScale, Text } from '@/components/ui';
import { MONTHS, MONTHS_SHORT } from '@/lib/dates';
import { kr, type Spending } from '@/lib/myMoney';
import { spacing, useColors } from '@/theme';

/** Who or what, a line about it, and the amount at the end. Without `onPress` it is a heading for the rows under it. */
export function MoneyRow({ title, subtitle, amount, leading, onPress, indent, hint }: { title: string; subtitle?: string; amount: string; leading?: ReactNode; onPress?: () => void; indent?: boolean; hint?: string }) {
  const content = (
    <>
      {leading}
      <View style={{ flex: 1 }}>
        <Text variant="callout" numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" color="textSecondary" style={{ marginTop: 1 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Text variant={indent ? 'callout' : 'headline'} color={indent ? 'textSecondary' : 'text'}>
        {amount}
      </Text>
      {onPress ? <Icon name="chevron-right" size={18} color="textTertiary" /> : null}
    </>
  );
  const style = { minHeight: indent ? 48 : 60, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, paddingLeft: indent ? 40 + spacing.md : 0 } as const;
  const label = [title, subtitle, amount].filter(Boolean).join(', ');
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} style={style}>
        {content}
      </View>
    );
  }
  return (
    <PressableScale onPress={onPress} scaleTo={0.985} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} style={style}>
      {content}
    </PressableScale>
  );
}

export const Face = ({ person }: { person: { name: string; avatarUrl: string | null } }) => <Avatar name={person.name} uri={person.avatarUrl} size={40} />;

const HEIGHT = 110;

/** What each month of the year came to. Tap a month to read it; the last one with something in it to begin with. */
export function Months({ months, year }: { months: Spending['months']; year: number }) {
  const colors = useColors();
  const [picked, setPicked] = useState<number | null>(null);
  const last = months.reduce((at, m) => (m.ore ? m.month : at), 1);
  const at = months[(picked ?? last) - 1];
  const max = Math.max(1, ...months.map((m) => m.ore));
  const say = (m: Spending['months'][number]) => (m.plans ? `${kr(m.ore)} på ${m.plans} ${m.plans === 1 ? 'plan' : 'planer'}` : 'Ingenting');
  return (
    <View style={{ gap: spacing.md }}>
      <View accessibilityLiveRegion="polite">
        <Text variant="headline">{say(at)}</Text>
        <Text variant="footnote" color="textSecondary">
          {MONTHS[at.month - 1]} {year}
        </Text>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {months.map((m) => {
          const on = m.month === at.month;
          return (
            <PressableScale
              key={m.month}
              onPress={() => setPicked(m.month)}
              scaleTo={0.97}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${MONTHS[m.month - 1]}: ${say(m)}`}
              style={{ flex: 1, alignItems: 'center', gap: 6 }}
            >
              <View style={{ height: HEIGHT, width: '100%', alignItems: 'center', justifyContent: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.borderStrong }}>
                <View
                  style={{ width: '72%', maxWidth: 24, height: m.ore ? Math.max(4, Math.round((m.ore / max) * HEIGHT)) : 0, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: colors.primary, opacity: on ? 1 : 0.5 }}
                />
              </View>
              <Text variant="caption" color={on ? 'text' : 'textSecondary'} maxFontSizeMultiplier={1.1}>
                {MONTHS_SHORT[m.month - 1]}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}
