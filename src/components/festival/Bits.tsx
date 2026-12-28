import { View } from 'react-native';

import { Icon, IconButton, PressableScale, Text, type IconName } from '@/components/ui';
import { spacing } from '@/theme';

/** The top of each card in the festival plan. */
export function Heading({ icon, title, action, settings }: { icon: IconName; title: string; action?: { label: string; hint?: string; onPress: () => void }; /** The gear in the corner. */ settings?: { label: string; onPress: () => void } }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Icon name={icon} size={16} color="primary" />
      <Text variant="headline" style={{ flex: 1 }}>
        {title}
      </Text>
      {action ? <Link label={action.label} hint={action.hint} onPress={action.onPress} /> : null}
      {/* A full-size button that doesn't make the line any taller. */}
      {settings ? <IconButton icon="settings" accessibilityLabel={settings.label} onPress={settings.onPress} style={{ margin: -spacing.md }} /> : null}
    </View>
  );
}

/** Something that is shown or not, with a tick. */
export function CheckRow({ title, note, checked, onChange }: { title: string; note?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <PressableScale
      onPress={() => onChange(!checked)}
      scaleTo={0.985}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      aria-checked={checked}
      accessibilityLabel={note ? `${title}, ${note}` : title}
      style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}
    >
      <Icon name={checked ? 'check-square' : 'square'} size={24} color={checked ? 'primary' : 'textSecondary'} />
      <View style={{ flex: 1 }}>
        <Text variant="callout">{title}</Text>
        {note ? <Note>{note}</Note> : null}
      </View>
    </PressableScale>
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
export function Fact({ icon, text, action }: { icon: IconName; text: string; action?: { label: string; onPress: () => void } }) {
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
