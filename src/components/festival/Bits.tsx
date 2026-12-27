import { View } from 'react-native';

import { Icon, PressableScale, Text, type IconName } from '@/components/ui';
import { spacing } from '@/theme';

/** The top of each card in the festival plan. */
export function Heading({ icon, title, action }: { icon: IconName; title: string; action?: { label: string; hint?: string; onPress: () => void } }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Icon name={icon} size={16} color="primary" />
      <Text variant="headline" style={{ flex: 1 }}>
        {title}
      </Text>
      {action ? <Link label={action.label} hint={action.hint} onPress={action.onPress} /> : null}
    </View>
  );
}

export function Link({ label, hint, onPress, danger }: { label: string; hint?: string; onPress: () => void; danger?: boolean }) {
  return (
    <PressableScale onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={hint ?? label} style={{ paddingVertical: spacing.xs }}>
      <Text variant="footnote" color={danger ? 'danger' : 'primary'}>
        {label}
      </Text>
    </PressableScale>
  );
}

export const Note = ({ children }: { children: React.ReactNode }) => (
  <Text variant="footnote" color="textSecondary">
    {children}
  </Text>
);

/** «palmesus.com»: where something is from. */
export const host = (url: string) => /^https:\/\/(?:www\.)?([^/]+)/.exec(url)?.[1] ?? url;

/** One thing to know, with a symbol: when, where, how old. */
export function Fact({ icon, text, action }: { icon: 'calendar' | 'map-pin' | 'clock' | 'user-check' | 'users' | 'tag' | 'info'; text: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Icon name={icon} size={16} color="primary" />
      <Text variant="callout" style={{ flex: 1 }}>
        {text}
      </Text>
      {action ? <Link label={action.label} hint={`${action.label}: ${text}`} onPress={action.onPress} /> : null}
    </View>
  );
}
