import { View } from 'react-native';

import { Chip, Text } from '@/components/ui';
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

/** Under the code: what to do when it doesn't come. */
export function NoCode({ onResend, onChange }: { onResend: () => void; onChange: () => void }) {
  return (
    <View style={{ marginTop: spacing.lg, alignItems: 'center', gap: spacing.xs }}>
      <Text variant="footnote" color="textSecondary" align="center">
        Fikk du ingen kode? Se i søppelposten, eller:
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
