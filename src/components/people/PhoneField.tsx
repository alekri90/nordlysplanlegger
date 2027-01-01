import { useState } from 'react';
import { View } from 'react-native';

import { Input, Tag, Text } from '@/components/ui';
import { normalizePhone } from '@/lib/phone';
import { spacing } from '@/theme';

/** Empty is fine: a number can't be demanded to get in (App Store). Half a number isn't. */
export const phoneFits = (text: string) => !text.trim() || !!normalizePhone(text);

/** The mobile number when somebody makes an account: what it is for, and who sees it. */
export function PhoneField({ value, onChange, tagged }: { value: string; onChange: (text: string) => void; /** Like the other fields on «Lag profil»: says that it is private. */ tagged?: boolean }) {
  // Not while they are still typing it.
  const [typing, setTyping] = useState(false);
  return (
    <View style={{ gap: spacing.xs }}>
      {tagged ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs, marginLeft: 4 }}>
          <Text variant="callout">Mobilnummer</Text>
          <Tag label="Privat" tone="dark" icon="lock" />
        </View>
      ) : (
        <Text variant="callout">Mobilnummer</Text>
      )}
      <Input
        value={value}
        onChangeText={onChange}
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        placeholder="F.eks. 912 34 567"
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        error={typing || phoneFits(value) ? undefined : 'Skriv et norsk nummer, eller med landskode (+46 …)'}
        accessibilityLabel="Mobilnummer"
      />
      <Text variant="footnote" color="textTertiary" style={{ marginLeft: 4 }}>
        Så vennene dine finner deg i appen. Bare de som skylder deg penger, ser nummeret. Vil du ikke, lar du feltet stå tomt.
      </Text>
    </View>
  );
}
