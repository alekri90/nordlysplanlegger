import { Fragment } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { spacing, useColors } from '@/theme';

export const SIGNUP_STEPS = ['Svar', 'Betal', 'Påmeldt'];

/** «1 Svar – 2 Betal – 3 Påmeldt»: what is done, where I am, and what is left. The same everywhere, so nobody wonders. */
export function Steps({ step, done = false, labels = SIGNUP_STEPS, style }: { /** From 1. */ step: number; /** The last one is reached: ticks all the way. */ done?: boolean; labels?: string[]; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <View accessible accessibilityLabel={done ? `Ferdig: ${labels[labels.length - 1]}` : `Steg ${step} av ${labels.length}: ${labels[step - 1]}`} style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, style]}>
      {labels.map((label, i) => {
        const past = done || i + 1 < step;
        const here = !done && i + 1 === step;
        return (
          <Fragment key={label}>
            {i ? <View style={{ flex: 1, minWidth: spacing.sm, height: 2, borderRadius: 1, backgroundColor: past || here ? colors.success : colors.border }} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: past ? colors.success : here ? colors.primary : colors.surfaceMuted }}>
                {past ? (
                  <Icon name="check" size={13} tint="#fff" />
                ) : (
                  <Text variant="caption" style={{ color: here ? colors.textOnPrimary : colors.textSecondary }}>
                    {i + 1}
                  </Text>
                )}
              </View>
              <Text variant="footnote" color={here || past ? 'text' : 'textSecondary'} style={here ? { fontWeight: '700' } : undefined}>
                {label}
              </Text>
            </View>
          </Fragment>
        );
      })}
    </View>
  );
}
