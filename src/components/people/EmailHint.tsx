import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Card, Chip, Icon, Text } from '@/components/ui';
import { likelyEmail } from '@/lib/emailTypo';
import { spacing } from '@/theme';

/** «Mente du navn@gmail.com?»: a code to a mistyped address never arrives. One tap puts it right. */
export function EmailHint({ email, onFix }: { email: string; onFix: (email: string) => void }) {
  const meant = likelyEmail(email);
  if (!meant) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm, marginLeft: 4 }}>
      <Text variant="footnote" color="textSecondary">
        Mente du
      </Text>
      <Chip label={`${meant}?`} onPress={() => onFix(meant)} accessibilityHint="Retter adressen" />
    </View>
  );
}

/** Above the code: where it went, and where to look for it. Said before they start to wonder, and where the keyboard doesn't cover it. */
export function CodeSent({ to, style }: { to: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: spacing.md }, style]}>
      <Text variant="body" color="textSecondary">
        Vi sendte en kode til {to}
      </Text>
      <Card muted style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md }}>
        <Icon name="mail" size={18} color="primary" />
        <Text variant="subhead" style={{ flex: 1 }}>
          Har du ikke fått e-posten? Sjekk søppelposten.
        </Text>
      </Card>
    </View>
  );
}

/** Under the code: what to do when it doesn't come. */
export function NoCode({ onResend, onChange }: { onResend: () => void; onChange: () => void }) {
  return (
    <View style={{ marginTop: spacing.lg, alignItems: 'center', gap: spacing.xs }}>
      <Text variant="footnote" color="textSecondary" align="center">
        Ligger den ikke der heller?
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: spacing.xl }}>
        <Text variant="callout" color="primary" onPress={onResend} accessibilityRole="button" style={{ paddingVertical: spacing.md }}>
          Send på nytt
        </Text>
        <Text variant="callout" color="primary" onPress={onChange} accessibilityRole="button" style={{ paddingVertical: spacing.md }}>
          Endre adressen
        </Text>
      </View>
    </View>
  );
}
