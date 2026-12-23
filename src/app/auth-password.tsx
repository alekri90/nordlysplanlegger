import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { BottomBar, Button, Header, Input, PageTitle, PressableScale, Screen, ScreenScroll, Text, useToast } from '@/components/ui';
import { repo } from '@/data';
import { goOnPlanning } from '@/state/savedDraft';
import { spacing } from '@/theme';

/** E-mail + password sign-in for people who created a profile with a password. */
export default function AuthPassword() {
  const toast = useToast();
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const opened = router.canDismiss();
    setBusy(true);
    try {
      await repo.signInWithPassword(email, password);
      // Back to wherever sign-in started (e.g. a half-finished invitation), closing the sign-in sheet too.
      if (opened) router.dismiss(2);
      else await goOnPlanning(reason === 'send');
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : 'Kunne ikke logge inn', tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header />
      <ScreenScroll>
        <PageTitle title="Logg inn" />
        <View style={{ gap: spacing.lg }}>
          <Input label="E-post" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" autoFocus />
          <Input label="Passord" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" onSubmitEditing={submit} returnKeyType="go" />
        </View>
        <PressableScale onPress={() => router.replace(reason === 'send' ? '/auth-otp?reason=send' : '/auth-otp')} style={{ alignSelf: 'center', padding: spacing.md, marginTop: spacing.md }} accessibilityLabel="Logg inn med kode i stedet">
          <Text variant="footnote" color="textSecondary">
            Glemt passordet? <Text variant="footnote" color="primary">Få en kode på e-post</Text>
          </Text>
        </PressableScale>
      </ScreenScroll>
      <BottomBar>
        <Button title="Logg inn" variant="ink" disabled={!email.trim() || !password} loading={busy} onPress={submit} />
      </BottomBar>
    </Screen>
  );
}
