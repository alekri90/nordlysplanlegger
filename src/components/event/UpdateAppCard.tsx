import { useState } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button, Card, Icon, Text, useToast } from '@/components/ui';
import { updateApp } from '@/lib/appUpdate';
import { spacing } from '@/theme';

/** On a plan of a kind this version doesn't know: the page shows what every plan has, and this says that there is more. */
export function UpdateAppCard({ style }: { style?: StyleProp<ViewStyle> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const web = Platform.OS === 'web';
  const go = async () => {
    setBusy(true);
    const ok = await updateApp();
    setBusy(false);
    if (!ok) toast(`Oppdater appen i ${Platform.OS === 'ios' ? 'App Store' : 'Google Play'}, og åpne planen igjen`);
  };
  return (
    <Card style={[{ gap: spacing.md }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="download" size={18} color="primary" />
        <Text variant="headline" style={{ flex: 1 }}>
          {web ? 'Last siden på nytt' : 'Oppdater appen'}
        </Text>
      </View>
      <Text variant="footnote" color="textSecondary">
        {web ? 'Denne planen har noe som kom etter at du åpnet siden.' : 'Denne planen har noe versjonen din ikke kjenner. Med den nyeste ser du alt, og kan svare på det dere blir spurt om.'}
      </Text>
      <Button title={web ? 'Last på nytt' : 'Oppdater'} size="md" loading={busy} onPress={() => void go()} />
    </Card>
  );
}
